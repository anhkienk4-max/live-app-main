import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { FileUploadInput, FileUploadResult } from '@/lib/files/fileProvider'
import { OPERATIONAL_FILE_CATEGORIES } from '@/lib/files/operationalFileCatalog'
import registry from '@/docs/storage/ADA_OPS_FOLDER_REGISTRY_20261102.json'
import routeMap from '@/docs/storage/ADA_OPS_STORAGE_ROUTE_MAP_V1.json'
import {
  ATTENDANCE_DRIVE_FOLDER_GROUPS,
  canWriteOperationalStoragePlacement,
  domainFolderForAttendanceGroup,
  domainFolderForAttendancePhoto,
  domainFolderAncestors,
  domainFolderForCategory,
  domainFolderForReportGroup,
  REPORT_ARTIFACT_GROUPS,
  type ReportArtifactGroup,
} from '@/lib/files/operationalStorageDomainMap'
import { createOperationalStorageDomainRouteRepository } from '@/lib/server/operationalStorageRouteRepository'
import { createOperationalStorageFolderMaterializer } from '@/lib/server/operationalStorageFolderMaterializer'
import { createOperationalFileRouteHandler } from '@/lib/server/operationalFileRouteHandler'
import { createOperationalStorageDriveProbeHandler, isOperationalStorageDriveProbeEnabled } from '@/lib/server/operationalStorageDriveProbeHandler'
import { createScheduleSourceStorageHandler } from '@/lib/server/scheduleSourceStorageHandler'

const files = new Map(registry.folders.map(folder => [folder.path, folder]))

function registryClient(
  overrides: Record<string, Partial<(typeof registry.folders)[number]>> = {},
  shift = { id: 'shift-123', date: '2026-11-01', brand_id: 'brand-shared', platform_id: 'platform-shared', agency_code: 'snap', execution_source: 'agency' },
) {
  const requestedPaths: string[][] = []
  const client = {
    from(table: string) {
      if (table === 'shifts') {
        const query = {
          select() { return query },
          eq() { return query },
          is() { return query },
          async maybeSingle() { return { error: null, data: shift } },
        }
        return query
      }
      assert.equal(table, 'operational_storage_domain_folders')
      const query = {
        select() { return query },
        async in(_column: string, paths: string[]) {
          requestedPaths.push(paths)
          return {
            error: null,
            data: paths.flatMap(path => {
              const entry = files.get(path)
              return entry ? [{
                folder_path: entry.path,
                folder_id: overrides[path]?.id ?? entry.id,
                parent_folder_id: overrides[path]?.parent_id ?? entry.parent_id,
                access_classification: overrides[path]?.access_classification ?? entry.access_classification,
                active: true,
                verified_created: true,
              }] : []
            }),
          }
        },
      }
      return query
    },
  }
  return { client: client as unknown as SupabaseClient, requestedPaths }
}

test('domain resolver covers all 15 categories and 9 report groups using exact registry IDs and parent paths', async () => {
  assert.equal(OPERATIONAL_FILE_CATEGORIES.length, 15)
  assert.equal(REPORT_ARTIFACT_GROUPS.length, 9)
  const state = registryClient()
  const resolver = createOperationalStorageDomainRouteRepository({ client: state.client })

  for (const category of OPERATIONAL_FILE_CATEGORIES) {
    const expected = domainFolderForCategory(category)
    const placement = await resolver.resolveDomainCategoryPlacement(category, 'uat.txt')
    assert.equal(placement.baseFolderId, expected.folderId, category)
    assert.equal(placement.expectedBaseParentId, expected.parentFolderId, category)
    assert.deepEqual(placement.folderSegments, [], category)
    assert.equal(placement.folderPath, routeMap.standard_category_routes[category].path, category)
  }

  for (const group of REPORT_ARTIFACT_GROUPS) {
    const expected = domainFolderForReportGroup(group)
    const placement = await resolver.resolveReportArtifactGroupPlacement({
      group: group as ReportArtifactGroup,
      shiftId: 'shift-123', shiftDate: '2026-10-31', brandId: 'brand-1', platformId: 'platform-1',
      agencyCode: 'ada', executionSource: 'internal', fileName: 'report.png',
    })
    assert.equal(placement.baseFolderId, routeMap.report_root_id, group)
    assert.equal(placement.expectedBaseParentId, expected.parentFolderId, group)
    assert.deepEqual(placement.folderSegments, [
      'brand-1', 'platform-1', '2026', '10', 'SHIFT_20261031__shift-123', routeMap.report_artifact_groups[group],
    ], group)
    assert.equal(placement.folderSegments.includes('00_SHIFT_FOLDER_TEMPLATE'), false)
  }
  assert.ok(state.requestedPaths.every(paths => paths.length > 0 && paths[0] === '00_ADA_OPS_PLATFORM'))
})

test('new report artifacts are isolated by persisted Shift agency without changing internal paths', async () => {
  const resolver = createOperationalStorageDomainRouteRepository({ client: registryClient().client })
  const base = {
    group: 'dashboard_30min' as ReportArtifactGroup,
    shiftId: 'shift-123',
    shiftDate: '2026-11-03',
    brandId: 'brand-shared',
    platformId: 'platform-shared',
    fileName: 'safe-synthetic.png',
  }
  const internal = await resolver.resolveReportArtifactGroupPlacement({
    ...base, agencyCode: 'ada', executionSource: 'internal',
  })
  const snap = await resolver.resolveReportArtifactGroupPlacement({
    ...base, agencyCode: 'snap', executionSource: 'agency',
  })
  const ai = await resolver.resolveReportArtifactGroupPlacement({
    ...base, agencyCode: 'live_ai', executionSource: 'agency',
  })
  const unchangedTail = ['brand-shared', 'platform-shared', '2026', '11', 'SHIFT_20261103__shift-123', '04_DASHBOARD_30MIN']
  assert.deepEqual(internal.folderSegments, unchangedTail)
  assert.deepEqual(snap.folderSegments, ['EXTERNAL', 'SNAP', ...unchangedTail])
  assert.deepEqual(ai.folderSegments, ['EXTERNAL', 'AI', ...unchangedTail])
  assert.equal(new Set([internal.folderPath, snap.folderPath, ai.folderPath]).size, 3)
  assert.equal(snap.baseFolderId, routeMap.report_root_id)
  assert.equal(ai.baseFolderId, routeMap.report_root_id)
  assert.equal(snap.sensitive, true)
  assert.equal(ai.sensitive, true)
})

test('attendance photo folders resolve from the persisted parent Shift and exact check-in/out registry roots', async () => {
  const state = registryClient()
  const resolver = createOperationalStorageDomainRouteRepository({ client: state.client })
  const base = { shiftId: 'shift-123', shiftDate: '2026-11-01', fileName: 'synthetic.jpg' }
  const checkIn = await resolver.resolveAttendancePhotoPlacement({
    ...base, operationalRole: 'host', eventKind: 'check_in',
  })
  const checkOut = await resolver.resolveAttendancePhotoPlacement({
    ...base, operationalRole: 'support', eventKind: 'check_out',
  })

  assert.equal(checkIn.baseFolderId, domainFolderForAttendancePhoto('check_in').folderId)
  assert.equal(checkOut.baseFolderId, domainFolderForAttendancePhoto('check_out').folderId)
  assert.notEqual(checkIn.baseFolderId, checkOut.baseFolderId)
  assert.deepEqual(checkIn.folderSegments, [
    'EXTERNAL', 'SNAP', 'brand-shared', 'platform-shared', '2026', '11', 'SHIFT_20261101__shift-123', 'HOST',
  ])
  assert.deepEqual(checkOut.folderSegments, [
    'EXTERNAL', 'SNAP', 'brand-shared', 'platform-shared', '2026', '11', 'SHIFT_20261101__shift-123', 'TRO',
  ])
  assert.equal(checkIn.sensitive, true)
  assert.equal(canWriteOperationalStoragePlacement(checkIn.accessClassification ?? '', checkIn.sensitive ?? false), false)
  assert.ok(state.requestedPaths.some(paths => paths.at(-1)?.endsWith('/01_CHECKIN_PHOTOS')))
  assert.ok(state.requestedPaths.some(paths => paths.at(-1)?.endsWith('/02_CHECKOUT_PHOTOS')))
})

test('attendance placement preserves ADA paths, rejects unknown agency, and does not roll overnight shift dates', async () => {
  const internal = createOperationalStorageDomainRouteRepository({ client: registryClient({}, {
    id: 'parent-shift', date: '2026-11-01', brand_id: 'brand-a', platform_id: 'platform-a',
    agency_code: 'ada', execution_source: 'internal',
  }).client })
  const placement = await internal.resolveAttendancePhotoPlacement({
    shiftId: 'parent-shift', shiftDate: '2026-11-01', operationalRole: 'technical',
    eventKind: 'check_out', fileName: 'checkout.jpg',
  })
  assert.deepEqual(placement.folderSegments, [
    'brand-a', 'platform-a', '2026', '11', 'SHIFT_20261101__parent-shift', 'KY_THUAT',
  ])

  const missingAgency = createOperationalStorageDomainRouteRepository({ client: registryClient({}, {
    id: 'shift-123', date: '2026-11-01', brand_id: 'brand-a', platform_id: 'platform-a',
    agency_code: null, execution_source: 'agency',
  }).client })
  await assert.rejects(missingAgency.resolveAttendancePhotoPlacement({
    shiftId: 'shift-123', shiftDate: '2026-11-01', operationalRole: 'host',
    eventKind: 'check_in', fileName: 'checkin.jpg',
  }), /STORAGE_EXECUTION_SOURCE_NOT_CONFIGURED/u)

  await assert.rejects(internal.resolveAttendancePhotoPlacement({
    shiftId: 'parent-shift', shiftDate: '2026-11-02', operationalRole: 'host',
    eventKind: 'check_in', fileName: 'checkin.jpg',
  }), /STORAGE_ROUTE_CONFIG_INVALID/u)
})

test('attendance placement isolates two Agencies, Brands, and Platforms and keeps the persisted overnight shift date', async () => {
  const paths = new Set<string>()
  for (const agency of [
    { code: 'ada', execution: 'internal' as const },
    { code: 'snap', execution: 'agency' as const },
  ]) {
    for (const brand of ['brand-a', 'brand-b']) {
      for (const platform of ['platform-a', 'platform-b']) {
        const shiftId = `${agency.code}-${brand}-${platform}`
        const resolver = createOperationalStorageDomainRouteRepository({ client: registryClient({}, {
          id: shiftId, date: '2026-12-31', start_time: '23:00', end_time: '02:00',
          brand_id: brand, platform_id: platform, agency_code: agency.code, execution_source: agency.execution,
        }).client })
        const placement = await resolver.resolveAttendancePhotoPlacement({
          shiftId, shiftDate: '2026-12-31', operationalRole: 'host',
          eventKind: 'check_in', fileName: 'synthetic.jpg',
        })
        const expectedPrefix = agency.execution === 'agency' ? ['EXTERNAL', 'SNAP'] : []
        assert.deepEqual(placement.folderSegments.slice(0, expectedPrefix.length), expectedPrefix)
        assert.ok(placement.folderSegments.includes(brand))
        assert.ok(placement.folderSegments.includes(platform))
        assert.ok(placement.folderSegments.includes('2026') && placement.folderSegments.includes('12'))
        assert.ok(placement.folderSegments.includes('SHIFT_20261231__' + shiftId))
        assert.equal(placement.folderSegments.at(-1), 'HOST')
        paths.add(placement.folderPath)
      }
    }
  }
  assert.equal(paths.size, 8)
})

test('attendance event and review folder groups use only the Owner registry paths and remain sensitive', async () => {
  const state = registryClient()
  const routes = createOperationalStorageDomainRouteRepository({ client: state.client })
  for (const group of Object.keys(ATTENDANCE_DRIVE_FOLDER_GROUPS) as Array<keyof typeof ATTENDANCE_DRIVE_FOLDER_GROUPS>) {
    const expected = domainFolderForAttendanceGroup(group)
    const placement = await routes.resolveAttendanceDriveFolderPlacement({
      group, shiftId: 'shift-123', shiftDate: '2026-11-01', fileName: 'manifest.json',
    })
    assert.equal(placement.baseFolderId, expected.folderId, group)
    assert.equal(placement.expectedBaseParentId, expected.parentFolderId, group)
    assert.deepEqual(placement.folderSegments, [
      'EXTERNAL', 'SNAP', 'brand-shared', 'platform-shared', '2026', '11', 'SHIFT_20261101__shift-123',
    ], group)
    assert.equal(placement.sensitive, true, group)
    assert.equal(canWriteOperationalStoragePlacement(placement.accessClassification ?? '', true), false, group)
    assert.ok(state.requestedPaths.some(paths => paths.at(-1) === expected.path), group)
  }
})

test('new report routing fails closed for missing, mismatched or unknown Agency instead of using SNAP', async () => {
  const resolver = createOperationalStorageDomainRouteRepository({ client: registryClient().client })
  const base = {
    group: 'kv_before' as ReportArtifactGroup,
    shiftId: 'shift-123',
    shiftDate: '2026-11-03',
    brandId: 'brand-1',
    platformId: 'platform-1',
    fileName: 'safe-synthetic.png',
  }
  for (const scope of [
    { agencyCode: null, executionSource: 'agency' as const },
    { agencyCode: 'ada', executionSource: 'agency' as const },
    { agencyCode: 'snap', executionSource: 'internal' as const },
    { agencyCode: 'live_ai', executionSource: 'internal' as const },
    { agencyCode: 'unknown', executionSource: 'agency' as const },
  ]) {
    await assert.rejects(
      resolver.resolveReportArtifactGroupPlacement({ ...base, ...scope }),
      /STORAGE_(EXECUTION_SOURCE_NOT_CONFIGURED|ROUTE_CONFIG_INVALID)/u,
    )
  }
})

test('domain resolver fails closed when a registry ID/parent/classification is not the approved mapping', async () => {
  const route = routeMap.standard_category_routes.sop_document
  for (const override of [
    { [route.path]: { id: 'different-id' } },
    { [route.path]: { parent_id: 'different-parent' } },
  ]) {
    const state = registryClient(override)
    const resolver = createOperationalStorageDomainRouteRepository({ client: state.client })
    await assert.rejects(resolver.resolveDomainCategoryPlacement('sop_document', 'uat.pdf'), /STORAGE_CATEGORY_NOT_CONFIGURED/u)
  }
})

test('pending ACL routes allow only non-sensitive categories and never infer ACL verification from sensitivity', async () => {
  const pending = Object.fromEntries(Object.values(routeMap.standard_category_routes)
    .map(route => [route.path, { access_classification: 'pending_restriction_no_sensitive_upload' as const }]))
  const state = registryClient(pending)
  const resolver = createOperationalStorageDomainRouteRepository({ client: state.client })
  for (const category of OPERATIONAL_FILE_CATEGORIES) {
    const route = await resolver.resolveDomainCategoryPlacement(category, 'synthetic-uat.dat')
    assert.equal(route.accessClassification, 'pending_restriction_no_sensitive_upload', category)
    assert.equal(route.sensitive, domainFolderForCategory(category).sensitive, category)
    assert.equal(canWriteOperationalStoragePlacement(route.accessClassification ?? '', route.sensitive ?? false), !route.sensitive, category)
  }
  assert.equal(domainFolderForCategory('schedule_source').sensitive, true)
  assert.equal(canWriteOperationalStoragePlacement('shared', domainFolderForCategory('schedule_source').sensitive), false)
  assert.equal(canWriteOperationalStoragePlacement('pending_restriction_no_sensitive_upload', domainFolderForCategory('schedule_source').sensitive), false)
  assert.equal(canWriteOperationalStoragePlacement('restricted_verified', true), true)
  assert.equal(canWriteOperationalStoragePlacement('restricted_pending_app_acl_verification', false), false)
  assert.equal(canWriteOperationalStoragePlacement('shared_schema_template_only', false), false)
})

test('restricted-pending registry status is preserved and never becomes an upload grant', async () => {
  const route = routeMap.standard_category_routes.schedule_export
  const resolver = createOperationalStorageDomainRouteRepository({
    client: registryClient({ [route.path]: { access_classification: 'restricted_pending_app_acl_verification' } }).client,
  })
  const placement = await resolver.resolveDomainCategoryPlacement('schedule_export', 'synthetic.csv')
  assert.equal(placement.accessClassification, 'restricted_pending_app_acl_verification')
  assert.equal(canWriteOperationalStoragePlacement(placement.accessClassification ?? '', placement.sensitive ?? false), false)
})

test('domain materialization requires positive Google Drive write capability on the exact target folder', async () => {
  const placement = await createOperationalStorageDomainRouteRepository({ client: registryClient().client })
    .resolveDomainCategoryPlacement('schedule_export', 'synthetic.csv')
  const materialize = createOperationalStorageFolderMaterializer(
    async (parentId, name, provider) => ({ id: `${parentId}/${name}`, parentId, name, provider }),
    async id => ({ id, kind: 'folder', trashed: false, parent_ids: [placement.expectedBaseParentId!], capabilities: { canAddChildren: false } }),
  )
  await assert.rejects(() => materialize(placement), /GOOGLE_DRIVE_FOLDER_NOT_WRITABLE/u)
})

test('domain folder materializer rejects unknown or ambiguous Drive identity before creating descendants', async () => {
  const placement = await createOperationalStorageDomainRouteRepository({ client: registryClient().client })
    .resolveAttendancePhotoPlacement({
      shiftId: 'shift-123', shiftDate: '2026-11-01', operationalRole: 'host',
      eventKind: 'check_in', fileName: 'synthetic.jpg',
    })
  for (const scenario of ['base-unknown', 'base-multi-parent', 'child-unknown', 'child-multi-parent', 'child-provider', 'child-parent'] as const) {
    let ensures = 0
    let callbacks = 0
    let childParent = ''
    const materialize = createOperationalStorageFolderMaterializer(
      async (parentId, name, provider) => {
        ensures++
        childParent = parentId
        return { id: 'child-folder', parentId: scenario === 'child-parent' ? 'wrong-parent' : parentId,
          name, provider: scenario === 'child-provider' ? 'onedrive' : provider }
      },
      async id => {
        const base = id === placement.baseFolderId
        const parent = base ? placement.expectedBaseParentId! : childParent
        const prefix = base ? 'base' : 'child'
        return { id, kind: 'folder', trashed: scenario === prefix + '-unknown' ? undefined : false,
          parent_ids: scenario === prefix + '-multi-parent' ? [parent, 'unapproved-parent'] : [parent],
          capabilities: { canAddChildren: true } }
      },
    )
    await assert.rejects(() => materialize(placement, async () => { callbacks++ }),
      scenario.startsWith('base-') ? /STORAGE_ROUTE_CONFIG_INVALID/u : /GOOGLE_DRIVE_FOLDER_NOT_WRITABLE/u, scenario)
    assert.equal(ensures, scenario.startsWith('base-') ? 0 : 1, scenario)
    assert.equal(callbacks, 0, scenario)
  }
})

test('folder materializer reports the actual Drive parent and leaf IDs for persistence', async () => {
  const placement = await createOperationalStorageDomainRouteRepository({ client: registryClient().client })
    .resolveAttendancePhotoPlacement({
      shiftId: 'shift-123', shiftDate: '2026-11-01', operationalRole: 'host',
      eventKind: 'check_in', fileName: 'synthetic.jpg',
    })
  const parents = new Map<string, string[]>([[placement.baseFolderId, [placement.expectedBaseParentId!]]])
  let nextId = 0
  const folders: Array<{ id: string; parentId: string; name: string; logicalPath: string; isLeaf: boolean }> = []
  const materialize = createOperationalStorageFolderMaterializer(
    async (parentId, name, provider) => {
      const id = `drive-folder-${++nextId}`
      parents.set(id, [parentId])
      return { id, parentId, name, provider }
    },
    async id => ({ id, kind: 'folder', trashed: false, parent_ids: parents.get(id), capabilities: { canAddChildren: true } }),
  )
  const leafId = await materialize(placement, async folder => { folders.push(folder) })
  assert.equal(leafId, folders.at(-1)?.id)
  assert.equal(folders.at(-1)?.parentId, `drive-folder-${placement.folderSegments.length - 1}`)
  assert.equal(folders.at(-1)?.logicalPath, placement.folderPath)
  assert.equal(folders.at(-1)?.isLeaf, true)
  assert.equal(folders.length, placement.folderSegments.length)
})

test('attendance folder materialization reuses verified shift prefixes across photo roles', async () => {
  const routes = createOperationalStorageDomainRouteRepository({ client: registryClient().client })
  const [host, support] = await Promise.all([
    routes.resolveAttendancePhotoPlacement({
      shiftId: 'shift-123', shiftDate: '2026-11-01', operationalRole: 'host',
      eventKind: 'check_in', fileName: 'host.jpg',
    }),
    routes.resolveAttendancePhotoPlacement({
      shiftId: 'shift-123', shiftDate: '2026-11-01', operationalRole: 'support',
      eventKind: 'check_in', fileName: 'support.jpg',
    }),
  ])
  const parents = new Map<string, string[]>([[host.baseFolderId, [host.expectedBaseParentId!]]])
  const folders = new Map<string, { id: string; parentId: string; name: string; provider: 'google_drive' }>()
  let ensures = 0
  let metadataReads = 0
  const leaves: Array<{ id: string; logicalPath: string; isLeaf: boolean }> = []
  const materialize = createOperationalStorageFolderMaterializer(
    async (parentId, name, provider) => {
      ensures += 1
      const key = JSON.stringify([provider, parentId, name])
      let folder = folders.get(key)
      if (!folder) {
        const id = `drive-folder-${folders.size + 1}`
        folder = { id, parentId, name, provider }
        folders.set(key, folder)
        parents.set(id, [parentId])
      }
      return folder
    },
    async id => {
      metadataReads += 1
      return { id, kind: 'folder', trashed: false, parent_ids: parents.get(id), capabilities: { canAddChildren: true } }
    },
    true,
  )

  const hostId = await materialize(host, async folder => { if (folder.isLeaf) leaves.push(folder) })
  const supportId = await materialize(support, async folder => { if (folder.isLeaf) leaves.push(folder) })

  assert.notEqual(hostId, supportId)
  assert.equal(ensures, host.folderSegments.length * 2, 'Both routes still use provider ensureFolder for duplicate checks')
  assert.equal(metadataReads, host.folderSegments.length + 2, 'Verified metadata is reused for shared path segments')
  assert.deepEqual(leaves.map(folder => folder.logicalPath), [host.folderPath, support.folderPath])
})

test('concurrent attendance folder retries share each in-flight Drive folder create', async () => {
  const placement = await createOperationalStorageDomainRouteRepository({ client: registryClient().client })
    .resolveAttendancePhotoPlacement({
      shiftId: 'shift-123', shiftDate: '2026-11-01', operationalRole: 'host',
      eventKind: 'check_in', fileName: 'synthetic.jpg',
    })
  const parents = new Map<string, string[]>([[placement.baseFolderId, [placement.expectedBaseParentId!]]])
  const folders = new Map<string, { id: string; parentId: string; name: string; provider: 'google_drive' }>()
  let providerEnsures = 0
  const ensureFolder = async (parentId: string, name: string, provider: 'google_drive') => {
    providerEnsures += 1
    await new Promise(resolve => setTimeout(resolve, 1))
    const key = JSON.stringify([provider, parentId, name])
    let folder = folders.get(key)
    if (!folder) {
      folder = { id: `drive-folder-${folders.size + 1}`, parentId, name, provider }
      folders.set(key, folder)
      parents.set(folder.id, [parentId])
    }
    return folder
  }
  const materializeA = createOperationalStorageFolderMaterializer(
    ensureFolder,
    async id => ({ id, kind: 'folder', trashed: false, parent_ids: parents.get(id), capabilities: { canAddChildren: true } }),
  )
  const materializeB = createOperationalStorageFolderMaterializer(
    ensureFolder,
    async id => ({ id, kind: 'folder', trashed: false, parent_ids: parents.get(id), capabilities: { canAddChildren: true } }),
  )

  const [leafA, leafB] = await Promise.all([materializeA(placement), materializeB(placement)])
  assert.equal(leafA, leafB)
  assert.equal(folders.size, placement.folderSegments.length)
  assert.equal(providerEnsures, placement.folderSegments.length)
})

test('all nine report groups remain sensitive until every registered ancestor is verified restricted', async () => {
  const pending = registryClient({ [routeMap.standard_category_routes.live_snapshot.path]: {
    access_classification: 'pending_restriction_no_sensitive_upload',
  } })
  const pendingRoutes = createOperationalStorageDomainRouteRepository({ client: pending.client })
  for (const group of REPORT_ARTIFACT_GROUPS) {
    const placement = await pendingRoutes.resolveReportArtifactGroupPlacement({
      group: group as ReportArtifactGroup, shiftId: 'shift-123', shiftDate: '2026-10-31',
      brandId: 'brand-1', platformId: 'platform-1',
      agencyCode: 'ada', executionSource: 'internal', fileName: 'fake.png',
    })
    assert.equal(placement.sensitive, true, group)
    assert.equal(canWriteOperationalStoragePlacement(placement.accessClassification ?? '', placement.sensitive ?? false), false, group)
  }
  const restricted = Object.fromEntries(domainFolderAncestors(routeMap.standard_category_routes.live_snapshot.path)
    .map(path => [path, { access_classification: 'restricted_verified' as const }]))
  const approvedRoutes = createOperationalStorageDomainRouteRepository({ client: registryClient(restricted).client })
  for (const group of REPORT_ARTIFACT_GROUPS) {
    const placement = await approvedRoutes.resolveReportArtifactGroupPlacement({
      group: group as ReportArtifactGroup, shiftId: 'shift-123', shiftDate: '2026-10-31',
      brandId: 'brand-1', platformId: 'platform-1',
      agencyCode: 'ada', executionSource: 'internal', fileName: 'fake.png',
    })
    assert.equal(placement.accessClassification, 'restricted_verified', group)
    assert.equal(canWriteOperationalStoragePlacement(placement.accessClassification ?? '', placement.sensitive ?? false), true, group)
  }
})

test('operational file API sends resolved category folder to provider and verifies readback before metadata insert', async () => {
  const state = operationalClient()
  const routeState = registryClient()
  const domainRoutes = createOperationalStorageDomainRouteRepository({ client: routeState.client })
  const bytes = new Uint8Array([1, 2, 3, 4])
  const checksum = createHash('sha256').update(bytes).digest('hex')
  let placementFolder = ''
  const uploads: FileUploadInput[] = []
  const storage = {
    async upload(input: FileUploadInput): Promise<FileUploadResult> {
      uploads.push(input)
      return { asset: {
        id: 'drive-file-id', provider: 'google_drive', external_file_id: 'drive-file-id',
        external_parent_id: input.external_parent_id, name: input.name, mime_type: input.mime_type,
        size_bytes: input.size_bytes, checksum_sha256: input.checksum_sha256,
        entity_type: input.entity_type, entity_id: input.entity_id, status: 'active', created_by: input.created_by,
        created_at: new Date().toISOString(),
      } }
    },
    async getMetadata(reference: { external_file_id: string } | string) {
      const id = typeof reference === 'string' ? reference : reference.external_file_id
      return { id, kind: 'file' as const, parent_ids: [placementFolder], trashed: false }
    },
    async read() { return bytes },
    async delete() {},
    async ensureFolder() { throw new Error('unused') },
  }
  const handler = createOperationalFileRouteHandler({
    createClient: () => state.db,
    resolveUser: async () => ({ id: 'admin', systemPermission: 'admin', businessUserId: 'admin' }),
    storage: storage as never,
    domainRoutes,
    materializeFolders: async placement => { placementFolder = placement.baseFolderId; return placement.baseFolderId },
    routingMode: 'domain_first',
  })
  const form = new FormData()
  form.set('brand_id', 'brand-1')
  form.set('platform_id', 'platform-1')
  form.set('period_date', '2026-10-31')
  form.set('execution_source', 'internal')
  form.set('category', 'sop_document')
  form.set('file', new File([bytes], 'guide.pdf', { type: 'application/pdf' }))
  const response = await handler.POST(new Request('https://example.test/api/operational-files', { method: 'POST', body: form }))
  assert.equal(response.status, 200)
  assert.equal(uploads.length, 1)
  assert.equal(uploads[0].external_parent_id, domainFolderForCategory('sop_document').folderId)
  assert.equal(state.rows[0]?.external_file_id, 'drive-file-id')
  assert.equal(state.rows[0]?.checksum_sha256, checksum)
})

test('schedule-source API requires no shift or execution_source and serves only verified provider readback', async () => {
  const state = scheduleClient()
  const bytes = new Uint8Array([9, 8, 7])
  const checksum = createHash('sha256').update(bytes).digest('hex')
  let uploadedParent = ''
  let uploadCount = 0
  let sourceExists = true
  const storage = {
    async upload(input: FileUploadInput): Promise<FileUploadResult> {
      uploadCount += 1
      uploadedParent = input.external_parent_id ?? ''
      return { asset: { id: 'source-drive-id', provider: 'google_drive', external_file_id: 'source-drive-id',
        external_parent_id: uploadedParent, name: input.name, mime_type: input.mime_type,
        size_bytes: input.size_bytes, checksum_sha256: input.checksum_sha256, entity_type: 'schedule_import',
        entity_id: 'batch-1', status: 'active', created_by: 'admin', created_at: new Date().toISOString() } }
    },
    async getMetadata(reference: { external_file_id: string } | string) {
      const id = typeof reference === 'string' ? reference : reference.external_file_id
      if (id === 'source-drive-id' && !sourceExists) throw new Error('GOOGLE_DRIVE_FILE_NOT_FOUND')
      return { id, kind: id === uploadedParent ? 'folder' as const : 'file' as const,
        parent_ids: id === uploadedParent ? ['1T7r-SHC0yKylszPMoToHccZ3tTOnCDkh'] : [uploadedParent], trashed: false }
    },
    async read() { return bytes },
    async delete() {},
    async ensureFolder() { throw new Error('unused') },
  }
  const handler = createScheduleSourceStorageHandler({
    createClient: () => state.db,
    resolveUser: async () => ({ id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }),
    storage: storage as never,
    domainRoutes: {
      async resolveDomainCategoryPlacement(category) {
        assert.equal(category, 'schedule_source')
        return { provider: 'google_drive', storageProfile: 'DOMAIN_CATEGORY_FOLDER',
          rootFolderId: '1T7r-SHC0yKylszPMoToHccZ3tTOnCDkh', baseFolderId: 'schedule-folder',
          folderSegments: [], folderPath: 'schedule_source', expectedBaseParentId: 'schedule-parent',
          accessClassification: 'restricted_verified', sensitive: true, fileName: 'original.xlsx',
          logicalCategory: 'data_source', periodLabel: '' }
      },
      async resolveAttendancePhotoBasePlacement() { throw new Error('attendance route must not be used') },
      async resolveAttendancePhotoPlacement() { throw new Error('attendance route must not be used') },
      async resolveReportArtifactGroupPlacement() { throw new Error('unused') },
    },
    materializeFolders: async () => 'schedule-folder',
  })
  const form = new FormData()
  form.set('batch_id', 'batch-1')
  form.set('file', new File([bytes], 'original.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const response = await handler.POST(new Request('https://example.test/api/schedule-source-files', { method: 'POST', body: form }))
  assert.equal(response.status, 200)
  assert.equal(uploadedParent, 'schedule-folder')
  assert.equal(state.rows[0]?.external_file_id, 'source-drive-id')
  assert.equal(state.rows[0]?.checksum_sha256, checksum)
  assert.equal(Object.hasOwn(state.rows[0] ?? {}, 'shift_id'), false)
  assert.equal(Object.hasOwn(state.rows[0] ?? {}, 'execution_source'), false)

  const read = await handler.GET(new Request(`https://example.test/api/schedule-source-files?file_id=${state.rows[0]?.id}`))
  assert.equal(read.status, 200)
  assert.deepEqual(new Uint8Array(await read.arrayBuffer()), bytes)
  const verified = await handler.GET(new Request(`https://example.test/api/schedule-source-files?file_id=${state.rows[0]?.id}&verify_only=true`))
  assert.equal(verified.status, 200)
  assert.equal((await verified.json() as { checksum_sha256?: string }).checksum_sha256, checksum)

  const retryForm = new FormData()
  retryForm.set('batch_id', 'batch-1')
  retryForm.set('file', new File([bytes], 'original.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const retry = await handler.POST(new Request('https://example.test/api/schedule-source-files', { method: 'POST', body: retryForm }))
  assert.equal(retry.status, 200)
  assert.equal((await retry.json() as { reused?: boolean }).reused, true)
  assert.equal(uploadCount, 1)

  sourceExists = false
  const stale = await handler.GET(new Request(`https://example.test/api/schedule-source-files?file_id=${state.rows[0]?.id}&verify_only=true`))
  assert.equal(stale.status, 502)
  assert.equal(state.rows[0]?.reconciliation_status, 'reconciliation_required')

  const unknownBatchForm = new FormData()
  unknownBatchForm.set('batch_id', 'forged-batch')
  unknownBatchForm.set('file', new File([bytes], 'forged.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const unknownBatch = await handler.POST(new Request('https://example.test/api/schedule-source-files', { method: 'POST', body: unknownBatchForm }))
  assert.equal(unknownBatch.status, 404)

  const foreign = createScheduleSourceStorageHandler({
    createClient: () => state.db,
    resolveUser: async () => ({ id: 'foreign-auth', systemPermission: 'admin', businessUserId: 'foreign-user' }),
    storage: storage as never,
    domainRoutes: {
      async resolveDomainCategoryPlacement() { throw new Error('not reached') },
      async resolveAttendancePhotoBasePlacement() { throw new Error('not reached') },
      async resolveAttendancePhotoPlacement() { throw new Error('not reached') },
      async resolveReportArtifactGroupPlacement() { throw new Error('not reached') },
    },
  })
  const foreignForm = new FormData()
  foreignForm.set('batch_id', 'batch-1')
  foreignForm.set('file', new File([bytes], 'foreign.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  assert.equal((await foreign.POST(new Request('https://example.test/api/schedule-source-files', { method: 'POST', body: foreignForm }))).status, 404)
  assert.equal(uploadCount, 1)
})

test('schedule-source upload cannot register provider-verified metadata for a missing Drive file', async () => {
  const state = scheduleClient()
  const bytes = new Uint8Array([1, 3, 5])
  const handler = createScheduleSourceStorageHandler({
    createClient: () => state.db,
    resolveUser: async () => ({ id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }),
    storage: {
      async upload(input: FileUploadInput): Promise<FileUploadResult> {
        return { asset: { id: 'fake-drive-id', provider: 'google_drive', external_file_id: 'fake-drive-id',
          external_parent_id: input.external_parent_id ?? '', name: input.name, mime_type: input.mime_type,
          size_bytes: input.size_bytes, checksum_sha256: input.checksum_sha256, entity_type: 'schedule_import',
          entity_id: 'batch-1', status: 'active', created_by: 'admin', created_at: new Date().toISOString() } }
      },
      async getMetadata() { throw new Error('GOOGLE_DRIVE_FILE_NOT_FOUND') },
      async read() { throw new Error('GOOGLE_DRIVE_FILE_NOT_FOUND') },
      async delete() { throw new Error('GOOGLE_DRIVE_FILE_NOT_FOUND') },
    } as never,
    domainRoutes: {
      async resolveDomainCategoryPlacement() {
        return { provider: 'google_drive', storageProfile: 'DOMAIN_CATEGORY_FOLDER', rootFolderId: 'root',
          baseFolderId: 'schedule-folder', folderSegments: [], folderPath: 'raw', expectedBaseParentId: 'parent',
          accessClassification: 'restricted_verified', sensitive: true, fileName: 'original.xlsx',
          logicalCategory: 'data_source', periodLabel: '' }
      },
      async resolveAttendancePhotoBasePlacement() { throw new Error('attendance route must not be used') },
      async resolveAttendancePhotoPlacement() { throw new Error('attendance route must not be used') },
      async resolveReportArtifactGroupPlacement() { throw new Error('unused') },
    },
    materializeFolders: async () => 'schedule-folder',
  })
  const form = new FormData()
  form.set('batch_id', 'batch-1')
  form.set('file', new File([bytes], 'original.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const response = await handler.POST(new Request('https://example.test/api/schedule-source-files', { method: 'POST', body: form }))
  assert.equal(response.status, 502)
  assert.equal(state.rows[0]?.external_file_id, 'fake-drive-id')
  assert.equal(state.rows[0]?.reconciliation_status, 'reconciliation_required')
})

test('schedule-source upload fails closed while the route ACL remains pending', async () => {
  const state = scheduleClient()
  let uploads = 0
  const handler = createScheduleSourceStorageHandler({
    createClient: () => state.db,
    resolveUser: async () => ({ id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }),
    storage: { async upload() { uploads += 1; throw new Error('must not upload') } } as never,
    domainRoutes: {
      async resolveDomainCategoryPlacement() {
        return { provider: 'google_drive', storageProfile: 'DOMAIN_CATEGORY_FOLDER', rootFolderId: 'root',
          baseFolderId: 'schedule-folder', folderSegments: [], folderPath: 'raw', expectedBaseParentId: 'parent',
          accessClassification: 'pending_restriction_no_sensitive_upload', sensitive: true,
          fileName: 'original.xlsx', logicalCategory: 'data_source', periodLabel: '' }
      },
      async resolveAttendancePhotoBasePlacement() { throw new Error('attendance route must not be used') },
      async resolveAttendancePhotoPlacement() { throw new Error('attendance route must not be used') },
      async resolveReportArtifactGroupPlacement() { throw new Error('unused') },
    },
  })
  const form = new FormData()
  form.set('batch_id', 'batch-1')
  form.set('file', new File([new Uint8Array([1])], 'original.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const response = await handler.POST(new Request('https://example.test/api/schedule-source-files', { method: 'POST', body: form }))
  assert.equal(response.status, 423)
  assert.equal(uploads, 0)
  assert.equal(state.rows.length, 0)
})

test('operational-file reads require the actor assignment and never redirect private large files to Drive', async () => {
  const bytes = new Uint8Array([4, 5, 6])
  const row = {
    id: 'file-1', scope_key: 'shift:shift-1', category: 'live_snapshot', shift_id: 'shift-1',
    brand_id: 'brand-1', provider: 'google_drive', external_file_id: 'drive-file-1',
    external_parent_id: 'folder-1', file_name: 'snapshot.png', mime_type: 'image/png',
    size_bytes: bytes.byteLength, checksum_sha256: createHash('sha256').update(bytes).digest('hex'), deleted_at: null,
  }
  const accessDb = (fileRow: Record<string, unknown>, assigned: boolean) => ({
    from(table: string) {
      const filters: Array<(candidate: Record<string, unknown>) => boolean> = []
      const query = {
        select() { return query },
        eq(key: string, value: unknown) { filters.push(candidate => candidate[key] === value); return query },
        is(key: string, value: unknown) { filters.push(candidate => (candidate[key] ?? null) === value); return query },
        in(key: string, values: unknown[]) { filters.push(candidate => values.includes(candidate[key])); return query },
        limit() { return query },
        async maybeSingle() {
          if (table === 'operational_files') return { data: filters.every(filter => filter(fileRow)) ? fileRow : null, error: null }
          if (table === 'brands') {
            const brand = { id: 'brand-1', name: 'Brand One', deleted_at: null }
            return { data: filters.every(filter => filter(brand)) ? brand : null, error: null }
          }
          if (table === 'platforms') {
            const platform = { id: 'platform-1', name: 'Shopee', deleted_at: null }
            return { data: filters.every(filter => filter(platform)) ? platform : null, error: null }
          }
          if (table === 'shifts') {
            const shift = { id: 'shift-1', brand_id: 'brand-1', deleted_at: null }
            return { data: filters.every(filter => filter(shift)) ? shift : null, error: null }
          }
          if (table === 'shift_registrations') return { data: assigned ? { id: 'registration-1', status: 'approved' } : null, error: null }
          throw new Error(`unexpected table ${table}`)
        },
      }
      return query
    },
  })
  let providerReads = 0
  let viewCalls = 0
  const storage = {
    async getMetadata() { providerReads += 1; return { id: 'drive-file-1', kind: 'file' as const, parent_ids: ['folder-1'], trashed: false } },
    async read() { providerReads += 1; return bytes },
    async getViewUrl() { viewCalls += 1; return 'https://drive.google.test/private-file' },
  }
  const member = { id: 'member-auth', businessUserId: 'member-1', systemPermission: 'member' as const }
  const unauthorized = createOperationalFileRouteHandler({ createClient: () => accessDb(row, false) as unknown as SupabaseClient,
    resolveUser: async () => member, storage: storage as never })
  const denied = await unauthorized.GET(new Request('https://example.test/api/operational-files?file_id=file-1'))
  assert.equal(denied.status, 404)
  assert.equal(providerReads, 0)

  const assigned = createOperationalFileRouteHandler({ createClient: () => accessDb(row, true) as unknown as SupabaseClient,
    resolveUser: async () => member, storage: storage as never })
  const allowed = await assigned.GET(new Request('https://example.test/api/operational-files?file_id=file-1'))
  assert.equal(allowed.status, 200)
  assert.deepEqual(new Uint8Array(await allowed.arrayBuffer()), bytes)

  const forged = createOperationalFileRouteHandler({ createClient: () => accessDb({ ...row, brand_id: 'forged-brand' }, true) as unknown as SupabaseClient,
    resolveUser: async () => member, storage: storage as never })
  assert.equal((await forged.GET(new Request('https://example.test/api/operational-files?file_id=file-1'))).status, 404)
  const forgedShift = createOperationalFileRouteHandler({
    createClient: () => accessDb({ ...row, shift_id: 'forged-shift', scope_key: 'shift:forged-shift' }, true) as unknown as SupabaseClient,
    resolveUser: async () => member, storage: storage as never,
  })
  assert.equal((await forgedShift.GET(new Request('https://example.test/api/operational-files?file_id=file-1'))).status, 404)

  const leaderBrandScope = createOperationalFileRouteHandler({
    createClient: () => accessDb(row, true) as unknown as SupabaseClient,
    resolveUser: async () => ({ id: 'leader-auth', businessUserId: 'leader-1', systemPermission: 'leader' }),
    storage: storage as never,
  })
  const deniedBrandScope = await leaderBrandScope.GET(new Request(
    'https://example.test/api/operational-files?brand_id=brand-1&platform_id=platform-1&period_date=2026-11-01&execution_source=internal',
  ))
  assert.equal(deniedBrandScope.status, 403)
  assert.equal(providerReads, 2)

  const large = createOperationalFileRouteHandler({
    createClient: () => accessDb({ ...row, size_bytes: 4 * 1024 * 1024 + 1 }, true) as unknown as SupabaseClient,
    resolveUser: async () => ({ id: 'admin-auth', businessUserId: 'admin', systemPermission: 'admin' }),
    storage: storage as never,
  })
  const beforeLarge = providerReads
  assert.equal((await large.GET(new Request('https://example.test/api/operational-files?file_id=file-1'))).status, 413)
  assert.equal(providerReads, beforeLarge + 1)
  assert.equal(viewCalls, 0)
})

test('production Drive canary is closed by default and self-expires on the same deployment', async () => {
  const start = Date.parse('2026-12-02T05:00:00.000Z')
  const enabled = {
    VERCEL_ENV: 'production', RC19_STORAGE_DRIVE_PROBE_ENABLED: 'true',
    RC19_STORAGE_DRIVE_PROBE_WINDOW_START: new Date(start).toISOString(),
    RC19_STORAGE_DRIVE_PROBE_EXPIRES_AT: new Date(start + 3600_000).toISOString(),
  }
  assert.equal(isOperationalStorageDriveProbeEnabled(enabled, start - 1), false)
  assert.equal(isOperationalStorageDriveProbeEnabled(enabled, start), true)
  assert.equal(isOperationalStorageDriveProbeEnabled(enabled, start + 3600_000 - 1), true)
  assert.equal(isOperationalStorageDriveProbeEnabled(enabled, start + 3600_000), false)
  for (const env of [
    { ...enabled, RC19_STORAGE_DRIVE_PROBE_ENABLED: 'false' },
    { ...enabled, RC19_STORAGE_DRIVE_PROBE_WINDOW_START: undefined },
    { ...enabled, RC19_STORAGE_DRIVE_PROBE_EXPIRES_AT: undefined },
    { ...enabled, RC19_STORAGE_DRIVE_PROBE_EXPIRES_AT: 'invalid' },
    { ...enabled, RC19_STORAGE_DRIVE_PROBE_EXPIRES_AT: '2026-12-02T06:00:00Z' },
    { ...enabled, RC19_STORAGE_DRIVE_PROBE_EXPIRES_AT: new Date(start + 3600_001).toISOString() },
    { ...enabled, RC19_STORAGE_DRIVE_PROBE_EXPIRES_AT: new Date(start).toISOString() },
    { NODE_ENV: 'production', RC19_STORAGE_DRIVE_PROBE_ENABLED: 'true' },
  ]) assert.equal(isOperationalStorageDriveProbeEnabled(env, start), false)
  assert.equal(isOperationalStorageDriveProbeEnabled(enabled, Number.NaN), false)
  const expired = {
    ...enabled, RC19_STORAGE_DRIVE_PROBE_WINDOW_START: new Date(Date.now() - 120_000).toISOString(),
    RC19_STORAGE_DRIVE_PROBE_EXPIRES_AT: new Date(Date.now() - 60_000).toISOString(),
  }
  let dbCalls = 0
  const storageState = probeStorage(new Uint8Array())
  const handler = createOperationalStorageDriveProbeHandler({
    env: expired,
    createClient: () => { dbCalls += 1; throw new Error('unexpected database call') },
    resolveUser: async () => ({ id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }),
    storage: storageState.storage as never,
  })
  for (const mode of ['metadata', 'upload_readback']) {
    const response = await handler(new Request('https://example.test/api/internal/storage-drive-probe', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.test' },
      body: JSON.stringify({ mode }),
    }))
    assert.equal(response.status, 404)
    assert.deepEqual(await response.json(), { ok: false, error: { code: 'STORAGE_PROBE_DISABLED' } })
  }
  assert.equal(dbCalls, 0)
  assert.equal(storageState.uploads, 0)
  assert.equal(storageState.deletes, 0)
})

test('Drive probe is admin-only, feature-disabled by default, rate-limited, audited, readback-verified and cleaned up', async () => {
  const bytes = new TextEncoder().encode('ADA Ops RC19 synthetic Drive probe. No business or personal data.\n')
  const storageState = probeStorage(bytes)
  const dbState = probeClient(true)
  const handler = createOperationalStorageDriveProbeHandler({
    env: { RC19_STORAGE_DRIVE_PROBE_ENABLED: 'true' },
    createClient: () => dbState.client,
    resolveUser: async () => ({ id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }),
    storage: storageState.storage as never,
    verifyPrivateFolderAcl: async folderId => { assert.equal(folderId, '1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P') },
  })
  const response = await handler(new Request('https://example.test/api/internal/storage-drive-probe', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.test' }, body: JSON.stringify({ mode: 'upload_readback' }),
  }))
  assert.equal(response.status, 200)
  const result = await response.json() as Record<string, unknown>
  assert.equal(result.folder_id, '1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P')
  assert.equal(result.provider_parent_id, result.folder_id)
  assert.equal(result.checksum_sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.equal(result.readback_verified, true)
  assert.equal(result.folder_acl_verified, true)
  assert.equal(result.cleanup_status, 'trashed')
  assert.equal(storageState.uploads, 1)
  assert.equal(storageState.reads, 1)
  assert.equal(storageState.deletes, 1)
  assert.equal(dbState.updated[0]?.status, 'passed')
  assert.equal(dbState.updated[0]?.provider_file_id, 'probe-file')

  let calls = 0
  const off = createOperationalStorageDriveProbeHandler({
    env: {}, createClient: () => { throw new Error('not reached') },
    resolveUser: async () => ({ id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }),
    storage: { ...storageState.storage, async getMetadata() { calls += 1; throw new Error('not reached') } } as never,
  })
  assert.equal((await off(new Request('https://example.test/api/internal/storage-drive-probe', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.test' }, body: JSON.stringify({ mode: 'upload_readback' }),
  }))).status, 404)
  const denied = createOperationalStorageDriveProbeHandler({
    env: { RC19_STORAGE_DRIVE_PROBE_ENABLED: 'true' }, createClient: () => { throw new Error('not reached') },
    resolveUser: async () => ({ id: 'leader-auth', systemPermission: 'leader' as const }),
    storage: storageState.storage as never,
    verifyPrivateFolderAcl: async folderId => { assert.equal(folderId, '1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P') },
  })
  assert.equal((await denied(new Request('https://example.test/api/internal/storage-drive-probe', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.test' }, body: JSON.stringify({ mode: 'metadata' }),
  }))).status, 403)
  assert.equal(calls, 0)
})

test('Drive probe cannot return PASS without a matching persisted audit completion receipt', async () => {
  const bytes = new TextEncoder().encode('ADA Ops RC19 synthetic Drive probe. No business or personal data.\n')
  for (const mode of ['metadata', 'upload_readback'] as const) {
    for (const fault of ['missing', 'wrong_id', 'wrong_status', 'wrong_checksum', 'wrong_completed_at', 'error'] as const) {
      const storageState = probeStorage(bytes)
      const dbState = probeClient(true, fault)
      const handler = createOperationalStorageDriveProbeHandler({
        env: { RC19_STORAGE_DRIVE_PROBE_ENABLED: 'true' },
        createClient: () => dbState.client,
        resolveUser: async () => ({ id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }),
        storage: storageState.storage as never,
        verifyPrivateFolderAcl: async () => {},
      })
      const response = await handler(new Request('https://example.test/api/internal/storage-drive-probe', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.test' },
        body: JSON.stringify({ mode }),
      }))
      assert.equal(response.status, 503, mode + ':' + fault)
      assert.deepEqual(await response.json(), { ok: false, error: { code: 'STORAGE_PROBE_AUDIT_WRITE_FAILED' } })
      assert.equal(dbState.updated.length, 1)
      assert.equal(storageState.uploads, mode === 'upload_readback' ? 1 : 0)
      assert.equal(storageState.deletes, mode === 'upload_readback' ? 1 : 0)
    }
  }
})

test('Drive probe fails closed without reading or trashing unverified provider metadata even when bytes match', async () => {
  const bytes = new TextEncoder().encode('ADA Ops RC19 synthetic Drive probe. No business or personal data.\n')
  for (const metadataOverride of [
    { mime_type: 'application/pdf' },
    { mime_type: undefined },
    { size_bytes: bytes.byteLength + 1 },
    { size_bytes: undefined },
    { trashed: undefined },
    { name: 'unrelated.txt' },
    { parent_ids: ['unrelated-parent'] },
    { parent_ids: ['1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P', 'unrelated-parent'] },
  ]) {
    const storageState = probeStorage(bytes, metadataOverride)
    const dbState = probeClient(true)
    const handler = createOperationalStorageDriveProbeHandler({
      env: { RC19_STORAGE_DRIVE_PROBE_ENABLED: 'true' },
      createClient: () => dbState.client,
      resolveUser: async () => ({ id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }),
      storage: storageState.storage as never,
      verifyPrivateFolderAcl: async folderId => { assert.equal(folderId, '1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P') },
    })
    const response = await handler(new Request('https://example.test/api/internal/storage-drive-probe', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.test' }, body: JSON.stringify({ mode: 'upload_readback' }),
    }))
    assert.equal(response.status, 502)
    const result = await response.json()
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'STORAGE_PROBE_READBACK_MISMATCH')
    assert.equal(result.readback_verified, false)
    assert.equal(result.cleanup_status, 'pending_reconciliation')
    assert.equal(storageState.uploads, 1)
    assert.equal(storageState.reads, 0)
    assert.equal(storageState.deletes, 0)
    assert.equal(dbState.updated[0]?.cleanup_status, 'pending_reconciliation')
    assert.equal(dbState.updated[0]?.status, 'failed')
    assert.equal(dbState.updated[0]?.readback_verified, false)
  }
})

test('Drive probe never interprets a foreign provider receipt as a Google Drive cleanup target', async () => {
  const bytes = new TextEncoder().encode('ADA Ops RC19 synthetic Drive probe. No business or personal data.\n')
  const storageState = probeStorage(bytes)
  const dbState = probeClient(true)
  let fileMetadataCalls = 0
  const storage = {
    ...storageState.storage,
    async upload(input: FileUploadInput) {
      const result = await storageState.storage.upload(input)
      return { asset: { ...result.asset, provider: 'one_drive' } }
    },
    async getMetadata(reference: string | { external_file_id: string }) {
      if (typeof reference !== 'string') fileMetadataCalls += 1
      return storageState.storage.getMetadata(reference)
    },
  }
  const handler = createOperationalStorageDriveProbeHandler({
    env: { RC19_STORAGE_DRIVE_PROBE_ENABLED: 'true' },
    createClient: () => dbState.client,
    resolveUser: async () => ({ id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }),
    storage: storage as never,
    verifyPrivateFolderAcl: async folderId => { assert.equal(folderId, '1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P') },
  })
  const response = await handler(new Request('https://example.test/api/internal/storage-drive-probe', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.test' }, body: JSON.stringify({ mode: 'upload_readback' }),
  }))
  assert.equal(response.status, 502)
  const result = await response.json()
  assert.equal(result.error.code, 'STORAGE_PROBE_UPLOAD_PROVIDER_MISMATCH')
  assert.equal(result.provider_file_id, null)
  assert.equal(result.provider_parent_id, null)
  assert.equal(result.readback_verified, false)
  assert.equal(result.cleanup_status, 'pending_reconciliation')
  assert.equal(storageState.uploads, 1)
  assert.equal(fileMetadataCalls, 0)
  assert.equal(storageState.reads, 0)
  assert.equal(storageState.deletes, 0)
  assert.equal(dbState.updated[0]?.status, 'failed')
  assert.equal(dbState.updated[0]?.provider_file_id, null)
  assert.equal(dbState.updated[0]?.provider_parent_id, null)
  assert.equal(dbState.updated[0]?.cleanup_status, 'pending_reconciliation')
})

test('Drive probe rejects an unknown or trashed UAT folder before any upload', async () => {
  const bytes = new TextEncoder().encode('ADA Ops RC19 synthetic Drive probe. No business or personal data.\n')
  for (const trashed of [undefined, true]) {
    const storageState = probeStorage(bytes)
    const dbState = probeClient(true)
    const storage = {
      ...storageState.storage,
      async getMetadata(reference: string | { external_file_id: string }) {
        const metadata = await storageState.storage.getMetadata(reference)
        return typeof reference === 'string' ? { ...metadata, trashed } : metadata
      },
    }
    const handler = createOperationalStorageDriveProbeHandler({
      env: { RC19_STORAGE_DRIVE_PROBE_ENABLED: 'true' },
      createClient: () => dbState.client,
      resolveUser: async () => ({ id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }),
      storage: storage as never,
      verifyPrivateFolderAcl: async folderId => { assert.equal(folderId, '1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P') },
    })
    const response = await handler(new Request('https://example.test/api/internal/storage-drive-probe', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.test' },
      body: JSON.stringify({ mode: 'upload_readback' }),
    }))
    assert.equal(response.status, 502)
    const result = await response.json()
    assert.equal(result.error.code, 'STORAGE_PROBE_FOLDER_VALIDATION_FAILED')
    assert.equal(storageState.uploads, 0)
    assert.equal(storageState.reads, 0)
    assert.equal(storageState.deletes, 0)
    assert.equal(dbState.updated[0]?.status, 'failed')
  }
})

test('Drive probe requires runtime ACL verification for metadata and upload, with no writes on denied or unknown ACL', async () => {
  const bytes = new TextEncoder().encode('ADA Ops RC19 synthetic Drive probe. No business or personal data.\n')
  for (const mode of ['metadata', 'upload_readback'] as const) {
    for (const code of ['ATTENDANCE_DRIVE_PUBLIC_ACCESS_BLOCKED', 'ATTENDANCE_DRIVE_ACL_UNVERIFIED']) {
      const storageState = probeStorage(bytes)
      const dbState = probeClient(true)
      let aclCalls = 0
      const handler = createOperationalStorageDriveProbeHandler({
        env: { RC19_STORAGE_DRIVE_PROBE_ENABLED: 'true' },
        createClient: () => dbState.client,
        resolveUser: async () => ({ id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }),
        storage: storageState.storage as never,
        verifyPrivateFolderAcl: async id => {
          assert.equal(id, '1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P')
          aclCalls++
          throw new Error(code)
        },
      })
      const response = await handler(new Request('https://example.test/api/internal/storage-drive-probe', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.test' },
        body: JSON.stringify({ mode }),
      }))
      assert.equal(response.status, 502)
      const result = await response.json()
      assert.equal(result.error.code, code)
      assert.equal(result.folder_acl_verified, false)
      assert.equal(result.cleanup_status, 'not_applicable')
      assert.equal(aclCalls, 1)
      assert.equal(storageState.uploads, 0)
      assert.equal(storageState.reads, 0)
      assert.equal(storageState.deletes, 0)
      assert.equal(dbState.updated[0]?.status, 'failed')
    }
  }
})

test('Drive probe rejects missing or foreign Origin and invalid JSON shapes before DB/provider work', async () => {
  let resolverCalls = 0
  let dbCalls = 0
  let providerCalls = 0
  const handler = createOperationalStorageDriveProbeHandler({
    env: { RC19_STORAGE_DRIVE_PROBE_ENABLED: 'true' },
    resolveUser: async () => {
      resolverCalls += 1
      return { id: 'admin-auth', systemPermission: 'admin', businessUserId: 'admin' }
    },
    createClient: () => { dbCalls += 1; throw new Error('DB_NOT_EXPECTED') },
    storage: {
      async getMetadata() { providerCalls += 1; throw new Error('PROVIDER_NOT_EXPECTED') },
    } as never,
  })
  for (const origin of [undefined, 'null', 'https://foreign.example', 'https://example.test, https://foreign.example']) {
    const headers = new Headers({ 'Content-Type': 'application/json' })
    if (origin !== undefined) headers.set('Origin', origin)
    const response = await handler(new Request('https://example.test/api/internal/storage-drive-probe', {
      method: 'POST', headers, body: JSON.stringify({ mode: 'upload_readback' }),
    }))
    assert.equal(response.status, 403)
    assert.equal((await response.json()).error.code, 'STORAGE_PROBE_ORIGIN_INVALID')
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
  }
  assert.equal(resolverCalls, 0)
  for (const body of [null, [], {}, 'metadata', { mode: 'other' }]) {
    const response = await handler(new Request('https://example.test/api/internal/storage-drive-probe', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.test' }, body: JSON.stringify(body),
    }))
    assert.equal(response.status, 400)
    assert.equal((await response.json()).error.code, 'STORAGE_PROBE_REQUEST_INVALID')
  }
  assert.equal(resolverCalls, 5)
  assert.equal(dbCalls, 0)
  assert.equal(providerCalls, 0)
})

function operationalClient() {
  const rows: Array<Record<string, unknown>> = []
  const db = {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = []
      let payload: Record<string, unknown> = {}
      let operation = 'select'
      let inserted: Record<string, unknown> | null = null
      const query = {
        select() { return query },
        eq(key: string, value: unknown) { filters.push(row => row[key] === value); return query },
        is(key: string, value: unknown) { filters.push(row => (row[key] ?? null) === value); return query },
        insert(value: Record<string, unknown>) { operation = 'insert'; payload = value; return query },
        async maybeSingle() {
          if (table === 'brands') return { data: { id: 'brand-1', name: 'Brand' }, error: null }
          if (table === 'platforms') return { data: { id: 'platform-1', name: 'Platform' }, error: null }
          return { data: null, error: null }
        },
        async single() {
          if (operation !== 'insert') return { data: null, error: null }
          inserted = { id: 'file-row', created_at: new Date().toISOString(), ...payload }
          rows.push(inserted)
          return { data: inserted, error: null }
        },
        then(resolve: (value: unknown) => void) { return Promise.resolve({ data: [], error: null }).then(resolve) },
      }
      return query
    },
  }
  return { db: db as unknown as SupabaseClient, rows }
}

function scheduleClient() {
  const rows: Array<Record<string, unknown>> = []
  const batches: Array<Record<string, unknown>> = [
    { id: 'batch-1', source: 'excel', status: 'previewed', created_by: 'admin', deleted_at: null },
  ]
  const db = {
    from(table: string) {
      const tableRows = table === 'schedule_import_batches' ? batches : rows
      let payload: Record<string, unknown> = {}
      let operation = 'select'
      const filters: Array<(row: Record<string, unknown>) => boolean> = []
      const query = {
        select() { return query },
        eq(key: string, value: unknown) { filters.push(row => row[key] === value); return query },
        is(key: string, value: unknown) { filters.push(row => (row[key] ?? null) === value); return query },
        insert(value: Record<string, unknown>) { operation = 'insert'; payload = value; return query },
        update(value: Record<string, unknown>) { operation = 'update'; payload = value; return query },
        async maybeSingle() {
          const row = tableRows.find(item => filters.every(filter => filter(item)))
          return { data: row ?? null, error: null }
        },
        async single() {
          const row = operation === 'insert'
          ? { id: '11111111-1111-4111-8111-111111111111', ...payload }
            : tableRows.find(item => filters.every(filter => filter(item)))
          if (row && operation === 'update') Object.assign(row, payload)
          else if (row) tableRows.push(row)
          return { data: row, error: null }
        },
        then(resolve: (value: unknown) => void) {
          if (operation === 'update') {
            const row = tableRows.find(item => filters.every(filter => filter(item)))
            if (row) Object.assign(row, payload)
          }
          return Promise.resolve({ data: null, error: null }).then(resolve)
        },
      }
      assert.ok(['operational_schedule_source_files', 'schedule_import_batches'].includes(table))
      return query
    },
  }
  return { db: db as unknown as SupabaseClient, rows }
}

function probeClient(allowed: boolean, receiptFault?: 'missing' | 'wrong_id' | 'wrong_status' | 'wrong_checksum' | 'wrong_completed_at' | 'error') {
  const updated: Array<Record<string, unknown>> = []
  const client = {
    async rpc(name: string) { assert.equal(name, 'claim_operational_storage_drive_probe_rate_limit'); return { data: allowed, error: null } },
    from(table: string) {
      assert.equal(table, 'operational_storage_drive_probe_runs')
      let payload: Record<string, unknown> = {}
      let updating = false
      const filters: Array<[string, unknown]> = []
      const query = {
        insert(value: Record<string, unknown>) { payload = value; return query },
        update(value: Record<string, unknown>) { updating = true; updated.push(value); payload = value; return query },
        select() { return query },
        eq(column: string, value: unknown) { filters.push([column, value]); return query },
        async single() {
          if (updating) {
            assert.deepEqual(filters, [['id', 'run-1'], ['status', 'started']])
            if (receiptFault === 'missing') return { data: null, error: null }
            if (receiptFault === 'error') return { data: null, error: { code: 'PGRST116' } }
            const override = receiptFault === 'wrong_id' ? { id: 'foreign-run' }
              : receiptFault === 'wrong_status' ? { status: 'started' }
                : receiptFault === 'wrong_checksum' ? { checksum_sha256: 'bad' }
                  : receiptFault === 'wrong_completed_at' ? { completed_at: null } : {}
            return { data: { id: 'run-1', ...payload, ...override }, error: null }
          }
          return { data: { id: 'run-1', ...payload }, error: null }
        },
      }
      return query
    },
  }
  return { client: client as unknown as SupabaseClient, updated }
}

function probeStorage(bytes: Uint8Array, metadataOverride: {
  mime_type?: string; size_bytes?: number; name?: string; parent_ids?: string[]; trashed?: boolean
} = {}) {
  let trashed = false
  let uploads = 0
  let reads = 0
  let deletes = 0
  let uploadedName = ''
  const storage = {
    async getMetadata(reference: string | { external_file_id: string }) {
      if (typeof reference === 'string') return {
        id: reference, kind: 'folder' as const, parent_ids: ['177g-GBHRY06rHx9ID8rpQOqR-uve9-kj'],
        capabilities: { canAddChildren: true }, trashed: false,
      }
      return { id: reference.external_file_id, kind: 'file' as const, name: uploadedName,
        parent_ids: ['1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P'], trashed,
        mime_type: 'text/plain', size_bytes: bytes.byteLength, ...metadataOverride }
    },
    async upload(input: FileUploadInput) {
      uploads += 1
      uploadedName = input.name
      assert.equal(uploadedName, 'rc19-synthetic-probe-run-1.txt')
      assert.equal(input.external_parent_id, '1ucgT3BkHtKOqDqkKY5i7Gd5s6akTPH1P')
      return { asset: { id: 'probe-file', provider: 'google_drive', external_file_id: 'probe-file',
        external_parent_id: input.external_parent_id, name: input.name, mime_type: 'text/plain', size_bytes: input.size_bytes,
        entity_type: 'attachment', entity_id: 'run-1', status: 'active', created_by: input.created_by,
        created_at: new Date().toISOString() } }
    },
    async read() { reads += 1; return bytes },
    async delete() { deletes += 1; trashed = true },
  }
  return { storage, get uploads() { return uploads }, get reads() { return reads }, get deletes() { return deletes } }
}
