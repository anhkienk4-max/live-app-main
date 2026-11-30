import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createTemporalApprovalFixture } from './rc19-w4-temporal-approval-fixture.mjs'
import { seedTemporalAgencyFixture } from './rc19-w4-temporal-agency-fixture.mjs'
import { createSupabaseShiftRepository } from '../lib/services/supabaseShiftService.ts'
import { parseScheduleRows } from '../lib/utils/excelUtils.ts'
import { normalizeScheduleImportResult } from '../lib/utils/scheduleImportPreview.ts'

const moduleSha256=createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex')
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const ok=(result,code)=>{
  const message=/^[A-Z][A-Z0-9_]{3,110}$/u.test(result.error?.message??'')?':'+result.error.message:''
  assert.ifError(result.error&&new Error(code+':'+result.error.code+message))
  assert.ok(result.data,code+':EMPTY')
  return result.data
}
const scalar=value=>value===null||typeof value==='boolean'||typeof value==='number'
  ||(typeof value==='string'&&/^[A-Z0-9_:.-]{1,160}$/u.test(value))?value:null

// Uses the canonical marked fixture; never creates an alternate Auth/runtime.
// Only test-owned trigger DDL is administrative setup. Every swap/scope action
// is an actual GoTrue RPC. No RLS, privileges, clocks or limits are relaxed.
test('RC19 W4: swap Brand authorization and receipt-write atomic rollback',async()=>{
  let fixture,stage='canonical_fixture',faultContext
  const cases=[]
  const observed={}
  try{
    fixture=await createTemporalApprovalFixture()
    const {service,pool,creator,administrator,leader,member,other,brandId,platformId,marker,databaseContainer}=fixture
    const actors=[creator,administrator,leader,member,other]
    const actorReadback=(await pool.query('select id,auth_user_id,system_permission from public.business_users where id=any($1::text[]) order by id',[actors.map(a=>a.businessUserId)])).rows
    assert.deepEqual(actorReadback,actors.map(a=>({id:a.businessUserId,auth_user_id:a.authUserId,system_permission:a.permission})).sort((a,b)=>a.id.localeCompare(b.id)))
    const clock=(await pool.query('select clock_timestamp() as instant')).rows[0].instant
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'})
      .formatToParts(new Date(Date.parse(clock)+86400000)).map(p=>[p.type,p.value]))
    const businessDate=parts.year+'-'+parts.month+'-'+parts.day
    const scopeStart=new Date(Date.parse(clock)-60000).toISOString()
    const keys=['shifts.manage','staff.manage','workforce.read']
    const versions=Object.fromEntries(keys.map(key=>[key,1]))
    const otherBrandId='brand_tpay_'+randomUUID().replaceAll('-','').slice(0,20)
    ok(await service.from('brands').insert({id:otherBrandId,name:'Synthetic swap scope '+marker,status:'active'}).select('id').single(),'SWAP_SUPPLEMENT_OTHER_BRAND')
    for(const scopeKey of keys)ok(await administrator.client.rpc('rc19_set_leader_brand_scope',{
      p_user_id:leader.businessUserId,p_brand_id:otherBrandId,p_scope_key:scopeKey,p_enabled:true,p_expected_version:0,
      p_valid_from:scopeStart,p_valid_until:null,p_reason:'Isolated other-Brand swap authorization fixture',
    }),'SWAP_SUPPLEMENT_OTHER_SCOPE')
    const setTargetScopes=async enabled=>{
      for(const scopeKey of keys){
        ok(await administrator.client.rpc('rc19_set_leader_brand_scope',{
          p_user_id:leader.businessUserId,p_brand_id:brandId,p_scope_key:scopeKey,p_enabled:enabled,p_expected_version:versions[scopeKey],
          p_valid_from:scopeStart,p_valid_until:null,p_reason:'Explicit synthetic swap Brand scope '+(enabled?'restore':'revocation'),
        }),'SWAP_SUPPLEMENT_TARGET_SCOPE')
        versions[scopeKey]++
      }
    }
    const assertOnlyOtherBrand=async()=>{
      const scopes=ok(await leader.client.rpc('rc19_current_leader_brand_ids',{p_scope_key:'shifts.manage'}),'SWAP_SUPPLEMENT_SCOPE_READ')
      assert.deepEqual(scopes,[otherBrandId],'SWAP_SUPPLEMENT_WRONG_BRAND_SCOPE')
      return scopes
    }
    const repository=createSupabaseShiftRepository(creator.client)
    const brandName=ok(await service.from('brands').select('name').eq('id',brandId).single(),'SWAP_SUPPLEMENT_BRAND').name
    const platformName=ok(await service.from('platforms').select('name').eq('id',platformId).single(),'SWAP_SUPPLEMENT_PLATFORM').name
    const createAccepted=async(startTime,endTime,label)=>{
      const parsed=normalizeScheduleImportResult(parseScheduleRows([{
        Date:businessDate,Time:startTime+' - '+endTime,Brand:brandName,Platform:platformName,
        'Shift title':'Synthetic swap '+label+' '+marker,'Execution Source':'Internal',
        Host:'',Support:'',Technical:'','Host count':0,'Support count':0,'Technical count':1,
        custom_fields:{'Khung nhân sự':'K01 '+startTime+' - '+endTime+' H0 T0 KT1','Số khung':'1'},
      }],{brands:new Map([[brandName,brandId]]),platforms:new Map([[platformName,platformId]]),campaigns:new Map()}))
      assert.deepEqual(parsed.errors,[],'SWAP_SUPPLEMENT_PARSE')
      assert.equal(parsed.validShifts.length,1)
      const shift=await repository.create(parsed.validShifts[0])
      const agencyId=seedTemporalAgencyFixture({databaseContainer,marker,shiftId:shift.id,brandId,shiftDate:businessDate,
        actorIds:[leader.businessUserId,member.businessUserId,other.businessUserId]})
      const rows=(await pool.query('select id,segment_index,start_at,end_at from public.shift_staffing_segments where shift_id=$1',[shift.id])).rows
      assert.equal(rows.length,1)
      assert.ok(Date.parse(rows[0].start_at)-Date.parse(clock)>2*3600000,'SWAP_SUPPLEMENT_REAL_LEAD_TIME')
      const version=(await pool.query('select version from public.shifts where id=$1',[shift.id])).rows[0].version
      const source=ok(await creator.client.rpc('manual_assign_shift_staff_to_segment',{
        p_shift_id:shift.id,p_user_id:member.businessUserId,p_role:'technical',p_staffing_segment_id:rows[0].id,
        p_notes:'Synthetic exact segment swap setup',p_expected_version:version,
      }).single(),'SWAP_SUPPLEMENT_ASSIGN')
      const payload={source_registration_id:source.id,mode:'replacement',reason:'Synthetic '+label+' receipt authorization',
        target_shift_id:null,replacement_staff_id:other.businessUserId,counterpart_registration_id:null,notes:'Scoped supplement setup'}
      const request=ok(await member.client.rpc('shift_swap_operation_v1',{p_action:'create',p_request_id:null,p_payload:payload,p_idempotency_key:randomUUID()}).single(),'SWAP_SUPPLEMENT_CREATE')
      const accepted=ok(await other.client.rpc('shift_swap_operation_v1',{p_action:'accept',p_request_id:request.id,
        p_payload:{expected_version:request.version,notes:'Accept scoped supplement'},p_idempotency_key:randomUUID()}).single(),'SWAP_SUPPLEMENT_ACCEPT')
      assert.equal(accepted.status,'accepted')
      return{shift,source,segment:rows[0],agencyId,accepted}
    }
    const snapshot=async context=>(await pool.query([
      'select (select to_jsonb(s) from public.shifts s where s.id=$1) as shift,',
      "(select jsonb_agg(to_jsonb(r) order by r.id) from public.shift_registrations r where r.shift_id=$1) as registrations,",
      '(select to_jsonb(q) from public.swap_requests q where q.id=$2) as request,',
      "(select coalesce(jsonb_agg(to_jsonb(r) order by r.actor_id,r.idempotency_key),'[]'::jsonb) from private.rc19_swap_operation_receipts r where r.response->>'id'=$2) as receipts,",
      "(select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]'::jsonb) from public.audit_logs a where a.entity_id in ($1,$2)) as audits,",
      '(select count(*)::integer from public.self_attendance_events e where e.shift_id=$1) as attendance_count,',
      '(select count(*)::integer from public.workforce_actual_segments a where a.shift_id=$1) as actual_count',
    ].join('\n'),[context.shift.id,context.accepted.id])).rows[0]
    const runCase=async(id,run)=>{
      try{const evidence=await run();cases.push({id,status:'PASS',...evidence})}
      catch(error){cases.push({id,status:'FAIL',failure_stage:stage,
        safe_error_code:String(error?.message??'').match(/SWAP_SUPPLEMENT_[A-Z_]{3,100}(?::[A-Z0-9_]{3,110}){0,2}/u)?.[0]??'SWAP_SUPPLEMENT_ASSERTION',
        expected:scalar(error?.expected),actual:scalar(error?.actual),observed:observed[id]??null})}
    }
    await runCase('SWAP-WRONG-BRAND-APPROVAL',async()=>{
      stage='wrong_brand_independent_fixture'
      const context=await createAccepted('07:00','08:00','wrong-brand')
      const before=await snapshot(context)
      let revoked=false
      try{
        await setTargetScopes(false);revoked=true
        const scopes=await assertOnlyOtherBrand()
        stage='wrong_brand_approval_rpc'
        const denied=await leader.client.rpc('shift_swap_operation_v1',{p_action:'approve',p_request_id:context.accepted.id,
          p_payload:{expected_version:context.accepted.version,notes:'Wrong Brand must never approve'},p_idempotency_key:randomUUID()}).single()
        const after=await snapshot(context)
        observed['SWAP-WRONG-BRAND-APPROVAL']={rpc_code:denied.error?.code??null,status:denied.data?.status??null,before,after}
        assert.equal(denied.error?.code,'42501','SWAP_SUPPLEMENT_WRONG_BRAND_NOT_DENIED')
        assert.deepEqual(after,before,'SWAP_SUPPLEMENT_WRONG_BRAND_MUTATED')
        return{actor_id:leader.businessUserId,actor_auth_id:leader.authUserId,allowed_brand_ids:scopes,
          target_brand_id:brandId,agency_id:context.agencyId,request_id:context.accepted.id,sqlstate:denied.error.code,
          before_sha256:hash(before),after_sha256:hash(after),postgres_readback:after}
      }finally{if(revoked)await setTargetScopes(true)}
    })
    await runCase('SWAP-RECEIPT-FAULT-ROLLBACK-RETRY',async()=>{
      stage='receipt_fault_independent_fixture'
      const context=await createAccepted('09:00','10:00','receipt-fault')
      const before=await snapshot(context),key=randomUUID()
      const args={p_action:'approve',p_request_id:context.accepted.id,
        p_payload:{expected_version:context.accepted.version,notes:'One receipt despite uncertain approval retry'},p_idempotency_key:key}
      const suffix=marker.slice('RC19_W4_APPLICATION_'.length).replaceAll('_','')
      assert.match(suffix,/^\d+$/u)
      const name='rc19_w4_swap_receipt_fault_'+suffix
      const q=value=>"'"+String(value).replaceAll("'","''")+"'"
      const url=new URL(process.env.RC19_W4_RUNTIME_DATABASE_URL)
      assert.ok(['127.0.0.1','localhost','::1'].includes(url.hostname));assert.equal(url.port,'55432')
      assert.equal(url.username,'postgres');assert.equal(url.pathname,'/postgres');assert.ok(url.password)
      assert.match(databaseContainer,/^supabase_db_rc19-w4-\d+-\d+$/u)
      const ddl=sql=>execFileSync('docker',['exec','-i',databaseContainer,'psql','-X','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-Atq'],{
        input:'BEGIN; DO $$ BEGIN IF current_setting(\'server_version_num\')::integer/10000<>17 OR NOT EXISTS (SELECT 1 FROM public.rc19_w4_application_runtime_probe WHERE marker='+q(marker)+') THEN RAISE EXCEPTION \'SWAP_SUPPLEMENT_UNMARKED_RUNTIME\'; END IF; END $$;\n'+sql+'\nCOMMIT;',
        encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:30000,
      })
      const remove='DROP TRIGGER IF EXISTS '+name+' ON private.rc19_swap_operation_receipts; DROP FUNCTION IF EXISTS public.'+name+'();'
      let failed,afterFault
      try{
        ddl('CREATE FUNCTION public.'+name+'() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.actor_id='+q(leader.businessUserId)+' AND NEW.action=\'approve\' AND NEW.idempotency_key='+q(key)+'::uuid THEN RAISE EXCEPTION \'RC19_W4_SWAP_RECEIPT_FAILPOINT\' USING ERRCODE=\'P0001\'; END IF; RETURN NEW; END $$; REVOKE ALL ON FUNCTION public.'+name+'() FROM PUBLIC,anon,authenticated,service_role; CREATE TRIGGER '+name+' BEFORE INSERT ON private.rc19_swap_operation_receipts FOR EACH ROW EXECUTE FUNCTION public.'+name+'();')
        stage='post_roster_receipt_insert_fault'
        failed=await leader.client.rpc('shift_swap_operation_v1',args).single()
        afterFault=await snapshot(context)
        assert.equal(failed.error?.code,'P0001','SWAP_SUPPLEMENT_FAILPOINT_SQLSTATE')
        assert.equal(failed.error?.message,'RC19_W4_SWAP_RECEIPT_FAILPOINT','SWAP_SUPPLEMENT_FAILPOINT_NOT_REACHED')
        assert.deepEqual(afterFault,before,'SWAP_SUPPLEMENT_RECEIPT_FAILURE_NOT_ATOMIC')
      }finally{ddl(remove)}
      stage='fresh_connection_readback_and_same_key_retry'
      assert.deepEqual(await snapshot(context),before)
      const completed=ok(await leader.client.rpc('shift_swap_operation_v1',args).single(),'SWAP_SUPPLEMENT_RETRY_APPROVE')
      assert.equal(completed.status,'completed')
      const after=await snapshot(context)
      assert.equal(after.registrations.find(r=>r.id===context.source.id).status,'cancelled')
      const recipient=after.registrations.filter(r=>r.user_id===other.businessUserId&&r.staffing_segment_id===context.segment.id&&r.status==='approved')
      assert.equal(recipient.length,1)
      assert.equal(after.receipts.filter(r=>r.idempotency_key===key&&r.actor_id===leader.businessUserId).length,1)
      const receipt=after.receipts.find(r=>r.idempotency_key===key)
      assert.deepEqual(receipt.request_payload,args.p_payload);assert.deepEqual(receipt.response,completed)
      const replay=ok(await leader.client.rpc('shift_swap_operation_v1',args).single(),'SWAP_SUPPLEMENT_AUTHORIZED_REPLAY')
      assert.deepEqual(replay,completed);assert.deepEqual(await snapshot(context),after)
      faultContext={context,args,completed,after}
      return{actor_id:leader.businessUserId,request_id:completed.id,idempotency_key:key,fault_sqlstate:failed.error.code,
        fault_message:failed.error.message,before_sha256:hash(before),after_fault_sha256:hash(afterFault),
        fault_postgres_readback:afterFault,completed_postgres_readback:after,receipt_count:1,authorized_replay_unchanged:true}
    })
    if(!faultContext)cases.push({id:'SWAP-REVOKED-BRAND-REPLAY',status:'BLOCKED',reason:'SUCCESSFUL_APPROVAL_PREREQUISITE_FAILED'})
    else await runCase('SWAP-REVOKED-BRAND-REPLAY',async()=>{
      const {context,args,after}=faultContext
      stage='revoke_approver_brand_before_replay'
      let revoked=false
      try{
        await setTargetScopes(false);revoked=true
        const scopes=await assertOnlyOtherBrand()
        const denied=await leader.client.rpc('shift_swap_operation_v1',args).single()
        assert.equal(denied.error?.code,'42501','SWAP_SUPPLEMENT_REVOKED_BRAND_REPLAY_ALLOWED')
        assert.deepEqual(await snapshot(context),after,'SWAP_SUPPLEMENT_REVOKED_REPLAY_MUTATED')
        return{actor_id:leader.businessUserId,request_id:context.accepted.id,allowed_brand_ids:scopes,target_brand_id:brandId,
          sqlstate:denied.error.code,before_sha256:hash(after),after_sha256:hash(await snapshot(context)),postgres_readback:after}
      }finally{if(revoked)await setTargetScopes(true)}
    })
    const status=cases.length===3&&cases.every(c=>c.status==='PASS')?'PASS':'FAIL'
    mkdirSync(fixture.evidenceDir,{recursive:true})
    writeFileSync(join(fixture.evidenceDir,'rc19-w4-pass-swap-supplements-'+marker+'.json'),JSON.stringify({
      schema:'rc19-w4-pass-swap-supplements/v1',status,application_sha:fixture.actualApplicationSha,module_sha256:moduleSha256,
      fixture_sha256:fixture.fixture_sha256,runtime_marker:marker,actor_postgres_readback:actorReadback,cases,
      scope:'Actual GoTrue/RPC and independent PG17; synthetic historical photo setup is not G11',
      full_06_04:false,expiry:'POLICY_PENDING',credentials_included:false,
    },null,2)+'\n',{flag:'wx'})
    assert.equal(status,'PASS','SWAP_SUPPLEMENT_CASES_FAILED')
  }catch(error){
    console.error('SWAP_SUPPLEMENT_FAILURE_STAGE='+stage)
    throw error
  }finally{await fixture?.pool.end()}
})
