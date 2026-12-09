import assert from 'node:assert/strict'
import { test } from 'node:test'
import { synchronizeCombinedSession } from './rc19-w4-combined-session.mjs'

const now = Date.parse('2026-12-02T12:00:00Z')
function fixture({ expires = now / 1000 + 3600, userId = 'auth-actor', error = null } = {}) {
  const session = { access_token: 'sdk-refreshed-token', expires_at: expires }
  const calls = []
  const actor = { token: 'expired-captured-token', authUserId: 'auth-actor', businessUserId: 'business-actor',
    email: 'synthetic@example.test', password: 'never-evidence', client: { auth: {
      getSession: async () => ({ data: { session }, error: null }),
      getUser: async token => { calls.push(['verify', token]); return { data: { user: { id: userId } }, error } },
      signInWithPassword: async () => { calls.push(['login']); return { data: { session: {
        access_token: 'relogin-token', expires_at: now / 1000 + 3600 } }, error: null } },
    } } }
  return { actor, calls, sessions: new Map([[actor.token, actor.client]]) }
}
test('SDK refresh during getSession replaces stale bearer without an unnecessary login', async () => {
  const { actor, calls, sessions } = fixture()
  const evidence = await synchronizeCombinedSession(actor, sessions, now)
  assert.equal(actor.token, 'sdk-refreshed-token')
  assert.equal(sessions.has('expired-captured-token'), false)
  assert.equal(sessions.get(actor.token), actor.client)
  assert.deepEqual(calls, [['verify', 'sdk-refreshed-token']])
  assert.equal(evidence.token_changed, true)
  assert.equal(evidence.relogin, false)
  assert.ok(!JSON.stringify(evidence).includes('token"'))
})
test('short session is replaced and the exact new bearer is verified', async () => {
  const { actor, calls, sessions } = fixture({ expires: now / 1000 + 60 })
  await synchronizeCombinedSession(actor, sessions, now)
  assert.equal(actor.token, 'relogin-token')
  assert.deepEqual(calls, [['login'], ['verify', 'relogin-token']])
})
for (const [label, options] of [['wrong actor', { userId: 'other-auth' }], ['Auth outage or revoked session', { error: new Error('denied') }]]) {
  test(`${label} fails closed before publishing a bearer`, async () => {
    const { actor, sessions } = fixture(options)
    await assert.rejects(synchronizeCombinedSession(actor, sessions, now))
    assert.equal(actor.token, 'expired-captured-token')
    assert.deepEqual([...sessions.keys()], ['expired-captured-token'])
  })
}

test('installed Supabase SDK refreshes an expired stored session with autoRefreshToken disabled', async () => {
  const { createClient } = await import('@supabase/supabase-js')
  const expiry = Math.floor(Date.now() / 1000) + 3600
  const storageKey = 'rc19-session-regression'
  const values = new Map([[storageKey, JSON.stringify({ access_token: 'expired-token', refresh_token: 'refresh-only',
    expires_at: 1, expires_in: 3600, token_type: 'bearer', user: { id: 'auth-actor' } })]])
  let refreshCount = 0
  const client = createClient('http://127.0.0.1:54321', 'synthetic-anon-key', {
    auth: { autoRefreshToken: false, persistSession: true, detectSessionInUrl: false, storageKey,
      storage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key) } },
    global: { fetch: async (url, init) => {
      if (String(url).includes('/token?grant_type=refresh_token')) {
        refreshCount++
        return Response.json({ access_token: 'new-sdk-token', refresh_token: 'new-refresh', expires_in: 3600,
          expires_at: expiry, token_type: 'bearer', user: { id: 'auth-actor' } })
      }
      assert.ok(String(url).endsWith('/user'))
      assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer new-sdk-token')
      return Response.json({ id: 'auth-actor' })
    } },
  })
  const actor = { client, token: 'expired-token', authUserId: 'auth-actor', businessUserId: 'business-actor' }
  const sessions = new Map([[actor.token, client]])
  await synchronizeCombinedSession(actor, sessions)
  assert.equal(refreshCount, 1)
  assert.equal(actor.token, 'new-sdk-token')
  assert.equal(sessions.has('expired-token'), false)
  client.auth.stopAutoRefresh()
})
