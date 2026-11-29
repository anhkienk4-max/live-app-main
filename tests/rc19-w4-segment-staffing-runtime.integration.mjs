import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { Pool } from 'pg'

// Consumes isolated fixtures provisioned by the existing hosted runtime. Never logs sessions/passwords.
// RC19_W4_SEGMENT_STAFFING_FIXTURE points to an owner-only JSON file, described in the handoff.
const required = name => { const s=process.env[name]; assert.ok(s,`${name}_REQUIRED`);return s }
const marker=required('RC19_W4_RUNTIME_DATABASE_MARKER')
assert.match(marker,/^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/)
const runtime=required('RC19_W4_RUNTIME_URL')
const dbUrl=required('RC19_W4_RUNTIME_DATABASE_URL')
for (const raw of [runtime,dbUrl]) assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(raw).hostname),'LOOPBACK_REQUIRED')
assert.equal(new URL(runtime).protocol,'http:')
assert.equal(new URL(runtime).port,'54321')
assert.equal(new URL(dbUrl).port,'55432')
assert.equal(new URL(dbUrl).pathname,'/postgres')
assert.equal(new URL(dbUrl).username,'postgres')
const f=JSON.parse(readFileSync(required('RC19_W4_SEGMENT_STAFFING_FIXTURE'),'utf8'))
assert.equal(f.runtimeMarker,marker)
const sourceSha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
assert.equal(f.sourceSha,sourceSha,'FIXTURE_APPLICATION_SOURCE_MISMATCH')
const moduleSha256=createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex')
const pool=new Pool({connectionString:dbUrl,max:2})
const cases=[]
const ok = r => { assert.ifError(r.error);return r.data }
const rows=async()=> (await pool.query(`select id,shift_id,staffing_segment_id,user_id,operational_role,status,version
 from public.shift_registrations where shift_id=any($1::text[]) order by id`,[f.shiftIds])).rows
const run=async(id,fn)=>{try{const evidence=await fn();cases.push({id,status:'PASS',evidence})}catch(e){cases.push({id,status:'FAIL',error:e.code??e.message})}}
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
 const beforeHistory=f.history?.assignmentIds?.length ? await historyRead():null
 let one,three
 await run('SEG-01',async()=>{
  one=ok(await actors.member.rpc('register_for_staffing_segment',{p_segment_id:f.k01,p_role:'host'}))
  three=ok(await actors.member.rpc('register_for_staffing_segment',{p_segment_id:f.k03,p_role:'host'}))
  const persisted=(await rows()).filter(r=>[one.id,three.id].includes(r.id))
  assert.equal(persisted.length,2);assert.deepEqual(persisted.map(r=>r.staffing_segment_id).sort(),[f.k01,f.k03].sort())
  assert.ok(persisted.every(r=>r.user_id===f.actors.member.businessUserId));return persisted
 })
 await run('SEG-02',async()=>{const before=await rows();const e=await denied(actors.member,'register_for_staffing_segment',{p_segment_id:f.k01,p_role:'host'},['ALREADY_REGISTERED']);assert.deepEqual(await rows(),before);return e})
 await run('SEG-03',async()=>{const before=await rows();const e=await denied(actors.member,'register_for_staffing_segment',{p_segment_id:f.overlap,p_role:'host'},['SHIFT_CONFLICT']);assert.deepEqual(await rows(),before);return e})
 await run('SEG-APPROVE',async()=>{
  assert.ok(one&&three,'SEG01_PREREQUISITE')
  ok(await actors.admin.rpc('approve_shift_registration',{p_registration_id:one.id,p_notes:null,p_expected_version:one.version}))
  const bulk=ok(await actors.admin.rpc('bulk_review_shift_registrations',{p_registration_ids:[three.id],p_action:'approve',p_notes:null,p_expected_versions:{[three.id]:three.version}}))
  assert.equal(bulk.length,1);assert.equal(bulk[0].success,true)
  const persisted=(await rows()).filter(r=>[one.id,three.id].includes(r.id));assert.ok(persisted.every(r=>r.status==='approved'));return persisted
 })
 await run('SEG-04',async()=>{const before=await rows();const r=await manual(actors.admin,f.actors.second.businessUserId,f.k01);assert.ok(r.error);assert.match(r.error.message,/STAFFING_SEGMENT_FULL|STAFFING_CAPACITY_EXCEEDED/);assert.deepEqual(await rows(),before);return {code:r.error.code}})
 await run('SEG-05-AGENCY',async()=>{const before=await rows();const r=await manual(actors.admin,f.actors.wrongAgency.businessUserId,f.k03);assert.ok(r.error);assert.match(r.error.message,/AGENCY/);assert.deepEqual(await rows(),before);return {code:r.error.code}})
 await run('SEG-05-BRAND',async()=>{const before=await rows();const r=await manual(actors.wrongBrandLeader,f.actors.second.businessUserId,f.k02);assert.ok(r.error);assert.match(r.error.message,/BRAND|PERMISSION/);assert.deepEqual(await rows(),before);return {code:r.error.code}})
 await run('SEG-06',async()=>{const version=(await pool.query('select version from shifts where id=$1',[f.shiftId])).rows[0].version;
  const results=await Promise.all([manual(actors.admin,f.actors.second.businessUserId,f.k02,version),manual(actors.admin,f.actors.second.businessUserId,f.k02,version)])
  assert.equal(results.filter(r=>!r.error).length,1)
  const persisted=(await rows()).filter(r=>r.user_id===f.actors.second.businessUserId&&r.staffing_segment_id===f.k02&&['approved','manually_assigned'].includes(r.status));assert.equal(persisted.length,1);return {responses:results.map(r=>({code:r.error?.code??'OK'})),persisted}
 })
 await run('SEG-07',async()=>{const before=await rows();const wrongVersion=(await pool.query('select version from shifts where id=$1',[f.shiftId])).rows[0].version+1;const r=await manual(actors.admin,f.actors.third.businessUserId,f.k02,wrongVersion);assert.ok(r.error);assert.match(r.error.message,/VERSION/);assert.deepEqual(await rows(),before);return {code:r.error.code}})
 await run('SEG-08',async()=>{assert.ok(one);const r=(await rows()).find(r=>r.id===one.id);ok(await actors.member.rpc('cancel_own_shift_registration',{p_registration_id:r.id,p_notes:'synthetic cancellation',p_expected_version:r.version}));
  const after=await rows();assert.equal(after.find(x=>x.id===r.id).status,'cancelled');assert.equal(after.filter(x=>x.staffing_segment_id===f.k01&&['approved','manually_assigned'].includes(x.status)).length,0)
  assert.equal((await pool.query('select registration_locked from shifts where id=$1',[f.shiftId])).rows[0].registration_locked,false);return after
 })
 await run('SEG-REASSIGN',async()=>{
  const old=(await rows()).find(r=>r.user_id===f.actors.second.businessUserId&&r.staffing_segment_id===f.k02&&r.status==='manually_assigned');assert.ok(old)
  const shift=(await pool.query('select version from shifts where id=$1',[f.shiftId])).rows[0]
  const start=(await pool.query('select start_at from shift_staffing_segments where id=$1',[f.k02])).rows[0].start_at
  const result=ok(await actors.admin.rpc('replace_shift_assignment',{
   p_shift_id:f.shiftId,p_staffing_segment_id:f.k02,p_registration_id:old.id,p_replacement_user_id:f.actors.member.businessUserId,
   p_role:'host',p_expected_shift_version:shift.version,p_expected_registration_version:old.version,p_effective_at:start,
   p_reason:'synthetic segment integrity',p_is_emergency:false,p_idempotency_key:randomUUID()}))
  const persisted=await rows();assert.equal(persisted.find(r=>r.id===old.id).status,'removed')
  const active=persisted.filter(r=>r.staffing_segment_id===f.k02&&['approved','manually_assigned'].includes(r.status));assert.equal(active.length,1);assert.equal(active[0].user_id,f.actors.member.businessUserId)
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
 writeFileSync(required('RC19_W4_SEGMENT_STAFFING_EVIDENCE'),JSON.stringify({schema:'rc19-w4-segment-staffing/v1',sourceSha,moduleSha256,runtimeMarker:marker,identity,actors:Object.fromEntries(Object.entries(f.actors).map(([n,a])=>[n,{authUserId:a.authUserId,businessUserId:a.businessUserId}])),fixture:{shiftId:f.shiftId,k01:f.k01,k02:f.k02,k03:f.k03,overlap:f.overlap},cases},null,2),{mode:0o600})
 assert.ok(cases.every(c=>c.status==='PASS'),'SEGMENT_STAFFING_ACCEPTANCE_FAILED_SEE_EVIDENCE')
} finally {for(const c of Object.values(actors))await c.auth.signOut();await pool.end()}
