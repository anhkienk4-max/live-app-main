'use client'

import * as React from 'react'
import { CalendarButton, CalendarDialog } from './CalendarControls'
import styles from './calendarStyles'
import { Shift, User, OperationalRole } from '@/lib/types/database.types'
import { useTranslation } from '@/lib/i18n'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { getAuthMode } from '@/lib/auth/authMode'
import { shiftRegistrationService } from '@/lib/services/dataService'
import { readBulkStaffingCandidates } from '@/lib/services/supabaseStaffingCandidateService'
import { useToast } from '@/components/ui/toast'

interface BulkStaffingAssignDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  selectedShiftIds: string[]
  shifts: Shift[]
  users: User[]
  onSuccess: (assignedShiftIds: string[]) => void
}

export function BulkStaffingAssignDialog({
  open,
  onOpenChange,
  selectedShiftIds,
  shifts,
  users,
  onSuccess,
}: BulkStaffingAssignDialogProps) {
  const { t, language } = useTranslation()
  const { currentUser } = useCurrentUser()
  const { toast } = useToast()

  const [selectedUserId, setSelectedUserId] = React.useState<string>('')
  const [selectedRole, setSelectedRole] = React.useState<OperationalRole>('host')
  const [candidateSearch, setCandidateSearch] = React.useState('')
  const [candidateResolution, setCandidateResolution] = React.useState<{
    requestKey: string
    candidates: Array<{ id: string; full_name: string }>
    failed: boolean
  } | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [progress, setProgress] = React.useState<{ current: number; total: number } | null>(null)
  const [result, setResult] = React.useState<{
    succeeded: string[]
    failed: Array<{ shiftId: string; error: string }>
  } | null>(null)

  const supabaseMode = getAuthMode() === 'supabase'
  const selectedShiftKey = React.useMemo(
    () => JSON.stringify([...new Set(selectedShiftIds)].sort()),
    [selectedShiftIds],
  )
  const candidateRequestKey = JSON.stringify({ open, selectedShiftKey, selectedRole, candidateSearch })

  React.useEffect(() => {
    if (!open || !supabaseMode) return

    let cancelled = false
    const shiftIds = JSON.parse(selectedShiftKey) as string[]
    void readBulkStaffingCandidates({
      shiftIds,
      role: selectedRole,
      search: candidateSearch,
    }).then(candidates => {
      if (!cancelled) {
        setCandidateResolution({
          requestKey: candidateRequestKey,
          candidates: candidates.map(candidate => ({ id: candidate.user_id, full_name: candidate.full_name })),
          failed: false,
        })
      }
    }).catch(() => {
      if (!cancelled) {
        setCandidateResolution({ requestKey: candidateRequestKey, candidates: [], failed: true })
      }
    })

    return () => { cancelled = true }
  }, [candidateRequestKey, candidateSearch, open, selectedRole, selectedShiftKey, supabaseMode])

  const hasCurrentCandidateResolution = candidateResolution?.requestKey === candidateRequestKey
  const candidatesLoading = open && supabaseMode && !hasCurrentCandidateResolution
  const candidateLoadFailed = hasCurrentCandidateResolution && candidateResolution.failed
  const scopedCandidates = React.useMemo(
    () => hasCurrentCandidateResolution ? candidateResolution.candidates : [],
    [candidateResolution, hasCurrentCandidateResolution],
  )

  const activeUsers = React.useMemo(() => {
    const normalizedSearch = candidateSearch.trim().toLocaleLowerCase()
    return users.filter(user => user.status === 'active'
      && (!user.account_status || user.account_status === 'active')
      && (!normalizedSearch || user.full_name.toLocaleLowerCase().includes(normalizedSearch)))
  }, [candidateSearch, users])

  const eligibleUsers = React.useMemo<Array<{ id: string; full_name: string; email?: string }>>(() => {
    if (supabaseMode) return scopedCandidates
    return activeUsers
      .filter(user => !user.operational_roles || user.operational_roles.includes(selectedRole))
      .map(user => ({ id: user.id, full_name: user.full_name, email: user.email }))
  }, [activeUsers, scopedCandidates, selectedRole, supabaseMode])

  const duplicateNames = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const user of eligibleUsers) counts.set(user.full_name, (counts.get(user.full_name) ?? 0) + 1)
    return counts
  }, [eligibleUsers])

  const handleAssign = async () => {
    if (!currentUser || !selectedUserId || selectedShiftIds.length === 0) return
    setBusy(true)
    setResult(null)
    setProgress({ current: 0, total: selectedShiftIds.length })

    const succeeded: string[] = []
    const failed: Array<{ shiftId: string; error: string }> = []

    for (let i = 0; i < selectedShiftIds.length; i++) {
      const shiftId = selectedShiftIds[i]
      const targetShift = shifts.find(s => s.id === shiftId)
      setProgress({ current: i + 1, total: selectedShiftIds.length })
      try {
        await shiftRegistrationService.assignManually(
          shiftId,
          selectedUserId,
          selectedRole,
          currentUser.id,
          targetShift?.version,
        )
        succeeded.push(shiftId)
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Assignment failed'
        failed.push({ shiftId, error: message })
      }
    }

    setResult({ succeeded, failed })
    setBusy(false)

    if (failed.length === 0) {
      toast({
        title: language === 'vi' ? 'Phân bổ nhân sự thành công' : 'Staffing assigned',
        description: language === 'vi'
          ? `Đã phân bổ nhân sự cho ${succeeded.length} ca trực.`
          : `Assigned staff to ${succeeded.length} shifts.`,
        variant: 'success',
      })
      onSuccess(succeeded)
      onOpenChange(false)
    } else if (succeeded.length > 0) {
      toast({
        title: t('bulkStaffingPartialResult'),
        description: t('bulkStaffingResultSummary', { succeeded: succeeded.length, failed: failed.length }),
        variant: 'default',
      })
      onSuccess(succeeded)
    } else {
      toast({
        title: t('error'),
        description: failed[0]?.error || 'Failed to assign staff.',
        variant: 'destructive',
      })
    }
  }

  const selectedShiftsSummary = React.useMemo(() => {
    return shifts.filter(s => selectedShiftIds.includes(s.id))
  }, [shifts, selectedShiftIds])

  const vi = language === 'vi'
  return (
    <CalendarDialog open={open} onOpenChange={value => { if (!busy) onOpenChange(value) }}
      title={vi ? 'Phân bổ nhân sự hàng loạt' : 'Bulk staffing assignment'} testId="bulk-staffing-assign-dialog"
      footer={<>
        <CalendarButton disabled={busy} onClick={() => onOpenChange(false)}>{t('cancel')}</CalendarButton>
        <CalendarButton kind="primary" onClick={() => void handleAssign()}
          disabled={busy || candidatesLoading || candidateLoadFailed || !eligibleUsers.some(user => user.id === selectedUserId) || !selectedShiftIds.length}
          data-testid="bulk-staffing-assign-confirm">
          {busy ? t('loading') : vi ? 'Xác nhận phân bổ' : 'Confirm assignment'}
        </CalendarButton>
      </>}>
      <div className={styles.stack}>
        <details className={styles.panel}>
          <summary className={styles.subhead}>{t('selectedCount', { count: selectedShiftIds.length })}</summary>
          {selectedShiftsSummary.map(shift => <div className={styles.agendaItem} key={shift.id}>
            <strong>{shift.title || shift.id}</strong><span>{shift.date} · {shift.start_time.slice(0, 5)}–{shift.end_time.slice(0, 5)}</span>
          </div>)}
        </details>
        <fieldset className={styles.field}>
          <legend>{t('role')}</legend>
          <div className={styles.group}>{(['host', 'support', 'technical'] as const).map(role => (
            <CalendarButton key={role} aria-pressed={selectedRole === role} disabled={busy}
              onClick={() => { setSelectedRole(role); setSelectedUserId('') }}>{t(role)}</CalendarButton>
          ))}</div>
        </fieldset>
        <label className={styles.field}>{vi ? 'Tìm nhân sự' : 'Search staff'}
          <input className={styles.control} type="search" value={candidateSearch}
            onChange={event => { setCandidateSearch(event.target.value); setSelectedUserId('') }}
            maxLength={100} disabled={busy} data-testid="bulk-staffing-candidate-search" />
        </label>
        <label className={styles.field}>{vi ? 'Chọn nhân sự' : 'Select staff member'}
          <select className={styles.control} value={selectedUserId} onChange={event => setSelectedUserId(event.target.value)}
            disabled={busy || candidatesLoading || candidateLoadFailed} data-testid="bulk-staffing-user-select">
            <option value="">—</option>
            {eligibleUsers.map(user => <option key={user.id} value={user.id}>
              {user.full_name}{(duplicateNames.get(user.full_name) ?? 0) > 1 ? ` · ${user.id.slice(-6)}` : ''}{user.email ? ` (${user.email})` : ''}
            </option>)}
          </select>
        </label>
        {candidatesLoading && <p role="status" className={styles.hint}>{t('loading')}</p>}
        {candidateLoadFailed && <p role="alert" className={styles.error}>
          {vi ? 'Không thể tải danh sách nhân sự trong phạm vi. Hãy điều chỉnh tìm kiếm.' : 'Unable to load in-scope staff. Adjust the search.'}
        </p>}
        {!candidatesLoading && !candidateLoadFailed && !eligibleUsers.length && <p role="status" className={styles.hint}>
          {vi ? `Không có nhân sự phù hợp với vai trò ${t(selectedRole)}.` : `No eligible staff for ${t(selectedRole)}.`}
        </p>}
        {progress && busy && <div className={styles.field} role="status">
          <span>{progress.current}/{progress.total}</span>
          <progress aria-label={t('loading')} value={progress.current} max={progress.total} />
        </div>}
        {result && result.failed.length > 0 && <div className={styles.error} role="status">
          <strong>{vi ? `${result.succeeded.length} thành công, ${result.failed.length} thất bại` : `${result.succeeded.length} succeeded, ${result.failed.length} failed`}</strong>
          <ul>{result.failed.map(failure => <li key={failure.shiftId}>{failure.shiftId} · {failure.error}</li>)}</ul>
        </div>}
      </div>
    </CalendarDialog>
  )
}
