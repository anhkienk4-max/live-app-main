'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, format, startOfWeek } from 'date-fns'
import { enUS, vi } from 'date-fns/locale'
import { useTranslation } from '@/lib/i18n'
import {
  computeDayTimelineLayout, computeGroupedDayTimelineLayout, shiftsForGridDate, timeToMinutes, type TimelineOverflowBadge,
} from '@/lib/utils/timeGrid'
import { businessLocalDate, formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { formatWallTimeInTimezone } from '@/lib/utils/staffingSemantics'
import { hasPermission } from '@/lib/permissions'
import type { Brand, Platform, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { CalendarButton } from './CalendarControls'
import { CalendarOverflowDialog } from './CalendarOverflowDialog'
import { CalendarBrandMark } from './CalendarShiftDisplay'
import { ListView } from './ListView'
import styles from './calendarStyles'

const hourHeight = 40
const hours = Array.from({ length: 25 }, (_, hour) => hour)
type WeekItem = ReturnType<typeof shiftsForGridDate<Shift>>[number]

export function WeekView({
  currentDate, shifts, brands, platforms, registrations, users, currentUser, fullOnMobile, childOpen,
  onShiftClick, onEditShift, onDayClick, onClearFilters, onCreateShift,
}: {
  currentDate: Date
  shifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  registrations: ShiftRegistration[]
  users: User[]
  currentUser: User | null
  fullOnMobile: boolean
  childOpen: boolean
  onShiftClick: (shift: Shift) => void
  onEditShift: (shift: Shift) => void
  onDayClick: (date: Date) => void
  onClearFilters?: () => void
  onCreateShift: () => void
}) {
  const { t, language } = useTranslation()
  const locale = language === 'vi' ? vi : enUS
  const [grouped, setGrouped] = useState(true)
  const [now, setNow] = useState(() => new Date())
  const [overflow, setOverflow] = useState<TimelineOverflowBadge<WeekItem> | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const today = businessLocalDate(now)
  const time = formatWallTimeInTimezone(now)
  const week = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const day = addDays(startOfWeek(currentDate), index)
    const date = format(day, 'yyyy-MM-dd')
    return { day, date, entries: shiftsForGridDate(shifts, date) }
  }), [currentDate, shifts])
  const daysWithShifts = week.filter(item => item.entries.length > 0)
  const brandsById = new Map(brands.map(brand => [brand.id, brand]))
  const canEdit = hasPermission(currentUser, 'shifts.edit')
  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(interval)
  }, [])

  return (
    <div className={styles.stack}>
      <div className={styles.row} role="group" aria-label={language === 'vi' ? 'Cách hiển thị lịch tuần' : 'Week display'}>
        <CalendarButton aria-pressed={grouped} data-testid="calendar-week-grouped" onClick={() => setGrouped(true)}>
          {language === 'vi' ? 'Gộp ca' : 'Group shifts'}
        </CalendarButton>
        <CalendarButton aria-pressed={!grouped} data-testid="calendar-week-lanes" onClick={() => setGrouped(false)}>
          {language === 'vi' ? 'Tách ca' : 'Separate shifts'}
        </CalendarButton>
      </div>
      <div ref={scroller} className={`${styles.panel} ${styles.scroll} ${styles.weekScroll} ${fullOnMobile ? '' : styles.hideOnMobile}`}
        data-testid="calendar-week-scroller" role="region" aria-label={t('week') + ' · ICT'} tabIndex={0}>
        <div className={styles.weekInner}>
          <header className={styles.weekDays}>
            <div className={styles.zone}>ICT</div>
            {week.map(({ day, date, entries }) => (
              <button className={styles.dayhead} key={date} type="button" aria-current={date === today ? 'date' : undefined}
                aria-label={t('openDaySessions', { date: format(day, 'PP', { locale }) })} onClick={() => onDayClick(day)}>
                <strong>{format(day, 'd')}</strong>
                <span>{format(day, 'EEEE', { locale })}</span><span>{entries.length} {t('shifts')}</span>
              </button>
            ))}
          </header>
          <div className={styles.weekBody} style={{ height: 24 * hourHeight }}>
            <div>{hours.slice(0, 24).map(hour => (
              <time className={styles.hourLabel} key={hour} style={{ top: Math.max(7, hour * hourHeight) }}>{String(hour).padStart(2, '0')}:00</time>
            ))}</div>
            {week.map(({ date, entries }) => {
              const timeline = grouped ? computeGroupedDayTimelineLayout(entries, { hourHeight }) : computeDayTimelineLayout(entries, { hourHeight, maxLanes: 3 })
              return (
                <div key={date} className={date === today ? styles.todayColumn : undefined}>
                  {hours.map(hour => <div className={styles.hourLine} key={hour} style={{ top: hour * hourHeight }} />)}
                  {timeline.renderedShifts.map(item => {
                    const brand = brandsById.get(item.shift.brand_id)
                    const title = item.shift.title || brand?.name || item.shift.id
                    const label = `${title} · ${formatShiftTimeRange(item.shift)}`
                    return (
                      <button type="button" className={styles.event} data-tone={item.shift.status} key={`${item.id}:${item.topPx}`}
                        style={{ top: item.topPx, height: item.heightPx, left: `${item.leftPercent}%`, width: `${item.widthPercent}%` }}
                        aria-label={label} title={label} onClick={() => onShiftClick(item.shift)}>
                        <span className={styles.eventTitle}><CalendarBrandMark brand={brand} size={14} /><strong>{title}</strong></span>
                        <small>{item.start_time.slice(0, 5)}–{item.end_time.slice(0, 5)}</small>
                      </button>
                    )
                  })}
                  {timeline.overflowBadges.map(item => (
                    <button type="button" className={styles.event} key={item.id} data-testid={`week-overlap-${date}-${item.id}`}
                      style={{ top: item.topPx, height: item.heightPx, left: `${item.leftPercent}%`, width: `${item.widthPercent}%` }}
                      onClick={() => setOverflow(item)}>
                      <strong>{grouped ? item.count : `+${item.count}`} {t('shifts')}</strong><small>{item.timeLabel}</small>
                    </button>
                  ))}
                  {date === today && <div className={styles.nowLine} title={time} style={{ top: timeToMinutes(time) / 60 * hourHeight }} />}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      {!fullOnMobile && <div className={`${styles.mobileWeek} ${styles.panel}`}>
        {daysWithShifts.map(({ day, date, entries }) => (
          <section key={date}>
            <div className={styles.subhead}>
              <h3>{format(day, 'EEEE, dd/MM', { locale })}</h3>
              <CalendarButton onClick={() => onDayClick(day)}>{t('viewDetails')}</CalendarButton>
            </div>
            <ListView shifts={entries.map(item => item.shift)} brands={brands} platforms={platforms} users={users} registrations={registrations}
              continuationIds={new Set(entries.filter(item => item.continuation).map(item => item.id))} groupByDate={false} onShiftClick={onShiftClick} />
          </section>
        ))}
      </div>}
      {!daysWithShifts.length && <div className={`${styles.status} ${styles.row}`}>
        <span>{t('noShiftsScheduled')}</span>
        {onClearFilters ? <CalendarButton onClick={onClearFilters}>{t('resetFilters')}</CalendarButton>
          : canEdit && <CalendarButton onClick={onCreateShift}>{t('newShift')}</CalendarButton>}
      </div>}
      <CalendarOverflowDialog open={!childOpen} badge={overflow} brands={brands} platforms={platforms} users={users} registrations={registrations}
        currentUser={currentUser} onOpenChange={open => { if (!open) setOverflow(null) }} onShiftClick={onShiftClick} onEditShift={onEditShift} />
    </div>
  )
}
