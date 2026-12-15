/**
 * RC1.6 Workforce Performance: evidence-based and denominated metrics only.
 * No payroll guesses, imputed attendance or unverified shift→GMV attribution.
 */
import {
  WorkforceCalculationError,
  type ActualStaffingEvidence, type WorkforceRole,
} from './payrollCalculation'

export interface ScheduledStaffing {
  shiftId: string
  staffId: string
  role: WorkforceRole
  /** Exact shift_registrations.id. Null only for a legacy parent-shift assignment. */
  assignmentId?: string | null
  /** Exact shift_staffing_segments.id, when this assignment belongs to a segment. */
  staffingSegmentId?: string | null
  scheduledStartAt: string // Zoned ISO string
  shiftDate: string         // YYYY-MM-DD in the shift's business timezone
  cancelled?: boolean
}

export interface WorkforcePerformanceSummary {
  staffId: string
  role: WorkforceRole
  /** Legacy distinct-parent-shift counts. Assignment metrics below retain segmented detail. */
  assignedShifts: number
  verifiedShifts: number
  unknownAttendanceShifts: number
  approvedNoShows: number
  approvedWorkedShifts: number
  approvedActualMinutes: number
  approvedActualSeconds?: number
  assignedAssignments?: number
  verifiedAssignments?: number
  unknownAttendanceAssignments?: number
  approvedNoShowAssignments?: number
  approvedWorkedAssignments?: number
  lateAssignments?: number
  onTimeAssignments?: number
  assignmentResults?: Array<{
    shiftId: string
    assignmentId: string | null
    staffingSegmentId: string | null
    status: 'unknown' | 'no_show' | 'worked'
    late: boolean | null
    actualSeconds: number
  }>
  lateShifts: number
  onTimeShifts: number
  attendanceCoveragePct: number | null
  punctualityPct: number | null
  knownReliabilityPct: number | null
  isComplete: boolean
  warning: 'INCOMPLETE_ATTENDANCE_EVIDENCE' | null
}

function fail(code: string): never { throw new WorkforceCalculationError(code) }
function percentage(num: number, den: number): number | null {
  return den === 0 ? null : Math.round(num * 10_000 / den) / 100
}
function epoch(zoned: string): number {
  if (!/(Z|[+-]\d{2}:\d{2})$/u.test(zoned)) return fail('WORKFORCE_TIMEZONE_REQUIRED')
  const n = Date.parse(zoned)
  if (!Number.isFinite(n)) return fail('WORKFORCE_TIME_INVALID')
  return n
}
function approvedEvidence(rows: readonly ActualStaffingEvidence[]): ActualStaffingEvidence[] {
  return rows.filter(r => r.reviewStatus === 'approved')
}
function secondsOf(row: ActualStaffingEvidence): number {
  if (row.eventKind !== 'worked' || !row.startAt || !row.endAt) {
    fail('WORKFORCE_APPROVED_WORKED_TIMES_REQUIRED')
  }
  const duration = epoch(row.endAt) - epoch(row.startAt)
  if (!(duration > 0 && duration <= 86_400_000 && duration % 1_000 === 0)) {
    fail('WORKFORCE_DURATION_INVALID')
  }
  return duration / 1_000
}

function plannedIdentity(row: ScheduledStaffing): string {
  if (row.assignmentId) return `assignment:${row.assignmentId}`
  if (row.staffingSegmentId) return `segment:${row.shiftId}:${row.staffingSegmentId}:${row.staffId}:${row.role}`
  return `legacy:${row.shiftId}:${row.staffId}:${row.role}`
}

function evidenceIdentity(row: ActualStaffingEvidence): string {
  if (row.assignmentId) return `assignment:${row.assignmentId}`
  if (row.staffingSegmentId) return `segment:${row.shiftId}:${row.staffingSegmentId}:${row.staffId}:${row.role}`
  return `legacy:${row.shiftId}:${row.staffId}:${row.role}`
}

/** Aggregates one staff+role, based on approved Actual Staffing only.
 *
 * Unknown schedule attendance is never called no-show, late or "completed".
 * A percentage over verified subsets is clearly marked incomplete.
 * Evidence is matched to the persisted assignment (and segment when present).
 * Parent-shift counts stay available for compatibility, while punctuality and
 * coverage use the assignment denominator so later segments are not measured
 * against the parent shift's start time.
 */
export function summarizeWorkforcePerformance(
  staffId: string,
  role: WorkforceRole,
  planned: readonly ScheduledStaffing[],
  evidence: readonly ActualStaffingEvidence[],
  options: { lateGraceMinutes: number },
): WorkforcePerformanceSummary {
  if (!staffId || !['host','support','technical'].includes(role)) fail('WORKFORCE_SCOPE_INVALID')
  if (!Number.isSafeInteger(options.lateGraceMinutes)
    || options.lateGraceMinutes < 0 || options.lateGraceMinutes > 120) {
    fail('WORKFORCE_GRACE_POLICY_REQUIRED')
  }
  const assignment = planned.filter(p => p.staffId === staffId && p.role === role && !p.cancelled)
  const byAssignment = new Map<string, ScheduledStaffing>()
  for (const p of assignment) {
    const key = plannedIdentity(p)
    if (byAssignment.has(key)) fail('WORKFORCE_DUPLICATE_PLANNED_ASSIGNMENT')
    epoch(p.scheduledStartAt)
    byAssignment.set(key,p)
  }
  const verified = approvedEvidence(evidence)
    .filter(e => e.staffId === staffId && e.role === role)
  const evidenceByAssignment = new Map<string, ActualStaffingEvidence[]>()
  for (const row of verified) {
    // Ignore unassigned cover shifts for planned-rate denominator; they require
    // explicit inclusion as scheduled staffing to avoid inflating reliability.
    const key = evidenceIdentity(row)
    if (!byAssignment.has(key)) continue
    evidenceByAssignment.set(key,[...(evidenceByAssignment.get(key) ?? []),row])
  }
  let observedAssignments = 0, noShowAssignments = 0, workedAssignments = 0
  let actualSeconds = 0, lateAssignments = 0, onTimeAssignments = 0
  const assignmentResults: WorkforcePerformanceSummary['assignmentResults'] = []
  const workedIntervalsByShift = new Map<string, Array<{start:number;end:number}>>()
  for (const [identity, p] of byAssignment) {
    const rows = evidenceByAssignment.get(identity) ?? []
    if (rows.length === 0) {
      assignmentResults.push({shiftId:p.shiftId,assignmentId:p.assignmentId??null,
        staffingSegmentId:p.staffingSegmentId??null,status:'unknown',late:null,actualSeconds:0})
      continue
    }
    const noShowRows = rows.filter(r => r.eventKind === 'no_show')
    const workedRows = rows.filter(r => r.eventKind === 'worked')
    if (noShowRows.length > 1 || (noShowRows.length && workedRows.length)) {
      fail('WORKFORCE_CONFLICTING_APPROVED_EVIDENCE')
    }
    if (noShowRows.length) {
      observedAssignments++; noShowAssignments++
      assignmentResults.push({shiftId:p.shiftId,assignmentId:p.assignmentId??null,
        staffingSegmentId:p.staffingSegmentId??null,status:'no_show',late:null,actualSeconds:0})
      continue
    }
    observedAssignments++; workedAssignments++
    const ordered = workedRows.map(row => ({
      start: epoch(row.startAt ?? fail('WORKFORCE_ACTUAL_TIMES_REQUIRED')),
      end: epoch(row.endAt ?? fail('WORKFORCE_ACTUAL_TIMES_REQUIRED')),
      actual: secondsOf(row),
    })).sort((a,b) => a.start - b.start)
    for (let i=0; i<ordered.length; i++) {
      if (i>0 && ordered[i].start < ordered[i-1].end) {
        fail('WORKFORCE_OVERLAPPING_APPROVED_SEGMENTS')
      }
      actualSeconds += ordered[i].actual
    }
    const intervals=workedIntervalsByShift.get(p.shiftId)??[]
    intervals.push(...ordered.map(({start,end})=>({start,end})))
    workedIntervalsByShift.set(p.shiftId,intervals)
    const isLate=ordered[0].start - epoch(p.scheduledStartAt) > options.lateGraceMinutes * 60_000
    if (isLate) lateAssignments++
    else onTimeAssignments++
    assignmentResults.push({shiftId:p.shiftId,assignmentId:p.assignmentId??null,
      staffingSegmentId:p.staffingSegmentId??null,status:'worked',late:isLate,
      actualSeconds:ordered.reduce((sum,row)=>sum+row.actual,0)})
  }
  for (const intervals of workedIntervalsByShift.values()) {
    intervals.sort((a,b)=>a.start-b.start)
    for(let i=1;i<intervals.length;i++){
      if(intervals[i].start<intervals[i-1].end)fail('WORKFORCE_OVERLAPPING_APPROVED_SEGMENTS')
    }
  }
  const shiftAssignments=new Map<string,string[]>()
  for(const [identity,p] of byAssignment){
    shiftAssignments.set(p.shiftId,[...(shiftAssignments.get(p.shiftId)??[]),identity])
  }
  const verifiedShiftIds=[...shiftAssignments].filter(([,identities])=>
    identities.every(identity=>(evidenceByAssignment.get(identity)?.length??0)>0)).map(([shiftId])=>shiftId)
  const shiftsWithWorked=new Set(assignmentResults.filter(row=>row.status==='worked').map(row=>row.shiftId))
  const shiftsWithNoShow=new Set(assignmentResults.filter(row=>row.status==='no_show').map(row=>row.shiftId))
  const shiftsWithLate=new Set(assignmentResults.filter(row=>row.late===true).map(row=>row.shiftId))
  const shiftsWithOnTime=new Set(assignmentResults.filter(row=>row.late===false).map(row=>row.shiftId))
  const assignedShiftCount=shiftAssignments.size
  const unknownShifts=assignedShiftCount-verifiedShiftIds.length
  const unknownAssignments=byAssignment.size-observedAssignments
  return {
    staffId,role,assignedShifts:assignedShiftCount,verifiedShifts:verifiedShiftIds.length,
    unknownAttendanceShifts:unknownShifts,approvedNoShows:shiftsWithNoShow.size,
    approvedWorkedShifts:shiftsWithWorked.size,
    approvedActualMinutes:actualSeconds/60,approvedActualSeconds:actualSeconds,
    assignedAssignments:byAssignment.size,verifiedAssignments:observedAssignments,
    unknownAttendanceAssignments:unknownAssignments,approvedNoShowAssignments:noShowAssignments,
    approvedWorkedAssignments:workedAssignments,lateAssignments,onTimeAssignments,
    assignmentResults,
    lateShifts:shiftsWithLate.size,onTimeShifts:shiftsWithOnTime.size,
    attendanceCoveragePct:percentage(observedAssignments,byAssignment.size),
    punctualityPct:percentage(onTimeAssignments,workedAssignments),
    knownReliabilityPct:percentage(workedAssignments,observedAssignments),
    isComplete:unknownAssignments===0 && byAssignment.size>0,
    warning:unknownAssignments>0 ? 'INCOMPLETE_ATTENDANCE_EVIDENCE' : null,
  }
}
