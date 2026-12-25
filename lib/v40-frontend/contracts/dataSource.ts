import type {
  V40AsyncResult,
  V40BulkMutationResult,
  V40BulkTransactionMode,
  V40Capabilities,
  V40ContractMeta,
  V40Density,
  V40Language,
  V40MutationReceipt,
  V40OperationalRole,
  V40PageResult,
  V40Role,
} from './common'
import type {
  V40AppSettings,
  V40AttendanceRecord,
  V40AttendanceStatus,
  V40AuditLogEntry,
  V40Brand,
  V40Campaign,
  V40CreateRecurringShiftsInput,
  V40CreateShiftInput,
  V40DashboardSummary,
  V40DataQualityCheck,
  V40EndOfShiftReport,
  V40ImportBatch,
  V40LiveSessionEvent,
  V40MaintenanceItem,
  V40NotificationItem,
  V40OperationalRule,
  V40PayrollLine,
  V40PayrollPeriod,
  V40Platform,
  V40ProductSku,
  V40RecurringShiftPreviewResult,
  V40ScheduleListRequest,
  V40ScreenId,
  V40SessionAccount,
  V40Shift,
  V40ShiftQueryFilters,
  V40ShiftRegistration,
  V40ShiftStatus,
  V40StaffMember,
  V40StudioBooking,
  V40StudioRoom,
  V40SwapRequest,
  V40TaskItem,
  V40UpdateShiftInput,
  V40WorkforceIncident,
} from './domain'
import type { V40StorageDataSource } from './storage'

export const V40_FRONTEND_CONTRACT_VERSION = '1.1.0-provisional'

export interface V40DemoClockState {
  demoDay: string
  asOfMinutes: number
  timezone: 'Asia/Ho_Chi_Minh'
}

export interface V40DemoControls {
  readonly isDemoAdapter: true
  switchRole(role: V40Role): Promise<V40AsyncResult<V40SessionAccount>>
  resetDemo(): Promise<V40AsyncResult<V40MutationReceipt>>
  getDemoClock(): V40DemoClockState
  setDemoClock(input: {
    demoDay?: string
    asOfMinutes?: number
  }): Promise<V40AsyncResult<V40DemoClockState>>
  seedDemoFixture(
    preset: 'default' | 'empty' | 'high_volume' | 'maintenance_locked',
  ): Promise<V40AsyncResult<V40MutationReceipt>>
}

export interface V40DataSource {
  readonly mode: 'demo' | 'api' | 'test'
  readonly meta: V40ContractMeta[]
  readonly storage: V40StorageDataSource
  readonly demoControls?: V40DemoControls

  subscribe(listener: () => void): () => void

  // Session & Capabilities
  getSession(): Promise<V40AsyncResult<V40SessionAccount>>
  resolveScreenCapabilities(screen: V40ScreenId): V40Capabilities
  updateSettings(patch: Partial<V40AppSettings>): Promise<V40AsyncResult<V40AppSettings>>
  getSettings(): Promise<V40AsyncResult<V40AppSettings>>
  setUiPreferences(prefs: {
    language?: V40Language
    density?: V40Density
  }): Promise<V40AsyncResult<V40AppSettings>>

  // 01 Dashboard & Shared Tasks
  getDashboardSummary(): Promise<V40AsyncResult<V40DashboardSummary>>
  listTasks(): Promise<V40AsyncResult<V40TaskItem[]>>
  toggleTaskDone(taskId: string, conclusionNote?: string): Promise<V40AsyncResult<V40TaskItem>>

  // 02 Profile
  updateOwnProfile(patch: {
    displayName?: string
    phone?: string
    title?: string
    avatarUrl?: string | null
  }): Promise<V40AsyncResult<V40SessionAccount>>

  // 03 Notifications
  listNotifications(): Promise<V40AsyncResult<V40NotificationItem[]>>
  markNotificationRead(id: string, read: boolean): Promise<V40AsyncResult<V40MutationReceipt>>
  markAllNotificationsRead(): Promise<V40AsyncResult<V40MutationReceipt>>

  // 04–08 Calendar, Shifts, Open Shifts, My Schedule, Registrations
  listShifts(request: V40ScheduleListRequest): Promise<V40AsyncResult<V40PageResult<V40Shift>>>
  listAllScopedShifts(filters?: V40ShiftQueryFilters): Promise<V40AsyncResult<V40Shift[]>>
  getShiftById(shiftId: string): Promise<V40AsyncResult<V40Shift>>
  createShift(input: V40CreateShiftInput): Promise<V40AsyncResult<V40Shift>>
  previewRecurringShifts(
    input: V40CreateRecurringShiftsInput,
  ): Promise<V40AsyncResult<V40RecurringShiftPreviewResult>>
  createRecurringShifts(
    input: V40CreateRecurringShiftsInput,
  ): Promise<V40AsyncResult<V40BulkMutationResult>>
  updateShift(input: V40UpdateShiftInput): Promise<V40AsyncResult<V40Shift>>
  bulkDeleteShifts(input: {
    items: Array<{ shiftId: string; expectedVersion: number }>
    reason: string
    transactionMode?: V40BulkTransactionMode
  }): Promise<V40AsyncResult<V40BulkMutationResult>>
  bulkRegistrationLock(input: {
    items: Array<{ shiftId: string; expectedVersion: number }>
    open: boolean
    transactionMode?: V40BulkTransactionMode
  }): Promise<V40AsyncResult<V40BulkMutationResult>>
  listRegistrations(shiftId?: string): Promise<V40AsyncResult<V40ShiftRegistration[]>>
  registerForShift(
    shiftId: string,
    role: V40OperationalRole,
    segmentId?: string,
  ): Promise<V40AsyncResult<V40ShiftRegistration>>
  reviewRegistration(input: {
    registrationId: string
    decision: 'approved' | 'rejected'
    expectedVersion: number
    note?: string
  }): Promise<V40AsyncResult<V40ShiftRegistration>>
  bulkReviewRegistrations(input: {
    items: Array<{ registrationId: string; expectedVersion: number }>
    decision: 'approved' | 'rejected'
    note?: string
    transactionMode?: V40BulkTransactionMode
  }): Promise<V40AsyncResult<V40BulkMutationResult>>
  listImportBatches(): Promise<V40AsyncResult<V40ImportBatch[]>>
  commitImportRows(input: {
    rows: V40CreateShiftInput[]
    source: 'excel' | 'google_sheets'
    sourceName: string
    transactionMode?: V40BulkTransactionMode
  }): Promise<V40AsyncResult<V40ImportBatch & { bulkResult: V40BulkMutationResult }>>

  // 09 Staffing
  assignStaffToShift(input: {
    shiftId: string
    segmentId?: string | null
    role: V40OperationalRole
    staffId: string
    staffName?: string
    expectedVersion: number
  }): Promise<V40AsyncResult<V40Shift>>
  unassignStaffFromShift(input: {
    shiftId: string
    segmentId?: string | null
    role: V40OperationalRole
    staffId: string
    expectedVersion: number
  }): Promise<V40AsyncResult<V40Shift>>
  bulkAssignStaff(input: {
    items: Array<{
      shiftId: string
      segmentId?: string | null
      role: V40OperationalRole
      staffId: string
      staffName?: string
      expectedVersion: number
    }>
    transactionMode?: V40BulkTransactionMode
  }): Promise<V40AsyncResult<V40BulkMutationResult>>

  // 10 Studio Coordinator
  listStudioRooms(): Promise<V40AsyncResult<V40StudioRoom[]>>
  listStudioBookings(filters?: { date?: string; roomId?: string }): Promise<V40AsyncResult<V40StudioBooking[]>>
  upsertStudioBooking(
    booking:
      | (Omit<V40StudioBooking, 'id' | 'version'> & { id?: undefined; expectedVersion?: undefined })
      | (Omit<V40StudioBooking, 'id' | 'version'> & { id: string; expectedVersion: number }),
  ): Promise<V40AsyncResult<V40StudioBooking>>
  cancelStudioBooking(input: {
    bookingId: string
    expectedVersion: number
  }): Promise<V40AsyncResult<V40MutationReceipt>>

  // 11 Swaps / PASS
  listSwapRequests(): Promise<V40AsyncResult<V40SwapRequest[]>>
  createSwapRequest(input: {
    kind: 'pass' | 'swap'
    sourceShiftId: string
    targetShiftId?: string | null
    sourceSegmentId?: string | null
    targetSegmentId?: string | null
    role: V40OperationalRole
    targetStaffId?: string | null
    targetStaffName?: string | null
    reason: string
    handoverNote: string
  }): Promise<V40AsyncResult<V40SwapRequest>>
  transitionSwapRequest(input: {
    swapId: string
    expectedVersion: number
    action: 'accept' | 'reject_target' | 'withdraw' | 'approve' | 'reject_manager'
    note?: string
  }): Promise<V40AsyncResult<V40SwapRequest>>

  // 12 Live Operations
  listLiveEvents(shiftId?: string): Promise<V40AsyncResult<V40LiveSessionEvent[]>>
  transitionLiveStatus(input: {
    shiftId: string
    expectedVersion: number
    nextStatus: V40ShiftStatus
    note?: string
  }): Promise<V40AsyncResult<V40Shift>>
  appendLiveNote(
    shiftId: string,
    summary: string,
    kind?: V40LiveSessionEvent['kind'],
  ): Promise<V40AsyncResult<V40LiveSessionEvent>>

  // 13 Attendance
  listAttendance(shiftId?: string): Promise<V40AsyncResult<V40AttendanceRecord[]>>
  recordAttendanceAction(input: {
    shiftId: string
    staffId?: string
    expectedVersion?: number
    action: 'check_in' | 'check_out' | 'upload_photo' | 'verify_photo' | 'request_correction'
    minute?: number
    notes?: string
    photoUrl?: string | null
  }): Promise<V40AsyncResult<V40AttendanceRecord>>
  updateAttendanceStatus(input: {
    shiftId: string
    expectedVersion: number
    status: V40AttendanceStatus
  }): Promise<V40AsyncResult<V40AttendanceRecord>>

  // 14 Reports & 15 Analytics
  listReports(): Promise<V40AsyncResult<V40EndOfShiftReport[]>>
  saveReportDraft(input: {
    shiftId: string
    expectedVersion?: number
    patch: Partial<
      Pick<V40EndOfShiftReport, 'gmvVnd' | 'ordersCount' | 'viewsCount' | 'status' | 'assigneeName'>
    >
  }): Promise<V40AsyncResult<V40EndOfShiftReport>>

  // 17 Brand Catalog & 18 Workforce & 19 Data Quality
  listProductSkus(): Promise<V40AsyncResult<V40ProductSku[]>>
  upsertProductSku(
    sku: Omit<V40ProductSku, 'id' | 'publishProfileVersion'> & { id?: string },
  ): Promise<V40AsyncResult<V40ProductSku>>
  listWorkforceIncidents(): Promise<V40AsyncResult<V40WorkforceIncident[]>>
  reviewWorkforceIncident(
    id: string,
    decision: {
      state?: V40WorkforceIncident['state']
      photoReviewState?: V40WorkforceIncident['photoReviewState']
    },
  ): Promise<V40AsyncResult<V40WorkforceIncident>>
  listDataQualityChecks(): Promise<V40AsyncResult<V40DataQualityCheck[]>>
  resolveDataQualityCheck(id: string): Promise<V40AsyncResult<V40DataQualityCheck>>

  // 20–22 Staff & Payroll & My Payslip
  listStaff(): Promise<V40AsyncResult<V40StaffMember[]>>
  updateStaffRole(
    staffId: string,
    patch: Partial<Pick<V40StaffMember, 'role' | 'operationalRoles' | 'status' | 'scopedBrands'>>,
  ): Promise<V40AsyncResult<V40StaffMember>>
  listPayrollPeriods(): Promise<V40AsyncResult<V40PayrollPeriod[]>>
  listPayrollLines(periodId?: string): Promise<V40AsyncResult<V40PayrollLine[]>>
  togglePayrollPeriodLock(input: {
    periodId: string
    expectedVersion: number
    lock: boolean
  }): Promise<V40AsyncResult<V40PayrollPeriod>>

  // 23–30 Admin, Master Data, Audit, Rules, Maintenance
  listBrands(): Promise<V40AsyncResult<V40Brand[]>>
  upsertBrand(
    brand: Omit<
      V40Brand,
      'id' | 'linkedShiftsCount' | 'linkedCampaignsCount' | 'linkedSkusCount'
    > & { id?: string },
  ): Promise<V40AsyncResult<V40Brand>>
  listPlatforms(): Promise<V40AsyncResult<V40Platform[]>>
  upsertPlatform(
    platform: Omit<V40Platform, 'id' | 'linkedShiftsCount'> & { id?: string },
  ): Promise<V40AsyncResult<V40Platform>>
  listCampaigns(): Promise<V40AsyncResult<V40Campaign[]>>
  upsertCampaign(
    campaign: Omit<V40Campaign, 'id'> & { id?: string },
  ): Promise<V40AsyncResult<V40Campaign>>
  listAuditLogs(): Promise<V40AsyncResult<V40AuditLogEntry[]>>
  listRules(): Promise<V40AsyncResult<V40OperationalRule[]>>
  toggleRule(
    ruleId: string,
    enabled: boolean,
    thresholdValue?: string,
  ): Promise<V40AsyncResult<V40OperationalRule>>
  listMaintenanceItems(): Promise<V40AsyncResult<V40MaintenanceItem[]>>
  toggleMaintenanceLock(
    itemId: string,
    active: boolean,
  ): Promise<V40AsyncResult<V40MaintenanceItem>>
}

export interface V40DemoDataSource extends V40DataSource {
  readonly mode: 'demo'
  readonly demoControls: V40DemoControls
}

export function isV40DemoDataSource(ds: V40DataSource): ds is V40DemoDataSource {
  return Boolean(ds.demoControls && ds.demoControls.isDemoAdapter)
}
