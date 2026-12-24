'use client'

import { useId, useState } from 'react'
import type { Shift, SwapRequest, User } from '@/lib/types/database.types'
import { getSwapStatusPresentation, getSwapUiActions, isSwapExpiryEvent } from '@/lib/utils/swapUi'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { useTranslation } from '@/lib/i18n'
import { swapRole, type SwapAction } from '@/lib/swaps/useSwapWorkspace'
import { SwapDialog } from './SwapPrimitives'

export function formatSwapTimestamp(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—'
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short',
  }).format(new Date(value))
}

export function SwapRequestStatus({ swap }: { swap: SwapRequest }) {
  const { t, language } = useTranslation()
  const status = getSwapStatusPresentation(swap.status, swap.approval_history)
  const label = status.label === 'pending' ? (language === 'vi' ? 'Chờ người nhận' : 'Pending recipient')
    : status.label === 'accepted' ? (language === 'vi' ? 'Chờ duyệt' : 'Pending review') : t(status.label)
  return <span className="swap-status" data-tone={status.tone}>{label}</span>
}

export function SwapDetailModal({ swap, shift, targetShift, actor, requester, recipient, brand, platform, busy, onClose, onAction }: {
  swap: SwapRequest
  shift?: Shift
  targetShift?: Shift
  actor: User | null
  requester: string
  recipient: string
  brand?: string
  platform?: string
  busy: boolean
  onClose: () => void
  onAction: (action: SwapAction, reason?: string) => Promise<boolean>
}) {
  const { t, language } = useTranslation()
  const copy = (vi: string, en: string) => language === 'vi' ? vi : en
  const [withdrawing, setWithdrawing] = useState(false)
  const [reason, setReason] = useState('')
  const formId = useId()
  const rights = getSwapUiActions(swap, actor)
  const exchange = swap.mode === 'exchange'
  const actions = [
    { id: 'accept', show: rights.showAccept, label: copy('Chấp nhận', 'Accept'), tone: 'swap-primary' },
    { id: 'counterpart_reject', show: rights.showCounterpartReject, label: copy('Từ chối nhận', 'Reject request'), tone: 'swap-danger' },
    { id: 'approve', show: rights.showApprove, label: copy('Duyệt phân công', 'Approve'), tone: 'swap-primary' },
    { id: 'reject', show: rights.showReviewerReject, label: copy('Từ chối duyệt', 'Reject approval'), tone: 'swap-danger' },
    { id: 'cancel', show: rights.showCancel, label: copy('Rút yêu cầu', 'Withdraw'), tone: 'swap-danger' },
  ] as const
  const chosen = actions.find(action => action.id === 'cancel' && withdrawing && action.show)
  const shiftText = (item?: Shift, id?: string | null) => item ? `${item.title} · ${item.date} · ${formatShiftTimeRange(item)} ICT` : id ?? '—'
  const title = exchange ? copy('Chi tiết đổi ca', 'Exchange request details')
    : swap.mode === 'move' ? copy('Chi tiết chuyển lịch', 'Reschedule details') : copy('Chi tiết PASS', 'PASS request details')

  return <SwapDialog title={title} subtitle={swap.id} busy={busy} onClose={onClose}
    footer={<>
      <button className="swap-button" type="button" disabled={busy} onClick={chosen ? () => setWithdrawing(false) : onClose}>{chosen ? copy('Quay lại', 'Back') : copy('Đóng', 'Close')}</button>
      {chosen ? <button type="submit" form={formId} className={`swap-button ${chosen.tone}`} disabled={busy || reason.trim().length < 3}>
        {busy ? copy('Đang xử lý…', 'Working…') : `${copy('Xác nhận', 'Confirm')} · ${chosen.label}`}
      </button> : actions.filter(action => action.show).map(action => <button key={action.id} type="button"
        disabled={busy} className={`swap-button ${action.tone}`} onClick={() => { if (action.id === 'cancel') setWithdrawing(true); else void onAction(action.id) }}>{action.label}</button>)}
    </>}>
    <div className="swap-stack">
      <SwapRequestStatus swap={swap} />
      <dl className="swap-facts">
        <div><dt>{copy('Ca nguồn', 'Source shift')}</dt><dd>{shiftText(shift, swap.shift_id)}</dd></div>
        <div><dt>{copy('Vai trò', 'Role')}</dt><dd>{t(swapRole(swap))}</dd></div>
        <div><dt>{copy('Người gửi', 'Requester')}</dt><dd>{requester}</dd></div>
        <div><dt>{copy('Người nhận', 'Recipient')}</dt><dd>{recipient}</dd></div>
        <div><dt>{copy('Thương hiệu / Nền tảng', 'Brand / Platform')}</dt><dd>{[brand, platform, shift?.studio].filter(Boolean).join(' · ') || '—'}</dd></div>
        {exchange && <div><dt>{copy('Ca đối ứng', 'Counterpart shift')}</dt><dd>{shiftText(targetShift, swap.target_shift_id)}</dd></div>}
      </dl>
      <section className="swap-stack" data-testid={exchange ? 'detail-exchange-assignment' : 'detail-pass-assignment'}>
        <h3>{copy('Đối chiếu phân công', 'Assignment comparison')}</h3>
        <div className="swap-table-wrap swap-panel"><table className="swap-table">
          <thead><tr><th>{copy('Phân công', 'Assignment')}</th><th>{copy('Trước', 'Before')}</th><th>{copy('Sau khi duyệt', 'After approval')}</th></tr></thead>
          <tbody>
            <tr><td>{swap.source_registration_id || shift?.title || '—'}</td><td>{requester}</td><td>{recipient}</td></tr>
            {exchange && <tr><td>{swap.counterpart_registration_id || targetShift?.title || '—'}</td><td>{recipient}</td><td>{requester}</td></tr>}
          </tbody>
        </table></div>
      </section>
      <section className="swap-notice"><h3>{copy('Lý do', 'Reason')}</h3><p>{swap.reason || '—'}</p></section>
      <section className="swap-stack">
        <h3>{copy('Lịch sử xử lý', 'Request history')}</h3>
        <ol className="swap-history">
          {swap.approval_history?.length ? swap.approval_history.map((event, index) => <li key={`${event.at}:${index}`}>
            <strong>{isSwapExpiryEvent(event) ? t('swapExpired') : event.action === 'created' ? copy('Đã gửi', 'Submitted') : t(event.action)}</strong>
            <span className="swap-secondary">{formatSwapTimestamp(event.at)} · {event.actor_id === swap.requester_id ? requester
              : event.actor_id === (swap.replacement_staff_id || swap.counterpart_id) ? recipient : event.actor_id}</span>
            {(event.notes || event.reason && event.action === 'cancelled' && !isSwapExpiryEvent(event)) && <p>{event.notes || event.reason}</p>}
          </li>) : <li>{copy('Đã gửi yêu cầu', 'Request submitted')} · {formatSwapTimestamp(swap.created_at)}</li>}
        </ol>
      </section>
      <details className="swap-form-section">
        <summary>{copy('Thông tin yêu cầu', 'Request metadata')} · v{swap.version ?? '—'}</summary>
        <dl className="swap-facts">
          {[
            [copy('Mã yêu cầu', 'Request ID'), swap.id],
            [copy('Mã ca nguồn', 'Source shift ID'), swap.source_shift_id || swap.shift_id],
            [copy('Phân công nguồn', 'Source registration'), swap.source_registration_id],
            [copy('Phân công đối ứng', 'Counterpart registration'), swap.counterpart_registration_id],
            [copy('Tạo yêu cầu', 'Created'), formatSwapTimestamp(swap.created_at)],
            [copy('Cập nhật', 'Updated'), formatSwapTimestamp(swap.updated_at)],
            [copy('Phản hồi', 'Responded'), formatSwapTimestamp(swap.responded_at)],
            [copy('Hoàn tất', 'Completed'), formatSwapTimestamp(swap.completed_at)],
          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
        </dl>
        {swap.notes && <p>{swap.notes}</p>}
      </details>
      {chosen && <form id={formId} className="swap-notice swap-stack" onSubmit={async event => {
        event.preventDefault()
        if (await onAction(chosen.id, reason.trim())) { setWithdrawing(false); setReason('') }
      }}>
        <h3>{chosen.label}</h3>
        <label className="swap-field">{copy('Lý do rút', 'Reason for withdrawal')}
          <textarea value={reason} onChange={event => setReason(event.target.value)} minLength={3} maxLength={500} required disabled={busy} />
        </label>
      </form>}
    </div>
  </SwapDialog>
}
