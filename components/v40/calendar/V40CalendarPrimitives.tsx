'use client'

import * as React from 'react'
import type { Brand, Shift, ShiftRegistration } from '@/lib/types/database.types'
import {
  V40IconAlertTriangle,
  V40IconCalendar,
  V40IconChevronLeft,
  V40IconChevronRight,
  V40IconChevronsLeft,
  V40IconChevronsRight,
  V40IconClose,
  V40IconRefresh,
} from '@/components/v40/V40Icons'
import {
  formatStaffingSummary,
  isShiftMissingStaff,
  resolveBrandPalette,
  resolveEventTone,
  safeBrandLogoUrl,
} from '@/lib/calendar/v40CalendarUtils'

export function V40BrandMark({
  brandId,
  brand,
  size = 'normal',
}: {
  brandId: string
  brand?: Brand
  size?: 'mini' | 'normal' | 'large'
}) {
  const [failed, setFailed] = React.useState(false)
  const logoUrl = !failed ? safeBrandLogoUrl(brand?.logo_url) : null
  const palette = resolveBrandPalette(brandId, brand)
  const sizeClass = size === 'mini' ? ' mini' : size === 'large' ? ' large' : ''

  if (logoUrl) {
    return (
      <span className={`brand-mark${sizeClass}`} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={logoUrl}
          alt={brand?.name || ''}
          onError={() => setFailed(true)}
          style={{ width: '100%', height: '100%', objectFit: 'contain' }}
        />
      </span>
    )
  }

  return (
    <span
      className={`brand-mark brand-initial${sizeClass}`}
      aria-hidden="true"
      style={
        {
          '--brand-bg': palette.bg,
          '--brand-ink': palette.ink,
        } as React.CSSProperties
      }
    >
      <span>{palette.initials}</span>
    </span>
  )
}

export function V40BrandInline({ brandId, brand }: { brandId: string; brand?: Brand }) {
  return (
    <span className="brand-inline">
      <V40BrandMark brandId={brandId} brand={brand} size="mini" />
      <span>{brand?.name || '—'}</span>
    </span>
  )
}

export function V40BrandStack({
  items,
  max = 3,
}: {
  items: Array<{ brandId: string; brand?: Brand }>
  max?: number
}) {
  const seen = new Set<string>()
  const unique: Array<{ brandId: string; brand?: Brand }> = []
  for (const item of items) {
    if (seen.has(item.brandId)) continue
    seen.add(item.brandId)
    unique.push(item)
  }
  const shown = unique.slice(0, max)
  const extra = unique.length - shown.length
  return (
    <span className="brand-stack">
      {shown.map(item => (
        <V40BrandMark key={item.brandId} brandId={item.brandId} brand={item.brand} size="mini" />
      ))}
      {extra > 0 && <span className="brand-extra">+{extra}</span>}
    </span>
  )
}

export function V40StatusBadge({
  shift,
  language = 'vi',
}: {
  shift: Pick<Shift, 'status'>
  language?: 'vi' | 'en'
}) {
  const tone = resolveEventTone(shift as Shift, false)
  const labels: Record<string, { vi: string; en: string }> = {
    scheduled: { vi: 'Đã lên lịch', en: 'Scheduled' },
    preparing: { vi: 'Chuẩn bị', en: 'Preparing' },
    live: { vi: 'Đang live', en: 'Live' },
    paused: { vi: 'Tạm dừng', en: 'Paused' },
    completed: { vi: 'Hoàn thành', en: 'Completed' },
    cancelled: { vi: 'Đã hủy', en: 'Cancelled' },
  }
  const label = labels[shift.status]?.[language] ?? shift.status
  return (
    <span className={`badge ${tone}`}>
      <i aria-hidden="true" />
      {label}
    </span>
  )
}

export function V40PlatformBadge({ platformName }: { platformName?: string }) {
  const label = platformName || '—'
  const isShopee = label.toLowerCase().startsWith('shopee')
  return (
    <span className={`platform${isShopee ? ' shopee' : ''}`}>
      <i aria-hidden="true">{isShopee ? 'S' : '♪'}</i>
      {label}
    </span>
  )
}

export function V40StaffBadge({
  shift,
  registrations,
  language = 'vi',
}: {
  shift: Shift
  registrations: ShiftRegistration[]
  language?: 'vi' | 'en'
}) {
  const missing = isShiftMissingStaff(shift, registrations)
  const summary = formatStaffingSummary(shift, registrations)
  if (summary === '0/0/0') {
    return (
      <span className="badge" title={language === 'vi' ? 'Ca không yêu cầu nhân sự ADA' : 'No ADA staffing required'}>
        {language === 'vi' ? 'Không yêu cầu NS' : 'No staff req.'}
      </span>
    )
  }
  return <span className={`badge${missing ? ' short' : ''}`}>{summary}</span>
}

export function V40Legend({ language = 'vi' }: { language?: 'vi' | 'en' }) {
  return (
    <div className="legend">
      <span>
        <i className="planned" /> {language === 'vi' ? 'Đã lên lịch' : 'Scheduled'}
      </span>
      <span>
        <i className="preparing" /> {language === 'vi' ? 'Chuẩn bị' : 'Preparing'}
      </span>
      <span>
        <i className="paused" /> {language === 'vi' ? 'Tạm dừng' : 'Paused'}
      </span>
      <span>
        <i className="live" /> {language === 'vi' ? 'Đang live' : 'Live'}
      </span>
      <span>
        <i className="done" /> {language === 'vi' ? 'Hoàn thành' : 'Completed'}
      </span>
      <span>
        <i className="short" /> {language === 'vi' ? 'Thiếu nhân sự' : 'Needs staff'}
      </span>
      <span>
        <i className="cancelled" /> {language === 'vi' ? 'Đã hủy' : 'Cancelled'}
      </span>
    </div>
  )
}

export function V40Notice({
  tone = 'info',
  children,
  testId,
}: {
  tone?: 'info' | 'warning'
  children: React.ReactNode
  testId?: string
}) {
  return (
    <div className={`notice${tone === 'warning' ? ' warning' : ''}`} role="status" data-testid={testId}>
      {tone === 'warning' ? <V40IconAlertTriangle /> : <V40IconInfo />}
      <div>{children}</div>
    </div>
  )
}

export function V40Empty({
  title,
  hint,
  action,
  testId,
}: {
  title: string
  hint?: string
  action?: React.ReactNode
  testId?: string
}) {
  return (
    <div className="empty" data-testid={testId}>
      <V40IconCalendar />
      <b>{title}</b>
      {hint && <span>{hint}</span>}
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
  language = 'vi',
}: {
  page: number
  pageSize: number
  total: number
  onPageChange: (nextPage: number) => void
  onPageSizeChange?: (nextSize: number) => void
  language?: 'vi' | 'en'
}) {
  const last = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.max(1, Math.min(page, last))
  const firstItem = total === 0 ? 0 : (safePage - 1) * pageSize + 1
  const lastItem = Math.min(total, safePage * pageSize)

  return (
    <div className="pager">
      <span>
        {firstItem}–{lastItem} / {total} {language === 'vi' ? 'bản ghi' : 'records'}
      </span>
      <div className="row">
        {onPageSizeChange && (
          <label className="row" style={{ gap: 6 }}>
            <span className="only-desktop">{language === 'vi' ? 'Dòng/trang' : 'Rows/page'}</span>
            <select
              className="control"
              aria-label={language === 'vi' ? 'Dòng trên mỗi trang' : 'Rows per page'}
              value={pageSize}
              onChange={e => onPageSizeChange(Number(e.target.value))}
            >
              {[10, 20, 50, 100].map(size => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="btn icon small"
          aria-label={language === 'vi' ? 'Trang đầu' : 'First page'}
          disabled={safePage <= 1}
          onClick={() => onPageChange(1)}
        >
          <V40IconChevronsLeft />
        </button>
        <button
          type="button"
          className="btn icon small"
          aria-label={language === 'vi' ? 'Trang trước' : 'Previous page'}
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
        >
          <V40IconChevronLeft />
        </button>
        <button
          type="button"
          className="btn icon small"
          aria-label={language === 'vi' ? 'Trang sau' : 'Next page'}
          disabled={safePage >= last}
          onClick={() => onPageChange(safePage + 1)}
        >
          <V40IconChevronRight />
        </button>
        <button
          type="button"
          className="btn icon small"
          aria-label={language === 'vi' ? 'Trang cuối' : 'Last page'}
          disabled={safePage >= last}
          onClick={() => onPageChange(last)}
        >
          <V40IconChevronsRight />
        </button>
      </div>
    </div>
  )
}

export function V40Dialog({
  open,
  onOpenChange,
  title,
  subtitle,
  brandId,
  brand,
  variant = 'modal',
  rootLabel = 'Lịch ca',
  footer,
  testId,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  subtitle?: React.ReactNode
  brandId?: string
  brand?: Brand
  variant?: 'modal' | 'drawer' | 'working'
  rootLabel?: string
  footer?: React.ReactNode
  testId?: string
  children: React.ReactNode
}) {
  const titleId = React.useId()

  React.useEffect(() => {
    if (!open) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onOpenChange(false)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onOpenChange])

  if (!open) return null

  const dialogClass =
    variant === 'drawer' ? 'v40-cal-dialog is-drawer' : variant === 'working' ? 'v40-cal-dialog is-working' : 'v40-cal-dialog'

  return (
    <div
      className={`v40-cal-dialog-backdrop${variant === 'drawer' ? ' is-drawer' : ''}`}
      onMouseDown={e => {
        if (e.target === e.currentTarget) onOpenChange(false)
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={testId}
        className={dialogClass}
      >
        <div className="v40-cal-dialog-head">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              {brandId && <V40BrandMark brandId={brandId} brand={brand} size="large" />}
              <h2 id={titleId} data-slot="dialog-title">
                {title}
              </h2>
            </div>
            {subtitle && <p className="hint">{subtitle}</p>}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flex: 'none' }}>
            <button
              type="button"
              className="btn ghost small root-return"
              aria-label={`Về ${rootLabel}`}
              onClick={() => onOpenChange(false)}
            >
              <V40IconChevronLeft />
              <span className="only-desktop">Về {rootLabel}</span>
            </button>
            <button
              type="button"
              className="btn icon ghost"
              aria-label="Close"
              onClick={() => onOpenChange(false)}
            >
              <V40IconClose />
            </button>
          </div>
        </div>
        <div className="v40-cal-dialog-body">{children}</div>
        {footer && <div className="v40-cal-dialog-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function V40CalendarSkeleton() {
  return (
    <div className="panel" style={{ padding: 16 }} data-testid="content-skeleton" aria-busy="true">
      <div style={{ display: 'grid', gap: 10 }}>
        <div className="v40-cal-skel" style={{ height: 34, width: '40%' }} />
        <div className="v40-cal-skel" style={{ height: 320, width: '100%' }} />
      </div>
    </div>
  )
}

export function V40CalendarError({
  error,
  onRetry,
  language = 'vi',
}: {
  error: unknown
  onRetry: () => void
  language?: 'vi' | 'en'
}) {
  const message =
    error instanceof Error && error.message
      ? error.message
      : language === 'vi'
        ? 'Không thể tải dữ liệu lịch.'
        : 'Unable to load calendar data.'
  return (
    <div className="panel" style={{ padding: 20, marginBottom: 12 }} role="alert" data-testid="page-load-error">
      <div className="empty" style={{ padding: 16 }}>
        <V40IconAlertTriangle />
        <b>{language === 'vi' ? 'Lỗi tải dữ liệu' : 'Failed to load data'}</b>
        <span>{message}</span>
        <button type="button" className="btn primary small" onClick={onRetry}>
          <V40IconRefresh />
          {language === 'vi' ? 'Thử lại' : 'Retry'}
        </button>
      </div>
    </div>
  )
}

export function V40IconDownload() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  )
}

export function V40IconInfo() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  )
}

export function V40IconMoreHorizontal() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
      <circle cx="5" cy="12" r="1" />
    </svg>
  )
}
