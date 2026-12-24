import type { CSSProperties } from 'react'
import { normalizeRoomName, type RoomCapacityMetric, type StudioRoomRecord, type StudioShiftSummary } from '@/lib/studio/v40StudioEngine'
import type { Occupancy } from './StudioTimeline'
import { StudioButton, StudioChip, StudioPanel, StudioTable } from './StudioPrimitives'
import { addDays, ict } from './useStudio'

const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 })
export const hours = (minutes: number) => `${number.format(minutes / 60)} h`
export const money = (vnd: number | null) => vnd === null ? '—' : `${number.format(vnd)} ₫`

export function StudioCapacityTable({ metrics, openRoom, full }: {
  metrics: RoomCapacityMetric[]; openRoom: (room: string) => void; full?: boolean
}) {
  return <StudioTable label="Công suất từng phòng"
    columns={['Studio', 'Số ca', 'Giờ lịch live', 'Giờ chiếm', 'Khả dụng', 'Sử dụng', 'Trùng', ...(full ? ['Setup / dọn', 'Giờ thực tế', 'Chi phí KH', 'GMV/giờ xác nhận'] : [])]}
    rows={metrics.map((metric) => ({
      id: metric.roomId,
      cells: [
        <StudioButton key="room" className="link" onClick={() => openRoom(metric.roomName)}>{metric.roomName}</StudioButton>,
        metric.shiftCount, hours(metric.liveMinutes), hours(metric.busyMinutes), hours(metric.availableMinutes),
        metric.utilizationPct === null ? '—' : <><span className="sv40-meter"><i style={{ width: `${Math.min(100, metric.utilizationPct)}%` }} /></span>{number.format(metric.utilizationPct)}%</>,
        metric.conflictCount ? <StudioChip tone="danger">{metric.conflictCount}</StudioChip> : 0,
        ...(full ? [hours(metric.setupCleanMinutes), metric.actualMinutes === null ? '—' : hours(metric.actualMinutes), money(metric.estimatedCostVnd), money(metric.gmvPerHourVnd)] : []),
      ],
    }))} />
}

export function StudioAnalytics({ from, to, horizon, setHorizon, intervals, shifts, forecast, rooms, metrics, brandName, platformName, openRoom, openDay }: {
  from: string; to: string; horizon: number; setHorizon: (days: number) => void; intervals: Occupancy[]
  shifts: StudioShiftSummary[]; forecast: StudioShiftSummary[]; rooms: StudioRoomRecord[]; metrics: RoomCapacityMetric[]
  brandName: (id: string | null) => string; platformName: (id: string) => string
  openRoom: (room: string) => void; openDay: (date: string) => void
}) {
  const first = Date.parse(ict(from))
  const last = Date.parse(ict(addDays(to, 1)))
  const days = Array.from({ length: (last - first) / 86_400_000 }, (_, index) => addDays(from, index))
  const roomKeys = new Set(rooms.map((room) => normalizeRoomName(room.name)))
  const demand = Array.from({ length: horizon }, (_, i) => {
    const day = addDays(to, i + 1)
    const start = Date.parse(ict(day))
    const end = start + 86_400_000
    const entries = forecast.filter((shift) => Date.parse(shift.start_at) < end && Date.parse(shift.end_at) > start)
    const points = entries.flatMap((shift) => [
      [Math.max(start, Date.parse(shift.start_at)), 1],
      [Math.min(end, Date.parse(shift.end_at)), -1],
    ]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
    let running = 0
    let peak = 0
    for (const [, delta] of points) { running += delta; peak = Math.max(peak, running) }
    return { day, count: entries.length, peak }
  })
  const max = Math.max(1, ...demand.map((row) => row.count))
  const groups = (by: (shift: StudioShiftSummary) => string) => {
    const grouped = new Map<string, StudioShiftSummary[]>()
    for (const shift of shifts) {
      const key = by(shift)
      const group = grouped.get(key) ?? []
      group.push(shift)
      grouped.set(key, group)
    }
    return [...grouped].map(([label, group]) => ({
      id: label,
      cells: [label, group.length, group.filter((item) => item.studio).length,
        hours(group.reduce((sum, item) => sum + (Date.parse(item.end_at) - Date.parse(item.start_at)) / 60_000, 0)),
        new Set(group.flatMap((item) => item.studio ? [item.studio] : [])).size],
    }))
  }

  return <>
    <StudioPanel title="Công suất từng phòng">
      <StudioCapacityTable metrics={metrics} openRoom={openRoom} full />
      <p className="sv40-help">Thời gian chiếm phòng được tính theo hợp các khoảng. GMV chỉ lấy từ báo cáo đã xác nhận.</p>
    </StudioPanel>
    <StudioPanel title="Mật độ sử dụng phòng theo giờ ICT">
      {rooms.length > 0 ? <div className="sv40-heat-scroll" tabIndex={0} role="region" aria-label="Ma trận công suất theo giờ">
        <div className="sv40-heat"><b>Ngày</b>{Array.from({ length: 24 }, (_, hour) => <b key={hour}>{String(hour).padStart(2, '0')}</b>)}
          {days.flatMap((day) => [<b key={day}>{day.slice(5)}</b>, ...Array.from({ length: 24 }, (_, hour) => {
            const start = Date.parse(ict(day)) + hour * 3_600_000
            const count = new Set(intervals.filter((item) => roomKeys.has(item.roomNorm) && item.startMs < start + 3_600_000 && item.endMs > start).map((item) => item.roomNorm)).size
            return <button type="button" key={`${day}-${hour}`} style={{ '--heat': count / rooms.length } as CSSProperties}
              data-dense={count > rooms.length / 2} aria-label={`${day} ${hour}:00 · ${count} phòng có lịch`} onClick={() => openDay(day)}>{count || '·'}</button>
          })])}
        </div>
      </div> : <div className="sv40-empty">Không có phòng phù hợp</div>}
    </StudioPanel>
    <StudioPanel title="Nhu cầu phòng theo lịch sắp tới" actions={[7, 14, 30].map((days) =>
      <StudioButton key={days} className={days === horizon ? 'on' : ''} aria-pressed={days === horizon} onClick={() => setHorizon(days)}>{days} ngày</StudioButton>)}>
      {forecast.length > 0 ? <div className="sv40-chart" aria-label="Số ca và số ca đồng thời cao nhất mỗi ngày">
        {demand.map((entry) => <div key={entry.day}><span>{entry.day}</span>
          <meter min={0} max={max} value={entry.count} aria-label={`${entry.day}: ${entry.count} ca`} />
          <span>{entry.count} ca · đỉnh {entry.peak}</span></div>)}
      </div> : <div className="sv40-empty">Chưa có ca đã lên lịch trong kỳ dự báo</div>}
    </StudioPanel>
    <StudioPanel title="Phân bổ theo thương hiệu và nền tảng">
      <StudioTable label="Phân bổ theo thương hiệu" columns={['Thương hiệu', 'Ca', 'Đã gán', 'Giờ lịch', 'Phòng']} rows={groups((shift) => brandName(shift.brand_id))} />
      <StudioTable label="Phân bổ theo nền tảng" columns={['Nền tảng', 'Ca', 'Đã gán', 'Giờ lịch', 'Phòng']} rows={groups((shift) => platformName(shift.platform_id))} />
    </StudioPanel>
  </>
}
