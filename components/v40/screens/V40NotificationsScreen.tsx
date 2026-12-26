'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import type { V40NotificationItem } from '@/lib/v40-frontend/contracts'
import { useV40Query, useV40Shell, useV40Toast } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40HtmlIcon, type V40SvgName } from '@/lib/v40-frontend/icons'
import { V40Empty, V40MainFrame, V40Pager } from '../common/V40Primitives'

const SCREEN_TO_PATH: Readonly<Record<string, string>> = {
  home: '/',
  profile: '/profile',
  notifications: '/notifications',
  calendar: '/calendar',
  shifts: '/shifts',
  open: '/calendar?tab=open',
  mine: '/calendar?tab=mine',
  registration: '/staffing?tab=registration',
  staffing: '/staffing',
  resources: '/resources',
  swaps: '/swaps',
  live: '/live',
  attendance: '/calendar?tab=attendance',
  reports: '/reports',
  staff: '/staff',
  maintenance: '/maintenance',
}

export function V40NotificationsScreen() {
  const router = useRouter()
  const { dataSource, role, t } = useV40Shell()
  const { showToast } = useV40Toast()

  const [mode, setMode] = React.useState<'mail' | 'tasks'>('mail')
  const [groupFilter, setGroupFilter] = React.useState<'' | V40NotificationItem['group']>('')
  const [statusFilter, setStatusFilter] = React.useState<'all' | 'unread' | 'read'>('all')
  const [search, setSearch] = React.useState('')
  const [sort, setSort] = React.useState<'recent' | 'oldest' | 'priority'>('recent')
  const [compactRows, setCompactRows] = React.useState(false)
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(20)
  const [selectedId, setSelectedId] = React.useState<string>('')

  const noticesQuery = useV40Query(ds => ds.listNotifications(), [])
  const tasksQuery = useV40Query(ds => ds.listTasks(), [])

  const notices = React.useMemo(() => noticesQuery.data ?? [], [noticesQuery.data])
  const tasks = React.useMemo(
    () => (tasksQuery.data ?? []).filter(task => role === 'Admin' || task.assigneeRole === role),
    [role, tasksQuery.data],
  )

  const unreadCount = notices.filter(n => !n.read).length
  const readCount = notices.length - unreadCount
  const openTasksCount = tasks.filter(task => !task.done).length

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = notices.filter(n => {
      if (statusFilter === 'unread' && n.read) return false
      if (statusFilter === 'read' && !n.read) return false
      if (groupFilter && n.group !== groupFilter) return false
      if (q && !`${n.title} ${n.body} ${n.id} ${n.targetEntityId ?? ''}`.toLowerCase().includes(q)) return false
      return true
    })
    return [...list].sort((a, b) => {
      if (sort === 'oldest') return a.createdAtIso.localeCompare(b.createdAtIso)
      if (sort === 'priority') return Number(a.read) - Number(b.read) || b.createdAtIso.localeCompare(a.createdAtIso)
      return b.createdAtIso.localeCompare(a.createdAtIso)
    })
  }, [groupFilter, notices, search, sort, statusFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)
  const activeItem = visible.find(n => n.id === selectedId) ?? visible[0] ?? null

  const groups: Array<{ key: '' | V40NotificationItem['group']; vi: string; en: string; icon: V40SvgName }> = [
    { key: '', vi: 'Tất cả nhóm', en: 'All groups', icon: 'bell' },
    { key: 'staffing', vi: 'Lịch & nhân sự', en: 'Schedule & staffing', icon: 'calendar' },
    { key: 'operations', vi: 'Vận hành', en: 'Operations', icon: 'upload' },
    { key: 'reports', vi: 'Báo cáo', en: 'Reports', icon: 'file' },
    { key: 'system', vi: 'Hệ thống', en: 'System', icon: 'shield' },
  ]

  const markRead = async (id: string, read: boolean) => {
    const res = await dataSource.markNotificationRead(id, read)
    if (res.ok) {
      showToast(read ? t('Đã đánh dấu đã đọc.', 'Marked as read.') : t('Đã đánh dấu chưa đọc.', 'Marked as unread.'))
    }
  }

  const openDestination = async (n: V40NotificationItem) => {
    if (!n.read) await dataSource.markNotificationRead(n.id, true)
    router.push(SCREEN_TO_PATH[n.targetScreen] ?? '/calendar')
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Trung tâm thông báo', 'Notification Center')}</h1>
            <p id="subtitle" className="subtitle">{t('Quản lý cập nhật và yêu cầu vận hành', 'Manage operational updates and action items')}</p>
          </div>
          <div className="row wrap inline" id="heading-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                noticesQuery.retry()
                tasksQuery.retry()
                showToast(t('Đã làm mới hộp thư mẫu.', 'Inbox refreshed.'))
              }}
            >
              <V40HtmlIcon name="refresh" /> {t('Làm mới', 'Refresh')}
            </button>
            <button
              type="button"
              className="btn"
              disabled={unreadCount === 0}
              onClick={() => {
                void dataSource.markAllNotificationsRead().then(res => {
                  if (res.ok) showToast(t('Đã đánh dấu toàn bộ hộp thư là đã đọc.', 'All notifications marked read.'), 'success')
                })
              }}
            >
              <V40HtmlIcon name="check" /> {t('Đánh dấu tất cả đã đọc', 'Mark all read')}
            </button>
            <button type="button" className="btn primary" onClick={() => router.push('/settings')}>
              <V40HtmlIcon name="bell" /> {t('Cài đặt', 'Settings')}
            </button>
          </div>
        </div>
      }
      contentAriaLabel={t('Trung tâm thông báo', 'Notification Center')}
      contentTestId="v40-notifications-screen"
    >
      <div id="p-bar">
        <div className="p-nav">
          <span className="p-new">V26</span>
          <button type="button" className="btn small ghost" onClick={() => setMode('tasks')}>
            {t('Kanban', 'Kanban')}
          </button>
          <button type="button" className="btn small ghost" onClick={() => setMode('mail')}>
            {t('Theo người', 'By assignee')}
          </button>
          <button type="button" className="btn small ghost" onClick={() => { setMode('mail'); setStatusFilter('unread') }}>
            {t('SLA & tồn đọng', 'SLA & backlog')}
          </button>
        </div>
        <div className="p-right">
          <button type="button" className="btn small" onClick={() => router.push('/settings')}>
            {t('Cách nhận tin', 'Delivery')}
          </button>
          <button type="button" className="btn small ghost" onClick={() => window.dispatchEvent(new Event('v40:open-search'))}>
            Ctrl K
          </button>
          <button type="button" className="btn small" onClick={() => router.push('/profile')}>
            {t('Tiện ích', 'Utilities')}
          </button>
        </div>
      </div>

      <div className="x-page account-page av5-page">
        <div className="x-tabs panel" role="tablist">
          <button
            type="button"
            role="tab"
            className={`btn small ${mode === 'mail' && statusFilter === 'unread' ? 'primary' : 'ghost'}`}
            aria-selected={mode === 'mail' && statusFilter === 'unread'}
            onClick={() => { setMode('mail'); setStatusFilter('unread') }}
          >
            {t('Chưa đọc', 'Unread')} {unreadCount}
          </button>
          <button
            type="button"
            role="tab"
            className={`btn small ${mode === 'tasks' ? 'primary' : 'ghost'}`}
            aria-selected={mode === 'tasks'}
            onClick={() => setMode('tasks')}
          >
            {t('Công việc cần xử lý', 'Action Tasks')} {openTasksCount}
          </button>
          <button
            type="button"
            role="tab"
            className={`btn small ${mode === 'mail' && statusFilter === 'all' ? 'primary' : 'ghost'}`}
            aria-selected={mode === 'mail' && statusFilter === 'all'}
            onClick={() => { setMode('mail'); setStatusFilter('all') }}
          >
            {t('Hộp thư', 'Inbox')} {notices.length}
          </button>
          <button
            type="button"
            role="tab"
            className={`btn small ${mode === 'mail' && statusFilter === 'read' ? 'primary' : 'ghost'}`}
            aria-selected={mode === 'mail' && statusFilter === 'read'}
            onClick={() => { setMode('mail'); setStatusFilter('read') }}
          >
            {t('Đã đọc', 'Read')} {readCount}
          </button>
        </div>

      {mode === 'tasks' ? (
        <section className="panel av5-card">
          <div className="av5-card-heading">
            <h2>{t('Danh sách công việc vận hành', 'Operational Tasks')}</h2>
            <span className="badge planned">{openTasksCount} {t('đang mở', 'open')}</span>
          </div>
          <div className="stack">
            {tasks.length === 0 ? (
              <V40Empty title={t('Không có công việc tồn đọng', 'No open tasks')} />
            ) : (
              tasks.map(task => (
                <div key={task.id} className="x-line panel" style={{ padding: '10px 12px' }}>
                  <div>
                    <b style={{ textDecoration: task.done ? 'line-through' : 'none' }}>{task.title}</b>
                    <div className="hint">{task.id} · {t('Hạn', 'Due')}: {task.dueLabel} · {task.assigneeRole}</div>
                  </div>
                  <div className="row inline">
                    <span className={`badge ${task.done ? 'done' : task.priority === 'high' ? 'error' : 'short'}`}>
                      {task.done ? t('Hoàn tất', 'Done') : task.priority}
                    </span>
                    <button
                      type="button"
                      className={`btn small${task.done ? '' : ' primary'}`}
                      onClick={() => {
                        void dataSource.toggleTaskDone(task.id).then(res => {
                          if (res.ok) {
                            showToast(res.data.done ? t('Đã hoàn tất công việc.', 'Task completed.') : t('Đã mở lại công việc.', 'Task reopened.'))
                          }
                        })
                      }}
                    >
                      {task.done ? t('Mở lại', 'Reopen') : t('Hoàn tất', 'Complete')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      ) : (
        <>
          <div className="av5-kpis">
            <button type="button" className="av5-stat blue" onClick={() => setStatusFilter('unread')}>
              <div className="av5-stat-icon"><V40HtmlIcon name="bell" /></div>
              <div className="av5-stat-text">
                <span>{t('Chưa đọc', 'Unread')}</span>
                <strong>{unreadCount}</strong>
                <small>{notices.length ? `${Math.round((unreadCount / notices.length) * 100)}%` : '0%'}</small>
              </div>
            </button>
            <button type="button" className="av5-stat red" onClick={() => { setStatusFilter('unread'); setGroupFilter('operations') }}>
              <div className="av5-stat-icon"><V40HtmlIcon name="alert" /></div>
              <div className="av5-stat-text">
                <span>{t('Cần chú ý', 'Attention')}</span>
                <strong>{notices.filter(n => !n.read && n.group === 'operations').length}</strong>
                <small>{t('Vận hành chưa đọc', 'Unread ops')}</small>
              </div>
            </button>
            <button type="button" className="av5-stat amber" onClick={() => setMode('tasks')}>
              <div className="av5-stat-icon"><V40HtmlIcon name="clock" /></div>
              <div className="av5-stat-text">
                <span>{t('Công việc mở', 'Open tasks')}</span>
                <strong>{openTasksCount}</strong>
                <small>{t('Độc lập trạng thái đọc', 'Independent of read state')}</small>
              </div>
            </button>
            <button type="button" className="av5-stat green" onClick={() => setStatusFilter('read')}>
              <div className="av5-stat-icon"><V40HtmlIcon name="check" /></div>
              <div className="av5-stat-text">
                <span>{t('Đã đọc', 'Read')}</span>
                <strong>{readCount}</strong>
                <small>{t(`Trong ${notices.length} thông báo`, `Of ${notices.length} total`)}</small>
              </div>
            </button>
          </div>

          <div className="av5-inbox-layout">
            <aside className="panel av5-inbox-nav">
              <div className="av5-inbox-nav-title">{t('Nhóm thông báo', 'Groups')}</div>
              {groups.map(g => {
                const count = notices.filter(n => !n.read && (!g.key || n.group === g.key)).length
                return (
                  <button
                    key={g.key || 'all'}
                    type="button"
                    className={`av5-inbox-cat${groupFilter === g.key ? ' active' : ''}`}
                    onClick={() => {
                      setGroupFilter(g.key)
                      setPage(1)
                    }}
                  >
                    <V40HtmlIcon name={g.icon} />
                    <span>{t(g.vi, g.en)}</span>
                    <small>{count}</small>
                  </button>
                )
              })}
            </aside>

            <section className="panel av5-inbox-list">
              <div className="av5-inbox-head">
                <div>
                  <h2>{t('Hộp thư', 'Inbox')}</h2>
                  <span className="hint">{filtered.length} {t('kết quả', 'results')}</span>
                </div>
                <div className="row inline">
                  <button
                    type="button"
                    className="btn icon ghost small"
                    aria-label={t('Đổi mật độ danh sách', 'Toggle list density')}
                    onClick={() => setCompactRows(v => !v)}
                  >
                    <V40HtmlIcon name="list" />
                  </button>
                </div>
              </div>

              <div className="av5-status-tabs">
                {(
                  [
                    ['all', t('Tất cả', 'All'), notices.length],
                    ['unread', t('Chưa đọc', 'Unread'), unreadCount],
                    ['read', t('Đã đọc', 'Read'), readCount],
                  ] as const
                ).map(([k, lbl, c]) => (
                  <button
                    key={k}
                    type="button"
                    className={statusFilter === k ? 'active' : ''}
                    onClick={() => {
                      setStatusFilter(k)
                      setPage(1)
                    }}
                  >
                    {lbl} <span>{c}</span>
                  </button>
                ))}
              </div>

              <div className="av5-inbox-filters">
                <div className="av5-search-row">
                  <V40HtmlIcon name="search" />
                  <input
                    type="search"
                    aria-label={t('Tìm thông báo', 'Search notifications')}
                    placeholder={t('Tìm tiêu đề, nội dung, mã…', 'Search title, content, ID…')}
                    value={search}
                    onChange={e => {
                      setSearch(e.target.value)
                      setPage(1)
                    }}
                  />
                  <select className="control" aria-label={t('Sắp xếp', 'Sort')} value={sort} onChange={e => setSort(e.target.value as 'recent' | 'oldest' | 'priority')}>
                    <option value="recent">{t('Mới nhất', 'Newest')}</option>
                    <option value="oldest">{t('Cũ nhất', 'Oldest')}</option>
                    <option value="priority">{t('Ưu tiên chưa đọc', 'Unread first')}</option>
                  </select>
                </div>
              </div>

              <div className="av5-inbox-scroll">
                {visible.length === 0 ? (
                  <V40Empty title={t('Không có thông báo phù hợp', 'No matching notifications')} />
                ) : (
                  visible.map(n => (
                    <div
                      key={n.id}
                      className={`av5-notify-entry${activeItem?.id === n.id ? ' selected' : ''}${n.read ? '' : ' unread'}`}
                    >
                      <button
                        type="button"
                        className={`av5-notify-row${compactRows ? ' compact' : ''}`}
                        onClick={() => setSelectedId(n.id)}
                      >
                        <span className="av5-notify-icon planned"><V40HtmlIcon name="bell" /></span>
                        <span className="av5-notify-main">
                          <span className="av5-notify-title">
                            <b>{n.title}</b>
                            {!n.read && <i className="unread-dot" aria-label={t('Chưa đọc', 'Unread')} />}
                          </span>
                          <span className="av5-notify-preview">{n.body}</span>
                          <span className="av5-notify-meta">
                            <span className="badge">{n.group}</span>
                            {n.targetEntityId && <code>{n.targetEntityId}</code>}
                          </span>
                        </span>
                        <span className="av5-notify-time">{n.createdAtIso.slice(11, 16)}</span>
                      </button>
                      {!n.read && (
                        <button
                          type="button"
                          className="btn icon ghost av5-mark-inline"
                          aria-label={t('Đánh dấu đã đọc', 'Mark read')}
                          onClick={() => void markRead(n.id, true)}
                        >
                          <V40HtmlIcon name="check" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              <V40Pager
                page={safePage}
                pageSize={pageSize}
                total={filtered.length}
                onPageChange={setPage}
                onPageSizeChange={sz => {
                  setPageSize(sz)
                  setPage(1)
                }}
              />
            </section>

            <section className="panel av5-notify-detail">
              {activeItem ? (
                <>
                  <div className="av5-detail-top">
                    <span>{t('Chi tiết thông báo', 'Notification Details')}</span>
                    <span className={`badge ${activeItem.read ? '' : 'planned'}`}>
                      {activeItem.read ? t('Đã đọc', 'Read') : t('Chưa đọc', 'Unread')}
                    </span>
                  </div>
                  <div className="av5-detail-content">
                    <div className="av5-detail-title">
                      <span className="av5-notify-icon planned"><V40HtmlIcon name="bell" /></span>
                      <div>
                        <span className="badge">{activeItem.group}</span>
                        <h2>{activeItem.title}</h2>
                        <p className="hint">{activeItem.createdAtIso.replace('T', ' ').slice(0, 16)} · ICT</p>
                      </div>
                    </div>
                    <div className="av5-message">{activeItem.body}</div>
                    <dl className="av5-facts">
                      <div><dt>{t('Mã thông báo', 'ID')}</dt><dd>{activeItem.id}</dd></div>
                      <div><dt>{t('Bản ghi liên quan', 'Related entity')}</dt><dd>{activeItem.targetEntityId || '—'}</dd></div>
                      <div><dt>{t('Màn đích', 'Target screen')}</dt><dd>{SCREEN_TO_PATH[activeItem.targetScreen] ?? '/calendar'}</dd></div>
                    </dl>
                    <div className="av5-detail-buttons">
                      <button type="button" className="btn primary" onClick={() => void openDestination(activeItem)}>
                        {t('Mở bản ghi liên quan', 'Open related screen')}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void markRead(activeItem.id, !activeItem.read)}
                      >
                        <V40HtmlIcon name="check" />
                        {activeItem.read ? t('Đánh dấu chưa đọc', 'Mark unread') : t('Đánh dấu đã đọc', 'Mark read')}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="notify-placeholder">
                  <V40HtmlIcon name="bell" />
                  <h2>{t('Chưa có thông báo được chọn', 'No notification selected')}</h2>
                </div>
              )}
            </section>
          </div>
        </>
      )}
      </div>
    </V40MainFrame>
  )
}
