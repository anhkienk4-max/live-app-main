import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createTemporalApprovalFixture } from './rc19-w4-temporal-approval-fixture.mjs'
import { seedTemporalAgencyFixture } from './rc19-w4-temporal-agency-fixture.mjs'
import { createSupabaseShiftRepository } from '../lib/services/supabaseShiftService.ts'
import { parseScheduleRows } from '../lib/utils/excelUtils.ts'
import { normalizeScheduleImportResult } from '../lib/utils/scheduleImportPreview.ts'

const digest = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex')
const moduleSha256 = digest(readFileSync(new URL(import.meta.url), 'utf8'))
const ok = (result, code) => {
  assert.ifError(result.error && new Error(code + ':' + result.error.code))
  assert.ok(result.data, code + ':EMPTY')
  return result.data
}

async function raceWithPostgresBarrier(fixture, table, id, invoke, keys) {
  assert.ok(['shift_registrations', 'swap_requests'].includes(table))
  assert.match(id, /^[A-Za-z0-9_-]+$/u)
  assert.match(fixture.databaseContainer, /^supabase_db_rc19-w4-\d+-\d+$/u)
  assert.match(fixture.marker, /^RC19_W4_APPLICATION_\d+_\d+$/u)
  // The administrative transaction only holds an existing fixture row. All
  // business mutations still arrive through their actual GoTrue sessions.
  const child = spawn('docker', ['exec', '-i', fixture.databaseContainer, 'psql', '-X', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], { stdio: ['pipe', 'pipe', 'pipe'] })
  let ready = false, output = '', resolveReady, rejectReady
  const readiness = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
  const timeout = setTimeout(() => rejectReady(new Error('DISTINCT_BARRIER_TIMEOUT')), 10000)
  child.stdout.on('data', data => { output += data.toString(); if (output.includes('DISTINCT_BARRIER_READY')) { ready = true; resolveReady() } })
  // Do not expose raw administrative output or authentication material.
  child.stderr.on('data', () => {})
  child.on('error', () => rejectReady(new Error('DISTINCT_BARRIER_PROCESS_FAILED')))
  const closed = new Promise(resolve => child.on('close', code => { if (!ready) rejectReady(new Error('DISTINCT_BARRIER_SETUP_FAILED')); resolve(code) }))
  let pending = []
  try {
    child.stdin.write(`BEGIN; DO $$ BEGIN IF current_database()<>'postgres' OR current_setting('server_version_num')::integer/10000<>17 OR NOT EXISTS (SELECT 1 FROM public.rc19_w4_application_runtime_probe WHERE marker='${fixture.marker}') THEN RAISE EXCEPTION 'DISTINCT_UNMARKED_RUNTIME'; END IF; END $$;
SELECT id FROM public.${table} WHERE id='${id}' FOR UPDATE;
\\echo DISTINCT_BARRIER_READY
`)
    await readiness
    clearTimeout(timeout)
    // PostgREST builders are lazy thenables; start both before polling locks.
    pending = keys.map(key => Promise.resolve(invoke(key)))
    let waiters = 0
    const deadline = Date.now() + 4000
    do {
      waiters = (await fixture.pool.query("select count(*)::integer as count from pg_stat_activity where pid<>pg_backend_pid() and datname=current_database() and state='active' and wait_event_type='Lock' and query like '%shift_swap_operation_v1%'")).rows[0].count
      if (waiters >= 2) break
      await new Promise(resolve => setTimeout(resolve, 50))
    } while (Date.now() < deadline)
    child.stdin.end('COMMIT;\n')
    assert.equal(await closed, 0, 'DISTINCT_BARRIER_RELEASE_FAILED')
    return { results: await Promise.all(pending), postgres_waiting_requests: waiters }
  } finally {
    clearTimeout(timeout)
    if (!child.stdin.destroyed && !child.stdin.writableEnded) child.stdin.end('ROLLBACK;\n')
    await Promise.allSettled(pending)
    await closed
  }
}

// Complements same-UUID retry evidence with competing NEW operation keys.
// Reuses the canonical marked Auth/Agency/PG17 fixture, never a mock actor,
// alternate database, new provider, shifted clock or salary-history seed.
test('RC19 W4: distinct-key CREATE and approval races commit one operation', async () => {
  let fixture, stage = 'canonical_fixture', failure
  const cases = [], observed = {}
  try {
    fixture = await createTemporalApprovalFixture()
    const { pool, service, creator, administrator, leader, member, other, marker, brandId, platformId, databaseContainer } = fixture
    const actors = [creator, administrator, leader, member, other]
    const identities = (await pool.query('select id,auth_user_id,system_permission from public.business_users where id=any($1::text[]) order by id', [actors.map(a => a.businessUserId)])).rows
    assert.deepEqual(identities, actors.map(a => ({ id: a.businessUserId, auth_user_id: a.authUserId, system_permission: a.permission })).sort((a, b) => a.id.localeCompare(b.id)))
    const clock = (await pool.query('select clock_timestamp() as instant')).rows[0].instant
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date(Date.parse(clock) + 86400000)).map(p => [p.type, p.value]))
    const date = parts.year + '-' + parts.month + '-' + parts.day
    const brand = ok(await service.from('brands').select('name').eq('id', brandId).single(), 'DISTINCT_BRAND')
    const platform = ok(await service.from('platforms').select('name').eq('id', platformId).single(), 'DISTINCT_PLATFORM')
    const parsed = normalizeScheduleImportResult(parseScheduleRows([{
      Date: date, Time: '07:00 - 08:00', Brand: brand.name, Platform: platform.name,
      'Shift title': 'Distinct-key concurrency ' + marker, 'Execution Source': 'Internal',
      Host: '', Support: '', Technical: '', 'Host count': 0, 'Support count': 0, 'Technical count': 1,
      custom_fields: { 'Khung nhân sự': 'K01 07:00 - 08:00 H0 T0 KT1', 'Số khung': '1' },
    }], { brands: new Map([[brand.name, brandId]]), platforms: new Map([[platform.name, platformId]]), campaigns: new Map() }))
    assert.deepEqual(parsed.errors, [], 'DISTINCT_CANONICAL_PARSE')
    assert.equal(parsed.validShifts.length, 1)
    const shift = await createSupabaseShiftRepository(creator.client).create(parsed.validShifts[0])
    const agencyId = seedTemporalAgencyFixture({ databaseContainer, marker, shiftId: shift.id, brandId, shiftDate: date,
      actorIds: [leader.businessUserId, member.businessUserId, other.businessUserId] })
    const segments = (await pool.query('select id,segment_index,start_at,end_at from public.shift_staffing_segments where shift_id=$1', [shift.id])).rows
    assert.equal(segments.length, 1)
    assert.equal(segments[0].segment_index, 1)
    assert.ok(Date.parse(segments[0].start_at) - Date.parse(clock) > 2 * 3600000, 'DISTINCT_REAL_LEAD_TIME')
    const version = (await pool.query('select version from public.shifts where id=$1', [shift.id])).rows[0].version
    const assignment = ok(await creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id, p_user_id: member.businessUserId, p_role: 'technical', p_staffing_segment_id: segments[0].id,
      p_notes: 'Canonical source for distinct-key race', p_expected_version: version,
    }).single(), 'DISTINCT_ASSIGN')
    const history = async () => (await pool.query(`select
      (select to_jsonb(a) from public.workforce_actual_segments a where a.id=$1) as approved_actual,
      (select jsonb_agg(to_jsonb(e) order by e.id) from public.self_attendance_events e where e.shift_id=$2) as attendance,
      (select jsonb_agg(to_jsonb(p) order by p.id) from public.self_attendance_photo_evidence p where p.shift_id=$2) as photos`,
    [fixture.actualId, fixture.shift.id])).rows[0]
    const beforeHistory = await history()
    assert.equal(beforeHistory.approved_actual.review_status, 'approved')
    assert.equal((Date.parse(beforeHistory.approved_actual.actual_end_at) - Date.parse(beforeHistory.approved_actual.actual_start_at)) / 1000, 7200)
    const snapshot = async () => (await pool.query(`select
      (select jsonb_agg(to_jsonb(r) order by r.id) from public.shift_registrations r where r.shift_id=$1) as registrations,
      (select coalesce(jsonb_agg(to_jsonb(q) order by q.id),'[]'::jsonb) from public.swap_requests q where q.source_shift_id=$1) as requests,
      (select coalesce(jsonb_agg(to_jsonb(r) order by r.actor_id,r.idempotency_key),'[]'::jsonb) from private.rc19_swap_operation_receipts r where r.response->>'source_shift_id'=$1) as receipts,
      (select count(*)::integer from public.self_attendance_events e where e.shift_id=$1) as attendance_count,
      (select count(*)::integer from public.workforce_actual_segments a where a.shift_id=$1) as actual_count,
      (select count(*)::integer from public.workforce_payroll_lines l join public.workforce_actual_segments a on a.id=l.segment_id where a.shift_id=$1) as payroll_count`, [shift.id])).rows[0]
    let context
    const run = async (id, action) => {
      try { cases.push({ id, status: 'PASS', ...await action() }) }
      catch (error) {
        failure ??= error
        cases.push({ id, status: 'FAIL', failure_stage: stage,
          safe_error_code: String(error?.message ?? '').match(/DISTINCT_[A-Z_]{3,100}(?::[A-Z0-9_]{3,100})?/u)?.[0] ?? 'DISTINCT_ASSERTION_FAILED',
          observed: observed[id] ?? null })
      }
    }
    await run('SWAP-DISTINCT-CREATE-RACE', async () => {
      stage = 'distinct_create_keys'
      const keys = [randomUUID(), randomUUID()]
      const payload = { source_registration_id: assignment.id, mode: 'replacement', target_shift_id: null,
        replacement_staff_id: other.businessUserId, counterpart_registration_id: null,
        reason: 'Two new keys for one exact active assignment', notes: 'One operation may commit' }
      const before = await snapshot()
      const race = await raceWithPostgresBarrier(fixture, 'shift_registrations', assignment.id, key => member.client.rpc('shift_swap_operation_v1', {
        p_action: 'create', p_request_id: null, p_payload: payload, p_idempotency_key: key,
      }).single(), keys)
      const { results } = race
      const after = await snapshot()
      observed['SWAP-DISTINCT-CREATE-RACE'] = { postgres_waiting_requests: race.postgres_waiting_requests, sqlstates: results.map(r => r.error?.code ?? null), postgres_readback: after }
      assert.equal(race.postgres_waiting_requests, 2, 'DISTINCT_CREATE_CONCURRENCY_NOT_PROVEN')
      assert.equal(results.filter(r => !r.error).length, 1, 'DISTINCT_CREATE_WINNERS')
      const winnerIndex = results.findIndex(r => !r.error), loserIndex = 1 - winnerIndex
      assert.equal(results[loserIndex].error?.code, '23505', 'DISTINCT_CREATE_DUPLICATE_SQLSTATE')
      assert.equal(results[loserIndex].error?.message, 'DUPLICATE_ACTIVE_SWAP', 'DISTINCT_CREATE_DUPLICATE_MESSAGE')
      assert.equal(before.requests.length, 0); assert.equal(before.receipts.length, 0)
      assert.equal(after.requests.length, 1); assert.equal(after.receipts.length, 1)
      assert.equal(after.requests[0].id, results[winnerIndex].data.id)
      assert.equal(after.requests[0].status, 'pending')
      assert.equal(after.requests[0].source_registration_id, assignment.id)
      assert.equal(after.receipts[0].actor_id, member.businessUserId)
      assert.equal(after.receipts[0].idempotency_key, keys[winnerIndex])
      assert.deepEqual(after.receipts[0].request_payload, payload)
      assert.deepEqual(after.receipts[0].response, results[winnerIndex].data)
      assert.deepEqual(after.registrations, before.registrations)
      context = { requested: results[winnerIndex].data }
      return { actor_id: member.businessUserId, request_id: context.requested.id, keys, winner_key: keys[winnerIndex], loser_sqlstate: results[loserIndex].error.code,
        postgres_waiting_requests: race.postgres_waiting_requests,
        expected: { committed_requests: 1, receipts: 1 }, actual: { committed_requests: after.requests.length, receipts: after.receipts.length },
        before_sha256: digest(before), after_sha256: digest(after), postgres_readback: after }
    })
    if (!context) cases.push({ id: 'SWAP-DISTINCT-APPROVAL-RACE', status: 'BLOCKED', reason: 'CREATE_RACE_PREREQUISITE_FAILED' })
    else await run('SWAP-DISTINCT-APPROVAL-RACE', async () => {
      stage = 'accept_then_distinct_approval_keys'
      const accepted = ok(await other.client.rpc('shift_swap_operation_v1', {
        p_action: 'accept', p_request_id: context.requested.id, p_payload: { expected_version: context.requested.version, notes: 'Accept one canonical request' },
        p_idempotency_key: randomUUID(),
      }).single(), 'DISTINCT_ACCEPT')
      const keys = [randomUUID(), randomUUID()], payload = { expected_version: accepted.version, notes: 'Two new approval keys on one accepted version' }
      const before = await snapshot()
      const args = key => ({ p_action: 'approve', p_request_id: accepted.id, p_payload: payload, p_idempotency_key: key })
      const race = await raceWithPostgresBarrier(fixture, 'swap_requests', accepted.id, key => leader.client.rpc('shift_swap_operation_v1', args(key)).single(), keys)
      const { results } = race
      const after = await snapshot()
      observed['SWAP-DISTINCT-APPROVAL-RACE'] = { postgres_waiting_requests: race.postgres_waiting_requests, sqlstates: results.map(r => r.error?.code ?? null), postgres_readback: after }
      assert.equal(race.postgres_waiting_requests, 2, 'DISTINCT_APPROVAL_CONCURRENCY_NOT_PROVEN')
      assert.equal(results.filter(r => !r.error).length, 1, 'DISTINCT_APPROVAL_WINNERS')
      const winnerIndex = results.findIndex(r => !r.error), loserIndex = 1 - winnerIndex
      assert.equal(results[loserIndex].error?.code, 'P0001', 'DISTINCT_APPROVAL_STALE_SQLSTATE')
      assert.equal(results[loserIndex].error?.message, 'STALE_WRITE', 'DISTINCT_APPROVAL_STALE_MESSAGE')
      assert.equal(after.requests.length, 1); assert.equal(after.requests[0].status, 'completed')
      assert.ok(after.requests[0].version > accepted.version)
      assert.equal(after.registrations.length, 2)
      assert.equal(after.registrations.find(r => r.id === assignment.id).status, 'cancelled')
      const recipient = after.registrations.filter(r => r.user_id === other.businessUserId && r.staffing_segment_id === segments[0].id && r.status === 'approved')
      assert.equal(recipient.length, 1)
      assert.equal(after.receipts.length, 3)
      const approvals = after.receipts.filter(r => r.action === 'approve')
      assert.equal(approvals.length, 1); assert.equal(approvals[0].idempotency_key, keys[winnerIndex])
      assert.equal(approvals[0].actor_id, leader.businessUserId)
      assert.equal(approvals[0].request_id, accepted.id)
      assert.deepEqual(approvals[0].request_payload, payload)
      assert.deepEqual(approvals[0].response, results[winnerIndex].data)
      assert.equal(after.attendance_count, 0); assert.equal(after.actual_count, 0); assert.equal(after.payroll_count, 0)
      const replay = ok(await leader.client.rpc('shift_swap_operation_v1', args(keys[winnerIndex])).single(), 'DISTINCT_WINNER_REPLAY')
      assert.deepEqual(replay, results[winnerIndex].data)
      assert.deepEqual(await snapshot(), after, 'DISTINCT_REPLAY_MUTATION')
      assert.deepEqual(await history(), beforeHistory, 'DISTINCT_APPROVED_HISTORY_MUTATED')
      return { actor_id: leader.businessUserId, request_id: accepted.id, expected_version: accepted.version, keys, winner_key: keys[winnerIndex], loser_sqlstate: results[loserIndex].error.code,
        postgres_waiting_requests: race.postgres_waiting_requests,
        expected: { approval_receipts: 1, active_recipients: 1, all_receipts: 3 }, actual: { approval_receipts: approvals.length, active_recipients: recipient.length, all_receipts: after.receipts.length },
        before_sha256: digest(before), after_sha256: digest(after), approved_history_before_sha256: digest(beforeHistory), approved_history_after_sha256: digest(await history()), postgres_readback: after }
    })
    mkdirSync(fixture.evidenceDir, { recursive: true })
    writeFileSync(join(fixture.evidenceDir, 'rc19-w4-pass-swap-distinct-' + marker + '.json'), JSON.stringify({
      schema: 'rc19-w4-pass-swap-distinct-keys/v1', status: failure ? 'FAIL' : 'PASS',
      application_sha: fixture.actualApplicationSha, module_sha256: moduleSha256, fixture_sha256: fixture.fixture_sha256,
      runtime_marker: marker, actor_postgres_readback: identities,
      fixture: { shift_id: shift.id, source_assignment_id: assignment.id, segment_id: segments[0].id, agency_id: agencyId, brand_id: brandId }, cases,
      scope: 'Actual distinct-key GoTrue races and fresh independent PG17 readbacks; canonical helper historical photos are synthetic setup, not G11 or locked-history acceptance',
      full_06_04: false, expiry: 'POLICY_PENDING', credentials_included: false,
    }, null, 2) + '\n', { flag: 'wx' })
    if (failure) throw failure
  } catch (error) { console.error('SWAP_DISTINCT_FAILURE_STAGE=' + stage); throw error }
  finally { await fixture?.pool.end() }
})
