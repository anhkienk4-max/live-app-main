import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createTemporalApprovalFixture, apiRequest, responseBody } from './rc19-w4-temporal-approval-fixture.mjs'
import { createWorkforcePayrollHandler } from '../lib/server/workforcePayrollHandler.ts'
import { createMyPayslipHandler } from '../lib/server/myPayslipHandler.ts'
import { parsePayrollCsv } from './rc19-w4-combined-payroll-browser.mjs'

const moduleSha256 = createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex')
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')

test('RC19 W4: approved 61-second OT, atomic draft synchronization and locked statement', async () => {
  let stage = 'fixture_setup', fixture
  const cases = []
  try {
    fixture = await createTemporalApprovalFixture()
    const { service, pool, marker, creator, administrator, leader, member, other,
      shift, shiftDate, brandId, platformId, actualId, actualHandler, resolveUser } = fixture
    const payroll = createWorkforcePayrollHandler({ createClient: () => service,
      createSessionClient: async () => administrator.client, resolveUser, isEnabled: () => true })
    const postActual = (actor, body) => actualHandler.POST(apiRequest('/api/workforce/actual', actor.token, body))
    const postPayroll = (actor, body) => payroll.POST(apiRequest('/api/workforce/payroll', actor.token, body))
    const readActual = async () => (await pool.query('select to_jsonb(a) as actual from public.workforce_actual_segments a where a.id=$1', [actualId])).rows
    const actualBefore = await readActual()
    assert.equal(actualBefore.length, 1)
    const rate = await responseBody(await postPayroll(administrator, {
      action: 'register_rate', staff_id: member.businessUserId, operational_role: 'technical',
      effective_from: shiftDate, effective_through: null, vnd_per_hour: 360000,
      overtime_multiplier_basis_points: 15000,
      approval_note: 'Disposable synthetic OT rate, not a statutory rate policy',
    }), 'TEMPORAL_OT_REGISTER_RATE', 201)
    const period = await responseBody(await postPayroll(administrator, {
      action: 'create_period', period_start: shiftDate, period_end: shiftDate,
    }), 'TEMPORAL_OT_CREATE_PERIOD', 201)
    const periodId = period.period.id
    await responseBody(await postPayroll(administrator, { action: 'auto_calculate_draft', period_id: periodId }), 'TEMPORAL_OT_BASE_CALCULATE', 201)
    const readLines = async () => (await pool.query(`select to_jsonb(l) as line from public.workforce_payroll_lines l
      where l.period_id=$1 and l.segment_id=$2 order by l.id`, [periodId, actualId])).rows
    const before = await readLines()
    assert.equal(before.length, 1)
    assert.equal(Number(before[0].line.gross_vnd), 720000)
    assert.equal(before[0].line.overtime_seconds, 0)
    assert.equal(before[0].line.actual_seconds, 7200)

    stage = 'synthetic_operational_receipt'
    const evidenceHash = hash({ marker, actualId, synthetic: true })
    const receipt = await service.from('operational_files').insert({
      scope_key: `shift:${shift.id}`, category: 'staffing_document', brand_id: brandId, platform_id: platformId,
      shift_id: shift.id, period_date: shiftDate, execution_source: 'internal', provider: 'google_drive',
      external_file_id: `synthetic-ot-${randomUUID()}`, external_parent_id: `synthetic-${marker}`,
      provider_metadata: { synthetic_fixture: true, provider_acceptance: false },
      folder_path: `synthetic/${marker}/overtime`, file_name: 'synthetic-overtime.txt', mime_type: 'text/plain',
      size_bytes: 1, checksum_sha256: evidenceHash, integrity_status: 'sha256_verified',
      artifact_key: `synthetic-ot-${evidenceHash}`, uploaded_by: creator.businessUserId,
    }).select('id').single()
    assert.ifError(receipt.error)
    const requestBody = {
      action: 'request_overtime', segment_id: actualId,
      overtime_start_at: new Date(`${shiftDate}T08:58:59+07:00`).toISOString(),
      overtime_end_at: new Date(`${shiftDate}T09:00:00+07:00`).toISOString(),
      day_class: [0, 6].includes(new Date(shiftDate + 'T00:00:00Z').getUTCDay()) ? 'weekend' : 'weekday',
      time_class: 'day', reason: 'Synthetic approved actual contains documented 61 seconds overtime',
      evidence_receipt_id: receipt.data.id, idempotency_key: randomUUID(),
    }
    stage = 'leader_overtime_request'
    const requested = (await responseBody(await postActual(leader, requestBody), 'TEMPORAL_OT_REQUEST', 201)).overtime
    assert.equal(requested.state, 'pending_admin_confirmation')
    assert.equal(requested.leader_preapproved_by, leader.businessUserId)
    assert.equal(requested.overtime_seconds, 61)
    const readRequest = async () => (await pool.query(`select to_jsonb(r) as request,
      (select jsonb_agg(to_jsonb(e) order by e.id) from public.workforce_overtime_request_events e where e.request_id=r.id) as events
      from public.workforce_overtime_requests r where r.id=$1`, [requested.id])).rows
    const pending = await readRequest()
    assert.equal(pending.length, 1)
    assert.equal(pending[0].request.state, 'pending_admin_confirmation')
    assert.equal(pending[0].request.requested_by, leader.businessUserId)
    assert.equal(pending[0].request.segment_id, actualId)
    assert.equal(pending[0].events.length, 1)
    assert.deepEqual(await readLines(), before, 'TEMPORAL_OT_LEADER_MUST_NOT_PAY_PREMIUM')
    cases.push({ id: 'OT-LEADER-PENDING', status: 'PASS', expected_ot_seconds: 61,
      actual_ot_seconds: pending[0].request.overtime_seconds, expected_gross_vnd: 720000,
      actual_gross_vnd: Number(before[0].line.gross_vnd), postgres_readback: pending })

    stage = 'overtime_negative_authorization'
    const decision = { action: 'decide_overtime', request_id: requested.id,
      expected_version: requested.version, decision: 'admin_confirm', idempotency_key: randomUUID(),
      reason: 'Independent Admin confirms synthetic overtime and atomic payroll sync' }
    const memberDenied = await postActual(member, requestBody)
    assert.equal(memberDenied.status, 403)
    const leaderDenied = await postActual(leader, decision)
    assert.equal(leaderDenied.status, 403)
    const memberRpcDenied = await member.client.rpc('rc19_c515_decide_overtime_request', {
      p_request_id: requested.id, p_expected_version: requested.version, p_action: 'admin_confirm',
      p_reason: decision.reason, p_idempotency_key: randomUUID(),
    })
    assert.equal(memberRpcDenied.error?.code, '42501')
    assert.deepEqual(await readRequest(), pending)
    assert.deepEqual(await readLines(), before)
    cases.push({ id: 'OT-AUTHORIZATION', status: 'PASS', member_http: memberDenied.status,
      leader_admin_confirmation_http: leaderDenied.status, member_rpc_sqlstate: memberRpcDenied.error.code,
      postgres_unchanged_sha256: hash(pending) })

    stage = 'overtime_request_replay'
    const replayRequest = (await responseBody(await postActual(leader, requestBody), 'TEMPORAL_OT_REQUEST_REPLAY', 201)).overtime
    assert.deepEqual(replayRequest, requested)
    const mismatch = await leader.client.rpc('rc19_c515_request_overtime', {
      p_segment_id: actualId, p_start_at: requestBody.overtime_start_at, p_end_at: requestBody.overtime_end_at,
      p_day_class: requestBody.day_class, p_time_class: 'night', p_reason: requestBody.reason,
      p_evidence_receipt_id: receipt.data.id, p_idempotency_key: requestBody.idempotency_key,
    })
    assert.equal(mismatch.error?.code, '23505')
    assert.deepEqual(await readRequest(), pending)
    assert.deepEqual(await readLines(), before)
    cases.push({ id: 'OT-REQUEST-REPLAY', status: 'PASS', receipt_count: pending[0].events.length,
      mismatch_sqlstate: mismatch.error.code, request_id: requested.id, postgres_readback: pending })

    stage = 'admin_overtime_atomic_payroll_sync'
    const confirmed = (await responseBody(await postActual(administrator, decision), 'TEMPORAL_OT_ADMIN_CONFIRM')).overtime
    assert.equal(confirmed.state, 'admin_confirmed')
    assert.equal(confirmed.admin_confirmed_by, administrator.businessUserId)
    assert.equal(confirmed.rate_card_id, rate.rate.id)
    assert.equal(confirmed.multiplier_basis_points, 15000)
    const after = await readLines(), confirmedReadback = await readRequest()
    assert.equal(after.length, 1)
    const line = after[0].line
    assert.equal(line.id, before[0].line.id)
    assert.equal(line.actual_seconds, 7200)
    assert.equal(line.payable_seconds, 7200)
    assert.equal(line.overtime_seconds, 61)
    assert.equal(line.overtime_request_id, requested.id)
    assert.equal(line.overtime_day_class, requestBody.day_class)
    assert.equal(line.overtime_time_class, 'day')
    assert.equal(line.rate_card_id, rate.rate.id)
    assert.equal(line.version, before[0].line.version + 1)
    // Independent integer arithmetic: 7139 regular seconds at 100 VND/s,
    // 61 OT seconds at 150 VND/s. No time rounding or automatic deduction.
    assert.equal(Number(line.gross_vnd), 723050)
    assert.equal(Number(line.adjustment_vnd), 0)
    assert.equal(Number(line.net_vnd), 723050)
    assert.equal(confirmedReadback[0].events.length, 2)
    assert.equal(confirmedReadback[0].request.state, 'admin_confirmed')
    assert.deepEqual(await readActual(), actualBefore, 'TEMPORAL_OT_MUTATED_ACTUAL_HISTORY')
    cases.push({ id: 'OT-ADMIN-ATOMIC-SYNC', status: 'PASS', expected: { actual_seconds: 7200,
      regular_seconds: 7139, overtime_seconds: 61, gross_vnd: 723050, net_vnd: 723050 },
      actual: line, postgres_readback: confirmedReadback })

    stage = 'overtime_decision_replay_and_stale_denial'
    assert.deepEqual((await responseBody(await postActual(administrator, decision), 'TEMPORAL_OT_CONFIRM_REPLAY')).overtime, confirmed)
    const stale = await administrator.client.rpc('rc19_c515_decide_overtime_request', {
      p_request_id: requested.id, p_expected_version: requested.version, p_action: 'reject',
      p_reason: 'Synthetic stale version must preserve confirmed earnings', p_idempotency_key: randomUUID(),
    })
    assert.equal(stale.error?.code, '40001')
    const changedDecision = await administrator.client.rpc('rc19_c515_decide_overtime_request', {
      p_request_id: requested.id, p_expected_version: requested.version, p_action: 'reject',
      p_reason: decision.reason, p_idempotency_key: decision.idempotency_key,
    })
    assert.equal(changedDecision.error?.code, '23505')
    const retry = await responseBody(await postPayroll(administrator, { action: 'auto_calculate_draft', period_id: periodId }), 'TEMPORAL_OT_PAYROLL_RETRY')
    assert.equal(retry.prepared_count, 0)
    assert.equal(retry.recalculated_count, 0)
    assert.deepEqual(await readLines(), after)
    assert.deepEqual(await readRequest(), confirmedReadback)
    cases.push({ id: 'OT-CONFIRM-REPLAY', status: 'PASS', stale_sqlstate: stale.error.code,
      changed_action_sqlstate: changedDecision.error.code, payroll_line_count: after.length,
      decision_event_count: confirmedReadback[0].events.length, postgres_readback: after })

    stage = 'overtime_lock_payslip_csv'
    for (const [actor, from, to] of [[creator, 'draft', 'reviewed'], [administrator, 'reviewed', 'confirmed'],
      [creator, 'confirmed', 'payroll_ready'], [administrator, 'payroll_ready', 'locked']]) {
      await responseBody(await postPayroll(actor, { action: 'transition', period_id: periodId,
        expected_status: from, target_status: to, reason: `Synthetic OT period ${from} to ${to}` }), 'TEMPORAL_OT_TRANSITION')
    }
    const locked = (await pool.query('select to_jsonb(p) as period from public.workforce_payroll_periods p where p.id=$1', [periodId])).rows
    assert.equal(locked[0].period.status, 'locked')
    const payslip = createMyPayslipHandler({ createClient: () => service, resolveUser, isEnabled: () => true })
    const getPayslip = actor => payslip.GET(new Request('http://127.0.0.1/api/workforce/my-payslip?year=' + shiftDate.slice(0, 4), {
      headers: { Authorization: `Bearer ${actor.token}` },
    }))
    const own = await responseBody(await getPayslip(member), 'TEMPORAL_OT_OWN_PAYSLIP')
    const statement = own.statements.find(item => item.period_id === periodId)
    assert.ok(statement)
    assert.equal(statement.total_net_vnd, 723050)
    assert.equal(statement.lines.length, 1)
    assert.equal(statement.lines[0].line_id, line.id)
    assert.equal(statement.lines[0].overtime_seconds, 61)
    const otherOwn = await responseBody(await getPayslip(other), 'TEMPORAL_OT_OTHER_PAYSLIP')
    assert.ok(otherOwn.statements.every(item => item.lines.every(row => row.line_id !== line.id)))
    const exportUrl = `http://127.0.0.1/api/workforce/payroll?period_id=${periodId}&export=csv`
    const csvResponse = await payroll.GET(new Request(exportUrl, { headers: { Authorization: `Bearer ${administrator.token}` } }))
    assert.equal(csvResponse.status, 200)
    const csvBytes = Buffer.from(await csvResponse.arrayBuffer()), csv = parsePayrollCsv(csvBytes)
    assert.equal(csv.length, 1)
    assert.equal(csv[0].segment_id, actualId)
    assert.equal(csv[0].overtime_seconds, '61')
    assert.equal(csv[0].gross_vnd, '723050')
    assert.equal(csv[0].net_vnd, '723050')
    const lockedRecalc = await postPayroll(administrator, { action: 'recalculate_draft', period_id: periodId,
      reason: 'Locked synthetic OT period cannot be recalculated', request_id: randomUUID() })
    assert.equal(lockedRecalc.status, 409)
    assert.deepEqual(await readLines(), after)
    assert.deepEqual((await pool.query('select to_jsonb(p) as period from public.workforce_payroll_periods p where p.id=$1', [periodId])).rows, locked)
    assert.deepEqual(await readActual(), actualBefore)
    cases.push({ id: 'OT-LOCKED-STATEMENT', status: 'PASS', expected_net_vnd: 723050,
      payslip_net_vnd: statement.total_net_vnd, csv_net_vnd: Number(csv[0].net_vnd),
      locked_recalculation_http: lockedRecalc.status, locked_period: locked,
      csv_sha256: createHash('sha256').update(csvBytes).digest('hex'), postgres_readback: after,
      actual_history_sha256_before: hash(actualBefore), actual_history_sha256_after: hash(await readActual()) })

    const evidence = { schema: 'rc19-w4-temporal-overtime/v1', status: 'PASS',
      application_sha: fixture.actualApplicationSha, module_sha256: moduleSha256,
      fixture_sha256: fixture.fixture_sha256, runtime_marker: marker,
      actor_business_user_ids: fixture.actorIdentities,
      actor_auth_user_ids: Object.fromEntries([creator, administrator, leader, member, other].map(actor => [actor.businessUserId, actor.authUserId])),
      shift_id: shift.id, assignment_id: fixture.assignment.id, staffing_segment_id: fixture.staffingSegment.id,
      actual_id: actualId, period_id: periodId, rate_card_id: rate.rate.id, cases,
      credentials_included: false, limitations: ['Synthetic attendance/KV/operational receipts; not actual provider G11',
        'API/RPC and independent PG17 acceptance, no browser OT claim', 'Synthetic approved multiplier, no statutory policy claim',
        'Compensation and second-precision monetary corrections remain separate criteria'] }
    mkdirSync(fixture.evidenceDir, { recursive: true })
    writeFileSync(join(fixture.evidenceDir, `rc19-w4-temporal-payroll-overtime-${marker}.json`), JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' })
  } catch (error) {
    console.error(`C1_C2_FAILURE_STAGE=${stage}`)
    if (fixture) {
      const code = String(error?.message ?? '').match(/\b(?:TEMPORAL|C515|WORKFORCE)_[A-Z0-9_]{3,100}(?::[A-Z0-9_]{3,100}){0,2}\b/u)?.[0] ?? 'TEMPORAL_OT_ASSERTION_FAILED'
      mkdirSync(fixture.evidenceDir, { recursive: true })
      writeFileSync(join(fixture.evidenceDir, `rc19-w4-temporal-payroll-overtime-${fixture.marker}.json`), JSON.stringify({
        schema: 'rc19-w4-temporal-overtime/v1', status: 'FAIL', application_sha: fixture.actualApplicationSha,
        module_sha256: moduleSha256, fixture_sha256: fixture.fixture_sha256, runtime_marker: fixture.marker,
        actor_business_user_ids: fixture.actorIdentities, failure_stage: stage, failure_code: code,
        cases, credentials_included: false,
      }, null, 2) + '\n', { flag: 'wx' })
    }
    throw error
  } finally { await fixture?.pool.end() }
})
