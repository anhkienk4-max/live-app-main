'use client'

import React from 'react'
import { Radio, Calendar, Users, Clock, CheckCircle, AlertTriangle, ArrowRight } from 'lucide-react'
import { BrandLogo, shiftBrandStyle } from '@/components/features/brands/BrandLogo'

export type ScheduleStatusColor = 'blue' | 'green' | 'orange' | 'red' | 'slate'

export interface ScheduleItem {
  time: string
  brand: string
  brandId?: string
  brandLogoUrl?: string
  brandColor?: string
  platform: string
  status: string
  statusColor: ScheduleStatusColor
  staffing: string | null
  onView?: () => void
}

export interface DecisionItem {
  key: string
  type: 'registration' | 'swap' | 'report' | 'dq'
  title: string
  subtitle: string
  time: string
  action: string
  iconBg: string
}

export interface UpcomingLiveItem {
  brand: string
  brandId?: string
  brandLogoUrl?: string
  brandColor?: string
  campaign: string | null
  title: string
  timing: string
  host: string
  support: string
  technical: string
}

export interface StaffingHealthData {
  label: string
  filled: number
  total: number
  pct: number
}

export interface ActivityEntry {
  iconBg: string
  title: string
  subtitle: string
  time: string
}

export interface LeaderDashboardViewModel {
  liveCount: number
  todaysShiftsCount: number
  missingStaffCount: number | null
  pendingCount: number | null
  decisions: DecisionItem[] | null
  todaysSchedule: ScheduleItem[]
  staffingHealth: StaffingHealthData | null
  upcomingLive: UpcomingLiveItem | null
  activityLog: ActivityEntry[] | null
  userName?: string
  dashboardFeatureLinks?: React.ReactNode
}

export function LeaderDashboardView({
  liveCount,
  todaysShiftsCount,
  missingStaffCount,
  pendingCount,
  decisions,
  todaysSchedule,
  staffingHealth,
  upcomingLive,
  activityLog,
  userName,
  dashboardFeatureLinks,
}: LeaderDashboardViewModel) {
  const kpis = [
    { id: 'live', label: 'Đang live', value: liveCount, sub: 'Phiên trong phạm vi', tone: 'red', icon: <Radio aria-hidden="true" />, href: '/live' },
    { id: 'today', label: 'Ca hôm nay', value: todaysShiftsCount, sub: 'Trong lịch vận hành', tone: 'blue', icon: <Calendar aria-hidden="true" />, href: '/calendar' },
    { id: 'missing', label: 'Thiếu nhân sự', value: missingStaffCount !== null ? missingStaffCount : '—', sub: 'Cần điều phối thêm', tone: 'amber', icon: <Users aria-hidden="true" />, href: '/staffing' },
    { id: 'pending', label: 'Chờ duyệt', value: pendingCount !== null ? pendingCount : '—', sub: 'Đăng ký / đổi ca', tone: 'green', icon: <Clock aria-hidden="true" />, href: '/staffing?tab=registration' },
  ]

  const decisionHref = (type: DecisionItem['type']) => {
    if (type === 'registration') return '/staffing?tab=registration'
    if (type === 'swap') return '/swaps'
    if (type === 'report') return '/reports'
    return '/data-quality'
  }

  return (
    <div data-testid="leader-dashboard-view">
      <div className="heading">
        <div>
          <h1>Bảng điều khiển Leader</h1>
          <p id="subtitle">{userName ? `${userName} · Điều phối nhóm thương hiệu` : 'Điều phối ca live, nhân sự và hàng đợi quyết định'}</p>
        </div>
        <div className="row">
          <a href="/staffing" className="btn small primary">Điều phối nhân sự</a>
          <a href="/calendar" className="btn small">Mở Lịch ca</a>
        </div>
      </div>

      <div className="x-page">
        <nav className="panel x-quick" aria-label="Truy cập nhanh Leader">
          <div>
            <a href="/calendar" className="btn ghost small">Lịch ca</a>
            <a href="/staffing" className="btn ghost small">Điều phối ca</a>
            <a href="/staffing?tab=registration" className="btn ghost small">Duyệt đăng ký</a>
            <a href="/swaps" className="btn ghost small">Đổi ca</a>
            <a href="/live" className="btn ghost small">Trực tiếp</a>
            <a href="/reports" className="btn ghost small">Báo cáo</a>
          </div>
          {dashboardFeatureLinks && <div className="row">{dashboardFeatureLinks}</div>}
        </nav>

        <div className="sd-kpis oc-kpis x-kpis">
          {kpis.map(k => (
            <a key={k.id} href={k.href} className={`sd-kpi ${k.tone}`}>
              <div className={`sd-kpi-icon ${k.tone}`}>{k.icon}</div>
              <div className="sd-kpi-text">
                <span>{k.label}</span>
                <strong>{k.value}</strong>
                <small>{k.sub}</small>
              </div>
            </a>
          ))}
        </div>

        <div className="x-zone">
          <div className="x-split">
            <section className="panel x-card">
              <div className="x-head">
                <h3>Lịch ca hôm nay</h3>
                <a href="/calendar" className="btn small ghost">Xem tất cả</a>
              </div>
              <div className="tablebox">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Giờ</th>
                      <th>Thương hiệu</th>
                      <th>Nền tảng</th>
                      <th>Trạng thái</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {todaysSchedule.length > 0 ? todaysSchedule.map((row, idx) => (
                      <tr key={idx} style={shiftBrandStyle(row.brandId ?? row.brand, { color: row.brandColor })} data-shift-brand={row.brandId}>
                        <td className="tnum">{row.time}</td>
                        <td>
                          <span className="brand-inline">
                            <BrandLogo brandId={row.brandId ?? row.brand} brandName={row.brand} logoUrl={row.brandLogoUrl} size={18} />
                            <b>{row.brand}</b>
                          </span>
                        </td>
                        <td>{row.platform}</td>
                        <td><span className="badge planned">{row.status}</span></td>
                        <td>
                          {row.onView && (
                            <button type="button" className="btn small ghost" onClick={row.onView}>Xem</button>
                          )}
                        </td>
                      </tr>
                    )) : (
                      <tr><td colSpan={5} className="x-empty">Hôm nay chưa có ca trong phạm vi</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="x-right">
              <section className="panel x-card">
                <div className="x-head">
                  <h3>Hàng đợi quyết định</h3>
                  <a href="/staffing?tab=registration" className="btn small ghost">Xử lý</a>
                </div>
                <div className="x-body">
                  {decisions === null ? (
                    <div className="x-empty">Không tải được hàng đợi quyết định</div>
                  ) : decisions.length > 0 ? (
                    decisions.map(item => (
                      <a key={item.key} href={decisionHref(item.type)} className="x-row">
                        <AlertTriangle aria-hidden="true" />
                        <span>
                          <b>{item.title}</b>
                          <span className="x-muted">{item.subtitle}</span>
                        </span>
                        <span className="x-tag amber">{item.action}</span>
                      </a>
                    ))
                  ) : (
                    <div className="x-empty">Không có mục chờ quyết định</div>
                  )}
                </div>
              </section>

              <section className="panel x-card">
                <div className="x-head">
                  <h3>Tình trạng nhân sự</h3>
                  <a href="/staffing" className="btn small ghost">Điều phối</a>
                </div>
                <div className="x-body">
                  {staffingHealth ? (
                    <div className="oc-criterion">
                      <span>{staffingHealth.label}</span>
                      <div className="oc-meter"><span className="green" style={{ width: `${staffingHealth.pct}%` }} /></div>
                      <b>{staffingHealth.filled}/{staffingHealth.total} ({staffingHealth.pct}%)</b>
                    </div>
                  ) : (
                    <div className="x-empty">Chưa có dữ liệu định biên hôm nay</div>
                  )}
                </div>
              </section>

              <section className="panel x-card">
                <div className="x-head">
                  <h3>Ca sắp lên sóng</h3>
                </div>
                <div className="x-body">
                  {upcomingLive ? (
                    <div style={shiftBrandStyle(upcomingLive.brandId ?? upcomingLive.brand, { color: upcomingLive.brandColor })}>
                      <div className="x-line">
                        <span className="brand-inline">
                          <BrandLogo brandId={upcomingLive.brandId ?? upcomingLive.brand} brandName={upcomingLive.brand} logoUrl={upcomingLive.brandLogoUrl} size={22} />
                          <b>{upcomingLive.title}</b>
                        </span>
                        <span className="badge preparing">{upcomingLive.timing}</span>
                      </div>
                      <p className="x-muted" style={{ marginTop: 8 }}>
                        Host: {upcomingLive.host} · Trợ live: {upcomingLive.support} · Kỹ thuật: {upcomingLive.technical}
                      </p>
                    </div>
                  ) : (
                    <div className="x-empty">Chưa có ca chuẩn bị lên sóng</div>
                  )}
                </div>
              </section>
            </div>
          </div>
        </div>

        <div className="x-zone">
          <section className="panel x-card">
            <div className="x-head">
              <h3>Hoạt động gần đây</h3>
              <a href="/audit" className="btn small ghost">Nhật ký <ArrowRight aria-hidden="true" /></a>
            </div>
            <div className="x-body">
              {activityLog && activityLog.length > 0 ? activityLog.map((entry, idx) => (
                <div key={idx} className="x-row">
                  <CheckCircle aria-hidden="true" />
                  <span>
                    <b>{entry.title}</b>
                    <span className="x-muted">{entry.subtitle}</span>
                  </span>
                  <span className="x-muted tnum">{entry.time}</span>
                </div>
              )) : (
                <div className="x-empty">Chưa có nhật ký trong kỳ</div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
