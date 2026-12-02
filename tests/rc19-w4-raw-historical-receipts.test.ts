import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { PGlite } from '@electric-sql/pglite'
import { rawHistoricalReceiptSql, receiptLegacyDigest, validateRawHistoricalReceipts } from '../scripts/rc19-w4-raw-historical-receipts.mjs'

const rows = [
  { version:'20261101000000',name:null,statements:null,statement_array_dims:null },
  { version:'20261101000001',name:'',statements:[],statement_array_dims:null },
  { version:'20261101000002',name:"parser's name",statements:['one\r\ntwo',null,'', 'quote" \\ ; Ω'],statement_array_dims:'[0:3]' },
]
const document = { schema:'rc19-w4-raw-historical-receipts/v1', rows }
const expected = {count:rows.length,legacy_sha256:receiptLegacyDigest(rows)}
test('raw loader round-trips NULL, empty array, CRLF, NULL elements and nondefault bounds', async () => {
  const db = new PGlite()
  try {
    await db.exec('CREATE SCHEMA supabase_migrations; CREATE TABLE supabase_migrations.schema_migrations(version text,name text,statements text[]);')
    await db.exec(rawHistoricalReceiptSql(document,expected))
    const actual = await db.query('SELECT version,name,to_jsonb(statements) AS statements,array_dims(statements) AS statement_array_dims FROM supabase_migrations.schema_migrations ORDER BY version')
    assert.deepEqual(actual.rows,rows)
  } finally { await db.close() }
})
test('same versions cannot conceal changed content, normalized line endings or NULL names', () => {
  for (const mutation of [
    (d: typeof document) => { d.rows[2].statements = ['one\ntwo',null,'', 'quote" \\ ; Ω'] },
    (d: typeof document) => { d.rows[0].name='' },
  ]) {
    const changed=structuredClone(document);mutation(changed)
    assert.throws(() => validateRawHistoricalReceipts(changed,expected), /FINGERPRINT_MISMATCH/)
  }
})
test('production defaults reject synthetic fixtures and incomplete raw evidence', () => {
  assert.throws(() => validateRawHistoricalReceipts(document), /COUNT_MISMATCH/)
  const changed=structuredClone(document);changed.rows[2].statement_array_dims='[1:99]'
  assert.throws(() => validateRawHistoricalReceipts(changed,expected), /DIMENSIONS_INVALID/)
})

test('legacy joined-statement digest cannot prove exact array identity', () => {
  const collapsed=structuredClone(document)
  collapsed.rows[2].statements=[rows[2].statements!.filter(x=>x!==null).join('\n')]
  collapsed.rows[2].statement_array_dims='[1:1]'
  assert.equal(receiptLegacyDigest(collapsed.rows),expected.legacy_sha256)
  assert.notEqual(rawHistoricalReceiptSql(collapsed,expected),rawHistoricalReceiptSql(document,expected))
})

test('legacy runner refuses missing raw evidence before runtime provisioning', () => {
  const env={...process.env}
  delete env.RC19_W4_RAW_HISTORICAL_RECEIPTS
  delete env.RC19_W4_RAW_HISTORICAL_RECEIPTS_SHA256
  const result=spawnSync('python3',['scripts/rc19-c4-migration-rehearsal/run-w4-disposable-pg17-rehearsal.py'],{env,encoding:'utf8'})
  assert.notEqual(result.status,0)
  assert.match(result.stderr,/RAW_HISTORICAL_RECEIPTS_REQUIRED/)
})

test('stdin rejects unverified raw metadata without echoing content', () => {
 const result=spawnSync('node',['scripts/rc19-w4-raw-historical-receipts.mjs','-'],{input:JSON.stringify(document),encoding:'utf8'})
 assert.notEqual(result.status,0);assert.equal(result.stdout,'');assert.match(result.stderr,/RAW_HISTORICAL_RECEIPTS_REJECTED/)
 assert.ok(!result.stderr.includes("parser's name"))
})
