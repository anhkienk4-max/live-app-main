// Disposable-only CLI rehearsal. Production execution is deliberately unavailable.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { LEDGER_SNAPSHOT_SQL, parseLedgerSnapshot, verifyLedgerTransition } from '../rc19-w4-ledger-transition.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const requireDb = createRequire(path.join(root, 'lib/db/package.json'))
const contract = JSON.parse(readFileSync(path.join(root, 'docs/rc19/RC19_D1F65C08_FORWARD_CONTRACT.json'), 'utf8'))
const sha = b => createHash('sha256').update(b).digest('hex')
const blob = b => createHash('sha1').update('blob ' + b.length + '\0').update(b).digest('hex')
export function validatePlan(plan, readBlob) {
  const seen = new Set()
  let previous = ''
  return plan.map(entry => {
    assert.match(entry.version, /^\d{14}$/)
    assert.ok(entry.version > previous && !seen.has(entry.version), 'ORDER_OR_DUPLICATE')
    assert.ok(entry.file.startsWith(entry.version + '_') && /^[\w]+\.sql$/.test(entry.file), 'FILE_NAME')
    assert.ok(entry.depends_on.every(v => seen.has(v)), 'DEPENDENCY_ORDER')
    const bytes = readBlob(entry.file)
    assert.equal(blob(bytes), entry.git_blob, 'GIT_BLOB_MISMATCH')
    assert.equal(sha(bytes), entry.sha256, 'SQL_HASH_MISMATCH')
    seen.add(entry.version); previous = entry.version
    return { ...entry, bytes }
  })
}
export function assertLocalTarget(value) {
  const url = new URL(value)
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol) && url.hostname === '127.0.0.1'
    && url.port && url.username === 'postgres' && !url.password && !url.hash && /^\/rc19_forward_test_[a-z0-9_]+$/.test(url.pathname)
    && [...url.searchParams.keys()].length === 1 && url.searchParams.get('sslmode') === 'disable',
  'LOCAL_DISPOSABLE_TARGET_REQUIRED')
  return url
}
export function assertDryRun(output, plan) {
  const files = [...output.matchAll(/^\s*[•*]\s+(\d{14}_[\w]+\.sql)\s*$/gmu)].map(m => m[1])
  assert.deepEqual(files, plan.map(e => e.file), 'CLI_DRY_RUN_ALLOWLIST_MISMATCH')
}
async function main() {
  const url = assertLocalTarget(process.env.RC19_LOCAL_DATABASE_URL ?? '')
  const expected = process.env.RC19_BASELINE_LEDGER_SHA256
  assert.match(expected ?? '', /^[a-f0-9]{64}$/, 'TRUSTED_BASELINE_DIGEST_REQUIRED')
  const cli = process.env.RC19_SUPABASE_CLI
  assert.ok(cli && path.isAbsolute(cli), 'PINNED_CLI_PATH_REQUIRED')
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, PGSSLMODE: 'disable',
    ...(process.env.PGPASSWORD ? { PGPASSWORD: process.env.PGPASSWORD } : {}) }
  const version = execFileSync(cli, ['--version'], { env, encoding: 'utf8' }).trim().split(/\s/)[0]
  assert.equal(version, contract.cli_version, 'CLI_VERSION_MISMATCH')
  const plan = validatePlan(contract.forward, file => { const entry = contract.forward.find(row => row.file === file); return execFileSync('git', ['cat-file', 'blob', entry.git_blob], { cwd: root }) })
  assert.equal(plan.length, 5)
  const { Client } = requireDb('pg')
  const db = new Client({ connectionString: url.href, ssl: false })
  let dir
  await db.connect()
  try {
    const identity = (await db.query("select current_database() db, current_setting('server_version_num')::int ver, shobj_description(oid,'pg_database') marker from pg_database where datname=current_database()")).rows[0]
    assert.ok(identity.db === url.pathname.slice(1) && identity.ver >= 170000 && identity.ver < 180000
      && identity.marker === 'RC19_FORWARD_CLI_DISPOSABLE', 'DISPOSABLE_IDENTITY_MISMATCH')
    const snapshot = async () => parseLedgerSnapshot((await db.query(LEDGER_SNAPSHOT_SQL)).rows[0].coalesce)
    const before = await snapshot()
    assert.equal(before.length, contract.baseline_receipts, 'BASELINE_COUNT')
    assert.equal(before.at(-1)?.version, contract.baseline_latest, 'BASELINE_LATEST')
    assert.equal(sha(JSON.stringify(before)), expected, 'BASELINE_DIGEST_MISMATCH')
    const versions = new Set(before.map(r => r.version))
    assert.ok(plan.every(e => !versions.has(e.version)), 'FORWARD_ALREADY_PRESENT')
    const pre = await db.query(`select
      (select public from storage.buckets where id='live-dashboard-images') is false as private_dashboard,
      (select public from storage.buckets where id='report-images') is false as private_reports,
      to_regprocedure('private.can_read_shift(text)') is not null as member_helper,
      to_regprocedure('private.rc19_can_mutate_report(text)') is not null as report_helper,
      to_regprocedure('private.rc19_has_active_agency_membership(text,uuid,timestamp with time zone)') is not null as agency_helper,
      to_regclass('public.shifts') is not null as shifts,
      to_regclass('public.storage_resources') is not null as resources,
      (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
        where n.nspname='public' and c.relkind in ('r','p') and left(c.relname,8)='brand01_') in (0,11) as brand_shape,
      exists(select 1 from private.rbac_permission_catalog where permission='shifts.assign_staff') as staffing_permission`)
    assert.ok(Object.values(pre.rows[0]).every(Boolean), 'FORWARD_PRECONDITIONS')
    dir = mkdtempSync(path.join(os.tmpdir(), 'rc19-forward-cli-'))
    mkdirSync(path.join(dir, 'supabase/migrations'), { recursive: true })
    writeFileSync(path.join(dir, 'supabase/config.toml'), 'project_id = "rc19-forward-cli-local"\n')
    // These files describe only versions already present in the verified ledger.
    // The CLI dry run must exclude every one of them.
    for (const row of before) writeFileSync(path.join(dir, 'supabase/migrations', row.version + '_baseline.sql'), '-- existing verified receipt\n')
    for (const e of plan) writeFileSync(path.join(dir, 'supabase/migrations', e.file), e.bytes)
    const run = extra => spawnSync(cli, ['--workdir', dir, 'db', 'push', '--remote=' + url.href, '--skip-vault', '--yes', ...extra],
      { env, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024 })
    const dry = run(['--dry-run'])
    assert.equal(dry.status, 0, 'CLI_DRY_RUN_FAILED')
    assertDryRun(dry.stdout + '\n' + dry.stderr, plan)
    verifyLedgerTransition(before, await snapshot(), plan.map(e => ({ version: e.version, fileName: e.file })), true)
    if (process.argv.includes('--execute-local')) {
      verifyLedgerTransition(before, await snapshot(), plan.map(e => ({ version: e.version, fileName: e.file })), true)
      const applied = run([])
      const after = await snapshot()
      if (applied.status !== 0) {
        const previous = new Map(before.map(row => [row.version, row.receipt_sha256]))
        const historicalUnchanged = before.every(row => after.find(next => next.version === row.version)?.receipt_sha256 === row.receipt_sha256)
        console.error(JSON.stringify({ scope: 'LOCAL_DISPOSABLE_ONLY', phase: 'cli_apply', exit: applied.status,
          historical_unchanged: historicalUnchanged, added_versions: after.filter(row => !previous.has(row.version)).map(row => row.version),
          action: 'INSPECT_CATALOG_AND_LEDGER_BEFORE_RETRY' }))
        throw new Error('CLI_APPLY_FAILED_INSPECT_LOCAL_LEDGER_BEFORE_RETRY')
      }
      const pending = plan.map(e => ({ version: e.version, fileName: e.file, expected_statement_count: e.statement_count,
        expected_statement_array_dims: '[1:' + e.statement_count + ']', expected_statement_array_json_sha256: e.statement_array_sha256 }))
      // CLI uses the filename suffix as the receipt name.
      verifyLedgerTransition(before, after, pending, false)
      const post = await db.query(`select
        to_regprocedure('public.search_staffing_candidates(text,text,text,integer,integer)') is not null as staffing,
        (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
          where n.nspname='public' and c.relkind in ('r','p') and left(c.relname,8)='brand01_') = 11 as brand,
        to_regprocedure('private.rc19_w4_can_delete_report_storage_object(text,text,text)') is not null as delete_wrapper,
        (select count(*) from pg_policies where schemaname='storage' and tablename='objects'
          and policyname in ('rc19 live dashboard image scoped read','rc19 live dashboard image insert',
            'rc19 live dashboard image delete','rc19 report images authenticated read',
            'rc19 report images insert','rc19 report images delete')) = 6 as storage,
        (select public from storage.buckets where id='live-dashboard-images') is false as private_dashboard`)
      assert.ok(Object.values(post.rows[0]).every(Boolean), 'FORWARD_POSTCONDITIONS')
    }
    console.log(JSON.stringify({ scope: 'LOCAL_DISPOSABLE_ONLY', dry_run: 'PASS', execute: process.argv.includes('--execute-local') ? 'PASS' : 'NOT_RUN' }))
  } finally {
    await db.end()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(JSON.stringify({ status: 'FAIL', code: /^[A-Z_0-9]+$/.test(error.message) ? error.message : 'LOCAL_REHEARSAL_FAILED' })); process.exitCode = 1 })
}
