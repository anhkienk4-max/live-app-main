import { addDays, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek, subMonths } from 'date-fns'
import type {
  AuditLog,
  Brand,
  Campaign,
  Platform,
  Report,
  Shift,
  ShiftRegistration,
  SwapRequest,
  User,
} from '@/lib/types/database.types'
import { getShiftRoleCapacities } from '@/lib/services/dataService'
import { isWithinLiveWindow } from '@/lib/ui/dashboard-live-status'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { getSwapUiActions } from '@/lib/utils/swapUi'
import {
  getLeaderPendingRegistrations,
  getLeaderPendingSwaps,
  getMemberAssignedShifts,
} from '@/lib/ui/dashboard-role-data'
import { getAllIssues } from '@/lib/utils/dataQuality'

export type DashboardPreset = 'day' | 'week' | 'month' | 'today' | 'yesterday' | '7d' | '30d' | 'thisMonth' | 'lastMonth' | 'custom'

export type DashboardFilters = {
  preset: DashboardPreset
  anchor: string
  start: string
  end: string
  brandIds: string[]
  platformIds: string[]
  campaignIds: string[]
  hostIds: string[]
  supportIds: string[]
  technicalIds: string[]
  shiftStatus?: Shift['status'] | ''
  studio?: string
  linkFilter?: 'yes' | 'no' | ''
  shiftQuery?: string
}

export type DashboardWidgetErrors = {
  reports?: boolean
  swaps?: boolean
  registrations?: boolean
}

export type StudioTodaySummary = {
  totalTodayShifts: number
  roomedShifts: number
  unroomedShifts: number
  conflictPairs: number
}

export type DashboardDataset = {
  shifts: Shift[]
  reports: Report[] | null
  latestReports?: Report[] | null
  brands: Brand[]
  latestBrands?: Brand[] | null
  platforms: Platform[]
  campaigns: Campaign[]
  users: User[]
  registrations: ShiftRegistration[] | null
  swapRequests: SwapRequest[] | null
  activity?: AuditLog[] | null
  studioSummary?: StudioTodaySummary | null
  widgetErrors?: DashboardWidgetErrors
}

export type BrandPalette = {
  ink: string
  bg: string
  initials: string
}

const BRAND_PALETTES: Array<{ ink: string; bg: string }> = [
  { ink: '#1d4ed8', bg: '#e5efff' },
  { ink: '#423687', bg: '#ede8fa' },
  { ink: '#812253', bg: '#f9e6f0' },
  { ink: '#065b4c', bg: '#daeee8' },
  { ink: '#254885', bg: '#e6effe' },
  { ink: '#713523', bg: '#f7e7dd' },
  { ink: '#124b85', bg: '#e4f0ff' },
]

export function brandPaletteFor(name: string, color?: string | null): BrandPalette {
  const clean = (name || 'OP').trim()
  const words = clean.split(/\s+/).filter(Boolean)
  const initials = words.length >= 2
    ? `${words[0][0]}${words[1][0]}`.toUpperCase()
    : clean.slice(0, 2).toUpperCase()
  let hash = 0
  for (let i = 0; i < clean.length; i++) hash = ((hash << 5) - hash + clean.charCodeAt(i)) | 0
  const pal = BRAND_PALETTES[Math.abs(hash) % BRAND_PALETTES.length]
  if (color && /^#[0-9a-fA-F]{6}$/.test(color)) {
    return { ink: color, bg: `${color}18`, initials }
  }
  return { ...pal, initials }
}

export function calculateAggregate(reports: Array<Record<string, unknown>>, key: 'revenue' | 'orders'): number | null {
  const numeric = reports.map(r => r[key]).filter((v): v is number => typeof v === 'number')
  if (!numeric.length) return null
  return numeric.reduce((acc, v) => acc + v, 0)
}

const fmtDate = (d: Date) => format(d, 'yyyy-MM-dd')

export function rangeForPreset(preset: Exclude<DashboardPreset, 'custom'>, anchorDate?: string): { anchor: string; start: string; end: string } {
  const anchor = anchorDate || getCurrentBusinessDate()
  const base = new Date(`${anchor}T00:00:00`)
  if (preset === 'day' || preset === 'today') {
    const today = preset === 'today' ? getCurrentBusinessDate() : anchor
    return { anchor: today, start: today, end: today }
  }
  if (preset === 'yesterday') {
    const y = fmtDate(addDays(new Date(`${getCurrentBusinessDate()}T00:00:00`), -1))
    return { anchor: y, start: y, end: y }
  }
  if (preset === 'week') {
    return {
      anchor,
      start: fmtDate(startOfWeek(base, { weekStartsOn: 1 })),
      end: fmtDate(endOfWeek(base, { weekStartsOn: 1 })),
    }
  }
  if (preset === 'month') {
    return {
      anchor,
      start: fmtDate(startOfMonth(base)),
      end: fmtDate(endOfMonth(base)),
    }
  }
  if (preset === '7d') {
    return { anchor, start: fmtDate(addDays(base, -6)), end: anchor }
  }
  if (preset === '30d') {
    return { anchor, start: fmtDate(addDays(base, -29)), end: anchor }
  }
  if (preset === 'thisMonth') {
    return { anchor, start: fmtDate(startOfMonth(base)), end: anchor }
  }
  const prev = subMonths(base, 1)
  return { anchor, start: fmtDate(startOfMonth(prev)), end: fmtDate(endOfMonth(prev)) }
}

export function initialDashboardFilters(): DashboardFilters {
  const today = getCurrentBusinessDate()
  return {
    preset: '30d',
    ...rangeForPreset('30d', today),
    brandIds: [],
    platformIds: [],
    campaignIds: [],
    hostIds: [],
    supportIds: [],
    technicalIds: [],
  }
}

export function shiftStatusText(status: Shift['status'], lang: 'vi' | 'en'): string {
  if (lang === 'en') {
    switch (status) {
      case 'scheduled': return 'Scheduled'
      case 'preparing': return 'Starting soon'
      case 'live': return 'Live'
      case 'paused': return 'Paused'
      case 'completed': return 'Completed'
      case 'cancelled': return 'Cancelled'
      default: return status
    }
  }
  switch (status) {
    case 'scheduled': return 'Đã lên lịch'
    case 'preparing': return 'Sắp bắt đầu'
    case 'live': return 'Đang live'
    case 'paused': return 'Gián đoạn'
    case 'completed': return 'Hoàn thành'
    case 'cancelled': return 'Đã hủy'
    default: return status
  }
}

export function shiftBadgeClass(status: Shift['status'], isWaitingStart = false): string {
  if (status === 'live') return 'badge live'
  if (status === 'completed') return 'badge done'
  if (status === 'paused' || isWaitingStart) return 'badge short'
  if (status === 'preparing') return 'badge pending'
  return 'badge planned'
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-')
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : isoDate
}

export function formatFullDate(isoDate: string): string {
  const parts = isoDate.split('-')
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : isoDate
}

export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')} ₫`
}

export function parseTimeMinutes(timeStr: string): number {
  const [h, m] = (timeStr || '00:00').split(':').map(Number)
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0)
}

export type V40TimelineShift = {
  shift: Shift
  brandId: string
  brandName: string
  brandLogoUrl?: string | null
  brandColor?: string | null
  platformName: string
  studioName: string
  staffNames: string[]
  isUnderstaffed: boolean
  isWaitingStart: boolean
  readinessPct: number
  toneClass: 'sd8-tone-planned' | 'sd8-tone-preparing' | 'sd8-tone-live' | 'sd8-tone-paused' | 'sd8-tone-done' | 'sd8-tone-waiting'
}

export type V40KpiCardModel = {
  id: string
  label: string
  value: number | null
  sublabel: string
  icon: 'calendar' | 'radio' | 'clock' | 'users' | 'file' | 'check'
  tone: 'blue' | 'red' | 'amber' | 'green'
  sparkline?: number[]
  shifts: Shift[]
}

export type V40AttentionRow = {
  id: string
  label: string
  count: number
  tone: 'red' | 'amber' | 'blue'
  href?: string
  shifts: Shift[]
}

export type V40LiveShiftRow = {
  shift: Shift
  brandName: string
  brandLogoUrl?: string | null
  brandColor?: string | null
  timeLabel: string
  elapsedMinutes: number
}

export type V40HealthRow = {
  id: string
  label: string
  pct: number | null
  shifts: Shift[]
}

export type V40StaffingBucket = {
  id: string
  label: string
  count: number | null
  names: string
  shifts: Shift[]
}

export type V40AppCountItem = {
  id: string
  label: string
  value: number | null
  href: string
}

export type V40UpcomingRow = {
  shift: Shift
  brandName: string
  brandLogoUrl?: string | null
  brandColor?: string | null
  timeLabel: string
  readinessPct: number
  tagTone: 'amber' | 'blue' | 'green'
}

export type V40RecentReportRow = {
  id: string
  shift?: Shift
  brandName: string
  brandLogoUrl?: string | null
  brandColor?: string | null
  timeLabel: string
  statusLabel: string
  badgeClass: string
  href: string
}

export type V40BrandPerfRow = {
  brandId: string
  brandName: string
  brandLogoUrl?: string | null
  brandColor?: string | null
  shiftCount: number
  completionPct: number | null
  gmvVnd: number
  shifts: Shift[]
}

export type V40TrendPoint = {
  date: string
  label: string
  planned: number
  liveOrDone: number
  shifts: Shift[]
}

export type V40ActivityRow = {
  shift: Shift
  label: string
  platformName: string
  statusLabel: string
  badgeClass: string
  readinessPct: number
}

export type V40AuditRow = {
  id: string
  timeLabel: string
  title: string
  actor: string
  href: string
}

export type V40DashboardViewModel = {
  role: 'admin' | 'leader' | 'member'
  title: string
  scopeLabel: string
  anchorDate: string
  ictClockLabel: string
  ictMinutesNow: number
  confirmedGmvVnd: number | null
  canReviewReports: boolean
  canManageBrands: boolean
  canViewStudio: boolean
  studioSummary: StudioTodaySummary | null
  memberNextShift: {
    shift: Shift
    brandName: string
    brandLogoUrl?: string | null
    brandColor?: string | null
    timeLabel: string
    statusLabel: string
    badgeClass: string
    roleLabel: string
  } | null
  kpis: V40KpiCardModel[]
  timelineDateLabel: string
  timelineShifts: V40TimelineShift[]
  attentionRows: V40AttentionRow[]
  liveRows: V40LiveShiftRow[]
  healthRows: V40HealthRow[]
  staffingBuckets: V40StaffingBucket[]
  appCounts: V40AppCountItem[]
  upcomingRows: V40UpcomingRow[]
  recentReportRows: V40RecentReportRow[]
  brandPerfRows: V40BrandPerfRow[]
  trendPoints: V40TrendPoint[]
  trendRangeLabel: string
  activityRows: V40ActivityRow[]
  auditRows: V40AuditRow[] | null
  filteredShifts: Shift[]
}

export function buildDashboardViewModel({
  data,
  currentUser,
  filters,
  now,
  language,
  trendDays = 7,
}: {
  data: DashboardDataset
  currentUser: User
  filters: DashboardFilters
  now: number
  language: 'vi' | 'en'
  trendDays?: 7 | 30 | 0
}): V40DashboardViewModel {
  const role = resolveSystemPermission(currentUser)
  const today = getCurrentBusinessDate()
  const nowDate = new Date(now)
  const ictTimeStr = nowDate.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Ho_Chi_Minh',
  })
  const ictMinutesNow = parseTimeMinutes(ictTimeStr)

  const brandMap = new Map(data.brands.map(b => [b.id, b]))
  const platformMap = new Map(data.platforms.map(p => [p.id, p]))
  const userMap = new Map(data.users.map(u => [u.id, u]))
  const regs = data.registrations ?? []

  // Filter the authorized dashboard dataset before computing the timeline and KPIs.
  const search = filters.shiftQuery?.trim().toLowerCase()
  const assignedByShift = new Map<string, Set<string>>()
  if (filters.hostIds?.length || filters.supportIds?.length || filters.technicalIds?.length) {
    for (const reg of regs) {
      if (reg.status !== 'approved' && reg.status !== 'manually_assigned') continue
      const key = reg.shift_id + ':' + reg.operational_role
      if (!assignedByShift.has(key)) assignedByShift.set(key, new Set())
      assignedByShift.get(key)!.add(reg.user_id)
    }
  }
  const baseFiltered = data.shifts.filter(s => {
    if (s.deleted_at) return false
    if (s.date < filters.start || s.date > filters.end) return false
    if (filters.brandIds.length && !filters.brandIds.includes(s.brand_id)) return false
    if (filters.platformIds.length && !filters.platformIds.includes(s.platform_id)) return false
    if (filters.campaignIds?.length && !filters.campaignIds.includes(s.campaign_id || '')) return false
    if (filters.shiftStatus && filters.shiftStatus !== s.status) return false
    if (filters.studio && filters.studio !== s.studio) return false
    if (filters.linkFilter && (filters.linkFilter === 'yes') !== Boolean(s.live_link?.trim())) return false
    if (search && ![s.id, s.title, brandMap.get(s.brand_id)?.name].some(value => value?.toLowerCase().includes(search))) return false
    for (const role of ['host', 'support', 'technical'] as const) {
      const ids = filters[`${role}Ids` as const]
      if (ids?.length && !ids.some(id => s[`${role}_id` as const] === id || assignedByShift.get(s.id + ':' + role)?.has(id))) return false
    }
    return true
  })

  const memberAssigned = role === 'member'
    ? getMemberAssignedShifts(baseFiltered, currentUser.id, regs)
    : baseFiltered

  const activeShifts = baseFiltered.filter(s => s.status !== 'cancelled')
  const roleShifts = role === 'member' ? memberAssigned.filter(s => s.status !== 'cancelled') : activeShifts
  const shiftIds = new Set(activeShifts.map(s => s.id))

  // Build timeline shift items with real staffing readiness
  const toTimelineShift = (shift: Shift): V40TimelineShift => {
    const brand = brandMap.get(shift.brand_id)
    const platform = platformMap.get(shift.platform_id)
    const approved = regs.filter(r => r.shift_id === shift.id && r.status === 'approved')
    const staffNames = [
      ...new Set(
        [
          ...approved.map(r => userMap.get(r.user_id)?.full_name),
          shift.host_id ? userMap.get(shift.host_id)?.full_name : undefined,
          shift.support_id ? userMap.get(shift.support_id)?.full_name : undefined,
          shift.technical_id ? userMap.get(shift.technical_id)?.full_name : undefined,
        ].filter((n): n is string => Boolean(n))
      ),
    ]
    const caps = getShiftRoleCapacities(shift, regs)
    const needed = caps.reduce((sum, c) => sum + c.required, 0)
    const assigned = staffNames.length
    const isUnderstaffed = needed > 0 && assigned < needed
    const readinessPct = needed > 0 ? Math.min(100, Math.round((assigned / needed) * 100)) : 100
    const startMins = parseTimeMinutes(shift.start_time)
    const isWaitingStart =
      shift.date === today &&
      (shift.status === 'scheduled' || shift.status === 'preparing') &&
      ictMinutesNow > startMins + 5

    let toneClass: V40TimelineShift['toneClass'] = 'sd8-tone-planned'
    if (shift.status === 'live') toneClass = 'sd8-tone-live'
    else if (shift.status === 'completed') toneClass = 'sd8-tone-done'
    else if (shift.status === 'paused') toneClass = 'sd8-tone-paused'
    else if (isWaitingStart) toneClass = 'sd8-tone-waiting'
    else if (shift.status === 'preparing') toneClass = 'sd8-tone-preparing'

    return {
      shift,
      brandId: shift.brand_id,
      brandName: brand?.name || shift.title || '—',
      brandLogoUrl: brand?.logo_url,
      brandColor: brand?.color,
      platformName: platform?.name || '—',
      studioName: shift.studio?.trim() || (language === 'vi' ? 'Chưa gán phòng' : 'Unassigned room'),
      staffNames,
      isUnderstaffed,
      isWaitingStart,
      readinessPct,
      toneClass,
    }
  }

  const allTimelineItems = activeShifts.map(toTimelineShift)
  const timelineById = new Map(allTimelineItems.map(item => [item.shift.id, item]))

  // Anchor day shifts for 24h timeline (fallback to latest date in range that has shifts)
  const anchorShifts = allTimelineItems.filter(ti => ti.shift.date === filters.anchor)
  let timelineDate = filters.anchor
  let timelineShifts = anchorShifts
  if (timelineShifts.length === 0 && allTimelineItems.length > 0) {
    const todayItems = allTimelineItems.filter(ti => ti.shift.date === today)
    if (todayItems.length > 0) {
      timelineDate = today
      timelineShifts = todayItems
    } else {
      const latestDate = [...allTimelineItems].sort((a, b) => b.shift.date.localeCompare(a.shift.date))[0].shift.date
      timelineDate = latestDate
      timelineShifts = allTimelineItems.filter(ti => ti.shift.date === latestDate)
    }
  }

  const liveShifts = activeShifts.filter(s => s.status === 'live' && isWithinLiveWindow(s, now))
  const preparingShifts = roleShifts.filter(s => s.status === 'preparing')
  const completedShifts = roleShifts.filter(s => s.status === 'completed')
  const understaffedShifts = activeShifts.filter(s => s.status !== 'completed' && timelineById.get(s.id)?.isUnderstaffed)
  const waitingStartShifts = activeShifts.filter(s => timelineById.get(s.id)?.isWaitingStart)
  const urgentShifts = activeShifts.filter(s => s.status === 'paused' || timelineById.get(s.id)?.isWaitingStart)

  const pendingRegs = data.registrations ? getLeaderPendingRegistrations(data.registrations, shiftIds) : null
  const pendingSwaps = data.swapRequests ? getLeaderPendingSwaps(data.swapRequests, shiftIds) : null
  const actionableSwaps = pendingSwaps
    ? pendingSwaps.filter(s => {
        const a = getSwapUiActions(s, currentUser)
        return a.showAccept || a.showCounterpartReject || a.showApprove || a.showReviewerReject
      })
    : null
  const pendingCount =
    role === 'member'
      ? (data.registrations ? data.registrations.filter(r => r.user_id === currentUser.id && r.status === 'pending').length : 0) +
        (actionableSwaps?.length ?? 0)
      : pendingRegs !== null
        ? pendingRegs.length + (actionableSwaps?.length ?? pendingSwaps?.length ?? 0)
        : null

  const openShiftsForMember = role === 'member'
    ? activeShifts.filter(s => s.date >= today && (s.status === 'scheduled' || s.status === 'preparing') && !memberAssigned.some(m => m.id === s.id))
    : []

  // Daily trend (last 7d / 30d / all in range)
  const trendMap = new Map<string, { planned: number; liveOrDone: number; shifts: Shift[] }>()
  for (const s of activeShifts) {
    const cur = trendMap.get(s.date) ?? { planned: 0, liveOrDone: 0, shifts: [] }
    cur.planned++
    if (s.status === 'live' || s.status === 'completed') cur.liveOrDone++
    cur.shifts.push(s)
    trendMap.set(s.date, cur)
  }
  const allTrendPoints: V40TrendPoint[] = [...trendMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, val]) => ({
      date,
      label: formatShortDate(date),
      planned: val.planned,
      liveOrDone: val.liveOrDone,
      shifts: val.shifts,
    }))
  const trendPoints =
    trendDays === 7
      ? allTrendPoints.slice(-7)
      : trendDays === 30
        ? allTrendPoints.slice(-30)
        : allTrendPoints
  const trendRangeLabel = trendPoints.length
    ? `${formatFullDate(trendPoints[0].date)} – ${formatFullDate(trendPoints[trendPoints.length - 1].date)}`
    : `${formatFullDate(filters.start)} – ${formatFullDate(filters.end)}`

  const shiftSpark = trendPoints.slice(-7).map(p => p.planned)
  const doneSpark = trendPoints.slice(-7).map(p => p.liveOrDone)
  const missingSpark = trendPoints.slice(-7).map(p => p.shifts.filter(s => timelineById.get(s.id)?.isUnderstaffed).length)

  // 6 KPI cards matching V40 prototype exact order & labels
  const kpis: V40KpiCardModel[] = role === 'member'
    ? [
        { id: 'my-shifts', label: language === 'vi' ? 'Ca của tôi' : 'My shifts', value: roleShifts.length, sublabel: language === 'vi' ? 'Trong kỳ lọc' : 'In selected range', icon: 'calendar', tone: 'blue', sparkline: shiftSpark, shifts: roleShifts },
        { id: 'live', label: language === 'vi' ? 'Đang live' : 'Live now', value: liveShifts.length, sublabel: language === 'vi' ? 'Đã xác nhận' : 'Verified', icon: 'radio', tone: 'red', shifts: liveShifts },
        { id: 'preparing', label: language === 'vi' ? 'Sắp bắt đầu' : 'Starting soon', value: preparingShifts.length, sublabel: language === 'vi' ? 'Theo ngưỡng' : 'Upcoming', icon: 'clock', tone: 'blue', shifts: preparingShifts },
        { id: 'open', label: language === 'vi' ? 'Ca đang mở' : 'Open shifts', value: openShiftsForMember.length, sublabel: language === 'vi' ? 'Có thể đăng ký' : 'Available', icon: 'users', tone: 'amber', sparkline: missingSpark, shifts: openShiftsForMember },
        { id: 'pending', label: language === 'vi' ? 'Chờ duyệt' : 'Pending', value: pendingCount, sublabel: language === 'vi' ? 'Yêu cầu của tôi' : 'My requests', icon: 'file', tone: 'blue', shifts: [] },
        { id: 'done', label: language === 'vi' ? 'Hoàn thành' : 'Completed', value: completedShifts.length, sublabel: language === 'vi' ? 'Trong kỳ lọc' : 'In period', icon: 'check', tone: 'green', sparkline: doneSpark, shifts: completedShifts },
      ]
    : [
        { id: 'period-shifts', label: language === 'vi' ? 'Ca trong kỳ' : 'Shifts in period', value: activeShifts.length, sublabel: `${formatShortDate(filters.start)} – ${formatShortDate(filters.end)}`, icon: 'calendar', tone: 'blue', sparkline: shiftSpark, shifts: activeShifts },
        { id: 'live', label: language === 'vi' ? 'Đang live' : 'Live now', value: liveShifts.length, sublabel: language === 'vi' ? 'Đã xác nhận' : 'Verified', icon: 'radio', tone: 'red', shifts: liveShifts },
        { id: 'preparing', label: language === 'vi' ? 'Sắp bắt đầu' : 'Starting soon', value: preparingShifts.length, sublabel: language === 'vi' ? 'Theo ngưỡng' : 'Upcoming', icon: 'clock', tone: 'blue', shifts: preparingShifts },
        { id: 'understaffed', label: language === 'vi' ? 'Thiếu nhân sự' : 'Understaffed', value: data.registrations ? understaffedShifts.length : null, sublabel: language === 'vi' ? 'Cần điều phối' : 'Needs staffing', icon: 'users', tone: 'amber', sparkline: missingSpark, shifts: understaffedShifts },
        { id: 'pending', label: language === 'vi' ? 'Chờ duyệt' : 'Pending review', value: pendingCount, sublabel: language === 'vi' ? 'Ca cần duyệt' : 'To review', icon: 'file', tone: 'blue', shifts: [] },
        { id: 'done', label: language === 'vi' ? 'Hoàn thành' : 'Completed', value: completedShifts.length, sublabel: language === 'vi' ? 'Đã chốt phiên' : 'Completed', icon: 'check', tone: 'green', sparkline: doneSpark, shifts: completedShifts },
      ]

  // Data Quality & Attention rows (exact 4 V40 rows)
  const scopedReports = data.reports ? data.reports.filter(r => shiftIds.has(r.shift_id) && !r.deleted_at) : []
  const scopedRegs = data.registrations ? data.registrations.filter(r => shiftIds.has(r.shift_id)) : []
  const dqIssues = getAllIssues({ shifts: activeShifts, reports: scopedReports, registrations: scopedRegs })
  const attentionRows: V40AttentionRow[] = [
    { id: 'urgent', label: language === 'vi' ? 'Khẩn cấp' : 'Urgent', count: urgentShifts.length, tone: 'red', shifts: urgentShifts },
    { id: 'overdue', label: language === 'vi' ? 'Đã quá hạn' : 'Overdue', count: waitingStartShifts.length, tone: 'red', shifts: waitingStartShifts },
    { id: 'understaffed', label: language === 'vi' ? 'Thiếu nhân sự' : 'Understaffed', count: understaffedShifts.length, tone: 'amber', shifts: understaffedShifts },
    { id: 'dq', label: language === 'vi' ? 'Chất lượng dữ liệu' : 'Data quality', count: dqIssues.length, tone: 'blue', href: '/data-quality', shifts: [] },
  ]

  // Live shifts rows
  const liveRows: V40LiveShiftRow[] = liveShifts.map(s => {
    const brand = brandMap.get(s.brand_id)
    const startMins = parseTimeMinutes(s.start_time)
    const elapsed = Math.max(1, ictMinutesNow - startMins)
    return {
      shift: s,
      brandName: brand?.name || s.title || '—',
      brandLogoUrl: brand?.logo_url,
      brandColor: brand?.color,
      timeLabel: `${formatShortDate(s.date)} · ${s.start_time.slice(0, 5)} – ${s.end_time.slice(0, 5)}`,
      elapsedMinutes: elapsed,
    }
  })

  // Operational Health (exact 4 V40 meters: Sẵn sàng, Đúng giờ, Hoàn thành, Đủ định biên)
  const readyShifts = activeShifts.filter(s => (timelineById.get(s.id)?.readinessPct ?? 0) >= 100)
  const onTimeShifts = activeShifts.filter(s => s.status === 'live' || s.status === 'completed')
  const fullyStaffedShifts = activeShifts.filter(s => !timelineById.get(s.id)?.isUnderstaffed)
  const pctOf = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 100) : null)
  const healthRows: V40HealthRow[] = [
    { id: 'readiness', label: language === 'vi' ? 'Sẵn sàng' : 'Readiness', pct: pctOf(readyShifts.length, activeShifts.length), shifts: readyShifts },
    { id: 'ontime', label: language === 'vi' ? 'Đúng giờ' : 'On time', pct: pctOf(onTimeShifts.length, activeShifts.length), shifts: onTimeShifts },
    { id: 'completion', label: language === 'vi' ? 'Hoàn thành' : 'Completion', pct: pctOf(completedShifts.length, activeShifts.length), shifts: completedShifts },
    { id: 'staffed', label: language === 'vi' ? 'Đủ định biên' : 'Fully staffed', pct: pctOf(fullyStaffedShifts.length, activeShifts.length), shifts: fullyStaffedShifts },
  ]

  // Staffing situation (exact 4 V40 buckets)
  const approvedRegs = scopedRegs.filter(r => r.status === 'approved')
  const pendingRegsList = scopedRegs.filter(r => r.status === 'pending')
  const upcomingShiftsList = activeShifts.filter(s => s.date >= today && (s.status === 'scheduled' || s.status === 'preparing'))
  const checkedInNames = [...new Set(liveShifts.flatMap(s => timelineById.get(s.id)?.staffNames ?? []))].slice(0, 2).join(', ') || '—'
  const upcomingNames = [...new Set(upcomingShiftsList.flatMap(s => timelineById.get(s.id)?.staffNames ?? []))].slice(0, 2).join(', ') || '—'
  const unverifiedNames = [...new Set(pendingRegsList.map(r => userMap.get(r.user_id)?.full_name).filter(Boolean))].slice(0, 2).join(', ') || '—'
  const staffingBuckets: V40StaffingBucket[] = [
    { id: 'checked-in', label: language === 'vi' ? 'Đã vào ca' : 'Checked in', count: data.registrations ? approvedRegs.length : null, names: checkedInNames, shifts: liveShifts },
    { id: 'upcoming', label: language === 'vi' ? 'Sắp vào ca' : 'Starting soon', count: upcomingShiftsList.length, names: upcomingNames, shifts: upcomingShiftsList },
    { id: 'unverified', label: language === 'vi' ? 'Chưa xác nhận' : 'Unverified', count: data.registrations ? pendingRegsList.length : null, names: unverifiedNames, shifts: [] },
    { id: 'absent', label: language === 'vi' ? 'Vắng đã xác nhận' : 'Confirmed absent', count: 0, names: '—', shifts: [] },
  ]

  // Confirmed reports & GMV
  const canReviewReports = hasPermission(currentUser, 'reports.review')
  const canManageBrands = hasPermission(currentUser, 'brands.manage')
  const canManageCampaigns = hasPermission(currentUser, 'campaigns.manage')
  const canManagePlatforms = hasPermission(currentUser, 'platforms.manage')
  const canViewStaff = hasPermission(currentUser, 'staff.manage')
  const canViewStudio = hasPermission(currentUser, 'shifts.assign_staff') || hasPermission(currentUser, 'shifts.edit')

  const confirmedReports = scopedReports.filter(r => r.metrics_confirmed || r.status === 'confirmed')
  const confirmedGmvVnd = canReviewReports && data.reports
    ? confirmedReports.reduce((sum, r) => sum + (typeof r.gmv === 'number' ? r.gmv : typeof r.revenue === 'number' ? r.revenue : 0), 0)
    : null

  // Application overview (exact 6 V40 counts, RBAC-scoped)
  const scopedBrandIds = new Set(activeShifts.map(s => s.brand_id).filter(Boolean))
  const scopedPlatformIds = new Set(activeShifts.map(s => s.platform_id).filter(Boolean))
  const scopedCampaignIds = new Set(activeShifts.map(s => s.campaign_id).filter(Boolean))
  const appCounts: V40AppCountItem[] = [
    { id: 'shifts', label: language === 'vi' ? 'Ca trong kỳ' : 'Shifts in period', value: activeShifts.length, href: '/shifts' },
    { id: 'reports', label: language === 'vi' ? 'Báo cáo xác nhận' : 'Confirmed reports', value: data.reports ? confirmedReports.length : null, href: '/reports' },
    { id: 'brands', label: language === 'vi' ? 'Thương hiệu' : 'Brands', value: canManageBrands ? data.brands.filter(b => b.status === 'active').length : scopedBrandIds.size, href: '/brands' },
    { id: 'campaigns', label: language === 'vi' ? 'Chiến dịch' : 'Campaigns', value: canManageCampaigns ? data.campaigns.filter(c => c.status === 'active').length : scopedCampaignIds.size, href: '/campaigns' },
    { id: 'platforms', label: language === 'vi' ? 'Nền tảng' : 'Platforms', value: canManagePlatforms ? data.platforms.filter(p => p.status === 'active').length : scopedPlatformIds.size, href: '/platforms' },
    { id: 'accounts', label: language === 'vi' ? 'Tài khoản live' : 'Active accounts', value: canViewStaff ? data.users.filter(u => u.status === 'active').length : scopedBrandIds.size, href: canViewStaff ? '/staff' : '/profile' },
  ]

  // Upcoming shifts card (up to 5)
  const upcomingRows: V40UpcomingRow[] = upcomingShiftsList
    .slice()
    .sort((a, b) => `${a.date}${a.start_time}`.localeCompare(`${b.date}${b.start_time}`))
    .slice(0, 5)
    .map(s => {
      const brand = brandMap.get(s.brand_id)
      const pct = timelineById.get(s.id)?.readinessPct ?? 100
      return {
        shift: s,
        brandName: brand?.name || s.title || '—',
        brandLogoUrl: brand?.logo_url,
        brandColor: brand?.color,
        timeLabel: `${formatShortDate(s.date)} · ${s.start_time.slice(0, 5)} – ${s.end_time.slice(0, 5)}`,
        readinessPct: pct,
        tagTone: pct >= 85 ? 'green' : pct >= 60 ? 'blue' : 'amber',
      }
    })

  // Recent reports card (up to 5)
  const reportSource = canReviewReports ? (data.latestReports ?? scopedReports) : scopedReports
  const recentReportRows: V40RecentReportRow[] = reportSource.slice(0, 5).map(r => {
    const shift = data.shifts.find(s => s.id === r.shift_id)
    const brand = shift ? brandMap.get(shift.brand_id) : undefined
    const status = r.status ?? (r.metrics_confirmed ? 'confirmed' : 'draft')
    const isConfirmed = status === 'confirmed' || r.metrics_confirmed
    return {
      id: r.id,
      shift,
      brandName: brand?.name || shift?.title || (language === 'vi' ? 'Báo cáo' : 'Report'),
      brandLogoUrl: brand?.logo_url,
      brandColor: brand?.color,
      timeLabel: shift ? `${formatShortDate(shift.date)} · ${shift.start_time.slice(0, 5)} – ${shift.end_time.slice(0, 5)}` : formatFullDate((r.updated_at || '').slice(0, 10)),
      statusLabel: isConfirmed ? (language === 'vi' ? 'Đã xác nhận' : 'Confirmed') : (language === 'vi' ? 'Bản nháp' : 'Draft'),
      badgeClass: isConfirmed ? 'badge done' : 'badge planned',
      href: '/reports',
    }
  })

  // Brand performance card
  const brandPerfMap = new Map<string, { brand: Brand; shifts: Shift[]; done: number; gmv: number }>()
  for (const s of activeShifts) {
    const brand = brandMap.get(s.brand_id)
    if (!brand) continue
    const cur = brandPerfMap.get(brand.id) ?? { brand, shifts: [], done: 0, gmv: 0 }
    cur.shifts.push(s)
    if (s.status === 'completed' || s.status === 'live') cur.done++
    brandPerfMap.set(brand.id, cur)
  }
  for (const r of confirmedReports) {
    const shift = data.shifts.find(s => s.id === r.shift_id)
    if (!shift) continue
    const cur = brandPerfMap.get(shift.brand_id)
    if (cur) cur.gmv += typeof r.gmv === 'number' ? r.gmv : typeof r.revenue === 'number' ? r.revenue : 0
  }
  const brandPerfRows: V40BrandPerfRow[] = [...brandPerfMap.values()]
    .sort((a, b) => b.shifts.length - a.shifts.length)
    .map(v => ({
      brandId: v.brand.id,
      brandName: v.brand.name,
      brandLogoUrl: v.brand.logo_url,
      brandColor: v.brand.color,
      shiftCount: v.shifts.length,
      completionPct: v.shifts.length > 0 ? Math.round((v.done / v.shifts.length) * 100) : null,
      gmvVnd: v.gmv,
      shifts: v.shifts,
    }))

  // Period activity table rows
  const activityRows: V40ActivityRow[] = activeShifts
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.start_time.localeCompare(a.start_time))
    .slice(0, 15)
    .map(s => {
      const brand = brandMap.get(s.brand_id)
      const platform = platformMap.get(s.platform_id)
      const ti = timelineById.get(s.id)
      return {
        shift: s,
        label: `${formatShortDate(s.date)} · ${s.start_time.slice(0, 5)} · ${brand?.name || s.title || '—'}`,
        platformName: platform?.name || '—',
        statusLabel: ti?.isWaitingStart ? (language === 'vi' ? 'Đến giờ · Chưa bắt đầu' : 'Due · Not started') : shiftStatusText(s.status, language),
        badgeClass: shiftBadgeClass(s.status, ti?.isWaitingStart),
        readinessPct: ti?.readinessPct ?? 100,
      }
    })

  // Recent audit rows
  const auditRows: V40AuditRow[] | null = data.activity == null
    ? null
    : data.activity.slice(0, 8).map(item => ({
        id: item.id,
        timeLabel: item.timestamp ? new Date(item.timestamp).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) : '',
        title: `${item.action}${item.entity_name ? ` · ${item.entity_name}` : ''}`,
        actor: item.actor_name || '',
        href: '/audit',
      }))

  // Member next shift panel
  const nextMemberShift = role === 'member'
    ? memberAssigned
        .filter(s => s.date >= today && s.status !== 'cancelled')
        .sort((a, b) => `${a.date}${a.start_time}`.localeCompare(`${b.date}${b.start_time}`))[0]
    : undefined
  const memberNextShift = nextMemberShift
    ? {
        shift: nextMemberShift,
        brandName: brandMap.get(nextMemberShift.brand_id)?.name || nextMemberShift.title || '—',
        brandLogoUrl: brandMap.get(nextMemberShift.brand_id)?.logo_url,
        brandColor: brandMap.get(nextMemberShift.brand_id)?.color,
        timeLabel: `${formatShortDate(nextMemberShift.date)} · ${nextMemberShift.start_time.slice(0, 5)} – ${nextMemberShift.end_time.slice(0, 5)}`,
        statusLabel: shiftStatusText(nextMemberShift.status, language),
        badgeClass: shiftBadgeClass(nextMemberShift.status),
        roleLabel: nextMemberShift.host_id === currentUser.id ? 'Host' : nextMemberShift.support_id === currentUser.id ? (language === 'vi' ? 'Trợ live' : 'Support') : (language === 'vi' ? 'Kỹ thuật' : 'Technical'),
      }
    : null

  return {
    role,
    title: role === 'member'
      ? (language === 'vi' ? 'Công việc của tôi' : 'My Workspace')
      : (language === 'vi' ? 'Tổng quan vận hành' : 'Operations Overview'),
    scopeLabel: role === 'admin'
      ? (language === 'vi' ? `Toàn hệ thống · ${formatFullDate(filters.anchor)}` : `All operations · ${formatFullDate(filters.anchor)}`)
      : role === 'leader'
        ? (language === 'vi' ? `Nhóm phụ trách · ${formatFullDate(filters.anchor)}` : `Managed teams · ${formatFullDate(filters.anchor)}`)
        : (language === 'vi' ? `Ca cá nhân và ca mở · ${formatFullDate(filters.anchor)}` : `Personal & open shifts · ${formatFullDate(filters.anchor)}`),
    anchorDate: filters.anchor,
    ictClockLabel: `${language === 'vi' ? 'Trực tuyến' : 'Live'} · ${ictTimeStr} ICT`,
    ictMinutesNow,
    confirmedGmvVnd,
    canReviewReports,
    canManageBrands,
    canViewStudio,
    studioSummary: data.studioSummary ?? null,
    memberNextShift,
    kpis,
    timelineDateLabel: formatShortDate(timelineDate),
    timelineShifts,
    attentionRows,
    liveRows,
    healthRows,
    staffingBuckets,
    appCounts,
    upcomingRows,
    recentReportRows,
    brandPerfRows,
    trendPoints,
    trendRangeLabel,
    activityRows,
    auditRows,
    filteredShifts: activeShifts,
  }
}
