import type { WorkforcePerformanceSummary } from './workforcePerformance'

export interface WorkforceTeamOverview {
  staffCount: number
  assignedShifts: number
  verifiedShifts: number
  unknownAttendanceShifts: number
  assignedAssignments?: number
  verifiedAssignments?: number
  unknownAttendanceAssignments?: number
  workedShifts: number
  workedAssignments?: number
  approvedNoShows: number
  noShowAssignments?: number
  actualMinutes: number
  actualSeconds?: number
  onTimeShifts: number
  onTimeAssignments?: number
  lateShifts: number
  lateAssignments?: number
  attendanceCoveragePct: number | null
  punctualityPct: number | null
  knownReliabilityPct: number | null
  isComplete: boolean
  incompleteStaffCount: number
}
const pct=(a:number,b:number)=>b===0?null:Math.round(a*10_000/b)/100

/** Weighted team KPIs: never average personal percentages (Simpson's paradox).
 * Missing evidence contributes to unknown coverage, not a no-show penalty. */
export function aggregateWorkforceTeam(rows:readonly WorkforcePerformanceSummary[]):WorkforceTeamOverview {
  const sum=(f:(r:WorkforcePerformanceSummary)=>number)=>rows.reduce((v,r)=>v+f(r),0)
  const assigned=sum(r=>r.assignedShifts),verified=sum(r=>r.verifiedShifts)
  const worked=sum(r=>r.approvedWorkedShifts)
  const noShows=sum(r=>r.approvedNoShows)
  const onTime=sum(r=>r.onTimeShifts)
  const assignedAssignments=sum(r=>r.assignedAssignments??r.assignedShifts)
  const verifiedAssignments=sum(r=>r.verifiedAssignments??r.verifiedShifts)
  const workedAssignments=sum(r=>r.approvedWorkedAssignments??r.approvedWorkedShifts)
  const noShowAssignments=sum(r=>r.approvedNoShowAssignments??r.approvedNoShows)
  const onTimeAssignments=sum(r=>r.onTimeAssignments??r.onTimeShifts)
  const lateAssignments=sum(r=>r.lateAssignments??r.lateShifts)
  const actualSeconds=sum(r=>r.approvedActualSeconds??r.approvedActualMinutes*60)
  const incomplete=rows.filter(r=>!r.isComplete).length
  return {
    staffCount:rows.length,assignedShifts:assigned,verifiedShifts:verified,
    unknownAttendanceShifts:sum(r=>r.unknownAttendanceShifts),
    assignedAssignments,verifiedAssignments,
    unknownAttendanceAssignments:sum(r=>r.unknownAttendanceAssignments??r.unknownAttendanceShifts),
    workedShifts:worked,approvedNoShows:noShows,
    workedAssignments,noShowAssignments,
    actualSeconds,actualMinutes:actualSeconds/60,
    onTimeShifts:onTime,onTimeAssignments,lateShifts:sum(r=>r.lateShifts),lateAssignments,
    attendanceCoveragePct:pct(verifiedAssignments,assignedAssignments),
    punctualityPct:pct(onTimeAssignments,workedAssignments),
    knownReliabilityPct:pct(workedAssignments,verifiedAssignments),
    isComplete:assignedAssignments>0 && incomplete===0,
    incompleteStaffCount:incomplete,
  }
}

/** Transparent leaderboard: sort by punctuality then documented workload.
 * Never rank people with incomplete attendance or fewer verified shifts than
 * the explicit organization-wide threshold. No hidden weighted "AI score". */
export function rankVerifiedWorkforce(
  rows:readonly WorkforcePerformanceSummary[],
  minimumVerifiedShifts:number,
):WorkforcePerformanceSummary[] {
  if(!Number.isSafeInteger(minimumVerifiedShifts)||minimumVerifiedShifts<1||minimumVerifiedShifts>100)
    throw new Error('WORKFORCE_LEADERBOARD_POLICY_REQUIRED')
  return rows.filter(r=>r.isComplete&&r.verifiedShifts>=minimumVerifiedShifts
    && r.punctualityPct!==null)
    .slice().sort((a,b)=>
      (b.punctualityPct??0)-(a.punctualityPct??0)
      ||b.approvedWorkedShifts-a.approvedWorkedShifts
      ||b.approvedActualMinutes-a.approvedActualMinutes
      ||a.staffId.localeCompare(b.staffId))
}
