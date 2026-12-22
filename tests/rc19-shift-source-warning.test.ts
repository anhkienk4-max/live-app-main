import test from 'node:test'
import assert from 'node:assert/strict'
import { shiftSourceWarning } from '@/lib/utils/executionSource'
import { createOperationsCollectionHandler } from '@/lib/server/operationsCollectionHandler'
import { mockShifts } from '@/lib/services/mockData'

test('missing execution source is flagged without guessing its origin', () => {
  assert.equal(shiftSourceWarning({}, 'vi'), 'Cần bổ sung nguồn thực hiện')
  assert.equal(shiftSourceWarning({ execution_source: null }, 'en'), 'Execution source required')
})

test('internal shifts do not require an Agency', () => {
  assert.equal(shiftSourceWarning({ execution_source: 'internal', authoritative_agency_id: null }), null)
})

test('external shifts require a canonical Agency mapping', () => {
  for (const id of [undefined, null, '', '  ']) {
    assert.equal(shiftSourceWarning({ execution_source: 'agency', authoritative_agency_id: id }, 'vi'), 'Cần bổ sung Agency')
  }
  assert.equal(shiftSourceWarning({ execution_source: 'agency', authoritative_agency_id: 'agency-id' }), null)
})

test('bounded collection reads canonical Agency IDs under the caller before warning', async () => {
  const shift = { ...mockShifts[0], id: 'agency-shift', execution_source: 'agency' }
  let selectedIds: unknown
  const query = {
    select: () => query,
    in: (_column: string, ids: string[]) => {
      selectedIds = ids
      return Promise.resolve({ data: [{ id: shift.id, authoritative_agency_id: 'agency-id' }], error: null })
    },
  }
  const emptyQuery = {
    select: () => emptyQuery, in: () => emptyQuery, order: () => emptyQuery,
    then: (resolve: (value: { data: never[]; error: null }) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve),
  }
  const GET = createOperationsCollectionHandler({
    resolveUser: async () => ({ id: 'auth', businessUserId: 'actor', systemPermission: 'leader' }),
    createClient: async () => ({
      rpc: async (name: string) => name === 'get_shift_list_page'
        ? { data: { rows: [shift], registrations: [], total: 1, page: 1, pageSize: 20 }, error: null }
        : { data: [], error: null },
      from: (table: string) => table === 'shifts' ? query : emptyQuery,
    }) as never,
  }).GET
  const response = await GET(new Request('http://local.test/api?entity=shifts&page=1&pageSize=20'))
  assert.equal(response.status, 200)
  const body = await response.json()
  assert.deepEqual(selectedIds, [shift.id])
  assert.equal(body.items[0].authoritative_agency_id, 'agency-id')
  assert.equal(shiftSourceWarning(body.items[0], 'vi'), null)
})
