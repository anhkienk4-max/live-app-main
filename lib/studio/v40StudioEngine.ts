import type { Shift } from '@/lib/types/database.types'
import type { StudioBookingKind } from './v40StudioSchemas'

export interface StudioRoomRecord {
  id: string
  name: string
  brand_id: string | null
  location: string | null
  layout: string | null
  equipment: string[]
  ready: boolean
  open_minute: number
  close_minute: number
  setup_minutes: number
  clean_minutes: number
  hourly_cost_vnd: number | null
  notes: string | null
  version: number
  updated_at?: string
}

export interface StudioBookingRecord {
  id: string
  room_id: string
  shift_id: string | null
  brand_id: string | null
  kind: StudioBookingKind
  title: string
  notes: string | null
  start_at: string
  end_at: string
  status: 'active' | 'cancelled'
  version: number
}

export interface StudioShiftSummary {
  id: string
  date: string
  start_time: string
  end_time: string
  start_at: string
  end_at: string
  brand_id: string
  platform_id: string
  campaign_id?: string | null
  title?: string | null
  studio?: string | null
  status: Shift['status']
  registration_locked?: boolean
  version?: number
  archived_at?: string | null
  deleted_at?: string | null
  required_layout?: string | null
  required_equipment?: string[]
  confirmed_gmv_vnd?: number | null
  actual_minutes?: number | null
}

export interface StudioConflict {
  roomName: string
  firstKey: string
  firstLabel: string
  secondKey: string
  secondLabel: string
  overlapStartMs: number
  overlapEndMs: number
  hiddenDetails: boolean
}

export interface RoomCapacityMetric {
  roomId: string
  roomName: string
  availableMinutes: number
  busyMinutes: number
  liveMinutes: number
  setupCleanMinutes: number
  actualMinutes: number | null
  utilizationPct: number | null
  estimatedCostVnd: number | null
  confirmedGmvVnd: number | null
  gmvPerHourVnd: number | null
  shiftCount: number
  conflictCount: number
}

const ICT_OFFSET_MS = 7 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

export function normalizeRoomName(name: string | null | undefined): string {
  return String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
}

export function formatClockMinute(minute: number): string {
  if (minute === 1440) return '24:00'
  const norm = ((Math.trunc(minute) % 1440) + 1440) % 1440
  const hh = String(Math.floor(norm / 60)).padStart(2, '0')
  const mm = String(norm % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

/** ICT-consistent opening hours check (supports overnight open > close windows). */
export function fitsRoomOpeningHours(
  openMinute: number,
  closeMinute: number,
  startMs: number,
  endMs: number,
): boolean {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return false
  if (openMinute === 0 && closeMinute === 1440) return true
  const startIctDay = Math.floor((startMs + ICT_OFFSET_MS) / DAY_MS)
  const dayStartUtc = startIctDay * DAY_MS - ICT_OFFSET_MS
  const spanClose = closeMinute <= openMinute ? closeMinute + 1440 : closeMinute
  for (let offset = -1; offset <= 1; offset++) {
    const winStart = dayStartUtc + offset * DAY_MS + openMinute * 60_000
    const winEnd = dayStartUtc + offset * DAY_MS + spanClose * 60_000
    if (startMs >= winStart && endMs <= winEnd) return true
  }
  return false
}

export function isShiftRoomEditable(shift: Pick<StudioShiftSummary, 'status' | 'registration_locked' | 'deleted_at' | 'archived_at'>): boolean {
  if (shift.deleted_at || shift.archived_at) return false
  if (shift.registration_locked) return false
  return shift.status === 'scheduled' || shift.status === 'preparing'
}

export function mergeIntervalUnionMs(intervals: ReadonlyArray<readonly [number, number]>): number {
  const valid = intervals
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .map(([a, b]) => [a, b] as const)
    .sort((x, y) => x[0] - y[0])
  let total = 0
  let curEnd = -Infinity
  for (const [a, b] of valid) {
    const lo = Math.max(curEnd, a)
    if (b > lo) {
      total += b - lo
      curEnd = b
    }
  }
  return total
}

export function computeOccupancyIntervals(
  shifts: readonly StudioShiftSummary[],
  rooms: readonly StudioRoomRecord[],
  bookings: readonly StudioBookingRecord[],
  draftAssignments?: ReadonlyMap<string, string | null>,
) {
  const roomByNorm = new Map<string, StudioRoomRecord>()
  const roomById = new Map<string, StudioRoomRecord>()
  for (const r of rooms) {
    roomByNorm.set(normalizeRoomName(r.name), r)
    roomById.set(r.id, r)
  }

  type OccItem = {
    key: string
    roomName: string
    roomNorm: string
    kind: 'shift' | StudioBookingKind
    startMs: number
    endMs: number
    rawStartMs: number
    rawEndMs: number
    label: string
    shift?: StudioShiftSummary
    booking?: StudioBookingRecord
  }
  const items: OccItem[] = []

  for (const s of shifts) {
    if (s.deleted_at || s.archived_at || s.status === 'cancelled') continue
    const assigned = draftAssignments && draftAssignments.has(s.id) ? draftAssignments.get(s.id) : s.studio
    if (!assigned) continue
    const norm = normalizeRoomName(assigned)
    const room = roomByNorm.get(norm)
    const rawStartMs = Date.parse(s.start_at)
    const rawEndMs = Date.parse(s.end_at)
    if (!Number.isFinite(rawStartMs) || !Number.isFinite(rawEndMs) || rawEndMs <= rawStartMs) continue
    const startMs = rawStartMs - (room?.setup_minutes ?? 0) * 60_000
    const endMs = rawEndMs + (room?.clean_minutes ?? 0) * 60_000
    items.push({
      key: `shift:${s.id}`,
      roomName: room?.name ?? assigned,
      roomNorm: norm,
      kind: 'shift',
      startMs,
      endMs,
      rawStartMs,
      rawEndMs,
      label: s.title || `Ca ${s.date} ${s.start_time.slice(0, 5)}`,
      shift: s,
    })
  }

  for (const b of bookings) {
    if (b.status !== 'active') continue
    const room = roomById.get(b.room_id)
    if (!room) continue
    const startMs = Date.parse(b.start_at)
    const endMs = Date.parse(b.end_at)
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue
    items.push({
      key: `booking:${b.id}`,
      roomName: room.name,
      roomNorm: normalizeRoomName(room.name),
      kind: b.kind,
      startMs,
      endMs,
      rawStartMs: startMs,
      rawEndMs: endMs,
      label: b.title,
      booking: b,
    })
  }

  return items
}

export function detectStudioConflicts(
  shifts: readonly StudioShiftSummary[],
  rooms: readonly StudioRoomRecord[],
  bookings: readonly StudioBookingRecord[],
  draftAssignments?: ReadonlyMap<string, string | null>,
  visibleBrandIds?: ReadonlySet<string> | null,
): StudioConflict[] {
  const occ = computeOccupancyIntervals(shifts, rooms, bookings, draftAssignments)
  const byRoom = new Map<string, typeof occ>()
  for (const item of occ) {
    const arr = byRoom.get(item.roomNorm)
    if (arr) arr.push(item)
    else byRoom.set(item.roomNorm, [item])
  }

  const conflicts: StudioConflict[] = []
  for (const list of byRoom.values()) {
    list.sort((a, b) => a.startMs - b.startMs)
    const active: typeof occ = []
    for (const cur of list) {
      for (let i = active.length - 1; i >= 0; i--) {
        if (active[i].endMs <= cur.startMs) active.splice(i, 1)
      }
      for (const prev of active) {
        const overlapStartMs = Math.max(prev.startMs, cur.startMs)
        const overlapEndMs = Math.min(prev.endMs, cur.endMs)
        const linkedToSameShift = (prev.shift && cur.booking?.shift_id === prev.shift.id)
          || (cur.shift && prev.booking?.shift_id === cur.shift.id)
        if (overlapEndMs > overlapStartMs && !linkedToSameShift) {
          const prevHidden = Boolean(visibleBrandIds && prev.shift && !visibleBrandIds.has(prev.shift.brand_id))
          const curHidden = Boolean(visibleBrandIds && cur.shift && !visibleBrandIds.has(cur.shift.brand_id))
          conflicts.push({
            roomName: cur.roomName,
            firstKey: prev.key,
            firstLabel: prevHidden ? 'Ca thuộc phạm vi khác (xung đột ẩn)' : prev.label,
            secondKey: cur.key,
            secondLabel: curHidden ? 'Ca thuộc phạm vi khác (xung đột ẩn)' : cur.label,
            overlapStartMs,
            overlapEndMs,
            hiddenDetails: prevHidden || curHidden,
          })
        }
      }
      active.push(cur)
    }
  }
  return conflicts.sort((a, b) => a.overlapStartMs - b.overlapStartMs)
}

export function validateStudioRoomRules(
  shift: StudioShiftSummary,
  targetStudio: string | null,
  rooms: readonly StudioRoomRecord[],
): string[] {
  const errors: string[] = []
  if (!targetStudio) return errors

  const room = rooms.find((r) => normalizeRoomName(r.name) === normalizeRoomName(targetStudio))
  if (!room) {
    errors.push('Phòng chưa tồn tại trong danh mục Studio.')
    return errors
  }
  if (!room.ready) errors.push('Phòng đang ở trạng thái chưa sẵn sàng.')
  if (room.brand_id && room.brand_id !== shift.brand_id) {
    errors.push('Phòng giới hạn cho Brand khác.')
  }
  if (shift.required_layout && normalizeRoomName(shift.required_layout) !== normalizeRoomName(room.layout)) {
    errors.push(`Sai layout (yêu cầu: ${shift.required_layout}).`)
  }
  if (shift.required_equipment?.length) {
    const roomEq = new Set(room.equipment.map((e) => normalizeRoomName(e)))
    const missing = shift.required_equipment.filter((req) => !roomEq.has(normalizeRoomName(req)))
    if (missing.length > 0) errors.push(`Thiếu thiết bị: ${missing.join(', ')}.`)
  }

  const startMs = Date.parse(shift.start_at) - room.setup_minutes * 60_000
  const endMs = Date.parse(shift.end_at) + room.clean_minutes * 60_000
  if (!fitsRoomOpeningHours(room.open_minute, room.close_minute, startMs, endMs)) {
    errors.push(`Ngoài khung giờ mở phòng (${formatClockMinute(room.open_minute)}–${formatClockMinute(room.close_minute)}).`)
  }

  return errors
}

export function validateDraftAssignment(
  shift: StudioShiftSummary,
  targetStudio: string | null,
  rooms: readonly StudioRoomRecord[],
  allShifts: readonly StudioShiftSummary[],
  bookings: readonly StudioBookingRecord[],
  draftAssignments: ReadonlyMap<string, string | null>,
): string[] {
  const errors = validateStudioRoomRules(shift, targetStudio, rooms)
  if (!isShiftRoomEditable(shift)) errors.unshift('Ca đã khóa, đang diễn ra hoặc đã hoàn tất/hủy.')
  if (!targetStudio) return errors
  const room = rooms.find((item) => normalizeRoomName(item.name) === normalizeRoomName(targetStudio))
  if (!room) return errors

  const merged = new Map(draftAssignments)
  merged.set(shift.id, room.name)
  const roomConflicts = detectStudioConflicts(allShifts, rooms, bookings, merged).filter(
    (c) => c.firstKey === `shift:${shift.id}` || c.secondKey === `shift:${shift.id}`,
  )
  if (roomConflicts.length > 0) {
    errors.push(`Trùng lịch phòng (${roomConflicts[0].firstKey === `shift:${shift.id}` ? roomConflicts[0].secondLabel : roomConflicts[0].firstLabel}).`)
  }
  return errors
}

/**
 * Heuristic batch suggestion — proposes draft assignments ONLY, never commits to database.
 * Priority strategies: 'layout' (preserve/fit), 'balance' (spread load), 'cost' (lowest hourly cost).
 */
export function suggestStudioAllocations(options: {
  shifts: readonly StudioShiftSummary[]
  targetShiftIds?: ReadonlySet<string>
  onlyMissingOrConflicted?: boolean
  strategy: 'layout' | 'balance' | 'cost'
  rooms: readonly StudioRoomRecord[]
  allShifts: readonly StudioShiftSummary[]
  bookings: readonly StudioBookingRecord[]
  existingDraft?: ReadonlyMap<string, string | null>
  candidateRoomNames?: ReadonlySet<string>
}): {
  proposed: Map<string, string>
  unplacedReasons: Array<{ shiftId: string; reason: string }>
} {
  const { shifts, targetShiftIds, onlyMissingOrConflicted = true, strategy, rooms, allShifts, bookings } = options
  const draft = new Map(options.existingDraft)
  const proposed = new Map<string, string>()
  const unplacedReasons: Array<{ shiftId: string; reason: string }> = []

  const existingConflicts = detectStudioConflicts(allShifts, rooms, bookings)
  const conflictedShiftIds = new Set<string>()
  for (const c of existingConflicts) {
    if (c.firstKey.startsWith('shift:')) conflictedShiftIds.add(c.firstKey.slice(6))
    if (c.secondKey.startsWith('shift:')) conflictedShiftIds.add(c.secondKey.slice(6))
  }

  const candidates = shifts
    .filter((s) => isShiftRoomEditable(s))
    .filter((s) => !targetShiftIds || targetShiftIds.has(s.id))
    .filter((s) => !onlyMissingOrConflicted || !s.studio || conflictedShiftIds.has(s.id))
    .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at) || a.id.localeCompare(b.id))

  const loadCount = new Map<string, number>()
  for (const r of rooms) loadCount.set(r.name, 0)
  for (const s of allShifts) {
    if (s.studio && loadCount.has(s.studio)) loadCount.set(s.studio, (loadCount.get(s.studio) ?? 0) + 1)
  }

  for (const s of candidates) {
    const validRooms = rooms.filter((r) => (!options.candidateRoomNames || options.candidateRoomNames.has(r.name))
      && validateDraftAssignment(s, r.name, rooms, allShifts, bookings, draft).length === 0)
    if (validRooms.length === 0) {
      unplacedReasons.push({ shiftId: s.id, reason: 'Không có phòng khả dụng hợp lệ trong khung giờ & cấu hình.' })
      continue
    }
    validRooms.sort((a, b) => {
      if (strategy === 'cost') {
        const ca = a.hourly_cost_vnd ?? Number.MAX_SAFE_INTEGER
        const cb = b.hourly_cost_vnd ?? Number.MAX_SAFE_INTEGER
        if (ca !== cb) return ca - cb
      } else if (strategy === 'balance') {
        const la = loadCount.get(a.name) ?? 0
        const lb = loadCount.get(b.name) ?? 0
        if (la !== lb) return la - lb
      } else {
        const keepA = s.studio && normalizeRoomName(s.studio) === normalizeRoomName(a.name) ? 0 : 1
        const keepB = s.studio && normalizeRoomName(s.studio) === normalizeRoomName(b.name) ? 0 : 1
        if (keepA !== keepB) return keepA - keepB
      }
      return a.name.localeCompare(b.name)
    })
    const pick = validRooms[0]
    draft.set(s.id, pick.name)
    proposed.set(s.id, pick.name)
    loadCount.set(pick.name, (loadCount.get(pick.name) ?? 0) + 1)
  }

  return { proposed, unplacedReasons }
}

export function computeStudioCapacityMetrics(options: {
  rooms: readonly StudioRoomRecord[]
  shifts: readonly StudioShiftSummary[]
  bookings: readonly StudioBookingRecord[]
  windowStartIso: string
  windowEndIso: string
  draftAssignments?: ReadonlyMap<string, string | null>
}): RoomCapacityMetric[] {
  const winStartMs = Date.parse(options.windowStartIso)
  const winEndMs = Date.parse(options.windowEndIso)
  if (!Number.isFinite(winStartMs) || !Number.isFinite(winEndMs) || winEndMs <= winStartMs) return []

  const occ = computeOccupancyIntervals(options.shifts, options.rooms, options.bookings, options.draftAssignments)
  const conflicts = detectStudioConflicts(options.shifts, options.rooms, options.bookings, options.draftAssignments)

  const startDayIct = Math.floor((winStartMs + ICT_OFFSET_MS) / DAY_MS)
  const endDayIct = Math.floor((winEndMs - 1 + ICT_OFFSET_MS) / DAY_MS)

  return options.rooms.map((r) => {
    const openIntervals: Array<readonly [number, number]> = []
    if (r.ready) {
      const closeMin = r.close_minute <= r.open_minute ? r.close_minute + 1440 : r.close_minute
      for (let d = startDayIct - 1; d <= endDayIct; d++) {
        const dayUtc = d * DAY_MS - ICT_OFFSET_MS
        const lo = Math.max(winStartMs, dayUtc + r.open_minute * 60_000)
        const hi = Math.min(winEndMs, dayUtc + closeMin * 60_000)
        if (hi > lo) openIntervals.push([lo, hi])
      }
    }

    const norm = normalizeRoomName(r.name)
    const roomOcc = occ.filter((o) => o.roomNorm === norm && o.endMs > winStartMs && o.startMs < winEndMs)
    const offlineMs = mergeIntervalUnionMs(
      roomOcc
        .filter((o) => o.kind === 'maintenance' || o.kind === 'blocked')
        .flatMap((o) => openIntervals.map(([a, b]) => [Math.max(a, o.startMs), Math.min(b, o.endMs)] as const)),
    )
    const availableMs = Math.max(0, mergeIntervalUnionMs(openIntervals) - offlineMs)

    const activeOcc = roomOcc.filter((o) => o.kind !== 'maintenance' && o.kind !== 'blocked')
    const busyMs = mergeIntervalUnionMs(
      activeOcc.map((o) => [Math.max(winStartMs, o.startMs), Math.min(winEndMs, o.endMs)] as const),
    )
    const liveItems = activeOcc.filter((o) => Boolean(o.shift))
    const liveMs = mergeIntervalUnionMs(
      liveItems.map((o) => [Math.max(winStartMs, o.rawStartMs), Math.min(winEndMs, o.rawEndMs)] as const),
    )

    let actualMinutesSum = 0
    let hasAnyActual = false
    let gmvSum = 0
    let confirmedCount = 0
    for (const item of liveItems) {
      if (item.shift?.actual_minutes != null && Number.isFinite(item.shift.actual_minutes)) {
        actualMinutesSum += item.shift.actual_minutes
        hasAnyActual = true
      }
      if (item.shift?.confirmed_gmv_vnd != null && Number.isFinite(item.shift.confirmed_gmv_vnd)) {
        gmvSum += item.shift.confirmed_gmv_vnd
        confirmedCount++
      }
    }

    const availableMinutes = Math.round(availableMs / 60_000)
    const busyMinutes = Math.round(busyMs / 60_000)
    const liveMinutes = Math.round(liveMs / 60_000)
    const setupCleanMinutes = Math.max(0, busyMinutes - liveMinutes)
    const utilizationPct = availableMinutes > 0 ? Math.round((busyMinutes / availableMinutes) * 1000) / 10 : null
    const estimatedCostVnd = r.hourly_cost_vnd != null ? Math.round((busyMinutes / 60) * r.hourly_cost_vnd) : null
    const confirmedGmvVnd = confirmedCount > 0 ? gmvSum : null
    const gmvPerHourVnd =
      confirmedGmvVnd != null && liveMinutes > 0 ? Math.round(confirmedGmvVnd / (liveMinutes / 60)) : null

    return {
      roomId: r.id,
      roomName: r.name,
      availableMinutes,
      busyMinutes,
      liveMinutes,
      setupCleanMinutes,
      actualMinutes: hasAnyActual ? actualMinutesSum : null,
      utilizationPct,
      estimatedCostVnd,
      confirmedGmvVnd,
      gmvPerHourVnd,
      shiftCount: liveItems.length,
      conflictCount: conflicts.filter((c) => normalizeRoomName(c.roomName) === norm).length,
    }
  })
}

export function parseStudioImportRows(
  rows: ReadonlyArray<readonly [unknown, unknown]>,
  knownShifts: readonly StudioShiftSummary[],
): Array<{ rowNumber: number; shiftId: string; studio: string | null; error?: string }> {
  const byId = new Map(knownShifts.map((s) => [s.id, s]))
  const seen = new Set<string>()
  const parsed: Array<{ rowNumber: number; shiftId: string; studio: string | null; error?: string }> = []
  rows.forEach((cols, idx) => {
    const rawId = String(cols[0] ?? '').trim()
    const rawStudio = String(cols[1] ?? '').trim()
    if (!rawId && !rawStudio) return
    if (idx === 0 && /^(shift[_\s]?id|m[ãa]\s*ca)$/i.test(rawId)) return
    const studio = rawStudio === '' ? null : rawStudio
    if (!byId.has(rawId)) {
      parsed.push({ rowNumber: idx + 1, shiftId: rawId, studio, error: 'Không tìm thấy mã ca trong phạm vi.' })
      return
    }
    if (seen.has(rawId)) {
      parsed.push({ rowNumber: idx + 1, shiftId: rawId, studio, error: `Trùng shift_id ${rawId} trong tệp nhập.` })
      return
    }
    seen.add(rawId)
    parsed.push({ rowNumber: idx + 1, shiftId: rawId, studio })
  })
  return parsed
}

export function parseStudioPasteText(
  rawText: string,
  knownShifts: readonly StudioShiftSummary[],
): Array<{ shiftId: string; studio: string | null; error?: string }> {
  const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0)
  const tuples = lines.map((line): [string, string] => {
    const parts = line.includes('\t') ? line.split('\t') : line.split(',')
    return [parts[0] ?? '', parts.length > 1 ? parts[1] : '']
  })
  return parseStudioImportRows(tuples, knownShifts).map(({ shiftId, studio, error }) => ({
    shiftId,
    studio,
    ...(error ? { error } : {}),
  }))
}
