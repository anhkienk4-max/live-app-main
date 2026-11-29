// Read-only candidate-source inventory validation; never connects to a database.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const manifest = JSON.parse(readFileSync(resolve(root, 'docs/rc19/W4_INCREMENTAL_MIGRATION_INVENTORY.json'), 'utf8'))
assert.equal(manifest.schema, 'rc19-w4-incremental-migration-inventory/v1')
assert.equal(manifest.historical_upgrade_status, 'BLOCKED')
const filenames = readdirSync(resolve(root, 'supabase/migrations')).filter(name => /^\d{14}_.*\.sql$/u.test(name)).sort()
const versions = filenames.map(name => name.slice(0, 14))
assert.equal(new Set(versions).size, versions.length, 'DUPLICATE_CANONICAL_MIGRATION_VERSION')
for (const bridge of manifest.disposable_bridge_versions) assert.ok(!versions.includes(bridge), 'DISPOSABLE_BRIDGE_IN_CANONICAL_TREE')
assert.equal(filenames.length, manifest.canonical_count, 'CANONICAL_MIGRATION_COUNT_CHANGED_REVIEW_REQUIRED')
assert.equal(manifest.fresh_receipt_count, manifest.canonical_count + manifest.disposable_bridge_versions.length)
const incremental = filenames.filter(name => name.slice(0, 14) > manifest.historical_cutoff)
assert.deepEqual(incremental.map(name => 'supabase/migrations/' + name), manifest.incremental_migrations.map(row => row.file), 'INCREMENTAL_INVENTORY_CHANGED_REVIEW_REQUIRED')
for (const row of manifest.incremental_migrations) {
  assert.equal(row.version, row.file.split('/').at(-1).slice(0,14))
  const data = readFileSync(resolve(root, row.file))
  assert.equal(data.byteLength, row.size_bytes, 'MIGRATION_SIZE_MISMATCH:' + row.version)
  assert.equal(createHash('sha256').update(data).digest('hex'), row.sha256, 'MIGRATION_SHA256_MISMATCH:' + row.version)
  assert.equal(createHash('sha1').update('blob ' + data.byteLength + String.fromCharCode(0)).update(data).digest('hex'), row.git_blob, 'MIGRATION_GIT_BLOB_MISMATCH:' + row.version)
}
console.log(JSON.stringify({ status: 'SOURCE_INVENTORY_PASS', incremental: incremental.length, canonical: filenames.length, historical_upgrade_status: 'BLOCKED', production_authorized: false }))
