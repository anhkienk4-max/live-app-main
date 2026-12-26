'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import type {
  V40LiveSessionEvent,
  V40Shift,
  V40ShiftStatus,
} from '@/lib/v40-frontend/contracts'
import {
  useV40Mutation,
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import {
  V40_AS_OF_MINUTES,
  V40_BRAND_NAMES,
  V40_DEMO_DAY,
} from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import {
  formatDateVn,
  formatDayMonthVn,
  formatMinutesHm,
  formatTimeRangeVn,
  isShiftMissingStaff,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import {
  V40BrandMark,
  V40Dialog,
  V40Empty,
  V40MainFrame,
  V40Notice,
  V40PlatformBadge,
  V40ShiftDetailModal,
  V40StatusBadge,
} from '../common/V40Primitives'

type LiveScopeTab = 'all' | 'active' | 'next' | 'missed' | 'done'
type LiveViewMode = 'cards' | 'table' | 'list'

export function V40LiveScreen() {
  const router = useRouter()
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const [scopeTab, setScopeTab] = React.useState<LiveScopeTab>('all')
  const [viewMode, setViewMode] = React.useState<LiveViewMode>('cards')
  const [dateFilter, setDateFilter] = React.useState(V40_DEMO_DAY)
  const [brandFilter, setBrandFilter] = React.useState('')
  const [search, setSearch] = React.useState('')

  const [consoleShift, setConsoleShift] = React.useState<V40Shift | null>(null)
  const [noteInput, setNoteInput] = React.useState('')
  const [noteKind, setNoteKind] = React.useState<V40LiveSessionEvent['kind']>('note')
  const [detailShift, setDetailShift] = React.useState<V40Shift | null>(null)

  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts(), [])
  const eventsQuery = useV40Query(
    ds => ds.listLiveEvents(consoleShift?.id),
    [consoleShift?.id],
  )
  const attendanceQuery = useV40Query(ds => ds.listAttendance(), [])

  const statusMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.transitionLiveStatus>[0]) => ds.transitionLiveStatus(input),
  )
  const noteMut = useV40Mutation(
    (ds, input: { shiftId: string; summary: string; kind: V40LiveSessionEvent['kind'] }) =>
      ds.appendLiveNote(input.shiftId, input.summary, input.kind),
  )

  const allShifts = React.useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data])
  const liveEvents = React.useMemo(() => eventsQuery.data ?? [], [eventsQuery.data])
  const attendance = React.useMemo(() => attendanceQuery.data ?? [], [attendanceQuery.data])

  const dayShifts = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return allShifts
      .filter(s => !s.archived && s.date === dateFilter)
      .filter(s => !brandFilter || s.brandName === brandFilter)
      .filter(s => !q || `${s.code} ${s.brandName} ${s.studio ?? ''} ${s.title}`.toLowerCase().includes(q))
  }, [allShifts, brandFilter, dateFilter, search])

  const isOverdueMissed = (s: V40Shift) =>
    (s.status === 'planned' || s.status === 'preparing') &&
    s.date === V40_DEMO_DAY &&
    s.startMinute + 10 < V40_AS_OF_MINUTES

  const scopedShifts = React.useMemo(() => {
    return dayShifts
      .filter(s => {
        if (scopeTab === 'active') return s.status === 'live' || s.status === 'paused'
        if (scopeTab === 'next') return s.status === 'planned' || s.status === 'preparing'
        if (scopeTab === 'missed') return isOverdueMissed(s)
        if (scopeTab === 'done') return s.status === 'done'
        return true
      })
      .sort((a, b) => {
        const rank = (s: V40Shift) => (s.status === 'live' ? 0 : s.status === 'paused' ? 1 : s.status === 'preparing' ? 2 : s.status === 'planned' ? 3 : 4)
        return rank(a) - rank(b) || a.startMinute - b.startMinute
      })
  }, [dayShifts, scopeTab])

  const kpiCounts = {
    live: dayShifts.filter(s => s.status === 'live').length,
    paused: dayShifts.filter(s => s.status === 'paused').length,
    missed: dayShifts.filter(isOverdueMissed).length,
    gaps: dayShifts.filter(s => s.status !== 'cancelled' && isShiftMissingStaff(s)).length,
    done: dayShifts.filter(s => s.status === 'done').length,
  }

  const handleStatusTransition = async (shift: V40Shift, nextStatus: V40ShiftStatus, note?: string) => {
    if (!canManage) return
    const res = await statusMut.execute({
      shiftId: shift.id,
      expectedVersion: shift.version,
      nextStatus,
      note,
    })
    if (!res.ok) {
      showToast(
        res.error?.code === 'STALE_DATA'
          ? t('Phiên đã thay đổi (STALE_DATA). Vui lòng tải lại.', 'Session version stale conflict. Reloading.')
          : (res.error?.message ?? t('Không thể chuyển trạng thái live.', 'Transition failed.')),
        'error',
      )
      await shiftsQuery.retry()
      return
    }
    showToast(t(`Đã chuyển ${shift.code} sang ${nextStatus}.`, `Transitioned ${shift.code} to ${nextStatus}.`), 'success')
    setConsoleShift(res.data ?? null)
    await Promise.all([shiftsQuery.retry(), eventsQuery.retry()])
  }

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!consoleShift || noteInput.trim().length < 2) return
    const res = await noteMut.execute({
      shiftId: consoleShift.id,
      summary: noteInput.trim(),
      kind: noteKind,
    })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể ghi nhật ký.', 'Note append failed.'), 'error')
      return
    }
    showToast(t('Đã ghi nhật ký phiên live.', 'Appended live session log.'), 'success')
    setNoteInput('')
    await eventsQuery.retry()
  }

  const shiftConcern = (s: V40Shift): string => {
    if (s.status === 'paused') return t('Phiên đang tạm dừng — cần kiểm tra tín hiệu.', 'Session paused — check signal.')
    if (isOverdueMissed(s)) return t('Đã quá giờ bắt đầu dự kiến mà chưa lên sóng.', 'Past scheduled start time without go-live.')
    if (isShiftMissingStaff(s) && s.status !== 'cancelled') return t('Thiếu nhân sự phân công.', 'Missing staff coverage.')
    if (!s.studio && s.executionSource === 'internal') return t('Chưa gán Studio.', 'Missing studio.')
    return ''
  }

  const readinessScore = (s: V40Shift) => {
    const checks = [
      Boolean(s.studio || s.executionSource !== 'internal'),
      Boolean(s.streamAccountName),
      !isShiftMissingStaff(s),
      attendance.some(a => a.shiftId === s.id && a.checkInMinute !== null),
    ]
    return Math.round((checks.filter(Boolean).length / checks.length) * 100)
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Trực tiếp', 'Live Operations')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(dateFilter)}</span> · {role}{' '}
              <button type="button" className="btn small" onClick={() => { void shiftsQuery.retry(); void eventsQuery.retry() }}>
                {t('Mô phỏng', 'As-of')} · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT
              </button>
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions">
            <button type="button" className="btn" onClick={() => { void shiftsQuery.retry(); void eventsQuery.retry() }}>
              <V40HtmlIcon name="refresh" /> {t('Làm mới', 'Refresh')}
            </button>
            <button type="button" className="btn primary" onClick={() => router.push('/reports')}>
              <V40HtmlIcon name="file" /> {t('Báo cáo', 'Reports')}
            </button>
            <button type="button" className="zb mini" onClick={() => router.push('/resources')}>
              <V40HtmlIcon name="calendar" /> {t('Điều phối Studio', 'Studio Coordinator')}
            </button>
          </div>
        </div>
      }
      contentAriaLabel={t('Bảng điều khiển trực tiếp', 'Live operations console')}
      contentTestId="v40-live-screen"
    >
      <div className="d17 app20 long-exempt12 density-normal">
        <div className="rail18">
          <div className="group" role="tablist" aria-label={t('Chế độ vận hành trực tiếp', 'Live ops modes')}>
            <button type="button" role="tab" aria-selected={scopeTab === 'all' || scopeTab === 'active'} onClick={() => setScopeTab('active')}>
              {t('Giám sát phát sóng', 'Stream Monitor')}
            </button>
            <button type="button" role="tab" aria-selected={scopeTab === 'next'} onClick={() => setScopeTab('next')}>
              {t('Sắp lên sóng', 'Upcoming')}
            </button>
            <button type="button" role="tab" aria-selected={scopeTab === 'missed'} onClick={() => setScopeTab('missed')}>
              {t('Cảnh báo trễ / thiếu', 'Late / Gap Alerts')}
            </button>
          </div>
          <div className="pair17">
            <button type="button" className="btn small" onClick={() => router.push('/staffing')}>
              {t('Điều phối ca', 'Shift Staffing')}
            </button>
            <button type="button" className="btn small" onClick={() => router.push('/swaps')}>
              {t('PASS khẩn cấp', 'Urgent PASS')}
            </button>
          </div>
        </div>

      {/* Filters bar */}
      <div className="pane17 filters18">
        <div className="line17">
          <div className="pair17">
            <input type="date" aria-label={t('Ngày vận hành', 'Date')} className="control" value={dateFilter} onChange={e => e.target.value && setDateFilter(e.target.value)} />
            <select aria-label={t('Thương hiệu', 'Brand')} className="control" value={brandFilter} onChange={e => setBrandFilter(e.target.value)}>
              <option value="">{t('Tất cả thương hiệu', 'All brands')}</option>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <input
              type="search"
              className="control"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={t('Tìm ca, studio, thương hiệu…', 'Search shift, studio…')}
            />
          </div>
          <div className="pair17">
            <div className="group" role="group" aria-label={t('Kiểu hiển thị', 'View mode')}>
              <button type="button" aria-pressed={viewMode === 'cards'} onClick={() => setViewMode('cards')}>{t('Thẻ', 'Cards')}</button>
              <button type="button" aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')}>{t('Bảng', 'Table')}</button>
              <button type="button" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}>{t('Danh sách', 'List')}</button>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="summary17">
        <button type="button" className="stat17 red17" onClick={() => setScopeTab('active')}>
          <i><V40HtmlIcon name="live" /></i>
          <span><small>{t('Đang live', 'Live Now')}</small><strong>{kpiCounts.live}</strong></span>
        </button>
        <button type="button" className="stat17 gold17" onClick={() => setScopeTab('active')}>
          <i><V40HtmlIcon name="alert" /></i>
          <span><small>{t('Gián đoạn', 'Paused')}</small><strong>{kpiCounts.paused}</strong></span>
        </button>
        <button type="button" className="stat17 gold17" onClick={() => setScopeTab('missed')}>
          <i><V40HtmlIcon name="clock" /></i>
          <span><small>{t('Quá giờ chưa mở', 'Overdue')}</small><strong>{kpiCounts.missed}</strong></span>
        </button>
        <button type="button" className="stat17" onClick={() => setScopeTab('next')}>
          <i><V40HtmlIcon name="users" /></i>
          <span><small>{t('Thiếu nhân sự', 'Staff Gap')}</small><strong>{kpiCounts.gaps}</strong></span>
        </button>
        <button type="button" className="stat17 green17" onClick={() => setScopeTab('done')}>
          <i><V40HtmlIcon name="check" /></i>
          <span><small>{t('Hoàn thành', 'Completed')}</small><strong>{kpiCounts.done}</strong></span>
        </button>
      </div>

      <section className="pane17">
        <div className="modes19">
          <div className="group" role="tablist">
            {([
              ['all', 'Tất cả', 'All'],
              ['active', 'Đang vận hành', 'Active'],
              ['next', 'Chưa bắt đầu', 'Upcoming'],
              ['missed', 'Quá giờ / Chưa xác nhận', 'Overdue'],
              ['done', 'Đã kết thúc', 'Done'],
            ] as const).map(([key, vi, en]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={scopeTab === key}
                onClick={() => setScopeTab(key)}
              >
                {t(vi, en)}
              </button>
            ))}
          </div>
        </div>

        <div className="line17" style={{ marginTop: 12 }}>
          <h2>{t(`Phiên phát sóng · ${scopedShifts.length} ca`, `Broadcast Sessions · ${scopedShifts.length}`)}</h2>
          <small>{t('Đồng hồ mẫu ICT · Bấm Điều hành để chuyển trạng thái & ghi nhật ký', 'Sample ICT Clock · Open Console for transitions & event log')}</small>
        </div>

        {scopedShifts.length === 0 ? (
          <V40Empty title={t('Không có phiên phù hợp', 'No matching sessions')} hint={t('Thử đổi ngày hoặc phạm vi lọc.', 'Try another date or filter.')} />
        ) : viewMode === 'table' ? (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>{t('Ca / Thương hiệu', 'Shift / Brand')}</th>
                  <th>{t('Giờ ICT', 'Time ICT')}</th>
                  <th>Studio / TK</th>
                  <th>{t('Trạng thái', 'Status')}</th>
                  <th>{t('Sẵn sàng', 'Readiness')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {scopedShifts.map(s => (
                  <tr key={s.id}>
                    <td>
                      <button type="button" className="link-btn" onClick={() => setConsoleShift(s)}>
                        <V40BrandMark brandName={s.brandName} size="mini" />
                        <span><strong>{s.brandName}</strong> <small>{s.code}</small></span>
                      </button>
                    </td>
                    <td>{formatDayMonthVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute)}</td>
                    <td>{s.studio || '—'} · <small>{s.streamAccountName || '—'}</small></td>
                    <td><V40StatusBadge status={s.status} /></td>
                    <td>{readinessScore(s)}%</td>
                    <td>
                      <div className="pair17">
                        <button type="button" className="btn small primary" onClick={() => setConsoleShift(s)}>
                          {t('Điều hành', 'Console')}
                        </button>
                        <button type="button" className="btn small" onClick={() => setDetailShift(s)}>
                          {t('Chi tiết ca', 'Shift Detail')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className={viewMode === 'list' ? 'form17' : 'grid17'} style={{ marginTop: 12 }}>
            {scopedShifts.map(s => {
              const concern = shiftConcern(s)
              const score = readinessScore(s)
              return (
                <article key={s.id} className="card17">
                  <div className="line17">
                    <div className="pair17">
                      <V40BrandMark brandName={s.brandName} />
                      <div>
                        <h3>{s.brandName}</h3>
                        <small>{s.platformName} · {s.studio || t('Chưa xếp studio', 'No studio')}</small>
                      </div>
                    </div>
                    <V40StatusBadge status={s.status} />
                  </div>

                  <small>{formatDayMonthVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute)} · v{s.version}</small>

                  <div className="numbers17">
                    <div>
                      <small>{t('Sẵn sàng', 'Ready')}</small>
                      <b>{score}%</b>
                    </div>
                    <div>
                      <small>Host</small>
                      <b>{s.assigned.host.length}/{s.req.host}</b>
                    </div>
                    <div>
                      <small>{t('Trợ / KT', 'Support/Tech')}</small>
                      <b>{s.assigned.assist.length + s.assigned.tech.length}/{s.req.assist + s.req.tech}</b>
                    </div>
                  </div>

                  {concern && <div className="flag17">{concern}</div>}

                  <div className="line17">
                    <small>{s.code} · <V40PlatformBadge platformName={s.platformName} /></small>
                    <div className="pair17">
                      <button type="button" className="btn small primary" onClick={() => setConsoleShift(s)}>
                        {t('Điều hành', 'Console')}
                      </button>
                      <button type="button" className="btn small" onClick={() => setDetailShift(s)}>
                        {t('Chi tiết', 'Details')}
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {/* LIVE SESSION CONSOLE MODAL */}
      <V40Dialog
        open={Boolean(consoleShift)}
        title={consoleShift ? `${t('Phiên Live', 'Live Session')} · ${consoleShift.brandName}` : ''}
        subtitle={consoleShift ? `${consoleShift.code} · ${formatDateVn(consoleShift.date)} ${formatTimeRangeVn(consoleShift.startMinute, consoleShift.endMinute)} · v${consoleShift.version}` : ''}
        onClose={() => setConsoleShift(null)}
        footer={
          consoleShift && (
            <>
              <button type="button" className="btn" onClick={() => setConsoleShift(null)}>{t('Đóng', 'Close')}</button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const s = consoleShift
                  setConsoleShift(null)
                  setDetailShift(s)
                }}
              >
                {t('Mở hồ sơ ca', 'Open Shift Drawer')}
              </button>
            </>
          )
        }
      >
        {consoleShift && (
          <div className="stack">
            <div className="line17">
              <div className="pair17">
                <V40StatusBadge status={consoleShift.status} />
                <span>{t('Sẵn sàng:', 'Readiness:')} <strong>{readinessScore(consoleShift)}%</strong></span>
              </div>
              {canManage && (
                <div className="pair17">
                  {(consoleShift.status === 'planned' || consoleShift.status === 'preparing') && (
                    <button
                      type="button"
                      className="btn small primary"
                      disabled={statusMut.pending}
                      onClick={() => void handleStatusTransition(consoleShift, 'live', t('Bắt đầu phát sóng từ Console.', 'Started live from Console.'))}
                    >
                      {t('Bắt đầu Live', 'Go Live')}
                    </button>
                  )}
                  {consoleShift.status === 'live' && (
                    <button
                      type="button"
                      className="btn small"
                      disabled={statusMut.pending}
                      onClick={() => void handleStatusTransition(consoleShift, 'paused', t('Tạm dừng phiên live.', 'Paused live session.'))}
                    >
                      {t('Báo gián đoạn', 'Pause')}
                    </button>
                  )}
                  {consoleShift.status === 'paused' && (
                    <button
                      type="button"
                      className="btn small primary"
                      disabled={statusMut.pending}
                      onClick={() => void handleStatusTransition(consoleShift, 'live', t('Tiếp tục phiên live.', 'Resumed live session.'))}
                    >
                      {t('Tiếp tục Live', 'Resume')}
                    </button>
                  )}
                  {(consoleShift.status === 'live' || consoleShift.status === 'paused') && (
                    <button
                      type="button"
                      className="btn small"
                      disabled={statusMut.pending}
                      onClick={() => void handleStatusTransition(consoleShift, 'done', t('Kết thúc phiên live.', 'Ended live session.'))}
                    >
                      {t('Kết thúc phiên', 'End Session')}
                    </button>
                  )}
                </div>
              )}
            </div>

            {!canManage && (
              <V40Notice tone="info">
                {t('Vai trò Member chỉ xem trạng thái phiên; Admin hoặc Leader thực hiện chuyển trạng thái.', 'Member role has read-only access to live state transitions.')}
              </V40Notice>
            )}

            <form className="row wrap inline" onSubmit={e => void handleAddNote(e)}>
              <select aria-label={t('Loại nhật ký', 'Log kind')} className="control" value={noteKind} onChange={e => setNoteKind(e.target.value as V40LiveSessionEvent['kind'])}>
                <option value="note">{t('Ghi chú vận hành', 'Note')}</option>
                <option value="incident">{t('Sự cố tín hiệu / thiết bị', 'Incident')}</option>
                <option value="rotator_check">{t('Kiểm tra định kỳ', 'Rotator Check')}</option>
              </select>
              <input
                type="text"
                className="control"
                style={{ flex: 1, minWidth: 200 }}
                value={noteInput}
                onChange={e => setNoteInput(e.target.value)}
                placeholder={t('Nhập diễn biến / ghi chú mới…', 'Add live note or incident summary…')}
              />
              <button type="submit" className="btn small primary" disabled={noteMut.pending}>
                {t('Ghi nhật ký', 'Append Log')}
              </button>
            </form>

            <div>
              <strong>{t('Dòng sự kiện phiên live', 'Session Event Timeline')} ({liveEvents.length})</strong>
              {liveEvents.length === 0 ? (
                <p className="subtitle" style={{ marginTop: 6 }}>{t('Chưa có sự kiện nào được ghi nhận cho phiên này.', 'No live events recorded yet.')}</p>
              ) : (
                <div className="table-wrap" style={{ marginTop: 6 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>ICT</th>
                        <th>{t('Loại', 'Kind')}</th>
                        <th>{t('Người ghi', 'Actor')}</th>
                        <th>{t('Nội dung', 'Summary')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {liveEvents.map(ev => (
                        <tr key={ev.id}>
                          <td>{formatMinutesHm(ev.minute)}</td>
                          <td><span className="tag">{ev.kind}</span></td>
                          <td>{ev.actorName}</td>
                          <td>{ev.summary}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </V40Dialog>

      <V40ShiftDetailModal
        shift={detailShift}
        onClose={() => {
          setDetailShift(null)
          void shiftsQuery.retry()
        }}
      />
      </div>
    </V40MainFrame>
  )
}
