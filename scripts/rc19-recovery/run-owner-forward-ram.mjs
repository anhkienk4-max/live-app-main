#!/usr/bin/env node
/** Local forward-only rehearsal derived from the immutable, previously verified 03-Dec archive verifier.
 * No dump, upload, Production connection or source-parity claim.
 * Compatibility helpers derived from Owner pipeline SHA256
 * f1ef4bb9dde38ea4a9c5b0f0aa010f9863336a67ac8354ef22e9cbacfc8d3609.
 */
import { execFileSync, spawn as nodeSpawn, spawnSync } from 'node:child_process'
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  rmSync, statfsSync, writeFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { StringDecoder } from 'node:string_decoder'
import { fileURLToPath } from 'node:url'
const activeChildren = new Set()
function spawn(...args) {
  const child = nodeSpawn(...args)
  activeChildren.add(child)
  for (const stream of child.stdio ?? []) stream?.on('error', () => {})
  child.once('close', () => activeChildren.delete(child))
  return child
}
class RunnerGuardError extends Error { constructor(code) { super(code); this.code = code } }
export const SUPABASE_MANAGED_DEFAULT_ACL_GROUPS = Object.freeze([
  'supabase_admin | cron | FUNCTIONS',
  'supabase_admin | cron | SEQUENCES',
  'supabase_admin | cron | TABLES',
  'supabase_admin | graphql | FUNCTIONS',
  'supabase_admin | graphql | SEQUENCES',
  'supabase_admin | graphql | TABLES',
  'supabase_admin | graphql_public | FUNCTIONS',
  'supabase_admin | graphql_public | SEQUENCES',
  'supabase_admin | graphql_public | TABLES',
  'supabase_admin | realtime | FUNCTIONS',
  'supabase_admin | realtime | SEQUENCES',
  'supabase_admin | realtime | TABLES',
])

export const SUPABASE_MANAGED_EVENT_TRIGGERS = Object.freeze([
  'issue_graphql_placeholder',
  'issue_pg_cron_access',
  'issue_pg_graphql_access',
  'issue_pg_net_access',
  'pgrst_ddl_watch',
  'pgrst_drop_watch',
])

export const COMPATIBLE_SUPABASE_RESTORE_PROCEDURE = Object.freeze([
  '1. Provision or select a compatible Supabase PostgreSQL 17.6 project (where pg_cron, supabase_vault, graphql, graphql_public, realtime, and PostgREST event-trigger handlers are provider-managed).',
  '2. Stream-decrypt `01-roles-extensions-pre.sql.gz.gpg` -> `psql -X -v ON_ERROR_STOP=1` to restore non-system cluster roles, role memberships, and extensions.',
  '3. Stream-decrypt `02-full-database-117.sql.gz.gpg` through the COPY-safe schema-idempotency filter -> `psql -X -v ON_ERROR_STOP=1` to restore all 115 tables, data rows, auth.users/auth.identities, 117 migration receipts, constraints, indexes, RLS policies, functions, and triggers.',
  '4. Stream-decrypt `03-default-acl-and-event-triggers-post.sql.gz.gpg` -> `psql -X -v ON_ERROR_STOP=1` so BOTH the 15 application-restorable default ACLs + `ensure_rls` AND the 12 Supabase-managed default ACLs + 6 managed event triggers attach natively where provider schemas/handlers exist, then upload the 3 decrypted objects from `04-supabase-storage-objects.tar.gz.gpg` to Storage buckets.',
])


function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}


function runPsqlScalar(psqlBin, env, sql) {
  return execFileSync(psqlBin, ['-X', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-At', '-c', sql], {
    env,
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}


export async function finishProcesses(operations, children) {
  try { await Promise.all(operations) }
  catch (error) {
    for (const child of children) child.kill('SIGKILL')
    const settled = await Promise.allSettled(operations)
    const failed = settled.filter((r) => r.status === 'rejected').map((r) => r.reason)
    throw failed.find((e) => e.sqlstate) ?? failed.find((e) => e instanceof RunnerGuardError) ?? error
  }
}

export function waitForExit(child, label, stderrChunks) {
  return new Promise((resolve, reject) => {
    child.once('error', () => reject(new RunnerGuardError(`${label}_SPAWN_FAILED`)))
    child.once('close', (code) => {
      if (code !== 0) {
        // Never include COPY row, SQL text, object path or authentication detail.
        const state = Buffer.concat(stderrChunks).toString('utf8').match(/(?:ERROR:\s+|SQLSTATE[:= ]+)([0-9A-Z]{5}):/)
        const error = new RunnerGuardError(`${label}_FAILED`)
        if (state) error.sqlstate = state[1]
        reject(error)
      } else resolve()
    })
  })
}

export function createCopySafeSchemaIdempotencyTransform() {
  const decoder = new StringDecoder('utf8')
  let remainder = ''
  let inCopyData = false
  const createSchemaRe = /^CREATE SCHEMA (public|private|storage|auth|supabase_migrations|extensions|"public"|"private"|"storage"|"auth"|"supabase_migrations"|"extensions");$/

  function processLine(rawLine) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    if (inCopyData) {
      if (line === '\\.') {
        inCopyData = false
      }
      return rawLine
    }
    if (/^COPY\s+[\s\S]+\s+FROM\s+stdin;\s*$/i.test(line)) {
      inCopyData = true
      return rawLine
    }
    const m = createSchemaRe.exec(line)
    if (m) {
      return `CREATE SCHEMA IF NOT EXISTS ${m[1]};`
    }
    return rawLine
  }

  return new Transform({
    transform(chunk, _encoding, callback) {
      const text = remainder + decoder.write(chunk)
      const lines = text.split('\n')
      remainder = lines.pop() ?? ''
      const out = lines.map(processLine).join('\n')
      callback(null, lines.length ? `${out}\n` : '')
    },
    flush(callback) {
      remainder += decoder.end()
      if (remainder) {
        callback(null, `${processLine(remainder)}\n`)
      } else {
        callback()
      }
    },
  })
}

async function streamDecryptGpgToPsql({ gpgFile, expectedSha256, passphrase, gpgBin, gzipBin, psqlBin, psqlEnv, idempotentSchemas = false }) {
  const actualSha = sha256File(gpgFile)
  if (actualSha !== expectedSha256) {
    throw new RunnerGuardError('ARCHIVE_READBACK_SHA256_MISMATCH', `SHA256 mismatch reading back ${path.basename(gpgFile)}`)
  }
  const gpgHome = mkdtempSync(path.join('/dev/shm', 'rc19-gpg-home-'))
  chmodSync(gpgHome, 0o700)
  try {
    const gpgProc = spawn(
      gpgBin,
      ['--homedir', gpgHome, '--batch', '--yes', '--pinentry-mode', 'loopback', '--passphrase-fd', '3', '--decrypt', gpgFile],
      { stdio: ['ignore', 'pipe', 'pipe', 'pipe'] },
    )
    const gunzipProc = spawn(gzipBin, ['-dc'], { stdio: ['pipe', 'pipe', 'pipe'] })
    const psqlProc = spawn(psqlBin, ['-X', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'], {
      env: psqlEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    const gpgErr = []
    const gunzipErr = []

    const psqlErr = []
    gpgProc.stderr.on('data', (c) => gpgErr.push(c))
    gunzipProc.stderr.on('data', (c) => gunzipErr.push(c))
    psqlProc.stdout.resume()
    psqlProc.stderr.on('data', (c) => psqlErr.push(c))

    gpgProc.stdio[3].end(`${passphrase}\n`)

    const pipes = [pipeline(gpgProc.stdout, gunzipProc.stdin)]
    if (idempotentSchemas) {
      pipes.push(pipeline(gunzipProc.stdout, createCopySafeSchemaIdempotencyTransform(), psqlProc.stdin))
    } else {
      pipes.push(pipeline(gunzipProc.stdout, psqlProc.stdin))
    }

    await finishProcesses([...pipes, waitForExit(gpgProc, 'GPG_DECRYPT', gpgErr), waitForExit(gunzipProc, 'GUNZIP_DECOMPRESS', gunzipErr), waitForExit(psqlProc, `PSQL_RESTORE_${path.basename(gpgFile)}`, psqlErr)], [gpgProc, gunzipProc, psqlProc])
  } finally {
    rmSync(gpgHome, { recursive: true, force: true })
  }
}


// Immutable pins observed independently on Drive and Owner source uploads.
export const ARCHIVE_PINS = Object.freeze([
  ['01-roles-extensions-pre.sql.gz.gpg', 1454, 'c196a818dd7809fe583236c9f18ad235a42e8c4d49b518f6569d9a598d1e24a1'],
  ['02-full-database-117.sql.gz.gpg', 9432805, 'e88fceb635ce57c48ab8b1f48a3d612937b4257eb08750cc6d82306dd46591b0'],
  ['03-default-acl-and-event-triggers-post.sql.gz.gpg', 3708, '0515e19757605af732d7039293ffe4259fe54a5d512a18c22d13838fd93da2a4'],
  ['04-supabase-storage-objects.tar.gz.gpg', 5587637, '704215e75c15a924c63210ed2126eea10ae0d1f0d25e28fc58f76ced8a490d23'],
].map(([name, bytes, sha256]) => Object.freeze({ name, bytes, sha256 })))

export function verifyArchivePins(archiveDir, pins = ARCHIVE_PINS) {
  return pins.map((pin) => {
    const file = path.join(archiveDir, pin.name)
    if (!lstatSync(file).isFile() || lstatSync(file).isSymbolicLink()) throw new RunnerGuardError('ARCHIVE_NOT_REGULAR_FILE')
    if (statSync(file).size !== pin.bytes || sha256File(file) !== pin.sha256) throw new RunnerGuardError('ARCHIVE_PIN_MISMATCH')
    return { ...pin, file }
  })
}

// No network environment, password file, service configuration or inherited DB target.
export function localPgEnv(socketDir, port, database, ramRoot) {
  return {
    PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8',
    TMPDIR: ramRoot, PGHOST: socketDir, PGPORT: String(port), PGUSER: 'postgres',
    PGDATABASE: database, PGSSLMODE: 'disable', PGPASSFILE: '/dev/null',
    PGCONNECT_TIMEOUT: '10',
  }
}

function requireRam() {
  const fs = statfsSync('/dev/shm')
  if (fs.type !== 0x01021994 || fs.bavail * fs.bsize < 1024 ** 3) throw new RunnerGuardError('RAM_TMPFS_REQUIRES_1G_FREE')
  if (process.getuid?.() === 0) throw new RunnerGuardError('RUN_AS_ORDINARY_WSL_USER_NOT_ROOT')
}

// Use the real PG17 extension, not a synthetic cron table. Fail before
// decryption if the local dependency is unavailable. Historical jobs must
// never run against restored personal/operational rows during this drill.
export const LOCAL_CRON_DATABASE = 'rc19_w4_archive_forward'
export function localCronConfig() {
  return "shared_preload_libraries = 'pg_cron'\ncron.database_name = '"+LOCAL_CRON_DATABASE+"'\ncron.launch_active_jobs = off\ncron.log_statement = off\n"
}
function requireLocalCronPackage() {
  if (!existsSync('/usr/lib/postgresql/17/lib/pg_cron.so') ||
      !existsSync('/usr/share/postgresql/17/extension/pg_cron.control')) {
    throw new RunnerGuardError('LOCAL_PG17_CRON_PACKAGE_REQUIRED')
  }
}
export const CRON_SETTINGS_SQL = "SELECT jsonb_build_object('preloaded', 'pg_cron' = ANY(string_to_array(replace(current_setting('shared_preload_libraries'),' ',''),',')), 'database', (SELECT setting FROM pg_settings WHERE name='cron.database_name'), 'launch_active_jobs', (SELECT setting FROM pg_settings WHERE name='cron.launch_active_jobs'))::text;"
export function assertPausedCron(settings) {
  if (settings?.preloaded !== true || settings.database !== LOCAL_CRON_DATABASE || settings.launch_active_jobs !== 'off') {
    throw new RunnerGuardError('LOCAL_CRON_NOT_VERIFIED_PAUSED')
  }
}
function readPausedCron(pg) {
  const settings = JSON.parse(runPsqlScalar(pg.psql,pg.env,CRON_SETTINGS_SQL))
  assertPausedCron(settings)
  return settings
}
export const CRON_EXTENSION_SQL = `SELECT jsonb_build_object(
  'extension_version',(SELECT extversion FROM pg_extension WHERE extname='pg_cron'),
  'job_extension_owned',EXISTS(SELECT 1 FROM pg_depend d JOIN pg_extension e ON e.oid=d.refobjid WHERE e.extname='pg_cron' AND d.refclassid='pg_extension'::regclass AND d.classid='pg_class'::regclass AND d.objid=to_regclass('cron.job') AND d.deptype='e'),
  'schedule_extension_owned',EXISTS(SELECT 1 FROM pg_depend d JOIN pg_extension e ON e.oid=d.refobjid WHERE e.extname='pg_cron' AND d.refclassid='pg_extension'::regclass AND d.classid='pg_proc'::regclass AND d.objid=to_regprocedure('cron.schedule(text,text,text)') AND d.deptype='e')
)::text;`
export function assertCronExtension(result) {
  if (!/^\d+(?:\.\d+){1,3}$/u.test(result?.extension_version ?? '') ||
      result.job_extension_owned !== true || result.schedule_extension_owned !== true) {
    throw new RunnerGuardError('LOCAL_CRON_EXTENSION_OWNERSHIP_REQUIRED')
  }
}
function prepareLocalCron(pg) {
  const settings=readPausedCron(pg)
  // The archive excludes provider-managed scheduler objects. Install the
  // package in the disposable database only; never replace an existing schema.
  if (runPsqlScalar(pg.psql,pg.env,"SELECT current_database()") !== LOCAL_CRON_DATABASE)
    throw new RunnerGuardError('LOCAL_CRON_DATABASE_MISMATCH')
  runPsqlScalar(pg.psql,pg.env,'CREATE EXTENSION IF NOT EXISTS pg_cron;')
  const result=JSON.parse(runPsqlScalar(pg.psql,pg.env,CRON_EXTENSION_SQL))
  assertCronExtension(result)
  return {...settings,...result,production_version_reference:'1.6.4',runtime_delivery_verified:false}
}
export const CRON_JOB_SQL = `SELECT count(*)::int FROM cron.job
 WHERE jobname='rc19-expire-unapproved-swaps' AND username='postgres'
 AND database='rc19_w4_archive_forward' AND schedule='* * * * *'
 AND command='select private.rc19_expire_unapproved_swaps();' AND active;`
function startLocalPg(ramRoot) {
  const bin = '/usr/lib/postgresql/17/bin'
  const data = path.join(ramRoot, 'pgdata')
  const socket = path.join(ramRoot, 'socket')
  mkdirSync(socket, { mode: 0o700 })
  const port = randomInt(20000, 50000)
  const env = localPgEnv(socket, port, 'postgres', ramRoot)
  const invoke = (name, args) => execFileSync(path.join(bin, name), args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  if (!invoke('postgres', ['--version']).toString().match(/PostgreSQL\) 17\./)) throw new RunnerGuardError('POSTGRES_17_REQUIRED')
  let started = false
  const stop = () => {
    if (!started && !existsSync(path.join(data, 'postmaster.pid'))) return true
    const result = spawnSync(path.join(bin, 'pg_ctl'), ['-D', data, '-m', 'immediate', '-w', 'stop'], { env, stdio: 'pipe' })
    return result.status === 0 && !existsSync(path.join(data, 'postmaster.pid'))
  }
  try {
    invoke('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=reject', '-E', 'UTF8', '--locale=C.UTF-8'])
    writeFileSync(path.join(data, 'postgresql.auto.conf'), `listen_addresses = '127.0.0.1'\nport = ${port}\nunix_socket_directories = '${socket}'\nmax_connections = 10\nfsync = off\nsynchronous_commit = off\n` + localCronConfig(), { mode: 0o600 })
    invoke('pg_ctl', ['-D', data, '-l', path.join(ramRoot, 'postgres.log'), '-w', 'start'])
    started = true
    invoke('createdb', ['rc19_w4_archive_forward'])
    const pg={ env: { ...env, PGDATABASE: LOCAL_CRON_DATABASE }, psql: path.join(bin, 'psql'), stop, data, port }
    readPausedCron(pg)
    return pg
  } catch {
    if (!stop()) { const error = new RunnerGuardError('LOCAL_POSTGRES_STOP_FAILED_RAM_RETAINED'); error.keepRam = true; throw error }
    throw new RunnerGuardError('LOCAL_POSTGRES_START_FAILED')
  }
}

export function parseVerificationArgs(args) {
  const accepted = ['--archive-dir=', '--receipt-out=']
  if (args.some((arg) => !accepted.some((prefix) => arg.startsWith(prefix))) || args.length !== 2) throw new RunnerGuardError('VERIFY_ONLY_ARGUMENTS_REQUIRED')
  const values = Object.fromEntries(args.map((arg) => [arg.slice(2, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)]))
  if (!values['archive-dir'] || !values['receipt-out']) throw new RunnerGuardError('VERIFY_ONLY_ARGUMENTS_REQUIRED')
  const dir = path.resolve(values['archive-dir']), receipt = path.resolve(values['receipt-out'])
  if (existsSync(receipt) || !lstatSync(dir).isDirectory() || lstatSync(dir).isSymbolicLink()) throw new RunnerGuardError('PATH_GUARD_FAILED')
  if (!lstatSync(path.dirname(receipt)).isDirectory() || lstatSync(path.dirname(receipt)).isSymbolicLink()) throw new RunnerGuardError('RECEIPT_PARENT_INVALID')
  return { dir, receipt }
}


const SOURCE_SHA = '4c2ce1fb625cfe9c1666cdfabb22ee8e01d69957'
export const D08_CANONICAL_SOURCE_SHA = '39cd12d50024ff7c5919f5224d549bba2ead86f0'
const D08_CANONICAL_VERSION = '20261206131000'
// Immutable reviewed 44-file plan; older modes retain their original source pins.
export const CANONICAL_161_SOURCE_SHA = 'e4d07526113979d075621f5b67b5d3174ffc73f3'
const CANONICAL_161_VERSION = '20261207081441'
const recoverySourceSha = opts => opts?.canonical161 ? CANONICAL_161_SOURCE_SHA : opts?.d08Canonical ? D08_CANONICAL_SOURCE_SHA : SOURCE_SHA
const expectedForwardCount = opts => opts.canonical161 ? 44 : opts.d08Canonical ? 43 : 42
const expectedLatestVersion = opts => opts.canonical161 ? CANONICAL_161_VERSION : opts.d08Canonical ? D08_CANONICAL_VERSION : '20261202073805'
const RETAINED_SHA = '812c9912eb96fd775b87ccc4b59c3efe5a373c57'
const SOURCE_PATHS = [
  'supabase/config.toml','supabase/migrations',
  'scripts/rc19-c4-migration-rehearsal/run-production-supabase-cli-migrations.mjs',
  'scripts/rc19-w4-historical-forward-plan.mjs','scripts/rc19-w4-ledger-transition.mjs',
  'scripts/verify-rc19-w4-historical-upgrade-inventory.mjs',
  'docs/rc19/W4_HISTORICAL_UPGRADE_INVENTORY.json',
  'docs/rc19/W4_PRODUCTION_READONLY_LEDGER_RECEIPT.json',
  'docs/rc19/W4_MIGRATION_PROVENANCE_MANIFEST.json',
  'docs/rc19/W4_CLI_3_2_SERIALIZATION_SOURCE_PROOF.json',
  'docs/rc19/W4_AUTH_COLUMN_LAYOUT_RECONCILIATION.json',
  'scripts/rc19-c4-migration-rehearsal/evidence/w4-final-integration-20261118/disposable-pg17-rehearsal.json',
]

// Exact proposal proved by disposable runtime artifact 15985253628.
// The historical baseline still uses the original 42-file forward plan.
// This mode tests DDL without adding a fabricated migration receipt.
export const D08_PROPOSAL_SOURCE_SHA='6a5dbe2736ff1d9afd721f89742269bebd628ee2'
export const D08_PROPOSAL_SHA256='3aa8c7159eeca5446fa6cb1f4d9de5df812b0e5e5eae5910bf94575dbc2a81f7'
const D08_PROPOSAL_PATH='supabase/proposals/rc19-w4-d08-lateness/verified-arrival.sql'
const D08_PRIVATE_TABLES=Object.freeze([
  'private.rc19_staff_incidents','private.rc19_standalone_incident_notes',
  'private.rc19_standalone_incident_revisions','private.rc19_standalone_incident_requests'
])
const D08_RPC_SIGNATURES=Object.freeze([
  'private.rc19_require_incident_manager(text)',
  'public.get_staff_incident_arrival_sources_v1(text,uuid)',
  'public.verify_staff_incident_lateness_v1(text,uuid,integer,text,uuid,timestamptz,text,text,uuid)'
])
export function d08ProposalTransactionBody(sql) {
  if(typeof sql!=='string') throw new RunnerGuardError('D08_PROPOSAL_HASH_MISMATCH')
  const canonicalSql=sql.replace(/\r\n/gu,'\n')
  if(createHash('sha256').update(canonicalSql).digest('hex')!==D08_PROPOSAL_SHA256)
    throw new RunnerGuardError('D08_PROPOSAL_HASH_MISMATCH')
  if(!/^BEGIN;\r?\n/u.test(sql)||!/\r?\nCOMMIT;\r?\n?$/u.test(sql))
    throw new RunnerGuardError('D08_PROPOSAL_TRANSACTION_REQUIRED')
  return sql.replace(/^BEGIN;\r?\n/u,'').replace(/\r?\nCOMMIT;\r?\n?$/u,'')
}
function stageD08Proposal(opts) {
  const migrationTree=sha=>gitRead(opts.repo,['ls-tree','-r',sha,'--','supabase/migrations'])
  if(migrationTree(SOURCE_SHA)!==migrationTree(D08_PROPOSAL_SOURCE_SHA))
    throw new RunnerGuardError('D08_HISTORICAL_MIGRATION_TREE_MISMATCH')
  const sql=execFileSync('git',['-C',opts.repo,'show',D08_PROPOSAL_SOURCE_SHA+':'+D08_PROPOSAL_PATH],
    {encoding:'utf8',stdio:['ignore','pipe','pipe']})
  d08ProposalTransactionBody(sql)
  return sql
}
export function assertD08HistoricalTarget(identity) {
  if(identity?.database!==LOCAL_CRON_DATABASE||identity.marker!=='RC19_W4_DISPOSABLE_PG17_REHEARSAL_ONLY'
    ||!Number.isInteger(identity.server_version_num)||identity.server_version_num<170000||identity.server_version_num>=180000
    ||identity.receipts!==159||identity.latest!=='20261202073805'||identity.cron_paused!==true)
    throw new RunnerGuardError('D08_HISTORICAL_TARGET_MISMATCH')
}
function d08Catalog(pg) {
  const signatures=D08_RPC_SIGNATURES.map(s=>"'"+s+"'").join(',')
  return JSON.parse(runPsqlScalar(pg.psql,pg.env,`SELECT jsonb_build_object(
    'constraint',(SELECT pg_get_constraintdef(oid) FROM pg_constraint
      WHERE conrelid='private.rc19_standalone_incident_revisions'::regclass
      AND conname='rc19_standalone_incident_revisions_action_check'),
    'functions',(SELECT jsonb_agg(CASE WHEN p.oid IS NULL THEN NULL ELSE jsonb_build_object(
      'definition_sha256',encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex'),
      'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'config',p.proconfig,
      'anon',has_function_privilege('anon',p.oid,'EXECUTE'),
      'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),
      'service_role',has_function_privilege('service_role',p.oid,'EXECUTE'),
      'public',EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
        WHERE acl.grantee=0 AND acl.privilege_type='EXECUTE')) END ORDER BY n)
      FROM unnest(ARRAY[${signatures}]) WITH ORDINALITY AS f(sig,n)
      LEFT JOIN pg_proc p ON p.oid=to_regprocedure(f.sig))
  )::text`))
}
export function assertD08Catalog(before,after) {
  const invalid=()=>{throw new RunnerGuardError('D08_CATALOG_OR_ACL_MISMATCH')}
  if(typeof before?.constraint!=='string'||before.constraint.includes('verify_lateness')||
    !Array.isArray(before.functions)||before.functions.length!==3||!before.functions[0]||
    before.functions.slice(1).some(x=>x!==null))invalid()
  assertD08FinalCatalog(after)
  if(before.functions[0].definition_sha256===after.functions[0].definition_sha256)invalid()
}
export function assertD08FinalCatalog(after) {
  const invalid=()=>{throw new RunnerGuardError('D08_CATALOG_OR_ACL_MISMATCH')}
  if(typeof after?.constraint!=='string'||!after.constraint.includes('verify_lateness')||
    !Array.isArray(after.functions)||after.functions.length!==3)invalid()
  const actions=['record','confirm','reject','correct','link_replacement','verify_lateness']
  const found=[...after.constraint.matchAll(/'([a-z_]+)'/gu)].map(m=>m[1]).sort()
  if(JSON.stringify(found)!==JSON.stringify([...actions].sort()))invalid()
  for(const [index,f] of after.functions.entries()){
    if(f?.owner!=='postgres'||f.security_definer!==true||!Array.isArray(f.config)||!f.config.includes('search_path=""')
      ||f.anon!==false||f.service_role!==false||f.public!==false||f.authenticated!==(index!==0)
      ||!/^[a-f0-9]{64}$/u.test(f.definition_sha256??''))invalid()
  }
}
function runD08Psql(pg,sql,expectFailure) {
  const child=spawnSync(pg.psql,['-X','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-q','-At','-f','-'],
    {env:pg.env,input:sql,encoding:'utf8',maxBuffer:1024*1024,timeout:120000})
  if(expectFailure){
    if(child.status===0||!/(?:ERROR:\s+)22012:/u.test(child.stderr??''))
      throw new RunnerGuardError('D08_EXPECTED_ROLLBACK_FAULT_MISSING')
  }else if(child.status!==0)throw new RunnerGuardError('D08_PROPOSAL_EXECUTION_FAILED')
}
async function rehearseD08Proposal(staged,pg,sql,summary) {
  const identity=JSON.parse(runPsqlScalar(pg.psql,pg.env,`SELECT jsonb_build_object(
    'database',current_database(),'marker',shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database'),
    'server_version_num',current_setting('server_version_num')::int,'receipts',(SELECT count(*) FROM supabase_migrations.schema_migrations),
    'latest',(SELECT max(version) FROM supabase_migrations.schema_migrations),
    'cron_paused',current_setting('cron.launch_active_jobs')='off')::text`))
  assertD08HistoricalTarget(identity)
  const body=d08ProposalTransactionBody(sql)
  const tables=[...RECOVERY_POST_TABLES,...D08_PRIVATE_TABLES]
  const rows=()=>snapshotRecoveryTables(pg,tables)
  const prior=rows(),priorCatalog=d08Catalog(pg),priorLedger=await exactRecoveryState(staged,pg),priorAuth=coreSnapshot(pg)
  if(prior['public.shifts'].rows<1||prior['public.shift_registrations'].rows<1)
    throw new RunnerGuardError('D08_NONEMPTY_HISTORICAL_BASELINE_REQUIRED')
  // Deliberately fail after actual DDL. psql exits, closing the transaction.
  runD08Psql(pg,'BEGIN;\n'+body+'\nSELECT 1/0;\nCOMMIT;\n',true)
  const faultParity=compareRecoverySnapshots(prior,rows())
  if(!faultParity.all_match||JSON.stringify(priorCatalog)!==JSON.stringify(d08Catalog(pg))
    ||JSON.stringify(priorLedger)!==JSON.stringify(await exactRecoveryState(staged,pg))||priorAuth!==coreSnapshot(pg))
    throw new RunnerGuardError('D08_ROLLBACK_PARITY_MISMATCH')
  // Retry the same unchanged bytes on the restored private database only.
  runD08Psql(pg,sql,false)
  const forwardParity=compareRecoverySnapshots(prior,rows())
  const after=d08Catalog(pg)
  assertD08Catalog(priorCatalog,after)
  if(!forwardParity.all_match||JSON.stringify(priorLedger)!==JSON.stringify(await exactRecoveryState(staged,pg))
    ||priorAuth!==coreSnapshot(pg)||runPsqlScalar(pg.psql,pg.env,CRON_JOB_SQL)!=='1')
    throw new RunnerGuardError('D08_FORWARD_PARITY_MISMATCH')
  readPausedCron(pg)
  summary.d08_proposal={status:'SCOPED_HISTORICAL_DDL_PASS',source_sha:D08_PROPOSAL_SOURCE_SHA,sha256:D08_PROPOSAL_SHA256,
    rollback_fault_sqlstate:'22012',rollback_data_catalog_ledger_auth_match:true,retry_data_ledger_auth_match:true,
    rpc_acl_verified:true,rollback: faultParity,forward:forwardParity,
    historical_receipts:159,canonical_migration:false,full_D08:false,full_06_03:false,production_authorized:false}
}

export function parseForwardArgs(args) {
  const prefixes = ['--repo-dir=', '--archive-dir=', '--receipt-out=', '--cli=']
  const checkOnly = args.includes('--check-only')
  const combined=args.includes('--combined-recovery')
  const d08=args.includes('--d08-proposal-rehearsal')
  const d08CanonicalFlag=args.includes('--d08-canonical-rehearsal')
  const canonical161=args.includes('--canonical-161-rehearsal')
  if(canonical161&&(!combined||d08||d08CanonicalFlag))throw new RunnerGuardError('CANONICAL_161_COMBINED_ONLY')
  const d08Canonical=d08CanonicalFlag||canonical161
  const authArgs=args.filter(a=>a.startsWith('--auth-asset='))
  if((d08&&(combined||authArgs.length||d08Canonical))||(d08Canonical&&!combined&&authArgs.length))throw new RunnerGuardError('D08_STANDALONE_REHEARSAL_REQUIRED')
  if(combined&&authArgs.length!==1)throw new RunnerGuardError('COMBINED_AUTH_ASSET_REQUIRED')
  if(authArgs.length>1||authArgs.some(a=>a==='--auth-asset='))throw new RunnerGuardError('AUTH_ASSET_EXPLICIT_PATH_REQUIRED')
  const values = args.filter(a => a !== '--check-only' && a !== '--combined-recovery' && a !== '--d08-proposal-rehearsal' && a !== '--d08-canonical-rehearsal' && a !== '--canonical-161-rehearsal' && !a.startsWith('--auth-asset='))
  if (args.length !== values.length + Number(checkOnly) + Number(combined) + Number(d08) + Number(d08CanonicalFlag) + Number(canonical161) + authArgs.length || values.length !== prefixes.length ||
      prefixes.some(p => values.filter(a => a.startsWith(p) && a.length > p.length).length !== 1)) {
    throw new RunnerGuardError('FORWARD_EXPLICIT_ARGUMENTS_REQUIRED')
  }
  const get = key => path.resolve(values.find(a => a.startsWith(key)).slice(key.length))
  const archive = parseVerificationArgs(['--archive-dir=' + get('--archive-dir='), '--receipt-out=' + get('--receipt-out=')])
  return {...archive, repo: get('--repo-dir='), cli: get('--cli='), checkOnly, combined, d08, d08Canonical, canonical161, ...(authArgs.length?{authAsset:path.resolve(authArgs[0].slice('--auth-asset='.length))}:{})}
}
function gitRead(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], {encoding:'utf8', stdio:['ignore','pipe','pipe']}).trim()
}
export function assertPrivateNetwork(links) {
  const lines = links.trim().split('\n').filter(Boolean)
  if (lines.length !== 1 || !/^\d+: lo: <[^>]*\bLOOPBACK\b[^>]*\bUP\b[^>]*>/.test(lines[0])) throw new RunnerGuardError('ISOLATED_LOOPBACK_NETWORK_REQUIRED')
}
function preflight(opts) {
  assertPrivateNetwork(execFileSync('ip',['-o','link','show'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}))
  verifyArchivePins(opts.dir)
  requireRam()
  requireLocalCronPackage()
  if(opts.authAsset)verifyAuthAsset(opts.authAsset)
  if (!lstatSync(opts.cli).isFile() || lstatSync(opts.cli).isSymbolicLink()) throw new RunnerGuardError('PINNED_CLI_FILE_REQUIRED')
  const cliVersion = execFileSync(opts.cli, ['--version'], {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']}).trim().split(/\r?\n/)[0]
  if (cliVersion !== '3.2.0') throw new RunnerGuardError('CLI_3_2_0_REQUIRED')
  const help = execFileSync(opts.cli, ['db','push','--help'], {encoding:'utf8',timeout:20000,stdio:['ignore','pipe','pipe']})
  for (const flag of ['--remote','--skip-vault','--dry-run','--workdir']) {
    if (!help.includes(flag)) throw new RunnerGuardError('CLI_REQUIRED_FLAG_MISSING')
  }
  if (gitRead(opts.repo, ['rev-parse', '--is-inside-work-tree']) !== 'true') throw new RunnerGuardError('SOURCE_REPO_REQUIRED')
  for (const sha of [recoverySourceSha(opts), RETAINED_SHA]) gitRead(opts.repo, ['cat-file','-e',sha+'^{commit}'])
  const gitDir = gitRead(opts.repo,['rev-parse','--path-format=absolute','--git-common-dir'])
  if (!path.isAbsolute(gitDir) || !lstatSync(gitDir).isDirectory()) throw new RunnerGuardError('GIT_COMMON_DIR_NOT_ACCESSIBLE_IN_WSL')
  return { gitDir, cliVersion }
}
function stageSource(opts, ramRoot, gitDir) {
  const source = path.join(ramRoot,'source'), home = path.join(ramRoot,'home')
  mkdirSync(source,{mode:0o700});mkdirSync(home,{mode:0o700})
  const env = {PATH:process.env.PATH ?? '/usr/bin:/bin', HOME:home, TMPDIR:ramRoot,
    LANG:'C.UTF-8',LC_ALL:'C.UTF-8',GIT_DIR:gitDir,GIT_WORK_TREE:source,
    GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_OPTIONAL_LOCKS:'0',
    SUPABASE_TELEMETRY_DISABLED:'1',CI:'true'}
  const tar = execFileSync('git',['--git-dir='+gitDir,'archive','--format=tar',recoverySourceSha(opts),...SOURCE_PATHS],
    {env, maxBuffer:100*1024*1024,stdio:['ignore','pipe','pipe']})
  execFileSync('tar',['-xf','-','-C',source],{input:tar,env,stdio:['pipe','pipe','pipe']})
  execFileSync(process.execPath,[path.join(source,'scripts','verify-rc19-w4-historical-upgrade-inventory.mjs')],
    {cwd:source,env,stdio:['ignore','pipe','pipe']})
  if(opts.canonical161){
    const plan=JSON.parse(readFileSync(path.join(source,'docs/rc19/W4_HISTORICAL_UPGRADE_INVENTORY.json'),'utf8'))
    const proof=JSON.parse(readFileSync(path.join(source,'docs/rc19/W4_CLI_3_2_SERIALIZATION_SOURCE_PROOF.json'),'utf8'))
    if(plan.canonical_inventory.length!==163||plan.production_observation.versions.length!==117||plan.forward.length!==44||proof.forward.length!==44||plan.forward.at(-1).version!==CANONICAL_161_VERSION||proof.forward.at(-1).version!==CANONICAL_161_VERSION||proof.forward.at(-1).statement_count!==5||proof.forward.at(-1).source_sha256!==plan.forward.at(-1).sha256)
      throw new RunnerGuardError('CANONICAL_161_PINNED_PLAN_MISMATCH')
  }
  return {source,env,sourceSha:recoverySourceSha(opts)}
}
export function forwardCliArgs(source, cli, pg, execute) {
  if (!Number.isInteger(pg.port) || pg.port < 20000 || pg.port >= 50000 || pg.env.PGDATABASE !== 'rc19_w4_archive_forward') throw new RunnerGuardError('FORWARD_PRIVATE_TARGET_REQUIRED')
  return [path.join(source,'scripts','rc19-c4-migration-rehearsal','run-production-supabase-cli-migrations.mjs'),
    '--target=local-disposable','--historical-full-plan','--require-cli-version=3.2.0',
    '--supabase-bin='+cli,'--psql-bin='+pg.psql,'--expect-baseline-count=117',
    ...(execute ? ['--execute','--confirm-target=LOCAL_DISPOSABLE'] : [])]
}
// Only scalar count/version/hash values are emitted. No user rows or SQL text.
export function describeExactBaseline(expected, observed, classifyAuthLayout = () => null) {
  const fields = Object.keys(expected)
  const readback = fields.map(field => {
    const value = observed?.[field]
    const safe = typeof expected[field] === 'number'
      ? Number.isSafeInteger(value) && value >= 0
      : typeof value === 'string' && (field === 'latest' ? /^\d{14}$/u : /^[a-f0-9]{64}$/u).test(value)
    const layout = field === 'auth_columns_sha256' && safe ? classifyAuthLayout(value) : null
    return {field, match: safe && (value === expected[field] || layout === 'VERIFIED_DUMP_RESTORE_COMPACT_LAYOUT'), observed: safe ? value : null,
      ...(layout ? {layout, physical_hash_match:value === expected[field]} : {})}
  })
  return {all_match:readback.every(row=>row.match), mismatched_fields:readback.filter(row=>!row.match).map(row=>row.field), readback}
}
async function readExactBaseline(staged, pg, summary) {
  const helper=await import(path.join(staged.source,'scripts','rc19-w4-historical-forward-plan.mjs'))
  const env={...pg.env,PGOPTIONS:helper.HISTORICAL_BASELINE_EXACT_PGOPTIONS}
  let observed
  try {
    observed=JSON.parse(runPsqlScalar(pg.psql,env,helper.HISTORICAL_BASELINE_EXACT_SQL))
  } catch(error) {
    const failure=new RunnerGuardError('HISTORICAL_EXACT_BASELINE_READ_FAILED')
    const state=String(error.stderr??'').match(/ERROR:\s+([0-9A-Z]{5}):/u)?.[1]
    if(state)failure.sqlstate=state
    throw failure
  }
  summary.exact_baseline=describeExactBaseline(helper.HISTORICAL_BASELINE_EXACT,observed,helper.classifyHistoricalAuthLayout)
  if(!summary.exact_baseline.all_match) {
    // Keep column-level digests locally in the sanitized receipt to diagnose
    // schema differences without another restore. No default expressions,
    // generation expressions, credentials or stored user values are emitted.
    if(summary.exact_baseline.mismatched_fields.some(f=>f.startsWith('auth_'))) {
      try {
        summary.auth_column_digests=JSON.parse(runPsqlScalar(pg.psql,env,`SELECT coalesce(jsonb_agg(jsonb_build_object('table',c.table_name,'column',c.column_name,'ordinal',c.ordinal_position,'sha256',encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex')) ORDER BY c.table_name COLLATE "C",c.ordinal_position),'[]'::jsonb)::text FROM (SELECT table_name,column_name,ordinal_position,data_type,udt_schema,udt_name,is_nullable,column_default,is_identity,identity_generation,is_generated,generation_expression,character_maximum_length,numeric_precision,numeric_scale,datetime_precision FROM information_schema.columns WHERE table_schema='auth') c;`))
      } catch { summary.auth_column_digests_unavailable=true }
    }
    throw new RunnerGuardError('HISTORICAL_EXACT_BASELINE_MISMATCH')
  }
  helper.assertHistoricalExactBaseline(observed)
}
function enablePrivateCli(pg) {
  // Restore begins with all TCP auth rejected. Only after the pinned archive
  // has been restored, permit an ephemeral SCRAM credential on loopback.
  const password = randomBytes(32).toString('hex')
  execFileSync(pg.psql,['-X','-v','ON_ERROR_STOP=1','-q'],{
    input:"SET password_encryption = 'scram-sha-256'; ALTER ROLE postgres PASSWORD '"+password+"';\n",
    env:pg.env,stdio:['pipe','pipe','pipe']})
  writeFileSync(path.join(pg.data,'pg_hba.conf'),
    'local all postgres trust\nlocal all all reject\nhost rc19_w4_archive_forward postgres 127.0.0.1/32 scram-sha-256\nhost all all 127.0.0.1/32 reject\n',
    {mode:0o600})
  if (runPsqlScalar(pg.psql,pg.env,'SELECT pg_reload_conf();') !== 't') throw new RunnerGuardError('PRIVATE_HBA_RELOAD_FAILED')
  return password
}
export function summarizeForwardProcess(raw, exitCode, expectedForward=42) {
  if(![42,43,44].includes(expectedForward))throw new RunnerGuardError('FORWARD_RESULT_CONTRACT_FAILED')
  let result
  try { result = JSON.parse(raw.stdout) } catch { result = null }
  if (exitCode === 0 && result?.ok === true) {
    if (result.target_mode !== 'local-disposable' || result.cli_version !== '3.2.0' ||
        result.historical_exact_baseline?.full_row_and_array_bounds_match !== true ||
        result.historical_exact_baseline?.auth_metadata_match !== true ||
        !['EXACT_PRODUCTION_PHYSICAL_LAYOUT','VERIFIED_DUMP_RESTORE_COMPACT_LAYOUT'].includes(result.historical_exact_baseline?.auth_metadata_layout) ||
        result.baseline_receipts_count !== 117 || result.candidate_migrations_count !== expectedForward ||
        result.historical_receipts_modified !== 0 || result.production_authorized !== false ||
        result.full_05_20 !== false ||
        !((result.mode === 'dry-run' && result.post_receipts_count === 117 && result.applied_canonical_receipts?.length === 0) ||
          (result.mode === 'execute' && result.post_receipts_count === 117+expectedForward && result.applied_canonical_receipts?.length === expectedForward && result.rls_verified_on_new_table === true))) {
      throw new RunnerGuardError('FORWARD_RESULT_CONTRACT_FAILED')
    }
    return {mode:result.mode,baseline_receipts:117,forward_files:expectedForward,post_receipts:result.post_receipts_count,
      historical_receipts_modified:0,exact_baseline_match:true,auth_metadata_match_before:true,
      auth_metadata_layout:result.historical_exact_baseline.auth_metadata_layout,
      auth_physical_hash_match:result.historical_exact_baseline.auth_physical_hash_match,
      exact_forward_statement_receipts_verified:result.mode === 'execute'}
  }
  // CLI output may contain actual database values. Never emit it, even when
  // the CLI returns an error; preserve only allowlisted diagnostic codes.
  let failure
  try { failure = JSON.parse(raw.stderr) } catch { failure = null }
  const code = typeof failure?.error === 'string' && /^[A-Z][A-Z0-9_]{1,80}$/.test(failure.error) ? failure.error : 'FORWARD_CLI_FAILED'
  const cliLog = typeof failure?.stderr === 'string' ? failure.stderr : raw.stderr
  const state = cliLog.match(/SQLSTATE[\s:()]*([0-9A-Z]{5})\b/i)?.[1]?.toUpperCase()
  const guard = cliLog.match(/^\s*ERROR:\s+(W4_SEGMENT_SWAP_RPC_PRIVILEGE_CHECK_FAILED|SWAP_EXPIRY_SCHEDULER_BASELINE_REQUIRED|SWAP_EXPIRY_BASELINE_REQUIRED|SWAP_EXPIRY_JOB_CONFLICT|SWAP_EXPIRY_NOTIFICATION_BASELINE_REQUIRED)(?:\s*\(SQLSTATE 55000\))?\s*$/mu)?.[1]
  const error = new RunnerGuardError(code)
  const fieldMatch = typeof failure?.message === 'string' && failure.message.match(/^HISTORICAL_EXACT_BASELINE_MISMATCH:(receipts|latest|full_row_json_sha256|full_row_dims_sha256|auth_versions_count|auth_versions_sha256|auth_column_count|auth_columns_sha256)$/u)
  if(fieldMatch)error.baselineField=fieldMatch[1]
  if (state) error.sqlstate=state
  if (guard && state === '55000') error.guardCode=guard
  const matches = [...cliLog.matchAll(/Applying migration\s+(\d{14})_[^\s]+/g)]
  if(matches.length)error.lastReportedApplyingVersion=matches.at(-1)[1]
  throw error
}
async function runForwardCli(opts, staged, pg, password, execute) {
  const env = {...staged.env, SUPABASE_DB_URL:'postgresql://postgres@127.0.0.1:'+pg.port+'/rc19_w4_archive_forward?sslmode=disable',
    SUPABASE_DB_PASSWORD:password,PGPASSFILE:'/dev/null',PGCONNECT_TIMEOUT:'10'}
  const child = spawn(process.execPath,forwardCliArgs(staged.source,opts.cli,pg,execute),{env,cwd:staged.source,stdio:['ignore','pipe','pipe']})
  const stdout=[],stderr=[]
  let bytes=0
  const capture=out=>chunk=>{bytes+=chunk.length;if(bytes>20*1024*1024)child.kill('SIGKILL');else out.push(chunk)}
  child.stdout.on('data',capture(stdout));child.stderr.on('data',capture(stderr))
  const exitCode = await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve)})
  return summarizeForwardProcess({stdout:Buffer.concat(stdout).toString('utf8'),stderr:Buffer.concat(stderr).toString('utf8')},exitCode,expectedForwardCount(opts))
}
// CLI progress output is not authoritative on a failed transaction. Derive
// the first missing version from the exact ordered ledger, not log order.
export function describeForwardLedger(plan, observed) {
  const expected=[...plan.production_observation.versions,...plan.forward.map(row=>row.version)]
  if (new Set(expected).size !== expected.length || !Array.isArray(observed) ||
      observed.length < plan.production_observation.versions.length || observed.length > expected.length ||
      !observed.every((version,i)=>version===expected[i])) {
    return {ordered_prefix_verified:false}
  }
  return {ordered_prefix_verified:true,observed_receipts:observed.length,
    last_recorded_version:observed.at(-1),first_missing_version:expected[observed.length]??null}
}
// Auth-specific mode restores the identical pinned 117 baseline but does not
// replay the 42 already-proven application migrations or Storage archive.
// Only a checksum-pinned official binary executes, in the same loopback-only
// network namespace and RAM directory, with disposable credentials.
export const AUTH_ASSET_SHA256='056ed85d91c2077746fbf639e19ffdd557460c561139dada217f9560606d6852'
export const AUTH_VERSION='2.199.0'
export function verifyAuthAsset(file) {
  const st=lstatSync(file)
  if(process.arch!=='x64'||!st.isFile()||st.isSymbolicLink()||st.size!==10070296||sha256File(file)!==AUTH_ASSET_SHA256)
    throw new RunnerGuardError('AUTH_OFFICIAL_ASSET_PIN_MISMATCH')
}
const AUTH_EXTRACT_PY = `import sys,tarfile
with tarfile.open(sys.argv[1], 'r:xz') as t:
    hits=[m for m in t.getmembers() if m.isfile() and m.name in ('auth','./auth')]
    if len(hits)!=1 or not (1024 < hits[0].size <= 80*1024*1024):
        raise SystemExit('AUTH_BINARY_ARCHIVE_LAYOUT_INVALID')
    f=t.extractfile(hits[0])
    with open(sys.argv[2], 'xb') as o:
        while True:
            b=f.read(1024*1024)
            if not b: break
            o.write(b)
`
function stageAuthBinary(opts,root) {
  const archive=path.join(root,'auth-release.tar.xz'), binary=path.join(root,'auth-runtime')
  writeFileSync(archive,readFileSync(opts.authAsset),{flag:'wx',mode:0o600})
  verifyAuthAsset(archive)
  const env={PATH:'/usr/local/bin:/usr/bin:/bin',HOME:root,TMPDIR:root,LANG:'C.UTF-8'}
  try{
    execFileSync('python3',['-c',AUTH_EXTRACT_PY,archive,binary],{env,stdio:['ignore','pipe','pipe'],timeout:30000})
    chmodSync(binary,0o700)
    const version=execFileSync(binary,['version'],{env,cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:10000}).trim()
    if(version!==AUTH_VERSION&&version!=='v'+AUTH_VERSION)throw new RunnerGuardError('AUTH_BINARY_VERSION_MISMATCH')
  }catch(e){throw e instanceof RunnerGuardError?e:new RunnerGuardError('AUTH_BINARY_PREFLIGHT_FAILED')}
  return binary
}
export function authLocalEnv(root,pgPort,apiPort,password,secret) {
  if(![pgPort,apiPort].every(p=>Number.isInteger(p)&&p>=20000&&p<65000)||pgPort===apiPort||
      !/^[a-f0-9]{64}$/u.test(password)||!(/^[a-f0-9]{64}$/u.test(secret)))
    throw new RunnerGuardError('AUTH_LOCAL_ENV_INVALID')
  const origin='http://127.0.0.1:'+apiPort
  const db='postgresql://supabase_auth_admin:'+password+'@127.0.0.1:'+pgPort+'/'+LOCAL_CRON_DATABASE+'?sslmode=disable&search_path=auth'
  return {PATH:'/usr/local/bin:/usr/bin:/bin',HOME:root,TMPDIR:root,LANG:'C.UTF-8',LC_ALL:'C.UTF-8',
    DATABASE_URL:db,GOTRUE_DB_URL:db,GOTRUE_DB_DRIVER:'postgres',DB_NAMESPACE:'auth',GOTRUE_DB_NAMESPACE:'auth',
    GOTRUE_API_HOST:'127.0.0.1',PORT:String(apiPort),GOTRUE_API_PORT:String(apiPort),API_EXTERNAL_URL:origin,
    GOTRUE_SITE_URL:origin,GOTRUE_JWT_SECRET:secret,GOTRUE_JWT_EXP:'600',GOTRUE_JWT_AUD:'authenticated',
    GOTRUE_JWT_DEFAULT_GROUP_NAME:'authenticated',GOTRUE_JWT_ADMIN_ROLES:'service_role',
    GOTRUE_EXTERNAL_EMAIL_ENABLED:'true',GOTRUE_EXTERNAL_PHONE_ENABLED:'false',GOTRUE_DISABLE_SIGNUP:'true',
    GOTRUE_MAILER_AUTOCONFIRM:'true',GOTRUE_DB_CLEANUP_ENABLED:'false',GOTRUE_DB_MAX_POOL_SIZE:'4',GOTRUE_DB_MAX_IDLE_POOL_SIZE:'2',
    GOTRUE_LOG_LEVEL:'info',GOTRUE_SMTP_HOST:'127.0.0.1',GOTRUE_SMTP_PORT:'1'}
}
function localAuthAdminPassword(pg) {
  if(runPsqlScalar(pg.psql,pg.env,"SELECT count(*) FROM pg_roles WHERE rolname='supabase_auth_admin' AND rolcanlogin AND NOT rolsuper;")!=='1')
    throw new RunnerGuardError('AUTH_RESTORED_SERVICE_ROLE_REQUIRED')
  const password=randomBytes(32).toString('hex')
  execFileSync(pg.psql,['-X','-v','ON_ERROR_STOP=1','-q'],{
    input:"SET password_encryption='scram-sha-256'; ALTER ROLE supabase_auth_admin PASSWORD '"+password+"';\n",
    env:pg.env,stdio:['pipe','pipe','pipe']})
  writeFileSync(path.join(pg.data,'pg_hba.conf'),
    'local all postgres trust\nlocal all all reject\nhost '+LOCAL_CRON_DATABASE+' supabase_auth_admin 127.0.0.1/32 scram-sha-256\nhost all all 127.0.0.1/32 reject\n',
    {mode:0o600})
  if(runPsqlScalar(pg.psql,pg.env,'SELECT pg_reload_conf();')!=='t')throw new RunnerGuardError('AUTH_LOCAL_HBA_FAILED')
  return password
}
const AUTH_CORE_TABLES=Object.freeze(['users','identities','sessions','refresh_tokens'])
export function authCoreSnapshotSql(exclude=null) {
  if(exclude!==null&&!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(exclude))throw new RunnerGuardError('AUTH_SYNTHETIC_ID_INVALID')
  return 'SELECT jsonb_build_object('+AUTH_CORE_TABLES.map(table=>{
    const field=table==='users'?'id':'user_id'
    const where=exclude===null?'':" WHERE "+field+"::text IS DISTINCT FROM '"+exclude+"'"
    return "'"+table+"',(SELECT encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text COLLATE \"C\"),'[]'::jsonb)::text,'UTF8')),'hex') FROM auth."+table+" t"+where+")"
  }).join(',')+')::text;'
}
function coreSnapshot(pg,exclude=null) {
  return runPsqlScalar(pg.psql,pg.env,authCoreSnapshotSql(exclude))
}
function authAdminJwt(secret) {
  const now=Math.floor(Date.now()/1000)
  const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url')
  const content=enc({alg:'HS256',typ:'JWT'})+'.'+enc({role:'service_role',aud:'authenticated',iat:now,exp:now+600})
  return content+'.'+createHmac('sha256',secret).update(content).digest('base64url')
}
function authFailure(code,log='') {
  const error=new RunnerGuardError(code)
  const state=log.match(/SQLSTATE[\s:()]*([0-9A-Z]{5})\b/i)?.[1]
  if(state)error.sqlstate=state.toUpperCase()
  return error
}
async function runAuthRehearsal(staged,pg,root,summary,binary,verifyState=()=>readExactBaseline(staged,pg,{})) {
  const original=coreSnapshot(pg)
  const password=localAuthAdminPassword(pg),secret=randomBytes(32).toString('hex')
  const connection={...pg.env,PGHOST:'127.0.0.1',PGUSER:'supabase_auth_admin',PGPASSWORD:password}
  if(runPsqlScalar(pg.psql,connection,'SELECT current_user')!=='supabase_auth_admin')throw new RunnerGuardError('AUTH_SERVICE_ROLE_BINDING_FAILED')
  summary.auth_service_role_binding=true
  let apiPort=randomInt(50000,65000)
  if(apiPort===pg.port)apiPort=64999
  const env=authLocalEnv(root,pg.port,apiPort,password,secret)
  // No "serve" argument: default root command migrates embedded SQL then
  // starts the HTTP service, exercising the exact historical failure path.
  const child=spawn(binary,[],{cwd:root,env,stdio:['ignore','pipe','pipe']})
  let exited=false,log=''
  const done=new Promise(resolve=>{
    child.once('close',()=>{exited=true;resolve()})
    child.once('error',()=>{exited=true;resolve()})
  })
  for(const pipe of [child.stdout,child.stderr])pipe.on('data',buf=>{log=(log+buf.toString()).slice(-65536)})
  const base='http://127.0.0.1:'+apiPort
  const request=async(method,route,data,token)=>{
    const response=await fetch(base+route,{method,redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
      ...(data===undefined?{}:{body:JSON.stringify(data)})})
    let result=null
    try{result=await response.json()}catch{/* status retained only */}
    return {status:response.status,ok:response.ok,result}
  }
  let id=null
  try{
    let ready=false
    for(let i=0;i<60&&!exited;i++){
      try{const res=await request('GET','/health');if(res.ok){ready=true;break}}catch{/* bounded retry */}
      await new Promise(resolve=>setTimeout(resolve,500))
    }
    if(!ready||exited)throw authFailure('AUTH_COLD_START_FAILED',log)
    summary.auth_cold_start=true
    await verifyState()
    if(coreSnapshot(pg)!==original)throw new RunnerGuardError('AUTH_STARTUP_MUTATED_HISTORICAL_CORE_ROWS')
    summary.auth_startup_baseline_unchanged=true
    const email='rc19-'+randomBytes(16).toString('hex')+'@example.invalid'
    const syntheticPassword='R!9a'+randomBytes(24).toString('hex')
    const admin=authAdminJwt(secret)
    const created=await request('POST','/admin/users',{email,password:syntheticPassword,email_confirm:true},admin)
    id=created.result?.id
    if(!created.ok||typeof id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(id)||created.result?.email!==email)
      throw new RunnerGuardError('AUTH_SYNTHETIC_CREATE_FAILED')
    summary.auth_synthetic_create=true
    const login=await request('POST','/token?grant_type=password',{email,password:syntheticPassword})
    if(!login.ok||login.result?.user?.id!==id||!login.result?.access_token||!login.result?.refresh_token)
      throw new RunnerGuardError('AUTH_SYNTHETIC_LOGIN_FAILED')
    summary.auth_login=true
    const user=await request('GET','/user',undefined,login.result.access_token)
    if(!user.ok||user.result?.id!==id)throw new RunnerGuardError('AUTH_SYNTHETIC_USER_READ_FAILED')
    const refreshed=await request('POST','/token?grant_type=refresh_token',{refresh_token:login.result.refresh_token})
    if(!refreshed.ok||refreshed.result?.user?.id!==id||!refreshed.result?.access_token||!refreshed.result?.refresh_token)
      throw new RunnerGuardError('AUTH_SYNTHETIC_REFRESH_FAILED')
    const freshUser=await request('GET','/user',undefined,refreshed.result.access_token)
    if(!freshUser.ok||freshUser.result?.id!==id)throw new RunnerGuardError('AUTH_REFRESHED_USER_READ_FAILED')
    summary.auth_refresh=true
    const wrong=await request('POST','/token?grant_type=password',{email,password:'Invalid!'+randomBytes(16).toString('hex')})
    const anon=await request('GET','/user')
    const forbidden=await request('GET','/admin/users/'+id,undefined,refreshed.result.access_token)
    if(![400,401,422].includes(wrong.status)||![401,403].includes(anon.status)||![401,403].includes(forbidden.status))
      throw new RunnerGuardError('AUTH_NEGATIVE_AUTHORIZATION_FAILED')
    summary.auth_negative_authorization=true
    const row=JSON.parse(runPsqlScalar(pg.psql,pg.env,"SELECT jsonb_build_object('users',(SELECT count(*) FROM auth.users WHERE id='"+id+"'::uuid),'identities',(SELECT count(*) FROM auth.identities WHERE user_id='"+id+"'::uuid),'sessions',(SELECT count(*) FROM auth.sessions WHERE user_id='"+id+"'::uuid),'refresh',(SELECT count(*) FROM auth.refresh_tokens WHERE user_id::text='"+id+"'))::text;"))
    if(row.users!==1||row.identities<1||row.sessions<1||row.refresh<1)throw new RunnerGuardError('AUTH_SYNTHETIC_PG_READBACK_FAILED')
    summary.auth_synthetic_pg_readback=true
  }finally{
    if(!exited)child.kill('SIGKILL')
    await done
    log=''
  }
  await verifyState()
  if(coreSnapshot(pg,id)!==original)throw new RunnerGuardError('AUTH_HISTORICAL_CORE_ROWS_CHANGED')
  summary.auth_historical_core_rows_unchanged=true
  summary.auth_ledger_catalog_unchanged=true
  summary.auth_runtime_version=AUTH_VERSION
  summary.auth_runtime_asset_sha256=AUTH_ASSET_SHA256
  summary.auth_synthetic_rows_ram_only=true
}
// Historical business comparisons preserve every original column, including
// nulls and duplicates. New columns are not treated as historical data.
// Compare complete post-forward rows separately across Auth activity.
// Only counts and mismatch labels leave RAM, never row values or hashes.
const RECOVERY_BASE_TABLES=Object.freeze([
  'public.shifts','public.shift_registrations','public.shift_staffing_segments',
  'public.self_attendance_events','public.self_attendance_photo_evidence',
  'public.reports','public.report_revisions','public.workforce_payroll_periods',
  'public.workforce_payroll_lines','public.swap_requests'
])
const RECOVERY_RECEIPT_TABLE='private.rc19_swap_operation_receipts'
const RECOVERY_POST_TABLES=Object.freeze([...RECOVERY_BASE_TABLES,RECOVERY_RECEIPT_TABLE])
const RECOVERY_ALLOWED_TABLES=Object.freeze([...RECOVERY_POST_TABLES,...D08_PRIVATE_TABLES])
function safeRecoveryIdentifier(value) {
  if(typeof value!=='string'||!/^[a-z_][a-z0-9_]*$/u.test(value))
    throw new RunnerGuardError('RECOVERY_IDENTIFIER_INVALID')
  return '"'+value+'"'
}
function recoveryTable(table) {
  if(!RECOVERY_ALLOWED_TABLES.includes(table))throw new RunnerGuardError('RECOVERY_TABLE_NOT_ALLOWLISTED')
  return table.split('.').map(safeRecoveryIdentifier).join('.')
}
export function recoveryProjectionSql(table,columns) {
  if(!Array.isArray(columns)||!columns.length||new Set(columns).size!==columns.length)
    throw new RunnerGuardError('RECOVERY_COLUMNS_INVALID')
  const fields=columns.map(safeRecoveryIdentifier).join(',')
  return 'SELECT jsonb_build_object(\'rows\',count(*),\'digest\',encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text COLLATE "C"),\'[]\'::jsonb)::text,\'UTF8\')),\'hex\'))::text FROM (SELECT '+fields+' FROM '+recoveryTable(table)+') t;'
}
function recoveryColumns(pg,table) {
  recoveryTable(table)
  const [schema,name]=table.split('.')
  const sql="SELECT coalesce(jsonb_agg(column_name ORDER BY ordinal_position),'[]'::jsonb)::text FROM information_schema.columns WHERE table_schema='"+schema+"' AND table_name='"+name+"';"
  const cols=JSON.parse(runPsqlScalar(pg.psql,pg.env,sql))
  if(!cols.length)throw new RunnerGuardError('RECOVERY_REQUIRED_TABLE_MISSING')
  cols.forEach(safeRecoveryIdentifier)
  return cols
}
function snapshotRecoveryTables(pg,tables,prior=null) {
  const result={}
  for(const table of tables){
    const available=recoveryColumns(pg,table)
    const columns=prior?prior[table]?.columns:available
    if(!columns?.length||!columns.every(c=>available.includes(c)))
      throw new RunnerGuardError('RECOVERY_ORIGINAL_COLUMN_MISSING')
    const row=JSON.parse(runPsqlScalar(pg.psql,{...pg.env,PGTZ:'UTC'},recoveryProjectionSql(table,columns)))
    if(!Number.isSafeInteger(row.rows)||row.rows<0||!/^[a-f0-9]{64}$/u.test(row.digest))
      throw new RunnerGuardError('RECOVERY_PROJECTION_INVALID')
    result[table]={columns,...row}
  }
  return result
}
export function compareRecoverySnapshots(before,after) {
  const names=Object.keys(before).sort()
  if(!names.length||names.some(name=>!RECOVERY_ALLOWED_TABLES.includes(name))||
    JSON.stringify(names)!==JSON.stringify(Object.keys(after).sort()))
    throw new RunnerGuardError('RECOVERY_SNAPSHOT_SCOPE_MISMATCH')
  const tables=names.map(table=>{
    const a=before[table],b=after[table]
    const valid=x=>Array.isArray(x?.columns)&&x.columns.length>0&&Number.isSafeInteger(x.rows)&&x.rows>=0&&typeof x.digest==='string'&&/^[a-f0-9]{64}$/u.test(x.digest)
    if(!valid(a)||!valid(b))throw new RunnerGuardError('RECOVERY_PROJECTION_INVALID')
    const match=JSON.stringify(a.columns)===JSON.stringify(b.columns)&&a.rows===b.rows&&a.digest===b.digest
    return {table,columns:a.columns.length,before_rows:a.rows,after_rows:b.rows,match,nonempty:a.rows>0}
  })
  return {all_match:tables.every(t=>t.match),nonempty_tables:tables.filter(t=>t.nonempty).length,empty_tables:tables.filter(t=>!t.nonempty).map(t=>t.table),tables}
}
async function exactRecoveryState(staged,pg) {
  const helper=await import(path.join(staged.source,'scripts','rc19-w4-historical-forward-plan.mjs'))
  return JSON.parse(runPsqlScalar(pg.psql,{...pg.env,PGOPTIONS:helper.HISTORICAL_BASELINE_EXACT_PGOPTIONS},helper.HISTORICAL_BASELINE_EXACT_SQL))
}
export function assertPostForwardAuthState(baseline,forward,current=forward,canonicalD08=false,canonical161=false) {
  const auth=['auth_versions_count','auth_versions_sha256','auth_column_count','auth_columns_sha256']
  const ledger=['receipts','latest','full_row_json_sha256','full_row_dims_sha256']
  const profile={d08Canonical:canonicalD08,canonical161}
  if((canonical161&&!canonicalD08)||baseline?.receipts!==117||baseline.auth_versions_count!==85||baseline.auth_column_count!==275||
     forward?.receipts!==117+expectedForwardCount(profile)||forward.latest!==expectedLatestVersion(profile)||
     ![baseline,forward,current].every(state=>state&&[...auth,...ledger].every(key=>key.endsWith('sha256')?/^[a-f0-9]{64}$/u.test(state[key]??''):state[key]!==undefined))||
     !auth.every(key=>baseline[key]===forward[key])||
     ![...auth,...ledger].every(key=>current[key]===forward[key]))
    throw new RunnerGuardError('COMBINED_AUTH_LEDGER_CATALOG_MISMATCH')
}
// Read-only catalog proof; cron remains paused on restored historical data.
function assertCanonical161SchedulerCatalog(pg) {
  const sql = `SELECT (SELECT count(*) FROM pg_catalog.pg_trigger t WHERE t.tgrelid='public.swap_requests'::regclass AND t.tgname='swap_requests_notification_events' AND t.tgenabled='O' AND t.tgfoid='private.emit_swap_notification()'::regprocedure)=1
    AND (SELECT prosecdef FROM pg_catalog.pg_proc WHERE oid='private.emit_swap_notification()'::regprocedure)
    AND NOT has_function_privilege('anon','private.rc19_expire_unapproved_swaps()','EXECUTE')
    AND NOT has_function_privilege('authenticated','private.rc19_expire_unapproved_swaps()','EXECUTE')
    AND NOT has_function_privilege('service_role','private.rc19_expire_unapproved_swaps()','EXECUTE')
    AND has_function_privilege('postgres','private.rc19_expire_unapproved_swaps()','EXECUTE');`
  if(runPsqlScalar(pg.psql,pg.env,sql)!=='t'||runPsqlScalar(pg.psql,pg.env,CRON_JOB_SQL)!=='1')
    throw new RunnerGuardError('CANONICAL_161_SCHEDULER_CATALOG_MISMATCH')
}
async function forwardMain() {
  let opts,ramRoot,pg,passphrase,staged,stage='preflight',receipt
  let keepRam=false,interrupted=false,summary={}
  const interrupt=()=>{interrupted=true;for(const child of activeChildren)child.kill('SIGKILL')}
  process.once('SIGINT',interrupt);process.once('SIGTERM',interrupt)
  try {
    opts=parseForwardArgs(process.argv.slice(2))
    const ready=preflight(opts)
    const d08Sql=opts.d08?stageD08Proposal(opts):null
    if (opts.checkOnly) {
      ramRoot=mkdtempSync('/dev/shm/rc19-owner-forward-preflight-');chmodSync(ramRoot,0o700)
      stageSource(opts,ramRoot,ready.gitDir)
      if(opts.authAsset)stageAuthBinary(opts,ramRoot)
      console.log(JSON.stringify({status:opts.canonical161?'COMBINED_CANONICAL_161_PREFLIGHT_PASS':opts.d08Canonical&&opts.combined?'COMBINED_D08_CANONICAL_PREFLIGHT_PASS':opts.d08Canonical?'D08_CANONICAL_PREFLIGHT_PASS':opts.d08?'D08_PREFLIGHT_PASS':opts.combined?'COMBINED_PREFLIGHT_PASS':opts.authAsset?'AUTH_PREFLIGHT_PASS':'FORWARD_PREFLIGHT_PASS',source_sha:recoverySourceSha(opts),cli_version:ready.cliVersion,archive_count:4,restore_executed:false,production_connected:false}))
      return
    }
    passphrase=process.env.BACKUP_ENC_PASSPHRASE ?? ''
    delete process.env.BACKUP_ENC_PASSPHRASE
    if(passphrase.length<16)throw new RunnerGuardError('EXISTING_PASSPHRASE_REQUIRED')
    ramRoot=mkdtempSync('/dev/shm/rc19-owner-forward-');chmodSync(ramRoot,0o700)
    stage='pinned_source_snapshot'
    staged=stageSource(opts,ramRoot,ready.gitDir)
    stage='auth_binary_preflight'
    const authBinary=opts.authAsset?stageAuthBinary(opts,ramRoot):null
    stage='local_postgres_start'
    pg=startLocalPg(ramRoot)
    const archives=verifyArchivePins(opts.dir)
    const decrypt=async(i,extra={})=>{
      if(interrupted)throw new RunnerGuardError('VERIFICATION_INTERRUPTED')
      return streamDecryptGpgToPsql({gpgFile:archives[i].file,expectedSha256:archives[i].sha256,passphrase,
        gpgBin:'gpg',gzipBin:'gzip',psqlBin:pg.psql,psqlEnv:pg.env,...extra})
    }
    stage='roles_extensions_restore';await decrypt(0)
    stage='database_baseline_restore';await decrypt(1,{idempotentSchemas:true})
    stage='acl_event_trigger_restore';await decrypt(2)
    passphrase=null
    stage='mark_disposable_database'
    runPsqlScalar(pg.psql,pg.env,"COMMENT ON DATABASE rc19_w4_archive_forward IS 'RC19_W4_DISPOSABLE_PG17_REHEARSAL_ONLY';")
    stage='exact_baseline_readback'
    await readExactBaseline(staged,pg,summary)
    if(opts.authAsset&&!opts.combined){
      stage='auth_specific_runtime'
      await runAuthRehearsal(staged,pg,ramRoot,summary,authBinary)
      if(interrupted)throw new RunnerGuardError('VERIFICATION_INTERRUPTED')
      receipt={status:'SCOPED_HISTORICAL_AUTH_PASS',stage:'complete',...summary}
      return
    }
    let businessBefore,authBefore,exactBefore
    if(opts.combined||opts.d08Canonical){
      stage='combined_historical_business_snapshot'
      businessBefore=snapshotRecoveryTables(pg,RECOVERY_BASE_TABLES)
      authBefore=coreSnapshot(pg)
      exactBefore=await exactRecoveryState(staged,pg)
    }
    stage='local_cron_prerequisite'
    summary.local_cron=prepareLocalCron(pg)
    const password=enablePrivateCli(pg)
    if(interrupted)throw new RunnerGuardError('VERIFICATION_INTERRUPTED')
    stage='historical_dry_run'
    summary.dry_run=await runForwardCli(opts,staged,pg,password,false)
    if(summary.dry_run.mode!=='dry-run'||interrupted)throw new RunnerGuardError('DRY_RUN_NOT_VERIFIED')
    stage='historical_forward_execute'
    summary.forward=await runForwardCli(opts,staged,pg,password,true)
    if(summary.forward.mode!=='execute'||interrupted)throw new RunnerGuardError('FORWARD_EXECUTION_NOT_VERIFIED')
    stage='post_forward_independent_readback'
    const count=Number(runPsqlScalar(pg.psql,pg.env,'SELECT count(*) FROM supabase_migrations.schema_migrations;'))
    const latest=runPsqlScalar(pg.psql,pg.env,'SELECT max(version) FROM supabase_migrations.schema_migrations;')
    if(count!==117+expectedForwardCount(opts)||latest!==expectedLatestVersion(opts))throw new RunnerGuardError('FORWARD_POST_LEDGER_MISMATCH')
    summary.post_receipts=count;summary.latest=latest
    readPausedCron(pg)
    summary.expiry_job_registered_exactly_once=runPsqlScalar(pg.psql,pg.env,CRON_JOB_SQL)==='1'
    if(!summary.expiry_job_registered_exactly_once)throw new RunnerGuardError('LOCAL_CRON_EXPIRY_JOB_READBACK_FAILED')
    if(opts.canonical161)assertCanonical161SchedulerCatalog(pg)
    if(opts.combined){
      stage='combined_post_forward_business_snapshot'
      const exactAfter=await exactRecoveryState(staged,pg)
      assertPostForwardAuthState(exactBefore,exactAfter,exactAfter,opts.d08Canonical,opts.canonical161)
      if(coreSnapshot(pg)!==authBefore)throw new RunnerGuardError('COMBINED_MIGRATION_CHANGED_HISTORICAL_AUTH_ROWS')
      summary.forward_auth_core_rows_unchanged=true
      summary.business_forward=compareRecoverySnapshots(businessBefore,snapshotRecoveryTables(pg,RECOVERY_BASE_TABLES,businessBefore))
      const postTables=opts.d08Canonical?[...new Set([...RECOVERY_POST_TABLES,...D08_PRIVATE_TABLES])]:RECOVERY_POST_TABLES
      if(opts.d08Canonical){
        assertD08FinalCatalog(d08Catalog(pg))
        if(summary.forward.exact_forward_statement_receipts_verified!==true||summary.business_forward.nonempty_tables<1)throw new RunnerGuardError('D08_CANONICAL_FORWARD_PARITY_MISMATCH')
        summary.d08_canonical={status:'SCOPED_CANONICAL_CLI_PASS',version:D08_CANONICAL_VERSION,sha256:D08_PROPOSAL_SHA256,
          historical_receipts:count,exact_statement_receipt_verified:true,rpc_acl_verified:true,auth_core_rows_unchanged:true,
          business_forward:summary.business_forward,full_D08:false,full_06_03:false,production_authorized:false}
      }
      const afterMigration=snapshotRecoveryTables(pg,postTables)
      stage='combined_post_forward_auth_runtime'
      const verify=async()=>assertPostForwardAuthState(exactBefore,exactAfter,await exactRecoveryState(staged,pg),opts.d08Canonical,opts.canonical161)
      await runAuthRehearsal(staged,pg,ramRoot,summary,authBinary,verify)
      if(interrupted)throw new RunnerGuardError('VERIFICATION_INTERRUPTED')
      summary.post_forward_auth_runtime_pass=true
      stage='combined_post_auth_business_snapshot'
      summary.business_after_auth=compareRecoverySnapshots(afterMigration,snapshotRecoveryTables(pg,postTables))
      if(opts.d08Canonical)assertD08FinalCatalog(d08Catalog(pg))
      if(opts.canonical161){
        assertCanonical161SchedulerCatalog(pg)
        summary.canonical161_scheduler_catalog_verified=true
        summary.canonical161_scheduler_execution_on_historical_data=false
      }
      readPausedCron(pg)
      if(runPsqlScalar(pg.psql,pg.env,CRON_JOB_SQL)!=='1')throw new RunnerGuardError('LOCAL_CRON_EXPIRY_JOB_READBACK_FAILED')
      if(!summary.business_forward.all_match||!summary.business_after_auth.all_match)throw new RunnerGuardError('COMBINED_BUSINESS_PRESERVATION_MISMATCH')
      receipt={status:'SCOPED_COMBINED_POST_FORWARD_AUTH_PASS',stage:'complete',...summary}
    }else if(opts.d08Canonical){
      stage='d08_canonical_cli_catalog_and_business_readback'
      const exactAfter=await exactRecoveryState(staged,pg)
      assertPostForwardAuthState(exactBefore,exactAfter,exactAfter,true)
      if(coreSnapshot(pg)!==authBefore)throw new RunnerGuardError('COMBINED_MIGRATION_CHANGED_HISTORICAL_AUTH_ROWS')
      const parity=compareRecoverySnapshots(businessBefore,snapshotRecoveryTables(pg,RECOVERY_BASE_TABLES,businessBefore))
      assertD08FinalCatalog(d08Catalog(pg))
      if(!parity.all_match||parity.nonempty_tables<1||summary.forward.exact_forward_statement_receipts_verified!==true)
        throw new RunnerGuardError('D08_CANONICAL_FORWARD_PARITY_MISMATCH')
      summary.d08_canonical={status:'SCOPED_CANONICAL_CLI_PASS',version:D08_CANONICAL_VERSION,sha256:D08_PROPOSAL_SHA256,
        historical_receipts:count,exact_statement_receipt_verified:true,rpc_acl_verified:true,auth_core_rows_unchanged:true,
        business_forward:parity,full_D08:false,full_06_03:false,production_authorized:false}
      receipt={status:'SCOPED_HISTORICAL_D08_CANONICAL_PASS',stage:'complete',...summary}
    }else if(opts.d08){
      stage='d08_historical_proposal_rollback_and_retry'
      await rehearseD08Proposal(staged,pg,d08Sql,summary)
      if(interrupted)throw new RunnerGuardError('VERIFICATION_INTERRUPTED')
      receipt={status:'SCOPED_HISTORICAL_D08_PROPOSAL_PASS',stage:'complete',...summary}
    }else receipt={status:'SCOPED_HISTORICAL_FORWARD_PASS',stage:'complete',...summary}
  }catch(error){
    keepRam=error.keepRam===true
    receipt={status:'FAIL',stage,...summary,diagnostic_code:interrupted?'VERIFICATION_INTERRUPTED':error instanceof RunnerGuardError?error.code:'LOCAL_FORWARD_EXECUTION_FAILED',
      ...(error.sqlstate?{sqlstate:error.sqlstate}:{}),...(error.guardCode?{guard_code:error.guardCode}:{}),...(error.lastReportedApplyingVersion?{last_reported_applying_version:error.lastReportedApplyingVersion}:{}),...(error.baselineField?{baseline_field:error.baselineField}:{})}
    if(pg){try{receipt.observed_receipts=Number(runPsqlScalar(pg.psql,pg.env,'SELECT count(*) FROM supabase_migrations.schema_migrations;'))}catch{/* partial failure */}}
    if(pg&&staged&&stage==='historical_forward_execute'){
      try {
        const plan=JSON.parse(readFileSync(path.join(staged.source,'docs/rc19/W4_HISTORICAL_UPGRADE_INVENTORY.json'),'utf8'))
        const versions=JSON.parse(runPsqlScalar(pg.psql,pg.env,"SELECT coalesce(jsonb_agg(version ORDER BY version COLLATE \"C\"),'[]'::jsonb)::text FROM supabase_migrations.schema_migrations;"))
        receipt.forward_ledger=describeForwardLedger(plan,versions)
        if(receipt.forward_ledger.ordered_prefix_verified&&receipt.forward_ledger.first_missing_version)
          receipt.migration_version=receipt.forward_ledger.first_missing_version
      } catch { receipt.forward_ledger_unavailable=true }
    }
  }finally{
    process.removeListener('SIGINT',interrupt);process.removeListener('SIGTERM',interrupt)
    passphrase=null
    const stopped=pg?pg.stop():!keepRam
    if(ramRoot&&stopped)rmSync(ramRoot,{recursive:true,force:true})
    if(receipt){
      Object.assign(receipt,{schema:opts?.canonical161?'rc19-owner-combined-canonical-161-recovery-rehearsal/v1':opts?.d08Canonical&&opts?.combined?'rc19-owner-combined-d08-canonical-recovery-rehearsal/v1':opts?.d08Canonical?'rc19-owner-d08-historical-canonical-rehearsal/v1':opts?.d08?'rc19-owner-d08-historical-proposal-rehearsal/v1':opts?.combined?'rc19-owner-combined-recovery-rehearsal/v1':opts?.authAsset?'rc19-owner-archive-auth-rehearsal/v1':'rc19-owner-archive-forward-rehearsal/v1',source_sha:recoverySourceSha(opts),generated_at_utc:new Date().toISOString(),
        target:opts?.canonical161?'LOCAL_RAM_PG17_COMBINED_CANONICAL_161':opts?.d08Canonical&&opts?.combined?'LOCAL_RAM_PG17_COMBINED_D08_CANONICAL':opts?.d08Canonical?'LOCAL_RAM_PG17_D08_CANONICAL':opts?.d08?'LOCAL_RAM_PG17_D08_PROPOSAL':opts?.combined?'LOCAL_RAM_PG17_COMBINED_RECOVERY':opts?.authAsset?'LOCAL_RAM_PG17_AUTH_ONLY':'LOCAL_RAM_PG17_FORWARD_ONLY',ram_drill_cleaned:Boolean(stopped&&(!ramRoot||!existsSync(ramRoot))),
        backup_executed:false,production_connected:false,storage_restore_repeated:false,credentials_included:false,
        managed_auth_runtime_compatibility:receipt.status==='SCOPED_COMBINED_POST_FORWARD_AUTH_PASS'&&stopped?'SCOPED_POST_FORWARD_AUTH_PASS':receipt.status==='SCOPED_HISTORICAL_AUTH_PASS'&&stopped?'SCOPED_HISTORICAL_BASELINE_AUTH_PASS':'NOT_VERIFIED',...(opts?.authAsset?{application_forward_repeated:opts.combined&&receipt.forward?.mode==='execute',post_forward_auth_verified:opts.combined&&receipt.post_forward_auth_runtime_pass===true&&stopped,full_business_recovery_verified:false,application_rollback_runtime_verified:false}:{}),full_recovery_gate_pass:false,full_05_20:false,full_rollback_pass:false})
      if(!receipt.ram_drill_cleaned){receipt.status='FAIL';receipt.diagnostic_code='LOCAL_POSTGRES_STOP_FAILED_RAM_RETAINED';receipt.managed_auth_runtime_compatibility='NOT_VERIFIED';if(opts?.authAsset)receipt.post_forward_auth_verified=false}
      if(opts?.authAsset)receipt.auth_synthetic_rows_discarded_with_ram=receipt.ram_drill_cleaned&&receipt.auth_synthetic_rows_ram_only===true
      if(opts&&!opts.checkOnly)writeFileSync(opts.receipt,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600})
      const {auth_column_digests, ...consoleReceipt}=receipt
      console.log(JSON.stringify({...consoleReceipt,...(auth_column_digests?{auth_column_digests_saved:auth_column_digests.length}: {})}))
      if(!['SCOPED_HISTORICAL_FORWARD_PASS','SCOPED_HISTORICAL_AUTH_PASS','SCOPED_COMBINED_POST_FORWARD_AUTH_PASS','SCOPED_HISTORICAL_D08_PROPOSAL_PASS','SCOPED_HISTORICAL_D08_CANONICAL_PASS'].includes(receipt.status))process.exitCode=1
    }
  }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await forwardMain()
