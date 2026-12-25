'use client'
import { useState } from 'react'
import { useTranslation } from '@/lib/i18n'
import type { Shift, ShiftOperationalNote, ShiftRegistration } from '@/lib/types/database.types'
import { WorkspaceDialog } from '../WorkspaceTools'
import { shiftStatusText } from '@/lib/dashboard/dashboardMetrics'

type Props = {
  shift: Shift
  notes: ShiftOperationalNote[]
  editable: boolean
  busy: boolean
  save: (text: string, incident: boolean) => Promise<void>
  jump: (i: number) => void
  attendance: boolean
  report?: string
}
export function ShiftOperations({ shift: s, notes, editable, busy, save, jump, attendance, report }: Props) {
  const [view, open] = useState('')
  const [failure, fail] = useState('')
  const { language } = useTranslation()
  const t = (v: string, e: string) => (language === 'vi' ? v : e)
  const issues = notes.filter((n) => n.category === 'incident')
  const buttons = [
    ['issues', t('Sổ sự cố', 'Incident log'), t('Sổ sự cố', 'Incident log')],
    ['before', t('Trước ca', 'Pre-shift'), t('Kiểm tra trước ca', 'Pre-shift checklist')],
    ['handover', t('Bàn giao', 'Handover'), t('Bàn giao ca', 'Shift handover')],
    ['issue', t('Báo sự cố', 'Report incident'), t('Ghi nhận sự cố', 'Record incident')],
    ['after', t('Sau ca', 'Post-shift'), t('Đối soát sau ca', 'Post-shift review')],
    ['history', t('Diễn biến', 'Timeline'), t('Diễn biến ca', 'Shift timeline')],
  ]
  const title = buttons.find(([key]) => key === view)?.[2] || ''
  const close = () => {
    if (!busy) {
      fail('')
      open('')
    }
  }
  const before = view === 'before',
    issue = view === 'issue'
  const field = (label: string, type = 'text', required = false) => (
    <label>
      {label}
      <input
        type={type}
        name={label}
        required={required}
        min={type === 'number' ? 0 : undefined}
        maxLength={type === 'number' ? undefined : 200}
      />
    </label>
  )
  const select = (label: string, options: string[]) => (
    <label>
      {label}
      <select name={label}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  )
  const check = (label: string) => (
    <label className="check" key={label}>
      <input type="checkbox" name={label} value="✓" />
      {label}
    </label>
  )
  const area = (label: string, required = false) => (
    <label key={label}>
      {label}
      <textarea name={label} maxLength={400} required={required} />
    </label>
  )
  const log = (rows: ShiftOperationalNote[]) =>
    rows.map((n) => (
      <article className="x-event" key={n.id}>
        <b>
          {n.author_name} ·{' '}
          {new Date(n.created_at).toLocaleString(language === 'vi' ? 'vi-VN' : 'en-GB', {
            timeZone: 'Asia/Ho_Chi_Minh',
          })}
        </b>
        <p style={{ whiteSpace: 'pre-wrap' }}>{n.note}</p>
      </article>
    ))
  return (
    <div className="shift-ops x-actions">
      {buttons.map(
        ([key, label]) =>
          (editable || !['before', 'handover', 'issue'].includes(key)) && (
            <button type="button" className="btn small" key={key} data-op={key} onClick={() => open(key)}>
              {label}
              {key === 'issues' ? ' · ' + issues.length : ''}
            </button>
          ),
      )}
      {view && (
        <WorkspaceDialog
          wide={issue || view === 'issues'}
          drawer={!issue && view !== 'issues'}
          title={title}
          close={close}
        >
          <p>
            {s.title} · {s.date} · {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}
          </p>
          {view === 'issues' ? (
            <>
              {issues.length ? (
                log(issues)
              ) : (
                <p className="x-empty">{t('Chưa có dữ liệu trong phạm vi này.', 'No incidents.')}</p>
              )}
              {editable && (
                <button className="btn primary" onClick={() => open('issue')}>
                  {t('Thêm sự cố', 'Add incident')}
                </button>
              )}
            </>
          ) : view === 'history' ? (
            <>
              <div className="x-event">
                {s.start_time} · {t('Giờ bắt đầu theo lịch', 'Scheduled start')}
              </div>
              <div className="x-event">
                {s.end_time} · {t('Giờ kết thúc theo lịch', 'Scheduled end')}
              </div>
              <h3>{t('Nhật ký mới nhất', 'Latest activity')}</h3>
              {log(notes)}
            </>
          ) : view === 'after' ? (
            <>
              {[
                [t('Đã kết thúc livestream', 'Livestream ended'), s.status === 'completed', 0],
                [t('Đối soát giờ ra và minh chứng', 'Review attendance'), attendance, 3],
                [t('Báo cáo đã xác nhận', 'Confirmed report'), report === 'approved', 5],
                [t('Sổ sự cố', 'Incidents'), !issues.length, 4],
              ].map(([label, ok, i]) => (
                <div className="x-line" key={String(label)}>
                  <span className={'x-tag ' + (ok ? 'green' : 'amber')}>
                    {ok ? t('Đạt', 'OK') : t('Cần kiểm tra', 'Review')}
                  </span>
                  {label}
                  <button
                    className="btn small"
                    onClick={() => {
                      close()
                      jump(Number(i))
                    }}
                  >
                    {t('Mở', 'Open')}
                  </button>
                </div>
              ))}
            </>
          ) : (
            <form
              key={view}
              onSubmit={async (e) => {
                e.preventDefault()
                const text = [
                  title,
                  ...Array.from(new FormData(e.currentTarget).entries())
                    .filter(([, v]) => String(v).trim())
                    .map(([k, v]) => k + ' · ' + v),
                ].join('\n')
                if (text === title || text.length > 2000) {
                  fail(
                    t('Nhập nội dung trong giới hạn 2.000 ký tự.', 'Enter details within 2,000 characters.'),
                  )
                  return
                }
                try {
                  await save(text, issue)
                  open(issue ? 'issues' : 'history')
                  fail('')
                } catch (err) {
                  fail(String(err))
                }
              }}
            >
              {before ? (
                <>
                  <div className="x-actions">
                    {[t('Thiết bị', 'Equipment'), t('Sản phẩm', 'Products'), t('Kịch bản', 'Script')].map(
                      check,
                    )}
                  </div>
                  {area(t('Ghi chú chuẩn bị', 'Preparation notes'))}
                </>
              ) : issue ? (
                <>
                  {field(t('Vấn đề', 'Issue'), 'text', true)}
                  <div className="x-two">
                    {select(t('Phụ trách', 'Owner'), ['Admin', 'Leader'])}
                    {select(
                      t('Phân loại', 'Type'),
                      language === 'vi'
                        ? ['Kỹ thuật', 'Nhân sự', 'Sản phẩm', 'Tài khoản', 'Nền tảng', 'Khác']
                        : ['Technical', 'Staff', 'Product', 'Account', 'Platform', 'Other'],
                    )}
                    {select(
                      t('Ảnh hưởng', 'Impact'),
                      language === 'vi'
                        ? ['Khẩn cấp', 'Cần xử lý', 'Cần theo dõi']
                        : ['Urgent', 'Action required', 'Monitor'],
                    )}
                    {field(t('Số phút gián đoạn', 'Interrupted minutes'), 'number')}
                  </div>
                  {field(t('Liên kết minh chứng', 'Evidence link'), 'url')}
                  {area(t('Biểu hiện và nguyên nhân gốc', 'Root cause'))}
                  {area(t('Biện pháp và kết quả', 'Resolution'))}
                  {area(t('Phòng ngừa tái diễn', 'Prevention'))}
                  {check(t('Đã khắc phục và xác minh', 'Resolved and verified'))}
                </>
              ) : (
                <>
                  {field(t('Người nhận', 'Recipient'), 'text', true)}
                  {[
                    t('Thiết bị', 'Equipment'),
                    t('Tình trạng phiên', 'Session status'),
                    t('Việc còn lại', 'Remaining work'),
                  ].map(check)}
                  {area(t('Nội dung bàn giao', 'Handover details'), true)}
                </>
              )}
              <small>
                {t(
                  'Lưu vào ghi chú vận hành của ca. Không gửi tin bên ngoài.',
                  'Saved to shift notes. No external delivery.',
                )}
              </small>
              {failure && <p role="alert">{failure}</p>}
              <button className="btn primary" disabled={busy}>
                {issue
                  ? t('Lưu sự cố', 'Save incident')
                  : before
                    ? t('Lưu kiểm tra', 'Save checklist')
                    : t('Lưu bàn giao', 'Save handover')}
              </button>
            </form>
          )}
          <button className="btn small" disabled={busy} onClick={close}>
            {t('Về ca', 'Back to shift')}
          </button>
        </WorkspaceDialog>
      )}
    </div>
  )
}

export function SessionOverview({
  shift: s,
  rows,
  report,
  jump,
}: {
  shift: Shift
  rows: ShiftRegistration[]
  report?: string
  jump: (i: number) => void
}) {
  const { language } = useTranslation()
  const t = (v: string, e: string) => (language === 'vi' ? v : e)
  const indicators = (['host', 'support', 'technical'] as const).map((role, i) => {
    const count = rows.filter(
      (r) => r.operational_role === role && ['approved', 'manually_assigned'].includes(r.status),
    ).length
    const needed = s[('required_' + role + '_count') as 'required_host_count'] ?? (role === 'host' ? 1 : 0)
    return {
      label: ['Host', t('Trợ live', 'Support'), t('Kỹ thuật', 'Technical')][i],
      value: count + '/' + needed,
      ok: count >= needed,
    }
  })
  indicators.push(
    { label: 'Studio', value: s.studio || '—', ok: !!s.studio },
    {
      label: t('Link livestream', 'Live link'),
      value: s.live_link ? t('Đã có', 'Available') : t('Chưa xác nhận', 'Unconfirmed'),
      ok: !!s.live_link,
    },
  )
  const ready = indicators.filter((i) => i.ok).length * 20
  return (
    <div className="panel v40-stack shift-live">
      <div className="x-line">
        <h3>{t('Phiên livestream', 'Livestream')}</h3>
        <span className="x-tag green">{shiftStatusText(s.status, language)}</span>
      </div>
      <div className="x-line">
        <small>
          {t('Lịch bắt đầu', 'Scheduled start')} <b>{s.start_time.slice(0, 5)}</b>
        </small>
        <small>
          {t('Kết thúc', 'End')} <b>{s.end_time.slice(0, 5)}</b>
        </small>
        <small>
          {t('Thời lượng', 'Duration')}{' '}
          <b>
            {s.duration_minutes ?? '—'} {t('phút', 'min')}
          </b>
        </small>
      </div>
      <div className="x-line shift-report">
        <b>
          {t('Báo cáo', 'Report')} · {report || t('Chưa có báo cáo', 'Not submitted')}
        </b>
        <button className="btn small" onClick={() => jump(5)}>
          {t('Mở báo cáo', 'View report')}
        </button>
      </div>
      <div className="x-line">
        <strong>
          {t('Sẵn sàng vận hành', 'Readiness')} · {ready}%
        </strong>
        <progress max="100" value={ready} />
      </div>
      <div className="shift-ready">
        {indicators.map((i) => (
          <div key={i.label}>
            <strong style={{ color: i.ok ? '#047857' : '#a65100' }}>
              {i.ok ? '✓ ' : '△ '}
              {i.label}
            </strong>
            <small>{i.value}</small>
          </div>
        ))}
      </div>
      <div className="x-actions">
        {[
          [t('Studio, tài khoản & link', 'Studio, account & link'), 2],
          [t('Nhân sự', 'Staffing'), 1],
          [t('Chấm công', 'Attendance'), 3],
          [t('Báo cáo', 'Report'), 5],
        ].map(([label, i]) => (
          <button className="btn small" key={i} onClick={() => jump(Number(i))}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
