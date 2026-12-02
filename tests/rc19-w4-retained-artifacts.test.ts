import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { checkRecoveryProof, hashFile, verifyRetainedArtifacts } from '../scripts/rc19-recovery/verify-owner-retained-artifacts.mjs'
const proof={artifact_version:'rc19-w4-full-encrypted-recovery-manifest-v2',generated_at_utc:'2026-11-22T10:51:17.412Z',target_project_ref:'egdjnpmoasarrttvhgds',recovery_gate_status:'PASS',receipts_count:117,latest_receipt:'20261111200000',ledger_full_row_md5:'dcd55f6c9c03f9154e97ca417e6ab2d6',tables_verified_count:115,row_count_mismatches:[],ledger_match:true,constraints_and_indexes_match:true,app_catalog_parity_match:true,auth_users_and_identities_match:true,passphrase_escrow_confirmed_separate:true,drive_upload_verification:{executed:false}}
test('recovery proof rejects wrong ledger, table count, target, Auth and mismatches',()=>{
  assert.equal(checkRecoveryProof(proof).status,'MATCH')
  for(const patch of [{ledger_match:false},{tables_verified_count:114},{target_project_ref:'other'},{auth_users_and_identities_match:false},{row_count_mismatches:['fixture']}]) assert.equal(checkRecoveryProof({...proof,...patch}).status,'MISMATCH')
})
test('read-only verifier detects mutated encrypted bytes and independently mismatched signoff copies',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'rc19-retained-artifact-test-'))
 try{
  const archive=join(dir,'fixture.gpg'),signoff=join(dir,'repo.json'),shared=join(dir,'shared.json'),manifest=join(dir,'proof.json')
  await writeFile(archive,'synthetic ciphertext bytes');await writeFile(signoff,'synthetic signoff');await writeFile(shared,'synthetic signoff');await writeFile(manifest,JSON.stringify(proof))
  const paths={archives:dir,proof:manifest,'repo-signoff':signoff,'shared-signoff':shared}
  const expected={archives:{'fixture.gpg':await hashFile(archive)},signoff:await hashFile(signoff)}
  const first=await verifyRetainedArtifacts(paths,expected);assert.equal(first.status,'ARTIFACT_IDENTITIES_VERIFIED');assert.equal(first.full_05_20,false);assert.equal(first.decryption_executed,false)
  await writeFile(archive,'mutated synthetic bytes');assert.equal((await verifyRetainedArtifacts(paths,expected)).status,'FAIL')
  await writeFile(archive,'synthetic ciphertext bytes');await writeFile(shared,'wrong signoff');const mismatch=await verifyRetainedArtifacts(paths,expected);assert.equal(mismatch.status,'FAIL');assert.equal(mismatch.signoffs[1].matches,false)
 }finally{await rm(dir,{recursive:true,force:true})}
})
