'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { format } from 'date-fns'
import { enUS, vi } from 'date-fns/locale'
import { FileText, Lock, LockOpen, Pencil, Radio, UserPlus } from 'lucide-react'
import type { Brand, Campaign, OperationalRole, Platform, Report, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { isStaffedRegistration, shiftRegistrationService, shiftService } from '@/lib/services/dataService'
import { hasPermission } from '@/lib/permissions'
import { formatShiftEndDate, formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { reportShiftHref } from '@/lib/utils/reportTarget'
import { pageRange, type PageSize } from '@/lib/utils/pagination'
import { useTranslation } from '@/lib/i18n'
import { useToast } from '@/components/ui/toast'
import { resolveRegistrationCta } from '@/lib/utils/shiftRegistration'
import { CalendarRegistrationActions } from './CalendarRegistrationActions'
import { CalendarButton, CalendarDialog, CalendarPager } from './CalendarControls'
import { CalendarShiftBrand, CalendarShiftStaffing, CalendarShiftStatus } from './CalendarShiftDisplay'
import { shiftsForCalendarDate } from './MonthView'
import styles from './calendarStyles'

interface DaySessionsDialogProps {
  open: boolean
  date: Date | null
  shifts: Shift[]
  allShifts?: Shift[]
  brands: Brand[]
  platforms: Platform[]
  campaigns: Campaign[]
  users: User[]
  registrations: ShiftRegistration[]
  reports: Report[]
  reportsReady?: boolean
  currentUser: User | null
  onOpenChange: (open: boolean) => void
  onViewShift: (shift: Shift) => void
  onEditShift: (shift: Shift) => void
  onChanged: () => Promise<void> | void
}

const roleAssignmentField: Record<OperationalRole, 'host_id' | 'support_id' | 'technical_id'> = {
  host: 'host_id',
  support: 'support_id',
  technical: 'technical_id',
}

const roleImportedNameField: Record<OperationalRole, 'host_names' | 'assistant_names' | 'technical_names'> = {
  host: 'host_names',
  support: 'assistant_names',
  technical: 'technical_names',
}

export function resolveDaySessionRoleNames({
  fallback,
  registrations,
  role,
  shift,
  users,
}: {
  fallback: string
  registrations: ShiftRegistration[]
  role: OperationalRole
  shift: Shift
  users: User[]
}) {
  const directAssignment = shift[roleAssignmentField[role]]
  const assignedUserIds = new Set([
    ...(directAssignment ? [directAssignment] : []),
    ...registrations
      .filter(registration =>
        registration.shift_id === shift.id &&
        registration.operational_role === role &&
        isStaffedRegistration(registration),
      )
      .map(registration => registration.user_id),
  ])
  const assignedNames = [...assignedUserIds]
    .map(userId => users.find(user => user.id === userId)?.full_name?.trim())
    .filter((name): name is string => Boolean(name))

  if (assignedNames.length > 0) return assignedNames.join(', ')

  const importedNames = shift[roleImportedNameField[role]]
    ?.map(name => name.trim())
    .filter(Boolean) ?? []

  return importedNames.join(', ') || fallback
}

export function DaySessionsDialog({
  open, date, shifts, allShifts = shifts, brands, platforms, campaigns, users, registrations, reports, reportsReady = true,
  currentUser, onOpenChange, onViewShift, onEditShift, onChanged,
}: DaySessionsDialogProps) {
  const { language, t } = useTranslation()
  const { toast } = useToast()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<PageSize>(10)
  const [busy, setBusy] = useState(false)
  const mutating = useRef(false)
  const locale = language === 'vi' ? vi : enUS
  const dayShifts = date ? shiftsForCalendarDate(shifts, date) : []
  const range = pageRange(dayShifts.length, page, pageSize)
  const canEdit = hasPermission(currentUser, 'shifts.edit')
  const canApprove = hasPermission(currentUser, 'shifts.approve_registration')
  const canLock = hasPermission(currentUser, 'shifts.lock')

  async function run(action: () => Promise<unknown>, success: string, reportToCaller = false) {
    if (mutating.current) return
    mutating.current = true
    setBusy(true)
    try {
      await action()
      await onChanged()
      toast({ title: t('success'), description: success, variant: 'success' })
    } catch (error) {
      toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
      if (reportToCaller) throw error
    } finally {
      mutating.current = false
      setBusy(false)
    }
  }

  return (
    <CalendarDialog open={open} onOpenChange={onOpenChange} title={t('liveSessionsOn', { date: date ? format(date, 'P', { locale }) : '' })}
      testId="calendar-day-sessions" footer={
        <CalendarPager page={page} pageSize={pageSize} total={dayShifts.length} onPageChange={setPage}
          onPageSizeChange={size => { setPageSize(size); setPage(1) }} />
      }>
      {dayShifts.length ? <div className={styles.stack}>{dayShifts.slice(range.from - 1, range.to).map(shift => {
        const report = reports.find(candidate => candidate.shift_id === shift.id)
        const brand = brands.find(item => item.id === shift.brand_id)
        const platform = platforms.find(item => item.id === shift.platform_id)
        const campaign = campaigns.find(item => item.id === shift.campaign_id)
        const shiftRegistrations = registrations.filter(row => row.shift_id === shift.id)
        const mine = shiftRegistrations.filter(row => row.user_id === currentUser?.id && (row.status === 'pending' || isStaffedRegistration(row)))
        const available = currentUser ? resolveRegistrationCta({ allShifts, registrations, shift, user: currentUser }) : []
        const registrationStatus = mine.length
          ? mine.map(row => `${t(row.operational_role)} · ${t(row.status === 'manually_assigned' ? 'manuallyAssigned' : row.status)}`).join(', ')
          : available.some(state => state.state === 'eligible') ? t('available')
            : available.some(state => state.state === 'full') ? t('full')
              : available.some(state => state.state === 'conflict') ? t('scheduleConflict') : t('registrationClosed')
        const endDate = formatShiftEndDate(shift)
        const liveUrl = shift.live_link && /^https?:\/\//i.test(shift.live_link) ? shift.live_link : null
        return (
          <article className={`${styles.panel} ${styles.card}`} key={shift.id} data-shift-brand={shift.brand_id}>
            <div className={styles.toolbar}>
              <button type="button" className={styles.name} onClick={() => onViewShift(shift)}>{shift.title || brand?.name || shift.id}</button>
              <CalendarShiftStatus status={shift.status} />
            </div>
            <CalendarShiftBrand shift={shift} brand={brand} platform={platform} />
            <p className={styles.hint}>{[shift.date, formatShiftTimeRange(shift), campaign?.name, endDate && `${t('endsNextDay')}: ${endDate}`].filter(Boolean).join(' · ')}</p>
            <CalendarShiftStaffing shift={shift} registrations={shiftRegistrations} users={users} showNames />
            <div className={styles.row}>
              <span className={styles.badge}>{registrationStatus}</span>
              <span className={styles.hint}>{t('reportStatus')} · {!reportsReady ? t('notProvided') : report
                ? (report.status === 'in_review' ? t('inReview') : t(report.status || (report.metrics_confirmed ? 'confirmed' : 'draft'))) : t('notUpdated')}</span>
            </div>
            {report && <div className={styles.row}>
              <span className={styles.badge}>GMV · {report.gmv?.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US') ?? '—'}</span>
              <span className={styles.badge}>{t('orders')} · {report.orders ?? '—'}</span>
            </div>}
            {!!liveUrl && <a href={liveUrl} className={styles.name} target="_blank" rel="noreferrer">{t('liveUrl')}</a>}
            {canApprove && currentUser && shiftRegistrations.filter(row => row.status === 'pending').map(row => (
              <div className={styles.toolbar} key={row.id}>
                <span className={styles.hint}>{users.find(user => user.id === row.user_id)?.full_name ?? t('notUpdated')} · {t(row.operational_role)}</span>
                <div className={styles.actions}>
                  <CalendarButton disabled={busy} onClick={() => void run(() => shiftRegistrationService.approve(row.id, currentUser.id, undefined, row.version), t('registrationApproved'))}>{t('approve')}</CalendarButton>
                  <CalendarButton kind="danger" disabled={busy} onClick={() => void run(() => shiftRegistrationService.reject(row.id, currentUser.id, undefined, row.version), t('rejected'))}>{t('reject')}</CalendarButton>
                </div>
              </div>
            ))}
            <div className={styles.actions}>
              <CalendarButton data-testid={`day-session-view-shift-${shift.id}`} onClick={() => onViewShift(shift)}>{t('viewShiftDetail')}</CalendarButton>
              {['preparing', 'live', 'paused'].includes(shift.status) && <Link className={styles.button} href="/live"><Radio aria-hidden="true" />{t('openLiveMonitor')}</Link>}
              {shift.status === 'completed' && <Link className={styles.button} href={reportShiftHref(shift.id)}><FileText aria-hidden="true" />{t('openFinalReport')}</Link>}
              {currentUser && <CalendarRegistrationActions
                shift={shift} allShifts={allShifts} brandName={brand?.name} platformName={platform?.name} currentUser={currentUser}
                disabled={busy} registrations={registrations} onRegister={(role, segmentId) => run(
                  () => segmentId
                    ? shiftRegistrationService.registerForSegment(segmentId, currentUser.id, role)
                    : shiftRegistrationService.register(shift.id, currentUser.id, role),
                  t('registrationPending'), true,
                )} onCancel={id => {
                  const row = mine.find(item => item.id === id)
                  return run(() => row ? shiftRegistrationService.cancel(row.id, currentUser.id, undefined, row.version)
                    : Promise.reject(new Error('REGISTRATION_CHANGED')), t('registrationCancelled'), true)
                }} />}
              {canEdit && <>
                <CalendarButton onClick={() => onEditShift(shift)}><Pencil aria-hidden="true" />{t('editShift')}</CalendarButton>
                <CalendarButton onClick={() => onViewShift(shift)}><UserPlus aria-hidden="true" />{t('manageStaff')}</CalendarButton>
              </>}
              {canLock && shift.status === 'scheduled' && (
                <CalendarButton disabled={busy} onClick={() => void (shift.registration_locked
                  ? run(() => shiftService.reopen(shift.id, undefined, shift.version), t('reopenShift'))
                  : run(() => shiftService.lock(shift.id, undefined, shift.version), t('lockShift')))}>
                  {shift.registration_locked ? <><LockOpen aria-hidden="true" />{t('reopenShift')}</> : <><Lock aria-hidden="true" />{t('lockShift')}</>}
                </CalendarButton>
              )}
            </div>
          </article>
        )
      })}</div> : <p className={styles.status}>{t('noSessionsForDay')}</p>}
    </CalendarDialog>
  )
}
