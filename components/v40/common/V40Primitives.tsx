'use client'

import * as React from 'react'
import type {
  V40OperationalRole,
  V40Shift,
  V40ShiftStatus,
  V40StaffMember,
} from '@/lib/v40-frontend/contracts'
import { useV40Shell, useV40Toast } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40HtmlIcon, V40HtmlLogo, type V40SvgName } from '@/lib/v40-frontend/icons'

export function V40MainFrame({
  heading,
  tabs = null,
  contentAriaLabel,
  contentTestId,
  children,
}: {
  heading: React.ReactNode
  tabs?: React.ReactNode
  contentAriaLabel: string
  contentTestId?: string
  children: React.ReactNode
}) {
  return (
    <>
      <div className="heading">{heading}</div>
      <div className="tabs" id="tabs" role="tablist" hidden={!tabs}>
        {tabs}
      </div>
      <div id="content" role="region" aria-label={contentAriaLabel} data-testid={contentTestId}>
        {children}
      </div>
    </>
  )
}

export function V40XCard({
  title,
  icon,
  right,
  className = '',
  children,
}: {
  title: React.ReactNode
  icon?: V40SvgName
  right?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <section className={`panel x-card${className ? ` ${className}` : ''}`}>
      <div className="x-head">
        <h2>
          {icon ? <V40HtmlIcon name={icon} /> : null}
          {title}
        </h2>
        {right}
      </div>
      <div className="x-body">{children}</div>
    </section>
  )
}
import {
  formatDateVn,
  formatMinutesHm,
  formatTimeRangeVn,
  isShiftMissingStaff,
  resolveBrandBadgeColors,
  shiftStaffingSummary,
  V40_STATUS_LABELS_EN,
  V40_STATUS_LABELS_VI,
  weekdayLabelVn,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import { V40_BRAND_NAMES, V40_PLATFORM_NAMES } from '@/lib/v40-frontend/fixtures/v40SeedFixtures'

export function V40BrandMark({ brandName, size = '' }: { brandName: string; size?: '' | 'mini' | 'large' }) {
  if (!brandName) return null
  const { ink, bg, initials } = resolveBrandBadgeColors(brandName)
  return (
    <span
      className={`brand-mark brand-initial${size ? ` ${size}` : ''}`}
      style={{ '--brand-ink': ink, '--brand-bg': bg } as React.CSSProperties}
      aria-hidden="true"
      title={brandName}
      data-brand={brandName}
    >
      {brandName === 'ADA' ? <V40HtmlLogo /> : <span>{initials}</span>}
    </span>
  )
}

export function V40BrandInline({ brandName, size = '' }: { brandName: string; size?: '' | 'mini' | 'large' }) {
  return (
    <span className="brand-inline">
      <V40BrandMark brandName={brandName} size={size} />
      <span>{brandName}</span>
    </span>
  )
}

export function V40BrandStack({ brands }: { brands: string[] }) {
  const unique = [...new Set(brands.filter(Boolean))]
  return (
    <span className="brand-stack">
      {unique.slice(0, 3).map(b => (
        <V40BrandMark key={b} brandName={b} size="mini" />
      ))}
    </span>
  )
}

export function V40PlatformBadge({ platformName }: { platformName?: string }) {
  const name = platformName || '—'
  const isShopee = name.toLowerCase().startsWith('shopee')
  return (
    <span className={`platform${isShopee ? ' shopee' : ''}`}>
      <i aria-hidden="true">{isShopee ? 'S' : '♪'}</i>
      {name}
    </span>
  )
}

export function V40StatusBadge({ status, language = 'vi' }: { status: V40ShiftStatus; language?: 'vi' | 'en' }) {
  const label = language === 'en' ? V40_STATUS_LABELS_EN[status] : V40_STATUS_LABELS_VI[status]
  return (
    <span className={`badge ${status}`}>
      <i aria-hidden="true" />
      {label}
    </span>
  )
}

export function V40StaffBadge({ shift, language = 'vi' }: { shift: V40Shift; language?: 'vi' | 'en' }) {
  const missing = isShiftMissingStaff(shift)
  const summary = shiftStaffingSummary(shift)
  if (summary === '0/0/0') {
    return <span className="badge">{language === 'en' ? 'No staff req.' : 'Không yêu cầu NS'}</span>
  }
  return <span className={`badge${missing ? ' short' : ''}`}>{summary}</span>
}

export function V40Legend({ language = 'vi' }: { language?: 'vi' | 'en' }) {
  return (
    <div className="legend">
      <span><i className="planned" /> {language === 'en' ? 'Scheduled' : 'Đã lên lịch'}</span>
      <span><i className="preparing" /> {language === 'en' ? 'Preparing' : 'Chuẩn bị'}</span>
      <span><i className="paused" /> {language === 'en' ? 'Paused' : 'Tạm dừng'}</span>
      <span><i className="live" /> {language === 'en' ? 'Live' : 'Đang live'}</span>
      <span><i className="done" /> {language === 'en' ? 'Completed' : 'Hoàn thành'}</span>
      <span><i className="short" /> {language === 'en' ? 'Needs staff' : 'Thiếu nhân sự'}</span>
      <span><i className="cancelled" /> {language === 'en' ? 'Cancelled' : 'Đã hủy'}</span>
    </div>
  )
}

export function V40Notice({ tone = 'info', children }: { tone?: 'info' | 'warning'; children: React.ReactNode }) {
  return (
    <div className={`notice${tone === 'warning' ? ' warning' : ''}`}>
      <V40HtmlIcon name={tone === 'warning' ? 'alert' : 'info'} />
      <span>{children}</span>
    </div>
  )
}

export function V40Empty({
  title,
  hint,
  action,
}: {
  title?: string
  hint?: string
  action?: React.ReactNode
}) {
  const { t } = useV40Shell()
  return (
    <div className="empty">
      <V40HtmlIcon name="calendar" />
      <b>{title ?? t('Không có ca trong phạm vi này', 'No shifts in this range')}</b>
      <span>{hint ?? t('Đổi ngày hoặc kiểm tra bộ lọc đang áp dụng.', 'Change the date or review active filters.')}</span>
      {action}
    </div>
  )
}

export function V40Pager({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number
  pageSize: number
  total: number
  onPageChange: (next: number) => void
  onPageSizeChange?: (nextSize: number) => void
}) {
  const { t } = useV40Shell()
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.max(1, Math.min(page, totalPages))
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1
  const end = Math.min(total, safePage * pageSize)

  return (
    <div className="pager">
      <span>
        {start}–{end} / {total} {t('bản ghi', 'records')}
      </span>
      <div className="row">
        {onPageSizeChange && (
          <label className="row">
            <span className="only-desktop">{t('Dòng/trang', 'Rows/page')}</span>
            <select
              className="control"
              aria-label={t('Số dòng mỗi trang', 'Rows per page')}
              value={pageSize}
              onChange={e => onPageSizeChange(Number(e.target.value))}
            >
              {[10, 20, 50, 100].map(sz => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className="btn icon small" disabled={safePage <= 1} aria-label={t('Trang trước', 'Previous page')} onClick={() => onPageChange(safePage - 1)}>
          <V40HtmlIcon name="left" />
        </button>
        <span className="badge">{safePage} / {totalPages}</span>
        <button type="button" className="btn icon small" disabled={safePage >= totalPages} aria-label={t('Trang sau', 'Next page')} onClick={() => onPageChange(safePage + 1)}>
          <V40HtmlIcon name="right" />
        </button>
      </div>
    </div>
  )
}

export function V40Dialog({
  open,
  onClose,
  title,
  subtitle,
  brandName,
  variant = 'working',
  rootLabel = 'Lịch',
  footer,
  extraClass = '',
  children,
}: {
  open: boolean
  onClose: () => void
  title: React.ReactNode
  subtitle?: React.ReactNode
  brandName?: string
  variant?: 'modal' | 'drawer' | 'working'
  rootLabel?: string
  footer?: React.ReactNode
  extraClass?: string
  children: React.ReactNode
}) {
  const titleId = React.useId()

  React.useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  const cls = [variant === 'drawer' ? 'drawer' : variant === 'working' ? 'working' : '', extraClass]
    .filter(Boolean)
    .join(' ')

  return (
    <dialog
      open
      id="dialog"
      className={cls}
      aria-labelledby={titleId}
      onCancel={e => {
        e.preventDefault()
        onClose()
      }}
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="dialog-head">
        <div>
          <div className="row" style={{ gap: 8 }}>
            {brandName && <V40BrandMark brandName={brandName} size="large" />}
            <h2 id={titleId}>{title}</h2>
          </div>
          {subtitle && <p className="hint">{subtitle}</p>}
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button type="button" className="btn ghost small root-return" onClick={onClose}>
            <V40HtmlIcon name="left" />
            <span className="only-desktop">Về {rootLabel}</span>
          </button>
          <button type="button" className="btn icon ghost" aria-label="Đóng" onClick={onClose}>
            <V40HtmlIcon name="close" />
          </button>
        </div>
      </div>
      <div className="dialog-body">{children}</div>
      {footer && <div className="dialog-foot">{footer}</div>}
    </dialog>
  )
}

export function V40ShiftFormModal({
  open,
  onClose,
  initialShift,
  duplicateFrom,
  defaultDate = '2026-12-19',
}: {
  open: boolean
  onClose: () => void
  initialShift?: V40Shift | null
  duplicateFrom?: V40Shift | null
  defaultDate?: string
}) {
  const { dataSource, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const seed = initialShift ?? duplicateFrom ?? null

  const [title, setTitle] = React.useState(seed ? (duplicateFrom ? `${seed.title} (bản sao)` : seed.title) : '')
  const [brandName, setBrandName] = React.useState(seed?.brandName ?? V40_BRAND_NAMES[4])
  const [platformName, setPlatformName] = React.useState(seed?.platformName ?? V40_PLATFORM_NAMES[0])
  const [date, setDate] = React.useState(seed?.date ?? defaultDate)
  const [startTime, setStartTime] = React.useState(seed ? formatMinutesHm(seed.startMinute) : '09:00')
  const [endTime, setEndTime] = React.useState(seed ? formatMinutesHm(seed.endMinute % 1440) : '13:00')
  const [studio, setStudio] = React.useState(seed?.studio ?? 'Studio 01')
  const [executionSource, setExecutionSource] = React.useState<V40Shift['executionSource']>(
    seed?.executionSource ?? 'internal',
  )
  const [registrationOpen, setRegistrationOpen] = React.useState(seed?.registrationOpen ?? true)
  const [reqHost, setReqHost] = React.useState(seed?.req.host ?? 1)
  const [reqAssist, setReqAssist] = React.useState(seed?.req.assist ?? 1)
  const [reqTech, setReqTech] = React.useState(seed?.req.tech ?? 0)
  const [notes, setNotes] = React.useState(seed?.notes ?? '')
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      if (initialShift) {
        const res = await dataSource.updateShift({
          shiftId: initialShift.id,
          expectedVersion: initialShift.version,
          patch: {
            title: title.trim() || `${brandName} · ${platformName}`,
            brandName,
            platformName,
            date,
            startTime,
            endTime,
            studio,
            registrationOpen,
            notes,
          },
        })
        if (!res.ok) {
          setError(res.error.message)
          return
        }
        showToast(t('Đã cập nhật ca trực.', 'Shift updated.'), 'success')
        onClose()
      } else {
        const res = await dataSource.createShift({
          date,
          startTime,
          endTime,
          brandName,
          platformName,
          studio,
          title: title.trim() || `${brandName} · ${platformName}`,
          registrationOpen,
          executionSource,
          reqHost,
          reqAssist,
          reqTech,
          notes,
        })
        if (!res.ok) {
          setError(res.error.message)
          return
        }
        showToast(t('Đã tạo ca mới trong dữ liệu mẫu.', 'New shift created.'), 'success')
        onClose()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <V40Dialog
      open={open}
      onClose={onClose}
      variant="working"
      brandName={brandName}
      title={initialShift ? t(`Sửa ca · ${initialShift.id}`, `Edit shift · ${initialShift.id}`) : t('Tạo ca mới', 'Create Shift')}
      subtitle={t('Múi giờ Asia/Ho_Chi_Minh (ICT)', 'Asia/Ho_Chi_Minh (ICT) timezone')}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('Hủy', 'Cancel')}
          </button>
          <button type="submit" form="v40-shift-form" className="btn primary" disabled={busy}>
            {busy ? '...' : initialShift ? t('Lưu thay đổi', 'Save changes') : t('Tạo ca', 'Create shift')}
          </button>
        </>
      }
    >
      <form id="v40-shift-form" className="form-grid" onSubmit={e => void handleSubmit(e)}>
        <label className="field">
          {t('Thương hiệu', 'Brand')}
          <select value={brandName} onChange={e => setBrandName(e.target.value)}>
            {V40_BRAND_NAMES.map(b => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
        </label>
        <label className="field">
          {t('Nền tảng', 'Platform')}
          <select value={platformName} onChange={e => setPlatformName(e.target.value)}>
            {V40_PLATFORM_NAMES.map(p => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </label>
        <label className="field">
          {t('Ngày', 'Date')}
          <input type="date" value={date} onChange={e => setDate(e.target.value)} required />
        </label>
        <label className="field">
          Studio
          <select value={studio} onChange={e => setStudio(e.target.value)}>
            <option value="Studio 01">Studio 01</option>
            <option value="Studio 02">Studio 02</option>
            <option value="Studio mẫu">Studio mẫu</option>
          </select>
        </label>
        <label className="field">
          {t('Bắt đầu (ICT)', 'Start (ICT)')}
          <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} required />
        </label>
        <label className="field">
          {t('Kết thúc (ICT)', 'End (ICT)')}
          <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)} required />
        </label>
        <label className="field">
          {t('Nguồn thực hiện', 'Execution source')}
          <select
            value={executionSource}
            onChange={e => setExecutionSource(e.target.value as V40Shift['executionSource'])}
          >
            <option value="internal">Nội bộ ADA</option>
            <option value="external_agency">Agency ngoài</option>
            <option value="ai_ada">AI ADA tự vận hành</option>
            <option value="ai_external">AI External (0/0/0)</option>
          </select>
        </label>
        <label className="field">
          {t('Đăng ký', 'Registration')}
          <select
            value={registrationOpen ? 'open' : 'closed'}
            onChange={e => setRegistrationOpen(e.target.value === 'open')}
          >
            <option value="open">{t('Đang mở', 'Open')}</option>
            <option value="closed">{t('Đã khóa', 'Closed')}</option>
          </select>
        </label>
        <label className="field full">
          {t('Tên ca', 'Shift title')}
          <input
            type="text"
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder={`${brandName} · ${platformName}`}
          />
        </label>
        {!initialShift && (
          <>
            <label className="field">
              Host
              <input type="number" min={0} max={5} value={reqHost} onChange={e => setReqHost(Number(e.target.value))} />
            </label>
            <label className="field">
              {t('Hỗ trợ', 'Assistant')}
              <input type="number" min={0} max={5} value={reqAssist} onChange={e => setReqAssist(Number(e.target.value))} />
            </label>
            <label className="field">
              {t('Kỹ thuật', 'Technical')}
              <input type="number" min={0} max={5} value={reqTech} onChange={e => setReqTech(Number(e.target.value))} />
            </label>
          </>
        )}
        <label className="field full">
          {t('Ghi chú vận hành', 'Operational notes')}
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} />
        </label>
        {error && (
          <div className="full">
            <V40Notice tone="warning">{error}</V40Notice>
          </div>
        )}
      </form>
    </V40Dialog>
  )
}

export type V40ShiftDetailTab = 'summary' | 'staff' | 'detail' | 'attendance' | 'notes' | 'report'

export function V40ShiftDetailModal({
  shift,
  initialTab = 'summary',
  onClose,
  onEdit,
  onDuplicate,
}: {
  shift: V40Shift | null
  initialTab?: V40ShiftDetailTab
  onClose: () => void
  onEdit?: (shift: V40Shift) => void
  onDuplicate?: (shift: V40Shift) => void
}) {
  if (!shift) return null
  return (
    <V40ShiftDetailModalInner
      key={`${shift.id}:${initialTab}`}
      shift={shift}
      initialTab={initialTab}
      onClose={onClose}
      onEdit={onEdit}
      onDuplicate={onDuplicate}
    />
  )
}

function V40ShiftDetailModalInner({
  shift,
  initialTab,
  onClose,
  onEdit,
  onDuplicate,
}: {
  shift: V40Shift
  initialTab: V40ShiftDetailTab
  onClose: () => void
  onEdit?: (shift: V40Shift) => void
  onDuplicate?: (shift: V40Shift) => void
}) {
  const { dataSource, role, language, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const [tab, setTab] = React.useState<V40ShiftDetailTab>(initialTab)
  const [staffDirectory, setStaffDirectory] = React.useState<V40StaffMember[]>([])
  const [staffIdInput, setStaffIdInput] = React.useState('STF-4')
  const [staffRoleInput, setStaffRoleInput] = React.useState<V40OperationalRole>('host')
  const [segIdInput, setSegIdInput] = React.useState(shift.segments[0]?.id ?? '')
  const [noteInput, setNoteInput] = React.useState(shift.notes ?? '')

  React.useEffect(() => {
    let cancelled = false
    void dataSource.listStaff().then(res => {
      if (!cancelled && res.ok) {
        setStaffDirectory(res.data)
      }
    })
    return () => {
      cancelled = true
    }
  }, [dataSource])
  const canManage = role !== 'Member'
  const sections: Array<{ key: V40ShiftDetailTab; vi: string; en: string }> = [
    { key: 'summary', vi: 'Tổng quan', en: 'Overview' },
    { key: 'staff', vi: 'Điều phối ca', en: 'Staffing' },
    { key: 'detail', vi: 'Chi tiết', en: 'Details' },
    { key: 'attendance', vi: 'Check-in / Check-out', en: 'Attendance' },
    { key: 'notes', vi: 'Ghi chú', en: 'Notes' },
    { key: 'report', vi: 'Báo cáo', en: 'Report' },
  ]

  return (
    <V40Dialog
      open={Boolean(shift)}
      onClose={onClose}
      variant="working"
      brandName={shift.brandName}
      title={shift.title}
      subtitle={`${weekdayLabelVn(shift.date, language)} · ${formatDateVn(shift.date)} · ${formatTimeRangeVn(shift.startMinute, shift.endMinute, language)}`}
      footer={
        <>
          {shift.registrationOpen && (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                void dataSource.registerForShift(shift.id, 'host').then(res => {
                  showToast(res.ok ? t('Đã gửi đăng ký ca.', 'Shift registration submitted.') : res.error.message)
                })
              }}
            >
              {t('Đăng ký ca', 'Register')}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            {t('Đóng', 'Close')}
          </button>
          {canManage && onEdit && (
            <button type="button" className="btn" onClick={() => onEdit(shift)}>
              <V40HtmlIcon name="edit" />
              {t('Sửa', 'Edit')}
            </button>
          )}
          {canManage && onDuplicate && (
            <button type="button" className="btn" onClick={() => onDuplicate(shift)}>
              <V40HtmlIcon name="copy" />
              {t('Sao chép ca', 'Duplicate')}
            </button>
          )}
          {role === 'Admin' && (
            <button
              type="button"
              className="btn danger-button"
              onClick={() => {
                void dataSource
                  .bulkDeleteShifts({
                    items: [{ shiftId: shift.id, expectedVersion: shift.version }],
                    reason: 'Xóa từ chi tiết ca',
                  })
                  .then(res => {
                    showToast(res.ok ? t('Đã xóa ca.', 'Shift deleted.') : res.error.message)
                    if (res.ok && res.data.succeededCount > 0) onClose()
                  })
              }}
            >
              <V40HtmlIcon name="trash" />
              {t('Xóa', 'Delete')}
            </button>
          )}
        </>
      }
    >
      <div className="detail-meta row wrap inline">
        {canManage && (
          <button
            type="button"
            className="btn small"
            onClick={() => {
              void dataSource
                .bulkRegistrationLock({
                  items: [{ shiftId: shift.id, expectedVersion: shift.version }],
                  open: !shift.registrationOpen,
                })
                .then(res => {
                  showToast(res.ok ? t('Đã cập nhật trạng thái đăng ký.', 'Registration updated.') : res.error.message)
                })
            }}
          >
            {shift.registrationOpen ? t('Khóa đăng ký', 'Lock registration') : t('Mở đăng ký', 'Open registration')}
          </button>
        )}
        <V40StatusBadge status={shift.status} language={language} />
        <V40PlatformBadge platformName={shift.platformName} />
        <V40StaffBadge shift={shift} language={language} />
      </div>

      <div className="detail-nav" role="tablist" aria-label={t('Các tab chi tiết ca', 'Shift detail tabs')}>
        {sections.map(sec => (
          <button
            key={sec.key}
            id={`detail-${sec.key}`}
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === sec.key}
            onClick={() => setTab(sec.key)}
          >
            {language === 'en' ? sec.en : sec.vi}
          </button>
        ))}
      </div>

      <div className="stack detail-panel" role="tabpanel" aria-labelledby={`detail-${tab}`}>
        {tab === 'summary' && (
          <div className="detail-grid">
            <section className="panel">
              <div className="subhead"><h3>{t('Thông tin ca', 'Shift information')}</h3></div>
              <dl className="facts">
                <div><dt>{t('Thương hiệu', 'Brand')}</dt><dd><V40BrandInline brandName={shift.brandName} size="mini" /></dd></div>
                <div><dt>{t('Nền tảng', 'Platform')}</dt><dd><V40PlatformBadge platformName={shift.platformName} /></dd></div>
                <div><dt>{t('Chiến dịch', 'Campaign')}</dt><dd>{shift.campaignName || '—'}</dd></div>
                <div><dt>Studio</dt><dd>{shift.studio || '—'}</dd></div>
                <div><dt>{t('Múi giờ', 'Timezone')}</dt><dd>Asia/Ho_Chi_Minh (ICT)</dd></div>
                <div><dt>{t('Mã ca', 'Shift ID')}</dt><dd>{shift.id}</dd></div>
              </dl>
            </section>
            <section className="panel">
              <div className="subhead"><h3>{t('Khung giờ và định biên', 'Segments & Staffing')}</h3></div>
              <div className="stack">
                {shift.segments.map((seg, i) => (
                  <div key={seg.id} className="segment">
                    <div>
                      <b>{shift.segments.length === 1 ? t('Ca đơn', 'Single segment') : `${t('Khung', 'Segment')} ${i + 1}`}</b>{' '}
                      <span className="hours">{formatTimeRangeVn(seg.startMinute, seg.endMinute, language)}</span>
                    </div>
                    <div className="row wrap inline">
                      <span className="badge">Host {seg.assigned.host.length}/{seg.required.host}</span>
                      <span className="badge">{t('Hỗ trợ', 'Assistant')} {seg.assigned.assist.length}/{seg.required.assist}</span>
                      {seg.required.tech > 0 && <span className="badge">{t('Kỹ thuật', 'Technical')} {seg.assigned.tech.length}/{seg.required.tech}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'staff' && (
          <section className="panel">
            <div className="subhead"><h3>{t('Điều phối theo khung', 'Segment Staffing')}</h3></div>
            <div className="stack">
              {shift.segments.map((seg, i) => (
                <div key={seg.id} className="segment">
                  <b>{t('Khung', 'Segment')} {i + 1} · {formatTimeRangeVn(seg.startMinute, seg.endMinute, language)}</b>
                  <p className="hint">Host: {seg.assigned.host.join(', ') || '—'}</p>
                  <p className="hint">{t('Hỗ trợ', 'Assistant')}: {seg.assigned.assist.join(', ') || '—'}</p>
                  {seg.required.tech > 0 && <p className="hint">{t('Kỹ thuật', 'Technical')}: {seg.assigned.tech.join(', ') || '—'}</p>}
                </div>
              ))}
              {canManage && (
                <div className="form-grid">
                  <label className="field">
                    {t('Khung giờ', 'Segment')}
                    <select value={segIdInput} onChange={e => setSegIdInput(e.target.value)}>
                      {shift.segments.map((seg, idx) => (
                        <option key={seg.id} value={seg.id}>
                          Khung {idx + 1} ({formatMinutesHm(seg.startMinute)}–{formatMinutesHm(seg.endMinute % 1440)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    {t('Vai trò', 'Role')}
                    <select value={staffRoleInput} onChange={e => setStaffRoleInput(e.target.value as V40OperationalRole)}>
                      <option value="host">Host</option>
                      <option value="support">{t('Hỗ trợ', 'Assistant')}</option>
                      <option value="technical">{t('Kỹ thuật', 'Technical')}</option>
                    </select>
                  </label>
                  <label className="field">
                    {t('Nhân sự', 'Staff')}
                    <select value={staffIdInput} onChange={e => setStaffIdInput(e.target.value)}>
                      {(staffDirectory.length > 0
                        ? staffDirectory
                        : [
                            { id: 'STF-4', fullName: 'Kiều Mẫu' },
                            { id: 'STF-5', fullName: 'An Mẫu' },
                            { id: 'STF-7', fullName: 'Minh Mẫu' },
                            { id: 'STF-8', fullName: 'Hà Mẫu' },
                            { id: 'STF-6', fullName: 'Phúc Mẫu' },
                            { id: 'acc-member-01', fullName: 'Nhân sự Mẫu' },
                          ]
                      ).map(m => (
                        <option key={m.id} value={m.id}>
                          {m.fullName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="row wrap inline">
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => {
                        const selected = staffDirectory.find(m => m.id === staffIdInput)
                        void dataSource
                          .assignStaffToShift({
                            shiftId: shift.id,
                            segmentId: segIdInput || null,
                            role: staffRoleInput,
                            staffId: staffIdInput,
                            staffName: selected?.fullName,
                            expectedVersion: shift.version,
                          })
                          .then(res => showToast(res.ok ? t('Đã gán nhân sự.', 'Staff assigned.') : res.error.message))
                      }}
                    >
                      {t('Gán nhân sự', 'Assign staff')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {tab === 'detail' && (
          <section className="panel">
            <div className="subhead"><h3>{t('Chi tiết kỹ thuật', 'Technical Details')}</h3></div>
            <dl className="facts">
              <div><dt>{t('Nguồn tạo', 'Source')}</dt><dd>{shift.source}</dd></div>
              <div><dt>{t('Nguồn thực hiện', 'Execution')}</dt><dd>{shift.executionSource}</dd></div>
              <div><dt>External code</dt><dd>{shift.externalCode || '—'}</dd></div>
              <div><dt>{t('Phiên bản', 'Version')}</dt><dd>{shift.version}</dd></div>
            </dl>
          </section>
        )}

        {tab === 'attendance' && (
          <section className="panel">
            <div className="subhead"><h3>{t('Chấm công & Minh chứng ảnh', 'Attendance & Photo Proof')}</h3></div>
            <div className="row wrap inline">
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  void dataSource.recordAttendanceAction({ shiftId: shift.id, action: 'check_in' }).then(res => {
                    showToast(res.ok ? t('Đã ghi nhận Check-in.', 'Checked in.') : res.error.message, 'success')
                  })
                }}
              >
                Check-in
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void dataSource.recordAttendanceAction({ shiftId: shift.id, action: 'check_out' }).then(res => {
                    showToast(res.ok ? t('Đã ghi nhận Check-out.', 'Checked out.') : res.error.message, 'success')
                  })
                }}
              >
                Check-out
              </button>
            </div>
          </section>
        )}

        {tab === 'notes' && (
          <section className="panel">
            <div className="subhead"><h3>{t('Ghi chú vận hành', 'Operational Notes')}</h3></div>
            <div className="form-grid">
              <label className="field full">
                {t('Nội dung ghi chú', 'Note content')}
                <textarea rows={4} value={noteInput} onChange={e => setNoteInput(e.target.value)} />
              </label>
              <div className="row wrap inline full">
                <button
                  type="button"
                  className="btn primary"
                  disabled={!canManage}
                  onClick={() => {
                    void dataSource
                      .updateShift({
                        shiftId: shift.id,
                        expectedVersion: shift.version,
                        patch: { notes: noteInput },
                      })
                      .then(res => showToast(res.ok ? t('Đã lưu ghi chú ca.', 'Shift note saved.') : res.error.message, 'success'))
                  }}
                >
                  {t('Lưu ghi chú', 'Save note')}
                </button>
              </div>
            </div>
          </section>
        )}

        {tab === 'report' && (
          <section className="panel">
            <div className="subhead"><h3>{t('Báo cáo cuối phiên', 'End-of-shift Report')}</h3></div>
            <div className="row wrap inline">
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  void dataSource
                    .saveReportDraft({ shiftId: shift.id, patch: { status: 'submitted' } })
                    .then(res => {
                      showToast(res.ok ? t('Đã lưu bản nháp báo cáo.', 'Report draft saved.') : res.error.message, 'success')
                    })
                }}
              >
                {t('Lưu báo cáo mẫu', 'Save demo report')}
              </button>
            </div>
          </section>
        )}
      </div>
    </V40Dialog>
  )
}
