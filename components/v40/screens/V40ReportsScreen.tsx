'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
import type { V40EndOfShiftReport, V40Shift } from '@/lib/v40-frontend/contracts'
import {
  useV40Mutation,
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import {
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
  formatVnd,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import {
  V40BrandMark,
  V40Dialog,
  V40Empty,
  V40MainFrame,
  V40Notice,
  V40Pager,
  V40PlatformBadge,
  V40ShiftDetailModal,
} from '../common/V40Primitives'

type ReportZone = 'main' | 'queue' | 'analysis'
type ReportView = 'table' | 'cards' | 'list'
type ReportStatus = V40EndOfShiftReport['status']

const REPORT_STATUS_META: Record<ReportStatus, { vi: string; en: string; tone: string }> = {
  missing: { vi: 'Chưa lập', en: 'Missing', tone: 'amber' },
  draft: { vi: 'Bản nháp', en: 'Draft', tone: 'blue' },
  submitted: { vi: 'Chờ duyệt', en: 'Submitted', tone: 'purple' },
  approved: { vi: 'Đã xác nhận', en: 'Approved', tone: 'green' },
  rejected: { vi: 'Cần sửa', en: 'Rejected', tone: 'red' },
}

export function V40ReportsScreen() {
  const router = useRouter()
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const [zone, setZone] = React.useState<ReportZone>('main')
  const [viewMode, setViewMode] = React.useState<ReportView>('table')
  const [statusFilter, setStatusFilter] = React.useState<'' | ReportStatus>('')
  const [brandFilter, setBrandFilter] = React.useState('')
  const [platformFilter, setPlatformFilter] = React.useState('')
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(15)

  const [editingReport, setEditingReport] = React.useState<V40EndOfShiftReport | null>(null)
  const [draftGmv, setDraftGmv] = React.useState('')
  const [draftOrders, setDraftOrders] = React.useState('')
  const [draftViews, setDraftViews] = React.useState('')
  const [draftStatus, setDraftStatus] = React.useState<ReportStatus>('draft')
  const [draftAssignee, setDraftAssignee] = React.useState('')
  const [detailShift, setDetailShift] = React.useState<V40Shift | null>(null)

  const reportsQuery = useV40Query(ds => ds.listReports(), [])
  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts(), [])
  const saveMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.saveReportDraft>[0]) => ds.saveReportDraft(input),
  )

  const reports = React.useMemo(() => reportsQuery.data ?? [], [reportsQuery.data])
  const shiftMap = React.useMemo(
    () => new Map((shiftsQuery.data ?? []).map(s => [s.id, s])),
    [shiftsQuery.data],
  )

  const filteredReports = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return reports
      .filter(r => !statusFilter || r.status === statusFilter)
      .filter(r => !brandFilter || r.brandName === brandFilter)
      .filter(r => !platformFilter || r.platformName === platformFilter)
      .filter(r => {
        if (zone === 'queue') return r.status === 'missing' || r.status === 'submitted' || r.status === 'rejected'
        return true
      })
      .filter(r => !q || `${r.shiftId} ${r.brandName} ${r.platformName} ${r.assigneeName ?? ''}`.toLowerCase().includes(q))
      .sort((a, b) => b.date.localeCompare(a.date) || b.shiftId.localeCompare(a.shiftId))
  }, [brandFilter, platformFilter, reports, search, statusFilter, zone])

  const kpiStats = React.useMemo(() => {
    const approved = reports.filter(r => r.status === 'approved')
    return {
      total: reports.length,
      missing: reports.filter(r => r.status === 'missing').length,
      submitted: reports.filter(r => r.status === 'submitted').length,
      approved: approved.length,
      gmvTotal: approved.reduce((acc, r) => acc + (r.gmvVnd ?? 0), 0),
    }
  }, [reports])

  const openEditor = (report: V40EndOfShiftReport) => {
    setEditingReport(report)
    setDraftGmv(report.gmvVnd != null ? String(report.gmvVnd) : '')
    setDraftOrders(report.ordersCount != null ? String(report.ordersCount) : '')
    setDraftViews(report.viewsCount != null ? String(report.viewsCount) : '')
    setDraftStatus(report.status === 'missing' ? 'draft' : report.status)
    setDraftAssignee(report.assigneeName ?? '')
  }

  const handleSaveReport = async (e: React.FormEvent, overrideStatus?: ReportStatus) => {
    e.preventDefault()
    if (!editingReport) return
    const nextStatus = overrideStatus ?? draftStatus
    if (nextStatus === 'approved' && !canManage) {
      showToast(t('Chỉ Admin hoặc Leader mới được duyệt báo cáo.', 'Only managers can approve reports.'), 'warning')
      return
    }
    const gmvNum = draftGmv.trim() === '' ? null : Number(draftGmv)
    const ordersNum = draftOrders.trim() === '' ? null : Number(draftOrders)
    const viewsNum = draftViews.trim() === '' ? null : Number(draftViews)
    if (
      (gmvNum !== null && (!Number.isFinite(gmvNum) || gmvNum < 0)) ||
      (ordersNum !== null && (!Number.isInteger(ordersNum) || ordersNum < 0)) ||
      (viewsNum !== null && (!Number.isInteger(viewsNum) || viewsNum < 0))
    ) {
      showToast(t('Số liệu không hợp lệ (không âm; đơn và lượt xem phải là số nguyên).', 'Invalid metrics.'), 'warning')
      return
    }

    const res = await saveMut.execute({
      shiftId: editingReport.shiftId,
      expectedVersion: editingReport.version,
      patch: {
        gmvVnd: gmvNum,
        ordersCount: ordersNum,
        viewsCount: viewsNum,
        status: nextStatus,
        assigneeName: draftAssignee.trim() || null,
      },
    })
    if (!res.ok) {
      showToast(
        res.error?.code === 'STALE_DATA'
          ? t('Báo cáo đã thay đổi (STALE_DATA). Vui lòng tải lại.', 'Report stale conflict. Reloading.')
          : (res.error?.message ?? t('Không thể lưu báo cáo.', 'Save failed.')),
        'error',
      )
      await reportsQuery.retry()
      return
    }
    showToast(t(`Đã cập nhật báo cáo ca ${editingReport.shiftId}.`, `Saved report for ${editingReport.shiftId}.`), 'success')
    setEditingReport(null)
    await reportsQuery.retry()
  }

  const exportReportsXlsx = () => {
    const rows = filteredReports.map(r => ({
      'Mã ca': r.shiftId,
      'Ngày': r.date,
      'Thương hiệu': r.brandName,
      'Nền tảng': r.platformName,
      'Trạng thái': REPORT_STATUS_META[r.status].vi,
      'GMV (VND)': r.gmvVnd ?? '',
      'Đơn hàng': r.ordersCount ?? '',
      'Lượt xem': r.viewsCount ?? '',
      'Đủ trường': `${r.requiredFieldsCompleted}/${r.requiredFieldsTotal}`,
      'Minh chứng': r.hasDashboardProof ? 'Có' : 'Thiếu',
      'Phụ trách': r.assigneeName ?? '—',
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Reports')
    XLSX.writeFile(wb, `ADA_OPS_BaoCaoCuoiPhien_${V40_DEMO_DAY}.xlsx`)
    showToast(t(`Đã xuất ${rows.length} báo cáo ra Excel.`, `Exported ${rows.length} reports.`), 'success')
  }

  const totalPages = Math.max(1, Math.ceil(filteredReports.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paged = filteredReports.slice((safePage - 1) * pageSize, safePage * pageSize)

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Báo cáo', 'Reports')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)} · {role} · ICT</span>
              <button type="button" className="btn small" onClick={() => void reportsQuery.retry()}>
                {t('Mô phỏng', 'As-of')} · {formatMinutesHm(V40_AS_OF_MINUTES)}
              </button>
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions">
            <button type="button" className="btn" onClick={() => router.push('/storage')}>
              <V40HtmlIcon name="folder" /> {t('Kho lưu', 'Storage')}
            </button>
            <button type="button" className="btn" onClick={exportReportsXlsx}>
              <V40HtmlIcon name="download" /> {t('Xuất', 'Export')}
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                const target = filteredReports.find(r => r.status === 'missing') ?? filteredReports[0]
                if (target) openEditor(target)
                else showToast(t('Không có ca cần tạo báo cáo.', 'No reports available to create.'))
              }}
            >
              <V40HtmlIcon name="plus" /> {t('Tạo báo cáo', 'Create Report')}
            </button>
            <button type="button" className="zb mini" onClick={() => router.push('/resources')}>
              <V40HtmlIcon name="calendar" /> {t('Điều phối Studio', 'Studio Coordinator')}
            </button>
          </div>
        </div>
      }
      contentAriaLabel={t('Báo cáo cuối phiên', 'End-of-shift reports')}
      contentTestId="v40-reports-screen"
    >
      <div className="d17 app20 r29-page long-exempt12 density-normal">

      {/* Zone Switcher */}
      <div className="r29-top">
        <div className="group" role="tablist">
          {([
            ['main', 'Hồ sơ báo cáo', 'Reports'],
            ['queue', 'Hàng đợi xử lý', 'Action Queue'],
            ['analysis', 'Tổng hợp hiệu quả', 'Summary'],
          ] as const).map(([key, vi, en]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={zone === key}
              onClick={() => { setZone(key); setPage(1) }}
            >
              {t(vi, en)}
            </button>
          ))}
        </div>
        <div className="pair17">
          <button type="button" className="btn small" onClick={() => router.push('/analytics')}>
            <V40HtmlIcon name="activity" /> {t('Mở Phân tích BI', 'Open BI Analytics')}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="summary17 r29-summary">
        <button type="button" className="stat17" onClick={() => setStatusFilter('')}>
          <i><V40HtmlIcon name="stack" /></i>
          <span><small>{t('Tổng ca', 'Total')}</small><strong>{kpiStats.total}</strong></span>
        </button>
        <button type="button" className="stat17 gold17" onClick={() => setStatusFilter('missing')}>
          <i><V40HtmlIcon name="file" /></i>
          <span><small>{t('Chưa lập', 'Missing')}</small><strong>{kpiStats.missing}</strong></span>
        </button>
        <button type="button" className="stat17 purple17" onClick={() => setStatusFilter('submitted')}>
          <i><V40HtmlIcon name="clock" /></i>
          <span><small>{t('Chờ duyệt', 'Pending Review')}</small><strong>{kpiStats.submitted}</strong></span>
        </button>
        <button type="button" className="stat17 green17" onClick={() => setStatusFilter('approved')}>
          <i><V40HtmlIcon name="check" /></i>
          <span><small>{t('Đã xác nhận', 'Approved')}</small><strong>{kpiStats.approved}</strong></span>
        </button>
        <button type="button" className="stat17 green17" onClick={() => setStatusFilter('approved')}>
          <i><V40HtmlIcon name="activity" /></i>
          <span><small>{t('GMV đã duyệt', 'Approved GMV')}</small><strong>{formatVnd(kpiStats.gmvTotal)}</strong></span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="pane17 filters18">
        <div className="line17">
          <div className="pair17">
            <input
              type="search"
              className="control"
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1) }}
              placeholder={t('Tìm mã ca, thương hiệu, phụ trách…', 'Search shift, brand, owner…')}
            />
            <select aria-label={t('Thương hiệu', 'Brand')} className="control" value={brandFilter} onChange={e => { setBrandFilter(e.target.value); setPage(1) }}>
              <option value="">{t('Tất cả thương hiệu', 'All brands')}</option>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <select aria-label={t('Nền tảng', 'Platform')} className="control" value={platformFilter} onChange={e => { setPlatformFilter(e.target.value); setPage(1) }}>
              <option value="">{t('Tất cả nền tảng', 'All platforms')}</option>
              {V40_PLATFORM_NAMES.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            <select aria-label={t('Trạng thái', 'Status')} className="control" value={statusFilter} onChange={e => { setStatusFilter(e.target.value as '' | ReportStatus); setPage(1) }}>
              <option value="">{t('Mọi trạng thái', 'All statuses')}</option>
              {(Object.entries(REPORT_STATUS_META) as Array<[ReportStatus, { vi: string; en: string }]>).map(([k, v]) => (
                <option key={k} value={k}>{t(v.vi, v.en)}</option>
              ))}
            </select>
          </div>
          <div className="group" role="group" aria-label={t('Kiểu hiển thị', 'View mode')}>
            <button type="button" aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')}>{t('Bảng', 'Table')}</button>
            <button type="button" aria-pressed={viewMode === 'cards'} onClick={() => setViewMode('cards')}>{t('Thẻ', 'Cards')}</button>
            <button type="button" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}>{t('Danh sách', 'List')}</button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {zone === 'analysis' ? (
        <section className="pane17">
          <h2>{t('Tổng hợp GMV theo thương hiệu (chỉ báo cáo đã duyệt)', 'Approved GMV Summary by Brand')}</h2>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>{t('Thương hiệu', 'Brand')}</th>
                  <th>{t('Tổng hồ sơ', 'Reports')}</th>
                  <th>{t('Đã duyệt', 'Approved')}</th>
                  <th>{t('Tổng GMV', 'GMV')}</th>
                  <th>{t('Tổng đơn', 'Orders')}</th>
                </tr>
              </thead>
              <tbody>
                {V40_BRAND_NAMES.map(brand => {
                  const list = reports.filter(r => r.brandName === brand)
                  const done = list.filter(r => r.status === 'approved')
                  return (
                    <tr key={brand}>
                      <td><strong>{brand}</strong></td>
                      <td>{list.length}</td>
                      <td>{done.length}</td>
                      <td>{formatVnd(done.reduce((s, r) => s + (r.gmvVnd ?? 0), 0))}</td>
                      <td>{done.reduce((s, r) => s + (r.ordersCount ?? 0), 0)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="pane17">
          <div className="line17">
            <h2>{zone === 'queue' ? t('Hàng đợi kiểm duyệt & bổ sung', 'Review & Completion Queue') : t('Hồ sơ cuối phiên', 'Shift Reports')} · {filteredReports.length}</h2>
            <small>{t('Tổng GMV chỉ tính báo cáo đã xác nhận', 'Approved GMV excludes drafts & pending')}</small>
          </div>

          {paged.length === 0 ? (
            <V40Empty title={t('Không có báo cáo phù hợp', 'No matching reports')} hint={t('Thử xóa bộ lọc tìm kiếm.', 'Try adjusting filters.')} />
          ) : viewMode === 'table' ? (
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>{t('Ca / Thương hiệu', 'Shift / Brand')}</th>
                    <th>{t('Ngày', 'Date')}</th>
                    <th>{t('Trạng thái', 'Status')}</th>
                    <th>GMV</th>
                    <th>{t('Đơn', 'Orders')}</th>
                    <th>{t('Độ đầy đủ / Minh chứng', 'Fields / Proof')}</th>
                    <th>{t('Phụ trách', 'Owner')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.map(r => {
                    const meta = REPORT_STATUS_META[r.status]
                    const shift = shiftMap.get(r.shiftId)
                    return (
                      <tr key={r.id}>
                        <td>
                          <button type="button" className="link-btn" onClick={() => shift && setDetailShift(shift)}>
                            <V40BrandMark brandName={r.brandName} size="mini" />
                            <span>
                              <strong>{r.brandName}</strong>
                              <small>{r.shiftId} · <V40PlatformBadge platformName={r.platformName} /></small>
                            </span>
                          </button>
                        </td>
                        <td>{formatDayMonthVn(r.date)}</td>
                        <td><span className={`tag ${meta.tone}`}>{t(meta.vi, meta.en)}</span></td>
                        <td>{r.gmvVnd != null ? formatVnd(r.gmvVnd) : '—'}</td>
                        <td>{r.ordersCount ?? '—'}</td>
                        <td>
                          <span className="tag">{r.requiredFieldsCompleted}/{r.requiredFieldsTotal}</span>
                          {' '}
                          <span className={`tag ${r.hasDashboardProof ? 'green' : 'amber'}`}>
                            {r.hasDashboardProof ? t('Có ảnh', 'Proof OK') : t('Thiếu ảnh', 'No Proof')}
                          </span>
                        </td>
                        <td>{r.assigneeName || '—'}</td>
                        <td>
                          <button type="button" className="btn small primary" onClick={() => openEditor(r)}>
                            {r.status === 'submitted' && canManage ? t('Duyệt / Sửa', 'Review') : t('Mở hồ sơ', 'Open')}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className={viewMode === 'list' ? 'form17' : 'grid17'} style={{ marginTop: 12 }}>
              {paged.map(r => {
                const meta = REPORT_STATUS_META[r.status]
                return (
                  <article key={r.id} className="card17">
                    <div className="line17">
                      <div className="pair17">
                        <V40BrandMark brandName={r.brandName} />
                        <div>
                          <h3>{r.brandName}</h3>
                          <small>{r.platformName} · {formatDateVn(r.date)}</small>
                        </div>
                      </div>
                      <span className={`tag ${meta.tone}`}>{t(meta.vi, meta.en)}</span>
                    </div>
                    <div className="numbers17">
                      <div><small>GMV</small><b>{r.gmvVnd != null ? formatVnd(r.gmvVnd) : '—'}</b></div>
                      <div><small>{t('Đơn', 'Orders')}</small><b>{r.ordersCount ?? '—'}</b></div>
                      <div><small>{t('Lượt xem', 'Views')}</small><b>{r.viewsCount ?? '—'}</b></div>
                    </div>
                    {r.issues.length > 0 && (
                      <div className="flag17">{r.issues.map(i => i.description).join(' · ')}</div>
                    )}
                    <div className="line17">
                      <small>{r.shiftId} · v{r.version}</small>
                      <button type="button" className="btn small primary" onClick={() => openEditor(r)}>
                        {t('Cập nhật báo cáo', 'Edit Report')}
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}

          <V40Pager page={safePage} total={filteredReports.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={sz => { setPageSize(sz); setPage(1) }} />
        </section>
      )}

      {/* EDITOR / REVIEW MODAL */}
      <V40Dialog
        open={Boolean(editingReport)}
        title={editingReport ? `${t('Hồ sơ báo cáo', 'Report Profile')} · ${editingReport.brandName}` : ''}
        subtitle={editingReport ? `${editingReport.shiftId} · ${editingReport.platformName} · ${formatDateVn(editingReport.date)} · v${editingReport.version}` : ''}
        onClose={() => setEditingReport(null)}
        footer={
          editingReport && (
            <>
              <button type="button" className="btn" onClick={() => setEditingReport(null)}>{t('Đóng', 'Close')}</button>
              {canManage && editingReport.status !== 'approved' && (
                <button
                  type="button"
                  className="btn"
                  disabled={saveMut.pending}
                  onClick={e => void handleSaveReport(e, 'approved')}
                >
                  {t('Xác nhận duyệt', 'Approve Report')}
                </button>
              )}
              <button type="submit" form="v40-report-form" className="btn primary" disabled={saveMut.pending}>
                {t('Lưu bản nháp', 'Save Draft')}
              </button>
            </>
          )
        }
      >
        {editingReport && (
          <form id="v40-report-form" className="stack" onSubmit={e => void handleSaveReport(e)}>
            {!editingReport.hasDashboardProof && (
              <V40Notice tone="warning">
                {t('Chưa gắn ảnh chụp dashboard. Có thể tải minh chứng trong Kho file (/storage).', 'Dashboard screenshot proof missing.')}
              </V40Notice>
            )}
            <div className="form-grid">
              <label className="field">
                <span>GMV (VND)</span>
                <input type="number" min={0} className="control" value={draftGmv} onChange={e => setDraftGmv(e.target.value)} />
              </label>
              <label className="field">
                <span>{t('Số đơn hàng', 'Orders')}</span>
                <input type="number" min={0} step={1} className="control" value={draftOrders} onChange={e => setDraftOrders(e.target.value)} />
              </label>
              <label className="field">
                <span>{t('Lượt xem', 'Views')}</span>
                <input type="number" min={0} step={1} className="control" value={draftViews} onChange={e => setDraftViews(e.target.value)} />
              </label>
              <label className="field">
                <span>{t('Người lập / phụ trách', 'Assignee')}</span>
                <input type="text" className="control" value={draftAssignee} onChange={e => setDraftAssignee(e.target.value)} />
              </label>
              <label className="field full">
                <span>{t('Trạng thái hồ sơ', 'Status')}</span>
                <select className="control" value={draftStatus} onChange={e => setDraftStatus(e.target.value as ReportStatus)}>
                  <option value="draft">{t('Bản nháp', 'Draft')}</option>
                  <option value="submitted">{t('Gửi duyệt', 'Submit for Review')}</option>
                  {canManage && <option value="approved">{t('Đã xác nhận', 'Approved')}</option>}
                  {canManage && <option value="rejected">{t('Yêu cầu sửa', 'Reject / Request Fix')}</option>}
                </select>
              </label>
            </div>
          </form>
        )}
      </V40Dialog>

      <V40ShiftDetailModal
        shift={detailShift}
        initialTab="report"
        onClose={() => {
          setDetailShift(null)
          void reportsQuery.retry()
        }}
      />
      </div>
    </V40MainFrame>
  )
}
