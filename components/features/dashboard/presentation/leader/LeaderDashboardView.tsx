import { BrandLogo, shiftBrandStyle } from '@/components/features/brands/BrandLogo'
import React from 'react'
import { OpsMobileHome } from '../OpsMobileHome'
import { useTranslation } from '@/lib/i18n'
import {
  Radio, Users, Calendar, FileText, ArrowRight, CheckCircle,
  AlertTriangle, Clock, ArrowLeftRight, FolderCheck, ArrowUp,
} from 'lucide-react'
import { V40PageHeader, V40KpiCard, V40Panel } from '@/components/ui/v40/V40Primitives'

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

function ScheduleRow({ time, brand, brandId, brandLogoUrl, brandColor, platform, status, statusColor, staffing, onView }: ScheduleItem) {
  const pill: Record<ScheduleStatusColor, string> = {
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    orange: 'bg-amber-50 text-amber-700 border-amber-200',
    red: 'bg-red-50 text-red-700 border-red-200',
    slate: 'bg-slate-50 text-slate-700 border-slate-200',
  }
  return (
    <tr className="hover:bg-[#f8fafc] transition-colors" style={shiftBrandStyle(brandId ?? brand, { color: brandColor })} data-shift-brand={brandId}>
      <td className="px-3.5 py-2.5 text-[12.5px] font-medium text-[#0f172a] whitespace-nowrap tnum">{time}</td>
      <td className="px-3.5 py-2.5 text-[12.5px] text-[#334155] whitespace-nowrap">
        <span className="inline-flex items-center gap-2"><BrandLogo brandId={brandId ?? brand} brandName={brand} logoUrl={brandLogoUrl} size={22} />{brand}</span>
      </td>
      <td className="px-3.5 py-2.5 text-[12.5px] text-[#475569] whitespace-nowrap">{platform}</td>
      <td className="px-3.5 py-2.5 whitespace-nowrap">
        <span className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded-full border ${pill[statusColor]}`}>{status}</span>
      </td>
      <td className="px-3.5 py-2.5 text-[12.5px] text-[#475569] tnum">{staffing ?? '—'}</td>
      <td className="px-3.5 py-2.5 text-[12.5px] whitespace-nowrap text-right">
        <button type="button" disabled={!onView} onClick={onView} aria-label={`Xem ca ${brand}`} className="inline-flex min-h-8 items-center rounded px-2 text-[#2563eb] hover:bg-blue-50 disabled:opacity-40">
          <ArrowRight className="w-4 h-4" />
        </button>
      </td>
    </tr>
  )
}

function DecisionRow({ type, title, subtitle, time, action, iconBg }: DecisionItem) {
  const href = type === 'registration' ? '/staffing?tab=registration' : type === 'swap' ? '/swaps' : type === 'report' ? '/reports' : '/data-quality'
  return (
    <div className="flex items-center justify-between gap-3 rounded-[7px] border border-[#e2e8f0] px-3 py-2.5 hover:border-[#93c5fd] hover:bg-[#f8fafc] transition-colors">
      <div className="flex items-center gap-3 min-w-0">
        <div className={`w-8 h-8 rounded-[7px] flex items-center justify-center shrink-0 ${iconBg}`}>
          {type === 'registration' ? <CheckCircle className="w-4 h-4 text-emerald-600" />
            : type === 'swap' ? <ArrowLeftRight className="w-4 h-4 text-amber-600" />
            : type === 'report' ? <FolderCheck className="w-4 h-4 text-blue-600" />
            : <AlertTriangle className="w-4 h-4 text-red-600" />}
        </div>
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold text-[#0f172a]">{title}</div>
          <div className="truncate text-[11.5px] text-[#64748b]">{subtitle}</div>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-[11px] font-semibold text-[#64748b] hidden sm:inline">{time}</span>
        <a href={href} className="inline-flex h-8 items-center rounded-[6px] border border-[#d6e0ec] bg-white px-2.5 text-[12px] font-semibold text-[#1d4ed8] hover:bg-blue-50">
          {action}
        </a>
      </div>
    </div>
  )
}

export function LeaderDashboardView({
  liveCount, todaysShiftsCount, missingStaffCount, pendingCount,
  decisions, todaysSchedule, staffingHealth, upcomingLive, activityLog, userName,
  dashboardFeatureLinks,
}: LeaderDashboardViewModel) {
  const { t } = useTranslation()
  const mobileAttention = (decisions ?? []).map(item => ({
    key: item.key,
    title: item.title,
    description: item.subtitle,
    href: item.type === 'registration' ? '/staffing?tab=registration' : item.type === 'swap' ? '/swaps' : item.type === 'report' ? '/reports' : '/data-quality',
    level: item.type === 'dq' ? 'critical' as const : 'warning' as const,
  }))
  const firstShift = todaysSchedule[0]

  return (
    <>
      <OpsMobileHome
        role="leader" userName={userName} shiftCount={todaysShiftsCount}
        liveCount={liveCount} pendingCount={pendingCount} attention={mobileAttention}
        shift={firstShift ? { key: firstShift.brand + firstShift.time, brand: firstShift.brand, brandId: firstShift.brandId, brandLogoUrl: firstShift.brandLogoUrl, brandColor: firstShift.brandColor, platform: firstShift.platform, time: firstShift.time, status: firstShift.status } : null}
      />

      <div className="hidden min-w-0 flex-col gap-3 md:flex pb-6">
        <V40PageHeader
          title={t('leaderDashboard')}
          subtitle={<span>{t('leaderDashboardSubtitle')} · Asia/Ho_Chi_Minh (ICT)</span>}
          actions={
            <>
              <a href="/staffing" className="inline-flex h-9 items-center rounded-[7px] border border-[#d6e0ec] bg-white px-3 text-[12.5px] font-semibold text-[#0f172a] hover:border-[#93c5fd]">
                {t('staffing')}
              </a>
              <a href="/calendar" className="inline-flex h-9 items-center rounded-[7px] bg-[#2563eb] px-3 text-[12.5px] font-semibold text-white hover:bg-[#1d4ed8]">
                {t('calendar')}
              </a>
            </>
          }
        />

        {dashboardFeatureLinks}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <V40KpiCard item={{ id: 'live', label: t('liveNow'), value: liveCount, caption: t('activeNow'), icon: <Radio className="w-4 h-4" />, iconTone: 'red', href: '/live' }} />
          <V40KpiCard item={{ id: 'today', label: t('teamShifts'), value: todaysShiftsCount, caption: t('todayLabel'), icon: <Calendar className="w-4 h-4" />, iconTone: 'blue', href: '/calendar' }} />
          <V40KpiCard item={{ id: 'missing', label: t('missingStaff'), value: missingStaffCount !== null ? missingStaffCount : '—', caption: t('resolveToday'), icon: <Users className="w-4 h-4" />, iconTone: 'amber', href: '/staffing' }} />
          <V40KpiCard item={{ id: 'pending', label: t('pending'), value: pendingCount !== null ? pendingCount : '—', caption: t('needsReview'), icon: <FileText className="w-4 h-4" />, iconTone: 'purple', href: '/staffing?tab=registration' }} />
        </div>

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
          <div className="xl:col-span-5 min-w-0">
            <V40Panel title={t('decisionQueue')}>
              {decisions === null ? (
                <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('noData')}</p>
              ) : decisions.length > 0 ? (
                <div className="space-y-2">
                  {decisions.slice(0, 6).map(d => (
                    <DecisionRow key={d.key} type={d.type} title={d.title} subtitle={d.subtitle} time={d.time} action={d.action} iconBg={d.iconBg} />
                  ))}
                </div>
              ) : (
                <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('noPendingDecisions')}</p>
              )}
            </V40Panel>
          </div>

          <div className="xl:col-span-7 min-w-0">
            <V40Panel title={t('todaysTeamSchedule')} rightSlot={<a href="/calendar" className="text-[12px] font-semibold text-[#2563eb] hover:underline">{t('viewAll')} →</a>} bodyClassName="p-0">
              <div className="v40-table-scroll max-h-[300px]">
                <table className="v40-table w-full text-left border-collapse">
                  <thead className="border-b border-[#e2e8f0] text-[11.5px] font-semibold text-[#475569]">
                    <tr>
                      <th className="px-3.5 py-2">{t('time')}</th>
                      <th className="px-3.5 py-2">{t('brand')}</th>
                      <th className="px-3.5 py-2">{t('platform')}</th>
                      <th className="px-3.5 py-2">{t('status')}</th>
                      <th className="px-3.5 py-2">{t('team')}</th>
                      <th className="px-3.5 py-2 text-right">{t('actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f5f9]">
                    {todaysSchedule.length > 0 ? todaysSchedule.slice(0, 8).map((row, i) => <ScheduleRow key={i} {...row} />) : (
                      <tr><td colSpan={6} className="px-4 py-6 text-center text-[12.5px] text-[#64748b]">{t('noTodayOperations')}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </V40Panel>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
          <div className="xl:col-span-4">
            <V40Panel title={t('staffingHealthTitle')}>
              {staffingHealth ? (
                <div className="space-y-3">
                  <div className="flex justify-between items-baseline">
                    <span className="text-[13px] font-semibold text-[#0f172a]">{staffingHealth.label}</span>
                    <span className="text-[18px] font-bold text-[#059669] tnum">{staffingHealth.pct}% <span className="text-[12px] font-medium text-[#64748b]">({staffingHealth.filled}/{staffingHealth.total})</span></span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full bg-[#16a34a]" style={{ width: `${staffingHealth.pct}%` }} />
                  </div>
                  <a href="/staffing" className="inline-flex h-8 w-full items-center justify-center rounded-[6px] border border-[#d6e0ec] bg-white text-[12px] font-semibold text-[#0f172a] hover:bg-slate-50">
                    {t('staffing')}
                  </a>
                </div>
              ) : (
                <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('dashboardDataUnavailable')}</p>
              )}
            </V40Panel>
          </div>

          <div className="xl:col-span-4">
            <V40Panel title={t('upcomingLiveTitle')}>
              {upcomingLive ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <BrandLogo brandId={upcomingLive.brandId ?? upcomingLive.brand} brandName={upcomingLive.brand} logoUrl={upcomingLive.brandLogoUrl} size={28} />
                      <div className="min-w-0">
                        <div className="truncate text-[13.5px] font-bold text-[#0f172a]">{upcomingLive.brand}</div>
                        <div className="truncate text-[11.5px] text-[#64748b]">{upcomingLive.campaign ?? '—'}</div>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#1d4ed8] shrink-0">
                      <Clock className="w-3 h-3" /> {upcomingLive.timing}
                    </span>
                  </div>
                  <div className="text-[12.5px] font-medium text-[#334155]">{upcomingLive.title}</div>
                  <div className="grid grid-cols-3 gap-2 rounded-[7px] border border-[#e2e8f0] bg-[#f8fafc] p-2 text-[11.5px]">
                    <div><span className="text-[#64748b]">{t('host')}</span><div className="truncate font-semibold">{upcomingLive.host}</div></div>
                    <div><span className="text-[#64748b]">{t('support')}</span><div className="truncate font-semibold">{upcomingLive.support}</div></div>
                    <div><span className="text-[#64748b]">{t('technical')}</span><div className="truncate font-semibold">{upcomingLive.technical}</div></div>
                  </div>
                </div>
              ) : (
                <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('noUpcomingShifts')}</p>
              )}
            </V40Panel>
          </div>

          <div className="xl:col-span-4">
            <V40Panel title={t('activityLogTitle')}>
              {activityLog === null ? (
                <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('dashboardDataUnavailable')}</p>
              ) : activityLog.length > 0 ? (
                <div className="space-y-2.5">
                  {activityLog.slice(0, 5).map((item, i) => (
                    <div key={i} className="flex items-start justify-between gap-2 text-[12px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${item.iconBg}`}>
                          <ArrowUp className="w-3.5 h-3.5 text-emerald-600" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-[#0f172a]">{item.title}</div>
                          <div className="truncate text-[11px] text-[#64748b]">{item.subtitle}</div>
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] text-[#64748b] tnum">{item.time}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('noRecentActivity')}</p>
              )}
            </V40Panel>
          </div>
        </div>
      </div>
    </>
  )
}
