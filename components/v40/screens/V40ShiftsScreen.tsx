'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
import type { V40Shift, V40ShiftStatus } from '@/lib/v40-frontend/contracts'
import { useV40Mutation, useV40Query, useV40Shell, useV40Toast } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40_AS_OF_MINUTES, V40_BRAND_NAMES, V40_DEMO_DAY, V40_PLATFORM_NAMES } from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import {
  formatDateVn,
  formatMinutesHm,
  formatTimeRangeVn,
  isShiftMissingStaff,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import { V40RecurringShiftModal } from '../common/V40RecurringShiftModal'
import {
  V40BrandMark,
  V40Dialog,
  V40Empty,
  V40MainFrame,
  V40Pager,
  V40PlatformBadge,
  V40ShiftDetailModal,
  V40ShiftFormModal,
  V40StaffBadge,
  V40StatusBadge,
} from '../common/V40Primitives'

export function V40ShiftsScreen() {
  const router = useRouter()
  const { role, language, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const [viewMode, setViewMode] = React.useState<'table' | 'cards' | 'list'>('table')
  const [statusFilter, setStatusFilter] = React.useState<'all' | V40ShiftStatus>('all')
  const [brandFilter, setBrandFilter] = React.useState('')
  const [platformFilter, setPlatformFilter] = React.useState('')
  const [onlyMissing, setOnlyMissing] = React.useState(false)
  const [search, setSearch] = React.useState('')
  const [sortDesc, setSortDesc] = React.useState(false)
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(20)
  const [selectedIds, setSelectedIds] = React.useState<string[]>([])

  const [detailShift, setDetailShift] = React.useState<V40Shift | null>(null)
  const [formOpen, setFormOpen] = React.useState(false)
  const [editingShift, setEditingShift] = React.useState<V40Shift | null>(null)
  const [dupShift, setDupShift] = React.useState<V40Shift | null>(null)
  const [repeatOpen, setRepeatOpen] = React.useState(false)
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false)
  const [bulkReason, setBulkReason] = React.useState('')

  const shiftsQuery = useV40Query(
    ds =>
      ds.listAllScopedShifts({
        search: search || undefined,
        brandNames: brandFilter ? [brandFilter] : undefined,
        platformNames: platformFilter ? [platformFilter] : undefined,
        statuses: statusFilter !== 'all' ? [statusFilter] : undefined,
        coverage: onlyMissing ? 'missing' : undefined,
      }),
    [brandFilter, onlyMissing, platformFilter, search, statusFilter],
  )
  const bulkDelete = useV40Mutation((ds, input: Parameters<typeof ds.bulkDeleteShifts>[0]) => ds.bulkDeleteShifts(input))
  const bulkLock = useV40Mutation((ds, input: Parameters<typeof ds.bulkRegistrationLock>[0]) => ds.bulkRegistrationLock(input))

  const rows = React.useMemo(() => {
    const list = [...(shiftsQuery.data ?? [])]
    list.sort((a, b) => {
      const cmp = a.date === b.date ? a.startMinute - b.startMinute : a.date.localeCompare(b.date)
      return sortDesc ? -cmp : cmp
    })
    return list
  }, [shiftsQuery.data, sortDesc])

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageRows = rows.slice((safePage - 1) * pageSize, safePage * pageSize)
  const selectedShifts = pageRows.filter(s => selectedIds.includes(s.id))

  const exportXlsx = () => {
    const sheetRows = rows.map(s => ({
      'Mã ca': s.id,
      Ngày: s.date,
      'Khung giờ': formatTimeRangeVn(s.startMinute, s.endMinute, language),
      'Tên ca': s.title,
      'Thương hiệu': s.brandName,
      'Nền tảng': s.platformName,
      Studio: s.studio || '—',
      'Trạng thái': s.status,
      'Đăng ký': s.registrationOpen ? 'Đang mở' : 'Đã khóa',
    }))
    const ws = XLSX.utils.json_to_sheet(sheetRows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Shifts')
    XLSX.writeFile(wb, `ADA_OPS_CaTruc_${V40_DEMO_DAY}.xlsx`)
    showToast(t(`Đã xuất ${rows.length} ca trực.`, `Exported ${rows.length} shifts.`), 'success')
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Ca trực', 'Shifts Directory')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{t('Giám sát vận hành', 'Operations monitor')}</span>
              <button type="button" className="btn oc-clock" onClick={() => shiftsQuery.retry()}>
                {t('Mô phỏng', 'As-of')} · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT
              </button>
              <span>
                {formatDateVn(V40_DEMO_DAY)} ·{' '}
                {role === 'Admin' ? t('Toàn hệ thống', 'System-wide') : role === 'Leader' ? t('Phạm vi nhóm', 'Team scope') : t('Phạm vi cá nhân', 'Personal')}
              </span>
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions">
            {canManage && (
              <>
                <button type="button" className="btn" onClick={exportXlsx}>
                  <V40HtmlIcon name="download" /> {t('Xuất Excel', 'Export Excel')}
                </button>
                <button type="button" className="btn" onClick={() => router.push('/calendar?tab=import')}>
                  <V40HtmlIcon name="upload" /> {t('Nhập Excel', 'Import')}
                </button>
                <button type="button" className="btn" onClick={() => setRepeatOpen(true)}>
                  <V40HtmlIcon name="calendar" /> {t('Ca lặp', 'Recurring')}
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    setEditingShift(null)
                    setDupShift(null)
                    setFormOpen(true)
                  }}
                >
                  <V40HtmlIcon name="plus" /> {t('Thêm ca', 'Add Shift')}
                </button>
              </>
            )}
            <button type="button" className="zb mini" onClick={() => router.push('/resources')}>
              <V40HtmlIcon name="calendar" /> {t('Điều phối Studio', 'Studio Coordinator')}
            </button>
          </div>
        </div>
      }
      contentAriaLabel={t('Danh sách ca trực', 'Shifts directory')}
      contentTestId="shifts-page"
    >
      <div id="p-bar">
        <div className="p-nav">
          <span className="p-new">V26</span>
          <button type="button" className="btn small ghost" onClick={() => { setOnlyMissing(true); setPage(1) }}>
            {t('Dự báo', 'Forecast')}
          </button>
          <button type="button" className="btn small ghost" onClick={() => router.push('/staffing')}>
            {t('Điều phối thử', 'Staffing sim')}
          </button>
          <button type="button" className="btn small ghost" onClick={() => router.push('/analytics')}>
            {t('Phân tích sâu', 'Deep BI')}
          </button>
          <button type="button" className="btn small ghost" onClick={() => { setStatusFilter('paused'); setPage(1) }}>
            {t('Sự cố', 'Incidents')}
          </button>
        </div>
        <div className="p-right">
          <button type="button" className="btn small ghost" onClick={() => window.dispatchEvent(new Event('v40:open-search'))}>
            Ctrl K
          </button>
          <button type="button" className="btn small" onClick={() => router.push('/calendar')}>
            {t('Tiện ích', 'Utilities')}
          </button>
        </div>
      </div>

      <div className="sd-page" data-testid="v40-shifts-screen">

      <section className="panel sd-toolbar sd8-toolbar">
        <div className="sd8-toolrow">
          <div className="row wrap inline">
            <select className="control" value={brandFilter} onChange={e => { setBrandFilter(e.target.value); setPage(1) }}>
              <option value="">{t('Tất cả thương hiệu', 'All brands')}</option>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <select className="control" value={platformFilter} onChange={e => { setPlatformFilter(e.target.value); setPage(1) }}>
              <option value="">{t('Tất cả nền tảng', 'All platforms')}</option>
              {V40_PLATFORM_NAMES.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            <select className="control" value={statusFilter} onChange={e => { setStatusFilter(e.target.value as 'all' | V40ShiftStatus); setPage(1) }}>
              <option value="all">{t('Tất cả trạng thái', 'All statuses')}</option>
              {(['planned', 'preparing', 'live', 'paused', 'done', 'cancelled'] as const).map(st => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>
          <div className="group" role="group" aria-label={t('Chế độ xem ca trực', 'Shifts view mode')}>
            <button type="button" aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')}>{t('Bảng', 'Table')}</button>
            <button type="button" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}>{t('Danh sách', 'List')}</button>
            <button type="button" aria-pressed={viewMode === 'cards'} onClick={() => setViewMode('cards')}>{t('Thẻ', 'Cards')}</button>
          </div>
        </div>

        <div className="sd8-toolrow sd8-tools-secondary">
          <div className="row wrap inline">
            <button type="button" className={`btn${onlyMissing ? ' warn' : ''}`} onClick={() => { setOnlyMissing(v => !v); setPage(1) }}>
              <V40HtmlIcon name="alert" /> {t('Ca thiếu người', 'Needs staff')}
            </button>
            <button type="button" className="btn" onClick={() => setSortDesc(v => !v)}>
              {t('Ngày', 'Date')} {sortDesc ? '↓' : '↑'}
            </button>
          </div>
          <div className="row wrap inline sd8-search-tools">
            <label className="sd8-search">
              <V40HtmlIcon name="search" />
              <input
                type="search"
                aria-label={t('Tìm ca trực', 'Search shifts')}
                placeholder={t('Tìm ca, thương hiệu, mã ca…', 'Search shift, brand, ID…')}
                value={search}
                onChange={e => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
              />
            </label>
            <button type="button" className="btn small" onClick={() => shiftsQuery.retry()}>
              <V40HtmlIcon name="refresh" /> {t('Làm mới', 'Refresh')}
            </button>
          </div>
        </div>
      </section>

      <div className="sd-kpis">
        <div className="panel sd-kpi">
          <span className="sd-kpi-icon blue"><V40HtmlIcon name="calendar" /></span>
          <div><span>{t('Tổng ca', 'Total shifts')}</span><strong>{rows.length}</strong><small>{t('Trong phạm vi', 'In scope')}</small></div>
        </div>
        <div className="panel sd-kpi">
          <span className="sd-kpi-icon red"><V40HtmlIcon name="live" /></span>
          <div><span>{t('Đang live', 'Live')}</span><strong>{rows.filter(s => s.status === 'live').length}</strong><small>{t('Hiện tại', 'Active')}</small></div>
        </div>
        <div className="panel sd-kpi">
          <span className="sd-kpi-icon amber"><V40HtmlIcon name="users" /></span>
          <div><span>{t('Thiếu nhân sự', 'Missing staff')}</span><strong>{rows.filter(isShiftMissingStaff).length}</strong><small>{t('Cần điều phối', 'Needs staffing')}</small></div>
        </div>
        <div className="panel sd-kpi">
          <span className="sd-kpi-icon green"><V40HtmlIcon name="check" /></span>
          <div><span>{t('Hoàn thành', 'Completed')}</span><strong>{rows.filter(s => s.status === 'done').length}</strong><small>{t('Đã kết thúc', 'Finished')}</small></div>
        </div>
      </div>

      {canManage && selectedIds.length > 0 && (
        <div className="sd-selection">
          <b>{selectedIds.length}/{pageRows.length} {t('ca đã chọn trên trang này', 'selected')}</b>
          <div className="row wrap inline">
            <button
              type="button"
              className="btn small"
              disabled={bulkLock.pending}
              onClick={() => {
                void bulkLock
                  .execute({ items: selectedShifts.map(s => ({ shiftId: s.id, expectedVersion: s.version })), open: true })
                  .then(res => res.ok && showToast(res.data.message, 'success'))
              }}
            >
              {t('Mở đăng ký', 'Open registration')}
            </button>
            <button
              type="button"
              className="btn small"
              disabled={bulkLock.pending}
              onClick={() => {
                void bulkLock
                  .execute({ items: selectedShifts.map(s => ({ shiftId: s.id, expectedVersion: s.version })), open: false })
                  .then(res => res.ok && showToast(res.data.message, 'success'))
              }}
            >
              {t('Khóa đăng ký', 'Lock registration')}
            </button>
            {role === 'Admin' && (
              <button type="button" className="btn small danger-button" onClick={() => setBulkDeleteOpen(true)}>
                {t('Xóa / lưu trữ', 'Delete')}
              </button>
            )}
            <button type="button" className="btn small" onClick={() => setSelectedIds([])}>
              {t('Bỏ chọn', 'Clear')}
            </button>
          </div>
        </div>
      )}

      <div className="panel sd-list">
        <div className="sd-list-head">
          <div>
            <h2>{t('Quản lý ca trực', 'Manage Shifts')}</h2>
            <small>{rows.length} {t('ca', 'shifts')}</small>
          </div>
          {canManage && pageRows.length > 0 && (
            <button
              type="button"
              className="btn small"
              onClick={() =>
                setSelectedIds(
                  pageRows.every(s => selectedIds.includes(s.id)) ? [] : pageRows.map(s => s.id),
                )
              }
            >
              {pageRows.every(s => selectedIds.includes(s.id)) ? t('Bỏ chọn trang', 'Clear page') : t('Chọn trang này', 'Select page')}
            </button>
          )}
        </div>

        {pageRows.length === 0 ? (
          <V40Empty />
        ) : viewMode === 'table' ? (
          <div className="sd-table-scroll">
            <table className="data sd-table">
              <thead>
                <tr>
                  {canManage && <th className="sd-check">{t('Chọn', 'Pick')}</th>}
                  <th>{t('Chi tiết ca', 'Shift Details')}</th>
                  <th>{t('Ngày / giờ', 'Date / Time')}</th>
                  <th>{t('Thương hiệu / nền tảng', 'Brand / Platform')}</th>
                  <th>{t('Nhân sự', 'Staffing')}</th>
                  <th>{t('Trạng thái', 'Status')}</th>
                  <th>{t('Thao tác', 'Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map(s => (
                  <tr key={s.id} className={selectedIds.includes(s.id) ? 'selected' : ''}>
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
                    <td>
                      <button type="button" className="name" onClick={() => setDetailShift(s)}>{s.title}</button>
                      <small className="sd-sub">{s.id}{s.campaignName ? ` · ${s.campaignName}` : ''}</small>
                    </td>
                    <td>
                      <b>{formatDateVn(s.date)}</b>
                      <small className="sd-sub">{formatTimeRangeVn(s.startMinute, s.endMinute, language)}</small>
                    </td>
                    <td>
                      <div className="sd-brand">
                        <V40BrandMark brandName={s.brandName} size="mini" />
                        <b>{s.brandName}</b>
                      </div>
                      <small className="sd-sub"><V40PlatformBadge platformName={s.platformName} /> · {s.studio || '—'}</small>
                    </td>
                    <td><V40StaffBadge shift={s} language={language} /></td>
                    <td><V40StatusBadge status={s.status} language={language} /></td>
                    <td>
                      <div className="sd-row-actions">
                        <button type="button" className="btn small icon" aria-label={t('Xem chi tiết', 'View')} onClick={() => setDetailShift(s)}>
                          <V40HtmlIcon name="eye" />
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              className="btn small icon"
                              aria-label={t('Sửa', 'Edit')}
                              onClick={() => {
                                setEditingShift(s)
                                setDupShift(null)
                                setFormOpen(true)
                              }}
                            >
                              <V40HtmlIcon name="edit" />
                            </button>
                            <button
                              type="button"
                              className="btn small icon"
                              aria-label={t('Sao chép', 'Duplicate')}
                              onClick={() => {
                                setEditingShift(null)
                                setDupShift(s)
                                setFormOpen(true)
                              }}
                            >
                              <V40HtmlIcon name="copy" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="sd-cards">
            {pageRows.map(s => (
              <article key={s.id} className={`panel sd-shift-card${selectedIds.includes(s.id) ? ' selected' : ''}`}>
                <div className="sd-card-top">
                  <V40BrandMark brandName={s.brandName} />
                  <div>
                    <b>{s.brandName}</b>
                    <small><V40PlatformBadge platformName={s.platformName} /> · {s.studio || '—'}</small>
                  </div>
                  <V40StatusBadge status={s.status} language={language} />
                </div>
                <button type="button" className="sd-card-title name" onClick={() => setDetailShift(s)}>{s.title}</button>
                <small className="sd-sub">{s.id}</small>
                <div className="sd-card-time">
                  <V40HtmlIcon name="calendar" /> {formatDateVn(s.date)} <b>{formatTimeRangeVn(s.startMinute, s.endMinute, language)}</b>
                </div>
                <div className="sd-card-foot">
                  <V40StaffBadge shift={s} language={language} />
                  <button type="button" className="btn small" onClick={() => setDetailShift(s)}>{t('Chi tiết', 'Details')}</button>
                </div>
              </article>
            ))}
          </div>
        )}

        <V40Pager
          page={safePage}
          pageSize={pageSize}
          total={rows.length}
          onPageChange={setPage}
          onPageSizeChange={sz => {
            setPageSize(sz)
            setPage(1)
          }}
        />
      </div>

      <V40Dialog
        open={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        title={t('Xóa nhiều ca trực', 'Bulk Delete Shifts')}
        rootLabel={t('Ca trực', 'Shifts')}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setBulkDeleteOpen(false)}>{t('Hủy', 'Cancel')}</button>
            <button
              type="button"
              className="btn danger-button"
              disabled={!bulkReason.trim() || bulkDelete.pending}
              onClick={() => {
                void bulkDelete
                  .execute({ items: selectedShifts.map(s => ({ shiftId: s.id, expectedVersion: s.version })), reason: bulkReason.trim() })
                  .then(res => {
                    if (res.ok) {
                      setBulkDeleteOpen(false)
                      setBulkReason('')
                      setSelectedIds([])
                      showToast(res.data.message, 'success')
                    }
                  })
              }}
            >
              {t('Xác nhận xóa', 'Confirm')}
            </button>
          </>
        }
      >
        <label className="field">
          {t('Lý do (bắt buộc)', 'Reason (required)')}
          <textarea rows={3} value={bulkReason} onChange={e => setBulkReason(e.target.value)} />
        </label>
      </V40Dialog>

      {detailShift && (
        <V40ShiftDetailModal
          shift={detailShift}
          initialTab="summary"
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
        <V40ShiftFormModal open initialShift={editingShift} duplicateFrom={dupShift} onClose={() => setFormOpen(false)} />
      )}

      {repeatOpen && (
        <V40RecurringShiftModal open={repeatOpen} onClose={() => setRepeatOpen(false)} />
      )}
      </div>
    </V40MainFrame>
  )
}
