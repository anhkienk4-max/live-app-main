import type { V40Shift, V40ShiftStatus, V40WeekDensity } from '../contracts'
import { V40_BRAND_COLORS, V40_DEMO_DAY, addV40Days } from '../fixtures/v40SeedFixtures'

export function formatMinutesHm(m: number): string {
  if (m === 1440) return '24:00'
  const norm = ((m % 1440) + 1440) % 1440
  const hh = String(Math.floor(norm / 60)).padStart(2, '0')
  const mm = String(norm % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

export function formatTimeRangeVn(startMinute: number, endMinute: number, language: 'vi' | 'en' = 'vi'): string {
  const suffix = endMinute >= 1440 ? (language === 'en' ? ' (+1d)' : ' (+1 ngày)') : ''
  return `${formatMinutesHm(startMinute)} – ${formatMinutesHm(endMinute % 1440)}${suffix}`
}

export function formatDateVn(isoDate: string): string {
  if (!isoDate || !isoDate.includes('-')) return isoDate
  const [y, m, d] = isoDate.split('-')
  return `${d}/${m}/${y}`
}

export function formatDayMonthVn(isoDate: string): string {
  return formatDateVn(isoDate).slice(0, 5)
}

export function weekdayLabelVn(isoDate: string, language: 'vi' | 'en' = 'vi'): string {
  const dt = new Date(`${isoDate}T12:00:00Z`)
  const viDays = ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
  const enDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  return (language === 'en' ? enDays : viDays)[dt.getUTCDay()] ?? ''
}

export function startOfWeekSunday(isoDate: string): string {
  const dt = new Date(`${isoDate}T12:00:00Z`)
  return addV40Days(isoDate, -dt.getUTCDay())
}

export function buildWeekDates(anchorDate: string): string[] {
  const start = startOfWeekSunday(anchorDate)
  return Array.from({ length: 7 }, (_, i) => addV40Days(start, i))
}

export function buildMonthGridDates(anchorDate: string): string[] {
  const monthStart = `${anchorDate.slice(0, 7)}-01`
  const gridStart = startOfWeekSunday(monthStart)
  return Array.from({ length: 42 }, (_, i) => addV40Days(gridStart, i))
}

export function v40WeekScale(minute: number, density: V40WeekDensity): number {
  if (density === 'full') return minute * 0.61
  if (minute <= 360) return minute * 0.14
  if (minute <= 1380) return 50.4 + (minute - 360) * 0.45
  return 509.4 + (minute - 1380) * 0.36
}

export interface V40DayEntry {
  shift: V40Shift
  start: number
  end: number
  continued: boolean
}

export function buildV40DayEntries(rows: V40Shift[], day: string): V40DayEntry[] {
  const prevDay = addV40Days(day, -1)
  const carryOver = rows
    .filter(s => s.date === prevDay && s.endMinute > 1440)
    .map(shift => ({ shift, start: 0, end: shift.endMinute - 1440, continued: true }))
  const sameDay = rows
    .filter(s => s.date === day)
    .map(shift => ({ shift, start: shift.startMinute, end: Math.min(1440, shift.endMinute), continued: false }))
  return [...carryOver, ...sameDay].sort((a, b) => a.start - b.start || a.shift.id.localeCompare(b.shift.id))
}

export interface V40WeekUnit {
  key: string
  shift: V40Shift
  start: number
  end: number
  actualEnd: number
  continued: boolean
  items: V40DayEntry[]
  lane: number
  lanes: number
}

export function layoutV40WeekUnits(entries: V40DayEntry[], grouped: boolean): V40WeekUnit[] {
  const rawUnits: Array<Omit<V40WeekUnit, 'lane' | 'lanes'>> = []
  if (grouped) {
    const buckets = new Map<string, V40DayEntry[]>()
    for (const e of entries) {
      const base = e.continued ? 'overnight' : String(Math.floor(e.start / 360))
      const nested = !e.continued && entries.some(other => other !== e && !other.continued && other.start < e.start && other.end > e.end)
      const bucket = `${base}|${nested ? 'nested' : 'regular'}`
      const arr = buckets.get(bucket)
      if (arr) arr.push(e)
      else buckets.set(bucket, [e])
    }
    for (const [bucket, list] of buckets) {
      let run: Omit<V40WeekUnit, 'lane' | 'lanes'> | null = null
      for (const entry of [...list].sort((a, b) => a.start - b.start || b.end - a.end)) {
        if (!run || entry.start > run.end) {
          run = {
            key: `${bucket.replace('|', '-')}-${entry.start}-${entry.shift.id}`,
            shift: entry.shift,
            start: entry.start,
            end: entry.end,
            actualEnd: entry.end,
            continued: entry.continued,
            items: [],
          }
          rawUnits.push(run)
        }
        run.end = Math.max(run.end, entry.end)
        run.actualEnd = run.end
        run.items.push(entry)
      }
    }
  } else {
    for (const e of entries) {
      rawUnits.push({
        key: `${e.continued ? 'cont' : 'day'}-${e.shift.id}`,
        shift: e.shift,
        start: e.start,
        end: e.end,
        actualEnd: e.end,
        continued: e.continued,
        items: [e],
      })
    }
  }

  rawUnits.sort((a, b) => a.start - b.start || b.end - a.end)
  const output: V40WeekUnit[] = []
  let cluster: Array<Omit<V40WeekUnit, 'lanes'>> = []
  let ends: number[] = []
  let clusterEnd = -1

  const flushCluster = () => {
    const laneCount = Math.max(1, ends.length)
    for (const item of cluster) {
      output.push({ ...item, lanes: laneCount })
    }
    cluster = []
    ends = []
    clusterEnd = -1
  }

  for (const unit of rawUnits) {
    if (cluster.length > 0 && unit.start >= clusterEnd) flushCluster()
    let lane = ends.findIndex(end => end <= unit.start)
    if (lane < 0) lane = ends.length
    ends[lane] = unit.end
    clusterEnd = Math.max(clusterEnd, unit.end)
    cluster.push({ ...unit, lane })
  }
  if (cluster.length > 0) flushCluster()
  return output
}

export function isShiftMissingStaff(shift: V40Shift): boolean {
  return shift.segments.some(
    seg =>
      seg.assigned.host.length < seg.required.host ||
      seg.assigned.assist.length < seg.required.assist ||
      seg.assigned.tech.length < seg.required.tech,
  )
}

export function shiftStaffingSummary(shift: V40Shift): string {
  const parts: string[] = []
  const roles: Array<readonly [string, 'host' | 'assist' | 'tech']> = [
    ['H', 'host'],
    ['T', 'assist'],
    ['K', 'tech'],
  ]
  for (const [label, key] of roles) {
    const peakReq = Math.max(0, ...shift.segments.map(s => s.required[key]))
    if (peakReq <= 0) continue
    const deficit = Math.max(0, ...shift.segments.map(s => Math.max(0, s.required[key] - s.assigned[key].length)))
    parts.push(`${label} ${peakReq - deficit}/${peakReq}`)
  }
  return parts.join(' · ') || '0/0/0'
}

export function resolveEventTone(shift: V40Shift): string {
  if (['cancelled', 'preparing', 'paused', 'live', 'done'].includes(shift.status)) {
    return shift.status
  }
  return isShiftMissingStaff(shift) ? 'short' : 'planned'
}

export const V40_STATUS_LABELS_VI: Readonly<Record<V40ShiftStatus, string>> = {
  planned: 'Đã lên lịch',
  preparing: 'Chuẩn bị',
  live: 'Đang live',
  paused: 'Tạm dừng',
  done: 'Hoàn thành',
  cancelled: 'Đã hủy',
}

export const V40_STATUS_LABELS_EN: Readonly<Record<V40ShiftStatus, string>> = {
  planned: 'Scheduled',
  preparing: 'Preparing',
  live: 'Live',
  paused: 'Paused',
  done: 'Completed',
  cancelled: 'Cancelled',
}

export function resolveBrandBadgeColors(brandName: string): { ink: string; bg: string; initials: string } {
  const [ink, bg] = V40_BRAND_COLORS[brandName] ?? ['#334965', '#ebf1f8']
  const initials = brandName.includes(' ')
    ? brandName
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(w => w.charAt(0).toUpperCase())
        .join('')
    : brandName.slice(0, 2).toUpperCase()
  return { ink, bg, initials }
}

export function defaultDemoAnchorDate(): string {
  return V40_DEMO_DAY
}
