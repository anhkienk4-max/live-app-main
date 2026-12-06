import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'

// This is a scoped real HTTP/browser/PostgreSQL probe on an already marked
// disposable runtime. Only the display-picker is replaced by synthetic canvas
// capture; no real external video delivery, consent, gateway or G11 is claimed.
export async function runWanDisabledProbe({ credentials, fixtures, readDatabase, applicationSha, runtimeMarker }) {
  const result = { schema: 'rc19-w4-wan-disabled/v1', status: 'FAIL', application_sha: applicationSha,
    runtime_marker: runtimeMarker, roles: [], full_wan_acceptance: false, local_synthetic_capture: false,
    local_track_stopped: false, link_postgres_readback: false, navigation: [] }
  let browser
  let stage = 'runtime_guard'
  try {
    assert.match(runtimeMarker, /^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u)
    assert.equal(fixtures.runtimeMarker, runtimeMarker)
    assert.equal(fixtures.applicationSha, applicationSha)
    assert.equal(process.env.MEDIA_REMOTE_WAN_DEFERRED, 'true')
    const origin = 'http://127.0.0.1:3000'
    assert.equal(process.env.RC19_W4_NEXT_BASE_URL, origin)
    const shiftId = fixtures.shiftA
    assert.match(shiftId, /^[0-9a-f-]{36}$/u)
    const markerRead = readDatabase(`SELECT marker FROM public.rc19_w4_application_runtime_probe WHERE marker='${runtimeMarker}'`)
    assert.equal(markerRead, runtimeMarker)
    const sessionCount = () => Number(readDatabase(`SELECT count(*) FROM public.media_publish_sessions WHERE shift_id='${shiftId}'`))
    result.session_count_before = sessionCount()
    assert.equal(result.session_count_before, 0)
    const date = readDatabase(`SELECT date::text FROM public.shifts WHERE id='${shiftId}'`)
    assert.match(date, /^\d{4}-\d{2}-\d{2}$/u)
    const officialLink = 'https://www.tiktok.com/@rc19synthetic/live'
    browser = await chromium.launch({ headless: true })
    for (const role of ['admin', 'leader', 'member']) {
      stage = role + '_auth'
      const credential = credentials.find(item => item.role === role)
      assert.ok(credential && credential.email.endsWith('@example.test'))
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        if (role === 'admin') await ctx.addInitScript(() => {
          Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { configurable: true, value: async () => {
            const canvas = document.createElement('canvas')
            canvas.width = 64; canvas.height = 64
            const context = canvas.getContext('2d')
            context.fillStyle = '#00ff00'; context.fillRect(0, 0, 64, 64)
            const stream = canvas.captureStream(10)
            window.__rc19LocalTrack = stream.getVideoTracks()[0]
            return stream
          } })
        })
        const page = await ctx.newPage()
        let mediaRequests = 0
        page.on('request', request => {
          const url = new URL(request.url())
          if (url.pathname.startsWith('/api/media/') || /\/(whip|whep)(\/|$)/u.test(url.pathname)) mediaRequests++
        })
        await page.goto(origin + '/login')
        await page.locator('[data-testid="email-input"], [data-testid="login-email"], input[type="email"]:not([disabled])').first().fill(credential.email)
        await page.locator('[data-testid="password-input"], [data-testid="login-password"], input[type="password"]:not([disabled])').first().fill(credential.password)
        await page.locator('[data-testid="email-login-btn"], [data-testid="login-submit"], button[type="submit"]:not([disabled])').first().click()
        await page.waitForURL(url => !url.pathname.startsWith('/login'), { timeout: 20000 })
        const cookies = (await ctx.cookies()).filter(cookie => /-auth-token(?:\.\d+)?$/u.test(cookie.name))
          .sort((a,b) => Number(a.name.match(/\.(\d+)$/u)?.[1] ?? -1) - Number(b.name.match(/\.(\d+)$/u)?.[1] ?? -1))
        const raw = decodeURIComponent(cookies.map(c => c.value).join(''))
        const session = JSON.parse(raw.startsWith('base64-') ? Buffer.from(raw.slice(7), 'base64url').toString('utf8') : raw)
        const actor = fixtures.actors[role]
        assert.equal(session.user?.id ?? session.currentSession?.user?.id, actor.authUserId)
        assert.match(actor.authUserId, /^[0-9a-f-]{36}$/u)
        assert.match(actor.businessUserId, /^[0-9a-f-]{36}$/u)
        assert.equal(readDatabase(`SELECT count(*) FROM public.business_users WHERE id='${actor.businessUserId}' AND auth_user_id='${actor.authUserId}' AND system_permission='${role}'`), '1')
        // Prove the exact persisted shift is visible to this authenticated actor
        // before exercising the real date-filter interaction; never inject the list.
        const navigation = { role, collection_http: null, target_visible_in_collection: false,
          filter_http: null, target_visible_in_filtered_page: false, panel_visible: false }
        result.navigation.push(navigation)
        stage = role + '_live_scope_http'
        const query = new URLSearchParams({ entity: 'live_shifts', page: '1', pageSize: '10',
          pendingPage: '1', filters: JSON.stringify({ from: date, to: date, shiftIds: [shiftId] }) })
        const scopeResponse = await ctx.request.get(origin + '/api/operations/collection?' + query)
        navigation.collection_http = scopeResponse.status()
        assert.equal(scopeResponse.status(), 200)
        const scopeBody = await scopeResponse.json()
        navigation.target_visible_in_collection = Array.isArray(scopeBody.items)
          && scopeBody.items.some(item => item.id === shiftId)
        assert.equal(navigation.target_visible_in_collection, true)
        stage = role + '_live_route'
        await page.goto(origin + '/live?shift=' + encodeURIComponent(shiftId))
        assert.equal(new URL(page.url()).pathname, '/live')
        stage = role + '_live_filter_open'
        const toggle = page.getByTestId('live-filter-toggle')
        await toggle.waitFor({ state: 'visible', timeout: 20000 })
        if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click({ timeout: 20000 })
        const dateInput = page.locator('#live-filter-panel input[type="date"]')
        await dateInput.waitFor({ state: 'visible', timeout: 20000 })
        stage = role + '_live_filter_load'
        const matchesDateRequest = response => {
          const url = new URL(response.url())
          if (url.pathname !== '/api/operations/collection' || url.searchParams.get('entity') !== 'live_shifts') return false
          try {
            const filters = JSON.parse(url.searchParams.get('filters') || '{}')
            return filters.from === date && filters.to === date
          } catch { return false }
        }
        // Attach the response listener before changing the controlled input.
        // Waiting for the actual exact-date response prevents racing stale results.
        const [filteredResponse] = await Promise.all([
          page.waitForResponse(matchesDateRequest, { timeout: 25000 }),
          dateInput.fill(date),
        ])
        navigation.filter_http = filteredResponse.status()
        assert.equal(filteredResponse.status(), 200)
        const filteredBody = await filteredResponse.json()
        navigation.target_visible_in_filtered_page = Array.isArray(filteredBody.items)
          && filteredBody.items.some(item => item.id === shiftId)
        assert.equal(navigation.target_visible_in_filtered_page, true)
        assert.equal(await dateInput.inputValue(), date)
        stage = role + '_live_select_shift'
        const shiftCard = page.getByTestId('open-live-session-' + shiftId)
        await shiftCard.waitFor({ state: 'visible', timeout: 20000 })
        await shiftCard.click({ timeout: 20000 })
        stage = role + '_live_deferred_panel'
        await page.getByTestId('remote-media-deferred').waitFor({ state: 'visible', timeout: 20000 })
        navigation.panel_visible = true
        assert.equal(await page.getByTestId('live-shared-stream-viewer').count(), 0)
        assert.equal(await page.getByTestId('ada-hls-player').count(), 0)
        if (role === 'admin') {
          stage = 'admin_save_official_link'
          await page.getByTestId('edit-live-link').click()
          await page.getByTestId('monitor-live-link-input').fill(officialLink)
          await page.getByTestId('save-monitor-live-link').click()
          await page.getByTestId('open-official-live').waitFor({ state: 'visible', timeout: 20000 })
          assert.equal(readDatabase(`SELECT live_link FROM public.shifts WHERE id='${shiftId}'`), officialLink)
          result.link_postgres_readback = true
          stage = 'admin_local_capture'
          await page.getByTestId('start-live-tab-capture').click()
          const local = page.getByTestId('local-live-tab-player')
          await local.waitFor({ state: 'visible', timeout: 20000 })
          await page.waitForFunction(() => {
            const video = document.querySelector('[data-testid="local-live-tab-player"]')
            return video?.srcObject?.getVideoTracks().some(track => track.readyState === 'live')
          }, null, { timeout: 10000 })
          result.local_synthetic_capture = true
          await page.getByTestId('stop-live-tab-capture').click()
          await page.waitForFunction(() => window.__rc19LocalTrack?.readyState === 'ended', null, { timeout: 10000 })
          result.local_track_stopped = true
        }
        stage = role + '_official_link'
        assert.equal(await page.getByTestId('open-official-live').getAttribute('href'), officialLink)
        assert.equal(mediaRequests, 0)
        stage = role + '_remote_http'
        const headers = { Origin: origin }
        // Deliberate negative HTTP probes via the authenticated browser context,
        // separate from the page's measured automatic media traffic.
        const remoteResponses = [
          await ctx.request.get(origin + '/api/media/publisher-session?shiftId=' + shiftId),
          await ctx.request.post(origin + '/api/media/publisher-session', { headers, data: { action: 'start', shiftId } }),
          await ctx.request.post(origin + '/api/media/publisher-session', { headers, data: { action: 'viewer-grant', shiftId } }),
          await ctx.request.post(origin + '/api/media/viewer-grant', { headers, data: { shiftId } }),
        ]
        const statuses = []
        for (const response of remoteResponses) {
          statuses.push(response.status())
          const body = await response.json()
          assert.equal(response.status(), 503)
          assert.equal(body.ok, false)
          assert.equal(body.error?.code, 'MEDIA_UNAVAILABLE')
          assert.equal(body.token, undefined)
          assert.equal(body.sessionId, undefined)
        }
        assert.equal(mediaRequests, 0)
        result.roles.push({ role, authenticated: true, actor_auth_id: actor.authUserId,
          actor_business_id: actor.businessUserId, official_link_verified: true,
          remote_statuses: statuses, browser_media_requests: mediaRequests })
      } finally { await ctx.close() }
    }
    stage = 'anonymous_and_postgres'
    const anon = await browser.newContext()
    try {
      const response = await anon.request.post(origin + '/api/media/publisher-session', { data: { action: 'start', shiftId } })
      result.anon_denial_status = response.status()
      assert.equal(response.status(), 401)
    } finally { await anon.close() }
    result.session_count_after = sessionCount()
    assert.equal(result.session_count_after, result.session_count_before)
    assert.equal(readDatabase(`SELECT live_link FROM public.shifts WHERE id='${shiftId}'`), officialLink)
    result.status = 'SCOPED_PASS'
  } catch (error) {
    // Only bounded classifier; never emit raw Playwright errors, credentials, cookies or token data.
    result.failure_stage = stage
    result.failure_kind = error?.name === 'TimeoutError' ? 'TIMEOUT' : error?.name === 'AssertionError' ? 'ASSERTION' : 'OTHER'
  } finally {
    await browser?.close()
  }
  return result
}
