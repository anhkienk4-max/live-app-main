import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { createTemporalApprovalFixture } from './rc19-w4-temporal-approval-fixture.mjs'
import { seedTemporalAgencyFixture } from './rc19-w4-temporal-agency-fixture.mjs'
import { createSupabaseShiftRepository } from '../lib/services/supabaseShiftService.ts'
import { createSupabaseSwapRequestRepository } from '../lib/services/supabaseSwapRequestService.ts'
import { parseScheduleRows } from '../lib/utils/excelUtils.ts'
import { normalizeScheduleImportResult } from '../lib/utils/scheduleImportPreview.ts'
import { recoveryShiftSchedule } from '../scripts/rc19-w4-swap-recovery-fixture.mjs'

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const ok = (result, label) => {
  assert.ifError(result.error && new Error(label + ':' + result.error.code))
  assert.ok(result.data, label + ':EMPTY')
  return result.data
}

// This is a bounded post-receipt contract test, NOT historical migration or
// deployed rollback acceptance. The existing fixture enforces local PG17,
// exact app SHA, marked DB/PostgREST identity and real GoTrue sessions.
test('RC19 recovery: retired legacy swap calls deny without mutation, receipt client works', async () => {
  let fixture
  try {
    fixture = await createTemporalApprovalFixture({ scenario: 'recovery_swap' })
  } catch (error) {
    const code=typeof error?.code==='string'&&/^[A-Z0-9_]{3,100}$/u.test(error.code)?error.code:'UNKNOWN'
    const message=typeof error?.message==='string'&&/^[A-Z][A-Z0-9_]{2,100}(?::[A-Z0-9_]{3,100})?$/u.test(error.message)?error.message:'UNKNOWN'
    console.error('ROLLBACK_SWAP_FAILURE_STAGE=canonical_fixture')
    console.error('ROLLBACK_SWAP_FIXTURE_CODE='+code+' '+message)
    throw error
  }
  const { service, pool, marker, databaseContainer, creator, member, other, leader, brandId, platformId } = fixture
  const cases = []
  let stage = 'retired_rpc_catalog', failure, currentClient, sessionReplay, fixtureIdentity, retiredPrivileges, lastLegacyObservation, schedule, diagnostic
  try {
    const signatures = [
      'create_shift_swap_request(text,text,text,text,text,text,text)',
      'approve_shift_swap_request(text,text)', 'approve_shift_swap_request(text,text,integer)',
      'respond_shift_swap_request(text,text,text)', 'respond_shift_swap_request(text,text,text,integer)',
      'reject_shift_swap_request(text,text)', 'reject_shift_swap_request(text,text,integer)',
      'cancel_own_shift_swap_request(text,text)', 'cancel_own_shift_swap_request(text,text,integer)',
    ].map(value => 'public.' + value)
    // The shared readback helper accepts IDs only. These function signatures
    // are a closed source constant, validated separately; never widen its guard.
    for (const signature of signatures) assert.match(signature, /^public\.[a-z_]+\((?:text|integer)(?:,(?:text|integer))*\)$/u)
    const signatureArray = 'ARRAY[' + signatures.map(value => "'" + value + "'").join(',') + ']::text[]'
    retiredPrivileges = (await pool.query("select signature,has_function_privilege('authenticated',signature,'EXECUTE') as can_execute from unnest(" + signatureArray + ") signature order by signature")).rows
    assert.equal(retiredPrivileges.length, 9)
    assert.ok(retiredPrivileges.every(row => row.can_execute === false), 'RETIRED_RPC_EXECUTE_REOPENED')
    stage = 'canonical_shift'
    const clock = (await pool.query('select clock_timestamp() as instant')).rows[0].instant
    stage = 'canonical_business_date'
    schedule = recoveryShiftSchedule(clock)
    const date = schedule.business_date
    stage = 'canonical_catalog_names'
    const brandName = ok(await service.from('brands').select('name').eq('id', brandId).single(), 'BRAND').name
    const platformName = ok(await service.from('platforms').select('name').eq('id', platformId).single(), 'PLATFORM').name
    stage = 'canonical_parse_preview'
    const parsed = normalizeScheduleImportResult(parseScheduleRows([{
      Date: date, Time: '07:00 - 08:00', Brand: brandName, Platform: platformName,
      'Shift title': 'Synthetic recovery ' + marker, 'Execution Source': 'Internal',
      Host: '', Support: '', Technical: '', 'Host count': 0, 'Support count': 0, 'Technical count': 1,
      custom_fields: { 'Khung nhân sự': 'K01 07:00 - 08:00 H0 T0 KT1', 'Số khung': '1' },
    }], { brands: new Map([[brandName, brandId]]), platforms: new Map([[platformName, platformId]]), campaigns: new Map() }))
    assert.deepEqual(parsed.errors, [])
    assert.equal(parsed.validShifts.length, 1)
    stage = 'canonical_repository_create'
    const shift = await createSupabaseShiftRepository(creator.client).create(parsed.validShifts[0])
    stage = 'canonical_agency_fixture'
    const agencyId = seedTemporalAgencyFixture({ databaseContainer, marker, shiftId: shift.id, brandId, shiftDate: date,
      actorIds: [leader.businessUserId, member.businessUserId, other.businessUserId] })
    stage = 'canonical_segment_readback'
    const segments = (await pool.query('select id,start_at,end_at from public.shift_staffing_segments where shift_id=$1', [shift.id])).rows
    assert.equal(segments.length, 1)
    assert.equal(Date.parse(segments[0].start_at), Date.parse(schedule.start_at))
    assert.equal(Date.parse(segments[0].end_at), Date.parse(schedule.end_at))
    const memberships = (await pool.query('select business_user_id,agency_id,effective_from,status from private.rc19_business_user_agency_memberships where agency_id=$1 order by business_user_id', [agencyId])).rows
    assert.equal(memberships.length, 3)
    assert.deepEqual(memberships.map(row => row.business_user_id).sort(), [leader.businessUserId, member.businessUserId, other.businessUserId].sort())
    assert.ok(memberships.every(row => row.status === 'active' && Date.parse(row.effective_from) === Date.parse(schedule.membership_effective_from) && Date.parse(row.effective_from) <= Date.parse(clock)))
    assert.ok(Date.parse(segments[0].start_at) - Date.parse(clock) > 2 * 3600000)
    const version = (await pool.query('select version from public.shifts where id=$1', [shift.id])).rows[0].version
    stage = 'canonical_manual_assignment'
    const source = ok(await creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id, p_user_id: member.businessUserId, p_role: 'technical', p_staffing_segment_id: segments[0].id,
      p_notes: 'Recovery contract assignment', p_expected_version: version,
    }).single(), 'ASSIGN')
    const snapshot = async () => (await pool.query(`select
      (select to_jsonb(s) from public.shifts s where s.id=$1) as shift,
      (select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from public.shift_registrations r where r.shift_id=$1) as roster,
      (select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb) from public.swap_requests q where q.source_shift_id=$1) as requests,
      (select coalesce(jsonb_agg(to_jsonb(r) order by r.actor_id,r.idempotency_key),'[]'::jsonb) from private.rc19_swap_operation_receipts r where r.response->>'source_shift_id'=$1) as receipts`,
    [shift.id])).rows[0]
    fixtureIdentity = { shift_id: shift.id, source_registration_id: source.id, staffing_segment_id: segments[0].id, agency_id: agencyId, schedule, memberships }
    const denied = async (actor, rpc, args) => {
      stage = rpc
      const before = await snapshot()
      const result = await actor.client.rpc(rpc, args).single()
      const after = await snapshot()
      lastLegacyObservation = { rpc, actor_id: actor.businessUserId, sqlstate: result.error?.code ?? null, before_sha256: hash(before), after_sha256: hash(after) }
      assert.equal(result.error?.code, '42501', rpc + ':AUTHENTICATED_DENIAL_REQUIRED')
      assert.deepEqual(after, before, rpc + ':DENIED_CALL_MUTATED_STATE')
      cases.push({ rpc, status: 'PASS', actor_id: actor.businessUserId, auth_user_id: actor.authUserId, sqlstate: result.error.code,
        before_sha256: hash(before), after_sha256: hash(after) })
    }
    const reason = 'Synthetic recovery contract'
    await denied(member, 'create_shift_swap_request', { p_source_registration_id: source.id,
      p_mode: 'replacement', p_target_shift_id: null, p_replacement_staff_id: other.businessUserId,
      p_counterpart_registration_id: null, p_reason: reason, p_notes: null })
    const memberRepo = createSupabaseSwapRequestRepository(member.client)
    const otherRepo = createSupabaseSwapRequestRepository(other.client)
    const leaderRepo = createSupabaseSwapRequestRepository(leader.client)
    stage = 'receipt_client_create'
    const request = await memberRepo.create({ sourceRegistrationId: source.id, mode: 'replacement',
      replacementStaffId: other.businessUserId, reason }, randomUUID())
    await denied(member, 'cancel_own_shift_swap_request', { p_request_id: request.id, p_reason: reason, p_expected_version: request.version })
    await denied(other, 'respond_shift_swap_request', { p_request_id: request.id, p_action: 'accept', p_notes: null, p_expected_version: request.version })
    stage = 'receipt_client_accept'
    const accepted = await otherRepo.accept(request.id, undefined, request.version, randomUUID())
    assert.equal(accepted.status, 'accepted')
    await denied(leader, 'reject_shift_swap_request', { p_request_id: request.id, p_notes: reason, p_expected_version: accepted.version })
    await denied(leader, 'approve_shift_swap_request', { p_request_id: request.id, p_notes: null, p_expected_version: accepted.version })
    const key = randomUUID()
    stage = 'receipt_client_approve'
    const completed = await leaderRepo.approve(request.id, undefined, accepted.version, key)
    assert.equal(completed.status, 'completed')
    const after = await snapshot()
    assert.equal(after.requests.length, 1)
    assert.equal(after.requests[0].id, request.id)
    assert.equal(after.requests[0].status, 'completed')
    assert.equal(after.roster.find(r => r.id === source.id).status, 'cancelled')
    assert.equal(after.roster.filter(r => r.user_id === other.businessUserId && r.staffing_segment_id === segments[0].id && r.status === 'approved').length, 1)
    assert.equal(after.receipts.length, 3)
    assert.equal(after.receipts.filter(r => r.idempotency_key === key && r.actor_id === leader.businessUserId).length, 1)
    assert.deepEqual(await leaderRepo.approve(request.id, undefined, accepted.version, key), completed)
    assert.deepEqual(await snapshot(), after)
    currentClient = { status: 'PASS', request_id: request.id, receipt_count: after.receipts.length,
      actor_id: leader.businessUserId, idempotency_key: key, expected_version: accepted.version,
      replay_unchanged: true, readback_sha256: hash(after), postgres_readback: after }
    stage = 'fresh_gotrue_session_replay'
    // Generate and consume an OTP for this synthetic actor only. No email is sent
    // and no credentials, OTP, token or action URL enter the evidence artifact.
    const link = await service.auth.admin.generateLink({ type: 'magiclink', email: leader.email })
    assert.ifError(link.error)
    const tokenHash = link.data.properties?.hashed_token
    assert.ok(tokenHash, 'RECOVERY_OTP_REQUIRED')
    const fresh = createClient(process.env.RC19_W4_RUNTIME_URL, process.env.RC19_W4_RUNTIME_ANON_KEY,
      { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } })
    const signedIn = await fresh.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' })
    assert.ifError(signedIn.error)
    const verified = await fresh.auth.getUser()
    assert.ifError(verified.error)
    assert.equal(verified.data.user.id, leader.authUserId)
    assert.equal(verified.data.user.app_metadata.business_user_id, leader.businessUserId)
    const sessionId = token => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).session_id
    const originalSession = sessionId(leader.token), freshSession = sessionId(signedIn.data.session.access_token)
    assert.notEqual(originalSession, freshSession)
    const sessionRows = (await pool.query('select id,user_id from auth.sessions where id=any($1::uuid[]) order by id', [[originalSession, freshSession]])).rows
    assert.equal(sessionRows.length, 2)
    assert.ok(sessionRows.every(row => row.user_id === leader.authUserId))
    const replay = await createSupabaseSwapRequestRepository(fresh).approve(request.id, undefined, accepted.version, key)
    assert.deepEqual(replay, completed)
    assert.deepEqual(await snapshot(), after, 'FRESH_SESSION_REPLAY_MUTATED_STATE')
    sessionReplay = { status: 'PASS', actor_id: leader.businessUserId, auth_user_id: leader.authUserId,
      original_session_sha256: hash(originalSession), fresh_session_sha256: hash(freshSession),
      postgres_session_readback: sessionRows.map(row => ({ session_sha256: hash(row.id), user_id: row.user_id })),
      receipt_key: key, before_sha256: hash(after), after_sha256: hash(await snapshot()) }
  } catch (error) {
    failure = error
    const safeCode = value => typeof value === 'string' && /^[A-Z0-9_]{3,100}$/u.test(value) ? value : null
    diagnostic = { code: safeCode(error?.code), assertion_code: safeCode(error?.message),
      fixture_code: /\b(TEMPORAL_FIXTURE_[A-Z_]{3,100})\b/u.exec(String(error?.stderr ?? ''))?.[1] ?? null }
    console.error('ROLLBACK_SWAP_FAILURE_STAGE=' + stage)
    throw error
  } finally {
    mkdirSync(fixture.evidenceDir, { recursive: true })
    writeFileSync(join(fixture.evidenceDir, 'rc19-w4-rollback-swap-contract-' + marker + '.json'), JSON.stringify({
      schema: 'rc19-w4-rollback-swap-contract/v1', status: failure ? 'FAIL' : 'SCOPED_PASS',
      application_sha: fixture.actualApplicationSha, runtime_marker: marker,
      module_sha256: createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex'),
      fixture_sha256: fixture.fixture_sha256, schedule_helper_sha256: createHash('sha256').update(readFileSync(new URL('../scripts/rc19-w4-swap-recovery-fixture.mjs', import.meta.url))).digest('hex'), schedule: schedule ?? null, diagnostic: diagnostic ?? null, fixture: fixtureIdentity ?? null,
      failure_stage: failure ? stage : null, safe_error_code: failure ? 'ROLLBACK_SWAP_CASE_FAILED' : null,
      retired_rpc_privileges: retiredPrivileges ?? null, last_legacy_observation: lastLegacyObservation ?? null, legacy_client_source_blob: '5f79e87633b08d17b202ac1ba058ed2e511afed5',
      legacy_denials: cases, current_client: currentClient ?? null, fresh_session_replay: sessionReplay ?? null,
      full_07_07: false, full_06_04: false, expiry: 'POLICY_PENDING', production_authorized: false, credentials_included: false,
    }, null, 2) + '\n', { flag: 'wx' })
    await pool.end()
  }
})
