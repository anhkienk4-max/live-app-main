import React from 'react'
import {
  Radio, Users, Calendar, FileText, ShieldAlert, AlertTriangle,
  Clock, CheckCircle, ArrowUpRight, Layers, Activity, ChevronLeft, ChevronRight, RefreshCw, SlidersHorizontal,
} from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { OpsMobileHome } from '../OpsMobileHome'
import type { DashboardRecentItem } from '@/lib/ui/dashboard-recent-items'
import { BrandLogo, shiftBrandStyle } from '@/components/features/brands/BrandLogo'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { V40PageHeader, V40KpiCard, V40Panel, V40PillToggle, type V40KpiItem } from '@/components/ui/v40/V40Primitives'
import { V40OperationalTimeline, type V40TimelineShiftItem } from '@/components/ui/v40/V40OperationalTimeline'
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
  upcomingShifts: (UpcomingShiftItem | DashboardLinkedItem)[]
  latestReports: DashboardLinkedItem[]
  latestBrands: DashboardLinkedItem[]
  showUpcomingShifts: boolean
  showLatestReports: boolean
  showLatestBrands: boolean
  latestReportsUnavailable: boolean
  latestBrandsUnavailable: boolean
  dashboardFeatureLinks?: React.ReactNode
  userName?: string
  onSelectShift?: (shift: Shift) => void
  // V40 enriched operational view fields (all backed by real data)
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
  staffingStatusCounts?: { checkedIn: number | null; upcoming: number | null; unverified: number | null; absent: number | null }
  brandPerformanceRows?: V40BrandPerformanceRow[]
  trendSeries?: V40TrendPoint[]
  periodActivities?: V40PeriodActivityRow[]
  kpiSparklines?: { shifts: number[]; completed: number[]; missing: number[] }
}

function formatVnd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${Math.round(value).toLocaleString('vi-VN')} ₫`
}

function AttentionRow({ severity, title, context, time, action, href }: AttentionItem) {
  const tone =
    severity === 'critical'
      ? 'border-[#fecdd3] bg-[#fff1f2]/60 text-[#be123c]'
      : severity === 'high'
      ? 'border-[#fed7aa] bg-[#fff7ed]/60 text-[#c2410c]'
      : 'border-[#e2e8f0] bg-white text-[#334155]'
  return (
    <a
      href={href ?? '/data-quality'}
      className={`flex items-center justify-between gap-2.5 rounded-[7px] border px-3 py-2 text-[12.5px] transition-colors hover:border-[#93c5fd] ${tone}`}
    >
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold text-[#0f172a]">{title}</div>
        <div className="truncate text-[11.5px] text-[#64748b]">{context}</div>
      </div>
      <span className="shrink-0 rounded bg-white px-2 py-0.5 text-[11px] font-bold border border-[#d6e0ec] text-[#1d4ed8]">
        {time || action} ›
      </span>
    </a>
  )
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
  userName,
  t,
  applicationOverview,
  recentItems,
  upcomingShifts,
  latestReports,
  latestBrands,
  showUpcomingShifts,
  showLatestReports,
  showLatestBrands,
  latestReportsUnavailable,
  latestBrandsUnavailable,
  dashboardFeatureLinks,
  onSelectShift,
  periodShiftCount,
  startingSoonCount,
  completedCount,
  confirmedGmvVnd,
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

  const currentShift = todaysOperations[0]
  const mobileAttention = [
    ...(pendingCount !== null && pendingCount > 0 ? [{
      key: 'pending-registration',
      title: `${pendingCount} đăng ký ca chờ xử lý`,
      description: 'Mở danh sách đăng ký để xem xét',
      href: '/staffing?tab=registration',
      level: 'warning' as const,
    }] : []),
    ...dqAttention.map(item => ({
      key: item.key,
      title: item.title,
      description: item.context,
      href: item.href ?? '/data-quality',
      level: item.severity === 'critical' ? 'critical' as const : 'warning' as const,
    })),
  ]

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

  const kpis: V40KpiItem[] = [
    {
      id: 'shifts-period',
      label: 'Ca trong kỳ',
      value: periodShiftCount ?? todaysShiftsCount,
      delta: `${todaysShiftsCount} ca hôm nay`,
      deltaTone: 'neutral',
      icon: <Calendar className="h-4 w-4" />,
      iconTone: 'blue',
      sparkline: kpiSparklines?.shifts,
      href: '/shifts',
    },
    {
      id: 'live-now',
      label: t('liveNow'),
      value: liveCount,
      delta: t('activeSessions'),
      deltaTone: liveCount > 0 ? 'negative' : 'neutral',
      icon: <Radio className="h-4 w-4" />,
      iconTone: 'red',
      href: '/live',
    },
    {
      id: 'starting-soon',
      label: 'Sắp bắt đầu',
      value: startingSoonCount ?? 0,
      delta: 'Theo ngưỡng lịch',
      deltaTone: 'neutral',
      icon: <Clock className="h-4 w-4" />,
      iconTone: 'purple',
      href: '/calendar',
    },
    {
      id: 'missing-staff',
      label: t('missingStaff'),
      value: missingStaffCount !== null ? missingStaffCount : '—',
      delta: missingStaffCount && missingStaffCount > 0 ? 'Cần điều phối' : 'Theo phân công thực tế',
      deltaTone: missingStaffCount && missingStaffCount > 0 ? 'warning' : 'neutral',
      icon: <Users className="h-4 w-4" />,
      iconTone: 'amber',
      sparkline: kpiSparklines?.missing,
      href: '/staffing',
    },
    {
      id: 'pending-review',
      label: t('pendingRegistrations'),
      value: pendingCount !== null ? pendingCount : '—',
      delta: 'Ca / đăng ký cần duyệt',
      deltaTone: pendingCount && pendingCount > 0 ? 'warning' : 'neutral',
      icon: <FileText className="h-4 w-4" />,
      iconTone: 'amber',
      href: '/staffing?tab=registration',
    },
    {
      id: 'completed',
      label: 'Hoàn thành',
      value: completedCount ?? 0,
      delta: 'Ca đã kết thúc kỳ chọn',
      deltaTone: 'positive',
      icon: <CheckCircle className="h-4 w-4" />,
      iconTone: 'green',
      sparkline: kpiSparklines?.completed,
      href: '/reports',
    },
  ]

  return (
    <>
      <OpsMobileHome
        role="admin"
        userName={userName}
        shiftCount={todaysShiftsCount}
        liveCount={liveShifts.length}
        pendingCount={pendingCount}
        attention={mobileAttention}
        overview={{ title: t('appWideOverview'), subtitle: t('appWideOverviewSubtitle'), metrics: applicationOverview }}
        summaries={[
          ...(showUpcomingShifts ? [{ key: 'upcoming', title: t('upcomingShifts'), href: '/calendar?calendar_view=list', items: upcomingShifts, empty: t('noUpcomingShifts') }] : []),
          ...(showLatestReports ? [{ key: 'reports', title: t('latestReports'), href: '/reports', items: latestReports, empty: t('noLatestReports'), unavailable: latestReportsUnavailable ? t('dashboardDataUnavailable') : null }] : []),
          ...(showLatestBrands ? [{ key: 'brands', title: t('latestBrands'), href: '/brands', items: latestBrands, empty: t('noLatestBrands'), unavailable: latestBrandsUnavailable ? t('dashboardDataUnavailable') : null }] : []),
        ]}
        shift={currentShift ? { key: currentShift.brand + currentShift.shiftTime, brand: currentShift.brand, brandId: currentShift.brandId, brandLogoUrl: currentShift.brandLogoUrl, brandColor: currentShift.brandColor, platform: currentShift.platform, time: currentShift.shiftTime, status: currentShift.status } : null}
      />

      <div className="hidden min-w-0 flex-col gap-3 md:flex">
        <V40PageHeader
          title={t('dashboardTitle')}
          subtitle={
            <>
              <span>Toàn hệ thống</span>
              {periodLabel && <span>· {periodLabel}</span>}
              <span className="inline-flex items-center gap-1 rounded-[5px] border border-[#dbe4ee] bg-white px-2 py-0.5 text-[11.5px] font-medium text-[#334155]">
                <Clock className="h-3 w-3 text-[#2563eb]" /> ICT · Asia/Ho_Chi_Minh
              </span>
            </>
          }
          actions={
            <>
              <a href="/brands" className="inline-flex h-9 items-center rounded-[7px] border border-[#d6e0ec] bg-white px-3 text-[12.5px] font-semibold text-[#0f172a] hover:border-[#93c5fd]">
                Thương hiệu
              </a>
              <span className="inline-flex h-9 items-center rounded-[7px] border border-[#d6e0ec] bg-white px-3 text-[12.5px] font-semibold text-[#0f172a] tnum">
                GMV · {formatVnd(confirmedGmvVnd)}
              </span>
              <button
                type="button"
                onClick={() => setCustomizeOpen(v => !v)}
                className="inline-flex h-9 items-center gap-1.5 rounded-[7px] border border-[#d6e0ec] bg-white px-3 text-[12.5px] font-semibold text-[#0f172a] hover:border-[#93c5fd]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" /> Tùy chỉnh
              </button>
              <a href="/live" className="inline-flex h-9 items-center gap-1.5 rounded-[7px] border border-[#d6e0ec] bg-white px-3 text-[12.5px] font-semibold text-[#0f172a] hover:border-[#93c5fd]">
                <Radio className="h-3.5 w-3.5 text-[#e11d48]" /> Giám sát
              </a>
              <a href="/calendar" className="inline-flex h-9 items-center gap-1.5 rounded-[7px] bg-[#2563eb] px-3 text-[12.5px] font-semibold text-white hover:bg-[#1d4ed8]">
                <Calendar className="h-3.5 w-3.5" /> Xem lịch
              </a>
              <a href="/resources" className="inline-flex h-9 items-center gap-1.5 rounded-[7px] border border-[#d6e0ec] bg-white px-3 text-[12.5px] font-semibold text-[#0f172a] hover:border-[#93c5fd]">
                <Layers className="h-3.5 w-3.5 text-[#2563eb]" /> Điều phối Studio
              </a>
            </>
          }
          v26Ribbon={
            <>
              <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                <span className="rounded bg-[#eff6ff] px-2 py-0.5 text-[11px] font-bold text-[#1d4ed8]">V26</span>
                <a href="/shifts" className="inline-flex items-center gap-1 font-medium text-[#334155] hover:text-[#1d4ed8]">
                  <Activity className="h-3.5 w-3.5 text-[#2563eb]" /> Dự báo & Giờ vàng
                </a>
                <a href="/data-quality" className="inline-flex items-center gap-1 font-medium text-[#334155] hover:text-[#1d4ed8]">
                  <AlertTriangle className="h-3.5 w-3.5 text-[#d97706]" /> Ưu tiên ({dqAttention.length})
                </a>
                <a href="/reports" className="inline-flex items-center gap-1 font-medium text-[#334155] hover:text-[#1d4ed8]">
                  <FileText className="h-3.5 w-3.5 text-[#059669]" /> Báo cáo nhanh
                </a>
              </div>
              <div className="text-[12px] text-[#64748b]">{t('applicationDashboardSubtitle')}</div>
            </>
          }
        />

        {/* Customize strip */}
        {customizeOpen && (
          <div className="v40-card flex flex-wrap items-center gap-2 p-2.5 text-[12px]">
            <span className="font-semibold text-[#334155]">Hiển thị khối:</span>
            {[
              ['timeline', 'Lịch vận hành'],
              ['health', 'Sức khỏe & Nhân sự'],
              ['totals', 'Tổng quan ứng dụng'],
              ['summaries', 'Ca sắp tới / Báo cáo / Thương hiệu'],
              ['trend', 'Xu hướng vận hành'],
              ['activity', 'Hoạt động & Nhật ký'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => toggleBlock(id)}
                className={`rounded border px-2 py-1 font-medium ${!hiddenBlocks.includes(id) ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-500'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Studio hôm nay banner */}
        {studioSummary && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-[#bfdbfe] bg-[#eff6ff]/70 px-3.5 py-2 text-[12.5px]">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-[#1e3a8a]">Studio hôm nay</strong>
              <span className="rounded bg-white px-2 py-0.5 font-semibold text-[#1d4ed8] border border-[#dbeafe] tnum">
                {studioSummary.roomedShifts}/{studioSummary.totalTodayShifts} ca đã có phòng
              </span>
              <span className="rounded bg-[#fffbeb] px-2 py-0.5 font-semibold text-[#b45309] border border-[#fde68a] tnum">
                {studioSummary.unroomedShifts} chưa phòng
              </span>
              <span className={`rounded px-2 py-0.5 font-semibold border tnum ${studioSummary.conflictPairs > 0 ? 'bg-[#fff1f2] text-[#be123c] border-[#fecdd3]' : 'bg-white text-[#059669] border-[#a7f3d0]'}`}>
                {studioSummary.conflictPairs} cặp trùng
              </span>
            </div>
            <a href="/resources" className="inline-flex h-7 items-center rounded-[6px] border border-[#d6e0ec] bg-white px-2.5 text-[12px] font-semibold text-[#0f172a] hover:border-[#2563eb]">
              Điều phối
            </a>
          </div>
        )}

        {/* Shared role navigation links + Date/Filter Toolbar */}
        {dashboardFeatureLinks}

        <div className="v40-card flex flex-wrap items-center justify-between gap-2 p-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {onStepDate && (
              <button type="button" onClick={() => onStepDate(-1)} aria-label="Kỳ trước" className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[#d6e0ec] bg-white text-[#334155] hover:bg-slate-50">
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            <button type="button" onClick={() => onSelectPreset?.('today')} className="inline-flex h-8 items-center rounded-[6px] border border-[#d6e0ec] bg-white px-2.5 text-[12.5px] font-semibold text-[#0f172a] hover:bg-slate-50">
              Hôm nay
            </button>
            {onStepDate && (
              <button type="button" onClick={() => onStepDate(1)} aria-label="Kỳ sau" className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[#d6e0ec] bg-white text-[#334155] hover:bg-slate-50">
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
            {onSelectPreset && (
              <V40PillToggle<'today' | '7d' | '30d'>
                size="xs"
                value={activePreset === 'custom' ? '30d' : activePreset}
                onChange={(v) => onSelectPreset(v)}
                options={[
                  { id: 'today', label: 'Ngày' },
                  { id: '7d', label: '7 ngày' },
                  { id: '30d', label: '30 ngày' },
                ]}
              />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {onToggleFilters && (
              <button type="button" onClick={onToggleFilters} className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[#d6e0ec] bg-white px-2.5 text-[12.5px] font-medium text-[#334155] hover:bg-slate-50">
                <SlidersHorizontal className="h-3.5 w-3.5" /> Bộ lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
              </button>
            )}
            {onRefresh && (
              <button type="button" onClick={onRefresh} className="inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[#d6e0ec] bg-white px-2.5 text-[12.5px] font-medium text-[#334155] hover:bg-slate-50">
                <RefreshCw className="h-3.5 w-3.5" /> Làm mới
              </button>
            )}
          </div>
        </div>

        {filterPanel}

        {/* 6 KPI Cards */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {kpis.map(item => <V40KpiCard key={item.id} item={item} />)}
        </div>

        {/* Operations Timeline + Attention/Live Side Rail */}
        {!hiddenBlocks.includes('timeline') && (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
            <V40OperationalTimeline
              title={`Lịch vận hành · ${periodLabel || 'Hôm nay'}`}
              items={timelineItems}
              onSelectShift={onSelectShift}
            />
            <div className="flex flex-col gap-3 min-w-0">
              <V40Panel
                title={t('attentionRequired')}
                rightSlot={<a href="/data-quality" className="text-[12px] font-semibold text-[#2563eb] hover:underline">Công việc ›</a>}
              >
                <div className="flex flex-col gap-2">
                  {dqAttention.length > 0 ? dqAttention.slice(0, 5).map(item => (
                    <AttentionRow
                      key={item.key}
                      severity={item.severity}
                      title={item.title}
                      context={item.context}
                      time={item.time}
                      action={item.action}
                      href={item.href}
                    />
                  )) : (
                    <p className="py-4 text-center text-[12.5px] text-[#64748b]">Không có mục cần chú ý</p>
                  )}
                </div>
              </V40Panel>

              <V40Panel
                title={t('liveNow')}
                rightSlot={<a href="/live" className="text-[12px] font-semibold text-[#2563eb] hover:underline">Xem {liveShifts.length} ca</a>}
              >
                <div className="flex flex-col gap-2">
                  {liveShifts.length > 0 ? liveShifts.slice(0, 4).map((item, idx) => (
                    <a
                      key={idx}
                      href="/live"
                      style={shiftBrandStyle(item.brandId, { color: item.brandColor })}
                      className="flex items-center justify-between gap-2 rounded-[7px] border border-[#e2e8f0] px-2.5 py-2 hover:border-[#93c5fd]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <BrandLogo brandId={item.brandId} brandName={item.brand} logoUrl={item.brandLogoUrl} size={24} />
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-semibold text-[#0f172a]">{item.brand}</div>
                          <div className="truncate text-[11px] text-[#64748b]">{item.platform}</div>
                        </div>
                      </div>
                      <span className="shrink-0 rounded bg-[#fff1f2] px-1.5 py-0.5 text-[11px] font-bold text-[#be123c] tnum">
                        {item.duration ?? 'LIVE'}
                      </span>
                    </a>
                  )) : (
                    <p className="py-4 text-center text-[12.5px] text-[#64748b]">Không có ca đang live</p>
                  )}
                </div>
              </V40Panel>
            </div>
          </div>
        )}

        {/* Operational Health & Workforce Status */}
        {!hiddenBlocks.includes('health') && (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <V40Panel title="Sức khỏe vận hành" rightSlot={<span className="text-[12px] text-[#64748b] tnum">{periodLabel}</span>}>
              <div className="space-y-3">
                {healthMetrics.map(m => (
                  <div key={m.id} className="grid grid-cols-[120px_minmax(0,1fr)_48px] items-center gap-3 text-[12.5px]">
                    <span className="font-medium text-[#334155] truncate">{m.label}</span>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#e7eef6]">
                      <div
                        className="h-full rounded-full bg-[#16a34a]"
                        style={{ width: `${Math.min(100, Math.max(0, m.pct ?? 0))}%` }}
                      />
                    </div>
                    <span className="text-right font-bold text-[#0f172a] tnum">{m.pct !== null ? `${m.pct}%` : '—'}</span>
                  </div>
                ))}
              </div>
            </V40Panel>

            <V40Panel title="Tình hình nhân sự" rightSlot={<span className="text-[12px] text-[#64748b]">Theo phân công thực tế</span>}>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[
                  { label: 'Đã phân công', val: staffingStatusCounts?.checkedIn },
                  { label: 'Sắp vào ca', val: staffingStatusCounts?.upcoming },
                  { label: 'Chờ xác nhận', val: staffingStatusCounts?.unverified },
                  { label: 'Thiếu / chưa đủ', val: staffingStatusCounts?.absent },
                ].map(tile => (
                  <div key={tile.label} className="rounded-[7px] border border-[#e2e8f0] bg-[#f8fafc] p-2.5">
                    <div className="text-[18px] font-bold text-[#0f172a] tnum">{tile.val !== null && tile.val !== undefined ? tile.val : '—'}</div>
                    <div className="mt-0.5 text-[11.5px] font-medium text-[#475569]">{tile.label}</div>
                  </div>
                ))}
              </div>
            </V40Panel>
          </div>
        )}

        {/* App-wide Overview (6 horizontal stats) */}
        {!hiddenBlocks.includes('totals') && (
          <V40Panel
            title={t('appWideOverview')}
            subtitle={t('appWideOverviewSubtitle')}
            rightSlot={<span className="text-[12px] text-[#64748b]">{periodLabel} · Toàn hệ thống</span>}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {applicationOverview.map(metric => (
                <a
                  key={metric.key}
                  href={metric.href}
                  className="rounded-[7px] border border-[#e2e8f0] bg-[#fbfdff] p-3 transition-colors hover:border-[#93c5fd] hover:bg-[#f0f7ff]"
                >
                  <div className="truncate text-[11.5px] font-medium text-[#475569]">{metric.label}</div>
                  <div className="mt-1 text-[20px] font-bold text-[#0f172a] tnum">
                    {metric.value === null ? '—' : metric.value.toLocaleString()}
                  </div>
                </a>
              ))}
            </div>
          </V40Panel>
        )}

        {/* 3-Column Summary Row */}
        {!hiddenBlocks.includes('summaries') && (showUpcomingShifts || showLatestReports || showLatestBrands) && (
          <section aria-label={t('dashboardOperationalSummaries')} className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {showUpcomingShifts && (
              <V40Panel
                title={t('upcomingShifts')}
                rightSlot={<a href="/calendar?calendar_view=list" className="text-[12px] font-semibold text-[#2563eb] hover:underline">{t('viewAll')}</a>}
                bodyClassName="p-0"
              >
                <div className="divide-y divide-[#f1f5f9]">
                  {upcomingShifts.length > 0 ? upcomingShifts.slice(0, 5).map(item => {
                    const u = item as UpcomingShiftItem
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!u.shift || !onSelectShift}
                        onClick={() => u.shift && onSelectShift?.(u.shift)}
                        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-[#f8fafc]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <BrandLogo brandId={item.brandId ?? item.title} brandName={u.brandName ?? item.title} logoUrl={item.brandLogoUrl} size={24} />
                          <div className="min-w-0">
                            <div className="truncate text-[12.5px] font-semibold text-[#0f172a]">{u.brandName || item.title}</div>
                            <div className="truncate text-[11px] text-[#64748b] tnum">{u.formattedDate} · {u.timeWindow || item.description}</div>
                          </div>
                        </div>
                        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ${u.isMissingStaff ? 'bg-[#fff7ed] text-[#c2410c]' : 'bg-[#ecfdf5] text-[#059669]'}`}>
                          {u.isMissingStaff ? (u.shortageLabel || 'Thiếu') : 'Đủ'}
                        </span>
                      </button>
                    )
                  }) : (
                    <p className="p-4 text-center text-[12.5px] text-[#64748b]">{t('noUpcomingShifts')}</p>
                  )}
                </div>
              </V40Panel>
            )}

            {showLatestReports && (
              <V40Panel
                title={t('latestReports')}
                rightSlot={<a href="/reports" className="text-[12px] font-semibold text-[#2563eb] hover:underline">{t('viewAll')}</a>}
                bodyClassName="p-0"
              >
                <div className="divide-y divide-[#f1f5f9]">
                  {latestReportsUnavailable ? (
                    <p className="p-4 text-center text-[12.5px] text-[#64748b]">{t('dashboardDataUnavailable')}</p>
                  ) : latestReports.length > 0 ? latestReports.slice(0, 5).map(item => (
                    <a key={item.id} href={item.href} className="flex items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-[#f8fafc]">
                      <div className="flex min-w-0 items-center gap-2">
                        <BrandLogo brandId={item.brandId ?? item.title} brandName={item.title} logoUrl={item.brandLogoUrl} size={24} />
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-semibold text-[#0f172a]">{item.title}</div>
                          <div className="truncate text-[11px] text-[#64748b]">{item.description}</div>
                        </div>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#94a3b8]" />
                    </a>
                  )) : (
                    <p className="p-4 text-center text-[12.5px] text-[#64748b]">{t('noLatestReports')}</p>
                  )}
                </div>
              </V40Panel>
            )}

            {showLatestBrands && (
              <V40Panel
                title="Hiệu suất thương hiệu"
                rightSlot={
                  <button type="button" onClick={() => setBrandSortAsc(v => !v)} className="text-[12px] font-semibold text-[#2563eb] hover:underline">
                    Đổi xem
                  </button>
                }
                bodyClassName="p-0"
              >
                <div className="divide-y divide-[#f1f5f9]">
                  {latestBrandsUnavailable ? (
                    <p className="p-4 text-center text-[12.5px] text-[#64748b]">{t('dashboardDataUnavailable')}</p>
                  ) : displayedBrandRows.length > 0 ? displayedBrandRows.map(row => (
                    <a key={row.brandId} href="/brands" className="flex items-center justify-between gap-2 px-3.5 py-2 hover:bg-[#f8fafc]">
                      <div className="flex min-w-0 items-center gap-2">
                        <BrandLogo brandId={row.brandId} brandName={row.brandName} logoUrl={row.brandLogoUrl} size={22} />
                        <span className="truncate text-[12.5px] font-semibold text-[#0f172a]">{row.brandName}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[11.5px] tnum">
                        <span className="text-[#64748b]">{row.shiftCount} ca</span>
                        <span className="rounded bg-[#ecfdf5] px-1.5 py-0.5 font-semibold text-[#059669]">
                          {row.completionPct !== null ? `${row.completionPct}% hoàn tất` : '—'}
                        </span>
                      </div>
                    </a>
                  )) : latestBrands.length > 0 ? latestBrands.slice(0, 5).map(b => (
                    <a key={b.id} href={b.href} className="block px-3.5 py-2 text-[12.5px] font-semibold text-[#0f172a] hover:bg-[#f8fafc]">{b.title}</a>
                  )) : (
                    <p className="p-4 text-center text-[12.5px] text-[#64748b]">{t('noLatestBrands')}</p>
                  )}
                </div>
              </V40Panel>
            )}
          </section>
        )}

        {/* Trend Bar Chart */}
        {!hiddenBlocks.includes('trend') && (
          <V40Panel
            title="Xu hướng vận hành"
            subtitle="So sánh ca kế hoạch và ca đã live / hoàn thành theo ngày"
            rightSlot={
              <V40PillToggle<'7' | '30'>
                size="xs"
                value={trendWindow}
                onChange={(v) => setTrendWindow(v)}
                options={[{ id: '7', label: '7 ngày' }, { id: '30', label: '30 ngày' }]}
              />
            }
          >
            {displayedTrend.length === 0 ? (
              <p className="py-6 text-center text-[12.5px] text-[#64748b]">Không có dữ liệu xu hướng trong khoảng đã chọn.</p>
            ) : (
              <div className="h-[190px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={displayedTrend} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #d6e0ec', fontSize: 12 }} />
                    <Bar dataKey="planned" name="Kế hoạch" fill="#60a5fa" radius={[4, 4, 0, 0]} maxBarSize={22} />
                    <Bar dataKey="liveOrDone" name="Đã live / Hoàn thành" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </V40Panel>
        )}

        {/* Bottom 2-Column Activity Table + Recent Log */}
        {!hiddenBlocks.includes('activity') && (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 pb-4">
            <V40Panel
              title="Hoạt động trong kỳ"
              rightSlot={<a href="/shifts" className="text-[12px] font-semibold text-[#2563eb] hover:underline">Mở Ca trực</a>}
              bodyClassName="p-0"
            >
              <div className="v40-table-scroll max-h-[300px]">
                <table className="v40-table w-full text-left text-[12px]">
                  <thead className="border-b border-[#e2e8f0] text-[#475569]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Ca</th>
                      <th className="px-3 py-2 font-semibold">Nền tảng</th>
                      <th className="px-3 py-2 font-semibold">Phiên</th>
                      <th className="px-3 py-2 text-right font-semibold">Sẵn sàng</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f5f9]">
                    {periodActivities.length > 0 ? periodActivities.slice(0, 15).map(row => (
                      <tr key={row.shift.id} onClick={() => onSelectShift?.(row.shift)} className="cursor-pointer hover:bg-[#f8fafc]">
                        <td className="px-3 py-2 font-semibold text-[#1d4ed8] tnum">{row.label}</td>
                        <td className="px-3 py-2 text-[#475569]">{row.platformName}</td>
                        <td className="px-3 py-2">
                          <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-[#334155]">
                            {row.statusLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-semibold tnum">{row.readinessPct !== null ? `${row.readinessPct}%` : '—'}</td>
                      </tr>
                    )) : (
                      <tr><td colSpan={4} className="p-4 text-center text-[#64748b]">Chưa có ca trong kỳ.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </V40Panel>

            <V40Panel
              title={t('latestDashboardItems')}
              rightSlot={<a href="/audit" className="text-[12px] font-semibold text-[#2563eb] hover:underline">{t('viewAll')}</a>}
              bodyClassName="p-0"
            >
              {activityLog && activityLog.length > 0 ? (
                <ul className="divide-y divide-[#f1f5f9]">
                  {activityLog.slice(0, 8).map((entry, idx) => (
                    <li key={idx} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12.5px]">
                      <span className="truncate font-medium text-[#0f172a]">{entry.title}</span>
                      <span className="shrink-0 text-[11px] text-[#64748b] tnum">{entry.time}</span>
                    </li>
                  ))}
                </ul>
              ) : recentItems.length > 0 ? (
                <ul className="divide-y divide-[#f1f5f9]">
                  {recentItems.slice(0, 8).map(item => (
                    <li key={`${item.kind}:${item.id}`}>
                      <a href={item.href} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12.5px] hover:bg-[#f8fafc]">
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-[#0f172a]">{item.title}</div>
                          <div className="truncate text-[11px] text-[#64748b]">{item.description}</div>
                        </div>
                        <time className="shrink-0 text-[11px] text-[#64748b] tnum" dateTime={item.createdAt}>
                          {new Date(item.createdAt).toLocaleDateString('vi-VN')}
                        </time>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="p-6 text-center text-[12.5px] text-[#64748b]">Chưa có thay đổi trong kỳ</p>
              )}
            </V40Panel>
          </div>
        )}
      </div>
    </>
  )
}
