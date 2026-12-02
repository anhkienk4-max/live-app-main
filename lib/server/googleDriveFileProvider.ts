import 'server-only'

import { Readable } from 'node:stream'
import { google, type drive_v3 } from 'googleapis'

import type { FileProviderMetadata, FileUploadInput, FileUploadResult } from '@/lib/files/fileProvider'
import { sanitizeFileName } from '@/lib/files/fileValidation'
import {
  createGoogleDriveAuth,
  isSyntheticDriveAllowed,
  GoogleDriveError,
  type GoogleDriveEnvironment,
  type GoogleDriveErrorCode,
} from '@/lib/server/googleDriveAuth'
import { DRIVE_FOLDER_MIME, normalizeGoogleDriveFileId, resolveGoogleDriveDestination, validateGoogleDriveFolder } from '@/lib/server/googleDriveDestination'
import { CloudFolderRef } from '@/lib/storage/types'
import { FolderCapableFileProvider } from '@/lib/storage/folderCapable'

const DEFAULT_RETRY_DELAY_MS = 100
const MAX_RETRIES = 2

type DriveFile = {
  id?: string | null
  name?: string | null
  mimeType?: string | null
  size?: string | null
  md5Checksum?: string | null
  parents?: string[] | null
  createdTime?: string | null
  modifiedTime?: string | null
  webViewLink?: string | null
  webContentLink?: string | null
  trashed?: boolean | null
  driveId?: string | null
  capabilities?: {
    canAddChildren?: boolean | null
    canEdit?: boolean | null
  } | null
}

type DriveFilesResource = {
  list(params: { q: string; spaces: string; fields: string; pageSize?: number; pageToken?: string; orderBy?: string; includeItemsFromAllDrives?: boolean; supportsAllDrives?: boolean }): Promise<{ data: { files?: DriveFile[] | null; nextPageToken?: string | null; incompleteSearch?: boolean | null } }>
  create(params: { requestBody: Record<string, unknown>; fields: string; media?: { mimeType: string; body: Readable }; supportsAllDrives?: boolean }): Promise<{ data: DriveFile }>
  get(params: { fileId: string; fields: string; supportsAllDrives?: boolean }): Promise<{ data: DriveFile }>
  get(params: { fileId: string; alt: 'media'; supportsAllDrives?: boolean }, options: { responseType: 'arraybuffer' }): Promise<{ data: ArrayBuffer }>
  update(params: { fileId: string; requestBody: Record<string, unknown>; fields: string; supportsAllDrives?: boolean }): Promise<{ data: DriveFile }>
}

export type GoogleDriveClient = { files: DriveFilesResource }

type GoogleDriveOptions = {
  env?: GoogleDriveEnvironment
  drive?: GoogleDriveClient
  retryDelayMs?: number
}

function statusOf(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const value = error as { code?: unknown; status?: unknown; response?: { status?: unknown } }
  const status = value.response?.status ?? value.status ?? value.code
  const parsed = typeof status === 'number' ? status : Number(status)
  return Number.isFinite(parsed) ? parsed : undefined
}

function isTransient(error: unknown): boolean {
  const status = statusOf(error)
  return status === 429 || (status !== undefined && status >= 500 && status <= 599)
}

function isAuthFailure(error: unknown): boolean {
  const status = statusOf(error)
  return status === 401 || status === 403
}

function isNetworkFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const code = (error as { code?: unknown }).code
  return ['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN'].includes(String(code))
}

function isReauthenticationFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const value = error as { response?: { status?: unknown; data?: { error?: unknown } } }
  return Number(value.response?.status) === 400 && String(value.response?.data?.error ?? '').toLowerCase() === 'invalid_grant'
}

function toDriveError(error: unknown, fallback: GoogleDriveErrorCode): GoogleDriveError {
  if (error instanceof GoogleDriveError) return error
  const status = statusOf(error)
  if (isReauthenticationFailure(error)) return new GoogleDriveError('GOOGLE_DRIVE_REAUTH_REQUIRED')
  if (status === 401) return new GoogleDriveError('GOOGLE_DRIVE_REAUTH_REQUIRED')
  if (status === 403) return new GoogleDriveError('GOOGLE_DRIVE_PERMISSION_DENIED')
  if (status === 404) return new GoogleDriveError(fallback)
  if (status === 429) return new GoogleDriveError('GOOGLE_DRIVE_RATE_LIMITED')
  if (status !== undefined && status >= 500 && status <= 599) return new GoogleDriveError('GOOGLE_DRIVE_PROVIDER_UNAVAILABLE')
  if (isNetworkFailure(error)) return new GoogleDriveError('GOOGLE_DRIVE_NETWORK_ERROR')
  if (isAuthFailure(error)) return new GoogleDriveError('GOOGLE_DRIVE_AUTH_FAILED')
  return new GoogleDriveError(fallback)
}

async function wait(ms: number): Promise<void> {
  if (ms <= 0) return
  await new Promise(resolve => setTimeout(resolve, ms))
}

function requiredRootFolderId(env: GoogleDriveEnvironment): string {
  const rootFolderId = env.GOOGLE_DRIVE_ROOT_FOLDER_ID?.trim()
  if (!rootFolderId) throw new GoogleDriveError('GOOGLE_DRIVE_NOT_CONFIGURED', 'Missing GOOGLE_DRIVE_ROOT_FOLDER_ID.')
  return rootFolderId
}

function queryName(name: string): string {
  return name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

function fileId(file: DriveFile, code: GoogleDriveErrorCode): string {
  if (!file.id) throw new GoogleDriveError(code)
  return file.id
}

function toSize(value: string | null | undefined): number | undefined {
  if (value === undefined || value === null) return undefined
  const size = Number(value)
  return Number.isSafeInteger(size) ? size : undefined
}

function toMetadata(file: DriveFile): FileProviderMetadata {
  const id = fileId(file, 'GOOGLE_DRIVE_FILE_NOT_FOUND')
  return {
    id,
    name: file.name ?? id,
    mime_type: file.mimeType ?? undefined,
    size_bytes: toSize(file.size),
    parent_ids: file.parents ?? [],
    kind: file.mimeType === DRIVE_FOLDER_MIME ? 'folder' : 'file',
    // Unknown provider metadata is not evidence that the file is active.
    trashed: typeof file.trashed === 'boolean' ? file.trashed : undefined,
    capabilities: file.capabilities ?? undefined,
    provider_metadata: {
      drive_file_id: id,
      parent_ids: file.parents ?? [],
      md5_checksum: file.md5Checksum ?? undefined,
      created_time: file.createdTime ?? undefined,
      modified_time: file.modifiedTime ?? undefined,
    },
  }
}

function validateSyntheticRootUrl(urlStr: string, env: GoogleDriveEnvironment): void {
  if (!isSyntheticDriveAllowed(env)) {
    throw new GoogleDriveError('GOOGLE_DRIVE_CONFIGURATION_ERROR', 'Synthetic Google Drive rootUrl is prohibited in production environments.')
  }
  let parsed: URL
  try {
    parsed = new URL(urlStr)
  } catch {
    throw new GoogleDriveError('GOOGLE_DRIVE_CONFIGURATION_ERROR', 'Invalid Google Drive rootUrl format.')
  }
  if (!['127.0.0.1', 'localhost'].includes(parsed.hostname)) {
    throw new GoogleDriveError('GOOGLE_DRIVE_CONFIGURATION_ERROR', 'Synthetic Google Drive rootUrl is only permitted on loopback (127.0.0.1 or localhost).')
  }
}

export function createGoogleDriveFileProvider(options: GoogleDriveOptions = {}): FolderCapableFileProvider {
  const env = options.env ?? process.env
  const rootFolderId = requiredRootFolderId(env)
  if (env.GOOGLE_DRIVE_ROOT_URL) {
    validateSyntheticRootUrl(env.GOOGLE_DRIVE_ROOT_URL, env)
    google.options({ rootUrl: env.GOOGLE_DRIVE_ROOT_URL })
  }
  const { auth, mode: authMode } = createGoogleDriveAuth(env)
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS
  const drive = options.drive ?? (google.drive({
    version: 'v3',
    auth: auth as Parameters<typeof google.drive>[0]['auth'],
    ...(env.GOOGLE_DRIVE_ROOT_URL ? { rootUrl: env.GOOGLE_DRIVE_ROOT_URL } : {}),
  }) as unknown as GoogleDriveClient)

  async function request<T>(operation: () => Promise<T>, fallback: GoogleDriveErrorCode): Promise<T> {
    let attempt = 0
    while (true) {
      try {
        return await operation()
      } catch (error) {
        if (!isTransient(error) || attempt >= MAX_RETRIES) throw toDriveError(error, fallback)
        await wait(retryDelayMs * 2 ** attempt)
        attempt += 1
      }
    }
  }

  async function findChildFolder(parentId: string, name: string): Promise<string | undefined> {
    const matches = new Set<string>()
    const visitedTokens = new Set<string>()
    let pageToken: string | undefined
    // Drive can return partial/empty pages before the final page. A unique
    // first-page match is not proof of uniqueness across the result set.
    for (let page = 0; page < 100; page += 1) {
      const response = await request(
        () => drive.files.list({
          q: `'${queryName(parentId)}' in parents and name = '${queryName(name)}' and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`,
          spaces: 'drive',
          fields: 'nextPageToken,incompleteSearch,files(id,name,mimeType,parents,trashed)',
          pageSize: 100,
          ...(pageToken ? { pageToken } : {}),
          orderBy: 'name,createdTime',
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
        }),
        'GOOGLE_DRIVE_UPLOAD_FAILED',
      )
      if (response.data.incompleteSearch === true) throw new GoogleDriveError('GOOGLE_DRIVE_RESPONSE_INVALID')
      for (const file of response.data.files ?? []) {
        if (file.name !== name || file.mimeType !== DRIVE_FOLDER_MIME || file.trashed === true) continue
        if (!file.id || file.parents?.length !== 1 || file.parents[0] !== parentId) {
          throw new GoogleDriveError('GOOGLE_DRIVE_RESPONSE_INVALID')
        }
        matches.add(file.id)
        if (matches.size > 1) throw new GoogleDriveError('GOOGLE_DRIVE_FOLDER_AMBIGUOUS')
      }
      const next = response.data.nextPageToken
      if (!next) return matches.values().next().value
      if (visitedTokens.has(next)) throw new GoogleDriveError('GOOGLE_DRIVE_RESPONSE_INVALID')
      visitedTokens.add(next)
      pageToken = next
    }
    throw new GoogleDriveError('GOOGLE_DRIVE_RESPONSE_INVALID')
  }

  async function resolveOrCreateUniqueFolder(parentId: string, name: string): Promise<string> {
    const existing = await findChildFolder(parentId, name)
    if (existing) {
      await assertUnderRoot(existing)
      return existing
    }
    let created: { data: DriveFile }
    try {
      // Folder create is not idempotent: a transient response can follow a
      // committed write. Never blindly retry the same create.
      created = await drive.files.create({
        requestBody: { name, mimeType: DRIVE_FOLDER_MIME, parents: [parentId] },
        fields: 'id,name,mimeType,parents,trashed',
        supportsAllDrives: true,
      })
    } catch (error) {
      const status = statusOf(error)
      if (status !== 409 && !isTransient(error) && !isNetworkFailure(error)) {
        throw toDriveError(error, 'GOOGLE_DRIVE_UPLOAD_FAILED')
      }
      const raced = await findChildFolder(parentId, name)
      if (!raced) throw toDriveError(error, 'GOOGLE_DRIVE_UPLOAD_FAILED')
      await assertUnderRoot(raced)
      return raced
    }
    const createdId = fileId(created.data, 'GOOGLE_DRIVE_UPLOAD_FAILED')
    if (created.data.name !== name || created.data.mimeType !== DRIVE_FOLDER_MIME
      || created.data.trashed === true || created.data.parents?.length !== 1 || created.data.parents[0] !== parentId) {
      throw new GoogleDriveError('GOOGLE_DRIVE_RESPONSE_INVALID')
    }
    // Even a successful create can race another successful create. Fail
    // closed rather than select a winner or delete another user's folder.
    const observed = await findChildFolder(parentId, name)
    if (observed !== createdId) throw new GoogleDriveError('GOOGLE_DRIVE_RESPONSE_INVALID')
    await assertUnderRoot(createdId)
    return createdId
  }

  async function resolveFolderPath(logicalPath: string): Promise<string> {
    const segments = logicalPath.split('/').filter(Boolean).map(sanitizeFileName)
    if (segments.length === 0) throw new GoogleDriveError('GOOGLE_DRIVE_UPLOAD_FAILED')
    let parentId = rootFolderId
    for (const segment of segments) {
      await request(() => validateGoogleDriveFolder(drive, parentId), 'GOOGLE_DRIVE_FOLDER_NOT_FOUND')
      // The shared Drive tree is mutable outside this process. Recheck
      // uniqueness every time rather than trust a stale in-memory cache.
      parentId = await resolveOrCreateUniqueFolder(parentId, segment)
    }
    return parentId
  }

  async function driveFile(externalFileId: string, fields: string): Promise<DriveFile> {
    const id = normalizeGoogleDriveFileId(externalFileId)
    const response = await request(
      () => drive.files.get({ fileId: id, fields, supportsAllDrives: true }),
      'GOOGLE_DRIVE_FILE_NOT_FOUND',
    )
    return response.data
  }

  async function assertUnderRoot(folderId: string): Promise<void> {
    let currentId = normalizeGoogleDriveFileId(folderId)
    const visited = new Set<string>()
    for (let depth = 0; depth < 32; depth += 1) {
      if (currentId === rootFolderId) return
      if (visited.has(currentId)) break
      visited.add(currentId)
      const folder = await driveFile(currentId, 'id,mimeType,trashed,parents')
      if (folder.id !== currentId || folder.mimeType !== DRIVE_FOLDER_MIME || folder.trashed === true) {
        throw new GoogleDriveError('GOOGLE_DRIVE_FOLDER_INVALID')
      }
      if (!folder.parents || folder.parents.length !== 1) break
      currentId = normalizeGoogleDriveFileId(folder.parents[0])
    }
    throw new GoogleDriveError('GOOGLE_DRIVE_FOLDER_OUTSIDE_ROOT')
  }

  async function contentBuffer(content: FileUploadInput['content']): Promise<Buffer> {
    if (content instanceof Uint8Array) return Buffer.from(content)
    if (content instanceof ArrayBuffer) return Buffer.from(new Uint8Array(content))
    if (typeof Blob !== 'undefined' && content instanceof Blob) return Buffer.from(await content.arrayBuffer())
    throw new GoogleDriveError('GOOGLE_DRIVE_UPLOAD_FAILED')
  }

  const provider: FolderCapableFileProvider = {
    name: 'google_drive',
    async upload(input): Promise<FileUploadResult> {
      const content = await contentBuffer(input.content)
      if (content.byteLength !== input.size_bytes) throw new GoogleDriveError('GOOGLE_DRIVE_UPLOAD_FAILED', 'File content size does not match metadata.')
      const destination = resolveGoogleDriveDestination(input.destination, rootFolderId)
      let parentId: string
      if (input.external_parent_id !== undefined) {
        const exactParentId = input.external_parent_id.trim()
        if (!exactParentId) throw new GoogleDriveError('GOOGLE_DRIVE_FOLDER_NOT_FOUND')
        const normalizedParentId = normalizeGoogleDriveFileId(exactParentId)
        if (destination.custom && destination.folderId !== normalizedParentId) {
          throw new GoogleDriveError('GOOGLE_DRIVE_FOLDER_URL_INVALID')
        }
        await request(() => validateGoogleDriveFolder(drive, normalizedParentId), 'GOOGLE_DRIVE_FOLDER_NOT_FOUND')
        await assertUnderRoot(normalizedParentId)
        parentId = normalizedParentId
      } else if (destination.custom) {
        await request(() => validateGoogleDriveFolder(drive, destination.folderId), 'GOOGLE_DRIVE_FOLDER_NOT_FOUND')
        await assertUnderRoot(destination.folderId)
        parentId = destination.folderId
      } else {
        parentId = await resolveFolderPath(input.logical_path)
      }
      const createOptions = env.GOOGLE_DRIVE_ROOT_URL ? { rootUrl: env.GOOGLE_DRIVE_ROOT_URL } : undefined
      const response = await request(
        () => (drive.files.create as unknown as (
          params: drive_v3.Params$Resource$Files$Create,
          options?: unknown
        ) => Promise<{ data: drive_v3.Schema$File }>)({
          requestBody: { name: sanitizeFileName(input.name), parents: [parentId] },
          media: { mimeType: input.mime_type, body: Readable.from([content]) },
          fields: 'id,name,mimeType,size,md5Checksum,parents,createdTime,modifiedTime,webViewLink,webContentLink',
          supportsAllDrives: true,
        }, createOptions),
        'GOOGLE_DRIVE_UPLOAD_FAILED',
      )
      const file = response.data
      const id = fileId(file, 'GOOGLE_DRIVE_UPLOAD_FAILED')
      // A receipt with more than one parent does not establish the requested destination.
      // Never persist a provider file under an unverified or ambiguous folder identity.
      if (file.parents?.length !== 1 || file.parents[0] !== parentId) {
        throw new GoogleDriveError('GOOGLE_DRIVE_UPLOAD_FAILED')
      }
      return {
        asset: {
          id,
          provider: 'google_drive',
          external_file_id: id,
          external_parent_id: parentId,
          name: file.name ?? sanitizeFileName(input.name),
          mime_type: file.mimeType ?? input.mime_type,
          size_bytes: toSize(file.size) ?? input.size_bytes,
          checksum_sha256: input.checksum_sha256,
          entity_type: input.entity_type,
          entity_id: input.entity_id,
          status: 'active',
          created_by: input.created_by,
          created_at: file.createdTime ?? new Date().toISOString(),
          provider_metadata: {
            drive_file_id: id,
            md5_checksum: file.md5Checksum ?? undefined,
            logical_path: input.logical_path,
            created_time: file.createdTime ?? undefined,
            modified_time: file.modifiedTime ?? undefined,
          },
        },
      }
    },
    async list(parentId) {
      const id = normalizeGoogleDriveFileId(parentId ?? rootFolderId)
      const response = await request(
        () => drive.files.list({
          q: `'${id}' in parents and trashed = false`,
          spaces: 'drive',
          fields: 'files(id,name,mimeType,size,md5Checksum,parents,createdTime,modifiedTime,trashed)',
          pageSize: 1000,
          orderBy: 'name,createdTime',
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
        }),
        'GOOGLE_DRIVE_RESPONSE_INVALID',
      )
      return (response.data.files ?? []).map(file => toMetadata(file))
    },
    async getMetadata(externalFileId) {
      return toMetadata(await driveFile(externalFileId, 'id,name,mimeType,size,md5Checksum,parents,createdTime,modifiedTime,trashed,capabilities(canAddChildren,canEdit)'))
    },
    async read(externalFileId) {
      const id = normalizeGoogleDriveFileId(externalFileId)
      const response = await request(
        () => drive.files.get(
          { fileId: id, alt: 'media', supportsAllDrives: true },
          { responseType: 'arraybuffer' },
        ),
        'GOOGLE_DRIVE_FILE_NOT_FOUND',
      )
      const value = (response as unknown as { data: unknown }).data
      if (value instanceof Uint8Array) return new Uint8Array(value)
      if (value instanceof ArrayBuffer) return new Uint8Array(value)
      if (Buffer.isBuffer(value)) return new Uint8Array(value)
      throw new GoogleDriveError('GOOGLE_DRIVE_RESPONSE_INVALID')
    },
    async getViewUrl(externalFileId) {
      const file = await driveFile(externalFileId, 'id,webViewLink')
      const id = fileId(file, 'GOOGLE_DRIVE_FILE_NOT_FOUND')
      return file.webViewLink ?? `https://drive.google.com/open?id=${encodeURIComponent(id)}`
    },
    async getDownloadUrl(externalFileId) {
      const file = await driveFile(externalFileId, 'id')
      const id = fileId(file, 'GOOGLE_DRIVE_FILE_NOT_FOUND')
      return `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`
    },
    normalizeId(value) {
      return normalizeGoogleDriveFileId(value)
    },
    async delete(externalFileId) {
      try {
        const id = normalizeGoogleDriveFileId(externalFileId)
        await request(
          () => drive.files.update({ fileId: id, requestBody: { trashed: true }, fields: 'id,trashed', supportsAllDrives: true }),
          'GOOGLE_DRIVE_DELETE_FAILED',
        )
      } catch (error) {
        if (error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FILE_NOT_FOUND') {
          throw new GoogleDriveError('GOOGLE_DRIVE_DELETE_FAILED')
        }
        throw error
      }
    },
    async healthCheck() {
      let file: DriveFile
      try {
        file = await driveFile(rootFolderId, 'id,name,mimeType,trashed,driveId,capabilities(canAddChildren)')
      } catch (error) {
        if (error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FILE_NOT_FOUND') {
          throw new GoogleDriveError('GOOGLE_DRIVE_ROOT_FOLDER_INVALID')
        }
        throw error
      }
      if (file.mimeType !== DRIVE_FOLDER_MIME || file.trashed) throw new GoogleDriveError('GOOGLE_DRIVE_ROOT_FOLDER_INVALID')
      if (authMode === 'service_account' && !file.driveId) {
        throw new GoogleDriveError('GOOGLE_DRIVE_ROOT_FOLDER_INVALID', 'Service-account mode requires a Shared Drive root folder.')
      }
      return {
        ok: true,
        provider: 'google_drive',
        root_readable: true,
        root_can_add_children: file.capabilities?.canAddChildren ?? null,
      }
    },
    async ensureFolder(parentId: string, name: string): Promise<CloudFolderRef> {
      const id = normalizeGoogleDriveFileId(parentId)
      await request(() => validateGoogleDriveFolder(drive, id), 'GOOGLE_DRIVE_FOLDER_NOT_FOUND')
      await assertUnderRoot(id)
      const folderId = await resolveOrCreateUniqueFolder(id, name)
      return { provider: 'google_drive', id: folderId, name, parentId: id }
    },
  }
  return provider
}
