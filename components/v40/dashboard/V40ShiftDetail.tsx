'use client'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from '@/lib/i18n'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { shiftService, shiftRegistrationService as staffing } from '@/lib/services/dataService'
import { shiftNoteService } from '@/lib/services/shiftNoteService'
import type { DashboardDataset } from '@/lib/dashboard/dashboardMetrics'
import type {
  Shift,
  User,
  OperationalRole,
  ShiftRegistration,
  ShiftOperationalNote,
  ShiftStatus,
} from '@/lib/types/database.types'
import { SwapRequestDialog } from '@/components/features/swaps/SwapRequestDialog'
import { exportShiftsToExcel, exportShiftStaffingToExcel } from '@/lib/utils/excelUtils'
import { readMySelfAttendance } from '@/lib/services/supabaseSelfAttendanceService'
import { getAuthMode } from '@/lib/auth/authMode'
import { isShiftOpenForRegistration } from '@/lib/utils/shiftRegistration'
import { ShiftOperations, SessionOverview } from './ShiftOperations'
import { shiftStatusText } from '@/lib/dashboard/dashboardMetrics'
import './shift-detail.css'

type Props = {
  shift: Shift
  data: DashboardDataset
  currentUser: User
  onClose: () => void
  onUpdate: () => Promise<void> | void
  initialMode?: 'view' | 'edit' | 'new'
}
const mapNames = (items: { id: string; name: string }[]) => new Map(items.map((i) => [i.id, i.name]))
const roles: OperationalRole[] = ['host', 'support', 'technical']
const tabs = [
  ['Tổng quan', 'Overview'],
  ['Nhân sự & điều phối', 'Staffing'],
  ['Thông tin bổ sung', 'Details'],
  ['Chấm công thực tế', 'Attendance'],
  ['Ghi chú', 'Notes'],
  ['Báo cáo', 'Report'],
]
export function V40ShiftDetail({
  shift,
  data,
  currentUser: user,
  onClose,
  onUpdate,
  initialMode = 'view',
}: Props) {
  const { language } = useTranslation()
  const txt = (vi: string, en: string) => (language === 'vi' ? vi : en)
  const [s, setShift] = useState(shift)
  const [mode, setMode] = useState<'view' | 'new' | 'edit' | 'delete' | 'copy'>(initialMode)
  const [error, setError] = useState('')
  const [impact, setImpact] = useState<Awaited<ReturnType<typeof shiftService.getDeletionImpact>>>(null)
  useEffect(() => {
    if (mode !== 'delete') return
    let active = true
    shiftService.getDeletionImpact(s.id).then(
      (result) => {
        if (!active) return
        if (!result) setError(language === 'vi' ? 'Không tìm thấy ca' : 'Shift not found')
        setImpact(result)
      },
      (err) => {
        if (active) setError(String(err))
      },
    )
    return () => {
      active = false
    }
  }, [mode, s.id, language])
  const [tab, setTab] = useState(0)
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState('')
  const [swap, setSwap] = useState<ShiftRegistration>()
  const [notes, setNotes] = useState<ShiftOperationalNote[]>([])
  const [attendance, setAttendance] = useState<string[]>([])
  const [registrations, setRegistrations] = useState(
    (data.registrations || []).filter((r) => r.shift_id === s.id),
  )
  const ref = useRef<HTMLDialogElement>(null)
  const canEdit = hasPermission(user, 'shifts.edit')
  const canStaff = hasPermission(user, 'shifts.assign_staff')
  const canExport = hasPermission(user, 'shifts.export')
  const users = new Map(data.users.map((u) => [u.id, u.full_name]))
  const brands = mapNames(data.brands),
    platforms = mapNames(data.platforms),
    campaigns = mapNames(data.campaigns)
  const mine = registrations.filter((r) => r.user_id === user.id)
  const assigned = mine.some((r) => ['approved', 'manually_assigned'].includes(r.status))
  const named = (id: string) => users.get(id) || id
  const report = data.reports?.find((r) => r.shift_id === s.id)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog || swap) return
    dialog.showModal()
    return () => dialog.close()
  }, [swap])
  useEffect(() => {
    if (!s.id) return
    let active = true
    const fail = (e: Error) => {
      if (active) setError(e.message)
    }
    staffing.getForShift(s.id).then((rows) => {
      if (active) setRegistrations(rows)
    }, fail)
    if (tab === 4 || tab === 0)
      shiftNoteService.getForShift(s.id).then((rows) => {
        if (active) setNotes(rows)
      }, fail)
    if (tab === 3 && assigned && getAuthMode() === 'supabase')
      readMySelfAttendance(s.id, user.id).then((rows) => {
        if (active) setAttendance(rows.map((r) => r.event + ' · ' + r.recorded_at))
      }, fail)
    return () => {
      active = false
    }
  }, [s.id, tab, user.id, assigned])
  async function run(action: () => Promise<unknown>, close = false) {
    if (busy) return
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const result = await action()
      if (result === null || result === false)
        throw Error(txt('Thao tác chưa được lưu', 'Change was not saved'))
      if (!close) {
        const [fresh, rows] = await Promise.all([shiftService.getById(s.id), staffing.getForShift(s.id)])
        if (fresh) setShift(fresh)
        setRegistrations(rows)
        setMode('view')
        setSuccess(txt('Đã lưu thay đổi', 'Changes saved'))
      }
      await onUpdate()
      if (close) onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const field = (name: string) => String(f.get(name) || '').trim()
    if (mode === 'delete' && hasPermission(user, 'shifts.delete')) {
      if (impact && field('reason'))
        void run(() => shiftService.remove(s.id, user.id, field('reason'), s.version), true)
      return
    }
    if (!canEdit || !field('title')) return
    const patch = {
      title: field('title'),
      date: field('date'),
      start_time: field('start'),
      end_time: field('end'),
      brand_id: field('brand'),
      platform_id: field('platform'),
      studio: field('studio'),
      product_notes: field('notes'),
      live_link: field('liveLink'),
      campaign_id: field('campaign') || undefined,
    }
    const staffing = {
      required_host_count: Number(field('host')),
      required_support_count: Number(field('support')),
      required_technical_count: Number(field('technical')),
    }
    if (mode === 'edit')
      void run(() =>
        shiftService.update(
          s.id,
          {
            ...patch,
            ...(canStaff && !s.persisted_staffing_segments?.length ? staffing : {}),
            status: field('status') as ShiftStatus,
            version: s.version,
          },
          user.id,
        ),
      )
    else
      void run(
        () =>
          shiftService.create({
            ...patch,
            ...staffing,
            status: 'scheduled',
          }),
        true,
      )
  }
  async function saveOperation(text: string, incident: boolean) {
    if (busy || !(canStaff || assigned)) throw Error(txt('Không có quyền ghi chú', 'Not authorized'))
    setBusy(true)
    try {
      const saved = await shiftNoteService.create({
        shiftId: s.id,
        businessDate: s.date,
        category: incident ? 'incident' : 'normal',
        authorId: user.id,
        authorName: user.full_name,
        authorRole: resolveSystemPermission(user),
        note: text,
      })
      setNotes((items) => [saved, ...items])
    } finally {
      setBusy(false)
    }
  }
  const back = () => {
    if (mode === 'view' || mode === 'new') onClose()
    else {
      setMode('view')
      setError('')
    }
  }
  const label =
    mode === 'new'
      ? txt('Tạo ca', 'New shift')
      : mode === 'copy'
        ? txt('Sao chép ca', 'Copy shift')
        : mode === 'edit'
          ? txt('Sửa ca', 'Edit shift')
          : mode === 'delete'
            ? txt('Xóa ca', 'Delete shift')
            : s.title || s.id
  if (swap)
    return (
      <SwapRequestDialog
        open
        onOpenChange={() => setSwap(undefined)}
        sourceShift={s}
        sourceRegistration={swap}
        currentUser={user}
        users={data.users}
        shifts={data.shifts}
        onSuccess={() => void onUpdate()}
      />
    )
  return (
    <dialog
      ref={ref}
      className="working-dialog v40-shift"
      data-testid="v40-shift-detail"
      aria-labelledby="shift-heading"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) back()
      }}
    >
      <div className="v40-modal-head">
        <div>
          <div className="x-actions">
            <span className="brand-mark brand-initial large">
              {brands.get(s.brand_id)?.slice(0, 2).toUpperCase()}
            </span>
            <h2 id="shift-heading">{label}</h2>
          </div>
          <small>
            {brands.get(s.brand_id)} · {s.date} · {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}
          </small>
        </div>
        <button className="btn icon" disabled={busy} aria-label={txt('Đóng', 'Close')} onClick={back}>
          ×
        </button>
      </div>
      {error && (
        <div className="notice warning" role="alert">
          {error}
        </div>
      )}
      {success && mode === 'view' && (
        <div role="status" className="notice">
          {success}
        </div>
      )}
      {mode === 'view' ? (
        <>
          <div className="detail-meta row wrap">
            <button className="btn small" onClick={back}>
              {txt('Quay lại', 'Back')}
            </button>
            <span>{txt('Lịch', 'Schedule')}</span>
            <span className="x-tag green">{shiftStatusText(s.status, language)}</span>
            <strong>
              {registrations.filter((r) => ['approved', 'manually_assigned'].includes(r.status)).length}{' '}
              {txt('phân công', 'assignments')}
            </strong>
            {canExport && (
              <button
                className="btn small"
                onClick={() => exportShiftStaffingToExcel(s, registrations, users)}
              >
                {txt('Xuất danh sách nhân sự', 'Export staff')}
              </button>
            )}
            {hasPermission(user, 'shifts.lock') && (
              <button
                className="btn small"
                disabled={busy || (!!s.registration_locked && s.status !== 'scheduled')}
                onClick={() =>
                  run(() =>
                    s.registration_locked
                      ? shiftService.reopen(s.id, user.id, s.version)
                      : shiftService.lock(s.id, user.id, s.version),
                  )
                }
              >
                {s.registration_locked
                  ? txt('Mở đăng ký', 'Reopen registration')
                  : txt('Khóa đăng ký', 'Lock registration')}
              </button>
            )}
            {canEdit && (
              <button className="btn small" onClick={() => setMode('edit')}>
                {txt('Trạng thái', 'Status')}
              </button>
            )}
            <button className="btn small" onClick={() => setTab(2)}>
              {txt('Sản phẩm', 'Products')}
            </button>
            <button className="btn small" onClick={() => setTab(5)}>
              {txt('Mở báo cáo', 'View report')}
            </button>
          </div>
          <div className="detail-nav" role="tablist">
            {tabs.map(([vi, en], i) => (
              <button className="tab" role="tab" key={en} aria-selected={tab === i} onClick={() => setTab(i)}>
                {txt(vi, en)}
              </button>
            ))}
          </div>
          <ShiftOperations
            shift={s}
            notes={notes}
            busy={busy}
            editable={canStaff || assigned}
            save={saveOperation}
            jump={setTab}
            attendance={attendance.some((a) => /check.?out/i.test(a))}
            report={report?.status}
          />
          <section className="detail-panel" role="tabpanel">
            {tab === 0 && (
              <>
                <SessionOverview shift={s} rows={registrations} report={report?.status} jump={setTab} />
                <h3>{txt('Thông tin ca', 'Shift information')}</h3>
                <dl>
                  {[
                    [txt('Mã ca', 'ID'), s.id],
                    [txt('Thương hiệu', 'Brand'), brands.get(s.brand_id)],
                    [txt('Nền tảng', 'Platform'), platforms.get(s.platform_id)],
                    [txt('Chiến dịch', 'Campaign'), campaigns.get(s.campaign_id || '')],
                    ['Studio', s.studio],
                    [txt('Múi giờ', 'Timezone'), s.timezone || 'Asia/Ho_Chi_Minh'],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v || '—'}</dd>
                    </div>
                  ))}
                </dl>
                <h3>{txt('Ghi chú sản phẩm', 'Product notes')}</h3>
                <p>{s.product_notes || '—'}</p>
              </>
            )}
            {tab === 1 && (
              <>
                {roles.map((role) => (
                  <div key={role} className="v40-staff-row">
                    <strong>{role}</strong>
                    {registrations
                      .filter((r) => r.operational_role === role)
                      .map((r) => (
                        <div className="row wrap" key={r.id}>
                          <span>
                            {named(r.user_id)} · {r.status} {r.staffing_segment_id}
                          </span>
                          {r.status === 'pending' && hasPermission(user, 'shifts.approve_registration') && (
                            <>
                              <button
                                className="btn small"
                                disabled={busy}
                                onClick={() =>
                                  run(() => staffing.approve(r.id, user.id, undefined, r.version))
                                }
                              >
                                {txt('Duyệt', 'Approve')}
                              </button>
                              <button
                                className="btn small"
                                disabled={busy}
                                onClick={() =>
                                  run(() => staffing.reject(r.id, user.id, undefined, r.version))
                                }
                              >
                                {txt('Từ chối', 'Reject')}
                              </button>
                            </>
                          )}
                          {r.status === 'pending' &&
                            r.user_id === user.id &&
                            hasPermission(user, 'shifts.cancel_registration') && (
                              <button
                                className="btn small"
                                disabled={busy}
                                onClick={() =>
                                  run(() => staffing.cancel(r.id, user.id, undefined, r.version))
                                }
                              >
                                {txt('Rút đăng ký', 'Withdraw')}
                              </button>
                            )}
                          {['approved', 'manually_assigned'].includes(r.status) &&
                            r.user_id === user.id &&
                            hasPermission(user, 'swaps.request') &&
                            s.status === 'scheduled' && (
                              <button className="btn small" onClick={() => setSwap(r)}>
                                PASS / {txt('Đổi ca', 'Swap')}
                              </button>
                            )}
                        </div>
                      ))}
                    {canStaff && s.status === 'scheduled' && !s.persisted_staffing_segments?.length && (
                      <form
                        className="row wrap"
                        onSubmit={(e) => {
                          e.preventDefault()
                          const id = String(new FormData(e.currentTarget).get('person'))
                          void run(() => staffing.assignManually(s.id, id, role, user.id, s.version))
                        }}
                      >
                        <select name="person" required aria-label={role}>
                          <option value="">{txt('Chọn nhân sự', 'Choose staff')}</option>
                          {data.users
                            .filter((u) => u.operational_roles?.includes(role) && u.status === 'active')
                            .map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.full_name}
                              </option>
                            ))}
                        </select>
                        <button className="btn small" disabled={busy}>
                          {txt('Phân công', 'Assign')}
                        </button>
                      </form>
                    )}
                    {hasPermission(user, 'shifts.register') &&
                      user.operational_roles?.includes(role) &&
                      isShiftOpenForRegistration(s, registrations, new Date(), [role]) &&
                      !s.persisted_staffing_segments?.length &&
                      !mine.some(
                        (r) =>
                          r.operational_role === role &&
                          ['pending', 'approved', 'manually_assigned'].includes(r.status),
                      ) && (
                        <button
                          className="btn small"
                          disabled={busy}
                          onClick={() => run(() => staffing.register(s.id, user.id, role))}
                        >
                          {txt('Đăng ký', 'Register')} {role}
                        </button>
                      )}
                  </div>
                ))}
              </>
            )}
            {tab === 2 && (
              <>
                <h3>{txt('Thông tin phiên', 'Session information')}</h3>
                <p>{s.live_link || '—'}</p>
                <p>{s.execution_source || '—'}</p>
                {Object.entries(s.supplemental_fields || {}).map(([k, v]) => (
                  <p key={k}>
                    {k} · {String(v)}
                  </p>
                ))}
                {s.persisted_staffing_segments?.map((seg) => <p key={seg.id}>{seg.id}</p>)}
              </>
            )}
            {tab === 3 && (
              <>
                <h3>{txt('Chấm công thực tế', 'Attendance')}</h3>
                {attendance.length ? (
                  attendance.map((a) => <p key={a}>{a}</p>)
                ) : (
                  <p>
                    {txt(
                      'Chưa có dữ liệu chấm công cá nhân được xác minh.',
                      'No verified personal attendance records.',
                    )}
                  </p>
                )}
              </>
            )}
            {tab === 4 && (
              <>
                {notes.map((n) => (
                  <article key={n.id}>
                    <b>{n.author_name}</b>
                    <p>{n.note}</p>
                  </article>
                ))}
                {(canStaff || assigned) && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      const form = e.currentTarget
                      const note = String(new FormData(form).get('note'))
                      void run(async () => {
                        const saved = await shiftNoteService.create({
                          shiftId: s.id,
                          businessDate: s.date,
                          category: 'normal',
                          authorId: user.id,
                          authorName: user.full_name,
                          authorRole: resolveSystemPermission(user),
                          note,
                        })
                        setNotes((old) => [saved, ...old])
                        form.reset()
                      })
                    }}
                  >
                    <textarea name="note" required maxLength={2000} aria-label={txt('Nội dung', 'Note')} />
                    <button className="btn small primary" disabled={busy}>
                      {txt('Thêm ghi chú', 'Add note')}
                    </button>
                  </form>
                )}
              </>
            )}
            {tab === 5 && (
              <>
                <h3>{txt('Báo cáo ca', 'Shift report')}</h3>
                <p>
                  {report
                    ? report.status + ' · GMV ' + Number(report.revenue || 0).toLocaleString() + ' ₫'
                    : txt('Chưa có báo cáo trong phạm vi truy cập.', 'No accessible report.')}
                </p>
              </>
            )}
          </section>
          <div className="v40-modal-foot">
            <button className="btn" onClick={back} disabled={busy}>
              {txt('Đóng', 'Close')}
            </button>
            {canExport && (
              <button
                className="btn"
                onClick={() => exportShiftsToExcel([s], brands, platforms, campaigns, users)}
              >
                {txt('Xuất Excel ca này', 'Export shift')}
              </button>
            )}
            {canEdit && (
              <>
                <button className="btn" onClick={() => setMode('copy')}>
                  {txt('Sao chép ca', 'Copy shift')}
                </button>
                <button className="btn primary" onClick={() => setMode('edit')}>
                  {txt('Sửa', 'Edit')}
                </button>
              </>
            )}
            {hasPermission(user, 'shifts.delete') && (
              <button
                className="btn danger-button"
                onClick={() => {
                  setImpact(null)
                  setMode('delete')
                }}
              >
                {txt('Xóa', 'Delete')}
              </button>
            )}
          </div>
        </>
      ) : (
        <form onSubmit={save}>
          {mode === 'delete' ? (
            <div>
              {impact ? (
                <>
                  <p>
                    {language === 'vi'
                      ? impact.action === 'delete'
                        ? 'Ca trống sẽ bị xóa vĩnh viễn.'
                        : 'Ca sẽ được ẩn khỏi danh sách vận hành. Lịch sử liên quan được giữ lại.'
                      : impact.consequence}
                  </p>
                  {impact.related_records.map((r) => (
                    <p key={r.entity_type}>
                      {r.entity_name} · {r.count}
                    </p>
                  ))}
                </>
              ) : (
                !error && <p role="status">…</p>
              )}
              <label>
                {txt('Nhập lý do để xác nhận xóa ca', 'Enter reason to delete shift')}
                <input name="reason" pattern=".*\S.*" required />
              </label>
            </div>
          ) : (
            <div className="v40-shift-fields">
              <label>
                {txt('Tên ca', 'Shift name')}
                <input required name="title" defaultValue={s.title} maxLength={200} />
              </label>
              <label>
                {txt('Ngày', 'Date')}
                <input type="date" name="date" required defaultValue={s.date} />
              </label>
              <label>
                {txt('Bắt đầu', 'Start')}
                <input type="time" name="start" required defaultValue={s.start_time.slice(0, 5)} />
              </label>
              <label>
                {txt('Kết thúc', 'End')}
                <input type="time" name="end" required defaultValue={s.end_time.slice(0, 5)} />
              </label>
              <label>
                {txt('Thương hiệu', 'Brand')}
                <select name="brand" required defaultValue={s.brand_id}>
                  {data.brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {txt('Nền tảng', 'Platform')}
                <select name="platform" required defaultValue={s.platform_id}>
                  {data.platforms.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {txt('Chiến dịch', 'Campaign')}
                <select name="campaign" defaultValue={s.campaign_id || ''}>
                  <option value="">—</option>
                  {data.campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Studio
                <input name="studio" maxLength={120} defaultValue={s.studio} />
              </label>
              {mode === 'edit' && (
                <label>
                  {txt('Trạng thái', 'Status')}
                  <select name="status" defaultValue={s.status}>
                    {['scheduled', 'preparing', 'live', 'paused', 'completed', 'cancelled'].map((status) => (
                      <option key={status}>{status}</option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                {txt('Link livestream', 'Live link')}
                <input name="liveLink" defaultValue={s.live_link || ''} />
              </label>
              <h3 style={{ gridColumn: '1/-1' }}>{txt('Định biên', 'Staffing requirements')}</h3>
              {roles.map((role) => (
                <label key={role}>
                  {role}
                  <input
                    required
                    min={0}
                    type="number"
                    name={role}
                    defaultValue={
                      s[('required_' + role + '_count') as 'required_host_count'] ??
                      (s.id && role !== 'host' ? 0 : 1)
                    }
                    readOnly={!!s.persisted_staffing_segments?.length || (!!s.id && !canStaff)}
                  />
                </label>
              ))}
              <label>
                {txt('Ghi chú sản phẩm', 'Product notes')}
                <textarea name="notes" defaultValue={s.product_notes} />
              </label>
            </div>
          )}
          <div className="v40-modal-foot">
            <button type="button" disabled={busy} className="btn" onClick={back}>
              {txt('Hủy', 'Cancel')}
            </button>
            <button className="btn primary" disabled={busy || (mode === 'delete' && !impact)}>
              {mode === 'delete' ? txt('Xác nhận xóa', 'Confirm delete') : txt('Lưu', 'Save')}
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}
