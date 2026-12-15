import assert from 'node:assert/strict'
import test from 'node:test'

import { createDashboardScreenshotRouteHandler } from '@/lib/server/dashboardScreenshotRouteHandler'
import { dashboardUpdateFromRow, resolveDashboardScreenshotUrl } from '@/lib/services/supabaseDashboardUpdateService'

const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
)
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x04, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])

function queryResult(data: unknown, error: unknown = null) {
  const query = {
    select() { return query },
    eq() { return query },
    is() { return query },
    limit() { return query },
    async maybeSingle() { return { data, error } },
  }
  return query
}

function makeLegacyHandler(options: {
  linked?: unknown
  blob?: Blob | null
  downloadError?: unknown
  onDownload?: (path: string) => void
  authenticated?: boolean
}) {
  return createDashboardScreenshotRouteHandler({
    resolveUser: async () => options.authenticated === false
      ? null
      : { id: 'auth-1', systemPermission: 'member', businessUserId: 'staff-1' },
    createUserClient: async () => ({
      from: (table: string) => {
        assert.equal(table, 'dashboard_updates')
        return queryResult(options.linked === undefined ? { id: 'upd-1' } : options.linked)
      },
      storage: {
        from: (bucket: string) => {
          assert.equal(bucket, 'live-dashboard-images')
          return {
            async download(path: string) {
              options.onDownload?.(path)
              return { data: options.blob ?? null, error: options.downloadError ?? null }
            },
          }
        },
      },
    }) as never,
  })
}

test('A2: Drive-backed dashboard rows always route through authenticated file_id proxy', () => {
  const updated = dashboardUpdateFromRow({
    id: 'upd-1',
    shift_id: 'shift-1',
    time: '2026-12-15T01:00:00.000Z',
    created_at: '2026-12-15T01:00:00.000Z',
    updated_at: '2026-12-15T01:00:00.000Z',
    screenshot_file_id: 'op_file_123',
    screenshot_storage_path: 'dashboard/shift-1/op_file_123',
    screenshot_url: 'https://eabriaizfbxilgtmtrca.supabase.co/storage/v1/object/public/live-dashboard-images/dashboard/shift-1/old.png',
  })
  assert.equal(updated.screenshot_url, '/api/dashboard-screenshots?file_id=op_file_123')
})

test('A2: legacy public or signed live-dashboard-images URLs normalize to private proxy even when storage_path is missing', () => {
  assert.equal(
    resolveDashboardScreenshotUrl({
      screenshot_url: 'https://eabriaizfbxilgtmtrca.supabase.co/storage/v1/object/public/live-dashboard-images/dashboard/shift-1/old.png',
    }),
    '/api/dashboard-screenshots?storage_path=dashboard%2Fshift-1%2Fold.png',
  )
  assert.equal(
    resolveDashboardScreenshotUrl({
      screenshot_url: 'https://eabriaizfbxilgtmtrca.supabase.co/storage/v1/object/sign/live-dashboard-images/dashboard/shift-2/snap.webp?token=expiring',
    }),
    '/api/dashboard-screenshots?storage_path=dashboard%2Fshift-2%2Fsnap.webp',
  )
  assert.equal(
    resolveDashboardScreenshotUrl({
      screenshot_url: 'https://eabriaizfbxilgtmtrca.supabase.co/storage/v1/object/public/profile-avatars/user-1.png',
    }),
    'https://eabriaizfbxilgtmtrca.supabase.co/storage/v1/object/public/profile-avatars/user-1.png',
  )
  assert.equal(
    resolveDashboardScreenshotUrl({
      screenshot_url: 'https://eabriaizfbxilgtmtrca.supabase.co/storage/v1/object/public/live-dashboard-images/dashboard/shift-1/../../secret.png',
    }),
    'https://eabriaizfbxilgtmtrca.supabase.co/storage/v1/object/public/live-dashboard-images/dashboard/shift-1/../../secret.png',
  )
})

for (const [ext, expectedMime, bytes] of [
  ['png', 'image/png', PNG_BYTES],
  ['jpg', 'image/jpeg', JPEG_BYTES],
  ['webp', 'image/webp', WEBP_BYTES],
] as const) {
  test(`A2: private live-dashboard-images proxy accepts octet-stream legacy ${ext} when magic bytes match`, async () => {
    const handler = makeLegacyHandler({
      blob: new Blob([bytes], { type: 'application/octet-stream' }),
    })
    const res = await handler.GET(new Request(`https://ops.example.test/api/dashboard-screenshots?storage_path=dashboard%2Fshift-1%2Flegacy.${ext}`))
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store')
    assert.equal(res.headers.get('Content-Type'), expectedMime)
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff')
  })
}

for (const [label, ext, blob] of [
  ['HTML disguised as png octet-stream', 'png', new Blob(['<script>alert(1)</script>'], { type: 'application/octet-stream' })],
  ['JPEG bytes disguised as png extension', 'png', new Blob([JPEG_BYTES], { type: 'application/octet-stream' })],
  ['empty-type non-image bytes', 'webp', new Blob(['not-an-image'], { type: '' })],
  ['SVG content type', 'png', new Blob(['<svg/>'], { type: 'image/svg+xml' })],
] as const) {
  test(`A2: private live-dashboard-images proxy rejects ${label} with 409`, async () => {
    const handler = makeLegacyHandler({ blob })
    const res = await handler.GET(new Request(`https://ops.example.test/api/dashboard-screenshots?storage_path=dashboard%2Fshift-1%2Fbad.${ext}`))
    assert.equal(res.status, 409)
    assert.equal((await res.json()).error.code, 'DASHBOARD_SCREENSHOT_REFERENCE_INVALID')
  })
}

test('A2: private live-dashboard-images proxy fails closed on unauthenticated, RLS-hidden shift, and storage denial', async () => {
  let downloads = 0
  const unauth = makeLegacyHandler({
    authenticated: false,
    onDownload: () => { downloads += 1 },
  })
  assert.equal(
    (await unauth.GET(new Request('https://ops.example.test/api/dashboard-screenshots?storage_path=dashboard%2Fshift-1%2Fold.png'))).status,
    401,
  )

  const hidden = makeLegacyHandler({
    linked: null,
    onDownload: () => { downloads += 1 },
  })
  assert.equal(
    (await hidden.GET(new Request('https://ops.example.test/api/dashboard-screenshots?storage_path=dashboard%2Fshift-1%2Fold.png'))).status,
    404,
  )
  assert.equal(downloads, 0)

  const denied = makeLegacyHandler({
    blob: null,
    downloadError: { message: 'Access denied' },
  })
  assert.equal(
    (await denied.GET(new Request('https://ops.example.test/api/dashboard-screenshots?storage_path=dashboard%2Fshift-1%2Fold.png'))).status,
    502,
  )
})
