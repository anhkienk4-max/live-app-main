'use client'

import * as React from 'react'
import {
  currentUserService,
  reportService,
  shiftRegistrationService,
  shiftService,
  swapRequestService,
} from '@/lib/services/dataService'
import { auditService } from '@/lib/services/auditService'
import { nextScheduledLive } from '@/lib/ui/dashboard-live-status'
import type { AuditLog, Report, Shift } from '@/lib/types/database.types'
import { getAuthMode } from '@/lib/auth/authMode'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import { getOperationalReferences, operationalReferenceIdentity } from '@/lib/services/operationalReferences'
import { readTransientData } from '@/lib/services/transientDataCache'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { invalidatePageCache } from '@/lib/services/operationsPageCache'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import {
  initialDashboardFilters,
  type DashboardDataset,
  type DashboardFilters,
  type StudioTodaySummary,
} from './dashboardMetrics'

import { rangeForPreset } from './dashboardMetrics'
import { detectStudioConflicts } from '@/lib/studio/v40StudioEngine'
import type { StudioData } from '@/components/features/studio/useStudio'

export async function readStudioToday(today: string, signal?: AbortSignal): Promise<StudioTodaySummary> {
  const start = new Date(today + 'T00:00:00+07:00')
  const query = new URLSearchParams({ from: today, to: today, bookingFrom: start.toISOString(),
    bookingUntil: new Date(start.getTime() + 86400000).toISOString(), shiftsLimit: '500', bookingsLimit: '500' })
  const shifts: StudioData['shifts'] = []
  const bookings: StudioData['bookings'] = []
  let data: StudioData
  do {
    query.set('shiftsOffset', String(shifts.length))
    query.set('bookingsOffset', String(bookings.length))
    const response = await fetch('/api/studio?' + query, {signal, credentials:'same-origin'})
    if (!response.ok) throw Error('STUDIO_UNAVAILABLE')
    const result = await response.json()
    if (!result.ok || !result.data?.canManage) throw Error('STUDIO_UNAVAILABLE')
    data = result.data
    if ((!data.shifts.length && data.pagination?.shifts?.hasMore) ||
        (!data.bookings.length && data.pagination?.bookings?.hasMore)) throw Error('STUDIO_INCOMPLETE')
    shifts.push(...data.shifts)
    bookings.push(...data.bookings)
  } while (data.pagination?.shifts?.hasMore || data.pagination?.bookings?.hasMore)
  const active = shifts.filter(s => s.date === today && !s.deleted_at && !s.archived_at && s.status !== 'cancelled')
  const roomed = active.filter(s => s.studio?.trim()).length
  return {totalTodayShifts: active.length, roomedShifts: roomed, unroomedShifts: active.length - roomed,
    conflictPairs: detectStudioConflicts(active, data.rooms, bookings).length}
}

export function useDashboardData(startToday = false) {
  const {
    currentUser,
    capabilities,
    effectivePermissions,
    loading: capabilitiesLoading,
    error: capabilitiesError,
    reload: reloadCapabilities,
  } = useWorkforceCapabilities()

  const [filters, setFilters] = React.useState<DashboardFilters | null>(null)
  const [data, setData] = React.useState<DashboardDataset | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [isRefreshing, setIsRefreshing] = React.useState(false)
  const [loadError, setLoadError] = React.useState<unknown>(null)
  const [completedViewKey, setCompletedViewKey] = React.useState('')
  const [early, setEarly] = React.useState<{ key: string; items: Shift[] } | null>(null)

  const sequence = React.useRef(0)
  const lastLoadedKey = React.useRef('')
  const lastLoadedFilters = React.useRef<DashboardFilters | null>(null)
  const dataRef = React.useRef<DashboardDataset | null>(null)

  React.useEffect(() => {
    dataRef.current = data
  }, [data])

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setFilters(startToday ? { ...initialDashboardFilters(),preset:"today",...rangeForPreset("today") } : initialDashboardFilters()))
    return () => cancelAnimationFrame(frame)
  }, [startToday])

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

      const readDashboard = () =>
        withReadDeadline<DashboardDataset>(
          async (signal) =>
            readTransientData<DashboardDataset>(
              identity,
              `dashboard:v40:${viewKey}`,
              async () => {
                let reportsError = false
                let latestReportsError = false
                let swapPageError = false
                let scopeSwapsError = false
                const canReviewReports = hasPermission(currentUser, 'reports.review')
                const canViewStudio = hasPermission(currentUser, 'shifts.assign_staff') || hasPermission(currentUser, 'shifts.edit')

                const upcoming = (
                  resolveSystemPermission(currentUser) === 'member'
                    ? shiftService.getRegistrationPage('mine', { page: 1, pageSize: 20, filters: { from: today } }, signal)
                    : shiftService.getCalendarPage({ page: 1, pageSize: 20, filters: { from: today } }, signal)
                ).then(visible => {
                  if (!signal.aborted && request === sequence.current) setEarly({ key: viewKey, items: visible.items })
                  return visible
                })

                const [refs, future] = await Promise.all([getOperationalReferences(currentUser), upcoming])

                if (!signal.aborted && request === sequence.current && !(isSameActor && isSameFilter)) {
                  setData({
                    shifts: future.items,
                    reports: null,
                    latestReports: null,
                    ...refs,
                    latestBrands: hasPermission(currentUser, 'brands.manage')
                      ? refs.brands.slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id)).slice(0, 5)
                      : null,
                    registrations: null,
                    swapRequests: null,
                    studioSummary: null,
                    widgetErrors: { reports: false, swaps: false, registrations: false },
                  })
                }

                const studioPromise: Promise<StudioTodaySummary | null> = canViewStudio
                  ? readStudioToday(today, signal).catch(() => null)
                  : Promise.resolve(null)

                const [rangeShifts, reportsResult, latestReportsResult, swapPageResult, scopeSwapsResult, studioSummary] =
                  await Promise.all([
                    resolveSystemPermission(currentUser) === 'member'
                      ? shiftService.getRegistrationPage('mine', { page: 1, pageSize: 50, filters: { from, to } }).then(p => p.items)
                      : shiftService.getAllFiltered({ from, to }),
                    (resolveSystemPermission(currentUser) === 'member'
                      ? Promise.resolve([] as Report[])
                      : reportService.getAllFiltered({ from, to })
                    ).catch(() => {
                      reportsError = true
                      return null
                    }),
                    canReviewReports
                      ? reportService.getFilteredPage({ page: 1, pageSize: 10, filters: {} }).catch(() => {
                          latestReportsError = true
                          return null
                        })
                      : Promise.resolve(null),
                    swapRequestService.getPage({ page: 1, pageSize: 10, filters: { statuses: ['pending', 'accepted'] } }).catch(() => {
                      swapPageError = true
                      return null
                    }),
                    swapRequestService.getAllFiltered({ from, to }).catch(() => {
                      scopeSwapsError = true
                      return null
                    }),
                    studioPromise,
                  ])

                const previewIds = [
                  ...new Set(
                    (swapPageResult?.items ?? []).flatMap(swap =>
                      [swap.shift_id, swap.target_shift_id].filter((id): id is string => Boolean(id))
                    )
                  ),
                ]
                const related = previewIds.length
                  ? await shiftService.getAllFiltered({ shiftIds: previewIds }).catch(() => [] as Shift[])
                  : []

                let nextLeaderShift: Shift | undefined
                if (resolveSystemPermission(currentUser) === 'leader') {
                  nextLeaderShift = nextScheduledLive(future.items, Date.now())
                  for (let page = 2; !nextLeaderShift && (page - 1) * future.pageSize < future.total; page++) {
                    signal.throwIfAborted()
                    const nextPage = await shiftService.getCalendarPage(
                      { page, pageSize: future.pageSize, filters: { from: today, statuses: ['scheduled', 'preparing'] } },
                      signal
                    )
                    if (nextPage.page !== page || nextPage.total !== future.total) {
                      throw new Error('DASHBOARD_COLLECTION_CHANGED')
                    }
                    nextLeaderShift = nextScheduledLive(nextPage.items, Date.now())
                  }
                }

                const shifts = [
                  ...new Map(
                    [...rangeShifts, ...future.items, ...related, ...(nextLeaderShift ? [nextLeaderShift] : [])].map(s => [s.id, s])
                  ).values(),
                ]

                let activity: AuditLog[] | null = null
                if (
                  (resolveSystemPermission(currentUser) === 'admin' && hasPermission(currentUser, 'audit.view')) ||
                  (resolveSystemPermission(currentUser) === 'leader' && hasPermission(currentUser, 'audit.view_team'))
                ) {
                  try {
                    const brandsInScope = [...new Set(shifts.map(s => s.brand_id).filter(Boolean))]
                    const page = await auditService.getAuditHistoryPage({
                      user: currentUser,
                      pageSize: 15,
                      filters: {
                        from,
                        to,
                        ...(resolveSystemPermission(currentUser) === 'leader' ? { brand_id: brandsInScope.slice(0, 50) } : {}),
                      },
                    })
                    activity = page.items.slice(0, 8)
                  } catch {
                    activity = null
                  }
                }

                let registrationsError = false
                const registrationsResult = await shiftRegistrationService.getForShifts(shifts.map(s => s.id)).catch(() => {
                  registrationsError = true
                  return null
                })

                const swapRequests =
                  swapPageError && scopeSwapsError
                    ? null
                    : [...new Map([...(scopeSwapsResult ?? []), ...(swapPageResult?.items ?? [])].map(s => [s.id, s])).values()]

                signal.throwIfAborted()
                return {
                  shifts,
                  reports: reportsError ? null : reportsResult,
                  latestReports: latestReportsError ? null : latestReportsResult?.items ?? [],
                  ...refs,
                  latestBrands: hasPermission(currentUser, 'brands.manage')
                    ? refs.brands.slice().sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id)).slice(0, 5)
                    : null,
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
              },
              async () => {
                signal.throwIfAborted()
                if (getAuthMode() !== 'supabase') return true
                const actor = await currentUserService.getCurrent()
                signal.throwIfAborted()
                return Boolean(actor) && operationalReferenceIdentity(actor!) === identity
              }
            ),
          30_000
        )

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
  }, [currentUser, filters, identity, viewKey])

  const retryWidget = React.useCallback(
    async (widget: 'reports' | 'swaps' | 'registrations') => {
      if (!currentUser || !filters) return
      const today = getCurrentBusinessDate()
      const from = filters.start < today ? filters.start : today
      const to = filters.end > today ? filters.end : today
      try {
        if (widget === 'reports') {
          const fetched = await reportService.getAllFiltered({ from, to })
          setData(cur => (cur ? { ...cur, reports: fetched, widgetErrors: { ...cur.widgetErrors, reports: false } } : cur))
        } else if (widget === 'swaps') {
          const [page, list] = await Promise.all([
            swapRequestService.getPage({ page: 1, pageSize: 10, filters: { statuses: ['pending', 'accepted'] } }),
            swapRequestService.getAllFiltered({ from, to }),
          ])
          const combined = [...new Map([...list, ...page.items].map(s => [s.id, s])).values()]
          setData(cur => (cur ? { ...cur, swapRequests: combined, widgetErrors: { ...cur.widgetErrors, swaps: false } } : cur))
        } else if (widget === 'registrations') {
          if (!data) return
          const regs = await shiftRegistrationService.getForShifts(data.shifts.map(s => s.id))
          setData(cur => (cur ? { ...cur, registrations: regs, widgetErrors: { ...cur.widgetErrors, registrations: false } } : cur))
        }
      } catch {
        /* Retry stays silent */
      }
    },
    [currentUser, filters, data]
  )

  useShiftChangeRefresh(() => loadData(false))
  React.useEffect(() => {
    const seq = sequence
    const frame = requestAnimationFrame(() => {
      if (currentUser) void loadData(true)
    })
    return () => {
      cancelAnimationFrame(frame)
      seq.current++
    }
  }, [currentUser, loadData])

  return {
    currentUser,
    capabilities,
    effectivePermissions,
    capabilitiesLoading,
    capabilitiesError,
    reloadCapabilities,
    filters,
    setFilters,
    data,
    loading,
    isRefreshing,
    loadError,
    completedViewKey,
    viewKey,
    early,
    loadData,
    retryWidget,
  }
}
