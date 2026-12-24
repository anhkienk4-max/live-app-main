'use client'

import { useState } from 'react'
import { Search } from 'lucide-react'
import { useTranslation } from '@/lib/i18n'
import { hasPermission } from '@/lib/permissions'
import { resolveStaffingLabelsForRole } from '@/lib/utils/staffingResolver'
import type { Brand, Platform, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import type { TimelineOverflowBadge, shiftsForGridDate } from '@/lib/utils/timeGrid'
import { CalendarDialog } from './CalendarControls'
import { ListView } from './ListView'
import styles from './calendarStyles'

type WeekItem = ReturnType<typeof shiftsForGridDate<Shift>>[number]

interface CalendarOverflowDialogProps {
  open: boolean
  badge: TimelineOverflowBadge<WeekItem> | null
  brands: Brand[]
  platforms: Platform[]
  users: User[]
  registrations: ShiftRegistration[]
  currentUser: User | null
  onOpenChange: (open: boolean) => void
  onShiftClick: (shift: Shift) => void
  onEditShift: (shift: Shift) => void
}

export function CalendarOverflowDialog(props: CalendarOverflowDialogProps) {
  if (!props.badge) return null
  return <CalendarOverflowDialogState key={props.badge.id} {...props} badge={props.badge} />
}

function CalendarOverflowDialogState({
  open, badge, brands, platforms, users, registrations, currentUser, onOpenChange, onShiftClick, onEditShift,
}: CalendarOverflowDialogProps & { badge: TimelineOverflowBadge<WeekItem> }) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const term = search.trim().toLocaleLowerCase()
  const shifts = [...new Map(badge.allClusterShifts.map(item => [item.id, item.shift])).values()]
  const visible = term ? shifts.filter(shift => {
    const rows = registrations.filter(row => row.shift_id === shift.id)
    const staff = (['host', 'support', 'technical'] as const).flatMap(role => resolveStaffingLabelsForRole(shift, rows, users, role, t)
      .filter(label => !label.isUnassigned).map(label => label.name))
    return [shift.title, shift.studio, shift.status, brands.find(brand => brand.id === shift.brand_id)?.name,
      platforms.find(platform => platform.id === shift.platform_id)?.name, ...staff].some(value => value?.toLocaleLowerCase().includes(term))
  }) : shifts
  return (
    <CalendarDialog open={open} onOpenChange={onOpenChange} title={`${badge.timeLabel} · ${shifts.length} ${t('shifts')}`} testId="calendar-overflow-dialog">
      <div className={styles.stack}>
        {shifts.length > 3 && <label className={styles.search}><Search aria-hidden="true" /><input className={styles.control}
          aria-label={t('searchShifts')} value={search} onChange={event => setSearch(event.target.value)} /></label>}
        <ListView shifts={visible} brands={brands} platforms={platforms} users={users} registrations={registrations}
          onShiftClick={onShiftClick} onEditShift={hasPermission(currentUser, 'shifts.edit') ? onEditShift : undefined} />
      </div>
    </CalendarDialog>
  )
}
