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

// Independent backend D07 supplement. Uses the existing marked PG17/Auth
// fixture; no browser, provider transport, export download or full D07 claim.
test('D07: saved notes bind preview, report revisions, correction and fresh-session reads', async () => {
  const f = await createTemporalApprovalFixture()
  const { pool, creator, member, other } = f
  let shift, staffingSegment, assignment, shiftDate, baselineBefore, baselineAfter, setupReadback
  let reviewFunctionSecurity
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
      browser_executed: false, export_download_executed: false, full_D07: false, full_06_03: false, credentials_included: false,
    }, null, 2) + '\n', { flag: 'wx' })
    await pool.end()
  }
})
