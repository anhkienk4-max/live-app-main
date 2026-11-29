// Combined lifecycle checkpoint based on reviewed temporal probes; remaining steps stay blocked.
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
import { createSupabaseScheduleImportPort } from '../lib/services/supabaseScheduleImportService.ts'
import { summarizeImportResult } from '../lib/utils/scheduleImportBatch.ts'
import { normalizeScheduleImportResult } from '../lib/utils/scheduleImportPreview.ts'
import { parseScheduleRows } from '../lib/utils/excelUtils.ts'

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

test('RC19 W4 combined: authenticated import through approved actual work on the same segment', async () => {
  const actualApplicationSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
  assert.match(actualApplicationSha, /^[a-f0-9]{40}$/u, 'CHECKED_OUT_APPLICATION_SHA_INVALID')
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
    const brandName = `Temporal Payroll A2 ${marker}`
    requireOk(await service.from('brands').insert({ id: brandId, name: brandName, status: 'active' })
      .select('id').single(), 'SYNTHETIC_BRAND_CREATE')
    const platformId = `platform_tpay_${randomUUID().replaceAll('-', '').slice(0, 18)}`
    const platformName = `Temporal Payroll A2 ${marker}`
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
    const importPort = createSupabaseScheduleImportPort(creator.client)
    const batch = await importPort.createBatch({ source: 'google_sheets', sourceName: `Combined synthetic ${marker}`,
      createdBy: creator.businessUserId, summary: summarizeImportResult(parsed),
      previewRows: parsed.rows.map(row => row.row) })
    const batchRows = await importPort.listBatchRows(batch.id)
    assert.equal(batchRows.length, 1, 'COMBINED_IMPORT_PREVIEW_ROW_REQUIRED')
    const shiftRepository = createSupabaseShiftRepository(creator.client)
    const imported = await shiftRepository.createFromImport(batch.id, batchRows[0].source_row_number, parsed.validShifts[0])
    assert.ok(imported.shift?.id, 'COMBINED_IMPORT_CONFIRM_FAILED')
    const shift = imported.shift
    const importReadback = await pool.query(`select b.outcome, b.shift_id, s.brand_id from public.schedule_import_batch_rows b join public.shifts s on s.id=b.shift_id where b.batch_id=$1 and b.row_number=$2`, [batch.id, String(batchRows[0].source_row_number)])
    assert.equal(importReadback.rows.length, 1, 'COMBINED_IMPORT_RECEIPT_CARDINALITY')
    assert.equal(importReadback.rows[0].shift_id, shift.id, 'COMBINED_IMPORT_RECEIPT_SHIFT_MISMATCH')
    assert.equal(importReadback.rows[0].brand_id, brandId, 'COMBINED_IMPORT_BRAND_MISMATCH')
    assert.equal(importReadback.rows[0].outcome, 'imported', 'COMBINED_IMPORT_RECEIPT_OUTCOME')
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

    const startMoment = new Date(`${shiftDate}T06:43:00+07:00`).toISOString()
    const endMoment = new Date(`${shiftDate}T09:05:00+07:00`).toISOString()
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
    executionStage = 'segment_boundary_denials'
    const attemptOutsideSegment = async (start, end) => actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
      action: 'record', shift_id: shift.id, staff_id: member.businessUserId,
      operational_role: 'technical', assignment_id: assignment.id,
      event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: new Date(`${shiftDate}T${start}+07:00`).toISOString(),
      actual_end_at: new Date(`${shiftDate}T${end}+07:00`).toISOString(),
      evidence_note: 'Synthetic segment boundary denial acceptance',
    }))
    const beforeBoundary = await pool.query('select count(*)::integer as count from public.workforce_actual_segments where assignment_id=$1', [assignment.id])
    const earlyBoundary = await attemptOutsideSegment('06:59:59', '07:30:00')
    assert.equal(earlyBoundary.status, 409, 'A2_EARLY_SEGMENT_BOUNDARY_NOT_DENIED')
    assert.equal((await earlyBoundary.json()).error.code, 'WORKFORCE_ACTUAL_CONFLICT_OR_INVALID')
    const lateBoundary = await attemptOutsideSegment('08:30:00', '09:00:01')
    assert.equal(lateBoundary.status, 409, 'A2_LATE_SEGMENT_BOUNDARY_NOT_DENIED')
    assert.equal((await lateBoundary.json()).error.code, 'WORKFORCE_ACTUAL_CONFLICT_OR_INVALID')
    const afterBoundary = await pool.query('select count(*)::integer as count from public.workforce_actual_segments where assignment_id=$1', [assignment.id])
    assert.deepEqual(afterBoundary.rows, beforeBoundary.rows, 'A2_REJECTED_BOUNDARY_PERSISTED')
    executionStage = 'approve_segment_actual_and_readback'
    const recorded = await actualHandler.POST(apiRequest('/api/workforce/actual', creator.token, {
      action: 'record', shift_id: shift.id, staff_id: member.businessUserId,
      operational_role: 'technical', assignment_id: assignment.id,
      event_kind: 'worked', coverage_kind: 'planned',
      actual_start_at: new Date(`${shiftDate}T07:00:00+07:00`).toISOString(),
      actual_end_at: new Date(`${shiftDate}T09:00:00+07:00`).toISOString(),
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
    assert.equal(row.worked_seconds, 7200, 'A2_PREPARATION_NOT_PAYABLE')
    assert.equal(row.review_status, 'approved')
    assert.equal(row.line_count, 0, 'A2_APPROVAL_DOES_NOT_CREATE_PAYROLL')
    executionStage = 'reporting_readback'
    const authenticatedReport = requireOk(await creator.client.from('reports')
      .select('id,shift_id,status,metrics_confirmed,version_number').eq('id', report.id).single(),
    'COMBINED_REPORT_AUTHENTICATED_READBACK')
    assert.equal(authenticatedReport.shift_id, shift.id)
    assert.equal(authenticatedReport.status, 'confirmed')
    assert.equal(authenticatedReport.metrics_confirmed, true)
    const reportReadback = await pool.query(`select r.id, r.shift_id, r.status, r.metrics_confirmed, r.version_number,
      (select count(*)::integer from public.report_revisions v where v.report_id=r.id and v.version=r.version_number and v.status='confirmed') as confirmed_revision_count
      from public.reports r where r.id=$1`, [report.id])
    assert.equal(reportReadback.rows.length, 1, 'COMBINED_REPORT_CARDINALITY')
    assert.equal(reportReadback.rows[0].shift_id, shift.id, 'COMBINED_REPORT_SHIFT_MISMATCH')
    assert.equal(reportReadback.rows[0].status, 'confirmed')
    assert.equal(reportReadback.rows[0].metrics_confirmed, true)
    assert.equal(reportReadback.rows[0].version_number, authenticatedReport.version_number)
    assert.equal(reportReadback.rows[0].confirmed_revision_count, 1, 'COMBINED_REPORT_REVISION_MISMATCH')

    executionStage = 'payroll_calculation_and_lock'
    const payroll = createWorkforcePayrollHandler({ createClient: () => service,
      createSessionClient: async () => administrator.client, resolveUser, isEnabled: () => true })
    const postPayroll = (actor, body) => payroll.POST(apiRequest('/api/workforce/payroll', actor.token, body))
    const rate = await responseBody(await postPayroll(administrator, {
      action: 'register_rate', staff_id: member.businessUserId, operational_role: 'technical',
      effective_from: shiftDate, effective_through: null, vnd_per_hour: 360000,
      overtime_multiplier_basis_points: 10000, approval_note: 'Synthetic combined lifecycle rate',
    }), 'COMBINED_REGISTER_RATE', 201)
    const period = await responseBody(await postPayroll(administrator, {
      action: 'create_period', period_start: shiftDate, period_end: shiftDate,
    }), 'COMBINED_CREATE_PERIOD', 201)
    const periodId = period.period.id
    await responseBody(await postPayroll(administrator, { action: 'auto_calculate_draft', period_id: periodId }), 'COMBINED_CALCULATE', 201)
    const readLines = async () => (await pool.query(`select id, period_id, segment_id, staff_id, rate_card_id,
      actual_seconds, payable_seconds, gross_vnd, adjustment_vnd, net_vnd, version
      from public.workforce_payroll_lines where period_id=$1 and segment_id=$2 and voided_at is null`,
    [periodId, created.segment.id])).rows
    const lines = await readLines()
    assert.equal(lines.length, 1, 'COMBINED_PAYROLL_LINE_COUNT')
    assert.equal(lines[0].staff_id, member.businessUserId)
    assert.equal(lines[0].rate_card_id, rate.rate.id)
    assert.equal(lines[0].actual_seconds, row.worked_seconds)
    assert.equal(lines[0].payable_seconds, 7200)
    assert.equal(Number(lines[0].gross_vnd), 720000)
    assert.equal(Number(lines[0].adjustment_vnd), 0)
    assert.equal(Number(lines[0].net_vnd), 720000)
    const retry = await responseBody(await postPayroll(administrator, { action: 'auto_calculate_draft', period_id: periodId }), 'COMBINED_RETRY', 200)
    assert.equal(retry.prepared_count, 0)
    assert.equal(retry.recalculated_count, 0)
    assert.deepEqual(await readLines(), lines, 'COMBINED_PAYROLL_RETRY_CHANGED_LINE')
    for (const [actor, from, to] of [[creator, 'draft', 'reviewed'], [administrator, 'reviewed', 'confirmed'],
      [creator, 'confirmed', 'payroll_ready'], [administrator, 'payroll_ready', 'locked']]) {
      await responseBody(await postPayroll(actor, { action: 'transition', period_id: periodId,
        expected_status: from, target_status: to, reason: `Synthetic combined ${from} to ${to}` }), `COMBINED_TRANSITION_${to}`)
    }
    const lockedPeriod = await pool.query('select id,status,locked_at from public.workforce_payroll_periods where id=$1', [periodId])
    assert.equal(lockedPeriod.rows[0]?.status, 'locked')
    assert.ok(lockedPeriod.rows[0]?.locked_at)
    const lockedRecalc = await postPayroll(administrator, { action: 'auto_calculate_draft', period_id: periodId })
    assert.equal(lockedRecalc.status, 409, 'COMBINED_LOCKED_RECALC_NOT_DENIED')
    assert.deepEqual(await readLines(), lines, 'COMBINED_LOCKED_PAYROLL_CHANGED')
    mkdirSync(evidenceDir, { recursive: true })
    const evidence = { schema: 'rc19-w4-combined-lifecycle-partial/v1', status: 'BLOCKED',
      remaining: ['calendar_browser', 'authenticated_attendance', 'live_monitoring'],
      attendance_fixture_scope: 'Synthetic seeded evidence; actual authenticated check-in/out was not executed.',
      application_sha: actualApplicationSha, module_sha256: testModuleSha256,
      runtime_marker: marker, actor_business_user_ids: actorIdentities,
      fixture: { batch_id: batch.id, shift_id: shift.id, segment_id: staffingSegment.id, assignment_id: assignment.id, actor_id: member.businessUserId, brand_id: brandId },
      import_postgres_readback: importReadback.rows[0],
      report_postgres_readback: reportReadback.rows[0], payroll_postgres_readback: { period: lockedPeriod.rows[0], line: lines[0] },
      expected: { worked_seconds: 7200, payroll_lines_before_calculation: 0 },
      postgres_readback: row, boundary_denials: { before_segment_status: earlyBoundary.status,
        after_segment_status: lateBoundary.status, rows_before: beforeBoundary.rows[0].count,
        rows_after: afterBoundary.rows[0].count }, credentials_included: false }
    writeFileSync(join(evidenceDir, `rc19-w4-combined-lifecycle-${marker}.json`),
      `${JSON.stringify(evidence, null, 2)}\n`, { flag: 'wx' })
  } catch (error) {
    console.error(`A2_FAILURE_STAGE=${executionStage}`)
    throw error
  } finally {
    await pool.end()
  }
})
