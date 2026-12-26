import type {
  V40BulkTransactionMode,
  V40Capabilities,
  V40Density,
  V40Language,
  V40OperationalRole,
  V40PageRequest,
  V40Role,
} from './common'

export type V40ScreenId =
  | 'home'
  | 'profile'
  | 'notifications'
  | 'calendar'
  | 'shifts'
  | 'open'
  | 'mine'
  | 'registration'
  | 'staffing'
  | 'resources'
  | 'swaps'
  | 'live'
  | 'attendance'
  | 'reports'
  | 'analytics'
  | 'storage'
  | 'brand-catalog'
  | 'workforce'
  | 'data-quality'
  | 'staff'
  | 'payroll'
  | 'my-payslip'
  | 'admin'
  | 'brands'
  | 'platforms'
  | 'campaigns'
  | 'audit'
  | 'rules'
  | 'maintenance'
  | 'settings'

export type V40ShiftStatus =
  | 'planned'
  | 'preparing'
  | 'live'
  | 'paused'
  | 'done'
  | 'cancelled'

export type V40CalendarTab =
  | 'calendar'
  | 'open'
  | 'mine'
  | 'attendance'
  | 'notes'
  | 'import'
  | 'history'

export type V40CalendarView =
  | 'month'
  | 'week'
  | 'day'
  | 'list'
  | 'table'
  | 'cards'

export type V40WeekDensity = 'compact' | 'full'

export type V40RegistrationStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'cancelled'

export type V40AttendanceStatus =
  | 'none'
  | 'ready'
  | 'in'
  | 'out'
  | 'exception'

export type V40SwapStatus =
  | 'pending_target'
  | 'accepted_target'
  | 'rejected_target'
  | 'pending_approval'
  | 'approved'
  | 'rejected_manager'
  | 'withdrawn'
  | 'expired'

export type V40AccountStatus = 'active' | 'inactive' | 'pending' | 'suspended'

export interface V40SessionAccount {
  id: string
  role: V40Role
  fullName: string
  displayName: string
  email: string
  phone: string
  avatarInitials: string
  avatarUrl: string | null
  title: string
  department: string
  operationalRoles: V40OperationalRole[]
  scopedBrands: string[]
  timezone: 'Asia/Ho_Chi_Minh'
  joinDate: string
  status: V40AccountStatus
  capabilities: V40Capabilities
}

export interface V40Brand {
  id: string
  code: string
  name: string
  shortCode: string
  colorHex: string
  bgHex: string
  status: 'active' | 'draft' | 'inactive' | 'archived'
  ownerName: string | null
  logoUrl: string | null
  linkedShiftsCount: number
  linkedCampaignsCount: number
  linkedSkusCount: number
}

export interface V40Platform {
  id: string
  code: string
  name: string
  badgeChar: string
  isShopee: boolean
  status: 'active' | 'inactive'
  linkedShiftsCount: number
}

export interface V40Campaign {
  id: string
  code: string
  name: string
  brandId: string
  brandName: string
  platformId: string
  platformName: string
  startDate: string
  endDate: string
  status: 'active' | 'planned' | 'completed' | 'paused'
  budgetVnd: number | null
  targetGmvVnd: number | null
}

export interface V40StaffMember {
  id: string
  fullName: string
  email: string
  phone: string | null
  role: V40Role
  operationalRoles: V40OperationalRole[]
  scopedBrands: string[]
  status: V40AccountStatus
  joinDate: string
  lastActiveAt: string | null
  avatarUrl: string | null
}

export interface V40StaffAssignment {
  staffId: string
  staffName: string
  role: V40OperationalRole
  segmentId: string | null
}

export interface V40ShiftSegment {
  id: string
  startMinute: number
  endMinute: number
  required: {
    host: number
    assist: number
    tech: number
  }
  assigned: {
    host: string[]
    assist: string[]
    tech: string[]
  }
  assignedStaffIds?: {
    host: string[]
    assist: string[]
    tech: string[]
  }
}

export interface V40Shift {
  id: string
  code: string
  date: string
  startMinute: number
  endMinute: number
  brandName: string
  platformName: string
  campaignId: string | null
  campaignName: string | null
  studio: string | null
  title: string
  source: 'Tạo thủ công' | 'Import Excel' | 'Google Sheets'
  executionSource: 'internal' | 'external_agency' | 'ai_external' | 'ai_ada'
  agencyName: string | null
  streamAccountName: string | null
  externalCode: string | null
  status: V40ShiftStatus
  statusOverride: V40ShiftStatus | null
  registrationOpen: boolean
  isMine: boolean
  hasOwnAssignment: boolean
  missingRole: V40OperationalRole | null
  notes: string
  batchId: string | null
  version: number
  archived: boolean
  req: {
    host: number
    assist: number
    tech: number
  }
  assigned: {
    host: string[]
    assist: string[]
    tech: string[]
  }
  assignedStaffIds?: {
    host: string[]
    assist: string[]
    tech: string[]
  }
  assignments?: V40StaffAssignment[]
  plannedNames: {
    host: string[]
    assist: string[]
    tech: string[]
  }
  segments: V40ShiftSegment[]
  supplementalFields: Record<string, string>
}

export interface V40ShiftQueryFilters {
  tab?: V40CalendarTab
  scope?: string
  fromDate?: string
  toDate?: string
  timeFrom?: string
  timeTo?: string
  brandNames?: string[]
  platformNames?: string[]
  statuses?: V40ShiftStatus[]
  studios?: string[]
  campaignIds?: string[]
  operationalRoles?: V40OperationalRole[]
  hostNames?: string[]
  assistNames?: string[]
  techNames?: string[]
  coverage?: '' | 'missing' | 'full'
  registration?: '' | 'open' | 'closed'
  source?: string
  agency?: string
  missingRole?: V40OperationalRole | ''
  batchId?: string
  search?: string
}

export interface V40CreateShiftInput {
  date: string
  startTime: string
  endTime: string
  brandName: string
  platformName: string
  campaignId?: string | null
  studio?: string | null
  title: string
  registrationOpen: boolean
  executionSource: V40Shift['executionSource']
  agencyName?: string | null
  streamAccountName?: string | null
  assistCoverage?: 'segment' | 'whole'
  reqHost: number
  reqAssist: number
  reqTech: number
  notes?: string
  externalCode?: string | null
}

export interface V40UpdateShiftInput {
  shiftId: string
  expectedVersion: number
  patch: Partial<V40CreateShiftInput> & {
    statusOverride?: V40ShiftStatus | null
    archived?: boolean
  }
}

export type V40RecurringEndType = 'date' | 'count' | 'never'

export interface V40CreateRecurringShiftsInput {
  template: V40CreateShiftInput
  pattern: 'daily' | 'weekly' | 'monthly'
  endType?: V40RecurringEndType
  repeatUntilDate?: string
  count?: number
  interval?: number
  weekdays?: number[]
  maxOccurrences?: number
  transactionMode?: V40BulkTransactionMode
  idempotencyKey?: string
}

export interface V40RecurringPreviewItem {
  index: number
  date: string
  startMinute: number
  endMinute: number
  brandName: string
  platformName: string
  streamAccountName: string
  studio: string | null
  status: 'valid' | 'duplicate' | 'invalid'
  reason: string | null
}

export interface V40RecurringShiftPreviewResult {
  totalPlanned: number
  validCount: number
  duplicateCount: number
  invalidCount: number
  endType: V40RecurringEndType
  pattern: 'daily' | 'weekly' | 'monthly'
  interval: number
  limitApplied: number
  items: V40RecurringPreviewItem[]
}

export interface V40ShiftRegistration {
  id: string
  shiftId: string
  segmentId: string | null
  role: V40OperationalRole
  roleLabel: string
  applicantId: string
  applicantName: string
  status: V40RegistrationStatus
  source: 'self_register' | 'leader_assign' | 'import'
  createdAtIso: string
  reviewedBy: string | null
  reviewedAtIso: string | null
  reviewNote: string | null
  version: number
}

export interface V40StudioRoom {
  id: string
  name: string
  location: string
  capacity: number
  equipment: string[]
  status: 'active' | 'maintenance'
}

export interface V40StudioBooking {
  id: string
  roomId: string
  roomName: string
  shiftId: string | null
  brandName: string
  date: string
  startMinute: number
  endMinute: number
  status: 'confirmed' | 'pending' | 'cancelled'
  notes: string
  version: number
}

export interface V40SwapRequest {
  id: string
  kind: 'pass' | 'swap'
  sourceShiftId: string
  targetShiftId: string | null
  sourceSegmentId: string | null
  targetSegmentId: string | null
  role: V40OperationalRole
  requesterId: string
  requesterName: string
  targetStaffId: string | null
  targetStaffName: string | null
  status: V40SwapStatus
  reason: string
  handoverNote: string
  createdAtIso: string
  expiresAtIso: string
  conflictWarning: string | null
  version: number
}

export interface V40AttendanceRecord {
  id: string
  shiftId: string
  staffId: string
  staffName: string
  role: V40OperationalRole
  status: V40AttendanceStatus
  checkInMinute: number | null
  checkOutMinute: number | null
  photoState: 'none' | 'pending' | 'verified' | 'correction_requested'
  photoUrl: string | null
  notes: string
  isOutsideWindow: boolean
  version: number
}

export interface V40LiveSessionEvent {
  id: string
  shiftId: string
  minute: number
  kind: 'status_change' | 'incident' | 'note' | 'rotator_check'
  actorName: string
  summary: string
}

export interface V40EndOfShiftReport {
  id: string
  shiftId: string
  brandName: string
  platformName: string
  date: string
  status: 'missing' | 'draft' | 'submitted' | 'approved' | 'rejected'
  gmvVnd: number | null
  ordersCount: number | null
  viewsCount: number | null
  requiredFieldsCompleted: number
  requiredFieldsTotal: number
  ocrPendingCount: number
  hasDashboardProof: boolean
  excelExportState: 'none' | 'ready' | 'error'
  revision: number
  version: number
  assigneeName: string | null
  issues: Array<{ id: string; target: string; description: string }>
}

export interface V40NotificationItem {
  id: string
  group: 'operations' | 'staffing' | 'reports' | 'system'
  title: string
  body: string
  createdAtIso: string
  read: boolean
  targetScreen: V40ScreenId
  targetEntityId: string | null
}

export interface V40TaskItem {
  id: string
  title: string
  shiftId: string | null
  priority: 'high' | 'medium' | 'low'
  dueLabel: string
  done: boolean
  assigneeRole: V40Role
  conclusionNote: string | null
}

export interface V40ProductSku {
  id: string
  sku: string
  name: string
  brandName: string
  priceVnd: number
  stockCount: number
  status: 'active' | 'draft' | 'out_of_stock'
  publishProfileVersion: number
  variantsCount: number
}

export interface V40WorkforceIncident {
  id: string
  staffName: string
  shiftId: string
  kind: 'late' | 'absent' | 'early_leave' | 'photo_mismatch'
  state: 'pending' | 'approved' | 'waived'
  photoReviewState: 'pending' | 'missing' | 'correction' | 'yes'
  minutesDelta: number
  notes: string
}

export interface V40DataQualityCheck {
  id: string
  category: 'shifts' | 'staffing' | 'reports' | 'payroll'
  title: string
  severity: 'critical' | 'warning' | 'info'
  affectedCount: number
  status: 'good' | 'missing' | 'pending'
  targetScreen: V40ScreenId
}

export interface V40PayrollLine {
  id: string
  periodId: string
  staffId: string
  staffName: string
  role: V40OperationalRole
  workedHours: number
  approvedSegmentsCount: number
  basePayVnd: number
  bonusVnd: number
  deductionVnd: number
  netPayVnd: number
  status: 'draft' | 'verified' | 'locked'
}

export interface V40PayrollPeriod {
  id: string
  label: string
  startDate: string
  endDate: string
  status: 'open' | 'locked'
  revision: number
  version: number
  totalNetPayVnd: number
}

export interface V40AuditLogEntry {
  id: string
  timestampIso: string
  actorName: string
  actorRole: V40Role
  module: string
  action: string
  targetId: string
  beforeSummary: string | null
  afterSummary: string | null
}

export interface V40OperationalRule {
  id: string
  code: string
  title: string
  category: 'staffing' | 'attendance' | 'studio' | 'payroll' | 'security'
  enabled: boolean
  version: number
  thresholdValue: string
  description: string
}

export interface V40MaintenanceItem {
  id: string
  title: string
  windowStartIso: string
  windowEndIso: string
  severity: 'notice' | 'write_lock'
  active: boolean
  summary: string
}

export interface V40ImportBatch {
  id: string
  source: 'excel' | 'google_sheets'
  sourceName: string
  createdAtIso: string
  status: 'confirmed' | 'failed' | 'partial'
  totalRows: number
  validRows: number
  invalidRows: number
  warningRows: number
  importedRows: number
}

export interface V40DashboardSummary {
  totalShiftsToday: number
  liveNowCount: number
  shortageShiftsCount: number
  pendingRegistrationsCount: number
  pendingReportsCount: number
  unreadNotificationsCount: number
  demoDay: string
  asOfMinutes: number
}

export interface V40AppSettings {
  language: V40Language
  density: V40Density
  darkMode: boolean
  notificationsEnabled: boolean
  compactWeekAxis: boolean
  defaultCalendarView: V40CalendarView
  autoSnapshotMinutes: number
}

export interface V40ScheduleListRequest extends V40PageRequest {
  filters: V40ShiftQueryFilters
}
