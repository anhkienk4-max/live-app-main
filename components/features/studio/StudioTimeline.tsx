import { useState, type CSSProperties } from 'react'
import { isShiftRoomEditable, normalizeRoomName, type computeOccupancyIntervals, type StudioRoomRecord, type StudioShiftSummary } from '@/lib/studio/v40StudioEngine'
import { addDays, ict, localInput } from './useStudio'
import { StudioButton, StudioChip, StudioPanel } from './StudioPrimitives'

export type Occupancy = ReturnType<typeof computeOccupancyIntervals>[number]

const zoomLevels = [50, 100, 150, 200] as const
const labelTones = [['Lịch', 'blue'], ['Đang live', 'red'], ['Hoàn thành', 'green'], ['Trùng giờ', 'danger'], ['Đặt chỗ', 'purple'], ['Bảo trì', 'amber']]

export function StudioTimeline({ from, to, now, rooms, intervals, conflictKeys, waiting, compact, dateMode, onMode, onDetail, onShift, onAssign, onBulk, review }: {
  from: string; to: string; now: number; rooms: (StudioRoomRecord | { id: string; name: string; ready: boolean })[]; intervals: Occupancy[]
  conflictKeys: Set<string>; waiting: StudioShiftSummary[]; compact?: boolean
  dateMode: 'day' | 'week' | 'range'; onMode: (mode: 'day' | 'week' | 'range') => void
  onDetail: (item: Occupancy) => void; onShift: (shift: StudioShiftSummary) => void
  onAssign: (id: string, room: string | null) => void; onBulk: () => void; review: React.ReactNode
}) {
  const [zoom, setZoom] = useState<(typeof zoomLevels)[number]>(compact ? 150 : 100)
  const [drag, setDrag] = useState<string | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const start = Date.parse(ict(from))
  const end = Date.parse(ict(addDays(to, 1)))
  const span = end - start
  const days = Array.from({ length: span / 86_400_000 }, (_, i) => addDays(from, i))
  const hour = [24, 44, 60, 90][zoomLevels.indexOf(zoom)]
  const width = days.length * 24 * hour
  const drop = (key: string, room: string | null) => ({
    onDragOver: (event: React.DragEvent) => { if (drag) { event.preventDefault(); setTarget(key) } },
    onDragLeave: (event: React.DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget(null) },
    onDrop: (event: React.DragEvent) => {
      event.preventDefault()
      if (drag) onAssign(drag, room)
      setDrag(null)
      setTarget(null)
    },
  })
  const draggable = (shift?: StudioShiftSummary) => ({
    draggable: Boolean(shift && isShiftRoomEditable(shift)),
    onDragStart: (event: React.DragEvent) => {
      if (!shift || !isShiftRoomEditable(shift)) return
      event.dataTransfer.setData('text/plain', shift.id)
      event.dataTransfer.effectAllowed = 'move'
      setDrag(shift.id)
    },
    onDragEnd: () => { setDrag(null); setTarget(null) },
  })

  return <StudioPanel title="Timeline theo phòng" actions={review}>
    <div className="sv40-tools">
      <div className="sv40-actions">
        {([['day', 'Ngày'], ['week', 'Tuần'], ['range', 'Khoảng chọn']] as const).map(([mode, label]) =>
          <StudioButton key={mode} className={dateMode === mode ? 'pri' : ''} aria-pressed={dateMode === mode} onClick={() => onMode(mode)}>{label}</StudioButton>)}
        {compact ? <select aria-label="Thu phóng" data-testid="studio-timeline-zoom-controls" value={zoom} onChange={e=>setZoom(Number(e.target.value) as typeof zoom)}>
          {zoomLevels.map((level,i)=><option key={level} value={level}>{['Gọn','Vừa','Chi tiết','Rộng'][i]}</option>)}
        </select> : <div className="sv40-actions" data-testid="studio-timeline-zoom-controls" role="group" aria-label="Thu phóng">
          {zoomLevels.map((level, i) => <StudioButton key={level} data-testid={`studio-timeline-zoom-${level}`}
            className={level === zoom ? 'on' : ''} aria-pressed={level === zoom} onClick={() => setZoom(level)}>
            {['Gọn', 'Vừa', 'Chi tiết', 'Rộng'][i]}
          </StudioButton>)}
        </div>}
      </div>
      <div className="sv40-legend">{labelTones.map(([label, tone]) => <StudioChip key={label} tone={tone}>{label}</StudioChip>)}</div>
    </div>
    {rooms.length ? <div className="sv40-time-scroll" role="region" aria-label="Timeline sử dụng phòng theo giờ ICT" tabIndex={0}>
      <div className="sv40-timeline" style={{ width: `calc(var(--st40-label) + ${width}px)` }}>
        <div className="sv40-lane sv40-head"><div className="sv40-lane-info">Studio</div>
          <div className="sv40-axis">{days.map((day) => <div key={day} className="sv40-day-head" style={{ width: 24 * hour }}>
            <b>{new Intl.DateTimeFormat('vi-VN',{weekday:'short',day:'2-digit',month:'2-digit',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(ict(day)))}</b><div>{Array.from({ length: 24 }, (_, h) => <span key={h} style={{ width: hour }}>{(hour >= 60 || h % 2 === 0) && `${String(h).padStart(2, '0')}:00`}</span>)}</div>
          </div>)}</div>
        </div>
        {rooms.map((room) => {
          const items = intervals.filter((item) => item.roomNorm === normalizeRoomName(room.name) && item.startMs < end && item.endMs > start).sort((a, b) => a.startMs - b.startMs)
          const lanes: number[] = []
          const bars = items.map((item) => {
            let lane = lanes.findIndex((value) => value <= item.startMs)
            if (lane < 0) lane = lanes.length
            lanes[lane] = item.endMs
            const label = `${localInput(new Date(item.rawStartMs).toISOString()).slice(11)}–${localInput(new Date(item.rawEndMs).toISOString()).slice(11)}`
            const tone = conflictKeys.has(item.key) ? 'bad' : item.kind === 'maintenance' || item.kind === 'blocked' ? 'maintenance'
              : !item.shift ? 'booking' : ['live', 'paused'].includes(item.shift.status) ? 'live' : item.shift.status === 'completed' ? 'done' : 'planned'
            return <button type="button" key={item.key} className={`sv40-bar ${tone}`} {...draggable(item.shift)}
              style={{ top: lane * 38 + 5, left: `${(Math.max(start, item.startMs) - start) / span * 100}%`, width: `${(Math.min(end, item.endMs) - Math.max(start, item.startMs)) / span * 100}%` }}
              title={`${item.label} · ${label}${tone === 'bad' ? ' · Xung đột' : ''}`} onClick={() => onDetail(item)}>
              <b>{item.label}</b><small>{label}{item.shift?.registration_locked ? ' · Khóa' : ''}</small>
            </button>
          })
          return <div className="sv40-lane" key={room.id} style={{ minHeight: Math.max(48, lanes.length * 38 + 10) }}>
            <div className="sv40-lane-info"><b>{room.name}</b><small>{items.length} lịch · {room.ready ? 'Khả dụng' : 'Ngưng sử dụng'}</small></div>
            <div className={`sv40-track ${target === room.id ? 'sv40-drop-active' : ''}`} style={{ width, '--hour': `${hour}px` } as CSSProperties}
              data-testid={`studio-timeline-lane-${room.id}`} {...(room.ready && !room.id.startsWith('unlisted:') ? drop(room.id, room.name) : {})}>
              {bars.length ? bars : <span className="sv40-free">Trống</span>}
            </div>
          </div>
        })}
        {now >= start && now < end && <div className="sv40-now" data-testid="studio-timeline-now-line" style={{ left: `calc(var(--st40-label) + ${(now - start) / span * width}px)` }}>
          <span>{localInput(new Date(now).toISOString()).slice(11)}</span>
        </div>}
      </div>
    </div> : <div className="sv40-empty">Không có phòng phù hợp</div>}
    <p className="sv40-help">Kéo ca chưa bắt đầu sang phòng khác hoặc mở chi tiết ca để chọn phòng. Thay đổi được đưa vào bản nháp.</p>
    {!compact && <div className={`sv40-wait ${target === 'waiting' ? 'sv40-drop-active' : ''}`} data-testid="studio-timeline-unassign-drop" {...drop('waiting', null)}>
      <div className="sv40-actions"><b>Chưa có phòng · {waiting.length}</b><StudioButton onClick={onBulk}>Mở bảng phân bổ</StudioButton></div>
      <div className="sv40-wait-items">{waiting.length ? waiting.map((shift) => <button type="button" key={shift.id} className="sv40-wait-card" {...draggable(shift)} onClick={() => onShift(shift)}>
        <b>{shift.title || shift.id}</b><small>{shift.date} · {shift.start_time.slice(0, 5)}–{shift.end_time.slice(0, 5)}</small>
      </button>) : <span className="hint">Không có ca chưa phân phòng trong kỳ.</span>}</div>
    </div>}
  </StudioPanel>
}
