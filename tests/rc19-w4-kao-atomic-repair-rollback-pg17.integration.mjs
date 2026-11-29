import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'

const sourcePath = 'tests/rc19-w4-kao-atomic-repair-rollback-pg17.integration.mjs'
const migrationPath = 'supabase/migrations/20261129130000_rc19_w4_kao_atomic_repair_rollback.sql'
const run = (command, args, options = {}) => execFileSync(command, args, {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options,
}).trim()
const sha256 = value => createHash('sha256').update(value).digest('hex')
const exactSourceHash = path => {
  const bytes = readFileSync(path)
  const committed = execFileSync('git', ['show', `HEAD:${path}`], { stdio: ['ignore','pipe','pipe'] })
  assert.ok(bytes.equals(committed), 'KAO_EXECUTED_SOURCE_DIFFERS_FROM_COMMIT')
  return sha256(bytes)
}

function createReadOnlyPostgres(runtime) {
  // Same job-local Docker/psql readback transport as the existing Combined probe.
  assert.match(runtime.container, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u)
  const quote = value => {
    assert.equal(typeof value, 'string', 'KAO_READBACK_PARAMETER_TYPE')
    assert.match(value, /^[A-Za-z0-9_-]+$/u, 'KAO_READBACK_PARAMETER_INVALID')
    return "'" + value + "'"
  }
  return {
    async query(statement, params = []) {
      assert.match(statement.trim(), /^select\s/iu, 'KAO_READBACK_SELECT_REQUIRED')
      const sql = statement.replace(/\$(\d+)/gu, (_, index) => quote(params[Number(index) - 1]))
      const output = execFileSync('docker', [
        'exec', '-i', runtime.container, 'psql', '-X', '-U', 'postgres', '-d', 'postgres',
        '-v', 'ON_ERROR_STOP=1', '-Atq',
      ], {
        input: "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT COALESCE(json_agg(row_to_json(q)), '[]'::json)::text FROM (" + sql + ") q; COMMIT;",
        encoding: 'utf8', stdio: ['pipe','pipe','pipe'], timeout: 30000,
      }).trim()
      const rows = JSON.parse(output)
      assert.ok(Array.isArray(rows), 'KAO_READBACK_ROWS_REQUIRED')
      return { rows }
    },
  }
}
const required = name => {
  const value = process.env[name]?.trim()
  assert.ok(value, `KAO_REQUIRED_ENV_${name}`)
  return value
}
const noError = (result, operation) => {
  if (result?.error) throw new Error(`${operation}:${result.error.code ?? 'ERROR'}`)
  return result.data
}

function runtimeConfiguration() {
  const apiUrl = required('RC19_W4_RUNTIME_URL')
  const api = new URL(apiUrl)
  assert.equal(api.protocol, 'http:', 'KAO_RUNTIME_MUST_BE_HTTP_LOOPBACK')
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(api.hostname), 'KAO_RUNTIME_MUST_BE_LOOPBACK')
  assert.equal(api.port, '55421', 'KAO_RUNTIME_PORT_MISMATCH')

  const databaseUrl = required('RC19_W4_RUNTIME_DATABASE_URL')
  const database = new URL(databaseUrl)
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(database.hostname), 'KAO_DATABASE_MUST_BE_LOOPBACK')
  assert.equal(database.port, '55432', 'KAO_DATABASE_PORT_MISMATCH')
  assert.equal(database.pathname, '/postgres', 'KAO_DATABASE_NAME_MISMATCH')
  assert.equal(database.username, 'postgres', 'KAO_DATABASE_ROLE_MISMATCH')
  assert.ok(database.password, 'KAO_DATABASE_PASSWORD_REQUIRED')

  const container = required('RC19_W4_RUNTIME_DATABASE_CONTAINER')
  assert.match(container, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u, 'KAO_DATABASE_CONTAINER_UNMARKED')
  const marker = required('RC19_W4_RUNTIME_DATABASE_MARKER')
  assert.match(marker, /^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u, 'KAO_RUNTIME_MARKER_INVALID')
  return {
    apiUrl, databaseUrl, container, marker,
    anonKey: required('RC19_W4_RUNTIME_ANON_KEY'),
    serviceKey: required('RC19_W4_RUNTIME_SERVICE_ROLE_KEY'),
  }
}

async function createActor(service, runtime, permission, name) {
  const authUserId = randomUUID()
  const businessUserId = `kao_${randomUUID().replaceAll('-', '').slice(0, 24)}`
  const email = `${businessUserId}@example.test`
  const password = `${randomUUID()}Aa8!`
  const created = await service.auth.admin.createUser({
    id: authUserId, email, password, email_confirm: true,
    app_metadata: { system_permission: permission, business_user_id: businessUserId },
    user_metadata: { full_name: `KAO isolated ${name}` },
  })
  noError(created, `CREATE_${name}_GOTRUE_ACTOR`)
  const inserted = await service.from('business_users').insert({
    id: businessUserId, auth_user_id: authUserId, email,
    full_name: `KAO isolated ${name}`, role: permission === 'member' ? 'staff' : permission,
    system_permission: permission, operational_roles: [], status: 'active', account_status: 'active',
    email_verified: true, auth_provider: 'email',
  }).select('id,auth_user_id,system_permission,status,account_status').single()
  noError(inserted, `CREATE_${name}_BUSINESS_ACTOR`)
  const client = createClient(runtime.apiUrl, runtime.anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const signedIn = await client.auth.signInWithPassword({ email, password })
  noError(signedIn, `SIGN_IN_${name}_GOTRUE`)
  const accessToken = signedIn.data.session?.access_token
  assert.ok(accessToken, `${name}_GOTRUE_ACCESS_TOKEN_REQUIRED`)
  const verified = await client.auth.getUser(accessToken)
  noError(verified, `VERIFY_${name}_GOTRUE_SESSION`)
  assert.equal(verified.data.user.id, authUserId, `${name}_AUTH_IDENTITY_MISMATCH`)
  return { authUserId, businessUserId, permission, client, accessToken }
}

function seedLegacyFixtureRows(runtime, rows) {
  // Only historical synthetic fixture construction, never the repair or rollback being tested.
  assert.match(runtime.container, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u)
  assert.match(runtime.marker, /^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u)
  const permitted = {
    schedule_import_batches: ['id','source','source_name','status','total_rows','valid_rows','imported_rows','created_by','confirmed_at'],
    shifts: ['id','date','start_time','end_time','timezone','start_at','end_at','end_date','crosses_midnight','duration_minutes','brand_id','platform_id','title','status','required_host_count','required_support_count','required_technical_count','registration_cutoff_at','import_batch_id'],
    schedule_import_batch_rows: ['id','batch_id','row_number','outcome','shift_id','source_row'],
    shift_registrations: ['id','shift_id','user_id','operational_role','status','source'],
  }
  const statements = rows.map(([table,row]) => {
    assert.ok(Object.hasOwn(permitted,table),'KAO_FIXTURE_TABLE_NOT_ALLOWED')
    const columns = permitted[table]
    assert.deepEqual(Object.keys(row).sort(), [...columns].sort(), 'KAO_FIXTURE_COLUMNS_MISMATCH')
    assert.match(row.id, /^kao(?:i|s|r|reg)_[a-f0-9]{20,24}$/u, 'KAO_FIXTURE_ID_REQUIRED')
    if (row.shift_id) assert.match(row.shift_id,/^kaos_[a-f0-9]{24}$/u)
    if (row.batch_id) assert.match(row.batch_id,/^kaoi_[a-f0-9]{24}$/u)
    const json = JSON.stringify(row)
    assert.ok(!json.includes('$kaofixture$'),'KAO_FIXTURE_LITERAL_INVALID')
    return 'INSERT INTO public.' + table + ' (' + columns.join(',') + ') SELECT ' +
      columns.join(',') + ' FROM jsonb_populate_record(NULL::public.' + table + ', $kaofixture$' + json + '$kaofixture$::jsonb);'
  })
  const guard = "DO $guard$ BEGIN IF current_database()<>'postgres' OR current_setting('server_version_num')::integer/10000<>17 OR NOT EXISTS (SELECT 1 FROM public.rc19_w4_application_runtime_probe WHERE marker='" + runtime.marker + "') THEN RAISE EXCEPTION 'KAO_FIXTURE_RUNTIME_UNMARKED'; END IF; END $guard$;"
  try {
    execFileSync('docker',['exec','-i',runtime.container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-Atq'], {
      input: 'BEGIN; ' + guard + statements.join('\n') + ' COMMIT;',
      encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,
    })
  } catch (error) {
    const safe = String(error.stderr ?? '').match(/ERROR:\s+([^\n]+)/u)?.[1] ?? 'UNKNOWN'
    throw new Error('KAO_LEGACY_FIXTURE_SEED_FAILED:' + safe.slice(0,160))
  }
}

async function createFixture(service, runtime, actor, suffix) {
  const seed = randomUUID().replaceAll('-', '')
  const brandId = `kaob_${seed.slice(0, 20)}`
  const platformId = `kaop_${seed.slice(0, 20)}`
  const batchId = `kaoi_${seed.slice(0, 24)}`
  const shiftId = `kaos_${seed.slice(0, 24)}`
  const name = `KAO synthetic ${suffix} ${seed.slice(0, 8)}`
  noError(await service.from('brands').insert({ id: brandId, name, status: 'active' }).select('id').single(), 'SEED_BRAND')
  noError(await service.from('platforms').insert({ id: platformId, name, status: 'active' }).select('id').single(), 'SEED_PLATFORM')
  const batchRow = {
    id: batchId, source: 'google_sheets', source_name: `${name}.synthetic`, status: 'confirmed',
    total_rows: 1, valid_rows: 1, imported_rows: 1, created_by: actor.businessUserId,
    confirmed_at: new Date().toISOString(),
  }

  const sourceRow = {
    external_code: 'KAO-20261101-1000-1800',
    source_sha256: '',
    date: '2026-01-11',
    source_date_display: '11/1/2026',
    brand_name: name,
    platform_name: name,
    custom_fields: { 'Khung nhân sự': 'K01 10:00-11:00 H1 T1 KT0\nK02 11:00-16:00 H2 T1 KT0\nK03 16:00-18:00 H1 T1 KT0' },
  }
  const sourceSha256 = sha256(JSON.stringify(sourceRow))
  sourceRow.source_sha256 = sourceSha256

  const shiftRow = {
    id: shiftId, date: '2026-01-11', start_time: '10:00:00', end_time: '18:00:00',
    timezone: 'Asia/Ho_Chi_Minh', start_at: '2026-01-11T03:00:00.000Z',
    end_at: '2026-01-11T11:00:00.000Z', end_date: '2026-01-11', crosses_midnight: false,
    duration_minutes: 480, brand_id: brandId, platform_id: platformId, title: 'KAO-20261101-1000-1800',
    status: 'completed', required_host_count: 1, required_support_count: 1, required_technical_count: 0,
    registration_cutoff_at: '2026-01-10T21:00:00.000Z', import_batch_id: batchId,
  }
  const receiptRow = {
    id: `kaor_${seed.slice(0, 24)}`, batch_id: batchId, row_number: 2,
    outcome: 'imported', shift_id: shiftId, source_row: sourceRow,
  }
  seedLegacyFixtureRows(runtime,[['schedule_import_batches',batchRow],['shifts',shiftRow],['schedule_import_batch_rows',receiptRow]])
  const observed = await createReadOnlyPostgres(runtime).query('SELECT id,version FROM public.shifts WHERE id=$1',[shiftId])
  assert.equal(observed.rows.length,1,'KAO_SEEDED_PARENT_READBACK_REQUIRED')
  return { batchId, shiftId, brandId, platformId, sourceSha256, version: observed.rows[0].version, name }
}

function mutationPayload(fixture, runtime, key, expectedVersion = fixture.version, fault = null) {
  return {
    p_batch_id: fixture.batchId, p_row_number: 2, p_shift_id: fixture.shiftId,
    p_brand_id: fixture.brandId, p_platform_id: fixture.platformId,
    p_expected_version: expectedVersion, p_source_sha256: fixture.sourceSha256,
    p_idempotency_key: key, p_runtime_marker: runtime.marker, p_fault_injection: fault,
  }
}

async function snapshot(client, fixture) {
  // One SQL statement and transaction snapshot for every parent, child, dependency and source value.
  const observed = await client.query(`
    SELECT jsonb_build_object(
      'identity', jsonb_build_object('database',current_database(),
        'server_version_num',current_setting('server_version_num')::integer,
        'marker',(SELECT marker FROM public.rc19_w4_application_runtime_probe WHERE marker=$1)),
      'parent',(SELECT to_jsonb(s) FROM public.shifts s WHERE s.id=$2),
      'segments',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.segment_index,s.id),'[]'::jsonb)
        FROM public.shift_staffing_segments s WHERE s.shift_id=$2),
      'receipts',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.created_at,r.id),'[]'::jsonb)
        FROM private.rc19_w4_kao_repair_receipts r WHERE r.shift_id=$2),
      'dependencies',private.rc19_w4_kao_dependency_snapshot($2),
      'source',(SELECT jsonb_build_object('batch_status',b.status,'total_rows',b.total_rows,
        'imported_rows',b.imported_rows,'row_number',r.row_number,'outcome',r.outcome,'source_row',r.source_row)
        FROM public.schedule_import_batches b JOIN public.schedule_import_batch_rows r ON r.batch_id=b.id
        WHERE b.id=$3 AND r.row_number=2)
    ) AS snapshot
  `, [process.env.RC19_W4_RUNTIME_DATABASE_MARKER, fixture.shiftId, fixture.batchId])
  assert.equal(observed.rows.length,1,'KAO_SNAPSHOT_CARDINALITY')
  const state = observed.rows[0].snapshot
  assert.equal(state.identity.database,'postgres','KAO_READBACK_DATABASE_IDENTITY_MISMATCH')
  assert.equal(Math.trunc(state.identity.server_version_num / 10000),17,'KAO_READBACK_POSTGRES_17_REQUIRED')
  assert.equal(state.identity.marker,process.env.RC19_W4_RUNTIME_DATABASE_MARKER,'KAO_READBACK_MARKER_MISMATCH')
  return state
}

async function expectRpcFailure(actor, functionName, args, code, operation) {
  const result = await actor.client.rpc(functionName, args)
  assert.ok(result.error, `${operation}_MUST_FAIL`)
  assert.equal(result.error.code, code, `${operation}_SQLSTATE`)
  return { code: result.error.code, message: result.error.message }
}

test('RC19 W4 07.04/07.07: KAO repair and guarded rollback on marked PG17', async t => {
  const envKeys = [
    'RC19_W4_RUNTIME_URL', 'RC19_W4_RUNTIME_DATABASE_URL', 'RC19_W4_RUNTIME_DATABASE_CONTAINER',
    'RC19_W4_RUNTIME_DATABASE_MARKER', 'RC19_W4_RUNTIME_ANON_KEY', 'RC19_W4_RUNTIME_SERVICE_ROLE_KEY',
  ]
  const missing = envKeys.filter(name => !process.env[name]?.trim())
  if (missing.length) {
    t.skip(`KAO_MARKED_PG17_RUNTIME_REQUIRED:${missing.join(',')}`)
    return
  }

  const runtime = runtimeConfiguration()
  const applicationSha = run('git', ['rev-parse', 'HEAD'])
  const migrationSha256 = exactSourceHash(migrationPath)
  const moduleSha256 = exactSourceHash(sourcePath)
  const expectedSha = process.env.RC19_W4_APPLICATION_SHA?.trim()
    ?? process.env.RC19_W4_TEMPORAL_APPLICATION_SHA?.trim()
  assert.ok(expectedSha, 'KAO_REVIEWED_APPLICATION_SHA_REQUIRED')
  assert.equal(applicationSha, expectedSha, 'KAO_CHECKED_OUT_APPLICATION_SHA_MISMATCH')

  const pg = createReadOnlyPostgres(runtime)
  const service = createClient(runtime.apiUrl, runtime.serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const evidence = {
    suite: 'rc19-w4-kao-atomic-repair-rollback-pg17', status: 'RUNNING',
    application_sha: applicationSha, test_module_sha256: moduleSha256,
    migration_sha256: migrationSha256, runtime_marker: runtime.marker,
    database_container: runtime.container, credentials_included: false, actors: {}, fixtures: {}, cases: [],
  }
  const capture = async (id, operation) => {
    try {
      const result = await operation()
      evidence.cases.push({ id, status: 'PASS', ...result })
      return result
    } catch (error) {
      evidence.cases.push({ id, status: 'FAIL', error: error?.message ?? 'UNKNOWN' })
      return null
    }
  }
  try {
    const identity = await pg.query(`
      SELECT current_database() AS database,current_setting('server_version_num')::integer AS version_num,
             (SELECT marker FROM public.rc19_w4_application_runtime_probe WHERE marker=$1) AS marker
    `, [runtime.marker])
    assert.equal(identity.rows[0]?.database, 'postgres', 'KAO_DATABASE_IDENTITY_MISMATCH')
    assert.equal(Math.trunc(identity.rows[0]?.version_num / 10000), 17, 'KAO_POSTGRES_17_REQUIRED')
    assert.equal(identity.rows[0]?.marker, runtime.marker, 'KAO_POSTGRES_MARKER_MISMATCH')
    const restMarker = noError(await service.from('rc19_w4_application_runtime_probe').select('marker').eq('marker', runtime.marker), 'KAO_POSTGREST_MARKER')
    assert.equal(restMarker.length, 1, 'KAO_POSTGREST_MARKER_MISMATCH')
    const migrationReceipt = await pg.query(`
      SELECT count(*)::integer AS count
      FROM supabase_migrations.schema_migrations
      WHERE version = '20261129130000'
    `)
    assert.equal(migrationReceipt.rows[0]?.count, 1, 'KAO_REPAIR_MIGRATION_LEDGER_RECEIPT_REQUIRED')
    evidence.migration_receipt = { version: '20261129130000', count: migrationReceipt.rows[0].count }

    const admin = await createActor(service, runtime, 'admin', 'Admin')
    const unauthorized = await createActor(service, runtime, 'leader', 'Leader')
    const dependencyOwner = await createActor(service, runtime, 'member', 'Dependency')
    evidence.actors = {
      admin: { business_user_id: admin.businessUserId, auth_user_id: admin.authUserId, permission: admin.permission },
      unauthorized: { business_user_id: unauthorized.businessUserId, auth_user_id: unauthorized.authUserId, permission: unauthorized.permission },
      dependency_owner: { business_user_id: dependencyOwner.businessUserId, auth_user_id: dependencyOwner.authUserId, permission: dependencyOwner.permission },
    }
    const adminPermission = noError(await admin.client.rpc('rbac01_effective_permission', { p_permission: 'shifts.edit' }), 'KAO_ADMIN_EDIT_PERMISSION')
    assert.equal(adminPermission, true, 'KAO_ADMIN_SHIFTS_EDIT_REQUIRED')
    const deniedPermission = await unauthorized.client.rpc('rbac01_effective_permission', { p_permission: 'shifts.edit' })
    assert.equal(deniedPermission.error, null, 'KAO_LEADER_PERMISSION_QUERY_FAILED')
    // shifts.edit may be granted to a Leader. The KAO RPC additionally requires Admin.
    assert.equal(typeof deniedPermission.data, 'boolean', 'KAO_LEADER_PERMISSION_READBACK_REQUIRED')
    evidence.actors.unauthorized.shifts_edit = deniedPermission.data

    const primary = await createFixture(service, runtime, admin, 'primary')
    evidence.fixtures.primary = primary
    const key = randomUUID()
    const before = await snapshot(pg, primary)
    assert.equal(before.segments.length, 0)
    assert.equal(before.receipts.length, 0)
    assert.equal(before.source?.outcome, 'imported')
    assert.equal(before.parent?.date, '2026-01-11')

    await capture('KAO-REPAIR-ATOMIC-FAULT', async () => {
      const faultFixture = await createFixture(service, runtime, admin, 'repair-fault')
      const faultBefore = await snapshot(pg, faultFixture)
      await expectRpcFailure(admin, 'rc19_w4_repair_kao_schedule_v1',
        mutationPayload(faultFixture, runtime, randomUUID(), faultFixture.version, 'repair_after_parent'),
        'P0001', 'REPAIR_FAULT_AFTER_PARENT')
      const faultAfter = await snapshot(pg, faultFixture)
      assert.deepEqual(faultAfter.parent, faultBefore.parent, 'REPAIR_FAULT_PARENT_ROLLBACK_FAILED')
      assert.deepEqual(faultAfter.segments, [], 'REPAIR_FAULT_SEGMENT_ROLLBACK_FAILED')
      assert.deepEqual(faultAfter.receipts, [], 'REPAIR_FAULT_RECEIPT_ROLLBACK_FAILED')
      return { fixture: faultFixture.shiftId, fault: 'repair_after_parent', before_parent: faultBefore.parent, after_parent: faultAfter.parent, readback: 'independent_postgres_exact' }
    })

    await capture('KAO-REPAIR-DEPENDENCY-DENIAL', async () => {
      const blockedFixture = await createFixture(service, runtime, admin, 'repair-dependency')
      seedLegacyFixtureRows(runtime,[['shift_registrations',{
        id: `kaoreg_${randomUUID().replaceAll('-', '').slice(0, 20)}`, shift_id: blockedFixture.shiftId,
        user_id: dependencyOwner.businessUserId, operational_role: 'host', status: 'cancelled',
        source: 'manual_assignment',
      }]])
      const denial = await expectRpcFailure(admin, 'rc19_w4_repair_kao_schedule_v1',
        mutationPayload(blockedFixture, runtime, randomUUID()), '55000', 'REPAIR_WITH_REGISTRATION_DEPENDENCY')
      const readback = await snapshot(pg, blockedFixture)
      assert.equal(readback.parent?.date, '2026-01-11')
      assert.equal(readback.segments.length, 0)
      assert.equal(readback.receipts.length, 0)
      assert.ok(Number(readback.dependencies.registrations) > 0)
      return { fixture: blockedFixture.shiftId, denial, dependencies: readback.dependencies, readback: 'independent_postgres_no_mutation' }
    })

    const wrongActorFixture = await createFixture(service, runtime, admin, 'wrong-actor')
    await capture('KAO-UNAUTHORIZED-ACTOR-DENIAL', async () => {
      const denial = await expectRpcFailure(unauthorized, 'rc19_w4_repair_kao_schedule_v1',
        mutationPayload(wrongActorFixture, runtime, randomUUID()), '42501', 'LEADER_REPAIR')
      assert.match(denial.message, /KAO_REPAIR_ADMIN_REQUIRED/u, 'KAO_LEADER_DENIAL_REASON')
      const readback = await snapshot(pg, wrongActorFixture)
      assert.equal(readback.parent?.date, '2026-01-11')
      assert.equal(readback.segments.length, 0)
      assert.equal(readback.receipts.length, 0)
      return { fixture: wrongActorFixture.shiftId, denial, readback: 'independent_postgres_no_mutation' }
    })

    await capture('KAO-UNMARKED-RUNTIME-DENIAL', async () => {
      const original = await snapshot(pg, wrongActorFixture)
      const invalid = { ...mutationPayload(wrongActorFixture, runtime, randomUUID()), p_runtime_marker: 'not-a-disposable-runtime' }
      const denial = await expectRpcFailure(admin, 'rc19_w4_repair_kao_schedule_v1', invalid, '42501', 'UNMARKED_RUNTIME_REPAIR')
      assert.match(denial.message, /KAO_DISPOSABLE_RUNTIME_REQUIRED/u)
      const after = await snapshot(pg, wrongActorFixture)
      assert.deepEqual(after, original, 'KAO_UNMARKED_RUNTIME_MUTATED')
      return { fixture: wrongActorFixture.shiftId, denial, readback: 'independent_postgres_no_mutation' }
    })
    const staleFixture = await createFixture(service, runtime, admin, 'stale-version')
    await capture('KAO-STALE-VERSION-DENIAL', async () => {
      const denial = await expectRpcFailure(admin, 'rc19_w4_repair_kao_schedule_v1',
        mutationPayload(staleFixture, runtime, randomUUID(), staleFixture.version + 1), '40001', 'STALE_SHIFT_VERSION')
      const readback = await snapshot(pg, staleFixture)
      assert.equal(readback.parent?.date, '2026-01-11')
      assert.equal(readback.segments.length, 0)
      assert.equal(readback.receipts.length, 0)
      return { fixture: staleFixture.shiftId, denial, readback: 'independent_postgres_no_mutation' }
    })

    const primaryRepair = await capture('KAO-REPAIR-EXACT-PERSISTENCE', async () => {
      const result = noError(await admin.client.rpc('rc19_w4_repair_kao_schedule_v1',
        mutationPayload(primary, runtime, key)), 'ADMIN_REPAIR_RPC')
      assert.equal(result.status, 'repaired')
      assert.equal(result.replayed, false)
      assert.equal(result.staffing_seconds.host_seconds, 46800)
      assert.equal(result.staffing_seconds.support_seconds, 28800)
      assert.equal(result.staffing_seconds.technical_seconds, 0)
      const after = await snapshot(pg, primary)
      assert.equal(after.parent?.date, '2026-11-01')
      assert.equal(after.parent?.start_at, '2026-11-01T03:00:00+00:00')
      assert.equal(after.parent?.end_at, '2026-11-01T11:00:00+00:00')
      assert.equal(after.segments.length, 3)
      assert.deepEqual(after.segments.map(row => [row.segment_index, row.start_at, row.end_at, row.required_host_count, row.required_support_count, row.required_technical_count]), [
        [1, '2026-11-01T03:00:00+00:00', '2026-11-01T04:00:00+00:00', 1, 1, 0],
        [2, '2026-11-01T04:00:00+00:00', '2026-11-01T09:00:00+00:00', 2, 1, 0],
        [3, '2026-11-01T09:00:00+00:00', '2026-11-01T11:00:00+00:00', 1, 1, 0],
      ])
      assert.equal(after.receipts.length, 1)
      assert.deepEqual(after.receipts[0].created_segment_ids, after.segments.map(row => row.id))
      assert.deepEqual(after.receipts[0].before_shift, before.parent)
      return { fixture: primary.shiftId, receipt_id: after.receipts[0].id,
        expected_staffing_hours: { host: 13, support: 8, technical: 0 },
        actual_staffing_hours: {
          host: result.staffing_seconds.host_seconds / 3600,
          support: result.staffing_seconds.support_seconds / 3600,
          technical: result.staffing_seconds.technical_seconds / 3600,
        },
        expected_staffing_seconds: { host: 46800, support: 28800, technical: 0 },
        actual_staffing_seconds: result.staffing_seconds, before: before.parent, after: after.parent,
        segments: after.segments, receipt_count: after.receipts.length,
        readback: 'independent_postgres_exact', api_actor: admin.businessUserId }
    })

    if (primaryRepair) {
      await capture('KAO-REPAIR-SAME-KEY-REPLAY', async () => {
        const replay = noError(await admin.client.rpc('rc19_w4_repair_kao_schedule_v1',
          mutationPayload(primary, runtime, key)), 'ADMIN_REPAIR_REPLAY')
        assert.equal(replay.replayed, true)
        assert.equal(replay.receipt_id, primaryRepair.receipt_id)
        const state = await snapshot(pg, primary)
        assert.equal(state.receipts.length, 1)
        assert.equal(state.segments.length, 3)
        return { fixture: primary.shiftId, receipt_id: replay.receipt_id,
          segment_count: state.segments.length, receipt_count: state.receipts.length,
          readback: 'independent_postgres_no_duplicate' }
      })

      await capture('KAO-REPAIR-CHANGED-PAYLOAD-REJECTION', async () => {
        const denial = await expectRpcFailure(admin, 'rc19_w4_repair_kao_schedule_v1',
          mutationPayload(primary, runtime, key, primary.version + 1), '23505', 'SAME_KEY_CHANGED_PAYLOAD')
        const state = await snapshot(pg, primary)
        assert.equal(state.receipts.length, 1)
        assert.equal(state.segments.length, 3)
        return { fixture: primary.shiftId, denial, receipt_count: state.receipts.length,
          segment_count: state.segments.length, readback: 'independent_postgres_unchanged' }
      })

      await capture('KAO-ROLLBACK-DEPENDENCY-DENIAL', async () => {
        const registrationId = `kaoreg_${randomUUID().replaceAll('-', '').slice(0, 20)}`
        seedLegacyFixtureRows(runtime,[['shift_registrations',{
          id: registrationId, shift_id: primary.shiftId, user_id: dependencyOwner.businessUserId,
          operational_role: 'host', status: 'cancelled', source: 'manual_assignment',
        }]])
        const denial = await expectRpcFailure(admin, 'rc19_w4_rollback_kao_schedule_repair_v1', {
          p_idempotency_key: key, p_expected_repaired_version: primaryRepair.after.version,
          p_runtime_marker: runtime.marker, p_fault_injection: null,
        }, '55000', 'ROLLBACK_WITH_DEPENDENCY')
        const state = await snapshot(pg, primary)
        assert.equal(state.parent?.date, '2026-11-01')
        assert.equal(state.segments.length, 3)
        assert.equal(state.receipts[0]?.status, 'repaired')
        assert.ok(Number(state.dependencies.registrations) > 0)
        return { fixture: primary.shiftId, denial, dependencies: state.dependencies,
          parent_date: state.parent.date, segment_count: state.segments.length,
          readback: 'independent_postgres_no_rollback' }
      })

      // Use another isolated fixture for fault injection and successful rollback so
      // the dependency-denial scenario remains an immutable piece of evidence.
      await capture('KAO-ROLLBACK-FAULTS-AND-EXACT-RESTORE', async () => {
        const rollbackFixture = await createFixture(service, runtime, admin, 'rollback')
        const rollbackKey = randomUUID()
        const original = await snapshot(pg, rollbackFixture)
        const repaired = noError(await admin.client.rpc('rc19_w4_repair_kao_schedule_v1',
          mutationPayload(rollbackFixture, runtime, rollbackKey)), 'ROLLBACK_FIXTURE_REPAIR')
        const repairedState = await snapshot(pg, rollbackFixture)
        const repairedVersion = repairedState.parent.version
        for (const fault of ['rollback_after_parent', 'rollback_after_segment_delete']) {
          await expectRpcFailure(admin, 'rc19_w4_rollback_kao_schedule_repair_v1', {
            p_idempotency_key: rollbackKey, p_expected_repaired_version: repairedVersion,
            p_runtime_marker: runtime.marker, p_fault_injection: fault,
          }, 'P0001', `ROLLBACK_FAULT_${fault}`)
          const faultReadback = await snapshot(pg, rollbackFixture)
          assert.deepEqual(faultReadback.parent, repairedState.parent, `${fault}_PARENT_ATOMICITY`)
          assert.deepEqual(faultReadback.segments, repairedState.segments, `${fault}_SEGMENT_ATOMICITY`)
          assert.deepEqual(faultReadback.receipts, repairedState.receipts, `${fault}_RECEIPT_ATOMICITY`)
        }
        const rolled = noError(await admin.client.rpc('rc19_w4_rollback_kao_schedule_repair_v1', {
          p_idempotency_key: rollbackKey, p_expected_repaired_version: repairedVersion,
          p_runtime_marker: runtime.marker, p_fault_injection: null,
        }), 'ADMIN_GUARDED_ROLLBACK')
        assert.equal(rolled.status, 'rolled_back')
        assert.equal(rolled.replayed, false)
        const restored = await snapshot(pg, rollbackFixture)
        assert.equal(restored.parent.date, original.parent.date)
        assert.equal(restored.parent.start_at, original.parent.start_at)
        assert.equal(restored.parent.end_at, original.parent.end_at)
        assert.equal(restored.parent.required_host_count, original.parent.required_host_count)
        assert.equal(restored.parent.required_support_count, original.parent.required_support_count)
        assert.equal(restored.parent.required_technical_count, original.parent.required_technical_count)
        const comparable = row => {
          const businessState = { ...row }
          delete businessState.version
          delete businessState.updated_at
          delete businessState.updated_by
          return businessState
        }
        assert.deepEqual(comparable(restored.parent), comparable(original.parent), 'ROLLBACK_PARENT_BEFORE_IMAGE_MISMATCH')
        assert.equal(restored.segments.length, 0)
        assert.equal(restored.receipts[0]?.status, 'rolled_back')
        assert.ok(restored.parent.version > repairedVersion, 'ROLLBACK_VERSION_MUST_REMAIN_MONOTONIC')
        const replay = noError(await admin.client.rpc('rc19_w4_rollback_kao_schedule_repair_v1', {
          p_idempotency_key: rollbackKey, p_expected_repaired_version: repairedVersion,
          p_runtime_marker: runtime.marker, p_fault_injection: null,
        }), 'ROLLBACK_REPLAY')
        assert.equal(replay.replayed, true)
        const replayReadback = await snapshot(pg, rollbackFixture)
        assert.deepEqual(replayReadback.parent, restored.parent)
        assert.deepEqual(replayReadback.segments, restored.segments)
        return { fixture: rollbackFixture.shiftId, receipt_id: repaired.receipt_id,
          fault_injections: ['rollback_after_parent', 'rollback_after_segment_delete'],
          original_parent: original.parent, repaired_parent: repairedState.parent,
          restored_parent: restored.parent, restored_segments: restored.segments,
          receipt_status: restored.receipts[0]?.status, replay: replay.replayed,
          readback: 'independent_postgres_before_after_exact' }
      })
    }

    await capture('KAO-REPAIR-CONCURRENT-REQUESTS', async () => {
      const concurrentFixture = await createFixture(service, runtime, admin, 'concurrent')
      const responses = await Promise.all([
        admin.client.rpc('rc19_w4_repair_kao_schedule_v1', mutationPayload(concurrentFixture, runtime, randomUUID())),
        admin.client.rpc('rc19_w4_repair_kao_schedule_v1', mutationPayload(concurrentFixture, runtime, randomUUID())),
      ])
      const accepted = responses.filter(result => !result.error)
      const rejected = responses.filter(result => result.error)
      assert.equal(accepted.length, 1, 'CONCURRENT_REPAIR_MUST_HAVE_ONE_WINNER')
      assert.equal(rejected.length, 1, 'CONCURRENT_REPAIR_MUST_HAVE_ONE_REJECTION')
      assert.ok(['23505','40001'].includes(rejected[0].error.code), 'CONCURRENT_REPAIR_REJECTION_CODE')
      const state = await snapshot(pg, concurrentFixture)
      assert.equal(state.segments.length, 3)
      assert.equal(state.receipts.length, 1)
      return { fixture: concurrentFixture.shiftId,
        api_outcomes: responses.map(result => result.error ? { status: 'denied', code: result.error.code } : { status: result.data.status, receipt_id: result.data.receipt_id }),
        persisted_segment_count: state.segments.length, persisted_receipt_count: state.receipts.length,
        readback: 'independent_postgres_single_winner' }
    })

    const expectedCases = [
      'KAO-REPAIR-ATOMIC-FAULT','KAO-REPAIR-DEPENDENCY-DENIAL','KAO-UNAUTHORIZED-ACTOR-DENIAL',
      'KAO-UNMARKED-RUNTIME-DENIAL','KAO-STALE-VERSION-DENIAL','KAO-REPAIR-EXACT-PERSISTENCE',
      'KAO-REPAIR-SAME-KEY-REPLAY','KAO-REPAIR-CHANGED-PAYLOAD-REJECTION',
      'KAO-ROLLBACK-DEPENDENCY-DENIAL','KAO-ROLLBACK-FAULTS-AND-EXACT-RESTORE','KAO-REPAIR-CONCURRENT-REQUESTS',
    ]
    const actualCases = evidence.cases.map(item => item.id)
    evidence.missing_cases = expectedCases.filter(id => !actualCases.includes(id))
    evidence.status = evidence.missing_cases.length === 0 && actualCases.length === expectedCases.length &&
      new Set(actualCases).size === expectedCases.length && evidence.cases.every(item => item.status === 'PASS') ? 'PASS' : 'FAIL'
    const output = `${JSON.stringify(evidence)}\n`
    process.stdout.write(output)
    const evidencePath = process.env.RC19_W4_KAO_EVIDENCE_PATH?.trim()
    if (evidencePath) {
      mkdirSync(dirname(evidencePath), { recursive: true })
      writeFileSync(evidencePath, output, { mode: 0o600 })
    }
    assert.equal(evidence.status, 'PASS', 'KAO_REPAIR_ROLLBACK_ACCEPTANCE_FAILED')
  } finally {
    // No persistent database client: each readback is a closed, read-only psql transaction.
  }
})
