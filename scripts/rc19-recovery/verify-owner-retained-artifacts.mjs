import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'

export const OWNER_ARCHIVES = Object.freeze({
  '01-roles-extensions-pre.sql.gz.gpg':'a026e16e959067b33660e44a647987a07d710deff7e48070942f71e1880d5c07',
  '02-full-database-117.sql.gz.gpg':'c3482a95fe79ad2e244eb41e21c623c323225f021b016379c77f1a90c85b1763',
  '03-default-acl-and-event-triggers-post.sql.gz.gpg':'782dab4ea45327c8ebed60191c53b9c64060156711f80720e6d8cd2bc35b52e4',
  '04-supabase-storage-objects.tar.gz.gpg':'8392e7ad7d8696b6057b70bac2bbe269b0a6e89930c5da5104c28b5b6532ddca',
})
export const OWNER_SIGNOFF_SHA256='c54f5f432816f96882d9a478464e7a02fbdc2703d2977b02c6b23d1375fa2725'
export async function hashFile(path) {
  const hash=createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}
export function checkRecoveryProof(proof) {
  const checks={
    artifact_version:proof.artifact_version==='rc19-w4-full-encrypted-recovery-manifest-v2',
    generated_at:proof.generated_at_utc==='2026-11-22T10:51:17.412Z',
    target:proof.target_project_ref==='egdjnpmoasarrttvhgds',
    recovery_gate:proof.recovery_gate_status==='PASS',
    receipts:proof.receipts_count===117&&proof.latest_receipt==='20261111200000',
    ledger:proof.ledger_full_row_md5==='dcd55f6c9c03f9154e97ca417e6ab2d6'&&proof.ledger_match===true,
    tables:proof.tables_verified_count===115&&Array.isArray(proof.row_count_mismatches)&&proof.row_count_mismatches.length===0,
    application_catalog:proof.constraints_and_indexes_match===true&&proof.app_catalog_parity_match===true,
    auth:proof.auth_users_and_identities_match===true,
    escrow_statement:proof.passphrase_escrow_confirmed_separate===true,
    drive_scope:proof.drive_upload_verification?.executed===false,
  }
  return {status:Object.values(checks).every(Boolean)?'MATCH':'MISMATCH',checks}
}
export async function verifyRetainedArtifacts(paths, expected={archives:OWNER_ARCHIVES,signoff:OWNER_SIGNOFF_SHA256}) {
  const archives=[]
  for (const [file,sha256] of Object.entries(expected.archives)) {
    const actual=await hashFile(join(paths.archives,file))
    archives.push({file,expected_sha256:sha256,actual_sha256:actual,matches:actual===sha256})
  }
  const proofBytes=await readFile(paths.proof)
  const proof=checkRecoveryProof(JSON.parse(proofBytes.toString('utf8')))
  const signoffs=[]
  for (const name of ['repo-signoff','shared-signoff']) {
    const actual=await hashFile(paths[name])
    signoffs.push({copy:name,expected_sha256:expected.signoff,actual_sha256:actual,matches:actual===expected.signoff})
  }
  return {schema:'rc19-owner-retained-artifact-verification/v1',
    status:archives.every(a=>a.matches)&&signoffs.every(s=>s.matches)&&proof.status==='MATCH'?'ARTIFACT_IDENTITIES_VERIFIED':'FAIL',
    evidence_scope:'read-only ciphertext/signoff hashes and Owner-manifest field comparison; no decrypt or restore',
    archives,proof_sha256:createHash('sha256').update(proofBytes).digest('hex'),owner_proof:proof,signoffs,
    full_05_20:false,full_07_07:false,passphrase_accessed:false,decryption_executed:false,production_mutation:false}
}
if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {values}=parseArgs({options:Object.fromEntries(['archives','proof','repo-signoff','shared-signoff'].map(k=>[k,{type:'string'}]))})
  try {
    if (Object.values(values).length!==4||Object.values(values).some(v=>!v)) throw new Error('REQUIRED_LOCAL_PATHS_MISSING')
    if (process.platform!=='win32'&&Object.values(values).some(v=>/^[A-Za-z]:[\\/]/u.test(v))) throw new Error('LOCAL_FILES_NOT_MOUNTED')
    const result=await verifyRetainedArtifacts(values)
    process.stdout.write(JSON.stringify(result,null,2)+'\n');process.exitCode=result.status==='ARTIFACT_IDENTITIES_VERIFIED'?0:1
  } catch(error) {
    const reason=error?.message==='LOCAL_FILES_NOT_MOUNTED'?'LOCAL_FILES_NOT_MOUNTED':error?.message==='REQUIRED_LOCAL_PATHS_MISSING'?'REQUIRED_LOCAL_PATHS_MISSING':error instanceof SyntaxError?'RECOVERY_PROOF_INVALID_JSON':'LOCAL_FILE_NOT_ACCESSIBLE_OR_INVALID'
    process.stdout.write(JSON.stringify({schema:'rc19-owner-retained-artifact-verification/v1',status:'BLOCKED',reason,full_05_20:false,full_07_07:false})+'\n');process.exitCode=1
  }
}
