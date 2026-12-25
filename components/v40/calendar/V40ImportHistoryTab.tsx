'use client'

import * as React from 'react'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { hasPermission } from '@/lib/permissions'
import { useImportHistory } from '@/lib/calendar/useImportHistory'
import { formatDateVn } from '@/lib/calendar/v40CalendarUtils'
import { V40IconClose, V40IconSearch } from '@/components/v40/V40Icons'
import {
  V40BrandMark,
  V40CalendarError,
  V40CalendarSkeleton,
  V40Dialog,
  V40Empty,
  V40IconDownload,
  V40Notice,
  V40Pager,
} from './V40CalendarPrimitives'
import { V40MultiSelect } from './V40CalendarDrawers'

export function V40ImportHistoryTab({
  onViewBatchShifts,
}: {
  onViewBatchShifts?: (batchId: string) => void
}) {
  const { currentUser, loading: userLoading } = useCurrentUser()
  const h = useImportHistory()
  const { t, language } = h

  if (userLoading || !currentUser) {
    return (
      <div data-route-readiness="pending">
        <V40CalendarSkeleton />
      </div>
    )
  }

  if (!hasPermission(currentUser, 'shifts.import')) {
    return (
      <div className="panel" style={{ padding: 24 }} data-route-readiness="ready" data-testid="history-permission-denied">
        <V40Notice tone="warning">{t('permissionDenied')}</V40Notice>
      </div>
    )
  }

  if (h.loading) {
    return (
      <div
        className="panel"
        style={{ padding: 24, textAlign: 'center' }}
        role="status"
        aria-live="polite"
        data-testid="schedule-import-history-loading"
        data-route-readiness="pending"
      >
        {t('loading')}
      </div>
    )
  }

  if (h.loadError) {
    return (
      <V40CalendarError
        error={new Error(t('importLoadError'))}
        onRetry={() => void h.loadHistory()}
        language={language}
      />
    )
  }

  const actions = [...new Set(h.changes.map(log => log.action))]
  const list = h.subTab === 'imports' ? h.filteredImports : h.changes

  return (
    <div className="stack section-space" data-route-readiness="ready">
      {/* V40 History Toolbar */}
      <section className="toolbar" aria-label={t('importHistory')}>
        <div className="toolrow">
          <div className="row">
            <div className="group" role="group" aria-label={language === 'vi' ? 'Loại lịch sử' : 'History type'}>
              <button
                type="button"
                aria-pressed={h.subTab === 'imports'}
                onClick={() => h.setSubTab('imports')}
              >
                {t('importHistory')}
              </button>
              <button
                type="button"
                aria-pressed={h.subTab === 'changes'}
                onClick={() => h.setSubTab('changes')}
              >
                {t('scheduleChangeHistory')}
              </button>
            </div>
          </div>

          <div className="row">
            <label className="field" style={{ minWidth: 220 }}>
              <input
                type="text"
                aria-label={language === 'vi' ? 'Tìm trong lịch sử' : 'Search history'}
                placeholder={language === 'vi' ? 'Tìm nguồn, ca hoặc người thao tác…' : 'Search source, shift or actor…'}
                value={h.searchTerm}
                onChange={e => h.setSearchTerm(e.target.value)}
              />
            </label>
            <button type="button" className="btn icon" aria-label={language === 'vi' ? 'Tìm' : 'Search'}>
              <V40IconSearch />
            </button>
            {h.searchTerm && (
              <button type="button" className="chip" onClick={() => h.setSearchTerm('')}>
                {h.searchTerm}
                <V40IconClose />
              </button>
            )}
          </div>
        </div>
      </section>

      {h.subTab === 'imports' ? (
        <div className="panel">
          <div className="subhead">
            <h2>{language === 'vi' ? 'Các lô nhập lịch' : 'Import Batches'}</h2>
            <span className="badge">{h.imports.total} {language === 'vi' ? 'bản ghi' : 'records'}</span>
          </div>
          {list.length === 0 ? (
            <V40Empty
              title={t('noImportHistory')}
              hint={language === 'vi' ? 'Kiểm tra tên nguồn hoặc bộ lọc tìm kiếm.' : 'Try clearing search filters.'}
            />
          ) : (
            <>
              <div className="tablebox history-table">
                <table className="data">
                  <thead>
                    <tr>
                      <th scope="col">{t('date')}</th>
                      <th scope="col">{t('source')}</th>
                      <th scope="col">{t('status')}</th>
                      <th scope="col" className="num">{t('totalRows')}</th>
                      <th scope="col" className="num">{t('validRows')}</th>
                      <th scope="col" className="num">{t('invalidRows')}</th>
                      <th scope="col" className="num">{t('warningRows')}</th>
                      <th scope="col" className="num">{t('importedResult')}</th>
                      <th scope="col" className="num">{t('importRetryable')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {h.filteredImports.map(batch => {
                      const tone =
                        batch.status === 'confirmed' ? 'done' : batch.status === 'failed' ? 'error' : 'pending'
                      return (
                        <tr key={batch.id}>
                          <td>
                            {new Date(batch.created_at).toLocaleString('vi-VN', {
                              timeZone: 'Asia/Ho_Chi_Minh',
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td>
                            <div className="td-main">
                              <button
                                type="button"
                                className="name"
                                onClick={() => void h.openBatchDetail(batch)}
                              >
                                {batch.source_name || batch.id}
                              </button>
                              <small>{batch.source === 'google_sheets' ? t('importGoogleSheets') : t('importExcel')}</small>
                            </div>
                          </td>
                          <td>
                            <span className={`badge ${tone}`}>{h.batchStatusLabel(batch.status)}</span>
                          </td>
                          <td className="num">{batch.total_rows}</td>
                          <td className="num">{batch.valid_rows}</td>
                          <td className="num">{batch.invalid_rows}</td>
                          <td className="num">{batch.warning_rows}</td>
                          <td className="num">{batch.imported_rows ?? '—'}</td>
                          <td className="num">{batch.retryable_rows ?? '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div className="history-variant">
                {h.filteredImports.map(batch => {
                  const tone =
                    batch.status === 'confirmed' ? 'done' : batch.status === 'failed' ? 'error' : 'pending'
                  return (
                    <div key={batch.id} className="agenda-item">
                      <div className="agenda-primary">
                        <button type="button" className="name" onClick={() => void h.openBatchDetail(batch)}>
                          {batch.source_name || batch.id}
                        </button>
                        <p>
                          {new Date(batch.created_at).toLocaleString('vi-VN', {
                            timeZone: 'Asia/Ho_Chi_Minh',
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </p>
                      </div>
                      <div className="agenda-action">
                        <span className={`badge ${tone}`}>{h.batchStatusLabel(batch.status)}</span>
                      </div>
                      <div className="agenda-tags hint">
                        {batch.source === 'google_sheets' ? t('importGoogleSheets') : t('importExcel')} ·{' '}
                        {batch.imported_rows ?? 0}/{batch.total_rows} {t('importedResult')} · {batch.invalid_rows}{' '}
                        {t('invalidRows')} · {batch.warning_rows} {t('warningRows')} · {batch.retryable_rows ?? 0}{' '}
                        {t('importRetryable')}
                      </div>
                    </div>
                  )
                })}
              </div>

              <V40Pager
                page={h.imports.page}
                pageSize={h.imports.pageSize}
                total={h.imports.total}
                onPageChange={h.imports.setPage}
                onPageSizeChange={h.imports.setPageSize}
                language={language}
              />
            </>
          )}
        </div>
      ) : (
        <div className="panel">
          <div className="subhead">
            <h2>{language === 'vi' ? 'Các thay đổi lịch' : 'Schedule Changes'}</h2>
            <span className="badge">{h.journal.total} {language === 'vi' ? 'bản ghi' : 'records'}</span>
          </div>

          <div className="form-block">
            <div className="form-grid">
              <label className="field">
                {t('date')}
                <input
                  type="date"
                  value={h.changeFilters.date}
                  onChange={e => h.updateChangeFilter('date', e.target.value)}
                />
              </label>
              <V40MultiSelect
                label={t('actor')}
                value={h.changeFilters.actorIds}
                onChange={v => h.updateChangeFilter('actorIds', v)}
                options={h.users.map(u => ({ value: u.id, label: u.full_name }))}
              />
              <V40MultiSelect
                label={t('action')}
                value={h.changeFilters.actionIds}
                onChange={v => h.updateChangeFilter('actionIds', v)}
                options={actions.map(a => ({ value: a, label: a }))}
              />
              <V40MultiSelect
                label={t('brand')}
                value={h.changeFilters.brandIds}
                onChange={v => h.updateChangeFilter('brandIds', v)}
                options={h.brands.map(b => ({ value: b.id, label: b.name }))}
              />
            </div>
          </div>

          {h.changes.length === 0 ? (
            <V40Empty
              title={language === 'vi' ? 'Chưa có lịch sử thay đổi' : 'No schedule changes'}
            />
          ) : (
            <>
              <div className="tablebox history-table">
                <table className="data">
                  <thead>
                    <tr>
                      <th scope="col">{t('date')}</th>
                      <th scope="col">{t('action')}</th>
                      <th scope="col">{t('shiftTitle')}</th>
                      <th scope="col">{t('actor')}</th>
                      <th scope="col">{t('source')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {h.changes.map(log => {
                      const shift = h.shifts.find(s => s.id === log.shift_id)
                      const brand = shift ? h.brands.find(b => b.id === shift.brand_id) : undefined
                      const actor = h.users.find(u => u.id === log.actor_id)
                      return (
                        <tr key={log.id}>
                          <td>
                            {new Date(log.timestamp).toLocaleString('vi-VN', {
                              timeZone: 'Asia/Ho_Chi_Minh',
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </td>
                          <td>
                            <button type="button" className="name" onClick={() => h.setSelectedChange(log)}>
                              {log.action}
                            </button>
                          </td>
                          <td>
                            {shift && brand && <V40BrandMark brandId={shift.brand_id} brand={brand} size="mini" />}{' '}
                            {shift?.title || (shift ? `${formatDateVn(shift.date)} ${shift.start_time}` : log.shift_id)}
                          </td>
                          <td>{actor?.full_name || log.actor_id}</td>
                          <td>{log.source.replaceAll('_', ' ')}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div className="history-variant">
                {h.changes.map(log => {
                  const shift = h.shifts.find(s => s.id === log.shift_id)
                  const actor = h.users.find(u => u.id === log.actor_id)
                  return (
                    <div key={log.id} className="agenda-item">
                      <div className="agenda-primary">
                        <button type="button" className="name" onClick={() => h.setSelectedChange(log)}>
                          {log.action}
                        </button>
                        <p>
                          {shift?.title || log.shift_id} · {formatDateVn(log.timestamp.slice(0, 10))}
                        </p>
                      </div>
                      <div className="agenda-action">
                        <span className="badge">{actor?.full_name || log.actor_id}</span>
                      </div>
                      <div className="agenda-tags hint">{log.source.replaceAll('_', ' ')}</div>
                    </div>
                  )
                })}
              </div>

              <V40Pager
                page={h.journal.page}
                pageSize={h.journal.pageSize}
                total={h.journal.total}
                onPageChange={h.journal.setPage}
                onPageSizeChange={h.journal.setPageSize}
                language={language}
              />
            </>
          )}
        </div>
      )}

      {/* Batch Detail Modal */}
      {h.selectedBatch && (
        <V40Dialog
          open={Boolean(h.selectedBatch)}
          onOpenChange={open => {
            if (!open) {
              h.setSelectedBatch(null)
              h.setBatchRowsOpen(false)
            }
          }}
          variant="working"
          title={`${language === 'vi' ? 'Chi tiết lô' : 'Batch'} ${h.selectedBatch.id.slice(0, 8)}`}
          subtitle={h.selectedBatch.source_name}
          footer={
            <>
              {onViewBatchShifts && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const batchId = h.selectedBatch!.id
                    h.setSelectedBatch(null)
                    onViewBatchShifts(batchId)
                  }}
                >
                  {language === 'vi' ? 'Xem ca đã nhập' : 'View imported shifts'}
                </button>
              )}
              <button
                type="button"
                className="btn"
                onClick={() => h.setBatchRowsOpen(v => !v)}
              >
                {h.batchRowsOpen
                  ? language === 'vi'
                    ? 'Ẩn danh sách dòng'
                    : 'Hide rows'
                  : language === 'vi'
                    ? `Xem các dòng (${h.batchRows.length})`
                    : `View rows (${h.batchRows.length})`}
              </button>
              {h.selectedBatch.source === 'excel' && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void h.downloadBatchSource(h.selectedBatch!)}
                >
                  <V40IconDownload />
                  {language === 'vi' ? 'Tải tệp nguồn' : 'Download source'}
                </button>
              )}
              <button type="button" className="btn primary" onClick={() => h.setSelectedBatch(null)}>
                {t('close')}
              </button>
            </>
          }
        >
          <dl className="facts">
            <div>
              <dt>{t('date')}</dt>
              <dd>{new Date(h.selectedBatch.created_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</dd>
            </div>
            <div>
              <dt>{t('source')}</dt>
              <dd>{h.selectedBatch.source === 'google_sheets' ? t('importGoogleSheets') : t('importExcel')}</dd>
            </div>
            <div>
              <dt>{t('status')}</dt>
              <dd>{h.batchStatusLabel(h.selectedBatch.status)}</dd>
            </div>
            <div>
              <dt>{t('totalRows')}</dt>
              <dd>{h.selectedBatch.total_rows}</dd>
            </div>
            <div>
              <dt>{t('validRows')}</dt>
              <dd>{h.selectedBatch.valid_rows}</dd>
            </div>
            <div>
              <dt>{t('invalidRows')}</dt>
              <dd>{h.selectedBatch.invalid_rows}</dd>
            </div>
            <div>
              <dt>{t('warningRows')}</dt>
              <dd>{h.selectedBatch.warning_rows}</dd>
            </div>
            <div>
              <dt>{t('importedResult')}</dt>
              <dd>{h.selectedBatch.imported_rows ?? '—'}</dd>
            </div>
          </dl>

          {h.batchRowsLoading && <p className="hint">{t('loading')}</p>}

          {h.batchRowsOpen && !h.batchRowsLoading && (
            h.batchRows.length === 0 ? (
              <V40Empty title={language === 'vi' ? 'Không có chi tiết dòng cho lô này' : 'No row details'} />
            ) : (
              <div className="tablebox">
                <table className="data">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>{t('date')}</th>
                      <th>{t('brand')}</th>
                      <th>{t('status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {h.batchRows.map(row => (
                      <tr key={row.id}>
                        <td>{row.source_row_number}</td>
                        <td>{row.normalized_values.date}</td>
                        <td>{row.normalized_values.brand_name}</td>
                        <td>
                          <span className={`badge ${row.status === 'imported' ? 'done' : row.status === 'retryable' ? 'short' : 'error'}`}>
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </V40Dialog>
      )}

      {/* Change Log Detail Modal */}
      {h.selectedChange && (
        <V40Dialog
          open={Boolean(h.selectedChange)}
          onOpenChange={open => !open && h.setSelectedChange(null)}
          title={h.selectedChange.action}
          subtitle={new Date(h.selectedChange.timestamp).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
          footer={
            <button type="button" className="btn primary" onClick={() => h.setSelectedChange(null)}>
              {t('close')}
            </button>
          }
        >
          <dl className="facts">
            <div>
              <dt>{t('actor')}</dt>
              <dd>{h.users.find(u => u.id === h.selectedChange!.actor_id)?.full_name || h.selectedChange.actor_id}</dd>
            </div>
            <div>
              <dt>{t('source')}</dt>
              <dd>{h.selectedChange.source}</dd>
            </div>
            <div>
              <dt>{t('before')}</dt>
              <dd>{h.selectedChange.before ? JSON.stringify(h.selectedChange.before) : '—'}</dd>
            </div>
            <div>
              <dt>{t('after')}</dt>
              <dd>{h.selectedChange.after ? JSON.stringify(h.selectedChange.after) : '—'}</dd>
            </div>
          </dl>
        </V40Dialog>
      )}
    </div>
  )
}
