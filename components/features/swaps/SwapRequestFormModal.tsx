'use client'

import { useId } from 'react'
import type { Brand, Platform, Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { formatSegmentCode, formatSegmentTimeRange } from '@/lib/utils/swapUi'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { useSwapRequestForm, type ConflictVerificationStatus } from '@/lib/swaps/useSwapRequestForm'
import { SwapDialog, SwapPager, type SwapCopy } from './SwapPrimitives'

type FormState = ReturnType<typeof useSwapRequestForm>
type FormProps = {
  open: boolean; onOpenChange: (open: boolean) => void; brands: Brand[]; platforms: Platform[]; onSuccess: () => void
}

export function SwapRequestFormModal(props: FormProps) {
  const { currentUser } = useCurrentUser()
  if (!props.open || !currentUser) return null
  return <SwapRequestForm {...props} key={currentUser.id} currentUser={currentUser} />
}

export function SwapRequestForm({ open, onOpenChange, brands, platforms, onSuccess, currentUser, fixedSource, providedTargets }: FormProps & {
  currentUser: User; fixedSource?: { shift: Shift; registration: ShiftRegistration }; providedTargets?: Shift[]
}) {
  const formId = useId()
  const s = useSwapRequestForm({ open, currentUser, fixedSource, providedTargets, onSuccess })
  const { copy, t } = s
  const title = !s.selectedSource?copy('1. Chọn ca của tôi','1. Choose my shift'):copy('Tạo yêu cầu PASS / Đổi ca', 'Create PASS / exchange request')
  const minReason = fixedSource ? 1 : 10
  const verification = s.mode === 'replacement' ? s.replacementCheckStatus : s.exchangeCheckStatus
  const conflict = s.mode === 'replacement' ? s.conflict : s.exchangeConflict
  return <SwapDialog title={title} busy={s.busy} onClose={() => onOpenChange(false)}
    subtitle={copy('Chỉ chọn phân công chính thức còn đủ điều kiện gửi yêu cầu.', 'Choose the source assignment, recipient and reason.')}
    footer={<>
      <button className="swap-button" type="button" disabled={s.busy} onClick={() => onOpenChange(false)}>{copy('Đóng', 'Close')}</button>
      <button className="swap-button swap-primary" type="submit" form={formId} data-testid="submit-swap-request"
        disabled={s.busy || !s.validCandidate || !s.timingValidation?.allowed || s.reason.trim().length < minReason}>
        {s.busy ? copy('Đang gửi…', 'Submitting…') : copy('Gửi yêu cầu', 'Submit request')}
      </button>
    </>}>
    <form id={formId} className="swap-stack" onSubmit={s.submit}>
      <fieldset className="swap-form-section" disabled={s.busy}>
        <legend>{copy('1. Ca và phân công của tôi', '1. My shift and assignment')}</legend>
        <div className="swap-actions" role="group" aria-label={copy('Hình thức', 'Request type')}>
          <button type="button" className="swap-button" aria-pressed={s.mode === 'replacement'} onClick={() => s.changeMode('replacement')}>PASS</button>
          <button type="button" className="swap-button" aria-pressed={s.mode === 'exchange'} onClick={() => s.changeMode('exchange')}>{copy('Đổi ca', 'Exchange')}</button>
        </div>
        {!fixedSource && <SourcePicker state={s} brands={brands} platforms={platforms} />}
        {s.selectedSource && <>
          <div className="swap-notice"><strong>{s.selectedSource.title}</strong><ShiftCaption shift={s.selectedSource} copy={copy} /></div>
          {s.assigned.length === 1 && <p className="swap-secondary">{copy('Tự động chọn vai trò duy nhất', 'Auto-selected single role')}</p>}
          <div className="swap-pick-list" role="group" aria-label={copy('Vai trò và khung giờ', 'Role and segment')}>
            {s.assigned.map(registration => {
              const segment = s.sourceSegments.find(item => item.id === registration.staffing_segment_id)
              const range = formatSegmentTimeRange(segment?.start_at, segment?.end_at) || formatShiftTimeRange(s.selectedSource!)
              return <div className="swap-pick" key={registration.id}>
                <div><strong>{formatSegmentCode(segment?.segment_index)} · {t(registration.operational_role)}</strong><p className="swap-secondary">{range}</p></div>
                <button type="button" className="swap-button" data-testid={`source-segment-option-${registration.id}`}
                  aria-pressed={s.sourceRegistration?.id === registration.id} onClick={() => s.selectRegistration(registration)}>
                  {s.sourceRegistration?.id === registration.id ? copy('Đã chọn', 'Selected') : copy('Chọn khung', 'Select segment')}
                </button>
              </div>
            })}
          </div>
        </>}
        {fixedSource && !s.selectedSource && <p role="alert" className="swap-notice" data-tone="danger">{copy('Ca cần có lượt phân công chính thức để đổi.', 'This shift requires an official assignment before it can be exchanged.')}</p>}
        {s.timingValidation && !s.timingValidation.allowed && <p role="alert" className="swap-notice" data-tone="danger">
          {copy(s.timingValidation.messageVi ?? '', s.timingValidation.messageEn ?? '')}
          {s.timingValidation.isEmergencyBackupEligible && <> <a href="/staffing">{copy('Mở Điều phối ca để yêu cầu thay người khẩn cấp', 'Open Staffing to request an emergency replacement')}</a></>}
        </p>}
      </fieldset>

      {s.sourceRegistration && s.timingValidation?.allowed && <fieldset className="swap-form-section" disabled={s.busy}>
        <legend>{s.mode === 'replacement' ? copy('2. Người nhận PASS', '2. PASS recipient') : copy('2. Ca và phân công đối ứng', '2. Counterpart shift and assignment')}</legend>
        {s.mode === 'replacement' ? <RecipientPicker state={s} /> : <TargetPicker state={s} />}
        <Verification status={verification} message={conflict?.reason ?? conflict?.error} copy={copy} retry={s.retryVerification} />
        {s.validCandidate && s.selectedSource && s.sourceRegistration && <AssignmentPreview state={s} actor={currentUser} />}
      </fieldset>}
      <fieldset className="swap-form-section" disabled={s.busy}>
        <legend>{copy('3. Lý do yêu cầu', '3. Request reason')}</legend>
        <label className="swap-field">{copy('Lý do', 'Reason')}
          <textarea value={s.reason} onChange={event => s.setReason(event.target.value)} rows={3} required minLength={minReason} maxLength={500}
            placeholder={copy(`Ít nhất ${minReason} ký tự`, `At least ${minReason} characters`)} />
        </label>
        <p className="swap-secondary">{s.reason.trim().length} / 500</p>
      </fieldset>
    </form>
  </SwapDialog>
}

function ShiftCaption({ shift, copy }: { shift: Shift; copy: SwapCopy }) {
  return <span className="swap-secondary">{shift.date} · {formatShiftTimeRange(shift)} {shift.timezone || 'ICT'}{shift.crosses_midnight && ` · ${copy('Qua đêm', 'Overnight')}`}{shift.studio && ` · ${shift.studio}`}</span>
}

function SourcePicker({ state: s, brands, platforms }: { state: FormState; brands: Brand[]; platforms: Platform[] }) {
  const { copy } = s
  const change = (setter: (value: string) => void, value: string) => { setter(value); s.setSourcePage(1); s.clearSource() }
  const search = () => change(s.setSourceSearch, s.sourceSearchDraft.trim())
  return <>
    <div className="swap-actions">
      {[7, 14, 30, null].map(days => <button key={days ?? 0} type="button" className="swap-button" onClick={() => s.setPresetDays(days)}>
        {days ? `${days} ${copy('ngày', 'days')}` : copy('Tất cả', 'All upcoming')}
      </button>)}
      <button type="button" className="swap-button" onClick={s.resetFilters}>{copy('Đặt lại', 'Reset')}</button>
    </div>
    <div className="swap-advanced">
      <label className="swap-field">{copy('Từ ngày', 'From date')}<input type="date" value={s.from} onChange={event => change(s.setFrom, event.target.value)} /></label>
      <label className="swap-field">{copy('Đến ngày', 'To date')}<input type="date" min={s.from} value={s.to} onChange={event => change(s.setTo, event.target.value)} /></label>
      <label className="swap-field">{copy('Thương hiệu', 'Brand')}<select value={s.brandId} onChange={event => change(s.setBrandId, event.target.value)}><option value="">{s.t('all')}</option>{brands.map(brand => <option key={brand.id} value={brand.id}>{brand.name}</option>)}</select></label>
      <label className="swap-field">{copy('Nền tảng', 'Platform')}<select value={s.platformId} onChange={event => change(s.setPlatformId, event.target.value)}><option value="">{s.t('all')}</option>{platforms.map(platform => <option key={platform.id} value={platform.id}>{platform.name}</option>)}</select></label>
    </div>
    <div className="swap-actions">
      <label className="swap-search"><input type="search" data-testid="swap-source-shift-search"
        aria-label={copy('Tìm ca', 'Search shifts')} placeholder={copy('Tìm ca, thương hiệu, nền tảng hoặc studio', 'Search for shift, brand, platform or studio')}
        value={s.sourceSearchDraft} onChange={event => s.setSourceSearchDraft(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); search() } }} /></label>
      <button type="button" className="swap-button" onClick={search}>{s.t('search')}</button>
    </div>
    {!s.from || s.to && s.to < s.from ? <p role="alert" className="swap-notice" data-tone="danger">{copy('Kiểm tra ngày bắt đầu và ngày kết thúc.', 'Check the start and end dates.')}</p>
      : !s.source ? <p role="status">{s.t('loading')}</p>
        : s.source.error ? <div role="alert" className="swap-notice swap-actions" data-tone="danger">{s.source.error}<button type="button" className="swap-button" onClick={() => s.setSourceRevision(value => value + 1)}>{copy('Thử lại', 'Retry')}</button></div>
          : !s.sourceRows.length ? <div className="swap-empty"><p>{copy('Không có ca được phân công phù hợp với bộ lọc.', 'No matching assigned shifts in this date range.')}</p>
              <p>{copy('Ca cần có phân công chính thức do quản lý duyệt hoặc gán. Mở Điều phối ca để kiểm tra phân công.',
                'An approved registration or a manager assignment is required. Open Staffing to check the assignment.')}</p><a href="/staffing">{copy('Mở Điều phối ca', 'Open Staffing')}</a></div>
            : <div className="swap-pick-list" role="group" aria-label={copy('Chọn ca được phân công', 'Choose assigned shift')}>
              {s.sourceRows.map(shift => <div key={shift.id} className="swap-pick" data-shift-id={shift.id}>
                <div><strong>{shift.title}</strong><ShiftCaption shift={shift} copy={copy} /><p className="swap-secondary">
                  {[brands.find(item => item.id === shift.brand_id)?.name, platforms.find(item => item.id === shift.platform_id)?.name, s.t(shift.status), ...s.source?.registrations.filter(reg => reg.shift_id === shift.id && reg.user_id === s.owner).map(reg => s.t(reg.operational_role)) ?? []].filter(Boolean).join(' · ')}
                </p></div>
                <button type="button" className="swap-button" aria-pressed={s.selectedSource?.id === shift.id} aria-label={`${copy('Chọn ca', 'Choose shift')} · ${shift.title}`} onClick={() => s.selectSourceShift(shift.id)}>
                  {s.selectedSource?.id === shift.id ? copy('Đã chọn', 'Selected') : copy('Chọn ca', 'Choose shift')}
                </button>
              </div>)}
            </div>}
    {s.source && s.source.total > s.pageSize && <SwapPager copy={copy} page={s.source.page} pageSize={s.pageSize} total={s.source.total}
      onPage={page => { s.setSourcePage(page); s.clearSource() }} />}
    <a href="/calendar?tab=mine">{copy('Mở lịch của tôi', 'Open my schedule')}</a>
  </>
}

function RecipientPicker({ state: s }: { state: FormState }) {
  const { copy } = s
  return <>
    <label className="swap-field">{copy('Tìm nhân sự', 'Search staff')}<input type="search" data-testid="swap-recipient-search" value={s.staffSearch} onChange={event => s.setStaffSearch(event.target.value)} /></label>
    <label className="swap-actions"><input type="checkbox" checked={s.staffOnlyEligible} onChange={event => s.setStaffOnlyEligible(event.target.checked)} />{copy('Chỉ hiển thị người đúng vai trò', 'Only show staff with the required role')}</label>
    {!s.directory ? <p role="status">{s.t('loading')}</p> : s.directory.error ? <p role="alert" className="swap-notice" data-tone="danger">{s.directory.error}</p> :
      <div className="swap-pick-list" role="group" aria-label={copy('Chọn người nhận', 'Choose recipient')}>
        {s.staff.length ? s.staff.map(person => <button type="button" key={person.id} className="swap-button"
          data-candidate-id={person.id} aria-pressed={s.replacementId === person.id}
          onClick={() => s.setReplacementId(person.id)}
          disabled={person.id === s.owner || !s.sourceRegistration || !person.operational_roles?.includes(s.sourceRegistration.operational_role)}>
          {person.full_name} · {person.id}
        </button>) : <p className="swap-empty">{copy('Không tìm thấy nhân sự phù hợp với vai trò này', 'No matching staff found for this role')}</p>}
      </div>}
  </>
}

function TargetPicker({ state: s }: { state: FormState }) {
  const { copy } = s
  const search = () => { s.setTargetSearch(s.targetSearchDraft.trim()); s.setTargetPage(1); s.setTargetId(''); s.setCounterpartId('') }
  return <>
    <div className="swap-actions">
      <label className="swap-search"><input type="search" value={s.targetSearchDraft} data-testid="swap-target-shift-search"
        aria-label={copy('Tìm ca đối ứng', 'Search counterpart shifts')} placeholder={copy('Tìm ca đối ứng', 'Search counterpart shifts')}
        onChange={event => s.setTargetSearchDraft(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); search() } }} /></label>
      <button type="button" className="swap-button" onClick={search}>{s.t('search')}</button>
    </div>
    {!s.target ? <p role="status">{s.t('loading')}</p> : s.target.error ? <div role="alert" className="swap-notice swap-actions" data-tone="danger">
      {s.target.error}<button type="button" className="swap-button" onClick={() => s.setTargetRevision(value => value + 1)}>{copy('Thử lại', 'Retry')}</button>
    </div> : s.targetRows.length ? <div className="swap-pick-list" role="group" aria-label={copy('Chọn ca đối ứng', 'Choose exchange shift')}>
      {s.targetRows.map(shift => <div key={shift.id} className="swap-pick">
        <div><strong>{shift.title}</strong><ShiftCaption shift={shift} copy={copy} /></div>
        <button type="button" className="swap-button" aria-pressed={s.targetId === shift.id} aria-label={`${copy('Chọn ca đối ứng', 'Choose counterpart shift')} · ${shift.title}`}
          onClick={() => { s.setTargetId(shift.id); s.setCounterpartId('') }}>{copy('Chọn ca đối ứng', 'Choose counterpart shift')}</button>
      </div>)}
    </div> : <p className="swap-empty">{copy('Không tìm thấy ca đối ứng.', 'No counterpart shifts found.')}</p>}
    {s.target && s.target.total > s.pageSize && <SwapPager copy={copy} page={s.target.page} pageSize={s.pageSize} total={s.target.total}
      onPage={page => { s.setTargetPage(page); s.setTargetId(''); s.setCounterpartId('') }} />}
    {s.selectedTarget && (!s.counterparts ? <p role="status">{s.t('loading')}</p> : s.counterparts.error ? <p role="alert" className="swap-notice" data-tone="danger">{s.counterparts.error}</p> :
      <div className="swap-pick-list" role="group" aria-label={copy('Chọn người đổi chéo', 'Choose counterpart')}>
        {s.counterparts.items.length ? s.counterparts.items.map(item => <button type="button" className="swap-button"
          data-testid={`counterpart-option-${item.registration_id}`} key={item.registration_id}
          aria-pressed={s.counterpartId === item.registration_id} onClick={() => s.setCounterpartId(item.registration_id)}>
          {item.full_name} · {formatSegmentCode(item.segment_index)} {formatSegmentTimeRange(item.effective_start_at, item.effective_end_at)}
          <span className="swap-secondary">ID: {item.registration_id}</span>
        </button>) : <p className="swap-empty">{copy('Không có phân công cùng vai trò', 'No assignments with the required role')}</p>}
      </div>)}
  </>
}

function Verification({ status, message, copy, retry }: { status: ConflictVerificationStatus; message?: string | null; copy: SwapCopy; retry: () => void }) {
  if (status === 'idle' || status === 'VERIFIED_CLEAR') return null
  if (status === 'PENDING') return <p className="swap-notice" role="status">{copy('Đang kiểm tra khả dụng và xung đột lịch…', 'Checking availability and schedule conflicts…')}</p>
  return <div className="swap-notice swap-actions" data-tone="danger" role="alert">
    {message || copy('Chưa xác minh được khả dụng.', 'Availability could not be verified.')}
    {status !== 'CONFLICT' && <button className="swap-button" type="button" onClick={retry}>{copy('Kiểm tra lại', 'Check again')}</button>}
  </div>
}

function AssignmentPreview({ state: s, actor }: { state: FormState; actor: User }) {
  const { selectedSource, sourceRegistration, selectedTarget, copy } = s
  if (!selectedSource || !sourceRegistration) return null
  const segment = s.sourceSegments.find(item => item.id === sourceRegistration.staffing_segment_id)
  const sourceLabel = `${selectedSource.title} · ${formatSegmentCode(segment?.segment_index)} · ${formatSegmentTimeRange(segment?.start_at, segment?.end_at) || formatShiftTimeRange(selectedSource)}`
  const candidate = s.counterparts?.items.find(item => item.registration_id === s.counterpartId)
  const targetLabel = candidate && selectedTarget
    ? `${selectedTarget.title} · ${formatSegmentCode(candidate.segment_index)} · ${formatSegmentTimeRange(candidate.effective_start_at, candidate.effective_end_at) || formatShiftTimeRange(selectedTarget)}` : ''
  const recipient = s.mode === 'replacement' ? s.chosenStaff?.full_name : candidate?.full_name
  return <section className="swap-notice swap-stack" data-testid={s.mode === 'replacement' ? 'pass-summary-card' : 'swap-exchange-preview'}>
    <h3>{s.mode === 'replacement' ? copy('Lịch trống - đủ điều kiện nhận ca', 'Schedule available - recipient is eligible')
      : copy('Lịch hai bên hợp lệ', 'Both schedules valid')}</h3>
    {s.mode === 'exchange' && selectedTarget?.id === selectedSource.id && <strong>{copy('Đổi khung giờ trong cùng ca', 'Same-shift segment swap')}</strong>}
    <div className="swap-table-wrap"><table className="swap-table">
      <thead><tr><th>{copy('Phân công', 'Assignment')}</th><th>{copy('Trước khi đổi (Before)', 'Before exchange')}</th><th>{copy('Sau khi duyệt (After Approval)', 'After approval')}</th></tr></thead>
      <tbody><tr><td>{sourceLabel}</td><td>{actor.full_name}</td><td>{recipient}</td></tr>
        {targetLabel && <tr><td>{targetLabel}</td><td>{recipient}</td><td>{actor.full_name}</td></tr>}
      </tbody>
    </table></div>
    <p className="swap-secondary">{copy('Điều kiện cuối cùng được kiểm tra lại khi gửi và khi duyệt.', 'Final eligibility is rechecked on submit and approval.')}</p>
  </section>
}
