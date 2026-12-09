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
const arrivalVerification=z.object({
  policy_version:z.literal('ADA-D08-2026-12-06'),source:z.enum(['ops_check_in','zalo_evidence']),
  ops_event_id:z.string().uuid().nullable(),evidence_ref:z.string().nullable(),
  arrival_at:z.string(),deadline_at:z.string(),segment_start_at:z.string(),
  offset_minutes:z.union([z.literal(15),z.literal(30)]),reviewer_id:z.string(),reviewed_at:z.string(),
  verified_late_minutes:z.number().int().positive()
})
const arrivalSources=z.object({
  incident_id:z.string().uuid(),version:z.number().int().positive(),
  ops_check_in:z.object({event_id:z.string().uuid(),recorded_at:z.string()}).nullable(),
  verification:arrivalVerification.nullable()
})
export type IncidentArrivalSources=z.infer<typeof arrivalSources>
export type IncidentArrivalRequest={
  p_shift_id:string;p_incident_id:string;p_expected_version:number;p_source:'ops_check_in'|'zalo_evidence';
  p_ops_event_id:string|null;p_zalo_arrival_at:string|null;p_evidence_ref:string|null;p_reason:string;p_idempotency_key:string
}
type IncidentArrivalReceipt = {
  incident_id:string;version:number;verification:z.infer<typeof arrivalVerification>;replayed:boolean
}

// Do not present a successful verification when the RPC receipt belongs to a
// different arrival event or evidence record. The server remains authoritative.
export function assertIncidentArrivalReceiptMatches(request:IncidentArrivalRequest, result:IncidentArrivalReceipt):void {
  const verification = result.verification
  const sourceMatches = verification.source === request.p_source
    && (request.p_source === 'ops_check_in'
      ? request.p_ops_event_id !== null
        && verification.ops_event_id === request.p_ops_event_id
        && verification.evidence_ref === null
        && request.p_zalo_arrival_at === null
        && request.p_evidence_ref === null
      : request.p_ops_event_id === null
        && verification.ops_event_id === null
        && typeof request.p_zalo_arrival_at === 'string'
        && Number.isFinite(Date.parse(request.p_zalo_arrival_at))
        && Date.parse(verification.arrival_at) === Date.parse(request.p_zalo_arrival_at)
        && typeof request.p_evidence_ref === 'string'
        && request.p_evidence_ref.trim().length > 0
        && verification.evidence_ref === request.p_evidence_ref.trim())
  if (result.incident_id !== request.p_incident_id
    || result.version !== request.p_expected_version + 1
    || !sourceMatches) throw new Error('INCIDENT_RECEIPT_MISMATCH')
}

function client() {
  if(getAuthMode()!=='supabase') throw new Error('INCIDENT_WORKFLOW_UNAVAILABLE')
  return createClient()
}
export function extractStandaloneIncidentErrorCode(
  error: { code?: string | null; message?: string | null; details?: string | null } | null | undefined,
  fallback: string,
): string {
  const message = error?.message?.trim() ?? ''
  const upperToken = /\b([A-Z][A-Z0-9_]{3,})\b/u.exec(message)?.[1]
  if (error?.code === 'P0001' || !error?.code) {
    if (upperToken) return upperToken
    if (message) return message
  }
  return upperToken || error?.code || fallback
}
export function mapStandaloneIncidentError(error: unknown, isVi = true): string {
  const raw = error instanceof Error ? error.message : String(error ?? '')
  const code = raw.toUpperCase()
  if (code.includes('INCIDENT_RECEIPT_MISMATCH')) return isVi
    ? 'Phản hồi lưu không khớp yêu cầu. Vui lòng tải lại sự cố để kiểm tra trước khi thử lại.'
    : 'The saved receipt does not match the request. Reload the incident before retrying.'
  if (code.includes('VERSION') || code.includes('CONFLICT') || code.includes('STALE')) {
    return isVi
      ? 'Xung đột phiên bản: sự cố đã được cập nhật trước đó. Vui lòng tải lại trước khi thao tác.'
      : 'Version conflict: this incident was modified elsewhere. Reload before retrying.'
  }
  if (code.includes('LOCK') || code.includes('PAYROLL') || code.includes('FINALIZED') || code.includes('PERIOD')) {
    return isVi
      ? 'Không thể thay đổi sự cố vì kỳ lương hoặc lịch sử ca đã bị khóa.'
      : 'Cannot modify incident because payroll or shift history is locked.'
  }
  if (code.includes('DUPLICATE') || code.includes('23505') || code.includes('ALREADY')) {
    return isVi
      ? 'Đã tồn tại bản ghi sự cố trùng cho phân công này.'
      : 'An incident record already exists for this assignment.'
  }
  if (code.includes('INCIDENT_MANAGER_REQUIRED') || code.includes('SCOPE') || code.includes('42501') || code.includes('UNAUTHORIZED') || code.includes('FORBIDDEN') || code.includes('DENIED')) {
    return isVi
      ? 'Không có quyền hoặc sai phạm vi Brand/Agency cho thao tác sự cố này.'
      : 'You lack permission or Brand/Agency scope for this incident action.'
  }
  if (code.includes('ARRIVAL_ON_TIME_RECLASSIFY')) return isVi?'Giờ có mặt đúng hạn. Hãy hiệu chỉnh phân loại sự kiện, không xác nhận đi trễ.':'Arrival was on time; correct the incident classification.'
  if (code.includes('ARRIVAL_HANDOVER_REVIEW_REQUIRED')) return isVi?'Ca thay người giữa khung cần rà soát riêng, chưa tính phút trễ tự động.':'Mid-segment replacement needs separate review.'
  if (code.includes('ARRIVAL')) return isVi?'Không xác minh được giờ có mặt. Kiểm tra nguồn, mốc thời gian, quyền và phiên bản triển khai.':'Arrival verification unavailable or invalid; check evidence, access and deployment.'
  if (code.includes('REASON')) {
    return isVi
      ? 'Vui lòng nhập lý do hợp lệ khi ghi nhận, duyệt hoặc hiệu chỉnh sự cố.'
      : 'Please provide a valid reason for this incident action.'
  }
  return isVi
    ? 'Không lưu được sự cố. Kiểm tra quyền, thời gian, bản ghi trùng hoặc tải lại nếu có xung đột phiên bản.'
    : 'Unable to save incident. Check permissions, timestamps, duplicates, or reload on version conflict.'
}
export const standaloneIncidentService = {
  async arrivalSources(shiftId:string,incidentId:string):Promise<IncidentArrivalSources> {
    const {data,error}=await client().rpc('get_staff_incident_arrival_sources_v1',{p_shift_id:shiftId,p_incident_id:incidentId})
    if(error)throw new Error(extractStandaloneIncidentErrorCode(error,'INCIDENT_ARRIVAL_UNAVAILABLE'))
    const parsed=arrivalSources.parse(data)
    if(parsed.incident_id!==incidentId)throw new Error('INCIDENT_SCOPE_MISMATCH')
    return parsed
  },
  async verifyArrival(request:IncidentArrivalRequest) {
    const {data,error}=await client().rpc('verify_staff_incident_lateness_v1',request)
    if(error)throw new Error(extractStandaloneIncidentErrorCode(error,'INCIDENT_ARRIVAL_WRITE_FAILED'))
    const result=z.object({incident_id:z.string().uuid(),version:z.number().int().positive(),verification:arrivalVerification,replayed:z.boolean()}).parse(data)
    assertIncidentArrivalReceiptMatches(request,result)
    return result
  },
  async list(shiftId:string):Promise<StandaloneIncident[]> {
    const {data,error}=await client().rpc('list_shift_standalone_incidents_v1',{p_shift_id:shiftId})
    if(error) {
      const code = extractStandaloneIncidentErrorCode(error, 'INCIDENT_READ_FAILED')
      throw Object.assign(new Error(code), { code })
    }
    const rows=z.array(row).parse(data)
    if(rows.some(item=>item.incident.shift_id!==shiftId)) throw new Error('INCIDENT_SCOPE_MISMATCH')
    return rows
  },
  async mutate(request:StandaloneIncidentRequest):Promise<StandaloneIncident> {
    const {data,error}=await client().rpc('mutate_staff_incident_v1',request)
    if(error) {
      const code = extractStandaloneIncidentErrorCode(error, 'INCIDENT_WRITE_FAILED')
      throw Object.assign(new Error(code), { code })
    }
    const result=row.parse(data)
    if(result.incident.shift_id!==request.p_shift_id||result.incident.original_registration_id!==request.p_registration_id
      ||(request.p_incident_id&&result.incident.id!==request.p_incident_id)) throw new Error('INCIDENT_RECEIPT_MISMATCH')
    return result
  }
}
