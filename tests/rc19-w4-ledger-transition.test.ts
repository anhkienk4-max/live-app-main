import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { LEDGER_SNAPSHOT_SQL, parseLedgerSnapshot, verifyLedgerTransition, bindHistoricalSerialization } from '../scripts/rc19-w4-ledger-transition.mjs'

// Synthetic readbacks model the database projection; they do not execute SQL.
const project = (version: string, name: string | null, statements: Array<string | null> | null, metadata: Record<string, unknown> = {}) => ({
  version, name, statement_count: statements?.length ?? 0,
  statements_nonempty: !!statements?.length && statements.every(s => typeof s === 'string' && s.trim().length > 0),
  receipt_md5: createHash('md5').update((name ?? '') + '|' + (statements ?? []).filter(s => s !== null).join('\n')).digest('hex'),
  receipt_sha256: createHash('sha256').update(JSON.stringify({ version, name, statements, metadata })).digest('hex'),
})
const v = '20261111200000', w = '20261112000000'
const before = [project(v, null, null)]
const pending = [{ version: w, fileName: `${w}_forward.sql` }]
const added = project(w, 'forward', ['select 1;'])
const validate = (after: ReturnType<typeof project>[], dry = false, files = pending) => verifyLedgerTransition(before, after, files, dry)

test('complete forward receipt set', () => assert.deepEqual(validate([...before, added]), [added]))
test('dry-run unchanged', () => assert.deepEqual(validate(before, true), []))
test('dry-run adding a receipt fails', () => assert.throws(() => validate([...before, added], true), /DRY_RUN_LEDGER_MUTATED/))
test('dry-run missing historical receipt fails', () => assert.throws(() => validate([], true), /HISTORICAL_RECEIPT_CHANGED/))
test('NULL and empty statements no longer equal', () => {
  const changed = project(v, null, [])
  assert.equal(changed.receipt_md5, before[0].receipt_md5)
  assert.throws(() => validate([changed, added]), /HISTORICAL_RECEIPT_CHANGED/)
})
test('NULL and empty names no longer equal', () => {
  const changed = project(v, '', null)
  assert.equal(changed.receipt_md5, before[0].receipt_md5)
  assert.throws(() => validate([changed, added]), /HISTORICAL_RECEIPT_CHANGED/)
})
test('statement boundary changes no longer equal', () => {
  const a = project(v, 'legacy', ['select 1;\nselect 2;']), b = project(v, 'legacy', ['select 1;', 'select 2;'])
  assert.equal(a.receipt_md5, b.receipt_md5)
  assert.throws(() => verifyLedgerTransition([a], [b, added], pending, false), /HISTORICAL_RECEIPT_CHANGED/)
})
test('metadata-only change fails', () => assert.throws(() => validate([project(v, null, null, { created_by: 'other' }), added]), /HISTORICAL_RECEIPT_CHANGED/))
test('same count wrong version fails', () => assert.throws(() => validate([...before, project('20261113000000', 'forward', ['select 1;'])]), /UNEXPECTED_FORWARD_RECEIPT/))
test('wrong name fails', () => assert.throws(() => validate([...before, project(w, 'other', ['select 1;'])]), /FORWARD_RECEIPT_NAME_MISMATCH/))
for (const statements of [null, [], [''], ['   \n\t'], [null], ['select 1;', null]]) {
  test(`empty or malformed forward statement ${JSON.stringify(statements)}`, () => assert.throws(() => validate([...before, project(w, 'forward', statements)]), /FORWARD_RECEIPT_EMPTY/))
}
test('missing receipt fails', () => assert.throws(() => validate(before), /FORWARD_RECEIPT_COUNT_MISMATCH/))
test('duplicate observed version fails', () => assert.throws(() => validate([...before, added, added]), /LEDGER_VERSION_DUPLICATE/))
test('pending duplicate fails', () => assert.throws(() => validate([...before, added], false, [...pending, ...pending]), /PENDING_VERSION_COLLISION/))
test('pending baseline collision fails', () => assert.throws(() => validate([...before, added], false, [{ version: v, fileName: `${v}_legacy.sql` }]), /PENDING_VERSION_COLLISION/))
test('legacy hash only is not accepted', () => { const row: Partial<ReturnType<typeof project>> = { ...added }; delete row.receipt_sha256; assert.throws(() => parseLedgerSnapshot(JSON.stringify([row]))) })
test('JSON transport preserves delimiter and newline in names', () => {
  const row = project(v, 'legacy|name\nline', ['select 1;'])
  assert.deepEqual(parseLedgerSnapshot(JSON.stringify([row])), [row])
})
test('snapshot SQL hashes full row and array dimensions without projecting SQL statements', () => {
  assert.match(LEDGER_SNAPSHOT_SQL, /to_jsonb\(m\)/u)
  assert.match(LEDGER_SNAPSHOT_SQL, /array_dims\(m\.statements\)/u)
  assert.match(LEDGER_SNAPSHOT_SQL, /sha256\(convert_to/u)
  assert.doesNotMatch(LEDGER_SNAPSHOT_SQL, /'statements',/u)
})


test('historical execution binds exact official CLI statement arrays', () => {
  const file = { ...pending[0], sha256: 'a'.repeat(64) }
  const plan = { files: [{ version: w, file: 'supabase/migrations/' + file.fileName, sha256: file.sha256 }] }
  const proof = { schema: 'rc19-w4-cli-serialization-source-proof/v1', scope: 'OFFICIAL_SOURCE_SERIALIZATION_ONLY',
    cli_version: '3.2.0', full_05_20: false, production_authorized: false,
    forward: [{ version: w, file: plan.files[0].file, source_sha256: file.sha256,
      statement_count: 1, expected_array_dims: '[1:1]', statement_array_json_sha256: 'b'.repeat(64) }] }
  const bound = bindHistoricalSerialization([file], plan, proof, '3.2.0')
  const receipt = { ...added, statement_array_dims: '[1:1]', statement_array_json_sha256: 'b'.repeat(64) }
  assert.deepEqual(verifyLedgerTransition(before, [...before, receipt], bound, false), [receipt])
  for (const changed of [{ ...receipt, statement_count: 2 }, { ...receipt, statement_array_dims: '[0:0]' },
    { ...receipt, statement_array_json_sha256: 'c'.repeat(64) }]) {
    assert.throws(() => verifyLedgerTransition(before, [...before, changed], bound, false), /FORWARD_STATEMENT_.*MISMATCH/)
  }
  assert.throws(() => bindHistoricalSerialization([file], plan, proof, '3.1.0'), /CLI_SERIALIZATION_VERSION_UNVERIFIED/)
  assert.throws(() => bindHistoricalSerialization([{ ...file, sha256: 'c'.repeat(64) }], plan, proof, '3.2.0'), /SOURCE_DRIFT/)
  assert.throws(() => bindHistoricalSerialization([file], plan, { ...proof, forward: [] }, '3.2.0'), /VERSION_SET_MISMATCH/)
})
