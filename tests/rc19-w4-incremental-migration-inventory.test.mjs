import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, unlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const guard = fileURLToPath(new URL('../scripts/rc19-w4-verify-incremental-migration-inventory.mjs', import.meta.url))
const old = '20261118150000_baseline.sql'
const next = '20261124093722_increment.sql'
const bridge = '20261103195518'
const sql = Buffer.from('SELECT 1;\n')
const makeFixture = t => {
  const root = mkdtempSync(join(tmpdir(), 'rc19-inventory-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const git = args => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim()
  }
  git(['init', '-q'])
  for (const dir of ['scripts', 'docs/rc19', 'supabase/migrations']) mkdirSync(join(root, dir), { recursive: true })
  const script = join(root, 'scripts/guard.mjs')
  copyFileSync(guard, script)
  const file = name => join(root, 'supabase/migrations', name)
  writeFileSync(file(old), sql)
  writeFileSync(file(next), sql)
  const blob = name => git(['hash-object', '-w', '--path', `supabase/migrations/${name}`, `supabase/migrations/${name}`])
  const manifest = {
    schema: 'rc19-w4-incremental-migration-inventory/v1', historical_upgrade_status: 'BLOCKED',
    historical_cutoff: old.slice(0,14), canonical_count: 2, fresh_receipt_count: 3,
    disposable_bridge_versions: [bridge], incremental_migrations: [{
      version: next.slice(0,14), file: 'supabase/migrations/' + next, size_bytes: sql.length,
      sha256: createHash('sha256').update(sql).digest('hex'),
      git_blob: blob(next),
    }],
  }
  const manifestPath = join(root, 'docs/rc19/W4_INCREMENTAL_MIGRATION_INVENTORY.json')
  const save = () => {
    writeFileSync(manifestPath, JSON.stringify(manifest))
    git(['hash-object', '-w', '--path', 'docs/rc19/W4_INCREMENTAL_MIGRATION_INVENTORY.json', 'docs/rc19/W4_INCREMENTAL_MIGRATION_INVENTORY.json'])
  }
  save()
  return { root, file, blob, manifest, save, run: (args=[]) => spawnSync(process.execPath, [script,...args], { cwd: root, encoding: 'utf8', timeout: 10000 }) }
}
const deny = (f, code) => { const r = f.run(); assert.equal(r.status, 1, r.stderr); assert.match(r.stderr, new RegExp(code)) }
test('valid inventory passes without claiming historical or production acceptance', t => {
  const r = makeFixture(t).run()
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(r.stdout), { status: 'SOURCE_INVENTORY_PASS', incremental: 1, canonical: 2, historical_upgrade_status: 'BLOCKED', production_authorized: false })
})
test('same-length SQL mutation fails', t => {
  const f = makeFixture(t)
  writeFileSync(f.file(next), 'SELECT 2;\n')
  f.manifest.incremental_migrations[0].git_blob = f.blob(next)
  f.save()
  deny(f, 'MIGRATION_SHA256_MISMATCH')
})
test('missing migration fails', t => { const f = makeFixture(t); unlinkSync(f.file(next)); deny(f, 'CANONICAL_MIGRATION_COUNT_CHANGED') })
test('duplicate version fails', t => { const f = makeFixture(t); writeFileSync(f.file('20261124093722_duplicate.sql'), sql); deny(f, 'DUPLICATE_CANONICAL_MIGRATION_VERSION') })
test('unreviewed extra migration fails', t => { const f = makeFixture(t); writeFileSync(f.file('20261125000000_extra.sql'), sql); deny(f, 'CANONICAL_MIGRATION_COUNT_CHANGED') })
test('disposable bridge contamination has its own diagnostic', t => { const f = makeFixture(t); writeFileSync(f.file(bridge + '_bridge.sql'), sql); deny(f, 'DISPOSABLE_BRIDGE_IN_CANONICAL_TREE') })
test('wrong git blob fails even with correct content hash', t => { const f = makeFixture(t); f.manifest.incremental_migrations[0].git_blob = '0'.repeat(40); f.save(); deny(f, 'MIGRATION_GIT_BLOB_MISMATCH') })
test('same-count replacement of reviewed filename fails', t => { const f = makeFixture(t); unlinkSync(f.file(next)); writeFileSync(f.file('20261124093722_renamed.sql'), sql); deny(f, 'INCREMENTAL_INVENTORY_CHANGED') })

test('reviewed forward delta extends inventory while preserving base hash and refusing extras',t=>{
 const f=makeFixture(t), file='20261129160000_reviewed.sql'
 writeFileSync(f.file(file),sql)
 const row={...f.manifest.incremental_migrations[0],version:file.slice(0,14),file:'supabase/migrations/'+file,dependencies_before:[next.slice(0,-4)]}
 const codexFile='20261129170000_codex-followup.sql'
 writeFileSync(f.file(codexFile),sql)
 const codexRow={...f.manifest.incremental_migrations[0],version:codexFile.slice(0,14),file:'supabase/migrations/'+codexFile,dependencies_before:[file.slice(0,-4)]}
 const delta={schema:'rc19-w4-lane01-migration-delta/v1',base_inventory:{file:'docs/rc19/W4_INCREMENTAL_MIGRATION_INVENTORY.json',sha256:createHash('sha256').update(JSON.stringify(f.manifest)).digest('hex'),canonical_migration_count:2},current_lane_source:{canonical_migration_count:4,delta_migration_count:1,delta_migrations:[row],codex_followup_migration_count:1,codex_followup_migrations:[codexRow]}}
 const save=()=>writeFileSync(join(f.root,'docs/rc19/W4_LANE01_MIGRATION_DELTA.json'),JSON.stringify(delta))
 save();let r=f.run(['--with-lane-delta']);assert.equal(r.status,0,r.stderr)
 delta.base_inventory.sha256='0'.repeat(64);save();r=f.run(['--with-lane-delta']);assert.equal(r.status,1);assert.match(r.stderr,/DELTA_BASE_INVENTORY_HASH_MISMATCH/)
})
