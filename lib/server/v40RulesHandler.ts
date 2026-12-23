import { hasExactOrigin, readJsonBody, RequestBodyError } from '@/lib/server/apiSecurity'
import { authorizationErrorResponse, isAuthorizationError, requireUser, type AuthenticatedServerUser } from '@/lib/server/authGuards'
import { assertMaintenanceWrite, MaintenanceApiError, maintenanceErrorResponse } from '@/lib/server/opsMaintenance'
import { resolveEffectivePermission } from '@/lib/rbac/effectivePermission'
import { opsRuleCommandSchema } from '@/lib/rules/v40RuleSchemas'
import { createClient } from '@/lib/supabase/server'

const HEADERS = { 'Cache-Control': 'private, no-store' }

export class RulesApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly details?: string,
  ) {
    super(code)
  }
}

export function rulesErrorResponse(error: RulesApiError) {
  return Response.json(
    { ok: false, error: { code: error.code, details: error.details } },
    { status: error.status, headers: HEADERS },
  )
}

export function mapRulesRpcError(error: { code?: string; message?: string; details?: string } | null) {
  if (!error) return
  if (error.code === 'PT423' || error.message?.includes('MAINTENANCE_WRITE_BLOCKED')) {
    throw new RulesApiError(423, 'MAINTENANCE_WRITE_BLOCKED', error.details || error.message)
  }
  if (error.code === '42501') throw new RulesApiError(403, error.message || 'RULE_PERMISSION_DENIED')
  if (error.code === 'P0002') throw new RulesApiError(404, error.message || 'RULE_RESOURCE_NOT_FOUND')
  if (error.code === '40001') throw new RulesApiError(409, error.message || 'RULE_STALE_VERSION')
  if (error.code?.startsWith('22') || error.code?.startsWith('23')) {
    throw new RulesApiError(400, error.message || 'RULE_REQUEST_INVALID')
  }
  throw new RulesApiError(503, 'RULE_SERVICE_UNAVAILABLE')
}

export interface RulesHandlerDeps {
  createDb?: typeof createClient
  requireActor?: typeof requireUser
  checkMaintenance?: typeof assertMaintenanceWrite
  checkEffectivePermission?: (
    actor: AuthenticatedServerUser,
    permission: 'settings.leader' | 'settings.admin',
    db: Awaited<ReturnType<typeof createClient>>,
  ) => Promise<boolean>
}

function clampRulesLimit(raw: string | null, fallback: number, max: number): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(max, Math.trunc(n))
}

function clampRulesOffset(raw: string | null): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.trunc(n)
}

async function hasRulesPermission(
  actor: AuthenticatedServerUser,
  getDb: () => Promise<Awaited<ReturnType<typeof createClient>>>,
  permission: 'settings.leader' | 'settings.admin',
  checker?: RulesHandlerDeps['checkEffectivePermission'],
): Promise<boolean> {
  if (!checker && !resolveEffectivePermission({ role: actor.systemPermission, permission }).allowed) return false
  if (checker) {
    const db = await getDb()
    return checker(actor, permission, db)
  }
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const db = await getDb()
    if (typeof (db as { rpc?: unknown }).rpc === 'function') {
      const { data, error } = await db.rpc('rbac01_effective_permission', { p_permission: permission })
      return !error && data === true
    }
  }
  return permission === 'settings.admin' ? actor.systemPermission === 'admin' : actor.systemPermission === 'admin' || actor.systemPermission === 'leader'
}

export async function handleRulesGet(request: Request, deps: RulesHandlerDeps = {}) {
  const requireActor = deps.requireActor ?? requireUser
  const createDb = deps.createDb ?? createClient
  try {
    const actor = await requireActor(request)
    let cachedDb: Awaited<ReturnType<typeof createClient>> | null = null
    const getDb = async () => {
      if (!cachedDb) cachedDb = await createDb()
      return cachedDb
    }
    const canEditReviews = await hasRulesPermission(actor, getDb, 'settings.leader', deps.checkEffectivePermission)
    if (!canEditReviews) {
      throw new RulesApiError(403, 'RULE_MANAGER_REQUIRED')
    }
    const canApproveGuidance = await hasRulesPermission(actor, getDb, 'settings.admin', deps.checkEffectivePermission)
    const db = await getDb()
    const url = new URL(request.url)
    const guidanceLimit = clampRulesLimit(url.searchParams.get('guidanceLimit'), 50, 200)
    const guidanceOffset = clampRulesOffset(url.searchParams.get('guidanceOffset'))
    const eventsLimit = clampRulesLimit(url.searchParams.get('eventsLimit'), 50, 200)
    const eventsOffset = clampRulesOffset(url.searchParams.get('eventsOffset'))

    const [reviewsRes, guidanceRes, eventsRes, settingsRes, brandsRes, platformsRes, campaignsRes] = await Promise.all([
      db.from('ops_rule_reviews').select('*').order('rule_id', { ascending: true }),
      db
        .from('ops_rule_guidance')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(guidanceOffset, guidanceOffset + guidanceLimit - 1),
      db
        .from('ops_rule_events')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(eventsOffset, eventsOffset + eventsLimit - 1),
      db.from('system_settings').select('*').limit(1).maybeSingle(),
      db.from('brands').select('id, name, status').is('deleted_at', null).is('archived_at', null).order('name', { ascending: true }),
      db.from('platforms').select('id, name, status').is('deleted_at', null).is('archived_at', null).order('name', { ascending: true }),
      db.from('campaigns').select('id, name, brand_id, platform_ids').is('deleted_at', null).is('archived_at', null).order('name', { ascending: true }),
    ])

    for (const r of [reviewsRes, guidanceRes, eventsRes, settingsRes, brandsRes, platformsRes, campaignsRes]) {
      if (r.error) mapRulesRpcError(r.error)
    }

    const buildPage = (limit: number, offset: number, count: number | null | undefined, returned: number) => {
      const total = typeof count === 'number' ? count : offset + returned
      return { limit, offset, total, hasMore: offset + returned < total }
    }

    return Response.json(
      {
        ok: true,
        data: {
          reviews: reviewsRes.data ?? [],
          guidance: guidanceRes.data ?? [],
          events: eventsRes.data ?? [],
          operationalSettings: settingsRes.data ?? null,
          brands: brandsRes.data ?? [],
          platforms: platformsRes.data ?? [],
          campaigns: campaignsRes.data ?? [],
          canEditReviews,
          canApproveGuidance,
          pagination: {
            guidance: buildPage(guidanceLimit, guidanceOffset, guidanceRes.count, (guidanceRes.data ?? []).length),
            events: buildPage(eventsLimit, eventsOffset, eventsRes.count, (eventsRes.data ?? []).length),
          },
        },
      },
      { headers: HEADERS },
    )
  } catch (error) {
    if (isAuthorizationError(error)) return authorizationErrorResponse(error)
    if (error instanceof RulesApiError) return rulesErrorResponse(error)
    return rulesErrorResponse(new RulesApiError(503, 'RULE_SERVICE_UNAVAILABLE'))
  }
}

export async function handleRulesPost(request: Request, deps: RulesHandlerDeps = {}) {
  const requireActor = deps.requireActor ?? requireUser
  const createDb = deps.createDb ?? createClient
  const checkMaintenance = deps.checkMaintenance ?? assertMaintenanceWrite
  try {
    const actor = await requireActor(request)
    if (!hasExactOrigin(request)) throw new RulesApiError(403, 'RULE_ORIGIN_INVALID')
    let cachedDb: Awaited<ReturnType<typeof createClient>> | null = null
    const getDb = async () => {
      if (!cachedDb) cachedDb = await createDb()
      return cachedDb
    }
    const canEditReviews = await hasRulesPermission(actor, getDb, 'settings.leader', deps.checkEffectivePermission)
    if (!canEditReviews) {
      throw new RulesApiError(403, 'RULE_PERMISSION_DENIED')
    }

    const parsed = opsRuleCommandSchema.safeParse(await readJsonBody(request, 256 * 1024))
    if (!parsed.success) throw new RulesApiError(400, 'RULE_REQUEST_INVALID')
    const cmd = parsed.data

    if (cmd.operation === 'review_guidance') {
      const canApprove = await hasRulesPermission(actor, getDb, 'settings.admin', deps.checkEffectivePermission)
      if (!canApprove) throw new RulesApiError(403, 'RULE_ADMIN_REQUIRED')
    }

    const brandId = cmd.operation === 'submit_guidance' ? (cmd.payload.brand_id ?? null) : null
    await checkMaintenance('schedule', brandId)
    const db = await getDb()

    let res: { data: unknown; error: { code?: string; message?: string; details?: string } | null }
    switch (cmd.operation) {
      case 'upsert_review':
        res = await db.rpc('ops_rule_upsert_review', {
          p_rule_id: cmd.payload.rule_id,
          p_review_state: cmd.payload.review_state,
          p_note: cmd.payload.note ?? null,
          p_expected_version: cmd.payload.expected_version ?? null,
          p_idempotency_key: cmd.payload.idempotency_key ?? null,
        })
        break
      case 'submit_guidance':
        res = await db.rpc('ops_rule_submit_guidance', { p_command: cmd.payload })
        break
      case 'review_guidance':
        res = await db.rpc('ops_rule_review_guidance', {
          p_guidance_id: cmd.payload.guidance_id,
          p_decision: cmd.payload.decision,
          p_reason: cmd.payload.reason,
          p_idempotency_key: cmd.payload.idempotency_key ?? null,
        })
        break
    }

    mapRulesRpcError(res.error)
    return Response.json({ ok: true, data: res.data }, { headers: HEADERS })
  } catch (error) {
    if (isAuthorizationError(error)) return authorizationErrorResponse(error)
    if (error instanceof RequestBodyError) return rulesErrorResponse(new RulesApiError(error.status, error.code))
    if (error instanceof MaintenanceApiError) return maintenanceErrorResponse(error)
    if (error instanceof RulesApiError) return rulesErrorResponse(error)
    return rulesErrorResponse(new RulesApiError(503, 'RULE_SERVICE_UNAVAILABLE'))
  }
}
