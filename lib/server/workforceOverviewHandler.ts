import 'server-only'
import { isFeatureEnabled } from '@/lib/flags'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizationErrorResponse,isAuthorizationError,requireRole,
  type ServerUserResolver } from '@/lib/server/authGuards'
import { createSupabaseAdminClient } from '@/lib/server/supabaseAdmin'
import { summarizeWorkforcePerformance, type ScheduledStaffing } from '@/lib/workforce/workforcePerformance'
import { aggregateWorkforceTeam,rankVerifiedWorkforce } from '@/lib/workforce/workforceOverview'
import { WorkforceCalculationError,type ActualStaffingEvidence,
  type WorkforceRole } from '@/lib/workforce/payrollCalculation'
import { WORKFORCE_LATE_GRACE_MINUTES } from '@/lib/workforce/workforcePolicy'
import { workforcePeriodRange } from '@/lib/workforce/workforcePeriod'
import { readCompleteWorkforceRows, readWorkforceRowsForShifts,
  WorkforceScopeReadError } from '@/lib/server/workforceScopePagination'
import { resolveLeaderWorkforceAgencyIds, resolveLeaderInternalScope, leaderCanReadWorkforceShift, workforceShiftSource } from '@/lib/server/workforceAgencyScope'

const query=z.object({
  period:z.string().regex(/^\d{4}(?:-(0[1-9]|1[0-2]))?$/u).optional(),
  month:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u).optional(),
  role:z.enum(['host','support','technical']),
  page:z.coerce.number().int().min(1).max(100000).optional(),
  page_size:z.coerce.number().int().min(1).max(50).optional(),
  search:z.string().max(100).optional(),
  staff_id:z.string().max(128).optional(),
  record:z.enum(['complete','incomplete']).optional(),
  sort:z.enum(['name','assigned','approved_minutes','punctuality']).optional(),
  direction:z.enum(['asc','desc']).optional(),
}).strict().refine(input=>Boolean(input.period||input.month)&&!(input.period&&input.month))
  .refine(input=>Boolean(input.page)===Boolean(input.page_size))
const fail=(code:string,status:number)=>Response.json({ok:false,error:{code}},
  {status,headers:{'Cache-Control':'no-store'}})
type LeaderScopeClient={rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown,error:{code?:string}|null}>}
type Options={createClient?:()=>SupabaseClient;resolveUser?:ServerUserResolver,
  createScopeClient?:()=>Promise<LeaderScopeClient>;
  isEnabled?:()=>boolean;
  grace?:()=>number|null;leaderboardMin?:()=>number|null}
function parseBrandIds(value:unknown):string[]|null{
  if(!Array.isArray(value)||value.some(id=>typeof id!=='string'||!id.trim()))return null
  return [...new Set(value as string[])]
}
function envInt(key:string):number|null{
  const v=process.env[key]?.trim()
  return v&&/^\d{1,3}$/u.test(v)?Number(v):null
}

export function createWorkforceOverviewHandler(options:Options={}) {
  return {async GET(request:Request):Promise<Response>{
    try{
      const actor=await requireRole(request,['admin','leader'],options.resolveUser)
      if(!(options.isEnabled??(()=>isFeatureEnabled('actual_staffing')))())
        return fail('WORKFORCE_FEATURE_DISABLED',503)
      const input=query.parse(Object.fromEntries(new URL(request.url).searchParams.entries()))
      const grace=(options.grace??(()=>WORKFORCE_LATE_GRACE_MINUTES))()
      if(grace===null||!Number.isSafeInteger(grace)||grace<0||grace>120)
        return fail('WORKFORCE_GRACE_POLICY_NOT_CONFIGURED',409)
      let leaderBrandIds:string[]|null=null
      let leaderAgencyIds:Set<string>|null=null
      let internalAllowed=false
      let scopeClient:LeaderScopeClient|null=null
      if(actor.systemPermission==='leader'){
        if(!actor.businessUserId)return fail('WORKFORCE_LEADER_SCOPE_UNAVAILABLE',503)
        try{
          scopeClient=options.createScopeClient
            ?await options.createScopeClient()
            :await (await import('@/lib/supabase/server')).createClient() as unknown as LeaderScopeClient
          const scope=await scopeClient.rpc('rc19_current_leader_brand_ids',{p_scope_key:'workforce.read'})
          leaderBrandIds=parseBrandIds(scope.data)
          if(scope.error||leaderBrandIds===null)return fail('WORKFORCE_LEADER_SCOPE_UNAVAILABLE',503)
          if(leaderBrandIds.length===0)return fail('WORKFORCE_LEADER_SCOPE_DENIED',403)
        }catch{return fail('WORKFORCE_LEADER_SCOPE_UNAVAILABLE',503)}
      }
      const period=input.period??input.month!
      const {from:first,to:last}=workforcePeriodRange(period)
      const db=(options.createClient??createSupabaseAdminClient)()
      const preflightShifts=await readCompleteWorkforceRows(
        (from,to)=>leaderBrandIds
          ?db.from('shifts').select('id,brand_id,execution_source,authoritative_agency_id',{count:'exact'})
            .in('brand_id',leaderBrandIds).gte('date',first).lte('date',last).is('deleted_at',null).is('archived_at',null)
            .order('id',{ascending:true}).range(from,to)
          :db.from('shifts').select('id,brand_id,execution_source,authoritative_agency_id',{count:'exact'})
            .gte('date',first).lte('date',last).is('deleted_at',null).is('archived_at',null)
            .order('id',{ascending:true}).range(from,to),
        'WORKFORCE_TEAM_SCOPE_INCOMPLETE',
      )
      let scopedPreflight=preflightShifts
      if(leaderBrandIds&&scopeClient){
        scopedPreflight=preflightShifts.filter(shift=>leaderBrandIds!.includes(shift.brand_id))
        try{
          if(scopedPreflight.some(shift=>workforceShiftSource(shift)==='internal')) internalAllowed=await resolveLeaderInternalScope(scopeClient)
          leaderAgencyIds=await resolveLeaderWorkforceAgencyIds(scopeClient,
            `${first.slice(0,7)}-01`,scopedPreflight.flatMap(shift=>workforceShiftSource(shift)==='agency'?[shift.authoritative_agency_id!]:[]))
        }catch{return fail('WORKFORCE_LEADER_SCOPE_UNAVAILABLE',503)}
        scopedPreflight=scopedPreflight.filter(shift=>leaderCanReadWorkforceShift(shift,leaderAgencyIds!,internalAllowed))
      }
      const authorizedShiftIds=scopedPreflight.map(shift=>shift.id)
      const shiftRows=authorizedShiftIds.length?await readWorkforceRowsForShifts(
        authorizedShiftIds,
        (chunk,from,to)=>db.from('shifts')
          .select('id,date,start_at,status,host_id,support_id,technical_id,brand_id,execution_source,authoritative_agency_id',{count:'exact'})
          .in('id',chunk).gte('date',first).lte('date',last).is('deleted_at',null).is('archived_at',null)
          .order('id',{ascending:true}).range(from,to),
        'WORKFORCE_TEAM_SCOPE_INCOMPLETE',
      ):[]
      const shifts=shiftRows.filter(s=>s.status!=='cancelled' && (!leaderBrandIds ||
        (leaderBrandIds.includes(s.brand_id) && leaderCanReadWorkforceShift(s,leaderAgencyIds!,internalAllowed))))
      const shiftIds=shifts.map(s=>s.id)
      const [registrationRows,actualRows,segmentRows]=await Promise.all([
        readWorkforceRowsForShifts(
          shiftIds,
          (chunk,from,to)=>db.from('shift_registrations')
            .select('id,shift_id,staffing_segment_id,user_id,operational_role,status',{count:'exact'})
            .in('shift_id',chunk).in('status',['approved','manually_assigned'])
            .order('id',{ascending:true}).range(from,to),
          'WORKFORCE_TEAM_EVIDENCE_INCOMPLETE',
        ),
        readWorkforceRowsForShifts(
          shiftIds,
          (chunk,from,to)=>db.from('workforce_actual_segments')
            .select('id,shift_id,staff_id,assignment_id,operational_role,event_kind,review_status,actual_start_at,actual_end_at',{count:'exact'})
            .in('shift_id',chunk).eq('review_status','approved')
            .order('id',{ascending:true}).range(from,to),
          'WORKFORCE_TEAM_EVIDENCE_INCOMPLETE',
        ),
        readWorkforceRowsForShifts(
          shiftIds,
          (chunk,from,to)=>db.from('shift_staffing_segments')
            .select('id,shift_id,segment_index,start_at,end_at',{count:'exact'})
            .in('shift_id',chunk).order('id',{ascending:true}).range(from,to),
          'WORKFORCE_TEAM_SEGMENT_INCOMPLETE',
        ),
      ])
      const staffIds=[...new Set([
        ...shifts.flatMap(shift=>[shift.host_id,shift.support_id,shift.technical_id].filter((id):id is string=>typeof id==='string'&&id.length>0)),
        ...registrationRows.map(row=>row.user_id),
      ])]
      const staffRows=staffIds.length===0?[]:await readCompleteWorkforceRows(
        (from,to)=>{
          const query=db.from('business_users').select('id,full_name,department',{count:'exact'})
            .eq('status','active').is('deleted_at',null)
          return actor.systemPermission==='admin'
            ?query.order('id',{ascending:true}).range(from,to)
            :query.in('id',staffIds).order('id',{ascending:true}).range(from,to)
        },
        'WORKFORCE_TEAM_SCOPE_INCOMPLETE',
      )
      if(leaderBrandIds&&scopeClient){
        try{
          const latest=await scopeClient.rpc('rc19_current_leader_brand_ids',{p_scope_key:'workforce.read'})
          const latestBrandIds=parseBrandIds(latest.data)
          if(latest.error||latestBrandIds===null||leaderBrandIds.some(id=>!latestBrandIds.includes(id)))
            return fail('WORKFORCE_LEADER_SCOPE_CHANGED',409)
          const latestAgencyIds=await resolveLeaderWorkforceAgencyIds(scopeClient,
            `${first.slice(0,7)}-01`,[...(leaderAgencyIds??[])])
          if((internalAllowed && !await resolveLeaderInternalScope(scopeClient)) || [...(leaderAgencyIds??[])].some(id=>!latestAgencyIds.has(id)))
            return fail('WORKFORCE_LEADER_SCOPE_CHANGED',409)
        }catch{return fail('WORKFORCE_LEADER_SCOPE_CHANGED',409)}
      }
      const registrations=registrationRows
      const known=new Map(staffRows.map(s=>[s.id,s]))
      const registrationsByShift=new Map<string,typeof registrations>()
      for(const registration of registrations){
        const rows=registrationsByShift.get(registration.shift_id)??[]
        rows.push(registration)
        registrationsByShift.set(registration.shift_id,rows)
      }
      const segmentsById=new Map(segmentRows.map(segment=>[segment.id,segment]))
      const plannedByStaff=new Map<string,ScheduledStaffing[]>()
      const roleField={
        host:'host_id',support:'support_id',technical:'technical_id',
      }[input.role] as 'host_id'|'support_id'|'technical_id'
      for(const shift of shifts){
        const shiftRegistrations=(registrationsByShift.get(shift.id)??[])
          .filter(row=>row.operational_role===input.role)
        const shiftSegments=segmentRows.filter(segment=>segment.shift_id===shift.id)
        const addPlanned=(row:ScheduledStaffing)=>{
          plannedByStaff.set(row.staffId,[...(plannedByStaff.get(row.staffId)??[]),row])
        }
        if(shiftSegments.length){
          for(const registration of shiftRegistrations){
            if(!known.has(registration.user_id))continue
            if(!registration.staffing_segment_id)return fail('WORKFORCE_ASSIGNMENT_SEGMENT_MISSING',409)
            const segment=segmentsById.get(registration.staffing_segment_id)
            if(!segment||segment.shift_id!==shift.id||!segment.start_at)
              return fail('WORKFORCE_ASSIGNMENT_SEGMENT_INVALID',409)
            addPlanned({shiftId:shift.id,staffId:registration.user_id,role:input.role as WorkforceRole,
              assignmentId:registration.id,staffingSegmentId:segment.id,
              scheduledStartAt:segment.start_at,shiftDate:shift.date})
          }
          continue
        }
        if(!shift.start_at)return fail('WORKFORCE_SHIFT_TIMESTAMPS_MISSING',409)
        const representedStaff=new Set<string>()
        for(const registration of shiftRegistrations){
          if(registration.staffing_segment_id)return fail('WORKFORCE_ASSIGNMENT_SEGMENT_INVALID',409)
          representedStaff.add(registration.user_id)
          if(!known.has(registration.user_id))continue
          addPlanned({shiftId:shift.id,staffId:registration.user_id,role:input.role as WorkforceRole,
            assignmentId:registration.id,staffingSegmentId:null,
            scheduledStartAt:shift.start_at,shiftDate:shift.date})
        }
        const legacyStaff=shift[roleField]
        if(typeof legacyStaff==='string'&&legacyStaff&&!representedStaff.has(legacyStaff)&&known.has(legacyStaff)){
          addPlanned({shiftId:shift.id,staffId:legacyStaff,role:input.role as WorkforceRole,
            assignmentId:null,staffingSegmentId:null,scheduledStartAt:shift.start_at,shiftDate:shift.date})
        }
      }
      const registrationsById=new Map(registrations.map(row=>[row.id,row]))
      const evidence:ActualStaffingEvidence[]=actualRows
        .filter(e=>e.operational_role===input.role)
        .map(e=>({id:e.id,shiftId:e.shift_id,staffId:e.staff_id,
          assignmentId:e.assignment_id,
          staffingSegmentId:e.assignment_id?registrationsById.get(e.assignment_id)?.staffing_segment_id??null:null,
          role:e.operational_role,eventKind:e.event_kind,reviewStatus:e.review_status,
          startAt:e.actual_start_at,endAt:e.actual_end_at}))
      const evidenceByStaff=new Map<string,ActualStaffingEvidence[]>()
      for(const row of evidence){
        const rows=evidenceByStaff.get(row.staffId)??[]
        rows.push(row)
        evidenceByStaff.set(row.staffId,rows)
      }
      const results=[...plannedByStaff].map(([staffId,planned])=>({
        ...summarizeWorkforcePerformance(staffId,input.role,planned,
          evidenceByStaff.get(staffId)??[],{lateGraceMinutes:grace}),
        name:known.get(staffId)?.full_name??null,
        department:known.get(staffId)?.department??null,
      }))
      const leaderboardPolicy=(options.leaderboardMin??(()=>
        envInt('WORKFORCE_LEADERBOARD_MIN_VERIFIED_SHIFTS')))()
      const leaderboard=leaderboardPolicy!==null
        ?rankVerifiedWorkforce(results,leaderboardPolicy).map((s,index)=>({
          rank:index+1,staff_id:s.staffId,name:known.get(s.staffId)?.full_name??null,
          punctuality_pct:s.punctualityPct,approved_worked_shifts:s.approvedWorkedShifts,
          approved_actual_minutes:s.approvedActualMinutes,
        })):[]
      const unmatched=evidence.filter(e=>!(plannedByStaff.get(e.staffId)??[]).some(p=>
        p.shiftId===e.shiftId&&p.role===e.role&&(e.assignmentId
          ?p.assignmentId===e.assignmentId
          :e.staffingSegmentId?p.staffingSegmentId===e.staffingSegmentId:!p.assignmentId&&!p.staffingSegmentId))).length
      const search=input.search?.trim().toLocaleLowerCase()??''
      const matching=results.filter(s=>(!input.staff_id||s.staffId===input.staff_id)
        &&(!input.record||(input.record==='complete'?s.isComplete:!s.isComplete))
        &&(!search||[s.staffId,s.name,s.department].some(value=>value?.toLocaleLowerCase().includes(search))))
      if(input.page_size){
        const sign=input.direction==='desc'?-1:1
        matching.sort((a,b)=>{
          const compared=input.sort==='assigned'?a.assignedShifts-b.assignedShifts
            :input.sort==='approved_minutes'?a.approvedActualMinutes-b.approvedActualMinutes
            :input.sort==='punctuality'?(a.punctualityPct??-1)-(b.punctualityPct??-1)
            :(a.name||a.staffId).localeCompare(b.name||b.staffId)
          return sign*compared||a.staffId.localeCompare(b.staffId)
        })
      }
      const totalPages=input.page_size?Math.max(1,Math.ceil(matching.length/input.page_size)):1
      const page=input.page_size?Math.min(input.page??1,totalPages):1
      const staff=input.page_size?matching.slice((page-1)*input.page_size,page*input.page_size):matching
      return Response.json({
        ok:true,period,...(period.includes('-')?{month:period}:{year:period}),role:input.role,team:aggregateWorkforceTeam(results),
        staff,staff_pagination:input.page_size?{
          page,page_size:input.page_size,total_count:matching.length,total_pages:totalPages,
          has_next:page<totalPages,has_previous:page>1,
        }:undefined,leaderboard,
        leaderboard_policy_configured:leaderboardPolicy!==null,
        unmatched_approved_segments:unmatched,
        gmv_per_hour:null,orders_per_hour:null,
        warning:unmatched>0?'UNMATCHED_APPROVED_STAFFING_REQUIRES_RECONCILIATION':null,
      },{headers:{'Cache-Control':'no-store'}})
    }catch(e){
      if(isAuthorizationError(e))return authorizationErrorResponse(e)
      if(e instanceof z.ZodError)return fail('WORKFORCE_TEAM_QUERY_INVALID',400)
      if(e instanceof WorkforceCalculationError)return fail(e.code,409)
      if(e instanceof WorkforceScopeReadError)return fail(e.code,503)
      if(e instanceof Error&&e.message==='WORKFORCE_AGENCY_SCOPE_UNAVAILABLE')
        return fail('WORKFORCE_LEADER_SCOPE_UNAVAILABLE',503)
      if(e instanceof Error&&e.message==='WORKFORCE_LEADERBOARD_POLICY_REQUIRED')
        return fail('WORKFORCE_LEADERBOARD_POLICY_INVALID',409)
      return fail('WORKFORCE_TEAM_FAILED',503)
    }
  }}
}
