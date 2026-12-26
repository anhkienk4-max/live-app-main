'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import type { V40Shift } from '@/lib/v40-frontend/contracts'
import { useV40Query, useV40Shell, useV40Toast } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import {
  addV40Days,
  V40_AS_OF_MINUTES,
  V40_DEMO_DAY,
} from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon, type V40SvgName } from '@/lib/v40-frontend/icons'
import {
  V40BrandMark,
  V40Dialog,
  V40Empty,
  V40MainFrame,
  V40ShiftDetailModal,
  V40ShiftFormModal,
  V40StatusBadge,
  V40XCard,
} from '../common/V40Primitives'
import {
  buildV40DayEntries,
  formatDateVn,
  formatDayMonthVn,
  formatMinutesHm,
  formatTimeRangeVn,
  formatVnd,
  isShiftMissingStaff,
  layoutV40WeekUnits,
  type V40DayEntry,
} from '@/lib/v40-frontend/view-models/shiftViewModels'

type HomeRange = 'day' | 'week' | 'month' | 'table'
type HomeZoneKey = 'plan' | 'health' | 'totals' | 'recent' | 'trend' | 'activity'
type TimelineAxis = 'brand' | 'person' | 'studio' | 'platform'
type V26Tab = '' | 'outlook' | 'priority' | 'brief'

const DEFAULT_ORDER: HomeZoneKey[] = ['plan', 'health', 'totals', 'recent', 'trend', 'activity']

const QUICK_NAVS: Array<{ labelVi: string; labelEn: string; icon: V40SvgName; href: string }> = [
  { labelVi: 'Ca trực', labelEn: 'Shifts', icon: 'users', href: '/shifts' },
  { labelVi: 'Lịch', labelEn: 'Calendar', icon: 'calendar', href: '/calendar' },
  { labelVi: 'Ca đang mở', labelEn: 'Open Shifts', icon: 'clock', href: '/calendar?tab=open' },
  { labelVi: 'Lịch trình của tôi', labelEn: 'My Schedule', icon: 'calendar', href: '/calendar?tab=mine' },
  { labelVi: 'Chấm công', labelEn: 'Attendance', icon: 'check', href: '/calendar?tab=attendance' },
  { labelVi: 'Đổi ca', labelEn: 'Swaps', icon: 'swap', href: '/swaps' },
  { labelVi: 'Thông báo', labelEn: 'Notifications', icon: 'bell', href: '/notifications' },
  { labelVi: 'Hồ sơ', labelEn: 'Profile', icon: 'person', href: '/profile' },
  { labelVi: 'Cài đặt', labelEn: 'Settings', icon: 'settings', href: '/settings' },
  { labelVi: 'Điều phối ca', labelEn: 'Staffing', icon: 'users', href: '/staffing' },
]

type HtmlTimelineState = 'planned' | 'preparing' | 'live' | 'paused' | 'done' | 'waiting' | 'missed' | 'cancelled'

const TIMELINE_LEGEND_ORDER: HtmlTimelineState[] = [
  'planned',
  'preparing',
  'live',
  'paused',
  'done',
  'waiting',
  'missed',
  'cancelled',
]

const TIMELINE_LIVE_NAMES_VI: Record<HtmlTimelineState, string> = {
  planned: 'Đã lên lịch',
  preparing: 'Sắp bắt đầu',
  live: 'Đang live',
  paused: 'Gián đoạn',
  done: 'Hoàn thành',
  waiting: 'Đến giờ · Chưa bắt đầu',
  missed: 'Quá giờ · Chưa xác nhận',
  cancelled: 'Đã hủy',
}

const TIMELINE_LIVE_NAMES_EN: Record<HtmlTimelineState, string> = {
  planned: 'Scheduled',
  preparing: 'Starting soon',
  live: 'Live now',
  paused: 'Paused',
  done: 'Completed',
  waiting: 'Due · Not started',
  missed: 'Overdue · Unconfirmed',
  cancelled: 'Cancelled',
}

function resolveTimelineLiveState(s: V40Shift, asOfMinutes: number): HtmlTimelineState {
  if (s.status === 'cancelled') return 'cancelled'
  if (s.status === 'done') return 'done'
  if (s.status === 'paused' || (s.id === 'CA-20261219-07' && asOfMinutes >= 906)) return 'paused'
  if (s.status === 'live') return 'live'
  if (s.date < V40_DEMO_DAY || (s.date === V40_DEMO_DAY && s.endMinute <= asOfMinutes)) return 'missed'
  if (s.date === V40_DEMO_DAY && s.startMinute <= asOfMinutes) return 'waiting'
  if (s.date === V40_DEMO_DAY && s.startMinute > asOfMinutes && s.startMinute <= asOfMinutes + 120) return 'preparing'
  return 'planned'
}

function computeReadinessPct(s: V40Shift): number {
  if (s.status === 'cancelled') return 0
  const checks = [
    s.assigned.host.length >= s.req.host,
    s.assigned.assist.length >= s.req.assist,
    s.assigned.tech.length >= s.req.tech,
    Boolean(s.studio),
    Boolean(s.streamAccountName),
  ]
  const ok = checks.filter(Boolean).length
  return Math.round((ok / checks.length) * 100)
}

function ratioPct(hit: number, total: number): string {
  if (!total) return '—'
  return `${Math.round((hit / total) * 100)}%`
}

function formatSignedDelta(delta: number, language: 'vi' | 'en'): string {
  const signed = delta > 0 ? `+${delta}` : String(delta)
  return language === 'en' ? `${signed} vs prev period` : `${signed} so kỳ trước`
}

function shiftRangeBounds(range: HomeRange, anchorDate: string): [string, string] {
  if (range === 'day') return [anchorDate, anchorDate]
  if (range === 'month') {
    const start = `${anchorDate.slice(0, 7)}-01`
    const dt = new Date(`${start}T12:00:00Z`)
    dt.setUTCMonth(dt.getUTCMonth() + 1)
    dt.setUTCDate(0)
    return [start, dt.toISOString().slice(0, 10)]
  }
  if (range === 'table') return [addV40Days(anchorDate, -11), addV40Days(anchorDate, 12)]
  // HTML week window: startWeek (Monday or Sunday; shiftViewModels uses addV40Days around anchor)
  const dt = new Date(`${anchorDate}T12:00:00Z`)
  const dow = (dt.getUTCDay() + 6) % 7
  const mon = addV40Days(anchorDate, -dow)
  return [mon, addV40Days(mon, 6)]
}

function filterShiftsInPeriod(
  allShifts: V40Shift[],
  bounds: [string, string],
  range: HomeRange,
  brandFilter: string,
): V40Shift[] {
  const [from, to] = bounds
  const byBrand = brandFilter ? allShifts.filter(s => s.brandName === brandFilter) : allShifts
  if (range === 'day') {
    return buildV40DayEntries(byBrand, from).map(e => e.shift)
  }
  return byBrand
    .filter(s => s.date >= from && s.date <= to)
    .sort((a, b) => (a.date === b.date ? a.startMinute - b.startMinute : a.date.localeCompare(b.date)))
}

export function V40HomeScreen() {
  const router = useRouter()
  const { role, language, density, setDensity, resetDemo, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const [anchorDate, setAnchorDate] = React.useState(V40_DEMO_DAY)
  const [range, setRange] = React.useState<HomeRange>('day')
  const [planMode, setPlanMode] = React.useState<'timeline' | 'list'>('timeline')
  const [timelineAxis, setTimelineAxis] = React.useState<TimelineAxis>('brand')
  const [showBrandPerf, setShowBrandPerf] = React.useState(false)
  const [trendDays, setTrendDays] = React.useState<number>(7)
  const [brandFilter, setBrandFilter] = React.useState('')
  const [pinnedIdx, setPinnedIdx] = React.useState<number[]>([0, 1, 2, 3, 4])
  const [zoneOrder, setZoneOrder] = React.useState<HomeZoneKey[]>(DEFAULT_ORDER)
  const [hiddenZones, setHiddenZones] = React.useState<HomeZoneKey[]>([])
  const [watchMode, setWatchMode] = React.useState(false)
  const [clockRunning, setClockRunning] = React.useState(false)
  const [asOfMinutes, setAsOfMinutes] = React.useState(V40_AS_OF_MINUTES)
  const [v26Tab, setV26Tab] = React.useState<V26Tab>('')

  const [allFeaturesOpen, setAllFeaturesOpen] = React.useState(false)
  const [layoutModalOpen, setLayoutModalOpen] = React.useState(false)
  const [filterModalOpen, setFilterModalOpen] = React.useState(false)
  const [presetModalOpen, setPresetModalOpen] = React.useState(false)
  const [toolsModalOpen, setToolsModalOpen] = React.useState(false)
  const [trendCustomModalOpen, setTrendCustomModalOpen] = React.useState(false)
  const [customTrendInput, setCustomTrendInput] = React.useState('14')
  const [presets, setPresets] = React.useState<Array<{ name: string; range: HomeRange; brand: string }>>([
    { name: 'Ngày vận hành mặc định', range: 'day', brand: '' },
  ])
  const [newPresetName, setNewPresetName] = React.useState('')
  const [kpiListModal, setKpiListModal] = React.useState<{ title: string; shifts: V40Shift[] } | null>(null)
  const [selectedShift, setSelectedShift] = React.useState<V40Shift | null>(null)
  const [editingShift, setEditingShift] = React.useState<V40Shift | null>(null)

  React.useEffect(() => {
    if (!clockRunning) return
    const timer = window.setInterval(() => {
      setAsOfMinutes(prev => (prev + 1 >= 1440 ? V40_AS_OF_MINUTES : prev + 1))
    }, 3000)
    return () => window.clearInterval(timer)
  }, [clockRunning])

  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts({}), [])
  const tasksQuery = useV40Query(ds => ds.listTasks(), [])
  const reportsQuery = useV40Query(ds => ds.listReports(), [])
  const regsQuery = useV40Query(ds => ds.listRegistrations(), [])
  const swapsQuery = useV40Query(ds => ds.listSwapRequests(), [])
  const auditQuery = useV40Query(ds => ds.listAuditLogs(), [])
  const roomsQuery = useV40Query(ds => ds.listStudioRooms(), [])
  const bookingsQuery = useV40Query(ds => ds.listStudioBookings({}), [])
  const staffQuery = useV40Query(ds => ds.listStaff(), [])

  const allShifts = React.useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data])
  const tasks = React.useMemo(() => tasksQuery.data ?? [], [tasksQuery.data])
  const reports = React.useMemo(() => reportsQuery.data ?? [], [reportsQuery.data])
  const regs = React.useMemo(() => regsQuery.data ?? [], [regsQuery.data])
  const swaps = React.useMemo(() => swapsQuery.data ?? [], [swapsQuery.data])
  const audits = React.useMemo(() => auditQuery.data ?? [], [auditQuery.data])
  const rooms = React.useMemo(() => roomsQuery.data ?? [], [roomsQuery.data])
  const bookings = React.useMemo(() => bookingsQuery.data ?? [], [bookingsQuery.data])
  const staffList = React.useMemo(() => staffQuery.data ?? [], [staffQuery.data])

  const bounds = React.useMemo(() => shiftRangeBounds(range, anchorDate), [anchorDate, range])

  const periodShifts = React.useMemo(
    () => filterShiftsInPeriod(allShifts, bounds, range, brandFilter),
    [allShifts, bounds, brandFilter, range],
  )

  const prevBounds = React.useMemo((): [string, string] => {
    const [a, b] = bounds
    if (range === 'month') {
      const prevAnchor = addV40Days(a, -1)
      return shiftRangeBounds('month', prevAnchor)
    }
    const spanDays = Math.round((new Date(`${b}T12:00:00Z`).valueOf() - new Date(`${a}T12:00:00Z`).valueOf()) / 86400000) + 1
    return [addV40Days(a, -spanDays), addV40Days(a, -1)]
  }, [bounds, range])

  const prevShifts = React.useMemo(
    () => filterShiftsInPeriod(allShifts, prevBounds, range, brandFilter),
    [allShifts, brandFilter, prevBounds, range],
  )

  const focusDate = anchorDate >= bounds[0] && anchorDate <= bounds[1] ? anchorDate : bounds[0]
  const dayEntries = React.useMemo(
    () => buildV40DayEntries(allShifts.filter(s => !brandFilter || s.brandName === brandFilter), focusDate),
    [allShifts, brandFilter, focusDate],
  )

  const liveShifts = React.useMemo(() => periodShifts.filter(s => s.status === 'live'), [periodShifts])
  const upcomingShifts = React.useMemo(
    () =>
      periodShifts
        .filter(
          s =>
            s.status === 'planned' &&
            (s.date > V40_DEMO_DAY || (s.date === V40_DEMO_DAY && s.startMinute > asOfMinutes)),
        )
        .sort((a, b) => (a.date === b.date ? a.startMinute - b.startMinute : a.date.localeCompare(b.date))),
    [asOfMinutes, periodShifts],
  )
  const shortageShifts = React.useMemo(() => periodShifts.filter(isShiftMissingStaff), [periodShifts])
  const doneShifts = React.useMemo(() => periodShifts.filter(s => s.status === 'done'), [periodShifts])

  const pendingRegIds = React.useMemo(() => new Set(regs.filter(r => r.status === 'pending').map(r => r.shiftId)), [regs])
  const pendingSwapIds = React.useMemo(
    () => new Set(swaps.filter(s => s.status === 'pending_approval').map(s => s.sourceShiftId)),
    [swaps],
  )
  const isPendingApproval = React.useCallback(
    (s: V40Shift) => pendingRegIds.has(s.id) || pendingSwapIds.has(s.id),
    [pendingRegIds, pendingSwapIds],
  )

  const myNextShift = React.useMemo(
    () => allShifts.find(s => (s.isMine || s.hasOwnAssignment) && s.status !== 'done' && s.status !== 'cancelled') ?? null,
    [allShifts],
  )

  const studioTodayStats = React.useMemo(() => {
    const todayActive = allShifts.filter(s => s.date === V40_DEMO_DAY && s.status !== 'cancelled')
    const used = todayActive.filter(s => Boolean(s.studio)).length
    const unassigned = todayActive.length - used
    const dayBookings = bookings.filter(b => b.date === V40_DEMO_DAY && b.status !== 'cancelled')
    let clashes = 0
    for (let i = 0; i < dayBookings.length; i++) {
      for (let j = i + 1; j < dayBookings.length; j++) {
        if (
          dayBookings[i].roomName === dayBookings[j].roomName &&
          dayBookings[i].startMinute < dayBookings[j].endMinute &&
          dayBookings[j].startMinute < dayBookings[i].endMinute
        ) {
          clashes++
        }
      }
    }
    return { total: todayActive.length, used, unassigned, clashes }
  }, [allShifts, bookings])

  const reportByShiftId = React.useMemo(() => {
    const map = new Map<string, (typeof reports)[number]>()
    for (const r of reports) map.set(r.shiftId, r)
    return map
  }, [reports])

  const periodGmvTotal = React.useMemo(() => {
    let total = 0
    for (const s of periodShifts) {
      const r = reportByShiftId.get(s.id)
      if (r?.status === 'approved' && r.gmvVnd != null) total += r.gmvVnd
    }
    return total
  }, [periodShifts, reportByShiftId])

  const periodLabel = range === 'day'
    ? formatDateVn(anchorDate)
    : bounds[0] === bounds[1]
      ? formatDateVn(bounds[0])
      : `${formatDayMonthVn(bounds[0])} – ${formatDateVn(bounds[1])}`

  const movePeriod = (dir: -1 | 1) => {
    const step = range === 'day' ? 1 : range === 'week' ? 7 : range === 'month' ? 30 : 24
    setAnchorDate(prev => addV40Days(prev, dir * step))
  }

  const kpiCards = React.useMemo(() => {
    const recent7 = Array.from({ length: 7 }, (_, i) => {
      const d = addV40Days(bounds[1] || anchorDate, i - 6)
      return filterShiftsInPeriod(allShifts, [d, d], 'day', brandFilter)
    })
    const defs: Array<{
      label: string
      icon: V40SvgName
      tone: string
      pred: (s: V40Shift) => boolean
      staticSub?: string
      spark: boolean
    }> = [
      {
        label: canManage ? t('Ca trong kỳ', 'Shifts in period') : t('Ca của tôi', 'My shifts'),
        icon: 'calendar',
        tone: 'blue',
        pred: s => (canManage ? Boolean(s.id) : s.isMine || s.hasOwnAssignment),
        spark: true,
      },
      {
        label: t('Đang live', 'Live now'),
        icon: 'live',
        tone: 'red',
        pred: s => s.status === 'live',
        staticSub: t('Đã xác nhận', 'Active'),
        spark: false,
      },
      {
        label: t('Sắp bắt đầu', 'Upcoming'),
        icon: 'clock',
        tone: 'blue',
        pred: s =>
          (s.status === 'planned' || s.status === 'preparing') &&
          s.date === V40_DEMO_DAY &&
          s.startMinute > asOfMinutes &&
          s.startMinute <= asOfMinutes + 120,
        staticSub: t('Theo ngưỡng', 'Upcoming window'),
        spark: false,
      },
      {
        label: canManage ? t('Thiếu nhân sự', 'Needs staff') : t('Ca đang mở', 'Open shifts'),
        icon: 'users',
        tone: 'amber',
        pred: s => (canManage ? isShiftMissingStaff(s) : s.registrationOpen),
        spark: true,
      },
      {
        label: t('Chờ duyệt', 'Pending review'),
        icon: 'file',
        tone: 'blue',
        pred: isPendingApproval,
        staticSub: t('Ca cần duyệt', 'Needs approval'),
        spark: false,
      },
      {
        label: t('Hoàn thành', 'Completed'),
        icon: 'check',
        tone: 'green',
        pred: s => s.status === 'done',
        spark: true,
      },
    ]

    return defs.map(def => {
      const list = periodShifts.filter(def.pred)
      const prevCount = prevShifts.filter(def.pred).length
      const sub = def.staticSub ?? formatSignedDelta(list.length - prevCount, language)
      const pts = recent7.map(dayRows => dayRows.filter(def.pred).length)
      const maxPt = Math.max(1, ...pts)
      const pointsAttr = pts.map((n, j) => `${j * 9},${Math.round((18 - (n / maxPt) * 16) * 10) / 10}`).join(' ')
      return {
        label: def.label,
        icon: def.icon,
        tone: def.tone,
        value: list.length,
        sub,
        list,
        spark: def.spark,
        pointsAttr,
      }
    })
  }, [allShifts, anchorDate, asOfMinutes, bounds, brandFilter, canManage, isPendingApproval, language, periodShifts, prevShifts, t])

  const trendPoints = React.useMemo(() => {
    const start = addV40Days(V40_DEMO_DAY, -(trendDays - 1))
    return Array.from({ length: trendDays }, (_, i) => {
      const date = addV40Days(start, i)
      const list = buildV40DayEntries(allShifts, date).map(e => e.shift)
      return {
        date,
        planned: list.length,
        liveDone: list.filter(s => s.status === 'live' || s.status === 'done').length,
      }
    })
  }, [allShifts, trendDays])
  const trendMax = Math.max(1, ...trendPoints.map(p => p.planned))

  const brandsInPeriod = React.useMemo(
    () => [...new Set(periodShifts.map(s => s.brandName))],
    [periodShifts],
  )

  const qualityIssues = React.useMemo(
    () => periodShifts.filter(s => s.status !== 'cancelled' && (!s.studio || !s.streamAccountName || isShiftMissingStaff(s))),
    [periodShifts],
  )

  const visibleTasks = React.useMemo(
    () => tasks.filter(task => !task.done && (role === 'Admin' || task.assigneeRole === role)),
    [role, tasks],
  )

  const urgentShifts = React.useMemo(() => {
    const taskShiftIds = new Set(visibleTasks.filter(tk => tk.priority === 'high' && tk.shiftId).map(tk => tk.shiftId!))
    const hits = periodShifts.filter(s => taskShiftIds.has(s.id) || (s.status === 'live' && isShiftMissingStaff(s)))
    return hits.length ? hits : visibleTasks.map(tk => periodShifts.find(s => s.id === tk.shiftId)).filter((s): s is V40Shift => Boolean(s))
  }, [periodShifts, visibleTasks])

  const overdueShifts = React.useMemo(
    () =>
      periodShifts.filter(
        s =>
          (s.status === 'planned' && s.date === V40_DEMO_DAY && s.startMinute < asOfMinutes) ||
          (s.status === 'done' && !reportByShiftId.has(s.id)),
      ),
    [asOfMinutes, periodShifts, reportByShiftId],
  )

  const groupedTimelineRows = React.useMemo(() => {
    const groups = new Map<string, Array<V40DayEntry & { roleLabel?: string }>>()
    const ensure = (key: string, entry?: V40DayEntry & { roleLabel?: string }) => {
      if (!groups.has(key)) groups.set(key, [])
      if (entry) groups.get(key)!.push(entry)
    }

    for (const entry of dayEntries) {
      const s = entry.shift
      if (timelineAxis === 'brand') {
        ensure(s.brandName || 'Chưa phân công', entry)
      } else if (timelineAxis === 'studio') {
        ensure(s.studio || 'Chưa gán Studio', entry)
      } else if (timelineAxis === 'platform') {
        ensure(s.platformName || 'Chưa có nền tảng', entry)
      } else {
        const names = [...new Set([...s.assigned.host, ...s.assigned.assist, ...s.assigned.tech])]
        if (names.length === 0) {
          ensure('Chưa phân công', entry)
        } else {
          for (const n of names) {
            const roleTag = s.assigned.host.includes(n) ? 'Host' : s.assigned.assist.includes(n) ? 'Trợ' : 'KT'
            ensure(n, { ...entry, roleLabel: roleTag })
          }
        }
      }
    }

    if (dayEntries.length > 0 && canManage) {
      if (timelineAxis === 'studio') {
        for (const r of rooms) ensure(r.name)
      } else if (timelineAxis === 'person') {
        for (const st of staffList.slice(0, 12)) ensure(st.fullName)
      }
    }

    return [...groups.entries()]
      .sort((a, b) => Number(a[1].length === 0) - Number(b[1].length === 0) || a[0].localeCompare(b[0], 'vi'))
      .map(([name, entries]) => {
        const packed = layoutV40WeekUnits(entries, false)
        const roleMap = new Map<string, string>()
        for (const e of entries) if (e.roleLabel) roleMap.set(e.shift.id, e.roleLabel)
        const distinctShifts = new Set(entries.map(e => e.shift.id))
        const activeEntries = entries.filter(e => e.shift.status !== 'cancelled')
        const hasGap = activeEntries.some(e => isShiftMissingStaff(e.shift))
        const maxLanes = Math.max(1, ...packed.map(p => p.lanes))
        const hasOverlap =
          (timelineAxis === 'studio' || timelineAxis === 'person') &&
          name !== 'Chưa phân công' &&
          name !== 'Chưa gán Studio' &&
          maxLanes > 1
        const hasNow = activeEntries.some(e => e.start <= asOfMinutes && asOfMinutes < e.end)
        const metaText =
          timelineAxis === 'studio' || timelineAxis === 'person'
            ? !activeEntries.length
              ? t('Trống', 'Free')
              : hasOverlap
                ? t('Trùng giờ', 'Overlap')
                : hasNow
                  ? t(`Có lịch lúc ${formatMinutesHm(asOfMinutes)}`, `Busy ${formatMinutesHm(asOfMinutes)}`)
                  : t(`Trống lúc ${formatMinutesHm(asOfMinutes)}`, `Free ${formatMinutesHm(asOfMinutes)}`)
            : `${activeEntries.filter(e => isShiftMissingStaff(e.shift)).length} ${t('thiếu', 'short')}`
        const isAlert = hasOverlap || (timelineAxis !== 'studio' && timelineAxis !== 'person' && hasGap)
        return {
          name,
          count: distinctShifts.size,
          metaText,
          isAlert,
          maxLanes,
          items: packed.map(p => ({ ...p, roleLabel: roleMap.get(p.shift.id) ?? '' })),
        }
      })
  }, [asOfMinutes, canManage, dayEntries, rooms, staffList, t, timelineAxis])

  const presentStatusesInDay = React.useMemo(() => {
    const set = new Set(dayEntries.map(e => resolveTimelineLiveState(e.shift, asOfMinutes)))
    return TIMELINE_LEGEND_ORDER.filter(st => set.has(st))
  }, [asOfMinutes, dayEntries])

  const roleScopeLabel =
    role === 'Admin'
      ? t('Toàn hệ thống', 'System-wide')
      : role === 'Leader'
        ? t('Nhóm phụ trách', 'Team scope')
        : t('Ca cá nhân và ca mở', 'Personal & open scope')

  const renderZone = (key: HomeZoneKey) => {
    if (key === 'plan') {
      const axisHeader =
        timelineAxis === 'brand'
          ? t('Thương hiệu', 'Brand')
          : timelineAxis === 'person'
            ? t('Nhân sự', 'Staff')
            : timelineAxis === 'studio'
              ? 'Studio'
              : t('Nền tảng', 'Platform')
      const legendLabels = language === 'en' ? TIMELINE_LIVE_NAMES_EN : TIMELINE_LIVE_NAMES_VI

      return (
        <div className="x-split">
          <V40XCard
            className="x-timeline"
            icon="calendar"
            title={`${t('Lịch vận hành', 'Operations schedule')} · ${formatDayMonthVn(focusDate)}`}
            right={
              <div className="group" role="group" aria-label={t('Kiểu lịch', 'Schedule mode')}>
                <button type="button" aria-pressed={planMode === 'timeline'} onClick={() => setPlanMode('timeline')}>
                  Timeline
                </button>
                <button type="button" aria-pressed={planMode === 'list'} onClick={() => setPlanMode('list')}>
                  {t('Danh sách', 'List')}
                </button>
              </div>
            }
          >
            {dayEntries.length === 0 ? (
              <V40Empty title={t('Không có ca trong ngày chọn', 'No shifts on selected date')} />
            ) : planMode === 'timeline' ? (
              <div className="sd8-visual">
                <div className="sd8-visual-head">
                  <div className="group" role="group" aria-label={t('Chiều timeline', 'Timeline axis')}>
                    {(
                      [
                        ['brand', t('Thương hiệu', 'Brand')],
                        ['person', t('Nhân sự', 'Staff')],
                        ['studio', 'Studio'],
                        ['platform', t('Nền tảng', 'Platform')],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button key={k} type="button" aria-pressed={timelineAxis === k} onClick={() => setTimelineAxis(k)}>
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="sd8-viz-legend">
                    {presentStatusesInDay.map(st => (
                      <span key={st}>
                        <i className={`sd-color-${st}`} />
                        {legendLabels[st]}
                      </span>
                    ))}
                    <span>
                      <i className="sd8-gap-dot" />
                      {t('Thiếu người', 'Needs staff')}
                    </span>
                  </div>
                </div>

                <div className="sd8-timeline-scroll">
                  <div className="sd8-timeline">
                    <div className="sd8-tl-row sd8-tl-head">
                      <b>{axisHeader}</b>
                      <div className="sd8-tl-axis">
                        {Array.from({ length: 13 }, (_, i) => (
                          <span key={i} style={{ left: `${(i / 12) * 100}%` }}>
                            {formatMinutesHm(i * 120)}
                          </span>
                        ))}
                      </div>
                    </div>

                    {groupedTimelineRows.map(row => (
                      <div key={row.name} className="sd8-tl-row">
                        <div className="sd8-tl-brand">
                          {timelineAxis === 'brand' ? (
                            <V40BrandMark brandName={row.name} size="mini" />
                          ) : (
                            <V40HtmlIcon name={timelineAxis === 'person' ? 'person' : timelineAxis === 'studio' ? 'camera' : 'live'} />
                          )}
                          <div>
                            <b title={row.name}>{row.name}</b>
                            <small className={row.isAlert ? 'sd8-gap-text' : 'hint'}>
                              {row.count} ca · {row.metaText}
                            </small>
                          </div>
                        </div>
                        <div className="sd8-tl-track" style={{ height: Math.max(42, row.maxLanes * 38 + 6) }}>
                          {row.items.map(item => {
                            const s = item.shift
                            const tlState = resolveTimelineLiveState(s, asOfMinutes)
                            const timeStr = `${formatMinutesHm(item.start)}–${formatMinutesHm(item.end)}`
                            const gap = isShiftMissingStaff(s)
                            const detail =
                              (timelineAxis === 'brand' ? s.platformName : s.brandName) +
                              (item.roleLabel ? ` · ${item.roleLabel}` : '') +
                              (gap ? ` · ${t('Thiếu người', 'Needs staff')}` : '')
                            const title = `${s.title} · ${timeStr} · ${detail} · ${legendLabels[tlState]}`
                            return (
                              <button
                                key={`${row.name}-${item.key}`}
                                type="button"
                                className={`sd8-tl-event sd8-tone-${tlState}${gap ? ' sd8-event-gap' : ''}`}
                                style={{
                                  left: `${item.start / 14.4}%`,
                                  width: `${(item.end - item.start) / 14.4}%`,
                                  top: item.lane * 38 + 5,
                                }}
                                title={title}
                                aria-label={title}
                                onClick={() => setSelectedShift(s)}
                              >
                                <b>
                                  {timeStr}
                                  {item.continued ? ' ↪' : ''}
                                </b>
                                <small>{detail}</small>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ))}

                    {focusDate === V40_DEMO_DAY && (
                      <div className="sd8-now-overlay">
                        <div className="sd8-now-marker" style={{ left: `${asOfMinutes / 14.4}%` }}>
                          <span>{formatMinutesHm(asOfMinutes)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="sd8-viz-foot">
                  {t(
                    'Thanh thể hiện giờ lịch, màu thể hiện phiên ghi nhận. Khoảng trống và trùng giờ tính trong bộ lọc.',
                    'Bars show scheduled hours and colors show session state. Gaps and overlaps follow active filters.',
                  )}
                </div>
              </div>
            ) : (
              dayEntries.map(e => (
                <button key={`${e.shift.id}-${e.continued ? 'c' : 'd'}`} type="button" className="x-row" onClick={() => setSelectedShift(e.shift)}>
                  <V40BrandMark brandName={e.shift.brandName} size="mini" />
                  <span>
                    <b>{e.shift.brandName}</b>
                    <small className="x-muted">
                      {formatDayMonthVn(e.shift.date)} · {formatTimeRangeVn(e.shift.startMinute, e.shift.endMinute, language)}
                    </small>
                  </span>
                  <V40StatusBadge status={e.shift.status} language={language} />
                </button>
              ))
            )}
          </V40XCard>

          <div className="x-right">
            <V40XCard
              icon="alert"
              title={t('Cần chú ý', 'Needs attention')}
              right={
                <button type="button" className="btn small ghost" onClick={() => router.push('/notifications')}>
                  <V40HtmlIcon name="right" />
                  {t('Công việc', 'Tasks')}
                </button>
              }
            >
              {[
                { label: t('Khẩn cấp', 'Urgent'), shifts: urgentShifts, tone: 'red' },
                { label: t('Đã quá hạn', 'Overdue'), shifts: overdueShifts, tone: 'red' },
                { label: t('Thiếu nhân sự', 'Needs staff'), shifts: shortageShifts, tone: 'amber' },
                { label: t('Chất lượng dữ liệu', 'Data quality'), shifts: qualityIssues, tone: 'blue' },
              ].map(row => (
                <button
                  key={row.label}
                  type="button"
                  className="oc-jump x-row x-alert"
                  onClick={() => setKpiListModal({ title: row.label, shifts: row.shifts })}
                >
                  <span>{row.label}</span>
                  <span className={`x-tag ${row.tone}`}>
                    {row.shifts.length} {t('ca', 'shifts')}
                  </span>
                  <V40HtmlIcon name="right" />
                </button>
              ))}
            </V40XCard>

            <V40XCard
              icon="live"
              title={t('Đang live', 'Live now')}
              right={
                <button
                  type="button"
                  className="oc-jump oc-link"
                  onClick={() => setKpiListModal({ title: t('Đang live', 'Live now'), shifts: liveShifts })}
                >
                  {t(`Xem ${liveShifts.length} ca`, `View ${liveShifts.length}`)}
                </button>
              }
            >
              {liveShifts.length === 0 ? (
                <div className="x-empty">
                  <V40HtmlIcon name="check" />
                  {t('Không có ca phù hợp', 'No live sessions')}
                </div>
              ) : (
                liveShifts.map(s => (
                  <button key={s.id} type="button" className="x-row" onClick={() => setSelectedShift(s)}>
                    <V40BrandMark brandName={s.brandName} size="mini" />
                    <span>
                      <b>{s.brandName}</b>
                      <small className="x-muted">
                        {formatDayMonthVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute, language)}
                      </small>
                    </span>
                    <span className="x-tag red">
                      {Math.max(1, asOfMinutes - s.startMinute)} {t('phút', 'min')}
                    </span>
                  </button>
                ))
              )}
            </V40XCard>
          </div>
        </div>
      )
    }

    if (key === 'health') {
      const active = periodShifts.filter(s => s.status !== 'cancelled')
      const started = active.filter(s => s.status === 'live' || s.status === 'done')
      const due = active.filter(s => s.endMinute <= asOfMinutes || s.status === 'done')
      const criteria = [
        { label: t('Sẵn sàng', 'Ready'), list: active.filter(s => computeReadinessPct(s) === 100), total: active.length },
        { label: t('Đúng giờ', 'On time'), list: started, total: started.length },
        { label: t('Hoàn thành', 'Completed'), list: due.filter(s => s.status === 'done'), total: due.length },
        { label: t('Đủ định biên', 'Fully staffed'), list: active.filter(s => !isShiftMissingStaff(s)), total: active.length },
      ]

      const liveNames = [...new Set(liveShifts.flatMap(s => [...s.assigned.host, ...s.assigned.assist, ...s.assigned.tech]))]
      const soonNames = [...new Set(upcomingShifts.slice(0, 2).flatMap(s => s.assigned.host))]
      const unconfirmedNames = [...new Set(shortageShifts.flatMap(s => s.assigned.host))]

      return (
        <div className="x-two">
          <V40XCard
            icon="activity"
            title={t('Sức khỏe vận hành', 'Operational health')}
            right={<small className="x-muted">{periodLabel}</small>}
          >
            {criteria.map(c => {
              const pct = c.total ? Math.round((c.list.length / c.total) * 100) : 0
              return (
                <button
                  key={c.label}
                  type="button"
                  className="oc-jump oc-criterion"
                  onClick={() => setKpiListModal({ title: c.label, shifts: c.list })}
                >
                  <span>{c.label}</span>
                  <span className="oc-meter green">
                    <i style={{ width: `${pct}%` }} />
                  </span>
                  <b>{ratioPct(c.list.length, c.total)}</b>
                </button>
              )
            })}
          </V40XCard>

          <V40XCard
            icon="users"
            title={t('Tình hình nhân sự', 'Workforce status')}
            right={<small className="x-muted">{formatMinutesHm(asOfMinutes)} ICT</small>}
          >
            <div className="x-people">
              <button type="button" className="oc-jump" onClick={() => setKpiListModal({ title: t('Đã vào ca', 'Checked in'), shifts: liveShifts })}>
                <b>{liveNames.length}</b>
                <span>{t('Đã vào ca', 'Checked in')}</span>
                <small className="x-muted">{liveNames.slice(0, 2).join(', ') || '—'}</small>
              </button>
              <button type="button" className="oc-jump" onClick={() => setKpiListModal({ title: t('Sắp vào ca', 'Starting soon'), shifts: upcomingShifts })}>
                <b>{soonNames.length}</b>
                <span>{t('Sắp vào ca', 'Starting soon')}</span>
                <small className="x-muted">{soonNames.slice(0, 2).join(', ') || '—'}</small>
              </button>
              <button type="button" className="oc-jump" onClick={() => setKpiListModal({ title: t('Chưa xác nhận', 'Unconfirmed'), shifts: shortageShifts })}>
                <b>{unconfirmedNames.length}</b>
                <span>{t('Chưa xác nhận', 'Unconfirmed')}</span>
                <small className="x-muted">{unconfirmedNames.slice(0, 2).join(', ') || '—'}</small>
              </button>
              <button type="button" className="oc-jump" onClick={() => router.push('/workforce')}>
                <b>0</b>
                <span>{t('Vắng đã xác nhận', 'Confirmed absent')}</span>
                <small className="x-muted">—</small>
              </button>
            </div>
            <p className="oc-hint">
              {t(
                'Theo khung phân công và minh chứng cá nhân. Check-in chung không tạo giờ công.',
                'Tracked by assigned segment and individual proof. Shared check-in does not count as worked hours.',
              )}
            </p>
          </V40XCard>
        </div>
      )
    }

    if (key === 'totals') {
      const confirmedReportShifts = periodShifts.filter(s => reportByShiftId.get(s.id)?.status === 'approved')
      const activeShifts = periodShifts.filter(s => s.status !== 'cancelled')
      const platformsCount = new Set(activeShifts.map(s => s.platformName).filter(Boolean)).size
      const campaignsCount = new Set(activeShifts.map(s => s.campaignId).filter(Boolean)).size
      const streamAccountsCount = new Set(activeShifts.map(s => s.streamAccountName).filter(Boolean)).size

      return (
        <V40XCard
          icon="stack"
          title={t('Tổng quan toàn ứng dụng', 'Application totals')}
          right={<small className="x-muted">{periodLabel} · {roleScopeLabel}</small>}
        >
          <div className="x-counts">
            <button type="button" className="oc-jump" onClick={() => setKpiListModal({ title: t('Ca trong kỳ', 'Period shifts'), shifts: periodShifts })}>
              <span>{t('Ca trong kỳ', 'Shifts')}</span>
              <b>{periodShifts.length}</b>
            </button>
            <button type="button" className="oc-jump" onClick={() => setKpiListModal({ title: t('Báo cáo xác nhận', 'Confirmed reports'), shifts: confirmedReportShifts })}>
              <span>{t('Báo cáo xác nhận', 'Confirmed reports')}</span>
              <b>{confirmedReportShifts.length}</b>
            </button>
            <button type="button" className="oc-jump" onClick={() => router.push('/brands')}>
              <span>{t('Thương hiệu', 'Brands')}</span>
              <b>{brandsInPeriod.length}</b>
            </button>
            <button type="button" className="oc-jump" onClick={() => router.push('/campaigns')}>
              <span>{t('Chiến dịch', 'Campaigns')}</span>
              <b>{campaignsCount}</b>
            </button>
            <button type="button" className="oc-jump" onClick={() => router.push('/platforms')}>
              <span>{t('Nền tảng', 'Platforms')}</span>
              <b>{platformsCount}</b>
            </button>
            <button type="button" className="oc-jump" onClick={() => router.push('/admin')}>
              <span>{t('Tài khoản live', 'Stream accounts')}</span>
              <b>{streamAccountsCount}</b>
            </button>
          </div>
        </V40XCard>
      )
    }

    if (key === 'recent') {
      const reportShifts = periodShifts.filter(s => reportByShiftId.has(s.id))
      return (
        <div className="x-three">
          <V40XCard
            icon="clock"
            title={t('Ca sắp tới', 'Upcoming shifts')}
            right={
              <button type="button" className="oc-jump oc-link" onClick={() => setKpiListModal({ title: t('Ca sắp tới', 'Upcoming'), shifts: upcomingShifts })}>
                {t('Xem tất cả', 'View all')}
              </button>
            }
          >
            {upcomingShifts.length === 0 ? (
              <V40Empty title={t('Không có ca phù hợp', 'No upcoming shifts')} />
            ) : (
              upcomingShifts.slice(0, 5).map(s => (
                <button key={s.id} type="button" className="x-row" onClick={() => setSelectedShift(s)}>
                  <V40BrandMark brandName={s.brandName} size="mini" />
                  <span>
                    <b>{s.brandName}</b>
                    <small className="x-muted">
                      {formatDayMonthVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute, language)}
                    </small>
                  </span>
                  <span className={`x-tag ${isShiftMissingStaff(s) ? 'amber' : 'blue'}`}>{computeReadinessPct(s)}%</span>
                </button>
              ))
            )}
          </V40XCard>

          <V40XCard
            icon="file"
            title={t('Báo cáo gần đây', 'Recent reports')}
            right={
              <button type="button" className="oc-jump oc-link" onClick={() => router.push('/reports')}>
                {t('Xem tất cả', 'View all')}
              </button>
            }
          >
            {reportShifts.length === 0 ? (
              <V40Empty title={t('Không có báo cáo trong kỳ', 'No reports in period')} />
            ) : (
              reportShifts.slice(0, 5).map(s => {
                const r = reportByShiftId.get(s.id)
                const badgeCls = r?.status === 'approved' ? 'done' : r?.status === 'submitted' ? 'planned' : 'planned'
                const badgeTxt =
                  r?.status === 'approved'
                    ? t('Đã xác nhận', 'Confirmed')
                    : r?.status === 'submitted'
                      ? t('Đã gửi', 'Submitted')
                      : t('Bản nháp', 'Draft')
                return (
                  <button key={s.id} type="button" className="x-row" onClick={() => router.push('/reports')}>
                    <V40BrandMark brandName={s.brandName} size="mini" />
                    <span>
                      <b>{s.brandName}</b>
                      <small className="x-muted">
                        {formatDayMonthVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute, language)}
                      </small>
                    </span>
                    <span className={`badge ${badgeCls}`}>{badgeTxt}</span>
                  </button>
                )
              })
            )}
          </V40XCard>

          <V40XCard
            icon="tag"
            title={showBrandPerf ? t('Hiệu suất thương hiệu', 'Brand performance') : t('Thương hiệu trong kỳ', 'Brands in period')}
            right={
              <button type="button" className="btn small ghost" onClick={() => setShowBrandPerf(v => !v)}>
                <V40HtmlIcon name="swap" /> {t('Đổi xem', 'Toggle')}
              </button>
            }
          >
            {brandsInPeriod.length === 0 ? (
              <V40Empty title={t('Chưa có thương hiệu', 'No brands')} />
            ) : (
              brandsInPeriod.map(b => {
                const list = periodShifts.filter(s => s.brandName === b)
                const dueBrand = list.filter(s => s.status !== 'cancelled' && (s.endMinute <= asOfMinutes || s.status === 'done'))
                const doneBrand = dueBrand.filter(s => s.status === 'done')
                return (
                  <button
                    key={b}
                    type="button"
                    className="oc-jump x-row"
                    onClick={() => setKpiListModal({ title: b, shifts: list })}
                  >
                    <V40BrandMark brandName={b} size="mini" />
                    <b>{b}</b>
                    <span>{list.length} {t('ca', 'shifts')}</span>
                    {showBrandPerf && (
                      <span className="x-tag green">
                        {ratioPct(doneBrand.length, dueBrand.length)} {t('hoàn tất', 'done')}
                      </span>
                    )}
                  </button>
                )
              })
            )}
          </V40XCard>
        </div>
      )
    }

    if (key === 'trend') {
      const start = trendPoints[0]?.date ?? anchorDate
      const end = trendPoints[trendPoints.length - 1]?.date ?? anchorDate
      return (
        <V40XCard
          icon="activity"
          title={t('Xu hướng vận hành', 'Operations trend')}
          right={
            <div className="group" role="group" aria-label={t('Khoảng xu hướng', 'Trend window')}>
              <button type="button" aria-pressed={trendDays === 7} onClick={() => setTrendDays(7)}>
                {t('7 ngày', '7 days')}
              </button>
              <button type="button" aria-pressed={trendDays === 30} onClick={() => setTrendDays(30)}>
                {t('30 ngày', '30 days')}
              </button>
              <button
                type="button"
                aria-pressed={trendDays !== 7 && trendDays !== 30}
                onClick={() => {
                  setCustomTrendInput(String(trendDays))
                  setTrendCustomModalOpen(true)
                }}
              >
                {t('Tùy chọn', 'Custom')}
              </button>
            </div>
          }
        >
          <div className="oc-legend trend">
            <span>{t('Kế hoạch', 'Planned')}</span>
            <span>{t('Đã live', 'Live / Done')}</span>
            <small className="x-muted">
              {formatDateVn(start)} – {formatDateVn(end)}
            </small>
          </div>
          <div className="oc-scroll">
            <div className="oc-trend">
              {trendPoints.map(pt => (
                <button
                  key={pt.date}
                  type="button"
                  className="oc-point oc-jump"
                  onClick={() => {
                    setAnchorDate(pt.date)
                    setRange('day')
                  }}
                >
                  <span>
                    <i style={{ height: `${(pt.planned / trendMax) * 80}px` }}>
                      <b>{pt.planned}</b>
                    </i>
                    <i style={{ height: `${(pt.liveDone / trendMax) * 80}px` }}>
                      <b>{pt.liveDone}</b>
                    </i>
                  </span>
                  <small>{formatDayMonthVn(pt.date)}</small>
                </button>
              ))}
            </div>
          </div>
        </V40XCard>
      )
    }

    return (
      <div className="x-two">
        <V40XCard icon="calendar" title={t('Hoạt động trong kỳ', 'Period activity')}>
          {periodShifts.length === 0 ? (
            <p className="oc-hint">{t('Chưa có dữ liệu trong phạm vi này.', 'No data in scope.')}</p>
          ) : (
            <div className="oc-scroll">
              <table className="oc-table">
                <thead>
                  <tr>
                    <th>{t('Ca', 'Shift')}</th>
                    <th>{t('Nền tảng', 'Platform')}</th>
                    <th>{t('Phiên', 'Session')}</th>
                    <th>{t('Sẵn sàng', 'Readiness')}</th>
                  </tr>
                </thead>
                <tbody>
                  {periodShifts.map(s => (
                    <tr key={s.id}>
                      <td>
                        <button type="button" className="name x-name" onClick={() => setSelectedShift(s)}>
                          {formatDayMonthVn(s.date)} · {formatMinutesHm(s.startMinute)} · {s.brandName}
                        </button>
                      </td>
                      <td>{s.platformName}</td>
                      <td>
                        <V40StatusBadge status={s.status} language={language} />
                      </td>
                      <td>{s.status === 'cancelled' ? '—' : `${computeReadinessPct(s)}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </V40XCard>

        <V40XCard icon="clock" title={t('Nhật ký gần đây', 'Recent audit log')}>
          {audits.length === 0 ? (
            <V40Empty title={t('Chưa có thay đổi trong kỳ', 'No changes in period')} />
          ) : (
            audits.slice(0, 8).map(a => {
              const targetShift = allShifts.find(s => s.id === a.targetId)
              return (
                <div key={a.id} className="x-line">
                  <small className="x-muted">
                    {formatDayMonthVn(a.timestampIso.slice(0, 10))} {a.timestampIso.slice(11, 16)}
                  </small>
                  <button
                    type="button"
                    className="name x-name"
                    onClick={() => {
                      if (targetShift) setSelectedShift(targetShift)
                      else router.push('/audit')
                    }}
                  >
                    {a.action} · {a.targetId}
                  </button>
                </div>
              )
            })
          )}
        </V40XCard>
      </div>
    )
  }

  return (
    <V40MainFrame
      contentAriaLabel={t('Tổng quan', 'Overview')}
      contentTestId="dashboard-page"
      heading={
        <>
          <div>
            <h1>{canManage ? t('Tổng quan vận hành', 'Operations Overview') : t('Công việc của tôi', 'My Workspace')}</h1>
            <p id="subtitle">
              {roleScopeLabel} · {periodLabel}
              <button
                type="button"
                className="btn oc-clock"
                onClick={() => {
                  setClockRunning(prev => {
                    const next = !prev
                    if (!next) setAsOfMinutes(V40_AS_OF_MINUTES)
                    return next
                  })
                }}
              >
                <V40HtmlIcon name="clock" />
                {clockRunning ? t('Đang chạy', 'Running') : t('Mô phỏng', 'Simulated')} · {formatMinutesHm(asOfMinutes)} ICT
              </button>
            </p>
          </div>
          <div className="row" id="heading-actions">
            {canManage && (
              <>
                <button type="button" className="zb" onClick={() => router.push('/brands')}>
                  {t('Thương hiệu', 'Brands')}
                </button>
                <button
                  type="button"
                  className="zb"
                  title={t('Xem ca đóng góp', 'View contributing shifts')}
                  onClick={() => router.push('/analytics')}
                >
                  GMV · {formatVnd(periodGmvTotal)}
                </button>
              </>
            )}
            <button type="button" className="btn small" onClick={() => setLayoutModalOpen(true)}>
              <V40HtmlIcon name="settings" />
              {t('Tùy chỉnh', 'Customize')}
            </button>
            <button
              type="button"
              className={`btn small${watchMode ? ' primary' : ''}`}
              onClick={() => {
                setWatchMode(v => !v)
                showToast(watchMode ? t('Đã thoát chế độ giám sát.', 'Exited monitor mode.') : t('Đã bật chế độ giám sát.', 'Monitor mode enabled.'))
              }}
            >
              <V40HtmlIcon name="live" />
              {watchMode ? t('Thoát giám sát', 'Exit monitor') : t('Giám sát', 'Monitor')}
            </button>
            <button type="button" className="btn primary" onClick={() => router.push('/calendar')}>
              <V40HtmlIcon name="calendar" />
              {t('Xem lịch', 'Open calendar')}
            </button>
            {canManage && (
              <button type="button" className="zb mini" onClick={() => router.push('/resources')}>
                <V40HtmlIcon name="stack" />
                {t('Điều phối Studio', 'Studio Coordinator')}
              </button>
            )}
          </div>
        </>
      }
    >
      {canManage && (
        <div className="st40-home">
          <b>{t('Studio hôm nay', 'Studio today')}</b>
          <span className="st40-chip blue">
            {studioTodayStats.used}/{studioTodayStats.total} {t('ca đã có phòng', 'shifts assigned')}
          </span>
          <span className="st40-chip amber">
            {studioTodayStats.unassigned} {t('chưa phòng', 'unassigned')}
          </span>
          <span className={`st40-chip ${studioTodayStats.clashes ? 'danger' : 'green'}`}>
            {studioTodayStats.clashes} {t('cặp trùng', 'conflicts')}
          </span>
          <button type="button" className="zb mini" onClick={() => router.push('/resources')}>
            {t('Điều phối', 'Coordinate')}
          </button>
        </div>
      )}

      <div id="p-bar">
        <div className="p-nav">
          <span className="p-new">V26</span>
          {(
            [
              ['outlook', t('Dự báo', 'Forecast'), 'activity'],
              ['priority', t('Ưu tiên', 'Priority'), 'alert'],
              ['brief', t('Báo cáo nhanh', 'Quick brief'), 'file'],
            ] as const
          ).map(([tabKey, label, icon]) => (
            <button
              key={tabKey}
              type="button"
              className={`btn small ${v26Tab === tabKey ? 'p-current' : 'ghost'}`}
              onClick={() => setV26Tab(prev => (prev === tabKey ? '' : tabKey))}
            >
              <V40HtmlIcon name={icon} />
              {label}
            </button>
          ))}
        </div>
        <div className="p-right">
          <button
            type="button"
            className="btn small ghost"
            onClick={() => window.dispatchEvent(new CustomEvent('v40:open-search'))}
          >
            <V40HtmlIcon name="search" />
            Ctrl K
          </button>
          <button type="button" className="btn small" onClick={() => setToolsModalOpen(true)}>
            <V40HtmlIcon name="settings" />
            {t('Tiện ích', 'Utilities')}
          </button>
        </div>
      </div>

      {v26Tab !== '' && (
        <div id="p-body">
          <div className="x-line">
            <div className="x-actions">
              <button type="button" className="btn small" onClick={() => setFilterModalOpen(true)}>
                <V40HtmlIcon name="filter" />
                {t('Bộ lọc', 'Filters')}
              </button>
            </div>
            <button type="button" className="btn small ghost" onClick={() => setV26Tab('')}>
              <V40HtmlIcon name="close" />
              {t('Thu gọn', 'Collapse')}
            </button>
          </div>

          {v26Tab === 'outlook' && (
            <V40XCard icon="activity" title={`${t('Dự báo nguồn lực', 'Resource forecast')} · ${upcomingShifts.length} ${t('ca', 'shifts')}`}>
              <div className="x-stats">
                <div>
                  <span>{t('Ca sắp tới', 'Upcoming')}</span>
                  <strong>{upcomingShifts.length}</strong>
                </div>
                <div>
                  <span>{t('Thiếu nhân sự', 'Shortage')}</span>
                  <strong>{shortageShifts.length}</strong>
                </div>
                <div>
                  <span>{t('Chưa có phòng', 'No Studio')}</span>
                  <strong>{periodShifts.filter(s => !s.studio && s.status !== 'cancelled').length}</strong>
                </div>
                <div>
                  <span>{t('Tỉ lệ sẵn sàng', 'Ready rate')}</span>
                  <strong>{ratioPct(periodShifts.filter(s => computeReadinessPct(s) === 100).length, periodShifts.length)}</strong>
                </div>
              </div>
              <p className="x-muted">
                {t(
                  `Tính từ ${formatMinutesHm(asOfMinutes)} ICT theo bộ lọc hiện hành (${periodLabel}).`,
                  `Calculated from ${formatMinutesHm(asOfMinutes)} ICT using active filters (${periodLabel}).`,
                )}
              </p>
            </V40XCard>
          )}

          {v26Tab === 'priority' && (
            <V40XCard icon="alert" title={`${t('Việc ưu tiên', 'Priority queue')} · ${visibleTasks.length}`}>
              {visibleTasks.length === 0 ? (
                <V40Empty title={t('Không có việc ưu tiên đang mở', 'No open priority tasks')} />
              ) : (
                <div className="oc-scroll">
                  <table className="oc-table">
                    <thead>
                      <tr>
                        <th>{t('Vấn đề', 'Issue')}</th>
                        <th>{t('Hạn', 'Due')}</th>
                        <th>{t('Phụ trách', 'Owner')}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {visibleTasks.map(tk => {
                        const targetShift = allShifts.find(s => s.id === tk.shiftId) ?? null
                        return (
                          <tr key={tk.id}>
                            <td>{tk.title}</td>
                            <td>
                              <span className={`x-tag ${tk.priority === 'high' ? 'red' : 'blue'}`}>{tk.dueLabel}</span>
                            </td>
                            <td>{tk.assigneeRole}</td>
                            <td>
                              <button
                                type="button"
                                className="btn small"
                                onClick={() => {
                                  if (targetShift) setSelectedShift(targetShift)
                                  else router.push('/notifications')
                                }}
                              >
                                {t('Xử lý', 'Handle')}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </V40XCard>
          )}

          {v26Tab === 'brief' && (
            <V40XCard icon="file" title={`${t('Tóm tắt tự động', 'Automated brief')} · ${periodLabel}`}>
              <div className="x-stats">
                <div>
                  <span>{t('Ca theo lịch', 'Scheduled')}</span>
                  <strong>{periodShifts.length}</strong>
                </div>
                <div>
                  <span>{t('Đã kết thúc', 'Completed')}</span>
                  <strong>{doneShifts.length}</strong>
                </div>
                <div>
                  <span>{t('Hoàn thành', 'Rate')}</span>
                  <strong>{ratioPct(doneShifts.length, periodShifts.length)}</strong>
                </div>
                <div>
                  <span>{t('Báo cáo xác nhận', 'Confirmed')}</span>
                  <strong>{periodShifts.filter(s => reportByShiftId.get(s.id)?.status === 'approved').length}</strong>
                </div>
              </div>
              <div className="notice">
                <V40HtmlIcon name="info" />
                <span>
                  {t(
                    `Ghi nhận đến ${formatMinutesHm(asOfMinutes)} ICT: ${liveShifts.length} ca đang live, ${shortageShifts.length} ca thiếu nhân sự.`,
                    `Recorded as of ${formatMinutesHm(asOfMinutes)} ICT: ${liveShifts.length} live shifts, ${shortageShifts.length} needing staff.`,
                  )}
                </span>
              </div>
            </V40XCard>
          )}
        </div>
      )}

      <div className={`x-page${watchMode ? ' x-tv' : ''}`} data-testid="v40-home-screen">
        <nav className="panel x-quick" aria-label={t('Truy cập nhanh', 'Quick links')}>
          {pinnedIdx.slice(0, 5).map(idx => {
            const nav = QUICK_NAVS[idx]
            if (!nav) return null
            return (
              <div key={nav.href}>
                <button type="button" className="btn ghost small" onClick={() => router.push(nav.href)}>
                  <V40HtmlIcon name={nav.icon} />
                  {language === 'en' ? nav.labelEn : nav.labelVi}
                </button>
              </div>
            )
          })}
          <button type="button" className="btn small ghost" onClick={() => setAllFeaturesOpen(true)}>
            <V40HtmlIcon name="right" />
            {t('Tất cả chức năng', 'All modules')}
          </button>
        </nav>

        <div className="x-line x-filter">
          <div className="x-actions">
            <button type="button" className="btn small icon" aria-label={t('Kỳ trước', 'Previous period')} onClick={() => movePeriod(-1)}>
              <V40HtmlIcon name="left" />
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                setAnchorDate(V40_DEMO_DAY)
                setRange('day')
              }}
            >
              {t('Hôm nay', 'Today')}
            </button>
            <button type="button" className="btn small icon" aria-label={t('Kỳ sau', 'Next period')} onClick={() => movePeriod(1)}>
              <V40HtmlIcon name="right" />
            </button>
            <input
              className="x-anchor"
              type="date"
              aria-label={t('Đi tới ngày', 'Go to date')}
              value={focusDate}
              onChange={e => e.target.value && setAnchorDate(e.target.value)}
            />
            <div className="group" role="group" aria-label={t('Kỳ tổng quan', 'Overview range')}>
              {(
                [
                  ['day', t('Ngày', 'Day')],
                  ['week', t('Tuần', 'Week')],
                  ['month', t('Tháng', 'Month')],
                  ['table', t('Khoảng ngày', 'Date range')],
                ] as const
              ).map(([k, lbl]) => (
                <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)}>
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          <div className="x-actions">
            <button type="button" className="btn small" onClick={() => setFilterModalOpen(true)}>
              <V40HtmlIcon name="filter" /> {t('Bộ lọc', 'Filters')}
              {brandFilter ? ' (1)' : ''}
            </button>
            <button type="button" className="btn small" onClick={() => setPresetModalOpen(true)}>
              <V40HtmlIcon name="folder" /> {t('Đã lưu', 'Presets')}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                shiftsQuery.retry()
                showToast(t('Đã làm mới dữ liệu tổng quan.', 'Overview refreshed.'))
              }}
            >
              <V40HtmlIcon name="refresh" /> {t('Làm mới', 'Refresh')}
            </button>
          </div>
        </div>

        {brandFilter && (
          <div className="x-actions">
            <button type="button" className="chip small" onClick={() => setBrandFilter('')}>
              {t('Thương hiệu', 'Brand')}: {brandFilter} ×
            </button>
            <button type="button" className="btn small ghost" onClick={() => setBrandFilter('')}>
              {t('Xóa lọc', 'Clear filters')}
            </button>
          </div>
        )}

        {!canManage && (
          <V40XCard
            icon="clock"
            title={t('Ca tiếp theo', 'Next shift')}
            right={
              <button type="button" className="btn small primary" onClick={() => router.push('/calendar?tab=attendance')}>
                {t('Chấm công', 'Attendance')}
              </button>
            }
          >
            {myNextShift ? (
              <button type="button" className="x-row" onClick={() => setSelectedShift(myNextShift)}>
                <V40BrandMark brandName={myNextShift.brandName} size="mini" />
                <span>
                  <b>{myNextShift.brandName}</b>
                  <small className="x-muted">
                    {formatDayMonthVn(myNextShift.date)} · {formatTimeRangeVn(myNextShift.startMinute, myNextShift.endMinute, language)}
                  </small>
                </span>
                <V40StatusBadge status={myNextShift.status} language={language} />
              </button>
            ) : (
              <V40Empty title={t('Chưa có ca trong kỳ', 'No upcoming shifts')} />
            )}
          </V40XCard>
        )}

        <div className="sd-kpis oc-kpis x-kpis">
          {kpiCards.map(card => (
            <button
              key={card.label}
              type="button"
              className="panel sd-kpi"
              onClick={() => setKpiListModal({ title: card.label, shifts: card.list })}
            >
              <span className={`sd-kpi-icon ${card.tone}`}>
                <V40HtmlIcon name={card.icon} />
              </span>
              <div>
                <span>{card.label}</span>
                <strong>{card.value}</strong>
                <small>{card.sub}</small>
              </div>
              {card.spark && (
                <svg className="x-spark" viewBox="0 0 54 20" aria-hidden="true">
                  <polyline fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" points={card.pointsAttr} />
                </svg>
              )}
            </button>
          ))}
        </div>

        {zoneOrder
          .filter(k => !hiddenZones.includes(k))
          .map(k => (
            <div key={k} className="x-zone">
              {renderZone(k)}
            </div>
          ))}
      </div>

      <V40Dialog
        open={allFeaturesOpen}
        onClose={() => setAllFeaturesOpen(false)}
        title={t('Tất cả chức năng', 'All features')}
        subtitle={t('Ghim tối đa 5 mục trên thanh truy cập nhanh.', 'Pin up to 5 items to quick bar.')}
        rootLabel={t('Tổng quan', 'Overview')}
      >
        <div className="x-all">
          {QUICK_NAVS.map((nav, idx) => {
            const pinned = pinnedIdx.includes(idx)
            return (
              <div key={nav.href}>
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => {
                    setAllFeaturesOpen(false)
                    router.push(nav.href)
                  }}
                >
                  <V40HtmlIcon name={nav.icon} />
                  {language === 'en' ? nav.labelEn : nav.labelVi}
                </button>
                <button
                  type="button"
                  className={`btn small${pinned ? ' primary' : ''}`}
                  onClick={() => {
                    if (pinned) setPinnedIdx(prev => prev.filter(i => i !== idx))
                    else if (pinnedIdx.length < 5) setPinnedIdx(prev => [...prev, idx])
                    else showToast(t('Đã ghim đủ 5 chức năng.', 'Max 5 pinned links reached.'), 'warning')
                  }}
                >
                  {pinned ? t('Bỏ ghim', 'Unpin') : t('Ghim', 'Pin')}
                </button>
              </div>
            )
          })}
        </div>
      </V40Dialog>

      <V40Dialog
        open={layoutModalOpen}
        onClose={() => setLayoutModalOpen(false)}
        title={t('Tùy chỉnh Tổng quan', 'Customize Overview')}
        subtitle={t('Chọn nội dung và thứ tự cho tài khoản này.', 'Select visible sections and ordering.')}
        rootLabel={t('Tổng quan', 'Overview')}
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setZoneOrder(DEFAULT_ORDER)
                setHiddenZones([])
                showToast(t('Đã khôi phục bố cục mặc định.', 'Layout restored.'))
              }}
            >
              {t('Mặc định', 'Reset')}
            </button>
            <button type="button" className="btn primary" onClick={() => setLayoutModalOpen(false)}>
              {t('Đóng', 'Close')}
            </button>
          </>
        }
      >
        <div className="stack">
          {zoneOrder.map(k => {
            const visible = !hiddenZones.includes(k)
            const labelMap: Record<HomeZoneKey, string> = {
              plan: t('Lịch vận hành & Cảnh báo', 'Operations Schedule & Alerts'),
              health: t('Sức khỏe vận hành & Nhân sự', 'Health & Workforce'),
              totals: t('Tổng quan toàn ứng dụng', 'Application Totals'),
              recent: t('Ca sắp tới, Báo cáo & Thương hiệu', 'Upcoming, Reports & Brands'),
              trend: t('Xu hướng vận hành', 'Operations Trend'),
              activity: t('Hoạt động & Nhật ký', 'Activity & Audit Log'),
            }
            return (
              <div key={k} className="x-line">
                <label className="x-checkbox">
                  <input
                    type="checkbox"
                    checked={visible}
                    onChange={e =>
                      setHiddenZones(prev => (e.target.checked ? prev.filter(x => x !== k) : [...prev, k]))
                    }
                  />
                  {labelMap[k]}
                </label>
              </div>
            )
          })}
        </div>
      </V40Dialog>

      <V40Dialog
        open={filterModalOpen}
        onClose={() => setFilterModalOpen(false)}
        title={t('Bộ lọc Tổng quan', 'Overview Filters')}
        rootLabel={t('Tổng quan', 'Overview')}
        footer={
          <button type="button" className="btn primary" onClick={() => setFilterModalOpen(false)}>
            {t('Áp dụng', 'Apply')}
          </button>
        }
      >
        <label className="field">
          {t('Lọc theo thương hiệu', 'Filter by brand')}
          <select value={brandFilter} onChange={e => setBrandFilter(e.target.value)}>
            <option value="">{t('Tất cả thương hiệu', 'All brands')}</option>
            {[...new Set(allShifts.map(s => s.brandName))].map(b => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
      </V40Dialog>

      <V40Dialog
        open={presetModalOpen}
        onClose={() => setPresetModalOpen(false)}
        title={t('Bộ lọc đã lưu', 'Saved Presets')}
        rootLabel={t('Tổng quan', 'Overview')}
      >
        <div className="stack">
          {presets.map((p, i) => (
            <div key={p.name} className="x-line">
              <b>{p.name}</b>
              <div className="x-actions">
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    setRange(p.range)
                    setBrandFilter(p.brand)
                    setPresetModalOpen(false)
                  }}
                >
                  {t('Áp dụng', 'Apply')}
                </button>
                <button
                  type="button"
                  className="btn small danger-button"
                  onClick={() => setPresets(prev => prev.filter((_, idx) => idx !== i))}
                >
                  {t('Xóa', 'Delete')}
                </button>
              </div>
            </div>
          ))}
          <div className="x-actions">
            <input
              className="control"
              placeholder={t('Tên bộ lọc mới…', 'New preset name…')}
              value={newPresetName}
              onChange={e => setNewPresetName(e.target.value)}
            />
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                const trimmed = newPresetName.trim()
                if (!trimmed) return
                setPresets(prev => [...prev, { name: trimmed, range, brand: brandFilter }])
                setNewPresetName('')
                showToast(t('Đã lưu bộ lọc.', 'Preset saved.'))
              }}
            >
              {t('Lưu', 'Save')}
            </button>
          </div>
        </div>
      </V40Dialog>

      <V40Dialog
        open={toolsModalOpen}
        onClose={() => setToolsModalOpen(false)}
        title={t('Tiện ích không gian làm việc', 'Workspace Utilities')}
        rootLabel={t('Tổng quan', 'Overview')}
      >
        <div className="stack">
          <div className="x-actions">
            <button
              type="button"
              className="btn small"
              onClick={() => {
                setToolsModalOpen(false)
                window.dispatchEvent(new CustomEvent('v40:open-search'))
              }}
            >
              {t('Tìm nhanh', 'Quick search')}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                setToolsModalOpen(false)
                setPresetModalOpen(true)
              }}
            >
              {t('Bộ lọc cá nhân & nhóm', 'Saved views')}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                setToolsModalOpen(false)
                router.push('/audit')
              }}
            >
              {t('Nhật ký', 'Audit log')}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                void setDensity(density === 'compact' ? 'standard' : 'compact')
              }}
            >
              {density === 'compact' ? t('Mật độ Chuẩn', 'Standard density') : t('Mật độ Gọn', 'Compact density')}
            </button>
            {canManage && (
              <button
                type="button"
                className="btn small danger-button"
                onClick={() => {
                  setToolsModalOpen(false)
                  void resetDemo()
                }}
              >
                {t('Đặt lại dữ liệu mẫu', 'Reset demo data')}
              </button>
            )}
          </div>
          <div className="notice">
            <V40HtmlIcon name="info" />
            <span>
              {t(
                'Đã lưu cục bộ trên trình duyệt này. Dữ liệu mẫu dùng chung giữa ba vai trò.',
                'Saved locally in this browser. Demo store is shared across all three roles.',
              )}
            </span>
          </div>
        </div>
      </V40Dialog>

      <V40Dialog
        open={trendCustomModalOpen}
        onClose={() => setTrendCustomModalOpen(false)}
        title={t('Kỳ xu hướng', 'Trend Window')}
        subtitle={t('Chọn tối đa 90 ngày.', 'Select up to 90 days.')}
        rootLabel={t('Tổng quan', 'Overview')}
        footer={
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              const parsed = Math.max(1, Math.min(90, Number(customTrendInput) || 7))
              setTrendDays(parsed)
              setTrendCustomModalOpen(false)
            }}
          >
            {t('Áp dụng', 'Apply')}
          </button>
        }
      >
        <label className="field">
          {t('Số ngày xu hướng (1–90)', 'Days in trend (1–90)')}
          <input
            type="number"
            min={1}
            max={90}
            value={customTrendInput}
            onChange={e => setCustomTrendInput(e.target.value)}
          />
        </label>
      </V40Dialog>

      <V40Dialog
        open={Boolean(kpiListModal)}
        onClose={() => setKpiListModal(null)}
        title={kpiListModal?.title ?? ''}
        subtitle={`${kpiListModal?.shifts.length ?? 0} ${t('ca trong danh sách', 'shifts')}`}
        rootLabel={t('Tổng quan', 'Overview')}
      >
        <div className="stack">
          {kpiListModal?.shifts.length ? (
            kpiListModal.shifts.map(s => (
              <button
                key={s.id}
                type="button"
                className="x-row"
                onClick={() => {
                  setKpiListModal(null)
                  setSelectedShift(s)
                }}
              >
                <V40BrandMark brandName={s.brandName} size="mini" />
                <span>
                  <b>{s.title}</b>
                  <small className="x-muted">
                    {formatDateVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute, language)}
                  </small>
                </span>
                <V40StatusBadge status={s.status} language={language} />
              </button>
            ))
          ) : (
            <V40Empty />
          )}
        </div>
      </V40Dialog>

      {selectedShift && (
        <V40ShiftDetailModal
          shift={selectedShift}
          onClose={() => setSelectedShift(null)}
          onEdit={s => {
            setSelectedShift(null)
            setEditingShift(s)
          }}
        />
      )}

      {editingShift && (
        <V40ShiftFormModal
          open
          initialShift={editingShift}
          onClose={() => setEditingShift(null)}
        />
      )}
    </V40MainFrame>
  )
}
