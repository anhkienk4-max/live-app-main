import type { SupabaseClient } from '@supabase/supabase-js'
import type { OperationalRole } from '@/lib/types/database.types'
import { createClient } from '@/lib/supabase/client'
import { validateStaffingCandidateResult, type StaffingCandidateRow } from '@/lib/utils/staffingCandidateContract'

export type { StaffingCandidateRow, StaffingAvailability } from '@/lib/utils/staffingCandidateContract'

export interface StaffingCandidatePage {
  items: StaffingCandidateRow[]
  total: number
  page: number
  pageSize: number
}

export interface StaffingCandidateQuery {
  shiftId: string
  staffingSegmentId?: string
  role: OperationalRole
  search: string
  page: number
  pageSize?: number
}

export interface BulkStaffingCandidateQuery {
  shiftIds: string[]
  role: OperationalRole
  search: string
}

export async function readStaffingCandidates(
  query: StaffingCandidateQuery,
  client: Pick<SupabaseClient, 'rpc'> = createClient(),
): Promise<StaffingCandidatePage> {
  const pageSize = query.pageSize ?? 20
  const offset = (query.page - 1) * pageSize
  if (!query.shiftId || !['host', 'support', 'technical'].includes(query.role) ||
    !Number.isInteger(query.page) || query.page < 1 || query.page > 501 ||
    !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 50 ||
    query.search.trim().length > 100 || offset > 10000 ||
    (query.staffingSegmentId !== undefined &&
      (!query.staffingSegmentId.trim() || query.staffingSegmentId.length > 120))) {
    throw new Error('STAFFING_CANDIDATE_QUERY_INVALID')
  }
  const { data, error } = await client.rpc('search_staffing_candidates', {
    p_shift_id: query.shiftId,
    p_role: query.role,
    p_search: query.search.trim(),
    p_limit: pageSize,
    p_offset: offset,
    ...(query.staffingSegmentId ? { p_staffing_segment_id: query.staffingSegmentId } : {}),
  })
  if (error) throw new Error(error.message || 'STAFFING_CANDIDATE_READ_FAILED')
  const result = validateStaffingCandidateResult(data, pageSize, offset)
  return { ...result, page: query.page, pageSize }
}

/**
 * Returns candidates who are available for every selected whole-shift assignment.
 * The RPC is paged and scoped per shift; this function verifies stable totals and
 * complete pagination so the UI never silently presents a partial directory.
 */
export async function readBulkStaffingCandidates(
  query: BulkStaffingCandidateQuery,
  client: Pick<SupabaseClient, 'rpc'> = createClient(),
): Promise<StaffingCandidateRow[]> {
  const shiftIds = [...new Set(query.shiftIds)]
  if (shiftIds.length === 0 || shiftIds.some(id => !id.trim())) {
    throw new Error('BULK_STAFFING_SHIFT_IDS_INVALID')
  }

  const pageSize = 50
  const maxCandidates = 10_000
  const candidateMaps: Array<Map<string, StaffingCandidateRow>> = []

  for (const shiftId of shiftIds) {
    const first = await readStaffingCandidates({
      shiftId, role: query.role, search: query.search, page: 1, pageSize,
    }, client)
    if (first.total > maxCandidates) throw new Error('BULK_STAFFING_SEARCH_REQUIRED')

    const items = [...first.items]
    for (let page = 2; items.length < first.total; page += 1) {
      const next = await readStaffingCandidates({
        shiftId, role: query.role, search: query.search, page, pageSize,
      }, client)
      if (next.total !== first.total) throw new Error('STAFFING_CANDIDATE_SNAPSHOT_CHANGED')
      if (next.items.length === 0) throw new Error('STAFFING_CANDIDATE_PAGINATION_INCOMPLETE')
      items.push(...next.items)
    }
    if (items.length !== first.total || new Set(items.map(item => item.user_id)).size !== items.length) {
      throw new Error('STAFFING_CANDIDATE_PAGINATION_INCOMPLETE')
    }
    candidateMaps.push(new Map(items.map(item => [item.user_id, item])))
  }

  const firstMap = candidateMaps[0]
  return [...firstMap.values()]
    .filter(candidate => candidate.availability === 'available' &&
      candidateMaps.every(map => map.get(candidate.user_id)?.availability === 'available'))
    .sort((left, right) => left.full_name.localeCompare(right.full_name) || left.user_id.localeCompare(right.user_id))
}
