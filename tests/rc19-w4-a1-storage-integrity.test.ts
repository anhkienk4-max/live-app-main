import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'

import { createDashboardScreenshotRouteHandler } from '@/lib/server/dashboardScreenshotRouteHandler'
import { createOperationalFileRouteHandler } from '@/lib/server/operationalFileRouteHandler'
import { createReportImageRouteHandler } from '@/lib/server/reportImageRouteHandler'
import {
  createSelfAttendancePhotoGetHandler,
  createSelfAttendancePhotoPostHandler,
} from '@/lib/server/selfAttendancePhotoHandler'

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
)
const PNG_SHA256 = createHash('sha256').update(PNG_BYTES).digest('hex')
const EVENT_ID = '11111111-1111-4111-8111-111111111111'
const REQUEST_ID = '22222222-2222-4222-8222-222222222222'

function chainQuery(data: unknown, error: unknown = null) {
  const query = {
    select() { return query },
    eq() { return query },
    is() { return query },
    in() { return query },
    limit() { return query },
    async maybeSingle() { return { data, error } },
    async single() { return { data, error } },
  }
  return query
}

function attendanceAdminClient(evidenceRow: Record<string, unknown>) {
  return {
    from(table: string) {
      if (table === 'self_attendance_events') {
        return chainQuery({
          request_id: REQUEST_ID,
          shift_id: 'shift-1',
          staff_id: 'staff-1',
          event_kind: 'check_in',
        })
      }
      if (table === 'self_attendance_photo_evidence') {
        return chainQuery(evidenceRow)
      }
      return chainQuery(null)
    },
  }
}

test('A1: self-attendance POST HTTP 503 never leaks debugError or debugStack', async () => {
  const previousPhotoFlag = process.env.FEATURE_SELF_ATTENDANCE_PHOTO
  const previousStorageFlag = process.env.FILE_STORAGE_ENABLED
  process.env.FEATURE_SELF_ATTENDANCE_PHOTO = 'true'
  process.env.FILE_STORAGE_ENABLED = 'true'
  try {
    const post = createSelfAttendancePhotoPostHandler({
      authorize: async () => ({
        id: 'auth-1',
        systemPermission: 'member',
        businessUserId: 'staff-1',
      }),
      createAdmin: () => ({
        from() {
          throw new Error('SECRET_DB_PASSWORD_LEAK_SENTINEL')
        },
      }) as never,
      createSession: async () => ({
        rpc: async () => ({ data: null, error: null }),
      }) as never,
    })

    const form = new FormData()
    form.set('shift_id', 'shift-1')
    form.set('role', 'host')
    form.set('event_kind', 'check_in')
    form.set('request_id', REQUEST_ID)
    form.set('capture_source', 'camera')
    form.set('file', new File([PNG_BYTES], 'checkin.png', { type: 'image/png' }))

    const res = await post(new Request('https://ops.example.test/api/workforce/self-attendance-photo', {
      method: 'POST',
      headers: { Origin: 'https://ops.example.test' },
      body: form,
    }))
    assert.equal(res.status, 503)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const raw = await res.text()
    const body = JSON.parse(raw) as { ok: boolean; error: Record<string, unknown> }
    assert.equal(body.ok, false)
    assert.equal(body.error.code, 'ATTENDANCE_PHOTO_UPLOAD_FAILED')
    assert.equal('debugError' in body.error, false)
    assert.equal('debugStack' in body.error, false)
    assert.doesNotMatch(raw, /SECRET_DB_PASSWORD_LEAK_SENTINEL|at .*\.ts:/u)
  } finally {
    if (previousPhotoFlag === undefined) delete process.env.FEATURE_SELF_ATTENDANCE_PHOTO
    else process.env.FEATURE_SELF_ATTENDANCE_PHOTO = previousPhotoFlag
    if (previousStorageFlag === undefined) delete process.env.FILE_STORAGE_ENABLED
    else process.env.FILE_STORAGE_ENABLED = previousStorageFlag
  }
})

for (const [label, override] of [
  ['trashed Drive object', { trashed: true }],
  ['folder masquerading as photo', { kind: 'folder' as const }],
  ['multi-parented Drive object', { parent_ids: ['parent-1', 'shared-other-folder'] }],
  ['missing parent', { parent_ids: [] }],
]) {
  test(`A1: self-attendance GET rejects ${label} with 409`, async () => {
    let reads = 0
    const get = createSelfAttendancePhotoGetHandler({
      authorize: async () => ({ id: 'auth-1', systemPermission: 'member', businessUserId: 'staff-1' }),
      createSession: async () => ({ rpc: async () => ({ data: [], error: null }) }) as never,
      createAdmin: () => attendanceAdminClient({
        provider: 'google_drive',
        external_file_id: 'drive-1',
        external_parent_id: 'parent-1',
        file_name: 'photo.png',
        mime_type: 'image/png',
        size_bytes: PNG_BYTES.byteLength,
        checksum_sha256: PNG_SHA256,
      }) as never,
      createDrive: () => ({
        root: 'parent-1',
        drive: {
          async getMetadata() {
            return {
              id: 'drive-1',
              name: 'photo.png',
              kind: 'file',
              mime_type: 'image/png',
              size_bytes: PNG_BYTES.byteLength,
              parent_ids: ['parent-1'],
              trashed: false,
              ...override,
            }
          },
          async read() {
            reads += 1
            return PNG_BYTES
          },
        },
      }) as never,
    })

    const res = await get(new Request(`https://ops.example.test/api/workforce/self-attendance-photo?event_id=${EVENT_ID}`))
    assert.equal(res.status, 409)
    assert.equal((await res.json()).error.code, 'ATTENDANCE_PHOTO_INTEGRITY_FAILED')
    assert.equal(reads, 0)
  })
}

for (const [label, override] of [
  ['trashed Drive object', { trashed: true }],
  ['multi-parented Drive object', { parent_ids: ['parent-1', 'shared-other-folder'] }],
]) {
  test(`A1: self-attendance POST retry/recovery rejects ${label} with 409`, async () => {
    const previousPhotoFlag = process.env.FEATURE_SELF_ATTENDANCE_PHOTO
    const previousStorageFlag = process.env.FILE_STORAGE_ENABLED
    process.env.FEATURE_SELF_ATTENDANCE_PHOTO = 'true'
    process.env.FILE_STORAGE_ENABLED = 'true'
    let reads = 0
    try {
      const post = createSelfAttendancePhotoPostHandler({
        authorize: async () => ({ id: 'auth-1', systemPermission: 'member', businessUserId: 'staff-1' }),
        createSession: async () => ({ rpc: async () => { throw new Error('must not record event') } }) as never,
        createAdmin: () => attendanceAdminClient({
          request_id: REQUEST_ID,
          shift_id: 'shift-1',
          staff_id: 'staff-1',
          operational_role: 'host',
          event_kind: 'check_in',
          assignment_id: null,
          external_file_id: 'drive-1',
          external_parent_id: 'parent-1',
          file_name: 'photo.png',
          mime_type: 'image/png',
          size_bytes: PNG_BYTES.byteLength,
          checksum_sha256: PNG_SHA256,
        }) as never,
        createDrive: () => ({
          root: 'parent-1',
          drive: {
            async getMetadata() {
              return {
                id: 'drive-1',
                name: 'photo.png',
                kind: 'file',
                mime_type: 'image/png',
                size_bytes: PNG_BYTES.byteLength,
                parent_ids: ['parent-1'],
                trashed: false,
                ...override,
              }
            },
            async read() {
              reads += 1
              return PNG_BYTES
            },
          },
        }) as never,
      })

      const form = new FormData()
      form.set('shift_id', 'shift-1')
      form.set('role', 'host')
      form.set('event_kind', 'check_in')
      form.set('request_id', REQUEST_ID)
      form.set('recover_only', 'true')

      const res = await post(new Request('https://ops.example.test/api/workforce/self-attendance-photo', {
        method: 'POST',
        headers: { Origin: 'https://ops.example.test' },
        body: form,
      }))
      assert.equal(res.status, 409)
      assert.equal((await res.json()).error.code, 'ATTENDANCE_PHOTO_RETRY_INTEGRITY_FAILED')
      assert.equal(reads, 0)
    } finally {
      if (previousPhotoFlag === undefined) delete process.env.FEATURE_SELF_ATTENDANCE_PHOTO
      else process.env.FEATURE_SELF_ATTENDANCE_PHOTO = previousPhotoFlag
      if (previousStorageFlag === undefined) delete process.env.FILE_STORAGE_ENABLED
      else process.env.FILE_STORAGE_ENABLED = previousStorageFlag
    }
  })
}

for (const [label, override] of [
  ['trashed Drive object', { trashed: true }],
  ['multi-parented Drive object', { parent_ids: ['drive-parent', 'extra-parent'] }],
]) {
  test(`A1: dashboard screenshot GET rejects ${label} with 409`, async () => {
    let reads = 0
    const handler = createDashboardScreenshotRouteHandler({
      resolveUser: async () => ({ id: 'auth-1', systemPermission: 'member', businessUserId: 'staff-1' }),
      createAdminClient: () => ({
        from: () => chainQuery({
          id: 'file-1',
          shift_id: 'shift-1',
          category: 'live_snapshot',
          provider: 'google_drive',
          external_file_id: 'drive-file-1',
          external_parent_id: 'drive-parent',
          file_name: 'snapshot.png',
          mime_type: 'image/png',
          size_bytes: PNG_BYTES.byteLength,
          checksum_sha256: PNG_SHA256,
          deleted_at: null,
        }),
      }) as never,
      createUserClient: async () => ({
        from: () => chainQuery({ id: 'update-1' }),
      }) as never,
      storage: {
        async getMetadata() {
          return { id: 'drive-file-1', name: 'snapshot.png', kind: 'file', parent_ids: ['drive-parent'], trashed: false, ...override }
        },
        async read() { reads += 1; return PNG_BYTES },
      } as never,
    })

    const res = await handler.GET(new Request('https://ops.example.test/api/dashboard-screenshots?file_id=file-1'))
    assert.equal(res.status, 409)
    assert.equal((await res.json()).error.code, 'DASHBOARD_SCREENSHOT_REFERENCE_STALE')
    assert.equal(reads, 0)
  })
}

for (const [label, override] of [
  ['trashed Drive object', { trashed: true }],
  ['folder object', { kind: 'folder' as const }],
  ['multi-parented Drive object', { parent_ids: ['drive-parent', 'extra-parent'] }],
]) {
  test(`A1: report image GET rejects ${label} with 409`, async () => {
    let reads = 0
    const handler = createReportImageRouteHandler({
      routingMode: 'database',
      resolveUser: async () => ({ id: 'auth-1', systemPermission: 'admin', businessUserId: 'admin-1' }),
      createClient: async () => ({
        from: () => chainQuery({
          id: 'img-1',
          report_id: 'rep-1',
          provider: 'google_drive',
          external_file_id: 'drive-img-1',
          external_parent_id: 'drive-parent',
          mime_type: 'image/png',
          size_bytes: PNG_BYTES.byteLength,
          checksum_sha256: PNG_SHA256,
        }),
      }) as never,
      storage: {
        async getMetadata() {
          return { id: 'drive-img-1', name: 'img.png', kind: 'file', parent_ids: ['drive-parent'], trashed: false, ...override }
        },
        async read() { reads += 1; return PNG_BYTES },
      } as never,
    })

    const res = await handler.GET(new Request('https://ops.example.test/api/report-images?kind=report&image_id=img-1'))
    assert.equal(res.status, 409)
    assert.equal((await res.json()).error.code, 'REPORT_IMAGE_PROVIDER_REFERENCE_STALE')
    assert.equal(reads, 0)
  })
}

test('A1: operational file GET rejects multi-parented Drive object with 409', async () => {
  let reads = 0
  const handler = createOperationalFileRouteHandler({
    resolveUser: async () => ({ id: 'auth-1', systemPermission: 'admin', businessUserId: 'admin-1' }),
    createClient: () => ({
      from: () => chainQuery({
        id: 'op-1',
        shift_id: 'shift-1',
        brand_id: 'brand-1',
        scope_key: 'shift:shift-1',
        category: 'other_evidence',
        provider: 'google_drive',
        external_file_id: 'drive-op-1',
        external_parent_id: 'drive-parent',
        file_name: 'evidence.png',
        mime_type: 'image/png',
        size_bytes: PNG_BYTES.byteLength,
        checksum_sha256: PNG_SHA256,
        deleted_at: null,
      }),
    }) as never,
    storage: {
      async getMetadata() {
        return { id: 'drive-op-1', name: 'evidence.png', kind: 'file', parent_ids: ['drive-parent', 'leaked-parent'], trashed: false }
      },
      async read() { reads += 1; return PNG_BYTES },
    } as never,
  })

  const res = await handler.GET(new Request('https://ops.example.test/api/operational-files?file_id=op-1'))
  assert.equal(res.status, 409)
  assert.equal((await res.json()).error.code, 'OPERATIONAL_FILE_EXTERNAL_PARENT_MISMATCH')
  assert.equal(reads, 0)
})
