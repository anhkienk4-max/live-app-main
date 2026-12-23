'use client'

import * as React from 'react'
import { AlertTriangle, Bell, Calendar, CheckCircle2, ChevronDown, ChevronUp, Clock, Radio, ShieldCheck, Users } from 'lucide-react'
import { getShiftRoleCapacities } from '@/lib/services/dataService'
import { Brand, Platform, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { shiftSourceWarning } from '@/lib/utils/executionSource'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import { V40OperationalTimeline, type V40TimelineShiftItem } from '@/components/ui/v40/V40OperationalTimeline'

type MonitoringPanelTab = 'alerts' | 'timeline' | 'readiness'

export function V40ShiftMonitoringPanel({
  shifts,
  registrations,
  brands,
  platforms,
  users,
  onSelectShift,
  language = 'vi',
}: {
  shifts: Shift[]
  registrations: ShiftRegistration[]
  brands: Brand[]
  platforms: Platform[]
  users: User[]
  onSelectShift: (shift: Shift) => void
  language?: string
}) {
  const en = language === 'en'
  const [expanded, setExpanded] = React.useState(false)
  const [panelTab, setPanelTab] = React.useState<MonitoringPanelTab>('alerts')
  const today = React.useMemo(() => getCurrentBusinessDate(), [])

  const stats = React.useMemo(() => {
    const active = shifts.filter(s => s.status !== 'cancelled')
    const live = active.filter(s => s.status === 'live')
    const nearStart = active.filter(s => s.status === 'preparing' || (s.status === 'scheduled' && s.date === today))
    const completed = active.filter(s => s.status === 'completed')
    const pausedOrFlagged = active.filter(s => s.status === 'paused' || Boolean(shiftSourceWarning(s, en ? 'en' : 'vi')))

    const gapRows: Array<{ shift: Shift; missing: number; roles: ReturnType<typeof getShiftRoleCapacities> }> = []
    let totalRequired = 0
    let totalApproved = 0
    let totalMissing = 0
    const noStudioRows: Shift[] = []

    for (const s of active) {
      const caps = getShiftRoleCapacities(s, registrations)
      const req = caps.reduce((acc, c) => acc + c.required, 0)
      const app = caps.reduce((acc, c) => acc + Math.min(c.required, c.approved), 0)
      const rem = caps.reduce((acc, c) => acc + c.remaining, 0)
      totalRequired += req
      totalApproved += app
      totalMissing += rem
      if (rem > 0) gapRows.push({ shift: s, missing: rem, roles: caps })
      if (!s.studio || !s.studio.trim()) noStudioRows.push(s)
    }

    const totalHours = active.reduce((sum, s) => {
      const [sh, sm] = (s.start_time || '00:00').slice(0, 5).split(':').map(Number)
      const [eh, em] = (s.end_time || '00:00').slice(0, 5).split(':').map(Number)
      const start = (sh || 0) * 60 + (sm || 0)
      let end = (eh || 0) * 60 + (em || 0)
      if (end <= start) end += 1440
      return sum + Math.max(0, end - start) / 60
    }, 0)

    const urgentShifts = new Set<string>([
      ...pausedOrFlagged.map(s => s.id),
      ...gapRows.filter(g => g.shift.date === today || g.shift.status === 'live' || g.shift.status === 'preparing').map(g => g.shift.id),
    ])

    const timelineItems: V40TimelineShiftItem[] = active.map(shift => {
      const brand = brands.find(b => b.id === shift.brand_id)
      const platform = platforms.find(p => p.id === shift.platform_id)
      const caps = getShiftRoleCapacities(shift, registrations)
      const req = caps.reduce((a, c) => a + c.required, 0)
      const app = caps.reduce((a, c) => a + c.approved, 0)
      const rem = caps.reduce((a, c) => a + c.remaining, 0)
      const approvedRegs = registrations.filter(r => r.shift_id === shift.id && (r.status === 'approved' || r.status === 'manually_assigned'))
      const staffNames = [...new Set(approvedRegs.map(r => users.find(u => u.id === r.user_id)?.full_name).filter((n): n is string => Boolean(n)))]
      return {
        shift,
        brandName: brand?.name || shift.title || '—',
        brandLogoUrl: brand?.logo_url,
        brandColor: brand?.color,
        platformName: platform?.name || '—',
        studioName: shift.studio?.trim() || (en ? 'Unassigned Studio' : 'Chưa gán phòng'),
        staffNames,
        isUnderstaffed: rem > 0,
        readinessPct: req > 0 ? Math.min(100, Math.round((app / req) * 100)) : 100,
      }
    })

    const roleReadiness = (['host', 'support', 'technical'] as const).map(role => {
      let req = 0
      let app = 0
      for (const s of active) {
        const cap = getShiftRoleCapacities(s, registrations).find(c => c.role === role)
        if (cap) {
          req += cap.required
          app += Math.min(cap.required, cap.approved)
        }
      }
      return {
        role,
        req,
        app,
        pct: req > 0 ? Math.round((app / req) * 100) : 100,
      }
    })

    return {
      totalCount: shifts.length,
      totalHours: Math.round(totalHours * 10) / 10,
      liveCount: live.length,
      nearStartCount: nearStart.length,
      gapRows,
      totalMissing,
      pausedOrFlagged,
      noStudioRows,
      completedCount: completed.length,
      totalRequired,
      totalApproved,
      fillPct: totalRequired > 0 ? Math.round((totalApproved / totalRequired) * 100) : 100,
      attentionCount: urgentShifts.size + noStudioRows.length,
      timelineItems,
      roleReadiness,
      studioReadyCount: Math.max(0, active.length - noStudioRows.length),
      activeCount: active.length,
    }
  }, [brands, en, platforms, registrations, shifts, today, users])

  if (shifts.length === 0) return null

  const brandName = (id: string) => brands.find(b => b.id === id)?.name || id

  return (
    <section className="sd-summary" data-testid="shifts-v40-monitoring">
      <div className="sd-kpis">
        <div className="sd-kpi blue"><div className="sd-kpi-icon blue"><Calendar aria-hidden="true" /></div><div className="sd-kpi-text"><span>{en ? 'Total shifts' : 'Tổng ca'}</span><strong>{stats.totalCount}</strong><small>{stats.totalHours}h {en ? 'scheduled' : 'giờ lịch'}</small></div></div>
        <div className="sd-kpi red"><div className="sd-kpi-icon red"><Radio aria-hidden="true" /></div><div className="sd-kpi-text"><span>{en ? 'Live now' : 'Đang live'}</span><strong>{stats.liveCount}</strong><small>{en ? 'On-air in page' : 'Đang phát sóng'}</small></div></div>
        <div className="sd-kpi blue"><div className="sd-kpi-icon blue"><Clock aria-hidden="true" /></div><div className="sd-kpi-text"><span>{en ? 'Starting soon' : 'Sắp bắt đầu'}</span><strong>{stats.nearStartCount}</strong><small>{en ? 'Preparing / Today' : 'Chuẩn bị / Hôm nay'}</small></div></div>
        <div className="sd-kpi amber"><div className="sd-kpi-icon amber"><Users aria-hidden="true" /></div><div className="sd-kpi-text"><span>{en ? 'Understaffed' : 'Thiếu nhân sự'}</span><strong>{stats.gapRows.length}</strong><small>{stats.totalMissing} {en ? 'open slots' : 'vị trí thiếu'}</small></div></div>
        <div className="sd-kpi red"><div className="sd-kpi-icon red"><AlertTriangle aria-hidden="true" /></div><div className="sd-kpi-text"><span>{en ? 'Exceptions' : 'Ca bất thường'}</span><strong>{stats.pausedOrFlagged.length}</strong><small>{en ? 'Paused / Source alert' : 'Tạm dừng / Cảnh báo'}</small></div></div>
        <div className="sd-kpi green"><div className="sd-kpi-icon green"><CheckCircle2 aria-hidden="true" /></div><div className="sd-kpi-text"><span>{en ? 'Completed' : 'Hoàn thành'}</span><strong>{stats.completedCount}</strong><small>{stats.fillPct}% {en ? 'staffed' : 'đáp ứng định biên'}</small></div></div>
      </div>

      <div className="panel sd-attention">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-white">
          <button
            type="button"
            onClick={() => setExpanded(prev => !prev)}
            aria-expanded={expanded}
            data-testid="shifts-monitoring-toggle"
            className="flex min-w-0 items-center gap-2 text-left text-[12.5px] font-semibold text-[#0f172a] hover:text-[#2563eb]"
          >
            <Bell className="h-4 w-4 text-[#2563eb] shrink-0" />
            <span>{en ? 'Operations Alert Center & Timeline' : 'Trung tâm cảnh báo, Timeline & Định biên'}</span>
            <span className="rounded-full bg-[#fef3c7] px-2 py-0.5 text-[11px] font-semibold text-[#92400e] tnum">
              {stats.gapRows.length + stats.pausedOrFlagged.length} {en ? 'alerts' : 'mục chú ý'}
            </span>
            {expanded ? <ChevronUp className="h-4 w-4 text-[#64748b]" /> : <ChevronDown className="h-4 w-4 text-[#64748b]" />}
          </button>

          {expanded && (
            <div className="seg flex-wrap">
              {([
                { id: 'alerts', label: en ? 'Alert center' : 'Trung tâm cảnh báo' },
                { id: 'timeline', label: en ? 'Timeline' : 'Timeline ca trực' },
                { id: 'readiness', label: en ? 'Readiness' : 'Đáp ứng định biên' },
              ] as const).map(opt => (
                <button key={opt.id} type="button" aria-pressed={panelTab === opt.id} onClick={() => setPanelTab(opt.id)} className={panelTab === opt.id ? 'sb active' : 'sb'}>
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {expanded && (
          <div className="border-t border-[#e2e8f0] bg-[#f8fafc] p-3.5">
            {panelTab === 'alerts' && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <section className="zp bg-white space-y-2"><h3 className="text-[13px] font-bold text-[#0f172a]">{en ? 'Urgent / Exceptions' : 'Khẩn cấp / Bất thường'}</h3>
                  {stats.pausedOrFlagged.length === 0 ? (
                    <p className="text-[12px] text-[#64748b]">{en ? 'No urgent alerts on this page.' : 'Không có ca bất thường trong trang hiện tại.'}</p>
                  ) : (
                    <div className="space-y-1.5">
                      {stats.pausedOrFlagged.slice(0, 6).map(s => (
                        <button key={s.id} type="button" onClick={() => onSelectShift(s)} className="flex w-full items-center justify-between rounded-[6px] border border-red-200 bg-red-50/70 px-2.5 py-1.5 text-left text-[12px] hover:bg-red-100/70">
                          <span className="truncate font-semibold text-[#991b1b]">{brandName(s.brand_id)} · {s.title || s.id.slice(0, 8)}</span>
                          <span className="shrink-0 text-[11px] font-medium text-[#dc2626]">{s.date}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                <section className="zp bg-white space-y-2"><h3 className="text-[13px] font-bold text-[#0f172a]">{en ? 'Missing Staff' : 'Thiếu nhân sự'}</h3>
                  {stats.gapRows.length === 0 ? (
                    <p className="text-[12px] text-[#64748b]">{en ? 'All active shifts on this page are staffed.' : 'Tất cả ca trong trang đủ định biên.'}</p>
                  ) : (
                    <div className="space-y-1.5">
                      {stats.gapRows.slice(0, 6).map(({ shift, missing }) => (
                        <button key={shift.id} type="button" onClick={() => onSelectShift(shift)} className="flex w-full items-center justify-between rounded-[6px] border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-left text-[12px] hover:bg-amber-100/70">
                          <span className="truncate font-semibold text-[#92400e]">{brandName(shift.brand_id)} · {shift.start_time.slice(0, 5)}</span>
                          <span className="shrink-0 rounded bg-amber-200/80 px-1.5 py-0.5 text-[10.5px] font-bold text-[#78350f]">-{missing}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                <section className="zp bg-white space-y-2"><h3 className="text-[13px] font-bold text-[#0f172a]">{en ? 'Missing Studio Room' : 'Chưa gán Studio'}</h3>
                  {stats.noStudioRows.length === 0 ? (
                    <p className="text-[12px] text-[#64748b]">{en ? 'All shifts have a Studio assigned.' : 'Tất cả ca trong trang đã gán Studio.'}</p>
                  ) : (
                    <div className="space-y-1.5">
                      {stats.noStudioRows.slice(0, 6).map(s => (
                        <button key={s.id} type="button" onClick={() => onSelectShift(s)} className="flex w-full items-center justify-between rounded-[6px] border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-[12px] hover:bg-slate-100">
                          <span className="truncate font-medium text-[#334155]">{brandName(s.brand_id)} · {s.title || s.id.slice(0, 8)}</span>
                          <span className="shrink-0 text-[11px] text-[#64748b]">{s.date}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {panelTab === 'timeline' && (
              <V40OperationalTimeline
                title={en ? 'Shift Timeline' : 'Timeline ca trực'}
                items={stats.timelineItems}
                onSelectShift={onSelectShift}
              />
            )}

            {panelTab === 'readiness' && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                {stats.roleReadiness.map(item => (
                  <div key={item.role} className="rounded-[8px] border border-[#e2e8f0] bg-white p-3">
                    <div className="flex items-center justify-between text-[12px] font-semibold text-[#0f172a]">
                      <span className="uppercase">{item.role === 'host' ? 'Host' : item.role === 'support' ? 'Trợ live' : 'Kỹ thuật'}</span>
                      <span className="tnum text-[#2563eb]">{item.pct}% ({item.app}/{item.req})</span>
                    </div>
                    <div className="mt-2 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full rounded-full bg-[#2563eb]" style={{ width: `${item.pct}%` }} />
                    </div>
                  </div>
                ))}
                <div className="rounded-[8px] border border-[#e2e8f0] bg-white p-3">
                  <div className="flex items-center justify-between text-[12px] font-semibold text-[#0f172a]">
                    <span className="inline-flex items-center gap-1"><ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Studio</span>
                    <span className="tnum text-emerald-600">{stats.studioReadyCount}/{stats.activeCount}</span>
                  </div>
                  <div className="mt-2 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full rounded-full bg-emerald-600" style={{ width: `${stats.activeCount ? Math.round((stats.studioReadyCount / stats.activeCount) * 100) : 100}%` }} />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
