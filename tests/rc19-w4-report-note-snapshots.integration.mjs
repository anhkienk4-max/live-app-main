import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { createTemporalApprovalFixture } from './rc19-w4-temporal-approval-fixture.mjs'
import { createReportRevisionSnapshotHandler } from '../lib/server/reportRevisionSnapshotHandler.ts'
import { seedTemporalAgencyFixture } from './rc19-w4-temporal-agency-fixture.mjs'
import { createSupabaseShiftRepository } from '../lib/services/supabaseShiftService.ts'
import { parseScheduleRows } from '../lib/utils/excelUtils.ts'
import { normalizeScheduleImportResult } from '../lib/utils/scheduleImportPreview.ts'

const canonical = value => Array.isArray(value) ? value.map(canonical) : value !== null && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value
const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
const ok = (result, code) => {
  assert.ifError(result.error && new Error(code + ':' + result.error.code))
  assert.ok(result.data, code + ':EMPTY')
  return result.data
}

// Opt-in gap-only browser supplement on the exact marked fixture. Keep the
// earlier D matrix immutable; do not change application or provider behaviour.
async function runReportNoteBrowserExport({ f, reportId, noteId, noteTextA, noteTextB, segmentId, originalRevision, finalRevision, persisted }) {
  const { chromium, expect } = await import('@playwright/test')
  const { default: ExcelJS } = await import('exceljs')
  const origin=new URL(process.env.RC19_W4_NEXT_BASE_URL)
  assert.ok(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname)&&origin.port==='3000','D07_BROWSER_LOOPBACK_REQUIRED')
  assert.match(f.marker,/^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u)
  assert.equal((await f.pool.query('select count(*)::integer as n from public.rc19_w4_application_runtime_probe where marker=$1',[f.marker])).rows[0].n,1)
  let stage='login_setup', browser
  const evidence={status:'FAIL',application_sha:f.actualApplicationSha,runtime_marker:f.marker,report_id:reportId,note_id:noteId,
    actors:[],downloads:[],negative_authorization:[],internal_revision_reads:[],credentials_included:false,full_D07:false}
  const privateValues=[noteId,noteTextA,noteTextB,segmentId,f.member.businessUserId]
  try {
    browser=await chromium.launch({headless:true})
    const login=async actor=>{
      stage='login_'+actor.permission
      assert.ok(actor.email.endsWith('@example.test'),'D07_SYNTHETIC_ACTOR_REQUIRED')
      const password=randomUUID()+'Aa9!'
      const changed=await f.service.auth.admin.updateUserById(actor.authUserId,{password})
      assert.ifError(changed.error)
      const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true})
      const page=await context.newPage()
      await page.goto(new URL('/login',origin).href,{waitUntil:'domcontentloaded'})
      await page.locator('[data-testid="email-input"], [data-testid="login-email"], input[type="email"]').first().fill(actor.email)
      await page.locator('[data-testid="password-input"], [data-testid="login-password"], input[type="password"]').first().fill(password)
      await page.locator('[data-testid="email-login-btn"], [data-testid="login-submit"], button[type="submit"]').first().click()
      await page.waitForURL(url=>!url.pathname.endsWith('/login'),{timeout:20000})
      const raw=decodeURIComponent((await context.cookies()).filter(c=>/-auth-token(?:\.\d+)?$/u.test(c.name))
        .sort((a,b)=>Number(a.name.match(/\.(\d+)$/u)?.[1]??-1)-Number(b.name.match(/\.(\d+)$/u)?.[1]??-1)).map(c=>c.value).join(''))
      const session=JSON.parse(raw.startsWith('base64-')?Buffer.from(raw.slice(7),'base64url').toString('utf8'):raw)
      const user=session.user??session.currentSession?.user, token=session.access_token??session.currentSession?.access_token
      assert.equal(user?.id,actor.authUserId,'D07_BROWSER_AUTH_IDENTITY_MISMATCH')
      const sid=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString()).session_id
      const verified=(await f.pool.query('select count(*)::integer as n from auth.sessions s join public.business_users u on u.auth_user_id=s.user_id where s.id=$1 and s.user_id=$2 and u.id=$3 and u.system_permission=$4',[sid,actor.authUserId,actor.businessUserId,actor.permission])).rows[0].n
      assert.equal(verified,1,'D07_BROWSER_POSTGRES_AUTH_MISMATCH')
      evidence.actors.push({role:actor.permission,auth_user_id:actor.authUserId,business_user_id:actor.businessUserId,session_sha256:hash(sid),postgres_verified:true})
      return {context,page}
    }
    const {page}=await login(f.creator)
    stage='open_exact_report'
    await page.goto(new URL('/reports',origin).href,{waitUntil:'domcontentloaded'})
    await page.getByRole('button',{name:/Chế độ bảng|Table view/i}).click({timeout:20000})
    await expect(page).toHaveURL(/(?:\?|&)reports_view=table(?:&|$)/u)
    await page.getByTestId('reports-search-filter').fill(reportId)
    await page.getByTestId('reports-apply-filters').click()
    const menu=page.locator('[data-testid="report-action-menu-'+reportId+'"]:visible')
    await expect(menu).toHaveCount(1,{timeout:20000})
    await menu.click()
    await page.getByRole('menuitem',{name:/Xem bản đầy đủ|View full/i}).click({timeout:15000})
    const dialog=page.getByRole('dialog')
    await dialog.getByRole('tab',{name:/Insights|Phân tích/i}).click({timeout:15000})
    await expect(dialog.getByTestId('preview-audience-internal-btn')).toBeVisible({timeout:15000})
    const note=dialog.getByTestId('report-note-item-'+noteId)
    const select=version=>dialog.getByTestId('revision-selector-v'+version).click({timeout:20000})
    stage='internal_revision_reads'
    for(const [version,text] of [[originalRevision,noteTextA],[finalRevision,noteTextB]]){
      await select(version)
      await expect(note).toBeVisible({timeout:20000})
      await expect(note.locator('p').filter({hasText:text}).first()).toHaveText(text,{timeout:20000})
      const res=await page.evaluate(async({reportId,version})=>{
        const response=await fetch('/api/reports/revision-snapshots?report_id='+encodeURIComponent(reportId)+'&audience=internal&revision_version='+version,{cache:'no-store'})
        return {status:response.status,data:(await response.json()).data}
      },{reportId,version})
      const pg=persisted.sources.find(s=>s.revision_version===version)
      assert.equal(res.status,200)
      assert.equal(res.data.reportId,reportId)
      assert.deepEqual(res.data.sourceSnapshot,pg.source_snapshot,'D07_NETWORK_INTERNAL_SNAPSHOT_MISMATCH')
      evidence.internal_revision_reads.push({revision:version,http_status:200,note_version:pg.source_snapshot.notes.find(n=>n.noteId===noteId).version,ui_note_exact:true,api_sha256:hash(res.data.sourceSnapshot),pg_sha256:hash(pg.source_snapshot)})
    }
    stage='external_revision_download'
    await dialog.getByTestId('preview-audience-external-btn').click()
    const exportButton=dialog.getByTestId('export-external-report-revision')
    const projection=dialog.getByTestId('report-external-projection-view')
    for(const version of [originalRevision,finalRevision,originalRevision]){
      await select(version)
      await expect(projection).toContainText('v'+version,{timeout:20000})
      await expect(exportButton).toBeEnabled({timeout:20000})
      const pg=persisted.sources.find(s=>s.revision_version===version).external_projection
      const bodyText=await projection.innerText()
      for(const value of privateValues)assert.equal(bodyText.includes(value),false,'D07_EXTERNAL_UI_PRIVATE_VALUE')
      const downloadPromise=page.waitForEvent('download',{timeout:30000})
      const responsePromise=page.waitForResponse(response=>{
        if(new URL(response.url()).pathname!=='/api/reports/export'||response.request().method()!=='POST')return false
        const body=response.request().postDataJSON()
        return body?.kind==='external_revision'&&body.revision_version===version&&body.report_ids?.length===1&&body.report_ids[0]===reportId
      },{timeout:30000})
      await exportButton.click()
      const [download,response]=await Promise.all([downloadPromise,responsePromise])
      assert.equal(response.status(),200)
      assert.equal(await download.failure(),null)
      assert.equal(download.suggestedFilename(),'report_'+reportId+'_external_v'+version+'.xlsx')
      const path=await download.path()
      const bytes=readFileSync(path)
      await download.delete()
      const workbook=new ExcelJS.Workbook()
      await workbook.xlsx.load(bytes)
      assert.equal(workbook.worksheets.length,1)
      const sheet=workbook.getWorksheet('External Revision')
      assert.ok(sheet)
      const expectedHeaders=['Report ID','Revision','Status','Revenue','Orders','Peak Viewers','Average Viewers','GMV','Viewers','Product Clicks','CTR','CVR','Average Order Value','Live Duration Minutes','Dashboard Platform','Approved Summary Version','Approved Operational Summary']
      assert.equal(sheet.actualRowCount,2,'D07_EXTERNAL_EXPORT_ROW_COUNT')
      const headers=expectedHeaders.map((_,i)=>sheet.getRow(1).getCell(i+1).value)
      assert.deepEqual(headers,expectedHeaders,'D07_EXTERNAL_EXPORT_HEADER_MISMATCH')
      assert.equal(sheet.actualColumnCount,expectedHeaders.length)
      const values=Object.fromEntries(headers.map((key,i)=>[key,sheet.getRow(2).getCell(i+1).value]))
      const metrics=pg.metrics
      const expected=[pg.reportId,pg.revisionVersion,pg.status,metrics.revenue,metrics.orders,metrics.peakViewer,metrics.averageViewer,metrics.gmv,metrics.viewers,metrics.productClicks,metrics.ctr,metrics.cvr,metrics.averageOrderValue,metrics.liveDurationMinutes,metrics.dashboardPlatform,pg.operationalSummary?.version??null,pg.operationalSummary?.content??'']
      for(const [i,key] of headers.entries())assert.equal(values[key]??'',expected[i]??'','D07_EXTERNAL_EXPORT_CELL_MISMATCH_'+i)
      for(const value of privateValues)assert.equal(JSON.stringify(values).includes(value),false,'D07_EXTERNAL_EXPORT_PRIVATE_VALUE')
      evidence.downloads.push({revision:version,http_status:response.status(),byte_length:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),semantic_sha256:hash(values),postgres_projection_sha256:hash(pg),private_values_absent:true,matched_cells:headers.length})
    }
    assert.equal(evidence.downloads[0].semantic_sha256,evidence.downloads[2].semantic_sha256,'D07_HISTORICAL_EXPORT_REPLAY_CHANGED')
    stage='negative_export_authorization'
    for(const actor of [f.member,f.other]){
      const {context}=await login(actor)
      const response=await context.request.post(new URL('/api/reports/export',origin).href,{data:{kind:'external_revision',report_ids:[reportId],revision_version:originalRevision}})
      assert.equal(response.status(),403,'D07_MEMBER_EXPORT_NOT_DENIED')
      evidence.negative_authorization.push({role:actor.permission,auth_user_id:actor.authUserId,http_status:response.status()})
      await context.close()
    }
    const anonymous=await browser.newContext()
    const denied=await anonymous.request.post(new URL('/api/reports/export',origin).href,{data:{kind:'external_revision',report_ids:[reportId],revision_version:originalRevision}})
    assert.equal(denied.status(),401,'D07_ANONYMOUS_EXPORT_NOT_DENIED')
    evidence.negative_authorization.push({role:'anonymous',http_status:denied.status()})
    await anonymous.close()
    evidence.status='SCOPED_PASS'
  }catch(error){
    evidence.failure_stage=stage
    evidence.failure_kind=error?.name==='TimeoutError'?'TIMEOUT':error?.name==='AssertionError'?'ASSERTION':'OTHER'
    evidence.failure_code=/^D07_[A-Z0-9_]{1,100}$/u.test(error?.message??'')?error.message:null
  }finally{await browser?.close()}
  return evidence
}

// Independent backend D07 supplement. Uses the existing marked PG17/Auth
// fixture; no browser, provider transport, export download or full D07 claim.
test('D07: saved notes bind preview, report revisions, correction and fresh-session reads', async () => {
  const f = await createTemporalApprovalFixture()
  const { pool, creator, member, other } = f
  let shift, staffingSegment, assignment, shiftDate, baselineBefore, baselineAfter, setupReadback
  let reviewFunctionSecurity, browserExport
  let stage = 'isolated_canonical_shift', reportId, noteId, failure, diagnostic, frozen, originalRevision, finalRevision, freshSession
  const cases = [], operations = [], negatives = [], apiObservations = []
  const rpc = async (actor, name, args) => {
    const result = await actor.client.rpc(name, args)
    operations.push({ rpc: name, actor_id: actor.businessUserId, auth_user_id: actor.authUserId,
      action: args.p_action ?? args.p_event ?? null, expected_version: args.p_expected_version ?? null,
      idempotency_key: args.p_idempotency_key ?? null, sqlstate: result.error?.code ?? null,
      error_code: /^[A-Z0-9_]{3,100}$/u.test(result.error?.message ?? '') ? result.error.message : null,
      response_version: result.data?.revisionVersion ?? result.data?.version_number ?? result.data?.note?.version ?? null,
      replayed: result.data?.replayed ?? null })
    return result
  }
  const readBaseline = async () => (await pool.query(`select
    (select to_jsonb(s) from public.shifts s where s.id=$1) as shift,
    (select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]'::jsonb) from public.workforce_actual_segments a where a.shift_id=$1) as actuals,
    (select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from public.reports r where r.shift_id=$1) as reports,
    (select coalesce(jsonb_agg(to_jsonb(v) order by v.report_id,v.version),'[]'::jsonb) from public.report_revisions v join public.reports r on r.id=v.report_id where r.shift_id=$1) as revisions,
    (select coalesce(jsonb_agg(to_jsonb(x) order by x.report_id,x.revision_version),'[]'::jsonb) from private.rc19_report_revision_sources x join public.reports r on r.id=x.report_id where r.shift_id=$1) as sources`, [f.shift.id])).rows[0]
  const read = async () => reportId ? (await pool.query(`select
    (select to_jsonb(r) from public.reports r where r.id=$1) as report,
    (select coalesce(jsonb_agg(to_jsonb(v) order by v.version),'[]'::jsonb) from public.report_revisions v where v.report_id=$1) as revisions,
    (select coalesce(jsonb_agg(to_jsonb(s) order by s.revision_version),'[]'::jsonb) from private.rc19_report_revision_sources s where s.report_id=$1) as sources,
    (select coalesce(jsonb_agg(to_jsonb(i) order by i.revision_version),'[]'::jsonb) from private.rc19_report_revision_idempotency i where i.report_id=$1) as receipts`, [reportId])).rows[0] : null
  const get = async (actor, audience = 'internal', version) => {
    const handler = createReportRevisionSnapshotHandler({ createClient: () => actor.client, resolveUser: f.resolveUser })
    const request = new Request('http://127.0.0.1/api/reports/revision-snapshots?report_id=' + reportId + '&audience=' + audience + (version === undefined ? '' : '&revision_version=' + version), {
      headers: actor.token ? { Authorization: 'Bearer ' + actor.token } : {},
    })
    const response = await handler.GET(request), body = await response.json()
    apiObservations.push({ path: '/api/reports/revision-snapshots', actor_id: actor.token ? actor.businessUserId : null, auth_user_id: actor.token ? actor.authUserId : null, audience, revision_version: version ?? null, http_status: response.status, response: body })
    return { status: response.status, body }
  }
  const noteTextA = 'Synthetic saved report note ' + randomUUID(), noteTextB = noteTextA + '; author factual correction'
  let noteArgs, saveArgs
  const noteFrom = snapshot => snapshot.notes.filter(n => n.noteId === noteId)
  try {
    const baseline = await readBaseline()
    assert.equal(baseline.actuals.length, 1)
    assert.equal(baseline.actuals[0].review_status, 'approved')
    assert.equal(baseline.reports.length, 1)
    assert.equal(baseline.reports[0].status, 'confirmed')
    baselineBefore = hash(baseline)
    stage = 'review_function_security'
    reviewFunctionSecurity = (await pool.query("select pg_get_userbyid(p.proowner) as owner,p.prosecdef as security_definer,p.proconfig,has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,has_function_privilege('anon',p.oid,'EXECUTE') as anonymous_execute from pg_proc p where p.oid='public.start_report_review(text)'::regprocedure")).rows[0]
    assert.equal(reviewFunctionSecurity.owner, 'postgres')
    assert.equal(reviewFunctionSecurity.security_definer, true)
    assert.ok(reviewFunctionSecurity.proconfig.includes('search_path=""'))
    assert.equal(reviewFunctionSecurity.authenticated_execute, true)
    assert.equal(reviewFunctionSecurity.anonymous_execute, false)
    // The shared fixture already owns a confirmed report. Do not delete,
    // reopen, transfer its submitter or bypass create_report's unique guard.
    // A different past business date also avoids changing cross-parent policy.
    shiftDate = new Date(Date.parse(f.shiftDate + 'T12:00:00+07:00') - 86400000).toISOString().slice(0, 10)
    const brand = ok(await f.service.from('brands').select('name').eq('id', f.brandId).single(), 'REPORT_FIXTURE_BRAND')
    const platform = ok(await f.service.from('platforms').select('name').eq('id', f.platformId).single(), 'REPORT_FIXTURE_PLATFORM')
    const parsed = normalizeScheduleImportResult(parseScheduleRows([{
      Date: shiftDate, Time: '00:00 - 23:59', Brand: brand.name, Platform: platform.name,
      'Shift title': 'Independent report-note ' + f.marker, 'Execution Source': 'Internal',
      Host: '', Support: '', Technical: 'K01: Synthetic technical worker', 'Host count': 0, 'Support count': 0, 'Technical count': 1,
      custom_fields: { 'Khung nhân sự': 'K01 07:00 - 09:00 H0 T0 KT1', 'Số khung': '1' },
    }], { brands: new Map([[brand.name, f.brandId]]), platforms: new Map([[platform.name, f.platformId]]), campaigns: new Map() }))
    assert.deepEqual(parsed.errors, [])
    assert.equal(parsed.validShifts.length, 1)
    stage = 'canonical_repository_create'
    const repository = createSupabaseShiftRepository(creator.client)
    shift = await repository.create(parsed.validShifts[0])
    stage = 'canonical_agency_fixture'
    seedTemporalAgencyFixture({ databaseContainer: f.databaseContainer, marker: f.marker, shiftId: shift.id, brandId: f.brandId, shiftDate,
      actorIds: [f.leader.businessUserId, member.businessUserId, other.businessUserId] })
    stage = 'canonical_segment_readback'
    const segments = (await pool.query('select id,start_at,end_at from public.shift_staffing_segments where shift_id=$1', [shift.id])).rows
    assert.equal(segments.length, 1)
    staffingSegment = segments[0]
    assert.equal(Date.parse(staffingSegment.start_at), Date.parse(shiftDate + 'T07:00:00+07:00'))
    assert.equal(Date.parse(staffingSegment.end_at), Date.parse(shiftDate + 'T09:00:00+07:00'))
    setupReadback = (await pool.query(`select id,date,start_at,end_at,status,version,registration_locked,required_technical_count,authoritative_agency_id from public.shifts where id=$1`, [shift.id])).rows[0]
    const version = setupReadback.version
    stage = 'canonical_manual_assignment'
    assignment = ok(await rpc(creator, 'manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id, p_user_id: member.businessUserId, p_role: 'technical', p_staffing_segment_id: staffingSegment.id,
      p_notes: 'Isolated saved-note/report actor assignment', p_expected_version: version,
    }), 'REPORT_FIXTURE_ASSIGNMENT')
    const registration = (await pool.query('select id,user_id,staffing_segment_id,status from public.shift_registrations where id=$1', [assignment.id])).rows[0]
    assert.equal(registration.user_id, member.businessUserId)
    assert.equal(registration.staffing_segment_id, staffingSegment.id)
    assert.equal(registration.status, 'manually_assigned')
    stage = 'canonical_completed_lifecycle'
    let current = await repository.getById(shift.id)
    for (const status of ['preparing', 'live', 'completed']) {
      current = await repository.update(shift.id, { status }, false, current.version)
      assert.equal(current.status, status)
    }
    assert.equal((await pool.query('select count(*)::integer as count from public.reports where shift_id=$1', [shift.id])).rows[0].count, 0)
    stage = 'saved_note'
    noteArgs = { p_action: 'save_draft', p_note_id: null, p_expected_version: null, p_idempotency_key: randomUUID(),
      p_shift_id: shift.id, p_business_date: shiftDate, p_category: 'normal', p_note: noteTextA,
      p_actual_event_time: new Date(Date.parse(staffingSegment.start_at) + 600000).toISOString(),
      p_affected_role: 'technical', p_affected_user_id: member.businessUserId,
      p_staffing_segment_id: staffingSegment.id, p_canonical_incident_id: null }
    const note = ok(await rpc(member, 'mutate_shift_operational_note_v1', noteArgs), 'REPORT_NOTE_SAVE')
    noteId = note.note.id
    stage = 'member_report_create'
    const report = ok(await rpc(member, 'create_report', { p_data: { shift_id: shift.id, dashboard_platform: 'other', revenue: 12300, orders: 3 } }), 'REPORT_CREATE')
    reportId = report.id
    let persisted = await read()
    assert.equal(persisted.report.submitted_by, member.businessUserId)
    assert.equal(persisted.report.version_number, 1)
    assert.equal(persisted.revisions.length, 1)
    stage = 'saved_note_preview'
    const preview = await get(creator)
    assert.equal(preview.status, 200, 'REPORT_NOTE_PREVIEW_HTTP')
    assert.equal(preview.body.data.reportId, reportId)
    assert.equal(preview.body.data.shiftId, shift.id)
    const previewNotes = noteFrom(preview.body.data.sourceSnapshot)
    assert.equal(previewNotes.length, 1)
    assert.equal(previewNotes[0].version, 1)
    assert.equal(previewNotes[0].note, noteTextA)
    assert.equal(previewNotes[0].staffingSegmentId, staffingSegment.id)
    assert.equal(previewNotes[0].authorId, member.businessUserId)
    stage = 'same_key_save_and_review'
    saveArgs = { p_report_id: reportId, p_patch: { revenue: 12400 }, p_expected_version: 1,
      p_reason: 'Member saves report before authorized review', p_event: 'save', p_idempotency_key: randomUUID() }
    const saved = await Promise.all([rpc(member, 'update_report_with_revision_snapshot_v1', saveArgs), rpc(member, 'update_report_with_revision_snapshot_v1', saveArgs)])
    const savedData = saved.map(r => ok(r, 'REPORT_NOTE_SAME_KEY_SAVE'))
    assert.deepEqual(savedData.map(r => r.replayed).sort(), [false, true])
    assert.ok(savedData.every(r => r.revisionVersion === 2 && r.revisionId === savedData[0].revisionId))
    persisted = await read()
    assert.equal(persisted.revisions.length, 2)
    assert.equal(persisted.receipts.length, 1)
    const beforeMemberReview = await read()
    const memberReview = await rpc(member, 'start_report_review', { p_report_id: reportId })
    assert.equal(memberReview.error?.code, '42501')
    assert.deepEqual(await read(), beforeMemberReview, 'MEMBER_REVIEW_MUTATED_REPORT')
    negatives.push({ id: 'MEMBER_START_REVIEW_DENIAL', sqlstate: memberReview.error.code, postgres_unchanged: true })
    const inReview = ok(await rpc(creator, 'start_report_review', { p_report_id: reportId }), 'REPORT_START_REVIEW')
    assert.equal(inReview.status, 'in_review')
    const reviewReadback = await read()
    assert.equal(reviewReadback.report.version_number, 3)
    assert.equal(inReview.version_number, reviewReadback.report.version_number, 'REVIEW_RPC_PERSISTED_VERSION_MISMATCH')
    assert.equal(inReview.version_number, 3)
    const confirm = { p_report_id: reportId, p_patch: { status: 'confirmed', metrics_confirmed: true,
      confirmed_at: new Date().toISOString(), confirmed_by: creator.businessUserId }, p_expected_version: 3,
      p_reason: 'Admin confirms initial saved-note report', p_event: 'confirm', p_idempotency_key: randomUUID() }
    const confirmed = ok(await rpc(creator, 'update_report_with_revision_snapshot_v1', confirm), 'REPORT_CONFIRM')
    assert.equal(confirmed.revisionVersion, 4)
    originalRevision = confirmed.revisionVersion
    frozen = await read()
    assert.equal(frozen.report.status, 'confirmed')
    assert.equal(frozen.sources.length, 4)
    assert.ok(frozen.sources.every(s => noteFrom(s.source_snapshot).length === 1 && noteFrom(s.source_snapshot)[0].version === 1 && noteFrom(s.source_snapshot)[0].note === noteTextA))
    cases.push({ id: 'REPORT-NOTE-PREVIEW-SUBMIT', status: 'PASS', report_id: reportId, note_id: noteId,
      note_version: 1, report_revision: originalRevision, same_key_receipts: 1, postgres_readback_sha256: hash(frozen) })
    stage = 'later_note_correction'
    const corrected = ok(await rpc(member, 'mutate_shift_operational_note_v1', { ...noteArgs, p_note_id: noteId, p_expected_version: 1, p_note: noteTextB, p_idempotency_key: randomUUID() }), 'REPORT_NOTE_CORRECTION')
    assert.equal(corrected.note.version, 2)
    assert.deepEqual(await read(), frozen, 'NOTE_EDIT_REWROTE_PRIOR_REPORT_SNAPSHOT')
    const livePreview = await get(creator)
    assert.equal(livePreview.status, 200)
    assert.equal(noteFrom(livePreview.body.data.sourceSnapshot)[0].version, 2)
    assert.equal(noteFrom(livePreview.body.data.sourceSnapshot)[0].note, noteTextB)
    const locked = await rpc(creator, 'update_report_with_revision_snapshot_v1', { ...saveArgs, p_expected_version: 4, p_idempotency_key: randomUUID() })
    assert.equal(locked.error?.code, 'P0001')
    assert.equal(locked.error?.message, 'REPORT_CONFIRMED')
    assert.deepEqual(await read(), frozen)
    negatives.push({ id: 'CONFIRMED_EDIT_DENIAL', sqlstate: locked.error.code, error_code: locked.error.message, postgres_unchanged: true })
    stage = 'authorized_reopen_and_reconfirm'
    const reopened = ok(await rpc(creator, 'update_report_with_revision_snapshot_v1', {
      p_report_id: reportId, p_patch: { status: 'reopened', metrics_confirmed: false }, p_expected_version: 4,
      p_reason: 'Admin reopens to capture factual correction', p_event: 'reopen', p_idempotency_key: randomUUID(),
    }), 'REPORT_REOPEN')
    assert.equal(reopened.revisionVersion, 5)
    const reconfirmed = ok(await rpc(creator, 'update_report_with_revision_snapshot_v1', {
      ...confirm, p_expected_version: 5, p_reason: 'Admin confirms corrected source snapshot', p_idempotency_key: randomUUID(),
    }), 'REPORT_RECONFIRM')
    assert.equal(reconfirmed.revisionVersion, 6)
    finalRevision = reconfirmed.revisionVersion
    persisted = await read()
    assert.deepEqual(persisted.sources.slice(0, 4), frozen.sources)
    assert.deepEqual(persisted.revisions.slice(0, 4), frozen.revisions)
    assert.equal(noteFrom(persisted.sources[5].source_snapshot)[0].version, 2)
    assert.equal(noteFrom(persisted.sources[5].source_snapshot)[0].note, noteTextB)
    assert.equal(persisted.receipts.length, 4)
    cases.push({ id: 'REPORT-NOTE-CORRECTION-IMMUTABILITY', status: 'PASS', original_revision: originalRevision, corrected_revision: finalRevision,
      original_sources_sha256: hash(frozen.sources), retained_sources_sha256: hash(persisted.sources.slice(0, 4)), postgres_readback_sha256: hash(persisted) })
    stage = 'fresh_gotrue_revision_read_and_privacy'
    const link = await f.service.auth.admin.generateLink({ type: 'magiclink', email: creator.email })
    assert.ifError(link.error)
    const client = createClient(process.env.RC19_W4_RUNTIME_URL, process.env.RC19_W4_RUNTIME_ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } })
    const signed = await client.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'magiclink' })
    assert.ifError(signed.error)
    const verified = await client.auth.getUser()
    assert.ifError(verified.error)
    assert.equal(verified.data.user.id, creator.authUserId)
    const sessionId = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).session_id
    const oldSessionId = sessionId(creator.token), newSessionId = sessionId(signed.data.session.access_token)
    assert.notEqual(oldSessionId, newSessionId)
    const sessionRows = (await pool.query('select id,user_id from auth.sessions where id=any($1::uuid[]) order by id', [[oldSessionId, newSessionId]])).rows
    assert.equal(sessionRows.length, 2)
    assert.ok(sessionRows.every(r => r.user_id === creator.authUserId))
    const fresh = { ...creator, client, token: signed.data.session.access_token }
    const oldView = await get(fresh, 'internal', originalRevision), newView = await get(fresh, 'internal', finalRevision)
    assert.equal(oldView.status, 200)
    assert.equal(newView.status, 200)
    assert.equal(oldView.body.data.revisionId, persisted.sources[3].report_revision_id)
    assert.deepEqual(oldView.body.data.sourceSnapshot, frozen.sources[3].source_snapshot)
    assert.deepEqual(newView.body.data.sourceSnapshot, persisted.sources[5].source_snapshot)
    const external = await get(fresh, 'external', originalRevision)
    assert.equal(external.status, 200)
    assert.deepEqual(external.body.data.externalProjection, frozen.sources[3].external_projection)
    const externalBytes = JSON.stringify(external.body.data)
    for (const privateValue of [noteId, noteTextA, noteTextB, member.businessUserId, staffingSegment.id]) assert.equal(externalBytes.includes(privateValue), false, 'REPORT_EXTERNAL_PERSONNEL_LEAK')
    const memberInternal = await get(member), wrongMember = await get(other, 'external'), anonymous = await get({ ...creator, token: null })
    assert.equal(memberInternal.status, 403)
    assert.equal(wrongMember.status, 404)
    assert.equal(anonymous.status, 401)
    negatives.push({ id: 'MEMBER_INTERNAL_SNAPSHOT_DENIAL', http_status: memberInternal.status },
      { id: 'UNASSIGNED_MEMBER_READ_DENIAL', http_status: wrongMember.status }, { id: 'ANONYMOUS_READ_DENIAL', http_status: anonymous.status })
    stage = 'receipt_and_version_negative_assertions'
    const replay = ok(await rpc(member, 'update_report_with_revision_snapshot_v1', saveArgs), 'REPORT_SAVE_REPLAY')
    assert.equal(replay.replayed, true)
    assert.equal(replay.revisionVersion, 2)
    const changed = await rpc(member, 'update_report_with_revision_snapshot_v1', { ...saveArgs, p_patch: { revenue: 99999 } })
    assert.equal(changed.error?.code, '22023')
    assert.equal(changed.error?.message, 'REPORT_IDEMPOTENCY_CONFLICT')
    const wrong = await rpc(other, 'update_report_with_revision_snapshot_v1', { ...saveArgs, p_expected_version: 6, p_idempotency_key: randomUUID() })
    assert.equal(wrong.error?.code, '42501')
    const stale = await rpc(creator, 'update_report_with_revision_snapshot_v1', { ...confirm, p_expected_version: 5, p_idempotency_key: randomUUID() })
    assert.equal(stale.error?.code, 'P0001')
    assert.equal(stale.error?.message, 'REPORT_VERSION_CONFLICT')
    assert.deepEqual(await read(), persisted, 'REPORT_NEGATIVES_OR_REPLAY_MUTATED_HISTORY')
    negatives.push({ id: 'CHANGED_PAYLOAD_SAME_KEY', sqlstate: changed.error.code, postgres_unchanged: true },
      { id: 'WRONG_ACTOR_WRITE_DENIAL', sqlstate: wrong.error.code, postgres_unchanged: true },
      { id: 'STALE_VERSION_DENIAL', sqlstate: stale.error.code, error_code: stale.error.message, postgres_unchanged: true })
    freshSession = { actor_id: creator.businessUserId, auth_user_id: creator.authUserId, old_session_sha256: hash(oldSessionId), new_session_sha256: hash(newSessionId),
      postgres_session_readback: sessionRows.map(r => ({ session_sha256: hash(r.id), user_id: r.user_id })),
      original_revision_id: oldView.body.data.revisionId, corrected_revision_id: newView.body.data.revisionId,
      original_api_snapshot_sha256: hash(oldView.body.data.sourceSnapshot), original_pg_snapshot_sha256: hash(frozen.sources[3].source_snapshot),
      corrected_api_snapshot_sha256: hash(newView.body.data.sourceSnapshot), corrected_pg_snapshot_sha256: hash(persisted.sources[5].source_snapshot),
      external_personnel_data_absent: true, handler_transport: 'in_process_real_handler_real_GoTrue_PostgREST' }
    if (process.env.RC19_W4_REPORT_NOTE_BROWSER_EXPORT === 'true') {
      stage='authenticated_browser_export'
      browserExport=await runReportNoteBrowserExport({f,reportId,noteId,noteTextA,noteTextB,segmentId:staffingSegment.id,originalRevision,finalRevision,persisted})
      assert.equal(browserExport.status,'SCOPED_PASS','D07_BROWSER_EXPORT_FAILED')
      assert.deepEqual(await read(),persisted,'D07_BROWSER_EXPORT_MUTATED_REPORT_HISTORY')
    }
    baselineAfter = hash(await readBaseline())
    assert.equal(baselineAfter, baselineBefore, 'REPORT_PROBE_MUTATED_EXISTING_FIXTURE')
    cases.push({ id: 'REPORT-NOTE-RELOGIN-REPLAY-PRIVACY', status: 'PASS', original_revision: originalRevision, corrected_revision: finalRevision,
      receipt_count: persisted.receipts.length, revision_count: persisted.revisions.length, source_count: persisted.sources.length, postgres_unchanged: true })
  } catch (error) {
    failure = error
    diagnostic = { code: /^[A-Z0-9_]{3,100}$/u.test(error?.code ?? '') ? error.code : null,
      assertion_code: /^[A-Z0-9_]{3,100}$/u.test(error?.message ?? '') ? error.message : null,
      wrapped_rpc_code: /^(REPORT_[A-Z_]+:[A-Z0-9]{5})$/u.exec(error?.actual?.message ?? '')?.[1] ?? null,
      expected: typeof error?.expected === 'number' ? error.expected : null, actual: typeof error?.actual === 'number' ? error.actual : null }
    console.error('REPORT_NOTE_FAILURE_STAGE=' + stage)
    throw error
  } finally {
    const persisted = await read()
    if (baselineBefore && !baselineAfter) baselineAfter = hash(await readBaseline())
    mkdirSync(f.evidenceDir, { recursive: true })
    writeFileSync(join(f.evidenceDir, 'rc19-w4-report-note-' + f.marker + '.json'), JSON.stringify({
      schema: 'rc19-w4-report-note-snapshots/v1', status: failure ? 'FAIL' : 'SCOPED_PASS', application_sha: f.actualApplicationSha, runtime_marker: f.marker,
      module_sha256: createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex'), fixture_sha256: f.fixture_sha256,
      fixture: { shift_id: shift?.id ?? null, registration_id: assignment?.id ?? null, staffing_segment_id: staffingSegment?.id ?? null, report_id: reportId ?? null, note_id: noteId ?? null },
      setup_readback: setupReadback ?? null, review_function_security: reviewFunctionSecurity ?? null,
      canonical_fixture_before_sha256: baselineBefore ?? null, canonical_fixture_after_sha256: baselineAfter ?? null,
      cases, operations, negatives, api_observations: apiObservations, fresh_session: freshSession ?? null, failure_stage: failure ? stage : null, diagnostic: diagnostic ?? null,
      postgres_readback: persisted, original_revision: originalRevision ?? null, final_revision: finalRevision ?? null,
      original_source_fingerprint: frozen ? hash(frozen.sources) : null, original_source_fingerprint_after: frozen && persisted ? hash(persisted.sources.slice(0, frozen.sources.length)) : null,
      browser_executed: Boolean(browserExport?.actors?.length), export_download_executed: browserExport?.downloads?.length===3,
      browser_export: browserExport??null, full_D07: false, full_06_03: false, credentials_included: false,
    }, null, 2) + '\n', { flag: 'wx' })
    await pool.end()
  }
})
