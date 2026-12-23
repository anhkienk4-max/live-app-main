'use client'

import { useRouter } from 'next/navigation'
import Link from 'next/link'
import * as React from 'react'
import { addDays, endOfMonth, format, startOfMonth, subMonths } from 'date-fns'
import { reportService, shiftRegistrationService, shiftService, swapRequestService, currentUserService, getShiftRoleCapacities } from '@/lib/services/dataService'
import { auditService } from '@/lib/services/auditService'
import { isWithinLiveWindow, nextScheduledLive, summarizeStaffing } from '@/lib/ui/dashboard-live-status'
import { useCurrentTime } from '@/lib/hooks/useCurrentTime'
import type { AuditLog } from '@/lib/types/database.types'
import { getAuthMode } from '@/lib/auth/authMode'
import { Brand, Campaign, Platform, Report, Shift, ShiftRegistration, SwapRequest, User } from '@/lib/types/database.types'
import { useTranslation, type TranslationKey } from '@/lib/i18n'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import { getOperationalReferences, operationalReferenceIdentity } from '@/lib/services/operationalReferences'
import { readTransientData } from '@/lib/services/transientDataCache'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { invalidatePageCache } from '@/lib/services/operationsPageCache'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { PageLoadError } from '@/components/ui/page-load-error'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { getSwapUiActions } from '@/lib/utils/swapUi'
import { getMemberAssignedShifts, getLeaderPendingRegistrations, getLeaderPendingReports, getLeaderPendingSwaps } from '@/lib/ui/dashboard-role-data'
import { Lock, ChevronDown, ChevronUp } from 'lucide-react'
import type {
  UpcomingShiftItem,
  V40StudioTodaySummary,
  V40HealthMetricRow,
  V40BrandPerformanceRow,
  V40TrendPoint,
  V40PeriodActivityRow,
} from './presentation/admin/AdminDashboardView'
import type { V40TimelineShiftItem } from '@/components/ui/v40/V40OperationalTimeline'
import { deriveDataQualityAttention } from '@/lib/ui/operational-attention'
import { selectLatestDashboardItems } from '@/lib/ui/dashboard-recent-items'
import { getAllIssues } from '@/lib/utils/dataQuality'
import { filterNav, getNavigationForRole } from '@/lib/ui/role-ux'
import { filterWorkforceNavigation } from '@/lib/ui/workforceNavigation'
import { ShiftDetailModal } from '@/components/features/shifts/ShiftDetailModal'
import { AdminDashboardView } from './presentation/admin/AdminDashboardView'
import { LeaderDashboardView } from './presentation/leader/LeaderDashboardView'
import { MemberDashboardView } from './presentation/member/MemberDashboardView'

type Preset = 'today' | 'yesterday' | '7d' | '30d' | 'thisMonth' | 'lastMonth' | 'custom'
type Filters = { preset: Preset; start: string; end: string; brandIds: string[]; platformIds: string[]; campaignIds: string[]; hostIds: string[]; supportIds: string[]; technicalIds: string[] }
const dateValue = (date: Date) => format(date, 'yyyy-MM-dd')
const rangeFor = (preset: Exclude<Preset, 'custom'>) => {
  const today = new Date(`${getCurrentBusinessDate()}T00:00:00`)
  if (preset === 'today') return { start: dateValue(today), end: dateValue(today) }
  if (preset === 'yesterday') return { start: dateValue(addDays(today, -1)), end: dateValue(addDays(today, -1)) }
  if (preset === '7d') return { start: dateValue(addDays(today, -6)), end: dateValue(today) }
  if (preset === '30d') return { start: dateValue(addDays(today, -29)), end: dateValue(today) }
  if (preset === 'thisMonth') return { start: dateValue(startOfMonth(today)), end: dateValue(today) }
  const previous = subMonths(today, 1)
  return { start: dateValue(startOfMonth(previous)), end: dateValue(endOfMonth(previous)) }
}
const initialFilters = (): Filters => ({ preset: '30d', ...rangeFor('30d'), brandIds: [], platformIds: [], campaignIds: [], hostIds: [], supportIds: [], technicalIds: [] })

type WidgetErrors = {
  reports?: boolean
  swaps?: boolean
  registrations?: boolean
}

type DashboardDataset = {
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
  studioSummary?: V40StudioTodaySummary | null
  widgetErrors?: WidgetErrors
}

export function calculateAggregate(reports: Array<Record<string, unknown>>, key: 'revenue' | 'orders'): number | null {
  const numeric = reports.map(r => r[key]).filter((v): v is number => typeof v === 'number')
  if (!numeric.length) return null
  return numeric.reduce((acc, v) => acc + v, 0)
}

function DashboardRoleSkeleton({ role }: { role: string }) {
  return (
    <div className="space-y-4 pt-4" data-testid="content-skeleton">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-5">
        {Array.from({ length: role === 'admin' ? 6 : 4 }).map((_, i) => (
          <div key={`kpi-${i}`} className="v40-card p-3 flex flex-col justify-center">
            <Skeleton className="h-3.5 w-20 mb-2" />
            <Skeleton className="h-7 w-16 mb-1.5" />
            <Skeleton className="h-3 w-24" />
          </div>
        ))}
      </div>
      {role === 'admin' && (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
          <Skeleton className="h-72 w-full rounded-[9px]" />
          <Skeleton className="h-72 w-full rounded-[9px]" />
        </div>
      )}
      {role === 'leader' && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Skeleton className="h-64 w-full rounded-[9px]" />
          <Skeleton className="h-64 w-full rounded-[9px]" />
        </div>
      )}
      {role === 'member' && (
        <Skeleton className="h-56 w-full rounded-[9px]" />
      )}
    </div>
  )
}

function nameFor<T extends { id: string; name?: string; full_name?: string }>(items: T[], id: string): string {
  const item = items.find(i => i.id === id)
  return item?.name || item?.full_name || '—'
}

function shiftStatusLabel(status: Shift['status']): string {
  switch (status) {
    case 'scheduled': return 'Đã lên lịch'
    case 'preparing': return 'Đang chuẩn bị'
    case 'live': return 'Đang live'
    case 'paused': return 'Tạm dừng'
    case 'completed': return 'Hoàn thành'
    case 'cancelled': return 'Đã hủy'
    default: return status
  }
}

export function DashboardOverview() {
  const { currentUser, capabilities, effectivePermissions, loading: capabilitiesLoading, error: capabilitiesError, reload: reloadCapabilities } = useWorkforceCapabilities()
  const [filters, setFilters] = React.useState<Filters | null>(null)
  const [data, setData] = React.useState<DashboardDataset | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [isRefreshing, setIsRefreshing] = React.useState(false)
  const [loadError, setLoadError] = React.useState<unknown>(null)
  const [completedViewKey, setCompletedViewKey] = React.useState('')
  const [early, setEarly] = React.useState<{ key: string; items: Shift[] } | null>(null)
  const sequence = React.useRef(0)
  const lastLoadedKey = React.useRef('')
  const lastLoadedFilters = React.useRef<Filters | null>(null)
  const dataRef = React.useRef<DashboardDataset | null>(null)

  React.useEffect(() => {
    dataRef.current = data
  }, [data])

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setFilters(initialFilters()))
    return () => cancelAnimationFrame(frame)
  }, [])

  const identity = currentUser ? operationalReferenceIdentity(currentUser) : ''
  const filterKey = filters ? JSON.stringify({ preset: filters.preset, start: filters.start, end: filters.end }) : ''
  const viewKey = `${identity}|${filterKey}`

  const loadData = React.useCallback(async (force = true) => {
    if (!currentUser || !filters) return
    const request = ++sequence.current
    const isSameActor = Boolean(dataRef.current) && lastLoadedKey.current.split('|')[0] === identity
    const isSameFilter = lastLoadedFilters.current?.start === filters.start && lastLoadedFilters.current?.end === filters.end

    if (force && (!dataRef.current || !isSameActor)) {
      setLoading(true)
    } else if (isSameActor) {
      setIsRefreshing(true)
    }
    setLoadError(null)
    if (!force) invalidatePageCache()

    try {
      const today = getCurrentBusinessDate()
      const from = filters.start < today ? filters.start : today
      const to = filters.end > today ? filters.end : today

      const readDashboard = () => withReadDeadline<DashboardDataset>(async (signal) => readTransientData<DashboardDataset>(identity, `dashboard:v40:${viewKey}`, async () => {
        let reportsError = false
        let latestReportsError = false
        let swapPageError = false
        let scopeSwapsError = false
        const canReviewReports = hasPermission(currentUser, 'reports.review')
        const canViewStudio = hasPermission(currentUser, 'shifts.assign_staff') || hasPermission(currentUser, 'shifts.edit')

        const upcoming = (resolveSystemPermission(currentUser) === 'member'
          ? shiftService.getRegistrationPage('mine', { page: 1, pageSize: 20, filters: { from: today } }, signal)
          : shiftService.getCalendarPage({ page: 1, pageSize: 20, filters: { from: today } }, signal)
        ).then(visible => {
          if (!signal.aborted && request === sequence.current) setEarly({key:viewKey, items:visible.items})
          return visible
        })

        const [refs, future] = await Promise.all([
          getOperationalReferences(currentUser),
          upcoming,
        ])

        if (!signal.aborted && request === sequence.current && !(isSameActor && isSameFilter)) {
          setData({
            shifts: future.items,
            reports: null,
            latestReports: null,
            ...refs,
            latestBrands: hasPermission(currentUser, 'brands.manage') ? refs.brands.slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id)).slice(0, 5) : null,
            registrations: null,
            swapRequests: null,
            studioSummary: null,
            widgetErrors: { reports: false, swaps: false, registrations: false },
          })
        }

        const studioPromise: Promise<V40StudioTodaySummary | null> = canViewStudio
          ? fetch(`/api/studio?date=${encodeURIComponent(today)}`, { credentials: 'same-origin' })
              .then(async (res) => {
                if (!res.ok) return null
                const payload = await res.json().catch(() => null)
                const todayShifts = (payload?.shifts ?? []) as Array<{ studio?: string | null; status?: string }>
                const bookings = (payload?.bookings ?? []) as Array<{ room_id: string; booking_date: string; start_minute: number; end_minute: number; status?: string }>
                const activeToday = todayShifts.filter(s => s.status !== 'cancelled')
                const roomed = activeToday.filter(s => Boolean(s.studio && String(s.studio).trim())).length
                let conflicts = 0
                const dayBookings = bookings.filter(b => b.booking_date === today && b.status !== 'cancelled')
                for (let i = 0; i < dayBookings.length; i++) {
                  for (let j = i + 1; j < dayBookings.length; j++) {
                    if (dayBookings[i].room_id === dayBookings[j].room_id && dayBookings[i].start_minute < dayBookings[j].end_minute && dayBookings[j].start_minute < dayBookings[i].end_minute) {
                      conflicts++
                    }
                  }
                }
                return {
                  totalTodayShifts: activeToday.length,
                  roomedShifts: roomed,
                  unroomedShifts: Math.max(0, activeToday.length - roomed),
                  conflictPairs: conflicts,
                }
              })
              .catch(() => null)
          : Promise.resolve(null)

        const [rangeShifts, reportsResult, latestReportsResult, swapPageResult, scopeSwapsResult, studioSummary] = await Promise.all([
          resolveSystemPermission(currentUser) === 'member' ? shiftService.getRegistrationPage('mine', { page: 1, pageSize: 50, filters: { from, to } }).then(p => p.items) : shiftService.getAllFiltered({ from, to }),
          (resolveSystemPermission(currentUser) === 'member'
            ? Promise.resolve([] as Report[])
            : reportService.getAllFiltered({ from, to })
          ).catch(() => { reportsError = true; return null }),
          canReviewReports ? reportService.getFilteredPage({ page: 1, pageSize: 10, filters: {} }).catch(() => { latestReportsError = true; return null }) : Promise.resolve(null),
          swapRequestService.getPage({ page: 1, pageSize: 10, filters: { statuses: ['pending', 'accepted'] } }).catch(() => { swapPageError = true; return null }),
          swapRequestService.getAllFiltered({ from, to }).catch(() => { scopeSwapsError = true; return null }),
          studioPromise,
        ])

        const previewIds = [...new Set((swapPageResult?.items ?? []).flatMap(swap => [swap.shift_id, swap.target_shift_id].filter((id): id is string => !!id)))]
        const related = previewIds.length ? await shiftService.getAllFiltered({ shiftIds: previewIds }).catch(() => [] as Shift[]) : []
        let nextLeaderShift: Shift | undefined
        if (resolveSystemPermission(currentUser) === 'leader') {
          nextLeaderShift = nextScheduledLive(future.items, Date.now())
          for (let page = 2; !nextLeaderShift && (page - 1) * future.pageSize < future.total; page++) {
            signal.throwIfAborted()
            const nextPage = await shiftService.getCalendarPage({ page, pageSize: future.pageSize, filters: { from: today, statuses: ['scheduled', 'preparing'] } }, signal)
            if (nextPage.page !== page || nextPage.total !== future.total) throw new Error('DASHBOARD_COLLECTION_CHANGED')
            nextLeaderShift = nextScheduledLive(nextPage.items, Date.now())
          }
        }
        const shifts = [...new Map([...rangeShifts, ...future.items, ...related, ...(nextLeaderShift ? [nextLeaderShift] : [])].map(shift => [shift.id, shift])).values()]

        let activity: AuditLog[] | null = null
        if ((resolveSystemPermission(currentUser) === 'admin' && hasPermission(currentUser, 'audit.view')) || (resolveSystemPermission(currentUser) === 'leader' && hasPermission(currentUser, 'audit.view_team'))) {
          try {
            const brandsInScope = [...new Set(shifts.map(shift => shift.brand_id).filter(Boolean))]
            const page = await auditService.getAuditHistoryPage({
              user: currentUser,
              pageSize: 15,
              filters: { from, to, ...(resolveSystemPermission(currentUser) === 'leader' ? { brand_id: brandsInScope.slice(0, 50) } : {}) },
            })
            activity = page.items.slice(0, 8)
          } catch { activity = null }
        }

        let registrationsError = false
        const registrationsResult = await shiftRegistrationService.getForShifts(shifts.map(shift => shift.id)).catch(() => {
          registrationsError = true
          return null
        })

        const swapRequests = (swapPageError && scopeSwapsError) ? null : [
          ...new Map([...(scopeSwapsResult ?? []), ...(swapPageResult?.items ?? [])].map(swap => [swap.id, swap])).values()
        ]

        signal.throwIfAborted()
        return {
          shifts,
          reports: reportsError ? null : reportsResult,
          latestReports: latestReportsError ? null : (latestReportsResult?.items ?? []),
          ...refs,
          latestBrands: hasPermission(currentUser, 'brands.manage') ? refs.brands.slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id)).slice(0, 5) : null,
          registrations: registrationsError ? null : registrationsResult,
          swapRequests,
          activity,
          studioSummary,
          widgetErrors: {
            reports: reportsError,
            swaps: swapPageError || scopeSwapsError,
            registrations: registrationsError,
          },
        } satisfies DashboardDataset
      }, async () => {
        signal.throwIfAborted()
        if (getAuthMode() !== 'supabase') return true
        const actor = await currentUserService.getCurrent()
        signal.throwIfAborted()
        return !!actor && operationalReferenceIdentity(actor) === identity
      }), 30_000)

      let result: DashboardDataset
      try {
        result = await readDashboard()
      } catch (error) {
        if (!(error instanceof Error && error.message === 'CACHE_INVALIDATED' && request === sequence.current)) throw error
        result = await readDashboard()
      }
      if (request !== sequence.current) return
      setData(result)
      lastLoadedKey.current = viewKey
      setCompletedViewKey(viewKey)
      lastLoadedFilters.current = filters
    } catch (error) {
      if (request === sequence.current) setLoadError(error)
    } finally {
      if (request === sequence.current) {
        setLoading(false)
        setIsRefreshing(false)
      }
    }
  }, [currentUser, filters, identity, filterKey, viewKey])

  const retryWidget = React.useCallback(async (widget: 'reports' | 'swaps' | 'registrations') => {
    if (!currentUser || !filters) return
    const today = getCurrentBusinessDate()
    const from = filters.start < today ? filters.start : today
    const to = filters.end > today ? filters.end : today
    try {
      if (widget === 'reports') {
        const fetched = await reportService.getAllFiltered({ from, to })
        setData(cur => cur ? { ...cur, reports: fetched, widgetErrors: { ...cur.widgetErrors, reports: false } } : cur)
      } else if (widget === 'swaps') {
        const [page, list] = await Promise.all([
          swapRequestService.getPage({ page: 1, pageSize: 10, filters: { statuses: ['pending', 'accepted'] } }),
          swapRequestService.getAllFiltered({ from, to }),
        ])
        const combined = [...new Map([...list, ...page.items].map(s => [s.id, s])).values()]
        setData(cur => cur ? { ...cur, swapRequests: combined, widgetErrors: { ...cur.widgetErrors, swaps: false } } : cur)
      } else if (widget === 'registrations') {
        if (!data) return
        const regs = await shiftRegistrationService.getForShifts(data.shifts.map(s => s.id))
        setData(cur => cur ? { ...cur, registrations: regs, widgetErrors: { ...cur.widgetErrors, registrations: false } } : cur)
      }
    } catch {
      /* Retry stays silent */
    }
  }, [currentUser, filters, data])

  useShiftChangeRefresh(() => loadData(false))
  React.useEffect(() => {
    const seq = sequence
    const frame = requestAnimationFrame(() => { if (currentUser) void loadData(true) })
    return () => { cancelAnimationFrame(frame); seq.current++ }
  }, [currentUser, loadData])

  if (capabilitiesError) return <div data-route-readiness="error"><PageLoadError error={capabilitiesError} onRetry={reloadCapabilities} /></div>
  if (loadError && completedViewKey !== viewKey) return <div data-route-readiness="error"><PageLoadError error={loadError} onRetry={() => void loadData()} /></div>

  if ((loading && !data) || !data || !currentUser) {
    if (!currentUser) return <div className="space-y-3" data-testid="dashboard-progressive-shell" data-route-readiness="pending"><DashboardRoleSkeleton role="admin" /></div>
    return (
      <div className="space-y-3" data-testid="dashboard-progressive-shell" data-route-readiness="pending">
        {early?.key === viewKey && (
          <section className="v40-card p-4" data-testid="dashboard-visible-first">
            <h2 className="text-sm font-semibold">Ca livestream sắp tới</h2>
            <p className="mt-1 text-xs text-muted-foreground">Đang tải số liệu tổng hợp. Danh sách ca được xác nhận từ server.</p>
            {early.items.length ? (
              <ul className="mt-3 divide-y text-sm">
                {early.items.slice(0, 10).map(shift => (
                  <li key={shift.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="font-medium">{shift.title}</span>
                    <span className="text-muted-foreground tnum">{shift.date} · {shift.start_time}–{shift.end_time}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-3 text-sm text-muted-foreground">Không có ca sắp tới trong trang đầu.</p>}
          </section>
        )}
        <DashboardRoleSkeleton role={currentUser ? resolveSystemPermission(currentUser) : 'admin'} />
      </div>
    )
  }

  return (
    <div className="relative min-w-0" data-route-readiness={capabilitiesLoading || completedViewKey !== viewKey ? 'pending' : 'ready'}>
      {isRefreshing && (
        <div className="sticky top-0 z-20 w-full bg-blue-500/10 border-b border-blue-200/50 px-3 py-1.5 text-xs text-blue-700 font-medium flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-blue-600 animate-pulse" />
          Đang cập nhật dữ liệu vận hành mới nhất...
        </div>
      )}
      <DashboardWorkspace
        data={data}
        currentUser={currentUser}
        workforceCapabilities={capabilities}
        effectivePermissions={effectivePermissions}
        onUpdate={() => loadData(false)}
        filterState={filters}
        onFilterChange={setFilters}
        onRetryWidget={retryWidget}
      />
    </div>
  )
}

export function DashboardWorkspace({
  data,
  currentUser,
  workforceCapabilities,
  effectivePermissions: _effectivePermissions,
  onUpdate,
  filterState,
  onFilterChange,
  onRetryWidget,
}: {
  data: DashboardDataset
  currentUser: User
  workforceCapabilities?: ReturnType<typeof useWorkforceCapabilities>['capabilities']
  effectivePermissions?: ReturnType<typeof useWorkforceCapabilities>['effectivePermissions']
  onUpdate: () => void | Promise<void>
  filterState?: Filters | null
  onFilterChange?: React.Dispatch<React.SetStateAction<Filters | null>>
  onRetryWidget?: (widget: 'reports' | 'swaps' | 'registrations') => void
}) {
  const router = useRouter()
  const now = useCurrentTime()
  const { t } = useTranslation()
  const [localFilters, setLocalFilters] = React.useState<Filters | null>(null)
  const filters = filterState ?? localFilters
  const setFilters = onFilterChange ?? setLocalFilters
  const [showFilters, setShowFilters] = React.useState(false)
  const [selectedShift, setSelectedShift] = React.useState<Shift | null>(null)
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setLocalFilters(initialFilters()))
    return () => cancelAnimationFrame(frame)
  }, [])

  if (!filters) return <ContentSkeleton />
  const role = resolveSystemPermission(currentUser)
  const baseNav = filterNav(getNavigationForRole(role), currentUser)
  const visibleFeatures = (workforceCapabilities !== undefined
    ? filterWorkforceNavigation(baseNav, workforceCapabilities ?? undefined)
    : baseNav
  ).filter(item => item.href !== '/')

  const setPreset = (preset: Exclude<Preset, 'custom'>) => setFilters(current => ({ ...(current ?? initialFilters()), preset, ...rangeFor(preset) }))
  const stepDate = (deltaDays: number) => {
    setFilters(cur => {
      const base = cur ?? initialFilters()
      const nextStart = format(addDays(new Date(`${base.start}T00:00:00`), deltaDays), 'yyyy-MM-dd')
      const nextEnd = format(addDays(new Date(`${base.end}T00:00:00`), deltaDays), 'yyyy-MM-dd')
      return { ...base, preset: 'custom', start: nextStart, end: nextEnd }
    })
  }

  const dashboardFeatureLinks = <DashboardFeatureLinks items={visibleFeatures} role={role} t={(key, vars) => t(key as TranslationKey, vars)} />
  const props: CommonProps = {
    ...data,
    now,
    latestReports: data.latestReports ?? null,
    latestBrands: data.latestBrands ?? null,
    filters,
    setFilters,
    showFilters,
    setShowFilters,
    currentUser,
    t: (key, variables) => t(key as TranslationKey, variables),
    setPreset,
    stepDate,
    setSelectedShift,
    onRefresh: onUpdate,
    widgetErrors: data.widgetErrors,
    onRetryWidget,
    dashboardFeatureLinks,
  }

  return (
    <div>
      {role === 'admin' && <AdminDashboard {...props} />}
      {role === 'leader' && <LeaderDashboard {...props} />}
      {role === 'member' && <MemberDashboard {...props} />}
      {selectedShift && (
        <ShiftDetailModal
          open
          shift={selectedShift}
          brands={data.brands}
          platforms={data.platforms}
          campaigns={data.campaigns}
          users={data.users}
          allRegistrations={data.registrations ?? []}
          onOpenChange={open => !open && setSelectedShift(null)}
          onUpdate={onUpdate}
          onEdit={() => { const shiftId = selectedShift.id; setSelectedShift(null); router.push(`/shifts?edit_shift_id=${encodeURIComponent(shiftId)}`) }}
          onDelete={() => { setSelectedShift(null); void onUpdate() }}
        />
      )}
    </div>
  )
}

const ROLE_FEATURE_PRIORITY: Record<string, string[]> = {
  admin: ['/shifts', '/calendar', '/staffing', '/payroll', '/reports'],
  leader: ['/shifts', '/calendar', '/staffing', '/registration', '/swaps'],
  member: ['/calendar', '/swaps', '/payroll', '/shifts', '/profile'],
}

function DashboardFeatureLinks({ items, role, t }: { items: ReturnType<typeof filterNav>; role: string; t: (key: string, variables?: Record<string, string | number>) => string }) {
  const [expanded, setExpanded] = React.useState(false)
  const priorityList = ROLE_FEATURE_PRIORITY[role] || ROLE_FEATURE_PRIORITY.admin

  const sortedItems = React.useMemo(() => {
    return [...items].sort((a, b) => {
      const aPath = a.href.split('?')[0]
      const bPath = b.href.split('?')[0]
      const aIndex = priorityList.indexOf(aPath)
      const bIndex = priorityList.indexOf(bPath)
      if (aIndex !== -1 && bIndex !== -1) return aIndex - bIndex
      if (aIndex !== -1) return -1
      if (bIndex !== -1) return 1
      return 0
    })
  }, [items, priorityList])

  const displayedItems = expanded ? sortedItems : sortedItems.slice(0, 5)

  return (
    <section aria-labelledby="dashboard-available-features" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="dashboard-available-features" className="sr-only">{t('dashboardAvailableFeatures')}</h2>
        <div id="dashboard-feature-grid" className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {displayedItems.map(item => {
            const Icon = item.icon
            const label = t((item.labelKey ?? item.name.toLowerCase()) as TranslationKey)
            const locked = item.accessStatus === 'restricted' || item.accessStatus === 'unavailable' || item.accessStatus === 'pending'
            const accessLabel = item.accessStatus === 'read_only' ? t('readOnly') : locked ? t('accessRestricted') : label
            return (
              <Link
                key={`${item.href}:${item.name}`}
                href={item.href}
                title={`${label} (${accessLabel})`}
                data-access-status={item.accessStatus || 'available'}
                className="flex min-h-9 min-w-0 items-center justify-between gap-2 rounded-[7px] border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-[12.5px] font-medium text-[#0f172a] hover:border-[#93c5fd] hover:bg-[#f8fafc] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" />
                  <span className="truncate">{label}</span>
                </span>
                {locked && <Lock aria-hidden="true" className="h-3 w-3 shrink-0 text-slate-400" />}
              </Link>
            )
          })}
          {sortedItems.length > 5 && (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls="dashboard-feature-grid"
              onClick={() => setExpanded(prev => !prev)}
              className="inline-flex min-h-9 items-center justify-center gap-1 rounded-[7px] border border-[#d6e0ec] bg-white px-2.5 py-1.5 text-[12px] font-semibold text-[#1d4ed8] hover:bg-[#eff6ff]"
            >
              <span>{expanded ? 'Thu gọn chức năng' : `Tất cả chức năng (${sortedItems.length})`}</span>
              {expanded ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

function buildTimelineShiftItems(
  shifts: Shift[],
  brands: Brand[],
  platforms: Platform[],
  users: User[],
  registrations: ShiftRegistration[] | null
): V40TimelineShiftItem[] {
  return shifts.map(shift => {
    const brand = brands.find(b => b.id === shift.brand_id)
    const platform = platforms.find(p => p.id === shift.platform_id)
    const approved = (registrations ?? []).filter(r => r.shift_id === shift.id && r.status === 'approved')
    const staffNames = [...new Set(approved.map(r => users.find(u => u.id === r.user_id)?.full_name).filter((n): n is string => Boolean(n)))]
    const caps = getShiftRoleCapacities(shift, registrations ?? [])
    const needed = caps.reduce((sum, c) => sum + c.required, 0)
    const assigned = staffNames.length > 0 ? staffNames.length : [shift.host_id, shift.support_id, shift.technical_id].filter(Boolean).length
    const isUnderstaffed = needed > 0 && assigned < needed
    const readinessPct = needed > 0 ? Math.min(100, Math.round((assigned / needed) * 100)) : 100
    return {
      shift,
      brandName: brand?.name || shift.title || '—',
      brandLogoUrl: brand?.logo_url,
      brandColor: brand?.color,
      platformName: platform?.name || '—',
      studioName: shift.studio?.trim() || 'Chưa gán phòng',
      staffNames,
      isUnderstaffed,
      readinessPct,
    }
  })
}

type CommonProps = DashboardDataset & {
  now: number
  latestReports: Report[] | null
  latestBrands: Brand[] | null
  filters: Filters
  setFilters: React.Dispatch<React.SetStateAction<Filters | null>>
  showFilters: boolean
  setShowFilters: React.Dispatch<React.SetStateAction<boolean>>
  currentUser: User
  t: (key: string, variables?: Record<string, string | number>) => string
  setPreset: (preset: Exclude<Preset, 'custom'>) => void
  stepDate: (deltaDays: number) => void
  setSelectedShift: React.Dispatch<React.SetStateAction<Shift | null>>
  onRefresh: () => void | Promise<void>
  widgetErrors?: WidgetErrors
  onRetryWidget?: (widget: 'reports' | 'swaps' | 'registrations') => void
  dashboardFeatureLinks: React.ReactNode
}

function AdminDashboard(props: CommonProps) {
  const { language } = useTranslation()
  const { shifts, reports, latestReports, brands, latestBrands, platforms, campaigns, users, registrations, filters, swapRequests, widgetErrors, onRetryWidget } = props
  const filteredShifts = shifts.filter(shift => {
    if (shift.date < filters.start || shift.date > filters.end) return false
    if (filters.brandIds.length && !filters.brandIds.includes(shift.brand_id)) return false
    if (filters.platformIds.length && !filters.platformIds.includes(shift.platform_id)) return false
    return true
  })
  const shiftIds = new Set(filteredShifts.map(shift => shift.id))

  const today = getCurrentBusinessDate()
  const todaysShifts = filteredShifts.filter(shift => shift.date === today && shift.status !== 'cancelled')
  const liveCount = shifts.filter(s => s.status === 'live' && isWithinLiveWindow(s, props.now)).length
  const startingSoonCount = todaysShifts.filter(s => s.status === 'preparing').length
  const completedShifts = filteredShifts.filter(s => s.status === 'completed')

  const pendingRegistrations = registrations ? getLeaderPendingRegistrations(registrations, shiftIds) : null
  const pendingSwaps = swapRequests ? getLeaderPendingSwaps(swapRequests, shiftIds) : null
  const pendingCount = pendingRegistrations !== null && pendingSwaps !== null
    ? pendingRegistrations.length + pendingSwaps.length
    : pendingRegistrations !== null ? pendingRegistrations.length : null

  const confirmedReports = (reports ?? []).filter(r => (r.metrics_confirmed || r.status === 'confirmed') && shiftIds.has(r.shift_id) && !r.deleted_at)
  const confirmedGmvVnd = reports ? confirmedReports.reduce((acc, r) => acc + (typeof r.gmv === 'number' ? r.gmv : (typeof r.revenue === 'number' ? r.revenue : 0)), 0) : null

  const timelineItems = buildTimelineShiftItems(todaysShifts.length ? todaysShifts : filteredShifts.slice(0, 20), brands, platforms, users, registrations)
  const missingStaffCount = registrations ? filteredShifts.filter(s => s.status !== 'cancelled' && s.status !== 'completed').filter(s => {
    const tItem = timelineItems.find(ti => ti.shift.id === s.id)
    return tItem?.isUnderstaffed
  }).length : null

  const activeShifts = filteredShifts.filter(s => s.status !== 'cancelled')
  const fullStaffedCount = timelineItems.filter(ti => !ti.isUnderstaffed).length
  const completionPct = activeShifts.length > 0 ? Math.round((completedShifts.length / activeShifts.length) * 100) : null
  const staffedPct = timelineItems.length > 0 ? Math.round((fullStaffedCount / timelineItems.length) * 100) : null
  const reportReadyPct = completedShifts.length > 0 && reports ? Math.round((confirmedReports.length / completedShifts.length) * 100) : null
  const healthMetrics: V40HealthMetricRow[] = [
    { id: 'completion', label: 'Hoàn thành ca', pct: completionPct },
    { id: 'staffed', label: 'Đủ định biên', pct: staffedPct },
    { id: 'confirmed-reports', label: 'Báo cáo xác nhận', pct: reportReadyPct },
  ]

  const approvedRegs = (registrations ?? []).filter(r => shiftIds.has(r.shift_id) && r.status === 'approved')
  const pendingRegs = (registrations ?? []).filter(r => shiftIds.has(r.shift_id) && r.status === 'pending')
  const staffingStatusCounts = {
    checkedIn: registrations ? approvedRegs.length : null,
    upcoming: registrations ? upcomingCount(filteredShifts, today) : null,
    unverified: registrations ? pendingRegs.length : null,
    absent: missingStaffCount,
  }

  const brandPerfMap = new Map<string, { brand: Brand; total: number; done: number }>()
  for (const s of activeShifts) {
    const b = brands.find(br => br.id === s.brand_id)
    if (!b) continue
    const cur = brandPerfMap.get(b.id) ?? { brand: b, total: 0, done: 0 }
    cur.total++
    if (s.status === 'completed' || s.status === 'live') cur.done++
    brandPerfMap.set(b.id, cur)
  }
  const brandPerformanceRows: V40BrandPerformanceRow[] = [...brandPerfMap.values()].map(v => ({
    brandId: v.brand.id,
    brandName: v.brand.name,
    brandLogoUrl: v.brand.logo_url,
    brandColor: v.brand.color,
    shiftCount: v.total,
    completionPct: v.total > 0 ? Math.round((v.done / v.total) * 100) : null,
  }))

  const trendMap = new Map<string, { planned: number; liveOrDone: number }>()
  for (const s of activeShifts) {
    const cur = trendMap.get(s.date) ?? { planned: 0, liveOrDone: 0 }
    cur.planned++
    if (s.status === 'live' || s.status === 'completed') cur.liveOrDone++
    trendMap.set(s.date, cur)
  }
  const trendSeries: V40TrendPoint[] = [...trendMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, counts]) => ({
      date,
      label: date.slice(5).split('-').reverse().join('/'),
      planned: counts.planned,
      liveOrDone: counts.liveOrDone,
    }))

  const periodActivities: V40PeriodActivityRow[] = activeShifts
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || b.start_time.localeCompare(a.start_time))
    .map(s => {
      const bName = nameFor(brands, s.brand_id)
      const pName = nameFor(platforms, s.platform_id)
      const ti = timelineItems.find(x => x.shift.id === s.id)
      return {
        shift: s,
        label: `${s.date.slice(5).split('-').reverse().join('/')} · ${s.start_time.slice(0, 5)} · ${bName}`,
        brandName: bName,
        platformName: pName,
        statusLabel: shiftStatusLabel(s.status),
        statusTone: s.status === 'live' ? 'red' : s.status === 'completed' ? 'green' : s.status === 'preparing' ? 'amber' : 'blue',
        readinessPct: ti?.readinessPct ?? null,
      }
    })

  const scopedReports = reports ? reports.filter(report => shiftIds.has(report.shift_id)) : []
  const scopedRegistrations = registrations ? registrations.filter(registration => shiftIds.has(registration.shift_id)) : []
  const dqIssues = getAllIssues({ shifts: filteredShifts, reports: scopedReports, registrations: scopedRegistrations })
  const errorCount = dqIssues.filter(i => i.severity === 'error').length
  const warningCount = dqIssues.filter(i => i.severity === 'warning').length
  const infoCount = dqIssues.filter(i => i.severity === 'info').length
  const rawAttention = deriveDataQualityAttention(errorCount, warningCount, infoCount)
  const dqAttentionForView = rawAttention.map(a => ({
    key: a.key,
    severity: (a.severity === 'critical' ? 'critical' : a.severity === 'warning' ? 'high' : a.severity === 'attention' ? 'medium' : 'low') as 'critical' | 'high' | 'medium' | 'low',
    title: props.t(a.label),
    context: props.t(a.description ?? a.label, a.count == null ? undefined : { count: a.count }),
    time: a.count != null ? props.t('dqItemCount', { count: a.count }) : '',
    action: props.t('viewDetails'),
    href: a.href,
  }))

  const canReviewReports = hasPermission(props.currentUser, 'reports.review')
  const canManageBrands = hasPermission(props.currentUser, 'brands.manage')
  const canManageCampaigns = hasPermission(props.currentUser, 'campaigns.manage')
  const canManagePlatforms = hasPermission(props.currentUser, 'platforms.manage')
  const canViewShifts = hasPermission(props.currentUser, 'shifts.view_assigned') || hasPermission(props.currentUser, 'shifts.view_open')
  const canViewStaff = hasPermission(props.currentUser, 'staff.manage')

  const applicationOverview = [
    ...(canViewShifts ? [{ key: 'shifts', label: props.t('shiftsInRange'), value: filteredShifts.length, href: '/shifts' }] : []),
    ...(canReviewReports ? [{ key: 'confirmed-reports', label: props.t('confirmedReportsInRange'), value: reports ? confirmedReports.length : null, href: '/reports' }] : []),
    ...(canManageBrands ? [{ key: 'brands', label: props.t('activeBrands'), value: brands.filter(brand => brand.status === 'active').length, href: '/brands' }] : []),
    ...(canManageCampaigns ? [{ key: 'campaigns', label: props.t('activeCampaigns'), value: campaigns.filter(campaign => campaign.status === 'active').length, href: '/campaigns' }] : []),
    ...(canManagePlatforms ? [{ key: 'platforms', label: props.t('activePlatforms'), value: platforms.filter(platform => platform.status === 'active').length, href: '/platforms' }] : []),
    ...(canViewStaff ? [{ key: 'staff', label: props.t('activeStaffAccounts'), value: users.filter(user => user.status === 'active').length, href: '/staff' }] : []),
  ]

  const upcomingShifts: UpcomingShiftItem[] = filteredShifts.filter(s => s.date >= today && s.status !== 'cancelled').slice(0, 5).map(s => {
    const ti = timelineItems.find(x => x.shift.id === s.id)
    const brandName = nameFor(brands, s.brand_id)
    const platformName = nameFor(platforms, s.platform_id)
    return {
      id: s.id,
      shift: s,
      title: `${brandName} · ${platformName}`,
      description: `${s.date} · ${s.start_time}–${s.end_time}`,
      href: `/calendar?date=${s.date}`,
      brandId: s.brand_id,
      brandLogoUrl: brands.find(b => b.id === s.brand_id)?.logo_url,
      brandColor: brands.find(b => b.id === s.brand_id)?.color,
      brandName,
      platformName,
      timeWindow: `${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)}`,
      date: s.date,
      formattedDate: s.date.slice(5).split('-').reverse().join('/'),
      isToday: s.date === today,
      isMissingStaff: ti?.isUnderstaffed,
      shortageLabel: ti?.isUnderstaffed ? 'Thiếu nhân sự' : undefined,
      statusLabel: shiftStatusLabel(s.status),
    }
  })

  const latestReportItems = canReviewReports ? (latestReports ?? []).slice(0, 5).map(report => {
    const shift = shifts.find(item => item.id === report.shift_id)
    const status = report.status ?? (report.metrics_confirmed ? 'confirmed' : 'draft')
    const statusKey = status === 'in_review' ? 'inReview' : status
    const locale = language === 'vi' ? 'vi-VN' : 'en-US'
    return { id: report.id, title: shift ? `${nameFor(brands, shift.brand_id)} · ${shift.date}` : props.t('report'), description: `${props.t(statusKey)} · ${new Date(report.updated_at).toLocaleDateString(locale)}`, href: '/reports', brandId: shift?.brand_id, brandLogoUrl: shift ? brands.find(brand => brand.id === shift.brand_id)?.logo_url : undefined }
  }) : []

  const latestBrandItems = canManageBrands ? (latestBrands ?? []).slice(0, 5).map(brand => ({ id: brand.id, title: brand.name, description: `${brand.category || props.t('brand')} · ${props.t(brand.status || 'active')}`, href: '/brands', brandId: brand.id, brandLogoUrl: brand.logo_url })) : []

  const todaysOperations = todaysShifts.map(s => ({
    brand: nameFor(brands, s.brand_id),
    brandId: s.brand_id,
    brandLogoUrl: brands.find(brand => brand.id === s.brand_id)?.logo_url,
    brandColor: brands.find(brand => brand.id === s.brand_id)?.color,
    shiftTime: `${s.start_time} - ${s.end_time}`,
    platform: nameFor(platforms, s.platform_id),
    status: shiftStatusLabel(s.status),
    statusColor: (s.status === 'live' ? 'red' : s.status === 'completed' ? 'green' : 'slate') as 'red' | 'green' | 'slate' | 'orange',
    metrics: '—',
    manager: nameFor(users, s.host_id || ''),
  }))

  const liveShifts = todaysShifts.filter(s => s.status === 'live').map(s => ({
    brand: nameFor(brands, s.brand_id),
    brandId: s.brand_id,
    brandLogoUrl: brands.find(brand => brand.id === s.brand_id)?.logo_url,
    brandColor: brands.find(brand => brand.id === s.brand_id)?.color,
    platform: nameFor(platforms, s.platform_id),
    duration: `${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)}`,
    viewers: null,
    health: 'good' as const,
  }))

  const latestDashboardItems = selectLatestDashboardItems([
    ...filteredShifts.filter(shift => !shift.deleted_at).map(shift => ({ id: shift.id, kind: 'shift' as const, title: props.t('recentShiftCreated'), description: `${nameFor(brands, shift.brand_id)} · ${nameFor(platforms, shift.platform_id)} · ${shift.date} ${shift.start_time}`, createdAt: shift.created_at, href: '/calendar' })),
    ...scopedReports.filter(report => !report.deleted_at && !report.archived_at).map(report => {
      const shift = filteredShifts.find(item => item.id === report.shift_id)
      return { id: report.id, kind: 'report' as const, title: props.t('recentReportCreated'), description: shift ? `${nameFor(brands, shift.brand_id)} · ${shift.date}` : props.t('recentReportInSelectedScope'), createdAt: report.created_at, href: '/reports' }
    }),
    ...scopedRegistrations.map(registration => {
      const shift = filteredShifts.find(item => item.id === registration.shift_id)
      return { id: registration.id, kind: 'registration' as const, title: props.t('recentRegistrationCreated'), description: shift ? `${nameFor(brands, shift.brand_id)} · ${shift.date}` : props.t('recentRegistrationInSelectedScope'), createdAt: registration.created_at, href: '/registration' }
    }),
    ...(swapRequests ?? []).map(request => {
      const shift = filteredShifts.find(item => item.id === (request.source_shift_id ?? request.shift_id))
      return { id: request.id, kind: 'swap' as const, title: props.t('recentSwapCreated'), description: shift ? `${nameFor(brands, shift.brand_id)} · ${shift.date}` : props.t('recentSwapInSelectedScope'), createdAt: request.created_at, href: '/swaps' }
    }),
  ])

  const activityLog = props.activity == null ? null : props.activity.map(item => ({
    iconName: 'file' as const,
    iconBg: 'bg-blue-50',
    title: `${item.action} · ${item.entity_name || item.entity_type}`,
    user: item.actor_name || '',
    time: new Date(item.timestamp).toLocaleString('vi-VN'),
  }))

  const activeFilterCount = filters.brandIds.length + filters.platformIds.length
  const filterPanel = props.showFilters ? (
    <div className="v40-card grid grid-cols-1 gap-3 p-3 sm:grid-cols-3 text-[12.5px]">
      <label className="space-y-1">
        <span className="font-semibold text-[#334155]">Thương hiệu</span>
        <select
          value={filters.brandIds[0] ?? ''}
          onChange={e => props.setFilters(cur => cur ? { ...cur, brandIds: e.target.value ? [e.target.value] : [] } : cur)}
          className="h-8 w-full rounded-[6px] border border-[#d6e0ec] bg-white px-2 text-[12.5px]"
        >
          <option value="">Tất cả thương hiệu</option>
          {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      <label className="space-y-1">
        <span className="font-semibold text-[#334155]">Nền tảng</span>
        <select
          value={filters.platformIds[0] ?? ''}
          onChange={e => props.setFilters(cur => cur ? { ...cur, platformIds: e.target.value ? [e.target.value] : [] } : cur)}
          className="h-8 w-full rounded-[6px] border border-[#d6e0ec] bg-white px-2 text-[12.5px]"
        >
          <option value="">Tất cả nền tảng</option>
          {platforms.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <div className="flex items-end">
        <button
          type="button"
          onClick={() => props.setFilters(initialFilters())}
          className="h-8 rounded-[6px] border border-[#d6e0ec] bg-white px-3 text-[12px] font-semibold text-[#334155] hover:bg-slate-50"
        >
          Đặt lại bộ lọc
        </button>
      </div>
    </div>
  ) : null

  return (
    <div className="relative">
      {widgetErrors && (widgetErrors.reports || widgetErrors.registrations || widgetErrors.swaps) && (
        <div className="mb-3 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-center justify-between">
          <span>Một số dữ liệu thứ cấp (báo cáo hoặc đăng ký ca) tải không thành công.</span>
          {onRetryWidget && (
            <button
              onClick={() => {
                if (widgetErrors.reports) onRetryWidget('reports')
                if (widgetErrors.registrations) onRetryWidget('registrations')
                if (widgetErrors.swaps) onRetryWidget('swaps')
              }}
              className="px-2.5 py-1 bg-amber-600 text-white rounded font-medium hover:bg-amber-700 transition"
            >
              Thử lại
            </button>
          )}
        </div>
      )}
      <AdminDashboardView
        userName={props.currentUser.full_name}
        liveCount={liveCount}
        todaysShiftsCount={todaysShifts.length}
        missingStaffCount={null}
        pendingCount={pendingCount}
        dqAttention={dqAttentionForView}
        liveShifts={liveShifts}
        todaysOperations={todaysOperations}
        performance={null}
        activityLog={activityLog}
        recentItems={latestDashboardItems}
        upcomingShifts={upcomingShifts}
        latestReports={latestReportItems}
        latestBrands={latestBrandItems}
        showUpcomingShifts={canViewShifts}
        showLatestReports={canReviewReports}
        showLatestBrands={canManageBrands}
        latestReportsUnavailable={canReviewReports && latestReports === null}
        latestBrandsUnavailable={canManageBrands && latestBrands === null}
        t={props.t}
        dashboardFeatureLinks={props.dashboardFeatureLinks}
        applicationOverview={applicationOverview}
        onSelectShift={props.setSelectedShift}
        periodShiftCount={activeShifts.length}
        startingSoonCount={startingSoonCount}
        completedCount={completedShifts.length}
        confirmedGmvVnd={confirmedGmvVnd}
        periodLabel={`${filters.start.slice(5).split('-').reverse().join('/')} – ${filters.end.slice(5).split('-').reverse().join('/')}`}
        activePreset={filters.preset === 'today' ? 'today' : filters.preset === '7d' ? '7d' : filters.preset === '30d' ? '30d' : 'custom'}
        onSelectPreset={p => props.setPreset(p)}
        onStepDate={props.stepDate}
        onRefresh={() => void props.onRefresh()}
        onToggleFilters={() => props.setShowFilters(v => !v)}
        activeFilterCount={activeFilterCount}
        filterPanel={filterPanel}
        studioSummary={props.studioSummary}
        timelineItems={timelineItems}
        healthMetrics={healthMetrics}
        staffingStatusCounts={staffingStatusCounts}
        brandPerformanceRows={brandPerformanceRows}
        trendSeries={trendSeries}
        periodActivities={periodActivities}
        kpiSparklines={{
          shifts: trendSeries.slice(-7).map(pt => pt.planned),
          completed: trendSeries.slice(-7).map(pt => pt.liveOrDone),
          missing: [],
        }}
      />
    </div>
  )
}

function upcomingCount(shifts: Shift[], today: string) {
  return shifts.filter(s => s.date >= today && (s.status === 'scheduled' || s.status === 'preparing')).length
}

function LeaderDashboard(props: CommonProps) {
  const { shifts, reports, brands, platforms, users, registrations, filters, swapRequests, widgetErrors, onRetryWidget } = props
  const filteredShifts = shifts.filter(shift => shift.date >= filters.start && shift.date <= filters.end)
  const shiftIds = new Set(filteredShifts.map(shift => shift.id))

  const today = getCurrentBusinessDate()
  const todaysShifts = filteredShifts.filter(shift => shift.date === today)
  const liveCount = shifts.filter(s => s.status === 'live' && isWithinLiveWindow(s, props.now)).length

  const pendingRegistrations = registrations ? getLeaderPendingRegistrations(registrations, shiftIds) : null
  const pendingReports = reports ? getLeaderPendingReports(reports, shiftIds) : null
  const pendingSwaps = swapRequests ? getLeaderPendingSwaps(swapRequests, shiftIds) : null

  let actionableSwapCount = 0
  if (pendingSwaps) {
    pendingSwaps.forEach(s => {
      const actions = getSwapUiActions(s, props.currentUser)
      if (actions.showAccept || actions.showCounterpartReject || actions.showApprove || actions.showReviewerReject) {
        actionableSwapCount++
      }
    })
  }

  const dqIssues = getAllIssues({
    shifts: filteredShifts,
    reports: reports ? reports.filter(r => shiftIds.has(r.shift_id)) : [],
    registrations: registrations ? registrations.filter(r => shiftIds.has(r.shift_id)) : [],
  })
  const dqErrorCount = dqIssues.filter(i => i.severity === 'error').length
  const pendingCount = (pendingRegistrations !== null && pendingSwaps !== null)
    ? pendingRegistrations.length + actionableSwapCount
    : (pendingRegistrations !== null ? pendingRegistrations.length : null)

  let decisions: import('./presentation/leader/LeaderDashboardView').DecisionItem[] | null = null
  if (pendingRegistrations !== null || pendingSwaps !== null || pendingReports !== null) {
    decisions = []
    if (pendingRegistrations && pendingRegistrations.length > 0) decisions.push({ key: 'reg', type: 'registration', title: `${pendingRegistrations.length} đăng ký chờ duyệt`, subtitle: 'Nhân sự chờ xếp ca', time: 'Cần xử lý', action: 'Xem', iconBg: 'bg-emerald-50' })
    if (pendingSwaps && actionableSwapCount > 0) decisions.push({ key: 'swap', type: 'swap', title: `${actionableSwapCount} yêu cầu đổi ca cần phê duyệt`, subtitle: 'Chờ phản hồi của bạn', time: 'Cần xử lý', action: 'Xem', iconBg: 'bg-amber-50' })
    if (pendingReports && pendingReports.length > 0) decisions.push({ key: 'report', type: 'report', title: `${pendingReports.length} báo cáo chưa hoàn thành`, subtitle: 'Báo cáo nháp / đang xem xét', time: 'Cần xử lý', action: 'Xem', iconBg: 'bg-blue-50' })
    if (dqErrorCount > 0) decisions.push({ key: 'dq', type: 'dq', title: `${dqErrorCount} lỗi chất lượng dữ liệu`, subtitle: 'Cần kiểm tra và sửa', time: 'Cần xử lý', action: 'Xem', iconBg: 'bg-red-50' })
  }

  const todaysSchedule = todaysShifts.map(s => ({
    onView: () => props.setSelectedShift(s),
    time: `${s.start_time} - ${s.end_time}`,
    brand: nameFor(brands, s.brand_id),
    brandId: s.brand_id,
    brandLogoUrl: brands.find(brand => brand.id === s.brand_id)?.logo_url,
    brandColor: brands.find(brand => brand.id === s.brand_id)?.color,
    platform: nameFor(platforms, s.platform_id),
    status: shiftStatusLabel(s.status),
    statusColor: (s.status === 'live' ? 'red' : s.status === 'completed' ? 'green' : 'slate') as 'blue' | 'green' | 'orange' | 'red' | 'slate',
    staffing: null,
  }))

  const nextUp = nextScheduledLive(shifts, props.now)
  const staffing = registrations === null ? null : summarizeStaffing(todaysShifts.filter(shift => !['cancelled', 'completed'].includes(shift.status)).map(shift => shift.staffing_summary))
  const activityLog = props.activity == null ? null : props.activity.map(item => ({
    iconBg: 'bg-emerald-50', title: item.entity_name, subtitle: item.action,
    time: new Date(item.timestamp).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
  }))

  let upcomingLive: import('./presentation/leader/LeaderDashboardView').UpcomingLiveItem | null = null
  if (nextUp) {
    const campaignName = nextUp.campaign_id ? nameFor(props.campaigns, nextUp.campaign_id) : null
    upcomingLive = {
      brand: nameFor(brands, nextUp.brand_id),
      brandId: nextUp.brand_id,
      brandLogoUrl: brands.find(brand => brand.id === nextUp.brand_id)?.logo_url,
      brandColor: brands.find(brand => brand.id === nextUp.brand_id)?.color,
      campaign: campaignName !== '—' ? campaignName : null,
      title: `${nameFor(brands, nextUp.brand_id)} | ${nameFor(platforms, nextUp.platform_id)}`,
      timing: `Bắt đầu lúc ${nextUp.start_time}`,
      host: nameFor(users, nextUp.host_id || ''),
      support: nameFor(users, nextUp.support_id || ''),
      technical: nameFor(users, nextUp.technical_id || ''),
    }
  }

  return (
    <div className="relative">
      {widgetErrors && (widgetErrors.reports || widgetErrors.registrations || widgetErrors.swaps) && (
        <div className="mb-3 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-center justify-between">
          <span>Một số dữ liệu thứ cấp (báo cáo, đăng ký ca hoặc yêu cầu đổi ca) tải không thành công.</span>
          {onRetryWidget && (
            <button onClick={() => { if (widgetErrors.reports) onRetryWidget('reports'); if (widgetErrors.registrations) onRetryWidget('registrations'); if (widgetErrors.swaps) onRetryWidget('swaps') }} className="px-2.5 py-1 bg-amber-600 text-white rounded font-medium hover:bg-amber-700 transition">Thử lại</button>
          )}
        </div>
      )}
      <LeaderDashboardView
        userName={props.currentUser.full_name}
        liveCount={liveCount}
        todaysShiftsCount={todaysShifts.length}
        missingStaffCount={staffing?.missing ?? null}
        pendingCount={pendingCount}
        decisions={decisions}
        todaysSchedule={todaysSchedule}
        staffingHealth={staffing ? { label: props.t('staffingHealthTitle'), filled: staffing.filled, total: staffing.required, pct: staffing.pct } : null}
        upcomingLive={upcomingLive}
        activityLog={activityLog}
        dashboardFeatureLinks={props.dashboardFeatureLinks}
      />
    </div>
  )
}

function MemberDashboard(props: CommonProps) {
  const { shifts, brands, platforms, currentUser, swapRequests, registrations, widgetErrors, onRetryWidget } = props
  const today = getCurrentBusinessDate()
  const myAssignedShifts = getMemberAssignedShifts(shifts, currentUser.id, registrations ?? [])
    .sort((a, b) => `${a.date}${a.start_time}`.localeCompare(`${b.date}${b.start_time}`))

  const upcomingShifts = myAssignedShifts.filter(s => s.date >= today)
  const nextUp = upcomingShifts[0]

  let nextShift: import('./presentation/member/MemberDashboardView').NextShiftData | null = null
  if (nextUp) {
    const memberRole = nextUp.host_id === currentUser.id ? 'Host' : nextUp.support_id === currentUser.id ? 'Support' : 'Technical'
    nextShift = {
      startsIn: null,
      brand: nameFor(brands, nextUp.brand_id),
      brandId: nextUp.brand_id,
      brandLogoUrl: brands.find(brand => brand.id === nextUp.brand_id)?.logo_url,
      brandColor: brands.find(brand => brand.id === nextUp.brand_id)?.color,
      platform: nameFor(platforms, nextUp.platform_id),
      time: `${nextUp.date} ${nextUp.start_time} – ${nextUp.end_time}`,
      role: memberRole,
      location: nextUp.studio ?? null,
    }
  }

  const mySchedule = myAssignedShifts.map(s => ({
    onView: () => props.setSelectedShift(s),
    date: s.date,
    time: `${s.start_time} – ${s.end_time}`,
    brand: nameFor(brands, s.brand_id),
    brandId: s.brand_id,
    brandLogoUrl: brands.find(brand => brand.id === s.brand_id)?.logo_url,
    brandColor: brands.find(brand => brand.id === s.brand_id)?.color,
    platform: nameFor(platforms, s.platform_id),
    role: s.host_id === currentUser.id ? 'Host' : s.support_id === currentUser.id ? 'Support' : 'Technical',
  }))

  let myActions: import('./presentation/member/MemberDashboardView').ActionEntry[] | null = null
  if (swapRequests !== null) {
    const myActionableSwaps = swapRequests.filter(s => {
      if (s.status !== 'pending' && s.status !== 'accepted') return false
      const actions = getSwapUiActions(s, currentUser)
      return actions.showAccept || actions.showCounterpartReject
    })
    myActions = myActionableSwaps.map(s => ({
      type: 'swap' as const,
      title: 'Yêu cầu đổi ca',
      time: s.created_at ? new Date(s.created_at).toLocaleDateString('vi-VN') : '—',
      description: 'Bạn có yêu cầu đổi ca cần phản hồi.',
    }))
  }

  let myRequests: import('./presentation/member/MemberDashboardView').RequestEntry[] | null = null
  if (registrations !== null || swapRequests !== null) {
    const myPendingRegs = registrations ? registrations.filter(r => r.user_id === currentUser.id && r.status === 'pending') : []
    const mySwapRequests = swapRequests ? swapRequests.filter(s => s.requester_id === currentUser.id || s.counterpart_id === currentUser.id || s.replacement_staff_id === currentUser.id) : []
    myRequests = [
      ...myPendingRegs.map(() => ({ type: 'registration' as const, title: 'Đăng ký ca', status: 'pending' as const })),
      ...mySwapRequests.filter(s => s.status === 'pending' || s.status === 'accepted').map(() => ({
        type: 'swap' as const,
        title: 'Yêu cầu đổi ca',
        status: 'pending' as const,
      })),
    ]
  }

  return (
    <div className="relative">
      {widgetErrors && (widgetErrors.registrations || widgetErrors.swaps) && (
        <div className="mb-3 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-center justify-between">
          <span>Một số dữ liệu yêu cầu hoặc đổi ca tải không thành công.</span>
          {onRetryWidget && (
            <button onClick={() => { if (widgetErrors.registrations) onRetryWidget('registrations'); if (widgetErrors.swaps) onRetryWidget('swaps') }} className="px-2.5 py-1 bg-amber-600 text-white rounded font-medium hover:bg-amber-700 transition">Thử lại</button>
          )}
        </div>
      )}
      <MemberDashboardView
        userName={currentUser.full_name}
        onOpenNextShift={nextUp ? () => props.setSelectedShift(nextUp) : undefined}
        nextShift={nextShift}
        mySchedule={mySchedule}
        myActions={myActions}
        openShifts={null}
        myRequests={myRequests}
        notifications={null}
        dashboardFeatureLinks={props.dashboardFeatureLinks}
      />
    </div>
  )
}
