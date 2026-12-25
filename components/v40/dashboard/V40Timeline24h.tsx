'use client'

import Image from 'next/image'
import * as React from 'react'
import type { Shift } from '@/lib/types/database.types'
import {
  brandPaletteFor,
  parseTimeMinutes,
  shiftBadgeClass,
  shiftStatusText,
  type V40TimelineShift,
} from '@/lib/dashboard/dashboardMetrics'
import { V40AdaMark } from '@/components/v40/V40Icons'

export type TimelineAxis = 'brand' | 'person' | 'studio' | 'platform'

const HOURS = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]

export function V40BrandMark({
  name,
  logoUrl,
  color,
}: {
  name: string
  logoUrl?: string | null
  color?: string | null
}) {
  const pal = brandPaletteFor(name, color)
  const isAda = name.trim().toUpperCase() === 'ADA'
  return (
    <span
      className="brand-mark brand-initial mini"
      style={{ ['--brand-ink' as string]: pal.ink, ['--brand-bg' as string]: pal.bg }}
      aria-hidden="true"
      title={name}
      data-brand={name}
    >
      {logoUrl ? (
        <Image src={logoUrl} alt={name} width={17} height={17} unoptimized style={{ width: '100%', height: '100%', borderRadius: 'inherit', objectFit: 'cover' }} />
      ) : isAda ? (
        <V40AdaMark style={{ width: 16, height: 16 }} />
      ) : (
        <span>{pal.initials}</span>
      )}
    </span>
  )
}

export function V40Timeline24h({
  items,
  mode,
  ictMinutesNow,
  ictTimeLabel,
  language,
  onSelectShift,
}: {
  items: V40TimelineShift[]
  mode: 'timeline' | 'list'
  ictMinutesNow: number
  ictTimeLabel: string
  language: 'vi' | 'en'
  onSelectShift: (shift: Shift) => void
}) {
  const [axis, setAxis] = React.useState<TimelineAxis>('brand')

  const groups = React.useMemo(() => {
    const map = new Map<
      string,
      {
        key: string
        label: string
        logoUrl?: string | null
        color?: string | null
        items: V40TimelineShift[]
      }
    >()

    for (const item of items) {
      if (axis === 'person') {
        const names = item.staffNames.length ? item.staffNames : [language === 'vi' ? 'Chưa phân công' : 'Unassigned']
        for (const n of names) {
          const cur = map.get(n) ?? { key: n, label: n, items: [] }
          cur.items.push(item)
          map.set(n, cur)
        }
      } else if (axis === 'studio') {
        const k = item.studioName
        const cur = map.get(k) ?? { key: k, label: k, items: [] }
        cur.items.push(item)
        map.set(k, cur)
      } else if (axis === 'platform') {
        const k = item.platformName
        const cur = map.get(k) ?? { key: k, label: k, items: [] }
        cur.items.push(item)
        map.set(k, cur)
      } else {
        const k = item.brandId || item.brandName
        const cur = map.get(k) ?? {
          key: k,
          label: item.brandName,
          logoUrl: item.brandLogoUrl,
          color: item.brandColor,
          items: [],
        }
        cur.items.push(item)
        map.set(k, cur)
      }
    }

    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, 'vi'))
  }, [items, axis, language])

  if (mode === 'list') {
    if (items.length === 0) {
      return (
        <div className="v40-empty-row">
          {language === 'vi' ? 'Không có ca vận hành nào trong ngày này.' : 'No operational shifts scheduled for this date.'}
        </div>
      )
    }
    return (
      <div className="oc-scroll">
        <table className="oc-table">
          <thead>
            <tr>
              <th>{language === 'vi' ? 'Khung giờ' : 'Time'}</th>
              <th>{language === 'vi' ? 'Thương hiệu' : 'Brand'}</th>
              <th>{language === 'vi' ? 'Nền tảng' : 'Platform'}</th>
              <th>{language === 'vi' ? 'Studio' : 'Studio'}</th>
              <th>{language === 'vi' ? 'Trạng thái' : 'Status'}</th>
              <th>{language === 'vi' ? 'Sẵn sàng' : 'Readiness'}</th>
            </tr>
          </thead>
          <tbody>
            {items
              .slice()
              .sort((a, b) => a.shift.start_time.localeCompare(b.shift.start_time))
              .map(ti => (
                <tr key={ti.shift.id}>
                  <td>
                    <button
                      type="button"
                      className="name x-name"
                      onClick={() => onSelectShift(ti.shift)}
                    >
                      {ti.shift.start_time.slice(0, 5)} – {ti.shift.end_time.slice(0, 5)}
                    </button>
                  </td>
                  <td>{ti.brandName}</td>
                  <td>{ti.platformName}</td>
                  <td>{ti.studioName}</td>
                  <td>
                    <span className={shiftBadgeClass(ti.shift.status, ti.isWaitingStart)}>
                      <i />
                      {ti.isWaitingStart
                        ? language === 'vi' ? 'Đến giờ · Chưa bắt đầu' : 'Due · Not started'
                        : shiftStatusText(ti.shift.status, language)}
                    </span>
                  </td>
                  <td>{ti.readinessPct}%</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    )
  }

  const axisHeading =
    axis === 'brand'
      ? language === 'vi' ? 'Thương hiệu' : 'Brand'
      : axis === 'person'
        ? language === 'vi' ? 'Nhân sự' : 'Staff'
        : axis === 'studio'
          ? 'Studio'
          : language === 'vi' ? 'Nền tảng' : 'Platform'

  const nowLeftPct = Math.max(0, Math.min(100, (ictMinutesNow / 1440) * 100))

  return (
    <div className="sd8-visual">
      <div className="sd8-visual-head">
        <div className="group" role="group" aria-label={language === 'vi' ? 'Chiều timeline' : 'Timeline axis'}>
          {(
            [
              ['brand', language === 'vi' ? 'Thương hiệu' : 'Brand'],
              ['person', language === 'vi' ? 'Nhân sự' : 'Staff'],
              ['studio', 'Studio'],
              ['platform', language === 'vi' ? 'Nền tảng' : 'Platform'],
            ] as Array<[TimelineAxis, string]>
          ).map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              aria-pressed={axis === val}
              onClick={() => setAxis(val)}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="sd8-viz-legend">
          <span><i className="sd-color-planned" />{language === 'vi' ? 'Đã lên lịch' : 'Scheduled'}</span>
          <span><i className="sd-color-preparing" />{language === 'vi' ? 'Sắp bắt đầu' : 'Starting soon'}</span>
          <span><i className="sd-color-live" />{language === 'vi' ? 'Đang live' : 'Live'}</span>
          <span><i className="sd-color-paused" />{language === 'vi' ? 'Gián đoạn' : 'Paused'}</span>
          <span><i className="sd-color-done" />{language === 'vi' ? 'Hoàn thành' : 'Completed'}</span>
          <span><i className="sd-color-waiting" />{language === 'vi' ? 'Đến giờ · Chưa bắt đầu' : 'Due · Not started'}</span>
          <span><i className="sd8-gap-dot" />{language === 'vi' ? 'Thiếu người' : 'Understaffed'}</span>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="v40-empty-row">
          {language === 'vi' ? 'Không có ca vận hành nào trong ngày này.' : 'No operational shifts scheduled for this date.'}
        </div>
      ) : (
        <div className="sd8-timeline-scroll">
          <div className="sd8-timeline">
            <div className="sd8-tl-row sd8-tl-head">
              <b>{axisHeading}</b>
              <div className="sd8-tl-axis">
                {HOURS.map(h => (
                  <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
                    {String(h).padStart(2, '0')}:00
                  </span>
                ))}
              </div>
            </div>

            {groups.map(group => {
              const gapCount = group.items.filter(i => i.isUnderstaffed).length
              // Lane assignment so overlapping events stack cleanly
              const sorted = group.items.slice().sort((a, b) => a.shift.start_time.localeCompare(b.shift.start_time))
              const laneEnds: number[] = []
              const positioned = sorted.map(item => {
                const startM = parseTimeMinutes(item.shift.start_time)
                let endM = parseTimeMinutes(item.shift.end_time)
                if (endM <= startM) endM = Math.min(1440, startM + 120)
                let lane = laneEnds.findIndex(end => end <= startM)
                if (lane === -1) {
                  lane = laneEnds.length
                  laneEnds.push(endM)
                } else {
                  laneEnds[lane] = endM
                }
                const leftPct = Math.max(0, Math.min(97, (startM / 1440) * 100))
                const widthPct = Math.max(3.5, Math.min(100 - leftPct, ((endM - startM) / 1440) * 100))
                return { item, lane, leftPct, widthPct }
              })
              const trackHeight = Math.max(44, laneEnds.length * 38 + 6)

              return (
                <div key={group.key} className="sd8-tl-row">
                  <div className="sd8-tl-brand">
                    <V40BrandMark name={group.label} logoUrl={group.logoUrl} color={group.color} />
                    <div>
                      <b title={group.label}>{group.label}</b>
                      <small className={gapCount > 0 ? 'sd8-gap-text' : 'hint'}>
                        {language === 'vi'
                          ? `${group.items.length} ca · ${gapCount} thiếu`
                          : `${group.items.length} shifts · ${gapCount} short`}
                      </small>
                    </div>
                  </div>
                  <div className="sd8-tl-track" style={{ height: `${trackHeight}px` }}>
                    {positioned.map(({ item, lane, leftPct, widthPct }) => {
                      const timeStr = `${item.shift.start_time.slice(0, 5)}–${item.shift.end_time.slice(0, 5)}`
                      const statusStr = shiftStatusText(item.shift.status, language)
                      const label = `${item.brandName} · ${item.platformName} · ${timeStr} · ${statusStr}`
                      return (
                        <button
                          key={item.shift.id}
                          type="button"
                          className={`sd8-tl-event ${item.toneClass}${item.isUnderstaffed ? ' sd8-event-gap' : ''}`}
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            top: `${5 + lane * 38}px`,
                          }}
                          title={label}
                          aria-label={label}
                          onClick={() => onSelectShift(item.shift)}
                        >
                          <b>{timeStr}</b>
                          <small>
                            {item.platformName}
                            {item.isUnderstaffed ? (language === 'vi' ? ' · Thiếu người' : ' · Short') : ''}
                          </small>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}

            <div className="sd8-now-overlay">
              <div className="sd8-now-marker" style={{ left: `${nowLeftPct}%` }}>
                <span>{ictTimeLabel}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="sd8-viz-foot">
        {language === 'vi'
          ? 'Thanh thể hiện giờ lịch, màu thể hiện phiên ghi nhận. Khoảng trống và trùng giờ tính trong bộ lọc.'
          : 'Bars show scheduled time; colors indicate recorded session status within active filters.'}
      </div>
    </div>
  )
}
