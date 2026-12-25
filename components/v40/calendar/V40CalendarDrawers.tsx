'use client'

import * as React from 'react'
import Link from 'next/link'
import { addDays, format } from 'date-fns'
import type {
  Brand,
  Campaign,
  OperationalRole,
  Platform,
  Report,
  Shift,
  ShiftRegistration,
  ShiftRegistrationReviewAction,
  ShiftRegistrationReviewResult,
  User,
} from '@/lib/types/database.types'
import {
  getShiftRoleCapacities,
  shiftRegistrationService,
  shiftService,
} from '@/lib/services/dataService'
import { getAuthMode } from '@/lib/auth/authMode'
import { readBulkStaffingCandidates } from '@/lib/services/supabaseStaffingCandidateService'
import { resolveSystemPermission, hasPermission } from '@/lib/permissions'
import {
  buildPendingStaffingReviewRows,
  filterStaffingReviewRows,
  toggleStaffingReviewSelection,
} from '@/lib/utils/calendarStaffingApproval'
import { authorizedExportFields, SUPPLEMENTAL_EXPORT_ALL_ID } from '@/lib/utils/calendarExport'
import type { ListFilters } from '@/lib/services/operationsPageService'
import { calendarTimeScope, UNASSIGNED_STUDIO_FILTER, type CalendarFilterState } from '@/lib/utils/calendarFilters'
import { agencyDisplayLabel, executionSourceDisplayLabel } from '@/lib/utils/executionSource'
import { resolveStaffingLabelsForRole } from '@/lib/utils/staffingResolver'
import { resolveRegistrationCta } from '@/lib/utils/shiftRegistration'
import { normalizeMultiSelect, toggleMultiSelect } from '@/lib/utils/multiSelectFilter'
import { reportShiftHref } from '@/lib/utils/reportTarget'
import { formatShiftTimeRange, shiftDateTimeFields } from '@/lib/utils/shiftUtils'
import { ShiftRegistrationActions } from '@/components/features/calendar/ShiftRegistrationActions'
import { useToast } from '@/components/ui/toast'
import { V40IconChevronDown, V40IconUsers } from '@/components/v40/V40Icons'
import {
  buildDayEntries,
  DEFAULT_V40_EXTRA_FILTERS,
  formatDateVn,
  formatDateWithWeekday,
  formatMinutes,
  formatTimeRangeWithNextDay,
  isShiftMissingStaff,
  layoutWeekItems,
  parseTimeToMinutes,
  resolveDaySessionRoleNames,
  type V40ExtraFilters,
} from '@/lib/calendar/v40CalendarUtils'
import {
  V40BrandInline,
  V40BrandMark,
  V40BrandStack,
  V40Dialog,
  V40Empty,
  V40IconDownload,
  V40Notice,
  V40Pager,
  V40PlatformBadge,
  V40StaffBadge,
  V40StatusBadge,
} from './V40CalendarPrimitives'

const EMPTY_CALENDAR_FILTERS: CalendarFilterState = {
  brandIds: [],
  platformIds: [],
  campaignIds: [],
  studios: [],
  statuses: [],
  hostIds: [],
  supportIds: [],
  technicalIds: [],
  operationalRoles: [],
  staffingStates: [],
  registrationStates: [],
  hasImportedStaffing: false,
  time: 'all',
  customFrom: '',
  customTo: '',
}

export function V40MultiSelect({
  label,
  options,
  value,
  onChange,
  placeholder = 'Tất cả',
  testId,
}: {
  label: string
  options: Array<{ value: string; label: string }>
  value: string[]
  onChange: (next: string[]) => void
  placeholder?: string
  testId?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const wrapRef = React.useRef<HTMLDivElement>(null)
  const selected = normalizeMultiSelect(value)
  const selectedSet = new Set(selected)

  React.useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', onDown)
    }
  }, [open])

  const filtered = options.filter(opt => opt.label.toLowerCase().includes(query.trim().toLowerCase()))
  const summary =
    selected.length === 0
      ? placeholder
      : selected.length <= 2
        ? options
            .filter(o => selectedSet.has(o.value))
            .map(o => o.label)
            .join(', ') || `${selected.length}`
        : `${selected.length} đã chọn`

  return (
    <div ref={wrapRef} className="field" style={{ position: 'relative' }} data-testid={testId}>
      <span>{label}</span>
      <button
        type="button"
        className="btn small"
        style={{ justifyContent: 'space-between', width: '100%', fontWeight: 500 }}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{summary}</span>
        <V40IconChevronDown />
      </button>
      {open && (
        <div
          role="menu"
          className="panel"
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 40,
            marginTop: 4,
            padding: 8,
            boxShadow: '0 10px 25px rgba(16,42,67,0.16)',
            maxHeight: 240,
            overflowY: 'auto',
            display: 'grid',
            gap: 4,
          }}
        >
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={`Tìm ${label.toLowerCase()}...`}
            className="v40-import-input"
            style={{ width: '100%', marginBottom: 4 }}
          />
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={selected.length === 0}
            className="btn ghost small"
            style={{ justifyContent: 'flex-start', fontWeight: selected.length === 0 ? 700 : 500 }}
            onClick={() => onChange([])}
          >
            {selected.length === 0 ? '☑ ' : '☐ '}
            {placeholder}
          </button>
          {filtered.map(opt => {
            const checked = selectedSet.has(opt.value)
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemcheckbox"
                aria-checked={checked}
                className="btn ghost small"
                style={{ justifyContent: 'flex-start', fontWeight: checked ? 700 : 500 }}
                onClick={() => onChange(toggleMultiSelect(selected, opt.value))}
              >
                {checked ? '☑ ' : '☐ '}
                {opt.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function V40FilterDrawer({
  open,
  onOpenChange,
  filters,
  extraFilters,
  currentDate,
  activeFilterCount,
  brands,
  platforms,
  campaigns,
  users,
  studioOptions,
  language,
  t,
  onApply,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  filters: CalendarFilterState
  extraFilters: V40ExtraFilters
  currentDate: Date
  activeFilterCount: number
  brands: Brand[]
  platforms: Platform[]
  campaigns: Campaign[]
  users: User[]
  studioOptions: Array<{ value: string; label: string }>
  language: 'vi' | 'en'
  t: (key: string) => string
  onApply: (draft: CalendarFilterState, time: CalendarFilterState['time'], extra: V40ExtraFilters, jumpDate?: string) => void
}) {
  const [draft, setDraft] = React.useState<CalendarFilterState>(filters)
  const [draftTime, setDraftTime] = React.useState<CalendarFilterState['time']>(filters.time)
  const [draftExtra, setDraftExtra] = React.useState<V40ExtraFilters>(extraFilters)
  const [jumpDate, setJumpDate] = React.useState(format(currentDate, 'yyyy-MM-dd'))

  const timeScope = calendarTimeScope(draftTime, currentDate, draft.customFrom, draft.customTo)
  const statusList: Shift['status'][] = ['scheduled', 'preparing', 'live', 'paused', 'completed', 'cancelled']
  const statusLabels: Record<Shift['status'], string> =
    language === 'vi'
      ? { scheduled: 'Đã lên lịch', preparing: 'Chuẩn bị', live: 'Đang live', paused: 'Tạm dừng', completed: 'Hoàn thành', cancelled: 'Đã hủy' }
      : { scheduled: 'Scheduled', preparing: 'Preparing', live: 'Live', paused: 'Paused', completed: 'Completed', cancelled: 'Cancelled' }

  return (
    <V40Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="drawer"
      testId="calendar-filter-drawer"
      title={`${t('filters')} (${activeFilterCount})`}
      subtitle={language === 'vi' ? 'Thiết lập bộ lọc chi tiết và nhấn Áp dụng' : 'Configure filters and apply'}
      footer={
        <>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setDraft(EMPTY_CALENDAR_FILTERS)
              setDraftTime('all')
              setDraftExtra(DEFAULT_V40_EXTRA_FILTERS)
              setJumpDate(format(currentDate, 'yyyy-MM-dd'))
            }}
          >
            {t('resetFilters')}
          </button>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            {t('close')}
          </button>
          <button
            type="button"
            className="btn primary"
            data-testid="calendar-filter-apply"
            disabled={!timeScope.valid}
            onClick={() =>
              onApply(
                draft,
                draftTime,
                draftExtra,
                jumpDate !== format(currentDate, 'yyyy-MM-dd') ? jumpDate : undefined,
              )
            }
          >
            {language === 'vi' ? 'Áp dụng' : 'Apply'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <V40MultiSelect
          label={t('brand')}
          value={draft.brandIds}
          onChange={brandIds => setDraft({ ...draft, brandIds })}
          options={brands.map(b => ({ value: b.id, label: b.name }))}
          placeholder={`${t('all')} ${t('brands')}`}
          testId="calendar-brand-filter"
        />
        <V40MultiSelect
          label={t('platform')}
          value={draft.platformIds}
          onChange={platformIds => setDraft({ ...draft, platformIds })}
          options={platforms.map(p => ({ value: p.id, label: p.name }))}
          placeholder={`${t('all')} ${t('platforms')}`}
          testId="calendar-platform-filter"
        />
        <V40MultiSelect
          label={t('status')}
          value={draft.statuses}
          onChange={statuses => setDraft({ ...draft, statuses: statuses as Shift['status'][] })}
          options={statusList.map(s => ({ value: s, label: statusLabels[s] }))}
          placeholder={t('all')}
          testId="calendar-status-filter"
        />
        <V40MultiSelect
          label={t('studio')}
          value={draft.studios}
          onChange={studios => setDraft({ ...draft, studios })}
          options={studioOptions.map(o => ({
            value: o.value,
            label: o.value === UNASSIGNED_STUDIO_FILTER ? (language === 'vi' ? 'Chưa phân studio' : 'Unassigned') : o.label,
          }))}
          placeholder={language === 'vi' ? 'Tất cả Studio' : 'All Studios'}
          testId="calendar-studio-filter"
        />
        <V40MultiSelect
          label={t('campaign')}
          value={draft.campaignIds}
          onChange={campaignIds => setDraft({ ...draft, campaignIds })}
          options={campaigns.map(c => ({ value: c.id, label: c.name }))}
          placeholder={`${t('all')} ${t('campaigns')}`}
          testId="calendar-campaign-filter"
        />
        <V40MultiSelect
          label={t('host')}
          value={draft.hostIds}
          onChange={hostIds => setDraft({ ...draft, hostIds })}
          options={users.filter(u => u.operational_roles?.includes('host')).map(u => ({ value: u.id, label: u.full_name }))}
          placeholder={t('all')}
          testId="calendar-host-filter"
        />
        <V40MultiSelect
          label={t('support')}
          value={draft.supportIds}
          onChange={supportIds => setDraft({ ...draft, supportIds })}
          options={users.filter(u => u.operational_roles?.includes('support')).map(u => ({ value: u.id, label: u.full_name }))}
          placeholder={t('all')}
          testId="calendar-support-filter"
        />
        <V40MultiSelect
          label={t('technical')}
          value={draft.technicalIds}
          onChange={technicalIds => setDraft({ ...draft, technicalIds })}
          options={users.filter(u => u.operational_roles?.includes('technical')).map(u => ({ value: u.id, label: u.full_name }))}
          placeholder={t('all')}
          testId="calendar-technical-filter"
        />
        <V40MultiSelect
          label={t('role')}
          value={draft.operationalRoles}
          onChange={operationalRoles => setDraft({ ...draft, operationalRoles })}
          options={[
            { value: 'host', label: t('host') },
            { value: 'support', label: t('support') },
            { value: 'technical', label: t('technical') },
          ]}
          placeholder={t('all')}
          testId="calendar-role-filter"
        />
        <V40MultiSelect
          label={t('staffing')}
          value={draft.staffingStates}
          onChange={staffingStates => setDraft({ ...draft, staffingStates })}
          options={[
            { value: 'fully_staffed', label: t('fullyStaffed') },
            { value: 'missing_staff', label: t('staffingGap') },
          ]}
          placeholder={t('all')}
          testId="calendar-staffing-state-filter"
        />
        <V40MultiSelect
          label={t('registrationStatus')}
          value={draft.registrationStates}
          onChange={registrationStates => setDraft({ ...draft, registrationStates })}
          options={[
            { value: 'approved', label: t('approved') },
            { value: 'pending', label: t('pending') },
            { value: 'rejected', label: t('rejected') },
            { value: 'manually_assigned', label: t('manuallyAssigned') },
          ]}
          placeholder={t('all')}
          testId="calendar-registration-state-filter"
        />
        <label className="field">
          Agency
          <select
            value={draftExtra.agencies[0] ?? ''}
            onChange={e => setDraftExtra({ ...draftExtra, agencies: e.target.value ? [e.target.value] : [] })}
          >
            <option value="">{t('all')}</option>
            <option value="internal">{language === 'vi' ? 'Nội bộ ADA' : 'Internal ADA'}</option>
            <option value="ada">ADA</option>
            <option value="snap">SNAP</option>
            <option value="live_ai">Live AI</option>
          </select>
        </label>
        <label className="field">
          {language === 'vi' ? 'Nguồn tạo' : 'Source'}
          <select
            value={draftExtra.sources[0] ?? ''}
            onChange={e => setDraftExtra({ ...draftExtra, sources: e.target.value ? [e.target.value] : [] })}
          >
            <option value="">{t('all')}</option>
            <option value="manual">{language === 'vi' ? 'Tạo thủ công' : 'Manual'}</option>
            <option value="import">{language === 'vi' ? 'Import Excel / Sheets' : 'Schedule Import'}</option>
          </select>
        </label>
        <label className="field">
          {language === 'vi' ? 'Đăng ký ca' : 'Registration'}
          <select
            value={draftExtra.registrationOpen}
            onChange={e => setDraftExtra({ ...draftExtra, registrationOpen: e.target.value as V40ExtraFilters['registrationOpen'] })}
          >
            <option value="">{t('all')}</option>
            <option value="open">{language === 'vi' ? 'Đang mở' : 'Open'}</option>
            <option value="closed">{language === 'vi' ? 'Đã khóa' : 'Closed'}</option>
          </select>
        </label>
        <label className="field">
          {language === 'vi' ? 'Phân công' : 'Staffing assignment'}
          <select
            value={draftExtra.staffAssignment}
            onChange={e => setDraftExtra({ ...draftExtra, staffAssignment: e.target.value as V40ExtraFilters['staffAssignment'] })}
          >
            <option value="">{t('all')}</option>
            <option value="mine">{language === 'vi' ? 'Ca phân công của tôi' : 'My assignments'}</option>
            <option value="assigned">{language === 'vi' ? 'Đã có phân công' : 'Assigned'}</option>
            <option value="unassigned">{language === 'vi' ? 'Chưa phân công' : 'Unassigned'}</option>
          </select>
        </label>
        <label className="field">
          {t('time')}
          <select
            value={draftTime}
            onChange={e => {
              const next = e.target.value as CalendarFilterState['time']
              setDraftTime(next)
              setDraft({ ...draft, time: next })
            }}
          >
            <option value="all">{language === 'vi' ? 'Tất cả thời gian' : 'All time'}</option>
            <option value="today">{t('today')}</option>
            <option value="current_week">{language === 'vi' ? 'Tuần đang xem' : 'Current week'}</option>
            <option value="current_month">{language === 'vi' ? 'Tháng đang xem' : 'Current month'}</option>
            <option value="custom">{t('customRange')}</option>
          </select>
          {!timeScope.valid && <small style={{ color: '#b91c1c' }}>{timeScope.error}</small>}
        </label>

        {draftTime === 'custom' && (
          <>
            <label className="field">
              {t('startDate')}
              <input
                type="date"
                value={draft.customFrom}
                onChange={e => setDraft({ ...draft, customFrom: e.target.value })}
              />
            </label>
            <label className="field">
              {t('endDate')}
              <input
                type="date"
                value={draft.customTo}
                onChange={e => setDraft({ ...draft, customTo: e.target.value })}
              />
            </label>
          </>
        )}

        <label className="field">
          {language === 'vi' ? 'Bắt đầu từ giờ' : 'Start time from'}
          <input
            type="time"
            value={draftExtra.timeFrom}
            onChange={e => setDraftExtra({ ...draftExtra, timeFrom: e.target.value })}
          />
        </label>
        <label className="field">
          {language === 'vi' ? 'Bắt đầu đến giờ' : 'Start time to'}
          <input
            type="time"
            value={draftExtra.timeTo}
            onChange={e => setDraftExtra({ ...draftExtra, timeTo: e.target.value })}
          />
        </label>
        <label className="field">
          {language === 'vi' ? 'Đi tới ngày' : 'Jump to date'}
          <input
            type="date"
            value={jumpDate}
            onChange={e => setJumpDate(e.target.value)}
          />
        </label>
        <label className="row full" style={{ fontSize: 13 }}>
          <input
            type="checkbox"
            checked={draftExtra.missingOnly}
            onChange={e => setDraftExtra({ ...draftExtra, missingOnly: e.target.checked })}
          />
          {language === 'vi' ? 'Chỉ hiện ca thiếu nhân sự' : 'Only show shifts missing staff'}
        </label>
        <label className="row full" style={{ fontSize: 13 }}>
          <input
            type="checkbox"
            checked={draft.hasImportedStaffing}
            onChange={e => setDraft({ ...draft, hasImportedStaffing: e.target.checked })}
          />
          {t('importedStaffingLabels')}
        </label>
      </div>
    </V40Dialog>
  )
}

export function V40ShiftPreviewDrawer({
  open,
  onOpenChange,
  shift,
  allShifts,
  brands,
  platforms,
  registrations,
  users,
  currentUser,
  language,
  t,
  onViewFullShift,
  onOpenStaffing,
  onRegister,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  shift: Shift | null
  allShifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  registrations: ShiftRegistration[]
  users: User[]
  currentUser: User | null
  language: 'vi' | 'en'
  t: (key: string) => string
  onViewFullShift: (shift: Shift) => void
  onOpenStaffing: (shift: Shift) => void
  onRegister: (shiftId: string, role: OperationalRole, segmentId?: string) => Promise<void>
}) {
  if (!shift) return null
  const brand = brands.find(b => b.id === shift.brand_id)
  const platform = platforms.find(p => p.id === shift.platform_id)
  const shiftRegistrations = registrations.filter(r => r.shift_id === shift.id)
  const capacities = getShiftRoleCapacities(shift, shiftRegistrations)
  const missing = isShiftMissingStaff(shift, registrations)
  const canManage = hasPermission(currentUser, 'shifts.assign_staff') || hasPermission(currentUser, 'shifts.approve_registration')

  const startM = parseTimeToMinutes(shift.start_time)
  const endM = parseTimeToMinutes(shift.end_time)
  const fullEndM = shift.crosses_midnight || endM <= startM ? endM + 1440 : endM

  return (
    <V40Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="drawer"
      testId="shift-preview-drawer"
      brandId={shift.brand_id}
      brand={brand}
      title={`${language === 'vi' ? 'Xem nhanh' : 'Quick preview'} · ${shift.title || brand?.name || shift.id}`}
      subtitle={`${formatDateWithWeekday(shift.date, language)} · ${formatTimeRangeWithNextDay(startM, fullEndM, language)}`}
      footer={
        <>
          {currentUser && (
            <ShiftRegistrationActions
              allShifts={allShifts}
              brandName={brand?.name}
              platformName={platform?.name}
              compact
              currentUser={currentUser}
              onRegister={(role, segmentId) => onRegister(shift.id, role, segmentId)}
              registrations={registrations}
              shift={shift}
            />
          )}
          {canManage && (
            <button type="button" className="btn" onClick={() => onOpenStaffing(shift)}>
              <V40IconUsers />
              {language === 'vi' ? 'Điều phối' : 'Staffing'}
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            data-testid="view-full-shift-btn"
            onClick={() => onViewFullShift(shift)}
          >
            {language === 'vi' ? 'Xem chi tiết ca' : t('viewFullShift') || 'View Full Shift'}
          </button>
        </>
      }
    >
      <div className="row wrap inline">
        <V40StatusBadge shift={shift} language={language} />
        <V40StaffBadge shift={shift} registrations={registrations} language={language} />
      </div>

      <dl className="facts">
        <div>
          <dt>{t('brand')}</dt>
          <dd><V40BrandInline brandId={shift.brand_id} brand={brand} /></dd>
        </div>
        <div>
          <dt>{t('platform')}</dt>
          <dd><V40PlatformBadge platformName={platform?.name} /></dd>
        </div>
        <div>
          <dt>{t('studio')}</dt>
          <dd>{shift.studio || (language === 'vi' ? 'Chưa phân studio' : 'Unassigned')}</dd>
        </div>
        <div>
          <dt>{language === 'vi' ? 'Nguồn / Agency' : 'Source / Agency'}</dt>
          <dd>
            {[agencyDisplayLabel(shift.agency_code), executionSourceDisplayLabel(shift.execution_source, language)]
              .filter(Boolean)
              .join(' · ') || (language === 'vi' ? 'Nội bộ ADA' : 'Internal ADA')}
          </dd>
        </div>
      </dl>

      <section className="panel">
        <div className="subhead">
          <h2>{t('staffing')}</h2>
        </div>
        <div className="form-block">
          {capacities.map(capacity => {
            const labels = resolveStaffingLabelsForRole(shift, shiftRegistrations, users, capacity.role, t).filter(
              l => !l.isUnassigned,
            )
            return (
              <div key={capacity.role} className="segment">
                <div>
                  <b>{t(capacity.role)}</b>
                  <span className={`badge${capacity.remaining > 0 ? ' short' : ' done'}`}>
                    {capacity.approved}/{capacity.required}
                  </span>
                </div>
                <p className="hint">
                  {labels
                    .map(l => (l.isImportedOnly ? `${l.name} (${t('scheduleStaffingName')})` : l.name))
                    .join(', ') ||
                    (capacity.required ? t('notAssigned') : language === 'vi' ? 'Không yêu cầu' : 'Not required')}
                </p>
                {capacity.pending > 0 && (
                  <p className="hint">
                    {t('pending')}: {capacity.pending}
                  </p>
                )}
                {capacity.remaining > 0 && (
                  <p className="hint" style={{ color: '#92400e', fontWeight: 600 }}>
                    {t('needsStaffing')}: {capacity.remaining}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {shift.product_notes && (
        <section className="panel">
          <div className="subhead">
            <h2>{language === 'vi' ? 'Ghi chú sản phẩm' : 'Product notes'}</h2>
          </div>
          <div className="form-block">
            <p className="hint">{shift.product_notes}</p>
          </div>
        </section>
      )}

      {missing && (
        <V40Notice tone="warning">
          {language === 'vi' ? 'Ca còn thiếu nhân sự.' : 'This shift still needs staffing.'}
        </V40Notice>
      )}
    </V40Dialog>
  )
}

export function V40DaySessionsDrawer({
  open,
  onOpenChange,
  date,
  shifts,
  allShifts,
  brands,
  platforms,
  campaigns,
  users,
  registrations,
  reports,
  reportsReady,
  currentUser,
  language,
  t,
  onViewShift,
  onEditShift,
  onOpenDayView,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  date: Date | null
  shifts: Shift[]
  allShifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  campaigns: Campaign[]
  users: User[]
  registrations: ShiftRegistration[]
  reports: Report[]
  reportsReady: boolean
  currentUser: User | null
  language: 'vi' | 'en'
  t: (key: string) => string
  onViewShift: (shift: Shift) => void
  onEditShift: (shift: Shift) => void
  onOpenDayView: (dateStr: string) => void
}) {
  const [page, setPage] = React.useState(1)
  const pageSize = 10
  if (!date) return null
  const dateStr = format(date, 'yyyy-MM-dd')
  const entries = buildDayEntries(shifts, dateStr)
  const safePage = Math.max(1, Math.min(page, Math.max(1, Math.ceil(entries.length / pageSize))))
  const shown = entries.slice((safePage - 1) * pageSize, safePage * pageSize)
  const canEdit = hasPermission(currentUser, 'shifts.edit')

  return (
    <V40Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="drawer"
      testId="day-sessions-dialog"
      title={language === 'vi' ? 'Các ca trong ngày' : 'Sessions on day'}
      subtitle={`${formatDateWithWeekday(dateStr, language)} · ${entries.length} ${language === 'vi' ? 'ca' : 'shifts'}`}
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            {t('close')}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              onOpenChange(false)
              onOpenDayView(dateStr)
            }}
          >
            {language === 'vi' ? 'Mở lịch ngày' : 'Open day view'}
          </button>
        </>
      }
    >
      {entries.length === 0 ? (
        <V40Empty
          title={t('noSessionsForDay')}
          hint={language === 'vi' ? 'Đổi ngày hoặc kiểm tra bộ lọc đang áp dụng.' : 'Pick another date or clear filters.'}
        />
      ) : (
        <div className="panel">
          <div className="agenda always">
            {shown.map(entry => {
              const s = entry.shift
              const brand = brands.find(b => b.id === s.brand_id)
              const platform = platforms.find(p => p.id === s.platform_id)
              const campaign = campaigns.find(c => c.id === s.campaign_id)
              const report = reports.find(r => r.shift_id === s.id)
              const regCta = currentUser
                ? resolveRegistrationCta({ allShifts, registrations, shift: s, user: currentUser })
                : []
              const hasEligible = regCta.some(c => c.state === 'eligible')
              const hostNames = resolveDaySessionRoleNames({ shift: s, registrations, users, role: 'host', t })
              const supportNames = resolveDaySessionRoleNames({ shift: s, registrations, users, role: 'support', t })
              const techNames = resolveDaySessionRoleNames({ shift: s, registrations, users, role: 'technical', t })
              const canReport =
                hasPermission(currentUser, 'reports.submit') &&
                (s.status === 'live' || s.status === 'completed' || Boolean(report))

              return (
                <div key={entry.id} className="agenda-item">
                  <div className="agenda-primary">
                    <button
                      type="button"
                      className="name"
                      data-testid={`day-session-view-shift-${s.id}`}
                      onClick={() => onViewShift(s)}
                    >
                      <V40BrandMark brandId={s.brand_id} brand={brand} size="mini" /> {s.title || brand?.name || s.id}
                    </button>
                    <p>
                      <span className="hours">
                        {formatTimeRangeWithNextDay(parseTimeToMinutes(s.start_time), entry.actualEnd, language)}
                      </span>
                      {entry.continued ? ' · Tiếp ngày trước' : ''}
                      {campaign ? ` · ${campaign.name}` : ''}
                    </p>
                  </div>
                  <div className="agenda-action">
                    <V40StatusBadge shift={s} language={language} />
                    <div className="row">
                      {canReport && (
                        <Link
                          href={reportShiftHref(s.id)}
                          className="btn small"
                          data-testid={`day-session-report-${s.id}`}
                        >
                          {reportsReady && report ? t('viewReport') : t('submitReport')}
                        </Link>
                      )}
                      {canEdit && (
                        <button type="button" className="btn small" onClick={() => onEditShift(s)}>
                          {language === 'vi' ? 'Sửa' : 'Edit'}
                        </button>
                      )}
                      <button type="button" className="btn primary small" onClick={() => onViewShift(s)}>
                        {language === 'vi' ? 'Xem' : 'View'}
                      </button>
                    </div>
                  </div>
                  <div className="agenda-tags">
                    <V40PlatformBadge platformName={platform?.name} />
                    <V40StaffBadge shift={s} registrations={registrations} language={language} />
                    {hostNames && <span className="hint">Host: {hostNames}</span>}
                    {supportNames && <span className="hint">{language === 'vi' ? 'Trợ' : 'Assistant'}: {supportNames}</span>}
                    {techNames && <span className="hint">{language === 'vi' ? 'KT' : 'Technical'}: {techNames}</span>}
                    {hasEligible && <span className="badge planned">{t('available')}</span>}
                    {reportsReady && report && <span className="badge done">{t('reportSubmitted')}</span>}
                  </div>
                </div>
              )
            })}
          </div>
          {entries.length > pageSize && (
            <V40Pager
              page={safePage}
              pageSize={pageSize}
              total={entries.length}
              onPageChange={setPage}
              language={language}
            />
          )}
        </div>
      )}
    </V40Dialog>
  )
}

export function V40GroupDetailDrawer({
  open,
  onOpenChange,
  groupKey,
  shifts,
  brands,
  platforms,
  registrations,
  language,
  onShiftClick,
  onOpenDayView,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  groupKey: { date: string; key: string } | null
  shifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  registrations: ShiftRegistration[]
  language: 'vi' | 'en'
  onShiftClick: (shift: Shift) => void
  onOpenDayView: (dateStr: string) => void
}) {
  if (!groupKey) return null
  const entries = buildDayEntries(shifts, groupKey.date)
  const unit = layoutWeekItems(entries, true).find(u => u.key === groupKey.key)
  if (!unit) return null

  return (
    <V40Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="drawer"
      testId="calendar-group-detail-drawer"
      title={`${unit.items.length} ca · ${formatMinutes(unit.start)} – ${formatMinutes(unit.actualEnd)}`}
      subtitle={formatDateWithWeekday(groupKey.date, language)}
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            {language === 'vi' ? 'Đóng' : 'Close'}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              onOpenChange(false)
              onOpenDayView(groupKey.date)
            }}
          >
            {language === 'vi' ? 'Mở lịch ngày' : 'Open day view'}
          </button>
        </>
      }
    >
      <div className="row wrap inline">
        <V40BrandStack
          items={unit.items.map(x => ({
            brandId: x.shift.brand_id,
            brand: brands.find(b => b.id === x.shift.brand_id),
          }))}
          max={6}
        />
      </div>
      <div className="panel">
        <div className="agenda always">
          {unit.items.map(entry => {
            const s = entry.shift
            const brand = brands.find(b => b.id === s.brand_id)
            const platform = platforms.find(p => p.id === s.platform_id)
            return (
              <div key={entry.id} className="agenda-item">
                <div className="agenda-primary">
                  <button type="button" className="name" onClick={() => onShiftClick(s)}>
                    <V40BrandMark brandId={s.brand_id} brand={brand} size="mini" /> {brand?.name || s.title || s.id}
                  </button>
                  <p>
                    <span className="hours">
                      {formatTimeRangeWithNextDay(parseTimeToMinutes(s.start_time), entry.actualEnd, language)}
                    </span>
                    {s.title ? ` · ${s.title}` : ''}
                  </p>
                </div>
                <div className="agenda-action">
                  <V40StatusBadge shift={s} language={language} />
                  <button type="button" className="name" onClick={() => onShiftClick(s)}>
                    {language === 'vi' ? 'Xem chi tiết' : 'View details'}
                  </button>
                </div>
                <div className="agenda-tags">
                  <V40PlatformBadge platformName={platform?.name} />
                  <V40StaffBadge shift={s} registrations={registrations} language={language} />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </V40Dialog>
  )
}

export function V40BulkStrip({
  selectedCount,
  visibleCount,
  allVisibleSelected,
  canDelete,
  canAssign,
  canExport,
  canLock,
  language,
  onToggleSelectAllVisible,
  onClearSelection,
  onOpenBulkAssign,
  onOpenBulkRegistration,
  onOpenBulkExport,
  onOpenBulkDelete,
}: {
  selectedCount: number
  visibleCount: number
  allVisibleSelected: boolean
  canDelete: boolean
  canAssign: boolean
  canExport: boolean
  canLock: boolean
  language: 'vi' | 'en'
  onToggleSelectAllVisible: () => void
  onClearSelection: () => void
  onOpenBulkAssign: () => void
  onOpenBulkRegistration: () => void
  onOpenBulkExport: () => void
  onOpenBulkDelete: () => void
}) {
  return (
    <div className="bulk-strip" id="bulk-strip" data-testid="calendar-bulk-strip">
      <strong>
        {selectedCount} {language === 'vi' ? 'ca đã chọn' : 'selected'}
      </strong>
      <button
        type="button"
        className="btn small"
        data-testid="toggle-all-visible-shifts"
        disabled={visibleCount === 0}
        onClick={onToggleSelectAllVisible}
      >
        {allVisibleSelected
          ? language === 'vi'
            ? 'Bỏ chọn trang'
            : 'Deselect visible'
          : language === 'vi'
            ? `Chọn ${visibleCount} ca trong bộ lọc`
            : `Select ${visibleCount} visible`}
      </button>
      <button
        type="button"
        className="btn small"
        disabled={selectedCount === 0}
        onClick={onClearSelection}
      >
        {language === 'vi' ? 'Bỏ chọn' : 'Clear'}
      </button>
      <span className="bulk-spacer" />
      {canAssign && (
        <button
          type="button"
          className="btn small"
          data-testid="open-bulk-staffing-assign"
          disabled={selectedCount === 0}
          onClick={onOpenBulkAssign}
        >
          <V40IconUsers />
          {language === 'vi' ? 'Phân bổ nhiều ca' : 'Bulk Assign'} ({selectedCount})
        </button>
      )}
      {canLock && (
        <button
          type="button"
          className="btn small"
          data-testid="open-bulk-registration-toggle"
          disabled={selectedCount === 0}
          onClick={onOpenBulkRegistration}
        >
          {language === 'vi' ? 'Mở / khóa đăng ký' : 'Open / Lock registration'}
        </button>
      )}
      {canExport && (
        <button
          type="button"
          className="btn small"
          disabled={selectedCount === 0}
          onClick={onOpenBulkExport}
        >
          <V40IconDownload />
          {language === 'vi' ? 'Xuất ca đã chọn' : 'Export selected'}
        </button>
      )}
      {canDelete && (
        <button
          type="button"
          className="btn small danger-button"
          data-testid="open-bulk-delete-shifts"
          disabled={selectedCount === 0}
          onClick={onOpenBulkDelete}
        >
          {language === 'vi' ? `Xóa nhiều ca (${selectedCount})` : `Delete selected (${selectedCount})`}
        </button>
      )}
    </div>
  )
}

export function V40BulkRegistrationDialog({
  open,
  onOpenChange,
  selectedShifts,
  language,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  selectedShifts: Shift[]
  language: 'vi' | 'en'
  onSuccess: () => Promise<void> | void
}) {
  const { toast } = useToast()
  const [action, setAction] = React.useState<'open' | 'closed'>('open')
  const [busy, setBusy] = React.useState(false)
  const [results, setResults] = React.useState<Array<{ id: string; title: string; status: string; ok: boolean }>>([])

  const applyBulkRegistration = async () => {
    setBusy(true)
    const outcomes: Array<{ id: string; title: string; status: string; ok: boolean }> = []
    let succeeded = 0
    for (const s of selectedShifts) {
      if (s.status !== 'scheduled') {
        outcomes.push({
          id: s.id,
          title: s.title || s.id,
          status: language === 'vi' ? 'Ca không ở trạng thái Đã lên lịch' : 'Shift is not scheduled',
          ok: false,
        })
        continue
      }
      try {
        if (action === 'open') {
          await shiftService.reopen(s.id, undefined, s.version)
        } else {
          await shiftService.lock(s.id, undefined, s.version)
        }
        succeeded++
        outcomes.push({
          id: s.id,
          title: s.title || s.id,
          status: language === 'vi' ? 'Đã cập nhật' : 'Updated',
          ok: true,
        })
      } catch (err) {
        outcomes.push({
          id: s.id,
          title: s.title || s.id,
          status: err instanceof Error ? err.message : 'Failed',
          ok: false,
        })
      }
    }
    setResults(outcomes)
    setBusy(false)
    if (succeeded > 0) await onSuccess()
    toast({
      title: succeeded > 0 ? (language === 'vi' ? 'Hoàn tất cập nhật đăng ký' : 'Registration updated') : 'Error',
      description: `${succeeded}/${selectedShifts.length} ${language === 'vi' ? 'ca đã cập nhật' : 'shifts updated'}`,
      variant: succeeded === selectedShifts.length ? 'success' : 'default',
    })
  }

  return (
    <V40Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="working"
      testId="bulk-registration-dialog"
      title={language === 'vi' ? 'Mở / khóa đăng ký hàng loạt' : 'Bulk Registration Lock'}
      subtitle={`${selectedShifts.length} ${language === 'vi' ? 'ca đã chọn' : 'selected shifts'}`}
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            {language === 'vi' ? 'Đóng' : 'Close'}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || selectedShifts.length === 0}
            onClick={() => void applyBulkRegistration()}
          >
            {busy ? (language === 'vi' ? 'Đang xử lý…' : 'Applying…') : language === 'vi' ? 'Xác nhận áp dụng' : 'Confirm'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label className="field full">
          {language === 'vi' ? 'Trạng thái đăng ký muốn áp dụng' : 'Target registration state'}
          <select value={action} onChange={e => setAction(e.target.value as 'open' | 'closed')}>
            <option value="open">{language === 'vi' ? 'Mở đăng ký' : 'Open registration'}</option>
            <option value="closed">{language === 'vi' ? 'Khóa đăng ký' : 'Lock registration'}</option>
          </select>
        </label>
      </div>
      <V40Notice>
        {language === 'vi'
          ? 'Chỉ các ca đang ở trạng thái Đã lên lịch mới có thể mở đăng ký.'
          : 'Only scheduled shifts can be reopened for registration.'}
      </V40Notice>
      {results.length > 0 && (
        <div className="tablebox">
          <table className="data">
            <thead>
              <tr>
                <th>{language === 'vi' ? 'Ca' : 'Shift'}</th>
                <th>{language === 'vi' ? 'Kết quả' : 'Outcome'}</th>
              </tr>
            </thead>
            <tbody>
              {results.map(r => (
                <tr key={r.id}>
                  <td>{r.title}</td>
                  <td>
                    <span className={`badge ${r.ok ? 'done' : 'short'}`}>{r.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </V40Dialog>
  )
}

export function V40RepeatShiftDialog({
  open,
  onOpenChange,
  anchorDate,
  existingShifts,
  brands,
  platforms,
  campaigns,
  language,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  anchorDate: string
  existingShifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  campaigns: Campaign[]
  language: 'vi' | 'en'
  onSuccess: () => Promise<void> | void
}) {
  const { toast } = useToast()
  const [title, setTitle] = React.useState('')
  const [brandId, setBrandId] = React.useState(brands[0]?.id ?? '')
  const [platformId, setPlatformId] = React.useState(platforms[0]?.id ?? '')
  const [campaignId, setCampaignId] = React.useState('')
  const [studio, setStudio] = React.useState('Studio 01')
  const [fromDate, setFromDate] = React.useState(anchorDate)
  const [toDate, setToDate] = React.useState(() => {
    const dt = new Date(`${anchorDate}T12:00:00Z`)
    dt.setUTCDate(dt.getUTCDate() + 6)
    return dt.toISOString().slice(0, 10)
  })
  const [endType, setEndType] = React.useState<'date' | 'count'>('date')
  const [countLimit, setCountLimit] = React.useState(7)
  const [interval, setInterval] = React.useState(1)
  const [pattern, setPattern] = React.useState<'daily' | 'weekly' | 'monthly'>('daily')
  const [weekdays, setWeekdays] = React.useState<number[]>([1, 2, 3, 4, 5, 6, 0])
  const [startTime, setStartTime] = React.useState('09:00')
  const [endTime, setEndTime] = React.useState('11:00')
  const [reqHost, setReqHost] = React.useState(1)
  const [reqSupport, setReqSupport] = React.useState(1)
  const [reqTech, setReqTech] = React.useState(0)
  const [notes, setNotes] = React.useState('')
  const [step, setStep] = React.useState<'form' | 'preview'>('form')
  const [busy, setBusy] = React.useState(false)

  const previewRows = React.useMemo(() => {
    if (!fromDate || !brandId || !platformId || startTime === endTime) return []
    const rows: Array<{ date: string; ok: boolean; reason?: string }> = []
    const startDt = new Date(`${fromDate}T12:00:00Z`)
    const maxDate = endType === 'date' ? toDate : format(addDays(startDt, 365), 'yyyy-MM-dd')
    const limit = endType === 'count' ? Math.min(60, Math.max(1, countLimit)) : 60
    const safeInterval = Math.max(1, Math.min(30, interval))

    for (let cursor = new Date(startDt); cursor.toISOString().slice(0, 10) <= maxDate && rows.length < limit; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      const d = cursor.toISOString().slice(0, 10)
      const diffDays = Math.round((cursor.getTime() - startDt.getTime()) / 86_400_000)
      const diffMonths = (cursor.getUTCFullYear() - startDt.getUTCFullYear()) * 12 + (cursor.getUTCMonth() - startDt.getUTCMonth())
      if (pattern === 'daily' && diffDays % safeInterval !== 0) continue
      if (pattern === 'weekly' && (!weekdays.includes(cursor.getUTCDay()) || Math.floor(diffDays / 7) % safeInterval !== 0)) continue
      if (pattern === 'monthly' && (diffMonths % safeInterval !== 0 || cursor.getUTCDate() !== startDt.getUTCDate())) continue

      const conflict = existingShifts.some(
        s =>
          !s.deleted_at &&
          s.date === d &&
          s.brand_id === brandId &&
          s.platform_id === platformId &&
          s.start_time.slice(0, 5) === startTime,
      )
      rows.push({
        date: d,
        ok: !conflict,
        reason: conflict ? (language === 'vi' ? 'Trùng ca hiện có' : 'Duplicate shift') : undefined,
      })
    }
    return rows
  }, [brandId, countLimit, endTime, endType, existingShifts, fromDate, interval, language, pattern, platformId, startTime, toDate, weekdays])

  const validRows = previewRows.filter(r => r.ok)

  const handleCommit = async () => {
    if (validRows.length === 0 || busy) return
    setBusy(true)
    let created = 0
    let failed = 0
    const brandName = brands.find(b => b.id === brandId)?.name || ''
    const platformName = platforms.find(p => p.id === platformId)?.name || ''
    for (const row of validRows) {
      const timing = shiftDateTimeFields(row.date, startTime, endTime)
      if (!timing) {
        failed++
        continue
      }
      try {
        await shiftService.create({
          date: row.date,
          start_time: startTime,
          end_time: endTime,
          timezone: 'Asia/Ho_Chi_Minh',
          ...timing,
          brand_id: brandId,
          platform_id: platformId,
          campaign_id: campaignId || undefined,
          title: title.trim() || `${brandName} · ${platformName}`,
          studio: studio.trim() || undefined,
          required_host_count: reqHost,
          required_support_count: reqSupport,
          required_technical_count: reqTech,
          product_notes: notes.trim() || undefined,
          status: 'scheduled',
        })
        created++
      } catch {
        failed++
      }
    }
    setBusy(false)
    if (created > 0) await onSuccess()
    toast({
      title: created > 0 ? (language === 'vi' ? 'Đã tạo ca lặp' : 'Recurring shifts created') : 'Error',
      description: `${created}/${validRows.length} ${language === 'vi' ? 'ca đã tạo' : 'shifts created'}${failed ? ` (${failed} lỗi)` : ''}`,
      variant: failed > 0 ? 'default' : 'success',
    })
    if (created > 0) onOpenChange(false)
  }

  return (
    <V40Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="working"
      testId="repeat-shift-dialog"
      title={language === 'vi' ? 'Tạo ca lặp' : 'Create recurring shifts'}
      subtitle={language === 'vi' ? 'Tạo nhiều ca từ một cấu hình, kiểm tra trùng trước khi lưu' : 'Generate multiple shifts with conflict check'}
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            {language === 'vi' ? 'Hủy' : 'Cancel'}
          </button>
          {step === 'preview' ? (
            <>
              <button type="button" className="btn" onClick={() => setStep('form')}>
                {language === 'vi' ? 'Quay lại' : 'Back'}
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={busy || validRows.length === 0}
                onClick={() => void handleCommit()}
              >
                {busy ? '...' : `${language === 'vi' ? 'Tạo' : 'Create'} ${validRows.length} ${language === 'vi' ? 'ca' : 'shifts'}`}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={!brandId || !platformId || startTime === endTime || !fromDate}
              onClick={() => setStep('preview')}
            >
              {language === 'vi' ? 'Xem trước ca lặp' : 'Preview recurring shifts'}
            </button>
          )}
        </>
      }
    >
      {step === 'form' ? (
        <div className="form-grid">
          <label className="field">
            {language === 'vi' ? 'Tên ca' : 'Shift title'}
            <input type="text" value={title} onChange={e => setTitle(e.target.value)} placeholder="Tự động theo Brand · Platform nếu để trống" />
          </label>
          <label className="field">
            {language === 'vi' ? 'Thương hiệu' : 'Brand'}
            <select value={brandId} onChange={e => setBrandId(e.target.value)}>
              {brands.map(b => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            {language === 'vi' ? 'Nền tảng' : 'Platform'}
            <select value={platformId} onChange={e => setPlatformId(e.target.value)}>
              {platforms.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Studio
            <input type="text" value={studio} onChange={e => setStudio(e.target.value)} />
          </label>
          <label className="field">
            {language === 'vi' ? 'Từ ngày' : 'From date'}
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} />
          </label>
          <label className="field">
            {language === 'vi' ? 'Đến ngày' : 'To date'}
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} disabled={endType !== 'date'} />
          </label>
          <label className="field">
            {language === 'vi' ? 'Kết thúc lặp' : 'End mode'}
            <select value={endType} onChange={e => setEndType(e.target.value as 'date' | 'count')}>
              <option value="date">{language === 'vi' ? 'Đến ngày' : 'Until date'}</option>
              <option value="count">{language === 'vi' ? 'Theo số ca' : 'By count'}</option>
            </select>
          </label>
          <label className="field">
            {language === 'vi' ? 'Số ca tối đa (tối đa 60)' : 'Max count'}
            <input type="number" min={1} max={60} value={countLimit} onChange={e => setCountLimit(Number(e.target.value))} />
          </label>
          <label className="field">
            {language === 'vi' ? 'Tần suất' : 'Pattern'}
            <select value={pattern} onChange={e => setPattern(e.target.value as 'daily' | 'weekly' | 'monthly')}>
              <option value="daily">{language === 'vi' ? 'Mỗi ngày' : 'Daily'}</option>
              <option value="weekly">{language === 'vi' ? 'Theo thứ trong tuần' : 'Weekly'}</option>
              <option value="monthly">{language === 'vi' ? 'Hàng tháng' : 'Monthly'}</option>
            </select>
          </label>
          <label className="field">
            {language === 'vi' ? 'Khoảng lặp' : 'Interval'}
            <input type="number" min={1} max={30} value={interval} onChange={e => setInterval(Number(e.target.value))} />
          </label>
          <label className="field">
            {language === 'vi' ? 'Bắt đầu' : 'Start time'}
            <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} />
          </label>
          <label className="field">
            {language === 'vi' ? 'Kết thúc' : 'End time'}
            <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)} />
          </label>
          {pattern === 'weekly' && (
            <div className="full">
              <div className="field">
                <span>{language === 'vi' ? 'Thứ áp dụng' : 'Weekdays'}</span>
              </div>
              <div className="repeat-days">
                {[[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [0, 'CN']].map(([dayNum, label]) => (
                  <label key={String(dayNum)}>
                    <input
                      type="checkbox"
                      checked={weekdays.includes(Number(dayNum))}
                      onChange={e => {
                        const d = Number(dayNum)
                        setWeekdays(prev => (e.target.checked ? [...prev, d] : prev.filter(x => x !== d)))
                      }}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          )}
          <label className="field">
            {language === 'vi' ? 'Chiến dịch' : 'Campaign'}
            <select value={campaignId} onChange={e => setCampaignId(e.target.value)}>
              <option value="">{language === 'vi' ? '— Không —' : '— None —'}</option>
              {campaigns.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <div className="full form-grid">
            <label className="field">
              Host
              <input type="number" min={0} max={20} value={reqHost} onChange={e => setReqHost(Number(e.target.value))} />
            </label>
            <label className="field">
              Support
              <input type="number" min={0} max={20} value={reqSupport} onChange={e => setReqSupport(Number(e.target.value))} />
            </label>
            <label className="field">
              Technical
              <input type="number" min={0} max={20} value={reqTech} onChange={e => setReqTech(Number(e.target.value))} />
            </label>
          </div>
          <label className="field full">
            {language === 'vi' ? 'Ghi chú' : 'Notes'}
            <textarea value={notes} onChange={e => setNotes(e.target.value)} />
          </label>
        </div>
      ) : (
        <div className="tablebox">
          <table className="data">
            <thead>
              <tr>
                <th>{language === 'vi' ? 'Ngày' : 'Date'}</th>
                <th>{language === 'vi' ? 'Giờ' : 'Time'}</th>
                <th>{language === 'vi' ? 'Kết quả' : 'Check'}</th>
              </tr>
            </thead>
            <tbody>
              {previewRows.map(row => (
                <tr key={row.date}>
                  <td>{formatDateVn(row.date)}</td>
                  <td>{startTime} – {endTime}</td>
                  <td>
                    <span className={`badge ${row.ok ? 'done' : 'short'}`}>
                      {row.ok ? (language === 'vi' ? 'Hợp lệ' : 'Valid') : row.reason}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </V40Dialog>
  )
}

export function V40BulkApprovalDialog({
  open,
  onOpenChange,
  registrations,
  shifts,
  users,
  currentUser,
  onChanged,
  onOpenShift,
  language,
  t,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  registrations: ShiftRegistration[]
  shifts: Shift[]
  users: User[]
  currentUser: User
  onChanged: () => Promise<void> | void
  onOpenShift?: (shift: Shift) => void
  language: 'vi' | 'en'
  t: (key: string, vars?: Record<string, string | number>) => string
}) {
  const { toast } = useToast()
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set())
  const [dateFilter, setDateFilter] = React.useState('')
  const [roleFilter, setRoleFilter] = React.useState<string[]>([])
  const [shiftFilter, setShiftFilter] = React.useState<string[]>([])
  const [showFilters, setShowFilters] = React.useState(false)
  const [busyAction, setBusyAction] = React.useState<ShiftRegistrationReviewAction | null>(null)
  const [busyRegistrationId, setBusyRegistrationId] = React.useState<string | null>(null)
  const [results, setResults] = React.useState<Map<string, ShiftRegistrationReviewResult>>(new Map())

  const rows = React.useMemo(
    () => buildPendingStaffingReviewRows(registrations, shifts, users),
    [registrations, shifts, users],
  )
  const filteredRows = React.useMemo(
    () => filterStaffingReviewRows(rows, { date: dateFilter, role: roleFilter, shiftId: shiftFilter }),
    [dateFilter, roleFilter, rows, shiftFilter],
  )
  const filteredIds = React.useMemo(() => filteredRows.map(r => r.registration.id), [filteredRows])
  const actionableIds = React.useMemo(() => new Set(rows.map(r => r.registration.id)), [rows])
  const selectedActionableIds = [...selectedIds].filter(id => actionableIds.has(id))
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every(id => selectedIds.has(id))

  const toggleAllFiltered = () => {
    setSelectedIds(current => toggleStaffingReviewSelection(current, filteredIds, !allFilteredSelected))
  }

  const reviewOne = async (registration: ShiftRegistration, action: ShiftRegistrationReviewAction) => {
    if (busyAction || busyRegistrationId) return
    if (!hasPermission(currentUser, 'shifts.approve_registration')) {
      toast({ title: t('error'), description: t('permissionDenied'), variant: 'destructive' })
      return
    }
    setBusyRegistrationId(registration.id)
    try {
      const reviewed =
        action === 'approve'
          ? await shiftRegistrationService.approve(registration.id, currentUser.id, undefined, registration.version)
          : await shiftRegistrationService.reject(registration.id, currentUser.id, undefined, registration.version)
      setResults(current => new Map(current).set(registration.id, { registration_id: registration.id, action, success: true, registration: reviewed }))
      setSelectedIds(current => {
        const next = new Set(current)
        next.delete(registration.id)
        return next
      })
      await onChanged()
    } catch (error) {
      setResults(current =>
        new Map(current).set(registration.id, {
          registration_id: registration.id,
          action,
          success: false,
          error_message: error instanceof Error ? error.message : t('validationError'),
        }),
      )
      toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
    } finally {
      setBusyRegistrationId(null)
    }
  }

  const reviewSelected = async (action: ShiftRegistrationReviewAction) => {
    if (busyAction || selectedActionableIds.length === 0) return
    if (!hasPermission(currentUser, 'shifts.approve_registration')) {
      toast({ title: t('error'), description: t('permissionDenied'), variant: 'destructive' })
      return
    }
    setBusyAction(action)
    try {
      const reviewResults = await shiftRegistrationService.bulkReview(
        selectedActionableIds,
        action,
        currentUser.id,
        undefined,
        Object.fromEntries(
          selectedActionableIds.map(id => [id, registrations.find(r => r.id === id)?.version ?? 1]),
        ),
      )
      setResults(new Map(reviewResults.map(r => [r.registration_id, r])))
      const succeeded = reviewResults.filter(r => r.success).length
      const failed = reviewResults.length - succeeded
      setSelectedIds(current => {
        const next = new Set(current)
        reviewResults.filter(r => r.success).forEach(r => next.delete(r.registration_id))
        return next
      })
      if (succeeded > 0) await onChanged()
      toast({
        title: failed === 0 ? t('success') : t('bulkStaffingPartialResult'),
        description: t('bulkStaffingResultSummary', { succeeded, failed }),
        variant: failed > 0 ? 'destructive' : 'success',
      })
    } catch (error) {
      toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <V40Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="working"
      testId="bulk-staffing-approval-dialog"
      title={t('bulkStaffingApproval')}
      subtitle={t('bulkStaffingApprovalDescription')}
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            {t('close')}
          </button>
          <button
            type="button"
            className="btn danger-button"
            data-testid="bulk-reject-selected"
            disabled={busyAction !== null || selectedActionableIds.length === 0}
            onClick={() => void reviewSelected('reject')}
          >
            {t('reject')} ({selectedActionableIds.length})
          </button>
          <button
            type="button"
            className="btn primary"
            data-testid="bulk-approve-selected"
            disabled={busyAction !== null || selectedActionableIds.length === 0}
            onClick={() => void reviewSelected('approve')}
          >
            {t('approve')} ({selectedActionableIds.length})
          </button>
        </>
      }
    >
      <div className="row wrap inline">
        <button
          type="button"
          className="btn small"
          data-testid="bulk-staffing-filter-toggle"
          aria-expanded={showFilters}
          onClick={() => setShowFilters(v => !v)}
        >
          {t('filters')}
        </button>
        <button type="button" className="btn small" onClick={toggleAllFiltered}>
          {allFilteredSelected ? t('deselectAll') : t('selectAll')}
        </button>
      </div>

      {showFilters && (
        <div id="bulk-staffing-filter-panel" className="form-grid">
          <label className="field" data-testid="bulk-staffing-date-filter">
            {t('date')}
            <input type="date" value={dateFilter} onChange={e => setDateFilter(e.target.value)} />
          </label>
          <V40MultiSelect
            label={t('role')}
            value={roleFilter}
            onChange={setRoleFilter}
            options={[
              { value: 'host', label: t('host') },
              { value: 'support', label: t('support') },
              { value: 'technical', label: t('technical') },
            ]}
            testId="bulk-staffing-role-filter"
          />
          <V40MultiSelect
            label={t('shiftDetail')}
            value={shiftFilter}
            onChange={setShiftFilter}
            options={shifts.map(s => ({ value: s.id, label: s.title || `${s.date} ${s.start_time}` }))}
            testId="bulk-staffing-shift-filter"
          />
        </div>
      )}

      {filteredRows.length === 0 ? (
        <V40Empty title={language === 'vi' ? 'Không có đăng ký chờ duyệt' : 'No pending registrations'} />
      ) : (
        <div className="tablebox">
          <table className="data">
            <thead>
              <tr>
                <th>{language === 'vi' ? 'Chọn' : 'Sel'}</th>
                <th>{t('staff')}</th>
                <th>{t('role')}</th>
                <th>{t('shiftDetail')}</th>
                <th>{t('status')}</th>
                <th>{t('actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map(({ registration, shift, user }) => {
                const outcome = results.get(registration.id)
                return (
                  <tr key={registration.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(registration.id)}
                        onChange={() =>
                          setSelectedIds(cur => toggleStaffingReviewSelection(cur, [registration.id], !cur.has(registration.id)))
                        }
                      />
                    </td>
                    <td>{user?.full_name || registration.user_id}</td>
                    <td><span className="badge">{t(registration.operational_role)}</span></td>
                    <td>
                      <button type="button" className="name" onClick={() => onOpenShift?.(shift)}>
                        {shift.title || shift.id}
                      </button>
                      <div className="subtle">{shift.date} · {formatShiftTimeRange(shift)}</div>
                    </td>
                    <td>
                      {outcome ? (
                        <span className={`badge ${outcome.success ? 'done' : 'error'}`}>
                          {outcome.success ? t('success') : outcome.error_message}
                        </span>
                      ) : (
                        <span className="badge pending">{t('pending')}</span>
                      )}
                    </td>
                    <td>
                      <div className="row">
                        <button
                          type="button"
                          className="btn primary small"
                          disabled={busyRegistrationId === registration.id}
                          onClick={() => void reviewOne(registration, 'approve')}
                        >
                          {t('approve')}
                        </button>
                        <button
                          type="button"
                          className="btn small danger-button"
                          disabled={busyRegistrationId === registration.id}
                          onClick={() => void reviewOne(registration, 'reject')}
                        >
                          {t('reject')}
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
    </V40Dialog>
  )
}

export function V40BulkAssignDialog({
  open,
  onOpenChange,
  selectedShiftIds,
  shifts,
  users,
  currentUser,
  language,
  t,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  selectedShiftIds: string[]
  shifts: Shift[]
  users: User[]
  currentUser: User
  language: 'vi' | 'en'
  t: (key: string, vars?: Record<string, string | number>) => string
  onSuccess: (assignedIds: string[]) => void
}) {
  const { toast } = useToast()
  const [selectedUserId, setSelectedUserId] = React.useState('')
  const [selectedRole, setSelectedRole] = React.useState<OperationalRole>('host')
  const [candidateSearch, setCandidateSearch] = React.useState('')
  const [candidateResolution, setCandidateResolution] = React.useState<{
    requestKey: string
    candidates: Array<{ id: string; full_name: string }>
    failed: boolean
  } | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [progress, setProgress] = React.useState<{ current: number; total: number } | null>(null)

  const supabaseMode = getAuthMode() === 'supabase'
  const selectedShiftKey = React.useMemo(() => JSON.stringify([...new Set(selectedShiftIds)].sort()), [selectedShiftIds])
  const candidateRequestKey = JSON.stringify({ open, selectedShiftKey, selectedRole, candidateSearch })

  React.useEffect(() => {
    if (!open || !supabaseMode) return
    let cancelled = false
    const shiftIds = JSON.parse(selectedShiftKey) as string[]
    void readBulkStaffingCandidates({ shiftIds, role: selectedRole, search: candidateSearch })
      .then(candidates => {
        if (!cancelled) {
          setCandidateResolution({
            requestKey: candidateRequestKey,
            candidates: candidates.map(c => ({ id: c.user_id, full_name: c.full_name })),
            failed: false,
          })
        }
      })
      .catch(() => {
        if (!cancelled) setCandidateResolution({ requestKey: candidateRequestKey, candidates: [], failed: true })
      })
    return () => {
      cancelled = true
    }
  }, [candidateRequestKey, candidateSearch, open, selectedRole, selectedShiftKey, supabaseMode])

  const hasCurrentResolution = candidateResolution?.requestKey === candidateRequestKey
  const eligibleUsers = React.useMemo(() => {
    if (supabaseMode) return hasCurrentResolution ? candidateResolution.candidates : []
    const q = candidateSearch.trim().toLocaleLowerCase()
    return users
      .filter(
        u =>
          u.status === 'active' &&
          (!u.account_status || u.account_status === 'active') &&
          (!q || u.full_name.toLocaleLowerCase().includes(q)) &&
          (!u.operational_roles || u.operational_roles.includes(selectedRole)),
      )
      .map(u => ({ id: u.id, full_name: u.full_name }))
  }, [candidateResolution, candidateSearch, hasCurrentResolution, selectedRole, supabaseMode, users])

  const handleAssign = async () => {
    if (!selectedUserId || selectedShiftIds.length === 0) return
    setBusy(true)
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
      } catch (err) {
        failed.push({ shiftId, error: err instanceof Error ? err.message : 'Assignment failed' })
      }
    }
    setBusy(false)
    if (failed.length === 0) {
      toast({
        title: language === 'vi' ? 'Phân bổ nhân sự thành công' : 'Staffing assigned',
        description: `${succeeded.length} ca đã phân bổ`,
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
      toast({ title: t('error'), description: failed[0]?.error || 'Failed', variant: 'destructive' })
    }
  }

  return (
    <V40Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="modal"
      testId="bulk-staffing-assign-dialog"
      title={language === 'vi' ? 'Phân bổ nhân sự hàng loạt' : 'Bulk Staffing Assignment'}
      subtitle={`${selectedShiftIds.length} ${language === 'vi' ? 'ca đã chọn' : 'selected shifts'}`}
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || !selectedUserId || selectedShiftIds.length === 0}
            onClick={() => void handleAssign()}
          >
            {busy && progress ? `${progress.current}/${progress.total}...` : language === 'vi' ? 'Xác nhận phân bổ' : 'Assign'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label className="field">
          {t('role')}
          <select value={selectedRole} onChange={e => setSelectedRole(e.target.value as OperationalRole)}>
            <option value="host">{t('host')}</option>
            <option value="support">{t('support')}</option>
            <option value="technical">{t('technical')}</option>
          </select>
        </label>
        <label className="field">
          {language === 'vi' ? 'Tìm nhân sự' : 'Search staff'}
          <input type="text" value={candidateSearch} onChange={e => setCandidateSearch(e.target.value)} placeholder="Tên nhân sự..." />
        </label>
        <label className="field full">
          {t('staff')}
          <select value={selectedUserId} onChange={e => setSelectedUserId(e.target.value)}>
            <option value="">{language === 'vi' ? 'Chọn nhân sự...' : 'Select staff...'}</option>
            {eligibleUsers.map(u => (
              <option key={u.id} value={u.id}>{u.full_name}</option>
            ))}
          </select>
        </label>
      </div>
    </V40Dialog>
  )
}

export function V40BulkDeleteDialog({
  open,
  onOpenChange,
  selectedShifts,
  brands,
  currentUser,
  language,
  t,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  selectedShifts: Shift[]
  brands: Brand[]
  currentUser: User
  language: 'vi' | 'en'
  t: (key: string, vars?: Record<string, string | number>) => string
  onSuccess: (deletedIds: string[]) => void
}) {
  const { toast } = useToast()
  const [reason, setReason] = React.useState('')
  const [busy, setBusy] = React.useState(false)

  const handleConfirm = async () => {
    if (selectedShifts.length === 0) return
    setBusy(true)
    try {
      const res = await shiftService.bulkRemove(
        selectedShifts.map(s => s.id),
        currentUser.id,
        reason.trim() || t('bulkDeleteDefaultReason'),
      )
      const deletedIds = res.outcomes.filter(o => o.success).map(o => o.shift_id)
      if (res.failed === 0) {
        toast({ title: t('shiftDeleted'), description: t('bulkDeleteSuccess', { count: res.succeeded }), variant: 'success' })
        onSuccess(deletedIds)
        onOpenChange(false)
      } else {
        toast({
          title: res.succeeded > 0 ? t('bulkStaffingPartialResult') : t('error'),
          description: t('bulkDeletePartial', { succeeded: res.succeeded, failed: res.failed }),
          variant: res.succeeded > 0 ? 'default' : 'destructive',
        })
        if (deletedIds.length > 0) onSuccess(deletedIds)
      }
    } catch (err) {
      toast({ title: t('error'), description: err instanceof Error ? err.message : 'Unable to delete', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <V40Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="working"
      testId="bulk-delete-shifts-dialog"
      title={t('bulkDeleteShiftsTitle')}
      subtitle={t('bulkDeleteShiftsConfirm', { count: selectedShifts.length })}
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </button>
          <button
            type="button"
            className="btn danger-button"
            disabled={busy || selectedShifts.length === 0}
            onClick={() => void handleConfirm()}
          >
            {busy ? '...' : `${language === 'vi' ? 'Xác nhận xóa' : 'Confirm delete'} (${selectedShifts.length})`}
          </button>
        </>
      }
    >
      <V40Notice tone="warning">{t('bulkDeleteShiftsConfirm', { count: selectedShifts.length })}</V40Notice>
      <label className="field">
        {t('reason')}
        <input type="text" value={reason} onChange={e => setReason(e.target.value)} placeholder={t('bulkDeleteDefaultReason')} />
      </label>
      <div className="tablebox">
        <table className="data">
          <thead>
            <tr>
              <th>{t('date')}</th>
              <th>{t('shiftDetail')}</th>
              <th>{t('brand')}</th>
            </tr>
          </thead>
          <tbody>
            {selectedShifts.map(s => (
              <tr key={s.id}>
                <td>{formatDateVn(s.date)}</td>
                <td>{s.title || s.id}</td>
                <td>{brands.find(b => b.id === s.brand_id)?.name || s.brand_id}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </V40Dialog>
  )
}

export function V40ExportDialog({
  open,
  onOpenChange,
  shiftId,
  selectedIds = [],
  filters = {},
  listScope = 'all',
  currentUser,
  language,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  shiftId?: string
  selectedIds?: string[]
  filters?: ListFilters
  listScope?: 'all' | 'open' | 'mine'
  currentUser: User | null
  language: 'vi' | 'en'
}) {
  const [scope, setScope] = React.useState<'one' | 'selected' | 'filtered'>(
    shiftId ? 'one' : selectedIds.length > 0 ? 'selected' : 'filtered',
  )
  const [mode, setMode] = React.useState<'all' | 'select'>('all')
  const [formatType, setFormatType] = React.useState<'xlsx' | 'csv'>('xlsx')
  const [selected, setSelected] = React.useState<string[]>([
    'schedule.Shift ID',
    'schedule.Date',
    'schedule.Start Time',
    'schedule.End Time',
    'schedule.Brand',
  ])
  const [includeSupplemental, setIncludeSupplemental] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [exported, setExported] = React.useState<number | null>(null)

  const fields = authorizedExportFields(resolveSystemPermission(currentUser)).filter(
    f => formatType !== 'csv' || f.group === 'schedule',
  )
  const canExportSupplemental = fields.some(f => f.permission === 'shifts.export')
  const availableSelected = selected.filter(id => fields.some(f => f.id === id))

  const submit = async () => {
    if (busy || !currentUser) return
    setBusy(true)
    setError(null)
    setExported(null)
    try {
      const response = await fetch('/api/operations/calendar-export', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope,
          filters,
          format: formatType,
          listScope,
          ...(scope === 'one' ? { shiftIds: [shiftId] } : scope === 'selected' ? { shiftIds: selectedIds } : {}),
          ...(mode === 'select'
            ? { fields: [...availableSelected, ...(includeSupplemental ? [SUPPLEMENTAL_EXPORT_ALL_ID] : [])] }
            : formatType === 'csv'
              ? { fields: [...fields.map(f => f.id), ...(canExportSupplemental ? [SUPPLEMENTAL_EXPORT_ALL_ID] : [])] }
              : {}),
        }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.error?.code ?? 'EXPORT_FAILED')
      }
      const count = Number(response.headers.get('X-Export-Record-Count'))
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `calendar.${formatType}`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setExported(Number.isFinite(count) ? count : null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'EXPORT_FAILED')
    } finally {
      setBusy(false)
    }
  }

  return (
    <V40Dialog
      open={open}
      onOpenChange={onOpenChange}
      variant="working"
      testId="v40-calendar-export-dialog"
      title={language === 'vi' ? 'Xuất lịch ca' : 'Export schedule'}
      subtitle={language === 'vi' ? 'Chọn phạm vi, định dạng XLSX/CSV và cột được phép xuất.' : 'Select scope, format and authorized columns.'}
      footer={
        <>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>
            {language === 'vi' ? 'Đóng' : 'Close'}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || !fields.length || !currentUser || (mode === 'select' && !availableSelected.length && !includeSupplemental)}
            onClick={() => void submit()}
          >
            <V40IconDownload />
            {busy ? (language === 'vi' ? 'Đang xuất…' : 'Exporting…') : language === 'vi' ? 'Xuất file' : 'Export'}
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label className="field">
          {language === 'vi' ? 'Phạm vi' : 'Scope'}
          <select aria-label="Phạm vi xuất" value={scope} disabled={busy} onChange={e => setScope(e.target.value as typeof scope)}>
            <option value="one" disabled={!shiftId}>{language === 'vi' ? 'Một ca' : 'Single shift'}</option>
            <option value="selected" disabled={!selectedIds.length}>
              {language === 'vi' ? `Các ca đã chọn (${selectedIds.length})` : `Selected (${selectedIds.length})`}
            </option>
            <option value="filtered">{language === 'vi' ? 'Tất cả ca khớp bộ lọc' : 'All filtered shifts'}</option>
          </select>
        </label>
        <label className="field">
          {language === 'vi' ? 'Cột' : 'Columns'}
          <select aria-label="Chế độ xuất" value={mode} disabled={busy} onChange={e => setMode(e.target.value as typeof mode)}>
            <option value="all">{language === 'vi' ? 'Tất cả cột được phép' : 'Export All Authorized Fields'}</option>
            <option value="select">{language === 'vi' ? 'Chọn cột' : 'Select Fields'}</option>
          </select>
        </label>
        <label className="field">
          {language === 'vi' ? 'Định dạng' : 'Format'}
          <select aria-label="Định dạng xuất" value={formatType} disabled={busy} onChange={e => setFormatType(e.target.value as 'xlsx' | 'csv')}>
            <option value="xlsx">XLSX</option>
            <option value="csv">CSV</option>
          </select>
        </label>
      </div>

      {mode === 'select' && (
        <div className="stack">
          {canExportSupplemental && (
            <label className="row" style={{ fontSize: 13 }}>
              <input
                type="checkbox"
                checked={includeSupplemental}
                disabled={busy}
                onChange={e => setIncludeSupplemental(e.target.checked)}
              />
              {language === 'vi' ? 'Bao gồm các trường bổ sung từ file import' : 'Include supplemental imported fields'}
            </label>
          )}
          <div className="form-grid">
            {(['schedule', 'registrations'] as const).map(group => {
              const choices = fields.filter(f => f.group === group)
              if (!choices.length) return null
              return (
                <fieldset key={group} className="multi-field">
                  <legend>{group === 'schedule' ? (language === 'vi' ? 'Lịch ca' : 'Schedule') : language === 'vi' ? 'Đăng ký' : 'Registrations'}</legend>
                  <div className="multi-options">
                    {choices.map(field => (
                      <label key={field.id}>
                        <input
                          type="checkbox"
                          checked={selected.includes(field.id)}
                          disabled={busy}
                          onChange={e =>
                            setSelected(cur => (e.target.checked ? [...cur, field.id] : cur.filter(id => id !== field.id)))
                          }
                        />
                        {field.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )
            })}
          </div>
        </div>
      )}

      {error && <V40Notice tone="warning">{error}</V40Notice>}
      {exported !== null && (
        <V40Notice>
          {language === 'vi' ? `Đã xuất và xác minh ${exported} ca.` : `Exported and verified ${exported} shifts.`}
        </V40Notice>
      )}
    </V40Dialog>
  )
}
