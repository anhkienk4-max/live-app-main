import { notificationEvents } from '@/lib/services/notificationEventAdapter'
import {
  shiftRegistrationService,
  swapRequestService,
  brandService,
  campaignService,
  currentUserService,
  platformService,
  reportService,
  shiftService,
  userService,
} from '@/lib/services/dataService'
import { notificationService } from '@/lib/services/notificationService'
import { getAuthMode } from '@/lib/auth/authMode'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { studioCommandSchema } from '@/lib/studio/v40StudioSchemas'
import {
  detectStudioConflicts,
  validateDraftAssignment,
  type StudioShiftSummary,
} from '@/lib/studio/v40StudioEngine'
import type { StudioData, Assignment } from '@/components/features/studio/useStudio'
import { localListPage } from '@/lib/services/operationsPageService'
import { mockUsers } from '@/lib/services/mockData'
import type { Shift } from '@/lib/types/database.types'

const state: Pick<StudioData, 'rooms' | 'bookings' | 'events' | 'plans'> = {
  rooms: ['A', 'B', 'C'].map((id) => ({
    id,
    name: 'Studio ' + id,
    ready: true,
    version: 1,
    open_minute: 0,
    close_minute: 1440,
    setup_minutes: 0,
    clean_minutes: 0,
    equipment: [],
    location: null,
    layout: null,
    hourly_cost_vnd: null,
    brand_id: null,
    notes: null,
  })),
  bookings: [],
  events: [],
  plans: [],
}
const json = Response.json.bind(Response)
function fail(code: string, status = 409) {
  return json({ ok: false, error: { code } }, { status })
}
function summarized(items: Shift[]) {
  return items.filter((s): s is Shift & StudioShiftSummary =>
    Boolean(s.start_at && s.end_at && !s.archived_at && !s.deleted_at),
  )
}
async function studio(url: URL, opts: RequestInit, actor: string, admin: boolean) {
  const shifts = summarized((await shiftService.getCalendarPage({ page: 1, pageSize: 50 })).items)
  const query = url.searchParams
  if (opts.method !== 'POST') {
    const [brands, platforms] = await Promise.all([brandService.getAll(), platformService.getAll()])
    const from = query.get('from') || '',
      to = query.get('to') || '9999'
    const bookings = state.bookings.filter(
      (b) =>
        Date.parse(b.end_at) > Date.parse(query.get('bookingFrom') || '2000-01-01') &&
        Date.parse(b.start_at) < Date.parse(query.get('bookingUntil') || '2100-01-01'),
    )
    return json({
      ok: true,
      data: {
        ...state,
        bookings,
        shifts: shifts.filter((s) => s.date >= from && s.date <= to),
        brands,
        platforms,
        canManage: true,
        canExport: true,
      },
    })
  }
  const command = studioCommandSchema.safeParse(JSON.parse(String(opts.body)))
  if (!command.success) return fail('STUDIO_INVALID_COMMAND', 400)
  const { operation, payload } = command.data
  const now = new Date().toISOString()
  const id = crypto.randomUUID()
  const before: Assignment[] = []
  let after: Assignment[] = []
  if (operation === 'upsert_room') {
    if (!admin) return fail('STUDIO_PERMISSION_DENIED', 403)
    const old = state.rooms.find((r) => r.id === payload.id)
    if (payload.id && old?.version !== payload.expected_version) return fail('STALE_ROOM')
    if (state.rooms.some((r) => r.id !== payload.id && r.name.toLowerCase() === payload.name.toLowerCase()))
      return fail('STUDIO_DUPLICATE_ROOM')
    if (old && old.name !== payload.name && shifts.some((s) => s.studio === old.name))
      return fail('STUDIO_ROOM_IN_USE')
    state.rooms = [
      {
        ...payload,
        id: old?.id ?? id,
        version: (old?.version ?? 0) + 1,
        layout: payload.layout ?? null,
        brand_id: payload.brand_id ?? null,
        location: payload.location ?? null,
        hourly_cost_vnd: payload.hourly_cost_vnd ?? null,
        notes: payload.notes ?? null,
      },
      ...state.rooms.filter((r) => r.id !== payload.id),
    ]
  } else if (operation === 'upsert_booking') {
    const prev = state.bookings.find((b) => b.id === payload.id)
    if (payload.id && prev?.version !== payload.expected_version) return fail('STALE_BOOKING')
    if (!state.rooms.find((r) => r.id === payload.room_id)?.ready) return fail('STUDIO_ROOM_NOT_READY')
    if (Date.parse(payload.end_at) <= Date.parse(payload.start_at)) return fail('STUDIO_TIME')
    const updated = {
      ...payload,
      id: prev?.id ?? id,
      version: (prev?.version ?? 0) + 1,
      shift_id: payload.shift_id ?? null,
      brand_id: payload.brand_id ?? null,
      notes: payload.notes ?? null,
      status: 'active' as const,
    }
    const bookings = [updated, ...state.bookings.filter((b) => b.id !== payload.id)]
    if (
      detectStudioConflicts(shifts, state.rooms, bookings).some((c) =>
        [c.firstKey, c.secondKey].includes('booking:' + updated.id),
      )
    )
      return fail('STUDIO_BOOKING_OVERLAP')
    state.bookings = bookings
  } else if (operation === 'cancel_booking') {
    const b = state.bookings.find((b) => b.id === payload.id)
    if (!b || b.version !== payload.expected_version) return fail('STALE_BOOKING')
    b.status = 'cancelled'
    b.version++
  } else if (operation === 'save_plan') {
    state.plans.unshift({ ...payload, id, created_at: now, created_by: actor, notes: payload.notes ?? null })
  } else if (operation === 'archive_plan') {
    state.plans = state.plans.filter((p) => p.id !== payload.plan_id)
  } else {
    const previous =
      operation === 'undo_batch'
        ? state.events.find((e) => e.id === payload.event_id && e.action === 'batch_assign' && !e.undone_at)
        : undefined
    if (operation === 'undo_batch' && !previous) return fail('STALE_BATCH')
    after = operation === 'batch_assign' ? payload.assignments : (previous!.before_state as Assignment[])
    const draft = new Map(after.map((a) => [a.shift_id, a.studio]))
    for (const a of after) {
      const s = shifts.find((s) => s.id === a.shift_id)
      if (!s || (operation === 'batch_assign' && payload.expected_versions[a.shift_id] !== s.version))
        return fail('STALE_SHIFT')
      if (
        previous &&
        !(previous.after_state as Assignment[]).some(
          (p) => p.shift_id === s.id && p.studio === (s.studio ?? null),
        )
      )
        return fail('STALE_SHIFT')
      if (validateDraftAssignment(s, a.studio, state.rooms, shifts, state.bookings, draft).length)
        return fail('STUDIO_ROOM_SHIFT_OVERLAP')
      before.push({ shift_id: s.id, studio: s.studio ?? null })
    }
    for (const a of after)
      await shiftService.update(
        a.shift_id,
        { studio: a.studio ?? undefined, version: shifts.find((s) => s.id === a.shift_id)?.version },
        actor,
      )
    if (previous) previous.undone_at = now
  }
  state.events.unshift({
    id,
    action: operation,
    actor_id: actor,
    created_at: now,
    reason: 'reason' in payload ? (payload.reason ?? null) : null,
    before_state: before,
    after_state: after,
    undone_at: null,
  })
  return json({ ok: true, data: { id } })
}

export function setupDemo() {
  if (getAuthMode() !== 'mock') throw Error('Requires isolated demo fixtures')
  // The connected app gets these events from the database. Publish only after a successful fixture mutation.
  const reviewers = mockUsers.filter((u) => hasPermission(u, 'shifts.approve_registration'))
  const register = shiftRegistrationService.register.bind(shiftRegistrationService)
  shiftRegistrationService.register = async (...args) => {
    const saved = await register(...args)
    if (saved.status === 'pending')
      for (const u of reviewers) notificationEvents.registrationSubmitted(u.id, saved.id, saved.shift_id)
    return saved
  }
  for (const action of ['approve', 'reject'] as const) {
    const submit = shiftRegistrationService[action].bind(shiftRegistrationService)
    shiftRegistrationService[action] = async (
      id: string,
      reviewer: string,
      notes?: string,
      version?: number,
    ) => {
      const saved = await submit(id, reviewer, notes, version)
      if (action === 'approve') notificationEvents.staffingApproved(saved.user_id, saved.id, saved.shift_id)
      else notificationEvents.staffingRejected(saved.user_id, saved.id, saved.shift_id, notes)
      return saved
    }
  }
  const create = swapRequestService.create.bind(swapRequestService)
  swapRequestService.create = async (...args) => {
    const saved = await create(...args)
    const recipient = saved.counterpart_id || saved.replacement_staff_id
    if (recipient) notificationEvents.swapRequested(recipient, saved.id)
    return saved
  }
  const respond = swapRequestService.respond.bind(swapRequestService)
  swapRequestService.respond = async (...args) => {
    const saved = await respond(...args)
    if (saved?.status === 'accepted') {
      notificationEvents.swapAccepted(saved.requester_id, saved.id)
      for (const u of reviewers) notificationEvents.swapAccepted(u.id, saved.id)
    } else if (saved?.status === 'rejected') notificationEvents.swapRejected(saved.requester_id, saved.id)
    return saved
  }
  const approve = swapRequestService.approve.bind(swapRequestService)
  swapRequestService.approve = async (...args) => {
    const saved = await approve(...args)
    if (saved) notificationEvents.swapApproved(saved.requester_id, saved.id)
    return saved
  }
  for (const user of mockUsers) {
    const user_id = user.id
    const shiftId = user_id === '4' ? 's4' : 's3'
    notificationService._create({
      type: 'system',
      user_id,
      title: 'ADA OPS · V40',
      message: 'Dữ liệu demo chỉ dùng trong phiên này.',
      severity: 'info',
    })
    if (['1', '2', '3', '4'].includes(user_id))
      notificationService._create({
        type: 'swap_request',
        user_id,
        title: 'PASS · Beauty flash sale',
        message: 'Yêu cầu đã được người gửi hủy. Xem lịch sử đổi ca.',
        severity: 'info',
        related_entity_type: 'swap',
        related_entity_id: 'sw1',
        action_url: '/swaps',
      })
    notificationService._create({
      type: 'shift_assigned',
      user_id,
      title: user_id === '4' ? 'Home décor showcase' : 'Beauty flash sale',
      message: 'Mở thông tin ca và danh sách phân công.',
      severity: 'info',
      related_entity_type: 'shift',
      related_entity_id: shiftId,
      action_url: '/calendar',
    })
  }
  // No network or server writes. Keep session state shared with the actual client repositories.
  window.fetch = async (input, opts = {}) => {
    const url = new URL(input instanceof Request ? input.url : input.toString(), location.origin)
    if (url.origin !== location.origin) return fail('DEMO_EXTERNAL', 403)
    opts.signal?.throwIfAborted()
    const actor = await currentUserService.getCurrent()
    if (!actor) return fail('NO_ACTOR', 403)
    const admin = resolveSystemPermission(actor) === 'admin'
    const q = url.searchParams
    if (url.pathname === '/api/studio')
      return hasPermission(actor, 'shifts.assign_staff')
        ? studio(url, opts, actor.id, admin)
        : fail('STUDIO_PERMISSION_DENIED', 403)
    if (url.pathname === '/api/operations/collection') {
      const filters = JSON.parse(q.get('filters') || '{}')
      const query = { page: 1, pageSize: 10 as const, filters }
      switch (q.get('entity')) {
        case 'shifts':
          return json(await shiftService.getCalendarPage(query))
        case 'brands':
          return json(await brandService.getPage(query))
        case 'campaigns':
          return json(await campaignService.getPage(query))
        case 'staff':
          return admin ? json(await userService.getPage(query)) : fail('RESTRICTED', 403)
        case 'reports':
          return json(
            localListPage(
              resolveSystemPermission(actor) === 'member' ? [] : await reportService.getAllFiltered(filters),
              query,
            ),
          )
      }
    }
    if (url.pathname === '/api/workforce/performance' && q.get('staff_id') === actor.id) {
      const assigned = (
        await shiftService.getRegistrationPage('mine', { page: 1, pageSize: 50 })
      ).items.filter(
        (s) =>
          s.date.startsWith(q.get('period') || '') && s[(q.get('role') + '_id') as 'host_id'] === actor.id,
      )
      return json({
        ok: true,
        performance: {
          staffId: actor.id,
          role: q.get('role'),
          assignedShifts: assigned.length,
          unknownAttendanceShifts: assigned.length,
          verifiedShifts: 0,
          approvedActualMinutes: 0,
          approvedNoShows: 0,
          approvedWorkedShifts: 0,
          lateShifts: 0,
          onTimeShifts: 0,
          attendanceCoveragePct: null,
          punctualityPct: null,
          knownReliabilityPct: null,
          isComplete: false,
          warning: 'INCOMPLETE_ATTENDANCE_EVIDENCE',
        },
      })
    }
    return fail('DEMO_OFFLINE', 404)
  }
}
