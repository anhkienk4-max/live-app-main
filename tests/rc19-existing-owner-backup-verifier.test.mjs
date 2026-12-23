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
  const verifierText = verifier.toString('utf8').replace(/\r\n/gu, '\n')
  const windowsWorkingCopy = Buffer.from(verifierText.replace(/\n/gu, '\r\n'), 'utf8')
  const windowsHash = createHash('sha256').update(windowsWorkingCopy).digest('hex')
  assert.ok(launcher.includes(windowsHash))
})


test('forward rehearsal adapter requires all explicit paths and never accepts a remote target', async () => {
  const { parseForwardArgs, forwardCliArgs } = await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  scratch(dir => {
  const argv=['--repo-dir='+dir,'--archive-dir='+dir,'--receipt-out='+path.join(dir,'new.json'),'--cli='+path.join(dir,'cli')]
  assert.equal(parseForwardArgs([...argv,'--check-only']).checkOnly,true)
  assert.throws(()=>parseForwardArgs([...argv,'--db-url=remote']),/FORWARD_EXPLICIT_ARGUMENTS_REQUIRED/)
  const pg={port:28451,psql:'/usr/lib/postgresql/17/bin/psql',env:{PGDATABASE:'rc19_w4_archive_forward'}}
  const dry=forwardCliArgs(dir,'/pinned/cli',pg,false)
  assert.ok(dry.includes('--target=local-disposable'));assert.ok(!dry.includes('--execute'))
  assert.ok(forwardCliArgs(dir,'/pinned/cli',pg,true).includes('--confirm-target=LOCAL_DISPOSABLE'))
  assert.throws(()=>forwardCliArgs(dir,'/pinned/cli',{...pg,env:{PGDATABASE:'postgres'}},true),/FORWARD_PRIVATE_TARGET_REQUIRED/)
  })
})
test('forward adapter suppresses raw SQL output and does not promote partial receipt counts', async () => {
  const { summarizeForwardProcess }=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  assert.throws(()=>summarizeForwardProcess({stdout:'',stderr:'SQLSTATE 42703 PRIVATE_ROW'},1),err=>err.sqlstate==='42703'&&!err.message.includes('PRIVATE_ROW'))
  const result={ok:true,target_mode:'local-disposable',cli_version:'3.2.0',mode:'execute',baseline_receipts_count:117,candidate_migrations_count:42,
    post_receipts_count:159,historical_receipts_modified:0,historical_exact_baseline:{full_row_and_array_bounds_match:true,auth_metadata_match:true,auth_metadata_layout:'VERIFIED_DUMP_RESTORE_COMPACT_LAYOUT',auth_physical_hash_match:false},
    production_authorized:false,full_05_20:false,applied_canonical_receipts:Array(42).fill({}),rls_verified_on_new_table:true,cli_stdout:'PRIVATE_ROW'}
  assert.equal(summarizeForwardProcess({stdout:JSON.stringify(result),stderr:''},0).post_receipts,159)
  assert.throws(()=>summarizeForwardProcess({stdout:JSON.stringify({...result,post_receipts_count:158}),stderr:''},0),/FORWARD_RESULT_CONTRACT_FAILED/)
})


test('forward execution requires a loopback-only network namespace', async () => {
  const { assertPrivateNetwork }=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  const lo='1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN'
  assert.doesNotThrow(()=>assertPrivateNetwork(lo))
  assert.throws(()=>assertPrivateNetwork(lo+'\n2: eth0: <UP> mtu 1500'),/ISOLATED_LOOPBACK_NETWORK_REQUIRED/)
  assert.throws(()=>assertPrivateNetwork('1: lo: <LOOPBACK> mtu 65536'),/ISOLATED_LOOPBACK_NETWORK_REQUIRED/)
})


test('exact baseline readback identifies every mismatched field without exposing raw data', async () => {
  const { describeExactBaseline, summarizeForwardProcess }=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  const expected={receipts:117, latest:'20261111200000',auth_columns_sha256:'a'.repeat(64)}
  assert.equal(describeExactBaseline(expected,expected).all_match,true)
  const observed={...expected,auth_columns_sha256:'b'.repeat(64)}
  assert.deepEqual(describeExactBaseline(expected,observed).mismatched_fields,['auth_columns_sha256'])
  const bad=describeExactBaseline(expected,{...observed,latest:'PRIVATE_DATA',receipts:'SECRET'})
  assert.equal(bad.all_match,false)
  assert.ok(!JSON.stringify(bad).includes('PRIVATE_DATA'))
  assert.ok(!JSON.stringify(bad).includes('SECRET'))
  assert.throws(()=>summarizeForwardProcess({stdout:'',stderr:JSON.stringify({error:'HISTORICAL_EXACT_BASELINE_FAILED',message:'HISTORICAL_EXACT_BASELINE_MISMATCH:auth_columns_sha256'})},1),e=>e.baselineField==='auth_columns_sha256')
})


test('forward diagnostic and CLI agree on the verified compact Auth layout only', async () => {
  const {describeExactBaseline}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  const {HISTORICAL_BASELINE_EXACT,HISTORICAL_AUTH_COMPACT_SHA256,classifyHistoricalAuthLayout,assertHistoricalExactBaseline}=await import('../scripts/rc19-w4-historical-forward-plan.mjs')
  const actual={...HISTORICAL_BASELINE_EXACT,auth_columns_sha256:HISTORICAL_AUTH_COMPACT_SHA256}
  const detail=describeExactBaseline(HISTORICAL_BASELINE_EXACT,actual,classifyHistoricalAuthLayout)
  assert.equal(detail.all_match,true)
  assert.equal(detail.readback.find(r=>r.field==='auth_columns_sha256').physical_hash_match,false)
  assert.equal(assertHistoricalExactBaseline(actual).auth_metadata_layout,'VERIFIED_DUMP_RESTORE_COMPACT_LAYOUT')
  assert.equal(describeExactBaseline(HISTORICAL_BASELINE_EXACT,{...actual,auth_columns_sha256:'f'.repeat(64)},classifyHistoricalAuthLayout).all_match,false)
  assert.equal(describeExactBaseline(HISTORICAL_BASELINE_EXACT,{...actual,receipts:116},classifyHistoricalAuthLayout).all_match,false)
})

test('historical rehearsal requires real paused pg_cron and extension-owned scheduler objects', async () => {
  const {localCronConfig,assertPausedCron,assertCronExtension,CRON_EXTENSION_SQL,CRON_JOB_SQL}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  assert.match(localCronConfig(),/shared_preload_libraries = 'pg_cron'/)
  assert.match(localCronConfig(),/cron\.launch_active_jobs = off/)
  const settings={preloaded:true,database:'rc19_w4_archive_forward',launch_active_jobs:'off'}
  assert.doesNotThrow(()=>assertPausedCron(settings))
  for (const bad of [{...settings,preloaded:false},{...settings,database:'postgres'},{...settings,launch_active_jobs:'on'},{...settings,launch_active_jobs:null}])
    assert.throws(()=>assertPausedCron(bad),/LOCAL_CRON_NOT_VERIFIED_PAUSED/)
  const extension={extension_version:'1.6.4',job_extension_owned:true,schedule_extension_owned:true}
  assert.doesNotThrow(()=>assertCronExtension(extension))
  for(const bad of [{...extension,job_extension_owned:false},{...extension,schedule_extension_owned:false},{...extension,extension_version:null}])
    assert.throws(()=>assertCronExtension(bad),/LOCAL_CRON_EXTENSION_OWNERSHIP_REQUIRED/)
  assert.match(CRON_EXTENSION_SQL,/pg_depend/)
  assert.match(CRON_JOB_SQL,/rc19-expire-unapproved-swaps/)
})
test('55000 nested CLI diagnostics are allowlisted and last applying is not the failing version', async () => {
  const {summarizeForwardProcess,describeForwardLedger}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  const stderr=JSON.stringify({ok:false,stderr:'Applying migration 20261201120000_a.sql...\nERROR: SWAP_EXPIRY_SCHEDULER_BASELINE_REQUIRED (SQLSTATE 55000)\nPRIVATE_ROW'})
  assert.throws(()=>summarizeForwardProcess({stdout:'',stderr},1),e=>e.sqlstate==='55000'&&e.guardCode==='SWAP_EXPIRY_SCHEDULER_BASELINE_REQUIRED'&&e.lastReportedApplyingVersion==='20261201120000'&&e.migrationVersion===undefined&&!JSON.stringify(e).includes('PRIVATE_ROW'))
  assert.throws(()=>summarizeForwardProcess({stdout:'',stderr:JSON.stringify({stderr:"ERROR: PRIVATE_PERSON (SQLSTATE 55000)\nSELECT 'SWAP_EXPIRY_SCHEDULER_BASELINE_REQUIRED';"})},1),e=>e.sqlstate==='55000'&&e.guardCode===undefined&&!JSON.stringify(e).includes('PRIVATE_PERSON'))
  const plan={production_observation:{versions:['20261111200000']},forward:[{version:'20261201120000'},{version:'20261202073805'}]}
  assert.deepEqual(describeForwardLedger(plan,['20261111200000','20261201120000']),{ordered_prefix_verified:true,observed_receipts:2,last_recorded_version:'20261201120000',first_missing_version:'20261202073805'})
  assert.deepEqual(describeForwardLedger(plan,['20261111200000','20261202073805']),{ordered_prefix_verified:false})
  assert.equal(describeForwardLedger(plan,['20261111200000','20261201120000','20261202073805']).first_missing_version,null)
})

test('Auth-only mode requires explicit pinned asset and loopback-only runtime settings', async()=>{
  const {parseForwardArgs,authLocalEnv,authCoreSnapshotSql,AUTH_ASSET_SHA256}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  scratch(dir=>{
    const argv=['--repo-dir='+dir,'--archive-dir='+dir,'--receipt-out='+path.join(dir,'auth.json'),'--cli='+path.join(dir,'cli')]
    assert.equal(parseForwardArgs([...argv,'--auth-asset='+path.join(dir,'official.tar.xz'),'--check-only']).authAsset,path.join(dir,'official.tar.xz'))
    assert.throws(()=>parseForwardArgs([...argv,'--auth-asset=']),/AUTH_ASSET_EXPLICIT_PATH_REQUIRED/)
    assert.throws(()=>parseForwardArgs([...argv,'--auth-asset=a','--auth-asset=b']),/AUTH_ASSET_EXPLICIT_PATH_REQUIRED/)
  })
  const env=authLocalEnv('/dev/shm/rc19-test',28451,51001,'a'.repeat(64),'b'.repeat(64))
  assert.equal(env.GOTRUE_API_HOST,'127.0.0.1')
  assert.equal(env.GOTRUE_DB_CLEANUP_ENABLED,'false')
  assert.equal(env.GOTRUE_DISABLE_SIGNUP,'true')
  assert.match(env.DATABASE_URL,/supabase_auth_admin:.*@127\.0\.0\.1:28451\/rc19_w4_archive_forward\?/)
  assert.equal(env.HTTP_PROXY,undefined)
  assert.throws(()=>authLocalEnv('/tmp',5432,51001,'a'.repeat(64),'b'.repeat(64)),/AUTH_LOCAL_ENV_INVALID/)
  assert.match(AUTH_ASSET_SHA256,/^[a-f0-9]{64}$/)
  assert.throws(()=>authCoreSnapshotSql("x' OR true"),/AUTH_SYNTHETIC_ID_INVALID/)
  assert.match(authCoreSnapshotSql('00000000-0000-0000-0000-000000000001'),/auth\.refresh_tokens/)
})

test('combined recovery is explicit, requires the pinned Auth asset and rejects duplicate flags',async()=>{
  const {parseForwardArgs}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  scratch(dir=>{
    const argv=['--repo-dir='+dir,'--archive-dir='+dir,'--receipt-out='+path.join(dir,'combined.json'),'--cli='+path.join(dir,'cli')]
    const asset='--auth-asset='+path.join(dir,'official.tar.xz')
    assert.equal(parseForwardArgs([...argv,asset,'--combined-recovery','--check-only']).combined,true)
    assert.equal(parseForwardArgs([...argv,asset]).combined,false)
    assert.throws(()=>parseForwardArgs([...argv,'--combined-recovery']),/COMBINED_AUTH_ASSET_REQUIRED/)
    assert.throws(()=>parseForwardArgs([...argv,asset,'--combined-recovery','--combined-recovery']),/FORWARD_EXPLICIT_ARGUMENTS_REQUIRED/)
  })
})
test('historical business snapshots detect changed data and scope without exposing row digests',async()=>{
  const {recoveryProjectionSql,compareRecoverySnapshots}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  const table='public.workforce_payroll_lines'
  const sql=recoveryProjectionSql(table,['id','amount'])
  assert.match(sql,/SELECT "id","amount" FROM "public"\."workforce_payroll_lines"/)
  assert.match(sql,/ORDER BY to_jsonb\(t\)::text COLLATE "C"/)
  assert.throws(()=>recoveryProjectionSql('auth.users',['id']),/RECOVERY_TABLE_NOT_ALLOWLISTED/)
  assert.throws(()=>recoveryProjectionSql(table,['id','x; DROP TABLE']),/RECOVERY_IDENTIFIER_INVALID/)
  const before={[table]:{columns:['id','amount'],rows:2,digest:'a'.repeat(64)}}
  const same=compareRecoverySnapshots(before,before)
  assert.equal(same.all_match,true);assert.equal(same.nonempty_tables,1)
  assert.ok(!JSON.stringify(same).includes('a'.repeat(64)))
  for(const bad of [{...before[table],digest:'b'.repeat(64)},{...before[table],rows:1},{...before[table],columns:['id']}])
    assert.equal(compareRecoverySnapshots(before,{[table]:bad}).all_match,false)
  assert.throws(()=>compareRecoverySnapshots(before,{}),/RECOVERY_SNAPSHOT_SCOPE_MISMATCH/)
  const empty={[table]:{...before[table],rows:0}}
  assert.deepEqual(compareRecoverySnapshots(empty,empty).empty_tables,[table])
})
test('post-forward Auth cannot pass on the 117 ledger or changed Auth metadata or new receipt digest',async()=>{
  const {assertPostForwardAuthState}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  const a={receipts:117,latest:'20261111200000',full_row_json_sha256:'a'.repeat(64),full_row_dims_sha256:'b'.repeat(64),auth_versions_count:85,auth_versions_sha256:'c'.repeat(64),auth_column_count:275,auth_columns_sha256:'d'.repeat(64)}
  const b={...a,receipts:159,latest:'20261202073805',full_row_json_sha256:'e'.repeat(64),full_row_dims_sha256:'f'.repeat(64)}
  assert.doesNotThrow(()=>assertPostForwardAuthState(a,b,b))
  assert.throws(()=>assertPostForwardAuthState(a,a,a),/COMBINED_AUTH_LEDGER_CATALOG_MISMATCH/)
  assert.throws(()=>assertPostForwardAuthState(a,{...b,auth_versions_count:86}),/COMBINED_AUTH_LEDGER_CATALOG_MISMATCH/)
  assert.throws(()=>assertPostForwardAuthState(a,b,{...b,full_row_dims_sha256:'0'.repeat(64)}),/COMBINED_AUTH_LEDGER_CATALOG_MISMATCH/)
})


test('D08 historical proposal mode is explicit and isolated from prior combined/Auth modes',async()=>{
  const {parseForwardArgs,assertD08HistoricalTarget,d08ProposalTransactionBody,D08_PROPOSAL_SHA256}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  scratch(dir=>{
    const args=['--repo-dir='+dir,'--archive-dir='+dir,'--receipt-out='+path.join(dir,'d08.json'),'--cli='+path.join(dir,'cli')]
    assert.equal(parseForwardArgs([...args,'--d08-proposal-rehearsal','--check-only']).d08,true)
    assert.throws(()=>parseForwardArgs([...args,'--d08-proposal-rehearsal','--d08-proposal-rehearsal']),/FORWARD_EXPLICIT_ARGUMENTS_REQUIRED/)
    assert.throws(()=>parseForwardArgs([...args,'--d08-proposal-rehearsal','--auth-asset=x']),/D08_STANDALONE_REHEARSAL_REQUIRED/)
  })
  const target={database:'rc19_w4_archive_forward',marker:'RC19_W4_DISPOSABLE_PG17_REHEARSAL_ONLY',server_version_num:170006,receipts:159,latest:'20261202073805',cron_paused:true}
  assert.doesNotThrow(()=>assertD08HistoricalTarget(target))
  for(const patch of [{database:'postgres'},{marker:null},{server_version_num:160006},{receipts:117},{latest:'20261202073804'},{cron_paused:false}])
    assert.throws(()=>assertD08HistoricalTarget({...target,...patch}),/D08_HISTORICAL_TARGET_MISMATCH/)
  const sql=readFileSync(new URL('../supabase/proposals/rc19-w4-d08-lateness/verified-arrival.sql',import.meta.url),'utf8')
  const canonicalSql = sql.replace(/\r\n/gu, '\n')
  assert.equal(createHash('sha256').update(canonicalSql).digest('hex'),D08_PROPOSAL_SHA256)
  const windowsSql = canonicalSql.replace(/\n/gu, '\r\n')
  assert.doesNotThrow(()=>d08ProposalTransactionBody(windowsSql))
  const body=d08ProposalTransactionBody(sql)
  assert.match(body,/ALTER TABLE private\.rc19_standalone_incident_revisions/u)
  assert.doesNotMatch(body,/^(?:BEGIN|COMMIT);$/mu)
  assert.throws(()=>d08ProposalTransactionBody(sql+'--changed'),/D08_PROPOSAL_HASH_MISMATCH/)
})

test('D08 historical catalog acceptance fails on missing action, widened grants or unchanged manager guard',async()=>{
  const {assertD08Catalog}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  const fn=(authenticated,hash)=>({owner:'postgres',security_definer:true,config:['search_path=""'],anon:false,authenticated,service_role:false,public:false,definition_sha256:hash.repeat(64)})
  const before={constraint:"CHECK (action IN ('record','confirm','reject','correct','link_replacement'))",functions:[fn(false,'a'),null,null]}
  const after={constraint:"CHECK (action IN ('record','confirm','reject','correct','link_replacement','verify_lateness'))",functions:[fn(false,'b'),fn(true,'c'),fn(true,'d')]}
  assert.doesNotThrow(()=>assertD08Catalog(before,after))
  for(const patch of [{anon:true},{public:true},{service_role:true},{authenticated:false},{security_definer:false},{config:[]}]){
    const bad={...after,functions:[after.functions[0],{...after.functions[1],...patch},after.functions[2]]}
    assert.throws(()=>assertD08Catalog(before,bad),/D08_CATALOG_OR_ACL_MISMATCH/)
  }
  assert.throws(()=>assertD08Catalog(before,{...after,constraint:before.constraint}),/D08_CATALOG_OR_ACL_MISMATCH/)
  assert.throws(()=>assertD08Catalog(before,{...after,functions:[before.functions[0],...after.functions.slice(1)]}),/D08_CATALOG_OR_ACL_MISMATCH/)
})


test('canonical D08 forward proof is a distinct pinned 43-file mode, not a proposal replay',async()=>{
  const {parseForwardArgs,summarizeForwardProcess,D08_CANONICAL_SOURCE_SHA}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  assert.match(D08_CANONICAL_SOURCE_SHA,/^[a-f0-9]{40}$/u)
  scratch(dir=>{
    const args=['--repo-dir='+dir,'--archive-dir='+dir,'--receipt-out='+path.join(dir,'d08-canonical.json'),'--cli='+path.join(dir,'cli')]
    assert.equal(parseForwardArgs([...args,'--d08-canonical-rehearsal','--check-only']).d08Canonical,true)
    for(const flags of [['--d08-canonical-rehearsal','--d08-proposal-rehearsal'],['--d08-canonical-rehearsal','--auth-asset=x']])assert.throws(()=>parseForwardArgs([...args,...flags]),/D08_STANDALONE_REHEARSAL_REQUIRED/)
  })
  const result={ok:true,target_mode:'local-disposable',cli_version:'3.2.0',mode:'execute',baseline_receipts_count:117,candidate_migrations_count:43,post_receipts_count:160,historical_receipts_modified:0,historical_exact_baseline:{full_row_and_array_bounds_match:true,auth_metadata_match:true,auth_metadata_layout:'VERIFIED_DUMP_RESTORE_COMPACT_LAYOUT',auth_physical_hash_match:false},production_authorized:false,full_05_20:false,applied_canonical_receipts:Array(43).fill({}),rls_verified_on_new_table:true}
  assert.equal(summarizeForwardProcess({stdout:JSON.stringify(result),stderr:''},0,43).post_receipts,160)
  assert.throws(()=>summarizeForwardProcess({stdout:JSON.stringify(result),stderr:''},0),/FORWARD_RESULT_CONTRACT_FAILED/)
})


test('canonical 160 combined recovery requires explicit Auth asset and preserves both ledger guards',async()=>{
  const {parseForwardArgs,assertPostForwardAuthState}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  scratch(dir=>{
    const args=['--repo-dir='+dir,'--archive-dir='+dir,'--receipt-out='+path.join(dir,'combined160.json'),'--cli='+path.join(dir,'cli')]
    const asset='--auth-asset='+path.join(dir,'official.tar.xz')
    const flags=['--combined-recovery','--d08-canonical-rehearsal']
    const parsed=parseForwardArgs([...args,...flags,asset,'--check-only'])
    assert.equal(parsed.combined,true)
    assert.equal(parsed.d08Canonical,true)
    assert.equal(parsed.authAsset,path.join(dir,'official.tar.xz'))
    assert.throws(()=>parseForwardArgs([...args,...flags]),/COMBINED_AUTH_ASSET_REQUIRED/)
    assert.throws(()=>parseForwardArgs([...args,...flags,asset,'--db-url=remote']),/FORWARD_EXPLICIT_ARGUMENTS_REQUIRED/)
    assert.throws(()=>parseForwardArgs([...args,...flags,asset,'--d08-proposal-rehearsal']),/D08_STANDALONE_REHEARSAL_REQUIRED/)
    assert.throws(()=>parseForwardArgs([...args,...flags,asset,'--d08-canonical-rehearsal']),/FORWARD_EXPLICIT_ARGUMENTS_REQUIRED/)
  })
  const a={receipts:117,latest:'20261111200000',full_row_json_sha256:'a'.repeat(64),full_row_dims_sha256:'b'.repeat(64),auth_versions_count:85,auth_versions_sha256:'c'.repeat(64),auth_column_count:275,auth_columns_sha256:'d'.repeat(64)}
  const b={...a,receipts:160,latest:'20261206131000',full_row_json_sha256:'e'.repeat(64),full_row_dims_sha256:'f'.repeat(64)}
  assert.doesNotThrow(()=>assertPostForwardAuthState(a,b,b,true))
  for(const bad of [{...b,receipts:159,latest:'20261202073805'},{...b,auth_column_count:276},{...b,full_row_json_sha256:'0'.repeat(64)}])assert.throws(()=>assertPostForwardAuthState(a,b,bad,true),/COMBINED_AUTH_LEDGER_CATALOG_MISMATCH/)
  assert.throws(()=>assertPostForwardAuthState(a,b,b,false),/COMBINED_AUTH_LEDGER_CATALOG_MISMATCH/)
})


test('canonical161 mode is explicit, immutable, combined-only and refuses a 160 receipt',async()=>{
  const {parseForwardArgs,assertPostForwardAuthState,summarizeForwardProcess,CANONICAL_161_SOURCE_SHA,D08_CANONICAL_SOURCE_SHA}=await import('../scripts/rc19-recovery/run-owner-forward-ram.mjs')
  assert.equal(CANONICAL_161_SOURCE_SHA,'e4d07526113979d075621f5b67b5d3174ffc73f3')
  assert.notEqual(CANONICAL_161_SOURCE_SHA,D08_CANONICAL_SOURCE_SHA)
  scratch(dir=>{
    const args=['--repo-dir='+dir,'--archive-dir='+dir,'--receipt-out='+path.join(dir,'combined161.json'),'--cli='+path.join(dir,'cli')]
    const asset='--auth-asset='+path.join(dir,'official.tar.xz')
    const flag='--canonical-161-rehearsal'
    const opts=parseForwardArgs([...args,asset,'--combined-recovery',flag,'--check-only'])
    assert.equal(opts.canonical161,true);assert.equal(opts.d08Canonical,true);assert.equal(opts.combined,true)
    assert.throws(()=>parseForwardArgs([...args,flag,asset]),/CANONICAL_161_COMBINED_ONLY/)
    assert.throws(()=>parseForwardArgs([...args,flag,'--combined-recovery']),/COMBINED_AUTH_ASSET_REQUIRED/)
    assert.throws(()=>parseForwardArgs([...args,flag,asset,'--combined-recovery','--d08-canonical-rehearsal']),/CANONICAL_161_COMBINED_ONLY/)
    assert.throws(()=>parseForwardArgs([...args,flag,asset,'--combined-recovery',flag]),/FORWARD_EXPLICIT_ARGUMENTS_REQUIRED/)
    assert.throws(()=>parseForwardArgs([...args,flag,asset,'--combined-recovery','--db-url=remote']),/FORWARD_EXPLICIT_ARGUMENTS_REQUIRED/)
    assert.equal(parseForwardArgs([...args,asset,'--combined-recovery','--d08-canonical-rehearsal']).canonical161,false)
  })
  const a={receipts:117,latest:'20261111200000',full_row_json_sha256:'a'.repeat(64),full_row_dims_sha256:'b'.repeat(64),auth_versions_count:85,auth_versions_sha256:'c'.repeat(64),auth_column_count:275,auth_columns_sha256:'d'.repeat(64)}
  const b={...a,receipts:161,latest:'20261207081441',full_row_json_sha256:'e'.repeat(64),full_row_dims_sha256:'f'.repeat(64)}
  assert.doesNotThrow(()=>assertPostForwardAuthState(a,b,b,true,true))
  assert.throws(()=>assertPostForwardAuthState(a,b,b,true),/COMBINED_AUTH_LEDGER_CATALOG_MISMATCH/)
  assert.throws(()=>assertPostForwardAuthState(a,{...b,receipts:160,latest:'20261206131000'},undefined,true,true),/COMBINED_AUTH_LEDGER_CATALOG_MISMATCH/)
  assert.throws(()=>assertPostForwardAuthState(a,b,{...b,auth_versions_count:86},true,true),/COMBINED_AUTH_LEDGER_CATALOG_MISMATCH/)
  const r={ok:true,target_mode:'local-disposable',cli_version:'3.2.0',mode:'execute',baseline_receipts_count:117,candidate_migrations_count:44,post_receipts_count:161,historical_receipts_modified:0,historical_exact_baseline:{full_row_and_array_bounds_match:true,auth_metadata_match:true,auth_metadata_layout:'VERIFIED_DUMP_RESTORE_COMPACT_LAYOUT',auth_physical_hash_match:false},production_authorized:false,full_05_20:false,applied_canonical_receipts:Array(44).fill({}),rls_verified_on_new_table:true}
  assert.equal(summarizeForwardProcess({stdout:JSON.stringify(r),stderr:''},0,44).post_receipts,161)
  assert.throws(()=>summarizeForwardProcess({stdout:JSON.stringify({...r,post_receipts_count:160}),stderr:''},0,44),/FORWARD_RESULT_CONTRACT_FAILED/)
  assert.throws(()=>summarizeForwardProcess({stdout:JSON.stringify(r),stderr:''},0,43),/FORWARD_RESULT_CONTRACT_FAILED/)
})
