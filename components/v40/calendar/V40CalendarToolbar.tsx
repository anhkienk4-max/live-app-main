'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import type { Brand, Campaign, Platform, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import type { CalendarFilterState, CalendarTimeFilter } from '@/lib/utils/calendarFilters'
import { hasPermission } from '@/lib/permissions'
import {
  V40IconAlertTriangle,
  V40IconChevronLeft,
  V40IconChevronRight,
  V40IconClose,
  V40IconFilter,
  V40IconSearch,
  V40IconUsers,
} from '@/components/v40/V40Icons'
import {
  formatPeriodTitle,
  isShiftMissingStaff,
  type V40CalendarView,
  type V40ExtraFilters,
  type V40WeekDensity,
} from '@/lib/calendar/v40CalendarUtils'
import { V40IconDownload, V40IconMoreHorizontal, V40Legend } from './V40CalendarPrimitives'

const VIEW_OPTIONS: Array<{ value: V40CalendarView; vi: string; en: string; testId?: string }> = [
  { value: 'month', vi: 'Tháng', en: 'Month' },
  { value: 'week', vi: 'Tuần', en: 'Week' },
  { value: 'day', vi: 'Ngày', en: 'Day' },
  { value: 'list', vi: 'Danh sách gọn', en: 'List' },
  { value: 'table', vi: 'Dạng bảng', en: 'Table', testId: 'calendar-view-table-btn' },
  { value: 'cards', vi: 'Dạng thẻ', en: 'Cards', testId: 'calendar-view-cards-btn' },
]

export function V40CalendarToolbar({
  language,
  t,
  currentUser,
  displayView,
  onViewChange,
  currentDate,
  listTimeFilter,
  filters,
  extraFilters,
  onSetFilters,
  onSetExtraFilters,
  onClearAll,
  onNavigate,
  onToday,
  searchInput,
  onSearchInputChange,
  activeFilterCount,
  showFilters,
  onOpenFilters,
  onToggleMissingQuick,
  weekGrouped,
  onWeekGroupedChange,
  weekDensity,
  onWeekDensityChange,
  activeShifts,
  registrations,
  pendingStaffingCount,
  bulkApprovalDisabled,
  onOpenBulkApproval,
  onOpenExport,
  brands,
  platforms,
  campaigns,
  users,
}: {
  language: 'vi' | 'en'
  t: (key: string) => string
  currentUser: User | null
  displayView: V40CalendarView
  onViewChange: (v: V40CalendarView) => void
  currentDate: Date
  listTimeFilter: CalendarTimeFilter
  filters: CalendarFilterState
  extraFilters: V40ExtraFilters
  onSetFilters: (next: CalendarFilterState) => void
  onSetExtraFilters: (next: V40ExtraFilters) => void
  onClearAll: () => void
  onNavigate: (dir: 'prev' | 'next') => void
  onToday: () => void
  searchInput: string
  onSearchInputChange: (val: string) => void
  activeFilterCount: number
  showFilters: boolean
  onOpenFilters: () => void
  onToggleMissingQuick: () => void
  weekGrouped: boolean
  onWeekGroupedChange: (grouped: boolean) => void
  weekDensity: V40WeekDensity
  onWeekDensityChange: (density: V40WeekDensity) => void
  activeShifts: Shift[]
  registrations: ShiftRegistration[]
  pendingStaffingCount: number
  bulkApprovalDisabled: boolean
  onOpenBulkApproval: () => void
  onOpenExport: () => void
  brands: Brand[]
  platforms: Platform[]
  campaigns: Campaign[]
  users: User[]
}) {
  const router = useRouter()
  const [mobileMoreOpen, setMobileMoreOpen] = React.useState(false)

  const canApprove = hasPermission(currentUser, 'shifts.approve_registration')
  const canExport = hasPermission(currentUser, 'shifts.export')
  const isManage = currentUser && currentUser.role !== 'staff'

  const missingCount = React.useMemo(
    () => activeShifts.filter(s => isShiftMissingStaff(s, registrations)).length,
    [activeShifts, registrations],
  )

  const scopeWord: Record<V40CalendarView, string> =
    language === 'vi'
      ? { month: 'tháng', week: 'tuần', day: 'ngày', list: 'phạm vi', table: 'phạm vi', cards: 'phạm vi' }
      : { month: 'month', week: 'week', day: 'day', list: 'range', table: 'range', cards: 'range' }

  const filterChips = React.useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = []
    if (filters.brandIds.length > 0) {
      const names = filters.brandIds.map(id => brands.find(b => b.id === id)?.name || id).join(', ')
      chips.push({ id: 'brand', label: `${t('brand')}: ${names}`, onRemove: () => onSetFilters({ ...filters, brandIds: [] }) })
    }
    if (filters.platformIds.length > 0) {
      const names = filters.platformIds.map(id => platforms.find(p => p.id === id)?.name || id).join(', ')
      chips.push({ id: 'platform', label: `${t('platform')}: ${names}`, onRemove: () => onSetFilters({ ...filters, platformIds: [] }) })
    }
    if (filters.campaignIds.length > 0) {
      const names = filters.campaignIds.map(id => campaigns.find(c => c.id === id)?.name || id).join(', ')
      chips.push({ id: 'campaign', label: `${t('campaign')}: ${names}`, onRemove: () => onSetFilters({ ...filters, campaignIds: [] }) })
    }
    if (filters.studios.length > 0) {
      chips.push({ id: 'studio', label: `${t('studio')}: ${filters.studios.join(', ')}`, onRemove: () => onSetFilters({ ...filters, studios: [] }) })
    }
    if (filters.statuses.length > 0) {
      chips.push({ id: 'status', label: `${t('status')}: ${filters.statuses.join(', ')}`, onRemove: () => onSetFilters({ ...filters, statuses: [] }) })
    }
    if (filters.hostIds.length > 0) {
      const names = filters.hostIds.map(id => users.find(u => u.id === id)?.full_name || id).join(', ')
      chips.push({ id: 'host', label: `${t('host')}: ${names}`, onRemove: () => onSetFilters({ ...filters, hostIds: [] }) })
    }
    if (filters.supportIds.length > 0) {
      const names = filters.supportIds.map(id => users.find(u => u.id === id)?.full_name || id).join(', ')
      chips.push({ id: 'support', label: `${t('support')}: ${names}`, onRemove: () => onSetFilters({ ...filters, supportIds: [] }) })
    }
    if (filters.technicalIds.length > 0) {
      const names = filters.technicalIds.map(id => users.find(u => u.id === id)?.full_name || id).join(', ')
      chips.push({ id: 'tech', label: `${t('technical')}: ${names}`, onRemove: () => onSetFilters({ ...filters, technicalIds: [] }) })
    }
    const activeTime = displayView === 'list' || displayView === 'table' || displayView === 'cards' ? listTimeFilter : filters.time
    if (activeTime !== 'all') {
      const timeLabel = activeTime === 'custom' ? `${filters.customFrom} – ${filters.customTo}` : t(activeTime) || activeTime
      chips.push({
        id: 'time',
        label: `${t('time')}: ${timeLabel}`,
        onRemove: () => onSetFilters({ ...filters, time: 'all', customFrom: '', customTo: '' }),
      })
    }
    if (filters.operationalRoles.length > 0) {
      chips.push({ id: 'opRoles', label: `${t('role')}: ${filters.operationalRoles.join(', ')}`, onRemove: () => onSetFilters({ ...filters, operationalRoles: [] }) })
    }
    if (filters.staffingStates.length > 0) {
      chips.push({ id: 'staffing', label: `${t('staffing')}: ${filters.staffingStates.join(', ')}`, onRemove: () => onSetFilters({ ...filters, staffingStates: [] }) })
    }
    if (filters.registrationStates.length > 0) {
      chips.push({ id: 'regState', label: `${t('registrationStatus')}: ${filters.registrationStates.join(', ')}`, onRemove: () => onSetFilters({ ...filters, registrationStates: [] }) })
    }
    if (filters.hasImportedStaffing) {
      chips.push({ id: 'imported', label: t('importedStaffingLabels'), onRemove: () => onSetFilters({ ...filters, hasImportedStaffing: false }) })
    }
    if (extraFilters.missingOnly) {
      chips.push({ id: 'missingOnly', label: language === 'vi' ? 'Thiếu nhân sự' : 'Missing staff', onRemove: () => onSetExtraFilters({ ...extraFilters, missingOnly: false }) })
    }
    if (extraFilters.agencies.length > 0) {
      chips.push({ id: 'agencies', label: `Agency: ${extraFilters.agencies.join(', ')}`, onRemove: () => onSetExtraFilters({ ...extraFilters, agencies: [] }) })
    }
    if (extraFilters.sources.length > 0) {
      chips.push({ id: 'sources', label: `${language === 'vi' ? 'Nguồn tạo' : 'Source'}: ${extraFilters.sources.join(', ')}`, onRemove: () => onSetExtraFilters({ ...extraFilters, sources: [] }) })
    }
    if (extraFilters.registrationOpen) {
      chips.push({
        id: 'regOpen',
        label: extraFilters.registrationOpen === 'open' ? (language === 'vi' ? 'Đăng ký mở' : 'Open reg') : (language === 'vi' ? 'Đăng ký khóa' : 'Closed reg'),
        onRemove: () => onSetExtraFilters({ ...extraFilters, registrationOpen: '' }),
      })
    }
    if (extraFilters.batchId) {
      chips.push({ id: 'batch', label: `${language === 'vi' ? 'Lô nhập' : 'Batch'}: ${extraFilters.batchId.slice(0, 8)}`, onRemove: () => onSetExtraFilters({ ...extraFilters, batchId: '' }) })
    }
    if (extraFilters.timeFrom || extraFilters.timeTo) {
      chips.push({
        id: 'timeRange',
        label: `${extraFilters.timeFrom || '00:00'} – ${extraFilters.timeTo || '24:00'}`,
        onRemove: () => onSetExtraFilters({ ...extraFilters, timeFrom: '', timeTo: '' }),
      })
    }
    return chips
  }, [brands, campaigns, displayView, extraFilters, filters, language, listTimeFilter, onSetExtraFilters, onSetFilters, platforms, t, users])

  return (
    <section className="toolbar calendar-tools" id="toolbar" aria-label={language === 'vi' ? 'Công cụ lịch' : 'Calendar toolbar'}>
      {/* Row 1: Period navigation + 6 View toggles */}
      <div className="toolrow">
        <div className="row">
          <button
            type="button"
            className="btn icon"
            aria-label={t('previousNavigation')}
            data-testid="calendar-prev-btn"
            onClick={() => onNavigate('prev')}
          >
            <V40IconChevronLeft />
          </button>
          <button
            type="button"
            className="btn"
            data-testid="calendar-today-btn"
            onClick={onToday}
          >
            {t('today')}
          </button>
          <button
            type="button"
            className="btn icon"
            aria-label={t('nextNavigation')}
            data-testid="calendar-next-btn"
            onClick={() => onNavigate('next')}
          >
            <V40IconChevronRight />
          </button>
          <span className="period" data-testid="calendar-view-title">
            {formatPeriodTitle(displayView, currentDate, listTimeFilter, filters.customFrom, filters.customTo, language)}
          </span>
        </div>

        <div className="row">
          <div className="group" role="group" aria-label={language === 'vi' ? 'Chế độ xem lịch' : 'Calendar views'}>
            {VIEW_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={displayView === opt.value}
                data-testid={opt.testId}
                onClick={() => onViewChange(opt.value)}
              >
                {language === 'vi' ? opt.vi : opt.en}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Row 2: Direct search bar */}
      <div className="toolrow direct-search">
        <label className="field">
          <input
            name="calendar-search"
            type="text"
            aria-label={t('searchShifts')}
            data-testid="calendar-search"
            placeholder={language === 'vi' ? 'Tìm ca, thương hiệu, mã ca…' : t('searchShifts')}
            value={searchInput}
            onChange={e => onSearchInputChange(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn"
          onClick={() => onSearchInputChange(searchInput)}
        >
          <V40IconSearch />
          {language === 'vi' ? 'Tìm' : 'Search'}
        </button>
      </div>

      {/* Row 3: Filters, Shortage, Approval, Week Group/Density, Export */}
      <div className="toolrow">
        <div className="row">
          <button
            type="button"
            className="btn"
            data-testid="calendar-filter-toggle"
            aria-expanded={showFilters}
            onClick={onOpenFilters}
          >
            <V40IconFilter />
            {language === 'vi' ? 'Bộ lọc' : t('filters')}
            {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </button>

          <button
            type="button"
            className={`btn filter-short${extraFilters.missingOnly ? ' warn' : ''}`}
            data-testid="calendar-shortage-toggle"
            aria-pressed={extraFilters.missingOnly}
            onClick={onToggleMissingQuick}
          >
            <V40IconAlertTriangle />
            <span className="short-desktop">{language === 'vi' ? 'Ca cần bổ sung nhân sự' : 'Shifts needing staff'}</span>
            <span className="short-mobile">{language === 'vi' ? 'Ca thiếu người' : 'Missing staff'}</span>
          </button>

          {canApprove && missingCount > 0 && (
            <button
              type="button"
              className="btn desktop-action"
              data-testid="calendar-open-staffing-gaps"
              onClick={() => router.push('/staffing?gap=missing')}
            >
              <V40IconUsers />
              {language === 'vi' ? 'Điều phối ca thiếu' : 'Staffing gaps'}
            </button>
          )}

          {canApprove && (
            <button
              type="button"
              className="btn review-btn desktop-action"
              data-testid="open-bulk-staffing-approval"
              disabled={bulkApprovalDisabled}
              onClick={onOpenBulkApproval}
            >
              <V40IconUsers />
              {language === 'vi' ? `Duyệt nhân sự (${pendingStaffingCount})` : `${t('bulkStaffingApproval')} (${pendingStaffingCount})`}
            </button>
          )}

          {isManage && (
            <div className="v40-cal-more-wrap">
              <button
                type="button"
                className="btn calendar-more icon"
                aria-label={language === 'vi' ? 'Thao tác lịch' : 'Calendar actions'}
                aria-expanded={mobileMoreOpen}
                onClick={() => setMobileMoreOpen(v => !v)}
              >
                <V40IconMoreHorizontal />
              </button>
              {mobileMoreOpen && (
                <div className="v40-cal-more-menu" role="menu">
                  {canApprove && (
                    <button
                      type="button"
                      className="btn ghost small"
                      disabled={bulkApprovalDisabled}
                      onClick={() => {
                        setMobileMoreOpen(false)
                        onOpenBulkApproval()
                      }}
                    >
                      <V40IconUsers />
                      {language === 'vi' ? `Duyệt nhân sự (${pendingStaffingCount})` : `${t('bulkStaffingApproval')} (${pendingStaffingCount})`}
                    </button>
                  )}
                  {canApprove && (
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => {
                        setMobileMoreOpen(false)
                        router.push('/staffing?gap=missing')
                      }}
                    >
                      <V40IconUsers />
                      {language === 'vi' ? 'Điều phối ca thiếu' : 'Staffing gaps'}
                    </button>
                  )}
                  {canExport && (
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => {
                        setMobileMoreOpen(false)
                        onOpenExport()
                      }}
                    >
                      <V40IconDownload />
                      {t('exportExcel')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="row">
          {displayView === 'week' && (
            <span className="calendar-group">
              <div className="group" role="group" aria-label={language === 'vi' ? 'Hiển thị khung ca' : 'Shift grouping'}>
                <button
                  type="button"
                  aria-pressed={weekGrouped}
                  data-testid="calendar-week-grouped"
                  onClick={() => onWeekGroupedChange(true)}
                >
                  {language === 'vi' ? 'Gộp ca' : 'Group shifts'}
                </button>
                <button
                  type="button"
                  aria-pressed={!weekGrouped}
                  data-testid="calendar-week-lanes"
                  onClick={() => onWeekGroupedChange(false)}
                >
                  {language === 'vi' ? 'Tách ca' : 'Separate shifts'}
                </button>
              </div>
            </span>
          )}

          {(displayView === 'week' || displayView === 'day') && (
            <span className="density desktop-action">
              <div className="group" role="group" aria-label={language === 'vi' ? 'Mật độ lịch' : 'Calendar time scale'}>
                <button
                  type="button"
                  aria-pressed={weekDensity === 'compact'}
                  data-testid="calendar-density-compact"
                  onClick={() => onWeekDensityChange('compact')}
                >
                  {language === 'vi' ? 'Lịch gọn' : 'Compact grid'}
                </button>
                <button
                  type="button"
                  aria-pressed={weekDensity === 'full'}
                  data-testid="calendar-density-full"
                  onClick={() => onWeekDensityChange('full')}
                >
                  {language === 'vi' ? 'Lịch đầy đủ' : 'Full 24h'}
                </button>
              </div>
            </span>
          )}

          {canExport && (
            <button
              type="button"
              className="btn export desktop-action"
              data-testid="export-schedule-dropdown-btn"
              onClick={onOpenExport}
            >
              <V40IconDownload />
              {t('exportExcel')}
            </button>
          )}
        </div>
      </div>

      {/* Row 4: Summary counts + 7-state legend */}
      <div className="toolrow flatline">
        <div className="row">
          <span>
            {activeShifts.length} {language === 'vi' ? `ca trong ${scopeWord[displayView]}` : `shifts in ${scopeWord[displayView]}`}
          </span>
          {missingCount > 0 && (
            <>
              {' · '}
              <span className="short-text">
                {missingCount} {language === 'vi' ? 'ca thiếu nhân sự' : 'shifts need staff'}
              </span>
            </>
          )}
        </div>
        <V40Legend language={language} />
      </div>

      {/* Row 5: Removable active filter chips */}
      {filterChips.length > 0 && (
        <div className="row wrap inline">
          {filterChips.map(chip => (
            <button
              key={chip.id}
              type="button"
              className="chip"
              aria-label={`Remove filter ${chip.label}`}
              onClick={chip.onRemove}
            >
              <span>{chip.label}</span>
              <V40IconClose />
            </button>
          ))}
          <button type="button" className="btn ghost small" onClick={onClearAll}>
            {language === 'vi' ? 'Xóa lọc' : t('clearAll') || 'Clear All'}
          </button>
        </div>
      )}
    </section>
  )
}
