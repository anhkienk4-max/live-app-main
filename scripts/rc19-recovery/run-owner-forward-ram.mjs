#!/usr/bin/env node
/** Local forward-only rehearsal derived from the immutable, previously verified 03-Dec archive verifier.
 * No dump, upload, Production connection or source-parity claim.
 * Compatibility helpers derived from Owner pipeline SHA256
 * f1ef4bb9dde38ea4a9c5b0f0aa010f9863336a67ac8354ef22e9cbacfc8d3609.
 */
import { execFileSync, spawn as nodeSpawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  rmSync, statfsSync, writeFileSync, readdirSync, statSync } from 'node:fs'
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


function qIdent(ident) {
  return `"${String(ident).replace(/"/g, '""')}"`
}

function qLit(val) {
  return `'${String(val).replace(/'/g, "''")}'`
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}


function runPsqlScalar(psqlBin, env, sql) {
  return execFileSync(psqlBin, ['-X', '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql], {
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

async function decryptGpgGzipToText({ gpgFile, expectedSha256, passphrase, gpgBin, gzipBin }) {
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
    const gpgErr = []
    const gunzipErr = []
    const outChunks = []
    gpgProc.stderr.on('data', (c) => gpgErr.push(c))
    gunzipProc.stderr.on('data', (c) => gunzipErr.push(c))
    gunzipProc.stdout.on('data', (c) => outChunks.push(c))
    gpgProc.stdio[3].end(`${passphrase}\n`)

    await finishProcesses([pipeline(gpgProc.stdout, gunzipProc.stdin), waitForExit(gpgProc, 'GPG_DECRYPT_TEXT', gpgErr), waitForExit(gunzipProc, 'GUNZIP_TEXT', gunzipErr)], [gpgProc, gunzipProc])
    return Buffer.concat(outChunks).toString('utf8')
  } finally {
    rmSync(gpgHome, { recursive: true, force: true })
  }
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


function collectFilesRecursive(dir, baseDir = dir) {
  const entries = readdirSync(dir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursive(full, baseDir))
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/')
      const buf = readFileSync(full)
      files.push({
        relative_path: rel,
        size_bytes: buf.byteLength,
        sha256: createHash('sha256').update(buf).digest('hex'),
      })
    }
  }
  files.sort((a, b) => a.relative_path.localeCompare(b.relative_path))
  return files
}


function queryRestoredMetadataGroups(psqlBin, pgEnv) {
  const raw = runPsqlScalar(
    psqlBin,
    pgEnv,
    `SELECT jsonb_build_object(
      'default_acl_groups', (
        SELECT coalesce(jsonb_agg(grp ORDER BY grp), '[]'::jsonb) FROM (
          SELECT DISTINCT
            pg_get_userbyid(d.defaclrole) || ' | ' || coalesce(n.nspname, '<global>') || ' | ' ||
            CASE d.defaclobjtype
              WHEN 'r' THEN 'TABLES'
              WHEN 'S' THEN 'SEQUENCES'
              WHEN 'f' THEN 'FUNCTIONS'
              WHEN 'T' THEN 'TYPES'
              WHEN 'n' THEN 'SCHEMAS'
              ELSE d.defaclobjtype::text
            END AS grp
          FROM pg_default_acl d
          LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
        ) q
      ),
      'event_triggers', (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
          'name', et.evtname,
          'event', et.evtevent,
          'enabled', et.evtenabled::text,
          'owner', pg_get_userbyid(et.evtowner),
          'func_schema', n.nspname,
          'func_name', p.proname
        ) ORDER BY et.evtname), '[]'::jsonb)
        FROM pg_event_trigger et
        JOIN pg_proc p ON p.oid = et.evtfoid
        JOIN pg_namespace n ON n.oid = p.pronamespace
      )
    )::text;`,
  )
  return JSON.parse(raw)
}

export function parseExpectedMetadataFromPostSql(postSqlText) {
  const defaultAclSet = new Set()
  const aclRe = /ALTER DEFAULT PRIVILEGES FOR ROLE "([^"]+)"(?:\s+IN SCHEMA "([^"]+)")?\s+GRANT\s+[A-Z ]+\s+ON\s+(TABLES|SEQUENCES|FUNCTIONS|TYPES|SCHEMAS)\s+TO\b/g
  let m
  while ((m = aclRe.exec(postSqlText)) !== null) {
    defaultAclSet.add(`${m[1]} | ${m[2] ?? '<global>'} | ${m[3]}`)
  }

  const eventTriggerMap = new Map()
  const etRe = /CREATE EVENT TRIGGER "([^"]+)" ON (\S+)(?:\s+WHEN TAG IN \([^)]+\))?\s+EXECUTE FUNCTION "([^"]+)"\."([^"]+)"\(\)/g
  while ((m = etRe.exec(postSqlText)) !== null) {
    eventTriggerMap.set(m[1], {
      name: m[1],
      event: m[2],
      func_schema: m[3],
      func_name: m[4],
    })
  }
  return {
    default_acl_groups: [...defaultAclSet].sort(),
    event_triggers: [...eventTriggerMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
  }
}

export function reconcileMetadataParity({
  expectedDefaultAclGroups,
  restoredDefaultAclGroups,
  expectedEventTriggers,
  restoredEventTriggers,
}) {
  const managedAclSet = new Set(SUPABASE_MANAGED_DEFAULT_ACL_GROUPS)
  const managedEtSet = new Set(SUPABASE_MANAGED_EVENT_TRIGGERS)

  const expectedAcl = [...new Set(expectedDefaultAclGroups ?? [])].sort()
  const restoredAcl = [...new Set(restoredDefaultAclGroups ?? [])].sort()
  const restoredAclSet = new Set(restoredAcl)

  const missingAcl = expectedAcl.filter((g) => !restoredAclSet.has(g))
  const classifiedManagedAclDiffs = missingAcl.filter((g) => managedAclSet.has(g))
  const unclassifiedAclDiffs = missingAcl.filter((g) => !managedAclSet.has(g))

  const expectedEtNames = [...new Set((expectedEventTriggers ?? []).map((e) => (typeof e === 'string' ? e : e.name)))].sort()
  const restoredEtList = restoredEventTriggers ?? []
  const restoredEtSet = new Set(restoredEtList.map((e) => (typeof e === 'string' ? e : e.name)))

  const missingEt = expectedEtNames.filter((name) => !restoredEtSet.has(name))
  const classifiedManagedEtDiffs = missingEt.filter((name) => managedEtSet.has(name))
  const unclassifiedEtDiffs = missingEt.filter((name) => !managedEtSet.has(name))

  const ensureRlsExpected = expectedEtNames.includes('ensure_rls')
  const ensureRlsRestored = restoredEtList.find((e) => (typeof e === 'string' ? e : e.name) === 'ensure_rls')
  const ensureRlsOk = !ensureRlsExpected || (Boolean(ensureRlsRestored) && (typeof ensureRlsRestored === 'string' || ensureRlsRestored.enabled !== 'D'))

  const ok = unclassifiedAclDiffs.length === 0 && unclassifiedEtDiffs.length === 0 && ensureRlsOk

  return {
    ok,
    application_restorable_parity: ok,
    default_acl_summary: {
      expected_total_groups: expectedAcl.length,
      restored_local_groups: restoredAcl.length,
      application_restorable_groups_restored: restoredAcl,
      classified_supabase_managed_omitted_count: classifiedManagedAclDiffs.length,
      classified_supabase_managed_omitted_groups: classifiedManagedAclDiffs,
      unclassified_missing_groups: unclassifiedAclDiffs,
    },
    event_trigger_summary: {
      expected_total_triggers: expectedEtNames.length,
      restored_local_triggers: restoredEtList,
      ensure_rls_verified: ensureRlsOk,
      classified_supabase_managed_omitted_count: classifiedManagedEtDiffs.length,
      classified_supabase_managed_omitted_triggers: classifiedManagedEtDiffs,
      unclassified_missing_triggers: unclassifiedEtDiffs,
    },
    local_restore_scope_limitation:
      'Vanilla PostgreSQL 17.11 restores all 15 application-restorable default ACL groups (postgres/supabase_admin/supabase_auth_admin across public, private, storage, auth, extensions) and application event trigger ensure_rls (public.rls_auto_enable). The 12 Supabase-managed default ACL groups (cron, graphql, graphql_public, realtime) and 6 Supabase-managed event triggers (graphql, pg_cron, pg_net, pgrst_*_watch) require Supabase-managed infrastructure and are NEVER fabricated into local PG.',
    compatible_supabase_restore_procedure: COMPATIBLE_SUPABASE_RESTORE_PROCEDURE,
  }
}

function captureFullCatalogAndRowCounts(psqlBin, pgEnv, { expectReceipts, expectLatest }) {
  const identityRaw = runPsqlScalar(
    psqlBin,
    pgEnv,
    `SELECT jsonb_build_object(
      'current_database', current_database(),
      'current_user', current_user,
      'server_version_num', current_setting('server_version_num')::int,
      'database_size_bytes', pg_database_size(current_database()),
      'receipts_count', (SELECT count(*) FROM supabase_migrations.schema_migrations),
      'latest_receipt', (SELECT max(version) FROM supabase_migrations.schema_migrations),
      'empty_statement_receipts', (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE coalesce(array_length(statements, 1), 0) = 0),
      'full_row_md5', (
        SELECT md5(string_agg(version || '|' || coalesce(name, '') || '|' || coalesce(array_to_string(statements, E'\\n'), ''), E'\\n' ORDER BY version))
        FROM supabase_migrations.schema_migrations
      )
    )::text;`,
  )
  const identity = JSON.parse(identityRaw)
  if (Number(identity.receipts_count) !== expectReceipts || identity.latest_receipt !== expectLatest) {
    throw new RunnerGuardError(
      'BASELINE_RECEIPT_MISMATCH',
      `Expected ${expectReceipts} receipts ending ${expectLatest}, got ${identity.receipts_count} (${identity.latest_receipt})`,
    )
  }

  const tablesJsonRaw = runPsqlScalar(
    psqlBin,
    pgEnv,
    `SELECT coalesce(jsonb_agg(jsonb_build_object('schema', n.nspname, 'table', c.relname) ORDER BY n.nspname, c.relname), '[]'::jsonb)::text
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = ANY(ARRAY['auth','public','private','storage','supabase_migrations'])
       AND c.relkind = 'r';`,
  )
  const tables = JSON.parse(tablesJsonRaw)

  let rowCounts = {}
  if (tables.length > 0) {
    const unionParts = tables.map(
      (t) => `SELECT ${qLit(`${t.schema}.${t.table}`)} AS tbl, count(*)::bigint AS cnt FROM ${qIdent(t.schema)}.${qIdent(t.table)}`,
    )
    const countSql = `SELECT coalesce(jsonb_object_agg(tbl, cnt), '{}'::jsonb)::text FROM (${unionParts.join(' UNION ALL ')}) sub;`
    rowCounts = JSON.parse(runPsqlScalar(psqlBin, pgEnv, countSql))
  }

  const catalogRaw = runPsqlScalar(
    psqlBin,
    pgEnv,
    `SELECT jsonb_build_object(
      'schemas', (SELECT count(*) FROM pg_namespace WHERE nspname = ANY(ARRAY['auth','public','private','storage','supabase_migrations'])),
      'tables', (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('auth','public','private','storage','supabase_migrations') AND c.relkind IN ('r','p')),
      'constraints', (SELECT count(*) FROM pg_constraint con JOIN pg_namespace n ON n.oid=con.connamespace WHERE n.nspname IN ('auth','public','private','storage','supabase_migrations')),
      'unvalidated_constraints', (SELECT count(*) FROM pg_constraint con JOIN pg_namespace n ON n.oid=con.connamespace WHERE n.nspname IN ('auth','public','private','storage','supabase_migrations') AND NOT con.convalidated),
      'indexes', (SELECT count(*) FROM pg_indexes WHERE schemaname IN ('auth','public','private','storage','supabase_migrations')),
      'functions', (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('auth','public','private','storage','supabase_migrations')),
      'triggers', (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE NOT t.tgisinternal AND n.nspname IN ('auth','public','private','storage','supabase_migrations')),
      'policies', (SELECT count(*) FROM pg_policies WHERE schemaname IN ('auth','public','private','storage')),
      'roles_non_system', (SELECT count(*) FROM pg_roles WHERE rolname NOT LIKE 'pg\\_%' ESCAPE '\\'),
      'role_memberships', (SELECT count(*) FROM pg_auth_members),
      'default_acl', (SELECT count(*) FROM pg_default_acl),
      'event_triggers', (SELECT count(*) FROM pg_event_trigger)
    )::text;`,
  )
  const catalogCounts = JSON.parse(catalogRaw)

  let storageObjectsMetadata = []
  if (tables.some((t) => t.schema === 'storage' && t.table === 'objects')) {
    const hasBuckets = tables.some((t) => t.schema === 'storage' && t.table === 'buckets')
    const metaSql = hasBuckets
      ? `SELECT coalesce(jsonb_agg(jsonb_build_object(
           'bucket_id', o.bucket_id,
           'name', o.name,
           'relative_path', o.bucket_id || '/' || ltrim(o.name, '/'),
           'bucket_public', coalesce(b.public, false),
           'metadata_size_bytes', CASE WHEN (o.metadata->>'size') ~ '^[0-9]+$' THEN (o.metadata->>'size')::bigint ELSE NULL END,
           'mimetype', o.metadata->>'mimetype'
         ) ORDER BY o.bucket_id, o.name), '[]'::jsonb)::text
         FROM storage.objects o
         LEFT JOIN storage.buckets b ON b.id = o.bucket_id;`
      : `SELECT coalesce(jsonb_agg(jsonb_build_object(
           'bucket_id', o.bucket_id,
           'name', o.name,
           'relative_path', o.bucket_id || '/' || ltrim(o.name, '/'),
           'bucket_public', null,
           'metadata_size_bytes', CASE WHEN (o.metadata->>'size') ~ '^[0-9]+$' THEN (o.metadata->>'size')::bigint ELSE NULL END,
           'mimetype', o.metadata->>'mimetype'
         ) ORDER BY o.bucket_id, o.name), '[]'::jsonb)::text
         FROM storage.objects o;`
    storageObjectsMetadata = JSON.parse(runPsqlScalar(psqlBin, pgEnv, metaSql))
  }

  return { identity, rowCounts, catalogCounts, storageObjectsMetadata }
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
    writeFileSync(path.join(data, 'postgresql.auto.conf'), `listen_addresses = '127.0.0.1'\nport = ${port}\nunix_socket_directories = '${socket}'\nmax_connections = 10\nfsync = off\nsynchronous_commit = off\n`, { mode: 0o600 })
    invoke('pg_ctl', ['-D', data, '-l', path.join(ramRoot, 'postgres.log'), '-w', 'start'])
    started = true
    invoke('createdb', ['rc19_w4_archive_forward'])
    return { env: { ...env, PGDATABASE: 'rc19_w4_archive_forward' }, psql: path.join(bin, 'psql'), stop, data, port }
  } catch {
    if (!stop()) { const error = new RunnerGuardError('LOCAL_POSTGRES_STOP_FAILED_RAM_RETAINED'); error.keepRam = true; throw error }
    throw new RunnerGuardError('LOCAL_POSTGRES_START_FAILED')
  }
}

// Reject links, traversal, unexpected files, duplicate entries and oversized members
// before any member is written. All file output is inside private RAM tmpfs.
export const SAFE_TAR_EXTRACT = `import sys,tarfile,os,json
root=sys.argv[1]
expected=json.loads(sys.argv[2])
seen=set()
try:
 with tarfile.open(fileobj=sys.stdin.buffer,mode='r|gz') as archive:
  for item in archive:
   name=item.name
   if name.startswith('./'): name=name[2:]
   if name not in expected or name in seen or not item.isfile() or item.size != expected[name]: raise ValueError('MEMBER_REJECTED')
   if name.startswith('/') or any(x in ('','..','.') for x in name.split('/')): raise ValueError('PATH_REJECTED')
   target=os.path.join(root,*name.split('/'))
   os.makedirs(os.path.dirname(target),mode=0o700,exist_ok=True)
   fd=os.open(target,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
   with os.fdopen(fd,'wb') as output, archive.extractfile(item) as source:
    while True:
     chunk=source.read(65536)
     if not chunk: break
     output.write(chunk)
   seen.add(name)
 if seen != set(expected): raise ValueError('MISSING_MEMBER')
except Exception:
 print('STORAGE_MEMBER_VALIDATION_FAILED',file=sys.stderr)
 sys.exit(1)
`

export function storageExpectations(metadata) {
  const expected = Object.create(null)
  for (const item of metadata) {
    const key = item.relative_path
    if (!key || key.startsWith('/') || key.includes('\\') || key.split('/').some((x) => !x || x === '.' || x === '..') || key in expected ||
        !Number.isSafeInteger(item.metadata_size_bytes) || item.metadata_size_bytes < 0) throw new RunnerGuardError('STORAGE_METADATA_INVALID')
    expected[key] = item.metadata_size_bytes
  }
  return expected
}

async function extractStorage(archive, passphrase, destination, metadata, ramRoot) {
  const expected = storageExpectations(metadata)
  mkdirSync(destination, { mode: 0o700 })
  const home = path.join(ramRoot, 'storage-gpg')
  mkdirSync(home, { mode: 0o700 })
  const gpg = spawn('gpg', ['--homedir', home, '--batch', '--pinentry-mode', 'loopback', '--passphrase-fd', '3', '--decrypt', archive.file], { stdio: ['ignore', 'pipe', 'pipe', 'pipe'] })
  const unpack = spawn('python3', ['-c', SAFE_TAR_EXTRACT, destination, JSON.stringify(expected)], { stdio: ['pipe', 'ignore', 'pipe'] })
  const gpgErr = [], tarErr = []
  gpg.stderr.on('data', (c) => gpgErr.push(c))
  unpack.stderr.on('data', (c) => tarErr.push(c))
  gpg.stdio[3].end(`${passphrase}\n`)
  const operations = [pipeline(gpg.stdout, unpack.stdin), waitForExit(gpg, 'GPG_STORAGE', gpgErr), waitForExit(unpack, 'STORAGE_EXTRACTION', tarErr)]
  try { await Promise.all(operations) }
  catch (error) {
    gpg.kill('SIGKILL'); unpack.kill('SIGKILL')
    await Promise.allSettled(operations)
    throw error
  }
  const objects = collectFilesRecursive(destination)
  if (objects.length !== metadata.length) throw new RunnerGuardError('STORAGE_COUNT_MISMATCH')
  return { objects: objects.length, bytes: objects.reduce((sum, o) => sum + o.size_bytes, 0), path_and_size_match: true,
    archive_gpg_verified: true, source_object_sha256_parity: null }
}

export function classifyRestore(inventory, metadata, storage) {
  const id = inventory.identity
  const ok = Number(id.receipts_count) === 117 && id.latest_receipt === '20261111200000' &&
    Number(id.server_version_num) >= 170000 && Number(id.server_version_num) < 180000 &&
    inventory.catalogCounts.tables === 115 && Object.keys(inventory.rowCounts).length === 115 && metadata.ok &&
    storage.objects === 3 && storage.bytes === 5592302 && storage.path_and_size_match
  return { status: ok ? 'SCOPED_ARCHIVE_RESTORE_PASS' : 'FAIL',
    source_snapshot_parity: 'NOT_PROVEN_ORIGINAL_SOURCE_INVENTORY_NOT_RETAINED',
    full_recovery_gate_pass: false, full_historical_upgrade_pass: false, full_rollback_pass: false }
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


const SOURCE_SHA = '92488c6cf6a2b55f11512f08ee50373530c05097'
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
  'scripts/rc19-c4-migration-rehearsal/evidence/w4-final-integration-20261118/disposable-pg17-rehearsal.json',
]
export function parseForwardArgs(args) {
  const prefixes = ['--repo-dir=', '--archive-dir=', '--receipt-out=', '--cli=']
  const checkOnly = args.includes('--check-only')
  const values = args.filter(a => a !== '--check-only')
  if (args.length !== values.length + Number(checkOnly) || values.length !== prefixes.length ||
      prefixes.some(p => values.filter(a => a.startsWith(p) && a.length > p.length).length !== 1)) {
    throw new RunnerGuardError('FORWARD_EXPLICIT_ARGUMENTS_REQUIRED')
  }
  const get = key => path.resolve(values.find(a => a.startsWith(key)).slice(key.length))
  const archive = parseVerificationArgs(['--archive-dir=' + get('--archive-dir='), '--receipt-out=' + get('--receipt-out=')])
  return {...archive, repo: get('--repo-dir='), cli: get('--cli='), checkOnly}
}
function gitRead(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], {encoding:'utf8', stdio:['ignore','pipe','pipe']}).trim()
}
function preflight(opts) {
  verifyArchivePins(opts.dir)
  requireRam()
  if (!lstatSync(opts.cli).isFile() || lstatSync(opts.cli).isSymbolicLink()) throw new RunnerGuardError('PINNED_CLI_FILE_REQUIRED')
  const cliVersion = execFileSync(opts.cli, ['--version'], {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim().split(/\r?\n/)[0]
  if (cliVersion !== '3.2.0') throw new RunnerGuardError('CLI_3_2_0_REQUIRED')
  const help = execFileSync(opts.cli, ['db','push','--help'], {encoding:'utf8',stdio:['ignore','pipe','pipe']})
  for (const flag of ['--remote','--skip-vault','--dry-run','--workdir']) {
    if (!help.includes(flag)) throw new RunnerGuardError('CLI_REQUIRED_FLAG_MISSING')
  }
  if (gitRead(opts.repo, ['rev-parse', '--is-inside-work-tree']) !== 'true') throw new RunnerGuardError('SOURCE_REPO_REQUIRED')
  for (const sha of [SOURCE_SHA, RETAINED_SHA]) gitRead(opts.repo, ['cat-file','-e',sha+'^{commit}'])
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
  const tar = execFileSync('git',['--git-dir='+gitDir,'archive','--format=tar',SOURCE_SHA,...SOURCE_PATHS],
    {env, maxBuffer:100*1024*1024,stdio:['ignore','pipe','pipe']})
  execFileSync('tar',['-xf','-','-C',source],{input:tar,env,stdio:['pipe','pipe','pipe']})
  execFileSync(process.execPath,[path.join(source,'scripts','verify-rc19-w4-historical-upgrade-inventory.mjs')],
    {cwd:source,env,stdio:['ignore','pipe','pipe']})
  return {source,env}
}
export function forwardCliArgs(source, cli, pg, execute) {
  if (!Number.isInteger(pg.port) || pg.port < 20000 || pg.port >= 50000 || pg.env.PGDATABASE !== 'rc19_w4_archive_forward') throw new RunnerGuardError('FORWARD_PRIVATE_TARGET_REQUIRED')
  return [path.join(source,'scripts','rc19-c4-migration-rehearsal','run-production-supabase-cli-migrations.mjs'),
    '--target=local-disposable','--historical-full-plan','--require-cli-version=3.2.0',
    '--supabase-bin='+cli,'--psql-bin='+pg.psql,'--expect-baseline-count=117',
    ...(execute ? ['--execute','--confirm-target=LOCAL_DISPOSABLE'] : [])]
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
export function summarizeForwardProcess(raw, exitCode) {
  let result
  try { result = JSON.parse(raw.stdout) } catch { result = null }
  if (exitCode === 0 && result?.ok === true) {
    if (result.target_mode !== 'local-disposable' || result.cli_version !== '3.2.0' ||
        result.historical_exact_baseline?.full_row_and_array_bounds_match !== true ||
        result.historical_exact_baseline?.auth_metadata_match !== true ||
        result.baseline_receipts_count !== 117 || result.candidate_migrations_count !== 42 ||
        result.historical_receipts_modified !== 0 || result.production_authorized !== false ||
        result.full_05_20 !== false ||
        !((result.mode === 'dry-run' && result.post_receipts_count === 117 && result.applied_canonical_receipts?.length === 0) ||
          (result.mode === 'execute' && result.post_receipts_count === 159 && result.applied_canonical_receipts?.length === 42 && result.rls_verified_on_new_table === true))) {
      throw new RunnerGuardError('FORWARD_RESULT_CONTRACT_FAILED')
    }
    return {mode:result.mode,baseline_receipts:117,forward_files:42,post_receipts:result.post_receipts_count,
      historical_receipts_modified:0,exact_baseline_match:true,auth_metadata_match_before:true,
      exact_forward_statement_receipts_verified:result.mode === 'execute'}
  }
  // CLI output may contain actual database values. Never emit it, even when
  // the CLI returns an error; preserve only allowlisted diagnostic codes.
  let failure
  try { failure = JSON.parse(raw.stderr) } catch { failure = null }
  const code = typeof failure?.error === 'string' && /^[A-Z][A-Z0-9_]{1,80}$/.test(failure.error) ? failure.error : 'FORWARD_CLI_FAILED'
  const state = (raw.stderr+' '+raw.stdout).match(/SQLSTATE[\s:()]*([0-9A-Z]{5})\b/i)?.[1]?.toUpperCase()
  const error = new RunnerGuardError(code)
  if (state) error.sqlstate=state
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
  return summarizeForwardProcess({stdout:Buffer.concat(stdout).toString('utf8'),stderr:Buffer.concat(stderr).toString('utf8')},exitCode)
}
async function forwardMain() {
  let opts,ramRoot,pg,passphrase,stage='preflight',receipt
  let keepRam=false,interrupted=false,summary={}
  const interrupt=()=>{interrupted=true;for(const child of activeChildren)child.kill('SIGKILL')}
  process.once('SIGINT',interrupt);process.once('SIGTERM',interrupt)
  try {
    opts=parseForwardArgs(process.argv.slice(2))
    const ready=preflight(opts)
    if (opts.checkOnly) {
      console.log(JSON.stringify({status:'FORWARD_PREFLIGHT_PASS',source_sha:SOURCE_SHA,cli_version:ready.cliVersion,archive_count:4,restore_executed:false,production_connected:false}))
      return
    }
    passphrase=process.env.BACKUP_ENC_PASSPHRASE ?? ''
    delete process.env.BACKUP_ENC_PASSPHRASE
    if(passphrase.length<16)throw new RunnerGuardError('EXISTING_PASSPHRASE_REQUIRED')
    ramRoot=mkdtempSync('/dev/shm/rc19-owner-forward-');chmodSync(ramRoot,0o700)
    stage='pinned_source_snapshot'
    const staged=stageSource(opts,ramRoot,ready.gitDir)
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
    if(count!==159||latest!=='20261202073805')throw new RunnerGuardError('FORWARD_POST_LEDGER_MISMATCH')
    summary.post_receipts=count;summary.latest=latest
    receipt={status:'SCOPED_HISTORICAL_FORWARD_PASS',stage:'complete',...summary}
  }catch(error){
    keepRam=error.keepRam===true
    receipt={status:'FAIL',stage,...summary,diagnostic_code:interrupted?'VERIFICATION_INTERRUPTED':error instanceof RunnerGuardError?error.code:'LOCAL_FORWARD_EXECUTION_FAILED',
      ...(error.sqlstate?{sqlstate:error.sqlstate}:{})}
    if(pg){try{receipt.observed_receipts=Number(runPsqlScalar(pg.psql,pg.env,'SELECT count(*) FROM supabase_migrations.schema_migrations;'))}catch{/* partial failure */}}
  }finally{
    process.removeListener('SIGINT',interrupt);process.removeListener('SIGTERM',interrupt)
    passphrase=null
    const stopped=pg?pg.stop():!keepRam
    if(ramRoot&&stopped)rmSync(ramRoot,{recursive:true,force:true})
    if(receipt){
      Object.assign(receipt,{schema:'rc19-owner-archive-forward-rehearsal/v1',source_sha:SOURCE_SHA,generated_at_utc:new Date().toISOString(),
        target:'LOCAL_RAM_PG17_FORWARD_ONLY',ram_drill_cleaned:Boolean(stopped&&(!ramRoot||!existsSync(ramRoot))),
        backup_executed:false,production_connected:false,storage_restore_repeated:false,credentials_included:false,
        managed_auth_runtime_compatibility:'NOT_VERIFIED',full_recovery_gate_pass:false,full_05_20:false,full_rollback_pass:false})
      if(!receipt.ram_drill_cleaned){receipt.status='FAIL';receipt.diagnostic_code='LOCAL_POSTGRES_STOP_FAILED_RAM_RETAINED'}
      if(opts&&!opts.checkOnly)writeFileSync(opts.receipt,JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600})
      console.log(JSON.stringify(receipt))
      if(receipt.status!=='SCOPED_HISTORICAL_FORWARD_PASS')process.exitCode=1
    }
  }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await forwardMain()
