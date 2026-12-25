'use client'

import * as React from 'react'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { downloadExcelTemplate, downloadScheduleImportErrors, normalizeLookup, type AgencyCode } from '@/lib/utils/excelUtils'
import { executionSourceDisplayLabel, executionSourceForAgency } from '@/lib/utils/executionSource'
import { operationalImportFields, type OperationalImportField } from '@/lib/utils/scheduleImportColumnMapping'
import type { SupplementalShiftFieldType } from '@/lib/types/database.types'
import { previewStaffingFields, previewStaffingNameFields } from '@/lib/utils/scheduleImportPreview'
import { type DraftField } from '@/lib/utils/scheduleImportDraft'
import { isNotImportedResultRow, persistedImportCount } from '@/lib/utils/scheduleImportUx'
import { computeShiftStaffingMetrics } from '@/lib/utils/staffingSemantics'
import { hasExactScheduleImportIdentity } from '@/lib/utils/scheduleImportRecovery'
import { LifecycleActionDialog } from '@/components/ui/lifecycle-action-dialog'
import { V40IconClose, V40IconPlus, V40IconRefresh, V40IconUpload } from '@/components/v40/V40Icons'
import {
  getImportStatusLabel,
  previewStatusForRow,
  useScheduleImport,
  type ImportPreviewFilter,
} from '@/lib/calendar/useScheduleImport'
import { V40Dialog, V40IconDownload, V40Notice, V40Pager } from './V40CalendarPrimitives'

export function ScheduleImportStaffingInput({
  field,
  rowNumber,
  value,
  onChange,
  onKeyDown,
}: {
  field: (typeof previewStaffingFields)[number]
  rowNumber?: number
  value: number | string
  onChange: (value: string) => void
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void
}) {
  return (
    <input
      className="v40-import-input"
      style={{ width: 68 }}
      data-testid={`schedule-preview-${field}`}
      aria-label={`${rowNumber === undefined ? '' : `Row ${rowNumber} `}${field.replaceAll('_', ' ')}`}
      min="0"
      onChange={e => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      step="1"
      type="number"
      value={value}
    />
  )
}

export function V40ScheduleImportTab({
  onImported,
  onSwitchTab,
  onOpenCalendarDate,
}: {
  onImported?: () => void
  onSwitchTab?: (tab: string) => void
  onOpenCalendarDate?: (date: string, shiftId?: string) => void
}) {
  const imp = useScheduleImport({ onImported })
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const completedRef = React.useRef<HTMLDivElement>(null)

  const [bulkExec, setBulkExec] = React.useState('')
  const [bulkAgency, setBulkAgency] = React.useState('')
  const [bulkBrand, setBulkBrand] = React.useState('')
  const [bulkPlatform, setBulkPlatform] = React.useState('')
  const [bulkStudio, setBulkStudio] = React.useState('')
  const [newColumnName, setNewColumnName] = React.useState('')

  React.useEffect(() => {
    if (imp.completedImport) completedRef.current?.focus()
  }, [imp.completedImport])

  if (imp.userLoading || !imp.currentUser) {
    return (
      <div className="panel" style={{ padding: 24, textAlign: 'center' }} data-route-readiness="pending">
        {imp.t('loading')}
      </div>
    )
  }

  if (!hasPermission(imp.currentUser, 'shifts.import')) {
    return (
      <div className="panel" style={{ padding: 24 }} data-route-readiness="ready" data-testid="import-permission-denied">
        <V40Notice tone="warning">{imp.t('permissionDenied')}</V40Notice>
      </div>
    )
  }

  const { t, translate, language } = imp

  return (
    <div className="stack section-space" data-route-readiness="ready">
      <div className="panel">
        <div className="subhead">
          <div>
            <h2>{t('importSchedule')}</h2>
            <p className="hint">
              {language === 'vi'
                ? 'Chọn nguồn, kiểm tra từng dòng và xác nhận các dòng hợp lệ.'
                : 'Choose a source, validate rows, and confirm valid shifts.'}
            </p>
          </div>
          <button type="button" className="btn small" onClick={downloadExcelTemplate}>
            <V40IconDownload />
            {t('downloadTemplate')}
          </button>
        </div>

        <div className="form-block">
          {/* 3-Step V40 Progress Badges */}
          <div className="row wrap inline">
            <span className={`badge ${imp.wizardStep === 1 ? 'planned' : 'done'}`}>
              1. {language === 'vi' ? 'Chọn nguồn' : 'Select source'}
            </span>
            <span className={`badge ${imp.wizardStep === 2 ? 'planned' : imp.wizardStep === 3 ? 'done' : ''}`}>
              2. {language === 'vi' ? 'Kiểm tra dòng' : 'Review rows'}
            </span>
            <span className={`badge ${imp.wizardStep === 3 ? 'planned' : ''}`}>
              3. {language === 'vi' ? 'Kết quả' : 'Result'}
            </span>
          </div>

          {imp.busy && (
            <p className="hint" style={{ color: '#1d4ed8', fontWeight: 600 }} role="status" aria-live="polite" data-testid="schedule-import-processing">
              {t('importProcessing')}
            </p>
          )}
          {imp.masterGate.message && (
            <V40Notice tone="warning" testId="schedule-import-master-error">
              {translate(imp.masterGate.message)}
            </V40Notice>
          )}

          {/* Step 1: Choose Source */}
          {imp.wizardStep === 1 && (
            <div className="stack">
              <div className="group" role="group" aria-label={language === 'vi' ? 'Nguồn lịch' : 'Import source'}>
                <button
                  type="button"
                  aria-pressed={imp.sourceKind === 'excel'}
                  onClick={() => imp.setSourceKind('excel')}
                >
                  {t('importExcel')}
                </button>
                <button
                  type="button"
                  aria-pressed={imp.sourceKind === 'google_sheets'}
                  onClick={() => imp.setSourceKind('google_sheets')}
                >
                  {t('importGoogleSheets')}
                </button>
              </div>

              {imp.sourceKind === 'excel' ? (
                <div className="attach-target">
                  <V40IconUpload />
                  <b>{t('importFormatExcel')}</b>
                  <span className="hint">{t('importDateTimeHelp')}</span>
                  <div className="row wrap inline">
                    <button
                      type="button"
                      className="btn primary"
                      disabled={imp.busy || !imp.masterGate.allowed}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <V40IconUpload />
                      {t('importExcel')}
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls"
                      aria-label={t('importFormatExcel')}
                      className="sr-only"
                      onChange={e => {
                        void imp.handleFile(e.target.files?.[0])
                        e.target.value = ''
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="form-grid">
                  <label className="field full">
                    {t('importFormatGoogle')}
                    <input
                      type="url"
                      aria-label={t('importFormatGoogle')}
                      placeholder="https://docs.google.com/spreadsheets/d/…"
                      value={imp.googleUrl}
                      onChange={e => imp.setGoogleUrl(e.target.value)}
                    />
                    <small className="hint">{t('googleSheetsHelp')}</small>
                  </label>
                  <div className="full">
                    <button
                      type="button"
                      className="btn primary"
                      disabled={imp.busy || !imp.masterGate.allowed || !imp.googleUrl}
                      onClick={() => void imp.handleGoogle()}
                    >
                      {t('importGoogleSheets')}
                    </button>
                  </div>
                </div>
              )}

              <div className="form-grid">
                <label className="field">
                  {language === 'vi' ? 'Gán Agency mặc định' : 'Default Agency'}
                  <select
                    aria-label={language === 'vi' ? 'Gán Agency mặc định' : 'Default Agency'}
                    value={imp.batchAgency ?? ''}
                    onChange={e => imp.setBatchAgency((e.target.value as AgencyCode) || null)}
                  >
                    <option value="">{language === 'vi' ? 'Để trống · nội bộ ADA' : 'None (Internal ADA)'}</option>
                    <option value="ada">ADA</option>
                    <option value="snap">SNAP</option>
                    <option value="live_ai">Live AI</option>
                  </select>
                </label>
              </div>
            </div>
          )}

          {/* Step 2: Review & Edit Rows */}
          {imp.wizardStep === 2 && imp.result && imp.mappedResult && imp.mappedPreviewCounts && (
            <div className="stack">
              <div className="row wrap inline" style={{ justifyContent: 'space-between' }}>
                <h3 style={{ fontSize: 16, fontWeight: 700 }}>{imp.source?.name}</h3>
                <span className="hint" data-testid="schedule-import-preview-state">
                  {t('batchPreviewState')}
                </span>
              </div>

              {/* 4 V40 Summary Counters */}
              <div className="summary-counters" data-testid="schedule-import-summary">
                <div>
                  <span>{t('totalRows')}</span>
                  <strong>{imp.mappedPreviewCounts.total}</strong>
                </div>
                <div>
                  <span>{t('readyToImport')}</span>
                  <strong>{imp.mappedPreviewCounts.ready}</strong>
                </div>
                <div className="error">
                  <span>{t('importValidationFailed')}</span>
                  <strong>{imp.mappedPreviewCounts.invalid}</strong>
                </div>
                <div className="short">
                  <span>{t('importWarning')}</span>
                  <strong>{imp.mappedPreviewCounts.warning}</strong>
                </div>
              </div>

              {/* Status Filter Group */}
              <div className="row wrap inline" style={{ justifyContent: 'space-between' }}>
                <div className="group" role="group" aria-label={t('importOutcomeRows')}>
                  {(['all', 'ready', 'warning', 'invalid', 'duplicate', 'retryable'] as const).map(filter => (
                    <button
                      key={filter}
                      type="button"
                      aria-pressed={imp.previewFilter === filter}
                      onClick={() => imp.setPreviewFilter(filter as ImportPreviewFilter)}
                    >
                      {filter === 'all'
                        ? t('importStatusAll')
                        : filter === 'ready'
                          ? t('importStatusReady')
                          : filter === 'warning'
                            ? t('importStatusWarning')
                            : filter === 'invalid'
                              ? t('importStatusInvalid')
                              : filter === 'duplicate'
                                ? t('importStatusDuplicate')
                                : t('importStatusRetryable')}{' '}
                      ({filter === 'all' ? imp.mappedPreviewCounts!.total : imp.mappedPreviewCounts![filter]})
                    </button>
                  ))}
                </div>

                <div className="row wrap inline">
                  <label className="field" style={{ minWidth: 200 }}>
                    <input
                      type="text"
                      aria-label={t('importSearchRows')}
                      placeholder={t('importSearchRows')}
                      value={imp.previewSearch}
                      onChange={e => imp.setPreviewSearch(e.target.value)}
                    />
                  </label>
                  <button type="button" className="btn small" onClick={imp.addPreviewRow}>
                    <V40IconPlus />
                    {t('addImportRow')}
                  </button>
                  <button type="button" className="btn small" onClick={() => imp.setAddColumnModalOpen(true)}>
                    <V40IconPlus />
                    {language === 'vi' ? 'Thêm cột' : 'Add column'}
                  </button>
                  {(imp.result.errors.length > 0 || imp.result.warnings.length > 0) && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => downloadScheduleImportErrors(imp.result!, translate)}
                    >
                      <V40IconDownload />
                      {language === 'vi' ? 'Tải lỗi import' : 'Download errors'}
                    </button>
                  )}
                </div>
              </div>

              {/* Column Filters Strip */}
              <div className="row wrap inline" data-testid="schedule-import-column-filters">
                <input
                  type="text"
                  className="v40-import-input"
                  style={{ width: 120 }}
                  placeholder="YYYY-MM-DD..."
                  value={imp.filterDate}
                  onChange={e => imp.setFilterDate(e.target.value)}
                />
                <select aria-label="Filter Brand" className="control" value={imp.filterBrand} onChange={e => imp.setFilterBrand(e.target.value)}>
                  <option value="all">{language === 'vi' ? 'Tất cả Brand' : 'All Brands'}</option>
                  {imp.uniquePreviewBrands.map(b => <option key={b} value={b}>{b}</option>)}
                </select>
                <select aria-label="Filter Platform" className="control" value={imp.filterPlatform} onChange={e => imp.setFilterPlatform(e.target.value)}>
                  <option value="all">{language === 'vi' ? 'Tất cả Platform' : 'All Platforms'}</option>
                  {imp.uniquePreviewPlatforms.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
                <select aria-label="Filter Studio" className="control" value={imp.filterStudio} onChange={e => imp.setFilterStudio(e.target.value)}>
                  <option value="all">{language === 'vi' ? 'Tất cả Studio' : 'All Studios'}</option>
                  {imp.uniquePreviewStudios.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
                <select aria-label="Filter Agency" className="control" value={imp.filterAgency} onChange={e => imp.setFilterAgency(e.target.value)}>
                  <option value="all">{language === 'vi' ? 'Tất cả Agency' : 'All Agencies'}</option>
                  <option value="ada">ADA</option>
                  <option value="snap">SNAP</option>
                  <option value="live_ai">Live AI</option>
                  <option value="none">{language === 'vi' ? 'Không có Agency' : 'No Agency'}</option>
                </select>
                {imp.uniquePreviewCampaigns.length > 0 && (
                  <select aria-label="Filter Campaign" className="control" value={imp.filterCampaign} onChange={e => imp.setFilterCampaign(e.target.value)}>
                    <option value="all">{language === 'vi' ? 'Tất cả Chiến dịch' : 'All Campaigns'}</option>
                    {imp.uniquePreviewCampaigns.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                )}
                <select
                  aria-label="Filter Validation"
                  className="control"
                  value={imp.filterValidation}
                  onChange={e => imp.setFilterValidation(e.target.value as typeof imp.filterValidation)}
                >
                  <option value="all">{language === 'vi' ? 'Tất cả tính hợp lệ' : 'All Validation'}</option>
                  <option value="valid">{language === 'vi' ? 'Hợp lệ' : 'Valid'}</option>
                  <option value="has_errors">{language === 'vi' ? 'Có lỗi' : 'Has Errors'}</option>
                  <option value="has_warnings">{language === 'vi' ? 'Có cảnh báo' : 'Has Warnings'}</option>
                </select>
                <button type="button" className="btn small" onClick={imp.resetColumnFilters}>
                  {language === 'vi' ? 'Xóa lọc' : 'Reset'}
                </button>
                {imp.undoStack.length > 0 && (
                  <button
                    type="button"
                    className="btn small warn"
                    data-testid="schedule-import-undo-button"
                    onClick={imp.undoLastDelete}
                  >
                    <V40IconRefresh />
                    {language === 'vi' ? `Hoàn tác (${imp.undoStack.length})` : `Undo (${imp.undoStack.length})`}
                  </button>
                )}
              </div>

              {/* Bulk Selection Strip */}
              {imp.selectedRowNumbers.size > 0 && (
                <div className="bulk-strip" data-testid="schedule-import-bulk-bar">
                  <strong data-testid="schedule-import-selection-scope">
                    {imp.selectionAllDraft
                      ? `${language === 'vi' ? 'Đã chọn toàn bộ nháp' : 'All draft selected'} (${imp.selectedRowNumbers.size})`
                      : imp.selectionAllFiltered
                        ? `${language === 'vi' ? 'Đã chọn đang lọc' : 'Filtered selected'} (${imp.selectedRowNumbers.size})`
                        : `${imp.selectedRowNumbers.size} ${language === 'vi' ? 'dòng đã chọn' : 'rows selected'}`}
                  </strong>
                  <button
                    type="button"
                    className="btn small"
                    data-testid="schedule-import-open-bulk-modal"
                    onClick={() => {
                      setBulkExec('')
                      setBulkAgency('')
                      setBulkBrand('')
                      setBulkPlatform('')
                      setBulkStudio('')
                      imp.setBulkModalOpen(true)
                    }}
                  >
                    {language === 'vi' ? 'Sửa hàng loạt' : 'Bulk Edit'}
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    data-testid="schedule-import-select-all-filtered"
                    onClick={() => imp.setSelectedRowNumbers(new Set(imp.visibleRowNumbers))}
                  >
                    {language === 'vi' ? 'Chọn dòng đang lọc' : 'Select filtered'}
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    data-testid="schedule-import-select-all-draft"
                    onClick={() => imp.setSelectedRowNumbers(new Set(imp.draftRowNumbers))}
                  >
                    {language === 'vi' ? 'Chọn toàn bộ nháp' : 'Select all draft'}
                  </button>
                  <button
                    type="button"
                    className="btn small danger-button"
                    data-testid="schedule-import-bulk-delete"
                    onClick={() => imp.setBulkDeleteConfirmOpen(true)}
                  >
                    {language === 'vi' ? `Xóa ${imp.selectedRowNumbers.size} dòng` : `Delete ${imp.selectedRowNumbers.size}`}
                  </button>
                  <button type="button" className="btn small" onClick={() => imp.setSelectedRowNumbers(new Set())}>
                    {language === 'vi' ? 'Bỏ chọn' : 'Clear'}
                  </button>
                </div>
              )}

              {/* Custom Column Mapping Panel */}
              {imp.customColumnNames.length > 0 && (
                <div className="panel" style={{ padding: 12 }} data-testid="schedule-import-column-mapping">
                  <b style={{ fontSize: 13 }}>{language === 'vi' ? 'Ánh xạ cột Excel' : 'Excel column mapping'}</b>
                  <div className="stack" style={{ marginTop: 8 }}>
                    {imp.customColumnNames.map(name => {
                      const mapping = imp.columnMappings[name] ?? { destination: 'source_only' as const }
                      const sample = imp.result?.rows.map(p => p.row.custom_fields?.[name]).find(v => Boolean(v?.trim())) || '—'
                      return (
                        <div key={name} className="row wrap inline" style={{ justifyContent: 'space-between', padding: 6, border: '1px solid #e2e8f0', borderRadius: 6 }}>
                          <span style={{ fontWeight: 650, fontSize: 12.5 }}>{name}</span>
                          <select
                            aria-label={`${name} destination type`}
                            className="control"
                            disabled={resolveSystemPermission(imp.currentUser) !== 'admin'}
                            value={mapping.destination}
                            onChange={e => {
                              const destination = e.target.value
                              imp.setColumnMappings(cur => ({
                                ...cur,
                                [name]:
                                  destination === 'supplemental'
                                    ? { destination: 'supplemental', type: 'text' }
                                    : destination === 'operational'
                                      ? { destination: 'operational', field: 'title' }
                                      : { destination: 'source_only' },
                              }))
                            }}
                          >
                            <option value="source_only">{language === 'vi' ? 'Chỉ lưu nguồn' : 'Source Only'}</option>
                            <option value="supplemental">{language === 'vi' ? 'Trường bổ sung của ca' : 'Supplemental Shift Field'}</option>
                            <option value="operational">{language === 'vi' ? 'Trường vận hành' : 'Operational Field'}</option>
                          </select>
                          {mapping.destination === 'supplemental' && (
                            <select
                              aria-label={`${name} data type`}
                              className="control"
                              value={mapping.type}
                              onChange={e =>
                                imp.setColumnMappings(cur => ({
                                  ...cur,
                                  [name]: { destination: 'supplemental', type: e.target.value as SupplementalShiftFieldType },
                                }))
                              }
                            >
                              <option value="text">Text</option>
                              <option value="number">Number</option>
                              <option value="boolean">Boolean</option>
                              <option value="date">Date</option>
                              <option value="time">Time</option>
                            </select>
                          )}
                          {mapping.destination === 'operational' && (
                            <select
                              aria-label={`${name} operational field`}
                              className="control"
                              value={mapping.field}
                              onChange={e =>
                                imp.setColumnMappings(cur => ({
                                  ...cur,
                                  [name]: { destination: 'operational', field: e.target.value as OperationalImportField },
                                }))
                              }
                            >
                              {operationalImportFields.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                            </select>
                          )}
                          <span className="hint">{language === 'vi' ? 'Mẫu: ' : 'Sample: '}{sample}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Empty Filtered Rows Notice */}
              {imp.visiblePreviews.length === 0 && (
                <p className="hint" role="status">
                  {imp.mappedResult.rows.length === 0 ? t('importNoRows') : t('importNoMatchingRows')}
                </p>
              )}

              {/* Desktop / Tablet Editable Import Preview Table */}
              <div className="v40-import-tablebox only-desktop-block">
                <table style={{ minWidth: 1680 }}>
                  <thead>
                    <tr>
                      <th>
                        <label className="selection">
                          <input
                            type="checkbox"
                            checked={imp.paginatedPreviews.length > 0 && imp.paginatedPreviews.every(p => imp.selectedRowNumbers.has(p.row.row_number))}
                            onChange={e => {
                              imp.setSelectedRowNumbers(prev => {
                                const next = new Set(prev)
                                imp.paginatedPreviews.forEach(p =>
                                  e.target.checked ? next.add(p.row.row_number) : next.delete(p.row.row_number),
                                )
                                return next
                              })
                            }}
                            aria-label={language === 'vi' ? 'Chọn tất cả dòng trên trang' : 'Select all on page'}
                          />
                          <span>{t('importSourceRow')}</span>
                        </label>
                      </th>
                      <th>{t('date')}</th>
                      <th>{t('time')}</th>
                      <th>{t('brand')}</th>
                      <th>{t('platform')}</th>
                      <th>{language === 'vi' ? 'Nguồn thực hiện' : 'Execution Source'}</th>
                      <th>Agency</th>
                      <th>{t('campaign')}</th>
                      <th>{t('shiftTitle')}</th>
                      <th>{t('studio')}</th>
                      <th>{t('importHostNames')}</th>
                      <th>{t('importAssistantNames')}</th>
                      <th>{t('importTechnicalNames')}</th>
                      <th>{t('requiredHostCount')}</th>
                      <th>{t('requiredSupportCount')}</th>
                      <th>{t('requiredTechnicalCount')}</th>
                      <th>{language === 'vi' ? 'Khung giờ' : 'Segments'}</th>
                      {imp.customColumnNames.map(name => (
                        <th key={name}>
                          <div className="row" style={{ gap: 4 }}>
                            <input
                              type="text"
                              className="v40-import-input"
                              style={{ width: 120 }}
                              aria-label={language === 'vi' ? `Đổi tên cột ${name}` : `Rename ${name}`}
                              value={imp.customHeaderDrafts[name] ?? name}
                              onChange={e => imp.setCustomHeaderDrafts(cur => ({ ...cur, [name]: e.target.value }))}
                              onBlur={e => imp.renameCustomColumn(name, e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn icon small"
                              aria-label={`Remove ${name}`}
                              onClick={() => imp.removeCustomColumn(name)}
                            >
                              <V40IconClose />
                            </button>
                          </div>
                        </th>
                      ))}
                      <th>{t('status')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {imp.paginatedPreviews.map(preview => {
                      const rowNumber = preview.row.row_number
                      const rowStatus = previewStatusForRow(preview)
                      const editing = imp.draftRows[rowNumber]
                      const val = (field: DraftField) => imp.draftChangeFieldValue(rowNumber, preview.row, field)
                      const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          imp.commitRow(rowNumber)
                        } else if (e.key === 'Escape') {
                          e.preventDefault()
                          imp.cancelRow(rowNumber)
                        }
                      }
                      const segs = preview.row.staffing_segments ?? []
                      const candidate = preview.shift ?? preview.duplicateCandidate
                      const matched = candidate
                        ? imp.existingShifts.find(s => !s.deleted_at && !s.archived_at && hasExactScheduleImportIdentity(s, candidate))
                        : undefined
                      const metrics = candidate
                        ? computeShiftStaffingMetrics({
                            ...candidate,
                            staffing_segments: segs.length > 0 ? segs : candidate.staffing_segments,
                          })
                        : null

                      return (
                        <tr key={rowNumber} data-status={rowStatus} style={editing ? { background: '#fffbeb' } : undefined}>
                          <td>
                            <div className="row" style={{ gap: 6 }}>
                              <input
                                type="checkbox"
                                checked={imp.selectedRowNumbers.has(rowNumber)}
                                onChange={e => {
                                  imp.setSelectedRowNumbers(prev => {
                                    const next = new Set(prev)
                                    if (e.target.checked) next.add(rowNumber)
                                    else next.delete(rowNumber)
                                    return next
                                  })
                                }}
                                aria-label={`Select row ${rowNumber}`}
                              />
                              <span>{rowNumber}</span>
                              <button
                                type="button"
                                className="btn small danger-button"
                                aria-label={`Delete row ${rowNumber}`}
                                onClick={() => imp.setDeleteConfirmRowNumber(rowNumber)}
                              >
                                ×
                              </button>
                            </div>
                          </td>
                          <td>
                            <input
                              type="text"
                              className="v40-import-input"
                              style={{ width: 112 }}
                              aria-label={`Row ${rowNumber} date`}
                              value={val('date')}
                              onChange={e => imp.draftChange(rowNumber, 'date', e.target.value)}
                              onKeyDown={onKey}
                            />
                          </td>
                          <td>
                            <div className="row" style={{ gap: 4 }}>
                              <input
                                type="text"
                                className="v40-import-input"
                                style={{ width: 72 }}
                                aria-label={`Row ${rowNumber} start time`}
                                value={val('start_time')}
                                onChange={e => imp.draftChange(rowNumber, 'start_time', e.target.value)}
                                onKeyDown={onKey}
                              />
                              <input
                                type="text"
                                className="v40-import-input"
                                style={{ width: 72 }}
                                aria-label={`Row ${rowNumber} end time`}
                                value={val('end_time')}
                                onChange={e => imp.draftChange(rowNumber, 'end_time', e.target.value)}
                                onKeyDown={onKey}
                              />
                            </div>
                          </td>
                          <td>
                            <PreviewEntitySelect
                              ariaLabel={`Row ${rowNumber} brand`}
                              value={val('brand_name')}
                              options={imp.brands}
                              onChange={v => imp.draftChange(rowNumber, 'brand_name', v)}
                            />
                          </td>
                          <td>
                            <PreviewEntitySelect
                              ariaLabel={`Row ${rowNumber} platform`}
                              value={val('platform_name')}
                              options={imp.platforms}
                              onChange={v => imp.draftChange(rowNumber, 'platform_name', v)}
                            />
                          </td>
                          <td>
                            <select
                              aria-label={`Row ${rowNumber} execution source`}
                              className="v40-import-input"
                              value={val('execution_source')}
                              onChange={e => imp.draftChange(rowNumber, 'execution_source', e.target.value)}
                            >
                              <option value="">—</option>
                              <option value="internal">{language === 'vi' ? 'Nội bộ' : 'Internal'}</option>
                              <option value="agency">{language === 'vi' ? 'Bên ngoài' : 'External'}</option>
                            </select>
                          </td>
                          <td>
                            <select
                              aria-label={`Row ${rowNumber} Agency`}
                              className="v40-import-input"
                              value={val('agency_code')}
                              onChange={e => {
                                imp.draftChange(rowNumber, 'agency_code', e.target.value)
                                if (e.target.value) {
                                  imp.draftChange(
                                    rowNumber,
                                    'execution_source',
                                    executionSourceForAgency(e.target.value as AgencyCode) ?? '',
                                  )
                                }
                              }}
                            >
                              <option value="">—</option>
                              <option value="ada">ADA</option>
                              <option value="snap">SNAP</option>
                              <option value="live_ai">Live AI</option>
                            </select>
                          </td>
                          <td>
                            <PreviewEntitySelect
                              ariaLabel={`Row ${rowNumber} campaign`}
                              value={val('campaign_name')}
                              options={imp.campaigns}
                              optional
                              onChange={v => imp.draftChange(rowNumber, 'campaign_name', v)}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              className="v40-import-input"
                              style={{ width: 150 }}
                              aria-label={`Row ${rowNumber} title`}
                              value={val('title')}
                              onChange={e => imp.draftChange(rowNumber, 'title', e.target.value)}
                              onKeyDown={onKey}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              className="v40-import-input"
                              style={{ width: 110 }}
                              aria-label={`Row ${rowNumber} studio`}
                              value={val('studio')}
                              onChange={e => imp.draftChange(rowNumber, 'studio', e.target.value)}
                              onKeyDown={onKey}
                            />
                          </td>
                          {previewStaffingNameFields.map(field => (
                            <td key={field}>
                              <input
                                type="text"
                                className="v40-import-input"
                                style={{ width: 120 }}
                                data-testid={`schedule-preview-${field}`}
                                aria-label={`Row ${rowNumber} ${field.replaceAll('_', ' ')}`}
                                value={val(field)}
                                onChange={e => imp.draftChange(rowNumber, field, e.target.value)}
                                onKeyDown={onKey}
                              />
                            </td>
                          ))}
                          {previewStaffingFields.map(field => (
                            <td key={field}>
                              <ScheduleImportStaffingInput
                                field={field}
                                rowNumber={rowNumber}
                                value={val(field)}
                                onChange={v => imp.draftChange(rowNumber, field, v)}
                                onKeyDown={onKey}
                              />
                            </td>
                          ))}
                          <td data-testid="schedule-preview-segments">
                            {segs.length > 0 ? (
                              <span className="badge planned">
                                {segs.length} khung{metrics ? ` · ${metrics.totals.required_staff_hours}h` : ''}
                              </span>
                            ) : (
                              <span className="hint">{matched ? 'Trùng' : 'Ca đơn'}</span>
                            )}
                          </td>
                          {imp.customColumnNames.map(name => (
                            <td key={name}>
                              <input
                                type="text"
                                className="v40-import-input"
                                style={{ width: 120 }}
                                aria-label={`Row ${rowNumber} ${name}`}
                                value={val(`custom:${name}` as DraftField)}
                                onChange={e => imp.draftChange(rowNumber, `custom:${name}` as DraftField, e.target.value)}
                                onKeyDown={onKey}
                              />
                            </td>
                          ))}
                          <td>
                            {editing ? (
                              <div className="row" style={{ gap: 4 }}>
                                <button type="button" className="btn primary small" aria-label="Confirm edit" onClick={() => imp.commitRow(rowNumber)}>
                                  ✓
                                </button>
                                <button type="button" className="btn small" aria-label="Cancel edit" onClick={() => imp.cancelRow(rowNumber)}>
                                  ✕
                                </button>
                              </div>
                            ) : (
                              <span
                                className={`badge ${
                                  rowStatus === 'invalid' ? 'error' : rowStatus === 'warning' ? 'short' : rowStatus === 'ready' ? 'done' : ''
                                }`}
                              >
                                {getImportStatusLabel(rowStatus, t)}
                              </span>
                            )}
                            {rowStatus === 'duplicate' && <div className="hint">{t('duplicatePreserved')}</div>}
                            {preview.row.errors.map(msg => (
                              <div key={msg} style={{ color: '#b91c1c', fontSize: 12 }}>{translate(msg)}</div>
                            ))}
                            {preview.row.warnings.map(msg => (
                              <div key={msg} style={{ color: '#92400e', fontSize: 12 }}>{translate(msg)}</div>
                            ))}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Import Cards */}
              <div className="agenda rows only-mobile-block" data-testid="schedule-import-mobile-rows">
                {imp.paginatedPreviews.map(preview => {
                  const rowNum = preview.row.row_number
                  const status = previewStatusForRow(preview)
                  return (
                    <div key={rowNum} className="agenda-item">
                      <div className="agenda-primary">
                        <b>
                          #{rowNum} · {preview.row.date} · {preview.row.start_time}–{preview.row.end_time}
                        </b>
                        <p>
                          {preview.row.brand_name} · {preview.row.platform_name}
                          {preview.row.title ? ` · ${preview.row.title}` : ''}
                        </p>
                        {preview.row.errors.map(m => (
                          <p key={m} style={{ color: '#b91c1c' }}>{translate(m)}</p>
                        ))}
                        {preview.row.warnings.map(m => (
                          <p key={m} style={{ color: '#92400e' }}>{translate(m)}</p>
                        ))}
                      </div>
                      <div className="agenda-action">
                        <span className={`badge ${status === 'invalid' ? 'error' : status === 'warning' ? 'short' : 'done'}`}>
                          {getImportStatusLabel(status, t)}
                        </span>
                        <button
                          type="button"
                          className="btn small danger-button"
                          aria-label={`Delete mobile row ${rowNum}`}
                          onClick={() => imp.setDeleteConfirmRowNumber(rowNum)}
                        >
                          {language === 'vi' ? 'Xóa' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>

              <V40Pager
                page={imp.previewPage}
                pageSize={imp.previewPageSize}
                total={imp.visiblePreviews.length}
                onPageChange={imp.setPreviewPage}
                onPageSizeChange={size => imp.setPreviewPageSize(size as 10 | 20 | 50 | 100)}
                language={language}
              />

              <p className="hint" data-testid="schedule-import-confirm-summary">
                {t('confirmImportSummary', { ready: imp.importableCount, attention: imp.previewAttention })}
              </p>

              {imp.source?.type === 'excel' && imp.sourceFileStatus !== 'not_required' && (
                <div className="row wrap inline" role="status">
                  <span className={`badge ${imp.sourceFileStatus === 'saved' ? 'done' : 'short'}`}>
                    {imp.sourceFileStatus === 'saved'
                      ? t('importSourceSaved')
                      : imp.sourceFileStatus === 'saving'
                        ? t('importSourceSaving')
                        : t('importSourceRequired')}
                  </span>
                  {imp.sourceFileStatus === 'failed' && (
                    <button
                      type="button"
                      className="btn small"
                      disabled={imp.busy}
                      onClick={() => void imp.retryOriginalScheduleSource()}
                    >
                      {t('importSourceRetry')}
                    </button>
                  )}
                </div>
              )}

              {imp.busy && imp.importProgress && imp.importProgress.total > 0 && (
                <V40Notice testId="schedule-import-progress">
                  {language === 'vi'
                    ? `Đang ghi và đối soát DB: ${imp.importProgress.processed}/${imp.importProgress.total} dòng...`
                    : `Persisting ${imp.importProgress.processed}/${imp.importProgress.total}...`}
                </V40Notice>
              )}

              <div className="row wrap inline">
                <button type="button" className="btn" onClick={() => imp.setCancelOpen(true)}>
                  {t('cancel')}
                </button>
                <button
                  type="button"
                  className="btn primary"
                  aria-label={t('confirmImport')}
                  disabled={
                    imp.busy ||
                    imp.hasPendingDrafts ||
                    imp.hasAgencySourceConflict ||
                    imp.importableCount === 0 ||
                    (imp.source?.type === 'excel' && (imp.sourceFileStatus !== 'saved' || !imp.sourceFileId))
                  }
                  onClick={() => void imp.confirmImport()}
                >
                  {imp.busy ? t('loading') : t('confirmImport')}
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Completion Result */}
          {imp.wizardStep === 3 && imp.completedImport && imp.completedCounts && (
            <div ref={completedRef} tabIndex={-1} className="stack" data-testid="schedule-import-result" role="status" aria-live="polite">
              {(() => {
                const persisted = persistedImportCount(imp.completedCounts)
                const attention =
                  imp.completedCounts.warning +
                  imp.completedCounts.duplicate +
                  imp.completedCounts.invalid +
                  imp.completedCounts.retryable
                const title =
                  imp.completedImport.batch.status === 'failed'
                    ? t('importNotCompleted')
                    : persisted > 0 && attention > 0
                      ? t('importPartialSuccess', { imported: persisted, attention })
                      : persisted === 0
                        ? t('importNothingPersisted')
                        : t('importCompleted')
                const firstImported = imp.completedImport.rows.find(r => r.status === 'imported' || r.status === 'warning')
                const importedDate = firstImported?.normalized_values?.date
                const warningRows = imp.completedImport.rows.filter(r => r.status === 'warning')
                const duplicateRows = imp.completedImport.rows.filter(r => r.status === 'duplicate_skipped')
                const validationErrors = imp.completedImport.rows.filter(r => r.status === 'validation_failed')
                const retryableErrors = imp.completedImport.rows.filter(r => r.status === 'retryable')
                const notImportedRows = imp.completedImport.rows.filter(isNotImportedResultRow)
                return (
                  <>
                    <V40Notice tone={imp.completedImport.batch.status === 'failed' ? 'warning' : 'info'}>
                      <b>{title}</b> — {imp.completedImport.source.name}
                    </V40Notice>
                    <div className="summary-counters" data-testid="schedule-import-outcome-breakdown">
                      <div>
                        <span>{t('totalRows')}</span>
                        <strong>{imp.completedCounts.total}</strong>
                      </div>
                      <div>
                        <span data-testid="schedule-import-persisted-count">{t('importedResult')}</span>
                        <strong>{persisted}</strong>
                      </div>
                      <div className="short">
                        <span>{t('importStatusWarning')}</span>
                        <strong>{imp.completedCounts.warning}</strong>
                      </div>
                      <div className="short">
                        <span>{t('importRetryable')}</span>
                        <strong>{imp.completedCounts.retryable}</strong>
                      </div>
                      <div>
                        <span>{t('duplicatePreserved')}</span>
                        <strong>{imp.completedCounts.duplicate}</strong>
                      </div>
                      <div className="error">
                        <span>{t('notImported')}</span>
                        <strong>{imp.completedCounts.invalid + imp.completedCounts.duplicate}</strong>
                      </div>
                    </div>

                    {warningRows.length > 0 && (
                      <details className="panel" open data-testid="schedule-import-warning-rows">
                        <summary style={{ padding: '10px 14px', fontWeight: 600, cursor: 'pointer' }}>
                          {t('importRowsImportedWithWarnings', { count: warningRows.length })}
                        </summary>
                        <p className="hint" style={{ padding: '0 14px 8px' }}>
                          {t('importWarningPersistedHelp')}
                        </p>
                        <div className="tablebox" style={{ maxHeight: 200 }}>
                          <table className="data">
                            <thead>
                              <tr>
                                <th>#</th>
                                <th>{t('brand')}</th>
                                <th>{t('date')}</th>
                                <th>{language === 'vi' ? 'Chi tiết cảnh báo' : 'Warning details'}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {warningRows.map(row => (
                                <tr key={row.id}>
                                  <td>{row.source_row_number}</td>
                                  <td>{row.normalized_values?.brand_name || '—'}</td>
                                  <td>{row.normalized_values?.date || '—'}</td>
                                  <td>{row.validation_issues.map(translate).join('; ') || t('importStatusWarning')}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </details>
                    )}

                    {notImportedRows.length > 0 && (
                      <div className="stack" data-testid="schedule-import-not-imported-rows">
                        {validationErrors.length > 0 && (
                          <details className="panel" open data-testid="schedule-import-validation-errors">
                            <summary style={{ padding: '10px 14px', fontWeight: 600, color: '#b91c1c', cursor: 'pointer' }}>
                              {language === 'vi' ? `Lỗi dữ liệu không nhập (${validationErrors.length})` : `Validation errors (${validationErrors.length})`}
                            </summary>
                            <div className="tablebox" style={{ maxHeight: 220 }}>
                              <table className="data">
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>{t('brand')}</th>
                                    <th>{t('date')}</th>
                                    <th>{language === 'vi' ? 'Mã' : 'Code'}</th>
                                    <th>{language === 'vi' ? 'Nguyên nhân' : 'Reason'}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {validationErrors.map(row => (
                                    <tr key={row.id}>
                                      <td>{row.source_row_number}</td>
                                      <td>{row.normalized_values?.brand_name || '—'}</td>
                                      <td>{row.normalized_values?.date || '—'}</td>
                                      <td>{row.failure_code || 'VALIDATION'}</td>
                                      <td>{row.validation_issues.map(translate).join('; ') || t('importStatusInvalid')}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </details>
                        )}

                        {retryableErrors.length > 0 && (
                          <details className="panel" open data-testid="schedule-import-retryable-errors">
                            <summary style={{ padding: '10px 14px', fontWeight: 600, color: '#92400e', cursor: 'pointer' }}>
                              {language === 'vi' ? `Lỗi có thể thử lại (${retryableErrors.length})` : `Retryable errors (${retryableErrors.length})`}
                            </summary>
                            <p className="hint" style={{ padding: '0 14px 8px' }}>
                              {t('retryableRecovery')}
                            </p>
                            <div className="tablebox" style={{ maxHeight: 220 }}>
                              <table className="data">
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>{t('brand')}</th>
                                    <th>{t('date')}</th>
                                    <th>{language === 'vi' ? 'Mã' : 'Code'}</th>
                                    <th>{language === 'vi' ? 'Nguyên nhân' : 'Reason'}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {retryableErrors.map(row => (
                                    <tr key={row.id}>
                                      <td>{row.source_row_number}</td>
                                      <td>{row.normalized_values?.brand_name || '—'}</td>
                                      <td>{row.normalized_values?.date || '—'}</td>
                                      <td>{row.failure_code || 'RETRYABLE'}</td>
                                      <td>{row.validation_issues.map(translate).join('; ') || t('importStatusRetryable')}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </details>
                        )}

                        {duplicateRows.length > 0 && (
                          <details className="panel">
                            <summary style={{ padding: '10px 14px', fontWeight: 600, cursor: 'pointer' }}>
                              {language === 'vi' ? `Dòng trùng đã bỏ qua (${duplicateRows.length})` : `Duplicate rows skipped (${duplicateRows.length})`}
                            </summary>
                            <div className="tablebox" style={{ maxHeight: 180 }}>
                              <table className="data">
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>{t('brand')}</th>
                                    <th>{t('date')}</th>
                                    <th>{t('time')}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {duplicateRows.map(row => (
                                    <tr key={row.id}>
                                      <td>{row.source_row_number}</td>
                                      <td>{row.normalized_values?.brand_name || '—'}</td>
                                      <td>{row.normalized_values?.date || '—'}</td>
                                      <td>{row.normalized_values ? `${row.normalized_values.start_time} - ${row.normalized_values.end_time}` : '—'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </details>
                        )}
                      </div>
                    )}

                    {imp.completedImport.archiveStatus && (
                      <V40Notice tone={imp.completedImport.archiveIncomplete ? 'warning' : 'info'} testId="schedule-import-drive-archive-status">
                        {imp.completedImport.archiveStatus}
                        {imp.incompleteArchiveRef.current && (
                          <button
                            type="button"
                            className="btn small"
                            style={{ marginLeft: 8 }}
                            disabled={imp.retryingArchive}
                            onClick={() => void imp.retryCompletedArchive()}
                          >
                            {imp.retryingArchive ? 'Đang đồng bộ...' : 'Thử lưu lại trên Drive'}
                          </button>
                        )}
                      </V40Notice>
                    )}
                    <div className="row wrap inline">
                      {imp.result && notImportedRows.length > 0 && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => downloadScheduleImportErrors(imp.result!, translate)}
                        >
                          <V40IconDownload />
                          {language === 'vi' ? 'Tải danh sách lỗi (.xlsx)' : 'Download error rows (.xlsx)'}
                        </button>
                      )}
                      {importedDate && onOpenCalendarDate && (
                        <button
                          type="button"
                          className="btn primary"
                          data-testid="view-imported-shifts-action"
                          onClick={() => onOpenCalendarDate(importedDate, firstImported?.resulting_shift_id)}
                        >
                          {language === 'vi' ? 'Xem ca vừa nhập' : 'View imported shifts'}
                        </button>
                      )}
                      {onSwitchTab && (
                        <button type="button" className="btn" onClick={() => onSwitchTab('history')}>
                          {t('importHistory')}
                        </button>
                      )}
                      <button type="button" className="btn" onClick={imp.clearPreviewForNewImport}>
                        {language === 'vi' ? 'Chọn nguồn mới' : 'New import'}
                      </button>
                    </div>
                  </>
                )
              })()}
            </div>
          )}
        </div>
      </div>

      {/* Add Custom Column Modal */}
      <V40Dialog
        open={imp.addColumnModalOpen}
        onOpenChange={imp.setAddColumnModalOpen}
        title={language === 'vi' ? 'Thêm cột tùy chỉnh' : 'Add custom column'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => imp.setAddColumnModalOpen(false)}>
              {t('cancel')}
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                if (imp.addCustomColumn(newColumnName)) {
                  setNewColumnName('')
                  imp.setAddColumnModalOpen(false)
                }
              }}
            >
              {language === 'vi' ? 'Thêm cột' : 'Add column'}
            </button>
          </>
        }
      >
        <label className="field">
          {language === 'vi' ? 'Tên cột mới' : 'Column name'}
          <input
            type="text"
            value={newColumnName}
            onChange={e => setNewColumnName(e.target.value)}
            placeholder={language === 'vi' ? 'Ví dụ: Mã ca, Link live…' : 'Column name'}
          />
        </label>
      </V40Dialog>

      {/* Bulk Edit Selected Draft Rows Dialog */}
      <V40Dialog
        open={imp.bulkModalOpen}
        onOpenChange={imp.setBulkModalOpen}
        title={language === 'vi' ? 'Sửa hàng loạt các dòng đã chọn' : 'Bulk Edit Selected Rows'}
        subtitle={`${imp.selectedRowNumbers.size} ${language === 'vi' ? 'dòng' : 'rows'}`}
        footer={
          <>
            <button type="button" className="btn" onClick={() => imp.setBulkModalOpen(false)}>
              {t('cancel')}
            </button>
            <button
              type="button"
              className="btn primary"
              data-testid="schedule-import-confirm-bulk-apply"
              disabled={!bulkExec && !bulkAgency && !bulkBrand && !bulkPlatform && !bulkStudio.trim()}
              onClick={() => {
                imp.bulkUpdateSelected({
                  ...(bulkExec ? { execution_source: bulkExec } : {}),
                  ...(bulkAgency ? { agency_code: bulkAgency, execution_source: executionSourceForAgency(bulkAgency as AgencyCode) } : {}),
                  ...(bulkBrand ? { brand_name: bulkBrand } : {}),
                  ...(bulkPlatform ? { platform_name: bulkPlatform } : {}),
                  ...(bulkStudio.trim() ? { studio: bulkStudio.trim() } : {}),
                })
                imp.setBulkModalOpen(false)
              }}
            >
              {language === 'vi' ? 'Áp dụng' : 'Apply'}
            </button>
          </>
        }
      >
        <div className="form-grid">
          <label className="field">
            {language === 'vi' ? 'Nguồn thực hiện' : 'Execution Source'}
            <select value={bulkExec} onChange={e => setBulkExec(e.target.value)}>
              <option value="">{language === 'vi' ? '— Giữ nguyên —' : '— Keep —'}</option>
              <option value="internal">{executionSourceDisplayLabel('internal', language)}</option>
              <option value="agency">{executionSourceDisplayLabel('agency', language)}</option>
            </select>
          </label>
          <label className="field">
            Agency
            <select value={bulkAgency} onChange={e => setBulkAgency(e.target.value)}>
              <option value="">{language === 'vi' ? '— Giữ nguyên —' : '— Keep —'}</option>
              <option value="ada">ADA</option>
              <option value="snap">SNAP</option>
              <option value="live_ai">Live AI</option>
            </select>
          </label>
          <label className="field">
            Brand
            <select value={bulkBrand} onChange={e => setBulkBrand(e.target.value)}>
              <option value="">{language === 'vi' ? '— Giữ nguyên —' : '— Keep —'}</option>
              {imp.brands.map(b => <option key={b.id} value={b.name}>{b.name}</option>)}
            </select>
          </label>
          <label className="field">
            Platform
            <select value={bulkPlatform} onChange={e => setBulkPlatform(e.target.value)}>
              <option value="">{language === 'vi' ? '— Giữ nguyên —' : '— Keep —'}</option>
              {imp.platforms.map(p => <option key={p.id} value={p.name}>{p.name}</option>)}
            </select>
          </label>
          <label className="field full">
            Studio
            <input type="text" value={bulkStudio} onChange={e => setBulkStudio(e.target.value)} placeholder="Để trống nếu giữ nguyên" />
          </label>
        </div>
      </V40Dialog>

      {/* Single Row Delete Confirmation */}
      <V40Dialog
        open={imp.deleteConfirmRowNumber !== null}
        onOpenChange={open => !open && imp.setDeleteConfirmRowNumber(null)}
        title={language === 'vi' ? 'Xác nhận xóa dòng' : 'Confirm row deletion'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => imp.setDeleteConfirmRowNumber(null)}>
              {t('cancel')}
            </button>
            <button
              type="button"
              className="btn danger-button"
              data-testid="schedule-import-confirm-delete-row"
              onClick={() => {
                if (imp.deleteConfirmRowNumber !== null) {
                  imp.removePreviewRow(imp.deleteConfirmRowNumber)
                  imp.setDeleteConfirmRowNumber(null)
                }
              }}
            >
              {language === 'vi' ? 'Xác nhận xóa' : 'Confirm Delete'}
            </button>
          </>
        }
      >
        <p className="hint">
          {language === 'vi'
            ? `Bạn có chắc muốn xóa dòng ${imp.deleteConfirmRowNumber} khỏi bản nháp?`
            : `Delete row #${imp.deleteConfirmRowNumber} from preview?`}
        </p>
      </V40Dialog>

      {/* Bulk Row Delete Confirmation */}
      <V40Dialog
        open={imp.bulkDeleteConfirmOpen}
        onOpenChange={imp.setBulkDeleteConfirmOpen}
        title={language === 'vi' ? 'Xác nhận xóa hàng loạt' : 'Confirm bulk delete'}
        footer={
          <>
            <button type="button" className="btn" onClick={() => imp.setBulkDeleteConfirmOpen(false)}>
              {t('cancel')}
            </button>
            <button
              type="button"
              className="btn danger-button"
              data-testid="schedule-import-confirm-bulk-delete"
              onClick={() => {
                imp.bulkDeleteSelected()
                imp.setBulkDeleteConfirmOpen(false)
              }}
            >
              {language === 'vi' ? `Xác nhận xóa (${imp.selectedRowNumbers.size})` : 'Confirm Delete'}
            </button>
          </>
        }
      >
        <p className="hint">
          {language === 'vi'
            ? `Bạn có chắc muốn xóa ${imp.selectedRowNumbers.size} dòng đã chọn khỏi bản nháp?`
            : `Delete ${imp.selectedRowNumbers.size} selected rows from preview?`}
        </p>
      </V40Dialog>

      <LifecycleActionDialog
        open={imp.cancelOpen}
        onOpenChange={imp.setCancelOpen}
        title="Remove import preview"
        impact={imp.cancelImpact}
        confirmText="Remove preview"
        onConfirm={imp.removePreview}
      />
    </div>
  )
}

function PreviewEntitySelect({
  value,
  onChange,
  options,
  optional = false,
  ariaLabel,
}: {
  value: string
  onChange: (value: string) => void
  options: Array<{ id: string; name: string }>
  optional?: boolean
  ariaLabel: string
}) {
  const resolved = value ? options.find(o => normalizeLookup(o.name) === normalizeLookup(value)) : undefined
  return (
    <select
      aria-label={ariaLabel}
      className="v40-import-input"
      value={resolved ? resolved.name : value || ''}
      onChange={e => onChange(e.target.value)}
    >
      {optional && <option value="">—</option>}
      {!optional && !value && <option value="">—</option>}
      {Boolean(value) && !resolved && <option value={value}>{value}</option>}
      {options.map(opt => (
        <option key={opt.id} value={opt.name}>
          {opt.name}
        </option>
      ))}
    </select>
  )
}
