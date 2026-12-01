import assert from 'node:assert/strict'
import test from 'node:test'
import { Readable } from 'node:stream'

import { createFileStorageService } from '@/lib/services/fileStorageService'
import type { FileUploadInput } from '@/lib/files/fileProvider'
import { FileProviderError } from '@/lib/server/fileProviderResolver'
import { createGoogleDriveFileProvider } from '@/lib/server/googleDriveFileProvider'
import {
  createGoogleDriveAuthorizationUrl,
  createGoogleDriveAuth,
  createGoogleDriveOAuthState,
  exchangeGoogleDriveAuthorizationCode,
  GoogleDriveError,
  resolveGoogleDriveAuthMode,
  resolveGoogleDriveOAuthRedirectUri,
  validateGoogleDriveOAuthState,
} from '@/lib/server/googleDriveAuth'
import { normalizeGoogleDriveFileId, parseGoogleDriveFolderUrl, validateGoogleDriveFolder } from '@/lib/server/googleDriveDestination'

const env = {
  NODE_ENV: 'production',
  GOOGLE_DRIVE_AUTH_MODE: 'oauth_refresh_token',
  GOOGLE_DRIVE_CLIENT_ID: 'client-id',
  GOOGLE_DRIVE_CLIENT_SECRET: 'client-secret',
  GOOGLE_DRIVE_REFRESH_TOKEN: 'refresh-token',
  GOOGLE_DRIVE_ROOT_FOLDER_ID: 'root-folder',
}

const serviceAccountEnv = {
  NODE_ENV: 'production',
  GOOGLE_DRIVE_AUTH_MODE: 'service_account',
  GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL: 'storage@example.iam.gserviceaccount.com',
  GOOGLE_DRIVE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nkey\\n-----END PRIVATE KEY-----',
  GOOGLE_DRIVE_ROOT_FOLDER_ID: 'root-folder',
}

const input: FileUploadInput = {
  name: '../báo cáo.png',
  mime_type: 'image/png',
  size_bytes: 4,
  content: new Uint8Array([1, 2, 3, 4]),
  checksum_sha256: 'a'.repeat(64),
  entity_type: 'report',
  entity_id: 'report-1',
  created_by: 'business-user-1',
  logical_path: 'LiveStreamOps/reports/2026/08/report-1',
}

type FakeDriveFile = {
  id?: string
  name?: string
  mimeType?: string
  size?: string
  md5Checksum?: string
  parents?: string[]
  webViewLink?: string
  trashed?: boolean
  driveId?: string
  capabilities?: { canAddChildren?: boolean; canEdit?: boolean }
}

type FakeState = {
  folderIds: Map<string, string>
  folderRows: Map<string, FakeDriveFile[]>
  folderLookupSequences: Map<string, FakeDriveFile[][]>
  folderCreates: number
  folderCreateAttempts: number
  failFolderCreates: number
  uploaded?: Record<string, unknown>
  uploadBodies: Array<{ body: Readable; hasPipe: boolean; content: Buffer }>
  trashed?: boolean
  listCalls: number
  uploadCalls: number
  failUpload429: number
  rootMimeType: string
  rootCanAddChildren?: boolean
  rootDriveId?: string
  customFolder?: { id?: string; mimeType: string; trashed?: boolean; driveId?: string; parents?: string[]; capabilities?: { canAddChildren?: boolean; canEdit?: boolean } }
  allDriveFlags: { list: boolean; create: boolean; get: boolean; update: boolean }
  readData: unknown
  mediaGetCalls: Array<{
    params: { fileId: string; alt: 'media'; supportsAllDrives?: boolean }
    options: { responseType: 'arraybuffer' }
  }>
}

function fakeDrive(state: FakeState) {
  function get(params: { fileId: string; fields: string; supportsAllDrives?: boolean }): Promise<{ data: FakeDriveFile }>
  function get(params: { fileId: string; alt: 'media'; supportsAllDrives?: boolean }, options: { responseType: 'arraybuffer' }): Promise<{ data: ArrayBuffer }>
  async function get(
    params: { fileId: string; fields?: string; alt?: 'media'; supportsAllDrives?: boolean },
    options?: { responseType: 'arraybuffer' },
  ): Promise<{ data: FakeDriveFile | ArrayBuffer }> {
    state.allDriveFlags.get = params.supportsAllDrives === true
    if ('responseType' in params) throw new Error('responseType must be passed as request options')
    if (params.fileId === 'missing') {
      throw Object.assign(new Error('not found'), { response: { status: 404 } })
    }
    if (params.fileId === 'root-folder') return { data: { id: 'root-folder', name: 'Root', mimeType: state.rootMimeType, trashed: false, driveId: state.rootDriveId, capabilities: { canAddChildren: state.rootCanAddChildren ?? true } } }
    if (params.fileId === 'custom-folder' && state.customFolder) {
      return { data: { id: 'custom-folder', name: 'Custom', parents: ['root-folder'], ...state.customFolder } }
    }
    if (params.fileId === 'parent') {
      return { data: { id: 'parent', name: 'Parent', mimeType: 'application/vnd.google-apps.folder', parents: ['root-folder'], capabilities: { canAddChildren: true } } }
    }
    if (params.fileId === 'foreign-root') {
      return { data: { id: 'foreign-root', name: 'Foreign root', mimeType: 'application/vnd.google-apps.folder', parents: [] } }
    }
    const listedFolder = [...state.folderRows.values()].flat().find(file => file.id === params.fileId)
    if (listedFolder) return { data: listedFolder }
    const createdFolder = [...state.folderIds.entries()].find(([, id]) => id === params.fileId)
    if (createdFolder) {
      const [parent, name] = createdFolder[0].split('/')
      return { data: { id: params.fileId, name, mimeType: 'application/vnd.google-apps.folder', parents: [parent], capabilities: { canAddChildren: true } } }
    }
    if (params.alt === 'media') {
      if (!options) throw new Error('media requests require transport options')
      state.mediaGetCalls.push({ params, options })
      return { data: state.readData as ArrayBuffer }
    }
    return { data: { id: params.fileId, name: 'báo cáo.png', mimeType: 'image/png', size: '4', md5Checksum: 'md5', parents: ['folder-3'], webViewLink: 'https://drive.google.com/file/d/drive-file-1/view' } }
  }

  return {
    files: {
      async list(params: { q: string; supportsAllDrives?: boolean; includeItemsFromAllDrives?: boolean }) {
        state.listCalls += 1
        state.allDriveFlags.list = params.supportsAllDrives === true && params.includeItemsFromAllDrives === true
        const name = params.q.includes(" and name = '")
          ? params.q.split(" and name = '")[1]?.split("' and mimeType")[0] ?? ''
          : ''
        const parent = params.q.match(/'([^']+)' in parents/)?.[1] ?? ''
        if (!params.q.includes("name = '")) return { data: { files: [{ id: 'drive-file-1', name: 'report.png', mimeType: 'image/png', size: '4', parents: [parent] }, { id: 'folder-3', name: 'Folder', mimeType: 'application/vnd.google-apps.folder', parents: [parent] }] } }
        const key = `${parent}/${name}`
        const sequence = state.folderLookupSequences.get(key)
        const sequencedRows = sequence?.shift()
        if (sequencedRows) return { data: { files: sequencedRows } }
        const configuredRows = state.folderRows.get(key)
        if (configuredRows) return { data: { files: configuredRows } }
        const id = state.folderIds.get(key)
        return { data: { files: id ? [{ id, name, mimeType: 'application/vnd.google-apps.folder', parents: [parent], trashed: false }] : [] } }
      },
      async create(params: { requestBody: Record<string, unknown>; media?: { mimeType: string; body: Readable }; supportsAllDrives?: boolean }) {
        state.allDriveFlags.create = params.supportsAllDrives === true
        if (params.media) {
          state.uploadCalls += 1
          const chunks: Buffer[] = []
          for await (const chunk of params.media.body) chunks.push(Buffer.from(chunk))
          state.uploadBodies.push({ body: params.media.body, hasPipe: typeof params.media.body.pipe === 'function', content: Buffer.concat(chunks) })
          if (state.failUpload429 > 0) {
            state.failUpload429 -= 1
            const error = Object.assign(new Error('rate limited'), { response: { status: 429 } })
            throw error
          }
          state.uploaded = { ...params.requestBody, mimeType: params.media.mimeType, content: state.uploadBodies.at(-1)?.content }
          return { data: { id: 'drive-file-1', name: params.requestBody.name as string, mimeType: params.media.mimeType, size: '4', md5Checksum: 'md5', parents: params.requestBody.parents as string[], createdTime: '2026-08-30T00:00:00.000Z' } }
        }
        state.folderCreateAttempts += 1
        if (state.failFolderCreates > 0) {
          state.failFolderCreates -= 1
          throw Object.assign(new Error('folder already exists'), { response: { status: 409 } })
        }
        state.folderCreates += 1
        const id = `folder-${state.folderCreates}`
        const parent = (params.requestBody.parents as string[])[0]
        state.folderIds.set(`${parent}/${params.requestBody.name as string}`, id)
        return { data: { id, name: params.requestBody.name as string, mimeType: 'application/vnd.google-apps.folder', parents: [parent] } }
      },
      get,
      async update(params: { fileId: string; requestBody: Record<string, unknown>; supportsAllDrives?: boolean }) {
        state.allDriveFlags.update = params.supportsAllDrives === true
        state.trashed = params.requestBody.trashed === true
        return { data: { id: params.fileId, trashed: state.trashed } }
      },
    },
  }
}

function state(): FakeState {
  return {
    folderIds: new Map(),
    folderRows: new Map(),
    folderLookupSequences: new Map(),
    folderCreates: 0,
    folderCreateAttempts: 0,
    failFolderCreates: 0,
    uploadBodies: [],
    listCalls: 0,
    uploadCalls: 0,
    failUpload429: 0,
    rootMimeType: 'application/vnd.google-apps.folder',
    rootCanAddChildren: true,
    allDriveFlags: { list: false, create: false, get: false, update: false },
    readData: new Uint8Array([1, 2, 3, 4]),
    mediaGetCalls: [],
  }
}

test('OAuth refresh-token mode is the default and requires every credential', () => {
  assert.equal(resolveGoogleDriveAuthMode({ NODE_ENV: 'production' }), 'oauth_refresh_token')
  assert.throws(() => createGoogleDriveAuth({ NODE_ENV: 'production' }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_NOT_CONFIGURED')
  assert.throws(() => createGoogleDriveAuth({ ...env, GOOGLE_DRIVE_CLIENT_ID: '' }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_NOT_CONFIGURED')
  assert.throws(() => createGoogleDriveAuth({ ...env, GOOGLE_DRIVE_CLIENT_SECRET: '' }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_NOT_CONFIGURED')
  assert.throws(() => createGoogleDriveAuth({ ...env, GOOGLE_DRIVE_REFRESH_TOKEN: '' }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_NOT_CONFIGURED')
})

test('OAuth state, redirect and code exchange are validated without exposing secrets', async () => {
  const testEnv = { ...env, NODE_ENV: 'test' }
  const state = createGoogleDriveOAuthState()
  assert.equal(state.length > 20, true)
  assert.equal(resolveGoogleDriveOAuthRedirectUri(testEnv), 'http://127.0.0.1:53682/oauth2callback')
  const authorizationUrl = createGoogleDriveAuthorizationUrl({ env: testEnv, state })
  assert.equal(new URL(authorizationUrl).searchParams.get('state'), state)
  assert.throws(() => validateGoogleDriveOAuthState('wrong', state), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_OAUTH_STATE_INVALID')

  let exchangedCode = ''
  const oauthClient = {
    generateAuthUrl: () => 'https://accounts.google.com/o/oauth2/auth',
    async getToken(code: string) {
      exchangedCode = code
      return { tokens: { refresh_token: 'refresh-token', expiry_date: 123 } }
    },
  }
  const tokens = await exchangeGoogleDriveAuthorizationCode({ env: testEnv, code: ' auth-code ', expectedState: state, receivedState: state, oauthClient })
  assert.equal(exchangedCode, 'auth-code')
  assert.deepEqual(tokens, { refresh_token: 'refresh-token', expiry_date: 123 })
  await assert.rejects(() => exchangeGoogleDriveAuthorizationCode({ env: testEnv, code: 'auth-code', expectedState: state, receivedState: 'wrong', oauthClient }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_OAUTH_STATE_INVALID')
})

test('revoked OAuth grants normalize to re-authentication-required', async () => {
  const oauthClient = {
    generateAuthUrl: () => 'https://accounts.google.com/o/oauth2/auth',
    async getToken() {
      throw Object.assign(new Error('invalid grant'), { response: { status: 400, data: { error: 'invalid_grant' } } })
    },
  }
  await assert.rejects(() => exchangeGoogleDriveAuthorizationCode({ env: { ...env, NODE_ENV: 'test' }, code: 'auth-code', oauthClient }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_REAUTH_REQUIRED')
})

test('Google OAuth client refreshes an expired token and retries the API once', async () => {
  const auth = createGoogleDriveAuth(env).auth as {
    credentials: { access_token?: string; refresh_token?: string; expiry_date?: number }
    forceRefreshOnFailure: boolean
    transporter: { request(options: { url?: string | URL }): Promise<unknown> }
    request(options: { url: string; method: string }): Promise<unknown>
  }
  auth.credentials = { access_token: 'expired-access-token', refresh_token: 'refresh-token', expiry_date: Date.now() + 600_000 }
  auth.forceRefreshOnFailure = true
  let refreshRequests = 0
  let apiRequests = 0
  auth.transporter.request = async (options) => {
    if (String(options.url).includes('/token')) {
      refreshRequests += 1
      return { data: { access_token: 'fresh-access-token', expires_in: 3600, token_type: 'Bearer' }, status: 200, config: {}, headers: {} }
    }
    apiRequests += 1
    if (apiRequests === 1) throw Object.assign(new Error('expired'), { response: { status: 401, config: { data: undefined } } })
    return { data: { ok: true }, status: 200, config: {}, headers: {} }
  }
  const result = await auth.request({ url: 'https://www.googleapis.com/drive/v3/files', method: 'GET' })
  assert.deepEqual((result as { data: unknown }).data, { ok: true })
  assert.equal(refreshRequests, 1)
  assert.equal(apiRequests, 2)
})

test('production OAuth redirects fail closed unless HTTPS is explicitly configured', () => {
  assert.throws(() => resolveGoogleDriveOAuthRedirectUri({ NODE_ENV: 'production' }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_NOT_CONFIGURED')
  assert.throws(() => resolveGoogleDriveOAuthRedirectUri({ NODE_ENV: 'production', GOOGLE_DRIVE_OAUTH_REDIRECT_URI: 'http://example.test/callback' }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_AUTH_FAILED')
  assert.equal(resolveGoogleDriveOAuthRedirectUri({ NODE_ENV: 'production', GOOGLE_DRIVE_OAUTH_REDIRECT_URI: 'https://app.example.test/auth/google/callback' }), 'https://app.example.test/auth/google/callback')
})

test('OAuth client receives the refresh token without a browser OAuth flow', () => {
  const result = createGoogleDriveAuth(env)
  assert.equal(result.mode, 'oauth_refresh_token')
  assert.equal((result.auth as { credentials?: { refresh_token?: string } }).credentials?.refresh_token, 'refresh-token')
})

test('service-account mode is explicit and malformed keys fail closed', () => {
  assert.equal(resolveGoogleDriveAuthMode(serviceAccountEnv), 'service_account')
  assert.equal(createGoogleDriveAuth(serviceAccountEnv).mode, 'service_account')
  assert.throws(() => createGoogleDriveAuth({ ...serviceAccountEnv, GOOGLE_DRIVE_PRIVATE_KEY: 'not-a-pem' }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_AUTH_FAILED')
  assert.throws(() => createGoogleDriveAuth({ ...serviceAccountEnv, GOOGLE_DRIVE_AUTH_MODE: 'invalid' }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_AUTH_FAILED')
  assert.throws(() => createGoogleDriveAuth({ ...serviceAccountEnv, GOOGLE_DRIVE_AUTH_MODE: undefined }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_NOT_CONFIGURED')
  assert.throws(() => createGoogleDriveAuth({ NODE_ENV: 'production', GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL: serviceAccountEnv.GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL, GOOGLE_DRIVE_PRIVATE_KEY: serviceAccountEnv.GOOGLE_DRIVE_PRIVATE_KEY }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_NOT_CONFIGURED')
})

test('root folder configuration is required independently of auth mode', () => {
  assert.throws(() => createGoogleDriveFileProvider({ env: { ...env, GOOGLE_DRIVE_ROOT_FOLDER_ID: '' } }), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_NOT_CONFIGURED')
})

test('supported Google Drive folder URL formats resolve deterministically', () => {
  assert.equal(parseGoogleDriveFolderUrl('https://drive.google.com/drive/folders/folder-123'), 'folder-123')
  assert.equal(parseGoogleDriveFolderUrl('https://drive.google.com/drive/u/0/folders/folder-123?usp=sharing'), 'folder-123')
  assert.equal(parseGoogleDriveFolderUrl('https://drive.google.com/open?id=folder-123'), 'folder-123')
})

test('Google Drive file and Docs URLs normalize to provider IDs', () => {
  assert.equal(normalizeGoogleDriveFileId('drive-file-1'), 'drive-file-1')
  assert.equal(normalizeGoogleDriveFileId('https://drive.google.com/file/d/drive-file-1/view'), 'drive-file-1')
  assert.equal(normalizeGoogleDriveFileId('https://drive.google.com/open?id=drive-file-1'), 'drive-file-1')
  assert.equal(normalizeGoogleDriveFileId('https://docs.google.com/spreadsheets/d/sheet-1/edit'), 'sheet-1')
  for (const value of ['https://drive.google.com/drive/folders/folder-1', 'https://example.com/file/d/file-1', 'bad id']) {
    assert.throws(() => normalizeGoogleDriveFileId(value), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FILE_ID_INVALID')
  }
})

test('malformed, non-Drive and file URLs are rejected', () => {
  for (const value of [
    'not a URL',
    'https://example.com/drive/folders/folder-123',
    'https://drive.google.com/file/d/file-123/view',
    'https://drive.google.com/drive/folders/',
    'https://drive.google.com/drive/folders/bad%20id',
  ]) {
    assert.throws(() => parseGoogleDriveFolderUrl(value), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FOLDER_URL_INVALID')
  }
})

test('custom folder validation rejects missing, non-folder, trashed and read-only targets', async () => {
  const cases = [
    { expected: 'GOOGLE_DRIVE_FOLDER_NOT_FOUND' as const, configure: () => undefined, id: 'missing' },
    { expected: 'GOOGLE_DRIVE_FOLDER_INVALID' as const, configure: (target: FakeState) => { target.customFolder = { mimeType: 'text/plain' } }, id: 'custom-folder' },
    { expected: 'GOOGLE_DRIVE_FOLDER_INVALID' as const, configure: (target: FakeState) => { target.customFolder = { mimeType: 'application/vnd.google-apps.folder', trashed: true } }, id: 'custom-folder' },
    { expected: 'GOOGLE_DRIVE_FOLDER_NOT_WRITABLE' as const, configure: (target: FakeState) => { target.customFolder = { mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: false, canEdit: false } } }, id: 'custom-folder' },
  ]
  for (const item of cases) {
    const driveState = state()
    item.configure(driveState)
    const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
    await assert.rejects(
      () => provider.upload({ ...input, destination: { provider: 'google_drive', external_folder_id: item.id } }),
      (error: unknown) => error instanceof GoogleDriveError && error.code === item.expected,
    )
  }
})

test('writable custom folder is accepted and receives the file directly', async () => {
  const driveState = state()
  driveState.customFolder = {
    mimeType: 'application/vnd.google-apps.folder',
    capabilities: { canAddChildren: true, canEdit: true },
  }
  const folder = await validateGoogleDriveFolder(fakeDrive(driveState), 'custom-folder')
  assert.equal(folder.id, 'custom-folder')
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  await provider.upload({ ...input, destination: { provider: 'google_drive', folder_url: 'https://drive.google.com/drive/folders/custom-folder' } })
  assert.deepEqual(driveState.uploaded?.parents, ['custom-folder'])
  assert.equal(driveState.folderCreates, 0)
  assert.equal(driveState.allDriveFlags.get, true)
  assert.equal(driveState.allDriveFlags.create, true)
})

test('invalid custom destination never falls back to the managed root', async () => {
  const driveState = state()
  driveState.customFolder = { mimeType: 'text/plain' }
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  await assert.rejects(
    () => provider.upload({ ...input, destination: { provider: 'google_drive', external_folder_id: 'custom-folder' } }),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FOLDER_INVALID',
  )
  assert.equal(driveState.folderCreates, 0)
  assert.equal(driveState.uploadCalls, 0)
})

test('custom folder outside the configured root is rejected before upload', async () => {
  const driveState = state()
  driveState.customFolder = {
    mimeType: 'application/vnd.google-apps.folder',
    parents: ['foreign-root'],
    capabilities: { canAddChildren: true, canEdit: true },
  }
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  await assert.rejects(
    () => provider.upload({ ...input, destination: { provider: 'google_drive', external_folder_id: 'custom-folder' } }),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FOLDER_OUTSIDE_ROOT',
  )
  assert.equal(driveState.uploadCalls, 0)
})

test('custom folder ancestry rejects a provider response for a different folder ID before upload', async () => {
  const driveState = state()
  driveState.customFolder = {
    id: 'different-folder',
    mimeType: 'application/vnd.google-apps.folder',
    trashed: false,
    capabilities: { canAddChildren: true },
  }
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  await assert.rejects(
    () => provider.upload({ ...input, external_parent_id: 'custom-folder' }),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FOLDER_INVALID',
  )
  assert.equal(driveState.uploadCalls, 0)
  assert.equal(driveState.folderCreateAttempts, 0)
})

test('upload rejects ambiguous provider parent receipts regardless of ordering', async () => {
  for (const parents of [['custom-folder', 'foreign-root'], ['foreign-root', 'custom-folder'], ['foreign-root'], []]) {
    const driveState = state()
    driveState.customFolder = { mimeType: 'application/vnd.google-apps.folder', trashed: false, capabilities: { canAddChildren: true } }
    const drive = fakeDrive(driveState)
    const provider = createGoogleDriveFileProvider({
      env, retryDelayMs: 0,
      drive: { ...drive, files: { ...drive.files,
        async create(params: Parameters<typeof drive.files.create>[0]) {
          const result = await drive.files.create(params)
          return { data: { ...result.data, parents } }
        },
      } },
    })
    await assert.rejects(
      () => provider.upload({ ...input, external_parent_id: 'custom-folder' }),
      (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_UPLOAD_FAILED',
    )
    assert.equal(driveState.uploadCalls, 1)
    assert.equal(driveState.trashed, undefined, 'do not delete a file whose destination was not verified')
  }
})

test('exact external parent uploads directly and never materializes logical_path', async () => {
  const driveState = state()
  driveState.customFolder = {
    mimeType: 'application/vnd.google-apps.folder',
    capabilities: { canAddChildren: true, canEdit: true },
  }
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  await provider.upload({
    ...input,
    logical_path: 'LiveStreamOps/reports/2026/10/report-1/dashboard',
    external_parent_id: 'custom-folder',
    destination: { provider: 'google_drive' },
  })
  assert.equal(driveState.folderCreates, 0)
  assert.equal(driveState.listCalls, 0)
  assert.deepEqual(driveState.uploaded?.parents, ['custom-folder'])
})

test('health check validates the configured root folder', async () => {
  const valid = createGoogleDriveFileProvider({ env, drive: fakeDrive(state()) })
  assert.deepEqual(await valid.healthCheck(), {
    ok: true,
    provider: 'google_drive',
    root_readable: true,
    root_can_add_children: true,
  })
  const invalidState = state()
  invalidState.rootMimeType = 'text/plain'
  const invalid = createGoogleDriveFileProvider({ env, drive: fakeDrive(invalidState) })
  await assert.rejects(() => invalid.healthCheck(), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_ROOT_FOLDER_INVALID')
})

test('health check reads root child capability without creating folders', async () => {
  const driveState = state()
  driveState.rootCanAddChildren = false
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState) })

  assert.deepEqual(await provider.healthCheck(), {
    ok: true,
    provider: 'google_drive',
    root_readable: true,
    root_can_add_children: false,
  })
  assert.equal(driveState.allDriveFlags.get, true)
  assert.equal(driveState.folderCreateAttempts, 0)
  assert.equal(driveState.folderCreates, 0)
})

test('folder resolution is deterministic and idempotent under the configured root', async () => {
  const driveState = state()
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  await provider.upload(input)
  const createsAfterFirstUpload = driveState.folderCreates
  const lookupsAfterFirstUpload = driveState.listCalls
  await provider.upload(input)
  assert.equal(createsAfterFirstUpload, 5)
  assert.equal(driveState.folderCreates, createsAfterFirstUpload)
  assert.equal(driveState.listCalls, lookupsAfterFirstUpload + 5, 'each path segment rechecks uniqueness against the current provider state')
  assert.equal(driveState.uploadCalls, 2)
})

test('ensureFolder fails closed when multiple active exact-name child folders exist', async () => {
  const driveState = state()
  driveState.folderRows.set('parent/Reports', [
    { id: 'duplicate-a', name: 'Reports', mimeType: 'application/vnd.google-apps.folder', parents: ['parent'], trashed: false },
    { id: 'duplicate-b', name: 'Reports', mimeType: 'application/vnd.google-apps.folder', parents: ['parent'], trashed: false },
    { id: 'trashed-duplicate', name: 'Reports', mimeType: 'application/vnd.google-apps.folder', parents: ['parent'], trashed: true },
  ])
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })

  await assert.rejects(
    () => provider.ensureFolder('parent', 'Reports'),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FOLDER_AMBIGUOUS',
  )
  assert.equal(driveState.folderCreates, 0)
  assert.equal(driveState.folderCreateAttempts, 0)
  assert.equal(driveState.uploadCalls, 0)
})

test('ensureFolder reuses one active exact-name child folder', async () => {
  const driveState = state()
  driveState.folderRows.set('parent/Reports', [
    { id: 'existing-folder', name: 'Reports', mimeType: 'application/vnd.google-apps.folder', parents: ['parent'], trashed: false },
    { id: 'trashed-duplicate', name: 'Reports', mimeType: 'application/vnd.google-apps.folder', parents: ['parent'], trashed: true },
  ])
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })

  assert.deepEqual(await provider.ensureFolder('parent', 'Reports'), {
    provider: 'google_drive', id: 'existing-folder', name: 'Reports', parentId: 'parent',
  })
  assert.equal(driveState.folderCreates, 0)
})

test('a later ambiguity lookup rejects a previously unique folder', async () => {
  const driveState = state()
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  await provider.upload(input)
  const firstUploadLookups = driveState.listCalls
  driveState.folderRows.set('root-folder/LiveStreamOps', [
    { id: 'new-duplicate-a', name: 'LiveStreamOps', mimeType: 'application/vnd.google-apps.folder', parents: ['root-folder'], trashed: false },
    { id: 'new-duplicate-b', name: 'LiveStreamOps', mimeType: 'application/vnd.google-apps.folder', parents: ['root-folder'], trashed: false },
  ])

  await assert.rejects(
    () => provider.upload(input),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FOLDER_AMBIGUOUS',
  )
  assert.equal(driveState.listCalls, firstUploadLookups + 1)
  assert.equal(driveState.uploadCalls, 1)
})

test('ensureFolder race recovery preserves duplicate-folder ambiguity', async () => {
  const driveState = state()
  driveState.failFolderCreates = 1
  driveState.folderLookupSequences.set('parent/Reports', [
    [],
    [
      { id: 'race-a', name: 'Reports', mimeType: 'application/vnd.google-apps.folder', parents: ['parent'], trashed: false },
      { id: 'race-b', name: 'Reports', mimeType: 'application/vnd.google-apps.folder', parents: ['parent'], trashed: false },
    ],
  ])
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })

  await assert.rejects(
    () => provider.ensureFolder('parent', 'Reports'),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FOLDER_AMBIGUOUS',
  )
  assert.equal(driveState.folderCreateAttempts, 1)
  assert.equal(driveState.folderCreates, 0)
  assert.equal(driveState.uploadCalls, 0)
})

test('logical-path upload fails closed before file upload when a required folder is ambiguous', async () => {
  const driveState = state()
  driveState.folderRows.set('root-folder/LiveStreamOps', [
    { id: 'path-a', name: 'LiveStreamOps', mimeType: 'application/vnd.google-apps.folder', parents: ['root-folder'], trashed: false },
    { id: 'path-b', name: 'LiveStreamOps', mimeType: 'application/vnd.google-apps.folder', parents: ['root-folder'], trashed: false },
  ])
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })

  await assert.rejects(
    () => provider.upload(input),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FOLDER_AMBIGUOUS',
  )
  assert.equal(driveState.folderCreates, 0)
  assert.equal(driveState.uploadCalls, 0)
  assert.equal(driveState.uploaded, undefined)
})

test('logical-path upload race recovery preserves duplicate-folder ambiguity', async () => {
  const driveState = state()
  driveState.failFolderCreates = 1
  driveState.folderLookupSequences.set('root-folder/LiveStreamOps', [
    [],
    [
      { id: 'race-path-a', name: 'LiveStreamOps', mimeType: 'application/vnd.google-apps.folder', parents: ['root-folder'], trashed: false },
      { id: 'race-path-b', name: 'LiveStreamOps', mimeType: 'application/vnd.google-apps.folder', parents: ['root-folder'], trashed: false },
    ],
  ])
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })

  await assert.rejects(
    () => provider.upload(input),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FOLDER_AMBIGUOUS',
  )
  assert.equal(driveState.folderCreateAttempts, 1)
  assert.equal(driveState.folderCreates, 0)
  assert.equal(driveState.uploadCalls, 0)
  assert.equal(driveState.uploaded, undefined)
})

test('upload maps sanitized metadata, MIME and binary content without sharing calls', async () => {
  const driveState = state()
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  const result = await provider.upload(input)
  assert.equal(result.asset.external_file_id, 'drive-file-1')
  assert.equal(result.asset.name, 'báo cáo.png')
  assert.equal(result.asset.mime_type, 'image/png')
  assert.equal(result.asset.size_bytes, 4)
  assert.equal(result.asset.provider_metadata?.md5_checksum, 'md5')
  assert.deepEqual(driveState.uploaded?.content, Buffer.from([1, 2, 3, 4]))
  assert.equal(driveState.uploadBodies.length, 1)
  assert.equal(driveState.uploadBodies[0]?.hasPipe, true)
  assert.deepEqual(driveState.uploadBodies[0]?.content, Buffer.from([1, 2, 3, 4]))
  assert.equal('permissions' in driveState, false)
})

test('list and read stay provider-neutral and use normalized IDs', async () => {
  const driveState = state()
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  const entries = await provider.list()
  assert.deepEqual(entries.map(entry => entry.kind), ['file', 'folder'])
  assert.deepEqual([...await provider.read('https://drive.google.com/file/d/drive-file-1/view')], [1, 2, 3, 4])
  assert.equal(provider.normalizeId('https://docs.google.com/document/d/doc-1/edit'), 'doc-1')
})

test('Google Drive binary reads pass arraybuffer responseType as transport options, not API query params', async () => {
  const driveState = state()
  driveState.readData = new Uint8Array([1, 2, 3, 4]).buffer
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })

  assert.deepEqual([...await provider.read('drive-file-1')], [1, 2, 3, 4])
  assert.equal(driveState.mediaGetCalls.length, 1)
  assert.equal(driveState.mediaGetCalls[0]?.params.alt, 'media')
  assert.equal(driveState.mediaGetCalls[0]?.params.supportsAllDrives, true)
  assert.equal(driveState.mediaGetCalls[0]?.options.responseType, 'arraybuffer')
  assert.equal('responseType' in (driveState.mediaGetCalls[0]?.params ?? {}), false)
})

test('Google Drive binary reads preserve supported runtime body types', async () => {
  const bodies = [
    new Uint8Array([5, 6, 7, 8]).buffer,
    new Uint8Array([5, 6, 7, 8]),
    Buffer.from([5, 6, 7, 8]),
  ]
  for (const body of bodies) {
    const driveState = state()
    driveState.readData = body
    const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
    assert.deepEqual([...await provider.read('drive-file-1')], [5, 6, 7, 8])
  }
})

test('Google Drive binary reads fail closed for unexpected response bodies', async () => {
  const driveState = state()
  driveState.readData = 'not binary data'
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  await assert.rejects(
    () => provider.read('drive-file-1'),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_RESPONSE_INVALID',
  )
})

test('view and download URLs remain private provider-authenticated links', async () => {
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(state()), retryDelayMs: 0 })
  assert.equal(await provider.getViewUrl('drive-file-1'), 'https://drive.google.com/file/d/drive-file-1/view')
  assert.equal(await provider.getDownloadUrl('drive-file-1'), 'https://www.googleapis.com/drive/v3/files/drive-file-1?alt=media')
})

test('metadata preserves unknown Drive trash state rather than asserting active', async () => {
  const driveState = state()
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  assert.equal((await provider.getMetadata('drive-file-1')).trashed, undefined)
  for (const trashed of [false, true]) {
    driveState.customFolder = { mimeType: 'application/vnd.google-apps.folder', trashed }
    assert.equal((await provider.getMetadata('custom-folder')).trashed, trashed)
  }
})

test('delete moves a Drive file to trash and does not permanently destroy it', async () => {
  const driveState = state()
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  await provider.delete('drive-file-1')
  assert.equal(driveState.trashed, true)
})

test('404 maps to FILE_NOT_FOUND and transient 429 retries are bounded', async () => {
  const driveState = state()
  driveState.failUpload429 = 1
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  const result = await provider.upload(input)
  assert.equal(result.asset.external_file_id, 'drive-file-1')
  assert.equal(driveState.uploadCalls, 2)
  assert.equal(driveState.uploadBodies.length, 2)
  assert.notEqual(driveState.uploadBodies[0]?.body, driveState.uploadBodies[1]?.body)
  assert.deepEqual(driveState.uploadBodies.map(upload => upload.hasPipe), [true, true])
  assert.deepEqual(driveState.uploadBodies.map(upload => upload.content), [Buffer.from([1, 2, 3, 4]), Buffer.from([1, 2, 3, 4])])
  await assert.rejects(() => provider.getMetadata('missing'), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FILE_NOT_FOUND')
})

test('unknown Drive upload errors normalize without exposing third-party messages', async () => {
  const drive = fakeDrive(state())
  const failingDrive = {
    ...drive,
    files: {
      ...drive.files,
      async create(params: { requestBody: Record<string, unknown>; media?: { mimeType: string; body: Readable }; supportsAllDrives?: boolean }) {
        if (params.media) throw new Error('t.body.pipe is not a function')
        return drive.files.create(params)
      },
    },
  }
  const provider = createGoogleDriveFileProvider({ env, drive: failingDrive, retryDelayMs: 0 })
  await assert.rejects(
    () => provider.upload(input),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_UPLOAD_FAILED' && error.message === 'GOOGLE_DRIVE_UPLOAD_FAILED' && !error.message.includes('t.body.pipe'),
  )
})

test('authentication failures are deterministic and do not retry blindly', async () => {
  const drive = fakeDrive(state())
  const authDrive = {
    ...drive,
    files: { ...drive.files, async get() { throw Object.assign(new Error('forbidden'), { response: { status: 403 } }) } },
  }
  const provider = createGoogleDriveFileProvider({ env, drive: authDrive, retryDelayMs: 0 })
  await assert.rejects(() => provider.healthCheck(), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_PERMISSION_DENIED')
})

test('Drive error statuses normalize to stable application errors', async () => {
  const cases = [
    [401, 'GOOGLE_DRIVE_REAUTH_REQUIRED'],
    [403, 'GOOGLE_DRIVE_PERMISSION_DENIED'],
    [429, 'GOOGLE_DRIVE_RATE_LIMITED'],
    [503, 'GOOGLE_DRIVE_PROVIDER_UNAVAILABLE'],
  ] as const
  for (const [status, code] of cases) {
    const drive = fakeDrive(state())
    const failingDrive = { ...drive, files: { ...drive.files, async get() { throw Object.assign(new Error('provider failure'), { response: { status } }) } } }
    const provider = createGoogleDriveFileProvider({ env, drive: failingDrive, retryDelayMs: 0 })
    await assert.rejects(() => provider.healthCheck(), (error: unknown) => error instanceof GoogleDriveError && error.code === code)
  }
})

test('provider-level invalid_grant failures do not fall back to a generic operation error', async () => {
  const drive = fakeDrive(state())
  const failingDrive = { ...drive, files: { ...drive.files, async get() { throw Object.assign(new Error('invalid grant'), { response: { status: 400, data: { error: 'invalid_grant' } } }) } } }
  const provider = createGoogleDriveFileProvider({ env, drive: failingDrive, retryDelayMs: 0 })
  await assert.rejects(() => provider.healthCheck(), (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_REAUTH_REQUIRED')
})

test('gateway resolves FILE_PROVIDER=google_drive without exposing a browser provider', () => {
  const gateway = createFileStorageService({ env: { ...env, FILE_PROVIDER: 'google_drive' } })
  assert.equal(gateway.providerName, 'google_drive')
  assert.equal(new FileProviderError('x').name, 'FileProviderError')
})

test('configured OneDrive selects the supported provider path', () => {
  const gateway = createFileStorageService({ env: { NODE_ENV: 'production', FILE_PROVIDER: 'onedrive', ONEDRIVE_CLIENT_ID: 'client-id', ONEDRIVE_CLIENT_SECRET: 'client-secret', ONEDRIVE_REFRESH_TOKEN: 'refresh-token' } })
  assert.equal(gateway.providerName, 'onedrive')
})

test('synthetic Google Drive rootUrl fails closed in production', () => {
  assert.throws(
    () => createGoogleDriveFileProvider({
      env: { ...env, NODE_ENV: 'production', GOOGLE_DRIVE_ROOT_URL: 'http://127.0.0.1:18890/' },
    }),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_CONFIGURATION_ERROR',
  )
})

test('synthetic Google Drive rootUrl rejects non-loopback external hosts', () => {
  assert.throws(
    () => createGoogleDriveFileProvider({
      env: { ...env, NODE_ENV: 'test', GOOGLE_DRIVE_ROOT_URL: 'https://evil-storage.com/' },
    }),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_CONFIGURATION_ERROR',
  )
})

test('synthetic access token fails closed in production', () => {
  assert.throws(
    () => createGoogleDriveAuth({
      ...env,
      NODE_ENV: 'production',
      GOOGLE_DRIVE_ACCESS_TOKEN: 'synthetic-token',
    }),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_AUTH_FAILED',
  )
})

test('synthetic Google Drive rootUrl and token succeed in test environment on loopback', () => {
  const auth = createGoogleDriveAuth({
    ...env,
    NODE_ENV: 'test',
    GOOGLE_DRIVE_ACCESS_TOKEN: 'synthetic-token',
  })
  assert.ok(auth.auth)

  const provider = createGoogleDriveFileProvider({
    env: { ...env, NODE_ENV: 'test', GOOGLE_DRIVE_ROOT_URL: 'http://127.0.0.1:18890/' },
  })
  assert.ok(provider)
})


test('exact-name folder lookup rejects duplicates across provider pages and incomplete search', async () => {
  const folder = (id: string) => ({ id, name: 'Reports', mimeType: 'application/vnd.google-apps.folder', parents: ['parent'], trashed: false })
  for (const scenario of ['duplicate', 'incomplete', 'repeated-token', 'wrong-parent'] as const) {
    const driveState = state()
    const drive = fakeDrive(driveState)
    const seen: Array<string | undefined> = []
    const paged = {
      ...drive,
      files: {
        ...drive.files,
        async list(params: { q: string; pageToken?: string; fields: string }) {
          seen.push(params.pageToken)
          assert.match(params.fields, /nextPageToken,incompleteSearch/)
          if (scenario === 'incomplete') return { data: { files: [folder('a')], incompleteSearch: true } }
          if (scenario === 'wrong-parent') return { data: { files: [{ ...folder('a'), parents: ['foreign'] }] } }
          if (!params.pageToken) return { data: { files: [folder('a')], nextPageToken: 'page-2' } }
          if (scenario === 'repeated-token') return { data: { files: [], nextPageToken: 'page-2' } }
          return { data: { files: [folder('b')] } }
        },
      },
    }
    const provider = createGoogleDriveFileProvider({ env, drive: paged, retryDelayMs: 0 })
    await assert.rejects(() => provider.ensureFolder('parent', 'Reports'),
      (error: unknown) => error instanceof GoogleDriveError && error.code ===
        (scenario === 'duplicate' ? 'GOOGLE_DRIVE_FOLDER_AMBIGUOUS' : 'GOOGLE_DRIVE_RESPONSE_INVALID'))
    assert.equal(driveState.folderCreateAttempts, 0)
    assert.equal(driveState.uploadCalls, 0)
    assert.deepEqual(seen, scenario === 'duplicate' || scenario === 'repeated-token' ? [undefined, 'page-2'] : [undefined])
  }
})

test('successful folder create must prove unique provider readback before uploading', async () => {
  const driveState = state()
  driveState.folderLookupSequences.set('root-folder/LiveStreamOps', [
    [],
    [
      { id: 'folder-1', name: 'LiveStreamOps', mimeType: 'application/vnd.google-apps.folder', parents: ['root-folder'] },
      { id: 'other-folder', name: 'LiveStreamOps', mimeType: 'application/vnd.google-apps.folder', parents: ['root-folder'] },
    ],
  ])
  const provider = createGoogleDriveFileProvider({ env, drive: fakeDrive(driveState), retryDelayMs: 0 })
  await assert.rejects(() => provider.upload(input),
    (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_FOLDER_AMBIGUOUS')
  assert.equal(driveState.folderCreateAttempts, 1)
  assert.equal(driveState.uploadCalls, 0)
})

test('ambiguous folder create response is reconciled without repeating the write', async () => {
  for (const committed of [false, true]) {
    const driveState = state()
    const drive = fakeDrive(driveState)
    const provider = createGoogleDriveFileProvider({
      env, retryDelayMs: 0,
      drive: {
        ...drive, files: {
          ...drive.files,
          async create(params: Parameters<typeof drive.files.create>[0]) {
            if (committed) await drive.files.create(params)
            else driveState.folderCreateAttempts += 1
            throw Object.assign(new Error('upstream response lost'), { response: { status: 503 } })
          },
        },
      },
    })
    if (committed) {
      assert.equal((await provider.ensureFolder('parent', 'Reports')).id, 'folder-1')
    } else {
      await assert.rejects(() => provider.ensureFolder('parent', 'Reports'),
        (error: unknown) => error instanceof GoogleDriveError && error.code === 'GOOGLE_DRIVE_PROVIDER_UNAVAILABLE')
    }
    assert.equal(driveState.folderCreateAttempts, 1)
  }
})
