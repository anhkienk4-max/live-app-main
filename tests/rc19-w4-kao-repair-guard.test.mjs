import test from 'node:test'
import assert from 'node:assert/strict'
import { assessKaoRepair, TARGET, DEPENDENCIES } from '../scripts/rc19-w4-kao-repair-guard.mjs'

function fixture() {
  const source_sha256 = 'a'.repeat(64)
  const approved = { source_sha256, actor_id: 'admin_fixture', brand_id: 'kao_fixture', platform_id: 'shp_fixture', expected_version: 7 }
  const snapshot = { source_sha256, actor: { id: approved.actor_id, active: true, permission: 'admin' },
    shift: { id: TARGET.shift_id, title: TARGET.external_code, import_batch_id: TARGET.batch_id, brand_id: approved.brand_id, platform_id: approved.platform_id, deleted_at: null, archived_at: null, status: 'completed', version: 7, date: '2026-01-11', start_at: '2026-01-11T03:00:00Z', end_at: '2026-01-11T11:00:00Z' },
    batch: { id: TARGET.batch_id, status: 'confirmed', total_rows: 1, imported_rows: 1 },
    source_row: { batch_id: TARGET.batch_id, row_number: 2, shift_id: TARGET.shift_id, outcome: 'imported' },
    segments: [], collision_count: 0, dependency_inventory_complete: true,
    dependencies: Object.fromEntries(DEPENDENCIES.map(key=>[key,0])) }
  return { snapshot, approved }
}
const deny = (mutate, code, mode = 'repair') => { const {snapshot,approved}=fixture(); mutate(snapshot,approved); const result=assessKaoRepair(snapshot,approved,mode); assert.equal(result.status,'BLOCKED'); assert.ok(result.errors.includes(code), result.errors.join(',')); assert.equal(result.production_authorized,false) }
test('matching repair snapshot never authorizes production',()=>{const {snapshot,approved}=fixture(); assert.deepEqual(assessKaoRepair(snapshot,approved),{status:'SNAPSHOT_MATCH_ONLY',errors:[],production_authorized:false})})
test('wrong batch receipt',()=>deny(s=>{s.source_row.batch_id='other'},'RECEIPT_IDENTITY_MISMATCH'))
test('wrong platform',()=>deny(s=>{s.shift.platform_id='other'},'BRAND_PLATFORM_MISMATCH'))
test('source mutation',()=>deny(s=>{s.source_sha256='b'.repeat(64)},'SOURCE_FINGERPRINT_MISMATCH'))
test('no implicit admin fallback',()=>deny(s=>{s.actor.id='another'},'EXPLICIT_ADMIN_REQUIRED'))
test('stale version',()=>deny(s=>{s.shift.version++},'STALE_SHIFT_VERSION'))
test('missing dependency inventory',()=>deny(s=>{delete s.dependency_inventory_complete},'DEPENDENCY_INVENTORY_UNVERIFIED'))
for(const key of DEPENDENCIES) test('blocks dependency '+key,()=>deny(s=>{s.dependencies[key]=1},'DEPENDENCY_'+key.toUpperCase()+'_BLOCKED'))
test('missing dependency count is not zero',()=>deny(s=>{delete s.dependencies.reports},'DEPENDENCY_REPORTS_BLOCKED'))
test('collision',()=>deny(s=>{s.collision_count=1},'COLLISION_OR_UNVERIFIED'))
function repaired(s,a) {
  Object.assign(s.shift,{date:'2026-11-01',start_at:'2026-11-01T03:00:00Z',end_at:'2026-11-01T11:00:00Z',required_host_count:2,required_support_count:1,required_technical_count:0,version:8})
  s.segments=[[1,'03','04',1],[2,'04','09',2],[3,'09','11',1]].map(([i,start,end,h])=>({id:'seg'+i,shift_id:TARGET.shift_id,segment_index:i,start_at:`2026-11-01T${start}:00:00Z`,end_at:`2026-11-01T${end}:00:00Z`,required_host_count:h,required_support_count:1,required_technical_count:0,version:1}))
  a.post_repair_shift=structuredClone(s.shift); a.post_repair_segments=structuredClone(s.segments)
}
test('matching rollback snapshot never authorizes production',()=>{const {snapshot,approved}=fixture();repaired(snapshot,approved);assert.equal(assessKaoRepair(snapshot,approved,'rollback').status,'SNAPSHOT_MATCH_ONLY')})
test('rollback blocks same-count child change',()=>deny((s,a)=>{repaired(s,a);s.segments[1].version++},'POST_REPAIR_SEGMENTS_CHANGED','rollback'))
test('rollback blocks wrong slot capacities',()=>deny((s,a)=>{repaired(s,a);s.segments[1].required_host_count=1},'REPAIRED_SEGMENT_CONTRACT_MISMATCH','rollback'))
test('rollback blocks parent drift without version bump',()=>deny((s,a)=>{repaired(s,a);s.shift.title='changed'},'POST_REPAIR_PARENT_CHANGED','rollback'))

test('new nonzero dependency group blocks repair',()=>deny(s=>{s.dependencies.future_table=1},'ADDITIONAL_DEPENDENCY_BLOCKED'))
test('unknown dependency count must be verified numeric zero',()=>deny(s=>{s.dependencies.future_table=null},'ADDITIONAL_DEPENDENCY_BLOCKED'))
test('additional verified zero dependencies are accepted',()=>{const {snapshot,approved}=fixture();snapshot.dependencies.future_table=0;assert.equal(assessKaoRepair(snapshot,approved).status,'SNAPSHOT_MATCH_ONLY')})
test('dependency counts must be an own-property record',()=>deny(s=>{s.dependencies=Object.create(s.dependencies)},'DEPENDENCY_INVENTORY_UNVERIFIED'))
test('rollback blocks newly discovered references',()=>deny((s,a)=>{repaired(s,a);s.dependencies.future_table=1},'ADDITIONAL_DEPENDENCY_BLOCKED','rollback'))
for(const malformed of [null, 0, 'segment', [], {}]) test('rollback rejects malformed segment: '+JSON.stringify(malformed),()=>deny((s,a)=>{repaired(s,a);s.segments[1]=malformed},'SEGMENTS_UNVERIFIED','rollback'))
