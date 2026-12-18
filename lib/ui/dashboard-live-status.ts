import type { Shift, ShiftStaffingSummary } from '../types/database.types'
import { resolveShiftDateTime } from '../utils/shiftUtils'

type TimedShift = Pick<Shift, 'start_at' | 'end_at' | 'status' | 'status_mode' | 'date' | 'start_time' | 'end_time' | 'timezone'>

function shiftTimes(shift: TimedShift) {
  if (shift.start_at && shift.end_at) return { start: Date.parse(shift.start_at), end: Date.parse(shift.end_at) }
  const resolved = resolveShiftDateTime(shift.date, shift.start_time, shift.end_time, shift.timezone)
  return {
    start: shift.start_at ? Date.parse(shift.start_at) : resolved?.startAt.getTime() ?? NaN,
    end: shift.end_at ? Date.parse(shift.end_at) : resolved?.endAt.getTime() ?? NaN,
  }
}

export function isWithinLiveWindow(shift: TimedShift, now: number): boolean {
  const { start, end } = shiftTimes(shift)
  return Number.isFinite(start) && Number.isFinite(end) && start <= now && now < end
}

export function isOverdueManualLive(shift: TimedShift, now: number): boolean {
  const { end } = shiftTimes(shift)
  return shift.status_mode === 'manual' && shift.status === 'live' && Number.isFinite(end) && now >= end
}

export function nextScheduledLive<T extends TimedShift>(shifts: readonly T[], now: number): T | undefined {
  return shifts.filter(shift =>
    (shift.status === 'scheduled' || shift.status === 'preparing')
    && Number.isFinite(shiftTimes(shift).start) && shiftTimes(shift).start >= now,
  ).sort((a, b) => shiftTimes(a).start - shiftTimes(b).start)[0]
}

export function summarizeStaffing(summaries: readonly (readonly ShiftStaffingSummary[] | undefined)[]) {
  if (summaries.some(rows => !rows?.length)) return null
  const required = summaries.reduce((sum, rows) => sum + rows!.reduce((n, row) => n + row.required, 0), 0)
  const filled = summaries.reduce((sum, rows) => sum + rows!.reduce((n, row) => n + Math.min(row.approved, row.required), 0), 0)
  return { required, filled, missing: required - filled, pct: required ? Math.round(filled * 100 / required) : 0 }
}
