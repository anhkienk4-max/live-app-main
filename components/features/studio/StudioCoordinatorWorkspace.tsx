'use client'

import * as React from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardPaste,
  Download,
  History,
  Layers,
  Lock,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react'
import { PageHeader, PageHeaderContent, PageShell } from '@/components/ui/archetypes'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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

interface StudioApiPayload {
  rooms: StudioRoomRecord[]
  bookings: StudioBookingRecord[]
  plans: AllocationPlanRow[]
  events: AllocationEventRow[]
  shifts: StudioShiftSummary[]
  brands: Array<{ id: string; name: string }>
  platforms: Array<{ id: string; name: string }>
  canManage: boolean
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
  const [bkRoomId, setBkRoomId] = React.useState('')
  const [bkKind, setBkKind] = React.useState<StudioBookingKind>('prep')
  const [bkTitle, setBkTitle] = React.useState('')
  const [bkStart, setBkStart] = React.useState(() => `${todayIso}T09:00`)
  const [bkEnd, setBkEnd] = React.useState(() => `${todayIso}T11:00`)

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
      const qs = new URLSearchParams({ from: addDaysIso(fromDate, -1), to: addDaysIso(toDate, 31) })
      const res = await fetch(`/api/studio?${qs.toString()}`, { cache: 'no-store' })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.ok) throw new Error(json?.error?.code || `HTTP_${res.status}`)
      setData(json.data as StudioApiPayload)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'STUDIO_LOAD_FAILED')
    } finally {
      setLoading(false)
    }
  }, [canManage, fromDate, toDate])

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

  async function postStudioCommand(body: unknown, okMsg: string): Promise<boolean> {
    setSaving(true)
    try {
      const res = await fetch('/api/studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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
      <PageShell archetype="schedule">
        <p className="text-sm text-muted-foreground">{language === 'vi' ? 'Đang tải Trung tâm điều phối Studio…' : 'Loading Studio Coordinator…'}</p>
      </PageShell>
    )
  }

  if (!canManage) {
    return (
      <PageShell archetype="schedule">
        <Card data-testid="studio-restricted-banner" className="border-amber-200 bg-amber-50/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Lock className="h-4 w-4 text-amber-700" />
              {language === 'vi' ? 'Không có quyền điều phối Studio' : 'Studio Coordination Restricted'}
            </CardTitle>
            <CardDescription>
              {language === 'vi'
                ? 'Điều phối Studio dành cho Admin và Leader có phạm vi quản lý ca. Thành viên xem lịch ca của mình tại Lịch / Ca của tôi.'
                : 'Studio Coordinator is limited to Admins and Leaders. Members can view assigned studios under Calendar / My Schedule.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link href="/calendar?tab=mine" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {language === 'vi' ? 'Mở Lịch trình của tôi' : 'Open My Schedule'}
            </Link>
            <Link href="/" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              {language === 'vi' ? 'Quay lại Tổng quan' : 'Return to Dashboard'}
            </Link>
          </CardContent>
        </Card>
      </PageShell>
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

  const occItems = computeOccupancyIntervals(filteredShifts, rooms, bookings, draftMap)

  return (
    <PageShell archetype="schedule" data-testid="studio-coordinator-workspace">
      <PageHeader>
        <PageHeaderContent>
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-blue-600" />
            <h1 className="text-xl font-semibold tracking-tight md:text-2xl">
              {language === 'vi' ? 'Trung tâm điều phối Studio' : 'Studio Coordinator'}
            </h1>
            {loading && <Badge variant="outline">Đang đồng bộ…</Badge>}
            {draftMap.size > 0 && (
              <Badge data-testid="studio-draft-badge" variant={draftHasErrors ? 'destructive' : 'default'}>
                {draftMap.size} thay đổi nháp {draftHasErrors ? '(có lỗi)' : ''}
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {language === 'vi'
              ? 'Quản lý danh mục phòng, timeline đa phòng, đặt chỗ, xung đột và tối ưu phân bổ có kiểm tra version & bảo trì.'
              : 'Manage studio rooms, multi-room timelines, bookings, conflicts, and version-checked batch allocations.'}
          </p>
        </PageHeaderContent>
        <div className="flex flex-wrap items-center gap-2">
          {draftMap.size > 0 && (
            <>
              <Button size="sm" variant="outline" onClick={() => setDraftMap(new Map())}>
                Hủy nháp ({draftMap.size})
              </Button>
              <Button
                size="sm"
                data-testid="studio-commit-batch-btn"
                disabled={saving || draftHasErrors}
                onClick={() => void commitDraftBatch()}
              >
                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                Áp dụng lô ({draftMap.size})
              </Button>
            </>
          )}
          <Link href="/calendar" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {language === 'vi' ? 'Mở Lịch ca' : 'Open Calendar'}
          </Link>
        </div>
      </PageHeader>

      {loadError && (
        <Card className="mb-4 border-red-200 bg-red-50/40">
          <CardContent className="flex items-center justify-between gap-2 py-3 text-sm text-red-800">
            <span>Không tải được dữ liệu Studio: {loadError}</span>
            <Button size="sm" variant="outline" onClick={() => void loadStudio()}>Thử lại</Button>
          </CardContent>
        </Card>
      )}

      {/* Shared filter bar across Studio Coordinator tabs */}
      <Card className="mb-4">
        <CardContent className="grid gap-2.5 pt-4 sm:grid-cols-2 lg:grid-cols-6">
          <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} aria-label="Từ ngày" />
          <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} aria-label="Đến ngày" />
          <Select value={brandFilter} onValueChange={setBrandFilter}>
            <SelectTrigger><SelectValue placeholder="Brand" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả Brand</SelectItem>
              {brands.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={roomFilter} onValueChange={setRoomFilter}>
            <SelectTrigger><SelectValue placeholder="Phòng" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả phòng</SelectItem>
              <SelectItem value="__unassigned__">Chưa phân phòng</SelectItem>
              {rooms.map((r) => <SelectItem key={r.id} value={r.name}>{r.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger><SelectValue placeholder="Trạng thái" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Mọi trạng thái ca</SelectItem>
              <SelectItem value="scheduled">Đã lên lịch</SelectItem>
              <SelectItem value="preparing">Chuẩn bị</SelectItem>
              <SelectItem value="live">Đang live</SelectItem>
              <SelectItem value="completed">Hoàn thành</SelectItem>
            </SelectContent>
          </Select>
          <Input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Tìm ca, brand, phòng…" />
        </CardContent>
      </Card>

      <Tabs value={activeTab} onValueChange={(v) => setTab(v as StudioTab)} className="space-y-4">
        <div className="max-w-full overflow-x-auto pb-1">
          <TabsList className="inline-flex h-auto min-w-max gap-1">
            <TabsTrigger value="overview" data-testid="studio-tab-overview">Tổng quan</TabsTrigger>
            <TabsTrigger value="schedule" data-testid="studio-tab-schedule">Lịch phòng</TabsTrigger>
            <TabsTrigger value="bulk" data-testid="studio-tab-bulk">Phân bổ hàng loạt</TabsTrigger>
            <TabsTrigger value="conflicts" data-testid="studio-tab-conflicts">Xung đột ({conflicts.length})</TabsTrigger>
            <TabsTrigger value="optimize" data-testid="studio-tab-optimize">Tối ưu phân bổ</TabsTrigger>
            <TabsTrigger value="booking" data-testid="studio-tab-booking">Đặt phòng ({bookings.length})</TabsTrigger>
            <TabsTrigger value="analytics" data-testid="studio-tab-analytics">Phân tích công suất</TabsTrigger>
            <TabsTrigger value="history" data-testid="studio-tab-history">Lịch sử</TabsTrigger>
            <TabsTrigger value="catalog" data-testid="studio-tab-catalog">Danh mục &amp; cấu hình ({rooms.length})</TabsTrigger>
          </TabsList>
        </div>

        {/* 1. OVERVIEW TAB */}
        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Ca theo lịch</div><div className="mt-1 text-2xl font-bold">{filteredShifts.length}</div></CardContent></Card>
            <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Đã phân phòng</div><div className="mt-1 text-2xl font-bold text-emerald-700">{assignedCount}</div></CardContent></Card>
            <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Chưa phân phòng</div><div className="mt-1 text-2xl font-bold text-amber-700">{unassignedCount}</div></CardContent></Card>
            <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Xung đột</div><div className="mt-1 text-2xl font-bold text-red-700">{conflicts.length}</div></CardContent></Card>
            <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Đang Live</div><div className="mt-1 text-2xl font-bold text-blue-700">{liveCount}</div></CardContent></Card>
            <Card><CardContent className="pt-4"><div className="text-xs text-muted-foreground">Công suất sử dụng</div><div className="mt-1 text-2xl font-bold">{overallUtil}</div></CardContent></Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Công suất theo phòng</CardTitle>
                <Button size="sm" variant="outline" onClick={() => setTab('analytics')}>Xem phân tích</Button>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {capacityMetrics.map((m) => (
                  <div key={m.roomId} className="flex items-center justify-between gap-3 rounded border p-2.5">
                    <div>
                      <div className="font-semibold text-slate-900">{m.roomName}</div>
                      <div className="text-muted-foreground">{m.shiftCount} ca · {Math.round(m.busyMinutes / 60 * 10) / 10}h / {Math.round(m.availableMinutes / 60 * 10) / 10}h khả dụng</div>
                    </div>
                    <Badge variant={m.conflictCount > 0 ? 'destructive' : 'secondary'}>
                      {m.utilizationPct != null ? `${m.utilizationPct}%` : 'Chưa mở'}
                    </Badge>
                  </div>
                ))}
                {capacityMetrics.length === 0 && <p className="text-muted-foreground">Chưa có phòng trong danh mục. Mở tab Danh mục để thêm.</p>}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Cảnh báo cần xử lý</CardTitle>
                <Button size="sm" variant="outline" onClick={() => setTab(conflicts.length > 0 ? 'conflicts' : 'bulk')}>Mở xử lý</Button>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {conflicts.slice(0, 6).map((c, idx) => (
                  <div key={idx} className="rounded border border-red-200 bg-red-50/40 p-2.5 text-red-900">
                    <span className="font-semibold">{c.roomName}:</span> {c.firstLabel} ⇄ {c.secondLabel}
                  </div>
                ))}
                {unassignedCount > 0 && (
                  <div className="rounded border border-amber-200 bg-amber-50/40 p-2.5 text-amber-900">
                    Còn {unassignedCount} ca chưa gán phòng trong khoảng ngày đang lọc.
                  </div>
                )}
                {conflicts.length === 0 && unassignedCount === 0 && (
                  <p className="py-4 text-center text-muted-foreground">Không có xung đột hoặc ca thiếu phòng trong kỳ đang chọn.</p>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* 2. SCHEDULE TIMELINE TAB */}
        <TabsContent value="schedule" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CalendarClock className="h-4 w-4 text-blue-600" />
                Lịch chiếm dụng theo phòng (giờ ICT)
              </CardTitle>
              <CardDescription>
                Hiển thị ca trực + đặt chỗ độc lập + bảo trì/khóa phòng và thời gian buffer setup/dọn dẹp. Đổi phòng đưa vào hàng nháp để kiểm tra trước khi lưu.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 overflow-x-auto">
              {rooms.map((r) => {
                const roomOcc = occItems
                  .filter((o) => o.roomName.toLowerCase() === r.name.toLowerCase())
                  .sort((a, b) => a.startMs - b.startMs)
                return (
                  <div key={r.id} className="rounded-md border p-3">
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
                    <div className="flex flex-wrap gap-2">
                      {roomOcc.map((item) => {
                        const timeLabel = `${new Date(item.startMs).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })}–${new Date(item.endMs).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' })}`
                        return (
                          <div
                            key={item.key}
                            className={cn(
                              'rounded border px-2.5 py-1.5 text-xs',
                              item.kind === 'shift' ? 'border-blue-200 bg-blue-50 text-blue-950' :
                                item.kind === 'maintenance' || item.kind === 'blocked' ? 'border-red-200 bg-red-50 text-red-900' :
                                  'border-slate-200 bg-slate-50 text-slate-900',
                            )}
                          >
                            <div className="font-medium">{item.label}</div>
                            <div className="text-[11px] opacity-80">{timeLabel}</div>
                            {item.shift && isShiftRoomEditable(item.shift) && (
                              <div className="mt-1">
                                <select
                                  aria-label={`Đổi phòng cho ${item.label}`}
                                  className="h-7 rounded border bg-white px-1.5 text-[11px]"
                                  value={draftMap.has(item.shift.id) ? (draftMap.get(item.shift.id) ?? '') : (item.shift.studio ?? '')}
                                  onChange={(e) => setDraftForShift(item.shift!, e.target.value || null)}
                                >
                                  <option value="">Bỏ gán phòng</option>
                                  {rooms.filter((x) => x.ready).map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}
                                </select>
                              </div>
                            )}
                          </div>
                        )
                      })}
                      {roomOcc.length === 0 && <span className="text-xs text-muted-foreground">Trống trong kỳ chọn</span>}
                    </div>
                  </div>
                )
              })}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. BULK ALLOCATION TAB */}
        <TabsContent value="bulk" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Phân bổ phòng hàng loạt &amp; Phương án nháp</CardTitle>
              <CardDescription>
                Chỉnh phòng từng dòng, gán cùng phòng, hoán đổi 2 ca, dán bảng 2 cột từ Sheet hoặc lưu phương án nháp vào cơ sở dữ liệu.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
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
              </div>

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
            </CardContent>
          </Card>
        </TabsContent>

        {/* 4. CONFLICTS TAB */}
        <TabsContent value="conflicts" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="h-4 w-4 text-red-600" />
                Xung đột &amp; Vi phạm cấu hình phòng
              </CardTitle>
              <CardDescription>
                Bao gồm trùng ca, đặt chỗ độc lập, vi phạm giờ mở phòng / setup / dọn dẹp và cảnh báo xung đột ẩn khác phạm vi Brand.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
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
            </CardContent>
          </Card>
        </TabsContent>

        {/* 5. OPTIMIZER TAB */}
        <TabsContent value="optimize" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                Tối ưu phân bổ (Đề xuất Heuristic — không tự ghi)
              </CardTitle>
              <CardDescription>
                Đưa ra gợi ý phân phòng nháp theo ưu tiên đã chọn; không cam kết tối ưu toán học toàn cục và chỉ lưu khi bạn xác nhận lô.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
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
            </CardContent>
          </Card>
        </TabsContent>

        {/* 6. BOOKING TAB */}
        <TabsContent value="booking" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Tạo đặt phòng / Bảo trì / Khóa phòng</CardTitle>
              <CardDescription>Kiểm tra trùng lịch thực tế với ca livestream và buffer setup/dọn trên máy chủ.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-5">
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
              <div className="md:col-span-5">
                <Button
                  size="sm"
                  disabled={saving || !bkRoomId || !bkTitle.trim()}
                  onClick={async () => {
                    const ok = await postStudioCommand(
                      {
                        operation: 'upsert_booking',
                        payload: {
                          room_id: bkRoomId,
                          kind: bkKind,
                          title: bkTitle.trim(),
                          start_at: `${bkStart}:00+07:00`,
                          end_at: `${bkEnd}:00+07:00`,
                        },
                      },
                      'Đã lưu đặt phòng.',
                    )
                    if (ok) setBkTitle('')
                  }}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> Lưu đặt phòng
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Danh sách đặt phòng đang hiệu lực</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs">
              {bookings.map((b) => {
                const roomName = rooms.find((r) => r.id === b.room_id)?.name ?? b.room_id
                return (
                  <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2.5">
                    <div>
                      <span className="font-semibold">{roomName}</span> · <Badge variant="outline">{BOOKING_KIND_LABEL[b.kind]}</Badge> · {b.title}
                      <div className="text-muted-foreground">
                        {new Date(b.start_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} – {new Date(b.end_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                      </div>
                    </div>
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
                )
              })}
              {bookings.length === 0 && <p className="py-4 text-center text-muted-foreground">Chưa có đặt phòng nào.</p>}
            </CardContent>
          </Card>
        </TabsContent>

        {/* 7. ANALYTICS TAB */}
        <TabsContent value="analytics" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <BarChart3 className="h-4 w-4 text-blue-600" />
                  Phân tích công suất &amp; Nhu cầu phòng
                </CardTitle>
                <CardDescription>
                  Hợp nhất khoảng chiếm dụng tránh đếm đôi. Chỉ tính GMV/giờ trên báo cáo đã xác nhận (metrics_confirmed); thiếu dữ liệu hiển thị “—”.
                </CardDescription>
              </div>
              <div className="flex gap-1">
                {([7, 14, 30] as const).map((d) => (
                  <Button key={d} size="sm" variant={horizonDays === d ? 'default' : 'outline'} onClick={() => setHorizonDays(d)}>
                    Nhu cầu {d} ngày ({horizonShifts.length} ca)
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="overflow-x-auto">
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
            </CardContent>
          </Card>
        </TabsContent>

        {/* 8. HISTORY TAB */}
        <TabsContent value="history" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="h-4 w-4 text-slate-600" />
                Lịch sử thao tác Studio &amp; Hoàn tác lô
              </CardTitle>
              <CardDescription>Hoàn tác lô gần nhất kiểm tra lại version và xung đột hiện hành trước khi khôi phục.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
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
            </CardContent>
          </Card>
        </TabsContent>

        {/* 9. CATALOG TAB */}
        <TabsContent value="catalog" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Building2 className="h-4 w-4 text-blue-600" />
                {editRoomId ? 'Cập nhật phòng Studio' : 'Thêm phòng Studio vào danh mục chung'}
              </CardTitle>
              <CardDescription>Quản trị phòng vật lý, phạm vi Brand, layout, thiết bị, giờ mở/đóng, buffer và chi phí/giờ.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-4 text-xs">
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
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-2 pt-4 text-xs">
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
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </PageShell>
  )
}
