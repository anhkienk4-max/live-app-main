import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const root = resolve(new URL('..', import.meta.url).pathname)
const manifest = JSON.parse(readFileSync(resolve(root, 'docs/rc19/W4_LANE01_MIGRATION_DELTA.json'), 'utf8'))

test('05.20 lane migration delta preserves prior hashes and pins the new forward migration', () => {
  assert.equal(manifest.schema, 'rc19-w4-lane01-migration-delta/v1')
  assert.equal(manifest.base_inventory.canonical_migration_count, 149)
  assert.equal(manifest.base_inventory.incremental_migration_count, 17)
  assert.equal(manifest.base_inventory.sha256, '122f0b72df7a2063b504fa372c712b0510b1aaf27154e7c5389aaa4d7adedb20')
  assert.equal(manifest.current_lane_source.canonical_migration_count, 163)
  assert.equal(manifest.current_lane_source.duplicate_versions, 0)
  assert.equal(manifest.current_lane_source.delta_migration_count, 14)
  const migrations = readdirSync(resolve(root, 'supabase/migrations')).filter(name => /^\d{14}_.*\.sql$/u.test(name)).sort()
  const versions = migrations.map(name => name.slice(0, 14))
  assert.equal(new Set(versions).size, versions.length, 'DUPLICATE_MIGRATION_VERSION')
  assert.equal(migrations.length, manifest.current_lane_source.canonical_migration_count)
  assert.equal(manifest.current_lane_source.delta_migrations.length, 14)
  for (const entry of manifest.current_lane_source.delta_migrations) {
    assert.equal(entry.version, entry.file.split('/').at(-1).slice(0, 14))
    const migration = readFileSync(resolve(root, entry.file))
    assert.equal(migration.byteLength, entry.size_bytes)
    assert.equal(createHash('sha256').update(migration).digest('hex'), entry.sha256)
    assert.equal(execFileSync('git', ['hash-object', entry.file], { cwd: root, encoding: 'utf8' }).trim(), entry.git_blob)
    for (const dependency of entry.dependencies_before) {
      const version = dependency.slice(0, 14)
      assert.ok(versions.includes(version), `MIGRATION_DEPENDENCY_MISSING_${version}`)
      assert.ok(version < entry.version, `MIGRATION_DEPENDENCY_ORDER_INVALID_${version}`)
    }
    assert.match(migration.toString('utf8'), /^(?:--[^\n]*\n|\s)*BEGIN;/u)
    assert.match(migration.toString('utf8'), /COMMIT;\s*$/u)
  }
  assert.equal(manifest.database_evidence.historical_upgrade, 'BLOCKED')
  assert.equal(manifest.database_evidence.runtime_receipt, 'NOT_RUN')
})
