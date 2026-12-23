'use client'

import { ShiftBrandLogo, shiftBrandStyle } from '@/components/features/brands/BrandLogo'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { usePagedList } from '@/lib/hooks/usePagedList'
import { getOperationalReferences, operationalReferenceIdentity } from '@/lib/services/operationalReferences'
import { shiftService, shiftRegistrationService, getShiftRoleCapacities } from '@/lib/services/dataService'
import { templateService } from '@/lib/services/templateService'
import { Shift, Brand, Platform, Campaign, User, DeletionImpact, ShiftRegistration } from '@/lib/types/database.types'
import { businessLocalDate, formatShiftTimeRange, ShiftTemplate } from '@/lib/utils/shiftUtils'
import { shiftDateWindowFilters } from '@/lib/utils/shiftDateWindow'
import { sanitizeReturnPath, RETURN_TO_PARAM } from '@/lib/utils/returnContext'
import { ActionBar } from '@/components/ui/action-bar'
import { MobileActionMenu } from '@/components/ui/mobile-action-menu'
import { buildShiftActions } from '@/lib/ui/action-priority'
import { DataTable, Column } from '@/components/ui/data-table'
import { Button, buttonVariants } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Plus, Pencil, Trash2, Copy, Upload, Eye, ArrowDownUp, Search, ChevronLeft, ChevronRight, LayoutGrid, List } from 'lucide-react'
import { useToast } from '@/components/ui/toast'
import { LifecycleActionDialog } from '@/components/ui/lifecycle-action-dialog'
import { ShiftFormDialog } from './ShiftFormDialog'
import { V40ShiftMonitoringPanel } from './V40ShiftMonitoringPanel'
import { V40PageHeader } from '@/components/ui/v40/V40Primitives'
import { ShiftDetailModal } from './ShiftDetailModal'
import { BulkActionsToolbar } from './BulkActionsToolbar'
import { ImportExportDialog } from './ImportExportDialog'
import { format } from 'date-fns'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { hasPermission } from '@/lib/permissions'
import { useTranslation } from '@/lib/i18n'
import { PageLoadError } from '@/components/ui/page-load-error'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { resolveStaffingLabelsForRole } from '@/lib/utils/staffingResolver'
import { invalidShiftListEntityFilters, readShiftListUrlState, shiftListUrlValues, type ShiftListUrlState } from '@/lib/utils/shiftListUrlState'
import type { ListPage, ListQuery } from '@/lib/services/operationsPageService'
import type { ShiftDateWindow } from '@/lib/utils/shiftDateWindow'
import { shiftSourceWarning } from '@/lib/utils/executionSource'

const statusVariants: Record<string, 'default' | 'secondary' | 'destructive'> = {
  scheduled: 'secondary',
  live: 'destructive',
  completed: 'default',
  cancelled: 'secondary'
}

const invalidFilterService = {
  getPage: async (query: ListQuery) => ({ items: [] as Shift[], total: 0, page: query.page, pageSize: query.pageSize }),
}

function ShiftDateFilter({ state, onApply, t, mobile = false }: { state: ShiftListUrlState; onApply: (state: ShiftListUrlState) => void; t: (key: string) => string; mobile?: boolean }) {
  const { language } = useTranslation()
  const [mode, setMode] = React.useState<ShiftDateWindow>(state.dateWindow)
  const [month, setMonth] = React.useState(state.month || businessLocalDate().slice(0, 7))
  const [from, setFrom] = React.useState(state.from || shiftDateWindowFilters('recent').from || '')
  const [to, setTo] = React.useState(state.to || businessLocalDate())
  let valid = true
  try { shiftDateWindowFilters(mode, new Date(), month, from, to) }
  catch { valid = false }
  const changeMode = (next: ShiftDateWindow) => {
    setMode(next)
    if (next !== 'month' && next !== 'custom') onApply({ ...state, dateWindow: next, month: '', from: '', to: '' })
  }
  return <div className={mobile ? 'contents' : 'flex flex-wrap items-center gap-2'}>
    <label className={mobile ? 'min-w-0' : 'flex h-10 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-600'}>
      <span className={mobile ? 'sr-only' : ''}>{t('dateRange')}</span>
      <select aria-label={t('dateRange')} value={mode} onChange={event => changeMode(event.target.value as ShiftDateWindow)} data-testid={mobile ? 'shifts-mobile-date-mode' : 'shifts-desktop-date-mode'}
        className={mobile ? 'h-11 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800' : 'max-w-40 bg-transparent font-medium text-slate-800 outline-none'}>
        <option value="recent">{t('last30Days')}</option>
        <option value="upcoming">{t('upcoming')}</option>
        <option value="all">{t('all')}</option>
        <option value="month">{t('month')}</option>
        <option value="custom">{t('customRange')}</option>
      </select>
    </label>
    {mode === 'month' && <Input type="month" aria-label={t('month')} value={month} onChange={event => setMonth(event.target.value)} data-testid="shifts-month-input" className={mobile ? 'col-span-2 h-11' : 'w-40'} />}
    {mode === 'custom' && <>
      <Input type="date" aria-label={t('startDate')} value={from} onChange={event => setFrom(event.target.value)} data-testid="shifts-from-input" className={mobile ? 'col-span-2 h-11' : 'w-40'} />
      <Input type="date" aria-label={t('endDate')} value={to} onChange={event => setTo(event.target.value)} data-testid="shifts-to-input" className={mobile ? 'col-span-2 h-11' : 'w-40'} />
    </>}
    {(mode === 'month' || mode === 'custom') && <Button type="button" variant="outline" disabled={!valid} onClick={() => onApply({ ...state, dateWindow: mode, month, from, to })} data-testid="shifts-date-apply" className={mobile ? 'col-span-2 h-11' : ''}>{language === 'vi' ? 'Áp dụng' : 'Apply'}</Button>}
  </div>
}

function ShiftEntityFilter({ label, name, value, options, onChange, all, unavailable, mobile = false }: {
  label: string; name: 'brand' | 'platform' | 'campaign'; value: string; options: Array<{ id: string; name: string }>
  onChange: (value: string) => void; all: string; unavailable: string; mobile?: boolean
}) {
  return <label className={mobile ? 'min-w-0' : 'flex h-10 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-600'}>
    <span className={mobile ? 'sr-only' : ''}>{label}</span>
    <select aria-label={label} data-testid={`shifts-${mobile ? 'mobile' : 'desktop'}-${name}-filter`} value={value}
      onChange={event => onChange(event.target.value)}
      className={mobile ? 'h-11 min-w-0 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800' : 'max-w-40 bg-transparent font-medium text-slate-800 outline-none'}>
      <option value="">{mobile ? `${label}: ${all}` : all}</option>
      {value && !options.some(option => option.id === value) && <option value={value}>{unavailable}</option>}
      {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>
  </label>
}

export function ShiftList() {
  const router = useRouter()
  const [brands, setBrands] = React.useState<Brand[]>([])
  const [platforms, setPlatforms] = React.useState<Platform[]>([])
  const [campaigns, setCampaigns] = React.useState<Campaign[]>([])
  const [users, setUsers] = React.useState<User[]>([])
  const [templates, setTemplates] = React.useState<ShiftTemplate[]>([])
  const [pendingBulkStatus, setPendingBulkStatus] = React.useState<'scheduled' | 'completed' | null>(null)
  const [isBulkUpdating, setIsBulkUpdating] = React.useState(false)
  const [loadError, setLoadError] = React.useState<unknown>(null)
  const [registrationResult, setRegistrationResult] = React.useState<{ key: string; page: ListPage<Shift>; rows: ShiftRegistration[]; error?: unknown } | null>(null)
  const [referenceRevision, retryReferences] = React.useReducer((value: number) => value + 1, 0)
  
  const [editingShift, setEditingShift] = React.useState<Shift | null>(null)
  const [detailShift, setDetailShift] = React.useState<Shift | null>(null)
  const [reopenDetailAfterEdit, setReopenDetailAfterEdit] = React.useState(false)
  // G6: where to go after an edit that was started from another module (validated same-origin path).
  const [editReturnTo, setEditReturnTo] = React.useState<string | null>(null)
  const [duplicateShift, setDuplicateShift] = React.useState<Shift | null>(null)
  const [deleteId, setDeleteId] = React.useState<string | null>(null)
  const [deleteIds, setDeleteIds] = React.useState<string[]>([])
  const [deleteImpact, setDeleteImpact] = React.useState<DeletionImpact | null>(null)
  const [isFormOpen, setIsFormOpen] = React.useState(false)
  const [isImportExportOpen, setIsImportExportOpen] = React.useState(false)
  
  const { toast } = useToast()
  const { t, translate, language } = useTranslation()
  const { currentUser } = useCurrentUser()

  // Granular capability gating (UX-P1-01)
  const canCreate = Boolean(currentUser && hasPermission(currentUser, 'shifts.edit'))
  const canEdit = Boolean(currentUser && hasPermission(currentUser, 'shifts.edit'))
  const canDelete = Boolean(currentUser && hasPermission(currentUser, 'shifts.delete'))
  const canImport = Boolean(currentUser && hasPermission(currentUser, 'shifts.import'))
  const canExport = Boolean(currentUser && hasPermission(currentUser, 'shifts.export'))
  const canImportExport = canImport || canExport
  const canMutate = canEdit || canDelete

  const statusValues = ['scheduled', 'preparing', 'live', 'paused', 'completed', 'cancelled'] as const
  const searchParams = useSearchParams()
  const requestedEditShiftId = searchParams.get('edit_shift_id') ?? ''
  const urlState = readShiftListUrlState(searchParams)
  const invalidEntities = invalidShiftListEntityFilters(searchParams)
  const invalidEntityFilter = invalidEntities.brand || invalidEntities.platform || invalidEntities.campaign
  const { dateWindow, status: statusFilter, search: searchQuery, descending: sortDescending } = urlState
  const listFilters = { ...shiftDateWindowFilters(dateWindow, new Date(), urlState.month, urlState.from, urlState.to), search: searchQuery, statuses: statusFilter === 'all' ? [] : [statusFilter], brandIds: urlState.brandId ? [urlState.brandId] : [], platformIds: urlState.platformId ? [urlState.platformId] : [], campaignIds: urlState.campaignId ? [urlState.campaignId] : [], descending: sortDescending }
  const dateFilterKey = [dateWindow, urlState.month, urlState.from, urlState.to].join(':')
  const list = usePagedList(invalidEntityFilter ? invalidFilterService : shiftService, 'shifts', listFilters)
  const referenceKey = currentUser ? operationalReferenceIdentity(currentUser) : ''
  const currentReferenceKey = React.useRef(referenceKey)
  React.useEffect(() => { currentReferenceKey.current = referenceKey }, [referenceKey])
  const [loadedReferenceKey, setLoadedReferenceKey] = React.useState('')
  const selectionScope = JSON.stringify([referenceKey, list.page, list.pageSize, listFilters])
  const [previousSelectionScope, setPreviousSelectionScope] = React.useState(selectionScope)
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set())
  const [showBulkActions, setShowBulkActions] = React.useState(false)
  if (previousSelectionScope !== selectionScope) {
    setPreviousSelectionScope(selectionScope)
    setSelectedIds(new Set())
    setShowBulkActions(false)
    setPendingBulkStatus(null)
  }
  useShiftChangeRefresh(list.reload)
  const { items: shifts, loading } = list
  const pageIds = shifts.map(shift => shift.id).join(',')
  const registrationKey = JSON.stringify([selectionScope, pageIds, referenceRevision])
  const currentRegistrations = registrationResult?.key === registrationKey && registrationResult.page === list.result ? registrationResult : null
  const registrations = React.useMemo(() => (pageIds ? currentRegistrations?.rows ?? [] : []), [currentRegistrations, pageIds])
  const registrationError = currentRegistrations?.error
  const sortedShifts = shifts

  const getBrandName = React.useCallback((id: string) => brands.find(b => b.id === id)?.name || 'Unknown', [brands])
  const getPlatformName = React.useCallback((id: string) => platforms.find(p => p.id === id)?.name || 'Unknown', [platforms])
  const getUserName = React.useCallback((id?: string) => id ? users.find(u => u.id === id)?.full_name || 'Unassigned' : 'Unassigned', [users])
  const getCampaignName = React.useCallback((id?: string) => id ? campaigns.find(campaign => campaign.id === id)?.name || 'Unknown' : null, [campaigns])

  const getRolePeople = React.useCallback((shift: Shift, role: 'host' | 'support' | 'technical') => {
    const shiftRegistrations = registrations.filter(registration => registration.shift_id === shift.id)
    const resolved = resolveStaffingLabelsForRole(shift, shiftRegistrations, users, role, translate)
      .filter(label => !label.isUnassigned)
      .map(label => label.name)
    if (resolved.length > 0) return resolved
    const legacyId = role === 'host' ? shift.host_id : role === 'support' ? shift.support_id : shift.technical_id
    return legacyId ? [getUserName(legacyId)] : []
  }, [registrations, users, translate, getUserName])

  const mobilePaginatedShifts = sortedShifts
  const mobileTotalPages = Math.max(1, Math.ceil(list.total / list.pageSize))
  const safeMobilePage = Math.min(Math.max(1, list.page), mobileTotalPages)
  const mobileStartIndex = list.total === 0 ? 0 : (safeMobilePage - 1) * list.pageSize + 1
  const mobileEndIndex = Math.min(safeMobilePage * list.pageSize, list.total)

  const loadReferences = React.useCallback(async (signal?: AbortSignal) => {
    if (!currentUser) return
    setLoadError(null)
    try {
      const [refs, templatesData] = await withReadDeadline(() => Promise.all([getOperationalReferences(currentUser), templateService.getAll()]), 30_000, signal)
      if (signal?.aborted || currentReferenceKey.current !== operationalReferenceIdentity(currentUser)) return
      const { brands: brandsData, platforms: platformsData, campaigns: campaignsData, users: usersData } = refs
      setBrands(brandsData)
      setPlatforms(platformsData)
      setCampaigns(campaignsData)
      setUsers(usersData)
      setTemplates(templatesData)
      setLoadedReferenceKey(operationalReferenceIdentity(currentUser))
    } catch (error) { if (!signal?.aborted && currentReferenceKey.current === operationalReferenceIdentity(currentUser)) setLoadError(error) }
  }, [currentUser])

  React.useEffect(() => {
    const controller = new AbortController()
    const frame = window.requestAnimationFrame(() => { void loadReferences(controller.signal) })
    return () => { window.cancelAnimationFrame(frame); controller.abort() }
  }, [loadReferences, referenceRevision])

  const loadData = async () => {
    retryReferences()
    await list.reload()
  }
  React.useEffect(() => {
    if (!pageIds || !referenceKey || !list.result) return
    const pageResult = list.result
    const controller = new AbortController()
    void withReadDeadline(() => shiftRegistrationService.getForShifts(pageIds.split(',')), 30_000, controller.signal)
      .then(rows => { if (!controller.signal.aborted) setRegistrationResult({ key: registrationKey, page: pageResult, rows }) })
      .catch(error => { if (!controller.signal.aborted) setRegistrationResult({ key: registrationKey, page: pageResult, rows: [], error }) })
    return () => controller.abort()
  }, [pageIds, referenceKey, registrationKey, list.result])
  const clearSelection = () => { setSelectedIds(new Set()); setShowBulkActions(false) }
  const updateFilters = (next: typeof urlState, replace = false) => {
    list.navigate(shiftListUrlValues(next), replace)
    clearSelection()
  }
  const handleStatusFilterChange = (status: Shift['status'] | 'all') => updateFilters({ ...urlState, status })
  const handleSearchQueryChange = (search: string) => updateFilters({ ...urlState, search }, true)
  const resetEntities = () => updateFilters({ ...urlState, brandId: '', platformId: '', campaignId: '' })
  const availableBrands = loadedReferenceKey === referenceKey ? brands : []
  const availablePlatforms = loadedReferenceKey === referenceKey ? platforms : []
  const availableCampaigns = loadedReferenceKey === referenceKey ? campaigns : []
  const resetEntityLabel = language === 'vi' ? 'Đặt lại thương hiệu, nền tảng và chiến dịch' : 'Reset brand, platform and campaign'

  const requestDelete = async (ids: string[]) => {
    if (!canDelete || ids.length === 0 || ids.some(id => !shifts.some(shift => shift.id === id))) return
    const impacts = (await Promise.all(ids.map(id => shiftService.getDeletionImpact(id)))).filter((impact): impact is DeletionImpact => Boolean(impact))
    if (impacts.length === 0) return
    setDeleteIds(ids)
    setDeleteId(ids.length === 1 ? ids[0] : 'bulk')
    setDeleteImpact(ids.length === 1 ? impacts[0] : {
      entity_type: 'shift',
      entity_id: 'bulk',
      entity_name: `${ids.length} selected shifts`,
      action: impacts.some(impact => impact.action === 'soft_delete') ? 'soft_delete' : 'delete',
      consequence: 'Each shift will follow its own policy: empty future shifts are deleted; shifts with history are cancelled and soft-deleted.',
      reversible: impacts.some(impact => impact.reversible),
      related_records: impacts.flatMap(impact => impact.related_records),
    })
  }

  const handleDelete = async (reason: string) => {
    if (!currentUser || !canDelete) return
    try {
      if (deleteIds.some(id => !shifts.some(shift => shift.id === id))) throw new Error('SHIFT_SELECTION_CHANGED')
      for (const id of deleteIds) {
        await shiftService.remove(id, currentUser.id, reason, shifts.find(shift => shift.id === id)?.version)
      }
      toast({ title: 'Success', description: deleteIds.length === 1 ? 'Shift lifecycle updated' : `${deleteIds.length} shifts processed`, variant: 'success' })
      setSelectedIds(new Set())
      setShowBulkActions(false)
      await loadData()
    } catch (error) {
      toast({ title: 'Action failed', description: error instanceof Error ? error.message : 'Unknown error', variant: 'destructive' })
      throw error
    }
  }

  const handleEdit = React.useCallback((shift: Shift) => {
    if (!canEdit) return
    setEditingShift(shift)
    setDuplicateShift(null)
    setReopenDetailAfterEdit(false)
    setIsFormOpen(true)
  }, [canEdit])

  const handleDuplicate = (shift: Shift) => {
    if (!canCreate) return
    setDuplicateShift(shift)
    setEditingShift(null)
    setReopenDetailAfterEdit(false)
    setIsFormOpen(true)
  }

  const handleCreate = () => {
    if (!canCreate) return
    setEditingShift(null)
    setDuplicateShift(null)
    setReopenDetailAfterEdit(false)
    setIsFormOpen(true)
  }

  const editFromDetail = () => {
    if (!detailShift) return
    setEditingShift(detailShift)
    setDuplicateShift(null)
    setReopenDetailAfterEdit(true)
    setDetailShift(null)
    setIsFormOpen(true)
  }

  const processedEditRequest = React.useRef('')
  const editRequestKey = `${currentUser?.id ?? 'anonymous'}:${requestedEditShiftId}`
  React.useEffect(() => {
    if (!requestedEditShiftId || processedEditRequest.current === editRequestKey) return
    processedEditRequest.current = editRequestKey
    const returnPath = sanitizeReturnPath(searchParams.get(RETURN_TO_PARAM))
    const clearEditRequest = () => {
      const nextParams = new URLSearchParams(searchParams.toString())
      nextParams.delete('edit_shift_id')
      nextParams.delete(RETURN_TO_PARAM)
      const query = nextParams.toString()
      processedEditRequest.current = ''
      router.replace(query ? `/shifts?${query}` : '/shifts', { scroll: false })
    }
    if (!canEdit) {
      clearEditRequest()
      return
    }

    let active = true
    void shiftService.getById(requestedEditShiftId).then(shift => {
      if (!active) return
      if (shift) {
        if (returnPath) setEditReturnTo(returnPath)
        handleEdit(shift)
      }
      else toast({ title: t('error'), description: t('validationError'), variant: 'destructive' })
      clearEditRequest()
    }).catch(error => {
      if (!active) return
      toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
      clearEditRequest()
    })
    return () => { active = false }
  }, [requestedEditShiftId, editRequestKey, canEdit, router, searchParams, handleEdit, toast, t])

  const toggleSelect = (id: string) => {
    if (!sortedShifts.some(shift => shift.id === id)) return
    const newSet = new Set(selectedIds)
    if (newSet.has(id)) {
      newSet.delete(id)
    } else {
      newSet.add(id)
    }
    setSelectedIds(newSet)
    setShowBulkActions(newSet.size > 0)
  }

  // A server page is the only selectable scope for both table and mobile cards.
  const selectedFilteredShifts = sortedShifts.filter(shift => selectedIds.has(shift.id))
  const allPageSelected = sortedShifts.length > 0 && sortedShifts.every(shift => selectedIds.has(shift.id))
  const somePageSelected = sortedShifts.some(shift => selectedIds.has(shift.id)) && !allPageSelected

  const toggleSelectPage = () => {
    if (allPageSelected) {
      const next = new Set(selectedIds)
      sortedShifts.forEach(s => next.delete(s.id))
      setSelectedIds(next)
      setShowBulkActions(next.size > 0)
    } else {
      const next = new Set(selectedIds)
      sortedShifts.forEach(s => next.add(s.id))
      setSelectedIds(next)
      setShowBulkActions(true)
    }
  }

  const columns: Column<Shift>[] = [
    ...(canMutate ? [{
      header: () => (
        <Checkbox
          checked={allPageSelected ? true : somePageSelected ? 'indeterminate' : false}
          onCheckedChange={toggleSelectPage}
          aria-label={t('selectAllPage')}
          data-testid="shift-select-all-checkbox"
        />
      ),
      accessor: (row: Shift) => (
        <Checkbox
          checked={selectedIds.has(row.id)}
          onCheckedChange={() => toggleSelect(row.id)}
          aria-label={`${t('select')} ${row.id}`}
          data-testid="shift-row-checkbox"
        />
      )
    }] : []),
    {
      header: t('shiftDetail'),
      accessor: row => {
        const campaign = getCampaignName(row.campaign_id)
        const warning = shiftSourceWarning(row, language)
        return <div className="min-w-0"><button className="block max-w-full truncate text-left font-semibold text-slate-900 hover:text-blue-700" title={row.title || row.id} onClick={() => setDetailShift(row)}>{row.title || row.id}</button>{warning && <p className="mt-1 text-[11px] font-medium text-amber-800 dark:text-amber-300">{warning}</p>}<div className="mt-1 truncate text-[11px] text-muted-foreground" title={`${row.id}${campaign ? ` · ${campaign}` : ''}`}><span>{row.id.slice(0, 8)}</span>{campaign && <><span aria-hidden="true"> · </span><span>{campaign}</span></>}</div></div>
      },
    },
    {
      header: `${t('date')} / ${t('time')}`,
      accessor: row => <div className="whitespace-nowrap"><div className="font-medium text-slate-800">{format(new Date(String(row.date)), 'MMM d, yyyy')}</div><div className="mt-1 text-[11px] text-muted-foreground">{formatShiftTimeRange(row)}</div></div>,
    },
    {
      header: `${t('brand')} / ${t('platform')}`,
      accessor: row => <div className="min-w-0"><div className="truncate font-medium text-slate-800" title={getBrandName(row.brand_id)}>{getBrandName(row.brand_id)}</div><div className="mt-1 truncate text-[11px] text-muted-foreground" title={`${getPlatformName(row.platform_id)} · ${row.studio || '—'}`}>{getPlatformName(row.platform_id)} · {row.studio || '—'}</div></div>,
    },
    {
      header: t('staffing'), accessor: row => {
        const capacities = getShiftRoleCapacities(row, registrations)
        const roles = ['host', 'support', 'technical'] as const
        const assignments = roles.flatMap(role => {
          const people = getRolePeople(row, role)
          return people.length ? [`${t(role)}: ${people.join(', ')}`] : []
        })
        const capacityDescription = capacities.map(capacity => `${t(capacity.role)} ${capacity.approved}/${capacity.required}${capacity.pending ? `, ${capacity.pending} ${t('pending')}` : ''}`).join(' · ')
        return <div className="min-w-0" title={[capacityDescription, ...assignments].join(' · ')} aria-label={[capacityDescription, ...assignments].join(' · ')}><div className="flex flex-wrap gap-1">{capacities.map(capacity => <span key={capacity.role} className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${capacity.remaining ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`} aria-label={`${t(capacity.role)} ${capacity.approved}/${capacity.required}`}>{capacity.role === 'host' ? 'H' : capacity.role === 'support' ? 'S' : 'T'} {capacity.approved}/{capacity.required}</span>)}</div></div>
      }
    },
    {
      header: t('status'),
      accessor: 'status',
      cell: (value) => {
        const status = String(value)
        return <Badge variant={statusVariants[status] || 'secondary'} className="capitalize">{translate(status === 'live' ? 'liveStatus' : status)}</Badge>
      }
    },
    {
      header: t('actions'),
      accessor: (row) => (
        <ActionBar
          iconOnly
          compact
          collapseAt="lg"
          className="flex-nowrap"
          actions={buildShiftActions(
            { canEdit, canDelete },
            {
              onView: () => setDetailShift(row),
              onEdit: canEdit ? () => handleEdit(row) : undefined,
              onDuplicate: canCreate ? () => handleDuplicate(row) : undefined,
              onDelete: canDelete ? () => void requestDelete([row.id]) : undefined,
            },
            {
              view: t('viewShiftDetail'),
              edit: t('edit'),
              duplicate: t('duplicate'),
              delete: t('delete'),
            },
            {
              view: <Eye />,
              edit: <Pencil />,
              duplicate: <Copy />,
              delete: <Trash2 />,
            }
          )}
        />
      )
    }
  ]

  if (invalidEntityFilter) return <div role="alert" className="space-y-3 rounded-lg border p-4" data-testid="shifts-invalid-entity-filter">
    <p>{language === 'vi' ? 'Bộ lọc thương hiệu, nền tảng hoặc chiến dịch trong URL không hợp lệ. Không hiển thị ca cho đến khi sửa bộ lọc.' : 'The brand, platform or campaign filter in the URL is invalid. No shifts are shown until it is corrected.'}</p>
    <Button type="button" variant="outline" onClick={() => updateFilters({ ...urlState, brandId: invalidEntities.brand ? '' : urlState.brandId, platformId: invalidEntities.platform ? '' : urlState.platformId, campaignId: invalidEntities.campaign ? '' : urlState.campaignId })}>
      {language === 'vi' ? 'Xóa bộ lọc không hợp lệ' : 'Clear invalid filters'}
    </Button>
  </div>
  if (loadError || list.error || registrationError) return <PageLoadError error={loadError || list.error || registrationError} onRetry={() => { setLoadError(null); void loadData() }} />
  if (!referenceKey || loading || list.refreshing || loadedReferenceKey !== referenceKey || (pageIds && !currentRegistrations)) return <ContentSkeleton />
  return (
    <>
      <V40PageHeader
        className="mb-3"
        title={translate('Shift Management')}
        subtitle={<span role={loading ? 'status' : undefined}>{loading ? t('loading') : `${list.total} ${t('totalShifts')} · Asia/Ho_Chi_Minh (ICT)`}</span>}
        actions={
          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <Link href="/resources" data-testid="shifts-studio-coordinator-link" className={buttonVariants({ variant: 'outline', size: 'sm', className: 'hidden sm:inline-flex' })}>
                {t('studioCoordinator')}
              </Link>
            )}
            {canImportExport && (
              <>
                <Button className="hidden sm:flex" size="sm" variant="outline" onClick={() => setIsImportExportOpen(true)} data-testid="import-export-btn">
                  <Upload className="h-4 w-4 mr-2" />
                  {t('importExport')}
                </Button>
                <MobileActionMenu
                  breakpoint="sm"
                  actions={[{ key: 'import', label: t('importExport'), icon: <Upload className="h-4 w-4" />, onClick: () => setIsImportExportOpen(true) }]}
                />
              </>
            )}
            {canCreate && (
              <Button size="sm" onClick={handleCreate} data-testid="add-shift-btn">
                <Plus className="h-4 w-4 mr-2" />
                <span>{t('addShift')}</span>
              </Button>
            )}
          </div>
        }
      />

      <V40ShiftMonitoringPanel
        shifts={sortedShifts}
        registrations={registrations}
        brands={brands}
        platforms={platforms}
        users={users}
        onSelectShift={setDetailShift}
        language={language}
      />

      {showBulkActions && selectedFilteredShifts.length > 0 && <p className="text-xs text-muted-foreground">{t('currentPage')} · {t('selectedCount',{count:selectedFilteredShifts.length})}</p>}
      {showBulkActions && selectedFilteredShifts.length > 0 && (
        <BulkActionsToolbar
          selectedCount={selectedFilteredShifts.length}
          totalFilteredCount={sortedShifts.length}
          onBulkDelete={() => void requestDelete(selectedFilteredShifts.map(s => s.id))}
          onDeselectAll={() => { setSelectedIds(new Set()); setShowBulkActions(false) }}
          shifts={selectedFilteredShifts}
          onUpdate={loadData}
          canDelete={canDelete}
          onBulkStatus={setPendingBulkStatus}
        />
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={language === 'vi' ? 'Kiểu hiển thị ca trực' : 'Shift display mode'} className="inline-flex rounded-md border bg-white p-0.5">
            <Button type="button" size="sm" variant={urlState.viewMode === 'table' ? 'default' : 'ghost'} aria-pressed={urlState.viewMode === 'table'} onClick={() => updateFilters({ ...urlState, viewMode: 'table' })}>
              <List className="mr-1.5 h-4 w-4" />{language === 'vi' ? 'Bảng' : 'Table'}
            </Button>
            <Button type="button" size="sm" variant={urlState.viewMode === 'cards' ? 'default' : 'ghost'} aria-pressed={urlState.viewMode === 'cards'} onClick={() => updateFilters({ ...urlState, viewMode: 'cards' })}>
              <LayoutGrid className="mr-1.5 h-4 w-4" />{language === 'vi' ? 'Thẻ' : 'Cards'}
            </Button>
          </div>
          <span className="hidden text-xs text-muted-foreground lg:inline">{language === 'vi' ? 'Xem lịch:' : 'Calendar:'}</span>
          {(['month', 'week', 'day', 'list'] as const).map(view => <Button key={view} type="button" size="sm" variant="outline" onClick={() => router.push(`/calendar?calendar_view=${view}`)}>
            {t(view)}
          </Button>)}
        </div>
        {urlState.viewMode === 'cards' && <span className="text-xs text-muted-foreground">{language === 'vi' ? 'Dùng chung bộ lọc và phân trang với bảng.' : 'Cards use the same filters and pagination as the table.'}</span>}
      </div>

      {/* DESKTOP VIEW: Data Table (UX-P1-02: Hidden on mobile < md) */}
      <div className={`${urlState.viewMode === 'table' ? 'hidden md:block' : 'hidden'} [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2 [&_table]:text-xs [&_tbody_tr]:h-[62px]`}>
        <DataTable
          data={sortedShifts}
          columns={columns}
          search={searchQuery}
          onSearch={handleSearchQueryChange}
          pagination={{ loading: loading || list.refreshing, page: list.page, pageSize: list.pageSize, total: list.total,
            onPageChange: value => { clearSelection(); list.setPage(value) },
            onPageSizeChange: value => { clearSelection(); list.setPageSize(value) } }}
          searchPlaceholder={t('search')}
          filterComponent={
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <ShiftDateFilter key={'desktop:' + dateFilterKey} state={urlState} onApply={updateFilters} t={t} />
              <ShiftEntityFilter label={t('brand')} name="brand" value={urlState.brandId} options={availableBrands} onChange={brandId => updateFilters({ ...urlState, brandId })} all={t('all')} unavailable={t('notUpdated')} />
              <ShiftEntityFilter label={t('platform')} name="platform" value={urlState.platformId} options={availablePlatforms} onChange={platformId => updateFilters({ ...urlState, platformId })} all={t('all')} unavailable={t('notUpdated')} />
              <ShiftEntityFilter label={t('campaign')} name="campaign" value={urlState.campaignId} options={availableCampaigns} onChange={campaignId => updateFilters({ ...urlState, campaignId })} all={t('all')} unavailable={t('notUpdated')} />
              <Button variant="outline" size="sm" onClick={resetEntities} disabled={!urlState.brandId && !urlState.platformId && !urlState.campaignId}>{resetEntityLabel}</Button>
              <label className="flex h-10 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-xs text-slate-600">
                <span>{t('status')}</span>
                <select
                  aria-label={t('status')}
                  data-testid="shifts-desktop-status-filter"
                  value={statusFilter}
                  onChange={event => handleStatusFilterChange(event.target.value as Shift['status'] | 'all')}
                  className="max-w-40 bg-transparent font-medium text-slate-800 outline-none"
                >
                  <option value="all">{t('all')}</option>
                  {statusValues.map(status => (
                    <option key={status} value={status}>
                      {translate(status === 'live' ? 'liveStatus' : status)}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                variant="outline"
                size="sm"
                onClick={() => updateFilters({ ...urlState, descending: !sortDescending })}
                aria-label={`${t('date')} ${sortDescending ? 'ascending' : 'descending'}`}
                data-testid="shifts-desktop-sort"
                title={`${t('date')} ${sortDescending ? 'ascending' : 'descending'}`}
              >
                <ArrowDownUp className="mr-1.5 h-4 w-4" />
                {t('date')} {sortDescending ? '↓' : '↑'}
              </Button>
            </div>
          }
          emptyMessage={loading ? t('loading') : t('noData')}
        />
      </div>

      {/* MOBILE VIEW: Compact Shift Cards with 10/20/50 pagination (UX-P1-02: 390px mobile scan) */}
      <div className={`${urlState.viewMode === 'cards' ? 'block' : 'block md:hidden'} space-y-3`} data-testid="shifts-mobile-container">
        {/* Mobile Search & Filter Toolbar */}
        <div className={`${urlState.viewMode === 'cards' ? '' : 'md:hidden'} flex flex-col gap-2 bg-white p-2.5 rounded-lg border border-slate-200 shadow-xs`}>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              type="text"
              placeholder={t('search')}
              value={searchQuery}
              onChange={e => handleSearchQueryChange(e.target.value)}
              className="pl-8 h-9 text-xs"
              data-testid="shifts-mobile-search"
            />
          </div>
          <div className="grid min-w-0 grid-cols-2 gap-2">
            <ShiftDateFilter key={'mobile:' + dateFilterKey} state={urlState} onApply={updateFilters} t={t} mobile />
            <ShiftEntityFilter mobile label={t('brand')} name="brand" value={urlState.brandId} options={availableBrands} onChange={brandId => updateFilters({ ...urlState, brandId })} all={t('all')} unavailable={t('notUpdated')} />
            <ShiftEntityFilter mobile label={t('platform')} name="platform" value={urlState.platformId} options={availablePlatforms} onChange={platformId => updateFilters({ ...urlState, platformId })} all={t('all')} unavailable={t('notUpdated')} />
            <ShiftEntityFilter mobile label={t('campaign')} name="campaign" value={urlState.campaignId} options={availableCampaigns} onChange={campaignId => updateFilters({ ...urlState, campaignId })} all={t('all')} unavailable={t('notUpdated')} />
            <Button variant="outline" size="sm" className="col-span-2 min-h-11" onClick={resetEntities} disabled={!urlState.brandId && !urlState.platformId && !urlState.campaignId}>{resetEntityLabel}</Button>
            <select
              aria-label={t('status')}
              value={statusFilter}
              onChange={event => handleStatusFilterChange(event.target.value as Shift['status'] | 'all')}
              className="h-11 min-w-0 w-full rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 outline-none"
              data-testid="shifts-mobile-status-filter"
            >
              <option value="all">{t('all')}</option>
              {statusValues.map(status => (
                <option key={status} value={status}>
                  {translate(status === 'live' ? 'liveStatus' : status)}
                </option>
              ))}
            </select>
            <Button
              variant="outline"
              size="sm"
              className="col-span-2 min-h-11 w-full px-2.5 text-xs"
              onClick={() => updateFilters({ ...urlState, descending: !sortDescending })}
              aria-label={`${t('date')} ${sortDescending ? 'ascending' : 'descending'}`}
              data-testid="shifts-mobile-sort"
            >
              <ArrowDownUp className="mr-1 h-3.5 w-3.5" />
              {t('date')} {sortDescending ? '↓' : '↑'}
            </Button>
          </div>
        </div>

        {/* Compact Cards List */}
        {mobilePaginatedShifts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-muted-foreground" data-testid="shifts-mobile-empty-state">
            {loading ? t('loading') : t('noData')}
          </div>
        ) : (
          <div className={urlState.viewMode === 'cards' ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'space-y-2'}>
            {mobilePaginatedShifts.map(shift => {
              const capacities = getShiftRoleCapacities(shift, registrations)
              const brand = getBrandName(shift.brand_id)
              const platform = getPlatformName(shift.platform_id)
              const campaign = getCampaignName(shift.campaign_id)

              return (
                <div
                  key={shift.id}
                  className="rounded-lg border border-slate-200 bg-white p-3 shadow-xs space-y-2.5 transition-colors hover:border-slate-300"
                  style={shiftBrandStyle(shift.brand_id, brands.find(b => b.id === shift.brand_id))} data-shift-brand={shift.brand_id}
                  data-testid={`shift-mobile-card-${shift.id}`}
                >
                  {/* Top Line: Brand, Platform, Studio & Status Badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap"><ShiftBrandLogo brandId={shift.brand_id} brand={brands.find(b => b.id === shift.brand_id)} size={24} />
                        <span className="font-semibold text-sm text-slate-900 truncate">
                          {brand}
                        </span>
                        <span className="text-slate-400 text-xs">•</span>
                        <span className="text-xs font-medium text-slate-600 truncate">
                          {platform}
                        </span>
                        {shift.studio && (
                          <span className="text-[10px] text-muted-foreground bg-slate-100 rounded px-1 py-0.5">
                            {shift.studio}
                          </span>
                        )}
                      </div>
                      {shift.title && (
                        <button type="button" className="block max-w-full text-xs text-slate-500 hover:text-blue-700 truncate mt-0.5 font-normal text-left" onClick={() => setDetailShift(shift)}>{shift.title}</button>
                      )}
                    </div>
                    <Badge variant={statusVariants[shift.status] || 'secondary'} className="capitalize shrink-0 text-[11px] font-medium">
                      {translate(shift.status === 'live' ? 'liveStatus' : shift.status)}
                    </Badge>
                  </div>

                  {/* Middle Line: Date, Time & Campaign */}
                  {shiftSourceWarning(shift, language) && <p className="text-xs font-medium text-amber-800 dark:text-amber-300">{shiftSourceWarning(shift, language)}</p>}
                  <div className="flex items-center justify-between text-xs text-slate-600 gap-2 pt-1 border-t border-slate-100">
                    <div className="flex items-center gap-1.5 font-medium text-slate-800">
                      <span>{shift.date}</span>
                      <span className="text-slate-400">•</span>
                      <span>{formatShiftTimeRange(shift)}</span>
                    </div>
                    {campaign && (
                      <span className="text-[11px] text-muted-foreground truncate max-w-[120px]" title={campaign}>
                        {campaign}
                      </span>
                    )}
                  </div>

                  {/* Bottom Line: Occupancy Chips & Quick View Drilldown */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    {/* Staffing Occupancy Chips */}
                    <div className="flex flex-wrap items-center gap-1" aria-label={t('staffing')}>
                      {capacities.map(cap => (
                        <span
                          key={cap.role}
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            cap.remaining > 0
                              ? 'bg-amber-50 text-amber-800 border border-amber-200/60'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200/60'
                          }`}
                          title={`${t(cap.role)} ${cap.approved}/${cap.required}`}
                        >
                          {cap.role === 'host' ? 'H' : cap.role === 'support' ? 'S' : 'T'} {cap.approved}/{cap.required}
                        </span>
                      ))}
                    </div>

                    {/* View Action / Drilldown */}
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-xs font-medium"
                        onClick={() => setDetailShift(shift)}
                        data-testid={`view-shift-mobile-${shift.id}`}
                      >
                        <Eye className="h-3.5 w-3.5 mr-1" />
                        {t('viewShiftDetail')}
                      </Button>
                      {canEdit && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          onClick={() => handleEdit(shift)}
                          aria-label={t('edit')}
                        >
                          <Pencil className="h-3.5 w-3.5 text-slate-600" />
                        </Button>
                      )}
                      {canDelete && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 text-red-600 hover:text-red-700"
                          onClick={() => void requestDelete([shift.id])}
                          aria-label={t('delete')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {/* Mobile controls use the same bounded server page as the desktop table. */}
        {list.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 px-1 text-xs text-slate-600" data-testid="shifts-mobile-pagination">
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground">{t('show')}:</span>
              <Select
                value={String(list.pageSize)}
                onValueChange={val => { clearSelection(); list.setPageSize(Number(val)) }}
              >
                <SelectTrigger className="h-8 w-16 text-xs px-2" aria-label="Mobile page size">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10">10</SelectItem>
                  <SelectItem value="20">20</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-muted-foreground">
                {mobileStartIndex}–{mobileEndIndex} / {list.total}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 min-h-[32px] min-w-[32px]"
                  disabled={safeMobilePage <= 1}
                  onClick={() => { clearSelection(); list.setPage(safeMobilePage - 1) }}
                  aria-label={t('previousPage')}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8 min-h-[32px] min-w-[32px]"
                  disabled={safeMobilePage >= mobileTotalPages}
                  onClick={() => { clearSelection(); list.setPage(safeMobilePage + 1) }}
                  aria-label={t('nextPage')}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      <ShiftFormDialog
        open={isFormOpen}
        onOpenChange={(open) => {
          setIsFormOpen(open)
          if (!open) {
            setEditingShift(null)
            setReopenDetailAfterEdit(false)
            if (editReturnTo) {
              const destination = editReturnTo
              setEditReturnTo(null)
              router.push(destination)
            }
          }
        }}
        shift={editingShift}
        duplicateFrom={duplicateShift}
        brands={brands}
        platforms={platforms}
        campaigns={campaigns}
        users={users}
        registrations={registrations}
        templates={templates}
        onSuccess={async (updatedShift) => {
          await loadData()
          setIsFormOpen(false)
          setEditingShift(null)
          if (reopenDetailAfterEdit && updatedShift) setDetailShift({ ...updatedShift })
          setReopenDetailAfterEdit(false)
          if (editReturnTo) {
            const destination = editReturnTo
            setEditReturnTo(null)
            router.push(destination)
          }
        }}
      />

      {detailShift && (
        <ShiftDetailModal
          open
          onOpenChange={(open) => { if (!open) setDetailShift(null) }}
          shift={detailShift}
          brands={brands}
          platforms={platforms}
          campaigns={campaigns}
          users={users}
          onUpdate={() => {
            void (async () => {
              await loadData()
              const refreshed = await shiftService.getById(detailShift.id)
              if (refreshed) setDetailShift({ ...refreshed })
            })()
          }}
          onEdit={editFromDetail}
          onDelete={() => {
            setDetailShift(null)
            void loadData()
          }}
        />
      )}

      {canImportExport && (
        <ImportExportDialog
          exportFilters={listFilters}
          totalCount={list.total}
          open={isImportExportOpen}
          onOpenChange={setIsImportExportOpen}
          shifts={shifts}
          brands={brands}
          platforms={platforms}
          campaigns={campaigns}
          users={users}
          onSuccess={loadData}
        />
      )}

      <LifecycleActionDialog
        open={!!deleteId}
        onOpenChange={(open) => { if (!open) { setDeleteId(null); setDeleteIds([]); setDeleteImpact(null) } }}
        title={deleteImpact?.action === 'delete' ? 'Delete shift' : 'Cancel and archive shift'}
        impact={deleteImpact}
        confirmText={deleteImpact?.action === 'delete' ? 'Delete' : 'Cancel shift'}
        onConfirm={handleDelete}
      />

      {pendingBulkStatus && (
        <Dialog open onOpenChange={open => { if (!open) setPendingBulkStatus(null) }}>
          <DialogContent size="sm" data-testid="confirm-bulk-status-dialog">
            <DialogHeader>
              <DialogTitle>{t('confirmBulkStatusTitle')}</DialogTitle>
              <DialogDescription>
                {t('confirmBulkStatusMessage', {
                  count: selectedFilteredShifts.length,
                  status: pendingBulkStatus === 'scheduled' ? t('scheduled') : t('completed'),
                })}
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-36 overflow-y-auto rounded border border-slate-100 bg-slate-50 p-2 my-2 text-xs text-slate-600" data-testid="bulk-affected-shifts-list">
              <span className="font-semibold block mb-1 text-slate-700">
                {t('affectedShifts', { count: selectedFilteredShifts.length }) || `Affected shifts (${selectedFilteredShifts.length}):`}
              </span>
              <ul className="list-disc pl-4 space-y-0.5" data-testid="bulk-affected-ids">
                {selectedFilteredShifts.map(s => (
                  <li key={s.id} className="truncate" data-testid={`bulk-affected-item-${s.id}`}>
                    <span className="font-mono text-[11px] text-slate-500">{s.id.slice(0, 8)}:</span> {s.title || s.id}
                  </li>
                ))}
              </ul>
            </div>
            <DialogFooter className="flex justify-end gap-2 mt-4">
              <Button
                variant="outline"
                size="sm"
                data-testid="cancel-bulk-status-btn"
                disabled={isBulkUpdating}
                onClick={() => setPendingBulkStatus(null)}
              >
                {t('cancel')}
              </Button>
              <Button
                size="sm"
                data-testid="confirm-bulk-status-btn"
                disabled={isBulkUpdating || selectedFilteredShifts.length === 0 || loading}
                onClick={async () => {
                  setIsBulkUpdating(true)
                  try {
                    const result = await shiftService.bulkUpdateStatus(selectedFilteredShifts, pendingBulkStatus)
                    await loadData()
                    if (result.failed === 0) {
                      toast({ title: 'Success', description: `Updated ${result.succeeded} shifts`, variant: 'success' })
                      setSelectedIds(new Set())
                      setShowBulkActions(false)
                      return
                    }
                    const conflicts = result.outcomes.filter(outcome => !outcome.success && outcome.error_message?.includes('STALE_WRITE')).length
                    toast({
                      title: result.succeeded > 0 ? 'Partial update' : 'Action failed',
                      description: `Updated ${result.succeeded} of ${selectedFilteredShifts.length} shifts. ${result.failed} failed${conflicts > 0 ? ` (${conflicts} version conflict)` : ''}: ${result.outcomes.filter(outcome => !outcome.success).map(outcome => outcome.shift_title || outcome.shift_id).join(', ')}`,
                      variant: 'destructive',
                    })
                  } finally {
                    setIsBulkUpdating(false)
                    setPendingBulkStatus(null)
                  }
                }}
              >
                {isBulkUpdating ? '...' : t('confirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

    </>
  )
}
