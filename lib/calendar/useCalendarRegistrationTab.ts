'use client'

import * as React from 'react'
import { endOfMonth, format, startOfMonth } from 'date-fns'
import type {
  Brand,
  Campaign,
  DeletionImpact,
  OperationalRole,
  Platform,
  RegistrationStatus,
  Shift,
  ShiftRegistration,
  User,
} from '@/lib/types/database.types'
import { getAuthMode } from '@/lib/auth/authMode'
import { getCalendarReferences } from '@/lib/services/calendarReferenceData'
import { readCalendarWindow } from '@/lib/services/calendarWindow'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { operationalReferenceIdentity } from '@/lib/services/operationalReferences'
import type { ListFilters } from '@/lib/services/operationsPageService'
import {
  getShiftRoleCapacities,
  shiftRegistrationService,
  shiftService,
  type ShiftRoleCapacity,
} from '@/lib/services/dataService'
import { readMySelfAttendance } from '@/lib/services/supabaseSelfAttendanceService'
import type { SelfAttendanceEvent } from '@/lib/utils/selfAttendanceContract'
import { readPage } from '@/lib/utils/pagination'
import { useListPagination } from '@/lib/hooks/useListPagination'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { useTranslation } from '@/lib/i18n'
import { useToast } from '@/components/ui/toast'
import { buildStudioFilterOptions, calendarTimeScope, type CalendarTimeFilter } from '@/lib/utils/calendarFilters'
import { selectMyShiftEntries } from '@/lib/utils/myShifts'
import { formatRegistrationErrorMessage, isShiftOpenForRegistration } from '@/lib/utils/shiftRegistration'
import { matchesRoleFilter } from '@/lib/utils/shiftRegistrationRoleView'

export type RegistrationBoardMode = 'open' | 'mine'
export type RegistrationViewMode = 'compact' | 'table' | 'card' | 'calendar'

export type RegistrationTabFilters = {
  search: string
  time: CalendarTimeFilter
  customFrom: string
  customTo: string
  brandIds: string[]
  platformIds: string[]
  campaignIds: string[]
  studios: string[]
  roles: OperationalRole[]
  registrationStatuses: RegistrationStatus[]
}

export const INITIAL_REGISTRATION_FILTERS: RegistrationTabFilters = {
  search: '',
  time: 'all',
  customFrom: '',
  customTo: '',
  brandIds: [],
  platformIds: [],
  campaignIds: [],
  studios: [],
  roles: [],
  registrationStatuses: [],
}

export type OpenScopeFilter = '' | 'available' | 'pending' | 'approved' | 'rejected' | 'cancelled'
export type MineScopeFilter = '' | 'upcoming' | 'past'
export type AttendanceScopeFilter = '' | 'ready' | 'in' | 'out' | 'exceptions'

export function useCalendarRegistrationTab({
  mode,
  defaultDetailTab,
}: {
  mode: RegistrationBoardMode
  defaultDetailTab?: string
}) {
  const attendanceOnly = defaultDetailTab === 'attendance'
  const notesMode = defaultDetailTab === 'notes'
  const scope = attendanceOnly ? 'attendance' : notesMode ? 'notes' : mode
  const { currentUser, loading: userLoading } = useCurrentUser()
  const { language, t } = useTranslation()
  const { toast } = useToast()

  const pagination = useListPagination(scope, 20)
  const { params, navigate, page, pageSize } = pagination
  const rawFilters = params.get(`${scope}_filters`) ?? ''
  const calendarMonthValue = params.get(`${scope}_calendar_month`)

  const filters = React.useMemo((): RegistrationTabFilters => {
    try {
      const parsed = JSON.parse(rawFilters)
      return {
        ...INITIAL_REGISTRATION_FILTERS,
        ...parsed,
        ...Object.fromEntries(
          ['brandIds', 'platformIds', 'campaignIds', 'studios', 'roles', 'registrationStatuses'].map(key => [
            key,
            Array.isArray(parsed[key]) ? parsed[key].filter((v: unknown) => typeof v === 'string') : [],
          ]),
        ),
        search: typeof parsed.search === 'string' ? parsed.search : '',
      }
    } catch {
      return INITIAL_REGISTRATION_FILTERS
    }
  }, [rawFilters])

  const setFilters = React.useCallback(
    (value: RegistrationTabFilters | ((current: RegistrationTabFilters) => RegistrationTabFilters)) => {
      const next = typeof value === 'function' ? value(filters) : value
      navigate({ [`${scope}_filters`]: JSON.stringify(next), [`${scope}_page`]: null, [`${scope}_pending`]: null })
    },
    [filters, navigate, scope],
  )

  const [subScope, setSubScope] = React.useState<string>('')
  const pendingPage = readPage(params.get(`${scope}_pending`))

  const [shifts, setShifts] = React.useState<Shift[]>([])
  const [registrations, setRegistrations] = React.useState<ShiftRegistration[]>([])
  const [capacities, setCapacities] = React.useState<Record<string, ShiftRoleCapacity[]>>({})
  const [brands, setBrands] = React.useState<Brand[]>([])
  const [platforms, setPlatforms] = React.useState<Platform[]>([])
  const [campaigns, setCampaigns] = React.useState<Campaign[]>([])
  const [users, setUsers] = React.useState<User[]>([])
  const [attendanceEvents, setAttendanceEvents] = React.useState<Record<string, SelfAttendanceEvent[]>>({})
  const [total, setTotal] = React.useState(0)
  const [pendingTotal, setPendingTotal] = React.useState(0)
  const [pendingIds, setPendingIds] = React.useState<string[]>([])
  const [studios, setStudios] = React.useState<string[]>([])
  const [currentTime] = React.useState(() => Date.now())
  const timeScope = calendarTimeScope(filters.time, new Date(currentTime), filters.customFrom, filters.customTo)

  const queryFilters = JSON.stringify({
    search: filters.search,
    brandIds: filters.brandIds,
    platformIds: filters.platformIds,
    campaignIds: filters.campaignIds,
    studios: filters.studios,
    roles: filters.roles,
    registrationStatuses: attendanceOnly ? ['approved', 'manually_assigned'] : filters.registrationStatuses,
    from: timeScope.from,
    to: timeScope.to,
  } satisfies ListFilters)

  const identity = currentUser ? operationalReferenceIdentity(currentUser) : ''
  const requestKey = `${identity}:${scope}:${page}:${pageSize}:${pendingPage}:${queryFilters}`
  const [loadedKey, setLoadedKey] = React.useState('')
  const [referenceIdentity, setReferenceIdentity] = React.useState('')
  const [loading, setLoading] = React.useState(true)
  const [operationalError, setOperationalError] = React.useState<unknown>(null)
  const [referenceError, setReferenceError] = React.useState<unknown>(null)
  const loadError = referenceError || operationalError
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [removalTarget, setRemovalTarget] = React.useState<{
    registration: ShiftRegistration
    kind: 'cancel' | 'unassign'
  } | null>(null)

  const viewValue = params.get(`${scope}_view`)
  const viewMode: RegistrationViewMode =
    viewValue === 'table' || viewValue === 'card' || viewValue === 'calendar' || viewValue === 'compact'
      ? viewValue
      : attendanceOnly
        ? 'table'
        : 'table'

  const changeViewMode = React.useCallback(
    (next: RegistrationViewMode) => {
      try {
        window.localStorage.setItem(`livestream-ops-${scope}-shift-view`, next)
      } catch {
        // Optional preference
      }
      navigate({
        [`${scope}_view`]: next,
        [`${scope}_page`]: null,
        [`${scope}_size`]: next === 'table' ? '20' : '10',
        [`${scope}_pending`]: null,
      })
    },
    [navigate, scope],
  )

  const calendarMonth = React.useMemo(() => {
    const match = calendarMonthValue?.match(/^(\d{4})-(0[1-9]|1[0-2])$/)
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, 1) : startOfMonth(new Date(currentTime))
  }, [calendarMonthValue, currentTime])

  const calendarRange = React.useMemo(() => {
    const monthStart = format(startOfMonth(calendarMonth), 'yyyy-MM-dd')
    const monthEnd = format(endOfMonth(calendarMonth), 'yyyy-MM-dd')
    return {
      from: timeScope.from && timeScope.from > monthStart ? timeScope.from : monthStart,
      to: timeScope.to && timeScope.to < monthEnd ? timeScope.to : monthEnd,
    }
  }, [calendarMonth, timeScope.from, timeScope.to])

  const calendarFilters = React.useMemo(
    () => ({ ...(JSON.parse(queryFilters) as ListFilters), ...calendarRange }),
    [calendarRange, queryFilters],
  )
  const [calendarRetry, setCalendarRetry] = React.useState(0)
  const calendarRequestKey = `${identity}:${scope}:${JSON.stringify(calendarFilters)}:${calendarRetry}`
  const [calendarResult, setCalendarResult] = React.useState<
    | { key: string; data: { shifts: Shift[]; registrations: ShiftRegistration[] } }
    | { key: string; error: unknown }
    | null
  >(null)
  const calendarRangeInvalid = !timeScope.valid || calendarRange.from > calendarRange.to
  const currentCalendarResult = calendarResult?.key === calendarRequestKey ? calendarResult : null
  const calendarData = currentCalendarResult && 'data' in currentCalendarResult ? currentCalendarResult.data : null
  const calendarError = currentCalendarResult && 'error' in currentCalendarResult ? currentCalendarResult.error : null
  const calendarLoading = !calendarRangeInvalid && !currentCalendarResult

  const [detailShift, setDetailShift] = React.useState<Shift | null>(null)
  const [detailInitialTab, setDetailInitialTab] = React.useState<string | undefined>(undefined)
  const [previewShift, setPreviewShift] = React.useState<Shift | null>(null)
  const [exportShiftId, setExportShiftId] = React.useState<string | null>(null)
  const [exportOpen, setExportOpen] = React.useState(false)
  const [showFilters, setShowFilters] = React.useState(false)

  const handleOpenDetail = (shift: Shift, initialTab?: string) => {
    setDetailInitialTab(initialTab ?? defaultDetailTab)
    setDetailShift(shift)
  }

  const loadStateRef = React.useRef({ active: true, value: 0 })
  const referenceVersion = React.useRef({ value: 0 })

  React.useEffect(() => {
    if (viewMode !== 'calendar' || calendarRangeInvalid) return
    const controller = new AbortController()
    let active = true
    void readCalendarWindow(calendarFilters, controller.signal, undefined, mode)
      .then(result => {
        if (!active) return
        setCalendarResult({
          key: calendarRequestKey,
          data: { shifts: result.items, registrations: result.registrations },
        })
      })
      .catch(error => {
        if (active && !(error instanceof Error && error.name === 'AbortError')) {
          setCalendarResult({ key: calendarRequestKey, error })
        }
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [calendarFilters, calendarRangeInvalid, calendarRequestKey, mode, viewMode])

  const loadReferenceData = React.useCallback(
    async (signal?: AbortSignal) => {
      const version = ++referenceVersion.current.value
      if (!currentUser || signal?.aborted) return
      setReferenceError(null)
      try {
        const refs = await withReadDeadline(() => getCalendarReferences(currentUser), 30_000, signal)
        if (signal?.aborted || !loadStateRef.current.active || version !== referenceVersion.current.value) return
        setBrands(refs.brands)
        setPlatforms(refs.platforms)
        setCampaigns(refs.campaigns)
        setUsers(refs.users)
        setReferenceIdentity(identity)
      } catch (error) {
        if (!signal?.aborted && loadStateRef.current.active && version === referenceVersion.current.value) {
          setReferenceError(error)
        }
      }
    },
    [currentUser, identity],
  )

  const loadRegistrationOperationalData = React.useCallback(
    async (signal?: AbortSignal) => {
      const loadVersion = ++loadStateRef.current.value
      setOperationalError(null)
      setLoading(true)
      try {
        if (!identity) return null
        const result = await shiftService.getRegistrationPage(
          mode,
          { page, pageSize, pendingPage, filters: JSON.parse(queryFilters) },
          signal,
        )
        if (!loadStateRef.current.active || loadStateRef.current.value !== loadVersion) return null
        if (result.page !== page || result.pendingPage !== pendingPage) {
          navigate({ [`${scope}_page`]: String(result.page), [`${scope}_pending`]: String(result.pendingPage) }, true)
        }
        setTotal(result.total)
        setPendingTotal(result.pendingTotal)
        setPendingIds(result.pendingIds)
        setStudios(result.studios)
        setLoadedKey(requestKey)
        setShifts(result.items)
        setRegistrations(result.registrations)
        setCapacities(
          Object.fromEntries(result.items.map(s => [s.id, getShiftRoleCapacities(s, result.registrations)])),
        )
        return { shifts: result.items, registrations: result.registrations }
      } catch (error) {
        if (
          loadStateRef.current.active &&
          loadStateRef.current.value === loadVersion &&
          !(error instanceof Error && error.name === 'AbortError')
        ) {
          setOperationalError(error)
        }
        return null
      } finally {
        if (loadStateRef.current.active && loadStateRef.current.value === loadVersion) {
          setLoading(false)
        }
      }
    },
    [identity, mode, navigate, page, pageSize, pendingPage, queryFilters, requestKey, scope],
  )

  const loadData = React.useCallback(
    async (signal?: AbortSignal) => {
      setOperationalError(null)
      setLoading(true)
      await Promise.all([loadReferenceData(signal), loadRegistrationOperationalData(signal)])
    },
    [loadReferenceData, loadRegistrationOperationalData],
  )

  useShiftChangeRefresh(() => loadData())

  React.useEffect(() => {
    const refState = loadStateRef.current
    refState.active = true
    return () => {
      refState.active = false
    }
  }, [])

  React.useEffect(() => {
    const controller = new AbortController()
    const loadState = loadStateRef.current
    const timer = window.setTimeout(() => {
      if (!identity) return
      setOperationalError(null)
      setLoading(true)
      void loadRegistrationOperationalData(controller.signal)
    }, 150)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
      ++loadState.value
    }
  }, [identity, loadRegistrationOperationalData, requestKey])

  React.useEffect(() => {
    const controller = new AbortController()
    const refVersion = referenceVersion.current
    const timer = window.setTimeout(() => {
      if (identity) void loadReferenceData(controller.signal)
    }, 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
      refVersion.value++
    }
  }, [identity, loadReferenceData])

  // Fetch attendance events on Attendance tab in Supabase mode (strict readback)
  const shiftIdKey = shifts.map(s => s.id).join(',')
  React.useEffect(() => {
    if (!attendanceOnly || !currentUser || getAuthMode() !== 'supabase' || !shiftIdKey) return
    let active = true
    const targetIds = shiftIdKey.split(',').slice(0, 20)
    void Promise.all(
      targetIds.map(async id => {
        try {
          const events = await readMySelfAttendance(id, currentUser.id)
          return [id, events] as const
        } catch {
          return [id, []] as const
        }
      }),
    ).then(entries => {
      if (active) setAttendanceEvents(Object.fromEntries(entries))
    })
    return () => {
      active = false
    }
  }, [attendanceOnly, currentUser, shiftIdKey])

  const runAction = async (
    id: string,
    action: () => Promise<unknown>,
    success: string,
    openShiftId?: string,
    throwAfterToast = false,
  ) => {
    setBusyId(id)
    try {
      await action()
      toast({ title: t('success'), description: success, variant: 'success' })
      const refreshed = await loadRegistrationOperationalData()
      if (openShiftId && refreshed) {
        const refreshedShift = refreshed.shifts.find(shift => shift.id === openShiftId)
        if (refreshedShift) setDetailShift(refreshedShift)
      }
    } catch (error) {
      toast({
        title: t('error'),
        description: error instanceof Error ? formatRegistrationErrorMessage(error.message) : t('validationError'),
        variant: 'destructive',
      })
      if (throwAfterToast) throw error
    } finally {
      setBusyId(null)
    }
  }

  const removalImpact: DeletionImpact | null = removalTarget
    ? {
        entity_type: 'shift_registration',
        entity_id: removalTarget.registration.id,
        entity_name: `${users.find(u => u.id === removalTarget.registration.user_id)?.full_name || removalTarget.registration.user_id} · ${removalTarget.registration.operational_role}`,
        action: 'cancel',
        consequence:
          removalTarget.kind === 'cancel'
            ? 'Your registration will be cancelled and the position will become available again.'
            : 'The approved assignment will be removed by an authorized leader. The action remains in audit history.',
        reversible: false,
        related_records: [
          {
            entity_type: 'shift',
            entity_id: removalTarget.registration.shift_id,
            entity_name: shifts.find(s => s.id === removalTarget.registration.shift_id)?.title || removalTarget.registration.shift_id,
          },
        ],
      }
    : null

  const confirmRemoval = async (reason: string) => {
    if (!currentUser || !removalTarget) return
    const actionId =
      removalTarget.kind === 'cancel' ? removalTarget.registration.id : `remove-${removalTarget.registration.id}`
    setBusyId(actionId)
    try {
      if (removalTarget.kind === 'cancel') {
        await shiftRegistrationService.cancel(
          removalTarget.registration.id,
          currentUser.id,
          reason,
          removalTarget.registration.version,
        )
      } else {
        await shiftRegistrationService.removeAssignment(
          removalTarget.registration.id,
          currentUser.id,
          reason,
          removalTarget.registration.version,
        )
      }
      toast({
        title: t('success'),
        description: removalTarget.kind === 'cancel' ? t('registrationCancelled') : t('removeAssignment'),
        variant: 'success',
      })
      setRemovalTarget(null)
      await loadRegistrationOperationalData()
    } catch (error) {
      toast({
        title: t('error'),
        description: error instanceof Error ? formatRegistrationErrorMessage(error.message) : t('validationError'),
        variant: 'destructive',
      })
      throw error
    } finally {
      setBusyId(null)
    }
  }

  const cancelRegistration = async (registrationId: string) => {
    if (!currentUser) return
    setBusyId(registrationId)
    try {
      await shiftRegistrationService.cancel(registrationId, currentUser.id, 'Tự hủy đăng ký')
      toast({ title: t('success'), description: t('registrationCancelled'), variant: 'success' })
      await loadRegistrationOperationalData()
    } catch (error) {
      toast({
        title: t('error'),
        description: error instanceof Error ? formatRegistrationErrorMessage(error.message) : t('validationError'),
        variant: 'destructive',
      })
    } finally {
      setBusyId(null)
    }
  }

  const studioOptions = React.useMemo(
    () => buildStudioFilterOptions(studios.map(studio => ({ studio }) as Shift)),
    [studios],
  )

  const visibleShifts = React.useMemo(() => {
    if (mode !== 'open' || !subScope || !currentUser) return shifts
    return shifts.filter(shift => {
      const shiftRegs = registrations.filter(r => r.shift_id === shift.id && r.user_id === currentUser.id)
      if (subScope === 'available') {
        return isShiftOpenForRegistration(shift, registrations) && !shiftRegs.some(r => r.status === 'pending' || r.status === 'approved')
      }
      if (subScope === 'pending') return shiftRegs.some(r => r.status === 'pending')
      if (subScope === 'approved') return shiftRegs.some(r => r.status === 'approved' || r.status === 'manually_assigned')
      if (subScope === 'rejected') return shiftRegs.some(r => r.status === 'rejected')
      if (subScope === 'cancelled') return shiftRegs.some(r => r.status === 'cancelled')
      return true
    })
  }, [currentUser, mode, registrations, shifts, subScope])

  const getAttendanceState = React.useCallback(
    (shift: Shift): 'ready' | 'in' | 'out' | 'exception' => {
      const evts = attendanceEvents[shift.id] ?? []
      const hasIn = evts.some(e => e.event === 'check_in')
      const hasOut = evts.some(e => e.event === 'check_out')
      if (hasOut) return 'out'
      if (hasIn) return 'in'
      if (shift.status === 'completed') return 'exception'
      return 'ready'
    },
    [attendanceEvents],
  )

  const visibleMyEntries = React.useMemo(() => {
    const entries = selectMyShiftEntries({
      shifts,
      registrations,
      userId: currentUser?.id || '',
      filters: {
        date: '',
        brand: [],
        platform: [],
        campaign: [],
        role: filters.roles,
        registrationStatus: attendanceOnly ? ['approved', 'manually_assigned'] : filters.registrationStatuses,
      },
    })
    if (!subScope) return entries
    if (attendanceOnly) {
      return entries.filter(({ shift }) => getAttendanceState(shift) === subScope)
    }
    if (mode === 'mine') {
      return entries.filter(({ shift }) => {
        if (subScope === 'upcoming') return shift.status === 'scheduled' || shift.status === 'preparing'
        if (subScope === 'past') return shift.status === 'completed'
        return true
      })
    }
    return entries
  }, [
    attendanceOnly,
    currentUser?.id,
    filters.registrationStatuses,
    filters.roles,
    getAttendanceState,
    mode,
    registrations,
    shifts,
    subScope,
  ])

  const activeFilterCount =
    [
      filters.brandIds,
      filters.platformIds,
      filters.campaignIds,
      filters.studios,
      filters.roles,
      ...(mode === 'mine' ? [filters.registrationStatuses] : []),
    ].reduce((count, values) => count + values.length, 0) +
    (filters.search.trim() ? 1 : 0) +
    (filters.time === 'all' ? 0 : 1)

  const pendingApprovals = registrations.filter(
    registration =>
      pendingIds.includes(registration.id) &&
      registration.status === 'pending' &&
      matchesRoleFilter(registration, filters.roles) &&
      visibleShifts.some(shift => shift.id === registration.shift_id),
  )

  return {
    scope,
    attendanceOnly,
    notesMode,
    currentUser,
    userLoading,
    language,
    t,
    filters,
    setFilters,
    subScope,
    setSubScope,
    timeScope,
    queryFilters,
    identity,
    requestKey,
    loadedKey,
    referenceIdentity,
    loading,
    loadError,
    busyId,
    shifts,
    visibleShifts,
    visibleMyEntries,
    registrations,
    capacities,
    brands,
    platforms,
    campaigns,
    users,
    attendanceEvents,
    getAttendanceState,
    studios,
    studioOptions,
    total,
    pendingTotal,
    pendingApprovals,
    page,
    pageSize,
    pendingPage,
    setPage: pagination.setPage,
    setPageSize: pagination.setPageSize,
    navigate,
    viewMode,
    changeViewMode,
    calendarMonth,
    calendarRangeInvalid,
    calendarData,
    calendarError,
    calendarLoading,
    setCalendarRetry,
    detailShift,
    setDetailShift,
    detailInitialTab,
    setDetailInitialTab,
    handleOpenDetail,
    previewShift,
    setPreviewShift,
    exportShiftId,
    setExportShiftId,
    exportOpen,
    setExportOpen,
    showFilters,
    setShowFilters,
    removalTarget,
    setRemovalTarget,
    removalImpact,
    confirmRemoval,
    cancelRegistration,
    runAction,
    loadData,
    loadRegistrationOperationalData,
    activeFilterCount,
    hasActiveFilters: activeFilterCount > 0,
  }
}
