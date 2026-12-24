'use client'

import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { X } from 'lucide-react'
import { useTranslation } from '@/lib/i18n'
import { PAGE_SIZES, pageRange, readPageSize, type PageSize } from '@/lib/utils/pagination'
import styles from './calendarStyles'

export function CalendarButton({ kind, className, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: 'primary' | 'danger'
}) {
  return <button type={type} data-kind={kind} className={[styles.button, className].filter(Boolean).join(' ')} {...props} />
}

export function CalendarDialog({ open, onOpenChange, title, children, footer, drawer = false, testId }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
  drawer?: boolean
  testId?: string
}) {
  const { t } = useTranslation()
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={styles.backdrop} />
        <Dialog.Popup className={drawer ? `${styles.dialog} ${styles.drawer}` : styles.dialog} data-testid={testId}>
          <div className={styles.subhead}>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close render={<CalendarButton className={styles.buttonIcon} aria-label={t('close')} />}>
              <X aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className={styles.dialogBody}>{children}</div>
          {footer && <div className={styles.dialogFooter}>{footer}</div>}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function CalendarLoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t, language } = useTranslation()
  const code = error instanceof Error ? error.message : ''
  const session = ['LIST_IDENTITY_CHANGED', 'LIST_IDENTITY_UNAVAILABLE', 'AUTHENTICATION_REQUIRED', 'AUTH_REQUIRED'].includes(code)
  const vi = language === 'vi'
  const message = session
    ? (vi ? 'Phiên đã thay đổi. Tải lại trang để xác nhận phiên hiện tại.' : 'Your session changed. Reload to confirm the current session.')
    : code === 'LIST_READ_TIMEOUT'
      ? (vi ? 'Đọc dữ liệu lịch quá thời gian chờ.' : 'The calendar read timed out.')
      : code === 'PERMISSION_DENIED'
        ? t('permissionDenied')
        : (vi ? 'Không thể đọc dữ liệu lịch. Vui lòng thử lại.' : 'Calendar data could not be read. Please retry.')
  return (
    <div className={`${styles.status} ${styles.error}`} role="alert" data-error-code={/^[A-Z][A-Z_0-9]+$/.test(code) ? code : undefined}>
      <div className={styles.toolbar}>
        <span>{message}</span>
        <CalendarButton onClick={session ? () => window.location.reload() : onRetry}>{t('tryAgain')}</CalendarButton>
      </div>
    </div>
  )
}

export function CalendarPager({ page, pageSize, total, onPageChange, onPageSizeChange }: {
  page: number
  pageSize: PageSize
  total: number
  onPageChange: (page: number) => void
  onPageSizeChange?: (size: PageSize) => void
}) {
  const { t } = useTranslation()
  const range = pageRange(total, page, pageSize)
  return (
    <div className={styles.pager} data-testid="history-pagination">
      <span aria-live="polite">{t('showingRecords', { from: range.from, to: range.to, total })}</span>
      <div className={styles.row}>
        {onPageSizeChange && <select aria-label={t('recordsPerPage')} className={styles.control} value={pageSize} onChange={event => onPageSizeChange(readPageSize(event.target.value, pageSize))}>
          {PAGE_SIZES.map(size => <option value={size} key={size}>{size}</option>)}
        </select>}
        <CalendarButton aria-label={t('firstPage')} disabled={range.page <= 1} onClick={() => onPageChange(1)}>«</CalendarButton>
        <CalendarButton aria-label={t('previousPage')} disabled={range.page <= 1} onClick={() => onPageChange(range.page - 1)}>‹</CalendarButton>
        <span>{t('pageOf', { page: range.page, totalPages: range.totalPages })}</span>
        <CalendarButton aria-label={t('nextPage')} disabled={range.page >= range.totalPages} onClick={() => onPageChange(range.page + 1)}>›</CalendarButton>
        <CalendarButton aria-label={t('lastPage')} disabled={range.page >= range.totalPages} onClick={() => onPageChange(range.totalPages)}>»</CalendarButton>
      </div>
    </div>
  )
}
