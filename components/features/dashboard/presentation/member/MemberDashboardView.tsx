import { BrandLogo, shiftBrandStyle } from '@/components/features/brands/BrandLogo'
import React from 'react'
import { useTranslation } from '@/lib/i18n'
import { OpsMobileHome } from '../OpsMobileHome'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import {
  Calendar, CheckCircle, Clock, MapPin, ArrowRight,
  ArrowLeftRight, FileText, AlertTriangle, Radio,
} from 'lucide-react'
import { V40PageHeader, V40Panel } from '@/components/ui/v40/V40Primitives'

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

function ScheduleItem({ date, time, brand, brandId, brandLogoUrl, brandColor, platform, role, onView }: ScheduleEntry) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-2.5 rounded-[7px] border border-[#e2e8f0] hover:border-[#93c5fd] transition-colors bg-[#fbfdff]" style={shiftBrandStyle(brandId ?? brand, { color: brandColor })} data-shift-brand={brandId}>
      <div className="flex items-center gap-3">
        <BrandLogo brandId={brandId ?? brand} brandName={brand} logoUrl={brandLogoUrl} size={32} />
        <div className="flex flex-col">
          <span className="font-semibold text-[13px] text-[#0f172a]">{brand}</span>
          <span className="text-[11.5px] text-[#64748b] tnum">{date} · {time} · {platform}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11.5px] font-semibold text-[#334155] bg-white border border-[#d6e0ec] px-2 py-0.5 rounded-full">{role}</span>
        <button type="button" aria-label="Xem chi tiết ca" disabled={!onView} onClick={onView} className="inline-flex h-8 w-8 items-center justify-center rounded text-[#475569] hover:text-[#2563eb]">
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}

function ActionCard({ type, title, time, description }: ActionEntry) {
  const isWarning = type === 'warning'
  const isSwap = type === 'swap'
  return (
    <div className={`p-3 rounded-[7px] border flex flex-col gap-1.5 ${isWarning ? 'bg-[#fff1f2]/50 border-[#fecdd3]' : isSwap ? 'bg-[#fffbeb]/50 border-[#fde68a]' : 'bg-[#f8fafc] border-[#e2e8f0]'}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          {isWarning ? <AlertTriangle className="w-4 h-4 text-[#e11d48]" /> : isSwap ? <ArrowLeftRight className="w-4 h-4 text-[#d97706]" /> : <FileText className="w-4 h-4 text-[#2563eb]" />}
          <span className="font-semibold text-[12.5px] text-[#0f172a]">{title}</span>
        </div>
        <span className="text-[11px] font-medium text-[#64748b] tnum">{time}</span>
      </div>
      <p className="text-[12px] text-[#475569] leading-relaxed">{description}</p>
    </div>
  )
}

function OpenShiftItem({ brand, brandId, brandLogoUrl, brandColor, time, platform, role }: OpenShiftEntry) {
  return (
    <div className="flex items-center justify-between p-2.5 rounded-[7px] border border-[#e2e8f0] hover:border-[#93c5fd] hover:bg-[#f0f7ff]/40 transition-colors" style={shiftBrandStyle(brandId ?? brand, { color: brandColor })} data-shift-brand={brandId}>
      <div className="flex items-center gap-2.5">
        <BrandLogo brandId={brandId ?? brand} brandName={brand} logoUrl={brandLogoUrl} size={28} />
        <div className="flex flex-col">
          <span className="font-semibold text-[12.5px] text-[#0f172a]">{brand}</span>
          <span className="text-[11px] text-[#64748b] tnum">{time} · {platform}</span>
        </div>
      </div>
      <a href="/calendar?tab=open" className="inline-flex min-h-8 items-center text-[11.5px] font-semibold text-[#1d4ed8] bg-[#eff6ff] border border-[#bfdbfe] px-2.5 py-1 rounded-[6px] hover:bg-[#dbeafe] transition-colors">
        Đăng ký {role}
      </a>
    </div>
  )
}

function RequestItem({ type, title, status }: RequestEntry) {
  return (
    <div className="flex items-center justify-between p-2.5 rounded-[7px] border border-[#e2e8f0]">
      <div className="flex items-center gap-2.5">
        <div className={`w-7 h-7 rounded-full flex items-center justify-center ${type === 'swap' ? 'bg-amber-50 text-amber-600' : 'bg-blue-50 text-blue-600'}`}>
          {type === 'swap' ? <ArrowLeftRight className="w-3.5 h-3.5" /> : <CheckCircle className="w-3.5 h-3.5" />}
        </div>
        <span className="font-semibold text-[12.5px] text-[#0f172a]">{title}</span>
      </div>
      <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded uppercase ${status === 'approved' ? 'text-emerald-700 bg-emerald-50' : status === 'pending' ? 'text-amber-700 bg-amber-50' : 'text-slate-500 bg-slate-100'}`}>
        {status}
      </span>
    </div>
  )
}

function NotificationItem({ title, time, unread }: NotificationEntry) {
  return (
    <div className={`flex items-start justify-between gap-2 p-2.5 rounded-[7px] border ${unread ? 'bg-[#eff6ff]/40 border-[#bfdbfe]' : 'border-[#e2e8f0]'}`}>
      <div className="flex items-center gap-2 min-w-0">
        {unread && <div className="w-2 h-2 rounded-full bg-[#2563eb] shrink-0" />}
        <span className={`truncate text-[12.5px] ${unread ? 'font-semibold text-[#0f172a]' : 'text-[#475569]'}`}>{title}</span>
      </div>
      <span className="text-[11px] text-[#64748b] shrink-0 tnum">{time}</span>
    </div>
  )
}

export function MemberDashboardView({
  nextShift, onOpenNextShift, mySchedule, myActions, openShifts, myRequests, notifications, userName,
  dashboardFeatureLinks,
}: MemberDashboardViewModel) {
  const { t } = useTranslation()
  const todayShiftCount = mySchedule.filter(item => item.date === getCurrentBusinessDate()).length
  const attention = myActions?.map((item, index) => ({
    key: item.type + index, title: item.title, description: item.description,
    href: item.type === 'swap' ? '/swaps' : item.type === 'report' ? '/reports' : '/data-quality',
    level: item.type === 'warning' ? 'critical' as const : 'info' as const,
  })) ?? null

  return (
    <>
      <OpsMobileHome
        role="member" userName={userName} shiftCount={todayShiftCount} shiftLabel={t('assignedShiftsToday')}
        liveCount={null} pendingCount={myRequests === null ? null : myRequests.filter(item => item.status === 'pending').length}
        attention={attention}
        shift={nextShift ? { key: nextShift.brand + nextShift.time, brand: nextShift.brand, brandId: nextShift.brandId, brandLogoUrl: nextShift.brandLogoUrl, brandColor: nextShift.brandColor, platform: nextShift.platform, time: nextShift.time, status: nextShift.role, onView: onOpenNextShift } : null}
      />

      <div className="hidden min-w-0 flex-col gap-3 md:flex pb-6">
        <V40PageHeader
          title={t('myWorkspace')}
          subtitle={<span>{t('memberDashboardWelcome')} · Asia/Ho_Chi_Minh (ICT)</span>}
          actions={
            <>
              <a href="/calendar?tab=attendance" className="inline-flex h-9 items-center rounded-[7px] bg-[#2563eb] px-3 text-[12.5px] font-semibold text-white hover:bg-[#1d4ed8]">
                {t('attendance')}
              </a>
              <a href="/calendar?tab=mine" className="inline-flex h-9 items-center rounded-[7px] border border-[#d6e0ec] bg-white px-3 text-[12.5px] font-semibold text-[#0f172a] hover:border-[#93c5fd]">
                {t('mySchedule')}
              </a>
            </>
          }
        />

        {dashboardFeatureLinks}

        {nextShift ? (
          <div className="bg-[#102a43] rounded-[9px] border border-[#2a435a] p-4 flex flex-wrap justify-between items-center gap-4 text-white" style={shiftBrandStyle(nextShift.brandId ?? nextShift.brand, { color: nextShift.brandColor })} data-shift-brand={nextShift.brandId}>
            <div className="flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 bg-[#2563eb] text-white text-[11px] font-bold px-2 py-0.5 rounded uppercase">
                  <Radio className="w-3 h-3" /> {t('nextAssignedShift')}
                </span>
                {nextShift.startsIn && (
                  <span className="text-[12.5px] font-semibold text-[#bfdbfe] flex items-center gap-1 tnum">
                    <Clock className="w-3.5 h-3.5" /> {nextShift.startsIn}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 mt-1">
                <BrandLogo brandId={nextShift.brandId ?? nextShift.brand} brandName={nextShift.brand} logoUrl={nextShift.brandLogoUrl} size={36} />
                <div className="min-w-0">
                  <h2 className="text-[18px] font-bold text-white leading-tight">
                    {nextShift.brand} · <span className="text-[#93c5fd]">{nextShift.platform}</span>
                  </h2>
                  <p className="text-[12px] text-[#bacbdb] flex flex-wrap items-center gap-3 mt-0.5 tnum">
                    <span className="inline-flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> {nextShift.time}</span>
                    <span>{nextShift.role}</span>
                    <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {nextShift.location ?? '—'}</span>
                  </p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="member-next-shift-details-desktop"
                disabled={!onOpenNextShift}
                onClick={onOpenNextShift}
                className="inline-flex h-9 items-center gap-1.5 rounded-[7px] bg-[#2563eb] px-3.5 text-[12.5px] font-semibold text-white hover:bg-[#1d4ed8]"
              >
                <ArrowRight className="w-3.5 h-3.5" /> {t('viewShiftDetails')}
              </button>
            </div>
          </div>
        ) : (
          <div className="v40-card p-6 text-center text-[13px] text-[#64748b]">{t('noUpcomingShifts')}</div>
        )}

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
          <div className="xl:col-span-7">
            <V40Panel title={t('mySchedule')}>
              <div className="space-y-2">
                {mySchedule.length > 0 ? mySchedule.slice(0, 6).map((s, i) => <ScheduleItem key={i} {...s} />) : (
                  <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('noMemberSchedule')}</p>
                )}
              </div>
            </V40Panel>
          </div>
          <div className="xl:col-span-5">
            <V40Panel title={t('myActions')}>
              <div className="space-y-2">
                {myActions === null ? (
                  <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('dashboardDataUnavailable')}</p>
                ) : myActions.length > 0 ? myActions.slice(0, 6).map((a, i) => <ActionCard key={i} {...a} />) : (
                  <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('noMemberActions')}</p>
                )}
              </div>
            </V40Panel>
          </div>
        </div>

        <V40Panel title={t('openShifts')} rightSlot={<a href="/calendar?tab=open" className="text-[12px] font-semibold text-[#2563eb] hover:underline">{t('viewAll')}</a>}>
          <div className="space-y-2">
            {openShifts === null ? (
              <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('dashboardDataUnavailable')}</p>
            ) : openShifts.length > 0 ? openShifts.slice(0, 6).map((s, i) => <OpenShiftItem key={i} {...s} />) : (
              <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('noOpenShifts')}</p>
            )}
          </div>
        </V40Panel>

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
          <div className="xl:col-span-6">
            <V40Panel title={t('myRequests')}>
              <div className="space-y-2">
                {myRequests === null ? (
                  <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('dashboardDataUnavailable')}</p>
                ) : myRequests.length > 0 ? myRequests.slice(0, 6).map((r, i) => <RequestItem key={i} {...r} />) : (
                  <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('noMemberRequests')}</p>
                )}
              </div>
            </V40Panel>
          </div>
          <div className="xl:col-span-6">
            <V40Panel title={t('recentNotifications')} rightSlot={<a href="/notifications" className="text-[12px] font-semibold text-[#2563eb] hover:underline">{t('allNotifications')}</a>}>
              <div className="space-y-2">
                {notifications === null ? (
                  <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('dashboardDataUnavailable')}</p>
                ) : notifications.length > 0 ? notifications.slice(0, 6).map((n, i) => <NotificationItem key={i} {...n} />) : (
                  <p className="py-4 text-center text-[12.5px] text-[#64748b]">{t('noNotifications')}</p>
                )}
              </div>
            </V40Panel>
          </div>
        </div>

        <nav aria-label={t('viewAll')} className="flex flex-wrap gap-4 text-[12.5px]">
          <a className="inline-flex min-h-9 items-center underline underline-offset-4" href="/calendar">{t('dashboardAllShifts')}</a>
          <a className="inline-flex min-h-9 items-center underline underline-offset-4" href="/reports">{t('allReports')}</a>
          <a className="inline-flex min-h-9 items-center underline underline-offset-4" href="/notifications">{t('allNotifications')}</a>
        </nav>
      </div>
    </>
  )
}
