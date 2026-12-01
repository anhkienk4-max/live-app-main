import { z } from 'zod'
import { createClient } from '@/lib/supabase/client'
import { getAuthMode } from '@/lib/auth/authMode'

export const standaloneIncidentTypes = ['skip','absent','authorized_absence','late','early_leave'] as const
export type StandaloneIncidentType = typeof standaloneIncidentTypes[number]
const incident = z.object({
  id:z.string().uuid(),shift_id:z.string(),original_registration_id:z.string(),original_staff_id:z.string(),
  staffing_segment_id:z.string().nullable(),operational_role:z.enum(['host','support','technical']),
  business_date:z.string().date(),incident_type:z.enum(standaloneIncidentTypes),
  review_state:z.enum(['pending','confirmed','rejected','corrected']),reason:z.string(),
  version:z.number().int().positive(),effective_at:z.string(),verified_late_minutes:z.number().int().nonnegative().nullable(),
})
const row = z.object({incident,note_id:z.string().min(1),replayed:z.boolean().optional()})
export type StandaloneIncident = z.infer<typeof row>
export type StandaloneIncidentRequest = {
  p_action:'record'|'confirm'|'reject'|'correct';p_shift_id:string;p_registration_id:string;
  p_incident_id:string|null;p_expected_version:number|null;p_incident_type:StandaloneIncidentType|null;
  p_reason:string;p_effective_at:string|null;p_idempotency_key:string
}
function client() {
  if(getAuthMode()!=='supabase') throw new Error('INCIDENT_WORKFLOW_UNAVAILABLE')
  return createClient()
}
export const standaloneIncidentService = {
  async list(shiftId:string):Promise<StandaloneIncident[]> {
    const {data,error}=await client().rpc('list_shift_standalone_incidents_v1',{p_shift_id:shiftId})
    if(error) throw new Error(error.code || 'INCIDENT_READ_FAILED')
    const rows=z.array(row).parse(data)
    if(rows.some(item=>item.incident.shift_id!==shiftId)) throw new Error('INCIDENT_SCOPE_MISMATCH')
    return rows
  },
  async mutate(request:StandaloneIncidentRequest):Promise<StandaloneIncident> {
    const {data,error}=await client().rpc('mutate_staff_incident_v1',request)
    if(error) throw new Error(error.code || 'INCIDENT_WRITE_FAILED')
    const result=row.parse(data)
    if(result.incident.shift_id!==request.p_shift_id||result.incident.original_registration_id!==request.p_registration_id
      ||(request.p_incident_id&&result.incident.id!==request.p_incident_id)) throw new Error('INCIDENT_RECEIPT_MISMATCH')
    return result
  }
}
