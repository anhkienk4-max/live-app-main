import assert from 'node:assert/strict'

// getSession may refresh internally even when background auto-refresh is off.
// Bind the resulting bearer only after GoTrue validates the exact actor.
export async function synchronizeCombinedSession(actor, sessions, now = Date.now()) {
  const current = await actor.client.auth.getSession()
  let session = current.data?.session
  let relogin = false
  if (current.error || !session || session.expires_at * 1000 <= now + 5 * 60_000) {
    const signedIn = await actor.client.auth.signInWithPassword({ email: actor.email, password: actor.password })
    assert.ifError(signedIn.error)
    session = signedIn.data?.session
    relogin = true
  }
  assert.ok(session?.access_token && session.expires_at * 1000 > now + 5 * 60_000,
    'COMBINED_STRICT_GOTRUE_FRESH_SESSION_REQUIRED')
  const verified = await actor.client.auth.getUser(session.access_token)
  assert.ifError(verified.error)
  assert.equal(verified.data.user?.id, actor.authUserId, 'COMBINED_STRICT_GOTRUE_SESSION_IDENTITY_MISMATCH')
  const changed = actor.token !== session.access_token
  sessions.delete(actor.token)
  actor.token = session.access_token
  sessions.set(actor.token, actor.client)
  return { actor_id: actor.businessUserId, auth_user_id: verified.data.user.id,
    verified_at: new Date(now).toISOString(), expires_at: new Date(session.expires_at * 1000).toISOString(),
    token_changed: changed, relogin, gotrue_identity_verified: true }
}
