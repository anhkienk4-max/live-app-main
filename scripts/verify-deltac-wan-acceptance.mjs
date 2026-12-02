#!/usr/bin/env node
/**
 * Executable WAN / CGNAT Acceptance Harness for Delta C (#189).
 *
 * Preconditions for an actual live WAN pass (`actual_wan_verified: true`):
 *   - `WAN_APP_ORIGIN` (HTTPS origin of deployed web app, e.g. https://ops5729.top)
 *   - `WAN_MEDIA_ORIGIN` (HTTPS origin of MediaMTX reverse proxy, e.g. https://media.ops5729.top)
 *   - `WAN_ADMIN_EMAIL` / `WAN_ADMIN_PASSWORD` (Publisher / Admin)
 *   - `WAN_LEADER_EMAIL` / `WAN_LEADER_PASSWORD` (Authorized Viewer 1)
 *   - `WAN_VIEWER2_EMAIL` / `WAN_VIEWER2_PASSWORD` (Optional Authorized Viewer 2)
 *   - `WAN_SHIFT_ID` (Target test shift where Leader is assigned/authorized to view)
 *   - `WAN_DISTINCT_NETWORK_CONFIRMED=true` + optional `WAN_VIEWER_PROXY_URL` when proving 2 separate external WAN networks.
 *
 * Usage:
 *   node scripts/verify-deltac-wan-acceptance.mjs --check-readiness-only
 *   node scripts/verify-deltac-wan-acceptance.mjs --turn-only
 */
import { writeFileSync } from 'node:fs'
import { chromium, firefox } from '@playwright/test'

const args = new Set(process.argv.slice(2))
const readinessOnly = args.has('--check-readiness-only')
const turnOnly = args.has('--turn-only')
const outArg = process.argv.find(item => item.startsWith('--output='))
const outputPath = outArg ? outArg.slice('--output='.length) : ''

function failClosedReport(blockers, extra = {}) {
  const report = {
    schema: 'rc19-w4-deltac-wan-acceptance/v1',
    executed_at: new Date().toISOString(),
    turn_only_mode: turnOnly,
    readiness_only_mode: readinessOnly,
    actual_wan_verified: false,
    release_status: 'HOLD_NO_GO',
    blockers,
    ...extra,
  }
  if (outputPath) {
    writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`)
  }
  console.log(JSON.stringify(report, null, 2))
  return report
}

function parseHttpsOrigin(raw, name) {
  if (!raw?.trim()) return { ok: false, blocker: `${name}_MISSING` }
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol !== 'https:' || parsed.pathname !== '/' || parsed.search || parsed.hash) {
      return { ok: false, blocker: `${name}_NOT_HTTPS_ROOT_ORIGIN` }
    }
    return { ok: true, origin: parsed.origin }
  } catch {
    return { ok: false, blocker: `${name}_INVALID_URL` }
  }
}

async function authenticatePage(page, appOrigin, email, password) {
  await page.goto(`${appOrigin}/login`, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-testid="email-input"], [data-testid="login-email"], input[type="email"]').first().fill(email)
  await page.locator('[data-testid="password-input"], [data-testid="login-password"], input[type="password"]').first().fill(password)
  await page.locator('[data-testid="email-login-btn"], [data-testid="login-submit"], button[type="submit"]').first().click()
  await page.waitForURL(url => !String(url).includes('/login'), { timeout: 25_000 })
}

async function main() {
  const appOriginCheck = parseHttpsOrigin(process.env.WAN_APP_ORIGIN, 'WAN_APP_ORIGIN')
  const mediaOriginCheck = parseHttpsOrigin(process.env.WAN_MEDIA_ORIGIN, 'WAN_MEDIA_ORIGIN')
  const blockers = []
  if (!appOriginCheck.ok) blockers.push(appOriginCheck.blocker)
  if (!mediaOriginCheck.ok) blockers.push(mediaOriginCheck.blocker)
  if (appOriginCheck.ok && mediaOriginCheck.ok && appOriginCheck.origin === mediaOriginCheck.origin) {
    blockers.push('WAN_ORIGIN_COLLISION')
  }

  const adminEmail = process.env.WAN_ADMIN_EMAIL?.trim()
  const adminPassword = process.env.WAN_ADMIN_PASSWORD?.trim()
  const leaderEmail = process.env.WAN_LEADER_EMAIL?.trim()
  const leaderPassword = process.env.WAN_LEADER_PASSWORD?.trim()
  const shiftId = process.env.WAN_SHIFT_ID?.trim()

  if (!readinessOnly) {
    if (!adminEmail || !adminPassword) blockers.push('WAN_ADMIN_CREDENTIALS_MISSING')
    if (!leaderEmail || !leaderPassword) blockers.push('WAN_LEADER_CREDENTIALS_MISSING')
    if (!shiftId) blockers.push('WAN_SHIFT_ID_MISSING')
  }

  if (blockers.length > 0 && readinessOnly) {
    failClosedReport(blockers, {
      preflight: {
        app_origin_configured: appOriginCheck.ok,
        media_origin_configured: mediaOriginCheck.ok,
        two_network_confirmed: process.env.WAN_DISTINCT_NETWORK_CONFIRMED === 'true',
      },
    })
    process.exit(0)
  }

  if (blockers.length > 0) {
    failClosedReport(blockers)
    process.exit(1)
  }

  const appOrigin = appOriginCheck.origin
  const mediaOrigin = mediaOriginCheck.origin

  // 1. Public JWKS + Anonymous Guard + CORS Preflight Checks
  const jwksRes = await fetch(`${appOrigin}/api/media/jwks`, { signal: AbortSignal.timeout(10_000) })
  const jwksBody = await jwksRes.json().catch(() => null)
  const anonViewerRes = await fetch(`${appOrigin}/api/media/viewer-grant`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shiftId: shiftId || 'probe_shift' }),
    signal: AbortSignal.timeout(10_000),
  })
  const samplePath = `/shift_probe_12345678/whep`
  const corsAllowed = await fetch(`${mediaOrigin}${samplePath}`, {
    method: 'OPTIONS',
    headers: {
      Origin: appOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'Authorization, Content-Type',
    },
    signal: AbortSignal.timeout(10_000),
  })
  const corsDenied = await fetch(`${mediaOrigin}${samplePath}`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://untrusted.example.invalid',
      'Access-Control-Request-Method': 'POST',
    },
    signal: AbortSignal.timeout(10_000),
  })

  const allowedOriginHeader = corsAllowed.headers.get('access-control-allow-origin')
  const deniedOriginHeader = corsDenied.headers.get('access-control-allow-origin')
  const preflight = {
    jwks_status: jwksRes.status,
    jwks_key_count: Array.isArray(jwksBody?.keys) ? jwksBody.keys.length : 0,
    anonymous_viewer_grant_status: anonViewerRes.status,
    cors_allowed_origin_exact: allowedOriginHeader === appOrigin,
    cors_rejected_foreign_origin: deniedOriginHeader !== '*' && deniedOriginHeader !== 'https://untrusted.example.invalid',
  }

  if (readinessOnly) {
    const readinessBlockers = []
    if (preflight.jwks_status !== 200 || preflight.jwks_key_count < 1) readinessBlockers.push('WAN_JWKS_UNAVAILABLE')
    if (preflight.anonymous_viewer_grant_status !== 401) readinessBlockers.push('WAN_ANON_GUARD_FAILED')
    if (!preflight.cors_allowed_origin_exact) readinessBlockers.push('WAN_CORS_ORIGIN_MISMATCH')
    if (!preflight.cors_rejected_foreign_origin) readinessBlockers.push('WAN_CORS_WILDCARD_OR_FOREIGN_LEAK')
    failClosedReport(readinessBlockers, { preflight })
    process.exit(readinessBlockers.length === 0 ? 0 : 1)
  }

  // 2. Real WAN Browser Publish -> Relay/ICE Verification -> Receive -> Teardown
  const browserType = process.env.WAN_BROWSER === 'firefox' ? firefox : chromium
  const browser = await browserType.launch({
    headless: true,
    args: browserType === chromium
      ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--no-sandbox']
      : undefined,
  })

  try {
    const pubCtx = await browser.newContext()
    const pubPage = await pubCtx.newPage()
    const viewerProxy = process.env.WAN_VIEWER_PROXY_URL?.trim()
    const viewCtx = await browser.newContext(viewerProxy ? { proxy: { server: viewerProxy } } : {})
    const viewPage = await viewCtx.newPage()

    await pubPage.addInitScript(({ forceRelay }) => {
      if (!forceRelay) return
      const NativePc = window.RTCPeerConnection
      window.RTCPeerConnection = function PatchedRtc(config = {}, ...rest) {
        return new NativePc({ ...config, iceTransportPolicy: 'relay' }, ...rest)
      }
      window.RTCPeerConnection.prototype = NativePc.prototype
    }, { forceRelay: turnOnly })

    await viewPage.addInitScript(({ forceRelay }) => {
      if (!forceRelay) return
      const NativePc = window.RTCPeerConnection
      window.RTCPeerConnection = function PatchedRtc(config = {}, ...rest) {
        return new NativePc({ ...config, iceTransportPolicy: 'relay' }, ...rest)
      }
      window.RTCPeerConnection.prototype = NativePc.prototype
    }, { forceRelay: turnOnly })

    await authenticatePage(pubPage, appOrigin, adminEmail, adminPassword)
    await authenticatePage(viewPage, appOrigin, leaderEmail, leaderPassword)

    const healthCheck = await pubPage.evaluate(async () => {
      const r = await fetch('/api/media/health', { credentials: 'same-origin', cache: 'no-store' })
      return { status: r.status, body: await r.json().catch(() => null) }
    })

    // Drive publish grant + WebRTC WHIP/WHEP negotiation + RTP stats over WAN origin
    const pubGrant = await pubPage.evaluate(async (id) => {
      const r = await fetch('/api/media/publisher-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start', shiftId: id }),
      })
      return { status: r.status, body: await r.json().catch(() => null) }
    }, shiftId)

    const viewGrant = await viewPage.evaluate(async (id) => {
      const r = await fetch('/api/media/publisher-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'viewer-grant', shiftId: id }),
      })
      return { status: r.status, body: await r.json().catch(() => null) }
    }, shiftId)

    let publisherStats = null
    let viewerStats = null
    if (pubGrant.status === 200 && viewGrant.status === 200 && pubGrant.body?.whipUrl && viewGrant.body?.whepUrl) {
      publisherStats = await pubPage.evaluate(async ({ whipUrl, token, iceServers, forceRelay }) => {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
        const pc = new RTCPeerConnection({ iceServers, ...(forceRelay ? { iceTransportPolicy: 'relay' } : {}) })
        for (const track of stream.getTracks()) pc.addTrack(track, stream)
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        await new Promise(resolve => {
          if (pc.iceGatheringState === 'complete') return resolve()
          const timer = setTimeout(resolve, 4000)
          pc.addEventListener('icegatheringstatechange', () => {
            if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve() }
          })
        })
        const whipRes = await fetch(whipUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${token}` },
          body: pc.localDescription?.sdp ?? '',
        })
        if (!whipRes.ok) {
          stream.getTracks().forEach(t => t.stop())
          pc.close()
          return { ok: false, status: whipRes.status }
        }
        await pc.setRemoteDescription({ type: 'answer', sdp: await whipRes.text() })
        await new Promise(resolve => setTimeout(resolve, 4000))
        const stats = await pc.getStats()
        const out = { ok: true, bytesSent: 0, packetsSent: 0, selectedPair: null }
        const candidates = new Map()
        stats.forEach(report => {
          if (report.type === 'local-candidate' || report.type === 'remote-candidate') candidates.set(report.id, report)
        })
        stats.forEach(report => {
          if (report.type === 'outbound-rtp') {
            out.bytesSent += report.bytesSent ?? 0
            out.packetsSent += report.packetsSent ?? 0
          } else if (report.type === 'candidate-pair' && report.state === 'succeeded') {
            out.selectedPair = {
              localType: candidates.get(report.localCandidateId)?.candidateType ?? null,
              remoteType: candidates.get(report.remoteCandidateId)?.candidateType ?? null,
              rtt: report.currentRoundTripTime ?? null,
            }
          }
        })
        window.__wanPubCleanup = () => {
          stream.getTracks().forEach(t => t.stop())
          pc.close()
        }
        return out
      }, { whipUrl: pubGrant.body.whipUrl, token: pubGrant.body.publishToken, iceServers: pubGrant.body.iceServers ?? [], forceRelay: turnOnly })

      viewerStats = await viewPage.evaluate(async ({ whepUrl, token, iceServers, forceRelay }) => {
        const pc = new RTCPeerConnection({ iceServers, ...(forceRelay ? { iceTransportPolicy: 'relay' } : {}) })
        pc.addTransceiver('video', { direction: 'recvonly' })
        pc.addTransceiver('audio', { direction: 'recvonly' })
        const offer = await pc.createOffer()
        await pc.setLocalDescription(offer)
        await new Promise(resolve => {
          if (pc.iceGatheringState === 'complete') return resolve()
          const timer = setTimeout(resolve, 4000)
          pc.addEventListener('icegatheringstatechange', () => {
            if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve() }
          })
        })
        const whepRes = await fetch(whepUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${token}` },
          body: pc.localDescription?.sdp ?? '',
        })
        if (!whepRes.ok) {
          pc.close()
          return { ok: false, status: whepRes.status }
        }
        await pc.setRemoteDescription({ type: 'answer', sdp: await whepRes.text() })
        await new Promise(resolve => setTimeout(resolve, 5000))
        const stats = await pc.getStats()
        const out = { ok: true, packetsReceived: 0, framesDecoded: 0, packetsLost: 0, jitter: null, selectedPair: null }
        const candidates = new Map()
        stats.forEach(report => {
          if (report.type === 'local-candidate' || report.type === 'remote-candidate') candidates.set(report.id, report)
        })
        stats.forEach(report => {
          if (report.type === 'inbound-rtp') {
            out.packetsReceived += report.packetsReceived ?? 0
            out.framesDecoded += report.framesDecoded ?? 0
            out.packetsLost += report.packetsLost ?? 0
            if (typeof report.jitter === 'number') out.jitter = report.jitter
          } else if (report.type === 'candidate-pair' && report.state === 'succeeded') {
            out.selectedPair = {
              localType: candidates.get(report.localCandidateId)?.candidateType ?? null,
              remoteType: candidates.get(report.remoteCandidateId)?.candidateType ?? null,
              rtt: report.currentRoundTripTime ?? null,
            }
          }
        })
        pc.close()
        return out
      }, { whepUrl: viewGrant.body.whepUrl, token: viewGrant.body.token, iceServers: viewGrant.body.iceServers ?? [], forceRelay: turnOnly })

      await pubPage.evaluate(() => { window.__wanPubCleanup?.() }).catch(() => undefined)
    }

    const rtpVerified = Boolean(
      publisherStats?.ok
      && publisherStats.packetsSent > 0
      && viewerStats?.ok
      && viewerStats.packetsReceived > 0
      && viewerStats.framesDecoded > 0
      && (!turnOnly || viewerStats.selectedPair?.localType === 'relay' || viewerStats.selectedPair?.remoteType === 'relay'),
    )

    const wanReport = {
      schema: 'rc19-w4-deltac-wan-acceptance/v1',
      executed_at: new Date().toISOString(),
      turn_only_mode: turnOnly,
      preflight,
      health_check: healthCheck,
      publisher_start_status: pubGrant.status,
      viewer_grant_status: viewGrant.status,
      publisher_stats: publisherStats,
      viewer_stats: viewerStats,
      rtp_verified: rtpVerified,
      distinct_network_confirmed: process.env.WAN_DISTINCT_NETWORK_CONFIRMED === 'true',
      actual_wan_verified: Boolean(
        preflight.jwks_status === 200
        && preflight.anonymous_viewer_grant_status === 401
        && preflight.cors_allowed_origin_exact
        && healthCheck.body?.wan_ready_for_validation === true
        && rtpVerified
        && process.env.WAN_DISTINCT_NETWORK_CONFIRMED === 'true',
      ),
    }

    await pubPage.evaluate(async (id) => {
      await fetch('/api/media/publisher-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'stop', shiftId: id }),
      }).catch(() => undefined)
    }, shiftId)

    await viewCtx.close()
    await pubCtx.close()

    if (outputPath) {
      writeFileSync(outputPath, `${JSON.stringify(wanReport, null, 2)}\n`)
    }
    console.log(JSON.stringify(wanReport, null, 2))
    process.exit(wanReport.actual_wan_verified ? 0 : 1)
  } finally {
    await browser.close()
  }
}

main().catch(error => {
  failClosedReport(['WAN_RUNNER_EXECUTION_FAILED'], {
    error: error instanceof Error ? error.message : String(error),
  })
  process.exit(1)
})
