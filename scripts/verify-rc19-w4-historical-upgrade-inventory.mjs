// Offline source/receipt reconciliation only. This script never connects to a database.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { assertRetainedRuntimeSource, assessLegacyRehearsal } from './rc19-w4-historical-forward-plan.mjs'
import { readFileSync,readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const json=file=>JSON.parse(readFileSync(resolve(root,file),'utf8'))
const gitBlobId=file=>execFileSync('git',['hash-object','--path',file,file],{cwd:root,encoding:'utf8'}).trim()
const gitBlobBytes=file=>execFileSync('git',['cat-file','blob',gitBlobId(file)],{cwd:root,encoding:null})
function validateInventory(m, actual, receipt, provenance, history, verifyBytes, retained) {
  const fail=(condition,code)=>{if(!condition)throw Error(code)}
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  const sorted=a=>[...a].sort()
  const unique=a=>new Set(a).size===a.length
  const versions=a=>a.map(x=>x.version)
  fail(m.schema==='rc19-w4-historical-upgrade-inventory/v1'&&m.production_authorized===false&&m.full_05_20===false&&m.historical_upgrade==='BLOCKED','INVENTORY_SCOPE_INVALID')
  fail(unique(versions(actual))&&same(actual,m.canonical_inventory),'CANONICAL_MIGRATION_DRIFT')
  fail(unique(m.production_observation.versions)&&m.production_observation.versions.length===receipt.production_receipts,'BASELINE_LEDGER_COUNT')
  fail(m.production_observation.source_candidate_sha===receipt.candidate_sha&&m.production_observation.latest_receipt===receipt.latest_receipt&&same(m.production_observation.production_only,receipt.production_only)&&same(m.production_observation.empty_receipts,receipt.empty_receipts),'BASELINE_PROVENANCE')
  const prod=new Set(m.production_observation.versions),canonical=new Set(versions(actual))
  fail(same(sorted(m.production_observation.versions.filter(v=>!canonical.has(v))),sorted(receipt.production_only)),'PRODUCTION_ONLY_DRIFT')
  const common=actual.filter(x=>prod.has(x.version)),localOnly=actual.filter(x=>!prod.has(x.version))
  const aliases=localOnly.filter(x=>x.version<=receipt.latest_receipt).map(x=>x.version)
  fail(same(aliases,m.aliases)&&same(aliases,receipt.candidate_only.filter(v=>v<=receipt.latest_receipt).sort()),'HISTORICAL_ALIAS_DRIFT')
  const forward=localOnly.filter(x=>x.version>receipt.latest_receipt)
  fail(same(versions(forward),versions(m.forward)),'FORWARD_MIGRATION_ORDER_DRIFT')
  const bridges=m.fresh_runtime.bridge_versions
  fail(unique(bridges)&&bridges.every(v=>!canonical.has(v)&&!prod.has(v)),'DISPOSABLE_BRIDGE_LEAK')
  assertRetainedRuntimeSource(actual,retained,m.fresh_runtime,m.source_migrations_not_covered_by_retained_runtime??[])
  fail(m.counts.canonical===actual.length&&m.counts.common===common.length&&common.length===receipt.common_versions&&m.counts.historical_aliases===aliases.length&&m.counts.forward===forward.length&&m.counts.post_cutoff===forward.filter(x=>x.version>'20261118150000').length&&m.counts.expected_ledger_after_forward_if_baseline_unchanged===prod.size+forward.length,'INVENTORY_COUNTS_MISMATCH')
  for(let i=0;i<m.forward.length;i++){
    const f=m.forward[i],a=forward[i]
    fail(f.file===a.file&&f.git_blob===a.git_blob&&f.execution_order===i+1&&f.previous_ordered_version===(i?m.forward[i-1].version:null)&&/^[a-f0-9]{64}$/.test(f.sha256)&&f.historical_upgrade==='NOT_RUN','FORWARD_PIN_MISMATCH')
    if(verifyBytes)fail(verifyBytes(f.file)===f.sha256,'FORWARD_SHA256_MISMATCH:'+f.version)
  }
  for(const p of provenance.migrations){
    const f=m.forward.find(x=>x.version===p.version)
    fail(f&&f.file===p.file&&f.sha256===p.sha256,'EXISTING_PROVENANCE_MISMATCH')
    for(const v of p.depends_on)fail(m.forward.some(x=>x.version===v&&x.execution_order<f.execution_order),'PROVENANCE_DEPENDENCY_ORDER')
  }
  fail(m.historical_rehearsal.baseline_sha256===history.baseline_117_receipts_sha256&&m.historical_rehearsal.manifest_130_receipts_sha256===history.catalog_parity_across_stepwise_manifest_preexisting_cli.rc19_w4_manifest.receipts_130&&m.historical_rehearsal.cli_130_receipts_sha256===history.catalog_parity_across_stepwise_manifest_preexisting_cli.rc19_w4_supabase_cli.receipts_130&&m.historical_rehearsal.receipt_hash_equivalence==='UNRESOLVED'&&m.historical_rehearsal.managed_auth_compatibility==='UNRESOLVED','HISTORICAL_EVIDENCE_MISMATCH')
  const legacyRehearsal = assessLegacyRehearsal(history)
  return {status:'SOURCE_INVENTORY_PASS',...m.counts,legacy_rehearsal_assessment:legacyRehearsal,historical_upgrade:'BLOCKED',production_authorized:false}
}
const manifest=json('docs/rc19/W4_HISTORICAL_UPGRADE_INVENTORY.json')
const allActual=readdirSync(resolve(root,'supabase/migrations')).filter(x=>x.endsWith('.sql')).sort().map(name=>{
 if(!/^\d{14}_[^/]+\.sql$/.test(name))throw Error('INVALID_MIGRATION_FILENAME')
 const file='supabase/migrations/'+name
 const git_blob=gitBlobId(file)
 return {version:name.slice(0,14),file,git_blob}
})
// Keep the pinned historical plan at its verified receipt cutoff. Later
// candidate migrations are validated against the separate Lane 01 delta below.
const historicalLatest=manifest.canonical_inventory.at(-1)?.version
if(!historicalLatest)throw Error('HISTORICAL_INVENTORY_EMPTY')
const actual=allActual.filter(row=>row.version<=historicalLatest)
const laneDelta=json('docs/rc19/W4_LANE01_MIGRATION_DELTA.json')
const candidateOnly=allActual.filter(row=>row.version>historicalLatest)
const codexFollowups=laneDelta.current_lane_source.codex_followup_migrations??[]
const declaredCandidate=[
 ...laneDelta.current_lane_source.delta_migrations,
 ...codexFollowups,
].filter(row=>row.version>historicalLatest)
 .map(row=>({version:row.version,file:row.file,git_blob:row.git_blob}))
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
if(laneDelta.current_lane_source.canonical_migration_count!==allActual.length
 ||laneDelta.current_lane_source.duplicate_versions!==0
 ||laneDelta.current_lane_source.delta_migration_count!==laneDelta.current_lane_source.delta_migrations.length
 ||(laneDelta.current_lane_source.codex_followup_migration_count??0)!==codexFollowups.length
 ||!same(candidateOnly,declaredCandidate))throw Error('UNDECLARED_CANDIDATE_MIGRATION_DRIFT')
for(const row of [...laneDelta.current_lane_source.delta_migrations,...codexFollowups].filter(item=>item.version>historicalLatest)){
 const sha256=createHash('sha256').update(gitBlobBytes(row.file)).digest('hex')
 if(sha256!==row.sha256)throw Error('CANDIDATE_MIGRATION_SHA256_DRIFT:'+row.version)
}
const retained=execFileSync('git',['ls-tree','-rz',manifest.fresh_runtime.application_sha,'--','supabase/migrations'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean).map(line=>{const [meta,file]=line.split('\t');return {version:file.split('/').at(-1).slice(0,14),file,git_blob:meta.split(' ')[2]}}).filter(row=>row.file.endsWith('.sql'))
const result=validateInventory(manifest,actual,json(manifest.production_observation.receipt_file),json('docs/rc19/W4_MIGRATION_PROVENANCE_MANIFEST.json'),json(manifest.historical_rehearsal.source_file),file=>createHash('sha256').update(gitBlobBytes(file)).digest('hex'),retained)
console.log(JSON.stringify({...result,candidate_only_migration_additions:candidateOnly.length}))
