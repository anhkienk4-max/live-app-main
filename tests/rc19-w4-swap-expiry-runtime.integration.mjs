import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { test } from 'node:test'
import { createTemporalApprovalFixture, apiRequest, responseBody } from './rc19-w4-temporal-approval-fixture.mjs'
import { seedTemporalAgencyFixture } from './rc19-w4-temporal-agency-fixture.mjs'
import { createWorkforcePayrollHandler } from '../lib/server/workforcePayrollHandler.ts'
import { createSupabaseShiftRepository } from '../lib/services/supabaseShiftService.ts'
import { normalizeScheduleImportResult } from '../lib/utils/scheduleImportPreview.ts'
import { parseScheduleRows } from '../lib/utils/excelUtils.ts'

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const exchangeOnly = process.env.RC19_W4_EXPIRY_EXCHANGE_ONLY === 'true'
const digest = createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex')
const ok = (result, code) => {
  assert.ifError(result.error && new Error(code + ':' + result.error.code))
  assert.ok(result.data, code + '_EMPTY')
  return result.data
}
const clock = async pool => Date.parse((await pool.query('select clock_timestamp() as instant')).rows[0].instant)
const ict = time => new Date(time + 7 * 3600000).toISOString()
const hhmm = time => ict(time).slice(11, 16)
const refresh = async actor => {
  const result = await actor.client.auth.refreshSession()
  assert.ifError(result.error)
  assert.equal(result.data.user?.id, actor.authUserId, 'EXPIRY_REFRESH_ACTOR_MISMATCH')
}
const operation = async (actor, action, requestId, payload, key = randomUUID()) => ({
  key, result: await actor.client.rpc('shift_swap_operation_v1', {
    p_action: action, p_request_id: requestId, p_payload: payload, p_idempotency_key: key,
  }).single(),
})


// Read the exact active trigger chain and reproduce a failed scheduler invocation
// in a rollback-only transaction, on the already verified disposable database.
// Never print raw PostgreSQL messages, contexts, SQL text, or business rows.
const safeContext = context => [...String(context ?? '').matchAll(/(?:PL\/pgSQL|SQL) function ((?:[a-z_][a-z0-9_]*\.)?[a-z_][a-z0-9_]*)\([^)\n]*\)(?: line ([0-9]+))?/giu)].slice(0,12).map(m => ({
  function_name: m[1], line: m[2] ? Number(m[2]) : null,
}))
function rollbackExpiryDiagnostic(fixture) {
  const { databaseContainer, marker } = fixture
  assert.match(databaseContainer, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u)
  assert.match(marker, /^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u)
  const sql = [
    'BEGIN;',
    "SET LOCAL statement_timeout='15s'; SET LOCAL lock_timeout='5s';",
    'CREATE TEMP TABLE rc19_expiry_diagnostic(payload jsonb) ON COMMIT DROP;',
    'DO $diagnostic$ DECLARE n integer; st text; msg text; ctx text; con text; tab text; col text;',
    'BEGIN',
    "IF current_database()<>'postgres' OR current_user<>'postgres' OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999",
    "OR NOT EXISTS (SELECT 1 FROM public.rc19_w4_application_runtime_probe WHERE marker='" + marker + "')",
    "OR NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname='rc19-expire-unapproved-swaps' AND active AND username='postgres' AND database=current_database() AND command='select private.rc19_expire_unapproved_swaps();')",
    "THEN RAISE EXCEPTION 'EXPIRY_DIAGNOSTIC_RUNTIME_GUARD'; END IF;",
    'BEGIN',
    'n:=private.rc19_expire_unapproved_swaps();',
    "RAISE SQLSTATE 'ZX001' USING MESSAGE='RC19_DIAGNOSTIC_ROLLBACK_SUCCESS';",
    'EXCEPTION WHEN OTHERS THEN',
    'GET STACKED DIAGNOSTICS st=RETURNED_SQLSTATE,msg=MESSAGE_TEXT,ctx=PG_EXCEPTION_CONTEXT,con=CONSTRAINT_NAME,tab=TABLE_NAME,col=COLUMN_NAME;',
    "INSERT INTO rc19_expiry_diagnostic VALUES(jsonb_build_object('sqlstate',st,'message',msg,'context',ctx,'constraint',con,'table',tab,'column',col,'changed',n));",
    'END; END $diagnostic$;',
    'SELECT payload::text FROM rc19_expiry_diagnostic;',
    'ROLLBACK;',
  ].join('\n')
  const output = execFileSync('docker', ['exec','-i',databaseContainer,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-Atq'], {
    input: sql, encoding: 'utf8', stdio: ['pipe','pipe','pipe'], timeout: 25000,
  }).trim()
  const row = JSON.parse(output)
  const identifier = value => /^[a-z_][a-z0-9_]{0,100}$/iu.test(String(value ?? '')) ? value : null
  return { sqlstate: /^[A-Z0-9]{5}$/u.test(row.sqlstate) ? row.sqlstate : null,
    safe_message: /^[A-Z][A-Z0-9_]{3,100}$/u.test(row.message) ? row.message : null,
    message_sha256: hash(row.message), context_sha256: hash(row.context),
    context_functions: safeContext(row.context), constraint: identifier(row.constraint),
    table: identifier(row.table), column: identifier(row.column),
    rollback_only: true, scheduler_call_succeeded: row.sqlstate === 'ZX001' && row.message === 'RC19_DIAGNOSTIC_ROLLBACK_SUCCESS',
    changed_inside_rolled_back_subtransaction: Number.isInteger(row.changed) ? row.changed : null }
}

async function prepare(fixture, mode, start) {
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
  assert.ok(start - await clock(pool) > (mode === 'exchange' && exchangeOnly ? 60000 : 120 * 60000), 'EXPIRY_CREATE_LEAD_TIME')
  const preflight = ok(await member.client.rpc('check_shift_swap_conflict', {
    p_source_registration_id: source.id, p_mode: mode, p_replacement_staff_id: payload.replacement_staff_id,
    p_target_shift_id: payload.target_shift_id, p_counterpart_registration_id: payload.counterpart_registration_id,
  }), 'EXPIRY_PREFLIGHT')
  assert.equal(preflight, 'VERIFIED_CLEAR', 'EXPIRY_PREFLIGHT_NOT_CLEAR')
  const created = await operation(member, 'create', null, payload)
  const request = ok(created.result, 'EXPIRY_CREATE')
  assert.equal(request.status, 'pending')
  let accepted = null
  if (mode === 'exchange') accepted = ok((await operation(other, 'accept', request.id,
    { expected_version: request.version, notes: 'Accept but leave unapproved' })).result, 'EXPIRY_ACCEPT')
  const read = async () => (await pool.query('select to_jsonb(r) as request,private.rc19_swap_expiry_deadline(r) as deadline,clock_timestamp() as observed_at from public.swap_requests r where id=$1', [request.id])).rows[0]
  const invariant = async () => (await pool.query(`select
    (select jsonb_agg(to_jsonb(r) order by r.id) from public.shift_registrations r where r.shift_id=$1) as roster,
    (select jsonb_agg(to_jsonb(r) order by r.actor_id,r.idempotency_key) from private.rc19_swap_operation_receipts r where r.response->>'source_shift_id'=$1) as receipts,
    (select count(*)::integer from public.self_attendance_events e where e.shift_id=$1) as attendance_count,
    (select count(*)::integer from public.workforce_actual_segments a where a.shift_id=$1) as actual_count,
    (select count(*)::integer from public.workforce_payroll_lines l join public.workforce_actual_segments a on a.id=l.segment_id where a.shift_id=$1) as payroll_count`, [shift.id])).rows[0]
  const before = await read()
  const deadline = mode === 'exchange' ? start : middle
  assert.equal(Date.parse(before.deadline), deadline, 'EXPIRY_CANONICAL_DEADLINE')
  assert.equal(before.request.status, accepted ? 'accepted' : 'pending')
  const snapshot = await invariant()
  assert.equal(snapshot.roster.length, accepted ? 2 : 1)
  assert.equal(snapshot.receipts.length, accepted ? 2 : 1)
  return { fixture, mode, deadline, before, snapshot, read, invariant, request, accepted, source, counterpart }
}

test('Actual pending PASS and accepted Exchange expire through real pg_cron without roster or locked history mutation', async () => {
  let historical, exchangeFixture, cronDiagnostic, stage = 'fixture', report = { scope: exchangeOnly ? 'exchange-only-diagnostic' : 'pass-and-exchange', schema: 'rc19-w4-expiry-runtime/v1',
    status: 'FAIL', module_sha256: digest, credentials_included: false, production_authorized: false, full_06_04: false }
  try {
    historical = await createTemporalApprovalFixture()
    exchangeFixture = await createTemporalApprovalFixture({ scenario: 'recovery_swap' })
    const { pool, service, administrator, creator, member, shiftDate, actualId } = historical
    report.application_sha = historical.actualApplicationSha
    report.runtime_marker = historical.marker
    report.fixture_sha256 = historical.fixture_sha256
    stage = 'lock_history'
    const handler = createWorkforcePayrollHandler({ createClient: () => service,
      createSessionClient: async () => administrator.client, resolveUser: historical.resolveUser, isEnabled: () => true })
    const post = (actor, body) => handler.POST(apiRequest('/api/workforce/payroll', actor.token, body))
    await responseBody(await post(administrator, { action: 'register_rate', staff_id: member.businessUserId,
      operational_role: 'technical', effective_from: shiftDate, effective_through: null, vnd_per_hour: 360000,
      overtime_multiplier_basis_points: 10000, approval_note: 'Synthetic history for expiry acceptance' }), 'EXPIRY_RATE', 201)
    const period = (await responseBody(await post(administrator, { action: 'create_period', period_start: shiftDate,
      period_end: shiftDate }), 'EXPIRY_PERIOD', 201)).period
    await responseBody(await post(administrator, { action: 'auto_calculate_draft', period_id: period.id }), 'EXPIRY_CALCULATE', 201)
    for (const [actor, from, to] of [[creator, 'draft', 'reviewed'], [administrator, 'reviewed', 'confirmed'],
      [creator, 'confirmed', 'payroll_ready'], [administrator, 'payroll_ready', 'locked']]) {
      await responseBody(await post(actor, { action: 'transition', period_id: period.id, expected_status: from,
        target_status: to, reason: 'Protect existing payroll from expiry' }), 'EXPIRY_LOCK')
    }
    const history = async () => (await pool.query(`select to_jsonb(a) as actual,
      (select to_jsonb(p) from public.workforce_payroll_periods p where p.id=$2) as period,
      (select jsonb_agg(to_jsonb(l) order by l.id) from public.workforce_payroll_lines l where l.segment_id=a.id) as lines,
      (select jsonb_agg(to_jsonb(e) order by e.id) from public.self_attendance_events e where e.assignment_id=a.assignment_id) as attendance,
      (select jsonb_agg(to_jsonb(p) order by p.id) from public.self_attendance_photo_evidence p where p.assignment_id=a.assignment_id) as photos,
      (select jsonb_agg(to_jsonb(r) order by r.id) from public.reports r where r.shift_id=a.shift_id) as reports
      from public.workforce_actual_segments a where a.id=$1`, [actualId, period.id])).rows[0]
    const beforeHistory = await history()
    assert.equal(beforeHistory.period.status, 'locked')
    assert.equal(beforeHistory.actual.review_status, 'approved')
    assert.ok(beforeHistory.lines?.length > 0 && beforeHistory.attendance?.length > 0 &&
      beforeHistory.photos?.length > 0 && beforeHistory.reports?.length > 0, 'EXPIRY_HISTORY_EMPTY')
    stage = 'create_real_requests'
    const start = Math.ceil((await clock(pool) + (exchangeOnly ? 5 : 135) * 60000) / 60000) * 60000
    const items = [await prepare(exchangeFixture, 'exchange', start)]
    if (!exchangeOnly) items.push(await prepare(historical, 'replacement', start))
    report.scheduled_deadlines = items.map(x => ({ mode: x.mode, deadline_at: new Date(x.deadline).toISOString(), request_id: x.request.id }))
    const job = (await pool.query("select jobid::text as id from cron.job where jobname='rc19-expire-unapproved-swaps' and active and schedule='* * * * *' and username='postgres'")).rows
    assert.equal(job.length, 1, 'EXPIRY_CRON_NOT_ACTIVE')
    const baseline = (await pool.query('select coalesce(max(runid),0)::text as id from cron.job_run_details where jobid=$1::bigint', [job[0].id])).rows[0].id
    // Retain only bounded, synthetic scheduler diagnostics; never emit raw SQL or auth data.
    const readCron = async () => (await pool.query("select runid::text,status,start_time,end_time,return_message from cron.job_run_details where jobid=$1::bigint and runid>$2::bigint order by runid desc limit 12", [job[0].id, baseline])).rows.map(row => {
      const message = String(row.return_message ?? '')
      const patterns = [[/permission denied/i,'PERMISSION_DENIED'],[/deadlock detected/i,'DEADLOCK'],[/connection failed|could not connect/i,'CONNECTION_FAILED'],[/column reference.*ambiguous/i,'AMBIGUOUS_COLUMN'],[/violates.*constraint/i,'CONSTRAINT_VIOLATION'],[/record .* has no field/i,'MISSING_RECORD_FIELD'],[/function .* does not exist/i,'MISSING_FUNCTION'],[/column .* does not exist/i,'MISSING_COLUMN'],[/relation .* does not exist/i,'MISSING_RELATION'],[/canceling statement/i,'STATEMENT_CANCELLED']]
      return { run_id: row.runid, status: row.status, started_at: row.start_time, ended_at: row.end_time,
        message_sha256: hash(message), error_class: patterns.find(([pattern]) => pattern.test(message))?.[1] ?? (row.status === 'failed' ? 'UNCLASSIFIED_CRON_ERROR' : null),
        safe_code: message.match(/\b(?:SWAP|RC19|AUDIT|EXPIRY)_[A-Z0-9_]{3,100}\b/u)?.[0] ?? null,
        primary_error_code: message.match(/^(?:ERROR:\s*)?([A-Z][A-Z0-9_]{3,100})(?:\r?\n|$)/u)?.[1] ?? null,
        context_functions: safeContext(message),
        safe_identifier: message.match(/(?:column reference|column|relation|constraint|field|function|table)\s+"([a-z_][a-z0-9_.]{0,100})"/iu)?.[1] ?? null }
    })
    cronDiagnostic = async () => ({ runs: await readCron(), trigger_chain: (await pool.query("select t.tgname as name,t.tgenabled as enabled,t.tgtype::int as trigger_type,n.nspname as function_schema,p.proname as function_name,encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') as definition_sha256 from pg_trigger t join pg_proc p on p.oid=t.tgfoid join pg_namespace n on n.oid=p.pronamespace where t.tgrelid='public.swap_requests'::regclass and not t.tgisinternal order by t.tgname")).rows, requests: await Promise.all(items.map(async item => {
      const row = await item.read()
      return { mode: item.mode, status: row.request.status, version: row.request.version, resolved_deadline: row.deadline, observed_at: row.observed_at, expected_deadline: new Date(item.deadline).toISOString() }
    })) })
    // Fail fast if a new real cron run fails, instead of waiting for a business deadline.
    stage = 'cron_delivery_preflight'
    const cronLimit = await clock(pool) + 90000
    let delivered = false
    while (await clock(pool) < cronLimit) {
      const runs = await readCron()
      assert.ok(!runs.some(row => row.status === 'failed'), 'EXPIRY_CRON_PREFLIGHT_FAILED')
      if (runs.some(row => row.status === 'succeeded')) { delivered = true; break }
      await sleep(1500)
    }
    assert.ok(delivered, 'EXPIRY_CRON_PREFLIGHT_NO_DELIVERY')
    let refreshAt = 0
    const observeUntil = async (target, check) => {
      const limit = target + 180000
      while (await clock(pool) < target) {
        const now = await clock(pool)
        if (now - refreshAt > 20 * 60000) {
          for (const item of items) for (const actor of [item.fixture.member, item.fixture.other, item.fixture.leader]) await refresh(actor)
          refreshAt = now
        }
        await check()
        assert.ok(!(await readCron()).some(row => row.status === 'failed'), 'EXPIRY_CRON_EXECUTION_FAILED')
        await sleep(Math.min(15000, Math.max(100, target - now)))
      }
      assert.ok(await clock(pool) < limit, 'EXPIRY_BOUNDARY_TIMEOUT')
    }
    const result = []
    for (const item of items) {
      stage = 'before_' + item.mode
      const beforeTarget = item.deadline - 5000
      await observeUntil(beforeTarget, async () => {
        const current = await item.read()
        assert.equal(current.request.status, item.before.request.status, 'EXPIRY_PREMATURE_CANCELLATION')
      })
      const immediatelyBefore = await item.read()
      assert.ok(Date.parse(immediatelyBefore.observed_at) < item.deadline, 'EXPIRY_BEFORE_SAMPLE_MISSED')
      assert.deepEqual(immediatelyBefore.request, item.before.request)
      stage = 'cron_' + item.mode
      let expired
      while (await clock(pool) < item.deadline + 150000) {
        const row = await item.read()
        if (row.request.status === 'cancelled') { expired = row; break }
        assert.ok(!(await readCron()).some(run => run.status === 'failed'), 'EXPIRY_CRON_EXECUTION_FAILED')
        await sleep(1500)
      }
      assert.ok(expired, 'EXPIRY_CRON_TRANSITION_TIMEOUT')
      assert.equal(expired.request.version, item.before.request.version + 1, 'EXPIRY_VERSION')
      assert.equal(expired.request.deleted_at, null)
      const events = expired.request.approval_history.filter(e => e.reason === 'SWAP_REQUEST_EXPIRED')
      assert.equal(events.length, 1, 'EXPIRY_EVENT_COUNT')
      const event = events[0]
      assert.equal(event.actor_id, 'system')
      assert.equal(event.from_status, item.before.request.status)
      assert.equal(event.to_status, 'cancelled')
      assert.equal(event.source_registration_id, item.source.id)
      assert.equal(event.counterpart_registration_id, item.counterpart?.id ?? null)
      assert.equal(Date.parse(event.deadline_at), item.deadline)
      assert.ok(Date.parse(event.at) >= item.deadline, 'EXPIRY_EARLY_EVENT')
      assert.deepEqual(await item.invariant(), item.snapshot, 'EXPIRY_MUTATED_ROSTER_OR_RECEIPTS')
      const actor = item.accepted ? item.fixture.leader : item.fixture.other
      await refresh(actor)
      const denied = await operation(actor, item.accepted ? 'approve' : 'accept', item.request.id,
        { expected_version: expired.request.version, notes: 'Attempt after real expiry' })
      assert.ok(denied.result.error, 'EXPIRY_LATE_MUTATION_ACCEPTED')
      assert.deepEqual(await item.invariant(), item.snapshot, 'EXPIRY_DENIAL_MUTATED_ROSTER')
      const memberRead = ok(await item.fixture.member.client.from('swap_requests').select('id,status,version,approval_history').eq('id', item.request.id).single(), 'EXPIRY_MEMBER_READ')
      assert.equal(memberRead.status, 'cancelled')
      assert.equal(memberRead.version, expired.request.version)
      assert.deepEqual(memberRead.approval_history, expired.request.approval_history)
      result.push({ mode: item.mode, request_id: item.request.id, source_registration_id: item.source.id,
        counterpart_registration_id: item.counterpart?.id ?? null, deadline_at: event.deadline_at, expired_at: event.at,
        before_status: item.before.request.status, before_version: item.before.request.version,
        before_observed_at: immediatelyBefore.observed_at, after_status: 'cancelled', after_version: expired.request.version,
        system_event_count: events.length, member_readback_match: true, denied_sqlstate: denied.result.error.code,
        roster_receipts_before_sha256: hash(item.snapshot), roster_receipts_after_sha256: hash(await item.invariant()) })
    }
    stage = 'next_cron_idempotence'
    const afterRuns = (await pool.query('select coalesce(max(runid),0)::text as id from cron.job_run_details where jobid=$1::bigint', [job[0].id])).rows[0].id
    const limit = await clock(pool) + 150000
    let next = []
    while (await clock(pool) < limit) {
      next = (await pool.query("select runid::text,status from cron.job_run_details where jobid=$1::bigint and runid>$2::bigint and end_time is not null order by runid", [job[0].id, afterRuns])).rows
      if (next.some(x => x.status === 'succeeded')) break
      await sleep(2000)
    }
    assert.ok(next.some(x => x.status === 'succeeded'), 'EXPIRY_NO_SUBSEQUENT_CRON')
    const runs = (await pool.query('select runid::text,status from cron.job_run_details where jobid=$1::bigint and runid>$2::bigint and end_time is not null order by runid', [job[0].id, baseline])).rows
    assert.ok(runs.length > 1 && runs.every(x => x.status === 'succeeded'), 'EXPIRY_CRON_FAILURE')
    for (const item of items) {
      assert.deepEqual(await item.invariant(), item.snapshot)
      assert.equal((await item.read()).request.approval_history.filter(e => e.reason === 'SWAP_REQUEST_EXPIRED').length, 1)
    }
    const afterHistory = await history()
    assert.deepEqual(afterHistory, beforeHistory, 'EXPIRY_MUTATED_LOCKED_HISTORY')
    report = { ...report, status: 'SCOPED_PASS', cases: result, cron_runs_succeeded: runs.length,
      subsequent_cron_idempotence: true, history_before_sha256: hash(beforeHistory), history_after_sha256: hash(afterHistory),
      locked_payroll_lines: beforeHistory.lines.length, attendance_events: beforeHistory.attendance.length,
      report_count: beforeHistory.reports.length, browser_ui_verified: false, full_06_04: false }
  } catch (error) {
    if (cronDiagnostic) {
      try { report.cron_diagnostic = await cronDiagnostic() } catch { report.cron_diagnostic = { status: 'READBACK_FAILED' } }
      if (exchangeOnly && report.cron_diagnostic.runs?.some(row => row.status === 'failed') && report.cron_diagnostic.requests?.some(row => ['pending','accepted'].includes(row.status) && Date.parse(row.observed_at) >= Date.parse(row.resolved_deadline))) {
        try { report.rollback_scheduler_diagnostic = rollbackExpiryDiagnostic(historical) } catch { report.rollback_scheduler_diagnostic = { status: 'ROLLBACK_PROBE_FAILED' } }
      }
    }
    report.failure_stage = stage
    report.safe_error_code = String(error?.message ?? '').match(/EXPIRY_[A-Z0-9_]{3,100}(?::[A-Z0-9_]{3,20})?/u)?.[0] ?? 'EXPIRY_ASSERTION_FAILED'
    throw error
  } finally {
    writeFileSync(join(process.env.RC19_W4_TEMPORAL_EVIDENCE_DIR, 'expiry-runtime.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' })
    await historical?.pool.end()
    await exchangeFixture?.pool.end()
  }
})
