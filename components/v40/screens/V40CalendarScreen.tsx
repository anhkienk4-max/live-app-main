'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
import type {
  V40AttendanceRecord,
  V40CalendarTab,
  V40CalendarView,
  V40CreateShiftInput,
  V40Shift,
  V40ShiftQueryFilters,
  V40ShiftStatus,
  V40WeekDensity,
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
  buildMonthGridDates,
  buildV40DayEntries,
  buildWeekDates,
  formatDateVn,
  formatDayMonthVn,
  formatMinutesHm,
  formatTimeRangeVn,
  isShiftMissingStaff,
  layoutV40WeekUnits,
  resolveEventTone,
  v40WeekScale,
  weekdayLabelVn,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import {
  V40BrandInline,
  V40BrandMark,
  V40BrandStack,
  V40Dialog,
  V40Empty,
  V40Legend,
  V40Notice,
  V40Pager,
  V40PlatformBadge,
  V40ShiftDetailModal,
  V40ShiftFormModal,
  V40StaffBadge,
  V40StatusBadge,
} from '../common/V40Primitives'

const CALENDAR_TABS: Array<{ key: V40CalendarTab; vi: string; en: string; managerOnly?: boolean }> = [
  { key: 'calendar', vi: 'Lịch', en: 'Calendar' },
  { key: 'open', vi: 'Ca đang mở', en: 'Open Shifts' },
  { key: 'mine', vi: 'Lịch trình của tôi', en: 'My Schedule' },
  { key: 'attendance', vi: 'Chấm công', en: 'Attendance' },
  { key: 'import', vi: 'Lịch import', en: 'Import', managerOnly: true },
  { key: 'history', vi: 'Lịch sử', en: 'History', managerOnly: true },
]

const SAMPLE_IMPORT_ROWS: V40CreateShiftInput[] = [
  {
    date: '2026-12-20',
    startTime: '07:30',
    endTime: '11:00',
    brandName: 'ADA',
    platformName: 'TikTok Shop',
    studio: 'Studio 01',
    title: 'ADA · TikTok Shop Sáng',
    registrationOpen: true,
    executionSource: 'internal',
    reqHost: 1,
    reqAssist: 1,
    reqTech: 1,
  },
  {
    date: '2026-12-20',
    startTime: '23:00',
    endTime: '01:00',
    brandName: 'Mars',
    platformName: 'Shopee Live',
    studio: 'Studio 02',
    title: 'Mars · Ca đêm qua ngày',
    registrationOpen: true,
    executionSource: 'internal',
    reqHost: 1,
    reqAssist: 1,
    reqTech: 0,
  },
  {
    date: '2026-12-21',
    startTime: '14:00',
    endTime: '18:00',
    brandName: 'KAO',
    platformName: 'TikTok Shop',
    studio: 'Studio 01',
    title: 'KAO · Buổi chiều',
    registrationOpen: false,
    executionSource: 'internal',
    reqHost: 1,
    reqAssist: 1,
    reqTech: 0,
  },
]

export function V40CalendarScreen() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { dataSource, role, language, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const rawTab = (searchParams.get('tab') as V40CalendarTab) || 'calendar'
  const activeTab: V40CalendarTab = CALENDAR_TABS.some(
    tab => tab.key === rawTab && (canManage || !tab.managerOnly),
  )
    ? rawTab
    : 'calendar'

  const [anchorDate, setAnchorDate] = React.useState(V40_DEMO_DAY)
  const [view, setView] = React.useState<V40CalendarView>('week')
  const [grouped, setGrouped] = React.useState(true)
  const [weekDensity, setWeekDensity] = React.useState<V40WeekDensity>('compact')
  const [searchInput, setSearchInput] = React.useState('')
  const [searchQuery, setSearchQuery] = React.useState('')
  const [brandFilter, setBrandFilter] = React.useState('')
  const [platformFilter, setPlatformFilter] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState<'' | V40ShiftStatus>('')
  const [onlyMissing, setOnlyMissing] = React.useState(false)
  const [openScope, setOpenScope] = React.useState<'all' | 'open'>('all')
  const [mineScope, setMineScope] = React.useState<'all' | 'upcoming' | 'past'>('all')
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(20)
  const [selectedIds, setSelectedIds] = React.useState<string[]>([])

  // Dialog states
  const [filterOpen, setFilterOpen] = React.useState(false)
  const [moreActionsOpen, setMoreActionsOpen] = React.useState(false)
  const [daySessionsDate, setDaySessionsDate] = React.useState<string | null>(null)
  const [formOpen, setFormOpen] = React.useState(false)
  const [editingShift, setEditingShift] = React.useState<V40Shift | null>(null)
  const [dupShift, setDupShift] = React.useState<V40Shift | null>(null)
  const [detailShift, setDetailShift] = React.useState<V40Shift | null>(null)
  const [detailTab, setDetailTab] = React.useState<'summary' | 'staff' | 'detail' | 'attendance' | 'notes' | 'report'>('summary')
  const [repeatOpen, setRepeatOpen] = React.useState(false)
  const [repeatBrand, setRepeatBrand] = React.useState('ADA')
  const [repeatPlatform, setRepeatPlatform] = React.useState('TikTok Shop')
  const [repeatFrom, setRepeatFrom] = React.useState(V40_DEMO_DAY)
  const [repeatTo, setRepeatTo] = React.useState(addV40Days(V40_DEMO_DAY, 6))
  const [repeatStart, setRepeatStart] = React.useState('09:00')
  const [repeatEnd, setRepeatEnd] = React.useState('11:00')
  const [repeatPattern, setRepeatPattern] = React.useState<'daily' | 'weekly' | 'monthly'>('daily')
  const [bulkDeleteReason, setBulkDeleteReason] = React.useState('')
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false)

  // Import wizard
  const [importStep, setImportStep] = React.useState<1 | 2 | 3>(1)
  const [importSource, setImportSource] = React.useState<'excel' | 'google_sheets'>('excel')
  const [importSourceName, setImportSourceName] = React.useState('Lich_mau_V40.xlsx')
  const [importRows, setImportRows] = React.useState<V40CreateShiftInput[]>([])
  const [historyMode, setHistoryMode] = React.useState<'import' | 'change'>('import')

  const filters: V40ShiftQueryFilters = React.useMemo(
    () => ({
      tab: activeTab,
      search: searchQuery || undefined,
      brandNames: brandFilter ? [brandFilter] : undefined,
      platformNames: platformFilter ? [platformFilter] : undefined,
      statuses: statusFilter ? [statusFilter] : undefined,
      coverage: onlyMissing ? 'missing' : undefined,
      registration: activeTab === 'open' && openScope === 'open' ? 'open' : undefined,
    }),
    [activeTab, brandFilter, onlyMissing, openScope, platformFilter, searchQuery, statusFilter],
  )

  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts(filters), [filters])
  const regsQuery = useV40Query(ds => ds.listRegistrations(), [])
  const attendanceQuery = useV40Query(ds => ds.listAttendance(), [])
  const batchesQuery = useV40Query(ds => ds.listImportBatches(), [])
  const auditsQuery = useV40Query(ds => ds.listAuditLogs(), [])

  const createRecurring = useV40Mutation(
    (ds, input: Parameters<typeof ds.createRecurringShifts>[0]) => ds.createRecurringShifts(input),
  )
  const bulkLock = useV40Mutation(
    (ds, input: Parameters<typeof ds.bulkRegistrationLock>[0]) => ds.bulkRegistrationLock(input),
  )
  const bulkDelete = useV40Mutation(
    (ds, input: Parameters<typeof ds.bulkDeleteShifts>[0]) => ds.bulkDeleteShifts(input),
  )
  const commitImport = useV40Mutation(
    (ds, input: Parameters<typeof ds.commitImportRows>[0]) => ds.commitImportRows(input),
  )

  const allShifts = React.useMemo(() => {
    const list = shiftsQuery.data ?? []
    if (activeTab === 'mine') {
      if (mineScope === 'upcoming') return list.filter(s => s.date >= V40_DEMO_DAY)
      if (mineScope === 'past') return list.filter(s => s.date < V40_DEMO_DAY)
    }
    return list
  }, [activeTab, mineScope, shiftsQuery.data])

  const weekDates = React.useMemo(() => buildWeekDates(anchorDate), [anchorDate])
  const monthDates = React.useMemo(() => buildMonthGridDates(anchorDate), [anchorDate])
  const attendanceMap = React.useMemo(() => {
    const m = new Map<string, V40AttendanceRecord>()
    for (const a of attendanceQuery.data ?? []) m.set(a.shiftId, a)
    return m
  }, [attendanceQuery.data])
  const pendingRegsCount = (regsQuery.data ?? []).filter(r => r.status === 'pending').length

  const viewRows = React.useMemo(() => {
    if (view === 'week') {
      const [lo, hi] = [weekDates[0], weekDates[6]]
      return allShifts.filter(s => s.date >= lo && s.date <= hi)
    }
    if (view === 'month') {
      const ym = anchorDate.slice(0, 7)
      return allShifts.filter(s => s.date.startsWith(ym))
    }
    if (view === 'day') {
      return buildV40DayEntries(allShifts, anchorDate).map(e => e.shift)
    }
    return allShifts
  }, [allShifts, anchorDate, view, weekDates])

  const totalPages = Math.max(1, Math.ceil(viewRows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedRows = ['list', 'table', 'cards'].includes(view)
    ? viewRows.slice((safePage - 1) * pageSize, safePage * pageSize)
    : viewRows

  const selectedShifts = allShifts.filter(s => selectedIds.includes(s.id))

  const switchTab = (tab: V40CalendarTab) => {
    setPage(1)
    setSelectedIds([])
    router.push(tab === 'calendar' ? '/calendar' : `/calendar?tab=${tab}`)
  }

  const movePeriod = (dir: -1 | 1) => {
    const step = view === 'day' ? 1 : view === 'week' ? 7 : 30
    setAnchorDate(prev => addV40Days(prev, dir * step))
  }

  const exportWorkbook = (rows: V40Shift[], nameSuffix: string) => {
    const data = rows.map(s => ({
      'Mã ca': s.id,
      'Ngày': s.date,
      'Bắt đầu': formatMinutesHm(s.startMinute),
      'Kết thúc': formatMinutesHm(s.endMinute % 1440),
      'Thương hiệu': s.brandName,
      'Nền tảng': s.platformName,
      Studio: s.studio || '—',
      'Trạng thái': s.status,
      'Đăng ký': s.registrationOpen ? 'Đang mở' : 'Đã khóa',
      Host: s.assigned.host.join(', '),
      'Hỗ trợ': s.assigned.assist.join(', '),
      'Kỹ thuật': s.assigned.tech.join(', '),
    }))
    const ws = XLSX.utils.json_to_sheet(data)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Shifts')
    XLSX.writeFile(wb, `ADA_OPS_Lich_${nameSuffix}_${V40_DEMO_DAY}.xlsx`)
    showToast(t(`Đã xuất ${rows.length} ca ra Excel.`, `Exported ${rows.length} shifts to Excel.`), 'success')
  }

  const handleBulkLock = async (open: boolean) => {
    if (selectedShifts.length === 0) return
    const res = await bulkLock.execute({
      items: selectedShifts.map(s => ({ shiftId: s.id, expectedVersion: s.version })),
      open,
      transactionMode: 'partial',
    })
    if (res.ok) {
      setSelectedIds([])
      showToast(res.data.message, 'success')
    } else {
      showToast(res.error.message, 'error')
    }
  }

  const handleBulkDelete = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!bulkDeleteReason.trim()) return
    const res = await bulkDelete.execute({
      items: selectedShifts.map(s => ({ shiftId: s.id, expectedVersion: s.version })),
      reason: bulkDeleteReason.trim(),
      transactionMode: 'atomic',
    })
    if (res.ok) {
      setBulkDeleteOpen(false)
      setBulkDeleteReason('')
      setSelectedIds([])
      showToast(res.data.message, res.data.transactionOutcome === 'rolled_back' ? 'warning' : 'success')
    } else {
      showToast(res.error.message, 'error')
    }
  }

  const handleCreateRepeat = async (e: React.FormEvent) => {
    e.preventDefault()
    const res = await createRecurring.execute({
      template: {
        date: repeatFrom,
        startTime: repeatStart,
        endTime: repeatEnd,
        brandName: repeatBrand,
        platformName: repeatPlatform,
        studio: 'Studio 01',
        title: `${repeatBrand} · ${repeatPlatform} (Lặp)`,
        registrationOpen: true,
        executionSource: 'internal',
        reqHost: 1,
        reqAssist: 1,
        reqTech: 0,
      },
      pattern: repeatPattern,
      repeatUntilDate: repeatTo,
      maxOccurrences: 60,
      transactionMode: 'atomic',
    })
    if (res.ok) {
      setRepeatOpen(false)
      showToast(res.data.message, 'success')
    } else {
      showToast(res.error.message, 'error')
    }
  }

  const periodTitle =
    view === 'month'
      ? `${t('Tháng', 'Month')} ${Number(anchorDate.slice(5, 7))}/${anchorDate.slice(0, 4)}`
      : view === 'week'
        ? `${formatDayMonthVn(weekDates[0])} – ${formatDateVn(weekDates[6])}`
        : formatDateVn(anchorDate)

  const weekMarks = React.useMemo(() => {
    const all = Array.from({ length: 25 }, (_, i) => i * 60)
    return all.filter(m => weekDensity === 'full' || m === 0 || m === 1440 || (m >= 360 && m <= 1380))
  }, [weekDensity])

  return (
    <div data-testid="v40-calendar-screen">
      <div className="heading">
        <div>
          <h1>{t('Lịch vận hành', 'Operations Calendar')}</h1>
          <p id="subtitle" className="subtitle">
            <V40HtmlIcon name="clock" /> Asia/Ho_Chi_Minh (ICT) ·{' '}
            {role === 'Admin'
              ? t('Toàn hệ thống', 'System-wide')
              : role === 'Leader'
                ? t('Phạm vi nhóm', 'Team scope')
                : t('Lịch và phân công của tôi', 'My schedule')}
          </p>
        </div>
        <div className="row wrap inline" id="heading-actions">
          {canManage && activeTab === 'calendar' && (
            <>
              <button type="button" className="btn" onClick={() => setRepeatOpen(true)}>
                <V40HtmlIcon name="calendar" /> {t('Ca lặp', 'Recurring')}
              </button>
              <button
                type="button"
                className="btn primary"
                data-testid="v40-create-shift-btn"
                onClick={() => {
                  setEditingShift(null)
                  setDupShift(null)
                  setFormOpen(true)
                }}
              >
                <V40HtmlIcon name="plus" /> {t('Ca mới', 'New Shift')}
              </button>
            </>
          )}
        </div>
      </div>

      <div id="tabs" role="tablist" aria-label={t('Chức năng lịch', 'Calendar tabs')}>
        {CALENDAR_TABS.filter(tab => canManage || !tab.managerOnly).map(tab => (
          <button
            key={tab.key}
            id={`tab-${tab.key}`}
            type="button"
            role="tab"
            className="tab"
            aria-selected={activeTab === tab.key}
            onClick={() => switchTab(tab.key)}
          >
            {language === 'en' ? tab.en : tab.vi}
          </button>
        ))}
      </div>

      {activeTab === 'import' ? (
        <div className="stack section-space">
          <div className="panel">
            <div className="subhead">
              <div>
                <h2>{t('Nhập lịch', 'Import Schedule')}</h2>
                <p className="hint">{t('Chọn nguồn, kiểm tra từng dòng và xác nhận các dòng hợp lệ.', 'Choose source, validate rows, and commit.')}</p>
              </div>
              <button
                type="button"
                className="btn small"
                onClick={() => exportWorkbook(SAMPLE_IMPORT_ROWS.map((r, i) => ({
                  ...(allShifts[0] ?? {
                    id: `TPL-${i}`,
                    code: `TPL-${i}`,
                    date: r.date,
                    startMinute: 540,
                    endMinute: 780,
                    brandName: r.brandName,
                    platformName: r.platformName,
                    campaignId: null,
                    campaignName: null,
                    studio: r.studio ?? null,
                    title: r.title,
                    source: 'Import Excel',
                    executionSource: r.executionSource,
                    agencyName: null,
                    streamAccountName: null,
                    externalCode: null,
                    status: 'planned',
                    statusOverride: null,
                    registrationOpen: r.registrationOpen,
                    isMine: false,
                    hasOwnAssignment: false,
                    missingRole: null,
                    notes: '',
                    batchId: null,
                    version: 1,
                    archived: false,
                    req: { host: r.reqHost, assist: r.reqAssist, tech: r.reqTech },
                    assigned: { host: [], assist: [], tech: [] },
                    plannedNames: { host: [], assist: [], tech: [] },
                    segments: [],
                    supplementalFields: {},
                  }),
                })), 'mau')}
              >
                <V40HtmlIcon name="download" /> {t('Tải mẫu import', 'Download template')}
              </button>
            </div>
            <div className="form-block">
              <div className="row wrap inline">
                <span className={`badge ${importStep === 1 ? 'planned' : 'done'}`}>1. {t('Chọn nguồn', 'Select source')}</span>
                <span className={`badge ${importStep === 2 ? 'planned' : importStep === 3 ? 'done' : ''}`}>2. {t('Kiểm tra dòng', 'Review rows')}</span>
                <span className={`badge ${importStep === 3 ? 'planned' : ''}`}>3. {t('Kết quả', 'Result')}</span>
              </div>

              {importStep === 1 && (
                <div className="stack">
                  <div className="segmented" role="group">
                    <button type="button" aria-pressed={importSource === 'excel'} onClick={() => setImportSource('excel')}>
                      Import Excel
                    </button>
                    <button type="button" aria-pressed={importSource === 'google_sheets'} onClick={() => setImportSource('google_sheets')}>
                      Google Sheets
                    </button>
                  </div>
                  <div className="attach-target">
                    <V40HtmlIcon name="upload" />
                    <b>{importSource === 'excel' ? t('Chọn tệp lịch Excel hoặc CSV', 'Choose Excel/CSV file') : t('Dùng dữ liệu Google Sheets mẫu', 'Sample Google Sheets preview')}</b>
                    <input
                      type="file"
                      accept=".xlsx,.csv"
                      onChange={e => {
                        const f = e.target.files?.[0]
                        if (f) {
                          setImportSourceName(f.name)
                          setImportRows(SAMPLE_IMPORT_ROWS)
                          setImportStep(2)
                        }
                      }}
                    />
                  </div>
                  <div className="row inline">
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => {
                        setImportRows(SAMPLE_IMPORT_ROWS)
                        setImportStep(2)
                      }}
                    >
                      <V40HtmlIcon name="file" /> {t('Dùng tệp lịch mẫu', 'Use demo schedule rows')}
                    </button>
                  </div>
                </div>
              )}

              {importStep === 2 && (
                <div className="stack">
                  <h3>{importSourceName}</h3>
                  <div className="tablebox">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>{t('Ngày', 'Date')}</th>
                          <th>{t('Giờ', 'Time')}</th>
                          <th>{t('Thương hiệu', 'Brand')}</th>
                          <th>{t('Nền tảng', 'Platform')}</th>
                          <th>Studio</th>
                          <th>{t('Kiểm tra', 'Validation')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {importRows.map((row, idx) => (
                          <tr key={`${row.date}-${row.brandName}-${idx}`}>
                            <td>{idx + 1}</td>
                            <td>{formatDateVn(row.date)}</td>
                            <td>{row.startTime} – {row.endTime}</td>
                            <td><V40BrandInline brandName={row.brandName} size="mini" /></td>
                            <td><V40PlatformBadge platformName={row.platformName} /></td>
                            <td>{row.studio || '—'}</td>
                            <td><span className="badge done">{t('Hợp lệ', 'Valid')}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="row wrap inline">
                    <button type="button" className="btn" onClick={() => setImportStep(1)}>
                      {t('Đổi nguồn', 'Back')}
                    </button>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={commitImport.pending}
                      onClick={() => {
                        void commitImport
                          .execute({ rows: importRows, source: importSource, sourceName: importSourceName, transactionMode: 'partial' })
                          .then(res => {
                            if (res.ok) {
                              setImportStep(3)
                              showToast(res.data.bulkResult.message, 'success')
                            } else {
                              showToast(res.error.message, 'error')
                            }
                          })
                      }}
                    >
                      {t(`Xác nhận ${importRows.length} dòng hợp lệ`, `Commit ${importRows.length} valid rows`)}
                    </button>
                  </div>
                </div>
              )}

              {importStep === 3 && (
                <div className="stack">
                  <V40Notice>
                    {t('Đã nhập các dòng hợp lệ vào lịch mẫu của phiên này.', 'Valid rows committed into demo schedule.')}
                  </V40Notice>
                  <div className="row wrap inline">
                    <button type="button" className="btn primary" onClick={() => switchTab('history')}>
                      {t('Mở Lịch sử import', 'Open History')}
                    </button>
                    <button type="button" className="btn" onClick={() => setImportStep(1)}>
                      {t('Chọn nguồn mới', 'Import again')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : activeTab === 'history' ? (
        <div className="stack section-space">
          <div className="toolbar">
            <div className="toolrow">
              <div className="segmented" role="group">
                <button type="button" aria-pressed={historyMode === 'import'} onClick={() => setHistoryMode('import')}>
                  {t('Lịch sử import', 'Import batches')}
                </button>
                <button type="button" aria-pressed={historyMode === 'change'} onClick={() => setHistoryMode('change')}>
                  {t('Lịch sử thay đổi lịch', 'Schedule changes')}
                </button>
              </div>
            </div>
          </div>
          <div className="panel">
            {historyMode === 'import' ? (
              <div className="tablebox">
                <table className="data">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>{t('Nguồn', 'Source')}</th>
                      <th>{t('Tên tệp / bảng', 'Name')}</th>
                      <th>{t('Trạng thái', 'Status')}</th>
                      <th>{t('Đã nhập / Tổng', 'Imported / Total')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(batchesQuery.data ?? []).map(b => (
                      <tr key={b.id}>
                        <td><code>{b.id}</code></td>
                        <td>{b.source}</td>
                        <td><b>{b.sourceName}</b></td>
                        <td><span className={`badge ${b.status === 'confirmed' ? 'done' : b.status === 'partial' ? 'pending' : 'error'}`}>{b.status}</span></td>
                        <td>{b.importedRows} / {b.totalRows}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="tablebox">
                <table className="data">
                  <thead>
                    <tr>
                      <th>{t('Thời điểm', 'Time')}</th>
                      <th>{t('Thay đổi', 'Action')}</th>
                      <th>{t('Mục tiêu', 'Target')}</th>
                      <th>{t('Người thực hiện', 'Actor')}</th>
                      <th>{t('Chi tiết', 'Summary')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(auditsQuery.data ?? []).map(a => (
                      <tr key={a.id}>
                        <td>{a.timestampIso.replace('T', ' ').slice(0, 16)}</td>
                        <td><b>{a.action}</b></td>
                        <td><code>{a.targetId}</code></td>
                        <td>{a.actorName}</td>
                        <td>{a.afterSummary || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          {activeTab === 'attendance' && (
            <div className="row wrap inline" style={{ marginBottom: 8 }}>
              <V40Notice>
                {t('Chọn ca của bạn để check-in / check-out và theo dõi minh chứng.', 'Select a shift to check in/out and submit photo proof.')}
              </V40Notice>
            </div>
          )}

          <section className="toolbar calendar-tools" id="toolbar" aria-label={t('Công cụ lịch', 'Calendar toolbar')}>
            <div className="toolrow">
              <div className="row">
                <button type="button" className="btn icon" aria-label={t('Kỳ trước', 'Previous')} onClick={() => movePeriod(-1)}>
                  <V40HtmlIcon name="left" />
                </button>
                <button type="button" className="btn" onClick={() => setAnchorDate(V40_DEMO_DAY)}>
                  {t('Hôm nay', 'Today')}
                </button>
                <button type="button" className="btn icon" aria-label={t('Kỳ sau', 'Next')} onClick={() => movePeriod(1)}>
                  <V40HtmlIcon name="right" />
                </button>
                <span className="period">{periodTitle}</span>
              </div>
              <div className="row">
                <div className="segmented" role="group" aria-label={t('Chế độ xem lịch', 'Calendar view')}>
                  {(
                    [
                      ['month', t('Tháng', 'Month')],
                      ['week', t('Tuần', 'Week')],
                      ['day', t('Ngày', 'Day')],
                      ['list', t('Danh sách', 'List')],
                      ['table', t('Bảng', 'Table')],
                      ['cards', t('Thẻ', 'Cards')],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}>
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="toolrow direct-search">
              <label className="field">
                <input
                  type="search"
                  aria-label={t('Tìm ca', 'Search shifts')}
                  placeholder={t('Tìm ca, thương hiệu, mã ca…', 'Search shifts, brands, ID…')}
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && setSearchQuery(searchInput)}
                />
              </label>
              <button type="button" className="btn" onClick={() => setSearchQuery(searchInput)}>
                <V40HtmlIcon name="search" /> {t('Tìm', 'Search')}
              </button>
            </div>

            <div className="toolrow">
              <div className="row">
                <button type="button" className="btn" onClick={() => setFilterOpen(true)}>
                  <V40HtmlIcon name="filter" /> {t('Bộ lọc', 'Filters')}
                </button>
                <button
                  type="button"
                  className={`btn filter-short${onlyMissing ? ' warn' : ''}`}
                  onClick={() => setOnlyMissing(v => !v)}
                >
                  <V40HtmlIcon name="alert" />
                  <span className="short-desktop">{t('Ca cần bổ sung nhân sự', 'Needs staff')}</span>
                  <span className="short-mobile">{t('Ca thiếu người', 'Shortage')}</span>
                </button>
                {canManage && (
                  <>
                    <button type="button" className="btn calendar-more icon" aria-label={t('Thao tác lịch', 'Calendar actions')} onClick={() => setMoreActionsOpen(true)}>
                      <V40HtmlIcon name="more" />
                    </button>
                    <button type="button" className="btn review-btn desktop-action" onClick={() => router.push('/staffing?tab=registration')}>
                      <V40HtmlIcon name="users" /> {t(`Duyệt nhân sự (${pendingRegsCount})`, `Review staffing (${pendingRegsCount})`)}
                    </button>
                  </>
                )}
              </div>
              <div className="row">
                {view === 'week' && (
                  <span className="calendar-group">
                    <div className="segmented" role="group" aria-label={t('Hiển thị khung ca', 'Grouping')}>
                      <button type="button" aria-pressed={grouped} onClick={() => setGrouped(true)}>
                        {t('Gộp ca', 'Group')}
                      </button>
                      <button type="button" aria-pressed={!grouped} onClick={() => setGrouped(false)}>
                        {t('Tách ca', 'Split')}
                      </button>
                    </div>
                  </span>
                )}
                {['week', 'day'].includes(view) && (
                  <span className="density desktop-action">
                    <div className="segmented" role="group" aria-label={t('Mật độ lịch', 'Calendar density')}>
                      <button type="button" aria-pressed={weekDensity === 'compact'} onClick={() => setWeekDensity('compact')}>
                        {t('Lịch gọn', 'Compact')}
                      </button>
                      <button type="button" aria-pressed={weekDensity === 'full'} onClick={() => setWeekDensity('full')}>
                        {t('Lịch đầy đủ', 'Full 24h')}
                      </button>
                    </div>
                  </span>
                )}
                {canManage && (
                  <button type="button" className="btn export desktop-action" onClick={() => exportWorkbook(viewRows, view)}>
                    <V40HtmlIcon name="download" /> {t('Xuất Excel', 'Export Excel')}
                  </button>
                )}
              </div>
            </div>

            <div className="toolrow flatline">
              <div className="row">
                {viewRows.length} {t('ca', 'shifts')} ·{' '}
                {viewRows.filter(isShiftMissingStaff).length > 0 && (
                  <span className="short-text">
                    {viewRows.filter(isShiftMissingStaff).length} {t('ca thiếu nhân sự', 'missing staff')}
                  </span>
                )}
              </div>
              <V40Legend language={language} />
            </div>

            {(brandFilter || platformFilter || statusFilter || onlyMissing || searchQuery) && (
              <div className="row wrap inline">
                {brandFilter && <button type="button" className="chip" onClick={() => setBrandFilter('')}>{brandFilter} <V40HtmlIcon name="close" /></button>}
                {platformFilter && <button type="button" className="chip" onClick={() => setPlatformFilter('')}>{platformFilter} <V40HtmlIcon name="close" /></button>}
                {statusFilter && <button type="button" className="chip" onClick={() => setStatusFilter('')}>{statusFilter} <V40HtmlIcon name="close" /></button>}
                {onlyMissing && <button type="button" className="chip" onClick={() => setOnlyMissing(false)}>{t('Thiếu nhân sự', 'Shortage')} <V40HtmlIcon name="close" /></button>}
                {searchQuery && <button type="button" className="chip" onClick={() => { setSearchQuery(''); setSearchInput('') }}>{searchQuery} <V40HtmlIcon name="close" /></button>}
              </div>
            )}
          </section>

          {activeTab === 'open' && (
            <div className="view-filter row wrap inline">
              <div className="segmented" role="group">
                <button type="button" aria-pressed={openScope === 'all'} onClick={() => setOpenScope('all')}>{t('Tất cả', 'All')}</button>
                <button type="button" aria-pressed={openScope === 'open'} onClick={() => setOpenScope('open')}>{t('Đang mở đăng ký', 'Registration open')}</button>
              </div>
            </div>
          )}

          {activeTab === 'mine' && (
            <div className="view-filter row wrap inline">
              <div className="segmented" role="group">
                <button type="button" aria-pressed={mineScope === 'all'} onClick={() => setMineScope('all')}>{t('Tất cả', 'All')}</button>
                <button type="button" aria-pressed={mineScope === 'upcoming'} onClick={() => setMineScope('upcoming')}>{t('Sắp tới', 'Upcoming')}</button>
                <button type="button" aria-pressed={mineScope === 'past'} onClick={() => setMineScope('past')}>{t('Đã qua', 'Past')}</button>
              </div>
              <button type="button" className="btn small" onClick={() => router.push('/swaps')}>
                <V40HtmlIcon name="swap" /> PASS / {t('Đổi ca', 'Swap')}
              </button>
            </div>
          )}

          {canManage && activeTab === 'calendar' && ['table', 'list', 'cards'].includes(view) && (
            <div className="bulk-strip" id="bulk-strip">
              <strong>{selectedIds.length} {t('ca đã chọn', 'selected')}</strong>
              <button type="button" className="btn small" disabled={pagedRows.length === 0} onClick={() => setSelectedIds(pagedRows.map(s => s.id))}>
                {t(`Chọn ${pagedRows.length} ca trên trang`, `Select ${pagedRows.length} visible`)}
              </button>
              <button type="button" className="btn small" disabled={selectedIds.length === 0} onClick={() => setSelectedIds([])}>
                {t('Bỏ chọn', 'Clear')}
              </button>
              <span className="bulk-spacer" />
              <button type="button" className="btn small" disabled={selectedIds.length === 0 || bulkLock.pending} onClick={() => void handleBulkLock(true)}>
                {t('Mở đăng ký', 'Open reg.')}
              </button>
              <button type="button" className="btn small" disabled={selectedIds.length === 0 || bulkLock.pending} onClick={() => void handleBulkLock(false)}>
                {t('Khóa đăng ký', 'Lock reg.')}
              </button>
              <button type="button" className="btn small" disabled={selectedIds.length === 0} onClick={() => exportWorkbook(selectedShifts, 'selected')}>
                <V40HtmlIcon name="download" /> {t('Xuất đã chọn', 'Export selected')}
              </button>
              {role === 'Admin' && (
                <button type="button" className="btn small danger-button" disabled={selectedIds.length === 0} onClick={() => setBulkDeleteOpen(true)}>
                  {t('Xóa nhiều ca', 'Bulk delete')}
                </button>
              )}
            </div>
          )}

          {view === 'week' && (
            <div className="panel week-scroll" aria-label={t('Lịch tuần theo giờ ICT', 'Weekly calendar ICT')}>
              <div className="week-inner">
                <div className="week-days">
                  <div className="zone">ICT</div>
                  {weekDates.map(d => {
                    const count = buildV40DayEntries(allShifts, d).length
                    return (
                      <button
                        key={d}
                        type="button"
                        className={`dayhead${d === V40_DEMO_DAY ? ' today' : ''}`}
                        onClick={() => {
                          setAnchorDate(d)
                          setView('day')
                        }}
                      >
                        <strong>{formatDayMonthVn(d)}</strong>
                        <span>{weekdayLabelVn(d, language)}{d === V40_DEMO_DAY ? ` · ${t('Hôm nay', 'Today')}` : ''}</span>
                        <span className="day-count">{count} {t('ca', 'shifts')}</span>
                      </button>
                    )
                  })}
                </div>

                <div className="week-body" style={{ height: v40WeekScale(1440, weekDensity) + 2 }}>
                  <div>
                    {weekMarks.map(m => (
                      <span
                        key={m}
                        className={`hour-label${m === 0 ? ' first' : m === 1440 ? ' last' : ''}`}
                        style={{ top: v40WeekScale(m, weekDensity) }}
                      >
                        {formatMinutesHm(m)}
                      </span>
                    ))}
                    {weekDates.includes(V40_DEMO_DAY) && (
                      <span className="nowstamp" style={{ top: v40WeekScale(V40_AS_OF_MINUTES, weekDensity) }}>
                        {formatMinutesHm(V40_AS_OF_MINUTES)}
                      </span>
                    )}
                  </div>

                  {weekDates.map(d => {
                    const entries = buildV40DayEntries(allShifts, d)
                    const units = layoutV40WeekUnits(entries, grouped)
                    return (
                      <div key={d} className={d === V40_DEMO_DAY ? 'today-col' : ''}>
                        {weekMarks.map(m => (
                          <div
                            key={m}
                            className={`hour-line${m === 360 && weekDensity === 'compact' ? ' break' : ''}`}
                            style={{ top: v40WeekScale(m, weekDensity) }}
                          />
                        ))}
                        {units.map(u => {
                          const isGroup = u.items.length > 1
                          const top = v40WeekScale(u.start, weekDensity) + 2
                          const height = Math.min(
                            v40WeekScale(1440, weekDensity) - top - 1,
                            Math.max(19, v40WeekScale(u.end, weekDensity) - top - 1),
                          )
                          const leftPct = (100 * u.lane) / u.lanes
                          const widthPct = 100 / u.lanes
                          const tone = isGroup
                            ? u.items.some(x => x.shift.status === 'live')
                              ? 'live'
                              : u.items.some(x => isShiftMissingStaff(x.shift))
                                ? 'short'
                                : 'planned'
                            : resolveEventTone(u.shift)
                          return (
                            <button
                              key={u.key}
                              type="button"
                              className={`event ${tone}${height < 30 ? ' compact' : ''}${u.lanes > 1 ? ' overlap' : ''}`}
                              style={{
                                top,
                                height: Math.max(10, height),
                                left: `calc(${leftPct}% + 3px)`,
                                width: `calc(${widthPct}% - 6px)`,
                              }}
                              onClick={() => {
                                if (isGroup) setDaySessionsDate(d)
                                else {
                                  setDetailTab('summary')
                                  setDetailShift(u.shift)
                                }
                              }}
                            >
                              <span className="event-title">
                                {isGroup ? (
                                  <V40BrandStack brands={u.items.map(x => x.shift.brandName)} />
                                ) : (
                                  <V40BrandMark brandName={u.shift.brandName} size="mini" />
                                )}
                                <strong>{isGroup ? `${u.items.length} ${t('ca', 'shifts')}` : u.shift.brandName}</strong>
                              </span>
                              {height >= 29 && (
                                <small>{formatMinutesHm(u.start)} – {formatMinutesHm(u.actualEnd % 1440)}</small>
                              )}
                            </button>
                          )
                        })}
                        {d === V40_DEMO_DAY && (
                          <div className="nowline" style={{ top: v40WeekScale(V40_AS_OF_MINUTES, weekDensity) }} />
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {view === 'month' && (
            <div className="panel month-grid">
              {[t('CN', 'Sun'), t('Thứ 2', 'Mon'), t('Thứ 3', 'Tue'), t('Thứ 4', 'Wed'), t('Thứ 5', 'Thu'), t('Thứ 6', 'Fri'), t('Thứ 7', 'Sat')].map(d => (
                <div key={d} className="month-label">{d}</div>
              ))}
              {monthDates.map(d => {
                const entries = buildV40DayEntries(allShifts, d)
                const outside = !d.startsWith(anchorDate.slice(0, 7))
                return (
                  <button
                    key={d}
                    type="button"
                    className={`month-cell${d === V40_DEMO_DAY ? ' today' : ''}${outside ? ' outside' : ''}`}
                    onClick={() => setDaySessionsDate(d)}
                  >
                    <span className="month-count">
                      <b>{formatDayMonthVn(d)}</b>
                      {entries.length > 0 && <span>{entries.length} {t('ca', 'shifts')}</span>}
                    </span>
                    {entries.slice(0, 2).map(e => (
                      <span key={e.shift.id} className="month-item">
                        <V40BrandMark brandName={e.shift.brandName} size="mini" />
                        {formatMinutesHm(e.start)} · {e.shift.brandName}
                      </span>
                    ))}
                    {entries.length > 2 && <span className="hint">+{entries.length - 2} {t('ca', 'more')}</span>}
                  </button>
                )
              })}
            </div>
          )}

          {view === 'day' && (
            <div className="stack">
              <div className="date-strip">
                {weekDates.map(d => (
                  <button key={d} type="button" aria-pressed={d === anchorDate} onClick={() => setAnchorDate(d)}>
                    {weekdayLabelVn(d, language)} <strong>{formatDayMonthVn(d)}</strong>
                  </button>
                ))}
              </div>
              <div className="panel">
                <div className="subhead">
                  <h2>{t('Ca trong ngày', 'Day schedule')} · {formatDateVn(anchorDate)}</h2>
                  <span className="badge">{viewRows.length} {t('ca', 'shifts')}</span>
                </div>
                {viewRows.length === 0 ? (
                  <V40Empty />
                ) : (
                  <div className="agenda">
                    {viewRows.map(s => (
                      <div key={s.id} className="agenda-item">
                        <div className="agenda-primary">
                          <b><button type="button" className="name" onClick={() => setDetailShift(s)}>{s.brandName}</button></b>
                          <p><span className="hours">{formatTimeRangeVn(s.startMinute, s.endMinute, language)}</span> · {s.studio || '—'}</p>
                        </div>
                        <div className="agenda-action">
                          <V40StatusBadge status={s.status} language={language} />
                          <V40StaffBadge shift={s} language={language} />
                          <button type="button" className="btn small" onClick={() => { setDetailTab('summary'); setDetailShift(s) }}>
                            {t('Xem chi tiết', 'Details')}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {['table', 'list', 'cards'].includes(view) && (
            <div className="panel">
              {pagedRows.length === 0 ? (
                <V40Empty />
              ) : view === 'table' ? (
                <div className="tablebox schedule-table explicit-table">
                  <table className="data">
                    <thead>
                      <tr>
                        {canManage && <th scope="col">{t('Chọn', 'Pick')}</th>}
                        <th scope="col">{t('Ngày', 'Date')}</th>
                        <th scope="col">{t('Giờ', 'Time')}</th>
                        <th scope="col">{t('Ca / Thương hiệu', 'Shift / Brand')}</th>
                        <th scope="col">{t('Nền tảng', 'Platform')}</th>
                        <th scope="col">{t('Studio', 'Studio')}</th>
                        <th scope="col">{activeTab === 'attendance' ? t('Chấm công', 'Attendance') : t('Định biên', 'Staffing')}</th>
                        <th scope="col">{t('Trạng thái', 'Status')}</th>
                        <th scope="col">{t('Thao tác', 'Actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedRows.map(s => {
                        const att = attendanceMap.get(s.id)
                        return (
                          <tr key={s.id}>
                            {canManage && (
                              <td>
                                <input
                                  type="checkbox"
                                  checked={selectedIds.includes(s.id)}
                                  onChange={e =>
                                    setSelectedIds(prev => (e.target.checked ? [...prev, s.id] : prev.filter(id => id !== s.id)))
                                  }
                                />
                              </td>
                            )}
                            <td>{formatDateVn(s.date)}</td>
                            <td><span className="hours">{formatTimeRangeVn(s.startMinute, s.endMinute, language)}</span></td>
                            <td>
                              <button type="button" className="name" onClick={() => setDetailShift(s)}>{s.brandName}</button>
                              <div className="hint">{s.title}</div>
                            </td>
                            <td><V40PlatformBadge platformName={s.platformName} /></td>
                            <td>{s.studio || '—'}</td>
                            <td>
                              {activeTab === 'attendance' ? (
                                <span className={`badge ${att?.status === 'out' ? 'done' : att?.status === 'in' ? 'planned' : att?.status === 'exception' ? 'short' : ''}`}>
                                  {att?.status ?? 'ready'}
                                </span>
                              ) : (
                                <V40StaffBadge shift={s} language={language} />
                              )}
                            </td>
                            <td><V40StatusBadge status={s.status} language={language} /></td>
                            <td>
                              <div className="row inline">
                                {activeTab === 'open' && s.registrationOpen && (
                                  <button
                                    type="button"
                                    className="btn small primary"
                                    onClick={() => {
                                      void dataSource.registerForShift(s.id, 'host').then(res => {
                                        showToast(res.ok ? t('Đã đăng ký ca.', 'Registered.') : res.error.message, res.ok ? 'success' : 'error')
                                      })
                                    }}
                                  >
                                    {t('Đăng ký', 'Apply')}
                                  </button>
                                )}
                                {activeTab === 'attendance' && (
                                  <button
                                    type="button"
                                    className="btn small primary"
                                    onClick={() => {
                                      void dataSource.recordAttendanceAction({
                                        shiftId: s.id,
                                        action: att?.status === 'in' ? 'check_out' : 'check_in',
                                      }).then(res => {
                                        showToast(res.ok ? t('Đã cập nhật chấm công.', 'Attendance updated.') : res.error.message, res.ok ? 'success' : 'error')
                                      })
                                    }}
                                  >
                                    {att?.status === 'in' ? 'Check-out' : 'Check-in'}
                                  </button>
                                )}
                                <button type="button" className="btn small" onClick={() => { setDetailTab(activeTab === 'attendance' ? 'attendance' : 'summary'); setDetailShift(s) }}>
                                  {t('Xem chi tiết', 'Details')}
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className={`agenda${view === 'cards' ? ' cards' : ' rows'}`}>
                  {pagedRows.map(s => (
                    <div key={s.id} className="agenda-item">
                      <div className="agenda-primary">
                        <b><button type="button" className="name" onClick={() => setDetailShift(s)}>{s.brandName}</button></b>
                        <p>{formatDateVn(s.date)} · <span className="hours">{formatTimeRangeVn(s.startMinute, s.endMinute, language)}</span></p>
                      </div>
                      <div className="agenda-action">
                        <V40StatusBadge status={s.status} language={language} />
                        <V40StaffBadge shift={s} language={language} />
                        <button type="button" className="btn small" onClick={() => setDetailShift(s)}>
                          {t('Xem chi tiết', 'Details')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <V40Pager
                page={safePage}
                pageSize={pageSize}
                total={viewRows.length}
                onPageChange={setPage}
                onPageSizeChange={sz => {
                  setPageSize(sz)
                  setPage(1)
                }}
              />
            </div>
          )}
        </>
      )}

      <V40Dialog
        open={Boolean(daySessionsDate)}
        onClose={() => setDaySessionsDate(null)}
        title={daySessionsDate ? formatDateVn(daySessionsDate) : ''}
        subtitle={t('Danh sách các ca trong ngày', 'Daily shift breakdown')}
        variant="drawer"
        rootLabel={t('Lịch', 'Calendar')}
      >
        <div className="stack">
          {daySessionsDate &&
            buildV40DayEntries(allShifts, daySessionsDate).map(entry => (
              <button
                key={entry.shift.id}
                type="button"
                className="x-row"
                onClick={() => {
                  setDaySessionsDate(null)
                  setDetailShift(entry.shift)
                }}
              >
                <V40BrandMark brandName={entry.shift.brandName} size="mini" />
                <span>
                  <b>{entry.shift.title}</b>
                  <small className="hint">{formatMinutesHm(entry.start)} – {formatMinutesHm(entry.end)} · {entry.shift.studio || '—'}</small>
                </span>
                <V40StatusBadge status={entry.shift.status} language={language} />
              </button>
            ))}
        </div>
      </V40Dialog>

      <V40Dialog
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        title={t('Bộ lọc lịch', 'Schedule Filters')}
        variant="drawer"
        rootLabel={t('Lịch', 'Calendar')}
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setBrandFilter('')
                setPlatformFilter('')
                setStatusFilter('')
                setOnlyMissing(false)
                setFilterOpen(false)
              }}
            >
              {t('Đặt lại', 'Reset')}
            </button>
            <button type="button" className="btn primary" onClick={() => setFilterOpen(false)}>
              {t('Áp dụng', 'Apply')}
            </button>
          </>
        }
      >
        <div className="form-grid">
          <label className="field">
            {t('Thương hiệu', 'Brand')}
            <select value={brandFilter} onChange={e => setBrandFilter(e.target.value)}>
              <option value="">{t('Tất cả', 'All')}</option>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          <label className="field">
            {t('Nền tảng', 'Platform')}
            <select value={platformFilter} onChange={e => setPlatformFilter(e.target.value)}>
              <option value="">{t('Tất cả', 'All')}</option>
              {V40_PLATFORM_NAMES.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label className="field">
            {t('Trạng thái', 'Status')}
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as '' | V40ShiftStatus)}>
              <option value="">{t('Tất cả', 'All')}</option>
              {(['planned', 'preparing', 'live', 'paused', 'done', 'cancelled'] as const).map(st => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </label>
          <label className="row full">
            <input type="checkbox" checked={onlyMissing} onChange={e => setOnlyMissing(e.target.checked)} />
            {t('Chỉ hiện ca thiếu nhân sự', 'Only shifts needing staff')}
          </label>
        </div>
      </V40Dialog>

      <V40Dialog
        open={moreActionsOpen}
        onClose={() => setMoreActionsOpen(false)}
        title={t('Thao tác lịch', 'Calendar Actions')}
        rootLabel={t('Lịch', 'Calendar')}
      >
        <div className="stack">
          <button type="button" className="btn" onClick={() => { setMoreActionsOpen(false); router.push('/staffing?tab=registration') }}>
            <V40HtmlIcon name="users" /> {t(`Duyệt nhân sự (${pendingRegsCount})`, `Review staffing (${pendingRegsCount})`)}
          </button>
          <button type="button" className="btn" onClick={() => { setMoreActionsOpen(false); setRepeatOpen(true) }}>
            <V40HtmlIcon name="calendar" /> {t('Tạo ca lặp', 'Recurring shifts')}
          </button>
          <button type="button" className="btn" onClick={() => { setMoreActionsOpen(false); exportWorkbook(viewRows, view) }}>
            <V40HtmlIcon name="download" /> {t('Xuất Excel', 'Export Excel')}
          </button>
        </div>
      </V40Dialog>

      <V40Dialog
        open={repeatOpen}
        onClose={() => setRepeatOpen(false)}
        title={t('Tạo ca lặp', 'Create Recurring Shifts')}
        subtitle={t('Tạo nhiều ca theo lịch lặp nguyên tử.', 'Generate recurring shifts atomically.')}
        rootLabel={t('Lịch', 'Calendar')}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setRepeatOpen(false)}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" form="v40-repeat-form" className="btn primary" disabled={createRecurring.pending}>
              {t('Tạo ca lặp', 'Create recurring')}
            </button>
          </>
        }
      >
        <form id="v40-repeat-form" className="form-grid" onSubmit={e => void handleCreateRepeat(e)}>
          <label className="field">
            {t('Thương hiệu', 'Brand')}
            <select value={repeatBrand} onChange={e => setRepeatBrand(e.target.value)}>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          <label className="field">
            {t('Nền tảng', 'Platform')}
            <select value={repeatPlatform} onChange={e => setRepeatPlatform(e.target.value)}>
              {V40_PLATFORM_NAMES.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label className="field">
            {t('Từ ngày', 'From')}
            <input type="date" required value={repeatFrom} onChange={e => setRepeatFrom(e.target.value)} />
          </label>
          <label className="field">
            {t('Đến ngày', 'Until')}
            <input type="date" required value={repeatTo} onChange={e => setRepeatTo(e.target.value)} />
          </label>
          <label className="field">
            {t('Bắt đầu', 'Start')}
            <input type="time" required value={repeatStart} onChange={e => setRepeatStart(e.target.value)} />
          </label>
          <label className="field">
            {t('Kết thúc', 'End')}
            <input type="time" required value={repeatEnd} onChange={e => setRepeatEnd(e.target.value)} />
          </label>
          <label className="field full">
            {t('Tần suất', 'Pattern')}
            <select value={repeatPattern} onChange={e => setRepeatPattern(e.target.value as 'daily' | 'weekly' | 'monthly')}>
              <option value="daily">{t('Mỗi ngày', 'Daily')}</option>
              <option value="weekly">{t('Hàng tuần', 'Weekly')}</option>
              <option value="monthly">{t('Hàng tháng', 'Monthly')}</option>
            </select>
          </label>
        </form>
      </V40Dialog>

      <V40Dialog
        open={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        title={t('Xóa nhiều ca', 'Bulk Delete Shifts')}
        subtitle={`${selectedShifts.length} ${t('ca được chọn', 'shifts selected')}`}
        rootLabel={t('Lịch', 'Calendar')}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setBulkDeleteOpen(false)}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" form="v40-bulk-del-form" className="btn danger-button" disabled={bulkDelete.pending}>
              {t('Xác nhận xóa', 'Confirm delete')}
            </button>
          </>
        }
      >
        <form id="v40-bulk-del-form" className="stack" onSubmit={e => void handleBulkDelete(e)}>
          <label className="field">
            {t('Lý do xóa (bắt buộc)', 'Reason (required)')}
            <textarea required rows={3} value={bulkDeleteReason} onChange={e => setBulkDeleteReason(e.target.value)} />
          </label>
        </form>
      </V40Dialog>

      {detailShift && (
        <V40ShiftDetailModal
          shift={detailShift}
          initialTab={detailTab}
          onClose={() => setDetailShift(null)}
          onEdit={s => {
            setDetailShift(null)
            setDupShift(null)
            setEditingShift(s)
            setFormOpen(true)
          }}
          onDuplicate={s => {
            setDetailShift(null)
            setEditingShift(null)
            setDupShift(s)
            setFormOpen(true)
          }}
        />
      )}

      {formOpen && (
        <V40ShiftFormModal
          open
          initialShift={editingShift}
          duplicateFrom={dupShift}
          defaultDate={anchorDate}
          onClose={() => setFormOpen(false)}
        />
      )}
    </div>
  )
}
