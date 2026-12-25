'use client'
import { useState } from 'react'
import Link from 'next/link'
import { Panel, WorkspaceDialog, WorkspaceTools } from '../WorkspaceTools'
import { formatDurationMinutes } from '@/lib/profile/profileMetrics'
import type { ProfileController } from '@/lib/profile/useProfileData'

type Plan = { kind: string; value: string; end?: string; note?: string }
const sessionPlans = new Map<string, Plan[]>()
export function ProfilePanels({
  ctrl,
  planned,
  actual,
}: {
  ctrl: ProfileController
  planned: number
  actual: number | null
}) {
  const vi = ctrl.language === 'vi'
  const user = ctrl.currentUser!
  const t = (v: string, e: string) => (vi ? v : e)
  const [panel, open] = useState('')
  const [editor, edit] = useState('')
  const [plans, setPlans] = useState(() => sessionPlans.get(user.id) ?? [])
  const panels = [
    ['load', t('Tải & thu nhập', 'Workload & earnings')],
    ['talent', t('Năng lực & mục tiêu', 'Skills & goals')],
    ['off', t('Lịch rảnh & nghỉ', 'Availability & leave')],
  ]
  const close = () => open('')
  const draft = process.env.NEXT_PUBLIC_V40_DEMO === 'true'
  const update = (items: Plan[]) => {
    setPlans(items)
    sessionPlans.set(user.id, items)
  }
  const target = t('Đặt mục tiêu', 'Set a goal')
  const leave = t('Xin nghỉ', 'Request leave')
  return (
    <>
      <WorkspaceTools filter={() => ctrl.setActiveTab('jobs')}>
        {panels.map(([id, name]) => (
          <button
            type="button"
            className="btn small ghost"
            key={id}
            aria-pressed={panel === id}
            onClick={() => open(panel === id ? '' : id)}
          >
            {name}
          </button>
        ))}
      </WorkspaceTools>
      {panel && (
        <Panel title={panels.find((p) => p[0] === panel)![1]} close={close}>
          {panel === 'load' ? (
            <>
              <div className="x-actions">
                {(['day', 'week', 'month', 'all'] as const).map((period, i) => (
                  <button
                    key={period}
                    className={'btn small ' + (ctrl.period === period ? 'primary' : '')}
                    onClick={() => ctrl.setPeriod(period)}
                  >
                    {(vi ? ['Hôm nay', 'Tuần', 'Tháng', 'Tất cả'] : ['Today', 'Week', 'Month', 'All'])[i]}
                  </button>
                ))}
              </div>
              <div className="x-two">
                <div>
                  {t('Kế hoạch', 'Planned')} <b>{formatDurationMinutes(planned)}</b>
                </div>
                <div>
                  {t('Ghi nhận', 'Recorded')} <b>{actual === null ? '—' : formatDurationMinutes(actual)}</b>
                </div>
              </div>
              <div className="x-actions">
                <button className="btn small" onClick={() => ctrl.setActiveTab('hours')}>
                  {t('Đối soát chấm công', 'Attendance')}
                </button>
                <Link className="btn small" href="/calendar?tab=mine">
                  {t('Lịch của tôi', 'My schedule')}
                </Link>
              </div>
            </>
          ) : panel === 'talent' ? (
            <>
              <h3>{t('Cấp độ & Đánh giá', 'Levels & assessment')}</h3>
              <div className="x-actions">
                {user.operational_roles?.map((r) => (
                  <span className="x-tag" key={r}>
                    {r}
                  </span>
                ))}
                <button className="btn small" onClick={() => ctrl.setActiveTab('ability')}>
                  {t('Năng lực', 'Skills')}
                </button>
              </div>
              <div className="x-line">
                <b>{t('Mục tiêu cá nhân trong kỳ', 'My goals')}</b>
                {draft && (
                  <button className="btn small" onClick={() => edit(target)}>
                    {target}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="x-line">
                <b>{t('Lịch rảnh', 'Availability')}</b>
                {draft && (
                  <button className="btn small" onClick={() => edit(t('Thêm lịch rảnh', 'Add availability'))}>
                    {t('Thêm lịch rảnh', 'Add availability')}
                  </button>
                )}
              </div>
              <div className="x-line">
                <b>{t('Nghỉ phép và điều phối', 'Leave & coverage')}</b>
                {draft && (
                  <button className="btn small" onClick={() => edit(leave)}>
                    {leave}
                  </button>
                )}
              </div>
            </>
          )}
          {panel !== 'load' && (
            <>
              {plans.filter((p) => p.kind === panel).length === 0 && (
                <p className="x-muted">
                  {t('Chưa có dữ liệu trong phạm vi này.', 'No entries in this view.')}
                </p>
              )}
              {plans
                .filter((p) => p.kind === panel)
                .map((p, i) => (
                  <div className="x-line" key={i}>
                    <span>
                      {p.value} {p.end} · {p.note}
                    </span>
                    <button className="btn small" onClick={() => update(plans.filter((x) => x !== p))}>
                      {t('Xóa bản nháp', 'Remove draft')}
                    </button>
                  </div>
                ))}
            </>
          )}
        </Panel>
      )}
      {editor && (
        <WorkspaceDialog title={editor} close={() => edit('')}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const v = String(f.get('value')),
                end = String(f.get('end') || '')
              if (end && end < v) {
                e.currentTarget.querySelector('input[name=end]')?.setAttribute('min', v)
                e.currentTarget.reportValidity()
                return
              }
              update([...plans, { kind: panel, value: editor + ' · ' + v, end, note: String(f.get('note')) }])
              edit('')
            }}
          >
            <p>
              {t(
                'Bản nháp trong phiên demo, chưa gửi phê duyệt.',
                'Session draft only. No approval request will be sent.',
              )}
            </p>
            <label>
              {panel === 'off' ? t('Từ', 'From') : target}
              <input required name="value" type={panel === 'off' ? 'datetime-local' : 'text'} />
            </label>
            {panel === 'off' && (
              <label>
                {t('Đến', 'Until')}
                <input name="end" type="datetime-local" required />
              </label>
            )}
            <label>
              {t('Ghi chú', 'Notes')}
              <textarea name="note" />
            </label>
            <button className="btn primary">{t('Lưu bản nháp', 'Save draft')}</button>
          </form>
        </WorkspaceDialog>
      )}
    </>
  )
}
