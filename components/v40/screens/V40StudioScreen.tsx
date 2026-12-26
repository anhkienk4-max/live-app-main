'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
import type {
  V40Shift,
  V40StudioBooking,
  V40StudioRoom,
} from '@/lib/v40-frontend/contracts'
import {
  useV40Mutation,
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import {
  addV40Days,
  V40_AS_OF_MINUTES,
  V40_BRAND_NAMES,
  V40_DEMO_DAY,
  V40_PLATFORM_NAMES,
} from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import {
  formatDateVn,
  formatDayMonthVn,
  formatMinutesHm,
  formatTimeRangeVn,
  weekdayLabelVn,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import {
  V40Dialog,
  V40Empty,
  V40MainFrame,
  V40Notice,
  V40Pager,
  V40ShiftDetailModal,
} from '../common/V40Primitives'

type StudioTab =
  | 'overview'
  | 'schedule'
  | 'bulk'
  | 'conflicts'
  | 'optimize'
  | 'booking'
  | 'analytics'
  | 'history'
  | 'directory'

type StudioMode = 'day' | 'week' | 'range'

const STUDIO_TABS: Array<{ key: StudioTab; vi: string; en: string }> = [
  { key: 'overview', vi: 'Tổng quan', en: 'Overview' },
  { key: 'schedule', vi: 'Lịch phòng', en: 'Timeline' },
  { key: 'bulk', vi: 'Phân bổ hàng loạt', en: 'Bulk Assign' },
  { key: 'conflicts', vi: 'Xung đột', en: 'Conflicts' },
  { key: 'optimize', vi: 'Tối ưu phân bổ', en: 'Optimize' },
  { key: 'booking', vi: 'Đặt phòng', en: 'Bookings' },
  { key: 'analytics', vi: 'Phân tích công suất', en: 'Capacity Analytics' },
  { key: 'history', vi: 'Lịch sử', en: 'History' },
  { key: 'directory', vi: 'Danh mục & cấu hình', en: 'Directory & Rules' },
]

interface StudioConflictPair {
  roomName: string
  date: string
  startMinute: number
  endMinute: number
  labelA: string
  labelB: string
  shiftA: V40Shift | null
  shiftB: V40Shift | null
}

function parseHm(value: string): number {
  const [h, m] = value.split(':').map(Number)
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0)
}

function intervalsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd
}

function canEditShiftStudio(s: V40Shift): boolean {
  return !s.archived && s.status === 'planned'
}

export function V40StudioScreen() {
  const router = useRouter()
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const [tab, setTab] = React.useState<StudioTab>('overview')
  const [fromDate, setFromDate] = React.useState(V40_DEMO_DAY)
  const [toDate, setToDate] = React.useState(V40_DEMO_DAY)
  const [mode, setMode] = React.useState<StudioMode>('day')
  const [zoomPx, setZoomPx] = React.useState<number>(60)
  const [brandFilter, setBrandFilter] = React.useState('')
  const [roomFilter, setRoomFilter] = React.useState('')
  const [platformFilter, setPlatformFilter] = React.useState('')
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(25)

  // Draft map: shiftId -> { roomName, version }
  const [draft, setDraft] = React.useState<Record<string, { roomName: string; version: number }>>({})
  const [selectedShiftIds, setSelectedShiftIds] = React.useState<string[]>([])
  const [reviewOpen, setReviewOpen] = React.useState(false)
  const [reviewReason, setReviewReason] = React.useState('')

  // Auto-optimize settings
  const [autoScope, setAutoScope] = React.useState<'missing' | 'all' | 'selected'>('missing')
  const [closedRoom, setClosedRoom] = React.useState('')

  // Booking modal state
  const [bookingModalOpen, setBookingModalOpen] = React.useState(false)
  const [editingBooking, setEditingBooking] = React.useState<V40StudioBooking | null>(null)
  const [bookingForm, setBookingForm] = React.useState({
    roomId: '',
    brandName: 'ADA',
    date: V40_DEMO_DAY,
    startHm: '10:00',
    endHm: '12:00',
    status: 'confirmed' as V40StudioBooking['status'],
    notes: '',
  })

  const [detailShift, setDetailShift] = React.useState<V40Shift | null>(null)

  const roomsQuery = useV40Query(ds => ds.listStudioRooms(), [])
  const bookingsQuery = useV40Query(ds => ds.listStudioBookings(), [])
  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts(), [])
  const auditsQuery = useV40Query(ds => ds.listAuditLogs(), [])

  const updateShiftMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.updateShift>[0]) => ds.updateShift(input),
  )
  const upsertBookingMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.upsertStudioBooking>[0]) => ds.upsertStudioBooking(input),
  )
  const cancelBookingMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.cancelStudioBooking>[0]) => ds.cancelStudioBooking(input),
  )

  const rooms: V40StudioRoom[] = React.useMemo(() => roomsQuery.data ?? [], [roomsQuery.data])
  const bookings: V40StudioBooking[] = React.useMemo(() => bookingsQuery.data ?? [], [bookingsQuery.data])
  const allShifts: V40Shift[] = React.useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data])

  const filteredShifts = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return allShifts
      .filter(s => !s.archived && s.status !== 'cancelled')
      .filter(s => s.date >= fromDate && s.date <= toDate)
      .filter(s => !brandFilter || s.brandName === brandFilter)
      .filter(s => !platformFilter || s.platformName === platformFilter)
      .filter(s => {
        if (!roomFilter) return true
        const effectiveRoom = draft[s.id]?.roomName ?? s.studio ?? ''
        return roomFilter === '__none' ? !effectiveRoom : effectiveRoom === roomFilter
      })
      .filter(s => !q || `${s.code} ${s.brandName} ${s.title} ${s.studio ?? ''}`.toLowerCase().includes(q))
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute)
  }, [allShifts, brandFilter, draft, fromDate, platformFilter, roomFilter, search, toDate])

  const effectiveRoomOf = React.useCallback(
    (s: V40Shift): string => (Object.hasOwn(draft, s.id) ? draft[s.id].roomName : s.studio ?? ''),
    [draft],
  )

  const conflicts: StudioConflictPair[] = React.useMemo(() => {
    const pairs: StudioConflictPair[] = []
    const byRoomDate = new Map<string, Array<{ label: string; startMinute: number; endMinute: number; shift: V40Shift | null }>>()

    for (const s of filteredShifts) {
      const rn = effectiveRoomOf(s)
      if (!rn) continue
      const key = `${rn}__${s.date}`
      const arr = byRoomDate.get(key) ?? []
      arr.push({ label: `${s.brandName} (${s.code})`, startMinute: s.startMinute, endMinute: s.endMinute, shift: s })
      byRoomDate.set(key, arr)
    }

    for (const b of bookings) {
      if (b.status === 'cancelled' || b.date < fromDate || b.date > toDate) continue
      const key = `${b.roomName}__${b.date}`
      const arr = byRoomDate.get(key) ?? []
      arr.push({ label: `${t('Đặt chỗ', 'Booking')} · ${b.brandName}`, startMinute: b.startMinute, endMinute: b.endMinute, shift: null })
      byRoomDate.set(key, arr)
    }

    for (const [key, items] of byRoomDate.entries()) {
      const [roomName, date] = key.split('__')
      const sorted = [...items].sort((a, b) => a.startMinute - b.startMinute)
      for (let i = 0; i < sorted.length; i += 1) {
        for (let j = i + 1; j < sorted.length; j += 1) {
          if (intervalsOverlap(sorted[i].startMinute, sorted[i].endMinute, sorted[j].startMinute, sorted[j].endMinute)) {
            pairs.push({
              roomName,
              date,
              startMinute: Math.max(sorted[i].startMinute, sorted[j].startMinute),
              endMinute: Math.min(sorted[i].endMinute, sorted[j].endMinute),
              labelA: sorted[i].label,
              labelB: sorted[j].label,
              shiftA: sorted[i].shift,
              shiftB: sorted[j].shift,
            })
          }
        }
      }
    }
    return pairs
  }, [bookings, effectiveRoomOf, filteredShifts, fromDate, t, toDate])

  const roomStats = React.useMemo(() => {
    const visibleRooms = rooms.filter(r => !roomFilter || roomFilter === '__none' || r.name === roomFilter)
    return visibleRooms.map(room => {
      const roomShifts = filteredShifts.filter(s => effectiveRoomOf(s) === room.name)
      const roomBookings = bookings.filter(b => b.status !== 'cancelled' && b.roomId === room.id && b.date >= fromDate && b.date <= toDate)
      const busyMinutes =
        roomShifts.reduce((acc, s) => acc + Math.max(0, s.endMinute - s.startMinute), 0) +
        roomBookings.reduce((acc, b) => acc + Math.max(0, b.endMinute - b.startMinute), 0)
      const daysCount = Math.max(1, Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86400000) + 1)
      const availableMinutes = room.status === 'active' ? daysCount * 16 * 60 : 0
      const ratio = availableMinutes > 0 ? Math.min(100, (busyMinutes / availableMinutes) * 100) : 0
      const clashes = conflicts.filter(c => c.roomName === room.name).length
      return {
        room,
        shiftsCount: roomShifts.length + roomBookings.length,
        busyMinutes,
        availableMinutes,
        ratio,
        clashes,
      }
    })
  }, [bookings, conflicts, effectiveRoomOf, filteredShifts, fromDate, roomFilter, rooms, toDate])

  const assignedCount = filteredShifts.filter(s => Boolean(effectiveRoomOf(s))).length
  const missingCount = filteredShifts.length - assignedCount
  const liveCount = filteredShifts.filter(s => s.status === 'live').length
  const draftCount = Object.keys(draft).length

  if (!canManage) {
    return (
      <div className="st40" data-testid="v40-studio-screen">
        <div className="heading">
          <div>
            <h1>{t('Điều phối Studio', 'Studio Coordinator')}</h1>
            <p id="subtitle" className="subtitle">{role}</p>
          </div>
        </div>
        <V40Notice tone="warning">
          {t('Chỉ Admin hoặc Leader mới được truy cập Điều phối Studio.', 'Only Admin or Leader roles can manage Studio resources.')}
        </V40Notice>
      </div>
    )
  }

  const putDraftRoom = (shift: V40Shift, roomName: string) => {
    if (!canEditShiftStudio(shift)) {
      showToast(t('Ca đang live, hoàn tất hoặc đã khóa: không thể đổi studio.', 'Only planned shifts can be reassigned.'), 'warning')
      return
    }
    setDraft(prev => {
      const next = { ...prev }
      if ((shift.studio ?? '') === roomName) {
        delete next[shift.id]
      } else {
        next[shift.id] = { roomName, version: shift.version }
      }
      return next
    })
  }

  const handleCommitDrafts = async () => {
    const entries = Object.entries(draft)
    if (entries.length === 0) return
    if (reviewReason.trim().length < 4) {
      showToast(t('Nhập lý do thay đổi tối thiểu 4 ký tự.', 'Enter a change reason of at least 4 characters.'), 'warning')
      return
    }

    let okCount = 0
    let failCount = 0
    let staleFlag = false

    for (const [shiftId, entry] of entries) {
      const res = await updateShiftMut.execute({
        shiftId,
        expectedVersion: entry.version,
        patch: { studio: entry.roomName || null },
      })
      if (res.ok) {
        okCount += 1
      } else {
        failCount += 1
        if (res.error?.code === 'STALE_DATA') staleFlag = true
      }
    }

    if (staleFlag) {
      showToast(t('Một số ca có STALE_DATA do phiên bản thay đổi. Đã tải lại lịch mới.', 'Stale version conflict on some shifts. Reloaded latest.'), 'error')
    } else if (failCount > 0) {
      showToast(t(`Lưu ${okCount} ca, lỗi ${failCount} ca.`, `Saved ${okCount}, failed ${failCount}.`), 'warning')
    } else {
      showToast(t(`Đã cập nhật phòng cho ${okCount} ca.`, `Updated studio assignment for ${okCount} shifts.`), 'success')
    }

    setDraft({})
    setReviewOpen(false)
    setReviewReason('')
    await shiftsQuery.retry()
  }

  const runAutoOptimize = () => {
    const eligibleRooms = rooms.filter(r => r.status === 'active' && r.name !== closedRoom)
    if (eligibleRooms.length === 0) {
      showToast(t('Không còn phòng khả dụng để phân bổ.', 'No active rooms available.'), 'warning')
      return
    }
    const targets = filteredShifts.filter(s => {
      if (!canEditShiftStudio(s)) return false
      if (autoScope === 'selected') return selectedShiftIds.includes(s.id)
      if (autoScope === 'all') return true
      return !s.studio || s.studio === closedRoom
    })
    if (targets.length === 0) {
      showToast(t('Không có ca phù hợp tiêu chí tối ưu.', 'No eligible shifts found.'), 'default')
      return
    }

    const nextDraft: Record<string, { roomName: string; version: number }> = { ...draft }
    const occupied = filteredShifts.map(s => ({
      id: s.id,
      date: s.date,
      a: s.startMinute,
      b: s.endMinute,
      room: nextDraft[s.id]?.roomName ?? s.studio ?? '',
    }))

    let assigned = 0
    for (const s of targets) {
      const candidateRoom = eligibleRooms.find(r => {
        const clashShift = occupied.some(o => o.id !== s.id && o.date === s.date && o.room === r.name && intervalsOverlap(o.a, o.b, s.startMinute, s.endMinute))
        const clashBooking = bookings.some(b => b.status !== 'cancelled' && b.date === s.date && b.roomName === r.name && intervalsOverlap(b.startMinute, b.endMinute, s.startMinute, s.endMinute))
        return !clashShift && !clashBooking
      })
      if (candidateRoom) {
        nextDraft[s.id] = { roomName: candidateRoom.name, version: s.version }
        occupied.push({ id: s.id, date: s.date, a: s.startMinute, b: s.endMinute, room: candidateRoom.name })
        assigned += 1
      }
    }

    setDraft(nextDraft)
    setTab('bulk')
    showToast(t(`Đã đề xuất gán phòng cho ${assigned}/${targets.length} ca vào bản nháp.`, `Suggested rooms for ${assigned}/${targets.length} shifts in draft.`), 'success')
  }

  const handleSaveBooking = async (e: React.FormEvent) => {
    e.preventDefault()
    const room = rooms.find(r => r.id === bookingForm.roomId) ?? rooms[0]
    if (!room) return
    const startMinute = parseHm(bookingForm.startHm)
    const endMinute = parseHm(bookingForm.endHm)
    if (endMinute <= startMinute) {
      showToast(t('Giờ kết thúc phải sau giờ bắt đầu.', 'End time must be after start time.'), 'warning')
      return
    }

    // Check overlap
    const hasShiftOverlap = allShifts.some(
      s => !s.archived && s.status !== 'cancelled' && s.date === bookingForm.date && s.studio === room.name && intervalsOverlap(s.startMinute, s.endMinute, startMinute, endMinute),
    )
    const hasBookingOverlap = bookings.some(
      b => b.id !== editingBooking?.id && b.status !== 'cancelled' && b.date === bookingForm.date && b.roomId === room.id && intervalsOverlap(b.startMinute, b.endMinute, startMinute, endMinute),
    )
    if (hasShiftOverlap || hasBookingOverlap) {
      showToast(t('Khung giờ bị trùng lịch ca hoặc đặt phòng khác.', 'Time slot overlaps existing shift or booking.'), 'error')
      return
    }

    const payloadBase = {
      roomId: room.id,
      roomName: room.name,
      shiftId: editingBooking?.shiftId ?? null,
      brandName: bookingForm.brandName,
      date: bookingForm.date,
      startMinute,
      endMinute,
      status: bookingForm.status,
      notes: bookingForm.notes.trim(),
    }

    const res = editingBooking
      ? await upsertBookingMut.execute({ ...payloadBase, id: editingBooking.id, expectedVersion: editingBooking.version })
      : await upsertBookingMut.execute(payloadBase)

    if (!res.ok) {
      showToast(
        res.error?.code === 'STALE_DATA'
          ? t('Đặt phòng đã bị sửa đổi (STALE_DATA).', 'Booking stale conflict (STALE_DATA).')
          : (res.error?.message ?? t('Không thể lưu đặt phòng.', 'Save booking failed.')),
        'error',
      )
      await bookingsQuery.retry()
      return
    }

    showToast(t('Đã lưu lịch đặt Studio.', 'Studio booking saved.'), 'success')
    setBookingModalOpen(false)
    setEditingBooking(null)
    await bookingsQuery.retry()
  }

  const handleCancelBooking = async (booking: V40StudioBooking) => {
    const res = await cancelBookingMut.execute({ bookingId: booking.id, expectedVersion: booking.version })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể hủy đặt phòng.', 'Cancel failed.'), 'error')
      await bookingsQuery.retry()
      return
    }
    showToast(t('Đã hủy đặt phòng.', 'Booking cancelled.'), 'default')
    await bookingsQuery.retry()
  }

  const exportStudioWorkbook = () => {
    const rows = filteredShifts.map(s => ({
      'Mã ca': s.code,
      'Ngày': s.date,
      'Giờ': formatTimeRangeVn(s.startMinute, s.endMinute),
      'Thương hiệu': s.brandName,
      'Nền tảng': s.platformName,
      'Studio': effectiveRoomOf(s) || 'Chưa phân phòng',
      'Trạng thái': s.status,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Studio_Schedule')
    XLSX.writeFile(wb, `ADA_OPS_Studio_${fromDate}_${toDate}.xlsx`)
    showToast(t('Đã xuất lịch Studio ra Excel.', 'Exported Studio schedule.'), 'success')
  }

  const setRangeMode = (nextMode: StudioMode) => {
    setMode(nextMode)
    if (nextMode === 'day') {
      setToDate(fromDate)
    } else if (nextMode === 'week') {
      setToDate(addV40Days(fromDate, 6))
    }
  }

  const totalPages = Math.max(1, Math.ceil(filteredShifts.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedShifts = filteredShifts.slice((safePage - 1) * pageSize, safePage * pageSize)

  const timelineRender = (compact = false) => {
    const dayShifts = filteredShifts.filter(s => s.date === fromDate)
    const unassigned = dayShifts.filter(s => !effectiveRoomOf(s))
    return (
      <section className="st40-panel">
        <header>
          <h2>{t('Timeline theo phòng', 'Studio Room Timeline')} · {formatDateVn(fromDate)}</h2>
          <div className="st40-actions">
            {draftCount > 0 && (
              <button type="button" className="btn small primary" onClick={() => setReviewOpen(true)}>
                {t(`Kiểm tra bản nháp (${draftCount})`, `Review Drafts (${draftCount})`)}
              </button>
            )}
          </div>
        </header>
        <div className="st40-tools">
          <div className="st40-actions">
            <select aria-label={t('Thu phóng timeline', 'Timeline zoom')} className="control" value={zoomPx} onChange={e => setZoomPx(Number(e.target.value))}>
              <option value={32}>{t('Gọn', 'Compact')}</option>
              <option value={48}>{t('Vừa', 'Medium')}</option>
              <option value={60}>{t('Chi tiết', 'Detailed')}</option>
              <option value={84}>{t('Rộng', 'Wide')}</option>
            </select>
          </div>
          <div className="st40-legend">
            <span className="st40-chip blue">{t('Kế hoạch', 'Planned')}</span>
            <span className="st40-chip red">{t('Đang live', 'Live')}</span>
            <span className="st40-chip green">{t('Hoàn thành', 'Done')}</span>
            <span className="st40-chip purple">{t('Đặt chỗ', 'Booking')}</span>
            <span className="st40-chip danger">{t('Xung đột', 'Conflict')}</span>
          </div>
        </div>

        <div className="st40-time-scroll">
          <div className="st40-timeline" style={{ width: `calc(var(--st40-label, 180px) + ${24 * zoomPx}px)` }}>
            <div className="st40-lane st40-head">
              <div className="st40-lane-info">Studio</div>
              <div className="st40-axis">
                <div className="st40-day-head" style={{ width: 24 * zoomPx }}>
                  <b>{weekdayLabelVn(fromDate)} {formatDayMonthVn(fromDate)}</b>
                  <div>
                    {Array.from({ length: 24 }, (_, h) => (
                      <span key={h} style={{ width: zoomPx }}>{h % 2 === 0 || zoomPx >= 60 ? `${String(h).padStart(2, '0')}:00` : ''}</span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {rooms.map(room => {
              const items = dayShifts.filter(s => effectiveRoomOf(s) === room.name)
              const roomBooks = bookings.filter(b => b.status !== 'cancelled' && b.roomId === room.id && b.date === fromDate)
              const rowClash = conflicts.some(c => c.roomName === room.name && c.date === fromDate)
              return (
                <div key={room.id} className="st40-lane" style={{ minHeight: Math.max(52, (items.length + roomBooks.length) * 38 + 10) }}>
                  <div className="st40-lane-info">
                    <b>{room.name}</b>
                    <small>{items.length + roomBooks.length} {t('lịch', 'items')} · {room.status === 'active' ? t('Sẵn sàng', 'Active') : t('Bảo trì', 'Maint.')}</small>
                  </div>
                  <div
                    className="st40-track"
                    style={{ width: 24 * zoomPx }}
                    onDragOver={e => e.preventDefault()}
                    onDrop={e => {
                      e.preventDefault()
                      const sid = e.dataTransfer.getData('text/plain')
                      const shift = allShifts.find(s => s.id === sid)
                      if (shift) putDraftRoom(shift, room.name)
                    }}
                  >
                    {items.map((s, idx) => {
                      const left = (s.startMinute / 1440) * 100
                      const width = Math.max(3, ((s.endMinute - s.startMinute) / 1440) * 100)
                      const tone = rowClash ? 'bad' : s.status === 'live' ? 'live' : s.status === 'done' ? 'done' : 'planned'
                      return (
                        <button
                          key={s.id}
                          type="button"
                          draggable={canEditShiftStudio(s)}
                          onDragStart={e => e.dataTransfer.setData('text/plain', s.id)}
                          className={`st40-bar ${tone}`}
                          style={{ left: `${left}%`, width: `${width}%`, top: idx * 38 + 5 }}
                          onClick={() => setDetailShift(s)}
                        >
                          <b>{s.brandName}</b>
                          <small>{formatTimeRangeVn(s.startMinute, s.endMinute)}</small>
                        </button>
                      )
                    })}
                    {roomBooks.map((b, idx) => {
                      const left = (b.startMinute / 1440) * 100
                      const width = Math.max(3, ((b.endMinute - b.startMinute) / 1440) * 100)
                      return (
                        <button
                          key={b.id}
                          type="button"
                          className="st40-bar booking"
                          style={{ left: `${left}%`, width: `${width}%`, top: (items.length + idx) * 38 + 5 }}
                          onClick={() => {
                            setEditingBooking(b)
                            setBookingForm({
                              roomId: b.roomId,
                              brandName: b.brandName,
                              date: b.date,
                              startHm: formatMinutesHm(b.startMinute),
                              endHm: formatMinutesHm(b.endMinute),
                              status: b.status,
                              notes: b.notes,
                            })
                            setBookingModalOpen(true)
                          }}
                        >
                          <b>{b.brandName} · {t('Đặt chỗ', 'Booking')}</b>
                          <small>{formatTimeRangeVn(b.startMinute, b.endMinute)}</small>
                        </button>
                      )
                    })}
                    {items.length === 0 && roomBooks.length === 0 && (
                      <span className="st40-free">{t('Trống', 'Free')}</span>
                    )}
                  </div>
                </div>
              )
            })}
            {fromDate === V40_DEMO_DAY && (
              <div className="st40-now" style={{ left: `calc(var(--st40-label, 180px) + ${(V40_AS_OF_MINUTES / 60) * zoomPx}px)` }}>
                <span>{formatMinutesHm(V40_AS_OF_MINUTES)}</span>
              </div>
            )}
          </div>
        </div>

        {!compact && (
          <div className="st40-wait">
            <div className="st40-actions">
              <b>{t(`Chưa có phòng · ${unassigned.length}`, `Unassigned · ${unassigned.length}`)}</b>
            </div>
            <div className="st40-wait-items">
              {unassigned.map(s => (
                <button
                  key={s.id}
                  type="button"
                  draggable={canEditShiftStudio(s)}
                  onDragStart={e => e.dataTransfer.setData('text/plain', s.id)}
                  className="st40-wait-card"
                  onClick={() => setDetailShift(s)}
                >
                  <b>{s.brandName}</b>
                  <small>{formatDayMonthVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute)}</small>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    )
  }

  const openNewBookingModal = () => {
    setEditingBooking(null)
    setBookingForm({
      roomId: rooms[0]?.id ?? '',
      brandName: V40_BRAND_NAMES[0],
      date: fromDate,
      startHm: '10:00',
      endHm: '12:00',
      status: 'confirmed',
      notes: '',
    })
    setBookingModalOpen(true)
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Điều phối Studio', 'Studio Coordinator')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(fromDate)}{toDate !== fromDate ? ` – ${formatDateVn(toDate)}` : ''}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Điều phối Studio', 'Studio Coordinator')}
      contentTestId="v40-studio-screen"
    >
      <div className="z long-exempt12">
        <div className="zhead">
          <h1>{t('Điều phối Studio', 'Studio Coordinator')}</h1>
          <span style={{ flex: 1 }} />
          <div className="zactions">
            <button type="button" className="zb" onClick={() => router.push('/calendar')}>
              {t('Lịch ca', 'Calendar')}
            </button>
            <button type="button" className="zb pri" onClick={openNewBookingModal}>
              {t('Đặt phòng', 'Book Room')}
            </button>
          </div>
        </div>
        <div className="r36-workspace">
          <div className="st40">

      {/* 9 Tabs */}
      <nav className="st40-tabs" aria-label={t('Điều phối Studio', 'Studio tabs')}>
        {STUDIO_TABS.map(tb => (
          <button
            key={tb.key}
            type="button"
            className={`zb ${tab === tb.key ? 'on' : ''}`}
            aria-pressed={tab === tb.key}
            onClick={() => setTab(tb.key)}
          >
            {t(tb.vi, tb.en)}
          </button>
        ))}
      </nav>

      {/* Toolbar */}
      <div className="st40-tools">
        <div className="st40-actions">
          <button type="button" className="zb" onClick={() => { setFromDate(d => addV40Days(d, -1)); setToDate(d => addV40Days(d, -1)) }}>‹</button>
          <button type="button" className="zb" onClick={() => { setFromDate(V40_DEMO_DAY); setToDate(V40_DEMO_DAY); setMode('day') }}>{t('Hôm nay', 'Today')}</button>
          <button type="button" className="zb" onClick={() => { setFromDate(d => addV40Days(d, 1)); setToDate(d => addV40Days(d, 1)) }}>›</button>
          <input type="date" aria-label={t('Từ ngày', 'From')} className="control" value={fromDate} onChange={e => e.target.value && setFromDate(e.target.value)} />
          <span>–</span>
          <input type="date" aria-label={t('Đến ngày', 'To')} className="control" value={toDate} onChange={e => e.target.value && setToDate(e.target.value)} />
          <select aria-label={t('Phòng', 'Room')} className="control" value={roomFilter} onChange={e => setRoomFilter(e.target.value)}>
            <option value="">{t('Tất cả phòng', 'All rooms')}</option>
            <option value="__none">{t('Chưa có phòng', 'Unassigned')}</option>
            {rooms.map(r => <option key={r.id} value={r.name}>{r.name}</option>)}
          </select>
          <select aria-label={t('Thương hiệu', 'Brand')} className="control" value={brandFilter} onChange={e => setBrandFilter(e.target.value)}>
            <option value="">{t('Mọi thương hiệu', 'All brands')}</option>
            {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          <select aria-label={t('Nền tảng', 'Platform')} className="control" value={platformFilter} onChange={e => setPlatformFilter(e.target.value)}>
            <option value="">{t('Mọi nền tảng', 'All platforms')}</option>
            {V40_PLATFORM_NAMES.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
        <div className="st40-actions">
          <input type="search" className="control" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Tìm ca, phòng…', 'Search…')} />
          <button type="button" className="zb" onClick={exportStudioWorkbook}>
            <V40HtmlIcon name="download" /> {t('Xuất lịch', 'Export')}
          </button>
          <button type="button" className="zb" onClick={() => { void shiftsQuery.retry(); void bookingsQuery.retry() }}>
            {t('Làm mới', 'Refresh')}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="st40-kpis">
        <button type="button" className="st40-kpi" onClick={() => setTab('bulk')}>
          <span>{t('Ca theo lịch', 'Scheduled')}</span>
          <b>{filteredShifts.length}</b>
          <small>{rooms.length} {t('phòng trong phạm vi', 'rooms in scope')}</small>
        </button>
        <button type="button" className="st40-kpi green" onClick={() => { setRoomFilter(''); setTab('bulk') }}>
          <span>{t('Đã phân phòng', 'Assigned')}</span>
          <b>{assignedCount}</b>
          <small>{t('Ca có studio', 'Has studio')}</small>
        </button>
        <button type="button" className="st40-kpi amber" onClick={() => { setRoomFilter('__none'); setTab('bulk') }}>
          <span>{t('Chưa có phòng', 'Unassigned')}</span>
          <b>{missingCount}</b>
          <small>{t('Cần phân bổ', 'Needs room')}</small>
        </button>
        <button type="button" className="st40-kpi red" onClick={() => setTab('conflicts')}>
          <span>{t('Cặp xung đột', 'Conflicts')}</span>
          <b>{conflicts.length}</b>
          <small>{t('Kể cả đặt chỗ', 'Incl. bookings')}</small>
        </button>
        <button type="button" className="st40-kpi blue" onClick={() => setTab('analytics')}>
          <span>{t('Công suất dùng', 'Utilization')}</span>
          <b>{roomStats.length > 0 ? `${Math.round(roomStats.reduce((a, b) => a + b.ratio, 0) / roomStats.length)}%` : '—'}</b>
          <small>{t('Trung bình phòng', 'Average room')}</small>
        </button>
        <button type="button" className="st40-kpi" onClick={() => setTab('schedule')}>
          <span>{t('Đang live', 'Live')}</span>
          <b>{liveCount}</b>
          <small>{t('Phiên đã xác nhận', 'Active streams')}</small>
        </button>
      </div>

      {draftCount > 0 && (
        <div className="st40-draft-banner">
          <b>{t(`${draftCount} thay đổi chưa áp dụng`, `${draftCount} uncommitted changes`)}</b>
          <button type="button" className="zb" onClick={() => setTab('bulk')}>{t('Xem bản nháp', 'View Drafts')}</button>
          <button type="button" className="zb pri" onClick={() => setReviewOpen(true)}>{t('Xác nhận', 'Review & Commit')}</button>
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <>
          <div className="st40-overview-grid">
            <section className="st40-panel">
              <header>
                <h2>{t('Công suất từng phòng', 'Room Utilization')}</h2>
                <button type="button" className="zb" onClick={() => setTab('analytics')}>{t('Xem phân tích', 'Analytics')}</button>
              </header>
              <div className="st40-table usage">
                <table>
                  <thead>
                    <tr>
                      <th>Studio</th>
                      <th>{t('Lịch', 'Items')}</th>
                      <th>{t('Giờ chiếm', 'Busy')}</th>
                      <th>{t('Sử dụng', 'Usage')}</th>
                      <th>{t('Trùng', 'Clashes')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {roomStats.map(rs => (
                      <tr key={rs.room.id}>
                        <td><button type="button" className="zb link" onClick={() => { setRoomFilter(rs.room.name); setTab('schedule') }}>{rs.room.name}</button></td>
                        <td>{rs.shiftsCount}</td>
                        <td>{(rs.busyMinutes / 60).toFixed(1)} h</td>
                        <td>{Math.round(rs.ratio)}%</td>
                        <td>{rs.clashes > 0 ? <span className="st40-chip danger">{rs.clashes}</span> : '0'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="st40-panel">
              <header>
                <h2>{t('Cần xử lý', 'Action Queue')}</h2>
                <button type="button" className="zb pri" onClick={() => setTab('optimize')}>{t('Tự phân phòng', 'Auto Optimize')}</button>
              </header>
              <div className="st40-alerts">
                <button type="button" className="zb" onClick={() => { setRoomFilter('__none'); setTab('bulk') }}>
                  <span className="st40-chip amber">{missingCount}</span> {t('Ca chưa phân phòng', 'Unassigned shifts')}
                </button>
                <button type="button" className="zb" onClick={() => setTab('conflicts')}>
                  <span className="st40-chip danger">{conflicts.length}</span> {t('Xung đột lịch', 'Schedule conflicts')}
                </button>
                <button type="button" className="zb" onClick={() => setTab('directory')}>
                  <span className="st40-chip amber">{rooms.filter(r => r.status !== 'active').length}</span> {t('Phòng bảo trì', 'Maintenance rooms')}
                </button>
                <button type="button" className="zb" onClick={() => setTab('bulk')}>
                  <span className="st40-chip blue">{draftCount}</span> {t('Điều chỉnh chưa lưu', 'Draft changes')}
                </button>
              </div>
              <p className="st40-help">
                {t(
                  'Tất cả lịch lấy từ cùng dữ liệu ca trực và đặt phòng.',
                  'All schedules share unified live shift and room booking records.',
                )}
              </p>
            </section>
          </div>
          {timelineRender(true)}
        </>
      )}

      {/* TAB 2: TIMELINE */}
      {tab === 'schedule' && (
        <>
          <div className="st40-actions" style={{ marginBottom: 10 }}>
            <button type="button" className={`zb ${mode === 'day' ? 'pri' : ''}`} onClick={() => setRangeMode('day')}>{t('Ngày', 'Day')}</button>
            <button type="button" className={`zb ${mode === 'week' ? 'pri' : ''}`} onClick={() => setRangeMode('week')}>{t('Tuần', 'Week')}</button>
            <button type="button" className={`zb ${mode === 'range' ? 'pri' : ''}`} onClick={() => setRangeMode('range')}>{t('Khoảng chọn', 'Range')}</button>
          </div>
          {timelineRender(false)}
        </>
      )}

      {/* TAB 3: BULK */}
      {tab === 'bulk' && (
        <section className="st40-panel">
          <header>
            <h2>{t('Bảng điều phối hàng loạt', 'Bulk Room Allocation')}</h2>
            <div className="st40-actions">
              <button type="button" className="zb" onClick={() => setSelectedShiftIds(pagedShifts.filter(canEditShiftStudio).map(s => s.id))}>
                {t('Chọn trang này', 'Select Page')}
              </button>
              <button type="button" className="zb" onClick={() => setSelectedShiftIds([])}>{t('Bỏ chọn', 'Clear')}</button>
              <button type="button" className="zb" disabled={draftCount === 0} onClick={() => setDraft({})}>{t('Bỏ nháp', 'Discard')}</button>
              <button type="button" className="zb pri" disabled={draftCount === 0} onClick={() => setReviewOpen(true)}>
                {t(`Kiểm tra & áp dụng (${draftCount})`, `Review & Apply (${draftCount})`)}
              </button>
            </div>
          </header>

          <div className="st40-table">
            <table>
              <thead>
                <tr>
                  <th />
                  <th>{t('Ca / Brand', 'Shift / Brand')}</th>
                  <th>{t('Ngày giờ ICT', 'Date · ICT')}</th>
                  <th>{t('Nền tảng', 'Platform')}</th>
                  <th>{t('Phòng hiện tại', 'Current Studio')}</th>
                  <th>{t('Phòng mới', 'Target Studio')}</th>
                  <th>{t('Trạng thái nháp', 'Draft State')}</th>
                </tr>
              </thead>
              <tbody>
                {pagedShifts.map(s => {
                  const editable = canEditShiftStudio(s)
                  const targetRoom = effectiveRoomOf(s)
                  const isDrafted = Object.hasOwn(draft, s.id)
                  return (
                    <tr key={s.id}>
                      <td>
                        <input
                          type="checkbox"
                          disabled={!editable}
                          checked={selectedShiftIds.includes(s.id)}
                          onChange={e =>
                            setSelectedShiftIds(prev => (e.target.checked ? [...prev, s.id] : prev.filter(id => id !== s.id)))
                          }
                        />
                      </td>
                      <td>
                        <button type="button" className="zb link" onClick={() => setDetailShift(s)}>
                          {s.brandName} · <small>{s.code}</small>
                        </button>
                      </td>
                      <td>{formatDayMonthVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute)}</td>
                      <td>{s.platformName}</td>
                      <td>{s.studio || t('Chưa phân phòng', 'Unassigned')}</td>
                      <td>
                        {editable ? (
                          <select className="control" value={targetRoom} onChange={e => putDraftRoom(s, e.target.value)}>
                            <option value="">{t('Chưa phân phòng', 'Unassigned')}</option>
                            {rooms.filter(r => r.status === 'active').map(r => (
                              <option key={r.id} value={r.name}>{r.name}</option>
                            ))}
                          </select>
                        ) : (
                          <span>{targetRoom || '—'}</span>
                        )}
                      </td>
                      <td>
                        {isDrafted ? (
                          <span className="st40-chip blue">{t('Bản nháp', 'Draft')}</span>
                        ) : editable ? (
                          <span>{t('Chưa đổi', 'Unchanged')}</span>
                        ) : (
                          <span className="st40-chip amber">{t('Đã khóa', 'Locked')}</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <V40Pager page={safePage} total={filteredShifts.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={sz => { setPageSize(sz); setPage(1) }} />
        </section>
      )}

      {/* TAB 4: CONFLICTS */}
      {tab === 'conflicts' && (
        <section className="st40-panel">
          <header>
            <h2>{t('Xung đột studio', 'Studio Conflicts')} · {conflicts.length}</h2>
          </header>
          {conflicts.length === 0 ? (
            <V40Empty title={t('Không có xung đột', 'No conflicts')} hint={t('Mọi phòng không bị trùng lịch trong kỳ lọc.', 'Zero overlapping room assignments.')} />
          ) : (
            <div className="st40-table">
              <table>
                <thead>
                  <tr>
                    <th>Studio</th>
                    <th>{t('Khoảng trùng ICT', 'Overlap Window')}</th>
                    <th>{t('Lịch A', 'Item A')}</th>
                    <th>{t('Lịch B', 'Item B')}</th>
                    <th>{t('Xử lý', 'Action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {conflicts.map((c, idx) => (
                    <tr key={`${c.roomName}-${idx}`}>
                      <td>{c.roomName}</td>
                      <td>{formatDateVn(c.date)} · {formatTimeRangeVn(c.startMinute, c.endMinute)}</td>
                      <td>{c.labelA}</td>
                      <td>{c.labelB}</td>
                      <td>
                        {c.shiftA && canEditShiftStudio(c.shiftA) ? (
                          <button type="button" className="zb" onClick={() => setDetailShift(c.shiftA)}>
                            {t('Mở ca A', 'Inspect Shift A')}
                          </button>
                        ) : (
                          t('Chỉ xem', 'Read-only')
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 5: OPTIMIZE */}
      {tab === 'optimize' && (
        <section className="st40-panel">
          <header>
            <h2>{t('Tạo phương án phân bổ', 'Auto Optimization Proposal')}</h2>
          </header>
          <div className="st40-formrow">
            <select aria-label={t('Đối tượng', 'Target')} className="control" value={autoScope} onChange={e => setAutoScope(e.target.value as 'missing' | 'all' | 'selected')}>
              <option value="missing">{t('Ca chưa có phòng', 'Unassigned shifts')}</option>
              <option value="all">{t('Mọi ca chưa khóa', 'All editable shifts')}</option>
              <option value="selected">{t('Các ca đã chọn', 'Selected shifts')}</option>
            </select>
            <select aria-label={t('Giả lập đóng phòng', 'Simulate closed room')} className="control" value={closedRoom} onChange={e => setClosedRoom(e.target.value)}>
              <option value="">{t('Không đóng phòng', 'No room closed')}</option>
              {rooms.map(r => <option key={r.id} value={r.name}>{r.name}</option>)}
            </select>
            <button type="button" className="zb pri" onClick={runAutoOptimize}>
              {t('Chạy đề xuất', 'Generate Proposal')}
            </button>
          </div>
          <p className="st40-help">{t('Đề xuất chỉ đưa vào bản nháp; bạn có thể kiểm tra và xác nhận tại tab Phân bổ hàng loạt.', 'Proposals stage into draft only; review and commit before persisting.')}</p>
        </section>
      )}

      {/* TAB 6: BOOKINGS */}
      {tab === 'booking' && (
        <section className="st40-panel">
          <header>
            <h2>{t('Lịch đặt tài nguyên', 'Resource Bookings')}</h2>
            <button
              type="button"
              className="zb pri"
              onClick={() => {
                setEditingBooking(null)
                setBookingForm({
                  roomId: rooms[0]?.id ?? '',
                  brandName: V40_BRAND_NAMES[0],
                  date: fromDate,
                  startHm: '10:00',
                  endHm: '12:00',
                  status: 'confirmed',
                  notes: '',
                })
                setBookingModalOpen(true)
              }}
            >
              {t('Đặt phòng / thiết bị', 'New Booking')}
            </button>
          </header>
          <div className="st40-table">
            <table>
              <thead>
                <tr>
                  <th>Studio</th>
                  <th>{t('Thương hiệu', 'Brand')}</th>
                  <th>{t('Thời gian ICT', 'Time ICT')}</th>
                  <th>{t('Trạng thái', 'Status')}</th>
                  <th>{t('Ghi chú', 'Notes')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {bookings.map(b => (
                  <tr key={b.id}>
                    <td><strong>{b.roomName}</strong></td>
                    <td>{b.brandName}</td>
                    <td>{formatDateVn(b.date)} · {formatTimeRangeVn(b.startMinute, b.endMinute)}</td>
                    <td>
                      <span className={`st40-chip ${b.status === 'confirmed' ? 'green' : b.status === 'pending' ? 'amber' : ''}`}>
                        {b.status}
                      </span>
                    </td>
                    <td>{b.notes || '—'}</td>
                    <td>
                      {b.status !== 'cancelled' && (
                        <div className="st40-actions">
                          <button
                            type="button"
                            className="zb"
                            onClick={() => {
                              setEditingBooking(b)
                              setBookingForm({
                                roomId: b.roomId,
                                brandName: b.brandName,
                                date: b.date,
                                startHm: formatMinutesHm(b.startMinute),
                                endHm: formatMinutesHm(b.endMinute),
                                status: b.status,
                                notes: b.notes,
                              })
                              setBookingModalOpen(true)
                            }}
                          >
                            {t('Sửa', 'Edit')}
                          </button>
                          <button type="button" className="zb" onClick={() => void handleCancelBooking(b)}>
                            {t('Hủy', 'Cancel')}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 7: ANALYTICS */}
      {tab === 'analytics' && (
        <section className="st40-panel">
          <header>
            <h2>{t('Sử dụng phòng & công suất', 'Room Capacity Analytics')}</h2>
            <button type="button" className="zb" onClick={exportStudioWorkbook}>{t('Xuất Excel', 'Export')}</button>
          </header>
          <div className="st40-table">
            <table>
              <thead>
                <tr>
                  <th>Studio</th>
                  <th>{t('Số lịch', 'Items')}</th>
                  <th>{t('Giờ sử dụng', 'Used Hours')}</th>
                  <th>{t('Khả dụng', 'Available')}</th>
                  <th>{t('Tỷ lệ (%)', 'Utilization')}</th>
                  <th>{t('Trùng lịch', 'Conflicts')}</th>
                </tr>
              </thead>
              <tbody>
                {roomStats.map(rs => (
                  <tr key={rs.room.id}>
                    <td><strong>{rs.room.name}</strong></td>
                    <td>{rs.shiftsCount}</td>
                    <td>{(rs.busyMinutes / 60).toFixed(1)} h</td>
                    <td>{(rs.availableMinutes / 60).toFixed(1)} h</td>
                    <td>
                      <div className="st40-meter"><i style={{ width: `${rs.ratio}%` }} /></div> {Math.round(rs.ratio)}%
                    </td>
                    <td>{rs.clashes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 8: HISTORY */}
      {tab === 'history' && (
        <section className="st40-panel">
          <header>
            <h2>{t('Nhật ký phân bổ Studio', 'Studio Audit History')}</h2>
          </header>
          <div className="st40-table">
            <table>
              <thead>
                <tr>
                  <th>{t('Thời gian', 'Timestamp')}</th>
                  <th>{t('Người thực hiện', 'Actor')}</th>
                  <th>{t('Hành động', 'Action')}</th>
                  <th>{t('Tóm tắt', 'Summary')}</th>
                </tr>
              </thead>
              <tbody>
                {(auditsQuery.data ?? [])
                  .filter(a => a.module === 'studio' || a.module === 'calendar' || a.module === 'shifts')
                  .slice(0, 30)
                  .map(log => (
                    <tr key={log.id}>
                      <td>{log.timestampIso.slice(0, 16).replace('T', ' ')}</td>
                      <td>{log.actorName} ({log.actorRole})</td>
                      <td>{log.action}</td>
                      <td>{[log.targetId, log.beforeSummary, log.afterSummary].filter(Boolean).join(' · ')}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 9: DIRECTORY */}
      {tab === 'directory' && (
        <section className="st40-panel">
          <header>
            <h2>{t('Danh mục phòng & thiết bị', 'Studio Resource Directory')}</h2>
          </header>
          <div className="st40-table">
            <table>
              <thead>
                <tr>
                  <th>{t('Tên phòng', 'Room')}</th>
                  <th>{t('Vị trí', 'Location')}</th>
                  <th>{t('Sức chứa', 'Capacity')}</th>
                  <th>{t('Thiết bị', 'Equipment')}</th>
                  <th>{t('Trạng thái', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {rooms.map(r => (
                  <tr key={r.id}>
                    <td><strong>{r.name}</strong></td>
                    <td>{r.location}</td>
                    <td>{r.capacity} {t('người', 'ppl')}</td>
                    <td>{r.equipment.join(', ')}</td>
                    <td>
                      <span className={`st40-chip ${r.status === 'active' ? 'green' : 'amber'}`}>
                        {r.status === 'active' ? t('Sẵn sàng', 'Active') : t('Bảo trì', 'Maintenance')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* DRAFT REVIEW MODAL */}
      <V40Dialog
        open={reviewOpen}
        title={t('Xem trước lô phân bổ phòng', 'Review Studio Allocation Batch')}
        subtitle={t(`${draftCount} ca thay đổi`, `${draftCount} modified shifts`)}
        onClose={() => setReviewOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setReviewOpen(false)}>{t('Đóng', 'Close')}</button>
            <button type="button" className="btn primary" disabled={updateShiftMut.pending} onClick={() => void handleCommitDrafts()}>
              {t('Áp dụng lô', 'Commit Batch')}
            </button>
          </>
        }
      >
        <div className="stack">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Ca', 'Shift')}</th>
                  <th>{t('Trước', 'Before')}</th>
                  <th>{t('Sau', 'After')}</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(draft).map(([sid, entry]) => {
                  const s = allShifts.find(x => x.id === sid)
                  return (
                    <tr key={sid}>
                      <td>{s ? `${s.brandName} · ${s.code}` : sid}</td>
                      <td>{s?.studio || '—'}</td>
                      <td><strong>{entry.roomName || t('Bỏ phòng', 'Unassigned')}</strong></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <label className="field">
            <span>{t('Lý do thay đổi (tối thiểu 4 ký tự)', 'Change reason (min 4 chars)')}</span>
            <textarea
              className="control"
              rows={2}
              value={reviewReason}
              onChange={e => setReviewReason(e.target.value)}
              placeholder={t('Tối ưu studio khung tối…', 'Optimizing evening studio usage…')}
            />
          </label>
        </div>
      </V40Dialog>

      {/* BOOKING MODAL */}
      <V40Dialog
        open={bookingModalOpen}
        title={editingBooking ? t('Sửa đặt phòng', 'Edit Studio Booking') : t('Đặt phòng / tài nguyên', 'Book Studio Resource')}
        subtitle={t('Kiểm tra trùng giờ tự động với ca và booking hiện hành.', 'Automatically validates against existing shifts and bookings.')}
        onClose={() => setBookingModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setBookingModalOpen(false)}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" form="v40-booking-form" className="btn primary" disabled={upsertBookingMut.pending}>
              {t('Lưu đặt chỗ', 'Save Booking')}
            </button>
          </>
        }
      >
        <form id="v40-booking-form" className="form-grid" onSubmit={e => void handleSaveBooking(e)}>
          <label className="field">
            <span>{t('Phòng Studio', 'Room')}</span>
            <select className="control" value={bookingForm.roomId} onChange={e => setBookingForm(p => ({ ...p, roomId: e.target.value }))}>
              {rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>{t('Thương hiệu', 'Brand')}</span>
            <select className="control" value={bookingForm.brandName} onChange={e => setBookingForm(p => ({ ...p, brandName: e.target.value }))}>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          <label className="field">
            <span>{t('Ngày', 'Date')}</span>
            <input type="date" className="control" required value={bookingForm.date} onChange={e => setBookingForm(p => ({ ...p, date: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Trạng thái', 'Status')}</span>
            <select className="control" value={bookingForm.status} onChange={e => setBookingForm(p => ({ ...p, status: e.target.value as V40StudioBooking['status'] }))}>
              <option value="confirmed">confirmed</option>
              <option value="pending">pending</option>
            </select>
          </label>
          <label className="field">
            <span>{t('Bắt đầu ICT', 'Start ICT')}</span>
            <input type="time" className="control" required value={bookingForm.startHm} onChange={e => setBookingForm(p => ({ ...p, startHm: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Kết thúc ICT', 'End ICT')}</span>
            <input type="time" className="control" required value={bookingForm.endHm} onChange={e => setBookingForm(p => ({ ...p, endHm: e.target.value }))} />
          </label>
          <label className="field full">
            <span>{t('Ghi chú / Brief', 'Notes')}</span>
            <textarea className="control" rows={2} value={bookingForm.notes} onChange={e => setBookingForm(p => ({ ...p, notes: e.target.value }))} />
          </label>
        </form>
      </V40Dialog>

      <V40ShiftDetailModal
        shift={detailShift}
        onClose={() => {
          setDetailShift(null)
          void shiftsQuery.retry()
        }}
      />
          </div>
        </div>
      </div>
    </V40MainFrame>
  )
}
