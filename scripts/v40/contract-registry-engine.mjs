import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { extractTypeScriptContractSchemas } from './ts-contract-hasher.mjs'

export const CONTRACT_VERSION = '1.1.0-provisional'

export const VALID_COMPATIBILITY_STATUSES = [
  'PROVISIONAL',
  'FRONTEND_READY',
  'BACKEND_READY',
  'PENDING_REVIEW',
  'ALIGNED',
  'CONTRACT_MISMATCH',
  'BACKEND_GAP',
  'FRONTEND_GAP',
  'OWNER_DECISION_REQUIRED',
  'BLOCKED',
]

export function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(v => canonicalJson(v)).join(',')}]`
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function computeSchemaHash(definition, tsSchemas = null) {
  const methodAstSchemas = {}
  if (tsSchemas && tsSchemas.methods) {
    for (const methodName of [...(definition.dataSourceMethods || [])].sort()) {
      if (tsSchemas.methods[methodName]) {
        methodAstSchemas[methodName] = tsSchemas.methods[methodName]
      }
    }
  }
  const payload = {
    contractId: definition.contractId,
    module: definition.module,
    version: definition.version,
    sourcePath: definition.sourcePath,
    dataSourceMethods: [...(definition.dataSourceMethods || [])].sort(),
    requiredFields: [...(definition.requiredFields || [])].sort(),
    permissionCapabilities: [...(definition.permissionCapabilities || [])].sort(),
    validationRules: [...(definition.validationRules || [])].sort(),
    errorCodes: [...(definition.errorCodes || [])].sort(),
    subContracts: [...(definition.subContracts || [])].sort(),
    methodAstSchemas,
    sharedEnvelopes: tsSchemas?.sharedEnvelopes || {},
  }
  return createHash('sha256').update(canonicalJson(payload)).digest('hex')
}

export function buildModuleDefinitions(actionRegistry, options = {}) {
  const actionsByContract = new Map()
  for (const act of actionRegistry?.actions || []) {
    if (!actionsByContract.has(act.contractId)) actionsByContract.set(act.contractId, [])
    actionsByContract.get(act.contractId).push(act.actionId)
  }
  const tsSchemas =
    options.tsSchemas !== undefined
      ? options.tsSchemas
      : extractTypeScriptContractSchemas({ repoRoot: options.repoRoot || process.cwd() })

  const baseSpecs = [
    {
      contractId: 'V40-MOD-00',
      module: 'App Shell & Navigation',
      route: '/ (App Shell)',
      group: 'Core',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['getSession', 'resolveScreenCapabilities', 'getSettings', 'setUiPreferences', 'listNotifications', 'markAllNotificationsRead', 'listTasks', 'listAllScopedShifts'],
      requiredFields: ['session.id', 'session.role', 'session.capabilities', 'settings.language', 'settings.density'],
      permissionCapabilities: ['canView'],
      validationRules: ['language in [vi, en]', 'density in [compact, standard, comfortable]', 'role in [Admin, Leader, Member]'],
      errorCodes: ['VALIDATION_ERROR', 'PERMISSION_DENIED'],
      subContracts: ['SHELL.SESSION', 'SHELL.SEARCH', 'SHELL.PREFS', 'DEMO_CONTROLS.SWITCH_ROLE', 'DEMO_CONTROLS.RESET'],
      initialGaps: ['GAP-00: Demo-only switchRole/resetDemo isolated in V40DemoControls; RealAdapter reads auth session'],
    },
    {
      contractId: 'V40-MOD-01',
      module: '01. Tổng quan',
      route: '/',
      group: 'Nhóm A',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['getDashboardSummary', 'listTasks', 'toggleTaskDone', 'listAllScopedShifts', 'listNotifications'],
      requiredFields: ['totalShiftsToday', 'liveNowCount', 'shortageShiftsCount', 'pendingRegistrationsCount', 'pendingReportsCount', 'demoDay', 'asOfMinutes'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['tasks scoped to active role/member'],
      errorCodes: ['NOT_FOUND', 'PERMISSION_DENIED'],
      subContracts: ['DASHBOARD.SUMMARY', 'DASHBOARD.TASKS', 'DASHBOARD.TOGGLE_TASK'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-02',
      module: '02. Hồ sơ cá nhân',
      route: '/profile',
      group: 'Nhóm A',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['getSession', 'updateOwnProfile', 'getSettings', 'updateSettings', 'listAllScopedShifts', 'listAttendance'],
      requiredFields: ['id', 'displayName', 'email', 'role', 'operationalRoles', 'scopedBrands', 'status'],
      permissionCapabilities: ['canView', 'canEdit'],
      validationRules: ['displayName non-empty', 'no privilege escalation from profile UI'],
      errorCodes: ['VALIDATION_ERROR', 'PERMISSION_DENIED'],
      subContracts: ['PROFILE.READ', 'PROFILE.UPDATE_OWN', 'PROFILE.AVATAR', 'PROFILE.PREFS'],
      initialGaps: ['GAP-06: Verify backend parity for avatar & personal preferences'],
    },
    {
      contractId: 'V40-MOD-03',
      module: '03. Thông báo',
      route: '/notifications',
      group: 'Nhóm A',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listNotifications', 'markNotificationRead', 'markAllNotificationsRead', 'listMaintenanceItems'],
      requiredFields: ['id', 'group', 'title', 'body', 'createdAtIso', 'read', 'targetScreen'],
      permissionCapabilities: ['canView'],
      validationRules: ['id required on markNotificationRead'],
      errorCodes: ['NOT_FOUND'],
      subContracts: ['NOTIFICATIONS.LIST', 'NOTIFICATIONS.MARK_READ', 'NOTIFICATIONS.MARK_ALL_READ'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-04',
      module: '04. Lịch',
      route: '/calendar',
      group: 'Nhóm B1',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listShifts', 'listAllScopedShifts', 'getShiftById', 'createShift', 'previewRecurringShifts', 'createRecurringShifts', 'updateShift', 'bulkDeleteShifts', 'bulkRegistrationLock', 'listImportBatches', 'commitImportRows'],
      requiredFields: ['id', 'date', 'startMinute', 'endMinute', 'brandName', 'platformName', 'status', 'version', 'segments'],
      permissionCapabilities: ['canView', 'canCreate', 'canEdit', 'canDelete', 'canManage', 'canImport', 'canExport'],
      validationRules: ['date required', 'start != end', 'expectedVersion required on update/bulkDelete/bulkLock'],
      errorCodes: ['VALIDATION_ERROR', 'PERMISSION_DENIED', 'NOT_FOUND', 'CONFLICT', 'STALE_DATA', 'DUPLICATE_SUBMISSION', 'MAINTENANCE_LOCKED'],
      subContracts: ['CALENDAR.LIST_PAGE', 'CALENDAR.CREATE_SHIFT', 'CALENDAR.CREATE_RECURRING', 'CALENDAR.UPDATE_SHIFT', 'CALENDAR.BULK_DELETE', 'CALENDAR.BULK_LOCK', 'CALENDAR.IMPORT'],
      initialGaps: ['GAP-01: createRecurringShifts batch RPC', 'GAP-02: bulkRegistrationLock batch RPC', 'GAP-03: Server-side shortage/multi filter'],
    },
    {
      contractId: 'V40-MOD-05',
      module: '05. Ca trực',
      route: '/shifts',
      group: 'Nhóm B1',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listShifts', 'listAllScopedShifts', 'getShiftById', 'createShift', 'updateShift', 'bulkDeleteShifts', 'bulkRegistrationLock'],
      requiredFields: ['id', 'date', 'brandName', 'platformName', 'status', 'version', 'req', 'assigned', 'assignedStaffIds', 'segments'],
      permissionCapabilities: ['canView', 'canCreate', 'canEdit', 'canDelete', 'canManage', 'canExport'],
      validationRules: ['expectedVersion enforced on mutation'],
      errorCodes: ['VALIDATION_ERROR', 'PERMISSION_DENIED', 'NOT_FOUND', 'STALE_DATA', 'MAINTENANCE_LOCKED'],
      subContracts: ['SHIFTS.LIST', 'SHIFTS.DETAIL', 'SHIFTS.UPDATE', 'SHIFTS.DELETE'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-06',
      module: '06. Ca đang mở',
      route: '/calendar?tab=open',
      group: 'Nhóm B1',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listShifts', 'listAllScopedShifts', 'registerForShift'],
      requiredFields: ['id', 'registrationOpen', 'missingRole', 'segments'],
      permissionCapabilities: ['canView'],
      validationRules: ['registrationOpen === true before self-register'],
      errorCodes: ['NOT_FOUND', 'CONFLICT'],
      subContracts: ['OPEN_SHIFTS.LIST', 'OPEN_SHIFTS.REGISTER'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-07',
      module: '07. Lịch trình của tôi',
      route: '/calendar?tab=mine',
      group: 'Nhóm B1',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listShifts', 'listAllScopedShifts', 'listRegistrations'],
      requiredFields: ['id', 'isMine', 'hasOwnAssignment', 'segments'],
      permissionCapabilities: ['canView'],
      validationRules: ['scoped to current business user'],
      errorCodes: ['PERMISSION_DENIED'],
      subContracts: ['MY_SCHEDULE.LIST', 'MY_SCHEDULE.REGISTRATIONS'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-08',
      module: '08. Đăng ký ca',
      route: '/staffing?tab=registration',
      group: 'Nhóm B1',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listRegistrations', 'registerForShift', 'reviewRegistration', 'bulkReviewRegistrations'],
      requiredFields: ['id', 'shiftId', 'segmentId', 'role', 'applicantId', 'status', 'version'],
      permissionCapabilities: ['canView', 'canApprove', 'canReject'],
      validationRules: ['no duplicate pending/approved registration', 'expectedVersion required on review'],
      errorCodes: ['NOT_FOUND', 'CONFLICT', 'PERMISSION_DENIED', 'STALE_DATA'],
      subContracts: ['REGISTRATION.LIST', 'REGISTRATION.APPLY', 'REGISTRATION.REVIEW', 'REGISTRATION.BULK_REVIEW'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-09',
      module: '09. Điều phối ca',
      route: '/staffing',
      group: 'Nhóm B2',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listAllScopedShifts', 'listStaff', 'assignStaffToShift', 'unassignStaffFromShift', 'bulkAssignStaff', 'reviewRegistration', 'bulkReviewRegistrations'],
      requiredFields: ['shiftId', 'segmentId', 'role', 'staffId', 'expectedVersion'],
      permissionCapabilities: ['canView', 'canAssign', 'canApprove', 'canReject'],
      validationRules: ['staffId lookup mandatory (never lookup by staffName)', 'role mapped via roles.ts', 'expectedVersion mandatory'],
      errorCodes: ['NOT_FOUND', 'PERMISSION_DENIED', 'STALE_DATA', 'CONFLICT'],
      subContracts: ['STAFFING.ASSIGN_BY_ID', 'STAFFING.UNASSIGN_BY_ID', 'STAFFING.BULK_ASSIGN', 'STAFFING.REVIEW'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-10',
      module: '10. Điều phối Studio',
      route: '/resources',
      group: 'Nhóm B2',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listStudioRooms', 'listStudioBookings', 'upsertStudioBooking', 'cancelStudioBooking'],
      requiredFields: ['id', 'roomId', 'date', 'startMinute', 'endMinute', 'status', 'version'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['prevent room/time overlap (CONFLICT)', 'expectedVersion mandatory on update & cancel'],
      errorCodes: ['PERMISSION_DENIED', 'NOT_FOUND', 'CONFLICT', 'STALE_DATA'],
      subContracts: ['STUDIO.ROOMS', 'STUDIO.BOOKINGS_LIST', 'STUDIO.UPSERT_BOOKING', 'STUDIO.CANCEL_BOOKING'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-11',
      module: '11. Đổi ca',
      route: '/swaps',
      group: 'Nhóm B2',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listSwapRequests', 'createSwapRequest', 'transitionSwapRequest', 'listStaff'],
      requiredFields: ['id', 'kind', 'sourceShiftId', 'targetShiftId', 'sourceSegmentId', 'targetSegmentId', 'role', 'requesterId', 'targetStaffId', 'status', 'reason', 'handoverNote', 'version'],
      permissionCapabilities: ['canView', 'canApprove', 'canReject'],
      validationRules: ['targetStaffId validated against staff directory (never targetStaffName alone)', 'expectedVersion mandatory on transition'],
      errorCodes: ['VALIDATION_ERROR', 'NOT_FOUND', 'PERMISSION_DENIED', 'STALE_DATA'],
      subContracts: ['SWAPS.LIST', 'SWAPS.CREATE', 'SWAPS.TRANSITION'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-12',
      module: '12. Trực tiếp',
      route: '/live',
      group: 'Nhóm B2',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listAllScopedShifts', 'listLiveEvents', 'transitionLiveStatus', 'appendLiveNote'],
      requiredFields: ['id', 'shiftId', 'minute', 'kind', 'summary', 'expectedVersion'],
      permissionCapabilities: ['canView', 'canEdit', 'canManage'],
      validationRules: ['expectedVersion mandatory on transitionLiveStatus'],
      errorCodes: ['NOT_FOUND', 'STALE_DATA', 'PERMISSION_DENIED'],
      subContracts: ['LIVE.EVENTS', 'LIVE.TRANSITION_STATUS', 'LIVE.APPEND_NOTE'],
      initialGaps: ['GAP-05: Real-time live incident/rotator event stream endpoint'],
    },
    {
      contractId: 'V40-MOD-13',
      module: '13. Chấm công',
      route: '/calendar?tab=attendance',
      group: 'Nhóm B2',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listAttendance', 'recordAttendanceAction', 'updateAttendanceStatus'],
      requiredFields: ['id', 'shiftId', 'staffId', 'role', 'status', 'checkInMinute', 'checkOutMinute', 'photoState', 'isOutsideWindow', 'version'],
      permissionCapabilities: ['canView', 'canApprove'],
      validationRules: ['event status independent of photo verification state', 'expectedVersion on updateAttendanceStatus'],
      errorCodes: ['NOT_FOUND', 'PERMISSION_DENIED', 'STALE_DATA'],
      subContracts: ['ATTENDANCE.LIST', 'ATTENDANCE.ACTION', 'ATTENDANCE.UPDATE_STATUS'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-14',
      module: '14. Báo cáo',
      route: '/reports',
      group: 'Nhóm C',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listReports', 'saveReportDraft'],
      requiredFields: ['id', 'shiftId', 'status', 'gmvVnd', 'ordersCount', 'viewsCount', 'revision', 'version'],
      permissionCapabilities: ['canView', 'canEdit', 'canApprove', 'canExport'],
      validationRules: ['expectedVersion / revision check on save'],
      errorCodes: ['NOT_FOUND', 'STALE_DATA', 'VALIDATION_ERROR'],
      subContracts: ['REPORTS.LIST', 'REPORTS.SAVE_DRAFT', 'REPORTS.EXPORT'],
      initialGaps: ['GAP-04: User/group filter preset & report export preset persistence'],
    },
    {
      contractId: 'V40-MOD-15',
      module: '15. Phân tích',
      route: '/analytics',
      group: 'Nhóm C',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listReports', 'listAllScopedShifts', 'listBrands', 'listPlatforms'],
      requiredFields: ['shiftId', 'brandName', 'platformName', 'gmvVnd', 'ordersCount', 'viewsCount'],
      permissionCapabilities: ['canView', 'canExport'],
      validationRules: ['read-only aggregation over scoped shifts & confirmed reports'],
      errorCodes: ['PERMISSION_DENIED'],
      subContracts: ['ANALYTICS.AGGREGATE'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-16',
      module: '16. Kho file',
      route: '/storage',
      group: 'Nhóm C',
      sourcePath: 'lib/v40-frontend/contracts/storage.ts',
      dataSourceMethods: [
        'storage.getProviderStatus',
        'storage.listRoutingRules',
        'storage.listResourceRegistry',
        'storage.listFiles',
        'storage.getValidationRules',
        'storage.validateFile',
        'storage.uploadFile',
        'storage.cancelUpload',
        'storage.retryUpload',
        'storage.getDownloadReference',
        'storage.getPreviewReference',
        'storage.attachFile',
        'storage.updateFileMetadata',
        'storage.listFileHistory',
        'storage.getAccessCapabilities',
        'storage.deleteFile',
      ],
      requiredFields: ['id', 'folderPath', 'name', 'mimeType', 'sizeBytes', 'sha256', 'provider', 'isSimulatedDemo', 'version', 'accessCapabilities'],
      permissionCapabilities: ['canView', 'canDownload', 'canManage', 'canDelete'],
      validationRules: ['payload requires File/Blob or uploadSessionId', 'max 25MB', 'demo never claims real Google Drive/OneDrive persistence', 'expectedVersion on attach/update/delete'],
      errorCodes: ['VALIDATION_ERROR', 'PERMISSION_DENIED', 'NOT_FOUND', 'CANCELLED', 'STALE_DATA', 'MAINTENANCE_LOCKED'],
      subContracts: ['STORAGE.PROVIDER_STATUS', 'STORAGE.ROUTING', 'STORAGE.REGISTRY', 'STORAGE.LIST', 'STORAGE.VALIDATE', 'STORAGE.UPLOAD', 'STORAGE.CANCEL_RETRY', 'STORAGE.PREVIEW_DOWNLOAD', 'STORAGE.ATTACH_METADATA', 'STORAGE.HISTORY', 'STORAGE.ACL', 'STORAGE.DELETE'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-17',
      module: '17. Danh mục sản phẩm',
      route: '/brand-catalog',
      group: 'Nhóm C',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listProductSkus', 'upsertProductSku', 'listBrands'],
      requiredFields: ['id', 'sku', 'name', 'brandName', 'priceVnd', 'stockCount', 'status', 'publishProfileVersion'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['sku required', 'canManage enforced'],
      errorCodes: ['PERMISSION_DENIED', 'NOT_FOUND', 'VALIDATION_ERROR'],
      subContracts: ['CATALOG.LIST_SKUS', 'CATALOG.UPSERT_SKU'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-18',
      module: '18. Hiệu suất nhân sự',
      route: '/workforce',
      group: 'Nhóm C',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listWorkforceIncidents', 'reviewWorkforceIncident', 'listStaff', 'listAllScopedShifts'],
      requiredFields: ['id', 'staffName', 'shiftId', 'kind', 'state', 'photoReviewState'],
      permissionCapabilities: ['canView', 'canApprove'],
      validationRules: ['canApprove enforced on incident review'],
      errorCodes: ['PERMISSION_DENIED', 'NOT_FOUND'],
      subContracts: ['WORKFORCE.LIST_INCIDENTS', 'WORKFORCE.REVIEW_INCIDENT'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-19',
      module: '19. Chất lượng dữ liệu',
      route: '/data-quality',
      group: 'Nhóm C',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listDataQualityChecks', 'resolveDataQualityCheck'],
      requiredFields: ['id', 'category', 'title', 'severity', 'affectedCount', 'status', 'targetScreen'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['targetScreen deep link valid'],
      errorCodes: ['NOT_FOUND'],
      subContracts: ['DQ.LIST_CHECKS', 'DQ.RESOLVE_CHECK'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-20',
      module: '20. Danh bạ nhân sự',
      route: '/staff',
      group: 'Nhóm D',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listStaff', 'updateStaffRole'],
      requiredFields: ['id', 'fullName', 'email', 'role', 'operationalRoles', 'scopedBrands', 'status'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['Admin-only updateStaffRole'],
      errorCodes: ['PERMISSION_DENIED', 'NOT_FOUND'],
      subContracts: ['STAFF.LIST', 'STAFF.UPDATE_ROLE'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-21',
      module: '21. Bảng lương',
      route: '/payroll',
      group: 'Nhóm D',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listPayrollPeriods', 'listPayrollLines', 'togglePayrollPeriodLock'],
      requiredFields: ['id', 'periodId', 'staffId', 'role', 'workedHours', 'netPayVnd', 'status', 'version'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['Admin-only togglePayrollPeriodLock with expectedVersion'],
      errorCodes: ['PERMISSION_DENIED', 'NOT_FOUND', 'STALE_DATA'],
      subContracts: ['PAYROLL.PERIODS', 'PAYROLL.LINES', 'PAYROLL.TOGGLE_LOCK'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-22',
      module: '22. Phiếu lương cá nhân',
      route: '/my-payslip',
      group: 'Nhóm D',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listPayrollPeriods', 'listPayrollLines'],
      requiredFields: ['id', 'periodId', 'staffId', 'netPayVnd', 'status'],
      permissionCapabilities: ['canView'],
      validationRules: ['Member restricted strictly to own staffId'],
      errorCodes: ['PERMISSION_DENIED'],
      subContracts: ['MY_PAYSLIP.LIST'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-23',
      module: '23. Không gian quản trị',
      route: '/admin',
      group: 'Nhóm E',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['getDashboardSummary', 'listStaff', 'listAuditLogs', 'listRules', 'listMaintenanceItems'],
      requiredFields: ['totalShiftsToday', 'shortageShiftsCount'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['Admin/Leader visibility enforcement'],
      errorCodes: ['PERMISSION_DENIED'],
      subContracts: ['ADMIN.WORKSPACE'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-24',
      module: '24. Thương hiệu',
      route: '/brands',
      group: 'Nhóm E',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listBrands', 'upsertBrand'],
      requiredFields: ['id', 'code', 'name', 'shortCode', 'colorHex', 'status'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['Admin-only upsertBrand'],
      errorCodes: ['PERMISSION_DENIED', 'NOT_FOUND'],
      subContracts: ['BRANDS.LIST', 'BRANDS.UPSERT'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-25',
      module: '25. Nền tảng',
      route: '/platforms',
      group: 'Nhóm E',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listPlatforms', 'upsertPlatform'],
      requiredFields: ['id', 'code', 'name', 'badgeChar', 'status'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['Admin-only upsertPlatform'],
      errorCodes: ['PERMISSION_DENIED', 'NOT_FOUND'],
      subContracts: ['PLATFORMS.LIST', 'PLATFORMS.UPSERT'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-26',
      module: '26. Chiến dịch',
      route: '/campaigns',
      group: 'Nhóm E',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listCampaigns', 'upsertCampaign', 'listBrands', 'listPlatforms'],
      requiredFields: ['id', 'code', 'name', 'brandId', 'platformId', 'startDate', 'endDate', 'status'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['startDate <= endDate'],
      errorCodes: ['PERMISSION_DENIED', 'NOT_FOUND'],
      subContracts: ['CAMPAIGNS.LIST', 'CAMPAIGNS.UPSERT'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-27',
      module: '27. Lịch sử kiểm toán',
      route: '/audit',
      group: 'Nhóm E',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listAuditLogs'],
      requiredFields: ['id', 'timestampIso', 'actorName', 'actorRole', 'module', 'action', 'targetId'],
      permissionCapabilities: ['canView'],
      validationRules: ['read-only audit ledger'],
      errorCodes: ['PERMISSION_DENIED'],
      subContracts: ['AUDIT.LIST'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-28',
      module: '28. Quy tắc vận hành',
      route: '/rules',
      group: 'Nhóm E',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listRules', 'toggleRule'],
      requiredFields: ['id', 'code', 'title', 'category', 'enabled', 'version', 'thresholdValue'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['version incremented on toggle'],
      errorCodes: ['PERMISSION_DENIED', 'NOT_FOUND'],
      subContracts: ['RULES.LIST', 'RULES.TOGGLE'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-29',
      module: '29. Bảo trì hệ thống',
      route: '/maintenance',
      group: 'Nhóm E',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['listMaintenanceItems', 'toggleMaintenanceLock'],
      requiredFields: ['id', 'title', 'windowStartIso', 'windowEndIso', 'severity', 'active'],
      permissionCapabilities: ['canView', 'canManage'],
      validationRules: ['Admin-only toggleMaintenanceLock; write_lock blocks non-Admin mutations'],
      errorCodes: ['PERMISSION_DENIED', 'NOT_FOUND'],
      subContracts: ['MAINTENANCE.LIST', 'MAINTENANCE.TOGGLE_LOCK'],
      initialGaps: [],
    },
    {
      contractId: 'V40-MOD-30',
      module: '30. Cài đặt',
      route: '/settings',
      group: 'Nhóm E',
      sourcePath: 'lib/v40-frontend/contracts/dataSource.ts',
      dataSourceMethods: ['getSettings', 'updateSettings', 'setUiPreferences'],
      requiredFields: ['language', 'density', 'darkMode', 'notificationsEnabled', 'compactWeekAxis', 'defaultCalendarView'],
      permissionCapabilities: ['canView', 'canEdit'],
      validationRules: ['language in [vi, en]', 'density in [compact, standard, comfortable]'],
      errorCodes: ['VALIDATION_ERROR'],
      subContracts: ['SETTINGS.READ', 'SETTINGS.UPDATE', 'SETTINGS.UI_PREFS'],
      initialGaps: [],
    },
  ]

  return baseSpecs.map(spec => {
    const def = {
      ...spec,
      version: CONTRACT_VERSION,
      actionIds: actionsByContract.get(spec.contractId) || [],
    }
    return {
      ...def,
      schemaHash: computeSchemaHash(def, tsSchemas),
    }
  })
}

export function inspectCodexBackendRef({
  repoRoot,
  refName = 'refs/remotes/origin/codex/v40-backend-preparation',
}) {
  try {
    const sha = execFileSync('git', ['rev-parse', '--verify', refName], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()

    if (!sha) {
      return {
        checkedAt: new Date().toISOString(),
        backendBranch: 'codex/v40-backend-preparation',
        backendBranchExists: false,
        backendSha: null,
        syncStatus: 'NOT_PUBLISHED_YET',
        backendRegistry: null,
        backendSyncState: null,
        backendCompatibility: null,
        mismatchReportMd: null,
        changeRequestsMd: null,
      }
    }

    const readAtRef = relPath => {
      try {
        return execFileSync('git', ['show', `${sha}:${relPath}`], {
          cwd: repoRoot,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        })
      } catch {
        return null
      }
    }

    const parseJson = raw => {
      if (!raw) return null
      try {
        return JSON.parse(raw)
      } catch {
        return null
      }
    }

    return {
      checkedAt: new Date().toISOString(),
      backendBranch: 'codex/v40-backend-preparation',
      backendBranchExists: true,
      backendSha: sha,
      syncStatus: 'PUBLISHED',
      backendRegistry: parseJson(readAtRef('docs/v40-backend/contracts/contract-registry.json')),
      backendSyncState: parseJson(readAtRef('docs/v40-backend/contracts/sync-state.json')),
      backendCompatibility: parseJson(readAtRef('docs/v40-backend/contracts/compatibility-report.json')),
      mismatchReportMd: readAtRef('docs/v40-backend/18-contract-mismatch-report.md'),
      changeRequestsMd: readAtRef('docs/v40-backend/20-contract-change-requests.md'),
    }
  } catch {
    return {
      checkedAt: new Date().toISOString(),
      backendBranch: 'codex/v40-backend-preparation',
      backendBranchExists: false,
      backendSha: null,
      syncStatus: 'NOT_PUBLISHED_YET',
      backendRegistry: null,
      backendSyncState: null,
      backendCompatibility: null,
      mismatchReportMd: null,
      changeRequestsMd: null,
    }
  }
}

export function isEvidenceValidForContract(
  ev,
  { contractId, version, schemaHash, frontendSha, backendSha, requireCrossLane = false },
) {
  if (!ev || typeof ev !== 'object') return false
  if (ev.result !== 'PASS') return false
  if (ev.contractId && ev.contractId !== contractId) return false
  if (ev.contractVersion !== version) return false
  if (ev.schemaHash !== schemaHash) return false
  if (!ev.frontendSourceSha || ev.frontendSourceSha !== frontendSha) return false
  if (requireCrossLane) {
    if (ev.scope !== 'cross_lane') return false
    if (!backendSha || ev.backendSourceSha !== backendSha) return false
  }
  return true
}

export function reconcileContractRegistry({
  existingRegistry,
  definitions,
  frontendSourceSha,
  frontendTestedSha = null,
  backendSync,
  nowIso = new Date().toISOString(),
}) {
  const seenIds = new Set()
  for (const def of definitions) {
    if (seenIds.has(def.contractId)) {
      throw new Error(`DUPLICATE_CONTRACT_ID: ${def.contractId}`)
    }
    seenIds.add(def.contractId)
  }

  const prevById = new Map()
  for (const c of existingRegistry?.contracts || []) {
    if (prevById.has(c.contractId)) {
      throw new Error(`DUPLICATE_EXISTING_CONTRACT_ID: ${c.contractId}`)
    }
    prevById.set(c.contractId, c)
  }

  const backendContractsById = new Map()
  for (const bc of backendSync?.backendRegistry?.contracts || []) {
    backendContractsById.set(bc.contractId, bc)
  }

  const effectiveFrontendSha = frontendTestedSha || frontendSourceSha
  const hasRealBackend = Boolean(backendSync?.backendBranchExists && backendSync?.backendSha)

  const contracts = definitions.map(def => {
    const prev = prevById.get(def.contractId)
    const computedHash = def.schemaHash || computeSchemaHash(def)
    const backendEntry = backendContractsById.get(def.contractId) || null

    if (!prev) {
      return {
        contractId: def.contractId,
        module: def.module,
        route: def.route,
        group: def.group,
        version: def.version,
        schemaHash: computedHash,
        sourcePath: def.sourcePath,
        frontendSourceSha,
        frontendTestedSha: frontendTestedSha || null,
        backendReviewedSha: backendSync?.backendSha || null,
        dataSourceMethods: def.dataSourceMethods,
        actionIds: def.actionIds,
        requiredFields: def.requiredFields,
        permissionCapabilities: def.permissionCapabilities,
        validationRules: def.validationRules,
        errorCodes: def.errorCodes,
        subContracts: def.subContracts,
        compatibilityStatus: 'PROVISIONAL',
        uiStatus: def.contractId === 'V40-MOD-00' ? 'IN_PROGRESS' : 'PENDING',
        actionCoverage: '0%',
        demoDataStatus: 'SEED_INVENTORIED',
        testStatus: 'NOT_RUN',
        ownerAcceptance: 'PENDING',
        needsRevalidation: false,
        testEvidence: [],
        remainingGaps: [...(def.initialGaps || [])],
        history: [],
      }
    }

    const contractUnchanged = prev.schemaHash === computedHash && prev.version === def.version
    const backendShaChanged = Boolean(
      hasRealBackend && prev.backendReviewedSha && prev.backendReviewedSha !== backendSync.backendSha,
    )
    const testEvidence = Array.isArray(prev.testEvidence) ? [...prev.testEvidence] : []
    const remainingGaps = Array.isArray(prev.remainingGaps) ? [...prev.remainingGaps] : [...(def.initialGaps || [])]
    const history = Array.isArray(prev.history) ? [...prev.history] : []

    let compatibilityStatus = prev.compatibilityStatus || 'PROVISIONAL'
    let testStatus = prev.testStatus || 'NOT_RUN'
    let needsRevalidation = Boolean(prev.needsRevalidation)

    if (!contractUnchanged || backendShaChanged) {
      needsRevalidation = true
      if (compatibilityStatus === 'ALIGNED') {
        compatibilityStatus = 'PENDING_REVIEW'
      }
      if (testStatus === 'PASS') {
        testStatus = 'PENDING_REVALIDATION'
      }
      history.push({
        at: nowIso,
        reason: backendShaChanged ? 'BACKEND_SHA_CHANGED' : 'SCHEMA_OR_VERSION_CHANGED',
        previousVersion: prev.version,
        nextVersion: def.version,
        previousSchemaHash: prev.schemaHash,
        nextSchemaHash: computedHash,
        previousBackendSha: prev.backendReviewedSha || null,
        nextBackendSha: backendSync?.backendSha || null,
        previousStatus: prev.compatibilityStatus,
        nextStatus: compatibilityStatus,
        previousTestStatus: prev.testStatus,
        nextTestStatus: testStatus,
      })
    }

    const hasValidFrontendEvidence = testEvidence.some(ev =>
      isEvidenceValidForContract(ev, {
        contractId: def.contractId,
        version: def.version,
        schemaHash: computedHash,
        frontendSha: effectiveFrontendSha,
        backendSha: backendSync?.backendSha || null,
        requireCrossLane: false,
      }),
    )

    const hasValidCrossLaneEvidence =
      hasRealBackend &&
      testEvidence.some(ev =>
        isEvidenceValidForContract(ev, {
          contractId: def.contractId,
          version: def.version,
          schemaHash: computedHash,
          frontendSha: effectiveFrontendSha,
          backendSha: backendSync.backendSha,
          requireCrossLane: true,
        }),
      )

    if (hasValidFrontendEvidence && contractUnchanged && !backendShaChanged) {
      needsRevalidation = false
      testStatus = 'PASS'
    }

    // Compare with Codex backend contract ONLY if real published backend exists
    if (hasRealBackend) {
      if (!backendEntry) {
        if (compatibilityStatus === 'ALIGNED') {
          compatibilityStatus = 'PENDING_REVIEW'
        }
        needsRevalidation = true
      } else {
        const hashesMatch = backendEntry.schemaHash === computedHash && backendEntry.version === def.version
        if (!hashesMatch) {
          compatibilityStatus = 'CONTRACT_MISMATCH'
          needsRevalidation = true
        } else if (
          hasValidCrossLaneEvidence &&
          backendEntry.testStatus === 'PASS' &&
          remainingGaps.length === 0 &&
          contractUnchanged &&
          !backendShaChanged
        ) {
          compatibilityStatus = 'ALIGNED'
          needsRevalidation = false
        } else if (compatibilityStatus === 'ALIGNED') {
          // Never allow ALIGNED without valid cross-lane evidence bound to current version, hash & SHAs
          compatibilityStatus = 'PENDING_REVIEW'
          needsRevalidation = true
        }
      }
    } else if (compatibilityStatus === 'ALIGNED') {
      // Without published backend source, ALIGNED is strictly forbidden
      compatibilityStatus = 'PENDING_REVIEW'
      needsRevalidation = true
    }

    return {
      contractId: def.contractId,
      module: def.module,
      route: def.route ?? prev.route,
      group: def.group ?? prev.group,
      version: def.version,
      schemaHash: computedHash,
      sourcePath: def.sourcePath,
      frontendSourceSha,
      frontendTestedSha: frontendTestedSha || prev.frontendTestedSha || null,
      backendReviewedSha: backendSync?.backendSha || prev.backendReviewedSha || null,
      dataSourceMethods: def.dataSourceMethods,
      actionIds: def.actionIds.length > 0 ? def.actionIds : prev.actionIds || [],
      requiredFields: def.requiredFields,
      permissionCapabilities: def.permissionCapabilities,
      validationRules: def.validationRules,
      errorCodes: def.errorCodes,
      subContracts: def.subContracts,
      compatibilityStatus,
      uiStatus: prev.uiStatus || 'PENDING',
      actionCoverage: prev.actionCoverage || '0%',
      demoDataStatus: prev.demoDataStatus || 'SEED_INVENTORIED',
      testStatus,
      ownerAcceptance: prev.ownerAcceptance || 'PENDING',
      needsRevalidation,
      testEvidence,
      remainingGaps,
      history,
    }
  })

  return {
    schemaVersion: '1.1.0',
    contractVersion: CONTRACT_VERSION,
    updatedAt: nowIso,
    frontendSourceSha,
    frontendTestedSha: frontendTestedSha || null,
    totalContracts: contracts.length,
    contracts,
  }
}

export function buildSyncState({ existingSyncState, registry, backendSync, nowIso = new Date().toISOString() }) {
  const counts = {}
  for (const s of VALID_COMPATIBILITY_STATUSES) counts[s] = 0
  for (const c of registry.contracts) {
    counts[c.compatibilityStatus] = (counts[c.compatibilityStatus] || 0) + 1
  }
  return {
    schemaVersion: '1.1.0',
    lastSyncedAt: nowIso,
    frontendBranch: 'feat/v40-full-react-frontend',
    frontendSha: registry.frontendSourceSha,
    frontendTestedSha: registry.frontendTestedSha || null,
    backendBranch: backendSync.backendBranch,
    backendBranchExists: backendSync.backendBranchExists,
    backendSha: backendSync.backendSha || existingSyncState?.backendSha || null,
    backendStatus: backendSync.syncStatus,
    contractVersion: registry.contractVersion,
    alignedCount: counts.ALIGNED || 0,
    statusCounts: counts,
    needsRevalidationIds: registry.contracts.filter(c => c.needsRevalidation).map(c => c.contractId),
  }
}

export function buildCompatibilityReport({ registry, syncState }) {
  const mismatches = registry.contracts
    .filter(c => c.compatibilityStatus === 'CONTRACT_MISMATCH')
    .map(c => ({ contractId: c.contractId, module: c.module, schemaHash: c.schemaHash, gaps: c.remainingGaps }))
  const backendGaps = registry.contracts
    .filter(c => c.remainingGaps.length > 0)
    .flatMap(c => c.remainingGaps.map(g => ({ contractId: c.contractId, module: c.module, gap: g })))

  return {
    schemaVersion: '1.1.0',
    generatedAt: syncState.lastSyncedAt,
    frontendSha: syncState.frontendSha,
    backendSha: syncState.backendSha,
    backendBranchExists: syncState.backendBranchExists,
    totalContracts: registry.totalContracts,
    alignedCount: syncState.alignedCount,
    statusCounts: syncState.statusCounts,
    mismatchCount: mismatches.length,
    mismatches,
    backendGapCount: backendGaps.length,
    backendGaps,
  }
}

export function reconcileChangeRequests({ existingChangeRequests, nowIso = new Date().toISOString() }) {
  const seedDefaults = [
    {
      id: 'CR-P0-01',
      title: 'Standardize staffId/userId in staffing mutations & targetStaffId in swaps',
      status: 'IMPLEMENTED_IN_FRONTEND_CONTRACTS',
      contractIds: ['V40-MOD-09', 'V40-MOD-11'],
      owner: 'Anty -> Codex',
      createdAt: '2026-12-25T07:45:00Z',
    },
    {
      id: 'CR-P0-02',
      title: 'Enforce expectedVersion & STALE_DATA/CONCURRENT_CHANGE across concurrency-sensitive mutations',
      status: 'IMPLEMENTED_IN_FRONTEND_CONTRACTS',
      contractIds: ['V40-MOD-04', 'V40-MOD-05', 'V40-MOD-08', 'V40-MOD-09', 'V40-MOD-10', 'V40-MOD-11', 'V40-MOD-13', 'V40-MOD-14', 'V40-MOD-21'],
      owner: 'Anty -> Codex',
      createdAt: '2026-12-25T07:45:00Z',
    },
    {
      id: 'CR-P0-03',
      title: 'Recurring & bulk mutation contracts with atomic/partial transaction metadata',
      status: 'IMPLEMENTED_IN_FRONTEND_CONTRACTS',
      contractIds: ['V40-MOD-04', 'V40-MOD-05', 'V40-MOD-08', 'V40-MOD-09'],
      owner: 'Anty -> Codex',
      createdAt: '2026-12-25T07:45:00Z',
    },
    {
      id: 'CR-P0-04',
      title: 'Separate V40StorageDataSource real upload/provider/ACL/history contract from demo stub & V40DemoControls',
      status: 'IMPLEMENTED_IN_FRONTEND_CONTRACTS',
      contractIds: ['V40-MOD-00', 'V40-MOD-16'],
      owner: 'Anty -> Codex',
      createdAt: '2026-12-25T07:45:00Z',
    },
  ]

  const merged = new Map()
  for (const cr of seedDefaults) merged.set(cr.id, cr)
  for (const cr of existingChangeRequests?.requests || []) {
    merged.set(cr.id, cr)
  }

  return {
    schemaVersion: '1.1.0',
    updatedAt: nowIso,
    requests: [...merged.values()],
  }
}

export function renderContractMarkdownDocs({
  docDir,
  registry,
  actionRegistry,
  syncState,
  compatibilityReport,
  screenInv,
  compInv,
  cssInv,
  actionInv,
}) {
  fs.mkdirSync(docDir, { recursive: true })
  const contractsDir = path.join(docDir, 'contracts')
  fs.mkdirSync(contractsDir, { recursive: true })

  const summary = actionRegistry?.summary || {
    uniqueActions: 0,
    totalOccurrences: 0,
    byRole: { Admin: 0, Leader: 0, Member: 0 },
    bySurface: {},
  }

  const migratedActionsCount = (actionRegistry?.actions || []).filter(a => a.status === 'PASS').length

  // 00-FRONTEND-STATUS.md
  const doc00 = `# 00 — FRONTEND STATUS (ADA OPS ENTERPRISE V40)

- **Branch**: \`feat/v40-full-react-frontend\` (base \`integration/ui-v40-preview\` @ \`300c4870c159e6f6647a13341bce02532db73735\`)
- **Frontend SHA**: \`${syncState.frontendSha}\`
- **HTML Baseline**: \`ADA_OPS_Enterprise_V40.html\` (SHA-256: \`${cssInv.meta.htmlSha256}\`)
- **Codex Backend Branch Checked**: \`origin/${syncState.backendBranch}\` → \`${syncState.backendStatus}\`${syncState.backendSha ? ` (\`${syncState.backendSha}\`)` : ''}
- **Contract Version**: \`${registry.contractVersion}\`
- **Machine-Readable Registries**: [contract-registry.json](./contracts/contract-registry.json) · [action-registry.json](./contracts/action-registry.json) · [sync-state.json](./contracts/sync-state.json) · [compatibility-report.json](./contracts/compatibility-report.json) · [change-requests.json](./contracts/change-requests.json)

## Số liệu kiểm kê thực tế (Multi-Role Automated Inventory)

| Chỉ số | Giá trị đo được |
| --- | --- |
| Tổng số màn hình Sidebar HTML đã crawl | ${screenInv.screens.filter(s => s.clicked).length} / ${screenInv.screens.length} |
| Tổng số mục Sidebar HTML (Admin) | ${screenInv.meta.sidebarItemCount} |
| Tổng số hàm JS unique trong HTML V40 | ${compInv.meta.uniqueEffectiveFunctions} (${compInv.meta.redefinedFunctions.length} hàm được định nghĩa lại) |
| Tổng số khối CSS / Biến CSS / Selector | ${cssInv.meta.styleBlockCount} blocks · ${cssInv.meta.cssVariableCount} vars · ${cssInv.meta.uniqueSelectorCount} selectors · ${cssInv.meta.mediaQueryCount} @media |
| Tổng số static \`data-action\` / \`data-z\` triggers | ${actionInv.meta.staticActionTriggerCount} |
| Tổng số global DOM event listeners | ${actionInv.meta.globalEventListenerCount} |
| Số Action ID chuẩn duy nhất / Tổng occurrence | ${summary.uniqueActions} unique Action IDs · ${summary.totalOccurrences} occurrences |
| Phân bổ occurrence theo vai trò | Admin: ${summary.byRole.Admin} · Leader: ${summary.byRole.Leader} · Member: ${summary.byRole.Member} |
| Số Action đã PASS kiểm thử parity | ${migratedActionsCount} / ${summary.uniqueActions} |
| Tổng số module contracts (\`V40-MOD-00\`..\`V40-MOD-30\`) | ${registry.totalContracts} |
| Số contract đã \`ALIGNED\` | ${syncState.alignedCount} |
| Số \`CONTRACT_MISMATCH\` / \`BACKEND_GAP\` | ${compatibilityReport.mismatchCount} / ${compatibilityReport.backendGapCount} |

## Bảng tiến độ từng module (đọc từ \`contract-registry.json\`)

| Contract ID | Module | Route | UI 1:1 | Actions | Demo Data | Compatibility | Tests | Owner Acceptance | Revalidation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${registry.contracts
  .map(
    c =>
      `| \`${c.contractId}\` | ${c.module} | \`${c.route}\` | ${c.uiStatus} | ${c.actionCoverage} | ${c.demoDataStatus} | \`${c.compatibilityStatus}\` | ${c.testStatus} | ${c.ownerAcceptance} | ${c.needsRevalidation ? 'REQUIRED' : 'OK'} |`,
  )
  .join('\n')}
`
  fs.writeFileSync(path.join(docDir, '00-FRONTEND-STATUS.md'), doc00)

  // 01-screen-inventory.md
  const doc01 = `# 01 — SCREEN INVENTORY (HTML V40 CRAWL)

Nguồn: [screen-inventory.json](../v40/inventories/screen-inventory.json) (SHA-256 HTML: \`${cssInv.meta.htmlSha256}\`).

| # | Contract ID | Screen ID | Nhãn Menu | Route React | Heading HTML Thực tế | Sidebar Selector | Crawled | Buttons | Tables | Charts | Tabs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${screenInv.screens
  .map(
    (s, i) =>
      `| ${i + 1} | \`${s.contractId || `V40-MOD-${String(i + 1).padStart(2, '0')}`}\` | \`${s.id}\` | ${s.screen} | \`${s.route}\` | ${(s.heading || '—').replace(/\|/g, '/')} | \`${s.htmlLocation}\` | ${s.clicked ? 'YES' : 'NO'} | ${s.buttonCount} | ${s.tableCount} | ${s.chartCount} | ${s.tabs?.length || 0} |`,
  )
  .join('\n')}

## Các tab trong màn Lịch (\`/calendar\`)
${screenInv.calendarTabs.map(t => `- \`tab=${t.tab}\`: ${t.buttonCount} action buttons trong vùng nội dung`).join('\n')}
`
  fs.writeFileSync(path.join(docDir, '01-screen-inventory.md'), doc01)

  // 02-data-requirements.md
  const doc02 = `# 02 — FRONTEND DATA REQUIREMENTS (V40 CONTRACTS v${registry.contractVersion})

Source TypeScript Contracts (tất cả đường dẫn tương đối GitHub):
- [roles.ts](../../lib/v40-frontend/contracts/roles.ts)
- [common.ts](../../lib/v40-frontend/contracts/common.ts)
- [storage.ts](../../lib/v40-frontend/contracts/storage.ts)
- [domain.ts](../../lib/v40-frontend/contracts/domain.ts)
- [dataSource.ts](../../lib/v40-frontend/contracts/dataSource.ts)

Mọi component trình bày trong \`components/v40/\` CHỈ sử dụng \`V40DataSource\` và các model trong \`lib/v40-frontend/contracts/\`, **không dùng \`any\`, không gọi Supabase/API/SDK trực tiếp, không đọc database row thô**.

## Bảng chuẩn hóa Operational Role (\`roles.ts\`)

| HTML V40 Role Key | Frontend Contract Role | Backend \`OperationalRole\` | Requirement Field | Assignment Key | Nhãn UI VI / EN (giữ nguyên 1:1) |
| --- | --- | --- | --- | --- | --- |
| \`host\` | \`host\` | \`host\` | \`reqHost\` | \`host\` | Host / Host (\`H\`) |
| \`assist\` | \`support\` | \`support\` | \`reqAssist\` | \`assist\` | Hỗ trợ / Assistant (\`T\`) |
| \`tech\` | \`technical\` | \`technical\` | \`reqTech\` | \`tech\` | Kỹ thuật / Technical (\`K\`) |

## Chuẩn hóa định danh & chống ghi đè đồng thời (\`expectedVersion\`)

1. **Phân bổ nhân sự (\`V40-MOD-09\`)**: \`assignStaffToShift\` / \`unassignStaffFromShift\` / \`bulkAssignStaff\` bắt buộc truyền \`staffId\` (ổn định theo \`public.users.id\`) + \`expectedVersion\`; \`staffName\` chỉ dùng để hiển thị.
2. **Đổi ca / PASS (\`V40-MOD-11\`)**: \`V40SwapRequest\` mang \`sourceShiftId\`, \`targetShiftId\`, \`sourceSegmentId\`, \`targetSegmentId\`, \`requesterId\`, \`targetStaffId\`, \`expectedVersion\`, \`reason\`, \`handoverNote\`. Không lookup nhân sự bằng \`targetStaffName\`.
3. **Khóa phiên bản chống ghi đè đồng thời**: \`updateShift\`, \`bulkDeleteShifts\`, \`bulkRegistrationLock\`, \`reviewRegistration\`, \`bulkReviewRegistrations\`, \`assignStaffToShift\`, \`unassignStaffFromShift\`, \`bulkAssignStaff\`, \`upsertStudioBooking\` (khi update), \`cancelStudioBooking\`, \`transitionSwapRequest\`, \`transitionLiveStatus\`, \`updateAttendanceStatus\`, \`saveReportDraft\`, \`togglePayrollPeriodLock\`, \`storage.attachFile\`, \`storage.updateFileMetadata\`, \`storage.deleteFile\` trả về \`STALE_DATA\` hoặc \`CONCURRENT_CHANGE\` khi sai version.
4. **Ca lặp & Bulk Mutations**: \`createRecurringShifts\`, \`bulkRegistrationLock\`, \`bulkAssignStaff\`, \`bulkReviewRegistrations\`, \`bulkDeleteShifts\`, \`commitImportRows\` trả về \`V40BulkMutationResult\` (\`transactionMode\`, \`transactionOutcome\`, \`requestedCount\`, \`succeededCount\`, \`failedCount\`, \`results[]\`).
5. **Kho file độc lập (\`V40-MOD-16\` / \`V40StorageDataSource\`)**: Tách biệt \`providerStatus\` (\`isSimulatedDemo\`), \`routingRules\`, \`resourceRegistry\`, \`listFiles\`, \`validateFile\`, \`uploadFile\` (Blob hoặc \`uploadSessionId\` + progress + AbortSignal), \`cancelUpload\`, \`retryUpload\`, \`getDownloadReference\`, \`getPreviewReference\`, \`attachFile\`, \`updateFileMetadata\`, \`listFileHistory\`, \`getAccessCapabilities\`, \`deleteFile\`.
6. **Tách Demo-only Capabilities (\`V40DemoControls\`)**: \`switchRole\`, \`resetDemo\`, \`getDemoClock\`, \`setDemoClock\`, \`seedDemoFixture\` chỉ tồn tại trên \`V40DemoDataSource.demoControls\` (optional trên \`V40DataSource\`); \`RealAdapter\` không cài đặt interface này.
`
  fs.writeFileSync(path.join(docDir, '02-data-requirements.md'), doc02)

  // 03-action-contracts.md
  const sampleRows = (actionRegistry?.actions || []).slice(0, 60)
  const doc03 = `# 03 — ACTION CONTRACTS (CANONICAL ACTION REGISTRY)

Phiên bản: \`${registry.contractVersion}\` | Static HTML triggers: **${actionInv.meta.staticActionTriggerCount}** | Action ID chuẩn duy nhất: **${summary.uniqueActions}** | Tổng occurrence trên 3 vai trò & mọi surface: **${summary.totalOccurrences}**.

- **Phân bổ vai trò**: Admin = ${summary.byRole.Admin}, Leader = ${summary.byRole.Leader}, Member = ${summary.byRole.Member}
- **Phân bổ surface**: ${Object.entries(summary.bySurface || {}).map(([k, v]) => `\`${k}\`: ${v}`).join(' · ')}
- **Toàn bộ dữ liệu máy đọc**: [action-registry.json](./contracts/action-registry.json) và [interaction-parity-matrix.json](../v40/inventories/interaction-parity-matrix.json).

## Chuẩn hóa Action ID & Occurrence ID
- \`actionId\`: Định danh hành vi nghiệp vụ duy nhất (vd \`V40-MOD-04.EDIT\`), nhất quán giữa \`action-registry.json\`, \`interaction-parity-matrix.json\` và Markdown.
- \`occurrenceId\`: Vị trí xuất hiện cụ thể trên DOM (\`OCC-0001\`, ...).
- \`scenarioId\`: Tình huống kiểm thử (\`SCN-<CONTRACT>-<ROLE>-<SURFACE>-<SEQ>\`).
- \`testCaseId\`: Bài kiểm thử (\`TC-<CONTRACT>-<SLUG>\`).

## Mẫu đối chiếu Action Registry (60 dòng đầu / tổng ${summary.uniqueActions} Action IDs)

| Action ID | Contract ID | Kind | Roles | Surfaces | HTML Handler | React Handler | DataSource Method | Occurrences | Test Case ID | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${sampleRows
  .map(
    a =>
      `| \`${a.actionId}\` | \`${a.contractId}\` | \`${a.actionKind}\` | ${a.roles.join(', ')} | ${a.surfaces.join(', ')} | \`${(a.htmlHandler || '').replace(/\|/g, '/')}\` | \`${a.reactHandler}\` | \`${a.dataSourceMethod}\` | ${a.occurrenceCount} | \`${a.testCaseId}\` | ${a.status} |`,
  )
  .join('\n')}
`
  fs.writeFileSync(path.join(docDir, '03-action-contracts.md'), doc03)

  // 04-view-models.md
  const doc04 = `# 04 — VIEW MODELS & ARCHITECTURE BOUNDARY

## Kiến trúc 5 lớp chuẩn V40
\`\`\`
1. Presentation Layer     (components/v40/** + app/styles/v40/v40-html-exact.css)
         │  Chỉ nhận View Models + Callbacks + Capabilities (0 SQL, 0 Supabase, 0 fetch trực tiếp)
         ▼
2. UI State / Controller  (hooks React quản lý filter, search, tab, view mode, modal stack, STALE_DATA, pending/retry)
         │  Chống bấm đúp (in-flight lock), giữ nguyên form input khi lỗi / xung đột version
         ▼
3. Typed Data Interface   (lib/v40-frontend/contracts/dataSource.ts -> V40DataSource)
         │  Strict TypeScript (zero any), async V40AsyncResult<T>
         ▼
4. Adapters & Mappers     (Anty: lib/v40-frontend/demo-adapters/  |  Codex Phase 2: lib/v40-backend/)
         │
         ▼
5. Data Source            (Demo Store cố định từ HTML V40   |   Real API / RPC / Supabase ở Phase 2)
\`\`\`

## Danh sách 31 Module Contracts (\`V40-MOD-00\`..\`V40-MOD-30\`)
Xem chi tiết schemaHash, phương thức và trạng thái từng module tại [contract-registry.json](./contracts/contract-registry.json).
`
  fs.writeFileSync(path.join(docDir, '04-view-models.md'), doc04)

  // 05-demo-adapter-guide.md
  const doc05 = `# 05 — DEMO ADAPTER GUIDE

## Mục tiêu
Demo Adapter (\`V40DemoDataSource\`) tái hiện **chính xác 100% tập dữ liệu mẫu và tương tác trong phiên** của \`ADA_OPS_Enterprise_V40.html\`:
- Mốc thời gian chuẩn: \`DEMO_DAY = '2026-12-19'\`, \`AS_OF = 15:24 ICT\` (\`924\` phút).
- Thương hiệu & Nền tảng chuẩn: 8 brands × 2 platforms, 215+ ca mẫu, 8 nhân sự có \`staffId\` ổn định (\`acc-admin-01\`, \`acc-leader-01\`, \`acc-member-01\`, \`STF-4\`..\`STF-8\`).
- Các thao tác chỉ dành cho Demo (\`switchRole\`, \`resetDemo\`, \`getDemoClock\`, \`setDemoClock\`, \`seedDemoFixture\`) được cô lập hoàn toàn trong \`dataSource.demoControls\` (\`V40DemoControls\`).
- Kho file demo (\`dataSource.storage\`) đánh dấu \`isSimulatedDemo: true\` và KHÔNG bao giờ gửi request hoặc giả lập thành công lên Google Drive / OneDrive / Supabase thật.
- **An toàn môi trường**: Khi \`NEXT_PUBLIC_V40_DEMO_PREVIEW=true\` (chỉ chạy local hoặc Vercel Preview \`livestream-ops-demo\`, bị cấm khi \`VERCEL_ENV === 'production'\`), không phát sinh request tới Supabase Staging/Production.
`
  fs.writeFileSync(path.join(docDir, '05-demo-adapter-guide.md'), doc05)

  // 06-backend-gap-report.md
  const gaps = compatibilityReport.backendGaps || []
  const doc06 = `# 06 — BACKEND GAP REPORT

Ghi nhận các điểm cần Codex thiết kế/bổ sung API hoặc RPC ở Giai đoạn 2 dựa trên \`compatibility-report.json\`:

${
  gaps.length > 0
    ? gaps.map((g, i) => `${i + 1}. **\`${g.contractId}\` (${g.module})**: ${g.gap}`).join('\n')
    : '- Không còn backend gap mới.'
}
`
  fs.writeFileSync(path.join(docDir, '06-backend-gap-report.md'), doc06)

  // 07-contract-compatibility.md
  const doc07 = `# 07 — CONTRACT COMPATIBILITY MATRIX (ANTY ↔ CODEX)

- **Lần đối chiếu gần nhất**: \`${syncState.lastSyncedAt}\`
- **Branch frontend**: \`${syncState.frontendBranch}\` (\`${syncState.frontendSha}\`)
- **Branch backend Codex kiểm tra (read-only)**: \`origin/${syncState.backendBranch}\` → **\`${syncState.backendStatus}\`**${syncState.backendSha ? ` (\`${syncState.backendSha}\`)` : ''}
- **Aligned**: ${syncState.alignedCount} / ${registry.totalContracts} | **Mismatch**: ${compatibilityReport.mismatchCount} | **Needs Revalidation**: ${syncState.needsRevalidationIds.length}

| Contract ID | Module | Version | Schema Hash (12) | Frontend SHA | Backend SHA | Compatibility | Test Status | Owner Acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${registry.contracts
  .map(
    c =>
      `| \`${c.contractId}\` | ${c.module} | \`${c.version}\` | \`${String(c.schemaHash).slice(0, 12)}\` | \`${String(c.frontendSourceSha).slice(0, 12)}\` | \`${c.backendReviewedSha ? String(c.backendReviewedSha).slice(0, 12) : 'pending'}\` | \`${c.compatibilityStatus}\` | ${c.testStatus} | ${c.ownerAcceptance} |`,
  )
  .join('\n')}
`
  fs.writeFileSync(path.join(docDir, '07-contract-compatibility.md'), doc07)

  // 08-integration-handoff.md
  const doc08 = `# 08 — BACKEND INTEGRATION HANDOFF OVERVIEW (ANTY ↔ CODEX OWNERSHIP)

## Ranh giới sở hữu thư mục (Bắt buộc)

| Chủ sở hữu | Thư mục sở hữu | Phạm vi trách nhiệm |
| --- | --- | --- |
| **Anty (Frontend Lane)** | \`lib/v40-frontend/\`, \`components/v40/\`, \`docs/v40-frontend/\`, \`docs/v40/\`, \`scripts/v40/\`, \`tests/v40-frontend/\` | Toàn bộ React/Next.js presentation layer, App Shell, CSS, icons, modal/drawer, UI state, \`V40DataSource\` interface & view-models, \`V40DemoDataSource\`, contract/visual/interaction tests |
| **Codex (Backend Lane)** | \`lib/v40-backend/\`, \`docs/v40-backend/\`, \`scripts/v40-backend/\`, \`tests/v40-backend/\` | Database & schema audit, API/RPC/services, validation, RBAC & RLS, Real Adapter implementing \`V40DataSource\`, backend tests |

## Quy tắc tích hợp Real Adapter cho Codex (không sửa thư mục Anty)
1. Triển khai \`createRealV40DataSource(): V40DataSource\` bên trong **\`lib/v40-backend/\`** (KHÔNG đặt hoặc sửa file trực tiếp trong \`lib/v40-frontend/\`).
2. Import interface và kiểu dữ liệu từ [contracts/index.ts](../../lib/v40-frontend/contracts/index.ts); ánh xạ DTO backend sang View Models trong \`lib/v40-backend/mappers/\` (không thay đổi giao diện HTML V40 đã nghiệm thu).
3. \`RealAdapter\` KHÔNG cài đặt \`demoControls\` (trên \`V40DataSource\`, \`demoControls\` là thuộc tính tùy chọn \`undefined\`), đồng thời phải cài đặt đầy đủ \`storage: V40StorageDataSource\` kết nối Storage API / Google Drive / OneDrive thật.
4. Chạy lại bộ Contract Compatibility Test [contract-suite.ts](../../tests/v40-frontend/contract-suite.ts) với factory của \`RealAdapter\` để chứng minh 100% tương thích.
5. Công bố kết quả đối chiếu tại \`docs/v40-backend/contracts/{contract-registry.json,sync-state.json,compatibility-report.json}\`, \`18-contract-mismatch-report.md\`, và \`20-contract-change-requests.md\` để chu kỳ đồng bộ 2 chiều tự động cập nhật trạng thái \`ALIGNED\`.
`
  fs.writeFileSync(path.join(docDir, '08-integration-handoff.md'), doc08)
}

export function runNonOverwritingContractGenerator({
  repoRoot = process.cwd(),
  refName = 'refs/remotes/origin/codex/v40-backend-preparation',
  frontendTestedSha = null,
} = {}) {
  const invDir = path.join(repoRoot, 'docs', 'v40', 'inventories')
  const docDir = path.join(repoRoot, 'docs', 'v40-frontend')
  const contractsDir = path.join(docDir, 'contracts')
  fs.mkdirSync(contractsDir, { recursive: true })

  const readJson = p => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null)

  const screenInv = readJson(path.join(invDir, 'screen-inventory.json'))
  const compInv = readJson(path.join(invDir, 'component-inventory.json'))
  const cssInv = readJson(path.join(invDir, 'css-inventory.json'))
  const actionInv = readJson(path.join(invDir, 'action-inventory.json'))
  const actionRegistry = readJson(path.join(contractsDir, 'action-registry.json'))
  const existingRegistry = readJson(path.join(contractsDir, 'contract-registry.json'))
  const existingSyncState = readJson(path.join(contractsDir, 'sync-state.json'))
  const existingChangeRequests = readJson(path.join(contractsDir, 'change-requests.json'))

  let frontendSourceSha = 'feat/v40-full-react-frontend'
  try {
    frontendSourceSha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
    }).trim()
  } catch {
    // keep fallback in isolated temp tests without git
  }

  const backendSync = inspectCodexBackendRef({ repoRoot, refName })
  const definitions = buildModuleDefinitions(actionRegistry, { repoRoot })
  const registry = reconcileContractRegistry({
    existingRegistry,
    definitions,
    frontendSourceSha,
    frontendTestedSha: frontendTestedSha || existingRegistry?.frontendTestedSha || frontendSourceSha,
    backendSync,
  })
  const syncState = buildSyncState({ existingSyncState, registry, backendSync })
  const compatibilityReport = buildCompatibilityReport({ registry, syncState })
  const changeRequests = reconcileChangeRequests({ existingChangeRequests })

  fs.writeFileSync(path.join(contractsDir, 'contract-registry.json'), JSON.stringify(registry, null, 2))
  fs.writeFileSync(path.join(contractsDir, 'sync-state.json'), JSON.stringify(syncState, null, 2))
  fs.writeFileSync(path.join(contractsDir, 'compatibility-report.json'), JSON.stringify(compatibilityReport, null, 2))
  fs.writeFileSync(path.join(contractsDir, 'change-requests.json'), JSON.stringify(changeRequests, null, 2))

  renderContractMarkdownDocs({
    docDir,
    registry,
    actionRegistry,
    syncState,
    compatibilityReport,
    screenInv,
    compInv,
    cssInv,
    actionInv,
  })

  return { registry, syncState, compatibilityReport, changeRequests }
}
