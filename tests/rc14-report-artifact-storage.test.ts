import './report-artifact-readback.test.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import * as XLSX from 'xlsx'

import type { FileUploadInput, FileUploadResult } from '@/lib/files/fileProvider'
import {
  resolveOperationalStoragePlacement,
  type OperationalStoragePlacement,
  type OperationalStoragePlacementInput,
  type OperationalStorageRoute,
} from '@/lib/files/operationalStoragePlacementResolver'
import { createReportArtifactRouteHandler } from '@/lib/server/reportArtifactRouteHandler'

const user = {
  id: 'auth-1',
  businessUserId: 'business-1',
  systemPermission: 'leader' as const,
}
const admin = { ...user, id: 'auth-admin', systemPermission: 'admin' as const }

const report = {
  id: 'report-1',
  shift_id: 'shift-1',
  submitted_by: 'business-1',
  status: 'reopened',
  metrics_confirmed: false,
  version_number: 4,
  revenue: 1000,
  orders: 2,
  peak_viewer: 10,
  average_viewer: 5,
  comments: 1,
  shares: 1,
  insights_good: 'Retention improved',
  insights_improvement: 'Reduce response lag',
  created_at: '2026-10-01T00:00:00.000Z',
  updated_at: '2026-10-01T00:00:00.000Z',
}

const shift = {
  id: 'shift-1',
  date: '2026-09-14',
  start_time: '07:00',
  end_time: '09:00',
  brand_id: 'brand-1',
  platform_id: 'platform-1',
  execution_source: 'internal',
  status: 'completed',
  created_at: '2026-09-01T00:00:00.000Z',
  updated_at: '2026-09-01T00:00:00.000Z',
}

const canonicalRoute: OperationalStorageRoute = {
  id: 'route-1',
  provider: 'google_drive',
  execution_source: 'internal',
  brand_id: 'brand-1',
  platform_id: null,
  subbrand_key: null,
  storage_profile: 'CANONICAL_V1',
  root_folder_id: 'root-a',
  base_folder_id: 'root-a',
  folder_labels: {},
  period_naming_style: 'THANG_M_DOT_YEAR',
  active: true,
}

type StoredRow = Record<string, unknown>

function fakeClient(options: {
  report?: StoredRow
  shift?: StoredRow
  existing?: StoredRow | null
  insertError?: { message: string } | null
} = {}) {
  const rows: StoredRow[] = []
  if (options.existing) rows.push(options.existing)
  let insertedRow: StoredRow | null = null

  const tableRows = (table: string) => {
    if (table === 'reports') return [options.report ?? report]
    if (table === 'shifts') return [options.shift ?? shift]
    if (table === 'stored_files') return rows
    if (table === 'brands') return [{ id: 'brand-1', name: 'Female AI livestream' }]
    if (table === 'platforms') return [{ id: 'platform-1', name: 'Shopee Live' }]
    if (table === 'campaigns') return []
    if (table === 'shift_registrations') return []
    if (table === 'business_users') return [{ id: 'business-1', full_name: 'Test User' }]
    return []
  }

  const from = (table: string) => {
    const filters: Array<(row: StoredRow) => boolean> = []
    let payload: StoredRow | null = null
    let operation: 'select' | 'insert' | 'update' = 'select'

    const result = () => {
      let data = tableRows(table).filter(row => filters.every(predicate => predicate(row)))
      if (operation === 'insert' && payload) {
        if (options.insertError) return { data: null, error: options.insertError }
        insertedRow = {
          id: 'stored-1',
          created_at: '2026-10-08T00:00:00.000Z',
          updated_at: '2026-10-08T00:00:00.000Z',
          deleted_at: null,
          ...payload,
        }
        rows.push(insertedRow)
        data = [insertedRow]
      }
      if (operation === 'update' && payload) {
        data.forEach(row => Object.assign(row, payload))
      }
      return { data, error: null }
    }

    const query = {
      select() { return query },
      eq(column: string, value: unknown) {
        filters.push(row => row[column] === value)
        return query
      },
      is(column: string, value: unknown) {
        filters.push(row => (row[column] ?? null) === value)
        return query
      },
      in(column: string, values: unknown[]) {
        filters.push(row => values.includes(row[column]))
        return query
      },
      order() { return query },
      insert(value: StoredRow) {
        operation = 'insert'
        payload = value
        return query
      },
      update(value: StoredRow) {
        operation = 'update'
        payload = value
        return query
      },
      async maybeSingle() {
        const current = result()
        return { data: current.data?.[0] ?? null, error: current.error }
      },
      async single() {
        const current = result()
        return { data: current.data?.[0] ?? null, error: current.error }
      },
      then(resolve: (value: unknown) => void, reject?: (reason: unknown) => void) {
        return Promise.resolve(result()).then(resolve, reject)
      },
    }
    return query
  }

  return {
    client: { from } as never,
    rows,
    get insertedRow() { return insertedRow },
  }
}

function routeResolver(inputs: OperationalStoragePlacementInput[]) {
  return {
    async resolvePlacement(input: OperationalStoragePlacementInput) {
      inputs.push(input)
      return resolveOperationalStoragePlacement(canonicalRoute, {
        ...input,
        brandLabel: 'Female AI livestream',
        platformLabel: 'Shopee Live',
      })
    },
  }
}

function sourceRequest(bytes = [1, 2, 3], fileName = 'source.xlsx') {
  const form = new FormData()
  form.set('report_id', 'report-1')
  form.set(
    'file',
    new Blob([new Uint8Array(bytes)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    fileName,
  )
  return new Request('https://example.test/api/report-artifacts', {
    method: 'POST',
    body: form,
  })
}

test('DATA/SOURCE upload resolves canonical folder, writes provider bytes, and stores metadata only', async () => {
  const db = fakeClient()
  const routeInputs: OperationalStoragePlacementInput[] = []
  const placements: string[][] = []
  const uploads: FileUploadInput[] = []
  const providerFiles = new Map<string, Uint8Array>()
  const storage = {
    async upload(input: FileUploadInput): Promise<FileUploadResult> {
      uploads.push(input)
      providerFiles.set('drive-file-1', new Uint8Array(input.content as Uint8Array))
      return {
        asset: {
          id: 'asset-1',
          provider: 'google_drive',
          external_file_id: 'drive-file-1',
          external_parent_id: input.external_parent_id,
          name: input.name,
          mime_type: input.mime_type,
          size_bytes: input.size_bytes,
          checksum_sha256: input.checksum_sha256,
          entity_type: input.entity_type,
          entity_id: input.entity_id,
          status: 'active',
          created_by: input.created_by,
          created_at: '2026-10-08T00:00:00.000Z',
          provider_metadata: { drive_id: 'drive-123' },
        },
      }
    },
    async getMetadata(reference: { external_file_id: string }) {
      return { id: reference.external_file_id, name: 'source.xlsx', kind: 'file', trashed: false, parent_ids: ['source-parent'], mime_type: uploads[0].mime_type, size_bytes: providerFiles.get(reference.external_file_id)?.byteLength }
    },
    async read(reference: { external_file_id: string }) { return providerFiles.get(reference.external_file_id) ?? new Uint8Array() },
    async delete() {},
    async ensureFolder() { throw new Error('unused') },
  }

  const handler = createReportArtifactRouteHandler({
    resolveUser: async () => user,
    createScopeClient: async () => ({ rpc: async (name: string) => name === 'rbac_permission_decision'
      ? { data: { actor_business_user_id: 'business-1', role: 'leader', allowed: true }, error: null }
      : { data: ['brand-1'], error: null } }) as never,
    createClient: () => db.client,
    storage: storage as never,
    routeResolver: routeResolver(routeInputs),
    materializeFolders: async placement => {
      placements.push(placement.folderSegments)
      return 'source-parent'
    },
    routingMode: 'database',
  })

  const response = await handler.POST(sourceRequest())
  const payload = await response.json() as { ok: boolean; file: StoredRow }
  assert.equal(response.status, 200)
  assert.equal(payload.ok, true)
  assert.equal(routeInputs[0].logicalCategory, 'data_source')
  assert.deepEqual(placements[0], [
    'Female AI livestream',
    'Shopee Live',
    'THÁNG 09.2026',
    'DATA',
    'SOURCE',
  ])
  assert.equal(uploads.length, 1)
  assert.equal(uploads[0].external_parent_id, 'source-parent')
  assert.match(uploads[0].name, /^20260914_data-source_[A-F0-9]{64}_source\.xlsx$/u)
  assert.equal(db.rows.length, 1)
  assert.equal(db.rows[0].external_file_id, 'drive-file-1')
  assert.deepEqual(db.rows[0].provider_metadata, { drive_id: 'drive-123' })
  assert.equal(Object.hasOwn(db.rows[0], 'content'), false)
  assert.equal(Object.hasOwn(db.rows[0], 'bytes'), false)
  assert.equal(Object.hasOwn(db.rows[0], 'base64'), false)
})

test('domain-first report artifact upload uses the persisted ADA/internal Shift agency', async () => {
  const db = fakeClient({ shift: { ...shift, agency_code: 'ada', execution_source: 'internal' } })
  const placements: OperationalStoragePlacement[] = []
  let uploadedParent = ''
  const storage = {
    async upload(input: FileUploadInput): Promise<FileUploadResult> {
      uploadedParent = input.external_parent_id ?? ''
      return { asset: {
        id: 'domain-artifact', provider: 'google_drive', external_file_id: 'domain-artifact',
        external_parent_id: uploadedParent, name: input.name, mime_type: input.mime_type,
        size_bytes: input.size_bytes, checksum_sha256: input.checksum_sha256,
        entity_type: input.entity_type, entity_id: input.entity_id, status: 'active',
        created_by: input.created_by, created_at: new Date().toISOString(),
      } }
    },
    async getMetadata(reference: { external_file_id: string }) {
      return { id: reference.external_file_id, kind: 'file' as const, parent_ids: [uploadedParent], trashed: false, mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size_bytes: 3 }
    },
    async read() { return new Uint8Array([1, 2, 3]) },
    async delete() {},
    async ensureFolder() { throw new Error('unused') },
  }
  let group = ''
  const handler = createReportArtifactRouteHandler({
    resolveUser: async () => user,
    createScopeClient: async () => ({ rpc: async (name: string) => name === 'rbac_permission_decision'
      ? { data: { actor_business_user_id: 'business-1', role: 'leader', allowed: true }, error: null }
      : { data: ['brand-1'], error: null } }) as never,
    createClient: () => db.client,
    storage: storage as never,
    routeResolver: { async resolvePlacement() { throw new Error('legacy route must not be used') } },
    domainRouteResolver: {
      async resolveDomainCategoryPlacement() { throw new Error('category route must not be used') },
      async resolveAttendancePhotoBasePlacement() { throw new Error('attendance route must not be used') },
      async resolveAttendancePhotoPlacement() { throw new Error('attendance route must not be used') },
      async resolveReportArtifactGroupPlacement(input) {
        group = input.group
        assert.equal(input.agencyCode, 'ada')
        assert.equal(input.executionSource, 'internal')
        const placement: OperationalStoragePlacement = {
          provider: 'google_drive', storageProfile: 'REPORT_ARTIFACT_GROUP',
          rootFolderId: 'app-root', baseFolderId: 'report-root',
          folderSegments: ['brand-1', 'platform-1', '2026', '09', 'SHIFT_20260914__shift-1', '09_FILE_MANIFEST_CHECKSUMS'],
          folderPath: 'brand-1/platform-1/2026/09/SHIFT_20260914__shift-1/09_FILE_MANIFEST_CHECKSUMS',
          expectedBaseParentId: 'app-root', accessClassification: 'shared', sensitive: false,
          fileName: input.fileName, logicalCategory: 'data_source', periodLabel: '09/2026',
        }
        placements.push(placement)
        return placement
      },
    },
    materializeFolders: async () => 'domain-parent',
    routingMode: 'domain_first',
  })
  const form = await sourceRequest().formData()
  form.set('artifact_group', 'file_manifest_checksums')
  const response = await handler.POST(new Request('https://example.test/api/report-artifacts', { method: 'POST', body: form }))
  assert.equal(response.status, 200)
  assert.equal(group, 'file_manifest_checksums')
  assert.equal(placements.length, 1)
  assert.equal(uploadedParent, 'domain-parent')
  assert.equal(db.rows[0]?.external_parent_id, 'domain-parent')
})

test('same DATA/SOURCE content is idempotent and skips a second provider upload', async () => {
  const bytes = new Uint8Array([1, 2, 3])
  const checksum = (await import('node:crypto')).createHash('sha256').update(bytes).digest('hex')
  const existing = {
    id: 'stored-existing',
    provider: 'google_drive',
    external_file_id: 'drive-existing',
    external_parent_id: 'source-parent',
    provider_metadata: {},
    logical_category: 'data_source',
    folder_path: 'Female AI livestream/Shopee Live/THÁNG 09.2026/DATA/SOURCE',
    file_name: 'existing.xlsx',
    mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    size_bytes: 3,
    checksum_sha256: checksum,
    artifact_key: `source:${checksum}`,
    report_id: 'report-1',
    shift_id: 'shift-1',
    report_version: 4,
    uploaded_by: 'business-1',
    created_at: '2026-10-08T00:00:00.000Z',
    updated_at: '2026-10-08T00:00:00.000Z',
    deleted_at: null,
  }
  const db = fakeClient({ existing })
  let uploads = 0
  const handler = createReportArtifactRouteHandler({
    resolveUser: async () => user,
    createScopeClient: async () => ({ rpc: async (name: string) => name === 'rbac_permission_decision'
      ? { data: { actor_business_user_id: 'business-1', role: 'leader', allowed: true }, error: null }
      : { data: ['brand-1'], error: null } }) as never,
    createClient: () => db.client,
    storage: {
      async upload() { uploads += 1; throw new Error('should not upload') },
      async getMetadata(reference: { external_file_id: string }) {
        return { id: reference.external_file_id, name: 'existing.xlsx', kind: 'file', trashed: false, parent_ids: ['source-parent'], mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size_bytes: 3 }
      },
      async read() { return new Uint8Array([1, 2, 3]) },
      async delete() {},
      async ensureFolder() { throw new Error('unused') },
    } as never,
    routeResolver: routeResolver([]),
    materializeFolders: async () => 'source-parent',
    routingMode: 'database',
  })

  const response = await handler.POST(sourceRequest())
  const payload = await response.json() as { file: { id: string } }
  assert.equal(response.status, 200)
  assert.equal(payload.file.id, 'stored-existing')
  assert.equal(uploads, 0)
})

test('confirmed reports reject DATA/SOURCE mutation before provider upload', async () => {
  const db = fakeClient({ report: { ...report, status: 'confirmed', metrics_confirmed: true } })
  let uploads = 0
  const handler = createReportArtifactRouteHandler({
    resolveUser: async () => user,
    createScopeClient: async () => ({ rpc: async (name: string) => name === 'rbac_permission_decision'
      ? { data: { actor_business_user_id: 'business-1', role: 'leader', allowed: true }, error: null }
      : { data: ['brand-1'], error: null } }) as never,
    createClient: () => db.client,
    storage: {
      async upload() { uploads += 1; throw new Error('should not upload') },
      async read() { return new Uint8Array() },
      async delete() {},
      async ensureFolder() { throw new Error('unused') },
    } as never,
    routeResolver: routeResolver([]),
    materializeFolders: async () => 'source-parent',
    routingMode: 'database',
  })

  const response = await handler.POST(sourceRequest())
  assert.equal(response.status, 409)
  assert.equal((await response.json()).error.code, 'REPORT_CONFIRMED')
  assert.equal(uploads, 0)
})


test('confirmed report generates XLSX into canonical DATA/REPORT and persists only provider metadata', async () => {
  const confirmedReport = {
    ...report,
    status: 'confirmed',
    metrics_confirmed: true,
    version_number: 5,
    confirmed_by: 'business-1',
    confirmed_at: '2026-10-08T00:00:00.000Z',
  }
  const db = fakeClient({ report: confirmedReport })
  const routeInputs: OperationalStoragePlacementInput[] = []
  const placements: string[][] = []
  const uploads: FileUploadInput[] = []
  const providerFiles = new Map<string, Uint8Array>()
  const handler = createReportArtifactRouteHandler({
    resolveUser: async () => admin,
    createClient: () => db.client,
    storage: {
      async upload(input: FileUploadInput): Promise<FileUploadResult> {
        uploads.push(input)
        providerFiles.set('drive-report-1', new Uint8Array(input.content as Uint8Array))
        return {
          asset: {
            id: 'asset-report',
            provider: 'google_drive',
            external_file_id: 'drive-report-1',
            external_parent_id: input.external_parent_id,
            name: input.name,
            mime_type: input.mime_type,
            size_bytes: input.size_bytes,
            checksum_sha256: input.checksum_sha256,
            entity_type: input.entity_type,
            entity_id: input.entity_id,
            status: 'active',
            created_by: input.created_by,
            created_at: '2026-10-08T00:00:00.000Z',
            provider_metadata: { drive_id: 'drive-123' },
          },
        }
      },
      async getMetadata(reference: { external_file_id: string }) {
        return { id: reference.external_file_id, name: 'report.xlsx', kind: 'file', trashed: false, parent_ids: ['report-parent'], mime_type: uploads[0].mime_type, size_bytes: providerFiles.get(reference.external_file_id)?.byteLength }
      },
      async read(reference: { external_file_id: string }) { return providerFiles.get(reference.external_file_id) ?? new Uint8Array() },
      async delete() {},
      async ensureFolder() { throw new Error('unused') },
    } as never,
    routeResolver: routeResolver(routeInputs),
    materializeFolders: async placement => {
      placements.push(placement.folderSegments)
      return 'report-parent'
    },
    routingMode: 'database',
  })

  const response = await handler.POST(new Request('https://example.test/api/report-artifacts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'generate_data_report', report_id: 'report-1' }),
  }))
  const payload = await response.json() as { ok: boolean; file: StoredRow }
  assert.equal(response.status, 200)
  assert.equal(payload.ok, true)
  assert.equal(routeInputs[0].logicalCategory, 'data_report')
  assert.deepEqual(placements[0], [
    'Female AI livestream',
    'Shopee Live',
    'THÁNG 09.2026',
    'DATA',
    'REPORT',
  ])
  assert.equal(uploads.length, 1)
  assert.equal(uploads[0].mime_type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.ok(uploads[0].size_bytes > 0)
  const workbook = XLSX.read(uploads[0].content as Uint8Array, { type: 'array' })
  const insights = XLSX.utils.sheet_to_json(workbook.Sheets['05_FINAL_INSIGHTS'], { header: 1 })
  assert.deepEqual(insights, [
    ['Insight', 'Part', 'Content'],
    ['What Went Well', 1, 'Retention improved'],
    ['Improvement Areas', 1, 'Reduce response lag'],
  ])
  assert.match(uploads[0].name, /^20260914_data-report_[A-F0-9]{64}_report_report-1_v5\.xlsx$/u)
  assert.equal(db.rows[0].artifact_key, 'report:v5')
  assert.equal(db.rows[0].report_version, 5)
  assert.equal(db.rows[0].external_file_id, 'drive-report-1')
  assert.deepEqual(db.rows[0].provider_metadata, { drive_id: 'drive-123' })
  assert.equal(Object.hasOwn(db.rows[0], 'content'), false)
})

test('unconfirmed report cannot generate DATA/REPORT', async () => {
  const db = fakeClient()
  let uploads = 0
  const handler = createReportArtifactRouteHandler({
    resolveUser: async () => admin,
    createClient: () => db.client,
    storage: {
      async upload() { uploads += 1; throw new Error('should not upload') },
      async read() { return new Uint8Array() },
      async delete() {},
      async ensureFolder() { throw new Error('unused') },
    } as never,
    routeResolver: routeResolver([]),
    materializeFolders: async () => 'report-parent',
    routingMode: 'database',
  })

  const response = await handler.POST(new Request('https://example.test/api/report-artifacts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'generate_data_report', report_id: 'report-1' }),
  }))
  assert.equal(response.status, 409)
  assert.equal((await response.json()).error.code, 'REPORT_NOT_CONFIRMED')
  assert.equal(uploads, 0)
})

test('artifact delete verifies the recorded parent before deleting the provider object', async () => {
  const existing = {
    id: 'stored-delete',
    provider: 'google_drive',
    external_file_id: 'drive-delete',
    external_parent_id: 'source-parent',
    provider_metadata: {},
    logical_category: 'data_source',
    folder_path: 'Female AI livestream/Shopee Live/THÁNG 09.2026/DATA/SOURCE',
    file_name: 'source.xlsx',
    mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    size_bytes: 3,
    checksum_sha256: 'a'.repeat(64),
    artifact_key: 'source:delete',
    report_id: 'report-1',
    shift_id: 'shift-1',
    report_version: 4,
    uploaded_by: 'business-1',
    created_at: '2026-10-08T00:00:00.000Z',
    updated_at: '2026-10-08T00:00:00.000Z',
    deleted_at: null,
  }
  for (const scenario of ['wrong-parent', 'revoked', 'valid'] as const) {
  const db = fakeClient({ existing: { ...existing } })
  const deletes: string[] = []
  let grantActive = true
  const handler = createReportArtifactRouteHandler({
    resolveUser: async () => user,
    createScopeClient: async () => ({ rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === 'rbac_permission_decision') return { data: { actor_business_user_id: 'business-1', role: 'leader', allowed: true }, error: null }
      if (name === 'rc19_claim_report_artifact_deletion') return { data: {
        status: 'pending', operation_id: 'operation-1', lease_owner: args.p_lease_owner, fencing_version: 1,
        provider: 'google_drive', external_file_id: 'drive-delete', external_parent_id: 'source-parent',
      }, error: null }
      if (name === 'rc19_begin_report_artifact_deletion') return { data: {
        operation_id: 'operation-1', provider: 'google_drive', external_file_id: 'drive-delete', external_parent_id: 'source-parent',
      }, error: null }
      if (name === 'rc19_release_report_artifact_delete_claim') return { data: 'retryable_failure', error: null }
      return { data: grantActive ? ['brand-1'] : [], error: null }
    } }) as never,
    createClient: () => ({ ...(db.client as object), rpc: async (name: string) => {
      if (name === 'rc19_record_report_artifact_delete_outcome') return { data: 'provider_deleted', error: null }
      if (name === 'rc19_finalize_report_artifact_deletion') {
        db.rows[0].deleted_at = '2026-11-05T00:00:00Z'
        return { data: 'completed', error: null }
      }
      return { data: null, error: new Error('unexpected RPC') }
    } }) as never,
    storage: {
      async upload() { throw new Error('unused') },
      async read() { return new Uint8Array() },
      async getMetadata() {
        if (scenario === 'revoked') grantActive = false
        return { id: 'drive-delete', kind: 'file', parent_ids: [scenario === 'wrong-parent' ? 'wrong-parent' : 'source-parent'] }
      },
      async delete(reference: { provider: string; external_file_id: string }) {
        deletes.push(`${reference.provider}:${reference.external_file_id}`)
      },
      async ensureFolder() { throw new Error('unused') },
    } as never,
    routeResolver: routeResolver([]),
    materializeFolders: async () => 'unused',
    routingMode: 'database',
  })

  const deleteRequest = () => new Request('https://example.test/api/report-artifacts', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ file_id: 'stored-delete' }),
  })
  const response = await handler.DELETE(deleteRequest())
  assert.equal(response.status, scenario === 'valid' ? 200 : scenario === 'revoked' ? 404 : 409)
  assert.deepEqual(deletes, scenario === 'valid' ? ['google_drive:drive-delete'] : [])
  assert.equal(typeof db.rows[0].deleted_at, scenario === 'valid' ? 'string' : 'object')
  }
})
