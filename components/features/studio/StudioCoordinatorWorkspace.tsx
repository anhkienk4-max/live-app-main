'use client'

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import * as XLSX from 'xlsx'
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  GripVertical,
  History,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'
import { resolveSystemPermission } from '@/lib/permissions'
import {
  computeOccupancyIntervals,
  computeStudioCapacityMetrics,
  detectStudioConflicts,
  formatClockMinute,
  isShiftRoomEditable,
  normalizeRoomName,
  parseStudioImportRows,
  parseStudioPasteText,
  suggestStudioAllocations,
  validateDraftAssignment,
  type StudioBookingRecord,
  type StudioRoomRecord,
  type StudioShiftSummary,
} from '@/lib/studio/v40StudioEngine'
import { STUDIO_BOOKING_KINDS, type StudioBookingKind } from '@/lib/studio/v40StudioSchemas'
import { cn } from '@/lib/utils'

interface AllocationPlanRow {
  id: string
  name: string
  assignments: Array<{ shift_id: string; studio: string | null }>
  notes: string | null
  created_at: string
}

interface AllocationEventRow {
  id: string
  actor_id: string
  action: string
  reason: string
  before_state: unknown
  after_state: unknown
  undone_at: string | null
  created_at: string
}

interface StudioPaginationMeta {
  limit: number
  offset: number
  total: number
  hasMore: boolean
}

interface StudioApiPayload {
  rooms: StudioRoomRecord[]
  bookings: StudioBookingRecord[]
  plans: AllocationPlanRow[]
  events: AllocationEventRow[]
  shifts: StudioShiftSummary[]
  brands: Array<{ id: string; name: string }>
  platforms: Array<{ id: string; name: string }>
  canManage: boolean
  pagination?: {
    shifts?: StudioPaginationMeta
    bookings?: StudioPaginationMeta
    plans?: StudioPaginationMeta
    events?: StudioPaginationMeta
  }
}

type StudioTab =
  | 'overview'
  | 'schedule'
  | 'bulk'
  | 'conflicts'
  | 'optimize'
  | 'booking'
  | 'analytics'
  | 'history'
  | 'catalog'

const VALID_STUDIO_TABS: readonly StudioTab[] = [
  'overview',
  'schedule',
  'bulk',
  'conflicts',
  'optimize',
  'booking',
  'analytics',
  'history',
  'catalog',
]

const BOOKING_KIND_LABEL: Record<StudioBookingKind, string> = {
  live: 'Livestream',
  production: 'Quay video',
  livecut: 'Livecut',
  prep: 'Chuẩn bị',
  training: 'Đào tạo',
  maintenance: 'Bảo trì phòng',
  blocked: 'Khóa phòng',
}

function getTodayIctDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
}

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T12:00:00Z`)
  dt.setUTCDate(dt.getUTCDate() + days)
  return dt.toISOString().slice(0, 10)
}

export function StudioCoordinatorWorkspace() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { currentUser, loading: userLoading } = useCurrentUser()
  const { language } = useTranslation()
  const { toast } = useToast()

  const permission = resolveSystemPermission(currentUser)
  const canManage = permission === 'admin' || permission === 'leader'
  const isAdmin = permission === 'admin'

  const urlTab = searchParams.get('tab') as StudioTab | null
  const activeTab: StudioTab = urlTab && VALID_STUDIO_TABS.includes(urlTab) ? urlTab : 'overview'

  const [todayIso] = React.useState(getTodayIctDate)
  const [fromDate, setFromDate] = React.useState(todayIso)
  const [toDate, setToDate] = React.useState(() => addDaysIso(todayIso, 6))
  const [brandFilter, setBrandFilter] = React.useState('all')
  const [roomFilter, setRoomFilter] = React.useState('all')
  const [statusFilter, setStatusFilter] = React.useState('all')
  const [searchQuery, setSearchQuery] = React.useState('')

  const [data, setData] = React.useState<StudioApiPayload | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  // Unsaved draft assignment map: shiftId -> targetStudio (null = unassign)
  const [draftMap, setDraftMap] = React.useState<Map<string, string | null>>(() => new Map())
  const [selectedShiftIds, setSelectedShiftIds] = React.useState<Set<string>>(() => new Set())
  const [batchReason, setBatchReason] = React.useState('')
  const [sameRoomTarget, setSameRoomTarget] = React.useState('')
  const [pasteText, setPasteText] = React.useState('')
  const [planName, setPlanName] = React.useState('')

  // Heuristic optimizer state
  const [optStrategy, setOptStrategy] = React.useState<'layout' | 'balance' | 'cost'>('layout')
  const [optScope, setOptScope] = React.useState<'missing' | 'selected' | 'all'>('missing')
  const [optUnplaced, setOptUnplaced] = React.useState<Array<{ shiftId: string; reason: string }>>([])

  // Booking form state
  const [editBookingId, setEditBookingId] = React.useState<string | undefined>(undefined)
  const [editBookingVersion, setEditBookingVersion] = React.useState<number | undefined>(undefined)
  const [bkRoomId, setBkRoomId] = React.useState('')
  const [bkKind, setBkKind] = React.useState<StudioBookingKind>('prep')
  const [bkTitle, setBkTitle] = React.useState('')
  const [bkStart, setBkStart] = React.useState(() => `${todayIso}T09:00`)
  const [bkEnd, setBkEnd] = React.useState(() => `${todayIso}T11:00`)
  const [bkNotes, setBkNotes] = React.useState('')

  // Timeline zoom, live ICT clock & drag-drop state
  const [timelineZoom, setTimelineZoom] = React.useState<50 | 100 | 150 | 200>(100)
  const [nowMs, setNowMs] = React.useState(() => Date.now())
  const [dragShiftId, setDragShiftId] = React.useState<string | null>(null)
  const [dropRoomTarget, setDropRoomTarget] = React.useState<string | null>(null)

  // Pagination & file import feedback
  const [shiftsOffset, setShiftsOffset] = React.useState(0)
  const [eventsOffset, setEventsOffset] = React.useState(0)
  const [importIssues, setImportIssues] = React.useState<string[]>([])

  React.useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])

  // Room catalog editor state
  const [editRoomId, setEditRoomId] = React.useState<string | undefined>(undefined)
  const [rmName, setRmName] = React.useState('')
  const [rmBrandId, setRmBrandId] = React.useState('__all__')
  const [rmLocation, setRmLocation] = React.useState('')
  const [rmLayout, setRmLayout] = React.useState('')
  const [rmEquipment, setRmEquipment] = React.useState('')
  const [rmOpenMin, setRmOpenMin] = React.useState('0')
  const [rmCloseMin, setRmCloseMin] = React.useState('1440')
  const [rmSetupMin, setRmSetupMin] = React.useState('0')
  const [rmCleanMin, setRmCleanMin] = React.useState('0')
  const [rmCostVnd, setRmCostVnd] = React.useState('')
  const [rmReady, setRmReady] = React.useState(true)

  // Analytics horizon
  const [horizonDays, setHorizonDays] = React.useState<7 | 14 | 30>(7)

  const loadStudio = React.useCallback(async () => {
    if (!canManage) {
      setLoading(false)
      return
    }
    setLoading(true)
    setLoadError(null)
    try {
      const qs = new URLSearchParams({
        from: addDaysIso(fromDate, -1),
        to: addDaysIso(toDate, 31),
        shiftsLimit: '250',
        shiftsOffset: String(shiftsOffset),
        eventsLimit: '25',
        eventsOffset: String(eventsOffset),
      })
      const res = await fetch(`/api/studio?${qs.toString()}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) throw new Error(json?.error?.code || `HTTP_${res.status}`)
      setData(json.data as StudioApiPayload)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'STUDIO_LOAD_FAILED')
    } finally {
      setLoading(false)
    }
  }, [canManage, fromDate, toDate, shiftsOffset, eventsOffset])

  React.useEffect(() => {
    if (userLoading) return
    const frame = requestAnimationFrame(() => { void loadStudio() })
    return () => cancelAnimationFrame(frame)
  }, [userLoading, loadStudio])

  const setTab = (tab: StudioTab) => {
    const next = new URLSearchParams(searchParams.toString())
    next.set('tab', tab)
    router.replace(`/resources?${next.toString()}`, { scroll: false })
  }

  async function postStudioCommand(body: { operation: string; payload: Record<string, unknown> }, okMsg: string): Promise<boolean> {
    setSaving(true)
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `v40-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      const payload =
        body.operation === 'archive_plan'
          ? body.payload
          : { ...body.payload, idempotency_key: idempotencyKey }
      const res = await fetch('/api/studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation: body.operation, payload }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) throw new Error(json?.error?.code || `HTTP_${res.status}`)
      toast({ title: okMsg })
      await loadStudio()
      return true
    } catch (err) {
      toast({
        title: language === 'vi' ? 'Thao tác Studio thất bại' : 'Studio action failed',
        description: err instanceof Error ? err.message : 'UNKNOWN_ERROR',
        variant: 'destructive',
      })
      return false
    } finally {
      setSaving(false)
    }
  }

  const rooms = React.useMemo(() => data?.rooms ?? [], [data?.rooms])
  const bookings = React.useMemo(() => data?.bookings ?? [], [data?.bookings])
  const shifts = React.useMemo(() => data?.shifts ?? [], [data?.shifts])
  const brands = React.useMemo(() => data?.brands ?? [], [data?.brands])
  const platforms = React.useMemo(() => data?.platforms ?? [], [data?.platforms])

  const brandName = React.useCallback(
    (id: string | null | undefined) => (!id ? 'Toàn hệ thống' : brands.find((b) => b.id === id)?.name ?? id),
    [brands],
  )
  const platformName = (id: string) => platforms.find((p) => p.id === id)?.name ?? id

  const filteredShifts = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return shifts.filter((s) => {
      if (s.date < fromDate || s.date > toDate) return false
      if (brandFilter !== 'all' && s.brand_id !== brandFilter) return false
      if (statusFilter !== 'all' && s.status !== statusFilter) return false
      const effRoom = draftMap.has(s.id) ? draftMap.get(s.id) : (s.studio || null)
      if (roomFilter === '__unassigned__' && effRoom) return false
      if (roomFilter !== 'all' && roomFilter !== '__unassigned__' && effRoom !== roomFilter) return false
      if (q) {
        const hay = `${s.id} ${s.title ?? ''} ${brandName(s.brand_id)} ${effRoom ?? ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [shifts, fromDate, toDate, brandFilter, statusFilter, roomFilter, searchQuery, draftMap, brandName])

  const windowStartIso = `${fromDate}T00:00:00+07:00`
  const windowEndIso = `${addDaysIso(toDate, 1)}T00:00:00+07:00`

  const conflicts = React.useMemo(
    () =>
      detectStudioConflicts(shifts, rooms, bookings, draftMap).filter((c) => {
        const ws = Date.parse(windowStartIso)
        const we = Date.parse(windowEndIso)
        return c.overlapEndMs > ws && c.overlapStartMs < we
      }),
    [shifts, rooms, bookings, draftMap, windowStartIso, windowEndIso],
  )

  const draftValidation = React.useMemo(() => {
    const byId = new Map(shifts.map((s) => [s.id, s]))
    const rows: Array<{ shiftId: string; targetStudio: string | null; errors: string[] }> = []
    for (const [shiftId, studio] of draftMap.entries()) {
      const s = byId.get(shiftId)
      if (!s) {
        rows.push({ shiftId, targetStudio: studio, errors: ['Ca không tồn tại trong phạm vi.'] })
      } else {
        rows.push({
          shiftId,
          targetStudio: studio,
          errors: validateDraftAssignment(s, studio, rooms, shifts, bookings, draftMap),
        })
      }
    }
    return rows
  }, [draftMap, shifts, rooms, bookings])

  const draftHasErrors = draftValidation.some((r) => r.errors.length > 0)

  const capacityMetrics = React.useMemo(
    () =>
      computeStudioCapacityMetrics({
        rooms,
        shifts: filteredShifts,
        bookings,
        windowStartIso,
        windowEndIso,
        draftAssignments: draftMap,
      }),
    [rooms, filteredShifts, bookings, windowStartIso, windowEndIso, draftMap],
  )

  const horizonShifts = React.useMemo(() => {
    const end = addDaysIso(todayIso, horizonDays - 1)
    return shifts.filter((s) => s.date >= todayIso && s.date <= end && s.status !== 'cancelled')
  }, [shifts, todayIso, horizonDays])

  if (userLoading) {
    return (
      <div className="st40">
        <p className="hint">{language === 'vi' ? 'Đang tải Trung tâm điều phối Studio…' : 'Loading Studio Coordinator…'}</p>
      </div>
    )
  }

  if (!canManage) {
    return (
      <div className="st40">
        <section data-testid="studio-restricted-banner" className="zp border-amber-200 bg-amber-50/40">
          <div>
            <h3 className="flex items-center gap-2 text-base">
              <Lock className="h-4 w-4 text-amber-700" />
              {language === 'vi' ? 'Không có quyền điều phối Studio' : 'Studio Coordination Restricted'}
            </h3>
            <p>
              {language === 'vi'
                ? 'Điều phối Studio dành cho Admin và Leader có phạm vi quản lý ca. Thành viên xem lịch ca của mình tại Lịch / Ca của tôi.'
                : 'Studio Coordinator is limited to Admins and Leaders. Members can view assigned studios under Calendar / My Schedule.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/calendar?tab=mine" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {language === 'vi' ? 'Mở Lịch trình của tôi' : 'Open My Schedule'}
            </Link>
            <Link href="/" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              {language === 'vi' ? 'Quay lại Tổng quan' : 'Return to Dashboard'}
            </Link>
          </div>
        </section>
      </div>
    )
  }

  const assignedCount = filteredShifts.filter((s) => (draftMap.has(s.id) ? draftMap.get(s.id) : s.studio)).length
  const unassignedCount = filteredShifts.length - assignedCount
  const liveCount = filteredShifts.filter((s) => s.status === 'live' || s.status === 'paused').length
  const totalAvail = capacityMetrics.reduce((a, m) => a + m.availableMinutes, 0)
  const totalBusy = capacityMetrics.reduce((a, m) => a + m.busyMinutes, 0)
  const overallUtil = totalAvail > 0 ? `${Math.round((totalBusy / totalAvail) * 1000) / 10}%` : '—'

  const setDraftForShift = (shift: StudioShiftSummary, targetStudio: string | null) => {
    if (!isShiftRoomEditable(shift)) {
      toast({ title: 'Ca đã khóa, đang diễn ra hoặc đã hoàn tất/hủy — không thể đổi phòng.', variant: 'destructive' })
      return
    }
    setDraftMap((prev) => {
      const next = new Map(prev)
      if ((targetStudio || null) === (shift.studio || null)) next.delete(shift.id)
      else next.set(shift.id, targetStudio || null)
      return next
    })
  }

  const commitDraftBatch = async () => {
    if (draftMap.size === 0 || draftHasErrors) return
    const byId = new Map(shifts.map((s) => [s.id, s]))
    const assignments: Array<{ shift_id: string; studio: string | null }> = []
    const expected_versions: Record<string, number> = {}
    for (const [shiftId, studio] of draftMap.entries()) {
      const s = byId.get(shiftId)
      if (!s || typeof s.version !== 'number') {
        toast({ title: `Thiếu version máy chủ cho ca ${shiftId}. Hãy tải lại dữ liệu.`, variant: 'destructive' })
        return
      }
      assignments.push({ shift_id: shiftId, studio })
      expected_versions[shiftId] = s.version
    }
    const ok = await postStudioCommand(
      {
        operation: 'batch_assign',
        payload: {
          assignments,
          expected_versions,
          reason: batchReason.trim() || `Điều phối ${assignments.length} ca qua Studio Coordinator`,
        },
      },
      `Đã lưu phân bổ ${assignments.length} ca thành công.`,
    )
    if (ok) {
      setDraftMap(new Map())
      setBatchReason('')
      setSelectedShiftIds(new Set())
    }
  }

  const downloadBulkTemplateCsv = () => {
    const header = 'shift_id,studio,date,brand,status\n'
    const lines = filteredShifts.map((s) => `${s.id},${s.studio ?? ''},${s.date},"${brandName(s.brand_id)}",${s.status}`).join('\n')
    const blob = new Blob([header + lines], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `studio-allocation-${fromDate}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const downloadBulkTemplateXlsx = () => {
    const rows = filteredShifts.map((s) => ({
      shift_id: s.id,
      studio: draftMap.has(s.id) ? (draftMap.get(s.id) ?? '') : (s.studio ?? ''),
      date: s.date,
      time: `${s.start_time.slice(0, 5)}-${s.end_time.slice(0, 5)}`,
      brand: brandName(s.brand_id),
      platform: platformName(s.platform_id),
      status: s.status,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'StudioAllocation')
    XLSX.writeFile(wb, `studio-allocation-${fromDate}.xlsx`)
  }

  const handleImportStudioFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf, { type: 'array' })
      const sheetName = wb.SheetNames[0]
      if (!sheetName) return
      const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1 })
      const tuples = aoa.map((r): [unknown, unknown] => [r?.[0] ?? '', r?.[1] ?? ''])
      const parsed = parseStudioImportRows(tuples, shifts)
      const issues = parsed.filter((p) => p.error).map((p) => `Dòng ${p.rowNumber}: ${p.error} (${p.shiftId || 'trống'})`)
      setImportIssues(issues)
      const byId = new Map(shifts.map((s) => [s.id, s]))
      let staged = 0
      for (const row of parsed) {
        if (row.error) continue
        const s = byId.get(row.shiftId)
        if (s && isShiftRoomEditable(s)) {
          setDraftForShift(s, row.studio)
          staged++
        } else if (s) {
          issues.push(`Dòng ${row.rowNumber}: Ca ${s.id} đã khóa/live/hoàn tất.`)
        }
      }
      setImportIssues([...issues])
      toast({
        title: staged > 0 ? `Đã nạp ${staged} ca vào bản nháp (chưa ghi DB).` : 'Không có dòng hợp lệ được nạp.',
        variant: issues.length > 0 ? 'destructive' : 'default',
      })
    } catch {
      toast({ title: 'Không đọc được tệp CSV/XLSX.', variant: 'destructive' })
    }
  }

  const handleDropOnRoom = (targetStudio: string | null) => {
    if (!dragShiftId) return
    const draggedShift = shifts.find((s) => s.id === dragShiftId)
    setDragShiftId(null)
    setDropRoomTarget(null)
    if (draggedShift) setDraftForShift(draggedShift, targetStudio)
  }

  const occItems = computeOccupancyIntervals(filteredShifts, rooms, bookings, draftMap)
  const timelineWindowStartMs = Date.parse(windowStartIso)
  const timelineWindowEndMs = Date.parse(windowEndIso)
  const timelineSpanMs = Math.max(1, timelineWindowEndMs - timelineWindowStartMs)
  const nowIndicatorPct =
    nowMs >= timelineWindowStartMs && nowMs <= timelineWindowEndMs
      ? ((nowMs - timelineWindowStartMs) / timelineSpanMs) * 100
      : null
  const conflictKeys = new Set(conflicts.flatMap((c) => [c.firstKey, c.secondKey]))
  const timelineDayCount = Math.max(
    1,
    Math.round((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000) + 1,
  )
  const timelineTrackPx = Math.round(timelineDayCount * 760 * (timelineZoom / 100))

  return (
    <div className="z long-exempt12" data-testid="studio-coordinator-workspace">
      <div className="zhead">
        <div className="flex items-center gap-2 flex-wrap">
          <h1>{language === 'vi' ? 'Điều phối Studio' : 'Studio Coordinator'}</h1>
          {loading && <span className="st40-chip">Đang đồng bộ…</span>}
          {draftMap.size > 0 && (
            <span data-testid="studio-draft-badge" className={draftHasErrors ? 'st40-chip danger' : 'st40-chip blue'}>
              {draftMap.size} thay đổi nháp {draftHasErrors ? '(có lỗi)' : ''}
            </span>
          )}
        </div>
        <div className="zactions">
          {draftMap.size > 0 && (
            <>
              <button type="button" className="zb" onClick={() => setDraftMap(new Map())}>
                Hủy nháp ({draftMap.size})
              </button>
              <button
                type="button"
                className="zb pri"
                data-testid="studio-commit-batch-btn"
                disabled={saving || draftHasErrors}
                onClick={() => void commitDraftBatch()}
              >
                <CheckCircle2 aria-hidden="true" />
                Áp dụng lô ({draftMap.size})
              </button>
            </>
          )}
          <Link href="/calendar" className="zb">{language === 'vi' ? 'Lịch ca' : 'Calendar'}</Link>
          <button type="button" className="zb pri" onClick={() => setTab('booking')}>
            <Plus aria-hidden="true" /> {language === 'vi' ? 'Đặt phòng' : 'Book room'}
          </button>
        </div>
      </div>

      <div className="r36-workspace">
        <div className="st40">
          {loadError && (
            <section className="st40-panel" style={{ borderColor: '#fecaca', background: '#fef2f2' }}>
              <div className="flex items-center justify-between gap-2 text-sm text-red-800">
                <span>Không tải được dữ liệu Studio: {loadError}</span>
                <button type="button" className="zb" onClick={() => void loadStudio()}>Thử lại</button>
              </div>
            </section>
          )}

          <Tabs value={activeTab} onValueChange={(v) => setTab(v as StudioTab)} className="space-y-3">
            <nav className="st40-tabs" aria-label="Điều hướng Studio">
              {([
                ['overview', 'Tổng quan'],
                ['schedule', 'Lịch phòng'],
                ['bulk', 'Phân bổ hàng loạt'],
                ['conflicts', `Xung đột${conflicts.length ? ` (${conflicts.length})` : ''}`],
                ['optimize', 'Tối ưu phân bổ'],
                ['booking', `Đặt phòng${bookings.length ? ` (${bookings.length})` : ''}`],
                ['analytics', 'Phân tích công suất'],
                ['history', 'Lịch sử'],
                ['catalog', `Danh mục & cấu hình (${rooms.length})`],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`studio-tab-${id}`}
                  className={activeTab === id ? 'zb on' : 'zb'}
                  aria-current={activeTab === id ? 'page' : undefined}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
              <TabsList className="hidden" aria-hidden="true">
                {VALID_STUDIO_TABS.map(id => <TabsTrigger key={id} value={id}>{id}</TabsTrigger>)}
              </TabsList>
            </nav>

            <div className="st40-tools">
              <div className="zl">
                <button type="button" className="zb" onClick={() => { setFromDate(addDaysIso(fromDate, -7)); setToDate(addDaysIso(toDate, -7)) }} aria-label="Tuần trước">‹</button>
                <button type="button" className="zb" onClick={() => { setFromDate(todayIso); setToDate(addDaysIso(todayIso, 6)) }}>Hôm nay</button>
                <button type="button" className="zb" onClick={() => { setFromDate(addDaysIso(fromDate, 7)); setToDate(addDaysIso(toDate, 7)) }} aria-label="Tuần sau">›</button>
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} aria-label="Từ ngày" />
                <span>–</span>
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} aria-label="Đến ngày" />
                <select value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)} aria-label="Thương hiệu">
                  <option value="all">Tất cả Brand</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <select value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)} aria-label="Phòng">
                  <option value="all">Tất cả phòng</option>
                  <option value="__unassigned__">Chưa phân phòng</option>
                  {rooms.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                </select>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Trạng thái">
                  <option value="all">Mọi trạng thái</option>
                  <option value="scheduled">Đã lên lịch</option>
                  <option value="preparing">Chuẩn bị</option>
                  <option value="live">Đang live</option>
                  <option value="completed">Hoàn thành</option>
                </select>
                <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Tìm ca, brand, phòng…" />
              </div>
              <div className="zl">
                <button type="button" className="zb" onClick={() => void loadStudio()}>Làm mới</button>
              </div>
            </div>

            {/* 1. OVERVIEW TAB */}
            <TabsContent value="overview" className="space-y-3">
              <div className="st40-kpis">
                <button type="button" className="st40-kpi" onClick={() => setTab('schedule')}>
                  <span>Ca theo lịch</span>
                  <strong>{filteredShifts.length}</strong>
                  <small>{rooms.length} phòng trong phạm vi</small>
                </button>
                <button type="button" className="st40-kpi green" onClick={() => setTab('schedule')}>
                  <span>Đã phân phòng</span>
                  <strong>{assignedCount}</strong>
                  <small>Ca có studio</small>
                </button>
                <button type="button" className="st40-kpi amber" onClick={() => setTab('bulk')}>
                  <span>Chưa có phòng</span>
                  <strong>{unassignedCount}</strong>
                  <small>Cần phân bổ</small>
                </button>
                <button type="button" className="st40-kpi red" onClick={() => setTab('conflicts')}>
                  <span>Cặp xung đột</span>
                  <strong>{conflicts.length}</strong>
                  <small>Kể cả đặt chỗ và setup</small>
                </button>
                <button type="button" className="st40-kpi blue" onClick={() => setTab('analytics')}>
                  <span>Công suất dùng</span>
                  <strong>{overallUtil}</strong>
                  <small>Trong kỳ đang lọc</small>
                </button>
                <button type="button" className="st40-kpi" onClick={() => setTab('schedule')}>
                  <span>Đang live</span>
                  <strong>{liveCount}</strong>
                  <small>Phiên đang phát sóng</small>
                </button>
              </div>

              <div className="st40-overview-grid">
                <section className="st40-panel">
                  <div className="zl justify-between" style={{ marginBottom: 8 }}>
                    <h3>Công suất từng phòng</h3>
                    <button type="button" className="zb" onClick={() => setTab('analytics')}>Xem phân tích</button>
                  </div>
                  <div className="ztable">
                    <table>
                      <thead>
                        <tr>
                          <th>Studio</th>
                          <th>Số ca</th>
                          <th>Giờ chiếm</th>
                          <th>Khả dụng</th>
                          <th>Sử dụng</th>
                          <th>Trùng</th>
                        </tr>
                      </thead>
                      <tbody>
                        {capacityMetrics.length > 0 ? capacityMetrics.map((m) => (
                          <tr key={m.roomId} onClick={() => { setRoomFilter(m.roomName); setTab('schedule') }}>
                            <td><span className="zb link">{m.roomName}</span></td>
                            <td className="tnum">{m.shiftCount}</td>
                            <td className="tnum">{Math.round(m.busyMinutes / 60 * 10) / 10} h</td>
                            <td className="tnum">{Math.round(m.availableMinutes / 60 * 10) / 10} h</td>
                            <td className="tnum">
                              <div className="flex items-center gap-2">
                                <div className="oc-meter" style={{ width: 64 }}><span className="green" style={{ width: `${Math.min(100, m.utilizationPct ?? 0)}%` }} /></div>
                                <span>{m.utilizationPct != null ? `${m.utilizationPct}%` : '—'}</span>
                              </div>
                            </td>
                            <td className="tnum">
                              {m.conflictCount > 0 ? <span className="zt red">{m.conflictCount}</span> : '0'}
                            </td>
                          </tr>
                        )) : (
                          <tr><td colSpan={6} className="zempty">Chưa có phòng trong danh mục. Mở tab Danh mục để thêm.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="st40-panel">
                  <div className="zl justify-between" style={{ marginBottom: 8 }}>
                    <h3>Cần xử lý</h3>
                    <button type="button" className="zb pri" onClick={() => setTab('optimize')}>Tự phân phòng</button>
                  </div>
                  <div className="grid gap-1.5">
                    <button type="button" className="zb justify-start" onClick={() => setTab('bulk')}>
                      <span className={unassignedCount > 0 ? 'zt amber' : 'zt'}>{unassignedCount}</span>
                      <span>Ca chưa phân phòng</span>
                    </button>
                    <button type="button" className="zb justify-start" onClick={() => setTab('conflicts')}>
                      <span className={conflicts.length > 0 ? 'zt red' : 'zt'}>{conflicts.length}</span>
                      <span>Xung đột lịch</span>
                    </button>
                    <button type="button" className="zb justify-start" onClick={() => setTab('catalog')}>
                      <span className="zt">{rooms.filter(r => !r.ready).length}</span>
                      <span>Phòng ngưng sử dụng</span>
                    </button>
                    <button type="button" className="zb justify-start" onClick={() => setTab('bulk')}>
                      <span className={draftMap.size > 0 ? 'zt blue' : 'zt'}>{draftMap.size}</span>
                      <span>Điều chỉnh chưa lưu</span>
                    </button>
                    <p className="zn" style={{ marginTop: 6 }}>Tất cả lịch lấy từ cùng dữ liệu ca trực và đặt phòng; không tạo bản sao ca.</p>
                  </div>
                </section>
              </div>

              <section className="st40-panel">
                <div className="zl justify-between" style={{ marginBottom: 8 }}>
                  <h3>Timeline theo phòng</h3>
                  <div className="zl">
                    <span className="zt">Lịch</span>
                    <span className="zt red">Đang live</span>
                    <span className="zt green">Hoàn thành</span>
                    <span className="zt amber">Đặt chỗ</span>
                    <button type="button" className="zb" onClick={() => setTab('schedule')}>Mở lịch đầy đủ</button>
                  </div>
                </div>
                <div className="ztable">
                  <table>
                    <thead>
                      <tr>
                        <th style={{ width: 150 }}>Studio</th>
                        <th>Lịch chiếm dụng trong kỳ ({fromDate} – {toDate})</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rooms.length > 0 ? rooms.map(r => {
                        const roomOcc = occItems
                          .filter((o) => normalizeRoomName(o.roomName) === normalizeRoomName(r.name))
                          .sort((a, b) => a.startMs - b.startMs)
                        return (
                          <tr key={r.id} onClick={() => setTab('schedule')}>
                            <td>
                              <b>{r.name}</b>
                              <div className="zn" style={{ margin: 0 }}>{roomOcc.length} lịch · {r.ready ? 'Khả dụng' : 'Tạm ngưng'}</div>
                            </td>
                            <td>
                              <div className="flex flex-wrap gap-1.5 py-1">
                                {roomOcc.length > 0 ? roomOcc.slice(0, 6).map(item => (
                                  <span key={item.key} className={`zt ${conflictKeys.has(item.key) ? 'red' : item.shift?.status === 'completed' ? 'green' : item.shift?.status === 'live' ? 'red' : ''}`}>
                                    {item.label}
                                  </span>
                                )) : <span className="zn" style={{ margin: 0 }}>Trống trong kỳ chọn</span>}
                              </div>
                            </td>
                          </tr>
                        )
                      }) : (
                        <tr><td colSpan={2} className="zempty">Chưa có phòng Studio</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </TabsContent>

        {/* 2. SCHEDULE TIMELINE TAB */}
        <TabsContent value="schedule" className="space-y-4">
          <section className="zp">
            <div className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-base">
                  <CalendarClock className="h-4 w-4 text-blue-600" />
                  Lịch chiếm dụng theo phòng (giờ ICT)
                </h3>
                <p>
                  Hiển thị ca trực + đặt chỗ độc lập + bảo trì/khóa phòng, vạch giờ hiện tại ICT và kéo thả đổi phòng vào hàng nháp.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5" data-testid="studio-timeline-zoom-controls">
                {([50, 100, 150, 200] as const).map((z) => (
                  <Button
                    key={z}
                    size="sm"
                    variant={timelineZoom === z ? 'default' : 'outline'}
                    onClick={() => setTimelineZoom(z)}
                    data-testid={`studio-timeline-zoom-${z}`}
                  >
                    {z}%
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-3 overflow-x-auto">
              <div
                onDragOver={(e) => { e.preventDefault(); setDropRoomTarget('__unassign__') }}
                onDragLeave={() => setDropRoomTarget(null)}
                onDrop={() => handleDropOnRoom(null)}
                data-testid="studio-timeline-unassign-drop"
                className={cn(
                  'rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground transition-colors',
                  dropRoomTarget === '__unassign__' ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-slate-300 bg-slate-50/50',
                )}
              >
                Kéo ca có thể chỉnh từ timeline vào đây để đưa thao tác bỏ gán phòng vào bản nháp (hoặc chọn trực tiếp ở từng thẻ ca).
              </div>

              <div className="min-w-0 overflow-x-auto rounded-md border bg-white p-2">
                <div style={{ minWidth: `${Math.max(760, timelineTrackPx)}px` }} className="relative space-y-3">
                  {nowIndicatorPct !== null && (
                    <div
                      data-testid="studio-timeline-now-line"
                      className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5 bg-red-600/80"
                      style={{ left: `${Math.max(0, Math.min(100, nowIndicatorPct))}%` }}
                      title={`Giờ hiện tại ICT: ${new Date(nowMs).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`}
                    >
                      <span className=" -translate-x-1/2 rounded bg-red-600 px-1 py-0.5 text-[10px] font-semibold text-white">
                        ICT
                      </span>
                    </div>
                  )}
                  {rooms.map((r) => {
                    const roomOcc = occItems
                      .filter((o) => normalizeRoomName(o.roomName) === normalizeRoomName(r.name))
                      .sort((a, b) => a.startMs - b.startMs)
                    return (
                      <div
                        key={r.id}
                        onDragOver={(e) => { e.preventDefault(); setDropRoomTarget(r.name) }}
                        onDragLeave={() => setDropRoomTarget(null)}
                        onDrop={() => handleDropOnRoom(r.name)}
                        data-testid={`studio-timeline-lane-${r.id}`}
                        className={cn(
                          'rounded-md border p-3 transition-colors',
                          dropRoomTarget === r.name ? 'border-blue-500 bg-blue-50/30' : '',
                        )}
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm">{r.name}</span>
                            <Badge variant={r.ready ? 'outline' : 'destructive'}>{r.ready ? 'Sẵn sàng' : 'Tạm ngưng'}</Badge>
                            <span className="text-xs text-muted-foreground">
                              {formatClockMinute(r.open_minute)}–{formatClockMinute(r.close_minute)} · setup {r.setup_minutes}p · dọn {r.clean_minutes}p
                            </span>
                          </div>
                          <span className="text-xs text-muted-foreground">{roomOcc.length} lượt chiếm dụng</span>
                        </div>
                        <div className="relative min-h-[56px] rounded border border-slate-100 bg-slate-50/60 p-1.5">
                          <div className="relative h-14 w-full">
                            {roomOcc.map((item) => {
                              const clampedA = Math.max(timelineWindowStartMs, item.startMs)
                              const clampedB = Math.min(timelineWindowEndMs, item.endMs)
                              const leftPct = ((clampedA - timelineWindowStartMs) / timelineSpanMs) * 100
                              const widthPct = Math.max(8, ((clampedB - clampedA) / timelineSpanMs) * 100)
                              const isBad = conflictKeys.has(item.key)
                              const editable = Boolean(item.shift && isShiftRoomEditable(item.shift))
                              const timeLabel = `${new Date(item.startMs).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })}–${new Date(item.endMs).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })}`
                              return (
                                <div
                                  key={item.key}
                                  draggable={editable}
                                  onDragStart={() => { if (item.shift && editable) setDragShiftId(item.shift.id) }}
                                  onDragEnd={() => { setDragShiftId(null); setDropRoomTarget(null) }}
                                  style={{ left: `${Math.max(0, Math.min(92, leftPct))}%`, width: `${Math.min(100 - leftPct, widthPct)}%` }}
                                  className={cn(
                                    'absolute top-1 bottom-1 flex items-center justify-between gap-1 overflow-hidden rounded border px-2 py-1 text-[11px]',
                                    isBad
                                      ? 'border-red-400 bg-red-100 text-red-950'
                                      : item.kind === 'shift'
                                        ? 'border-blue-300 bg-blue-50 text-blue-950'
                                        : item.kind === 'maintenance' || item.kind === 'blocked'
                                          ? 'border-amber-300 bg-amber-50 text-amber-950'
                                          : 'border-slate-300 bg-white text-slate-900',
                                    editable ? 'cursor-grab' : '',
                                  )}
                                  title={`${item.label} · ${timeLabel}`}
                                >
                                  <div className="min-w-0 truncate">
                                    <div className="flex items-center gap-1 font-medium truncate">
                                      {editable && <GripVertical className="h-3 w-3 shrink-0 opacity-60" />}
                                      <span className="truncate">{item.label}</span>
                                    </div>
                                    <div className="truncate text-[10px] opacity-80">{timeLabel}</div>
                                  </div>
                                  {item.shift && editable && (
                                    <select
                                      aria-label={`Đổi phòng cho ${item.label}`}
                                      className="h-6 shrink-0 rounded border bg-white px-1 text-[10px]"
                                      value={draftMap.has(item.shift.id) ? (draftMap.get(item.shift.id) ?? '') : (item.shift.studio ?? '')}
                                      onChange={(e) => setDraftForShift(item.shift!, e.target.value || null)}
                                    >
                                      <option value="">Bỏ phòng</option>
                                      {rooms.filter((x) => x.ready).map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}
                                    </select>
                                  )}
                                </div>
                              )
                            })}
                            {roomOcc.length === 0 && (
                              <span className="flex h-full items-center px-2 text-xs text-muted-foreground">Trống trong kỳ chọn</span>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          </section>
        </TabsContent>

        {/* 3. BULK ALLOCATION TAB */}
        <TabsContent value="bulk" className="space-y-4">
          <section className="zp">
            <div>
              <h3 className="text-base">Phân bổ phòng hàng loạt &amp; Phương án nháp</h3>
              <p>
                Chỉnh phòng từng dòng, gán cùng phòng, hoán đổi 2 ca, dán bảng 2 cột từ Sheet hoặc lưu phương án nháp vào cơ sở dữ liệu.
              </p>
            </div>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Select value={sameRoomTarget || '__pick__'} onValueChange={(v) => setSameRoomTarget(v === '__pick__' ? '' : v)}>
                  <SelectTrigger className="w-44"><SelectValue placeholder="Chọn phòng gán…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__pick__">Chọn phòng…</SelectItem>
                    {rooms.filter((r) => r.ready).map((r) => <SelectItem key={r.id} value={r.name}>{r.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!sameRoomTarget || selectedShiftIds.size === 0}
                  onClick={() => {
                    for (const s of filteredShifts) {
                      if (selectedShiftIds.has(s.id)) setDraftForShift(s, sameRoomTarget)
                    }
                  }}
                >
                  Gán cùng phòng ({selectedShiftIds.size})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={selectedShiftIds.size !== 2}
                  onClick={() => {
                    const [idA, idB] = [...selectedShiftIds]
                    const a = filteredShifts.find((x) => x.id === idA)
                    const b = filteredShifts.find((x) => x.id === idB)
                    if (!a || !b) return
                    const rA = draftMap.has(a.id) ? (draftMap.get(a.id) ?? null) : (a.studio ?? null)
                    const rB = draftMap.has(b.id) ? (draftMap.get(b.id) ?? null) : (b.studio ?? null)
                    setDraftForShift(a, rB)
                    setDraftForShift(b, rA)
                  }}
                >
                  <ArrowLeftRight className="mr-1.5 h-3.5 w-3.5" />
                  Hoán đổi 2 ca
                </Button>
                <Button size="sm" variant="outline" onClick={downloadBulkTemplateCsv}>
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  Xuất mẫu CSV
                </Button>
                <Button size="sm" variant="outline" onClick={downloadBulkTemplateXlsx} data-testid="studio-export-xlsx-btn">
                  <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
                  Xuất XLSX
                </Button>
                <label className={buttonVariants({ variant: 'outline', size: 'sm', className: 'cursor-pointer' })}>
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                  Nhập CSV/XLSX
                  <input
                    type="file"
                    accept=".csv,.xlsx,.xls"
                    data-testid="studio-import-file-input"
                    className="sr-only"
                    onChange={(e) => void handleImportStudioFile(e)}
                  />
                </label>
              </div>

              {importIssues.length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50/40 p-2.5 text-xs text-amber-900 space-y-1">
                  <div className="font-semibold">Lưu ý từ tệp CSV/XLSX vừa nhập:</div>
                  {importIssues.slice(0, 6).map((msg, i) => <div key={i}>• {msg}</div>)}
                </div>
              )}

              {draftValidation.length > 0 && (
                <div className={cn('rounded-md border p-3 text-xs space-y-1', draftHasErrors ? 'border-red-200 bg-red-50/50 text-red-900' : 'border-emerald-200 bg-emerald-50/50 text-emerald-900')}>
                  <div className="font-semibold">
                    {draftHasErrors ? 'Nháp đang có lỗi xung đột / điều kiện phòng:' : `Nháp hợp lệ (${draftValidation.length} ca sẵn sàng áp dụng):`}
                  </div>
                  {draftValidation.filter((d) => d.errors.length > 0).map((d) => (
                    <div key={d.shiftId}>• {d.shiftId} → {d.targetStudio ?? '(bỏ phòng)'}: {d.errors.join(' ')}</div>
                  ))}
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <Input className="max-w-md bg-white" value={batchReason} onChange={(e) => setBatchReason(e.target.value)} placeholder="Lý do điều phối lô…" />
                    <Button size="sm" disabled={saving || draftHasErrors} onClick={() => void commitDraftBatch()}>
                      Áp dụng lô vào DB
                    </Button>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="p-2 w-8">Chọn</th>
                      <th className="p-2">Ngày &amp; Giờ</th>
                      <th className="p-2">Brand / Nền tảng</th>
                      <th className="p-2">Trạng thái</th>
                      <th className="p-2">Phòng hiện tại</th>
                      <th className="p-2">Phòng đích (nháp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredShifts.map((s) => {
                      const curDraft = draftMap.has(s.id) ? (draftMap.get(s.id) ?? '') : (s.studio ?? '')
                      const editable = isShiftRoomEditable(s)
                      return (
                        <tr key={s.id} className="border-t">
                          <td className="p-2">
                            <Checkbox
                              checked={selectedShiftIds.has(s.id)}
                              onCheckedChange={(chk) => {
                                setSelectedShiftIds((prev) => {
                                  const next = new Set(prev)
                                  if (chk) next.add(s.id)
                                  else next.delete(s.id)
                                  return next
                                })
                              }}
                            />
                          </td>
                          <td className="p-2 whitespace-nowrap">{s.date} · {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</td>
                          <td className="p-2">{brandName(s.brand_id)} · {platformName(s.platform_id)}</td>
                          <td className="p-2"><Badge variant="outline">{s.status}{s.registration_locked ? ' · khóa' : ''}</Badge></td>
                          <td className="p-2">{s.studio || '—'}</td>
                          <td className="p-2">
                            <select
                              aria-label={`Chọn phòng cho ca ${s.id}`}
                              disabled={!editable}
                              className="h-8 rounded border bg-white px-2 text-xs disabled:bg-slate-100"
                              value={curDraft}
                              onChange={(e) => setDraftForShift(s, e.target.value || null)}
                            >
                              <option value="">Chưa phân phòng</option>
                              {rooms.map((r) => <option key={r.id} value={r.name}>{r.name}{!r.ready ? ' (tạm ngưng)' : ''}</option>)}
                            </select>
                          </td>
                        </tr>
                      )
                    })}
                    {filteredShifts.length === 0 && (
                      <tr><td colSpan={6} className="p-4 text-center text-muted-foreground">Không có ca phù hợp bộ lọc.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>

              {data?.pagination?.shifts && (data.pagination.shifts.total > data.pagination.shifts.limit || shiftsOffset > 0) && (
                <div className="flex items-center justify-between text-xs text-muted-foreground" data-testid="studio-shifts-pagination">
                  <span>
                    Hiển thị {shiftsOffset + 1}–{Math.min(shiftsOffset + data.pagination.shifts.limit, data.pagination.shifts.total)} / {data.pagination.shifts.total} ca
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={shiftsOffset === 0 || loading} onClick={() => setShiftsOffset((o) => Math.max(0, o - 250))}>
                      Trang trước
                    </Button>
                    <Button size="sm" variant="outline" disabled={!data.pagination.shifts.hasMore || loading} onClick={() => setShiftsOffset((o) => o + 250)}>
                      Trang sau
                    </Button>
                  </div>
                </div>
              )}

              <div className="grid gap-4 pt-2 lg:grid-cols-2">
                <div className="space-y-2 rounded-md border p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <ClipboardPaste className="h-3.5 w-3.5" /> Dán bảng 2 cột (`shift_id[Tab/phẩy]studio`)
                  </div>
                  <Textarea
                    rows={3}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder="shift-id-1&#9;Studio 01&#10;shift-id-2&#9;"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!pasteText.trim()}
                    onClick={() => {
                      const parsed = parseStudioPasteText(pasteText, shifts)
                      const invalid = parsed.filter((p) => p.error)
                      if (invalid.length > 0) {
                        toast({ title: `${invalid.length} dòng không hợp lệ (${invalid[0].shiftId})`, variant: 'destructive' })
                      }
                      const byId = new Map(shifts.map((s) => [s.id, s]))
                      for (const row of parsed) {
                        const s = byId.get(row.shiftId)
                        if (s) setDraftForShift(s, row.studio)
                      }
                      setPasteText('')
                    }}
                  >
                    Nạp vào nháp
                  </Button>
                </div>

                <div className="space-y-2 rounded-md border p-3">
                  <div className="text-xs font-semibold">Lưu / Mở phương án phân bổ (PostgreSQL)</div>
                  <div className="flex gap-2">
                    <Input value={planName} onChange={(e) => setPlanName(e.target.value)} placeholder="Tên phương án nháp…" />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={saving || !planName.trim() || draftMap.size === 0}
                      onClick={async () => {
                        const assignments = [...draftMap.entries()].map(([shift_id, studio]) => ({ shift_id, studio }))
                        const ok = await postStudioCommand(
                          { operation: 'save_plan', payload: { name: planName.trim(), assignments } },
                          'Đã lưu phương án phân bổ vào CSDL.',
                        )
                        if (ok) setPlanName('')
                      }}
                    >
                      Lưu phương án
                    </Button>
                  </div>
                  <div className="space-y-1">
                    {(data?.plans ?? []).map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2.5 py-1.5 text-xs">
                        <span>{p.name} ({p.assignments.length} ca)</span>
                        <div className="flex gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              const next = new Map(draftMap)
                              for (const item of p.assignments) next.set(item.shift_id, item.studio)
                              setDraftMap(next)
                              toast({ title: `Đã nạp phương án "${p.name}" vào nháp.` })
                            }}
                          >
                            Nạp
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void postStudioCommand({ operation: 'archive_plan', payload: { plan_id: p.id } }, 'Đã lưu trữ phương án.')}
                          >
                            Xóa
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </section>
        </TabsContent>

        {/* 4. CONFLICTS TAB */}
        <TabsContent value="conflicts" className="space-y-4">
          <section className="zp">
            <div>
              <h3 className="flex items-center gap-2 text-base">
                <AlertTriangle className="h-4 w-4 text-red-600" />
                Xung đột &amp; Vi phạm cấu hình phòng
              </h3>
              <p>
                Bao gồm trùng ca, đặt chỗ độc lập, vi phạm giờ mở phòng / setup / dọn dẹp và cảnh báo xung đột ẩn khác phạm vi Brand.
              </p>
            </div>
            <div className="space-y-2 text-xs">
              {conflicts.map((c, idx) => (
                <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded border border-red-200 bg-red-50/40 p-3">
                  <div>
                    <div className="font-semibold text-red-900">{c.roomName}: {c.firstLabel} ⇄ {c.secondLabel}</div>
                    <div className="text-red-800">
                      Trùng khoảng: {new Date(c.overlapStartMs).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} – {new Date(c.overlapEndMs).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                    </div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setTab('bulk')}>Điều chỉnh tại Phân bổ</Button>
                </div>
              ))}
              {conflicts.length === 0 && (
                <p className="py-6 text-center text-muted-foreground">Không phát hiện xung đột lịch phòng nào.</p>
              )}
            </div>
          </section>
        </TabsContent>

        {/* 5. OPTIMIZER TAB */}
        <TabsContent value="optimize" className="space-y-4">
          <section className="zp">
            <div>
              <h3 className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                Tối ưu phân bổ (Đề xuất Heuristic — không tự ghi)
              </h3>
              <p>
                Đưa ra gợi ý phân phòng nháp theo ưu tiên đã chọn; không cam kết tối ưu toán học toàn cục và chỉ lưu khi bạn xác nhận lô.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-3">
                <Select value={optScope} onValueChange={(v) => setOptScope(v as 'missing' | 'selected' | 'all')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="missing">Chỉ ca thiếu phòng hoặc đang xung đột</SelectItem>
                    <SelectItem value="selected">Chỉ các ca đang chọn ({selectedShiftIds.size})</SelectItem>
                    <SelectItem value="all">Toàn bộ ca có thể chỉnh trong kỳ</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={optStrategy} onValueChange={(v) => setOptStrategy(v as 'layout' | 'balance' | 'cost')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="layout">Ưu tiên đúng layout / giữ phòng cũ</SelectItem>
                    <SelectItem value="balance">Cân bằng số ca giữa các phòng</SelectItem>
                    <SelectItem value="cost">Ưu tiên phòng chi phí/giờ thấp</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  onClick={() => {
                    const res = suggestStudioAllocations({
                      shifts: filteredShifts,
                      targetShiftIds: optScope === 'selected' ? selectedShiftIds : undefined,
                      onlyMissingOrConflicted: optScope === 'missing',
                      strategy: optStrategy,
                      rooms,
                      allShifts: shifts,
                      bookings,
                    })
                    setDraftMap((prev) => {
                      const next = new Map(prev)
                      for (const [sid, rName] of res.proposed.entries()) next.set(sid, rName)
                      return next
                    })
                    setOptUnplaced(res.unplacedReasons)
                    toast({ title: `Đã tạo ${res.proposed.size} đề xuất nháp (chưa ghi DB).` })
                  }}
                >
                  Chạy gợi ý nháp
                </Button>
              </div>
              {optUnplaced.length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50/40 p-3 text-xs text-amber-900 space-y-1">
                  <div className="font-semibold">Không thể gợi ý cho {optUnplaced.length} ca:</div>
                  {optUnplaced.slice(0, 8).map((u) => <div key={u.shiftId}>• {u.shiftId}: {u.reason}</div>)}
                </div>
              )}
            </div>
          </section>
        </TabsContent>

        {/* 6. BOOKING TAB */}
        <TabsContent value="booking" className="space-y-4">
          <section className="zp">
            <div className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base">
                  {editBookingId ? 'Cập nhật đặt phòng / khóa phòng' : 'Tạo đặt phòng / Bảo trì / Khóa phòng'}
                </h3>
                <p>Kiểm tra trùng lịch thực tế với ca livestream, buffer setup/dọn và version trên máy chủ.</p>
              </div>
              {isAdmin && (
                <Link href="/maintenance" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
                  Đặt lịch bảo trì hệ thống
                </Link>
              )}
            </div>
            <div className="grid gap-3 md:grid-cols-5">
              <Select value={bkRoomId || '__none__'} onValueChange={(v) => setBkRoomId(v === '__none__' ? '' : v)}>
                <SelectTrigger><SelectValue placeholder="Chọn phòng…" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Chọn phòng…</SelectItem>
                  {rooms.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={bkKind} onValueChange={(v) => setBkKind(v as StudioBookingKind)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STUDIO_BOOKING_KINDS.map((k) => <SelectItem key={k} value={k}>{BOOKING_KIND_LABEL[k]}</SelectItem>)}
                </SelectContent>
              </Select>
              <Input value={bkTitle} onChange={(e) => setBkTitle(e.target.value)} placeholder="Tiêu đề đặt chỗ…" />
              <Input type="datetime-local" value={bkStart} onChange={(e) => setBkStart(e.target.value)} aria-label="Bắt đầu" />
              <Input type="datetime-local" value={bkEnd} onChange={(e) => setBkEnd(e.target.value)} aria-label="Kết thúc" />
              <Input className="md:col-span-5" value={bkNotes} onChange={(e) => setBkNotes(e.target.value)} placeholder="Ghi chú đặt chỗ (tùy chọn)…" />
              <div className="flex flex-wrap gap-2 md:col-span-5">
                <Button
                  size="sm"
                  data-testid="studio-save-booking-btn"
                  disabled={saving || !bkRoomId || !bkTitle.trim()}
                  onClick={async () => {
                    const ok = await postStudioCommand(
                      {
                        operation: 'upsert_booking',
                        payload: {
                          ...(editBookingId ? { id: editBookingId, expected_version: editBookingVersion } : {}),
                          room_id: bkRoomId,
                          kind: bkKind,
                          title: bkTitle.trim(),
                          notes: bkNotes.trim() || null,
                          start_at: `${bkStart}:00+07:00`,
                          end_at: `${bkEnd}:00+07:00`,
                        },
                      },
                      editBookingId ? 'Đã cập nhật đặt phòng.' : 'Đã lưu đặt phòng.',
                    )
                    if (ok) {
                      setEditBookingId(undefined)
                      setEditBookingVersion(undefined)
                      setBkTitle('')
                      setBkNotes('')
                    }
                  }}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> {editBookingId ? 'Cập nhật đặt phòng' : 'Lưu đặt phòng'}
                </Button>
                {editBookingId && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditBookingId(undefined)
                      setEditBookingVersion(undefined)
                      setBkTitle('')
                      setBkNotes('')
                    }}
                  >
                    Hủy sửa
                  </Button>
                )}
              </div>
            </div>
          </section>

          <section className="zp">
            <div><h3 className="text-base">Danh sách đặt phòng đang hiệu lực</h3></div>
            <div className="space-y-2 text-xs">
              {bookings.map((b) => {
                const roomName = rooms.find((r) => r.id === b.room_id)?.name ?? b.room_id
                const toLocalInput = (iso: string) => {
                  const parts = new Intl.DateTimeFormat('sv-SE', {
                    timeZone: 'Asia/Ho_Chi_Minh',
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  }).format(new Date(iso))
                  return parts.replace(' ', 'T')
                }
                return (
                  <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2.5">
                    <div>
                      <span className="font-semibold">{roomName}</span> · <Badge variant="outline">{BOOKING_KIND_LABEL[b.kind]}</Badge> · {b.title}{' '}
                      <span className="text-muted-foreground">· v{b.version}</span>
                      <div className="text-muted-foreground">
                        {new Date(b.start_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} – {new Date(b.end_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {!b.shift_id && (
                        <Button
                          size="sm"
                          variant="outline"
                          data-testid={`studio-edit-booking-${b.id}`}
                          disabled={saving}
                          onClick={() => {
                            setEditBookingId(b.id)
                            setEditBookingVersion(b.version)
                            setBkRoomId(b.room_id)
                            setBkKind(b.kind)
                            setBkTitle(b.title)
                            setBkNotes(b.notes ?? '')
                            setBkStart(toLocalInput(b.start_at))
                            setBkEnd(toLocalInput(b.end_at))
                          }}
                        >
                          <Pencil className="mr-1 h-3 w-3" /> Sửa
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={saving}
                        onClick={() =>
                          void postStudioCommand(
                            { operation: 'cancel_booking', payload: { id: b.id, expected_version: b.version, reason: 'Hủy từ Studio Coordinator' } },
                            'Đã hủy đặt phòng.',
                          )
                        }
                      >
                        Hủy đặt chỗ
                      </Button>
                    </div>
                  </div>
                )
              })}
              {bookings.length === 0 && <p className="py-4 text-center text-muted-foreground">Chưa có đặt phòng nào.</p>}
            </div>
          </section>
        </TabsContent>

        {/* 7. ANALYTICS TAB */}
        <TabsContent value="analytics" className="space-y-4">
          <section className="zp">
            <div className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-base">
                  <BarChart3 className="h-4 w-4 text-blue-600" />
                  Phân tích công suất &amp; Nhu cầu phòng
                </h3>
                <p>
                  Hợp nhất khoảng chiếm dụng tránh đếm đôi. Chỉ tính GMV/giờ trên báo cáo đã xác nhận (metrics_confirmed); thiếu dữ liệu hiển thị “—”.
                </p>
              </div>
              <div className="flex gap-1">
                {([7, 14, 30] as const).map((d) => (
                  <Button key={d} size="sm" variant={horizonDays === d ? 'default' : 'outline'} onClick={() => setHorizonDays(d)}>
                    Nhu cầu {d} ngày ({horizonShifts.length} ca)
                  </Button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="p-2">Phòng</th>
                    <th className="p-2">Số ca</th>
                    <th className="p-2">Chiếm dụng / Khả dụng</th>
                    <th className="p-2">Setup+Dọn</th>
                    <th className="p-2">Tỷ lệ sử dụng</th>
                    <th className="p-2">Chi phí kế hoạch</th>
                    <th className="p-2">GMV/h (Confirmed)</th>
                  </tr>
                </thead>
                <tbody>
                  {capacityMetrics.map((m) => (
                    <tr key={m.roomId} className="border-t">
                      <td className="p-2 font-medium">{m.roomName}</td>
                      <td className="p-2">{m.shiftCount}</td>
                      <td className="p-2">{(m.busyMinutes / 60).toFixed(1)}h / {(m.availableMinutes / 60).toFixed(1)}h</td>
                      <td className="p-2">{m.setupCleanMinutes}p</td>
                      <td className="p-2">{m.utilizationPct != null ? `${m.utilizationPct}%` : '—'}</td>
                      <td className="p-2">{m.estimatedCostVnd != null ? `${m.estimatedCostVnd.toLocaleString('vi-VN')}đ` : '—'}</td>
                      <td className="p-2">{m.gmvPerHourVnd != null ? `${m.gmvPerHourVnd.toLocaleString('vi-VN')}đ/h` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </TabsContent>

        {/* 8. HISTORY TAB */}
        <TabsContent value="history" className="space-y-4">
          <section className="zp">
            <div>
              <h3 className="flex items-center gap-2 text-base">
                <History className="h-4 w-4 text-slate-600" />
                Lịch sử thao tác Studio &amp; Hoàn tác lô
              </h3>
              <p>Hoàn tác lô gần nhất kiểm tra lại version và xung đột hiện hành trước khi khôi phục.</p>
            </div>
            <div className="space-y-2 text-xs">
              {(data?.events ?? []).map((e) => (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2.5">
                  <div>
                    <Badge variant="outline">{e.action}</Badge> · <span className="font-medium">{e.reason}</span>
                    {e.undone_at && <Badge variant="secondary" className="ml-2">Đã hoàn tác</Badge>}
                    <div className="text-muted-foreground">{new Date(e.created_at).toLocaleString('vi-VN')}</div>
                  </div>
                  {e.action === 'batch_assign' && !e.undone_at && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={saving}
                      onClick={() =>
                        void postStudioCommand(
                          { operation: 'undo_batch', payload: { event_id: e.id, reason: 'Hoàn tác từ Lịch sử Studio' } },
                          'Đã hoàn tác lô phân bổ.',
                        )
                      }
                    >
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Hoàn tác lô
                    </Button>
                  )}
                </div>
              ))}
              {(data?.events ?? []).length === 0 && <p className="py-4 text-center text-muted-foreground">Chưa có sự kiện Studio nào.</p>}
              {data?.pagination?.events && (data.pagination.events.total > data.pagination.events.limit || eventsOffset > 0) && (
                <div className="flex items-center justify-between pt-2 text-muted-foreground" data-testid="studio-events-pagination">
                  <span>
                    {eventsOffset + 1}–{Math.min(eventsOffset + data.pagination.events.limit, data.pagination.events.total)} / {data.pagination.events.total}
                  </span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={eventsOffset === 0 || loading} onClick={() => setEventsOffset((o) => Math.max(0, o - 25))}>
                      Trang trước
                    </Button>
                    <Button size="sm" variant="outline" disabled={!data.pagination.events.hasMore || loading} onClick={() => setEventsOffset((o) => o + 25)}>
                      Trang sau
                    </Button>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2 pt-2">
                <Link href="/audit" className={buttonVariants({ variant: 'outline', size: 'sm' })}>Mở Nhật ký kiểm toán</Link>
                <Link href="/notifications" className={buttonVariants({ variant: 'outline', size: 'sm' })}>Mở Thông báo</Link>
              </div>
            </div>
          </section>
        </TabsContent>

        {/* 9. CATALOG TAB */}
        <TabsContent value="catalog" className="space-y-4">
          <section className="zp">
            <div>
              <h3 className="flex items-center gap-2 text-base">
                <Building2 className="h-4 w-4 text-blue-600" />
                {editRoomId ? 'Cập nhật phòng Studio' : 'Thêm phòng Studio vào danh mục chung'}
              </h3>
              <p>Quản trị phòng vật lý, phạm vi Brand, layout, thiết bị, giờ mở/đóng, buffer và chi phí/giờ.</p>
            </div>
            <div className="grid gap-3 md:grid-cols-4 text-xs">
              <Input value={rmName} onChange={(e) => setRmName(e.target.value)} placeholder="Tên phòng (VD: Studio 01)…" />
              <Select value={rmBrandId} onValueChange={setRmBrandId} disabled={!isAdmin && rmBrandId === '__all__'}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {isAdmin && <SelectItem value="__all__">Dùng chung toàn hệ thống</SelectItem>}
                  {brands.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Input value={rmLocation} onChange={(e) => setRmLocation(e.target.value)} placeholder="Cơ sở / Tầng…" />
              <Input value={rmLayout} onChange={(e) => setRmLayout(e.target.value)} placeholder="Layout chuẩn…" />
              <Input value={rmEquipment} onChange={(e) => setRmEquipment(e.target.value)} placeholder="Thiết bị (cách bởi dấu phẩy)…" />
              <Input type="number" value={rmOpenMin} onChange={(e) => setRmOpenMin(e.target.value)} placeholder="Phút mở (0..1439)" />
              <Input type="number" value={rmCloseMin} onChange={(e) => setRmCloseMin(e.target.value)} placeholder="Phút đóng (1..1440)" />
              <Input type="number" value={rmSetupMin} onChange={(e) => setRmSetupMin(e.target.value)} placeholder="Setup (phút)" />
              <Input type="number" value={rmCleanMin} onChange={(e) => setRmCleanMin(e.target.value)} placeholder="Dọn dẹp (phút)" />
              <Input type="number" value={rmCostVnd} onChange={(e) => setRmCostVnd(e.target.value)} placeholder="Chi phí/giờ (VND)" />
              <label className="flex items-center gap-2">
                <Switch checked={rmReady} onCheckedChange={setRmReady} />
                <span>Sẵn sàng vận hành</span>
              </label>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={saving || !rmName.trim()}
                  data-testid="studio-save-room-btn"
                  onClick={async () => {
                    const existing = rooms.find((r) => r.id === editRoomId)
                    const ok = await postStudioCommand(
                      {
                        operation: 'upsert_room',
                        payload: {
                          id: editRoomId,
                          name: rmName.trim(),
                          brand_id: rmBrandId === '__all__' ? null : rmBrandId,
                          location: rmLocation.trim() || null,
                          layout: rmLayout.trim() || null,
                          equipment: rmEquipment.split(',').map((s) => s.trim()).filter(Boolean),
                          ready: rmReady,
                          open_minute: Number(rmOpenMin) || 0,
                          close_minute: Number(rmCloseMin) || 1440,
                          setup_minutes: Number(rmSetupMin) || 0,
                          clean_minutes: Number(rmCleanMin) || 0,
                          hourly_cost_vnd: rmCostVnd.trim() ? Number(rmCostVnd) : null,
                          expected_version: existing?.version,
                        },
                      },
                      editRoomId ? 'Đã cập nhật cấu hình phòng.' : 'Đã thêm phòng mới.',
                    )
                    if (ok) {
                      setEditRoomId(undefined)
                      setRmName('')
                    }
                  }}
                >
                  {editRoomId ? 'Cập nhật phòng' : 'Thêm phòng'}
                </Button>
                {editRoomId && <Button size="sm" variant="ghost" onClick={() => setEditRoomId(undefined)}>Hủy</Button>}
              </div>
            </div>
          </section>

          <section className="zp">
            <div className="space-y-2 pt-4 text-xs">
              {rooms.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2.5">
                  <div>
                    <span className="font-semibold text-sm">{r.name}</span> · <Badge variant="outline">{brandName(r.brand_id)}</Badge>{' '}
                    {!r.ready && <Badge variant="destructive">Tạm ngưng</Badge>}
                    <div className="text-muted-foreground">
                      {r.location || 'Chưa gắn cơ sở'} · {r.layout || 'Mọi layout'} · {formatClockMinute(r.open_minute)}–{formatClockMinute(r.close_minute)} · Setup {r.setup_minutes}p / Dọn {r.clean_minutes}p · v{r.version}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditRoomId(r.id)
                      setRmName(r.name)
                      setRmBrandId(r.brand_id ?? '__all__')
                      setRmLocation(r.location ?? '')
                      setRmLayout(r.layout ?? '')
                      setRmEquipment(r.equipment.join(', '))
                      setRmOpenMin(String(r.open_minute))
                      setRmCloseMin(String(r.close_minute))
                      setRmSetupMin(String(r.setup_minutes))
                      setRmCleanMin(String(r.clean_minutes))
                      setRmCostVnd(r.hourly_cost_vnd != null ? String(r.hourly_cost_vnd) : '')
                      setRmReady(r.ready)
                    }}
                  >
                    Chỉnh sửa
                  </Button>
                </div>
              ))}
            </div>
          </section>
        </TabsContent>
      </Tabs>
        </div>
      </div>
    </div>
  )
}
