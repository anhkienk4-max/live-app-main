'use client'

import { ShiftBrandLogo, shiftBrandStyle } from '@/components/features/brands/BrandLogo'
import * as React from 'react'
import { useRequestSequence } from '@/lib/hooks/useRequestSequence'
import { useListPagination } from '@/lib/hooks/useListPagination'
import { AlertTriangle, BarChart3, Columns3, Download, FileSpreadsheet, List, Plus, RotateCcw, Search } from 'lucide-react'
import { format } from 'date-fns'
import {
  brandService,
  campaignService,
  platformService,
  shiftService,
  swapRequestService,
  userService,
} from '@/lib/services/dataService'
import { Brand, Campaign, DeletionImpact, OperationalRole, Platform, Shift, SwapRequest, SwapStatus, User, UserDirectoryEntry } from '@/lib/types/database.types'
import { hasPermission } from '@/lib/permissions'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { useTranslation, type TranslationKey } from '@/lib/i18n'
import { downloadSwapRequestTemplate, exportSwapsToExcel } from '@/lib/utils/excelUtils'
import { getSwapUiActions, getSwapStatusPresentation, getSwapMutationRefreshCode } from '@/lib/utils/swapUi'
import { deriveSwapAttention } from '@/lib/ui/operational-attention'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { ActionBar } from '@/components/ui/action-bar'
import { buildSwapActions } from '@/lib/ui/action-priority'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MultiSelectFilter } from '@/components/ui/multi-select-filter'
import { useToast } from '@/components/ui/toast'
import { SwapDetailModal } from './SwapDetailModal'
import { SwapRequestFormModal } from './SwapRequestFormModal'
import { LifecycleActionDialog } from '@/components/ui/lifecycle-action-dialog'
import { PageLoadError } from '@/components/ui/page-load-error'
import { HistoryPagination } from '@/components/ui/history-pagination'

type Filters = { start: string; end: string; requesterIds: string[]; brandIds: string[]; campaignIds: string[]; roles: OperationalRole[]; statuses: string[] }
const initialFilters: Filters = { start: '', end: '', requesterIds: [], brandIds: [], campaignIds: [], roles: [], statuses: [] }
export const SWAP_REQUEST_STATUSES = ['pending', 'accepted', 'approved', 'rejected', 'cancelled', 'completed'] as const satisfies readonly SwapStatus[]
type SwapScope = 'all' | 'mine' | 'forMe'

export function SwapRequestList() {
  const { currentUser, loading: userLoading } = useCurrentUser()
  const { t, language } = useTranslation()
  const copy = (vi: string, en: string) => language === 'vi' ? vi : en
  const { toast } = useToast()
  const [swaps, setSwaps] = React.useState<SwapRequest[]>([])
  const [shifts, setShifts] = React.useState<Shift[]>([])
  const [users, setUsers] = React.useState<User[]>([])
  const [directory, setDirectory] = React.useState<UserDirectoryEntry[]>([])
  const [brands, setBrands] = React.useState<Brand[]>([])
  const [platforms, setPlatforms] = React.useState<Platform[]>([])
  const [campaigns, setCampaigns] = React.useState<Campaign[]>([])
  const [filters, setFilters] = React.useState<Filters>(initialFilters)
  const [showForm, setShowForm] = React.useState(false)
  const [selectedSwap, setSelectedSwap] = React.useState<SwapRequest | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [loadError,setLoadError] = React.useState<string | null>(null)
  const [cancelTarget, setCancelTarget] = React.useState<SwapRequest | null>(null)
  const [scope, setScope] = React.useState<SwapScope>('all')
  const [mineMode, setMineMode] = React.useState<'replacement' | 'exchange' | null>(null)
  const [reviewingId, setReviewingId] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState('')
  const [showAdvancedFilters, setShowAdvancedFilters] = React.useState(false)
  const [viewMode, setViewMode] = React.useState<'list' | 'kanban' | 'stats' | 'alerts'>('list')
  const pagination = useListPagination('swaps',20)
  const {page,pageSize,setPage,setPageSize,navigate}=pagination
  const [total,setTotal]=React.useState(0)
  const [counts,setCounts]=React.useState<Record<string,number>>({})
  const encodedFilters=JSON.stringify({scope,search:query,from:filters.start||undefined,to:filters.end||undefined,
    requesterIds:filters.requesterIds,brandIds:filters.brandIds,campaignIds:filters.campaignIds,roles:filters.roles,statuses:filters.statuses})
  const { next, isCurrent, invalidate } = useRequestSequence()
  const identity = currentUser ? currentUser.id + ':' + (currentUser.system_permission ?? currentUser.role) : ''
  const [loadedIdentity, setLoadedIdentity] = React.useState('')
  const openForm = () => {
    if (!currentUser) return
    setShowForm(true)
  }
  const onFormOpenChange = (next: boolean) => {
    setShowForm(next)
  }

  const loadData = React.useCallback(async () => {
    const request=next()
    setLoadError(null)
    try {
    const [result,loadedUsers,loadedBrands,loadedPlatforms,loadedCampaigns,loadedDirectory]=await Promise.all([
      swapRequestService.getPage({page,pageSize,filters:JSON.parse(encodedFilters)}),
      userService.getAll(),brandService.getAll(),platformService.getAll(),campaignService.getAll(),userService.getDirectory(),
    ])
    const ids=[...new Set(result.items.flatMap(swap=>[swap.shift_id,swap.target_shift_id].filter((id):id is string=>!!id)))]
    const loadedShifts=await shiftService.getByIds(ids)
    if(!isCurrent(request))return
    setLoadedIdentity(identity)
    setSwaps(result.items);setTotal(result.total);setCounts(result.counts)
    if(result.page!==page)navigate({swaps_page:String(result.page)},true)
    setShifts(loadedShifts);setUsers(loadedUsers);setBrands(loadedBrands);setPlatforms(loadedPlatforms);setCampaigns(loadedCampaigns);setDirectory(loadedDirectory)
    } catch(error) {if(isCurrent(request))setLoadError(error instanceof Error ? error.message : 'Không thể tải yêu cầu đổi ca')} finally {if(isCurrent(request))setLoading(false)}
  }, [encodedFilters,navigate,page,pageSize,identity,next,isCurrent])
  useShiftChangeRefresh(loadData)
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => { void loadData() })
    return () => { cancelAnimationFrame(frame); invalidate() }
  }, [loadData,invalidate])


  const displayUsers = [...new Map([...directory, ...users].map(user => [user.id, user])).values()]
  const shiftById = new Map(shifts.map(shift => [shift.id, shift]))
  const nameFor = (items: Array<{ id: string; name: string }>, id?: string) => id ? items.find(item => item.id === id)?.name || '—' : '—'
  const userName = (id?: string) => id ? displayUsers.find(user => user.id === id)?.full_name || '—' : '—'
  const roleFor = (swap: SwapRequest): OperationalRole => swap.operational_role || (swap.new_support_id ? 'support' : swap.new_technical_id ? 'technical' : 'host')
  const replacementFor = (swap: SwapRequest) => swap.replacement_staff_id || swap.counterpart_id || swap.new_host_id || swap.new_support_id || swap.new_technical_id
  const filtered=mineMode ? swaps.filter(swap => swap.mode === mineMode) : swaps
  const updateFilters = (next: React.SetStateAction<Filters>) => {
    setFilters(next)
    setPage(1)
  }
  const selectScope = (next: SwapScope) => {
    setScope(next)
    setMineMode(null)
    setFilters(initialFilters)
    setPage(1)
  }
  const safePage=page
  const visibleSwaps=filtered
  const activeSelectedSwap = identity === loadedIdentity && selectedSwap ? swaps.find(swap => swap.id === selectedSwap.id) ?? null : null
  const activeCancelTarget = identity === loadedIdentity && cancelTarget ? swaps.find(swap => swap.id === cancelTarget.id && getSwapUiActions(swap, currentUser).showCancel) ?? null : null
  const exportMaps = {
    users: new Map(displayUsers.map(user => [user.id, user.full_name])),
    brands: new Map(brands.map(brand => [brand.id, brand.name])),
    campaigns: new Map(campaigns.map(campaign => [campaign.id, campaign.name])),
  }
  const exportComplete = async (historyOnly=false) => {
    try {
      const complete=await swapRequestService.getAllFiltered({...JSON.parse(encodedFilters),...(historyOnly?{statuses:['accepted','approved','completed','rejected','cancelled']}: {})})
      const allShifts=await shiftService.getByIds([...new Set(complete.flatMap(swap=>[swap.shift_id,swap.target_shift_id].filter((id):id is string=>!!id)))])
      exportSwapsToExcel(complete,allShifts,exportMaps.users,exportMaps.brands,exportMaps.campaigns,historyOnly?'swap_history.xlsx':undefined)
    } catch(error) {toast({title:t('error'),description:error instanceof Error?error.message:t('validationError'),variant:'destructive'})}
  }
  const runReview = async (swap: SwapRequest, action: 'approve' | 'reject' | 'accept' | 'counterpart_reject') => {
    if (!currentUser || reviewingId || identity !== loadedIdentity || !swaps.some(row => row.id === swap.id)) return
    const permissions = getSwapUiActions(swap, currentUser)
    if (!(action === 'approve' && permissions.showApprove || action === 'reject' && permissions.showReviewerReject || action === 'accept' && permissions.showAccept || action === 'counterpart_reject' && permissions.showCounterpartReject)) return
    setReviewingId(swap.id)
    try {
      if (action === 'accept') await swapRequestService.respond(swap.id, currentUser.id, 'accept', swap.version)
      else if (action === 'counterpart_reject') await swapRequestService.respond(swap.id, currentUser.id, 'reject', swap.version)
      else if (action === 'approve') await swapRequestService.approve(swap.id, currentUser.id, swap.version)
      else await swapRequestService.reject(swap.id, currentUser.id, swap.version)
      toast({ title: t('success'), description: t(action === 'approve' ? 'approved' : action === 'accept' ? 'accepted' : 'rejected'), variant: 'success' })
      await loadData()
    } catch (error) {
      const refreshCode = getSwapMutationRefreshCode(error)
      toast({ title: t('error'), description: refreshCode === 'SWAP_REQUEST_EXPIRED' ? t('swapExpired') : error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
      if (refreshCode) await loadData()
    } finally { setReviewingId(null) }
  }

  const cancelImpact: DeletionImpact | null = activeCancelTarget ? {
    entity_type: 'swap_request',
    entity_id: activeCancelTarget.id,
    entity_name: `Swap request · ${roleFor(activeCancelTarget)}`,
    action: 'soft_delete',
    consequence: 'The pending request will be cancelled and retained in audit history.',
    reversible: false,
    related_records: [{ entity_type: 'shift', entity_id: activeCancelTarget.shift_id, entity_name: shiftById.get(activeCancelTarget.shift_id)?.title || activeCancelTarget.shift_id }],
  } : null

  const cancelSwap = async (reason: string) => {
    if (!currentUser || !activeCancelTarget || identity !== loadedIdentity) return
    try {
      await swapRequestService.cancel(activeCancelTarget.id, currentUser.id, reason, activeCancelTarget.version)
      toast({ title: 'Swap request cancelled', variant: 'success' })
      setCancelTarget(null)
      await loadData()
    } catch (error) {
      const refreshCode = getSwapMutationRefreshCode(error)
      toast({ title: t('error'), description: refreshCode === 'SWAP_REQUEST_EXPIRED' ? t('swapExpired') : error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
      if (refreshCode) {
        setCancelTarget(null)
        await loadData()
      }
      throw error
    }
  }

  if (loadError) return <PageLoadError error={new Error(loadError)} onRetry={() => void loadData()} />

  if (loading || userLoading || identity !== loadedIdentity) {
    return (
      <div className="space-y-3" data-testid="swaps-loading-shell">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold">{t('swapsTitle') || 'Yêu cầu đổi ca'}</h2>
          </div>
        </div>
        <div className="rounded-lg border bg-white p-12 text-center">
          <div className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent mb-2" />
          <p className="text-xs text-muted-foreground">{t('loading') || 'Đang tải yêu cầu đổi ca...'}</p>
        </div>
      </div>
    )
  }
  return <div className="space-y-3">
    <div className="heading">
      <div>
        <h1>{language === 'vi' ? 'Đổi ca' : (t('swapsTitle') || 'Swaps & PASS')}</h1>
        <p id="subtitle">{copy('PASS và hoán đổi phân công · Toàn hệ thống · Asia/Ho_Chi_Minh (ICT)', 'Manage PASS transfers, mutual swaps, and workload compliance · ICT')}</p>
      </div>
      <div id="heading-actions" className="row">
        <a href="/staffing" className="btn">{copy('Điều phối ca', 'Staffing')}</a>
        {currentUser && hasPermission(currentUser, 'swaps.request') && (
          <button type="button" className="btn primary" data-testid="create-swap-btn" onClick={openForm}>
            <Plus aria-hidden="true" /> {copy('Tạo yêu cầu', 'New request')}
          </button>
        )}
      </div>
    </div>

    <div className="ops12 v13 normal14 root16">
      <div className="nav13 panel">
        <nav aria-label={t('status')}>
          <button type="button" aria-pressed={scope === 'all' && !mineMode && filters.statuses.length === 0} onClick={() => selectScope('all')}>
            {t('all')} {counts.all != null && <strong>{counts.all}</strong>}
          </button>
          {(['replacement', 'exchange'] as const).map(value => (
            <button type="button" key={value} aria-pressed={scope === 'mine' && mineMode === value} onClick={() => { setScope('mine'); setMineMode(value); setFilters(initialFilters); setPage(1) }}>
              {value === 'replacement' ? copy('PASS của tôi', 'My Pass') : copy('Đổi ca của tôi', 'My Exchange')}
            </button>
          ))}
          <button type="button" aria-pressed={scope === 'forMe'} onClick={() => selectScope('forMe')}>
            {copy('Gửi cho tôi', 'For me')} <strong>{counts.forMe ?? 0}</strong>
          </button>
        </nav>
        {currentUser && hasPermission(currentUser, 'swaps.export') && (
          <button type="button" className="btn small" onClick={downloadSwapRequestTemplate}>
            <Download aria-hidden="true" /> {copy('Tải biểu mẫu', 'Template')}
          </button>
        )}
      </div>

      <div className="nav14">
        <div className="flow14">
          {([
            ['list', copy('Danh sách', 'List')],
            ['kanban', 'Kanban'],
            ['stats', copy('Thống kê', 'Stats')],
            ['alerts', copy('Cảnh báo', 'Alerts')],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" className={`btn small ${viewMode === id ? 'on14' : 'ghost'}`} aria-pressed={viewMode === id} onClick={() => setViewMode(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="row14">
          {currentUser && hasPermission(currentUser, 'swaps.export') && (
            <>
              <button type="button" className="btn small" disabled={!filtered.length} onClick={() => void exportComplete()}>
                <FileSpreadsheet aria-hidden="true" /> {copy('Xuất Excel', 'Export Excel')}
              </button>
              <button type="button" className="btn small" disabled={!swaps.some(swap => swap.status !== 'pending')} onClick={() => void exportComplete(true)}>
                <Download aria-hidden="true" /> {copy('Xuất lịch sử', 'Export history')}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="metrics12">
        <button type="button" className="panel metric12 blue" onClick={() => selectScope('all')}>
          <i><List aria-hidden="true" /></i>
          <span className="flex flex-col text-left"><span>{copy('Tất cả yêu cầu', 'Total requests')}</span><b className="tnum">{counts.all ?? total}</b></span>
        </button>
        <button type="button" className="panel metric12 orange" onClick={() => { setScope('all'); setMineMode(null); updateFilters(cur => ({ ...cur, statuses: ['pending'] })) }}>
          <i><AlertTriangle aria-hidden="true" /></i>
          <span className="flex flex-col text-left"><span>{copy('Chờ người nhận', 'Pending recipient')}</span><b className="tnum">{counts.pending ?? 0}</b></span>
        </button>
        <button type="button" className="panel metric12 purple" onClick={() => { setScope('all'); setMineMode(null); updateFilters(cur => ({ ...cur, statuses: ['accepted'] })) }}>
          <i><Columns3 aria-hidden="true" /></i>
          <span className="flex flex-col text-left"><span>{copy('Chờ duyệt', 'Pending review')}</span><b className="tnum">{swaps.filter(s => s.status === 'accepted').length}</b></span>
        </button>
        <button type="button" className="panel metric12 green" onClick={() => { setScope('all'); setMineMode(null); updateFilters(cur => ({ ...cur, statuses: ['approved', 'completed'] })) }}>
          <i><BarChart3 aria-hidden="true" /></i>
          <span className="flex flex-col text-left"><span>{copy('Đã duyệt', 'Approved')}</span><b className="tnum">{swaps.filter(s => s.status === 'approved' || s.status === 'completed').length}</b></span>
        </button>
      </div>

      <section className="panel board12">
        <div className="bar13 mainBar13">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
            <Input aria-label="Search swaps" className="h-8 pl-8 text-xs" placeholder={copy('Tìm mã, người gửi, lý do…', 'Search request, shift, or staff')} value={query} onChange={event => { setQuery(event.target.value); setPage(1) }} />
          </div>
          <MultiSelectFilter label={t('role')} value={filters.roles} options={(['host','support','technical'] as OperationalRole[]).map(role => ({ value: role, label: t(role) }))} onChange={value => updateFilters(current => ({ ...current, roles: value as OperationalRole[] }))} />
          <MultiSelectFilter label={t('status')} value={filters.statuses} options={SWAP_REQUEST_STATUSES.map(status => ({ value: status, label: t(status) }))} onChange={value => updateFilters(current => ({ ...current, statuses: value }))} />
          <button type="button" className="btn small" aria-expanded={showAdvancedFilters} onClick={() => setShowAdvancedFilters(v => !v)}>
            {copy('Bộ lọc', 'Filters')}
          </button>
          <button type="button" className="btn small" onClick={() => updateFilters(initialFilters)}>
            <RotateCcw aria-hidden="true" /> {copy('Đặt lại', 'Reset')}
          </button>
        </div>

        {showAdvancedFilters && (
          <div className="grid gap-2.5 border-t border-slate-100 p-3 md:grid-cols-5">
            <label className="text-xs font-medium">{t('startDate')}<Input className="mt-1 h-8" type="date" value={filters.start} onChange={event => updateFilters(current => ({ ...current, start: event.target.value }))} /></label>
            <label className="text-xs font-medium">{t('endDate')}<Input className="mt-1 h-8" type="date" value={filters.end} onChange={event => updateFilters(current => ({ ...current, end: event.target.value }))} /></label>
            <EntityFilter label={t('requester')} value={filters.requesterIds} options={displayUsers.map(user => ({ id: user.id, name: user.full_name }))} onChange={value => updateFilters(current => ({ ...current, requesterIds: value }))} />
            <EntityFilter label={t('brand')} value={filters.brandIds} options={brands} onChange={value => updateFilters(current => ({ ...current, brandIds: value }))} />
            <EntityFilter label={t('campaign')} value={filters.campaignIds} options={campaigns} onChange={value => updateFilters(current => ({ ...current, campaignIds: value }))} />
          </div>
        )}
      </section>
    </div>

    {mineMode && <p className="text-xs text-muted-foreground">{copy('Yêu cầu của tôi', 'My requests')} · {page}/{Math.max(1, Math.ceil(total / pageSize))} · {copy('Lọc loại yêu cầu trên trang này', 'Request type filtered on this page')}</p>}

    {viewMode === 'kanban' && (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4" data-testid="swaps-v40-kanban">
        {([
          { title: copy('Chờ người nhận', 'Pending recipient'), statuses: ['pending'], tone: 'border-amber-200 bg-amber-50/40' },
          { title: copy('Chờ duyệt', 'Pending review'), statuses: ['accepted'], tone: 'border-purple-200 bg-purple-50/40' },
          { title: copy('Hoàn tất', 'Completed'), statuses: ['approved', 'completed'], tone: 'border-emerald-200 bg-emerald-50/40' },
          { title: copy('Từ chối / Đóng', 'Rejected / Closed'), statuses: ['rejected', 'cancelled'], tone: 'border-slate-200 bg-slate-50/50' },
        ] as const).map(col => {
          const cards = visibleSwaps.filter(s => (col.statuses as readonly string[]).includes(s.status))
          return (
            <section key={col.title} className={`rounded-[10px] border p-2.5 space-y-2 ${col.tone}`}>
              <div className="flex items-center justify-between px-1">
                <h3 className="text-[12.5px] font-bold text-[#0f172a]">{col.title}</h3>
                <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[#475569] border border-[#e2e8f0] tnum">{cards.length}</span>
              </div>
              {cards.length === 0 ? (
                <p className="py-6 text-center text-[11.5px] text-[#64748b]">{copy('Không có thẻ', 'Empty')}</p>
              ) : cards.map(swap => {
                const shift = shiftById.get(swap.shift_id)
                if (!shift) return null
                return (
                  <article key={swap.id} className="v40-card p-3 space-y-1.5 bg-white">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#2563eb]">{swap.mode === 'exchange' ? 'Đổi ca' : 'PASS'} · {t(roleFor(swap))}</span>
                      <span className="text-[#64748b] tnum">{shift.date}</span>
                    </div>
                    <div className="text-[12.5px] font-bold text-[#0f172a] truncate">{shift.title}</div>
                    <div className="text-[11.5px] text-[#475569] truncate">
                      {userName(swap.requester_id)} → {userName(replacementFor(swap) || swap.counterpart_id || '')}
                    </div>
                    <div className="pt-1 flex justify-end">
                      <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setSelectedSwap(swap)}>
                        {t('viewDetails')}
                      </Button>
                    </div>
                  </article>
                )
              })}
            </section>
          )
        })}
      </div>
    )}

    {viewMode === 'stats' && (
      <section className="zp p-0 overflow-hidden" data-testid="swaps-v40-stats">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] px-3.5 py-2.5">
          <div>
            <h3 className="text-[13.5px] font-bold text-[#0f172a]">{copy('Thống kê tần suất PASS / Đổi ca', 'PASS & Swap Frequency Statistics')}</h3>
            <p className="text-[11.5px] text-[#64748b]">{copy('Theo dõi số đơn và tỷ lệ duyệt trong phạm vi trang hiện tại', 'Tracks counts and approval outcomes in current page scope')}</p>
          </div>
        </div>
        {(() => {
          const byUser = new Map<string, SwapRequest[]>()
          for (const s of visibleSwaps) {
            const arr = byUser.get(s.requester_id) ?? []
            arr.push(s)
            byUser.set(s.requester_id, arr)
          }
          const rows = [...byUser.entries()].sort((a, b) => b[1].length - a[1].length)
          if (!rows.length) return <p className="p-6 text-center text-[13px] text-[#64748b]">{t('noSwaps')}</p>
          return (
            <div className="v40-table-scroll">
              <table className="v40-table w-full text-left border-collapse">
                <thead className="border-b border-[#e2e8f0] text-[11.5px] font-semibold text-[#475569]">
                  <tr>
                    <th className="px-3.5 py-2">{t('requester')}</th>
                    <th className="px-3.5 py-2 text-right">{copy('Tổng yêu cầu', 'Total')}</th>
                    <th className="px-3.5 py-2 text-right">PASS</th>
                    <th className="px-3.5 py-2 text-right">{copy('Đã duyệt', 'Approved')}</th>
                    <th className="px-3.5 py-2 text-right">{copy('Từ chối / Hủy', 'Rejected / Cancelled')}</th>
                    <th className="px-3.5 py-2">{copy('Cờ lưu ý', 'Notice')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f1f5f9]">
                  {rows.map(([uid, items]) => {
                    const passCount = items.filter(x => x.mode !== 'exchange').length
                    const ok = items.filter(x => x.status === 'approved' || x.status === 'completed').length
                    const bad = items.filter(x => x.status === 'rejected' || x.status === 'cancelled').length
                    return (
                      <tr key={uid} className="hover:bg-[#f8fafc]">
                        <td className="px-3.5 py-2 font-semibold text-[#0f172a]">{userName(uid)}</td>
                        <td className="px-3.5 py-2 text-right tnum">{items.length}</td>
                        <td className="px-3.5 py-2 text-right tnum">{passCount}</td>
                        <td className="px-3.5 py-2 text-right font-semibold text-emerald-700 tnum">{ok}</td>
                        <td className="px-3.5 py-2 text-right text-red-600 tnum">{bad}</td>
                        <td className="px-3.5 py-2">
                          {passCount >= 3 ? (
                            <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">{copy('Tần suất cao (≥ 3)', 'High frequency (≥ 3)')}</span>
                          ) : (
                            <span className="text-[11.5px] text-[#64748b]">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )
        })()}
      </section>
    )}

    {viewMode === 'alerts' && (
      <section className="zp space-y-3" data-testid="swaps-v40-alerts">
        <div className="border-b border-[#e2e8f0] pb-2">
          <h3 className="text-[13.5px] font-bold text-[#0f172a]">{copy('Cảnh báo yêu cầu đang mở', 'Active Swap & PASS Deadline Alerts')}</h3>
          <p className="text-[11.5px] text-[#64748b]">{copy('Các yêu cầu đang chờ phản hồi hoặc chờ duyệt cần xử lý sớm', 'Pending recipient or review items needing attention')}</p>
        </div>
        {(() => {
          const active = visibleSwaps.filter(s => s.status === 'pending' || s.status === 'accepted')
          if (!active.length) return <p className="py-6 text-center text-[13px] text-[#64748b]">{copy('Không có yêu cầu nào đang chờ xử lý trên trang này.', 'No active requests pending on this page.')}</p>
          return (
            <div className="space-y-2">
              {active.map(swap => {
                const shift = shiftById.get(swap.shift_id)
                return (
                  <div key={swap.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-amber-200 bg-amber-50/50 px-3 py-2">
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-bold text-[#0f172a] truncate">{shift?.title || swap.shift_id} · {t(roleFor(swap))}</div>
                      <div className="text-[11px] text-[#64748b]">
                        {userName(swap.requester_id)} → {userName(replacementFor(swap) || swap.counterpart_id || '')} · {shift?.date || '—'}
                      </div>
                    </div>
                    <Button type="button" size="sm" variant="outline" className="h-7 bg-white text-xs" onClick={() => setSelectedSwap(swap)}>
                      {t('viewDetails')}
                    </Button>
                  </div>
                )
              })}
            </div>
          )
        })()}
      </section>
    )}

    <section className={`zp ${viewMode === 'list' ? 'overflow-hidden border-slate-200 shadow-none' : 'hidden'}`}><div className="p-0"><div className="overflow-x-auto"><table className="w-full min-w-[980px] text-xs"><thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500"><tr>{[copy('Ca và yêu cầu','Shift & request'),copy('Người yêu cầu','Requester'),copy('Người nhận','Replacement'),copy('Vai trò / hình thức','Role / mode'),copy('Lý do','Reason'),t('status'),copy('Ngày tạo','Created'),t('actions')].map(label=><th key={label} className="px-3 py-2.5 font-semibold">{label}</th>)}</tr></thead><tbody>{filtered.length === 0 ? <tr><td colSpan={8} className="px-3 py-12 text-center text-sm text-muted-foreground">{t('noSwaps')}</td></tr> : visibleSwaps.map(swap => {
      const shift = shiftById.get(swap.shift_id)
      if (!shift) return null
      const actions = getSwapUiActions(swap, currentUser)
      const statusPresentation = getSwapStatusPresentation(swap.status, swap.approval_history)
      const attentionItems = deriveSwapAttention({swapId:swap.id,status:swap.status,actorHasValidAction:actions.showAccept || actions.showCounterpartReject || actions.showApprove || actions.showReviewerReject})
      return <tr key={swap.id} className="border-t border-slate-100 align-top hover:bg-slate-50/70" style={shiftBrandStyle(shift.brand_id, brands.find(b => b.id === shift.brand_id))} data-shift-brand={shift.brand_id}>
        <td className="max-w-[280px] px-3 py-2.5"><button type="button" onClick={()=>setSelectedSwap(swap)} title={shift.title} aria-label={shift.title} className="flex max-w-full min-w-0 items-center gap-2 text-left font-semibold text-primary"><span aria-hidden="true" className="inline-flex shrink-0"><ShiftBrandLogo brandId={shift.brand_id} brand={brands.find(b => b.id === shift.brand_id)} size={24} /></span><span className="min-w-0 truncate">{shift.title}</span></button><p title={swap.id} className="max-w-[220px] truncate text-[10px] text-muted-foreground">{swap.id}</p><p className="mt-1 text-[10px]">{shift.date} / {formatShiftTimeRange(shift)}</p><p className="max-w-[230px] truncate text-[10px] text-muted-foreground" title={`${shift.studio || ''} / ${nameFor(brands,shift.brand_id)} / ${nameFor(platforms,shift.platform_id)} / ${nameFor(campaigns,shift.campaign_id)}`}>{shift.studio || '—'} / {nameFor(platforms,shift.platform_id)}</p></td>
        <td className="px-3 py-2.5"><span className="font-medium">{userName(swap.requester_id)}</span>{swap.original_staff_id && swap.original_staff_id !== swap.requester_id && <p className="text-[10px] text-muted-foreground">{t('originalStaff')}: {userName(swap.original_staff_id)}</p>}</td>
        <td className="p-3">
          {userName(replacementFor(swap) || swap.counterpart_id || '')}
          {swap.mode==='exchange' && <p className="text-xs text-muted-foreground">{t('targetShift')}: {shiftById.get(swap.target_shift_id || '')?.title || swap.target_shift_id || '—'}</p>}
          {swap.counterpart_registration_id && <p className="text-[9px] font-mono text-muted-foreground/80 truncate max-w-[140px]" title={swap.counterpart_registration_id}>Target Reg: {swap.counterpart_registration_id.slice(0, 8)}...</p>}
        </td>
        <td className="px-3 py-2.5">
          {t(roleFor(swap))}
          <p className="text-[10px] text-muted-foreground">{swap.mode || 'replacement'}</p>
          {swap.source_registration_id && <p className="text-[9px] font-mono text-muted-foreground/80 truncate max-w-[120px]" title={swap.source_registration_id}>Reg: {swap.source_registration_id.slice(0, 8)}...</p>}
        </td>
        <td className="max-w-[160px] px-3 py-2.5"><p title={swap.reason} className="max-w-[160px] truncate text-[11px] text-muted-foreground">{swap.reason}</p></td>
        <td className="px-3 py-2.5"><Badge variant={statusPresentation.tone === 'success' ? 'success' : statusPresentation.tone === 'danger' ? 'danger' : statusPresentation.tone === 'warning' ? 'warning' : statusPresentation.tone === 'info' ? 'info' : 'outline'} className="text-[10px]">{t(statusPresentation.label)}</Badge>{attentionItems.map(item=><p key={item.key} className="mt-1 text-[10px] text-muted-foreground">{t(item.label as TranslationKey)}</p>)}</td>
        <td className="whitespace-nowrap px-3 py-2.5 text-[10px] text-muted-foreground">{format(new Date(swap.created_at),'dd/MM/yyyy HH:mm')}</td>
        <td className="px-3 py-2.5">                  <ActionBar
                    direction="row"
                    compact
                    collapseAt="md"
                    actions={buildSwapActions(
                      actions,
                      {
                        onViewDetails: () => setSelectedSwap(swap),
                        onAccept: actions.showAccept ? () => void runReview(swap, 'accept') : undefined,
                        onCounterpartReject: actions.showCounterpartReject ? () => void runReview(swap, 'counterpart_reject') : undefined,
                        onApprove: actions.showApprove ? () => void runReview(swap, 'approve') : undefined,
                        onReviewerReject: actions.showReviewerReject ? () => void runReview(swap, 'reject') : undefined,
                        onCancel: actions.showCancel ? () => setCancelTarget(swap) : undefined,
                      },
                      {
                        viewDetails: t('viewDetails'),
                        accept: t('accept'),
                        reject: t('reject'),
                        approve: t('approve'),
                        reviewerReject: t('reject'),
                        cancel: t('cancelRegistration'),
                      }
                    )}
                  /></td>
      </tr>
    })}</tbody></table></div><HistoryPagination page={safePage} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} /></div></section>


    {showForm && currentUser && <SwapRequestFormModal key={currentUser.id} open={showForm} onOpenChange={onFormOpenChange} brands={brands} platforms={platforms}
      onSuccess={() => { void loadData(); onFormOpenChange(false) }} />}
    {activeSelectedSwap && shiftById.get(activeSelectedSwap.shift_id) && <SwapDetailModal open swap={activeSelectedSwap} shift={shiftById.get(activeSelectedSwap.shift_id)!} requester={displayUsers.find(user => user.id === activeSelectedSwap.requester_id)!} newHost={displayUsers.find(user => user.id === replacementFor(activeSelectedSwap))} brands={brands} platforms={platforms} showParticipantActions={getSwapUiActions(activeSelectedSwap, currentUser).showAccept} showReviewerActions={getSwapUiActions(activeSelectedSwap, currentUser).showReviewerReject} onAccept={() => runReview(activeSelectedSwap, 'accept')} onParticipantReject={() => runReview(activeSelectedSwap, 'counterpart_reject')} onOpenChange={open => !open && setSelectedSwap(null)} onApprove={() => runReview(activeSelectedSwap, 'approve')} onReject={() => runReview(activeSelectedSwap, 'reject')} />}
    <LifecycleActionDialog open={Boolean(activeCancelTarget)} onOpenChange={open => !open && setCancelTarget(null)} title="Cancel swap request" impact={cancelImpact} confirmText="Cancel request" onConfirm={cancelSwap} />
  </div>
}

function EntityFilter({ label, value, options, onChange }: { label: string; value: string[]; options: Array<{ id: string; name: string }>; onChange: (value: string[]) => void }) {
  return <MultiSelectFilter label={label} value={value} options={options.map(option => ({ value: option.id, label: option.name }))} onChange={onChange} />
}
