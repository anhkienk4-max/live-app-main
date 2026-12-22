import 'server-only'
import { isFeatureEnabled } from '@/lib/flags'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizationErrorResponse, isAuthorizationError,
  requireUser, type ServerUserResolver } from '@/lib/server/authGuards'
import { createSupabaseAdminClient } from '@/lib/server/supabaseAdmin'
import { summarizeWorkforcePerformance, type ScheduledStaffing } from '@/lib/workforce/workforcePerformance'
import { WorkforceCalculationError, type ActualStaffingEvidence,
  type WorkforceRole } from '@/lib/workforce/payrollCalculation'
import { WORKFORCE_LATE_GRACE_MINUTES } from '@/lib/workforce/workforcePolicy'
import { workforcePeriodRange } from '@/lib/workforce/workforcePeriod'
import { readCompleteWorkforceRows, readWorkforceRowsForShifts,
  WorkforceScopeReadError } from '@/lib/server/workforceScopePagination'
import { resolveLeaderWorkforceAgencyIds, resolveLeaderInternalScope, leaderCanReadWorkforceShift, workforceShiftSource } from '@/lib/server/workforceAgencyScope'

const noStore={'Cache-Control':'no-store'}
const fail=(code:string,status:number)=>Response.json({ok:false,error:{code}},{status,headers:noStore})
const params=z.object({
  period:z.string().regex(/^\d{4}(?:-(0[1-9]|1[0-2]))?$/u).optional(),
  month:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u).optional(),
  staff_id:z.string().min(1).max(120),
  role:z.enum(['host','support','technical']),
}).strict().refine(input=>Boolean(input.period||input.month)&&!(input.period&&input.month))
type Depends={
  createClient?:()=>SupabaseClient
  resolveUser?:ServerUserResolver
  createScopeClient?:(request:Request)=>Promise<{rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{
    data:unknown;error:{code?:string}|null
  }> }>
  isEnabled?:()=>boolean
  lateGraceMinutes?:()=>number | null
}
type WorkforceScopeClient=Awaited<ReturnType<NonNullable<Depends['createScopeClient']>>>
export function createWorkforcePerformanceHandler(deps:Depends={}) {
  const db=deps.createClient??createSupabaseAdminClient
  const readGrace=deps.lateGraceMinutes??(()=>WORKFORCE_LATE_GRACE_MINUTES)
  return {
    async GET(request:Request):Promise<Response>{
      try{
        const user=await requireUser(request,deps.resolveUser)
        const raw=new URL(request.url).searchParams
        const input=params.parse(Object.fromEntries(raw.entries()))
        const isSupervisor=user.systemPermission==='admin'||user.systemPermission==='leader'
        if(!isSupervisor&&user.businessUserId!==input.staff_id)return fail('PERMISSION_DENIED',403)
        if(!(deps.isEnabled??(()=>isFeatureEnabled('actual_staffing')))())
          return fail('WORKFORCE_FEATURE_DISABLED',503)
        const grace=readGrace()
        if(!Number.isSafeInteger(grace)||grace===null||grace<0||grace>120)
          return fail('WORKFORCE_GRACE_POLICY_NOT_CONFIGURED',409)
        const period=input.period??input.month!
        const {from:first,to:last}=workforcePeriodRange(period)
        const client=db()
        let leaderBrandIds:string[]|null=null
        let leaderAgencyIds:Set<string>|null=null
        let internalAllowed=false
        let scopeClient:WorkforceScopeClient|null=null
        if(user.systemPermission==='leader'){
          try{
            scopeClient=deps.createScopeClient
              ?await deps.createScopeClient(request)
              :await (await import('@/lib/supabase/server')).createClient() as unknown as WorkforceScopeClient
            if(!scopeClient)return fail('WORKFORCE_LEADER_SCOPE_UNAVAILABLE',503)
            const scope=await scopeClient.rpc('rc19_current_leader_brand_ids',{p_scope_key:'workforce.read'})
            if(scope.error||!Array.isArray(scope.data)
              ||scope.data.some(value=>typeof value!=='string'||!value.trim()))
              return fail('WORKFORCE_LEADER_SCOPE_UNAVAILABLE',503)
            leaderBrandIds=[...new Set(scope.data as string[])]
            if(!leaderBrandIds.length)return fail('WORKFORCE_LEADER_SCOPE_DENIED',403)
          }catch{return fail('WORKFORCE_LEADER_SCOPE_UNAVAILABLE',503)}
        }
        const preflightShifts=await readCompleteWorkforceRows(
          (from,to)=>{
            const query=client.from('shifts').select('id,date,start_at,status,brand_id,execution_source,authoritative_agency_id',{count:'exact'})
              .gte('date',first).lte('date',last).is('deleted_at',null).is('archived_at',null)
            return leaderBrandIds
              ?query.in('brand_id',leaderBrandIds).order('id',{ascending:true}).range(from,to)
              :query.order('id',{ascending:true}).range(from,to)
          },
          'WORKFORCE_PLANNED_SCOPE_INCOMPLETE',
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
          (chunk,from,to)=>client.from('shifts')
            .select('id,date,start_at,status,host_id,support_id,technical_id,brand_id,execution_source,authoritative_agency_id',{count:'exact'})
            .in('id',chunk).gte('date',first).lte('date',last).is('deleted_at',null).is('archived_at',null)
            .order('id',{ascending:true}).range(from,to),
          'WORKFORCE_PLANNED_SCOPE_INCOMPLETE',
        ):[]
        const visibleShifts=shiftRows.filter(shift=>!leaderBrandIds ||
          (leaderBrandIds.includes(shift.brand_id) && leaderCanReadWorkforceShift(shift,leaderAgencyIds!,internalAllowed)))
        const monthShiftIds=visibleShifts.map(shift=>shift.id)
        const registrationRows=await readWorkforceRowsForShifts(
          monthShiftIds,
          (chunk,from,to)=>client.from('shift_registrations')
            .select('id,shift_id,staffing_segment_id,user_id,operational_role,status',{count:'exact'})
            .eq('user_id',input.staff_id)
            .in('status',['approved','manually_assigned'])
            .in('shift_id',chunk)
            .order('id',{ascending:true}).range(from,to),
          'WORKFORCE_PLANNED_SCOPE_INCOMPLETE',
        )
        const approvedAssignments=registrationRows.filter(r=>r.user_id===input.staff_id
          &&r.operational_role===input.role)
        const assignmentsByShift=new Map<string,typeof approvedAssignments>()
        for(const registration of approvedAssignments){
          assignmentsByShift.set(registration.shift_id,[...(assignmentsByShift.get(registration.shift_id)??[]),registration])
        }
        const segmentRows=await readWorkforceRowsForShifts(
          monthShiftIds,
          (chunk,from,to)=>client.from('shift_staffing_segments')
            .select('id,shift_id,start_at,end_at,segment_index',{count:'exact'})
            .in('shift_id',chunk).order('id',{ascending:true}).range(from,to),
          'WORKFORCE_PLANNED_SEGMENT_INCOMPLETE',
        )
        const segmentsById=new Map(segmentRows.map(segment=>[segment.id,segment]))
        const roleField={
          host:'host_id',support:'support_id',technical:'technical_id',
        }[input.role] as 'host_id'|'support_id'|'technical_id'
        const planned:ScheduledStaffing[]=[]
        for(const shift of visibleShifts){
          if(shift.status==='cancelled')continue
          const matchingAssignments=assignmentsByShift.get(shift.id)??[]
          const shiftSegments=segmentRows.filter(segment=>segment.shift_id===shift.id)
          if(shiftSegments.length){
            if(matchingAssignments.some(row=>!row.staffing_segment_id))
              return fail('WORKFORCE_ASSIGNMENT_SEGMENT_MISSING',409)
            for(const registration of matchingAssignments){
              const segment=segmentsById.get(registration.staffing_segment_id!)
              if(!segment||segment.shift_id!==shift.id||!segment.start_at)
                return fail('WORKFORCE_ASSIGNMENT_SEGMENT_INVALID',409)
              planned.push({shiftId:shift.id,staffId:input.staff_id,role:input.role as WorkforceRole,
                assignmentId:registration.id,staffingSegmentId:segment.id,
                scheduledStartAt:segment.start_at,shiftDate:shift.date})
            }
            continue
          }
          if(matchingAssignments.length){
            if(matchingAssignments.some(row=>row.staffing_segment_id))
              return fail('WORKFORCE_ASSIGNMENT_SEGMENT_INVALID',409)
            if(!shift.start_at)return fail('WORKFORCE_SHIFT_TIMESTAMPS_MISSING',409)
            planned.push(...matchingAssignments.map(registration=>({
              shiftId:shift.id,staffId:input.staff_id,role:input.role as WorkforceRole,
              assignmentId:registration.id,staffingSegmentId:null,
              scheduledStartAt:shift.start_at!,shiftDate:shift.date,
            })))
          }else if(shift[roleField]===input.staff_id){
            if(!shift.start_at)return fail('WORKFORCE_SHIFT_TIMESTAMPS_MISSING',409)
            planned.push({shiftId:shift.id,staffId:input.staff_id,role:input.role as WorkforceRole,
              assignmentId:null,staffingSegmentId:null,scheduledStartAt:shift.start_at,shiftDate:shift.date})
          }
        }
        const shiftIds=planned.map(s=>s.shiftId)
        if(!shiftIds.length){
          const empty=summarizeWorkforcePerformance(input.staff_id,input.role,[],[],{
            lateGraceMinutes:grace,
          })
          return Response.json({ok:true,period,...(period.includes('-')?{month:period}:{year:period}),performance:empty,
            gmv_per_hour:null,orders_per_hour:null,
            metrics_note:'No planned staffing matches this scope; no GMV attribution is inferred'},
            {headers:noStore})
        }
        const evidenceRows=await readWorkforceRowsForShifts(
          shiftIds,
          (chunk,from,to)=>client.from('workforce_actual_segments')
            .select('id,shift_id,staff_id,assignment_id,operational_role,event_kind,review_status,actual_start_at,actual_end_at',{count:'exact'})
            .eq('staff_id',input.staff_id).eq('operational_role',input.role)
            .eq('review_status','approved').in('shift_id',chunk)
            .order('id',{ascending:true}).range(from,to),
          'WORKFORCE_ACTUAL_SCOPE_INCOMPLETE',
        )
        const registrationById=new Map(approvedAssignments.map(row=>[row.id,row]))
        const evidence:ActualStaffingEvidence[]=evidenceRows.map(row=>({
          id:row.id,shiftId:row.shift_id,staffId:row.staff_id,role:row.operational_role,
          assignmentId:row.assignment_id,
          staffingSegmentId:row.assignment_id?registrationById.get(row.assignment_id)?.staffing_segment_id??null:null,
          eventKind:row.event_kind,reviewStatus:row.review_status,
          startAt:row.actual_start_at,endAt:row.actual_end_at,
        }))
        const performance=summarizeWorkforcePerformance(input.staff_id,input.role,
          planned,evidence,{lateGraceMinutes:grace})
        if(leaderBrandIds&&scopeClient){
          const [latestScope,latestAgencyIds]=await Promise.all([
            scopeClient.rpc('rc19_current_leader_brand_ids',{p_scope_key:'workforce.read'}),
            resolveLeaderWorkforceAgencyIds(scopeClient,`${first.slice(0,7)}-01`,[...(leaderAgencyIds??[])]),
          ])
          const latestBrands=Array.isArray(latestScope.data)?latestScope.data:[]
          if(latestScope.error||leaderBrandIds.some(id=>!latestBrands.includes(id))
            ||(internalAllowed && !await resolveLeaderInternalScope(scopeClient))
            ||[...(leaderAgencyIds??[])].some(id=>!latestAgencyIds.has(id)))
            return fail('WORKFORCE_LEADER_SCOPE_CHANGED',409)
        }
        return Response.json({
          ok:true,period,...(period.includes('-')?{month:period}:{year:period}),performance,
          gmv_per_hour:null,orders_per_hour:null,
          metrics_note:'Performance is evidence-based; no shift-level GMV attribution is approved',
        },{headers:noStore})
      }catch(e){
        if(isAuthorizationError(e))return authorizationErrorResponse(e)
        if(e instanceof z.ZodError)return fail('WORKFORCE_QUERY_INVALID',400)
        if(e instanceof WorkforceCalculationError)return fail(e.code,409)
        if(e instanceof WorkforceScopeReadError)return fail(e.code,503)
        return fail('WORKFORCE_PERFORMANCE_FAILED',503)
      }
    },
  }
}
