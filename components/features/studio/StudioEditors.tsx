import { useState, type FormEvent } from 'react'
import {
  computeOccupancyIntervals, fitsRoomOpeningHours, isShiftRoomEditable, normalizeRoomName,
  type StudioBookingRecord, type StudioRoomRecord, type StudioShiftSummary,
} from '@/lib/studio/v40StudioEngine'
import { studioCommandSchema, STUDIO_BOOKING_KINDS, type StudioBookingKind, type StudioCommand } from '@/lib/studio/v40StudioSchemas'
import { StudioButton, StudioDialog } from './StudioPrimitives'
import { localInput, type StudioData } from './useStudio'

export const bookingLabels: Record<StudioBookingKind, string> = {
  live: 'Livestream', production: 'Quay video', livecut: 'Livecut', prep: 'Chuẩn bị',
  training: 'Đào tạo', maintenance: 'Bảo trì phòng', blocked: 'Khóa phòng',
}

type EditorProps = {
  data: StudioData
  isAdmin: boolean
  close: () => void
  busy: boolean
  run: (command: StudioCommand, message: string) => Promise<boolean>
}

export function StudioBookingEditor({ data, isAdmin, close, busy, run, booking, kind, date, roomId, draft }: EditorProps & {
  booking?: StudioBookingRecord; kind?: StudioBookingKind; date: string; roomId?: string; draft: Map<string, string | null>
}) {
  const [selectedRoom, setRoom] = useState(booking?.room_id ?? roomId ?? '')
  const [selectedKind, setKind] = useState(booking?.kind ?? kind ?? 'production')
  const [linked, setLinked] = useState(booking?.shift_id ?? '')
  const [start, setStart] = useState(booking ? localInput(booking.start_at) : `${date}T09:00`)
  const [end, setEnd] = useState(booking ? localInput(booking.end_at) : `${date}T10:00`)
  const [error, setError] = useState('')
  const [availability, setAvailability] = useState('')
  const room = data.rooms.find(({ id }) => id === selectedRoom)
  const shift = data.shifts.find(({ id }) => id === linked)
  const offline = selectedKind === 'maintenance' || selectedKind === 'blocked'
  const [brand, setBrand] = useState(booking?.brand_id ?? '')
  const selectableShifts = data.shifts.filter((item) => item.status !== 'cancelled')

  function checkBooking() {
    const a = Date.parse(`${start}:00+07:00`)
    const b = Date.parse(`${end}:00+07:00`)
    if (!room || !Number.isFinite(a) || !Number.isFinite(b) || b <= a || b - a > 31 * 86_400_000) return 'Chọn phòng và khoảng thời gian hợp lệ, tối đa 31 ngày.'
    if (!offline && !room.ready) return 'Phòng đang ngưng sử dụng.'
    if (!offline && !fitsRoomOpeningHours(room.open_minute, room.close_minute, a, b)) return 'Thời gian đặt chỗ nằm ngoài giờ mở cửa.'
    if (shift?.studio && normalizeRoomName(shift.studio) !== normalizeRoomName(room.name)) return 'Ca liên kết đang được phân vào phòng khác.'
    const brandId = room.brand_id || shift?.brand_id || brand
    if (room.brand_id && shift && room.brand_id !== shift.brand_id) return 'Ca và phòng thuộc hai thương hiệu khác nhau.'
    if (!isAdmin && !brandId) return 'Chọn thương hiệu cho đặt chỗ tại phòng dùng chung.'
    const occupancy = computeOccupancyIntervals(data.shifts, data.rooms, data.bookings)
    if (occupancy.some((item) => item.roomNorm === normalizeRoomName(room.name)
      && (!linked || item.shift?.id !== linked) && (!booking || item.booking?.id !== booking.id)
      && item.startMs < b && item.endMs > a)) return 'Khoảng giờ trùng với ca, thời gian setup/dọn hoặc đặt chỗ hiện có.'
    return ''
  }

  function checkAvailability() {
    const issue = checkBooking()
    setError(issue)
    setAvailability(issue ? '' : 'Chưa thấy lịch trùng trong dữ liệu hiện có. Máy chủ kiểm tra lại khi lưu.')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const issue = checkBooking()
    setError(issue)
    if (issue || !room) return
    const parsed = studioCommandSchema.safeParse({
      operation: 'upsert_booking',
      payload: {
        ...(booking ? { id: booking.id, expected_version: booking.version } : {}),
        room_id: selectedRoom, kind: selectedKind, title: fields.get('title'), notes: fields.get('notes') || null,
        shift_id: !offline ? linked || null : null, brand_id: room.brand_id || shift?.brand_id || brand || null,
        start_at: `${start}:00+07:00`, end_at: `${end}:00+07:00`,
      },
    })
    if (!parsed.success) { setError('Kiểm tra tên hoạt động, thời gian và dữ liệu đặt chỗ.'); return }
    if (await run(parsed.data, booking ? 'Đã cập nhật đặt phòng.' : 'Đã lưu đặt phòng.')) close()
  }

  return <StudioDialog title={booking ? 'Sửa đặt chỗ' : 'Đặt phòng / tài nguyên'} close={close} busy={busy}>
    <form className="sv40-form" onSubmit={save} onChange={() => { setError(''); setAvailability('') }}>
      <div className="sv40-fields">
        <label>Tài nguyên<select value={selectedRoom} required onChange={(event) => setRoom(event.target.value)}>
          <option value="">Chọn phòng…</option>
          {data.rooms.map((item) => <option key={item.id} value={item.id} disabled={!item.ready && !offline && item.id !== booking?.room_id}>{item.name}</option>)}
        </select></label>
        <label>Hoạt động<select value={selectedKind} onChange={(event) => {
          const next = event.target.value as StudioBookingKind
          setKind(next)
          if (next === 'maintenance' || next === 'blocked') setLinked('')
        }}>{STUDIO_BOOKING_KINDS.map((key) => <option key={key} value={key}>{bookingLabels[key]}</option>)}</select></label>
        <label>Ca liên kết<select value={linked} disabled={offline} onChange={(event) => setLinked(event.target.value)}>
          <option value="">Đặt độc lập</option>
          {booking?.shift_id && !selectableShifts.some((item) => item.id === booking.shift_id) && <option value={booking.shift_id}>{booking.shift_id}</option>}
          {selectableShifts.map((item) => <option key={item.id} value={item.id}>{item.date} · {item.title || item.id}</option>)}
        </select></label>
        <label>Thương hiệu<select value={room?.brand_id || shift?.brand_id || brand} disabled={Boolean(room?.brand_id || shift?.brand_id)} onChange={(event) => setBrand(event.target.value)}>
          <option value="">Dùng chung</option>{data.brands.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label>Bắt đầu ICT<input type="datetime-local" required value={start} onChange={(event) => setStart(event.target.value)} /></label>
        <label>Kết thúc ICT<input type="datetime-local" required value={end} onChange={(event) => setEnd(event.target.value)} /></label>
      </div>
      <label>Tên hoạt động<input name="title" required maxLength={200} defaultValue={booking?.title} placeholder="Tiêu đề đặt chỗ…" /></label>
      <label>Ghi chú<textarea name="notes" maxLength={2000} defaultValue={booking?.notes ?? ''} rows={3} /></label>
      {linked && draft.has(linked) && <p className="sv40-help">Đặt chỗ sử dụng phòng đã lưu của ca. Hãy áp dụng bản nháp phân phòng trước khi đổi lịch đặt chỗ.</p>}
      {availability && <p role="status">{availability}</p>}
      {error && <p className="sv40-error" role="alert">{error}</p>}
      <div className="sv40-actions">
        <StudioButton onClick={checkAvailability} disabled={busy}>Kiểm tra khả dụng</StudioButton>
        <StudioButton type="submit" className="pri" data-testid="studio-save-booking-btn" disabled={busy}>{booking ? 'Cập nhật đặt phòng' : 'Lưu đặt phòng'}</StudioButton>
      </div>
    </form>
  </StudioDialog>
}

export function StudioRoomEditor({ data, isAdmin, close, busy, run, room }: EditorProps & { room?: StudioRoomRecord }) {
  const [error, setError] = useState('')
  const readonlyShared = !isAdmin && room?.brand_id === null
  const hasLinkedSchedule = room && (data.bookings.some((booking) => booking.room_id === room.id)
    || data.shifts.some((shift) => normalizeRoomName(shift.studio) === normalizeRoomName(room.name)))
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const value = (name: string) => String(fields.get(name) ?? '').trim()
    const parsed = studioCommandSchema.safeParse({
      operation: 'upsert_room',
      payload: {
        ...(room ? { id: room.id, expected_version: room.version } : {}),
        name: value('name'), brand_id: value('brand') || null, location: value('location') || null,
        layout: value('layout') || null, equipment: value('equipment').split(',').map((item) => item.trim()).filter(Boolean),
        ready: fields.has('ready'), open_minute: Number(value('open')), close_minute: Number(value('close')),
        setup_minutes: Number(value('setup')), clean_minutes: Number(value('clean')),
        hourly_cost_vnd: value('cost') ? Number(value('cost')) : null, notes: value('notes') || null,
      },
    })
    if (value('open') === value('close')) { setError('Giờ mở và đóng cần khác nhau.'); return }
    if (!parsed.success) { setError('Kiểm tra cấu hình phòng, số phút và danh sách thiết bị.'); return }
    if (await run(parsed.data, room ? 'Đã cập nhật cấu hình phòng.' : 'Đã thêm phòng mới.')) close()
  }
  return <StudioDialog title={room ? 'Cấu hình phòng' : 'Thêm phòng'} close={close} busy={busy}>
    <form className="sv40-form" onSubmit={save}>
      <fieldset className="sv40-form" disabled={readonlyShared || busy}>
        <div className="sv40-fields">
          <label>Tên phòng<input required name="name" maxLength={120} readOnly={hasLinkedSchedule} defaultValue={room?.name} /></label>
          <label>Thương hiệu<select name="brand" required={!isAdmin} defaultValue={room?.brand_id ?? ''}>
            <option value="" disabled={!isAdmin}>{isAdmin ? 'Dùng chung toàn hệ thống' : 'Chọn thương hiệu…'}</option>
            {data.brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
          </select></label>
          <label>Vị trí<input name="location" maxLength={200} defaultValue={room?.location ?? ''} /></label>
          <label>Layout<input name="layout" maxLength={120} defaultValue={room?.layout ?? ''} /></label>
          <label>Mở cửa (phút)<input name="open" type="number" min={0} max={1439} required defaultValue={room?.open_minute ?? 0} /></label>
          <label>Đóng cửa (phút)<input name="close" type="number" min={1} max={1440} required defaultValue={room?.close_minute ?? 1440} /></label>
          <label>Setup (phút)<input name="setup" type="number" min={0} max={240} required defaultValue={room?.setup_minutes ?? 0} /></label>
          <label>Dọn phòng (phút)<input name="clean" type="number" min={0} max={240} required defaultValue={room?.clean_minutes ?? 0} /></label>
          <label>Đơn giá (₫/giờ)<input name="cost" type="number" min={0} max={100000000} defaultValue={room?.hourly_cost_vnd ?? ''} /></label>
          <label className="sv40-checkbox"><input name="ready" type="checkbox" defaultChecked={room?.ready ?? true} />Sẵn sàng vận hành</label>
        </div>
        <label>Thiết bị, phân cách bằng dấu phẩy<input name="equipment" defaultValue={room?.equipment.join(', ')} /></label>
        <label>Ghi chú<textarea name="notes" maxLength={2000} defaultValue={room?.notes ?? ''} rows={3} /></label>
        {error && <p className="sv40-error" role="alert">{error}</p>}
        {!readonlyShared && <div><StudioButton className="pri" type="submit" data-testid="studio-save-room-btn">{room ? 'Cập nhật phòng' : 'Thêm phòng'}</StudioButton></div>}
      </fieldset>
    </form>
  </StudioDialog>
}

export function StudioShiftDetail({ shift, room, rooms, brand, platform, close, onAssign, intervals, disabled }: {
  intervals: ReturnType<typeof computeOccupancyIntervals>; disabled: boolean
  shift: StudioShiftSummary; room: string | null; rooms: StudioRoomRecord[]; brand: string; platform: string
  close: () => void; onAssign: (target: string | null) => void
}) {
  const [picking, setPicking] = useState(false)
  const [target, choose] = useState(room || '')
  const canChange = !disabled && isShiftRoomEditable(shift)
  const allowed = (item: StudioRoomRecord) => item.ready && (!item.brand_id || item.brand_id === shift.brand_id)
  if (picking) return <StudioDialog title={`Chọn phòng · ${shift.title || shift.id}`} close={() => setPicking(false)}>
    <label>Studio
      <select aria-label={`Gán phòng cho ca ${shift.id}`} value={target} onChange={e => choose(e.target.value)}>
        <option value="">Chưa phân phòng</option>
        {room && !rooms.some(item => item.name === room) && <option value={room} disabled>{room}</option>}
        {rooms.map(item => <option key={item.id} value={item.name} disabled={!allowed(item)}>{item.name}</option>)}
      </select>
    </label>
    <table className="sv40-table">
      <thead><tr><th>Studio</th><th>Kiểm tra</th></tr></thead>
      <tbody>{rooms.map(item => {
        const start = Date.parse(shift.start_at) - (item.setup_minutes || 0) * 60000
        const end = Date.parse(shift.end_at) + (item.clean_minutes || 0) * 60000
        const conflicts = intervals.filter(x => x.key !== 'shift:' + shift.id &&
          x.roomNorm === normalizeRoomName(item.name) && x.startMs < end && x.endMs > start)
        return <tr key={item.id}>
          <td><button className="sv40-button link" disabled={!allowed(item)} onClick={() => choose(item.name)}>{item.name}</button></td>
          <td>{!allowed(item) ? 'Không khả dụng' : conflicts.length ? 'Trùng lịch · ' + conflicts.map(x => x.label).join(', ') : 'Không trùng lịch'}</td>
        </tr>
      })}</tbody>
    </table>
    <div className="sv40-actions">
      <StudioButton onClick={() => setPicking(false)}>Hủy</StudioButton>
      <StudioButton disabled={!canChange || Boolean(target && !rooms.some(item => item.name === target && allowed(item)))}
        onClick={() => { onAssign(target || null); close() }}>Đưa vào bản nháp</StudioButton>
    </div>
  </StudioDialog>
  return <StudioDialog title={shift.title || shift.id} close={close}>
    <div className="sv40-rule-grid">
      <div>Mã ca · {shift.id}</div><div>Thương hiệu · {brand}</div><div>Nền tảng · {platform}</div>
      <div>Lịch ICT · {localInput(shift.start_at).replace('T', ' ')} – {localInput(shift.end_at).replace('T', ' ')}</div>
      <div>Studio hiện tại · {shift.studio || 'Chưa phân phòng'}</div>
      <div>Layout · {shift.required_layout || '—'}</div><div>Thiết bị · {shift.required_equipment?.join(', ') || '—'}</div>
    </div>
    <div className="sv40-actions">
      <a href={'/calendar?shift_id=' + encodeURIComponent(shift.id)} className="sv40-button primary">Chi tiết ca</a>
      {canChange ? <StudioButton onClick={() => { choose(room || ''); setPicking(true) }}>Gán / đổi phòng</StudioButton> : <p className="sv40-help">Ca đã khóa hoặc không còn ở trạng thái cho phép phân phòng.</p>}
    </div>
  </StudioDialog>
}
