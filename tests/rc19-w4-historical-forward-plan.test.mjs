import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildHistoricalForwardPlan, assertHistoricalRunnerCoverage, assertHistoricalBaselineVersions, assertRetainedRuntimeSource, assessLegacyRehearsal } from '../scripts/rc19-w4-historical-forward-plan.mjs'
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
