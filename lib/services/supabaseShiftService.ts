import type { SupabaseClient } from '@supabase/supabase-js'
import { requestAttendanceFolderMaterialization } from '@/lib/services/attendanceFolderMaterializationClient'
import {
  readShiftStaffingSegments,
  readShiftStaffingSummary,
  withShiftStaffingSummary,
  withShiftStaffingSummaryAndSegments,
} from '@/lib/services/supabaseStaffingReadService'

import { createClient } from '@/lib/supabase/client'
import type {
  AgencyCode,
  DeletionImpact,
  LifecycleMetadata,
  PersistedStaffingSegment,
  Shift,
  ShiftStatus,
  ShiftStatusMode,
} from '@/lib/types/database.types'
import { businessLocalDate, DEFAULT_BUSINESS_TIMEZONE } from '@/lib/utils/shiftUtils'
import { classifyLiveStreamLink } from '@/lib/utils/liveStreamLink'
import { executionSourceForAgency, resolveExecutionSource } from '@/lib/utils/executionSource'
import type { PersistedScheduleImportResult } from '@/lib/utils/scheduleImportRecovery'
import { verifyImportedShiftReadback } from '@/lib/utils/scheduleImportReadback'
import { persistedSegmentToDraft, type StaffingRegistrationLike } from '@/lib/utils/staffingSemantics'

const shiftColumns = [
  'id',
  'date',
  'start_time',
  'end_time',
  'timezone',
  'start_at',
  'end_at',
  'end_date',
  'crosses_midnight',
  'duration_minutes',
  'brand_id',
  'execution_source',
  'agency_code',
  'authoritative_agency_id',
  'platform_id',
  'campaign_id',
  'title',
  'studio',
  'host_id',
  'support_id',
  'technical_id',
  'host_names',
  'assistant_names',
  'technical_names',
  'required_host_count',
  'required_support_count',
  'required_technical_count',
  'registration_locked',
  'registration_cutoff_at',
  'allow_multi_role',
  'import_batch_id',
  'status',
  'status_mode',
  'live_link',
  'product_notes',
  'supplemental_fields',
  'updated_by',
  'created_at',
  'updated_at',
  'version',
  'deleted_at',
  'deleted_by',
  'archived_at',
  'archived_by',
  'deletion_reason',
]

type ShiftSchemaMode = 'database' | 'compat'

function selectedShiftColumns(mode: ShiftSchemaMode): string {
  return shiftColumns.filter(column => mode === 'database' || !['execution_source', 'agency_code', 'authoritative_agency_id', 'supplemental_fields'].includes(column)).join(',')
}

const SUPABASE_PAGE_SIZE = 1000

type Nullable<T> = { [Key in keyof T]: T[Key] | null }
type Row = Record<string, unknown>
type ShiftRow = Nullable<Shift> &
  Pick<
    Shift,
    | 'id'
    | 'date'
    | 'start_time'
    | 'end_time'
    | 'brand_id'
    | 'platform_id'
    | 'status'
    | 'created_at'
    | 'updated_at'
    | 'version'
  > & {
    timezone: string
    crosses_midnight: boolean
    duration_minutes: number
    end_date: string
    required_host_count: number
    required_support_count: number
    required_technical_count: number
    registration_locked: boolean
    allow_multi_role: boolean
    host_names: string[]
    assistant_names: string[]
    technical_names: string[]
  }

interface SupabaseErrorShape {
  code?: string
  message?: string
  details?: string
  hint?: string
}

export class ShiftRequestError extends Error {
  constructor(
    message: string,
    public readonly code = 'SHIFT_REQUEST_FAILED',
  ) {
    super(message)
    this.name = 'ShiftRequestError'
  }
}

export type ShiftStaffingLabels = Required<Pick<
  Shift,
  'host_names' | 'assistant_names' | 'technical_names'
>>

function requestError(operation: string, error: SupabaseErrorShape): ShiftRequestError {
  const message = error.message?.trim() || `Supabase ${operation} failed.`
  const code = message.includes('STALE_WRITE')
    ? 'STALE_WRITE'
    : message.includes('EXPECTED_VERSION_REQUIRED')
      ? 'EXPECTED_VERSION_REQUIRED'
      : message.includes('STUDIO_ROOM_SHIFT_OVERLAP')
        ? 'STUDIO_ROOM_SHIFT_OVERLAP'
        : message.includes('STUDIO_BOOKING_OVERLAP')
          ? 'STUDIO_BOOKING_OVERLAP'
          : message.includes('STUDIO_ROOM_NOT_READY')
            ? 'STUDIO_ROOM_NOT_READY'
            : message.includes('STUDIO_ROOM_BRAND_MISMATCH')
              ? 'STUDIO_ROOM_BRAND_MISMATCH'
              : error.code || 'SHIFT_REQUEST_FAILED'
  return new ShiftRequestError(message, code)
}

function requiredRow<T>(
  operation: string,
  result: { data: T | null; error: SupabaseErrorShape | null },
): T {
  if (result.error) throw requestError(operation, result.error)
  if (result.data === null) {
    throw new ShiftRequestError(
      `Supabase ${operation} returned no persisted row.`,
      'SHIFT_WRITE_NOT_APPLIED',
    )
  }
  return result.data
}

function optionalRows<T>(
  operation: string,
  result: { data: T[] | null; error: SupabaseErrorShape | null },
): T[] {
  if (result.error) throw requestError(operation, result.error)
  return result.data ?? []
}

function lifecycle(row: {
  deleted_at?: string | null
  deleted_by?: string | null
  archived_at?: string | null
  archived_by?: string | null
  deletion_reason?: string | null
}): LifecycleMetadata {
  return {
    deleted_at: row.deleted_at ?? undefined,
    deleted_by: row.deleted_by ?? undefined,
    archived_at: row.archived_at ?? undefined,
    archived_by: row.archived_by ?? undefined,
    deletion_reason: row.deletion_reason ?? undefined,
  }
}

/** Postgres `time` columns return `HH:MM:SS`; the app contract is `HH:MM`. */
function normalizeTime(value: string | null | undefined): string {
  if (!value) return ''
  return value.length > 5 ? value.slice(0, 5) : value
}

export function shiftFromRow(row: ShiftRow, mode: ShiftSchemaMode, explicitExecutionSource?: unknown): Shift {
  return {
    id: row.id,
    authoritative_agency_id: mode === 'database' ? row.authoritative_agency_id ?? null : null,
    date: row.date,
    start_time: normalizeTime(row.start_time),
    end_time: normalizeTime(row.end_time),
    timezone: row.timezone || DEFAULT_BUSINESS_TIMEZONE,
    start_at: row.start_at ?? undefined,
    end_at: row.end_at ?? undefined,
    end_date: row.end_date ?? undefined,
    crosses_midnight: row.crosses_midnight,
    duration_minutes: row.duration_minutes,
    brand_id: row.brand_id,
    execution_source: mode === 'compat'
      ? resolveExecutionSource({ explicit: explicitExecutionSource, studio: row.studio })
      : row.execution_source ?? null,
    agency_code: mode === 'compat' ? null : ((row.agency_code as AgencyCode | null) ?? null),
    platform_id: row.platform_id,
    campaign_id: row.campaign_id ?? undefined,
    title: row.title ?? undefined,
    studio: row.studio ?? undefined,
    host_id: row.host_id ?? undefined,
    support_id: row.support_id ?? undefined,
    technical_id: row.technical_id ?? undefined,
    host_names: row.host_names ?? [],
    assistant_names: row.assistant_names ?? [],
    technical_names: row.technical_names ?? [],
    required_host_count: row.required_host_count,
    required_support_count: row.required_support_count,
    required_technical_count: row.required_technical_count,
    registration_locked: row.registration_locked,
    registration_cutoff_at: row.registration_cutoff_at ?? undefined,
    allow_multi_role: row.allow_multi_role,
    import_batch_id: row.import_batch_id ?? undefined,
    status: row.status as ShiftStatus,
    status_mode: (row.status_mode as ShiftStatusMode | null) ?? 'auto',
    live_link: row.live_link ?? undefined,
    product_notes: row.product_notes ?? undefined,
    supplemental_fields: row.supplemental_fields ?? {},
    updated_by: row.updated_by ?? undefined,
    created_at: row.created_at,
    updated_at: row.updated_at,
    version: row.version ?? undefined,
    ...lifecycle(row),
  }
}

/** RPC payload for create_shift. Only fields the RPC accepts. */
function createPayload(data: Omit<Shift, 'id' | 'created_at' | 'updated_at'>, mode: ShiftSchemaMode): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    date: data.date,
    start_time: data.start_time,
    end_time: data.end_time,
    timezone: data.timezone || DEFAULT_BUSINESS_TIMEZONE,
    brand_id: data.brand_id,
    ...(mode === 'database' ? {
      execution_source: data.execution_source,
      agency_code: data.agency_code ?? null,
    } : {}),
    platform_id: data.platform_id,
    campaign_id: data.campaign_id,
    title: data.title,
    studio: data.studio,
    host_id: data.host_id,
    support_id: data.support_id,
    technical_id: data.technical_id,
    host_names: data.host_names ?? [],
    assistant_names: data.assistant_names ?? [],
    technical_names: data.technical_names ?? [],
    ...(data.staffing_segments?.length ? { staffing_segments: data.staffing_segments } : {}),
    required_host_count: data.required_host_count,
    required_support_count: data.required_support_count,
    required_technical_count: data.required_technical_count,
    registration_cutoff_at: data.registration_cutoff_at,
    allow_multi_role: data.allow_multi_role,
    import_batch_id: data.import_batch_id,
    status: data.status,
    live_link: data.live_link,
    product_notes: data.product_notes,
    ...(mode === 'database' ? { supplemental_fields: data.supplemental_fields } : {}),
  }
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  )
}

/** RPC payload for update_shift. Only fields the RPC accepts. */
function updatePayload(data: Partial<Shift>, mode: ShiftSchemaMode): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    date: data.date,
    start_time: data.start_time,
    end_time: data.end_time,
    brand_id: data.brand_id,
    ...(mode === 'database' ? {
      execution_source: data.execution_source,
      agency_code: data.agency_code,
    } : {}),
    platform_id: data.platform_id,
    campaign_id: data.campaign_id,
    title: data.title,
    studio: data.studio,
    required_host_count: data.required_host_count,
    required_support_count: data.required_support_count,
    required_technical_count: data.required_technical_count,
    status: data.status,
    live_link: data.live_link,
    product_notes: data.product_notes,
    ...(mode === 'database' ? { supplemental_fields: data.supplemental_fields } : {}),
    registration_cutoff_at: data.registration_cutoff_at,
    allow_multi_role: data.allow_multi_role,
  }
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  )
}

export interface SupabaseShiftRepository {
  getAll(includeDeleted?: boolean): Promise<Shift[]>
  getAllComplete(): Promise<Shift[]>
  getReportCandidates?(limit: number): Promise<Shift[]>
  getByIds?(ids: string[]): Promise<Shift[]>
  getArchivedShifts(): Promise<Shift[]>
  getById(id: string): Promise<Shift | null>
  getByDate(date: string): Promise<Shift[]>
  getByDateRange(startDate: string, endDate: string): Promise<Shift[]>
  getByStatus(status: string): Promise<Shift[]>
  getOpen(): Promise<Shift[]>
  getToday(): Promise<Shift[]>
  getDeletionImpact(id: string): Promise<DeletionImpact | null>
  create(data: Omit<Shift, 'id' | 'created_at' | 'updated_at'>): Promise<Shift>
  createFromImport(batchId: string, rowNumber: number, data: Omit<Shift, 'id' | 'created_at' | 'updated_at'>): Promise<PersistedScheduleImportResult>
  reconcileFromImport?(
    batchId: string,
    rowNumber: number,
    data: Omit<Shift, 'id' | 'created_at' | 'updated_at'>,
    options?: { allowSafeUpdate?: boolean },
  ): Promise<PersistedScheduleImportResult>
  update(id: string, data: Partial<Shift>, confirmImpact?: boolean, expectedVersion?: number): Promise<Shift | null>
  updateLiveLink?(id: string, liveLink: string, expectedVersion?: number): Promise<Shift | null>
  updateStaffingLabels(id: string, labels: ShiftStaffingLabels, expectedVersion?: number): Promise<Shift | null>
  setRegistrationLock(id: string, locked: boolean, expectedVersion?: number): Promise<Shift | null>
  remove(id: string, reason: string, expectedVersion?: number): Promise<DeletionImpact | null>
  restore(id: string, expectedVersion?: number): Promise<Shift | null>
  returnToAutomatic(id: string, expectedVersion?: number): Promise<Shift | null>
}

export function createSupabaseShiftRepository(
  client: SupabaseClient,
  options: { routingMode?: ShiftSchemaMode } = {},
): SupabaseShiftRepository {
  const routingMode = options.routingMode ?? 'database'
  const selectShifts = () => client.from('shifts').select(selectedShiftColumns(routingMode))

  // Reads every page in a stable (date, start_time, id) order. A single un-ranged
  // query is capped by PostgREST max-rows and would silently drop the newest shifts.
  const readAllShiftRows = async (includeDeleted: boolean, operation: string) => {
    const rows = new Map<string, Row>()
    for (let offset = 0; ; offset += SUPABASE_PAGE_SIZE) {
      let query = selectShifts()
      if (!includeDeleted) query = query.is('deleted_at', null).is('archived_at', null)
      const page = optionalRows(operation, await query
        .order('date', { ascending: true })
        .order('start_time', { ascending: true })
        .order('id', { ascending: true })
        .range(offset, offset + SUPABASE_PAGE_SIZE - 1))
      page.forEach(row => rows.set(String((row as unknown as Row).id), row as unknown as Row))
      if (page.length < SUPABASE_PAGE_SIZE) break
    }
    return [...rows.values()]
  }

  return {
    async getAll(includeDeleted = false) {
      const rows = await readAllShiftRows(includeDeleted, 'shift read')
      return withShiftStaffingSummary(client, rows.map(row => shiftFromRow(row as unknown as ShiftRow, routingMode)))
    },

    async getAllComplete() {
      const rows = await readAllShiftRows(false, 'complete shift read')
      return withShiftStaffingSummary(client, rows.map(row => shiftFromRow(row as unknown as ShiftRow, routingMode)))
    },

    async getReportCandidates(limit) {
      const result = await selectShifts()
        .in('status', ['preparing', 'live', 'paused', 'completed'])
        .is('deleted_at', null)
        .is('archived_at', null)
        .order('start_at', { ascending: false, nullsFirst: false })
        .order('date', { ascending: false })
        .order('start_time', { ascending: false })
        .order('id', { ascending: true })
        .limit(Math.min(30, Math.max(1, limit)))
      return withShiftStaffingSummary(client, optionalRows('report candidate read', result)
        .map(row => shiftFromRow(row as unknown as ShiftRow, routingMode)))
    },

    async getByIds(ids) {
      if (ids.length === 0) return []
      const rows: Shift[] = []
      const unique=[...new Set(ids)]
      for(let offset=0;offset<unique.length;offset+=50) {
        const result=await selectShifts().in('id',unique.slice(offset,offset+50)).is('deleted_at',null).is('archived_at',null).order('id')
        rows.push(...optionalRows('shift ids read',result).map(row=>shiftFromRow(row as unknown as ShiftRow,routingMode)))
      }
      return withShiftStaffingSummary(client,rows)
    },

    async getArchivedShifts() {
      const result = await selectShifts()
        .not('deleted_at', 'is', null)
        .order('deleted_at', { ascending: false })
      return withShiftStaffingSummary(client, optionalRows('shift archived read', result)
        .map(row => shiftFromRow(row as unknown as ShiftRow, routingMode)))
    },

    async getById(id) {
      const result = await selectShifts().eq('id', id).maybeSingle()
      if (result.error) throw requestError('shift lookup', result.error)
      return result.data
        ? (await withShiftStaffingSummaryAndSegments(client, [shiftFromRow(result.data as unknown as ShiftRow, routingMode)]))[0]
        : null
    },

    async getByDate(date) {
      const result = await selectShifts()
        .or(`date.eq.${date},and(end_date.eq.${date},crosses_midnight.eq.true)`)
        .is('deleted_at', null)
        .is('archived_at', null)
        .order('start_time', { ascending: true })
      return withShiftStaffingSummary(client, optionalRows('shift date read', result)
        .map(row => shiftFromRow(row as unknown as ShiftRow, routingMode)))
    },

    async getByDateRange(startDate, endDate) {
      const result = await selectShifts()
        .gte('date', startDate)
        .lte('date', endDate)
        .is('deleted_at', null)
        .is('archived_at', null)
        .order('date', { ascending: true })
        .order('start_time', { ascending: true })
        .order('id', { ascending: true })
      return withShiftStaffingSummary(client, optionalRows('shift date-range read', result)
        .map(row => shiftFromRow(row as unknown as ShiftRow, routingMode)))
    },

    async getByStatus(status) {
      const result = await selectShifts()
        .eq('status', status)
        .is('deleted_at', null)
        .is('archived_at', null)
        .order('date', { ascending: true })
      return withShiftStaffingSummary(client, optionalRows('shift status read', result)
        .map(row => shiftFromRow(row as unknown as ShiftRow, routingMode)))
    },

    async getOpen() {
      const nowIso = new Date().toISOString()
      const result = await selectShifts()
        .in('status', ['scheduled', 'preparing'])
        .eq('registration_locked', false)
        .is('deleted_at', null)
        .is('archived_at', null)
        .or(`registration_cutoff_at.gt.${nowIso},and(registration_cutoff_at.is.null,start_at.gt.${nowIso})`)
        .order('date', { ascending: true })
      const shiftsWithSummary = await withShiftStaffingSummary(
        client,
        optionalRows('shift open read', result).map(row => shiftFromRow(row as unknown as ShiftRow, routingMode)),
      )
      return shiftsWithSummary.filter(shift => {
        const summary = shift.staffing_summary
        if (summary && summary.length > 0) {
          return summary.some(roleSummary => roleSummary.remaining > 0 || roleSummary.approved < roleSummary.required)
        }
        const hasHostVacant = (shift.required_host_count ?? 1) > (shift.host_id ? 1 : 0)
        const hasSupportVacant = (shift.required_support_count ?? 0) > (shift.support_id ? 1 : 0)
        const hasTechVacant = (shift.required_technical_count ?? 0) > (shift.technical_id ? 1 : 0)
        return hasHostVacant || hasSupportVacant || hasTechVacant
      })
    },

    async getToday() {
      const today = businessLocalDate()
      return this.getByDate(today)
    },

    async getDeletionImpact(id) {
      const shift = await this.getById(id)
      if (!shift) return null
      const registrationResult = await client.from('shift_registrations')
        .select('id', { count: 'exact', head: true })
        .eq('shift_id', id)
        .not('status', 'in', '("cancelled","rejected")')
      if (registrationResult.error) throw requestError('shift deletion impact read', registrationResult.error)
      const registrationCount = registrationResult.count ?? 0
      const requiresHistory = registrationCount > 0 || ['preparing', 'live', 'paused', 'completed'].includes(shift.status)
      return {
        entity_type: 'shift',
        entity_id: shift.id,
        entity_name: shift.title || `${shift.date} ${shift.start_time}-${shift.end_time}`,
        action: requiresHistory ? 'soft_delete' : 'delete',
        consequence: requiresHistory
          ? 'The shift will be cancelled and hidden from operational lists. Related history remains available.'
          : 'The empty, not-yet-live shift will be permanently removed.',
        reversible: requiresHistory,
        related_records: registrationCount > 0
          ? [{ entity_type: 'shift_registration', entity_id: '*', entity_name: 'Shift registrations', count: registrationCount }]
          : [],
      }
    },

    async create(data) {
      const agencySource = executionSourceForAgency(data.agency_code)
      if (data.agency_code && data.execution_source && data.execution_source !== agencySource) {
        throw new ShiftRequestError('SHIFT_AGENCY_EXECUTION_SOURCE_CONFLICT', 'SHIFT_AGENCY_EXECUTION_SOURCE_CONFLICT')
      }
      const effectiveData = {
        ...data,
        execution_source: data.execution_source ?? agencySource,
      }
      const payload = createPayload(effectiveData, routingMode)
      const result = effectiveData.staffing_segments?.length
        ? await client.rpc('create_shift_with_staffing_segments', {
          p_data: Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'staffing_segments')),
          p_segments: effectiveData.staffing_segments,
        }).single()
        : await client.rpc('create_shift', { p_data: payload }).single()
      const shift = shiftFromRow(
        requiredRow('shift create', result) as unknown as ShiftRow,
        routingMode,
        effectiveData.execution_source,
      )
      if (typeof window !== 'undefined' && !await requestAttendanceFolderMaterialization([shift.id])) {
        console.warn('ATTENDANCE_FOLDER_MATERIALIZATION_PENDING')
      }
      return shift
    },

    async createFromImport(batchId, rowNumber, data) {
      const agencySource = executionSourceForAgency(data.agency_code)
      if (data.agency_code && data.execution_source && data.execution_source !== agencySource) {
        throw new ShiftRequestError('SHIFT_AGENCY_EXECUTION_SOURCE_CONFLICT', 'SHIFT_AGENCY_EXECUTION_SOURCE_CONFLICT')
      }
      const effectiveData = { ...data, execution_source: data.execution_source ?? agencySource }
      const payload = createPayload(effectiveData, routingMode)
      const result = await client.rpc('create_schedule_import_shift', {
        p_batch_id: batchId,
        p_row_number: rowNumber,
        p_data: Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'staffing_segments')),
        p_segments: effectiveData.staffing_segments ?? [],
      }).single()
      const response = requiredRow('schedule import shift create', result) as unknown as {
        outcome: 'imported' | 'warning' | 'duplicate_skipped' | 'retryable'
        shift?: ShiftRow
        shift_id?: string
        failure_code?: string
      }
      if (response.outcome === 'retryable') {
        return { kind: 'review_required', failureCode: response.failure_code ?? 'IMPORT_SOURCE_REVIEW_REQUIRED' }
      }
      if (response.outcome === 'duplicate_skipped') {
        return { kind: 'duplicate_skipped', shiftId: response.shift_id }
      }
      if (!response.shift) throw new ShiftRequestError('IMPORT_PERSISTED_SHIFT_MISSING', 'IMPORT_PERSISTED_SHIFT_MISSING')
      const shift = shiftFromRow(response.shift, routingMode, effectiveData.execution_source)
      if (response.outcome === 'imported' && typeof window !== 'undefined'
        && !await requestAttendanceFolderMaterialization([shift.id])) {
        console.warn('ATTENDANCE_FOLDER_MATERIALIZATION_PENDING')
      }
      return { kind: 'created', shift, outcome: response.outcome }
    },

    async reconcileFromImport(batchId, rowNumber, data, options) {
      const agencySource = executionSourceForAgency(data.agency_code)
      if (data.agency_code && data.execution_source && data.execution_source !== agencySource) {
        throw new ShiftRequestError('SHIFT_AGENCY_EXECUTION_SOURCE_CONFLICT', 'SHIFT_AGENCY_EXECUTION_SOURCE_CONFLICT')
      }
      const effectiveData = { ...data, execution_source: data.execution_source ?? agencySource }
      const payload = createPayload(effectiveData, routingMode)
      const result = await client.rpc('reconcile_schedule_import_shift', {
        p_batch_id: batchId,
        p_row_number: rowNumber,
        p_data: Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'staffing_segments')),
        p_segments: effectiveData.staffing_segments ?? [],
        p_allow_safe_update: options?.allowSafeUpdate ?? true,
      }).single()
      const response = requiredRow('schedule import shift reconcile', result) as unknown as {
        status?: 'created' | 'updated' | 'unchanged' | 'conflict'
        outcome: 'imported' | 'warning' | 'duplicate_skipped' | 'retryable'
        shift?: ShiftRow
        segments?: PersistedStaffingSegment[]
        shift_id?: string | null
        failure_code?: string | null
      }
      if (response.status === 'conflict' || response.outcome === 'retryable') {
        return {
          kind: 'review_required',
          failureCode: response.failure_code ?? 'IMPORT_SOURCE_REVIEW_REQUIRED',
          shiftId: response.shift_id ?? undefined,
          batchRowRecorded: true,
        }
      }
      if (response.status === 'unchanged' || response.outcome === 'duplicate_skipped') {
        const unchangedSegments = [...(response.segments ?? [])].sort(
          (a, b) => a.segment_index - b.segment_index || a.start_at.localeCompare(b.start_at) || a.id.localeCompare(b.id),
        )
        const baseUnchanged = response.shift
          ? shiftFromRow(response.shift, routingMode, effectiveData.execution_source)
          : undefined
        const shift = baseUnchanged
          ? {
              ...baseUnchanged,
              ...(unchangedSegments.length > 0
                ? {
                    persisted_staffing_segments: unchangedSegments,
                    staffing_segments: unchangedSegments.map(seg =>
                      persistedSegmentToDraft(seg, baseUnchanged.timezone),
                    ),
                  }
                : {}),
            }
          : undefined
        return {
          kind: 'duplicate_skipped',
          shift,
          shiftId: response.shift_id ?? shift?.id,
          batchRowRecorded: true,
        }
      }

      const shiftId = response.shift?.id ?? response.shift_id ?? undefined
      if (!shiftId) throw new ShiftRequestError('IMPORT_PERSISTED_SHIFT_MISSING', 'IMPORT_PERSISTED_SHIFT_MISSING')

      let rawShiftRow = response.shift
      let persistedSegments: PersistedStaffingSegment[] = response.segments ?? []
      let staffingSummary: NonNullable<Shift['staffing_summary']> = []
      let registrations: StaffingRegistrationLike[] = []

      if (typeof client.from === 'function') {
        const [shiftReadResult, segmentsRead, summaryRead, regsReadResult] = await Promise.all([
          selectShifts().eq('id', shiftId).maybeSingle(),
          readShiftStaffingSegments(client, [shiftId]),
          readShiftStaffingSummary(client, [shiftId]),
          client
            .from('shift_registrations')
            .select('id,shift_id,staffing_segment_id,user_id,operational_role,status')
            .eq('shift_id', shiftId),
        ])
        if (shiftReadResult.error) {
          throw requestError('schedule import shift readback', shiftReadResult.error)
        }
        if (regsReadResult.error) {
          throw requestError('schedule import registrations readback', regsReadResult.error)
        }
        rawShiftRow = (shiftReadResult.data as ShiftRow | null) ?? response.shift
        persistedSegments = segmentsRead
        staffingSummary = summaryRead
        registrations = (regsReadResult.data ?? []) as StaffingRegistrationLike[]
      }

      if (!rawShiftRow) {
        throw new ShiftRequestError('IMPORT_PERSISTED_SHIFT_MISSING', 'IMPORT_PERSISTED_SHIFT_MISSING')
      }

      const sortedSegments = [...persistedSegments].sort(
        (a, b) => a.segment_index - b.segment_index || a.start_at.localeCompare(b.start_at) || a.id.localeCompare(b.id),
      )
      const baseShift = shiftFromRow(rawShiftRow, routingMode, effectiveData.execution_source)
      const persistedShift: Shift = {
        ...baseShift,
        staffing_summary: staffingSummary,
        ...(sortedSegments.length > 0
          ? {
              persisted_staffing_segments: sortedSegments,
              staffing_segments: sortedSegments.map(seg =>
                persistedSegmentToDraft(seg, baseShift.timezone),
              ),
            }
          : {}),
      }

      const verification = verifyImportedShiftReadback({
        expected: effectiveData,
        persisted: persistedShift,
        persistedSegments: sortedSegments,
        registrations,
        staffingSummary,
      })

      if (!verification.ok) {
        return {
          kind: 'readback_mismatch',
          shift: persistedShift,
          shiftId: persistedShift.id,
          failureCode: 'IMPORT_DB_READBACK_MISMATCH',
          mismatches: verification.mismatches,
          verification,
          batchRowRecorded: true,
        }
      }

      const outcome: 'imported' | 'warning' = response.outcome === 'warning' ? 'warning' : 'imported'
      if (response.status !== 'updated' && outcome === 'imported' && typeof window !== 'undefined'
        && !await requestAttendanceFolderMaterialization([persistedShift.id])) {
        console.warn('ATTENDANCE_FOLDER_MATERIALIZATION_PENDING')
      }

      return {
        kind: response.status === 'updated' ? 'updated' : 'created',
        shift: persistedShift,
        outcome,
        verification,
        batchRowRecorded: true,
      }
    },

    async update(id, data, confirmImpact = false, expectedVersion) {
      const agencySource = executionSourceForAgency(data.agency_code)
      if (data.agency_code && data.execution_source && data.execution_source !== agencySource) {
        throw new ShiftRequestError('SHIFT_AGENCY_EXECUTION_SOURCE_CONFLICT', 'SHIFT_AGENCY_EXECUTION_SOURCE_CONFLICT')
      }
      const effectiveData = {
        ...data,
        execution_source: data.execution_source ?? agencySource,
      }
      const patch = updatePayload(effectiveData, routingMode)
      const hasSegmentChanges = data.staffing_segments !== undefined
      const result = hasSegmentChanges
        ? await client.rpc('update_shift_with_staffing_segments', {
          p_shift_id: id,
          p_patch: patch,
          p_segments: data.staffing_segments,
          p_confirm_impact: confirmImpact,
          p_expected_version: expectedVersion ?? null,
        }).single()
        : await client.rpc('update_shift', {
          p_shift_id: id,
          p_patch: patch,
          p_confirm_impact: confirmImpact,
          p_expected_version: expectedVersion ?? null,
        }).single()
      if (result.error) throw requestError('shift update', result.error)
      if (!result.data) return null
      const persisted = shiftFromRow(result.data as unknown as ShiftRow, routingMode, effectiveData.execution_source)
      if (!hasSegmentChanges) return persisted
      const readback = await this.getById(id)
      if (!readback) throw new ShiftRequestError('SHIFT_UPDATE_READBACK_MISSING', 'SHIFT_UPDATE_READBACK_MISSING')
      return readback
    },

    async updateLiveLink(id, liveLink, expectedVersion) {
      const clean = liveLink.trim()
      let finalLink = ''
      if (clean) {
        const classified = classifyLiveStreamLink(clean)
        if (classified.kind !== 'viewer') {
          throw new ShiftRequestError('INVALID_LIVE_STREAM_LINK', 'INVALID_LIVE_STREAM_LINK')
        }
        finalLink = classified.link.href
      }
      const result = await client.rpc('update_shift_live_link', {
        p_shift_id: id,
        p_live_link: finalLink,
        p_expected_version: expectedVersion ?? null,
      }).single()
      if (result.error) throw requestError('shift live link update', result.error)
      const persisted = shiftFromRow(requiredRow('shift live link update', result) as unknown as ShiftRow, routingMode)
      const readback = await this.getById(id)
      if (!readback || (readback.live_link ?? '') !== finalLink) {
        throw new ShiftRequestError('LIVE_LINK_READBACK_MISMATCH', 'LIVE_LINK_READBACK_MISMATCH')
      }
      return readback ?? persisted
    },

    async updateStaffingLabels(id, labels, expectedVersion) {
      const result = await client.rpc('update_shift_staffing_labels', {
        p_shift_id: id,
        p_host_names: labels.host_names,
        p_assistant_names: labels.assistant_names,
        p_technical_names: labels.technical_names,
        p_expected_version: expectedVersion ?? null,
      }).single()
      if (result.error) throw requestError('shift staffing label update', result.error)
      return result.data ? shiftFromRow(result.data as unknown as ShiftRow, routingMode) : null
    },

    async setRegistrationLock(id, locked, expectedVersion) {
      const result = await client.rpc('set_shift_registration_lock', {
        p_shift_id: id,
        p_locked: locked,
        p_expected_version: expectedVersion ?? null,
      }).single()
      if (result.error) throw requestError('shift lock update', result.error)
      return result.data ? shiftFromRow(result.data as unknown as ShiftRow, routingMode) : null
    },

    async remove(id, reason, expectedVersion) {
      const result = await client.rpc('soft_delete_shift', {
        p_shift_id: id,
        p_reason: reason ?? null,
        p_expected_version: expectedVersion ?? null,
      }).single()
      if (result.error) throw requestError('shift soft delete', result.error)
      const shift = shiftFromRow(requiredRow('shift soft delete', result) as unknown as ShiftRow, routingMode)
      return {
        entity_type: 'shift',
        entity_id: shift.id,
        entity_name: shift.title || `${shift.date} ${shift.start_time}-${shift.end_time}`,
        action: 'soft_delete',
        consequence: 'The shift has been cancelled and hidden from operational lists. Related history remains available.',
        reversible: true,
        related_records: [],
      }
    },

    async restore(id, expectedVersion) {
      const result = await client.rpc('restore_shift', {
        p_shift_id: id,
        p_expected_version: expectedVersion ?? null,
      }).single()
      if (result.error) throw requestError('shift restore', result.error)
      return result.data ? shiftFromRow(result.data as unknown as ShiftRow, routingMode) : null
    },

    async returnToAutomatic(id, expectedVersion) {
      const result = await client.rpc('return_shift_to_automatic', {
        p_shift_id: id,
        p_expected_version: expectedVersion ?? null,
      }).single()
      if (result.error) throw requestError('return shift to automatic', result.error)
      return result.data ? shiftFromRow(result.data as unknown as ShiftRow, routingMode) : null
    },
  }
}

let browserRepository: SupabaseShiftRepository | null = null
let browserRepositoryMode: ShiftSchemaMode | null = null
let testRepository: SupabaseShiftRepository | undefined

export function getSupabaseShiftRepository(): SupabaseShiftRepository {
  if (testRepository) return testRepository
  const routingMode = typeof document !== 'undefined'
    && document.querySelector('[data-operational-storage-routing-mode]')?.getAttribute('data-operational-storage-routing-mode') === 'compat'
    ? 'compat'
    : 'database'
  if (!browserRepository || browserRepositoryMode !== routingMode) {
    browserRepository = createSupabaseShiftRepository(createClient(), { routingMode })
    browserRepositoryMode = routingMode
  }
  return browserRepository
}

export function setSupabaseShiftRepositoryForTests(
  repository: SupabaseShiftRepository | undefined,
): void {
  testRepository = repository
}
