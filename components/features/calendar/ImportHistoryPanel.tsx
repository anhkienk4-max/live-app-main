'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePagedList } from '@/lib/hooks/usePagedList'
import { useTranslation, type TranslationKey } from '@/lib/i18n'
import { shiftService, userService, brandService, scheduleChangeService } from '@/lib/services/dataService'
import { scheduleImportHistoryService } from '@/lib/services/scheduleImportBatchPort'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import type { Brand, ScheduleImportBatch, Shift, User } from '@/lib/types/database.types'
import { CalendarButton, CalendarLoadError, CalendarPager } from './CalendarControls'
import styles from './calendarStyles'

type ImportTranslate = (key: TranslationKey) => string

function batchStatusLabel(status: ScheduleImportBatch['status'], t: ImportTranslate) {
  const key: Record<ScheduleImportBatch['status'], TranslationKey> = {
    previewed: 'importHistoryStatusPreviewed',
    confirmed: 'importHistoryStatusConfirmed',
    failed: 'importHistoryStatusFailed',
    cancelled: 'importHistoryStatusCancelled',
  }
  return t(key[status])
}

type HistoryTab = 'imports' | 'changes'
const changeSources = ['manual', 'excel_import', 'google_sheets', 'system']

export function ImportHistoryPanel() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<HistoryTab>('imports')
  return (
    <div className={styles.stack}>
      <div className={styles.group} role="group" aria-label={t('importHistory')}>
        <CalendarButton aria-pressed={tab === 'imports'} onClick={() => setTab('imports')}>{t('importHistory')}</CalendarButton>
        <CalendarButton aria-pressed={tab === 'changes'} onClick={() => setTab('changes')}>{t('scheduleChangeHistory')}</CalendarButton>
      </div>
      {tab === 'imports' ? <ImportBatches /> : <ScheduleChanges />}
    </div>
  )
}

function displayTimestamp(iso: string, language: string) {
  const timestamp = new Date(iso)
  return Number.isNaN(timestamp.getTime()) ? '—' : timestamp.toLocaleString(language === 'vi' ? 'vi-VN' : 'en-US', {
    timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short',
  })
}

function ImportBatches() {
  const { t, language } = useTranslation()
  const imports = usePagedList(scheduleImportHistoryService, 'import_history', {}, 20)
  const headers = [t('date'), t('source'), t('status'), t('totalRows'), t('validRows'), t('invalidRows'), t('warningRows'), t('importedResult'), t('importRetryable')]
  return (
    <HistoryTable title={t('importHistory')} headers={headers} loading={imports.loading} error={imports.error} onRetry={() => void imports.reload()}
      empty={imports.items.length ? undefined : t('noImportHistory')} pager={
        <CalendarPager page={imports.page} pageSize={imports.pageSize} total={imports.total} onPageChange={imports.setPage} onPageSizeChange={imports.setPageSize} />
      }>
      {imports.items.map(row => (
        <tr key={row.id}>
          <td><time dateTime={row.created_at}>{displayTimestamp(row.created_at, language)}</time></td>
          <td><strong>{row.source === 'google_sheets' ? t('importGoogleSheets') : t('importExcel')}</strong><p className={styles.hint}>{row.source_name}</p></td>
          <td><span className={styles.badge} data-tone={row.status === 'confirmed' ? 'completed' : row.status === 'failed' ? 'short' : 'scheduled'}>{batchStatusLabel(row.status, t)}</span></td>
          {[row.total_rows, row.valid_rows, row.invalid_rows, row.warning_rows, row.imported_rows, row.retryable_rows].map((value, index) => <td key={headers[index + 3]}>{value ?? '—'}</td>)}
        </tr>
      ))}
    </HistoryTable>
  )
}

function ScheduleChanges() {
  const { t, language } = useTranslation()
  const [refs, setRefs] = useState<{ shifts: Shift[]; users: User[]; brands: Brand[] }>({ shifts: [], users: [], brands: [] })
  const [refError, setRefError] = useState<unknown>()
  const [refRetry, setRefRetry] = useState(0)
  const [filters, setFilters] = useState({ date: '', actorIds: [] as string[], actionIds: [] as string[], shiftIds: [] as string[], brandIds: [] as string[], sources: [] as string[] })
  const journal = usePagedList(scheduleChangeService, 'schedule_history', {
    from: filters.date || undefined, to: filters.date || undefined, actorIds: filters.actorIds, actionIds: filters.actionIds,
    shiftIds: filters.shiftIds, brandIds: filters.brandIds, sources: filters.sources,
  }, 20)
  const ids = [...new Set(journal.items.map(row => row.shift_id).filter(Boolean))].join(',')
  useEffect(() => {
    const controller = new AbortController()
    void withReadDeadline(() => Promise.all([shiftService.getByIds(ids ? ids.split(',') : []), userService.getAll(), brandService.getAll()]),
      30_000, controller.signal).then(([shifts, users, brands]) => {
      if (!controller.signal.aborted) { setRefs({ shifts, users, brands }); setRefError(undefined) }
    }).catch(error => {
      if (!controller.signal.aborted) setRefError(error)
    })
    return () => controller.abort()
  }, [ids, refRetry])
  const updateFilter = <K extends keyof typeof filters>(key: K, value: typeof filters[K]) => {
    setFilters(current => ({ ...current, [key]: value }))
    journal.setPage(1)
  }
  const actions = [...new Set(journal.items.map(row => row.action))]
  const headers = [t('date'), t('actor'), t('action'), t('shiftTitle'), t('before'), t('after'), t('source'), t('reason'), t('status')]
  return (
    <div className={styles.stack}>
      {!!refError && <CalendarLoadError error={refError} onRetry={() => setRefRetry(value => value + 1)} />}
      <div className={styles.fields}>
        <label className={styles.field}>{t('date')}<input className={styles.control} type="date" value={filters.date} onChange={event => updateFilter('date', event.target.value)} /></label>
        <HistoryFilter label={t('actor')} selected={filters.actorIds} options={refs.users.map(user => ({ id: user.id, name: user.full_name }))} onChange={ids => updateFilter('actorIds', ids)} />
        <HistoryFilter label={t('action')} selected={filters.actionIds} options={actions.map(id => ({ id, name: id }))} onChange={ids => updateFilter('actionIds', ids)} />
        <HistoryFilter label={t('shiftTitle')} selected={filters.shiftIds} options={refs.shifts.map(shift => ({ id: shift.id, name: shift.title || `${shift.date} ${shift.start_time}` }))} onChange={ids => updateFilter('shiftIds', ids)} />
        <HistoryFilter label={t('brand')} selected={filters.brandIds} options={refs.brands} onChange={ids => updateFilter('brandIds', ids)} />
        <HistoryFilter label={t('source')} selected={filters.sources} options={changeSources.map(id => ({ id, name: id.replaceAll('_', ' ') }))} onChange={ids => updateFilter('sources', ids)} />
      </div>
      <HistoryTable title={t('scheduleChangeHistory')} headers={headers} loading={journal.loading} error={journal.error} onRetry={() => void journal.reload()}
        empty={journal.items.length ? undefined : (language === 'vi' ? 'Chưa có thay đổi lịch.' : 'No schedule changes.')} pager={
          <CalendarPager page={journal.page} pageSize={journal.pageSize} total={journal.total} onPageChange={journal.setPage} onPageSizeChange={journal.setPageSize} />
        }>
        {journal.items.map(row => (
          <tr key={row.id}>
            <td><time dateTime={row.timestamp}>{displayTimestamp(row.timestamp, language)}</time></td>
            <td>{refs.users.find(user => user.id === row.actor_id)?.full_name || row.actor_id}</td>
            <td><span className={styles.badge}>{row.action}</span></td>
            <td><Link className={styles.name} href={`/calendar?tab=calendar&shift_id=${encodeURIComponent(row.shift_id)}`}>{refs.shifts.find(shift => shift.id === row.shift_id)?.title || row.shift_id}</Link></td>
            <td><ChangeValue value={row.before} /></td><td><ChangeValue value={row.after} /></td>
            <td>{row.source.replaceAll('_', ' ')}</td><td>{row.reason || '—'}</td><td><span className={styles.badge}>{row.status}</span></td>
          </tr>
        ))}
      </HistoryTable>
    </div>
  )
}

function HistoryTable({ title, headers, loading, error, onRetry, empty, pager, children }: {
  title: string; headers: string[]; loading: boolean; error: unknown; onRetry: () => void; empty?: string; pager: ReactNode; children: ReactNode
}) {
  const { t } = useTranslation()
  const pending = !error && loading
  return (
    <section className={styles.panel} aria-busy={pending} data-route-readiness={error ? 'error' : pending ? 'pending' : 'ready'}>
      <header className={styles.subhead}><h2>{title}</h2></header>
      {error ? <CalendarLoadError error={error} onRetry={onRetry} />
        : pending ? <p className={styles.status} role="status" data-testid="schedule-import-history-loading">{t('loading')}</p>
          : empty ? <p className={styles.status}>{empty}</p> : <>
            <div className={styles.scroll} tabIndex={0} role="region" aria-label={title}>
              <table className={styles.data}>
                <thead><tr>{headers.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
                <tbody>{children}</tbody>
              </table>
            </div>
            {pager}
          </>}
    </section>
  )
}

function HistoryFilter({ label, selected, options, onChange }: {
  label: string; selected: string[]; options: Array<{ id: string; name: string }>; onChange: (ids: string[]) => void
}) {
  const choiceIds = new Set(options.map(option => option.id))
  const choices = [...options, ...selected.filter(id => !choiceIds.has(id)).map(id => ({ id, name: id }))]
  return (
    <div className={styles.field}>
      <span>{label}</span>
      <details>
        <summary className={styles.control}>{selected.map(id => choices.find(item => item.id === id)?.name ?? id).join(', ') || '—'}</summary>
        <div className={styles.filterOptions}>
          {choices.map(item => <label key={item.id} className={styles.filterOption}>
            <input type="checkbox" className={styles.inputCheck} checked={selected.includes(item.id)}
              onChange={event => onChange(event.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))} />{item.name}
          </label>)}
        </div>
      </details>
    </div>
  )
}

function ChangeValue({ value }: { value?: Record<string, unknown> }) {
  const fields = Object.entries(value ?? {}).filter(([, entry]) => entry !== undefined)
  if (!fields.length) return <>—</>
  return <dl className={styles.hint}>{fields.map(([key, entry]) => <div key={key}><dt><strong>{key}</strong></dt><dd>{typeof entry === 'object' ? JSON.stringify(entry) : String(entry)}</dd></div>)}</dl>
}
