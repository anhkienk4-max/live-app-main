'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import type { V40Shift } from '@/lib/v40-frontend/contracts'
import { useV40Query, useV40Shell, useV40Toast } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { addV40Days, V40_AS_OF_MINUTES, V40_DEMO_DAY } from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon, type V40SvgName } from '@/lib/v40-frontend/icons'
import {
  V40BrandMark,
  V40Dialog,
  V40Empty,
  V40ShiftDetailModal,
  V40ShiftFormModal,
  V40StatusBadge,
} from '../common/V40Primitives'
import {
  formatDateVn,
  formatDayMonthVn,
  formatMinutesHm,
  formatTimeRangeVn,
  isShiftMissingStaff,
} from '@/lib/v40-frontend/view-models/shiftViewModels'

type HomeRange = 'day' | 'week' | 'month' | 'table'
type HomeZoneKey = 'plan' | 'health' | 'totals' | 'recent' | 'trend' | 'activity'

const DEFAULT_ORDER: HomeZoneKey[] = ['plan', 'health', 'totals', 'recent', 'trend', 'activity']

const QUICK_NAVS: Array<{ labelVi: string; labelEn: string; icon: V40SvgName; href: string }> = [
  { labelVi: 'Ca trực', labelEn: 'Shifts', icon: 'users', href: '/shifts' },
  { labelVi: 'Lịch', labelEn: 'Calendar', icon: 'calendar', href: '/calendar' },
  { labelVi: 'Ca đang mở', labelEn: 'Open Shifts', icon: 'clock', href: '/calendar?tab=open' },
  { labelVi: 'Lịch trình của tôi', labelEn: 'My Schedule', icon: 'calendar', href: '/calendar?tab=mine' },
  { labelVi: 'Chấm công', labelEn: 'Attendance', icon: 'check', href: '/calendar?tab=attendance' },
  { labelVi: 'Đổi ca', labelEn: 'Swaps', icon: 'swap', href: '/swaps' },
  { labelVi: 'Thông báo', labelEn: 'Notifications', icon: 'bell', href: '/notifications' },
  { labelVi: 'Hồ sơ', labelEn: 'Profile', icon: 'person', href: '/profile' },
  { labelVi: 'Cài đặt', labelEn: 'Settings', icon: 'settings', href: '/settings' },
  { labelVi: 'Điều phối ca', labelEn: 'Staffing', icon: 'users', href: '/staffing' },
]

export function V40HomeScreen() {
  const router = useRouter()
  const { role, language, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const [anchorDate, setAnchorDate] = React.useState(V40_DEMO_DAY)
  const [range, setRange] = React.useState<HomeRange>('week')
  const [planMode, setPlanMode] = React.useState<'timeline' | 'list'>('timeline')
  const [showBrandPerf, setShowBrandPerf] = React.useState(false)
  const [trendDays, setTrendDays] = React.useState<7 | 30>(7)
  const [brandFilter, setBrandFilter] = React.useState('')
  const [pinnedIdx, setPinnedIdx] = React.useState<number[]>([0, 1, 2, 3, 4])
  const [zoneOrder, setZoneOrder] = React.useState<HomeZoneKey[]>(DEFAULT_ORDER)
  const [hiddenZones, setHiddenZones] = React.useState<HomeZoneKey[]>([])
  const [watchMode, setWatchMode] = React.useState(false)

  const [allFeaturesOpen, setAllFeaturesOpen] = React.useState(false)
  const [layoutModalOpen, setLayoutModalOpen] = React.useState(false)
  const [filterModalOpen, setFilterModalOpen] = React.useState(false)
  const [presetModalOpen, setPresetModalOpen] = React.useState(false)
  const [presets, setPresets] = React.useState<Array<{ name: string; range: HomeRange; brand: string }>>([
    { name: 'Tuần vận hành mặc định', range: 'week', brand: '' },
  ])
  const [newPresetName, setNewPresetName] = React.useState('')
  const [kpiListModal, setKpiListModal] = React.useState<{ title: string; shifts: V40Shift[] } | null>(null)
  const [selectedShift, setSelectedShift] = React.useState<V40Shift | null>(null)
  const [editingShift, setEditingShift] = React.useState<V40Shift | null>(null)

  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts({}), [])
  const tasksQuery = useV40Query(ds => ds.listTasks(), [])
  const reportsQuery = useV40Query(ds => ds.listReports(), [])
  const regsQuery = useV40Query(ds => ds.listRegistrations(), [])
  const swapsQuery = useV40Query(ds => ds.listSwapRequests(), [])
  const auditQuery = useV40Query(ds => ds.listAuditLogs(), [])

  const allShifts = React.useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data])
  const tasks = React.useMemo(() => tasksQuery.data ?? [], [tasksQuery.data])
  const reports = React.useMemo(() => reportsQuery.data ?? [], [reportsQuery.data])
  const regs = React.useMemo(() => regsQuery.data ?? [], [regsQuery.data])
  const swaps = React.useMemo(() => swapsQuery.data ?? [], [swapsQuery.data])
  const audits = React.useMemo(() => auditQuery.data ?? [], [auditQuery.data])

  const bounds = React.useMemo((): [string, string] => {
    if (range === 'day') return [anchorDate, anchorDate]
    if (range === 'month') return [`${anchorDate.slice(0, 7)}-01`, `${anchorDate.slice(0, 7)}-31`]
    if (range === 'table') return [addV40Days(anchorDate, -11), addV40Days(anchorDate, 12)]
    return [addV40Days(anchorDate, -3), addV40Days(anchorDate, 3)]
  }, [anchorDate, range])

  const periodShifts = React.useMemo(() => {
    const [from, to] = bounds
    return allShifts
      .filter(s => s.date >= from && s.date <= to && (!brandFilter || s.brandName === brandFilter))
      .sort((a, b) => (a.date === b.date ? a.startMinute - b.startMinute : a.date.localeCompare(b.date)))
  }, [allShifts, bounds, brandFilter])

  const dayShifts = React.useMemo(
    () => periodShifts.filter(s => s.date === anchorDate),
    [anchorDate, periodShifts],
  )
  const liveShifts = React.useMemo(() => periodShifts.filter(s => s.status === 'live'), [periodShifts])
  const upcomingShifts = React.useMemo(
    () =>
      periodShifts.filter(
        s => s.status === 'planned' && (s.date > V40_DEMO_DAY || (s.date === V40_DEMO_DAY && s.startMinute > V40_AS_OF_MINUTES)),
      ),
    [periodShifts],
  )
  const shortageShifts = React.useMemo(() => periodShifts.filter(isShiftMissingStaff), [periodShifts])
  const doneShifts = React.useMemo(() => periodShifts.filter(s => s.status === 'done'), [periodShifts])
  const pendingApprovalShifts = React.useMemo(() => {
    const pendingRegIds = new Set(regs.filter(r => r.status === 'pending').map(r => r.shiftId))
    const pendingSwapIds = new Set(swaps.filter(s => s.status === 'pending_approval').map(s => s.sourceShiftId))
    return periodShifts.filter(s => pendingRegIds.has(s.id) || pendingSwapIds.has(s.id))
  }, [periodShifts, regs, swaps])
  const myNextShift = React.useMemo(
    () => allShifts.find(s => (s.isMine || s.hasOwnAssignment) && s.status !== 'done' && s.status !== 'cancelled') ?? null,
    [allShifts],
  )

  const movePeriod = (dir: -1 | 1) => {
    const step = range === 'day' ? 1 : range === 'week' ? 7 : 30
    setAnchorDate(prev => addV40Days(prev, dir * step))
  }

  const periodLabel = `${formatDayMonthVn(bounds[0])} – ${formatDateVn(bounds[1])}`

  const kpiCards = React.useMemo((): Array<{
    label: string
    value: number
    sub: string
    icon: V40SvgName
    tone: string
    list: V40Shift[]
  }> => {
    const firstList = canManage ? periodShifts : periodShifts.filter(s => s.isMine || s.hasOwnAssignment)
    const fourthList = canManage ? shortageShifts : periodShifts.filter(s => s.registrationOpen)
    return [
      {
        label: canManage ? t('Ca trong kỳ', 'Shifts in period') : t('Ca của tôi', 'My shifts'),
        value: firstList.length,
        sub: t('Theo bộ lọc hiện tại', 'In active period'),
        icon: 'calendar',
        tone: 'blue',
        list: firstList,
      },
      {
        label: t('Đang live', 'Live now'),
        value: liveShifts.length,
        sub: t('Đã xác nhận', 'Active on air'),
        icon: 'live',
        tone: 'red',
        list: liveShifts,
      },
      {
        label: t('Sắp bắt đầu', 'Upcoming'),
        value: upcomingShifts.length,
        sub: t('Theo ngưỡng', 'Upcoming window'),
        icon: 'clock',
        tone: 'blue',
        list: upcomingShifts,
      },
      {
        label: canManage ? t('Thiếu nhân sự', 'Needs staff') : t('Ca đang mở', 'Open shifts'),
        value: fourthList.length,
        sub: canManage ? t('Cần bổ sung', 'Shortage') : t('Có thể đăng ký', 'Open to apply'),
        icon: 'users',
        tone: 'amber',
        list: fourthList,
      },
      {
        label: t('Chờ duyệt', 'Pending review'),
        value: pendingApprovalShifts.length,
        sub: t('Ca cần duyệt', 'Registrations & swaps'),
        icon: 'file',
        tone: 'blue',
        list: pendingApprovalShifts,
      },
      {
        label: t('Hoàn thành', 'Completed'),
        value: doneShifts.length,
        sub: `${periodShifts.length ? Math.round((doneShifts.length / periodShifts.length) * 100) : 0}%`,
        icon: 'check',
        tone: 'green',
        list: doneShifts,
      },
    ]
  }, [canManage, doneShifts, liveShifts, pendingApprovalShifts, periodShifts, shortageShifts, t, upcomingShifts])

  const trendPoints = React.useMemo(() => {
    const start = addV40Days(anchorDate, -(trendDays - 1))
    return Array.from({ length: trendDays }, (_, i) => {
      const d = addV40Days(start, i)
      const list = allShifts.filter(s => s.date === d)
      return {
        date: d,
        planned: list.length,
        liveDone: list.filter(s => s.status === 'live' || s.status === 'done').length,
      }
    })
  }, [allShifts, anchorDate, trendDays])
  const trendMax = Math.max(1, ...trendPoints.map(p => p.planned))

  const brandsInPeriod = React.useMemo(
    () => [...new Set(periodShifts.map(s => s.brandName))],
    [periodShifts],
  )

  const qualityIssues = React.useMemo(
    () => periodShifts.filter(s => !s.studio || !s.streamAccountName || isShiftMissingStaff(s)),
    [periodShifts],
  )
  const openTasks = tasks.filter(task => !task.done && (role === 'Admin' || task.assigneeRole === role))

  const renderZone = (key: HomeZoneKey) => {
    if (key === 'plan') {
      return (
        <div className="x-split">
          <section className="panel x-card x-timeline">
            <div className="subhead">
              <h3>
                <V40HtmlIcon name="calendar" /> {t('Lịch vận hành', 'Operations schedule')} · {formatDayMonthVn(anchorDate)}
              </h3>
              <div className="segmented" role="group" aria-label={t('Kiểu lịch', 'Schedule mode')}>
                <button type="button" aria-pressed={planMode === 'timeline'} onClick={() => setPlanMode('timeline')}>
                  Timeline
                </button>
                <button type="button" aria-pressed={planMode === 'list'} onClick={() => setPlanMode('list')}>
                  {t('Danh sách', 'List')}
                </button>
              </div>
            </div>
            {dayShifts.length === 0 ? (
              <V40Empty title={t('Không có ca trong ngày chọn', 'No shifts on selected date')} />
            ) : planMode === 'timeline' ? (
              <div className="stack">
                {dayShifts.map(s => {
                  const leftPct = Math.max(0, Math.min(85, (s.startMinute / 1440) * 100))
                  const widthPct = Math.max(12, Math.min(100 - leftPct, ((Math.min(1440, s.endMinute) - s.startMinute) / 1440) * 100))
                  return (
                    <button
                      key={s.id}
                      type="button"
                      className="x-row"
                      onClick={() => setSelectedShift(s)}
                    >
                      <V40BrandMark brandName={s.brandName} size="mini" />
                      <span style={{ flex: 1 }}>
                        <b>{s.brandName} · {s.studio || 'Studio'}</b>
                        <small className="hint">{formatTimeRangeVn(s.startMinute, s.endMinute, language)} · {s.platformName}</small>
                        <span className="av5-progress light" style={{ display: 'block', marginTop: 4, position: 'relative' }}>
                          <i style={{ marginLeft: `${leftPct}%`, width: `${widthPct}%`, display: 'block' }} />
                        </span>
                      </span>
                      <V40StatusBadge status={s.status} language={language} />
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="stack">
                {dayShifts.map(s => (
                  <button key={s.id} type="button" className="x-row" onClick={() => setSelectedShift(s)}>
                    <V40BrandMark brandName={s.brandName} size="mini" />
                    <span>
                      <b>{s.title}</b>
                      <small className="hint">{formatDayMonthVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute, language)}</small>
                    </span>
                    <V40StatusBadge status={s.status} language={language} />
                  </button>
                ))}
              </div>
            )}
          </section>

          <div className="x-right">
            <section className="panel x-card">
              <div className="subhead">
                <h3><V40HtmlIcon name="alert" /> {t('Cần chú ý', 'Needs attention')}</h3>
                <button type="button" className="btn small ghost" onClick={() => router.push('/notifications')}>
                  {t('Công việc', 'Tasks')} <V40HtmlIcon name="right" />
                </button>
              </div>
              <div className="stack">
                <button
                  type="button"
                  className="x-row x-alert"
                  onClick={() => setKpiListModal({ title: t('Thiếu nhân sự', 'Needs staff'), shifts: shortageShifts })}
                >
                  <span>{t('Thiếu nhân sự', 'Needs staff')}</span>
                  <span className="badge short">{shortageShifts.length} {t('ca', 'shifts')}</span>
                  <V40HtmlIcon name="right" />
                </button>
                <button
                  type="button"
                  className="x-row x-alert"
                  onClick={() => setKpiListModal({ title: t('Chất lượng dữ liệu', 'Data quality'), shifts: qualityIssues })}
                >
                  <span>{t('Chất lượng dữ liệu', 'Data quality')}</span>
                  <span className="badge planned">{qualityIssues.length} {t('ca', 'shifts')}</span>
                  <V40HtmlIcon name="right" />
                </button>
                <button type="button" className="x-row x-alert" onClick={() => router.push('/notifications')}>
                  <span>{t('Công việc đang mở', 'Open tasks')}</span>
                  <span className="badge error">{openTasks.length} {t('việc', 'tasks')}</span>
                  <V40HtmlIcon name="right" />
                </button>
              </div>
            </section>

            <section className="panel x-card">
              <div className="subhead">
                <h3><V40HtmlIcon name="live" /> {t('Đang live', 'Live now')}</h3>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={() => router.push('/live')}
                >
                  {t(`Xem ${liveShifts.length} ca`, `View ${liveShifts.length}`)}
                </button>
              </div>
              <div className="stack">
                {liveShifts.length === 0 ? (
                  <p className="hint">{t('Không có phiên đang live.', 'No active live sessions.')}</p>
                ) : (
                  liveShifts.slice(0, 5).map(s => (
                    <button key={s.id} type="button" className="x-row" onClick={() => setSelectedShift(s)}>
                      <V40BrandMark brandName={s.brandName} size="mini" />
                      <span>
                        <b>{s.brandName}</b>
                        <small className="hint">{formatTimeRangeVn(s.startMinute, s.endMinute, language)}</small>
                      </span>
                      <span className="badge live">{Math.max(1, V40_AS_OF_MINUTES - s.startMinute)} {t('phút', 'min')}</span>
                    </button>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )
    }

    if (key === 'health') {
      const fullStaffPct = periodShifts.length
        ? Math.round(((periodShifts.length - shortageShifts.length) / periodShifts.length) * 100)
        : 100
      const donePct = periodShifts.length ? Math.round((doneShifts.length / periodShifts.length) * 100) : 0
      const readyPct = periodShifts.length
        ? Math.round((periodShifts.filter(s => Boolean(s.studio)).length / periodShifts.length) * 100)
        : 100
      return (
        <div className="x-two">
          <section className="panel x-card">
            <div className="subhead">
              <h3><V40HtmlIcon name="activity" /> {t('Sức khỏe vận hành', 'Operational health')}</h3>
              <span className="hint">{periodLabel}</span>
            </div>
            <div className="stack">
              {[
                { label: t('Sẵn sàng phòng Studio', 'Studio readiness'), pct: readyPct },
                { label: t('Đủ định biên', 'Fully staffed'), pct: fullStaffPct },
                { label: t('Hoàn thành trong kỳ', 'Completed'), pct: donePct },
              ].map(item => (
                <div key={item.label} className="x-line">
                  <span>{item.label}</span>
                  <div className="av5-progress light" style={{ flex: 1, margin: '0 12px' }}>
                    <i style={{ width: `${item.pct}%` }} />
                  </div>
                  <b>{item.pct}%</b>
                </div>
              ))}
            </div>
          </section>

          <section className="panel x-card">
            <div className="subhead">
              <h3><V40HtmlIcon name="users" /> {t('Tình hình nhân sự', 'Workforce status')}</h3>
              <span className="hint">{formatMinutesHm(V40_AS_OF_MINUTES)} ICT</span>
            </div>
            <div className="x-people">
              <button type="button" className="panel" onClick={() => router.push('/calendar?tab=attendance')}>
                <b>{liveShifts.length}</b>
                <span>{t('Đã vào ca', 'Checked in')}</span>
              </button>
              <button type="button" className="panel" onClick={() => router.push('/calendar?tab=open')}>
                <b>{upcomingShifts.slice(0, 4).length}</b>
                <span>{t('Sắp vào ca', 'Starting soon')}</span>
              </button>
              <button type="button" className="panel" onClick={() => router.push('/staffing')}>
                <b>{shortageShifts.length}</b>
                <span>{t('Cần bổ sung', 'Unfilled slots')}</span>
              </button>
              <button type="button" className="panel" onClick={() => router.push('/workforce')}>
                <b>{regs.filter(r => r.status === 'pending').length}</b>
                <span>{t('Đơn đăng ký chờ', 'Pending signups')}</span>
              </button>
            </div>
            <p className="hint">
              {t('Theo khung phân công và minh chứng cá nhân. Check-in chung không tạo giờ công.', 'Tracked by assigned segment and individual proof.')}
            </p>
          </section>
        </div>
      )
    }

    if (key === 'totals') {
      const confirmedReports = reports.filter(r => r.status === 'approved').length
      const platformsCount = new Set(periodShifts.map(s => s.platformName)).size
      const campaignsCount = new Set(periodShifts.map(s => s.campaignId).filter(Boolean)).size
      return (
        <section className="panel x-card">
          <div className="subhead">
            <h3><V40HtmlIcon name="stack" /> {t('Tổng quan toàn ứng dụng', 'Application totals')}</h3>
            <span className="hint">{periodLabel} · {role}</span>
          </div>
          <div className="x-counts">
            <button type="button" onClick={() => setKpiListModal({ title: t('Ca trong kỳ', 'Period shifts'), shifts: periodShifts })}>
              <span>{t('Ca trong kỳ', 'Shifts')}</span>
              <b>{periodShifts.length}</b>
            </button>
            <button type="button" onClick={() => router.push('/reports')}>
              <span>{t('Báo cáo xác nhận', 'Confirmed reports')}</span>
              <b>{confirmedReports}</b>
            </button>
            <button type="button" onClick={() => router.push('/brands')}>
              <span>{t('Thương hiệu', 'Brands')}</span>
              <b>{brandsInPeriod.length}</b>
            </button>
            <button type="button" onClick={() => router.push('/campaigns')}>
              <span>{t('Chiến dịch', 'Campaigns')}</span>
              <b>{campaignsCount}</b>
            </button>
            <button type="button" onClick={() => router.push('/platforms')}>
              <span>{t('Nền tảng', 'Platforms')}</span>
              <b>{platformsCount}</b>
            </button>
          </div>
        </section>
      )
    }

    if (key === 'recent') {
      return (
        <div className="x-three">
          <section className="panel x-card">
            <div className="subhead">
              <h3><V40HtmlIcon name="clock" /> {t('Ca sắp tới', 'Upcoming shifts')}</h3>
              <button type="button" className="btn small ghost" onClick={() => router.push('/calendar')}>
                {t('Xem tất cả', 'View all')}
              </button>
            </div>
            <div className="stack">
              {upcomingShifts.slice(0, 5).map(s => (
                <button key={s.id} type="button" className="x-row" onClick={() => setSelectedShift(s)}>
                  <V40BrandMark brandName={s.brandName} size="mini" />
                  <span>
                    <b>{s.brandName}</b>
                    <small className="hint">{formatDayMonthVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute, language)}</small>
                  </span>
                  <span className={`badge ${isShiftMissingStaff(s) ? 'short' : 'planned'}`}>
                    {isShiftMissingStaff(s) ? t('Thiếu NS', 'Short') : '100%'}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="panel x-card">
            <div className="subhead">
              <h3><V40HtmlIcon name="file" /> {t('Báo cáo gần đây', 'Recent reports')}</h3>
              <button type="button" className="btn small ghost" onClick={() => router.push('/reports')}>
                {t('Xem tất cả', 'View all')}
              </button>
            </div>
            <div className="stack">
              {reports.slice(0, 5).map(r => (
                <button key={r.id} type="button" className="x-row" onClick={() => router.push('/reports')}>
                  <V40BrandMark brandName={r.brandName} size="mini" />
                  <span>
                    <b>{r.brandName}</b>
                    <small className="hint">{formatDateVn(r.date)} · {r.platformName}</small>
                  </span>
                  <span className={`badge ${r.status === 'approved' ? 'done' : 'planned'}`}>{r.status}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="panel x-card">
            <div className="subhead">
              <h3>
                <V40HtmlIcon name="tag" /> {showBrandPerf ? t('Hiệu suất thương hiệu', 'Brand performance') : t('Thương hiệu trong kỳ', 'Brands in period')}
              </h3>
              <button type="button" className="btn small ghost" onClick={() => setShowBrandPerf(v => !v)}>
                <V40HtmlIcon name="swap" /> {t('Đổi xem', 'Toggle')}
              </button>
            </div>
            <div className="stack">
              {brandsInPeriod.map(b => {
                const list = periodShifts.filter(s => s.brandName === b)
                const completed = list.filter(s => s.status === 'done').length
                return (
                  <button
                    key={b}
                    type="button"
                    className="x-row"
                    onClick={() => setKpiListModal({ title: b, shifts: list })}
                  >
                    <V40BrandMark brandName={b} size="mini" />
                    <b>{b}</b>
                    <span>{list.length} {t('ca', 'shifts')}</span>
                    {showBrandPerf && <span className="badge done">{completed}/{list.length}</span>}
                  </button>
                )
              })}
            </div>
          </section>
        </div>
      )
    }

    if (key === 'trend') {
      return (
        <section className="panel x-card">
          <div className="subhead">
            <h3><V40HtmlIcon name="activity" /> {t('Xu hướng vận hành', 'Operations trend')}</h3>
            <div className="segmented" role="group" aria-label={t('Khoảng xu hướng', 'Trend window')}>
              <button type="button" aria-pressed={trendDays === 7} onClick={() => setTrendDays(7)}>
                {t('7 ngày', '7 days')}
              </button>
              <button type="button" aria-pressed={trendDays === 30} onClick={() => setTrendDays(30)}>
                {t('30 ngày', '30 days')}
              </button>
            </div>
          </div>
          <div className="oc-legend trend">
            <span>{t('Kế hoạch', 'Planned')}</span>
            <span>{t('Đã live', 'Live / Done')}</span>
          </div>
          <div className="oc-scroll">
            <div className="oc-trend">
              {trendPoints.map(pt => (
                <button
                  key={pt.date}
                  type="button"
                  className="oc-point oc-jump"
                  onClick={() => {
                    setAnchorDate(pt.date)
                    setRange('day')
                  }}
                >
                  <span>
                    <i style={{ height: `${Math.round((pt.planned / trendMax) * 80)}px` }}>
                      <b>{pt.planned}</b>
                    </i>
                    <i style={{ height: `${Math.round((pt.liveDone / trendMax) * 80)}px` }}>
                      <b>{pt.liveDone}</b>
                    </i>
                  </span>
                  <small>{formatDayMonthVn(pt.date)}</small>
                </button>
              ))}
            </div>
          </div>
        </section>
      )
    }

    return (
      <div className="x-two">
        <section className="panel x-card">
          <div className="subhead">
            <h3><V40HtmlIcon name="calendar" /> {t('Hoạt động trong kỳ', 'Period activity')}</h3>
          </div>
          <div className="tablebox">
            <table className="data">
              <thead>
                <tr>
                  <th>{t('Ca', 'Shift')}</th>
                  <th>{t('Nền tảng', 'Platform')}</th>
                  <th>{t('Trạng thái', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {periodShifts.slice(0, 8).map(s => (
                  <tr key={s.id}>
                    <td>
                      <button type="button" className="btn ghost small" onClick={() => setSelectedShift(s)}>
                        {formatDayMonthVn(s.date)} · {formatMinutesHm(s.startMinute)} · {s.brandName}
                      </button>
                    </td>
                    <td>{s.platformName}</td>
                    <td><V40StatusBadge status={s.status} language={language} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel x-card">
          <div className="subhead">
            <h3><V40HtmlIcon name="clock" /> {t('Nhật ký gần đây', 'Recent audit log')}</h3>
          </div>
          <div className="stack">
            {audits.slice(0, 8).map(a => (
              <div key={a.id} className="x-line">
                <span className="hint">{a.timestampIso.slice(11, 16)} · {a.actorName}</span>
                <b>{a.action} · {a.targetId}</b>
              </div>
            ))}
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className={`x-page${watchMode ? ' x-tv' : ''}`} data-testid="v40-home-screen">
      <div className="heading">
        <div>
          <h1>{canManage ? t('Tổng quan vận hành', 'Operations Overview') : t('Công việc của tôi', 'My Workspace')}</h1>
          <p id="subtitle" className="subtitle">
            {role === 'Admin' ? t('Toàn hệ thống', 'System-wide') : role === 'Leader' ? t('Phạm vi nhóm', 'Team scope') : t('Phạm vi cá nhân', 'Personal scope')}{' '}
            · {periodLabel} · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT
          </p>
        </div>
        <div className="row wrap inline" id="heading-actions">
          <button type="button" className="btn" onClick={() => setLayoutModalOpen(true)}>
            <V40HtmlIcon name="settings" /> {t('Tùy chỉnh', 'Customize')}
          </button>
          <button
            type="button"
            className={`btn${watchMode ? ' primary' : ''}`}
            onClick={() => {
              setWatchMode(v => !v)
              showToast(watchMode ? t('Đã thoát chế độ giám sát.', 'Exited monitor mode.') : t('Đã bật chế độ giám sát.', 'Monitor mode enabled.'))
            }}
          >
            <V40HtmlIcon name="live" /> {watchMode ? t('Thoát giám sát', 'Exit monitor') : t('Giám sát', 'Monitor')}
          </button>
          <button type="button" className="btn primary" onClick={() => router.push('/calendar')}>
            <V40HtmlIcon name="calendar" /> {t('Xem lịch', 'Open calendar')}
          </button>
        </div>
      </div>

      <nav className="panel x-quick" aria-label={t('Truy cập nhanh', 'Quick links')}>
        {pinnedIdx.slice(0, 5).map(idx => {
          const nav = QUICK_NAVS[idx]
          if (!nav) return null
          return (
            <button key={nav.href} type="button" className="btn ghost small" onClick={() => router.push(nav.href)}>
              <V40HtmlIcon name={nav.icon} />
              {language === 'en' ? nav.labelEn : nav.labelVi}
            </button>
          )
        })}
        <button type="button" className="btn ghost small" onClick={() => setAllFeaturesOpen(true)}>
          {t('Tất cả chức năng', 'All modules')} <V40HtmlIcon name="right" />
        </button>
      </nav>

      <div className="x-line x-filter">
        <div className="row wrap inline">
          <button type="button" className="btn small icon" aria-label={t('Kỳ trước', 'Previous period')} onClick={() => movePeriod(-1)}>
            <V40HtmlIcon name="left" />
          </button>
          <button type="button" className="btn small" onClick={() => setAnchorDate(V40_DEMO_DAY)}>
            {t('Hôm nay', 'Today')}
          </button>
          <button type="button" className="btn small icon" aria-label={t('Kỳ sau', 'Next period')} onClick={() => movePeriod(1)}>
            <V40HtmlIcon name="right" />
          </button>
          <input
            className="x-anchor control"
            type="date"
            aria-label={t('Đi tới ngày', 'Go to date')}
            value={anchorDate}
            onChange={e => e.target.value && setAnchorDate(e.target.value)}
          />
          <div className="segmented" role="group" aria-label={t('Kỳ tổng quan', 'Overview range')}>
            {(
              [
                ['day', t('Ngày', 'Day')],
                ['week', t('Tuần', 'Week')],
                ['month', t('Tháng', 'Month')],
                ['table', t('Khoảng ngày', 'Date range')],
              ] as const
            ).map(([k, lbl]) => (
              <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)}>
                {lbl}
              </button>
            ))}
          </div>
        </div>
        <div className="row wrap inline">
          <button type="button" className="btn small" onClick={() => setFilterModalOpen(true)}>
            <V40HtmlIcon name="filter" /> {t('Bộ lọc', 'Filters')}{brandFilter ? ' (1)' : ''}
          </button>
          <button type="button" className="btn small" onClick={() => setPresetModalOpen(true)}>
            <V40HtmlIcon name="folder" /> {t('Đã lưu', 'Presets')}
          </button>
          <button
            type="button"
            className="btn small"
            onClick={() => {
              shiftsQuery.retry()
              showToast(t('Đã làm mới dữ liệu tổng quan.', 'Overview refreshed.'))
            }}
          >
            <V40HtmlIcon name="refresh" /> {t('Làm mới', 'Refresh')}
          </button>
        </div>
      </div>

      {brandFilter && (
        <div className="row wrap inline">
          <button type="button" className="chip" onClick={() => setBrandFilter('')}>
            {t('Thương hiệu', 'Brand')}: {brandFilter} <V40HtmlIcon name="close" />
          </button>
        </div>
      )}

      {!canManage && (
        <section className="panel x-card">
          <div className="subhead">
            <h3><V40HtmlIcon name="clock" /> {t('Ca tiếp theo', 'Next shift')}</h3>
            <button type="button" className="btn small primary" onClick={() => router.push('/calendar?tab=attendance')}>
              {t('Chấm công', 'Attendance')}
            </button>
          </div>
          {myNextShift ? (
            <button type="button" className="x-row" onClick={() => setSelectedShift(myNextShift)}>
              <V40BrandMark brandName={myNextShift.brandName} size="mini" />
              <span>
                <b>{myNextShift.title}</b>
                <small className="hint">{formatDateVn(myNextShift.date)} · {formatTimeRangeVn(myNextShift.startMinute, myNextShift.endMinute, language)}</small>
              </span>
              <V40StatusBadge status={myNextShift.status} language={language} />
            </button>
          ) : (
            <p className="hint">{t('Chưa có ca trong kỳ.', 'No upcoming shifts.')}</p>
          )}
        </section>
      )}

      <div className="sd-kpis oc-kpis x-kpis">
        {kpiCards.map(card => (
          <button
            key={card.label}
            type="button"
            className={`sd-kpi ${card.tone}`}
            onClick={() => setKpiListModal({ title: card.label, shifts: card.list })}
          >
            <span className="sd-kpi-icon"><V40HtmlIcon name={card.icon} /></span>
            <div>
              <span>{card.label}</span>
              <strong>{card.value}</strong>
              <small>{card.sub}</small>
            </div>
          </button>
        ))}
      </div>

      {zoneOrder
        .filter(k => !hiddenZones.includes(k))
        .map(k => (
          <div key={k} className="x-zone">
            {renderZone(k)}
          </div>
        ))}

      <V40Dialog
        open={allFeaturesOpen}
        onClose={() => setAllFeaturesOpen(false)}
        title={t('Tất cả chức năng', 'All features')}
        subtitle={t('Ghim tối đa 5 mục trên thanh truy cập nhanh.', 'Pin up to 5 items to quick bar.')}
        rootLabel={t('Tổng quan', 'Overview')}
      >
        <div className="x-all">
          {QUICK_NAVS.map((nav, idx) => {
            const pinned = pinnedIdx.includes(idx)
            return (
              <div key={nav.href} className="row" style={{ justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => {
                    setAllFeaturesOpen(false)
                    router.push(nav.href)
                  }}
                >
                  <V40HtmlIcon name={nav.icon} />
                  {language === 'en' ? nav.labelEn : nav.labelVi}
                </button>
                <button
                  type="button"
                  className={`btn small${pinned ? ' primary' : ''}`}
                  onClick={() => {
                    if (pinned) setPinnedIdx(prev => prev.filter(i => i !== idx))
                    else if (pinnedIdx.length < 5) setPinnedIdx(prev => [...prev, idx])
                    else showToast(t('Đã ghim đủ 5 chức năng.', 'Maximum 5 shortcuts pinned.'), 'warning')
                  }}
                >
                  {pinned ? t('Bỏ ghim', 'Unpin') : t('Ghim', 'Pin')}
                </button>
              </div>
            )
          })}
        </div>
      </V40Dialog>

      <V40Dialog
        open={layoutModalOpen}
        onClose={() => setLayoutModalOpen(false)}
        title={t('Tùy chỉnh Tổng quan', 'Customize Overview')}
        subtitle={t('Ẩn/hiện các khối nội dung theo tài khoản.', 'Show or hide dashboard zones.')}
        rootLabel={t('Tổng quan', 'Overview')}
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setHiddenZones([])
                setZoneOrder(DEFAULT_ORDER)
                showToast(t('Đã khôi phục bố cục mặc định.', 'Default layout restored.'))
              }}
            >
              {t('Mặc định', 'Reset default')}
            </button>
            <button type="button" className="btn primary" onClick={() => setLayoutModalOpen(false)}>
              {t('Hoàn tất', 'Done')}
            </button>
          </>
        }
      >
        <div className="stack">
          {zoneOrder.map(k => (
            <label key={k} className="row" style={{ justifyContent: 'space-between' }}>
              <span>{k}</span>
              <input
                type="checkbox"
                checked={!hiddenZones.includes(k)}
                onChange={e =>
                  setHiddenZones(prev => (e.target.checked ? prev.filter(x => x !== k) : [...prev, k]))
                }
              />
            </label>
          ))}
        </div>
      </V40Dialog>

      <V40Dialog
        open={filterModalOpen}
        onClose={() => setFilterModalOpen(false)}
        title={t('Bộ lọc Tổng quan', 'Overview Filters')}
        rootLabel={t('Tổng quan', 'Overview')}
        footer={
          <button type="button" className="btn primary" onClick={() => setFilterModalOpen(false)}>
            {t('Áp dụng', 'Apply')}
          </button>
        }
      >
        <label className="field">
          {t('Lọc theo thương hiệu', 'Filter by brand')}
          <select value={brandFilter} onChange={e => setBrandFilter(e.target.value)}>
            <option value="">{t('Tất cả thương hiệu', 'All brands')}</option>
            {[...new Set(allShifts.map(s => s.brandName))].map(b => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
        </label>
      </V40Dialog>

      <V40Dialog
        open={presetModalOpen}
        onClose={() => setPresetModalOpen(false)}
        title={t('Bộ lọc đã lưu', 'Saved Presets')}
        rootLabel={t('Tổng quan', 'Overview')}
      >
        <div className="stack">
          {presets.map((p, i) => (
            <div key={p.name} className="x-line">
              <b>{p.name}</b>
              <div className="row inline">
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    setRange(p.range)
                    setBrandFilter(p.brand)
                    setPresetModalOpen(false)
                  }}
                >
                  {t('Áp dụng', 'Apply')}
                </button>
                <button
                  type="button"
                  className="btn small danger-button"
                  onClick={() => setPresets(prev => prev.filter((_, idx) => idx !== i))}
                >
                  {t('Xóa', 'Delete')}
                </button>
              </div>
            </div>
          ))}
          <div className="row inline">
            <input
              className="control"
              placeholder={t('Tên bộ lọc mới…', 'New preset name…')}
              value={newPresetName}
              onChange={e => setNewPresetName(e.target.value)}
            />
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                const trimmed = newPresetName.trim()
                if (!trimmed) return
                setPresets(prev => [...prev, { name: trimmed, range, brand: brandFilter }])
                setNewPresetName('')
                showToast(t('Đã lưu bộ lọc.', 'Preset saved.'))
              }}
            >
              {t('Lưu', 'Save')}
            </button>
          </div>
        </div>
      </V40Dialog>

      <V40Dialog
        open={Boolean(kpiListModal)}
        onClose={() => setKpiListModal(null)}
        title={kpiListModal?.title ?? ''}
        subtitle={`${kpiListModal?.shifts.length ?? 0} ${t('ca trong danh sách', 'shifts')}`}
        rootLabel={t('Tổng quan', 'Overview')}
      >
        <div className="stack">
          {kpiListModal?.shifts.length ? (
            kpiListModal.shifts.map(s => (
              <button
                key={s.id}
                type="button"
                className="x-row"
                onClick={() => {
                  setKpiListModal(null)
                  setSelectedShift(s)
                }}
              >
                <V40BrandMark brandName={s.brandName} size="mini" />
                <span>
                  <b>{s.title}</b>
                  <small className="hint">{formatDateVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute, language)}</small>
                </span>
                <V40StatusBadge status={s.status} language={language} />
              </button>
            ))
          ) : (
            <V40Empty />
          )}
        </div>
      </V40Dialog>

      {selectedShift && (
        <V40ShiftDetailModal
          shift={selectedShift}
          onClose={() => setSelectedShift(null)}
          onEdit={s => {
            setSelectedShift(null)
            setEditingShift(s)
          }}
        />
      )}

      {editingShift && (
        <V40ShiftFormModal
          open
          initialShift={editingShift}
          onClose={() => setEditingShift(null)}
        />
      )}
    </div>
  )
}
