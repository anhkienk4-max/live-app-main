'use client'

import * as React from 'react'
import { CalendarButton, CalendarDialog } from './CalendarControls'
import styles from './calendarStyles'
import { Shift, Brand, Platform, BulkShiftDeletionResult } from '@/lib/types/database.types'
import { CalendarShiftStatus } from './CalendarShiftDisplay'
import { useTranslation } from '@/lib/i18n'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { shiftService } from '@/lib/services/dataService'
import { useToast } from '@/components/ui/toast'

interface BulkDeleteShiftsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  selectedShifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  onSuccess: (deletedIds: string[]) => void
}

export function BulkDeleteShiftsDialog({
  open,
  onOpenChange,
  selectedShifts,
  brands,
  platforms,
  onSuccess,
}: BulkDeleteShiftsDialogProps) {
  const { t } = useTranslation()
  const { currentUser } = useCurrentUser()
  const { toast } = useToast()
  const [reason, setReason] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [result, setResult] = React.useState<BulkShiftDeletionResult | null>(null)

  const getBrandName = (brandId: string) => brands.find(b => b.id === brandId)?.name || brandId
  const getPlatformName = (platformId: string) => platforms.find(p => p.id === platformId)?.name || platformId

  const handleConfirm = async () => {
    if (!currentUser || selectedShifts.length === 0) return
    setBusy(true)
    try {
      const shiftIds = selectedShifts.map(s => s.id)
      const deletionReason = reason.trim() || t('bulkDeleteDefaultReason')
      const outcomeResult = await shiftService.bulkRemove(shiftIds, currentUser.id, deletionReason)
      setResult(outcomeResult)

      const succeededIds = outcomeResult.outcomes.filter(o => o.success).map(o => o.shift_id)

      if (outcomeResult.failed === 0) {
        toast({
          title: t('shiftDeleted'),
          description: t('bulkDeleteSuccess', { count: outcomeResult.succeeded }),
          variant: 'success',
        })
        onSuccess(succeededIds)
        onOpenChange(false)
      } else if (outcomeResult.succeeded > 0) {
        toast({
          title: t('bulkStaffingPartialResult'),
          description: t('bulkDeletePartial', { succeeded: outcomeResult.succeeded, failed: outcomeResult.failed }),
           variant: 'default',
        })
        onSuccess(succeededIds)
      } else {
        toast({
          title: t('error'),
          description: t('bulkDeletePartial', { succeeded: 0, failed: outcomeResult.failed }),
          variant: 'destructive',
        })
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to remove selected shifts.'
      toast({
        title: t('error'),
        description: message,
        variant: 'destructive',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <CalendarDialog open={open} onOpenChange={value => { if (!busy) onOpenChange(value) }}
      title={t('bulkDeleteShiftsTitle')} testId="bulk-delete-shifts-dialog" footer={<>
        <CalendarButton disabled={busy} onClick={() => onOpenChange(false)}>{t('cancel')}</CalendarButton>
        <CalendarButton kind="danger" disabled={busy || selectedShifts.length === 0}
          onClick={() => void handleConfirm()} data-testid="confirm-bulk-delete-btn">
          {busy ? t('loading') : t('deleteSelectedCount', { count: selectedShifts.length })}
        </CalendarButton>
      </>}>
      <div className={styles.stack}>
        <p>{t('bulkDeleteShiftsConfirm', { count: selectedShifts.length })}</p>
        {result && result.failed > 0 && <div className={styles.error} role="status">
          <strong>{t('bulkDeletePartial', { succeeded: result.succeeded, failed: result.failed })}</strong>
          <ul>{result.outcomes.filter(outcome => !outcome.success).map(outcome => (
            <li key={outcome.shift_id}>{outcome.shift_title || outcome.shift_id} · {outcome.error_message || outcome.error_code}</li>
          ))}</ul>
        </div>}
        <div className={styles.panel}>
          {selectedShifts.map(shift => <article className={styles.agendaItem} key={shift.id} data-testid={`bulk-delete-summary-${shift.id}`}>
            <div className={styles.agendaMain}>
              <strong>{shift.title || `${getBrandName(shift.brand_id)} · ${getPlatformName(shift.platform_id)}`}</strong>
              <span className={styles.hint}>{shift.date} · {formatShiftTimeRange(shift)}</span>
            </div>
            <CalendarShiftStatus status={shift.status} />
          </article>)}
        </div>
        <label className={styles.field}>{t('bulkDeleteReasonLabel')}
          <input className={styles.control} value={reason} onChange={event => setReason(event.target.value)}
            placeholder={t('bulkDeleteDefaultReason')} disabled={busy} data-testid="bulk-delete-reason-input" />
        </label>
      </div>
    </CalendarDialog>
  )
}
