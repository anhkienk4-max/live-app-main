import type {
  V40AsyncResult,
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
  V40ScheduleListRequest,
  V40ScreenId,
  V40SessionAccount,
  V40Shift,
  V40ShiftQueryFilters,
  V40ShiftRegistration,
  V40ShiftStatus,
  V40StaffMember,
  V40StorageFile,
  V40StudioBooking,
  V40StudioRoom,
  V40SwapRequest,
  V40TaskItem,
  V40UpdateShiftInput,
  V40WorkforceIncident,
} from './domain'

export const V40_FRONTEND_CONTRACT_VERSION = '1.0.0-provisional'

export interface V40DataSource {
  readonly mode: 'demo' | 'api' | 'test'
  readonly meta: V40ContractMeta[]

  subscribe(listener: () => void): () => void

  // Session & Capabilities
  getSession(): Promise<V40AsyncResult<V40SessionAccount>>
  switchRole(role: V40Role): Promise<V40AsyncResult<V40SessionAccount>>
  resolveScreenCapabilities(screen: V40ScreenId): V40Capabilities
  updateSettings(patch: Partial<V40AppSettings>): Promise<V40AsyncResult<V40AppSettings>>
  getSettings(): Promise<V40AsyncResult<V40AppSettings>>
  setUiPreferences(prefs: { language?: V40Language; density?: V40Density }): Promise<V40AsyncResult<V40AppSettings>>
  resetDemo(): Promise<V40AsyncResult<V40MutationReceipt>>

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
  updateShift(input: V40UpdateShiftInput): Promise<V40AsyncResult<V40Shift>>
  deleteShifts(shiftIds: string[], reason: string): Promise<V40AsyncResult<V40MutationReceipt>>
  toggleRegistrationLock(shiftIds: string[], open: boolean): Promise<V40AsyncResult<V40MutationReceipt>>
  listRegistrations(shiftId?: string): Promise<V40AsyncResult<V40ShiftRegistration[]>>
  registerForShift(shiftId: string, role: V40OperationalRole, segmentId?: string): Promise<V40AsyncResult<V40ShiftRegistration>>
  reviewRegistration(
    registrationId: string,
    decision: 'approved' | 'rejected',
    note?: string,
  ): Promise<V40AsyncResult<V40ShiftRegistration>>
  listImportBatches(): Promise<V40AsyncResult<V40ImportBatch[]>>
  commitImportRows(rows: V40CreateShiftInput[], source: 'excel' | 'google_sheets', sourceName: string): Promise<V40AsyncResult<V40ImportBatch>>

  // 09 Staffing
  assignStaffToShift(input: {
    shiftId: string
    segmentId?: string | null
    role: V40OperationalRole
    staffName: string
  }): Promise<V40AsyncResult<V40Shift>>
  unassignStaffFromShift(input: {
    shiftId: string
    segmentId?: string | null
    role: V40OperationalRole
    staffName: string
  }): Promise<V40AsyncResult<V40Shift>>

  // 10 Studio Coordinator
  listStudioRooms(): Promise<V40AsyncResult<V40StudioRoom[]>>
  listStudioBookings(filters?: { date?: string; roomId?: string }): Promise<V40AsyncResult<V40StudioBooking[]>>
  upsertStudioBooking(booking: Omit<V40StudioBooking, 'id' | 'version'> & { id?: string; expectedVersion?: number }): Promise<V40AsyncResult<V40StudioBooking>>
  cancelStudioBooking(bookingId: string): Promise<V40AsyncResult<V40MutationReceipt>>

  // 11 Swaps / PASS
  listSwapRequests(): Promise<V40AsyncResult<V40SwapRequest[]>>
  createSwapRequest(input: {
    kind: 'pass' | 'swap'
    sourceShiftId: string
    targetShiftId?: string | null
    role: V40OperationalRole
    targetStaffName?: string | null
    reason: string
    handoverNote: string
  }): Promise<V40AsyncResult<V40SwapRequest>>
  transitionSwapRequest(
    swapId: string,
    action: 'accept' | 'reject_target' | 'withdraw' | 'approve' | 'reject_manager',
    note?: string,
  ): Promise<V40AsyncResult<V40SwapRequest>>

  // 12 Live Operations
  listLiveEvents(shiftId?: string): Promise<V40AsyncResult<V40LiveSessionEvent[]>>
  transitionLiveStatus(shiftId: string, nextStatus: V40ShiftStatus, note?: string): Promise<V40AsyncResult<V40Shift>>
  appendLiveNote(shiftId: string, summary: string, kind?: V40LiveSessionEvent['kind']): Promise<V40AsyncResult<V40LiveSessionEvent>>

  // 13 Attendance
  listAttendance(shiftId?: string): Promise<V40AsyncResult<V40AttendanceRecord[]>>
  recordAttendanceAction(input: {
    shiftId: string
    action: 'check_in' | 'check_out' | 'upload_photo' | 'verify_photo' | 'request_correction'
    minute?: number
    notes?: string
    photoUrl?: string | null
  }): Promise<V40AsyncResult<V40AttendanceRecord>>
  updateAttendanceStatus(shiftId: string, status: V40AttendanceStatus): Promise<V40AsyncResult<V40AttendanceRecord>>

  // 14 Reports & 15 Analytics
  listReports(): Promise<V40AsyncResult<V40EndOfShiftReport[]>>
  saveReportDraft(
    shiftId: string,
    patch: Partial<Pick<V40EndOfShiftReport, 'gmvVnd' | 'ordersCount' | 'viewsCount' | 'status' | 'assigneeName'>>,
  ): Promise<V40AsyncResult<V40EndOfShiftReport>>

  // 16 Storage
  listStorageFiles(folderPath?: string): Promise<V40AsyncResult<V40StorageFile[]>>
  uploadDemoFile(input: { folderPath: string; name: string; mimeType: string; sizeBytes: number; linkedShiftId?: string | null }): Promise<V40AsyncResult<V40StorageFile>>
  deleteStorageFile(fileId: string): Promise<V40AsyncResult<V40MutationReceipt>>

  // 17 Brand Catalog & 18 Workforce & 19 Data Quality
  listProductSkus(): Promise<V40AsyncResult<V40ProductSku[]>>
  upsertProductSku(sku: Omit<V40ProductSku, 'id' | 'publishProfileVersion'> & { id?: string }): Promise<V40AsyncResult<V40ProductSku>>
  listWorkforceIncidents(): Promise<V40AsyncResult<V40WorkforceIncident[]>>
  reviewWorkforceIncident(id: string, decision: { state?: V40WorkforceIncident['state']; photoReviewState?: V40WorkforceIncident['photoReviewState'] }): Promise<V40AsyncResult<V40WorkforceIncident>>
  listDataQualityChecks(): Promise<V40AsyncResult<V40DataQualityCheck[]>>
  resolveDataQualityCheck(id: string): Promise<V40AsyncResult<V40DataQualityCheck>>

  // 20–22 Staff & Payroll & My Payslip
  listStaff(): Promise<V40AsyncResult<V40StaffMember[]>>
  updateStaffRole(staffId: string, patch: Partial<Pick<V40StaffMember, 'role' | 'operationalRoles' | 'status' | 'scopedBrands'>>): Promise<V40AsyncResult<V40StaffMember>>
  listPayrollPeriods(): Promise<V40AsyncResult<V40PayrollPeriod[]>>
  listPayrollLines(periodId?: string): Promise<V40AsyncResult<V40PayrollLine[]>>
  togglePayrollPeriodLock(periodId: string, lock: boolean): Promise<V40AsyncResult<V40PayrollPeriod>>

  // 23–30 Admin, Master Data, Audit, Rules, Maintenance
  listBrands(): Promise<V40AsyncResult<V40Brand[]>>
  upsertBrand(brand: Omit<V40Brand, 'id' | 'linkedShiftsCount' | 'linkedCampaignsCount' | 'linkedSkusCount'> & { id?: string }): Promise<V40AsyncResult<V40Brand>>
  listPlatforms(): Promise<V40AsyncResult<V40Platform[]>>
  upsertPlatform(platform: Omit<V40Platform, 'id' | 'linkedShiftsCount'> & { id?: string }): Promise<V40AsyncResult<V40Platform>>
  listCampaigns(): Promise<V40AsyncResult<V40Campaign[]>>
  upsertCampaign(campaign: Omit<V40Campaign, 'id'> & { id?: string }): Promise<V40AsyncResult<V40Campaign>>
  listAuditLogs(): Promise<V40AsyncResult<V40AuditLogEntry[]>>
  listRules(): Promise<V40AsyncResult<V40OperationalRule[]>>
  toggleRule(ruleId: string, enabled: boolean, thresholdValue?: string): Promise<V40AsyncResult<V40OperationalRule>>
  listMaintenanceItems(): Promise<V40AsyncResult<V40MaintenanceItem[]>>
  toggleMaintenanceLock(itemId: string, active: boolean): Promise<V40AsyncResult<V40MaintenanceItem>>
}
