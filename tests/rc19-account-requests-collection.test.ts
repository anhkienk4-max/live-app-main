import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import type { AuthenticatedServerUser } from '@/lib/server/authGuards'
import { createOperationsCollectionHandler } from '@/lib/server/operationsCollectionHandler'

const adminUser: AuthenticatedServerUser = {
  id: 'auth-admin',
  businessUserId: 'biz-admin',
  systemPermission: 'admin',
}

function makeRpcMockClient(options: {
  rows?: Array<Record<string, unknown>>
  error?: { code?: string; message?: string } | null
}) {
  const calls: Array<{
    fn: string
    args: unknown
    rpcOpts: unknown
    selectCols: string | null
    inFilter: unknown
    rangeArgs: [number, number] | null
  }> = []

  const client = {
    from: () => {
      throw new Error('DIRECT_FROM_ACCOUNT_REQUESTS_FORBIDDEN')
    },
    rpc: (fn: string, args: unknown, rpcOpts: unknown) => {
      const state: (typeof calls)[number] = {
        fn,
        args,
        rpcOpts,
        selectCols: null,
        inFilter: null,
        rangeArgs: null,
      }
      calls.push(state)
      let rows = [...(options.rows ?? [])]
      const chain = {
        select(cols: string) {
          state.selectCols = cols
          return chain
        },
        in(col: string, values: string[]) {
          state.inFilter = { col, values }
          rows = rows.filter((r) => values.includes(String(r[col])))
          return chain
        },
        order() {
          return chain
        },
        async range(from: number, to: number) {
          state.rangeArgs = [from, to]
          if (options.error) return { data: null, count: null, error: options.error }
          return {
            data: rows.slice(from, to + 1),
            count: rows.length,
            error: null,
          }
        },
      }
      return chain
    },
  }
  return { client: client as never, calls }
}

test('operationsCollectionHandler uses SECURITY DEFINER RPC list_account_requests without direct table SELECT', () => {
  const source = readFileSync(new URL('../lib/server/operationsCollectionHandler.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /from\(\s*['"]account_requests['"]\s*\)/)
  assert.match(source, /rpc\(\s*['"]list_account_requests['"]/)
})

test('account_requests denies anonymous, Member, and Leader before DB execution', async () => {
  const anon = createOperationsCollectionHandler({
    resolveUser: async () => null,
    createClient: async () => { throw new Error('DB must not be called') },
  }).GET
  assert.equal((await anon(new Request('http://local.test/api?entity=account_requests'))).status, 401)

  for (const perm of ['leader', 'member'] as const) {
    const handler = createOperationsCollectionHandler({
      resolveUser: async () => ({ id: `auth-${perm}`, businessUserId: `biz-${perm}`, systemPermission: perm }),
      createClient: async () => { throw new Error('DB must not be called') },
    }).GET
    const res = await handler(new Request('http://local.test/api?entity=account_requests&page=1&pageSize=10&filters=%7B%7D&pendingPage=1'))
    assert.equal(res.status, 403)
    assert.equal((await res.json()).error?.code, 'PERMISSION_DENIED')
  }
})

test('account_requests returns empty state cleanly via list_account_requests RPC', async () => {
  const { client, calls } = makeRpcMockClient({ rows: [] })
  const GET = createOperationsCollectionHandler({
    resolveUser: async () => adminUser,
    createClient: async () => client,
  }).GET

  const res = await GET(new Request('http://local.test/api?entity=account_requests&page=1&pageSize=10&filters=%7B%7D&pendingPage=1'))
  assert.equal(res.status, 200)
  const body = await res.json()
  assert.deepEqual(body.items, [])
  assert.equal(body.total, 0)
  assert.equal(body.page, 1)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].fn, 'list_account_requests')
  assert.deepEqual(calls[0].args, { p_status: 'all' })
  assert.deepEqual(calls[0].rpcOpts, { count: 'exact' })
})

test('account_requests preserves single and multi-status filtering, pagination clamping, and invalid filter rejection', async () => {
  const sampleRows = Array.from({ length: 12 }, (_, idx) => ({
    id: `req-${idx + 1}`,
    version: 1,
    email: `u${idx + 1}@example.test`,
    full_name: `User ${idx + 1}`,
    phone: null,
    department: null,
    status: idx < 5 ? 'pending' : idx < 9 ? 'approved' : 'rejected',
    provisioning_status: 'not_started',
    staff_id: null,
    auth_user_id: null,
    submitted_at: '2026-12-23T00:00:00Z',
    reviewed_at: null,
    reviewed_by: null,
    rejection_reason: null,
    provisioning_error_code: null,
    created_at: '2026-12-23T00:00:00Z',
    updated_at: '2026-12-23T00:00:00Z',
  }))

  // Single status passes exact p_status
  const single = makeRpcMockClient({ rows: sampleRows.filter((r) => r.status === 'pending') })
  const getSingle = createOperationsCollectionHandler({ resolveUser: async () => adminUser, createClient: async () => single.client }).GET
  const singleRes = await getSingle(
    new Request('http://local.test/api?entity=account_requests&page=1&pageSize=10&filters=' + encodeURIComponent(JSON.stringify({ statuses: ['pending'] }))),
  )
  assert.equal(singleRes.status, 200)
  const singleJson = await singleRes.json()
  assert.equal(singleJson.total, 5)
  assert.deepEqual(single.calls[0].args, { p_status: 'pending' })

  // Multi-status uses p_status='all' + .in('status', ...) and clamps out-of-range page 9 -> 1
  const multi = makeRpcMockClient({ rows: sampleRows })
  const getMulti = createOperationsCollectionHandler({ resolveUser: async () => adminUser, createClient: async () => multi.client }).GET
  const multiRes = await getMulti(
    new Request('http://local.test/api?entity=account_requests&page=9&pageSize=10&filters=' + encodeURIComponent(JSON.stringify({ statuses: ['pending', 'approved'] }))),
  )
  assert.equal(multiRes.status, 200)
  const multiJson = await multiRes.json()
  assert.equal(multiJson.total, 9)
  assert.equal(multiJson.page, 1)
  assert.equal(multiJson.items.length, 9)
  assert.deepEqual(multi.calls[0].args, { p_status: 'all' })
  assert.deepEqual(multi.calls[0].inFilter, { col: 'status', values: ['pending', 'approved'] })

  // Invalid status fails closed with 400
  const badRes = await getMulti(
    new Request('http://local.test/api?entity=account_requests&page=1&pageSize=10&filters=' + encodeURIComponent(JSON.stringify({ statuses: ['invalid_status'] }))),
  )
  assert.equal(badRes.status, 400)
})

test('account_requests maps PostgreSQL 42501 RPC denial to HTTP 403', async () => {
  const { client } = makeRpcMockClient({ error: { code: '42501', message: 'permission denied' } })
  const GET = createOperationsCollectionHandler({
    resolveUser: async () => adminUser,
    createClient: async () => client,
  }).GET

  const res = await GET(new Request('http://local.test/api?entity=account_requests&page=1&pageSize=10&filters=%7B%7D'))
  assert.equal(res.status, 403)
  assert.equal((await res.json()).error?.code, 'PERMISSION_DENIED')
})
