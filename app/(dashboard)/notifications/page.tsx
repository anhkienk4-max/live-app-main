'use client'

import * as React from 'react'
import Link from 'next/link'
import { useListPagination } from '@/lib/hooks/useListPagination'
import { useRouter } from 'next/navigation'
import { Bell, ArrowLeftRight, CalendarDays, FileText, Users, RefreshCw, CheckCheck, AlertTriangle, Inbox } from 'lucide-react'
import { notificationService } from '@/lib/services/notificationService'
import type { AppNotification } from '@/lib/types/database.types'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'
import { useToast } from '@/components/ui/toast'
import { resolveNotificationDestination } from '@/lib/services/notificationRoutes'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageLoadError } from '@/components/ui/page-load-error'
import { HistoryPagination } from '@/components/ui/history-pagination'
import { V40PageHeader, V40KpiCard, V40PillToggle } from '@/components/ui/v40/V40Primitives'
import { format } from 'date-fns'

function NotificationIcon({ item, className }: { item: AppNotification; className: string }) {
  if (item.type.startsWith('swap')) return <ArrowLeftRight className={className} />
  if (item.type.startsWith('report')) return <FileText className={className} />
  if (item.type === 'shift_assigned') return <CalendarDays className={className} />
  if (item.type.startsWith('staffing') || item.type === 'registration_submitted' || item.type === 'account_request_submitted') return <Users className={className} />
  return <Bell className={className} />
}

function notificationTypeLabel(type: AppNotification['type'], language: 'en' | 'vi') {
  const labels = language === 'vi' ? {
    account_request_submitted: 'Yêu cầu tài khoản', registration_submitted: 'Đăng ký ca', shift_assigned: 'Phân công ca',
    staffing_approval: 'Duyệt nhân sự', staffing_rejection: 'Từ chối nhân sự', swap_request: 'Yêu cầu PASS/đổi ca',
    swap_accepted: 'Đã nhận PASS/đổi ca', swap_rejected: 'Từ chối PASS/đổi ca', swap_approved: 'Duyệt PASS/đổi ca',
    report_submitted: 'Gửi báo cáo', report_reviewed: 'Duyệt báo cáo', import_completed: 'Import hoàn tất',
    import_warning: 'Cảnh báo import', import_failure: 'Import thất bại', system: 'Hệ thống',
  } : {
    account_request_submitted: 'Account request', registration_submitted: 'Shift registration', shift_assigned: 'Shift assigned',
    staffing_approval: 'Staffing approved', staffing_rejection: 'Staffing rejected', swap_request: 'PASS/swap request',
    swap_accepted: 'PASS/swap accepted', swap_rejected: 'PASS/swap rejected', swap_approved: 'PASS/swap approved',
    report_submitted: 'Report submitted', report_reviewed: 'Report reviewed', import_completed: 'Import completed',
    import_warning: 'Import warning', import_failure: 'Import failed', system: 'System',
  }
  return labels[type]
}

function notificationSeverityClass(severity: AppNotification['severity']) {
  if (severity === 'success') return 'border-emerald-200 bg-emerald-50 text-emerald-700'
  if (severity === 'warning') return 'border-amber-200 bg-amber-50 text-amber-700'
  if (severity === 'error') return 'border-rose-200 bg-rose-50 text-rose-700'
  return 'border-blue-200 bg-blue-50 text-blue-700'
}

function notificationSeverityLabel(severity: AppNotification['severity'], language: 'en' | 'vi') {
  if (language === 'en') return severity
  return { success: 'Thành công', warning: 'Cảnh báo', error: 'Lỗi', info: 'Thông tin' }[severity]
}

function notificationCopy(item: AppNotification, language: 'en' | 'vi') {
  if (language === 'en') return { title: item.title, message: item.message }
  const typeLabel = notificationTypeLabel(item.type, 'vi')
  const english = /notification|submitted|assigned|approved|rejected|accepted|reviewed|failed|warning|completed|available|pending|open|shift|report|swap|account/i.test(`${item.title} ${item.message}`)
  if (!english) return { title: item.title, message: item.message }
  const idText = item.related_entity_id ? ` (${item.related_entity_id})` : ''
  return { title: `${typeLabel}${idText}`, message: `${item.message} — Vui lòng mở bản ghi liên quan để kiểm tra và xử lý.` }
}

export default function NotificationsPage() {
  const { currentUser, loading: userLoading } = useCurrentUser()
  const router = useRouter()
  const { t, language } = useTranslation()
  const { toast } = useToast()
  const [items, setItems] = React.useState<AppNotification[]>([])
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [tab, setTab] = React.useState<'all' | 'unread' | 'read'>('all')
  const [viewMode, setViewMode] = React.useState<'list' | 'kanban'>('list')
  const [typeFilter, setTypeFilter] = React.useState<AppNotification['type'] | null>(null)
  const [query, setQuery] = React.useState('')
  const { page, pageSize, setPage, setPageSize, navigate } = useListPagination('notifications', 20)
  const [total, setTotal] = React.useState(0)
  const [counts, setCounts] = React.useState({ all: 0, unread: 0, read: 0 })
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<unknown>(null)
  const [busy, setBusy] = React.useState(false)
  const busyRef = React.useRef(false)
  const request = React.useRef(0)

  const load = React.useCallback(async () => {
    const sequence = ++request.current
    if (!currentUser) return
    try {
      const result = await notificationService.getPage({
        page,
        pageSize,
        filters: { search: query, statuses: tab === 'all' ? [] : [tab], types: typeFilter ? [typeFilter] : [] },
      })
      const records = result.items
      if (sequence !== request.current) return
      setItems(records)
      setTotal(result.total)
      setCounts(result.counts)
      if (result.page !== page) navigate({ notifications_page: String(result.page) }, true)
      setSelectedId(id => id ?? records[0]?.id ?? null)
      setError(null)
    } catch (cause) {
      if (sequence === request.current) setError(cause)
    } finally {
      if (sequence === request.current) setLoading(false)
    }
  }, [currentUser, navigate, page, pageSize, query, tab, typeFilter])

  const invalidatePending = React.useCallback(() => { ++request.current }, [])
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => { setSelectedId(null); setItems([]); setLoading(true); void load() })
    const refresh = () => void load()
    const onChanged = (event: Event) => { if (event instanceof CustomEvent && event.detail === currentUser?.id) refresh() }
    window.addEventListener('livestream-ops-notifications-changed', onChanged)
    const stopLocal = notificationService._subscribe(refresh)
    return () => {
      cancelAnimationFrame(frame)
      invalidatePending()
      window.removeEventListener('livestream-ops-notifications-changed', onChanged)
      stopLocal()
    }
  }, [currentUser, load, invalidatePending])

  const markRead = async (id?: string) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      if (id) await notificationService.markRead(id)
      else await notificationService.markAllRead()
      window.dispatchEvent(new CustomEvent('livestream-ops-notification-read-changed', { detail: currentUser?.id }))
      await load()
    } catch {
      toast({ title: t('error'), description: t('notificationUpdateFailed'), variant: 'destructive' })
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const urgentCount = items.filter(item => !item.read_at && (item.severity === 'error' || item.severity === 'warning')).length
  const typeOptions: AppNotification['type'][] = [
    'account_request_submitted', 'registration_submitted', 'shift_assigned', 'staffing_approval',
    'staffing_rejection', 'swap_request', 'swap_accepted', 'swap_rejected', 'swap_approved',
    'report_submitted', 'report_reviewed', 'import_completed', 'import_warning', 'import_failure', 'system',
  ]
  const notificationGroups = React.useMemo(() => {
    const groups = new Map<string, AppNotification[]>()
    for (const item of items) {
      const day = format(new Date(item.created_at), 'yyyy-MM-dd')
      groups.set(day, [...(groups.get(day) ?? []), item])
    }
    return groups
  }, [items])

  const selected = items.find(item => item.id === selectedId) ?? items[0] ?? null
  const selectedCopy = selected ? notificationCopy(selected, language) : null
  const locale = language === 'vi' ? 'vi-VN' : 'en-US'

  if (loading || userLoading) {
    return (
      <div className="ada-workspace-page min-w-0 space-y-3 p-4 md:p-6 animate-pulse" data-testid="notifications-loading-shell">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <div className="h-6 w-36 rounded bg-slate-200" />
            <div className="h-3 w-48 rounded bg-slate-100" />
          </div>
          <div className="flex gap-2">
            <div className="h-8 w-24 rounded bg-slate-200" />
            <div className="h-8 w-28 rounded bg-slate-200" />
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-[24rem_1fr]">
          <div className="h-96 rounded-lg border border-slate-200 bg-white" />
          <div className="h-96 rounded-lg border border-slate-200 bg-white" />
        </div>
      </div>
    )
  }
  if (error) return <PageLoadError error={error} onRetry={load} />

  return (
    <div className="min-w-0 space-y-3 pb-8">
      <V40PageHeader
        title={t('allNotifications')}
        subtitle="Quản lý cập nhật và yêu cầu vận hành"
        actions={
          <>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void load()}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> {t('refresh')}
            </Button>
            {counts.unread > 0 && (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void markRead()}>
                <CheckCheck className="mr-1.5 h-3.5 w-3.5" /> {t('markAllRead')}
              </Button>
            )}
            <Link href="/settings" className="inline-flex h-8 items-center rounded-[7px] bg-[#2563eb] px-3 text-[12.5px] font-semibold text-white hover:bg-[#1d4ed8]">
              {t('settings')}
            </Link>
          </>
        }
        v26Ribbon={
          <>
            <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
              <span className="rounded bg-[#eff6ff] px-2 py-0.5 text-[11px] font-bold text-[#1d4ed8]">V26</span>
              <V40PillToggle<'list' | 'kanban'>
                size="xs"
                value={viewMode}
                onChange={(v) => setViewMode(v)}
                options={[
                  { id: 'list', label: 'Danh sách' },
                  { id: 'kanban', label: 'Kanban' },
                ]}
              />
            </div>
            <div className="text-[12px] text-[#64748b] tnum">{counts.all} bản ghi · {counts.unread} chưa đọc</div>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <V40KpiCard item={{ id: 'unread', label: 'Cần xử lý', value: counts.unread, caption: 'Thông báo chưa đọc', icon: <Bell className="h-4 w-4" />, iconTone: 'blue', onClick: () => { setTab('unread'); setPage(1) } }} />
        <V40KpiCard item={{ id: 'urgent', label: 'Cảnh báo / Lỗi', value: urgentCount, caption: 'Trên trang hiện tại', icon: <AlertTriangle className="h-4 w-4" />, iconTone: 'red', onClick: () => { setTab('unread'); setPage(1) } }} />
        <V40KpiCard item={{ id: 'read', label: 'Đã hoàn tất', value: counts.read, caption: 'Đã đánh dấu đã đọc', icon: <CheckCheck className="h-4 w-4" />, iconTone: 'green', onClick: () => { setTab('read'); setPage(1) } }} />
        <V40KpiCard item={{ id: 'all', label: 'Hộp thư tổng', value: counts.all, caption: 'Trong phạm vi quyền', icon: <Inbox className="h-4 w-4" />, iconTone: 'slate', onClick: () => { setTab('all'); setPage(1) } }} />
      </div>

      <div className="v40-card p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'unread', 'read'] as const).map(value => (
              <button
                type="button"
                key={value}
                aria-pressed={tab === value}
                onClick={() => { setTab(value); setPage(1) }}
                className={`rounded-full px-3 py-1 text-[12px] font-semibold transition-colors ${tab === value ? 'bg-[#2563eb] text-white' : 'bg-slate-100 text-[#475569] hover:bg-slate-200'}`}
              >
                {value === 'read' ? t('notificationReadStatus') : t(value)} ({counts[value]})
              </button>
            ))}
          </div>
          <Input aria-label={t('search')} placeholder={t('search')} value={query} onChange={e => { setQuery(e.target.value); setPage(1) }} className="h-8 w-56 text-[12.5px]" />
        </div>
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#f1f5f9]">
          <button type="button" onClick={() => { setTypeFilter(null); setPage(1) }} className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${!typeFilter ? 'border-[#2563eb] bg-[#eff6ff] text-[#1d4ed8]' : 'border-[#d6e0ec] text-[#64748b]'}`}>
            {t('notificationAllTypes')}
          </button>
          {typeOptions.map(type => (
            <button type="button" key={type} onClick={() => { setTypeFilter(type); setPage(1) }} className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${typeFilter === type ? 'border-[#2563eb] bg-[#eff6ff] text-[#1d4ed8]' : 'border-[#d6e0ec] text-[#64748b]'}`}>
              {notificationTypeLabel(type, language)}
            </button>
          ))}
        </div>
      </div>

      {viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {[
            { id: 'urgent', title: `Cảnh báo / Lỗi (${items.filter(i => !i.read_at && (i.severity === 'error' || i.severity === 'warning')).length})`, rows: items.filter(i => !i.read_at && (i.severity === 'error' || i.severity === 'warning')) },
            { id: 'unread', title: `Chưa đọc (${items.filter(i => !i.read_at && i.severity !== 'error' && i.severity !== 'warning').length})`, rows: items.filter(i => !i.read_at && i.severity !== 'error' && i.severity !== 'warning') },
            { id: 'done', title: `Đã đọc (${items.filter(i => Boolean(i.read_at)).length})`, rows: items.filter(i => Boolean(i.read_at)) },
          ].map(col => (
            <div key={col.id} className="v40-card p-3 space-y-2">
              <div className="text-[13px] font-bold text-[#0f172a] border-b border-[#e2e8f0] pb-2">{col.title}</div>
              <div className="space-y-2 max-h-[520px] overflow-y-auto">
                {col.rows.length === 0 ? <p className="py-6 text-center text-[12px] text-[#64748b]">Trống</p> : col.rows.map(item => {
                  const copy = notificationCopy(item, language)
                  return (
                    <button key={item.id} type="button" onClick={() => setSelectedId(item.id)} className="w-full rounded-[7px] border border-[#e2e8f0] bg-[#fbfdff] p-2.5 text-left hover:border-[#93c5fd]">
                      <div className="text-[12.5px] font-semibold text-[#0f172a]">{copy.title}</div>
                      <p className="mt-1 line-clamp-2 text-[11.5px] text-[#64748b]">{copy.message}</p>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <section className="v40-card min-w-0 overflow-hidden">
            <div className="max-h-[600px] divide-y overflow-y-auto [scrollbar-width:thin]">
              {!items.length ? (
                <p className="p-8 text-center text-sm text-muted-foreground">{counts.all ? t('noMatchingNotifications') : t('noNotifications')}</p>
              ) : (
                Array.from(notificationGroups, ([day, group]) => (
                  <div key={day}>
                    <h3 className="bg-[#f8fafc] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#475569] border-b border-[#e2e8f0]">
                      {new Date(`${day}T00:00:00`).toLocaleDateString(locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                    </h3>
                    {group.map(item => {
                      const copy = notificationCopy(item, language)
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`flex w-full gap-2.5 border-l-4 p-2.5 text-left hover:bg-[#f8fafc] ${selectedId === item.id ? 'border-l-[#2563eb] bg-[#eff6ff]/40' : 'border-l-transparent'}`}
                          onClick={() => setSelectedId(item.id)}
                          aria-pressed={selectedId === item.id}
                        >
                          <NotificationIcon item={item} className="mt-1 h-4 w-4 shrink-0 text-[#475569]" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <h2 className={`text-[13px] ${!item.read_at ? 'font-bold text-[#0f172a]' : 'font-medium text-[#334155]'}`}>{copy.title}</h2>
                              {!item.read_at && <span aria-label={t('unread')} className="h-2 w-2 shrink-0 rounded-full bg-[#2563eb]" />}
                            </div>
                            <p className="mt-0.5 line-clamp-2 text-[12px] text-[#64748b]">{copy.message}</p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${notificationSeverityClass(item.severity)}`}>{notificationSeverityLabel(item.severity, language)}</span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-[#475569]">{notificationTypeLabel(item.type, language)}</span>
                              {item.related_entity_id && <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-[#1d4ed8] tnum">{item.related_entity_id}</span>}
                              <span className="ml-auto text-[11px] text-[#64748b] tnum">{new Date(item.created_at).toLocaleString(locale)}</span>
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                ))
              )}
            </div>
            <HistoryPagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} />
          </section>

          <section className="v40-card min-w-0 p-4 xl:sticky xl:top-4">
            {selected && selectedCopy ? (
              <>
                <div className="flex items-start gap-2">
                  <NotificationIcon item={selected} className="h-4 w-4 shrink-0 text-[#2563eb] mt-0.5" />
                  <div>
                    <h2 className="text-[14px] font-bold text-[#0f172a]">{selectedCopy.title}</h2>
                    <p className="mt-0.5 text-[11.5px] text-[#64748b] tnum">
                      {new Date(selected.created_at).toLocaleString(locale)} · {selected.read_at ? t('notificationReadStatus') : t('unread')}
                    </p>
                  </div>
                </div>
                <p className="my-4 whitespace-pre-wrap text-[13px] leading-relaxed text-[#334155]">{selectedCopy.message}</p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 border-t border-[#e2e8f0] pt-3 text-[12px]">
                  <dt className="text-[#64748b]">ID</dt><dd className="break-all tnum">{selected.id}</dd>
                  {selected.related_entity_id && <><dt className="text-[#64748b]">{t('notificationRelatedRecord')}</dt><dd className="tnum">{selected.related_entity_id}</dd></>}
                  {selected.read_at && <><dt className="text-[#64748b]">{t('notificationReadStatus')}</dt><dd className="tnum">{new Date(selected.read_at).toLocaleString(locale)}</dd></>}
                </dl>
                <div className="mt-4 flex flex-wrap gap-2">
                  {!selected.read_at && <Button size="sm" disabled={busy} onClick={() => void markRead(selected.id)}>{t('markRead')}</Button>}
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => { void (async () => { if (!selected.read_at) await markRead(selected.id); router.push(resolveNotificationDestination(selected)) })() }}>
                    {t('viewDetails')}
                  </Button>
                </div>
              </>
            ) : (
              <p className="p-6 text-center text-[13px] text-[#64748b]">{t('notificationSelectPrompt')}</p>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
