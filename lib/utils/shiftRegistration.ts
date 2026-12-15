import type { OperationalRole, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { resolveShiftDateTime } from '@/lib/utils/shiftUtils'

export type RegistrationCtaState =
  | 'eligible'
  | 'pending'
  | 'approved'
  | 'full'
  | 'closed'
  | 'conflict'
  | 'not_eligible'

export interface RegistrationCtaResult {
  role: OperationalRole
  state: RegistrationCtaState
  registration?: ShiftRegistration
}

export async function runEligibleRegistration(
  result: RegistrationCtaResult,
  onRegister: (role: OperationalRole) => Promise<void>,
): Promise<boolean> {
  if (result.state !== 'eligible') return false
  await onRegister(result.role)
  return true
}

const roles: OperationalRole[] = ['host', 'support', 'technical']
const requiredField: Record<OperationalRole, 'required_host_count' | 'required_support_count' | 'required_technical_count'> = {
  host: 'required_host_count',
  support: 'required_support_count',
  technical: 'required_technical_count',
}

const isStaffed = (registration: ShiftRegistration) =>
  registration.status === 'approved' || registration.status === 'manually_assigned'

const isActiveRegistration = (registration: ShiftRegistration) =>
  registration.status === 'pending' || isStaffed(registration)

const shiftsOverlap = (left: Shift, right: Shift) => {
  const leftTime = resolveShiftDateTime(left.date, left.start_time, left.end_time, left.timezone)
  const rightTime = resolveShiftDateTime(right.date, right.start_time, right.end_time, right.timezone)
  if (!leftTime?.valid || !rightTime?.valid) return false
  return leftTime.startAt < rightTime.endAt && rightTime.startAt < leftTime.endAt
}

export const isShiftClosed = (shift: Shift, now: Date = new Date()) => {
  if (shift.registration_locked) return true
  if (shift.status !== 'scheduled') return true
  if (shift.registration_cutoff_at) {
    const cutoff = new Date(shift.registration_cutoff_at)
    if (!Number.isNaN(cutoff.getTime()) && cutoff <= now) return true
  }
  const endAt = shift.end_at ? new Date(shift.end_at) : resolveShiftDateTime(shift.date, shift.start_time, shift.end_time, shift.timezone)?.endAt
  if (endAt && !Number.isNaN(endAt.getTime()) && endAt <= now) return true
  return false
}

/**
 * Checks whether a shift is open for registration according to operational rules:
 * - Shift status is strictly 'scheduled' and NOT locked
 * - Registration cutoff has NOT passed (or if no cutoff, end_at has NOT passed)
 * - Shift has at least one unfilled role (host, support, or technical, or filtered targetRoles)
 */
export function isShiftOpenForRegistration(
  shift: Shift,
  registrations?: ShiftRegistration[],
  now: Date = new Date(),
  targetRoles?: OperationalRole[],
): boolean {
  if (shift.deleted_at || shift.archived_at) return false
  if (isShiftClosed(shift, now)) return false

  const checkRoles: OperationalRole[] = (targetRoles && targetRoles.length > 0)
    ? targetRoles
    : ['host', 'support', 'technical']
  return checkRoles.some(role => {
    const required = shift[requiredField[role]] ?? (role === 'host' ? 1 : 0)
    if (required <= 0) return false

    if (shift.staffing_summary && shift.staffing_summary.length > 0) {
      const summary = shift.staffing_summary.find(s => s.role === role)
      if (summary) return summary.approved < summary.required || summary.remaining > 0
    }

    if (registrations && registrations.length > 0) {
      const approvedCount = registrations.filter(
        r => r.shift_id === shift.id && r.operational_role === role && isStaffed(r),
      ).length
      return approvedCount < required
    }

    const directAssigned =
      role === 'host' ? shift.host_id : role === 'support' ? shift.support_id : shift.technical_id
    return !directAssigned
  })
}

/**
 * Determines whether an assignee/registrant can cancel their own registration.
 * Aligns strictly with backend RPC public.cancel_own_shift_registration:
 * - Forbidden for manual assignment (source === 'manual_assignment' or status === 'manually_assigned')
 * - Registration status must be 'pending' or 'approved'
 * - Shift status must be 'scheduled' and NOT locked
 * - Shift registration cutoff must not have passed (if set)
 * - Shift end_at must not have passed
 */
export function canSelfCancelRegistration(
  registration: ShiftRegistration,
  shift: Shift,
  now: Date = new Date(),
): boolean {
  if (registration.source === 'manual_assignment' || registration.status === 'manually_assigned') {
    return false
  }
  if (registration.status !== 'pending' && registration.status !== 'approved') {
    return false
  }
  if (shift.status !== 'scheduled' || shift.registration_locked) {
    return false
  }
  if (shift.registration_cutoff_at) {
    const cutoff = new Date(shift.registration_cutoff_at)
    if (!Number.isNaN(cutoff.getTime()) && cutoff <= now) return false
  }
  const endAt = shift.end_at ? new Date(shift.end_at) : resolveShiftDateTime(shift.date, shift.start_time, shift.end_time, shift.timezone)?.endAt
  if (endAt && !Number.isNaN(endAt.getTime()) && endAt <= now) return false

  return true
}

export function formatRegistrationErrorMessage(message: string): string {
  const normalized = message.trim()
  const upper = normalized.toUpperCase()
  if (upper.includes('REGISTRATION_CLOSED') || normalized.includes('Registration is closed')) {
    return 'Ca này đã đóng đăng ký hoặc đã hết thời hạn đăng ký.'
  }
  if (upper.includes('STAFFING_SEGMENT_FULL') || upper.includes('SHIFT_CAPACITY_EXCEEDED') || upper.includes('CAPACITY_EXCEEDED') || normalized.includes('No remaining position')) {
    return 'Vị trí cho vai trò này đã đủ số lượng người đăng ký / phân công.'
  }
  if (upper.includes('SHIFT_CONFLICT') || upper.includes('REGISTRATION_CONFLICT') || normalized.includes('Schedule conflict')) {
    return 'Bạn bị trùng lịch với một ca trực khác vào cùng thời điểm.'
  }
  if (upper.includes('ROLE_NOT_ELIGIBLE') || normalized.includes('role is not assigned') || normalized.includes('không có vai trò')) {
    return 'Hồ sơ nhân sự của bạn không có vai trò này để đăng ký.'
  }
  if (upper.includes('ALREADY_REGISTERED') || normalized.includes('already has this role') || normalized.includes('already registered') || normalized.includes('double registration')) {
    return 'Bạn đã đăng ký hoặc được phân công vai trò này trong ca.'
  }
  if (upper.includes('STAFFING_SEGMENT_SELECTION_REQUIRED')) {
    return 'Ca có nhiều phân đoạn phù hợp. Hãy chọn rõ phân đoạn trước khi phân công.'
  }
  if (upper.includes('STAFFING_SEGMENT_ROLE_INCOMPATIBLE')) {
    return 'Không có phân đoạn nào định biên vai trò này. Hãy rà soát cấu hình ca.'
  }
  if (normalized.includes('cannot occupy multiple roles')) {
    return 'Nhân sự không thể đảm nhiệm nhiều vai trò trong cùng một ca.'
  }
  return normalized || 'Không thể thực hiện đăng ký.'
}

/**
 * Single UI eligibility/status resolver shared by calendar and shift detail.
 * Backend RPCs remain authoritative; this only determines the action/status to render.
 */
export function resolveRegistrationCta({
  allShifts = [],
  now = new Date(),
  registrations,
  shift,
  user,
}: {
  allShifts?: Shift[]
  now?: Date
  registrations: ShiftRegistration[]
  shift: Shift
  user: User | null
}): RegistrationCtaResult[] {
  return roles.map(role => {
    if (!user || !user.operational_roles?.includes(role)) {
      return { role, state: 'not_eligible' }
    }

    const mine = registrations.filter(registration =>
      registration.shift_id === shift.id &&
      registration.user_id === user.id &&
      registration.operational_role === role &&
      isActiveRegistration(registration),
    )
    const current = mine.find(registration => isStaffed(registration)) ?? mine[0]
    if (current) return { role, state: isStaffed(current) ? 'approved' : 'pending', registration: current }
    if (isShiftClosed(shift, now)) return { role, state: 'closed' }

    const sameShiftOtherRole = registrations.some(registration =>
      registration.shift_id === shift.id &&
      registration.user_id === user.id &&
      registration.operational_role !== role &&
      isActiveRegistration(registration),
    )
    if (sameShiftOtherRole && !shift.allow_multi_role) return { role, state: 'conflict' }

    const conflict = registrations.some(registration => {
      if (registration.user_id !== user.id || !isActiveRegistration(registration)) return false
      if (registration.shift_id === shift.id) return false
      const otherShift = allShifts.find(candidate => candidate.id === registration.shift_id)
      return Boolean(otherShift && shiftsOverlap(otherShift, shift))
    })
    if (shift.registration_conflict || conflict) return { role, state: 'conflict' }

    const staffedCount = shift.staffing_summary?.find(summary => summary.role === role)?.approved ?? registrations.filter(registration =>
      registration.shift_id === shift.id &&
      registration.operational_role === role &&
      isStaffed(registration),
    ).length
    const required = shift[requiredField[role]] ?? 1
    return staffedCount >= required ? { role, state: 'full' } : { role, state: 'eligible' }
  })
}

/** Read-only eligibility hint for an exact persisted segment. RLS may hide other
 * applicants; a positive hint is not a reservation or a server capacity decision. */
export type RegistrationSegment = {
  id: string
  segment_index: number
  start_at: string
  end_at: string
  required_host_count: number
  required_support_count: number
  required_technical_count: number
}

export function resolveSegmentRegistrationCta({
  shift, segment, segments, registrations, allShifts = [], user, now = new Date(),
}: {
  shift: Shift
  segment: RegistrationSegment
  segments: readonly RegistrationSegment[]
  registrations: ShiftRegistration[]
  allShifts?: Shift[]
  user: User | null
  now?: Date
}): RegistrationCtaResult[] {
  const start = Date.parse(segment.start_at)
  const end = Date.parse(segment.end_at)
  const valid = Number.isFinite(start) && Number.isFinite(end) && end > start
  const mine = registrations.filter(r => r.shift_id === shift.id && r.user_id === user?.id && isActiveRegistration(r))
  return roles.map(role => {
    if (!user || !user.operational_roles?.includes(role)) return { role, state: 'not_eligible' }
    const existing = mine.find(r => r.operational_role === role && r.staffing_segment_id === segment.id)
    if (existing) return { role, state: isStaffed(existing) ? 'approved' : 'pending', registration: existing }
    if (!valid || shift.deleted_at || shift.archived_at || isShiftClosed(shift, now) || end <= now.getTime()) return { role, state: 'closed' }
    if (segment[requiredField[role]] <= 0) return { role, state: 'full' }
    if (mine.some(r => r.operational_role === role && !r.staffing_segment_id)) return { role, state: 'conflict' }
    if (!shift.allow_multi_role && mine.some(r => r.operational_role !== role)) return { role, state: 'conflict' }
    if (mine.some(r => {
      if (r.operational_role !== role) return false
      const other = segments.find(s => s.id === r.staffing_segment_id)
      return !other || (Date.parse(other.start_at) < end && Date.parse(other.end_at) > start)
    })) return { role, state: 'conflict' }
    // Match the existing conservative cross-parent conflict policy; RPC checks unseen rows.
    if (registrations.some(r => {
      if (r.user_id !== user.id || r.shift_id === shift.id || !isActiveRegistration(r)) return false
      const other = allShifts.find(s => s.id === r.shift_id)
      return Boolean(other && !other.deleted_at && !other.archived_at && other.status !== 'cancelled' && shiftsOverlap(other, shift))
    })) return { role, state: 'conflict' }
    const visibleApproved = registrations.filter(r => r.shift_id === shift.id && r.staffing_segment_id === segment.id && r.operational_role === role && isStaffed(r)).length
    return { role, state: visibleApproved >= segment[requiredField[role]] ? 'full' : 'eligible' }
  })
}
