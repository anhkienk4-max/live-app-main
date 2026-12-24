import { getAuthMode } from '@/lib/auth/authMode'
import { hasPermission, resolveSystemPermission, type Permission } from '@/lib/permissions'
import { PROFILE_AVATAR_MAX_BYTES, PROFILE_AVATAR_MIME_TYPES } from '@/lib/services/profileAvatarStorageService'
import type { Brand, OperationalRole, Platform, Shift, ShiftRegistration, SwapRequest, User } from '@/lib/types/database.types'
import type { SelfAttendanceEvent } from '@/lib/utils/selfAttendanceContract'
import type { WorkforceCapabilities } from '@/lib/services/workforceService'

export const PROFILE_TAB_ORDER = [
  'overview',
  'personal',
  'jobs',
  'hours',
  'ability',
  'performance',
  'permissions',
  'preferences',
] as const

export type ProfileTabId = (typeof PROFILE_TAB_ORDER)[number]
export type ProfilePeriod = 'day' | 'week' | 'month' | 'all'
export type ProfileDateFormat = 'dd/MM/yyyy' | 'MM/dd/yyyy' | 'yyyy-MM-dd'
export type ProfileCalendarView = 'month' | 'week' | 'day' | 'list'

export interface ProfileAccountActivity {
  id: string
  title: string
  description: string
  time: string
}

export interface ProfileLocalPrefs {
  dateFormat: ProfileDateFormat
  calendarView: ProfileCalendarView
  inAppNotices: boolean
  preferredRoles: OperationalRole[]
}

export const DEFAULT_PROFILE_LOCAL_PREFS: ProfileLocalPrefs = {
  dateFormat: 'dd/MM/yyyy',
  calendarView: 'week',
  inAppNotices: true,
  preferredRoles: [],
}

export function isProfileTabId(value: string | null | undefined): value is ProfileTabId {
  return Boolean(value && (PROFILE_TAB_ORDER as readonly string[]).includes(value))
}

export function validateAvatarFile(file: { type?: string; size: number }):
  | { ok: true }
  | { ok: false; reason: 'invalid_type' | 'too_large' } {
  if (!file.type || !PROFILE_AVATAR_MIME_TYPES.includes(file.type as (typeof PROFILE_AVATAR_MIME_TYPES)[number])) {
    return { ok: false, reason: 'invalid_type' }
  }
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > PROFILE_AVATAR_MAX_BYTES) {
    return { ok: false, reason: 'too_large' }
  }
  return { ok: true }
}

export function computeProfileCompleteness(
  user: Pick<User, 'full_name' | 'email' | 'phone' | 'department'>,
  displayedAvatar: string | undefined,
  form: { full_name: string; phone: string; department: string },
  language: 'vi' | 'en'
) {
  const checks = [
    { key: 'full_name', label: language === 'vi' ? 'Họ và tên' : 'Full name', done: Boolean(form.full_name.trim()) },
    { key: 'email', label: 'Email', done: Boolean(user.email?.trim()) },
    { key: 'phone', label: language === 'vi' ? 'Điện thoại' : 'Phone', done: Boolean((form.phone || user.phone || '').trim()) },
    { key: 'department', label: language === 'vi' ? 'Bộ phận' : 'Department', done: Boolean((form.department || user.department || '').trim()) },
    { key: 'avatar', label: language === 'vi' ? 'Ảnh đại diện' : 'Avatar', done: Boolean(displayedAvatar) },
  ]
  const doneCount = checks.filter(c => c.done).length
  const totalCount = checks.length
  return {
    doneCount,
    totalCount,
    percent: Math.round((doneCount / totalCount) * 100),
    missingLabels: checks.filter(c => !c.done).map(c => c.label),
  }
}

function parseIsoDateDaysDelta(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  if (!y || !m || !d) return ymd
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  return dt.toISOString().slice(0, 10)
}

export function getPeriodBounds(period: ProfilePeriod, todayYmd: string): { from: string | null; to: string | null } {
  if (period === 'all') return { from: null, to: null }
  if (period === 'day') return { from: todayYmd, to: todayYmd }
  if (period === 'week') {
    const [y, m, d] = todayYmd.split('-').map(Number)
    const dt = new Date(Date.UTC(y, m - 1, d))
    const dow = (dt.getUTCDay() + 6) % 7
    return {
      from: parseIsoDateDaysDelta(todayYmd, -dow),
      to: parseIsoDateDaysDelta(todayYmd, 6 - dow),
    }
  }
  return {
    from: `${todayYmd.slice(0, 7)}-01`,
    to: `${todayYmd.slice(0, 7)}-31`,
  }
}

export function filterShiftsForPeriod(shifts: Shift[], period: ProfilePeriod, todayYmd: string): Shift[] {
  const { from, to } = getPeriodBounds(period, todayYmd)
  return shifts
    .filter(s => s.status !== 'cancelled' && !s.deleted_at && !s.archived_at)
    .filter(s => (!from || s.date >= from) && (!to || s.date <= to))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time))
}

function parseClockMinutes(hm: string | undefined | null): number | null {
  if (!hm) return null
  const [h, m] = hm.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  return h * 60 + m
}

export function computeShiftPlannedMinutes(
  shift: Pick<Shift, 'id' | 'start_time' | 'end_time' | 'persisted_staffing_segments'>,
  userId?: string,
  registrations?: ShiftRegistration[],
): number {
  const segs = shift.persisted_staffing_segments
  if (userId && Array.isArray(segs) && segs.length > 0 && Array.isArray(registrations) && registrations.length > 0) {
    const ownSegIds = new Set(
      registrations
        .filter(r => r.shift_id === shift.id && r.user_id === userId && ['approved', 'manually_assigned'].includes(r.status) && r.staffing_segment_id)
        .map(r => r.staffing_segment_id!)
    )
    const matched = segs.filter(seg => ownSegIds.has(seg.id))
    if (matched.length > 0) {
      let total = 0
      for (const seg of matched) {
        const s = Date.parse(seg.start_at)
        const e = Date.parse(seg.end_at)
        if (Number.isFinite(s) && Number.isFinite(e) && e > s) {
          total += Math.round((e - s) / 60_000)
        }
      }
      if (total > 0) return total
    }
  }
  const sMin = parseClockMinutes(shift.start_time)
  const eMin = parseClockMinutes(shift.end_time)
  if (sMin === null || eMin === null) return 0
  return eMin >= sMin ? eMin - sMin : (1440 - sMin) + eMin
}

export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes) || minutes < 0) return '—'
  const rounded = Math.round(minutes)
  const h = Math.floor(rounded / 60)
  const m = rounded % 60
  return `${h}h ${String(m).padStart(2, '0')}`
}

export interface BrandParticipationRow {
  brandId: string
  brandName: string
  brandColor?: string
  totalShifts: number
  completedShifts: number
  platforms: string[]
}

export function buildBrandParticipation(
  shifts: Shift[],
  brands: Brand[],
  platforms: Platform[],
): BrandParticipationRow[] {
  const brandById = new Map(brands.map(b => [b.id, b]))
  const platformById = new Map(platforms.map(p => [p.id, p.name]))
  const grouped = new Map<string, BrandParticipationRow>()

  for (const s of shifts) {
    if (s.status === 'cancelled' || s.deleted_at || s.archived_at) continue
    const existing = grouped.get(s.brand_id) ?? {
      brandId: s.brand_id,
      brandName: brandById.get(s.brand_id)?.name || s.brand_id,
      brandColor: brandById.get(s.brand_id)?.color,
      totalShifts: 0,
      completedShifts: 0,
      platforms: [],
    }
    existing.totalShifts += 1
    if (s.status === 'completed') existing.completedShifts += 1
    const pName = platformById.get(s.platform_id) || s.platform_id
    if (pName && !existing.platforms.includes(pName)) existing.platforms.push(pName)
    grouped.set(s.brand_id, existing)
  }

  return [...grouped.values()].sort((a, b) => b.totalShifts - a.totalShifts || a.brandName.localeCompare(b.brandName))
}

export interface AttendanceRollup {
  shift: Shift
  plannedMinutes: number
  checkInAt: string | null
  checkOutAt: string | null
  recordedMinutes: number | null
  statusLabel: string
  statusTone: 'done' | 'short' | 'live' | ''
  photoVerified: boolean
  eventsCount: number
}

export function summarizeShiftAttendance(
  shift: Shift,
  events: SelfAttendanceEvent[],
  userId: string,
  language: 'vi' | 'en',
  registrations?: ShiftRegistration[],
): AttendanceRollup {
  const plannedMinutes = computeShiftPlannedMinutes(shift, userId, registrations)
  const checkIn = events.find(e => e.event === 'check_in') ?? null
  const checkOut = events.find(e => e.event === 'check_out') ?? null
  let recordedMinutes: number | null = null
  if (checkIn?.recorded_at && checkOut?.recorded_at) {
    const startMs = Date.parse(checkIn.recorded_at)
    const endMs = Date.parse(checkOut.recorded_at)
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      recordedMinutes = Math.round((endMs - startMs) / 60_000)
    }
  }
  const photoVerified = events.some(e => e.photo_available)
  let statusLabel = language === 'vi' ? 'Chưa có chấm công' : 'No attendance'
  let statusTone: AttendanceRollup['statusTone'] = ''
  if (checkIn && checkOut) {
    statusLabel = language === 'vi' ? 'Đã check-out' : 'Checked out'
    statusTone = 'done'
  } else if (checkIn) {
    statusLabel = language === 'vi' ? 'Chưa check-out' : 'Pending check-out'
    statusTone = 'short'
  } else if (shift.status === 'completed') {
    statusLabel = language === 'vi' ? 'Thiếu chấm công' : 'Missing attendance'
    statusTone = 'live'
  }

  return {
    shift,
    plannedMinutes,
    checkInAt: checkIn?.recorded_at ?? null,
    checkOutAt: checkOut?.recorded_at ?? null,
    recordedMinutes,
    statusLabel,
    statusTone,
    photoVerified,
    eventsCount: events.length,
  }
}

export interface ProfilePermissionMatrixRow {
  group: string
  allowed: boolean
  scopeText: string
}

function decisionAllowed(
  user: User,
  permission: Permission,
  effectivePermissions: Partial<Record<Permission, boolean>> | null | undefined,
): boolean {
  if (effectivePermissions && permission in effectivePermissions && typeof effectivePermissions[permission] === 'boolean') {
    return Boolean(effectivePermissions[permission])
  }
  return hasPermission(user, permission)
}

export function buildPermissionMatrixRows(
  user: User,
  capabilities: WorkforceCapabilities | null | undefined,
  effectivePermissions: Partial<Record<Permission, boolean>> | null | undefined,
  language: 'vi' | 'en',
): ProfilePermissionMatrixRow[] {
  const sysPerm = resolveSystemPermission(user)
  const vi = language === 'vi'
  const canEditOwn = decisionAllowed(user, 'profile.edit_own', effectivePermissions)
  const canApproveShift = decisionAllowed(user, 'shifts.approve_registration', effectivePermissions) || decisionAllowed(user, 'shifts.edit', effectivePermissions)
  const canImport = decisionAllowed(user, 'shifts.import', effectivePermissions)
  const canReviewReport = decisionAllowed(user, 'reports.review', effectivePermissions)
  const canApproveSwap = decisionAllowed(user, 'swaps.approve', effectivePermissions)
  const canManageStaff = decisionAllowed(user, 'staff.manage', effectivePermissions) || decisionAllowed(user, 'permissions.manage', effectivePermissions)
  const canAudit = decisionAllowed(user, 'audit.view', effectivePermissions) || decisionAllowed(user, 'audit.view_team', effectivePermissions)
  const canPayrollManage = capabilities?.payroll && decisionAllowed(user, 'payroll.manage', effectivePermissions)
  const canPayslipOwn = capabilities?.own_performance !== false && decisionAllowed(user, 'payroll.view_own', effectivePermissions)

  return [
    {
      group: vi ? 'Lịch cá nhân / ca đang mở' : 'My schedule / open shifts',
      allowed: decisionAllowed(user, 'shifts.view_assigned', effectivePermissions),
      scopeText: vi ? 'Xem, đăng ký, rút đăng ký ca phù hợp' : 'View, register, withdraw within assigned scope',
    },
    {
      group: vi ? 'Hồ sơ cá nhân' : 'Own profile',
      allowed: canEditOwn,
      scopeText: canEditOwn
        ? (vi ? 'Sửa thông tin và ảnh của chính mình' : 'Edit personal info and avatar')
        : (vi ? 'Không áp dụng' : 'Not permitted'),
    },
    {
      group: vi ? 'Chấm công' : 'Attendance',
      allowed: decisionAllowed(user, 'attendance.record_own', effectivePermissions),
      scopeText: decisionAllowed(user, 'shifts.edit', effectivePermissions)
        ? (vi ? 'Ghi nhận của bản thân và duyệt theo phạm vi' : 'Record own attendance & review scoped records')
        : (vi ? 'Ghi nhận của bản thân' : 'Record own attendance'),
    },
    {
      group: vi ? 'Báo cáo' : 'Reports',
      allowed: decisionAllowed(user, 'reports.submit', effectivePermissions) || canReviewReport,
      scopeText: canReviewReport
        ? (vi ? 'Gửi, duyệt và xuất báo cáo' : 'Submit, review and export reports')
        : (vi ? 'Gửi báo cáo ca được phân công' : 'Submit reports for assigned shifts'),
    },
    {
      group: vi ? 'Điều phối ca' : 'Shift coordination',
      allowed: canApproveShift,
      scopeText: canApproveShift
        ? (vi ? 'Phê duyệt đăng ký, phân công, chỉnh ca' : 'Approve registrations, assign staff, edit shifts')
        : (vi ? 'Không áp dụng' : 'Not permitted'),
    },
    {
      group: vi ? 'Import / xuất lịch' : 'Import / export schedule',
      allowed: canImport,
      scopeText: canImport
        ? (vi ? 'Theo phạm vi quản lý' : 'Within managed scope')
        : (vi ? 'Không áp dụng' : 'Not permitted'),
    },
    {
      group: vi ? 'PASS / Đổi ca' : 'PASS / Swaps',
      allowed: decisionAllowed(user, 'swaps.request', effectivePermissions) || canApproveSwap,
      scopeText: canApproveSwap
        ? (vi ? 'Gửi yêu cầu, duyệt / xuất' : 'Request, approve & export swaps')
        : (vi ? 'Gửi và nhận yêu cầu của bản thân' : 'Send & respond to own requests'),
    },
    {
      group: vi ? 'Bảng lương & phiếu lương' : 'Payroll & payslip',
      allowed: Boolean(canPayrollManage || canPayslipOwn),
      scopeText: canPayrollManage
        ? (vi ? 'Quản trị bảng lương & chốt kỳ' : 'Manage payroll periods & lines')
        : canPayslipOwn
          ? (vi ? 'Xem phiếu lương cá nhân đã khóa kỳ' : 'View own locked payslips')
          : (vi ? 'Không áp dụng / đang tắt feature' : 'Unavailable'),
    },
    {
      group: vi ? 'Quản trị nhân sự & quyền' : 'Staff & RBAC administration',
      allowed: canManageStaff,
      scopeText: canManageStaff
        ? (vi ? 'Quản lý tài khoản, phân quyền' : 'Manage accounts & permissions')
        : (vi ? 'Không áp dụng' : 'Not permitted'),
    },
    {
      group: vi ? 'Kiểm toán' : 'Audit logs',
      allowed: canAudit,
      scopeText: sysPerm === 'admin' && canAudit
        ? (vi ? 'Toàn hệ thống' : 'System-wide')
        : canAudit
          ? (vi ? 'Nhóm được giao' : 'Assigned team scope')
          : (vi ? 'Không áp dụng' : 'Not permitted'),
    },
  ]
}

export function resolveAccountScopeLabel(user: User, language: 'vi' | 'en'): string {
  const sysPerm = resolveSystemPermission(user)
  if (sysPerm === 'admin') return language === 'vi' ? 'Toàn hệ thống' : 'Organization-wide'
  if (sysPerm === 'leader') return language === 'vi' ? 'Thương hiệu & nhóm được gán' : 'Assigned brands & teams'
  return language === 'vi' ? 'Cá nhân (dữ liệu của bạn)' : 'Personal (own shifts & records)'
}

export function resolvePrimaryWorkforceRole(user: User): 'host' | 'support' | 'technical' {
  const first = user.operational_roles?.[0]
  if (first === 'support' || first === 'technical') return first
  return 'host'
}

export function resolveProfileUserInitials(fullName: string): string {
  return fullName
    .split(' ')
    .filter(Boolean)
    .map(part => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'AD'
}

export function buildMyRequestsSummary(
  shifts: Shift[],
  registrations: ShiftRegistration[],
  swaps: SwapRequest[],
  userId: string,
  language: 'vi' | 'en',
) {
  const vi = language === 'vi'
  const shiftMap = new Map(shifts.map(s => [s.id, s]))
  const rows: Array<{
    id: string
    shiftId: string
    shiftTitle: string
    shiftDate: string
    kindLabel: string
    statusLabel: string
    statusTone: 'done' | 'short' | 'live' | ''
    href: string
  }> = []

  for (const reg of registrations) {
    if (reg.user_id !== userId) continue
    const s = shiftMap.get(reg.shift_id)
    const statusLabel = reg.status === 'approved'
      ? (vi ? 'Đã duyệt' : 'Approved')
      : reg.status === 'manually_assigned'
        ? (vi ? 'Được phân công' : 'Assigned')
        : reg.status === 'pending'
          ? (vi ? 'Chờ duyệt' : 'Pending')
          : reg.status === 'rejected'
            ? (vi ? 'Từ chối' : 'Rejected')
            : reg.status
    const tone: 'done' | 'short' | 'live' | '' =
      reg.status === 'approved' || reg.status === 'manually_assigned'
        ? 'done'
        : reg.status === 'pending'
          ? 'short'
          : reg.status === 'rejected'
            ? 'live'
            : ''
    rows.push({
      id: `reg:${reg.id}`,
      shiftId: reg.shift_id,
      shiftTitle: s?.title || reg.shift_id,
      shiftDate: s?.date || reg.created_at.slice(0, 10),
      kindLabel: vi ? `Đăng ký (${reg.operational_role})` : `Registration (${reg.operational_role})`,
      statusLabel,
      statusTone: tone,
      href: '/calendar?tab=mine',
    })
  }

  for (const swap of swaps) {
    const s = shiftMap.get(swap.shift_id)
    const statusTone: 'done' | 'short' | 'live' | '' =
      swap.status === 'completed' || swap.status === 'accepted' || swap.status === 'approved'
        ? 'done'
        : swap.status === 'pending'
          ? 'short'
          : swap.status === 'rejected' || swap.status === 'cancelled'
            ? 'live'
            : ''
    rows.push({
      id: `swap:${swap.id}`,
      shiftId: swap.shift_id,
      shiftTitle: s?.title || swap.shift_id,
      shiftDate: s?.date || swap.created_at.slice(0, 10),
      kindLabel: swap.mode === 'replacement' ? 'PASS' : swap.mode === 'move' ? (vi ? 'Chuyển ca' : 'Move') : (vi ? 'Đổi ca' : 'Swap'),
      statusLabel: swap.status,
      statusTone,
      href: '/swaps',
    })
  }

  return rows.sort((a, b) => b.shiftDate.localeCompare(a.shiftDate))
}

export function isSupabaseMode(): boolean {
  return getAuthMode() === 'supabase'
}
