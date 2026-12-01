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
import { createAttendancePhotoReviewHandler } from '../lib/server/attendancePhotoReviewHandler.ts'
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

test('RC19 W4 A2: overnight ICT and simultaneous independent co-hosts', async () => {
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

    const [creator, administrator, leader, member, coworker] = await Promise.all([
      seedActor(service, runtimeUrl, anonKey, 'FixtureAdmin', 'admin'),
      seedActor(service, runtimeUrl, anonKey, 'PayrollAdmin', 'admin'),
      seedActor(service, runtimeUrl, anonKey, 'PayrollLeader', 'leader'),
      seedActor(service, runtimeUrl, anonKey, 'Worker', 'member', ['host']),
      seedActor(service, runtimeUrl, anonKey, 'Coworker', 'member', ['host']),
    ])
    actorIdentities = {
      fixture_admin: creator.businessUserId, approving_admin: administrator.businessUserId,
      leader: leader.businessUserId, member: member.businessUserId, coworker: coworker.businessUserId,
    }
    executionStage = 'provision_scoped_fixtures'
    const sessions = new Map([creator, administrator, leader, member, coworker].map(actor => [actor.token, actor.client]))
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
    const brandName = `Temporal Payroll A2 Cohost ${marker}`
    requireOk(await service.from('brands').insert({ id: brandId, name: brandName, status: 'active' })
      .select('id').single(), 'SYNTHETIC_BRAND_CREATE')
    const platformId = `platform_tpay_${randomUUID().replaceAll('-', '').slice(0, 18)}`
    const platformName = `Temporal Payroll A2 Cohost ${marker}`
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
      from generate_series(date '2026-11-10', $1::date - interval '2 day', interval '1 day') d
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
      Time: '21:00 - 03:00',
      Brand: brandName,
      Platform: platformName,
      'Shift title': `Temporal payroll ${marker}`,
      'Execution Source': 'Internal',
      Host: 'K01: Synthetic host one, Synthetic host two',
      Support: '',
      Technical: '',
      'Host count': 2,
      'Support count': 0,
      'Technical count': 0,
      custom_fields: {
        'Khung nhân sự': 'K01 22:00 - 02:00 H2 T0 KT0',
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
      actorIds: [leader.businessUserId, member.businessUserId, coworker.businessUserId] })
    const staffingSegments = requireOk(await service.from('shift_staffing_segments')
      .select('id,shift_id,segment_index,start_at,end_at').eq('shift_id', shift.id), 'STAFFING_SEGMENT_FIXTURE_READBACK')
    assert.equal(staffingSegments.length, 1, 'SINGLE_ASSIGNED_SEGMENT_REQUIRED')
    const staffingSegment = staffingSegments[0]
    const shiftVersion = requireOk(await service.from('shifts').select('version').eq('id', shift.id).single(),
      'SHIFT_VERSION_READBACK')
    const assignment = requireOk(await creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id,
      p_user_id: member.businessUserId,
      p_role: 'host',
      p_notes: 'Temporal Payroll synthetic fixture assignment',
      p_expected_version: shiftVersion.version,
      p_staffing_segment_id: staffingSegment.id,
    }), 'SEGMENT_ASSIGNMENT_FIXTURE_CREATE')

    const updatedVersion = requireOk(await service.from('shifts').select('version').eq('id', shift.id).single(), 'A2_COWORKER_SHIFT_VERSION')
    const coworkerAssignment = requireOk(await creator.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: shift.id, p_user_id: coworker.businessUserId, p_role: 'host',
      p_notes: 'Synthetic simultaneous overnight coworker', p_expected_version: updatedVersion.version,
      p_staffing_segment_id: staffingSegment.id,
    }), 'A2_COWORKER_ASSIGNMENT')

    const shiftNow = await shiftRepository.getById(shift.id)
    assert.ok(shiftNow, 'SHIFT_FIXTURE_READ_FAILED')
    let transitioned = await shiftRepository.update(shift.id, { status: 'preparing' }, false, shiftNow.version)
    assert.ok(transitioned, 'SHIFT_FIXTURE_PREPARING_FAILED')
    transitioned = await shiftRepository.update(shift.id, { status: 'live' }, false, transitioned.version)
    assert.ok(transitioned, 'SHIFT_FIXTURE_LIVE_FAILED')
    transitioned = await shiftRepository.update(shift.id, { status: 'completed' }, false, transitioned.version)
    assert.ok(transitioned, 'SHIFT_FIXTURE_COMPLETION_FAILED')

    const startMoment = new Date(`${shiftDate}T21:43:00+07:00`).toISOString()
    const endMoment = new Date(Date.parse(`${shiftDate}T22:00:00+07:00`) + 4 * 3600000 + 300000).toISOString()
    await seedTemporalAttendanceFixture({ service, databaseContainer, marker, shiftId: shift.id,
      staffId: member.businessUserId, assignmentId: assignment.id, start: startMoment, end: endMoment, role: 'host' })
    await seedTemporalAttendanceFixture({ service, databaseContainer, marker, shiftId: shift.id,
      staffId: coworker.businessUserId, assignmentId: coworkerAssignment.id, start: startMoment, end: endMoment, role: 'host' })
    const reviewApi = createAttendancePhotoReviewHandler({ resolveUser, createClient: async () => administrator.client,
      createAdminClient: () => service, isEnabled: () => true })
    const photoEvents = await pool.query('select id, staff_id, assignment_id from public.self_attendance_events where shift_id=$1 order by id', [shift.id])
    assert.equal(photoEvents.rows.length, 4, 'A2_COHOST_PHOTO_EVENTS_REQUIRED')
    for (const event of photoEvents.rows) {
      const reviewResponse = await reviewApi.POST(apiRequest('/api/workforce/attendance-photo-review', administrator.token, {
        event_id: event.id, expected_version: 0, expected_evidence_revision: 1, decision: 'approved',
        reason: 'Independent synthetic photo review for co-host acceptance', idempotency_key: randomUUID(),
      }))
      const review = await responseBody(reviewResponse, 'A2_COHOST_PHOTO_REVIEW')
      assert.equal(review.review.decision, 'approved')
    }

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
    executionStage = 'verify_overnight_business_date_and_segment'
    const overnightStart = new Date(`${shiftDate}T22:00:00+07:00`).toISOString()
    const overnightEnd = new Date(Date.parse(overnightStart) + 4 * 3600000).toISOString()
    assert.equal(new Date(staffingSegment.start_at).toISOString(), overnightStart, 'A2_OVERNIGHT_SEGMENT_START')
    assert.equal(new Date(staffingSegment.end_at).toISOString(), overnightEnd, 'A2_OVERNIGHT_SEGMENT_END')
    const businessDate = await pool.query('select date::text as date from public.shifts where id=$1', [shift.id])
    assert.equal(businessDate.rows[0]?.date, shiftDate, 'A2_OVERNIGHT_BUSINESS_DATE')
    const attemptInterval = (start, end) => actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
      action: 'record', shift_id: shift.id, staff_id: member.businessUserId,
      operational_role: 'host', assignment_id: assignment.id, event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: start, actual_end_at: end, evidence_note: 'Synthetic overnight boundary validation',
    }))
    const beforeStart = await attemptInterval(new Date(Date.parse(overnightStart) - 1000).toISOString(),
      new Date(Date.parse(overnightStart) + 1800000).toISOString())
    assert.equal(beforeStart.status, 409, 'A2_OVERNIGHT_BEFORE_START_NOT_DENIED')
    assert.equal((await beforeStart.json()).error.code, 'WORKFORCE_ACTUAL_CONFLICT_OR_INVALID')
    const afterEnd = await attemptInterval(new Date(Date.parse(overnightEnd) - 1800000).toISOString(),
      new Date(Date.parse(overnightEnd) + 1000).toISOString())
    assert.equal(afterEnd.status, 409, 'A2_OVERNIGHT_AFTER_END_NOT_DENIED')
    assert.equal((await afterEnd.json()).error.code, 'WORKFORCE_ACTUAL_CONFLICT_OR_INVALID')
    const rejectedReadback = await pool.query('select count(*)::integer as count from public.workforce_actual_segments where assignment_id=$1', [assignment.id])
    assert.equal(rejectedReadback.rows[0].count, 0, 'A2_OVERNIGHT_REJECTED_INTERVAL_PERSISTED')
    executionStage = 'approve_segment_actual_and_readback'
    const recorded = await actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
      action: 'record', shift_id: shift.id, staff_id: member.businessUserId,
      operational_role: 'host', assignment_id: assignment.id,
      event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: overnightStart,
      actual_end_at: overnightEnd,
      evidence_note: 'Synthetic segment worked time excluding preparation',
    }))
    const created = await responseBody(recorded, 'A2_RECORD', 201)
    const reviewed = await actualHandler.POST(apiRequest('/api/workforce/actual', administrator.token, {
      action: 'review', segment_id: created.segment.id,
      expected_version: created.segment.version, decision: 'approved',
      review_note: 'Approve actual segment work without early preparation',
    }))
    const approved = await responseBody(reviewed, 'A2_ADMIN_REVIEW')
    assert.equal(approved.segment.review_status, 'approved')
    assert.equal(approved.segment.payroll_decision.state, 'admin_confirmed')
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
    assert.equal(actual.rows.length, 1, 'A2_READBACK_CARDINALITY')
    const row = actual.rows[0]
    assert.equal(row.shift_id, shift.id)
    assert.equal(row.staff_id, member.businessUserId)
    assert.equal(row.assignment_id, assignment.id)
    assert.equal(row.staffing_segment_id, staffingSegment.id)
    assert.equal(row.segment_index, 1)
    assert.equal(row.worked_seconds, 14400, 'A2_OVERNIGHT_EXACT_SECONDS')
    assert.equal(row.review_status, 'approved')
    assert.equal(row.line_count, 0, 'A2_APPROVAL_DOES_NOT_CREATE_PAYROLL')
    const overlap = await attemptInterval(overnightStart, overnightEnd)
    assert.equal(overlap.status, 409, 'A2_SAME_HOST_OVERLAP_NOT_DENIED')
    assert.equal((await overlap.json()).error.code, 'WORKFORCE_APPROVED_STAFF_OVERLAP')
    const overlapReadback = await pool.query('select count(*)::integer as count from public.workforce_actual_segments where assignment_id=$1', [assignment.id])
    assert.equal(overlapReadback.rows[0].count, 1, 'A2_OVERLAP_PERSISTED')
    const coworkerRecord = await actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
      action: 'record', shift_id: shift.id, staff_id: coworker.businessUserId, operational_role: 'host',
      assignment_id: coworkerAssignment.id, event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: overnightStart, actual_end_at: overnightEnd,
      evidence_note: 'Synthetic simultaneous independent overnight work',
    }))
    const coworkerActual = await responseBody(coworkerRecord, 'A2_COWORKER_RECORD', 201)
    const coworkerReview = await actualHandler.POST(apiRequest('/api/workforce/actual', administrator.token, {
      action: 'review', segment_id: coworkerActual.segment.id, expected_version: coworkerActual.segment.version,
      decision: 'approved', review_note: 'Approve simultaneous independent overnight interval',
    }))
    const coworkerApproved = await responseBody(coworkerReview, 'A2_COWORKER_REVIEW')
    assert.equal(coworkerApproved.segment.review_status, 'approved')
    const coworkerReadback = await pool.query(`select staff_id, assignment_id, review_status,
      extract(epoch from (actual_end_at-actual_start_at))::integer as worked_seconds
      from public.workforce_actual_segments where id=$1`, [coworkerActual.segment.id])
    assert.equal(coworkerReadback.rows.length, 1)
    assert.equal(coworkerReadback.rows[0].staff_id, coworker.businessUserId)
    assert.equal(coworkerReadback.rows[0].assignment_id, coworkerAssignment.id)
    assert.equal(coworkerReadback.rows[0].worked_seconds, 14400)
    assert.equal(coworkerReadback.rows[0].review_status, 'approved')
    assert.notEqual(coworkerAssignment.id, assignment.id)
    const payroll = createWorkforcePayrollHandler({ createClient: () => service,
      createSessionClient: async () => administrator.client, resolveUser, isEnabled: () => true })
    const payrollPost = body => payroll.POST(apiRequest('/api/workforce/payroll', administrator.token, body))
    for (const host of [member, coworker]) {
      await responseBody(await payrollPost({ action: 'register_rate', staff_id: host.businessUserId,
        operational_role: 'host', effective_from: shiftDate, effective_through: null, vnd_per_hour: 360000,
        overtime_multiplier_basis_points: 10000, approval_note: 'Synthetic independent co-host hourly rate' }), 'A2_COHOST_RATE', 201)
    }
    const period = await responseBody(await payrollPost({ action: 'create_period', period_start: shiftDate,
      period_end: shiftDate }), 'A2_COHOST_PERIOD', 201)
    await responseBody(await payrollPost({ action: 'auto_calculate_draft', period_id: period.period.id }), 'A2_COHOST_PAYROLL', 201)
    const payrollRows = await pool.query(`select staff_id, segment_id, payable_seconds, net_vnd
      from public.workforce_payroll_lines where period_id=$1 and voided_at is null order by staff_id`, [period.period.id])
    assert.equal(payrollRows.rows.length, 2, 'A2_COHOST_PAYROLL_CARDINALITY')
    for (const [host, actualId] of [[member, created.segment.id], [coworker, coworkerActual.segment.id]]) {
      const matching = payrollRows.rows.filter(line => line.staff_id === host.businessUserId && line.segment_id === actualId)
      assert.equal(matching.length, 1, 'A2_COHOST_PAYROLL_IDENTITY')
      assert.equal(matching[0].payable_seconds, 14400)
      assert.equal(Number(matching[0].net_vnd), 1440000)
    }
    mkdirSync(evidenceDir, { recursive: true })
    const evidence = { schema: 'rc19-w4-temporal-payroll-a2-cohost/v1', status: 'PASS',
      application_sha: actualApplicationSha, module_sha256: testModuleSha256,
      runtime_marker: marker, actor_business_user_ids: actorIdentities,
      expected: { business_date: shiftDate, worked_seconds: 14400, payroll_lines_before_calculation: 0 },
      postgres_readback: row, coworker_postgres_readback: coworkerReadback.rows[0],
      payroll_postgres_readback: payrollRows.rows, segment_start: overnightStart, segment_end: overnightEnd,
      boundary_denials: { before_start_status: beforeStart.status, after_end_status: afterEnd.status,
        same_host_overlap_status: overlap.status, rejected_rows: rejectedReadback.rows[0].count,
        rows_after_overlap: overlapReadback.rows[0].count }, synthetic_photo_reviews: 4,
      provider_acceptance: 'NOT_RUN_SYNTHETIC_RECEIPTS_ONLY', credentials_included: false }
    writeFileSync(join(evidenceDir, `rc19-w4-temporal-payroll-a2-cohost-${marker}.json`),
      `${JSON.stringify(evidence, null, 2)}\n`, { flag: 'wx' })
  } catch (error) {
    console.error(`A2_FAILURE_STAGE=${executionStage}`)
    throw error
  } finally {
    await pool.end()
  }
})
