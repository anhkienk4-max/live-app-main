'use client'

import * as React from 'react'
import { format } from 'date-fns'
import type { Brand, OperationalRole, Platform, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { ShiftRegistrationActions } from '@/components/features/calendar/ShiftRegistrationActions'
import { useTranslation } from '@/lib/i18n'
import { resolveStaffingLabelsForRole } from '@/lib/utils/staffingResolver'
import {
  buildDayEntries,
  computeMonthGridDates,
  computeWeekGridDates,
  formatDateDayMonth,
  formatDateVn,
  formatMinutes,
  formatTimeRangeWithNextDay,
  isShiftMissingStaff,
  layoutWeekItems,
  parseTimeToMinutes,
  resolveEventTone,
  weekdayName,
  weekScale,
  type V40WeekDensity,
} from '@/lib/calendar/v40CalendarUtils'
import {
  V40BrandMark,
  V40BrandStack,
  V40Empty,
  V40IconInfo,
  V40Legend,
  V40Pager,
  V40PlatformBadge,
  V40StaffBadge,
  V40StatusBadge,
} from './V40CalendarPrimitives'

const WEEKDAYS_HEADER_VI = ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']
const WEEKDAYS_HEADER_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function V40MonthView({
  currentDate,
  todayStr,
  shifts,
  brands,
  platforms,
  registrations,
  language = 'vi',
  onShiftClick,
  onDayClick,
}: {
  currentDate: Date
  todayStr: string
  shifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  registrations: ShiftRegistration[]
  language?: 'vi' | 'en'
  onShiftClick: (shift: Shift) => void
  onDayClick: (dateStr: string) => void
}) {
  const monthPrefix = format(currentDate, 'yyyy-MM')
  const cells = React.useMemo(() => computeMonthGridDates(currentDate), [currentDate])
  const brandsById = React.useMemo(() => new Map(brands.map(b => [b.id, b])), [brands])
  const platformsById = React.useMemo(() => new Map(platforms.map(p => [p.id, p])), [platforms])
  const headers = language === 'vi' ? WEEKDAYS_HEADER_VI : WEEKDAYS_HEADER_EN

  return (
    <>
      {/* Desktop/Tablet 7-column Month Grid */}
      <div className="panel month-grid" data-testid="calendar-full-month-view">
        {headers.map(day => (
          <div key={day} className="month-label">
            {day}
          </div>
        ))}
        {cells.map(dateStr => {
          const entries = buildDayEntries(shifts, dateStr)
          const count = entries.length
          const isOutside = !dateStr.startsWith(monthPrefix)
          const isToday = dateStr === todayStr
          const shortCount = entries.filter(e => isShiftMissingStaff(e.shift, registrations)).length
          return (
            <div
              key={dateStr}
              role="button"
              tabIndex={0}
              data-testid={`calendar-day-${dateStr}`}
              className={`month-cell${isToday ? ' today' : ''}${isOutside ? ' outside' : ''}`}
              aria-label={`${weekdayName(dateStr, language)} ${formatDateVn(dateStr)} · ${count} ${language === 'vi' ? 'ca' : 'shifts'}`}
              onClick={() => onDayClick(dateStr)}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onDayClick(dateStr)
                }
              }}
            >
              <span className="month-count">
                <b data-testid={`calendar-day-open-${dateStr}`}>{dateStr.slice(8, 10)}</b>
                {count > 0 && <span>{count} {language === 'vi' ? 'ca' : 'shifts'}</span>}
              </span>
              {entries.slice(0, 2).map(entry => {
                const brand = brandsById.get(entry.shift.brand_id)
                const platform = platformsById.get(entry.shift.platform_id)
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className="month-item"
                    data-testid={`calendar-event-${entry.shift.id}`}
                    title={`${entry.shift.start_time.slice(0, 5)} – ${entry.shift.end_time.slice(0, 5)} · ${brand?.name || ''} · ${platform?.name || ''}`}
                    onClick={e => {
                      e.stopPropagation()
                      onShiftClick(entry.shift)
                    }}
                  >
                    <V40BrandMark brandId={entry.shift.brand_id} brand={brand} size="mini" />
                    <span data-calendar-field="time">{formatMinutes(entry.start)}</span> ·{' '}
                    <span data-calendar-field="brand">{brand?.name || entry.shift.title || 'Ca'}</span>
                    <span data-calendar-field="platform" className="hidden" aria-hidden="true">
                      {platform?.name || ''}
                    </span>
                    <span data-calendar-field="status" className="hidden" aria-hidden="true">
                      {entry.shift.status}
                    </span>
                  </button>
                )
              })}
              {count > 2 && (
                <span className="hint" data-testid={`calendar-more-large-${dateStr}`}>
                  +{count - 2} {language === 'vi' ? 'ca' : 'more'}
                  {shortCount > 0 ? ` · ${shortCount} ${language === 'vi' ? 'thiếu' : 'short'}` : ''}
                </span>
              )}
            </div>
          )
        })}
      </div>

      {/* Mobile Month Summary List (<=760px mirrors V40 HTML .month-summary) */}
      <div className="panel month-summary" data-testid="calendar-mobile-month-summary">
        {cells
          .filter(d => d.startsWith(monthPrefix))
          .map(dateStr => {
            const entries = buildDayEntries(shifts, dateStr)
            const shortCount = entries.filter(e => isShiftMissingStaff(e.shift, registrations)).length
            return (
              <button
                key={dateStr}
                type="button"
                className="month-day"
                data-testid={`calendar-mobile-day-${dateStr}`}
                onClick={() => onDayClick(dateStr)}
              >
                <strong>{formatDateDayMonth(dateStr)}</strong>
                <span>
                  {weekdayName(dateStr, language)}
                  {dateStr === todayStr ? (language === 'vi' ? ' · Hôm nay' : ' · Today') : ''}
                </span>
                <span className="quick-summary">
                  {entries.length} {language === 'vi' ? 'ca' : 'shifts'}
                  {shortCount > 0 ? ` · ${shortCount} ${language === 'vi' ? 'thiếu' : 'short'}` : ''}
                  {entries.length > 0 && (
                    <V40BrandStack
                      items={entries.map(e => ({
                        brandId: e.shift.brand_id,
                        brand: brandsById.get(e.shift.brand_id),
                      }))}
                    />
                  )}
                </span>
              </button>
            )
          })}
      </div>
    </>
  )
}

export function V40WeekView({
  currentDate,
  todayStr,
  shifts,
  brands,
  platforms,
  registrations,
  grouped,
  density,
  language = 'vi',
  onDayHeaderClick,
  onShiftClick,
  onGroupClick,
}: {
  currentDate: Date
  todayStr: string
  shifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  registrations: ShiftRegistration[]
  grouped: boolean
  density: V40WeekDensity
  language?: 'vi' | 'en'
  onDayHeaderClick: (dateStr: string) => void
  onShiftClick: (shift: Shift) => void
  onGroupClick: (dateStr: string, groupKey: string) => void
}) {
  const dates = React.useMemo(() => computeWeekGridDates(currentDate), [currentDate])
  const brandsById = React.useMemo(() => new Map(brands.map(b => [b.id, b])), [brands])
  const platformsById = React.useMemo(() => new Map(platforms.map(p => [p.id, p])), [platforms])

  const now = new Date()
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const marks = React.useMemo(
    () =>
      Array.from({ length: 25 }, (_, i) => i * 60).filter(
        m => density === 'full' || m === 0 || m === 1440 || (m >= 360 && m <= 1380),
      ),
    [density],
  )
  const bodyHeight = weekScale(1440, density) + 2

  return (
    <>
      {/* Desktop/Tablet 7-Day Hourly Week Grid */}
      <div
        className="panel week-scroll"
        data-testid="calendar-week-scroller"
        aria-label={language === 'vi' ? 'Lịch tuần theo giờ ICT' : 'Weekly ICT Schedule'}
      >
        <div className="week-inner">
          <div className="week-days">
            <div className="zone">ICT</div>
            {dates.map(dateStr => {
              const count = buildDayEntries(shifts, dateStr).length
              const isToday = dateStr === todayStr
              return (
                <button
                  key={dateStr}
                  type="button"
                  className={`dayhead${isToday ? ' today' : ''}`}
                  aria-label={`${language === 'vi' ? 'Mở' : 'Open'} ${weekdayName(dateStr, language)} ${formatDateVn(dateStr)}`}
                  onClick={() => onDayHeaderClick(dateStr)}
                >
                  <strong>{dateStr.slice(8, 10)}</strong>
                  <span>
                    {weekdayName(dateStr, language)}
                    {isToday ? (language === 'vi' ? ' · Hôm nay' : ' · Today') : ''}
                  </span>
                  <span className="day-count">{count} {language === 'vi' ? 'ca' : 'shifts'}</span>
                </button>
              )
            })}
          </div>

          <div className="week-body" style={{ height: `${bodyHeight}px` }}>
            <div>
              {marks.map(m => (
                <span
                  key={m}
                  className={`hour-label${m === 0 ? ' first' : m === 1440 ? ' last' : ''}`}
                  style={{ top: `${weekScale(m, density)}px` }}
                >
                  {formatMinutes(m)}
                </span>
              ))}
              {dates.includes(todayStr) && (
                <span className="nowstamp" style={{ top: `${weekScale(nowMinutes, density)}px` }}>
                  {formatMinutes(nowMinutes)}
                </span>
              )}
            </div>

            {dates.map(dateStr => {
              const entries = buildDayEntries(shifts, dateStr)
              const units = layoutWeekItems(entries, grouped)
              const isToday = dateStr === todayStr
              return (
                <div key={dateStr} className={isToday ? 'today-col' : ''}>
                  {marks.map(m => (
                    <div
                      key={m}
                      className={`hour-line${m === 360 && density === 'compact' ? ' break' : ''}`}
                      style={{ top: `${weekScale(m, density)}px` }}
                    />
                  ))}

                  {units.map(unit => {
                    const isGroup = unit.items.length > 1
                    const top = weekScale(unit.start, density) + 2
                    const bottom = weekScale(unit.end, density)
                    const maxBottom = weekScale(1440, density) - 1
                    const height = Math.min(maxBottom - top, Math.max(19, bottom - top - 1))
                    const leftPct = (100 * unit.lane) / unit.lanes
                    const widthPct = 100 / unit.lanes

                    const tone = isGroup
                      ? unit.items.some(x => x.shift.status === 'live')
                        ? 'live'
                        : unit.items.some(x => isShiftMissingStaff(x.shift, registrations) && x.shift.status === 'scheduled')
                          ? 'short'
                          : unit.items.every(x => x.shift.status === 'completed')
                            ? 'done'
                            : 'planned'
                      : resolveEventTone(unit.shift, isShiftMissingStaff(unit.shift, registrations))

                    const brand = brandsById.get(unit.shift.brand_id)
                    const platform = platformsById.get(unit.shift.platform_id)
                    const title = isGroup ? `${unit.items.length} ca` : brand?.name || unit.shift.title || 'Ca'
                    const interval = isGroup
                      ? `${formatMinutes(unit.start)} – ${formatMinutes(unit.actualEnd)}`
                      : unit.continued
                        ? `00:00 – ${formatMinutes(unit.end)} · ${language === 'vi' ? 'tiếp' : 'cont.'}`
                        : `${formatMinutes(unit.start)} – ${formatMinutes(unit.end % 1440)}${unit.actualEnd > 1440 ? ' +1' : ''}`
                    const meta = isGroup
                      ? Array.from(new Set(unit.items.map(x => brandsById.get(x.shift.brand_id)?.name || x.shift.title))).join(' · ')
                      : platform?.name || unit.shift.studio || ''
                    const missingCount = isGroup
                      ? unit.items.filter(x => isShiftMissingStaff(x.shift, registrations) && x.shift.status === 'scheduled').length
                      : isShiftMissingStaff(unit.shift, registrations) && unit.shift.status === 'scheduled'
                        ? 1
                        : 0

                    return (
                      <button
                        key={unit.key}
                        type="button"
                        data-testid={isGroup ? `calendar-group-${unit.key}` : `calendar-event-${unit.shift.id}`}
                        className={`event ${tone}${height < 30 ? ' compact' : ''}${unit.lanes > 1 ? ' overlap' : ''}`}
                        style={{
                          top: `${top}px`,
                          height: `${Math.max(10, height)}px`,
                          left: `calc(${leftPct}% + 3px)`,
                          width: `calc(${widthPct}% - 6px)`,
                        }}
                        title={`${title} · ${interval}${meta ? ` · ${meta}` : ''}`}
                        aria-label={`${title} · ${interval}${unit.continued ? ' · Tiếp ngày trước' : ''}`}
                        onClick={() => (isGroup ? onGroupClick(dateStr, unit.key) : onShiftClick(unit.shift))}
                      >
                        <span className="event-title">
                          {isGroup ? (
                            widthPct <= 35 ? (
                              <V40BrandMark
                                brandId={unit.items[0].shift.brand_id}
                                brand={brandsById.get(unit.items[0].shift.brand_id)}
                                size="mini"
                              />
                            ) : (
                              <V40BrandStack
                                items={unit.items.map(x => ({
                                  brandId: x.shift.brand_id,
                                  brand: brandsById.get(x.shift.brand_id),
                                }))}
                              />
                            )
                          ) : (
                            <V40BrandMark brandId={unit.shift.brand_id} brand={brand} size="mini" />
                          )}
                          <strong>{title}</strong>
                        </span>
                        {height >= 29 && <small>{interval}</small>}
                        {height >= 49 && meta && <span>{meta}</span>}
                        {height >= 66 && missingCount > 0 && (
                          <small>
                            {isGroup
                              ? `${missingCount} ${language === 'vi' ? 'thiếu nhân sự' : 'short'}`
                              : language === 'vi'
                                ? 'Thiếu nhân sự'
                                : 'Missing staff'}
                          </small>
                        )}
                      </button>
                    )
                  })}

                  {isToday && <div className="nowline" style={{ top: `${weekScale(nowMinutes, density)}px` }} />}
                </div>
              )
            })}
          </div>

          <div className="calendar-foot">
            <V40IconInfo />
            {language === 'vi'
              ? `Gộp theo dải giờ bắt đầu 00–06, 06–12, 12–18 và 18–24. Ca liền hoặc giao giờ vào cùng cụm. Ca qua nửa đêm tiếp tục ở ngày kế tiếp.${density === 'compact' ? ' Trục 00:00–06:00 được thu gọn.' : ''}`
              : `Shifts group within 00–06, 06–12, 12–18, and 18–24 bands. Overnight shifts continue on the next day.${density === 'compact' ? ' 00:00–06:00 axis is compacted.' : ''}`}
          </div>
        </div>
      </div>

      {/* Mobile Week Accordions */}
      <div className="week-mobile panel" data-testid="calendar-mobile-week-view">
        {dates.map(dateStr => {
          const entries = buildDayEntries(shifts, dateStr)
          const units = layoutWeekItems(entries, grouped)
          const activeDateStr = format(currentDate, 'yyyy-MM-dd')
          return (
            <details key={dateStr} className="mobile-week-day" open={dateStr === activeDateStr}>
              <summary>
                <b>{weekdayName(dateStr, language)} · {formatDateDayMonth(dateStr)}</b>
                <span>
                  {entries.length} {language === 'vi' ? 'ca' : 'shifts'} · {units.length}{' '}
                  {grouped ? (language === 'vi' ? 'ô lịch' : 'groups') : language === 'vi' ? 'ca riêng' : 'items'}
                </span>
              </summary>
              <div className="mobile-week-items">
                {units.map(unit => {
                  const isGroup = unit.items.length > 1
                  const label = isGroup
                    ? `${unit.items.length} ca`
                    : brandsById.get(unit.shift.brand_id)?.name || unit.shift.title || 'Ca'
                  return (
                    <button
                      key={unit.key}
                      type="button"
                      className="mobile-week-event"
                      onClick={() => (isGroup ? onGroupClick(dateStr, unit.key) : onShiftClick(unit.shift))}
                    >
                      {isGroup ? (
                        <V40BrandStack
                          items={unit.items.map(x => ({
                            brandId: x.shift.brand_id,
                            brand: brandsById.get(x.shift.brand_id),
                          }))}
                        />
                      ) : (
                        <V40BrandMark
                          brandId={unit.shift.brand_id}
                          brand={brandsById.get(unit.shift.brand_id)}
                          size="mini"
                        />
                      )}
                      <b>{label}</b>
                      <span className="hours">
                        {formatMinutes(unit.start)} – {formatMinutes(unit.end)}
                      </span>
                    </button>
                  )
                })}
                <button
                  type="button"
                  className="btn small"
                  onClick={() => onDayHeaderClick(dateStr)}
                >
                  {language === 'vi' ? 'Mở lịch ngày' : 'Open day view'}
                </button>
              </div>
            </details>
          )
        })}
      </div>
    </>
  )
}

export function V40DayView({
  currentDate,
  todayStr,
  shifts,
  allShifts,
  brands,
  platforms,
  registrations,
  currentUser,
  language = 'vi',
  onPickDate,
  onShiftClick,
  onRegister,
  hasActiveFilters,
  onClearFilters,
  onCreateShift,
}: {
  currentDate: Date
  todayStr: string
  shifts: Shift[]
  allShifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  registrations: ShiftRegistration[]
  currentUser: User | null
  language?: 'vi' | 'en'
  onPickDate: (dateStr: string) => void
  onShiftClick: (shift: Shift) => void
  onRegister?: (shiftId: string, role: OperationalRole, segmentId?: string) => Promise<void>
  hasActiveFilters?: boolean
  onClearFilters?: () => void
  onCreateShift?: () => void
}) {
  const dateStr = format(currentDate, 'yyyy-MM-dd')
  const weekDates = React.useMemo(() => computeWeekGridDates(currentDate), [currentDate])
  const entries = React.useMemo(() => buildDayEntries(shifts, dateStr), [dateStr, shifts])
  const brandsById = React.useMemo(() => new Map(brands.map(b => [b.id, b])), [brands])
  const platformsById = React.useMemo(() => new Map(platforms.map(p => [p.id, p])), [platforms])

  const brandGroups = React.useMemo(() => {
    const map = new Map<string, typeof entries>()
    for (const entry of entries) {
      const list = map.get(entry.shift.brand_id)
      if (list) list.push(entry)
      else map.set(entry.shift.brand_id, [entry])
    }
    return [...map.entries()]
  }, [entries])

  const now = new Date()
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const marks = Array.from({ length: 13 }, (_, i) => i * 120)

  const [dayPage, setDayPage] = React.useState(1)
  const dayPageSize = 20
  const pagedEntries =
    entries.length > dayPageSize
      ? entries.slice((dayPage - 1) * dayPageSize, dayPage * dayPageSize)
      : entries

  return (
    <div className="stack" data-testid="calendar-v40-day-view">
      {/* 7-day strip selector */}
      <div className="date-strip" aria-label={language === 'vi' ? 'Ngày trong tuần' : 'Days of week'}>
        {weekDates.map(d => (
          <button
            key={d}
            type="button"
            aria-pressed={d === dateStr}
            aria-label={`${weekdayName(d, language)} ${formatDateVn(d)}`}
            onClick={() => {
              setDayPage(1)
              onPickDate(d)
            }}
          >
            {weekdayName(d, language)}
            <strong>{d.slice(8, 10)}</strong>
          </button>
        ))}
      </div>

      {/* Horizontal Brand Timeline */}
      {(entries.length > 0 || dateStr === todayStr) && (
        <div className="panel">
          <div className="subhead">
            <h2>{language === 'vi' ? 'Timeline theo thương hiệu' : 'Brand Timeline'}</h2>
            <V40Legend language={language} />
          </div>
          <div className="day-scroll">
            <div className="day-line">
              <div className="day-track">
                <strong>{language === 'vi' ? 'Giờ ICT' : 'ICT Hours'}</strong>
                <div className="time-axis">
                  {marks.map(m => (
                    <span key={m} style={{ left: `${m / 14.4}%` }}>
                      {formatMinutes(m)}
                    </span>
                  ))}
                </div>
              </div>
              {brandGroups.map(([brandId, groupEntries]) => {
                const brand = brandsById.get(brandId)
                const lanes = layoutWeekItems(groupEntries, false)
                const maxLanes = Math.max(1, ...lanes.map(l => l.lanes))
                return (
                  <div key={brandId} className="day-track">
                    <div className="day-track-name">
                      <V40BrandMark brandId={brandId} brand={brand} size="mini" />
                      <strong>{brand?.name || '—'}</strong>
                    </div>
                    <div className="barline" style={{ height: `${32 * maxLanes}px` }}>
                      {lanes.map(unit => {
                        const tone = resolveEventTone(unit.shift, isShiftMissingStaff(unit.shift, registrations))
                        return (
                          <button
                            key={unit.id}
                            type="button"
                            className={`event ${tone}`}
                            data-testid={`day-timeline-${unit.shift.id}`}
                            style={{
                              left: `${unit.start / 14.4}%`,
                              width: `${Math.max(1.5, (unit.end - unit.start) / 14.4)}%`,
                              top: `${unit.lane * 32 + 4}px`,
                            }}
                            aria-label={`${brand?.name || ''} ${formatMinutes(unit.start)} – ${formatMinutes(unit.end)}`}
                            onClick={() => onShiftClick(unit.shift)}
                          >
                            <span className="day-slot-label">
                              <V40BrandMark brandId={brandId} brand={brand} size="mini" />
                              {formatMinutes(unit.start)} – {formatMinutes(unit.end)}
                              {unit.continued ? ' · tiếp ngày trước' : unit.actualEnd > 1440 ? ' +1' : ''}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
              {dateStr === todayStr && (
                <div className="day-now-overlay" aria-hidden="true">
                  <div className="day-now-marker" style={{ left: `${nowMinutes / 14.4}%` }}>
                    <span>{formatMinutes(nowMinutes)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Day Agenda List */}
      <div className="panel">
        <div className="subhead">
          <h2>
            {language === 'vi' ? 'Ca trong ngày' : 'Shifts on'} · {formatDateVn(dateStr)}
          </h2>
          <span className="badge">{entries.length} {language === 'vi' ? 'ca' : 'shifts'}</span>
        </div>
        {entries.length === 0 ? (
          <V40Empty
            title={language === 'vi' ? 'Không có ca trong ngày này' : 'No shifts scheduled for this day'}
            hint={
              hasActiveFilters
                ? language === 'vi'
                  ? 'Thử xóa bộ lọc đang áp dụng hoặc chọn ngày khác.'
                  : 'Try clearing active filters or picking another date.'
                : undefined
            }
            action={
              hasActiveFilters && onClearFilters ? (
                <button type="button" className="btn small" onClick={onClearFilters}>
                  {language === 'vi' ? 'Xóa lọc' : 'Clear filters'}
                </button>
              ) : onCreateShift ? (
                <button type="button" className="btn primary small" onClick={onCreateShift}>
                  {language === 'vi' ? 'Tạo ca mới' : 'New Shift'}
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="agenda rows">
            {pagedEntries.map(entry => {
              const s = entry.shift
              const brand = brandsById.get(s.brand_id)
              const platform = platformsById.get(s.platform_id)
              return (
                <div key={entry.id} className="agenda-item" data-testid={`day-shift-${s.id}`}>
                  <div className="agenda-primary">
                    <button
                      type="button"
                      className="name"
                      data-testid={`calendar-event-${s.id}`}
                      onClick={() => onShiftClick(s)}
                    >
                      <V40BrandMark brandId={s.brand_id} brand={brand} size="mini" /> {brand?.name || s.title || s.id}
                    </button>
                    <p>
                      <span className="hours">
                        {formatTimeRangeWithNextDay(parseTimeToMinutes(s.start_time), entry.actualEnd, language)}
                      </span>
                      {entry.continued ? (language === 'vi' ? ' · Tiếp ngày trước' : ' · Continued') : ''}
                      {s.title ? ` · ${s.title}` : ''}
                    </p>
                  </div>
                  <div className="agenda-action">
                    <V40StatusBadge shift={s} language={language} />
                    <button type="button" className="name" onClick={() => onShiftClick(s)}>
                      {language === 'vi' ? 'Xem chi tiết' : 'View details'}
                    </button>
                  </div>
                  <div className="agenda-tags">
                    <V40PlatformBadge platformName={platform?.name} />
                    <V40StaffBadge shift={s} registrations={registrations} language={language} />
                    {s.studio && <span className="badge">{s.studio}</span>}
                    {currentUser && onRegister && (
                      <ShiftRegistrationActions
                        allShifts={allShifts}
                        brandName={brand?.name}
                        platformName={platform?.name}
                        compact
                        currentUser={currentUser}
                        onRegister={(role, segmentId) => onRegister(s.id, role, segmentId)}
                        registrations={registrations}
                        shift={s}
                      />
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {entries.length > dayPageSize && (
          <V40Pager
            page={dayPage}
            pageSize={dayPageSize}
            total={entries.length}
            onPageChange={setDayPage}
            language={language}
          />
        )}
      </div>
    </div>
  )
}

const EMPTY_SELECTED = new Set<string>()
const NOOP = () => {}

export function V40ListViews({
  mode = 'list',
  shifts,
  allShifts = shifts,
  brands,
  platforms,
  users = [],
  registrations = [],
  currentUser = null,
  canSelect = false,
  selectedShiftIds = EMPTY_SELECTED,
  onToggleSelect = NOOP,
  onShiftClick = NOOP,
  onRegister,
  page = 1,
  pageSize = 20,
  total = shifts.length,
  onPageChange = NOOP,
  onPageSizeChange,
  language: languageProp,
}: {
  mode?: 'list' | 'table' | 'cards'
  shifts: Shift[]
  allShifts?: Shift[]
  brands: Brand[]
  platforms: Platform[]
  users?: User[]
  registrations?: ShiftRegistration[]
  currentUser?: User | null
  canSelect?: boolean
  selectedShiftIds?: Set<string>
  onToggleSelect?: (id: string) => void
  onShiftClick?: (shift: Shift) => void
  onRegister?: (shiftId: string, role: OperationalRole, segmentId?: string) => Promise<void>
  page?: number
  pageSize?: number
  total?: number
  onPageChange?: (p: number) => void
  onPageSizeChange?: (size: number) => void
  language?: 'vi' | 'en'
}) {
  const { language: ctxLanguage } = useTranslation()
  const language = languageProp ?? ctxLanguage
  const brandsById = React.useMemo(() => new Map(brands.map(b => [b.id, b])), [brands])
  const platformsById = React.useMemo(() => new Map(platforms.map(p => [p.id, p])), [platforms])
  const registrationsByShiftId = React.useMemo(() => {
    const map = new Map<string, ShiftRegistration[]>()
    for (const reg of registrations) {
      const bucket = map.get(reg.shift_id)
      if (bucket) bucket.push(reg)
      else map.set(reg.shift_id, [reg])
    }
    return map
  }, [registrations])

  const title = language === 'vi' ? 'Danh sách ca' : 'Shift List'

  if (shifts.length === 0) {
    return (
      <div className="panel">
        <div className="subhead">
          <h2>{title}</h2>
          <span className="badge">0 {language === 'vi' ? 'ca' : 'shifts'}</span>
        </div>
        <V40Empty
          title={language === 'vi' ? 'Không có ca trong phạm vi này' : 'No shifts in this range'}
          hint={language === 'vi' ? 'Đổi ngày hoặc kiểm tra bộ lọc đang áp dụng.' : 'Try changing dates or clearing filters.'}
        />
      </div>
    )
  }

  return (
    <div className="panel">
      <div className="subhead">
        <div>
          <h2>{title}</h2>
        </div>
        <span className="badge">{total} {language === 'vi' ? 'ca' : 'shifts'}</span>
      </div>

      {mode === 'table' && (
        <div
          className="tablebox schedule-table explicit-table"
          tabIndex={0}
          aria-label={language === 'vi' ? 'Bảng ca, cuộn ngang để xem các cột' : 'Shifts table'}
          data-testid="calendar-v40-table-view"
        >
          <table className="data">
            <thead>
              <tr>
                {canSelect && <th scope="col">{language === 'vi' ? 'Chọn' : 'Select'}</th>}
                <th scope="col">{language === 'vi' ? 'Ngày' : 'Date'}</th>
                <th scope="col">{language === 'vi' ? 'Giờ' : 'Time'}</th>
                <th scope="col">{language === 'vi' ? 'Ca / Thương hiệu' : 'Shift / Brand'}</th>
                <th scope="col">{language === 'vi' ? 'Nền tảng' : 'Platform'}</th>
                <th scope="col">Studio</th>
                <th scope="col">{language === 'vi' ? 'Định biên' : 'Staffing'}</th>
                <th scope="col">{language === 'vi' ? 'Trạng thái' : 'Status'}</th>
                <th scope="col">{language === 'vi' ? 'Thao tác' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody>
              {shifts.map(shift => {
                const brand = brandsById.get(shift.brand_id)
                const platform = platformsById.get(shift.platform_id)
                const startM = parseTimeToMinutes(shift.start_time)
                const endM = parseTimeToMinutes(shift.end_time)
                const fullEndM = shift.crosses_midnight || endM <= startM ? endM + 1440 : endM
                return (
                  <tr key={shift.id} data-testid={`list-shift-${shift.id}`}>
                    {canSelect && (
                      <td>
                        <label className="selection">
                          <input
                            type="checkbox"
                            checked={selectedShiftIds.has(shift.id)}
                            onChange={() => onToggleSelect(shift.id)}
                            aria-label={`Select shift ${shift.title || shift.id}`}
                          />
                        </label>
                      </td>
                    )}
                    <td>{formatDateVn(shift.date)}</td>
                    <td>
                      <span className="hours">{formatTimeRangeWithNextDay(startM, fullEndM, language)}</span>
                    </td>
                    <td>
                      <div className="td-main">
                        <button type="button" className="name" onClick={() => onShiftClick(shift)}>
                          <V40BrandMark brandId={shift.brand_id} brand={brand} size="mini" /> {brand?.name || '—'}
                        </button>
                        <small>{shift.title || `${brand?.name || ''} · ${platform?.name || ''}`}</small>
                      </div>
                    </td>
                    <td>
                      <V40PlatformBadge platformName={platform?.name} />
                    </td>
                    <td>{shift.studio || '—'}</td>
                    <td>
                      <V40StaffBadge shift={shift} registrations={registrations} language={language} />
                    </td>
                    <td>
                      <V40StatusBadge shift={shift} language={language} />
                    </td>
                    <td>
                      <button type="button" className="name" onClick={() => onShiftClick(shift)}>
                        {language === 'vi' ? 'Xem chi tiết' : 'View details'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {(mode === 'list' || mode === 'cards') && (
        <div
          className={`agenda ${mode === 'cards' ? 'cards' : 'rows'}`}
          data-testid={mode === 'cards' ? 'calendar-v40-cards-view' : 'calendar-v40-list-view'}
        >
          {shifts.map(shift => {
            const brand = brandsById.get(shift.brand_id)
            const platform = platformsById.get(shift.platform_id)
            const startM = parseTimeToMinutes(shift.start_time)
            const endM = parseTimeToMinutes(shift.end_time)
            const fullEndM = shift.crosses_midnight || endM <= startM ? endM + 1440 : endM
            const shiftRegs = registrationsByShiftId.get(shift.id) ?? []
            const roleItems = (['host', 'support', 'technical'] as OperationalRole[])
              .map(role => {
                const labels = resolveStaffingLabelsForRole(shift, shiftRegs, users, role, (k: string) => k)
                  .filter(item => !item.isUnassigned)
                  .map(item => item.name)
                if (labels.length === 0) return null
                const prefix =
                  role === 'host'
                    ? 'Host'
                    : role === 'support'
                      ? language === 'vi'
                        ? 'Trợ'
                        : 'Assistant'
                      : language === 'vi'
                        ? 'KT'
                        : 'Technical'
                return { role, prefix, names: labels.join(', ') }
              })
              .filter((x): x is { role: OperationalRole; prefix: string; names: string } => Boolean(x))
            return (
              <div key={shift.id} className="agenda-item" data-testid={`list-shift-${shift.id}`}>
                <div className="agenda-primary">
                  <button type="button" className="name" onClick={() => onShiftClick(shift)}>
                    <V40BrandMark brandId={shift.brand_id} brand={brand} size="mini" /> {brand?.name || '—'}
                  </button>
                  <p>
                    {formatDateVn(shift.date)} ·{' '}
                    <span className="hours">{formatTimeRangeWithNextDay(startM, fullEndM, language)}</span>
                    {shift.title ? ` · ${shift.title}` : ''}
                    {roleItems.map(item => (
                      <React.Fragment key={item.role}>
                        {' · '}
                        <span>{item.prefix}:</span> {item.names}
                      </React.Fragment>
                    ))}
                  </p>
                </div>
                <div className="agenda-action">
                  <V40StatusBadge shift={shift} language={language} />
                  <button type="button" className="name" onClick={() => onShiftClick(shift)}>
                    {language === 'vi' ? 'Xem chi tiết' : 'View details'}
                  </button>
                </div>
                <div className="agenda-tags">
                  <V40PlatformBadge platformName={platform?.name} />
                  <V40StaffBadge shift={shift} registrations={registrations} language={language} />
                  {shift.studio && <span className="badge">{shift.studio}</span>}
                  {canSelect && (
                    <label className="selection">
                      <input
                        type="checkbox"
                        checked={selectedShiftIds.has(shift.id)}
                        onChange={() => onToggleSelect(shift.id)}
                        aria-label={`Select shift ${shift.title || shift.id}`}
                      />
                      <span>{language === 'vi' ? 'Chọn ca' : 'Select'}</span>
                    </label>
                  )}
                  {currentUser && onRegister && (
                    <ShiftRegistrationActions
                      allShifts={allShifts}
                      brandName={brand?.name}
                      platformName={platform?.name}
                      compact
                      currentUser={currentUser}
                      onRegister={(role, segmentId) => onRegister(shift.id, role, segmentId)}
                      registrations={registrations}
                      shift={shift}
                    />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <V40Pager
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        language={language}
      />
    </div>
  )
}
