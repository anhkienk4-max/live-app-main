'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '@/components/ui/toast'
import type { StudioBookingRecord, StudioRoomRecord, StudioShiftSummary } from '@/lib/studio/v40StudioEngine'
import type { StudioCommand } from '@/lib/studio/v40StudioSchemas'

export type Assignment = { shift_id: string; studio: string | null }
export type StudioPlan = { id: string; name: string; assignments: Assignment[]; notes: string | null; created_at: string; created_by?: string }
export type StudioEvent = { id: string; action: string; actor_id: string; created_at: string; reason: string | null; before_state: unknown; after_state: unknown; undone_at: string | null }
export type StudioData = {
  rooms: StudioRoomRecord[]
  bookings: StudioBookingRecord[]
  shifts: StudioShiftSummary[]
  plans: StudioPlan[]
  events: StudioEvent[]
  brands: { id: string; name: string }[]
  platforms: { id: string; name: string }[]
  canManage: boolean
  canExport?: boolean
  pagination?: Partial<Record<'shifts' | 'bookings' | 'events' | 'plans', { limit: number; offset: number; total: number; hasMore: boolean }>>
}

export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
export const getToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
export const ict = (date: string) => `${date}T00:00:00+07:00`
export const localInput = (iso: string) => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
}).format(new Date(iso)).replace(' ', 'T')

class StudioRequestError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code) }
}

async function studioRequest<T>(url: string, options: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...options })
  const body = await response.json().catch(() => null)
  if (!response.ok || !body?.ok) throw new StudioRequestError(response.status, body?.error?.code ?? `HTTP_${response.status}`)
  return body.data as T
}

const messages: Record<string, string> = {
  STUDIO_PERMISSION_DENIED: 'Tài khoản không có quyền điều phối Studio.',
  STUDIO_BRAND_SCOPE_DENIED: 'Thương hiệu nằm ngoài phạm vi quản lý.',
  STUDIO_ROOM_NOT_READY: 'Phòng đang ngưng sử dụng.',
  STUDIO_OUTSIDE_OPENING_HOURS: 'Thời gian nằm ngoài giờ mở cửa của phòng.',
  STUDIO_BOOKING_OVERLAP: 'Khoảng giờ này trùng với một đặt chỗ đang hiệu lực.',
  STUDIO_SHIFT_OVERLAP: 'Khoảng giờ này trùng với lịch ca, kể cả thời gian setup và dọn phòng.',
  STUDIO_ROOM_SHIFT_OVERLAP: 'Phòng đã có ca khác trong khoảng giờ này.',
  STUDIO_SHIFT_NOT_EDITABLE: 'Ca đã khóa hoặc không còn ở trạng thái cho phép phân phòng.',
  MAINTENANCE_WRITE_BLOCKED: 'Đang trong cửa sổ bảo trì. Vui lòng thử lại sau.',
}

function studioMessage(error: unknown) {
  if (!(error instanceof StudioRequestError)) return 'Không kết nối được với dịch vụ Studio. Vui lòng thử lại.'
  if (messages[error.code]) return messages[error.code]
  if (error.status === 409 && error.code.includes('STALE')) return 'Dữ liệu đã thay đổi. Hãy tải lại và kiểm tra phiên bản trước khi lưu.'
  if (error.status === 403) return 'Thao tác nằm ngoài quyền hoặc phạm vi quản lý của bạn.'
  return `Dịch vụ Studio trả về lỗi ${error.code}.`
}

async function readStudio(from: string, to: string, eventPage: number, planPage: number, signal: AbortSignal) {
  const search = new URLSearchParams({
    from: addDays(from, -1), to: addDays(to, 30), bookingFrom: ict(addDays(from, -1)), bookingUntil: ict(addDays(to, 31)),
    shiftsLimit: '500', bookingsLimit: '500', includeCancelled: 'true', plansLimit: '25', plansOffset: String(planPage * 25),
    eventsLimit: '25', eventsOffset: String(eventPage * 25),
  })
  const get = () => studioRequest<StudioData>(`/api/studio?${search}`, { signal })
  const first = await get()
  let page = first
  const shifts = [...first.shifts]
  const bookings = [...first.bookings]
  while (page.pagination?.shifts?.hasMore || page.pagination?.bookings?.hasMore) {
    const moreShifts = page.pagination?.shifts?.hasMore
    const moreBookings = page.pagination?.bookings?.hasMore
    search.set('shiftsOffset', String(shifts.length))
    search.set('bookingsOffset', String(bookings.length))
    page = await get()
    if ((moreShifts && !page.shifts.length) || (moreBookings && !page.bookings.length)) throw new Error('Incomplete Studio pagination')
    if (moreShifts) shifts.push(...page.shifts)
    if (moreBookings) bookings.push(...page.bookings)
  }
  return { ...first, shifts, bookings }
}

export function useStudio(from: string, to: string, eventPage: number, planPage: number) {
  const { toast } = useToast()
  const [state, setState] = useState<{ key: string; data?: StudioData; error?: string; restricted?: boolean }>()
  const [revision, setRevision] = useState(0)
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)
  const retry = useRef<{ command: string; key: string } | null>(null)
  const reload = useCallback(() => setRevision((value) => value + 1), [])
  const requestKey = `${from}/${to}/${eventPage}/${planPage}/${revision}`

  useEffect(() => {
    const controller = new AbortController()
    void readStudio(from, to, eventPage, planPage, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ key: requestKey, data, restricted: !data.canManage })
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState({
          key: requestKey, error: studioMessage(error),
          restricted: error instanceof StudioRequestError && error.status === 403,
        })
      },
    )
    return () => controller.abort()
  }, [requestKey, from, to, eventPage, planPage])

  async function run(command: StudioCommand, success: string) {
    if (inFlight.current) return false
    inFlight.current = true
    setSaving(true)
    const snapshot = JSON.stringify(command)
    const key = retry.current?.command === snapshot ? retry.current.key : crypto.randomUUID()
    retry.current = { command: snapshot, key }
    try {
      await studioRequest('/api/studio', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(command.operation === 'archive_plan' ? command : {
          ...command, payload: { ...command.payload, idempotency_key: key },
        }),
      })
      retry.current = null
      toast({ title: success })
      reload()
      return true
    } catch (error) {
      if (error instanceof StudioRequestError && error.status < 500) retry.current = null
      toast({ title: 'Thao tác Studio thất bại', description: studioMessage(error), variant: 'destructive' })
      return false
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return {
    data: state?.data,
    error: state?.key === requestKey ? state?.error : undefined,
    restricted: state?.restricted,
    loading: state?.key !== requestKey,
    saving, reload, run,
  }
}
