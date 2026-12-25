'use client'

import * as React from 'react'
import { addDays, addMonths, addWeeks, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek } from 'date-fns'
import type {
  Brand,
  Campaign,
  OperationalRole,
  Platform,
  Report,
  Shift,
  ShiftRegistration,
  User,
} from '@/lib/types/database.types'
import { getCalendarReferences } from '@/lib/services/calendarReferenceData'
import { readCalendarWindow } from '@/lib/services/calendarWindow'
import { invalidatePageCache, pageCacheKey, readPageCache, writePageCache } from '@/lib/services/operationsPageCache'
import type { ShiftListPage } from '@/lib/services/operationsPageService'
import { reportService, shiftRegistrationService, shiftService } from '@/lib/services/dataService'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useListPagination } from '@/lib/hooks/useListPagination'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { useTranslation } from '@/lib/i18n'
import { hasPermission } from '@/lib/permissions'
import { useToast } from '@/components/ui/toast'
import {
  buildStudioFilterOptions,
  calendarTimeScope,
  effectiveListTimeFilter,
  filterCalendarShifts,
  getVisibleShiftSelection,
  toggleAllVisibleShiftSelection,
  type CalendarFilterState,
} from '@/lib/utils/calendarFilters'
import {
  calendarAuthorityScope,
  calendarDataScope,
  isViewWithinDateRange,
  reconcileCalendarViewportDate,
  resolveDateFilterSyncTarget,
  type CalendarViewMode,
} from '@/lib/utils/calendarRange'
import { pendingRegistrationsInScope, shiftsInCalendarScope } from '@/lib/utils/calendarStaffingApproval'
import {
  applyV40ExtraFilters,
  DEFAULT_V40_EXTRA_FILTERS,
  type V40CalendarView,
  type V40ExtraFilters,
  type V40WeekDensity,
} from './v40CalendarUtils'

export const DEFAULT_CALENDAR_FILTERS: CalendarFilterState = {
  brandIds: [],
  platformIds: [],
  campaignIds: [],
  studios: [],
  statuses: [],
  hostIds: [],
  supportIds: [],
  technicalIds: [],
  operationalRoles: [],
  staffingStates: [],
  registrationStates: [],
  hasImportedStaffing: false,
  time: 'all',
  customFrom: '',
  customTo: '',
}

const EMPTY_SHIFTS: Shift[] = []

export function useCalendarData({ createRequest = 0 }: { createRequest?: number } = {}) {
  const { currentUser } = useCurrentUser()
  const { language, t } = useTranslation()
  const { toast } = useToast()
  const listPagination = useListPagination('calendar_list', 20)
  const { params, navigate: listNavigate } = listPagination

  const rawView = params.get('calendar_view')
  const view: CalendarViewMode =
    rawView === 'month' || rawView === 'week' || rawView === 'day' || rawView === 'list' || rawView === 'table' || rawView === 'cards'
      ? rawView === 'table' || rawView === 'cards'
        ? 'list'
        : rawView
      : hasPermission(currentUser, 'shifts.approve_registration')
        ? 'week'
        : 'month'
  const displayView: V40CalendarView = rawView === 'table' || rawView === 'cards' ? rawView : view

  const [today] = React.useState(() => format(new Date(), 'yyyy-MM-dd'))
  const rawDate = params.get('calendar_date') ?? today
  const encodedFilters = params.get('calendar_filters') ?? ''
  const encodedExtra = params.get('calendar_v40_extra') ?? ''

  const filters = React.useMemo((): CalendarFilterState => {
    try {
      const parsed = JSON.parse(encodedFilters)
      return {
        ...DEFAULT_CALENDAR_FILTERS,
        ...parsed,
        ...Object.fromEntries(
          Object.keys(DEFAULT_CALENDAR_FILTERS)
            .filter(key => Array.isArray(DEFAULT_CALENDAR_FILTERS[key as keyof CalendarFilterState]))
            .map(key => [
              key,
              Array.isArray(parsed[key]) ? parsed[key].filter((value: unknown) => typeof value === 'string') : [],
            ]),
        ),
        time: ['all', 'today', 'current_week', 'current_month', 'custom'].includes(parsed.time) ? parsed.time : 'all',
        customFrom: typeof parsed.customFrom === 'string' ? parsed.customFrom : '',
        customTo: typeof parsed.customTo === 'string' ? parsed.customTo : '',
        hasImportedStaffing: parsed.hasImportedStaffing === true,
      }
    } catch {
      return DEFAULT_CALENDAR_FILTERS
    }
  }, [encodedFilters])

  const extraFilters = React.useMemo((): V40ExtraFilters => {
    try {
      const parsed = JSON.parse(encodedExtra)
      return {
        ...DEFAULT_V40_EXTRA_FILTERS,
        ...parsed,
        agencies: Array.isArray(parsed.agencies) ? parsed.agencies : [],
        sources: Array.isArray(parsed.sources) ? parsed.sources : [],
        missingOnly: parsed.missingOnly === true,
      }
    } catch {
      return DEFAULT_V40_EXTRA_FILTERS
    }
  }, [encodedExtra])

  const parsedCurrentDate = React.useMemo(() => {
    const parsed = new Date(`${rawDate}T12:00:00`)
    return Number.isFinite(parsed.getTime()) && format(parsed, 'yyyy-MM-dd') === rawDate
      ? parsed
      : new Date(`${today}T12:00:00`)
  }, [rawDate, today])

  const dateReconciliation = React.useMemo(
    () => reconcileCalendarViewportDate(view, parsedCurrentDate, filters, today),
    [filters, parsedCurrentDate, today, view],
  )
  const currentDate = dateReconciliation.resolvedDate

  React.useEffect(() => {
    if (dateReconciliation.reconciled) {
      listNavigate({ calendar_date: dateReconciliation.resolvedDateStr }, true)
    }
  }, [dateReconciliation.reconciled, dateReconciliation.resolvedDateStr, listNavigate])

  const setCurrentDate = React.useCallback(
    (date: Date) => listNavigate({ calendar_date: format(date, 'yyyy-MM-dd'), calendar_list_page: null }),
    [listNavigate],
  )

  const setView = React.useCallback(
    (value: V40CalendarView) => listNavigate({ calendar_view: value, calendar_list_page: null }),
    [listNavigate],
  )

  const [weekGrouped, setWeekGrouped] = React.useState(true)
  const [weekDensity, setWeekDensity] = React.useState<V40WeekDensity>('compact')

  const [shifts, setShifts] = React.useState<Shift[]>([])
  const [brands, setBrands] = React.useState<Brand[]>([])
  const [platforms, setPlatforms] = React.useState<Platform[]>([])
  const [campaigns, setCampaigns] = React.useState<Campaign[]>([])
  const [users, setUsers] = React.useState<User[]>([])
  const [registrations, setRegistrations] = React.useState<ShiftRegistration[]>([])
  const [reports, setReports] = React.useState<Report[]>([])
  const [reportsReady, setReportsReady] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [loadingMore, setLoadingMore] = React.useState(false)
  const [windowComplete, setWindowComplete] = React.useState(true)
  const [loadError, setLoadError] = React.useState<unknown>(null)

  const [exportOpen, setExportOpen] = React.useState(false)
  const [showForm, setShowForm] = React.useState(false)
  const [showRepeatForm, setShowRepeatForm] = React.useState(false)
  const [selectedShift, setSelectedShift] = React.useState<Shift | null>(null)
  const [selectedShiftTab, setSelectedShiftTab] = React.useState<string | undefined>(undefined)
  const [previewShift, setPreviewShift] = React.useState<Shift | null>(null)
  const [selectedDay, setSelectedDay] = React.useState<Date | null>(null)
  const [selectedGroupKey, setSelectedGroupKey] = React.useState<{ date: string; key: string } | null>(null)
  const [editingShift, setEditingShift] = React.useState<Shift | null>(null)
  const [duplicateShift, setDuplicateShift] = React.useState<Shift | null>(null)
  const [showFilters, setShowFilters] = React.useState(false)
  const [showBulkStaffingApproval, setShowBulkStaffingApproval] = React.useState(false)
  const [bulkApprovalLoading, setBulkApprovalLoading] = React.useState(false)
  const [showBulkDelete, setShowBulkDelete] = React.useState(false)
  const [showBulkStaffingAssign, setShowBulkStaffingAssign] = React.useState(false)
  const [showBulkRegistration, setShowBulkRegistration] = React.useState(false)

  const shiftChildOpen = Boolean(previewShift || selectedShift || editingShift || duplicateShift)

  const handleSelectShift = React.useCallback((shift: Shift | null, initialTab?: string) => {
    setSelectedShift(shift)
    setSelectedShiftTab(initialTab)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      if (shift) {
        url.searchParams.set('shift_id', shift.id)
        if (initialTab) url.searchParams.set('shift_tab', initialTab)
      } else {
        url.searchParams.delete('shift_id')
        url.searchParams.delete('shiftId')
        url.searchParams.delete('shift_tab')
      }
      window.history.replaceState(null, '', url.toString())
    }
  }, [])

  const urlShiftId = params.get('shift_id') || params.get('shiftId')
  const urlShiftTab = params.get('shift_tab') || undefined
  React.useEffect(() => {
    if (!urlShiftId || selectedShift?.id === urlShiftId) return
    let active = true
    const frame = requestAnimationFrame(() => {
      if (!active) return
      const matched = shifts.find(s => s.id === urlShiftId)
      if (matched) {
        setSelectedShift(matched)
        setSelectedShiftTab(urlShiftTab)
      } else {
        void shiftService
          .getById(urlShiftId)
          .then(loaded => {
            if (active && loaded) {
              setSelectedShift(loaded)
              setSelectedShiftTab(urlShiftTab)
            }
          })
          .catch(() => {
            // Ignore invalid deep-link shift id
          })
      }
    })
    return () => {
      active = false
      cancelAnimationFrame(frame)
    }
  }, [urlShiftId, urlShiftTab, shifts, selectedShift?.id])

  const searchTerm = params.get('calendar_search') ?? ''
  const [searchInput, setSearchInput] = React.useState(searchTerm)
  React.useEffect(() => {
    const timer = window.setTimeout(() => setSearchInput(searchTerm), 0)
    return () => window.clearTimeout(timer)
  }, [searchTerm])
  React.useEffect(() => {
    if (searchInput === searchTerm) return
    const timer = window.setTimeout(() => listNavigate({ calendar_search: searchInput || null, calendar_list_page: null }, true), 250)
    return () => window.clearTimeout(timer)
  }, [listNavigate, searchInput, searchTerm])

  const [selectedShiftIds, setSelectedShiftIds] = React.useState<Set<string>>(new Set())

  const setFilters = React.useCallback(
    (value: CalendarFilterState, nextExtra?: V40ExtraFilters) => {
      const updates: Record<string, string | null> = {
        calendar_filters: JSON.stringify(value),
        calendar_list_page: null,
      }
      if (nextExtra) {
        const isDefaultExtra = JSON.stringify(nextExtra) === JSON.stringify(DEFAULT_V40_EXTRA_FILTERS)
        updates.calendar_v40_extra = isDefaultExtra ? null : JSON.stringify(nextExtra)
      }
      listNavigate(updates)
    },
    [listNavigate],
  )

  const setExtraFilters = React.useCallback(
    (nextExtra: V40ExtraFilters) => {
      const isDefault = JSON.stringify(nextExtra) === JSON.stringify(DEFAULT_V40_EXTRA_FILTERS)
      listNavigate({ calendar_v40_extra: isDefault ? null : JSON.stringify(nextExtra), calendar_list_page: null })
    },
    [listNavigate],
  )

  const rawTime = params.get('calendar_time')
  const listTimeOverride =
    rawTime === 'all' || rawTime === 'today' || rawTime === 'current_week' || rawTime === 'current_month' || rawTime === 'custom'
      ? rawTime
      : null
  const listTimeFilter = effectiveListTimeFilter(filters.time, listTimeOverride)

  const dataScope = React.useMemo(
    () =>
      calendarDataScope(
        view,
        currentDate,
        view === 'list' ? listTimeFilter : filters.time,
        filters.customFrom,
        filters.customTo,
        false,
      ),
    [currentDate, filters.customFrom, filters.customTo, filters.time, listTimeFilter, view],
  )
  const authorityScope = React.useMemo(() => calendarAuthorityScope(dataScope), [dataScope])
  const canSelectListShifts =
    !!currentUser &&
    (hasPermission(currentUser, 'shifts.export') ||
      hasPermission(currentUser, 'shifts.delete') ||
      hasPermission(currentUser, 'shifts.assign_staff') ||
      hasPermission(currentUser, 'shifts.approve_registration'))

  const { page: listPage, pageSize: listSize } = listPagination
  const [listTotal, setListTotal] = React.useState(0)
  const listQuery = JSON.stringify({
    search: searchTerm,
    brandIds: filters.brandIds,
    platformIds: filters.platformIds,
    campaignIds: filters.campaignIds,
    studios: filters.studios,
    statuses: filters.statuses,
    hostIds: filters.hostIds,
    supportIds: filters.supportIds,
    technicalIds: filters.technicalIds,
    operationalRoles: filters.operationalRoles,
    staffingStates: filters.staffingStates,
    registrationStates: filters.registrationStates,
    hasImportedStaffing: filters.hasImportedStaffing,
    from: dataScope.startDate,
    to: dataScope.endDate,
  })
  const operationalQuery =
    view === 'list' ? listQuery : JSON.stringify({ from: authorityScope.startDate, to: authorityScope.endDate })
  const previousListQuery = React.useRef(listQuery)
  React.useEffect(() => {
    if (previousListQuery.current === listQuery) return
    previousListQuery.current = listQuery
    if (view === 'list') listNavigate({ calendar_list_page: null }, true)
  }, [listNavigate, listQuery, view])

  const identity = currentUser
    ? `${currentUser.id}:${currentUser.system_permission ?? currentUser.role}:${currentUser.updated_at}`
    : ''
  const [loadedIdentity, setLoadedIdentity] = React.useState('')
  const requestKey = `${identity}:${view}:${listPage}:${listSize}:${operationalQuery}`
  const [loadedKey, setLoadedKey] = React.useState('')
  const requestVersion = React.useRef(0)
  const requestController = React.useRef<AbortController | null>(null)

  const loadReferenceData = React.useCallback(() => {
    if (!currentUser) return Promise.resolve()
    return getCalendarReferences(currentUser).then(data => {
      setBrands(data.brands)
      setPlatforms(data.platforms)
      setCampaigns(data.campaigns)
      setUsers(data.users)
    })
  }, [currentUser])

  const loadData = React.useCallback(
    async (reuseCache = false) => {
      if (!identity) return
      requestController.current?.abort()
      const controller = new AbortController()
      requestController.current = controller
      const version = ++requestVersion.current
      const filters = JSON.parse(operationalQuery)
      const cacheKey = pageCacheKey(identity, 'calendar_window', {
        view,
        page: listPage,
        pageSize: listSize,
        filters,
      })
      if (!reuseCache) invalidatePageCache(undefined, 'calendar_window')
      else {
        const cached = readPageCache<ShiftListPage>(cacheKey)
        if (cached) {
          setLoadError(null)
          setLoading(false)
          setLoadingMore(false)
          setWindowComplete(true)
          setListTotal(cached.total)
          setShifts(cached.items)
          setRegistrations(cached.registrations)
          setLoadedIdentity(identity)
          setLoadedKey(requestKey)
          return
        }
      }
      setLoading(true)
      setLoadingMore(false)
      setWindowComplete(false)
      setLoadError(null)
      try {
        const result =
          view === 'list'
            ? await shiftService.getCalendarPage({ page: listPage, pageSize: listSize, filters }, controller.signal)
            : await readCalendarWindow(filters, controller.signal, first => {
                if (version !== requestVersion.current || controller.signal.aborted) return
                setShifts(first.items)
                setRegistrations(first.registrations)
                setListTotal(first.total)
                setLoadedIdentity(identity)
                setLoadedKey(requestKey)
                setLoading(false)
                setLoadingMore(true)
                setWindowComplete(false)
              })
        if (version !== requestVersion.current || controller.signal.aborted) return
        if (view === 'list' && result.page !== listPage) {
          listNavigate({ calendar_list_page: String(result.page) }, true)
        }
        writePageCache(cacheKey, result)
        setWindowComplete(true)
        setListTotal(result.total)
        setShifts(result.items)
        setRegistrations(result.registrations)
        setLoadedIdentity(identity)
        setLoadedKey(requestKey)
      } catch (error: unknown) {
        if (version === requestVersion.current && !controller.signal.aborted) {
          setShifts([])
          setRegistrations([])
          setLoadedKey('')
          setWindowComplete(false)
          setLoadError(error)
        }
      } finally {
        if (version === requestVersion.current) {
          setLoading(false)
          setLoadingMore(false)
        }
      }
    },
    [identity, listNavigate, listPage, operationalQuery, listSize, requestKey, view],
  )

  useShiftChangeRefresh(() => loadData(false))

  React.useEffect(() => {
    const generation = requestVersion
    const frame = window.requestAnimationFrame(() => {
      void loadData(true)
    })
    return () => {
      window.cancelAnimationFrame(frame)
      requestController.current?.abort()
      ++generation.current
    }
  }, [loadData])

  React.useEffect(() => {
    let active = true
    const frame = window.requestAnimationFrame(() => {
      void loadReferenceData().catch(error => {
        if (active) setLoadError(error)
      })
    })
    return () => {
      active = false
      window.cancelAnimationFrame(frame)
    }
  }, [loadReferenceData])

  React.useEffect(() => {
    if (createRequest > 0) {
      const timer = setTimeout(() => setShowForm(true), 0)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [createRequest])

  const registerForShift = React.useCallback(
    async (shiftId: string, role: OperationalRole, segmentId?: string) => {
      if (!currentUser) throw new Error('AUTH_REQUIRED')
      try {
        if (segmentId) await shiftRegistrationService.registerForSegment(segmentId, currentUser.id, role)
        else await shiftRegistrationService.register(shiftId, currentUser.id, role)
        await loadData()
        toast({ title: t('success'), description: t('registrationPending'), variant: 'success' })
      } catch (error) {
        toast({
          title: t('error'),
          description: error instanceof Error ? error.message : t('validationError'),
          variant: 'destructive',
        })
        throw error
      }
    },
    [currentUser, loadData, t, toast],
  )

  const displayFilters = React.useMemo(() => {
    if (view !== 'list' && filters.time === 'all' && dataScope.startDate && dataScope.endDate) {
      return {
        ...filters,
        time: 'custom' as const,
        customFrom: view === 'week' || view === 'day' ? authorityScope.startDate! : dataScope.startDate,
        customTo: dataScope.endDate,
      }
    }
    return { ...filters, time: view === 'list' ? listTimeFilter : filters.time }
  }, [authorityScope.startDate, dataScope.endDate, dataScope.startDate, filters, listTimeFilter, view])

  const filteredShifts = React.useMemo(() => {
    const base = filterCalendarShifts(shifts, displayFilters, searchTerm, {
      currentDate,
      brands,
      platforms,
      campaigns,
      registrations,
    })
    return applyV40ExtraFilters(base, extraFilters, registrations, currentUser?.id)
  }, [shifts, displayFilters, searchTerm, currentDate, brands, platforms, campaigns, registrations, extraFilters, currentUser?.id])

  const dayReportIds = selectedDay
    ? filteredShifts
        .filter(shift => shift.date === format(selectedDay, 'yyyy-MM-dd'))
        .map(shift => shift.id)
        .join(',')
    : ''
  React.useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setReportsReady(false)
      setReports([])
      if (!dayReportIds) return
      void reportService
        .getForShifts(dayReportIds.split(','))
        .then(data => {
          if (active) {
            setReports(data)
            setReportsReady(true)
          }
        })
        .catch(error => {
          if (active) {
            toast({
              title: t('error'),
              description: error instanceof Error ? error.message : t('validationError'),
              variant: 'destructive',
            })
          }
        })
    }, 0)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [dayReportIds, t, toast])

  const listShifts = view === 'list' && loadedKey === requestKey ? filteredShifts : EMPTY_SHIFTS
  const [selectionScope, setSelectionScope] = React.useState(listShifts)
  if (selectionScope !== listShifts) {
    setSelectionScope(listShifts)
    setSelectedShiftIds(current => {
      const next = new Set(getVisibleShiftSelection(listShifts, current).selectedVisibleShiftIds)
      return next.size === current.size ? current : next
    })
  }
  const visibleSelection = React.useMemo(
    () => getVisibleShiftSelection(view === 'list' ? listShifts : filteredShifts, selectedShiftIds),
    [filteredShifts, listShifts, selectedShiftIds, view],
  )
  const selectedVisibleShiftIdSet = React.useMemo(
    () => new Set(visibleSelection.selectedVisibleShiftIds),
    [visibleSelection.selectedVisibleShiftIds],
  )

  const studioOptions = React.useMemo(() => buildStudioFilterOptions(shifts), [shifts])
  const calendarScopeShifts = React.useMemo(
    () =>
      loadedKey === requestKey
        ? shiftsInCalendarScope(view === 'list' ? listShifts : filteredShifts, view, currentDate)
        : EMPTY_SHIFTS,
    [currentDate, filteredShifts, listShifts, loadedKey, requestKey, view],
  )
  const pendingStaffingRegistrations = React.useMemo(
    () => pendingRegistrationsInScope(registrations, calendarScopeShifts),
    [calendarScopeShifts, registrations],
  )
  const pendingStaffingCount = calendarScopeShifts.reduce(
    (count, shift) =>
      count +
      (shift.staffing_summary?.reduce((total, role) => total + role.pending, 0) ??
        pendingStaffingRegistrations.filter(row => row.shift_id === shift.id).length),
    0,
  )

  const openBulkStaffingApproval = async () => {
    if (bulkApprovalLoading || loadingMore || !windowComplete || loadedKey !== requestKey) return
    const version = requestVersion.current
    setBulkApprovalLoading(true)
    try {
      const records = await shiftRegistrationService.getForShifts(calendarScopeShifts.map(shift => shift.id))
      if (version !== requestVersion.current) return
      setRegistrations(records)
      setShowBulkStaffingApproval(true)
    } catch (error) {
      toast({
        title: t('error'),
        description: error instanceof Error ? error.message : t('validationError'),
        variant: 'destructive',
      })
    } finally {
      setBulkApprovalLoading(false)
    }
  }

  const navigatePeriod = (direction: 'prev' | 'next') => {
    const nextDate =
      view === 'month' || view === 'list'
        ? addMonths(currentDate, direction === 'prev' ? -1 : 1)
        : view === 'week'
          ? addWeeks(currentDate, direction === 'prev' ? -1 : 1)
          : addDays(currentDate, direction === 'prev' ? -1 : 1)

    const nextDateStr = format(nextDate, 'yyyy-MM-dd')
    const activeTimeFilter = view === 'list' ? listTimeFilter : filters.time

    let shouldResetTime = false
    if (activeTimeFilter === 'custom') {
      shouldResetTime = !isViewWithinDateRange(view, nextDate, filters.customFrom, filters.customTo)
    } else if (activeTimeFilter === 'today') {
      shouldResetTime = nextDateStr !== today
    } else if (activeTimeFilter === 'current_week') {
      const todayDate = new Date(`${today}T12:00:00`)
      shouldResetTime = !isViewWithinDateRange(
        view,
        nextDate,
        format(startOfWeek(todayDate), 'yyyy-MM-dd'),
        format(endOfWeek(todayDate), 'yyyy-MM-dd'),
      )
    } else if (activeTimeFilter === 'current_month') {
      const todayDate = new Date(`${today}T12:00:00`)
      shouldResetTime = !isViewWithinDateRange(
        view,
        nextDate,
        format(startOfMonth(todayDate), 'yyyy-MM-dd'),
        format(endOfMonth(todayDate), 'yyyy-MM-dd'),
      )
    }

    if (shouldResetTime) {
      const preservedFilters: CalendarFilterState = {
        ...filters,
        time: 'all',
        customFrom: '',
        customTo: '',
      }
      listNavigate({
        calendar_date: nextDateStr,
        calendar_filters: JSON.stringify(preservedFilters),
        calendar_time: null,
        calendar_list_page: null,
      })
      toast({
        title: language === 'vi' ? 'Đã bỏ bộ lọc thời gian' : 'Time filter cleared',
        description:
          language === 'vi'
            ? 'Đã tự động chuyển về tất cả thời gian vì bạn chuyển ra ngoài khoảng lọc. Các bộ lọc khác vẫn được giữ nguyên.'
            : 'Automatically reset time filter to all because you navigated outside the filtered period. Other filters were preserved.',
        variant: 'info',
      })
    } else {
      setCurrentDate(nextDate)
    }
  }

  const goToToday = () => {
    const todayDate = new Date(`${today}T12:00:00`)
    const activeTimeFilter = view === 'list' ? listTimeFilter : filters.time
    const shouldResetTime =
      activeTimeFilter === 'custom' && !isViewWithinDateRange(view, todayDate, filters.customFrom, filters.customTo)

    if (shouldResetTime) {
      const preservedFilters: CalendarFilterState = {
        ...filters,
        time: 'all',
        customFrom: '',
        customTo: '',
      }
      listNavigate({
        calendar_date: today,
        calendar_filters: JSON.stringify(preservedFilters),
        calendar_time: null,
        calendar_list_page: null,
      })
      toast({
        title: language === 'vi' ? 'Đã bỏ bộ lọc thời gian' : 'Time filter cleared',
        description:
          language === 'vi'
            ? 'Đã tự động chuyển về tất cả thời gian vì bạn chuyển về hôm nay. Các bộ lọc khác vẫn được giữ nguyên.'
            : 'Automatically reset time filter to all because you jumped to today. Other filters were preserved.',
        variant: 'info',
      })
    } else {
      setCurrentDate(todayDate)
    }
  }

  const clearFilters = () => {
    setSearchInput('')
    listNavigate({
      calendar_filters: null,
      calendar_v40_extra: null,
      calendar_search: null,
      calendar_time: null,
      calendar_list_page: null,
    })
  }

  const applyDrawerFilters = (
    draftFilters: CalendarFilterState,
    draftTime: CalendarFilterState['time'],
    draftExtra: V40ExtraFilters,
    jumpDate?: string,
  ) => {
    if (!calendarTimeScope(draftTime, currentDate, draftFilters.customFrom, draftFilters.customTo).valid) return
    const targetDate = jumpDate || resolveDateFilterSyncTarget(draftTime, draftFilters.customFrom, today)
    const nextFilters: CalendarFilterState = { ...draftFilters, time: draftTime }
    const isDefaultExtra = JSON.stringify(draftExtra) === JSON.stringify(DEFAULT_V40_EXTRA_FILTERS)
    listNavigate({
      calendar_filters: JSON.stringify(nextFilters),
      calendar_v40_extra: isDefaultExtra ? null : JSON.stringify(draftExtra),
      ...(view === 'list' ? { calendar_time: draftTime } : { calendar_time: null }),
      ...(targetDate ? { calendar_date: targetDate } : {}),
      calendar_list_page: null,
    })
    setShowFilters(false)
  }

  const toggleMissingQuick = () => {
    setExtraFilters({ ...extraFilters, missingOnly: !extraFilters.missingOnly })
  }

  const toggleSelectShift = (shiftId: string) => {
    setSelectedShiftIds(prev => {
      const next = new Set(prev)
      if (next.has(shiftId)) next.delete(shiftId)
      else next.add(shiftId)
      return next
    })
  }

  const toggleAllVisibleShifts = () => {
    setSelectedShiftIds(current =>
      toggleAllVisibleShiftSelection(view === 'list' ? listShifts : filteredShifts, current),
    )
  }

  const clearSelection = () => setSelectedShiftIds(new Set())

  const extraFilterCount =
    extraFilters.agencies.length +
    extraFilters.sources.length +
    (extraFilters.registrationOpen ? 1 : 0) +
    (extraFilters.staffAssignment ? 1 : 0) +
    (extraFilters.personId ? 1 : 0) +
    (extraFilters.timeFrom ? 1 : 0) +
    (extraFilters.timeTo ? 1 : 0) +
    (extraFilters.batchId ? 1 : 0) +
    (extraFilters.missingOnly ? 1 : 0)

  const activeFilterCount =
    [
      filters.brandIds,
      filters.platformIds,
      filters.campaignIds,
      filters.studios,
      filters.statuses,
      filters.hostIds,
      filters.supportIds,
      filters.technicalIds,
      filters.operationalRoles,
      filters.staffingStates,
      filters.registrationStates,
    ].reduce((count, values) => count + values.length, 0) +
    ((view === 'list' ? listTimeFilter : filters.time) !== 'all' ? 1 : 0) +
    (searchTerm ? 1 : 0) +
    (filters.hasImportedStaffing ? 1 : 0) +
    extraFilterCount

  const activeShifts = view === 'list' ? listShifts : filteredShifts

  return {
    currentUser,
    language,
    t,
    today,
    rawDate,
    view,
    displayView,
    setView,
    currentDate,
    setCurrentDate,
    navigatePeriod,
    goToToday,
    weekGrouped,
    setWeekGrouped,
    weekDensity,
    setWeekDensity,
    filters,
    extraFilters,
    setFilters,
    setExtraFilters,
    listTimeFilter,
    clearFilters,
    applyDrawerFilters,
    toggleMissingQuick,
    activeFilterCount,
    hasActiveFilters: activeFilterCount > 0,
    searchInput,
    setSearchInput,
    searchTerm,
    shifts,
    filteredShifts,
    listShifts,
    activeShifts,
    brands,
    platforms,
    campaigns,
    users,
    registrations,
    reports,
    reportsReady,
    studioOptions,
    loading,
    loadingMore,
    windowComplete,
    loadError,
    identity,
    loadedIdentity,
    requestKey,
    loadedKey,
    listPage,
    listSize,
    listTotal,
    setListPage: listPagination.setPage,
    setListPageSize: listPagination.setPageSize,
    listNavigate,
    listQuery,
    selectedShiftIds,
    setSelectedShiftIds,
    visibleSelection,
    selectedVisibleShiftIdSet,
    canSelectListShifts,
    toggleSelectShift,
    toggleAllVisibleShifts,
    clearSelection,
    calendarScopeShifts,
    pendingStaffingRegistrations,
    pendingStaffingCount,
    bulkApprovalLoading,
    openBulkStaffingApproval,
    showBulkStaffingApproval,
    setShowBulkStaffingApproval,
    showBulkDelete,
    setShowBulkDelete,
    showBulkStaffingAssign,
    setShowBulkStaffingAssign,
    showBulkRegistration,
    setShowBulkRegistration,
    exportOpen,
    setExportOpen,
    showForm,
    setShowForm,
    showRepeatForm,
    setShowRepeatForm,
    showFilters,
    setShowFilters,
    selectedShift,
    selectedShiftTab,
    handleSelectShift,
    previewShift,
    setPreviewShift,
    selectedDay,
    setSelectedDay,
    selectedGroupKey,
    setSelectedGroupKey,
    editingShift,
    setEditingShift,
    duplicateShift,
    setDuplicateShift,
    shiftChildOpen,
    loadData,
    loadReferenceData,
    registerForShift,
  }
}
