import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { buildSegmentStaffingFixture } from './rc19-w4-segment-staffing-fixture.mjs'

// Consumes isolated fixtures provisioned by the existing hosted runtime. Never logs sessions/passwords.
// RC19_W4_SEGMENT_STAFFING_FIXTURE points to an owner-only JSON file, described in the handoff.
const required = name => { const s=process.env[name]; assert.ok(s,`${name}_REQUIRED`);return s }
const marker=required('RC19_W4_RUNTIME_DATABASE_MARKER')
assert.match(marker,/^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/)
const runtime=required('RC19_W4_RUNTIME_URL')
const dbUrl=required('RC19_W4_RUNTIME_DATABASE_URL')
for (const raw of [runtime,dbUrl]) assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(raw).hostname),'LOOPBACK_REQUIRED')
assert.equal(new URL(runtime).protocol,'http:')
assert.equal(new URL(runtime).port,'55421')
assert.equal(new URL(dbUrl).port,'55432')
assert.equal(new URL(dbUrl).pathname,'/postgres')
assert.equal(new URL(dbUrl).username,'postgres')
let f
const sourceSha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()

const moduleSha256=createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex')
// Match the already-reviewed Combined/KAO Docker psql pattern. No direct pg dependency.
const container=required('RC19_W4_RUNTIME_DATABASE_CONTAINER')
assert.match(container,/^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u)
assert.ok(new URL(dbUrl).password,'DATABASE_URL_PASSWORD_REQUIRED')
const quote=value=>{
 assert.equal(typeof value,'string','POSTGRES_READBACK_PARAMETER_TYPE')
 assert.match(value,/^[A-Za-z0-9_-]+$/u,'POSTGRES_READBACK_PARAMETER_INVALID')
 return "'" + value + "'"
}
const pool={
 async query(statement,params=[]){
  assert.match(statement.trim(),/^select\s/iu,'POSTGRES_READBACK_SELECT_REQUIRED')
  const sql=statement.replace(/\$(\d+)/gu,(_,index)=>{
   const value=params[Number(index)-1]
   return Array.isArray(value)?'ARRAY['+value.map(quote).join(',')+']':quote(value)
  })
  let output
  try {
   output=execFileSync('docker',['exec','-i',container,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-Atq'],{
    input:"BEGIN READ ONLY; SELECT COALESCE(json_agg(row_to_json(q)), '[]'::json)::text FROM ("+sql+") q; COMMIT;",
    encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,
   }).trim()
  } catch(e) {
   const state=String(e?.stderr??'').match(/(?:ERROR|FATAL):\s+([0-9A-Z]{5}):/u)?.[1]
   throw new Error(state?'POSTGRES_READBACK_SQLSTATE:'+state:'POSTGRES_READBACK_COMMAND_FAILED')
  }
  const rows=JSON.parse(output);assert.ok(Array.isArray(rows),'POSTGRES_READBACK_ROWS_REQUIRED')
  return {rows,rowCount:rows.length}
 },
 async end(){},
}
const allCaseIds=['SEG-01','SEG-02','SEG-03','SEG-APPROVE','SEG-04','SEG-05-AGENCY','SEG-05-BRAND','SEG-06','SEG-07','SEG-08','SEG-REASSIGN','SEG-09','SEG-CANDIDATE','SEG-10']
const requested=process.env.RC19_W4_SEGMENT_STAFFING_CASES?.split(',')??allCaseIds
assert.ok(requested.length>0&&new Set(requested).size===requested.length&&requested.every(id=>allCaseIds.includes(id)),'INVALID_SEGMENT_CASE_SELECTOR')
const selected=new Set(requested)
const setupCaseIds=new Set(['SEG-01','SEG-APPROVE','SEG-06'])
const cases=[],setupCases=[]
let setupStage='runtime_identity'
const ok = r => { if(r?.error) throw new Error('RPC_FAILED:'+(r.error.code??'UNKNOWN'));assert.ok(r?.data!==null&&r?.data!==undefined,'RPC_EMPTY_RESULT');return r.data }
const rows=async()=> (await pool.query(`select id,shift_id,staffing_segment_id,user_id,operational_role,status,version
 from public.shift_registrations where shift_id=any($1::text[]) order by id`,[f.shiftIds])).rows
const assignmentState=async()=>({registrations:await rows(),parent:(await pool.query('select id,version,registration_locked,required_host_count,required_support_count,required_technical_count from public.shifts where id=$1',[f.shiftId])).rows})
const run=async(id,fn)=>{
 if(!selected.has(id)&&!setupCaseIds.has(id))return
 const resultCases=selected.has(id)?cases:setupCases
 try{const evidence=await fn();resultCases.push({id,status:'PASS',evidence})}catch(e){
 const safe=String(e?.message??'').match(/^(?:RPC_FAILED|POSTGRES_READBACK_SQLSTATE):[0-9A-Z_]{3,20}$|^[A-Z][A-Z0-9_]{3,100}$/u)?.[0]
 const scalar=v=>v===null||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v))||(typeof v==='string'&&(/^[A-Z][A-Z0-9_]{2,100}$/u.test(v)||/^[0-9A-Z]{5}$/u.test(v)||['approved','pending','cancelled','available','removed','manually_assigned'].includes(v)))?v:null
 const location=String(e?.stack??'').match(/rc19-w4-segment-staffing-runtime\.integration\.mjs:(\d+):(\d+)/u)
 resultCases.push({id,status:'FAIL',error:safe??(e?.name==='AssertionError'?'ASSERTION_FAILED':'UNEXPECTED_ERROR'),diagnostic:{kind:['AssertionError','TypeError','Error'].includes(e?.name)?e.name:'OTHER',expected:scalar(e?.expected),actual:scalar(e?.actual),operator:/^[A-Za-z]{2,30}$/u.test(e?.operator??'')?e.operator:null,module_line:location?Number(location[1]):null}})
}}
const denied=async(client,name,args,codes)=>{const r=await client.rpc(name,args);assert.ok(r.error,'EXPECTED_DENIAL');assert.ok(codes.some(c=>r.error.message.includes(c)||r.error.code===c),`${name}:${r.error.code}:${r.error.message}`);return {code:r.error.code,message:r.error.message}}
const actors={}
const historyRead=async()=>(await pool.query(`select jsonb_build_object('assignments',(select jsonb_agg(to_jsonb(r) order by id) from shift_registrations r where id=any($1::text[])),
   'attendance',(select jsonb_agg(to_jsonb(e) order by id) from self_attendance_events e where assignment_id=any($1::text[])),
   'actual',(select jsonb_agg(to_jsonb(a) order by id) from workforce_actual_segments a where assignment_id=any($1::text[])),
   'payroll',(select jsonb_agg(to_jsonb(l) order by id) from workforce_payroll_lines l where segment_id in(select id from workforce_actual_segments where assignment_id=any($1::text[])))) payload`,[f.history.assignmentIds])).rows[0].payload

try {
 const identity=(await pool.query("select current_database() db,current_setting('server_version_num')::int version")).rows[0]
 assert.ok(identity.version>=170000&&identity.version<180000,'PG17_REQUIRED')
 assert.equal((await pool.query('select marker from public.rc19_w4_application_runtime_probe where marker=$1',[marker])).rowCount,1)
 setupStage='fixture_builder'
 f=process.env.RC19_W4_SEGMENT_STAFFING_FIXTURE ? JSON.parse(readFileSync(process.env.RC19_W4_SEGMENT_STAFFING_FIXTURE,'utf8')) : await buildSegmentStaffingFixture({pool,marker,sourceSha})
 assert.equal(f.runtimeMarker,marker);assert.equal(f.sourceSha,sourceSha,'FIXTURE_APPLICATION_SOURCE_MISMATCH')
 setupStage='actor_authentication'
 for (const [name,a] of Object.entries(f.actors)) {
  const c=createClient(runtime,required('RC19_W4_RUNTIME_ANON_KEY'),{auth:{persistSession:false,autoRefreshToken:false}})
  ok(await c.auth.signInWithPassword({email:a.email,password:a.password}))
  const u=ok(await c.auth.getUser()).user;assert.equal(u.id,a.authUserId)
  const mapped=(await pool.query('select id from public.business_users where auth_user_id=$1',[u.id])).rows
  assert.equal(mapped.length,1);assert.equal(mapped[0].id,a.businessUserId)
  actors[name]=c
 }
 const postgrest=ok(await actors.admin.from('rc19_w4_application_runtime_probe').select('marker').eq('marker',marker))
 assert.equal(postgrest.length,1,'AUTH_POSTGREST_DATABASE_IDENTITY_REQUIRED')
 const manual=async(client,user,segment,version)=>client.rpc('manual_assign_shift_staff_to_segment',{
  p_shift_id:f.shiftId,p_user_id:user,p_role:'host',p_notes:'synthetic segment integrity',
  p_expected_version:version??(await pool.query('select version from shifts where id=$1',[f.shiftId])).rows[0].version,p_staffing_segment_id:segment})
 assert.deepEqual(Object.keys(f.actors).sort(),['admin','member','second','third','support','wrongAgency','wrongBrandLeader'].sort(),'ACTOR_CARDINALITY_REQUIRED')
 assert.ok(f.overlapParentSegmentId&&f.overlapParentShiftId&&f.overlapParentShiftId!==f.shiftId,'CANONICAL_OVERLAP_PARENT_REQUIRED')
 assert.ok(f.shiftIds.includes(f.overlapParentShiftId)&&f.shiftIds.includes(f.legacyShiftId),'FIXTURE_READBACK_SCOPE_INCOMPLETE')
 setupStage='business_cases'
 const beforeHistory=f.history?.assignmentIds?.length ? await historyRead():null
 let one,three
 await run('SEG-01',async()=>{
  one=ok(await actors.member.rpc('register_for_staffing_segment',{p_segment_id:f.k01,p_role:'host'}))
  three=ok(await actors.member.rpc('register_for_staffing_segment',{p_segment_id:f.k03,p_role:'host'}))
  const persisted=(await rows()).filter(r=>[one.id,three.id].includes(r.id))
  assert.equal(persisted.length,2);assert.deepEqual(persisted.map(r=>r.staffing_segment_id).sort(),[f.k01,f.k03].sort())
  assert.ok(persisted.every(r=>r.user_id===f.actors.member.businessUserId));return persisted
 })
 await run('SEG-02',async()=>{const before=await assignmentState();const e=await denied(actors.member,'register_for_staffing_segment',{p_segment_id:f.k01,p_role:'host'},['ALREADY_REGISTERED']);assert.deepEqual(await assignmentState(),before);return e})
 await run('SEG-03',async()=>{
  // Canonical segment creation rejects same-parent overlaps; do not insert an invalid overlapping segment.
  // Test this through the actual creation RPC, then exercise the unchanged cross-parent conflict policy.
  assert.ok(f.overlapCreate?.p_data?.title&&Array.isArray(f.overlapCreate?.p_segments),'OVERLAP_CREATE_FIXTURE_REQUIRED')
  const title=f.overlapCreate.p_data.title
  const readParent=async()=>(await pool.query('select id,version from public.shifts where title=$1 order by id',[title])).rows
  const beforeParent=await readParent();assert.equal(beforeParent.length,0,'OVERLAP_TITLE_ALREADY_EXISTS')
  const invalid=await actors.admin.rpc('create_shift_with_staffing_segments',f.overlapCreate)
  assert.equal(invalid.error?.code,'23P01','OVERLAP_CREATION_SQLSTATE')
  assert.equal(invalid.error?.message,'STAFFING_SEGMENTS_OVERLAP','OVERLAP_CREATION_REASON')
  assert.deepEqual(await readParent(),beforeParent,'OVERLAP_CREATION_CHANGED_PARENT')
  const before=await assignmentState()
  const e=await denied(actors.member,'register_for_staffing_segment',{p_segment_id:f.overlapParentSegmentId,p_role:'host'},['SHIFT_CONFLICT'])
  assert.deepEqual(await assignmentState(),before)
  return {invalidSegmentCreation:{code:invalid.error.code,message:invalid.error.message},crossParentDenial:e}
 })
 await run('SEG-APPROVE',async()=>{
  assert.ok(one&&three,'SEG01_PREREQUISITE')
  ok(await actors.admin.rpc('approve_shift_registration',{p_registration_id:one.id,p_notes:null,p_expected_version:one.version}))
  const bulk=ok(await actors.admin.rpc('bulk_review_shift_registrations',{p_registration_ids:[three.id],p_action:'approve',p_notes:null,p_expected_versions:{[three.id]:three.version}}))
  assert.equal(bulk.length,1);assert.equal(bulk[0].success,true)
  const persisted=(await rows()).filter(r=>[one.id,three.id].includes(r.id));assert.ok(persisted.every(r=>r.status==='approved'));return persisted
 })
 await run('SEG-04',async()=>{const before=await assignmentState();const r=await manual(actors.admin,f.actors.second.businessUserId,f.k01);assert.ok(r.error);assert.match(r.error.message,/STAFFING_SEGMENT_FULL|STAFFING_CAPACITY_EXCEEDED/);assert.deepEqual(await assignmentState(),before);return {code:r.error.code}})
 await run('SEG-05-AGENCY',async()=>{const before=await assignmentState();const r=await manual(actors.admin,f.actors.wrongAgency.businessUserId,f.k02);assert.ok(r.error);assert.match(r.error.message,/AGENCY/);assert.deepEqual(await assignmentState(),before);return {code:r.error.code}})
 await run('SEG-05-BRAND',async()=>{const before=await assignmentState();const r=await manual(actors.wrongBrandLeader,f.actors.second.businessUserId,f.k02);assert.ok(r.error);assert.match(r.error.message,/BRAND|PERMISSION/);assert.deepEqual(await assignmentState(),before);return {code:r.error.code}})
 await run('SEG-06',async()=>{const version=(await pool.query('select version from shifts where id=$1',[f.shiftId])).rows[0].version;
  const results=await Promise.all([manual(actors.admin,f.actors.second.businessUserId,f.k02,version),manual(actors.admin,f.actors.second.businessUserId,f.k02,version)])
  assert.equal(results.filter(r=>!r.error).length,1)
  const rejected=results.find(r=>r.error)?.error;assert.ok(rejected);assert.ok(['23505','P0001'].includes(rejected.code));assert.ok(['ALREADY_REGISTERED','STALE_WRITE'].includes(rejected.message),'CONCURRENT_REJECTION_REASON')
  const persisted=(await rows()).filter(r=>r.user_id===f.actors.second.businessUserId&&r.staffing_segment_id===f.k02&&['approved','manually_assigned'].includes(r.status));assert.equal(persisted.length,1);return {responses:results.map(r=>({code:r.error?.code??'OK'})),persisted}
 })
 await run('SEG-07',async()=>{const before=await assignmentState();const wrongVersion=(await pool.query('select version from shifts where id=$1',[f.shiftId])).rows[0].version+1;const r=await manual(actors.admin,f.actors.third.businessUserId,f.k02,wrongVersion);assert.ok(r.error);assert.equal(r.error.code,'P0001','STALE_ASSIGNMENT_SQLSTATE');assert.equal(r.error.message,'STALE_WRITE','STALE_ASSIGNMENT_REASON');assert.deepEqual(await assignmentState(),before);return {code:r.error.code}})
 await run('SEG-08',async()=>{
  assert.ok(f.actors.support,'SUPPORT_FIXTURE_REQUIRED')
  for(const segmentId of [f.k01,f.k02,f.k03]) {
   const v=(await pool.query('select version from shifts where id=$1',[f.shiftId])).rows[0].version
   ok(await actors.admin.rpc('manual_assign_shift_staff_to_segment',{p_shift_id:f.shiftId,p_user_id:f.actors.support.businessUserId,p_role:'support',p_notes:'Synthetic fill capacity before cancellation',p_expected_version:v,p_staffing_segment_id:segmentId}))
  }
  assert.equal((await pool.query('select registration_locked from shifts where id=$1',[f.shiftId])).rows[0].registration_locked,true,'FULL_ROSTER_LOCK_REQUIRED')
  assert.ok(one);const r=(await rows()).find(r=>r.id===one.id)
  const lockedBefore=await assignmentState()
  const lockedDenial=await denied(actors.member,'cancel_own_shift_registration',{p_registration_id:r.id,p_notes:'Must deny while fully locked',p_expected_version:r.version},['CANCELLATION_CLOSED'])
  assert.deepEqual(await assignmentState(),lockedBefore,'LOCKED_CANCEL_MUST_NOT_MUTATE')
  const supportK01=(await rows()).find(x=>x.staffing_segment_id===f.k01&&x.operational_role==='support'&&x.status==='manually_assigned');assert.ok(supportK01)
  ok(await actors.admin.rpc('remove_shift_staffing',{p_registration_id:supportK01.id,p_notes:'Authorized synthetic staffing removal to reopen registration',p_expected_version:supportK01.version}))
  assert.equal((await pool.query('select registration_locked from shifts where id=$1',[f.shiftId])).rows[0].registration_locked,false,'MANAGER_REMOVAL_MUST_UNLOCK')
  ok(await actors.member.rpc('cancel_own_shift_registration',{p_registration_id:r.id,p_notes:'synthetic cancellation',p_expected_version:r.version}));
  const after=await rows();assert.equal(after.find(x=>x.id===r.id).status,'cancelled');assert.equal(after.filter(x=>x.staffing_segment_id===f.k01&&x.operational_role==='host'&&['approved','manually_assigned'].includes(x.status)).length,0)
  const supports=after.filter(x=>x.user_id===f.actors.support.businessUserId&&x.operational_role==='support'&&x.status==='manually_assigned')
  assert.deepEqual(supports.map(x=>x.staffing_segment_id).sort(),[f.k02,f.k03].sort(),'CANCELLATION_MUST_PRESERVE_OTHER_SUPPORT_ASSIGNMENTS')
  assert.equal((await pool.query('select registration_locked from shifts where id=$1',[f.shiftId])).rows[0].registration_locked,false);assert.equal(after.find(x=>x.id===supportK01.id).status,'removed');return {lockedDenial,managerRemovedSupportId:supportK01.id,after}
 })
 await run('SEG-REASSIGN',async()=>{
  const old=(await rows()).find(r=>r.user_id===f.actors.second.businessUserId&&r.staffing_segment_id===f.k02&&r.status==='manually_assigned');assert.ok(old)
  const shift=(await pool.query('select version from shifts where id=$1',[f.shiftId])).rows[0]
  const effectiveAt=(await pool.query('select statement_timestamp() as now')).rows[0].now
  const result=ok(await actors.admin.rpc('replace_shift_assignment',{
   p_shift_id:f.shiftId,p_staffing_segment_id:f.k02,p_registration_id:old.id,p_replacement_user_id:f.actors.member.businessUserId,
   p_role:'host',p_expected_shift_version:shift.version,p_expected_registration_version:old.version,p_effective_at:effectiveAt,
   p_reason:'synthetic segment integrity',p_is_emergency:false,p_idempotency_key:randomUUID()}))
  const persisted=await rows();assert.equal(persisted.find(r=>r.id===old.id).status,'removed')
  const active=persisted.filter(r=>r.staffing_segment_id===f.k02&&r.operational_role==='host'&&['approved','manually_assigned'].includes(r.status));assert.equal(active.length,1);assert.equal(active[0].user_id,f.actors.member.businessUserId)
  return {replacementId:result.replacement_id,old:old.id,active}
 })
 // Pre-existing isolated history must be supplied; zero history cannot pass preservation.
 await run('SEG-09',async()=>{
  assert.ok(f.history?.assignmentIds?.length&&f.history.beforeFingerprint,'HISTORICAL_FIXTURE_REQUIRED')
  const hist=await historyRead()
  assert.ok(hist.attendance?.length&&hist.actual?.length&&hist.payroll?.length,'NONEMPTY_HISTORY_REQUIRED')
  const fingerprint=createHash('sha256').update(JSON.stringify(hist)).digest('hex');assert.equal(fingerprint,f.history.beforeFingerprint);assert.deepEqual(hist,beforeHistory);return {fingerprint}
 })
 await run('SEG-CANDIDATE',async()=>{
  const page=ok(await actors.admin.rpc('search_staffing_candidates',{p_shift_id:f.shiftId,p_role:'host',p_search:f.memberSearch,p_limit:50,p_offset:0,p_staffing_segment_id:f.k01}))
  const item=page.items.find(r=>r.user_id===f.actors.member.businessUserId);assert.ok(item);assert.equal(item.availability,'available');return {item,total:page.total}
 })
 await run('SEG-10',async()=>{
  assert.ok(f.legacyShiftId,'LEGACY_FIXTURE_REQUIRED')
  const r=ok(await actors.third.rpc('register_for_shift',{p_shift_id:f.legacyShiftId,p_role:'host'}))
  const persisted=(await pool.query('select id,user_id,staffing_segment_id,status from shift_registrations where id=$1',[r.id])).rows[0]
  assert.equal(persisted.staffing_segment_id,null);assert.equal(persisted.user_id,f.actors.third.businessUserId)
  const e=await denied(actors.third,'register_for_shift',{p_shift_id:f.legacyShiftId,p_role:'host'},['ALREADY_REGISTERED']);return {persisted,denial:e}
 })
 writeFileSync(required('RC19_W4_SEGMENT_STAFFING_EVIDENCE'),JSON.stringify({schema:'rc19-w4-segment-staffing/v1',sourceSha,moduleSha256,runtimeMarker:marker,identity,actors:Object.fromEntries(Object.entries(f.actors).map(([n,a])=>[n,{authUserId:a.authUserId,businessUserId:a.businessUserId}])),fixture:{shiftId:f.shiftId,k01:f.k01,k02:f.k02,k03:f.k03,overlapParentShiftId:f.overlapParentShiftId,overlapParentSegmentId:f.overlapParentSegmentId},selectedCaseIds:requested,setupCases,cases},null,2),{mode:0o600})
 const expected=requested
 assert.deepEqual(cases.map(c=>c.id).sort(),expected.sort(),'SEGMENT_CASE_CARDINALITY_MISMATCH')
 assert.ok([...setupCases,...cases].every(c=>c.status==='PASS'),'SEGMENT_STAFFING_ACCEPTANCE_FAILED_SEE_EVIDENCE')
} catch(e) {
 const scalar=v=>v===null||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v))||(typeof v==='string'&&/^[A-Z][A-Z0-9_]{2,100}$/u.test(v))?v:null
 const location=String(e?.stack??'').match(/rc19-w4-segment-staffing-(fixture\.mjs|runtime\.integration\.mjs):(\d+):(\d+)/u)
 const safeCode=String(e?.message??'').match(/\b(?:SEGMENT|HISTORY|TEMPORAL|POSTGRES|DATABASE|RUNTIME)_[A-Z0-9_]{3,100}(?::[A-Z0-9_]{3,100}){0,2}\b/u)?.[0]??null
 const sqlReason=String(e?.stderr??'').match(/\b(?:RC19|TEMPORAL|SHIFT|STAFFING|WORKFORCE|AGENCY)_[A-Z0-9_]{3,100}\b/u)?.[0]??null
 const diagnostic={stage:setupStage,kind:['AssertionError','TypeError','Error'].includes(e?.name)?e.name:'OTHER',code:safeCode,sql_reason:sqlReason,expected:scalar(e?.expected),actual:scalar(e?.actual),module_file:location?location[1]:null,module_line:location?Number(location[2]):null}
 console.error('SEGMENT_SETUP_DIAGNOSTIC '+JSON.stringify(diagnostic))
 throw e
} finally {for(const c of Object.values(actors))await c.auth.signOut();await pool.end()}
