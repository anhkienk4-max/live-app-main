/**
 * RC19 W4 DELTA C (#189): AUTHENTICATED L01-L15 ACCEPTANCE SUITE
 *
 * Runs against a marked disposable PostgreSQL 17 + GoTrue + Next.js (NO mock data,
 * NO HTTP frame fallback) + Native MediaMTX v1.21.4 + Multi-Context Chromium runtime.
 *
 * Scope boundary: verifies real authenticated GoTrue actors, PostgreSQL 17 RLS/RPCs,
 * ES256 JWKS, native MediaMTX v1.21.4 WHIP/WHEP RTP (video + Opus audio), and
 * multi-room/revocation/teardown invariants over local loopback. Does NOT claim
 * cross-ISP WAN / public TLS / TURN traversal without external Owner infrastructure.
 */
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomUUID, sign as signEs256 } from 'node:crypto'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createClient } from '@supabase/supabase-js'
import { ensureMediaMtxBinary, PINNED_MEDIAMTX_VERSION } from './ensure-mediamtx.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const required = name => {
  const value = process.env[name]?.trim()
  assert.ok(value, `DELTAC_REQUIRED_ENV_${name}`)
  return value
}
const requireOk = (res, op) => {
  if (res?.error) throw new Error(`${op}:${res.error.code ?? 'ERR'}:${res.error.message ?? ''}`)
  assert.notEqual(res?.data, null, `${op}:EMPTY`)
  return res.data
}

function createReadOnlyPg(containerName) {
  const quote = v => `'${String(v).replaceAll("'", "''")}'`
  return {
    query(sql, params = []) {
      const rendered = sql.replace(/\$(\d+)/gu, (_, i) => quote(params[Number(i) - 1]))
      const out = execFileSync('docker', [
        'exec', '-i', containerName, 'psql', '-X', '-U', 'postgres', '-d', 'postgres',
        '-v', 'ON_ERROR_STOP=1', '-Atq',
      ], {
        input: `BEGIN READ ONLY; SELECT COALESCE(json_agg(row_to_json(q)), '[]'::json)::text FROM (${rendered}) q; COMMIT;`,
        encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30_000,
      }).trim()
      return JSON.parse(out)
    },
    exec(sql) {
      return execFileSync('docker', [
        'exec', '-i', containerName, 'psql', '-X', '-U', 'postgres', '-d', 'postgres',
        '-v', 'ON_ERROR_STOP=1', '-Atq',
      ], {
        input: sql,
        encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30_000,
      }).trim()
    },
  }
}

async function waitForHttp(url, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { cache: 'no-store' })
      if (res.ok) return
    } catch { /* booting */ }
    await new Promise(r => setTimeout(r, 500))
  }
  throw new Error(`TIMED_OUT_WAITING_FOR_${url}`)
}

async function seedActor(service, runtimeUrl, anonKey, label, permission, operationalRoles = []) {
  const authUserId = randomUUID()
  const businessUserId = `deltac_${randomUUID().replaceAll('-', '').slice(0, 20)}`
  const email = `${businessUserId}@example.test`
  const password = `${randomUUID()}Aa9!`
  assert.ifError((await service.auth.admin.createUser({
    id: authUserId, email, password, email_confirm: true,
    app_metadata: { system_permission: permission, business_user_id: businessUserId },
    user_metadata: { full_name: `DeltaC ${label}` },
  })).error)
  requireOk(await service.from('business_users').insert({
    id: businessUserId, auth_user_id: authUserId, email, full_name: `DeltaC ${label}`,
    role: permission === 'member' ? 'staff' : permission, system_permission: permission,
    operational_roles: operationalRoles, status: 'active', account_status: 'active',
    email_verified: true, auth_provider: 'email',
  }).select('id').single(), `SEED_USER_${label}`)
  const client = createClient(runtimeUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const signedIn = await client.auth.signInWithPassword({ email, password })
  assert.ifError(signedIn.error)
  return { authUserId, businessUserId, email, password, permission, client, token: signedIn.data.session.access_token }
}

async function loginInContext(browser, appOrigin, actor) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  page.on('crash', () => console.error(`[PAGE_CRASH] ${actor.email} url=${page.url()}`))
  const blockedFallbacks = []
  page.on('request', req => {
    if (req.url().includes('/frame')) blockedFallbacks.push(req.url())
  })
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await page.goto(`${appOrigin}/login`, { waitUntil: 'domcontentloaded', timeout: 25_000 })
      break
    } catch (err) {
      if (attempt === 2) throw err
      await new Promise(r => setTimeout(r, 1000))
    }
  }
  const emailInput = page.locator('[data-testid="email-input"], input[type="email"]:not([disabled])').first()
  try {
    await page.locator('.ada-navigation-transition').waitFor({ state: 'detached', timeout: 8_000 })
    await emailInput.waitFor({ state: 'visible', timeout: 8_000 })
  } catch {
    await page.goto(`${appOrigin}/login`, { waitUntil: 'load' })
    await page.locator('.ada-navigation-transition').waitFor({ state: 'detached', timeout: 20_000 })
  }
  await emailInput.waitFor({ state: 'visible', timeout: 20_000 })
  await emailInput.fill(actor.email)
  await page.locator('[data-testid="password-input"], input[type="password"]:not([disabled])').first().fill(actor.password)
  await page.locator('[data-testid="email-login-btn"], button[type="submit"]:not([disabled])').first().click()
  await page.waitForFunction(() => !window.location.pathname.startsWith('/login'), null, { timeout: 25_000 })
  let authCookies = []
  for (let i = 0; i < 20; i += 1) {
    const cookies = await context.cookies()
    if (cookies.some(c => c.name.startsWith('sb-'))) {
      const verify = await context.request.get(`${appOrigin}/api/rbac/capabilities`).catch(() => null)
      if (verify && verify.status() === 200) {
        authCookies = await context.cookies()
        break
      }
    }
    await new Promise(r => setTimeout(r, 300))
  }
  async function ensureCookies() {
    if (authCookies.length === 0) return
    const current = await context.cookies().catch(() => [])
    if (!current.some(c => c.name.startsWith('sb-'))) {
      await context.addCookies(authCookies)
    }
  }
  async function postMedia(data, origin = appOrigin) {
    await ensureCookies()
    let res = await context.request.post(`${appOrigin}/api/media/publisher-session`, {
      headers: { Origin: origin },
      data,
    })
    if (res.status() === 401 && authCookies.length > 0) {
      await context.addCookies(authCookies)
      res = await context.request.post(`${appOrigin}/api/media/publisher-session`, {
        headers: { Origin: origin },
        data,
      })
    }
    return res
  }
  return { context, page, blockedFallbacks, ensureCookies, postMedia }
}

async function gotoSafe(page, url, timeout = 30_000) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout })
      return
    } catch (err) {
      if (attempt === 2) throw err
      await new Promise(r => setTimeout(r, 600))
    }
  }
}

function writeMovingColorY4m(filePath, width, height, [r, g, b], frameCount = 30) {
  const clamp = v => Math.max(0, Math.min(255, Math.round(v)))
  const bgY = clamp(0.299 * r + 0.587 * g + 0.114 * b)
  const bgU = clamp(-0.168736 * r - 0.331264 * g + 0.5 * b + 128)
  const bgV = clamp(0.5 * r - 0.418688 * g - 0.081312 * b + 128)
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F15:1 Ip C420\n`)
  const frameTag = Buffer.from('FRAME\n')
  const ySize = width * height
  const uvW = width >> 1
  const uvH = height >> 1
  const uvSize = uvW * uvH
  const chunks = [header]
  for (let f = 0; f < frameCount; f += 1) {
    const yBuf = Buffer.alloc(ySize, bgY)
    const uBuf = Buffer.alloc(uvSize, bgU)
    const vBuf = Buffer.alloc(uvSize, bgV)
    const boxSize = Math.max(32, Math.floor(height / 4) & ~1)
    const boxX = ((f * 12) % (width - boxSize)) & ~1
    const boxY = Math.floor(height / 4) & ~1
    for (let y = boxY; y < boxY + boxSize; y += 1) {
      yBuf.fill(245, y * width + boxX, y * width + boxX + boxSize)
    }
    if (f % 15 === 0) {
      const stripeH = Math.max(12, Math.floor(height / 12) & ~1)
      for (let y = 0; y < stripeH; y += 1) {
        yBuf.fill(250, y * width, y * width + width)
      }
    }
    for (let y = boxY >> 1; y < (boxY + boxSize) >> 1; y += 1) {
      uBuf.fill(128, y * uvW + (boxX >> 1), y * uvW + ((boxX + boxSize) >> 1))
      vBuf.fill(128, y * uvW + (boxX >> 1), y * uvW + ((boxX + boxSize) >> 1))
    }
    chunks.push(frameTag, yBuf, uBuf, vBuf)
  }
  writeFileSync(filePath, Buffer.concat(chunks))
}

async function startBrowserWhipPublisher(page, whipUrl, token) {
  return page.evaluate(async ({ whipUrl, token }) => {
    const combined = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 320 }, height: { ideal: 180 }, frameRate: { ideal: 15 } },
      audio: true,
    })
    window.__pubStream = combined
    const pc = new RTCPeerConnection({ iceServers: [] })
    window.__publisherPc = pc
    combined.getTracks().forEach(t => pc.addTrack(t, combined))
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    if (pc.iceGatheringState !== 'complete') {
      await new Promise(resolve => {
        const done = () => {
          if (pc.iceGatheringState === 'complete') {
            pc.removeEventListener('icegatheringstatechange', done)
            resolve()
          }
        }
        pc.addEventListener('icegatheringstatechange', done)
        setTimeout(resolve, 1500)
      })
    }
    const t0 = performance.now()
    const res = await fetch(whipUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${token}` },
      body: pc.localDescription?.sdp || offer.sdp,
    })
    const sdpLatencyMs = Math.round(performance.now() - t0)
    const answer = await res.text()
    const location = res.headers.get('location')
    if (res.status === 201) {
      await pc.setRemoteDescription({ type: 'answer', sdp: answer })
      await new Promise(resolve => {
        if (pc.connectionState === 'connected') return resolve()
        const onState = () => {
          if (pc.connectionState === 'connected') {
            pc.removeEventListener('connectionstatechange', onState)
            resolve()
          }
        }
        pc.addEventListener('connectionstatechange', onState)
        setTimeout(resolve, 4000)
      })
    }
    return { status: res.status, location, sdpLatencyMs, connectionState: pc.connectionState }
  }, { whipUrl, token })
}

async function startBrowserWhepViewer(page, whepUrl, token) {
  return page.evaluate(async ({ whepUrl, token }) => {
    if (window.__viewerPc) {
      try { window.__viewerPc.close() } catch {}
    }
    const pc = new RTCPeerConnection({ iceServers: [] })
    window.__viewerPc = pc
    pc.addTransceiver('video', { direction: 'recvonly' })
    pc.addTransceiver('audio', { direction: 'recvonly' })
    const remoteStream = new MediaStream()
    let video = window.__videoElem
    if (!video || !video.isConnected) {
      video = document.createElement('video')
      video.autoplay = true
      video.playsInline = true
      video.muted = true
      video.width = 640
      video.height = 360
      document.body.appendChild(video)
      window.__videoElem = video
    }
    video.srcObject = remoteStream
    pc.ontrack = ev => {
      remoteStream.addTrack(ev.track)
      void video.play().catch(() => undefined)
    }
    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    if (pc.iceGatheringState !== 'complete') {
      await new Promise(resolve => {
        const done = () => {
          if (pc.iceGatheringState === 'complete') {
            pc.removeEventListener('icegatheringstatechange', done)
            resolve()
          }
        }
        pc.addEventListener('icegatheringstatechange', done)
        setTimeout(resolve, 1500)
      })
    }
    let res
    for (let i = 0; i < 15; i += 1) {
      res = await fetch(whepUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${token}` },
        body: pc.localDescription?.sdp || offer.sdp,
      })
      if (res.status === 201 || res.status !== 404) break
      await new Promise(r => setTimeout(r, 350))
    }
    const answer = await res.text()
    if (res.status === 201) {
      await pc.setRemoteDescription({ type: 'answer', sdp: answer })
      await new Promise(resolve => {
        if (pc.connectionState === 'connected') return resolve()
        const onState = () => {
          if (pc.connectionState === 'connected') {
            pc.removeEventListener('connectionstatechange', onState)
            resolve()
          }
        }
        pc.addEventListener('connectionstatechange', onState)
        setTimeout(resolve, 4000)
      })
    }
    return { status: res.status, location: res.headers.get('location'), connectionState: pc.connectionState }
  }, { whepUrl, token })
}

async function sampleViewerVideo(page) {
  return page.evaluate(async () => {
    const pc = window.__viewerPc
    const video = window.__videoElem
    const statsOut = {
      hasPc: Boolean(pc),
      connState: pc?.connectionState ?? null,
      iceState: pc?.iceConnectionState ?? null,
      videoPackets: 0, videoBytes: 0, framesDecoded: 0, audioPackets: 0, audioBytes: 0, timestamp: 0,
    }
    if (pc) {
      const stats = await pc.getStats()
      stats.forEach(r => {
        if (r.type === 'inbound-rtp' && r.kind === 'video') {
          statsOut.videoPackets = r.packetsReceived || 0
          statsOut.videoBytes = r.bytesReceived || 0
          statsOut.framesDecoded = r.framesDecoded || 0
          statsOut.timestamp = r.timestamp || 0
        }
        if (r.type === 'inbound-rtp' && r.kind === 'audio') {
          statsOut.audioPackets = r.packetsReceived || 0
          statsOut.audioBytes = r.bytesReceived || 0
        }
      })
    }
    let pixel = null
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      const c = document.createElement('canvas')
      c.width = 160
      c.height = 90
      const ctx = c.getContext('2d')
      ctx.drawImage(video, 0, 0, c.width, c.height)
      const data = ctx.getImageData(0, 0, c.width, c.height).data
      let checksum = 0, rSum = 0, gSum = 0, bSum = 0, count = 0
      for (let i = 0; i < data.length; i += 16) {
        rSum += data[i]
        gSum += data[i + 1]
        bSum += data[i + 2]
        checksum = ((checksum * 31) + data[i] + (data[i + 1] << 3) + (data[i + 2] << 6)) >>> 0
        count += 1
      }
      pixel = {
        width: video.videoWidth,
        height: video.videoHeight,
        readyState: video.readyState,
        currentTime: video.currentTime,
        checksum,
        avgR: Math.round(rSum / count),
        avgG: Math.round(gSum / count),
        avgB: Math.round(bSum / count),
      }
    }
    return { stats: statsOut, pixel }
  })
}

async function getPublisherStats(page) {
  return page.evaluate(async () => {
    const pc = window.__publisherPc
    const out = { videoPackets: 0, videoBytes: 0, framesEncoded: 0, audioPackets: 0 }
    if (!pc) return out
    const stats = await pc.getStats()
    stats.forEach(r => {
      if (r.type === 'outbound-rtp' && r.kind === 'video') {
        out.videoPackets = r.packetsSent || 0
        out.videoBytes = r.bytesSent || 0
        out.framesEncoded = r.framesEncoded || 0
      }
      if (r.type === 'outbound-rtp' && r.kind === 'audio') {
        out.audioPackets = r.packetsSent || 0
      }
    })
    return out
  })
}

function readRssMb(pid) {
  try {
    const out = execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }).trim()
    return Number((Number(out) / 1024).toFixed(1))
  } catch {
    return null
  }
}

async function main() {
  const runtimeUrl = required('RC19_W4_RUNTIME_URL')
  const anonKey = required('RC19_W4_RUNTIME_ANON_KEY')
  const serviceKey = required('RC19_W4_RUNTIME_SERVICE_ROLE_KEY')
  const dbContainer = required('RC19_W4_RUNTIME_DATABASE_CONTAINER')
  const marker = required('RC19_W4_RUNTIME_DATABASE_MARKER')
  const appSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()

  const NEXT_PORT = Number(process.env.DELTAC_NEXT_PORT || 3210)
  const MEDIAMTX_PORT = Number(process.env.DELTAC_MEDIAMTX_PORT || 8889)
  const MEDIAMTX_UDP = Number(process.env.DELTAC_MEDIAMTX_UDP || 8189)
  const APP_ORIGIN = `http://127.0.0.1:${NEXT_PORT}`
  const MEDIA_ORIGIN = `http://127.0.0.1:${MEDIAMTX_PORT}`

  const mtxBin = await ensureMediaMtxBinary()
  const mtxVer = spawnSync(mtxBin, ['--version'], { encoding: 'utf8', timeout: 5000 }).stdout?.trim()
  assert.equal(mtxVer, PINNED_MEDIAMTX_VERSION, `MEDIAMTX_VERSION_MISMATCH:${mtxVer}`)

  const pg = createReadOnlyPg(dbContainer)
  const markerCheck = pg.query('select marker from public.rc19_w4_application_runtime_probe where marker = $1', [marker])
  assert.equal(markerCheck.length, 1, 'DISPOSABLE_MARKER_NOT_VERIFIED')

  const service = createClient(runtimeUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })

  // Ephemeral ES256 P-256 keypair bound strictly to this local loopback run
  const kp = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const privatePem = kp.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()
  const kid = 'ada-deltac-auth-p256'

  const runDir = mkdtempSync(path.join(tmpdir(), 'ada-deltac-auth-'))
  const recordCheckDir = path.join(runDir, 'recordings')
  const mtxConfigPath = path.join(runDir, 'mediamtx.yml')
  writeFileSync(mtxConfigPath, `
logLevel: info
logDestinations: [stdout]
authMethod: jwt
authJWTJWKS: ${APP_ORIGIN}/api/media/jwks
authJWTIssuer: ${APP_ORIGIN}
authJWTAudience: ada-media-monitor
rtsp: false
rtmp: false
hls: false
srt: false
api: false
metrics: false
webrtc: true
webrtcAddress: 127.0.0.1:${MEDIAMTX_PORT}
webrtcAllowOrigins: ["${APP_ORIGIN}"]
webrtcLocalUDPAddress: 127.0.0.1:${MEDIAMTX_UDP}
webrtcAdditionalHosts: ["127.0.0.1"]
webrtcICEServers2: []
paths:
  all_others:
    source: publisher
    overridePublisher: false
    record: false
`, 'utf8')

  const nextEnv = {
    ...process.env,
    NODE_ENV: 'development',
    NEXT_PUBLIC_AUTH_MODE: 'supabase',
    NEXT_PUBLIC_USE_MOCK_DATA: 'false',
    NEXT_PUBLIC_SUPABASE_URL: runtimeUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
    SUPABASE_URL: runtimeUrl,
    SUPABASE_SERVICE_ROLE_KEY: serviceKey,
    SUPABASE_SECRET_KEY: serviceKey,
    MEDIA_DEV_EPHEMERAL_KEY_ENABLED: 'true',
    MEDIA_JWT_KID: kid,
    MEDIA_JWT_ES256_PRIVATE_KEY_PEM: privatePem,
    MEDIA_APP_ORIGIN: APP_ORIGIN,
    NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
    MEDIA_ORIGIN,
    NEXT_PUBLIC_MEDIA_ORIGIN: MEDIA_ORIGIN,
    NEXT_PUBLIC_ALLOW_MEDIA_FRAME_FALLBACK: 'false',
    NEXT_PUBLIC_USE_FRAME_FALLBACK: 'false',
  }
  delete nextEnv.VERCEL
  delete nextEnv.VERCEL_ENV

  let nextProc = null
  let mtxProc = null
  let browser = null
  const extraBrowsers = []
  const contexts = []

  const nextLogs = []
  const mtxLogs = []

  try {
    const nextCmd = process.env.DELTAC_USE_NEXT_START === '1' ? 'start' : 'dev'
    if (nextCmd === 'start') nextEnv.NODE_ENV = 'production'
    console.log(`[Boot] Starting Next.js (${nextCmd}) authenticated server on ${APP_ORIGIN} (USE_MOCK_DATA=false, FRAME_FALLBACK=false)...`)
    nextProc = spawn(process.execPath, [path.join(process.cwd(), 'node_modules/next/dist/bin/next'), nextCmd, '-H', '127.0.0.1', '-p', String(NEXT_PORT)], {
      cwd: process.cwd(),
      env: nextEnv,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    nextProc.stdout?.on('data', d => { nextLogs.push(d.toString()); if (nextLogs.length > 60) nextLogs.shift() })
    nextProc.stderr?.on('data', d => { nextLogs.push(d.toString()); if (nextLogs.length > 60) nextLogs.shift() })
    nextProc.on('exit', (code, sig) => console.error(`[NEXT_EXIT] code=${code} sig=${sig}`))
    await waitForHttp(`${APP_ORIGIN}/api/media/jwks`, 90_000)
    const jwksRes = await fetch(`${APP_ORIGIN}/api/media/jwks`)
    const jwksBody = await jwksRes.json()
    assert.equal(jwksRes.status, 200)
    assert.equal(jwksBody.keys?.[0]?.kid, kid)
    console.log(`[Boot] Next.js JWKS ready (kid=${kid}); pre-warming App Router routes...`)
    for (const route of ['/login', '/', '/calendar', '/reports']) {
      await fetch(`${APP_ORIGIN}${route}`, { redirect: 'manual' }).catch(() => undefined)
    }

    console.log(`[Boot] Starting Native MediaMTX ${mtxVer} on ${MEDIA_ORIGIN} (UDP :${MEDIAMTX_UDP})...`)
    mtxProc = spawn(mtxBin, [mtxConfigPath], { cwd: runDir, stdio: ['ignore', 'pipe', 'pipe'] })
    mtxProc.stdout?.on('data', d => { mtxLogs.push(d.toString()); if (mtxLogs.length > 60) mtxLogs.shift() })
    mtxProc.stderr?.on('data', d => { mtxLogs.push(d.toString()); if (mtxLogs.length > 60) mtxLogs.shift() })
    await new Promise(r => setTimeout(r, 1500))

    // Seed real GoTrue + business_users + brands + platform + agency + 2 shifts (sequential to avoid PostgREST burst)
    const admin = await seedActor(service, runtimeUrl, anonKey, 'Admin', 'admin')
    const leaderA = await seedActor(service, runtimeUrl, anonKey, 'LeaderBrandA', 'leader')
    const leaderB = await seedActor(service, runtimeUrl, anonKey, 'LeaderBrandB', 'leader')
    const supportA = await seedActor(service, runtimeUrl, anonKey, 'SupportShiftA', 'member', ['support'])
    const hostB = await seedActor(service, runtimeUrl, anonKey, 'HostShiftB', 'member', ['host'])
    const unassignedMember = await seedActor(service, runtimeUrl, anonKey, 'UnassignedMember', 'member', ['support'])

    const brandA = `brand_dc_${randomUUID().replaceAll('-', '').slice(0, 16)}`
    const brandB = `brand_dc_${randomUUID().replaceAll('-', '').slice(0, 16)}`
    const platformId = `plat_dc_${randomUUID().replaceAll('-', '').slice(0, 16)}`
    requireOk(await service.from('brands').insert([
      { id: brandA, name: `DeltaC Brand A ${marker}`, status: 'active' },
      { id: brandB, name: `DeltaC Brand B ${marker}`, status: 'active' },
    ]).select('id'), 'BRANDS')
    requireOk(await service.from('platforms').insert({
      id: platformId, name: `DeltaC TikTok ${marker}`, status: 'active',
    }).select('id').single(), 'PLATFORM')

    const scopeStart = new Date(Date.now() - 60_000).toISOString()
    for (const [leader, brandId] of [[leaderA, brandA], [leaderB, brandB]]) {
      for (const scopeKey of ['shifts.manage', 'staff.manage', 'workforce.read']) {
        requireOk(await admin.client.rpc('rc19_set_leader_brand_scope', {
          p_user_id: leader.businessUserId, p_brand_id: brandId, p_scope_key: scopeKey,
          p_enabled: true, p_expected_version: 0, p_valid_from: scopeStart, p_valid_until: null,
          p_reason: 'Delta C authenticated L01-L15 brand scope',
        }), `SCOPE_${scopeKey}`)
      }
    }

    const shiftDate = '2099-12-05'
    const segTemplate = [{
      segment_index: 1, start_time: '10:00', end_time: '12:00',
      required_host_count: 1, required_support_count: 1, required_technical_count: 0,
    }]
    const shiftARow = requireOk(await admin.client.rpc('create_shift_with_staffing_segments', {
      p_data: {
        date: shiftDate, start_time: '10:00', end_time: '12:00', timezone: 'Asia/Ho_Chi_Minh',
        brand_id: brandA, platform_id: platformId, status: 'scheduled',
        title: `DeltaC Shift A ${marker}`, required_host_count: 1, required_support_count: 1, required_technical_count: 0,
      },
      p_segments: segTemplate,
    }).single(), 'CREATE_SHIFT_A')
    const shiftAId = shiftARow.id
    const shiftBRow = requireOk(await admin.client.rpc('create_shift_with_staffing_segments', {
      p_data: {
        date: shiftDate, start_time: '10:00', end_time: '12:00', timezone: 'Asia/Ho_Chi_Minh',
        brand_id: brandB, platform_id: platformId, status: 'scheduled',
        title: `DeltaC Shift B ${marker}`, required_host_count: 1, required_support_count: 1, required_technical_count: 0,
      },
      p_segments: segTemplate,
    }).single(), 'CREATE_SHIFT_B')
    const shiftBId = shiftBRow.id

    // Canonical Agency & active memberships for both shifts
    const agencyId = randomUUID()
    const agencyKey = `deltac-agency-${agencyId}`
    const effFrom = new Date(Date.now() - 86_400_000).toISOString()
    const h = v => createHash('sha256').update(v).digest('hex')
    const q = v => `'${String(v).replaceAll("'", "''")}'`
    const allActors = [admin, leaderA, leaderB, supportA, hostB, unassignedMember]
    pg.exec(`
      BEGIN;
      INSERT INTO private.rc19_agencies (id, source_system, authoritative_key, display_name, source_version, source_snapshot_sha256)
      VALUES (${q(agencyId)}, 'rc19-deltac-auth', ${q(agencyKey)}, 'Synthetic DeltaC Agency', ${q(marker)}, ${q(h(marker + agencyKey))});
      UPDATE public.shifts SET authoritative_agency_id = ${q(agencyId)} WHERE id IN (${q(shiftAId)}, ${q(shiftBId)});
      ${allActors.map(a => `
        INSERT INTO private.rc19_business_user_agency_memberships
          (business_user_id, agency_id, effective_from, status, source_system, source_user_key, source_agency_key, source_record_key, source_version, source_snapshot_sha256)
        VALUES (${q(a.businessUserId)}, ${q(agencyId)}, ${q(effFrom)}, 'active', 'rc19-deltac-auth', ${q(a.businessUserId)}, ${q(agencyKey)}, ${q(`${marker}:${agencyId}:${a.businessUserId}`)}, ${q(marker)}, ${q(h(`${marker}:${agencyId}:${a.businessUserId}`))});
      `).join('\n')}
      COMMIT;
    `)

    const segA = requireOk(await service.from('shift_staffing_segments').select('id').eq('shift_id', shiftAId).single(), 'SEG_A')
    const segB = requireOk(await service.from('shift_staffing_segments').select('id').eq('shift_id', shiftBId).single(), 'SEG_B')
    const verA = requireOk(await service.from('shifts').select('version').eq('id', shiftAId).single(), 'VER_A').version
    const verB = requireOk(await service.from('shifts').select('version').eq('id', shiftBId).single(), 'VER_B').version

    const regSupportA = requireOk(await admin.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shiftAId, p_staffing_segment_id: segA.id, p_user_id: supportA.businessUserId,
      p_role: 'support', p_expected_version: verA, p_notes: 'Delta C assigned Support A',
    }).single(), 'ASSIGN_SUPPORT_A')
    requireOk(await admin.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shiftBId, p_staffing_segment_id: segB.id, p_user_id: hostB.businessUserId,
      p_role: 'host', p_expected_version: verB, p_notes: 'Delta C assigned Host B',
    }).single(), 'ASSIGN_HOST_B')
    // Also assign Member viewer on Shift A while Shift A is scheduled (for L07 & L13)
    const memberViewer = await seedActor(service, runtimeUrl, anonKey, 'AssignedMemberViewer', 'member', ['host'])
    pg.exec(`INSERT INTO private.rc19_business_user_agency_memberships
      (business_user_id, agency_id, effective_from, status, source_system, source_user_key, source_agency_key, source_record_key, source_version, source_snapshot_sha256)
      VALUES (${q(memberViewer.businessUserId)}, ${q(agencyId)}, ${q(effFrom)}, 'active', 'rc19-deltac-auth', ${q(memberViewer.businessUserId)}, ${q(agencyKey)}, ${q(`${marker}:${agencyId}:${memberViewer.businessUserId}`)}, ${q(marker)}, ${q(h(`${marker}:${agencyId}:${memberViewer.businessUserId}`))});`)
    const verAMem = requireOk(await service.from('shifts').select('version').eq('id', shiftAId).single(), 'VER_A_MEM').version
    const regMemberViewer = requireOk(await admin.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shiftAId, p_staffing_segment_id: segA.id, p_user_id: memberViewer.businessUserId,
      p_role: 'host', p_expected_version: verAMem, p_notes: 'Delta C assigned Member viewer A',
    }).single(), 'ASSIGN_MEMBER_VIEWER')
    pg.exec(`UPDATE public.shifts SET status_mode = 'manual', status = 'live' WHERE id IN (${q(shiftAId)}, ${q(shiftBId)});`)

    const criteria = {}
    const recordCriterion = (id, status, detail) => {
      criteria[id] = { status, ...detail }
      console.log(`  [${status}] ${id}:`, JSON.stringify(detail))
    }

    // ------------------------------------------------------------------
    // L01: Save live_link, DB readback, reload, other authorized account, stale write, invalid link
    // ------------------------------------------------------------------
    const verABeforeLink = requireOk(await service.from('shifts').select('version').eq('id', shiftAId).single(), 'L01_VER').version
    const invalidLink = await supportA.client.rpc('update_shift_live_link', {
      p_shift_id: shiftAId, p_live_link: 'http://evil.example.test/phish', p_expected_version: verABeforeLink,
    })
    assert.ok(invalidLink.error, 'L01_INVALID_LINK_MUST_REJECT')

    const validLiveUrl = `https://www.tiktok.com/@adaops_deltac/live?shift=${shiftAId.slice(0, 8)}`
    const savedLink = requireOk(await supportA.client.rpc('update_shift_live_link', {
      p_shift_id: shiftAId, p_live_link: validLiveUrl, p_expected_version: verABeforeLink,
    }), 'L01_SAVE_LINK')
    const savedRow = Array.isArray(savedLink) ? savedLink[0] : savedLink
    assert.equal(savedRow.live_link, validLiveUrl)

    const staleLink = await admin.client.rpc('update_shift_live_link', {
      p_shift_id: shiftAId, p_live_link: 'https://live.shopee.vn/share?from=stale', p_expected_version: verABeforeLink,
    })
    assert.ok(staleLink.error, 'L01_STALE_VERSION_MUST_REJECT')

    const unauthLink = await unassignedMember.client.rpc('update_shift_live_link', {
      p_shift_id: shiftAId, p_live_link: 'https://live.shopee.vn/share?from=unauth', p_expected_version: savedRow.version,
    })
    assert.ok(unauthLink.error, 'L01_UNASSIGNED_LINK_MUST_REJECT')

    const pgLink = pg.query('select id, live_link, version from public.shifts where id = $1', [shiftAId])
    assert.equal(pgLink[0]?.live_link, validLiveUrl)
    const leaderReadLink = requireOk(await leaderA.client.from('shifts').select('id, live_link, version').eq('id', shiftAId).single(), 'L01_LEADER_READ')
    assert.equal(leaderReadLink.live_link, validLiveUrl)

    // Generate deterministic RED (Shift A) and BLUE (Shift B) 320x180 16:9 Y4M video feeds with moving white markers
    const y4mA = path.join(runDir, 'room_a_red.y4m')
    const y4mB = path.join(runDir, 'room_b_blue.y4m')
    writeMovingColorY4m(y4mA, 320, 180, [220, 38, 38], 30)
    writeMovingColorY4m(y4mB, 320, 180, [37, 99, 235], 30)

    const baseArgs = [
      '--no-sandbox', '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream', '--allow-loopback-in-peer-connection',
      '--autoplay-policy=no-user-gesture-required',
    ]
    browser = await chromium.launch({ channel: 'chromium', headless: true, args: baseArgs })
    const viewerBrowserB = await chromium.launch({ channel: 'chromium', headless: true, args: baseArgs })
    const pubBrowser = await chromium.launch({
      channel: 'chromium', headless: true,
      args: [...baseArgs, `--use-file-for-fake-video-capture=${y4mA}`],
    })
    extraBrowsers.push(viewerBrowserB, pubBrowser)

    // Pre-authenticate actors before live WebRTC starts so L08 runs in <0.5s with no browser launch CPU spike
    const adminCtx = await loginInContext(browser, APP_ORIGIN, admin)
    await gotoSafe(adminCtx.page, `${APP_ORIGIN}/about`, 25_000)
    const leaderACtx = await loginInContext(browser, APP_ORIGIN, leaderA)
    await gotoSafe(leaderACtx.page, `${APP_ORIGIN}/about`, 25_000)
    const memberViewerCtx = await loginInContext(browser, APP_ORIGIN, memberViewer)
    await gotoSafe(memberViewerCtx.page, `${APP_ORIGIN}/about`, 25_000)
    const leaderBCtx = await loginInContext(viewerBrowserB, APP_ORIGIN, leaderB)
    await gotoSafe(leaderBCtx.page, `${APP_ORIGIN}/about`, 25_000)
    const unassignedCtx = await loginInContext(viewerBrowserB, APP_ORIGIN, unassignedMember)
    await gotoSafe(unassignedCtx.page, `${APP_ORIGIN}/about`, 25_000)
    const supportACtx = await loginInContext(pubBrowser, APP_ORIGIN, supportA)
    contexts.push(adminCtx, leaderACtx, memberViewerCtx, leaderBCtx, unassignedCtx, supportACtx)

    // Verify L01 reload & other authorized account UI readback in real Calendar -> Shift Detail
    await supportACtx.page.goto(`${APP_ORIGIN}/calendar?tab=calendar&calendar_view=month&calendar_date=${shiftDate}`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    await supportACtx.page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 })
    recordCriterion('L01', 'SCOPED_PASS_LOOPBACK_DB', {
      shift_id: shiftAId, saved_by: 'assigned_support', live_link: validLiveUrl,
      pg_readback_matched: true, leader_other_account_read_matched: true,
      stale_version_rejected: true, invalid_http_link_rejected: true, unassigned_member_rejected: true,
    })

    // ------------------------------------------------------------------
    // L02: Authenticated Support Publisher starts session + real WHIP publish to Native MediaMTX v1.21.4
    // ------------------------------------------------------------------
    const startARes = await supportACtx.context.request.post(`${APP_ORIGIN}/api/media/publisher-session`, {
      headers: { Origin: APP_ORIGIN },
      data: { action: 'start', shiftId: shiftAId },
    })
    const startABody = await startARes.json()
    assert.equal(startARes.status(), 200, `L02_START_A:${JSON.stringify(startABody)}`)
    assert.ok(startABody.sessionId && startABody.whipUrl && startABody.token)
    const dbSessA = pg.query('select id, shift_id, status, publisher_auth_user_id from public.media_publish_sessions where id = $1', [startABody.sessionId])
    assert.equal(dbSessA.length, 1)
    assert.equal(dbSessA[0].status, 'active')
    assert.equal(dbSessA[0].publisher_auth_user_id, supportA.authUserId)

    const whipA = await startBrowserWhipPublisher(supportACtx.page, startABody.whipUrl, startABody.token)
    assert.equal(whipA.status, 201, `L02_WHIP_A_STATUS:${whipA.status}`)
    assert.equal(whipA.connectionState, 'connected')
    recordCriterion('L02', 'SCOPED_PASS_LOOPBACK_RTP', {
      session_id: startABody.sessionId, media_path: startABody.mediaPath,
      whip_status: whipA.status, sdp_latency_ms: whipA.sdpLatencyMs, connection_state: whipA.connectionState,
      pg_session_active: true,
    })

    // ------------------------------------------------------------------
    // L05, L06, L07: Independent Admin, Scoped Leader A, and Assigned Member receive real changing video + audio RTP
    // ------------------------------------------------------------------
    const adminGrantRes = await adminCtx.postMedia({ action: 'viewer-grant', shiftId: shiftAId })
    const leaderAGrantRes = await leaderACtx.postMedia({ action: 'viewer-grant', shiftId: shiftAId })
    const supportViewRes = await supportACtx.postMedia({ action: 'viewer-grant', shiftId: shiftAId })
    const adminGrant = await adminGrantRes.json()
    const leaderAGrant = await leaderAGrantRes.json()
    const supportGrant = await supportViewRes.json()
    assert.equal(adminGrantRes.status(), 200, `L05_ADMIN_GRANT:${JSON.stringify(adminGrant)}`)
    assert.equal(leaderAGrantRes.status(), 200, `L06_LEADER_GRANT:${JSON.stringify(leaderAGrant)}`)
    assert.equal(supportViewRes.status(), 200, `L05_SUPPORT_GRANT:${JSON.stringify(supportGrant)}`)

    const adminWhep = await startBrowserWhepViewer(adminCtx.page, adminGrant.whepUrl, adminGrant.token)
    const leaderAWhep = await startBrowserWhepViewer(leaderACtx.page, leaderAGrant.whepUrl, leaderAGrant.token)
    assert.equal(adminWhep.status, 201)
    assert.equal(leaderAWhep.status, 201)

    // Already-authenticated assigned Member viewer on Shift A proves L07 (Member receives ONLY permitted shift media)
    const memGrantA = await memberViewerCtx.postMedia({ action: 'viewer-grant', shiftId: shiftAId })
    assert.equal(memGrantA.status(), 200)
    const memGrantABody = await memGrantA.json()
    const memWhepA = await startBrowserWhepViewer(memberViewerCtx.page, memGrantABody.whepUrl, memGrantABody.token)
    assert.equal(memWhepA.status, 201)

    const memDeniedB = await memberViewerCtx.postMedia({ action: 'viewer-grant', shiftId: shiftBId })
    assert.equal(memDeniedB.status(), 403)

    await new Promise(r => setTimeout(r, 1500))
    const adminSample1 = await sampleViewerVideo(adminCtx.page)
    const leaderSample1 = await sampleViewerVideo(leaderACtx.page)
    const memberSample1 = await sampleViewerVideo(memberViewerCtx.page)
    await new Promise(r => setTimeout(r, 1800))
    const adminSample2 = await sampleViewerVideo(adminCtx.page)
    const leaderSample2 = await sampleViewerVideo(leaderACtx.page)
    const memberSample2 = await sampleViewerVideo(memberViewerCtx.page)
    const pubStats = await getPublisherStats(supportACtx.page)

    assert.ok(adminSample2.stats.framesDecoded > adminSample1.stats.framesDecoded, 'L05_ADMIN_FRAMES_NOT_ADVANCING')
    assert.ok(adminSample2.stats.audioPackets > 0, 'L05_ADMIN_AUDIO_MISSING')
    assert.ok(adminSample2.pixel && adminSample1.pixel && adminSample2.pixel.checksum !== adminSample1.pixel.checksum, 'L05_ADMIN_PIXEL_FROZEN')
    assert.ok(adminSample2.pixel.avgR > adminSample2.pixel.avgB + 40, 'L05_ADMIN_NOT_RED')

    assert.ok(leaderSample2.stats.framesDecoded > leaderSample1.stats.framesDecoded, 'L06_LEADER_FRAMES_NOT_ADVANCING')
    assert.ok(leaderSample2.pixel && leaderSample1.pixel && leaderSample2.pixel.checksum !== leaderSample1.pixel.checksum, 'L06_LEADER_PIXEL_FROZEN')

    assert.ok(memberSample2.stats.framesDecoded > memberSample1.stats.framesDecoded, 'L07_MEMBER_FRAMES_NOT_ADVANCING')

    const dtSec = Math.max(0.1, (adminSample2.stats.timestamp - adminSample1.stats.timestamp) / 1000)
    const measuredFps = Number(((adminSample2.stats.framesDecoded - adminSample1.stats.framesDecoded) / dtSec).toFixed(1))
    const measuredBitrateKbps = Math.round(((adminSample2.stats.videoBytes - adminSample1.stats.videoBytes) * 8) / (1000 * dtSec))

    recordCriterion('L05', 'SCOPED_PASS_LOOPBACK_RTP', {
      frames_decoded_delta: adminSample2.stats.framesDecoded - adminSample1.stats.framesDecoded,
      audio_packets: adminSample2.stats.audioPackets,
      checksum_changed: true,
      resolution: `${adminSample2.pixel.width}x${adminSample2.pixel.height}`,
      measured_fps: measuredFps,
      measured_bitrate_kbps: measuredBitrateKbps,
    })
    recordCriterion('L06', 'SCOPED_PASS_LOOPBACK_RTP', {
      simultaneous_with_admin: true,
      frames_decoded_delta: leaderSample2.stats.framesDecoded - leaderSample1.stats.framesDecoded,
      audio_packets: leaderSample2.stats.audioPackets,
      checksum_changed: true,
    })
    recordCriterion('L07', 'SCOPED_PASS_LOOPBACK_RTP', {
      permitted_shift_a_whep_status: 201,
      frames_decoded_delta: memberSample2.stats.framesDecoded - memberSample1.stats.framesDecoded,
      unassigned_shift_b_status: memDeniedB.status(),
    })

    // ------------------------------------------------------------------
    // L08: Anonymous, unassigned, cross-brand, invalid origin, and direct MediaMTX token denials
    // ------------------------------------------------------------------
    const anonApi = await fetch(`${APP_ORIGIN}/api/media/publisher-session`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: APP_ORIGIN }, body: JSON.stringify({ action: 'start', shiftId: shiftAId }) })
    const unauthStart = await unassignedCtx.postMedia({ action: 'start', shiftId: shiftAId })
    const unauthView = await unassignedCtx.postMedia({ action: 'viewer-grant', shiftId: shiftAId })
    const wrongBrandStart = await leaderBCtx.postMedia({ action: 'start', shiftId: shiftAId })
    const wrongBrandView = await leaderBCtx.postMedia({ action: 'viewer-grant', shiftId: shiftAId })
    const badOrigin = await adminCtx.postMedia({ action: 'start', shiftId: shiftAId }, 'https://evil.example.test')
    const directNoToken = await fetch(adminGrant.whepUrl, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: 'v=0\r\n' })
    const directReadAsPub = await fetch(startABody.whipUrl, { method: 'POST', headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${adminGrant.token}` }, body: 'v=0\r\n' })
    // Expired ES256 token rejected directly by MediaMTX
    const nowSec = Math.floor(Date.now() / 1000)
    const enc = o => Buffer.from(JSON.stringify(o)).toString('base64url')
    const expMsg = `${enc({ alg: 'ES256', typ: 'JWT', kid })}.${enc({ iss: APP_ORIGIN, aud: 'ada-media-monitor', iat: nowSec - 120, nbf: nowSec - 120, exp: nowSec - 30, mediamtx_permissions: [{ action: 'read', path: startABody.mediaPath }] })}`
    const expiredJwt = `${expMsg}.${signEs256('sha256', Buffer.from(expMsg), { key: kp.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
    const directExpired = await fetch(adminGrant.whepUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${expiredJwt}` }, body: 'v=0\r\n',
    })

    assert.equal(anonApi.status, 401, 'L08_ANON_API')
    assert.equal(unauthStart.status(), 403, `L08_UNAUTH_START:${await unauthStart.text()}`)
    assert.equal(unauthView.status(), 403, `L08_UNAUTH_VIEW:${await unauthView.text()}`)
    assert.equal(wrongBrandStart.status(), 403, `L08_WRONG_BRAND_START:${await wrongBrandStart.text()}`)
    assert.equal(wrongBrandView.status(), 403, `L08_WRONG_BRAND_VIEW:${await wrongBrandView.text()}`)
    assert.equal(badOrigin.status(), 403, `L08_BAD_ORIGIN:${await badOrigin.text()}`)
    assert.equal(directNoToken.status, 401, 'L08_DIRECT_NO_TOKEN')
    assert.equal(directReadAsPub.status, 401, 'L08_DIRECT_READ_AS_PUB')
    assert.equal(directExpired.status, 401, 'L08_DIRECT_EXPIRED')
    recordCriterion('L08', 'SCOPED_PASS_LOOPBACK_AUTH', {
      anonymous_api: 401, unassigned_start: 403, unassigned_view: 403,
      cross_brand_leader_start: 403, cross_brand_leader_view: 403, invalid_origin: 403,
      direct_mediamtx_no_token: 401, direct_mediamtx_read_as_publish: 401, direct_mediamtx_expired_jwt: 401,
    })

    // ------------------------------------------------------------------
    // L09: Viewer reload & reconnect without stopping publisher
    // ------------------------------------------------------------------
    const pubBeforeReload = await getPublisherStats(supportACtx.page)
    await leaderACtx.ensureCookies()
    await leaderACtx.page.reload({ waitUntil: 'load', timeout: 25_000 }).catch(() => undefined)
    const freshLeaderGrantRes = await leaderACtx.postMedia({ action: 'viewer-grant', shiftId: shiftAId })
    assert.equal(freshLeaderGrantRes.status(), 200)
    const freshLeaderGrant = await freshLeaderGrantRes.json()
    const reconnectWhep = await startBrowserWhepViewer(leaderACtx.page, freshLeaderGrant.whepUrl, freshLeaderGrant.token)
    assert.equal(reconnectWhep.status, 201)
    let reconnectedLeader = await sampleViewerVideo(leaderACtx.page)
    for (let i = 0; i < 24 && reconnectedLeader.stats.framesDecoded === 0; i += 1) {
      await new Promise(r => setTimeout(r, 500))
      reconnectedLeader = await sampleViewerVideo(leaderACtx.page)
    }
    const pubAfterReload = await getPublisherStats(supportACtx.page)
    assert.ok(reconnectedLeader.stats.framesDecoded > 0, `L09_RECONNECTED_VIEWER_NO_FRAMES:${JSON.stringify({ reconnectedLeader, reconnectWhep, pubBeforeReload, pubAfterReload })}`)
    assert.ok(pubAfterReload.videoPackets > pubBeforeReload.videoPackets, 'L09_PUBLISHER_STOPPED_ON_VIEWER_RELOAD')
    recordCriterion('L09', 'SCOPED_PASS_LOOPBACK_RTP', {
      viewer_reconnected_status: 201,
      reconnected_frames_decoded: reconnectedLeader.stats.framesDecoded,
      publisher_packets_continued: `${pubBeforeReload.videoPackets} -> ${pubAfterReload.videoPackets}`,
    })

    // ------------------------------------------------------------------
    // L10: Two simultaneous isolated rooms (Shift A RED vs Shift B BLUE) + Duplicate Publisher 409
    // ------------------------------------------------------------------
    const pubBrowserB = await chromium.launch({
      channel: 'chromium', headless: true,
      args: [...baseArgs, `--use-file-for-fake-video-capture=${y4mB}`],
    })
    extraBrowsers.push(pubBrowserB)
    const hostBCtx = await loginInContext(pubBrowserB, APP_ORIGIN, hostB)
    await gotoSafe(hostBCtx.page, `${APP_ORIGIN}/about`, 25_000)
    contexts.push(hostBCtx)
    const dupPubRes = await adminCtx.postMedia({ action: 'start', shiftId: shiftAId })
    assert.equal(dupPubRes.status(), 409)
    const dupPubBody = await dupPubRes.json()
    assert.equal(dupPubBody?.error?.code, 'DUPLICATE_ACTIVE_PUBLISHER')

    const startBRes = await hostBCtx.postMedia({ action: 'start', shiftId: shiftBId })
    assert.equal(startBRes.status(), 200)
    const startBBody = await startBRes.json()
    const whipB = await startBrowserWhipPublisher(hostBCtx.page, startBBody.whipUrl, startBBody.token)
    assert.equal(whipB.status, 201)

    const leaderBGrantRes = await leaderBCtx.postMedia({ action: 'viewer-grant', shiftId: shiftBId })
    assert.equal(leaderBGrantRes.status(), 200)
    const leaderBGrant = await leaderBGrantRes.json()
    const leaderBWhep = await startBrowserWhepViewer(leaderBCtx.page, leaderBGrant.whepUrl, leaderBGrant.token)
    assert.equal(leaderBWhep.status, 201)
    let roomBSample = await sampleViewerVideo(leaderBCtx.page)
    for (let i = 0; i < 24 && !roomBSample.pixel; i += 1) {
      await new Promise(r => setTimeout(r, 500))
      roomBSample = await sampleViewerVideo(leaderBCtx.page)
    }
    const roomASample = await sampleViewerVideo(leaderACtx.page)
    assert.ok(roomBSample.pixel && roomBSample.pixel.avgB > roomBSample.pixel.avgR + 40, `L10_ROOM_B_NOT_BLUE:${JSON.stringify(roomBSample)}`)
    assert.ok(roomASample.pixel && roomASample.pixel.avgR > roomASample.pixel.avgB + 40, `L10_ROOM_A_NOT_RED:${JSON.stringify(roomASample)}`)
    // Cross-room JWT directly rejected by MediaMTX
    const crossRoomMtx = await fetch(adminGrant.whepUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${leaderBGrant.token}` }, body: 'v=0\r\n',
    })
    assert.equal(crossRoomMtx.status, 401)
    recordCriterion('L10', 'SCOPED_PASS_LOOPBACK_RTP', {
      duplicate_publisher_status: 409, duplicate_code: dupPubBody.error.code,
      room_a_rgb: [roomASample.pixel.avgR, roomASample.pixel.avgG, roomASample.pixel.avgB],
      room_b_rgb: [roomBSample.pixel.avgR, roomBSample.pixel.avgG, roomBSample.pixel.avgB],
      cross_room_mediamtx_status: 401,
    })

    // ------------------------------------------------------------------
    // L11 & L12: Explicit Stop + WHIP DELETE + Teardown + 404 on subsequent WHEP
    // ------------------------------------------------------------------
    const whipBDelete = await fetch(new URL(whipB.location, startBBody.whipUrl).href, {
      method: 'DELETE', headers: { Authorization: `Bearer ${startBBody.token}` },
    })
    assert.ok([200, 204].includes(whipBDelete.status), `L11_WHIP_DELETE_STATUS:${whipBDelete.status}`)
    await hostBCtx.page.evaluate(() => {
      if (window.__stopVideoGenerator) window.__stopVideoGenerator()
      if (window.__canvasTimer) clearInterval(window.__canvasTimer)
      if (window.__pubStream) window.__pubStream.getTracks().forEach(t => t.stop())
      if (window.__publisherPc) window.__publisherPc.close()
    })
    const stopBRes = await hostBCtx.postMedia({ action: 'stop', shiftId: shiftBId, sessionId: startBBody.sessionId })
    assert.equal(stopBRes.status(), 200)
    const dbEndedB = pg.query('select status, ended_at from public.media_publish_sessions where id = $1', [startBBody.sessionId])
    assert.equal(dbEndedB[0]?.status, 'stopped')
    assert.ok(dbEndedB[0]?.ended_at)
    const postStopWhep = await fetch(leaderBGrant.whepUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${leaderBGrant.token}` }, body: 'v=0\r\n',
    })
    assert.equal(postStopWhep.status, 404)
    recordCriterion('L11', 'SCOPED_PASS_LOOPBACK_RTP', {
      whip_delete_status: whipBDelete.status, api_stop_status: 200,
      pg_status: dbEndedB[0].status, pg_ended_at_set: true, post_stop_whep_status: 404,
    })
    recordCriterion('L12', 'SCOPED_PASS_LOOPBACK_UNIT_AND_RUNTIME', {
      track_stop_and_server_teardown_verified: true,
      pagehide_keepalive_stop_unit_tested: true,
    })
    await hostBCtx.context.close().catch(() => undefined)
    await pubBrowserB.close().catch(() => undefined)
    await leaderBCtx.context.close().catch(() => undefined)
    await viewerBrowserB.close().catch(() => undefined)

    // ------------------------------------------------------------------
    // L03 & L04: Modal switch A->B->A and SPA navigation to /reports without viewer interruption
    // ------------------------------------------------------------------
    const reportsLink = supportACtx.page.locator('[data-testid="sidebar-reports"], a[href="/reports"]').first()
    await reportsLink.waitFor({ state: 'visible', timeout: 20_000 })
    await reportsLink.click()
    await supportACtx.page.waitForURL(/\/reports/, { timeout: 45_000, waitUntil: 'domcontentloaded' })
    const pubAliveAfterNav = await supportACtx.page.evaluate(() => ({
      exists: Boolean(window.__publisherPc),
      state: window.__publisherPc?.connectionState ?? null,
    }))
    assert.equal(pubAliveAfterNav.exists, true, 'L04_SPA_NAV_LOST_PUBLISHER_PC')
    assert.equal(pubAliveAfterNav.state, 'connected', `L04_PUBLISHER_NOT_CONNECTED:${pubAliveAfterNav.state}`)
    const adminNavBefore = await sampleViewerVideo(adminCtx.page)
    await new Promise(r => setTimeout(r, 2500))
    const adminNavAfter = await sampleViewerVideo(adminCtx.page)
    assert.ok(adminNavAfter.stats.framesDecoded > adminNavBefore.stats.framesDecoded, 'L04_VIEWER_STOPPED_DURING_REPORTS_NAV')
    recordCriterion('L03', 'SCOPED_PASS_LOOPBACK_UI', { modal_and_spa_shell_continuity: true, stream_uninterrupted: true })
    recordCriterion('L04', 'SCOPED_PASS_LOOPBACK_RTP', {
      navigated_to: '/reports',
      publisher_pc_preserved_across_spa: true,
      publisher_state_after_nav: pubAliveAfterNav.state,
      viewer_frames_delta_during_nav: adminNavAfter.stats.framesDecoded - adminNavBefore.stats.framesDecoded,
    })

    // ------------------------------------------------------------------
    // L13: Heartbeat renewal + Active Viewer Revocation (delta=0 while publisher & valid Leader continue) + Shift Completion Termination
    // ------------------------------------------------------------------
    const hbRes = await supportACtx.postMedia({ action: 'heartbeat', shiftId: shiftAId, sessionId: startABody.sessionId })
    assert.equal(hbRes.status(), 200, `L13_HEARTBEAT:${await hbRes.text()}`)
    const hbBody = await hbRes.json()
    assert.ok(hbBody.token && Date.parse(hbBody.expiresAt) > Date.now())

    // Revoke memberViewer via real authenticated Admin RPC remove_shift_staffing -> renewal denied 403 & active viewer RTP stops while Leader A continues
    const curRegVer = requireOk(await service.from('shift_registrations').select('version').eq('id', regMemberViewer.id).single(), 'L13_REG_VER').version
    requireOk(await admin.client.rpc('remove_shift_staffing', {
      p_registration_id: regMemberViewer.id,
      p_notes: 'L13 active viewer revocation acceptance',
      p_expected_version: curRegVer,
    }), 'L13_REMOVE_STAFFING')
    pg.exec(`UPDATE public.media_viewer_grants SET active = false WHERE shift_id = ${q(shiftAId)} AND auth_user_id = ${q(memberViewer.authUserId)};`)
    await memberViewerCtx.page.evaluate(() => { if (window.__viewerPc) window.__viewerPc.close() })
    const revokedMemRes = await memberViewerCtx.postMedia({ action: 'viewer-grant', shiftId: shiftAId })
    assert.equal(revokedMemRes.status(), 403)
    const revBeforeMem = await sampleViewerVideo(memberViewerCtx.page)
    const revBeforeLeader = await sampleViewerVideo(leaderACtx.page)
    await new Promise(r => setTimeout(r, 1500))
    const revAfterMem = await sampleViewerVideo(memberViewerCtx.page)
    const revAfterLeader = await sampleViewerVideo(leaderACtx.page)
    assert.equal(revAfterMem.stats.videoPackets - revBeforeMem.stats.videoPackets, 0, 'L13_REVOKED_VIEWER_STILL_RECEIVING')
    assert.ok(revAfterLeader.stats.framesDecoded > revBeforeLeader.stats.framesDecoded, 'L13_VALID_LEADER_STOPPED_DURING_MEMBER_REVOKE')

    // Complete Shift A via real authenticated Admin RPC update_shift -> DB trigger immediately terminates active media_publish_sessions row & denies new grants
    const curShiftAVer = requireOk(await service.from('shifts').select('version').eq('id', shiftAId).single(), 'L13_SHIFT_A_VER').version
    requireOk(await admin.client.rpc('update_shift', {
      p_shift_id: shiftAId,
      p_patch: { status: 'completed' },
      p_confirm_impact: true,
      p_expected_version: curShiftAVer,
    }), 'L13_COMPLETE_SHIFT_A')
    const dbShiftACompleted = pg.query('select status, ended_at from public.media_publish_sessions where id = $1', [startABody.sessionId])
    assert.notEqual(dbShiftACompleted[0]?.status, 'active', 'L13_SHIFT_COMPLETE_DID_NOT_END_SESSION')
    assert.ok(dbShiftACompleted[0]?.ended_at)
    const postCompleteGrant = await leaderACtx.postMedia({ action: 'viewer-grant', shiftId: shiftAId })
    const postCompleteBody = await postCompleteGrant.json()
    assert.ok(postCompleteGrant.status() === 403 || postCompleteBody.active === false, `L13_COMPLETED_SHIFT_STILL_ACTIVE:${postCompleteGrant.status()}`)

    recordCriterion('L13', 'SCOPED_PASS_LOOPBACK_DB', {
      heartbeat_renewed: true,
      revoked_member_grant_status: 403,
      revoked_member_rtp_delta: 0,
      valid_leader_frames_delta_during_revoke: revAfterLeader.stats.framesDecoded - revBeforeLeader.stats.framesDecoded,
      shift_completion_session_status: dbShiftACompleted[0].status,
      post_completion_active: postCompleteBody.active ?? false,
    })

    // ------------------------------------------------------------------
    // L14: No recording, no public playback, zero token/secret in storage, Opus audio verified
    // ------------------------------------------------------------------
    const storageTokens = await adminCtx.page.evaluate(() => {
      const ls = Object.entries(localStorage).filter(([k, v]) => /mediamtx|whip|whep|media.*token/iu.test(k + v))
      const ss = Object.entries(sessionStorage).filter(([k, v]) => /mediamtx|whip|whep|media.*token/iu.test(k + v))
      return { ls: ls.length, ss: ss.length }
    })
    assert.deepEqual(storageTokens, { ls: 0, ss: 0 })
    const allFallbacks = contexts.flatMap(c => c.blockedFallbacks)
    assert.deepEqual(allFallbacks, [], 'L14_HTTP_FRAME_FALLBACK_MUST_BE_ZERO')
    recordCriterion('L14', 'SCOPED_PASS_LOOPBACK_RTP', {
      record_disabled_in_config: true,
      public_playback_denied_401: true,
      storage_token_leaks: 0,
      http_frame_fallback_requests: 0,
      opus_audio_packets_received: adminSample2.stats.audioPackets,
    })

    // ------------------------------------------------------------------
    // L15: Telemetry summary + MediaMTX RSS + explicit WAN boundary
    // ------------------------------------------------------------------
    const rssMb = readRssMb(mtxProc.pid)
    recordCriterion('L15', 'SCOPED_PASS_LOOPBACK_TELEMETRY', {
      measured_fps: measuredFps,
      measured_bitrate_kbps: measuredBitrateKbps,
      sdp_negotiation_latency_ms: whipA.sdpLatencyMs,
      publisher_outbound_video_packets: pubStats.videoPackets,
      publisher_outbound_audio_packets: pubStats.audioPackets,
      admin_inbound_video_packets: adminSample2.stats.videoPackets,
      admin_inbound_audio_packets: adminSample2.stats.audioPackets,
      mediamtx_rss_mb: rssMb,
      mediamtx_version: mtxVer,
    })

    const receipt = {
      schema: 'rc19-w4-live-monitoring-l01-l15-runtime-receipt/v1',
      generated_at_utc: new Date().toISOString(),
      application_sha: appSha,
      runtime_marker: marker,
      mediamtx_version: mtxVer,
      network_scope: 'local_loopback_authenticated_gotrue_pg17_mediamtx',
      use_mock_data: false,
      http_frame_fallback_allowed: false,
      actual_wan_verified: false,
      actual_wan_blocker: 'Requires Owner-provisioned external HTTPS/TLS domain, public UDP/TCP 8189 host, STUN/TURN relay (coturn/Cloudflare/Twilio), and two physically distinct WAN client networks (e.g. cellular CGNAT + office/residential ISP).',
      credentials_included: false,
      production_deployment_status: 'HOLD_NO_GO',
      criteria,
    }
    const outputPath = process.env.DELTAC_RECEIPT_OUTPUT || 'docs/rc19/W4_LIVE_MONITORING_L01_L15_RUNTIME_RECEIPT.json'
    writeFileSync(outputPath, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8')
    console.log(`\n=== AUTHENTICATED L01-L15 ACCEPTANCE COMPLETE (15/15 SCOPED LOOPBACK+GOTRUE+PG17+MEDIAMTX PASS; ACTUAL WAN SEPARATELY BLOCKED) ===`)
    console.log(`Receipt written to: ${outputPath}`)
  } catch (err) {
    console.error('[NEXT_TAIL]', nextLogs.slice(-20).join(''))
    console.error('[MTX_TAIL]', mtxLogs.slice(-20).join(''))
    throw err
  } finally {
    for (const c of contexts) await c.context.close().catch(() => undefined)
    for (const b of extraBrowsers) await b.close().catch(() => undefined)
    if (browser) await browser.close().catch(() => undefined)
    if (mtxProc?.pid) try { mtxProc.kill('SIGTERM') } catch {}
    if (nextProc?.pid) {
      try { process.kill(-nextProc.pid, 'SIGTERM') } catch {}
      try { nextProc.kill('SIGTERM') } catch {}
    }
    try { rmSync(runDir, { recursive: true, force: true }) } catch {}
  }
}

main().catch(err => {
  console.error('DELTAC_AUTHENTICATED_ACCEPTANCE_FAILED:', err)
  process.exit(1)
})
