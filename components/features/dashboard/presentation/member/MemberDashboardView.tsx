'use client'

import React from 'react'
import { Calendar, CheckCircle, Clock, MapPin, ArrowRight, Bell, ArrowLeftRight } from 'lucide-react'
import { BrandLogo, shiftBrandStyle } from '@/components/features/brands/BrandLogo'
import { useTranslation } from '@/lib/i18n'

export interface NextShiftData {
  startsIn: string | null
  brand: string
  brandId?: string
  brandLogoUrl?: string
  brandColor?: string
  platform: string
  time: string
  role: string
  location: string | null
}

export interface ScheduleEntry {
  date: string
  onView?: () => void
  time: string
  brand: string
  brandId?: string
  brandLogoUrl?: string
  brandColor?: string
  platform: string
  role: string
}

export interface ActionEntry {
  type: 'report' | 'swap' | 'warning'
  title: string
  time: string
  description: string
}

export interface OpenShiftEntry {
  brand: string
  brandId?: string
  brandLogoUrl?: string
  brandColor?: string
  time: string
  platform: string
  role: string
}

export interface RequestEntry {
  type: 'swap' | 'registration'
  title: string
  status: 'pending' | 'approved' | 'rejected'
}

export interface NotificationEntry {
  title: string
  time: string
  unread: boolean
}

export interface MemberDashboardViewModel {
  nextShift: NextShiftData | null
  onOpenNextShift?: () => void
  mySchedule: ScheduleEntry[]
  myActions: ActionEntry[] | null
  openShifts: OpenShiftEntry[] | null
  myRequests: RequestEntry[] | null
  notifications: NotificationEntry[] | null
  userName?: string
  dashboardFeatureLinks?: React.ReactNode
}

export function MemberDashboardView({
  nextShift,
  onOpenNextShift,
  mySchedule,
  myActions,
  openShifts,
  myRequests,
  notifications,
  userName,
  dashboardFeatureLinks,
}: MemberDashboardViewModel) {
  const { t } = useTranslation()
  const unreadNotifications = notifications ? notifications.filter(n => n.unread).length : 0

  return (
    <div data-testid="member-dashboard-view">
      <div className="heading">
        <div>
          <h1>{t('myWorkspace')}</h1>
          <p id="subtitle">{userName ? `${userName} · ${t('mySchedule')}` : t('mySchedule')}</p>
        </div>
        <div className="row">
          <a href="/calendar?tab=attendance" className="btn small primary">{t('attendance')}</a>
          <a href="/calendar?tab=open" className="btn small">{t('openShifts')}</a>
        </div>
      </div>

      <div className="x-page">
        <nav className="panel x-quick" aria-label={t('quickActions')}>
          <div>
            <a href="/calendar?tab=mine" className="btn ghost small">{t('mySchedule')}</a>
            <a href="/calendar?tab=open" className="btn ghost small">{t('openShifts')}</a>
            <a href="/calendar?tab=attendance" className="btn ghost small">{t('attendance')}</a>
            <a href="/swaps" className="btn ghost small">{t('swaps')}</a>
            <a href="/notifications" className="btn ghost small">{t('notifications')}</a>
            <a href="/profile" className="btn ghost small">{t('profile')}</a>
          </div>
          {dashboardFeatureLinks && <div className="row">{dashboardFeatureLinks}</div>}
        </nav>

        <section className="panel x-card" data-testid="member-next-shift-card">
          <div className="x-head">
            <h3>{t('nextAssignedShift')}</h3>
            {nextShift && (
              <button
                type="button"
                aria-label="Xem chi tiết ca"
                data-testid="member-next-shift-details-desktop"
                disabled={!onOpenNextShift}
                onClick={onOpenNextShift}
                className="btn small primary"
              >
                {t('viewShiftDetails')} <ArrowRight aria-hidden="true" />
              </button>
            )}
          </div>
          <div className="x-body">
            {nextShift ? (
              <div className="x-line" style={shiftBrandStyle(nextShift.brandId ?? nextShift.brand, { color: nextShift.brandColor })}>
                <div className="row">
                  <BrandLogo brandId={nextShift.brandId ?? nextShift.brand} brandName={nextShift.brand} logoUrl={nextShift.brandLogoUrl} size={32} />
                  <div>
                    <b>{nextShift.brand} · {nextShift.platform}</b>
                    <span className="x-muted">
                      <Calendar aria-hidden="true" /> {nextShift.time} · {nextShift.role} · <MapPin aria-hidden="true" /> {nextShift.location ?? '—'}
                    </span>
                  </div>
                </div>
                {nextShift.startsIn && <span className="badge preparing">{nextShift.startsIn}</span>}
              </div>
            ) : (
              <div className="x-empty">{t('noUpcomingShifts')}</div>
            )}
          </div>
        </section>

        <div className="x-four">
          <a href="/calendar?tab=mine" className="panel sd-kpi blue">
            <div className="sd-kpi-icon blue"><Calendar aria-hidden="true" /></div>
            <div className="sd-kpi-text"><span>{t('mySchedule')}</span><strong>{mySchedule.length}</strong><small>{t('upcomingShifts')}</small></div>
          </a>
          <a href="/calendar?tab=open" className="panel sd-kpi amber">
            <div className="sd-kpi-icon amber"><Clock aria-hidden="true" /></div>
            <div className="sd-kpi-text"><span>{t('openShifts')}</span><strong>{openShifts !== null ? openShifts.length : '—'}</strong><small>{t('register')}</small></div>
          </a>
          <a href="/swaps" className="panel sd-kpi green">
            <div className="sd-kpi-icon green"><ArrowLeftRight aria-hidden="true" /></div>
            <div className="sd-kpi-text"><span>{t('myRequests')}</span><strong>{myRequests !== null ? myRequests.length : '—'}</strong><small>{t('swaps')}</small></div>
          </a>
          <a href="/notifications" className="panel sd-kpi red">
            <div className="sd-kpi-icon red"><Bell aria-hidden="true" /></div>
            <div className="sd-kpi-text"><span>{t('notifications')}</span><strong>{notifications !== null ? unreadNotifications : '—'}</strong><small>{t('unread')}</small></div>
          </a>
        </div>

        <div className="x-zone">
          <div className="x-split">
            <section className="panel x-card">
              <div className="x-head">
                <h3>{t('mySchedule')}</h3>
                <a href="/calendar?tab=mine" className="btn small ghost">{t('viewAll')}</a>
              </div>
              <div className="x-body">
                {mySchedule.length > 0 ? mySchedule.slice(0, 6).map((s, i) => (
                  <button key={i} type="button" className="x-row" style={shiftBrandStyle(s.brandId ?? s.brand, { color: s.brandColor })} onClick={s.onView}>
                    <BrandLogo brandId={s.brandId ?? s.brand} brandName={s.brand} logoUrl={s.brandLogoUrl} size={20} />
                    <span>
                      <b>{s.brand} · {s.platform}</b>
                      <span className="x-muted">{s.date} · {s.time}</span>
                    </span>
                    <span className="badge planned">{s.role}</span>
                  </button>
                )) : <div className="x-empty">{t('noMemberSchedule')}</div>}
              </div>
            </section>

            <div className="x-right">
              <section className="panel x-card">
                <div className="x-head"><h3>{t('myActions')}</h3></div>
                <div className="x-body">
                  {myActions === null ? <div className="x-empty">{t('dashboardDataUnavailable')}</div>
                    : myActions.length > 0 ? myActions.slice(0, 6).map((a, i) => (
                      <div key={i} className="x-row">
                        <CheckCircle aria-hidden="true" />
                        <span><b>{a.title}</b><span className="x-muted">{a.description}</span></span>
                        <span className="x-muted">{a.time}</span>
                      </div>
                    )) : <div className="x-empty">{t('noMemberActions')}</div>}
                </div>
              </section>

              <section className="panel x-card">
                <div className="x-head">
                  <h3>{t('openShifts')}</h3>
                  <a href="/calendar?tab=open" className="btn small ghost">{t('viewAll')}</a>
                </div>
                <div className="x-body">
                  {openShifts === null ? <div className="x-empty">{t('dashboardDataUnavailable')}</div>
                    : openShifts.length > 0 ? openShifts.slice(0, 6).map((s, i) => (
                      <a key={i} href="/calendar?tab=open" className="x-row" style={shiftBrandStyle(s.brandId ?? s.brand, { color: s.brandColor })}>
                        <BrandLogo brandId={s.brandId ?? s.brand} brandName={s.brand} logoUrl={s.brandLogoUrl} size={18} />
                        <span><b>{s.brand}</b><span className="x-muted">{s.time} · {s.platform}</span></span>
                        <span className="x-tag blue">{s.role}</span>
                      </a>
                    )) : <div className="x-empty">{t('noOpenShifts')}</div>}
                </div>
              </section>
            </div>
          </div>
        </div>

        <div className="x-zone">
          <div className="x-two">
            <section className="panel x-card">
              <div className="x-head"><h3>{t('myRequests')}</h3></div>
              <div className="x-body">
                {myRequests === null ? <div className="x-empty">{t('dashboardDataUnavailable')}</div>
                  : myRequests.length > 0 ? myRequests.slice(0, 6).map((r, i) => (
                    <a key={i} href={r.type === 'swap' ? '/swaps' : '/calendar?tab=open'} className="x-row">
                      <span><b>{r.title}</b></span>
                      <span className={`badge ${r.status === 'approved' ? 'done' : r.status === 'rejected' ? 'error' : 'short'}`}>{r.status}</span>
                    </a>
                  )) : <div className="x-empty">{t('noMemberRequests')}</div>}
              </div>
            </section>

            <section className="panel x-card">
              <div className="x-head">
                <h3>{t('recentNotifications')}</h3>
                <a href="/notifications" className="btn small ghost">{t('allNotifications')}</a>
              </div>
              <div className="x-body">
                {notifications === null ? <div className="x-empty">{t('dashboardDataUnavailable')}</div>
                  : notifications.length > 0 ? notifications.slice(0, 6).map((n, i) => (
                    <a key={i} href="/notifications" className="x-row">
                      <span><b>{n.title}</b><span className="x-muted">{n.time}</span></span>
                      {n.unread && <i className="unread-dot" />}
                    </a>
                  )) : <div className="x-empty">{t('noNotifications')}</div>}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
