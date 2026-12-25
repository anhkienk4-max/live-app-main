'use client'

import * as React from 'react'
import { WorkspaceTools, WorkspaceDialog } from '../WorkspaceTools'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Brand, Platform, Shift } from '@/lib/types/database.types'
import { useTranslation, type TranslationKey } from '@/lib/i18n'
import type { NavItem } from '@/lib/ui/role-ux'
import {
  formatVnd,
  type DashboardFilters,
  type DashboardPreset,
  type V40DashboardViewModel,
  type V40KpiCardModel,
} from '@/lib/dashboard/dashboardMetrics'
import {
  V40IconActivity,
  V40IconAlertTriangle,
  V40IconCalendar,
  V40IconCheckCircle,
  V40IconChevronLeft,
  V40IconChevronRight,
  V40IconClock,
  V40IconFileText,
  V40IconFilter,
  V40IconFolder,
  V40IconLayers,
  V40IconLock,
  V40IconRadio,
  V40IconRefresh,

  V40IconSliders,
  V40IconSwap,
  V40IconTag,
  V40IconUsers,
  V40RouteIcon,
} from '@/components/v40/V40Icons'
import { V40BrandMark, V40Timeline24h } from './V40Timeline24h'
import {
  DEFAULT_ZONE_VISIBILITY,
  V40CustomizeModal,
  V40PresetsModal,
  V40ShiftDrilldownModal,
  V40V26PanelModal,
  type DashboardZoneVisibility,
  type SavedDashboardPreset,
} from './V40DashboardModals'

function SparklineSvg({ points, tone }: { points?: number[]; tone: V40KpiCardModel['tone'] }) {
  if (!points || points.length < 2) return null
  const max = Math.max(1, ...points)
  const coords = points
    .map((v, idx) => {
      const x = (idx / (points.length - 1)) * 54
      const y = 18 - (v / max) * 16
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg className={`x-spark ${tone}`} viewBox="0 0 54 20" aria-hidden="true">
      <polyline fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" points={coords} />
    </svg>
  )
}

function KpiIcon({ kind }: { kind: V40KpiCardModel['icon'] }) {
  if (kind === 'radio') return <V40IconRadio />
  if (kind === 'clock') return <V40IconClock />
  if (kind === 'users') return <V40IconUsers />
  if (kind === 'file') return <V40IconFileText />
  if (kind === 'check') return <V40IconCheckCircle />
  return <V40IconCalendar />
}

export function V40DashboardView({
  vm,
  filters,
  brands,
  platforms,
  visibleFeatures,
  trendDays,
  onTrendDaysChange,
  onSelectPreset,
  onAnchorChange,
  onStepDate,
  onUpdateFilters,
  onResetFilters,
  onRefresh,
  onSelectShift,
}: {
  vm: V40DashboardViewModel
  filters: DashboardFilters
  brands: Brand[]
  platforms: Platform[]
  visibleFeatures: NavItem[]
  trendDays: 7 | 30 | 0
  onTrendDaysChange: (days: 7 | 30 | 0) => void
  onSelectPreset: (preset: Exclude<DashboardPreset, 'custom'>) => void
  onAnchorChange: (isoDate: string) => void
  onStepDate: (deltaDays: number) => void
  onUpdateFilters: (patch: Partial<DashboardFilters>) => void
  onResetFilters: () => void
  onRefresh: () => void
  onSelectShift: (shift: Shift) => void
}) {
  const router = useRouter()
  const { language, t } = useTranslation()
  const [timelineMode, setTimelineMode] = React.useState<'timeline' | 'list'>('timeline')
  const [brandPerfMode, setBrandPerfMode] = React.useState<'completion' | 'gmv'>('completion')
  const [watch,setWatch] = React.useState(false)
  const [order,setOrder] = React.useState(['timeline','health','overview','cards','trend','activity'])
  const [pinned,setPinned] = React.useState(['/shifts','/calendar','/calendar?tab=open','/calendar?tab=mine','/calendar?tab=attendance'])
  const prefsKey = 'ops.v40.layout.' + vm.role
  React.useEffect(()=>{
    const frame=requestAnimationFrame(()=>{
      try{
        const saved=JSON.parse(localStorage.getItem(prefsKey)||'{}')
        if(Array.isArray(saved.order)&&saved.order.length===6)setOrder(saved.order)
        if(Array.isArray(saved.pinned))setPinned(saved.pinned.slice(0,5))
      }catch{}
    })
    return()=>cancelAnimationFrame(frame)
  },[prefsKey])
  function layout(nextOrder:string[],nextPins:string[]){
    setOrder(nextOrder);setPinned(nextPins)
    try{localStorage.setItem(prefsKey,JSON.stringify({order:nextOrder,pinned:nextPins}))}catch{}
  }
  const [showFilters, setShowFilters] = React.useState(false)
  const [showAllFeatures, setShowAllFeatures] = React.useState(false)
  const [activePanel, setActivePanel] = React.useState<'outlook' | 'priority' | 'brief' | 'gmv' | null>(null)
  const [showCustomize, setShowCustomize] = React.useState(false)
  const [showPresets, setShowPresets] = React.useState(false)
  const [drilldown, setDrilldown] = React.useState<{ title: string; shifts: Shift[] } | null>(null)
  const [zones, setZones] = React.useState<DashboardZoneVisibility>(DEFAULT_ZONE_VISIBILITY)
  const [presets, setPresets] = React.useState<SavedDashboardPreset[]>([])

  React.useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const savedZones = window.localStorage.getItem('ops.v40.home.zones')
        if (savedZones) setZones({ ...DEFAULT_ZONE_VISIBILITY, ...JSON.parse(savedZones) })
        const savedPresets = window.localStorage.getItem('ops.v40.home.presets')
        if (savedPresets) setPresets(JSON.parse(savedPresets))
      } catch { /* ignore */ }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [])

  const updateZones = (next: DashboardZoneVisibility) => {
    setZones(next)
    try { window.localStorage.setItem('ops.v40.home.zones', JSON.stringify(next)) } catch { /* ignore */ }
  }

  const savePreset = (name: string) => {
    const next: SavedDashboardPreset[] = [
      ...presets,
      {
        id: `${Date.now()}`,
        name,
        preset: filters.preset,
        start: filters.start,
        end: filters.end,
        brandIds: filters.brandIds,
        platformIds: filters.platformIds,
      },
    ]
    setPresets(next)
    try { window.localStorage.setItem('ops.v40.home.presets', JSON.stringify(next)) } catch { /* ignore */ }
  }

  const deletePreset = (id: string) => {
    const next = presets.filter(p => p.id !== id)
    setPresets(next)
    try { window.localStorage.setItem('ops.v40.home.presets', JSON.stringify(next)) } catch { /* ignore */ }
  }

  const activeFilterCount = filters.brandIds.length + filters.platformIds.length
  const ictTimeShort = vm.ictClockLabel.split('·')[1]?.replace('ICT', '').trim() || '12:00'
  const trendMax = Math.max(1, ...vm.trendPoints.flatMap(p => [p.planned, p.liveOrDone]))

  const isRangeActive = (kind: 'day' | 'week' | 'month' | 'custom') => {
    if (kind === 'day') return filters.preset === 'day' || filters.preset === 'today'
    if (kind === 'week') return filters.preset === 'week' || filters.preset === '7d'
    if (kind === 'month') return filters.preset === 'month' || filters.preset === '30d' || filters.preset === 'thisMonth'
    return filters.preset === 'custom' || filters.preset === 'yesterday' || filters.preset === 'lastMonth'
  }

  return (
    <div data-testid={`v40-dashboard-${vm.role}`}>
      {/* V40 Heading Bar */}
      <div className="heading">
        <div>
          <h1>{vm.title}</h1>
          <p id="subtitle">
            {vm.scopeLabel}
            <button
              type="button"
              className="btn oc-clock"
              onClick={onRefresh}
              title={language === 'vi' ? 'Nhấp để cập nhật dữ liệu mới nhất' : 'Click to refresh live data'}
            >
              <V40IconClock />
              {vm.ictClockLabel}
            </button>
          </p>
        </div>

        <div className="row" id="heading-actions">
          {vm.role !== 'member' && vm.canManageBrands && (
            <button type="button" className="zb" onClick={() => router.push('/brands')}>
              {language === 'vi' ? 'Thương hiệu' : 'Brands'}
            </button>
          )}
          {vm.role !== 'member' && vm.canReviewReports && (
            <button
              type="button"
              className="zb"
              title={language === 'vi' ? 'Xem ca đóng góp' : 'View contributing shifts'}
              aria-label={language === 'vi' ? 'Xem ca đóng góp' : 'View contributing shifts'}
              onClick={() => setActivePanel('gmv')}
            >
              GMV · {vm.confirmedGmvVnd != null ? formatVnd(vm.confirmedGmvVnd) : '—'}
            </button>
          )}
          <button type="button" className="btn small" onClick={() => setShowCustomize(true)}>
            <V40IconSliders />
            {language === 'vi' ? 'Tùy chỉnh' : 'Customize'}
          </button>
          <button type="button" className="btn small" onClick={() => setWatch(true)}>
            <V40IconRadio />
            {language === 'vi' ? 'Giám sát' : 'Live Monitor'}
          </button>
          <button type="button" className="btn primary" onClick={() => router.push('/calendar')}>
            <V40IconCalendar />
            {language === 'vi' ? 'Xem lịch' : 'View Calendar'}
          </button>
          {vm.role !== 'member' && vm.canViewStudio && (
            <button type="button" className="zb mini" onClick={() => router.push('/resources')}>
              <V40IconLayers />
              {language === 'vi' ? 'Điều phối Studio' : 'Studio Ops'}
            </button>
          )}
        </div>
      </div>

      {/* Studio Today Strip (Admin & Leader only) */}
      {zones.studio && vm.role !== 'member' && vm.canViewStudio && (
        <div className="st40-home" data-testid="v40-studio-today-bar">
          <b>{language === 'vi' ? 'Studio hôm nay' : 'Studio today'}</b>
          <span className="st40-chip blue">
            {vm.studioSummary
              ? `${vm.studioSummary.roomedShifts}/${vm.studioSummary.totalTodayShifts} ${language === 'vi' ? 'ca đã có phòng' : 'roomed'}`
              : language === 'vi' ? '— ca đã có phòng' : '— roomed'}
          </span>
          <span className="st40-chip amber">
            {vm.studioSummary
              ? `${vm.studioSummary.unroomedShifts} ${language === 'vi' ? 'chưa phòng' : 'unassigned'}`
              : language === 'vi' ? '— chưa phòng' : '— unassigned'}
          </span>
          <span className="st40-chip danger">
            {vm.studioSummary
              ? `${vm.studioSummary.conflictPairs} ${language === 'vi' ? 'cặp trùng' : 'conflicts'}`
              : language === 'vi' ? '0 cặp trùng' : '0 conflicts'}
          </span>
          <button type="button" className="zb mini" onClick={() => router.push('/resources')}>
            {language === 'vi' ? 'Điều phối' : 'Coordinate'}
          </button>
        </div>
      )}

      {/* V26 Quick Intelligence Bar */}
      <WorkspaceTools filter={()=>setShowFilters(true)}>
          <button type="button" className="btn small ghost" onClick={() => setActivePanel(activePanel==='outlook'?null:'outlook')}>
            <V40IconActivity />
            {language === 'vi' ? 'Dự báo' : 'Outlook'}
          </button>
          <button type="button" className="btn small ghost" onClick={() => setActivePanel(activePanel==='priority'?null:'priority')}>
            <V40IconAlertTriangle />
            {language === 'vi' ? 'Ưu tiên' : 'Priority'}
          </button>
          <button type="button" className="btn small ghost" onClick={() => setActivePanel(activePanel==='brief'?null:'brief')}>
            <V40IconFileText />
            {language === 'vi' ? 'Báo cáo nhanh' : 'Quick brief'}
          </button>
      </WorkspaceTools>
      {activePanel && (
        <V40V26PanelModal
          panel={activePanel} filter={()=>setShowFilters(true)}
          vm={vm}
          language={language}
          onClose={() => setActivePanel(null)}
          onSelectShift={onSelectShift}
        />
      )}

      <div className="x-page">
        {/* Quick Navigation Strip */}
        <nav className="panel x-quick" aria-label={language === 'vi' ? 'Truy cập nhanh' : 'Quick navigation'}>
          {pinned.map(href=>{
            const item=visibleFeatures.find(f=>f.href===href)
            if(!item)return null
            return <div key={href}><button type="button" className="btn ghost small" onClick={()=>router.push(href)}><V40RouteIcon href={href}/>{t((item.labelKey??item.name.toLowerCase()) as TranslationKey)}</button></div>
          })}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="btn small ghost"
              aria-expanded={showAllFeatures}
              aria-controls="v40-all-features-pop"
              onClick={() => setShowAllFeatures(v => !v)}
            >
              <V40IconChevronRight />
              {language === 'vi' ? 'Tất cả chức năng' : 'All features'}
            </button>
            {showAllFeatures && (
              <WorkspaceDialog title={language==='vi'?'Tất cả chức năng':'All features'} close={()=>setShowAllFeatures(false)}>
              <small>{language==='vi'?'Ghim tối đa 5 mục trên thanh truy cập nhanh.':'Pin up to five shortcuts.'}</small>
              <div id="v40-all-features-pop" className="x-two">
                {visibleFeatures.map(item => {
                  const lbl = t((item.labelKey ?? item.name.toLowerCase()) as TranslationKey)
                  const locked = item.accessStatus === 'restricted' || item.accessStatus === 'unavailable'
                  return (
                    <div key={item.href} className="x-line"><Link
                      href={item.href}
                      className="v40-feature-link"
                      data-access-status={item.accessStatus || 'available'}
                      onClick={() => setShowAllFeatures(false)}
                    >
                      <V40RouteIcon href={item.href} />
                      <span>{lbl}</span>
                      {locked && <V40IconLock style={{ marginLeft: 'auto', width: 12, height: 12, opacity: 0.65 }} />}
                    </Link><button type="button" className="btn small" disabled={locked||(!pinned.includes(item.href)&&pinned.length>=5)} aria-pressed={pinned.includes(item.href)} onClick={()=>layout(order,pinned.includes(item.href)?pinned.filter(h=>h!==item.href):[...pinned,item.href])}>{pinned.includes(item.href)?language==='vi'?'Bỏ ghim':'Unpin':language==='vi'?'Ghim':'Pin'}</button></div>
                  )
                })}
              </div></WorkspaceDialog>
            )}
          </div>
        </nav>

        {/* Filter & Date Toolbar */}
        <div className="x-line x-filter">
          <div className="x-actions">
            <button
              type="button"
              className="btn small icon"
              aria-label={language === 'vi' ? 'Kỳ trước' : 'Previous period'}
              title={language === 'vi' ? 'Kỳ trước' : 'Previous period'}
              onClick={() => onStepDate(-1)}
            >
              <V40IconChevronLeft />
            </button>
            <button type="button" className="btn small" onClick={() => onSelectPreset('today')}>
              {language === 'vi' ? 'Hôm nay' : 'Today'}
            </button>
            <button
              type="button"
              className="btn small icon"
              aria-label={language === 'vi' ? 'Kỳ sau' : 'Next period'}
              title={language === 'vi' ? 'Kỳ sau' : 'Next period'}
              onClick={() => onStepDate(1)}
            >
              <V40IconChevronRight />
            </button>
            <input
              className="x-anchor"
              type="date"
              aria-label={language === 'vi' ? 'Đi tới ngày' : 'Go to date'}
              value={filters.anchor}
              onChange={(e) => e.target.value && onAnchorChange(e.target.value)}
            />
            <div className="group" role="group" aria-label={language === 'vi' ? 'Kỳ tổng quan' : 'Overview period'}>
              <button type="button" aria-pressed={isRangeActive('day')} onClick={() => onSelectPreset('day')}>
                {language === 'vi' ? 'Ngày' : 'Day'}
              </button>
              <button type="button" aria-pressed={isRangeActive('week')} onClick={() => onSelectPreset('week')}>
                {language === 'vi' ? 'Tuần' : 'Week'}
              </button>
              <button type="button" aria-pressed={isRangeActive('month')} onClick={() => onSelectPreset('month')}>
                {language === 'vi' ? 'Tháng' : 'Month'}
              </button>
              <button type="button" aria-pressed={isRangeActive('custom')} onClick={() => setShowFilters(true)}>
                {language === 'vi' ? 'Khoảng ngày' : 'Date range'}
              </button>
            </div>
          </div>

          <div className="x-actions">
            <button
              type="button"
              className="btn small"
              aria-expanded={showFilters}
              data-testid="v40-filter-toggle"
              onClick={() => setShowFilters(v => !v)}
            >
              <V40IconFilter />
              {language === 'vi' ? 'Bộ lọc' : 'Filters'}
              {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>
            <button type="button" className="btn small" onClick={() => setShowPresets(true)}>
              <V40IconFolder />
              {language === 'vi' ? 'Đã lưu' : 'Saved'}
            </button>
            <button type="button" className="btn small" onClick={onRefresh}>
              <V40IconRefresh />
              {language === 'vi' ? 'Làm mới' : 'Refresh'}
            </button>
          </div>
        </div>

        {/* Collapsible Filter Panel */}
        {showFilters && (
          <WorkspaceDialog title={language==='vi'?'Bộ lọc ca trực':'Shift filters'} close={()=>setShowFilters(false)}>
          <div className="v40-filter-grid" data-testid="v40-filter-panel">
            <div className="v40-field">
              <label htmlFor="v40-filter-brand">{language === 'vi' ? 'Thương hiệu' : 'Brand'}</label>
              <select
                id="v40-filter-brand"
                value={filters.brandIds[0] ?? ''}
                onChange={(e) => onUpdateFilters({ brandIds: e.target.value ? [e.target.value] : [] })}
              >
                <option value="">{language === 'vi' ? 'Tất cả thương hiệu' : 'All brands'}</option>
                {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div className="v40-field">
              <label htmlFor="v40-filter-platform">{language === 'vi' ? 'Nền tảng' : 'Platform'}</label>
              <select
                id="v40-filter-platform"
                value={filters.platformIds[0] ?? ''}
                onChange={(e) => onUpdateFilters({ platformIds: e.target.value ? [e.target.value] : [] })}
              >
                <option value="">{language === 'vi' ? 'Tất cả nền tảng' : 'All platforms'}</option>
                {platforms.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="v40-field">
              <label htmlFor="v40-filter-start">{language === 'vi' ? 'Từ ngày' : 'From date'}</label>
              <input
                id="v40-filter-start"
                type="date"
                value={filters.start}
                onChange={(e) => e.target.value && onUpdateFilters({ preset: 'custom', start: e.target.value })}
              />
            </div>
            <div className="v40-field">
              <label htmlFor="v40-filter-end">{language === 'vi' ? 'Đến ngày' : 'To date'}</label>
              <input
                id="v40-filter-end"
                type="date"
                value={filters.end}
                onChange={(e) => e.target.value && onUpdateFilters({ preset: 'custom', end: e.target.value })}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6 }}>
              <button type="button" className="btn small" onClick={onResetFilters}>
                {language === 'vi' ? 'Đặt lại' : 'Reset'}
              </button>
              <button type="button" className="btn small ghost" onClick={() => setShowFilters(false)}>
                {language === 'vi' ? 'Đóng' : 'Close'}
              </button>
            </div>
          </div></WorkspaceDialog>
        )}
        {watch&&<WorkspaceDialog wide title={language==='vi'?'Giám sát vận hành':'Operations monitor'} close={()=>setWatch(false)}>
        <div className="x-four">{vm.kpis.map(k=><div key={k.label} className="panel x-body">{k.label}<h2>{k.value}</h2></div>)}</div>
        {vm.filteredShifts.map(row=><button key={row.id} className="x-row" onClick={()=>{setWatch(false);onSelectShift(row)}}><strong>{row.title||row.id}</strong><span>{row.start_time} – {row.end_time}</span><span>{row.studio||'—'} · {row.status}</span></button>)}
        <button className="btn" onClick={onRefresh}>{language==='vi'?'Làm mới':'Refresh'}</button></WorkspaceDialog>}

        {/* Member Next Shift Panel (Exact V40 Member layout) */}
        {vm.role === 'member' && (
          <section className="panel x-card" data-testid="v40-member-next-shift">
            <div className="x-head">
              <h2>
                <V40IconClock />
                {language === 'vi' ? 'Ca tiếp theo' : 'Next shift'}
              </h2>
              <button
                type="button"
                className="btn small primary"
                onClick={() => router.push('/calendar?tab=attendance')}
              >
                {language === 'vi' ? 'Chấm công' : 'Attendance'}
              </button>
            </div>
            <div className="x-body">
              {vm.memberNextShift ? (
                <button
                  type="button"
                  className="x-row"
                  aria-label="Xem chi tiết ca"
                  onClick={() => onSelectShift(vm.memberNextShift!.shift)}
                >
                  <V40BrandMark
                    name={vm.memberNextShift.brandName}
                    logoUrl={vm.memberNextShift.brandLogoUrl}
                    color={vm.memberNextShift.brandColor}
                  />
                  <span>
                    <b>{vm.memberNextShift.brandName}</b>
                    <small className="x-muted">
                      {vm.memberNextShift.timeLabel} · {vm.memberNextShift.roleLabel}
                    </small>
                  </span>
                  <span className={vm.memberNextShift.badgeClass}>
                    <i />
                    {vm.memberNextShift.statusLabel}
                  </span>
                </button>
              ) : (
                <div className="v40-empty-row">
                  {language === 'vi' ? 'Bạn chưa có ca sắp tới trong lịch.' : 'No upcoming shifts assigned yet.'}
                </div>
              )}
            </div>
          </section>
        )}

        {/* 6 KPI Cards */}
        <div className="sd-kpis oc-kpis x-kpis" data-testid="v40-kpi-grid">
          {vm.kpis.map(kpi => (
            <button
              key={kpi.id}
              type="button"
              className="panel sd-kpi"
              onClick={() => {
                if (kpi.id === 'pending') {
                  router.push(vm.role === 'member' ? '/swaps' : '/staffing?tab=registration')
                  return
                }
                setDrilldown({ title: kpi.label, shifts: kpi.shifts })
              }}
            >
              <span className={`sd-kpi-icon ${kpi.tone}`}>
                <KpiIcon kind={kpi.icon} />
              </span>
              <div>
                <span>{kpi.label}</span>
                <strong>{kpi.value ?? '—'}</strong>
                <small>{kpi.sublabel}</small>
              </div>
              <SparklineSvg points={kpi.sparkline} tone={kpi.tone} />
            </button>
          ))}
        </div>

        {/* Zone 1: 24h Operational Timeline + Right Attention & Live */}
        {zones.timeline && (
          <div className="x-zone" style={{order:order.indexOf('timeline')+1}}>
            <div className="x-split">
              <section className="panel x-card x-timeline">
                <div className="x-head">
                  <h2>
                    <V40IconCalendar />
                    {language === 'vi' ? `Lịch vận hành · ${vm.timelineDateLabel}` : `Operations Schedule · ${vm.timelineDateLabel}`}
                  </h2>
                  <div className="group" role="group" aria-label={language === 'vi' ? 'Kiểu lịch' : 'Schedule mode'}>
                    <button type="button" aria-pressed={timelineMode === 'timeline'} onClick={() => setTimelineMode('timeline')}>
                      Timeline
                    </button>
                    <button type="button" aria-pressed={timelineMode === 'list'} onClick={() => setTimelineMode('list')}>
                      {language === 'vi' ? 'Danh sách' : 'List'}
                    </button>
                  </div>
                </div>
                <div className="x-body">
                  <V40Timeline24h
                    items={vm.timelineShifts}
                    mode={timelineMode}
                    ictMinutesNow={vm.ictMinutesNow}
                    ictTimeLabel={ictTimeShort}
                    language={language}
                    onSelectShift={onSelectShift}
                  />
                </div>
              </section>

              <div className="x-right">
                <section className="panel x-card">
                  <div className="x-head">
                    <h2>
                      <V40IconAlertTriangle />
                      {language === 'vi' ? 'Cần chú ý' : 'Needs attention'}
                    </h2>
                    <button type="button" className="btn small ghost" onClick={() => router.push('/notifications')}>
                      <V40IconChevronRight />
                      {language === 'vi' ? 'Công việc' : 'Tasks'}
                    </button>
                  </div>
                  <div className="x-body">
                    {vm.attentionRows.map(row => (
                      <button
                        key={row.id}
                        type="button"
                        className="oc-jump x-row x-alert"
                        aria-label={`${row.label} · ${row.count}`}
                        onClick={() => {
                          if (row.href) router.push(row.href)
                          else setDrilldown({ title: row.label, shifts: row.shifts })
                        }}
                      >
                        <span>{row.label}</span>
                        <span className={`x-tag ${row.tone}`}>
                          {row.count} {language === 'vi' ? 'ca' : 'items'}
                        </span>
                        <V40IconChevronRight />
                      </button>
                    ))}
                  </div>
                </section>

                <section className="panel x-card">
                  <div className="x-head">
                    <h2>
                      <V40IconRadio />
                      {language === 'vi' ? 'Đang live' : 'Live now'}
                    </h2>
                    <button type="button" className="oc-jump oc-link" onClick={() => router.push('/live')}>
                      {language === 'vi' ? `Xem ${vm.liveRows.length} ca` : `View ${vm.liveRows.length}`}
                    </button>
                  </div>
                  <div className="x-body">
                    {vm.liveRows.length === 0 ? (
                      <div className="v40-empty-row">
                        {language === 'vi' ? 'Hiện chưa có ca nào đang phát sóng.' : 'No shifts currently live.'}
                      </div>
                    ) : (
                      vm.liveRows.map(row => (
                        <button key={row.shift.id} type="button" className="x-row" onClick={() => onSelectShift(row.shift)}>
                          <V40BrandMark name={row.brandName} logoUrl={row.brandLogoUrl} color={row.brandColor} />
                          <span>
                            <b>{row.brandName}</b>
                            <small className="x-muted">{row.timeLabel}</small>
                          </span>
                          <span className="x-tag red">
                            {row.elapsedMinutes} {language === 'vi' ? 'phút' : 'min'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </div>
          </div>
        )}

        {/* Zone 2: Operational Health & Staffing Status */}
        {zones.health && (
          <div className="x-zone" style={{order:order.indexOf('health')+1}}>
            <div className="x-two">
              <section className="panel x-card">
                <div className="x-head">
                  <h2>
                    <V40IconActivity />
                    {language === 'vi' ? 'Sức khỏe vận hành' : 'Operational health'}
                  </h2>
                  <small className="x-muted">{vm.anchorDate.split('-').reverse().join('/')}</small>
                </div>
                <div className="x-body">
                  {vm.healthRows.map(row => (
                    <button
                      key={row.id}
                      type="button"
                      className="oc-jump oc-criterion"
                      disabled={row.shifts.length === 0}
                      onClick={() => setDrilldown({ title: row.label, shifts: row.shifts })}
                    >
                      <span>{row.label}</span>
                      <span className="oc-meter green">
                        <i style={{ width: `${row.pct ?? 0}%` }} />
                      </span>
                      <b>{row.pct != null ? `${row.pct}%` : '—'}</b>
                    </button>
                  ))}
                </div>
              </section>

              <section className="panel x-card">
                <div className="x-head">
                  <h2>
                    <V40IconUsers />
                    {language === 'vi' ? 'Tình hình nhân sự' : 'Staffing status'}
                  </h2>
                  <small className="x-muted">{ictTimeShort} ICT</small>
                </div>
                <div className="x-body">
                  <div className="x-people">
                    {vm.staffingBuckets.map(b => (
                      <button
                        key={b.id}
                        type="button"
                        className="oc-jump"
                        disabled={b.shifts.length === 0}
                        onClick={() => setDrilldown({ title: b.label, shifts: b.shifts })}
                      >
                        <b>{b.count ?? '—'}</b>
                        <span>{b.label}</span>
                        <small className="x-muted">{b.names}</small>
                      </button>
                    ))}
                  </div>
                  <p className="oc-hint">
                    {language === 'vi'
                      ? 'Theo khung phân công và minh chứng cá nhân. Check-in chung không tạo giờ công.'
                      : 'Based on assigned segments and individual attendance evidence.'}
                  </p>
                </div>
              </section>
            </div>
          </div>
        )}

        {/* Zone 3: Application Overview */}
        {zones.overview && (
          <div className="x-zone" style={{order:order.indexOf('overview')+1}}>
            <section className="panel x-card">
              <div className="x-head">
                <h2>
                  <V40IconLayers />
                  {language === 'vi' ? 'Tổng quan toàn ứng dụng' : 'Application overview'}
                </h2>
                <small className="x-muted">{vm.scopeLabel}</small>
              </div>
              <div className="x-body">
                <div className="x-counts">
                  {vm.appCounts.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      className="oc-jump"
                      onClick={() => router.push(item.href)}
                    >
                      <span>{item.label}</span>
                      <b>{item.value ?? '—'}</b>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* Zone 4: Upcoming Shifts, Recent Reports, Brand Performance */}
        {zones.cards && (
          <div className="x-zone" style={{order:order.indexOf('cards')+1}}>
            <div className="x-three">
              <section className="panel x-card">
                <div className="x-head">
                  <h2>
                    <V40IconClock />
                    {language === 'vi' ? 'Ca sắp tới' : 'Upcoming shifts'}
                  </h2>
                  <button type="button" className="oc-jump oc-link" onClick={() => router.push('/calendar')}>
                    {language === 'vi' ? 'Xem tất cả' : 'View all'}
                  </button>
                </div>
                <div className="x-body">
                  {vm.upcomingRows.length === 0 ? (
                    <div className="v40-empty-row">
                      {language === 'vi' ? 'Chưa có ca sắp tới trong kỳ.' : 'No upcoming shifts in period.'}
                    </div>
                  ) : (
                    vm.upcomingRows.map(row => (
                      <button key={row.shift.id} type="button" className="x-row" onClick={() => onSelectShift(row.shift)}>
                        <V40BrandMark name={row.brandName} logoUrl={row.brandLogoUrl} color={row.brandColor} />
                        <span>
                          <b>{row.brandName}</b>
                          <small className="x-muted">{row.timeLabel}</small>
                        </span>
                        <span className={`x-tag ${row.tagTone}`}>{row.readinessPct}%</span>
                      </button>
                    ))
                  )}
                </div>
              </section>

              <section className="panel x-card">
                <div className="x-head">
                  <h2>
                    <V40IconFileText />
                    {language === 'vi' ? 'Báo cáo gần đây' : 'Recent reports'}
                  </h2>
                  <button type="button" className="oc-jump oc-link" onClick={() => router.push('/reports')}>
                    {language === 'vi' ? 'Xem tất cả' : 'View all'}
                  </button>
                </div>
                <div className="x-body">
                  {vm.recentReportRows.length === 0 ? (
                    <div className="v40-empty-row">
                      {language === 'vi' ? 'Chưa có báo cáo nào trong kỳ.' : 'No reports submitted in period.'}
                    </div>
                  ) : (
                    vm.recentReportRows.map(row => (
                      <button
                        key={row.id}
                        type="button"
                        className="x-row"
                        onClick={() => (row.shift ? onSelectShift(row.shift) : router.push(row.href))}
                      >
                        <V40BrandMark name={row.brandName} logoUrl={row.brandLogoUrl} color={row.brandColor} />
                        <span>
                          <b>{row.brandName}</b>
                          <small className="x-muted">{row.timeLabel}</small>
                        </span>
                        <span className={row.badgeClass}>
                          <i />
                          {row.statusLabel}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </section>

              <section className="panel x-card">
                <div className="x-head">
                  <h2>
                    <V40IconTag />
                    {language === 'vi' ? 'Hiệu suất thương hiệu' : 'Brand performance'}
                  </h2>
                  <button
                    type="button"
                    className="btn small ghost"
                    onClick={() => setBrandPerfMode(m => (m === 'completion' ? 'gmv' : 'completion'))}
                  >
                    <V40IconSwap />
                    {language === 'vi' ? 'Đổi xem' : 'Switch view'}
                  </button>
                </div>
                <div className="x-body">
                  {vm.brandPerfRows.length === 0 ? (
                    <div className="v40-empty-row">
                      {language === 'vi' ? 'Chưa có dữ liệu thương hiệu.' : 'No brand data in range.'}
                    </div>
                  ) : (
                    vm.brandPerfRows.slice(0, 7).map(row => (
                      <button
                        key={row.brandId}
                        type="button"
                        className="oc-jump x-row"
                        onClick={() => setDrilldown({ title: row.brandName, shifts: row.shifts })}
                      >
                        <V40BrandMark name={row.brandName} logoUrl={row.brandLogoUrl} color={row.brandColor} />
                        <b>{row.brandName}</b>
                        <span>{row.shiftCount} {language === 'vi' ? 'ca' : 'shifts'}</span>
                        <span className="x-tag green">
                          {brandPerfMode === 'gmv' && vm.canReviewReports
                            ? formatVnd(row.gmvVnd)
                            : row.completionPct != null
                              ? `${row.completionPct}% ${language === 'vi' ? 'hoàn tất' : 'done'}`
                              : language === 'vi' ? '— hoàn tất' : '— done'}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* Zone 5: Operations Trend */}
        {zones.trend && (
          <div className="x-zone" style={{order:order.indexOf('trend')+1}}>
            <section className="panel x-card">
              <div className="x-head">
                <h2>
                  <V40IconActivity />
                  {language === 'vi' ? 'Xu hướng vận hành' : 'Operations trend'}
                </h2>
                <div className="group" role="group" aria-label={language === 'vi' ? 'Khoảng xu hướng' : 'Trend range'}>
                  <button type="button" aria-pressed={trendDays === 7} onClick={() => onTrendDaysChange(7)}>
                    {language === 'vi' ? '7 ngày' : '7 days'}
                  </button>
                  <button type="button" aria-pressed={trendDays === 30} onClick={() => onTrendDaysChange(30)}>
                    {language === 'vi' ? '30 ngày' : '30 days'}
                  </button>
                  <button type="button" aria-pressed={trendDays === 0} onClick={() => onTrendDaysChange(0)}>
                    {language === 'vi' ? 'Tùy chọn' : 'Custom'}
                  </button>
                </div>
              </div>
              <div className="x-body">
                <div className="oc-legend trend">
                  <span>{language === 'vi' ? 'Kế hoạch' : 'Planned'}</span>
                  <span>{language === 'vi' ? 'Đã live' : 'Live / Done'}</span>
                  <small className="x-muted">{vm.trendRangeLabel}</small>
                </div>
                {vm.trendPoints.length === 0 ? (
                  <div className="v40-empty-row">
                    {language === 'vi' ? 'Chưa có dữ liệu xu hướng trong kỳ lọc.' : 'No trend data in selected range.'}
                  </div>
                ) : (
                  <div className="oc-scroll">
                    <div className="oc-trend">
                      {vm.trendPoints.map(pt => {
                        const hPlanned = Math.max(4, Math.round((pt.planned / trendMax) * 80))
                        const hLive = Math.max(4, Math.round((pt.liveOrDone / trendMax) * 80))
                        return (
                          <button
                            key={pt.date}
                            type="button"
                            className="oc-point oc-jump"
                            title={`${pt.label}: ${pt.planned} / ${pt.liveOrDone}`}
                            onClick={() => setDrilldown({ title: `${language === 'vi' ? 'Ngày' : 'Date'} ${pt.label}`, shifts: pt.shifts })}
                          >
                            <span>
                              <i style={{ height: `${hPlanned}px` }}><b>{pt.planned}</b></i>
                              <i style={{ height: `${hLive}px` }}><b>{pt.liveOrDone}</b></i>
                            </span>
                            <small>{pt.label}</small>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* Zone 6: Period Activities & Recent Audit Log */}
        {zones.activity && (
          <div className="x-zone" style={{order:order.indexOf('activity')+1}}>
            <div className="x-two">
              <section className="panel x-card">
                <div className="x-head">
                  <h2>
                    <V40IconCalendar />
                    {language === 'vi' ? 'Hoạt động trong kỳ' : 'Activity in period'}
                  </h2>
                </div>
                <div className="x-body">
                  {vm.activityRows.length === 0 ? (
                    <div className="v40-empty-row">
                      {language === 'vi' ? 'Chưa có ca hoạt động nào trong kỳ.' : 'No shifts in selected period.'}
                    </div>
                  ) : (
                    <div className="oc-scroll">
                      <table className="oc-table">
                        <thead>
                          <tr>
                            <th>{language === 'vi' ? 'Ca' : 'Shift'}</th>
                            <th>{language === 'vi' ? 'Nền tảng' : 'Platform'}</th>
                            <th>{language === 'vi' ? 'Phiên' : 'Session'}</th>
                            <th>{language === 'vi' ? 'Sẵn sàng' : 'Readiness'}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {vm.activityRows.map(row => (
                            <tr key={row.shift.id}>
                              <td>
                                <button type="button" className="name x-name" onClick={() => onSelectShift(row.shift)}>
                                  {row.label}
                                </button>
                              </td>
                              <td>{row.platformName}</td>
                              <td>
                                <span className={row.badgeClass}>
                                  <i />
                                  {row.statusLabel}
                                </span>
                              </td>
                              <td>{row.readinessPct}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>

              <section className="panel x-card">
                <div className="x-head">
                  <h2>
                    <V40IconClock />
                    {language === 'vi' ? 'Nhật ký gần đây' : 'Recent activity log'}
                  </h2>
                </div>
                <div className="x-body">
                  {vm.auditRows === null ? (
                    <div className="v40-empty-row">
                      {language === 'vi' ? 'Nhật ký kiểm toán hiển thị theo phạm vi phân quyền.' : 'Audit activity is scoped to authorized roles.'}
                    </div>
                  ) : vm.auditRows.length === 0 ? (
                    <div className="v40-empty-row">
                      {language === 'vi' ? 'Chưa có sự kiện nhật ký nào trong kỳ.' : 'No audit events recorded in period.'}
                    </div>
                  ) : (
                    vm.auditRows.map(row => (
                      <div key={row.id} className="x-line">
                        <small className="x-muted">{row.timeLabel}</small>
                        <button type="button" className="name x-name" onClick={() => router.push(row.href)}>
                          {row.title}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Modals */}
      {drilldown && (
        <V40ShiftDrilldownModal
          title={drilldown.title}
          shifts={drilldown.shifts}
          brands={brands}
          platforms={platforms}
          language={language}
          onClose={() => setDrilldown(null)}
          onSelectShift={onSelectShift}
        />
      )}

      {showCustomize && (
        <V40CustomizeModal
          order={order}
          move={(key,pos)=>{const next=order.filter(item=>item!==key);next.splice(pos,0,key);layout(next,pinned)}}
          zones={zones}
          onChange={updateZones}
          onReset={()=>{layout(['timeline','health','overview','cards','trend','activity'],pinned);updateZones(DEFAULT_ZONE_VISIBILITY)}}
          language={language}
          onClose={() => setShowCustomize(false)}
        />
      )}

      {showPresets && (
        <V40PresetsModal
          presets={presets}
          onSaveCurrent={savePreset}
          onApply={(p) => {
            onUpdateFilters({
              preset: p.preset,
              start: p.start,
              end: p.end,
              anchor: p.end,
              brandIds: p.brandIds,
              platformIds: p.platformIds,
            })
          }}
          onDelete={deletePreset}
          language={language}
          onClose={() => setShowPresets(false)}
        />
      )}
    </div>
  )
}
