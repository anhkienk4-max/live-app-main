'use client'

import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Building2, CalendarDays, Check, Clock, FileText, History, Plus, Upload, Users } from 'lucide-react'
import { useTranslation } from '@/lib/i18n'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { CalendarView } from './CalendarView'
import { CalendarButton, CalendarLoadError } from './CalendarControls'
import { ScheduleImportPanel } from './ScheduleImportPanel'
import { ImportHistoryPanel } from './ImportHistoryPanel'
import { CalendarRegistrationBoard } from './CalendarRegistrationBoard'
import styles from './calendarStyles'

const tabs = [
  { id: 'calendar', label: 'shiftCalendar', icon: CalendarDays },
  { id: 'open', label: 'openShifts', icon: Users },
  { id: 'mine', label: 'myShifts', icon: Clock },
  { id: 'attendance', label: 'attendance', icon: Check },
  { id: 'notes', label: 'shiftNotes', icon: FileText },
  { id: 'import', label: 'importSchedule', icon: Upload },
  { id: 'history', label: 'importHistory', icon: History },
] as const
type CalendarTab = typeof tabs[number]['id']

export function CalendarWorkspace() {
  const { currentUser, loading } = useCurrentUser()
  const { t } = useTranslation()
  if (loading) return <p className={styles.status} role="status" data-route-readiness="pending">{t('loading')}</p>
  if (!currentUser) return <div className={styles.workspace} data-route-readiness="error"><CalendarLoadError error={new Error('AUTH_REQUIRED')} onRetry={() => window.location.reload()} /></div>
  const key = [currentUser.id, resolveSystemPermission(currentUser), currentUser.updated_at].join(':')
  return <CalendarIdentityWorkspace key={key} />
}

function CalendarIdentityWorkspace() {
  const { t, language } = useTranslation()
  const { currentUser } = useCurrentUser()
  const pathname = usePathname()
  const params = useSearchParams()
  const [createRequest, setCreateRequest] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const navigation = useRef<HTMLDivElement>(null)
  const tabScroll = useRef<Partial<Record<CalendarTab, number>>>({})
  const canImport = hasPermission(currentUser, 'shifts.import')
  const canCreate = hasPermission(currentUser, 'shifts.assign_staff')
  const requestedTab = params.get('tab')
  const action = params.get('action')
  const defaultTab = currentUser?.role === 'staff' ? 'mine' : 'calendar'
  const matchingTab = tabs.find(item => item.id === requestedTab)?.id
  const tab = matchingTab ?? defaultTab
  const visibleTabs = tabs.filter(item => (item.id !== 'notes' || tab === 'notes') && (canImport || !['import','history'].includes(item.id)))
  const activeTab = visibleTabs.some(item => item.id === tab) ? tab : defaultTab

  useEffect(() => {
    if (!action && (!requestedTab || matchingTab)) return
    const frame = window.requestAnimationFrame(() => {
      const search = new URLSearchParams(window.location.search)
      search.delete('action')
      if (requestedTab && !matchingTab) search.set('tab', defaultTab)
      if (action === 'create' && canCreate) {
        search.set('tab', 'calendar')
        setCreateRequest(value => value + 1)
      }
      if (action === 'import' && canImport) search.set('tab', 'import')
      window.history.replaceState(null, '', search.size ? `${pathname}?${search}` : pathname)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [action, canCreate, canImport, defaultTab, matchingTab, pathname, requestedTab])

  useEffect(() => {
    const main = root.current?.closest('main')
    if (!main) return
    const last = tabScroll.current[activeTab] ?? 0
    const frame = window.requestAnimationFrame(() => main.scrollTo({ top: last }))
    return () => window.cancelAnimationFrame(frame)
  }, [activeTab])

  function selectTab(nextTab: CalendarTab) {
    if (nextTab === tab) return
    tabScroll.current[activeTab] = root.current?.closest('main')?.scrollTop ?? 0
    const next = new URLSearchParams(window.location.search)
    next.set('tab', nextTab)
    next.delete('action')
    window.history.pushState(null, '', `${pathname}?${next}`)
    window.dispatchEvent(new Event('ada-calendar-tab-change'))
  }

  function moveTab(event: KeyboardEvent<HTMLDivElement>) {
    const index = visibleTabs.findIndex(item => item.id === activeTab)
    const last = visibleTabs.length - 1
    const nextIndex = { ArrowLeft: index ? index - 1 : last, ArrowRight: index < last ? index + 1 : 0, Home: 0, End: last }[event.key]
    if (nextIndex === undefined) return
    event.preventDefault()
    const target = visibleTabs[nextIndex].id
    selectTab(target)
    navigation.current?.querySelector<HTMLButtonElement>(`#calendar-tab-${target}`)?.focus()
  }

  const vi = language === 'vi'
  const scope = currentUser?.role === 'staff'
    ? (vi ? 'Lịch và phân công của tôi' : 'My schedule and assignments')
    : currentUser?.role === 'leader'
      ? (vi ? 'Phạm vi nhóm' : 'Team scope')
      : (vi ? 'Toàn hệ thống' : 'Organization scope')

  return (
    <div ref={root} className={styles.workspace} data-calendar-active-tab={tab}>
      <header className={styles.heading} data-testid="calendar-stable-header">
        <div>
          <h1>{t('calendar')}</h1>
          <p className={styles.row}><Clock aria-hidden="true" />Asia/Ho_Chi_Minh (ICT) · {scope}</p>
        </div>
        <div className={styles.actions} data-testid="calendar-tab-toolbar">
          {canCreate && <Link href="/resources" className={styles.button}><Building2 aria-hidden="true" />{t('studioCoordinator')}</Link>}
          {canCreate && activeTab === 'calendar' && <CalendarButton kind="primary" onClick={() => setCreateRequest(value => value + 1)}><Plus aria-hidden="true" />{t('newShift')}</CalendarButton>}
        </div>
      </header>
      <div ref={navigation} className={styles.tabs} role="tablist" aria-label={t('calendar')} data-testid="calendar-stable-tabs" onKeyDown={moveTab}>
        {visibleTabs.map(item => (
          <button key={item.id} type="button" role="tab" id={`calendar-tab-${item.id}`} aria-controls={`calendar-panel-${item.id}`}
            className={styles.tab} aria-selected={activeTab === item.id} tabIndex={activeTab === item.id ? 0 : -1}
            data-testid={`calendar-tab-${item.id}`} onClick={() => selectTab(item.id)}>
            <item.icon aria-hidden="true" />{t(item.label)}
          </button>
        ))}
      </div>
      {activeTab !== tab ? (
        <p className={`${styles.panel} ${styles.status}`} role="status" data-route-readiness="ready">{t('permissionDenied')}</p>
      ) : (
        <section key={activeTab} className={styles.tabPanel} role="tabpanel" id={`calendar-panel-${activeTab}`} aria-labelledby={`calendar-tab-${activeTab}`}>
          {activeTab === 'calendar' && <CalendarView createRequest={createRequest} onCreateOpened={setCreateRequest} />}
          {activeTab === 'open' && <CalendarRegistrationBoard mode="open" />}
          {activeTab === 'mine' && <CalendarRegistrationBoard mode="mine" />}
          {activeTab === 'attendance' && (
            <div className={styles.stack}>
              <div className={`${styles.panel} ${styles.status} ${styles.row}`} data-testid="attendance-scope-hint">
                <span>{vi ? 'Chọn ca của bạn để check-in, check-out và theo dõi minh chứng.' : 'Select an assigned shift to check in, check out, and review evidence.'}</span>
                <CalendarButton data-testid="attendance-scope-hint-link" onClick={() => selectTab('mine')}>{t('myShifts')}</CalendarButton>
              </div>
              <CalendarRegistrationBoard mode="mine" defaultDetailTab="attendance" />
            </div>
          )}
          {activeTab === 'notes' && (
            <div className={styles.stack}>
              <p className={`${styles.panel} ${styles.status}`} data-testid="notes-moved-hint">
                {vi ? 'Mở chi tiết ca và chọn Ghi chú để xem lịch sử hoặc ghi chú theo ca.' : 'Open a shift and select Notes to see or update its operational notes.'}
              </p>
              <CalendarRegistrationBoard mode={currentUser?.role === 'staff' ? 'mine' : 'open'} defaultDetailTab="notes" />
            </div>
          )}
          {activeTab === 'import' && <ScheduleImportPanel onShowHistory={() => selectTab('history')} />}
          {activeTab === 'history' && <ImportHistoryPanel />}
        </section>
      )}
    </div>
  )
}
