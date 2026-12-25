'use client'
import { useEffect, useState, type ReactNode } from 'react'
import { Bell, Users, AlertTriangle, CheckCheck } from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { shiftService } from '@/lib/services/dataService'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import { useTranslation } from '@/lib/i18n'
import { WorkspaceDialog, Panel, WorkspaceTools } from './WorkspaceTools'
import { quietByUser } from './taskPreferences'

type Entry = {
  id: string
  shift: string
  name: string
  date: string
  label: string
  due: number
  time: string
}
type Progress = {
  read?: boolean
  pin?: boolean
  owner?: string
  until?: number
  state?: 'done' | 'archive' | 'doing' | 'open'
  log?: string[]
}
const progress = new Map<string, Progress>()
export function TaskCenter({
  children,
  count,
  revision,
}: {
  children: ReactNode
  count: number
  revision: number
}) {
  const { currentUser: user, users } = useCurrentUser()
  const { language } = useTranslation()
  const vi = language === 'vi',
    t = (v: string, e: string) => (vi ? v : e)
  const uid = user?.id || ''
  const manager = !!user && hasPermission(user, 'shifts.assign_staff')
  const [data, setData] = useState<Entry[]>()
  const [error, fail] = useState(false)
  const queryTab = useSearchParams().get('tab')
  const [tab, show] = useState(queryTab === 'mail' ? 'mail' : 'open'),
    [panel, expand] = useState(''),
    [modal, dialog] = useState('')
  const [query, find] = useState(''),
    [group, groupBy] = useState(true),
    [selected, pick] = useState<string[]>([])
  const [date, filter] = useState(''),
    [onlyToday, limit] = useState(false)
  const [page, paginate] = useState(1),
    [size, resize] = useState(20)
  const [tick, rerender] = useState(0)
  const [focus, inspect] = useState<Entry>()
  const [now, setNow] = useState(() => Date.now())
  const quiet = quietByUser.get(uid) ?? { enabled: false, start: '22:00', end: '07:00', group: false }
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  const role = resolveSystemPermission(user)
  useEffect(() => {
    if (!uid) return
    let active = true
    const q = { page: 1, pageSize: 50 as const }
    const t = (a: string, b: string) => (vi ? a : b)
    async function load() {
      const result =
        role === 'member'
          ? await shiftService.getRegistrationPage('mine', q)
          : await shiftService.getCalendarPage(q)
      const tasks: Entry[] = []
      for (const s of result.items) {
        if (s.archived_at || s.deleted_at || s.status === 'cancelled' || s.status === 'completed') continue
        const start = Date.parse(s.start_at || s.date + 'T' + s.start_time + '+07:00')
        if (!Number.isFinite(start)) continue
        const add = (code: string, label: string, due = start) =>
          tasks.push({
            id: s.id + '~' + code,
            name: s.title || s.id,
            shift: s.id,
            date: s.date,
            label,
            due,
            time: s.start_time.slice(0, 5) + ' – ' + s.end_time.slice(0, 5),
          })
        if (s.status === 'scheduled' && start <= now)
          add('wait', t('Đến giờ, chưa bắt đầu', 'Start overdue'), start + 900000)
        if (s.status === 'paused') add('pause', t('Live bị gián đoạn', 'Stream paused'), now)
        if (!s.studio) add('room', t('Thiếu studio hoặc thiết bị', 'Studio or equipment missing'))
        if (!s.live_link) add('link', t('Chưa có link livestream', 'Missing livestream link'))
        if (manager && result.registrations.some((r) => r.shift_id === s.id && r.status === 'pending'))
          add('staff', t('Chờ duyệt đăng ký', 'Registration pending'))
        if (s.status === 'live' && s.end_at && Date.parse(s.end_at) < now)
          add('over', t('Phiên đang vượt giờ', 'Stream overrun'), Date.parse(s.end_at))
      }
      if (active) {
        setData(tasks)
        fail(false)
      }
    }
    load().catch(() => {
      if (active) fail(true)
    })
    return () => {
      active = false
    }
  }, [uid, role, revision, manager, vi, now])
  const meta = (id: string) => progress.get(id) || {}
  const mine = (id: string) => meta(uid + '|' + id)
  function patch(ids: string[], change: Progress, action: string) {
    for (const id of ids) {
      const key = uid + '|' + id,
        old = meta(key)
      progress.set(key, {
        ...old,
        ...change,
        log: [...(old.log || []), new Date().toLocaleTimeString(vi ? 'vi-VN' : 'en-GB') + ' · ' + action],
      })
    }
    pick([])
    rerender(tick + 1)
  }
  const owner = (r: Entry) =>
    users.find((u) => u.id === mine(r.id).owner)?.full_name || t('Chưa nhận', 'Unassigned')
  const today = getCurrentBusinessDate()
  const entries = (data || [])
    .filter(
      (r) =>
        (!date || r.date === date) &&
        (!onlyToday || r.date === today) &&
        [r.name, r.label, r.shift, owner(r)].join(' ').toLowerCase().includes(query.toLowerCase().trim()),
    )
    .sort((a, b) => Number(!!mine(b.id).pin) - Number(!!mine(a.id).pin) || a.due - b.due)
  const state = (r: Entry) => ((mine(r.id).until || 0) > now ? 'later' : mine(r.id).state || 'open')
  const current = (r: Entry) => ['open', 'doing'].includes(state(r))
  const tabs = [
    ['open', 'Cần xử lý', 'To do'],
    ['doing', 'Đang xử lý', 'In progress'],
    ['late', 'Quá hạn', 'Overdue'],
    ['mine', 'Của tôi', 'Mine'],
    ['later', 'Nhắc lại', 'Snoozed'],
    ['done', 'Hoàn tất', 'Completed'],
    ['archive', 'Lưu trữ', 'Archived'],
    ['mail', 'Hộp thư', 'Inbox'],
  ]
  const rows = (id: string) =>
    entries.filter((r) =>
      id === 'late'
        ? current(r) && r.due < now
        : id === 'mine'
          ? current(r) && mine(r.id).owner === uid
          : state(r) === id,
    )
  const all = rows(tab),
    pages = Math.max(1, Math.ceil(all.length / size)),
    activePage = Math.min(page, pages)
  const visible = all.slice((activePage - 1) * size, activePage * size)
  const groups = new Map<string, Entry[]>()
  for (const r of visible) {
    const k = group ? r.shift : r.id
    groups.set(k, [...(groups.get(k) || []), r])
  }
  function choose(id: string) {
    show(id)
    paginate(1)
    pick([])
  }
  function detail(r: Entry) {
    inspect(r)
    patch([r.id], { read: true }, t('Đã đọc', 'Read'))
    dialog('task')
  }
  const take = (id: string) =>
    patch([id], { owner: uid, state: 'doing', until: 0, read: true }, t('Tiếp nhận', 'Claimed'))
  const panels = [
    ['kanban', 'Kanban', 'Kanban'],
    ['workers', 'Theo người', 'By person'],
    ['sla', 'SLA & tồn đọng', 'SLA & backlog'],
  ]
  const close = () => dialog('')
  const fmt = (time: number) =>
    new Date(time).toLocaleString(vi ? 'vi-VN' : 'en-GB', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  const filterButton = (
    <button className="btn small" onClick={() => dialog('filter')}>
      {t('Bộ lọc', 'Filters')}
    </button>
  )
  const switchPanel = (id: string) => expand(panel === id ? '' : id)
  const action = (r: Entry) => (
    <button className="btn small primary" onClick={() => detail(r)}>
      {t('Xử lý', 'Open')}
    </button>
  )
  const blank = (
    <p className="x-empty">
      {error
        ? t('Không thể tải công việc.', 'Unable to load tasks.')
        : data
          ? t('Chưa có dữ liệu trong phạm vi này.', 'Nothing in this view.')
          : t('Đang tải…', 'Loading…')}
    </p>
  )
  return (
    <>
      <WorkspaceTools
        filter={() => dialog('filter')}
        extra={
          <button className="btn small" onClick={() => dialog('quiet')}>
            {t('Cách nhận tin', 'Delivery')}
          </button>
        }
      >
        {panels.map(([id, v, e]) => (
          <button
            key={id}
            className="btn small ghost"
            aria-pressed={panel === id}
            onClick={() => switchPanel(id)}
          >
            {t(v, e)}
          </button>
        ))}
      </WorkspaceTools>
      {panel && (
        <Panel
          title={
            panel === 'kanban'
              ? t('Bảng công việc', 'Task board')
              : panel === 'sla'
                ? t('Thời hạn và tồn đọng', 'Deadlines & backlog')
                : t('Tải theo người phụ trách', 'Workload by owner')
          }
          close={() => expand('')}
          actions={filterButton}
        >
          {panel === 'kanban' ? (
            <div className="x-three">
              {['open', 'doing', 'done'].map((id) => (
                <section
                  className="v40-stack"
                  key={id}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const r = entries.find((r) => r.id === e.dataTransfer.getData('text/plain'))
                    if (r)
                      patch([r.id], { state: id as Progress['state'], owner: id === 'open' ? '' : uid }, id)
                  }}
                >
                  <b>
                    {tabs.find((a) => a[0] === id)?.[vi ? 1 : 2]} · {rows(id).length}
                  </b>
                  {rows(id).map((r) => (
                    <button
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData('text/plain', r.id)}
                      className="panel x-body"
                      key={r.id}
                      onClick={() => detail(r)}
                    >
                      {r.name} · {r.label}
                    </button>
                  ))}
                </section>
              ))}
            </div>
          ) : panel === 'workers' ? (
            [...new Set(entries.map(owner))].map((name) => (
              <div key={name} className="x-line">
                <b>{name}</b>
                <span>
                  {entries.filter((r) => owner(r) === name).length} {t('việc', 'tasks')}
                </span>
              </div>
            ))
          ) : rows('late').length ? (
            rows('late').map((r) => (
              <div className="x-line" key={r.id}>
                {r.name} · {r.label} · {fmt(r.due)} {action(r)}
              </div>
            ))
          ) : (
            blank
          )}
        </Panel>
      )}
      <div className="x-page v40-task-center">
        <div className="x-four">
          {[Bell, Users, AlertTriangle, CheckCheck].map((Icon, i) => {
            const [id, v, e] = tabs[[0, 1, 2, 5][i]]
            return (
              <button className="panel sd-kpi" key={id} onClick={() => choose(id)}>
                <span className={'sd-kpi-icon ' + ['blue', 'blue', 'red', 'green'][i]}>
                  <Icon />
                </span>
                <div>
                  <span>{t(v, e)}</span>
                  <strong>
                    {i === 3
                      ? Math.round((rows(id).length * 100) / Math.max(1, entries.length)) + '%'
                      : rows(id).length}
                  </strong>
                  <small>{t('Trong phạm vi quyền', 'Within your scope')}</small>
                </div>
              </button>
            )
          })}
        </div>
        <nav className="x-tabs panel" aria-label={t('Công việc', 'Tasks')}>
          {tabs.map(([id, v, e]) => (
            <button
              key={id}
              aria-pressed={tab === id}
              data-testid={'task-tab-' + id}
              className={'btn small ' + (tab === id ? 'primary' : 'ghost')}
              onClick={() => choose(id)}
            >
              {t(v, e)} {id === 'mail' ? count : rows(id).length}
            </button>
          ))}
        </nav>
        {tab === 'mail' ? (
          children
        ) : (
          <section className="panel x-card">
            <div className="x-head">
              <h2>{t('Công việc vận hành', 'Operational tasks')}</h2>
              <small className="x-muted">
                {all.length} {t('việc', 'tasks')} · {new Set(all.map((r) => r.shift)).size}{' '}
                {t('ca', 'shifts')}
              </small>
            </div>
            <div className="x-body">
              <small className="x-muted">
                {t(
                  'Dữ liệu theo phạm vi đã chọn. Trạng thái đọc được theo dõi riêng. Thao tác công việc lưu trong phiên.',
                  'Filtered tasks. Read status is separate. Changes last for this session.',
                )}
              </small>
              <div className="x-line">
                <form
                  id="x-find"
                  onSubmit={(e) => {
                    e.preventDefault()
                    find(String(new FormData(e.currentTarget).get('q')))
                    paginate(1)
                    pick([])
                  }}
                >
                  <input
                    type="search"
                    name="q"
                    aria-label={t('Tìm việc', 'Find task')}
                    placeholder={t('Tìm ca, nội dung, người nhận…', 'Search shifts, text, assignee…')}
                  />
                  <button className="btn small">{t('Tìm', 'Search')}</button>
                </form>
                <div className="x-actions">
                  <button
                    className="btn small"
                    aria-pressed={onlyToday}
                    onClick={() => {
                      limit(!onlyToday)
                      pick([])
                    }}
                  >
                    {onlyToday ? t('Hôm nay', 'Today') : t('Theo bộ lọc ca', 'Shift filters')}
                  </button>
                  {filterButton}
                  <button className="btn small" onClick={() => groupBy(!group)}>
                    {group ? t('Tách từng việc', 'Ungroup') : t('Gom theo ca', 'Group by shift')}
                  </button>
                </div>
              </div>
              <div className="x-actions">
                <button
                  className="btn small"
                  onClick={() => pick(selected.length ? [] : visible.map((r) => r.id))}
                >
                  {selected.length ? t('Bỏ chọn', 'Deselect') : t('Chọn tất cả', 'Select all')}
                </button>
                <small>
                  {selected.length} {t('đã chọn', 'selected')}
                </small>
                <button
                  className="btn small"
                  disabled={!selected.length}
                  onClick={() => patch(selected, { read: true }, t('Đã đọc', 'Read'))}
                >
                  {t('Đánh dấu đã đọc', 'Mark read')}
                </button>
                {manager && (
                  <button className="btn small" disabled={!selected.length} onClick={() => dialog('give')}>
                    {t('Giao việc', 'Assign')}
                  </button>
                )}
                <button
                  className="btn small"
                  disabled={!selected.length}
                  onClick={() =>
                    patch(
                      selected,
                      { state: tab === 'archive' ? 'open' : 'archive', until: 0 },
                      tab === 'archive' ? 'open' : 'archive',
                    )
                  }
                >
                  {tab === 'archive' ? t('Khôi phục', 'Restore') : t('Lưu trữ', 'Archive')}
                </button>
              </div>
              {!all.length && blank}
              {[...groups].map(([id, list]) => (
                <section className="x-task-set" key={id}>
                  <div className="x-line">
                    <div className="x-actions">
                      <Link
                        className="name x-name"
                        href={'/calendar?shift_id=' + encodeURIComponent(list[0].shift)}
                      >
                        {list[0].name}
                      </Link>
                      <small className="x-muted">
                        {list[0].date} · {list[0].time}
                      </small>
                    </div>
                    <small className="x-muted">{list[0].shift}</small>
                  </div>
                  {list.map((r) => (
                    <article key={r.id} className={'x-task ' + (mine(r.id).read ? '' : 'new')}>
                      <input
                        type="checkbox"
                        aria-label={t('Chọn ', 'Select ') + r.label}
                        checked={selected.includes(r.id)}
                        onChange={(e) =>
                          pick(e.target.checked ? [...selected, r.id] : selected.filter((x) => x !== r.id))
                        }
                      />
                      <button className="x-task-title" onClick={() => detail(r)}>
                        {r.label}
                        <small className="x-muted">
                          {owner(r)} · {t('Hạn', 'Due')} {fmt(r.due)}
                        </small>
                      </button>
                      <span className={'x-tag ' + (r.due < now && current(r) ? 'red' : '')}>
                        {current(r) && r.due < now
                          ? t('Quá hạn', 'Late')
                          : tabs.find((a) => a[0] === state(r))?.[vi ? 1 : 2]}
                      </span>
                      <div className="x-actions">
                        <button
                          className="btn small ghost"
                          onClick={() => patch([r.id], { pin: !mine(r.id).pin }, t('Ghim', 'Pin'))}
                        >
                          {mine(r.id).pin ? t('Bỏ ghim', 'Unpin') : t('Ghim', 'Pin')}
                        </button>
                        {state(r) === 'open' && (
                          <button className="btn small" onClick={() => take(r.id)}>
                            {t('Nhận', 'Claim')}
                          </button>
                        )}
                        {action(r)}
                      </div>
                    </article>
                  ))}
                </section>
              ))}
              <div className="x-line">
                <select
                  aria-label={t('Mỗi trang', 'Page size')}
                  value={size}
                  onChange={(e) => {
                    resize(Number(e.target.value))
                    choose(tab)
                  }}
                >
                  {[20, 50, 100].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <div className="x-actions">
                  <button
                    className="btn small"
                    disabled={activePage === 1}
                    onClick={() => {
                      pick([])
                      paginate(activePage - 1)
                    }}
                  >
                    ‹
                  </button>
                  {activePage}/{pages}
                  <button
                    className="btn small"
                    disabled={activePage >= pages}
                    onClick={() => {
                      pick([])
                      paginate(activePage + 1)
                    }}
                  >
                    ›
                  </button>
                </div>
              </div>
            </div>
          </section>
        )}
      </div>
      {modal === 'task' && focus && (
        <WorkspaceDialog drawer close={close} title={focus.label}>
          <p>
            {focus.name} · {focus.date} · {focus.time}
          </p>
          <div className="x-line">
            {t('Phụ trách', 'Assignee')} · {owner(focus)}{' '}
            <span>
              {t('Hạn xử lý', 'Due')} · {fmt(focus.due)}
            </span>
          </div>
          <Link className="btn primary" href={'/calendar?shift_id=' + encodeURIComponent(focus.shift)}>
            {t('Mở chi tiết ca', 'View shift')}
          </Link>
          <h3>{t('Lịch sử xử lý', 'Activity')}</h3>
          {mine(focus.id).log?.map((v, i) => <small key={i}>{v}</small>)}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              patch([focus.id], {}, String(new FormData(e.currentTarget).get('note')))
              e.currentTarget.reset()
            }}
          >
            <label>
              {t('Trao đổi & tiến độ', 'Discussion & progress')}
              <textarea name="note" required />
            </label>
            <button className="btn small">{t('Thêm ghi chú', 'Add note')}</button>
          </form>
          <div className="x-actions">
            <button
              className="btn"
              onClick={() => {
                take(focus.id)
                close()
              }}
            >
              {t('Tiếp nhận', 'Claim')}
            </button>
            {manager && (
              <button
                className="btn"
                onClick={() => {
                  pick([focus.id])
                  dialog('give')
                }}
              >
                {t('Giao / chuyển việc', 'Reassign')}
              </button>
            )}
            <button
              className="btn"
              onClick={() => {
                patch([focus.id], { until: Date.now() + 900000 }, t('Nhắc lại', 'Snooze'))
                close()
              }}
            >
              {t('Nhắc lại', 'Snooze')} · 15′
            </button>
            <button
              className="btn"
              onClick={() => {
                patch([focus.id], { state: 'done', until: 0 }, t('Hoàn tất', 'Done'))
                close()
              }}
            >
              {t('Hoàn tất việc demo', 'Complete demo task')}
            </button>
          </div>
        </WorkspaceDialog>
      )}
      {modal === 'give' && manager && (
        <WorkspaceDialog drawer title={t('Giao việc', 'Assign')} close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              patch(
                selected,
                { owner: String(new FormData(e.currentTarget).get('owner')), state: 'doing', until: 0 },
                t('Giao việc', 'Assign'),
              )
              close()
            }}
          >
            <select name="owner" required aria-label={t('Phụ trách', 'Owner')}>
              {users
                .filter((u) => u.status === 'active')
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
            </select>
            <button className="btn primary">{t('Giao việc', 'Assign')}</button>
          </form>
        </WorkspaceDialog>
      )}
      {modal === 'filter' && (
        <WorkspaceDialog drawer title={t('Bộ lọc ca trực', 'Shift filters')} close={close}>
          <label>
            {t('Ngày', 'Date')}
            <input
              type="date"
              value={date}
              onChange={(e) => {
                filter(e.target.value)
                pick([])
              }}
            />
          </label>
          <div className="x-actions">
            <button
              className="btn"
              onClick={() => {
                filter('')
                limit(false)
                pick([])
              }}
            >
              {t('Đặt lại', 'Reset')}
            </button>
            <button className="btn primary" onClick={close}>
              {t('Áp dụng', 'Apply')}
            </button>
          </div>
        </WorkspaceDialog>
      )}
      {modal === 'quiet' && (
        <WorkspaceDialog
          drawer
          title={t('Chống quá tải thông báo', 'Notification preferences')}
          close={close}
        >
          <p>{t('Công việc khẩn cấp vẫn hiện trên chuông.', 'Urgent notices remain visible.')}</p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              quietByUser.set(uid, {
                enabled: f.has('enabled'),
                start: String(f.get('start')),
                end: String(f.get('end')),
                group: f.has('group'),
              })
              close()
            }}
          >
            <label>
              <input type="checkbox" name="enabled" defaultChecked={quiet.enabled} />
              {t('Bật khung giờ yên lặng', 'Quiet hours')}
            </label>
            <div className="x-two">
              <label>
                {t('Từ giờ', 'From')}
                <input type="time" required name="start" defaultValue={quiet.start} />
              </label>
              <label>
                {t('Đến giờ', 'Until')}
                <input type="time" required name="end" defaultValue={quiet.end} />
              </label>
            </div>
            <label>
              <input type="checkbox" name="group" defaultChecked={quiet.group} />
              {t('Gom số nhắc theo ca trên chuông', 'Group reminders per shift')}
            </label>
            <button className="btn primary">{t('Lưu', 'Save')}</button>
          </form>
        </WorkspaceDialog>
      )}
    </>
  )
}
