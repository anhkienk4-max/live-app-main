import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHmac } from 'node:crypto'
import { resolveServerMediaIceServers } from '@/lib/server/mediaViewerKey'

const mediaOrigin = 'https://media.example.test'
test('server TURN handoff signs bounded actor credentials without exposing shared secret', () => {
  const now = 1800000000000
  const env = { MEDIA_TURN_URLS: 'turns:relay.example.test:5349?transport=tcp', MEDIA_TURN_SHARED_SECRET: 'synthetic-server-only-secret' }
  const [grant] = resolveServerMediaIceServers({ mediaOrigin, sub: 'worker', now, ttlSeconds: 900, env })
  assert.equal(grant.username, `${Math.floor(now / 1000) + 300}:worker`)
  assert.equal(grant.credential, createHmac('sha1', env.MEDIA_TURN_SHARED_SECRET).update(grant.username!).digest('base64'))
  assert.ok(!JSON.stringify(grant).includes(env.MEDIA_TURN_SHARED_SECRET))
})
test('server ICE rejects invalid and incomplete configuration and public TURN secrets', () => {
  for (const env of [
    { MEDIA_TURN_URLS: 'turn:relay.example.test' },
    { MEDIA_TURN_SHARED_SECRET: 'synthetic' },
    { NEXT_PUBLIC_MEDIA_TURN_SHARED_SECRET: 'synthetic' },
    { NEXT_PUBLIC_MEDIA_ICE_SERVERS: '[{"urls":"turn:relay.example.test","username":"u","credential":"secret"}]' },
    { MEDIA_ICE_SERVERS: '[{"urls":"https://invalid.example.test"}]' },
    { MEDIA_ICE_SERVERS: '[{"urls":"turn:relay.example.test"}]' },
  ]) assert.throws(() => resolveServerMediaIceServers({ mediaOrigin, env }), /MEDIA_/)
})
test('server ICE preserves explicit authorized config and separates loopback from WAN defaults', () => {
  assert.deepEqual(resolveServerMediaIceServers({ mediaOrigin: 'http://127.0.0.1:8889', env: {} }), [])
  assert.equal(resolveServerMediaIceServers({ mediaOrigin, env: {} }).length, 2)
  const servers = [{ urls: 'turns:relay.example.test:5349', username: 'temporary', credential: 'temporary-credential' }]
  assert.deepEqual(resolveServerMediaIceServers({ mediaOrigin, env: { MEDIA_ICE_SERVERS: JSON.stringify(servers) } }), servers)
})
