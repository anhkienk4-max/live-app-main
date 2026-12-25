'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { addMonths, format, startOfMonth, subMonths } from 'date-fns'
import { enUS, vi } from 'date-fns/locale'
import type { OperationalRole, RegistrationStatus, Shift, ShiftRegistration } from '@/lib/types/database.types'
import { hasPermission } from '@/lib/permissions'
import { shiftRegistrationService, shiftService } from '@/lib/services/dataService'
import { ShiftDetailModal } from '@/components/features/shifts/ShiftDetailModal'
import { ShiftRegistrationActions } from '@/components/features/calendar/ShiftRegistrationActions'
import { LifecycleActionDialog } from '@/components/ui/lifecycle-action-dialog'
import { withReturnTo } from '@/lib/utils/returnContext'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { getVisibleOperationalRoles, getVisibleRoleCapacities } from '@/lib/utils/shiftRegistrationRoleView'
import { UNASSIGNED_STUDIO_FILTER, type CalendarTimeFilter } from '@/lib/utils/calendarFilters'
import { formatDateVn, formatTimeRangeWithNextDay, parseTimeToMinutes } from '@/lib/calendar/v40CalendarUtils'
import { useCalendarRegistrationTab, INITIAL_REGISTRATION_FILTERS, type RegistrationViewMode } from '@/lib/calendar/useCalendarRegistrationTab'
import {
  V40IconChevronLeft,
  V40IconChevronRight,
  V40IconFilter,
  V40IconSwap,
} from '@/components/v40/V40Icons'
import {
  V40BrandMark,
  V40CalendarError,
  V40CalendarSkeleton,
  V40Empty,
  V40IconDownload,
  V40Notice,
  V40Pager,
  V40PlatformBadge,
  V40StaffBadge,
  V40StatusBadge,
} from './V40CalendarPrimitives'
import { V40ExportDialog, V40MultiSelect } from './V40CalendarDrawers'
import { V40MonthView } from './V40CalendarViews'

export function V40CalendarRegistrationTab({
  mode,
  defaultDetailTab,
  onSwitchTab,
}: {
  mode: 'open' | 'mine'
  defaultDetailTab?: string
  onSwitchTab?: (tab: string) => void
}) {
  const router = useRouter()
  const state = useCalendarRegistrationTab({ mode, defaultDetailTab })
  const {
    scope,
    attendanceOnly,
    notesMode,
    currentUser,
    userLoading,
    language,
    t,
    filters,
    setFilters,
    subScope,
    setSubScope,
    timeScope,
    queryFilters,
    identity,
    requestKey,
    loadedKey,
    referenceIdentity,
    loading,
    loadError,
    busyId,
    shifts,
    visibleShifts,
    visibleMyEntries,
    registrations,
    capacities,
    brands,
    platforms,
    campaigns,
    users,
    attendanceEvents,
    getAttendanceState,
    studioOptions,
    total,
    pendingTotal,
    pendingApprovals,
    page,
    pageSize,
    pendingPage,
    setPage,
    setPageSize,
    navigate,
    viewMode,
    changeViewMode,
    calendarMonth,
    calendarRangeInvalid,
    calendarData,
    calendarError,
    calendarLoading,
    setCalendarRetry,
    detailShift,
    setDetailShift,
    detailInitialTab,
    setDetailInitialTab,
    handleOpenDetail,
    exportShiftId,
    setExportShiftId,
    exportOpen,
    setExportOpen,
    showFilters,
    setShowFilters,
    removalTarget,
    setRemovalTarget,
    removalImpact,
    confirmRemoval,
    cancelRegistration,
    runAction,
    loadData,
    loadRegistrationOperationalData,
    activeFilterCount,
    hasActiveFilters,
  } = state

  const brandsById = React.useMemo(() => new Map(brands.map(b => [b.id, b])), [brands])
  const platformsById = React.useMemo(() => new Map(platforms.map(p => [p.id, p])), [platforms])
  const campaignsById = React.useMemo(() => new Map(campaigns.map(c => [c.id, c])), [campaigns])

  if (userLoading || !currentUser) {
    return (
      <div data-route-readiness="pending">
        <V40CalendarSkeleton />
      </div>
    )
  }

  const readyAttr =
    loadError || (viewMode === 'calendar' && calendarError)
      ? 'error'
      : loading || referenceIdentity !== identity || loadedKey !== requestKey || (viewMode === 'calendar' && calendarLoading)
        ? 'pending'
        : 'ready'

  const scopeOptions: Array<[string, string]> =
    attendanceOnly
      ? [
          ['', language === 'vi' ? 'Tất cả' : 'All'],
          ['ready', language === 'vi' ? 'Chưa check-in' : 'Ready'],
          ['in', language === 'vi' ? 'Đã check-in' : 'Checked in'],
          ['out', language === 'vi' ? 'Đã check-out' : 'Checked out'],
          ['exceptions', language === 'vi' ? 'Cần xử lý' : 'Exception'],
        ]
      : mode === 'open'
        ? [
            ['', language === 'vi' ? 'Tất cả' : 'All'],
            ['available', language === 'vi' ? 'Có thể đăng ký' : 'Available'],
            ['pending', language === 'vi' ? 'Chờ duyệt' : 'Pending'],
            ['approved', language === 'vi' ? 'Đã duyệt' : 'Approved'],
            ['rejected', language === 'vi' ? 'Từ chối' : 'Rejected'],
            ['cancelled', language === 'vi' ? 'Đã rút' : 'Cancelled'],
          ]
        : mode === 'mine' && !notesMode
          ? [
              ['', language === 'vi' ? 'Tất cả' : 'All'],
              ['upcoming', language === 'vi' ? 'Sắp tới' : 'Upcoming'],
              ['past', language === 'vi' ? 'Đã qua' : 'Past'],
            ]
          : []

  const regStatusLabel = (reg: ShiftRegistration) => {
    if (reg.status === 'manually_assigned') return t('manuallyAssigned')
    if (reg.status === 'removed') return t('removed')
    if (reg.status === 'available') return ''
    return t(reg.status)
  }

  const attendanceBadgeMeta = (s: Shift) => {
    const st = getAttendanceState(s)
    if (st === 'out') return { label: language === 'vi' ? 'Đã check-out' : 'Checked out', tone: 'done' }
    if (st === 'in') return { label: language === 'vi' ? 'Đã check-in' : 'Checked in', tone: 'planned' }
    if (st === 'exception') return { label: language === 'vi' ? 'Thiếu chấm công' : 'Missing', tone: 'short' }
    return { label: language === 'vi' ? 'Chưa check-in' : 'Not checked in', tone: '' }
  }

  const headline = attendanceOnly
    ? language === 'vi'
      ? 'Chấm công theo khung được giao'
      : 'Attendance by assigned segment'
    : notesMode
      ? language === 'vi'
        ? 'Ghi chú theo ca'
        : 'Shift notes'
      : mode === 'open'
        ? language === 'vi'
          ? 'Ca còn nhận đăng ký'
          : 'Open shifts'
        : language === 'vi'
          ? 'Ca được phân công'
          : 'My shifts'

  const renderExportAction = (shift?: Shift) =>
    hasPermission(currentUser, 'shifts.export') ? (
      <button
        type="button"
        className="btn small"
        onClick={() => {
          setExportShiftId(shift?.id ?? null)
          setExportOpen(true)
        }}
      >
        <V40IconDownload />
        {shift ? t('exportStaffing') : t('exportExcel')}
      </button>
    ) : null

  return (
    <div className="stack" data-route-readiness={readyAttr}>
      {attendanceOnly && (
        <V40Notice testId="attendance-scope-hint">
          {language === 'en'
            ? 'Pick one of your shifts to check in / check out and track evidence. Registration, PASS/Swap and shift management stay in My Shifts.'
            : 'Chọn ca của bạn để check-in / check-out và theo dõi minh chứng. Đăng ký, PASS/Đổi ca và quản lý ca nằm ở mục Ca của tôi.'}{' '}
          {onSwitchTab && (
            <button
              type="button"
              className="btn small"
              style={{ marginLeft: 8 }}
              data-testid="attendance-scope-hint-link"
              onClick={() => onSwitchTab('mine')}
            >
              {language === 'en' ? 'Open My Shifts' : 'Mở Ca của tôi'}
            </button>
          )}
        </V40Notice>
      )}

      {notesMode && (
        <V40Notice testId="notes-moved-hint">
          {language === 'en'
            ? 'Operational notes now live inside each shift. Open a shift below and use its Notes tab; history, category and author are preserved.'
            : 'Ghi chú vận hành đã chuyển vào tab Ghi chú trong chi tiết ca.'}
        </V40Notice>
      )}

      {mode === 'mine' && !attendanceOnly && !notesMode && (
        <div className="row wrap inline swap-entry">
          <button
            type="button"
            className="btn"
            onClick={() => router.push('/swaps')}
          >
            <V40IconSwap />
            {language === 'vi' ? 'PASS / Đổi ca' : 'PASS / Swaps'}
          </button>
        </div>
      )}

      {!!loadError && <V40CalendarError error={loadError} onRetry={() => void loadData()} language={language} />}

      {/* V40 Toolbar */}
      <section className="toolbar calendar-tools" aria-label={headline}>
        <div className="toolrow">
          <div className="row" style={{ flex: 1 }}>
            <label className="field" style={{ flex: 1, minWidth: 200, maxWidth: 420 }}>
              <input
                type="text"
                aria-label={t('searchShifts')}
                data-testid={`registration-${mode}-search`}
                placeholder={t('searchShifts')}
                value={filters.search}
                onChange={e => setFilters(cur => ({ ...cur, search: e.target.value }))}
              />
            </label>
            <button
              type="button"
              className="btn"
              data-testid={`registration-${mode}-filter-toggle`}
              aria-expanded={showFilters}
              onClick={() => setShowFilters(v => !v)}
            >
              <V40IconFilter />
              {t('filters')}
              {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>
            {renderExportAction()}
          </div>

          <div className="row">
            <div className="group" role="group" aria-label={mode === 'mine' ? 'My shift view' : 'Open shift view'}>
              {(
                [
                  ['calendar', language === 'vi' ? 'Tháng' : t('month')],
                  ['card', language === 'vi' ? 'Dạng thẻ' : t('cardView')],
                  ['compact', language === 'vi' ? 'Danh sách gọn' : t('compactView')],
                  ['table', language === 'vi' ? 'Dạng bảng' : t('tableView')],
                ] as Array<[RegistrationViewMode, string]>
              ).map(([v, lbl]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={viewMode === v}
                  onClick={() => changeViewMode(v)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>

        {showFilters && (
          <div className="panel" style={{ padding: 12 }} data-testid={`registration-${mode}-filters`}>
            <div className="form-grid">
              <V40MultiSelect
                label={t('brand')}
                value={filters.brandIds}
                onChange={brandIds => setFilters(cur => ({ ...cur, brandIds }))}
                options={brands.map(b => ({ value: b.id, label: b.name }))}
                placeholder={t('all')}
                testId="registration-brand-filter"
              />
              <V40MultiSelect
                label={t('platform')}
                value={filters.platformIds}
                onChange={platformIds => setFilters(cur => ({ ...cur, platformIds }))}
                options={platforms.map(p => ({ value: p.id, label: p.name }))}
                placeholder={t('all')}
                testId="registration-platform-filter"
              />
              <V40MultiSelect
                label={t('campaign')}
                value={filters.campaignIds}
                onChange={campaignIds => setFilters(cur => ({ ...cur, campaignIds }))}
                options={campaigns.map(c => ({ value: c.id, label: c.name }))}
                placeholder={t('all')}
                testId="registration-campaign-filter"
              />
              <V40MultiSelect
                label={t('studio')}
                value={filters.studios}
                onChange={studios => setFilters(cur => ({ ...cur, studios }))}
                options={studioOptions.map(o => ({
                  value: o.value,
                  label: o.value === UNASSIGNED_STUDIO_FILTER ? t('notAssigned') : o.label,
                }))}
                placeholder={t('all')}
                testId="registration-studio-filter"
              />
              <V40MultiSelect
                label={t('role')}
                value={filters.roles}
                onChange={roles => setFilters(cur => ({ ...cur, roles: roles as OperationalRole[] }))}
                options={getVisibleOperationalRoles('all').map(role => ({ value: role, label: t(role) }))}
                placeholder={t('all')}
                testId="registration-role-filter"
              />
              {mode === 'mine' && (
                <V40MultiSelect
                  label={t('registrationStatus')}
                  value={filters.registrationStatuses}
                  onChange={registrationStatuses =>
                    setFilters(cur => ({ ...cur, registrationStatuses: registrationStatuses as RegistrationStatus[] }))
                  }
                  options={(['pending', 'approved', 'manually_assigned'] as RegistrationStatus[]).map(st => ({
                    value: st,
                    label: st === 'manually_assigned' ? t('manuallyAssigned') : t(st),
                  }))}
                  placeholder={t('all')}
                  testId="registration-status-filter"
                />
              )}
              <label className="field">
                {t('time')}
                <select
                  data-testid="registration-time-filter"
                  value={filters.time}
                  onChange={e => setFilters(cur => ({ ...cur, time: e.target.value as CalendarTimeFilter }))}
                >
                  <option value="all">{t('all')}</option>
                  <option value="today">{t('today')}</option>
                  <option value="current_week">{t('week')}</option>
                  <option value="current_month">{t('month')}</option>
                  <option value="custom">{t('customRange')}</option>
                </select>
                {!timeScope.valid && <small style={{ color: '#b91c1c' }}>{timeScope.error}</small>}
              </label>
              {filters.time === 'custom' && (
                <>
                  <label className="field">
                    {t('startDate')}
                    <input
                      type="date"
                      value={filters.customFrom}
                      onChange={e => setFilters(cur => ({ ...cur, customFrom: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    {t('endDate')}
                    <input
                      type="date"
                      value={filters.customTo}
                      onChange={e => setFilters(cur => ({ ...cur, customTo: e.target.value }))}
                    />
                  </label>
                </>
              )}
              <div className="row full">
                <button
                  type="button"
                  className="btn small"
                  disabled={!hasActiveFilters}
                  onClick={() => setFilters(INITIAL_REGISTRATION_FILTERS)}
                >
                  {t('resetFilters')}
                </button>
              </div>
            </div>
          </div>
        )}

        {scopeOptions.length > 0 && (
          <div className="view-filter row wrap inline">
            <div className="group" role="group" aria-label={language === 'vi' ? 'Phạm vi hiển thị' : 'Scope'}>
              {scopeOptions.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={subScope === key}
                  onClick={() => setSubScope(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="hint" aria-live="polite">
              {loadedKey === requestKey ? `${total} ${mode === 'mine' ? t('myShifts').toLowerCase() : t('openShifts').toLowerCase()}` : t('loading')}
            </span>
          </div>
        )}
      </section>

      {loadedKey !== requestKey || referenceIdentity !== identity ? (
        <V40CalendarSkeleton />
      ) : (
        <>
          {/* Pending Approvals Queue on Open Shifts for Managers */}
          {mode === 'open' && hasPermission(currentUser, 'shifts.approve_registration') && pendingTotal > 0 && (
            <section className="panel">
              <div className="subhead">
                <div>
                  <h2>{language === 'vi' ? 'Đăng ký chờ duyệt' : 'Pending approvals'}</h2>
                  <p className="hint">{t('pendingOnCurrentPage')}</p>
                </div>
                <span className="badge pending">{pendingTotal}</span>
              </div>
              <div className="agenda always">
                {pendingApprovals.map(reg => {
                  const s = shifts.find(x => x.id === reg.shift_id)
                  const staff = users.find(u => u.id === reg.user_id)
                  if (!s) return null
                  return (
                    <div key={reg.id} className="agenda-item">
                      <div className="agenda-primary">
                        <b>{staff?.full_name || reg.user_id} · {t(reg.operational_role)}</b>
                        <p>
                          {s.title || s.id} · {formatDateVn(s.date)} {formatShiftTimeRange(s)}
                        </p>
                      </div>
                      <div className="agenda-action">
                        <div className="row">
                          <button
                            type="button"
                            className="btn primary small"
                            disabled={busyId === reg.id}
                            onClick={() =>
                              void runAction(
                                reg.id,
                                () => shiftRegistrationService.approve(reg.id, currentUser.id, undefined, reg.version),
                                t('registrationApproved'),
                              )
                            }
                          >
                            {t('approve')}
                          </button>
                          <button
                            type="button"
                            className="btn small danger-button"
                            disabled={busyId === reg.id}
                            onClick={() =>
                              void runAction(
                                reg.id,
                                () => shiftRegistrationService.reject(reg.id, currentUser.id, undefined, reg.version),
                                t('rejected'),
                              )
                            }
                          >
                            {t('reject')}
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
              <V40Pager
                page={pendingPage}
                pageSize={20}
                total={pendingTotal}
                onPageChange={val => navigate({ [`${scope}_pending`]: String(val) })}
                language={language}
              />
            </section>
          )}

          {/* Month calendar view inside Open / Mine */}
          {viewMode === 'calendar' ? (
            <div className="panel">
              <div className="subhead">
                <h2>{format(calendarMonth, 'MMMM yyyy', { locale: language === 'vi' ? vi : enUS })}</h2>
                <div className="row">
                  <button
                    type="button"
                    className="btn icon small"
                    aria-label={t('previousPage')}
                    onClick={() => navigate({ [`${scope}_calendar_month`]: format(subMonths(calendarMonth, 1), 'yyyy-MM') })}
                  >
                    <V40IconChevronLeft />
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => navigate({ [`${scope}_calendar_month`]: format(startOfMonth(new Date()), 'yyyy-MM') })}
                  >
                    {t('today')}
                  </button>
                  <button
                    type="button"
                    className="btn icon small"
                    aria-label={t('nextPage')}
                    onClick={() => navigate({ [`${scope}_calendar_month`]: format(addMonths(calendarMonth, 1), 'yyyy-MM') })}
                  >
                    <V40IconChevronRight />
                  </button>
                </div>
              </div>
              {calendarRangeInvalid ? (
                <V40Empty title={t('noOpenShifts')} />
              ) : calendarError ? (
                <V40CalendarError error={calendarError} onRetry={() => setCalendarRetry(v => v + 1)} language={language} />
              ) : calendarLoading ? (
                <V40CalendarSkeleton />
              ) : (
                <V40MonthView
                  currentDate={calendarMonth}
                  todayStr={format(new Date(), 'yyyy-MM-dd')}
                  shifts={calendarData?.shifts ?? []}
                  brands={brands}
                  platforms={platforms}
                  registrations={calendarData?.registrations ?? []}
                  language={language}
                  onShiftClick={s => handleOpenDetail(s)}
                  onDayClick={() => undefined}
                />
              )}
            </div>
          ) : mode === 'mine' ? (
            visibleMyEntries.length === 0 ? (
              <div className="panel">
                <V40Empty title={t('noMyShifts')} />
              </div>
            ) : (
              <div className="panel" data-testid={attendanceOnly ? 'attendance-workspace' : undefined}>
                <div className="subhead">
                  <h2>{headline}</h2>
                  <span className="badge">{visibleMyEntries.length} {language === 'vi' ? 'ca' : 'shifts'}</span>
                </div>

                {viewMode === 'table' && (
                  <div className="tablebox schedule-table explicit-table">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>{t('date')}</th>
                          <th>{t('time')}</th>
                          <th>{t('shiftDetail')}</th>
                          <th>{t('platform')}</th>
                          <th>{attendanceOnly ? (language === 'vi' ? 'Giờ ghi nhận' : 'Recorded') : t('role')}</th>
                          <th>{t('status')}</th>
                          <th>{t('actions')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleMyEntries.map(({ shift, registrations: myRegs }) => {
                          const brand = brandsById.get(shift.brand_id)
                          const platform = platformsById.get(shift.platform_id)
                          const startM = parseTimeToMinutes(shift.start_time)
                          const endM = parseTimeToMinutes(shift.end_time)
                          const fullEndM = shift.crosses_midnight || endM <= startM ? endM + 1440 : endM
                          const att = attendanceBadgeMeta(shift)
                          const evts = attendanceEvents[shift.id] ?? []
                          return (
                            <tr key={shift.id} data-testid={attendanceOnly ? `attendance-shift-${shift.id}` : `my-shift-row-${shift.id}`}>
                              <td>{formatDateVn(shift.date)}</td>
                              <td><span className="hours">{formatTimeRangeWithNextDay(startM, fullEndM, language)}</span></td>
                              <td>
                                <div className="td-main">
                                  <button type="button" className="name" onClick={() => handleOpenDetail(shift)}>
                                    <V40BrandMark brandId={shift.brand_id} brand={brand} size="mini" /> {brand?.name || '—'}
                                  </button>
                                  <small>{shift.title || '—'}</small>
                                </div>
                              </td>
                              <td><V40PlatformBadge platformName={platform?.name} /></td>
                              <td>
                                {attendanceOnly
                                  ? evts.map(e => `${e.event === 'check_in' ? 'In' : 'Out'} ${e.recorded_at?.slice(11, 16) ?? ''}`).join(' / ') || '—'
                                  : myRegs.map(r => t(r.operational_role)).join(', ')}
                              </td>
                              <td>
                                {attendanceOnly ? (
                                  <span className={`badge ${att.tone}`}>{att.label}</span>
                                ) : (
                                  myRegs.map(r => (
                                    <span key={r.id} className="badge" style={{ marginRight: 4 }}>
                                      {regStatusLabel(r)}
                                    </span>
                                  ))
                                )}
                              </td>
                              <td>
                                <div className="row">
                                  <button
                                    type="button"
                                    className="btn small"
                                    data-testid={`open-my-shift-attendance-table-${shift.id}`}
                                    onClick={() => handleOpenDetail(shift, 'attendance')}
                                  >
                                    {language === 'vi' ? 'Check-in / Check-out' : 'Attendance'}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn small"
                                    data-testid={`open-my-shift-notes-table-${shift.id}`}
                                    onClick={() => handleOpenDetail(shift, 'notes')}
                                  >
                                    {language === 'vi' ? 'Ghi chú' : 'Notes'}
                                  </button>
                                  <button
                                    type="button"
                                    className="name"
                                    data-testid={`open-my-shift-detail-table-${shift.id}`}
                                    onClick={() => handleOpenDetail(shift)}
                                  >
                                    {t('viewDetails')}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {viewMode !== 'table' && (
                  <div className={`agenda ${viewMode === 'card' ? 'cards' : 'rows'}`}>
                    {visibleMyEntries.map(({ shift, registrations: myRegs }) => {
                      const brand = brandsById.get(shift.brand_id)
                      const platform = platformsById.get(shift.platform_id)
                      const campaign = campaignsById.get(shift.campaign_id ?? '')
                      const startM = parseTimeToMinutes(shift.start_time)
                      const endM = parseTimeToMinutes(shift.end_time)
                      const fullEndM = shift.crosses_midnight || endM <= startM ? endM + 1440 : endM
                      const att = attendanceBadgeMeta(shift)
                      return (
                        <div
                          key={shift.id}
                          className="agenda-item"
                          data-testid={attendanceOnly ? `attendance-shift-${shift.id}` : `my-shift-compact-${shift.id}`}
                        >
                          <div className="agenda-primary">
                            <button type="button" className="name" onClick={() => handleOpenDetail(shift)}>
                              <V40BrandMark brandId={shift.brand_id} brand={brand} size="mini" /> {brand?.name || '—'}
                            </button>
                            <p>
                              {formatDateVn(shift.date)} ·{' '}
                              <span className="hours">{formatTimeRangeWithNextDay(startM, fullEndM, language)}</span>
                              {campaign ? ` · ${campaign.name}` : ''}
                            </p>
                          </div>
                          <div className="agenda-action">
                            <V40StatusBadge shift={shift} language={language} />
                            <div className="row">
                              <button
                                type="button"
                                className="btn small"
                                data-testid={`open-my-shift-attendance-compact-${shift.id}`}
                                onClick={() => handleOpenDetail(shift, 'attendance')}
                              >
                                {language === 'vi' ? 'Check-in / Check-out' : 'Attendance'}
                              </button>
                              <button
                                type="button"
                                className="name"
                                data-testid={`open-my-shift-detail-compact-${shift.id}`}
                                onClick={() => handleOpenDetail(shift)}
                              >
                                {t('viewDetails')}
                              </button>
                            </div>
                          </div>
                          <div className="agenda-tags">
                            <V40PlatformBadge platformName={platform?.name} />
                            {attendanceOnly ? (
                              <span className={`badge ${att.tone}`}>{att.label}</span>
                            ) : (
                              myRegs.map(r => (
                                <span key={r.id} className="badge">
                                  {t(r.operational_role)} · {regStatusLabel(r)}
                                </span>
                              ))
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                <V40Pager
                  page={page}
                  pageSize={pageSize}
                  total={total}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                  language={language}
                />
              </div>
            )
          ) : visibleShifts.length === 0 ? (
            <div className="panel">
              <V40Empty title={t('noOpenShifts')} />
            </div>
          ) : (
            <div className="panel">
              <div className="subhead">
                <h2>{headline}</h2>
                <span className="badge">{total} {language === 'vi' ? 'ca' : 'shifts'}</span>
              </div>

              {viewMode === 'table' && (
                <div className="tablebox schedule-table explicit-table">
                  <table className="data">
                    <thead>
                      <tr>
                        <th>{t('date')}</th>
                        <th>{t('time')}</th>
                        <th>{t('shiftDetail')}</th>
                        <th>{t('platform')}</th>
                        <th>{t('staffing')}</th>
                        <th>{t('status')}</th>
                        <th>{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleShifts.map(shift => {
                        const brand = brandsById.get(shift.brand_id)
                        const platform = platformsById.get(shift.platform_id)
                        const startM = parseTimeToMinutes(shift.start_time)
                        const endM = parseTimeToMinutes(shift.end_time)
                        const fullEndM = shift.crosses_midnight || endM <= startM ? endM + 1440 : endM
                        const visibleCaps = getVisibleRoleCapacities(capacities[shift.id] || [], filters.roles)
                        return (
                          <tr key={shift.id} data-testid={`open-shift-row-${shift.id}`}>
                            <td>{formatDateVn(shift.date)}</td>
                            <td><span className="hours">{formatTimeRangeWithNextDay(startM, fullEndM, language)}</span></td>
                            <td>
                              <div className="td-main">
                                <button type="button" className="name" onClick={() => handleOpenDetail(shift)}>
                                  <V40BrandMark brandId={shift.brand_id} brand={brand} size="mini" /> {brand?.name || '—'}
                                </button>
                                <small>{shift.title || '—'}</small>
                              </div>
                            </td>
                            <td><V40PlatformBadge platformName={platform?.name} /></td>
                            <td>
                              <div className="row wrap inline">
                                {visibleCaps.map(c => (
                                  <span key={c.role} className={`badge${c.remaining > 0 ? ' short' : ' done'}`}>
                                    {t(c.role)} {c.approved}/{c.required}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td><V40StatusBadge shift={shift} language={language} /></td>
                            <td>
                              <div className="row">
                                <ShiftRegistrationActions
                                  allShifts={shifts}
                                  brandName={brand?.name}
                                  platformName={platform?.name}
                                  compact
                                  currentUser={currentUser}
                                  onRegister={(role, segmentId) =>
                                    runAction(
                                      `${shift.id}-${role}-${segmentId ?? 'parent'}`,
                                      () =>
                                        segmentId
                                          ? shiftRegistrationService.registerForSegment(segmentId, currentUser.id, role)
                                          : shiftRegistrationService.register(shift.id, currentUser.id, role),
                                      t('registrationPending'),
                                      undefined,
                                      true,
                                    )
                                  }
                                  onCancel={cancelRegistration}
                                  registrations={registrations}
                                  shift={shift}
                                />
                                <button
                                  type="button"
                                  className="name"
                                  data-testid={`open-shift-detail-table-${shift.id}`}
                                  onClick={() => handleOpenDetail(shift)}
                                >
                                  {t('viewDetails')}
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {viewMode !== 'table' && (
                <div className={`agenda ${viewMode === 'card' ? 'cards' : 'rows'}`}>
                  {visibleShifts.map(shift => {
                    const brand = brandsById.get(shift.brand_id)
                    const platform = platformsById.get(shift.platform_id)
                    const startM = parseTimeToMinutes(shift.start_time)
                    const endM = parseTimeToMinutes(shift.end_time)
                    const fullEndM = shift.crosses_midnight || endM <= startM ? endM + 1440 : endM
                    const visibleCaps = getVisibleRoleCapacities(capacities[shift.id] || [], filters.roles)
                    return (
                      <div key={shift.id} className="agenda-item" data-testid={`open-shift-card-${shift.id}`}>
                        <div className="agenda-primary">
                          <button type="button" className="name" onClick={() => handleOpenDetail(shift)}>
                            <V40BrandMark brandId={shift.brand_id} brand={brand} size="mini" /> {brand?.name || '—'}
                          </button>
                          <p>
                            {formatDateVn(shift.date)} ·{' '}
                            <span className="hours">{formatTimeRangeWithNextDay(startM, fullEndM, language)}</span>
                            {shift.title ? ` · ${shift.title}` : ''}
                          </p>
                        </div>
                        <div className="agenda-action">
                          <V40StatusBadge shift={shift} language={language} />
                          <div className="row">
                            <ShiftRegistrationActions
                              allShifts={shifts}
                              brandName={brand?.name}
                              platformName={platform?.name}
                              compact
                              currentUser={currentUser}
                              onRegister={(role, segmentId) =>
                                runAction(
                                  `${shift.id}-${role}-${segmentId ?? 'parent'}`,
                                  () =>
                                    segmentId
                                      ? shiftRegistrationService.registerForSegment(segmentId, currentUser.id, role)
                                      : shiftRegistrationService.register(shift.id, currentUser.id, role),
                                  t('registrationPending'),
                                  undefined,
                                  true,
                                )
                              }
                              onCancel={cancelRegistration}
                              registrations={registrations}
                              shift={shift}
                            />
                            <button
                              type="button"
                              className="name"
                              data-testid={`open-shift-detail-compact-${shift.id}`}
                              onClick={() => handleOpenDetail(shift)}
                            >
                              {t('viewDetails')}
                            </button>
                          </div>
                        </div>
                        <div className="agenda-tags">
                          <V40PlatformBadge platformName={platform?.name} />
                          <V40StaffBadge shift={shift} registrations={registrations} language={language} />
                          {visibleCaps.filter(c => c.remaining > 0).map(c => (
                            <span key={c.role} className="badge short">
                              {t(c.role)} · thiếu {c.remaining}
                            </span>
                          ))}
                          {hasPermission(currentUser, 'shifts.lock') && (
                            shift.registration_locked ? (
                              <button
                                type="button"
                                className="btn small"
                                disabled={busyId === `lock-${shift.id}` || shift.status !== 'scheduled'}
                                onClick={() =>
                                  void runAction(
                                    `lock-${shift.id}`,
                                    () => shiftService.reopen(shift.id, undefined, shift.version),
                                    t('reopenShift'),
                                  )
                                }
                              >
                                {t('reopenShift')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn small"
                                disabled={busyId === `lock-${shift.id}`}
                                onClick={() =>
                                  void runAction(
                                    `lock-${shift.id}`,
                                    () => shiftService.lock(shift.id, undefined, shift.version),
                                    t('lockShift'),
                                  )
                                }
                              >
                                {t('lockShift')}
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              <V40Pager
                page={page}
                pageSize={pageSize}
                total={total}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                language={language}
              />
            </div>
          )}
        </>
      )}

      {exportOpen && (
        <V40ExportDialog
          open={exportOpen}
          onOpenChange={setExportOpen}
          shiftId={exportShiftId ?? undefined}
          selectedIds={exportShiftId ? [exportShiftId] : []}
          filters={JSON.parse(queryFilters)}
          listScope={mode}
          currentUser={currentUser}
          language={language}
        />
      )}

      {detailShift && loadedKey === requestKey && (
        <ShiftDetailModal
          open
          onOpenChange={open => {
            if (!open) {
              setDetailShift(null)
              setDetailInitialTab(undefined)
            }
          }}
          shift={detailShift}
          initialTab={detailInitialTab}
          brands={brands}
          platforms={platforms}
          campaigns={campaigns}
          users={users}
          allShifts={viewMode === 'calendar' ? calendarData?.shifts ?? [] : shifts}
          allRegistrations={viewMode === 'calendar' ? calendarData?.registrations ?? [] : registrations}
          onUpdate={(updatedShift?: Shift) => {
            void (async () => {
              if (updatedShift) {
                setDetailShift(updatedShift)
                await loadRegistrationOperationalData()
                if (viewMode === 'calendar') setCalendarRetry(v => v + 1)
              } else {
                const refreshed = await loadRegistrationOperationalData()
                const refreshedShift = refreshed?.shifts.find(s => s.id === detailShift.id)
                if (refreshedShift) setDetailShift({ ...refreshedShift })
                if (viewMode === 'calendar') setCalendarRetry(v => v + 1)
              }
            })()
          }}
          onEdit={() => {
            const shiftId = detailShift.id
            setDetailShift(null)
            router.push(
              withReturnTo(`/shifts?edit_shift_id=${encodeURIComponent(shiftId)}`, window.location.pathname + window.location.search),
            )
          }}
          onDelete={() => {
            setDetailShift(null)
            void loadRegistrationOperationalData()
            if (viewMode === 'calendar') setCalendarRetry(v => v + 1)
          }}
        />
      )}

      <LifecycleActionDialog
        open={Boolean(removalTarget)}
        onOpenChange={open => !open && setRemovalTarget(null)}
        title={removalTarget?.kind === 'cancel' ? 'Cancel registration' : 'Remove assignment'}
        impact={removalImpact}
        confirmText={removalTarget?.kind === 'cancel' ? 'Cancel registration' : 'Remove assignment'}
        onConfirm={confirmRemoval}
      />
    </div>
  )
}
