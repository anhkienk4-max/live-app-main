import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const ACTIVE = ['approved', 'manually_assigned']

// Match the existing payroll contract: truncate each timestamp endpoint, not
// the elapsed duration. This is an expectation derived from observed timestamps,
// independent of the PostgreSQL worked_seconds and payroll readbacks.
export function combinedEndpointSeconds(startAt, endAt) {
  const start = Date.parse(startAt)
  const end = Date.parse(endAt)
  assert.ok(Number.isFinite(start) && Number.isFinite(end) && end > start,
    'COMBINED_ENDPOINT_INTERVAL_INVALID')
  return Math.floor(end / 1000) - Math.floor(start / 1000)
}


export async function executeCombinedStrictTemporalPassSwap({
  pool, actors, shift, segments, initialK01Assignment, initialK02Assignment,
  initialK03Assignment, cutoffAt, shiftStartAt, readDatabaseClock, awaitDatabaseBoundary, ensureFreshSessions,
}) {
  const { member, leader, segmentMember, replacementMember } = actors
  const operations = []
  const operation = async (actor, action, requestId, payload) => {
    await ensureFreshSessions()
    const key = randomUUID()
    const args = { p_action: action, p_request_id: requestId, p_payload: payload, p_idempotency_key: key }
    const auth = await actor.client.auth.getUser()
    assert.ifError(auth.error)
    assert.equal(auth.data.user?.id, actor.authUserId, 'COMBINED_STRICT_SWAP_AUTH_ACTOR_MISMATCH')
    const response = await actor.client.rpc('shift_swap_operation_v1', args).single()
    if (response.error) return { error: response.error, args, key }
    assert.ok(response.data?.id, 'COMBINED_STRICT_SWAP_RESPONSE_ID_REQUIRED')
    const receipts = (await pool.query(`select actor_id,idempotency_key,action,request_id,request_payload,response,created_at
      from private.rc19_swap_operation_receipts where actor_id=$1 and idempotency_key=$2::uuid`,
    [actor.businessUserId, key])).rows
    assert.equal(receipts.length, 1, 'COMBINED_STRICT_SWAP_RECEIPT_CARDINALITY')
    const receipt = receipts[0]
    assert.equal(receipt.actor_id, actor.businessUserId)
    assert.equal(receipt.idempotency_key, key)
    assert.equal(receipt.action, action)
    assert.equal(receipt.request_id, requestId)
    assert.deepEqual(receipt.request_payload, payload)
    assert.deepEqual(receipt.response, response.data)
    const refreshed = await actor.client.auth.getUser()
    assert.ifError(refreshed.error)
    assert.equal(refreshed.data.user?.id, actor.authUserId, 'COMBINED_STRICT_SWAP_AUTH_SESSION_LOST')
    const saved = { actor_business_user_id: actor.businessUserId, actor_auth_user_id: actor.authUserId,
      action, request: args, response: response.data, postgres_receipt: receipt }
    operations.push(saved)
    return { data: response.data, receipt }
  }
  const roster = async () => (await pool.query(`select id,shift_id,user_id,operational_role,status,staffing_segment_id,version
    from public.shift_registrations where shift_id=$1 order by created_at,id`, [shift.id])).rows
  const readShiftEligibilitySnapshot = async label => {
    await ensureFreshSessions()
    const auth = await member.client.auth.getUser()
    assert.ifError(auth.error)
    assert.equal(auth.data.user?.id, member.authUserId, `COMBINED_STRICT_${label}_MEMBER_AUTH`)
    const database = (await pool.query(`select shift.id,shift.status,shift.status_mode,shift.version,
        shift.registration_cutoff_at,shift.start_at,shift.end_at,observed.observed_at,
        observed.observed_at as database_clock,
        case when shift.status_mode='auto' then
          case when observed.observed_at>=shift.end_at then 'completed'
            when observed.observed_at>=shift.start_at then 'live'
            when observed.observed_at>=shift.registration_cutoff_at then 'preparing'
            else 'scheduled' end
          else shift.status end as effective_status
      from public.shifts shift cross join lateral (select clock_timestamp() as observed_at)
        observed where shift.id=$1`, [shift.id])).rows[0]
    assert.ok(database, `COMBINED_STRICT_${label}_SHIFT_POSTGRES_READBACK`)
    assert.ok(database.registration_cutoff_at, `COMBINED_STRICT_${label}_REGISTRATION_CUTOFF_REQUIRED`)
    assert.ok(['auto', 'manual'].includes(database.status_mode), `COMBINED_STRICT_${label}_STATUS_MODE_REQUIRED`)
    const memberRead = await member.client.from('shifts')
      .select('id,status,status_mode,version,registration_cutoff_at,start_at,end_at')
      .eq('id', shift.id).single()
    assert.ifError(memberRead.error)
    assert.equal(memberRead.data?.id, shift.id, `COMBINED_STRICT_${label}_MEMBER_SHIFT_READ`)
    assert.equal(memberRead.data?.status, database.status, `COMBINED_STRICT_${label}_MEMBER_STATUS_DIVERGENCE`)
    assert.equal(memberRead.data?.status_mode, database.status_mode, `COMBINED_STRICT_${label}_MEMBER_STATUS_MODE_DIVERGENCE`)
    assert.equal(memberRead.data?.version, database.version, `COMBINED_STRICT_${label}_MEMBER_VERSION_DIVERGENCE`)
    assert.equal(Date.parse(memberRead.data?.registration_cutoff_at), Date.parse(database.registration_cutoff_at),
      `COMBINED_STRICT_${label}_MEMBER_REGISTRATION_CUTOFF_DIVERGENCE`)
    assert.equal(Date.parse(memberRead.data?.start_at), Date.parse(database.start_at),
      `COMBINED_STRICT_${label}_MEMBER_START_DIVERGENCE`)
    assert.equal(Date.parse(memberRead.data?.end_at), Date.parse(database.end_at),
      `COMBINED_STRICT_${label}_MEMBER_END_DIVERGENCE`)
    assert.ok(['scheduled', 'preparing', 'live', 'completed'].includes(database.effective_status),
      `COMBINED_STRICT_${label}_EFFECTIVE_STATUS_INVALID`)
    return {
      label,
      member_auth_user_id: auth.data.user.id,
      member_business_user_id: member.businessUserId,
      member_can_read: true,
      postgres: database,
      member_api: memberRead.data,
    }
  }

  assert.equal(initialK01Assignment.shift_id, shift.id)
  assert.equal(initialK01Assignment.staffing_segment_id, segments[0].id)
  assert.equal(initialK01Assignment.user_id, segmentMember.businessUserId)
  assert.equal(initialK02Assignment.staffing_segment_id, segments[1].id)
  assert.equal(initialK02Assignment.user_id, member.businessUserId)
  assert.equal(initialK03Assignment.staffing_segment_id, segments[2].id)
  assert.equal(initialK03Assignment.user_id, member.businessUserId)

  const shiftStateBeforeCutoff = await readShiftEligibilitySnapshot('BEFORE_CUTOFF')
  assert.ok(Date.parse(shiftStateBeforeCutoff.postgres.start_at) === shiftStartAt,
    'COMBINED_STRICT_BEFORE_CUTOFF_START_AT_MISMATCH')
  assert.ok(Date.parse(shiftStateBeforeCutoff.postgres.observed_at) < cutoffAt,
    'COMBINED_STRICT_BEFORE_CUTOFF_CLOCK_ALREADY_PASSED')
  assert.ok(['scheduled', 'preparing'].includes(shiftStateBeforeCutoff.postgres.status),
    'COMBINED_STRICT_BEFORE_CUTOFF_INVALID_STATUS')

  const beforePass = await roster()
  const passPayload = { source_registration_id: initialK01Assignment.id, mode: 'replacement', target_shift_id: null,
    replacement_staff_id: replacementMember.businessUserId, counterpart_registration_id: null,
    reason: 'Strict same-fixture K01 Daily PASS', notes: 'Authenticated real-time acceptance' }
  const preflight = await segmentMember.client.rpc('check_shift_swap_conflict', {
    p_source_registration_id: initialK01Assignment.id, p_mode: 'replacement',
    p_replacement_staff_id: replacementMember.businessUserId, p_target_shift_id: null,
    p_counterpart_registration_id: null,
  })
  assert.ifError(preflight.error)
  assert.equal(preflight.data, 'VERIFIED_CLEAR', 'COMBINED_STRICT_PASS_PREFLIGHT')
  const created = await operation(segmentMember, 'create', null, passPayload)
  assert.ok(created.data, 'COMBINED_STRICT_PASS_CREATE_FAILED')
  const accepted = await operation(replacementMember, 'accept', created.data.id,
    { expected_version: created.data.version, notes: 'Accept K01 Daily PASS' })
  assert.ok(accepted.data, 'COMBINED_STRICT_PASS_ACCEPT_FAILED')
  const approved = await operation(leader, 'approve', created.data.id,
    { expected_version: accepted.data.version, notes: 'Leader approval before Daily PASS cutoff' })
  assert.ok(approved.data, 'COMBINED_STRICT_PASS_APPROVAL_FAILED')
  assert.equal(approved.data.status, 'completed')
  const approvedAt = Date.parse(approved.receipt.created_at)
  assert.ok(approvedAt <= cutoffAt, 'COMBINED_STRICT_PASS_APPROVED_AFTER_CUTOFF')

  const passedRoster = await roster()
  const removedK01 = passedRoster.find(row => row.id === initialK01Assignment.id)
  assert.ok(['cancelled', 'removed'].includes(removedK01?.status), 'COMBINED_STRICT_PASS_SOURCE_NOT_SUPERSEDED')
  const passedK01 = passedRoster.find(row => row.user_id === replacementMember.businessUserId
    && row.staffing_segment_id === segments[0].id && ACTIVE.includes(row.status))
  assert.ok(passedK01, 'COMBINED_STRICT_PASS_RECIPIENT_ASSIGNMENT_MISSING')
  assert.deepEqual(passedRoster.filter(row => row.id === initialK02Assignment.id || row.id === initialK03Assignment.id),
    beforePass.filter(row => row.id === initialK02Assignment.id || row.id === initialK03Assignment.id),
    'COMBINED_STRICT_PASS_CHANGED_UNRELATED_SEGMENTS')

  await awaitDatabaseBoundary(cutoffAt + 1000, shiftStartAt - 1000, Math.max(1, cutoffAt + 5000 - await readDatabaseClock()))
  const afterCutoffAt = await readDatabaseClock()
  assert.ok(afterCutoffAt < shiftStartAt, 'COMBINED_STRICT_CUTOFF_TEST_AFTER_SHIFT_START')
  assert.ok(afterCutoffAt >= cutoffAt, 'COMBINED_STRICT_CUTOFF_TEST_BEFORE_CUTOFF')
  const shiftStateAfterCutoff = await readShiftEligibilitySnapshot('AFTER_CUTOFF')
  assert.ok(Date.parse(shiftStateAfterCutoff.postgres.observed_at) >= cutoffAt,
    'COMBINED_STRICT_AFTER_CUTOFF_CLOCK_BEFORE_CUTOFF')
  assert.ok(Date.parse(shiftStateAfterCutoff.postgres.observed_at) < shiftStartAt,
    'COMBINED_STRICT_AFTER_CUTOFF_CLOCK_AFTER_START')
  assert.ok(['scheduled', 'preparing'].includes(shiftStateAfterCutoff.postgres.status),
    'COMBINED_STRICT_AFTER_CUTOFF_INVALID_STATUS')
  const negativeKey = randomUUID()
  const negativePayload = { source_registration_id: initialK03Assignment.id, mode: 'replacement', target_shift_id: null,
    replacement_staff_id: segmentMember.businessUserId, counterpart_registration_id: null,
    reason: 'Strict same-fixture post-cutoff negative', notes: 'Must be denied by the Daily PASS policy' }
  const beforeNegativeRoster = await roster()
  const beforeNegativeRequests = (await pool.query('select count(*)::integer as count from public.swap_requests where source_registration_id=$1',
    [initialK03Assignment.id])).rows[0].count
  const negative = await member.client.rpc('shift_swap_operation_v1', {
    p_action: 'create', p_request_id: null, p_payload: negativePayload, p_idempotency_key: negativeKey,
  }).single()
  assert.equal(negative.error?.code, 'P0001', 'COMBINED_STRICT_POST_CUTOFF_PASS_SQLSTATE')
  assert.equal(negative.error?.message, 'DAILY_PASS_DEADLINE_EXCEEDED', 'COMBINED_STRICT_POST_CUTOFF_PASS_REASON')
  const negativeAfter = await pool.query(`select
      (select count(*)::integer from public.swap_requests where source_registration_id=$1) as request_count,
      (select count(*)::integer from private.rc19_swap_operation_receipts where actor_id=$2 and idempotency_key=$3::uuid) as receipt_count`,
    [initialK03Assignment.id, member.businessUserId, negativeKey])
  assert.deepEqual(negativeAfter.rows, [{ request_count: beforeNegativeRequests, receipt_count: 0 }],
    'COMBINED_STRICT_POST_CUTOFF_NEGATIVE_PERSISTED')
  assert.deepEqual(await roster(), beforeNegativeRoster, 'COMBINED_STRICT_POST_CUTOFF_NEGATIVE_MUTATED_ROSTER')

  const exchangeClock = await readDatabaseClock()
  assert.ok(exchangeClock < shiftStartAt, 'COMBINED_STRICT_EXCHANGE_AFTER_SHIFT_START')
  const exchangePreflight = await replacementMember.client.rpc('check_shift_swap_conflict', {
    p_source_registration_id: passedK01.id, p_mode: 'exchange', p_replacement_staff_id: null,
    p_target_shift_id: shift.id, p_counterpart_registration_id: initialK02Assignment.id,
  })
  assert.ifError(exchangePreflight.error)
  assert.equal(exchangePreflight.data, 'VERIFIED_CLEAR', 'COMBINED_STRICT_EXCHANGE_PREFLIGHT')
  const exchangePayload = { source_registration_id: passedK01.id, mode: 'exchange', target_shift_id: shift.id,
    replacement_staff_id: null, counterpart_registration_id: initialK02Assignment.id,
    reason: 'Strict same-fixture reciprocal K01/K02 exchange', notes: 'Persisted segment identity stays canonical' }
  const exchange = await operation(replacementMember, 'create', null, exchangePayload)
  assert.ok(exchange.data, 'COMBINED_STRICT_EXCHANGE_CREATE_FAILED')
  const exchangeAccepted = await operation(member, 'accept', exchange.data.id,
    { expected_version: exchange.data.version, notes: 'Accept reciprocal K01/K02 exchange' })
  assert.ok(exchangeAccepted.data, 'COMBINED_STRICT_EXCHANGE_ACCEPT_FAILED')
  const exchangeApproved = await operation(leader, 'approve', exchange.data.id,
    { expected_version: exchangeAccepted.data.version, notes: 'Leader approves reciprocal K01/K02 exchange' })
  assert.ok(exchangeApproved.data, 'COMBINED_STRICT_EXCHANGE_APPROVAL_FAILED')
  assert.equal(exchangeApproved.data.status, 'completed')
  assert.ok(Date.parse(exchangeApproved.receipt.created_at) < shiftStartAt,
    'COMBINED_STRICT_EXCHANGE_APPROVED_AFTER_SHIFT_START')

  const finalRoster = await roster()
  const finalAssignments = finalRoster.filter(row => ACTIVE.includes(row.status))
  const finalK01 = finalAssignments.find(row => row.staffing_segment_id === segments[0].id)
  const finalK02 = finalAssignments.find(row => row.staffing_segment_id === segments[1].id)
  const finalK03 = finalAssignments.find(row => row.staffing_segment_id === segments[2].id)
  assert.equal(finalAssignments.length, 3, 'COMBINED_STRICT_FINAL_ASSIGNMENT_CARDINALITY')
  assert.equal(finalK01?.user_id, member.businessUserId, 'COMBINED_STRICT_FINAL_K01_ACTOR')
  assert.equal(finalK02?.user_id, replacementMember.businessUserId, 'COMBINED_STRICT_FINAL_K02_ACTOR')
  assert.equal(finalK03?.user_id, member.businessUserId, 'COMBINED_STRICT_FINAL_K03_ACTOR')
  for (const row of finalAssignments) assert.equal(row.shift_id, shift.id)
  const requests = (await pool.query(`select id,mode,status,source_registration_id,counterpart_registration_id,
      source_shift_id,target_shift_id,requester_id,counterpart_id,replacement_staff_id,version
    from public.swap_requests where id=any($1::text[]) order by id`, [[created.data.id, exchange.data.id]])).rows
  assert.equal(requests.length, 2, 'COMBINED_STRICT_PASS_SWAP_REQUEST_READBACK')
  assert.ok(requests.every(row => row.status === 'completed' && row.source_shift_id === shift.id),
    'COMBINED_STRICT_PASS_SWAP_REQUEST_STATE')
  assert.equal(requests.find(row => row.mode === 'replacement')?.source_registration_id, initialK01Assignment.id)
  assert.equal(requests.find(row => row.mode === 'exchange')?.counterpart_registration_id, initialK02Assignment.id)
  const segmentReadback = (await pool.query(`select id,shift_id,segment_index,start_at,end_at
    from public.shift_staffing_segments where shift_id=$1 order by segment_index`, [shift.id])).rows
  assert.deepEqual(segmentReadback.map(row => row.id), segments.map(segment => segment.id),
    'COMBINED_STRICT_PASS_SWAP_CHANGED_SEGMENT_IDENTITY')
  const approvedReceiptTime = new Date(approvedAt).toISOString()
  const evidence = {
    status: 'PASS', shift_id: shift.id, segment_ids: segmentReadback.map(row => row.id),
    cutoff_at: new Date(cutoffAt).toISOString(), actual_database_clock_after_cutoff: new Date(afterCutoffAt).toISOString(),
    shift_start_at: new Date(shiftStartAt).toISOString(), positive_approval_receipt_at: approvedReceiptTime,
    positive_daily_pass: { request_id: created.data.id, approved_before_cutoff: true,
      final_status: approved.data.status, operation_receipts: operations.slice(0, 3) },
    negative_daily_pass: { status: 'DENIED', sqlstate: negative.error.code, error_code: negative.error.message,
      request_count_before: beforeNegativeRequests, independent_postgres_readback: negativeAfter.rows[0],
      roster_unchanged: true },
    scheduler_and_member_readback: {
      registration_cutoff_at: shiftStateBeforeCutoff.postgres.registration_cutoff_at,
      status_mode: shiftStateBeforeCutoff.postgres.status_mode,
      before_two_hour_pass_cutoff: shiftStateBeforeCutoff,
      after_two_hour_pass_cutoff: shiftStateAfterCutoff,
      status_transition_observed: shiftStateBeforeCutoff.postgres.status !== shiftStateAfterCutoff.postgres.status,
      scheduler_transition_is_not_assumed: true,
    },
    reciprocal_exchange: { request_id: exchange.data.id, final_status: exchangeApproved.data.status,
      operation_receipts: operations.slice(3), independent_request_readback: requests },
    final_assignment_postgres_readback: finalAssignments,
    segment_identity_postgres_readback: segmentReadback,
    credentials_included: false,
  }
  return { assignment: finalK01, k02Assignment: finalK02, k03Assignment: finalK03,
    operations, evidence }
}
