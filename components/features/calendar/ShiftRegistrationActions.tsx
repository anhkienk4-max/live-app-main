'use client'

import * as React from 'react'
import type { OperationalRole, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { hasPermission } from '@/lib/permissions'
import { useTranslation } from '@/lib/i18n'
import { getShiftRoleCapacities, brandService, platformService, shiftRegistrationService } from '@/lib/services/dataService'
import { resolveRegistrationCta, runEligibleRegistration, canSelfCancelRegistration, resolveSegmentRegistrationCta, type RegistrationSegment, type RegistrationCtaResult } from '@/lib/utils/shiftRegistration'
import { Button } from '@/components/ui/button'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { formatWallTimeInTimezone } from '@/lib/utils/staffingSemantics'
import { businessLocalDate } from '@/lib/utils/shiftUtils'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'

interface ShiftRegistrationActionsProps {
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

export function ShiftRegistrationActions({
  allShifts,
  compact = false,
  currentUser,
  disabled = false,
  onRegister,
  onCancel,
  registrations,
  role,
  shift,
  brandName,
  platformName,
}: ShiftRegistrationActionsProps) {
  const { language, t } = useTranslation()
  const enrichedShift = shift as Shift & { brand_name?: string; platform_name?: string }
  const [busyRole, setBusyRole] = React.useState<OperationalRole | null>(null)
  const [confirmation, setConfirmation] = React.useState<(RegistrationCtaResult & { segment?: RegistrationSegment; key: string }) | null>(null)
  const [roleDialogOpen, setRoleDialogOpen] = React.useState(false)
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

  return (
    <>
    <Dialog open={roleDialogOpen && confirmRole === null} onOpenChange={open => {
      if (open) { setRevision(value => value + 1); setRoleDialogOpen(true) }
      else if (!confirmRole && !busyRole) setRoleDialogOpen(false)
    }}>
      <DialogTrigger
        render={
          <Button
            className={compact ? 'h-8' : undefined}
            data-testid={`open-registration-roles-${shift.id}`}
            disabled={disabled}
            size="sm"
            type="button"
          />
        }
      >
        {t('register')}
      </DialogTrigger>
      <DialogContent data-testid={`registration-role-dialog-${shift.id}`} size="sm">
        <DialogHeader>
          <DialogTitle>{t('register')}</DialogTitle>
          <DialogDescription>{t('registrationStatus')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2" data-testid={`registration-role-options-${shift.id}`}>
          {!snapshot ? <p role="status" className="text-sm text-muted-foreground">{language === 'vi' ? 'Đang xác minh khung giờ…' : 'Checking shift segments…'}</p> : segmentReadFailed ? (
            <div role="alert" className="space-y-2 text-sm">
              <p>{language === 'vi' ? 'Không xác minh được khung ca. Chưa thể gửi đăng ký.' : 'Unable to verify shift segments. Registration is unavailable.'}</p>
              <Button variant="outline" onClick={() => setRevision(value => value + 1)}>{language === 'vi' ? 'Thử lại' : 'Retry'}</Button>
            </div>
          ) : snapshot.segments.length > 0 ? (
            <div className="max-h-[55dvh] space-y-3 overflow-y-auto" data-testid={`registration-segment-options-${shift.id}`}>
              <p className="text-xs text-muted-foreground">{language === 'vi' ? 'Chọn vai trò trong từng khung. Có thể gửi tiếp khung khác sau khi nhận kết quả. Hệ thống xác minh vị trí còn trống và trùng lịch khi gửi.' : 'Choose a role in each segment. Submit additional segments after receiving a result. Availability and conflicts are checked by the server.'}</p>
              {snapshot.segments.map(segment => {
                const rows = [...registrations.filter(r => r.shift_id !== shift.id), ...snapshot.registrations]
                const options = resolveSegmentRegistrationCta({ shift, segment, segments: snapshot.segments, registrations: rows, allShifts, user: currentUser }).filter(state => !role || state.role === role)
                return <section key={segment.id} className="space-y-2 rounded-lg border p-3" data-testid={`registration-segment-${segment.id}`}>
                  <h3 className="break-words text-sm font-medium">{segmentLabel(segment)}</h3>
                  {options.map(state => {
                    const required = state.role === 'host' ? segment.required_host_count : state.role === 'support' ? segment.required_support_count : segment.required_technical_count
                    const label = state.state === 'eligible' ? t('register') : state.state === 'pending' ? t('pending') : state.state === 'approved' ? t('approved') : state.state === 'full' ? t('full') : state.state === 'closed' ? t('registrationClosed') : state.state === 'conflict' ? t('scheduleConflict') : t('roleNotEligible')
                    return <div key={state.role} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm">
                      <span>{t(state.role)} · {t('required')}: {required}</span>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" className="min-h-11" disabled={disabled || busyRole !== null || state.state !== 'eligible'} data-testid={`register-segment-${segment.id}-${state.role}`} onClick={() => setConfirmation({ ...state, segment, key: readKey })}>{label}</Button>
                        {state.registration && onCancel && canSelfCancelRegistration(state.registration, shift) && <Button size="sm" variant="outline" disabled={disabled || busyRole !== null} onClick={async () => {
                          if (!window.confirm(language === 'vi' ? 'Hủy đăng ký khung này?' : 'Cancel this segment registration?')) return
                          setBusyRole(state.role)
                          try { await onCancel(state.registration!.id) } catch { /* Parent reports mutation errors. */ }
                          finally { setBusyRole(null); setRevision(value => value + 1) }
                        }}>{t('cancelRegistration')}</Button>}
                      </div>
                    </div>
                  })}
                </section>
              })}
            </div>
          ) : visibleStates.map(state => {
            const capacity = capacities.find(item => item.role === state.role)
            const stateLabel = state.state === 'eligible' ? t('register')
              : state.state === 'pending' ? t('pending')
              : state.state === 'approved' ? t('approved')
              : state.state === 'full' ? t('full')
              : state.state === 'conflict' ? t('scheduleConflict')
              : state.state === 'closed' ? t('registrationClosed')
              : t('roleNotEligible')
            return (
              <div className="flex items-center justify-between gap-3 rounded-lg border p-3" data-testid={`registration-role-${shift.id}-${state.role}-${state.state}`} key={state.role}>
                <div className="min-w-0">
                  <p className="font-medium">{t(state.role)}</p>
                  <p className="text-xs text-muted-foreground">
                    {t('confirmedCount')}: {capacity?.approved ?? 0}/{capacity?.required ?? 0} · {t('pending')}: {capacity?.pending ?? 0}
                  </p>
                </div>
                {(state.state === 'pending' || state.state === 'approved') && state.registration ? (
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center rounded-md px-2 py-1 text-xs font-medium ${state.state === 'approved' ? 'bg-green-100 text-green-800 border border-green-200' : 'bg-amber-100 text-amber-800 border border-amber-200'}`}>
                      {stateLabel}
                    </span>
                    {onCancel && canSelfCancelRegistration(state.registration, shift) ? (
                      <Button
                        data-testid={`cancel-shift-registration-${shift.id}-${state.role}`}
                        disabled={disabled || busyRole !== null}
                        onClick={async () => {
                          if (window.confirm('Bạn có chắc chắn muốn hủy đăng ký ca này?')) {
                            setBusyRole(state.role)
                            try {
                              await onCancel(state.registration!.id)
                            } finally {
                              setBusyRole(null)
                            }
                          }
                        }}
                        size="sm"
                        variant="outline"
                        type="button"
                        className="h-8 text-xs border-red-200 text-red-700 hover:bg-red-50"
                      >
                        {busyRole === state.role ? t('loading') : 'Hủy đăng ký'}
                      </Button>
                    ) : (state.registration.source === 'manual_assignment' || state.registration.status === 'manually_assigned') ? (
                      <span className="text-[11px] text-muted-foreground italic" data-testid={`manual-assignment-notice-${shift.id}-${state.role}`}>
                        Chỉ định (cần Quản lý gỡ)
                      </span>
                    ) : null}
                  </div>
                ) : (
                  <Button
                    data-testid={`register-shift-${shift.id}-${state.role}`}
                    disabled={disabled || busyRole !== null || state.state !== 'eligible'}
                    onClick={() => setConfirmation({ ...state, key: readKey })}
                    size="sm"
                    type="button"
                  >
                    {busyRole === state.role ? t('loading') : stateLabel}
                  </Button>
                )}
              </div>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
    <Dialog
      open={confirmRole !== null}
      onOpenChange={open => { if (!open && busyRole === null) setConfirmation(null) }}
    >
      <DialogContent data-testid={`registration-confirm-dialog-${shift.id}`} size="sm">
        <DialogHeader>
          <DialogTitle>Xác nhận đăng ký ca</DialogTitle>
          <DialogDescription>
            Kiểm tra thông tin ca trước khi gửi yêu cầu. Việc đăng ký không đồng nghĩa với được duyệt.
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[90px_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Brand</dt>
          <dd data-testid="registration-confirm-brand-name">
            {resolvedBrandName || (isBrandResolving ? (language === 'vi' ? 'Đang tải...' : 'Loading...') : (language === 'vi' ? '— Chưa phân loại —' : '— Unassigned —'))}
          </dd>
          <dt className="text-muted-foreground">Platform</dt>
          <dd data-testid="registration-confirm-platform-name">
            {resolvedPlatformName || (isPlatformResolving ? (language === 'vi' ? 'Đang tải...' : 'Loading...') : (language === 'vi' ? '— Chưa phân loại —' : '— Unassigned —'))}
          </dd>
          <dt className="text-muted-foreground">Ngày</dt>
          <dd>{shift.date}</dd>
          <dt className="text-muted-foreground">Giờ</dt>
          <dd>{confirmRole?.segment ? segmentLabel(confirmRole.segment) : <>{shift.start_time} – {shift.end_time}{shift.crosses_midnight ? ' (qua ngày)' : ''}</>}</dd>
          <dt className="text-muted-foreground">Role</dt>
          <dd>{confirmRole ? t(confirmRole.role) : ''}</dd>
        </dl>
        <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid={`registration-pending-notice-${shift.id}`}>
          Sau khi xác nhận, yêu cầu sẽ ở trạng thái <strong>Chờ duyệt</strong> cho tới khi Admin/Leader quyết định.
        </p>
        <div className="flex justify-end gap-2">
          <Button
            data-testid={`registration-confirm-cancel-${shift.id}`}
            disabled={busyRole !== null}
            onClick={() => setConfirmation(null)}
            type="button"
            variant="outline"
          >
            Hủy
          </Button>
          <Button
            data-testid={`registration-confirm-submit-${shift.id}`}
            disabled={busyRole !== null || !segmentReadReady || confirmRole?.state !== 'eligible'}
            onClick={() => { if (confirmRole) void runRegister(confirmRole) }}
            type="button"
          >
            {busyRole !== null ? t('loading') : 'Xác nhận gửi đăng ký'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
    </>
  )
}
