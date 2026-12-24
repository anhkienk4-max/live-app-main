'use client'

import * as React from 'react'
import type { OperationalRole, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { hasPermission } from '@/lib/permissions'
import { useTranslation } from '@/lib/i18n'
import { getShiftRoleCapacities, brandService, platformService, shiftRegistrationService } from '@/lib/services/dataService'
import { resolveRegistrationCta, runEligibleRegistration, canSelfCancelRegistration, resolveSegmentRegistrationCta, type RegistrationSegment, type RegistrationCtaResult } from '@/lib/utils/shiftRegistration'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { formatWallTimeInTimezone } from '@/lib/utils/staffingSemantics'
import { businessLocalDate } from '@/lib/utils/shiftUtils'
import { CalendarButton, CalendarDialog } from './CalendarControls'
import styles from './calendarStyles'

interface CalendarRegistrationActionsProps {
  allShifts?: Shift[]
  compact?: boolean
  currentUser: User | null
  disabled?: boolean
  onRegister: (role: OperationalRole, segmentId?: string) => Promise<void>
  onCancel?: (registrationId: string) => Promise<void>
  registrations: ShiftRegistration[]
  role?: OperationalRole
  shift: Shift
  brandName?: string
  platformName?: string
}

export function CalendarRegistrationActions({
  allShifts,
  currentUser,
  disabled = false,
  onRegister,
  onCancel,
  registrations,
  role,
  shift,
  brandName,
  platformName,
}: CalendarRegistrationActionsProps) {
  const { language, t } = useTranslation()
  const enrichedShift = shift as Shift & { brand_name?: string; platform_name?: string }
  const [busyRole, setBusyRole] = React.useState<OperationalRole | null>(null)
  const [confirmation, setConfirmation] = React.useState<(RegistrationCtaResult & { segment?: RegistrationSegment; key: string }) | null>(null)
  const [roleDialogOpen, setRoleDialogOpen] = React.useState(false)
  const [cancelTarget, setCancelTarget] = React.useState<{ registration: ShiftRegistration; role: OperationalRole; key: string } | null>(null)
  const [revision, setRevision] = React.useState(0)
  const readKey = [currentUser?.id, currentUser?.system_permission ?? currentUser?.role, shift.id, shift.version, revision].join(':')
  const confirmRole = confirmation?.key === readKey ? confirmation : null
  const [segmentRead, setSegmentRead] = React.useState<{ key: string; segments: RegistrationSegment[]; registrations: ShiftRegistration[]; failed: boolean } | null>(null)
  const snapshot = segmentRead?.key === readKey ? segmentRead : null
  const segmentHints = Boolean(shift.staffing_segments?.length || shift.persisted_staffing_segments?.length || registrations.some(r => r.shift_id === shift.id && r.staffing_segment_id))
  const segmentReadFailed = Boolean(snapshot && (snapshot.failed || (segmentHints && !snapshot.segments.length)))
  const segmentReadReady = Boolean(snapshot && !segmentReadFailed)
  React.useEffect(() => {
    if (!roleDialogOpen || !currentUser?.id || !hasPermission(currentUser, 'shifts.register')) return
    const controller = new AbortController()
    void withReadDeadline(() => Promise.all([
      shiftRegistrationService.getSegmentsForShift(shift.id),
      shiftRegistrationService.getForShift(shift.id),
    ]), 30_000, controller.signal).then(([segments, rows]) => {
      if (!controller.signal.aborted) setSegmentRead({ key: readKey, segments, registrations: rows, failed: false })
    }).catch(() => {
      if (!controller.signal.aborted) setSegmentRead({ key: readKey, segments: [], registrations: [], failed: true })
    })
    return () => controller.abort()
  }, [roleDialogOpen, currentUser, readKey, shift.id])
  const segmentLabel = (segment: RegistrationSegment) => {
    const start = new Date(segment.start_at)
    const end = new Date(segment.end_at)
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return 'K' + segment.segment_index
    return `K${String(segment.segment_index).padStart(2, '0')} · ${businessLocalDate(start, shift.timezone)} ${formatWallTimeInTimezone(start, shift.timezone)} – ${businessLocalDate(end, shift.timezone)} ${formatWallTimeInTimezone(end, shift.timezone)}`
  }
  const [loadedBrand, setLoadedBrand] = React.useState<{ id: string; name: string } | null>(null)
  const [loadedPlatform, setLoadedPlatform] = React.useState<{ id: string; name: string } | null>(null)
  const [brandFetchDone, setBrandFetchDone] = React.useState(false)
  const [platformFetchDone, setPlatformFetchDone] = React.useState(false)
  const resolvedBrandName = brandName ?? enrichedShift.brand_name
    ?? (loadedBrand?.id === shift.brand_id ? loadedBrand.name : undefined)
  const resolvedPlatformName = platformName ?? enrichedShift.platform_name
    ?? (loadedPlatform?.id === shift.platform_id ? loadedPlatform.name : undefined)
  const isBrandResolving = !brandName && !enrichedShift.brand_name && !brandFetchDone
  const isPlatformResolving = !platformName && !enrichedShift.platform_name && !platformFetchDone

  React.useEffect(() => {
    if (brandName || enrichedShift.brand_name) return
    let cancelled = false
    void brandService.getAll().then(all => {
      const match = all.find(b => b.id === shift.brand_id)
      if (!cancelled) {
        if (match) setLoadedBrand({ id: shift.brand_id, name: match.name })
        setBrandFetchDone(true)
      }
    }).catch(() => {
      if (!cancelled) setBrandFetchDone(true)
    })
    return () => { cancelled = true }
  }, [brandName, shift.brand_id, enrichedShift.brand_name])

  React.useEffect(() => {
    if (platformName || enrichedShift.platform_name) return
    let cancelled = false
    void platformService.getAll().then(all => {
      const match = all.find(p => p.id === shift.platform_id)
      if (!cancelled) {
        if (match) setLoadedPlatform({ id: shift.platform_id, name: match.name })
        setPlatformFetchDone(true)
      }
    }).catch(() => {
      if (!cancelled) setPlatformFetchDone(true)
    })
    return () => { cancelled = true }
  }, [platformName, shift.platform_id, enrichedShift.platform_name])

  const capacities = React.useMemo(() => getShiftRoleCapacities(shift, registrations), [registrations, shift])

  if (!currentUser || !hasPermission(currentUser, 'shifts.register')) return null

  const states = resolveRegistrationCta({
    allShifts: allShifts?.length ? allShifts : [shift],
    registrations: snapshot && !segmentReadFailed ? [...registrations.filter(r => r.shift_id !== shift.id), ...snapshot.registrations] : registrations,
    shift,
    user: currentUser,
  })

  const visibleStates = states.filter(state => !role || state.role === role)
  if (visibleStates.length === 0) return null

  const runRegister = async (state: RegistrationCtaResult & { segment?: RegistrationSegment; key: string }) => {
    if (busyRole || disabled || state.state !== 'eligible' || !segmentReadReady || !snapshot || state.key !== readKey) return
    if (state.segment ? !snapshot.segments.some(s => s.id === state.segment?.id) : snapshot.segments.length > 0) return
    setBusyRole(state.role)
    try {
      const registered = await runEligibleRegistration(state, selectedRole => onRegister(selectedRole, state.segment?.id))
      if (registered) {
        setConfirmation(null)
        setRevision(value => value + 1)
      }
    } catch {
      // The parent already displays the registration error; keep this dialog open without an unhandled rejection.
    } finally {
      setBusyRole(null)
    }
  }

  const cancelling = cancelTarget?.key === readKey ? cancelTarget : null
  const vi = language === 'vi'
  const labels = {
    eligible: t('register'),
    pending: t('pending'),
    approved: t('approved'),
    full: t('full'),
    conflict: t('scheduleConflict'),
    closed: t('registrationClosed'),
    unauthorized: t('roleNotEligible'),
  }
  const statusLabel = (state: RegistrationCtaResult) => labels[state.state as keyof typeof labels] ?? t('roleNotEligible')
  const renderOption = (state: RegistrationCtaResult, segment?: RegistrationSegment) => {
    const capacity = capacities.find(item => item.role === state.role)
    const required = segment
      ? { host: segment.required_host_count, support: segment.required_support_count, technical: segment.required_technical_count }[state.role]
      : capacity?.required ?? 0
    const record = state.registration
    const canCancel = !!record && !!onCancel && canSelfCancelRegistration(record, shift)
    return (
      <div className={styles.agendaItem} key={state.role}
        data-testid={segment ? undefined : `registration-role-${shift.id}-${state.role}-${state.state}`}>
        <div className={styles.agendaMain}>
          <strong>{t(state.role)}</strong>
          <span className={styles.hint}>
            {segment ? `${t('required')}: ${required}` : `${t('confirmedCount')}: ${capacity?.approved ?? 0}/${required} · ${t('pending')}: ${capacity?.pending ?? 0}`}
          </span>
        </div>
        <div className={styles.actions}>
          {state.state === 'eligible' ? <CalendarButton kind="primary" disabled={disabled || busyRole !== null}
            data-testid={segment ? `register-segment-${segment.id}-${state.role}` : `register-shift-${shift.id}-${state.role}`}
            onClick={() => setConfirmation({ ...state, segment, key: readKey })}>{t('register')}</CalendarButton>
            : <span className={styles.badge} data-tone={state.state === 'approved' ? 'completed' : state.state === 'pending' ? 'preparing' : 'scheduled'}>{statusLabel(state)}</span>}
          {canCancel && record && <CalendarButton kind="danger" disabled={disabled || busyRole !== null}
            data-testid={`cancel-shift-registration-${shift.id}-${state.role}`}
            onClick={() => setCancelTarget({ registration: record, role: state.role, key: readKey })}>{t('cancelRegistration')}</CalendarButton>}
          {!canCancel && record && (record.source === 'manual_assignment' || record.status === 'manually_assigned') &&
            <span className={styles.hint} data-testid={`manual-assignment-notice-${shift.id}-${state.role}`}>{vi ? 'Chỉ định (cần Quản lý gỡ)' : 'Assigned by a manager'}</span>}
        </div>
      </div>
    )
  }

  const cancelRegistration = async () => {
    if (!cancelling || !onCancel || busyRole || !canSelfCancelRegistration(cancelling.registration, shift)) return
    setBusyRole(cancelling.role)
    try {
      await onCancel(cancelling.registration.id)
      setCancelTarget(null)
    } catch {
      // The caller reports mutation errors.
    } finally {
      setBusyRole(null)
      setRevision(value => value + 1)
    }
  }

  return (
    <>
      <CalendarButton data-testid={`open-registration-roles-${shift.id}`} disabled={disabled}
        onClick={() => { setRevision(value => value + 1); setRoleDialogOpen(true) }}>
        {t('register')}
      </CalendarButton>
      <CalendarDialog open={roleDialogOpen && !confirmRole && !cancelling}
        onOpenChange={open => { if (!open && !confirmRole && !cancelling && !busyRole) setRoleDialogOpen(false) }}
        title={t('register')} testId={`registration-role-dialog-${shift.id}`}>
        <div className={styles.stack} data-testid={`registration-role-options-${shift.id}`}>
          {!snapshot ? <p role="status" className={styles.status}>{vi ? 'Đang xác minh khung giờ…' : 'Checking shift segments…'}</p>
            : segmentReadFailed ? <div role="alert" className={styles.stack}>
              <p>{vi ? 'Không xác minh được khung ca. Chưa thể gửi đăng ký.' : 'Unable to verify shift segments. Registration is unavailable.'}</p>
              <div><CalendarButton onClick={() => setRevision(value => value + 1)}>{t('tryAgain')}</CalendarButton></div>
            </div>
              : snapshot.segments.length > 0 ? <div className={styles.stack} data-testid={`registration-segment-options-${shift.id}`}>
                {snapshot.segments.map(segment => {
                  const rows = [...registrations.filter(row => row.shift_id !== shift.id), ...snapshot.registrations]
                  const options = resolveSegmentRegistrationCta({ shift, segment, segments: snapshot.segments, registrations: rows, allShifts, user: currentUser })
                    .filter(state => !role || state.role === role)
                  return <section key={segment.id} className={styles.panel} data-testid={`registration-segment-${segment.id}`}>
                    <header className={styles.subhead}><h3>{segmentLabel(segment)}</h3></header>
                    {options.map(state => renderOption(state, segment))}
                  </section>
                })}
              </div> : <div className={styles.panel}>{visibleStates.map(state => renderOption(state))}</div>}
        </div>
      </CalendarDialog>
      <CalendarDialog open={!!confirmRole} onOpenChange={open => { if (!open && !busyRole) setConfirmation(null) }}
        title={vi ? 'Xác nhận đăng ký ca' : 'Confirm shift registration'} testId={`registration-confirm-dialog-${shift.id}`} footer={<>
          <CalendarButton data-testid={`registration-confirm-cancel-${shift.id}`} disabled={busyRole !== null} onClick={() => setConfirmation(null)}>{t('cancel')}</CalendarButton>
          <CalendarButton kind="primary" data-testid={`registration-confirm-submit-${shift.id}`}
            disabled={busyRole !== null || !segmentReadReady || confirmRole?.state !== 'eligible'}
            onClick={() => { if (confirmRole) void runRegister(confirmRole) }}>
            {busyRole ? t('loading') : vi ? 'Xác nhận gửi đăng ký' : 'Submit registration'}
          </CalendarButton>
        </>}>
        <dl className={styles.fields}>
          <div><dt className={styles.hint}>{t('brand')}</dt><dd data-testid="registration-confirm-brand-name">{resolvedBrandName || (isBrandResolving ? t('loading') : t('notUpdated'))}</dd></div>
          <div><dt className={styles.hint}>{t('platform')}</dt><dd data-testid="registration-confirm-platform-name">{resolvedPlatformName || (isPlatformResolving ? t('loading') : t('notUpdated'))}</dd></div>
          <div><dt className={styles.hint}>{t('date')}</dt><dd>{shift.date}</dd></div>
          <div><dt className={styles.hint}>{t('time')}</dt><dd>{confirmRole?.segment ? segmentLabel(confirmRole.segment) : `${shift.start_time} – ${shift.end_time}`}</dd></div>
          <div><dt className={styles.hint}>{t('role')}</dt><dd>{confirmRole ? t(confirmRole.role) : '—'}</dd></div>
        </dl>
        <p className={styles.status} data-testid={`registration-pending-notice-${shift.id}`}>
          {vi ? 'Sau khi xác nhận, yêu cầu sẽ ở trạng thái Chờ duyệt cho tới khi Admin/Leader quyết định.' : 'After submission, the request is pending until an Admin or Leader decides.'}
        </p>
      </CalendarDialog>
      <CalendarDialog open={!!cancelling} onOpenChange={open => { if (!open && !busyRole) setCancelTarget(null) }}
        title={t('cancelRegistration')} footer={<>
          <CalendarButton disabled={!!busyRole} onClick={() => setCancelTarget(null)}>{t('close')}</CalendarButton>
          <CalendarButton kind="danger" disabled={!!busyRole} onClick={() => void cancelRegistration()}>{t('cancelRegistration')}</CalendarButton>
        </>}>
        <p>{shift.title || shift.id} · {cancelling ? t(cancelling.role) : ''}</p>
      </CalendarDialog>
    </>
  )
}
