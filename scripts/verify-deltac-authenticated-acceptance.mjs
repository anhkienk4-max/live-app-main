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
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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

async function loginInContext(browser, appOrigin, actor, { fakeDisplayColor = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  if (fakeDisplayColor) {
    await context.addInitScript(({ color }) => {
      if (navigator.mediaDevices) {
        navigator.mediaDevices.getDisplayMedia = async () => {
          const canvas = document.createElement('canvas')
          canvas.width = 320
          canvas.height = 180
          const ctx = canvas.getContext('2d')
          let frame = 0
          const draw = () => {
            frame += 1
            ctx.fillStyle = color === 'red' ? '#dc2626' : '#2563eb'
            ctx.fillRect(0, 0, canvas.width, canvas.height)
            const boxX = (frame * 14) % (canvas.width - 64)
            ctx.fillStyle = '#facc15'
            ctx.fillRect(boxX, 36, 64, 96)
            ctx.fillStyle = '#ffffff'
            ctx.font = 'bold 20px monospace'
            ctx.fillText(color.toUpperCase() + ' #' + frame, 16, 156)
          }
          draw()
          const timer = window.setInterval(draw, 50)
          const videoStream = canvas.captureStream(15)
          const videoTrack = videoStream.getVideoTracks()[0]
          const audioCtx = new AudioContext()
          const osc = audioCtx.createOscillator()
          const dst = audioCtx.createMediaStreamDestination()
          osc.type = 'sine'
          osc.frequency.setValueAtTime(color === 'red' ? 440 : 587, audioCtx.currentTime)
          osc.connect(dst)
          osc.start()
          const audioTrack = dst.stream.getAudioTracks()[0]
          const stream = new MediaStream([videoTrack, audioTrack])
          const nativeStop = videoTrack.stop.bind(videoTrack)
          videoTrack.stop = () => {
            window.clearInterval(timer)
            try { osc.stop() } catch {}
            audioCtx.close().catch(() => undefined)
            nativeStop()
          }
          window.__adaCapturedStream = stream
          return stream
        }
      }
    }, { color: fakeDisplayColor })
  }
  const page = await context.newPage()
  page.on('crash', () => console.error(`[PAGE_CRASH] ${actor.permission}:${actor.email} url=${page.url()}`))
  const blockedFallbacks = []
  const sessionActions = []
  const startResponses = []
  const viewerGrantResponses = []
  page.on('request', req => {
    if (req.url().includes('/frame')) blockedFallbacks.push(req.url())
    if (req.url().includes('/api/media/publisher-session') && req.method() === 'POST') {
      try {
        const body = req.postDataJSON()
        if (body && typeof body.action === 'string') {
          sessionActions.push({ action: body.action, shiftId: body.shiftId ?? null, sessionId: body.sessionId ?? null, at: Date.now() })
        }
      } catch { /* ignore non-json */ }
    }
  })
  page.on('response', async res => {
    if (!res.url().includes('/api/media/publisher-session') || res.request().method() !== 'POST') return
    try {
      const reqBody = res.request().postDataJSON()
      const payload = await res.json().catch(() => null)
      if (!payload || typeof payload !== 'object') return
      if (reqBody?.action === 'start' && res.status() === 200) {
        startResponses.push(payload)
      }
      if (reqBody?.action === 'viewer-grant' && res.status() === 200) {
        viewerGrantResponses.push(payload)
      }
    } catch { /* ignore */ }
  })
  let authCookies = []
  for (let loginAttempt = 1; loginAttempt <= 2; loginAttempt += 1) {
    authCookies = []
    await context.clearCookies()
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        await page.goto(`${appOrigin}/login`, { waitUntil: 'load', timeout: 30_000 })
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
    } catch (err) {
      if (loginAttempt === 1) {
        await new Promise(r => setTimeout(r, 1000))
        continue
      }
      await page.goto(`${appOrigin}/login`, { waitUntil: 'load' })
      await page.locator('.ada-navigation-transition').waitFor({ state: 'detached', timeout: 20_000 })
    }
    await emailInput.waitFor({ state: 'visible', timeout: 20_000 })
    await emailInput.fill(actor.email)
    await page.locator('[data-testid="password-input"], input[type="password"]:not([disabled])').first().fill(actor.password)
    await page.locator('[data-testid="email-login-btn"], button[type="submit"]:not([disabled])').first().click()
    await page.waitForFunction(() => !window.location.pathname.startsWith('/login'), null, { timeout: 25_000 })
    await page.waitForLoadState('load', { timeout: 15_000 }).catch(() => undefined)
    for (let i = 0; i < 40; i += 1) {
      const cookies = await context.cookies()
      if (cookies.some(c => c.name.startsWith('sb-'))) {
        const verify = await context.request.get(`${appOrigin}/api/rbac/capabilities`).catch(() => null)
        const pageStatus = await page.evaluate(() => fetch('/api/rbac/capabilities', { credentials: 'same-origin' }).then(r => r.status).catch(() => 0))
        if (verify && verify.status() === 200 && pageStatus === 200) {
          authCookies = cookies
          break
        }
      }
      await new Promise(r => setTimeout(r, 300))
    }
    if (authCookies.length > 0) break
    if (loginAttempt === 1) await new Promise(r => setTimeout(r, 1000))
  }
  assert.ok(authCookies.length > 0, `LOGIN_FAILED_NO_AUTH_COOKIES:${actor.permission}:${actor.email}`)
  await gotoSafe(page, `${appOrigin}/about`, 25_000)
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
  return { context, page, blockedFallbacks, sessionActions, startResponses, viewerGrantResponses, ensureCookies, postMedia }
}

async function gotoSafe(page, url, timeout = 30_000) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout })
      return
    } catch (err) {
      if (attempt === 3) throw err
      await new Promise(r => setTimeout(r, 900))
    }
  }
}

async function reloadSafe(page, fallbackUrl, timeout = 30_000) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await page.reload({ waitUntil: 'domcontentloaded', timeout })
      return
    } catch {
      await gotoSafe(page, fallbackUrl, timeout)
      return
    }
  }
}

async function openLiveShiftOnUi(ctx, appOrigin, shiftId) {
  await ctx.ensureCookies()
  const currentUrl = ctx.page.url()
  if (!currentUrl.startsWith(`${appOrigin}/live`)) {
    await gotoSafe(ctx.page, `${appOrigin}/live?shift=${encodeURIComponent(shiftId)}`, 35_000)
  }
  const shiftCard = ctx.page.getByTestId(`open-live-session-${shiftId}`)
  await shiftCard.waitFor({ state: 'visible', timeout: 30_000 })
  await shiftCard.click()
  await ctx.page.getByTestId('live-stream-panel').waitFor({ state: 'visible', timeout: 20_000 })
}

async function sampleViewerVideo(page) {
  return page.evaluate(async () => {
    const pc = window.__adaViewerPc
    const video = document.querySelector('[data-testid="live-shared-stream-video"]')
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
    const pc = window.__adaPublisherPc
    const out = { connState: pc?.connectionState ?? null, videoPackets: 0, videoBytes: 0, framesEncoded: 0, audioPackets: 0 }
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
    for (const route of ['/login', '/', '/calendar', '/reports', '/live']) {
      await fetch(`${APP_ORIGIN}${route}`, { redirect: 'manual' }).catch(() => undefined)
    }

    console.log(`[Boot] Starting Native MediaMTX ${mtxVer} on ${MEDIA_ORIGIN} (UDP :${MEDIAMTX_UDP})...`)
    mtxProc = spawn(mtxBin, [mtxConfigPath], { cwd: runDir, stdio: ['ignore', 'pipe', 'pipe'] })
    mtxProc.stdout?.on('data', d => { mtxLogs.push(d.toString()); if (mtxLogs.length > 60) mtxLogs.shift() })
    mtxProc.stderr?.on('data', d => { mtxLogs.push(d.toString()); if (mtxLogs.length > 60) mtxLogs.shift() })
    await new Promise(r => setTimeout(r, 1500))

    // Seed real GoTrue + business_users + brands + platform + agency + shifts (sequential to avoid PostgREST burst)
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

    const shiftDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
    const h = v => createHash('sha256').update(v).digest('hex')
    const q = v => `'${String(v).replaceAll("'", "''")}'`
    // Keep today's /live workspace page uncrowded across repeated runs by archiving only older synthetic DeltaC shifts
    pg.exec(`UPDATE public.shifts SET deleted_at = statement_timestamp() WHERE date = ${q(shiftDate)} AND title LIKE 'DeltaC Shift %' AND deleted_at IS NULL;`)

    const segTemplate = [{
      segment_index: 1, start_time: '10:00', end_time: '12:00',
      required_host_count: 1, required_support_count: 1, required_technical_count: 0,
    }]
    const segTemplateA2 = [{
      segment_index: 1, start_time: '13:00', end_time: '15:00',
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

    const shiftA2Row = requireOk(await admin.client.rpc('create_shift_with_staffing_segments', {
      p_data: {
        date: shiftDate, start_time: '13:00', end_time: '15:00', timezone: 'Asia/Ho_Chi_Minh',
        brand_id: brandA, platform_id: platformId, status: 'scheduled',
        title: `DeltaC Shift A2 Switch ${marker}`, required_host_count: 1, required_support_count: 1, required_technical_count: 0,
      },
      p_segments: segTemplateA2,
    }).single(), 'CREATE_SHIFT_A2')
    const shiftA2Id = shiftA2Row.id

    const shiftBRow = requireOk(await admin.client.rpc('create_shift_with_staffing_segments', {
      p_data: {
        date: shiftDate, start_time: '10:00', end_time: '12:00', timezone: 'Asia/Ho_Chi_Minh',
        brand_id: brandB, platform_id: platformId, status: 'scheduled',
        title: `DeltaC Shift B ${marker}`, required_host_count: 1, required_support_count: 1, required_technical_count: 0,
      },
      p_segments: segTemplate,
    }).single(), 'CREATE_SHIFT_B')
    const shiftBId = shiftBRow.id

    // Canonical Agency & active memberships for all shifts
    const agencyId = randomUUID()
    const agencyKey = `deltac-agency-${agencyId}`
    const effFrom = new Date(Date.now() - 86_400_000).toISOString()
    const allActors = [admin, leaderA, leaderB, supportA, hostB, unassignedMember]
    pg.exec(`
      BEGIN;
      INSERT INTO private.rc19_agencies (id, source_system, authoritative_key, display_name, source_version, source_snapshot_sha256)
      VALUES (${q(agencyId)}, 'rc19-deltac-auth', ${q(agencyKey)}, 'Synthetic DeltaC Agency', ${q(marker)}, ${q(h(marker + agencyKey))});
      UPDATE public.shifts SET authoritative_agency_id = ${q(agencyId)} WHERE id IN (${q(shiftAId)}, ${q(shiftA2Id)}, ${q(shiftBId)});
      ${allActors.map(a => `
        INSERT INTO private.rc19_business_user_agency_memberships
          (business_user_id, agency_id, effective_from, status, source_system, source_user_key, source_agency_key, source_record_key, source_version, source_snapshot_sha256)
        VALUES (${q(a.businessUserId)}, ${q(agencyId)}, ${q(effFrom)}, 'active', 'rc19-deltac-auth', ${q(a.businessUserId)}, ${q(agencyKey)}, ${q(`${marker}:${agencyId}:${a.businessUserId}`)}, ${q(marker)}, ${q(h(`${marker}:${agencyId}:${a.businessUserId}`))});
      `).join('\n')}
      COMMIT;
    `)

    const segA = requireOk(await service.from('shift_staffing_segments').select('id').eq('shift_id', shiftAId).single(), 'SEG_A')
    const segA2 = requireOk(await service.from('shift_staffing_segments').select('id').eq('shift_id', shiftA2Id).single(), 'SEG_A2')
    const segB = requireOk(await service.from('shift_staffing_segments').select('id').eq('shift_id', shiftBId).single(), 'SEG_B')
    const verA = requireOk(await service.from('shifts').select('version').eq('id', shiftAId).single(), 'VER_A').version
    const verA2 = requireOk(await service.from('shifts').select('version').eq('id', shiftA2Id).single(), 'VER_A2').version
    const verB = requireOk(await service.from('shifts').select('version').eq('id', shiftBId).single(), 'VER_B').version

    requireOk(await admin.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shiftAId, p_staffing_segment_id: segA.id, p_user_id: supportA.businessUserId,
      p_role: 'support', p_expected_version: verA, p_notes: 'Delta C assigned Support A',
    }).single(), 'ASSIGN_SUPPORT_A')
    requireOk(await admin.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shiftA2Id, p_staffing_segment_id: segA2.id, p_user_id: supportA.businessUserId,
      p_role: 'support', p_expected_version: verA2, p_notes: 'Delta C assigned Support A switch target',
    }).single(), 'ASSIGN_SUPPORT_A2')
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
    pg.exec(`UPDATE public.shifts SET status_mode = 'manual', status = 'live' WHERE id IN (${q(shiftAId)}, ${q(shiftA2Id)}, ${q(shiftBId)});`)

    // Set valid live_link on shiftA2 and shiftB so LiveTabCapture mounts when opening them
    const verA2Link = requireOk(await service.from('shifts').select('version').eq('id', shiftA2Id).single(), 'VER_A2_LINK').version
    requireOk(await supportA.client.rpc('update_shift_live_link', {
      p_shift_id: shiftA2Id, p_live_link: `https://www.tiktok.com/@adaops_deltac/live?shift=${shiftA2Id.slice(0, 8)}`, p_expected_version: verA2Link,
    }), 'LINK_A2')
    const verBLink = requireOk(await service.from('shifts').select('version').eq('id', shiftBId).single(), 'VER_B_LINK').version
    requireOk(await hostB.client.rpc('update_shift_live_link', {
      p_shift_id: shiftBId, p_live_link: `https://www.tiktok.com/@adaops_deltac/live?shift=${shiftBId.slice(0, 8)}`, p_expected_version: verBLink,
    }), 'LINK_B')

    const criteria = {}
    const recordCriterion = (id, status, detail) => {
      criteria[id] = { status, ...detail }
      console.log(`  [${status}] ${id}:`, JSON.stringify(detail))
    }

    const baseArgs = [
      '--no-sandbox', '--disable-dev-shm-usage',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream', '--allow-loopback-in-peer-connection',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
      '--enable-features=NetworkServiceInProcess',
      '--autoplay-policy=no-user-gesture-required',
    ]
    const dumpio = process.env.DELTAC_DUMPIO === '1'
    const fallbackChrome = '/opt/ms-playwright/chromium-1255/chrome-linux64/chrome'
    const executablePath = process.env.DELTAC_CHROMIUM_PATH?.trim() || (existsSync(fallbackChrome) ? fallbackChrome : undefined)
    browser = await chromium.launch({ headless: true, dumpio, ...(executablePath ? { executablePath } : {}), args: baseArgs })
    const pubBrowserA = await chromium.launch({ headless: true, dumpio, ...(executablePath ? { executablePath } : {}), args: baseArgs })
    const pubBrowserB = await chromium.launch({ headless: true, dumpio, ...(executablePath ? { executablePath } : {}), args: baseArgs })
    extraBrowsers.push(pubBrowserA, pubBrowserB)

    // Pre-authenticate actors via real /login GoTrue form BEFORE starting the 90s MediaMTX WHIP session clock
    const adminCtx = await loginInContext(browser, APP_ORIGIN, admin)
    // Pre-compile /calendar and /reports in Next.js dev BEFORE starting the 90s MediaMTX WHIP session clock
    await gotoSafe(adminCtx.page, `${APP_ORIGIN}/calendar`, 30_000)
    await gotoSafe(adminCtx.page, `${APP_ORIGIN}/reports`, 30_000)
    const leaderACtx = await loginInContext(browser, APP_ORIGIN, leaderA)
    const memberViewerCtx = await loginInContext(browser, APP_ORIGIN, memberViewer)
    const unassignedCtx = await loginInContext(browser, APP_ORIGIN, unassignedMember)
    await unassignedCtx.page.close().catch(() => undefined)
    const leaderBCtx = await loginInContext(pubBrowserB, APP_ORIGIN, leaderB)
    const supportACtx = await loginInContext(pubBrowserA, APP_ORIGIN, supportA, { fakeDisplayColor: 'red' })
    const hostBCtx = await loginInContext(pubBrowserB, APP_ORIGIN, hostB, { fakeDisplayColor: 'blue' })
    contexts.push(adminCtx, leaderACtx, memberViewerCtx, leaderBCtx, unassignedCtx, supportACtx, hostBCtx)

    // ------------------------------------------------------------------
    // L01: Save live_link via UI, DB readback, reload, other authorized account, stale write, invalid link
    // ------------------------------------------------------------------
    const verABeforeLink = requireOk(await service.from('shifts').select('version').eq('id', shiftAId).single(), 'L01_VER').version
    const invalidLink = await supportA.client.rpc('update_shift_live_link', {
      p_shift_id: shiftAId, p_live_link: 'http://evil.example.test/phish', p_expected_version: verABeforeLink,
    })
    assert.ok(invalidLink.error, 'L01_INVALID_LINK_MUST_REJECT')

    const validLiveUrl = `https://www.tiktok.com/@adaops_deltac/live?shift=${shiftAId.slice(0, 8)}`
    await openLiveShiftOnUi(supportACtx, APP_ORIGIN, shiftAId)
    await supportACtx.page.getByTestId('edit-live-link').click()
    await supportACtx.page.getByTestId('monitor-live-link-input').fill(validLiveUrl)
    await supportACtx.page.getByTestId('save-monitor-live-link').click()
    await supportACtx.page.getByTestId('live-platform-link').waitFor({ state: 'visible', timeout: 20_000 })

    // Verify stale version rejection and unassigned member rejection
    const curVerAfterUiSave = requireOk(await service.from('shifts').select('version').eq('id', shiftAId).single(), 'L01_VER_AFTER').version
    const staleLink = await admin.client.rpc('update_shift_live_link', {
      p_shift_id: shiftAId, p_live_link: 'https://live.shopee.vn/share?from=stale', p_expected_version: verABeforeLink,
    })
    assert.ok(staleLink.error, 'L01_STALE_VERSION_MUST_REJECT')
    const unauthLink = await unassignedMember.client.rpc('update_shift_live_link', {
      p_shift_id: shiftAId, p_live_link: 'https://live.shopee.vn/share?from=unauth', p_expected_version: curVerAfterUiSave,
    })
    assert.ok(unauthLink.error, 'L01_UNASSIGNED_LINK_MUST_REJECT')

    const pgLink = pg.query('select id, live_link, version from public.shifts where id = $1', [shiftAId])
    assert.equal(pgLink[0]?.live_link, validLiveUrl)

    // Reload publisher page and verify UI persistence + Leader readback on /live
    await reloadSafe(supportACtx.page, `${APP_ORIGIN}/live?shift=${encodeURIComponent(shiftAId)}`, 30_000)
    await openLiveShiftOnUi(supportACtx, APP_ORIGIN, shiftAId)
    await supportACtx.page.getByTestId('live-platform-link').waitFor({ state: 'visible', timeout: 20_000 })
    await openLiveShiftOnUi(leaderACtx, APP_ORIGIN, shiftAId)
    await leaderACtx.page.getByTestId('live-platform-link').waitFor({ state: 'visible', timeout: 20_000 })
    recordCriterion('L01', 'SCOPED_PASS_LOOPBACK_DB', {
      shift_id: shiftAId, saved_via_ui_by: 'assigned_support', live_link: validLiveUrl,
      pg_readback_matched: true, ui_reload_persisted: true, leader_other_account_ui_matched: true,
      stale_version_rejected: true, invalid_http_link_rejected: true, unassigned_member_rejected: true,
    })

    // ------------------------------------------------------------------
    // L02: Authenticated Support Publisher clicks real LiveTabCapture -> LiveTabPublisherContext -> Native MediaMTX WHIP
    // ------------------------------------------------------------------
    await supportACtx.page.getByTestId('start-live-tab-capture').click()
    await supportACtx.page.getByTestId('persistent-live-sharing-banner').waitFor({ state: 'visible', timeout: 25_000 })
    await supportACtx.page.getByTestId('persistent-live-publish-badge').waitFor({ state: 'visible', timeout: 25_000 })
    await supportACtx.page.getByTestId('local-live-tab-player').waitFor({ state: 'visible', timeout: 20_000 })

    // Wait for real app PeerConnection connected state & capture issued start response
    for (let i = 0; i < 40; i += 1) {
      const st = await getPublisherStats(supportACtx.page)
      if (st.connState === 'connected' && supportACtx.startResponses.length > 0 && st.videoPackets > 0) break
      await new Promise(r => setTimeout(r, 250))
    }
    const startABody = supportACtx.startResponses[supportACtx.startResponses.length - 1]
    assert.ok(startABody?.sessionId && startABody?.whipUrl && startABody?.token, 'L02_APP_START_RESPONSE_MISSING')
    assert.ok(Array.isArray(startABody.iceServers), 'L02_ICE_SERVERS_NOT_CONVERGED_IN_PUBLISH_GRANT')
    const pubStatsInit = await getPublisherStats(supportACtx.page)
    assert.equal(pubStatsInit.connState, 'connected', `L02_PUB_NOT_CONNECTED:${pubStatsInit.connState}`)
    const dbSessA = pg.query('select id, shift_id, status, publisher_auth_user_id from public.media_publish_sessions where id = $1', [startABody.sessionId])
    assert.equal(dbSessA.length, 1)
    assert.equal(dbSessA[0].status, 'active')
    assert.equal(dbSessA[0].publisher_auth_user_id, supportA.authUserId)
    recordCriterion('L02', 'SCOPED_PASS_LOOPBACK_RTP', {
      session_id: startABody.sessionId, media_path: startABody.mediaPath,
      app_publisher_manager: 'LiveTabPublisherContext', connection_state: pubStatsInit.connState,
      ice_servers_converged: true, pg_session_active: true,
    })

    // ------------------------------------------------------------------
    // L05, L06, L07: Independent Admin, Scoped Leader A, and Assigned Member receive real RTP via LiveSharedStreamViewer UI
    // ------------------------------------------------------------------
    await openLiveShiftOnUi(adminCtx, APP_ORIGIN, shiftAId)
    await openLiveShiftOnUi(leaderACtx, APP_ORIGIN, shiftAId)
    await openLiveShiftOnUi(memberViewerCtx, APP_ORIGIN, shiftAId)

    await Promise.all([
      adminCtx.page.getByTestId('live-shared-stream-video').waitFor({ state: 'visible', timeout: 25_000 }),
      leaderACtx.page.getByTestId('live-shared-stream-video').waitFor({ state: 'visible', timeout: 25_000 }),
      memberViewerCtx.page.getByTestId('live-shared-stream-video').waitFor({ state: 'visible', timeout: 25_000 }),
    ])

    // Wait for first decoded video frame across all 3 viewers
    for (let i = 0; i < 40; i += 1) {
      const [a, l, m] = await Promise.all([
        sampleViewerVideo(adminCtx.page),
        sampleViewerVideo(leaderACtx.page),
        sampleViewerVideo(memberViewerCtx.page),
      ])
      if (a.stats.framesDecoded > 0 && l.stats.framesDecoded > 0 && m.stats.framesDecoded > 0 && a.pixel && l.pixel && m.pixel) break
      await new Promise(r => setTimeout(r, 300))
    }

    const memDeniedB = await memberViewerCtx.postMedia({ action: 'viewer-grant', shiftId: shiftBId })
    assert.equal(memDeniedB.status(), 403)
    const adminGrant = adminCtx.viewerGrantResponses[adminCtx.viewerGrantResponses.length - 1]
    assert.ok(adminGrant && Array.isArray(adminGrant.iceServers), 'L05_ICE_SERVERS_NOT_CONVERGED_IN_VIEWER_GRANT')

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
      viewer_component: 'LiveSharedStreamViewer',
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
      permitted_shift_a_active: true,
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
    await unassignedCtx.context.close().catch(() => undefined)

    // ------------------------------------------------------------------
    // L09: Viewer reload & reconnect in real LiveSharedStreamViewer without stopping publisher
    // ------------------------------------------------------------------
    const pubBeforeReload = await getPublisherStats(supportACtx.page)
    await leaderACtx.ensureCookies()
    await leaderACtx.page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 })
    await openLiveShiftOnUi(leaderACtx, APP_ORIGIN, shiftAId)
    await leaderACtx.page.getByTestId('live-shared-stream-video').waitFor({ state: 'visible', timeout: 25_000 })
    let reconnectedLeader = await sampleViewerVideo(leaderACtx.page)
    for (let i = 0; i < 30 && reconnectedLeader.stats.framesDecoded === 0; i += 1) {
      await new Promise(r => setTimeout(r, 300))
      reconnectedLeader = await sampleViewerVideo(leaderACtx.page)
    }
    const pubAfterReload = await getPublisherStats(supportACtx.page)
    assert.ok(reconnectedLeader.stats.framesDecoded > 0, `L09_RECONNECTED_VIEWER_NO_FRAMES:${JSON.stringify({ reconnectedLeader, pubBeforeReload, pubAfterReload })}`)
    assert.ok(pubAfterReload.videoPackets > pubBeforeReload.videoPackets, 'L09_PUBLISHER_STOPPED_ON_VIEWER_RELOAD')
    recordCriterion('L09', 'SCOPED_PASS_LOOPBACK_RTP', {
      viewer_reconnected_in_ui: true,
      reconnected_frames_decoded: reconnectedLeader.stats.framesDecoded,
      publisher_packets_continued: `${pubBeforeReload.videoPackets} -> ${pubAfterReload.videoPackets}`,
    })

    // ------------------------------------------------------------------
    // L03: Switch Shift A -> Shift A2 -> Shift A in real UI, preserving exact sessionId & active publisher
    // ------------------------------------------------------------------
    const startsBeforeL03 = supportACtx.startResponses.length
    const l03ViewerBefore = await sampleViewerVideo(adminCtx.page)
    await supportACtx.page.getByTestId(`open-live-session-${shiftA2Id}`).click()
    await supportACtx.page.getByTestId('other-shift-sharing-notice').waitFor({ state: 'visible', timeout: 15_000 })
    await supportACtx.page.getByTestId('persistent-live-sharing-banner').waitFor({ state: 'visible', timeout: 15_000 })
    await supportACtx.page.getByTestId(`open-live-session-${shiftAId}`).click()
    await supportACtx.page.getByTestId('local-live-tab-player').waitFor({ state: 'visible', timeout: 15_000 })
    const l03PubAfter = await getPublisherStats(supportACtx.page)
    await new Promise(r => setTimeout(r, 1500))
    const l03ViewerAfter = await sampleViewerVideo(adminCtx.page)
    assert.equal(supportACtx.startResponses.length, startsBeforeL03, 'L03_MUST_NOT_REINITIALIZE_PUBLISHER')
    assert.equal(l03PubAfter.connState, 'connected', `L03_PUBLISHER_DISCONNECTED:${l03PubAfter.connState}`)
    assert.ok(l03ViewerAfter.stats.framesDecoded > l03ViewerBefore.stats.framesDecoded, 'L03_VIEWER_INTERRUPTED_ON_SWITCH')
    recordCriterion('L03', 'SCOPED_PASS_LOOPBACK_UI', {
      switched_sequence: 'ShiftA -> ShiftA2 -> ShiftA',
      other_shift_notice_shown: true,
      publisher_reinit_count: 0,
      preserved_session_id: startABody.sessionId,
      viewer_frames_delta: l03ViewerAfter.stats.framesDecoded - l03ViewerBefore.stats.framesDecoded,
    })

    // ------------------------------------------------------------------
    // L04: Navigate Calendar -> Reports -> Calendar in real App Shell without publisher reinit or viewer stall
    // ------------------------------------------------------------------
    const startsBeforeL04 = supportACtx.startResponses.length
    const l04PubBefore = await getPublisherStats(supportACtx.page)
    await supportACtx.page.locator('[data-testid="sidebar-calendar"], a[href="/calendar"]').first().click()
    await supportACtx.page.waitForURL(/\/calendar/, { timeout: 30_000, waitUntil: 'domcontentloaded' })
    await supportACtx.page.getByTestId('persistent-live-sharing-banner').waitFor({ state: 'visible', timeout: 15_000 })

    const adminNavBefore = await sampleViewerVideo(adminCtx.page)
    await supportACtx.page.locator('[data-testid="sidebar-reports"], a[href="/reports"]').first().click()
    await supportACtx.page.waitForURL(/\/reports/, { timeout: 30_000, waitUntil: 'domcontentloaded' })
    await supportACtx.page.getByTestId('persistent-live-sharing-banner').waitFor({ state: 'visible', timeout: 15_000 })
    await new Promise(r => setTimeout(r, 2000))
    const adminNavDuringReports = await sampleViewerVideo(adminCtx.page)
    assert.ok(adminNavDuringReports.stats.framesDecoded > adminNavBefore.stats.framesDecoded, 'L04_VIEWER_STOPPED_ON_REPORTS')

    await supportACtx.page.locator('[data-testid="sidebar-calendar"], a[href="/calendar"]').first().click()
    await supportACtx.page.waitForURL(/\/calendar/, { timeout: 30_000, waitUntil: 'domcontentloaded' })
    await supportACtx.page.getByTestId('persistent-live-sharing-banner').waitFor({ state: 'visible', timeout: 15_000 })

    const l04PubAfter = await getPublisherStats(supportACtx.page)
    assert.equal(supportACtx.startResponses.length, startsBeforeL04, 'L04_MUST_NOT_REINITIALIZE_PUBLISHER')
    assert.equal(l04PubAfter.connState, 'connected', `L04_PUBLISHER_NOT_CONNECTED:${l04PubAfter.connState}`)
    assert.ok(l04PubAfter.videoPackets > l04PubBefore.videoPackets, 'L04_PUBLISHER_PACKETS_STALLED')

    await supportACtx.page.getByTestId('return-to-shared-shift').click()
    await supportACtx.page.waitForURL(new RegExp(`/live\\?shift=${shiftAId}`), { timeout: 30_000, waitUntil: 'domcontentloaded' })
    await supportACtx.page.getByTestId('local-live-tab-player').waitFor({ state: 'visible', timeout: 15_000 })
    recordCriterion('L04', 'SCOPED_PASS_LOOPBACK_RTP', {
      navigation_path: '/live -> /calendar -> /reports -> /calendar -> /live?shift=shiftA',
      publisher_reinit_count: 0,
      publisher_state_after_return: l04PubAfter.connState,
      publisher_packets_delta: l04PubAfter.videoPackets - l04PubBefore.videoPackets,
      viewer_frames_delta_during_nav: adminNavDuringReports.stats.framesDecoded - adminNavBefore.stats.framesDecoded,
    })

    // ------------------------------------------------------------------
    // L10: Two simultaneous isolated rooms (Shift A RED vs Shift B BLUE via real UI) + Duplicate Publisher 409
    // ------------------------------------------------------------------
    const dupPubRes = await adminCtx.postMedia({ action: 'start', shiftId: shiftAId })
    assert.equal(dupPubRes.status(), 409)
    const dupPubBody = await dupPubRes.json()
    assert.equal(dupPubBody?.error?.code, 'DUPLICATE_ACTIVE_PUBLISHER')

    await openLiveShiftOnUi(hostBCtx, APP_ORIGIN, shiftBId)
    await hostBCtx.page.getByTestId('start-live-tab-capture').click()
    await hostBCtx.page.getByTestId('persistent-live-publish-badge').waitFor({ state: 'visible', timeout: 25_000 })
    const startBBody = hostBCtx.startResponses[hostBCtx.startResponses.length - 1]
    assert.ok(startBBody?.sessionId, 'L10_SHIFT_B_START_MISSING')

    await openLiveShiftOnUi(leaderBCtx, APP_ORIGIN, shiftBId)
    await leaderBCtx.page.getByTestId('live-shared-stream-video').waitFor({ state: 'visible', timeout: 25_000 })
    let roomBSample = await sampleViewerVideo(leaderBCtx.page)
    for (let i = 0; i < 30 && !roomBSample.pixel; i += 1) {
      await new Promise(r => setTimeout(r, 300))
      roomBSample = await sampleViewerVideo(leaderBCtx.page)
    }
    const roomASample = await sampleViewerVideo(leaderACtx.page)
    assert.ok(roomBSample.pixel && roomBSample.pixel.avgB > roomBSample.pixel.avgR + 40, `L10_ROOM_B_NOT_BLUE:${JSON.stringify(roomBSample)}`)
    assert.ok(roomASample.pixel && roomASample.pixel.avgR > roomASample.pixel.avgB + 40, `L10_ROOM_A_NOT_RED:${JSON.stringify(roomASample)}`)
    const leaderBGrant = leaderBCtx.viewerGrantResponses[leaderBCtx.viewerGrantResponses.length - 1]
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
    // L13: Real Active Viewer Revocation via Admin RPC remove_shift_staffing ONLY (NO direct SQL UPDATE / pc.close hack)
    //      + Shift Completion Termination (runs within initial 90s Shift A stream lifetime)
    // ------------------------------------------------------------------
    const hbRes = await supportACtx.postMedia({ action: 'heartbeat', shiftId: shiftAId, sessionId: startABody.sessionId })
    assert.equal(hbRes.status(), 200, `L13_HEARTBEAT:${await hbRes.text()}`)
    const hbBody = await hbRes.json()
    assert.ok(hbBody.token && Date.parse(hbBody.expiresAt) > Date.now())

    // Confirm memberViewer and leaderA are actively decoding frames right before revocation
    const preRevMem = await sampleViewerVideo(memberViewerCtx.page)
    const preRevLeader = await sampleViewerVideo(leaderACtx.page)
    assert.equal(preRevMem.stats.connState, 'connected', `L13_MEM_NOT_CONNECTED:${preRevMem.stats.connState}`)
    assert.equal(preRevLeader.stats.connState, 'connected', `L13_LEADER_NOT_CONNECTED:${preRevLeader.stats.connState}`)

    const curRegVer = requireOk(await service.from('shift_registrations').select('version').eq('id', regMemberViewer.id).single(), 'L13_REG_VER').version
    requireOk(await admin.client.rpc('remove_shift_staffing', {
      p_registration_id: regMemberViewer.id,
      p_notes: 'L13 active viewer revocation acceptance',
      p_expected_version: curRegVer,
    }), 'L13_REMOVE_STAFFING')

    // Independent PG17 readback confirms removed registration status
    const dbRegRemoved = pg.query('select status from public.shift_registrations where id = $1', [regMemberViewer.id])
    assert.equal(dbRegRemoved[0]?.status, 'removed', 'L13_PG_REGISTRATION_NOT_REMOVED')

    // Wait for application LiveSharedStreamViewer polling/grant renewal to automatically revoke & close active PeerConnection
    await memberViewerCtx.page.getByTestId('live-shared-stream-denied').waitFor({ state: 'visible', timeout: 8000 })
    const memVideoVisible = await memberViewerCtx.page.getByTestId('live-shared-stream-video').isVisible()
    assert.equal(memVideoVisible, false, 'L13_REVOKED_VIDEO_ELEMENT_STILL_VISIBLE')
    const memVideoDetached = await memberViewerCtx.page.evaluate(() => {
      const video = document.querySelector('[data-testid="live-shared-stream-video"]')
      return !video || video.srcObject === null
    })
    assert.equal(memVideoDetached, true, 'L13_REVOKED_VIDEO_SRC_OBJECT_STILL_ATTACHED')
    const memPcStateAfterDeny = await memberViewerCtx.page.evaluate(() => window.__adaViewerPc?.connectionState ?? null)
    assert.equal(memPcStateAfterDeny, 'closed', `L13_VIEWER_PC_NOT_CLOSED_BY_APP:${memPcStateAfterDeny}`)

    const revokedMemRes = await memberViewerCtx.postMedia({ action: 'viewer-grant', shiftId: shiftAId })
    assert.equal(revokedMemRes.status(), 403, `L13_VIEWER_GRANT_STILL_ALLOWED:${revokedMemRes.status()}`)

    const revBeforeMem = await sampleViewerVideo(memberViewerCtx.page)
    const revBeforeLeader = await sampleViewerVideo(leaderACtx.page)
    await new Promise(r => setTimeout(r, 1500))
    const revAfterMem = await sampleViewerVideo(memberViewerCtx.page)
    const revAfterLeader = await sampleViewerVideo(leaderACtx.page)
    assert.equal(revAfterMem.stats.videoPackets - revBeforeMem.stats.videoPackets, 0, 'L13_REVOKED_VIEWER_STILL_RECEIVING')
    assert.ok(revAfterLeader.stats.framesDecoded > revBeforeLeader.stats.framesDecoded, 'L13_VALID_LEADER_STOPPED_DURING_MEMBER_REVOKE')

    // Complete Shift A via real authenticated Admin RPC update_shift -> DB trigger terminates active media_publish_sessions row & denies new grants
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
      direct_sql_hack_used: false,
      manual_pc_close_used: false,
      app_auto_revoked_within_ms: 8000,
      app_viewer_denied_ui_visible: true,
      app_viewer_pc_state_after_deny: memPcStateAfterDeny,
      revoked_member_grant_status: 403,
      revoked_member_rtp_delta: 0,
      valid_leader_frames_delta_during_revoke: revAfterLeader.stats.framesDecoded - revBeforeLeader.stats.framesDecoded,
      shift_completion_session_status: dbShiftACompleted[0].status,
      post_completion_active: postCompleteBody.active ?? false,
    })

    // Free finished Shift A browser tabs cleanly before Shift B reload/stop lifecycle
    await memberViewerCtx.context.close().catch(() => undefined)
    await leaderACtx.context.close().catch(() => undefined)
    await unassignedCtx.context.close().catch(() => undefined)

    // ------------------------------------------------------------------
    // L12: Active publishing tab reload/pagehide teardown -> fresh consent required -> track-ended teardown
    // ------------------------------------------------------------------
    await hostBCtx.page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 })
    let dbReloadStoppedB = []
    for (let i = 0; i < 20; i += 1) {
      dbReloadStoppedB = pg.query('select status, ended_at from public.media_publish_sessions where id = $1', [startBBody.sessionId])
      if (dbReloadStoppedB[0]?.status === 'stopped' && dbReloadStoppedB[0]?.ended_at) break
      await new Promise(r => setTimeout(r, 250))
    }
    assert.equal(dbReloadStoppedB[0]?.status, 'stopped', 'L12_PAGEHIDE_RELOAD_DID_NOT_STOP_SESSION')
    assert.ok(dbReloadStoppedB[0]?.ended_at)
    const postReloadWhep = await fetch(leaderBGrant.whepUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${leaderBGrant.token}` }, body: 'v=0\r\n',
    })
    assert.equal(postReloadWhep.status, 404, 'L12_MEDIAMTX_NOT_TORN_DOWN_ON_RELOAD')

    // After reload, verify NO auto-publish without fresh user click
    await openLiveShiftOnUi(hostBCtx, APP_ORIGIN, shiftBId)
    assert.equal(await hostBCtx.page.getByTestId('persistent-live-sharing-banner').count(), 0, 'L12_AUTO_PUBLISHED_AFTER_RELOAD')
    await hostBCtx.page.getByTestId('start-live-tab-capture').waitFor({ state: 'visible', timeout: 15_000 })

    // Reconnect requires explicit user click on start-live-tab-capture
    await hostBCtx.page.getByTestId('start-live-tab-capture').click()
    await hostBCtx.page.getByTestId('persistent-live-publish-badge').waitFor({ state: 'visible', timeout: 25_000 })
    const restartBBody = hostBCtx.startResponses[hostBCtx.startResponses.length - 1]
    assert.ok(restartBBody?.sessionId && restartBBody.sessionId !== startBBody.sessionId, 'L12_RECONNECT_MUST_CREATE_NEW_SESSION')

    // Trigger track-ended event on captured source track and verify server teardown
    await hostBCtx.page.evaluate(() => {
      const s = window.__adaCapturedStream
      const track = s?.getVideoTracks()?.[0]
      if (track) {
        track.stop()
        track.dispatchEvent(new Event('ended'))
      }
    })
    let dbTrackStoppedB = []
    for (let i = 0; i < 20; i += 1) {
      dbTrackStoppedB = pg.query('select status, ended_at from public.media_publish_sessions where id = $1', [restartBBody.sessionId])
      if (dbTrackStoppedB[0]?.status === 'stopped' && dbTrackStoppedB[0]?.ended_at) break
      await new Promise(r => setTimeout(r, 250))
    }
    assert.equal(dbTrackStoppedB[0]?.status, 'stopped', 'L12_TRACK_ENDED_DID_NOT_STOP_SESSION')
    assert.ok(dbTrackStoppedB[0]?.ended_at)
    recordCriterion('L12', 'SCOPED_PASS_LOOPBACK_RUNTIME', {
      active_reload_pagehide_status: dbReloadStoppedB[0].status,
      post_reload_mediamtx_whep_status: 404,
      fresh_consent_required_after_reload: true,
      reconnected_session_id: restartBBody.sessionId,
      track_ended_teardown_status: dbTrackStoppedB[0].status,
    })

    // ------------------------------------------------------------------
    // L11: Explicit UI Stop button -> viewer transitions to ended & MediaMTX 404
    // ------------------------------------------------------------------
    await hostBCtx.page.getByTestId('start-live-tab-capture').click()
    await hostBCtx.page.getByTestId('persistent-live-publish-badge').waitFor({ state: 'visible', timeout: 25_000 })
    const l11StartBBody = hostBCtx.startResponses[hostBCtx.startResponses.length - 1]
    await openLiveShiftOnUi(leaderBCtx, APP_ORIGIN, shiftBId)
    await leaderBCtx.page.getByTestId('live-shared-stream-video').waitFor({ state: 'visible', timeout: 25_000 })
    await hostBCtx.page.getByTestId('stop-live-tab-capture').click()
    await hostBCtx.page.getByTestId('persistent-live-sharing-banner').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => undefined)
    assert.equal(await hostBCtx.page.getByTestId('persistent-live-sharing-banner').count(), 0)
    await leaderBCtx.page.getByTestId('live-shared-stream-ended').waitFor({ state: 'visible', timeout: 15_000 })
    const dbEndedB = pg.query('select status, ended_at from public.media_publish_sessions where id = $1', [l11StartBBody.sessionId])
    assert.equal(dbEndedB[0]?.status, 'stopped')
    assert.ok(dbEndedB[0]?.ended_at)
    const postStopWhep = await fetch(leaderBGrant.whepUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${leaderBGrant.token}` }, body: 'v=0\r\n',
    })
    assert.equal(postStopWhep.status, 404)
    recordCriterion('L11', 'SCOPED_PASS_LOOPBACK_RTP', {
      ui_stop_clicked: true, viewer_ended_banner_visible: true,
      pg_status: dbEndedB[0].status, pg_ended_at_set: true, post_stop_whep_status: 404,
    })
    await hostBCtx.context.close().catch(() => undefined)
    await leaderBCtx.context.close().catch(() => undefined)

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
      harness_sha: appSha,
      runtime_marker: marker,
      mediamtx_version: mtxVer,
      network_scope: 'local_loopback_authenticated_gotrue_pg17_mediamtx',
      use_mock_data: false,
      http_frame_fallback_allowed: false,
      runtime_schema_note: 'Disposable PG17 runtime includes integration commit 54d0f826 migration 20261201100000_rc19_w4_media_session_authority.sql so remove_shift_staffing revocation authority matches integrated DB without duplicating Codex 1 migration files on feat/rc19-w4-antigravity-frontend.',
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
