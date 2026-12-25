'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useListPagination } from '@/lib/hooks/useListPagination'
import { notificationService } from '@/lib/services/notificationService'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import { pageRange } from '@/lib/utils/pagination'
import type { AppNotification, NotificationSeverity, NotificationType } from '@/lib/types/database.types'
import type { ListQuery } from '@/lib/services/operationsPageService'

export const inboxGroups = {
  shifts: ['registration_submitted', 'shift_assigned', 'staffing_approval', 'staffing_rejection'],
  swaps: ['swap_request', 'swap_accepted', 'swap_rejected', 'swap_approved'],
  reports: ['report_submitted', 'report_reviewed'],
  system: ['account_request_submitted', 'import_completed', 'import_warning', 'import_failure', 'system'],
} as const satisfies Record<string, readonly NotificationType[]>

export const actionTypes = new Set<NotificationType>(['account_request_submitted', 'registration_submitted', 'swap_request', 'report_submitted'])
export const needsAttention = (item: AppNotification) => item.severity === 'warning' || item.severity === 'error'

type Group = keyof typeof inboxGroups | ''
type Status = 'all' | 'unread' | 'read'
type DateRange = '' | 'today' | 'week'
interface Filters {
  group: Group
  status: Status
  search: string
  type: NotificationType | ''
  severity: NotificationSeverity | ''
  when: DateRange
  attention: boolean
  action: boolean
}
const defaults: Filters = { group: '', status: 'all', search: '', type: '', severity: '', when: '', attention: false, action: false }
type InboxPage = Awaited<ReturnType<typeof notificationService.getPage>>
type Snapshot = { key: string; data: InboxPage } | { key: string; error: true }

async function fetchInbox(query: ListQuery, filters: Filters, signal: AbortSignal): Promise<InboxPage> {
  if (!filters.when && !filters.severity && !filters.attention) return notificationService.getPage(query, signal)
  // The collection contract has no date/severity fields. Apply those filters to
  // all authorized matching pages before slicing, so pagination stays truthful.
  const scanQuery: ListQuery = { ...query, page: 1, pageSize: 50 }
  const first = await notificationService.getPage(scanQuery, signal)
  const day = new Date()
  const today = getCurrentBusinessDate('Asia/Ho_Chi_Minh', day)
  const start = filters.when === 'week'
    ? getCurrentBusinessDate('Asia/Ho_Chi_Minh', new Date(day.getTime() - 6 * 86_400_000)) : today
  const found = new Map<string, AppNotification>()
  function collect(items: AppNotification[]) {
    for (const item of items) {
      if (filters.severity && item.severity !== filters.severity) continue
      if (filters.attention && !needsAttention(item)) continue
      if (filters.when) {
        const time = new Date(item.created_at)
        if (Number.isNaN(time.getTime())) continue
        const businessDay = getCurrentBusinessDate('Asia/Ho_Chi_Minh', time)
        if (businessDay < start || businessDay > today) continue
      }
      found.set(item.id, item)
    }
  }
  collect(first.items)
  for (let page = 2; page <= Math.ceil(first.total / scanQuery.pageSize); page++) {
    const next = await notificationService.getPage({ ...scanQuery, page }, signal)
    if (next.page !== page) break
    collect(next.items)
  }
  const range = pageRange(found.size, query.page, query.pageSize)
  return { ...first, total: found.size, page: range.page, pageSize: query.pageSize, items: [...found.values()].slice(range.from ? range.from - 1 : 0, range.to) }
}

export function useInbox(userId: string) {
  const [filters, setFilters] = useState(defaults)
  const [revision, setRevision] = useState(0)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<'read' | 'all' | 'failed' | null>(null)
  const writing = useRef(false)
  const { page, pageSize, setPage, setPageSize } = useListPagination('notifications', 20)
  const refresh = useCallback(() => setRevision(value => value + 1), [])
  const key = JSON.stringify([userId, filters, page, pageSize, revision])

  useEffect(() => {
    const controller = new AbortController()
    const available = filters.group ? [...inboxGroups[filters.group]] : null
    const types = filters.type ? [filters.type] : available
    const actionable = filters.action ? (types ?? [...actionTypes]).filter(type => actionTypes.has(type)) : types
    const query: ListQuery = {
      page, pageSize,
      filters: { search: filters.search, statuses: filters.status === 'all' ? [] : [filters.status], types: actionable ?? undefined },
    }
    async function load() {
      try {
        const data = actionable?.length === 0
          ? await notificationService.getPage({ page: 1, pageSize }, controller.signal)
            .then(base => ({ ...base, total: 0, items: [] }))
          : await fetchInbox(query, filters, controller.signal)
        if (!controller.signal.aborted) setSnapshot({ key, data })
      } catch {
        if (!controller.signal.aborted) setSnapshot({ key, error: true })
      }
    }
    void load()
    return () => controller.abort()
  }, [key, filters, page, pageSize])

  useEffect(() => {
    const onChanged = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === userId) refresh()
    }
    window.addEventListener('livestream-ops-notifications-changed', onChanged)
    const unsubscribe = notificationService._subscribe(refresh)
    return () => {
      window.removeEventListener('livestream-ops-notifications-changed', onChanged)
      unsubscribe()
    }
  }, [userId, refresh])

  const active = snapshot?.key === key ? snapshot : null
  const data = active && 'data' in active ? active.data : null
  const selected = data?.items.find(item => item.id === selectedId) ?? data?.items[0] ?? null

  function filter(patch: Partial<Filters>) {
    setFilters(previous => ({ ...previous, ...patch }))
    setSelectedId(null)
    setPage(1)
  }

  async function markRead(id?: string) {
    if (writing.current) return false
    writing.current = true
    setBusy(true)
    setMessage(null)
    try {
      if (id) await notificationService.markRead(id)
      else await notificationService.markAllRead()
      window.dispatchEvent(new CustomEvent('livestream-ops-notification-read-changed', { detail: userId }))
      setMessage(id ? 'read' : 'all')
      refresh()
      return true
    } catch {
      setMessage('failed')
      return false
    } finally {
      writing.current = false
      setBusy(false)
    }
  }

  return {
    revision, filters, filter, clear: () => filter(defaults), data, loading: !active, error: !!(active && 'error' in active),
    selected, select: setSelectedId, refresh, busy, message, markRead, pageSize, setPage,
    setPageSize, range: pageRange(data?.total ?? 0, data?.page ?? page, pageSize),
  }
}
