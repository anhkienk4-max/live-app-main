'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AlertTriangle, ArrowLeftRight, Bell, CalendarDays, CheckCheck, Clock, FileText, Inbox, List, RefreshCw, Search, Users } from 'lucide-react'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'
import { resolveNotificationDestination } from '@/lib/services/notificationRoutes'
import type { AppNotification, NotificationSeverity, NotificationType } from '@/lib/types/database.types'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import { PAGE_SIZES } from '@/lib/utils/pagination'
import { actionTypes, inboxGroups, needsAttention, useInbox } from './_components/useInbox'
import s from './_components/inbox.module.css'

const groupLabels = {
  '': ['Tất cả nhóm', 'All categories'],
  shifts: ['Ca làm & duyệt ca', 'Shifts & approvals'],
  swaps: ['PASS / Đổi ca', 'PASS / swaps'],
  reports: ['Báo cáo', 'Reports'],
  system: ['Tài khoản & hệ thống', 'Accounts & system'],
} as const

const typeLabels: Record<NotificationType, [string, string]> = {
  account_request_submitted: ['Yêu cầu tài khoản', 'Account request'],
  registration_submitted: ['Đăng ký ca', 'Shift registration'],
  shift_assigned: ['Phân công ca', 'Shift assigned'],
  staffing_approval: ['Duyệt nhân sự', 'Staffing approved'],
  staffing_rejection: ['Từ chối nhân sự', 'Staffing rejected'],
  swap_request: ['Yêu cầu PASS/đổi ca', 'PASS/swap request'],
  swap_accepted: ['Đã nhận PASS/đổi ca', 'PASS/swap accepted'],
  swap_rejected: ['Từ chối PASS/đổi ca', 'PASS/swap rejected'],
  swap_approved: ['Duyệt PASS/đổi ca', 'PASS/swap approved'],
  report_submitted: ['Gửi báo cáo', 'Report submitted'],
  report_reviewed: ['Duyệt báo cáo', 'Report reviewed'],
  import_completed: ['Import hoàn tất', 'Import complete'],
  import_warning: ['Cảnh báo import', 'Import warning'],
  import_failure: ['Import thất bại', 'Import failed'],
  system: ['Hệ thống', 'System'],
}

const severityLabels: Record<NotificationSeverity, [string, string]> = {
  error: ['Lỗi', 'Error'], warning: ['Cảnh báo', 'Warning'], info: ['Thông tin', 'Information'], success: ['Thành công', 'Success'],
}

function inboxDestination(item: AppNotification) {
  const route = resolveNotificationDestination(item)
  const shiftId = item.related_entity_type === 'shift' ? item.related_entity_id : undefined
  if (shiftId && /^[A-Za-z0-9_-]{1,128}$/.test(shiftId) && (route === '/calendar' || route === '/calendar?tab=mine')) {
    return '/calendar?' + new URLSearchParams({ shift_id: shiftId })
  }
  return route
}

function NoticeIcon({ item }: { item: AppNotification }) {
  const Icon = item.type.startsWith('swap') ? ArrowLeftRight
    : item.type.startsWith('report') ? FileText
    : item.type === 'shift_assigned' ? CalendarDays
    : item.type.startsWith('staffing_') || item.type === 'registration_submitted' ? Users : Bell
  return <span className={s.icon} data-tone={item.severity}><Icon aria-hidden="true" /></span>
}

export default function NotificationsPage() {
  const { currentUser, loading } = useCurrentUser()
  const { t, language } = useTranslation()
  if (loading) return <div className={s.page} data-testid="notifications-loading-shell" role="status">
    <span className={s.visuallyHidden}>{t('loading')}</span><div className={s.skeleton} aria-hidden="true" />
  </div>
  if (!currentUser) return <div className={s.page} role="alert">{language === 'vi' ? 'Không tìm thấy hộp thư của phiên hiện tại.' : 'No inbox is available for this session.'}</div>
  return <InboxWorkspace key={currentUser.id} userId={currentUser.id} />
}

function InboxWorkspace({ userId }: { userId: string }) {
  const { t, language } = useTranslation()
  const vi = language === 'vi'
  const copy = (vietnamese: string, english: string) => vi ? vietnamese : english
  const pick = (pair: readonly [string, string]) => pair[vi ? 0 : 1]
  const router = useRouter()
  const w = useInbox(userId)
  const [search, setSearch] = useState('')
  const [compact, setCompact] = useState(false)
  const [board, setBoard] = useState(false)
  const detail = useRef<HTMLElement>(null)
  const range = w.range
  const counts = w.data?.counts
  const list = w.data?.items ?? []
  const available: readonly NotificationType[] = w.filters.group ? inboxGroups[w.filters.group] : Object.keys(typeLabels) as NotificationType[]
  const selected = w.selected
  const date = (value: string, time = false) => new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', {
    dateStyle: 'medium', ...(time ? { timeStyle: 'short' } : {}), timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value))
  const days = new Map<string, AppNotification[]>()
  for (const item of list) {
    const day = getCurrentBusinessDate('Asia/Ho_Chi_Minh', new Date(item.created_at))
    const group = days.get(day)
    if (group) group.push(item)
    else days.set(day, [item])
  }
  async function openRelated(item: AppNotification) {
    if (!item.read_at && !(await w.markRead(item.id))) return
    router.push(inboxDestination(item))
  }
  const row = (item: AppNotification) => <li key={item.id}>
    <button type="button" className={s.notice} data-unread={!item.read_at} aria-pressed={selected?.id === item.id} onClick={() => {
      w.select(item.id)
      if (matchMedia('(max-width: 760px)').matches) detail.current?.scrollIntoView({ block: 'nearest' })
    }}>
      <NoticeIcon item={item} />
      <span className={s.noticeBody}>
        <b>{item.title}{!item.read_at && <i className={s.dot} aria-label={t('unread')} />}</b>
        <span className={s.preview}>{item.message}</span>
        <small>{pick(typeLabels[item.type])} · {pick(severityLabels[item.severity])} · {date(item.created_at, true)}</small>
      </span>
    </button>
  </li>

  return <div className={s.page} data-testid="notifications-page" data-compact={compact}>
    <header className={s.heading}>
      <div><h1>{copy('Trung tâm thông báo', 'Notification center')}</h1><p>{copy('Quản lý cập nhật và yêu cầu vận hành', 'Manage updates and operational requests')}</p></div>
      <div className={s.actions}>
        <button className={s.button} onClick={w.refresh} disabled={w.busy}><RefreshCw aria-hidden="true" />{t('refresh')}</button>
        <button className={s.button} onClick={() => void w.markRead()} disabled={w.busy || !counts?.unread}><CheckCheck aria-hidden="true" />{t('markAllRead')}</button>
        <Link className={s.primary} href="/settings">{t('settings')}</Link>
      </div>
    </header>
    {w.message && <p className={s.feedback} role={w.message === 'failed' ? 'alert' : 'status'}>{
      w.message === 'failed' ? t('notificationUpdateFailed') : w.message === 'all'
        ? copy('Đã đánh dấu tất cả thông báo là đã đọc.', 'All notifications marked as read.')
        : copy('Đã đánh dấu thông báo là đã đọc.', 'Notification marked as read.')
    }</p>}
    <div className={s.metrics} aria-label={copy('Thống kê thông báo', 'Notification statistics')}>
      <button className={s.metric} onClick={() => w.filter({ status: 'unread', attention: false, action: false })}><Bell aria-hidden="true" /><span>{t('unread')}<b>{counts?.unread ?? '—'}</b><small>{copy('Toàn hộp thư', 'Entire inbox')}</small></span></button>
      <button className={s.metric} onClick={() => w.filter({ status: 'unread', attention: true, action: false })}><AlertTriangle aria-hidden="true" /><span>{copy('Cần chú ý', 'Needs attention')}<b>{w.data ? list.filter(item => !item.read_at && needsAttention(item)).length : '—'}</b><small>{copy('Trên trang này', 'On this page')}</small></span></button>
      <button className={s.metric} onClick={() => w.filter({ status: 'unread', action: true, attention: false })}><Clock aria-hidden="true" /><span>{copy('Yêu cầu cần xem', 'Requests to review')}<b>{w.data ? list.filter(item => !item.read_at && actionTypes.has(item.type)).length : '—'}</b><small>{copy('Trên trang này', 'On this page')}</small></span></button>
      <button className={s.metric} onClick={() => w.filter({ status: 'read', attention: false, action: false })}><CheckCheck aria-hidden="true" /><span>{copy('Đã đọc', 'Read')}<b>{counts?.read ?? '—'}</b><small>{copy('Toàn hộp thư', 'Entire inbox')}</small></span></button>
    </div>
    <div className={s.layout}>
      <aside className={s.categories} aria-label={copy('Nhóm thông báo', 'Notification categories')}>
        <h2>{copy('Nhóm thông báo', 'Notification categories')}</h2>
        {(Object.keys(groupLabels) as Array<keyof typeof groupLabels>).map((id, index) => {
          const Icon = [Inbox, CalendarDays, ArrowLeftRight, FileText, Bell][index]
          return <button key={id} aria-pressed={w.filters.group === id} type="button" onClick={() => w.filter({ group: id, type: '' })}>
            <Icon aria-hidden="true" />{pick(groupLabels[id])}
          </button>
        })}
      </aside>
      <section className={s.list} aria-labelledby="v40-inbox-title" aria-busy={w.loading}>
        <div className={s.panelHeading}>
          <div><h2 id="v40-inbox-title">{copy('Hộp thư', 'Inbox')}</h2><small>{w.data?.total ?? '—'} {copy('kết quả', 'results')}</small></div>
          <div className={s.actions}>
            <button className={s.button} aria-pressed={compact} onClick={() => setCompact(value => !value)}><List aria-hidden="true" />{copy('Gọn', 'Compact')}</button>
            <button className={s.button} aria-pressed={board} onClick={() => setBoard(value => !value)}>{copy('Bảng', 'Board')}</button>
          </div>
        </div>
        <div className={s.tabs} aria-label={copy('Trạng thái đọc', 'Read status')}>
          {(['all', 'unread', 'read'] as const).map(value => <button key={value} type="button" aria-pressed={w.filters.status === value} onClick={() => w.filter({ status: value, attention: false, action: false })}>
            {value === 'all' ? t('all') : value === 'unread' ? t('unread') : copy('Đã đọc', 'Read')} <span>{counts?.[value] ?? '—'}</span>
          </button>)}
        </div>
        <div className={s.filters}>
          <form className={s.search} onSubmit={e => { e.preventDefault(); w.filter({ search: search.trim() }) }}>
            <Search aria-hidden="true" />
          <input type="search" maxLength={256} value={search} onChange={e => setSearch(e.target.value)} aria-label={t('search')} placeholder={copy('Tìm tiêu đề, nội dung, mã…', 'Find title, text, or record…')} />
            <button type="submit" className={s.button}>{t('search')}</button>
          </form>
          <div className={s.selects}>
            <label>{copy('Loại thông báo', 'Notification type')}<select value={w.filters.type} onChange={e => w.filter({ type: e.target.value as NotificationType | '' })}>
              <option value="">{t('all')}</option>{available.map(type => <option key={type} value={type}>{pick(typeLabels[type])}</option>)}
            </select></label>
            <label>{copy('Mức độ', 'Severity')}<select value={w.filters.severity} onChange={e => w.filter({ severity: e.target.value as NotificationSeverity | '' })}>
              <option value="">{t('all')}</option>{(Object.keys(severityLabels) as NotificationSeverity[]).map(value => <option key={value} value={value}>{pick(severityLabels[value])}</option>)}
            </select></label>
            <label>{copy('Thời gian', 'Date range')}<select value={w.filters.when} onChange={e => w.filter({ when: e.target.value as '' | 'today' | 'week' })}>
              <option value="">{t('all')}</option><option value="today">{copy('Hôm nay', 'Today')}</option><option value="week">{copy('7 ngày qua', 'Last 7 days')}</option>
            </select></label>
          </div>
          {(w.filters.search || w.filters.status !== 'all' || w.filters.type || w.filters.group || w.filters.attention || w.filters.action || w.filters.severity || w.filters.when) && (
            <button type="button" className={s.button} onClick={() => { setSearch(''); w.clear() }}>{copy('Xóa bộ lọc', 'Clear filters')}</button>
          )}
        </div>
        <div className={s.scroll}>
          {w.loading ? <div className={s.skeleton} data-testid="notifications-loading-shell" role="status"><span className={s.visuallyHidden}>{t('loading')}</span></div>
            : w.error ? <div role="alert" className={s.empty}>{copy('Không thể tải thông báo.', 'Could not load notifications.')} <button className={s.button} onClick={w.refresh}>{t('refresh')}</button></div>
            : list.length === 0 ? <p className={s.empty}>{t('noNotifications')}</p>
            : board ? <div className={s.board}>{[false, true].map(read => <section key={String(read)}><h3>{read ? copy('Đã đọc', 'Read') : t('unread')}</h3><ul>{list.filter(item => !!item.read_at === read).map(row)}</ul></section>)}</div>
            : [...days].map(([day, items]) => <section key={day}><h3 className={s.day}>{date(day + 'T00:00:00+07:00')}</h3><ul>{items.map(row)}</ul></section>)}
        </div>
        {w.data && <footer className={s.pager}>
          <span>{range.from}–{range.to} / {w.data.total}</span>
          <label>{copy('Mỗi trang', 'Per page')} <select value={w.pageSize} onChange={e => w.setPageSize(Number(e.target.value))}>
            {PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
          </select></label>
          <div className={s.actions}>
            <button className={s.button} disabled={range.page <= 1} aria-label={copy('Trang đầu', 'First page')} onClick={() => w.setPage(1)}>«</button>
            <button className={s.button} disabled={range.page <= 1} aria-label={copy('Trang trước', 'Previous page')} onClick={() => w.setPage(range.page - 1)}>‹</button>
            <span>{range.page}/{range.totalPages}</span>
            <button className={s.button} disabled={range.page >= range.totalPages} aria-label={copy('Trang sau', 'Next page')} onClick={() => w.setPage(range.page + 1)}>›</button>
            <button className={s.button} disabled={range.page >= range.totalPages} aria-label={copy('Trang cuối', 'Last page')} onClick={() => w.setPage(range.totalPages)}>»</button>
          </div>
        </footer>}
      </section>
      <aside className={s.detail} aria-labelledby="v40-inbox-detail" ref={detail}>
        <div className={s.panelHeading}><h2 id="v40-inbox-detail">{copy('Chi tiết thông báo', 'Notification details')}</h2></div>
        {selected ? <article className={s.detailBody}>
          <div className={s.detailTitle}><NoticeIcon item={selected} /><div><small>{pick(typeLabels[selected.type])}</small><h3>{selected.title}</h3><time dateTime={selected.created_at}>{date(selected.created_at, true)}</time></div></div>
          <p className={s.message}>{selected.message}</p>
          <dl className={s.details}>
            <div><dt>ID</dt><dd>{selected.id}</dd></div>
            {selected.related_entity_id && <div><dt>{t('notificationRelatedRecord')}</dt><dd>{selected.related_entity_id}</dd></div>}
            <div><dt>{t('notificationReadStatus')}</dt><dd>{selected.read_at ? date(selected.read_at, true) : t('unread')}</dd></div>
          </dl>
          <div className={s.actions}>
            {!selected.read_at && <button type="button" className={s.button} disabled={w.busy} onClick={() => void w.markRead(selected.id)}>{t('markRead')}</button>}
            {inboxDestination(selected) !== '/notifications' && <button type="button" className={s.primary} disabled={w.busy} onClick={() => void openRelated(selected)}>{t('viewDetails')}</button>}
          </div>
        </article> : <p className={s.empty}>{t('notificationSelectPrompt')}</p>}
      </aside>
    </div>
  </div>
}
