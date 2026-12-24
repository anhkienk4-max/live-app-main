'use client'

import { Fragment } from 'react'
import type { Brand, OperationalRole, Platform, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { useTranslation } from '@/lib/i18n'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { CalendarButton } from './CalendarControls'
import { CalendarShiftBrand, CalendarShiftStaffing, CalendarShiftStatus } from './CalendarShiftDisplay'
import { CalendarRegistrationActions } from './CalendarRegistrationActions'
import styles from './calendarStyles'

interface ListViewProps {
  shifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  users: User[]
  registrations?: ShiftRegistration[]
  allShifts?: Shift[]
  currentUser?: User | null
  onRegister?: (shiftId: string, role: OperationalRole, segmentId?: string) => Promise<void>
  onShiftClick?: (shift: Shift) => void
  onEditShift?: (shift: Shift) => void
  selectedShiftIds?: Set<string>
  onToggleSelectShift?: (shiftId: string) => void
  layout?: 'list' | 'table' | 'cards'
  continuationIds?: ReadonlySet<string>
  groupByDate?: boolean
}

export function ListView({
  shifts, brands, platforms, users, registrations = [], allShifts = shifts, currentUser = null, onRegister,
  onShiftClick, onEditShift, selectedShiftIds, onToggleSelectShift, layout = 'list', continuationIds, groupByDate = true,
}: ListViewProps) {
  const { t, language } = useTranslation()
  const vi = language === 'vi'
  const brandsById = new Map(brands.map(brand => [brand.id, brand]))
  const platformsById = new Map(platforms.map(platform => [platform.id, platform]))
  if (!shifts.length) return <p className={styles.status} role="status">{t('noShiftsScheduled')}</p>

  const rows = shifts.map(shift => {
    const brand = brandsById.get(shift.brand_id)
    const platform = platformsById.get(shift.platform_id)
    const title = shift.title || brand?.name || shift.id
    const selected = selectedShiftIds?.has(shift.id) ?? false
    const shiftDate = shift.date.split('-').reverse().join('/')
    const checkbox = onToggleSelectShift && (
      <input type="checkbox" className={styles.inputCheck} checked={selected} onChange={() => onToggleSelectShift(shift.id)}
        aria-label={vi ? `Chọn ${title}` : `Select shift ${title}`} />
    )
    const name = (
      <button type="button" className={styles.name} onClick={() => onShiftClick?.(shift)} data-testid={`calendar-event-${shift.id}`}>
        {title}
      </button>
    )
    const time = (
      <div className={styles.hint}>
        <time>{formatShiftTimeRange(shift)}</time>
        {continuationIds?.has(shift.id) && <span> · {vi ? 'Tiếp từ ngày' : 'Continues from'} {shiftDate}</span>}
      </div>
    )
    const actions = (
      <div className={styles.actions}>
        {onShiftClick && <CalendarButton onClick={() => onShiftClick(shift)}>{t('viewDetails')}</CalendarButton>}
        {onEditShift && <CalendarButton onClick={() => onEditShift(shift)}>{t('edit')}</CalendarButton>}
        {onRegister && <CalendarRegistrationActions allShifts={allShifts} brandName={brand?.name} platformName={platform?.name}
          compact currentUser={currentUser} onRegister={(role, segmentId) => onRegister(shift.id, role, segmentId)}
          registrations={registrations} shift={shift} />}
      </div>
    )
    return {
      shift, selected, shiftDate, checkbox, name, time, actions,
      brand: <CalendarShiftBrand brand={brand} platform={platform} shift={shift} />,
      staffing: <CalendarShiftStaffing shift={shift} registrations={registrations} users={users} showNames />,
      status: <CalendarShiftStatus status={shift.status} />,
    }
  })

  if (layout === 'table') {
    return (
      <div className={styles.scroll} tabIndex={0} role="region" aria-label={t('shiftCalendar')} data-testid="calendar-v40-table-view">
        <table className={styles.data}>
          <thead><tr>
            {onToggleSelectShift && <th scope="col">{vi ? 'Chọn' : 'Select'}</th>}
            <th scope="col">{t('shiftDetail')}</th>
            <th scope="col">{t('date')} / {t('time')}</th>
            <th scope="col">{t('brand')} / {t('platform')}</th>
            <th scope="col">{t('staffing')}</th>
            <th scope="col">{t('status')}</th>
            <th scope="col">{t('actions')}</th>
          </tr></thead>
          <tbody>{rows.map(row => <tr key={row.shift.id} data-selected={row.selected}>
            {onToggleSelectShift && <td>{row.checkbox}</td>}
            <td>{row.name}</td><td>{row.shiftDate}{row.time}</td><td>{row.brand}</td><td>{row.staffing}</td><td>{row.status}</td><td>{row.actions}</td>
          </tr>)}</tbody>
        </table>
      </div>
    )
  }

  if (layout === 'cards') {
    return (
      <div className={styles.cards} data-testid="calendar-v40-cards-view">
        {rows.map(row => <article key={row.shift.id} className={`${styles.panel} ${styles.card}`} data-selected={row.selected}>
          <div className={styles.toolbar}>{row.brand}{row.status}</div>
          <div className={styles.row}>{row.checkbox}{row.name}</div>
          <div className={styles.row}>{row.shiftDate}{row.time}</div>
          {row.staffing}{row.actions}
        </article>)}
      </div>
    )
  }

  return <div>{rows.map((row, index) => (
    <Fragment key={row.shift.id}>
      {groupByDate && rows[index - 1]?.shift.date !== row.shift.date && <h3 className={styles.agendaDate}>{row.shiftDate}</h3>}
      <article className={styles.agendaItem} data-selected={row.selected} data-testid={`list-shift-${row.shift.id}`}>
        <div className={styles.agendaMain}>
          <div className={styles.row}>{row.checkbox}{row.name}{row.status}</div>
          {row.time}{row.brand}{row.staffing}
        </div>
        {row.actions}
      </article>
    </Fragment>
  ))}</div>
}
