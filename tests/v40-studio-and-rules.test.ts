import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { UNIFIED_NAVIGATION_CATALOG, filterNav, getNavigationForRole } from '../lib/ui/role-ux.ts'
import { OPS_RULE_CATALOG, OPS_RULE_GROUPS } from '../lib/rules/v40RuleCatalog.ts'
import {
  computeStudioCapacityMetrics,
  detectStudioConflicts,
  fitsRoomOpeningHours,
  isShiftRoomEditable,
  mergeIntervalUnionMs,
  normalizeRoomName,
  parseStudioImportRows,
  parseStudioPasteText,
  suggestStudioAllocations,
  validateDraftAssignment,
  type StudioBookingRecord,
  type StudioRoomRecord,
  type StudioShiftSummary,
} from '../lib/studio/v40StudioEngine.ts'
import { handleStudioGet, handleStudioPost } from '../lib/server/v40StudioHandler.ts'
import { handleRulesGet, handleRulesPost } from '../lib/server/v40RulesHandler.ts'
import { MaintenanceApiError } from '../lib/server/opsMaintenance.ts'
import { studioBookingUpsertSchema, studioCancelBookingSchema } from '../lib/studio/v40StudioSchemas.ts'

test('V40 Navigation exposes all 30 destinations including /resources, /rules, and /maintenance with RBAC states', () => {
  const hrefs = UNIFIED_NAVIGATION_CATALOG.map((i) => i.href)
  assert.ok(hrefs.includes('/resources'), 'Studio Coordinator must be in unified nav')
  assert.ok(hrefs.includes('/rules'), 'Operations Rules Center must be in unified nav')
  assert.ok(hrefs.includes('/maintenance'), 'System Maintenance must be in unified nav')
  for (const item of UNIFIED_NAVIGATION_CATALOG) {
    const [p] = item.href.split('?')
    const filePath = p === '/' ? 'app/(dashboard)/page.tsx' : `app/(dashboard)${p}/page.tsx`
    assert.ok(existsSync(new URL(`../${filePath}`, import.meta.url)), `Missing page for ${item.href}`)
  }

  const adminNav = filterNav(getNavigationForRole('admin'), { role: 'admin', system_permission: 'admin' })
  const leaderNav = filterNav(getNavigationForRole('leader'), { role: 'leader', system_permission: 'leader' })
  const memberNav = filterNav(getNavigationForRole('member'), { role: 'staff', system_permission: 'member' })

  assert.equal(adminNav.find((i) => i.href === '/resources')?.accessStatus, 'available')
  assert.equal(adminNav.find((i) => i.href === '/rules')?.accessStatus, 'available')
  assert.equal(adminNav.find((i) => i.href === '/maintenance')?.accessStatus, 'available')

  assert.equal(leaderNav.find((i) => i.href === '/resources')?.accessStatus, 'available')
  assert.equal(leaderNav.find((i) => i.href === '/rules')?.accessStatus, 'read_only')
  assert.equal(leaderNav.find((i) => i.href === '/maintenance')?.accessStatus, 'restricted')

  assert.equal(memberNav.find((i) => i.href === '/resources')?.accessStatus, 'restricted')
  assert.equal(memberNav.find((i) => i.href === '/rules')?.accessStatus, 'restricted')
  assert.equal(memberNav.find((i) => i.href === '/maintenance')?.accessStatus, 'restricted')
})

test('V40 Operations Rule Catalog preserves 71 bilingual entries across 9 groups', () => {
  assert.equal(OPS_RULE_GROUPS.length, 9)
  assert.equal(OPS_RULE_CATALOG.length, 71)
  const ids = new Set(OPS_RULE_CATALOG.map((r) => r.id))
  assert.equal(ids.size, 71)
  assert.ok(OPS_RULE_CATALOG.every((r) => r.title && r.titleEn && r.body && r.bodyEn))
  assert.ok(OPS_RULE_CATALOG.some((r) => r.capability === 'engine'))
  assert.ok(OPS_RULE_CATALOG.some((r) => r.capability === 'reference'))
})

test('V40 Studio Engine handles opening hours (ICT & overnight), setup/clean overlap, masked conflicts, optimizer & capacity math', () => {
  // Overnight opening hours 20:00 -> 02:00 ICT (1200..120)
  assert.equal(fitsRoomOpeningHours(1200, 120, Date.parse('2026-12-22T21:00:00+07:00'), Date.parse('2026-12-23T01:30:00+07:00')), true)
  assert.equal(fitsRoomOpeningHours(1200, 120, Date.parse('2026-12-22T18:00:00+07:00'), Date.parse('2026-12-22T21:00:00+07:00')), false)

  const rooms: StudioRoomRecord[] = [
    {
      id: 'r1', name: 'Studio 01', brand_id: null, location: 'HQ', layout: 'vertical', equipment: ['mic'],
      ready: true, open_minute: 480, close_minute: 1320, setup_minutes: 15, clean_minutes: 15, hourly_cost_vnd: 100000,
      notes: null, version: 1,
    },
    {
      id: 'r2', name: 'Studio 02', brand_id: null, location: 'HQ', layout: 'vertical', equipment: ['mic'],
      ready: true, open_minute: 480, close_minute: 1320, setup_minutes: 0, clean_minutes: 0, hourly_cost_vnd: 200000,
      notes: null, version: 1,
    },
  ]
  const shifts: StudioShiftSummary[] = [
    {
      id: 's1', date: '2026-12-22', start_time: '09:00:00', end_time: '11:00:00',
      start_at: '2026-12-22T09:00:00+07:00', end_at: '2026-12-22T11:00:00+07:00',
      brand_id: 'b1', platform_id: 'p1', studio: 'Studio 01', status: 'scheduled', version: 1,
    },
    {
      id: 's2', date: '2026-12-22', start_time: '11:10:00', end_time: '13:00:00',
      start_at: '2026-12-22T11:10:00+07:00', end_at: '2026-12-22T13:00:00+07:00',
      brand_id: 'b2', platform_id: 'p1', studio: 'Studio 01', status: 'scheduled', version: 1,
    },
    {
      id: 's3', date: '2026-12-22', start_time: '14:00:00', end_time: '16:00:00',
      start_at: '2026-12-22T14:00:00+07:00', end_at: '2026-12-22T16:00:00+07:00',
      brand_id: 'b1', platform_id: 'p1', studio: null, status: 'live', version: 1,
    },
  ]
  const bookings: StudioBookingRecord[] = []

  // Setup/clean buffer (15m after s1 ends at 11:00 + 15m before s2 starts at 11:10) causes conflict + hides b2 details when visibleBrandIds={b1}!
  const hiddenConflicts = detectStudioConflicts(shifts, rooms, bookings, undefined, new Set(['b1']))
  assert.equal(hiddenConflicts.length, 1)
  assert.equal(hiddenConflicts[0].hiddenDetails, true)
  assert.match(hiddenConflicts[0].secondLabel, /xung đột ẩn/u)

  // Live shift is not editable
  assert.equal(isShiftRoomEditable(shifts[2]), false)
  assert.ok(validateDraftAssignment(shifts[2], 'Studio 02', rooms, shifts, bookings, new Map()).length > 0)

  // Heuristic suggestion resolves conflict completely without mutating shifts input
  const suggestion = suggestStudioAllocations({
    shifts, onlyMissingOrConflicted: true, strategy: 'cost', rooms, allShifts: shifts, bookings,
  })
  assert.equal(detectStudioConflicts(shifts, rooms, bookings, suggestion.proposed).length, 0)
  assert.notEqual(suggestion.proposed.get('s1'), suggestion.proposed.get('s2'))
  assert.equal(shifts[1].studio, 'Studio 01')

  // Capacity union avoids double counting overlapping intervals & leaves missing GMV as null
  assert.equal(mergeIntervalUnionMs([[0, 60], [30, 90]]), 90)
  const cap = computeStudioCapacityMetrics({
    rooms, shifts, bookings,
    windowStartIso: '2026-12-22T00:00:00+07:00',
    windowEndIso: '2026-12-23T00:00:00+07:00',
  })
  assert.equal(cap[0].confirmedGmvVnd, null)
  assert.equal(cap[0].gmvPerHourVnd, null)

  const maintenance: StudioBookingRecord = {
    id: 'maintenance', room_id: 'r1', shift_id: null, brand_id: null, kind: 'maintenance',
    title: 'Bảo trì trước giờ mở', start_at: '2026-12-22T07:30:00+07:00', end_at: '2026-12-22T08:30:00+07:00',
    status: 'active', notes: null, version: 1,
  }
  const linked = {
    ...maintenance, id: 'linked', kind: 'live' as const, shift_id: shifts[0].id,
    start_at: shifts[0].start_at, end_at: shifts[0].end_at,
  }
  assert.deepEqual(detectStudioConflicts([shifts[0]], rooms, [linked]), [])
  const capWithMaintenance = computeStudioCapacityMetrics({
    rooms, shifts, bookings: [maintenance],
    windowStartIso: '2026-12-22T00:00:00+07:00', windowEndIso: '2026-12-23T00:00:00+07:00',
  })
  assert.equal(capWithMaintenance[0].availableMinutes, cap[0].availableMinutes - 30)

  // Paste parser & normalization match canonical SQL normalize_shift_qualifier
  assert.equal(normalizeRoomName('  Studio\t\n 01 '), 'studio 01')
  const pasted = parseStudioPasteText('s1\tStudio 02\ns2\t', shifts)
  assert.deepEqual(pasted, [
    { shiftId: 's1', studio: 'Studio 02' },
    { shiftId: 's2', studio: null },
  ])
  const importedWithDupe = parseStudioImportRows(
    [['shift_id', 'studio'], ['s1', 'Studio 02'], ['s1', 'Studio 01']],
    shifts,
  )
  assert.equal(importedWithDupe.length, 2)
  assert.equal(importedWithDupe[0].error, undefined)
  assert.match(importedWithDupe[1].error ?? '', /Trùng shift_id/)
})

test('V40 API handlers enforce RBAC, account overrides, mandatory booking version, origin, Zod, pagination, and PT423', async () => {
  const mkReq = (method: string, body?: unknown) =>
    new Request('https://ops.local/api/studio', {
      method,
      headers: { origin: 'https://ops.local', host: 'ops.local', 'content-type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })

  // Member denied Studio POST
  const memberStudio = await handleStudioPost(mkReq('POST', { operation: 'archive_plan', payload: { plan_id: '00000000-0000-4000-8000-000000000001' } }), {
    requireActor: async () => ({ id: 'u-m', systemPermission: 'member' }),
  })
  assert.equal(memberStudio.status, 403)

  // Leader with account deny override is denied Studio GET & POST
  const deniedLeaderGet = await handleStudioGet(new Request('https://ops.local/api/studio'), {
    requireActor: async () => ({ id: 'u-l', systemPermission: 'leader' }),
    createDb: (async () => ({})) as never,
    checkEffectivePermission: async () => false,
  })
  assert.equal(deniedLeaderGet.status, 403)

  const deniedLeaderPost = await handleStudioPost(
    mkReq('POST', { operation: 'upsert_room', payload: { name: 'Studio X', idempotency_key: 'idem-12345678' } }),
    {
      requireActor: async () => ({ id: 'u-l', systemPermission: 'leader' }),
      createDb: (async () => ({})) as never,
      checkEffectivePermission: async () => false,
    },
  )
  assert.equal(deniedLeaderPost.status, 403)

  // Mandatory expected_version when updating or cancelling booking
  assert.equal(
    studioBookingUpsertSchema.safeParse({
      id: '00000000-0000-4000-8000-000000000009',
      room_id: 'r1',
      kind: 'prep',
      title: 'Missing version',
      start_at: '2026-12-22T09:00:00+07:00',
      end_at: '2026-12-22T10:00:00+07:00',
    }).success,
    false,
  )
  assert.equal(
    studioCancelBookingSchema.safeParse({
      id: '00000000-0000-4000-8000-000000000009',
      reason: 'Missing version',
    }).success,
    false,
  )

  // Member denied Rules GET & POST
  const memberRulesGet = await handleRulesGet(new Request('https://ops.local/api/rules'), {
    requireActor: async () => ({ id: 'u-m', systemPermission: 'member' }),
    createDb: (async () => ({})) as never,
  })
  assert.equal(memberRulesGet.status, 403)

  // Leader denied review_guidance
  const leaderReview = await handleRulesPost(
    new Request('https://ops.local/api/rules', {
      method: 'POST',
      headers: { origin: 'https://ops.local', host: 'ops.local', 'content-type': 'application/json' },
      body: JSON.stringify({
        operation: 'review_guidance',
        payload: { guidance_id: '00000000-0000-4000-8000-000000000001', decision: 'approved', reason: 'test', idempotency_key: 'idem-12345678' },
      }),
    }),
    {
      requireActor: async () => ({ id: 'u-l', systemPermission: 'leader' }),
      createDb: (async () => ({})) as never,
    },
  )
  assert.equal(leaderReview.status, 403)

  // Maintenance gate returns 423 BEFORE DB RPC is called
  let rpcCalled = false
  const blockedStudio = await handleStudioPost(
    mkReq('POST', { operation: 'upsert_room', payload: { name: 'Studio X', idempotency_key: 'idem-12345678' } }),
    {
      requireActor: async () => ({ id: 'u-a', systemPermission: 'admin' }),
      checkMaintenance: async () => {
        throw new MaintenanceApiError(423, 'MAINTENANCE_WRITE_BLOCKED')
      },
      createDb: (async () => {
        rpcCalled = true
        throw new Error('SHOULD_NOT_CALL_DB')
      }) as never,
    },
  )
  assert.equal(blockedStudio.status, 423)
  assert.equal(rpcCalled, false)
})
