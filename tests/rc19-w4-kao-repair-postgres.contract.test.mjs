import test from 'node:test'
import assert from 'node:assert/strict'
import { validateKaoRuntime } from '../scripts/rc19-w4-kao-repair-postgres.mjs'
import { assessKaoRepair, TARGET, DEPENDENCIES } from '../scripts/rc19-w4-kao-repair-guard.mjs'

const runtimeEnv = {
  RC19_W4_RUNTIME_DATABASE_URL: 'postgresql://postgres:test@127.0.0.1:55432/postgres',
  RC19_W4_RUNTIME_DATABASE_MARKER: 'RC19_W4_APPLICATION_123456789_1',
  RC19_W4_RUNTIME_DATABASE_CONTAINER: 'supabase_db_rc19-w4-123456789-1',
}

test('KAO collector accepts only the marked loopback PostgreSQL 17 runtime contract', () => {
  assert.deepEqual(validateKaoRuntime(runtimeEnv), {
    connectionString: runtimeEnv.RC19_W4_RUNTIME_DATABASE_URL,
    marker: runtimeEnv.RC19_W4_RUNTIME_DATABASE_MARKER,
    container: runtimeEnv.RC19_W4_RUNTIME_DATABASE_CONTAINER,
  })
  for (const [key, value] of [
    ['RC19_W4_RUNTIME_DATABASE_URL', 'postgresql://postgres:test@db.example.com:55432/postgres'],
    ['RC19_W4_RUNTIME_DATABASE_URL', 'postgresql://postgres:test@127.0.0.1:5432/postgres'],
    ['RC19_W4_RUNTIME_DATABASE_MARKER', 'production'],
    ['RC19_W4_RUNTIME_DATABASE_CONTAINER', 'supabase_db_production'],
  ]) {
    assert.throws(() => validateKaoRuntime({ ...runtimeEnv, [key]: value }))
  }
})

function snapshot(target) {
  return {
    source_sha256: 'a'.repeat(64),
    actor: { id: 'synthetic-admin', active: true, permission: 'admin' },
    shift: {
      id: target.shift_id, title: TARGET.external_code, import_batch_id: target.batch_id,
      brand_id: 'brand-fixture', platform_id: 'platform-fixture', deleted_at: null, archived_at: null,
      status: 'completed', version: 7, date: '2026-01-11', start_at: '2026-01-11T03:00:00Z', end_at: '2026-01-11T11:00:00Z',
    },
    batch: { id: target.batch_id, status: 'confirmed', total_rows: 1, imported_rows: 1 },
    source_row: { batch_id: target.batch_id, row_number: target.row_number, shift_id: target.shift_id, outcome: 'imported' },
    segments: [], collision_count: 0, dependency_inventory_complete: true,
    dependencies: Object.fromEntries([...DEPENDENCIES, 'other_references'].map(key => [key, 0])),
  }
}

test('accepted guard binds synthetic fixture identities without accepting the historical Production IDs', () => {
  const target = { shift_id: 'synthetic-kao-shift', batch_id: 'synthetic-kao-batch', row_number: 9, external_code: TARGET.external_code }
  const approved = { source_sha256: 'a'.repeat(64), actor_id: 'synthetic-admin', brand_id: 'brand-fixture', platform_id: 'platform-fixture', expected_version: 7 }
  const result = assessKaoRepair(snapshot(target), approved, 'repair', target)
  assert.equal(result.status, 'SNAPSHOT_MATCH_ONLY')
  const mismatched = snapshot({ ...target, shift_id: 'another-shift' })
  assert.ok(assessKaoRepair(mismatched, approved, 'repair', target).errors.includes('SHIFT_IDENTITY_MISMATCH'))
})
