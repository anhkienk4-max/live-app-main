import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { seedTemporalAgencyFixture, seedTemporalAttendanceFixture } from './rc19-w4-temporal-agency-fixture.mjs'
import { createAuthIdentity, isAuthBusinessIdentityConsistent, mapAuthIdentityToBusinessUser } from '../lib/auth/authIdentity.ts'
import { createWorkforceActualHandler } from '../lib/server/workforceActualHandler.ts'
import { createWorkforcePayrollHandler } from '../lib/server/workforcePayrollHandler.ts'
import { createSupabaseShiftRepository } from '../lib/services/supabaseShiftService.ts'

const required=name=>{assert.ok(process.env[name],`${name}_REQUIRED`);return process.env[name]}
const requireOk=(r,label)=>{if(r.error){const reason=String(r.error.message??'').match(/^[A-Z][A-Z0-9_]{2,100}$/u)?.[0];throw new Error(`${label}:${r.error.code}${reason?':'+reason:''}`)};assert.ok(r.data!==null&&r.data!==undefined,label);return r.data}
const apiRequest=(path,token,body)=>new Request(`http://127.0.0.1${path}`,{method:'POST',headers:{Origin:'http://127.0.0.1',Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)})
const responseBody=async(r,label,status=200)=>{const b=await r.json();assert.equal(r.status,status,`${label}:${b.error?.code??r.status}`);return b}
async function seedActor(service, runtimeUrl, anonKey, name, permission, operationalRoles = []) {
  const authUserId = randomUUID()
  const businessUserId = `tpay_${randomUUID().replaceAll('-', '').slice(0, 24)}`
  const email = `${businessUserId}@example.test`
  const password = `${randomUUID()}Aa9!`
  const created = await service.auth.admin.createUser({
    id: authUserId,
    email,
    password,
    email_confirm: true,
    app_metadata: { system_permission: permission, business_user_id: businessUserId },
    user_metadata: { full_name: `Temporal Payroll ${name}` },
  })
  assert.ifError(created.error)
  const inserted = await service.from('business_users').insert({
    id: businessUserId,
    auth_user_id: authUserId,
    email,
    full_name: `Temporal Payroll ${name}`,
    role: permission === 'member' ? 'staff' : permission,
    system_permission: permission,
    operational_roles: operationalRoles,
    status: 'active',
    account_status: 'active',
    email_verified: true,
    auth_provider: 'email',
  }).select('id,auth_user_id,email,full_name,role,system_permission,operational_roles,status,account_status,email_verified,auth_provider,join_date,created_at,updated_at').single()
  if (inserted.error) {
    await service.auth.admin.deleteUser(authUserId)
    assert.ifError(inserted.error)
  }

  const sessionClient = createClient(runtimeUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const signedIn = await sessionClient.auth.signInWithPassword({ email, password })
  assert.ifError(signedIn.error)
  const token = signedIn.data.session?.access_token
  assert.ok(token, `${name}:GOTRUE_SESSION_REQUIRED`)
  const verified = await sessionClient.auth.getUser(token)
  assert.ifError(verified.error)
  const identity = createAuthIdentity(verified.data.user)
  assert.ok(identity, `${name}:AUTH_IDENTITY_REQUIRED`)
  assert.equal(identity.business_user_id, businessUserId)
  assert.equal(identity.system_permission, permission)
  assert.ok(isAuthBusinessIdentityConsistent(identity, inserted.data))
  assert.ok(mapAuthIdentityToBusinessUser(identity, [inserted.data]))
  return { authUserId, businessUserId, email, password, permission, client: sessionClient, token }
}

// Canonical APIs create all parents/segments. Privileged setup is limited to
// synthetic actors, authoritative Agency records and synthetic attendance history.
export async function buildSegmentStaffingFixture({pool,marker,sourceSha}) {
 const runtimeUrl=required('RC19_W4_RUNTIME_URL'),anonKey=required('RC19_W4_RUNTIME_ANON_KEY')
 const databaseContainer=required('RC19_W4_RUNTIME_DATABASE_CONTAINER')
 assert.equal(new URL(runtimeUrl).port,'55421','SEGMENT_RUNTIME_PORT')
 assert.match(marker,/^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u)
 assert.match(sourceSha,/^[a-f0-9]{40}$/u)
 const identity=(await pool.query("select current_database() as database,current_setting('server_version_num')::int as version")).rows[0]
 assert.equal(identity.database,'postgres','SEGMENT_FIXTURE_DATABASE_MISMATCH')
 assert.equal(Math.trunc(identity.version/10000),17,'SEGMENT_FIXTURE_PG17_REQUIRED')
 assert.equal((await pool.query('select marker from public.rc19_w4_application_runtime_probe where marker=$1',[marker])).rows.length,1,'SEGMENT_FIXTURE_MARKER_MISMATCH')
 const service=createClient(runtimeUrl,required('RC19_W4_RUNTIME_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}})
 assert.equal(requireOk(await service.from('rc19_w4_application_runtime_probe').select('marker').eq('marker',marker),'POSTGREST_IDENTITY').length,1)
 const settings=(await pool.query('select require_registration_approval from public.system_settings limit 1')).rows[0]
 assert.equal(settings?.require_registration_approval,true,'SEGMENT_APPROVAL_MODE_REQUIRED')
 const names={admin:'admin',reviewer:'admin',member:'member',second:'member',third:'member',support:'member',wrongAgency:'member',wrongBrandLeader:'leader'}
 const actors=Object.fromEntries(await Promise.all(Object.entries(names).map(async([n,p])=>[n,await seedActor(service,runtimeUrl,anonKey,`Segment_${n}`,p,p==='member'?[n==='support'?'support':'host']:[])])))
 const creator=actors.admin, administrator=actors.reviewer, member=actors.member
 const brandId=`brand_tpay_${randomUUID().replaceAll('-','').slice(0,20)}`
 const otherBrandId=`brand_tpay_${randomUUID().replaceAll('-','').slice(0,20)}`
 const platformId=`platform_tpay_${randomUUID().replaceAll('-','').slice(0,18)}`
 for(const id of [brandId,otherBrandId])requireOk(await service.from('brands').insert({id,name:`Segment ${id}`,status:'active'}).select('id'),'SEGMENT_BRAND')
 requireOk(await service.from('platforms').insert({id:platformId,name:`Segment ${platformId}`,status:'active'}).select('id'),'SEGMENT_PLATFORM')
 for(const scopeKey of ['shifts.manage','staff.manage','workforce.read'])requireOk(await creator.client.rpc('rc19_set_leader_brand_scope',{
  p_user_id:actors.wrongBrandLeader.businessUserId,p_brand_id:otherBrandId,p_scope_key:scopeKey,p_enabled:true,p_expected_version:0,
  p_valid_from:new Date(Date.now()-60000).toISOString(),p_valid_until:null,p_reason:'Synthetic segment negative scope'}),'SEGMENT_OTHER_BRAND_SCOPE')
 const dateAt=offset=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+offset*86400000))
 const date=dateAt(1), historyDate=dateAt(-2)
 const data=(title,day=date,start='10:00',end='18:00')=>({date:day,start_time:start,end_time:end,timezone:'Asia/Ho_Chi_Minh',brand_id:brandId,platform_id:platformId,title,
  execution_source:'internal',required_host_count:1,required_support_count:1,required_technical_count:0,allow_multi_role:false,status:'scheduled'})
 const segment=(index,start,end)=>({segment_index:index,start_time:start,end_time:end,required_host_count:1,required_support_count:1,required_technical_count:0})
 const mainData=data(`seg_main_${randomUUID().replaceAll('-','')}`)
 const mainSegments=[segment(1,'10:00','11:00'),segment(2,'11:00','16:00'),segment(3,'16:00','18:00')]
 const main=requireOk(await creator.client.rpc('create_shift_with_staffing_segments',{p_data:mainData,p_segments:mainSegments}),'SEGMENT_PARENT_CREATE')
 const eligible=[member,actors.second,actors.third,actors.support,actors.wrongBrandLeader].map(a=>a.businessUserId)
 const agencyId=seedTemporalAgencyFixture({databaseContainer,marker,shiftId:main.id,brandId,shiftDate:dateAt(0),actorIds:eligible})
 const create=async(title,day,start,end,segments)=>{
  const d=data(title,day,start,end)
  if(day===historyDate){d.required_support_count=0;segments=segments.map(s=>({...s,required_support_count:0}))}
  const s=requireOk(await creator.client.rpc('create_shift_with_staffing_segments',{p_data:d,p_segments:segments}),'SEGMENT_CANONICAL_CREATE')
  // Reuse the canonical Agency fixture helper; membership is explicit and independent of Brand.
  seedTemporalAgencyFixture({databaseContainer,marker,shiftId:s.id,brandId,shiftDate:day>dateAt(0)?dateAt(0):day,actorIds:eligible})
  return s
 }
 const overlapParent=await create(`seg_overlap_parent_${randomUUID().replaceAll('-','')}`,date,'10:30','11:30',[segment(1,'10:30','11:30')])
 const legacy=await create(`seg_legacy_${randomUUID().replaceAll('-','')}`,dateAt(3),'10:00','11:00',[])
 const mainRows=requireOk(await service.from('shift_staffing_segments').select('id,segment_index').eq('shift_id',main.id).order('segment_index'),'SEGMENT_IDENTITIES')
 assert.deepEqual(mainRows.map(r=>r.segment_index),[1,2,3])
 const overlapRows=requireOk(await service.from('shift_staffing_segments').select('id').eq('shift_id',overlapParent.id),'SEGMENT_OVERLAP_IDENTITY')
 const overlapCreate={p_data:data(`seg_overlap_invalid_${randomUUID().replaceAll('-','')}`,dateAt(2)),p_segments:[segment(1,'10:00','12:00'),segment(2,'11:00','14:00')]}
 // Completed historical control uses real record/review/payroll APIs; synthetic
 // receipts are labelled and never counted as provider or normal camera proof.
 const history=await create(`seg_history_${randomUUID().replaceAll('-','')}`,historyDate,'10:00','11:00',[segment(1,'10:00','11:00')])
 const historySegments=requireOk(await service.from('shift_staffing_segments').select('id').eq('shift_id',history.id),'HISTORY_SEGMENT')
 const historyVersion=requireOk(await service.from('shifts').select('version').eq('id',history.id).single(),'HISTORY_VERSION')
 const assignment=requireOk(await creator.client.rpc('manual_assign_shift_staff_to_segment',{p_shift_id:history.id,p_user_id:member.businessUserId,p_role:'host',p_notes:'Synthetic historical preservation control',p_expected_version:historyVersion.version,p_staffing_segment_id:historySegments[0].id}),'HISTORY_ASSIGNMENT')
 const repo=createSupabaseShiftRepository(creator.client,{routingMode:'database'})
 let h=await repo.getById(history.id)
 for(const status of ['preparing','live']) {h=await repo.update(history.id,{status},false,h.version);assert.ok(h,'HISTORY_TRANSITION')}
 const historyStart=new Date(`${historyDate}T10:00:00+07:00`).toISOString(),historyEnd=new Date(`${historyDate}T11:00:00+07:00`).toISOString()
 await seedTemporalAttendanceFixture({service,databaseContainer,marker,shiftId:history.id,staffId:member.businessUserId,assignmentId:assignment.id,start:historyStart,end:historyEnd,role:'host'})
 const photoEvents=(await pool.query('select id from public.self_attendance_events where assignment_id=$1 order by event_kind',[assignment.id])).rows
 assert.equal(photoEvents.length,2,'HISTORY_PHOTO_EVENT_CARDINALITY')
 for(const event of photoEvents) requireOk(await administrator.client.rpc('review_self_attendance_photo',{
  p_event_id:event.id,p_expected_version:0,p_expected_evidence_revision:1,p_decision:'approved',
  p_reason:'Independent Admin verifies synthetic historical control receipt',p_idempotency_key:randomUUID()}),'HISTORY_PHOTO_REVIEW')
 const reviewedPhotos=(await pool.query('select decision,evidence_revision from public.self_attendance_photo_review_events where attendance_event_id=any($1::uuid[]) order by attendance_event_id',[photoEvents.map(e=>e.id)])).rows
 assert.equal(reviewedPhotos.length,2,'HISTORY_PHOTO_REVIEWS_REQUIRED');assert.ok(reviewedPhotos.every(r=>r.decision==='approved'&&r.evidence_revision===1),'HISTORY_PHOTO_APPROVAL_REQUIRED')
 h=await repo.getById(history.id);assert.ok(await repo.update(history.id,{status:'completed'},false,h.version),'HISTORY_COMPLETE')
 const report=requireOk(await creator.client.rpc('create_report',{p_data:{shift_id:history.id,dashboard_platform:'other',revenue:0,orders:0,normalized_metrics:{synthetic_segment_history:marker}}}),'HISTORY_REPORT')
 requireOk(await creator.client.rpc('upsert_live_report_image_with_storage_metadata',{p_data:{report_id:report.id,category:'key_visual',file_url:'https://segment-fixture.example.test/synthetic.jpg',file_name:'synthetic.jpg',mime_type:'image/jpeg',size_bytes:1,is_cover:true,provider:'google_drive',external_file_id:`synthetic-${randomUUID()}`,external_parent_id:`synthetic-${marker}`,checksum_sha256:createHash('sha256').update(marker).digest('hex')}}),'HISTORY_KV')
 const rv=requireOk(await service.from('reports').select('version_number').eq('id',report.id).single(),'HISTORY_REPORT_VERSION')
 requireOk(await creator.client.rpc('update_report',{p_report_id:report.id,p_patch:{status:'confirmed',metrics_confirmed:true,confirmed_at:new Date().toISOString(),confirmed_by:creator.businessUserId},p_expected_version:Number(rv.version_number),p_reason:'Synthetic historical fixture',p_event:'confirm'}),'HISTORY_REPORT_CONFIRM')
 const sessions=new Map(Object.values(actors).map(a=>[a.token,a.client]))
 const resolveUser=async request=>{
  const token=request.headers.get('authorization')?.replace(/^Bearer\s+/iu,'');if(!token)return null
  const c=createClient(runtimeUrl,anonKey,{auth:{persistSession:false,autoRefreshToken:false}})
  const auth=await c.auth.getUser(token);if(auth.error||!auth.data.user)return null
  const identity=createAuthIdentity(auth.data.user);if(!identity)return null
  const user=await service.from('business_users').select('*').eq('id',identity.business_user_id).single()
  if(user.error||!isAuthBusinessIdentityConsistent(identity,user.data))return null
  return {id:identity.auth_user_id,email:identity.email,systemPermission:identity.system_permission,businessUserId:identity.business_user_id}
 }
 const createScopeClient=request=>{const c=sessions.get(request.headers.get('authorization')?.replace(/^Bearer\s+/iu,''));assert.ok(c,'HISTORY_AUTH_SESSION');return c}
 const actualHandler=createWorkforceActualHandler({client:()=>service,resolveUser,isEnabled:()=>true,isPayrollEnabled:()=>true,createScopeClient})
 const payroll=createWorkforcePayrollHandler({createClient:()=>service,createSessionClient:async()=>administrator.client,resolveUser,isEnabled:()=>true})
 const postPayroll=body=>payroll.POST(apiRequest('/api/workforce/payroll',administrator.token,body))
 await responseBody(await postPayroll({action:'register_rate',staff_id:member.businessUserId,operational_role:'host',effective_from:historyDate,effective_through:null,vnd_per_hour:360000,overtime_multiplier_basis_points:10000,approval_note:'Synthetic segment history rate'}),'HISTORY_RATE',201)
 const period=await responseBody(await postPayroll({action:'create_period',period_start:historyDate,period_end:historyDate}),'HISTORY_PERIOD',201)
 const actual=await responseBody(await actualHandler.POST(apiRequest('/api/workforce/actual',creator.token,{action:'record',shift_id:history.id,staff_id:member.businessUserId,operational_role:'host',assignment_id:assignment.id,event_kind:'worked',coverage_kind:'planned',actual_start_at:historyStart,actual_end_at:historyEnd,evidence_note:'Synthetic historical control'})),'HISTORY_ACTUAL',201)
 await responseBody(await actualHandler.POST(apiRequest('/api/workforce/actual',administrator.token,{action:'review',segment_id:actual.segment.id,expected_version:actual.segment.version,decision:'approved',review_note:'Approve synthetic history control'})),'HISTORY_REVIEW')
 await responseBody(await postPayroll({action:'auto_calculate_draft',period_id:period.period.id}),'HISTORY_CALCULATE',201)
 const persisted=(await pool.query('select actual_seconds,payable_seconds,net_vnd from public.workforce_payroll_lines where segment_id=$1',[actual.segment.id])).rows
 assert.equal(persisted.length,1,'HISTORY_PAYROLL_LINE_REQUIRED');assert.equal(persisted[0].actual_seconds,3600);assert.equal(Number(persisted[0].net_vnd),360000)
 const payload=(await pool.query(`select jsonb_build_object('assignments',(select jsonb_agg(to_jsonb(r) order by id) from shift_registrations r where id=$1),
 'attendance',(select jsonb_agg(to_jsonb(e) order by id) from self_attendance_events e where assignment_id=$1),
 'actual',(select jsonb_agg(to_jsonb(a) order by id) from workforce_actual_segments a where assignment_id=$1),
 'payroll',(select jsonb_agg(to_jsonb(l) order by id) from workforce_payroll_lines l where segment_id in(select id from workforce_actual_segments where assignment_id=$1))) payload`,[assignment.id])).rows[0].payload
 const fixture={sourceSha,runtimeMarker:marker,shiftId:main.id,shiftIds:[main.id,overlapParent.id,legacy.id,history.id],agencyId,
  k01:mainRows[0].id,k02:mainRows[1].id,k03:mainRows[2].id,overlapParentShiftId:overlapParent.id,overlapParentSegmentId:overlapRows[0].id,overlapCreate,
  legacyShiftId:legacy.id,memberSearch:`Segment_member`,history:{assignmentIds:[assignment.id],beforeFingerprint:createHash('sha256').update(JSON.stringify(payload)).digest('hex'),scope:'synthetic completed history control'},
  actors:Object.fromEntries(Object.entries(actors).filter(([n])=>n!=='reviewer').map(([n,a])=>[n,{authUserId:a.authUserId,businessUserId:a.businessUserId,email:a.email,password:a.password}]))}
 // Drop builder sessions; the acceptance module authenticates each actor afresh.
 for(const a of Object.values(actors))await a.client.auth.signOut()
 return fixture
}
