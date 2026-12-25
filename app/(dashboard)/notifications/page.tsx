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
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'
import { V40NotificationsScreen } from '@/components/v40/screens/V40NotificationsScreen'
import { useToast } from '@/components/ui/toast'
import { resolveNotificationDestination } from '@/lib/services/notificationRoutes'
import { PageLoadError } from '@/components/ui/page-load-error'
import { HistoryPagination } from '@/components/ui/history-pagination'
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

function LegacyNotificationsPage() {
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
      <div className="account-page av5-page animate-pulse" data-testid="notifications-loading-shell">
        <div className="av5-kpis">
          <div className="av5-stat" style={{ minHeight: 82 }} />
          <div className="av5-stat" style={{ minHeight: 82 }} />
          <div className="av5-stat" style={{ minHeight: 82 }} />
          <div className="av5-stat" style={{ minHeight: 82 }} />
        </div>
        <div className="av5-inbox-layout">
          <div className="panel av5-inbox-nav" style={{ minHeight: 300 }} />
          <div className="panel av5-inbox-list" style={{ minHeight: 360 }} />
          <div className="panel av5-notify-detail" style={{ minHeight: 300 }} />
        </div>
      </div>
    )
  }
  if (error) return <PageLoadError error={error} onRetry={load} />

  const severityTone = (severity: AppNotification['severity']) => {
    if (severity === 'error') return 'error'
    if (severity === 'warning') return 'short'
    if (severity === 'success') return 'done'
    return 'planned'
  }

  return (
    <div>
      <div className="heading">
        <div>
          <h1>{language === 'vi' ? 'Trung tâm thông báo' : t('allNotifications')}</h1>
          <p id="subtitle">Quản lý cập nhật và yêu cầu vận hành</p>
        </div>
        <div id="heading-actions" className="row">
          <button type="button" className="btn" disabled={busy} onClick={() => void load()}>
            <RefreshCw aria-hidden="true" /> {t('refresh')}
          </button>
          <button type="button" className="btn" disabled={busy || counts.unread === 0} onClick={() => void markRead()}>
            <CheckCheck aria-hidden="true" /> {t('markAllRead')}
          </button>
          <Link href="/settings" className="btn primary">{t('settings')}</Link>
        </div>
      </div>

      <div className="x-page">
        <div className="x-four">
          <button type="button" className="panel sd-kpi" onClick={() => { setTab('unread'); setPage(1) }}>
            <span className="sd-kpi-icon blue"><Bell aria-hidden="true" /></span>
            <div><span>Chưa đọc</span><strong>{counts.unread}</strong><small>Trong phạm vi quyền</small></div>
          </button>
          <button type="button" className="panel sd-kpi" onClick={() => { setTab('unread'); setPage(1) }}>
            <span className="sd-kpi-icon red"><AlertTriangle aria-hidden="true" /></span>
            <div><span>Cần chú ý</span><strong>{urgentCount}</strong><small>Cảnh báo & lỗi</small></div>
          </button>
          <button type="button" className="panel sd-kpi" onClick={() => { setTab('all'); setPage(1) }}>
            <span className="sd-kpi-icon blue"><Inbox aria-hidden="true" /></span>
            <div><span>Tất cả</span><strong>{counts.all}</strong><small>Toàn hộp thư</small></div>
          </button>
          <button type="button" className="panel sd-kpi" onClick={() => { setTab('read'); setPage(1) }}>
            <span className="sd-kpi-icon green"><CheckCheck aria-hidden="true" /></span>
            <div><span>Đã xử lý</span><strong>{counts.all ? `${Math.round((counts.read / counts.all) * 100)}%` : '0%'}</strong><small>{counts.read} đã đọc</small></div>
          </button>
        </div>

        <div className="x-tabs panel">
          {(['all', 'unread', 'read'] as const).map(k => (
            <button
              key={k}
              type="button"
              className={`btn small ${tab === k ? 'primary' : 'ghost'}`}
              aria-pressed={tab === k}
              onClick={() => { setTab(k); setPage(1) }}
            >
              {k === 'all' ? `${t('all')} ${counts.all}` : k === 'unread' ? `${t('unread')} ${counts.unread}` : `${language === 'vi' ? 'Đã đọc' : 'Read'} ${counts.read}`}
            </button>
          ))}
        </div>

        <div className="notify-layout">
          <section className="panel x-card">
            <div className="x-head">
              <h2>Công việc & Hộp thư vận hành</h2>
              <small className="x-muted">{total} thông báo</small>
            </div>
            <div className="x-body">
              <div className="x-line">
                <input
                  type="search"
                  className="control flex-1 min-w-[180px] h-8 px-2.5 rounded-[6px] border border-[#d6e0ec] bg-white text-[13px]"
                  value={query}
                  onChange={e => { setQuery(e.target.value); setPage(1) }}
                  placeholder="Tìm tiêu đề, nội dung, mã bản ghi…"
                  aria-label={t('search')}
                />
                <select
                  className="control h-8 px-2 rounded-[6px] border border-[#d6e0ec] bg-white text-[13px]"
                  value={typeFilter ?? ''}
                  onChange={e => { setTypeFilter((e.target.value || null) as AppNotification['type'] | null); setPage(1) }}
                  aria-label="Loại thông báo"
                >
                  <option value="">Tất cả loại ({typeOptions.length})</option>
                  {typeOptions.map(type => (
                    <option key={type} value={type}>{notificationTypeLabel(type, language)}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => setViewMode(v => v === 'list' ? 'kanban' : 'list')}
                >
                  {viewMode === 'list' ? (language === 'vi' ? 'Kanban' : 'Board') : t('list')}
                </button>
              </div>

              {items.length === 0 ? (
                <div className="x-empty">{t('noNotifications')}</div>
              ) : (
                [...notificationGroups.entries()].map(([day, group]) => (
                  <section key={day} className="x-task-set">
                    <h3 className="notify-day">
                      {new Date(`${day}T00:00:00`).toLocaleDateString(locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                    </h3>
                    {group.map(item => {
                      const copy = notificationCopy(item, language)
                      const isSel = selectedId === item.id
                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`notify-row ${isSel ? 'selected ' : ''}${item.read_at ? '' : 'unread'}`}
                          onClick={() => setSelectedId(item.id)}
                          aria-pressed={isSel}
                        >
                          <span className={`notify-symbol ${severityTone(item.severity)}`}>
                            <NotificationIcon item={item} className="h-4 w-4" />
                          </span>
                          <span className="notify-row-main">
                            <span className="notify-row-title">
                              <span>{copy.title}</span>
                              {!item.read_at && <i className="unread-dot" aria-label={t('unread')} />}
                            </span>
                            <span className="notify-preview">{copy.message}</span>
                            <span className="row wrap">
                              <span className={`badge ${severityTone(item.severity)}`}>{notificationSeverityLabel(item.severity, language)}</span>
                              <span className="badge">{notificationTypeLabel(item.type, language)}</span>
                              <small className="x-muted">{new Date(item.created_at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</small>
                            </span>
                          </span>
                        </button>
                      )
                    })}
                  </section>
                ))
              )}

              <div className="pager">
                <HistoryPagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} onPageSizeChange={setPageSize} />
              </div>
            </div>
          </section>

          <section className="panel notify-detail account-card">
            {selected && selectedCopy ? (
              <>
                <div className="notify-detail-header">
                  <span className={`notify-symbol ${severityTone(selected.severity)}`}>
                    <NotificationIcon item={selected} className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className={`badge ${severityTone(selected.severity)}`}>{notificationSeverityLabel(selected.severity, language)}</span>
                    <h2>{selectedCopy.title}</h2>
                    <p className="x-muted">{new Date(selected.created_at).toLocaleString(locale)}</p>
                  </div>
                </div>
                <div className="notify-message">{selectedCopy.message}</div>
                <dl className="av5-facts" style={{ marginTop: 12 }}>
                  <div><dt>ID</dt><dd className="tnum">{selected.id}</dd></div>
                  {selected.related_entity_id && <div><dt>{t('notificationRelatedRecord')}</dt><dd className="tnum">{selected.related_entity_id}</dd></div>}
                  <div><dt>{t('notificationReadStatus')}</dt><dd>{selected.read_at ? new Date(selected.read_at).toLocaleString(locale) : t('unread')}</dd></div>
                </dl>
                <div className="row notify-detail-actions" style={{ marginTop: 14 }}>
                  {!selected.read_at && (
                    <button type="button" className="btn small" disabled={busy} onClick={() => void markRead(selected.id)}>
                      {t('markRead')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn small primary"
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        if (!selected.read_at) await markRead(selected.id)
                        router.push(resolveNotificationDestination(selected))
                      })()
                    }}
                  >
                    {t('viewDetails')}
                  </button>
                </div>
              </>
            ) : (
              <div className="notify-placeholder">
                <Inbox aria-hidden="true" />
                <p>{t('notificationSelectPrompt')}</p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}


export default function NotificationsPage() {
  if (isV40DemoPreviewMode()) {
    return <V40NotificationsScreen />
  }
  return <LegacyNotificationsPage />
}
