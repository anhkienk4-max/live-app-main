'use client'

import * as React from 'react'
import { CalendarButton, CalendarDialog } from './CalendarControls'
import styles from './calendarStyles'
import { format } from 'date-fns'
import { enUS, vi } from 'date-fns/locale'
import type {
  Shift,
  ShiftRegistration,
  ShiftRegistrationReviewAction,
  ShiftRegistrationReviewResult,
  User,
} from '@/lib/types/database.types'
import { shiftRegistrationService } from '@/lib/services/dataService'
import { hasPermission } from '@/lib/permissions'
import { useTranslation, type TranslationKey } from '@/lib/i18n'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import {
  buildPendingStaffingReviewRows,
  filterStaffingReviewRows,
  toggleStaffingReviewSelection,
} from '@/lib/utils/calendarStaffingApproval'
import { useToast } from '@/components/ui/toast'

interface CalendarStaffingReviewDialogProps {
  open: boolean
  registrations: ShiftRegistration[]
  shifts: Shift[]
  users: User[]
  currentUser: User
  onOpenChange: (open: boolean) => void
  onChanged: () => Promise<void> | void
  onOpenShift?: (shift: Shift) => void
}

const requestSourceLabels: Record<ShiftRegistration['source'], TranslationKey> = {
  self_registration: 'selfRegistrationSource',
  manual_assignment: 'manualAssignmentSource',
  legacy_assignment: 'legacyAssignmentSource',
}

export function CalendarStaffingReviewDialog({
  open,
  registrations,
  shifts,
  users,
  currentUser,
  onOpenChange,
  onChanged,
  onOpenShift,
}: CalendarStaffingReviewDialogProps) {
  const { language, t } = useTranslation()
  const { toast } = useToast()
  const dateLocale = language === 'vi' ? vi : enUS
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set())
  const [dateFilter, setDateFilter] = React.useState('')
  const [roleFilter, setRoleFilter] = React.useState<string[]>([])
  const [shiftFilter, setShiftFilter] = React.useState<string[]>([])
  const [campaignFilter, setCampaignFilter] = React.useState<string[]>([])
  const [hostFilter, setHostFilter] = React.useState<string[]>([])
  const [supportFilter, setSupportFilter] = React.useState<string[]>([])
  const [technicalFilter, setTechnicalFilter] = React.useState<string[]>([])
  const [showFilters, setShowFilters] = React.useState(false)
  const [busyAction, setBusyAction] = React.useState<ShiftRegistrationReviewAction | null>(null)
  const [busyRegistrationId, setBusyRegistrationId] = React.useState<string | null>(null)
  const [results, setResults] = React.useState<Map<string, ShiftRegistrationReviewResult>>(new Map())

  const rows = React.useMemo(
    () => buildPendingStaffingReviewRows(registrations, shifts, users),
    [registrations, shifts, users],
  )
  const filteredRows = React.useMemo(() => filterStaffingReviewRows(rows, {
    date: dateFilter,
    role: roleFilter,
    shiftId: shiftFilter,
    campaign: campaignFilter,
    host: hostFilter,
    support: supportFilter,
    technical: technicalFilter,
  }), [campaignFilter, dateFilter, hostFilter, roleFilter, rows, shiftFilter, supportFilter, technicalFilter])
  const filteredIds = React.useMemo(
    () => filteredRows.map(row => row.registration.id),
    [filteredRows],
  )
  const actionableIds = React.useMemo(
    () => new Set(rows.map(row => row.registration.id)),
    [rows],
  )
  const selectedActionableIds = React.useMemo(
    () => [...selectedIds].filter(id => actionableIds.has(id)),
    [actionableIds, selectedIds],
  )
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every(id => selectedIds.has(id))

  React.useEffect(() => {
    setSelectedIds(current => {
      const next = new Set([...current].filter(id => actionableIds.has(id)))
      return next.size === current.size ? current : next
    })
  }, [actionableIds])

  const campaignOptions = React.useMemo(() => {
    const ids = [...new Set(rows.map(row => row.shift.campaign_id).filter((id): id is string => Boolean(id)))].sort()
    return ids
  }, [rows])
  const hostOptions = React.useMemo(() => users
    .filter(user => user.operational_roles?.includes('host'))
    .slice().sort((a, b) => a.full_name.localeCompare(b.full_name)), [users])
  const supportOptions = React.useMemo(() => users
    .filter(user => user.operational_roles?.includes('support'))
    .slice().sort((a, b) => a.full_name.localeCompare(b.full_name)), [users])
  const technicalOptions = React.useMemo(() => users
    .filter(user => user.operational_roles?.includes('technical'))
    .slice().sort((a, b) => a.full_name.localeCompare(b.full_name)), [users])
  const resetFilters = () => {
    setDateFilter('')
    setRoleFilter([])
    setShiftFilter([])
    setCampaignFilter([])
    setHostFilter([])
    setSupportFilter([])
    setTechnicalFilter([])
  }

  const toggleAllFiltered = () => {
    setSelectedIds(current => toggleStaffingReviewSelection(current, filteredIds, !allFilteredSelected))
  }

  const reviewOne = async (registration: ShiftRegistration, action: ShiftRegistrationReviewAction) => {
    if (busyAction || busyRegistrationId) return
    if (!hasPermission(currentUser, 'shifts.approve_registration')) {
      toast({ title: t('error'), description: t('permissionDenied'), variant: 'destructive' })
      return
    }
    setBusyRegistrationId(registration.id)
    try {
      const reviewed = action === 'approve'
        ? await shiftRegistrationService.approve(registration.id, currentUser.id, undefined, registration.version)
        : await shiftRegistrationService.reject(registration.id, currentUser.id, undefined, registration.version)
      setResults(current => new Map(current).set(registration.id, {
        registration_id: registration.id,
        action,
        success: true,
        registration: reviewed,
      }))
      setSelectedIds(current => {
        const next = new Set(current)
        next.delete(registration.id)
        return next
      })
      await onChanged()
    } catch (error) {
      setResults(current => new Map(current).set(registration.id, {
        registration_id: registration.id,
        action,
        success: false,
        error_message: error instanceof Error ? error.message : t('validationError'),
      }))
      toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
    } finally {
      setBusyRegistrationId(null)
    }
  }

  const reviewSelected = async (action: ShiftRegistrationReviewAction) => {
    if (busyAction || selectedActionableIds.length === 0) return
    if (!hasPermission(currentUser, 'shifts.approve_registration')) {
      toast({ title: t('error'), description: t('permissionDenied'), variant: 'destructive' })
      return
    }

    setBusyAction(action)
    try {
      const reviewResults = await shiftRegistrationService.bulkReview(
        selectedActionableIds,
        action,
        currentUser.id,
        undefined,
        Object.fromEntries(
          selectedActionableIds.map(id => [
            id,
            registrations.find(registration => registration.id === id)?.version ?? 1,
          ]),
        ),
      )
      setResults(new Map(reviewResults.map(result => [result.registration_id, result])))
      const succeeded = reviewResults.filter(result => result.success).length
      const failed = reviewResults.length - succeeded
      setSelectedIds(current => {
        const next = new Set(current)
        reviewResults.filter(result => result.success).forEach(result => next.delete(result.registration_id))
        return next
      })
      if (succeeded > 0) await onChanged()
      toast({
        title: failed === 0 ? t('success') : t('bulkStaffingPartialResult'),
        description: t('bulkStaffingResultSummary', { succeeded, failed }),
        variant: failed > 0 ? 'destructive' : 'success',
      })
    } catch (error) {
      toast({
        title: t('error'),
        description: error instanceof Error ? error.message : t('validationError'),
        variant: 'destructive',
      })
    } finally {
      setBusyAction(null)
    }
  }

  const working = busyAction !== null || busyRegistrationId !== null
  const filterGroups = [
    { id: 'role', label: t('operationalRoles'), values: roleFilter, change: setRoleFilter,
      options: (['host', 'support', 'technical'] as const).map(role => ({ value: role, label: t(role) })) },
    { id: 'shift', label: t('allShifts'), values: shiftFilter, change: setShiftFilter,
      options: [...shifts].sort((a, b) => `${a.date}${a.start_time}`.localeCompare(`${b.date}${b.start_time}`))
        .map(shift => ({ value: shift.id, label: `${shift.date} · ${shift.start_time} · ${shift.title || shift.id}` })) },
    { id: 'campaign', label: t('campaigns'), values: campaignFilter, change: setCampaignFilter,
      options: campaignOptions.map(id => ({ value: id, label: id })) },
    ...[
      { id: 'host', label: t('host'), values: hostFilter, change: setHostFilter, users: hostOptions },
      { id: 'support', label: t('support'), values: supportFilter, change: setSupportFilter, users: supportOptions },
      { id: 'technical', label: t('technical'), values: technicalFilter, change: setTechnicalFilter, users: technicalOptions },
    ].map(group => ({ ...group, options: group.users.map(user => ({ value: user.id, label: user.full_name })) })),
  ]
  return (
    <CalendarDialog open={open} onOpenChange={value => { if (!working) onOpenChange(value) }} title={t('bulkStaffingApproval')}
      testId="bulk-staffing-approval-dialog" footer={<>
        <span role="status">{t('selectedCount', { count: selectedActionableIds.length })}</span>
        <CalendarButton onClick={toggleAllFiltered} disabled={!filteredIds.length || working}>
          {allFilteredSelected ? t('clearSelection') : t('selectAll')}
        </CalendarButton>
        <CalendarButton kind="danger" disabled={!selectedActionableIds.length || working}
          onClick={() => void reviewSelected('reject')} data-testid="bulk-reject-selected">
          {busyAction === 'reject' ? t('loading') : t('rejectSelected')}
        </CalendarButton>
        <CalendarButton kind="primary" disabled={!selectedActionableIds.length || working}
          onClick={() => void reviewSelected('approve')} data-testid="bulk-approve-selected">
          {busyAction === 'approve' ? t('loading') : t('approveSelected')}
        </CalendarButton>
      </>}>
      <div className={styles.stack}>
        <p className={styles.hint}>{t('bulkStaffingApprovalDescription')}</p>
        <div><CalendarButton aria-expanded={showFilters} aria-controls="bulk-staffing-filter-panel"
          onClick={() => setShowFilters(value => !value)} data-testid="bulk-staffing-filter-toggle">{t('filters')}</CalendarButton></div>
        {showFilters && <section className={styles.fields} id="bulk-staffing-filter-panel">
          <label className={styles.field}>{t('date')}<input type="date" className={styles.control} value={dateFilter}
            onChange={event => setDateFilter(event.target.value)} data-testid="bulk-staffing-date-filter" /></label>
          {filterGroups.map(group => <details key={group.id} className={styles.field}>
            <summary className={styles.control} data-testid={`bulk-staffing-${group.id}-filter`}>{group.label} · {group.values.length || t('all')}</summary>
            <div className={styles.filterOptions}>{group.options.map(option => <label key={option.value} className={styles.filterOption}>
              <input type="checkbox" className={styles.inputCheck} checked={group.values.includes(option.value)}
                onChange={event => group.change(event.target.checked ? [...group.values, option.value] : group.values.filter(id => id !== option.value))} />
              {option.label}
            </label>)}</div>
          </details>)}
          <div><CalendarButton onClick={resetFilters} data-testid="bulk-staffing-reset-filters">{t('resetFilters')}</CalendarButton></div>
        </section>}
        {filteredRows.length ? <div className={styles.scroll} role="region" tabIndex={0} aria-label={t('bulkStaffingApproval')}>
          <table className={styles.data} data-testid="bulk-staffing-table">
            <thead><tr>
              <th scope="col"><input type="checkbox" className={styles.inputCheck} aria-label={t('selectAll')} checked={allFilteredSelected}
                ref={input => { if (input) input.indeterminate = !allFilteredSelected && filteredIds.some(id => selectedIds.has(id)) }}
                disabled={working} onChange={toggleAllFiltered} /></th>
              {[t('date'), t('shiftTitle'), t('staff'), t('role'), t('source'), t('status'), t('actions')]
                .map(label => <th scope="col" key={label}>{label}</th>)}
            </tr></thead>
            <tbody>{filteredRows.map(({ registration, shift, user }) => {
              const result = results.get(registration.id)
              return <tr key={registration.id} data-testid={`bulk-staffing-row-${registration.id}`}>
                <td><input type="checkbox" className={styles.inputCheck} checked={selectedIds.has(registration.id)} disabled={working}
                  aria-label={`${t('select')} ${user?.full_name || registration.user_id}`}
                  onChange={event => {
                    const selected = event.currentTarget.checked
                    setSelectedIds(current => {
                      const next = new Set(current)
                      if (selected) next.add(registration.id)
                      else next.delete(registration.id)
                      return next
                    })
                  }} /></td>
                <td>{format(new Date(`${shift.date}T00:00:00`), 'P', { locale: dateLocale })}<div className={styles.hint}>{formatShiftTimeRange(shift)}</div></td>
                <td>{shift.title || shift.id}</td>
                <td>{user?.full_name || registration.user_id}
                  {user && (user.status !== 'active' || user.archived_at || user.deleted_at) && <span className={styles.badge} data-tone="short">{t('inactive')}</span>}
                </td>
                <td>{t(registration.operational_role)}</td><td>{t(requestSourceLabels[registration.source])}</td>
                <td><span className={styles.badge} data-tone="preparing">{t('pending')}</span>
                  {result && !result.success && <div className={styles.error} data-testid={`bulk-staffing-error-${registration.id}`}>{result.error_message || result.error_code}</div>}
                </td>
                <td><div className={styles.actions}>
                  {onOpenShift && <CalendarButton onClick={() => onOpenShift(shift)} disabled={working}>{t('viewDetails')}</CalendarButton>}
                  <CalendarButton kind="primary" onClick={() => void reviewOne(registration, 'approve')} disabled={working}>{t('approve')}</CalendarButton>
                  <CalendarButton kind="danger" onClick={() => void reviewOne(registration, 'reject')} disabled={working}>{t('reject')}</CalendarButton>
                </div></td>
              </tr>
            })}</tbody>
          </table>
        </div> : <p role="status" data-testid="bulk-staffing-empty">{t('noPendingStaffingRequests')}</p>}
      </div>
    </CalendarDialog>
  )
}
