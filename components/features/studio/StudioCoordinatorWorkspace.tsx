'use client'

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Fragment, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import {
  computeOccupancyIntervals, computeStudioCapacityMetrics, detectStudioConflicts, formatClockMinute,
  isShiftRoomEditable, normalizeRoomName, suggestStudioAllocations, validateStudioRoomRules,
  type StudioBookingRecord, type StudioRoomRecord, type StudioShiftSummary,
} from '@/lib/studio/v40StudioEngine'
import { type StudioBookingKind, type StudioCommand } from '@/lib/studio/v40StudioSchemas'
import { StudioAnalytics, StudioCapacityTable, hours, money } from './StudioCapacity'
import { bookingLabels, StudioBookingEditor, StudioRoomEditor, StudioShiftDetail } from './StudioEditors'
import { StudioButton, StudioChip, StudioDialog, StudioPanel, StudioTable } from './StudioPrimitives'
import { StudioTimeline, type Occupancy } from './StudioTimeline'
import { exportStudioFile, importStudioFile, parseStudioText, prepareStudioImport } from './studioFiles'
import { addDays, getToday, ict, localInput, useStudio, type StudioEvent, type StudioPlan } from './useStudio'
import './studio-v40.css'

const tabs = [
  ['overview', 'Tổng quan'], ['schedule', 'Lịch phòng'], ['bulk', 'Phân bổ hàng loạt'], ['conflicts', 'Xung đột'],
  ['optimize', 'Tối ưu phân bổ'], ['booking', 'Đặt phòng'], ['analytics', 'Phân tích công suất'],
  ['history', 'Lịch sử'], ['catalog', 'Danh mục & cấu hình'],
] as const
type Tab = (typeof tabs)[number][0]
type DateMode = 'day' | 'week' | 'range'
type Group = 'all' | 'assigned' | 'missing' | 'conflict'
type Draft = Map<string, { room: string | null; version?: number; shift: StudioShiftSummary }>
type Filters = { brand: string; room: string; platform: string; status: string; kind: string; query: string }
const noFilters: Filters = { brand: '', room: '', platform: '', status: '', kind: '', query: '' }
const statusLabels: Record<string, string> = {
  scheduled: 'Theo lịch', preparing: 'Chuẩn bị', live: 'Đang live', paused: 'Tạm dừng', completed: 'Hoàn thành', cancelled: 'Đã hủy',
}
type Modal =
  | { type: 'filter' | 'views' | 'review' | 'discard' | 'paste' | 'savePlan' | 'same' | 'swap' }
  | { type: 'bookingEdit'; item?: StudioBookingRecord; kind?: StudioBookingKind; roomId?: string }
  | { type: 'bookingDetail' | 'cancelBooking'; item: StudioBookingRecord }
  | { type: 'room'; item?: StudioRoomRecord }
  | { type: 'shift'; item: StudioShiftSummary }
  | { type: 'event' | 'undo'; item: StudioEvent }
  | { type: 'loadPlan' | 'archivePlan'; item: StudioPlan }

type SavedView = { name: string; filters: Filters; from: string; to: string; tab: Tab }

function PageLink({ children, href }: { children: ReactNode; href: string }) {
  return <Link href={href} className="sv40-button">{children}</Link>
}

export function StudioLoading() {
  return <section className="studio-v40" role="status"><p className="sv40-empty">Đang tải Điều phối Studio…</p></section>
}

function RestrictedStudio() {
  return <div className="studio-v40" data-testid="studio-restricted-banner">
    <StudioPanel title="Không có quyền điều phối Studio">
      <p>Điều phối Studio dành cho Admin và Leader có quyền quản lý ca.</p>
      <div className="sv40-actions"><PageLink href="/calendar?tab=mine">Mở Lịch trình của tôi</PageLink><PageLink href="/">Quay lại Tổng quan</PageLink></div>
    </StudioPanel>
  </div>
}

export function StudioCoordinatorWorkspace({startToday=false}:{startToday?:boolean}) {
  const { currentUser, loading } = useCurrentUser()
  if (loading) return <StudioLoading />
  const permission = resolveSystemPermission(currentUser)
  if (!currentUser || !hasPermission(currentUser, 'shifts.assign_staff')) return <RestrictedStudio />
  return <StudioPlanner startToday={startToday} key={currentUser.id} actor={currentUser.id} isAdmin={permission === 'admin'} exportAllowed={hasPermission(currentUser, 'shifts.export')} />
}

function StudioPlanner({ actor, isAdmin, exportAllowed, startToday }: { startToday:boolean; actor: string; isAdmin: boolean; exportAllowed: boolean }) {
  const router = useRouter()
  const params = useSearchParams()
  const tab = tabs.find(([id]) => id === params.get('tab'))?.[0] ?? 'overview'
  const [today] = useState(getToday)
  const [period, setPeriod] = useState({ from: today, to: startToday ? today : addDays(today, 6) })
  const { from, to } = period
  const [mode, setMode] = useState<DateMode>(startToday ? 'day' : 'week')
  const [now, setNow] = useState(Date.now)
  const [filters, setFilters] = useState(noFilters)
  const [draft, setDraft] = useState<Draft>(() => new Map())
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [group, setGroup] = useState<Group>('all')
  const [page, setPage] = useState(0)
  const [size, setSize] = useState(25)
  const [eventPage, setEventPage] = useState(0)
  const [planPage, setPlanPage] = useState(0)
  const [horizon, setHorizon] = useState(7)
  const [strategy, setStrategy] = useState<'layout' | 'balance' | 'cost'>('layout')
  const [scope, setScope] = useState<'missing' | 'selected' | 'all'>('missing')
  const [closingRoom, setClosingRoom] = useState('')
  const [unplaced, setUnplaced] = useState<{ shiftId: string; reason: string }[]>([])
  const [modal, setModal] = useState<Modal | null>(null)
  const [notice, setNotice] = useState('')
  const [dateError, setDateError] = useState('')
  const [paste, setPaste] = useState('')
  const [importIssues, setImportIssues] = useState<string[]>([])
  const [views, setViews] = useState<SavedView[]>([])
  const [importBusy, setImportBusy] = useState(false)
  const studio = useStudio(from, to, eventPage, planPage)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  function openTab(next: Tab) {
    const search = new URLSearchParams(params.toString())
    search.set('tab', next)
    router.replace(`/resources?${search}`, { scroll: false })
  }

  function changePeriod(start: string, end: string, nextMode: DateMode) {
    const distance = Date.parse(ict(end)) - Date.parse(ict(start))
    if (!Number.isFinite(distance) || distance < 0 || distance > 30 * 86_400_000) {
      setDateError('Chọn khoảng ngày hợp lệ, tối đa 31 ngày.')
      return
    }
    setDateError('')
    setPeriod({ from: start, to: end })
    setMode(nextMode)
    setPage(0)
  }

  function move(step: number) {
    const span = (Date.parse(ict(to)) - Date.parse(ict(from))) / 86_400_000 + 1
    changePeriod(addDays(from, step * span), addDays(to, step * span), mode)
  }

  function changeMode(next: DateMode) {
    const end = next === 'day' ? from : next === 'week' ? addDays(from, 6) : to
    changePeriod(from, end, next)
  }

  function filter(next: Filters) {
    setFilters(next)
    setPage(0)
  }

  function openBulk(next: Group) {
    setGroup(next)
    setPage(0)
    openTab('bulk')
  }

  function openDay(date: string) {
    changePeriod(date, date, 'day')
    openTab('schedule')
  }

  function focusRoom(name: string) {
    filter({ ...filters, room: name })
    openTab('schedule')
  }

  function readViews() {
    try { setViews(JSON.parse(window.localStorage.getItem(`ada-v40-studio-views:${actor}`) ?? '[]') as SavedView[]) }
    catch { setViews([]) }
    setModal({ type: 'views' })
  }

  function saveViews(next: SavedView[]) {
    try {
      window.localStorage.setItem(`ada-v40-studio-views:${actor}`, JSON.stringify(next))
      setViews(next)
    } catch { setNotice('Không lưu được bộ lọc trên trình duyệt này.') }
  }

  function updateDraft(changes: { shift: StudioShiftSummary; room: string | null }[], replace = false) {
    setDraft((current) => {
      const next = replace ? new Map() as Draft : new Map(current)
      for (const { shift, room } of changes) {
        if ((shift.studio || null) === room) next.delete(shift.id)
        else next.set(shift.id, { room, version: next.get(shift.id)?.version ?? shift.version, shift })
      }
      return next
    })
  }

  if (studio.restricted) return <RestrictedStudio />
  if (!studio.data) {
    return studio.error ? <div className="studio-v40">
      <StudioPanel title="Điều phối Studio" actions={<StudioButton onClick={studio.reload}>Thử lại</StudioButton>}>
        <p className="sv40-error" role="alert">{studio.error}</p>
      </StudioPanel>
    </div> : <StudioLoading />
  }
  const data = studio.data
  const controlsDisabled = studio.loading || studio.saving || Boolean(studio.error)
  const canExport = data.canExport ?? exportAllowed
  const brandName = (id: string | null) => id ? data.brands.find((item) => item.id === id)?.name ?? id : 'Dùng chung'
  const platformName = (id: string) => data.platforms.find((item) => item.id === id)?.name ?? id
  const startIso = ict(from)
  const endIso = ict(addDays(to, 1))
  const start = Date.parse(startIso)
  const end = Date.parse(endIso)
  const matchesRoom = (value: string | null | undefined) => !filters.room || (filters.room === '__none__' ? !value : normalizeRoomName(value) === normalizeRoomName(filters.room))
  const matchesQuery = (value: string) => value.toLocaleLowerCase('vi').includes(filters.query.trim().toLocaleLowerCase('vi'))
  const roomFor = (shift: StudioShiftSummary) => draft.has(shift.id) ? draft.get(shift.id)!.room : shift.studio || null
  const matchesShift = (shift: StudioShiftSummary) => (!filters.brand || shift.brand_id === filters.brand)
    && (!filters.platform || shift.platform_id === filters.platform) && (!filters.status || shift.status === filters.status)
    && (!filters.kind || filters.kind === 'live') && matchesRoom(roomFor(shift))
    && matchesQuery([shift.id, shift.title, brandName(shift.brand_id), platformName(shift.platform_id), roomFor(shift)].join(' '))
  const rows = data.shifts.filter((shift) => Date.parse(shift.start_at) < end && Date.parse(shift.end_at) > start && matchesShift(shift))
  const activeRows = rows.filter((shift) => shift.status !== 'cancelled')
  const waiting = activeRows.filter((shift) => !roomFor(shift))
  const activeKeys = new Set(activeRows.map((shift) => `shift:${shift.id}`))
  const rooms = data.rooms.filter((room) => (filters.room === '__none__' || matchesRoom(room.name))
    && (!filters.brand || !room.brand_id || filters.brand === room.brand_id))
  const roomName = (id: string) => data.rooms.find((room) => room.id === id)?.name ?? id
  const bookings = data.bookings.filter((item) => Date.parse(item.start_at) < end && Date.parse(item.end_at) > start
    && matchesRoom(roomName(item.room_id)) && (!filters.brand || !item.brand_id || filters.brand === item.brand_id)
    && (!filters.kind || filters.kind === item.kind) && matchesQuery(`${item.title} ${roomName(item.room_id)} ${item.notes ?? ''}`))
  const capacityBlocks = data.bookings.filter((item) => item.kind === 'maintenance' || item.kind === 'blocked')
  const draftRooms = new Map([...draft].map(([id, value]) => [id, value.room]))
  const allIntervals = computeOccupancyIntervals(data.shifts, data.rooms, data.bookings, draftRooms)
  const visibleKeys = new Set([...activeKeys, ...bookings.map((item) => `booking:${item.id}`)])
  const intervals = allIntervals.filter((item) => visibleKeys.has(item.key))
  const byKey = new Map(allIntervals.map((item) => [item.key, item]))
  const timelineRooms = [...rooms, ...[...new Set(intervals.map((item) => item.roomName))]
    .filter((name) => !data.rooms.some((room) => normalizeRoomName(room.name) === normalizeRoomName(name)))
    .map((name) => ({ id: `unlisted:${name}`, name, ready: false }))]
  const allConflicts = detectStudioConflicts(data.shifts, data.rooms, data.bookings, draftRooms)
  const overlaps = allConflicts.filter((pair) => pair.overlapStartMs < end && pair.overlapEndMs > start && (visibleKeys.has(pair.firstKey) || visibleKeys.has(pair.secondKey)))
  const draftConflicts = new Map<string, string>()
  for (const pair of allConflicts) {
    draftConflicts.set(pair.firstKey, pair.secondLabel)
    draftConflicts.set(pair.secondKey, pair.firstLabel)
  }
  const conflictKeys = new Set(overlaps.flatMap((pair) => [pair.firstKey, pair.secondKey]))
  const validationBookings = data.bookings
  const violations = activeRows.filter((shift) => isShiftRoomEditable(shift) && roomFor(shift)).flatMap((shift) => {
    const errors = validateStudioRoomRules(shift, roomFor(shift), data.rooms)
    return errors.length ? [{ shift, errors }] : []
  })
  const draftReview = [...draft].map(([id, value]) => {
    const shift = data.shifts.find((item) => item.id === id)
    let errors: string[]
    if (!shift) errors = ['Ca không có trong dữ liệu hiện tại. Chọn lại kỳ của ca.']
    else if (value.version === undefined || value.version !== shift.version) errors = ['Phiên bản ca đã thay đổi. Bỏ dòng nháp và chọn lại phòng.']
    else if (!isShiftRoomEditable(shift)) errors = ['Ca không còn ở trạng thái cho phép phân phòng.']
    else {
      errors = validateStudioRoomRules(shift, value.room, data.rooms)
      const conflict = draftConflicts.get(`shift:${id}`)
      if (conflict) errors.push(`Trùng lịch phòng (${conflict}).`)
    }
    return { id, ...value, errors }
  })
  const hasDraftErrors = draftReview.some((item) => item.errors.length)
  const metrics = computeStudioCapacityMetrics({
    rooms, shifts: activeRows, bookings: [...new Map([...bookings, ...capacityBlocks].map((item) => [item.id, item])).values()],
    windowStartIso: startIso, windowEndIso: endIso, draftAssignments: draftRooms,
  })
  const availableMinutes = metrics.reduce((sum, item) => sum + item.availableMinutes, 0)
  const busyMinutes = metrics.reduce((sum, item) => sum + item.busyMinutes, 0)
  const closedCount = rooms.filter((room) => !room.ready).length
  const recordRows = activeRows.filter((shift) => group === 'all' || (group === 'assigned' && shift.studio)
    || (group === 'missing' && !shift.studio) || (group === 'conflict' && (conflictKeys.has(`shift:${shift.id}`) || violations.some((item) => item.shift.id === shift.id))))
  const currentPage = Math.min(page, Math.max(0, Math.ceil(recordRows.length / size) - 1))
  const pageRows = recordRows.slice(currentPage * size, (currentPage + 1) * size)
  const selectedRows = [...selected].map((id) => data.shifts.find((item) => item.id === id)).filter((item): item is StudioShiftSummary => Boolean(item && isShiftRoomEditable(item)))
  const eligible = recordRows.filter((shift) => isShiftRoomEditable(shift))
  const validDraft = draft.size > 0 && draft.size <= 500 && !hasDraftErrors
  const compare = tab === 'optimize' && draft.size > 0 ? {
    overlaps: detectStudioConflicts(data.shifts, data.rooms, data.bookings).filter((pair) => pair.overlapStartMs < end
      && pair.overlapEndMs > start && (visibleKeys.has(pair.firstKey) || visibleKeys.has(pair.secondKey))).length,
    minutes: computeStudioCapacityMetrics({
      rooms, shifts: activeRows, bookings: [...new Map([...bookings, ...capacityBlocks].map((item) => [item.id, item])).values()],
      windowStartIso: startIso, windowEndIso: endIso,
    }).reduce((sum, item) => sum + item.busyMinutes, 0),
  } : null

  const close = () => setModal(null)
  const open = (next: Modal) => { setNotice(''); setModal(next) }
  const openShift = (item: StudioShiftSummary) => open({ type: 'shift', item })
  const openItem = (item: Occupancy) => {
    if (item.shift) openShift(item.shift)
    if (item.booking) open({ type: 'bookingDetail', item: item.booking })
  }
  const assign = (id: string, room: string | null) => {
    if (controlsDisabled) return
    const shift = data.shifts.find((item) => item.id === id)
    if (!shift || !isShiftRoomEditable(shift)) return
    updateDraft([{ shift, room }])
  }
  const setSelectedId = (id: string, value: boolean) => setSelected((current) => {
    const next = new Set(current)
    if (value) next.add(id)
    else next.delete(id)
    return next
  })

  async function execute(command: StudioCommand, message: string) {
    if (!controlsDisabled && await studio.run(command, message)) { close(); return true }
    return false
  }

  async function commit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const reason = String(fields.get('reason') ?? '').trim()
    if (!validDraft || !fields.has('confirm')) return
    if (reason.length < 4) { setNotice('Nhập ít nhất 4 ký tự cho lý do thay đổi.'); return }
    if (await execute({
      operation: 'batch_assign',
      payload: {
        assignments: draftReview.map((item) => ({ shift_id: item.id, studio: item.room })),
        expected_versions: Object.fromEntries(draftReview.map((item) => [item.id, item.version!])),
        reason,
      },
    }, `Đã lưu phân bổ ${draft.size} ca.`)) {
      setDraft(new Map())
      setSelected(new Set())
    }
  }

  function suggest() {
    const occurrences = new Set([
      ...conflictKeys, ...violations.map(({ shift }) => `shift:${shift.id}`),
    ])
    const targets = activeRows.filter((shift) => scope === 'all' || (scope === 'selected' && selected.has(shift.id))
      || (scope === 'missing' && (!roomFor(shift) || occurrences.has(`shift:${shift.id}`) || (closingRoom && roomFor(shift) === closingRoom))))
    const result = suggestStudioAllocations({
      shifts: targets, strategy, onlyMissingOrConflicted: false,
      rooms: data.rooms, candidateRoomNames: new Set(data.rooms.filter((room) => room.name !== closingRoom).map((room) => room.name)),
      allShifts: data.shifts, bookings: validationBookings, existingDraft: draftRooms,
    })
    updateDraft(targets.flatMap((shift) => result.proposed.has(shift.id) ? [{ shift, room: result.proposed.get(shift.id)! }] : []))
    setUnplaced(result.unplacedReasons)
    setNotice(targets.length ? `Đề xuất cho ${result.proposed.size} ca · ${result.unplacedReasons.length} ca chưa có phương án.` : 'Không có ca phù hợp với phạm vi đã chọn.')
  }

  async function importRows(read: () => Promise<unknown[][]>) {
    setImportBusy(true)
    try {
      const { changes, issues } = prepareStudioImport(await read(), data.shifts, selectedRows, data.rooms)
      setImportIssues(issues)
      if (changes.length) updateDraft(changes)
      setNotice(changes.length ? `Đã đưa ${changes.length} ca hợp lệ vào bản nháp.` : 'Chưa có dòng hợp lệ được nạp.')
      return changes.length > 0 && !issues.length
    } catch (error) {
      setImportIssues([error instanceof Error ? error.message : 'Không đọc được dữ liệu.'])
      return false
    } finally { setImportBusy(false) }
  }

  async function download(csv: boolean, template = false) {
    try {
      const schedule = [
        ['shift_id', 'studio', 'Ngày', 'Thương hiệu', 'Nền tảng', 'Bắt đầu', 'Kết thúc', 'Trạng thái'],
        ...rows.map((shift) => [shift.id, roomFor(shift), shift.date, brandName(shift.brand_id), platformName(shift.platform_id), shift.start_time, shift.end_time, statusLabels[shift.status] ?? shift.status]),
      ]
      await exportStudioFile({
        'Lịch ca': schedule,
        ...(!template ? {
          'Công suất': [['Studio', 'Ca', 'Giờ chiếm', 'Giờ khả dụng', 'Sử dụng %'], ...metrics.map((item) => [item.roomName, item.shiftCount, item.busyMinutes / 60, item.availableMinutes / 60, item.utilizationPct])],
          'Xung đột': [['Studio', 'Từ ICT', 'Đến ICT', 'Lịch A', 'Lịch B'], ...overlaps.map((item) => [item.roomName, localInput(new Date(item.overlapStartMs).toISOString()), localInput(new Date(item.overlapEndMs).toISOString()), item.firstLabel, item.secondLabel])],
        } : {}),
      }, `studio-${template ? 'phan-bo' : 'lich'}-${from}`, csv)
    } catch { setNotice('Không xuất được tệp Studio. Vui lòng thử lại.') }
  }

  const reviewButton = (id?: string) => <StudioButton className="pri" data-testid={id} disabled={!draft.size || controlsDisabled} onClick={() => open({ type: 'review' })}>Kiểm tra bản nháp ({draft.size})</StudioButton>
  const shiftLink = (shift: StudioShiftSummary) => <StudioButton className="link" onClick={() => openShift(shift)}>{shift.title || brandName(shift.brand_id)}</StudioButton>
  const roomSelect = (shift: StudioShiftSummary) => {
    const name = roomFor(shift)
    return <select aria-label={`Chọn phòng cho ca ${shift.id}`} value={name ?? ''} disabled={controlsDisabled} onChange={(event) => assign(shift.id, event.target.value || null)}>
      <option value="">Chưa phân phòng</option>
      {name && !data.rooms.some((room) => room.name === name) && <option value={name}>{name}</option>}
      {data.rooms.map((room) => <option key={room.id} value={room.name} disabled={!room.ready || Boolean(room.brand_id && room.brand_id !== shift.brand_id)}>{room.name}</option>)}
    </select>
  }
  const conflictTable = <StudioTable label="Xung đột trong kỳ" columns={['Studio', 'Khoảng trùng ICT', 'Lịch A', 'Lịch B', 'Thời lượng', 'Xử lý']}
    rows={overlaps.map((item) => {
      const keys = [item.firstKey, item.secondKey]
      const links = keys.map((key, i) => {
        const interval = byKey.get(key)
        const label = i === 0 ? item.firstLabel : item.secondLabel
        return interval ? <StudioButton className="link" onClick={() => openItem(interval)}>{label}</StudioButton> : label
      })
      return { id: `${item.firstKey}/${item.secondKey}`, cells: [
        <StudioButton key="room" className="link" onClick={() => focusRoom(item.roomName)}>{item.roomName}</StudioButton>,
        `${localInput(new Date(item.overlapStartMs).toISOString()).replace('T', ' ')} – ${localInput(new Date(item.overlapEndMs).toISOString()).replace('T', ' ')}`,
        ...links, <StudioChip key="duration" tone="danger">{Math.ceil((item.overlapEndMs - item.overlapStartMs) / 60_000)} phút</StudioChip>,
        <div key="actions" className="sv40-actions">{keys.map((key) => {
          const shift = byKey.get(key)?.shift
          return shift && isShiftRoomEditable(shift) ? <StudioButton key={key} onClick={() => openShift(shift)}>Đổi phòng · {shift.id}</StudioButton> : null
        })}</div>,
      ] }
    })} />
  const timeline = (compact: boolean) => <StudioTimeline {...{ from, to, now, intervals, conflictKeys, waiting, compact }}
    rooms={timelineRooms} dateMode={mode} onMode={changeMode} onDetail={openItem} onShift={openShift} onAssign={assign} onBulk={() => openBulk('missing')} review={reviewButton()} />
  const savedPlans = <StudioPanel title="Phương án đã lưu">
    <StudioTable label="Phương án đã lưu" columns={['Tên', 'Tạo lúc ICT', 'Số ca', 'Thao tác']}
      rows={data.plans.map((item) => ({ id: item.id, cells: [item.name, localInput(item.created_at).replace('T', ' '), item.assignments.length,
        <div key="actions" className="sv40-actions"><StudioButton onClick={() => open({ type: 'loadPlan', item })}>Mở</StudioButton>
          {(isAdmin || !item.created_by || item.created_by === actor) && <StudioButton disabled={controlsDisabled} onClick={() => open({ type: 'archivePlan', item })}>Lưu trữ</StudioButton>}
        </div>,
      ] }))} />
    <div className="sv40-pager"><StudioButton disabled={!planPage || studio.loading} onClick={() => setPlanPage(planPage - 1)}>Trang trước</StudioButton>
      <StudioButton disabled={!data.pagination?.plans?.hasMore || studio.loading} onClick={() => setPlanPage(planPage + 1)}>Trang sau</StudioButton></div>
  </StudioPanel>
  const filterOptions = [
    ['brand', 'Thương hiệu', data.brands.map((item) => [item.id, item.name])],
    ['room', 'Studio', [['__none__', 'Chưa có phòng'], ...data.rooms.map((item) => [item.name, item.name]), ...timelineRooms.filter((room) => room.id.startsWith('unlisted:')).map((room) => [room.name, room.name])]],
    ['platform', 'Nền tảng', data.platforms.map((item) => [item.id, item.name])],
    ['status', 'Trạng thái ca', Object.entries(statusLabels)],
    ['kind', 'Hoạt động', Object.entries(bookingLabels)],
  ] as const
  const filterLabels = filterOptions.flatMap(([key, label, options]) => filters[key] ? [`${label}: ${options.find(([value]) => value === filters[key])?.[1] ?? filters[key]}`] : [])
  if (filters.query) filterLabels.push(`Tìm: ${filters.query}`)

  return <div className="studio-v40" data-testid="studio-coordinator-workspace" aria-busy={studio.loading}>
    <div className="sv40-heading"><h1>Điều phối Studio</h1><div className="sv40-actions">
      <PageLink href="/calendar">Lịch ca</PageLink><StudioButton className="pri" disabled={controlsDisabled} onClick={() => open({ type: 'bookingEdit' })}>+ Đặt phòng</StudioButton>
    </div></div>
    <nav className="sv40-tabs" aria-label="Điều phối Studio">{tabs.map(([key, label]) => <StudioButton key={key} className={tab === key ? 'on' : ''}
      aria-current={tab === key ? 'page' : undefined} data-testid={`studio-tab-${key}`} onClick={() => openTab(key)}>{label}</StudioButton>)}</nav>
    <div className="sv40-tools">
      <div className="sv40-actions">
        <StudioButton aria-label="Kỳ trước" onClick={() => move(-1)}>‹</StudioButton><StudioButton onClick={() => openDay(getToday())}>Hôm nay</StudioButton>
        <StudioButton aria-label="Kỳ sau" onClick={() => move(1)}>›</StudioButton>
        <input aria-label="Từ ngày" type="date" value={from} onChange={(e) => changePeriod(e.target.value, e.target.value > to ? e.target.value : to, 'range')} />
        <span>–</span><input aria-label="Đến ngày" type="date" value={to} onChange={(e) => changePeriod(from, e.target.value, 'range')} />
        <StudioButton onClick={() => open({ type: 'filter' })}>Bộ lọc{filterLabels.length ? ` (${filterLabels.length})` : ''}</StudioButton><StudioButton onClick={readViews}>Chế độ đã lưu</StudioButton>
      </div>
      <div className="sv40-actions">
        {canExport && <StudioButton disabled={controlsDisabled} onClick={() => void download(false)}>Xuất lịch</StudioButton>}
        <StudioButton disabled={studio.loading || studio.saving} onClick={studio.reload}>Làm mới</StudioButton>
      </div>
    </div>
    {filterLabels.length > 0 && <div className="sv40-chips">{filterLabels.map((label) => <StudioChip key={label}>{label}</StudioChip>)}<StudioButton onClick={() => filter(noFilters)}>Xóa lọc</StudioButton></div>}
    {dateError && <p role="alert" className="sv40-error">{dateError}</p>}
    {studio.loading && <p role="status" className="sv40-help">Đang tải dữ liệu Studio…</p>}
    {studio.error && <p role="alert" className="sv40-error">{studio.error}</p>}
    {notice && !modal && <p role="status" className="sv40-help">{notice}</p>}
    <div className="sv40-kpis">{([
      ['Ca theo lịch', activeRows.length, '', `${rooms.length} phòng trong phạm vi`, () => openBulk('all')],
      ['Đã phân phòng', activeRows.length - waiting.length, 'green', 'Ca có studio', () => openBulk('assigned')],
      ['Chưa có phòng', waiting.length, 'amber', 'Cần phân bổ', () => openBulk('missing')],
      ['Cặp xung đột', overlaps.length, 'red', 'Kể cả đặt chỗ và setup', () => openTab('conflicts')],
      ['Công suất dùng', availableMinutes ? `${(busyMinutes / availableMinutes * 100).toFixed(1)}%` : '—', 'blue', `${hours(busyMinutes)} / ${hours(availableMinutes)}`, () => openTab('analytics')],
      ['Đang live', activeRows.filter((item) => item.status === 'live' || item.status === 'paused').length, '', 'Phiên đang diễn ra', () => openTab('schedule')],
    ] as const).map(([title, value, tone, caption, action]) => <button type="button" key={title} className={`sv40-kpi ${tone}`} onClick={action}><span>{title}</span><b>{value}</b><small>{caption}</small></button>)}</div>
    {draft.size > 0 && <div className="sv40-draft-banner"><b data-testid="studio-draft-badge">{draft.size} thay đổi nháp</b>
      <StudioButton onClick={() => openBulk('all')}>Xem bản nháp</StudioButton><StudioButton onClick={() => open({ type: 'discard' })}>Bỏ nháp</StudioButton>{reviewButton('studio-commit-batch-btn')}
    </div>}
    <div className="sv40-group" aria-label={tabs.find(([key]) => key === tab)?.[1]}>
      {tab === 'overview' && <>
        <div className="sv40-overview-grid">
          <StudioPanel title="Công suất từng phòng" actions={<StudioButton onClick={() => openTab('analytics')}>Xem phân tích</StudioButton>}>
            <StudioCapacityTable metrics={metrics} openRoom={focusRoom} />
          </StudioPanel>
          <StudioPanel title="Cần xử lý" actions={<StudioButton className="pri" onClick={() => openTab('optimize')}>Tự phân phòng</StudioButton>}>
            <div className="sv40-alerts">{([
              [waiting.length, 'amber', 'Ca chưa phân phòng', () => openBulk('missing')],
              [overlaps.length, 'danger', 'Xung đột lịch', () => openTab('conflicts')],
              [violations.length, 'amber', 'Ca sai cấu hình phòng', () => openTab('conflicts')],
              [closedCount, 'amber', 'Phòng ngưng sử dụng', () => openTab('catalog')],
              [draft.size, 'blue', 'Điều chỉnh chưa lưu', () => openBulk('all')],
            ] as const).map(([count, tone, label, action]) => <StudioButton key={label} onClick={action}><StudioChip tone={tone}>{count}</StudioChip>{label}</StudioButton>)}</div>
            <p className="sv40-help">Tất cả lịch lấy từ cùng bộ lọc. Bản nháp không thay đổi lịch đã lưu.</p>
          </StudioPanel>
        </div>
        {timeline(true)}
        <StudioPanel title="Xung đột trong kỳ" actions={<StudioButton onClick={() => openTab('conflicts')}>Xử lý tất cả</StudioButton>}>{conflictTable}</StudioPanel>
      </>}
      {tab === 'schedule' && timeline(false)}
      {tab === 'bulk' && <>
        <StudioPanel title="Bảng điều phối hàng loạt">
          <div className="sv40-tools">
            <div className="sv40-actions">
              <label>Nhóm ca{' '}<select value={group} onChange={(e) => { setGroup(e.target.value as Group); setPage(0) }}>
                <option value="all">Tất cả ca</option><option value="missing">Chưa phân phòng</option><option value="assigned">Đã phân phòng</option><option value="conflict">Ca trùng phòng</option>
              </select></label>
              <StudioButton disabled={!eligible.length} onClick={() => setSelected((current) => new Set([...current, ...eligible.map((shift) => shift.id)]))}>Chọn tất cả {eligible.length} ca</StudioButton>
              <StudioButton disabled={!selected.size} onClick={() => setSelected(new Set())}>Bỏ chọn</StudioButton>
              <StudioChip tone="blue">{selected.size} đã chọn</StudioChip>
            </div>
            <div className="sv40-actions">
              <StudioButton disabled={!selectedRows.length || controlsDisabled} onClick={() => open({ type: 'same' })}>Gán cùng phòng</StudioButton>
              <StudioButton disabled={controlsDisabled} onClick={() => { setPaste(''); setImportIssues([]); open({ type: 'paste' }) }}>Dán / nhập danh sách</StudioButton>
              <StudioButton disabled={selectedRows.length !== 2 || controlsDisabled} onClick={() => open({ type: 'swap' })}>Hoán đổi phòng</StudioButton>
              <StudioButton disabled={!draft.size || draft.size > 500 || controlsDisabled} onClick={() => open({ type: 'savePlan' })}>Lưu phương án</StudioButton>
              {reviewButton()}
            </div>
          </div>
          <StudioTable label="Điều phối hàng loạt" columns={['Chọn', 'Ca / Brand', 'Ngày giờ ICT', 'Nền tảng', 'Phòng hiện tại', 'Phòng mới', 'Kiểm tra', 'Chi tiết']}
            rows={pageRows.map((shift) => {
              const editable = isShiftRoomEditable(shift)
              const review = draftReview.find((item) => item.id === shift.id)
              return { id: shift.id, cells: [
                <input key="select" type="checkbox" aria-label={`Chọn ca ${shift.id}`} checked={selected.has(shift.id)} disabled={!editable} onChange={(e) => setSelectedId(shift.id, e.target.checked)} />,
                <Fragment key="shift">{shiftLink(shift)}<small>{brandName(shift.brand_id)} · {shift.id}</small></Fragment>,
                `${shift.date} · ${shift.start_time.slice(0, 5)}–${shift.end_time.slice(0, 5)}`, platformName(shift.platform_id), shift.studio || '—',
                editable ? roomSelect(shift) : shift.studio || '—',
                review?.errors.length ? <><StudioChip tone="danger">Cần xử lý</StudioChip><small>{review.errors.join(' · ')}</small><StudioButton onClick={() => setDraft((current) => { const next = new Map(current); next.delete(shift.id); return next })}>Bỏ dòng nháp</StudioButton></>
                  : <StudioChip tone={review ? 'blue' : editable ? '' : 'amber'}>{review ? 'Bản nháp' : editable ? 'Chưa đổi' : 'Đã khóa / lịch cũ'}</StudioChip>,
                <StudioButton key="requirements" onClick={() => openShift(shift)}>Yêu cầu</StudioButton>,
              ] }
            })} />
          <div className="sv40-pager" data-testid="studio-shifts-pagination">{recordRows.length} ca · {currentPage + 1}/{Math.max(1, Math.ceil(recordRows.length / size))}
            <select aria-label="Dòng mỗi trang" value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(0) }}>{[25, 50, 100].map((count) => <option key={count}>{count}</option>)}</select>
            <StudioButton aria-label="Ca trang trước" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>‹</StudioButton>
            <StudioButton aria-label="Ca trang sau" disabled={(currentPage + 1) * size >= recordRows.length} onClick={() => setPage(currentPage + 1)}>›</StudioButton>
          </div>
          <div className="sv40-actions">
            {canExport && <><StudioButton disabled={controlsDisabled} onClick={() => void download(true, true)}>Mẫu CSV</StudioButton>
              <StudioButton data-testid="studio-export-xlsx-btn" disabled={controlsDisabled} onClick={() => void download(false, true)}>Mẫu XLSX</StudioButton></>}
            <label className="sv40-file">Nhập tệp CSV / XLSX<input type="file" accept=".csv,.xlsx" data-testid="studio-import-file-input" disabled={controlsDisabled || importBusy}
              onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void importRows(() => importStudioFile(file)) }} /></label>
          </div>
          {importIssues.length > 0 && <ul className="sv40-error" role="alert">{importIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
        </StudioPanel>
        {savedPlans}
      </>}
      {tab === 'conflicts' && <>
        <StudioPanel title="Xung đột Studio">{conflictTable}</StudioPanel>
        <StudioPanel title={`Ca không phù hợp cấu hình · ${violations.length}`}>
          <StudioTable label="Ca không phù hợp cấu hình" columns={['Studio', 'Ca', 'Ngày', 'Lý do', 'Xử lý']}
            rows={violations.map(({ shift, errors }) => ({ id: shift.id, cells: [roomFor(shift), shiftLink(shift), shift.date, errors.join(' · '), roomSelect(shift)] }))} />
        </StudioPanel>
        <StudioPanel title="Ca chưa phân phòng"><StudioTable label="Ca chưa phân phòng" columns={['Ca', 'Lịch ICT', 'Xử lý']}
          rows={waiting.map((shift) => ({ id: shift.id, cells: [shiftLink(shift), localInput(shift.start_at).replace('T', ' '), isShiftRoomEditable(shift) ? roomSelect(shift) : 'Chỉ xem'] }))} /></StudioPanel>
      </>}
      {tab === 'optimize' && <>
        <StudioPanel title="Tạo phương án phân bổ">
          <div className="sv40-formrow">
            <label>Đối tượng <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
              <option value="missing">Ca chưa phòng & trùng phòng</option><option value="all">Mọi ca chưa khóa</option><option value="selected">Các ca đã chọn</option>
            </select></label>
            <label>Ưu tiên <select value={strategy} onChange={(e) => setStrategy(e.target.value as typeof strategy)}>
              <option value="layout">Giữ phòng & layout</option><option value="balance">Cân bằng tải phòng</option><option value="cost">Chi phí thấp</option>
            </select></label>
            <label>Giả lập đóng phòng <select value={closingRoom} onChange={(e) => setClosingRoom(e.target.value)}>
              <option value="">Không đóng phòng</option>{data.rooms.map((room) => <option key={room.id}>{room.name}</option>)}
            </select></label>
            <StudioButton className="pri" disabled={controlsDisabled} onClick={suggest}>Chạy đề xuất</StudioButton>
          </div>
          <p className="sv40-help">Phương án được tạo trong bản nháp. Kiểm tra cấu hình và xung đột trước khi áp dụng.</p>
          {unplaced.length > 0 && <StudioTable label="Ca chưa có phương án" columns={['Mã ca', 'Lý do']}
            rows={unplaced.map((item) => ({ id: item.shiftId, cells: [item.shiftId, item.reason] }))} />}
        </StudioPanel>
        {savedPlans}
        {draft.size > 0 && <StudioPanel title="So sánh trước / sau" actions={<><StudioButton onClick={() => openBulk('all')}>Mở bảng sửa</StudioButton>{reviewButton()}</>}>
          <StudioTable label="So sánh phương án" columns={['Chỉ tiêu', 'Hiện tại', 'Phương án']} rows={[
            { id: 'assigned', cells: ['Ca có phòng', activeRows.filter((shift) => shift.studio).length, activeRows.length - waiting.length] },
            { id: 'missing', cells: ['Ca chưa phòng', activeRows.filter((shift) => !shift.studio).length, waiting.length] },
            { id: 'conflicts', cells: ['Cặp xung đột', compare?.overlaps ?? 0, overlaps.length] },
            { id: 'busy', cells: ['Giờ sử dụng', hours(compare?.minutes ?? 0), hours(busyMinutes)] },
            { id: 'changed', cells: ['Ca đổi phòng', 0, draft.size] },
          ]} />
        </StudioPanel>}
      </>}
      {tab === 'booking' && <StudioPanel title="Lịch đặt tài nguyên" actions={<>
        <StudioButton className="pri" disabled={controlsDisabled} onClick={() => open({ type: 'bookingEdit' })}>Đặt phòng / thiết bị</StudioButton>
        <StudioButton disabled={controlsDisabled} onClick={() => open({ type: 'bookingEdit', kind: 'maintenance' })}>Đặt thời gian bảo trì</StudioButton><PageLink href="/maintenance">Bảo trì hệ thống</PageLink>
      </>}>
        <StudioTable label="Lịch đặt tài nguyên" columns={['Hoạt động', 'Tài nguyên', 'Thời gian ICT', 'Ca liên kết', 'Trạng thái', 'Thao tác']}
          rows={bookings.map((item) => {
            const shift = data.shifts.find((row) => row.id === item.shift_id)
            return { id: item.id, cells: [
              <Fragment key="booking"><StudioButton className="link" onClick={() => open({ type: 'bookingDetail', item })}>{item.title}</StudioButton><small>{bookingLabels[item.kind]} · v{item.version}</small></Fragment>,
              roomName(item.room_id), `${localInput(item.start_at).replace('T', ' ')} – ${localInput(item.end_at).replace('T', ' ')}`,
              shift ? shiftLink(shift) : item.shift_id || 'Đặt độc lập', <StudioChip key="status" tone={item.status === 'active' ? 'green' : ''}>{item.status === 'active' ? 'Giữ chỗ' : 'Đã hủy'}</StudioChip>,
              <div key="actions" className="sv40-actions"><StudioButton onClick={() => open({ type: 'bookingDetail', item })}>Xem</StudioButton>
                {item.status === 'active' && !item.shift_id && <StudioButton data-testid={`studio-edit-booking-${item.id}`} disabled={controlsDisabled} onClick={() => open({ type: 'bookingEdit', item })}>Sửa</StudioButton>}
                {item.status === 'active' && <StudioButton disabled={controlsDisabled} onClick={() => open({ type: 'cancelBooking', item })}>Hủy đặt chỗ</StudioButton>}</div>,
            ] }
          })} />
      </StudioPanel>}
      {tab === 'analytics' && <StudioAnalytics {...{ from, to, horizon, setHorizon, intervals, rooms, metrics, brandName, platformName, openDay }}
        shifts={activeRows.map((shift) => ({ ...shift, studio: roomFor(shift) }))} forecast={data.shifts.filter((shift) => shift.status !== 'cancelled' && matchesShift(shift) && shift.date > to && shift.date <= addDays(to, horizon))} openRoom={focusRoom} />}
      {tab === 'history' && <StudioPanel title="Nhật ký lần phân bổ" actions={<><PageLink href="/audit">Kiểm toán</PageLink><PageLink href="/notifications">Thông báo</PageLink></>}>
        <StudioTable label="Nhật ký lần phân bổ" columns={['Lúc ICT', 'Người thực hiện', 'Thao tác', 'Lý do', 'Xử lý']}
          rows={data.events.map((item) => ({ id: item.id, cells: [localInput(item.created_at).replace('T', ' '), item.actor_id,
            item.undone_at ? 'Đã hoàn tác' : ({ batch_assign: 'Áp dụng phân bổ', undo_batch: 'Hoàn tác lô',
              room_upsert: 'Cập nhật phòng', booking_upsert: 'Lưu đặt chỗ', booking_cancel: 'Hủy đặt chỗ' } as Record<string, string>)[item.action] ?? item.action, item.reason ?? '—',
            <div key="actions" className="sv40-actions"><StudioButton onClick={() => open({ type: 'event', item })}>Chi tiết</StudioButton>
              {item.action === 'batch_assign' && !item.undone_at && <StudioButton disabled={controlsDisabled} onClick={() => open({ type: 'undo', item })}>Hoàn tác</StudioButton>}</div>,
          ] }))} />
        <div className="sv40-pager" data-testid="studio-events-pagination"><StudioButton disabled={!eventPage || studio.loading} onClick={() => setEventPage(eventPage - 1)}>Trang trước</StudioButton>
          <StudioButton disabled={!data.pagination?.events?.hasMore || studio.loading} onClick={() => setEventPage(eventPage + 1)}>Trang sau</StudioButton></div>
      </StudioPanel>}
      {tab === 'catalog' && <StudioPanel title="Danh mục phòng / tài nguyên" actions={<StudioButton className="pri" disabled={controlsDisabled} onClick={() => open({ type: 'room' })}>Thêm phòng</StudioButton>}>
        <StudioTable label="Danh mục phòng và thiết bị" columns={['Tên', 'Thương hiệu', 'Trạng thái', 'Mở cửa', 'Setup / dọn', 'Layout / thiết bị', 'Đơn giá / giờ', 'Thao tác']}
          rows={rooms.filter((room) => matchesQuery([room.name, room.location, room.layout, ...room.equipment].join(' '))).map((room) => ({ id: room.id, cells: [
            <Fragment key="room"><b>{room.name}</b><small>{room.location || '—'} · v{room.version}</small></Fragment>, brandName(room.brand_id),
            <StudioChip key="status" tone={room.ready ? 'green' : 'amber'}>{room.ready ? 'Sẵn sàng' : 'Tạm ngưng'}</StudioChip>,
            `${formatClockMinute(room.open_minute)}–${formatClockMinute(room.close_minute)}`, `${room.setup_minutes} / ${room.clean_minutes} phút`,
            <Fragment key="equipment">{room.layout || '—'}<small>{room.equipment.join(', ') || '—'}</small></Fragment>, money(room.hourly_cost_vnd),
            <div key="actions" className="sv40-actions"><StudioButton onClick={() => open({ type: 'room', item: room })}>{isAdmin || room.brand_id ? 'Chỉnh sửa' : 'Xem cấu hình'}</StudioButton>
              <StudioButton disabled={controlsDisabled} onClick={() => open({ type: 'bookingEdit', kind: 'maintenance', roomId: room.id })}>Đặt bảo trì</StudioButton></div>,
          ] }))} />
      </StudioPanel>}
    </div>
    {modal?.type === 'filter' && <StudioDialog title="Bộ lọc Studio" close={close}>
      <form className="sv40-form" onSubmit={(e) => {
        e.preventDefault()
        const fields = new FormData(e.currentTarget)
        filter({ brand: String(fields.get('brand')), room: String(fields.get('room')), platform: String(fields.get('platform')),
          status: String(fields.get('status')), kind: String(fields.get('kind')), query: String(fields.get('query')).trim() })
        close()
      }}>
        <div className="sv40-fields">
          {filterOptions.map(([key, label, options]) => <label key={key}>{label}<select name={key} defaultValue={filters[key]}><option value="">Tất cả</option>
            {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>)}
          <label>Tìm ca hoặc tài nguyên<input name="query" defaultValue={filters.query} maxLength={200} /></label>
        </div>
        <div className="sv40-actions"><StudioButton type="submit" className="pri">Áp dụng bộ lọc</StudioButton>
          <StudioButton onClick={() => { filter(noFilters); close() }}>Xóa lọc</StudioButton></div>
      </form>
    </StudioDialog>}
    {modal?.type === 'views' && <StudioDialog narrow title="Chế độ đã lưu" close={close}>
      <form className="sv40-form" onSubmit={(event) => {
        event.preventDefault()
        const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
        if (name) { saveViews([...views.filter((view) => view.name !== name), { name, filters, from, to, tab }]); event.currentTarget.reset() }
      }}>
        <p className="sv40-help">Chế độ lọc lưu theo tài khoản trên trình duyệt này.</p>
        {views.map((view) => <div key={view.name} className="sv40-actions"><b>{view.name}</b>
          <StudioButton onClick={() => { changePeriod(view.from, view.to, 'range'); filter(view.filters); openTab(view.tab); close() }}>Áp dụng</StudioButton>
          <StudioButton onClick={() => saveViews(views.filter((item) => item.name !== view.name))}>Xóa</StudioButton></div>)}
        {notice && <p role="status">{notice}</p>}
        <label>Tên chế độ<input name="name" maxLength={80} required /></label>
        <div><StudioButton type="submit" className="pri">Lưu bộ lọc hiện tại</StudioButton></div>
      </form>
    </StudioDialog>}
    {modal?.type === 'review' && <StudioDialog title="Xem trước lô phân bổ" close={close} busy={studio.saving}>
      <form className="sv40-form" onSubmit={commit}>
        <div className="sv40-review-summary"><StudioChip tone="blue">{draft.size} ca thay đổi</StudioChip>
          <StudioChip tone="green">{draftReview.filter((item) => !item.errors.length).length} hợp lệ</StudioChip></div>
        <StudioTable label="Xem trước lô phân bổ" columns={['Ca', 'Giờ ICT', 'Trước', 'Sau', 'Kết quả']} rows={draftReview.map((item) => ({
          id: item.id, cells: [item.shift.title ?? item.id, localInput(item.shift.start_at).replace('T', ' '), item.shift.studio || 'Chưa phân phòng',
            item.room || 'Chưa phân phòng', item.errors.length ? item.errors.join(' · ') : 'Hợp lệ'],
        }))} />
        {notice && <p className="sv40-error" role="alert">{notice}</p>}
        {draft.size > 500 && <p role="alert" className="sv40-error">Mỗi lô áp dụng tối đa 500 ca.</p>}
        {validDraft && <><label>Lý do thay đổi<textarea name="reason" required minLength={4} maxLength={500} rows={3} /></label>
          <label className="sv40-checkbox"><input name="confirm" type="checkbox" required />Xác nhận thông báo và lưu lịch chính thức</label>
          <div><StudioButton type="submit" className="pri" disabled={controlsDisabled}>Áp dụng lô</StudioButton></div></>}
      </form>
    </StudioDialog>}
    {modal?.type === 'discard' && <StudioDialog title="Bỏ bản nháp" close={close}>
      <p>Bỏ {draft.size} thay đổi chưa lưu?</p><StudioButton className="pri" onClick={() => { setDraft(new Map()); close() }}>Bỏ nháp</StudioButton>
    </StudioDialog>}
    {modal?.type === 'same' && <StudioDialog title={`Gán cùng phòng · ${selectedRows.length} ca`} close={close}>
      <form className="sv40-form" onSubmit={(event) => {
        event.preventDefault()
        const name = String(new FormData(event.currentTarget).get('room') || '')
        updateDraft(selectedRows.map((shift) => ({ shift, room: name || null }))); close()
      }}>
        <label>Studio<select name="room"><option value="">Chưa phân phòng</option>{data.rooms.filter((room) => room.ready).map((room) => <option key={room.id}>{room.name}</option>)}</select></label>
        <div><StudioButton className="pri" type="submit" disabled={controlsDisabled}>Tạo bản nháp</StudioButton></div>
      </form>
    </StudioDialog>}
    {modal?.type === 'swap' && selectedRows.length === 2 && <StudioDialog title="Hoán đổi phòng" close={close}>
      <p>{selectedRows[0].id} · {roomFor(selectedRows[0]) || 'Chưa phân phòng'} ↔ {selectedRows[1].id} · {roomFor(selectedRows[1]) || 'Chưa phân phòng'}</p>
      <StudioButton className="pri" disabled={controlsDisabled} onClick={() => {
        const [first, second] = selectedRows
        updateDraft([{ shift: first, room: roomFor(second) }, { shift: second, room: roomFor(first) }]); close()
      }}>Tạo bản nháp</StudioButton>
    </StudioDialog>}
    {modal?.type === 'paste' && <StudioDialog title="Dán / nhập danh sách phòng" close={close} busy={importBusy}>
      <form className="sv40-form" onSubmit={async (event) => {
        event.preventDefault()
        if (await importRows(() => parseStudioText(paste))) close()
      }}>
        <p className="sv40-help">Dán hai cột Mã ca và Studio, hoặc một cột tên phòng theo thứ tự ca đã chọn. Phòng để trống có nghĩa là bỏ phân phòng.</p>
        <label>Nhập tệp CSV / XLSX<input type="file" accept=".csv,.xlsx" disabled={importBusy || controlsDisabled} onChange={(event) => {
          const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) void importRows(() => importStudioFile(file))
        }} /></label>
        <label>Dữ liệu dán<textarea value={paste} rows={8} onChange={(event) => setPaste(event.target.value)} /></label>
        {notice && <p role="status">{notice}</p>}
        {importIssues.length > 0 && <ul className="sv40-error" role="alert">{importIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul>}
        <div><StudioButton className="pri" type="submit" disabled={importBusy || controlsDisabled}>Nạp bản nháp</StudioButton></div>
      </form>
    </StudioDialog>}
    {modal?.type === 'savePlan' && <StudioDialog title="Lưu phương án" close={close} busy={studio.saving}>
      <form className="sv40-form" onSubmit={(event) => {
        event.preventDefault()
        const fields = new FormData(event.currentTarget)
        const name = String(fields.get('name') ?? '').trim()
        if (name && draft.size > 0 && draft.size <= 500) void execute({ operation: 'save_plan', payload: {
          name, notes: String(fields.get('notes') ?? '').trim() || null,
          assignments: draftReview.map((item) => ({ shift_id: item.id, studio: item.room })),
        } }, 'Đã lưu phương án.')
      }}>
        <label>Tên phương án<input name="name" required maxLength={160} /></label><label>Ghi chú<textarea name="notes" maxLength={1000} rows={3} /></label>
        <div><StudioButton className="pri" type="submit" disabled={controlsDisabled}>Lưu phương án</StudioButton></div>
      </form>
    </StudioDialog>}
    {modal?.type === 'loadPlan' && <StudioDialog title="Mở phương án" close={close}>
      <p>{modal.item.name} · {modal.item.assignments.length} dòng. Phương án sẽ thay thế bản nháp hiện tại.</p>
      {notice && <p role="alert">{notice}</p>}
      <StudioButton className="pri" disabled={controlsDisabled} onClick={() => {
        const items = modal.item.assignments.flatMap((item) => {
          const shift = data.shifts.find((record) => record.id === item.shift_id)
          return shift && isShiftRoomEditable(shift) ? [{ shift, room: item.studio }] : []
        })
        if (items.length !== modal.item.assignments.length) { setNotice('Có ca đã khóa hoặc ngoài kỳ/phạm vi hiện tại. Mở đúng kỳ của phương án trước khi tải.'); return }
        updateDraft(items, true); openBulk('all'); close()
      }}>Mở phương án</StudioButton>
    </StudioDialog>}
    {modal?.type === 'archivePlan' && <StudioDialog title="Lưu trữ phương án" close={close} busy={studio.saving}>
      <p>{modal.item.name}</p><StudioButton className="pri" disabled={controlsDisabled} onClick={() => void execute({
        operation: 'archive_plan', payload: { plan_id: modal.item.id },
      }, 'Đã lưu trữ phương án.')}>Lưu trữ</StudioButton>
    </StudioDialog>}
    {modal?.type === 'shift' && <StudioShiftDetail key={modal.item.id} intervals={allIntervals} disabled={controlsDisabled} shift={modal.item} room={roomFor(modal.item)} rooms={data.rooms}
      brand={brandName(modal.item.brand_id)} platform={platformName(modal.item.platform_id)} close={close} onAssign={(name) => assign(modal.item.id, name)} />}
    {modal?.type === 'bookingEdit' && <StudioBookingEditor data={data} isAdmin={isAdmin} close={close} busy={controlsDisabled} run={studio.run}
      booking={modal.item} kind={modal.kind} date={from} roomId={modal.roomId} draft={draftRooms} />}
    {modal?.type === 'room' && <StudioRoomEditor data={data} isAdmin={isAdmin} close={close} busy={controlsDisabled} run={studio.run} room={modal.item} />}
    {modal?.type === 'bookingDetail' && <StudioDialog title={modal.item.title} close={close} drawer>
      <div className="sv40-rule-grid"><div>Phòng · {roomName(modal.item.room_id)}</div><div>Hoạt động · {bookingLabels[modal.item.kind]}</div>
        <div>Bắt đầu ICT · {localInput(modal.item.start_at).replace('T', ' ')}</div><div>Kết thúc ICT · {localInput(modal.item.end_at).replace('T', ' ')}</div>
        <div>Ca liên kết · {modal.item.shift_id || 'Đặt độc lập'}</div><div>Thương hiệu · {brandName(modal.item.brand_id)}</div></div>
      <p className="sv40-note">{modal.item.notes || 'Không có ghi chú.'}</p>
      <div className="sv40-actions">
        {modal.item.status === 'active' && !modal.item.shift_id && <StudioButton disabled={controlsDisabled} onClick={() => open({ type: 'bookingEdit', item: modal.item })}>Sửa đặt chỗ</StudioButton>}
        {modal.item.status === 'active' && <StudioButton disabled={controlsDisabled} onClick={() => open({ type: 'cancelBooking', item: modal.item })}>Hủy đặt chỗ</StudioButton>}
      </div>
    </StudioDialog>}
    {modal?.type === 'cancelBooking' && <ReasonDialog title="Hủy đặt chỗ" caption={modal.item.title} close={close} busy={controlsDisabled}
      action={(reason) => execute({ operation: 'cancel_booking', payload: { id: modal.item.id, expected_version: modal.item.version, reason } }, 'Đã hủy đặt phòng.')} />}
    {modal?.type === 'undo' && <ReasonDialog title="Hoàn tác lô phân bổ" caption={modal.item.reason ?? 'Xác nhận kiểm tra quyền, phiên bản và lịch hiện tại.'} close={close} busy={controlsDisabled}
      action={(reason) => execute({ operation: 'undo_batch', payload: { event_id: modal.item.id, reason } }, 'Đã hoàn tác lô phân bổ.')} />}
    {modal?.type === 'event' && <StudioDialog title="Chi tiết thay đổi" close={close} drawer>
      <p>{modal.item.reason || '—'}</p><p>{localInput(modal.item.created_at).replace('T', ' ')} · {modal.item.actor_id}</p>
      <StudioTable label="Trước và sau thay đổi" columns={['Ca hoặc tài nguyên', 'Trước', 'Sau']} rows={eventChanges(modal.item)} />
    </StudioDialog>}
  </div>
}

function ReasonDialog({ title, caption, close, busy, action }: {
  title: string; caption: string; close: () => void; busy: boolean; action: (reason: string) => Promise<boolean>
}) {
  return <StudioDialog title={title} close={close} busy={busy}>
    <form className="sv40-form" onSubmit={(event) => {
      event.preventDefault()
      const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
      if (reason) void action(reason)
    }}>
      <p>{caption}</p><label>Lý do<textarea name="reason" required maxLength={500} rows={3} /></label>
      <div><StudioButton className="pri" type="submit" disabled={busy}>{title}</StudioButton></div>
    </form>
  </StudioDialog>
}

function eventChanges(event: StudioEvent) {
  if (!Array.isArray(event.before_state) && !Array.isArray(event.after_state)) {
    return [{ id: event.id, cells: [event.action, <span key="before" className="sv40-note">{JSON.stringify(event.before_state, null, 2) ?? '—'}</span>,
      <span key="after" className="sv40-note">{JSON.stringify(event.after_state, null, 2) ?? '—'}</span>] }]
  }
  const before = new Map((Array.isArray(event.before_state) ? event.before_state : []).map((item) => [String(item.shift_id), item.studio]))
  const after = new Map((Array.isArray(event.after_state) ? event.after_state : []).map((item) => [String(item.shift_id), item.studio]))
  return [...new Set([...before.keys(), ...after.keys()])].map((id) => ({ id, cells: [id, before.get(id) ?? '—', after.get(id) ?? '—'] }))
}
