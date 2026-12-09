import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { verifyReportArtifactReadback, reconcileConcurrentReportArtifact } from '../lib/server/reportArtifactReadback.ts'
const bytes = new Uint8Array([1,2,3]), checksum = createHash('sha256').update(bytes).digest('hex'), mime = 'application/pdf'
const row = { id:'stored-1', provider:'google_drive', external_file_id:'file-1', external_parent_id:'parent-1', checksum_sha256:checksum, mime_type:mime, size_bytes:3 }
const meta = { id:'file-1', kind:'file', parent_ids:['parent-1'], trashed:false, mime_type:mime, size_bytes:3 }
const verify = (r = row, m = meta, b = bytes) => verifyReportArtifactReadback({getMetadata:async()=>m,read:async()=>b},r,'google_drive','parent-1',checksum,3,mime)
test('valid provider metadata and bytes', async()=>{assert.deepEqual(await verify(),bytes)})
for(const [key,value] of [['id','other'],['kind','folder'],['trashed',true],['trashed',undefined],['parent_ids',['other']],['parent_ids',['parent-1','other']],['mime_type',undefined],['mime_type','text/plain'],['size_bytes',undefined],['size_bytes',4]]) test('provider rejects '+key+' '+JSON.stringify(value),async()=>assert.rejects(verify(row,{...meta,[key]:value}),/READBACK_FAILED/))
for(const [key,value] of [['provider','onedrive'],['external_file_id',''],['external_parent_id','other'],['checksum_sha256','wrong'],['mime_type','text/plain'],['size_bytes',4]]) test('receipt rejects '+key,async()=>assert.rejects(verify({...row,[key]:value}),/READBACK_FAILED/))
test('unknown Drive trash state denies before content read', async()=>{
  let reads=0
  await assert.rejects(verifyReportArtifactReadback({getMetadata:async()=>({...meta,trashed:undefined}),read:async()=>{reads++;return bytes}},row,'google_drive','parent-1',checksum,3,mime),/READBACK_FAILED/)
  assert.equal(reads,0)
})
test('OneDrive retains its provider-specific metadata contract',async()=>{
  assert.deepEqual(await verifyReportArtifactReadback({getMetadata:async()=>({...meta,trashed:undefined}),read:async()=>bytes},{...row,provider:'onedrive'},'onedrive','parent-1',checksum,3,mime),bytes)
})
test('corrupt content rejected',async()=>assert.rejects(verify(row,meta,new Uint8Array([1,2,4])),/READBACK_FAILED/))
test('truncated content rejected',async()=>assert.rejects(verify(row,meta,new Uint8Array([1,2])),/READBACK_FAILED/))
const race = (winner, overrides={}) => {
  const effects=[]
  const promise=reconcileConcurrentReportArtifact({winner,uploaded:{provider:'google_drive',external_file_id:'uploaded-1'},cleanup:async()=>{effects.push('cleanup')},verify:async()=>{effects.push('verify')},hasDeletion:async()=>{effects.push('deletion');return false},...overrides})
  return {effects,promise}
}
test('distinct winning receipt verified after cleanup',async()=>{const r=race(row);assert.equal(await r.promise,row);assert.deepEqual(r.effects,['cleanup','deletion','verify','deletion'])})
test('lost response preserves winning file',async()=>{const r=race({...row,external_file_id:'uploaded-1'});await r.promise;assert.deepEqual(r.effects,['deletion','verify','deletion'])})
test('invalid winning readback fails',async()=>{const r=race(row,{verify:async()=>{throw new Error('REPORT_ARTIFACT_PROVIDER_READBACK_FAILED')}});await assert.rejects(r.promise,/READBACK_FAILED/);assert.deepEqual(r.effects,['cleanup','deletion'])})
test('deletion in progress fails',async()=>{const r=race(row,{hasDeletion:async()=>true});await assert.rejects(r.promise,/DELETE_IN_PROGRESS/);assert.deepEqual(r.effects,['cleanup'])})
test('different provider cleaned then denied',async()=>{const r=race({...row,provider:'onedrive',external_file_id:'uploaded-1'});await assert.rejects(r.promise,/PROVIDER_CONFLICT/);assert.deepEqual(r.effects,['cleanup'])})
test('cleanup failure does not report success',async()=>{const r=race(row,{cleanup:async()=>{throw Error('failed')}});await assert.rejects(r.promise,/UPLOAD_CLEANUP_FAILED/);assert.deepEqual(r.effects,[])})

test('deletion started during winner readback denies success',async()=>{let checks=0;const r=race(row,{hasDeletion:async()=>++checks===2});await assert.rejects(r.promise,/DELETE_IN_PROGRESS/);assert.equal(checks,2)})
