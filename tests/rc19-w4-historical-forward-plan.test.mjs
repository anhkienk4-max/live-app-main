import { bindHistoricalSerialization } from '../scripts/rc19-w4-ledger-transition.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildHistoricalForwardPlan, assertHistoricalRunnerCoverage, assertHistoricalBaselineVersions, assertRetainedRuntimeSource, assessLegacyRehearsal, assertHistoricalBaselineDigest, HISTORICAL_BASELINE_EXACT, HISTORICAL_BASELINE_EXACT_SQL, HISTORICAL_BASELINE_EXACT_PGOPTIONS, HISTORICAL_AUTH_COMPACT_SHA256, classifyHistoricalAuthLayout, assertHistoricalExactBaseline } from '../scripts/rc19-w4-historical-forward-plan.mjs'
const row = (version, order, prev) => ({version, file:`supabase/migrations/${version}_fixture.sql`, sha256:'a'.repeat(64),git_blob:'b'.repeat(40),execution_order:order,previous_ordered_version:prev})
const fixture=()=>({schema:'rc19-w4-historical-upgrade-inventory/v1',production_authorized:false,full_05_20:false,historical_upgrade:'BLOCKED',production_observation:{production_receipts:2,versions:['20261110000000','20261111200000'],latest_receipt:'20261111200000'},aliases:['20261101000000'],fresh_runtime:{bridge_versions:['20261102000000']},forward:[row('20261112000000',1,null),row('20261124000000',2,'20261112000000')],counts:{forward:2,expected_ledger_after_forward_if_baseline_unchanged:4}})
test('ordered full plan preserves scope',()=>{const p=buildHistoricalForwardPlan(fixture());assert.equal(p.files.length,2);assert.equal(p.expected_receipts,4);assert.equal(p.production_authorized,false);assert.equal(p.historical_upgrade,'BLOCKED')})
test('legacy partial runner refused',()=>{const p=buildHistoricalForwardPlan(fixture());assert.throws(()=>assertHistoricalRunnerCoverage([p.files[0].file.split('/').at(-1)],p),/HISTORICAL_RUNNER_ALLOWLIST/);assertHistoricalRunnerCoverage(p.files.map(r=>r.file.split('/').at(-1)),p)})
test('reordered runner refused',()=>{const p=buildHistoricalForwardPlan(fixture());assert.throws(()=>assertHistoricalRunnerCoverage(p.files.map(r=>r.file.split('/').at(-1)).reverse(),p),/HISTORICAL_RUNNER_ALLOWLIST/)})
test('same-count foreign baseline denied',()=>{const p=buildHistoricalForwardPlan(fixture());assert.throws(()=>assertHistoricalBaselineVersions([{version:'20261110000000'},{version:'20261111000000'}],p),/HISTORICAL_BASELINE_VERSION_SET/);assertHistoricalBaselineVersions(p.baseline_versions.map(version=>({version})),p)})
for(const [name,mutate] of [['duplicate forward',m=>m.forward[1].version=m.forward[0].version],['bad count',m=>m.counts.expected_ledger_after_forward_if_baseline_unchanged++],['bad order',m=>m.forward[1].execution_order=3],['bad path',m=>m.forward[0].file='../../bad.sql'],['bad hash',m=>m.forward[0].sha256='x'],['bridge contamination',m=>m.fresh_runtime.bridge_versions.push(m.forward[0].version)],['baseline contamination',m=>m.production_observation.versions[0]=m.forward[0].version],['alias contamination',m=>m.aliases.push(m.forward[0].version)],['fake authorization',m=>m.production_authorized=true],['wrong predecessor',m=>m.forward[1].previous_ordered_version=null]])test(name,()=>{const m=fixture();mutate(m);assert.throws(()=>buildHistoricalForwardPlan(m))})

const retainedRows = [{ version:'20261130120000',file:'supabase/migrations/20261130120000_old.sql',git_blob:'a'.repeat(40) }]
const nextRow = {version:'20261201053955',file:'supabase/migrations/20261201053955_next.sql',git_blob:'b'.repeat(40)}
const runtime = {canonical_receipts:1,total_receipts:4,bridge_versions:['1','2','3']}
test('retain immutable old runtime evidence and declare only new source pending',()=>assert.deepEqual(assertRetainedRuntimeSource([...retainedRows,nextRow],retainedRows,runtime,[nextRow.version]),[nextRow]))
test('new source cannot inherit old runtime receipts',()=>assert.throws(()=>assertRetainedRuntimeSource([...retainedRows,nextRow],retainedRows,runtime,[]),/UNDECLARED_SOURCE_RUNTIME_DELTA/))
test('editing an old migration cannot be called a source-only delta',()=>assert.throws(()=>assertRetainedRuntimeSource([{...retainedRows[0],git_blob:'c'.repeat(40)},nextRow],retainedRows,runtime,[nextRow.version]),/RETAINED_RUNTIME_MIGRATION_CHANGED/))
test('retained receipt counts cannot be silently incremented',()=>assert.throws(()=>assertRetainedRuntimeSource([...retainedRows,nextRow],retainedRows,{...runtime,canonical_receipts:2},[nextRow.version]),/RETAINED_RUNTIME_SOURCE_COUNT/))

const retainedHistory = () => JSON.parse(readFileSync(new URL('../scripts/rc19-c4-migration-rehearsal/evidence/w4-final-integration-20261118/disposable-pg17-rehearsal.json', import.meta.url), 'utf8'))
test('retained historical report excludes CLI mismatch from its positive parity flag', () => {
  const history = retainedHistory()
  assert.equal(history.ledger_parity_match, true)
  assert.deepEqual(assessLegacyRehearsal(history), {
    all_targets_legacy_digest_match: false, reported_parity_contradiction: true,
    exact_receipt_equivalence: 'UNVERIFIED', historical_upgrade: 'BLOCKED',
    full_05_20: false, production_authorized: false,
  })
})
test('missing CLI or drifted baseline cannot be silently excluded', () => {
  const missing = retainedHistory()
  delete missing.catalog_parity_across_stepwise_manifest_preexisting_cli.rc19_w4_supabase_cli
  assert.throws(() => assessLegacyRehearsal(missing), /LEGACY_TARGET_MISSING/)
  const drift = retainedHistory()
  drift.catalog_parity_across_stepwise_manifest_preexisting_cli.rc19_w4_supabase_cli.preserved_117_receipts = 'f'.repeat(64)
  assert.throws(() => assessLegacyRehearsal(drift), /LEGACY_BASELINE_DIGEST_DRIFT/)
})
test('even matching aggregate digests cannot certify exact historical receipts', () => {
  const history = retainedHistory()
  const targets = history.catalog_parity_across_stepwise_manifest_preexisting_cli
  targets.rc19_w4_supabase_cli.receipts_130 = targets.rc19_w4_manifest.receipts_130
  const result = assessLegacyRehearsal(history)
  assert.equal(result.all_targets_legacy_digest_match, true)
  assert.equal(result.reported_parity_contradiction, false)
  assert.equal(result.exact_receipt_equivalence, 'UNVERIFIED')
  assert.equal(result.historical_upgrade, 'BLOCKED')
})

test('historical reconstructed 117 receipts fail the observed Production digest gate', () => {
  const historical = retainedHistory()
  assert.throws(() => assertHistoricalBaselineDigest(historical.baseline_117_receipts_sha256),
    /HISTORICAL_BASELINE_RECEIPT_DIGEST_MISMATCH/)
})
test('observed legacy fingerprint match never certifies full historical acceptance', () => {
  const result = assertHistoricalBaselineDigest('13c5db7b7e8d02c2eb30a8a78be12a06d62aabef96d0ced41315d3a7be3ddd3f')
  assert.equal(result.legacy_digest_match, true)
  assert.equal(result.exact_receipt_equivalence, 'UNVERIFIED')
  assert.equal(result.full_05_20, false)
  assert.equal(result.production_authorized, false)
  for (const malformed of ['', 'x', null]) assert.throws(() => assertHistoricalBaselineDigest(malformed))
})

test('official CLI proof covers the canonical source and rejects missing receipts', () => {
  const inventory = JSON.parse(readFileSync(new URL('../docs/rc19/W4_HISTORICAL_UPGRADE_INVENTORY.json', import.meta.url), 'utf8'))
  const proof = JSON.parse(readFileSync(new URL('../docs/rc19/W4_CLI_3_2_SERIALIZATION_SOURCE_PROOF.json', import.meta.url), 'utf8'))
  const currentPlan = buildHistoricalForwardPlan(inventory)
  const currentFiles = currentPlan.files.map(row => ({ ...row, fileName: row.file.split('/').at(-1) }))
  const boundFiles = bindHistoricalSerialization(currentFiles, currentPlan, proof, '3.2.0')
  assert.equal(boundFiles.length, currentFiles.length)
  const maintenance = boundFiles.find(row => row.version === '20261222042300')
  assert.equal(maintenance?.expected_statement_count, 31)
  assert.equal(maintenance?.expected_statement_array_dims, '[1:31]')
  assert.equal(maintenance?.expected_statement_array_json_sha256,
    '17c01f374873c7e579c94f8252bcf977c2326bd50091100e58cce2bd71dc572d')
  assert.equal(proof.maintenance_cli_rehearsal.production_receipt, 'NOT_RUN')
  assert.throws(() => bindHistoricalSerialization(currentFiles, currentPlan, { ...proof, forward: proof.forward.slice(0, -1) }, '3.2.0'),
    /CLI_SERIALIZATION_VERSION_SET_MISMATCH/)
})

test('actual archive full-row hash is pinned and matching catalog metadata is still not managed Auth runtime acceptance', () => {
  const receipt = JSON.parse(readFileSync(new URL('../docs/rc19/W4_EXISTING_BACKUP_RESTORE_RECEIPT_20261203.json', import.meta.url), 'utf8'))
  assert.equal(HISTORICAL_BASELINE_EXACT.full_row_json_sha256, receipt.restored_receipts.full_row_json_sha256)
  const result = assertHistoricalExactBaseline({...HISTORICAL_BASELINE_EXACT})
  assert.equal(result.full_row_and_array_bounds_match, true)
  assert.equal(result.auth_metadata_match, true)
  assert.equal(result.managed_auth_runtime_compatibility, 'NOT_VERIFIED')
  assert.equal(result.full_05_20, false)
  assert.equal(result.production_authorized, false)
})
test('every independently observed exact baseline field is required before forward execution', () => {
  for (const key of Object.keys(HISTORICAL_BASELINE_EXACT)) {
    const changed = {...HISTORICAL_BASELINE_EXACT, [key]: null}
    assert.throws(() => assertHistoricalExactBaseline(changed), new RegExp('HISTORICAL_EXACT_BASELINE_MISMATCH:' + key))
    delete changed[key]
    assert.throws(() => assertHistoricalExactBaseline(changed), new RegExp('HISTORICAL_EXACT_BASELINE_MISMATCH:' + key))
  }
  assert.throws(() => assertHistoricalExactBaseline(null), /HISTORICAL_EXACT_BASELINE_INVALID/)
  assert.match(HISTORICAL_BASELINE_EXACT_SQL, /array_dims\(m\.statements\)/u)
  assert.match(HISTORICAL_BASELINE_EXACT_SQL, /information_schema\.columns/u)
  const runner = readFileSync(new URL('../scripts/rc19-c4-migration-rehearsal/run-production-supabase-cli-migrations.mjs', import.meta.url), 'utf8')
  assert.ok(runner.indexOf('historicalExactBaseline = assertHistoricalExactBaseline(') > 0)
  assert.ok(runner.indexOf('historicalExactBaseline = assertHistoricalExactBaseline(') < runner.indexOf('const tempWorkdir = mkdtempSync('))
})


test('exact baseline uses stable catalog rendering and ordering without changing expected hashes', () => {
  assert.equal(HISTORICAL_BASELINE_EXACT_PGOPTIONS, '-c search_path=pg_catalog -c TimeZone=UTC')
  assert.equal((HISTORICAL_BASELINE_EXACT_SQL.match(/COLLATE "C"/g) ?? []).length, 4)
  const runner = readFileSync(new URL('../scripts/rc19-c4-migration-rehearsal/run-production-supabase-cli-migrations.mjs', import.meta.url), 'utf8')
  assert.ok(runner.includes('PGOPTIONS: HISTORICAL_BASELINE_EXACT_PGOPTIONS'))
})


test('only independently verified physical and compact Auth fingerprints pass, without promoting managed Auth', () => {
  const evidence = JSON.parse(readFileSync(new URL('../docs/rc19/W4_AUTH_COLUMN_LAYOUT_RECONCILIATION.json', import.meta.url), 'utf8'))
  assert.equal(evidence.production_logical_sha256, HISTORICAL_AUTH_COMPACT_SHA256)
  assert.equal(evidence.production_physical_sha256, HISTORICAL_BASELINE_EXACT.auth_columns_sha256)
  assert.equal(evidence.restore_physical_sha256, HISTORICAL_AUTH_COMPACT_SHA256)
  const actual={...HISTORICAL_BASELINE_EXACT,auth_columns_sha256:HISTORICAL_AUTH_COMPACT_SHA256}
  const result=assertHistoricalExactBaseline(actual)
  assert.equal(result.auth_metadata_layout,'VERIFIED_DUMP_RESTORE_COMPACT_LAYOUT')
  assert.equal(result.auth_physical_hash_match,false)
  assert.equal(result.managed_auth_runtime_compatibility,'NOT_VERIFIED')
  assert.equal(result.full_05_20,false)
  assert.equal(result.production_authorized,false)
  assert.equal(classifyHistoricalAuthLayout('f'.repeat(64)),null)
  assert.throws(()=>assertHistoricalExactBaseline({...actual,auth_columns_sha256:'f'.repeat(64)}),/HISTORICAL_EXACT_BASELINE_MISMATCH:auth_columns_sha256/)
  for(const key of Object.keys(actual).filter(k=>k!=='auth_columns_sha256')) assert.throws(()=>assertHistoricalExactBaseline({...actual,[key]:null}),new RegExp('HISTORICAL_EXACT_BASELINE_MISMATCH:'+key))
})
