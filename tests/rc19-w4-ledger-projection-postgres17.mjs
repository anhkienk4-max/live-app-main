import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { HISTORICAL_BASELINE_LEGACY_SQL } from '../scripts/rc19-w4-historical-forward-plan.mjs'
import { LEDGER_SNAPSHOT_SQL, verifyLedgerTransition } from '../scripts/rc19-w4-ledger-transition.mjs'

// Reuses the existing CI concurrency service. No historical database, dump,
// managed schema, durable ledger or new database is created or changed.
const url = new URL(process.env.DATABASE_URL ?? '')
assert.equal(process.env.CI, 'true')
assert.equal(process.env.STRICT_CONCURRENCY_GATE, 'true')
assert.equal(process.env.RC19_CONCURRENCY_DISPOSABLE_TEST_DATABASE, 'I_UNDERSTAND')
assert.ok(!process.env.VERCEL && !process.env.VERCEL_ENV)
assert.equal(url.protocol, 'postgresql:')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
assert.equal(url.port, '5432')
assert.equal(url.username, 'rc19_ci')
assert.equal(url.pathname, '/rc19_concurrency_disposable')
const sql = LEDGER_SNAPSHOT_SQL.replace('FROM supabase_migrations.schema_migrations m;', 'FROM pg_temp.rc19_receipt_projection m;')
assert.notEqual(sql, LEDGER_SNAPSHOT_SQL)
const legacyProjectionSql = HISTORICAL_BASELINE_LEGACY_SQL.replace('supabase_migrations.schema_migrations',
  `(VALUES ('20261110000000'::text,NULL::text,NULL::text[]),
    ('20261111000000','fixture|name',ARRAY[]::text[]),
    ('20261111200000','fixture',ARRAY['select 1;', 'select 2;'])) AS receipt(version,name,statements)`)
assert.notEqual(legacyProjectionSql, HISTORICAL_BASELINE_LEGACY_SQL)
const statements = `BEGIN;
DO $$ BEGIN
 IF current_database()<>'rc19_concurrency_disposable' OR session_user<>'rc19_ci'
 OR current_setting('server_version_num')::integer/10000<>17
 OR (SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database()) IS DISTINCT FROM 'RC19_CONCURRENCY_DISPOSABLE_TEST_DATABASE'
 THEN RAISE EXCEPTION 'LEDGER_PROJECTION_UNMARKED_DATABASE'; END IF;
END $$;
CREATE TEMP TABLE rc19_receipt_projection(version text,name text,statements text[],created_by text);
INSERT INTO rc19_receipt_projection VALUES
 ('20261111200000',NULL,NULL,NULL),
 ('20261111200000','',NULL,NULL),
 ('20261111200000',NULL,ARRAY[]::text[],NULL),
 ('20261111200000',NULL,ARRAY[''],NULL),
 ('20261111200000',NULL,'[0:0]={""}'::text[],NULL),
 ('20261111200000',NULL,ARRAY[E'\\n'],NULL),
 ('20261111200000',NULL,ARRAY['',''],NULL);
${sql}
UPDATE rc19_receipt_projection SET created_by='metadata-drift';
${sql}
ROLLBACK;
SELECT to_regclass('pg_temp.rc19_receipt_projection') IS NULL;
${legacyProjectionSql}`
let output
try {
  output = execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], {
    env: { ...process.env, PGHOST: url.hostname, PGPORT: url.port, PGUSER: url.username,
      PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: url.pathname.slice(1) },
    input: statements, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  })
} catch { throw new Error('LEDGER_PROJECTION_POSTGRES_EXECUTION_FAILED') }
const lines = output.trim().split('\n')
assert.equal(lines.length, 4)
const legacyExpected = createHash('sha256').update([
  '20261110000000|<NULL>|<NULL>',
  '20261111000000|fixture|name|' + createHash('md5').update('').digest('hex'),
  '20261111200000|fixture|' + createHash('md5').update('select 1;\nselect 2;').digest('hex'),
].join('\n')).digest('hex')
assert.equal(lines[3], legacyExpected, 'HISTORICAL_BASELINE_LEGACY_PROJECTION_MISMATCH')
const rows = JSON.parse(lines[0]), changed = JSON.parse(lines[1])
assert.equal(rows.length, 7)
assert.equal(new Set(rows.map(r => r.receipt_sha256)).size, 7)
assert.equal(new Set(rows.map(r => r.receipt_md5)).size, 2)
const expectedArrays = [null, null, [], [''], [''], ['\n'], ['', '']]
const arrayHashes = expectedArrays.map(value => createHash('sha256').update(JSON.stringify(value)).digest('hex')).sort()
assert.deepEqual(rows.map(row => row.statement_array_json_sha256).sort(), arrayHashes, 'LEDGER_ARRAY_JSON_CANONICALIZATION_MISMATCH')
assert.deepEqual(rows.map(row => JSON.stringify(row.statement_array_dims)).sort(),
  [null, null, null, '[1:1]', '[0:0]', '[1:1]', '[1:2]'].map(value => JSON.stringify(value)).sort())

assert.equal(lines[2], 't', 'LEDGER_PROJECTION_ROLLBACK_FAILED')
for (const row of rows) assert.match(row.receipt_sha256, /^[a-f0-9]{64}$/u)
for (let i = 1; i < rows.length; i++) assert.throws(() => verifyLedgerTransition([rows[0]], [rows[i]], [], true), /HISTORICAL_RECEIPT_CHANGED/u)
assert.equal(changed.length, 7)
assert.deepEqual(changed.map(row => row.statement_array_json_sha256).sort(), arrayHashes)
assert.ok(changed.every(row => !rows.some(old => old.receipt_sha256 === row.receipt_sha256)))
console.log(JSON.stringify({ schema: 'rc19-w4-ledger-projection-pg17/v1', status: 'PASS', cases: 7,
  sha256_distinct: 7, legacy_md5_distinct: 2, metadata_drift_detected: 7, rollback_verified: true, legacy_baseline_projection_verified: true,
  postgres_readback: rows, scope: 'synthetic temporary rows in existing marked CI PG17, not historical upgrade', full_05_20: false }))
