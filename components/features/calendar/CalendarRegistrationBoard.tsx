'use client'

import * as React from 'react'
import { addMonths, endOfMonth, format, startOfMonth, subMonths } from 'date-fns'
import { enUS, vi } from 'date-fns/locale'
import { Camera, ChevronLeft, ChevronRight, Download, FileText, Filter, Lock, LockOpen, Search } from 'lucide-react'
import { shiftRegistrationService, shiftService, getShiftRoleCapacities, isStaffedRegistration, type ShiftRoleCapacity } from '@/lib/services/dataService'
import { getCalendarReferences } from '@/lib/services/calendarReferenceData'
import type { Brand, Campaign, OperationalRole, Platform, RegistrationStatus, Shift, ShiftRegistration, User, DeletionImpact } from '@/lib/types/database.types'
import { hasPermission } from '@/lib/permissions'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { useTranslation } from '@/lib/i18n'
import { useListPagination } from '@/lib/hooks/useListPagination'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { operationalReferenceIdentity } from '@/lib/services/operationalReferences'
import { readPage } from '@/lib/utils/pagination'
import type { ListFilters } from '@/lib/services/operationsPageService'
import { businessLocalDate, formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { selectMyShiftEntries } from '@/lib/utils/myShifts'
import { getVisibleOperationalRoles, getVisibleRoleCapacities, matchesRoleFilter } from '@/lib/utils/shiftRegistrationRoleView'
import { useToast } from '@/components/ui/toast'
import { ShiftDetailModal } from '@/components/features/shifts/ShiftDetailModal'
import { canSelfCancelRegistration, formatRegistrationErrorMessage } from '@/lib/utils/shiftRegistration'
import { CalendarShiftEditor } from './CalendarShiftEditor'
import { readCalendarWindow } from '@/lib/services/calendarWindow'
import { buildStudioFilterOptions, calendarTimeScope, type CalendarTimeFilter, UNASSIGNED_STUDIO_FILTER } from '@/lib/utils/calendarFilters'
import { CalendarButton, CalendarDialog, CalendarLoadError, CalendarPager } from './CalendarControls'
import { CalendarV40Export } from './CalendarV40Export'
import { CalendarShiftBrand, CalendarShiftStatus, CalendarShiftStaffing } from './CalendarShiftDisplay'
import { CalendarRegistrationActions } from './CalendarRegistrationActions'
import { MonthView, shiftsForCalendarDate } from './MonthView'
import { ListView } from './ListView'
import styles from './calendarStyles'

type Mode = 'open' | 'mine'
type Filters = {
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
type CapacityMap = Record<string, ShiftRoleCapacity[]>
type ViewMode = 'card' | 'compact' | 'table' | 'calendar'

const initialFilters: Filters = {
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

type OperationalLoadResult = { shifts: Shift[]; registrations: ShiftRegistration[] }
type OperationalLoadState = {
  active: boolean
  latest: Promise<OperationalLoadResult | null> | null
  value: number
}

const nextLoadVersion = (version: OperationalLoadState) => ++version.value
const isCurrentLoadVersion = (version: OperationalLoadState, expected: number) => version.active && version.value === expected

function useOperationalLoadState() {
  const state = React.useRef<OperationalLoadState>({ active: true, latest: null, value: 0 })
  const isActive = React.useCallback(() => state.current.active, [])
  const nextVersion = React.useCallback(() => nextLoadVersion(state.current), [])
  const isCurrent = React.useCallback((expected: number) => isCurrentLoadVersion(state.current, expected), [])
  const getLatest = React.useCallback(() => state.current.active ? state.current.latest : null, [])
  const setLatest = React.useCallback((request: Promise<OperationalLoadResult | null>) => { state.current.latest = request }, [])

  React.useEffect(() => {
    const loadState = state.current
    loadState.active = true
    return () => { loadState.active = false }
  }, [])

  return { getLatest, isActive, isCurrent, nextVersion, setLatest }
}

export function CalendarRegistrationBoard({
  mode,
  defaultDetailTab,
}: {
  mode: Mode
  defaultDetailTab?: string
}) {
  const attendanceOnly = defaultDetailTab === 'attendance'
  const scope = attendanceOnly ? 'attendance' : defaultDetailTab === 'notes' ? 'notes' : mode
  const { currentUser, loading: userLoading } = useCurrentUser()
  const { language, t } = useTranslation()
  const { toast } = useToast()
  const [shifts, setShifts] = React.useState<Shift[]>([])
  const [registrations, setRegistrations] = React.useState<ShiftRegistration[]>([])
  const [capacities, setCapacities] = React.useState<CapacityMap>({})
  const [brands, setBrands] = React.useState<Brand[]>([])
  const [platforms, setPlatforms] = React.useState<Platform[]>([])
  const [campaigns, setCampaigns] = React.useState<Campaign[]>([])
  const [users, setUsers] = React.useState<User[]>([])
  const [manualSelections, setManualSelections] = React.useState<Record<string, string>>({})
  const pagination = useListPagination(scope, 10)
  const { params, navigate, page, pageSize } = pagination
  const rawFilters = params.get(scope + '_filters') ?? ''
  const calendarMonthValue = params.get(scope + '_calendar_month')
  const filters = React.useMemo((): Filters => {
    try {
      const parsed = JSON.parse(rawFilters)
      return { ...initialFilters, ...parsed,
        ...Object.fromEntries(['brandIds', 'platformIds', 'campaignIds', 'studios', 'roles', 'registrationStatuses'].map(key => [key, Array.isArray(parsed[key]) ? parsed[key].filter((value: unknown) => typeof value === 'string') : []])),
        search: typeof parsed.search === 'string' ? parsed.search : '',
      }
    } catch { return initialFilters }
  }, [rawFilters])
  const setFilters = (value: Filters | ((current: Filters) => Filters)) => {
    const next = typeof value === 'function' ? value(filters) : value
    navigate({ [scope + '_filters']: JSON.stringify(next), [scope + '_page']: null, [scope + '_pending']: null })
  }
  const pendingPage = readPage(params.get(scope + '_pending'))
  const [total, setTotal] = React.useState(0)
  const [pendingTotal, setPendingTotal] = React.useState(0)
  const [pendingIds, setPendingIds] = React.useState<string[]>([])
  const [studios, setStudios] = React.useState<string[]>([])
  const [currentTime] = React.useState(() => Date.now())
  const timeScope = calendarTimeScope(filters.time, new Date(currentTime), filters.customFrom, filters.customTo)
  const queryFilters = JSON.stringify({
    search: filters.search, brandIds: filters.brandIds, platformIds: filters.platformIds,
    campaignIds: filters.campaignIds, studios: filters.studios, roles: filters.roles,
    registrationStatuses: attendanceOnly ? ['approved', 'manually_assigned'] : filters.registrationStatuses, from: timeScope.from, to: timeScope.to,
  } satisfies ListFilters)
  const identity = currentUser ? operationalReferenceIdentity(currentUser) : ''
  const requestKey = identity + ':' + scope + ':' + page + ':' + pageSize + ':' + pendingPage + ':' + queryFilters
  const [loadedKey, setLoadedKey] = React.useState('')
  const [referenceIdentity, setReferenceIdentity] = React.useState('')
  const boardRoot = React.useRef<HTMLDivElement>(null)
  const previousRequestKey = React.useRef(requestKey)
  React.useEffect(() => {
    if (previousRequestKey.current === requestKey) return
    previousRequestKey.current = requestKey
    const frame = window.requestAnimationFrame(() => {
      const root = boardRoot.current
      const viewportTop = root?.closest('main')?.getBoundingClientRect().top ?? 0
      if (root && root.getBoundingClientRect().top < viewportTop) root.scrollIntoView({ block: 'start' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [requestKey])

  const [loading, setLoading] = React.useState(true)
  const [operationalError, setOperationalError] = React.useState<unknown>(null)
  const [referenceError, setReferenceError] = React.useState<unknown>(null)
  const loadError = referenceError || operationalError
  const [busyId, setBusyId] = React.useState<string | null>(null)
  const [removalTarget, setRemovalTarget] = React.useState<{ registration: ShiftRegistration; kind: 'cancel' | 'unassign' } | null>(null)
  const viewValue = params.get(scope + '_view')
  const viewMode: ViewMode = attendanceOnly ? 'compact' : viewValue === 'table' || viewValue === 'card' || viewValue === 'calendar' ? viewValue : 'compact'
  const calendarMonth = React.useMemo(() => {
    const match = calendarMonthValue?.match(/^(\d{4})-(0[1-9]|1[0-2])$/)
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, 1) : startOfMonth(new Date(businessLocalDate(new Date(currentTime)) + 'T12:00:00'))
  }, [calendarMonthValue, currentTime])
  const calendarRange = React.useMemo(() => {
    const monthStart = format(startOfMonth(calendarMonth), 'yyyy-MM-dd')
    const monthEnd = format(endOfMonth(calendarMonth), 'yyyy-MM-dd')
    return {
      from: timeScope.from && timeScope.from > monthStart ? timeScope.from : monthStart,
      to: timeScope.to && timeScope.to < monthEnd ? timeScope.to : monthEnd,
    }
  }, [calendarMonth, timeScope.from, timeScope.to])
  const calendarFilters = React.useMemo(() => ({ ...JSON.parse(queryFilters) as ListFilters, ...calendarRange }), [calendarRange, queryFilters])
  const [calendarRetry, setCalendarRetry] = React.useState(0)
  const calendarRequestKey = identity + ':' + scope + ':' + JSON.stringify(calendarFilters) + ':' + calendarRetry
  const [calendarResult, setCalendarResult] = React.useState<
    { key: string; data: OperationalLoadResult } | { key: string; error: unknown } | null
  >(null)
  const calendarRangeInvalid = !timeScope.valid || calendarRange.from > calendarRange.to
  const currentCalendarResult = calendarResult?.key === calendarRequestKey ? calendarResult : null
  const calendarData = currentCalendarResult && 'data' in currentCalendarResult ? currentCalendarResult.data : null
  const calendarError = currentCalendarResult && 'error' in currentCalendarResult ? currentCalendarResult.error : null
  const calendarLoading = !calendarRangeInvalid && !currentCalendarResult
  const [detailShift, setDetailShift] = React.useState<Shift | null>(null)
  const [editingShift, setEditingShift] = React.useState<Shift | null>(null)
  const [detailInitialTab, setDetailInitialTab] = React.useState<string | undefined>(undefined)

  const handleOpenDetail = (shift: Shift, initialTab?: string) => {
    setDetailInitialTab(initialTab)
    if (!initialTab && defaultDetailTab) setDetailInitialTab(defaultDetailTab)
    setDetailShift(shift)
  }
  const [exportShiftId, setExportShiftId] = React.useState<string | null>(null)
  const [exportOpen, setExportOpen] = React.useState(false)
  const [showFilters, setShowFilters] = React.useState(false)
  const [selectedDay, setSelectedDay] = React.useState<Date | null>(null)
  const [removalReason, setRemovalReason] = React.useState('')
  const { getLatest, isActive, isCurrent, nextVersion, setLatest } = useOperationalLoadState()

  React.useEffect(() => {
    if (viewMode !== 'calendar' || calendarRangeInvalid) return
    const controller = new AbortController()
    let active = true
    void withReadDeadline(signal => readCalendarWindow(calendarFilters, signal, undefined, mode), 45_000, controller.signal)
      .then(result => {
        if (!active) return
        setCalendarResult({ key: calendarRequestKey, data: { shifts: result.items, registrations: result.registrations } })
      })
      .catch(error => {
        if (active && !(error instanceof Error && error.name === 'AbortError')) setCalendarResult({ key: calendarRequestKey, error })
      })
    return () => { active = false; controller.abort() }
  }, [calendarFilters, calendarRangeInvalid, calendarRequestKey, mode, viewMode])

  const referenceVersion = React.useRef(0)
  const loadReferenceData = React.useCallback(async (signal?: AbortSignal) => {
    const version = ++referenceVersion.current
    if (!currentUser || signal?.aborted) return
    setReferenceError(null)
    try {
      const { brands: loadedBrands, platforms: loadedPlatforms, campaigns: loadedCampaigns, users: loadedUsers } = await withReadDeadline(() => getCalendarReferences(currentUser), 30_000, signal)
      if (signal?.aborted || !isActive() || version !== referenceVersion.current) return
      setBrands(loadedBrands)
      setPlatforms(loadedPlatforms)
      setCampaigns(loadedCampaigns)
      setUsers(loadedUsers)
      setReferenceIdentity(identity)
    } catch (error) {
      if (!signal?.aborted && isActive() && version === referenceVersion.current) setReferenceError(error)
    }
  }, [currentUser, identity, isActive])

  const loadRegistrationOperationalData = React.useCallback((signal?: AbortSignal) => {
    const loadVersion = nextVersion()
    setOperationalError(null)
    setLoading(true)
    const request = (async () => {
      try {
        if (!identity) return null
        const result = await shiftService.getRegistrationPage(mode, { page, pageSize, pendingPage, filters: JSON.parse(queryFilters) }, signal)
        const loadedShifts = result.items
        const loadedRegistrations = result.registrations
        if (!isCurrent(loadVersion)) {
          return getLatest()
        }
        if (result.page !== page || result.pendingPage !== pendingPage) {
          navigate({ [scope + '_page']: String(result.page), [scope + '_pending']: String(result.pendingPage) }, true)
        }
        setTotal(result.total)
        setPendingTotal(result.pendingTotal)
        setPendingIds(result.pendingIds)
        setStudios(result.studios)
        setLoadedKey(requestKey)
        setShifts(loadedShifts)
        setRegistrations(loadedRegistrations)
        setCapacities(Object.fromEntries(loadedShifts.map(shift => [
          shift.id,
          getShiftRoleCapacities(shift, loadedRegistrations),
        ])))
        return { shifts: loadedShifts, registrations: loadedRegistrations }
      } catch (error) {
        if (isCurrent(loadVersion) && !(error instanceof Error && error.name === 'AbortError')) setOperationalError(error)
        return null
      } finally {
        if (isCurrent(loadVersion)) setLoading(false)
      }
    })()
    setLatest(request)
    return request
  }, [getLatest, identity, isCurrent, mode, navigate, nextVersion, page, pageSize, pendingPage, queryFilters, requestKey, scope, setLatest])

  const loadData = React.useCallback(async (signal?: AbortSignal) => {
    setOperationalError(null)
    setLoading(true)
    await Promise.all([loadReferenceData(signal), loadRegistrationOperationalData(signal)])
  }, [loadReferenceData, loadRegistrationOperationalData])
  useShiftChangeRefresh(() => loadData())

  React.useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      if (!identity) return
      setOperationalError(null)
      setLoading(true)
      void loadRegistrationOperationalData(controller.signal)
    }, 150)
    return () => { window.clearTimeout(timer); controller.abort(); nextVersion() }
  }, [identity, loadRegistrationOperationalData, nextVersion, requestKey])
  React.useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => { if (identity) void loadReferenceData(controller.signal) }, 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [identity, loadReferenceData])

  React.useEffect(()=>{
    if(attendanceOnly || viewValue)return
    const stored=window.localStorage.getItem('livestream-ops-'+scope+'-shift-view')??window.localStorage.getItem('livestream-ops-open-shift-view')
    if(stored==='table'||stored==='compact'||stored==='card')navigate({[scope+'_view']:stored,...(!params.get(scope+'_size')?{[scope+'_size']:stored==='table'?'20':'10'}:{})},true)
  },[attendanceOnly,scope,navigate,params,viewValue])

  const changeViewMode = (next: ViewMode) => {
    window.localStorage.setItem('livestream-ops-'+scope+'-shift-view',next)
    navigate({ [scope + '_view']: next, [scope + '_page']: null, [scope + '_size']: next === 'table' ? '20' : '10', [scope + '_pending']: null })
  }

  const runAction = async (id: string, action: () => Promise<unknown>, success: string, openShiftId?: string, throwAfterToast = false) => {
    if (busyId) return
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

  const removalImpact: DeletionImpact | null = removalTarget ? {
    entity_type: 'shift_registration',
    entity_id: removalTarget.registration.id,
    entity_name: `${users.find(user => user.id === removalTarget.registration.user_id)?.full_name || removalTarget.registration.user_id} · ${removalTarget.registration.operational_role}`,
    action: 'cancel',
    consequence: removalTarget.kind === 'cancel'
      ? 'Your registration will be cancelled and the position will become available again.'
      : 'The approved assignment will be removed by an authorized leader. The action remains in audit history.',
    reversible: false,
    related_records: [{ entity_type: 'shift', entity_id: removalTarget.registration.shift_id, entity_name: shifts.find(shift => shift.id === removalTarget.registration.shift_id)?.title || removalTarget.registration.shift_id }],
  } : null

  const confirmRemoval = async (reason: string) => {
    if (!currentUser || !removalTarget || reason.trim().length < 3 || busyId) return
    const actionId = removalTarget.kind === 'cancel'
      ? removalTarget.registration.id
      : `remove-${removalTarget.registration.id}`
    setBusyId(actionId)
    try {
      if (removalTarget.kind === 'cancel') await shiftRegistrationService.cancel(removalTarget.registration.id, currentUser.id, reason, removalTarget.registration.version)
      else await shiftRegistrationService.removeAssignment(removalTarget.registration.id, currentUser.id, reason, removalTarget.registration.version)
      toast({ title: t('success'), description: removalTarget.kind === 'cancel' ? t('registrationCancelled') : t('removeAssignment'), variant: 'success' })
      setRemovalTarget(null)
      await loadRegistrationOperationalData()
    } catch (error) {
      toast({ title: t('error'), description: error instanceof Error ? formatRegistrationErrorMessage(error.message) : t('validationError'), variant: 'destructive' })
      throw error
    } finally {
      setBusyId(null)
    }
  }

  const studioOptions = React.useMemo(() => buildStudioFilterOptions(studios.map(studio => ({ studio }) as Shift)), [studios])
  const visibleShifts = shifts
  const visibleMyEntries = React.useMemo(() => selectMyShiftEntries({
    shifts, registrations, userId: currentUser?.id || '',
    filters: { date: '', brand: [], platform: [], campaign: [], role: filters.roles, registrationStatus: attendanceOnly ? ['approved', 'manually_assigned'] : filters.registrationStatuses },
  }), [attendanceOnly, currentUser?.id, filters.registrationStatuses, filters.roles, registrations, shifts])

  const activeFilterCount = [
    filters.brandIds,
    filters.platformIds,
    filters.campaignIds,
    filters.studios,
    filters.roles,
    ...(mode === 'mine' ? [filters.registrationStatuses] : []),
  ].reduce((count, values) => count + values.length, 0) + (filters.search.trim() ? 1 : 0) + (filters.time === 'all' ? 0 : 1)
  const hasActiveFilters = activeFilterCount > 0

  const pendingApprovals = registrations.filter(registration =>
    pendingIds.includes(registration.id) && registration.status === 'pending' &&
    matchesRoleFilter(registration, filters.roles) &&
    visibleShifts.some(shift => shift.id === registration.shift_id)
  )

  if (userLoading) return <p className={styles.status} role="status" data-route-readiness="pending">{t('loading')}</p>
  if (!currentUser) return <div data-route-readiness="error"><CalendarLoadError error={new Error('AUTH_REQUIRED')} onRetry={() => window.location.reload()} /></div>

  const actor = currentUser
  const viLanguage = language === 'vi'
  const error = loadError || (viewMode === 'calendar' ? calendarError : null)
  const pending = !error && (loading || referenceIdentity !== identity || loadedKey !== requestKey || (viewMode === 'calendar' && calendarLoading))
  const canReview = hasPermission(actor, 'shifts.approve_registration')
  const canExport = hasPermission(actor, 'shifts.export')
  const canLock = hasPermission(actor, 'shifts.lock')
  const localizedAttendance = viLanguage ? 'Check-in / Check-out' : 'Check in / out'
  const views = [{ id: 'compact', label: t('compactView') }, { id: 'table', label: t('tableView') },
    { id: 'card', label: t('cardView') }, { id: 'calendar', label: t('month') }] as const
  const register = (id: string, role: OperationalRole, segmentId?: string) => runAction(
    [id, role, segmentId ?? 'parent'].join(':'),
    () => segmentId ? shiftRegistrationService.registerForSegment(segmentId, actor.id, role) : shiftRegistrationService.register(id, actor.id, role),
    t('registrationPending'), undefined, true,
  )
  const prepareRemoval = (registration: ShiftRegistration, kind: 'cancel' | 'unassign') => {
    setRemovalReason('')
    setRemovalTarget({ registration, kind })
  }
  const entityOptions = (items: { id: string; name: string }[]) => items.map(item => ({ value: item.id, label: item.name }))
  const filtersByKind = [
    { key: 'brandIds', id: 'brand', label: t('brand'), choices: entityOptions(brands) },
    { key: 'platformIds', id: 'platform', label: t('platform'), choices: entityOptions(platforms) },
    { key: 'campaignIds', id: 'campaign', label: t('campaign'), choices: entityOptions(campaigns) },
    { key: 'studios', id: 'studio', label: t('studio'), choices: studioOptions.map(option => ({ ...option, label: option.value === UNASSIGNED_STUDIO_FILTER ? t('notAssigned') : option.label })) },
    { key: 'roles', id: 'role', label: t('role'), choices: getVisibleOperationalRoles('all').map(role => ({ value: role, label: t(role) })) },
    ...(mode === 'mine' ? [{
      key: 'registrationStatuses', id: 'status', label: t('registrationStatus'),
      choices: (['pending', 'approved', 'manually_assigned'] as const).map(value => ({ value, label: t(value === 'manually_assigned' ? 'manuallyAssigned' : value) })),
    } as const] : []),
  ] as const

  const openRemoval = removalTarget?.kind === 'cancel' ? t('cancelRegistration') : t('removeAssignment')
  const rows = mode === 'mine' ? visibleMyEntries : visibleShifts.map(shift => ({ shift, registrations: registrations.filter(row => row.shift_id === shift.id) }))
  const reset = () => setFilters(initialFilters)
  const staffById = new Map(users.map(user => [user.id, user]))
  const rowsMarkup = pending || error || viewMode === 'calendar' ? [] : rows.map(({ shift, registrations: shiftRows }) => {
    const brand = brands.find(entry => entry.id === shift.brand_id)
    const platform = platforms.find(entry => entry.id === shift.platform_id)
    const campaign = campaigns.find(entry => entry.id === shift.campaign_id)
    const own = mode === 'mine' ? shiftRows : shiftRows.filter(row => row.user_id === actor.id && !['rejected', 'cancelled', 'removed'].includes(row.status))
    const assigned = own.some(isStaffedRegistration)
    const shiftCaps = getVisibleRoleCapacities(capacities[shift.id] ?? [], filters.roles)
    const compact = viewMode === 'compact'
    const suffix = viewMode === 'card' ? '' : `-${viewMode}`
    const name = <button type="button" className={styles.name} onClick={() => handleOpenDetail(shift)}>{shift.title || brand?.name || shift.id}</button>
    const context = <div className={styles.agendaMain}>
      <div className={styles.row}>{name}<CalendarShiftStatus status={shift.status} /></div>
      <span className={styles.hint}>{shift.date} · {formatShiftTimeRange(shift)}</span>
      <CalendarShiftBrand shift={shift} brand={brand} platform={platform} />
      {campaign && <span className={styles.hint}>{campaign.name}</span>}
    </div>
    const staffing = mode === 'mine'
      ? <div className={styles.row}>{own.map(row => <span className={styles.badge} key={row.id}
        data-tone={isStaffedRegistration(row) ? 'completed' : 'preparing'}>{t(row.operational_role)} · {row.status === 'available' ? t('available') : t(row.status === 'manually_assigned' ? 'manuallyAssigned' : row.status)}</span>)}</div>
      : <div className={styles.row} aria-label={t('staffing')}>{shiftCaps.map(cap => <span className={styles.badge} key={cap.role} data-tone={cap.remaining > 0 ? 'short' : 'completed'}
        title={`${t(cap.role)} · ${cap.approved}/${cap.required} · ${t('pending')}: ${cap.pending}`}>{t(cap.role)} {cap.approved}/{cap.required}</span>)}</div>
    const actions = <div className={styles.actions}>
      {attendanceOnly ? <CalendarButton kind="primary" onClick={() => handleOpenDetail(shift, 'attendance')}><Camera aria-hidden="true" />{localizedAttendance}</CalendarButton>
        : mode === 'mine' ? <>
          {assigned && <CalendarButton kind="primary" data-testid={`open-my-shift-attendance${suffix}-${shift.id}`} onClick={() => handleOpenDetail(shift, 'attendance')}><Camera aria-hidden="true" />{t('attendance')}</CalendarButton>}
          <CalendarButton data-testid={`open-my-shift-notes${suffix}-${shift.id}`} onClick={() => handleOpenDetail(shift, 'notes')}><FileText aria-hidden="true" />{t('shiftNotes')}</CalendarButton>
        </> : <>
          <CalendarRegistrationActions shift={shift} currentUser={actor} allShifts={shifts} brandName={brand?.name} platformName={platform?.name}
            registrations={registrations} disabled={!!busyId} onRegister={(role, segmentId) => register(shift.id, role, segmentId)} />
          {own.filter(row => canSelfCancelRegistration(row, shift)).map(row => <CalendarButton key={row.id} disabled={!!busyId}
            onClick={() => prepareRemoval(row, 'cancel')}>{t('cancelRegistration')} · {t(row.operational_role)}</CalendarButton>)}
          {canExport && <CalendarButton onClick={() => { setExportShiftId(shift.id); setExportOpen(true) }}><Download aria-hidden="true" />{t('exportStaffing')}</CalendarButton>}
          {canLock && shift.status === 'scheduled' && <CalendarButton disabled={!!busyId} onClick={() => void runAction(
            `lock-${shift.id}`,
            () => shift.registration_locked ? shiftService.reopen(shift.id, undefined, shift.version) : shiftService.lock(shift.id, undefined, shift.version),
            t(shift.registration_locked ? 'reopenShift' : 'lockShift'),
          )}>{shift.registration_locked ? <LockOpen aria-hidden="true" /> : <Lock aria-hidden="true" />}
            {t(shift.registration_locked ? 'reopenShift' : 'lockShift')}</CalendarButton>}
        </>}
      {!attendanceOnly && <CalendarButton data-testid={`open-${mode === 'mine' ? 'my-' : ''}shift-detail-${viewMode}-${shift.id}`}
        onClick={() => handleOpenDetail(shift)}>{t('viewShiftDetail')}</CalendarButton>}
    </div>
    const roster = mode !== 'mine' && compact && <details className={styles.filterPick}>
      <summary className={styles.hint}>{t('staffing')}</summary>
      <CalendarShiftStaffing shift={shift} registrations={shiftRows} users={users} showNames />
      {canReview && shiftCaps.map(cap => {
        const key = `${shift.id}-${cap.role}`
        const staffed = shiftRows.filter(row => row.operational_role === cap.role && isStaffedRegistration(row))
        const candidates = users.filter(user => user.operational_roles?.includes(cap.role) &&
          !shiftRows.some(row => row.user_id === user.id && row.operational_role === cap.role && (row.status === 'pending' || isStaffedRegistration(row))))
        return <div className={styles.stack} key={cap.role}>
          <strong>{t(cap.role)} · {cap.approved}/{cap.required}</strong>
          {staffed.map(row => <div className={styles.toolbar} key={row.id}>
            <span className={styles.hint}>{staffById.get(row.user_id)?.full_name ?? row.imported_name ?? row.user_id}</span>
            <CalendarButton kind="danger" disabled={!!busyId || !!shift.registration_locked} onClick={() => prepareRemoval(row, 'unassign')}>{t('removeAssignment')}</CalendarButton>
          </div>)}
          {!shift.registration_locked && cap.approved < cap.required && <div className={styles.row}>
            <label className={styles.field}>{t('chooseStaff')}
              <select className={styles.control} value={manualSelections[key] ?? ''}
                onChange={event => setManualSelections(current => ({ ...current, [key]: event.target.value }))}>
                <option value="">—</option>{candidates.map(user => <option key={user.id} value={user.id}>{user.full_name}</option>)}
              </select>
            </label>
            <CalendarButton kind="primary" disabled={!!busyId || !manualSelections[key]} onClick={() => void runAction(
              `assign-${key}`, () => shiftRegistrationService.assignManually(shift.id, manualSelections[key], cap.role, actor.id, shift.version),
              t('registrationApproved'),
            )}>{t('assignStaff')}</CalendarButton>
          </div>}
        </div>
      })}
    </details>

    if (viewMode === 'table') return <tr key={shift.id} data-testid={mode === 'mine' ? `my-shift-row-${shift.id}` : `open-shift-row-${shift.id}`}>
      <td>{context}</td><td>{staffing}</td><td>{actions}</td>
    </tr>
    return <article key={shift.id} className={`${styles.panel} ${styles.card}`}
      data-testid={attendanceOnly ? `attendance-shift-${shift.id}` : mode === 'mine' ? `my-shift-${viewMode}-${shift.id}` : `open-shift-card-${shift.id}`}>
      {context}{staffing}{actions}{roster}
    </article>
  })

  return (
    <div ref={boardRoot} className={styles.stack} aria-busy={pending}
      data-route-readiness={error ? 'error' : pending ? 'pending' : 'ready'} data-testid={attendanceOnly ? 'attendance-workspace' : undefined}>
      {!!error && <CalendarLoadError error={error} onRetry={() => {
        if (loadError) void loadData()
        if (calendarError) setCalendarRetry(value => value + 1)
      }} />}
      <div className={styles.toolbar}>
        <label className={styles.search}><Search aria-hidden="true" />
          <input className={styles.control} aria-label={t('searchShifts')} placeholder={t('searchShifts')} value={filters.search}
            data-testid={`registration-${mode}-search`} onChange={event => setFilters({ ...filters, search: event.target.value })} />
        </label>
        {attendanceOnly ? <CalendarButton onClick={reset}>{t('resetFilters')}</CalendarButton> : <>
          <CalendarButton aria-expanded={showFilters} data-testid={`registration-${mode}-filter-toggle`} onClick={() => setShowFilters(true)}>
            <Filter aria-hidden="true" />{t('filters')}{hasActiveFilters ? ` (${activeFilterCount})` : ''}
          </CalendarButton>
          {canExport && <CalendarButton onClick={() => { setExportShiftId(null); setExportOpen(true) }}><Download aria-hidden="true" />{t('exportExcel')}</CalendarButton>}
        </>}
      </div>
      {!attendanceOnly && <div className={styles.toolbar}>
        <p className={styles.hint} aria-live="polite">{loadedKey === requestKey ? `${total} ${mode === 'mine' ? t('myShifts').toLowerCase() : t('openShifts').toLowerCase()}` : ''}</p>
        <div className={styles.group} role="group" aria-label={mode === 'mine' ? 'My shift view' : 'Open shift view'}>
          {views.map(item => <CalendarButton key={item.id} aria-pressed={viewMode === item.id} onClick={() => changeViewMode(item.id)}>{item.label}</CalendarButton>)}
        </div>
      </div>}
      <CalendarDialog open={showFilters} onOpenChange={setShowFilters} title={t('filters')} drawer
        footer={<><CalendarButton onClick={reset}>{t('resetFilters')}</CalendarButton><CalendarButton onClick={() => setShowFilters(false)}>{t('close')}</CalendarButton></>}>
        <div className={styles.fields} data-testid={`registration-${mode}-filters`}>
          {filtersByKind.map(group => <div className={styles.field} key={group.key}>
            {group.label}
            <details className={styles.filterPick}>
              <summary className={styles.control} data-testid={`registration-${group.id}-filter`}>{filters[group.key].length ? filters[group.key].length : t('all')}</summary>
              <div className={styles.filterOptions}>
                {group.choices.map(option => <label className={styles.filterOption} key={option.value}>
                  <input type="checkbox" className={styles.inputCheck} checked={(filters[group.key] as string[]).includes(option.value)}
                    onChange={event => setFilters({ ...filters, [group.key]: event.target.checked ? [...filters[group.key], option.value] : (filters[group.key] as string[]).filter(item => item !== option.value) })} />
                  {option.label}
                </label>)}
              </div>
            </details>
          </div>)}
          <label className={styles.field}>{t('time')}<select className={styles.control} value={filters.time} data-testid="registration-time-filter"
            onChange={event => setFilters({ ...filters, time: event.target.value as CalendarTimeFilter })}>
            <option value="all">{t('all')}</option><option value="today">{t('today')}</option><option value="current_week">{t('week')}</option>
            <option value="current_month">{t('month')}</option><option value="custom">{t('customRange')}</option>
          </select></label>
          {filters.time === 'custom' && <>
            <label className={styles.field}>{t('startDate')}<input className={styles.control} type="date" value={filters.customFrom}
              onChange={event => setFilters({ ...filters, customFrom: event.target.value })} /></label>
            <label className={styles.field}>{t('endDate')}<input className={styles.control} type="date" value={filters.customTo}
              onChange={event => setFilters({ ...filters, customTo: event.target.value })} /></label>
          </>}
        </div>
        {!timeScope.valid && <p role="alert" className={styles.hint}>{timeScope.error}</p>}
      </CalendarDialog>
      {pending && <p className={styles.status} role="status">{t('loading')}</p>}
      {!pending && !error && mode === 'open' && canReview && pendingTotal > 0 && <section className={styles.panel}>
        <header className={styles.subhead}><h2>{t('pendingOnCurrentPage')} · {pendingTotal}</h2></header>
        {pendingApprovals.map(row => {
          const shift = shifts.find(entry => entry.id === row.shift_id)
          if (!shift) return null
          return <article className={styles.agendaItem} key={row.id}>
            <div className={styles.agendaMain}>
              <strong>{staffById.get(row.user_id)?.full_name ?? row.user_id} · {t(row.operational_role)}</strong>
              <span className={styles.hint}>{shift.title || shift.id} · {formatShiftTimeRange(shift)}</span>
              <time className={styles.hint} dateTime={row.requested_at}>{new Date(row.requested_at).toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US', { timeZone: 'Asia/Ho_Chi_Minh' })}</time>
              {row.review_notes && <span className={styles.hint}>{row.review_notes}</span>}
            </div>
            <div className={styles.actions}>
              <CalendarButton kind="primary" disabled={!!busyId} onClick={() => void runAction(row.id, () => shiftRegistrationService.approve(row.id, actor.id, undefined, row.version), t('registrationApproved'))}>{t('approve')}</CalendarButton>
              <CalendarButton kind="danger" disabled={!!busyId} onClick={() => void runAction(row.id, () => shiftRegistrationService.reject(row.id, actor.id, undefined, row.version), t('rejected'))}>{t('reject')}</CalendarButton>
            </div>
          </article>
        })}
        <CalendarPager page={pendingPage} pageSize={20} total={pendingTotal} onPageChange={value => navigate({ [scope + '_pending']: String(value) })} />
      </section>}
      {!pending && !error && viewMode === 'calendar' && <section className={styles.panel}>
        <header className={styles.subhead}>
          <h2>{format(calendarMonth, 'MMMM yyyy', { locale: viLanguage ? vi : enUS })}</h2>
          <div className={styles.actions}>
            <CalendarButton aria-label={t('previousPage')} onClick={() => navigate({ [scope + '_calendar_month']: format(subMonths(calendarMonth, 1), 'yyyy-MM') })}><ChevronLeft aria-hidden="true" /></CalendarButton>
            <CalendarButton onClick={() => navigate({ [scope + '_calendar_month']: businessLocalDate().slice(0, 7) })}>{t('today')}</CalendarButton>
            <CalendarButton aria-label={t('nextPage')} onClick={() => navigate({ [scope + '_calendar_month']: format(addMonths(calendarMonth, 1), 'yyyy-MM') })}><ChevronRight aria-hidden="true" /></CalendarButton>
          </div>
        </header>
        <div className={styles.scroll} tabIndex={0} role="region" aria-label={t('month')}>
          <MonthView currentDate={calendarMonth} shifts={calendarRangeInvalid ? [] : calendarData?.shifts ?? []}
            brands={brands} platforms={platforms} onShiftClick={handleOpenDetail} onDayClick={setSelectedDay} />
        </div>
      </section>}
      {!pending && !error && viewMode !== 'calendar' && <>
        {!rowsMarkup.length ? <p className={`${styles.panel} ${styles.status}`} role="status">{mode === 'open' ? t('noOpenShifts') : t('noMyShifts')}</p>
          : viewMode === 'table' ? <div className={`${styles.panel} ${styles.scroll}`} role="region" tabIndex={0} aria-label={t('tableView')}>
              <table className={styles.data}><thead><tr><th scope="col">{t('shiftDetail')}</th><th scope="col">{t(mode === 'mine' ? 'registrationStatus' : 'staffing')}</th><th scope="col">{t('actions')}</th></tr></thead><tbody>{rowsMarkup}</tbody></table>
            </div>
            : <div className={viewMode === 'card' ? styles.cards : styles.stack}>{rowsMarkup}</div>}
        <CalendarPager page={page} pageSize={pageSize} total={total} onPageChange={pagination.setPage} onPageSizeChange={pagination.setPageSize} />
      </>}
      <CalendarDialog open={!!selectedDay && !detailShift} onOpenChange={open => { if (!open) setSelectedDay(null) }}
        title={selectedDay ? format(selectedDay, 'dd/MM/yyyy') : t('day')}>
        {selectedDay && <ListView shifts={shiftsForCalendarDate(calendarData?.shifts ?? [], selectedDay)} brands={brands}
          platforms={platforms} registrations={calendarData?.registrations ?? []} users={users} onShiftClick={handleOpenDetail} />}
      </CalendarDialog>
      <CalendarV40Export open={exportOpen} onOpenChange={setExportOpen} shiftId={exportShiftId ?? undefined}
        selectedIds={exportShiftId ? [exportShiftId] : []} filters={JSON.parse(queryFilters)} listScope={mode} />
      {detailShift && loadedKey === requestKey && <ShiftDetailModal open={!editingShift} shift={detailShift} initialTab={detailInitialTab}
        onOpenChange={open => { if (!open) { setDetailShift(null); setDetailInitialTab(undefined) } }}
        brands={brands} platforms={platforms} campaigns={campaigns} users={users}
        allShifts={viewMode === 'calendar' ? calendarData?.shifts ?? [] : shifts}
        allRegistrations={viewMode === 'calendar' ? calendarData?.registrations ?? [] : registrations}
        onUpdate={() => { void loadRegistrationOperationalData().then(refreshed => {
          const shift = refreshed?.shifts.find(entry => entry.id === detailShift.id)
          if (shift) setDetailShift(current => current?.id === shift.id ? shift : current)
          if (viewMode === 'calendar') setCalendarRetry(value => value + 1)
        }) }}
        onEdit={() => setEditingShift(detailShift)}
        onDelete={() => {
          setDetailShift(null)
          void loadRegistrationOperationalData()
          if (viewMode === 'calendar') setCalendarRetry(value => value + 1)
        }} />}
      {editingShift && hasPermission(actor, 'shifts.edit') && <CalendarShiftEditor open shift={editingShift} duplicateFrom={null} templates={[]}
        brands={brands} platforms={platforms} campaigns={campaigns} users={users} registrations={registrations}
        onOpenChange={next => { if (!next) setEditingShift(null) }}
        onSuccess={async saved => {
          if (saved) setDetailShift(saved)
          await loadRegistrationOperationalData()
          if (viewMode === 'calendar') setCalendarRetry(value => value + 1)
        }} />}
      <CalendarDialog open={!!removalTarget} onOpenChange={open => { if (!open && !busyId) setRemovalTarget(null) }}
        title={openRemoval} testId="lifecycle-action-dialog" footer={
          <CalendarButton kind="danger" disabled={!removalImpact || removalReason.trim().length < 3 || !!busyId}
            onClick={() => void confirmRemoval(removalReason.trim()).catch(() => undefined)}>{openRemoval}</CalendarButton>
        }>
        <div className={styles.stack}>
          {removalImpact && <div><strong>{removalImpact.entity_name}</strong><p className={styles.hint}>{removalImpact.consequence}</p>
            <p className={styles.hint}>{removalImpact.related_records[0]?.entity_name}</p></div>}
          <label className={styles.field}>{t('reason')}<textarea className={styles.control} rows={3} value={removalReason}
            onChange={event => setRemovalReason(event.target.value)} /></label>
        </div>
      </CalendarDialog>
    </div>
  )
}
