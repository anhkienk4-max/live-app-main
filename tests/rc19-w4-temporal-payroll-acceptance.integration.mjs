// Integration fixture adaptation of ec83a1a954e016e6c6d47ccc2296c9867add51d5; canonical Agency seed and independent historical date only.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { seedTemporalAgencyFixture, seedTemporalAttendanceFixture } from './rc19-w4-temporal-agency-fixture.mjs'
import { createAuthIdentity, isAuthBusinessIdentityConsistent, mapAuthIdentityToBusinessUser } from '../lib/auth/authIdentity.ts'
import { createWorkforceActualHandler } from '../lib/server/workforceActualHandler.ts'
import { createWorkforcePayrollHandler } from '../lib/server/workforcePayrollHandler.ts'
import { createMyPayslipHandler } from '../lib/server/myPayslipHandler.ts'
import { createSupabaseShiftRepository } from '../lib/services/supabaseShiftService.ts'
import { normalizeScheduleImportResult } from '../lib/utils/scheduleImportPreview.ts'
import { parseScheduleRows } from '../lib/utils/excelUtils.ts'

const reviewedApplicationSha = process.env.RC19_W4_TEMPORAL_APPLICATION_SHA || '41a9a960c9b6170f8ef16b88be021ea3e1f70ccb'
const testModuleSha256 = createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex')
const required = name => {
  const value = process.env[name]?.trim()
  assert.ok(value, `TEMPORAL_PAYROLL_REQUIRED_ENV_${name}`)
  return value
}
const requireOk = (result, operation) => {
  if (result?.error) throw new Error(`${operation}:${result.error.code ?? 'ERROR'}`)
  assert.notEqual(result?.data, null, `${operation}:EMPTY_RESULT`)
  return result.data
}

function readbackUrl() {
  const raw = required('RC19_W4_RUNTIME_DATABASE_URL')
  const url = new URL(raw)
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(url.hostname), 'DATABASE_URL_NOT_DISPOSABLE_LOOPBACK')
  assert.equal(url.port, '55432', 'DATABASE_URL_NOT_DISPOSABLE_PORT')
  assert.equal(url.pathname, '/postgres', 'DATABASE_URL_DATABASE_MISMATCH')
  assert.equal(url.username, 'postgres', 'DATABASE_URL_ROLE_MISMATCH')
  assert.ok(url.password, 'DATABASE_URL_PASSWORD_REQUIRED')
  return raw
}

// Independent read-only PostgreSQL access without an undeclared npm dependency.
// The container name and local connection URL are checked before any query.
function createReadOnlyPostgres(databaseContainer) {
  readbackUrl()
  assert.match(databaseContainer, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u)
  const quote = value => {
    assert.equal(typeof value, 'string', 'POSTGRES_READBACK_PARAMETER_TYPE')
    assert.match(value, /^[A-Za-z0-9_-]+$/u, 'POSTGRES_READBACK_PARAMETER_INVALID')
    return "'" + value + "'"
  }
  return {
    async query(statement, params = []) {
      assert.match(statement.trim(), /^select\s/iu, 'POSTGRES_READBACK_SELECT_REQUIRED')
      const sql = statement.replace(/\$(\d+)/gu, (_, index) => {
        const value = params[Number(index) - 1]
        return Array.isArray(value) ? 'ARRAY[' + value.map(quote).join(',') + ']' : quote(value)
      })
      const output = execFileSync('docker', [
        'exec', '-i', databaseContainer, 'psql', '-X', '-U', 'postgres', '-d', 'postgres',
        '-v', 'ON_ERROR_STOP=1', '-Atq',
      ], {
        input: "BEGIN READ ONLY; SELECT COALESCE(json_agg(row_to_json(q)), '[]'::json)::text FROM (" + sql + ") q; COMMIT;",
        encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000,
      }).trim()
      const rows = JSON.parse(output)
      assert.ok(Array.isArray(rows), 'POSTGRES_READBACK_ROWS_REQUIRED')
      return { rows }
    },
    async end() {},
  }
}

function apiRequest(path, token, body) {
  return new Request(`http://127.0.0.1${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Origin: 'http://127.0.0.1',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}

async function responseBody(response, operation, status = 200) {
  const body = await response.json()
  assert.equal(response.status, status, `${operation}:HTTP_${response.status}:${body?.error?.code ?? ''}`)
  return body
}

async function seedActor(service, runtimeUrl, anonKey, name, permission, operationalRoles = []) {
  const authUserId = randomUUID()
  const businessUserId = `tpay_${randomUUID().replaceAll('-', '').slice(0, 24)}`
  const email = `${businessUserId}@example.test`
  const password = `${randomUUID()}Aa9!`
  const created = await service.auth.admin.createUser({
    id: authUserId,
    email,
    password,
    email_confirm: true,
    app_metadata: { system_permission: permission, business_user_id: businessUserId },
    user_metadata: { full_name: `Temporal Payroll ${name}` },
  })
  assert.ifError(created.error)
  const inserted = await service.from('business_users').insert({
    id: businessUserId,
    auth_user_id: authUserId,
    email,
    full_name: `Temporal Payroll ${name}`,
    role: permission === 'member' ? 'staff' : permission,
    system_permission: permission,
    operational_roles: operationalRoles,
    status: 'active',
    account_status: 'active',
    email_verified: true,
    auth_provider: 'email',
  }).select('id,auth_user_id,email,full_name,role,system_permission,operational_roles,status,account_status,email_verified,auth_provider,join_date,created_at,updated_at').single()
  if (inserted.error) {
    await service.auth.admin.deleteUser(authUserId)
    assert.ifError(inserted.error)
  }

  const sessionClient = createClient(runtimeUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const signedIn = await sessionClient.auth.signInWithPassword({ email, password })
  assert.ifError(signedIn.error)
  const token = signedIn.data.session?.access_token
  assert.ok(token, `${name}:GOTRUE_SESSION_REQUIRED`)
  const verified = await sessionClient.auth.getUser(token)
  assert.ifError(verified.error)
  const identity = createAuthIdentity(verified.data.user)
  assert.ok(identity, `${name}:AUTH_IDENTITY_REQUIRED`)
  assert.equal(identity.business_user_id, businessUserId)
  assert.equal(identity.system_permission, permission)
  assert.ok(isAuthBusinessIdentityConsistent(identity, inserted.data))
  assert.ok(mapAuthIdentityToBusinessUser(identity, [inserted.data]))
  return { authUserId, businessUserId, email, permission, client: sessionClient, token }
}

async function directRead(pool, marker, segmentIds, periodId) {
  const query = await pool.query(`
    select a.id as segment_id, a.staff_id, a.review_status, a.version as segment_version,
      a.actual_start_at::text as persisted_start_at,a.actual_end_at::text as persisted_end_at,
      extract(epoch from (a.actual_end_at-a.actual_start_at))::text as raw_elapsed_seconds,
      extract(epoch from (date_trunc('second', a.actual_end_at) - date_trunc('second', a.actual_start_at)))::integer as persisted_worked_seconds,
      d.state as payroll_decision_state, d.preapproved_by, d.confirmed_by, d.segment_version as decision_segment_version,
      count(l.id)::integer as payroll_line_count,
      max(l.actual_seconds)::integer as payroll_actual_seconds,
      max(l.payable_seconds)::integer as payroll_payable_seconds,
      max(l.gross_vnd)::bigint as payroll_gross_vnd
    from public.workforce_actual_segments a
    left join public.workforce_payroll_segment_decisions d on d.segment_id = a.id
    left join public.workforce_payroll_lines l on l.segment_id = a.id and l.period_id = $2
    where a.id = any($1::text[])
    group by a.id, d.state, d.preapproved_by, d.confirmed_by, d.segment_version
    order by a.id
  `, [segmentIds, periodId])
  assert.equal(query.rows.length, segmentIds.length, 'DIRECT_POSTGRES_SEGMENT_READBACK_COUNT')
  const markerRead = await pool.query(
    'select marker from public.rc19_w4_application_runtime_probe where marker = $1', [marker],
  )
  assert.equal(markerRead.rows.length, 1, 'DIRECT_POSTGRES_RUNTIME_MARKER_MISMATCH')
  return query.rows
}

test('RC19 W4 A1/A3: authenticated exact-second actual work and Payroll approval eligibility', async () => {
  const actualApplicationSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
  assert.equal(actualApplicationSha, reviewedApplicationSha, 'CHECKED_OUT_APPLICATION_SOURCE_MISMATCH')
  assert.equal(required('RC19_W4_TEMPORAL_APPLICATION_SHA'), actualApplicationSha,
    'RUNTIME_APPLICATION_SHA_DOES_NOT_MATCH_CHECKED_OUT_SOURCE')
  const runtimeUrl = required('RC19_W4_RUNTIME_URL')
  const runtime = new URL(runtimeUrl)
  assert.equal(runtime.protocol, 'http:')
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(runtime.hostname), 'RUNTIME_URL_NOT_DISPOSABLE_LOOPBACK')
  assert.equal(runtime.port, '55421', 'RUNTIME_URL_NOT_APPROVED_TEST_PORT')
  const databaseContainer = required('RC19_W4_RUNTIME_DATABASE_CONTAINER')
  assert.match(databaseContainer, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u, 'DATABASE_CONTAINER_NOT_MARKED_DISPOSABLE')
  const marker = required('RC19_W4_RUNTIME_DATABASE_MARKER')
  assert.match(marker, /^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u, 'DATABASE_MARKER_INVALID')
  const anonKey = required('RC19_W4_RUNTIME_ANON_KEY')
  const serviceKey = required('RC19_W4_RUNTIME_SERVICE_ROLE_KEY')
  const evidenceDir = required('RC19_W4_TEMPORAL_EVIDENCE_DIR')
  const pool = createReadOnlyPostgres(databaseContainer)
  let executionStage = 'verify_runtime_identity'
  let actorIdentities = {}

  try {
    const runtimeDb = await pool.query('select current_database() as database, current_setting(\'server_version_num\')::integer as version_num')
    assert.equal(runtimeDb.rows[0]?.database, 'postgres', 'DATABASE_IDENTITY_MISMATCH')
    assert.equal(Math.trunc(runtimeDb.rows[0]?.version_num / 10000), 17, 'POSTGRES_17_REQUIRED')
    const markerRows = await pool.query(
      'select marker from public.rc19_w4_application_runtime_probe where marker = $1', [marker],
    )
    assert.equal(markerRows.rows.length, 1, 'DIRECT_POSTGRES_RUNTIME_MARKER_MISMATCH')

    const service = createClient(runtimeUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })
    const postgrestMarker = requireOk(await service.from('rc19_w4_application_runtime_probe')
      .select('marker').eq('marker', marker), 'POSTGREST_RUNTIME_MARKER_READBACK')
    assert.equal(postgrestMarker.length, 1, 'POSTGREST_DATABASE_IDENTITY_MISMATCH')

    const [creator, administrator, leader, member] = await Promise.all([
      seedActor(service, runtimeUrl, anonKey, 'FixtureAdmin', 'admin'),
      seedActor(service, runtimeUrl, anonKey, 'PayrollAdmin', 'admin'),
      seedActor(service, runtimeUrl, anonKey, 'PayrollLeader', 'leader'),
      seedActor(service, runtimeUrl, anonKey, 'Worker', 'member', ['technical']),
    ])
    actorIdentities = {
      fixture_admin: creator.businessUserId, approving_admin: administrator.businessUserId,
      leader: leader.businessUserId, member: member.businessUserId,
    }
    executionStage = 'provision_scoped_fixtures'
    const sessions = new Map([creator, administrator, leader, member].map(actor => [actor.token, actor.client]))
    const resolveUser = async request => {
      const token = request.headers.get('authorization')?.replace(/^Bearer\s+/iu, '')
      if (!token) return null
      const auth = createClient(runtimeUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      })
      const verified = await auth.auth.getUser(token)
      if (verified.error || !verified.data.user) return null
      const identity = createAuthIdentity(verified.data.user)
      if (!identity) return null
      const persisted = await service.from('business_users')
        .select('id,auth_user_id,email,full_name,role,system_permission,operational_roles,status,account_status,archived_at,deleted_at,join_date,created_at,updated_at')
        .eq('id', identity.business_user_id).maybeSingle()
      if (persisted.error || !persisted.data || !isAuthBusinessIdentityConsistent(identity, persisted.data)
        || !mapAuthIdentityToBusinessUser(identity, [persisted.data])) return null
      return { id: identity.auth_user_id, email: identity.email,
        systemPermission: identity.system_permission, businessUserId: identity.business_user_id }
    }
    const createScopeClient = request => {
      const token = request.headers.get('authorization')?.replace(/^Bearer\s+/iu, '')
      const client = token ? sessions.get(token) : null
      assert.ok(client, 'AUTHENTICATED_GOTRUE_SESSION_REQUIRED')
      return client
    }

    const brandId = `brand_tpay_${randomUUID().replaceAll('-', '').slice(0, 20)}`
    const brandName = `Temporal Payroll ${marker}`
    requireOk(await service.from('brands').insert({ id: brandId, name: brandName, status: 'active' })
      .select('id').single(), 'SYNTHETIC_BRAND_CREATE')
    const platformId = `platform_tpay_${randomUUID().replaceAll('-', '').slice(0, 18)}`
    const platformName = `Temporal Payroll ${marker}`
    requireOk(await service.from('platforms').insert({ id: platformId, name: platformName, status: 'active' })
      .select('id').single(), 'SYNTHETIC_PLATFORM_CREATE')

    const scopeStart = new Date(Date.now() - 60_000).toISOString()
    for (const scopeKey of ['shifts.manage', 'staff.manage', 'workforce.read']) {
      requireOk(await administrator.client.rpc('rc19_set_leader_brand_scope', {
        p_user_id: leader.businessUserId, p_brand_id: brandId, p_scope_key: scopeKey,
        p_enabled: true, p_expected_version: 0, p_valid_from: scopeStart, p_valid_until: null,
        p_reason: 'Temporal Payroll isolated acceptance scope',
      }), `LEADER_SCOPE_GRANT_${scopeKey}`)
    }

    const latestBusinessDateParts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date()).map(part => [part.type, part.value]))
    const latestBusinessDate = `${latestBusinessDateParts.year}-${latestBusinessDateParts.month}-${latestBusinessDateParts.day}`
    const candidateDate = await pool.query(`
      select d::date::text as date
      from generate_series(date '2026-11-10', $1::date - interval '1 day', interval '1 day') d
      where not exists (
        select 1 from public.workforce_payroll_periods p
        where p.period_start = d::date and p.period_end = d::date
      )
      order by d desc limit 1
    `, [latestBusinessDate])
    assert.ok(candidateDate.rows[0]?.date, 'NO_UNUSED_TEMPORAL_PAYROLL_PERIOD_DATE')
    const shiftDate = candidateDate.rows[0].date
    const parsed = normalizeScheduleImportResult(parseScheduleRows([{
      Date: shiftDate,
      Time: '00:00 - 23:59',
      Brand: brandName,
      Platform: platformName,
      'Shift title': `Temporal payroll ${marker}`,
      'Execution Source': 'Internal',
      Host: '',
      Support: '',
      Technical: 'K01: Synthetic technical worker',
      'Host count': 0,
      'Support count': 0,
      'Technical count': 1,
      custom_fields: {
        'Khung nhân sự': 'K01 00:00 - 23:59 H0 T0 KT1',
        'Số khung': '1',
      },
    }], {
      brands: new Map([[brandName, brandId]]),
      platforms: new Map([[platformName, platformId]]),
      campaigns: new Map(),
    }))
    assert.equal(parsed.errors.length, 0, 'SHIFT_FIXTURE_PARSE_FAILED')
    assert.equal(parsed.validShifts.length, 1, 'SHIFT_FIXTURE_CARDINALITY_MISMATCH')
    const shiftRepository = createSupabaseShiftRepository(creator.client)
    const shift = await shiftRepository.create(parsed.validShifts[0])
    assert.ok(shift.id, 'SHIFT_FIXTURE_CREATE_FAILED')
    seedTemporalAgencyFixture({ databaseContainer, marker, shiftId: shift.id, brandId, shiftDate,
      actorIds: [leader.businessUserId, member.businessUserId] })
    const staffingSegments = requireOk(await service.from('shift_staffing_segments')
      .select('id,shift_id,segment_index,start_at,end_at').eq('shift_id', shift.id), 'STAFFING_SEGMENT_FIXTURE_READBACK')
    assert.equal(staffingSegments.length, 1, 'SINGLE_ASSIGNED_SEGMENT_REQUIRED')
    const staffingSegment = staffingSegments[0]
    const shiftVersion = requireOk(await service.from('shifts').select('version').eq('id', shift.id).single(),
      'SHIFT_VERSION_READBACK')
    const assignment = requireOk(await creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id,
      p_user_id: member.businessUserId,
      p_role: 'technical',
      p_notes: 'Temporal Payroll synthetic fixture assignment',
      p_expected_version: shiftVersion.version,
      p_staffing_segment_id: staffingSegment.id,
    }), 'SEGMENT_ASSIGNMENT_FIXTURE_CREATE')

    const shiftNow = await shiftRepository.getById(shift.id)
    assert.ok(shiftNow, 'SHIFT_FIXTURE_READ_FAILED')
    let transitioned = await shiftRepository.update(shift.id, { status: 'preparing' }, false, shiftNow.version)
    assert.ok(transitioned, 'SHIFT_FIXTURE_PREPARING_FAILED')
    transitioned = await shiftRepository.update(shift.id, { status: 'live' }, false, transitioned.version)
    assert.ok(transitioned, 'SHIFT_FIXTURE_LIVE_FAILED')
    transitioned = await shiftRepository.update(shift.id, { status: 'completed' }, false, transitioned.version)
    assert.ok(transitioned, 'SHIFT_FIXTURE_COMPLETION_FAILED')

    const startMoment = new Date(`${shiftDate}T00:00:00+07:00`).toISOString()
    const endMoment = new Date(`${shiftDate}T23:59:00+07:00`).toISOString()
    await seedTemporalAttendanceFixture({ service, databaseContainer, marker, shiftId: shift.id,
      staffId: member.businessUserId, assignmentId: assignment.id, start: startMoment, end: endMoment })

    const report = requireOk(await creator.client.rpc('create_report', { p_data: {
      shift_id: shift.id, dashboard_platform: 'other', revenue: 0, orders: 0,
      normalized_metrics: { synthetic_temporal_payroll_fixture: true },
    } }), 'SYNTHETIC_REPORT_CREATE')
    const checksum = createHash('sha256').update(`synthetic temporal payroll KV ${marker}`).digest('hex')
    requireOk(await creator.client.rpc('upsert_live_report_image_with_storage_metadata', { p_data: {
      report_id: report.id,
      category: 'key_visual',
      file_url: 'https://temporal-payroll.example.test/synthetic-kv.jpg',
      file_name: 'synthetic-kv.jpg',
      mime_type: 'image/jpeg',
      size_bytes: 1,
      is_cover: true,
      provider: 'google_drive',
      external_file_id: `synthetic-tpay-kv-${marker}`,
      external_parent_id: `synthetic-tpay-parent-${marker}`,
      checksum_sha256: checksum,
    } }), 'SYNTHETIC_VISIBILITY_KV_FIXTURE_CREATE')
    const reportVersion = requireOk(await service.from('reports').select('version_number')
      .eq('id', report.id).single(), 'SYNTHETIC_REPORT_VERSION_READBACK')
    requireOk(await creator.client.rpc('update_report', {
      p_report_id: report.id,
      p_patch: { status: 'confirmed', metrics_confirmed: true,
        confirmed_at: new Date().toISOString(), confirmed_by: creator.businessUserId },
      p_expected_version: Number(reportVersion.version_number),
      p_reason: 'Synthetic report fixture for Temporal Payroll acceptance',
      p_event: 'confirm',
    }), 'SYNTHETIC_REPORT_CONFIRM')

    const actualHandler = createWorkforceActualHandler({
      client: () => service,
      resolveUser,
      isEnabled: () => true,
      isPayrollEnabled: () => true,
      createScopeClient,
    })
    const payrollHandler = createWorkforcePayrollHandler({
      createClient: () => service,
      createSessionClient: async () => administrator.client,
      resolveUser,
      isEnabled: () => true,
    })
    const actorResults = []
    const secondCases = [1, 59, 60, 61, 14205]
    const intervals = []
    let offset = 0
    const fractionalEndpointMode=process.env.RC19_W4_TEMPORAL_FRACTIONAL_ENDPOINTS==='true'
    for (const seconds of secondCases.slice(0, 4)) {
      const start = Date.parse(`${shiftDate}T00:00:00+07:00`) + offset * 1000
      const startMs=fractionalEndpointMode?(seconds===1?900:seconds===59?100:0):0
      const endMs=fractionalEndpointMode?(seconds===1?100:seconds===59?900:0):0
      intervals.push({seconds,start:new Date(start+startMs).toISOString(),end:new Date(start+seconds*1000+endMs).toISOString()})
      offset += seconds+(fractionalEndpointMode?2:0)
    }
    intervals.push({ seconds: 14205,
      start: new Date(`${shiftDate}T10:03:27+07:00`).toISOString(),
      end: new Date(`${shiftDate}T14:00:12+07:00`).toISOString() })
    assert.equal((Date.parse(intervals[4].end) - Date.parse(intervals[4].start)) / 1000, 14205,
      'EXACT_10_03_27_TO_14_00_12_INTERVAL_MISMATCH')

    const actualRows = []
    executionStage = 'record_and_approve_actual_work'
    for (const interval of intervals) {
      const recorded = await actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
        action: 'record', shift_id: shift.id, staff_id: member.businessUserId,
        operational_role: 'technical', assignment_id: assignment.id,
        event_kind: 'worked', coverage_kind: 'planned',
        actual_start_at: interval.start, actual_end_at: interval.end,
        evidence_note: `Synthetic approved work interval ${interval.seconds} seconds`,
      }))
      const recordedBody = await responseBody(recorded, `ACTUAL_RECORD_${interval.seconds}`, 201)
      assert.equal(recordedBody.segment.review_status, 'draft')
      const reviewer = interval.seconds === 59 || interval.seconds === 61 ? administrator : leader
      const reviewed = await actualHandler.POST(apiRequest('/api/workforce/actual', reviewer.token, {
        action: 'review', segment_id: recordedBody.segment.id,
        expected_version: recordedBody.segment.version, decision: 'approved',
        review_note: `Approved exact ${interval.seconds}-second synthetic worked interval`,
      }))
      const reviewedBody = await responseBody(reviewed, `ACTUAL_REVIEW_${interval.seconds}`)
      const expectedDecision = reviewer.permission === 'leader' ? 'pending_admin_confirmation' : 'admin_confirmed'
      assert.equal(reviewedBody.segment.review_status, 'approved')
      assert.equal(reviewedBody.segment.payroll_decision.state, expectedDecision)
      actualRows.push({ seconds: interval.seconds, interval, id: recordedBody.segment.id,
        version: reviewedBody.segment.version, reviewer: reviewer.permission,
        decision: reviewedBody.segment.payroll_decision })
      actorResults.push({ interval_seconds: interval.seconds, creator_business_user_id: creator.businessUserId,
        reviewer_business_user_id: reviewer.businessUserId, reviewer_role: reviewer.permission,
        actual_segment_id: recordedBody.segment.id, actual_review_status: reviewedBody.segment.review_status,
        payroll_decision_state: reviewedBody.segment.payroll_decision.state })
    }

    executionStage = 'create_rate_and_payroll_period'
    const rateResponse = await payrollHandler.POST(apiRequest('/api/workforce/payroll', administrator.token, {
      action: 'register_rate', staff_id: member.businessUserId, operational_role: 'technical',
      effective_from: shiftDate, effective_through: null, vnd_per_hour: 360000,
      overtime_multiplier_basis_points: 10000, approval_note: 'Synthetic exact-second acceptance rate',
    }))
    const rateBody = await responseBody(rateResponse, 'APPROVED_RATE_CREATE', 201)
    const periodResponse = await payrollHandler.POST(apiRequest('/api/workforce/payroll', administrator.token, {
      action: 'create_period', period_start: shiftDate, period_end: shiftDate,
    }))
    const periodBody = await responseBody(periodResponse, 'PAYROLL_PERIOD_CREATE', 201)
    const periodId = periodBody.period.id
    assert.ok(periodId, 'PAYROLL_PERIOD_ID_REQUIRED')

    executionStage = 'readback_and_authorization_assertions'
    const beforeLeaderConfirm = await directRead(pool, marker, actualRows.map(row => row.id), periodId)
    const beforeById = new Map(beforeLeaderConfirm.map(row => [row.segment_id, row]))
    for (const row of actualRows) {
      const persisted = beforeById.get(row.id)
      assert.equal(persisted.persisted_worked_seconds, row.seconds, `PREPAYROLL_WORKED_SECONDS_${row.seconds}`)
      assert.equal(persisted.review_status, 'approved')
      const state = row.reviewer === 'leader' ? 'pending_admin_confirmation' : 'admin_confirmed'
      assert.equal(persisted.payroll_decision_state, state, `PREPAYROLL_DECISION_${row.seconds}`)
      assert.equal(persisted.payroll_line_count, 0, `PREMATURE_PAYROLL_LINE_${row.seconds}`)
      if (row.reviewer === 'leader') {
        assert.equal(persisted.preapproved_by, leader.businessUserId)
        assert.equal(persisted.confirmed_by, null)
      } else {
        assert.equal(persisted.confirmed_by, administrator.businessUserId)
      }
    }

    const leaderAttempt = await actualHandler.POST(apiRequest('/api/workforce/actual', leader.token, {
      action: 'confirm_payroll', segment_id: actualRows[0].id,
      expected_version: actualRows[0].decision.version,
      idempotency_key: randomUUID(), reason: 'Leader cannot perform Admin Payroll confirmation',
    }))
    await responseBody(leaderAttempt, 'LEADER_PAYROLL_CONFIRM_DENIAL', 403)
    const afterLeaderDeniedReadback = await directRead(pool, marker, actualRows.map(row => row.id), periodId)
    const afterDeniedById = new Map(afterLeaderDeniedReadback.map(row => [row.segment_id, row]))
    for (const row of actualRows) {
      const persisted = afterDeniedById.get(row.id)
      const expectedState = row.reviewer === 'leader' ? 'pending_admin_confirmation' : 'admin_confirmed'
      assert.equal(persisted.payroll_decision_state, expectedState, `LEADER_DENIAL_PERSISTED_STATE_${row.seconds}`)
      assert.equal(persisted.payroll_line_count, 0, `LEADER_DENIAL_CREATED_PAYROLL_LINE_${row.seconds}`)
    }

    executionStage = 'payroll_eligibility_and_admin_confirmation'
    const firstCalcResponse = await payrollHandler.POST(apiRequest('/api/workforce/payroll', administrator.token, {
      action: 'auto_calculate_draft', period_id: periodId,
    }))
    await responseBody(firstCalcResponse, 'PRECONFIRM_PAYROLL_CALCULATION', 201)
    const beforeConfirmLines = await directRead(pool, marker, actualRows.map(row => row.id), periodId)
    const beforeLineIds = beforeConfirmLines.filter(row => row.payroll_line_count > 0).map(row => row.segment_id).sort()
    const expectedBefore = actualRows.filter(row => row.reviewer === 'admin').map(row => row.id).sort()
    assert.deepEqual(beforeLineIds, expectedBefore, 'LEADER_PREAPPROVAL_MUST_NOT_BE_PAYROLL_ELIGIBLE')

    for (const row of actualRows.filter(item => item.reviewer === 'leader')) {
      const confirmation = await actualHandler.POST(apiRequest('/api/workforce/actual', administrator.token, {
        action: 'confirm_payroll', segment_id: row.id,
        expected_version: row.decision.version,
        idempotency_key: randomUUID(),
        reason: `Admin confirms Leader preapproval for ${row.seconds}-second interval`,
      }))
      const confirmationBody = await responseBody(confirmation, `ADMIN_CONFIRMS_LEADER_${row.seconds}`)
      assert.equal(confirmationBody.decision.state, 'admin_confirmed')
    }

    const finalCalcResponse = await payrollHandler.POST(apiRequest('/api/workforce/payroll', administrator.token, {
      action: 'auto_calculate_draft', period_id: periodId,
    }))
    await responseBody(finalCalcResponse, 'FINAL_PAYROLL_CALCULATION', 201)
    const finalReadback = await directRead(pool, marker, actualRows.map(row => row.id), periodId)
    const finalById = new Map(finalReadback.map(row => [row.segment_id, row]))
    const actualVsExpected = []
    const endpointPrecision=[]
    for (const row of actualRows) {
      const persisted = finalById.get(row.id)
      assert.equal(persisted.persisted_worked_seconds, row.seconds, `FINAL_WORKED_SECONDS_${row.seconds}`)
      const startMs=Date.parse(persisted.persisted_start_at),endMs=Date.parse(persisted.persisted_end_at)
      assert.equal(startMs,Date.parse(row.interval.start),'TEMPORAL_PERSISTED_START_CHANGED')
      assert.equal(endMs,Date.parse(row.interval.end),'TEMPORAL_PERSISTED_END_CHANGED')
      const expectedSeconds=Math.floor(endMs/1000)-Math.floor(startMs/1000)
      assert.equal(expectedSeconds,row.seconds,'TEMPORAL_ENDPOINT_SECONDS_MISMATCH')
      const rawMs=endMs-startMs
      if(fractionalEndpointMode&&row.seconds===1)assert.equal(rawMs,200,'TEMPORAL_FRACTIONAL_ONE_SECOND_FIXTURE_MISMATCH')
      if(fractionalEndpointMode&&row.seconds===59)assert.equal(rawMs,59800,'TEMPORAL_FRACTIONAL_59_SECOND_FIXTURE_MISMATCH')
      endpointPrecision.push({segment_id:row.id,expected_seconds:expectedSeconds,raw_elapsed_milliseconds:rawMs,
        persisted_start_at:persisted.persisted_start_at,persisted_end_at:persisted.persisted_end_at})
      assert.equal(persisted.review_status, 'approved')
      assert.equal(persisted.payroll_decision_state, 'admin_confirmed', `FINAL_DECISION_${row.seconds}`)
      assert.equal(persisted.confirmed_by, administrator.businessUserId, `FINAL_CONFIRMED_BY_${row.seconds}`)
      assert.equal(persisted.payroll_line_count, 1, `FINAL_PAYROLL_LINE_COUNT_${row.seconds}`)
      assert.equal(persisted.payroll_actual_seconds, row.seconds, `PAYROLL_ACTUAL_SECONDS_${row.seconds}`)
      assert.equal(persisted.payroll_payable_seconds, row.seconds, `PAYROLL_PAYABLE_SECONDS_${row.seconds}`)
      assert.equal(Number(persisted.payroll_gross_vnd), row.seconds * 100, `PAYROLL_GROSS_VND_${row.seconds}`)
      actualVsExpected.push({ expected_seconds: row.seconds, persisted_worked_seconds: persisted.persisted_worked_seconds,
        payroll_actual_seconds: persisted.payroll_actual_seconds,
        payroll_payable_seconds: persisted.payroll_payable_seconds,
        expected_gross_vnd: row.seconds * 100, payroll_gross_vnd: Number(persisted.payroll_gross_vnd),
        payroll_decision_state: persisted.payroll_decision_state, line_count: persisted.payroll_line_count })
    }

    const exportReconciliationMode=process.env.RC19_W4_TEMPORAL_EXPORT_RECONCILIATION==='true'
    let exportReconciliation=null
    if(exportReconciliationMode){
      executionStage='locked_payslip_csv_reconciliation'
      const getPayroll=(actor,extra='')=>payrollHandler.GET(new Request('http://127.0.0.1/api/workforce/payroll?period_id='+periodId+extra,{headers:actor?{Authorization:'Bearer '+actor.token}:{}}))
      const payslip=createMyPayslipHandler({createClient:()=>service,resolveUser,isEnabled:()=>true})
      const getPayslip=(actor,extra='')=>payslip.GET(new Request('http://127.0.0.1/api/workforce/my-payslip?year='+shiftDate.slice(0,4)+extra,{headers:actor?{Authorization:'Bearer '+actor.token}:{}}))
      const readLines=async()=> (await pool.query('select id,period_id,segment_id,staff_id,operational_role,rate_card_id,actual_minutes,payable_minutes,overtime_minutes,actual_seconds,payable_seconds,overtime_seconds,rate_vnd_per_hour,overtime_multiplier_basis_points,gross_vnd,adjustment_vnd,net_vnd,calculation_version,version from public.workforce_payroll_lines where period_id=$1 and voided_at is null order by segment_id',[periodId])).rows
      const beforeLock=await readLines()
      assert.equal(beforeLock.length,actualRows.length,'TEMPORAL_EXPORT_LINE_CARDINALITY')
      const draftExport=await getPayroll(administrator,'&export=csv')
      assert.equal(draftExport.status,409,'TEMPORAL_DRAFT_CSV_NOT_DENIED')
      const draftPayslip=await responseBody(await getPayslip(member),'TEMPORAL_DRAFT_PAYSLIP')
      assert.ok(draftPayslip.statements.every(x=>x.period_id!==periodId),'TEMPORAL_DRAFT_PAYSLIP_LEAK')
      for(const [actor,from,to] of [[creator,'draft','reviewed'],[administrator,'reviewed','confirmed'],[creator,'confirmed','payroll_ready'],[administrator,'payroll_ready','locked']]){
        await responseBody(await payrollHandler.POST(apiRequest('/api/workforce/payroll',actor.token,{action:'transition',period_id:periodId,expected_status:from,target_status:to,reason:'Synthetic exact-second export acceptance'})),'TEMPORAL_EXPORT_TRANSITION_'+to)
      }
      const locked=(await pool.query('select id,status,locked_at from public.workforce_payroll_periods where id=$1',[periodId])).rows
      assert.equal(locked.length,1)
      assert.equal(locked[0].status,'locked')
      assert.ok(locked[0].locked_at)
      const persisted=await readLines()
      assert.deepEqual(persisted,beforeLock,'TEMPORAL_LOCK_MUTATED_LINES')
      const own=await responseBody(await getPayslip(member),'TEMPORAL_LOCKED_PAYSLIP')
      assert.equal(own.scope,'own_locked_only')
      const statement=own.statements.find(x=>x.period_id===periodId)
      assert.ok(statement,'TEMPORAL_LOCKED_PAYSLIP_MISSING')
      assert.equal(statement.status,'locked')
      assert.equal(statement.lines.length,persisted.length)
      assert.equal(statement.compensation_adjustments.length,0)
      const exportResponse=await getPayroll(administrator,'&export=csv')
      assert.equal(exportResponse.status,200)
      assert.match(exportResponse.headers.get('content-type')??'',/^text\/csv/u)
      assert.match(exportResponse.headers.get('content-disposition')??'',/^attachment; filename="payroll-/u)
      assert.equal(exportResponse.headers.get('cache-control'),'no-store')
      const bytes=Buffer.from(await exportResponse.arrayBuffer())
      assert.deepEqual([...bytes.subarray(0,3)],[239,187,191])
      // CSV contract quotes every cell and escapes quotes by doubling. This
      // parser handles commas, doubled quotes and CRLF inside quoted fields.
      const input=bytes.subarray(3).toString('utf8'), records=[]
      let cursor=0
      const token=/"((?:[^"]|"")*)"(,|\r\n)/uy
      let cells=[]
      while(cursor<input.length){
        token.lastIndex=cursor
        const match=token.exec(input)
        assert.ok(match,'TEMPORAL_CSV_INVALID_QUOTED_CELL')
        cells.push(match[1].replaceAll('""','"'))
        cursor=token.lastIndex
        if(match[2]==='\r\n'){records.push(cells);cells=[]}
      }
      assert.equal(cells.length,0)
      const columns=records.shift()
      assert.ok(columns)
      assert.equal(new Set(columns).size,columns.length)
      assert.equal(records.length,persisted.length)
      const csvRows=records.map(row=>{assert.equal(row.length,columns.length);return Object.fromEntries(columns.map((key,i)=>[key,row[i]]))})
      const numericFields=['actual_minutes','payable_minutes','overtime_minutes','actual_seconds','payable_seconds','overtime_seconds','rate_vnd_per_hour','overtime_multiplier_basis_points','gross_vnd','adjustment_vnd','net_vnd']
      const matched=[]
      for(const line of persisted){
        const personal=statement.lines.filter(x=>x.line_id===line.id)
        const exported=csvRows.filter(x=>x.segment_id===line.segment_id)
        assert.equal(personal.length,1)
        assert.equal(exported.length,1)
        const p=personal[0],e=exported[0]
        assert.equal(p.shift_id,shift.id)
        assert.equal(p.operational_role,line.operational_role)
        assert.equal(p.attendance_review,'approved')
        assert.equal(e.staff_id,line.staff_id)
        assert.equal(e.operational_role,line.operational_role)
        assert.equal(e.calculation_version,line.calculation_version)
        assert.equal(e.adjustment_type,'payroll_line')
        assert.equal(e.source_case_id,'')
        assert.equal(line.rate_card_id,rateBody.rate.id)
        const actual=actualRows.find(x=>x.id===line.segment_id)
        assert.ok(actual)
        assert.equal(Date.parse(p.actual_start_at),Date.parse(actual.interval.start))
        assert.equal(Date.parse(p.actual_end_at),Date.parse(actual.interval.end))
        for(const key of numericFields){
          assert.ok(Number.isSafeInteger(Number(line[key])),'TEMPORAL_EXPORT_UNSAFE_NUMBER')
          assert.equal(p[key],Number(line[key]),'TEMPORAL_PAYSLIP_FIELD_'+key)
          assert.equal(e[key],String(line[key]),'TEMPORAL_CSV_FIELD_'+key)
        }
        matched.push({line_id:line.id,segment_id:line.segment_id,actual_seconds:Number(line.actual_seconds),payable_seconds:Number(line.payable_seconds),rate_vnd_per_hour:Number(line.rate_vnd_per_hour),net_vnd:Number(line.net_vnd),payslip_net_vnd:p.net_vnd,csv_net_vnd:Number(e.net_vnd)})
      }
      const total=matched.reduce((sum,x)=>sum+x.net_vnd,0)
      assert.equal(statement.total_net_vnd,total)
      assert.equal(csvRows.reduce((sum,x)=>sum+Number(x.net_vnd),0),total)
      const forged=await getPayslip(member,'&staff_id='+creator.businessUserId)
      assert.equal(forged.status,400)
      const memberExport=await getPayroll(member,'&export=csv'),leaderExport=await getPayroll(leader,'&export=csv'),anonExport=await getPayroll(null,'&export=csv')
      assert.equal(memberExport.status,403)
      assert.equal(leaderExport.status,403)
      assert.ok([401,403].includes(anonExport.status))
      const retryExport=await getPayroll(administrator,'&export=csv')
      assert.equal(retryExport.status,200)
      assert.deepEqual(Buffer.from(await retryExport.arrayBuffer()),bytes,'TEMPORAL_LOCKED_EXPORT_BYTES_CHANGED')
      assert.deepEqual(await readLines(),persisted,'TEMPORAL_EXPORT_MUTATED_LOCKED_LINES')
      exportReconciliation={period_id:periodId,locked_status:locked[0].status,line_count:persisted.length,matched_lines:matched,
        total_net_vnd:total,payslip_total_net_vnd:statement.total_net_vnd,csv_total_net_vnd:csvRows.reduce((sum,x)=>sum+Number(x.net_vnd),0),
        csv_sha256:createHash('sha256').update(bytes).digest('hex'),draft_export_status:draftExport.status,forged_owner_status:forged.status,
        member_export_status:memberExport.status,leader_export_status:leaderExport.status,anonymous_export_status:anonExport.status,locked_lines_unchanged:true}
    }

    executionStage = 'write_acceptance_evidence'
    const evidence = {
      schema: 'rc19-w4-temporal-payroll-a1-a3/v1',
      status: 'PASS',
      source_application_sha: actualApplicationSha,
      source_application_sha_method: 'git rev-parse HEAD in the reviewed application checkout',
      test_module: {
        path: 'tests/rc19-w4-temporal-payroll-acceptance.integration.mjs',
        digest_algorithm: 'sha256',
        sha256: testModuleSha256,
      },
      runtime: { marker, database: runtimeDb.rows[0].database, postgres_version_num: runtimeDb.rows[0].version_num,
        database_container: databaseContainer, application_sha_verified: true },
      actor_business_user_ids: {
        fixture_admin: creator.businessUserId, approving_admin: administrator.businessUserId,
        leader: leader.businessUserId, member: member.businessUserId,
      },
      fixture_ids: { brand_id: brandId, shift_id: shift.id, staffing_segment_id: staffingSegment.id,
        registration_id: assignment.id, report_id: report.id, rate_card_id: rateBody.rate.id, payroll_period_id: periodId },
      actual_segments: actorResults,
      expected_vs_actual: actualVsExpected,
      fractional_endpoint_mode:fractionalEndpointMode,
      endpoint_precision: endpointPrecision,
      export_reconciliation:exportReconciliation,
      approval_transitions: actualRows.map(row => ({
        segment_id: row.id,
        worked_seconds: row.seconds,
        from: 'draft',
        action: 'review approved',
        actor_business_user_id: row.reviewer === 'leader' ? leader.businessUserId : administrator.businessUserId,
        actor_role: row.reviewer,
        resulting_state: row.reviewer === 'leader' ? 'pending_admin_confirmation' : 'admin_confirmed',
      })).concat(actualRows.filter(row => row.reviewer === 'leader').map(row => ({
        segment_id: row.id,
        worked_seconds: row.seconds,
        from: 'pending_admin_confirmation',
        action: 'confirm_payroll',
        actor_business_user_id: administrator.businessUserId,
        actor_role: 'admin',
        resulting_state: 'admin_confirmed',
      }))),
      independent_postgres_readback: {
        mechanism: 'Independent docker exec psql read-only transaction on the marked disposable runtime database',
        runtime_marker: marker,
        before_payroll_calculation: beforeLeaderConfirm,
        after_leader_confirmation_denial: afterLeaderDeniedReadback,
        eligibility_before_admin_confirmation: beforeConfirmLines,
        after_admin_confirmation_and_recalculation: finalReadback,
      },
      negative_authorization: {
        actor_business_user_id: leader.businessUserId,
        actor_role: 'leader',
        operation: 'confirm_payroll',
        http_status: leaderAttempt.status,
        expected_http_status: 403,
        persisted_state_unchanged: true,
        readback: afterLeaderDeniedReadback,
      },
      a3: {
        leader_preapproval_state_before_admin: 'pending_admin_confirmation',
        leader_confirmation_attempt_http_status: 403,
        lines_before_admin_confirmation_for_leader_segments: 0,
        leader_to_admin_confirmation_state_after: 'admin_confirmed',
        admin_direct_approval_state: 'admin_confirmed',
        final_payroll_eligible_lines: actualRows.length,
      },
      synthetic_storage_note: 'Synthetic report/KV fixture only; no Google Drive provider acceptance is claimed.',
      credentials_included: false,
    }
    mkdirSync(evidenceDir, { recursive: true })
    const evidencePath = join(evidenceDir, `rc19-w4-temporal-payroll-${marker}.json`)
    writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, { flag: 'wx' })
    console.log(`RC19_W4_TEMPORAL_PAYROLL_EVIDENCE=${evidencePath}`)
    console.log(`RC19_W4_TEMPORAL_PAYROLL_RESULT=${JSON.stringify({ status: 'PASS', source_application_sha: actualApplicationSha,
      runtime_marker: marker, seconds: actualVsExpected })}`)
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : String(error)
    const failureCode = rawMessage.match(/\b[A-Z][A-Z0-9_]{2,100}\b/u)?.[0] ?? 'TEMPORAL_PAYROLL_ASSERTION_FAILED'
    const sanitizedMessage = rawMessage
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, '[synthetic-email]')
      .replace(/Bearer\s+\S+/giu, 'Bearer [redacted]')
      .replace(/https?:\/\/[^\s)]+/giu, '[url]')
      .replace(/\beyJ[A-Za-z0-9_-]{20,}(?:\.[A-Za-z0-9_-]+){0,2}/gu, '[token]')
      .slice(0, 500)
    mkdirSync(evidenceDir, { recursive: true })
    const failureEvidencePath = join(evidenceDir, `rc19-w4-temporal-payroll-${marker}.json`)
    writeFileSync(failureEvidencePath, `${JSON.stringify({
      schema: 'rc19-w4-temporal-payroll-a1-a3/v1',
      status: 'FAIL',
      source_application_sha: actualApplicationSha,
      source_application_sha_method: 'git rev-parse HEAD in the reviewed application checkout',
      test_module: { path: 'tests/rc19-w4-temporal-payroll-acceptance.integration.mjs',
        digest_algorithm: 'sha256', sha256: testModuleSha256 },
      runtime: { marker, database_container: databaseContainer, application_sha_verified: true },
      actor_business_user_ids: actorIdentities,
      failed_stage: executionStage,
      failure_code: failureCode,
      sanitized_failure: sanitizedMessage,
      credentials_included: false,
    }, null, 2)}\n`, { flag: 'wx' })
    console.log(`RC19_W4_TEMPORAL_PAYROLL_EVIDENCE=${failureEvidencePath}`)
    console.log(`RC19_W4_TEMPORAL_PAYROLL_RESULT=${JSON.stringify({ status: 'FAIL', source_application_sha: actualApplicationSha,
      runtime_marker: marker, failed_stage: executionStage, failure_code: failureCode })}`)
    throw error
  } finally {
    await pool.end()
  }
})
