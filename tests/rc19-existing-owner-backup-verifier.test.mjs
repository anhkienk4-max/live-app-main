import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, symlinkSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { ARCHIVE_PINS, verifyArchivePins, parseVerificationArgs, localPgEnv, storageExpectations,
  SAFE_TAR_EXTRACT, createCopySafeSchemaIdempotencyTransform, classifyRestore,
  reconcileMetadataParity } from '../scripts/rc19-recovery/verify-existing-owner-backup.mjs'

const scratch = (run) => { const dir = mkdtempSync(path.join(tmpdir(), 'rc19-verifier-test-')); try { return run(dir) } finally { rmSync(dir, { recursive: true, force: true }) } }

test('exact reviewed 4-archive pin set; no mutable source hashes accepted on CLI', () => {
  assert.equal(ARCHIVE_PINS.length, 4)
  assert.equal(ARCHIVE_PINS.reduce((sum, a) => sum + a.bytes, 0), 15025604)
  assert.ok(Object.isFrozen(ARCHIVE_PINS[0]))
  for (const flag of ['--db-url=x', '--selftest', '--upload-drive-folder-id=x', '--reuse-db-archives-dir=x', '--allow-non-ram-tmp']) {
    assert.throws(() => parseVerificationArgs([flag, '--receipt-out=x']))
  }
})
test('archive integrity checks actual bytes; tamper and symlinks fail before PG', () => scratch((dir) => {
  const bytes = Buffer.from('synthetic ciphertext for guard testing only')
  writeFileSync(path.join(dir, 'sample'), bytes)
  const pins = [{ name: 'sample', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }]
  assert.equal(verifyArchivePins(dir, pins).length, 1)
  writeFileSync(path.join(dir, 'sample'), Buffer.alloc(bytes.length))
  assert.throws(() => verifyArchivePins(dir, pins), /ARCHIVE_PIN_MISMATCH/)
  symlinkSync(path.join(dir, 'sample'), path.join(dir, 'link'))
  assert.throws(() => verifyArchivePins(dir, [{ ...pins[0], name: 'link' }]), /ARCHIVE_NOT_REGULAR_FILE/)
}))
test('receipt refuses overwrite and requires an existing parent directory', () => scratch((dir) => {
  const receipt = path.join(dir, 'receipt.json')
  assert.equal(parseVerificationArgs([`--archive-dir=${dir}`, `--receipt-out=${receipt}`]).receipt, receipt)
  writeFileSync(receipt, 'immutable')
  assert.throws(() => parseVerificationArgs([`--archive-dir=${dir}`, `--receipt-out=${receipt}`]), /PATH_GUARD_FAILED/)
  assert.throws(() => parseVerificationArgs([`--archive-dir=${dir}`, `--receipt-out=${dir}/absent/r.json`]))
  assert.equal(readFileSync(receipt, 'utf8'), 'immutable')
}))
test('restoration child environment cannot inherit Production connection, password, service or init commands', () => {
  const prior = process.env.PGPASSWORD
  process.env.PGPASSWORD = 'SYNTHETIC_SECRET_DO_NOT_LEAK'
  try {
    const env = localPgEnv('/dev/shm/private/socket', 5432, 'local', '/dev/shm/private')
    assert.equal(env.PGHOST, '/dev/shm/private/socket')
    assert.equal(env.PGPASSFILE, '/dev/null')
    for (const key of ['PGPASSWORD', 'PGHOSTADDR', 'PGSERVICE', 'PGSERVICEFILE', 'PGOPTIONS', 'SUPABASE_DB_URL', 'BACKUP_ENC_PASSPHRASE']) assert.equal(env[key], undefined)
  } finally { if (prior === undefined) delete process.env.PGPASSWORD; else process.env.PGPASSWORD = prior }
})
test('COPY-safe schema handling preserves UTF8 bytes, literal schema text and COPY terminator', async () => {
  const input = Buffer.from('CREATE SCHEMA auth;\nCOPY auth.users (name) FROM stdin;\nTên 😀\n\nCREATE SCHEMA public;\n\\.\nCREATE SCHEMA public;\n')
  const output = []
  for await (const chunk of Readable.from([...input].map((b) => Buffer.from([b]))).pipe(createCopySafeSchemaIdempotencyTransform())) output.push(chunk)
  assert.equal(Buffer.concat(output).toString(), input.toString().replace('CREATE SCHEMA auth;', 'CREATE SCHEMA IF NOT EXISTS auth;').replace(/CREATE SCHEMA public;\n$/, 'CREATE SCHEMA IF NOT EXISTS public;\n'))
})
test('Storage metadata rejects traversal, duplicate paths, invalid bytes', () => {
  assert.equal(storageExpectations([{ relative_path: 'bucket/a', metadata_size_bytes: 3 }])['bucket/a'], 3)
  for (const name of ['/absolute', 'a/../b', 'a\\b', 'a//b']) assert.throws(() => storageExpectations([{ relative_path: name, metadata_size_bytes: 3 }]))
  assert.throws(() => storageExpectations([{ relative_path: 'a', metadata_size_bytes: null }]))
  assert.throws(() => storageExpectations([{ relative_path: 'a', metadata_size_bytes: 1 }, { relative_path: 'a', metadata_size_bytes: 1 }]))
})
function tarInput(kind) {
  const py = `import tarfile,io,sys\nb=io.BytesIO()\nwith tarfile.open(fileobj=b,mode='w:gz') as t:\n for name,kind in ${kind}:\n  i=tarfile.TarInfo(name);i.size=3\n  if kind=='link': i.type=tarfile.SYMTYPE;i.linkname='/tmp/forbidden';i.size=0;t.addfile(i)\n  else: t.addfile(i,io.BytesIO(b'abc'))\nsys.stdout.buffer.write(b.getvalue())`
  const r = spawnSync('python3', ['-c', py]); assert.equal(r.status, 0); return r.stdout
}
test('real Python tar extraction permits only exact regular metadata members', () => scratch((dir) => {
  const result = spawnSync('python3', ['-c', SAFE_TAR_EXTRACT, dir, JSON.stringify({ 'bucket/a': 3 })], { input: tarInput("[('bucket/a','file')]") })
  assert.equal(result.status, 0)
  assert.equal(readFileSync(path.join(dir, 'bucket/a'), 'utf8'), 'abc')
}))
for (const [name, entries] of [['traversal', "[('../outside','file')]"], ['symlink', "[('bucket/a','link')]"], ['duplicate', "[('bucket/a','file'),('bucket/a','file')]"], ['extra', "[('bucket/extra','file')]"]]) {
  test(`tar ${name} fails closed without leaking member names`, () => scratch((dir) => {
    const result = spawnSync('python3', ['-c', SAFE_TAR_EXTRACT, dir, JSON.stringify({ 'bucket/a': 3 })], { input: tarInput(entries) })
    assert.equal(result.status, 1)
    assert.equal(result.stderr.toString().trim(), 'STORAGE_MEMBER_VALIDATION_FAILED')
    if (name !== 'duplicate') assert.deepEqual(readdirSync(dir), [])
  }))
}
test('scoped restore can never promote full recovery or historical upgrade; missing catalog fails', () => {
  const inventory = { identity: { receipts_count: 117, latest_receipt: '20261111200000', server_version_num: 170006 },
    rowCounts: Object.fromEntries(Array.from({ length: 115 }, (_, i) => [String(i), 0])), catalogCounts: { tables: 115 } }
  const storage = { objects: 3, bytes: 5592302, path_and_size_match: true }
  const r = classifyRestore(inventory, { ok: true }, storage)
  assert.equal(r.status, 'SCOPED_ARCHIVE_RESTORE_PASS'); assert.equal(r.full_recovery_gate_pass, false)
  assert.equal(r.full_historical_upgrade_pass, false); assert.equal(r.full_rollback_pass, false)
  assert.equal(classifyRestore(inventory, { ok: false }, storage).status, 'FAIL')
  assert.equal(classifyRestore(inventory, { ok: true }, { ...storage, objects: 2 }).status, 'FAIL')
})
test('managed omissions stay classified; missing app RLS trigger cannot pass', () => {
  const input = { expectedDefaultAclGroups: ['supabase_admin | cron | TABLES'], restoredDefaultAclGroups: [],
    expectedEventTriggers: [{ name: 'ensure_rls' }, { name: 'pgrst_ddl_watch' }], restoredEventTriggers: [{ name: 'ensure_rls', enabled: 'O' }] }
  assert.equal(reconcileMetadataParity(input).ok, true)
  assert.equal(reconcileMetadataParity({ ...input, restoredEventTriggers: [] }).ok, false)
})

test('SQL failure diagnostics preserve SQLSTATE without COPY values or raw stderr', async () => {
  const { waitForExit } = await import('../scripts/rc19-recovery/verify-existing-owner-backup.mjs')
  const { spawn } = await import('node:child_process')
  const child = spawn(process.execPath, ['-e', 'process.stderr.write("ERROR:  42703: missing field\\nCOPY auth.users PRIVATE_PERSONAL_VALUE"); process.exit(1)'])
  const chunks = []
  child.stderr.on('data', (c) => chunks.push(c))
  await assert.rejects(waitForExit(child, 'SYNTHETIC_SQL', chunks), (error) => {
    assert.equal(error.sqlstate, '42703'); assert.equal(error.code, 'SYNTHETIC_SQL_FAILED')
    assert.ok(!error.message.includes('PRIVATE_PERSONAL_VALUE')); return true
  })
})
test('launcher pins the exact standalone verifier source', () => {
  const verifier = readFileSync(new URL('../scripts/rc19-recovery/verify-existing-owner-backup.mjs', import.meta.url))
  const launcher = readFileSync(new URL('../scripts/rc19-recovery/verify-existing-owner-backup.ps1', import.meta.url), 'utf8')
  assert.ok(launcher.includes(createHash('sha256').update(verifier).digest('hex')))
})
