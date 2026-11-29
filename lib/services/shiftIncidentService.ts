import { z } from 'zod'
import { getAuthMode } from '@/lib/auth/authMode'
import { createClient } from '@/lib/supabase/client'
import type { ShiftIncidentV1 } from '@/lib/types/shiftIncidentContract'
import type { WorkforceIncidentMonthlyResponse } from '@/lib/types/workforceIncidentMonth'

export interface ShiftIncidentRecord extends ShiftIncidentV1 {
  shiftDate?: string | null
  shiftTitle?: string | null
  brandName?: string | null
  brandId?: string | null
  agencyId?: string | null
  platform?: string | null
  originalStaffName?: string | null
  replacementStaffName?: string | null
  reason?: string | null
  evidenceReferenceId?: string | null
  createdAt?: string | null
  updatedAt?: string | null
}

export interface StaffIncidentItem {
  incidentId: string
  shiftId: string
  staffingSegmentId: string | null
  role: string
  businessDate: string
  type: string
  reviewState: string
  verifiedLateMinutes: number | null
  version: number
}

export interface StaffIncidentSummary {
  staffId: string
  staffName: string
  role?: string
  agencyId?: string
  brandId?: string
  totalIncidents: number
  skipCount: number
  absentCount: number
  lateCount: number
  earlyLeaveCount: number
  approvedPassCount: number
  approvedSwapCount: number
  authorizedAbsenceCount: number
  plannedReassignmentCount: number
  pendingCount: number
  rejectedCount: number
  correctedCount: number
  verifiedLateMinutes: number
  unknownDurationCount: number
  distinctShifts: number
  items?: StaffIncidentItem[]
}

export interface WorkforceIncidentSummary {
  month: string
  totalIncidents: number
  confirmedViolations: number
  confirmedSkips: number
  confirmedAbsents: number
  confirmedPunctuality: number
  confirmedLates: number
  confirmedEarlyLeaves: number
  approvedChanges: number
  approvedPasses: number
  approvedSwaps: number
  authorizedAbsences: number
  plannedReassignments: number
  pendingReviews: number
  rejectedReviews: number
  correctedReviews: number
  totalVerifiedLateMinutes: number
  unknownDurationCount: number
  distinctAffectedShifts: number
  distinctAffectedStaff: number
  staffSummaries: StaffIncidentSummary[]
}

export interface WorkforceSummaryParams {
  month?: string
  employeeId?: string
  role?: string
  brandId?: string
  agencyId?: string
  platform?: string
  status?: string
  incidentType?: string
}

export class ShiftIncidentServiceError extends Error {
  code: string
  constructor(message: string, code: string) {
    super(message)
    this.name = 'ShiftIncidentServiceError'
    this.code = code
  }
}

let inMemoryIncidents: ShiftIncidentRecord[] = [
  {
    id: 'inc-001',
    shiftId: 'SFT-001',
    shiftDate: '2026-09-10',
    shiftTitle: 'Ca sáng Live TikTok',
    brandName: 'Brand Alpha',
    platform: 'tiktok',
    staffingSegmentId: 'seg-001',
    originalRegistrationId: 'reg-001',
    originalStaffId: 'USR-STAFF-01',
    originalStaffName: 'Nguyễn Văn A',
    replacementRegistrationId: 'reg-002',
    replacementStaffId: 'USR-STAFF-02',
    replacementStaffName: 'Trần Thị B',
    role: 'host',
    businessDate: '2026-09-10',
    incidentType: 'late',
    reviewState: 'confirmed',
    verifiedLateMinutes: 15,
    reason: 'Kẹt xe đột xuất trên đường đến studio',
    evidenceReferenceId: 'EV-001',
    version: 1,
    createdAt: '2026-09-10T07:15:00.000Z',
  },
  {
    id: 'inc-002',
    shiftId: 'SFT-002',
    shiftDate: '2026-09-12',
    shiftTitle: 'Ca tối Live Shopee',
    brandName: 'Brand Beta',
    platform: 'shopee',
    staffingSegmentId: 'seg-002',
    originalRegistrationId: 'reg-003',
    originalStaffId: 'USR-STAFF-01',
    originalStaffName: 'Nguyễn Văn A',
    replacementRegistrationId: null,
    replacementStaffId: null,
    replacementStaffName: null,
    role: 'host',
    businessDate: '2026-09-12',
    incidentType: 'approved_swap',
    reviewState: 'confirmed',
    verifiedLateMinutes: null,
    reason: 'Đổi ca báo trước 48h theo quy trình',
    evidenceReferenceId: null,
    version: 1,
    createdAt: '2026-09-12T18:00:00.000Z',
  },
  {
    id: 'inc-003',
    shiftId: 'SFT-003',
    shiftDate: '2026-09-15',
    shiftTitle: 'Ca chiều Live Lazada',
    brandName: 'Brand Gamma',
    platform: 'lazada',
    staffingSegmentId: null,
    originalRegistrationId: 'reg-005',
    originalStaffId: 'USR-STAFF-03',
    originalStaffName: 'Lê Hoàng C',
    replacementRegistrationId: 'reg-006',
    replacementStaffId: 'USR-STAFF-02',
    replacementStaffName: 'Trần Thị B',
    role: 'technical',
    businessDate: '2026-09-15',
    incidentType: 'early_leave',
    reviewState: 'pending',
    verifiedLateMinutes: null,
    reason: 'Việc gia đình khẩn cấp',
    evidenceReferenceId: null,
    version: 1,
    createdAt: '2026-09-15T15:30:00.000Z',
  },
]

const staffIncidentHistoryRow = z.object({
  id: z.string().uuid(), shift_id: z.string().min(1), shift_title: z.string().nullable(),
  business_date: z.string().date(), brand_id: z.string().nullable(), brand_name: z.string().nullable(),
  agency_id: z.string().uuid().nullable(), platform: z.string().nullable(),
  staffing_segment_id: z.string().nullable(), original_registration_id: z.string().min(1),
  original_staff_id: z.string().min(1), original_staff_name: z.string().nullable(),
  replacement_registration_id: z.string().nullable(), replacement_staff_id: z.string().nullable(),
  replacement_staff_name: z.string().nullable(), role: z.enum(['host','support','technical']),
  incident_type: z.enum(['skip','absent','authorized_absence','late','early_leave','approved_pass','approved_swap','planned_reassignment','other']),
  review_state: z.enum(['pending','confirmed','rejected','corrected']),
  verified_late_minutes: z.number().int().nonnegative().nullable(),
  reason: z.string(), version: z.number().int().positive(), created_at: z.string(), updated_at: z.string(),
}).strict()
const staffIncidentHistoryPage = z.object({
  items: z.array(staffIncidentHistoryRow).max(100), has_more: z.boolean(),
}).strict()

export function parseStaffIncidentHistoryPage(data: unknown, staffId: string): { items: ShiftIncidentRecord[]; hasMore: boolean } {
  const result = staffIncidentHistoryPage.safeParse(data)
  if (!result.success || result.data.items.some(row => row.original_staff_id !== staffId
      || ((row.incident_type !== 'late' || row.review_state !== 'confirmed') && row.verified_late_minutes !== null))
      || (result.data.has_more && result.data.items.length !== 100)) {
    throw new ShiftIncidentServiceError('INCIDENT_HISTORY_RESPONSE_INVALID', 'READ_FAILED')
  }
  return { hasMore: result.data.has_more, items: result.data.items.map(row => ({
    id: row.id, shiftId: row.shift_id, shiftTitle: row.shift_title, shiftDate: row.business_date,
    businessDate: row.business_date, brandId: row.brand_id, brandName: row.brand_name,
    agencyId: row.agency_id, platform: row.platform, staffingSegmentId: row.staffing_segment_id,
    originalRegistrationId: row.original_registration_id, originalStaffId: row.original_staff_id,
    originalStaffName: row.original_staff_name, replacementRegistrationId: row.replacement_registration_id,
    replacementStaffId: row.replacement_staff_id, replacementStaffName: row.replacement_staff_name,
    role: row.role, incidentType: row.incident_type, reviewState: row.review_state,
    verifiedLateMinutes: row.verified_late_minutes, reason: row.reason, version: row.version,
    createdAt: row.created_at, updatedAt: row.updated_at,
  })) }
}

export const shiftIncidentService = {
  async getIncidentsForStaff(staffId: string): Promise<ShiftIncidentRecord[]> {
    if (!staffId) return []

    if (getAuthMode() === 'supabase') {
      const client = createClient()
      const records: ShiftIncidentRecord[] = []
      const seen = new Set<string>()
      let beforeDate: string | null = null
      let beforeId: string | null = null
      for (let pageIndex = 0; pageIndex < 100; pageIndex++) {
        const { data, error } = await client.rpc('rc19_staff_incident_history_v1', {
          p_staff_id: staffId, p_limit: 100, p_before_date: beforeDate, p_before_id: beforeId,
        })
        if (error) {
          const unavailable = error.code === '42883' || error.code === 'PGRST202'
          throw new ShiftIncidentServiceError(
            unavailable ? 'SCHEMA_NOT_DEPLOYED: Tính năng Sự cố ca trực chưa được triển khai.'
              : 'SHIFT_INCIDENTS_READ_FAILED: ' + error.code,
            unavailable ? 'SCHEMA_NOT_DEPLOYED' : error.code || 'READ_FAILED',
          )
        }
        const page = parseStaffIncidentHistoryPage(data, staffId)
        for (const row of page.items) {
          if (seen.has(row.id)) throw new ShiftIncidentServiceError('INCIDENT_HISTORY_CURSOR_INVALID', 'READ_FAILED')
          seen.add(row.id)
          records.push(row)
        }
        if (!page.hasMore) return records
        const last = page.items.at(-1)
        if (!last) throw new ShiftIncidentServiceError('INCIDENT_HISTORY_CURSOR_INVALID', 'READ_FAILED')
        beforeDate = last.businessDate
        beforeId = last.id
      }
      throw new ShiftIncidentServiceError('INCIDENT_HISTORY_PAGE_LIMIT_EXCEEDED', 'READ_FAILED')
    }

    return Promise.resolve(
      inMemoryIncidents.filter(
        inc => inc.originalStaffId === staffId,
      ),
    )
  },

  async getWorkforceSummary(params?: WorkforceSummaryParams): Promise<WorkforceIncidentSummary> {
    const targetMonth = params?.month || new Date().toISOString().slice(0, 7)

    if (getAuthMode() === 'supabase') {
      const searchParams = new URLSearchParams()
      searchParams.set('month', targetMonth)
      if (params?.employeeId) searchParams.set('staff_id', params.employeeId)
      if (params?.brandId && params.brandId !== 'all') searchParams.set('brand_id', params.brandId)
      if (params?.role && params.role !== 'all') {
        const validRoles = ['host', 'support', 'technical']
        if (validRoles.includes(params.role)) {
          searchParams.set('role', params.role)
        }
      }
      if (params?.agencyId && params.agencyId !== 'all') searchParams.set('agency_id', params.agencyId)
      if (params?.platform && params.platform !== 'all') searchParams.set('platform_id', params.platform)
      if (params?.status && params.status !== 'all') searchParams.set('status', params.status)
      if (params?.incidentType && params.incidentType !== 'all') searchParams.set('incident_type', params.incidentType)

      let res: Response
      try {
        res = await fetch(`/api/workforce/incidents/monthly?${searchParams.toString()}`)
      } catch (err: unknown) {
        throw new ShiftIncidentServiceError(
          `WORKFORCE_SUMMARY_NETWORK_ERROR: ${err instanceof Error ? err.message : String(err)}`,
          'NETWORK_ERROR',
        )
      }

      if (res.status === 404 || res.status === 503) {
        throw new ShiftIncidentServiceError(
          'SCHEMA_NOT_DEPLOYED: Tính năng Tổng hợp sự cố nhân sự chưa được triển khai trên môi trường này.',
          'SCHEMA_NOT_DEPLOYED',
        )
      }

      if (!res.ok) {
        const errorBody = await res.json().catch(() => null)
        const code = errorBody?.error?.code || `HTTP_${res.status}`
        throw new ShiftIncidentServiceError(`WORKFORCE_SUMMARY_FAILED: ${code}`, code)
      }

      const json = await res.json()
      const monthlyData: WorkforceIncidentMonthlyResponse = json?.data ?? json
      return mapMonthlyResponseToWorkforceIncidentSummary(monthlyData)
    }

    // Filter in-memory items
    const filtered = inMemoryIncidents.filter(inc => {
      if (inc.businessDate && !inc.businessDate.startsWith(targetMonth)) {
        return false
      }
      if (params?.employeeId && inc.originalStaffId !== params.employeeId) {
        return false
      }
      if (params?.role && inc.role !== params.role) {
        return false
      }
      if (params?.brandId && inc.brandId !== params.brandId && inc.brandName !== params.brandId) {
        return false
      }
      if (params?.agencyId && inc.agencyId !== params.agencyId) {
        return false
      }
      if (params?.platform && inc.platform !== params.platform) {
        return false
      }
      if (params?.status && inc.reviewState !== params.status) {
        return false
      }
      if (params?.incidentType && inc.incidentType !== params.incidentType) {
        return false
      }
      return true
    })

    // Compute distinct shifts
    const distinctShifts = new Set(filtered.map(i => i.shiftId)).size

    let totalVerifiedLateMinutes = 0
    let unknownDurationCount = 0
    let confirmedSkips = 0
    let confirmedAbsents = 0
    let confirmedLates = 0
    let confirmedEarlyLeaves = 0
    let approvedPasses = 0
    let approvedSwaps = 0
    let authorizedAbsences = 0
    let plannedReassignments = 0
    let pendingReviews = 0
    let rejectedReviews = 0
    let correctedReviews = 0

    const staffMap = new Map<string, StaffIncidentSummary>()

    for (const inc of filtered) {
      if (inc.reviewState === 'pending') pendingReviews++
      if (inc.reviewState === 'rejected') rejectedReviews++
      if (inc.reviewState === 'corrected') correctedReviews++

      if (inc.incidentType === 'skip' && inc.reviewState === 'confirmed') confirmedSkips++
      if (inc.incidentType === 'absent' && inc.reviewState === 'confirmed') confirmedAbsents++
      if (inc.incidentType === 'late' && inc.reviewState === 'confirmed') confirmedLates++
      if (inc.incidentType === 'early_leave' && inc.reviewState === 'confirmed') confirmedEarlyLeaves++
      if (inc.incidentType === 'approved_pass') approvedPasses++
      if (inc.incidentType === 'approved_swap') approvedSwaps++
      if (inc.incidentType === 'authorized_absence') authorizedAbsences++
      if (inc.incidentType === 'planned_reassignment') plannedReassignments++

      if (inc.verifiedLateMinutes != null) {
        totalVerifiedLateMinutes += inc.verifiedLateMinutes
      } else if (inc.incidentType === 'late') {
        unknownDurationCount++
      }

      const sId = inc.originalStaffId
      if (!staffMap.has(sId)) {
        staffMap.set(sId, {
          staffId: sId,
          staffName: inc.originalStaffName || sId,
          role: inc.role,
          totalIncidents: 0,
          skipCount: 0,
          absentCount: 0,
          lateCount: 0,
          earlyLeaveCount: 0,
          approvedPassCount: 0,
          approvedSwapCount: 0,
          authorizedAbsenceCount: 0,
          plannedReassignmentCount: 0,
          pendingCount: 0,
          rejectedCount: 0,
          correctedCount: 0,
          verifiedLateMinutes: 0,
          unknownDurationCount: 0,
          distinctShifts: 0,
        })
      }
      const staffSummary = staffMap.get(sId)!
      staffSummary.totalIncidents++
      if (inc.reviewState === 'pending') staffSummary.pendingCount++
      if (inc.reviewState === 'rejected') staffSummary.rejectedCount++
      if (inc.reviewState === 'corrected') staffSummary.correctedCount++
      if (inc.incidentType === 'skip' && inc.reviewState === 'confirmed') staffSummary.skipCount++
      if (inc.incidentType === 'absent' && inc.reviewState === 'confirmed') staffSummary.absentCount++
      if (inc.incidentType === 'late' && inc.reviewState === 'confirmed') staffSummary.lateCount++
      if (inc.incidentType === 'early_leave' && inc.reviewState === 'confirmed') staffSummary.earlyLeaveCount++
      if (inc.incidentType === 'approved_pass') staffSummary.approvedPassCount++
      if (inc.incidentType === 'approved_swap') staffSummary.approvedSwapCount++
      if (inc.incidentType === 'authorized_absence') staffSummary.authorizedAbsenceCount++
      if (inc.incidentType === 'planned_reassignment') staffSummary.plannedReassignmentCount++

      if (inc.verifiedLateMinutes != null) {
        staffSummary.verifiedLateMinutes += inc.verifiedLateMinutes
      } else if (inc.incidentType === 'late') {
        staffSummary.unknownDurationCount++
      }
    }

    // Set distinct shifts per staff and items
    for (const [sId, summ] of staffMap.entries()) {
      const staffIncidents = filtered.filter(i => i.originalStaffId === sId)
      summ.distinctShifts = new Set(staffIncidents.map(i => i.shiftId)).size
      summ.items = staffIncidents.map(i => ({
        incidentId: i.id,
        shiftId: i.shiftId,
        staffingSegmentId: i.staffingSegmentId || null,
        role: i.role,
        businessDate: i.businessDate,
        type: i.incidentType,
        reviewState: i.reviewState,
        verifiedLateMinutes: i.verifiedLateMinutes ?? null,
        version: i.version || 1,
      }))
    }

    return Promise.resolve({
      month: targetMonth,
      totalIncidents: filtered.length,
      confirmedViolations: confirmedSkips + confirmedAbsents,
      confirmedSkips,
      confirmedAbsents,
      confirmedPunctuality: confirmedLates + confirmedEarlyLeaves,
      confirmedLates,
      confirmedEarlyLeaves,
      approvedChanges: approvedPasses + approvedSwaps + plannedReassignments,
      approvedPasses,
      approvedSwaps,
      authorizedAbsences,
      plannedReassignments,
      pendingReviews,
      rejectedReviews,
      correctedReviews,
      totalVerifiedLateMinutes,
      unknownDurationCount,
      distinctAffectedShifts: distinctShifts,
      distinctAffectedStaff: staffMap.size,
      staffSummaries: Array.from(staffMap.values()),
    })
  },

  resetIncidents(incidents: ShiftIncidentRecord[] = []) {
    inMemoryIncidents = [...incidents]
  },
}

export function mapMonthlyResponseToWorkforceIncidentSummary(
  data: WorkforceIncidentMonthlyResponse,
): WorkforceIncidentSummary {
  const totals = data.summary
  const totalsAreValid = totals
    && Object.values(totals).every(value => Number.isSafeInteger(value) && value >= 0)
    && Number.isSafeInteger(data.totalDistinctShifts) && data.totalDistinctShifts >= 0
    && Number.isSafeInteger(data.totalDistinctStaff) && data.totalDistinctStaff >= 0
  if (!totalsAreValid) {
    throw new ShiftIncidentServiceError(
      'WORKFORCE_V2_TOTALS_REQUIRED: Full-scope workforce totals are missing or invalid.',
      'WORKFORCE_V2_TOTALS_REQUIRED',
    )
  }

  const staffSummaries: StaffIncidentSummary[] = data.staff.map(s => ({
    staffId: s.staff_id,
    staffName: s.staff_id,
    role: s.items?.[0]?.role ?? undefined,
    totalIncidents: s.incident_count,
    skipCount: s.confirmed_skip_count,
    absentCount: s.confirmed_absent_count,
    lateCount: s.confirmed_late_count,
    earlyLeaveCount: s.confirmed_early_leave_count,
    approvedPassCount: s.approved_pass_count,
    approvedSwapCount: s.approved_swap_count,
    authorizedAbsenceCount: s.confirmed_authorized_absence_count,
    plannedReassignmentCount: s.confirmed_planned_reassignment_count ?? 0,
    pendingCount: s.pending_count,
    rejectedCount: s.rejected_count,
    correctedCount: s.corrected_count,
    verifiedLateMinutes: s.verified_late_minutes_total,
    unknownDurationCount: s.unknown_late_minutes_count,
    distinctShifts: s.distinct_shift_count,
    items: s.items?.map(item => ({
      incidentId: item.incidentId,
      shiftId: item.shiftId,
      staffingSegmentId: item.staffingSegmentId,
      role: item.role,
      businessDate: item.businessDate,
      type: item.type,
      reviewState: item.reviewState,
      verifiedLateMinutes: item.verifiedLateMinutes,
      version: item.version,
    })) ?? [],
  }))

  return {
    month: data.month,
    totalIncidents: data.totalIncidents,
    confirmedViolations: totals.confirmedSkipCount + totals.confirmedAbsentCount,
    confirmedSkips: totals.confirmedSkipCount,
    confirmedAbsents: totals.confirmedAbsentCount,
    confirmedPunctuality: totals.confirmedLateCount + totals.confirmedEarlyLeaveCount,
    confirmedLates: totals.confirmedLateCount,
    confirmedEarlyLeaves: totals.confirmedEarlyLeaveCount,
    approvedChanges: totals.approvedPassCount + totals.approvedSwapCount + totals.confirmedPlannedReassignmentCount,
    approvedPasses: totals.approvedPassCount,
    approvedSwaps: totals.approvedSwapCount,
    authorizedAbsences: totals.confirmedAuthorizedAbsenceCount,
    plannedReassignments: totals.confirmedPlannedReassignmentCount,
    pendingReviews: totals.pendingCount,
    rejectedReviews: totals.rejectedCount,
    correctedReviews: totals.correctedCount,
    totalVerifiedLateMinutes: totals.verifiedLateMinutesTotal,
    unknownDurationCount: totals.unknownLateMinutesCount,
    distinctAffectedShifts: data.totalDistinctShifts,
    distinctAffectedStaff: data.totalDistinctStaff,
    staffSummaries,
  }
}
