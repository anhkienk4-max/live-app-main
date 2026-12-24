'use client'

import Link from 'next/link'
import { format } from 'date-fns'
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Download, Filter, LayoutGrid, List, Search, Table2, Trash2, UserCheck, UserPlus } from 'lucide-react'
import { useCalendarView } from './useCalendarView'
import { CalendarButton, CalendarLoadError, CalendarPager } from './CalendarControls'
import { CalendarFilters } from './CalendarFilters'
import { CalendarShiftPreview } from './CalendarShiftPreview'
import { CalendarV40Export } from './CalendarV40Export'
import { DayView } from './DayView'
import { ListView } from './ListView'
import { MonthView } from './MonthView'
import { WeekView } from './WeekView'
import { DaySessionsDialog } from './DaySessionsDialog'
import { BulkDeleteShiftsDialog } from './BulkDeleteShiftsDialog'
import { CalendarStaffingReviewDialog } from './CalendarStaffingReviewDialog'
import { BulkStaffingAssignDialog } from './BulkStaffingAssignDialog'
import { ShiftDetailModal } from '../shifts/ShiftDetailModal'
import { CalendarShiftEditor } from './CalendarShiftEditor'
import { hasPermission } from '@/lib/permissions'
import { shiftService } from '@/lib/services/dataService'
import styles from './calendarStyles'

export function CalendarView({ createRequest = 0, onCreateOpened }: { createRequest?: number; onCreateOpened?: (value: number) => void }) {
  const calendar = useCalendarView(createRequest, onCreateOpened)
  const {
    t, language, currentUser, view, displayView, listNavigate, mobileCompactCalendar, mobileFullCalendar,
    calendarRoot, currentDate, shifts, filteredShifts, listShifts, brands, platforms, campaigns, users, registrations,
    selectedDay, setSelectedDay, previewShift, setPreviewShift, selectedShift, setSelectedShift, handleSelectShift,
    editingShift, setEditingShift, reports, reportsReady, shiftChildOpen, windowComplete, canSelectListShifts,
    selectedVisibleShiftIdSet, visibleSelection, loadData, loadReferenceData, loadError, referenceError, referencesReady,
    requestKey, loadedKey, loading, loadingMore, listTotal, listSize, listPage, listQuery, params,
    showForm, setShowForm, setSelectedShiftIds, setExportOpen, setShowBulkStaffingApproval, setShowBulkStaffingAssign,
    setShowBulkDelete, clearFilters, registerForShift,
  } = calendar
  const vi = language === 'vi'
  const currentWindow = requestKey === loadedKey
  const error = loadError || referenceError
  const hasData = currentWindow && referencesReady
  const pending = !error && (loading || loadingMore || !hasData)
  const canApprove = hasPermission(currentUser, 'shifts.approve_registration')
  const canAssign = hasPermission(currentUser, 'shifts.assign_staff')
  const canDelete = hasPermission(currentUser, 'shifts.delete')
  const canEdit = hasPermission(currentUser, 'shifts.edit')
  const retry = () => {
    if (loadError) void loadData()
    if (referenceError) void loadReferenceData()
  }

  const views = [
    { id: 'month', label: t('month'), icon: LayoutGrid },
    { id: 'week', label: t('week'), icon: CalendarDays },
    { id: 'day', label: t('day'), icon: Clock },
    { id: 'list', label: t('list'), icon: List },
    { id: 'table', label: vi ? 'Bảng' : 'Table', icon: Table2 },
    { id: 'cards', label: vi ? 'Thẻ' : 'Cards', icon: LayoutGrid },
  ] as const

  return (
    <div ref={calendarRoot} className={styles.stack}>
      <div className={styles.toolbox}>
        <div className={styles.toolbar}>
          <div className={styles.row}>
            <CalendarButton className={styles.buttonIcon} aria-label={t('previousNavigation')} onClick={() => calendar.navigate('prev')} data-testid="calendar-prev-btn"><ChevronLeft aria-hidden="true" /></CalendarButton>
            <CalendarButton onClick={calendar.goToToday} data-testid="calendar-today-btn">{t('today')}</CalendarButton>
            <CalendarButton className={styles.buttonIcon} aria-label={t('nextNavigation')} onClick={() => calendar.navigate('next')} data-testid="calendar-next-btn"><ChevronRight aria-hidden="true" /></CalendarButton>
            <h2 className={styles.period} data-testid="calendar-view-title">{calendar.getViewTitle()}</h2>
          </div>
          <div className={styles.group} role="group" aria-label={t('calendar')}>
            {views.map(item => <CalendarButton key={item.id} aria-pressed={displayView === item.id} onClick={() => calendar.changeView(item.id)} data-testid={`calendar-view-${item.id}-btn`}>
              <item.icon aria-hidden="true" />{item.label}
            </CalendarButton>)}
          </div>
        </div>
        {(view === 'month' || view === 'week') && <div className={`${styles.group} ${styles.mobileToggle}`} role="group"
          aria-label={vi ? 'Kiểu hiển thị lịch trên điện thoại' : 'Mobile calendar layout'} data-testid="calendar-mobile-layout-toggle">
          <CalendarButton aria-pressed={mobileCompactCalendar} data-testid="calendar-mobile-compact" onClick={() => listNavigate({ calendar_mobile_mode: 'compact' })}>{vi ? 'Lịch gọn' : 'Compact'}</CalendarButton>
          <CalendarButton aria-pressed={mobileFullCalendar} data-testid="calendar-mobile-full" onClick={() => listNavigate({ calendar_mobile_mode: null })}>{vi ? 'Lịch đầy đủ' : 'Full calendar'}</CalendarButton>
        </div>}
        <div className={styles.row}>
          <label className={styles.search}><Search aria-hidden="true" />
            <input className={styles.control} aria-label={t('searchShifts')} data-testid="calendar-search" placeholder={t('searchShifts')}
              value={calendar.searchInput} onChange={event => calendar.setSearchInput(event.target.value)} />
          </label>
          <CalendarButton data-testid="calendar-filter-toggle" aria-expanded={calendar.showFilters} onClick={calendar.openFilters}>
            <Filter aria-hidden="true" />{t('filters')}{calendar.hasActiveFilters && <span className={styles.badge}>{calendar.activeFilterCount}</span>}
          </CalendarButton>
          {hasPermission(currentUser, 'shifts.export') && <CalendarButton data-testid="export-schedule-dropdown-btn" onClick={() => setExportOpen(true)}>
            <Download aria-hidden="true" />{t('exportExcel')}
          </CalendarButton>}
          {canApprove && <Link className={styles.button} href="/staffing?gap=missing" data-testid="calendar-open-staffing-gaps">
            <UserCheck aria-hidden="true" />{vi ? 'Ca cần bổ sung nhân sự' : 'Shifts with staffing gaps'}
          </Link>}
          {canApprove && <CalendarButton data-testid="open-bulk-staffing-approval" onClick={() => void calendar.openBulkStaffingApproval()}
            disabled={calendar.bulkApprovalLoading || pending || !windowComplete || !currentWindow}>
            <UserCheck aria-hidden="true" />{t('bulkStaffingApproval')} ({calendar.pendingStaffingCount})
          </CalendarButton>}
        </div>
        <CalendarFilters calendar={calendar} />
        {canSelectListShifts && <div className={styles.row}>
          <CalendarButton role="checkbox" aria-checked={visibleSelection.allVisibleSelected ? true : visibleSelection.partiallySelected ? 'mixed' : false}
            data-testid="toggle-all-visible-shifts" onClick={calendar.toggleAllVisibleShifts} disabled={!visibleSelection.visibleShiftIds.length}>
            {visibleSelection.allVisibleSelected ? t('deselectAll') : t('selectAll')}
          </CalendarButton>
          {(canApprove || canAssign) && <CalendarButton data-testid="open-bulk-staffing-assign" onClick={() => setShowBulkStaffingAssign(true)}
            disabled={!selectedVisibleShiftIdSet.size || pending}>
            <UserPlus aria-hidden="true" />{vi ? 'Phân bổ nhân sự' : 'Bulk assign'} ({selectedVisibleShiftIdSet.size})
          </CalendarButton>}
          {canDelete && <CalendarButton kind="danger" data-testid="open-bulk-delete-shifts" onClick={() => setShowBulkDelete(true)}
            disabled={!selectedVisibleShiftIdSet.size || pending}>
            <Trash2 aria-hidden="true" />{t('deleteSelectedCount', { count: selectedVisibleShiftIdSet.size })}
          </CalendarButton>}
        </div>}
      </div>
      <section className={styles.stack} aria-busy={pending} data-route-readiness={error ? 'error' : hasData ? 'ready' : 'pending'}>
        {!!error && <div className={styles.panel}><CalendarLoadError error={error} onRetry={retry} /></div>}
        {pending && !currentWindow && <p className={`${styles.panel} ${styles.status}`} role="status">{t('loading')}</p>}
        {pending && currentWindow && (loading || loadingMore || !referencesReady) &&
          <p className={`${styles.panel} ${styles.status}`} role="status" data-testid={loadingMore ? 'calendar-progressive-loading' : undefined}>
            {loadingMore ? `${t('loading')} · ${shifts.length}/${listTotal}` : t('loading')}
          </p>}
        {currentWindow && (referencesReady || !!referenceError) && <>
          {calendar.hasActiveFilters && !pending && !filteredShifts.length && <div className={`${styles.panel} ${styles.status} ${styles.toolbar}`} role="status"
            data-testid="calendar-filtered-empty-notice" data-empty-reason={shifts.length ? 'filtered-empty' : 'range-mismatch'}>
            <span>{vi ? 'Không tìm thấy ca nào phù hợp với bộ lọc hiện tại.' : 'No shifts match the current filters.'}</span>
            <CalendarButton data-testid="calendar-clear-filters-notice-btn" onClick={clearFilters}>{t('resetFilters')}</CalendarButton>
          </div>}
          {view === 'month' && <>
            <div className={`${styles.scroll} ${mobileCompactCalendar ? styles.hideOnMobile : ''}`} role="region" aria-label={t('month')}
              tabIndex={0} data-testid="calendar-full-month-view">
              <MonthView currentDate={currentDate} shifts={filteredShifts} brands={brands} platforms={platforms} complete={windowComplete}
                onShiftClick={setPreviewShift} onDayClick={setSelectedDay} />
            </div>
            <section className={styles.mobileToggle} hidden={mobileFullCalendar} data-testid="calendar-compact-month-view">
              {!mobileFullCalendar && <MonthView compact complete={windowComplete} currentDate={currentDate} shifts={filteredShifts}
                brands={brands} platforms={platforms} onDayClick={setSelectedDay} />}
            </section>
          </>}
          {view === 'week' && <WeekView currentDate={currentDate} shifts={filteredShifts} brands={brands} platforms={platforms}
            users={users} registrations={registrations} currentUser={currentUser} fullOnMobile={mobileFullCalendar} childOpen={shiftChildOpen} onShiftClick={setPreviewShift}
            onEditShift={setEditingShift} onDayClick={setSelectedDay} onClearFilters={calendar.hasActiveFilters ? clearFilters : undefined}
            onCreateShift={() => setShowForm(true)} />}
          {view === 'day' && <DayView currentDate={currentDate} shifts={filteredShifts} allShifts={shifts}
            brands={brands} platforms={platforms} users={users} registrations={registrations} currentUser={currentUser}
            onShiftClick={setPreviewShift} onRegister={registerForShift} onDateChange={calendar.setCurrentDate}
            hasActiveFilters={calendar.hasActiveFilters} onClearFilters={clearFilters} onCreateShift={() => setShowForm(true)} />}
          {view === 'list' && <div className={styles.panel}>
            <ListView shifts={listShifts} brands={brands} platforms={platforms} users={users} registrations={registrations}
              currentUser={currentUser} onShiftClick={setPreviewShift}
              onEditShift={canEdit && displayView !== 'list' ? setEditingShift : undefined}
              onRegister={displayView === 'list' ? registerForShift : undefined}
              selectedShiftIds={canSelectListShifts ? selectedVisibleShiftIdSet : undefined} onToggleSelectShift={canSelectListShifts ? calendar.toggleSelectShift : undefined}
              layout={displayView === 'table' || displayView === 'cards' ? displayView : 'list'} />
            <CalendarPager page={listPage} pageSize={listSize} total={listTotal} onPageChange={calendar.listPagination.setPage} onPageSizeChange={calendar.listPagination.setPageSize} />
          </div>}
        </>}
      </section>
      <CalendarV40Export open={calendar.exportOpen} onOpenChange={setExportOpen} selectedIds={[...selectedVisibleShiftIdSet]} filters={JSON.parse(listQuery)} />
      {showForm && canAssign && <CalendarShiftEditor open shift={null} duplicateFrom={null} templates={[]} onOpenChange={setShowForm} brands={brands} platforms={platforms}
        campaigns={campaigns} users={users} registrations={registrations} onSuccess={() => { void loadData(); setShowForm(false) }} />}
      {editingShift && canEdit && <CalendarShiftEditor open onOpenChange={open => { if (!open) setEditingShift(null) }}
        shift={editingShift} duplicateFrom={null} brands={brands} platforms={platforms} campaigns={campaigns} users={users}
        registrations={registrations} templates={[]} onSuccess={async updated => {
          await loadData()
          setEditingShift(null)
          if (!updated) return
          handleSelectShift(updated)
          setPreviewShift(current => current?.id === updated.id ? updated : current)
        }} />}
      {selectedDay && <DaySessionsDialog key={format(selectedDay, 'yyyy-MM-dd')} open={!shiftChildOpen} date={selectedDay}
        shifts={filteredShifts} allShifts={shifts} brands={brands} platforms={platforms} campaigns={campaigns}
        users={users} registrations={registrations} reports={reports} reportsReady={reportsReady} currentUser={currentUser}
        onOpenChange={open => { if (!open) setSelectedDay(null) }} onViewShift={setPreviewShift} onEditShift={setEditingShift} onChanged={loadData} />}
      {canDelete && <BulkDeleteShiftsDialog open={calendar.showBulkDelete} onOpenChange={setShowBulkDelete}
        selectedShifts={listShifts.filter(shift => selectedVisibleShiftIdSet.has(shift.id))} brands={brands} platforms={platforms}
        onSuccess={deletedIds => {
          setSelectedShiftIds(previous => new Set([...previous].filter(id => !deletedIds.includes(id))))
          void loadData()
        }} />}
      {calendar.showBulkStaffingAssign && (canAssign || canApprove) && <BulkStaffingAssignDialog open onOpenChange={setShowBulkStaffingAssign}
        selectedShiftIds={visibleSelection.selectedVisibleShiftIds} shifts={shifts} users={users} onSuccess={() => {
          void loadData()
          setSelectedShiftIds(new Set())
        }} />}
      {canApprove && currentUser && <CalendarStaffingReviewDialog open={calendar.showBulkStaffingApproval} onOpenChange={setShowBulkStaffingApproval}
        registrations={calendar.pendingStaffingRegistrations} shifts={calendar.calendarScopeShifts} users={users} currentUser={currentUser}
        onChanged={loadData} onOpenShift={shift => { setShowBulkStaffingApproval(false); setPreviewShift(shift) }} />}
      {previewShift && <CalendarShiftPreview open={!selectedShift && !editingShift} onOpenChange={open => { if (!open) setPreviewShift(null) }}
        shift={previewShift} brand={brands.find(brand => brand.id === previewShift.brand_id)}
        platform={platforms.find(platform => platform.id === previewShift.platform_id)} registrations={registrations} users={users}
        onDetails={() => handleSelectShift(previewShift)} onEdit={canEdit ? () => setEditingShift(previewShift) : undefined} />}
      {selectedShift && <ShiftDetailModal open={!editingShift} initialTab={params.get('shift_tab') || undefined}
        onOpenChange={open => { if (!open) handleSelectShift(null) }} shift={selectedShift}
        brands={brands} platforms={platforms} campaigns={campaigns} users={users} allShifts={shifts}
        exportFilters={JSON.parse(listQuery)} allRegistrations={registrations}
        onUpdate={() => {
          void (async () => {
            await loadData()
            const refreshed = await shiftService.getById(selectedShift.id)
            if (!refreshed) return
            setSelectedShift(current => current?.id === refreshed.id ? refreshed : current)
            setPreviewShift(current => current?.id === refreshed.id ? refreshed : current)
          })()
        }}
        onEdit={() => { setEditingShift(selectedShift); handleSelectShift(null) }}
        onDelete={() => { void loadData(); setPreviewShift(null); handleSelectShift(null) }} />}
    </div>
  )
}
