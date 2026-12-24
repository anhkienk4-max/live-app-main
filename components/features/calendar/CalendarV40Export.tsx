'use client'

import * as React from 'react'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { authorizedExportFields, SUPPLEMENTAL_EXPORT_ALL_ID } from '@/lib/utils/calendarExport'
import type { ListFilters } from '@/lib/services/operationsPageService'
import { CalendarButton, CalendarDialog } from './CalendarControls'
import styles from './calendarStyles'

interface CalendarExportProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  shiftId?: string
  selectedIds?: string[]
  filters?: ListFilters
  listScope?: 'all' | 'open' | 'mine'
}

export function CalendarV40Export(props: CalendarExportProps) {
  return <CalendarDialog open={props.open} onOpenChange={props.onOpenChange} title="Xuất lịch ca" testId="calendar-export-dialog">
    {props.open && <ExportWorkspace {...props} />}
  </CalendarDialog>
}

function ExportWorkspace({ shiftId, selectedIds = [], filters = {}, listScope = 'all' }: CalendarExportProps) {
  const { currentUser, loading, authIdentity } = useCurrentUser()
  const identityKey = `${authIdentity ?? ''}:${currentUser?.id ?? ''}:${resolveSystemPermission(currentUser)}`
  const [scope, setScope] = React.useState<'one' | 'selected' | 'filtered'>(shiftId ? 'one' : 'filtered')
  const [mode, setMode] = React.useState<'all' | 'select'>('all')
  const [format, setFormat] = React.useState<'xlsx' | 'csv'>('xlsx')
  const [selected, setSelected] = React.useState<string[]>(['schedule.Shift ID', 'schedule.Date', 'schedule.Start Time', 'schedule.End Time', 'schedule.Brand'])
  const [includeSupplemental, setIncludeSupplemental] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [exported, setExported] = React.useState<number | null>(null)
  const controller = React.useRef<AbortController | null>(null)
  const owner = React.useRef(identityKey)
  React.useLayoutEffect(() => { owner.current = identityKey; controller.current?.abort(); return () => controller.current?.abort() }, [identityKey])
  const fields = authorizedExportFields(resolveSystemPermission(currentUser)).filter(field => format !== 'csv' || field.group === 'schedule')
  const canExportSupplemental = fields.some(field => field.permission === 'shifts.export')
  const availableSelected = selected.filter(id => fields.some(field => field.id === id))
  const submit = async () => {
    if (busy || !hasPermission(currentUser, 'shifts.export') || (scope === 'selected' && !selectedIds.length)) return
    const identity = identityKey
    const request = new AbortController()
    controller.current = request
    setBusy(true); setError(null); setExported(null)
    try {
      const response = await fetch('/api/operations/calendar-export', { method: 'POST', cache: 'no-store', credentials: 'same-origin', signal: request.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scope, filters, format, listScope,
          ...(scope === 'one' ? { shiftIds: [shiftId] } : scope === 'selected' ? { shiftIds: selectedIds } : {}),
          ...(mode === 'select'
            ? { fields: [...availableSelected, ...(includeSupplemental ? [SUPPLEMENTAL_EXPORT_ALL_ID] : [])] }
            : format === 'csv'
              ? { fields: [...fields.map(field => field.id), ...(canExportSupplemental ? [SUPPLEMENTAL_EXPORT_ALL_ID] : [])] }
              : {}),
        }) })
      if (!response.ok) { const body = await response.json(); throw new Error(body.error?.code ?? 'EXPORT_FAILED') }
      const count = Number(response.headers.get('X-Export-Record-Count'))
      if (!response.headers.has('X-Export-Record-Count') || !Number.isSafeInteger(count) || count < 0 || !response.headers.get('Content-Type')?.includes(format === 'csv' ? 'text/csv' : 'spreadsheetml')) throw new Error('EXPORT_RESPONSE_INVALID')
      const blob = await response.blob()
      if (identity !== owner.current || request.signal.aborted) return
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a'); link.href = url; link.download = 'calendar.' + format; link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setExported(count)
    } catch (cause) {
      if (!request.signal.aborted) {
        const code = cause instanceof Error ? cause.message : 'EXPORT_FAILED'
        const messages: Record<string, string> = {
          EXPORT_COLLECTION_CHANGED: 'Danh sách ca đã thay đổi. Vui lòng tải lại trước khi xuất.',
          EXPORT_SCOPE_CHANGED: 'Một số ca đã chọn không còn khả dụng trong phạm vi được phép.',
          EXPORT_FIELD_DENIED: 'Quyền xuất cột đã thay đổi. Vui lòng kiểm tra lại tài khoản.',
        }
        setError(messages[code] ?? 'Không thể xuất đầy đủ dữ liệu. Vui lòng thử lại sau.')
      }
    }
    finally { if (!request.signal.aborted) setBusy(false) }
  }
  if (loading) return <p role="status">Đang xác minh quyền xuất…</p>
  if (!hasPermission(currentUser, 'shifts.export')) return <p role="alert">Tài khoản không có quyền xuất dữ liệu.</p>

  return <div className={styles.stack}>
    <div className={styles.fields}>
      <label className={styles.field}>Phạm vi
        <select aria-label="Phạm vi xuất" className={styles.control} value={scope} disabled={busy} onChange={event => setScope(event.target.value as typeof scope)}>
          {shiftId && <option value="one">Ca đang mở</option>}
          <option value="filtered">Tất cả ca khớp bộ lọc</option>
          {selectedIds.length > 0 && <option value="selected">Các ca đã chọn ({selectedIds.length})</option>}
        </select>
      </label>
      <label className={styles.field}>Cột
        <select aria-label="Chế độ xuất" className={styles.control} value={mode} disabled={busy} onChange={event => setMode(event.target.value as typeof mode)}>
          <option value="all">Tất cả cột được phép</option><option value="select">Chọn cột</option>
        </select>
      </label>
      <label className={styles.field}>Định dạng
        <select aria-label="Định dạng xuất" className={styles.control} value={format} disabled={busy} onChange={event => setFormat(event.target.value as typeof format)}>
          <option value="xlsx">XLSX</option><option value="csv">CSV</option>
        </select>
      </label>
    </div>
    {mode === 'select' && <>
      {canExportSupplemental && <label className={styles.filterOption}>
        <input type="checkbox" className={styles.inputCheck} checked={includeSupplemental} disabled={busy} onChange={event => setIncludeSupplemental(event.target.checked)} />
        Bao gồm các trường bổ sung từ file import
      </label>}
      <div className={styles.fields}>
        {(['schedule', 'registrations'] as const).map(group => {
          const choices = fields.filter(field => field.group === group)
          return choices.length > 0 && <fieldset key={group} className={styles.panel}>
            <legend>{{ schedule: 'Lịch ca', registrations: 'Đăng ký' }[group]}</legend>
            {choices.map(field => <label key={field.id} className={styles.filterOption}>
              <input type="checkbox" className={styles.inputCheck} checked={selected.includes(field.id)} disabled={busy}
                onChange={event => setSelected(current => event.target.checked ? [...current, field.id] : current.filter(id => id !== field.id))} />{field.label}
            </label>)}
          </fieldset>
        })}
      </div>
    </>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {exported !== null && <p role="status">Đã xuất và xác minh {exported} ca.</p>}
    <div className={styles.actions}><CalendarButton kind="primary"
      disabled={busy || !fields.length || (scope === 'selected' && !selectedIds.length) || (mode === 'select' && !availableSelected.length && !includeSupplemental)}
      onClick={() => void submit()}>{busy ? 'Đang xuất…' : 'Xuất file'}</CalendarButton></div>
  </div>
}
