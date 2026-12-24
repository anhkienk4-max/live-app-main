'use client'

import { addDays, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, startOfMonth, startOfWeek } from 'date-fns'
import { enUS, vi } from 'date-fns/locale'
import type { Brand, Platform, Shift, ShiftRegistration } from '@/lib/types/database.types'
import { businessLocalDate } from '@/lib/utils/shiftUtils'
import { useTranslation } from '@/lib/i18n'
import { CalendarBrandMark } from './CalendarShiftDisplay'
import styles from './calendarStyles'

interface MonthViewProps {
  currentDate: Date
  shifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  registrations?: ShiftRegistration[]
  onShiftClick?: (shift: Shift) => void
  onDayClick?: (date: Date) => void
  compact?: boolean
  complete?: boolean
}

export const MONTH_VISIBLE_EVENT_LIMITS = {
  narrow: 1,
  medium: 2,
  large: 3,
} as const

export function shiftsForCalendarDate(shifts: Shift[], date: Date) {
  const dateValue = format(date, 'yyyy-MM-dd')
  const previousDate = format(addDays(date, -1), 'yyyy-MM-dd')
  return shifts
    .filter(shift => {
      if (shift.date === dateValue) return true
      const overnight = Boolean(
        shift.crosses_midnight ||
        shift.end_date === dateValue ||
        (shift.end_time < shift.start_time && shift.end_time > '00:00'),
      )
      return shift.date === previousDate && overnight
    })
    .sort((left, right) =>
      left.start_time.localeCompare(right.start_time) ||
      (left.title || left.id).localeCompare(right.title || right.id),
    )
}

export function MonthView({
  currentDate, shifts, brands, platforms, onShiftClick, onDayClick, compact = false, complete = true,
}: MonthViewProps) {
  const { language, t } = useTranslation()
  const locale = language === 'vi' ? vi : enUS
  const monthStart = startOfMonth(currentDate)
  const days = eachDayOfInterval({ start: startOfWeek(monthStart), end: endOfWeek(endOfMonth(monthStart)) })
  const today = businessLocalDate()
  const byBrand = new Map(brands.map(brand => [brand.id, brand]))
  const byPlatform = new Map(platforms.map(platform => [platform.id, platform]))
  const limit = MONTH_VISIBLE_EVENT_LIMITS.large
  return (
    <div className={`${styles.panel} ${styles.monthGrid} ${compact ? styles.monthCompact : styles.monthWide}`}
      data-testid={compact ? 'calendar-compact-month-grid' : undefined} aria-busy={!complete}>
      {days.slice(0, 7).map(day => <div className={styles.monthLabel} key={format(day, 'yyyy-MM-dd')}>{format(day, 'EEE', { locale })}</div>)}
      {days.map(day => {
        const date = format(day, 'yyyy-MM-dd')
        const entries = shiftsForCalendarDate(shifts, day)
        const count = entries.length
        const todayCell = date === today
        const label = t('openDaySessions', { date: format(day, 'PP', { locale }) })
        return (
          <div key={date} className={styles.monthCell} data-outside={!isSameMonth(day, monthStart)} data-today={todayCell}
            data-testid={compact ? undefined : `calendar-day-${date}`}>
            <button type="button" className={styles.monthCount} onClick={() => onDayClick?.(day)} disabled={!complete}
              aria-current={todayCell ? 'date' : undefined} aria-label={`${label} · ${complete ? `${count} ${t('shifts')}` : t('loading')}`}
              data-testid={compact ? `calendar-compact-day-${date}` : `calendar-day-open-${date}`} data-count={complete ? count : undefined}>
              <strong>{format(day, 'd')}</strong>
              {compact ? <span>{complete ? count : '…'}</span> : count > 0 && <span>{count} {t('shifts')}</span>}
            </button>
            {!compact && entries.slice(0, limit).map(shift => {
              const brand = byBrand.get(shift.brand_id)
              const platform = byPlatform.get(shift.platform_id)
              const time = shift.date === date ? shift.start_time.slice(0, 5) : '00:00'
              const title = [time, shift.title, brand?.name, platform?.name, t(shift.status === 'live' ? 'liveStatus' : shift.status)].filter(Boolean).join(' · ')
              return (
                <button type="button" className={styles.monthItem} key={shift.id} title={title} aria-label={title}
                  onClick={() => onShiftClick ? onShiftClick(shift) : onDayClick?.(day)} data-testid={`calendar-event-${shift.id}`}>
                  <CalendarBrandMark brand={brand} size={15} /><span>{time} · {brand?.name ?? shift.title ?? '—'}</span>
                </button>
              )
            })}
            {!compact && count > limit && (
              <button type="button" className={styles.hint} onClick={() => onDayClick?.(day)} data-testid={`calendar-more-large-${date}`}>
                {t('moreSessions', { count: count - limit })}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
