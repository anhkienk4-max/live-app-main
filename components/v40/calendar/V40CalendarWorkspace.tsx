'use client'

import * as React from 'react'
import Link from 'next/link'
import { format } from 'date-fns'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'
import { useShellPreferences } from '@/components/layout/ShellPreferencesContext'
import { shiftService } from '@/lib/services/dataService'
import type { Shift } from '@/lib/types/database.types'
import { ShiftFormModal } from '@/components/features/shifts/ShiftFormModal'
import { ShiftFormDialog } from '@/components/features/shifts/ShiftFormDialog'
import { ShiftDetailModal } from '@/components/features/shifts/ShiftDetailModal'
import {
  V40IconCalendar,
  V40IconCheckCircle,
  V40IconClock,
  V40IconFileText,
  V40IconLayers,
  V40IconPlus,
  V40IconUpload,
  V40IconUsers,
} from '@/components/v40/V40Icons'
import { useCalendarData } from '@/lib/calendar/useCalendarData'
import { formatDateVn } from '@/lib/calendar/v40CalendarUtils'
import { V40CalendarError, V40CalendarSkeleton, V40Notice } from './V40CalendarPrimitives'
import { V40CalendarToolbar } from './V40CalendarToolbar'
import { V40DayView, V40ListViews, V40MonthView, V40WeekView } from './V40CalendarViews'
import {
  V40BulkApprovalDialog,
  V40BulkAssignDialog,
  V40BulkDeleteDialog,
  V40BulkRegistrationDialog,
  V40BulkStrip,
  V40DaySessionsDrawer,
  V40ExportDialog,
  V40FilterDrawer,
  V40GroupDetailDrawer,
  V40RepeatShiftDialog,
  V40ShiftPreviewDrawer,
} from './V40CalendarDrawers'
import { V40CalendarRegistrationTab } from './V40CalendarRegistrationTab'
import { V40ScheduleImportTab } from './V40ScheduleImportTab'
import { V40ImportHistoryTab } from './V40ImportHistoryTab'

const VALID_CALENDAR_TABS = ['calendar', 'open', 'mine', 'attendance', 'notes', 'import', 'history'] as const

export function V40CalendarWorkspace() {
  const { currentUser } = useCurrentUser()
  const { density } = useShellPreferences()
  const identity = currentUser
    ? `${currentUser.id}:${resolveSystemPermission(currentUser)}:${currentUser.updated_at}`
    : ''

  return (
    <div className="v40-cal-root" data-density={density}>
      <V40CalendarIdentityWorkspace key={identity} />
    </div>
  )
}

function V40CalendarIdentityWorkspace() {
  const { t, language } = useTranslation()
  const { currentUser } = useCurrentUser()
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const initialTab = searchParams.get('tab')
  const defaultTab = currentUser?.role === 'staff' ? 'mine' : 'calendar'
  const [tab, setTab] = React.useState(
    initialTab && VALID_CALENDAR_TABS.includes(initialTab as (typeof VALID_CALENDAR_TABS)[number])
      ? initialTab
      : defaultTab,
  )
  const [createRequest, setCreateRequest] = React.useState(0)
  const [repeatRequest, setRepeatRequest] = React.useState(0)
  const [visitedTabs, setVisitedTabs] = React.useState(() => new Set([tab]))
  const tabScroll = React.useRef<Record<string, number>>({})
  const workspaceRef = React.useRef<HTMLDivElement>(null)
  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({})

  const isMember = currentUser?.role === 'staff' || resolveSystemPermission(currentUser) === 'member'
  const canImport = hasPermission(currentUser, 'shifts.import')
  const canCreate = hasPermission(currentUser, 'shifts.assign_staff')

  React.useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search)
      const currentTab = params.get('tab')
      const nextTab =
        currentTab && VALID_CALENDAR_TABS.includes(currentTab as (typeof VALID_CALENDAR_TABS)[number])
          ? currentTab
          : defaultTab
      setTab(nextTab)
      setVisitedTabs(current => (current.has(nextTab) ? current : new Set(current).add(nextTab)))
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [defaultTab])

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const action = searchParams.get('action')
      const currentTab = searchParams.get('tab')
      if (!action && !currentTab) return
      let nextTab = tab
      if (action === 'create' && canCreate) {
        nextTab = 'calendar'
        setCreateRequest(v => v + 1)
      } else if (action === 'import' && canImport) {
        nextTab = 'import'
      }
      if (currentTab && VALID_CALENDAR_TABS.includes(currentTab as (typeof VALID_CALENDAR_TABS)[number])) {
        nextTab = currentTab
      }
      if (nextTab !== tab) {
        tabScroll.current[tab] = workspaceRef.current?.closest('main')?.scrollTop ?? 0
        setTab(nextTab)
      }
      setVisitedTabs(current => (current.has(nextTab) ? current : new Set(current).add(nextTab)))
      if (action) {
        const next = new URLSearchParams(searchParams.toString())
        next.delete('action')
        const qs = next.toString()
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [canCreate, canImport, pathname, router, searchParams, tab])

  const handleTabChange = (value: string) => {
    tabScroll.current[tab] = workspaceRef.current?.closest('main')?.scrollTop ?? 0
    setTab(value)
    setVisitedTabs(current => (current.has(value) ? current : new Set(current).add(value)))
    const next = new URLSearchParams(window.location.search)
    next.set('tab', value)
    const qs = next.toString()
    window.history.pushState(null, '', qs ? `${pathname}?${qs}` : pathname)
    window.dispatchEvent(new Event('ada-calendar-tab-change'))
  }

  const visibleTabSpecs = [
    { value: 'calendar', label: t('shiftCalendar'), icon: <V40IconCalendar /> },
    { value: 'open', label: t('openShifts'), icon: <V40IconUsers /> },
    { value: 'mine', label: t('myShifts'), icon: <V40IconClock /> },
    { value: 'attendance', label: t('attendance'), icon: <V40IconCheckCircle />, testId: 'calendar-tab-attendance' },
    ...(!isMember && canImport
      ? [
          { value: 'import', label: t('importSchedule'), icon: <V40IconUpload /> },
          { value: 'history', label: t('importHistory'), icon: <V40IconFileText /> },
        ]
      : []),
  ]

  const onTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const nextIdx =
      e.key === 'ArrowRight'
        ? (idx + 1) % visibleTabSpecs.length
        : (idx - 1 + visibleTabSpecs.length) % visibleTabSpecs.length
    const target = visibleTabSpecs[nextIdx]
    tabRefs.current[target.value]?.focus()
  }

  const scopeLabel =
    currentUser?.role === 'admin'
      ? language === 'vi'
        ? 'Toàn hệ thống'
        : 'All brands'
      : currentUser?.role === 'leader'
        ? language === 'vi'
          ? 'Phạm vi nhóm'
          : 'Team scope'
        : language === 'vi'
          ? 'Lịch và phân công của tôi'
          : 'My schedule and shifts'

  return (
    <div ref={workspaceRef} data-calendar-active-tab={tab} className="min-w-0 w-full">
      {/* V40 Heading */}
      <div className="heading" data-testid="calendar-stable-header">
        <div>
          <h1>{t('calendar')}</h1>
          <p id="subtitle">
            <V40IconClock aria-hidden="true" />
            Asia/Ho_Chi_Minh (ICT) · {scopeLabel}
          </p>
        </div>
        <div className="row" id="heading-actions" data-testid="calendar-tab-toolbar">
          {tab === 'calendar' && canCreate && (
            <>
              <button
                type="button"
                className="btn small"
                data-testid="calendar-repeat-shift-btn"
                onClick={() => setRepeatRequest(v => v + 1)}
              >
                <V40IconCalendar />
                {language === 'vi' ? 'Ca lặp' : 'Repeat'}
              </button>
              <button
                type="button"
                className="btn small primary"
                data-testid="calendar-new-shift-btn"
                onClick={() => setCreateRequest(v => v + 1)}
              >
                <V40IconPlus />
                {t('newShift')}
              </button>
            </>
          )}
          {canCreate && (
            <Link href="/resources" className="btn small">
              <V40IconLayers />
              {t('studioCoordinator')}
            </Link>
          )}
        </div>
      </div>

      {/* V40 Tab Strip (scrollable without stray arrow controls) */}
      <div className="v40-cal-tabs-wrap" data-testid="calendar-stable-tabs">
        <div id="tabs" className="tabs" role="tablist" aria-label={t('calendar')}>
        {visibleTabSpecs.map((item, idx) => {
          const selected = tab === item.value
          return (
            <button
              key={item.value}
              ref={el => {
                tabRefs.current[item.value] = el
              }}
              type="button"
              id={`tab-${item.value}`}
              role="tab"
              className="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              data-testid={item.testId}
              onClick={() => handleTabChange(item.value)}
              onKeyDown={e => onTabKeyDown(e, idx)}
            >
              {item.icon}
              {item.label}
            </button>
          )
        })}
        {/* Hidden legacy deep-link button for ?tab=notes compatibility */}
        <button
          type="button"
          className="hidden"
          role="tab"
          aria-selected={tab === 'notes'}
          aria-hidden="true"
          tabIndex={-1}
          data-testid="calendar-tab-notes"
          onClick={() => handleTabChange('notes')}
        >
          {t('shiftNotes')}
        </button>
        </div>
      </div>

      {/* Tab Content Area */}
      <div id="content" role="tabpanel" aria-labelledby={`tab-${tab}`} className="min-w-0 w-full">
        {tab === 'calendar' && (
          <V40ScheduleTabContent
            createRequest={createRequest}
            repeatRequest={repeatRequest}
          />
        )}
        {tab === 'open' && visitedTabs.has('open') && (
          <V40CalendarRegistrationTab mode="open" onSwitchTab={handleTabChange} />
        )}
        {tab === 'mine' && visitedTabs.has('mine') && (
          <V40CalendarRegistrationTab mode="mine" onSwitchTab={handleTabChange} />
        )}
        {tab === 'attendance' && visitedTabs.has('attendance') && (
          <V40CalendarRegistrationTab
            mode="mine"
            defaultDetailTab="attendance"
            onSwitchTab={handleTabChange}
          />
        )}
        {tab === 'notes' && visitedTabs.has('notes') && (
          <V40CalendarRegistrationTab
            mode={isMember ? 'mine' : 'open'}
            defaultDetailTab="notes"
            onSwitchTab={handleTabChange}
          />
        )}
        {tab === 'import' && visitedTabs.has('import') && (
          <V40ScheduleImportTab
            onSwitchTab={handleTabChange}
            onOpenCalendarDate={(dateStr, shiftId) => {
              const next = new URLSearchParams(window.location.search)
              next.set('tab', 'calendar')
              next.set('calendar_date', dateStr)
              if (shiftId) next.set('shift_id', shiftId)
              router.push(`${pathname}?${next.toString()}`)
            }}
          />
        )}
        {tab === 'history' && visitedTabs.has('history') && (
          <V40ImportHistoryTab
            onViewBatchShifts={batchId => {
              const next = new URLSearchParams()
              next.set('tab', 'calendar')
              next.set('calendar_view', 'table')
              next.set('calendar_time', 'all')
              next.set('calendar_v40_extra', JSON.stringify({ batchId }))
              router.push(`${pathname}?${next.toString()}`)
            }}
          />
        )}
      </div>
    </div>
  )
}

function V40ScheduleTabContent({
  createRequest,
  repeatRequest,
}: {
  createRequest: number
  repeatRequest: number
}) {
  const cal = useCalendarData({ createRequest })
  const { setShowRepeatForm: openRepeatSetter } = cal
  const lastRepeatRequestRef = React.useRef(repeatRequest)

  React.useEffect(() => {
    if (repeatRequest > lastRepeatRequestRef.current) {
      lastRepeatRequestRef.current = repeatRequest
      const timer = setTimeout(() => openRepeatSetter(true), 0)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [openRepeatSetter, repeatRequest])

  const {
    currentUser,
    language,
    t,
    today,
    displayView,
    setView,
    currentDate,
    setCurrentDate,
    navigatePeriod,
    goToToday,
    weekGrouped,
    setWeekGrouped,
    weekDensity,
    setWeekDensity,
    filters,
    extraFilters,
    setFilters,
    setExtraFilters,
    listTimeFilter,
    clearFilters,
    applyDrawerFilters,
    toggleMissingQuick,
    activeFilterCount,
    hasActiveFilters,
    searchInput,
    setSearchInput,
    shifts,
    filteredShifts,
    listShifts,
    activeShifts,
    brands,
    platforms,
    campaigns,
    users,
    registrations,
    reports,
    reportsReady,
    studioOptions,
    loading,
    loadingMore,
    windowComplete,
    loadError,
    identity,
    loadedIdentity,
    requestKey,
    loadedKey,
    listPage,
    listSize,
    listTotal,
    setListPage,
    setListPageSize,
    listQuery,
    visibleSelection,
    selectedVisibleShiftIdSet,
    canSelectListShifts,
    toggleSelectShift,
    toggleAllVisibleShifts,
    clearSelection,
    calendarScopeShifts,
    pendingStaffingRegistrations,
    pendingStaffingCount,
    bulkApprovalLoading,
    openBulkStaffingApproval,
    showBulkStaffingApproval,
    setShowBulkStaffingApproval,
    showBulkDelete,
    setShowBulkDelete,
    showBulkStaffingAssign,
    setShowBulkStaffingAssign,
    showBulkRegistration,
    setShowBulkRegistration,
    exportOpen,
    setExportOpen,
    showForm,
    setShowForm,
    showRepeatForm,
    setShowRepeatForm,
    showFilters,
    setShowFilters,
    selectedShift,
    selectedShiftTab,
    handleSelectShift,
    previewShift,
    setPreviewShift,
    selectedDay,
    setSelectedDay,
    selectedGroupKey,
    setSelectedGroupKey,
    editingShift,
    setEditingShift,
    duplicateShift,
    setDuplicateShift,
    shiftChildOpen,
    loadData,
    loadReferenceData,
    registerForShift,
  } = cal

  if (loadedIdentity && loadedIdentity !== identity) {
    return <V40CalendarSkeleton />
  }

  return (
    <div className="min-w-0">
      <V40CalendarToolbar
        language={language}
        t={t}
        currentUser={currentUser}
        displayView={displayView}
        onViewChange={setView}
        currentDate={currentDate}
        listTimeFilter={listTimeFilter}
        filters={filters}
        extraFilters={extraFilters}
        onSetFilters={next => setFilters(next)}
        onSetExtraFilters={next => setExtraFilters(next)}
        onClearAll={clearFilters}
        onNavigate={navigatePeriod}
        onToday={goToToday}
        searchInput={searchInput}
        onSearchInputChange={setSearchInput}
        activeFilterCount={activeFilterCount}
        showFilters={showFilters}
        onOpenFilters={() => setShowFilters(true)}
        onToggleMissingQuick={toggleMissingQuick}
        weekGrouped={weekGrouped}
        onWeekGroupedChange={setWeekGrouped}
        weekDensity={weekDensity}
        onWeekDensityChange={setWeekDensity}
        activeShifts={activeShifts}
        registrations={registrations}
        pendingStaffingCount={pendingStaffingCount}
        bulkApprovalDisabled={bulkApprovalLoading || loadingMore || !windowComplete || loadedKey !== requestKey}
        onOpenBulkApproval={() => void openBulkStaffingApproval()}
        onOpenExport={() => setExportOpen(true)}
        brands={brands}
        platforms={platforms}
        campaigns={campaigns}
        users={users}
      />

      {canSelectListShifts && (displayView === 'list' || displayView === 'table' || displayView === 'cards') && (
        <V40BulkStrip
          selectedCount={visibleSelection.selectedVisibleShiftIds.length}
          visibleCount={visibleSelection.visibleShiftIds.length}
          allVisibleSelected={visibleSelection.allVisibleSelected}
          canDelete={hasPermission(currentUser, 'shifts.delete')}
          canAssign={hasPermission(currentUser, 'shifts.assign_staff') || hasPermission(currentUser, 'shifts.approve_registration')}
          canExport={hasPermission(currentUser, 'shifts.export')}
          canLock={hasPermission(currentUser, 'shifts.lock')}
          language={language}
          onToggleSelectAllVisible={toggleAllVisibleShifts}
          onClearSelection={clearSelection}
          onOpenBulkAssign={() => setShowBulkStaffingAssign(true)}
          onOpenBulkRegistration={() => setShowBulkRegistration(true)}
          onOpenBulkExport={() => setExportOpen(true)}
          onOpenBulkDelete={() => setShowBulkDelete(true)}
        />
      )}

      {!!loadError && (
        <V40CalendarError
          error={loadError}
          onRetry={() => {
            void loadData()
            void loadReferenceData()
          }}
          language={language}
        />
      )}

      <section
        className="min-w-0 isolate"
        aria-busy={loading || loadingMore || loadedKey !== requestKey}
        data-route-readiness={
          loadError ? 'error' : loading || loadingMore || loadedKey !== requestKey ? 'pending' : 'ready'
        }
      >
        {loadedKey !== requestKey && <V40CalendarSkeleton />}
        {loading && loadedKey === requestKey && (
          <div role="status" className="hint" style={{ padding: '4px 12px' }}>
            {t('loading')}
          </div>
        )}
        {loadingMore && loadedKey === requestKey && (
          <div role="status" data-testid="calendar-progressive-loading" className="hint" style={{ padding: '4px 12px' }}>
            {language === 'vi'
              ? `Đang tải ca trong kỳ: ${shifts.length}/${listTotal}. Dữ liệu chưa đầy đủ.`
              : `Loading shifts in range: ${shifts.length}/${listTotal}. Data is incomplete.`}
          </div>
        )}

        {loadedKey === requestKey && (
          <>
            {hasActiveFilters && filteredShifts.length === 0 && !loading && !loadingMore && (
              <div
                data-testid="calendar-filtered-empty-notice"
                data-empty-reason={shifts.length > 0 ? 'filtered-empty' : 'range-mismatch'}
                style={{ marginBottom: 12 }}
              >
                <V40Notice>
                  {shifts.length > 0
                    ? language === 'vi'
                      ? `Có ${shifts.length} ca trong khoảng thời gian này nhưng không khớp với bộ lọc đang chọn.`
                      : `There are ${shifts.length} shifts in this period, but none match your active filters.`
                    : language === 'vi'
                      ? filters.time === 'custom' && filters.customFrom && filters.customTo
                        ? `Không có ca nào trong khoảng ngày đã lọc (${formatDateVn(filters.customFrom)} – ${formatDateVn(filters.customTo)}).`
                        : 'Không tìm thấy ca nào phù hợp với bộ lọc hiện tại trong khoảng thời gian này.'
                      : 'No shifts match the current filters in this period.'}{' '}
                  <button
                    type="button"
                    className="btn small"
                    data-testid="calendar-clear-filters-notice-btn"
                    style={{ marginLeft: 8 }}
                    onClick={clearFilters}
                  >
                    {language === 'vi' ? 'Xóa bộ lọc' : 'Clear filters'}
                  </button>
                </V40Notice>
              </div>
            )}

            {displayView === 'month' && (
              <V40MonthView
                currentDate={currentDate}
                todayStr={today}
                shifts={filteredShifts}
                brands={brands}
                platforms={platforms}
                registrations={registrations}
                language={language}
                onShiftClick={setPreviewShift}
                onDayClick={dateStr => setSelectedDay(new Date(`${dateStr}T12:00:00`))}
              />
            )}

            {displayView === 'week' && (
              <V40WeekView
                currentDate={currentDate}
                todayStr={today}
                shifts={filteredShifts}
                brands={brands}
                platforms={platforms}
                registrations={registrations}
                grouped={weekGrouped}
                density={weekDensity}
                language={language}
                onDayHeaderClick={dateStr => {
                  setCurrentDate(new Date(`${dateStr}T12:00:00`))
                  setView('day')
                }}
                onShiftClick={setPreviewShift}
                onGroupClick={(dateStr, key) => setSelectedGroupKey({ date: dateStr, key })}
              />
            )}

            {displayView === 'day' && (
              <V40DayView
                currentDate={currentDate}
                todayStr={today}
                shifts={filteredShifts}
                allShifts={shifts}
                brands={brands}
                platforms={platforms}
                registrations={registrations}
                currentUser={currentUser}
                language={language}
                onPickDate={dateStr => setCurrentDate(new Date(`${dateStr}T12:00:00`))}
                onShiftClick={setPreviewShift}
                onRegister={registerForShift}
                hasActiveFilters={hasActiveFilters}
                onClearFilters={clearFilters}
                onCreateShift={hasPermission(currentUser, 'shifts.edit') ? () => setShowForm(true) : undefined}
              />
            )}

            {(displayView === 'list' || displayView === 'table' || displayView === 'cards') && (
              <V40ListViews
                mode={displayView}
                shifts={listShifts}
                allShifts={shifts}
                brands={brands}
                platforms={platforms}
                users={users}
                registrations={registrations}
                currentUser={currentUser}
                canSelect={canSelectListShifts}
                selectedShiftIds={selectedVisibleShiftIdSet}
                onToggleSelect={toggleSelectShift}
                onShiftClick={setPreviewShift}
                onRegister={registerForShift}
                page={listPage}
                pageSize={listSize}
                total={listTotal}
                onPageChange={setListPage}
                onPageSizeChange={setListPageSize}
                language={language}
              />
            )}
          </>
        )}
      </section>

      {/* Filter Drawer */}
      <V40FilterDrawer
        key={`filter-${showFilters}-${JSON.stringify(filters)}-${JSON.stringify(extraFilters)}`}
        open={showFilters}
        onOpenChange={setShowFilters}
        filters={filters}
        extraFilters={extraFilters}
        currentDate={currentDate}
        activeFilterCount={activeFilterCount}
        brands={brands}
        platforms={platforms}
        campaigns={campaigns}
        users={users}
        studioOptions={studioOptions}
        language={language}
        t={t}
        onApply={applyDrawerFilters}
      />

      {/* Shift Preview Drawer */}
      {previewShift && (
        <V40ShiftPreviewDrawer
          open={!!previewShift && !selectedShift && !editingShift && !duplicateShift}
          onOpenChange={open => !open && setPreviewShift(null)}
          shift={previewShift}
          allShifts={shifts}
          brands={brands}
          platforms={platforms}
          registrations={registrations}
          users={users}
          currentUser={currentUser}
          language={language}
          t={t}
          onViewFullShift={shift => handleSelectShift(shift)}
          onOpenStaffing={shift => handleSelectShift(shift, 'staffing')}
          onRegister={registerForShift}
        />
      )}

      {/* Group Detail Drawer (from clicking a grouped week band) */}
      <V40GroupDetailDrawer
        open={Boolean(selectedGroupKey) && !shiftChildOpen}
        onOpenChange={open => !open && setSelectedGroupKey(null)}
        groupKey={selectedGroupKey}
        shifts={filteredShifts}
        brands={brands}
        platforms={platforms}
        registrations={registrations}
        language={language}
        onShiftClick={setPreviewShift}
        onOpenDayView={dateStr => {
          setCurrentDate(new Date(`${dateStr}T12:00:00`))
          setView('day')
        }}
      />

      {/* Day Sessions Drawer */}
      <V40DaySessionsDrawer
        key={selectedDay ? format(selectedDay, 'yyyy-MM-dd') : 'closed'}
        open={!!selectedDay && !shiftChildOpen}
        onOpenChange={open => !open && setSelectedDay(null)}
        date={selectedDay}
        shifts={filteredShifts}
        allShifts={shifts}
        brands={brands}
        platforms={platforms}
        campaigns={campaigns}
        users={users}
        registrations={registrations}
        reports={reports}
        reportsReady={reportsReady}
        currentUser={currentUser}
        language={language}
        t={t}
        onViewShift={setPreviewShift}
        onEditShift={setEditingShift}
        onOpenDayView={dateStr => {
          setCurrentDate(new Date(`${dateStr}T12:00:00`))
          setView('day')
        }}
      />

      {/* Export Dialog */}
      {exportOpen && (
        <V40ExportDialog
          open={exportOpen}
          onOpenChange={setExportOpen}
          selectedIds={[...selectedVisibleShiftIdSet]}
          filters={JSON.parse(listQuery)}
          currentUser={currentUser}
          language={language}
        />
      )}

      {/* Create Shift Modal */}
      {showForm && (
        <ShiftFormModal
          open={showForm}
          onOpenChange={setShowForm}
          brands={brands}
          platforms={platforms}
          campaigns={campaigns}
          users={users}
          registrations={registrations}
          onSuccess={() => {
            void loadData()
            setShowForm(false)
          }}
        />
      )}

      {/* Edit / Duplicate Shift Dialog */}
      {(editingShift || duplicateShift) && (
        <ShiftFormDialog
          open={Boolean(editingShift || duplicateShift)}
          onOpenChange={open => {
            if (!open) {
              setEditingShift(null)
              setDuplicateShift(null)
            }
          }}
          shift={editingShift}
          duplicateFrom={duplicateShift}
          brands={brands}
          platforms={platforms}
          campaigns={campaigns}
          users={users}
          registrations={registrations}
          templates={[]}
          onSuccess={async updatedShift => {
            await loadData()
            setEditingShift(null)
            setDuplicateShift(null)
            if (updatedShift) {
              handleSelectShift({ ...updatedShift })
              setPreviewShift(cur => (cur?.id === updatedShift.id ? updatedShift : cur))
            }
          }}
        />
      )}

      {/* Repeat Shift Dialog */}
      {showRepeatForm && (
        <V40RepeatShiftDialog
          key={`repeat-${format(currentDate, 'yyyy-MM-dd')}`}
          open={showRepeatForm}
          onOpenChange={setShowRepeatForm}
          anchorDate={format(currentDate, 'yyyy-MM-dd')}
          existingShifts={shifts}
          brands={brands}
          platforms={platforms}
          campaigns={campaigns}
          language={language}
          onSuccess={loadData}
        />
      )}

      {/* Bulk Delete Dialog */}
      {currentUser && hasPermission(currentUser, 'shifts.delete') && showBulkDelete && (
        <V40BulkDeleteDialog
          open={showBulkDelete}
          onOpenChange={setShowBulkDelete}
          selectedShifts={activeShifts.filter(s => selectedVisibleShiftIdSet.has(s.id))}
          brands={brands}
          currentUser={currentUser}
          language={language}
          t={t}
          onSuccess={deletedIds => {
            clearSelection()
            if (deletedIds.length > 0) void loadData()
          }}
        />
      )}

      {/* Bulk Staffing Assign Dialog */}
      {currentUser &&
        (hasPermission(currentUser, 'shifts.assign_staff') || hasPermission(currentUser, 'shifts.approve_registration')) &&
        showBulkStaffingAssign && (
          <V40BulkAssignDialog
            open={showBulkStaffingAssign}
            onOpenChange={setShowBulkStaffingAssign}
            selectedShiftIds={visibleSelection.selectedVisibleShiftIds}
            shifts={shifts}
            users={users}
            currentUser={currentUser}
            language={language}
            t={t}
            onSuccess={() => {
              void loadData()
              clearSelection()
            }}
          />
        )}

      {/* Bulk Registration Lock Dialog */}
      {currentUser && hasPermission(currentUser, 'shifts.lock') && showBulkRegistration && (
        <V40BulkRegistrationDialog
          open={showBulkRegistration}
          onOpenChange={setShowBulkRegistration}
          selectedShifts={activeShifts.filter(s => selectedVisibleShiftIdSet.has(s.id))}
          language={language}
          onSuccess={() => {
            void loadData()
            clearSelection()
          }}
        />
      )}

      {/* Bulk Staffing Approval Dialog */}
      {currentUser && hasPermission(currentUser, 'shifts.approve_registration') && showBulkStaffingApproval && (
        <V40BulkApprovalDialog
          open={showBulkStaffingApproval}
          onOpenChange={setShowBulkStaffingApproval}
          registrations={pendingStaffingRegistrations}
          shifts={calendarScopeShifts}
          users={users}
          currentUser={currentUser}
          onChanged={loadData}
          onOpenShift={shift => {
            setShowBulkStaffingApproval(false)
            setPreviewShift(shift)
          }}
          language={language}
          t={t}
        />
      )}

      {/* Canonical Shared Shift Detail Modal (NO duplicate detail implementation) */}
      {selectedShift && (
        <ShiftDetailModal
          open={Boolean(selectedShift) && !editingShift && !duplicateShift}
          initialTab={selectedShiftTab}
          onOpenChange={open => !open && handleSelectShift(null)}
          shift={selectedShift}
          brands={brands}
          platforms={platforms}
          campaigns={campaigns}
          users={users}
          allShifts={shifts}
          exportFilters={JSON.parse(listQuery)}
          allRegistrations={registrations}
          onUpdate={(updatedShift?: Shift) => {
            void (async () => {
              if (updatedShift) {
                handleSelectShift(updatedShift, selectedShiftTab)
                setPreviewShift(cur => (cur?.id === updatedShift.id ? updatedShift : cur))
                await loadData()
              } else {
                await loadData()
                const refreshed = await shiftService.getById(selectedShift.id)
                if (refreshed) {
                  handleSelectShift({ ...refreshed }, selectedShiftTab)
                  setPreviewShift(cur => (cur?.id === refreshed.id ? refreshed : cur))
                }
              }
            })()
          }}
          onEdit={() => {
            setEditingShift(selectedShift)
            handleSelectShift(null)
          }}
          onDelete={() => {
            void loadData()
            setPreviewShift(null)
            handleSelectShift(null)
          }}
        />
      )}
    </div>
  )
}
