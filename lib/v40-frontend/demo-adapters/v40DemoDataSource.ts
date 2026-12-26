import {
  operationalRoleToHtmlRole,
  V40_FRONTEND_CONTRACT_VERSION,
  type V40AppSettings,
  type V40AsyncResult,
  type V40AttendanceRecord,
  type V40AuditLogEntry,
  type V40Brand,
  type V40BulkItemResult,
  type V40BulkMutationResult,
  type V40BulkTransactionMode,
  type V40Campaign,
  type V40Capabilities,
  type V40ContractMeta,
  type V40CreateRecurringShiftsInput,
  type V40CreateShiftInput,
  type V40DashboardSummary,
  type V40DataQualityCheck,
  type V40DemoControls,
  type V40DemoDataSource,
  type V40EndOfShiftReport,
  type V40Error,
  type V40ImportBatch,
  type V40LiveSessionEvent,
  type V40MaintenanceItem,
  type V40NotificationItem,
  type V40OperationalRule,
  type V40PageResult,
  type V40PayrollLine,
  type V40PayrollPeriod,
  type V40Platform,
  type V40ProductSku,
  type V40RecurringPreviewItem,
  type V40RecurringShiftPreviewResult,
  type V40Role,
  type V40ScheduleListRequest,
  type V40ScreenId,
  type V40SessionAccount,
  type V40Shift,
  type V40ShiftQueryFilters,
  type V40ShiftRegistration,
  type V40StaffMember,
  type V40StorageAccessCapabilities,
  type V40StorageDataSource,
  type V40StorageFile,
  type V40StorageHistoryEntry,
  type V40StorageResourceEntry,
  type V40StorageRoutingRule,
  type V40StorageUploadInput,
  type V40StorageValidationRules,
  type V40StudioBooking,
  type V40StudioRoom,
  type V40SwapRequest,
  type V40TaskItem,
  type V40UpdateShiftInput,
  type V40WorkforceIncident,
} from '../contracts'
import {
  addV40Days,
  buildCapabilitiesForRole,
  computeV40ShiftStatus,
  createSeedAccounts,
  createSeedAttendance,
  createSeedAuditLogs,
  createSeedBrands,
  createSeedCampaigns,
  createSeedDataQualityChecks,
  createSeedImportBatches,
  createSeedLiveEvents,
  createSeedMaintenance,
  createSeedNotifications,
  createSeedPayroll,
  createSeedPlatforms,
  createSeedRegistrations,
  createSeedReports,
  createSeedRules,
  createSeedSettings,
  createSeedShifts,
  createSeedSkus,
  createSeedStaff,
  createSeedStorageFiles,
  createSeedStorageHistory,
  createSeedStorageResourceRegistry,
  createSeedStorageRoutingRules,
  createSeedStudioBookings,
  createSeedStudioRooms,
  createSeedSwaps,
  createSeedTasks,
  createSeedWorkforceIncidents,
  V40_AS_OF_MINUTES,
  V40_DEMO_DAY,
  V40_LEADER_SCOPED_BRANDS,
} from '../fixtures/v40SeedFixtures'

const STORAGE_KEY = 'ada_v40_demo_v3'
const LEGACY_STORAGE_KEYS = ['ada_v40_demo_v2'] as const
const SNAPSHOT_VERSION = 3

interface V40DemoSnapshot {
  version: number
  revision: number
  demoDay: string
  asOfMinutes: number
  role: V40Role
  accounts: Record<V40Role, V40SessionAccount>
  settings: V40AppSettings
  shifts: V40Shift[]
  brands: V40Brand[]
  platforms: V40Platform[]
  campaigns: V40Campaign[]
  staff: V40StaffMember[]
  registrations: V40ShiftRegistration[]
  studioRooms: V40StudioRoom[]
  studioBookings: V40StudioBooking[]
  swaps: V40SwapRequest[]
  reports: V40EndOfShiftReport[]
  notificationsByRole: Record<V40Role, V40NotificationItem[]>
  tasks: V40TaskItem[]
  attendance: V40AttendanceRecord[]
  liveEvents: V40LiveSessionEvent[]
  storageFiles: V40StorageFile[]
  storageRoutingRules: V40StorageRoutingRule[]
  storageResources: V40StorageResourceEntry[]
  storageHistory: V40StorageHistoryEntry[]
  skus: V40ProductSku[]
  workforceIncidents: V40WorkforceIncident[]
  dataQualityChecks: V40DataQualityCheck[]
  payrollPeriods: V40PayrollPeriod[]
  payrollLines: V40PayrollLine[]
  auditLogs: V40AuditLogEntry[]
  rules: V40OperationalRule[]
  maintenance: V40MaintenanceItem[]
  importBatches: V40ImportBatch[]
}

const DEFAULT_STORAGE_VALIDATION: V40StorageValidationRules = {
  maxSizeBytes: 25 * 1024 * 1024,
  allowedMimeTypes: [
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
  allowedExtensions: ['.jpg', '.jpeg', '.png', '.webp', '.pdf', '.csv', '.xlsx'],
}

function createInitialSnapshot(preset: 'default' | 'empty' | 'high_volume' | 'maintenance_locked' = 'default'): V40DemoSnapshot {
  const shifts = preset === 'empty' ? [] : createSeedShifts()
  const skus = createSeedSkus(shifts)
  const payroll = createSeedPayroll()
  const maintenance = createSeedMaintenance()
  if (preset === 'maintenance_locked') {
    maintenance[0] = {
      ...maintenance[0],
      severity: 'write_lock',
      active: true,
    }
  }
  return {
    version: SNAPSHOT_VERSION,
    revision: 1,
    demoDay: V40_DEMO_DAY,
    asOfMinutes: V40_AS_OF_MINUTES,
    role: 'Admin',
    accounts: createSeedAccounts(),
    settings: createSeedSettings(),
    shifts,
    brands: createSeedBrands(shifts, skus),
    platforms: createSeedPlatforms(shifts),
    campaigns: createSeedCampaigns(),
    staff: createSeedStaff(),
    registrations: preset === 'empty' ? [] : createSeedRegistrations(shifts),
    studioRooms: createSeedStudioRooms(),
    studioBookings: preset === 'empty' ? [] : createSeedStudioBookings(shifts),
    swaps: preset === 'empty' ? [] : createSeedSwaps(shifts),
    reports: preset === 'empty' ? [] : createSeedReports(shifts),
    notificationsByRole: {
      Admin: createSeedNotifications('Admin'),
      Leader: createSeedNotifications('Leader'),
      Member: createSeedNotifications('Member'),
    },
    tasks: preset === 'empty' ? [] : createSeedTasks(),
    attendance: preset === 'empty' ? [] : createSeedAttendance(shifts),
    liveEvents: preset === 'empty' ? [] : createSeedLiveEvents(shifts),
    storageFiles: preset === 'empty' ? [] : createSeedStorageFiles(),
    storageRoutingRules: createSeedStorageRoutingRules(),
    storageResources: createSeedStorageResourceRegistry(),
    storageHistory: preset === 'empty' ? [] : createSeedStorageHistory(),
    skus,
    workforceIncidents: preset === 'empty' ? [] : createSeedWorkforceIncidents(),
    dataQualityChecks: createSeedDataQualityChecks(),
    payrollPeriods: payroll.periods,
    payrollLines: payroll.lines,
    auditLogs: createSeedAuditLogs(),
    rules: createSeedRules(),
    maintenance,
    importBatches: createSeedImportBatches(),
  }
}

function ok<T>(data: T, revision: number): V40AsyncResult<T> {
  return {
    ok: true,
    data,
    meta: {
      revision,
      updatedAtIso: new Date().toISOString(),
      source: 'demo',
    },
  }
}

function fail<T>(
  code: V40Error['code'],
  message: string,
  fieldErrors?: Record<string, string>,
  retryable = false,
): V40AsyncResult<T> {
  return {
    ok: false,
    error: { code, message, fieldErrors, retryable },
  }
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1
  return h * 60 + m
}

function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
}

function isShiftScopedForRole(shift: V40Shift, role: V40Role): boolean {
  if (shift.archived) return false
  if (role === 'Leader') {
    return (V40_LEADER_SCOPED_BRANDS as readonly string[]).includes(shift.brandName)
  }
  return true
}

function isShiftMissing(shift: V40Shift): boolean {
  return shift.segments.some(
    seg =>
      seg.assigned.host.length < seg.required.host ||
      seg.assigned.assist.length < seg.required.assist ||
      seg.assigned.tech.length < seg.required.tech,
  )
}

function filterShifts(shifts: V40Shift[], filters: V40ShiftQueryFilters, role: V40Role): V40Shift[] {
  const q = normalizeSearch((filters.search || '').trim())
  return shifts.filter(s => {
    if (!isShiftScopedForRole(s, role)) return false
    if (filters.tab === 'open' && !s.registrationOpen && !isShiftMissing(s)) return false
    if (filters.tab === 'mine' && !s.isMine && !s.hasOwnAssignment) return false
    if (filters.tab === 'attendance' && !s.isMine && !s.hasOwnAssignment) return false
    if (filters.fromDate && s.date < filters.fromDate) return false
    if (filters.toDate && s.date > filters.toDate) return false
    if (filters.brandNames?.length && !filters.brandNames.includes(s.brandName)) return false
    if (filters.platformNames?.length && !filters.platformNames.includes(s.platformName)) return false
    if (filters.statuses?.length && !filters.statuses.includes(s.status)) return false
    if (filters.studios?.length && !filters.studios.includes(s.studio || '__unassigned')) return false
    if (filters.campaignIds?.length && (!s.campaignId || !filters.campaignIds.includes(s.campaignId))) return false
    if (filters.coverage === 'missing' && !isShiftMissing(s)) return false
    if (filters.coverage === 'full' && isShiftMissing(s)) return false
    if (filters.registration === 'open' && !s.registrationOpen) return false
    if (filters.registration === 'closed' && s.registrationOpen) return false
    if (filters.batchId && s.batchId !== filters.batchId) return false
    if (q) {
      const haystack = normalizeSearch(
        [s.id, s.title, s.brandName, s.platformName, s.studio || '', s.notes, s.externalCode || ''].join(' '),
      )
      if (!haystack.includes(q)) return false
    }
    return true
  })
}

const CONTRACT_MODULE_NAMES = [
  'app-shell',
  'dashboard',
  'profile',
  'notifications',
  'calendar',
  'shifts',
  'open-shifts',
  'my-schedule',
  'shift-registration',
  'staffing',
  'resources',
  'swaps',
  'live',
  'attendance',
  'reports',
  'analytics',
  'storage',
  'brand-catalog',
  'workforce',
  'data-quality',
  'staff',
  'payroll',
  'my-payslip',
  'admin',
  'brands',
  'platforms',
  'campaigns',
  'audit',
  'rules',
  'maintenance',
  'settings',
]

function parseIsoDateUtc(isoDate: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return dt
}

function resolveRecurringEndType(input: V40CreateRecurringShiftsInput): 'date' | 'count' | 'never' {
  if (input.endType) return input.endType
  return input.repeatUntilDate ? 'date' : 'count'
}

function computeRecurringPlanDates(
  input: V40CreateRecurringShiftsInput,
): { dates: string[]; limitApplied: number; interval: number; endType: 'date' | 'count' | 'never' } | { error: string } {
  const from = input.template.date
  const startDt = parseIsoDateUtc(from)
  if (!startDt) return { error: 'Ngày bắt đầu không hợp lệ.' }

  const endType = resolveRecurringEndType(input)
  const rawInterval = input.interval ?? 1
  if (!Number.isInteger(rawInterval) || rawInterval < 1 || rawInterval > 365) {
    return { error: 'Khoảng lặp phải nằm trong khoảng 1 đến 365.' }
  }
  const interval = rawInterval

  if (input.maxOccurrences !== undefined && (!Number.isInteger(input.maxOccurrences) || input.maxOccurrences < 1 || input.maxOccurrences > 365)) {
    return { error: 'Tối đa 365 ca cho một lần tạo.' }
  }
  if (endType === 'count' && input.count !== undefined && (!Number.isInteger(input.count) || input.count < 1 || input.count > 365)) {
    return { error: 'Số ca (1–365) không hợp lệ. Tối đa 365 ca cho một lần tạo.' }
  }

  const limitApplied =
    endType === 'count'
      ? Math.min(365, input.count ?? input.maxOccurrences ?? 1)
      : Math.min(365, input.maxOccurrences ?? 365)

  let maxDate = addV40Days(from, 365 * 365)
  if (endType === 'date') {
    const until = input.repeatUntilDate || ''
    const untilDt = parseIsoDateUtc(until)
    if (!untilDt) return { error: 'Ngày kết thúc không hợp lệ.' }
    const lengthDays = Math.round((untilDt.getTime() - startDt.getTime()) / 86400000)
    if (lengthDays < 0 || lengthDays > 3660) {
      return { error: 'Kiểm tra ngày, giờ và thứ lặp. Tối đa 365 ca cho một lần tạo.' }
    }
    maxDate = until
  }

  if (input.pattern === 'weekly' && input.weekdays !== undefined && input.weekdays.length === 0) {
    return { error: 'Chọn ít nhất một thứ trong tuần khi lặp hàng tuần.' }
  }
  const weekdays =
    input.pattern === 'weekly'
      ? (input.weekdays && input.weekdays.length > 0 ? input.weekdays : [startDt.getUTCDay()])
      : []

  const dates: string[] = []
  let safetyCounter = 0
  const maxStepDays = endType === 'date' ? 3665 : 365 * 365
  for (let d = from; d <= maxDate && dates.length < limitApplied && safetyCounter <= maxStepDays; d = addV40Days(d, 1)) {
    safetyCounter += 1
    const dt = parseIsoDateUtc(d)
    if (!dt) break
    const diffDays = Math.round((dt.getTime() - startDt.getTime()) / 86400000)
    if (input.pattern === 'daily') {
      if (diffDays % interval !== 0) continue
    } else if (input.pattern === 'weekly') {
      if (!weekdays.includes(dt.getUTCDay()) || Math.floor(diffDays / 7) % interval !== 0) continue
    } else {
      const months = (dt.getUTCFullYear() - startDt.getUTCFullYear()) * 12 + dt.getUTCMonth() - startDt.getUTCMonth()
      if (months % interval !== 0 || dt.getUTCDate() !== startDt.getUTCDate()) continue
    }
    dates.push(d)
  }

  return { dates, limitApplied, interval, endType }
}

function canonicalStreamAccount(brandName: string, streamAccountName?: string | null): string {
  return streamAccountName?.trim() || `${brandName} Official`
}

function isSameShiftDraft(
  existing: Pick<V40Shift, 'archived' | 'date' | 'brandName' | 'platformName' | 'startMinute' | 'endMinute' | 'streamAccountName'>,
  draft: { date: string; brandName: string; platformName: string; startMinute: number; endMinute: number; streamAccountName: string },
): boolean {
  if (existing.archived) return false
  return (
    existing.date === draft.date &&
    existing.brandName === draft.brandName &&
    existing.platformName === draft.platformName &&
    existing.startMinute === draft.startMinute &&
    existing.endMinute === draft.endMinute &&
    (existing.streamAccountName?.trim() || `${existing.brandName} Official`) === draft.streamAccountName
  )
}

function summarizeBulkResult(
  batchId: string,
  transactionMode: V40BulkTransactionMode,
  results: V40BulkItemResult[],
  rolledBack: boolean,
  actionLabel: string,
): V40BulkMutationResult {
  const succeededCount = results.filter(r => r.status === 'succeeded').length
  const skippedCount = results.filter(r => r.status === 'skipped').length
  const failedCount = results.filter(r => r.status === 'failed').length
  const transactionOutcome: V40BulkMutationResult['transactionOutcome'] = rolledBack
    ? 'rolled_back'
    : succeededCount === 0 && skippedCount > 0 && failedCount === 0
      ? 'noop_all_skipped'
      : failedCount === 0 && skippedCount === 0
        ? 'committed'
        : succeededCount > 0
          ? 'partial_committed'
          : 'rolled_back'
  return {
    batchId,
    transactionMode,
    transactionOutcome,
    requestedCount: results.length,
    succeededCount: rolledBack ? 0 : succeededCount,
    skippedCount,
    failedCount: rolledBack ? results.length : failedCount,
    rolledBack,
    results,
    message: rolledBack
      ? `${actionLabel}: hoàn tác giao dịch (${failedCount + skippedCount} mục không hợp lệ/trùng).`
      : transactionOutcome === 'noop_all_skipped'
        ? `${actionLabel}: không có ca nào được tạo (${skippedCount} ca trùng/bỏ qua).`
        : skippedCount > 0
          ? `${actionLabel}: đã tạo ${succeededCount}/${results.length} ca · bỏ qua ${skippedCount} ca.`
          : `${actionLabel}: thành công ${succeededCount}/${results.length}.`,
  }
}

export function createV40DemoDataSource(options?: { enablePersistence?: boolean }): V40DemoDataSource {
  const persistEnabled = options?.enablePersistence !== false && typeof window !== 'undefined'
  let snapshot: V40DemoSnapshot = createInitialSnapshot()
  const listeners = new Set<() => void>()
  const inFlightKeys = new Set<string>()
  const completedIdempotencyKeys = new Set<string>()
  const uploadStates = new Map<
    string,
    { input: V40StorageUploadInput; state: 'uploading' | 'cancelled' | 'failed' | 'completed' }
  >()
  let seq = 100

  if (persistEnabled) {
    try {
      for (const legacyKey of LEGACY_STORAGE_KEYS) {
        window.localStorage.removeItem(legacyKey)
      }
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<V40DemoSnapshot>
        if (parsed && parsed.version === SNAPSHOT_VERSION && Array.isArray(parsed.shifts) && Array.isArray(parsed.skus) && parsed.accounts) {
          snapshot = { ...createInitialSnapshot(), ...parsed }
        }
      }
    } catch {
      snapshot = createInitialSnapshot()
    }
  }

  const nextId = (prefix: string): string => {
    seq += 1
    return `${prefix}-${snapshot.revision}-${seq}`
  }

  const notify = () => {
    if (persistEnabled) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
      } catch {
        // Ignore storage quota errors in private mode
      }
    }
    listeners.forEach(fn => fn())
  }

  const touchRevision = () => {
    snapshot.revision += 1
  }

  const ensureNotLocked = <T>(): V40AsyncResult<T> | null => {
    if (snapshot.role !== 'Admin' && snapshot.maintenance.some(m => m.active && m.severity === 'write_lock')) {
      return fail<T>('MAINTENANCE_LOCKED', 'Hệ thống đang trong cửa sổ bảo trì khóa ghi.')
    }
    return null
  }

  const guardInFlight = <T>(key: string): V40AsyncResult<T> | null => {
    if (inFlightKeys.has(key)) {
      return fail<T>('DUPLICATE_SUBMISSION', 'Thao tác đang được xử lý, vui lòng chờ.', undefined, true)
    }
    inFlightKeys.add(key)
    return null
  }

  const pushAudit = (
    moduleName: string,
    action: string,
    targetId: string,
    beforeSummary: string | null,
    afterSummary: string | null,
  ) => {
    const account = snapshot.accounts[snapshot.role]
    snapshot.auditLogs.unshift({
      id: nextId('AUD'),
      timestampIso: new Date().toISOString(),
      actorName: account.fullName,
      actorRole: snapshot.role,
      module: moduleName,
      action,
      targetId,
      beforeSummary,
      afterSummary,
    })
  }

  const pushNotice = (
    targetRoles: V40Role[],
    title: string,
    body: string,
    targetScreen: V40ScreenId,
    targetEntityId: string | null,
    group: V40NotificationItem['group'] = 'operations',
  ) => {
    for (const r of targetRoles) {
      snapshot.notificationsByRole[r].unshift({
        id: nextId('N'),
        group,
        title,
        body,
        createdAtIso: new Date().toISOString(),
        read: false,
        targetScreen,
        targetEntityId,
      })
    }
  }

  const recomputeBrandAndPlatformCounts = () => {
    for (const b of snapshot.brands) {
      b.linkedShiftsCount = snapshot.shifts.filter(s => !s.archived && s.brandName === b.name).length
      b.linkedSkusCount = snapshot.skus.filter(k => k.brandName === b.name).length
      b.linkedCampaignsCount = snapshot.campaigns.filter(c => c.brandName === b.name).length
    }
    for (const p of snapshot.platforms) {
      p.linkedShiftsCount = snapshot.shifts.filter(s => !s.archived && s.platformName === p.name).length
    }
  }

  const resolveStorageCaps = (): V40StorageAccessCapabilities => {
    const caps = buildCapabilitiesForRole(snapshot.role)
    return {
      canView: caps.canView,
      canPreview: caps.canView,
      canDownload: caps.canDownload,
      canUpload: caps.canManage || snapshot.role === 'Member',
      canAttach: caps.canManage,
      canDelete: caps.canDelete || caps.canManage,
      canManageAcl: snapshot.role === 'Admin',
    }
  }

  const validateStorageFileInput = (fileName: string, mimeType: string, sizeBytes: number): { valid: boolean; reason?: string } => {
    const lower = fileName.toLowerCase()
    if (!fileName.trim()) return { valid: false, reason: 'Tên tệp không hợp lệ.' }
    if (sizeBytes <= 0 || sizeBytes > DEFAULT_STORAGE_VALIDATION.maxSizeBytes) {
      return { valid: false, reason: 'Kích thước tệp vượt giới hạn 25 MB hoặc bằng 0.' }
    }
    const extAllowed = DEFAULT_STORAGE_VALIDATION.allowedExtensions.some(ext => lower.endsWith(ext))
    const mimeAllowed = DEFAULT_STORAGE_VALIDATION.allowedMimeTypes.includes(mimeType)
    if (!extAllowed && !mimeAllowed) {
      return { valid: false, reason: `Định dạng tệp không được hỗ trợ (${mimeType || lower}).` }
    }
    return { valid: true }
  }

  const storage: V40StorageDataSource = {
    async getProviderStatus() {
      return ok(
        {
          provider: 'demo_local',
          configured: true,
          available: true,
          isSimulatedDemo: true,
          rootReadable: true,
          canUpload: true,
          publicAccess: false,
          notice: 'Môi trường Demo lưu cục bộ trên trình duyệt, không kết nối Google Drive/OneDrive hoặc Supabase Storage thật.',
        },
        snapshot.revision,
      )
    },

    async listRoutingRules() {
      return ok(structuredClone(snapshot.storageRoutingRules), snapshot.revision)
    },

    async listResourceRegistry() {
      return ok(structuredClone(snapshot.storageResources), snapshot.revision)
    },

    async listFiles(folderPath) {
      const list = folderPath
        ? snapshot.storageFiles.filter(f => f.folderPath === folderPath)
        : snapshot.storageFiles
      return ok(structuredClone(list), snapshot.revision)
    },

    async getValidationRules() {
      return ok(structuredClone(DEFAULT_STORAGE_VALIDATION), snapshot.revision)
    },

    async validateFile(input) {
      const result = validateStorageFileInput(input.fileName, input.mimeType, input.sizeBytes)
      return ok(result, snapshot.revision)
    },

    async uploadFile(input, uploadOptions) {
      const locked = ensureNotLocked<V40StorageFile>()
      if (locked) return locked
      const uploadId = input.clientUploadId || nextId('UPL')
      const metaName = input.payload.fileName
      const metaMime = input.payload.mimeType
      const metaSize = input.payload.sizeBytes

      uploadStates.set(uploadId, { input, state: 'uploading' })
      uploadOptions?.onProgress?.({
        uploadId,
        loadedBytes: 0,
        totalBytes: metaSize,
        percent: 0,
        phase: 'validating',
      })

      if (uploadOptions?.signal?.aborted || uploadStates.get(uploadId)?.state === 'cancelled') {
        uploadStates.set(uploadId, { input, state: 'cancelled' })
        return fail('CANCELLED', 'Tải tệp lên đã bị hủy bởi người dùng.')
      }

      const check = validateStorageFileInput(metaName, metaMime, metaSize)
      if (!check.valid) {
        uploadStates.set(uploadId, { input, state: 'failed' })
        return fail('VALIDATION_ERROR', check.reason || 'Tệp không hợp lệ.', { file: check.reason || 'Invalid file' })
      }

      uploadOptions?.onProgress?.({
        uploadId,
        loadedBytes: Math.floor(metaSize / 2),
        totalBytes: metaSize,
        percent: 50,
        phase: 'uploading',
      })

      if (uploadOptions?.signal?.aborted || uploadStates.get(uploadId)?.state === 'cancelled') {
        uploadStates.set(uploadId, { input, state: 'cancelled' })
        return fail('CANCELLED', 'Tải tệp lên đã bị hủy.')
      }

      const account = snapshot.accounts[snapshot.role]
      const brand = snapshot.brands.find(b => b.id === input.linkedBrandId)
      const file: V40StorageFile = {
        id: nextId('FIL'),
        folderPath: input.folderPath,
        name: metaName,
        mimeType: metaMime,
        sizeBytes: metaSize,
        sha256:
          input.payload.kind === 'upload_session_ref' && input.payload.sha256
            ? input.payload.sha256
            : `demo-sha256-${uploadId}`,
        updatedAtIso: new Date().toISOString(),
        uploaderId: account.id,
        uploaderName: account.fullName,
        linkedShiftId: input.linkedShiftId ?? null,
        linkedBrandId: input.linkedBrandId ?? null,
        linkedBrandName: brand?.name ?? null,
        attachmentTarget: input.attachmentTarget ?? null,
        provider: 'demo_local',
        isSimulatedDemo: true,
        version: 1,
        accessCapabilities: resolveStorageCaps(),
      }
      snapshot.storageFiles.unshift(file)
      snapshot.storageHistory.unshift({
        id: nextId('SH'),
        fileId: file.id,
        action: 'upload',
        actorId: account.id,
        actorName: account.fullName,
        timestampIso: file.updatedAtIso,
        summary: `Tải lên mô phỏng cục bộ: ${file.name} (Demo Store).`,
      })
      uploadStates.set(uploadId, { input, state: 'completed' })
      uploadOptions?.onProgress?.({
        uploadId,
        loadedBytes: metaSize,
        totalBytes: metaSize,
        percent: 100,
        phase: 'completed',
      })
      touchRevision()
      notify()
      return ok(structuredClone(file), snapshot.revision)
    },

    async cancelUpload(uploadId) {
      const existing = uploadStates.get(uploadId)
      if (!existing) return fail('NOT_FOUND', 'Không tìm thấy phiên upload.')
      existing.state = 'cancelled'
      return ok(
        { id: uploadId, revision: snapshot.revision, affectedIds: [uploadId], message: 'Đã hủy phiên upload.' },
        snapshot.revision,
      )
    },

    async retryUpload(uploadId, uploadOptions) {
      const existing = uploadStates.get(uploadId)
      if (!existing) return fail('NOT_FOUND', 'Không tìm thấy phiên upload để thử lại.')
      return this.uploadFile(existing.input, uploadOptions)
    },

    async getDownloadReference(fileId) {
      const file = snapshot.storageFiles.find(f => f.id === fileId)
      if (!file) return fail('NOT_FOUND', 'Không tìm thấy tệp.')
      return ok(
        {
          fileId: file.id,
          url: `demo-local://download/${encodeURIComponent(file.id)}/${encodeURIComponent(file.name)}`,
          expiresAtIso: new Date(Date.now() + 900_000).toISOString(),
          disposition: 'attachment',
          isSimulatedDemo: true,
        },
        snapshot.revision,
      )
    },

    async getPreviewReference(fileId) {
      const file = snapshot.storageFiles.find(f => f.id === fileId)
      if (!file) return fail('NOT_FOUND', 'Không tìm thấy tệp.')
      return ok(
        {
          fileId: file.id,
          url: `demo-local://preview/${encodeURIComponent(file.id)}/${encodeURIComponent(file.name)}`,
          expiresAtIso: new Date(Date.now() + 900_000).toISOString(),
          disposition: 'inline',
          isSimulatedDemo: true,
        },
        snapshot.revision,
      )
    },

    async attachFile(input) {
      const caps = resolveStorageCaps()
      if (!caps.canAttach) return fail('PERMISSION_DENIED', 'Không có quyền đính kèm tệp.')
      const file = snapshot.storageFiles.find(f => f.id === input.fileId)
      if (!file) return fail('NOT_FOUND', 'Không tìm thấy tệp.')
      if (file.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Thông tin tệp đã được cập nhật bởi phiên khác.', undefined, true)
      }
      if (input.linkedShiftId !== undefined) file.linkedShiftId = input.linkedShiftId
      if (input.linkedBrandId !== undefined) {
        file.linkedBrandId = input.linkedBrandId
        file.linkedBrandName = snapshot.brands.find(b => b.id === input.linkedBrandId)?.name ?? null
      }
      if (input.attachmentTarget !== undefined) file.attachmentTarget = input.attachmentTarget
      file.version += 1
      file.updatedAtIso = new Date().toISOString()
      const account = snapshot.accounts[snapshot.role]
      snapshot.storageHistory.unshift({
        id: nextId('SH'),
        fileId: file.id,
        action: 'attach',
        actorId: account.id,
        actorName: account.fullName,
        timestampIso: file.updatedAtIso,
        summary: `Đính kèm vào ${file.attachmentTarget || file.linkedShiftId || 'hồ sơ'}.`,
      })
      touchRevision()
      notify()
      return ok(structuredClone(file), snapshot.revision)
    },

    async updateFileMetadata(input) {
      const caps = resolveStorageCaps()
      if (!caps.canAttach) return fail('PERMISSION_DENIED', 'Không có quyền cập nhật metadata tệp.')
      const file = snapshot.storageFiles.find(f => f.id === input.fileId)
      if (!file) return fail('NOT_FOUND', 'Không tìm thấy tệp.')
      if (file.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Metadata tệp đã bị thay đổi bởi phiên khác.', undefined, true)
      }
      if (input.name !== undefined) file.name = input.name.trim() || file.name
      if (input.folderPath !== undefined) file.folderPath = input.folderPath
      file.version += 1
      file.updatedAtIso = new Date().toISOString()
      touchRevision()
      notify()
      return ok(structuredClone(file), snapshot.revision)
    },

    async listFileHistory(fileId) {
      const list = fileId ? snapshot.storageHistory.filter(h => h.fileId === fileId) : snapshot.storageHistory
      return ok(structuredClone(list), snapshot.revision)
    },

    async getAccessCapabilities() {
      return ok(resolveStorageCaps(), snapshot.revision)
    },

    async deleteFile(input) {
      if (!resolveStorageCaps().canDelete) {
        return fail('PERMISSION_DENIED', 'Không có quyền xóa tệp.')
      }
      const existing = snapshot.storageFiles.find(f => f.id === input.fileId)
      if (!existing) return fail('NOT_FOUND', 'Không tìm thấy tệp.')
      if (existing.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Tệp đã bị thay đổi trước khi xóa.', undefined, true)
      }
      snapshot.storageFiles = snapshot.storageFiles.filter(f => f.id !== input.fileId)
      const account = snapshot.accounts[snapshot.role]
      snapshot.storageHistory.unshift({
        id: nextId('SH'),
        fileId: input.fileId,
        action: 'delete',
        actorId: account.id,
        actorName: account.fullName,
        timestampIso: new Date().toISOString(),
        summary: `Xóa tệp mô phỏng: ${existing.name}.`,
      })
      touchRevision()
      notify()
      return ok(
        { id: input.fileId, revision: snapshot.revision, affectedIds: [input.fileId], message: 'Đã xóa tệp khỏi kho mẫu.' },
        snapshot.revision,
      )
    },
  }

  const demoControls: V40DemoControls = {
    isDemoAdapter: true,

    async switchRole(role) {
      if (!snapshot.accounts[role]) {
        return fail('VALIDATION_ERROR', 'Vai trò không hợp lệ.')
      }
      snapshot.role = role
      touchRevision()
      notify()
      return ok(structuredClone(snapshot.accounts[role]), snapshot.revision)
    },

    async resetDemo() {
      const currentRole = snapshot.role
      snapshot = createInitialSnapshot('default')
      snapshot.role = currentRole
      uploadStates.clear()
      completedIdempotencyKeys.clear()
      if (persistEnabled) {
        try {
          for (const legacyKey of LEGACY_STORAGE_KEYS) {
            window.localStorage.removeItem(legacyKey)
          }
          window.localStorage.removeItem(STORAGE_KEY)
        } catch {
          // ignore
        }
      }
      notify()
      return ok(
        {
          id: 'reset-demo',
          revision: snapshot.revision,
          affectedIds: ['all'],
          message: 'Đã khôi phục dữ liệu mẫu V40.',
        },
        snapshot.revision,
      )
    },

    getDemoClock() {
      return {
        demoDay: snapshot.demoDay,
        asOfMinutes: snapshot.asOfMinutes,
        timezone: 'Asia/Ho_Chi_Minh',
      }
    },

    async setDemoClock(input) {
      if (input.demoDay) snapshot.demoDay = input.demoDay
      if (input.asOfMinutes !== undefined && Number.isFinite(input.asOfMinutes)) {
        snapshot.asOfMinutes = Math.max(0, Math.min(1439, input.asOfMinutes))
      }
      touchRevision()
      notify()
      return ok(this.getDemoClock(), snapshot.revision)
    },

    async seedDemoFixture(preset) {
      const currentRole = snapshot.role
      snapshot = createInitialSnapshot(preset)
      snapshot.role = currentRole
      uploadStates.clear()
      completedIdempotencyKeys.clear()
      notify()
      return ok(
        {
          id: `seed-${preset}`,
          revision: snapshot.revision,
          affectedIds: ['all'],
          message: `Đã khởi tạo fixture demo: ${preset}.`,
        },
        snapshot.revision,
      )
    },
  }

  const meta: V40ContractMeta[] = CONTRACT_MODULE_NAMES.map((m, idx) => ({
    contractId: `V40-MOD-${String(idx).padStart(2, '0')}`,
    module: m,
    version: V40_FRONTEND_CONTRACT_VERSION,
    status: 'PROVISIONAL',
    frontendSha: 'feat/v40-full-react-frontend',
    backendSha: null,
    lastReviewedAt: '2026-12-25',
  }))

  const resolveScreenCapabilities = (screen: V40ScreenId): V40Capabilities => {
    const base = buildCapabilitiesForRole(snapshot.role)
    if (snapshot.role === 'Member') {
      return {
        ...base,
        canView: !['admin', 'brands', 'platforms', 'audit', 'payroll', 'maintenance'].includes(screen),
      }
    }
    if (snapshot.role === 'Leader') {
      return {
        ...base,
        canView: screen !== 'maintenance',
        canManage: !['admin', 'maintenance'].includes(screen),
      }
    }
    return base
  }

  const createSingleShiftRecord = (input: V40CreateShiftInput, batchId: string | null = null): V40AsyncResult<V40Shift> => {
    const startMin = parseMinutes(input.startTime)
    const endRaw = parseMinutes(input.endTime)
    if (!input.date || startMin < 0 || endRaw < 0 || startMin === endRaw) {
      return fail('VALIDATION_ERROR', 'Kiểm tra ngày và giờ bắt đầu/kết thúc ca.', {
        startTime: 'Giờ bắt đầu và kết thúc không hợp lệ.',
      })
    }
    const endMin = endRaw <= startMin ? endRaw + 1440 : endRaw
    const id = `CA-${input.date.replaceAll('-', '')}-${String(snapshot.shifts.length + 1).padStart(2, '0')}-${nextId('S').slice(-3)}`
    const created: V40Shift = {
      id,
      code: id,
      date: input.date,
      startMinute: startMin,
      endMinute: endMin,
      brandName: input.brandName,
      platformName: input.platformName,
      campaignId: input.campaignId ?? null,
      campaignName: snapshot.campaigns.find(c => c.id === input.campaignId)?.name ?? null,
      studio: input.studio?.trim() || null,
      title: input.title.trim() || `${input.brandName} · ${input.platformName}`,
      source: 'Tạo thủ công',
      executionSource: input.executionSource,
      agencyName: input.agencyName ?? null,
      streamAccountName: canonicalStreamAccount(input.brandName, input.streamAccountName),
      externalCode: input.externalCode ?? null,
      status: computeV40ShiftStatus(input.date, startMin, endMin),
      statusOverride: null,
      registrationOpen: input.registrationOpen,
      isMine: false,
      hasOwnAssignment: false,
      missingRole: input.reqHost > 0 ? 'host' : input.reqAssist > 0 ? 'support' : null,
      notes: input.notes?.trim() ?? '',
      batchId,
      version: 1,
      archived: false,
      req: { host: input.reqHost, assist: input.reqAssist, tech: input.reqTech },
      assigned: { host: [], assist: [], tech: [] },
      assignedStaffIds: { host: [], assist: [], tech: [] },
      plannedNames: { host: [], assist: [], tech: [] },
      segments: [
        {
          id: `${id}|seg-0`,
          startMinute: startMin,
          endMinute: endMin,
          required: { host: input.reqHost, assist: input.reqAssist, tech: input.reqTech },
          assigned: { host: [], assist: [], tech: [] },
          assignedStaffIds: { host: [], assist: [], tech: [] },
        },
      ],
      supplementalFields: {},
    }
    snapshot.shifts.push(created)
    return ok(created, snapshot.revision)
  }

  const evaluateRecurringPlan = (
    input: V40CreateRecurringShiftsInput,
  ): V40AsyncResult<V40RecurringShiftPreviewResult> => {
    const startMin = parseMinutes(input.template.startTime)
    const endRaw = parseMinutes(input.template.endTime)
    if (startMin < 0 || endRaw < 0 || startMin === endRaw) {
      return fail('VALIDATION_ERROR', 'Giờ kết thúc cần khác giờ bắt đầu.', {
        startTime: 'Giờ bắt đầu và kết thúc không hợp lệ.',
      })
    }
    const endMin = endRaw < startMin ? endRaw + 1440 : endRaw
    const durationMin = endMin - startMin
    const maxRule = snapshot.rules.find(r => r.code === 'MAX_SHIFT_DURATION_MINUTES' && r.enabled)
    const parsedMax = maxRule ? Number(maxRule.thresholdValue) : NaN
    const maxAllowed = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 1440
    if (durationMin > maxAllowed) {
      return fail('VALIDATION_ERROR', 'Thời lượng vượt quy tắc tối đa.')
    }

    const brandObj = snapshot.brands.find(b => b.name === input.template.brandName)
    if (!brandObj || brandObj.status !== 'active') {
      return fail('VALIDATION_ERROR', 'Chọn thương hiệu đang hoạt động.')
    }
    if (
      snapshot.role === 'Leader' &&
      !(V40_LEADER_SCOPED_BRANDS as readonly string[]).includes(input.template.brandName)
    ) {
      return fail('PERMISSION_DENIED', 'Thương hiệu ngoài phạm vi quản lý của Leader.')
    }
    const platformObj = snapshot.platforms.find(p => p.name === input.template.platformName)
    if (!platformObj || platformObj.status !== 'active') {
      return fail('VALIDATION_ERROR', 'Chọn nền tảng đang hoạt động.')
    }

    const plan = computeRecurringPlanDates(input)
    if ('error' in plan) {
      return fail('VALIDATION_ERROR', plan.error)
    }
    if (plan.dates.length === 0) {
      return fail('VALIDATION_ERROR', 'Không có ngày nào khớp cấu hình lặp.')
    }

    const streamAcc = canonicalStreamAccount(input.template.brandName, input.template.streamAccountName)
    const studioName = input.template.studio?.trim() || null
    const studioRoom = studioName ? snapshot.studioRooms.find(r => r.name === studioName) : undefined
    const campaign = input.template.campaignId
      ? snapshot.campaigns.find(c => c.id === input.template.campaignId)
      : undefined

    const acceptedDrafts: Array<{
      date: string
      brandName: string
      platformName: string
      startMinute: number
      endMinute: number
      streamAccountName: string
      studio: string | null
    }> = []

    const items: V40RecurringPreviewItem[] = plan.dates.map((date, index) => {
      const draft = {
        date,
        brandName: input.template.brandName,
        platformName: input.template.platformName,
        startMinute: startMin,
        endMinute: endMin,
        streamAccountName: streamAcc,
        studio: studioName,
      }

      if (input.template.campaignId) {
        if (!campaign || campaign.brandName !== draft.brandName || (date < campaign.startDate || date > campaign.endDate)) {
          return {
            index,
            ...draft,
            status: 'invalid',
            reason: 'Chiến dịch không hợp lệ hoặc ngoài thời gian hiệu lực.',
          }
        }
      }

      const duplicateExisting = snapshot.shifts.some(s => isSameShiftDraft(s, draft))
      const duplicateInBatch = acceptedDrafts.some(
        d =>
          d.date === draft.date &&
          d.brandName === draft.brandName &&
          d.platformName === draft.platformName &&
          d.startMinute === draft.startMinute &&
          d.endMinute === draft.endMinute &&
          d.streamAccountName === draft.streamAccountName,
      )
      if (duplicateExisting || duplicateInBatch) {
        return {
          index,
          ...draft,
          status: 'duplicate',
          reason: duplicateInBatch ? 'Trùng ca trong cùng danh sách tạo.' : 'Trùng ca có sẵn cùng ngày, thương hiệu, nền tảng, giờ và tài khoản.',
        }
      }

      if (studioName) {
        if (!studioRoom || studioRoom.status !== 'active') {
          return {
            index,
            ...draft,
            status: 'invalid',
            reason: `Phòng ${studioName} đang ngưng sử dụng hoặc không tồn tại.`,
          }
        }
        const studioOverlapShift = snapshot.shifts.some(
          s =>
            !s.archived &&
            s.status !== 'cancelled' &&
            s.date === date &&
            s.studio === studioName &&
            s.startMinute < endMin &&
            startMin < s.endMinute,
        )
        const studioOverlapBooking = snapshot.studioBookings.some(
          b =>
            b.date === date &&
            b.roomName === studioName &&
            b.status === 'confirmed' &&
            b.startMinute < endMin &&
            startMin < b.endMinute,
        )
        if (studioOverlapShift || studioOverlapBooking) {
          return {
            index,
            ...draft,
            status: 'invalid',
            reason: `Studio ${studioName} bị trùng lịch trong khung giờ này.`,
          }
        }
      }

      acceptedDrafts.push(draft)
      return {
        index,
        ...draft,
        status: 'valid',
        reason: null,
      }
    })

    return ok(
      {
        totalPlanned: items.length,
        validCount: items.filter(i => i.status === 'valid').length,
        duplicateCount: items.filter(i => i.status === 'duplicate').length,
        invalidCount: items.filter(i => i.status === 'invalid').length,
        endType: plan.endType,
        pattern: input.pattern,
        interval: plan.interval,
        limitApplied: plan.limitApplied,
        items,
      },
      snapshot.revision,
    )
  }

  return {
    mode: 'demo',
    meta,
    storage,
    demoControls,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async getSession() {
      return ok(structuredClone(snapshot.accounts[snapshot.role]), snapshot.revision)
    },

    resolveScreenCapabilities,

    async getSettings() {
      return ok(structuredClone(snapshot.settings), snapshot.revision)
    },

    async updateSettings(patch) {
      snapshot.settings = { ...snapshot.settings, ...patch }
      touchRevision()
      notify()
      return ok(structuredClone(snapshot.settings), snapshot.revision)
    },

    async setUiPreferences(prefs) {
      snapshot.settings = {
        ...snapshot.settings,
        ...(prefs.language ? { language: prefs.language } : {}),
        ...(prefs.density ? { density: prefs.density } : {}),
      }
      touchRevision()
      notify()
      return ok(structuredClone(snapshot.settings), snapshot.revision)
    },

    async getDashboardSummary(): Promise<V40AsyncResult<V40DashboardSummary>> {
      const scoped = snapshot.shifts.filter(s => isShiftScopedForRole(s, snapshot.role))
      const todayShifts = scoped.filter(s => s.date === snapshot.demoDay)
      const unreadNotices = snapshot.notificationsByRole[snapshot.role].filter(n => !n.read).length
      const openTasks = snapshot.tasks.filter(t => !t.done && (snapshot.role === 'Admin' || t.assigneeRole === snapshot.role)).length
      return ok(
        {
          totalShiftsToday: todayShifts.length,
          liveNowCount: todayShifts.filter(s => s.status === 'live').length,
          shortageShiftsCount: todayShifts.filter(isShiftMissing).length,
          pendingRegistrationsCount: snapshot.registrations.filter(r => r.status === 'pending').length,
          pendingReportsCount: snapshot.reports.filter(r => r.status === 'submitted' || r.status === 'draft').length,
          unreadNotificationsCount: unreadNotices + openTasks,
          demoDay: snapshot.demoDay,
          asOfMinutes: snapshot.asOfMinutes,
        },
        snapshot.revision,
      )
    },

    async listTasks() {
      return ok(structuredClone(snapshot.tasks), snapshot.revision)
    },

    async toggleTaskDone(taskId, conclusionNote) {
      const target = snapshot.tasks.find(t => t.id === taskId)
      if (!target) return fail('NOT_FOUND', 'Không tìm thấy công việc.')
      target.done = !target.done
      if (conclusionNote !== undefined) target.conclusionNote = conclusionNote
      touchRevision()
      notify()
      return ok(structuredClone(target), snapshot.revision)
    },

    async updateOwnProfile(patch) {
      const account = snapshot.accounts[snapshot.role]
      const nextName = patch.displayName?.trim()
      if (patch.displayName !== undefined && !nextName) {
        return fail('VALIDATION_ERROR', 'Họ tên không được để trống.', { displayName: 'Bắt buộc nhập họ tên.' })
      }
      if (nextName) {
        account.displayName = nextName
        account.fullName = nextName
      }
      if (patch.phone !== undefined) account.phone = patch.phone.trim()
      if (patch.title !== undefined) account.title = patch.title.trim()
      if (patch.avatarUrl !== undefined) account.avatarUrl = patch.avatarUrl
      touchRevision()
      notify()
      return ok(structuredClone(account), snapshot.revision)
    },

    async listNotifications() {
      return ok(structuredClone(snapshot.notificationsByRole[snapshot.role]), snapshot.revision)
    },

    async markNotificationRead(id, read) {
      const item = snapshot.notificationsByRole[snapshot.role].find(n => n.id === id)
      if (!item) return fail('NOT_FOUND', 'Không tìm thấy thông báo.')
      item.read = read
      touchRevision()
      notify()
      return ok(
        { id, revision: snapshot.revision, affectedIds: [id], message: read ? 'Đã đánh dấu đã đọc.' : 'Đã đánh dấu chưa đọc.' },
        snapshot.revision,
      )
    },

    async markAllNotificationsRead() {
      const ids: string[] = []
      for (const n of snapshot.notificationsByRole[snapshot.role]) {
        if (!n.read) {
          n.read = true
          ids.push(n.id)
        }
      }
      touchRevision()
      notify()
      return ok(
        { id: 'mark-all-read', revision: snapshot.revision, affectedIds: ids, message: 'Đã đọc tất cả thông báo.' },
        snapshot.revision,
      )
    },

    async listShifts(request: V40ScheduleListRequest): Promise<V40AsyncResult<V40PageResult<V40Shift>>> {
      const matched = filterShifts(snapshot.shifts, request.filters, snapshot.role).sort((a, b) =>
        a.date === b.date ? a.startMinute - b.startMinute : a.date.localeCompare(b.date),
      )
      const safeSize = Math.max(1, Math.min(200, request.pageSize || 20))
      const totalPages = Math.max(1, Math.ceil(matched.length / safeSize))
      const safePage = Math.max(1, Math.min(request.page || 1, totalPages))
      const items = matched.slice((safePage - 1) * safeSize, safePage * safeSize)
      return ok(
        {
          items: structuredClone(items),
          total: matched.length,
          page: safePage,
          pageSize: safeSize,
          totalPages,
        },
        snapshot.revision,
      )
    },

    async listAllScopedShifts(filters = {}) {
      const matched = filterShifts(snapshot.shifts, filters, snapshot.role).sort((a, b) =>
        a.date === b.date ? a.startMinute - b.startMinute : a.date.localeCompare(b.date),
      )
      return ok(structuredClone(matched), snapshot.revision)
    },

    async getShiftById(shiftId) {
      const found = snapshot.shifts.find(s => s.id === shiftId)
      if (!found || !isShiftScopedForRole(found, snapshot.role)) {
        return fail('NOT_FOUND', 'Không tìm thấy ca hoặc ngoài phạm vi.')
      }
      return ok(structuredClone(found), snapshot.revision)
    },

    async createShift(input: V40CreateShiftInput) {
      const locked = ensureNotLocked<V40Shift>()
      if (locked) return locked
      if (!buildCapabilitiesForRole(snapshot.role).canCreate) {
        return fail('PERMISSION_DENIED', 'Bạn không có quyền tạo ca.')
      }
      const key = `createShift:${input.date}:${input.startTime}:${input.brandName}`
      const dup = guardInFlight<V40Shift>(key)
      if (dup) return dup
      try {
        const res = createSingleShiftRecord(input)
        if (!res.ok) return res
        recomputeBrandAndPlatformCounts()
        pushAudit('calendar', 'Tạo ca mới', res.data.id, null, `${res.data.brandName} · ${res.data.date}`)
        touchRevision()
        notify()
        return ok(structuredClone(res.data), snapshot.revision)
      } finally {
        inFlightKeys.delete(key)
      }
    },

    async previewRecurringShifts(input): Promise<V40AsyncResult<V40RecurringShiftPreviewResult>> {
      if (!buildCapabilitiesForRole(snapshot.role).canCreate) {
        return fail('PERMISSION_DENIED', 'Bạn không có quyền xem trước tạo ca lặp.')
      }
      const evaluated = evaluateRecurringPlan(input)
      if (!evaluated.ok) return evaluated
      return ok(evaluated.data, snapshot.revision)
    },

    async createRecurringShifts(input) {
      const locked = ensureNotLocked<V40BulkMutationResult>()
      if (locked) return locked
      if (!buildCapabilitiesForRole(snapshot.role).canCreate) {
        return fail('PERMISSION_DENIED', 'Bạn không có quyền tạo ca lặp.')
      }
      const flightKey = `createRecurring:${input.idempotencyKey || `${input.template.date}:${input.template.brandName}:${input.template.platformName}:${input.pattern}:${input.endType ?? 'date'}`}`
      if (input.idempotencyKey && completedIdempotencyKeys.has(input.idempotencyKey)) {
        return fail('DUPLICATE_SUBMISSION', 'Lịch ca lặp này đã được gửi xác nhận trước đó.', undefined, false)
      }
      const dupFlight = guardInFlight<V40BulkMutationResult>(flightKey)
      if (dupFlight) return dupFlight

      try {
        const mode: V40BulkTransactionMode = input.transactionMode ?? 'partial'
        const evaluated = evaluateRecurringPlan(input)
        if (!evaluated.ok) return evaluated

        const plan = evaluated.data
        const batchId = nextId('REC')
        const backupShifts = structuredClone(snapshot.shifts)
        const results: V40BulkItemResult[] = []

        for (let i = 0; i < plan.items.length; i++) {
          const item = plan.items[i]
          if (item.status === 'valid') {
            const single = createSingleShiftRecord(
              {
                ...input.template,
                date: item.date,
                streamAccountName: item.streamAccountName,
                studio: item.studio,
              },
              batchId,
            )
            if (single.ok) {
              results.push({ entityId: single.data.id, index: i, status: 'succeeded', version: single.data.version })
            } else {
              results.push({
                entityId: null,
                index: i,
                status: 'failed',
                errorCode: single.error.code,
                errorMessage: single.error.message,
              })
            }
          } else if (mode === 'atomic') {
            results.push({
              entityId: null,
              index: i,
              status: 'failed',
              errorCode: item.status === 'duplicate' ? 'CONFLICT' : 'VALIDATION_ERROR',
              errorMessage: item.reason ?? 'Ca không hợp lệ hoặc bị trùng.',
            })
          } else {
            results.push({
              entityId: null,
              index: i,
              status: 'skipped',
              errorCode: item.status === 'duplicate' ? 'CONFLICT' : 'VALIDATION_ERROR',
              errorMessage: item.reason ?? 'Bỏ qua ca trùng hoặc không hợp lệ.',
            })
          }
        }

        const hasFailure = results.some(r => r.status === 'failed')
        const rolledBack = mode === 'atomic' && hasFailure
        if (rolledBack) {
          snapshot.shifts = backupShifts
        } else if (results.some(r => r.status === 'succeeded')) {
          if (input.idempotencyKey) {
            completedIdempotencyKeys.add(input.idempotencyKey)
          }
          recomputeBrandAndPlatformCounts()
          const createdCount = results.filter(r => r.status === 'succeeded').length
          const skippedCount = results.filter(r => r.status === 'skipped').length
          pushAudit(
            'calendar',
            'Tạo ca lặp',
            batchId,
            null,
            `${createdCount} ca tạo mới (${skippedCount} bỏ qua)`,
          )
          touchRevision()
          notify()
        } else if (input.idempotencyKey) {
          completedIdempotencyKeys.add(input.idempotencyKey)
        }
        return ok(summarizeBulkResult(batchId, mode, results, rolledBack, 'Tạo ca lặp'), snapshot.revision)
      } finally {
        inFlightKeys.delete(flightKey)
      }
    },

    async updateShift(input: V40UpdateShiftInput) {
      const locked = ensureNotLocked<V40Shift>()
      if (locked) return locked
      if (!buildCapabilitiesForRole(snapshot.role).canEdit) {
        return fail('PERMISSION_DENIED', 'Bạn không có quyền sửa ca.')
      }
      const existing = snapshot.shifts.find(s => s.id === input.shiftId)
      if (!existing) return fail('NOT_FOUND', 'Không tìm thấy ca.')
      if (existing.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Dữ liệu ca đã được cập nhật bởi phiên khác.', undefined, true)
      }
      if (input.patch.date !== undefined) existing.date = input.patch.date
      if (input.patch.startTime !== undefined) {
        const sMin = parseMinutes(input.patch.startTime)
        if (sMin >= 0) existing.startMinute = sMin
      }
      if (input.patch.endTime !== undefined) {
        const eRaw = parseMinutes(input.patch.endTime)
        if (eRaw >= 0) existing.endMinute = eRaw <= existing.startMinute ? eRaw + 1440 : eRaw
      }
      if (input.patch.brandName !== undefined) existing.brandName = input.patch.brandName
      if (input.patch.platformName !== undefined) existing.platformName = input.patch.platformName
      if (input.patch.studio !== undefined) existing.studio = input.patch.studio
      if (input.patch.title !== undefined) existing.title = input.patch.title
      if (input.patch.registrationOpen !== undefined) existing.registrationOpen = input.patch.registrationOpen
      if (input.patch.notes !== undefined) existing.notes = input.patch.notes
      if (input.patch.archived !== undefined) existing.archived = input.patch.archived
      if (input.patch.statusOverride !== undefined) existing.statusOverride = input.patch.statusOverride
      existing.status = computeV40ShiftStatus(existing.date, existing.startMinute, existing.endMinute, existing.statusOverride)
      existing.version += 1
      recomputeBrandAndPlatformCounts()
      pushAudit('calendar', 'Cập nhật ca', existing.id, null, existing.title)
      touchRevision()
      notify()
      return ok(structuredClone(existing), snapshot.revision)
    },

    async bulkDeleteShifts(input) {
      const locked = ensureNotLocked<V40BulkMutationResult>()
      if (locked) return locked
      if (!buildCapabilitiesForRole(snapshot.role).canDelete) {
        return fail('PERMISSION_DENIED', 'Chỉ Admin mới có quyền xóa nhiều ca.')
      }
      const mode: V40BulkTransactionMode = input.transactionMode ?? 'partial'
      const backupShifts = structuredClone(snapshot.shifts)
      const results: V40BulkItemResult[] = []

      for (let i = 0; i < input.items.length; i++) {
        const item = input.items[i]
        const target = snapshot.shifts.find(s => s.id === item.shiftId && !s.archived)
        if (!target) {
          results.push({ entityId: item.shiftId, index: i, status: 'failed', errorCode: 'NOT_FOUND', errorMessage: 'Không tìm thấy ca.' })
          continue
        }
        if (target.version !== item.expectedVersion) {
          results.push({
            entityId: item.shiftId,
            index: i,
            status: 'failed',
            errorCode: 'STALE_DATA',
            errorMessage: 'Ca đã thay đổi version trước khi xóa.',
          })
          continue
        }
        target.archived = true
        target.version += 1
        results.push({ entityId: target.id, index: i, status: 'succeeded', version: target.version })
      }

      const rolledBack = mode === 'atomic' && results.some(r => r.status === 'failed')
      const batchId = nextId('DEL')
      if (rolledBack) {
        snapshot.shifts = backupShifts
      } else {
        recomputeBrandAndPlatformCounts()
        pushAudit('calendar', 'Xóa ca', batchId, null, input.reason)
        touchRevision()
        notify()
      }
      return ok(summarizeBulkResult(batchId, mode, results, rolledBack, 'Xóa nhiều ca'), snapshot.revision)
    },

    async bulkRegistrationLock(input) {
      if (!buildCapabilitiesForRole(snapshot.role).canManage) {
        return fail('PERMISSION_DENIED', 'Không có quyền khóa/mở đăng ký.')
      }
      const mode: V40BulkTransactionMode = input.transactionMode ?? 'partial'
      const backupShifts = structuredClone(snapshot.shifts)
      const results: V40BulkItemResult[] = []

      for (let i = 0; i < input.items.length; i++) {
        const item = input.items[i]
        const s = snapshot.shifts.find(x => x.id === item.shiftId && !x.archived)
        if (!s) {
          results.push({ entityId: item.shiftId, index: i, status: 'failed', errorCode: 'NOT_FOUND', errorMessage: 'Không tìm thấy ca.' })
          continue
        }
        if (s.version !== item.expectedVersion) {
          results.push({ entityId: item.shiftId, index: i, status: 'failed', errorCode: 'STALE_DATA', errorMessage: 'Ca đã đổi version.' })
          continue
        }
        if (s.status !== 'planned') {
          results.push({
            entityId: item.shiftId,
            index: i,
            status: 'failed',
            errorCode: 'CONFLICT',
            errorMessage: 'Chỉ ca ở trạng thái Đã lên lịch mới đổi được trạng thái đăng ký.',
          })
          continue
        }
        s.registrationOpen = input.open
        s.version += 1
        results.push({ entityId: s.id, index: i, status: 'succeeded', version: s.version })
      }

      const rolledBack = mode === 'atomic' && results.some(r => r.status === 'failed')
      const batchId = nextId('LOCK')
      if (rolledBack) {
        snapshot.shifts = backupShifts
      } else {
        pushAudit('calendar', input.open ? 'Mở đăng ký hàng loạt' : 'Khóa đăng ký hàng loạt', batchId, null, null)
        touchRevision()
        notify()
      }
      return ok(
        summarizeBulkResult(batchId, mode, results, rolledBack, input.open ? 'Mở đăng ký' : 'Khóa đăng ký'),
        snapshot.revision,
      )
    },

    async listRegistrations(shiftId) {
      const list = shiftId ? snapshot.registrations.filter(r => r.shiftId === shiftId) : snapshot.registrations
      return ok(structuredClone(list), snapshot.revision)
    },

    async registerForShift(shiftId, role, segmentId) {
      const shift = snapshot.shifts.find(s => s.id === shiftId && !s.archived)
      if (!shift) return fail('NOT_FOUND', 'Không tìm thấy ca.')
      if (!shift.registrationOpen) return fail('CONFLICT', 'Ca đã khóa đăng ký.')
      const account = snapshot.accounts[snapshot.role]
      const duplicate = snapshot.registrations.find(
        r =>
          r.shiftId === shiftId &&
          r.role === role &&
          r.applicantId === account.id &&
          (r.status === 'pending' || r.status === 'approved'),
      )
      if (duplicate) return fail('CONFLICT', 'Bạn đã đăng ký vị trí này.')
      const reg: V40ShiftRegistration = {
        id: nextId('REG'),
        shiftId,
        segmentId: segmentId ?? shift.segments[0]?.id ?? null,
        role,
        roleLabel: role === 'host' ? 'Host' : role === 'support' ? 'Hỗ trợ' : 'Kỹ thuật',
        applicantId: account.id,
        applicantName: account.fullName,
        status: 'pending',
        source: 'self_register',
        createdAtIso: new Date().toISOString(),
        reviewedBy: null,
        reviewedAtIso: null,
        reviewNote: null,
        version: 1,
      }
      snapshot.registrations.unshift(reg)
      pushNotice(['Admin', 'Leader'], `Đăng ký ca mới · ${shift.brandName}`, `${account.fullName} đăng ký ${reg.roleLabel}`, 'staffing', reg.id, 'staffing')
      touchRevision()
      notify()
      return ok(structuredClone(reg), snapshot.revision)
    },

    async reviewRegistration(input) {
      if (!buildCapabilitiesForRole(snapshot.role).canApprove) {
        return fail('PERMISSION_DENIED', 'Không có quyền duyệt đăng ký.')
      }
      const reg = snapshot.registrations.find(r => r.id === input.registrationId)
      if (!reg) return fail('NOT_FOUND', 'Không tìm thấy đơn đăng ký.')
      if (reg.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Đơn đăng ký đã được xử lý bởi phiên khác.', undefined, true)
      }
      reg.status = input.decision
      reg.reviewedBy = snapshot.accounts[snapshot.role].fullName
      reg.reviewedAtIso = new Date().toISOString()
      reg.reviewNote = input.note ?? null
      reg.version += 1

      if (input.decision === 'approved') {
        const shift = snapshot.shifts.find(s => s.id === reg.shiftId)
        if (shift) {
          const targetSeg = shift.segments.find(seg => seg.id === reg.segmentId) ?? shift.segments[0]
          const key = operationalRoleToHtmlRole(reg.role)
          if (targetSeg) {
            if (!targetSeg.assigned[key].includes(reg.applicantName)) {
              targetSeg.assigned[key].push(reg.applicantName)
            }
            if (!targetSeg.assignedStaffIds) targetSeg.assignedStaffIds = { host: [], assist: [], tech: [] }
            if (!targetSeg.assignedStaffIds[key].includes(reg.applicantId)) {
              targetSeg.assignedStaffIds[key].push(reg.applicantId)
            }
          }
          if (!shift.assigned[key].includes(reg.applicantName)) {
            shift.assigned[key].push(reg.applicantName)
          }
          if (!shift.assignedStaffIds) shift.assignedStaffIds = { host: [], assist: [], tech: [] }
          if (!shift.assignedStaffIds[key].includes(reg.applicantId)) {
            shift.assignedStaffIds[key].push(reg.applicantId)
          }
          if (reg.applicantId === snapshot.accounts.Member.id) {
            shift.isMine = true
            shift.hasOwnAssignment = true
          }
          shift.version += 1
        }
      }
      pushNotice(['Member'], input.decision === 'approved' ? 'Đăng ký ca được duyệt' : 'Đăng ký ca chưa được duyệt', input.note || reg.roleLabel, 'mine', reg.shiftId, 'staffing')
      pushAudit('staffing', input.decision === 'approved' ? 'Duyệt đăng ký' : 'Từ chối đăng ký', reg.id, 'pending', input.decision)
      touchRevision()
      notify()
      return ok(structuredClone(reg), snapshot.revision)
    },

    async bulkReviewRegistrations(input) {
      if (!buildCapabilitiesForRole(snapshot.role).canApprove) {
        return fail('PERMISSION_DENIED', 'Không có quyền duyệt đăng ký hàng loạt.')
      }
      const mode: V40BulkTransactionMode = input.transactionMode ?? 'partial'
      const backupRegs = structuredClone(snapshot.registrations)
      const backupShifts = structuredClone(snapshot.shifts)
      const results: V40BulkItemResult[] = []

      for (let i = 0; i < input.items.length; i++) {
        const item = input.items[i]
        const res = await this.reviewRegistration({
          registrationId: item.registrationId,
          decision: input.decision,
          expectedVersion: item.expectedVersion,
          note: input.note,
        })
        if (res.ok) {
          results.push({ entityId: res.data.id, index: i, status: 'succeeded', version: res.data.version })
        } else {
          results.push({
            entityId: item.registrationId,
            index: i,
            status: 'failed',
            errorCode: res.error.code,
            errorMessage: res.error.message,
          })
        }
      }

      const rolledBack = mode === 'atomic' && results.some(r => r.status === 'failed')
      if (rolledBack) {
        snapshot.registrations = backupRegs
        snapshot.shifts = backupShifts
      }
      return ok(summarizeBulkResult(nextId('BULK-REG'), mode, results, rolledBack, 'Duyệt đăng ký'), snapshot.revision)
    },

    async listImportBatches() {
      return ok(structuredClone(snapshot.importBatches), snapshot.revision)
    },

    async commitImportRows(input) {
      if (!buildCapabilitiesForRole(snapshot.role).canImport) {
        return fail('PERMISSION_DENIED', 'Bạn không có quyền import lịch.')
      }
      const mode: V40BulkTransactionMode = input.transactionMode ?? 'partial'
      const batchId = nextId('IMP')
      const backupShifts = structuredClone(snapshot.shifts)
      const results: V40BulkItemResult[] = []

      for (let i = 0; i < input.rows.length; i++) {
        const row = input.rows[i]
        const createdRes = createSingleShiftRecord(row, batchId)
        if (createdRes.ok) {
          createdRes.data.source = input.source === 'google_sheets' ? 'Google Sheets' : 'Import Excel'
          results.push({ entityId: createdRes.data.id, index: i, status: 'succeeded', version: createdRes.data.version })
        } else {
          results.push({
            entityId: null,
            index: i,
            status: 'failed',
            errorCode: createdRes.error.code,
            errorMessage: createdRes.error.message,
          })
        }
      }

      const hasFailure = results.some(r => r.status === 'failed')
      const rolledBack = mode === 'atomic' && hasFailure
      if (rolledBack) {
        snapshot.shifts = backupShifts
      }
      const bulkResult = summarizeBulkResult(batchId, mode, results, rolledBack, 'Import lịch')
      const batch: V40ImportBatch = {
        id: batchId,
        source: input.source,
        sourceName: input.sourceName,
        createdAtIso: new Date().toISOString(),
        status: rolledBack
          ? 'failed'
          : bulkResult.failedCount === 0
            ? 'confirmed'
            : bulkResult.succeededCount > 0
              ? 'partial'
              : 'failed',
        totalRows: input.rows.length,
        validRows: bulkResult.succeededCount,
        invalidRows: bulkResult.failedCount,
        warningRows: 0,
        importedRows: bulkResult.succeededCount,
      }
      snapshot.importBatches.unshift(batch)
      recomputeBrandAndPlatformCounts()
      touchRevision()
      notify()
      return ok({ ...structuredClone(batch), bulkResult }, snapshot.revision)
    },

    async assignStaffToShift(input) {
      if (!buildCapabilitiesForRole(snapshot.role).canAssign) {
        return fail('PERMISSION_DENIED', 'Không có quyền phân bổ nhân sự.')
      }
      const staffMember = snapshot.staff.find(s => s.id === input.staffId)
      if (!staffMember) {
        return fail('NOT_FOUND', `Không tìm thấy nhân sự với staffId=${input.staffId}.`)
      }
      const shift = snapshot.shifts.find(s => s.id === input.shiftId)
      if (!shift) return fail('NOT_FOUND', 'Không tìm thấy ca.')
      if (shift.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Dữ liệu phân bổ ca đã thay đổi bởi phiên khác.', undefined, true)
      }

      const key = operationalRoleToHtmlRole(input.role)
      const segments = input.segmentId ? shift.segments.filter(seg => seg.id === input.segmentId) : shift.segments
      if (segments.length === 0) return fail('NOT_FOUND', 'Không tìm thấy khung giờ của ca.')

      for (const seg of segments) {
        if (!seg.assignedStaffIds) seg.assignedStaffIds = { host: [], assist: [], tech: [] }
        if (!seg.assignedStaffIds[key].includes(staffMember.id)) {
          seg.assignedStaffIds[key].push(staffMember.id)
        }
        if (!seg.assigned[key].includes(staffMember.fullName)) {
          seg.assigned[key].push(staffMember.fullName)
        }
      }
      shift.assigned[key] = [...new Set(shift.segments.flatMap(seg => seg.assigned[key]))]
      shift.assignedStaffIds = {
        host: [...new Set(shift.segments.flatMap(seg => seg.assignedStaffIds?.host ?? []))],
        assist: [...new Set(shift.segments.flatMap(seg => seg.assignedStaffIds?.assist ?? []))],
        tech: [...new Set(shift.segments.flatMap(seg => seg.assignedStaffIds?.tech ?? []))],
      }
      if (staffMember.id === snapshot.accounts.Member.id) {
        shift.isMine = true
        shift.hasOwnAssignment = true
      }
      shift.missingRole = isShiftMissing(shift) ? input.role : null
      shift.version += 1
      pushAudit('staffing', 'Phân bổ nhân sự', shift.id, null, `${staffMember.id} (${staffMember.fullName} · ${input.role})`)
      touchRevision()
      notify()
      return ok(structuredClone(shift), snapshot.revision)
    },

    async unassignStaffFromShift(input) {
      if (!buildCapabilitiesForRole(snapshot.role).canAssign) {
        return fail('PERMISSION_DENIED', 'Không có quyền gỡ phân bổ.')
      }
      const staffMember = snapshot.staff.find(s => s.id === input.staffId)
      if (!staffMember) {
        return fail('NOT_FOUND', `Không tìm thấy nhân sự với staffId=${input.staffId}.`)
      }
      const shift = snapshot.shifts.find(s => s.id === input.shiftId)
      if (!shift) return fail('NOT_FOUND', 'Không tìm thấy ca.')
      if (shift.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Dữ liệu phân bổ ca đã thay đổi bởi phiên khác.', undefined, true)
      }

      const key = operationalRoleToHtmlRole(input.role)
      const segments = input.segmentId ? shift.segments.filter(seg => seg.id === input.segmentId) : shift.segments
      for (const seg of segments) {
        if (seg.assignedStaffIds) {
          seg.assignedStaffIds[key] = seg.assignedStaffIds[key].filter(id => id !== staffMember.id)
        }
        seg.assigned[key] = seg.assigned[key].filter(n => n !== staffMember.fullName)
      }
      shift.assigned[key] = [...new Set(shift.segments.flatMap(seg => seg.assigned[key]))]
      shift.assignedStaffIds = {
        host: [...new Set(shift.segments.flatMap(seg => seg.assignedStaffIds?.host ?? []))],
        assist: [...new Set(shift.segments.flatMap(seg => seg.assignedStaffIds?.assist ?? []))],
        tech: [...new Set(shift.segments.flatMap(seg => seg.assignedStaffIds?.tech ?? []))],
      }
      shift.version += 1
      pushAudit('staffing', 'Gỡ phân bổ nhân sự', shift.id, null, `${staffMember.id} (${input.role})`)
      touchRevision()
      notify()
      return ok(structuredClone(shift), snapshot.revision)
    },

    async bulkAssignStaff(input) {
      if (!buildCapabilitiesForRole(snapshot.role).canAssign) {
        return fail('PERMISSION_DENIED', 'Không có quyền phân bổ hàng loạt.')
      }
      const mode: V40BulkTransactionMode = input.transactionMode ?? 'partial'
      const backupShifts = structuredClone(snapshot.shifts)
      const results: V40BulkItemResult[] = []

      for (let i = 0; i < input.items.length; i++) {
        const item = input.items[i]
        const res = await this.assignStaffToShift(item)
        if (res.ok) {
          results.push({ entityId: res.data.id, index: i, status: 'succeeded', version: res.data.version })
        } else {
          results.push({
            entityId: item.shiftId,
            index: i,
            status: 'failed',
            errorCode: res.error.code,
            errorMessage: res.error.message,
          })
        }
      }

      const rolledBack = mode === 'atomic' && results.some(r => r.status === 'failed')
      if (rolledBack) {
        snapshot.shifts = backupShifts
      }
      return ok(summarizeBulkResult(nextId('BULK-ASN'), mode, results, rolledBack, 'Phân bổ nhân sự'), snapshot.revision)
    },

    async listStudioRooms() {
      return ok(structuredClone(snapshot.studioRooms), snapshot.revision)
    },

    async listStudioBookings(filters = {}) {
      const list = snapshot.studioBookings.filter(
        b => (!filters.date || b.date === filters.date) && (!filters.roomId || b.roomId === filters.roomId),
      )
      return ok(structuredClone(list), snapshot.revision)
    },

    async upsertStudioBooking(input) {
      if (!buildCapabilitiesForRole(snapshot.role).canManage) {
        return fail('PERMISSION_DENIED', 'Không có quyền điều phối Studio.')
      }
      const conflict = snapshot.studioBookings.find(
        b =>
          b.id !== input.id &&
          b.status !== 'cancelled' &&
          b.roomId === input.roomId &&
          b.date === input.date &&
          b.startMinute < input.endMinute &&
          b.endMinute > input.startMinute,
      )
      if (conflict) {
        return fail('CONFLICT', `Trùng lịch phòng ${conflict.roomName} với booking ${conflict.id}.`)
      }
      if (input.id) {
        const existing = snapshot.studioBookings.find(b => b.id === input.id)
        if (!existing) return fail('NOT_FOUND', 'Không tìm thấy booking.')
        if (existing.version !== input.expectedVersion) {
          return fail('STALE_DATA', 'Booking đã bị thay đổi bởi phiên khác.', undefined, true)
        }
        Object.assign(existing, {
          roomId: input.roomId,
          roomName: input.roomName,
          shiftId: input.shiftId,
          brandName: input.brandName,
          date: input.date,
          startMinute: input.startMinute,
          endMinute: input.endMinute,
          status: input.status,
          notes: input.notes,
          version: existing.version + 1,
        })
        touchRevision()
        notify()
        return ok(structuredClone(existing), snapshot.revision)
      }
      const created: V40StudioBooking = {
        id: nextId('BK'),
        roomId: input.roomId,
        roomName: input.roomName,
        shiftId: input.shiftId,
        brandName: input.brandName,
        date: input.date,
        startMinute: input.startMinute,
        endMinute: input.endMinute,
        status: input.status,
        notes: input.notes,
        version: 1,
      }
      snapshot.studioBookings.push(created)
      touchRevision()
      notify()
      return ok(structuredClone(created), snapshot.revision)
    },

    async cancelStudioBooking(input) {
      if (!buildCapabilitiesForRole(snapshot.role).canManage) {
        return fail('PERMISSION_DENIED', 'Không có quyền hủy booking.')
      }
      const existing = snapshot.studioBookings.find(b => b.id === input.bookingId)
      if (!existing) return fail('NOT_FOUND', 'Không tìm thấy booking.')
      if (existing.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Booking đã thay đổi trước khi hủy.', undefined, true)
      }
      existing.status = 'cancelled'
      existing.version += 1
      touchRevision()
      notify()
      return ok(
        { id: input.bookingId, revision: snapshot.revision, affectedIds: [input.bookingId], message: 'Đã hủy đặt phòng.' },
        snapshot.revision,
      )
    },

    async listSwapRequests() {
      return ok(structuredClone(snapshot.swaps), snapshot.revision)
    },

    async createSwapRequest(input) {
      if (!input.reason.trim()) {
        return fail('VALIDATION_ERROR', 'Cần nhập lý do đổi ca.', { reason: 'Bắt buộc nhập lý do.' })
      }
      const targetMember = input.targetStaffId
        ? snapshot.staff.find(s => s.id === input.targetStaffId)
        : null
      if (input.targetStaffId && !targetMember) {
        return fail('NOT_FOUND', `Không tìm thấy nhân sự nhận ca (${input.targetStaffId}).`)
      }
      const requester = snapshot.accounts[snapshot.role]
      const created: V40SwapRequest = {
        id: nextId('DC'),
        kind: input.kind,
        sourceShiftId: input.sourceShiftId,
        targetShiftId: input.targetShiftId ?? null,
        sourceSegmentId: input.sourceSegmentId ?? null,
        targetSegmentId: input.targetSegmentId ?? null,
        role: input.role,
        requesterId: requester.id,
        requesterName: requester.fullName,
        targetStaffId: targetMember?.id ?? null,
        targetStaffName: targetMember?.fullName ?? null,
        status: targetMember ? 'pending_target' : 'pending_approval',
        reason: input.reason.trim(),
        handoverNote: input.handoverNote.trim(),
        createdAtIso: new Date().toISOString(),
        expiresAtIso: new Date(Date.now() + 86400_000).toISOString(),
        conflictWarning: null,
        version: 1,
      }
      snapshot.swaps.unshift(created)
      pushNotice(['Admin', 'Leader'], 'Yêu cầu PASS / đổi ca mới', `${created.requesterName}: ${created.reason}`, 'swaps', created.id, 'staffing')
      touchRevision()
      notify()
      return ok(structuredClone(created), snapshot.revision)
    },

    async transitionSwapRequest(input) {
      const swap = snapshot.swaps.find(x => x.id === input.swapId)
      if (!swap) return fail('NOT_FOUND', 'Không tìm thấy yêu cầu đổi ca.')
      if (swap.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Yêu cầu đổi ca đã được cập nhật bởi phiên khác.', undefined, true)
      }
      if ((input.action === 'approve' || input.action === 'reject_manager') && !buildCapabilitiesForRole(snapshot.role).canApprove) {
        return fail('PERMISSION_DENIED', 'Chỉ Leader hoặc Admin mới có quyền duyệt đổi ca.')
      }
      const nextMap: Record<typeof input.action, V40SwapRequest['status']> = {
        accept: 'pending_approval',
        reject_target: 'rejected_target',
        withdraw: 'withdrawn',
        approve: 'approved',
        reject_manager: 'rejected_manager',
      }
      const prevStatus = swap.status
      swap.status = nextMap[input.action]
      if (input.note) swap.handoverNote = input.note
      swap.version += 1

      if (input.action === 'approve' && swap.targetStaffId) {
        const shift = snapshot.shifts.find(s => s.id === swap.sourceShiftId)
        if (shift) {
          await this.assignStaffToShift({
            shiftId: swap.sourceShiftId,
            segmentId: swap.sourceSegmentId,
            role: swap.role,
            staffId: swap.targetStaffId,
            staffName: swap.targetStaffName ?? undefined,
            expectedVersion: shift.version,
          })
        }
      }
      pushAudit('swaps', `Đổi ca: ${input.action}`, swap.id, prevStatus, swap.status)
      touchRevision()
      notify()
      return ok(structuredClone(swap), snapshot.revision)
    },

    async listLiveEvents(shiftId) {
      const list = shiftId ? snapshot.liveEvents.filter(e => e.shiftId === shiftId) : snapshot.liveEvents
      return ok(structuredClone(list), snapshot.revision)
    },

    async transitionLiveStatus(input) {
      const shift = snapshot.shifts.find(s => s.id === input.shiftId)
      if (!shift) return fail('NOT_FOUND', 'Không tìm thấy ca.')
      if (shift.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Trạng thái ca đã thay đổi trước khi cập nhật.', undefined, true)
      }
      const prev = shift.status
      shift.statusOverride = input.nextStatus
      shift.status = input.nextStatus
      shift.version += 1
      snapshot.liveEvents.unshift({
        id: nextId('LIV'),
        shiftId: input.shiftId,
        minute: snapshot.asOfMinutes,
        kind: 'status_change',
        actorName: snapshot.accounts[snapshot.role].fullName,
        summary: `Chuyển trạng thái ${prev} -> ${input.nextStatus}${input.note ? ` · ${input.note}` : ''}`,
      })
      touchRevision()
      notify()
      return ok(structuredClone(shift), snapshot.revision)
    },

    async appendLiveNote(shiftId, summary, kind = 'note') {
      const item: V40LiveSessionEvent = {
        id: nextId('LIV'),
        shiftId,
        minute: snapshot.asOfMinutes,
        kind,
        actorName: snapshot.accounts[snapshot.role].fullName,
        summary,
      }
      snapshot.liveEvents.unshift(item)
      touchRevision()
      notify()
      return ok(structuredClone(item), snapshot.revision)
    },

    async listAttendance(shiftId) {
      const list = shiftId ? snapshot.attendance.filter(a => a.shiftId === shiftId) : snapshot.attendance
      return ok(structuredClone(list), snapshot.revision)
    },

    async recordAttendanceAction(input) {
      let rec = snapshot.attendance.find(
        a => a.shiftId === input.shiftId && (!input.staffId || a.staffId === input.staffId),
      )
      if (rec && input.expectedVersion !== undefined && rec.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Bản ghi chấm công đã được cập nhật bởi phiên khác.', undefined, true)
      }
      if (!rec) {
        const account = snapshot.accounts[snapshot.role]
        const targetStaff = input.staffId ? snapshot.staff.find(s => s.id === input.staffId) : null
        rec = {
          id: `ATT-${input.shiftId}`,
          shiftId: input.shiftId,
          staffId: targetStaff?.id ?? account.id,
          staffName: targetStaff?.fullName ?? account.fullName,
          role: 'host',
          status: 'ready',
          checkInMinute: null,
          checkOutMinute: null,
          photoState: 'none',
          photoUrl: null,
          notes: '',
          isOutsideWindow: false,
          version: 1,
        }
        snapshot.attendance.unshift(rec)
      } else {
        rec.version += 1
      }
      if (input.action === 'check_in') {
        rec.status = 'in'
        rec.checkInMinute = input.minute ?? snapshot.asOfMinutes
      } else if (input.action === 'check_out') {
        rec.status = 'out'
        rec.checkOutMinute = input.minute ?? snapshot.asOfMinutes
      } else if (input.action === 'upload_photo') {
        rec.photoState = 'pending'
        rec.photoUrl = input.photoUrl ?? 'demo-local://photo-proof.jpg'
      } else if (input.action === 'verify_photo') {
        if (!buildCapabilitiesForRole(snapshot.role).canApprove) {
          return fail('PERMISSION_DENIED', 'Không có quyền duyệt ảnh chấm công.')
        }
        rec.photoState = 'verified'
      } else if (input.action === 'request_correction') {
        rec.photoState = 'correction_requested'
      }
      if (input.notes !== undefined) rec.notes = input.notes
      touchRevision()
      notify()
      return ok(structuredClone(rec), snapshot.revision)
    },

    async updateAttendanceStatus(input) {
      const rec = snapshot.attendance.find(a => a.shiftId === input.shiftId)
      if (!rec) return fail('NOT_FOUND', 'Không tìm thấy bản ghi chấm công.')
      if (rec.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Trạng thái chấm công đã được cập nhật bởi phiên khác.', undefined, true)
      }
      rec.status = input.status
      rec.version += 1
      touchRevision()
      notify()
      return ok(structuredClone(rec), snapshot.revision)
    },

    async listReports() {
      return ok(structuredClone(snapshot.reports), snapshot.revision)
    },

    async saveReportDraft(input) {
      let report = snapshot.reports.find(r => r.shiftId === input.shiftId)
      const shift = snapshot.shifts.find(s => s.id === input.shiftId)
      if (!report && !shift) return fail('NOT_FOUND', 'Không tìm thấy ca báo cáo.')
      if (report && input.expectedVersion !== undefined && report.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Báo cáo đã có phiên bản mới hơn.', undefined, true)
      }
      if (!report && shift) {
        report = {
          id: `RPT-${shift.id}`,
          shiftId: shift.id,
          brandName: shift.brandName,
          platformName: shift.platformName,
          date: shift.date,
          status: 'draft',
          gmvVnd: 0,
          ordersCount: 0,
          viewsCount: 0,
          requiredFieldsCompleted: 0,
          requiredFieldsTotal: 6,
          ocrPendingCount: 0,
          hasDashboardProof: false,
          excelExportState: 'none',
          revision: 1,
          version: 1,
          assigneeName: snapshot.accounts[snapshot.role].fullName,
          issues: [],
        }
        snapshot.reports.unshift(report)
      }
      if (report) {
        Object.assign(report, input.patch)
        report.revision += 1
        report.version = report.revision
        touchRevision()
        notify()
        return ok(structuredClone(report), snapshot.revision)
      }
      return fail('UNKNOWN_ERROR', 'Không thể lưu báo cáo.')
    },

    async listProductSkus() {
      const scoped =
        snapshot.role === 'Admin'
          ? snapshot.skus
          : snapshot.role === 'Leader'
            ? snapshot.skus.filter(k => (V40_LEADER_SCOPED_BRANDS as readonly string[]).includes(k.brandName))
            : snapshot.skus.filter(
                k =>
                  (V40_LEADER_SCOPED_BRANDS as readonly string[]).includes(k.brandName) &&
                  k.status === 'active',
              )
      return ok(structuredClone(scoped), snapshot.revision)
    },

    async upsertProductSku(input) {
      if (!buildCapabilitiesForRole(snapshot.role).canManage) {
        return fail('PERMISSION_DENIED', 'Không có quyền chỉnh sửa SKU.')
      }
      if (input.id) {
        const existing = snapshot.skus.find(k => k.id === input.id)
        if (!existing) return fail('NOT_FOUND', 'Không tìm thấy SKU.')
        Object.assign(existing, input, { publishProfileVersion: existing.publishProfileVersion + 1 })
        recomputeBrandAndPlatformCounts()
        touchRevision()
        notify()
        return ok(structuredClone(existing), snapshot.revision)
      }
      const created: V40ProductSku = { ...input, id: nextId('SKU'), publishProfileVersion: 1 }
      snapshot.skus.unshift(created)
      recomputeBrandAndPlatformCounts()
      touchRevision()
      notify()
      return ok(structuredClone(created), snapshot.revision)
    },

    async listWorkforceIncidents() {
      return ok(structuredClone(snapshot.workforceIncidents), snapshot.revision)
    },

    async reviewWorkforceIncident(id, decision) {
      if (!buildCapabilitiesForRole(snapshot.role).canApprove) {
        return fail('PERMISSION_DENIED', 'Không có quyền xét duyệt sự cố nhân sự.')
      }
      const inc = snapshot.workforceIncidents.find(i => i.id === id)
      if (!inc) return fail('NOT_FOUND', 'Không tìm thấy sự cố.')
      if (decision.state) inc.state = decision.state
      if (decision.photoReviewState) inc.photoReviewState = decision.photoReviewState
      touchRevision()
      notify()
      return ok(structuredClone(inc), snapshot.revision)
    },

    async listDataQualityChecks() {
      return ok(structuredClone(snapshot.dataQualityChecks), snapshot.revision)
    },

    async resolveDataQualityCheck(id) {
      const item = snapshot.dataQualityChecks.find(c => c.id === id)
      if (!item) return fail('NOT_FOUND', 'Không tìm thấy hạng mục kiểm tra.')
      item.status = 'good'
      item.affectedCount = 0
      touchRevision()
      notify()
      return ok(structuredClone(item), snapshot.revision)
    },

    async listStaff() {
      return ok(structuredClone(snapshot.staff), snapshot.revision)
    },

    async updateStaffRole(staffId, patch) {
      if (snapshot.role !== 'Admin') {
        return fail('PERMISSION_DENIED', 'Chỉ Admin có quyền thay đổi phân quyền nhân sự.')
      }
      const member = snapshot.staff.find(s => s.id === staffId)
      if (!member) return fail('NOT_FOUND', 'Không tìm thấy nhân sự.')
      Object.assign(member, patch)
      pushAudit('staff', 'Cập nhật phân quyền', member.id, null, `${member.role}`)
      touchRevision()
      notify()
      return ok(structuredClone(member), snapshot.revision)
    },

    async listPayrollPeriods() {
      return ok(structuredClone(snapshot.payrollPeriods), snapshot.revision)
    },

    async listPayrollLines(periodId) {
      const list = periodId ? snapshot.payrollLines.filter(l => l.periodId === periodId) : snapshot.payrollLines
      if (snapshot.role === 'Member') {
        const meId = snapshot.accounts.Member.id
        return ok(structuredClone(list.filter(l => l.staffId === meId)), snapshot.revision)
      }
      return ok(structuredClone(list), snapshot.revision)
    },

    async togglePayrollPeriodLock(input) {
      if (snapshot.role !== 'Admin') {
        return fail('PERMISSION_DENIED', 'Chỉ Admin được khóa/mở kỳ lương.')
      }
      const period = snapshot.payrollPeriods.find(p => p.id === input.periodId)
      if (!period) return fail('NOT_FOUND', 'Không tìm thấy kỳ lương.')
      if (period.version !== input.expectedVersion) {
        return fail('STALE_DATA', 'Kỳ lương đã được cập nhật trước đó.', undefined, true)
      }
      period.status = input.lock ? 'locked' : 'open'
      period.revision += 1
      period.version = period.revision
      touchRevision()
      notify()
      return ok(structuredClone(period), snapshot.revision)
    },

    async listBrands() {
      return ok(structuredClone(snapshot.brands), snapshot.revision)
    },

    async upsertBrand(input) {
      if (snapshot.role !== 'Admin') return fail('PERMISSION_DENIED', 'Chỉ Admin quản lý thương hiệu.')
      if (input.id) {
        const b = snapshot.brands.find(x => x.id === input.id)
        if (!b) return fail('NOT_FOUND', 'Không tìm thấy thương hiệu.')
        Object.assign(b, input)
        touchRevision()
        notify()
        return ok(structuredClone(b), snapshot.revision)
      }
      const created: V40Brand = {
        ...input,
        id: nextId('BRD'),
        linkedShiftsCount: 0,
        linkedCampaignsCount: 0,
        linkedSkusCount: 0,
      }
      snapshot.brands.push(created)
      touchRevision()
      notify()
      return ok(structuredClone(created), snapshot.revision)
    },

    async listPlatforms() {
      return ok(structuredClone(snapshot.platforms), snapshot.revision)
    },

    async upsertPlatform(input) {
      if (snapshot.role !== 'Admin') return fail('PERMISSION_DENIED', 'Chỉ Admin quản lý nền tảng.')
      if (input.id) {
        const p = snapshot.platforms.find(x => x.id === input.id)
        if (!p) return fail('NOT_FOUND', 'Không tìm thấy nền tảng.')
        Object.assign(p, input)
        touchRevision()
        notify()
        return ok(structuredClone(p), snapshot.revision)
      }
      const created: V40Platform = { ...input, id: nextId('PLT'), linkedShiftsCount: 0 }
      snapshot.platforms.push(created)
      touchRevision()
      notify()
      return ok(structuredClone(created), snapshot.revision)
    },

    async listCampaigns() {
      return ok(structuredClone(snapshot.campaigns), snapshot.revision)
    },

    async upsertCampaign(input) {
      if (!buildCapabilitiesForRole(snapshot.role).canManage) {
        return fail('PERMISSION_DENIED', 'Không có quyền quản lý chiến dịch.')
      }
      if (input.id) {
        const c = snapshot.campaigns.find(x => x.id === input.id)
        if (!c) return fail('NOT_FOUND', 'Không tìm thấy chiến dịch.')
        Object.assign(c, input)
        touchRevision()
        notify()
        return ok(structuredClone(c), snapshot.revision)
      }
      const created: V40Campaign = { ...input, id: nextId('CMP') }
      snapshot.campaigns.unshift(created)
      recomputeBrandAndPlatformCounts()
      touchRevision()
      notify()
      return ok(structuredClone(created), snapshot.revision)
    },

    async listAuditLogs() {
      return ok(structuredClone(snapshot.auditLogs), snapshot.revision)
    },

    async listRules() {
      return ok(structuredClone(snapshot.rules), snapshot.revision)
    },

    async toggleRule(ruleId, enabled, thresholdValue) {
      if (!buildCapabilitiesForRole(snapshot.role).canManage) {
        return fail('PERMISSION_DENIED', 'Không có quyền chỉnh quy tắc.')
      }
      const r = snapshot.rules.find(x => x.id === ruleId)
      if (!r) return fail('NOT_FOUND', 'Không tìm thấy quy tắc.')
      r.enabled = enabled
      if (thresholdValue !== undefined) r.thresholdValue = thresholdValue
      r.version += 1
      touchRevision()
      notify()
      return ok(structuredClone(r), snapshot.revision)
    },

    async listMaintenanceItems() {
      return ok(structuredClone(snapshot.maintenance), snapshot.revision)
    },

    async toggleMaintenanceLock(itemId, active) {
      if (snapshot.role !== 'Admin') return fail('PERMISSION_DENIED', 'Chỉ Admin bật/tắt khóa bảo trì.')
      const m = snapshot.maintenance.find(x => x.id === itemId)
      if (!m) return fail('NOT_FOUND', 'Không tìm thấy lịch bảo trì.')
      m.active = active
      touchRevision()
      notify()
      return ok(structuredClone(m), snapshot.revision)
    },
  }
}
