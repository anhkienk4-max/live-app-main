'use client'

import { useState, type CSSProperties } from 'react'
import Image from 'next/image'
import { getShiftRoleCapacities } from '@/lib/services/dataService'
import { useTranslation } from '@/lib/i18n'
import { resolveStaffingLabelsForRole } from '@/lib/utils/staffingResolver'
import type { Brand, OperationalRole, Platform, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import styles from './calendarStyles'

const roleCodes: Record<OperationalRole, string> = { host: 'H', support: 'S', technical: 'T' }

export function CalendarBrandMark({ brand, size = 22 }: { brand?: Brand; size?: number }) {
  const [unavailable, setUnavailable] = useState<string>()
  const name = brand?.name ?? ''
  const logo = brand?.logo_url
  const image = logo && logo !== unavailable && /^\/brand-assets\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:png|webp|jpg|jpeg|svg)$/i.test(logo) ? logo : null
  const initials = name.trim().split(/\s+/u).slice(0, 2).map(word => word[0]).join('').toUpperCase() || '–'
  return (
    <span className={styles.mark} aria-hidden="true" style={{ '--mark-size': `${size}px` } as CSSProperties}>
      {image ? <Image src={image} alt="" width={size} height={size} unoptimized onError={() => setUnavailable(image)} /> : initials}
    </span>
  )
}

export function CalendarShiftStatus({ status }: { status: Shift['status'] }) {
  const { t } = useTranslation()
  return <span className={styles.badge} data-tone={status}>{t(status === 'live' ? 'liveStatus' : status)}</span>
}

export function CalendarShiftStaffing({ shift, registrations, users = [], showNames = false }: {
  shift: Shift
  registrations: ShiftRegistration[]
  users?: User[]
  showNames?: boolean
}) {
  const { t } = useTranslation()
  const shiftRegistrations = registrations.filter(row => row.shift_id === shift.id)
  return (
    <div className={styles.row}>
      {getShiftRoleCapacities(shift, shiftRegistrations).map(capacity => {
        const label = `${t(capacity.role)} · ${capacity.approved}/${capacity.required}${capacity.pending ? ` · ${capacity.pending} ${t('pending')}` : ''}`
        const people = showNames
          ? resolveStaffingLabelsForRole(shift, shiftRegistrations, users, capacity.role, t).filter(person => !person.isUnassigned)
          : []
        return (
          <div key={capacity.role} className={styles.row}>
            <span className={styles.badge} data-tone={capacity.remaining > 0 ? 'short' : 'completed'} title={label} aria-label={label}>
              {roleCodes[capacity.role]} {capacity.approved}/{capacity.required}
            </span>
            {people.map(person => (
              <span key={person.id} className={`${styles.hint} ${styles.row}`}>
                {person.avatarUrl && <Image unoptimized className={styles.avatar} src={person.avatarUrl} width={17} height={17} alt="" />}
                {person.name}{person.isImportedOnly && <small>({t('scheduleStaffingName')})</small>}
              </span>
            ))}
          </div>
        )
      })}
    </div>
  )
}

export function CalendarShiftBrand({ brand, platform, shift }: { brand?: Brand; platform?: Platform; shift: Shift }) {
  return (
    <div className={styles.row}>
      <CalendarBrandMark brand={brand} />
      <div>
        <strong>{brand?.name ?? '—'}</strong>
        <div className={styles.hint}>{[platform?.name, shift.studio].filter(Boolean).join(' · ') || '—'}</div>
      </div>
    </div>
  )
}
