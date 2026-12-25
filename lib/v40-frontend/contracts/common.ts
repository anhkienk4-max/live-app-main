export type V40Role = 'Admin' | 'Leader' | 'Member'

export type V40SystemPermission = 'admin' | 'leader' | 'member'

export type V40Language = 'vi' | 'en'

export type V40Density = 'compact' | 'standard' | 'comfortable'

export type V40OperationalRole = 'host' | 'support' | 'technical'

export type V40ContractStatus =
  | 'PROVISIONAL'
  | 'FRONTEND_READY'
  | 'BACKEND_READY'
  | 'ALIGNED'
  | 'CONTRACT_MISMATCH'
  | 'BACKEND_GAP'
  | 'OWNER_DECISION_REQUIRED'

export type V40ActionKind =
  | 'UI_ONLY'
  | 'READ'
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'APPROVE'
  | 'REJECT'
  | 'ASSIGN'
  | 'IMPORT'
  | 'EXPORT'
  | 'UPLOAD'
  | 'DOWNLOAD'
  | 'NAVIGATION'
  | 'BULK_ACTION'
  | 'EXTERNAL_INTEGRATION'

export interface V40Capabilities {
  canView: boolean
  canCreate: boolean
  canEdit: boolean
  canDelete: boolean
  canApprove: boolean
  canReject: boolean
  canAssign: boolean
  canImport: boolean
  canExport: boolean
  canDownload: boolean
  canManage: boolean
  scopeNote: string
}

export type V40ErrorCode =
  | 'VALIDATION_ERROR'
  | 'PERMISSION_DENIED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'DUPLICATE_SUBMISSION'
  | 'CANCELLED'
  | 'STALE_DATA'
  | 'CONCURRENT_CHANGE'
  | 'MAINTENANCE_LOCKED'
  | 'UNKNOWN_ERROR'

export interface V40Error {
  code: V40ErrorCode
  message: string
  fieldErrors?: Record<string, string>
  retryable: boolean
  details?: Record<string, string | number | boolean | null>
}

export type V40AsyncResult<T> =
  | {
      ok: true
      data: T
      meta?: {
        revision: number
        updatedAtIso: string
        source: 'demo' | 'api' | 'test'
      }
    }
  | {
      ok: false
      error: V40Error
    }

export interface V40PageRequest {
  page: number
  pageSize: number
  sortBy?: string
  sortDir?: 'asc' | 'desc'
  search?: string
}

export interface V40PageResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface V40ContractMeta {
  contractId: string
  module: string
  version: string
  status: V40ContractStatus
  frontendSha: string
  backendSha: string | null
  lastReviewedAt: string
}

export interface V40MutationReceipt {
  id: string
  revision: number
  affectedIds: string[]
  message: string
  createdNotificationId?: string | null
  createdAuditId?: string | null
}
