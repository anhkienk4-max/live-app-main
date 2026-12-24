'use client'

import * as React from 'react'
import { useListPagination } from '@/lib/hooks/useListPagination'
import { shiftRegistrationService, shiftService, reportService } from '@/lib/services/dataService'
import { getCalendarReferences } from '@/lib/services/calendarReferenceData'
import { readCalendarWindow } from '@/lib/services/calendarWindow'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { invalidatePageCache, pageCacheKey, readPageCache, writePageCache } from '@/lib/services/operationsPageCache'
import type { ShiftListPage } from '@/lib/services/operationsPageService'
import type { Shift, Brand, Platform, Campaign, User, OperationalRole, ShiftRegistration, Report } from '@/lib/types/database.types'
import { format, addMonths, addDays, addWeeks, startOfWeek, endOfWeek, startOfMonth, endOfMonth } from 'date-fns'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { hasPermission } from '@/lib/permissions'
import { useTranslation } from '@/lib/i18n'
import { useToast } from '@/components/ui/toast'
import { enUS, vi } from 'date-fns/locale'
import { businessLocalDate } from '@/lib/utils/shiftUtils'
import { shiftsForGridDate } from '@/lib/utils/timeGrid'
import { pendingRegistrationsInScope, shiftsInCalendarScope } from '@/lib/utils/calendarStaffingApproval'
import {
  buildStudioFilterOptions, effectiveListTimeFilter, filterCalendarShifts, calendarTimeScope,
  getVisibleShiftSelection, toggleAllVisibleShiftSelection, type CalendarFilterState,
} from '@/lib/utils/calendarFilters'
import {
  calendarAuthorityScope, calendarDataScope, isViewWithinDateRange, reconcileCalendarViewportDate, resolveDateFilterSyncTarget,
} from '@/lib/utils/calendarRange'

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


export function useCalendarView(createRequest: number, onCreateOpened?: (value: number) => void) {
  const { currentUser } = useCurrentUser()
  const { language, t } = useTranslation()
  const { toast } = useToast()
  const dateLocale = language === 'vi' ? vi : enUS
  const timeFilterLabels = language === 'vi'
    ? { all: 'Tất cả thời gian', week: 'Tuần đang xem', month: 'Tháng đang xem', studios: 'Tất cả Studio', unassigned: 'Chưa gán Studio' }
    : { all: 'All time', week: 'Current week', month: 'Current month', studios: 'All studios', unassigned: 'Unassigned' }
  const listPagination = useListPagination('calendar_list', 10)
  const { params, navigate: listNavigate } = listPagination
  const mobileCompactCalendar = params.get('calendar_mobile_mode') === 'compact'
  const mobileFullCalendar = !mobileCompactCalendar
  const rawView = params.get('calendar_view')
  const view: 'month' | 'week' | 'day' | 'list' =
    rawView === 'month' || rawView === 'week' || rawView === 'day' || rawView === 'list' || rawView === 'table' || rawView === 'cards'
      ? (rawView === 'table' || rawView === 'cards' ? 'list' : rawView)
      : hasPermission(currentUser, 'shifts.approve_registration') ? 'week' : 'month'
  const displayView: 'month' | 'week' | 'day' | 'list' | 'table' | 'cards' =
    rawView === 'table' || rawView === 'cards' ? rawView : view
  const [today] = React.useState(() => businessLocalDate())
  const rawDate = params.get('calendar_date') ?? today
  const encodedFilters = params.get('calendar_filters') ?? ''
  const filters = React.useMemo((): CalendarFilterState => {
    try {
      const parsed = JSON.parse(encodedFilters)
      return { ...DEFAULT_CALENDAR_FILTERS, ...parsed,
        ...Object.fromEntries(Object.keys(DEFAULT_CALENDAR_FILTERS).filter(key => Array.isArray(DEFAULT_CALENDAR_FILTERS[key as keyof CalendarFilterState])).map(key => [key, Array.isArray(parsed[key]) ? parsed[key].filter((value: unknown) => typeof value === 'string') : []])),
        time: ['all', 'today', 'current_week', 'current_month', 'custom'].includes(parsed.time) ? parsed.time : 'all',
        customFrom: typeof parsed.customFrom === 'string' ? parsed.customFrom : '',
        customTo: typeof parsed.customTo === 'string' ? parsed.customTo : '',
        hasImportedStaffing: parsed.hasImportedStaffing === true,
      }
    } catch { return DEFAULT_CALENDAR_FILTERS }
  }, [encodedFilters])


  const parsedCurrentDate = React.useMemo(() => {
    const parsed = new Date(rawDate + 'T12:00:00')
    return Number.isFinite(parsed.getTime()) && format(parsed, 'yyyy-MM-dd') === rawDate ? parsed : new Date(today + 'T12:00:00')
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

  const setCurrentDate = (date: Date) => listNavigate({ calendar_date: format(date, 'yyyy-MM-dd'), calendar_list_page: null })
  const setView = React.useCallback((value: 'month' | 'week' | 'day' | 'list' | 'table' | 'cards') => listNavigate({ calendar_view: value, calendar_list_page: null }), [listNavigate])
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
  const [referenceError, setReferenceError] = React.useState<unknown>(null)
  const [referencesReady, setReferencesReady] = React.useState(false)
  const referenceController = React.useRef<AbortController | null>(null)
  const [exportOpen, setExportOpen] = React.useState(false)
  const [showForm, setShowForm] = React.useState(false)
  const [selectedShift, setSelectedShift] = React.useState<Shift | null>(null)

  const handleSelectShift = React.useCallback((shift: Shift | null) => {
    setSelectedShift(shift)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      if (shift) {
        url.searchParams.set('shift_id', shift.id)
      } else {
        url.searchParams.delete('shift_id')
        url.searchParams.delete('shiftId')
        url.searchParams.delete('shift_tab')
      }
      window.history.replaceState(null, '', url.toString())
    }
  }, [])

  // Deep-link to a specific shift from URL query param
  const urlShiftId = params.get('shift_id') || params.get('shiftId')
  React.useEffect(() => {
    if (!urlShiftId || selectedShift?.id === urlShiftId) return
    let active = true
    const frame = requestAnimationFrame(() => {
      if (!active) return
      const matched = shifts.find(s => s.id === urlShiftId)
      if (matched) {
        setSelectedShift(matched)
      } else {
        void shiftService.getById(urlShiftId).then(loaded => {
          if (active && loaded) setSelectedShift(loaded)
        }).catch(() => {
          // Ignore invalid deep-link shift id
        })
      }
    })
    return () => {
      active = false
      cancelAnimationFrame(frame)
    }
  }, [urlShiftId, shifts, selectedShift?.id])
  const [previewShift, setPreviewShift] = React.useState<Shift | null>(null)
  const [selectedDay, setSelectedDay] = React.useState<Date | null>(null)
  const [editingShift, setEditingShift] = React.useState<Shift | null>(null)
  const shiftChildOpen = Boolean(previewShift || selectedShift || editingShift)
  const [showFilters, setShowFilters] = React.useState(false)
  const [draftFilters, setDraftFilters] = React.useState<CalendarFilterState>(DEFAULT_CALENDAR_FILTERS)
  const [draftTime, setDraftTime] = React.useState<CalendarFilterState['time']>('all')
  const [showBulkStaffingApproval, setShowBulkStaffingApproval] = React.useState(false)
  const [bulkApprovalLoading, setBulkApprovalLoading] = React.useState(false)
  const [showBulkDelete, setShowBulkDelete] = React.useState(false)
  const [showBulkStaffingAssign, setShowBulkStaffingAssign] = React.useState(false)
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
  const setFilters = (value: CalendarFilterState) => listNavigate({
    calendar_filters: JSON.stringify(value),
    ...(view === 'list' ? { calendar_time: value.time } : {}),
    calendar_list_page: null,
  })
  const rawTime = params.get('calendar_time')
  const listTimeOverride = rawTime === 'all' || rawTime === 'today' || rawTime === 'current_week' || rawTime === 'current_month' || rawTime === 'custom' ? rawTime : null
  const listTimeFilter = effectiveListTimeFilter(filters.time, listTimeOverride)
  const dataScope = React.useMemo(
    () => calendarDataScope(view, currentDate, view === 'list' ? listTimeFilter : filters.time, filters.customFrom, filters.customTo, false),
    [currentDate, filters.customFrom, filters.customTo, filters.time, listTimeFilter, view],
  )
  const authorityScope = React.useMemo(() => calendarAuthorityScope(dataScope), [dataScope])
  const canSelectListShifts = view === 'list' && !!currentUser && (
    hasPermission(currentUser, 'shifts.export') || hasPermission(currentUser, 'shifts.delete')
  )

  const { page: listPage, pageSize: listSize } = listPagination
  const [listTotal, setListTotal] = React.useState(0)
  const listQuery = JSON.stringify({
    search: searchTerm, brandIds: filters.brandIds, platformIds: filters.platformIds, campaignIds: filters.campaignIds,
    studios: filters.studios, statuses: filters.statuses, hostIds: filters.hostIds, supportIds: filters.supportIds,
    technicalIds: filters.technicalIds, operationalRoles: filters.operationalRoles, staffingStates: filters.staffingStates,
    registrationStates: filters.registrationStates, hasImportedStaffing: filters.hasImportedStaffing,
    from: dataScope.startDate, to: dataScope.endDate,
  })
  const operationalQuery = view === 'list' ? listQuery : JSON.stringify({ from: authorityScope.startDate, to: authorityScope.endDate })
  const previousListQuery = React.useRef(listQuery)
  const calendarRoot = React.useRef<HTMLDivElement>(null)
  const scrollContext = view + ':' + rawDate + ':' + listPage + ':' + listSize + ':' + listQuery
  const previousScrollContext = React.useRef(scrollContext)
  React.useEffect(() => {
    if (previousScrollContext.current === scrollContext) return
    previousScrollContext.current = scrollContext
    const frame = window.requestAnimationFrame(() => {
      const root = calendarRoot.current
      const viewportTop = root?.closest('main')?.getBoundingClientRect().top ?? 0
      if (root && root.getBoundingClientRect().top < viewportTop) root.scrollIntoView({ block: 'start' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [scrollContext])
  React.useEffect(() => {
    if (previousListQuery.current === listQuery) return
    previousListQuery.current = listQuery
    if (view === 'list') listNavigate({ calendar_list_page: null }, true)
  }, [listNavigate, listQuery, view])

  const identity=currentUser?currentUser.id+':'+(currentUser.system_permission??currentUser.role)+':'+currentUser.updated_at:''
  const requestKey = identity + ':' + view + ':' + listPage + ':' + listSize + ':' + operationalQuery
  const [loadedKey, setLoadedKey] = React.useState('')
  const requestVersion = React.useRef(0)
  const requestController = React.useRef<AbortController | null>(null)

  const loadReferenceData = React.useCallback(async () => {
    if (!currentUser) return
    referenceController.current?.abort()
    const controller = new AbortController()
    referenceController.current = controller
    setReferenceError(null)
    try {
      const data = await withReadDeadline(() => getCalendarReferences(currentUser), 30_000, controller.signal)
      if (controller.signal.aborted) return
      setBrands(data.brands)
      setPlatforms(data.platforms)
      setCampaigns(data.campaigns)
      setUsers(data.users)
      setReferencesReady(true)
    } catch (error) {
      if (!controller.signal.aborted) setReferenceError(error)
    }
  }, [currentUser])

  const loadData = React.useCallback(async (reuseCache = false) => {
    if (!identity) return
    requestController.current?.abort()
    const controller = new AbortController()
    requestController.current = controller
    const version = ++requestVersion.current
    const filters = JSON.parse(operationalQuery)
    const cacheKey = pageCacheKey(identity, 'calendar_window', { view, page: listPage, pageSize: listSize, filters })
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
        setLoadedKey(requestKey)
        return
      }
    }
    setLoading(true)
    setLoadingMore(false)
    setWindowComplete(false)
    setLoadError(null)
    try {
      const result = await withReadDeadline(signal => view === 'list'
        ? shiftService.getCalendarPage({ page: listPage, pageSize: listSize, filters }, signal)
        : readCalendarWindow(filters, signal, first => {
            // First 50 shifts are available before the remaining pages in this window.
            // Incomplete windows are never persisted or used for bulk approval.
            if (version !== requestVersion.current || signal.aborted) return
            setShifts(first.items)
            setRegistrations(first.registrations)
            setListTotal(first.total)
            setLoadedKey(requestKey)
            setLoading(false)
            setLoadingMore(true)
            setWindowComplete(false)
          }), 45_000, controller.signal)
      if (version !== requestVersion.current || controller.signal.aborted) return
      if (view === 'list' && result.page !== listPage) listNavigate({ calendar_list_page: String(result.page) }, true)
      writePageCache(cacheKey, result)
      setWindowComplete(true)
      setListTotal(result.total)
      setShifts(result.items)
      setRegistrations(result.registrations)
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
  }, [identity, listNavigate, listPage, operationalQuery, listSize, requestKey, view])
  useShiftChangeRefresh(() => loadData(false))

  React.useEffect(() => {
    const generation = requestVersion
    const frame = window.requestAnimationFrame(() => { void loadData(true) })
    return () => { window.cancelAnimationFrame(frame); requestController.current?.abort(); ++generation.current }
  }, [loadData])

  React.useEffect(() => {
    const frame = window.requestAnimationFrame(() => { void loadReferenceData() })
    return () => { window.cancelAnimationFrame(frame); referenceController.current?.abort() }
  }, [loadReferenceData])

  React.useEffect(() => {
    if (!createRequest || !referencesReady) return
    const timer = window.setTimeout(() => {
      setShowForm(true)
      onCreateOpened?.(0)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [createRequest, onCreateOpened, referencesReady])

  const registerForShift = React.useCallback(async (shiftId: string, role: OperationalRole, segmentId?: string) => {
    if (!currentUser) throw new Error('AUTH_REQUIRED')
    try {
      if (segmentId) await shiftRegistrationService.registerForSegment(segmentId, currentUser.id, role)
      else await shiftRegistrationService.register(shiftId, currentUser.id, role)
      await loadData()
      toast({ title: t('success'), description: t('registrationPending'), variant: 'success' })
    } catch (error) {
      toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
      throw error
    }
  }, [currentUser, loadData, t, toast])

  const displayFilters = React.useMemo(() => {
    if (view !== 'list' && filters.time === 'all' && dataScope.startDate && dataScope.endDate) {
      return { ...filters, time: 'custom' as const, customFrom: authorityScope.startDate ?? dataScope.startDate, customTo: dataScope.endDate }
    }
    return { ...filters, time: view === 'list' ? listTimeFilter : filters.time }
  }, [authorityScope.startDate, dataScope.endDate, dataScope.startDate, filters, listTimeFilter, view])
  const filteredShifts = React.useMemo(
    () => filterCalendarShifts(shifts, displayFilters, searchTerm, {
      currentDate,
      brands,
      platforms,
      campaigns,
      registrations,
    }),
    [shifts, displayFilters, searchTerm, currentDate, brands, platforms, campaigns, registrations],
  )
  const dayReportIds = selectedDay ? shiftsForGridDate(filteredShifts, format(selectedDay, 'yyyy-MM-dd')).map(entry => entry.id).join(',') : ''
  React.useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setReportsReady(false)
      setReports([])
      if (!dayReportIds) return
      void reportService.getForShifts(dayReportIds.split(',')).then(data => {
        if (active) { setReports(data); setReportsReady(true) }
      }).catch(error => { if (active) toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' }) })
    }, 0)
    return () => { active = false; window.clearTimeout(timer) }
  }, [dayReportIds, t, toast])
  const listShifts = view === 'list' && loadedKey === requestKey ? shifts : EMPTY_SHIFTS
  const [selectionScope, setSelectionScope] = React.useState(listShifts)
  if (selectionScope !== listShifts) {
    setSelectionScope(listShifts)
    setSelectedShiftIds(current => {
      const next = new Set(getVisibleShiftSelection(listShifts, current).selectedVisibleShiftIds)
      return next.size === current.size ? current : next
    })
  }
  const visibleSelection = React.useMemo(
    () => getVisibleShiftSelection(listShifts, selectedShiftIds),
    [listShifts, selectedShiftIds],
  )
  const selectedVisibleShiftIdSet = React.useMemo(
    () => new Set(visibleSelection.selectedVisibleShiftIds),
    [visibleSelection.selectedVisibleShiftIds],
  )

  const studioOptions = React.useMemo(() => buildStudioFilterOptions(shifts), [shifts])
  const calendarScopeShifts = React.useMemo(
    () => loadedKey === requestKey ? shiftsInCalendarScope(view === 'list' ? listShifts : filteredShifts, view, currentDate) : EMPTY_SHIFTS,
    [currentDate, filteredShifts, listShifts, loadedKey, requestKey, view],
  )
  const pendingStaffingRegistrations = React.useMemo(
    () => pendingRegistrationsInScope(registrations, calendarScopeShifts),
    [calendarScopeShifts, registrations],
  )
  const pendingStaffingCount = calendarScopeShifts.reduce((count, shift) => count + (shift.staffing_summary?.reduce((total, role) => total + role.pending, 0) ?? pendingStaffingRegistrations.filter(row => row.shift_id === shift.id).length), 0)
  const openBulkStaffingApproval = async () => {
    if (bulkApprovalLoading || loadingMore || !windowComplete || loadedKey !== requestKey) return
    const version = requestVersion.current
    setBulkApprovalLoading(true)
    try {
      const records = await shiftRegistrationService.getForShifts(calendarScopeShifts.map(shift => shift.id))
      if (version !== requestVersion.current) return
      setRegistrations(records)
      setShowBulkStaffingApproval(true)
    } catch (error) { toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' }) }
    finally { setBulkApprovalLoading(false) }
  }

  const navigate = (direction: 'prev' | 'next') => {
    const nextDate = view === 'month' || view === 'list'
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
      const todayDate = new Date(today + 'T12:00:00')
      const currentWeekStart = format(startOfWeek(todayDate), 'yyyy-MM-dd')
      const currentWeekEnd = format(endOfWeek(todayDate), 'yyyy-MM-dd')
      shouldResetTime = !isViewWithinDateRange(view, nextDate, currentWeekStart, currentWeekEnd)
    } else if (activeTimeFilter === 'current_month') {
      const todayDate = new Date(today + 'T12:00:00')
      const currentMonthStart = format(startOfMonth(todayDate), 'yyyy-MM-dd')
      const currentMonthEnd = format(endOfMonth(todayDate), 'yyyy-MM-dd')
      shouldResetTime = !isViewWithinDateRange(view, nextDate, currentMonthStart, currentMonthEnd)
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
        description: language === 'vi'
          ? 'Đã tự động chuyển về tất cả thời gian vì bạn chuyển ra ngoài khoảng lọc. Các bộ lọc khác vẫn được giữ nguyên.'
          : 'Automatically reset time filter to all because you navigated outside the filtered period. Other filters were preserved.',
        variant: 'info',
      })
    } else {
      if (view === 'month' || view === 'list') {
        setCurrentDate(direction === 'prev' ? addMonths(currentDate, -1) : addMonths(currentDate, 1))
      } else if (view === 'week') {
        setCurrentDate(direction === 'prev' ? addWeeks(currentDate, -1) : addWeeks(currentDate, 1))
      } else if (view === 'day') {
        setCurrentDate(direction === 'prev' ? addDays(currentDate, -1) : addDays(currentDate, 1))
      }
    }
  }

  const goToToday = () => {
    const todayDate = new Date(today + 'T12:00:00')
    const activeTimeFilter = view === 'list' ? listTimeFilter : filters.time
    let shouldResetTime = false
    if (activeTimeFilter === 'custom') {
      shouldResetTime = !isViewWithinDateRange(view, todayDate, filters.customFrom, filters.customTo)
    }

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
        description: language === 'vi'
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
    listNavigate({ calendar_filters: null, calendar_search: null, calendar_time: null, calendar_list_page: null })
  }

  const openFilters = () => {
    setDraftFilters(filters)
    setDraftTime(view === 'list' ? listTimeFilter : filters.time)
    setShowFilters(true)
  }
  const applyFilters = () => {
    if (!calendarTimeScope(draftTime, currentDate, draftFilters.customFrom, draftFilters.customTo).valid) return
    const targetDate = resolveDateFilterSyncTarget(draftTime, draftFilters.customFrom, today)
    const nextFilters: CalendarFilterState = {
      ...draftFilters,
      time: draftTime,
    }
    listNavigate({
      calendar_filters: JSON.stringify(nextFilters),
      ...(view === 'list' ? { calendar_time: draftTime } : { calendar_time: null }),
      ...(targetDate ? { calendar_date: targetDate } : {}),
      calendar_list_page: null,
    })
    setShowFilters(false)
  }

  const changeView = (nextView: 'month' | 'week' | 'day' | 'list' | 'table' | 'cards') => {
    setView(nextView)
  }

  const activeFilterCount = [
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
  ].reduce((count, values) => count + values.length, 0) + ((view === 'list' ? listTimeFilter : filters.time) !== 'all' ? 1 : 0) + (searchTerm ? 1 : 0) + (filters.hasImportedStaffing ? 1 : 0)
  const hasActiveFilters = activeFilterCount > 0

  const toggleSelectShift = (shiftId: string) => {
    setSelectedShiftIds(prev => {
      const next = new Set(prev)
      if (next.has(shiftId)) {
        next.delete(shiftId)
      } else {
        next.add(shiftId)
      }
      return next
    })
  }

  const toggleAllVisibleShifts = () => {
    setSelectedShiftIds(current => toggleAllVisibleShiftSelection(listShifts, current))
  }

  const getViewTitle = () => {
    switch (view) {
      case 'month':
        return format(currentDate, 'MMMM yyyy', { locale: dateLocale })
      case 'week':
        return t('weekOf', { date: format(startOfWeek(currentDate), 'PP', { locale: dateLocale }) })
      case 'day':
        return format(currentDate, 'PPPP', { locale: dateLocale })
      case 'list':
        if (listTimeFilter === 'all') return t('allShifts')
        if (listTimeFilter === 'custom') return `${t('customRange')}: ${filters.customFrom} - ${filters.customTo}`
        if (listTimeFilter === 'current_week') return t('weekOf', { date: format(currentDate, 'PP', { locale: dateLocale }) })
        if (listTimeFilter === 'today') return t('today')
        return format(currentDate, 'MMMM yyyy', { locale: dateLocale })
      default:
        return format(currentDate, 'MMMM yyyy', { locale: dateLocale })
    }
  }

  return {
    currentUser, t, language, timeFilterLabels, listPagination, params, listNavigate, listPage, listSize, view, displayView,
    mobileCompactCalendar, mobileFullCalendar, currentDate, setCurrentDate, calendarRoot, getViewTitle,
    searchInput, setSearchInput, searchTerm, filters, setFilters, listTimeFilter, clearFilters, studioOptions,
    showFilters, setShowFilters, draftFilters, setDraftFilters, draftTime, setDraftTime, applyFilters, openFilters,
    activeFilterCount, hasActiveFilters, goToToday, navigate, changeView,
    shifts, filteredShifts, brands, platforms, campaigns, users, registrations, reports, reportsReady,
    loadData, loadReferenceData, referenceError, referencesReady, loadError, loadedKey, requestKey, loading, loadingMore,
    windowComplete, listTotal, listQuery, listShifts, setSelectedShiftIds,
    visibleSelection, selectedVisibleShiftIdSet, toggleAllVisibleShifts, toggleSelectShift, canSelectListShifts,
    showForm, setShowForm, selectedShift, setSelectedShift, handleSelectShift, previewShift, setPreviewShift,
    selectedDay, setSelectedDay, editingShift, setEditingShift, shiftChildOpen, registerForShift, exportOpen, setExportOpen,
    showBulkDelete, setShowBulkDelete, showBulkStaffingAssign, setShowBulkStaffingAssign, showBulkStaffingApproval,
    setShowBulkStaffingApproval, openBulkStaffingApproval, bulkApprovalLoading, pendingStaffingCount,
    pendingStaffingRegistrations, calendarScopeShifts,
  }
}
