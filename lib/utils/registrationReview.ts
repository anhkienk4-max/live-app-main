import type { Shift, ShiftRegistration } from '@/lib/types/database.types'
import { businessLocalDate, resolveShiftDateTime } from '@/lib/utils/shiftUtils'
import { formatWallTimeInTimezone } from '@/lib/utils/staffingSemantics'

export function exactReviewSegment(shift: Shift | undefined, registration: ShiftRegistration) {
  if (!shift || shift.id !== registration.shift_id || !registration.staffing_segment_id) return undefined
  return shift.persisted_staffing_segments?.find(s => s.shift_id === shift.id && s.id === registration.staffing_segment_id && Number.isFinite(Date.parse(s.start_at)) && Number.isFinite(Date.parse(s.end_at)) && Date.parse(s.end_at) > Date.parse(s.start_at))
}

export function reviewAssignmentTime(shift: Shift | undefined, registration: ShiftRegistration): { startAt: Date; endAt: Date } | undefined {
  if (!shift || shift.id !== registration.shift_id) return undefined
  if (registration.staffing_segment_id) {
    const segment = exactReviewSegment(shift, registration)
    return segment ? { startAt: new Date(segment.start_at), endAt: new Date(segment.end_at) } : undefined
  }
  const time = resolveShiftDateTime(shift.date, shift.start_time, shift.end_time, shift.timezone)
  return time?.valid ? { startAt: time.startAt, endAt: time.endAt } : undefined
}

export function reviewAssignmentLabel(shift: Shift | undefined, registration: ShiftRegistration): string {
  if (registration.staffing_segment_id) {
    const segment = exactReviewSegment(shift, registration)
    if (!segment) return 'Khung ca chưa xác minh'
    const start = new Date(segment.start_at)
    const end = new Date(segment.end_at)
    return `K${String(segment.segment_index).padStart(2,'0')} · ${businessLocalDate(start, shift?.timezone)} ${formatWallTimeInTimezone(start, shift?.timezone)} – ${businessLocalDate(end, shift?.timezone)} ${formatWallTimeInTimezone(end, shift?.timezone)}`
  }
  return shift && shift.id === registration.shift_id ? `Ca tổng · ${shift.date} · ${shift.start_time} – ${shift.end_time}${shift.crosses_midnight ? ' (qua ngày)' : ''}` : 'Ca chưa xác minh'
}

export function reviewSegmentCapacity(shift: Shift | undefined, registration: ShiftRegistration, rows: readonly ShiftRegistration[]) {
  const segment = exactReviewSegment(shift, registration)
  if (!segment) return undefined
  const role = registration.operational_role
  const required = role === 'host' ? segment.required_host_count : role === 'support' ? segment.required_support_count : segment.required_technical_count
  const matching = rows.filter(r => r.shift_id === registration.shift_id && r.staffing_segment_id === segment.id && r.operational_role === role)
  const approved = matching.filter(r => r.status === 'approved' || r.status === 'manually_assigned').length
  const pending = matching.filter(r => r.status === 'pending').length
  return { role, required, approved, pending, remaining: Math.max(0, required - approved) }
}
