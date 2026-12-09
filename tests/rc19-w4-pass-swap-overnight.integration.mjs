import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createTemporalApprovalFixture, apiRequest, responseBody } from './rc19-w4-temporal-approval-fixture.mjs'
import { seedTemporalAgencyFixture } from './rc19-w4-temporal-agency-fixture.mjs'
import { createWorkforcePayrollHandler } from '../lib/server/workforcePayrollHandler.ts'
import { createSupabaseShiftRepository } from '../lib/services/supabaseShiftService.ts'
import { normalizeScheduleImportResult } from '../lib/utils/scheduleImportPreview.ts'
import { parseScheduleRows } from '../lib/utils/excelUtils.ts'

const moduleSha256 = createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex')
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const ok = (result, code) => {
  const safeMessage=/^[A-Z][A-Z0-9_]{3,110}$/u.test(result.error?.message??'')?':'+result.error.message:''
  assert.ifError(result.error&&new Error(code+':'+result.error.code+safeMessage))
  assert.ok(result.data)
  return result.data
}

// Supplements the previously passed lifecycle suite; it does not rerun it.
// Historical receipts are synthetic setup, never proof of normal photo/provider
// capture. All swap actions and payroll operations use actual GoTrue actors.
test('RC19 W4: overnight PASS and reciprocal exchange preserve nonempty locked history', async () => {
  let fixture, stage = 'guarded_canonical_fixture'
  const cases = [], operations = []
  try {
    fixture = await createTemporalApprovalFixture()
    const { service, pool, marker, member, other, creator, administrator, leader,
      resolveUser, brandId, platformId, actualId, shift: historyShift, shiftDate } = fixture
    const payroll = createWorkforcePayrollHandler({ createClient: () => service,
      createSessionClient: async () => administrator.client, resolveUser, isEnabled: () => true })
    const post = (actor, body) => payroll.POST(apiRequest('/api/workforce/payroll', actor.token, body))
    stage = 'nonempty_locked_historical_payroll'
    await responseBody(await post(administrator, { action: 'register_rate', staff_id: member.businessUserId,
      operational_role: 'technical', effective_from: shiftDate, effective_through: null, vnd_per_hour: 360000,
      overtime_multiplier_basis_points: 10000, approval_note: 'Synthetic immutable history for overnight swap acceptance' }), 'SWAP_OVERNIGHT_RATE', 201)
    const period = (await responseBody(await post(administrator, { action: 'create_period', period_start: shiftDate,
      period_end: shiftDate }), 'SWAP_OVERNIGHT_PERIOD', 201)).period
    await responseBody(await post(administrator, { action: 'auto_calculate_draft', period_id: period.id }), 'SWAP_OVERNIGHT_CALCULATE', 201)
    for (const [actor, from, to] of [[creator, 'draft', 'reviewed'], [administrator, 'reviewed', 'confirmed'],
      [creator, 'confirmed', 'payroll_ready'], [administrator, 'payroll_ready', 'locked']]) {
      await responseBody(await post(actor, { action: 'transition', period_id: period.id, expected_status: from,
        target_status: to, reason: 'Preserve independently locked historical payroll through future overnight swaps' }), 'SWAP_OVERNIGHT_LOCK')
    }
    const readHistory = async () => (await pool.query(`select to_jsonb(a) as actual,
      (select to_jsonb(p) from public.workforce_payroll_periods p where p.id=$2) as period,
      (select jsonb_agg(to_jsonb(l) order by l.id) from public.workforce_payroll_lines l where l.segment_id=a.id) as lines,
      (select jsonb_agg(to_jsonb(e) order by e.id) from public.self_attendance_events e where e.assignment_id=a.assignment_id) as attendance,
      (select jsonb_agg(to_jsonb(p) order by p.id) from public.self_attendance_photo_evidence p where p.assignment_id=a.assignment_id) as photos,
      (select to_jsonb(r) from public.shift_registrations r where r.id=a.assignment_id) as registration
      from public.workforce_actual_segments a where a.id=$1`, [actualId, period.id])).rows
    const before = await readHistory()
    assert.equal(before.length, 1)
    assert.equal(before[0].period.status, 'locked')
    assert.equal(before[0].actual.review_status, 'approved')
    assert.equal(before[0].lines.length, 1)
    assert.equal(before[0].lines[0].period_id, period.id)
    assert.equal(before[0].lines[0].segment_id, actualId)
    assert.equal(before[0].lines[0].actual_seconds, 7200)
    assert.equal(Number(before[0].lines[0].net_vnd), 720000)
    assert.equal(before[0].attendance.length, 2)
    assert.equal(before[0].photos.length, 2)

    stage='canonical_business_date_ict'
    const dbClock=(await pool.query('select clock_timestamp() as instant')).rows[0].instant
    const dateParts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',
      year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(Date.parse(dbClock)+86400000)).map(part=>[part.type,part.value]))
    const businessDate=dateParts.year+'-'+dateParts.month+'-'+dateParts.day
    assert.match(businessDate,/^\d{4}-\d{2}-\d{2}$/u,'SWAP_OVERNIGHT_BUSINESS_DATE_FORMAT')
    const expectedEndDate=new Date(Date.parse(businessDate+'T00:00:00Z')+86400000).toISOString().slice(0,10)
    const start=Date.parse(businessDate+'T23:00:00+07:00')
    const brandName=ok(await service.from('brands').select('name').eq('id',brandId).single(),'SWAP_OVERNIGHT_BRAND').name
    const platformName=ok(await service.from('platforms').select('name').eq('id',platformId).single(),'SWAP_OVERNIGHT_PLATFORM').name
    const sourceRow={
      Date:businessDate,Time:'23:00 - 02:00',Brand:brandName,Platform:platformName,
      'Shift title':'Synthetic overnight swap '+marker,'Execution Source':'Internal',
      Host:'',Support:'',Technical:'','Host count':0,'Support count':0,'Technical count':1,
      custom_fields:{'Khung nhân sự':'K01 23:00 - 24:00 H0 T0 KT1\nK02 00:00 - 01:00 H0 T0 KT1\nK03 01:00 - 02:00 H0 T0 KT1','Số khung':'3'},
    }
    stage='parse_schedule_rows_normalized_preview'
    const parse=row=>normalizeScheduleImportResult(parseScheduleRows([row],{
      brands:new Map([[brandName,brandId]]),platforms:new Map([[platformName,platformId]]),campaigns:new Map(),
    }))
    const parsed=parse(sourceRow)
    assert.equal(parsed.errors.length,0,'SWAP_OVERNIGHT_PREVIEW_ERRORS')
    assert.equal(parsed.validShifts.length,1,'SWAP_OVERNIGHT_PREVIEW_CARDINALITY')
    const previewProjection=value=>({date:value.date,end_date:value.end_date,start_time:value.start_time,end_time:value.end_time,
      start_at:value.start_at,end_at:value.end_at,staffing_segments:value.staffing_segments})
    const preview=previewProjection(parsed.validShifts[0])
    assert.equal(preview.date,businessDate,'SWAP_OVERNIGHT_PREVIEW_BUSINESS_DATE')
    assert.equal(preview.end_date,expectedEndDate,'SWAP_OVERNIGHT_PREVIEW_END_DATE')
    assert.equal(Date.parse(preview.start_at),start,'SWAP_OVERNIGHT_PREVIEW_START')
    assert.equal(Date.parse(preview.end_at),start+3*3600000,'SWAP_OVERNIGHT_PREVIEW_END')
    assert.deepEqual(preview.staffing_segments.map(segment=>[segment.start_time,segment.end_time]),[
      ['23:00','00:00'],['00:00','01:00'],['01:00','02:00'],
    ],'SWAP_OVERNIGHT_PREVIEW_SEGMENTS')
    const midnightAlias=parse({...sourceRow,custom_fields:{...sourceRow.custom_fields,
      'Khung nhân sự':sourceRow.custom_fields['Khung nhân sự'].replace('23:00 - 24:00','23:00 - 00:00')}})
    assert.equal(midnightAlias.errors.length,0,'SWAP_OVERNIGHT_MIDNIGHT_ALIAS_PREVIEW_ERRORS')
    assert.equal(midnightAlias.validShifts.length,1,'SWAP_OVERNIGHT_MIDNIGHT_ALIAS_CARDINALITY')
    assert.deepEqual(previewProjection(midnightAlias.validShifts[0]),preview,'SWAP_OVERNIGHT_MIDNIGHT_ALIAS_CHANGED_TIME')
    stage='canonical_repository_create'
    const repository=createSupabaseShiftRepository(creator.client)
    const shift=await repository.create(parsed.validShifts[0])
    assert.ok(shift.id,'SWAP_OVERNIGHT_CREATE_ID_REQUIRED')
    stage='canonical_agency_fixture'
    const agencyId=seedTemporalAgencyFixture({databaseContainer:fixture.databaseContainer,marker,
      shiftId:shift.id,brandId,shiftDate:businessDate,actorIds:[member.businessUserId,other.businessUserId,leader.businessUserId]})
    stage='independent_postgres_segment_readback'
    const parent=(await pool.query('select id,date,end_date,start_at,end_at,authoritative_agency_id from public.shifts where id=$1',[shift.id])).rows
    assert.equal(parent.length,1,'SWAP_OVERNIGHT_PARENT_CARDINALITY')
    assert.equal(parent[0].date,businessDate,'SWAP_OVERNIGHT_PERSISTED_BUSINESS_DATE')
    assert.equal(parent[0].end_date,expectedEndDate,'SWAP_OVERNIGHT_PERSISTED_END_DATE')
    assert.equal(parent[0].authoritative_agency_id,agencyId,'SWAP_OVERNIGHT_PERSISTED_AGENCY')
    const segments=(await pool.query('select id,segment_index,start_at,end_at from public.shift_staffing_segments where shift_id=$1 order by segment_index',[shift.id])).rows
    assert.equal(segments.length,3,'SWAP_OVERNIGHT_SEGMENT_CARDINALITY')
    stage='real_lead_time_and_exact_overnight_boundaries'
    assert.ok(start-Date.parse(dbClock)>2*3600000,'SWAP_OVERNIGHT_REAL_LEAD_TIME')
    assert.equal(Date.parse(parent[0].start_at),start,'SWAP_OVERNIGHT_PARENT_START')
    assert.equal(Date.parse(parent[0].end_at),start+3*3600000,'SWAP_OVERNIGHT_PARENT_END')
    for(let i=0;i<3;i++){
      assert.equal(segments[i].segment_index,i+1,'SWAP_OVERNIGHT_SEGMENT_INDEX')
      assert.equal(Date.parse(segments[i].start_at),start+i*3600000,'SWAP_OVERNIGHT_SEGMENT_START')
      assert.equal(Date.parse(segments[i].end_at),start+(i+1)*3600000,'SWAP_OVERNIGHT_SEGMENT_END')
    }
    stage='canonical_segment_assignment'
    const assign = async (actor, segment) => {
      const version = (await pool.query('select version from public.shifts where id=$1', [shift.id])).rows[0].version
      return ok(await creator.client.rpc('manual_assign_shift_staff_to_segment', { p_shift_id: shift.id,
        p_user_id: actor.businessUserId, p_role: 'technical', p_notes: 'Exact overnight segment fixture',
        p_expected_version: version, p_staffing_segment_id: segment.id }).single(), 'SWAP_OVERNIGHT_ASSIGN')
    }
    const source = await assign(member, segments[0]), counterpart = await assign(member, segments[1])
    const retained = await assign(other, segments[2])
    const roster = async () => (await pool.query('select id,user_id,operational_role,status,staffing_segment_id from public.shift_registrations where shift_id=$1 order by id', [shift.id])).rows
    const initialRoster = await roster()
    const invoke = async (actor, action, requestId, payload) => {
      const key = randomUUID()
      const args = { p_action: action, p_request_id: requestId, p_payload: payload, p_idempotency_key: key }
      const result = ok(await actor.client.rpc('shift_swap_operation_v1', args).single(), 'SWAP_OVERNIGHT_' + action.toUpperCase())
      const receipt = (await pool.query('select actor_id,idempotency_key,action,request_id,request_payload,response from private.rc19_swap_operation_receipts where actor_id=$1 and idempotency_key=$2::uuid', [actor.businessUserId, key])).rows
      assert.equal(receipt.length, 1)
      assert.equal(receipt[0].actor_id, actor.businessUserId)
      assert.equal(receipt[0].action, action)
      assert.equal(receipt[0].request_id, requestId)
      assert.deepEqual(receipt[0].request_payload, payload)
      assert.deepEqual(receipt[0].response, result)
      assert.deepEqual(await readHistory(), before, 'SWAP_OVERNIGHT_MUTATED_LOCKED_HISTORY')
      operations.push({ actor_id: actor.businessUserId, auth_user_id: actor.authUserId, request: args, response: result, postgres_receipt: receipt[0] })
      return result
    }
    stage = 'overnight_exact_segment_pass'
    const passPayload = { source_registration_id: source.id, mode: 'replacement', target_shift_id: null,
      replacement_staff_id: other.businessUserId, counterpart_registration_id: null,
      reason: 'Synthetic overnight exact segment PASS', notes: 'Preserve independent locked history' }
    assert.equal(ok(await member.client.rpc('check_shift_swap_conflict', { p_source_registration_id: source.id,
      p_mode: 'replacement', p_replacement_staff_id: other.businessUserId, p_target_shift_id: null,
      p_counterpart_registration_id: null }), 'SWAP_OVERNIGHT_PREFLIGHT'), 'VERIFIED_CLEAR')
    const requested = await invoke(member, 'create', null, passPayload)
    const accepted = await invoke(other, 'accept', requested.id, { expected_version: requested.version, notes: 'Accept exact K01 overnight segment' })
    const completed = await invoke(leader, 'approve', requested.id, { expected_version: accepted.version, notes: 'Scoped Leader approves overnight PASS' })
    assert.equal(completed.status, 'completed')
    const passedRoster = await roster()
    assert.equal(passedRoster.find(r => r.id === source.id).status, 'cancelled')
    const passedAssignment = passedRoster.find(r => r.user_id === other.businessUserId && r.staffing_segment_id === segments[0].id && r.status === 'approved')
    assert.ok(passedAssignment)
    for (const id of [counterpart.id, retained.id]) assert.deepEqual(passedRoster.find(r => r.id === id), initialRoster.find(r => r.id === id))
    cases.push({ id: 'SWAP-OVERNIGHT-PASS', status: 'PASS', request_id: completed.id,
      source_assignment_id: source.id, recipient_assignment_id: passedAssignment.id, segment_id: segments[0].id, postgres_readback: passedRoster })

    stage = 'overnight_reciprocal_segment_exchange'
    assert.equal(ok(await other.client.rpc('check_shift_swap_conflict', { p_source_registration_id: passedAssignment.id,
      p_mode: 'exchange', p_replacement_staff_id: null, p_target_shift_id: shift.id,
      p_counterpart_registration_id: counterpart.id }), 'SWAP_OVERNIGHT_EXCHANGE_PREFLIGHT'), 'VERIFIED_CLEAR')
    const exchange = await invoke(other, 'create', null, { source_registration_id: passedAssignment.id, mode: 'exchange',
      target_shift_id: shift.id, replacement_staff_id: null, counterpart_registration_id: counterpart.id,
      reason: 'Synthetic reciprocal overnight K01 and K02 exchange', notes: 'K03 must remain unchanged' })
    const exchangeAccepted = await invoke(member, 'accept', exchange.id, { expected_version: exchange.version, notes: 'Accept reciprocal overnight exchange' })
    const exchangeCompleted = await invoke(leader, 'approve', exchange.id, { expected_version: exchangeAccepted.version, notes: 'Scoped Leader approves exact reciprocal segments' })
    assert.equal(exchangeCompleted.status, 'completed')
    const finalRoster = await roster()
    assert.equal(finalRoster.find(r => r.id === passedAssignment.id).status, 'cancelled')
    assert.equal(finalRoster.find(r => r.id === counterpart.id).status, 'cancelled')
    const active = finalRoster.filter(r => ['approved', 'manually_assigned'].includes(r.status))
    assert.equal(active.length, 3)
    assert.deepEqual(active.map(r => [r.staffing_segment_id, r.user_id]).sort(), [
      [segments[0].id, member.businessUserId], [segments[1].id, other.businessUserId], [segments[2].id, other.businessUserId],
    ].sort())
    assert.deepEqual(finalRoster.find(r => r.id === retained.id), initialRoster.find(r => r.id === retained.id))
    const persisted = (await pool.query('select id,status,source_registration_id,counterpart_registration_id,version from public.swap_requests where id=any($1::text[]) order by id', [[completed.id, exchangeCompleted.id]])).rows
    assert.equal(persisted.length, 2)
    assert.ok(persisted.every(r => r.status === 'completed'))
    assert.equal(persisted.find(r => r.id === completed.id).source_registration_id, source.id)
    assert.equal(persisted.find(r => r.id === exchangeCompleted.id).source_registration_id, passedAssignment.id)
    assert.equal(persisted.find(r => r.id === exchangeCompleted.id).counterpart_registration_id, counterpart.id)
    cases.push({ id: 'SWAP-OVERNIGHT-EXCHANGE', status: 'PASS', request_id: exchangeCompleted.id, postgres_readback: finalRoster, requests: persisted })
    const after = await readHistory()
    assert.deepEqual(after, before)
    const futureWork = (await pool.query('select (select count(*)::integer from public.self_attendance_events where shift_id=$1) as attendance_count,(select count(*)::integer from public.workforce_actual_segments where shift_id=$1) as actual_count', [shift.id])).rows[0]
    assert.deepEqual(futureWork, { attendance_count: 0, actual_count: 0 })
    cases.push({ id: 'SWAP-NONEMPTY-HISTORY', status: 'PASS', before_sha256: hash(before), after_sha256: hash(after),
      historical_shift_id: historyShift.id, historical_actual_id: actualId, historical_payroll_line_id: before[0].lines[0].id,
      independent_postgres_readback: after, future_shift_work: futureWork })
    mkdirSync(fixture.evidenceDir, { recursive: true })
    writeFileSync(join(fixture.evidenceDir, 'rc19-w4-swap-overnight-' + marker + '.json'), JSON.stringify({
      schema: 'rc19-w4-swap-overnight/v1', status: 'SCOPED_PASS', application_sha: fixture.actualApplicationSha,
      module_sha256: moduleSha256, fixture_sha256: fixture.fixture_sha256, runtime_marker: marker,
      shift_id: shift.id, business_date: businessDate, agency_id: agencyId, brand_id: brandId, segments, cases, operations,
      normalized_preview:preview,midnight_alias_equivalent:true,parent_postgres_readback:parent,
      evidence_scope: 'Actual GoTrue/RPC and independent PG17; synthetic historical photos, not normal capture/provider acceptance',
      full_06_04: false, expiry: 'POLICY_PENDING', credentials_included: false,
    }, null, 2) + '\n', { flag: 'wx' })
  } catch (error) {
    console.error('SWAP_OVERNIGHT_FAILURE_STAGE=' + stage)
    const code=String(error?.message??'').match(/SWAP_OVERNIGHT_[A-Z_]{3,90}(?::[0-9A-Z_]{3,110}){0,2}/u)?.[0]??null
    const scalar=value=>value===null||typeof value==='boolean'||typeof value==='number'?value:null
    console.error('SWAP_OVERNIGHT_DIAGNOSTIC '+JSON.stringify({code,expected:scalar(error?.expected),actual:scalar(error?.actual)}))
    throw error
  } finally { await fixture?.pool.end() }
})
