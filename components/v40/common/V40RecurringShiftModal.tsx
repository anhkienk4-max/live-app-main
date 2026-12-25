'use client'

import * as React from 'react'
import type {
  V40BulkMutationResult,
  V40BulkTransactionMode,
  V40RecurringEndType,
  V40RecurringShiftPreviewResult,
} from '@/lib/v40-frontend/contracts'
import {
  useV40Mutation,
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import {
  addV40Days,
  V40_DEMO_DAY,
  V40_LEADER_SCOPED_BRANDS,
} from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { formatDateVn, formatTimeRangeVn } from '@/lib/v40-frontend/view-models/shiftViewModels'
import { V40Dialog } from './V40Primitives'

const WEEKDAY_OPTIONS: ReadonlyArray<{ day: number; vi: string; en: string }> = [
  { day: 1, vi: 'T2', en: 'Mon' },
  { day: 2, vi: 'T3', en: 'Tue' },
  { day: 3, vi: 'T4', en: 'Wed' },
  { day: 4, vi: 'T5', en: 'Thu' },
  { day: 5, vi: 'T6', en: 'Fri' },
  { day: 6, vi: 'T7', en: 'Sat' },
  { day: 0, vi: 'CN', en: 'Sun' },
]

export function V40RecurringShiftModal({
  open,
  defaultDate,
  onClose,
  onCommitted,
}: {
  open: boolean
  defaultDate?: string
  onClose: () => void
  onCommitted?: (startDate: string, result: V40BulkMutationResult) => void
}) {
  const { role, language, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const anchor = defaultDate || V40_DEMO_DAY

  const brandsQuery = useV40Query(ds => ds.listBrands(), [])
  const platformsQuery = useV40Query(ds => ds.listPlatforms(), [])
  const campaignsQuery = useV40Query(ds => ds.listCampaigns(), [])
  const roomsQuery = useV40Query(ds => ds.listStudioRooms(), [])

  const activeBrands = React.useMemo(
    () =>
      (brandsQuery.data ?? []).filter(
        b =>
          b.status === 'active' &&
          (role !== 'Leader' || (V40_LEADER_SCOPED_BRANDS as readonly string[]).includes(b.name)),
      ),
    [brandsQuery.data, role],
  )
  const activePlatforms = React.useMemo(
    () => (platformsQuery.data ?? []).filter(p => p.status === 'active'),
    [platformsQuery.data],
  )
  const activeCampaigns = React.useMemo(
    () => (campaignsQuery.data ?? []).filter(c => c.status === 'active'),
    [campaignsQuery.data],
  )
  const studioRooms = React.useMemo(
    () => (roomsQuery.data ?? []).filter(r => r.status === 'active'),
    [roomsQuery.data],
  )

  const [title, setTitle] = React.useState('')
  const [brandName, setBrandName] = React.useState('ADA')
  const [platformName, setPlatformName] = React.useState('TikTok Shop')
  const [streamAccountName, setStreamAccountName] = React.useState('')
  const [fromDate, setFromDate] = React.useState(anchor)
  const [toDate, setToDate] = React.useState(addV40Days(anchor, 6))
  const [endType, setEndType] = React.useState<V40RecurringEndType>('date')
  const [count, setCount] = React.useState(7)
  const [interval, setInterval] = React.useState(1)
  const [startTime, setStartTime] = React.useState('09:00')
  const [endTime, setEndTime] = React.useState('11:00')
  const [pattern, setPattern] = React.useState<'daily' | 'weekly' | 'monthly'>('daily')
  const [weekdays, setWeekdays] = React.useState<number[]>([1, 2, 3, 4, 5, 6, 0])
  const [registrationOpen, setRegistrationOpen] = React.useState(true)
  const [studio, setStudio] = React.useState('')
  const [campaignId, setCampaignId] = React.useState('')
  const [executionSource, setExecutionSource] = React.useState<'internal' | 'external_agency'>('internal')
  const [assistCoverage, setAssistCoverage] = React.useState<'segment' | 'whole'>('segment')
  const [reqHost, setReqHost] = React.useState(1)
  const [reqAssist, setReqAssist] = React.useState(1)
  const [reqTech, setReqTech] = React.useState(0)
  const [notes, setNotes] = React.useState('')
  const [transactionMode, setTransactionMode] = React.useState<V40BulkTransactionMode>('partial')

  const [formError, setFormError] = React.useState('')
  const [previewData, setPreviewData] = React.useState<V40RecurringShiftPreviewResult | null>(null)
  const [previewNonce, setPreviewNonce] = React.useState(0)

  const previewMutation = useV40Mutation(
    (ds, input: Parameters<typeof ds.previewRecurringShifts>[0]) => ds.previewRecurringShifts(input),
  )
  const commitMutation = useV40Mutation(
    (ds, input: Parameters<typeof ds.createRecurringShifts>[0]) => ds.createRecurringShifts(input),
  )

  const invalidatePreview = () => {
    setFormError('')
    if (previewData) setPreviewData(null)
  }

  const buildInput = () => ({
    template: {
      date: fromDate,
      startTime,
      endTime,
      brandName,
      platformName,
      campaignId: campaignId || null,
      studio: studio || null,
      title: title.trim() || `${brandName} · ${platformName} (Lặp)`,
      registrationOpen,
      executionSource,
      agencyName: executionSource === 'external_agency' ? 'Agency Mẫu' : null,
      streamAccountName: streamAccountName.trim() || null,
      assistCoverage,
      reqHost,
      reqAssist,
      reqTech,
      notes,
    },
    pattern,
    endType,
    repeatUntilDate: endType === 'date' ? toDate : undefined,
    count: endType === 'count' ? count : undefined,
    interval,
    weekdays: pattern === 'weekly' ? weekdays : undefined,
    maxOccurrences: endType === 'count' ? count : 365,
    transactionMode,
  })

  const handlePreviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError('')
    const res = await previewMutation.execute(buildInput())
    if (!res.ok) {
      setFormError(res.error.message)
      return
    }
    setPreviewData(res.data)
    setPreviewNonce(n => n + 1)
  }

  const handleConfirmCommit = async () => {
    if (!previewData || commitMutation.pending) return
    setFormError('')
    const res = await commitMutation.execute({
      ...buildInput(),
      idempotencyKey: `rec-${previewNonce}-${fromDate}-${brandName}-${platformName}-${pattern}-${endType}-${previewData.totalPlanned}`,
    })
    if (!res.ok) {
      setFormError(res.error.message)
      showToast(res.error.message, 'error')
      return
    }
    if (res.data.transactionOutcome === 'rolled_back') {
      setFormError(res.data.message)
      showToast(res.data.message, 'error')
      return
    }
    if (res.data.succeededCount === 0 || res.data.transactionOutcome === 'noop_all_skipped') {
      setFormError(res.data.message)
      showToast(res.data.message, 'warning')
      return
    }
    showToast(
      res.data.message,
      res.data.transactionOutcome === 'partial_committed' ? 'warning' : 'success',
    )
    setPreviewData(null)
    onCommitted?.(fromDate, res.data)
    onClose()
  }

  const toggleWeekday = (day: number) => {
    invalidatePreview()
    setWeekdays(prev => (prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]))
  }

  return (
    <V40Dialog
      open={open}
      onClose={() => {
        setPreviewData(null)
        setFormError('')
        onClose()
      }}
      variant="working"
      title={previewData ? t('Xem trước ca lặp', 'Preview Recurring Shifts') : t('Tạo ca lặp', 'Create Recurring Shifts')}
      subtitle={
        previewData
          ? t(
              `${previewData.validCount} ca có thể tạo · ${previewData.duplicateCount + previewData.invalidCount} ca trùng/lỗi sẽ bỏ qua`,
              `${previewData.validCount} valid · ${previewData.duplicateCount + previewData.invalidCount} skipped`,
            )
          : t('Tạo nhiều ca từ một cấu hình, có bước kiểm tra trùng trước khi lưu (tối đa 365 ca).', 'Create multiple shifts with duplicate preview (up to 365 shifts).')
      }
      rootLabel={t('Lịch', 'Calendar')}
      footer={
        previewData ? (
          <>
            <button
              type="button"
              className="btn"
              data-testid="v40-repeat-back-btn"
              onClick={() => {
                setPreviewData(null)
                setFormError('')
              }}
            >
              {t('Quay lại', 'Back')}
            </button>
            <button type="button" className="btn" onClick={onClose}>
              {t('Hủy', 'Cancel')}
            </button>
            <button
              type="button"
              className="btn primary"
              data-testid="v40-repeat-confirm-btn"
              disabled={previewData.validCount === 0 || commitMutation.pending}
              onClick={() => void handleConfirmCommit()}
            >
              {commitMutation.pending
                ? t('Đang tạo...', 'Creating...')
                : t(`Tạo ${previewData.validCount} ca`, `Create ${previewData.validCount} shifts`)}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn" onClick={onClose}>
              {t('Hủy', 'Cancel')}
            </button>
            <button
              type="submit"
              form="v40-repeat-form"
              className="btn primary"
              data-testid="v40-repeat-preview-btn"
              disabled={previewMutation.pending}
            >
              {t('Xem trước ca lặp', 'Preview recurring shifts')}
            </button>
          </>
        )
      }
    >
      {!previewData ? (
        <form id="v40-repeat-form" className="form-grid" onSubmit={e => void handlePreviewSubmit(e)}>
          <label className="field">
            {t('Tên ca', 'Shift Title')}
            <input
              type="text"
              value={title}
              onChange={e => { invalidatePreview(); setTitle(e.target.value) }}
              placeholder={`${brandName} · ${platformName}`}
            />
          </label>
          <label className="field">
            {t('Thương hiệu', 'Brand')}
            <select
              value={brandName}
              onChange={e => { invalidatePreview(); setBrandName(e.target.value) }}
            >
              {(activeBrands.length > 0 ? activeBrands.map(b => b.name) : ['ADA', 'KAO', 'Mars', 'Pepsico']).map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('Nền tảng', 'Platform')}
            <select
              value={platformName}
              onChange={e => { invalidatePreview(); setPlatformName(e.target.value) }}
            >
              {(activePlatforms.length > 0 ? activePlatforms.map(p => p.name) : ['TikTok Shop', 'Shopee Live']).map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('Tài khoản livestream', 'Stream Account')}
            <input
              type="text"
              value={streamAccountName}
              onChange={e => { invalidatePreview(); setStreamAccountName(e.target.value) }}
              placeholder={`${brandName} Official`}
            />
          </label>
          <label className="field">
            {t('Từ ngày', 'From Date')}
            <input
              type="date"
              required
              value={fromDate}
              onChange={e => { invalidatePreview(); setFromDate(e.target.value) }}
            />
          </label>
          <label className="field">
            {t('Đến ngày', 'Until Date')}
            <input
              type="date"
              required={endType === 'date'}
              disabled={endType !== 'date'}
              value={toDate}
              onChange={e => { invalidatePreview(); setToDate(e.target.value) }}
            />
          </label>
          <label className="field">
            {t('Kết thúc lặp', 'End Type')}
            <select
              value={endType}
              onChange={e => { invalidatePreview(); setEndType(e.target.value as V40RecurringEndType) }}
            >
              <option value="date">{t('Đến ngày', 'Until date')}</option>
              <option value="count">{t('Theo số ca', 'By count')}</option>
              <option value="never">{t('Tối đa 365 ca', 'Max 365 shifts')}</option>
            </select>
          </label>
          <label className="field">
            {t('Số ca (1–365)', 'Occurrences (1–365)')}
            <input
              type="number"
              min={1}
              max={365}
              step={1}
              disabled={endType !== 'count'}
              value={count}
              onChange={e => { invalidatePreview(); setCount(Number(e.target.value) || 1) }}
            />
          </label>
          <label className="field">
            {t('Khoảng lặp', 'Interval')}
            <input
              type="number"
              min={1}
              max={365}
              step={1}
              value={interval}
              onChange={e => { invalidatePreview(); setInterval(Number(e.target.value) || 1) }}
            />
          </label>
          <label className="field">
            {t('Tần suất', 'Frequency')}
            <select
              value={pattern}
              onChange={e => { invalidatePreview(); setPattern(e.target.value as 'daily' | 'weekly' | 'monthly') }}
            >
              <option value="daily">{t('Mỗi ngày', 'Daily')}</option>
              <option value="weekly">{t('Theo thứ trong tuần', 'Weekly')}</option>
              <option value="monthly">{t('Hàng tháng', 'Monthly')}</option>
            </select>
          </label>
          <label className="field">
            {t('Bắt đầu', 'Start Time')}
            <input
              type="time"
              required
              value={startTime}
              onChange={e => { invalidatePreview(); setStartTime(e.target.value) }}
            />
          </label>
          <label className="field">
            {t('Kết thúc', 'End Time')}
            <input
              type="time"
              required
              value={endTime}
              onChange={e => { invalidatePreview(); setEndTime(e.target.value) }}
            />
          </label>
          <div className="full">
            <span className="field-label">{t('Thứ áp dụng khi lặp theo tuần', 'Weekdays for weekly recurrence')}</span>
            <div className="repeat-days">
              {WEEKDAY_OPTIONS.map(opt => (
                <label key={opt.day}>
                  <input
                    type="checkbox"
                    checked={weekdays.includes(opt.day)}
                    onChange={() => toggleWeekday(opt.day)}
                  />{' '}
                  {language === 'en' ? opt.en : opt.vi}
                </label>
              ))}
            </div>
          </div>
          <label className="field">
            {t('Đăng ký', 'Registration')}
            <select
              value={registrationOpen ? 'open' : 'closed'}
              onChange={e => { invalidatePreview(); setRegistrationOpen(e.target.value === 'open') }}
            >
              <option value="open">{t('Đang mở', 'Open')}</option>
              <option value="closed">{t('Đã khóa', 'Closed')}</option>
            </select>
          </label>
          <label className="field">
            Studio
            <select value={studio} onChange={e => { invalidatePreview(); setStudio(e.target.value) }}>
              <option value="">{t('Không gán trước Studio', 'No pre-assigned studio')}</option>
              {studioRooms.map(r => (
                <option key={r.id} value={r.name}>{r.name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('Chiến dịch', 'Campaign')}
            <select value={campaignId} onChange={e => { invalidatePreview(); setCampaignId(e.target.value) }}>
              <option value="">{t('Không gắn chiến dịch', 'None')}</option>
              {activeCampaigns.map(c => (
                <option key={c.id} value={c.id}>{c.name} ({c.brandName})</option>
              ))}
            </select>
          </label>
          <label className="field">
            {t('Nguồn thực hiện', 'Execution Source')}
            <select
              value={executionSource}
              onChange={e => { invalidatePreview(); setExecutionSource(e.target.value as 'internal' | 'external_agency') }}
            >
              <option value="internal">{t('Nội bộ ADA', 'Internal ADA')}</option>
              <option value="external_agency">Agency Mẫu</option>
            </select>
          </label>
          <label className="field">
            {t('Trợ live', 'Assist Coverage')}
            <select
              value={assistCoverage}
              onChange={e => { invalidatePreview(); setAssistCoverage(e.target.value as 'segment' | 'whole') }}
            >
              <option value="segment">{t('Theo khung', 'Per segment')}</option>
              <option value="whole">{t('Toàn ca', 'Whole shift')}</option>
            </select>
          </label>
          <label className="field">
            {t('Chế độ giao dịch', 'Transaction Mode')}
            <select
              value={transactionMode}
              onChange={e => { invalidatePreview(); setTransactionMode(e.target.value as V40BulkTransactionMode) }}
            >
              <option value="partial">{t('Bỏ qua ca trùng/lỗi (Chuẩn HTML)', 'Skip duplicates (HTML default)')}</option>
              <option value="atomic">{t('Nguyên tử (Hoàn tác nếu có trùng/lỗi)', 'Atomic rollback on conflict')}</option>
            </select>
          </label>
          <div className="full form-grid">
            <label className="field">
              {t('Số Host cần', 'Req Host')}
              <input type="number" min={0} max={100} value={reqHost} onChange={e => { invalidatePreview(); setReqHost(Number(e.target.value) || 0) }} />
            </label>
            <label className="field">
              {t('Số Trợ live cần', 'Req Assist')}
              <input type="number" min={0} max={100} value={reqAssist} onChange={e => { invalidatePreview(); setReqAssist(Number(e.target.value) || 0) }} />
            </label>
            <label className="field">
              {t('Số Kỹ thuật cần', 'Req Tech')}
              <input type="number" min={0} max={100} value={reqTech} onChange={e => { invalidatePreview(); setReqTech(Number(e.target.value) || 0) }} />
            </label>
          </div>
          <label className="field full">
            {t('Ghi chú', 'Notes')}
            <textarea rows={2} value={notes} onChange={e => { invalidatePreview(); setNotes(e.target.value) }} />
          </label>
          {formError && (
            <p id="repeat-error" className="hint full" role="alert" style={{ color: '#b91c1c', fontWeight: 600 }}>
              {formError}
            </p>
          )}
        </form>
      ) : (
        <div className="stack" data-testid="v40-repeat-preview">
          <div className="summary-counters">
            <div>
              <span>{t('Dự kiến', 'Planned')}</span>
              <strong>{previewData.totalPlanned}</strong>
            </div>
            <div>
              <span>{t('Hợp lệ', 'Valid')}</span>
              <strong>{previewData.validCount}</strong>
            </div>
            <div className="short">
              <span>{t('Trùng ca', 'Duplicates')}</span>
              <strong>{previewData.duplicateCount}</strong>
            </div>
            <div className="error">
              <span>{t('Không hợp lệ', 'Invalid')}</span>
              <strong>{previewData.invalidCount}</strong>
            </div>
          </div>
          {formError && (
            <p id="repeat-error" className="hint" role="alert" style={{ color: '#b91c1c', fontWeight: 600 }}>
              {formError}
            </p>
          )}
          <div className="tablebox" style={{ maxHeight: 360, overflowY: 'auto' }}>
            <table className="data">
              <thead>
                <tr>
                  <th>{t('Ngày', 'Date')}</th>
                  <th>{t('Thương hiệu', 'Brand')}</th>
                  <th>{t('Nền tảng / Studio', 'Platform / Studio')}</th>
                  <th>{t('Giờ', 'Time')}</th>
                  <th>{t('Kết quả', 'Result')}</th>
                </tr>
              </thead>
              <tbody>
                {previewData.items.map(item => (
                  <tr key={`${item.index}-${item.date}`}>
                    <td>{formatDateVn(item.date)}</td>
                    <td>{item.brandName}</td>
                    <td>{item.platformName}{item.studio ? ` · ${item.studio}` : ''}</td>
                    <td>{formatTimeRangeVn(item.startMinute, item.endMinute, language)}</td>
                    <td>
                      <span className={`badge ${item.status === 'valid' ? 'done' : item.status === 'duplicate' ? 'short' : 'error'}`}>
                        {item.status === 'valid'
                          ? t('Hợp lệ', 'Valid')
                          : item.status === 'duplicate'
                            ? item.reason || t('Trùng ca', 'Duplicate')
                            : item.reason || t('Không hợp lệ', 'Invalid')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </V40Dialog>
  )
}
