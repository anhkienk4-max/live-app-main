'use client'

import { Filter, X } from 'lucide-react'
import { calendarTimeScope, UNASSIGNED_STUDIO_FILTER, type CalendarFilterState } from '@/lib/utils/calendarFilters'
import { CalendarButton, CalendarDialog } from './CalendarControls'
import { DEFAULT_CALENDAR_FILTERS, type useCalendarView } from './useCalendarView'
import styles from './calendarStyles'

type CalendarModel = ReturnType<typeof useCalendarView>
type SearchFilter = { label: string; key: keyof CalendarFilterState; value: string[]; options: { value: string; label: string }[] }
const operationalRoles = ['host', 'support', 'technical'] as const

export function CalendarFilters({ calendar }: { calendar: CalendarModel }) {
  const { t, language, timeFilterLabels, filters, setFilters, view, listTimeFilter, clearFilters, searchTerm,
    showFilters, setShowFilters, draftTime, setDraftTime, draftFilters, setDraftFilters, applyFilters, currentDate,
    studioOptions, brands, platforms, campaigns, users } = calendar
  const vi = language === 'vi'
  const activeTime = view === 'list' ? listTimeFilter : filters.time
  const timeOptions: Record<CalendarFilterState['time'], string> = {
    all: timeFilterLabels.all, today: t('today'), current_week: timeFilterLabels.week, current_month: timeFilterLabels.month, custom: t('customRange'),
  }
  const entityOptions = (items: { id: string; name: string }[]) => items.map(item => ({ value: item.id, label: item.name }))
  const groups: SearchFilter[] = [
    { key: 'brandIds', label: t('brand'), value: filters.brandIds, options: entityOptions(brands) },
    { key: 'platformIds', label: t('platform'), value: filters.platformIds, options: entityOptions(platforms) },
    { key: 'studios', label: t('studio'), value: filters.studios, options: studioOptions.map(option => ({ ...option, label: option.value === UNASSIGNED_STUDIO_FILTER ? timeFilterLabels.unassigned : option.label })) },
    { key: 'statuses', label: t('status'), value: filters.statuses, options: (['scheduled', 'preparing', 'live', 'paused', 'completed', 'cancelled'] as const).map(value => ({ value, label: t(value === 'live' ? 'liveStatus' : value) })) },
    { key: 'campaignIds', label: t('campaign'), value: filters.campaignIds, options: entityOptions(campaigns) },
    ...operationalRoles.map((role, i) => ({
      key: (['hostIds', 'supportIds', 'technicalIds'] as const)[i],
      label: t(role), value: filters[(['hostIds', 'supportIds', 'technicalIds'] as const)[i]],
      options: entityOptions(users.filter(user => user.operational_roles?.includes(role)).map(user => ({ id: user.id, name: user.full_name }))),
    })),
    { key: 'operationalRoles', label: t('role'), value: filters.operationalRoles, options: operationalRoles.map(value => ({ value, label: t(value) })) },
    { key: 'staffingStates', label: t('staffing'), value: filters.staffingStates, options: [{ value: 'fully_staffed', label: t('fullyStaffed') }, { value: 'missing_staff', label: t('staffingGap') }] },
    { key: 'registrationStates', label: t('registrationStatus'), value: filters.registrationStates, options: (['approved', 'pending', 'rejected', 'manually_assigned'] as const).map(value => ({ value, label: t(value === 'manually_assigned' ? 'manuallyAssigned' : value) })) },
  ]
  const filterIds: Partial<Record<keyof CalendarFilterState, string>> = {
    brandIds: 'brand', platformIds: 'platform', campaignIds: 'campaign', studios: 'studio', statuses: 'status',
    hostIds: 'host', supportIds: 'support', technicalIds: 'technical', operationalRoles: 'role',
    staffingStates: 'staffing-state', registrationStates: 'registration-state',
  }
  const timeScope = calendarTimeScope(draftTime, currentDate, draftFilters.customFrom, draftFilters.customTo)
  const filterLabel = (group: SearchFilter, values: string[]) => values.map(value => group.options.find(option => option.value === value)?.label ?? value).join(', ')
  const chips = groups.filter(group => group.value.length)
  const hasChips = chips.length || activeTime !== 'all' || filters.hasImportedStaffing || searchTerm

  return (
    <>
      {hasChips ? (
        <div className={styles.row}>
          {chips.map(group => <CalendarButton key={group.key} className={styles.chip} onClick={() => setFilters({ ...filters, [group.key]: [] })}>
            {group.label} · {filterLabel(group, group.value)} <X aria-hidden="true" />
          </CalendarButton>)}
          {activeTime !== 'all' && <CalendarButton className={styles.chip} onClick={() => setFilters({ ...filters, time: 'all', customFrom: '', customTo: '' })}>
            {activeTime === 'custom' ? `${filters.customFrom} – ${filters.customTo}` : timeOptions[activeTime]} <X aria-hidden="true" />
          </CalendarButton>}
          {filters.hasImportedStaffing && <CalendarButton className={styles.chip} onClick={() => setFilters({ ...filters, hasImportedStaffing: false })}>
            {t('importedStaffingLabels')} <X aria-hidden="true" />
          </CalendarButton>}
          <CalendarButton onClick={clearFilters}>{t('resetFilters')}</CalendarButton>
        </div>
      ) : null}
      <CalendarDialog open={showFilters} onOpenChange={setShowFilters} drawer testId="calendar-filter-drawer"
        title={<span className={styles.row}><Filter aria-hidden="true" size={15} />{t('filters')} ({calendar.activeFilterCount})</span>}
        footer={<>
          <CalendarButton onClick={() => { setDraftFilters(DEFAULT_CALENDAR_FILTERS); setDraftTime('all') }}>{t('resetFilters')}</CalendarButton>
          <CalendarButton onClick={() => setShowFilters(false)}>{t('close')}</CalendarButton>
          <CalendarButton kind="primary" onClick={applyFilters} disabled={!timeScope.valid} data-testid="calendar-filter-apply">{vi ? 'Áp dụng' : 'Apply'}</CalendarButton>
        </>}>
        <div className={styles.fields}>
          <label className={styles.field}>
            {t('time')}
            <select className={styles.control} value={draftTime} onChange={event => setDraftTime(event.target.value as CalendarFilterState['time'])}>
              {Object.entries(timeOptions).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          {draftTime === 'custom' && <>
            <label className={styles.field}>{t('startDate')}<input className={styles.control} type="date" value={draftFilters.customFrom} onChange={event => setDraftFilters({ ...draftFilters, customFrom: event.target.value })} /></label>
            <label className={styles.field}>{t('endDate')}<input className={styles.control} type="date" value={draftFilters.customTo} onChange={event => setDraftFilters({ ...draftFilters, customTo: event.target.value })} /></label>
          </>}
          {groups.map(group => {
            const value = draftFilters[group.key] as string[]
            return (
              <div className={styles.field} key={group.key}>
                <span>{group.label}</span>
                <details className={styles.filterPick}>
                  <summary className={styles.control} data-testid={`calendar-${filterIds[group.key]}-filter`}>
                    {value.length ? filterLabel(group, value) : t('all')}
                  </summary>
                  <div className={styles.filterOptions}>
                    {group.options.length ? group.options.map(option => (
                      <label className={styles.filterOption} key={option.value}>
                        <input className={styles.inputCheck} type="checkbox" checked={value.includes(option.value)}
                          onChange={event => setDraftFilters({ ...draftFilters, [group.key]: event.target.checked ? [...value, option.value] : value.filter(item => item !== option.value) })} />
                        {option.label}
                      </label>
                    )) : <span className={styles.hint}>—</span>}
                  </div>
                </details>
              </div>
            )
          })}
          <label className={styles.filterOption}><input type="checkbox" className={styles.inputCheck} checked={draftFilters.hasImportedStaffing}
            onChange={event => setDraftFilters({ ...draftFilters, hasImportedStaffing: event.target.checked })} />{t('importedStaffingLabels')}</label>
        </div>
        {!timeScope.valid && <p className={styles.status} role="alert">{vi ? 'Chọn khoảng ngày hợp lệ. Ngày kết thúc phải từ ngày bắt đầu trở đi.' : timeScope.error}</p>}
      </CalendarDialog>
    </>
  )
}
