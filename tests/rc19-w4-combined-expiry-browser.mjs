import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chromium, expect } from '@playwright/test'
import { encodeExpiryCronTimestamp, expiryCronDeliverySql } from './rc19-w4-expiry-readback.mjs'
import { createTemporalApprovalFixture } from './rc19-w4-temporal-approval-fixture.mjs'
import { seedTemporalAgencyFixture } from './rc19-w4-temporal-agency-fixture.mjs'
import { createSupabaseShiftRepository } from '../lib/services/supabaseShiftService.ts'
import { normalizeScheduleImportResult } from '../lib/utils/scheduleImportPreview.ts'
import { parseScheduleRows } from '../lib/utils/excelUtils.ts'

const digest = createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex')
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const ok = (result, code) => {
  assert.ifError(result.error && new Error(code + ':' + result.error.code))
  assert.ok(result.data, code + '_EMPTY')
  return result.data
}
const clock = async pool => Date.parse((await pool.query('select clock_timestamp() as instant')).rows[0].instant)
const ict = time => new Date(time + 7 * 3600000).toISOString()
const hhmm = time => ict(time).slice(11, 16)
const operation = async (actor, action, requestId, payload, key = randomUUID()) => ({
  key, result: await actor.client.rpc('shift_swap_operation_v1', {
    p_action: action, p_request_id: requestId, p_payload: payload, p_idempotency_key: key,
  }).single(),
})

// Match the real-clock expiry fixture's existing import/assignment/RPC contract.
// The strict Combined run has sufficient wall-clock time; no clock override,
// backdating, trigger disablement or additional long hosted batch is needed.
async function prepare(fixture, mode, start, acceptCandidate = true, focusedExchange = false) {
  const { pool, service, creator, leader, member, other, marker, brandId, platformId, databaseContainer } = fixture
  const date = ict(start).slice(0, 10)
  const brand = ok(await service.from('brands').select('name').eq('id', brandId).single(), 'EXPIRY_BRAND')
  const platform = ok(await service.from('platforms').select('name').eq('id', platformId).single(), 'EXPIRY_PLATFORM')
  const middle = start + 15 * 60000, end = start + 30 * 60000
  const parsed = normalizeScheduleImportResult(parseScheduleRows([{
    Date: date, Time: hhmm(start) + ' - ' + hhmm(end), Brand: brand.name, Platform: platform.name,
    'Shift title': 'Real expiry ' + mode + ' ' + marker, 'Execution Source': 'Internal',
    Host: '', Support: '', Technical: '', 'Host count': 0, 'Support count': 0, 'Technical count': 1,
    custom_fields: { 'Khung nhân sự': 'K01 ' + hhmm(start) + ' - ' + hhmm(middle) + ' H0 T0 KT1\nK02 ' + hhmm(middle) + ' - ' + hhmm(end) + ' H0 T0 KT1', 'Số khung': '2' },
  }], { brands: new Map([[brand.name, brandId]]), platforms: new Map([[platform.name, platformId]]), campaigns: new Map() }))
  assert.deepEqual(parsed.errors, [], 'EXPIRY_CANONICAL_IMPORT')
  assert.equal(parsed.validShifts.length, 1)
  const shift = await createSupabaseShiftRepository(creator.client).create(parsed.validShifts[0])
  seedTemporalAgencyFixture({ databaseContainer, marker, shiftId: shift.id, brandId, shiftDate: date,
    actorIds: [leader.businessUserId, member.businessUserId, other.businessUserId] })
  const segments = (await pool.query('select id,segment_index,start_at,end_at from public.shift_staffing_segments where shift_id=$1 order by segment_index', [shift.id])).rows
  assert.equal(segments.length, 2, 'EXPIRY_SEGMENT_COUNT')
  assert.equal(Date.parse(segments[0].start_at), start, 'EXPIRY_PARENT_BOUNDARY')
  assert.equal(Date.parse(segments[1].start_at), middle, 'EXPIRY_SOURCE_BOUNDARY')
  const assign = async (actor, segment) => {
    const version = (await pool.query('select version from public.shifts where id=$1', [shift.id])).rows[0].version
    return ok(await creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id, p_user_id: actor.businessUserId, p_role: 'technical', p_notes: 'Synthetic real expiry fixture',
      p_expected_version: version, p_staffing_segment_id: segment.id,
    }).single(), 'EXPIRY_ASSIGN')
  }
  const counterpart = mode === 'exchange' ? await assign(other, segments[0]) : null
  const source = await assign(member, segments[1])
  const payload = { source_registration_id: source.id, mode,
    target_shift_id: counterpart ? shift.id : null,
    replacement_staff_id: counterpart ? null : other.businessUserId,
    counterpart_registration_id: counterpart?.id ?? null,
    reason: 'Unapproved real-clock expiry acceptance', notes: 'Synthetic disposable fixture' }
  assert.ok(start - await clock(pool) > (focusedExchange && mode === 'exchange' ? 60000 : 120 * 60000), 'EXPIRY_CREATE_LEAD_TIME')
  const preflight = ok(await member.client.rpc('check_shift_swap_conflict', {
    p_source_registration_id: source.id, p_mode: mode, p_replacement_staff_id: payload.replacement_staff_id,
    p_target_shift_id: payload.target_shift_id, p_counterpart_registration_id: payload.counterpart_registration_id,
  }), 'EXPIRY_PREFLIGHT')
  assert.equal(preflight, 'VERIFIED_CLEAR', 'EXPIRY_PREFLIGHT_NOT_CLEAR')
  const created = await operation(member, 'create', null, payload)
  const request = ok(created.result, 'EXPIRY_CREATE')
  assert.equal(request.status, 'pending')
  let accepted = null
  if (mode === 'exchange' && acceptCandidate) accepted = ok((await operation(other, 'accept', request.id,
    { expected_version: request.version, notes: 'Accept but leave unapproved' })).result, 'EXPIRY_ACCEPT')
  const read = async () => (await pool.query('select to_jsonb(r) as request,private.rc19_swap_expiry_deadline(r) as deadline,clock_timestamp() as observed_at from public.swap_requests r where id=$1', [request.id])).rows[0]
  const invariant = async () => (await pool.query(`select
    (select jsonb_agg(to_jsonb(r) order by r.id) from public.shift_registrations r where r.shift_id=$1) as roster,
    (select jsonb_agg(to_jsonb(r) order by r.actor_id,r.idempotency_key) from private.rc19_swap_operation_receipts r where r.response->>'source_shift_id'=$1) as receipts,
    (select count(*)::integer from public.self_attendance_events e where e.shift_id=$1) as attendance_count,
    (select count(*)::integer from public.workforce_actual_segments a where a.shift_id=$1) as actual_count,
    (select count(*)::integer from public.workforce_payroll_lines l join public.workforce_actual_segments a on a.id=l.segment_id where a.shift_id=$1) as payroll_count`, [shift.id])).rows[0]
  const notifications = async () => (await pool.query("select to_jsonb(n) as value from public.notifications n where related_entity_type='swap_request' and related_entity_id=$1 order by id", [request.id])).rows
  const beforeNotifications = await notifications()
  const before = await read()
  const deadline = mode === 'exchange' ? start : middle
  assert.equal(Date.parse(before.deadline), deadline, 'EXPIRY_CANONICAL_DEADLINE')
  assert.equal(before.request.status, accepted ? 'accepted' : 'pending')
  const snapshot = await invariant()
  assert.equal(snapshot.roster.length, counterpart ? 2 : 1)
  assert.equal(snapshot.receipts.length, accepted ? 2 : 1)
  return { fixture, mode, deadline, before, snapshot, read, invariant, request, accepted, source, counterpart, notifications, beforeNotifications, shiftTitle: shift.title }
}


const expiryLabel = /^(Expired|Hết hạn)$/u
const actionTestIds = ['action-accept','action-approve','action-counterpart-reject','action-reviewer-reject','action-cancel']
const modalAction = /^(Accept|Approve|Reject|Chấp nhận|Duyệt|Từ chối)$/u

async function withBrowserActor({ origin, runtime, anonKey, credentials, actor, run }) {
  let browser, context
  let stage = 'launch'
  try {
    browser = await chromium.launch({ headless: true })
    context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
    const page = await context.newPage()
    stage = 'login'
    await page.goto(new URL('/login', origin).href, { waitUntil: 'domcontentloaded' })
    await page.locator('[data-testid="email-input"], [data-testid="login-email"], input[type="email"]').first().fill(actor.email)
    const password = credentials.get(actor.authUserId)
    assert.ok(password, 'COMBINED_EXPIRY_BROWSER_CREDENTIAL_REQUIRED')
    await page.locator('[data-testid="password-input"], [data-testid="login-password"], input[type="password"]').first().fill(password)
    await page.locator('[data-testid="email-login-btn"], [data-testid="login-submit"], button[type="submit"]').first().click()
    await page.waitForURL(url => !url.pathname.endsWith('/login'), { timeout: 20_000 })
    stage = 'identity'
    const cookies = (await context.cookies()).filter(cookie => /-auth-token(?:\.\d+)?$/u.test(cookie.name))
      .sort((a,b) => a.name.localeCompare(b.name)).map(cookie => cookie.value).join('')
    const parsed = JSON.parse(cookies.startsWith('base64-') ? Buffer.from(cookies.slice(7),'base64').toString('utf8') : cookies)
    const session = parsed.currentSession ?? parsed
    assert.equal(session.user?.id, actor.authUserId)
    assert.ok(session.access_token)
    const authResponse = await context.request.get(new URL('/auth/v1/user', runtime).href,
      { headers: { apikey: anonKey, Authorization: 'Bearer ' + session.access_token } })
    assert.equal(authResponse.status(),200)
    const verified = await authResponse.json()
    assert.equal(verified.id,actor.authUserId)
    assert.equal(verified.app_metadata?.business_user_id,actor.businessUserId)
    const sessionId = JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url').toString()).session_id
    assert.ok(sessionId, 'COMBINED_EXPIRY_BROWSER_SESSION_ID')
    stage = 'swaps'
    await page.goto(new URL('/swaps', origin).href)
    await expect(page.getByLabel('Search swaps')).toBeVisible({ timeout: 20_000 })
    return await run({ page, context, token:session.access_token, sessionId })
  } catch (error) {
    // No Playwright call log, raw response body, credential or cookie may escape.
    const safe = String(error?.message ?? '').match(/\bCOMBINED_EXPIRY_[A-Z0-9_]{3,100}\b/u)?.[0]
    throw new Error(safe ?? ('COMBINED_EXPIRY_BROWSER_' + stage.toUpperCase() + '_FAILED'))
  } finally {
    await context?.close()
    await browser?.close()
  }
}

async function safeBrowserCheck(code, check) {
  try { return await check() } catch { throw new Error('COMBINED_EXPIRY_BROWSER_' + code) }
}

async function openExactRequest(page,item) {
  await safeBrowserCheck('SEARCH_FILL', () => page.getByLabel('Search swaps').fill(item.shiftTitle))
  const row = page.getByRole('row').filter({ has:page.getByText(item.request.id,{ exact:true }) })
  await safeBrowserCheck('EXACT_ROW_COUNT', () => expect(row).toHaveCount(1,{timeout:20_000}))
  await safeBrowserCheck('EXACT_ROW_VISIBLE', () => expect(row).toBeVisible())
  return row
}
async function inspectTerminal(page,item) {
  const row = await openExactRequest(page,item)
  await safeBrowserCheck('TERMINAL_BADGE', () => expect(row.getByText(expiryLabel)).toBeVisible())
  for (const id of actionTestIds) await safeBrowserCheck('TERMINAL_ROW_' + id.replaceAll('-','_').toUpperCase(), () => expect(row.getByTestId(id)).toHaveCount(0))
  await safeBrowserCheck('DETAIL_OPEN', () => row.getByRole('button',{name:item.shiftTitle,exact:true}).click())
  const modal = page.getByRole('dialog')
  await safeBrowserCheck('DETAIL_VISIBLE', () => expect(modal).toBeVisible())
  await safeBrowserCheck('DETAIL_EXPIRY_HISTORY', () => expect(modal.getByText(/(Expired|Hết hạn)\s*\/\s*(pending|accepted)\s*\/\s*cancelled/u)).toBeVisible())
  await safeBrowserCheck('DETAIL_SYSTEM_ACTOR', () => expect(modal.getByText(/\/ system$/u)).toBeVisible())
  await safeBrowserCheck('DETAIL_NO_ACTION', () => expect(modal.getByRole('button',{name:modalAction})).toHaveCount(0))
  const footerClose = modal.locator('[data-slot="dialog-footer"]').getByRole('button',{name:'Close',exact:true})
  await safeBrowserCheck('DETAIL_CLOSE_UNIQUE', () => expect(footerClose).toHaveCount(1))
  await safeBrowserCheck('DETAIL_CLOSE', () => footerClose.click())
  await safeBrowserCheck('DETAIL_CLOSED', () => expect(modal).toBeHidden())
  return true
}

export async function prepareCombinedExpiryBrowser({ appOrigin, applicationSha, marker, pool, focusedExchange = false, focusedReplacement = false }) {
  assert.ok(!(focusedExchange && focusedReplacement), 'COMBINED_EXPIRY_FOCUSED_MODE_CONFLICT')
  const focused = focusedExchange || focusedReplacement
  const origin = new URL(appOrigin)
  const runtime = new URL(process.env.RC19_W4_RUNTIME_URL ?? '')
  const local = url => url.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(url.hostname)
  assert.ok(local(origin) && origin.port==='3000' && local(runtime) && runtime.port==='55421', 'COMBINED_EXPIRY_LOOPBACK_REQUIRED')
  assert.match(marker,/^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u)
  assert.match(applicationSha,/^[a-f0-9]{40}$/u)
  assert.equal(applicationSha,process.env.RC19_W4_EXPECTED_APPLICATION_SHA)
  if (focused) assert.equal(process.env.RC19_W4_FOCUSED_EXPIRY_BROWSER,'true','COMBINED_EXPIRY_FOCUSED_GUARD')
  else assert.equal((await pool.query('select marker from public.rc19_w4_application_runtime_probe where marker=$1',[marker])).rows.length,1)
  const anonKey = process.env.RC19_W4_RUNTIME_ANON_KEY
  assert.ok(anonKey)
  const credentials = new Map(), fixtures = [], items = []
  const captureBrowserCredential = (id,password) => { credentials.set(id,password) }
  const actorBrowser = (actor,run) => withBrowserActor({origin,runtime,anonKey,credentials,actor,run})
  const close = async () => {
    credentials.clear()
    for (const fixture of fixtures.splice(0)) await fixture.pool.end()
  }
  try {
    // Separate brands and actors avoid changing the primary Combined fixture.
    // Both deadlines are >2h away and occur during the already-required strict run.
    for (const mode of (focusedExchange ? ['exchange'] : focusedReplacement ? ['replacement'] : ['replacement','exchange'])) {
      const fixture=await createTemporalApprovalFixture({scenario:'recovery_swap',captureBrowserCredential})
      fixtures.push(fixture)
      assert.equal(fixture.marker,marker)
      const start=Math.ceil((await clock(pool ?? fixture.pool)+(focusedExchange ? 6 : focusedReplacement ? 125 : 135)*60000)/60000)*60000
      const item=await prepare(fixture,mode,start,true,focusedExchange)
      assert.equal(typeof item.shiftTitle,'string')
      const actor=item.accepted?fixture.leader:fixture.other
      const action=item.accepted?'approve':'accept'
      const sessionId=await actorBrowser(actor,async ({page,sessionId})=>{
        const row=await openExactRequest(page,item)
        await expect(row.getByTestId('action-'+action)).toBeVisible()
        await row.getByRole('button',{name:item.shiftTitle,exact:true}).click()
        const modal=page.getByRole('dialog')
        await expect(modal.getByRole('button',{name:action==='approve'?'Approve':'Accept',exact:true})).toBeVisible()
        return sessionId
      })
      const early=await item.read()
      assert.equal(early.request.status,item.before.request.status,'COMBINED_EXPIRY_PREMATURE')
      assert.equal(early.request.version,item.before.request.version)
      assert.ok(Date.parse(early.observed_at)<item.deadline)
      items.push({item,actor,action,sessionId,beforeObserved:early.observed_at})
      if (focused) console.log('RC19_FOCUSED_FIXTURE_READY='+mode)
    }
    return { close, async finish() {
      const results=[]
      for(const {item,actor,action,sessionId,beforeObserved} of items){
        if (focused) {
          const cutoff=item.deadline+150000
          while (await clock(item.fixture.pool)<cutoff) {
            if ((await item.read()).request.status==='cancelled') break
            await new Promise(resolve=>setTimeout(resolve,1000))
          }
        }
        const terminal=await item.read()
        assert.equal(terminal.request.status,'cancelled','COMBINED_EXPIRY_TERMINAL_REQUIRED')
        assert.equal(terminal.request.version,item.before.request.version+1)
        const events=terminal.request.approval_history.filter(event=>event.reason==='SWAP_REQUEST_EXPIRED')
        assert.equal(events.length,1)
        const event=events[0]
        assert.equal(event.actor_id,'system')
        assert.equal(event.from_status,item.before.request.status)
        assert.equal(event.to_status,'cancelled')
        assert.equal(Date.parse(event.deadline_at),item.deadline)
        const audit=(await item.fixture.pool.query(`select actor_auth_user_id,actor_business_user_id,source from public.audit_logs where module='swaps' and entity_id=$1 and after_data->>'status'='cancelled'`,[item.request.id])).rows
        assert.deepEqual(audit,[{actor_auth_user_id:null,actor_business_user_id:null,source:'system'}],'COMBINED_EXPIRY_SYSTEM_AUDIT')
        const delivery=(await item.fixture.pool.query(expiryCronDeliverySql,[encodeExpiryCronTimestamp(event.at)])).rows[0].count
        assert.ok(delivery>0,'COMBINED_EXPIRY_REAL_CRON_DELIVERY_REQUIRED')
        assert.ok(Date.parse(event.at)>=item.deadline)
        assert.deepEqual(await item.invariant(),item.snapshot)
        assert.deepEqual(await item.notifications(),item.beforeNotifications)
        const visibleRoles=[]
        for(const [role,viewer] of [['member_requester',item.fixture.member],['member_recipient',item.fixture.other],['leader',item.fixture.leader],['admin',item.fixture.administrator]]){
          if (focused) console.log('RC19_FOCUSED_BROWSER_ROLE_BEGIN='+role)
          await actorBrowser(viewer,async ({page})=>{await inspectTerminal(page,item)})
          visibleRoles.push(role)
          if (focused) console.log('RC19_FOCUSED_BROWSER_ROLE_PASS='+role)
        }
        if (focused) console.log('RC19_FOCUSED_BROWSER_STALE_BEGIN')
        const stale=await actorBrowser(actor,async ({page,context,token,sessionId:fresh})=>{
          assert.notEqual(fresh,sessionId,'COMBINED_EXPIRY_FRESH_SESSION_REQUIRED')
          // Replay the exact earlier actionable version from a real fresh browser
          // session. This is a stale RPC proof, not a fabricated stale DOM click.
          const response=await context.request.post(new URL('/rest/v1/rpc/shift_swap_operation_v1',runtime).href,{
            headers:{apikey:anonKey,Authorization:'Bearer '+token},
            data:{p_action:action,p_request_id:item.request.id,p_payload:{expected_version:item.before.request.version,notes:'Synthetic stale browser action'},p_idempotency_key:randomUUID()}
          })
          assert.ok(response.status()>=400&&response.status()<500,'COMBINED_EXPIRY_STALE_RPC_NOT_DENIED')
          const body=await response.json()
          assert.equal(body.code,'P0001','COMBINED_EXPIRY_STALE_RPC_SQLSTATE')
          assert.ok(['STALE_WRITE','SWAP_NOT_ACCEPTED','SWAP_NOT_PENDING','SWAP_REQUEST_EXPIRED','SHIFT_NOT_SCHEDULED'].includes(body.message),'COMBINED_EXPIRY_STALE_RPC_REASON')
          await page.reload()
          await expect(page.getByLabel('Search swaps')).toBeVisible({timeout:20_000})
          await inspectTerminal(page,item)
          return {status:'DENIED',sqlstate:body.code,reason:body.message,http:response.status(),fresh_session_distinct:true,reload_verified:true}
        })
        assert.deepEqual(await item.read().then(row=>row.request),terminal.request)
        assert.deepEqual(await item.invariant(),item.snapshot)
        assert.deepEqual(await item.notifications(),item.beforeNotifications)
        results.push({mode:item.mode,request_id:item.request.id,before_status:item.before.request.status,before_version:item.before.request.version,
          before_observed_at:new Date(beforeObserved).toISOString(),deadline_at:new Date(event.deadline_at).toISOString(),expired_at:new Date(event.at).toISOString(),after_status:'cancelled',after_version:terminal.request.version,real_cron_delivery_verified:true,system_audit_verified:true,
          browser_roles:visibleRoles,pre_expiry_action_visible:true,terminal_actions_absent:true,system_history_visible:true,
          stale_browser_rpc:stale,notifications_unchanged:true,roster_receipts_before_sha256:hash(item.snapshot),roster_receipts_after_sha256:hash(await item.invariant())})
      }
      return {schema:'rc19-w4-combined-expiry-browser/v1',status:'SCOPED_PASS',application_sha:applicationSha,runtime_marker:marker,module_sha256:digest,
        cases:results,focused_exchange_only:focusedExchange,focused_replacement_only:focusedReplacement,credentials_included:false,production_authorized:false,full_06_04:false}
    }}
  } catch(error){await close();throw error}
}
