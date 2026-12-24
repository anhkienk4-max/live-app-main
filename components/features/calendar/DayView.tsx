'use client'

import { addDays, format, startOfWeek } from 'date-fns'
import { enUS, vi } from 'date-fns/locale'
import type { Shift, Brand, Platform, User, ShiftRegistration, OperationalRole } from '@/lib/types/database.types'
import { useTranslation } from '@/lib/i18n'
import { computeDayTimelineLayout, shiftsForGridDate, timeToMinutes } from '@/lib/utils/timeGrid'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { hasPermission } from '@/lib/permissions'
import { CalendarButton } from './CalendarControls'
import { CalendarBrandMark } from './CalendarShiftDisplay'
import { ListView } from './ListView'
import styles from './calendarStyles'

interface DayViewProps {
  currentDate: Date
  shifts: Shift[]
  allShifts?: Shift[]
  onRegister?: (shiftId: string, role: OperationalRole, segmentId?: string) => Promise<void>
  brands: Brand[]
  platforms: Platform[]
  users: User[]
  registrations?: ShiftRegistration[]
  currentUser?: User | null
  onShiftClick?: (shift: Shift) => void
  onDateChange?: (date: Date) => void
  hasActiveFilters?: boolean
  onClearFilters?: () => void
  onCreateShift?: () => void
}

export function DayView({
  currentDate, shifts, allShifts = shifts, onRegister, brands, platforms, users, registrations = [], currentUser = null,
  onShiftClick, onDateChange, hasActiveFilters = false, onClearFilters, onCreateShift,
}: DayViewProps) {
  const { t, language } = useTranslation()
  const locale = language === 'vi' ? vi : enUS
  const date = format(currentDate, 'yyyy-MM-dd')
  const entries = shiftsForGridDate(shifts, date)
  const brandsById = new Map(brands.map(brand => [brand.id, brand]))
  const byBrand = new Map<string, typeof entries>()
  for (const item of entries) {
    const group = byBrand.get(item.shift.brand_id) ?? []
    group.push(item)
    byBrand.set(item.shift.brand_id, group)
  }
  const days = Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(currentDate), index))
  return (
    <section className={styles.stack} aria-label={t('day')}>
      {onDateChange && <div className={styles.dateStrip} role="group" aria-label={t('week')}>
        {days.map(day => <CalendarButton key={format(day, 'yyyy-MM-dd')} aria-pressed={format(day, 'yyyy-MM-dd') === date}
          onClick={() => onDateChange(day)}><span>{format(day, 'EEE', { locale })}</span><strong>{format(day, 'dd/MM')}</strong></CalendarButton>)}
      </div>}
      {entries.length > 0 && <section className={styles.panel}>
        <header className={styles.subhead}><h2>{language === 'vi' ? 'Timeline theo thương hiệu' : 'Timeline by brand'}</h2></header>
        <div className={styles.scroll} role="region" aria-label={t('shiftCalendar') + ' · ICT'} tabIndex={0}>
          <div className={styles.dayLine}>
            <div className={styles.dayTrack}>
              <strong>ICT</strong>
              <div className={styles.timeAxis}>{Array.from({ length: 13 }, (_, index) => (
                <time style={{ left: `${index / 12 * 100}%` }} key={index}>{String(index * 2).padStart(2, '0')}:00</time>
              ))}</div>
            </div>
            {[...byBrand.entries()].map(([brandId, brandEntries]) => {
              const brand = brandsById.get(brandId)
              const bars = computeDayTimelineLayout(brandEntries, { minimumMinutes: 0, maxLanes: Math.max(3, brandEntries.length) }).renderedShifts
              const lanes = Math.max(1, ...bars.map(item => item.lane + 1))
              return (
                <div className={styles.dayTrack} key={brandId}>
                  <strong><CalendarBrandMark brand={brand} size={16} />{brand?.name ?? '—'}</strong>
                  <div className={styles.timeAxis} style={{ height: lanes * 32 }}>
                    {bars.map(item => {
                      const left = timeToMinutes(item.start_time)
                      const end = item.end_time === '24:00' ? 1440 : timeToMinutes(item.end_time)
                      const title = item.shift.title || brand?.name || item.shift.id
                      const label = `${title} · ${formatShiftTimeRange(item.shift)}`
                      return (
                        <button key={`${item.id}:${item.start_time}`} type="button" className={styles.event} data-tone={item.shift.status}
                          style={{ left: `${left / 14.4}%`, width: `${Math.max(end - left, 0) / 14.4}%`, top: item.lane * 32 + 4, height: 24 }}
                          onClick={() => onShiftClick?.(item.shift)} title={label} aria-label={label}>
                          <strong>{title}</strong>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>}
      <section className={styles.panel}>
        <header className={styles.subhead}><h2>{format(currentDate, 'EEEE, dd/MM/yyyy', { locale })} · {entries.length} {t('shifts')}</h2></header>
        {entries.length > 0
          ? <ListView shifts={entries.map(item => item.shift)} brands={brands} platforms={platforms} users={users}
              currentUser={currentUser} registrations={registrations} allShifts={allShifts} onRegister={onRegister} onShiftClick={onShiftClick}
              continuationIds={new Set(entries.filter(item => item.continuation).map(item => item.id))} groupByDate={false} />
          : <div className={`${styles.status} ${styles.row}`}>
              <p>{t('noShiftsScheduled')}</p>
              {hasActiveFilters ? <CalendarButton onClick={onClearFilters}>{t('resetFilters')}</CalendarButton>
                : hasPermission(currentUser, 'shifts.edit') && <CalendarButton onClick={onCreateShift}>{t('newShift')}</CalendarButton>}
            </div>}
      </section>
    </section>
  )
}
