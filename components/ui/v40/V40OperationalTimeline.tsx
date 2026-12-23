'use client'

import * as React from 'react'
import { BrandLogo } from '@/components/features/brands/BrandLogo'
import { cn } from '@/lib/utils'
import type { Brand, Platform, Shift, User } from '@/lib/types/database.types'

export type TimelineGrouping = 'brand' | 'staff' | 'studio' | 'platform'

export interface V40TimelineShiftItem {
  shift: Shift
  brandName: string
  brandLogoUrl?: string
  brandColor?: string
  platformName: string
  studioName: string
  staffNames: string[]
  isUnderstaffed: boolean
  readinessPct?: number | null
}

function parseMinute(timeStr?: string): number {
  if (!timeStr) return 0
  const [h, m] = timeStr.split(':').map(Number)
  if (!Number.isFinite(h)) return 0
  return Math.max(0, Math.min(1440, h * 60 + (Number.isFinite(m) ? m : 0)))
}

function statusChipStyle(status: string, isUnderstaffed: boolean): { bg: string; label: string; dot: string } {
  if (isUnderstaffed && status !== 'cancelled' && status !== 'completed') {
    return { bg: 'bg-[#fff7ed] border-[#fed7aa] text-[#9a3412]', label: 'Thiếu người', dot: 'bg-[#ea580c]' }
  }
  switch (status) {
    case 'live':
      return { bg: 'bg-[#ffe4e6] border-[#fecdd3] text-[#be123c]', label: 'Đang live', dot: 'bg-[#e11d48]' }
    case 'preparing':
      return { bg: 'bg-[#fef3c7] border-[#fde68a] text-[#b45309]', label: 'Sắp bắt đầu', dot: 'bg-[#d97706]' }
    case 'paused':
      return { bg: 'bg-[#ffedd5] border-[#fed7aa] text-[#c2410c]', label: 'Gián đoạn', dot: 'bg-[#f97316]' }
    case 'completed':
      return { bg: 'bg-[#dcfce7] border-[#bbf7d0] text-[#166534]', label: 'Hoàn thành', dot: 'bg-[#16a34a]' }
    case 'cancelled':
      return { bg: 'bg-slate-100 border-slate-200 text-slate-500 line-through', label: 'Đã hủy', dot: 'bg-slate-400' }
    default:
      return { bg: 'bg-[#eff6ff] border-[#bfdbfe] text-[#1d4ed8]', label: 'Đã lên lịch', dot: 'bg-[#2563eb]' }
  }
}

export function getIctNowMinute(): { minute: number; label: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date())
  const h = Number(parts.find(p => p.type === 'hour')?.value ?? '0')
  const m = Number(parts.find(p => p.type === 'minute')?.value ?? '0')
  return {
    minute: h * 60 + m,
    label: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
  }
}

export function V40OperationalTimeline({
  title,
  items,
  onSelectShift,
  emptyLabel = 'Không có ca trong khoảng thời gian đã chọn.',
  defaultGrouping = 'brand',
  allowGrouping = true,
  className,
}: {
  title: React.ReactNode
  items: V40TimelineShiftItem[]
  onSelectShift?: (shift: Shift) => void
  emptyLabel?: string
  defaultGrouping?: TimelineGrouping
  allowGrouping?: boolean
  className?: string
}) {
  const [viewMode, setViewMode] = React.useState<'timeline' | 'list'>('timeline')
  const [grouping, setGrouping] = React.useState<TimelineGrouping>(defaultGrouping)
  const [ictNow, setIctNow] = React.useState<{ minute: number; label: string }>(() => getIctNowMinute())

  React.useEffect(() => {
    const id = window.setInterval(() => setIctNow(getIctNowMinute()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  const rows = React.useMemo(() => {
    const map = new Map<string, { id: string; label: string; brandLogoUrl?: string; brandColor?: string; shifts: V40TimelineShiftItem[] }>()
    for (const item of items) {
      const keys = grouping === 'brand'
        ? [{ id: item.shift.brand_id || item.brandName, label: item.brandName, brandLogoUrl: item.brandLogoUrl, brandColor: item.brandColor }]
        : grouping === 'platform'
        ? [{ id: item.shift.platform_id || item.platformName, label: item.platformName }]
        : grouping === 'studio'
        ? [{ id: item.studioName || 'Chưa gán phòng', label: item.studioName || 'Chưa gán phòng' }]
        : (item.staffNames.length > 0 ? item.staffNames : ['Chưa phân công']).map(n => ({ id: n, label: n }))

      for (const k of keys) {
        const existing = map.get(k.id) ?? { ...k, shifts: [] }
        existing.shifts.push(item)
        map.set(k.id, existing)
      }
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi'))
  }, [items, grouping])

  const hours = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]
  const nowPct = Math.min(100, Math.max(0, (ictNow.minute / 1440) * 100))

  return (
    <section className={cn('v40-card overflow-hidden', className)}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-[14px] font-bold text-[#0f172a] truncate">{title}</h2>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-[#475569] tnum">
            {items.length} ca
          </span>
        </div>
        <div className="seg">
          {([
            { id: 'timeline', label: 'Timeline' },
            { id: 'list', label: 'Danh sách' },
          ] as const).map(opt => (
            <button key={opt.id} type="button" aria-pressed={viewMode === opt.id} data-testid={`timeline-view-${opt.id}`} onClick={() => setViewMode(opt.id)} className={viewMode === opt.id ? 'sb active' : 'sb'}>
              {opt.label}
            </button>
          ))}
        </div>
      </header>

      <div className="border-b border-[#e2e8f0] bg-[#fbfdff] px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        {allowGrouping ? (
          <div className="seg flex-wrap">
            {([
              { id: 'brand', label: 'Thương hiệu' },
              { id: 'staff', label: 'Nhân sự' },
              { id: 'studio', label: 'Studio' },
              { id: 'platform', label: 'Nền tảng' },
            ] as const).map(opt => (
              <button key={opt.id} type="button" aria-pressed={grouping === opt.id} data-testid={`timeline-group-${opt.id}`} onClick={() => setGrouping(opt.id)} className={grouping === opt.id ? 'sb active' : 'sb'}>
                {opt.label}
              </button>
            ))}
          </div>
        ) : <span />}

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#475569]">
          <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-[#2563eb]" />Đã lên lịch</span>
          <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-[#d97706]" />Sắp bắt đầu</span>
          <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-[#e11d48]" />Đang live</span>
          <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-[#16a34a]" />Hoàn thành</span>
          <span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-[#ea580c]" />Thiếu người</span>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="p-8 text-center text-[13px] text-[#64748b]">{emptyLabel}</div>
      ) : viewMode === 'list' ? (
        <div className="v40-table-scroll max-h-[360px]">
          <table className="v40-table w-full text-left text-[12.5px]">
            <thead className="border-b border-[#e2e8f0] text-[11.5px] font-semibold text-[#475569]">
              <tr>
                <th className="px-3 py-2">Ca / Thương hiệu</th>
                <th className="px-3 py-2">Khung giờ</th>
                <th className="px-3 py-2">Nền tảng · Studio</th>
                <th className="px-3 py-2">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9]">
              {items.slice(0, 40).map((item) => {
                const st = statusChipStyle(item.shift.status, item.isUnderstaffed)
                return (
                  <tr
                    key={item.shift.id}
                    onClick={() => onSelectShift?.(item.shift)}
                    className="cursor-pointer hover:bg-[#f8fafc]"
                  >
                    <td className="px-3 py-2 font-semibold text-[#0f172a]">
                      <div className="flex items-center gap-2">
                        <BrandLogo brandId={item.shift.brand_id || item.brandName} brandName={item.brandName} logoUrl={item.brandLogoUrl} size={22} />
                        <span className="truncate max-w-[180px]">{item.brandName}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2 tnum whitespace-nowrap text-[#334155]">
                      {item.shift.date} · {item.shift.start_time.slice(0, 5)}–{item.shift.end_time.slice(0, 5)}
                    </td>
                    <td className="px-3 py-2 text-[#475569]">
                      {item.platformName}{item.studioName ? ` · ${item.studioName}` : ''}
                    </td>
                    <td className="px-3 py-2">
                      <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold', st.bg)}>
                        <span className={cn('h-1.5 w-1.5 rounded-full', st.dot)} />
                        {st.label}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto [scrollbar-width:thin]">
          <div className="min-w-[820px]">
            {/* Hour Header */}
            <div className="grid grid-cols-[165px_minmax(0,1fr)] border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold text-[#64748b] tnum">
              <div className="sticky left-0 z-10 border-r border-[#e2e8f0] bg-[#f8fafc] px-3 py-2">
                {grouping === 'brand' ? 'Thương hiệu' : grouping === 'staff' ? 'Nhân sự' : grouping === 'studio' ? 'Studio' : 'Nền tảng'}
              </div>
              <div className="relative flex items-center justify-between px-2 py-2">
                {hours.map(h => (
                  <span key={h} className="w-8 text-center">{String(h).padStart(2, '0')}:00</span>
                ))}
                <span
                  style={{ left: `${nowPct}%` }}
                  className="absolute -bottom-0.5 z-20 -translate-x-1/2 rounded bg-[#dc2626] px-1 py-0.2 text-[10px] font-bold text-white shadow-xs"
                >
                  {ictNow.label}
                </span>
              </div>
            </div>

            {/* Rows */}
            <div className="max-h-[340px] divide-y divide-[#f1f5f9] overflow-y-auto [scrollbar-width:thin]">
              {rows.map(row => {
                const shortageCount = row.shifts.filter(s => s.isUnderstaffed).length
                return (
                  <div key={row.id} className="grid grid-cols-[165px_minmax(0,1fr)] items-stretch bg-white hover:bg-[#fafcff]">
                    <div className="sticky left-0 z-10 flex items-center gap-2 border-r border-[#e2e8f0] bg-inherit px-3 py-2">
                      {grouping === 'brand' && (
                        <BrandLogo brandId={row.id} brandName={row.label} logoUrl={row.brandLogoUrl} size={22} />
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-[12.5px] font-semibold text-[#0f172a]">{row.label}</div>
                        <div className="text-[10.5px] text-[#64748b] tnum">
                          {row.shifts.length} ca{shortageCount > 0 ? ` · ${shortageCount} thiếu` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="relative min-h-[44px] py-1.5">
                      {/* Grid guidelines */}
                      <div className="pointer-events-none absolute inset-0 grid grid-cols-12">
                        {Array.from({ length: 12 }).map((_, idx) => (
                          <div key={idx} className="border-r border-dashed border-slate-100 last:border-r-0" />
                        ))}
                      </div>
                      {/* Red ICT Now Line */}
                      <div
                        style={{ left: `${nowPct}%` }}
                        className="pointer-events-none absolute inset-y-0 z-10 w-[1.5px] bg-[#dc2626]/70"
                      />
                      {/* Shift bars */}
                      {row.shifts.map((item) => {
                        const startMin = parseMinute(item.shift.start_time)
                        let endMin = parseMinute(item.shift.end_time)
                        if (endMin <= startMin) endMin = 1440
                        const leftPct = (startMin / 1440) * 100
                        const widthPct = Math.max(4.5, ((endMin - startMin) / 1440) * 100)
                        const st = statusChipStyle(item.shift.status, item.isUnderstaffed)
                        return (
                          <button
                            key={item.shift.id}
                            type="button"
                            onClick={() => onSelectShift?.(item.shift)}
                            style={{ left: `${leftPct}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                            title={`${item.brandName} · ${item.shift.start_time.slice(0, 5)}–${item.shift.end_time.slice(0, 5)} · ${item.platformName}`}
                            className={cn(
                              'relative z-10 mx-0.5 mb-0.5 block overflow-hidden rounded-[5px] border px-1.5 py-0.5 text-left transition-shadow hover:z-20 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600',
                              st.bg
                            )}
                          >
                            <div className="truncate text-[11px] font-bold leading-tight tnum">
                              {item.shift.start_time.slice(0, 5)}–{item.shift.end_time.slice(0, 5)}
                            </div>
                            <div className="truncate text-[10px] opacity-90">
                              {item.platformName}{item.isUnderstaffed ? ' · Thiếu người' : ''}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
