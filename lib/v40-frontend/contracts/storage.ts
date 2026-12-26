import type { V40AsyncResult, V40MutationReceipt } from './common'

export type V40StorageProviderType =
  | 'demo_local'
  | 'google_drive'
  | 'onedrive'
  | 'supabase_storage'

export interface V40StorageProviderStatus {
  provider: V40StorageProviderType
  configured: boolean
  available: boolean
  isSimulatedDemo: boolean
  rootReadable: boolean
  canUpload: boolean
  publicAccess: boolean
  notice: string
}

export interface V40StorageRoutingRule {
  id: string
  category: 'attendance' | 'reports' | 'brand_assets' | 'imports' | 'general'
  folderTemplate: string
  targetProvider: V40StorageProviderType
  accessPolicy: 'private_acl' | 'scoped_team' | 'admin_only'
  enabled: boolean
}

export interface V40StorageResourceEntry {
  id: string
  resourceType: 'brand' | 'shift' | 'report' | 'attendance' | 'general'
  resourceId: string
  resourceLabel: string
  folderPath: string
  fileCount: number
  provider: V40StorageProviderType
}

export interface V40StorageAccessCapabilities {
  canView: boolean
  canPreview: boolean
  canDownload: boolean
  canUpload: boolean
  canAttach: boolean
  canDelete: boolean
  canManageAcl: boolean
}

export interface V40StorageValidationRules {
  maxSizeBytes: number
  allowedMimeTypes: string[]
  allowedExtensions: string[]
}

export interface V40StorageValidationResult {
  valid: boolean
  reason?: string
}

export interface V40StorageFile {
  id: string
  folderPath: string
  name: string
  mimeType: string
  sizeBytes: number
  sha256: string
  updatedAtIso: string
  uploaderId: string
  uploaderName: string
  linkedShiftId: string | null
  linkedBrandId: string | null
  linkedBrandName: string | null
  attachmentTarget: string | null
  provider: V40StorageProviderType
  isSimulatedDemo: boolean
  version: number
  accessCapabilities: V40StorageAccessCapabilities
}

export type V40StorageUploadPayload =
  | {
      kind: 'file_blob'
      file: Blob
      fileName: string
      mimeType: string
      sizeBytes: number
    }
  | {
      kind: 'upload_session_ref'
      uploadSessionId: string
      fileName: string
      mimeType: string
      sizeBytes: number
      sha256?: string
    }

export interface V40StorageUploadInput {
  folderPath: string
  payload: V40StorageUploadPayload
  linkedShiftId?: string | null
  linkedBrandId?: string | null
  attachmentTarget?: string | null
  clientUploadId?: string
}

export interface V40StorageUploadProgress {
  uploadId: string
  loadedBytes: number
  totalBytes: number
  percent: number
  phase: 'validating' | 'uploading' | 'finalizing' | 'completed' | 'cancelled' | 'failed'
}

export interface V40StorageUploadOptions {
  onProgress?: (progress: V40StorageUploadProgress) => void
  signal?: AbortSignal
}

export interface V40StorageTransferReference {
  fileId: string
  url: string
  expiresAtIso: string
  disposition: 'inline' | 'attachment'
  isSimulatedDemo: boolean
}

export interface V40StorageHistoryEntry {
  id: string
  fileId: string
  action: 'upload' | 'preview' | 'download' | 'attach' | 'update_metadata' | 'delete' | 'retry' | 'cancel'
  actorId: string
  actorName: string
  timestampIso: string
  summary: string
}

export interface V40StorageDataSource {
  getProviderStatus(): Promise<V40AsyncResult<V40StorageProviderStatus>>
  listRoutingRules(): Promise<V40AsyncResult<V40StorageRoutingRule[]>>
  listResourceRegistry(): Promise<V40AsyncResult<V40StorageResourceEntry[]>>
  listFiles(folderPath?: string): Promise<V40AsyncResult<V40StorageFile[]>>
  getValidationRules(): Promise<V40AsyncResult<V40StorageValidationRules>>
  validateFile(input: {
    fileName: string
    mimeType: string
    sizeBytes: number
  }): Promise<V40AsyncResult<V40StorageValidationResult>>
  uploadFile(
    input: V40StorageUploadInput,
    options?: V40StorageUploadOptions,
  ): Promise<V40AsyncResult<V40StorageFile>>
  cancelUpload(uploadId: string): Promise<V40AsyncResult<V40MutationReceipt>>
  retryUpload(
    uploadId: string,
    options?: V40StorageUploadOptions,
  ): Promise<V40AsyncResult<V40StorageFile>>
  getDownloadReference(fileId: string): Promise<V40AsyncResult<V40StorageTransferReference>>
  getPreviewReference(fileId: string): Promise<V40AsyncResult<V40StorageTransferReference>>
  attachFile(input: {
    fileId: string
    expectedVersion: number
    linkedShiftId?: string | null
    linkedBrandId?: string | null
    attachmentTarget?: string | null
  }): Promise<V40AsyncResult<V40StorageFile>>
  updateFileMetadata(input: {
    fileId: string
    expectedVersion: number
    name?: string
    folderPath?: string
  }): Promise<V40AsyncResult<V40StorageFile>>
  listFileHistory(fileId?: string): Promise<V40AsyncResult<V40StorageHistoryEntry[]>>
  getAccessCapabilities(fileId?: string): Promise<V40AsyncResult<V40StorageAccessCapabilities>>
  deleteFile(input: {
    fileId: string
    expectedVersion: number
  }): Promise<V40AsyncResult<V40MutationReceipt>>
}
