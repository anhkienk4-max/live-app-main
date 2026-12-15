// Read-only candidate-source inventory validation; never connects to a database.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const manifestBytes = readFileSync(resolve(root, 'docs/rc19/W4_INCREMENTAL_MIGRATION_INVENTORY.json'))
const manifest = JSON.parse(manifestBytes)
const delta = process.argv.includes('--with-lane-delta') ? JSON.parse(readFileSync(resolve(root,'docs/rc19/W4_LANE01_MIGRATION_DELTA.json'),'utf8')) : null
let reviewedRows=manifest.incremental_migrations
if(delta){
 assert.equal(delta.schema,'rc19-w4-lane01-migration-delta/v1')
 const baseFile=delta.base_inventory.file
 const baseBlob=execFileSync('git',['hash-object','--path',baseFile,baseFile],{cwd:root,encoding:'utf8'}).trim()
 const canonicalManifestBytes=execFileSync('git',['cat-file','blob',baseBlob],{cwd:root,encoding:null})
 assert.equal(createHash('sha256').update(canonicalManifestBytes).digest('hex'),delta.base_inventory.sha256,'DELTA_BASE_INVENTORY_HASH_MISMATCH')
 assert.equal(delta.base_inventory.canonical_migration_count,manifest.canonical_count)
 const laneRows=delta.current_lane_source.delta_migrations
 const codexRows=delta.current_lane_source.codex_followup_migrations??[]
 assert.equal(laneRows.length,delta.current_lane_source.delta_migration_count)
 assert.equal(codexRows.length,delta.current_lane_source.codex_followup_migration_count??0)
 reviewedRows=[...reviewedRows,...laneRows,...codexRows]
 assert.equal(new Set(reviewedRows.map(r=>r.version)).size,reviewedRows.length,'DELTA_DUPLICATE_VERSION')
 for(const row of [...laneRows,...codexRows])for(const dep of row.dependencies_before??[]){
  assert.ok(dep.slice(0,14)<row.version,'DELTA_DEPENDENCY_ORDER_INVALID')
  assert.ok(readdirSync(resolve(root,'supabase/migrations')).some(f=>f.startsWith(dep+'.')),'DELTA_DEPENDENCY_MISSING')
 }
}
assert.equal(manifest.schema, 'rc19-w4-incremental-migration-inventory/v1')
assert.equal(manifest.historical_upgrade_status, 'BLOCKED')
const filenames = readdirSync(resolve(root, 'supabase/migrations')).filter(name => /^\d{14}_.*\.sql$/u.test(name)).sort()
const versions = filenames.map(name => name.slice(0, 14))
assert.equal(new Set(versions).size, versions.length, 'DUPLICATE_CANONICAL_MIGRATION_VERSION')
for (const bridge of manifest.disposable_bridge_versions) assert.ok(!versions.includes(bridge), 'DISPOSABLE_BRIDGE_IN_CANONICAL_TREE')
assert.equal(filenames.length, delta ? delta.current_lane_source.canonical_migration_count : manifest.canonical_count, 'CANONICAL_MIGRATION_COUNT_CHANGED_REVIEW_REQUIRED')
assert.equal(manifest.fresh_receipt_count, manifest.canonical_count + manifest.disposable_bridge_versions.length)
const incremental = filenames.filter(name => name.slice(0, 14) > manifest.historical_cutoff)
assert.deepEqual(incremental.map(name => 'supabase/migrations/' + name), reviewedRows.map(row => row.file), 'INCREMENTAL_INVENTORY_CHANGED_REVIEW_REQUIRED')
for (const row of reviewedRows) {
  assert.equal(row.version, row.file.split('/').at(-1).slice(0,14))
  const workingTreeBlob = execFileSync('git', ['hash-object', '--path', row.file, row.file], { cwd: root, encoding: 'utf8' }).trim()
  assert.equal(workingTreeBlob, row.git_blob, 'MIGRATION_GIT_BLOB_MISMATCH:' + row.version)
  const data = execFileSync('git', ['cat-file', 'blob', row.git_blob], { cwd: root, encoding: null })
  assert.equal(data.byteLength, row.size_bytes, 'MIGRATION_SIZE_MISMATCH:' + row.version)
  assert.equal(createHash('sha256').update(data).digest('hex'), row.sha256, 'MIGRATION_SHA256_MISMATCH:' + row.version)
}
console.log(JSON.stringify({ status: 'SOURCE_INVENTORY_PASS', incremental: incremental.length, canonical: filenames.length, historical_upgrade_status: 'BLOCKED', production_authorized: false }))
