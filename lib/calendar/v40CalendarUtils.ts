import { addDays, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek } from 'date-fns'
import { enUS, vi } from 'date-fns/locale'
import type { Brand, OperationalRole, Shift, ShiftRegistration, ShiftStatus, User } from '@/lib/types/database.types'
import { getShiftRoleCapacities } from '@/lib/services/dataService'
import { agencyDisplayLabel } from '@/lib/utils/executionSource'
import type { CalendarTimeFilter } from '@/lib/utils/calendarFilters'
import { resolveShiftDateTime } from '@/lib/utils/shiftUtils'
import { resolveStaffingLabelsForRole } from '@/lib/utils/staffingResolver'

export type V40CalendarView = 'month' | 'week' | 'day' | 'list' | 'table' | 'cards'
export type V40EventTone = 'planned' | 'preparing' | 'paused' | 'live' | 'done' | 'short' | 'cancelled'
export type V40WeekDensity = 'compact' | 'full'

export interface V40DayEntry {
  shift: Shift
  id: string
  start: number
  end: number
  actualEnd: number
  continued: boolean
}

export interface V40WeekUnit extends V40DayEntry {
  key: string
  items: V40DayEntry[]
  lane: number
  lanes: number
}

export interface V40ExtraFilters {
  agencies: string[]
  sources: string[]
  registrationOpen: '' | 'open' | 'closed'
  staffAssignment: '' | 'mine' | 'assigned' | 'unassigned'
  personId: string
  timeFrom: string
  timeTo: string
  batchId: string
  missingOnly: boolean
}

export const DEFAULT_V40_EXTRA_FILTERS: V40ExtraFilters = {
  agencies: [],
  sources: [],
  registrationOpen: '',
  staffAssignment: '',
  personId: '',
  timeFrom: '',
  timeTo: '',
  batchId: '',
  missingOnly: false,
}

const WEEKDAYS_VI = ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function twoDigits(n: number): string {
  return String(n).padStart(2, '0')
}

export function parseTimeToMinutes(timeStr?: string | null): number {
  if (!timeStr) return 0
  const [hStr, mStr] = timeStr.slice(0, 5).split(':')
  const h = Number(hStr)
  const m = Number(mStr)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0
  return h * 60 + m
}

export function formatMinutes(minute: number): string {
  if (minute === 1440) return '24:00'
  const normalized = ((minute % 1440) + 1440) % 1440
  return `${twoDigits(Math.floor(normalized / 60))}:${twoDigits(normalized % 60)}`
}

export function formatTimeRangeWithNextDay(
  startMinutes: number,
  endMinutes: number,
  language: 'vi' | 'en' = 'vi',
): string {
  const crosses = endMinutes >= 1440 || endMinutes < startMinutes
  const normalizedEnd = endMinutes === 1440 ? 0 : ((endMinutes % 1440) + 1440) % 1440
  const suffix = crosses ? (language === 'vi' ? ' (+1 ngày)' : ' (+1 day)') : ''
  return `${formatMinutes(startMinutes)} – ${formatMinutes(normalizedEnd)}${suffix}`
}

export function formatDateVn(dateStr: string): string {
  if (!dateStr || !dateStr.includes('-')) return dateStr || '—'
  return dateStr.split('-').reverse().join('/')
}

export function formatDateDayMonth(dateStr: string): string {
  return formatDateVn(dateStr).slice(0, 5)
}

export function weekdayName(dateStr: string, language: 'vi' | 'en' = 'vi'): string {
  const dt = new Date(`${dateStr}T12:00:00Z`)
  if (Number.isNaN(dt.getTime())) return ''
  const idx = dt.getUTCDay()
  return language === 'vi' ? WEEKDAYS_VI[idx] : WEEKDAYS_EN[idx]
}

export function formatDateWithWeekday(dateStr: string, language: 'vi' | 'en' = 'vi'): string {
  return `${weekdayName(dateStr, language)} · ${formatDateVn(dateStr)}`
}

export function addIsoDays(dateStr: string, delta: number): string {
  const dt = new Date(`${dateStr}T12:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + delta)
  return dt.toISOString().slice(0, 10)
}

export function weekScale(minute: number, density: V40WeekDensity): number {
  if (density === 'full') return minute * 0.61
  if (minute <= 360) return minute * 0.14
  if (minute <= 1380) return 50.4 + (minute - 360) * 0.45
  return 509.4 + (minute - 1380) * 0.36
}

export function buildDayEntries(shifts: Shift[], dateStr: string): V40DayEntry[] {
  const prevDate = addIsoDays(dateStr, -1)
  const entries: V40DayEntry[] = []
  for (const shift of shifts) {
    const startM = parseTimeToMinutes(shift.start_time)
    const rawEndM = parseTimeToMinutes(shift.end_time)
    const overnight = Boolean(shift.crosses_midnight || shift.end_date === addIsoDays(shift.date, 1) || (rawEndM <= startM && rawEndM > 0) || rawEndM < startM)
    if (shift.date === dateStr) {
      const endM = overnight ? 1440 : Math.max(startM + 1, rawEndM || 1440)
      entries.push({
        shift,
        id: shift.id,
        start: startM,
        end: Math.min(1440, endM),
        actualEnd: overnight ? rawEndM + 1440 : endM,
        continued: false,
      })
    } else if (shift.date === prevDate && overnight && rawEndM > 0) {
      entries.push({
        shift,
        id: `${shift.id}__cont`,
        start: 0,
        end: Math.min(1440, rawEndM),
        actualEnd: rawEndM,
        continued: true,
      })
    }
  }
  return entries.sort((a, b) => a.start - b.start || b.end - a.end || a.shift.id.localeCompare(b.shift.id))
}

/**
 * Exact V40 HTML 6-hour band grouping (00-06, 06-12, 12-18, 18-24, overnight)
 * separating enclosed short nested shifts into a parallel bucket so they stay clickable.
 */
export function groupWeekWindows(entries: V40DayEntry[]): Array<Omit<V40WeekUnit, 'lane' | 'lanes'>> {
  const buckets = new Map<string, V40DayEntry[]>()
  for (const e of entries) {
    const base = e.continued ? 'overnight' : String(Math.floor(e.start / 360))
    const nested =
      !e.continued &&
      entries.some(other => other !== e && !other.continued && other.start < e.start && other.end > e.end)
    const bucket = `${base}|${nested ? 'nested' : 'regular'}`
    const list = buckets.get(bucket)
    if (list) list.push(e)
    else buckets.set(bucket, [e])
  }

  const units: Array<Omit<V40WeekUnit, 'lane' | 'lanes'>> = []
  for (const [bucket, items] of buckets) {
    let run: Omit<V40WeekUnit, 'lane' | 'lanes'> | null = null
    const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end || a.shift.id.localeCompare(b.shift.id))
    for (const entry of sorted) {
      if (!run || entry.start > run.end) {
        run = {
          ...entry,
          actualEnd: entry.end,
          key: `${bucket.replace('|', '-')}-${entry.start}-${entry.shift.id}`,
          items: [],
        }
        units.push(run)
      }
      run.end = Math.max(run.end, entry.end)
      run.actualEnd = run.end
      run.items.push(entry)
    }
  }
  return units
}

export function layoutWeekItems(entries: V40DayEntry[], grouped: boolean): V40WeekUnit[] {
  const rawUnits: Array<Omit<V40WeekUnit, 'lane' | 'lanes'>> = grouped
    ? groupWeekWindows(entries)
    : entries.map(entry => ({
        ...entry,
        key: entry.id,
        items: [entry],
      }))

  rawUnits.sort((a, b) => a.start - b.start || b.end - a.end || a.shift.id.localeCompare(b.shift.id))

  const output: V40WeekUnit[] = []
  let cluster: Array<Omit<V40WeekUnit, 'lane' | 'lanes'> & { lane: number }> = []
  let ends: number[] = []
  let clusterEnd = -1

  const finishCluster = () => {
    const totalLanes = Math.max(1, ends.length)
    for (const unit of cluster) {
      output.push({ ...unit, lanes: totalLanes })
    }
    cluster = []
    ends = []
    clusterEnd = -1
  }

  for (const unit of rawUnits) {
    if (cluster.length > 0 && unit.start >= clusterEnd) {
      finishCluster()
    }
    let lane = ends.findIndex(end => end <= unit.start)
    if (lane < 0) lane = ends.length
    ends[lane] = unit.end
    clusterEnd = Math.max(clusterEnd, unit.end)
    cluster.push({ ...unit, lane })
  }
  if (cluster.length > 0) finishCluster()
  return output
}

export function isShiftMissingStaff(shift: Shift, registrations: ShiftRegistration[]): boolean {
  const caps = getShiftRoleCapacities(shift, registrations)
  return caps.some(cap => cap.required > 0 && cap.remaining > 0)
}

export function formatStaffingSummary(shift: Shift, registrations: ShiftRegistration[]): string {
  const caps = getShiftRoleCapacities(shift, registrations)
  const labels: Array<{ role: 'host' | 'support' | 'technical'; short: string }> = [
    { role: 'host', short: 'H' },
    { role: 'support', short: 'T' },
    { role: 'technical', short: 'K' },
  ]
  const parts = labels
    .map(({ role, short }) => {
      const cap = caps.find(c => c.role === role)
      if (!cap || cap.required <= 0) return ''
      return `${short} ${cap.approved}/${cap.required}`
    })
    .filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : '0/0/0'
}

export function resolveEventTone(shift: Shift, isShort: boolean): V40EventTone {
  const status: ShiftStatus = shift.status
  if (status === 'cancelled' || status === 'preparing' || status === 'paused' || status === 'live' || status === 'completed') {
    return status === 'completed' ? 'done' : status
  }
  return isShort ? 'short' : 'planned'
}

export function safeBrandLogoUrl(value?: string | null): string | null {
  return /^\/brand-assets\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:png|webp|jpg|jpeg|svg)$/i.test(value ?? '')
    ? value!
    : null
}

const V40_BRAND_PALETTES = [
  { bg: '#eef5ff', ink: '#1d4ed8' },
  { bg: '#f0fdf4', ink: '#15803d' },
  { bg: '#fff7ed', ink: '#c2410c' },
  { bg: '#f5f3ff', ink: '#6d28d9' },
  { bg: '#fdf2f8', ink: '#be185d' },
  { bg: '#ecfeff', ink: '#0e7490' },
  { bg: '#fefce8', ink: '#a16207' },
  { bg: '#f1f5f9', ink: '#334155' },
] as const

export function resolveBrandPalette(brandId: string, brand?: Brand): { bg: string; ink: string; initials: string } {
  const name = (brand?.name || '?').trim()
  const initials = name
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0])
    .join('')
    .toUpperCase() || '?'
  let hash = 0
  const seed = name || brandId
  for (const ch of seed) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0
  const palette = V40_BRAND_PALETTES[hash % V40_BRAND_PALETTES.length]
  return { bg: palette.bg, ink: palette.ink, initials }
}

export function computeMonthGridDates(currentDate: Date): string[] {
  const monthStart = startOfMonth(currentDate)
  const firstCell = startOfWeek(monthStart, { weekStartsOn: 0 })
  const lastCell = endOfWeek(endOfMonth(monthStart), { weekStartsOn: 0 })
  const days: string[] = []
  for (let d = firstCell; d <= lastCell; d = addDays(d, 1)) {
    days.push(format(d, 'yyyy-MM-dd'))
  }
  return days
}

export function computeWeekGridDates(currentDate: Date): string[] {
  const start = startOfWeek(currentDate, { weekStartsOn: 0 })
  return Array.from({ length: 7 }, (_, i) => format(addDays(start, i), 'yyyy-MM-dd'))
}

export function formatPeriodTitle(
  view: V40CalendarView,
  currentDate: Date,
  listTimeFilter: CalendarTimeFilter,
  customFrom: string,
  customTo: string,
  language: 'vi' | 'en',
): string {
  const locale = language === 'vi' ? vi : enUS
  if (view === 'week') {
    const start = format(startOfWeek(currentDate, { weekStartsOn: 0 }), 'yyyy-MM-dd')
    const end = format(endOfWeek(currentDate, { weekStartsOn: 0 }), 'yyyy-MM-dd')
    return `${formatDateDayMonth(start)} – ${formatDateVn(end)}`
  }
  if (view === 'month') {
    return language === 'vi'
      ? `Tháng ${currentDate.getMonth() + 1}/${currentDate.getFullYear()}`
      : format(currentDate, 'MMMM yyyy', { locale })
  }
  if (view === 'day') {
    return formatDateWithWeekday(format(currentDate, 'yyyy-MM-dd'), language)
  }
  if (listTimeFilter === 'all') return language === 'vi' ? 'Tất cả ngày' : 'All dates'
  if (listTimeFilter === 'custom') return `${formatDateDayMonth(customFrom)} – ${formatDateVn(customTo)}`
  if (listTimeFilter === 'current_week') {
    const start = format(startOfWeek(currentDate, { weekStartsOn: 0 }), 'yyyy-MM-dd')
    const end = format(endOfWeek(currentDate, { weekStartsOn: 0 }), 'yyyy-MM-dd')
    return `${formatDateDayMonth(start)} – ${formatDateVn(end)}`
  }
  if (listTimeFilter === 'today') return formatDateWithWeekday(format(currentDate, 'yyyy-MM-dd'), language)
  return language === 'vi'
    ? `Tháng ${currentDate.getMonth() + 1}/${currentDate.getFullYear()}`
    : format(currentDate, 'MMMM yyyy', { locale })
}

export function applyV40ExtraFilters(
  shifts: Shift[],
  extra: V40ExtraFilters,
  registrations: ShiftRegistration[],
  currentUserId?: string | null,
): Shift[] {
  const hasAny =
    extra.agencies.length > 0 ||
    extra.sources.length > 0 ||
    Boolean(extra.registrationOpen) ||
    Boolean(extra.staffAssignment) ||
    Boolean(extra.personId) ||
    Boolean(extra.timeFrom) ||
    Boolean(extra.timeTo) ||
    Boolean(extra.batchId) ||
    extra.missingOnly
  if (!hasAny) return shifts

  return shifts.filter(shift => {
    if (extra.missingOnly && !isShiftMissingStaff(shift, registrations)) return false
    if (extra.batchId && shift.import_batch_id !== extra.batchId) return false
    if (extra.timeFrom && shift.start_time.slice(0, 5) < extra.timeFrom) return false
    if (extra.timeTo && shift.start_time.slice(0, 5) > extra.timeTo) return false

    if (extra.agencies.length > 0) {
      const agencyMatch = extra.agencies.some(code => {
        if (code === 'internal') return shift.execution_source === 'internal' || !shift.agency_code
        const label = agencyDisplayLabel(shift.agency_code)
        return shift.agency_code === code || label === code
      })
      if (!agencyMatch) return false
    }

    if (extra.sources.length > 0) {
      const src = shift.import_batch_id ? 'import' : 'manual'
      if (!extra.sources.includes(src)) return false
    }

    if (extra.registrationOpen) {
      const isOpen = !shift.registration_locked && shift.status === 'scheduled'
      if (extra.registrationOpen === 'open' && !isOpen) return false
      if (extra.registrationOpen === 'closed' && isOpen) return false
    }

    if (extra.personId) {
      const matchDirect =
        shift.host_id === extra.personId ||
        shift.support_id === extra.personId ||
        shift.technical_id === extra.personId
      const matchReg = registrations.some(
        r =>
          r.shift_id === shift.id &&
          r.user_id === extra.personId &&
          (r.status === 'approved' || r.status === 'manually_assigned'),
      )
      if (!matchDirect && !matchReg) return false
    }

    if (extra.staffAssignment) {
      const shiftRegs = registrations.filter(
        r => r.shift_id === shift.id && (r.status === 'approved' || r.status === 'manually_assigned'),
      )
      const hasAnyStaff = Boolean(shift.host_id || shift.support_id || shift.technical_id || shiftRegs.length > 0)
      if (extra.staffAssignment === 'assigned' && !hasAnyStaff) return false
      if (extra.staffAssignment === 'unassigned' && hasAnyStaff) return false
      if (extra.staffAssignment === 'mine') {
        const isMine = Boolean(
          currentUserId &&
            (shift.host_id === currentUserId ||
              shift.support_id === currentUserId ||
              shift.technical_id === currentUserId ||
              shiftRegs.some(r => r.user_id === currentUserId)),
        )
        if (!isMine) return false
      }
    }
    return true
  })
}

export function isShiftOvernight(shift: Pick<Shift, 'date' | 'start_time' | 'end_time' | 'crosses_midnight'>): boolean {
  if (shift.crosses_midnight) return true
  const resolved = resolveShiftDateTime(shift.date, shift.start_time, shift.end_time, 'Asia/Ho_Chi_Minh')
  return Boolean(resolved?.crossesMidnight)
}

export function resolveDaySessionRoleNames({
  shift,
  registrations,
  users,
  role,
  fallback = '',
  t = (k: string) => k,
}: {
  shift: Shift
  registrations: ShiftRegistration[]
  users: User[]
  role: OperationalRole
  fallback?: string
  t?: (key: string) => string
}): string {
  const directUserId =
    role === 'host' ? shift.host_id : role === 'support' ? shift.support_id : shift.technical_id
  const directUser = directUserId ? users.find(u => u.id === directUserId) : undefined
  const shiftRegs = registrations.filter(r => r.shift_id === shift.id)
  const resolved = resolveStaffingLabelsForRole(shift, shiftRegs, users, role, t).filter(
    item => !item.isUnassigned,
  )
  const assigned = resolved.filter(item => !item.isImportedOnly).map(item => item.name)
  if (assigned.length > 0) return assigned.join(', ')
  if (directUser?.full_name) return directUser.full_name
  const imported = resolved.map(item => item.name)
  return imported.length > 0 ? imported.join(', ') : fallback
}
