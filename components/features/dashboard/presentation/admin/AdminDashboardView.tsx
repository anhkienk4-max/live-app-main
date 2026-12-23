'use client'

import React from 'react'
import {
  Radio, Users, Calendar, FileText, AlertTriangle,
  Clock, CheckCircle, Activity, ChevronLeft, ChevronRight, RefreshCw, SlidersHorizontal,
} from 'lucide-react'
import type { DashboardRecentItem } from '@/lib/ui/dashboard-recent-items'
import { BrandLogo, shiftBrandStyle } from '@/components/features/brands/BrandLogo'
import type { V40TimelineShiftItem } from '@/components/ui/v40/V40OperationalTimeline'
import type { Shift } from '@/lib/types/database.types'

// Preserved View-Model exports
export type LiveHealthStatus = 'good' | 'warning' | 'critical' | 'unknown'
export type StatusColor = 'green' | 'orange' | 'red' | 'slate'

export interface LiveShiftItem {
  brand: string
  brandId: string
  brandLogoUrl?: string
  brandColor?: string
  platform: string
  duration: string | null
  viewers: string | null
  health: LiveHealthStatus
}

export interface OperationRowItem {
  brand: string
  brandId: string
  brandLogoUrl?: string
  brandColor?: string
  shiftTime: string
  platform: string
  status: string
  statusColor: StatusColor
  metrics: string
  manager: string
}

export interface AttentionItem {
  key: string
  severity: 'critical' | 'high' | 'medium' | 'low'
  title: string
  context: string
  time: string
  action: string
  href?: string
}

export interface ApplicationOverviewMetric {
  key: string
  label: string
  value: number | null
  href: string
}

export interface DashboardLinkedItem {
  id: string
  title: string
  description: string
  href: string
  brandId?: string
  brandLogoUrl?: string
  brandColor?: string
}

export interface UpcomingShiftItem extends DashboardLinkedItem {
  shift?: Shift
  brandName?: string
  platformName?: string
  timeWindow?: string
  date?: string
  formattedDate?: string
  isToday?: boolean
  hostName?: string
  hostAvatarUrl?: string
  supportName?: string
  supportAvatarUrl?: string
  isMissingHost?: boolean
  isMissingSupport?: boolean
  isMissingStaff?: boolean
  shortageLabel?: string
  statusLabel?: string
}

export interface PerformanceData {
  viewers: string
  viewersChange: string
  viewersChangePositive: boolean
  revenue: string
  revenueChange: string
  revenueChangePositive: boolean
  conversionRate: string
  conversionChange: string
  conversionChangePositive: boolean
}

export interface ActivityLogEntry {
  iconName: 'check' | 'alert' | 'user' | 'file'
  iconBg: string
  title: string
  user: string
  time: string
}

export interface V40StudioTodaySummary {
  totalTodayShifts: number
  roomedShifts: number
  unroomedShifts: number
  conflictPairs: number
}

export interface V40HealthMetricRow {
  id: string
  label: string
  pct: number | null
}

export interface V40BrandPerformanceRow {
  brandId: string
  brandName: string
  brandLogoUrl?: string
  brandColor?: string
  shiftCount: number
  completionPct: number | null
}

export interface V40TrendPoint {
  date: string
  label: string
  planned: number
  liveOrDone: number
}

export interface V40PeriodActivityRow {
  shift: Shift
  label: string
  brandName: string
  platformName: string
  statusLabel: string
  statusTone: 'blue' | 'amber' | 'red' | 'green' | 'slate'
  readinessPct: number | null
}

export interface AdminDashboardViewModel {
  liveCount: number
  todaysShiftsCount: number
  missingStaffCount: number | null
  pendingCount: number | null
  dqAttention: AttentionItem[]
  liveShifts: LiveShiftItem[]
  todaysOperations: OperationRowItem[]
  performance: PerformanceData | null
  activityLog: ActivityLogEntry[] | null
  t: (key: string) => string
  applicationOverview: ApplicationOverviewMetric[]
  recentItems: DashboardRecentItem[]
  upcomingShifts?: (UpcomingShiftItem | DashboardLinkedItem)[]
  latestReports?: DashboardLinkedItem[]
  latestBrands?: DashboardLinkedItem[]
  showUpcomingShifts?: boolean
  showLatestReports?: boolean
  showLatestBrands?: boolean
  latestReportsUnavailable?: boolean
  latestBrandsUnavailable?: boolean
  dashboardFeatureLinks?: React.ReactNode
  userName?: string
  onSelectShift?: (shift: Shift) => void
  periodShiftCount?: number
  startingSoonCount?: number
  completedCount?: number
  confirmedGmvVnd?: number | null
  periodLabel?: string
  activePreset?: 'today' | '7d' | '30d' | 'custom'
  onSelectPreset?: (preset: 'today' | '7d' | '30d') => void
  onStepDate?: (deltaDays: number) => void
  onRefresh?: () => void
  onToggleFilters?: () => void
  activeFilterCount?: number
  filterPanel?: React.ReactNode
  studioSummary?: V40StudioTodaySummary | null
  timelineItems?: V40TimelineShiftItem[]
  healthMetrics?: V40HealthMetricRow[]
  staffingStatusCounts?: {
    checkedIn: number | null
    upcoming: number | null
    unverified: number | null
    absent: number | null
  } | null
  brandPerformanceRows?: V40BrandPerformanceRow[]
  trendSeries?: V40TrendPoint[]
  periodActivities?: V40PeriodActivityRow[]
  kpiSparklines?: {
    shifts?: number[]
    missing?: number[]
    completed?: number[]
  }
}

function buildSparklinePoints(values?: number[]): string | null {
  if (!values || values.length < 2) return null
  const max = Math.max(1, ...values)
  const step = values.length > 1 ? 54 / (values.length - 1) : 54
  return values.map((v, i) => `${(i * step).toFixed(1)},${(18 - (v / max) * 16).toFixed(1)}`).join(' ')
}

export function AdminDashboardView({
  liveCount,
  todaysShiftsCount,
  missingStaffCount,
  pendingCount,
  dqAttention,
  liveShifts,
  todaysOperations,
  activityLog,
  t,
  applicationOverview,
  recentItems,
  upcomingShifts = [],
  latestReports = [],
  latestBrands = [],
  showUpcomingShifts = false,
  showLatestReports = false,
  showLatestBrands = false,
  latestReportsUnavailable = false,
  latestBrandsUnavailable = false,
  dashboardFeatureLinks,
  onSelectShift,
  periodShiftCount,
  startingSoonCount,
  completedCount,
  periodLabel,
  activePreset = '30d',
  onSelectPreset,
  onStepDate,
  onRefresh,
  onToggleFilters,
  activeFilterCount = 0,
  filterPanel,
  studioSummary,
  timelineItems = [],
  healthMetrics = [],
  staffingStatusCounts,
  brandPerformanceRows = [],
  trendSeries = [],
  periodActivities = [],
  kpiSparklines,
}: AdminDashboardViewModel) {
  const [trendWindow, setTrendWindow] = React.useState<'7' | '30'>('7')
  const [brandSortAsc, setBrandSortAsc] = React.useState(false)
  const [customizeOpen, setCustomizeOpen] = React.useState(false)
  const [hiddenBlocks, setHiddenBlocks] = React.useState<string[]>([])

  const toggleBlock = (id: string) => {
    setHiddenBlocks(cur => cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id])
  }

  const displayedBrandRows = React.useMemo(() => {
    const sorted = [...brandPerformanceRows].sort((a, b) =>
      brandSortAsc ? a.shiftCount - b.shiftCount : b.shiftCount - a.shiftCount
    )
    return sorted.slice(0, 7)
  }, [brandPerformanceRows, brandSortAsc])

  const displayedTrend = React.useMemo(() => {
    const count = trendWindow === '7' ? 7 : 30
    return trendSeries.slice(-count)
  }, [trendSeries, trendWindow])

  const maxTrendPlanned = Math.max(1, ...displayedTrend.map(pt => Math.max(pt.planned, pt.liveOrDone)))

  const kpis = [
    {
      id: 'shifts-period',
      label: 'Ca trong kỳ',
      value: periodShiftCount ?? todaysShiftsCount,
      sub: `${todaysShiftsCount} ca hôm nay`,
      tone: 'blue',
      icon: <Calendar aria-hidden="true" />,
      spark: buildSparklinePoints(kpiSparklines?.shifts),
      href: '/shifts',
    },
    {
      id: 'live-now',
      label: t('liveNow'),
      value: liveCount,
      sub: t('activeSessions'),
      tone: 'red',
      icon: <Radio aria-hidden="true" />,
      spark: null,
      href: '/live',
    },
    {
      id: 'starting-soon',
      label: 'Sắp bắt đầu',
      value: startingSoonCount ?? 0,
      sub: 'Theo ngưỡng lịch',
      tone: 'blue',
      icon: <Clock aria-hidden="true" />,
      spark: null,
      href: '/calendar',
    },
    {
      id: 'missing-staff',
      label: t('missingStaff'),
      value: missingStaffCount !== null ? missingStaffCount : '—',
      sub: missingStaffCount && missingStaffCount > 0 ? 'Cần điều phối' : 'Theo phân công thực tế',
      tone: 'amber',
      icon: <Users aria-hidden="true" />,
      spark: buildSparklinePoints(kpiSparklines?.missing),
      href: '/staffing',
    },
    {
      id: 'pending-review',
      label: t('pendingRegistrations'),
      value: pendingCount !== null ? pendingCount : '—',
      sub: 'Ca / đăng ký cần duyệt',
      tone: 'amber',
      icon: <FileText aria-hidden="true" />,
      spark: null,
      href: '/staffing?tab=registration',
    },
    {
      id: 'completed',
      label: 'Hoàn thành',
      value: completedCount ?? 0,
      sub: 'Ca đã kết thúc kỳ chọn',
      tone: 'green',
      icon: <CheckCircle aria-hidden="true" />,
      spark: buildSparklinePoints(kpiSparklines?.completed),
      href: '/reports',
    },
  ]

  const quickNavLinks = [
    { href: '/shifts', label: 'Ca trực' },
    { href: '/calendar', label: 'Lịch ca' },
    { href: '/calendar?tab=open', label: 'Ca đang mở' },
    { href: '/staffing', label: 'Điều phối ca' },
    { href: '/live', label: 'Trực tiếp' },
    { href: '/reports', label: 'Báo cáo' },
  ]

  const blockLabels: Record<string, string> = {
    plan: 'Lịch, công việc & Live',
    health: 'Sức khỏe & nhân sự',
    totals: 'Tổng quan toàn ứng dụng',
    recent: 'Ca sắp tới, báo cáo & thương hiệu',
    trend: 'Xu hướng & thương hiệu',
    activity: 'Hoạt động & nhật ký',
  }

  return (
    <div data-testid="admin-dashboard-view">
      <div className="heading">
        <div>
          <h1>{t('dashboardTitle') || 'Tổng quan'}</h1>
          <p id="subtitle">{periodLabel ? `Số liệu theo kỳ ${periodLabel}` : t('applicationDashboardSubtitle')}</p>
        </div>
        <div className="row">
          {onStepDate && (
            <div className="group" role="group" aria-label="Chuyển kỳ">
              <button type="button" onClick={() => onStepDate(-7)} aria-label="Kỳ trước"><ChevronLeft aria-hidden="true" /></button>
              <button type="button" onClick={() => onStepDate(7)} aria-label="Kỳ sau"><ChevronRight aria-hidden="true" /></button>
            </div>
          )}
          {onSelectPreset && (
            <div className="group" role="group" aria-label="Khoảng thời gian">
              {(['today', '7d', '30d'] as const).map(p => (
                <button key={p} type="button" aria-pressed={activePreset === p} onClick={() => onSelectPreset(p)}>
                  {p === 'today' ? 'Hôm nay' : p === '7d' ? '7 ngày' : '30 ngày'}
                </button>
              ))}
            </div>
          )}
          {onToggleFilters && (
            <button type="button" className="btn small" onClick={onToggleFilters}>
              <SlidersHorizontal aria-hidden="true" />
              Bộ lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>
          )}
          {onRefresh && (
            <button type="button" className="btn small" onClick={onRefresh} aria-label="Làm mới dữ liệu">
              <RefreshCw aria-hidden="true" />
              Làm mới
            </button>
          )}
          <button
            type="button"
            className="btn small"
            onClick={() => setCustomizeOpen(v => !v)}
            aria-expanded={customizeOpen}
          >
            Tùy chỉnh
          </button>
        </div>
      </div>

      <div className="x-page">
        <nav className="panel x-quick" aria-label="Truy cập nhanh">
          <div>
            {quickNavLinks.map(link => (
              <a key={link.href} href={link.href} className="btn ghost small">
                {link.label}
              </a>
            ))}
          </div>
          {dashboardFeatureLinks ? (
            <div className="row">{dashboardFeatureLinks}</div>
          ) : (
            <a href="/shifts" className="btn ghost small">Tất cả chức năng</a>
          )}
        </nav>

        {filterPanel && <div className="panel x-body">{filterPanel}</div>}

        {customizeOpen && (
          <section className="panel x-card" data-testid="v40-customize-panel">
            <div className="x-head">
              <h3>Tùy chỉnh Tổng quan</h3>
              <button type="button" className="btn small ghost" onClick={() => setHiddenBlocks([])}>Hiện lại tất cả</button>
            </div>
            <div className="x-body">
              <div className="row">
                {Object.entries(blockLabels).map(([id, label]) => (
                  <label key={id} className="x-checkbox">
                    <input type="checkbox" checked={!hiddenBlocks.includes(id)} onChange={() => toggleBlock(id)} />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          </section>
        )}

        <div className="sd-kpis oc-kpis x-kpis">
          {kpis.map(k => (
            <a key={k.id} href={k.href} className={`sd-kpi ${k.tone}`}>
              <div className={`sd-kpi-icon ${k.tone}`}>{k.icon}</div>
              <div className="sd-kpi-text">
                <span>{k.label}</span>
                <strong>{k.value}</strong>
                <small>{k.sub}</small>
              </div>
              {k.spark && (
                <svg className="x-spark" viewBox="0 0 54 20" aria-hidden="true">
                  <polyline fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" points={k.spark} />
                </svg>
              )}
            </a>
          ))}
        </div>

        {!hiddenBlocks.includes('plan') && (
          <div className="x-zone">
            <div className="x-split">
              <section className="panel x-card">
                <div className="x-head">
                  <h3>{t('todaysOperationsTitle')}</h3>
                  <a href="/calendar" className="btn small ghost">Mở Lịch ca</a>
                </div>
                <div className="x-body">
                  {timelineItems.length > 0 ? (
                    timelineItems.slice(0, 8).map(item => (
                      <button
                        key={item.shift.id}
                        type="button"
                        className="x-row"
                        style={shiftBrandStyle(item.shift.brand_id, { color: item.brandColor })}
                        onClick={() => onSelectShift?.(item.shift)}
                      >
                        <BrandLogo brandId={item.shift.brand_id} brandName={item.brandName} logoUrl={item.brandLogoUrl} size={20} />
                        <span>
                          <b>{item.brandName} · {item.platformName}</b>
                          <span className="x-muted">{item.shift.start_time.slice(0, 5)}–{item.shift.end_time.slice(0, 5)}{item.studioName ? ` · ${item.studioName}` : ''}</span>
                        </span>
                        <span className={`badge ${item.isUnderstaffed ? 'short' : item.shift.status === 'completed' ? 'done' : item.shift.status === 'live' ? 'live' : 'planned'}`}>
                          {item.isUnderstaffed ? 'Thiếu người' : item.shift.status === 'live' ? 'Đang live' : item.shift.status === 'completed' ? 'Hoàn thành' : 'Đã lên lịch'}
                        </span>
                      </button>
                    ))
                  ) : todaysOperations.length > 0 ? (
                    todaysOperations.slice(0, 8).map((op, i) => (
                      <div key={i} className="x-row" style={shiftBrandStyle(op.brandId, { color: op.brandColor })}>
                        <BrandLogo brandId={op.brandId} brandName={op.brand} logoUrl={op.brandLogoUrl} size={20} />
                        <span>
                          <b>{op.brand} · {op.platform}</b>
                          <span className="x-muted">{op.shiftTime} · {op.manager}</span>
                        </span>
                        <span className="badge planned">{op.status}</span>
                      </div>
                    ))
                  ) : (
                    <div className="x-empty">{t('noTodayOperations')}</div>
                  )}
                </div>
              </section>

              <div className="x-right">
                <section className="panel x-card">
                  <div className="x-head">
                    <h3>Cần chú ý</h3>
                    <a href="/data-quality" className="btn small ghost">Kiểm tra</a>
                  </div>
                  <div className="x-body">
                    {dqAttention.length > 0 ? (
                      dqAttention.slice(0, 6).map(item => (
                        <a key={item.key} href={item.href || '/data-quality'} className="x-row">
                          <AlertTriangle aria-hidden="true" />
                          <span>
                            <b>{item.title}</b>
                            <span className="x-muted">{item.context}</span>
                          </span>
                          <span className={`x-tag ${item.severity === 'critical' ? 'red' : 'amber'}`}>{item.action}</span>
                        </a>
                      ))
                    ) : (
                      <div className="x-empty">Không có cảnh báo</div>
                    )}
                  </div>
                </section>

                <section className="panel x-card">
                  <div className="x-head">
                    <h3>Đang live & Studio</h3>
                    <a href="/live" className="btn small ghost">Mở Live</a>
                  </div>
                  <div className="x-body">
                    {liveShifts.length > 0 ? (
                      liveShifts.slice(0, 4).map((ls, i) => (
                        <a key={i} href="/live" className="x-row" style={shiftBrandStyle(ls.brandId, { color: ls.brandColor })}>
                          <BrandLogo brandId={ls.brandId} brandName={ls.brand} logoUrl={ls.brandLogoUrl} size={18} />
                          <span>
                            <b>{ls.brand}</b>
                            <span className="x-muted">{ls.platform}{ls.duration ? ` · ${ls.duration}` : ''}</span>
                          </span>
                          <span className="badge live"><i />Live</span>
                        </a>
                      ))
                    ) : (
                      <div className="x-empty">Chưa có phiên live</div>
                    )}
                    {studioSummary && (
                      <div className="x-line" style={{ marginTop: 8 }}>
                        <span className="x-muted">Studio hôm nay: {studioSummary.roomedShifts}/{studioSummary.totalTodayShifts} ca có phòng</span>
                        {studioSummary.conflictPairs > 0 && <span className="x-tag red">{studioSummary.conflictPairs} trùng phòng</span>}
                      </div>
                    )}
                  </div>
                </section>
              </div>
            </div>
          </div>
        )}

        {!hiddenBlocks.includes('health') && (healthMetrics.length > 0 || staffingStatusCounts) && (
          <div className="x-zone">
            <div className="x-two">
              <section className="panel x-card">
                <div className="x-head">
                  <h3>Sức khỏe vận hành</h3>
                  <a href="/analytics" className="btn small ghost">Phân tích</a>
                </div>
                <div className="x-body">
                  {healthMetrics.length > 0 ? (
                    healthMetrics.map(m => (
                      <div key={m.id} className="oc-criterion">
                        <span>{m.label}</span>
                        <div className="oc-meter"><span className="green" style={{ width: `${m.pct ?? 0}%` }} /></div>
                        <b>{m.pct !== null ? `${m.pct}%` : '—'}</b>
                      </div>
                    ))
                  ) : (
                    <div className="x-empty">Chưa đủ dữ liệu sức khỏe ca</div>
                  )}
                </div>
              </section>

              <section className="panel x-card">
                <div className="x-head">
                  <h3>Trạng thái nhân sự theo ca</h3>
                  <a href="/staffing" className="btn small ghost">Điều phối</a>
                </div>
                <div className="x-body">
                  {staffingStatusCounts ? (
                    <div className="x-people">
                      <a href="/calendar?tab=attendance" className="btn"><b>{staffingStatusCounts.checkedIn ?? '—'}</b><span>Đã vào ca</span></a>
                      <a href="/calendar" className="btn"><b>{staffingStatusCounts.upcoming ?? '—'}</b><span>Sắp vào ca</span></a>
                      <a href="/staffing" className="btn"><b>{staffingStatusCounts.unverified ?? '—'}</b><span>Chưa xác nhận</span></a>
                      <a href="/staffing" className="btn"><b>{staffingStatusCounts.absent ?? '—'}</b><span>Vắng xác nhận</span></a>
                    </div>
                  ) : (
                    <div className="x-empty">Không có dữ liệu chấm công trong kỳ</div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {!hiddenBlocks.includes('totals') && (
          <div className="x-zone">
            <section className="panel x-card">
              <div className="x-head">
                <div>
                  <h3>{t('appWideOverview')}</h3>
                  <span className="x-muted">{t('appWideOverviewSubtitle')}</span>
                </div>
              </div>
              <div className="x-counts">
                {applicationOverview.map(metric => (
                  <a key={metric.key} href={metric.href}>
                    <span>{metric.label}</span>
                    <b>{metric.value !== null ? metric.value.toLocaleString('vi-VN') : '—'}</b>
                  </a>
                ))}
              </div>
            </section>
          </div>
        )}

        {!hiddenBlocks.includes('recent') && (showUpcomingShifts || showLatestReports || showLatestBrands) && (
          <div className="x-zone">
            <div className="x-three">
              {showUpcomingShifts && (
                <section className="panel x-card">
                  <div className="x-head">
                    <h3>Ca sắp tới</h3>
                    <a href="/calendar" className="btn small ghost">{t('viewAll')}</a>
                  </div>
                  <div className="x-body">
                    {upcomingShifts.length > 0 ? upcomingShifts.slice(0, 5).map(item => (
                      <a key={item.id} href={item.href} className="x-row">
                        <BrandLogo brandId={item.brandId ?? item.id} brandName={item.title} logoUrl={item.brandLogoUrl} size={18} />
                        <span>
                          <b>{item.title}</b>
                          <span className="x-muted">{item.description}</span>
                        </span>
                      </a>
                    )) : <div className="x-empty">Chưa có ca sắp tới</div>}
                  </div>
                </section>
              )}
              {showLatestReports && (
                <section className="panel x-card">
                  <div className="x-head">
                    <h3>Báo cáo gần đây</h3>
                    <a href="/reports" className="btn small ghost">{t('viewAll')}</a>
                  </div>
                  <div className="x-body">
                    {latestReportsUnavailable ? <div className="x-empty">Không tải được báo cáo</div>
                      : latestReports.length > 0 ? latestReports.slice(0, 5).map(item => (
                        <a key={item.id} href={item.href} className="x-row">
                          <FileText aria-hidden="true" />
                          <span>
                            <b>{item.title}</b>
                            <span className="x-muted">{item.description}</span>
                          </span>
                        </a>
                      )) : <div className="x-empty">Chưa có báo cáo mới</div>}
                  </div>
                </section>
              )}
              {showLatestBrands && (
                <section className="panel x-card">
                  <div className="x-head">
                    <h3>Thương hiệu</h3>
                    <a href="/brands" className="btn small ghost">{t('viewAll')}</a>
                  </div>
                  <div className="x-body">
                    {latestBrandsUnavailable ? <div className="x-empty">Không tải được thương hiệu</div>
                      : latestBrands.length > 0 ? latestBrands.slice(0, 5).map(item => (
                        <a key={item.id} href={item.href} className="x-row">
                          <BrandLogo brandId={item.brandId ?? item.id} brandName={item.title} logoUrl={item.brandLogoUrl} size={18} />
                          <span>
                            <b>{item.title}</b>
                            <span className="x-muted">{item.description}</span>
                          </span>
                        </a>
                      )) : <div className="x-empty">Chưa có thương hiệu</div>}
                  </div>
                </section>
              )}
            </div>
          </div>
        )}

        {!hiddenBlocks.includes('trend') && (displayedTrend.length > 0 || displayedBrandRows.length > 0) && (
          <div className="x-zone">
            <div className="x-two">
              <section className="panel x-card">
                <div className="x-head">
                  <h3>Xu hướng vận hành</h3>
                  <div className="group" role="group" aria-label="Khoảng xu hướng">
                    <button type="button" aria-pressed={trendWindow === '7'} onClick={() => setTrendWindow('7')}>7 ngày</button>
                    <button type="button" aria-pressed={trendWindow === '30'} onClick={() => setTrendWindow('30')}>30 ngày</button>
                  </div>
                </div>
                <div className="x-body">
                  {displayedTrend.length > 0 ? (
                    <>
                      <div className="oc-legend trend">
                        <span>Kế hoạch</span>
                        <span>Đã live / Xong</span>
                      </div>
                      <div className="oc-scroll">
                        <div className="oc-trend">
                          {displayedTrend.map(pt => (
                            <a key={pt.date} href="/calendar" className="oc-point">
                              <span>
                                <i style={{ height: `${Math.max(4, Math.round((pt.planned / maxTrendPlanned) * 80))}px` }}><b>{pt.planned}</b></i>
                                <i style={{ height: `${Math.max(4, Math.round((pt.liveOrDone / maxTrendPlanned) * 80))}px` }}><b>{pt.liveOrDone}</b></i>
                              </span>
                              <small>{pt.label}</small>
                            </a>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : <div className="x-empty">Chưa có dữ liệu xu hướng</div>}
                </div>
              </section>

              <section className="panel x-card">
                <div className="x-head">
                  <h3>Theo thương hiệu</h3>
                  <button type="button" className="btn small ghost" onClick={() => setBrandSortAsc(v => !v)}>
                    {brandSortAsc ? 'Ít → Nhiều' : 'Nhiều → Ít'}
                  </button>
                </div>
                <div className="x-body">
                  {displayedBrandRows.length > 0 ? displayedBrandRows.map(b => (
                    <div key={b.brandId} className="oc-criterion" style={shiftBrandStyle(b.brandId, { color: b.brandColor })}>
                      <span className="brand-inline">
                        <BrandLogo brandId={b.brandId} brandName={b.brandName} logoUrl={b.brandLogoUrl} size={16} />
                        <span>{b.brandName}</span>
                      </span>
                      <div className="oc-meter"><span className="green" style={{ width: `${b.completionPct ?? 0}%` }} /></div>
                      <b>{b.shiftCount} ca</b>
                    </div>
                  )) : <div className="x-empty">Chưa có số liệu thương hiệu</div>}
                </div>
              </section>
            </div>
          </div>
        )}

        {!hiddenBlocks.includes('activity') && (
          <div className="x-zone">
            <div className="x-two">
              <section className="panel x-card">
                <div className="x-head">
                  <h3>Hoạt động trong kỳ</h3>
                  <a href="/shifts" className="btn small ghost">Mở Ca trực</a>
                </div>
                <div className="tablebox">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Ca</th>
                        <th>Nền tảng</th>
                        <th>Phiên</th>
                        <th className="num">Sẵn sàng</th>
                      </tr>
                    </thead>
                    <tbody>
                      {periodActivities.length > 0 ? periodActivities.slice(0, 15).map(row => (
                        <tr key={row.shift.id} onClick={() => onSelectShift?.(row.shift)} style={{ cursor: onSelectShift ? 'pointer' : 'default' }}>
                          <td><span className="name">{row.label}</span></td>
                          <td>{row.platformName}</td>
                          <td><span className="badge planned">{row.statusLabel}</span></td>
                          <td className="num">{row.readinessPct !== null ? `${row.readinessPct}%` : '—'}</td>
                        </tr>
                      )) : (
                        <tr><td colSpan={4} className="x-empty">Chưa có ca trong kỳ.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel x-card">
                <div className="x-head">
                  <h3>{t('latestDashboardItems')}</h3>
                  <a href="/audit" className="btn small ghost">{t('viewAll')}</a>
                </div>
                <div className="x-body">
                  {activityLog && activityLog.length > 0 ? (
                    activityLog.slice(0, 8).map((entry, idx) => (
                      <div key={idx} className="x-row">
                        <Activity aria-hidden="true" />
                        <span>
                          <b>{entry.title}</b>
                          <span className="x-muted">{entry.user}</span>
                        </span>
                        <span className="x-muted">{entry.time}</span>
                      </div>
                    ))
                  ) : recentItems.length > 0 ? (
                    recentItems.slice(0, 8).map(item => (
                      <a key={`${item.kind}:${item.id}`} href={item.href} className="x-row">
                        <span>
                          <b>{item.title}</b>
                          <span className="x-muted">{item.description}</span>
                        </span>
                        <time className="x-muted" dateTime={item.createdAt}>
                          {new Date(item.createdAt).toLocaleDateString('vi-VN')}
                        </time>
                      </a>
                    ))
                  ) : (
                    <div className="x-empty">Chưa có thay đổi trong kỳ</div>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
