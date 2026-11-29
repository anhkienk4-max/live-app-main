import assert from 'node:assert/strict'
import { Client } from 'pg'

const DEPENDENCY_TABLES = Object.freeze({
  registrations: ['public.shift_registrations'],
  attendance_events: ['public.self_attendance_events'],
  photo_evidence: ['public.self_attendance_photo_evidence', 'public.self_attendance_photo_review_events', 'public.self_attendance_photo_evidence_revisions'],
  actual_segments: ['public.workforce_actual_segments'],
  payroll_lines: ['public.workforce_payroll_lines'],
  reports: ['public.reports', 'public.report_revisions'],
  report_revisions: ['public.report_revisions'],
  swap_requests: ['public.swap_requests'],
  replacement_receipts: ['public.rc19_shift_assignment_replacements'],
  incidents: ['private.rc19_staff_incidents', 'private.rc19_incident_replacement_requests'],
  operational_notes: ['public.shift_operational_notes', 'public.shift_operational_note_revisions'],
})

const required = (env, name) => {
  const value = env[name]?.trim()
  assert.ok(value, `KAO_REQUIRED_ENV_${name}`)
  return value
}

export function validateKaoRuntime(env = process.env) {
  const connectionString = required(env, 'RC19_W4_RUNTIME_DATABASE_URL')
  const url = new URL(connectionString)
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(url.hostname), 'KAO_DATABASE_NOT_LOOPBACK')
  assert.equal(url.port, '55432', 'KAO_DATABASE_PORT_MISMATCH')
  assert.equal(url.pathname, '/postgres', 'KAO_DATABASE_NAME_MISMATCH')
  assert.equal(url.username, 'postgres', 'KAO_DATABASE_ROLE_MISMATCH')
  assert.ok(url.password, 'KAO_DATABASE_PASSWORD_REQUIRED')
  const marker = required(env, 'RC19_W4_RUNTIME_DATABASE_MARKER')
  assert.match(marker, /^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u, 'KAO_RUNTIME_MARKER_INVALID')
  const container = required(env, 'RC19_W4_RUNTIME_DATABASE_CONTAINER')
  assert.match(container, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u, 'KAO_DATABASE_CONTAINER_NOT_MARKED')
  return { connectionString, marker, container }
}

async function relationColumns(client, qualifiedName) {
  const [schema, table] = qualifiedName.split('.')
  const result = await client.query(`
    select column_name
    from information_schema.columns
    where table_schema = $1 and table_name = $2
  `, [schema, table])
  return new Set(result.rows.map(row => row.column_name))
}

async function countShiftReferences(client, targetId) {
  const refs = await client.query(`
    select n.nspname as schema_name, c.relname as table_name, a.attname as column_name
    from pg_catalog.pg_attribute a
    join pg_catalog.pg_class c on c.oid = a.attrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where a.attnum > 0 and not a.attisdropped and a.attname = 'shift_id'
      and c.relkind in ('r','p') and n.nspname in ('public','private')
    order by n.nspname, c.relname
  `)
  const grouped = Object.fromEntries(Object.keys(DEPENDENCY_TABLES).map(key => [key, 0]))
  let other = 0
  const observed = []
  const known = new Map(Object.entries(DEPENDENCY_TABLES).flatMap(([category, tables]) => tables.map(name => [name, category])))
  const requiredRelations = Object.values(DEPENDENCY_TABLES).flat()
  const relationState = await client.query(`
    select name, to_regclass(name) is not null as present
    from unnest($1::text[]) as names(name)
  `, [requiredRelations])
  assert.ok(relationState.rows.every(row => row.present), 'KAO_DEPENDENCY_SCHEMA_INCOMPLETE')
  for (const ref of refs.rows) {
    const table = `${ref.schema_name}.${ref.table_name}`
    const [schemaName, tableName] = table.split('.')
    const count = await client.query(`select count(*)::integer as count from "${schemaName}"."${tableName}" where "${ref.column_name}" = $1`, [targetId])
    const value = Number(count.rows[0]?.count)
    observed.push({ table, count: value })
    const category = known.get(table)
    if (category) grouped[category] += value
    else other += value
  }
  grouped.other_references = other
  // This catalog scan finds direct shift_id references. It does not yet walk all
  // indirect foreign-key descendants (for example report_revision -> report),
  // so it must never authorize an update or rollback.
  return {
    complete: false,
    blocker: 'INDIRECT_DEPENDENCY_GRAPH_NOT_VERIFIED',
    scope: 'direct_shift_id_columns_only',
    grouped,
    observed,
  }
}

export async function collectKaoRepairSnapshot({ client, marker, actorId, target, sourceSha256 }) {
  assert.ok(client, 'KAO_POSTGRES_CLIENT_REQUIRED')
  assert.match(marker, /^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u, 'KAO_RUNTIME_MARKER_INVALID')
  assert.ok(actorId && target?.shift_id && target?.batch_id && Number.isSafeInteger(target?.row_number), 'KAO_FIXTURE_IDENTITY_REQUIRED')
  assert.match(sourceSha256, /^[a-f0-9]{64}$/u, 'KAO_SOURCE_SHA256_REQUIRED')
  await client.query('begin read only')
  try {
    const identity = await client.query(`
      select current_database() as database,
             current_setting('server_version_num')::integer as server_version_num
    `)
    assert.equal(identity.rows[0]?.database, 'postgres', 'KAO_DATABASE_IDENTITY_MISMATCH')
    assert.equal(Math.trunc(Number(identity.rows[0]?.server_version_num) / 10000), 17, 'KAO_POSTGRES_17_REQUIRED')
    const markerRow = await client.query(`
      select marker from public.rc19_w4_application_runtime_probe where marker = $1
    `, [marker])
    assert.equal(markerRow.rowCount, 1, 'KAO_DATABASE_MARKER_MISMATCH')

    const actorResult = await client.query(`
      select id, auth_user_id, status, account_status, system_permission, archived_at, deleted_at
      from public.business_users where id = $1
    `, [actorId])
    assert.equal(actorResult.rowCount, 1, 'KAO_ADMIN_ACTOR_NOT_FOUND')
    const actorRow = actorResult.rows[0]
    const permission = await client.query('select public.rbac01_effective_permission($1) as permission', [actorId])
    const actor = {
      id: actorRow.id,
      auth_user_id: actorRow.auth_user_id,
      active: actorRow.status === 'active' && actorRow.account_status === 'active' && !actorRow.archived_at && !actorRow.deleted_at,
      permission: permission.rows[0]?.permission ?? actorRow.system_permission,
    }

    const shiftColumns = await relationColumns(client, 'public.shifts')
    for (const column of ['id','date','start_at','end_at','title','import_batch_id','brand_id','platform_id','status','version','deleted_at','archived_at','required_host_count','required_support_count','required_technical_count']) {
      assert.ok(shiftColumns.has(column), `KAO_SHIFT_SCHEMA_INCOMPLETE_${column}`)
    }
    const shiftResult = await client.query(`
      select id, date::text, start_at, end_at, title, import_batch_id, brand_id, platform_id,
             status, version, deleted_at, archived_at, required_host_count,
             required_support_count, required_technical_count
      from public.shifts where id = $1
    `, [target.shift_id])
    assert.equal(shiftResult.rowCount, 1, 'KAO_SHIFT_NOT_FOUND')
    const batchResult = await client.query(`
      select id, status, total_rows, imported_rows
      from public.schedule_import_batches where id = $1
    `, [target.batch_id])
    assert.equal(batchResult.rowCount, 1, 'KAO_IMPORT_BATCH_NOT_FOUND')
    const receiptResult = await client.query(`
      select batch_id, row_number, shift_id, outcome, source_row
      from public.schedule_import_batch_rows where batch_id = $1 and row_number = $2
    `, [target.batch_id, target.row_number])
    assert.equal(receiptResult.rowCount, 1, 'KAO_IMPORT_RECEIPT_NOT_FOUND')
    const segmentResult = await client.query(`
      select id, shift_id, segment_index, start_at, end_at, required_host_count,
             required_support_count, required_technical_count, planned_host_names,
             planned_support_names, planned_technical_names, created_by, created_at,
             updated_at
      from public.shift_staffing_segments where shift_id = $1 order by segment_index, id
    `, [target.shift_id])
    const dep = await countShiftReferences(client, target.shift_id)
    const collisionResult = await client.query(`
      select count(*)::integer as count from public.shifts
      where brand_id = $1 and platform_id = $2 and date = date '2026-11-01'
        and start_time = time '10:00' and end_time = time '18:00'
        and deleted_at is null and archived_at is null and id <> $3
    `, [shiftResult.rows[0].brand_id, shiftResult.rows[0].platform_id, target.shift_id])
    const sourceRow = receiptResult.rows[0].source_row
    const serializedSource = typeof sourceRow === 'string' ? sourceRow : JSON.stringify(sourceRow)
    const { createHash } = await import('node:crypto')
    const observedSourceSha = createHash('sha256').update(serializedSource).digest('hex')
    return {
      database: identity.rows[0].database,
      postgres_major: 17,
      marker,
      source_sha256: observedSourceSha,
      approved_source_sha256: sourceSha256,
      actor,
      shift: shiftResult.rows[0],
      batch: batchResult.rows[0],
      source_row: receiptResult.rows[0],
      segments: segmentResult.rows,
      collision_count: Number(collisionResult.rows[0].count),
      dependency_inventory_complete: dep.complete,
      dependency_inventory_blocker: dep.blocker,
      dependency_inventory_scope: dep.scope,
      dependency_observed_tables: dep.observed,
      dependencies: dep.grouped,
    }
  } finally {
    await client.query('rollback')
  }
}

export async function connectKaoReadOnlyRuntime(env = process.env) {
  const config = validateKaoRuntime(env)
  const client = new Client({ connectionString: config.connectionString, connectionTimeoutMillis: 4000, application_name: 'rc19-w4-kao-readonly-snapshot' })
  await client.connect()
  return { client, ...config }
}
