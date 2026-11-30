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
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')

test('RC19 W4: discretionary cancellation compensation, no unworked salary and immutable locked adjustment', async () => {
  let fixture, stage = 'fixture_setup'
  const cases = []
  const save = evidence => {
    mkdirSync(fixture.evidenceDir, { recursive: true })
    writeFileSync(join(fixture.evidenceDir, `rc19-w4-temporal-payroll-compensation-${fixture.marker}.json`), JSON.stringify({
      schema: 'rc19-w4-temporal-compensation/v1', application_sha: fixture.actualApplicationSha,
      module_sha256: moduleSha256, fixture_sha256: fixture.fixture_sha256, runtime_marker: fixture.marker,
      actor_business_user_ids: fixture.actorIdentities, credentials_included: false, cases, ...evidence,
    }, null, 2) + '\n', { flag: 'wx' })
  }
  try {
    fixture = await createTemporalApprovalFixture({ scenario: 'cancelled_actual' })
    const { pool, service, marker, creator, administrator, leader, member, other,
      actualHandler, resolveUser, shift, shiftDate, brandId, platformId, assignment, actualId } = fixture
    const payroll = createWorkforcePayrollHandler({ createClient: () => service,
      createSessionClient: async () => administrator.client, resolveUser, isEnabled: () => true })
    const postActual = (actor, body) => actualHandler.POST(apiRequest('/api/workforce/actual', actor.token, body))
    const postPayroll = (actor, body) => payroll.POST(apiRequest('/api/workforce/payroll', actor.token, body))
    stage = 'cancelled_assignment_and_no_base_pay'
    const period = await responseBody(await postPayroll(administrator, {
      action: 'create_period', period_start: shiftDate, period_end: shiftDate,
    }), 'TEMPORAL_COMP_PERIOD', 201)
    const periodId = period.period.id
    await responseBody(await postPayroll(administrator, { action: 'register_rate', staff_id: member.businessUserId,
      operational_role: 'technical', effective_from: shiftDate, effective_through: null, vnd_per_hour: 360000,
      overtime_multiplier_basis_points: 10000, approval_note: 'Synthetic approved rate for actual work before cancellation' }), 'TEMPORAL_COMP_RATE', 201)
    await responseBody(await postPayroll(administrator, { action: 'auto_calculate_draft', period_id: periodId }), 'TEMPORAL_COMP_CALCULATE', 201)
    const snapshot = async () => (await pool.query(`select to_jsonb(s) as shift,
      (select jsonb_agg(to_jsonb(r) order by r.id) from public.shift_registrations r where r.shift_id=s.id) as registrations,
      (select count(*)::integer from public.workforce_actual_segments a where a.shift_id=s.id) as actual_count,
      (select count(*)::integer from public.workforce_payroll_lines l where l.period_id=$2) as payroll_line_count,
      (select jsonb_agg(to_jsonb(a) order by a.id) from public.workforce_actual_segments a where a.shift_id=s.id) as actual_rows,
      (select jsonb_agg(to_jsonb(l) order by l.id) from public.workforce_payroll_lines l where l.period_id=$2) as payroll_rows,
      (select coalesce(jsonb_agg(to_jsonb(c) order by c.id),'[]'::jsonb) from public.workforce_cancellation_compensation_cases c where c.shift_id=s.id) as cases,
      (select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]'::jsonb) from public.workforce_payroll_adjustments a where a.period_id=$2) as adjustments
      from public.shifts s where s.id=$1`, [shift.id, periodId])).rows
    const initial = await snapshot()
    assert.equal(initial.length, 1)
    assert.equal(initial[0].shift.status, 'cancelled')
    assert.equal(initial[0].registrations.length, 1)
    assert.equal(initial[0].registrations[0].status, 'manually_assigned')
    assert.equal(initial[0].actual_count, 1)
    assert.equal(initial[0].payroll_line_count, 1)
    assert.equal(initial[0].actual_rows[0].id, actualId)
    assert.equal((Date.parse(initial[0].actual_rows[0].actual_end_at) - Date.parse(initial[0].actual_rows[0].actual_start_at)) / 1000, 7200)
    assert.equal(initial[0].payroll_rows[0].actual_seconds, 7200)
    assert.equal(initial[0].payroll_rows[0].segment_id, actualId)
    assert.equal(Number(initial[0].payroll_rows[0].net_vnd), 720000)
    assert.deepEqual(initial[0].adjustments, [])
    cases.push({ id: 'COMP-NO-UNWORKED-PAY', status: 'PASS', expected_worked_seconds: 7200,
      actual_work_count: initial[0].actual_count, base_payroll_line_count: initial[0].payroll_line_count,
      postgres_readback: initial })

    stage = 'synthetic_compensation_receipt'
    const receiptHash = digest({ marker, shift: shift.id, synthetic: true })
    const receipt = await service.from('operational_files').insert({
      scope_key: `shift:${shift.id}`, category: 'staffing_document', brand_id: brandId, platform_id: platformId,
      shift_id: shift.id, period_date: shiftDate, execution_source: 'internal', provider: 'google_drive',
      external_file_id: `synthetic-comp-${randomUUID()}`, external_parent_id: `synthetic-${marker}`,
      provider_metadata: { synthetic_fixture: true, provider_acceptance: false }, folder_path: `synthetic/${marker}/compensation`,
      file_name: 'synthetic-compensation.txt', mime_type: 'text/plain', size_bytes: 1,
      checksum_sha256: receiptHash, integrity_status: 'sha256_verified', artifact_key: `synthetic-comp-${receiptHash}`,
      uploaded_by: creator.businessUserId,
    }).select('id').single()
    assert.ifError(receipt.error)
    const proposal = { action: 'propose_cancellation_compensation', shift_id: shift.id,
      staff_id: member.businessUserId, operational_role: 'technical', actual_segment_id: actualId,
      registration_id: null, period_id: periodId, cancellation_reason: 'Synthetic Brand cancellation of scheduled work',
      reason: 'Discretionary synthetic compensation proposal, not an automatic wage entitlement',
      evidence_receipt_id: receipt.data.id, proposed_amount_vnd: 5000, idempotency_key: randomUUID() }
    stage = 'leader_pending_compensation_and_edit'
    const memberDenied = await postActual(member, proposal)
    assert.equal(memberDenied.status, 403)
    assert.deepEqual(await snapshot(), initial)
    const proposed = await responseBody(await postActual(leader, proposal), 'TEMPORAL_COMP_PROPOSE', 201)
    assert.equal(proposed.case.state, 'pending_admin_confirmation')
    assert.equal(proposed.case.actual_seconds, 7200)
    assert.equal(Number(proposed.case.actual_earnings_vnd), 720000)
    assert.equal(proposed.adjustment, null)
    const replay = await responseBody(await postActual(leader, proposal), 'TEMPORAL_COMP_PROPOSAL_REPLAY', 201)
    assert.equal(replay.case.id, proposed.case.id)
    assert.equal(replay.replayed, true)
    const edit = { action: 'decide_cancellation_compensation', case_id: proposed.case.id,
      expected_version: proposed.case.version, decision: 'edit', new_amount_vnd: 6000,
      reason: 'Leader revises synthetic compensation amount for independent Admin review', idempotency_key: randomUUID() }
    const edited = await responseBody(await postActual(leader, edit), 'TEMPORAL_COMP_EDIT')
    assert.equal(Number(edited.case.proposed_amount_vnd), 6000)
    assert.equal(edited.case.state, 'pending_admin_confirmation')
    const pending = await snapshot()
    assert.equal(pending[0].cases.length, 1)
    assert.equal(pending[0].payroll_line_count, 1)
    assert.deepEqual(pending[0].adjustments, [])
    cases.push({ id: 'COMP-LEADER-PENDING', status: 'PASS', proposed_vnd: 5000, edited_vnd: 6000,
      payable_adjustment_count_before_admin: pending[0].adjustments.length, postgres_readback: pending })

    stage = 'compensation_authorization_and_concurrent_confirmation'
    const confirm = { ...edit, expected_version: edited.case.version, decision: 'admin_confirm',
      new_amount_vnd: null, reason: 'Independent Admin confirms discretionary synthetic compensation', idempotency_key: randomUUID() }
    const leaderDenied = await postActual(leader, confirm)
    assert.equal(leaderDenied.status, 403)
    const rawDenied = await member.client.rpc('rc19_c515_decide_cancellation_compensation', {
      p_case_id: proposed.case.id, p_expected_version: edited.case.version, p_action: 'admin_confirm',
      p_reason: confirm.reason, p_new_amount_vnd: null, p_idempotency_key: randomUUID(),
    })
    assert.equal(rawDenied.error?.code, '42501')
    assert.deepEqual(await snapshot(), pending)
    const attempts = [creator, administrator].map(actor => ({ actor, body: { ...confirm, idempotency_key: randomUUID() } }))
    const decisions = await Promise.all(attempts.map(async attempt => ({ ...attempt, response: await postActual(attempt.actor, attempt.body) })))
    assert.deepEqual(decisions.map(d => d.response.status).sort(), [200, 409])
    const winner = decisions.find(d => d.response.status === 200)
    const winnerBody = await responseBody(winner.response, 'TEMPORAL_COMP_CONFIRM_WINNER')
    assert.equal(winnerBody.case.state, 'admin_confirmed')
    assert.equal(winnerBody.case.admin_confirmed_by, winner.actor.businessUserId)
    const confirmed = await snapshot()
    assert.equal(confirmed[0].adjustments.length, 1)
    assert.equal(Number(confirmed[0].adjustments[0].amount_vnd), 6000)
    assert.equal(confirmed[0].adjustments[0].compensation_case_id, proposed.case.id)
    assert.equal(confirmed[0].adjustments[0].confirmed_by, winner.actor.businessUserId)
    assert.equal(confirmed[0].actual_count, 1)
    assert.equal(confirmed[0].payroll_line_count, 1)
    assert.deepEqual(confirmed[0].actual_rows, initial[0].actual_rows)
    assert.deepEqual(confirmed[0].payroll_rows, initial[0].payroll_rows)
    const events = (await pool.query('select actor_id,action,amount_vnd,version from public.workforce_cancellation_compensation_events where case_id=$1 order by version', [proposed.case.id])).rows
    assert.equal(events.length, 3)
    assert.deepEqual(events.map(e => e.action), ['proposed', 'edited', 'admin_confirmed'])
    cases.push({ id: 'COMP-ADMIN-CONCURRENCY', status: 'PASS', api_statuses: decisions.map(d => d.response.status).sort(),
      leader_confirmation_http: leaderDenied.status, member_proposal_http: memberDenied.status,
      member_confirmation_sqlstate: rawDenied.error.code, event_count: events.length,
      expected_adjustment_vnd: 6000, actual_adjustment_vnd: Number(confirmed[0].adjustments[0].amount_vnd), postgres_readback: confirmed })

    stage = 'compensation_confirmation_retry'
    const confirmedReplay = await responseBody(await postActual(winner.actor, winner.body), 'TEMPORAL_COMP_CONFIRM_REPLAY')
    assert.equal(confirmedReplay.replayed, true)
    assert.equal(confirmedReplay.adjustment.id, winnerBody.adjustment.id)
    assert.deepEqual(await snapshot(), confirmed)
    assert.deepEqual((await pool.query('select actor_id,action,amount_vnd,version from public.workforce_cancellation_compensation_events where case_id=$1 order by version', [proposed.case.id])).rows, events)
    cases.push({ id: 'COMP-REPLAY', status: 'PASS', case_id: proposed.case.id,
      adjustment_id: confirmedReplay.adjustment.id, adjustment_count: 1, event_count: 3, postgres_readback: confirmed })

    stage = 'compensation_locked_payslip_export'
    for (const [actor, from, to] of [[creator, 'draft', 'reviewed'], [administrator, 'reviewed', 'confirmed'],
      [creator, 'confirmed', 'payroll_ready'], [administrator, 'payroll_ready', 'locked']]) {
      await responseBody(await postPayroll(actor, { action: 'transition', period_id: periodId,
        expected_status: from, target_status: to, reason: `Synthetic compensation ${from} to ${to}` }), 'TEMPORAL_COMP_TRANSITION')
    }
    const payslip = createMyPayslipHandler({ createClient: () => service, resolveUser, isEnabled: () => true })
    const own = await responseBody(await payslip.GET(new Request('http://127.0.0.1/api/workforce/my-payslip?year=' + shiftDate.slice(0, 4), {
      headers: { Authorization: `Bearer ${member.token}` },
    })), 'TEMPORAL_COMP_PAYSLIP')
    const statement = own.statements.find(s => s.period_id === periodId)
    assert.ok(statement)
    assert.equal(statement.lines.length, 1)
    // Own Payslip deliberately exposes line_id/shift_id, not the internal
    // actual segment ID. Bind through the independently verified payroll row.
    assert.equal(statement.lines[0].line_id, initial[0].payroll_rows[0].id, 'TEMPORAL_COMP_PAYSLIP_LINE_ID')
    assert.equal(statement.lines[0].shift_id, shift.id, 'TEMPORAL_COMP_PAYSLIP_SHIFT_ID')
    assert.equal(statement.lines[0].actual_seconds, 7200)
    assert.equal(statement.lines[0].net_vnd, 720000)
    assert.equal(statement.compensation_adjustments.length, 1)
    assert.equal(statement.compensation_adjustments[0].id, winnerBody.adjustment.id)
    assert.equal(statement.compensation_adjustments[0].amount_vnd, 6000)
    assert.equal(statement.total_net_vnd, 726000)
    const exportUrl = `http://127.0.0.1/api/workforce/payroll?period_id=${periodId}&export=csv`
    const exportCsv = () => payroll.GET(new Request(exportUrl, { headers: { Authorization: `Bearer ${administrator.token}` } }))
    const csvResponse = await exportCsv()
    assert.equal(csvResponse.status, 200)
    const bytes = Buffer.from(await csvResponse.arrayBuffer()), rows = parsePayrollCsv(bytes)
    assert.equal(rows.length, 2)
    const baseLine = rows.find(row => row.adjustment_type === 'payroll_line')
    assert.equal(baseLine.segment_id, actualId)
    assert.equal(baseLine.actual_seconds, '7200')
    assert.equal(baseLine.net_vnd, '720000')
    const csv = rows.filter(row => row.adjustment_type === 'cancellation_compensation')
    assert.equal(csv.length, 1)
    assert.equal(csv[0].adjustment_type, 'cancellation_compensation')
    assert.equal(csv[0].source_case_id, proposed.case.id)
    assert.equal(csv[0].actual_seconds, '0')
    assert.equal(csv[0].payable_seconds, '0')
    assert.equal(csv[0].gross_vnd, '0')
    assert.equal(csv[0].adjustment_vnd, '6000')
    assert.equal(csv[0].net_vnd, '6000')
    assert.deepEqual(Buffer.from(await (await exportCsv()).arrayBuffer()), bytes)
    const foreign = await responseBody(await payslip.GET(new Request('http://127.0.0.1/api/workforce/my-payslip?year=' + shiftDate.slice(0, 4), {
      headers: { Authorization: `Bearer ${other.token}` },
    })), 'TEMPORAL_COMP_OTHER_PAYSLIP')
    assert.ok(foreign.statements.every(s => s.compensation_adjustments.every(a => a.id !== winnerBody.adjustment.id)))
    const locked = await snapshot()
    assert.deepEqual(locked, confirmed)
    const deniedEdit = await postActual(leader, { ...edit, expected_version: winnerBody.case.version, idempotency_key: randomUUID() })
    assert.equal(deniedEdit.status, 409)
    assert.deepEqual(await snapshot(), locked)
    const periodReadback = (await pool.query('select id,status from public.workforce_payroll_periods where id=$1', [periodId])).rows
    assert.equal(periodReadback[0].status, 'locked')
    cases.push({ id: 'COMP-LOCKED-STATEMENT', status: 'PASS', expected_net_vnd: 726000,
      payslip_net_vnd: statement.total_net_vnd, csv_net_vnd: rows.reduce((sum, row) => sum + Number(row.net_vnd), 0),
      csv_sha256: createHash('sha256').update(bytes).digest('hex'), locked_edit_http: deniedEdit.status,
      locked_period: periodReadback, before_sha256: digest(confirmed), after_sha256: digest(await snapshot()), postgres_readback: locked })
    save({ status: 'PASS', shift_id: shift.id, assignment_id: assignment.id, staffing_segment_id: fixture.staffingSegment.id,
      period_id: periodId, compensation_case_id: proposed.case.id, adjustment_id: winnerBody.adjustment.id,
      limitations: ['Synthetic evidence metadata, not actual provider acceptance', 'Only 7200 approved seconds payable; no automatic wage for remaining parent shift',
        'Discretionary synthetic amount approved by actual Admin; no new compensation policy', 'API/RPC and PostgreSQL evidence, no browser compensation claim'] })
  } catch (error) {
    console.error(`C1_C2_FAILURE_STAGE=${stage}`)
    const location = String(error?.stack ?? '').match(/rc19-w4-temporal-payroll-compensation\.integration\.mjs:(\d+):\d+/u)
    const safeScalar = value => typeof value === 'number' && Number.isFinite(value) || typeof value === 'boolean' ? value : null
    if (fixture) save({ status: 'FAIL', failure_stage: stage,
      failure_code: String(error?.message ?? '').match(/\b(?:TEMPORAL|C515|WORKFORCE)_[A-Z0-9_]{3,100}(?::[A-Z0-9_]{3,100}){0,2}\b/u)?.[0] ?? 'TEMPORAL_COMP_ASSERTION_FAILED',
      diagnostic: { module_line: location ? Number(location[1]) : null,
        expected: safeScalar(error?.expected), actual: safeScalar(error?.actual) } })
    throw error
  } finally { await fixture?.pool.end() }
})
