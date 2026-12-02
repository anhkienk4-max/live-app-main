import './rc19-live-viewer-polling.test.mjs'
import './webrtc-session-transport.test.mjs'
import './media-grant-lifecycle.test.mjs'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign as signEs256 } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createGatewayServer } from '@/scripts/live-media-gateway-sidecar.mjs'
import {
  generateSyntheticSdpOffer,
  isWebRtcSupported,
  publishWhipSession,
  resolveWebRtcIceServers,
  subscribeWhepSession,
} from '@/lib/media/webrtcClient'
import { requestPublishSessionStop } from '@/lib/media/liveTabGatewayClient'
import { createMediaHealthHandler, evaluateMediaWanReadiness } from '@/lib/server/mediaHealthHandler'
import { resolveServerMediaIceServers } from '@/lib/server/mediaViewerKey'

describe('RC19 W4 Delta C: WebRTC WHIP/WHEP Protocol Contracts', () => {
  it('isWebRtcSupported reports false in Node environment without global window', () => {
    assert.equal(isWebRtcSupported(), false)
  })

  it('publishWhipSession and subscribeWhepSession fail-closed when WebRTC is unsupported', async () => {
    await assert.rejects(
      async () =>
        publishWhipSession({
          stream: {} as MediaStream,
          whipUrl: 'http://127.0.0.1:8889/shift_test/whip',
          token: 'mock-token',
        }),
      /WEBRTC_UNSUPPORTED/,
    )

    await assert.rejects(
      async () =>
        subscribeWhepSession({
          whepUrl: 'http://127.0.0.1:8889/shift_test/whep',
          token: 'mock-token',
          onTrack: () => undefined,
        }),
      /WEBRTC_UNSUPPORTED/,
    )
  })

  it('generateSyntheticSdpOffer produces RFC-compliant SDP with bundle, video and audio m-lines', () => {
    const sdpWithAudio = generateSyntheticSdpOffer({ includeAudio: true })
    assert.ok(sdpWithAudio.includes('v=0'))
    assert.ok(sdpWithAudio.includes('m=video 9 UDP/TLS/RTP/SAVPF 96'))
    assert.ok(sdpWithAudio.includes('m=audio 9 UDP/TLS/RTP/SAVPF 111'))
    assert.ok(sdpWithAudio.includes('a=group:BUNDLE 0 1'))
    assert.ok(sdpWithAudio.includes('a=ice-ufrag:'))
    assert.ok(sdpWithAudio.includes('a=fingerprint:sha-256'))

    const sdpNoAudio = generateSyntheticSdpOffer({ includeAudio: false })
    assert.ok(sdpNoAudio.includes('m=video 9 UDP/TLS/RTP/SAVPF 96'))
    assert.ok(!sdpNoAudio.includes('m=audio 9'))
    assert.ok(sdpNoAudio.includes('a=group:BUNDLE 0'))
  })

  it('Gateway Sidecar verifies real SDP negotiation for WHIP ingest and WHEP egress with JWT guards', async () => {
    const kp = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const kid = 'deltac-webrtc-test'
    const jwk = { ...kp.publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'ES256' }

    const jwksServer = createServer((req, res) => {
      if (req.url === '/jwks') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ keys: [jwk] }))
        return
      }
      res.writeHead(404).end()
    })

    jwksServer.listen(0, '127.0.0.1')
    await once(jwksServer, 'listening')
    const jwksPort = (jwksServer.address() as { port: number }).port

    const gateway = createGatewayServer({
      expectedIssuer: 'https://ops5729.top',
      expectedAudience: 'ada-media-monitor',
      jwksUrl: `http://127.0.0.1:${jwksPort}/jwks`,
    })

    gateway.listen(0, '127.0.0.1')
    await once(gateway, 'listening')
    const gatewayPort = (gateway.address() as { port: number }).port

    const signToken = (action: 'publish' | 'read', path: string, delta = 90) => {
      const now = Math.floor(Date.now() / 1000)
      const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
      const header = enc({ alg: 'ES256', typ: 'JWT', kid })
      const payload = enc({
        iss: 'https://ops5729.top',
        aud: 'ada-media-monitor',
        sub: 'usr_actor_01',
        iat: now,
        nbf: now - 1,
        exp: now + delta,
        mediamtx_permissions: [{ action, path }],
      })
      const message = `${header}.${payload}`
      const signature = signEs256('sha256', Buffer.from(message), {
        key: kp.privateKey,
        dsaEncoding: 'ieee-p1363',
      }).toString('base64url')
      return `${message}.${signature}`
    }

    try {
      const roomPath = 'shift_webrtc_01'
      const sdpOffer = generateSyntheticSdpOffer({ includeAudio: true })

      // 1. Negative: Unauthorized WHIP POST (no token) -> 401
      const resNoAuth = await fetch(`http://127.0.0.1:${gatewayPort}/${roomPath}/whip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/sdp' },
        body: sdpOffer,
      })
      assert.equal(resNoAuth.status, 401)

      // 2. Negative: Wrong permission (read token on WHIP publish) -> 403
      const readToken = signToken('read', roomPath)
      const resWrongAction = await fetch(`http://127.0.0.1:${gatewayPort}/${roomPath}/whip`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          Authorization: `Bearer ${readToken}`,
        },
        body: sdpOffer,
      })
      assert.equal(resWrongAction.status, 403)

      // 3. Positive: Authorized WHIP POST with SDP offer -> 201 Created with SDP Answer & Location header
      const pubToken = signToken('publish', roomPath)
      const resWhip = await fetch(`http://127.0.0.1:${gatewayPort}/${roomPath}/whip`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          Authorization: `Bearer ${pubToken}`,
        },
        body: sdpOffer,
      })
      assert.equal(resWhip.status, 201)
      assert.equal(resWhip.headers.get('content-type'), 'application/sdp')
      const location = resWhip.headers.get('location')
      assert.ok(location?.includes(`/${roomPath}/whip/`))
      const answerSdp = await resWhip.text()
      assert.ok(answerSdp.includes('v=0'))
      assert.ok(answerSdp.includes('m=video'))
      assert.ok(answerSdp.includes('m=audio'))
      assert.ok(answerSdp.includes('a=setup:active'))

      // 4. Duplicate publisher guard: Second WHIP on same room -> 409
      const pubToken2 = signToken('publish', roomPath)
      const resDup = await fetch(`http://127.0.0.1:${gatewayPort}/${roomPath}/whip`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          Authorization: `Bearer ${pubToken2}`,
        },
        body: sdpOffer,
      })
      assert.equal(resDup.status, 409)

      // 5. Positive: WHEP Egress for Viewer with read token -> 201 Created with SDP Answer & Location
      const resWhep = await fetch(`http://127.0.0.1:${gatewayPort}/${roomPath}/whep`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          Authorization: `Bearer ${readToken}`,
        },
        body: sdpOffer,
      })
      assert.equal(resWhep.status, 201)
      assert.equal(resWhep.headers.get('content-type'), 'application/sdp')
      assert.ok(resWhep.headers.get('location')?.includes(`/${roomPath}/whep/`))

      // 6. Second Independent Viewer connects simultaneously -> 201 Created
      const readTokenViewer2 = signToken('read', roomPath)
      const resWhep2 = await fetch(`http://127.0.0.1:${gatewayPort}/${roomPath}/whep`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          Authorization: `Bearer ${readTokenViewer2}`,
        },
        body: sdpOffer,
      })
      assert.equal(resWhep2.status, 201)

      // 7. Isolation: Viewer attempting to read unstarted room -> 404
      const otherRoomToken = signToken('read', 'shift_other_room')
      const resWhepOther = await fetch(`http://127.0.0.1:${gatewayPort}/shift_other_room/whep`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          Authorization: `Bearer ${otherRoomToken}`,
        },
        body: sdpOffer,
      })
      assert.equal(resWhepOther.status, 404)

      // 8. Teardown: DELETE on WHIP location -> 200, then WHEP returns 404
      const resDelete = await fetch(`http://127.0.0.1:${gatewayPort}/${roomPath}/whip`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${pubToken}`,
        },
      })
      assert.equal(resDelete.status, 200)

      const resAfterDelete = await fetch(`http://127.0.0.1:${gatewayPort}/${roomPath}/whep`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sdp',
          Authorization: `Bearer ${readToken}`,
        },
        body: sdpOffer,
      })
      assert.equal(resAfterDelete.status, 404)
    } finally {
      gateway.close()
      jwksServer.close()
    }
  })
})

describe('RC19 W4 Delta C: Server-side ICE / TURN Convergence & Validation', () => {
  it('resolveWebRtcIceServers isolates loopback, preserves server-issued TURN credentials, and forbids secrets in NEXT_PUBLIC_*', () => {
    assert.deepEqual(resolveWebRtcIceServers('http://127.0.0.1:8889/shift_1/whip', undefined, ''), [])
    assert.deepEqual(resolveWebRtcIceServers('https://media.ops5729.top/shift_1/whip', undefined, ''), [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ])
    const turnGrant = resolveWebRtcIceServers('https://media.ops5729.top/shift_1/whep', [
      { urls: ['turns:turn.ops5729.top:5349?transport=tcp', 'turn:turn.ops5729.top:3478'], username: 'u1', credential: 'c1' },
    ])
    assert.deepEqual(turnGrant, [
      { urls: ['turns:turn.ops5729.top:5349?transport=tcp', 'turn:turn.ops5729.top:3478'], username: 'u1', credential: 'c1' },
    ])
    const publicStun = resolveWebRtcIceServers(
      'https://media.ops5729.top/shift_1/whep',
      undefined,
      JSON.stringify([{ urls: 'stun:stun.example.test:3478' }]),
    )
    assert.deepEqual(publicStun, [{ urls: 'stun:stun.example.test:3478' }])
    assert.throws(
      () => resolveWebRtcIceServers(
        'https://media.ops5729.top/shift_1/whep',
        undefined,
        JSON.stringify([{ urls: 'turns:relay.example.test:5349', username: 't', credential: 'static_secret' }]),
      ),
      /MEDIA_PUBLIC_TURN_SECRET_FORBIDDEN/,
    )
    assert.throws(
      () => resolveWebRtcIceServers(
        'https://media.ops5729.top/shift_1/whep',
        undefined,
        JSON.stringify([{ urls: 'https://malicious.example.test' }]),
      ),
      /MEDIA_ICE_SERVERS_INVALID/,
    )
    assert.throws(
      () => resolveWebRtcIceServers('https://media.ops5729.top/shift_1/whip', [{ urls: 'https://not-an-ice-server.example.test' }]),
      /MEDIA_ICE_SERVERS_INVALID/,
    )
  })

  it('resolveServerMediaIceServers issues time-bounded HMAC-SHA1 TURN REST credentials and fails closed on misconfig or NEXT_PUBLIC secret leak', () => {
    const now = 1_700_000_000_000
    assert.deepEqual(resolveServerMediaIceServers({ mediaOrigin: 'http://127.0.0.1:8889', now, env: {} }), [])
    const turnIssued = resolveServerMediaIceServers({
      mediaOrigin: 'https://media.ops5729.top',
      sub: 'user-123',
      now,
      ttlSeconds: 90,
      env: {
        MEDIA_ICE_SERVERS: JSON.stringify([{ urls: 'stun:stun.cloudflare.com:3478' }]),
        MEDIA_TURN_URLS: 'turns:turn.ops5729.top:5349?transport=tcp,turn:turn.ops5729.top:3478',
        MEDIA_TURN_SHARED_SECRET: 'super_server_only_secret',
      },
    })
    assert.equal(turnIssued.length, 2)
    assert.deepEqual(turnIssued[0], { urls: 'stun:stun.cloudflare.com:3478' })
    assert.deepEqual(turnIssued[1]?.urls, ['turns:turn.ops5729.top:5349?transport=tcp', 'turn:turn.ops5729.top:3478'])
    assert.equal(turnIssued[1]?.username, '1700000090:user-123')
    assert.ok(typeof turnIssued[1]?.credential === 'string' && turnIssued[1]!.credential!.length > 10)
    assert.notEqual(turnIssued[1]?.credential, 'super_server_only_secret')

    assert.throws(
      () => resolveServerMediaIceServers({
        mediaOrigin: 'https://media.ops5729.top',
        env: { NEXT_PUBLIC_MEDIA_TURN_SHARED_SECRET: 'leaked' },
      }),
      /MEDIA_PUBLIC_TURN_SECRET_FORBIDDEN/,
    )
    assert.throws(
      () => resolveServerMediaIceServers({
        mediaOrigin: 'https://media.ops5729.top',
        env: { MEDIA_TURN_URLS: 'turns:turn.ops5729.top:5349' },
      }),
      /MEDIA_TURN_CONFIG_INCOMPLETE/,
    )
    for (const invalidServerIce of [
      [{ urls: 'https://bad.example.test' }],
      [{ urls: 'stun:relay.example.test:65536' }],
      [{ urls: 'stun:user@relay.example.test' }],
      [{ urls: 'stun:relay.example.test:3478?transport=udp' }],
      [{ urls: 'turn:relay.example.test:3478' }],
      [{ urls: 'stun:stun.cloudflare.com:3478', username: 'unexpected', credential: 'c' }],
    ]) {
      assert.throws(
        () => resolveServerMediaIceServers({
          mediaOrigin: 'https://media.ops5729.top',
          env: { MEDIA_ICE_SERVERS: JSON.stringify(invalidServerIce) },
        }),
        /MEDIA_ICE_SERVERS_INVALID/,
      )
    }
  })
})

describe('Previous WebRTC unit checks', () => {
  it('resolveWebRtcIceServers handles loopback empty list cleanly', () => {
    assert.deepEqual(resolveWebRtcIceServers('http://localhost:8889/shift_1/whip', undefined, ''), [])
  })

  it('requestPublishSessionStop passes keepalive: true when requested for browser pagehide teardown', async () => {
    const originalFetch = globalThis.fetch
    let capturedInit: RequestInit | undefined
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedInit = init
      return new Response(JSON.stringify({ ok: true, stopped: true }), { status: 200 })
    }) as typeof fetch
    try {
      await requestPublishSessionStop({ shiftId: 'shift_unload_1', sessionId: 'sess_1', keepalive: true })
      assert.equal(capturedInit?.method, 'POST')
      assert.equal(capturedInit?.keepalive, true)
      assert.equal(capturedInit?.credentials, 'same-origin')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('evaluateMediaWanReadiness and createMediaHealthHandler fail closed without leaking secrets', async () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()

    const unconfigured = evaluateMediaWanReadiness({ MEDIA_VIEWER_ENABLED: 'false' })
    assert.equal(unconfigured.ok, false)
    assert.equal(unconfigured.wan_ready_for_validation, false)
    assert.equal(unconfigured.actual_wan_verified, false)
    assert.equal(unconfigured.release_status, 'HOLD_NO_GO')
    assert.ok(unconfigured.blockers.includes('MEDIA_VIEWER_DISABLED'))

    const configured = evaluateMediaWanReadiness({
      MEDIA_VIEWER_ENABLED: 'true',
      MEDIA_JWT_KID: 'prod-k1',
      MEDIA_JWT_ES256_PRIVATE_KEY_PEM: privatePem,
      MEDIA_APP_ORIGIN: 'https://ops5729.top',
      MEDIA_JWT_ISSUER: 'https://ops5729.top',
      MEDIA_PUBLIC_HLS_ORIGIN: 'https://media.ops5729.top',
      MEDIA_TURN_URLS: 'turns:turn.ops5729.top:5349?transport=tcp,turn:turn.ops5729.top:3478?transport=udp',
      MEDIA_TURN_SHARED_SECRET: 'top-secret-turn-hmac-do-not-expose',
    })
    assert.equal(configured.ok, true)
    assert.equal(configured.media_signing_ready, true)
    assert.equal(configured.app_origin_https, true)
    assert.equal(configured.media_origin_https, true)
    assert.equal(configured.origin_isolated, true)
    assert.equal(configured.turn_configured, true)
    assert.equal(configured.turn_tls_configured, true)
    assert.equal(configured.turn_tcp_configured, true)
    assert.equal(configured.wan_ready_for_validation, true)
    assert.equal(configured.actual_wan_verified, false)
    assert.equal(configured.release_status, 'HOLD_NO_GO')
    assert.equal(JSON.stringify(configured).includes('top-secret-turn-hmac-do-not-expose'), false)
    assert.equal(JSON.stringify(configured).includes('PRIVATE KEY'), false)

    const handler = createMediaHealthHandler({
      resolveUser: async () => null,
    })
    const anonRes = await handler.GET(new Request('https://ops5729.top/api/media/health'))
    assert.equal(anonRes.status, 401)
  })
})

