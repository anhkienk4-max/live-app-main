import { synchronizeCombinedSession } from './rc19-w4-combined-session.mjs'
// Integration diagnostic overlay of 4381142b: actor credential handoff (runtime only), RPC event IDs, optimistic version and deterministic approved interval. Original lane source unchanged.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import sharp from 'sharp'
import { seedTemporalAgencyFixture } from './rc19-w4-temporal-agency-fixture.mjs'
import { executeCombinedStrictTemporalPassSwap, combinedEndpointSeconds } from './rc19-w4-combined-strict-temporal-pass-swap.mjs'
import { advanceStrictShiftToLive } from './rc19-w4-combined-shift-boundary.mjs'
import { createAuthIdentity, isAuthBusinessIdentityConsistent, mapAuthIdentityToBusinessUser } from '../lib/auth/authIdentity.ts'
import { createWorkforceActualHandler } from '../lib/server/workforceActualHandler.ts'
import { createWorkforcePayrollHandler } from '../lib/server/workforcePayrollHandler.ts'
import { createSelfAttendancePhotoGetHandler, createSelfAttendancePhotoPostHandler } from '../lib/server/selfAttendancePhotoHandler.ts'
import { requirePermission } from '../lib/server/authGuards.ts'
import { createSupabaseShiftRepository } from '../lib/services/supabaseShiftService.ts'
import { createSupabaseScheduleImportPort } from '../lib/services/supabaseScheduleImportService.ts'
import { classifyRowOutcome, summarizeImportResult } from '../lib/utils/scheduleImportBatch.ts'
import { normalizeScheduleImportResult } from '../lib/utils/scheduleImportPreview.ts'
import { parseScheduleRows } from '../lib/utils/excelUtils.ts'

const testModuleSha256 = createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex')
const required = name => {
  const value = process.env[name]?.trim()
  assert.ok(value, `TEMPORAL_PAYROLL_REQUIRED_ENV_${name}`)
  return value
}
const utcIso = value => {
  const parsed = new Date(value)
  assert.ok(Number.isFinite(parsed.getTime()), 'COMBINED_TIMESTAMP_INVALID')
  return parsed.toISOString()
}
const requireOk = (result, operation) => {
  if (result?.error) throw new Error(`${operation}:${result.error.code ?? 'ERROR'}`)
  assert.ok(result?.data !== null && result?.data !== undefined, `${operation}:EMPTY_RESULT`)
  return result.data
}

function readbackUrl() {
  const raw = required('RC19_W4_RUNTIME_DATABASE_URL')
  const url = new URL(raw)
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(url.hostname), 'DATABASE_URL_NOT_DISPOSABLE_LOOPBACK')
  assert.equal(url.port, '55432', 'DATABASE_URL_NOT_DISPOSABLE_PORT')
  assert.equal(url.pathname, '/postgres', 'DATABASE_URL_DATABASE_MISMATCH')
  assert.equal(url.username, 'postgres', 'DATABASE_URL_ROLE_MISMATCH')
  assert.ok(url.password, 'DATABASE_URL_PASSWORD_REQUIRED')
  return raw
}

// Independent read-only PostgreSQL access without an undeclared npm dependency.
// The container name and local connection URL are checked before any query.
function createReadOnlyPostgres(databaseContainer) {
  readbackUrl()
  assert.match(databaseContainer, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u)
  const quote = value => {
    assert.equal(typeof value, 'string', 'POSTGRES_READBACK_PARAMETER_TYPE')
    assert.match(value, /^[A-Za-z0-9_-]+$/u, 'POSTGRES_READBACK_PARAMETER_INVALID')
    return "'" + value + "'"
  }
  return {
    async query(statement, params = []) {
      assert.match(statement.trim(), /^select\s/iu, 'POSTGRES_READBACK_SELECT_REQUIRED')
      const sql = statement.replace(/\$(\d+)/gu, (_, index) => {
        const value = params[Number(index) - 1]
        return Array.isArray(value) ? 'ARRAY[' + value.map(quote).join(',') + ']' : quote(value)
      })
      let output
      try {
        output = execFileSync('docker', [
          'exec', '-i', databaseContainer, 'psql', '-X', '-U', 'postgres', '-d', 'postgres',
          '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-Atq',
        ], {
          input: "BEGIN READ ONLY; SELECT COALESCE(json_agg(row_to_json(q)), '[]'::json)::text FROM (" + sql + ") q; COMMIT;",
          encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000,
        }).trim()
      } catch (error) {
        const sqlstate = String(error?.stderr ?? '').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/u)?.[1]
        throw new Error(sqlstate ? 'POSTGRES_READBACK_SQLSTATE:' + sqlstate : 'POSTGRES_READBACK_COMMAND_FAILED')
      }
      let rows
      try { rows = JSON.parse(output) } catch { throw new Error('POSTGRES_READBACK_JSON_INVALID') }
      assert.ok(Array.isArray(rows), 'POSTGRES_READBACK_ROWS_REQUIRED')
      return { rows }
    },
    async end() {},
  }
}

function createDisposableSqlExecutor(databaseContainer) {
  assert.match(databaseContainer, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u,
    'DISPOSABLE_DDL_DATABASE_CONTAINER_REQUIRED')
  return sql => execFileSync('docker', ['exec', '-i', databaseContainer,
    'psql', '-X', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], {
    input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000,
  })
}

function apiRequest(path, token, body) {
  return new Request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Origin: 'http://127.0.0.1',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}

async function responseBody(response, operation, status = 200) {
  const body = await response.json()
  assert.equal(response.status, status, `${operation}:HTTP_${response.status}:${body?.error?.code ?? ''}`)
  return body
}

async function seedActor(service, runtimeUrl, anonKey, name, permission, operationalRoles = []) {
  const authUserId = randomUUID()
  const businessUserId = `tpay_${randomUUID().replaceAll('-', '').slice(0, 24)}`
  const email = `${businessUserId}@example.test`
  const password = `${randomUUID()}Aa9!`
  const created = await service.auth.admin.createUser({
    id: authUserId,
    email,
    password,
    email_confirm: true,
    app_metadata: { system_permission: permission, business_user_id: businessUserId },
    user_metadata: { full_name: `Temporal Payroll ${name}` },
  })
  assert.ifError(created.error)
  const inserted = await service.from('business_users').insert({
    id: businessUserId,
    auth_user_id: authUserId,
    email,
    full_name: `Temporal Payroll ${name}`,
    role: permission === 'member' ? 'staff' : permission,
    system_permission: permission,
    operational_roles: operationalRoles,
    status: 'active',
    account_status: 'active',
    email_verified: true,
    auth_provider: 'email',
  }).select('id,auth_user_id,email,full_name,role,system_permission,operational_roles,status,account_status,email_verified,auth_provider,join_date,created_at,updated_at').single()
  if (inserted.error) {
    await service.auth.admin.deleteUser(authUserId)
    assert.ifError(inserted.error)
  }

  const sessionClient = createClient(runtimeUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const signedIn = await sessionClient.auth.signInWithPassword({ email, password })
  assert.ifError(signedIn.error)
  const token = signedIn.data.session?.access_token
  assert.ok(token, `${name}:GOTRUE_SESSION_REQUIRED`)
  const verified = await sessionClient.auth.getUser(token)
  assert.ifError(verified.error)
  const identity = createAuthIdentity(verified.data.user)
  assert.ok(identity, `${name}:AUTH_IDENTITY_REQUIRED`)
  assert.equal(identity.business_user_id, businessUserId)
  assert.equal(identity.system_permission, permission)
  assert.ok(isAuthBusinessIdentityConsistent(identity, inserted.data))
  assert.ok(mapAuthIdentityToBusinessUser(identity, [inserted.data]))
  return { authUserId, businessUserId, email, password, permission, client: sessionClient, token }
}

function createSyntheticPhotoAdapter({ service, resolveUser, createScopeClient }) {
  const files = new Map()
  let failUpload = false
  const destinations = new Set()
  const driveFor = parentId => ({
    read: async id => {
      const file = files.get(id)
      if (!file || file.parentId !== parentId) throw new Error('COMBINED_PHOTO_NOT_FOUND')
      return file.bytes
    },
    getMetadata: async id => {
      const file = files.get(id)
      if (!file || file.parentId !== parentId) throw new Error('COMBINED_PHOTO_NOT_FOUND')
      return { id, name: file.name, size_bytes: file.bytes.byteLength, parent_ids: [parentId] }
    },
    delete: async id => { files.delete(id) },
  })
  const options = {
    authorize: request => requirePermission(request, 'attendance.record_own', resolveUser,
      async () => createScopeClient(request)),
    createAdmin: () => service,
    createSession: async request => createScopeClient(request),
    createDrive: parentId => ({ drive: driveFor(parentId) }),
    prepareDestination: async (_client, input) => {
      const parentId = `synthetic-combined-${input.eventKind}-${randomUUID()}`
      destinations.add(parentId)
      const storage = { upload: async asset => {
        if (failUpload) { failUpload = false; throw new Error('COMBINED_SYNTHETIC_PROVIDER_FAULT') }
        const id = `synthetic-combined-file-${randomUUID()}`
        const bytes = new Uint8Array(asset.content)
        assert.equal(bytes.byteLength, asset.size_bytes, 'COMBINED_PHOTO_SIZE_MISMATCH')
        assert.equal(asset.external_parent_id, parentId, 'COMBINED_PHOTO_PARENT_MISMATCH')
        files.set(id, { bytes, name: asset.name, parentId })
        return { asset: { provider: 'google_drive', external_file_id: id,
          external_parent_id: parentId, name: asset.name, mime_type: asset.mime_type,
          size_bytes: bytes.byteLength } }
      } }
      return { drive: driveFor(parentId), storage, parentId, folderPath: `synthetic-combined/${input.eventKind}` }
    },
  }
  return {
    files,
    failNextUpload: () => { failUpload = true },
    parents: destinations,
    post: createSelfAttendancePhotoPostHandler(options),
    get: createSelfAttendancePhotoGetHandler(options),
  }
}

async function submitCombinedAttendance(handler, actor, shiftId, assignmentId, eventKind, requestId = randomUUID()) {
  const background = eventKind === 'check_in' ? '#b84a32' : '#315ab8'
  const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background } }).jpeg().toBuffer()
  const form = new FormData()
  form.set('shift_id', shiftId)
  form.set('role', 'technical')
  form.set('event_kind', eventKind)
  form.set('request_id', requestId)
  form.set('assignment_id', assignmentId)
  form.set('capture_source', eventKind === 'check_in' ? 'camera' : 'file_picker')
  form.set('file', new File([bytes], 'synthetic.jpg', { type: 'image/jpeg' }))
  const response = await handler(new Request('http://127.0.0.1/api/workforce/self-attendance-photo', {
    method: 'POST', headers: { Origin: 'http://127.0.0.1', Authorization: `Bearer ${actor.token}` }, body: form,
  }))
  return { response, body: await response.json(), requestId }
}

async function executeCalendarAndLiveBrowser({ member, outsider, shift, otherShiftId, shiftDate, marker, applicationSha }) {
  const appOrigin = required('RC19_W4_NEXT_BASE_URL')
  assert.equal(required('RC19_W4_EXPECTED_APPLICATION_SHA'), applicationSha,
    'COMBINED_BROWSER_APPLICATION_SHA_MISMATCH')
  const appUrl = new URL(appOrigin)
  assert.equal(appUrl.protocol, 'http:')
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(appUrl.hostname), 'COMBINED_BROWSER_URL_NOT_LOOPBACK')
  assert.equal(appUrl.port, '3000', 'COMBINED_BROWSER_PORT_MISMATCH')
  let browserStage = 'chromium_launch'
  let interactionCount=0,calendarFragments=0
  let outsiderLiveReadback=null
  console.error(`COMBINED_BROWSER_STAGE=${browserStage}`)
  const stage = value => { browserStage = value; console.error(`COMBINED_BROWSER_STAGE=${browserStage}`) }
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const observations = { authenticated: false, calendar_shift_visible: false,
    calendar_segment_detail_visible: false, live_shift_selected: false, live_link_saved: false,
    invalid_live_link_rejected: false, unassigned_calendar_denied: false, unassigned_live_denied: false }
  try {
    const loginAs = async (targetPage, actor) => {
      await targetPage.goto(new URL('/login', appOrigin).href, { waitUntil: 'domcontentloaded' })
      await targetPage.locator('[data-testid="email-input"], [data-testid="login-email"], input[type="email"]')
        .first().fill(actor.email)
      await targetPage.locator('[data-testid="password-input"], [data-testid="login-password"], input[type="password"]')
        .first().fill(actor.password)
      await targetPage.locator('[data-testid="email-login-btn"], [data-testid="login-submit"], button[type="submit"]')
        .first().click()
      await targetPage.waitForURL(url => !url.pathname.endsWith('/login'), { timeout: 20_000 })
      const cookies = (await targetPage.context().cookies()).filter(cookie => /-auth-token(?:\.\d+)?$/u.test(cookie.name))
        .sort((a, b) => a.name.localeCompare(b.name))
      const payload = cookies.map(cookie => cookie.value).join('')
      let session
      try { session = JSON.parse(payload.startsWith('base64-') ? Buffer.from(payload.slice(7), 'base64').toString('utf8') : payload) } catch { /* fail closed below */ }
      assert.ok([session?.user?.id, session?.currentSession?.user?.id].includes(actor.authUserId), 'COMBINED_BROWSER_AUTH_IDENTITY_MISMATCH')
    }
    stage('member_login')
    await loginAs(page, member)
    observations.authenticated = true

    await page.goto(new URL(`/calendar?tab=calendar&calendar_view=month&calendar_date=${shiftDate}`, appOrigin).href)
    stage('member_calendar_event')
    const event = page.getByTestId(`calendar-event-${shift.id}`)
    // FullCalendar can render the same overnight shift twice across week rows.
    // Bind every fragment to the exact persisted shift, rather than requiring a
    // unique DOM node for a multi-day event. No text fallback or forced click.
    await event.first().waitFor({ state: 'visible', timeout: 20_000 })
    const fragments=await event.count();calendarFragments=fragments
    assert.ok(fragments>=1&&fragments<=2,'COMBINED_CALENDAR_FRAGMENT_CARDINALITY')
    for(let i=0;i<fragments;i++)assert.equal(await event.nth(i).getAttribute('data-testid'),`calendar-event-${shift.id}`,'COMBINED_CALENDAR_FRAGMENT_IDENTITY')
    observations.calendar_fragment_identity_verified=true
    observations.calendar_shift_visible = true
    await event.first().click();interactionCount++
    stage('calendar_preview')
    const preview = page.getByRole('dialog')
    await preview.waitFor({ state: 'visible', timeout: 20_000 })
    await preview.getByRole('button', { name: /View Full Shift|Xem ca đầy đủ/i }).click();interactionCount++
    stage('calendar_full_detail')
    const detail = page.getByTestId('shift-detail-modal')
    await detail.waitFor({ state: 'visible', timeout: 20_000 })
    await detail.getByTestId('shift-detail-segments-section').waitFor({ state: 'visible', timeout: 15_000 })
    await detail.getByTestId('detail-segment-row-1').waitFor({ state: 'visible', timeout: 15_000 })
    observations.calendar_segment_detail_visible = true

    const selectLiveDate = async (targetPage, actorLabel) => {
      stage(actorLabel + '_live_navigation')
      await targetPage.goto(new URL('/live', appOrigin).href, { waitUntil: 'domcontentloaded' })
      stage(actorLabel + '_live_filter_open')
      const toggle = targetPage.getByTestId('live-filter-toggle')
      await toggle.waitFor({ state: 'visible', timeout: 20_000 })
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
      const filterPanel = targetPage.locator('#live-filter-panel')
      await filterPanel.waitFor({ state: 'visible', timeout: 20_000 })
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true', 'COMBINED_LIVE_FILTER_NOT_OPEN')
      stage(actorLabel + '_live_date_select')
      const dateInput = filterPanel.locator('input[type="date"]')
      await dateInput.waitFor({ state: 'visible', timeout: 15_000 })
      if (await dateInput.inputValue() !== shiftDate) await dateInput.fill(shiftDate)
      assert.equal(await dateInput.inputValue(), shiftDate, 'COMBINED_LIVE_DATE_MISMATCH')
    }
    await selectLiveDate(page, 'member')
    stage('member_live_card_visible')
    const liveCard = page.getByTestId(`open-live-session-${shift.id}`)
    await liveCard.waitFor({ state: 'visible', timeout: 20_000 })
    stage('member_live_card_open')
    await liveCard.click();interactionCount++
    await page.getByTestId('live-stream-panel').waitFor({ state: 'visible', timeout: 20_000 })
    observations.live_shift_selected = true
    stage('live_link_edit')
    await page.getByTestId('edit-live-link').click();interactionCount++
    const liveUrl = `https://www.tiktok.com/@combined_${marker.toLowerCase()}/live`
    await page.getByTestId('monitor-live-link-input').fill(liveUrl)
    stage('live_link_save_and_display')
    await page.getByTestId('save-monitor-live-link').click();interactionCount++
    await page.getByTestId('live-platform-link').filter({ hasText: new URL(liveUrl).pathname }).waitFor({ timeout: 20_000 })
    observations.live_link_saved = true
    stage('invalid_live_link_denial')
    await page.getByTestId('edit-live-link').click();interactionCount++
    await page.getByTestId('monitor-live-link-input').fill('https://unapproved.example.invalid/live')
    await page.getByTestId('save-monitor-live-link').click();interactionCount++
    await page.getByTestId('live-link-save-error').waitFor({ state: 'visible', timeout: 10_000 })
    observations.invalid_live_link_rejected = true

    const outsiderContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    try {
      const outsiderPage = await outsiderContext.newPage()
      stage('outsider_login')
      await loginAs(outsiderPage, outsider)
      stage('outsider_calendar_denial')
      await outsiderPage.goto(new URL(`/calendar?tab=calendar&calendar_view=month&calendar_date=${shiftDate}`, appOrigin).href)
      await outsiderPage.locator('[data-route-readiness="ready"]').waitFor({ state: 'visible', timeout: 20_000 })
      observations.unassigned_calendar_denied = await outsiderPage.getByTestId(`calendar-event-${shift.id}`).count() === 0
      const liveResponsePromise=outsiderPage.waitForResponse(response=>{
        const url=new URL(response.url())
        if(url.pathname!=='/api/operations/collection'||url.searchParams.get('entity')!=='live_shifts')return false
        const filters=JSON.parse(url.searchParams.get('filters')??'{}')
        return filters.from===shiftDate&&filters.to===shiftDate
      },{timeout:20_000})
      await selectLiveDate(outsiderPage, 'outsider')
      stage('outsider_live_api_scope')
      const liveResponse=await liveResponsePromise
      const liveBody=await liveResponse.json()
      const safeCode=/^[A-Z][A-Z0-9_]{2,100}$/u.test(liveBody?.error?.code??'')?liveBody.error.code:'UNRESOLVED'
      assert.equal(liveResponse.status(),200,`COMBINED_OUTSIDER_LIVE_HTTP_${liveResponse.status()}:${safeCode}`)
      assert.equal(liveBody.ownerKey,outsider.businessUserId+':member','COMBINED_OUTSIDER_LIVE_OWNER_MISMATCH')
      assert.ok(Array.isArray(liveBody.items),'COMBINED_OUTSIDER_LIVE_ITEMS_REQUIRED')
      const returnedIds=liveBody.items.map(item=>item.id)
      assert.ok(returnedIds.length<=1&&new Set(returnedIds).size===returnedIds.length,'COMBINED_OUTSIDER_LIVE_DUPLICATE_ROWS')
      assert.ok(!returnedIds.includes(shift.id),'COMBINED_OUTSIDER_LIVE_API_LEAK')
      assert.ok(returnedIds.every(id=>id===otherShiftId),'COMBINED_OUTSIDER_LIVE_UNEXPECTED_SCOPE')
      assert.equal(liveBody.total,returnedIds.length,'COMBINED_OUTSIDER_LIVE_TOTAL_MISMATCH')
      outsiderLiveReadback={http_status:liveResponse.status(),actor_business_user_id:outsider.businessUserId,target_shift_id:shift.id,allowed_other_shift_id:otherShiftId,returned_shift_ids:returnedIds,total:liveBody.total}
      stage('outsider_live_denial')
      if(returnedIds.length===0){
        await outsiderPage.getByText('Không có phiên livestream nào phù hợp với bộ lọc hiện tại.', { exact: true }).waitFor({ state: 'visible', timeout: 20_000 })
      }else{
        await outsiderPage.getByTestId(`open-live-session-${otherShiftId}`).waitFor({state:'visible',timeout:20_000})
      }
      observations.unassigned_live_denied = await outsiderPage.getByTestId(`open-live-session-${shift.id}`).count() === 0
      assert.ok(observations.unassigned_live_denied, 'COMBINED_OUTSIDER_LIVE_VISIBLE')
    } finally {
      await outsiderContext.close()
    }
    stage('browser_completed')
    return { observations, liveUrl, execution:{interaction_count:interactionCount,calendar_fragment_count:calendarFragments,actor_auth_user_ids:[member.authUserId,outsider.authUserId],actor_business_user_ids:[member.businessUserId,outsider.businessUserId],outsider_live:outsiderLiveReadback} }
  } catch (error) {
    const browserFailureKind=error?.name==='TimeoutError'?'TIMEOUT':error?.name==='AssertionError'?'ASSERTION':
      /strict mode violation/u.test(String(error?.message??''))?'STRICT_SELECTOR':
      /(?:Target page, context or browser has been closed|Target closed)/u.test(String(error?.message??''))?'BROWSER_CLOSED':'OTHER'
    console.error(`COMBINED_BROWSER_FAILURE_KIND=${browserFailureKind}`)
    throw error
  } finally {
    await context.close()
    await browser.close()
  }
}

test('RC19 W4 combined: authenticated import through approved actual work on the same segment', async () => {
  const actualApplicationSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
  assert.match(actualApplicationSha, /^[a-f0-9]{40}$/u, 'CHECKED_OUT_APPLICATION_SHA_INVALID')
  assert.equal(required('RC19_W4_TEMPORAL_APPLICATION_SHA'), actualApplicationSha,
    'RUNTIME_APPLICATION_SHA_DOES_NOT_MATCH_CHECKED_OUT_SOURCE')
  const runtimeUrl = required('RC19_W4_RUNTIME_URL')
  const runtime = new URL(runtimeUrl)
  assert.equal(runtime.protocol, 'http:')
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(runtime.hostname), 'RUNTIME_URL_NOT_DISPOSABLE_LOOPBACK')
  assert.equal(runtime.port, '55421', 'RUNTIME_URL_NOT_APPROVED_TEST_PORT')
  const databaseContainer = required('RC19_W4_RUNTIME_DATABASE_CONTAINER')
  assert.match(databaseContainer, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u, 'DATABASE_CONTAINER_NOT_MARKED_DISPOSABLE')
  const marker = required('RC19_W4_RUNTIME_DATABASE_MARKER')
  assert.match(marker, /^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u, 'DATABASE_MARKER_INVALID')
  const anonKey = required('RC19_W4_RUNTIME_ANON_KEY')
  const serviceKey = required('RC19_W4_RUNTIME_SERVICE_ROLE_KEY')
  const evidenceDir = required('RC19_W4_TEMPORAL_EVIDENCE_DIR')
  const pool = createReadOnlyPostgres(databaseContainer)
  const temporalClosureRequested = process.env.RC19_W4_COMBINED_TEMPORAL_CLOSURE === 'true'
  const strictTemporalRequested = process.env.RC19_W4_COMBINED_STRICT_TEMPORAL === 'true'
  assert.ok(!strictTemporalRequested || temporalClosureRequested, 'COMBINED_STRICT_TEMPORAL_REQUIRES_CLOSURE_MODE')
  const harnessSha = strictTemporalRequested ? required('RC19_W4_TEMPORAL_HARNESS_SHA') : null
  if (strictTemporalRequested) {
    assert.match(harnessSha, /^[a-f0-9]{40}$/u, 'COMBINED_STRICT_HARNESS_SHA_INVALID')
    const jobStartedAt = Number(required('RC19_W4_ACCEPTANCE_JOB_STARTED_AT_MS'))
    assert.ok(Number.isFinite(jobStartedAt) && jobStartedAt > 0, 'COMBINED_STRICT_JOB_START_REQUIRED')
    const budgetMinutes = Number(required('RC19_W4_STRICT_TEMPORAL_BUDGET_MINUTES'))
    assert.equal(budgetMinutes, 330, 'COMBINED_STRICT_BUDGET_MUST_BE_330_MINUTES')
    const elapsed = Date.now() - jobStartedAt
    const conservativeRemaining = 300 * 60_000
    assert.ok(budgetMinutes * 60_000 - elapsed >= conservativeRemaining,
      'COMBINED_STRICT_TEMPORAL_BUDGET_INSUFFICIENT_BEFORE_FIXTURE')
  }
  const expectedActualCount = temporalClosureRequested ? 5 : 3
  let executionStage = 'verify_runtime_identity'
  let assignmentSubstage = 'NOT_STARTED'
  let strictTemporalPassSwapEvidence = null
  let expiryBrowser = null
  let expiryBrowserEvidence = null
  let shiftStatusBoundaryEvidence = { observations: [] }
  let actorIdentities = {}

  try {
    const runtimeDb = await pool.query('select current_database() as database, current_setting(\'server_version_num\')::integer as version_num')
    assert.equal(runtimeDb.rows[0]?.database, 'postgres', 'DATABASE_IDENTITY_MISMATCH')
    assert.equal(Math.trunc(runtimeDb.rows[0]?.version_num / 10000), 17, 'POSTGRES_17_REQUIRED')
    const markerRows = await pool.query(
      'select marker from public.rc19_w4_application_runtime_probe where marker = $1', [marker],
    )
    assert.equal(markerRows.rows.length, 1, 'DIRECT_POSTGRES_RUNTIME_MARKER_MISMATCH')

    const service = createClient(runtimeUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })
    const postgrestMarker = requireOk(await service.from('rc19_w4_application_runtime_probe')
      .select('marker').eq('marker', marker), 'POSTGREST_RUNTIME_MARKER_READBACK')
    assert.equal(postgrestMarker.length, 1, 'POSTGREST_DATABASE_IDENTITY_MISMATCH')

    const [creator, administrator, leader, member, outsider, otherLeader, segmentMember, replacementMember] = await Promise.all([
      seedActor(service, runtimeUrl, anonKey, 'FixtureAdmin', 'admin'),
      seedActor(service, runtimeUrl, anonKey, 'PayrollAdmin', 'admin'),
      seedActor(service, runtimeUrl, anonKey, 'PayrollLeader', 'leader'),
      seedActor(service, runtimeUrl, anonKey, 'Worker', 'member', ['technical']),
      seedActor(service, runtimeUrl, anonKey, 'UnassignedWorker', 'member', ['technical']),
      seedActor(service, runtimeUrl, anonKey, 'OtherBrandLeader', 'leader'),
      seedActor(service, runtimeUrl, anonKey, 'SecondSegmentWorker', 'member', ['technical']),
      seedActor(service, runtimeUrl, anonKey, 'ReplacementWorker', 'member', ['technical']),
    ])
    actorIdentities = {
      fixture_admin: creator.businessUserId, approving_admin: administrator.businessUserId,
      leader: leader.businessUserId, member: member.businessUserId, outsider: outsider.businessUserId,
      other_brand_leader: otherLeader.businessUserId, second_segment_member: segmentMember.businessUserId,
      replacement_member: replacementMember.businessUserId,
    }
    const authenticatedActors=(await pool.query('select id,auth_user_id,system_permission from public.business_users where id=any($1::text[]) order by id',
      [Object.values(actorIdentities)])).rows
    assert.deepEqual(authenticatedActors,[creator,administrator,leader,member,outsider,otherLeader,segmentMember,replacementMember]
      .map(actor=>({id:actor.businessUserId,auth_user_id:actor.authUserId,system_permission:actor.permission}))
      .sort((a,b)=>a.id.localeCompare(b.id)),'COMBINED_AUTH_ACTOR_DATABASE_IDENTITY_MISMATCH')
    executionStage = 'provision_scoped_fixtures'
    const sessions = new Map([creator, administrator, leader, member, outsider, otherLeader, segmentMember, replacementMember]
      .map(actor => [actor.token, actor.client]))
    const allActors = [creator, administrator, leader, member, outsider, otherLeader, segmentMember, replacementMember]
    const sessionIdentityEvidence = []
    const ensureFreshSessions = async () => {
      if (!strictTemporalRequested) return
      sessionIdentityEvidence.push(...await Promise.all(allActors.map(actor => synchronizeCombinedSession(actor, sessions))))
    }
    const resolveUser = async request => {
      const token = request.headers.get('authorization')?.replace(/^Bearer\s+/iu, '')
      if (!token) return null
      const auth = createClient(runtimeUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      })
      const verified = await auth.auth.getUser(token)
      if (verified.error || !verified.data.user) return null
      const identity = createAuthIdentity(verified.data.user)
      if (!identity) return null
      const persisted = await service.from('business_users')
        .select('id,auth_user_id,email,full_name,role,system_permission,operational_roles,status,account_status,archived_at,deleted_at,join_date,created_at,updated_at')
        .eq('id', identity.business_user_id).maybeSingle()
      if (persisted.error || !persisted.data || !isAuthBusinessIdentityConsistent(identity, persisted.data)
        || !mapAuthIdentityToBusinessUser(identity, [persisted.data])) return null
      return { id: identity.auth_user_id, email: identity.email,
        systemPermission: identity.system_permission, businessUserId: identity.business_user_id }
    }
    const createScopeClient = request => {
      const token = request.headers.get('authorization')?.replace(/^Bearer\s+/iu, '')
      const client = token ? sessions.get(token) : null
      assert.ok(client, 'AUTHENTICATED_GOTRUE_SESSION_REQUIRED')
      return client
    }

    const brandId = `brand_tpay_${randomUUID().replaceAll('-', '').slice(0, 20)}`
    const brandName = `Temporal Payroll A2 ${marker}`
    requireOk(await service.from('brands').insert({ id: brandId, name: brandName, status: 'active' })
      .select('id').single(), 'SYNTHETIC_BRAND_CREATE')
    const platformId = `platform_tpay_${randomUUID().replaceAll('-', '').slice(0, 18)}`
    const platformName = `Temporal Payroll A2 ${marker}`
    requireOk(await service.from('platforms').insert({ id: platformId, name: platformName, status: 'active' })
      .select('id').single(), 'SYNTHETIC_PLATFORM_CREATE')

    const scopeStart = new Date(Date.now() - 60_000).toISOString()
    for (const scopeKey of ['shifts.manage', 'staff.manage', 'workforce.read']) {
      requireOk(await administrator.client.rpc('rc19_set_leader_brand_scope', {
        p_user_id: leader.businessUserId, p_brand_id: brandId, p_scope_key: scopeKey,
        p_enabled: true, p_expected_version: 0, p_valid_from: scopeStart, p_valid_until: null,
        p_reason: 'Temporal Payroll isolated acceptance scope',
      }), `LEADER_SCOPE_GRANT_${scopeKey}`)
    }

    const localPartsAt = value => Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(value).map(part => [part.type, part.value]))
    const minuteFloor = value => new Date(Math.floor(value.getTime() / 60_000) * 60_000)
    const readDatabaseClock = async () => Date.parse(utcIso((await pool.query('select clock_timestamp() as now')).rows[0].now))
    const fixtureClock = await readDatabaseClock()
    // Anchor the real K01/K02 boundary in the future. Record the full two-hour
    // actual only after crossing that boundary so both K01 attendance receipts
    // lie inside approved actual time, not after its end.
    const strictShiftStart = strictTemporalRequested ? minuteFloor(new Date(fixtureClock + 135 * 60_000)) : null
    // In strict mode keep the first segment open beyond the target actual
    // interval so check-out is recorded by the real server before its segment
    // closes. The extra two minutes are availability buffer, not payable time.
    const firstSegmentEnd = strictTemporalRequested
      ? new Date(strictShiftStart.getTime() + 122 * 60_000)
      : minuteFloor(new Date(fixtureClock + 5 * 60_000))
    const payableStart = strictTemporalRequested ? strictShiftStart : new Date(firstSegmentEnd.getTime() - 120 * 60_000)
    const laterSegmentsMinutes = strictTemporalRequested ? 20 : temporalClosureRequested ? 4 : 120
    const scheduledEnd = new Date(firstSegmentEnd.getTime() + laterSegmentsMinutes * 60_000)
    let scheduledStart = payableStart
    if (strictTemporalRequested) {
      scheduledStart = strictShiftStart
    } else if (temporalClosureRequested) {
      const parts = localPartsAt(scheduledEnd)
      const midnight = Date.parse(`${parts.year}-${parts.month}-${parts.day}T00:00:00+07:00`)
      // A real overnight parent and partial approved K01 interval; no clock
      // override and no automatic pay for its longer scheduled coverage.
      scheduledStart = new Date(Math.min(midnight - 60_000, payableStart.getTime() - 15 * 60_000))
    }
    const runtimeHealthChecks = []
    let lastRuntimeHealthCheck = fixtureClock
    const assertStrictRuntimeHealth = async now => {
      if (!strictTemporalRequested || now - lastRuntimeHealthCheck < 60_000) return
      const origin = required('RC19_W4_NEXT_BASE_URL')
      const page = await fetch(new URL('/login', origin), { redirect: 'manual' })
      assert.equal(page.status, 200, 'COMBINED_STRICT_NEXT_RUNTIME_UNHEALTHY')
      const auth = await fetch(`${runtimeUrl}/auth/v1/health`, { headers: { apikey: anonKey } })
      assert.ok(auth.ok, 'COMBINED_STRICT_GOTRUE_RUNTIME_UNHEALTHY')
      const dbMarker = await pool.query('select marker from public.rc19_w4_application_runtime_probe where marker=$1', [marker])
      assert.equal(dbMarker.rows.length, 1, 'COMBINED_STRICT_RUNTIME_MARKER_DISAPPEARED')
      runtimeHealthChecks.push({ database_clock: new Date(now).toISOString(), next_login_http: page.status,
        gotrue_health_http: auth.status, runtime_marker_matches: true })
      lastRuntimeHealthCheck = now
    }
    const awaitDatabaseBoundary = async (notBefore, notAfter, maxWaitMs) => {
      const deadline = performance.now() + maxWaitMs
      while (true) {
        const now = await readDatabaseClock()
        assert.ok(now < notAfter, 'COMBINED_DATABASE_BOUNDARY_EXPIRED')
        await assertStrictRuntimeHealth(now)
        if (now >= notBefore) {
          await ensureFreshSessions()
          return now
        }
        const remaining = deadline - performance.now()
        assert.ok(remaining > 0, 'COMBINED_DATABASE_BOUNDARY_TIMEOUT')
        await delay(Math.min(5000, notBefore - now, remaining))
      }
    }
    const startParts = localPartsAt(scheduledStart)
    const endParts = localPartsAt(scheduledEnd)
    const shiftDate = `${startParts.year}-${startParts.month}-${startParts.day}`
    const localTime = parts => `${parts.hour}:${parts.minute}`
    const localTimeAt = value => localTime(localPartsAt(new Date(value)))
    let actualStartAt = payableStart.toISOString()
    let actualEndAt = strictTemporalRequested
      ? new Date(strictShiftStart.getTime() + 120 * 60_000).toISOString()
      : firstSegmentEnd.toISOString()
    const firstSegmentEndAt = firstSegmentEnd.toISOString()
    const k02Minutes = strictTemporalRequested ? 10 : temporalClosureRequested ? 2 : 60
    const secondSegmentEndAt = new Date(firstSegmentEnd.getTime() + k02Minutes * 60_000).toISOString()
    let actualWorkedSeconds = combinedEndpointSeconds(actualStartAt, actualEndAt)
    assert.equal(actualWorkedSeconds, 7200, 'COMBINED_ACTUAL_WORK_DURATION_MISMATCH')
    assert.ok(Date.parse(firstSegmentEndAt) > fixtureClock, 'COMBINED_K01_FIXTURE_WINDOW_EXPIRED')
    const unusedPayrollDate = await pool.query(`
      select not exists (select 1 from public.workforce_payroll_periods p
        where p.period_start <= $1::date and p.period_end >= $1::date) as available
    `, [shiftDate])
    assert.equal(unusedPayrollDate.rows[0]?.available, true, 'NO_UNUSED_PAYROLL_PERIOD_DATE_FOR_CURRENT_SHIFT')
    const sourceRow = {
      Date: shiftDate,
      Time: `${localTime(startParts)} - ${localTime(endParts)}`,
      Brand: brandName,
      Platform: platformName,
      'Shift title': `Temporal payroll ${marker}`,
      'Execution Source': 'Internal',
      Host: '',
      Support: '',
      Technical: '',
      'Host count': 0,
      'Support count': 0,
      'Technical count': 1,
      custom_fields: {
        'Khung nhân sự': [
          `K01 ${localTime(startParts)} - ${localTimeAt(firstSegmentEndAt)} H0 T0 KT1`,
          `K02 ${localTimeAt(firstSegmentEndAt)} - ${localTimeAt(secondSegmentEndAt)} H0 T0 KT1`,
          `K03 ${localTimeAt(secondSegmentEndAt)} - ${localTime(endParts)} H0 T0 KT1`,
        ].join('\n'),
        'Số khung': '3',
      },
    }
    const parsed = normalizeScheduleImportResult(parseScheduleRows([sourceRow], {
      brands: new Map([[brandName, brandId]]),
      platforms: new Map([[platformName, platformId]]),
      campaigns: new Map(),
    }))
    assert.equal(parsed.errors.length, 0, 'SHIFT_FIXTURE_PARSE_FAILED')
    assert.equal(parsed.validShifts.length, 1, 'SHIFT_FIXTURE_CARDINALITY_MISMATCH')
    assert.equal(parsed.validShifts[0].staffing_segments?.length, 3,
      'COMBINED_MULTI_SEGMENT_IMPORT_PARSE_MISMATCH')
    const importPort = createSupabaseScheduleImportPort(creator.client)
    const batch = await importPort.createBatch({ source: 'google_sheets', sourceName: `Combined synthetic ${marker}`,
      createdBy: creator.businessUserId, summary: summarizeImportResult(parsed),
      previewRows: parsed.rows.map(row => row.row) })
    const batchRows = await importPort.listBatchRows(batch.id)
    assert.equal(batchRows.length, 1, 'COMBINED_IMPORT_PREVIEW_ROW_REQUIRED')
    const shiftRepository = createSupabaseShiftRepository(creator.client)
    const imported = await shiftRepository.createFromImport(batch.id, batchRows[0].source_row_number, parsed.validShifts[0])
    assert.ok(imported.shift?.id, 'COMBINED_IMPORT_CONFIRM_FAILED')
    const shift = imported.shift
    const importReadback = await pool.query(`select b.outcome, b.shift_id, s.brand_id, b.source_row->'warnings' as warnings from public.schedule_import_batch_rows b join public.shifts s on s.id=b.shift_id where b.batch_id=$1 and b.row_number=$2`, [batch.id, String(batchRows[0].source_row_number)])
    assert.equal(importReadback.rows.length, 1, 'COMBINED_IMPORT_RECEIPT_CARDINALITY')
    assert.equal(importReadback.rows[0].shift_id, shift.id, 'COMBINED_IMPORT_RECEIPT_SHIFT_MISMATCH')
    assert.equal(importReadback.rows[0].brand_id, brandId, 'COMBINED_IMPORT_BRAND_MISMATCH')
    // A runtime crossing ICT midnight is a canonical successful warning import.
    // Derive the exact outcome from the reviewed preview, then independently
    // verify both receipt outcome and stored warnings; do not accept any outcome.
    const expectedImportOutcome=classifyRowOutcome(parsed.rows[0])
    assert.ok(['imported','warning'].includes(expectedImportOutcome),'COMBINED_IMPORT_PREVIEW_NOT_IMPORTABLE')
    assert.equal(importReadback.rows[0].outcome, expectedImportOutcome, 'COMBINED_IMPORT_RECEIPT_OUTCOME')
    assert.deepEqual(importReadback.rows[0].warnings,parsed.rows[0].row.warnings,'COMBINED_IMPORT_RECEIPT_WARNINGS')
    executionStage = 'confirm_import_batch'
    const confirmedBatch = await importPort.markBatchStatus(batch.id, 'confirmed')
    assert.equal(confirmedBatch?.status, 'confirmed', 'COMBINED_IMPORT_BATCH_NOT_CONFIRMED')
    const readBatch = async id => (await pool.query('select id,status,confirmed_at,imported_rows,duplicate_rows,retryable_rows from public.schedule_import_batches where id=$1', [id])).rows
    const confirmedBatchPg = await readBatch(batch.id)
    assert.equal(confirmedBatchPg.length, 1, 'COMBINED_IMPORT_BATCH_CARDINALITY')
    assert.equal(confirmedBatchPg[0].status, 'confirmed')
    assert.ok(confirmedBatchPg[0].confirmed_at, 'COMBINED_IMPORT_CONFIRM_TIMESTAMP_MISSING')
    assert.equal(confirmedBatchPg[0].imported_rows, 1)
    assert.equal(confirmedBatchPg[0].retryable_rows, 0)
    const agencyId = seedTemporalAgencyFixture({ databaseContainer, marker, shiftId: shift.id, brandId, shiftDate,
      actorIds: [leader.businessUserId, member.businessUserId, segmentMember.businessUserId, replacementMember.businessUserId] })
    executionStage = 'provision_independent_brand_agency_scope'
    const otherBrandId = `brand_tpay_${randomUUID().replaceAll('-', '').slice(0, 20)}`
    const otherBrandName = `Combined other brand ${marker}`
    requireOk(await service.from('brands').insert({ id: otherBrandId, name: otherBrandName, status: 'active' })
      .select('id').single(), 'COMBINED_OTHER_BRAND_CREATE')
    const otherParsed = normalizeScheduleImportResult(parseScheduleRows([{
      ...sourceRow, Brand: otherBrandName, 'Shift title': `Combined alternate scope ${marker}`,
    }], { brands: new Map([[otherBrandName, otherBrandId]]), platforms: new Map([[platformName, platformId]]), campaigns: new Map() }))
    assert.equal(otherParsed.errors.length, 0)
    assert.equal(otherParsed.validShifts.length, 1)
    const otherBatch = await importPort.createBatch({ source: 'google_sheets', sourceName: `Combined other scope ${marker}`,
      createdBy: creator.businessUserId, summary: summarizeImportResult(otherParsed), previewRows: otherParsed.rows.map(row => row.row) })
    const otherRows = await importPort.listBatchRows(otherBatch.id)
    assert.equal(otherRows.length, 1)
    const otherImported = await shiftRepository.createFromImport(otherBatch.id, otherRows[0].source_row_number, otherParsed.validShifts[0])
    assert.ok(otherImported.shift?.id)
    assert.notEqual(otherImported.shift.id, shift.id)
    assert.equal((await importPort.markBatchStatus(otherBatch.id, 'confirmed'))?.status, 'confirmed')
    const otherAgencyId = seedTemporalAgencyFixture({ databaseContainer, marker, shiftId: otherImported.shift.id,
      brandId: otherBrandId, shiftDate, actorIds: [otherLeader.businessUserId, outsider.businessUserId] })
    assert.notEqual(otherAgencyId, agencyId)
    for (const scopeKey of ['shifts.manage', 'staff.manage', 'workforce.read']) {
      requireOk(await administrator.client.rpc('rc19_set_leader_brand_scope', {
        p_user_id: otherLeader.businessUserId, p_brand_id: otherBrandId, p_scope_key: scopeKey,
        p_enabled: true, p_expected_version: 0, p_valid_from: scopeStart, p_valid_until: null,
        p_reason: 'Combined separate brand acceptance scope',
      }), 'COMBINED_OTHER_BRAND_SCOPE_GRANT_' + scopeKey)
    }
    const otherScopes = requireOk(await otherLeader.client.rpc('rc19_current_leader_brand_ids', { p_scope_key: 'staff.manage' }),
      'COMBINED_OTHER_BRAND_SCOPE_READBACK')
    assert.deepEqual(otherScopes, [otherBrandId], 'COMBINED_OTHER_BRAND_SCOPE_NOT_ISOLATED')
    const agencyReadback = (await pool.query(`select business_user_id,agency_id from private.rc19_business_user_agency_memberships
      where business_user_id=any($1) and status='active' and effective_from<=statement_timestamp()
      and (effective_until is null or effective_until>statement_timestamp()) order by business_user_id`,
      [[leader.businessUserId,member.businessUserId,segmentMember.businessUserId,replacementMember.businessUserId,
        otherLeader.businessUserId,outsider.businessUserId]])).rows
    assert.equal(agencyReadback.length, 6)
    for (const [actor, expectedAgency] of [[leader,agencyId],[member,agencyId],[segmentMember,agencyId],[replacementMember,agencyId],
      [otherLeader,otherAgencyId],[outsider,otherAgencyId]])
      assert.deepEqual(agencyReadback.filter(row=>row.business_user_id===actor.businessUserId),
        [{business_user_id:actor.businessUserId,agency_id:expectedAgency}])

    const staffingSegments = requireOk(await service.from('shift_staffing_segments')
      .select('id,shift_id,segment_index,start_at,end_at').eq('shift_id', shift.id)
      .order('segment_index', { ascending: true }), 'STAFFING_SEGMENT_FIXTURE_READBACK')
    assert.equal(staffingSegments.length, 3, 'COMBINED_THREE_SEGMENTS_REQUIRED')
    const [staffingSegment, secondStaffingSegment, thirdStaffingSegment] = staffingSegments
    assert.equal(utcIso(staffingSegment.start_at), scheduledStart.toISOString(), 'COMBINED_K01_START_MISMATCH')
    assert.ok(Date.parse(actualStartAt) >= Date.parse(staffingSegment.start_at), 'COMBINED_K01_ACTUAL_BEFORE_SEGMENT')
    assert.equal(utcIso(staffingSegment.end_at), firstSegmentEndAt, 'COMBINED_K01_END_MISMATCH')
    assert.equal(utcIso(secondStaffingSegment.start_at), firstSegmentEndAt, 'COMBINED_K02_START_MISMATCH')
    assert.equal(utcIso(secondStaffingSegment.end_at), secondSegmentEndAt, 'COMBINED_K02_END_MISMATCH')
    assert.deepEqual(staffingSegments.map(segment => segment.segment_index), [1, 2, 3],
      'COMBINED_SEGMENT_INDEX_ORDER_MISMATCH')
    const segmentPgReadback = await pool.query(`select id,shift_id,segment_index,start_at,end_at
      from public.shift_staffing_segments where shift_id=$1 order by segment_index`, [shift.id])
    assert.equal(segmentPgReadback.rows.length, 3, 'COMBINED_SEGMENT_POSTGRES_CARDINALITY')
    assert.deepEqual(segmentPgReadback.rows.map(segment => Number(segment.segment_index)), [1, 2, 3])
    assert.deepEqual(segmentPgReadback.rows.map(segment => [utcIso(segment.start_at), utcIso(segment.end_at)]),
      staffingSegments.map(segment => [utcIso(segment.start_at), utcIso(segment.end_at)]),
      'COMBINED_SEGMENT_POSTGRES_MISMATCH')
    const shiftVersion = requireOk(await service.from('shifts').select('version').eq('id', shift.id).single(),
      'SHIFT_VERSION_READBACK')
    executionStage = 'cross_agency_assignment_denial'
    const readAssignmentState = async () => (await pool.query(`select s.version,
      (select count(*)::integer from public.shift_registrations r where r.shift_id=s.id) as registration_count,
      (select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from public.shift_registrations r where r.shift_id=s.id) as registrations
      from public.shifts s where s.id=$1`, [shift.id])).rows
    const beforeAgencyDenial = await readAssignmentState()
    assert.equal(beforeAgencyDenial.length, 1)
    assert.equal(beforeAgencyDenial[0].registration_count, 0)
    const deniedAgency = await creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id, p_user_id: outsider.businessUserId, p_role: 'technical',
      p_notes: 'Synthetic cross-agency denial', p_expected_version: shiftVersion.version,
      p_staffing_segment_id: staffingSegment.id,
    })
    assert.equal(deniedAgency.error?.code, '42501', 'COMBINED_CROSS_AGENCY_ASSIGNMENT_NOT_DENIED')
    assert.match(deniedAgency.error?.message ?? '', /RC19_AGENCY_CANDIDATE_MEMBERSHIP_REQUIRED/u)
    const afterAgencyDenial = await readAssignmentState()
    assert.deepEqual(afterAgencyDenial, beforeAgencyDenial, 'COMBINED_CROSS_AGENCY_ASSIGNMENT_MUTATED')
    const initialK01Actor = strictTemporalRequested ? segmentMember : member
    const initialK02Actor = strictTemporalRequested ? member : segmentMember
    const oldK02Actor = strictTemporalRequested ? replacementMember : segmentMember
    const newK02Actor = strictTemporalRequested ? segmentMember : replacementMember
    let assignment = requireOk(await creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id,
      p_user_id: initialK01Actor.businessUserId,
      p_role: 'technical',
      p_notes: 'Temporal Payroll synthetic fixture assignment',
      p_expected_version: shiftVersion.version,
      p_staffing_segment_id: staffingSegment.id,
    }), 'SEGMENT_ASSIGNMENT_FIXTURE_CREATE')

    executionStage = 'multi_segment_concurrent_assignment_and_stale_rollback'
    assignmentSubstage = 'K02_VERSION'
    const shiftBeforeK02 = requireOk(await service.from('shifts').select('version').eq('id', shift.id).single(),
      'K02_PRECONCURRENCY_SHIFT_VERSION')
    assignmentSubstage = 'K02_CONCURRENT_RPC'
    const k02Requests = await Promise.all([0, 1].map(attempt => creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id, p_user_id: initialK02Actor.businessUserId, p_role: 'technical',
      p_notes: `Combined K02 concurrent assignment ${attempt}`,
      p_expected_version: shiftBeforeK02.version, p_staffing_segment_id: secondStaffingSegment.id,
    })))
    assert.equal(k02Requests.filter(result => !result.error).length, 1,
      'COMBINED_K02_CONCURRENCY_MUST_COMMIT_EXACTLY_ONCE')
    assert.equal(k02Requests.filter(result => result.error).length, 1,
      'COMBINED_K02_CONCURRENCY_MUST_REJECT_ONE_STALE_REQUEST')
    const k02Loser = k02Requests.find(result => result.error)?.error
    assert.equal(k02Loser?.code, 'P0001', `COMBINED_K02_CONCURRENCY_WRONG_SQLSTATE:${k02Loser?.code ?? 'NONE'}`)
    assert.equal(k02Loser?.message, 'STALE_WRITE', 'COMBINED_K02_CONCURRENCY_NOT_STALE_WRITE')
    assignmentSubstage = 'K02_POSTGRES_READBACK'
    let k02AssignmentPg = await pool.query(`select r.id,r.shift_id,r.user_id,r.operational_role,
      r.staffing_segment_id,r.status,r.version,s.segment_index from public.shift_registrations r
      join public.shift_staffing_segments s on s.id=r.staffing_segment_id and s.shift_id=r.shift_id
      where r.shift_id=$1 and r.staffing_segment_id=$2 order by r.id`, [shift.id, secondStaffingSegment.id])
    assert.equal(k02AssignmentPg.rows.length, 1, 'COMBINED_K02_DUPLICATE_ASSIGNMENT')
    assert.equal(k02AssignmentPg.rows[0].user_id, initialK02Actor.businessUserId, 'COMBINED_K02_ACTOR_MISMATCH')
    assert.equal(Number(k02AssignmentPg.rows[0].segment_index), 2, 'COMBINED_K02_SEGMENT_INDEX_MISMATCH')
    assignmentSubstage = 'K01_K02_LINK_READBACK'
    const linkedAssignmentsPg = await pool.query(`select r.id,r.user_id,r.staffing_segment_id,s.segment_index
      from public.shift_registrations r join public.shift_staffing_segments s
        on s.id=r.staffing_segment_id and s.shift_id=r.shift_id
      where r.shift_id=$1 and r.status in ('approved','manually_assigned') order by s.segment_index,r.id`,
    [shift.id])
    assert.equal(linkedAssignmentsPg.rows.length, 2, 'COMBINED_MULTI_SEGMENT_ASSIGNMENT_COUNT')
    assert.deepEqual(linkedAssignmentsPg.rows.map(row => Number(row.segment_index)), [1, 2], 'COMBINED_K01_K02_SEGMENT_ORDER_MISMATCH')
    assert.deepEqual(linkedAssignmentsPg.rows.map(row => row.staffing_segment_id),
      [staffingSegment.id, secondStaffingSegment.id], 'COMBINED_ASSIGNMENT_SEGMENT_LINK_MISMATCH')
    assignmentSubstage = 'K03_VERSION'
    const beforeK03Assignment = requireOk(await service.from('shifts').select('version').eq('id', shift.id).single(),
      'K03_PREASSIGNMENT_VERSION')
    // Repeat same segment is denied without changing the roster; a distinct
    // non-overlapping segment for the same worker is a valid assignment.
    assignmentSubstage = 'K01_DUPLICATE_SNAPSHOT'
    const duplicateBefore = await readAssignmentState()
    assignmentSubstage = 'K01_DUPLICATE_RPC'
    const duplicateK01 = await creator.client.rpc('manual_assign_shift_staff_to_segment',{
      p_shift_id: shift.id,p_user_id:initialK01Actor.businessUserId,p_role:'technical',
      p_notes:'Combined duplicate K01 denial',p_expected_version:beforeK03Assignment.version,
      p_staffing_segment_id:staffingSegment.id,
    })
    assert.equal(duplicateK01.error?.code,'23505','COMBINED_DUPLICATE_K01_SQLSTATE')
    assert.equal(duplicateK01.error?.message,'ALREADY_REGISTERED','COMBINED_DUPLICATE_K01_REASON')
    assignmentSubstage = 'K01_DUPLICATE_UNCHANGED'
    assert.deepEqual(await readAssignmentState(),duplicateBefore,'COMBINED_DUPLICATE_K01_MUTATED')
    assignmentSubstage = 'K03_ASSIGNMENT_RPC'
    const k03Assignment = requireOk(await creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id, p_user_id: member.businessUserId, p_role: 'technical',
      p_notes: 'Combined K03 valid segment assignment', p_expected_version: beforeK03Assignment.version,
      p_staffing_segment_id: thirdStaffingSegment.id,
    }), 'COMBINED_K03_ASSIGNMENT')
    assignmentSubstage = 'ALL_SEGMENTS_POSTGRES_READBACK'
    const allSegmentAssignmentsPg = await pool.query(`select r.id,r.user_id,r.staffing_segment_id,s.segment_index
      from public.shift_registrations r join public.shift_staffing_segments s
        on s.id=r.staffing_segment_id and s.shift_id=r.shift_id
      where r.shift_id=$1 and r.status in ('approved','manually_assigned') order by s.segment_index,r.id`, [shift.id])
    assert.equal(allSegmentAssignmentsPg.rows.length, 3, 'COMBINED_ALL_SEGMENTS_MUST_BE_ASSIGNED')
    assert.deepEqual(allSegmentAssignmentsPg.rows.map(row => Number(row.segment_index)), [1, 2, 3], 'COMBINED_ALL_SEGMENT_ORDER_MISMATCH')
    assert.deepEqual(allSegmentAssignmentsPg.rows.map(row => row.staffing_segment_id),
      staffingSegments.map(segment => segment.id), 'COMBINED_ALL_SEGMENT_ASSIGNMENT_LINK_MISMATCH')
    assert.deepEqual(allSegmentAssignmentsPg.rows.map(row => row.user_id),
      [initialK01Actor.businessUserId, initialK02Actor.businessUserId, member.businessUserId], 'COMBINED_SEGMENT_ACTOR_MISMATCH')
    assignmentSubstage = 'K03_STALE_SNAPSHOT'
    const assignmentsBeforeStale = await readAssignmentState()
    assignmentSubstage = 'K03_STALE_RPC'
    const staleK03 = await creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id, p_user_id: replacementMember.businessUserId, p_role: 'technical',
      p_notes: 'Combined stale K03 write must leave roster unchanged',
      p_expected_version: shiftBeforeK02.version, p_staffing_segment_id: thirdStaffingSegment.id,
    })
    assert.ok(staleK03.error, 'COMBINED_STALE_ASSIGNMENT_WRITE_ALLOWED')
    assert.equal(staleK03.error.code, 'P0001', `COMBINED_STALE_K03_WRONG_SQLSTATE:${staleK03.error.code}`)
    assert.equal(staleK03.error.message, 'STALE_WRITE', 'COMBINED_STALE_K03_REASON')
    assignmentSubstage = 'K03_STALE_UNCHANGED'
    const assignmentsAfterStale = await readAssignmentState()
    assert.deepEqual(assignmentsAfterStale, assignmentsBeforeStale,
      'COMBINED_STALE_ASSIGNMENT_CHANGED_ROSTER_OR_VERSION')
    assignmentSubstage = 'ASSIGNMENT_EVIDENCE'
    let k02Assignment = k02AssignmentPg.rows[0]
    let finalAssignmentsPg = { rows: allSegmentAssignmentsPg.rows }
    if (strictTemporalRequested) {
      executionStage = 'strict_temporal_daily_pass_swap_before_cutoff'
      const shiftStartAt = Date.parse(staffingSegment.start_at)
      const cutoffAt = shiftStartAt - 2 * 60 * 60_000
      const currentClock = await readDatabaseClock()
      assert.ok(currentClock < cutoffAt, 'COMBINED_STRICT_PASS_SETUP_MISSED_CUTOFF')
      const initialK02 = k02AssignmentPg.rows[0]
      const result = await executeCombinedStrictTemporalPassSwap({
        pool, actors: { member, leader, segmentMember, replacementMember }, shift,
        segments: staffingSegments, initialK01Assignment: assignment,
        initialK02Assignment: initialK02, initialK03Assignment: k03Assignment,
        cutoffAt, shiftStartAt, readDatabaseClock, awaitDatabaseBoundary, ensureFreshSessions,
      })
      assignment = result.assignment
      strictTemporalPassSwapEvidence = result.evidence
      executionStage = 'strict_temporal_expiry_browser_prepare'
      const { prepareCombinedExpiryBrowser } = await import('./rc19-w4-combined-expiry-browser.mjs')
      expiryBrowser = await prepareCombinedExpiryBrowser({ appOrigin:required('RC19_W4_NEXT_BASE_URL'), applicationSha:actualApplicationSha, marker, pool })
      k02AssignmentPg = await pool.query(`select r.id,r.shift_id,r.user_id,r.operational_role,
        r.staffing_segment_id,r.status,r.version,s.segment_index from public.shift_registrations r
        join public.shift_staffing_segments s on s.id=r.staffing_segment_id and s.shift_id=r.shift_id
        where r.shift_id=$1 and r.staffing_segment_id=$2 and r.status in ('approved','manually_assigned')`,
      [shift.id, secondStaffingSegment.id])
      assert.equal(k02AssignmentPg.rows.length, 1, 'COMBINED_STRICT_K02_FINAL_ASSIGNMENT_READBACK')
      assert.equal(k02AssignmentPg.rows[0].id, result.k02Assignment.id)
      assert.equal(k02AssignmentPg.rows[0].user_id, replacementMember.businessUserId)
      k02Assignment = k02AssignmentPg.rows[0]
      finalAssignmentsPg = await pool.query(`select r.id,r.user_id,r.staffing_segment_id,s.segment_index
        from public.shift_registrations r join public.shift_staffing_segments s
          on s.id=r.staffing_segment_id and s.shift_id=r.shift_id
        where r.shift_id=$1 and r.status in ('approved','manually_assigned') order by s.segment_index,r.id`, [shift.id])
      assert.equal(finalAssignmentsPg.rows.length, 3, 'COMBINED_STRICT_FINAL_ASSIGNMENT_READBACK_COUNT')
      assert.deepEqual(finalAssignmentsPg.rows.map(row => row.staffing_segment_id), staffingSegments.map(segment => segment.id))
    }
    const assignmentEvidence = { imported_segment_postgres_readback: segmentPgReadback.rows,
      k02_concurrent_results: k02Requests.map(result => ({
        status: result.error ? 'REJECTED' : 'COMMITTED', error_code: result.error?.code ?? null, error_message: result.error?.message ?? null,
      })), k02_assignment_postgres_readback: k02AssignmentPg.rows,
      linked_assignments_postgres_readback: linkedAssignmentsPg.rows,
      all_segment_assignments_postgres_readback: finalAssignmentsPg.rows,
      k03_assignment_id: k03Assignment.id,
      duplicate_k01_denial: {error_code:duplicateK01.error.code,error_message:duplicateK01.error.message,unchanged:true},
      stale_k03_write: { error_code: staleK03.error.code, error_message: staleK03.error.message,
        before_sha256: createHash('sha256').update(JSON.stringify(assignmentsBeforeStale)).digest('hex'),
        after_sha256: createHash('sha256').update(JSON.stringify(assignmentsAfterStale)).digest('hex'),
        unchanged: true }, ...(strictTemporalPassSwapEvidence ? { pass_swap: strictTemporalPassSwapEvidence } : {}) }

    assignmentSubstage = 'SHIFT_READ_BEFORE_TRANSITION'
    if (strictTemporalRequested) {
      executionStage = 'strict_temporal_prepare_before_real_shift_start'
      shiftStatusBoundaryEvidence = await advanceStrictShiftToLive({
        readSnapshot: async label => {
          const database = (await pool.query(`select shift.id,shift.status,shift.status_mode,shift.version,
              shift.registration_cutoff_at,shift.start_at,shift.end_at,observed.database_clock,
              segment.start_at as assigned_segment_start_at,segment.end_at as assigned_segment_end_at,
              case when shift.status_mode='auto' then
                case when observed.database_clock>=shift.end_at then 'completed'
                  when observed.database_clock>=shift.start_at then 'live'
                  when observed.database_clock>=shift.registration_cutoff_at then 'preparing'
                  else 'scheduled' end
                else shift.status end as effective_status
            from public.shifts shift
            join public.shift_staffing_segments segment on segment.shift_id=shift.id and segment.id=$2
            cross join lateral (select clock_timestamp() as database_clock) observed
            where shift.id=$1`, [shift.id, staffingSegment.id])).rows[0]
          assert.ok(database, `COMBINED_STRICT_${label}_POSTGRES_SHIFT_READBACK`)
          const authenticated = await member.client.from('shifts')
            .select('id,status,status_mode,version,registration_cutoff_at,start_at,end_at')
            .eq('id', shift.id).single()
          assert.ifError(authenticated.error)
          assert.equal(authenticated.data?.id, shift.id, `COMBINED_STRICT_${label}_MEMBER_SHIFT_READ`)
          for (const field of ['status', 'status_mode', 'version', 'registration_cutoff_at', 'start_at', 'end_at']) {
            const pgValue = database[field]
            const apiValue = authenticated.data?.[field]
            assert.equal(field.endsWith('_at') ? Date.parse(apiValue) : apiValue,
              field.endsWith('_at') ? Date.parse(pgValue) : pgValue,
              `COMBINED_STRICT_${label}_MEMBER_${field.toUpperCase()}_DIVERGENCE`)
          }
          return {
            label,
            ...database,
            database_clock: utcIso(database.database_clock),
            registration_cutoff_at: utcIso(database.registration_cutoff_at),
            start_at: utcIso(database.start_at),
            end_at: utcIso(database.end_at),
            assigned_segment_start_at: utcIso(database.assigned_segment_start_at),
            assigned_segment_end_at: utcIso(database.assigned_segment_end_at),
            authenticated_member_readback: authenticated.data,
          }
        },
        updateStatus: async (status, expectedVersion) => {
          const updated = await shiftRepository.update(shift.id, { status }, false, expectedVersion)
          assert.ok(updated, `COMBINED_STRICT_SHIFT_${status.toUpperCase()}_TRANSITION_FAILED`)
          return { shift_id: updated.id, status: updated.status, status_mode: updated.status_mode, version: updated.version }
        },
        awaitStartBoundary: async (startAt, endAt) => {
          executionStage = 'wait_for_real_shift_start'
          return awaitDatabaseBoundary(startAt, endAt, 124 * 60_000)
        },
        onSnapshot: snapshot => {
          shiftStatusBoundaryEvidence.observations.push({
            label: snapshot.label,
            status: snapshot.status,
            effective_status: snapshot.effective_status,
            status_mode: snapshot.status_mode,
            version: snapshot.version,
            database_clock: snapshot.database_clock,
            registration_cutoff_at: snapshot.registration_cutoff_at,
            start_at: snapshot.start_at,
            end_at: snapshot.end_at,
            assigned_segment_start_at: snapshot.assigned_segment_start_at,
            assigned_segment_end_at: snapshot.assigned_segment_end_at,
          })
        },
      })
    } else {
      const shiftNow = await shiftRepository.getById(shift.id)
      assert.ok(shiftNow, 'SHIFT_FIXTURE_READ_FAILED')
      assignmentSubstage = 'SHIFT_PREPARE_TRANSITION'
      let transitioned = await shiftRepository.update(shift.id, { status: 'preparing' }, false, shiftNow.version)
      assert.ok(transitioned, 'SHIFT_FIXTURE_PREPARING_FAILED')
      assignmentSubstage = 'SHIFT_LIVE_TRANSITION'
      transitioned = await shiftRepository.update(shift.id, { status: 'live' }, false, transitioned.version)
      assert.ok(transitioned, 'SHIFT_FIXTURE_LIVE_FAILED')
    }
    executionStage = 'authenticated_calendar_and_live_monitoring'
    const browserEvidence = await executeCalendarAndLiveBrowser({ member, outsider, shift, otherShiftId:otherImported.shift.id, shiftDate, marker,
      applicationSha: actualApplicationSha })
    assert.ok(Object.values(browserEvidence.observations).every(Boolean), 'COMBINED_BROWSER_ACTION_INCOMPLETE')
    const liveScopePg=(await pool.query(`select s.id,s.brand_id,s.authoritative_agency_id,
      (select count(*)::integer from public.shift_registrations r where r.shift_id=s.id and r.user_id=$2 and r.status in ('approved','manually_assigned')) as outsider_assignments
      from public.shifts s where s.id=any($1::text[]) order by s.id`,[[shift.id,otherImported.shift.id],outsider.businessUserId])).rows
    assert.equal(liveScopePg.length,2,'COMBINED_LIVE_SCOPE_POSTGRES_CARDINALITY')
    const targetScope=liveScopePg.find(row=>row.id===shift.id),otherScope=liveScopePg.find(row=>row.id===otherImported.shift.id)
    assert.equal(targetScope.authoritative_agency_id,agencyId);assert.equal(targetScope.outsider_assignments,0)
    assert.equal(otherScope.authoritative_agency_id,otherAgencyId);assert.equal(otherScope.brand_id,otherBrandId)
    browserEvidence.execution.outsider_live.independent_postgres_scope=liveScopePg
    const liveLinkAuthReadback = requireOk(await member.client.from('shifts').select('live_link,version')
      .eq('id', shift.id).single(), 'COMBINED_LIVE_LINK_AUTHENTICATED_READBACK')
    assert.equal(liveLinkAuthReadback.live_link, browserEvidence.liveUrl, 'COMBINED_LIVE_LINK_AUTH_READBACK_MISMATCH')
    const liveLinkPgReadback = await pool.query('select id,live_link,version,status from public.shifts where id=$1', [shift.id])
    assert.equal(liveLinkPgReadback.rows.length, 1, 'COMBINED_LIVE_LINK_POSTGRES_CARDINALITY')
    assert.equal(liveLinkPgReadback.rows[0].live_link, browserEvidence.liveUrl, 'COMBINED_LIVE_LINK_POSTGRES_MISMATCH')
    assert.equal(liveLinkPgReadback.rows[0].status, 'live')
    const liveLinkVersion = liveLinkPgReadback.rows[0].version
    const outsiderLiveMutation = await outsider.client.rpc('update_shift_live_link', {
      p_shift_id: shift.id, p_live_link: 'https://www.tiktok.com/@unauthorized/live',
      p_expected_version: liveLinkVersion,
    })
    assert.ok(outsiderLiveMutation.error, 'COMBINED_UNASSIGNED_LIVE_LINK_MUTATION_ALLOWED')
    const afterDeniedLiveMutation = await pool.query('select live_link,version from public.shifts where id=$1', [shift.id])
    assert.deepEqual(afterDeniedLiveMutation.rows,
      [{ live_link: browserEvidence.liveUrl, version: liveLinkVersion }], 'COMBINED_LIVE_LINK_DENIAL_DID_NOT_ROLL_BACK')

    await ensureFreshSessions()
    executionStage = 'authenticated_attendance_check_in_out'
    const oldFlags = { feature: process.env.FEATURE_SELF_ATTENDANCE_PHOTO, storage: process.env.FILE_STORAGE_ENABLED, review: process.env.FEATURE_SELF_ATTENDANCE_REVIEW }
    process.env.FEATURE_SELF_ATTENDANCE_PHOTO = 'true'
    process.env.FILE_STORAGE_ENABLED = 'true'
    if (temporalClosureRequested) process.env.FEATURE_SELF_ATTENDANCE_REVIEW = 'true'
    const photoAdapter = createSyntheticPhotoAdapter({ service, resolveUser, createScopeClient })
    let attendancePgReadback = []
    let attendanceDenial = null
    let foreignPhotoStatus = null
    let outsiderAttendanceRows = null
    let crossSegmentAttendanceDenial = null
    let replacementLifecycleEvidence = null
    let postReplacementAssignmentReadback = null
    let replacement, replacementRow, oldK02AttendancePg, newK02AttendancePg, replacementVersion
    let galleryTemporal = null, observedK02ActualEndAt = null, temporalActualEvidence = null, reportReopenEvidence = null, actualCorrectionEvidence = null
    const attendanceTiming = []
    const verifyAttendanceWindow = async (actor, assignmentId, segment, eventKind, stage) => {
      const clock = await readDatabaseClock()
      const result = await actor.client.rpc('get_self_attendance_assignment_context', {
        p_shift_id: shift.id, p_operational_role: 'technical', p_event_kind: eventKind, p_assignment_id: assignmentId,
      })
      const sqlstate = String(result.error?.code ?? '').match(/^[0-9A-Z]{5}$/u)?.[0] ?? null
      const reason = String(result.error?.message ?? '').match(/^ATTENDANCE_[A-Z0-9_]{1,80}$/u)?.[0] ?? null
      const evidence = { stage, database_clock: new Date(clock).toISOString(),
        segment_start: utcIso(segment.start_at), segment_end: utcIso(segment.end_at),
        expected_eligible: true, actual_eligible: !result.error && Boolean(result.data),
        sqlstate, reason }
      attendanceTiming.push(evidence)
      if (result.error || !result.data) {
        // Fixed-vocabulary diagnostic, retained by the current sanitizer.
        console.error('COMBINED_ATTENDANCE_PREFLIGHT_' + stage + ':' + (sqlstate ?? 'EMPTY'))
        throw new Error('COMBINED_ATTENDANCE_PREFLIGHT_' + stage + ':' + (sqlstate ?? 'EMPTY'))
      }
      assert.equal(utcIso(result.data.start_at), evidence.segment_start, 'COMBINED_ATTENDANCE_PREFLIGHT_START_MISMATCH')
      assert.equal(utcIso(result.data.end_at), evidence.segment_end, 'COMBINED_ATTENDANCE_PREFLIGHT_END_MISMATCH')
    }
    try {
      // Keep the same cross-segment denial using the independently assigned
      // K02 actor. Do not spend the K01/K03 actor's photo budget on this probe.
      const wrongSegmentAttendance = await submitCombinedAttendance(photoAdapter.post, oldK02Actor, shift.id,
        assignment.id, 'check_in')
      assert.equal(wrongSegmentAttendance.response.status, 403,
        'COMBINED_CROSS_SEGMENT_ATTENDANCE_STATUS_MISMATCH')
      assert.equal(wrongSegmentAttendance.body?.error?.code, 'ATTENDANCE_PHOTO_SHIFT_NOT_ELIGIBLE',
        'COMBINED_CROSS_SEGMENT_ATTENDANCE_ERROR_MISMATCH')
      const deniedSegmentRows = await pool.query(`select
        (select count(*)::integer from public.self_attendance_events where request_id=$1::uuid) as events,
        (select count(*)::integer from public.self_attendance_photo_evidence where request_id=$1::uuid) as photos`,
      [wrongSegmentAttendance.requestId])
      assert.deepEqual(deniedSegmentRows.rows, [{ events: 0, photos: 0 }],
        'COMBINED_CROSS_SEGMENT_ATTENDANCE_PERSISTED')
      crossSegmentAttendanceDenial = { actor_id:oldK02Actor.businessUserId,assigned_registration_id:k02Assignment.id,
        attempted_registration_id:assignment.id,http_status: wrongSegmentAttendance.response.status,
        error_code: wrongSegmentAttendance.body?.error?.code ?? null,
        request_id: wrongSegmentAttendance.requestId, postgres_readback: deniedSegmentRows.rows[0] }
      const deniedOutsider = await submitCombinedAttendance(photoAdapter.post, outsider, shift.id, assignment.id, 'check_in')
      assert.equal(deniedOutsider.response.status, 403, 'COMBINED_UNASSIGNED_ATTENDANCE_STATUS_MISMATCH')
      assert.equal(deniedOutsider.body?.error?.code, 'ATTENDANCE_PHOTO_SHIFT_NOT_ELIGIBLE',
        'COMBINED_UNASSIGNED_ATTENDANCE_ERROR_MISMATCH')
      attendanceDenial = { http_status: deniedOutsider.response.status,
        error_code: deniedOutsider.body?.error?.code ?? null }
      await verifyAttendanceWindow(member, assignment.id, staffingSegment, 'check_in', 'K01_CHECK_IN')
      const checkIn = await submitCombinedAttendance(photoAdapter.post, member, shift.id, assignment.id, 'check_in')
      assert.equal(checkIn.response.status, 200, `COMBINED_CHECK_IN_HTTP_${checkIn.response.status}:${checkIn.body?.error?.code ?? ''}`)
      const readCheckIn = () => pool.query(`select e.id,e.request_id,e.assignment_id,e.recorded_at,e.verification_status,p.external_file_id,p.external_parent_id,p.checksum_sha256,p.size_bytes from public.self_attendance_events e join public.self_attendance_photo_evidence p on p.request_id=e.request_id where e.request_id=$1::uuid and e.assignment_id=$2`, [checkIn.requestId, assignment.id])
      const beforeRetry = await readCheckIn()
      assert.equal(beforeRetry.rows.length, 1, 'COMBINED_CHECK_IN_INITIAL_RECEIPT_CARDINALITY')
      const initialPhotoCount = photoAdapter.files.size
      const checkInRetry = await submitCombinedAttendance(photoAdapter.post, member, shift.id, assignment.id,
        'check_in', checkIn.requestId)
      const safeRetryCode = String(checkInRetry.body?.error?.code ?? '').match(/^[A-Z0-9_]{1,100}$/u)?.[0] ?? 'UNKNOWN'
      assert.equal(checkInRetry.response.status, 200, `COMBINED_CHECK_IN_RETRY_DENIED:HTTP_${checkInRetry.response.status}:${safeRetryCode}`)
      assert.deepEqual((await readCheckIn()).rows, beforeRetry.rows, 'COMBINED_CHECK_IN_RETRY_MUTATED_RECEIPT')
      assert.equal(photoAdapter.files.size, initialPhotoCount, 'COMBINED_CHECK_IN_RETRY_DUPLICATE_PHOTO')
      assert.ok(checkIn.body.event?.event_id, 'COMBINED_CHECK_IN_EVENT_ID_REQUIRED')
      assert.equal(checkInRetry.body.event?.event_id, checkIn.body.event?.event_id,
        'COMBINED_CHECK_IN_RETRY_CREATED_DUPLICATE')
      if (strictTemporalRequested) {
        const checkInTime = await pool.query('select recorded_at from public.self_attendance_events where request_id=$1::uuid',
          [checkIn.requestId])
        assert.equal(checkInTime.rows.length, 1, 'COMBINED_STRICT_CHECK_IN_TIMESTAMP_READBACK')
        actualStartAt = utcIso(checkInTime.rows[0].recorded_at)
        executionStage = 'complete_k01_actual_interval_on_real_clock'
        await awaitDatabaseBoundary(Date.parse(new Date(Date.parse(actualStartAt) + 120 * 60_000).toISOString()),
          Date.parse(staffingSegment.end_at), 123 * 60_000)
      }
      await verifyAttendanceWindow(member, assignment.id, staffingSegment, 'check_out', 'K01_CHECK_OUT')
      const checkOut = await submitCombinedAttendance(photoAdapter.post, member, shift.id, assignment.id, 'check_out')
      assert.equal(checkOut.response.status, 200, `COMBINED_CHECK_OUT_HTTP_${checkOut.response.status}:${checkOut.body?.error?.code ?? ''}`)
      if (strictTemporalRequested) {
        const checkOutTime = await pool.query('select recorded_at from public.self_attendance_events where request_id=$1::uuid',
          [checkOut.requestId])
        assert.equal(checkOutTime.rows.length, 1, 'COMBINED_STRICT_CHECK_OUT_TIMESTAMP_READBACK')
        actualEndAt = utcIso(checkOutTime.rows[0].recorded_at)
        // Keep the real elapsed two-hour requirement separate from the
        // payable endpoint-truncation rule; crossing a second is not extra elapsed work.
        assert.ok(Date.parse(actualEndAt) - Date.parse(actualStartAt) >= 7200_000,
          'COMBINED_STRICT_K01_ACTUAL_INTERVAL_SHORT')
        actualWorkedSeconds = combinedEndpointSeconds(actualStartAt, actualEndAt)
      }
      // Cross the actual PostgreSQL boundary, not the runner's wall clock.
      // K02 emergency handover and positive attendance need the same real interval.
      await awaitDatabaseBoundary(Date.parse(secondStaffingSegment.start_at) + 1000,
        Date.parse(secondStaffingSegment.end_at), 6 * 60_000)
      await verifyAttendanceWindow(oldK02Actor, k02Assignment.id, secondStaffingSegment, 'check_in', 'OLD_K02_CHECK_IN')
      const oldK02CheckIn = await submitCombinedAttendance(photoAdapter.post, oldK02Actor, shift.id,
        k02Assignment.id, 'check_in')
      assert.equal(oldK02CheckIn.response.status, 200, 'COMBINED_OLD_K02_CHECK_IN_FAILED')
      await verifyAttendanceWindow(oldK02Actor, k02Assignment.id, secondStaffingSegment, 'check_out', 'OLD_K02_CHECK_OUT')
      const oldK02CheckOut = await submitCombinedAttendance(photoAdapter.post, oldK02Actor, shift.id,
        k02Assignment.id, 'check_out')
      assert.equal(oldK02CheckOut.response.status, 200, 'COMBINED_OLD_K02_CHECK_OUT_FAILED')
      oldK02AttendancePg = await pool.query(`select id,shift_id,staff_id,assignment_id,event_kind,recorded_at
        from public.self_attendance_events where request_id=any($1::uuid[]) order by event_kind`,
      [[oldK02CheckIn.requestId, oldK02CheckOut.requestId]])
      assert.equal(oldK02AttendancePg.rows.length, 2, 'COMBINED_OLD_K02_ATTENDANCE_READBACK_COUNT')
      assert.ok(oldK02AttendancePg.rows.every(event => event.shift_id === shift.id
        && event.staff_id === oldK02Actor.businessUserId && event.assignment_id === k02Assignment.id))

      // Prove the replacement wrapper rolls every write back if its final audit
      // insert fails. The trigger is isolated to this disposable database and
      // exact synthetic reason, and is removed in finally.
      const runSuffix = marker.slice('RC19_W4_APPLICATION_'.length).replaceAll('_', '')
      assert.match(runSuffix, /^\d+$/u, 'COMBINED_TEST_FAILPOINT_SUFFIX_INVALID')
      const triggerName = `rc19_w4_combined_abort_${runSuffix}`
      const functionName = `${triggerName}_fn`
      const failureReason = `RC19_W4_ROLLBACK_${marker}`
      const executeDisposableSql = createDisposableSqlExecutor(databaseContainer)
      const failingAuditTrigger = `CREATE FUNCTION public.${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.reason = '${failureReason}' THEN RAISE EXCEPTION 'RC19_TEST_AUDIT_FAILURE'; END IF; RETURN NEW; END $$;
        CREATE TRIGGER ${triggerName} BEFORE INSERT ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.${functionName}();\n`
      const removeFailpoint = `DROP TRIGGER IF EXISTS ${triggerName} ON public.audit_logs;\nDROP FUNCTION IF EXISTS public.${functionName}();\n`
      const replacementState = async () => pool.query(`select s.version,
        (select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from public.shift_registrations r where r.shift_id=s.id) as registrations,
        (select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.rc19_shift_assignment_replacements x where x.shift_id=s.id) as receipts,
        (select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]'::jsonb) from private.rc19_staff_incidents i where i.shift_id=s.id) as incidents,
        (select count(*)::integer from public.audit_logs a where a.module='staffing' and a.action='incident_recorded' and a.reason=$2) as failpoint_audits
        from public.shifts s where s.id=$1`, [shift.id, failureReason])
      const replacementBeforeRollback = await replacementState()
      const handoverClock = await pool.query('select clock_timestamp() as effective_at')
      const replacementEffectiveAt = utcIso(handoverClock.rows[0].effective_at)
      assert.ok(Date.parse(replacementEffectiveAt) >= Math.max(...oldK02AttendancePg.rows.map(event => Date.parse(event.recorded_at))), 'COMBINED_HANDOVER_PRECEDES_OLD_ATTENDANCE')
      let replacementAfterRollback
      executeDisposableSql(failingAuditTrigger)
      let injectedRollback
      try {
        injectedRollback = await creator.client.rpc('replace_shift_assignment_with_incident_v1', {
          p_shift_id: shift.id, p_staffing_segment_id: secondStaffingSegment.id,
          p_registration_id: k02Assignment.id, p_replacement_user_id: newK02Actor.businessUserId,
          p_role: 'technical', p_expected_shift_version: liveLinkVersion,
          p_expected_registration_version: k02Assignment.version,
          p_effective_at: replacementEffectiveAt, p_reason: failureReason,
          p_is_emergency: true, p_idempotency_key: randomUUID(), p_incident_type: 'authorized_absence',
          p_evidence_reference_id: null,
        })
        assert.equal(injectedRollback.error?.message, 'RC19_TEST_AUDIT_FAILURE',
          'COMBINED_REPLACEMENT_FAILPOINT_NOT_REACHED')
        replacementAfterRollback = await replacementState()
        assert.deepEqual(replacementAfterRollback, replacementBeforeRollback,
          'COMBINED_REPLACEMENT_FAILURE_DID_NOT_ROLL_BACK_ALL_WRITES')
      } finally {
        executeDisposableSql(removeFailpoint)
      }

      executionStage = 'replacement_concurrency_and_historical_linkage'
      assert.ok(Date.parse(replacementEffectiveAt) >= Date.parse(secondStaffingSegment.start_at)
        && Date.parse(replacementEffectiveAt) < Date.parse(secondStaffingSegment.end_at),
      'COMBINED_REPLACEMENT_TIME_OUTSIDE_K02')
      const replacementCalls = await Promise.all([0, 1].map(attempt => creator.client.rpc(
        'replace_shift_assignment_with_incident_v1', {
          p_shift_id: shift.id, p_staffing_segment_id: secondStaffingSegment.id,
          p_registration_id: k02Assignment.id, p_replacement_user_id: newK02Actor.businessUserId,
          p_role: 'technical', p_expected_shift_version: liveLinkVersion,
          p_expected_registration_version: k02Assignment.version, p_effective_at: replacementEffectiveAt,
          p_reason: `Combined K02 replacement concurrency ${attempt}`, p_is_emergency: true,
          p_idempotency_key: randomUUID(), p_incident_type: 'planned_reassignment', p_evidence_reference_id: null,
        })))
      assert.equal(replacementCalls.filter(result => !result.error).length, 1,
        'COMBINED_REPLACEMENT_CONCURRENCY_MUST_COMMIT_ONCE')
      assert.equal(replacementCalls.filter(result => result.error).length, 1,
        'COMBINED_REPLACEMENT_CONCURRENCY_MUST_REJECT_ONE')
      assert.equal(replacementCalls.find(result => result.error)?.error.code, '40001',
        'COMBINED_REPLACEMENT_CONCURRENCY_WRONG_SQLSTATE')
      replacement = replacementCalls.find(result => !result.error).data
      assert.equal(replacement.registration.staffing_segment_id, secondStaffingSegment.id)
      assert.equal(replacement.registration.user_id, newK02Actor.businessUserId)
      assert.equal(replacement.canonical_incident.original_registration_id, k02Assignment.id)
      assert.equal(replacement.canonical_incident.replacement_registration_id, replacement.registration.id)
      const replacementPg = await pool.query(`select x.id as receipt_id,x.shift_id,x.staffing_segment_id,
        x.old_registration_id,x.new_registration_id,x.old_user_id,x.replacement_user_id,x.effective_at,
        oldr.status as old_status,oldr.staffing_segment_id as old_segment_id,
        newr.status as new_status,newr.staffing_segment_id as new_segment_id,
        i.id as incident_id,i.incident_type,i.review_state,
        (select count(*)::integer from public.audit_logs a where a.entity_type='staff_incident' and a.entity_id=i.id::text) as audit_count
        from public.rc19_shift_assignment_replacements x
        join public.shift_registrations oldr on oldr.id=x.old_registration_id
        join public.shift_registrations newr on newr.id=x.new_registration_id
        join private.rc19_staff_incidents i on i.replacement_receipt_id=x.id
        where x.id=$1::uuid`, [replacement.replacement_id])
      assert.equal(replacementPg.rows.length, 1, 'COMBINED_REPLACEMENT_RECEIPT_READBACK_COUNT')
      replacementRow = replacementPg.rows[0]
      assert.equal(replacementRow.shift_id, shift.id)
      assert.equal(replacementRow.staffing_segment_id, secondStaffingSegment.id)
      assert.equal(replacementRow.old_registration_id, k02Assignment.id)
      assert.equal(replacementRow.new_registration_id, replacement.registration.id)
      assert.equal(replacementRow.old_user_id, oldK02Actor.businessUserId)
      assert.equal(replacementRow.replacement_user_id, newK02Actor.businessUserId)
      assert.equal(replacementRow.old_status, 'removed')
      assert.equal(replacementRow.new_status, 'manually_assigned')
      assert.equal(replacementRow.old_segment_id, secondStaffingSegment.id)
      assert.equal(replacementRow.new_segment_id, secondStaffingSegment.id)
      assert.equal(replacementRow.incident_type, 'planned_reassignment')
      assert.equal(replacementRow.audit_count, 1)
      replacementLifecycleEvidence = { rollback: { injected_audit_failure: injectedRollback.error.code,
        before: replacementBeforeRollback.rows[0], after: replacementAfterRollback.rows[0], unchanged: true },
        concurrent_results: replacementCalls.map(result => ({ status: result.error ? 'REJECTED' : 'COMMITTED',
          error_code: result.error?.code ?? null })), postgres_readback: replacementRow }
      replacementVersion = (await replacementState()).rows[0].version
      assert.ok(replacementVersion > liveLinkVersion, 'COMBINED_REPLACEMENT_VERSION_NOT_ADVANCED')
      replacementLifecycleEvidence.old_attendance_postgres_readback = oldK02AttendancePg.rows
      replacementLifecycleEvidence.committed_shift_version = replacementVersion
      await verifyAttendanceWindow(newK02Actor, replacement.registration.id, {...secondStaffingSegment,start_at:replacementRow.effective_at}, 'check_in', 'NEW_K02_CHECK_IN')
      const newK02CheckIn = await submitCombinedAttendance(photoAdapter.post, newK02Actor, shift.id,
        replacement.registration.id, 'check_in')
      assert.equal(newK02CheckIn.response.status, 200, 'COMBINED_REPLACEMENT_K02_CHECK_IN_FAILED')
      await verifyAttendanceWindow(newK02Actor, replacement.registration.id, {...secondStaffingSegment,start_at:replacementRow.effective_at}, 'check_out', 'NEW_K02_CHECK_OUT')
      const newK02CheckOut = await submitCombinedAttendance(photoAdapter.post, newK02Actor, shift.id,
        replacement.registration.id, 'check_out')
      assert.equal(newK02CheckOut.response.status, 200, 'COMBINED_REPLACEMENT_K02_CHECK_OUT_FAILED')
      newK02AttendancePg = await pool.query(`select id,shift_id,staff_id,assignment_id,event_kind,recorded_at
        from public.self_attendance_events where request_id=any($1::uuid[]) order by event_kind`,
      [[newK02CheckIn.requestId, newK02CheckOut.requestId]])
      assert.equal(newK02AttendancePg.rows.length, 2, 'COMBINED_REPLACEMENT_K02_ATTENDANCE_READBACK_COUNT')
      assert.ok(newK02AttendancePg.rows.every(event => event.shift_id === shift.id
        && event.staff_id === newK02Actor.businessUserId && event.assignment_id === replacement.registration.id))
      replacementLifecycleEvidence.post_replacement_attendance_postgres_readback = newK02AttendancePg.rows
      postReplacementAssignmentReadback = await pool.query(`select r.id,r.user_id,r.status,r.staffing_segment_id,s.segment_index
        from public.shift_registrations r join public.shift_staffing_segments s
          on s.id=r.staffing_segment_id and s.shift_id=r.shift_id
        where r.shift_id=$1 and r.status in ('approved','manually_assigned') order by s.segment_index,r.id`, [shift.id])
      assert.equal(postReplacementAssignmentReadback.rows.length, 3, 'COMBINED_POST_REPLACEMENT_ACTIVE_ASSIGNMENTS')
      assert.deepEqual(postReplacementAssignmentReadback.rows.map(row => row.staffing_segment_id),
        staffingSegments.map(segment => segment.id), 'COMBINED_POST_REPLACEMENT_SEGMENT_IDENTITY')
      assert.deepEqual(postReplacementAssignmentReadback.rows.map(row => row.user_id),
        [member.businessUserId, newK02Actor.businessUserId, member.businessUserId],
        'COMBINED_POST_REPLACEMENT_ACTOR_TRANSITIONS')
      if (temporalClosureRequested) {
        await awaitDatabaseBoundary(Date.parse(replacementRow.effective_at) + 1000, Date.parse(secondStaffingSegment.end_at), 10_000)
        observedK02ActualEndAt = utcIso((await pool.query('select clock_timestamp() as effective_at')).rows[0].effective_at)
      }
      const authenticatedEvents = requireOk(await member.client.rpc('get_my_self_attendance', {
        p_shift_id: shift.id, p_limit: 10,
      }), 'COMBINED_AUTHENTICATED_ATTENDANCE_READBACK')
      assert.equal(authenticatedEvents.length, 2, 'COMBINED_AUTHENTICATED_ATTENDANCE_COUNT')
      assert.deepEqual(new Set(authenticatedEvents.map(event => event.event)), new Set(['check_in', 'check_out']))
      assert.ok(authenticatedEvents.every(event => event.staff_id === member.businessUserId
        && event.shift_id === shift.id && event.assignment_id === assignment.id))
      assert.equal(photoAdapter.files.size, 6, 'COMBINED_ATTENDANCE_PHOTO_CARDINALITY')
      assert.ok(authenticatedEvents.every(event => event.verification_status === 'pending_verification'))
      const attendanceIds = authenticatedEvents.map(event => event.event_id)
      assert.ok(attendanceIds.every(id => typeof id === 'string' && /^[a-f0-9-]{36}$/u.test(id)), 'COMBINED_ATTENDANCE_EVENT_IDS_REQUIRED')
      assert.equal(new Set(attendanceIds).size, 2, 'COMBINED_ATTENDANCE_EVENT_IDS_NOT_DISTINCT')
      const foreignPhotoRead = await photoAdapter.get(new Request(
        `http://127.0.0.1/api/workforce/self-attendance-photo?event_id=${attendanceIds[0]}`,
        { headers: { Authorization: `Bearer ${outsider.token}` } },
      ))
      assert.equal(foreignPhotoRead.status, 403, 'COMBINED_FOREIGN_PHOTO_READ_ALLOWED')
      foreignPhotoStatus = foreignPhotoRead.status
      attendancePgReadback = (await pool.query(`select e.id,e.request_id,e.shift_id,e.staff_id,e.assignment_id,
          e.event_kind,e.recorded_at,e.verification_status,p.external_file_id,p.external_parent_id,
          p.size_bytes,p.checksum_sha256,p.provider
        from public.self_attendance_events e join public.self_attendance_photo_evidence p
          on p.request_id=e.request_id where e.id::text = any($1) order by e.event_kind`, [attendanceIds])).rows
      assert.equal(attendancePgReadback.length, 2, 'COMBINED_ATTENDANCE_POSTGRES_CARDINALITY')
      assert.ok(attendancePgReadback.every(event => Date.parse(event.recorded_at) >= Date.parse(actualStartAt)
        && Date.parse(event.recorded_at) <= Date.parse(actualEndAt)), 'COMBINED_K01_ATTENDANCE_OUTSIDE_APPROVED_ACTUAL')
      for (const row of attendancePgReadback) {
        assert.equal(row.shift_id, shift.id)
        assert.equal(row.staff_id, member.businessUserId)
        assert.equal(row.assignment_id, assignment.id)
        assert.equal(row.verification_status, 'pending_verification')
        assert.equal(row.provider, 'google_drive', 'COMBINED_PHOTO_METADATA_PROVIDER_CONTRACT')
        assert.ok(photoAdapter.files.has(row.external_file_id), 'COMBINED_PHOTO_BYTES_NOT_IN_SYNTHETIC_ADAPTER')
        assert.ok(photoAdapter.parents.has(row.external_parent_id), 'COMBINED_PHOTO_PARENT_NOT_ISOLATED')
        const photoReadback = await photoAdapter.get(new Request(
          `http://127.0.0.1/api/workforce/self-attendance-photo?event_id=${row.id}`,
          { headers: { Authorization: `Bearer ${member.token}` } },
        ))
        assert.equal(photoReadback.status, 200, 'COMBINED_MEMBER_PHOTO_READBACK_DENIED')
        const bytes = new Uint8Array(await photoReadback.arrayBuffer())
        assert.equal(bytes.byteLength, row.size_bytes)
        assert.equal(createHash('sha256').update(bytes).digest('hex'), row.checksum_sha256)
      }
      const outsiderAttendance = await pool.query(`select count(*)::integer as count
        from public.self_attendance_events where shift_id=$1 and staff_id=$2`, [shift.id, outsider.businessUserId])
      assert.equal(outsiderAttendance.rows[0]?.count, 0, 'COMBINED_UNAUTHORIZED_ATTENDANCE_MUTATION_NOT_ROLLED_BACK')
      outsiderAttendanceRows = outsiderAttendance.rows[0]?.count ?? null
      const freshMemberClient = createClient(runtimeUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      })
      const reauthenticated = await freshMemberClient.auth.signInWithPassword({ email: member.email, password: member.password })
      assert.ifError(reauthenticated.error)
      const reauthenticatedEvents = requireOk(await freshMemberClient.rpc('get_my_self_attendance', {
        p_shift_id: shift.id, p_limit: 10,
      }), 'COMBINED_REAUTHENTICATED_ATTENDANCE_READBACK')
      assert.deepEqual(new Set(reauthenticatedEvents.map(event => event.event_id)), new Set(attendanceIds),
        'COMBINED_ATTENDANCE_NOT_PERSISTED_ACROSS_REAUTH')
      const originalBeforeLogout=await member.client.auth.getUser(member.token)
      assert.ifError(originalBeforeLogout.error)
      assert.equal(originalBeforeLogout.data.user.id,member.authUserId,'COMBINED_ORIGINAL_SESSION_BEFORE_LOGOUT')
      const localLogout=await freshMemberClient.auth.signOut({scope:'local'})
      assert.ifError(localLogout.error)
      const originalAfterLogout=await member.client.auth.getUser(member.token)
      assert.ifError(originalAfterLogout.error)
      assert.equal(originalAfterLogout.data.user.id,member.authUserId,'COMBINED_ORIGINAL_SESSION_AFTER_LOCAL_LOGOUT')
      replacementLifecycleEvidence.member_session_continuity={logout_scope:'local',
        before_auth_user_id:originalBeforeLogout.data.user.id,after_auth_user_id:originalAfterLogout.data.user.id,
        reauthenticated_auth_user_id:reauthenticated.data.user.id}
      const oldWorkerAttendance = requireOk(await oldK02Actor.client.rpc('get_my_self_attendance', {
        p_shift_id: shift.id, p_limit: 10,
      }), 'COMBINED_OLD_K02_AUTHENTICATED_READBACK')
      assert.deepEqual(new Set(oldWorkerAttendance.map(event => event.assignment_id)), new Set([k02Assignment.id]))
      assert.equal(oldWorkerAttendance.length, 2, 'COMBINED_OLD_K02_AUTHENTICATED_EVENT_COUNT')
      replacementLifecycleEvidence.old_worker_attendance_authenticated_readback = oldWorkerAttendance
      replacementLifecycleEvidence.attendance_timing = attendanceTiming
      if (temporalClosureRequested) {
        const { executeGalleryTemporalClosure } = await import('./rc19-w4-combined-temporal-closure.mjs')
        galleryTemporal = await executeGalleryTemporalClosure({ pool, marker, shift, segment: thirdStaffingSegment,
          assignment: k03Assignment, member, administrator, outsider, resolveUser, adapter: photoAdapter,
          runtimeUrl, anonKey, awaitBoundary: awaitDatabaseBoundary,
          // Strict K02 is ten real minutes, unlike the two-minute scoped fixture.
          // Allow the boundary wait to span K02 plus 30s, without moving K03 or its end.
          initialBoundaryWaitMs: strictTemporalRequested ? 630_000 : 150_000,
          stage: value => { executionStage = value } })
      }
    } finally {
      if (oldFlags.feature === undefined) delete process.env.FEATURE_SELF_ATTENDANCE_PHOTO
      else process.env.FEATURE_SELF_ATTENDANCE_PHOTO = oldFlags.feature
      if (oldFlags.storage === undefined) delete process.env.FILE_STORAGE_ENABLED
      else process.env.FILE_STORAGE_ENABLED = oldFlags.storage
      if (oldFlags.review === undefined) delete process.env.FEATURE_SELF_ATTENDANCE_REVIEW
      else process.env.FEATURE_SELF_ATTENDANCE_REVIEW = oldFlags.review
    }
    executionStage = 'combined_saved_note_before_completion'
    let expectedNoteVersion = 1
    let noteText='Combined internal operational note '+randomUUID()
    const noteArgs={p_action:'save_draft',p_note_id:null,p_expected_version:null,p_idempotency_key:randomUUID(),
      p_shift_id:shift.id,p_business_date:shiftDate,p_category:'normal',p_note:noteText,p_actual_event_time:null,
      p_affected_role:null,p_affected_user_id:null,p_staffing_segment_id:staffingSegment.id,p_canonical_incident_id:null}
    const savedNote=requireOk(await creator.client.rpc('mutate_shift_operational_note_v1',noteArgs),'COMBINED_NOTE_SAVE')
    assert.ok(savedNote.note?.id,'COMBINED_NOTE_ID_REQUIRED')
    assert.equal(savedNote.note.shift_id,shift.id)
    assert.equal(savedNote.note.version,1)
    assert.equal(savedNote.note.workflow_state,'draft')
    const replayNote=requireOk(await creator.client.rpc('mutate_shift_operational_note_v1',noteArgs),'COMBINED_NOTE_REPLAY')
    assert.equal(replayNote.note.id,savedNote.note.id)
    assert.equal(replayNote.replayed,true)
    const noteRows=(await pool.query('select id,shift_id,staffing_segment_id,author_id,version,workflow_state,note from public.shift_operational_notes where id=$1',[savedNote.note.id])).rows
    assert.equal(noteRows.length,1)
    assert.deepEqual(noteRows[0],{id:savedNote.note.id,shift_id:shift.id,staffing_segment_id:staffingSegment.id,author_id:creator.businessUserId,version:1,workflow_state:'draft',note:noteText})
    const afterLiveShift = await shiftRepository.getById(shift.id)
    assert.ok(afterLiveShift, 'COMBINED_POST_MONITORING_SHIFT_REQUIRED')
    assert.equal(afterLiveShift.version, replacementVersion, 'COMBINED_POST_REPLACEMENT_VERSION_MISMATCH')
    executionStage = 'combined_complete_shift_after_saved_note'
    const completedShift = await shiftRepository.update(shift.id, { status: 'completed' }, false, afterLiveShift.version)
    assert.ok(completedShift, 'SHIFT_FIXTURE_COMPLETION_FAILED')

    const actualHandler = createWorkforceActualHandler({
      client: () => service,
      resolveUser,
      isEnabled: () => true,
      isPayrollEnabled: () => true,
      createScopeClient,
    })
    executionStage = 'segment_boundary_denials'
    const attemptOutsideSegment = async (startAt, endAt) => actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
      action: 'record', shift_id: shift.id, staff_id: member.businessUserId,
      operational_role: 'technical', assignment_id: assignment.id,
      event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: startAt,
      actual_end_at: endAt,
      evidence_note: 'Synthetic segment boundary denial acceptance',
    }))
    const beforeBoundary = await pool.query('select count(*)::integer as count from public.workforce_actual_segments where assignment_id=$1', [assignment.id])
    const segmentStartAt = Date.parse(staffingSegment.start_at)
    const segmentEndAt = Date.parse(staffingSegment.end_at)
    const earlyBoundary = await attemptOutsideSegment(new Date(segmentStartAt - 1000).toISOString(),
      new Date(segmentStartAt + 30 * 60_000).toISOString())
    assert.equal(earlyBoundary.status, 409, 'A2_EARLY_SEGMENT_BOUNDARY_NOT_DENIED')
    assert.equal((await earlyBoundary.json()).error.code, 'WORKFORCE_ACTUAL_CONFLICT_OR_INVALID')
    const lateBoundary = await attemptOutsideSegment(new Date(segmentEndAt - 30 * 60_000).toISOString(),
      new Date(segmentEndAt + 1000).toISOString())
    assert.equal(lateBoundary.status, 409, 'A2_LATE_SEGMENT_BOUNDARY_NOT_DENIED')
    assert.equal((await lateBoundary.json()).error.code, 'WORKFORCE_ACTUAL_CONFLICT_OR_INVALID')
    const afterBoundary = await pool.query('select count(*)::integer as count from public.workforce_actual_segments where assignment_id=$1', [assignment.id])
    assert.deepEqual(afterBoundary.rows, beforeBoundary.rows, 'A2_REJECTED_BOUNDARY_PERSISTED')
    executionStage = 'record_segment_actual'
    const recorded = await actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
      action: 'record', shift_id: shift.id, staff_id: member.businessUserId,
      operational_role: 'technical', assignment_id: assignment.id,
      event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: actualStartAt,
      actual_end_at: actualEndAt,
      evidence_note: 'Synthetic segment worked time excluding preparation',
    }))
    const created = await responseBody(recorded, 'A2_RECORD', 201)
    executionStage = 'actual_review_scope_and_version_denials'
    const readDraft = async () => (await pool.query('select to_jsonb(a) as actual from public.workforce_actual_segments a where a.id=$1', [created.segment.id])).rows
    const beforeReviewDenials = await readDraft()
    assert.equal(beforeReviewDenials.length, 1)
    assert.equal(beforeReviewDenials[0].actual.review_status, 'draft')
    const attemptReview = async (actor, version) => {
      const response = await actualHandler.POST(apiRequest('/api/workforce/actual', actor.token, {
        action: 'review', segment_id: created.segment.id, expected_version: version,
        decision: 'approved', review_note: 'Synthetic review denial acceptance',
      }))
      const body = await response.json()
      return { http_status: response.status, error_code: body?.error?.code ?? null }
    }
    const wrongBrand = await attemptReview(otherLeader, created.segment.version)
    assert.deepEqual(wrongBrand, {http_status:403,error_code:'WORKFORCE_LEADER_SCOPE_DENIED'}, 'COMBINED_WRONG_BRAND_REVIEW_NOT_DENIED')
    assert.deepEqual(await readDraft(), beforeReviewDenials, 'COMBINED_WRONG_BRAND_REVIEW_MUTATED')
    const staleVersion = await attemptReview(administrator, created.segment.version + 1)
    assert.deepEqual(staleVersion, {http_status:409,error_code:'WORKFORCE_ACTUAL_STALE_OR_LOCKED'}, 'COMBINED_STALE_REVIEW_NOT_DENIED')
    assert.deepEqual(await readDraft(), beforeReviewDenials, 'COMBINED_STALE_REVIEW_MUTATED')
    const selfReview = await attemptReview(creator, created.segment.version)
    assert.deepEqual(selfReview, {http_status:403,error_code:'WORKFORCE_SELF_REVIEW_BLOCKED'}, 'COMBINED_SELF_REVIEW_NOT_DENIED')
    const afterReviewDenials = await readDraft()
    assert.deepEqual(afterReviewDenials, beforeReviewDenials, 'COMBINED_SELF_REVIEW_MUTATED')
    const scopeEvidence = {
      target_agency_id: agencyId, other_agency_id: otherAgencyId, other_brand_id: otherBrandId,
      other_leader_brand_ids: otherScopes, membership_readback: agencyReadback,
      cross_agency_assignment: {sqlstate: deniedAgency.error.code,
        before: beforeAgencyDenial[0], after: afterAgencyDenial[0]},
      wrong_brand_review: wrongBrand, stale_version_review: staleVersion, self_review: selfReview,
      draft_before_sha256: createHash('sha256').update(JSON.stringify(beforeReviewDenials)).digest('hex'),
      draft_after_sha256: createHash('sha256').update(JSON.stringify(afterReviewDenials)).digest('hex'),
    }
    executionStage = 'admin_approve_segment_actual'
    const reviewed = await actualHandler.POST(apiRequest('/api/workforce/actual', administrator.token, {
      action: 'review', segment_id: created.segment.id,
      expected_version: created.segment.version, decision: 'approved',
      review_note: 'Approve actual segment work without early preparation',
    }))
    const approved = await responseBody(reviewed, 'A2_ADMIN_REVIEW')
    assert.equal(approved.segment.review_status, 'approved')
    assert.equal(approved.segment.payroll_decision.state, 'payroll_hold','COMBINED_MISSING_REPORT_MUST_HOLD_PAYROLL')
    assert.ok(approved.segment.payroll_decision.missing_evidence.includes('final_report'),'COMBINED_FINAL_REPORT_HOLD_REQUIRED')
    assert.ok(approved.segment.payroll_decision.missing_evidence.includes('visibility_kv'),'COMBINED_KV_HOLD_REQUIRED')
    executionStage = 'read_approved_segment_actual'
    const actual = await pool.query(`
      select a.id, a.shift_id, a.staff_id, a.assignment_id, a.review_status,
        extract(epoch from (date_trunc('second',a.actual_end_at)-date_trunc('second',a.actual_start_at)))::integer as worked_seconds,
        r.staffing_segment_id, s.segment_index,
        (select count(*)::integer from public.workforce_payroll_lines l where l.segment_id = a.id) as line_count
      from public.workforce_actual_segments a
      join public.shift_registrations r on r.id = a.assignment_id
      join public.shift_staffing_segments s on s.id = r.staffing_segment_id
      where a.id = $1
    `, [created.segment.id])
    assert.equal(actual.rows.length, 1, 'A2_READBACK_CARDINALITY')
    const row = actual.rows[0]
    assert.equal(row.shift_id, shift.id)
    assert.equal(row.staff_id, member.businessUserId)
    assert.equal(row.assignment_id, assignment.id)
    assert.equal(row.staffing_segment_id, staffingSegment.id)
    assert.equal(row.segment_index, 1)
    assert.equal(row.worked_seconds, actualWorkedSeconds, 'COMBINED_ACTUAL_WORK_SECONDS_MISMATCH')
    assert.equal(row.review_status, 'approved')
    assert.equal(row.line_count, 0, 'A2_APPROVAL_DOES_NOT_CREATE_PAYROLL')

    const recordAdditionalActual = async (actor, staffId, assignmentId, startAt, endAt, label) => {
      const response = await actualHandler.POST(apiRequest('/api/workforce/actual', actor.token, {
        action: 'record', shift_id: shift.id, staff_id: staffId, operational_role: 'technical',
        assignment_id: assignmentId, event_kind: 'worked', coverage_kind: 'planned',
        actual_start_at: startAt, actual_end_at: endAt,
        evidence_note: `Synthetic combined replacement lifecycle ${label}`,
      }))
      const draft = await responseBody(response, `COMBINED_${label}_ACTUAL_RECORD`, 201)
      const reviewResponse = await actualHandler.POST(apiRequest('/api/workforce/actual', administrator.token, {
        action: 'review', segment_id: draft.segment.id, expected_version: draft.segment.version,
        decision: 'approved', review_note: `Approve linked replacement actual ${label}`,
      }))
      const review = await responseBody(reviewResponse, `COMBINED_${label}_ACTUAL_REVIEW`)
      assert.equal(review.segment.review_status, 'approved')
      return draft.segment.id
    }
    const oldK02ActualId = await recordAdditionalActual(creator, oldK02Actor.businessUserId,
      k02Assignment.id, staffingSegments[1].start_at, replacementRow.effective_at,
      'REMOVED_ASSIGNMENT_HISTORICAL')
    if (!observedK02ActualEndAt) await awaitDatabaseBoundary(Date.parse(replacementRow.effective_at) + 1000, Date.parse(secondStaffingSegment.end_at), 10_000)
    const newK02ActualEndAt = observedK02ActualEndAt ?? utcIso((await pool.query('select clock_timestamp() as effective_at')).rows[0].effective_at)
    assert.ok(Date.parse(newK02ActualEndAt) > Date.parse(replacementRow.effective_at),
      'COMBINED_REPLACEMENT_ACTUAL_WINDOW_EMPTY')
    const newK02ActualId = await recordAdditionalActual(creator, newK02Actor.businessUserId,
      replacement.registration.id, replacementRow.effective_at, newK02ActualEndAt,
      'REPLACEMENT_ASSIGNMENT')
    if (temporalClosureRequested) {
      executionStage = 'same_worker_multiple_segment_actual_intervals'
      // Correct a disputed draft through existing authorized review/resubmission.
      // Never reopen or rewrite an approved actual or a locked historical line.
      const disputed=await responseBody(await actualHandler.POST(apiRequest('/api/workforce/actual',creator.token,{
        action:'record',shift_id:shift.id,staff_id:member.businessUserId,operational_role:'technical',assignment_id:k03Assignment.id,
        event_kind:'worked',coverage_kind:'planned',actual_start_at:galleryTemporal.interval.start_at,
        actual_end_at:new Date(Date.parse(galleryTemporal.interval.split_at)+5000).toISOString(),
        evidence_note:'Disputed synthetic K03 duration: independent Admin must retain and reject the original submission before correction',
      })),'COMBINED_DISPUTED_ACTUAL',201)
      const readDisputed=async()=>(await pool.query(`select to_jsonb(a) as actual,
        (select count(*)::integer from public.workforce_payroll_lines l where l.segment_id=a.id) as payroll_count
        from public.workforce_actual_segments a where a.id=$1`,[disputed.segment.id])).rows
      const unreviewed=await readDisputed()
      const rejectionBody={action:'review',segment_id:disputed.segment.id,expected_version:disputed.segment.version,
        decision:'rejected',review_note:'Admin rejects disputed 35 seconds; corrected submission retains the original ID and approves exactly 30 seconds'}
      const unauthorizedCorrection=await actualHandler.POST(apiRequest('/api/workforce/actual',member.token,rejectionBody))
      assert.equal(unauthorizedCorrection.status,403,'COMBINED_MEMBER_ACTUAL_CORRECTION_DENIED')
      assert.deepEqual(await readDisputed(),unreviewed)
      await responseBody(await actualHandler.POST(apiRequest('/api/workforce/actual',administrator.token,rejectionBody)),'COMBINED_ADMIN_REJECT_DISPUTED')
      const rejected=await readDisputed()
      assert.equal(rejected[0].actual.review_status,'rejected')
      assert.equal(rejected[0].actual.reviewed_by,administrator.businessUserId)
      assert.equal(rejected[0].actual.review_note,rejectionBody.review_note)
      assert.ok(rejected[0].actual.reviewed_at)
      assert.equal(rejected[0].actual.version,disputed.segment.version+1)
      assert.equal(rejected[0].actual.actual_start_at,unreviewed[0].actual.actual_start_at)
      assert.equal(rejected[0].actual.actual_end_at,unreviewed[0].actual.actual_end_at)
      assert.equal(rejected[0].payroll_count,0)
      const firstK03Actual = await recordAdditionalActual(creator, member.businessUserId, k03Assignment.id,
        galleryTemporal.interval.start_at, galleryTemporal.interval.split_at, 'K03_CORRECTED_FROM_'+disputed.segment.id)
      const secondK03Actual = await recordAdditionalActual(creator, member.businessUserId, k03Assignment.id,
        galleryTemporal.interval.split_at, galleryTemporal.interval.end_at, 'K03_SECOND_INTERVAL')
      const forbiddenReopen=await actualHandler.POST(apiRequest('/api/workforce/actual',administrator.token,{
        ...rejectionBody,expected_version:rejected[0].actual.version,decision:'approved',review_note:'Rejected original cannot be silently reopened after reviewed correction'}))
      assert.equal(forbiddenReopen.status,409,'COMBINED_REJECTED_ACTUAL_IMMUTABLE')
      assert.deepEqual(await readDisputed(),rejected)
      const originalWorkedSeconds=(Date.parse(rejected[0].actual.actual_end_at)-Date.parse(rejected[0].actual.actual_start_at))/1000
      assert.equal(originalWorkedSeconds,35,'COMBINED_DISPUTED_ACTUAL_EXACT_SECONDS')
      actualCorrectionEvidence={workflow:'reject_draft_then_new_reviewed_submission',original_actual_id:disputed.segment.id,
        corrected_actual_id:firstK03Actual,original_worked_seconds:originalWorkedSeconds,expected_original_worked_seconds:35,expected_corrected_worked_seconds:30,
        unauthorized_http:unauthorizedCorrection.status,reopen_http:forbiddenReopen.status,before:unreviewed,rejected,
        original_sha256:createHash('sha256').update(JSON.stringify(rejected)).digest('hex')}
      const readAllActual = async () => (await pool.query("select to_jsonb(a) as actual from public.workforce_actual_segments a where a.shift_id=$1 order by a.id", [shift.id])).rows
      const before = await readAllActual()
      assert.equal(before.filter(row=>row.actual.review_status==='approved').length,expectedActualCount)
      assert.equal(before.length,expectedActualCount+1,'COMBINED_FULL_ACTUAL_HISTORY_CARDINALITY')
      const overlaps = []
      for (const [startAt,endAt] of [[galleryTemporal.interval.start_at,galleryTemporal.interval.split_at],
        [new Date(Date.parse(galleryTemporal.interval.start_at)+1000).toISOString(),new Date(Date.parse(galleryTemporal.interval.split_at)-1000).toISOString()]]) {
        const denied = await actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
          action:'record',shift_id:shift.id,staff_id:member.businessUserId,operational_role:'technical',
          assignment_id:k03Assignment.id,event_kind:'worked',coverage_kind:'planned',actual_start_at:startAt,actual_end_at:endAt,
          evidence_note:'Duplicate or overlapping actual must not produce duplicate payable time' }))
        assert.equal(denied.status,409,'COMBINED_SAME_PERSON_OVERLAP_NOT_DENIED')
        const body = await denied.json()
        assert.equal(body.error.code,'WORKFORCE_APPROVED_STAFF_OVERLAP')
        assert.deepEqual(await readAllActual(),before,'COMBINED_REJECTED_OVERLAP_CHANGED_ACTUAL')
        overlaps.push({http_status:denied.status,error_code:body.error.code})
      }
      const own = before.map(row=>row.actual).filter(a=>a.staff_id===member.businessUserId&&a.review_status==='approved')
      assert.equal(own.length,3)
      assert.deepEqual(own.map(a=>combinedEndpointSeconds(a.actual_start_at,a.actual_end_at)).sort((a,b)=>a-b),
        [30,30,actualWorkedSeconds])
      assert.deepEqual(own.map(a=>a.id).sort(),[created.segment.id,firstK03Actual,secondK03Actual].sort(),
        'COMBINED_OWN_ACTUAL_IDENTITY_MISMATCH')
      temporalActualEvidence = { schema:'rc19-w4-multiple-interval-actual/v1',status:'PASS',staff_id:member.businessUserId,
        k01_assignment_id:assignment.id,k03_assignment_id:k03Assignment.id,
        actual_ids:[created.segment.id,firstK03Actual,secondK03Actual],expected_worked_seconds:actualWorkedSeconds+60,
        expected_net_vnd:(actualWorkedSeconds+60)*100,overlap_denials:overlaps,postgres_readback:own,
        before_sha256:createHash('sha256').update(JSON.stringify(before)).digest('hex'),
        after_sha256:createHash('sha256').update(JSON.stringify(await readAllActual())).digest('hex') }
    }
    const linkedActualReadback = await pool.query(`select a.id,a.shift_id,a.staff_id,a.assignment_id,
      a.actual_start_at,a.actual_end_at,a.review_status,
      extract(epoch from (date_trunc('second',a.actual_end_at)-date_trunc('second',a.actual_start_at)))::integer as worked_seconds,
      extract(epoch from (a.actual_end_at-a.actual_start_at))::text as raw_elapsed_seconds,
      r.status as registration_status,r.user_id as registration_user_id,
      r.staffing_segment_id,s.segment_index
      from public.workforce_actual_segments a
      join public.shift_registrations r on r.id=a.assignment_id
      join public.shift_staffing_segments s on s.id=r.staffing_segment_id
      where a.shift_id=$1 and a.review_status='approved' order by s.segment_index,a.actual_start_at,a.id`, [shift.id])
    assert.equal(linkedActualReadback.rows.length, expectedActualCount, 'COMBINED_REPLACEMENT_LINKED_ACTUAL_COUNT')
    const oldHistoricalActual = linkedActualReadback.rows.find(actual => actual.id === oldK02ActualId)
    const newReplacementActual = linkedActualReadback.rows.find(actual => actual.id === newK02ActualId)
    assert.ok(oldHistoricalActual, 'COMBINED_HISTORICAL_ACTUAL_NOT_READ_BACK')
    assert.equal(oldHistoricalActual.assignment_id, k02Assignment.id)
    assert.equal(oldHistoricalActual.registration_status, 'removed')
    assert.equal(oldHistoricalActual.registration_user_id, oldK02Actor.businessUserId)
    assert.equal(oldHistoricalActual.segment_index, 2)
    assert.equal(utcIso(oldHistoricalActual.actual_end_at), utcIso(replacementRow.effective_at))
    assert.ok(oldHistoricalActual.worked_seconds > 0, 'COMBINED_HISTORICAL_ACTUAL_SECONDS_EMPTY')
    assert.ok(oldK02AttendancePg.rows.every(event => Date.parse(oldHistoricalActual.actual_start_at) <= Date.parse(event.recorded_at)
      && Date.parse(oldHistoricalActual.actual_end_at) >= Date.parse(event.recorded_at)),
    'COMBINED_OLD_ATTENDANCE_OUTSIDE_HISTORICAL_ACTUAL')
    assert.ok(newReplacementActual, 'COMBINED_REPLACEMENT_ACTUAL_NOT_READ_BACK')
    assert.equal(newReplacementActual.assignment_id, replacement.registration.id)
    assert.equal(newReplacementActual.registration_status, 'manually_assigned')
    assert.equal(newReplacementActual.registration_user_id, newK02Actor.businessUserId)
    assert.equal(newReplacementActual.segment_index, 2)
    assert.ok(newReplacementActual.worked_seconds > 0, 'COMBINED_REPLACEMENT_ACTUAL_SECONDS_EMPTY')
    assert.ok(newK02AttendancePg.rows.every(event => Date.parse(newReplacementActual.actual_start_at) <= Date.parse(event.recorded_at)
      && Date.parse(newReplacementActual.actual_end_at) >= Date.parse(event.recorded_at)),
    'COMBINED_REPLACEMENT_ATTENDANCE_OUTSIDE_ACTUAL')
    assert.ok(linkedActualReadback.rows.every(actual => actual.review_status === 'approved'))
    // RC19 C5.15 contract: independently truncate each endpoint, not the elapsed interval.
    // Keep the original microsecond timestamps and raw elapsed value for diagnosis.
    const endpointReadback=linkedActualReadback.rows.map(actual=>{
      const expectedSeconds=combinedEndpointSeconds(actual.actual_start_at,actual.actual_end_at)
      assert.equal(actual.worked_seconds,expectedSeconds,'COMBINED_ENDPOINT_SECOND_CONTRACT_MISMATCH')
      return {actual_id:actual.id,assignment_id:actual.assignment_id,raw_elapsed_seconds:actual.raw_elapsed_seconds,
        start_at:actual.actual_start_at,end_at:actual.actual_end_at,expected_seconds:expectedSeconds}
    })
    const combinedWorkedSeconds = linkedActualReadback.rows.reduce((sum, actual) => sum + actual.worked_seconds, 0)

    const actualIds=linkedActualReadback.rows.map(row=>row.id)
    const beforeReportDecisions=(await pool.query('select segment_id,state,missing_evidence,version from public.workforce_payroll_segment_decisions where segment_id=any($1::text[]) order by segment_id',[actualIds])).rows
    assert.equal(beforeReportDecisions.length,expectedActualCount,'COMBINED_HOLD_DECISION_CARDINALITY')
    assert.ok(beforeReportDecisions.every(row=>row.state==='payroll_hold'&&row.missing_evidence.includes('final_report')&&row.missing_evidence.includes('visibility_kv')),'COMBINED_MANDATORY_REPORT_EVIDENCE_HOLD')

    const report = requireOk(await creator.client.rpc('create_report', { p_data: {
      shift_id: shift.id, dashboard_platform: 'other', revenue: 0, orders: 0,
      normalized_metrics: { synthetic_temporal_payroll_fixture: true,
        combined_actual_worked_seconds: combinedWorkedSeconds },
    } }), 'SYNTHETIC_REPORT_CREATE')
    const checksum = createHash('sha256').update(`synthetic temporal payroll KV ${marker}`).digest('hex')
    requireOk(await creator.client.rpc('upsert_live_report_image_with_storage_metadata', { p_data: {
      report_id: report.id, category: 'key_visual',
      file_url: 'https://temporal-payroll.example.test/synthetic-kv.jpg',
      file_name: 'synthetic-kv.jpg', mime_type: 'image/jpeg', size_bytes: 1, is_cover: true,
      provider: 'google_drive', external_file_id: `synthetic-tpay-kv-${marker}`,
      external_parent_id: `synthetic-tpay-parent-${marker}`, checksum_sha256: checksum,
    } }), 'SYNTHETIC_VISIBILITY_KV_FIXTURE_CREATE')
    const reportVersion = requireOk(await service.from('reports').select('version_number')
      .eq('id', report.id).single(), 'SYNTHETIC_REPORT_VERSION_READBACK')
    requireOk(await creator.client.rpc('update_report', {
      p_report_id: report.id,
      p_patch: { status: 'confirmed', metrics_confirmed: true,
        confirmed_at: new Date().toISOString(), confirmed_by: creator.businessUserId },
      p_expected_version: Number(reportVersion.version_number),
      p_reason: 'Synthetic combined replacement actual report fixture', p_event: 'confirm',
    }), 'SYNTHETIC_REPORT_CONFIRM')
    if (temporalClosureRequested) {
      executionStage = 'admin_report_reopen_correction_and_hold_resolution'
      const firstVersion = (await pool.query('select version_number from public.reports where id=$1',[report.id])).rows[0].version_number
      const readFrozen = async () => (await pool.query(`select to_jsonb(v) as revision,
        (select to_jsonb(x) from private.rc19_report_revision_sources x where x.report_id=v.report_id and x.revision_version=v.version) as sources
        from public.report_revisions v where v.report_id=$1 and v.version=$2::integer`,[report.id,String(firstVersion)])).rows
      const frozen = await readFrozen()
      assert.equal(frozen.length,1)
      assert.equal(frozen[0].revision.status,'confirmed')
      const editArgs = {...noteArgs,p_note_id:savedNote.note.id,p_expected_version:1,
        p_note:noteText+'; Admin factual correction after first report snapshot',p_idempotency_key:randomUUID()}
      const editedNote = requireOk(await creator.client.rpc('mutate_shift_operational_note_v1',editArgs),'COMBINED_NOTE_CORRECTION')
      assert.equal(editedNote.note.version,2)
      const editedReplay = requireOk(await creator.client.rpc('mutate_shift_operational_note_v1',editArgs),'COMBINED_NOTE_CORRECTION_REPLAY')
      assert.equal(editedReplay.replayed,true)
      assert.equal(editedReplay.note.version,2)
      assert.deepEqual(await readFrozen(),frozen,'COMBINED_NOTE_CORRECTION_REWROTE_REPORT')
      const staleEdit = await creator.client.rpc('mutate_shift_operational_note_v1',{...editArgs,p_note:'Stale correction must never overwrite a newer draft',p_idempotency_key:randomUUID()})
      assert.equal(staleEdit.error?.code,'40001','COMBINED_NOTE_CORRECTION_CAS_REQUIRED')
      const reopened = requireOk(await administrator.client.rpc('update_report',{
        p_report_id:report.id,p_patch:{status:'reopened',metrics_confirmed:false},p_expected_version:firstVersion,
        p_reason:'Admin reopens report for corrected operational evidence before explicit payroll release',p_event:'reopen'
      }),'COMBINED_REPORT_REOPEN')
      assert.equal(reopened.status,'reopened')
      assert.equal(reopened.metrics_confirmed,false)
      const holds = (await pool.query('select segment_id,state,missing_evidence from public.workforce_payroll_segment_decisions where segment_id=any($1::text[]) order by segment_id',[actualIds])).rows
      assert.equal(holds.length,expectedActualCount)
      assert.ok(holds.every(d=>d.state==='payroll_hold'))
      requireOk(await administrator.client.rpc('update_report',{
        p_report_id:report.id,p_patch:{status:'confirmed',metrics_confirmed:true,confirmed_at:new Date().toISOString(),confirmed_by:administrator.businessUserId},
        p_expected_version:reopened.version_number,p_reason:'Admin confirms corrected evidence; actuals still require explicit payroll release',p_event:'confirm'
      }),'COMBINED_REPORT_RECONFIRM')
      assert.deepEqual(await readFrozen(),frozen,'COMBINED_REOPEN_REWROTE_HISTORICAL_REPORT')
      noteText=editArgs.p_note
      expectedNoteVersion=2
      reportReopenEvidence={status:'PASS',first_revision:firstVersion,report_id:report.id,edited_note_id:editedNote.note.id,
        edited_note_version:2,note_replay:true,stale_note_sqlstate:staleEdit.error.code,
        reopened_version:reopened.version_number,payroll_holds_before_explicit_release:holds,
        frozen_before:frozen,frozen_after:await readFrozen(),
        frozen_sha256_before:createHash('sha256').update(JSON.stringify(frozen)).digest('hex'),
        frozen_sha256_after:createHash('sha256').update(JSON.stringify(await readFrozen())).digest('hex')}
    }
    executionStage = 'reporting_readback'
    const authenticatedReport = requireOk(await creator.client.from('reports')
      .select('id,shift_id,status,metrics_confirmed,version_number').eq('id', report.id).single(),
    'COMBINED_REPORT_AUTHENTICATED_READBACK')
    assert.equal(authenticatedReport.shift_id, shift.id)
    assert.equal(authenticatedReport.status, 'confirmed')
    assert.equal(authenticatedReport.metrics_confirmed, true)
    const reportReadback = await pool.query(`select r.id, r.shift_id, r.status, r.metrics_confirmed, r.version_number,
      r.normalized_metrics,
      (select count(*)::integer from public.report_revisions v where v.report_id=r.id and v.version=r.version_number and v.status='confirmed') as confirmed_revision_count
      from public.reports r where r.id=$1`, [report.id])
    assert.equal(reportReadback.rows.length, 1, 'COMBINED_REPORT_CARDINALITY')
    assert.equal(reportReadback.rows[0].shift_id, shift.id, 'COMBINED_REPORT_SHIFT_MISMATCH')
    assert.equal(reportReadback.rows[0].status, 'confirmed')
    assert.equal(reportReadback.rows[0].metrics_confirmed, true)
    assert.equal(reportReadback.rows[0].version_number, authenticatedReport.version_number)
    assert.equal(reportReadback.rows[0].normalized_metrics.combined_actual_worked_seconds, combinedWorkedSeconds,
      'COMBINED_REPORT_ACTUAL_LINK_MISMATCH')
    assert.equal(reportReadback.rows[0].confirmed_revision_count, 1, 'COMBINED_REPORT_REVISION_MISMATCH')

    executionStage='combined_report_note_incident_snapshot'
    const snapshotArgs={p_report_id:report.id,p_revision_version:authenticatedReport.version_number}
    const internal=requireOk(await creator.client.rpc('get_report_revision_sources_v1',{...snapshotArgs,p_audience:'internal'}),'COMBINED_REPORT_INTERNAL_SNAPSHOT')
    const external=requireOk(await creator.client.rpc('get_report_revision_sources_v1',{...snapshotArgs,p_audience:'external'}),'COMBINED_REPORT_EXTERNAL_SNAPSHOT')
    const persisted=(await pool.query('select source_snapshot,external_projection from private.rc19_report_revision_sources where report_id=$1 and revision_version=$2::integer',[report.id,String(authenticatedReport.version_number)])).rows
    assert.equal(persisted.length,1)
    assert.deepEqual(internal.sourceSnapshot,persisted[0].source_snapshot)
    assert.deepEqual(external.externalProjection,persisted[0].external_projection)
    const capturedNotes=internal.sourceSnapshot.notes.filter(n=>n.noteId===savedNote.note.id)
    const capturedIncidents=internal.sourceSnapshot.incidents.filter(i=>i.incidentId===replacementRow.incident_id)
    assert.equal(capturedNotes.length,1)
    assert.equal(capturedNotes[0].note,noteText)
    assert.equal(capturedNotes[0].version,expectedNoteVersion)
    assert.equal(capturedNotes[0].workflowState,'draft')
    assert.equal(capturedIncidents.length,1)
    assert.equal(capturedIncidents[0].originalStaffId,oldK02Actor.businessUserId)
    assert.equal(capturedIncidents[0].replacementStaffId,newK02Actor.businessUserId)
    assert.equal(capturedIncidents[0].type,'planned_reassignment')
    assert.equal(internal.sourceSnapshot.noteRefs.filter(n=>n.noteId===savedNote.note.id&&n.version===expectedNoteVersion).length,1)
    assert.equal(internal.sourceSnapshot.incidentRefs.filter(i=>i.incidentId===replacementRow.incident_id).length,1)
    const externalSerialized=JSON.stringify(external)
    for(const privateValue of [noteText,savedNote.note.id,replacementRow.incident_id,segmentMember.businessUserId,replacementMember.businessUserId])
      assert.ok(!externalSerialized.includes(privateValue),'COMBINED_EXTERNAL_PRIVATE_VALUE_LEAK')
    assert.ok(!Object.hasOwn(external,'sourceSnapshot'))
    const historyArgs={p_limit:100,p_before_date:null,p_before_id:null}
    const originalHistory=requireOk(await oldK02Actor.client.rpc('rc19_staff_incident_history_v1',{...historyArgs,p_staff_id:oldK02Actor.businessUserId}),'COMBINED_ORIGINAL_HISTORY')
    const replacementHistory=requireOk(await newK02Actor.client.rpc('rc19_staff_incident_history_v1',{...historyArgs,p_staff_id:newK02Actor.businessUserId}),'COMBINED_REPLACEMENT_HISTORY')
    assert.equal(originalHistory.items.filter(i=>i.id===replacementRow.incident_id&&i.original_staff_id===oldK02Actor.businessUserId).length,1)
    assert.equal(replacementHistory.items.filter(i=>i.id===replacementRow.incident_id).length,0)
    const deniedHistory=await newK02Actor.client.rpc('rc19_staff_incident_history_v1',{...historyArgs,p_staff_id:oldK02Actor.businessUserId})
    assert.equal(deniedHistory.error?.code,'42501','COMBINED_CROSS_STAFF_HISTORY_DENIAL')
    const noteReportEvidence={note_id:savedNote.note.id,note_version:expectedNoteVersion,note_replay_same:true,incident_id:replacementRow.incident_id,
      report_id:report.id,revision_version:authenticatedReport.version_number,source_snapshot_exact:true,external_projection_exact:true,
      external_private_values_absent:true,original_history_count:1,replacement_inherited_count:0,cross_staff_denial_sqlstate:deniedHistory.error.code}

    executionStage='admin_confirm_after_report_evidence'
    const confirmations=[]
    if (temporalClosureRequested) {
      const before = (await pool.query('select to_jsonb(d) as decision from public.workforce_payroll_segment_decisions d where d.segment_id=any($1::text[]) order by d.segment_id',[actualIds])).rows
      const denied = await actualHandler.POST(apiRequest('/api/workforce/actual',leader.token,{
        action:'confirm_payroll',segment_id:actualIds[0],expected_version:before.find(x=>x.decision.segment_id===actualIds[0]).decision.version,
        idempotency_key:randomUUID(),reason:'Leader cannot finally release corrected report payroll holds'}))
      assert.equal(denied.status,403,'COMBINED_LEADER_FINAL_RELEASE_DENIED')
      assert.deepEqual((await pool.query('select to_jsonb(d) as decision from public.workforce_payroll_segment_decisions d where d.segment_id=any($1::text[]) order by d.segment_id',[actualIds])).rows,before)
      reportReopenEvidence.leader_final_release_http=denied.status
    }
    for(const id of actualIds){
      const decision=(await pool.query('select version from public.workforce_payroll_segment_decisions where segment_id=$1',[id])).rows[0]
      const confirmation=await responseBody(await actualHandler.POST(apiRequest('/api/workforce/actual',administrator.token,{
        action:'confirm_payroll',segment_id:id,expected_version:decision.version,idempotency_key:randomUUID(),reason:'Admin confirms after linked Final Report and KV evidence'})),'COMBINED_CONFIRM_AFTER_REPORT')
      assert.equal(confirmation.decision.state,'admin_confirmed','COMBINED_REPORT_EVIDENCE_CONFIRMATION_REQUIRED')
      assert.deepEqual(confirmation.decision.missing_evidence,[],'COMBINED_REPORT_EVIDENCE_STILL_MISSING')
      confirmations.push({segment_id:id,state:confirmation.decision.state,version:confirmation.decision.version})
    }
    const afterReportDecisions=(await pool.query('select segment_id,state,missing_evidence,version from public.workforce_payroll_segment_decisions where segment_id=any($1::text[]) order by segment_id',[actualIds])).rows
    assert.equal(afterReportDecisions.length,expectedActualCount);assert.ok(afterReportDecisions.every(row=>row.state==='admin_confirmed'&&row.missing_evidence.length===0),'COMBINED_CONFIRMED_DECISION_READBACK')
    const evidenceGate={before_report:beforeReportDecisions,report_id:report.id,confirmations,after_report:afterReportDecisions}

    executionStage = 'payroll_calculation_and_lock'
    const payroll = createWorkforcePayrollHandler({ createClient: () => service,
      createSessionClient: async () => administrator.client, resolveUser, isEnabled: () => true })
    const postPayroll = (actor, body) => payroll.POST(apiRequest('/api/workforce/payroll', actor.token, body))
    let earlyPeriod = null, missingRateEvidence = null
    if (temporalClosureRequested) {
      executionStage='missing_rate_requires_review_without_zero_salary'
      earlyPeriod = await responseBody(await postPayroll(administrator,{action:'create_period',period_start:shiftDate,period_end:shiftDate}),'COMBINED_EARLY_PERIOD',201)
      const missing = await responseBody(await postPayroll(administrator,{action:'auto_calculate_draft',period_id:earlyPeriod.period.id}),'COMBINED_MISSING_RATE')
      assert.equal(missing.prepared_count,0)
      assert.equal(missing.reconciliation.unreconciled_count,expectedActualCount)
      assert.equal(missing.reconciliation.is_fully_reconciled,false)
      assert.deepEqual(missing.skipped.map(x=>x.reason),Array(expectedActualCount).fill('WORKFORCE_RATE_NOT_APPROVED'))
      const empty = (await pool.query('select count(*)::integer as count from public.workforce_payroll_lines where period_id=$1',[earlyPeriod.period.id])).rows
      assert.equal(empty[0].count,0,'COMBINED_MISSING_RATE_CREATED_ZERO_SALARY')
      missingRateEvidence={status:'PASS',expected_unreconciled:expectedActualCount,actual:missing,postgres_readback:empty}
      executionStage='payroll_calculation_and_lock'
    }
    const rate = await responseBody(await postPayroll(administrator, {
      action: 'register_rate', staff_id: member.businessUserId, operational_role: 'technical',
      effective_from: shiftDate, effective_through: null, vnd_per_hour: 360000,
      overtime_multiplier_basis_points: 10000, approval_note: 'Synthetic combined lifecycle rate',
    }), 'COMBINED_REGISTER_RATE', 201)
    for (const actor of [segmentMember, replacementMember]) {
      await responseBody(await postPayroll(administrator, {
        action: 'register_rate', staff_id: actor.businessUserId, operational_role: 'technical',
        effective_from: shiftDate, effective_through: null, vnd_per_hour: 360000,
        overtime_multiplier_basis_points: 10000, approval_note: 'Synthetic replacement lifecycle rate',
      }), `COMBINED_REGISTER_RATE_${actor.businessUserId}`, 201)
    }
    const period = earlyPeriod ?? await responseBody(await postPayroll(administrator, {
      action: 'create_period', period_start: shiftDate, period_end: shiftDate,
    }), 'COMBINED_CREATE_PERIOD', 201)
    const periodId = period.period.id
    await responseBody(await postPayroll(administrator, { action: 'auto_calculate_draft', period_id: periodId }), 'COMBINED_CALCULATE', 201)
    const readLines = async () => (await pool.query(`select l.id,l.period_id,l.segment_id,a.assignment_id,l.staff_id,
      l.rate_card_id,l.actual_seconds,l.payable_seconds,l.gross_vnd,l.adjustment_vnd,l.net_vnd,l.version,s.segment_index
      from public.workforce_payroll_lines l join public.workforce_actual_segments a on a.id=l.segment_id
      join public.shift_registrations r on r.id=a.assignment_id
      join public.shift_staffing_segments s on s.shift_id=a.shift_id and s.id=r.staffing_segment_id
      where l.period_id=$1 and a.shift_id=$2 and l.voided_at is null order by s.segment_index,l.staff_id,l.id`,
    [periodId, shift.id])).rows
    const lines = await readLines()
    assert.equal(lines.length, linkedActualReadback.rows.length, 'COMBINED_PAYROLL_LINKED_LINE_COUNT')
    const payrollSeconds = lines.reduce((sum, line) => sum + line.actual_seconds, 0)
    assert.equal(payrollSeconds, combinedWorkedSeconds, 'COMBINED_PAYROLL_ACTUAL_SECONDS_TOTAL_MISMATCH')
    for (const actualRow of linkedActualReadback.rows) {
      const line = lines.find(candidate => candidate.segment_id === actualRow.id)
      assert.ok(line, 'COMBINED_ACTUAL_WITHOUT_PAYROLL_LINE')
      assert.equal(line.assignment_id, actualRow.assignment_id)
      assert.equal(line.staff_id, actualRow.staff_id)
      assert.equal(line.segment_index, actualRow.segment_index)
      assert.equal(line.actual_seconds, actualRow.worked_seconds)
      assert.equal(line.payable_seconds, actualRow.worked_seconds)
      assert.equal(Number(line.gross_vnd), actualRow.worked_seconds*100, 'COMBINED_PAYROLL_EXACT_GROSS_MISMATCH')
      assert.equal(Number(line.adjustment_vnd), 0)
      assert.equal(Number(line.net_vnd), Number(line.gross_vnd))
    }
    const k01Line = lines.find(line => line.segment_id === created.segment.id)
    assert.ok(k01Line, 'COMBINED_K01_PAYROLL_LINE_MISSING')
    assert.equal(k01Line.rate_card_id, rate.rate.id)
    assert.equal(k01Line.payable_seconds, actualWorkedSeconds)
    assert.equal(Number(k01Line.gross_vnd), actualWorkedSeconds * 100)
    const retry = await responseBody(await postPayroll(administrator, { action: 'auto_calculate_draft', period_id: periodId }), 'COMBINED_RETRY', 200)
    assert.equal(retry.prepared_count, 0)
    assert.equal(retry.recalculated_count, 0)
    assert.deepEqual(await readLines(), lines, 'COMBINED_PAYROLL_RETRY_CHANGED_LINE')
    for (const [actor, from, to] of [[creator, 'draft', 'reviewed'], [administrator, 'reviewed', 'confirmed'],
      [creator, 'confirmed', 'payroll_ready'], [administrator, 'payroll_ready', 'locked']]) {
      await responseBody(await postPayroll(actor, { action: 'transition', period_id: periodId,
        expected_status: from, target_status: to, reason: `Synthetic combined ${from} to ${to}` }), `COMBINED_TRANSITION_${to}`)
    }
    const lockedPeriod = await pool.query('select id,status,locked_at from public.workforce_payroll_periods where id=$1', [periodId])
    assert.equal(lockedPeriod.rows[0]?.status, 'locked')
    assert.ok(lockedPeriod.rows[0]?.locked_at)
    const lockedRecalc = await postPayroll(administrator, { action: 'auto_calculate_draft', period_id: periodId })
    assert.equal(lockedRecalc.status, 409, 'COMBINED_LOCKED_RECALC_NOT_DENIED')
    assert.deepEqual(await readLines(), lines, 'COMBINED_LOCKED_PAYROLL_CHANGED')
    let browserPayroll=null
    if(process.env.RC19_W4_COMBINED_PAYSLIP_BROWSER==='true'){
      executionStage='browser_payroll_payslip_csv'
      const {executeCombinedPayrollBrowser}=await import('./rc19-w4-combined-payroll-browser.mjs')
      browserPayroll=await executeCombinedPayrollBrowser({appOrigin:required('RC19_W4_NEXT_BASE_URL'),
        applicationSha:actualApplicationSha,marker,pool,admin:administrator,member,outsider,leader,
        periodId,shiftId:shift.id,shiftDate,shiftTitle:shift.title,expectedLineCount:expectedActualCount,
        expectedOwnSeconds:temporalClosureRequested?actualWorkedSeconds+60:actualWorkedSeconds,
        expectedOwnLines:temporalClosureRequested?3:1,stage:value=>{executionStage=value}})
      assert.deepEqual(await readLines(),lines,'COMBINED_BROWSER_EXPORT_CHANGED_LOCKED_LINES')
    }

    const replacedRegistrationIds = new Set([replacementLifecycleEvidence.postgres_readback.old_registration_id,
      replacementLifecycleEvidence.postgres_readback.new_registration_id])
    replacementLifecycleEvidence.actual_readback = linkedActualReadback.rows
      .filter(actual => replacedRegistrationIds.has(actual.assignment_id))
    replacementLifecycleEvidence.payroll_readback = lines
      .filter(line => replacedRegistrationIds.has(line.assignment_id))
    replacementLifecycleEvidence.reporting_readback = {
      report_id: reportReadback.rows[0].id, shift_id: reportReadback.rows[0].shift_id,
      combined_actual_worked_seconds: reportReadback.rows[0].normalized_metrics.combined_actual_worked_seconds,
      replacement_actual_ids: replacementLifecycleEvidence.actual_readback.map(actual => actual.id),
    }
    executionStage = 'reimport_preserve_completed_history'
    // Read entire row representations, not just existence, from the same fixture.
    const readHistory = async () => (await pool.query(`
      select
        (select to_jsonb(s) from public.shifts s where s.id=$1) as shift,
        (select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]'::jsonb) from public.shift_staffing_segments s where s.shift_id=$1) as segments,
        (select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from public.shift_registrations r where r.shift_id=$1) as registrations,
        (select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) from public.rc19_shift_assignment_replacements x where x.shift_id=$1) as replacements,
        (select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]'::jsonb) from private.rc19_staff_incidents i where i.shift_id=$1) as incidents,
        (select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]'::jsonb) from public.workforce_actual_segments a where a.shift_id=$1) as actual,
        (select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) from public.self_attendance_events e where e.shift_id=$1) as attendance,
        (select coalesce(jsonb_agg(to_jsonb(p) order by p.request_id),'[]'::jsonb) from public.self_attendance_photo_evidence p join public.self_attendance_events e on e.request_id=p.request_id where e.shift_id=$1) as photos,
        (select coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb) from public.workforce_payroll_lines l join public.workforce_actual_segments a on a.id=l.segment_id where a.shift_id=$1) as payroll,
        (select to_jsonb(p) from public.workforce_payroll_periods p where p.id=$2) as period,
        (select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from public.reports r where r.shift_id=$1) as reports,
        (select coalesce(jsonb_agg(to_jsonb(v) order by v.version),'[]'::jsonb) from public.report_revisions v join public.reports r on r.id=v.report_id where r.shift_id=$1) as revisions,
        (select coalesce(jsonb_agg(to_jsonb(n) order by n.id),'[]'::jsonb) from public.shift_operational_notes n where n.shift_id=$1) as notes,
        (select coalesce(jsonb_agg(to_jsonb(v) order by v.revision_version),'[]'::jsonb) from private.rc19_report_revision_sources v join public.reports r on r.id=v.report_id where r.shift_id=$1) as report_sources,
        (select count(*)::integer from public.shifts s where s.brand_id=$3) as brand_shift_count
      `, [shift.id, periodId, brandId])).rows[0]
    const beforeReimport = await readHistory()
    if(temporalClosureRequested){
      const rejected=beforeReimport.actual.find(a=>a.id===actualCorrectionEvidence.original_actual_id)
      const corrected=beforeReimport.actual.find(a=>a.id===actualCorrectionEvidence.corrected_actual_id)
      assert.deepEqual(rejected,actualCorrectionEvidence.rejected[0].actual,'COMBINED_DISPUTED_ACTUAL_HISTORY_REWRITTEN')
      assert.equal(beforeReimport.payroll.filter(l=>l.segment_id===rejected.id).length,0)
      assert.equal(beforeReimport.payroll.filter(l=>l.segment_id===corrected.id).length,1)
      assert.equal(corrected.review_status,'approved')
      assert.ok(corrected.evidence_note.includes(rejected.id))
      const correctedWorkedSeconds=(Date.parse(corrected.actual_end_at)-Date.parse(corrected.actual_start_at))/1000
      assert.equal(correctedWorkedSeconds,30,'COMBINED_CORRECTED_ACTUAL_EXACT_SECONDS')
      actualCorrectionEvidence.corrected_worked_seconds=correctedWorkedSeconds
      actualCorrectionEvidence.corrected_postgres_readback=corrected
      actualCorrectionEvidence.after_sha256=createHash('sha256').update(JSON.stringify([{actual:rejected,payroll_count:0}])).digest('hex')
      assert.equal(actualCorrectionEvidence.after_sha256,actualCorrectionEvidence.original_sha256)
      actualCorrectionEvidence.status='PASS'
    }
    assert.equal(beforeReimport.shift.status, 'completed')
    assert.equal(beforeReimport.brand_shift_count, 1)
    for (const key of ['segments','registrations','replacements','incidents','actual','attendance','photos','payroll','reports','revisions','notes','report_sources'])
      assert.ok(beforeReimport[key].length > 0, 'COMBINED_REIMPORT_HISTORY_MISSING_' + key.toUpperCase())
    const duplicateBatch = await importPort.createBatch({ source: 'google_sheets', sourceName: `Combined synthetic ${marker}`,
      createdBy: creator.businessUserId, summary: summarizeImportResult(parsed), previewRows: parsed.rows.map(row => row.row) })
    assert.notEqual(duplicateBatch.id, batch.id)
    const duplicateRows = await importPort.listBatchRows(duplicateBatch.id)
    assert.equal(duplicateRows.length, 1)
    // A different authenticated actor must not process the owner's import batch.
    const foreignRepo = createSupabaseShiftRepository(outsider.client)
    await assert.rejects(() => foreignRepo.reconcileFromImport(duplicateBatch.id, duplicateRows[0].source_row_number,
      parsed.validShifts[0], { allowSafeUpdate: false }), error => error?.code === '42501',
    'COMBINED_FOREIGN_IMPORT_NOT_DENIED')
    assert.deepEqual(await readHistory(), beforeReimport, 'COMBINED_FOREIGN_IMPORT_MUTATED_HISTORY')
    const pendingDuplicate = await importPort.listBatchRows(duplicateBatch.id)
    assert.equal(pendingDuplicate[0].status, 'pending', 'COMBINED_FOREIGN_IMPORT_MUTATED_RECEIPT')
    const duplicate = await shiftRepository.reconcileFromImport(duplicateBatch.id, duplicateRows[0].source_row_number,
      parsed.validShifts[0], { allowSafeUpdate: false })
    assert.equal(duplicate.kind, 'duplicate_skipped', 'COMBINED_REIMPORT_NOT_DUPLICATE')
    assert.equal(duplicate.shiftId, shift.id, 'COMBINED_REIMPORT_WRONG_SHIFT')
    const duplicateConfirmed = await importPort.markBatchStatus(duplicateBatch.id, 'confirmed')
    assert.equal(duplicateConfirmed?.status, 'confirmed')
    const duplicatePg = await readBatch(duplicateBatch.id)
    assert.equal(duplicatePg.length, 1)
    assert.equal(duplicatePg[0].duplicate_rows, 1)
    assert.equal(duplicatePg[0].imported_rows, 0)
    assert.equal(duplicatePg[0].retryable_rows, 0)
    assert.deepEqual(await readBatch(batch.id), confirmedBatchPg, 'COMBINED_ORIGINAL_IMPORT_BATCH_MUTATED')
    const afterReimport = await readHistory()
    assert.deepEqual(afterReimport, beforeReimport, 'COMBINED_REIMPORT_MUTATED_HISTORY')
    const historyDigest = history => createHash('sha256').update(JSON.stringify(history)).digest('hex')
    const reimportEvidence = { original_batch: confirmedBatchPg[0], duplicate_batch: duplicatePg[0],
      original_shift_id: shift.id, duplicate_shift_id: duplicate.shiftId,
      foreign_actor_denied_sqlstate: '42501', before_sha256: historyDigest(beforeReimport),
      after_sha256: historyDigest(afterReimport), history_counts: Object.fromEntries(
        ['segments','registrations','replacements','incidents','actual','attendance','photos','payroll','reports','revisions','notes','report_sources']
          .map(key => [key,beforeReimport[key].length])) }
    // Same-fixture recovery after the payroll lock: new GoTrue session and
    // exact pre-cutoff approval receipts, never reopen a completed shift.
    let postLockRecovery=null
    if(strictTemporalRequested){
      executionStage='post_lock_fresh_session_recovery'
      await ensureFreshSessions()
      const approvals=[strictTemporalPassSwapEvidence.positive_daily_pass.operation_receipts.at(-1),
        strictTemporalPassSwapEvidence.reciprocal_exchange.operation_receipts.at(-1)]
      assert.equal(approvals.length,2)
      for(const saved of approvals){
        assert.equal(saved.action,'approve')
        assert.equal(saved.actor_business_user_id,leader.businessUserId)
        assert.equal(saved.actor_auth_user_id,leader.authUserId)
        assert.equal(saved.response.status,'completed')
      }
      const receiptKeys=[...strictTemporalPassSwapEvidence.positive_daily_pass.operation_receipts,
        ...strictTemporalPassSwapEvidence.reciprocal_exchange.operation_receipts].map(x=>x.request.p_idempotency_key)
      assert.equal(new Set(receiptKeys).size,6)
      const readSwapHistory=async()=>({
        requests:(await pool.query('select to_jsonb(q) as request from public.swap_requests q where q.source_shift_id=$1 order by q.id',[shift.id])).rows,
        receipts:(await pool.query('select to_jsonb(r) as receipt from private.rc19_swap_operation_receipts r where r.idempotency_key=any($1::uuid[]) order by r.actor_id,r.idempotency_key',[receiptKeys])).rows,
      })
      const historyBefore=await readHistory(),swapBefore=await readSwapHistory()
      assert.equal(historyBefore.period.status,'locked')
      assert.equal(historyBefore.shift.status,'completed')
      assert.equal(historyBefore.payroll.length,5)
      assert.equal(swapBefore.receipts.length,6)
      assert.ok(swapBefore.requests.length>=2)
      const sessionId=token=>JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString()).session_id
      const originalSession=sessionId(leader.token)
      const fresh=createClient(runtimeUrl,anonKey,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}})
      const login=await fresh.auth.signInWithPassword({email:leader.email,password:leader.password})
      assert.ifError(login.error)
      assert.ok(login.data.session,'COMBINED_RECOVERY_FRESH_SESSION_REQUIRED')
      const verified=await fresh.auth.getUser()
      assert.ifError(verified.error)
      assert.equal(verified.data.user.id,leader.authUserId)
      assert.equal(verified.data.user.app_metadata.business_user_id,leader.businessUserId)
      const newSession=sessionId(login.data.session.access_token)
      assert.notEqual(originalSession,newSession)
      const sessionRows=(await pool.query('select id,user_id from auth.sessions where id=any($1::uuid[]) order by id',[[originalSession,newSession]])).rows
      assert.equal(sessionRows.length,2)
      assert.ok(sessionRows.every(x=>x.user_id===leader.authUserId))
      const replays=[]
      for(const saved of approvals){
        const replay=await fresh.rpc('shift_swap_operation_v1',saved.request).single()
        assert.ifError(replay.error)
        assert.deepEqual(replay.data,saved.response,'COMBINED_RECOVERY_RECEIPT_RESPONSE_CHANGED')
        assert.deepEqual(await readHistory(),historyBefore,'COMBINED_RECOVERY_LOCKED_HISTORY_MUTATED')
        assert.deepEqual(await readSwapHistory(),swapBefore,'COMBINED_RECOVERY_SWAP_RECEIPTS_MUTATED')
        replays.push({request_id:saved.request.p_request_id,idempotency_key:saved.request.p_idempotency_key,status:'PASS'})
      }
      const historyAfter=await readHistory(),swapAfter=await readSwapHistory()
      postLockRecovery={status:'PASS',shift_id:shift.id,period_id:periodId,actor_id:leader.businessUserId,
        fresh_session_distinct:true,postgres_sessions_verified:sessionRows.length,
        history_before_sha256:historyDigest(historyBefore),history_after_sha256:historyDigest(historyAfter),
        swap_before_sha256:historyDigest(swapBefore),swap_after_sha256:historyDigest(swapAfter),
        payroll_lines:historyBefore.payroll.length,receipt_count:swapBefore.receipts.length,
        nonempty_history_counts:Object.fromEntries(['segments','registrations','attendance','photos','actual','payroll','reports','revisions','notes','report_sources'].map(k=>[k,historyBefore[k].length])),
        replays,credentials_included:false,production_authorized:false}
    }
    if (strictTemporalRequested) {
      executionStage = 'strict_temporal_expiry_browser_finish'
      assert.ok(expiryBrowser, 'COMBINED_EXPIRY_BROWSER_REQUIRED')
      expiryBrowserEvidence = await expiryBrowser.finish()
      assert.equal(expiryBrowserEvidence.status,'SCOPED_PASS')
    }
    mkdirSync(evidenceDir, { recursive: true })
    const evidence = { schema: strictTemporalRequested ? 'rc19-w4-combined-lifecycle/v3' : 'rc19-w4-combined-lifecycle/v2', status: 'SCOPED_PASS',
      scope: 'One marked disposable fixture linked across import, Calendar, staffing, assignment, attendance, actual work, approval, Payroll, Reporting and Live Monitoring.',
      limitations: ['Photo bytes use the in-process synthetic Drive-contract adapter; this is not Google Drive G11 evidence.',
        'This executable scenario does not by itself close every canonical Delta A/B/C/D criterion or the full 06.05 acceptance.'],
      steps: { import: 'PASS', calendar_browser: 'PASS', staffing: 'PASS', assignment: 'PASS',
        authenticated_attendance: 'PASS', actual_work: 'PASS', approval: 'PASS', payroll: 'PASS',
        reporting: 'PASS', live_monitoring: 'PASS', multi_segment_assignment: 'PASS',
        replacement_lifecycle: 'PASS', replacement_rollback: 'PASS', ...(browserPayroll?{payslip:'PASS',browser_csv:'PASS'}:{}),
        ...(temporalClosureRequested?{gallery_attendance:'PASS',multi_interval_payroll:'PASS'}:{}),
        ...(strictTemporalRequested?{daily_pass:'PASS',segment_swap:'PASS',prospective_temporal:'PASS'}:{}) },
      application_sha: actualApplicationSha, ...(harnessSha ? { harness_sha: harnessSha } : {}),
      module_sha256: testModuleSha256, full_06_05: false,
      runtime_marker: marker, actor_business_user_ids: actorIdentities, authenticated_actor_postgres_readback:authenticatedActors,
      fixture: { batch_id: batch.id, shift_id: shift.id, segment_id: staffingSegment.id,
        segment_ids: staffingSegments.map(segment => segment.id), assignment_id: assignment.id,
        registration_ids_by_segment: finalAssignmentsPg.rows.map(registration => ({
          segment_index: Number(registration.segment_index), assignment_id: registration.id,
          actor_id: registration.user_id,
        })), actor_id: member.businessUserId, brand_id: brandId, agency_id: agencyId,other_scope_shift_id:otherImported.shift.id },
      import_postgres_readback: importReadback.rows[0],
      import_outcome_contract:{expected:expectedImportOutcome,preview_warnings:parsed.rows[0].row.warnings},
      import_confirmation_and_reimport: reimportEvidence,
      scope_and_version_denials: scopeEvidence,
      payroll_evidence_gate:evidenceGate,
      note_report_history:noteReportEvidence,
      report_postgres_readback: reportReadback.rows[0], payroll_postgres_readback: { period: lockedPeriod.rows[0], lines },
      multi_segment_assignment: assignmentEvidence,
      replacement_lifecycle: replacementLifecycleEvidence,
      linked_actual_postgres_readback: linkedActualReadback.rows,
      endpoint_precision_readback:endpointReadback,
      attendance: { authenticated_actions: ['check_in', 'check_out'], relogin_readback_count: 2,
        photo_adapter: 'synthetic-disposable-only', postgres_readback: attendancePgReadback },
      browser: browserEvidence.observations,
      browser_execution:browserEvidence.execution,
      browser_payroll:browserPayroll,
      temporal_closure:temporalClosureRequested?{gallery:galleryTemporal,multiple_intervals:temporalActualEvidence,report_reopen:reportReopenEvidence,missing_rate:missingRateEvidence,actual_correction:actualCorrectionEvidence}:null,
      strict_temporal:strictTemporalRequested?{
        status:'PASS',harness_sha:harnessSha,job_budget_minutes:330,
        job_started_at:new Date(Number(process.env.RC19_W4_ACCEPTANCE_JOB_STARTED_AT_MS)).toISOString(),
        fixture_clock_at:new Date(fixtureClock).toISOString(),runtime_health_checks:runtimeHealthChecks,
        session_identity_checks:sessionIdentityEvidence,
        shift:{id:shift.id,start_at:staffingSegment.start_at,end_at:scheduledEnd.toISOString(),segment_postgres_readback:segmentPgReadback.rows},
        status_boundary:shiftStatusBoundaryEvidence,
        pass_swap:strictTemporalPassSwapEvidence,
        expiry_browser:expiryBrowserEvidence,
        post_lock_recovery:postLockRecovery,
        post_replacement_assignment_postgres_readback:postReplacementAssignmentReadback?.rows??[],
        replacement_transition:replacementLifecycleEvidence?{
          receipt_postgres_readback:replacementLifecycleEvidence.postgres_readback,
          old_attendance_postgres_readback:replacementLifecycleEvidence.old_attendance_postgres_readback,
          new_attendance_postgres_readback:replacementLifecycleEvidence.post_replacement_attendance_postgres_readback,
        }:null,
        attendance_postgres_readback:[...attendancePgReadback,...(oldK02AttendancePg?.rows??[]),
          ...(newK02AttendancePg?.rows??[]),...(galleryTemporal?.original_events??[])],
        actual_work_seconds:combinedWorkedSeconds,actual_postgres_readback:linkedActualReadback.rows,
        report_reconciliation:{report_postgres_readback:reportReadback.rows[0],reported_worked_seconds:reportReadback.rows[0].normalized_metrics.combined_actual_worked_seconds},
        payroll_reconciliation:{period:lockedPeriod.rows[0],lines,total_worked_seconds:payrollSeconds,browser_payroll:browserPayroll},
        negative_authorization:{daily_pass_after_cutoff:strictTemporalPassSwapEvidence?.negative_daily_pass,
          attendance:attendanceDenial,cross_segment_attendance:crossSegmentAttendanceDenial,payroll_locked_recalculation_http:lockedRecalc.status},
        full_06_05:false,provider_scope:'synthetic_drive_transport_not_G11',credentials_included:false,
      }:null,
      live_monitoring_postgres_readback: { before_denial: liveLinkPgReadback.rows[0],
        after_unassigned_mutation_denial: afterDeniedLiveMutation.rows[0] },
      negative_authorization: { unassigned_calendar_and_live: browserEvidence.observations.unassigned_calendar_denied
          && browserEvidence.observations.unassigned_live_denied,
        invalid_live_link_rejected: browserEvidence.observations.invalid_live_link_rejected,
        live_link_rpc_error: outsiderLiveMutation.error?.code ?? 'DENIED',
        attendance_denial: attendanceDenial, cross_segment_attendance_denial: crossSegmentAttendanceDenial,
        outsider_attendance_rows: outsiderAttendanceRows,
        foreign_photo_http_status: foreignPhotoStatus },
      expected: { worked_seconds: actualWorkedSeconds, payroll_lines_before_calculation: 0 },
      postgres_readback: row, boundary_denials: { before_segment_status: earlyBoundary.status,
        after_segment_status: lateBoundary.status, rows_before: beforeBoundary.rows[0].count,
        rows_after: afterBoundary.rows[0].count }, credentials_included: false }
    writeFileSync(join(evidenceDir, `rc19-w4-combined-lifecycle-${marker}.json`),
      `${JSON.stringify(evidence, null, 2)}\n`, { flag: 'wx' })
  } catch (error) {
    console.error(`A2_FAILURE_STAGE=${executionStage}`)
    // Scalar-only diagnostics: no raw errors, response bodies, tokens or actor objects.
    const safeScalar=value=>value===null||typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value))||
      (typeof value==='string'&&(/^[A-Z][A-Z0-9_:]{2,120}$/u.test(value)||['approved','draft','admin_confirmed','imported','warning','duplicate_skipped'].includes(value)))?value:null
    const location=String(error?.stack??'').match(/rc19-w4-combined-hosted-probe\.integration\.mjs:(\d+):(\d+)/u)
    const assertionCode=String(error?.message??'').match(/\b(?:COMBINED|A2|WORKFORCE|SHIFT|POSTGRES)_[A-Z0-9_]{3,110}(?::[A-Z0-9_]{3,100}){0,2}\b/u)?.[0]??null
    console.error('COMBINED_FAILURE_DIAGNOSTIC '+JSON.stringify({stage:executionStage,
      kind:['AssertionError','TypeError','ReferenceError','RangeError','SyntaxError','Error'].includes(error?.name)?error.name:'OTHER',
      assertion_code:assertionCode,expected:safeScalar(error?.expected),actual:safeScalar(error?.actual),
      operator:/^[A-Za-z]{2,30}$/u.test(error?.operator??'')?error.operator:null,
      module_line:location?Number(location[1]):null}))
    if (strictTemporalRequested) {
      const eligibility = strictTemporalPassSwapEvidence?.scheduler_and_member_readback
      console.error('COMBINED_TEMPORAL_STATUS_EVIDENCE '+JSON.stringify({
        before_cutoff: eligibility?.before_two_hour_pass_cutoff?.postgres ?? null,
        after_cutoff: eligibility?.after_two_hour_pass_cutoff?.postgres ?? null,
        lifecycle_boundary: shiftStatusBoundaryEvidence.observations,
      }))
    }
    const apiFailure=String(error?.message??'').match(/COMBINED_[A-Z_]+_HTTP_[0-9]{3}:([A-Z][A-Z0-9_]{3,100})/u)
    if(apiFailure) console.error(`COMBINED_API_FAILURE:${apiFailure[1]}`)
    if (executionStage === 'multi_segment_concurrent_assignment_and_stale_rollback') {
      // Fixed-vocabulary diagnostic only. Do not expose raw SQL or fixture values.
      const safeCode = String(error?.message ?? '').match(/\b((?:COMBINED|SHIFT|SEGMENT|POSTGRES)_[A-Z0-9_]{3,110}(?::[0-9A-Z]{5})?)\b/u)?.[1]
      const kind = ['AssertionError','TypeError','ReferenceError','SyntaxError','RangeError'].includes(error?.name)
        ? error.name.toUpperCase() : 'OTHER'
      console.error(safeCode ?? `COMBINED_ASSIGNMENT_${assignmentSubstage}_${kind}`)
    }
    throw error
  } finally {
    try { await expiryBrowser?.close() } finally { await pool.end() }
  }
})
