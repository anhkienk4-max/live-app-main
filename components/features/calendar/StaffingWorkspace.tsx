'use client'

import { ShiftBrandLogo, shiftBrandStyle } from '@/components/features/brands/BrandLogo'
import { useRouter } from 'next/navigation'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useRequestSequence } from '@/lib/hooks/useRequestSequence'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { operationalReferenceIdentity } from '@/lib/services/operationalReferences'
import { useListPagination } from '@/lib/hooks/useListPagination'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { AlertTriangle, Calendar, Download, Eye, Filter, LayoutGrid, RefreshCw, Search, Table as TableIcon, Users, UserCheck, X } from 'lucide-react'
import { V40KpiCard, V40Panel } from '@/components/ui/v40/V40Primitives'
import { BulkStaffingApprovalDialog } from './BulkStaffingApprovalDialog'
import { safeSpreadsheetValue } from '@/lib/utils/calendarExport'
import { withReturnTo } from '@/lib/utils/returnContext'
import { brandService, campaignService, platformService, shiftService, userService, getShiftRoleCapacities } from '@/lib/services/dataService'
import type { Brand, Campaign, Platform, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { useTranslation } from '@/lib/i18n'
import { formatShiftTimeRange, businessLocalDate } from '@/lib/utils/shiftUtils'
import { resolveStaffingLabelsForRole } from '@/lib/utils/staffingResolver'
import { ShiftDetailModal } from '@/components/features/shifts/ShiftDetailModal'
import { StaffingActionPanel } from '@/components/features/calendar/StaffingActionPanel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MultiSelectFilter } from '@/components/ui/multi-select-filter'
import { HistoryPagination } from '@/components/ui/history-pagination'
import { PageLoadError } from '@/components/ui/page-load-error'

export type TimelineScope = 'upcoming' | 'history' | 'all'

export function StaffingShiftSummary({ shift, registrations }: { shift: Shift; registrations: ShiftRegistration[] }) {
  const { t } = useTranslation()
  return (
    <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3 text-xs">
      {getShiftRoleCapacities(shift, registrations).map(capacity => (
        <span
          key={capacity.role}
          className={`rounded border px-2 py-1 ${
            capacity.remaining ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-slate-50 text-slate-700'
          }`}
        >
          {t(capacity.role)}: {capacity.approved}/{capacity.required}
          {capacity.remaining > 0 && ` · Thiếu: ${capacity.remaining}`}
        </span>
      ))}
    </div>
  )
}

export function StaffingWorkspace() {
  const router = useRouter()
  const { t, translate, language } = useTranslation()
  const [data, setData] = useState<{
    shifts: Shift[]
    registrations: ShiftRegistration[]
    users: User[]
    brands: Brand[]
    platforms: Platform[]
    campaigns: Campaign[]
  }>({ shifts: [], registrations: [], users: [], brands: [], platforms: [], campaigns: [] })
  const [loading, setLoading] = useState(true)
  const [pageError, setPageError] = useState<unknown>(null)
  const [referenceError, setReferenceError] = useState<unknown>(null)
  const error = referenceError || pageError
  const [query, setQuery] = useState('')
  const [date, setDate] = useState('')
  const [timelineScope, setTimelineScope] = useState<TimelineScope>('upcoming')
  const [filters, setFilters] = useState({
    brandIds: [] as string[],
    platformIds: [] as string[],
    campaignIds: [] as string[],
    roles: [] as string[],
    statuses: [] as string[],
    assignedStaffIds: [] as string[],
  })
  const [gapsOnly, setGapsOnly] = useState(false)
  const [draftFilters, setDraftFilters] = useState(filters)
  const [draftDate, setDraftDate] = useState(date)
  const [draftGapsOnly, setDraftGapsOnly] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [viewMode, setViewMode] = useState<'table' | 'card' | 'matrix' | 'alerts'>('table')
  const [selectedShiftIds, setSelectedShiftIds] = useState<Set<string>>(new Set())
  const [showBulkApproval, setShowBulkApproval] = useState(false)
  const { currentUser } = useCurrentUser()

  const handleExportCsv = () => {
    const headers = ['Mã ca', 'Ngày', 'Khung giờ', 'Tên ca', 'Thương hiệu', 'Nền tảng', 'Studio', 'Phiên ca', 'Host cần/duyệt', 'Support cần/duyệt', 'Tech cần/duyệt', 'Tổng thiếu', 'Trạng thái']
    const csvRows = [headers.join(',')]
    visible.forEach(shift => {
      const caps = getShiftRoleCapacities(shift, data.registrations)
      const hostCap = caps.find(c => c.role === 'host')
      const suppCap = caps.find(c => c.role === 'support')
      const techCap = caps.find(c => c.role === 'technical')
      const missing = caps.reduce((sum, c) => sum + c.remaining, 0)
      const bName = data.brands.find(b => b.id === shift.brand_id)?.name || ''
      const pName = data.platforms.find(p => p.id === shift.platform_id)?.name || ''
      const segmentsStr = shift.staffing_segments?.map(s => `K0${s.segment_index}:${s.start_time}-${s.end_time}`).join('; ') || ''
      const escape = (val: string | number | null | undefined) => {
        const sanitized = safeSpreadsheetValue(val ?? '')
        const str = sanitized === null || sanitized === undefined ? '' : String(sanitized)
        return `"${str.replace(/"/g, '""')}"`
      }
      csvRows.push([
        escape(shift.id),
        escape(shift.date),
        escape(formatShiftTimeRange(shift)),
        escape(shift.title || shift.id),
        escape(bName),
        escape(pName),
        escape(shift.studio || ''),
        escape(segmentsStr),
        escape(`${hostCap?.approved ?? 0}/${hostCap?.required ?? 0}`),
        escape(`${suppCap?.approved ?? 0}/${suppCap?.required ?? 0}`),
        escape(`${techCap?.approved ?? 0}/${techCap?.required ?? 0}`),
        escape(missing),
        escape(shift.status)
      ].join(','))
    })
    const blob = new Blob(['\uFEFF' + csvRows.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `staffing_export_${businessLocalDate()}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const toggleSelectShift = (shiftId: string) => {
    setSelectedShiftIds(prev => {
      const next = new Set(prev)
      if (next.has(shiftId)) next.delete(shiftId)
      else next.add(shiftId)
      return next
    })
  }

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedShiftIds(prev => {
        const next = new Set(prev)
        visible.forEach(s => next.delete(s.id))
        return next
      })
    } else {
      setSelectedShiftIds(prev => {
        const next = new Set(prev)
        visible.forEach(s => next.add(s.id))
        return next
      })
    }
  }

  const pagination = useListPagination('staffing', 20)
  const { page, pageSize, setPage, setPageSize, navigate } = pagination

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (new URLSearchParams(window.location.search).get('gap') !== 'missing') return
      setGapsOnly(true)
      setDraftGapsOnly(true)
      navigate({ staffing_page: null }, true)
    })
    return () => cancelAnimationFrame(frame)
  }, [navigate])

  const [total, setTotal] = useState(0)
  const { next, isCurrent, invalidate } = useRequestSequence()
  const identity = currentUser ? operationalReferenceIdentity(currentUser) : ''
  const [loadedIdentity, setLoadedIdentity] = useState('')
  const [loadedQueryKey, setLoadedQueryKey] = useState('')
  const [referenceIdentity, setReferenceIdentity] = useState('')
  const [referenceReload, setReferenceReload] = useState(0)

  const activeFilterCount =
    Object.values(filters).reduce((sum, value) => sum + value.length, 0) +
    Number(Boolean(date)) +
    Number(gapsOnly)

  const openFilters = () => {
    setDraftFilters({
      brandIds: [...filters.brandIds],
      platformIds: [...filters.platformIds],
      campaignIds: [...filters.campaignIds],
      roles: [...filters.roles],
      statuses: [...filters.statuses],
      assignedStaffIds: [...filters.assignedStaffIds],
    })
    setDraftDate(date)
    setDraftGapsOnly(gapsOnly)
    setShowFilters(!showFilters)
  }

  const applyFilters = () => {
    setFilters(draftFilters)
    setDate(draftDate)
    setGapsOnly(draftGapsOnly)
    navigate({ staffing_page: null, gap: draftGapsOnly ? 'missing' : null }, true)
    setShowFilters(false)
  }

  const clearFilters = () => {
    const reset = {
      brandIds: [],
      platformIds: [],
      campaignIds: [],
      roles: [],
      statuses: [],
      assignedStaffIds: [],
    }
    setFilters(reset)
    setDraftFilters(reset)
    setDate('')
    setDraftDate('')
    setGapsOnly(false)
    setDraftGapsOnly(false)
    setQuery('')
    navigate({ staffing_page: null, gap: null }, true)
    setShowFilters(false)
  }

  const todayStr = useMemo(() => businessLocalDate(), [])
  const fromDate = date || (timelineScope === 'upcoming' ? todayStr : undefined)
  const toDate = date || (timelineScope === 'history' ? todayStr : undefined)
  const descending = timelineScope === 'history'

  const encodedFilters = JSON.stringify({
    search: query,
    from: fromDate,
    to: toDate,
    descending,
    brandIds: filters.brandIds,
    platformIds: filters.platformIds,
    campaignIds: filters.campaignIds,
    assignedUserIds: filters.assignedStaffIds.length > 0 ? filters.assignedStaffIds : undefined,
    operationalRoles: filters.roles,
    statuses: filters.statuses,
    staffingStates: gapsOnly ? ['missing_staff'] : [],
  })

  const queryKey = JSON.stringify([identity, page, pageSize, encodedFilters])

  const loadReferences = useCallback(async (signal: AbortSignal) => {
    const [users, brands, platforms, campaigns] = await withReadDeadline(() => Promise.all([
      userService.getAll(),
      brandService.getAll(),
      platformService.getAll(),
      campaignService.getAll(),
    ]), 30_000, signal)
    return { users, brands, platforms, campaigns }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const frame = requestAnimationFrame(() => {
      if (identity) {
        setReferenceError(null)
        void loadReferences(controller.signal)
          .then(reference => {
            if (active) {
              setData(prev => ({ ...prev, ...reference }))
              setReferenceIdentity(identity)
            }
          })
          .catch(err => {
            if (active) {
              setReferenceIdentity(identity)
              setReferenceError(err)
            }
          })
      }
    })
    return () => {
      active = false
      controller.abort()
      cancelAnimationFrame(frame)
    }
  }, [identity, loadReferences, referenceReload])

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!identity || signal?.aborted) return
    const request = next()
    setLoading(true)
    setPageError(null)
    try {
      const result = await shiftService.getCalendarPage({ page, pageSize, filters: JSON.parse(encodedFilters) }, signal)
      if (!isCurrent(request) || signal?.aborted) return
      setLoadedIdentity(identity)
      setLoadedQueryKey(queryKey)
      setData(prev => ({ ...prev, shifts: result.items, registrations: result.registrations }))
      setTotal(result.total)
      if (result.page !== page) navigate({ staffing_page: String(result.page) }, true)
    } catch (failure) {
      if (isCurrent(request) && !signal?.aborted) {
        setLoadedIdentity(identity)
        setLoadedQueryKey(queryKey)
        setPageError(failure)
      }
    } finally {
      if (isCurrent(request)) setLoading(false)
    }
  }, [encodedFilters, navigate, page, pageSize, identity, next, isCurrent, queryKey, setLoadedIdentity, setLoadedQueryKey])

  useShiftChangeRefresh(load)

  useEffect(() => {
    const controller = new AbortController()
    const frame = requestAnimationFrame(() => void load(controller.signal))
    return () => {
      controller.abort()
      cancelAnimationFrame(frame)
      invalidate()
    }
  }, [load, invalidate])

  // Strict Chronological Ordering
  // upcoming: date >= today, closest first (ascending)
  // history: date < today, newest first (descending)
  // all: ascending
  const sortedShifts = useMemo(() => {
    return [...data.shifts].sort((a, b) => {
      const keyA = (a.date || '') + ' ' + (a.start_time || '')
      const keyB = (b.date || '') + ' ' + (b.start_time || '')
      if (timelineScope === 'history') {
        return keyB.localeCompare(keyA)
      }
      return keyA.localeCompare(keyB)
    })
  }, [data.shifts, timelineScope])

  const visible = sortedShifts
  const gapShiftCount = data.shifts.filter(shift =>
    getShiftRoleCapacities(shift, data.registrations).some(capacity => capacity.remaining > 0),
  ).length
  const pendingRegistrationCount = data.shifts.reduce(
    (sum, shift) =>
      sum +
      getShiftRoleCapacities(shift, data.registrations).reduce((n, c) => n + c.pending, 0),
    0,
  )
  const fullyStaffedCount = data.shifts.filter(shift => {
    const capacities = getShiftRoleCapacities(shift, data.registrations).filter(capacity => capacity.required > 0)
    return capacities.length > 0 && capacities.every(capacity => capacity.remaining === 0)
  }).length

  const allVisibleSelected = visible.length > 0 && visible.every(s => selectedShiftIds.has(s.id))
  // Keep selectedId stable across filter and page changes
  const selected = sortedShifts.find(shift => shift.id === selectedId) ?? sortedShifts[0]

  const handleScopeChange = (nextScope: TimelineScope) => {
    setTimelineScope(nextScope)
    setPage(1)
    navigate({ staffing_page: null }, true)
  }

  if (error && identity === loadedIdentity && loadedQueryKey === queryKey && identity === referenceIdentity)
    return (
      <div data-route-readiness="error">
        <PageLoadError
          error={error}
          onRetry={() => {
            setPageError(null)
            setReferenceError(null)
            setLoading(true)
            setLoadedIdentity('')
            setReferenceIdentity('')
            setReferenceReload(value => value + 1)
            void load()
          }}
        />
      </div>
    )

  if (loading || !identity || identity !== loadedIdentity || loadedQueryKey !== queryKey || identity !== referenceIdentity)
    return (
      <p className="p-8 text-center" data-route-readiness="pending">
        {t('loading')}
      </p>
    )

  return (
    <div className="min-w-0 space-y-4" data-testid="staffing-production-workspace" data-route-readiness="ready">
      {/* Scope Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-2">
        <div className="flex items-center gap-1 rounded-lg border bg-muted/40 p-1 text-xs">
          <button
            type="button"
            onClick={() => handleScopeChange('upcoming')}
            aria-pressed={timelineScope === 'upcoming'}
            data-testid="staffing-scope-upcoming"
            className={`rounded-md px-3 py-1.5 font-medium transition-all ${
              timelineScope === 'upcoming'
                ? 'bg-white text-foreground shadow-2xs font-semibold'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Ca sắp tới (Gần nhất trước)
          </button>
          <button
            type="button"
            onClick={() => handleScopeChange('history')}
            aria-pressed={timelineScope === 'history'}
            data-testid="staffing-scope-history"
            className={`rounded-md px-3 py-1.5 font-medium transition-all ${
              timelineScope === 'history'
                ? 'bg-white text-foreground shadow-2xs font-semibold'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Lịch sử ca (Mới nhất trước)
          </button>
          <button
            type="button"
            onClick={() => handleScopeChange('all')}
            aria-pressed={timelineScope === 'all'}
            data-testid="staffing-scope-all"
            className={`rounded-md px-3 py-1.5 font-medium transition-all ${
              timelineScope === 'all'
                ? 'bg-white text-foreground shadow-2xs font-semibold'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Tất cả ca
          </button>
        </div>
        <span className="text-xs text-muted-foreground">
          {timelineScope === 'upcoming' ? 'Hiển thị ca từ hôm nay trở đi' : timelineScope === 'history' ? 'Hiển thị ca đã diễn ra' : 'Toàn bộ ca vận hành'}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9 text-xs sm:text-sm"
              aria-label="Tìm ca điều phối"
              placeholder="Tìm theo tên ca, thương hiệu..."
              value={query}
              onChange={event => {
                setQuery(event.target.value)
                setPage(1)
              }}
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant={showFilters ? 'secondary' : 'outline'}
            aria-expanded={showFilters}
            aria-controls="staffing-filter-panel"
            data-testid="staffing-filter-toggle"
            onClick={openFilters}
          >
            <Filter className="mr-1.5 h-3.5 w-3.5" /> Bộ lọc{activeFilterCount > 0 ? ' (' + activeFilterCount + ')' : ''}
          </Button>
          {activeFilterCount > 0 && (
            <Button type="button" size="sm" variant="ghost" data-testid="staffing-clear-filters" onClick={clearFilters}>
              <X className="mr-1 h-3.5 w-3.5" />Xóa lọc
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => void load()} aria-label={t('refresh')}>
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentUser && (currentUser.system_permission === 'admin' || currentUser.system_permission === 'leader') && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowBulkApproval(true)}
              className="border-indigo-200 bg-indigo-50/50 text-indigo-700 hover:bg-indigo-100/60"
              data-testid="staffing-bulk-approve"
            >
              <UserCheck className="mr-1.5 h-3.5 w-3.5" />
              <span>Duyệt nhanh ({selectedShiftIds.size > 0 ? selectedShiftIds.size : 'Tất cả'})</span>
            </Button>
          )}

          {/* View Mode Toggle */}
          <div className="flex items-center rounded-lg border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-pressed={viewMode === 'table'}
              className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-all ${
                viewMode === 'table' ? 'bg-white text-foreground shadow-2xs font-semibold' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Bảng</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('card')}
              aria-pressed={viewMode === 'card'}
              className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-all ${
                viewMode === 'card' ? 'bg-white text-foreground shadow-2xs font-semibold' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Thẻ</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('matrix')}
              aria-pressed={viewMode === 'matrix'}
              data-testid="staffing-view-matrix"
              className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-all ${
                viewMode === 'matrix' ? 'bg-white text-foreground shadow-2xs font-semibold' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Ma trận</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('alerts')}
              aria-pressed={viewMode === 'alerts'}
              data-testid="staffing-view-alerts"
              className={`flex items-center gap-1 rounded px-2 py-1 font-medium transition-all ${
                viewMode === 'alerts' ? 'bg-white text-foreground shadow-2xs font-semibold' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Cảnh báo</span>
            </button>
          </div>

          {/* Export CSV */}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleExportCsv}
            className="flex items-center gap-1 text-xs"
            data-testid="staffing-export-csv"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Xuất CSV</span>
          </Button>
        </div>
      </div>

      {/* V40 Staffing summary KPI strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" aria-label="Tổng quan định biên của trang hiện tại">
        <V40KpiCard item={{ id: 'total', label: t('totalShifts'), value: total, caption: language === 'vi' ? 'Tổng ca trong phạm vi' : 'Total in scope', icon: <Calendar className="h-4 w-4" />, iconTone: 'blue' }} />
        <button
          type="button"
          data-testid="staffing-open-gaps"
          aria-pressed={gapsOnly}
          onClick={() => {
            setGapsOnly(true)
            setDraftGapsOnly(true)
            setPage(1)
            navigate({ staffing_page: null, gap: 'missing' }, true)
            setShowFilters(false)
          }}
          className={`v40-card flex flex-col justify-between p-3 text-left transition-colors hover:border-[#f59e0b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            gapsOnly ? 'border-[#f59e0b] bg-amber-50/60' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium text-[#92400e]">{t('staffingGapsOnly')}</span>
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] bg-amber-100 text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-1.5 text-[22px] font-bold tracking-tight text-[#0f172a] tnum">{gapShiftCount}</div>
          <div className="mt-0.5 text-[11px] font-medium text-[#b45309]">Lọc ca thiếu nhân sự →</div>
        </button>
        <V40KpiCard item={{ id: 'pending', label: t('pending'), value: pendingRegistrationCount, caption: language === 'vi' ? 'Đơn chờ duyệt' : 'Pending approvals', icon: <UserCheck className="h-4 w-4" />, iconTone: 'amber' }} />
        <V40KpiCard item={{ id: 'full', label: t('fullyStaffed'), value: fullyStaffedCount, caption: language === 'vi' ? 'Ca đủ người' : 'Ready shifts', icon: <Users className="h-4 w-4" />, iconTone: 'green' }} />
      </div>

      {/* Advanced Filter Drawer */}
      {showFilters && (
        <div className="rounded-xl border border-border/80 bg-card p-4 shadow-lg animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex items-center justify-between border-b pb-2 mb-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5" /> Bộ lọc nâng cao ca điều phối
            </h3>
            <Button type="button" size="sm" variant="ghost" onClick={() => setShowFilters(false)} className="h-7 w-7 p-0">
              <X className="h-4 w-4" />
            </Button>
          </div>
          <section id="staffing-filter-panel" data-testid="staffing-filter-panel" className="space-y-3" aria-label="Bộ lọc ca điều phối">
            <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <div>
                <label htmlFor="staffing-filter-date" className="mb-1 block text-xs font-medium text-muted-foreground">
                  {t('date')}
                </label>
                <Input
                  id="staffing-filter-date"
                  type="date"
                  className="h-8 text-xs"
                  value={draftDate}
                  onChange={event => setDraftDate(event.target.value)}
                />
              </div>
              <MultiSelectFilter
                label={t('brand')}
                value={draftFilters.brandIds}
                options={data.brands.map(item => ({ value: item.id, label: item.name }))}
                onChange={brandIds => setDraftFilters({ ...draftFilters, brandIds })}
              />
              <MultiSelectFilter
                label={t('platform')}
                value={draftFilters.platformIds}
                options={data.platforms.map(item => ({ value: item.id, label: item.name }))}
                onChange={platformIds => setDraftFilters({ ...draftFilters, platformIds })}
              />
              <MultiSelectFilter
                label={t('campaign')}
                value={draftFilters.campaignIds}
                options={data.campaigns.map(item => ({ value: item.id, label: item.name }))}
                onChange={campaignIds => setDraftFilters({ ...draftFilters, campaignIds })}
              />
              <MultiSelectFilter
                label={t('role')}
                value={draftFilters.roles}
                options={(['host', 'support', 'technical'] as const).map(role => ({ value: role, label: t(role) }))}
                onChange={roles => setDraftFilters({ ...draftFilters, roles })}
              />
              <MultiSelectFilter
                label={t('status')}
                value={draftFilters.statuses}
                options={(['scheduled', 'preparing', 'live', 'paused', 'completed', 'cancelled'] as const).map(status => ({
                  value: status,
                  label: t(status === 'live' ? 'liveStatus' : status),
                }))}
                onChange={statuses => setDraftFilters({ ...draftFilters, statuses })}
              />
              <MultiSelectFilter
                label={language === 'vi' ? 'Nhân sự đã phân công' : 'Assigned Staff'}
                value={draftFilters.assignedStaffIds}
                options={data.users.filter(u => u.status === 'active').map(u => ({ value: u.id, label: u.full_name }))}
                onChange={assignedStaffIds => setDraftFilters({ ...draftFilters, assignedStaffIds })}
              />
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={draftGapsOnly}
                onChange={event => setDraftGapsOnly(event.target.checked)}
                className="rounded border-slate-300"
              />
              {t('staffingGapsOnly')} (Chỉ hiện ca thiếu nhân sự)
            </label>
            <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
              <Button type="button" size="sm" variant="ghost" onClick={clearFilters}>
                Xóa tất cả
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setShowFilters(false)}>
                Đóng
              </Button>
              <Button type="button" size="sm" data-testid="staffing-apply-filters" onClick={applyFilters}>
                Áp dụng bộ lọc
              </Button>
            </div>
          </section>
        </div>
      )}

      {/* Master/Detail Split Layout */}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2.4fr)_minmax(320px,1fr)]">
        <section className="min-w-0 overflow-hidden rounded-lg border bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold">{t('staffing')}</h2>
              <span className="text-xs text-slate-500">
                {visible.length} / {total} {t('totalShifts')}
              </span>
            </div>
            {selectedShiftIds.size > 0 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-medium text-blue-700">
                  Đã chọn {selectedShiftIds.size} ca ({visible.filter(s => selectedShiftIds.has(s.id)).length}/{visible.length} trên trang này)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  onClick={() => setShowBulkApproval(true)}
                  className="h-7 text-xs"
                  data-testid="staffing-bulk-approve-btn"
                >
                  <UserCheck className="mr-1 h-3.5 w-3.5" />
                  Duyệt đăng ký ca đã chọn
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedShiftIds(new Set())}
                  className="h-7 text-xs"
                >
                  Bỏ chọn
                </Button>
              </div>
            )}
          </div>

          {viewMode === 'matrix' ? (
            <div className="p-3.5 space-y-3" data-testid="staffing-v40-matrix">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#64748b]">
                <span>Phân bổ khối lượng giờ phân công theo nhân sự trên trang đang xem ({visible.length} ca).</span>
                <span>Bấm ca ở bảng để điều chỉnh nhanh.</span>
              </div>
              {(() => {
                const map = new Map<string, { name: string; shifts: Shift[]; minutes: number; roles: Set<string> }>()
                const activeUsers = data.users.filter(u => u.status === 'active')
                for (const shift of visible) {
                  const [sh, sm] = (shift.start_time || '00:00').slice(0, 5).split(':').map(Number)
                  const [eh, em] = (shift.end_time || '00:00').slice(0, 5).split(':').map(Number)
                  let mins = ((eh || 0) * 60 + (em || 0)) - ((sh || 0) * 60 + (sm || 0))
                  if (mins <= 0) mins += 1440
                  const approved = data.registrations.filter(r => r.shift_id === shift.id && (r.status === 'approved' || r.status === 'manually_assigned'))
                  for (const reg of approved) {
                    const user = activeUsers.find(u => u.id === reg.user_id) || data.users.find(u => u.id === reg.user_id)
                    if (!user) continue
                    const cur = map.get(user.id) ?? { name: user.full_name, shifts: [], minutes: 0, roles: new Set<string>() }
                    if (!cur.shifts.some(x => x.id === shift.id)) {
                      cur.shifts.push(shift)
                      cur.minutes += mins
                    }
                    cur.roles.add(reg.operational_role)
                    map.set(user.id, cur)
                  }
                }
                const list = [...map.values()].sort((a, b) => b.minutes - a.minutes)
                if (list.length === 0) return <p className="py-6 text-center text-[13px] text-[#64748b]">Chưa có nhân sự nào được phân công trong các ca đang lọc.</p>
                return (
                  <div className="v40-table-scroll">
                    <table className="v40-table w-full text-left border-collapse">
                      <thead className="border-b border-[#e2e8f0] text-[11.5px] font-semibold text-[#475569]">
                        <tr>
                          <th className="px-3 py-2">Nhân sự</th>
                          <th className="px-3 py-2">Vai trò</th>
                          <th className="px-3 py-2 text-right">Số ca</th>
                          <th className="px-3 py-2 text-right">Tổng giờ</th>
                          <th className="px-3 py-2">Danh sách ca</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f1f5f9]">
                        {list.map(entry => (
                          <tr key={entry.name} className="hover:bg-[#f8fafc]">
                            <td className="px-3 py-2 font-semibold text-[#0f172a]">{entry.name}</td>
                            <td className="px-3 py-2 text-[11.5px] text-[#475569]">{[...entry.roles].map(r => t(r as 'host')).join(', ')}</td>
                            <td className="px-3 py-2 text-right font-semibold tnum">{entry.shifts.length}</td>
                            <td className="px-3 py-2 text-right font-semibold text-[#2563eb] tnum">{(entry.minutes / 60).toFixed(1)}h</td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap gap-1">
                                {entry.shifts.map(s => (
                                  <button key={s.id} type="button" onClick={() => setSelectedId(s.id)} className="rounded border border-[#d6e0ec] bg-white px-2 py-0.5 text-[11px] hover:border-[#2563eb] hover:text-[#2563eb]">
                                    {s.date.slice(5)} · {s.start_time.slice(0, 5)}
                                  </button>
                                ))}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              })()}
            </div>
          ) : viewMode === 'alerts' ? (
            <div className="p-3.5 space-y-2.5" data-testid="staffing-v40-alerts">
              <V40Panel title="Cảnh báo thiếu nhân sự & đăng ký chờ duyệt" className="bg-white">
                {(() => {
                  const urgent = visible.filter(s => {
                    const caps = getShiftRoleCapacities(s, data.registrations)
                    return caps.some(c => c.remaining > 0 || c.pending > 0)
                  })
                  if (urgent.length === 0) return <p className="py-4 text-center text-[13px] text-[#64748b]">Không có ca thiếu nhân sự hoặc đơn chờ duyệt trên trang này.</p>
                  return (
                    <div className="space-y-2">
                      {urgent.map(shift => {
                        const caps = getShiftRoleCapacities(shift, data.registrations)
                        const missing = caps.reduce((acc, c) => acc + c.remaining, 0)
                        const pending = caps.reduce((acc, c) => acc + c.pending, 0)
                        return (
                          <div key={shift.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2">
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-semibold text-[#0f172a] truncate">{shift.title || shift.id}</div>
                              <div className="text-[11px] text-[#64748b] tnum">{shift.date} · {formatShiftTimeRange(shift)} · {shift.studio || 'Chưa gán Studio'}</div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {missing > 0 && <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">Thiếu {missing}</span>}
                              {pending > 0 && <span className="rounded bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-900">{pending} chờ duyệt</span>}
                              <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setSelectedId(shift.id)}>
                                Điều phối
                              </Button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )
                })()}
              </V40Panel>
            </div>
          ) : viewMode === 'table' ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="w-14 px-1 py-1">
                      <label className="flex h-11 w-11 cursor-pointer items-center justify-center">
                        <input
                          type="checkbox"
                          aria-label="Chọn tất cả ca trên trang"
                          checked={visible.length > 0 && visible.every(s => selectedShiftIds.has(s.id))}
                          onChange={toggleSelectAll}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                      </label>
                    </th>
                    <th className="px-3 py-2">{t('date')}</th>
                    <th className="px-3 py-2">{t('time')}</th>
                    <th className="px-3 py-2">{t('shiftDetail')}</th>
                    <th className="px-3 py-2">{t('studio')}</th>
                    <th className="px-3 py-2">{t('role')}</th>
                    <th className="px-3 py-2">{t('staffing')}</th>
                    <th className="px-3 py-2">{t('status')}</th>
                    <th className="px-3 py-2">Chi tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visible.map(shift => {
                    const capacities = getShiftRoleCapacities(shift, data.registrations).filter(item => item.required > 0)
                    const required = capacities.reduce((tot, item) => tot + item.required, 0)
                    const approved = capacities.reduce((tot, item) => tot + item.approved, 0)
                    const missing = capacities.reduce((tot, item) => tot + item.remaining, 0)
                    return (
                      <tr
                        key={shift.id}
                        className={selected?.id === shift.id ? 'bg-blue-50/60' : 'hover:bg-slate-50'}
                      >
                        <td className="w-14 px-1 py-1">
                          <label className="flex h-11 w-11 cursor-pointer items-center justify-center">
                            <input
                              type="checkbox"
                              aria-label={'Chọn ca ' + (shift.title || shift.id)}
                              checked={selectedShiftIds.has(shift.id)}
                              onChange={() => toggleSelectShift(shift.id)}
                              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                            />
                          </label>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 font-medium">{shift.date}</td>
                        <td className="whitespace-nowrap px-3 py-2">{formatShiftTimeRange(shift)}</td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => setSelectedId(shift.id)}
                            aria-pressed={selected?.id === shift.id}
                            className="text-left font-medium text-blue-700 hover:underline"
                          >
                            {shift.title || shift.id}
                          </button>
                          <p className="text-[10px] text-slate-500">
                            {data.brands.find(item => item.id === shift.brand_id)?.name || '—'} · {data.campaigns.find(item => item.id === shift.campaign_id)?.name || '—'}
                          </p>
                          {/* Segment Preservation: Display segments inside parent shift */}
                          {shift.staffing_segments && shift.staffing_segments.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1" data-testid={`shift-segments-${shift.id}`}>
                              {shift.staffing_segments.map(seg => (
                                <span
                                  key={seg.segment_index}
                                  className="inline-flex items-center rounded border border-indigo-200 bg-indigo-50 px-1 py-0.5 text-[9px] font-medium text-indigo-700"
                                >
                                  K0{seg.segment_index}: {seg.start_time.slice(0, 5)}–{seg.end_time.slice(0, 5)}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2">{shift.studio || '—'}</td>
                        <td className="px-3 py-2">
                          {capacities.length
                            ? capacities.map(item => (
                                <span key={item.role} className="mr-2 inline-block whitespace-nowrap">
                                  {t(item.role)} {item.required}
                                </span>
                              ))
                            : '—'}
                        </td>
                        <td className="px-3 py-2">
                          <span>
                            {approved}/{required}
                          </span>
                          {missing > 0 && <p className="text-[10px] text-amber-700">{t('missingCount')}: {missing}</p>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">{t(shift.status === 'live' ? 'liveStatus' : shift.status)}</td>
                        <td className="px-3 py-2">
                          <Button
                            type="button"
                            size="icon"
                            variant="outline"
                            aria-label={'Xem chi tiết ca ' + (shift.title || shift.id)}
                            data-testid={'staffing-eye-' + shift.id}
                            onClick={() => {
                              setSelectedId(shift.id)
                              setDetailOpen(true)
                            }}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map(shift => {
                const capacities = getShiftRoleCapacities(shift, data.registrations).filter(item => item.required > 0)
                const required = capacities.reduce((tot, item) => tot + item.required, 0)
                const approved = capacities.reduce((tot, item) => tot + item.approved, 0)
                const missing = capacities.reduce((tot, item) => tot + item.remaining, 0)
                return (
                  <div
                    key={shift.id}
                    style={shiftBrandStyle(shift.brand_id, data.brands.find(b => b.id === shift.brand_id))} data-shift-brand={shift.brand_id}
                    className={
                      'relative rounded-lg border p-3 transition-colors ' +
                      (selected?.id === shift.id ? 'border-blue-400 bg-blue-50/40 ring-1 ring-blue-300' : 'bg-card hover:border-slate-300')
                    }
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <label className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center">
                          <input
                            type="checkbox"
                            aria-label={'Chọn ca ' + (shift.title || shift.id)}
                            checked={selectedShiftIds.has(shift.id)}
                            onChange={() => toggleSelectShift(shift.id)}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                        </label>
                        <span className="text-xs font-semibold">{shift.date}</span>
                      </div>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                        {t(shift.status === 'live' ? 'liveStatus' : shift.status)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedId(shift.id)}
                      className="mt-2 flex min-w-0 items-center gap-2 text-left text-xs font-medium text-blue-700 hover:underline"
                    >
                      <ShiftBrandLogo brandId={shift.brand_id} brand={data.brands.find(b => b.id === shift.brand_id)} size={24} />
                      <span className="min-w-0 break-words">{shift.title || shift.id}</span>
                    </button>

                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {formatShiftTimeRange(shift)} · {shift.studio || 'Chưa gán studio'}
                    </p>

                    {/* Segment Preservation: Display segments inside parent card */}
                    {shift.staffing_segments && shift.staffing_segments.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1" data-testid={`card-segments-${shift.id}`}>
                        {shift.staffing_segments.map(seg => (
                          <span
                            key={seg.segment_index}
                            className="inline-flex items-center rounded border border-indigo-200 bg-indigo-50 px-1 py-0.5 text-[9px] font-medium text-indigo-700"
                          >
                            K0{seg.segment_index}: {seg.start_time.slice(0, 5)}–{seg.end_time.slice(0, 5)}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="mt-2.5 flex items-center justify-between border-t pt-2 text-[11px]">
                      <span className="font-medium">
                        Định biên: {approved}/{required}
                      </span>
                      {missing > 0 ? (
                        <span className="font-semibold text-amber-700">Thiếu: {missing}</span>
                      ) : (
                        <span className="text-emerald-700">Đủ nhân sự</span>
                      )}
                    </div>

                    <div className="mt-3 flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => {
                          setSelectedId(shift.id)
                          setDetailOpen(true)
                        }}
                      >
                        <Eye className="mr-1 h-3.5 w-3.5" /> Chi tiết
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {!visible.length && <p className="p-8 text-center text-sm text-slate-500">{t('noData')}</p>}
          <HistoryPagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} />
        </section>

        {/* Selected Shift Detail & Action Panel */}
        {selected && (
          <aside className="min-w-0 space-y-4 rounded-lg border bg-white p-4">
            <div>
              <h2 className="text-base font-semibold">{selected.title || selected.id}</h2>
              <p className="mt-1 text-xs text-slate-500">
                {selected.date} · {formatShiftTimeRange(selected)} · {selected.studio || '—'}
              </p>
              {selected.staffing_segments && selected.staffing_segments.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {selected.staffing_segments.map(seg => (
                    <span
                      key={seg.segment_index}
                      className="inline-flex items-center rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700"
                    >
                      K0{seg.segment_index}: {seg.start_time.slice(0, 5)}–{seg.end_time.slice(0, 5)}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <StaffingShiftSummary shift={selected} registrations={data.registrations} />

            {getShiftRoleCapacities(selected, data.registrations).map(capacity => (
              <section key={capacity.role} className="border-t pt-3">
                <h3 className="flex items-center justify-between text-xs font-semibold">
                  <span className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {t(capacity.role)}
                  </span>
                  <span>
                    {capacity.approved}/{capacity.required}
                  </span>
                </h3>
                {resolveStaffingLabelsForRole(
                  selected,
                  data.registrations.filter(registration => registration.shift_id === selected.id),
                  data.users,
                  capacity.role,
                  key => translate(key),
                ).map(person => (
                  <div key={person.id} className="mt-2 flex justify-between gap-2 text-xs">
                    <span>{person.name}</span>
                    <span className="text-slate-400">
                      {person.isImportedOnly ? 'Tên nhập từ lịch' : person.isUnassigned ? translate('unassigned') : t('approved')}
                    </span>
                  </div>
                ))}
                <p className="mt-2 text-xs text-amber-700">
                  {t('pending')}: {capacity.pending}
                </p>
              </section>
            ))}

            <div className="border-t pt-3 text-xs text-slate-500">
              <p>{selected.import_batch_id ? 'Lô nhập: ' + selected.import_batch_id : '—'}</p>
              <p className="mt-1">{t('version')}: {selected.version ?? '—'}</p>
              <p className="mt-1">
                {getShiftRoleCapacities(selected, data.registrations).reduce((sum, capacity) => sum + capacity.approved, 0)} {t('approved')}
              </p>
            </div>

            <Button variant="outline" className="w-full" onClick={() => setDetailOpen(true)}>
              {t('viewDetails')} · {t('staffing')}
            </Button>

            <StaffingActionPanel key={selected.id} shift={selected} users={data.users} onUpdated={load} />
          </aside>
        )}
      </div>

      {detailOpen && selected && (
        <ShiftDetailModal
          open
          shift={selected}
          brands={data.brands}
          platforms={data.platforms}
          campaigns={data.campaigns}
          users={data.users}
          allShifts={data.shifts}
          allRegistrations={data.registrations}
          onOpenChange={setDetailOpen}
          onUpdate={() => void load()}
          onEdit={() => {
            setDetailOpen(false)
            router.push(withReturnTo(`/shifts?edit_shift_id=${encodeURIComponent(selected.id)}`, window.location.pathname + window.location.search))
          }}
          onDelete={() => {
            setDetailOpen(false)
            void load()
          }}
        />
      )}

      {showBulkApproval && currentUser && (
        <BulkStaffingApprovalDialog
          open={showBulkApproval}
          onOpenChange={setShowBulkApproval}
          registrations={
            selectedShiftIds.size > 0
              ? data.registrations.filter(r => selectedShiftIds.has(r.shift_id))
              : data.registrations
          }
          shifts={
            selectedShiftIds.size > 0
              ? data.shifts.filter(s => selectedShiftIds.has(s.id))
              : data.shifts
          }
          users={data.users}
          currentUser={currentUser}
          onChanged={load}
        />
      )}
    </div>
  )
}
