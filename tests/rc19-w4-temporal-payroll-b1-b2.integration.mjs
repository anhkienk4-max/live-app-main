// Integration fixture adaptation of 753a2fe9a010946a2576cfb56015ec741d72b9db; canonical Agency seed and independent historical date only.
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

test('RC19 W4 B1/B2: partial replacement preserves historical actual and attendance', async () => {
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

    const [creator, administrator, leader, member, replacement] = await Promise.all([
      seedActor(service, runtimeUrl, anonKey, 'FixtureAdmin', 'admin'),
      seedActor(service, runtimeUrl, anonKey, 'PayrollAdmin', 'admin'),
      seedActor(service, runtimeUrl, anonKey, 'PayrollLeader', 'leader'),
      seedActor(service, runtimeUrl, anonKey, 'Worker', 'member', ['technical']),
      seedActor(service, runtimeUrl, anonKey, 'ReplacementWorker', 'member', ['technical']),
    ])
    actorIdentities = {
      fixture_admin: creator.businessUserId, approving_admin: administrator.businessUserId,
      leader: leader.businessUserId, member: member.businessUserId, replacement: replacement.businessUserId,
    }
    executionStage = 'provision_scoped_fixtures'
    const sessions = new Map([creator, administrator, leader, member, replacement].map(actor => [actor.token, actor.client]))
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
    const brandName = `Temporal Payroll B1-B2 ${marker}`
    requireOk(await service.from('brands').insert({ id: brandId, name: brandName, status: 'active' })
      .select('id').single(), 'SYNTHETIC_BRAND_CREATE')
    const platformId = `platform_tpay_${randomUUID().replaceAll('-', '').slice(0, 18)}`
    const platformName = `Temporal Payroll B1-B2 ${marker}`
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
      from generate_series(date '2026-11-10', $1::date - interval '3 day', interval '1 day') d
      where d::date < $1::date and not exists (
        select 1 from public.workforce_payroll_periods p
        where p.period_start = d::date and p.period_end = d::date
      )
      order by d desc limit 1
    `, [latestBusinessDate])
    assert.ok(candidateDate.rows[0]?.date, 'NO_UNUSED_TEMPORAL_PAYROLL_PERIOD_DATE')
    const shiftDate = candidateDate.rows[0].date
    const parsed = normalizeScheduleImportResult(parseScheduleRows([{
      Date: shiftDate,
      Time: '07:00 - 09:00',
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
        'Khung nhân sự': 'K01 07:00 - 09:00 H0 T0 KT1',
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
      actorIds: [leader.businessUserId, member.businessUserId, replacement.businessUserId] })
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

    const startMoment = new Date(`${shiftDate}T06:43:00+07:00`).toISOString()
    const endMoment = new Date(`${shiftDate}T09:05:00+07:00`).toISOString()
    const attendanceFixture = await seedTemporalAttendanceFixture({ service, databaseContainer, marker, shiftId: shift.id,
      staffId: member.businessUserId, assignmentId: assignment.id, start: startMoment, end: endMoment })
    const photoChecksum = attendanceFixture.checksum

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
    // Existing historical actual work is synthetic fixture state. The real
    // live-shift API denial, review, replacement and later actual operations
    // are exercised separately, without changing either state-machine guard.
    executionStage = 'approve_segment_actual_b_live_denial'
    const recorded = await actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
      action: 'record', shift_id: shift.id, staff_id: member.businessUserId,
      operational_role: 'technical', assignment_id: assignment.id,
      event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: new Date(`${shiftDate}T07:00:00+07:00`).toISOString(),
      actual_end_at: new Date(`${shiftDate}T08:00:00+07:00`).toISOString(),
      evidence_note: 'Synthetic segment worked time excluding preparation',
    }))
    assert.equal(recorded.status, 409, 'B_LIVE_SHIFT_ACTUAL_NOT_DENIED')
    assert.equal((await recorded.json()).error.code, 'WORKFORCE_SHIFT_NOT_COMPLETED')
    executionStage = 'approve_segment_actual_b_seed_draft'
    const seededActualRes = await service.from('workforce_actual_segments').insert({
      shift_id: shift.id, staff_id: member.businessUserId, assignment_id: assignment.id,
      operational_role: 'technical', event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: new Date(`${shiftDate}T07:00:00+07:00`).toISOString(),
      actual_end_at: new Date(`${shiftDate}T08:00:00+07:00`).toISOString(),
      evidence_note: 'Synthetic pre-existing historical worked interval',
      created_by: creator.businessUserId, review_status: 'draft',
    }).select('id,version').single()
    if (seededActualRes.error) console.error(`B_SEED_DRAFT_ERR:HTTP_500:${seededActualRes.error.code}`)
    const seededActual = requireOk(seededActualRes, 'B_SYNTHETIC_HISTORICAL_ACTUAL_FIXTURE')
    executionStage = 'approve_segment_actual_b_live_review_denial'
    const liveReview = await actualHandler.POST(apiRequest('/api/workforce/actual', administrator.token, {
      action: 'review', segment_id: seededActual.id,
      expected_version: seededActual.version, decision: 'approved',
      review_note: 'Live shift review denial check',
    }))
    assert.equal(liveReview.status, 409, 'B_LIVE_SHIFT_REVIEW_NOT_DENIED')
    assert.equal((await liveReview.json()).error.code, 'WORKFORCE_SHIFT_NOT_COMPLETED')
    executionStage = 'approve_segment_actual_b_synthetic_approved'
    const seededApprovedRes = await service.from('workforce_actual_segments').update({
      review_status: 'approved',
      reviewed_by: administrator.businessUserId,
      reviewed_at: new Date().toISOString(),
      review_note: 'Synthetic pre-existing historical approved segment fixture',
    }).eq('id', seededActual.id).select('*').single()
    const approvedHistorical = requireOk(seededApprovedRes, 'B_SYNTHETIC_HISTORICAL_APPROVAL')
    requireOk(await service.from('workforce_payroll_segment_decisions').insert({
      segment_id: seededActual.id,
      state: 'admin_confirmed',
      reviewed_by: administrator.businessUserId,
      confirmed_by: administrator.businessUserId,
      confirmed_at: new Date().toISOString(),
      reason: 'Synthetic pre-existing historical approved segment decision',
      missing_evidence: [],
      segment_version: approvedHistorical.version,
    }), 'B_SYNTHETIC_HISTORICAL_DECISION')
    requireOk(await service.from('workforce_payroll_segment_decision_events').insert({
      segment_id: seededActual.id,
      actor_id: administrator.businessUserId,
      actor_role: 'admin',
      action: 'admin_direct_confirm',
      from_state: null,
      to_state: 'admin_confirmed',
      reason: 'Synthetic pre-existing historical approved segment decision',
      missing_evidence: [],
      version: 1,
    }), 'B_SYNTHETIC_HISTORICAL_DECISION_EVENT')
    executionStage = 'approve_segment_actual_b_pool_query'
    const created = { segment: approvedHistorical }
    const actual = await pool.query(`
      select a.id, a.shift_id, a.staff_id, a.assignment_id, a.review_status,
        extract(epoch from (a.actual_end_at - a.actual_start_at))::integer as worked_seconds,
        r.staffing_segment_id, s.segment_index,
        (select count(*)::integer from public.workforce_payroll_lines l where l.segment_id = a.id) as line_count
      from public.workforce_actual_segments a
      join public.shift_registrations r on r.id = a.assignment_id
      join public.shift_staffing_segments s on s.id = r.staffing_segment_id
      where a.id = $1
    `, [created.segment.id])
    executionStage = 'approve_segment_actual_b_assert_readback'
    assert.equal(actual.rows.length, 1, 'A2_READBACK_CARDINALITY')
    const row = actual.rows[0]
    assert.equal(row.shift_id, shift.id)
    assert.equal(row.staff_id, member.businessUserId)
    assert.equal(row.assignment_id, assignment.id)
    assert.equal(row.staffing_segment_id, staffingSegment.id)
    assert.equal(row.segment_index, 1)
    assert.equal(row.worked_seconds, 3600, 'B_ORIGINAL_SECONDS')
    assert.equal(row.review_status, 'approved')
    assert.equal(row.line_count, 0, 'A2_APPROVAL_DOES_NOT_CREATE_PAYROLL')
    executionStage = 'partial_replacement_and_historical_readback'
    const payroll = createWorkforcePayrollHandler({ createClient: () => service,
      createSessionClient: async () => administrator.client, resolveUser, isEnabled: () => true })
    const postPayroll = body => payroll.POST(apiRequest('/api/workforce/payroll', administrator.token, body))
    const rate = await responseBody(await postPayroll({ action: 'register_rate', staff_id: member.businessUserId,
      operational_role: 'technical', effective_from: shiftDate, effective_through: null,
      vnd_per_hour: 360000, overtime_multiplier_basis_points: 10000,
      approval_note: 'Synthetic pre-replacement effective payroll rate' }), 'B_RATE', 201)
    const period = await responseBody(await postPayroll({ action: 'create_period', period_start: shiftDate,
      period_end: shiftDate }), 'B_PERIOD', 201)
    await responseBody(await postPayroll({ action: 'auto_calculate_draft', period_id: period.period.id }), 'B_PRE_REPLACEMENT_PAYROLL', 201)
    const readPayroll = async () => (await pool.query(`select id, period_id, segment_id, staff_id, rate_card_id,
      actual_seconds, payable_seconds, gross_vnd, adjustment_vnd, net_vnd, version
      from public.workforce_payroll_lines where segment_id=$1 and voided_at is null`, [created.segment.id])).rows
    const payrollBefore = await readPayroll()
    assert.equal(payrollBefore.length, 1, 'B_EXISTING_PAYROLL_REFERENCE_REQUIRED')
    assert.equal(payrollBefore[0].rate_card_id, rate.rate.id)
    assert.equal(payrollBefore[0].payable_seconds, 3600)
    assert.equal(Number(payrollBefore[0].net_vnd), 360000)
    const readPhotos = async () => (await pool.query(`select request_id, shift_id, staff_id, assignment_id,
      event_kind, checksum_sha256, external_file_id, external_parent_id
      from public.self_attendance_photo_evidence where shift_id=$1 and staff_id=$2 order by event_kind`,
    [shift.id, member.businessUserId])).rows
    const photosBefore = await readPhotos()
    assert.equal(photosBefore.length, 2, 'B_TWO_PHOTO_RECEIPTS_REQUIRED')
    assert.ok(photosBefore.every(photo => photo.assignment_id === assignment.id && photo.checksum_sha256 === photoChecksum))
    const readAttendance = async () => (await pool.query(`select id, request_id, shift_id, staff_id, assignment_id,
      operational_role, event_kind, recorded_at, verification_status
      from public.self_attendance_events where shift_id=$1 and staff_id=$2 order by event_kind`,
    [shift.id, member.businessUserId])).rows
    const attendanceBefore = await readAttendance()
    assert.equal(attendanceBefore.length, 2, 'B_TWO_ATTENDANCE_EVENTS_REQUIRED')
    const readHistorical = async () => (await pool.query(`select a.id, a.assignment_id, a.staff_id,
      a.actual_start_at, a.actual_end_at, a.review_status, a.version,
      (select count(*)::integer from public.self_attendance_events e where e.shift_id=a.shift_id and e.staff_id=a.staff_id) as attendance_count,
      (select count(*)::integer from public.workforce_payroll_lines l where l.segment_id=a.id) as payroll_reference_count
      from public.workforce_actual_segments a where a.id=$1`, [created.segment.id])).rows
    const before = await readHistorical()
    assert.equal(before.length, 1)
    assert.equal(before[0].attendance_count, 2)
    assert.equal(before[0].payroll_reference_count, 1)
    const currentShift = requireOk(await service.from('shifts').select('version').eq('id', shift.id).single(), 'B_SHIFT_VERSION')
    const currentRegistration = requireOk(await service.from('shift_registrations').select('version').eq('id', assignment.id).single(), 'B_REGISTRATION_VERSION')
    const replacementKey = randomUUID()
    const replacementRequest = {
      p_shift_id: shift.id, p_staffing_segment_id: staffingSegment.id, p_registration_id: assignment.id,
      p_replacement_user_id: replacement.businessUserId, p_role: 'technical',
      p_expected_shift_version: currentShift.version, p_expected_registration_version: currentRegistration.version,
      p_effective_at: new Date(`${shiftDate}T08:00:00+07:00`).toISOString(),
      p_reason: 'Synthetic emergency replacement during segment', p_is_emergency: true,
      p_idempotency_key: replacementKey, p_incident_type: 'other', p_evidence_reference_id: null,
    }
    const unauthorized = await member.client.rpc('replace_shift_assignment_with_incident_v1', replacementRequest)
    assert.equal(unauthorized.error?.code, '42501', 'B_MEMBER_REPLACEMENT_NOT_DENIED')
    const stale = await creator.client.rpc('replace_shift_assignment_with_incident_v1', {
      ...replacementRequest, p_expected_shift_version: currentShift.version + 1, p_idempotency_key: randomUUID(),
    })
    assert.equal(stale.error?.code, '40001', 'B_STALE_REPLACEMENT_NOT_DENIED')
    assert.match(stale.error?.message ?? '', /SHIFT_VERSION_CONFLICT/u)
    assert.deepEqual(await readHistorical(), before, 'B_DENIED_REPLACEMENT_MUTATED_HISTORY')
    const replacementResult = requireOk(await creator.client.rpc('replace_shift_assignment_with_incident_v1', replacementRequest), 'B_REPLACEMENT')
    assert.ok(replacementResult.registration?.id, 'B_REPLACEMENT_REGISTRATION_REQUIRED')
    const replay = requireOk(await creator.client.rpc('replace_shift_assignment_with_incident_v1', replacementRequest), 'B_REPLACEMENT_REPLAY')
    assert.equal(replay.replacement_id, replacementResult.replacement_id)
    assert.equal(replay.registration?.id, replacementResult.registration.id)
    const changed = await creator.client.rpc('replace_shift_assignment_with_incident_v1', {
      ...replacementRequest, p_reason: 'Synthetic changed payload rejected on retry',
    })
    assert.equal(changed.error?.code, '23505', 'B_CHANGED_REPLACEMENT_PAYLOAD_NOT_DENIED')
    const receipts = await pool.query(`select r.id, r.actor_business_user_id, r.idempotency_key,
      r.shift_id, r.staffing_segment_id, r.old_registration_id, r.new_registration_id,
      r.old_user_id, r.replacement_user_id, r.operational_role, r.effective_at,
      r_old.status as old_status, r_new.status as new_status
      from public.rc19_shift_assignment_replacements r
      join public.shift_registrations r_old on r_old.id=r.old_registration_id
      join public.shift_registrations r_new on r_new.id=r.new_registration_id
      where r.idempotency_key=$1::uuid and r.actor_business_user_id=$2`, [replacementKey, creator.businessUserId])
    assert.equal(receipts.rows.length, 1, 'B_REPLACEMENT_RECEIPT_CARDINALITY')
    const receipt = receipts.rows[0]
    assert.equal(receipt.id, replacementResult.replacement_id)
    assert.equal(receipt.shift_id, shift.id)
    assert.equal(receipt.staffing_segment_id, staffingSegment.id)
    assert.equal(receipt.old_registration_id, assignment.id)
    assert.equal(receipt.new_registration_id, replacementResult.registration.id)
    assert.equal(receipt.old_user_id, member.businessUserId)
    assert.equal(receipt.replacement_user_id, replacement.businessUserId)
    assert.equal(receipt.operational_role, 'technical')
    assert.equal(new Date(receipt.effective_at).toISOString(), replacementRequest.p_effective_at)
    assert.equal(receipt.old_status, 'removed')
    assert.equal(receipt.new_status, 'manually_assigned')
    assert.deepEqual(await readHistorical(), before, 'B_ORIGINAL_HISTORY_CHANGED')
    const liveShift = await shiftRepository.getById(shift.id)
    assert.ok(liveShift, 'B_REPLACED_SHIFT_REQUIRED')
    const completed = await shiftRepository.update(shift.id, { status: 'completed' }, false, liveShift.version)
    assert.ok(completed, 'B_COMPLETE_SHIFT_AFTER_REPLACEMENT_FAILED')
    const completedKey = randomUUID()
    const completedAttempt = await creator.client.rpc('replace_shift_assignment_with_incident_v1', {
      ...replacementRequest, p_registration_id: replacementResult.registration.id,
      p_replacement_user_id: member.businessUserId, p_expected_shift_version: completed.version,
      p_expected_registration_version: replacementResult.registration.version, p_idempotency_key: completedKey,
    })
    assert.equal(completedAttempt.error?.code, 'P0001', 'B_COMPLETED_REPLACEMENT_NOT_DENIED')
    assert.match(completedAttempt.error?.message ?? '', /SHIFT_NOT_REPLACEABLE/u)
    const completedReceipts = await pool.query(`select count(*)::integer as count
      from public.rc19_shift_assignment_replacements where actor_business_user_id=$1 and idempotency_key=$2::uuid`,
    [creator.businessUserId, completedKey])
    assert.equal(completedReceipts.rows[0].count, 0, 'B_COMPLETED_DENIAL_CREATED_RECEIPT')
    const replacementAttendance = await seedTemporalAttendanceFixture({ service, databaseContainer, marker, shiftId: shift.id,
      staffId: replacement.businessUserId, assignmentId: replacementResult.registration.id,
      start: new Date(`${shiftDate}T08:00:00+07:00`).toISOString(),
      end: new Date(`${shiftDate}T09:00:00+07:00`).toISOString() })
    const replacementActual = await actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
      action: 'record', shift_id: shift.id, staff_id: replacement.businessUserId,
      operational_role: 'technical', assignment_id: replacementResult.registration.id,
      event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: new Date(`${shiftDate}T08:00:00+07:00`).toISOString(),
      actual_end_at: new Date(`${shiftDate}T09:00:00+07:00`).toISOString(),
      evidence_note: 'Synthetic replacement second half of segment',
    }))
    const replacementBody = await responseBody(replacementActual, 'B_REPLACEMENT_ACTUAL', 201)
    const reviewedReplacement = await actualHandler.POST(apiRequest('/api/workforce/actual', administrator.token, {
      action: 'review', segment_id: replacementBody.segment.id, expected_version: replacementBody.segment.version,
      decision: 'approved', review_note: 'Approve replacement independently worked interval',
    }))
    const replacementApproved = await responseBody(reviewedReplacement, 'B_REPLACEMENT_REVIEW')
    assert.equal(replacementApproved.segment.review_status, 'approved')
    const replacementRows = await pool.query(`select id, staff_id, assignment_id, review_status,
      extract(epoch from (actual_end_at-actual_start_at))::integer as worked_seconds
      from public.workforce_actual_segments where id=$1`, [replacementBody.segment.id])
    assert.equal(replacementRows.rows.length, 1)
    assert.equal(replacementRows.rows[0].staff_id, replacement.businessUserId)
    assert.equal(replacementRows.rows[0].assignment_id, replacementResult.registration.id)
    assert.equal(replacementRows.rows[0].worked_seconds, 3600)
    assert.equal(replacementRows.rows[0].review_status, 'approved')
    assert.deepEqual(await readHistorical(), before, 'B_HISTORY_CHANGED_AFTER_REPLACEMENT_APPROVAL')
    assert.deepEqual(await readPayroll(), payrollBefore, 'B_PREEXISTING_PAYROLL_REFERENCE_CHANGED')
    assert.deepEqual(await readPhotos(), photosBefore, 'B_ORIGINAL_PHOTO_EVIDENCE_CHANGED')
    assert.deepEqual(await readAttendance(), attendanceBefore, 'B_ORIGINAL_ATTENDANCE_CHANGED')
    const replacementEvents = await pool.query(`select event_kind, assignment_id, staff_id from public.self_attendance_events
      where shift_id=$1 and staff_id=$2 order by event_kind`, [shift.id, replacement.businessUserId])
    assert.equal(replacementEvents.rows.length, 2, 'B_REPLACEMENT_ATTENDANCE_CARDINALITY')
    assert.ok(replacementEvents.rows.every(event => event.assignment_id === replacementResult.registration.id && event.staff_id === replacement.businessUserId))
    await responseBody(await postPayroll({ action: 'register_rate', staff_id: replacement.businessUserId,
      operational_role: 'technical', effective_from: shiftDate, effective_through: null,
      vnd_per_hour: 360000, overtime_multiplier_basis_points: 10000,
      approval_note: 'Synthetic replacement worker effective rate' }), 'B_REPLACEMENT_RATE', 201)
    await responseBody(await postPayroll({ action: 'auto_calculate_draft', period_id: period.period.id }), 'B_POST_REPLACEMENT_PAYROLL', 201)
    const bothLines = await pool.query(`select id, segment_id, staff_id, payable_seconds, net_vnd
      from public.workforce_payroll_lines where period_id=$1 and voided_at is null order by staff_id`, [period.period.id])
    assert.equal(bothLines.rows.length, 2, 'B_PAYROLL_LINE_CARDINALITY')
    for (const [staffId, segmentId] of [[member.businessUserId, created.segment.id], [replacement.businessUserId, replacementBody.segment.id]]) {
      const matching = bothLines.rows.filter(line => line.staff_id === staffId && line.segment_id === segmentId)
      assert.equal(matching.length, 1, 'B_DUPLICATE_OR_MISSING_PAYROLL_LINE')
      assert.equal(matching[0].payable_seconds, 3600)
      assert.equal(Number(matching[0].net_vnd), 360000)
    }
    assert.deepEqual(await readPayroll(), payrollBefore, 'B_PAYROLL_HISTORY_CHANGED_AFTER_RECALCULATION')

    // B2: Authenticated original-staff actual recording and review after replacement
    // on a completed shift, exercising the real API workflow without synthetic fixture.
    executionStage = 'b2_authenticated_replaced_actual_workflow'
    const parsed2 = normalizeScheduleImportResult(parseScheduleRows([{
      Date: shiftDate,
      Time: '10:00 - 12:00',
      Brand: brandName,
      Platform: platformName,
      'Shift title': `Temporal payroll B2 ${marker}`,
      'Execution Source': 'Internal',
      Host: '',
      Support: '',
      Technical: 'K01: Synthetic technical worker B2',
      'Host count': 0,
      'Support count': 0,
      'Technical count': 1,
      custom_fields: {
        'Khung nhân sự': 'K01 10:00 - 12:00 H0 T0 KT1',
        'Số khung': '1',
      },
    }], {
      brands: new Map([[brandName, brandId]]),
      platforms: new Map([[platformName, platformId]]),
      campaigns: new Map(),
    }))
    assert.equal(parsed2.errors.length, 0, 'B2_SHIFT_FIXTURE_PARSE_FAILED')
    const shift2 = await shiftRepository.create(parsed2.validShifts[0])
    seedTemporalAgencyFixture({ databaseContainer, marker, shiftId: shift2.id, brandId, shiftDate,
      actorIds: [leader.businessUserId, member.businessUserId, replacement.businessUserId] })
    const staffingSegments2 = requireOk(await service.from('shift_staffing_segments')
      .select('id,shift_id').eq('shift_id', shift2.id), 'B2_STAFFING_SEGMENT')
    const shift2Version = requireOk(await service.from('shifts').select('version').eq('id', shift2.id).single(), 'B2_SHIFT_VERSION')
    const assignment2 = requireOk(await creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift2.id, p_user_id: member.businessUserId, p_role: 'technical',
      p_notes: 'Temporal Payroll B2 assignment', p_expected_version: shift2Version.version,
      p_staffing_segment_id: staffingSegments2[0].id,
    }), 'B2_ASSIGNMENT')
    let s2 = await shiftRepository.getById(shift2.id)
    s2 = await shiftRepository.update(shift2.id, { status: 'preparing' }, false, s2.version)
    s2 = await shiftRepository.update(shift2.id, { status: 'live' }, false, s2.version)
    const s2Reg = requireOk(await service.from('shift_registrations').select('version').eq('id', assignment2.id).single(), 'B2_REG_VERSION')
    const rep2Key = randomUUID()
    const rep2Res = await creator.client.rpc('replace_shift_assignment_with_incident_v1', {
      p_shift_id: shift2.id, p_staffing_segment_id: staffingSegments2[0].id, p_registration_id: assignment2.id,
      p_replacement_user_id: replacement.businessUserId, p_role: 'technical',
      p_expected_shift_version: s2.version, p_expected_registration_version: s2Reg.version,
      p_effective_at: new Date(`${shiftDate}T11:00:00+07:00`).toISOString(),
      p_reason: 'Synthetic emergency replacement for B2 workflow', p_is_emergency: true,
      p_idempotency_key: rep2Key, p_incident_type: 'other', p_evidence_reference_id: null,
    })
    if (rep2Res.error) console.error(`B2_REPLACEMENT_ERR:HTTP_500:${rep2Res.error.code}:${rep2Res.error.message}`)
    const rep2Result = requireOk(rep2Res, 'B2_REPLACEMENT')
    s2 = await shiftRepository.getById(shift2.id)
    const completed2 = await shiftRepository.update(shift2.id, { status: 'completed' }, false, s2.version)
    assert.ok(completed2, 'B2_COMPLETE_SHIFT_FAILED')

    const report2 = requireOk(await creator.client.rpc('create_report', { p_data: {
      shift_id: shift2.id, dashboard_platform: 'other', revenue: 0, orders: 0,
      normalized_metrics: { synthetic_temporal_payroll_b2_fixture: true },
    } }), 'B2_SYNTHETIC_REPORT_CREATE')
    const checksum2 = createHash('sha256').update(`synthetic temporal payroll KV B2 ${marker}`).digest('hex')
    requireOk(await creator.client.rpc('upsert_live_report_image_with_storage_metadata', { p_data: {
      report_id: report2.id,
      category: 'key_visual',
      file_url: 'https://temporal-payroll.example.test/synthetic-b2-kv.jpg',
      file_name: 'synthetic-b2-kv.jpg',
      mime_type: 'image/jpeg',
      size_bytes: 1,
      is_cover: true,
      provider: 'google_drive',
      external_file_id: `synthetic-tpay-b2-kv-${marker}`,
      external_parent_id: `synthetic-tpay-b2-parent-${marker}`,
      checksum_sha256: checksum2,
    } }), 'B2_SYNTHETIC_VISIBILITY_KV_FIXTURE_CREATE')
    const report2Version = requireOk(await service.from('reports').select('version_number')
      .eq('id', report2.id).single(), 'B2_SYNTHETIC_REPORT_VERSION_READBACK')
    requireOk(await creator.client.rpc('update_report', {
      p_report_id: report2.id,
      p_patch: { status: 'confirmed', metrics_confirmed: true,
        confirmed_at: new Date().toISOString(), confirmed_by: creator.businessUserId },
      p_expected_version: Number(report2Version.version_number),
      p_reason: 'Synthetic report fixture for Temporal Payroll B2 acceptance',
      p_event: 'confirm',
    }), 'B2_SYNTHETIC_REPORT_CONFIRM')

    await seedTemporalAttendanceFixture({ service, databaseContainer, marker, shiftId: shift2.id,
      staffId: member.businessUserId, assignmentId: assignment2.id,
      start: new Date(`${shiftDate}T10:00:00+07:00`).toISOString(),
      end: new Date(`${shiftDate}T11:00:00+07:00`).toISOString() })
    await seedTemporalAttendanceFixture({ service, databaseContainer, marker, shiftId: shift2.id,
      staffId: replacement.businessUserId, assignmentId: rep2Result.registration.id,
      start: new Date(`${shiftDate}T11:00:00+07:00`).toISOString(),
      end: new Date(`${shiftDate}T12:00:00+07:00`).toISOString() })

    // Authenticated recording for original staff AFTER replacement on completed shift
    const originalB2Actual = await actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
      action: 'record', shift_id: shift2.id, staff_id: member.businessUserId,
      operational_role: 'technical', assignment_id: assignment2.id,
      event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: new Date(`${shiftDate}T10:00:00+07:00`).toISOString(),
      actual_end_at: new Date(`${shiftDate}T11:00:00+07:00`).toISOString(),
      evidence_note: 'Authenticated original-staff actual recording after replacement',
    }))
    const originalB2Body = await responseBody(originalB2Actual, 'B2_ORIGINAL_STAFF_ACTUAL', 201)
    assert.equal(originalB2Body.segment.review_status, 'draft')

    // Authenticated review for original staff segment
    const reviewedOriginalB2 = await actualHandler.POST(apiRequest('/api/workforce/actual', administrator.token, {
      action: 'review', segment_id: originalB2Body.segment.id,
      expected_version: originalB2Body.segment.version, decision: 'approved',
      review_note: 'Approve original staff worked interval before replacement',
    }))
    const originalB2Approved = await responseBody(reviewedOriginalB2, 'B2_ORIGINAL_STAFF_REVIEW', 200)
    assert.equal(originalB2Approved.segment.review_status, 'approved')
    assert.equal(originalB2Approved.segment.payroll_decision.state, 'admin_confirmed')

    // Authenticated recording for replacement staff
    const replacementB2Actual = await actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
      action: 'record', shift_id: shift2.id, staff_id: replacement.businessUserId,
      operational_role: 'technical', assignment_id: rep2Result.registration.id,
      event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: new Date(`${shiftDate}T11:00:00+07:00`).toISOString(),
      actual_end_at: new Date(`${shiftDate}T12:00:00+07:00`).toISOString(),
      evidence_note: 'Authenticated replacement actual recording',
    }))
    const replacementB2Body = await responseBody(replacementB2Actual, 'B2_REPLACEMENT_ACTUAL', 201)
    const reviewedReplacementB2 = await actualHandler.POST(apiRequest('/api/workforce/actual', administrator.token, {
      action: 'review', segment_id: replacementB2Body.segment.id,
      expected_version: replacementB2Body.segment.version, decision: 'approved',
      review_note: 'Approve replacement staff worked interval',
    }))
    const replacementB2Approved = await responseBody(reviewedReplacementB2, 'B2_REPLACEMENT_REVIEW', 200)
    assert.equal(replacementB2Approved.segment.review_status, 'approved')
    assert.equal(replacementB2Approved.segment.payroll_decision.state, 'admin_confirmed')

    // Independent PostgreSQL readback for B2 segments
    const b2Rows = await pool.query(`select id, staff_id, assignment_id, review_status,
      extract(epoch from (actual_end_at-actual_start_at))::integer as worked_seconds
      from public.workforce_actual_segments where shift_id=$1 order by staff_id`, [shift2.id])
    assert.equal(b2Rows.rows.length, 2, 'B2_SEGMENT_CARDINALITY')
    assert.ok(b2Rows.rows.every(r => r.review_status === 'approved' && r.worked_seconds === 3600))

    await responseBody(await postPayroll({ action: 'auto_calculate_draft', period_id: period.period.id }), 'B2_POST_REPLACEMENT_PAYROLL', 201)
    const b2Lines = await pool.query(`select id, segment_id, staff_id, payable_seconds, net_vnd
      from public.workforce_payroll_lines
      where period_id=$1 and segment_id in ($2, $3) and voided_at is null order by staff_id`,
      [period.period.id, originalB2Body.segment.id, replacementB2Body.segment.id])
    assert.equal(b2Lines.rows.length, 2, 'B2_PAYROLL_LINE_CARDINALITY')
    for (const [staffId, segmentId] of [[member.businessUserId, originalB2Body.segment.id], [replacement.businessUserId, replacementB2Body.segment.id]]) {
      const matching = b2Lines.rows.filter(line => line.staff_id === staffId && line.segment_id === segmentId)
      assert.equal(matching.length, 1, 'B2_DUPLICATE_OR_MISSING_PAYROLL_LINE')
      assert.equal(matching[0].payable_seconds, 3600)
      assert.equal(Number(matching[0].net_vnd), 360000)
    }

    mkdirSync(evidenceDir, { recursive: true })
    const evidence = { schema: 'rc19-w4-temporal-payroll-b1-b2/v1', status: 'PASS',
      application_sha: actualApplicationSha, module_sha256: testModuleSha256, runtime_marker: marker,
      actor_business_user_ids: actorIdentities, original_before: before, original_after: await readHistorical(),
      original_actual_origin: 'synthetic_fixture', live_actual_denial_status: recorded.status,
      payroll_before: payrollBefore, payroll_after: await readPayroll(),
      synthetic_photo_receipts_before: photosBefore, synthetic_photo_receipts_after: await readPhotos(),
      synthetic_attendance_before: attendanceBefore, synthetic_attendance_after: await readAttendance(),
      replacement_attendance: replacementEvents.rows, replacement_attendance_origin: 'synthetic_fixture',
      replacement_photo_checksum: replacementAttendance.checksum, receipt,
      negative_authorization: { member_sqlstate: unauthorized.error.code, stale_sqlstate: stale.error.code,
        changed_payload_sqlstate: changed.error.code, completed_sqlstate: completedAttempt.error.code,
        completed_receipt_count: completedReceipts.rows[0].count }, replayed_replacement_id: replay.replacement_id,
      independently_read_payroll_lines: bothLines.rows,
      b2_authenticated_replaced_actual: {
        original_segment: originalB2Approved.segment,
        replacement_segment: replacementB2Approved.segment,
        postgres_readback: b2Rows.rows,
        payroll_lines: b2Lines.rows,
      },
      provider_acceptance: 'NOT_RUN_SYNTHETIC_RECEIPTS_ONLY',
      replacement_registration_id: replacementResult.registration.id, replacement_actual: replacementRows.rows[0],
      credentials_included: false }
    writeFileSync(join(evidenceDir, `rc19-w4-temporal-payroll-b1-b2-${marker}.json`),
      `${JSON.stringify(evidence, null, 2)}\n`, { flag: 'wx' })
  } catch (error) {
    console.error(`B1_B2_FAILURE_STAGE=${executionStage}`)
    const safeMsg = (error?.message || String(error)).replace(/[^A-Za-z0-9_]/g, '_').slice(0, 75)
    console.error(`B1_B2_ERR_DETAIL:HTTP_500:${safeMsg}`)
    throw error
  } finally {
    await pool.end()
  }
})
