import { hasExactOrigin, readJsonBody, RequestBodyError } from '@/lib/server/apiSecurity'
import { authorizationErrorResponse, isAuthorizationError, requireUser, type AuthenticatedServerUser } from '@/lib/server/authGuards'
import { assertMaintenanceWrite, MaintenanceApiError, maintenanceErrorResponse } from '@/lib/server/opsMaintenance'
import { resolveEffectivePermission } from '@/lib/rbac/effectivePermission'
import { studioCommandSchema, type StudioCommand } from '@/lib/studio/v40StudioSchemas'
import { createClient } from '@/lib/supabase/server'

const HEADERS = { 'Cache-Control': 'private, no-store' }

export class StudioApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly details?: string,
  ) {
    super(code)
  }
}

export function studioErrorResponse(error: StudioApiError) {
  return Response.json(
    { ok: false, error: { code: error.code, details: error.details } },
    { status: error.status, headers: HEADERS },
  )
}

export function mapStudioRpcError(error: { code?: string; message?: string; details?: string } | null) {
  if (!error) return
  if (error.code === 'PT423' || error.message?.includes('MAINTENANCE_WRITE_BLOCKED')) {
    throw new StudioApiError(423, 'MAINTENANCE_WRITE_BLOCKED', error.details || error.message)
  }
  if (error.code === '42501') throw new StudioApiError(403, error.message || 'STUDIO_PERMISSION_DENIED')
  if (error.code === 'P0002') throw new StudioApiError(404, error.message || 'STUDIO_RESOURCE_NOT_FOUND')
  if (error.code === '40001') throw new StudioApiError(409, error.message || 'STUDIO_STALE_VERSION')
  if (error.code === '23P01' || error.code === '23505') {
    throw new StudioApiError(409, error.message || 'STUDIO_SCHEDULE_CONFLICT')
  }
  if (error.code?.startsWith('22') || error.code?.startsWith('23')) {
    throw new StudioApiError(400, error.message || 'STUDIO_REQUEST_INVALID')
  }
  throw new StudioApiError(503, 'STUDIO_SERVICE_UNAVAILABLE')
}

export interface StudioHandlerDeps {
  createDb?: typeof createClient
  requireActor?: typeof requireUser
  checkMaintenance?: typeof assertMaintenanceWrite
  checkEffectivePermission?: (
    actor: AuthenticatedServerUser,
    permission: 'shifts.assign_staff',
    db: Awaited<ReturnType<typeof createClient>>,
  ) => Promise<boolean>
}

function clampPageLimit(raw: string | null, fallback: number, max: number): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(max, Math.trunc(n))
}

function clampPageOffset(raw: string | null): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.trunc(n)
}

async function resolveStudioAccess(
  actor: AuthenticatedServerUser,
  getDb: () => Promise<Awaited<ReturnType<typeof createClient>>>,
  checker?: StudioHandlerDeps['checkEffectivePermission'],
): Promise<boolean> {
  if (!checker && !resolveEffectivePermission({ role: actor.systemPermission, permission: 'shifts.assign_staff' }).allowed) {
    return false
  }
  if (checker) {
    const db = await getDb()
    return checker(actor, 'shifts.assign_staff', db)
  }
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const db = await getDb()
    if (typeof (db as { rpc?: unknown }).rpc === 'function') {
      const { data, error } = await db.rpc('rbac01_effective_permission', { p_permission: 'shifts.assign_staff' })
      return !error && data === true
    }
  }
  return actor.systemPermission === 'admin' || actor.systemPermission === 'leader'
}

export async function handleStudioGet(request: Request, deps: StudioHandlerDeps = {}) {
  const requireActor = deps.requireActor ?? requireUser
  const createDb = deps.createDb ?? createClient
  try {
    const actor = await requireActor(request)
    let cachedDb: Awaited<ReturnType<typeof createClient>> | null = null
    const getDb = async () => {
      if (!cachedDb) cachedDb = await createDb()
      return cachedDb
    }
    const canManage = await resolveStudioAccess(actor, getDb, deps.checkEffectivePermission)
    if (!canManage) {
      throw new StudioApiError(403, 'STUDIO_PERMISSION_DENIED')
    }
    const db = await getDb()
    const url = new URL(request.url)
    const fromDate = url.searchParams.get('from')?.trim()
    const toDate = url.searchParams.get('to')?.trim()
    const bookingFrom = url.searchParams.get('bookingFrom')
    const bookingUntil = url.searchParams.get('bookingUntil')
    const shiftsLimit = clampPageLimit(url.searchParams.get('shiftsLimit'), 500, 1000)
    const shiftsOffset = clampPageOffset(url.searchParams.get('shiftsOffset'))
    const bookingsLimit = clampPageLimit(url.searchParams.get('bookingsLimit'), 500, 1000)
    const bookingsOffset = clampPageOffset(url.searchParams.get('bookingsOffset'))
    const plansLimit = clampPageLimit(url.searchParams.get('plansLimit'), 50, 200)
    const plansOffset = clampPageOffset(url.searchParams.get('plansOffset'))
    const eventsLimit = clampPageLimit(url.searchParams.get('eventsLimit'), 50, 200)
    const eventsOffset = clampPageOffset(url.searchParams.get('eventsOffset'))

    let shiftsQuery = db
      .from('shifts')
      .select(
        'id, date, start_time, end_time, start_at, end_at, brand_id, platform_id, campaign_id, title, studio, status, registration_locked, version, archived_at, deleted_at',
        { count: 'exact' },
      )
      .is('deleted_at', null)
      .is('archived_at', null)
      .order('start_at', { ascending: true }).order('id')
      .range(shiftsOffset, shiftsOffset + shiftsLimit - 1)

    if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
      shiftsQuery = shiftsQuery.gte('date', fromDate)
    }
    if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      shiftsQuery = shiftsQuery.lte('date', toDate)
    }

    let bookingsQuery = db.from('studio_bookings').select('*', { count: 'exact' })
    if (url.searchParams.get('includeCancelled') !== 'true') bookingsQuery = bookingsQuery.eq('status', 'active')
    if (bookingFrom && Number.isFinite(Date.parse(bookingFrom))) bookingsQuery = bookingsQuery.gt('end_at', bookingFrom)
    if (bookingUntil && Number.isFinite(Date.parse(bookingUntil))) bookingsQuery = bookingsQuery.lt('start_at', bookingUntil)

    const [roomsRes, bookingsRes, plansRes, eventsRes, shiftsRes, brandsRes, platformsRes, exportRes] = await Promise.all([
      db.from('studio_rooms').select('*').is('deleted_at', null).is('archived_at', null).order('name', { ascending: true }),
      bookingsQuery.order('start_at', { ascending: true }).order('id').range(bookingsOffset, bookingsOffset + bookingsLimit - 1),
      db
        .from('studio_allocation_plans')
        .select('*', { count: 'exact' })
        .is('archived_at', null)
        .order('updated_at', { ascending: false }).order('id')
        .range(plansOffset, plansOffset + plansLimit - 1),
      db
        .from('studio_allocation_events')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false }).order('id')
        .range(eventsOffset, eventsOffset + eventsLimit - 1),
      shiftsQuery,
      db.from('brands').select('id, name, status').is('deleted_at', null).is('archived_at', null).order('name', { ascending: true }),
      db.from('platforms').select('id, name, status').is('deleted_at', null).is('archived_at', null).order('name', { ascending: true }),
      process.env.NEXT_PUBLIC_SUPABASE_URL
        ? db.rpc('rbac01_effective_permission', { p_permission: 'shifts.export' })
        : Promise.resolve({ data: resolveEffectivePermission({ role: actor.systemPermission, permission: 'shifts.export' }).allowed, error: null }),
    ])

    for (const r of [roomsRes, bookingsRes, plansRes, eventsRes, shiftsRes, brandsRes, platformsRes]) {
      if (r.error) mapStudioRpcError(r.error)
    }

    const confirmedGmvByShift = new Map<string, number>()
    const shiftIds = (shiftsRes.data ?? []).map((shift) => shift.id)
    const reportPages = await Promise.all(Array.from({ length: Math.ceil(shiftIds.length / 30) }, (_, i) =>
      db.from('reports').select('shift_id, metric_values').in('shift_id', shiftIds.slice(i * 30, (i + 1) * 30))
        .eq('metrics_confirmed', true).is('deleted_at', null).is('archived_at', null).limit(1000),
    ))
    for (const page of reportPages) {
      for (const rep of page.data ?? []) {
        const raw = (rep.metric_values as Record<string, unknown> | null)?.gmv
        const gmv = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Number(raw) : NaN
        if (rep.shift_id && Number.isFinite(gmv)) {
          confirmedGmvByShift.set(rep.shift_id, (confirmedGmvByShift.get(rep.shift_id) ?? 0) + gmv)
        }
      }
    }

    const shifts = (shiftsRes.data ?? []).map((s) => ({
      ...s,
      confirmed_gmv_vnd: confirmedGmvByShift.get(s.id) ?? null,
    }))

    const buildPage = (limit: number, offset: number, count: number | null | undefined, returned: number) => {
      const total = typeof count === 'number' ? count : offset + returned
      return { limit, offset, total, hasMore: offset + returned < total }
    }

    return Response.json(
      {
        ok: true,
        data: {
          rooms: roomsRes.data ?? [],
          bookings: bookingsRes.data ?? [],
          plans: plansRes.data ?? [],
          events: eventsRes.data ?? [],
          shifts,
          brands: brandsRes.data ?? [],
          platforms: platformsRes.data ?? [],
          canManage,
          canExport: !exportRes.error && exportRes.data === true,
          pagination: {
            shifts: buildPage(shiftsLimit, shiftsOffset, shiftsRes.count, shifts.length),
            bookings: buildPage(bookingsLimit, bookingsOffset, bookingsRes.count, (bookingsRes.data ?? []).length),
            plans: buildPage(plansLimit, plansOffset, plansRes.count, (plansRes.data ?? []).length),
            events: buildPage(eventsLimit, eventsOffset, eventsRes.count, (eventsRes.data ?? []).length),
          },
        },
      },
      { headers: HEADERS },
    )
  } catch (error) {
    if (isAuthorizationError(error)) return authorizationErrorResponse(error)
    if (error instanceof StudioApiError) return studioErrorResponse(error)
    return studioErrorResponse(new StudioApiError(503, 'STUDIO_SERVICE_UNAVAILABLE'))
  }
}

export async function handleStudioPost(request: Request, deps: StudioHandlerDeps = {}) {
  const requireActor = deps.requireActor ?? requireUser
  const createDb = deps.createDb ?? createClient
  const checkMaintenance = deps.checkMaintenance ?? assertMaintenanceWrite
  try {
    const actor = await requireActor(request)
    if (!hasExactOrigin(request)) throw new StudioApiError(403, 'STUDIO_ORIGIN_INVALID')
    let cachedDb: Awaited<ReturnType<typeof createClient>> | null = null
    const getDb = async () => {
      if (!cachedDb) cachedDb = await createDb()
      return cachedDb
    }
    const canManage = await resolveStudioAccess(actor, getDb, deps.checkEffectivePermission)
    if (!canManage) {
      throw new StudioApiError(403, 'STUDIO_PERMISSION_DENIED')
    }

    const parsed = studioCommandSchema.safeParse(await readJsonBody(request, 512 * 1024))
    if (!parsed.success) throw new StudioApiError(400, 'STUDIO_REQUEST_INVALID')
    const cmd: StudioCommand = parsed.data

    const brandScope =
      cmd.operation === 'upsert_room' || cmd.operation === 'upsert_booking'
        ? (cmd.payload.brand_id ?? null)
        : null

    await checkMaintenance('schedule', brandScope)
    const db = await getDb()

    let res: { data: unknown; error: { code?: string; message?: string; details?: string } | null }
    switch (cmd.operation) {
      case 'upsert_room':
        res = await db.rpc('studio_upsert_room', { p_command: cmd.payload })
        break
      case 'upsert_booking':
        res = await db.rpc('studio_upsert_booking', { p_command: cmd.payload })
        break
      case 'cancel_booking':
        res = await db.rpc('studio_cancel_booking', {
          p_booking_id: cmd.payload.id,
          p_expected_version: cmd.payload.expected_version,
          p_reason: cmd.payload.reason,
          p_idempotency_key: cmd.payload.idempotency_key ?? null,
        })
        break
      case 'batch_assign':
        res = await db.rpc('studio_batch_assign_rooms', {
          p_assignments: cmd.payload.assignments,
          p_expected_versions: cmd.payload.expected_versions,
          p_reason: cmd.payload.reason,
          p_is_undo: false,
          p_idempotency_key: cmd.payload.idempotency_key ?? null,
        })
        break
      case 'undo_batch':
        res = await db.rpc('studio_undo_allocation_batch', {
          p_event_id: cmd.payload.event_id,
          p_reason: cmd.payload.reason,
          p_idempotency_key: cmd.payload.idempotency_key ?? null,
        })
        break
      case 'save_plan':
        res = await db.rpc('studio_save_allocation_plan', {
          p_name: cmd.payload.name,
          p_assignments: cmd.payload.assignments,
          p_notes: cmd.payload.notes ?? null,
          p_idempotency_key: cmd.payload.idempotency_key ?? null,
        })
        break
      case 'archive_plan':
        res = await db.rpc('studio_archive_allocation_plan', {
          p_plan_id: cmd.payload.plan_id,
        })
        break
    }

    mapStudioRpcError(res.error)
    return Response.json({ ok: true, data: res.data }, { headers: HEADERS })
  } catch (error) {
    if (isAuthorizationError(error)) return authorizationErrorResponse(error)
    if (error instanceof RequestBodyError) return studioErrorResponse(new StudioApiError(error.status, error.code))
    if (error instanceof MaintenanceApiError) return maintenanceErrorResponse(error)
    if (error instanceof StudioApiError) return studioErrorResponse(error)
    return studioErrorResponse(new StudioApiError(503, 'STUDIO_SERVICE_UNAVAILABLE'))
  }
}
