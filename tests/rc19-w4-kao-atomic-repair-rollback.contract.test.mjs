import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const migration = readFileSync(new URL('../supabase/migrations/20261129130000_rc19_w4_kao_atomic_repair_rollback.sql', import.meta.url), 'utf8')
const acceptance = readFileSync(new URL('./rc19-w4-kao-atomic-repair-rollback-pg17.integration.mjs', import.meta.url), 'utf8')

test('KAO repair mutation requires Admin authority and runtime marker at call time', () => {
  assert.match(migration, /CREATE FUNCTION public\.rc19_w4_repair_kao_schedule_v1/iu)
  assert.match(migration, /CREATE FUNCTION public\.rc19_w4_rollback_kao_schedule_repair_v1/iu)
  assert.match(migration, /private\.current_system_permission\(\) IS DISTINCT FROM 'admin'/iu)
  assert.match(migration, /public\.rbac01_effective_permission\('shifts\.edit'\)/iu)
  assert.match(migration, /private\.rc19_w4_kao_runtime_marker_valid\(p_runtime_marker\)/giu)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.rc19_w4_repair_kao_schedule_v1[^;]+TO authenticated/iu)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.rc19_w4_rollback_kao_schedule_repair_v1[^;]+TO authenticated/iu)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.rc19_w4_repair_kao_schedule_v1[^;]+FROM PUBLIC, anon, service_role/iu)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.rc19_w4_rollback_kao_schedule_repair_v1[^;]+FROM PUBLIC, anon, service_role/iu)
  assert.doesNotMatch(migration.slice(0, migration.indexOf('CREATE TABLE private.rc19_w4_kao_repair_receipts')), /rc19_w4_application_runtime_probe/iu,
    'runtime marker is installed after migrations by the existing hosted caller')
})

test('KAO repair and rollback are idempotent, dependency guarded, and transactional', () => {
  assert.match(migration, /pg_advisory_xact_lock\(pg_catalog\.hashtextextended\(p_shift_id, 914207\)\)/iu)
  assert.match(migration, /CREATE UNIQUE INDEX rc19_w4_kao_one_active_repair_per_shift/iu)
  assert.match(migration, /KAO_REPAIR_IDEMPOTENCY_MISMATCH/iu)
  assert.match(migration, /KAO_REPAIR_DEPENDENCIES_PRESENT/iu)
  assert.match(migration, /KAO_ROLLBACK_DEPENDENCIES_PRESENT/iu)
  assert.match(migration, /DELETE FROM public\.shift_staffing_segments\s+WHERE shift_id = v_receipt\.shift_id AND id = ANY\(v_receipt\.created_segment_ids\)/iu)
  assert.match(migration, /KAO_ROLLBACK_PARENT_CHANGED/iu)
  assert.match(migration, /KAO_ROLLBACK_SEGMENTS_CHANGED/iu)
  assert.match(migration, /KAO_FAULT_INJECTED_REPAIR_AFTER_PARENT/iu)
  assert.match(migration, /KAO_FAULT_INJECTED_ROLLBACK_AFTER_PARENT/iu)
  assert.match(migration, /KAO_FAULT_INJECTED_ROLLBACK_AFTER_SEGMENT_DELETE/iu)
  assert.match(migration, /status = 'rolled_back'/iu)
})

test('PG17 acceptance uses authenticated RPC mutations and independent PostgreSQL readback', () => {
  assert.match(acceptance, /auth\.signInWithPassword/iu)
  assert.match(acceptance, /rc19_w4_repair_kao_schedule_v1/iu)
  assert.match(acceptance, /rc19_w4_rollback_kao_schedule_repair_v1/iu)
  assert.match(acceptance, /createReadOnlyPostgres\(runtime\)/iu)
  assert.match(acceptance, /execFileSync\('docker'/iu)
  assert.match(acceptance, /BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY/iu)
  assert.match(acceptance, /exactSourceHash\(sourcePath\)/iu)
  assert.match(acceptance, /bytes\.equals\(committed\)/iu)
  assert.doesNotMatch(acceptance, /from 'pg'/iu)
  assert.match(acceptance, /KAO_REPAIR_MIGRATION_LEDGER_RECEIPT_REQUIRED/iu)
  assert.match(acceptance, /repair_after_parent/iu)
  assert.match(acceptance, /rollback_after_parent/iu)
  assert.match(acceptance, /rollback_after_segment_delete/iu)
  assert.match(acceptance, /Promise\.all\(\[/iu)
  assert.match(acceptance, /KAO-REPAIR-DEPENDENCY-DENIAL/iu)
  assert.match(acceptance, /KAO-ROLLBACK-DEPENDENCY-DENIAL/iu)
  assert.match(acceptance, /KAO-REPAIR-SAME-KEY-REPLAY/iu)
  assert.match(acceptance, /KAO-REPAIR-CHANGED-PAYLOAD-REJECTION/iu)
})
