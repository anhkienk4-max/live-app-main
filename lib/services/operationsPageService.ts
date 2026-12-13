import type { Shift, ShiftRegistration } from '@/lib/types/database.types'
import { pageRange, type PageSize } from '@/lib/utils/pagination'
import { getAuthMode } from '@/lib/auth/authMode'
import { createBoundedReadQueue, ReadDeadlineError, withReadDeadline } from './boundedReadQueue'

export type OperationsList = 'shifts' | 'open_shifts' | 'my_shifts' | 'brands' | 'platforms' | 'campaigns' | 'staff' | 'notifications' | 'reports' | 'report_queue' | 'registration_reviews' | 'import_batches' | 'schedule_changes' | 'swaps' | 'quality' | 'live_shifts' | 'analytics_reports' | 'live_updates' | 'archives' | 'account_requests'
export interface ListFilters {
  search?: string
  from?: string
  to?: string
  brandIds?: string[]
  platformIds?: string[]
  campaignIds?: string[]
  studios?: string[]
  roles?: string[]
  registrationStatuses?: string[]
  statuses?: string[]
  archived?: boolean
  systemPermissions?: string[]
  assignedUserIds?: string[]
  hostIds?: string[]
  supportIds?: string[]
  technicalIds?: string[]
  operationalRoles?: string[]
  staffingStates?: string[]
  registrationStates?: string[]
  hasImportedStaffing?: boolean
  reportStatuses?: string[]
  metricsStatuses?: string[]
  actorIds?: string[]
  actionIds?: string[]
  shiftIds?: string[]
  sources?: string[]
  severity?: string[]
  qualitySources?: string[]
  requesterIds?: string[]
  scope?: 'all' | 'mine' | 'forMe'
  types?: string[]
  descending?: boolean
}
export interface ListQuery { page: number; pageSize: PageSize; filters?: ListFilters; pendingPage?: number }
export interface HistoricalReportShiftContext {
  date: string
  start_time: string
  end_time: string
  brand_id: string
  platform_id: string
  campaign_id: string | null
}
export interface ListPage<T> {
  items: T[]
  total: number
  page: number
  pageSize: PageSize
  ownerKey?: string
  /** Only populated for Reports, and only for individually authorized reports. */
  historicalShiftContexts?: Record<string, HistoricalReportShiftContext>
}
export interface ShiftListPage extends ListPage<Shift> {
  registrations: ShiftRegistration[]
  pendingTotal: number
  pendingPage: number
  pendingIds: string[]
  studios: string[]
}
export class OperationsListError extends Error {
  constructor(public readonly code: string, public readonly status: number) { super(code) }
}
async function browserOwner():Promise<string|undefined> {
  if(typeof window==='undefined')return undefined
  const {currentUserService}=await import('@/lib/services/dataService')
  const user=await currentUserService.getCurrent()
  if(!user)throw new OperationsListError('AUTHENTICATION_REQUIRED',401)
  return user.id+':'+(user.system_permission??user.role)
}
// Deadline includes queue wait, fetch and response body consumption.
const runBrowserRead = createBoundedReadQueue(2, 30_000)

export async function getCollectionPage<T>(entity: OperationsList, query: ListQuery, signal?: AbortSignal): Promise<ListPage<T>> {
  if (typeof window !== 'undefined' && getAuthMode() === 'supabase') {
    try {
      return await withReadDeadline(requestSignal => readCollectionPage<T>(entity, query, requestSignal), 30_000, signal)
    } catch (error) {
      if (error instanceof ReadDeadlineError) throw new OperationsListError('LIST_READ_TIMEOUT', 504)
      throw error
    }
  }
  return readCollectionPage<T>(entity, query, signal)
}

async function readCollectionPage<T>(entity: OperationsList, query: ListQuery, signal?: AbortSignal): Promise<ListPage<T>> {
  const params = new URLSearchParams({ entity, page: String(query.page), pageSize: String(query.pageSize), filters: JSON.stringify(query.filters ?? {}), pendingPage: String(query.pendingPage ?? 1) })
  const owner=await browserOwner()
  signal?.throwIfAborted()
  const read = async (requestSignal?: AbortSignal) => {
    const response = await fetch('/api/operations/collection?' + params, {
      credentials: 'same-origin', cache: 'no-store', signal: requestSignal,
    })
    const body = await response.json()
    return { response, body }
  }
  const { response, body } = await (
    typeof window !== 'undefined' && getAuthMode() === 'supabase'
      ? runBrowserRead(read, signal)
      : read(signal)
  ).catch((error: unknown) => {
    if (error instanceof ReadDeadlineError) throw new OperationsListError('LIST_READ_TIMEOUT', 504)
    throw error
  })
  signal?.throwIfAborted()
  const ownerAfterResponse = await browserOwner()
  signal?.throwIfAborted()
  if (owner !== ownerAfterResponse) {
    // Diagnostics intentionally exclude actor IDs, ownerKeys, tokens, response
    // payloads and query parameters. Never weaken the fail-closed boundary.
    console.warn('OPS_LIST_IDENTITY_DIAGNOSTIC', {
      entity, stage: 'actor_changed_during_request', httpStatus: response.status,
    })
    throw new OperationsListError('LIST_IDENTITY_CHANGED', 409)
  }
  if (!response.ok) throw new OperationsListError(body?.error?.code ?? 'LIST_READ_FAILED', response.status)
  const isEnforced = getAuthMode() === 'supabase' || body?.ownerKey !== undefined
  if (typeof window !== 'undefined' && isEnforced && body?.ownerKey !== owner) {
    console.warn('OPS_LIST_IDENTITY_DIAGNOSTIC', {
      entity, stage: body?.ownerKey === undefined ? 'server_owner_missing' : 'server_owner_mismatch',
      httpStatus: response.status,
    })
    throw new OperationsListError('LIST_IDENTITY_CHANGED', 409)
  }
  if ((body.ownerKey !== undefined && typeof body.ownerKey !== 'string') || !Array.isArray(body.items) || body.items.length > query.pageSize || !Number.isSafeInteger(body.total) || body.total < body.items.length || body.pageSize !== query.pageSize || !Number.isSafeInteger(body.page) || body.page < 1) {
    throw new OperationsListError('LIST_RESPONSE_INVALID', 502)
  }
  if (entity === 'reports') {
    const contexts = body.historicalShiftContexts ?? (getAuthMode() === 'mock' ? {} : undefined)
    if (!contexts || typeof contexts !== 'object' || Array.isArray(contexts)) {
      throw new OperationsListError('REPORT_HISTORY_RESPONSE_INVALID', 502)
    }
    const reportIds = new Set(body.items.map((item:{id:string}) => item.id))
    for (const [reportId, context] of Object.entries(contexts)) {
      const ctx = context as Record<string, unknown> | null
      if (!reportIds.has(reportId) || !ctx || Array.isArray(ctx) ||
        Object.keys(ctx).sort().join(',') !== 'brand_id,campaign_id,date,end_time,platform_id,start_time' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(String(ctx.date)) ||
        !/^\d{2}:\d{2}/.test(String(ctx.start_time)) ||
        !/^\d{2}:\d{2}/.test(String(ctx.end_time)) ||
        typeof ctx.brand_id !== 'string' || typeof ctx.platform_id !== 'string' ||
        (ctx.campaign_id !== null && typeof ctx.campaign_id !== 'string')) {
        throw new OperationsListError('REPORT_HISTORY_RESPONSE_INVALID', 502)
      }
    }
  }
  return body
}
export async function getCompleteCollection<T extends { id: string }>(entity: OperationsList, filters: ListFilters = {}, signal?: AbortSignal): Promise<T[]> {
  const rows = new Map<string, T>()
  let total: number | undefined
  let ownerKey: string | undefined
  for (let page = 1; ; page++) {
    const result = await getCollectionPage<T>(entity, { page, pageSize: 50, filters }, signal)
    if (page === 1) ownerKey = result.ownerKey
    else if (result.ownerKey !== ownerKey) throw new OperationsListError('EXPORT_IDENTITY_CHANGED', 409)
    total ??= result.total
    if (result.total !== total || result.page !== page || result.items.some(item => rows.has(item.id))) throw new OperationsListError('EXPORT_COLLECTION_CHANGED', 409)
    for (const item of result.items) rows.set(item.id, item)
    if (page * 50 >= total) break; const totalPages = Math.ceil(total / 50); for (let s = 2; s <= totalPages; s += 2) { const batch = Array.from({ length: Math.min(2, totalPages - s + 1) }, (_, i) => s + i); const batchRes = await Promise.all(batch.map(p => getCollectionPage<T>(entity, { page: p, pageSize: 50, filters }, signal))); for (let i = 0; i < batchRes.length; i++) { const r = batchRes[i], p = batch[i]; if (r.ownerKey !== ownerKey) throw new OperationsListError('EXPORT_IDENTITY_CHANGED', 409); if (r.total !== total || r.page !== p || r.items.some(item => rows.has(item.id))) throw new OperationsListError('EXPORT_COLLECTION_CHANGED', 409); for (const item of r.items) rows.set(item.id, item); } } break
  }
  if (rows.size !== total) throw new OperationsListError('EXPORT_COLLECTION_CHANGED', 409)
  return [...rows.values()]
}
export function localListPage<T>(items: T[], query: ListQuery): ListPage<T> {
  const range = pageRange(items.length, query.page, query.pageSize)
  return { items: items.slice((range.page - 1) * query.pageSize, range.page * query.pageSize), total: items.length, page: range.page, pageSize: query.pageSize }
}
