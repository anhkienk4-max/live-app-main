'use client'

import * as React from 'react'
import { addDays, addMonths, addWeeks, format, parseISO } from 'date-fns'
import { useListPagination } from '@/lib/hooks/useListPagination'
import { PAGE_SIZES, type PageSize } from '@/lib/utils/pagination'
import { getAuthMode } from '@/lib/auth/authMode'
import { getOperationalReferences, operationalReferenceIdentity } from '@/lib/services/operationalReferences'
import { readTransientData } from '@/lib/services/transientDataCache'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { invalidatePageCache } from '@/lib/services/operationsPageCache'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { DollarSign, Download, FileImage, FileSpreadsheet, FileText, Filter, Plus, RotateCcw, Search, Shield, TrendingUp, Trash2, LayoutGrid, Table as TableIcon, List as ListIcon, CalendarDays, MoreHorizontal } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import {
  reportImageService,
  reportService,
  shiftRegistrationService,
  shiftService,
  currentUserService,
  isStaffedRegistration,
  getReportObligationPage,
} from '@/lib/services/dataService'
import { Brand, Campaign, DeletionImpact, OperationalRole, Platform, Report, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { canExportReports, hasPermission } from '@/lib/permissions'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { useTranslation } from '@/lib/i18n'
import { formatCurrency } from '@/lib/utils/currency'
import {
  downloadReportTemplate,
} from '@/lib/utils/excelUtils'
import { downloadReportExport } from '@/lib/services/reportExportService'
import { MobileActionMenu } from '@/components/ui/mobile-action-menu'
import { ActionBar } from '@/components/ui/action-bar'
import { CommandToolbar } from '@/components/ui/command-toolbar'
import { deriveReportAttention } from '@/lib/ui/operational-attention'
import { AttentionItem } from '@/components/ui/operational-status'
import { buildReportActions } from '@/lib/ui/action-priority'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { ReportDetailModal } from './ReportDetailModal'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { HistoricalReportShiftContext } from '@/lib/services/operationsPageService'
import { ReportFormModal } from './ReportFormModal'
import { LifecycleActionDialog } from '@/components/ui/lifecycle-action-dialog'
import { PageLoadError } from '@/components/ui/page-load-error'
import { MultiSelectFilter } from '@/components/ui/multi-select-filter'
import { HistoryPagination } from '@/components/ui/history-pagination'
import { isConfirmedReportForKpi, reportQueueDisplayState, reportQueuePageRange, sortReportableShifts } from '@/lib/utils/reportQueue'
import { collectAuthorizedReportCalendar, reportCalendarWindow, type ReportWorkspaceView, type ReportCalendarScale, type ReportCalendarEntry } from '@/lib/utils/reportMultiView'
import { businessLocalDate } from '@/lib/utils/shiftUtils'
import { CompactReportRows, ReportCalendarGrid } from './ReportsMultiView'
import { clearReportShiftQuery, loadReportTarget, type ReportTarget } from '@/lib/utils/reportTarget'

type Filters = {
  start: string
  end: string
  brandIds: string[]
  platformIds: string[]
  campaignIds: string[]
  agencyCodes: string[]
  hostIds: string[]
  supportIds: string[]
  technicalIds: string[]
  reportStatuses: string[]
  metricsStatuses: string[]
  search: string
}

const emptyFilters: Filters = {
  start: '',
  end: '',
  brandIds: [],
  platformIds: [],
  campaignIds: [],
  agencyCodes: [],
  hostIds: [],
  supportIds: [],
  technicalIds: [],
  reportStatuses: [],
  metricsStatuses: [],
  search: '',
}

export function ReportsList() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const deepLinkShiftId = searchParams.get('shiftId')
  const { currentUser, loading: userLoading } = useCurrentUser()
  const identity = currentUser ? currentUser.id + ':' + (currentUser.system_permission ?? currentUser.role) : ''
  const { t } = useTranslation()
  const { toast } = useToast()
  const [reports, setReports] = React.useState<Report[]>([])
  const [shifts, setShifts] = React.useState<Shift[]>([])
  const [historicalContexts,setHistoricalContexts]=React.useState<Record<string,HistoricalReportShiftContext>>({})
  const [selectedHistoricalReport,setSelectedHistoricalReport]=React.useState<Report|null>(null)
  const [reportTotal, setReportTotal] = React.useState(0)
  const reportPagination = useListPagination('reports', 10)
  const { page: reportPage, pageSize: reportPageSize, setPage: setReportPage, setPageSize: setReportPageSize, navigate } = reportPagination
  const [queuePage, setQueuePage] = React.useState(1)
  const [queuePageSize, setQueuePageSize] = React.useState<PageSize>(20)
  const [brands, setBrands] = React.useState<Brand[]>([])
  const [platforms, setPlatforms] = React.useState<Platform[]>([])
  const [campaigns, setCampaigns] = React.useState<Campaign[]>([])
  const [users, setUsers] = React.useState<User[]>([])
  const [registrations, setRegistrations] = React.useState<ShiftRegistration[]>([])
  const [candidateShifts, setCandidateShifts] = React.useState<Shift[]>([])
  const [candidateReports, setCandidateReports] = React.useState<Report[]>([])
  const [queueTotal, setQueueTotal] = React.useState(0)
  // View and Calendar date live in the URL so back/forward and deep links are authoritative.
  const modeParam = searchParams.get('reports_view')
  const createdViewMode: ReportWorkspaceView = modeParam === 'table' || modeParam === 'list' || modeParam === 'calendar' ? modeParam : 'cards'
  const scaleParam = searchParams.get('reports_calendar_scale')
  const calendarScale: ReportCalendarScale = scaleParam === 'week' || scaleParam === 'day' ? scaleParam : 'month'
  const requestedCalendarDate = searchParams.get('reports_calendar_date') || businessLocalDate()
  const calendarDate = reportCalendarWindow(requestedCalendarDate, 'day') ? requestedCalendarDate : businessLocalDate()
  const setCreatedViewMode = (view: ReportWorkspaceView) => navigate({ reports_view: view === 'cards' ? null : view })
  const [calendarData, setCalendarData] = React.useState<{ entries: ReportCalendarEntry[]; queueTotal: number; reportTotal: number; missingShiftCount: number } | null>(null)
  const [calendarLoading, setCalendarLoading] = React.useState(false)
  const [calendarError, setCalendarError] = React.useState<unknown>(null)
  const [calendarReload, setCalendarReload] = React.useState(0)
  const [filters, setFilters] = React.useState<Filters>(() => {
    if (typeof window === 'undefined' || !window.location || !window.location.search) return emptyFilters
    const p = new URLSearchParams(window.location.search)
    return {
      search: p.get('search') || '',
      start: p.get('start') || '',
      end: p.get('end') || '',
      brandIds: p.get('brandIds')?.split(',').filter(Boolean) || [],
      platformIds: p.get('platformIds')?.split(',').filter(Boolean) || [],
      campaignIds: p.get('campaignIds')?.split(',').filter(Boolean) || [],
      agencyCodes: p.get('agencyCodes')?.split(',').filter(Boolean) || [],
      hostIds: p.get('hostIds')?.split(',').filter(Boolean) || [],
      supportIds: p.get('supportIds')?.split(',').filter(Boolean) || [],
      technicalIds: p.get('technicalIds')?.split(',').filter(Boolean) || [],
      reportStatuses: p.get('reportStatuses')?.split(',').filter(Boolean) || [],
      metricsStatuses: p.get('metricsStatuses')?.split(',').filter(Boolean) || [],
    }
  })
  const [draftFilters, setDraftFilters] = React.useState<Filters>(filters)
  const lastUrlFilters = React.useRef(JSON.stringify(filters))
  const [showFilters, setShowFilters] = React.useState(false)
  const reportDetailId = searchParams.get('reports_report_id') || searchParams.get('report_id')
  const [selectedReportState, setSelectedReportState] = React.useState<Report | null>(null)
  const [selectedReportIdentity, setSelectedReportIdentity] = React.useState('')
  const selectedReport = reportDetailId
    ? reports.find(item => item.id === reportDetailId) ?? (selectedReportIdentity === identity && selectedReportState?.id === reportDetailId ? selectedReportState : null)
    : null
  const [showForm, setShowForm] = React.useState(false)
  const [editingReport, setEditingReport] = React.useState<Report | undefined>(undefined)
  const [initialShiftId, setInitialShiftId] = React.useState<string | undefined>(undefined)
  const [targetedShift, setTargetedShift] = React.useState<Shift | null>(null)
  const targetRequest = React.useRef<{ shiftId: string; userId: string; promise: Promise<ReportTarget> } | null>(null)
  const handledTarget = React.useRef<string | null>(null)
  const reportDetailRequest = React.useRef<{ reportId: string; promise: Promise<{ report: Report; shift: Shift | null }> } | null>(null)
  const handledReportDetail = React.useRef<string | null>(null)
  const [removeTarget, setRemoveTarget] = React.useState<Report | null>(null)
  const [removeImpact, setRemoveImpact] = React.useState<DeletionImpact | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [firstRows, setFirstRows] = React.useState<{key:string; rows:Report[]; shifts:Shift[]; total:number} | null>(null)
  const [loadError, setLoadError] = React.useState<unknown>(null)

  const encodedFilters = JSON.stringify({ search: filters.search || undefined, from: filters.start || undefined, to: filters.end || undefined,
    brandIds: filters.brandIds.length ? filters.brandIds : undefined,
    platformIds: filters.platformIds.length ? filters.platformIds : undefined,
    campaignIds: filters.campaignIds.length ? filters.campaignIds : undefined,
    agencyCodes: filters.agencyCodes.length ? filters.agencyCodes : undefined,
    hostIds: filters.hostIds.length ? filters.hostIds : undefined,
    supportIds: filters.supportIds.length ? filters.supportIds : undefined,
    technicalIds: filters.technicalIds.length ? filters.technicalIds : undefined,
    reportStatuses: filters.reportStatuses.length ? filters.reportStatuses : undefined,
    metricsStatuses: filters.metricsStatuses.length ? filters.metricsStatuses : undefined })
  const encodedQueueFilters = JSON.stringify({ search: filters.search || undefined, from: filters.start || undefined, to: filters.end || undefined,
    brandIds: filters.brandIds.length ? filters.brandIds : undefined,
    platformIds: filters.platformIds.length ? filters.platformIds : undefined,
    campaignIds: filters.campaignIds.length ? filters.campaignIds : undefined,
    agencyCodes: filters.agencyCodes.length ? filters.agencyCodes : undefined,
    hostIds: filters.hostIds.length ? filters.hostIds : undefined,
    supportIds: filters.supportIds.length ? filters.supportIds : undefined,
    technicalIds: filters.technicalIds.length ? filters.technicalIds : undefined,
    reportStatuses: filters.reportStatuses.length ? filters.reportStatuses : undefined,
    metricsStatuses: filters.metricsStatuses.length ? filters.metricsStatuses : undefined })
  // Apply/Reset use exactly the same URL-sourced filter contract in every view.
  const syncFilterUrl = React.useCallback((value: Filters) => {
    const keys: (keyof Filters)[] = ['search','start','end','brandIds','platformIds','campaignIds','agencyCodes','hostIds','supportIds','technicalIds','reportStatuses','metricsStatuses']
    const changes: Record<string,string|null> = { reports_page: null }
    for (const key of keys) {
      const field = value[key]
      changes[key] = Array.isArray(field) ? (field.length ? field.join(',') : null) : (field || null)
    }
    navigate(changes)
  }, [navigate])
  React.useEffect(() => {
    const p = new URLSearchParams(searchParams.toString())
    const fromUrl: Filters = {
      search: p.get('search') || '', start: p.get('start') || '', end: p.get('end') || '',
      brandIds: p.get('brandIds')?.split(',').filter(Boolean) || [], platformIds: p.get('platformIds')?.split(',').filter(Boolean) || [],
      campaignIds: p.get('campaignIds')?.split(',').filter(Boolean) || [], agencyCodes: p.get('agencyCodes')?.split(',').filter(Boolean) || [],
      hostIds: p.get('hostIds')?.split(',').filter(Boolean) || [],
      supportIds: p.get('supportIds')?.split(',').filter(Boolean) || [], technicalIds: p.get('technicalIds')?.split(',').filter(Boolean) || [],
      reportStatuses: p.get('reportStatuses')?.split(',').filter(Boolean) || [], metricsStatuses: p.get('metricsStatuses')?.split(',').filter(Boolean) || [],
    }
    const encoded = JSON.stringify(fromUrl)
    if (encoded !== lastUrlFilters.current) {
      lastUrlFilters.current = encoded
      setFilters(fromUrl)
      setDraftFilters(fromUrl)
      setQueuePage(1)
    }
  }, [searchParams])
  const updateFilters = React.useCallback((next: React.SetStateAction<Filters>) => {
    setDraftFilters(next)
  }, [])
  const applyFilters = React.useCallback(() => {
    if (draftFilters.start && draftFilters.end && draftFilters.start > draftFilters.end) return
    setFilters(draftFilters)
    syncFilterUrl(draftFilters)
    setReportPage(1)
    setQueuePage(1)
  }, [draftFilters, setReportPage, syncFilterUrl])
  const resetFilters = React.useCallback(() => {
    setDraftFilters(emptyFilters)
    setFilters(emptyFilters)
    syncFilterUrl(emptyFilters)
    setReportPage(1)
    setQueuePage(1)
  }, [setReportPage, syncFilterUrl])
  const hasUnappliedChanges = JSON.stringify(draftFilters) !== JSON.stringify(filters)
  const invalidDraftDates = Boolean(draftFilters.start && draftFilters.end && draftFilters.start > draftFilters.end)
  const appliedFilterChips = React.useMemo(() => {
    const labels: Record<keyof Filters, string> = {
      search:'Tìm kiếm', start:'Từ ngày', end:'Đến ngày', brandIds:'Brand',
      platformIds:'Nền tảng', campaignIds:'Campaign', agencyCodes:'Agency', hostIds:'Host',
      supportIds:'Trợ live', technicalIds:'Kỹ thuật',
      reportStatuses:'Trạng thái báo cáo', metricsStatuses:'Trạng thái số liệu',
    }
    return (Object.keys(filters) as (keyof Filters)[])
      .filter(key => Array.isArray(filters[key]) ? filters[key].length > 0 : Boolean(filters[key]))
      .map(key => {
        const value = filters[key]
        return { key, label: labels[key], summary: Array.isArray(value) ? value.length + ' lựa chọn' : value }
      })
  }, [filters])
  const removeAppliedFilter = (key: keyof Filters) => {
    const next = { ...filters, [key]: Array.isArray(filters[key]) ? [] : '' } as Filters
    setDraftFilters(next)
    setFilters(next)
    syncFilterUrl(next)
    setReportPage(1)
    setQueuePage(1)
  }
  const [loadedIdentity,setLoadedIdentity]=React.useState('')
  const requestVersion = React.useRef(0)
  const pageKey = identity + ':' + reportPage + ':' + reportPageSize + ':' + queuePage + ':' + queuePageSize + ':' + encodedFilters + ':' + encodedQueueFilters
  const loadData = React.useCallback(async (reuseCache = false) => {
    if (!currentUser || !identity) return
    const version = ++requestVersion.current
    if (!reuseCache) invalidatePageCache()
    setLoading(true)
    setLoadError(null)
    try {
      const runLoad = () => withReadDeadline(signal => readTransientData(operationalReferenceIdentity(currentUser), 'reports:' + pageKey, async () => {
        signal.throwIfAborted()
        const pagePromise = reportService.getFilteredPage({ page: reportPage, pageSize: reportPageSize, filters: JSON.parse(encodedFilters) }, signal)
        const pageShifts = pagePromise.then(page => { signal.throwIfAborted(); return shiftService.getByIds(page.items.map(report => report.shift_id)) })
        void Promise.all([pagePromise, pageShifts]).then(([page, related]) => {
          if (!signal.aborted && version === requestVersion.current) setFirstRows({key:pageKey,rows:page.items,shifts:related,total:page.total})
        }).catch(() => { /* The complete loader reports failures. */ })
        const [reportPageResult, loadedCandidates, refs, loadedReportShifts] = await Promise.all([
          pagePromise,
          getReportObligationPage({ page: queuePage, pageSize: queuePageSize, filters: JSON.parse(encodedQueueFilters) }, signal),
          getOperationalReferences(currentUser),
          pageShifts,
        ])
        signal.throwIfAborted()
        const candidateIds = loadedCandidates.items.map(entry => entry.shift.id)
        const loadedCandidateReports = loadedCandidates.items.flatMap(entry => entry.report ? [entry.report] : [])
        const loadedCandidateShifts = loadedCandidates.items.map(entry => entry.shift)
        const allLoadedShifts = [...loadedCandidateShifts, ...loadedReportShifts.filter(shift => !candidateIds.includes(shift.id))]
        const loadedRegistrations = await shiftRegistrationService.getForShifts(allLoadedShifts.map(shift => shift.id))
        signal.throwIfAborted()
        return {reportPageResult, loadedCandidates, loadedCandidateShifts, refs, loadedCandidateReports, allLoadedShifts, loadedRegistrations}
      }, async () => {
        signal.throwIfAborted()
        if (getAuthMode() !== 'supabase') return true
        const actor = await currentUserService.getCurrent()
        signal.throwIfAborted()
        return !!actor && operationalReferenceIdentity(actor)===operationalReferenceIdentity(currentUser)
      }), 30_000)
      let result: Awaited<ReturnType<typeof runLoad>>; try { result = await runLoad() } catch (err) { if (!(err instanceof Error && err.message === 'CACHE_INVALIDATED' && version === requestVersion.current)) throw err; result = await runLoad() }; if (version !== requestVersion.current) return
      const {reportPageResult,loadedCandidates,loadedCandidateShifts,refs,loadedCandidateReports,allLoadedShifts,loadedRegistrations} = result
      setHistoricalContexts(reportPageResult.historicalShiftContexts??{})
      setLoadedIdentity(identity)
      if (reportPageResult.page !== reportPage) navigate({ reports_page: String(reportPageResult.page) }, true)
      setReports(reportPageResult.items)
      setReportTotal(reportPageResult.total)
      if (loadedCandidates.page !== queuePage) setQueuePage(loadedCandidates.page)
      setCandidateShifts(loadedCandidateShifts)
      setCandidateReports(loadedCandidateReports)
      setQueueTotal(loadedCandidates.total)
      setShifts(allLoadedShifts)
      setBrands(refs.brands)
      setPlatforms(refs.platforms)
      setCampaigns(refs.campaigns)
      setUsers(refs.users)
      setRegistrations(loadedRegistrations)
    } catch (error) {
      if (version === requestVersion.current) setLoadError(error)
    } finally {
      if (version === requestVersion.current) setLoading(false)
    }
  }, [encodedFilters,encodedQueueFilters,navigate,reportPage,reportPageSize,queuePage,queuePageSize,identity,currentUser,pageKey])
  useShiftChangeRefresh(() => loadData(false))

  React.useEffect(() => {
    const versionRef = requestVersion
    const frame = requestAnimationFrame(() => { void loadData(true) })
    return () => { cancelAnimationFrame(frame);versionRef.current++ }
  }, [loadData])

    const myShiftIds = React.useMemo(() => new Set(registrations
    .filter(registration => registration.user_id === currentUser?.id && isStaffedRegistration(registration))
    .map(registration => registration.shift_id)), [currentUser?.id, registrations])

  const clearTargetQuery = React.useCallback(() => {
    if (searchParams.has('shiftId')) {
      router.replace(clearReportShiftQuery(pathname, searchParams.toString()), { scroll: false })
    }
  }, [pathname, router, searchParams])

  const openReportDetail = React.useCallback((report: Report) => {
    setSelectedReportState(report)
    setSelectedReportIdentity(identity)
    navigate({ reports_report_id: report.id })
  }, [identity, navigate])

  React.useEffect(() => {
    if (deepLinkShiftId === null) {
      handledTarget.current = null
      targetRequest.current = null
      return
    }
    if (loading || userLoading || loadError || !currentUser || handledTarget.current === deepLinkShiftId) return
    // Reuse the pending lookup when an effect restarts; unrelated list refreshes
    // must not refetch the target or reopen a modal that was already consumed.
    if (targetRequest.current?.shiftId !== deepLinkShiftId || targetRequest.current.userId !== currentUser.id) {
      targetRequest.current = {
        shiftId: deepLinkShiftId,
        userId: currentUser.id,
        promise: loadReportTarget(deepLinkShiftId, {
          getShift: id => shiftService.getById(id),
          getReport: id => reportService.getByShift(id),
        }, currentUser, myShiftIds),
      }
    }
    let active = true
    void targetRequest.current.promise.then(target => {
      if (!active || handledTarget.current === deepLinkShiftId) return
      handledTarget.current = deepLinkShiftId
      setTargetedShift(target.shift)
      if (target.mode === 'form') {
        setSelectedReportState(null)
        setEditingReport(target.report)
        setInitialShiftId(target.shift.id)
        setShowForm(true)
      } else {
        setShowForm(false)
        setEditingReport(undefined)
        setInitialShiftId(undefined)
        openReportDetail(target.report)
      }
    }).catch(error => {
      if (!active || handledTarget.current === deepLinkShiftId) return
      handledTarget.current = deepLinkShiftId
      toast({ title: t('error'), description: t(error instanceof Error && error.message === 'REPORT_TARGET_FORBIDDEN' ? 'permissionDenied' : 'reportTargetUnavailable'), variant: 'destructive' })
      clearTargetQuery()
    })
    return () => { active = false }
  }, [clearTargetQuery, currentUser, deepLinkShiftId, loadError, loading, myShiftIds, openReportDetail, t, toast, userLoading])

  React.useEffect(() => {
    if (!reportDetailId) {
      handledReportDetail.current = null
      reportDetailRequest.current = null
      return
    }
    if (loading || userLoading || loadError || !currentUser || handledReportDetail.current === reportDetailId) return
    if (selectedReportState?.id === reportDetailId && (targetedShift || shifts.some(shift => shift.id === selectedReportState.shift_id))) return

    if (reportDetailRequest.current?.reportId !== reportDetailId) {
      const existingReport = reports.find(report => report.id === reportDetailId)
        ?? candidateReports.find(report => report.id === reportDetailId)
      const existingShift = existingReport
        ? shifts.find(shift => shift.id === existingReport.shift_id)
          ?? candidateShifts.find(shift => shift.id === existingReport.shift_id)
          ?? null
        : null
      reportDetailRequest.current = {
        reportId: reportDetailId,
        promise: (async () => {
          const report = existingReport ?? await reportService.getById(reportDetailId)
          if (!report) throw new Error('REPORT_NOT_FOUND')
          const shift = existingShift
            ?? shifts.find(item => item.id === report.shift_id)
            ?? candidateShifts.find(item => item.id === report.shift_id)
            ?? (report.shift_id ? await shiftService.getById(report.shift_id).catch(() => null) : null)
          if (!shift) throw new Error('REPORT_SHIFT_NOT_FOUND')
          return { report, shift }
        })(),
      }
    }

    let active = true
    void reportDetailRequest.current.promise.then(({ report, shift }) => {
      if (!active || handledReportDetail.current === reportDetailId) return
      handledReportDetail.current = reportDetailId
      setSelectedReportState(report)
      setSelectedReportIdentity(identity)
      setTargetedShift(shift)
    }).catch(() => {
      if (!active || handledReportDetail.current === reportDetailId) return
      handledReportDetail.current = reportDetailId
      toast({ title: t('error'), description: t('reportTargetUnavailable'), variant: 'destructive' })
      navigate({ reports_report_id: null, report_id: null }, true)
    })
    return () => { active = false }
  }, [candidateReports, candidateShifts, currentUser, identity, loadError, loading, navigate, reportDetailId, reports, selectedReportState?.id, selectedReportState?.shift_id, shifts, t, toast, targetedShift, userLoading])

  const closeReportModal = () => {
    handledTarget.current = deepLinkShiftId
    handledReportDetail.current = reportDetailId
    setShowForm(false)
    setSelectedReportState(null)
    setSelectedReportIdentity('')
    setEditingReport(undefined)
    setInitialShiftId(undefined)
    setTargetedShift(null)
    navigate({ reports_report_id: null, report_id: null, shiftId: null }, true)
  }

  const requestRemove = async (report: Report) => {
    const images = await reportImageService.getByReport(report.id)
    const shift = shifts.find(candidate => candidate.id === report.shift_id)
    const archive = Boolean(report.metrics_confirmed)
    setRemoveTarget(report)
    setRemoveImpact({
      entity_type: 'report',
      entity_id: report.id,
      entity_name: `${t('finalReport')} · ${shift?.title || shift?.date || report.shift_id}`,
      action: archive ? 'archive' : 'delete',
      consequence: archive
        ? t('archiveReportConsequence')
        : t('deleteReportConsequence'),
      reversible: archive,
      related_records: images.length ? [{ entity_type: 'report_image', entity_id: '*', entity_name: t('uploadedReportImages'), count: images.length }] : [],
    })
  }

  const removeReport = async (reason: string) => {
    if (!currentUser || !removeTarget) return
    try {
      if (removeTarget.metrics_confirmed) await reportService.archive(removeTarget.id, currentUser.id, reason)
      else await reportService.removeDraft(removeTarget.id, currentUser.id, reason)
      toast({ title: removeTarget.metrics_confirmed ? t('reportArchived') : t('draftReportDeleted'), variant: 'success' })
      setRemoveTarget(null)
      setRemoveImpact(null)
      await loadData()
    } catch (error) {
      toast({ title: t('reportActionFailed'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
      throw error
    }
  }

  const calendarKey = identity + ':' + calendarScale + ':' + calendarDate + ':' + encodedFilters + ':' + calendarReload
  const appliedCalendarFilters = React.useMemo(() => JSON.parse(encodedFilters), [encodedFilters])
  React.useEffect(() => {
    if (createdViewMode !== 'calendar' || !currentUser || userLoading) return
    const controller = new AbortController()
    let active = true
    // Schedule loading state outside the synchronous effect body (React 19 effect rule).
    void Promise.resolve().then(() => {
      if (!active) return
      setCalendarLoading(true)
      setCalendarError(null)
      setCalendarData(null)
    })
    void collectAuthorizedReportCalendar(calendarDate, calendarScale, appliedCalendarFilters, {
      getQueuePage: (query, signal) => getReportObligationPage(query, signal),
      getReportsPage: (query, signal) => reportService.getFilteredPage(query, signal),
      getShiftsByIds: ids => shiftService.getByIds(ids),
    }, controller.signal).then(async result => {
      if (!active || controller.signal.aborted) return
      if (getAuthMode() === 'supabase') {
        const actor = await currentUserService.getCurrent()
        if (!actor || operationalReferenceIdentity(actor) !== operationalReferenceIdentity(currentUser)) throw new Error('LIST_IDENTITY_CHANGED')
      }
      if (active && !controller.signal.aborted) setCalendarData(result)
    }).catch(error => {
      if (active && !controller.signal.aborted) setCalendarError(error)
    }).finally(() => {
      if (active && !controller.signal.aborted) setCalendarLoading(false)
    })
    return () => { active = false; controller.abort() }
  // The exact view/date/actor/filters are part of this key; switching view cancels requests.
  }, [calendarKey, createdViewMode, currentUser, userLoading, calendarDate, calendarScale, appliedCalendarFilters])
  const navigateCalendar = (direction: 'previous' | 'today' | 'next') => {
    const next = direction === 'today' ? businessLocalDate() : format(
      calendarScale === 'month' ? addMonths(parseISO(calendarDate), direction === 'next' ? 1 : -1) :
      calendarScale === 'week' ? addWeeks(parseISO(calendarDate), direction === 'next' ? 1 : -1) :
      addDays(parseISO(calendarDate), direction === 'next' ? 1 : -1), 'yyyy-MM-dd')
    navigate({ reports_calendar_date: next })
  }
  const openCalendarEntry = (entry: ReportCalendarEntry) => {
    setTargetedShift(entry.shift)
    const report = entry.report
    if (!report) {
      if (currentUser && hasPermission(currentUser, 'reports.submit')) {
        setEditingReport(undefined); setInitialShiftId(entry.shift.id); setShowForm(true)
      }
      return
    }
    const state = reportQueueDisplayState(report)
    if ((state === 'draft' || state === 'reopened') && currentUser && hasPermission(currentUser, 'reports.submit')) {
      setEditingReport(report); setInitialShiftId(entry.shift.id); setShowForm(true)
    } else {
      setEditingReport(undefined); setShowForm(false); openReportDetail(report)
    }
  }

  const shiftById = React.useMemo(() => new Map(shifts.map(shift => [shift.id, shift])), [shifts])
  const nameById = (items: Array<{ id: string; name: string }>, id?: string) => id ? items.find(item => item.id === id)?.name || '—' : '—'
  const userName = (id?: string) => id ? users.find(user => user.id === id)?.full_name || '—' : '—'
  const roleNames = (shift: Shift, role: OperationalRole) => {
    const assignment = role === 'host' ? shift.host_id : role === 'support' ? shift.support_id : shift.technical_id
    const ids = new Set([
      ...(assignment ? [assignment] : []),
      ...registrations.filter(registration => registration.shift_id === shift.id && registration.operational_role === role && isStaffedRegistration(registration)).map(registration => registration.user_id),
    ])
    return [...ids].map(userName).join(', ') || '—'
  }

  const reportByShift = React.useMemo(() => new Map([...reports, ...candidateReports].map(report => [report.shift_id, report])), [candidateReports, reports])
  const completedShifts = React.useMemo(() => sortReportableShifts(candidateShifts), [candidateShifts])

  const explicitShiftId = editingReport?.shift_id ?? initialShiftId ?? selectedReport?.shift_id

  const fallbackShiftFromReport = React.useMemo(() => {
    if (!selectedReport) return null
    const hist = historicalContexts[selectedReport.id]
    if (hist) {
      return {
        id: selectedReport.shift_id,
        date: hist.date,
        start_time: hist.start_time,
        end_time: hist.end_time,
        brand_id: hist.brand_id,
        platform_id: hist.platform_id,
        campaign_id: hist.campaign_id,
        studio: '',
        title: selectedReport.shift_id,
        status: 'completed',
        version: 1,
        created_at: selectedReport.created_at,
        updated_at: selectedReport.updated_at,
      } as Shift
    }
    return null
  }, [selectedReport, historicalContexts])

  const modalShift = targetedShift?.id === explicitShiftId
    ? targetedShift
    : (shifts.find(shift => shift.id === explicitShiftId) ?? candidateShifts.find(shift => shift.id === explicitShiftId) ?? fallbackShiftFromReport)
  const formShifts = modalShift ? [modalShift, ...completedShifts.filter(shift => shift.id !== modalShift.id)] : completedShifts

  const pagedQueue = completedShifts
  const hasQueueFilters = Boolean(filters.search || filters.start || filters.end || filters.brandIds.length || filters.platformIds.length || filters.campaignIds.length || filters.hostIds.length || filters.supportIds.length || filters.technicalIds.length || filters.reportStatuses.length || filters.metricsStatuses.length)

  const filteredReports = reports

  // Page-scoped financial KPIs only use reports with fully confirmed status AND metrics.
  const confirmed = filteredReports.filter(isConfirmedReportForKpi)
  const totalRevenue = confirmed.reduce((sum, report) => sum + (reportRevenue(report) ?? 0), 0)
  const confirmedOrders = confirmed.reduce((sum, report) => sum + (report.orders ?? 0), 0)
  const averageOrderValue = confirmedOrders > 0 ? totalRevenue / confirmedOrders : null
  const queueRange = reportQueuePageRange(queueTotal, queuePage, queuePageSize, pagedQueue.length)
  const queueNotStartedCount = React.useMemo(() => pagedQueue.filter(s => reportQueueDisplayState(reportByShift.get(s.id)) === 'not_started').length, [pagedQueue, reportByShift])
  const queueDraftCount = React.useMemo(() => pagedQueue.filter(s => ['draft', 'reopened'].includes(reportQueueDisplayState(reportByShift.get(s.id)))).length, [pagedQueue, reportByShift])
  const queueNeedsReviewCount = React.useMemo(() => pagedQueue.filter(s => ['in_review', 'unconfirmed'].includes(reportQueueDisplayState(reportByShift.get(s.id)))).length, [pagedQueue, reportByShift])
  const queueConfirmedCount = React.useMemo(() => pagedQueue.filter(s => reportQueueDisplayState(reportByShift.get(s.id)) === 'confirmed').length, [pagedQueue, reportByShift])
  const reportsConfirmedPageCount = React.useMemo(() => filteredReports.filter(isConfirmedReportForKpi).length, [filteredReports])
  const reportsUnconfirmedPageCount = React.useMemo(() => filteredReports.filter(report => !isConfirmedReportForKpi(report)).length, [filteredReports])
  const queueScope = [
    filters.start || filters.end ? `Ngày ca: ${filters.start || 'không giới hạn'} đến ${filters.end || 'không giới hạn'}` : 'Ngày ca: toàn bộ thời gian',
    currentUser?.system_permission === 'member' ? 'Phạm vi: ca được phân công hoặc báo cáo do bạn gửi' : 'Phạm vi: theo quyền tài khoản',
    appliedFilterChips.length ? `${appliedFilterChips.length} bộ lọc đang áp dụng` : 'Không áp dụng bộ lọc bổ sung',
  ].join(' · ')
  const runReportExport = async (kind: 'reports' | 'report' | 'images', ids: string[]) => {
    try { await downloadReportExport(kind, ids) }
    catch (error) { toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' }) }
  }
  const exportAllReports = async () => {
    try {
      const complete = await reportService.getAllFilteredWithHistoricalContext(JSON.parse(encodedFilters))
      await downloadReportExport('reports', complete.items.map(report => report.id))
    } catch (error) { toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' }) }
  }
  const exportImages = async () => {
    if (!canExportReports(currentUser)) {
      toast({ title: t('error'), description: t('permissionDenied'), variant: 'destructive' })
      return
    }
    const complete = await reportService.getAllFiltered(JSON.parse(encodedFilters))
    await runReportExport('images', complete.map(report => report.id))
  }

  const reportsPending = loading || identity !== loadedIdentity

  const reportToolbar = (
      <CommandToolbar label={t('filters')} loading={reportsPending} className="flex flex-col gap-3 rounded-lg border bg-card p-3 shadow-none">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-2 min-[420px]:flex-row min-[420px]:items-center">
            <div className="relative w-full min-w-0 flex-1 md:max-w-sm">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="pl-9 bg-background" value={draftFilters.search} data-testid="reports-search-filter"
                onChange={event => updateFilters(current => ({ ...current, search: event.target.value }))}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); applyFilters() } }}
                placeholder={t('reportSearchPlaceholder')} />
            </div>
            <Button variant={showFilters ? 'secondary' : 'outline'} onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters} aria-controls="reports-filter-panel" className="w-full shrink-0 min-[420px]:w-auto"><Filter className="mr-2 h-4 w-4" />{t('filters')}{appliedFilterChips.length > 0 ? <span aria-label="Số bộ lọc đang áp dụng" className="ml-1.5 rounded-full bg-muted px-1.5 text-xs">{appliedFilterChips.length}</span> : null}</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="default" size="sm" onClick={applyFilters} disabled={!hasUnappliedChanges || invalidDraftDates} data-testid="reports-apply-filters">Áp dụng</Button>
            <Button variant="outline" size="icon" onClick={resetFilters} title={t('resetFilters')} aria-label={t('resetFilters')}><RotateCcw className="h-4 w-4" /></Button>
            {!reportsPending && currentUser && canExportReports(currentUser) && (
              <>
                <div className="hidden md:block">
                  <DropdownMenu>
                    <DropdownMenuTrigger className="inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium border border-input bg-background hover:bg-accent hover:text-accent-foreground h-9 px-4 py-2">
                      <Download className="mr-2 h-4 w-4" />{t('exportFilteredReports')}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => void exportAllReports()} disabled={!filteredReports.length}>
                        <FileSpreadsheet className="mr-2 h-4 w-4" />{t('exportFilteredReports')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => void exportImages()} disabled={!filteredReports.length}>
                        <FileImage className="mr-2 h-4 w-4" />{t('exportImageMetadata')}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={downloadReportTemplate}>
                        <Download className="mr-2 h-4 w-4" />{t('downloadReportTemplate')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <div className="md:hidden">
                  <MobileActionMenu
                    breakpoint="md"
                    actions={[
                      { key: 'export-reports', label: t('exportFilteredReports'), icon: <FileSpreadsheet className="h-4 w-4" />, onClick: () => void exportAllReports(), disabled: !filteredReports.length },
                      { key: 'export-images', label: t('exportImageMetadata'), icon: <FileImage className="h-4 w-4" />, onClick: () => void exportImages(), disabled: !filteredReports.length },
                      { key: 'download-template', label: t('downloadReportTemplate'), icon: <Download className="h-4 w-4" />, onClick: downloadReportTemplate }
                    ]}
                  />
                </div>
              </>
            )}
          </div>
        </div>

        {invalidDraftDates && <p role="alert" className="text-xs text-red-600">Ngày bắt đầu không được sau ngày kết thúc.</p>}
        {hasUnappliedChanges && !invalidDraftDates && <p role="status" className="text-xs text-amber-700">Bộ lọc đang chỉnh chưa được áp dụng. Kết quả và xuất Excel vẫn theo bộ lọc đang hiệu lực.</p>}
        {appliedFilterChips.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Bộ lọc đang áp dụng" data-testid="reports-applied-filter-chips">
          {appliedFilterChips.map(chip => <Button key={chip.key} type="button" size="sm" variant="outline" onClick={() => removeAppliedFilter(chip.key)}
            aria-label={'Bỏ lọc ' + chip.label}>{chip.label}: {chip.summary} ×</Button>)}
        </div>}
        {showFilters && (
          <div id="reports-filter-panel" className="grid gap-4 rounded-md bg-muted/40 p-4 md:grid-cols-4 lg:grid-cols-5">
            <label className="text-xs font-medium text-foreground">{t('startDate')}<Input className="mt-1.5 bg-background" type="date" value={draftFilters.start} onChange={event => updateFilters(current => ({ ...current, start: event.target.value }))} /></label>
            <label className="text-xs font-medium text-foreground">{t('endDate')}<Input className="mt-1.5 bg-background" type="date" value={draftFilters.end} onChange={event => updateFilters(current => ({ ...current, end: event.target.value }))} /></label>
            <EntityFilter label={t('brand')} value={draftFilters.brandIds} options={brands} onChange={value => updateFilters(current => ({ ...current, brandIds: value }))} />
            <div data-testid="filter-agency">
              <EntityFilter label="Agency" value={draftFilters.agencyCodes} options={[{ id: 'ada', name: 'ADA' }, { id: 'snap', name: 'SNAP' }, { id: 'live_ai', name: 'Live AI' }]} onChange={value => updateFilters(current => ({ ...current, agencyCodes: value }))} />
            </div>
            <EntityFilter label={t('platform')} value={draftFilters.platformIds} options={platforms} onChange={value => updateFilters(current => ({ ...current, platformIds: value }))} />
            <EntityFilter label={t('campaign')} value={draftFilters.campaignIds} options={campaigns} onChange={value => updateFilters(current => ({ ...current, campaignIds: value }))} />
            <EntityFilter label={t('host')} value={draftFilters.hostIds} options={users.filter(user => user.operational_roles?.includes('host')).map(user => ({ id: user.id, name: user.full_name }))} onChange={value => updateFilters(current => ({ ...current, hostIds: value }))} />
            <EntityFilter label={t('support')} value={draftFilters.supportIds} options={users.filter(user => user.operational_roles?.includes('support')).map(user => ({ id: user.id, name: user.full_name }))} onChange={value => updateFilters(current => ({ ...current, supportIds: value }))} />
            <EntityFilter label={t('technical')} value={draftFilters.technicalIds} options={users.filter(user => user.operational_roles?.includes('technical')).map(user => ({ id: user.id, name: user.full_name }))} onChange={value => updateFilters(current => ({ ...current, technicalIds: value }))} />
            <StatusFilter label={t('reportStatus')} value={draftFilters.reportStatuses} values={['draft', 'in_review', 'confirmed', 'reopened', 'archived']} onChange={value => updateFilters(current => ({ ...current, reportStatuses: value }))} />
            <StatusFilter label={t('metricsStatus')} value={draftFilters.metricsStatuses} values={['confirmed', 'unconfirmed']} onChange={value => updateFilters(current => ({ ...current, metricsStatuses: value }))} />
          </div>
        )}
      </CommandToolbar>
  )

  if (loadError && !loading && !userLoading) return <div data-route-readiness="error"><PageLoadError error={loadError} onRetry={() => { setLoading(true); void loadData() }} /></div>; if (userLoading || !currentUser) return <div className="space-y-3 py-3" data-testid="reports-progressive-shell" data-route-readiness="pending"><div role="status" className="py-8 text-center">{t('loading')}</div></div>; if (reportsPending) return <div className="space-y-3 py-3" data-testid="reports-progressive-shell" data-route-readiness="pending">{reportToolbar}{firstRows?.key===pageKey && <section className="rounded-lg border bg-card p-4" data-testid="reports-visible-first"><h2 className="text-sm font-semibold">Báo cáo gần đây</h2><p className="my-2 text-xs text-muted-foreground">Đang tải hàng đợi và chi tiết. Thao tác chỉnh sửa chỉ khả dụng sau khi đồng bộ đầy đủ.</p><ul className="divide-y text-sm">{firstRows.rows.slice(0,10).map(report=>{const shift=firstRows.shifts.find(item=>item.id===report.shift_id);return <li key={report.id} className="flex justify-between gap-3 py-2"><span>{shift?.title || 'Báo cáo livestream'}</span><span className="text-muted-foreground">{shift?.date || '—'}</span></li>})}</ul></section>}<div role="status" className="py-8 text-center">{t('loading')}</div></div>
  if (loadError) return <div data-route-readiness="error"><PageLoadError error={loadError} onRetry={() => { setLoading(true); void loadData() }} /></div>

  return (
    <div className="space-y-6" data-route-readiness="ready">
      {/* Scope-Aware UI Banners */}
      {currentUser && hasPermission(currentUser, 'brands.manage') ? (
        <div data-testid="reports-admin-scope-banner" className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800">
          <Shield className="h-4 w-4 text-slate-600 shrink-0" />
          <span>{t('admin')}: Chế độ quản trị hệ thống — Toàn quyền xem và xét duyệt báo cáo trên tất cả Brand & Agency.</span>
        </div>
      ) : currentUser && hasPermission(currentUser, 'reports.review') ? (
        <div data-testid="reports-leader-scope-banner" className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900">
          <Shield className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>Chế độ quản lý đội ngũ (Leader Scope) — Báo cáo trong phạm vi Brand và Agency được phân công.</span>
        </div>
      ) : currentUser ? (
        <div data-testid="reports-member-scope-banner" className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2 text-xs text-blue-900">
          <Shield className="h-4 w-4 text-blue-600 shrink-0" />
          <span>Chế độ xem cá nhân (Member Scope) — Báo cáo thuộc ca trực được phân công của bạn.</span>
        </div>
      ) : null}

      {currentUser && hasPermission(currentUser, 'reports.submit') && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
          <div><p className="font-semibold">{t('finalReportWorkflow')}</p><p className="text-sm text-muted-foreground">{completedShifts.length ? `${completedShifts.length} ca đang hiển thị trong trang hàng đợi, không phải tổng ca có thể tạo Draft` : t('noReportDraftReady')}</p>{completedShifts.length > 0 && <p className="text-xs text-muted-foreground">{t('reportDraftPolicy')}</p>}</div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => document.getElementById('reports-queue-breakdown')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} data-testid="reports-show-queue">Ca chờ báo cáo ({loading ? '—' : queueTotal})</Button>
            <Button onClick={() => setShowForm(true)} disabled={!completedShifts.length} data-testid="open-final-report-modal"><Plus className="mr-2 h-4 w-4" />{t('createFinalReport')}</Button>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">KPI tài chính và báo cáo chưa xác nhận: trang Báo cáo hiện tại ({filteredReports.length} báo cáo, {reportsConfirmedPageCount} đã xác nhận) · {queueScope}. Tổng báo cáo sau bộ lọc: {reportTotal} · Tổng ca chờ xử lý mọi trang: {queueTotal}.</p>
      <div data-testid="reports-mobile-metrics" className="summary17 grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4">
        <article className="stat17">
          <div className="min-w-0 flex-1">
            <span>Tổng báo cáo theo bộ lọc</span>
            <strong className="whitespace-nowrap">{reportTotal.toLocaleString()}</strong>
            <small>{filteredReports.length} bản ghi trang này</small>
          </div>
          <i className="flex items-center justify-center rounded-lg bg-[#eff4ff] text-[#2563eb]"><FileText className="h-4 w-4" /></i>
        </article>
        <article className="stat17">
          <div className="min-w-0 flex-1">
            <span>Doanh thu đã xác nhận · trang này</span>
            <strong className="whitespace-nowrap">{confirmed.length ? formatCurrency(totalRevenue) : '—'}</strong>
            <small>{confirmed.length} báo cáo đã xác nhận</small>
          </div>
          <i className="flex items-center justify-center rounded-lg bg-[#ecfdf5] text-[#059669]"><DollarSign className="h-4 w-4" /></i>
        </article>
        <article className="stat17">
          <div className="min-w-0 flex-1">
            <span>Giá trị đơn trung bình · trang này</span>
            <strong className="whitespace-nowrap">{averageOrderValue === null ? '—' : formatCurrency(averageOrderValue)}</strong>
            <small>{confirmedOrders > 0 ? `${confirmedOrders.toLocaleString()} đơn đã chốt` : 'Chưa có đơn xác nhận'}</small>
          </div>
          <i className="flex items-center justify-center rounded-lg bg-[#f5f3ff] text-[#7c3aed]"><TrendingUp className="h-4 w-4" /></i>
        </article>
        <article className="stat17">
          <div className="min-w-0 flex-1">
            <span>Báo cáo chưa xác nhận · trang này</span>
            <strong className="whitespace-nowrap">{reportsUnconfirmedPageCount.toLocaleString()}</strong>
            <small>{queueTotal} ca chờ trong hàng đợi</small>
          </div>
          <i className="flex items-center justify-center rounded-lg bg-[#fffbeb] text-[#d97706]"><FileText className="h-4 w-4" /></i>
        </article>
      </div>

      <section className="pane17 p-4 space-y-2.5" data-testid="reports-v40-insights">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Tiến độ xác nhận hồ sơ trang hiện tại</h3>
            <small className="block text-xs">{queueScope}</small>
          </div>
          <span className="text-[12px] font-bold text-[#059669] tnum">
            {filteredReports.length > 0 ? Math.round((reportsConfirmedPageCount / filteredReports.length) * 100) : 0}% đã xác nhận ({reportsConfirmedPageCount}/{filteredReports.length})
          </span>
        </div>
        <div className="space-y-2.5">
          <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#16a34a] transition-all"
              style={{ width: `${filteredReports.length > 0 ? Math.round((reportsConfirmedPageCount / filteredReports.length) * 100) : 0}%` }}
            />
          </div>
          <div id="reports-queue-breakdown" className="scroll-mt-4 flex flex-wrap items-center gap-2 text-xs" data-testid="reports-queue-breakdown">
            <span className="font-semibold text-[#475569]">Trạng thái hàng đợi ({pagedQueue.length} ca trên trang này):</span>
            <span className="badge planned">Chưa có report: {loading ? '—' : queueNotStartedCount}</span>
            <span className="badge pending">Đang draft: {loading ? '—' : queueDraftCount}</span>
            <span className="badge">Cần review: {loading ? '—' : queueNeedsReviewCount}</span>
            <span className="badge done">Đã hoàn tất: {loading ? '—' : queueConfirmedCount}</span>
            <span className="text-[11px] text-[#64748b] ml-auto tnum">
              Tổng ca chờ xử lý mọi trang: {loading ? '—' : queueTotal}
            </span>
          </div>
        </div>
      </section>

      {reportToolbar}

      <section aria-labelledby="needs-report-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 id="needs-report-heading" className="text-lg font-semibold">{t('needsReport')}</h2>
            <p className="text-sm text-muted-foreground">{t('reportDraftPolicy')} · Gồm ca chưa lập báo cáo, Draft, In Review hoặc Reopened chưa hoàn tất. Đơn vị: ca, không phải bản ghi.</p>
            <p className="text-xs text-muted-foreground" data-testid="report02-queue-scope">{queueScope}</p>
            <p className="text-xs text-muted-foreground" data-testid="report02-queue-page-range">{queueTotal ? `Hiển thị ca ${queueRange.start}–${queueRange.end} trong tổng ${queueTotal} ca` : 'Không có ca chờ xử lý trong phạm vi'}</p>
          </div>
          <Badge variant="secondary" aria-label="Tổng ca chờ xử lý theo bộ lọc">{queueTotal}</Badge>
        </div>
        <div className="pane17 overflow-hidden">
          {pagedQueue.length === 0 ? (
            <div className="space-y-3 py-8 text-center text-muted-foreground">
              <p>{queueTotal === 0 && hasQueueFilters ? t('noReportsMatchFilters') : t('noReportsNeeded')}</p>
              {hasQueueFilters && <Button type="button" variant="outline" onClick={resetFilters}>{t('clearFilters')}</Button>}
            </div>
          ) : (
            <>
              <div className="hidden grid-cols-7 gap-3 border-b bg-muted/30 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground md:grid">
                <span>{t('date')}</span><span>{t('brand')}</span><span>{t('campaign')}</span><span>{t('platform')}</span><span>{t('status')}</span><span>{t('reportStatus')}</span><span>{t('actions')}</span>
              </div>
              {pagedQueue.map(shift => {
                const report = reportByShift.get(shift.id)
                const state = reportQueueDisplayState(report)
                const readOnlyQueueItem = state === 'in_review' || state === 'unconfirmed' || state === 'confirmed'
                const stateLabel = state === 'not_started' ? t('notStarted')
                  : state === 'in_review' ? t('inReview')
                  : state === 'reopened' ? t('reopened')
                  : state === 'unconfirmed' ? 'Chưa xác nhận'
                  : state === 'confirmed' ? t('confirmed')
                  : t('draft')
                return <div key={shift.id} className="grid gap-3 border-b px-4 py-3 last:border-b-0 md:grid-cols-7 md:items-center">
                  <div><p className="font-medium">{shift.date}</p><p className="text-xs text-muted-foreground">{shift.start_time}–{shift.end_time}</p></div>
                  <span className="truncate">{nameById(brands, shift.brand_id)}</span>
                  <span className="truncate">{nameById(campaigns, shift.campaign_id)}</span>
                  <span className="truncate">{nameById(platforms, shift.platform_id)}</span>
                  <Badge variant="outline" className="w-fit">{t(shift.status)}</Badge>
                  <div className="flex flex-col gap-1"><Badge variant="secondary" className="w-fit">{stateLabel}</Badge>{report && report.metrics_confirmed !== true && <span className="text-xs text-muted-foreground">Số liệu chưa xác nhận</span>}</div>
                  <Button type="button" size="sm" variant={state === 'not_started' ? 'default' : 'secondary'} onClick={() => {
                    if (report && readOnlyQueueItem) { openReportDetail(report); setShowForm(false) }
                    else if (report) { setEditingReport(report); setShowForm(true) }
                    else { setInitialShiftId(shift.id); setShowForm(true) }
                  }}>{readOnlyQueueItem ? t('viewDetails') : state === 'not_started' ? t('createFinalReport') : t('continueReport')}</Button>
                </div>
              })}
              <HistoryPagination page={queuePage} pageSize={queuePageSize} total={queueTotal} onPageChange={setQueuePage} onPageSizeChange={size => {
                const nextSize = PAGE_SIZES.find(candidate => candidate === size)
                if (nextSize) { setQueuePageSize(nextSize); setQueuePage(1) }
              }} />
            </>
          )}
        </div>
      </section>

      <section aria-labelledby="created-reports-heading" className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b pb-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 id="created-reports-heading" className="text-lg font-semibold tracking-tight">{t('createdReports')}</h2>
              <Badge variant="secondary" className="font-semibold" data-testid="reports-filtered-total">{reportTotal} báo cáo sau bộ lọc ({filteredReports.length} trang này)</Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">Danh sách các báo cáo livestream đã lập, cập nhật chỉ số hoặc lưu trữ theo quyền phân cấp.</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 self-start sm:self-auto" role="group" aria-label="Tùy chọn chế độ xem">
            <Button
              type="button"
              variant={createdViewMode === 'cards' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setCreatedViewMode('cards')}
              className={`h-8 gap-1.5 text-xs font-medium ${createdViewMode === 'cards' ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs' : ''}`}
              title="Chế độ thẻ (Mặc định cho di động và duyệt nhanh)"
              aria-label="Chế độ thẻ"
              aria-pressed={createdViewMode === 'cards'}
              data-state={createdViewMode === 'cards' ? 'active' : 'inactive'}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Chế độ thẻ</span>
            </Button>
            <Button
              type="button"
              variant={createdViewMode === 'table' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setCreatedViewMode('table')}
              className={`h-8 gap-1.5 text-xs font-medium ${createdViewMode === 'table' ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs' : ''}`}
              title="Chế độ bảng (Đầy đủ cột cho màn hình rộng)"
              aria-label="Chế độ bảng"
              aria-pressed={createdViewMode === 'table'}
              data-state={createdViewMode === 'table' ? 'active' : 'inactive'}
            >
              <TableIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Chế độ bảng</span>
            </Button>
            <Button
              type="button"
              variant={createdViewMode === 'list' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setCreatedViewMode('list')}
              className={`h-8 gap-1.5 text-xs font-medium ${createdViewMode === 'list' ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs' : ''}`}
              title="Chế độ danh sách (Thu gọn)"
              aria-label="Chế độ danh sách"
              aria-pressed={createdViewMode === 'list'}
              data-state={createdViewMode === 'list' ? 'active' : 'inactive'}
            >
              <ListIcon className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Danh sách</span>
            </Button>
            <Button
              type="button"
              variant={createdViewMode === 'calendar' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setCreatedViewMode('calendar')}
              className={`h-8 gap-1.5 text-xs font-medium ${createdViewMode === 'calendar' ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs' : ''}`}
              title="Chế độ lịch theo ca"
              aria-label="Chế độ lịch"
              aria-pressed={createdViewMode === 'calendar'}
              data-state={createdViewMode === 'calendar' ? 'active' : 'inactive'}
            >
              <CalendarDays className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Lịch</span>
            </Button>
          </div>
        </div>
      {createdViewMode !== 'calendar' && filteredReports.length === 0 ? <div className="pane17 py-12 text-center text-muted-foreground">{t('noReports')}</div> : (
        createdViewMode === 'calendar' ? (
          <div className="space-y-3" data-testid="reports-multiview-calendar">
            <div className="flex flex-wrap items-center gap-2" aria-label="Độ chi tiết lịch">
              {(['month', 'week', 'day'] as const).map(scale =>
                <Button key={scale} type="button" size="sm" variant={calendarScale === scale ? 'secondary' : 'outline'}
                  onClick={() => navigate({ reports_calendar_scale: scale === 'month' ? null : scale })}>
                  {scale === 'month' ? 'Tháng' : scale === 'week' ? 'Tuần' : 'Ngày'}
                </Button>)}
            </div>
            {calendarLoading && <p role="status" className="rounded-md border p-5 text-sm text-muted-foreground">Đang tải đủ dữ liệu lịch theo phạm vi quyền và khoảng ngày…</p>}
            {!calendarLoading && Boolean(calendarError) && <div role="alert" className="space-y-2 rounded-md border border-destructive/40 p-4">
              <p className="text-sm">Không thể tải đầy đủ dữ liệu lịch. Không hiển thị dữ liệu phân trang một phần.</p>
              <Button type="button" variant="outline" onClick={() => setCalendarReload(v => v + 1)}>Thử lại</Button>
            </div>}
            {!calendarLoading && !calendarError && calendarData && <>
              <p className="text-xs text-muted-foreground" data-testid="reports-calendar-completeness">
                Đã tải đủ {calendarData.queueTotal} ca chờ xử lý và {calendarData.reportTotal} báo cáo theo khoảng ngày, bộ lọc và quyền hiện tại. Không sử dụng 20 ca của trang hàng đợi.
              </p>
              {calendarData.missingShiftCount > 0 && <p role="status" className="rounded-md border border-amber-300 p-3 text-xs text-amber-700">
                Có {calendarData.missingShiftCount} báo cáo lịch sử không còn ngữ cảnh ca khả dụng để định vị trên lịch. Vẫn có thể xem chúng trong Bảng/Thẻ/Danh sách đã được phân quyền.
              </p>}
              <ReportCalendarGrid date={calendarDate} scale={calendarScale} entries={calendarData.entries} brands={brands} platforms={platforms}
                onSelectDay={day => navigate({ reports_calendar_scale: 'day', reports_calendar_date: day })}
                onSelectEntry={openCalendarEntry} onNavigate={navigateCalendar}/>
            </>}
          </div>
        ) : createdViewMode === 'list' ? (
          <CompactReportRows reports={filteredReports} shiftById={shiftById} brands={brands} platforms={platforms}
            onHistorical={setSelectedHistoricalReport} onView={report => {
              const state = reportQueueDisplayState(report)
              if (state === 'draft' || state === 'reopened') { setEditingReport(report); setShowForm(true) }
              else { setEditingReport(undefined); openReportDetail(report); setShowForm(false) }
            }}/>
        ) : createdViewMode === 'table' ? (
          <>
            {/* Desktop and Tablet Responsive Table (>= md) */}
            <div className="hidden md:block r29-table">
              <div className="tablebox">
              <table className="data w-full text-left text-xs">
                <thead className="bg-muted/50 text-muted-foreground border-b uppercase text-[10px] tracking-wider font-semibold">
                  <tr>
                    <th className="px-3.5 py-2.5">Thời gian</th>
                    <th className="px-3.5 py-2.5">Brand</th>
                    <th className="hidden sm:table-cell px-3.5 py-2.5">Nền tảng</th>
                    <th className="hidden xl:table-cell px-3.5 py-2.5">Chiến dịch</th>
                    <th className="hidden lg:table-cell px-3.5 py-2.5">Nhân sự ca</th>
                    <th className="px-3.5 py-2.5 text-right">Doanh thu</th>
                    <th className="hidden md:table-cell px-3.5 py-2.5 text-right">Đơn hàng</th>
                    <th className="px-3.5 py-2.5 text-center">Trạng thái</th>
                    <th className="px-3.5 py-2.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredReports.map(report => {
                    const shift = shiftById.get(report.shift_id)
                    if (!shift) {
                      const context = historicalContexts[report.id]
                      if (!context) return (
                        <tr key={report.id} className="bg-amber-500/5" data-testid="report-history-context-missing">
                          <td colSpan={9} className="px-3.5 py-2 text-xs text-amber-700">
                            Không thể tải ngữ cảnh lịch sử cho báo cáo {report.id}. Ca gốc không thuộc phạm vi hiện tại.
                          </td>
                        </tr>
                      )
                      const historicalStatus = report.status || (report.metrics_confirmed ? 'confirmed' : 'draft')
                      const historicalRevenue = reportRevenue(report)
                      return (
                        <tr key={report.id} className="hover:bg-muted/20" data-testid="report-historical-read-only">
                          <td className="px-3.5 py-2.5 font-medium whitespace-nowrap">{context.date} <span className="text-[10px] text-muted-foreground block">{context.start_time.slice(0,5)}–{context.end_time.slice(0,5)}</span></td>
                          <td className="px-3.5 py-2.5 font-medium">{nameById(brands, context.brand_id)}</td>
                          <td className="hidden sm:table-cell px-3.5 py-2.5 text-muted-foreground">{nameById(platforms, context.platform_id)}</td>
                          <td className="hidden xl:table-cell px-3.5 py-2.5 text-muted-foreground">{nameById(campaigns, context.campaign_id ?? undefined)}</td>
                          <td className="hidden lg:table-cell px-3.5 py-2.5 text-muted-foreground text-[11px]">—</td>
                          <td className="px-3.5 py-2.5 text-right font-medium">{historicalRevenue == null ? t('noData') : formatCurrency(historicalRevenue)}</td>
                          <td className="hidden md:table-cell px-3.5 py-2.5 text-right font-medium">{report.orders == null ? t('noData') : report.orders.toLocaleString()}</td>
                          <td className="px-3.5 py-2.5 text-center"><Badge variant="outline" className="text-[10px]" title={"Trạng thái: " + historicalStatus}>Lịch sử · Chỉ xem</Badge></td>
                          <td className="px-3.5 py-2.5 text-right">
                            <Button type="button" size="sm" variant="ghost" onClick={() => setSelectedHistoricalReport(report)} className="h-7 px-2 text-xs">
                              <FileText className="mr-1 h-3.5 w-3.5" />Chi tiết
                            </Button>
                          </td>
                        </tr>
                      )
                    }
                    const reportStatus = report.status || (report.metrics_confirmed ? 'confirmed' : 'draft')
                    const revenue = reportRevenue(report)
                    const statusLabel = reportStatus === 'in_review' ? t('inReview') : t(reportStatus)
                    const isEditableDraft = reportStatus === 'draft' || reportStatus === 'reopened'
                    const canRemove = Boolean(currentUser && (hasPermission(currentUser, 'reports.review') || report.submitted_by === currentUser.id))
                    const canArchive = Boolean(currentUser && hasPermission(currentUser, 'audit.restore'))

                    return (
                      <tr key={report.id} className="hover:bg-muted/20">
                        <td className="px-3.5 py-2.5 font-medium whitespace-nowrap">{shift.date} <span className="text-[10px] text-muted-foreground block">{shift.start_time.slice(0,5)}–{shift.end_time.slice(0,5)}</span></td>
                        <td className="px-3.5 py-2.5 font-semibold text-foreground">{nameById(brands, shift.brand_id)}</td>
                        <td className="hidden sm:table-cell px-3.5 py-2.5 text-muted-foreground">{nameById(platforms, shift.platform_id)}</td>
                        <td className="hidden xl:table-cell px-3.5 py-2.5 text-muted-foreground truncate max-w-[140px]">{nameById(campaigns, shift.campaign_id)}</td>
                        <td className="hidden lg:table-cell px-3.5 py-2.5 text-muted-foreground text-[11px] truncate max-w-[150px]">{roleNames(shift, 'host')}</td>
                        <td className="px-3.5 py-2.5 text-right font-medium">{revenue == null ? t('noData') : formatCurrency(revenue)}</td>
                        <td className="hidden md:table-cell px-3.5 py-2.5 text-right font-medium">{report.orders == null ? t('noData') : report.orders.toLocaleString()}</td>
                        <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                          <Badge variant={report.metrics_confirmed ? 'default' : 'secondary'} className={report.metrics_confirmed ? 'bg-green-600/10 text-green-700 hover:bg-green-600/20 text-[10px]' : 'bg-amber-600/10 text-amber-700 hover:bg-amber-600/20 text-[10px]'}>
                            {statusLabel}
                          </Badge>
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant={isEditableDraft ? 'secondary' : 'outline'}
                              className="h-7 px-2.5 text-xs font-medium"
                              data-testid={`report-view-${report.id}`}
                              onClick={() => {
                                if (isEditableDraft) { setEditingReport(report); setShowForm(true) }
                                else openReportDetail(report)
                              }}
                            >
                              {isEditableDraft ? t('continueReport') : t('viewDetails')}
                            </Button>
                            {(canExportReports(currentUser) || ((!report.metrics_confirmed && canRemove) || (report.metrics_confirmed && canArchive))) && (
                              <DropdownMenu>
                                <DropdownMenuTrigger
                                  className="inline-flex items-center justify-center rounded-md border border-input bg-background hover:bg-accent hover:text-accent-foreground h-7 w-7 p-0 shrink-0"
                                  aria-label="Thao tác khác"
                                  title="Thao tác khác"
                                  data-testid={`report-action-menu-${report.id}`}
                                >
                                  <MoreHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="text-xs">
                                  <DropdownMenuItem onClick={() => {
                                    if (isEditableDraft) openReportDetail(report)
                                    else { setEditingReport(report); setShowForm(true) }
                                  }}>
                                    <FileText className="mr-2 h-3.5 w-3.5" />
                                    {isEditableDraft ? 'Xem bản đầy đủ' : 'Chỉnh sửa báo cáo'}
                                  </DropdownMenuItem>
                                  {canExportReports(currentUser) && (
                                    <DropdownMenuItem onClick={() => void runReportExport('report', [report.id])}>
                                      <Download className="mr-2 h-3.5 w-3.5 text-muted-foreground" />
                                      {t('exportExcel')}
                                    </DropdownMenuItem>
                                  )}
                                  {Boolean((!report.metrics_confirmed && canRemove) || (report.metrics_confirmed && canArchive)) && (
                                    <DropdownMenuItem
                                      onClick={() => void requestRemove(report)}
                                      className="text-red-600 focus:text-red-600 focus:bg-red-50"
                                    >
                                      <Trash2 className="mr-2 h-3.5 w-3.5" />
                                      {report.metrics_confirmed ? t('archiveReport') : t('deleteDraftReport')}
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              </div>
            </div>

            {/* Mobile Adaptive Card View (< md) to Prevent Horizontal Page Overflow */}
            <div className="md:hidden space-y-3" data-testid="reports-table-mobile-cards">
              {filteredReports.map(report => {
                const shift = shiftById.get(report.shift_id)
                const revenue = reportRevenue(report)
                const reportStatus = report.status || (report.metrics_confirmed ? 'confirmed' : 'draft')
                const statusLabel = reportStatus === 'in_review' ? t('inReview') : t(reportStatus)
                const isEditableDraft = reportStatus === 'draft' || reportStatus === 'reopened'
                const canRemove = Boolean(currentUser && (hasPermission(currentUser, 'reports.review') || report.submitted_by === currentUser.id))
                const canArchive = Boolean(currentUser && hasPermission(currentUser, 'audit.restore'))

                if (!shift) {
                  return (
                    <div key={report.id} className="pane17 p-3">
                      <p className="text-xs text-muted-foreground">Báo cáo #{report.id}</p>
                    </div>
                  )
                }

                return (
                  <article key={report.id} className="card17 pane17 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 border-b pb-2">
                      <div>
                        <span className="font-semibold text-sm text-foreground">{nameById(brands, shift.brand_id)}</span>
                        <p className="text-[11px] text-muted-foreground">{shift.date} · {shift.start_time.slice(0,5)}–{shift.end_time.slice(0,5)}</p>
                      </div>
                      <Badge variant={report.metrics_confirmed ? 'default' : 'secondary'} className="text-[10px]">
                        {statusLabel}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-muted-foreground block text-[11px]">{t('revenue')}</span>
                        <span className="font-semibold">{revenue == null ? t('noData') : formatCurrency(revenue)}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground block text-[11px]">{t('orders')}</span>
                        <span className="font-semibold">{report.orders == null ? t('noData') : report.orders.toLocaleString()}</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant={isEditableDraft ? 'secondary' : 'default'}
                        className="flex-1 text-xs h-8"
                        data-testid={`report-view-${report.id}`}
                        onClick={() => {
                          if (isEditableDraft) { setEditingReport(report); setShowForm(true) }
                          else openReportDetail(report)
                        }}
                      >
                        {isEditableDraft ? t('continueReport') : t('viewDetails')}
                      </Button>
                      {(canExportReports(currentUser) || ((!report.metrics_confirmed && canRemove) || (report.metrics_confirmed && canArchive))) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            className="inline-flex items-center justify-center rounded-md border border-input bg-background hover:bg-accent h-8 w-8 p-0 shrink-0"
                            aria-label="Thao tác khác"
                          >
                            <MoreHorizontal className="h-4 w-4 text-muted-foreground" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="text-xs">
                            {canExportReports(currentUser) && (
                              <DropdownMenuItem onClick={() => void runReportExport('report', [report.id])}>
                                <Download className="mr-2 h-3.5 w-3.5" />{t('exportExcel')}
                              </DropdownMenuItem>
                            )}
                            {Boolean((!report.metrics_confirmed && canRemove) || (report.metrics_confirmed && canArchive)) && (
                              <DropdownMenuItem
                                onClick={() => void requestRemove(report)}
                                className="text-red-600 focus:text-red-600 focus:bg-red-50"
                              >
                                <Trash2 className="mr-2 h-3.5 w-3.5" />{report.metrics_confirmed ? t('archiveReport') : t('deleteDraftReport')}
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          </>
        ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredReports.map(report => {
            const shift = shiftById.get(report.shift_id)
            if (!shift) {
              const context = historicalContexts[report.id]
              if (!context) return <div key={report.id} className="pane17 border-amber-300 p-4" data-testid="report-history-context-missing">
                <p className="text-sm font-medium">Không thể tải ngữ cảnh lịch sử cho báo cáo này</p>
                <p className="mt-1 text-xs text-muted-foreground">Mã báo cáo: {report.id}. Vui lòng tải lại danh sách, không mở quyền chỉnh sửa ca.</p>
              </div>
              const historicalStatus = report.status || (report.metrics_confirmed ? 'confirmed' : 'draft')
              const historicalRevenue = reportRevenue(report)
              return <article key={report.id} className="card17 pane17 flex flex-col p-4" data-testid="report-historical-read-only">
                <div className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="badge">{context.date}</span>
                    <span className="badge planned">Lịch sử · Chỉ xem</span>
                  </div>
                  <h3 className="mt-2 text-base font-semibold">{nameById(brands,context.brand_id)}</h3>
                  <p className="text-xs text-muted-foreground">
                    {nameById(platforms,context.platform_id)} · {nameById(campaigns,context.campaign_id??undefined)}
                  </p>
                  <p className="text-xs text-muted-foreground">{context.start_time.slice(0,5)}–{context.end_time.slice(0,5)}</p>
                </div>
                <div className="flex flex-1 flex-col gap-3 pt-2">
                  <div className="grid grid-cols-2 gap-2">
                    <Value label={t('revenue')} value={historicalRevenue==null?t('noData'):formatCurrency(historicalRevenue)} />
                    <Value label={t('orders')} value={report.orders==null?t('noData'):report.orders.toLocaleString()} />
                  </div>
                  <p className="text-xs text-muted-foreground">Trạng thái: {historicalStatus}. Ca gốc không thuộc phạm vi chỉnh sửa hiện tại.</p>
                  <Button type="button" size="sm" variant="outline" onClick={()=>setSelectedHistoricalReport(report)}>
                    <FileText className="mr-2 h-4 w-4" />Xem chi tiết báo cáo lịch sử
                  </Button>
                </div>
              </article>
            }
            const reportStatus = report.status || (report.metrics_confirmed ? 'confirmed' : 'draft')
            const revenue = reportRevenue(report)
            const statusLabel = reportStatus === 'in_review' ? t('inReview') : t(reportStatus)
            const isEditableDraft = reportStatus === 'draft' || reportStatus === 'reopened'
            const canRemove = Boolean(currentUser && (hasPermission(currentUser, 'reports.review') || report.submitted_by === currentUser.id))
            const canArchive = Boolean(currentUser && hasPermission(currentUser, 'audit.restore'))
            
            const attentionItems = deriveReportAttention(report.id, reportStatus, shift.date, shift.id)
            
            return (
              <article key={report.id} className="card17 pane17 flex flex-col p-4 transition-shadow hover:shadow-sm">
                <div className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="secondary" className="font-mono text-micro">{shift.date}</Badge>
                    <Badge variant={report.metrics_confirmed ? 'default' : 'secondary'} className={report.metrics_confirmed ? 'bg-green-600/10 text-green-700 hover:bg-green-600/20 dark:text-green-400' : 'bg-amber-600/10 text-amber-700 hover:bg-amber-600/20 dark:text-amber-400'}>
                      {statusLabel}
                    </Badge>
                  </div>
                  <div className="mt-2.5">
                    <h3 className="text-base font-semibold leading-none tracking-tight">{nameById(brands, shift.brand_id)}</h3>
                    <p className="mt-1.5 text-xs text-muted-foreground line-clamp-1">{nameById(platforms, shift.platform_id)} · {nameById(campaigns, shift.campaign_id)}</p>
                  </div>
                </div>
                <div className="flex flex-1 flex-col">
                  <div className="grid grid-cols-2 gap-x-2 gap-y-3 mb-4 flex-1">
                    <Value label={t('revenue')} value={revenue == null ? t('noData') : formatCurrency(revenue)} />
                    <Value label={t('orders')} value={report.orders == null ? t('noData') : report.orders.toLocaleString()} />
                    <Value label={t('host')} value={roleNames(shift, 'host')} />
                    <Value label={t('metricsStatus')} value={report.metrics_confirmed ? t('confirmed') : t('needsReview')} />
                  </div>
                  {attentionItems.length > 0 && (
                    <div className="space-y-2 mb-4">
                      {attentionItems.map(item => <AttentionItem key={item.key} item={item} />)}
                    </div>
                  )}
                  <ActionBar
                    stretch
                    compact
                    collapseAt="sm"
                    className="mt-auto w-full"
                    actions={buildReportActions(
                      {
                        status: reportStatus,
                        canDelete: Boolean((!report.metrics_confirmed && canRemove) || (report.metrics_confirmed && canArchive)),
                        canExport: canExportReports(currentUser),
                      },
                      {
                        onView: () => {
                          if (isEditableDraft) { setEditingReport(report); setShowForm(true) }
                          else openReportDetail(report)
                        },
                        onExport: () => void runReportExport('report', [report.id]),
                        onDelete: () => void requestRemove(report),
                      },
                      {
                        view: isEditableDraft ? t('continueReport') : t('viewDetails'),
                        export: t('exportExcel'),
                        archive: t('archiveReport'),
                        delete: t('deleteDraftReport'),
                      },
                      {
                        export: <Download />,
                        archive: <Trash2 />,
                        delete: <Trash2 />,
                      }
                    )}
                  />
                </div>
              </article>
            )
          })}
        </div>
        )
      )}
      {createdViewMode !== 'calendar' && <HistoryPagination page={reportPage} pageSize={reportPageSize} total={reportTotal} onPageChange={setReportPage} onPageSizeChange={size => { setReportPageSize(size); setReportPage(1) }} />}
      </section>

      {showForm && <ReportFormModal open={showForm} onOpenChange={open => { if (!open) closeReportModal() }} initialReport={editingReport} initialShiftId={initialShiftId} completedShifts={formShifts} brands={brands} platforms={platforms} campaigns={campaigns} users={users} registrations={registrations} onSuccess={() => { void loadData(); closeReportModal() }} />}
      <Dialog open={Boolean(selectedHistoricalReport && loadedIdentity===identity &&
        reports.some(report=>report.id===selectedHistoricalReport.id))}
        onOpenChange={open=>{if(!open)setSelectedHistoricalReport(null)}}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="historical-report-detail-read-only">
          <DialogHeader>
            <DialogTitle>Báo cáo lịch sử · Chỉ xem</DialogTitle>
            <DialogDescription>Quyền xem báo cáo không cấp quyền sửa ca livestream gốc hoặc phân công nhân sự.</DialogDescription>
          </DialogHeader>
          {selectedHistoricalReport && historicalContexts[selectedHistoricalReport.id] && <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 gap-3">
              <div><dt className="text-muted-foreground">Mã báo cáo</dt><dd className="break-all font-medium">{selectedHistoricalReport.id}</dd></div>
              <div><dt className="text-muted-foreground">Ngày ca</dt><dd>{historicalContexts[selectedHistoricalReport.id].date}</dd></div>
              <div><dt className="text-muted-foreground">Giờ live</dt><dd>{historicalContexts[selectedHistoricalReport.id].start_time.slice(0,5)}–{historicalContexts[selectedHistoricalReport.id].end_time.slice(0,5)}</dd></div>
              <div><dt className="text-muted-foreground">Brand</dt><dd>{nameById(brands,historicalContexts[selectedHistoricalReport.id].brand_id)}</dd></div>
              <div><dt className="text-muted-foreground">Platform</dt><dd>{nameById(platforms,historicalContexts[selectedHistoricalReport.id].platform_id)}</dd></div>
              <div><dt className="text-muted-foreground">Trạng thái báo cáo</dt><dd>{selectedHistoricalReport.status||'draft'}</dd></div>
            </dl>
            <div className="grid grid-cols-2 gap-3 rounded-md border p-3">
              <Value label={t('revenue')} value={reportRevenue(selectedHistoricalReport)==null?t('noData'):formatCurrency(reportRevenue(selectedHistoricalReport)!)} />
              <Value label={t('orders')} value={selectedHistoricalReport.orders==null?t('noData'):selectedHistoricalReport.orders.toLocaleString()} />
            </div>
            <section className="space-y-2">
              <h3 className="font-medium">Các chỉ số đã lưu</h3>
              <pre className="max-h-44 overflow-auto rounded-md bg-muted/30 p-3 text-xs whitespace-pre-wrap break-words">{JSON.stringify({
                normalized_metrics:selectedHistoricalReport.normalized_metrics??null,
                platform_metrics:selectedHistoricalReport.platform_metrics??null,
              },null,2)}</pre>
            </section>
            <section className="space-y-2">
              <h3 className="font-medium">Nội dung tổng kết</h3>
              <pre className="max-h-48 overflow-auto rounded-md bg-muted/30 p-3 text-xs whitespace-pre-wrap break-words">{JSON.stringify(selectedHistoricalReport.final_recap??null,null,2)}</pre>
            </section>
            {canExportReports(currentUser) && <Button type="button" variant="outline"
              onClick={()=>void runReportExport('report',[selectedHistoricalReport.id])}>
              <Download className="mr-2 h-4 w-4" />Xuất báo cáo lịch sử
            </Button>}
          </div>}
        </DialogContent>
      </Dialog>
      {selectedReport && modalShift && <ReportDetailModal key={selectedReport.id} open report={selectedReport} shift={modalShift} brands={brands} platforms={platforms} users={users} registrations={registrations} onOpenChange={open => { if (!open) closeReportModal() }} onUpdated={() => { void loadData(); closeReportModal() }} campaigns={campaigns} initialTab={searchParams.get('reports_tab') || searchParams.get('tab') || undefined} />}
      <LifecycleActionDialog open={Boolean(removeTarget)} onOpenChange={open => { if (!open) { setRemoveTarget(null); setRemoveImpact(null) } }} title={removeTarget?.metrics_confirmed ? t('archiveConfirmedReport') : t('deleteUnconfirmedReport')} impact={removeImpact} confirmText={removeTarget?.metrics_confirmed ? t('archive') : t('delete')} onConfirm={removeReport} />
    </div>
  )
}

function EntityFilter({ label, value, options, onChange }: { label: string; value: string[]; options: Array<{ id: string; name: string }>; onChange: (value: string[]) => void }) {
  return <MultiSelectFilter label={label} value={value} onChange={onChange} options={options.map(option => ({ value: option.id, label: option.name }))} />
}

function StatusFilter({ label, value, values, onChange }: { label: string; value: string[]; values: string[]; onChange: (value: string[]) => void }) {
  const { t, translate } = useTranslation()
  return <MultiSelectFilter label={label} value={value} onChange={onChange} options={values.map(status => ({ value: status, label: status === 'in_review' ? t('inReview') : status === 'draft' ? t('draft') : status === 'confirmed' ? t('confirmed') : status === 'reopened' ? t('reopened') : status === 'archived' ? t('archived') : translate(status) }))} />
}

function Value({ label, value }: { label: string; value: string }) {
  return <div><p className="text-micro font-medium uppercase tracking-wider text-muted-foreground">{label}</p><p className="truncate text-sm font-semibold">{value}</p></div>
}

function reportRevenue(report: Report): number | undefined {
  if (typeof report.normalized_metrics?.revenue === 'number') return report.normalized_metrics.revenue
  if (typeof report.platform_metrics?.sales === 'number') return report.platform_metrics.sales
  if (report.revenue != null) return report.revenue
  return report.gmv
}
