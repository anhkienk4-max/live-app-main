import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const manifest = JSON.parse(readFileSync(resolve(root, 'docs/rc19/W4_LANE01_MIGRATION_DELTA.json'), 'utf8'))

test('05.20 lane migration delta preserves prior hashes and pins candidate migrations', () => {
  assert.equal(manifest.schema, 'rc19-w4-lane01-migration-delta/v1')
  assert.equal(manifest.base_inventory.canonical_migration_count, 149)
  assert.equal(manifest.base_inventory.incremental_migration_count, 17)
  assert.equal(manifest.base_inventory.sha256, '122f0b72df7a2063b504fa372c712b0510b1aaf27154e7c5389aaa4d7adedb20')
  assert.equal(manifest.current_lane_source.canonical_migration_count, 174)
  assert.equal(manifest.current_lane_source.duplicate_versions, 0)
  assert.equal(manifest.current_lane_source.delta_migration_count, 16)
  assert.equal(manifest.current_lane_source.codex_followup_migration_count, 9)
  assert.equal(manifest.current_lane_source.codex_followup_migrations.length, 9)
  const migrations = readdirSync(resolve(root, 'supabase/migrations')).filter(name => /^\d{14}_.*\.sql$/u.test(name)).sort()
  const versions = migrations.map(name => name.slice(0, 14))
  assert.equal(new Set(versions).size, versions.length, 'DUPLICATE_MIGRATION_VERSION')
  assert.equal(migrations.length, manifest.current_lane_source.canonical_migration_count)
  assert.equal(manifest.current_lane_source.delta_migrations.length, 16)
  const reviewedMigrations = [
    ...manifest.current_lane_source.delta_migrations,
    ...manifest.current_lane_source.codex_followup_migrations,
  ]
  for (const entry of reviewedMigrations) {
    assert.equal(entry.version, entry.file.split('/').at(-1).slice(0, 14))
    const workingTreeBlob = execFileSync('git', ['hash-object', '--path', entry.file, entry.file], { cwd: root, encoding: 'utf8' }).trim()
    assert.equal(workingTreeBlob, entry.git_blob)
    const migration = execFileSync('git', ['cat-file', 'blob', entry.git_blob], { cwd: root, encoding: null })
    assert.equal(migration.byteLength, entry.size_bytes)
    assert.equal(createHash('sha256').update(migration).digest('hex'), entry.sha256)
    for (const dependency of entry.dependencies_before) {
      const version = dependency.slice(0, 14)
      assert.ok(versions.includes(version), `MIGRATION_DEPENDENCY_MISSING_${version}`)
      assert.ok(version < entry.version, `MIGRATION_DEPENDENCY_ORDER_INVALID_${version}`)
    }
    if (entry.transaction_mode === 'single_statement_atomic_ddl') {
      assert.equal(entry.version, '20261213172533')
      assert.equal(entry.file, 'supabase/migrations/20261213172533_rc19_singapore_member_read_performance.sql')
      assert.equal(entry.transactional, true)
      const sql = migration.toString('utf8').replace(/^--.*$/gmu, '').trim()
      assert.equal((sql.match(/CREATE OR REPLACE FUNCTION/gu) ?? []).length, 1)
      assert.equal((sql.match(/\$function\$/gu) ?? []).length, 2)
      const outsideFunctionBody = sql.replace(/\$function\$[\s\S]*?\$function\$/u, '$function$$function$')
      assert.equal((outsideFunctionBody.match(/;/gu) ?? []).length, 1)
      assert.match(outsideFunctionBody, /^CREATE OR REPLACE FUNCTION private\.can_read_shift\(p_shift_id text\)[\s\S]*\$function\$;\s*$/u)
    } else if (entry.version === '20261215083813') {
      assert.equal(entry.file, 'supabase/migrations/20261215083813_rc19_storage_agency_authorization_defect03.sql')
      assert.equal(entry.transactional, true)
      assert.equal(entry.historical_file_modified, false)
      const sql = migration.toString('utf8')
      assert.match(sql, /RC19_STORAGE_LIVE_DASHBOARD_BUCKET_MUST_BE_PRIVATE_VIA_STORAGE_API/u)
      assert.match(sql, /CREATE POLICY "rc19 live dashboard image scoped read"/u)
      assert.match(sql, /CREATE POLICY "rc19 report images authenticated read"/u)
      assert.match(sql, /SET search_path = ''/u)
      assert.match(sql, /REVOKE ALL ON FUNCTION private\.rc19_w4_storage_path_is_safe[\s\S]*?FROM PUBLIC, anon, authenticated, service_role;/u)
      const executableSql = sql.replace(/--.*$/gmu, '')
      assert.doesNotMatch(executableSql, /\b(?:UPDATE|DELETE)\s+(?:storage\.buckets|storage\.objects)\b/iu)
      assert.doesNotMatch(executableSql, /INSERT\s+INTO\s+storage\.objects\b/iu)
    } else if (entry.version === '20261215110948') {
      assert.equal(entry.file, 'supabase/migrations/20261215110948_rc19_w4_storage_delete_denial_mapping.sql')
      assert.equal(entry.owner, 'Codex 02')
      assert.deepEqual(entry.dependencies_before, ['20261215083813_rc19_storage_agency_authorization_defect03'])
      assert.match(migration.toString('utf8'), /REPORT_CONFIRMED/u)
      assert.match(migration.toString('utf8'), /REPORT_IMAGE_OBJECT_SHARED/u)
      assert.match(migration.toString('utf8'), /GET STACKED DIAGNOSTICS/u)
      assert.match(migration.toString('utf8'), /RAISE;/u)
    } else if (entry.version === '20261216100000') {
      assert.equal(entry.file, 'supabase/migrations/20261216100000_rc19_w4_bulk_staffing_agency_candidates.sql')
      assert.equal(entry.owner, 'Codex 02')
      assert.deepEqual(entry.dependencies_before, [
        '20261126130000_rc19_w4_canonical_agency_membership',
        '20261127090000_rc19_w4_workforce_monthly_full_scope_totals',
      ])
      assert.match(migration.toString('utf8'), /private\.rc19_has_active_agency_membership/u)
      assert.match(migration.toString('utf8'), /'shifts\.assign_staff'/u)
      assert.match(migration.toString('utf8'), /SET search_path = ''/u)
    } else if (entry.version === '20261216100001') {
      const sql = migration.toString('utf8')
      assert.equal(entry.file, 'supabase/migrations/20261216100001_rc19_brand01_catalog_reconcile.sql')
      assert.deepEqual(entry.dependencies_before, [
        '20260811110239_p1b_master_data',
        '20261103195519_rc19_c2_resource_public_and_app_edit',
      ])
      assert.match(sql, /^(?:--[^\n]*\n|\s)*DO \$brand01_reconcile\$/u)
      assert.match(sql, /END \$brand01_reconcile\$;\s*$/u)
      assert.match(sql, /BRAND01_PARTIAL_CATALOG/u)
      assert.match(sql, /BRAND01_CATALOG_MISMATCH/u)
      assert.match(sql, /9f4cdb5a76f9615031aaf8111e91c72f92c344c913776dd988ad9739a71dce50/u)
    } else if (entry.version === '20261218085630') {
      assert.equal(entry.file, 'supabase/migrations/20261218085630_rc19_agency_admin_provisioning.sql')
      assert.deepEqual(entry.dependencies_before, [
        '20261126130000_rc19_w4_canonical_agency_membership',
        '20261104085946_rc19_rbac02_account_permission_enforcement',
      ])
      const sql = migration.toString('utf8')
      assert.match(sql, /CREATE FUNCTION public\.rc19_admin_agency_provision\(p_action text, p_input jsonb\)/u)
      assert.match(sql, /REVOKE ALL ON FUNCTION public\.rc19_admin_agency_provision\(text,jsonb\) FROM PUBLIC, anon, service_role;/u)
      assert.match(sql, /public\.rbac01_effective_permission\('shifts\.assign_staff'\)/u)
      assert.doesNotMatch(sql, /^\s*(?:BEGIN|COMMIT);/gmu)
    } else if (entry.version === '20261218170000') {
      const sql = migration.toString('utf8')
      assert.match(sql, /private\.rc19_staff_matches_shift/u)
      assert.match(sql, /STAFF_SOURCE_ADMIN_REQUIRED/u)
      assert.match(sql, /shifts_authoritative_agency_source_check/u)
      assert.doesNotMatch(sql, /^\s*(?:BEGIN|COMMIT);/gmu)
    } else if (entry.version === '20261220130000') {
      const sql = migration.toString('utf8')
      assert.deepEqual(entry.dependencies_before, [
        '20261124120000_rc19_w4_import_staffing_integrity',
        '20261220120000_rc19_internal_candidate_membership_optional',
      ])
      assert.match(sql, /CREATE OR REPLACE FUNCTION public\.update_shift_with_staffing_segments/u)
      assert.match(sql, /private\.c511_replace_shift_segments/u)
      assert.match(sql, /private\.assert_shift_staffing_consistent/u)
      assert.match(sql, /SET search_path = ''/u)
      assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.update_shift_with_staffing_segments[\s\S]*TO authenticated/u)
      assert.match(sql, /CREATE TRIGGER audit_shift_staffing_segments_change/u)
    } else {
      assert.match(migration.toString('utf8'), /^(?:--[^\n]*\n|\s)*BEGIN;/u)
      assert.match(migration.toString('utf8'), /COMMIT;\s*$/u)
    }
  }
  assert.equal(manifest.database_evidence.historical_upgrade, 'BLOCKED')
  assert.equal(manifest.database_evidence.runtime_receipt, 'NOT_RUN')
})

test('historical 161-receipt plan remains pinned while later candidate migrations are separately declared', () => {
  const output = execFileSync(process.execPath, ['scripts/verify-rc19-w4-historical-upgrade-inventory.mjs'], { cwd: root, encoding: 'utf8' })
  const result = JSON.parse(output)
  assert.equal(result.expected_ledger_after_forward_if_baseline_unchanged, 161)
  assert.equal(result.candidate_only_migration_additions, 11)
  assert.equal(result.historical_upgrade, 'BLOCKED')
  assert.equal(result.production_authorized, false)
})
