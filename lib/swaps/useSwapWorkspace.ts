'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useListPagination } from '@/lib/hooks/useListPagination'
import { useRequestSequence } from '@/lib/hooks/useRequestSequence'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { useTranslation } from '@/lib/i18n'
import { hasPermission } from '@/lib/permissions'
import { brandService, campaignService, platformService, shiftService, swapRequestService, userService } from '@/lib/services/dataService'
import { localListPage, type ListFilters } from '@/lib/services/operationsPageService'
import type { SwapRequest, SwapStatus } from '@/lib/types/database.types'
import { downloadSwapRequestTemplate, exportSwapsToExcel } from '@/lib/utils/excelUtils'
import { getSwapMutationRefreshCode, getSwapUiActions } from '@/lib/utils/swapUi'
import { useToast } from '@/components/ui/toast'

export const SWAP_REQUEST_STATUSES = ['pending', 'accepted', 'approved', 'rejected', 'cancelled', 'completed'] as const satisfies readonly SwapStatus[]
export type SwapScope = 'all' | 'replacement' | 'exchange' | 'forMe'
export type SwapAction = 'accept' | 'counterpart_reject' | 'approve' | 'reject' | 'cancel'
export type SwapView = 'list' | 'kanban' | 'stats' | 'alerts'

const historyStatuses = ['accepted', 'approved', 'completed', 'rejected', 'cancelled']
const permissions = {
  accept: 'showAccept',
  counterpart_reject: 'showCounterpartReject',
  approve: 'showApprove',
  reject: 'showReviewerReject',
  cancel: 'showCancel',
} as const

export const swapRole = (swap: SwapRequest) => swap.operational_role ?? (swap.new_support_id ? 'support' : swap.new_technical_id ? 'technical' : 'host')
export const swapRecipient = (swap: SwapRequest) => swap.replacement_staff_id || swap.counterpart_id || swap.new_host_id || swap.new_support_id || swap.new_technical_id

function byMode(items: SwapRequest[], scope: SwapScope) {
  return scope === 'exchange' || scope === 'replacement'
    ? items.filter(swap => (swap.mode ?? 'replacement') === scope)
    : items
}

export function useSwapWorkspace() {
  const { currentUser, loading: userLoading } = useCurrentUser()
  const { t, language } = useTranslation()
  const { toast } = useToast()
  const { page, pageSize, setPage, setPageSize, navigate, params } = useListPagination('swaps', 20)
  const [mode, setMode] = useState<'' | 'replacement' | 'exchange'>('')
  const [scope, setScope] = useState<SwapScope>('all')
  const [view, setView] = useState<SwapView>('list')
  const [filters, setFilters] = useState<ListFilters>({})
  const [dialog, setDialog] = useState<{ owner: string; id: string } | null>(null)
  const [creating, setCreating] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const mutationLock = useRef(false)
  const exportLock = useRef(false)
  const { next, isCurrent, invalidate } = useRequestSequence()
  const owner = currentUser ? [currentUser.id, currentUser.system_permission ?? currentUser.role].join(':') : ''
  const canCreate = Boolean(currentUser && hasPermission(currentUser, 'swaps.request'))
  const canExport = Boolean(currentUser && hasPermission(currentUser, 'swaps.export'))
  const validRange = !filters.from || !filters.to || filters.from <= filters.to
  const encoded = JSON.stringify({ ...filters, scope: scope === 'replacement' || scope === 'exchange' ? 'mine' : scope })
  const completeScope = Boolean(mode) || scope === 'replacement' || scope === 'exchange' || view === 'stats' || view === 'alerts'
  const requestKey = JSON.stringify([owner, encoded, scope, mode, completeScope, page, pageSize])

  const load = useCallback(async (sequence: ReturnType<typeof next>) => {
    if (!owner || !validRange) return
    const query: ListFilters = JSON.parse(encoded)
    const [result, users, directory, brands, platforms, campaigns, complete, approved] = await Promise.all([
      swapRequestService.getPage({ page: completeScope ? 1 : page, pageSize, filters: query }),
      userService.getAll(), userService.getDirectory(), brandService.getAll(), platformService.getAll(), campaignService.getAll(),
      completeScope ? swapRequestService.getAllFiltered(query) : Promise.resolve(null),
      swapRequestService.getPage({
        page: 1, pageSize: 10,
        filters: { from: query.from, to: query.to, brandIds: query.brandIds, campaignIds: query.campaignIds, statuses: ['approved'] },
      }).then(result => result.total),
    ])
    const full = complete ? byMode(byMode(complete, scope), mode || 'all') : null
    const visible = full && view !== 'stats' && view !== 'alerts' ? localListPage(full, { page, pageSize }) : result
    const items = full && (view === 'stats' || view === 'alerts') ? full : visible.items
    const shifts = await shiftService.getByIds([...new Set(items.flatMap(swap => [swap.shift_id, swap.target_shift_id]).filter((id): id is string => Boolean(id)))])
    if (!isCurrent(sequence)) return
    if (view !== 'stats' && view !== 'alerts' && visible.page !== page) navigate({ swaps_page: String(visible.page) }, true)
    return {
      owner, items, shifts, brands, campaigns, platforms, total: full?.length ?? result.total,
      users: [...new Map([...directory, ...users].map(user => [user.id, user])).values()],
      counts: {
        all: result.counts.all ?? result.total, pending: result.counts.pending ?? 0, forMe: result.counts.forMe ?? 0,
        review: Math.max(0, (result.counts.accepted ?? 0) - approved),
        done: approved + (result.counts.completed ?? 0),
      },
    }
  }, [isCurrent, owner, validRange, encoded, page, pageSize, completeScope, scope, mode, view, navigate])

  const [snapshot, setSnapshot] = useState<{ key: string; data?: Awaited<ReturnType<typeof load>>; error?: string }>()
  const refresh = useCallback(async () => {
    const sequence = next()
    try {
      const data = await load(sequence)
      if (data) setSnapshot({ key: requestKey, data })
    } catch (error) {
      if (isCurrent(sequence)) setSnapshot(prev => ({ data: prev?.data, key: requestKey, error: error instanceof Error ? error.message : t('validationError') }))
    }
  }, [load, requestKey, t, next, isCurrent])
  useEffect(() => {
    const frame = requestAnimationFrame(() => { void refresh() })
    return () => { cancelAnimationFrame(frame); invalidate() }
  }, [refresh, invalidate])
  useShiftChangeRefresh(refresh)

  const data = snapshot?.key === requestKey && !snapshot.error ? snapshot.data : null
  const catalog = snapshot?.data?.owner === owner ? snapshot.data : null
  const error = snapshot?.key === requestKey ? snapshot.error : null
  const requested = params.get('swap_id')
  const selection = dialog?.owner === owner ? data?.items.find(item => item.id === dialog.id)
    : !dialog && requested && data?.owner === owner ? data.items.find(item => item.id === requested) : undefined

  function changeFilters(next: ListFilters) {
    setFilters(next)
    setPage(1)
  }

  function selectScope(next: SwapScope) {
    setMode('')
    setScope(next)
    changeFilters({})
  }

  function selectStatus(statuses: SwapStatus[]) {
    setScope('all')
    setView('list')
    changeFilters({ ...filters, statuses })
  }

  async function runAction(swap: SwapRequest, action: SwapAction, reason = '') {
    if (!currentUser || !data?.items.some(item => item.id === swap.id && item.version === swap.version) || mutationLock.current) return false
    if (!getSwapUiActions(swap, currentUser)[permissions[action]]) return false
    mutationLock.current = true
    setBusy(true)
    try {
      const result = action === 'accept' || action === 'counterpart_reject'
        ? await swapRequestService.respond(swap.id, currentUser.id, action === 'accept' ? 'accept' : 'reject', swap.version)
        : action === 'approve'
          ? await swapRequestService.approve(swap.id, currentUser.id, swap.version)
          : action === 'reject'
            ? await swapRequestService.reject(swap.id, currentUser.id, swap.version)
            : await swapRequestService.cancel(swap.id, currentUser.id, reason, swap.version)
      if (!result) throw new Error(t('validationError'))
      toast({ title: t('success'), description: t(action === 'cancel' ? 'cancelled' : action === 'accept' ? 'accepted' : action === 'approve' ? 'approved' : 'rejected'), variant: 'success' })
      await refresh()
      return true
    } catch (error) {
      const refreshCode = getSwapMutationRefreshCode(error)
      toast({ title: t('error'), description: refreshCode === 'SWAP_REQUEST_EXPIRED' ? t('swapExpired') : error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
      if (refreshCode) await refresh()
      return false
    } finally {
      mutationLock.current = false
      setBusy(false)
    }
  }

  async function download(historyOnly = false) {
    if (!canExport || !data || exportLock.current) return
    exportLock.current = true
    setExporting(true)
    try {
      const query: ListFilters = JSON.parse(encoded)
      const statuses = historyOnly ? historyStatuses : query.statuses
      const items = byMode(byMode(await swapRequestService.getAllFiltered({ ...query, statuses }), scope), mode || 'all')
      const shifts = await shiftService.getByIds([...new Set(items.flatMap(swap => [swap.shift_id, swap.target_shift_id]).filter((id): id is string => Boolean(id)))])
      exportSwapsToExcel(items, shifts, new Map(data.users.map(user => [user.id, user.full_name])),
        new Map(data.brands.map(brand => [brand.id, brand.name])),
        new Map(data.campaigns.map(campaign => [campaign.id, campaign.name])), historyOnly ? 'swap_history.xlsx' : undefined)
    } catch (error) {
      toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
    } finally {
      exportLock.current = false
      setExporting(false)
    }
  }

  return {
    mode, selectMode(value: string) {
      setMode(value === 'replacement' || value === 'exchange' ? value : '')
      setPage(1)
    },
    currentUser, userLoading, data, catalog, error, refresh, scope, selectScope, view, setView, selectStatus,
    filters, changeFilters, validRange, page, pageSize, setPage, setPageSize, language, t,
    selection, select: (swap?: SwapRequest) => {
      if (!swap && requested) navigate({swap_id:null},true)
      setDialog(swap ? { owner, id: swap.id } : null)
    },
    canCreate, creating: creating === owner && canCreate, setCreating: (open: boolean) => setCreating(open && canCreate ? owner : null),
    canExport, download, downloadTemplate: downloadSwapRequestTemplate, exporting, runAction, busy,
  }
}
