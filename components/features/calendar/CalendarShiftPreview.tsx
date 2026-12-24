'use client'

import { ExternalLink } from 'lucide-react'
import { useTranslation } from '@/lib/i18n'
import type { Brand, Platform, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { formatWallTimeInTimezone } from '@/lib/utils/staffingSemantics'
import { agencyDisplayLabel, executionSourceDisplayLabel, shiftSourceWarning } from '@/lib/utils/executionSource'
import { CalendarButton, CalendarDialog } from './CalendarControls'
import { CalendarShiftBrand, CalendarShiftStaffing, CalendarShiftStatus } from './CalendarShiftDisplay'
import styles from './calendarStyles'

export function CalendarShiftPreview({ open, onOpenChange, shift, brand, platform, users, registrations, onDetails, onEdit }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  shift: Shift
  brand?: Brand
  platform?: Platform
  users: User[]
  registrations: ShiftRegistration[]
  onDetails: () => void
  onEdit?: () => void
}) {
  const { t, language } = useTranslation()
  const warning = shiftSourceWarning(shift, language)
  const segments = shift.persisted_staffing_segments ?? []
  return (
    <CalendarDialog open={open} onOpenChange={onOpenChange} title={shift.title || brand?.name || shift.id}
      drawer testId="shift-preview-drawer" footer={<>
        {onEdit && <CalendarButton onClick={onEdit}>{t('edit')}</CalendarButton>}
        <CalendarButton kind="primary" onClick={onDetails}><ExternalLink aria-hidden="true" />{t('viewDetails')}</CalendarButton>
      </>}>
      <div className={styles.stack}>
        <div className={styles.toolbar}>
          <CalendarShiftBrand shift={shift} brand={brand} platform={platform} />
          <CalendarShiftStatus status={shift.status} />
        </div>
        <div className={styles.hint}>{shift.date} · {formatShiftTimeRange(shift)} · ICT</div>
        {(shift.agency_code || shift.execution_source) && <p className={styles.hint}>{[agencyDisplayLabel(shift.agency_code), executionSourceDisplayLabel(shift.execution_source, language)].filter(Boolean).join(' · ')}</p>}
        {warning && <p className={styles.hint} role="status">{warning}</p>}
        <section className={styles.panel}>
          <header className={styles.subhead}><h3>{t('staffing')}</h3></header>
          <div className={styles.status}>
            <CalendarShiftStaffing shift={shift} users={users} registrations={registrations} showNames />
          </div>
          {segments.map(item => (
            <div className={styles.agendaItem} key={item.id}>
              <div className={styles.agendaMain}>
                <strong>K{String(item.segment_index).padStart(2, '0')} · {formatWallTimeInTimezone(item.start_at, shift.timezone)} – {formatWallTimeInTimezone(item.end_at, shift.timezone)}</strong>
                <span className={styles.hint}>{t('host')} {item.required_host_count} · {t('support')} {item.required_support_count} · {t('technical')} {item.required_technical_count}</span>
              </div>
            </div>
          ))}
        </section>
        {shift.product_notes && <p className={styles.hint}>{shift.product_notes}</p>}
      </div>
    </CalendarDialog>
  )
}
