'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
import type {
  V40HtmlRoleKey,
  V40Shift,
  V40StaffMember,
} from '@/lib/v40-frontend/contracts'
import { htmlRoleToOperationalRole } from '@/lib/v40-frontend/contracts'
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
} from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon, type V40SvgName } from '@/lib/v40-frontend/icons'
import {
  buildWeekDates,
  formatDateVn,
  formatDayMonthVn,
  formatMinutesHm,
  formatTimeRangeVn,
  isShiftMissingStaff,
  weekdayLabelVn,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import {
  V40BrandMark,
  V40Dialog,
  V40Empty,
  V40Notice,
  V40Pager,
  V40PlatformBadge,
  V40ShiftDetailModal,
  V40StatusBadge,
} from '../common/V40Primitives'

type StaffingTab = 'list' | 'time' | 'matrix' | 'stand' | 'bulk' | 'alerts'
type TimelineAxis = 'studio' | 'hour' | 'person' | 'brand'
type DensityMode = 'compact' | 'normal' | 'detail'
type BulkMode = 'balance' | 'skill' | 'name'

interface StandbyRecord {
  id: string
  staffId: string
  staffName: string
  brand: string
  role: V40HtmlRoleKey
  date: string
  startMinute: number
  endMinute: number
}

interface SlotUnit {
  shift: V40Shift
  segmentId: string | null
  segIndex: number
  roleKey: V40HtmlRoleKey
  roleLabel: string
  startMinute: number
  endMinute: number
  required: number
  assignedNames: string[]
  assignedIds: string[]
  slotKey: string
}

const ROLE_OPTIONS: Array<{ key: V40HtmlRoleKey; vi: string; en: string }> = [
  { key: 'host', vi: 'Host', en: 'Host' },
  { key: 'assist', vi: 'Trợ live', en: 'Assistant' },
  { key: 'tech', vi: 'Kỹ thuật', en: 'Technical' },
]

function parseHm(value: string): number {
  const [h, m] = value.split(':').map(Number)
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0)
}

function buildShiftSlotUnits(shift: V40Shift): SlotUnit[] {
  if (shift.segments.length === 0) {
    return ROLE_OPTIONS.flatMap(r => {
      const req = shift.req[r.key]
      const names = shift.assigned[r.key]
      const ids = shift.assignedStaffIds?.[r.key] ?? []
      if (req <= 0 && names.length === 0) return []
      return [{
        shift,
        segmentId: null,
        segIndex: -1,
        roleKey: r.key,
        roleLabel: r.vi,
        startMinute: shift.startMinute,
        endMinute: shift.endMinute,
        required: req,
        assignedNames: names,
        assignedIds: ids,
        slotKey: `${shift.id}|full|${r.key}`,
      }]
    })
  }
  return shift.segments.flatMap((seg, idx) =>
    ROLE_OPTIONS.flatMap(r => {
      const req = seg.required[r.key]
      const names = seg.assigned[r.key]
      const ids = seg.assignedStaffIds?.[r.key] ?? []
      if (req <= 0 && names.length === 0) return []
      return [{
        shift,
        segmentId: seg.id,
        segIndex: idx,
        roleKey: r.key,
        roleLabel: r.vi,
        startMinute: seg.startMinute,
        endMinute: seg.endMinute,
        required: req,
        assignedNames: names,
        assignedIds: ids,
        slotKey: `${shift.id}|${seg.id}|${r.key}`,
      }]
    }),
  )
}

export function V40StaffingScreen() {
  const router = useRouter()
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const [tab, setTab] = React.useState<StaffingTab>('list')
  const [day, setDay] = React.useState(V40_DEMO_DAY)
  const [axis, setAxis] = React.useState<TimelineAxis>('studio')
  const [brandFilter, setBrandFilter] = React.useState('')
  const [roleFilter, setRoleFilter] = React.useState<V40HtmlRoleKey | ''>('')
  const [onlyGap, setOnlyGap] = React.useState(false)
  const [loadFilter, setLoadFilter] = React.useState<'' | 'high' | 'low'>('')
  const [density, setDensity] = React.useState<DensityMode>('normal')
  const [selectedStaffId, setSelectedStaffId] = React.useState<string>('')
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(20)
  const [detailShift, setDetailShift] = React.useState<V40Shift | null>(null)
  const [assignModalSlot, setAssignModalSlot] = React.useState<SlotUnit | null>(null)
  const [assignPickId, setAssignPickId] = React.useState('')
  const [assignReason, setAssignReason] = React.useState('')

  // Bulk assign controls
  const [bulkFrom, setBulkFrom] = React.useState(V40_DEMO_DAY)
  const [bulkTo, setBulkTo] = React.useState(addV40Days(V40_DEMO_DAY, 6))
  const [bulkMode, setBulkMode] = React.useState<BulkMode>('balance')
  const [bulkTargetStaffId, setBulkTargetStaffId] = React.useState('')
  const [bulkAtomic, setBulkAtomic] = React.useState(false)

  // Standby roster (view-session scratch until dedicated backend contract is aligned)
  const [standby, setStandby] = React.useState<StandbyRecord[]>([
    {
      id: 'STB-01',
      staffId: 'STF-4',
      staffName: 'Lê Hoàng Nam',
      brand: 'ADA',
      role: 'host',
      date: V40_DEMO_DAY,
      startMinute: 960,
      endMinute: 1320,
    },
    {
      id: 'STB-02',
      staffId: 'STF-5',
      staffName: 'Phạm Quỳnh Anh',
      brand: 'L’Oréal Paris',
      role: 'assist',
      date: addV40Days(V40_DEMO_DAY, 1),
      startMinute: 840,
      endMinute: 1140,
    },
  ])
  const [standModalOpen, setStandModalOpen] = React.useState(false)
  const [standForm, setStandForm] = React.useState({
    staffId: 'STF-4',
    brand: 'ADA',
    role: 'host' as V40HtmlRoleKey,
    date: V40_DEMO_DAY,
    fromHm: '16:00',
    toHm: '22:00',
  })

  // Weekly load preview cell drawer
  const [matrixCell, setMatrixCell] = React.useState<{ date: string; staff: V40StaffMember } | null>(null)

  const shiftsQuery = useV40Query(
    ds =>
      ds.listAllScopedShifts({
        search: search || undefined,
        brandNames: brandFilter ? [brandFilter] : undefined,
      }),
    [brandFilter, search],
  )
  const staffQuery = useV40Query(ds => ds.listStaff(), [])

  const assignMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.assignStaffToShift>[0]) => ds.assignStaffToShift(input),
  )
  const unassignMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.unassignStaffFromShift>[0]) => ds.unassignStaffFromShift(input),
  )
  const bulkAssignMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.bulkAssignStaff>[0]) => ds.bulkAssignStaff(input),
  )

  const allShifts = React.useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data])
  const staffPool = React.useMemo(
    () => (staffQuery.data ?? []).filter(m => m.status === 'active'),
    [staffQuery.data],
  )

  const activeSelectedStaff = React.useMemo(
    () => staffPool.find(s => s.id === selectedStaffId) ?? null,
    [selectedStaffId, staffPool],
  )

  const visibleShifts = React.useMemo(() => {
    return allShifts
      .filter(s => !s.archived && s.status !== 'cancelled')
      .filter(s => !onlyGap || isShiftMissingStaff(s))
      .filter(s => !roleFilter || buildShiftSlotUnits(s).some(u => u.roleKey === roleFilter))
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute)
  }, [allShifts, onlyGap, roleFilter])

  const daySlotUnits = React.useMemo(() => {
    const units = visibleShifts
      .filter(s => s.date === day)
      .flatMap(buildShiftSlotUnits)
      .filter(u => !roleFilter || u.roleKey === roleFilter)
      .filter(u => !onlyGap || u.assignedNames.length < u.required)
    return units.sort((a, b) => {
      if (axis === 'brand') return a.shift.brandName.localeCompare(b.shift.brandName) || a.startMinute - b.startMinute
      if (axis === 'studio') return (a.shift.studio ?? 'ZZZ').localeCompare(b.shift.studio ?? 'ZZZ') || a.startMinute - b.startMinute
      if (axis === 'person') return (a.assignedNames[0] ?? 'ZZZ').localeCompare(b.assignedNames[0] ?? 'ZZZ') || a.startMinute - b.startMinute
      return a.startMinute - b.startMinute || a.shift.id.localeCompare(b.shift.id)
    })
  }, [axis, day, onlyGap, roleFilter, visibleShifts])

  const checkCandidateEligibility = React.useCallback(
    (unit: SlotUnit, staff: V40StaffMember): { ok: boolean; reason: string } => {
      if (unit.assignedIds.includes(staff.id) || unit.assignedNames.includes(staff.fullName)) {
        return { ok: false, reason: t('Đã phân công khung này', 'Already in slot') }
      }
      const opRole = htmlRoleToOperationalRole(unit.roleKey)
      if (!staff.operationalRoles.includes(opRole)) {
        return { ok: false, reason: t('Thiếu vai trò phù hợp', 'Missing role skill') }
      }
      if (staff.scopedBrands.length > 0 && !staff.scopedBrands.includes(unit.shift.brandName)) {
        return { ok: false, reason: t('Ngoài phạm vi thương hiệu', 'Outside brand scope') }
      }
      const conflict = allShifts.some(other => {
        if (other.archived || other.status === 'cancelled' || other.date !== unit.shift.date) return false
        const otherUnits = buildShiftSlotUnits(other)
        return otherUnits.some(ou => {
          const isMember = ou.assignedIds.includes(staff.id) || ou.assignedNames.includes(staff.fullName)
          return isMember && ou.startMinute < unit.endMinute && ou.endMinute > unit.startMinute
        })
      })
      if (conflict) {
        return { ok: false, reason: t('Trùng lịch giờ khác', 'Schedule conflict') }
      }
      return { ok: true, reason: t('Khả dụng', 'Available') }
    },
    [allShifts, t],
  )

  const handleAssignSubmit = async (unit: SlotUnit, staff: V40StaffMember) => {
    if (!canManage) return
    const check = checkCandidateEligibility(unit, staff)
    if (!check.ok) {
      showToast(check.reason, 'warning')
      return
    }
    const res = await assignMut.execute({
      shiftId: unit.shift.id,
      segmentId: unit.segmentId,
      role: htmlRoleToOperationalRole(unit.roleKey),
      staffId: staff.id,
      staffName: staff.fullName,
      expectedVersion: unit.shift.version,
    })
    if (!res.ok) {
      showToast(
        res.error?.code === 'STALE_DATA'
          ? t('Phiên bản ca đã thay đổi (STALE_DATA). Vui lòng tải lại.', 'Shift version changed (STALE_DATA). Refetching.')
          : (res.error?.message ?? t('Không thể phân công.', 'Assignment failed.')),
        'error',
      )
      await shiftsQuery.retry()
      return
    }
    showToast(t(`Đã phân công ${staff.fullName} vào ${unit.shift.code}.`, `Assigned ${staff.fullName} to ${unit.shift.code}.`), 'success')
    setAssignModalSlot(null)
    await shiftsQuery.retry()
  }

  const handleUnassign = async (unit: SlotUnit, staffId: string, staffName: string) => {
    if (!canManage) return
    const res = await unassignMut.execute({
      shiftId: unit.shift.id,
      segmentId: unit.segmentId,
      role: htmlRoleToOperationalRole(unit.roleKey),
      staffId,
      expectedVersion: unit.shift.version,
    })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể gỡ phân công.', 'Unassign failed.'), 'error')
      await shiftsQuery.retry()
      return
    }
    showToast(t(`Đã gỡ ${staffName} khỏi ${unit.shift.code}.`, `Removed ${staffName} from ${unit.shift.code}.`), 'default')
    await shiftsQuery.retry()
  }

  // Matrix computations (7-day week starting from day)
  const weekDays = React.useMemo(() => buildWeekDates(day), [day])
  const matrixRows = React.useMemo(() => {
    const thresholdMinutes = 40 * 60
    return staffPool
      .map(staff => {
        let totalMinutes = 0
        const byDay = weekDays.map(d => {
          const dayUnits = allShifts
            .filter(s => !s.archived && s.status !== 'cancelled' && s.date === d)
            .flatMap(buildShiftSlotUnits)
            .filter(u => u.assignedIds.includes(staff.id) || u.assignedNames.includes(staff.fullName))
          const mins = dayUnits.reduce((acc, u) => acc + Math.max(0, u.endMinute - u.startMinute), 0)
          totalMinutes += mins
          const hasClash = dayUnits.some((a, idx) =>
            dayUnits.some((b, jdx) => idx !== jdx && a.startMinute < b.endMinute && a.endMinute > b.startMinute),
          )
          return { date: d, mins, count: dayUnits.length, hasClash, units: dayUnits }
        })
        return {
          staff,
          totalMinutes,
          over: totalMinutes > thresholdMinutes,
          low: totalMinutes < thresholdMinutes / 2,
          byDay,
        }
      })
      .filter(r => !loadFilter || (loadFilter === 'high' ? r.over : r.low))
      .sort((a, b) => b.totalMinutes - a.totalMinutes)
  }, [allShifts, loadFilter, staffPool, weekDays])

  // Bulk preview plan
  const bulkPlan = React.useMemo(() => {
    const targets = allShifts
      .filter(s => !s.archived && s.status === 'planned' && s.date >= bulkFrom && s.date <= bulkTo)
      .filter(s => !brandFilter || s.brandName === brandFilter)
      .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute)

    const items: Array<{
      shift: V40Shift
      unit: SlotUnit
      staff: V40StaffMember
    }> = []
    const skips: Array<{ shift: V40Shift; unit: SlotUnit; reason: string }> = []

    const simulatedBusy = new Map<string, Array<{ date: string; a: number; b: number }>>()
    for (const s of allShifts) {
      if (s.archived || s.status === 'cancelled') continue
      for (const u of buildShiftSlotUnits(s)) {
        for (const id of u.assignedIds) {
          const list = simulatedBusy.get(id) ?? []
          list.push({ date: s.date, a: u.startMinute, b: u.endMinute })
          simulatedBusy.set(id, list)
        }
      }
    }

    for (const s of targets) {
      for (const u of buildShiftSlotUnits(s)) {
        if (roleFilter && u.roleKey !== roleFilter) continue
        const missing = Math.max(0, u.required - u.assignedNames.length)
        if (missing === 0) continue

        for (let i = 0; i < missing; i += 1) {
          const pool = bulkMode === 'name'
            ? staffPool.filter(m => m.id === bulkTargetStaffId)
            : staffPool

          const candidate = pool.find(m => {
            if (!m.operationalRoles.includes(htmlRoleToOperationalRole(u.roleKey))) return false
            if (m.scopedBrands.length > 0 && !m.scopedBrands.includes(s.brandName)) return false
            const busy = simulatedBusy.get(m.id) ?? []
            return !busy.some(b => b.date === s.date && b.a < u.endMinute && b.b > u.startMinute)
          })

          if (!candidate) {
            skips.push({
              shift: s,
              unit: u,
              reason: bulkMode === 'name' && !bulkTargetStaffId
                ? t('Chưa chọn nhân sự chỉ định', 'Select target staff')
                : t('Không có nhân sự khả dụng không trùng giờ', 'No eligible non-conflicting staff'),
            })
            break
          }

          items.push({ shift: s, unit: u, staff: candidate })
          const list = simulatedBusy.get(candidate.id) ?? []
          list.push({ date: s.date, a: u.startMinute, b: u.endMinute })
          simulatedBusy.set(candidate.id, list)
        }
      }
    }

    return { targetsCount: targets.length, items, skips }
  }, [allShifts, brandFilter, bulkFrom, bulkMode, bulkTargetStaffId, bulkTo, roleFilter, staffPool, t])

  const handleApplyBulk = async () => {
    if (!canManage || bulkPlan.items.length === 0) return
    const res = await bulkAssignMut.execute({
      items: bulkPlan.items.map(it => ({
        shiftId: it.shift.id,
        segmentId: it.unit.segmentId,
        role: htmlRoleToOperationalRole(it.unit.roleKey),
        staffId: it.staff.id,
        staffName: it.staff.fullName,
        expectedVersion: it.shift.version,
      })),
      transactionMode: bulkAtomic ? 'atomic' : 'partial',
    })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể áp dụng hàng loạt.', 'Bulk assign failed.'), 'error')
      await shiftsQuery.retry()
      return
    }
    const r = res.data
    showToast(
      t(
        `Đã phân công ${r?.succeededCount ?? 0}/${r?.requestedCount ?? bulkPlan.items.length} vị trí.`,
        `Assigned ${r?.succeededCount ?? 0}/${r?.requestedCount ?? bulkPlan.items.length} slots.`,
      ),
      (r?.failedCount ?? 0) > 0 ? 'warning' : 'success',
    )
    await shiftsQuery.retry()
  }

  // Staffing alerts
  const alerts = React.useMemo(() => {
    const out: Array<{ id: string; shift: V40Shift; severity: 'critical' | 'warning'; title: string; detail: string }> = []
    for (const s of allShifts) {
      if (s.archived || s.status === 'cancelled' || s.status === 'done') continue
      if (isShiftMissingStaff(s)) {
        const missingCount = Math.max(0, s.req.host - s.assigned.host.length) +
          Math.max(0, s.req.assist - s.assigned.assist.length) +
          Math.max(0, s.req.tech - s.assigned.tech.length)
        out.push({
          id: `gap-${s.id}`,
          shift: s,
          severity: s.date === V40_DEMO_DAY ? 'critical' : 'warning',
          title: t(`Thiếu ${missingCount} vị trí nhân sự`, `Missing ${missingCount} staff positions`),
          detail: `${s.brandName} · ${formatDateVn(s.date)} ${formatTimeRangeVn(s.startMinute, s.endMinute)}`,
        })
      }
    }
    for (const m of matrixRows) {
      if (m.over) {
        const firstShift = m.byDay.find(d => d.units.length > 0)?.units[0]?.shift
        if (firstShift) {
          out.push({
            id: `over-${m.staff.id}`,
            shift: firstShift,
            severity: 'warning',
            title: t(`${m.staff.fullName} vượt ngưỡng ${(m.totalMinutes / 60).toFixed(1)}h/tuần`, `${m.staff.fullName} exceeded ${(m.totalMinutes / 60).toFixed(1)}h/wk`),
            detail: t('Cần cân đối tải phân công trong tuần.', 'Balance weekly workload.'),
          })
        }
      }
    }
    return out
  }, [allShifts, matrixRows, t])

  const totalPages = Math.max(1, Math.ceil(visibleShifts.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedShifts = visibleShifts.slice((safePage - 1) * pageSize, safePage * pageSize)

  const navItems: Array<{ key: StaffingTab; vi: string; en: string; icon?: V40SvgName; managerOnly?: boolean }> = [
    { key: 'list', vi: 'Danh sách', en: 'List' },
    { key: 'time', vi: 'Timeline', en: 'Timeline', icon: 'clock', managerOnly: true },
    { key: 'matrix', vi: 'Ma trận', en: 'Matrix', icon: 'calendar', managerOnly: true },
    { key: 'stand', vi: 'Dự phòng', en: 'Standby', managerOnly: true },
    { key: 'bulk', vi: 'Phân công nhiều ca', en: 'Bulk Assign', managerOnly: true },
    { key: 'alerts', vi: `Cảnh báo · ${alerts.length}`, en: `Alerts · ${alerts.length}`, icon: 'bell' },
  ]

  const exportRosterXlsx = () => {
    const rows = visibleShifts.map(s => ({
      'Mã ca': s.code,
      'Ngày': s.date,
      'Giờ': formatTimeRangeVn(s.startMinute, s.endMinute),
      'Thương hiệu': s.brandName,
      'Nền tảng': s.platformName,
      'Studio': s.studio || '—',
      'Host': `${s.assigned.host.length}/${s.req.host} (${s.assigned.host.join(', ')})`,
      'Hỗ trợ': `${s.assigned.assist.length}/${s.req.assist} (${s.assigned.assist.join(', ')})`,
      'Kỹ thuật': `${s.assigned.tech.length}/${s.req.tech} (${s.assigned.tech.join(', ')})`,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Staffing')
    XLSX.writeFile(wb, `ADA_OPS_DieuPhoiNhanSu_${V40_DEMO_DAY}.xlsx`)
    showToast(t('Đã xuất bảng điều phối nhân sự.', 'Exported staffing workbook.'), 'success')
  }

  return (
    <div className="ops12 root16" data-testid="v40-staffing-screen">
      <div className="heading">
        <div>
          <h1>{t('Điều phối nhân sự & phân ca', 'Staffing & Roster Allocation')}</h1>
          <p id="subtitle" className="subtitle">
            <span>{formatDateVn(day)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · {role}
          </p>
        </div>
        <div className="row wrap inline" id="heading-actions">
          <button type="button" className="btn" onClick={() => router.push('/staffing?tab=registration')}>
            <V40HtmlIcon name="check" /> {t('Duyệt đăng ký', 'Registration Queue')}
          </button>
          <button type="button" className="btn" onClick={exportRosterXlsx}>
            <V40HtmlIcon name="download" /> {t('Xuất Excel', 'Export XLSX')}
          </button>
          <button type="button" className="btn primary" onClick={() => router.push('/calendar')}>
            <V40HtmlIcon name="calendar" /> {t('Mở lịch ca', 'Open Calendar')}
          </button>
        </div>
      </div>

      {/* Sub-navigation 14 */}
      <div className="nav14">
        <div className="flow14" role="tablist" aria-label={t('Chế độ điều phối nhân sự', 'Staffing views')}>
          {navItems
            .filter(item => !item.managerOnly || canManage)
            .map(item => {
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`btn small ${active ? 'on14' : 'ghost'}`}
                  onClick={() => {
                    setTab(item.key)
                    setPage(1)
                  }}
                >
                  {item.icon && <V40HtmlIcon name={item.icon} />}
                  <span>{t(item.vi, item.en)}</span>
                </button>
              )
            })}
        </div>
        <div className="row14">
          <select
            aria-label={t('Mật độ', 'Density')}
            className="control"
            value={density}
            onChange={e => setDensity(e.target.value as DensityMode)}
          >
            <option value="compact">{t('Gọn', 'Compact')}</option>
            <option value="normal">{t('Tiêu chuẩn', 'Standard')}</option>
            <option value="detail">{t('Chi tiết', 'Detailed')}</option>
          </select>
        </div>
      </div>

      {shiftsQuery.error && (
        <V40Notice tone="warning">
          {shiftsQuery.error}
        </V40Notice>
      )}

      {/* LIST VIEW */}
      {tab === 'list' && (
        <section className="panel card14">
          <div className="head14">
            <div>
              <h2>{t('Danh sách ca cần điều phối', 'Shifts Staffing Directory')} · {visibleShifts.length}</h2>
              <p className="subtitle">{t('Bấm vào ca hoặc nút Gán để mở sơ đồ khung giờ & chọn nhân sự.', 'Click a shift or Assign to allocate staff by segment.')}</p>
            </div>
            <div className="row14">
              <div className="search-input-wrap">
                <input
                  type="search"
                  className="control"
                  value={search}
                  onChange={e => { setSearch(e.target.value); setPage(1) }}
                  placeholder={t('Tìm ca, thương hiệu, nhân sự…', 'Search shift, brand, staff…')}
                />
              </div>
            </div>
          </div>

          <div className="row14 strip14">
            <select aria-label={t('Thương hiệu', 'Brand')} className="control" value={brandFilter} onChange={e => { setBrandFilter(e.target.value); setPage(1) }}>
              <option value="">{t('Mọi thương hiệu', 'All brands')}</option>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <select aria-label={t('Vai trò', 'Role')} className="control" value={roleFilter} onChange={e => { setRoleFilter(e.target.value as V40HtmlRoleKey | ''); setPage(1) }}>
              <option value="">{t('Mọi vai trò', 'All roles')}</option>
              {ROLE_OPTIONS.map(r => <option key={r.key} value={r.key}>{t(r.vi, r.en)}</option>)}
            </select>
            <label className="row wrap inline">
              <input type="checkbox" checked={onlyGap} onChange={e => { setOnlyGap(e.target.checked); setPage(1) }} />
              <span>{t('Chỉ ca thiếu người', 'Only understaffed')}</span>
            </label>
          </div>

          {pagedShifts.length === 0 ? (
            <V40Empty title={t('Không có ca phù hợp', 'No matching shifts')} hint={t('Thử xóa bộ lọc tìm kiếm.', 'Try adjusting filters.')} />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Ca / Thương hiệu', 'Shift / Brand')}</th>
                    <th>{t('Ngày · Giờ ICT', 'Date · ICT')}</th>
                    <th>Studio</th>
                    <th>Host</th>
                    <th>{t('Trợ live', 'Assist')}</th>
                    <th>{t('Kỹ thuật', 'Tech')}</th>
                    <th>{t('Trạng thái', 'Status')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pagedShifts.map(shift => {
                    const missing = isShiftMissingStaff(shift)
                    const units = buildShiftSlotUnits(shift)
                    const firstGap = units.find(u => u.assignedNames.length < u.required) ?? units[0]
                    return (
                      <tr key={shift.id}>
                        <td>
                          <button type="button" className="link-btn" onClick={() => setDetailShift(shift)}>
                            <V40BrandMark brandName={shift.brandName} size="mini" />
                            <span>
                              <strong>{shift.brandName}</strong>
                              <small>{shift.code} · {shift.segments.length} {t('khung', 'seg')}</small>
                            </span>
                          </button>
                        </td>
                        <td>
                          <div>{formatDayMonthVn(shift.date)}</div>
                          <small>{formatTimeRangeVn(shift.startMinute, shift.endMinute)}</small>
                        </td>
                        <td>
                          <V40PlatformBadge platformName={shift.platformName} />
                          <div><small>{shift.studio || '—'}</small></div>
                        </td>
                        {(['host', 'assist', 'tech'] as const).map(rk => (
                          <td key={rk}>
                            <span className={`tag ${shift.assigned[rk].length < shift.req[rk] ? 'amber' : 'green'}`}>
                              {shift.assigned[rk].length}/{shift.req[rk]}
                            </span>
                            {density !== 'compact' && shift.assigned[rk].length > 0 && (
                              <div className="row wrap inline" style={{ marginTop: 4 }}>
                                {shift.assigned[rk].map(n => <span key={n} className="tag">{n}</span>)}
                              </div>
                            )}
                          </td>
                        ))}
                        <td>
                          <V40StatusBadge status={shift.status} />
                          {missing && <span className="tag amber">{t('Thiếu người', 'Gap')}</span>}
                        </td>
                        <td>
                          <div className="row wrap inline">
                            <button type="button" className="btn small" onClick={() => setDetailShift(shift)}>
                              {t('Chi tiết', 'Details')}
                            </button>
                            {canManage && firstGap && (
                              <button
                                type="button"
                                className="btn small primary"
                                onClick={() => {
                                  setAssignModalSlot(firstGap)
                                  setAssignPickId('')
                                  setAssignReason('')
                                }}
                              >
                                {t('Gán', 'Assign')}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <V40Pager page={safePage} total={visibleShifts.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={sz => { setPageSize(sz); setPage(1) }} />
        </section>
      )}

      {/* TIMELINE VIEW */}
      {tab === 'time' && canManage && (
        <section className="panel card14">
          <div className="head14">
            <div>
              <h2>{t('Lịch phân công theo giờ', 'Hourly Staffing Timeline')} · {formatDateVn(day)}</h2>
              <p className="subtitle">{daySlotUnits.length} {t('khung phân công', 'allocation slots')} · ICT</p>
            </div>
            <div className="row14">
              <button type="button" className="btn small" onClick={() => setDay(d => addV40Days(d, -1))}>‹</button>
              <input type="date" aria-label={t('Ngày xem', 'Date')} className="control" value={day} onChange={e => e.target.value && setDay(e.target.value)} />
              <button type="button" className="btn small" onClick={() => setDay(d => addV40Days(d, 1))}>›</button>
              <button type="button" className="btn small" onClick={() => setDay(V40_DEMO_DAY)}>{t('Hôm nay', 'Today')}</button>
            </div>
          </div>

          <div className="row14 strip14">
            <select aria-label={t('Sắp theo', 'Sort axis')} className="control" value={axis} onChange={e => setAxis(e.target.value as TimelineAxis)}>
              <option value="studio">{t('Theo studio', 'By Studio')}</option>
              <option value="hour">{t('Theo giờ', 'By Hour')}</option>
              <option value="person">{t('Theo nhân sự', 'By Staff')}</option>
              <option value="brand">{t('Theo thương hiệu', 'By Brand')}</option>
            </select>
            <select aria-label={t('Thương hiệu', 'Brand')} className="control" value={brandFilter} onChange={e => setBrandFilter(e.target.value)}>
              <option value="">{t('Mọi thương hiệu', 'All brands')}</option>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <select aria-label={t('Vai trò', 'Role')} className="control" value={roleFilter} onChange={e => setRoleFilter(e.target.value as V40HtmlRoleKey | '')}>
              <option value="">{t('Mọi vai trò', 'All roles')}</option>
              {ROLE_OPTIONS.map(r => <option key={r.key} value={r.key}>{t(r.vi, r.en)}</option>)}
            </select>
            <label className="row wrap inline">
              <input type="checkbox" checked={onlyGap} onChange={e => setOnlyGap(e.target.checked)} />
              <span>{t('Chỉ ca thiếu', 'Gaps only')}</span>
            </label>
          </div>

          <div className="choose14">
            <p className="subtitle">
              {activeSelectedStaff
                ? t(`Đang chọn ${activeSelectedStaff.fullName}. Chạm hoặc thả vào khung trống để phân công.`, `Selected ${activeSelectedStaff.fullName}. Click or drop onto an open slot to assign.`)
                : t('Kéo tên nhân sự vào khung trống hoặc bấm chọn tên rồi chạm khung để phân công.', 'Drag a staff chip onto an open slot, or click to select then click a slot.')}
            </p>
            <div className="people14">
              {staffPool.map(member => {
                const pressed = selectedStaffId === member.id
                return (
                  <button
                    key={member.id}
                    type="button"
                    draggable
                    aria-pressed={pressed}
                    className={`btn small ${pressed ? 'primary' : ''}`}
                    onDragStart={e => e.dataTransfer.setData('text/plain', member.id)}
                    onClick={() => setSelectedStaffId(prev => (prev === member.id ? '' : member.id))}
                  >
                    {member.fullName}
                  </button>
                )
              })}
            </div>
          </div>

          {daySlotUnits.length === 0 ? (
            <V40Empty title={t('Không có khung phù hợp', 'No matching slots')} hint={t('Chọn ngày hoặc bộ lọc khác.', 'Select another date or filter.')} />
          ) : (
            <div className="grid14 scroll14">
              <div className="track14 hours14">
                <b className="label14">{formatDateVn(day)}</b>
                <div className="rail14">
                  {Array.from({ length: 24 }, (_, h) => (
                    <span key={h}>{String(h).padStart(2, '0')}:00</span>
                  ))}
                </div>
              </div>
              {daySlotUnits.map(unit => {
                const hasGap = unit.assignedNames.length < unit.required
                const locked = unit.shift.status === 'done' || unit.shift.status === 'cancelled'
                const eligibility = activeSelectedStaff && hasGap && !locked
                  ? checkCandidateEligibility(unit, activeSelectedStaff)
                  : null
                const leftPct = Math.max(0, Math.min(100, (unit.startMinute / 1440) * 100))
                const widthPct = Math.max(4, Math.min(100 - leftPct, ((unit.endMinute - unit.startMinute) / 1440) * 100))
                const blockCls = locked
                  ? 'past14'
                  : eligibility
                    ? eligibility.ok ? 'ok14' : 'bad14'
                    : hasGap ? 'empty14' : ''
                return (
                  <div key={unit.slotKey} className="track14">
                    <button type="button" className="label14" onClick={() => setDetailShift(unit.shift)}>
                      <b>{axis === 'person' ? (unit.assignedNames.join(', ') || t('Chưa gán', 'Open')) : unit.shift.brandName}</b>
                      <small>{[unit.shift.studio || '—', unit.roleLabel].join(' · ')}</small>
                    </button>
                    <div className="rail14">
                      <button
                        type="button"
                        className={`block14 ${blockCls}`}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        onDragOver={e => {
                          if (hasGap && !locked) e.preventDefault()
                        }}
                        onDrop={e => {
                          e.preventDefault()
                          const sid = e.dataTransfer.getData('text/plain')
                          const picked = staffPool.find(m => m.id === sid)
                          if (picked && hasGap && !locked) void handleAssignSubmit(unit, picked)
                        }}
                        onClick={() => {
                          if (activeSelectedStaff && hasGap && !locked) {
                            void handleAssignSubmit(unit, activeSelectedStaff)
                          } else {
                            setAssignModalSlot(unit)
                            setAssignPickId('')
                            setAssignReason('')
                          }
                        }}
                      >
                        <b>
                          {locked ? '🔒 ' : ''}
                          {unit.assignedNames.length > 0 ? unit.assignedNames.join(', ') : t('Trống', 'Open')}
                          {hasGap ? ` · ${t('Thiếu', 'Gap')} ${unit.required - unit.assignedNames.length}` : ''}
                        </b>
                        <small>{formatTimeRangeVn(unit.startMinute, unit.endMinute)}</small>
                        {eligibility && <small>{eligibility.reason}</small>}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* MATRIX VIEW */}
      {tab === 'matrix' && canManage && (
        <section className="panel card14">
          <div className="head14">
            <div>
              <h2>{t('Ma trận tải nhân sự tuần', 'Weekly Staffing Matrix')}</h2>
              <p className="subtitle">{formatDateVn(weekDays[0])} – {formatDateVn(weekDays[6])} · ICT</p>
            </div>
            <div className="row14">
              <button type="button" className="btn small" onClick={() => setDay(d => addV40Days(d, -7))}>‹</button>
              <button type="button" className="btn small" onClick={() => setDay(V40_DEMO_DAY)}>{t('Tuần hiện tại', 'This week')}</button>
              <button type="button" className="btn small" onClick={() => setDay(d => addV40Days(d, 7))}>›</button>
            </div>
          </div>

          <div className="row14 strip14">
            <select aria-label={t('Tải công việc', 'Workload filter')} className="control" value={loadFilter} onChange={e => setLoadFilter(e.target.value as '' | 'high' | 'low')}>
              <option value="">{t('Tất cả nhân sự', 'All staff')}</option>
              <option value="high">{t('Quá tải (>40h)', 'Overloaded (>40h)')}</option>
              <option value="low">{t('Ít giờ (<20h)', 'Low load (<20h)')}</option>
            </select>
            <span className="tag red">{matrixRows.filter(r => r.over).length} {t('quá 40h', 'over 40h')}</span>
            <span className="tag amber">{matrixRows.filter(r => r.low).length} {t('dưới 20h', 'under 20h')}</span>
          </div>

          <div className="matrix14 table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Nhân sự / Tổng tuần', 'Staff / Weekly Load')}</th>
                  {weekDays.map(d => (
                    <th key={d}>{weekdayLabelVn(d)} · {formatDayMonthVn(d)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrixRows.map(row => (
                  <tr key={row.staff.id}>
                    <td>
                      <strong>{row.staff.fullName}</strong>
                      <div><small>{(row.totalMinutes / 60).toFixed(1)}h · {row.staff.operationalRoles.join(', ')}</small></div>
                      <div className="load14">
                        <i
                          style={{
                            width: `${Math.min(100, (row.totalMinutes / (40 * 60)) * 100)}%`,
                            background: row.over ? '#eb314b' : row.low ? '#ef971c' : '#2563eb',
                          }}
                        />
                      </div>
                    </td>
                    {row.byDay.map(cell => (
                      <td key={cell.date}>
                        <button
                          type="button"
                          className={`cell14 ${cell.hasClash ? 'conflict14' : ''}`}
                          onClick={() => setMatrixCell({ date: cell.date, staff: row.staff })}
                        >
                          <b>{cell.mins > 0 ? `${(cell.mins / 60).toFixed(1)}h` : '—'}</b>
                          <small>{cell.hasClash ? t('Trùng lịch', 'Conflict') : `${cell.count} ${t('khung', 'slots')}`}</small>
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* STANDBY VIEW */}
      {tab === 'stand' && canManage && (
        <section className="panel card14">
          <div className="head14">
            <div>
              <h2>{t('Nhân sự dự phòng', 'Standby Roster')}</h2>
              <p className="subtitle">{t('Ưu tiên khi khớp thương hiệu, vai trò và khung giờ trống.', 'Prioritized when brand, role, and time slot match.')}</p>
            </div>
            <div className="row14">
              <button type="button" className="btn small primary" onClick={() => setStandModalOpen(true)}>
                <V40HtmlIcon name="plus" /> {t('Thêm dự phòng', 'Add Standby')}
              </button>
            </div>
          </div>

          <V40Notice tone="info">
            {t(
              'Danh sách dự phòng đang quản lý tại phiên demo cục bộ. Khi phân công chính thức, hệ thống kiểm tra trùng lịch và gọi assignStaffToShift.',
              'Standby availability is managed in local demo state; actual shift assignments execute through V40DataSource.assignStaffToShift.',
            )}
          </V40Notice>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Nhân sự', 'Staff')}</th>
                  <th>{t('Thương hiệu', 'Brand')}</th>
                  <th>{t('Vai trò', 'Role')}</th>
                  <th>{t('Ngày · Khung giờ ICT', 'Date · Window ICT')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {standby
                  .filter(x => (!brandFilter || x.brand === brandFilter) && (!roleFilter || x.role === roleFilter))
                  .map(entry => (
                    <tr key={entry.id}>
                      <td><span className="tag">{entry.staffName}</span></td>
                      <td>{entry.brand}</td>
                      <td>{ROLE_OPTIONS.find(r => r.key === entry.role)?.vi ?? entry.role}</td>
                      <td>{formatDateVn(entry.date)} · {formatTimeRangeVn(entry.startMinute, entry.endMinute)}</td>
                      <td>
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => {
                            setStandby(prev => prev.filter(s => s.id !== entry.id))
                            showToast(t('Đã gỡ khỏi danh sách dự phòng.', 'Removed from standby.'), 'default')
                          }}
                        >
                          {t('Gỡ', 'Remove')}
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* BULK ASSIGN VIEW */}
      {tab === 'bulk' && canManage && (
        <section className="panel card14">
          <div className="head14">
            <div>
              <h2>{t('Phân công nhiều ca', 'Bulk Staff Allocation')}</h2>
              <p className="subtitle">{t('Xem trước phương án điền các chỗ trống và kiểm tra xung đột trước khi lưu.', 'Preview slot fills and check conflicts before committing.')}</p>
            </div>
            <div className="row14">
              <button
                type="button"
                className="btn small primary"
                disabled={bulkPlan.items.length === 0 || bulkAssignMut.pending}
                onClick={handleApplyBulk}
              >
                <V40HtmlIcon name="check" />{' '}
                {t(`Áp dụng ${bulkPlan.items.length} vị trí`, `Apply ${bulkPlan.items.length} assignments`)}
              </button>
            </div>
          </div>

          <div className="row14 strip14">
            <input type="date" aria-label={t('Từ ngày', 'From date')} className="control" value={bulkFrom} onChange={e => e.target.value && setBulkFrom(e.target.value)} />
            <input type="date" aria-label={t('Đến ngày', 'To date')} className="control" value={bulkTo} onChange={e => e.target.value && setBulkTo(e.target.value)} />
            <select aria-label={t('Thương hiệu', 'Brand')} className="control" value={brandFilter} onChange={e => setBrandFilter(e.target.value)}>
              <option value="">{t('Mọi thương hiệu', 'All brands')}</option>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <select aria-label={t('Cách phân công', 'Strategy')} className="control" value={bulkMode} onChange={e => setBulkMode(e.target.value as BulkMode)}>
              <option value="balance">{t('Cân bằng giờ', 'Balance Hours')}</option>
              <option value="skill">{t('Ưu tiên vai trò', 'Skill Match')}</option>
              <option value="name">{t('Chỉ định nhân sự', 'Specific Staff')}</option>
            </select>
            {bulkMode === 'name' && (
              <select aria-label={t('Nhân sự chỉ định', 'Target staff')} className="control" value={bulkTargetStaffId} onChange={e => setBulkTargetStaffId(e.target.value)}>
                <option value="">{t('Chọn nhân sự…', 'Select staff…')}</option>
                {staffPool.map(m => <option key={m.id} value={m.id}>{m.fullName}</option>)}
              </select>
            )}
            <label className="row wrap inline">
              <input type="checkbox" checked={bulkAtomic} onChange={e => setBulkAtomic(e.target.checked)} />
              <span>{t('Giao dịch nguyên khối (atomic)', 'Atomic batch')}</span>
            </label>
          </div>

          <div className="row14 strip14">
            <span className="tag">{bulkPlan.targetsCount} {t('ca trong kỳ', 'shifts')}</span>
            <span className="tag green">{bulkPlan.items.length} {t('vị trí đề xuất', 'proposed fills')}</span>
            <span className="tag amber">{bulkPlan.skips.length} {t('khung bỏ qua', 'skipped')}</span>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Ca', 'Shift')}</th>
                  <th>{t('Khung giờ', 'Segment')}</th>
                  <th>{t('Vai trò', 'Role')}</th>
                  <th>{t('Đề xuất / Lý do bỏ qua', 'Candidate / Skip Reason')}</th>
                </tr>
              </thead>
              <tbody>
                {bulkPlan.items.map((item, idx) => (
                  <tr key={`it-${idx}-${item.unit.slotKey}`}>
                    <td><strong>{item.shift.brandName}</strong> · <small>{item.shift.code}</small></td>
                    <td>{formatDateVn(item.shift.date)} · {formatTimeRangeVn(item.unit.startMinute, item.unit.endMinute)}</td>
                    <td>{item.unit.roleLabel}</td>
                    <td><span className="tag green">{item.staff.fullName}</span></td>
                  </tr>
                ))}
                {bulkPlan.skips.map((sk, idx) => (
                  <tr key={`sk-${idx}-${sk.unit.slotKey}`}>
                    <td><strong>{sk.shift.brandName}</strong> · <small>{sk.shift.code}</small></td>
                    <td>{formatDateVn(sk.shift.date)} · {formatTimeRangeVn(sk.unit.startMinute, sk.unit.endMinute)}</td>
                    <td>{sk.unit.roleLabel}</td>
                    <td><span className="tag amber">{t('Bỏ qua', 'Skip')}</span> {sk.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ALERTS VIEW */}
      {tab === 'alerts' && (
        <section className="panel card14">
          <div className="head14">
            <div>
              <h2>{t('Cảnh báo nhân sự', 'Staffing Alerts')} · {alerts.length}</h2>
              <p className="subtitle">{t('Thiếu định biên và nhân sự vượt ngưỡng tuần.', 'Understaffed positions and weekly load threshold alerts.')}</p>
            </div>
          </div>
          {alerts.length === 0 ? (
            <V40Empty title={t('Không có cảnh báo', 'No alerts')} hint={t('Mọi ca trong phạm vi đã đủ nhân sự.', 'All shifts are properly staffed.')} />
          ) : (
            <div className="stack">
              {alerts.map(al => (
                <div key={al.id} className="row wrap inline" style={{ justifyContent: 'space-between', padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 10 }}>
                  <div>
                    <span className={`tag ${al.severity === 'critical' ? 'red' : 'amber'}`}>{al.title}</span>
                    <div style={{ marginTop: 4 }}><small>{al.detail}</small></div>
                  </div>
                  <button type="button" className="btn small primary" onClick={() => setDetailShift(al.shift)}>
                    {t('Mở ca', 'Open Shift')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* SLOT ASSIGN / EDIT MODAL */}
      <V40Dialog
        open={Boolean(assignModalSlot)}
        title={assignModalSlot ? t(`Phân công ${assignModalSlot.roleLabel}`, `Assign ${assignModalSlot.roleLabel}`) : ''}
        subtitle={assignModalSlot ? `${assignModalSlot.shift.brandName} · ${formatDateVn(assignModalSlot.shift.date)} ${formatTimeRangeVn(assignModalSlot.startMinute, assignModalSlot.endMinute)} · v${assignModalSlot.shift.version}` : ''}
        onClose={() => setAssignModalSlot(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setAssignModalSlot(null)}>{t('Đóng', 'Close')}</button>
            {canManage && assignModalSlot && (
              <button
                type="button"
                className="btn primary"
                disabled={!assignPickId || assignMut.pending}
                onClick={() => {
                  const picked = staffPool.find(m => m.id === assignPickId)
                  if (picked) void handleAssignSubmit(assignModalSlot, picked)
                }}
              >
                {t('Xác nhận phân công', 'Confirm Assignment')}
              </button>
            )}
          </>
        }
      >
        {assignModalSlot && (
          <div className="stack">
            <div>
              <strong>{t('Nhân sự đang giữ khung:', 'Currently assigned:')}</strong>
              <div className="row wrap inline" style={{ marginTop: 6 }}>
                {assignModalSlot.assignedNames.length === 0 ? (
                  <span className="subtitle">{t('Chưa có nhân sự', 'None')}</span>
                ) : (
                  assignModalSlot.assignedNames.map((name, idx) => {
                    const sid = assignModalSlot.assignedIds[idx] ?? ''
                    return (
                      <span key={`${name}-${idx}`} className="tag blue row inline">
                        {name}
                        {canManage && sid && (
                          <button
                            type="button"
                            className="link-btn"
                            aria-label={t(`Gỡ ${name}`, `Remove ${name}`)}
                            onClick={() => void handleUnassign(assignModalSlot, sid, name)}
                          >
                            ×
                          </button>
                        )}
                      </span>
                    )
                  })
                )}
              </div>
            </div>

            {canManage && (
              <>
                <label className="field">
                  <span>{t('Chọn nhân sự phù hợp', 'Select eligible candidate')}</span>
                  <select className="control" value={assignPickId} onChange={e => setAssignPickId(e.target.value)}>
                    <option value="">{t('Chọn nhân sự…', 'Select staff…')}</option>
                    {staffPool.map(member => {
                      const check = checkCandidateEligibility(assignModalSlot, member)
                      return (
                        <option key={member.id} value={member.id} disabled={!check.ok}>
                          {member.fullName} ({check.reason})
                        </option>
                      )
                    })}
                  </select>
                </label>
                <label className="field">
                  <span>{t('Ghi chú điều phối', 'Staffing note')}</span>
                  <input
                    type="text"
                    className="control"
                    value={assignReason}
                    onChange={e => setAssignReason(e.target.value)}
                    placeholder={t('Ví dụ: Bổ sung khung chính…', 'e.g. Filling primary slot…')}
                  />
                </label>
              </>
            )}
          </div>
        )}
      </V40Dialog>

      {/* MATRIX CELL MODAL */}
      <V40Dialog
        open={Boolean(matrixCell)}
        title={matrixCell ? matrixCell.staff.fullName : ''}
        subtitle={matrixCell ? `${formatDateVn(matrixCell.date)} · ICT` : ''}
        onClose={() => setMatrixCell(null)}
        footer={<button type="button" className="btn" onClick={() => setMatrixCell(null)}>{t('Đóng', 'Close')}</button>}
      >
        {matrixCell && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Ca', 'Shift')}</th>
                  <th>{t('Khung giờ', 'Time')}</th>
                  <th>{t('Vai trò', 'Role')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {matrixRows
                  .find(r => r.staff.id === matrixCell.staff.id)
                  ?.byDay.find(d => d.date === matrixCell.date)
                  ?.units.map(u => (
                    <tr key={u.slotKey}>
                      <td>{u.shift.brandName} · {u.shift.code}</td>
                      <td>{formatTimeRangeVn(u.startMinute, u.endMinute)}</td>
                      <td>{u.roleLabel}</td>
                      <td>
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => {
                            setMatrixCell(null)
                            setDetailShift(u.shift)
                          }}
                        >
                          {t('Chi tiết', 'Open')}
                        </button>
                      </td>
                    </tr>
                  )) ?? []}
              </tbody>
            </table>
          </div>
        )}
      </V40Dialog>

      {/* ADD STANDBY MODAL */}
      <V40Dialog
        open={standModalOpen}
        title={t('Thêm nhân sự dự phòng', 'Add Standby Availability')}
        subtitle={t('Giờ ICT · dùng để gợi ý nhanh trong điều phối.', 'ICT hours · quick matching in staffing console.')}
        onClose={() => setStandModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setStandModalOpen(false)}>{t('Hủy', 'Cancel')}</button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                const member = staffPool.find(m => m.id === standForm.staffId)
                if (!member) return
                const a = parseHm(standForm.fromHm)
                let b = parseHm(standForm.toHm)
                if (b <= a) b += 1440
                setStandby(prev => [
                  {
                    id: `STB-${Date.now()}`,
                    staffId: member.id,
                    staffName: member.fullName,
                    brand: standForm.brand,
                    role: standForm.role,
                    date: standForm.date,
                    startMinute: a,
                    endMinute: b,
                  },
                  ...prev,
                ])
                setStandModalOpen(false)
                showToast(t('Đã thêm vào danh sách dự phòng.', 'Added standby entry.'), 'success')
              }}
            >
              {t('Lưu dự phòng', 'Save Standby')}
            </button>
          </>
        }
      >
        <div className="form-grid">
          <label className="field">
            <span>{t('Nhân sự', 'Staff')}</span>
            <select className="control" value={standForm.staffId} onChange={e => setStandForm(p => ({ ...p, staffId: e.target.value }))}>
              {staffPool.map(m => <option key={m.id} value={m.id}>{m.fullName}</option>)}
            </select>
          </label>
          <label className="field">
            <span>{t('Thương hiệu', 'Brand')}</span>
            <select className="control" value={standForm.brand} onChange={e => setStandForm(p => ({ ...p, brand: e.target.value }))}>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          <label className="field">
            <span>{t('Vai trò', 'Role')}</span>
            <select className="control" value={standForm.role} onChange={e => setStandForm(p => ({ ...p, role: e.target.value as V40HtmlRoleKey }))}>
              {ROLE_OPTIONS.map(r => <option key={r.key} value={r.key}>{t(r.vi, r.en)}</option>)}
            </select>
          </label>
          <label className="field">
            <span>{t('Ngày', 'Date')}</span>
            <input type="date" className="control" value={standForm.date} onChange={e => setStandForm(p => ({ ...p, date: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Từ giờ', 'From')}</span>
            <input type="time" className="control" value={standForm.fromHm} onChange={e => setStandForm(p => ({ ...p, fromHm: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Đến giờ', 'To')}</span>
            <input type="time" className="control" value={standForm.toHm} onChange={e => setStandForm(p => ({ ...p, toHm: e.target.value }))} />
          </label>
        </div>
      </V40Dialog>

      <V40ShiftDetailModal
        shift={detailShift}
        onClose={() => {
          setDetailShift(null)
          void shiftsQuery.retry()
        }}
      />
    </div>
  )
}
