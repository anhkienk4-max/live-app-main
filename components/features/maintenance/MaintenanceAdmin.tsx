'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { maintenanceActions, maintenanceIctInput, maintenanceIctTimestamp, maintenanceTime, type MaintenanceAction, type MaintenanceCommand, type MaintenanceNotice, type MaintenanceReceipt } from '@/lib/opsMaintenance'
import { maintenanceRequest } from './MaintenanceNotices'

type Window = Pick<MaintenanceNotice, 'id' | 'title' | 'message' | 'starts_at' | 'ends_at' | 'cancelled_at' | 'blocked_actions'> & {
  brand_id: string | null
  reminder_minutes: number
  requires_ack: boolean
}
type Account = { id: string; name: string; email: string; role: string }
type AdminData = { windows: Window[]; accounts: Account[]; brands: { id: string; name: string }[] }
type Exception = { id: string; account_id: string; action: MaintenanceAction; expires_at: string; reason: string; revoked_at: string | null }
type Detail = {
  recipientCount: number
  recipients: { account_id: string; name: string; email: string; receipts: Partial<Record<'reminder' | 'start', MaintenanceReceipt>> }[]
  exceptions: Exception[]
}

const actionEntries = Object.entries(maintenanceActions) as [MaintenanceAction, string][]
const selectClass = 'h-9 w-full rounded-md border bg-background px-3 text-sm'
const labelClass = 'grid gap-1.5 text-sm font-medium'
const timestamp = (value: string) => maintenanceTime.format(new Date(value))
const state = (window: Window, now: number) => window.cancelled_at ? 'Đã hủy' : Date.parse(window.ends_at) <= now
  ? 'Đã kết thúc' : Date.parse(window.starts_at) <= now ? 'Đang bảo trì' : 'Đã lên lịch'

function receiptText(receipt?: MaintenanceReceipt) {
  if (!receipt) return 'Chưa có biên nhận'
  return [
    receipt.shown_at && `Đã hiển thị popup ${timestamp(receipt.shown_at)}`,
    receipt.read_at && `Đã đọc ${timestamp(receipt.read_at)}`,
    receipt.acknowledged_at && `Đã xác nhận ${timestamp(receipt.acknowledged_at)}`,
  ].filter(Boolean).join(' · ')
}

export function MaintenanceAdmin() {
  const [now, setNow] = useState(Date.now)
  const [data, setData] = useState<AdminData | null>(null)
  const [current, setCurrent] = useState<{ id: string; page: number } | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [all, setAll] = useState(true)
  const [brand, setBrand] = useState('')
  const [actions, setActions] = useState<MaintenanceAction[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [cancelId, setCancelId] = useState('')
  const selected = data?.windows.find(row => row.id === current?.id)

  async function reload() {
    setData(await maintenanceRequest<AdminData>({ operation: 'list' }))
  }

  function reportError(err: unknown) {
    setError(err instanceof Error ? err.message : 'Chưa lưu được cấu hình.')
  }

  useEffect(() => {
    let active = true
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    void maintenanceRequest<AdminData>({ operation: 'list' }).then(result => {
      if (active) setData(result)
    }).catch(err => { if (active) reportError(err) })
    return () => { active = false; window.clearInterval(timer) }
  }, [])
  useEffect(() => {
    if (!current) return
    let ignore = false
    void maintenanceRequest<Detail>({ operation: 'detail', ...current }).then(result => {
      if (!ignore) setDetail(result)
    }).catch(err => { if (!ignore) reportError(err) })
    return () => { ignore = true }
  }, [current])

  async function send(command: MaintenanceCommand, success: string, after?: () => void) {
    setPending(true)
    setError('')
    setSaved('')
    try {
      await maintenanceRequest(command)
      setSaved(success)
      after?.()
      if ('id' in command && current?.id === command.id) setCurrent({ ...current })
      await reload()
    } catch (err) {
      reportError(err)
    } finally {
      setPending(false)
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const accountIds = all ? [] : fields.getAll('accounts').map(String)
    if (!all && accountIds.length === 0) {
      setError('Chọn ít nhất một tài khoản nhận thông báo.')
      return
    }
    const startsAt = maintenanceIctTimestamp(String(fields.get('starts')))
    const endsAt = maintenanceIctTimestamp(String(fields.get('ends')))
    if (startsAt >= endsAt || Date.parse(endsAt) <= Date.now()) {
      setError('Thời điểm kết thúc phải sau giờ bắt đầu và sau thời điểm hiện tại.')
      return
    }
    void send({
      operation: 'create', title: String(fields.get('title')), message: String(fields.get('message')),
      startsAt, endsAt, reminderMinutes: Number(fields.get('reminder')), requiresAck: fields.has('requiresAck'),
      actions, accountIds, ...(brand && { brandId: brand }),
    }, 'Đã lưu lịch bảo trì và danh sách người nhận.', () => {
      form.reset()
      setAll(true)
      setBrand('')
      setActions([])
    })
  }

  const activeCount = data ? data.windows.filter(w => !w.cancelled_at && Date.parse(w.starts_at) <= now && Date.parse(w.ends_at) > now).length : 0
  const scheduledCount = data ? data.windows.filter(w => !w.cancelled_at && Date.parse(w.starts_at) > now).length : 0
  const blockingCount = data ? data.windows.filter(w => !w.cancelled_at && w.blocked_actions.length > 0 && Date.parse(w.ends_at) > now).length : 0

  return <div className="m39-stack">
    {error && <div role="alert" className="m39-card m39-danger border-red-200 bg-red-50/40 text-sm">{error}</div>}
    {saved && <div role="status" className="m39-card border-emerald-200 bg-emerald-50/40 text-sm text-emerald-700">{saved}</div>}
    {!data && !error && <div className="m39-card"><p className="m39-empty">Đang tải cấu hình bảo trì…</p></div>}
    {data && <>
      <div className="m39-kpis">
        <button type="button" className="m39-kpi amber">
          <span>Đang bảo trì</span>
          <strong>{activeCount}</strong>
          <span>Cửa sổ đang hiệu lực</span>
        </button>
        <button type="button" className="m39-kpi">
          <span>Đã lên lịch</span>
          <strong>{scheduledCount}</strong>
          <span>Cửa sổ sắp diễn ra</span>
        </button>
        <button type="button" className="m39-kpi">
          <span>Phạm vi hoạt động</span>
          <strong>{data.windows.length}</strong>
          <span>{`${data.brands.length} thương hiệu · ${data.accounts.length} tài khoản`}</span>
        </button>
        <button type="button" className="m39-kpi red">
          <span>Khóa ghi server</span>
          <strong>{blockingCount}</strong>
          <span>Đợt có phạm vi chặn ghi</span>
        </button>
      </div>

      <div className="m39-split">
        <section className="m39-card">
          <header>
            <h2>Các đợt bảo trì ({data.windows.length})</h2>
            <button type="button" className="zb mini" onClick={() => void reload()}>Làm mới</button>
          </header>
          {data.windows.length === 0 ? (
            <p className="m39-empty">Chưa có đợt bảo trì nào được lập lịch.</p>
          ) : (
            <div>
              {data.windows.map(window => (
                <div key={window.id} className="m39-item">
                  <div>
                    <strong>{window.title}</strong>
                    <small>{timestamp(window.starts_at)} – {timestamp(window.ends_at)} ICT · {window.blocked_actions.length ? `${window.blocked_actions.length} nhóm chặn ghi` : 'Chỉ thông báo'}</small>
                  </div>
                  <div className="m39-inline">
                    <Badge variant="outline">{state(window, now)}</Badge>
                    <button type="button" className="zb mini" onClick={() => { setDetail(null); setCurrent({ id: window.id, page: 0 }) }}>Biên nhận &amp; ngoại lệ</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="m39-card">
          <header>
            <h2>Lên lịch bảo trì</h2>
          </header>
          <form onSubmit={create} className="grid gap-3">
            <label className={labelClass}>Tiêu đề<Input required name="title" maxLength={150} /></label>
            <label className={labelClass}>Nội dung popup<Textarea required name="message" maxLength={2000} /></label>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className={labelClass}>Bắt đầu (ICT)<Input required type="datetime-local" name="starts" defaultValue={maintenanceIctInput(new Date(now + 3600000))} /></label>
              <label className={labelClass}>Kết thúc (ICT)<Input required type="datetime-local" name="ends" defaultValue={maintenanceIctInput(new Date(now + 7200000))} /></label>
              <label className={labelClass}>Nhắc trước (phút)<Input required type="number" name="reminder" min={0} max={1440} defaultValue={30} /></label>
            </div>
            <fieldset className="m39-fields">
              <legend>Người nhận popup</legend>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={all} onChange={event => setAll(event.target.checked)} /> Tất cả tài khoản đang hoạt động</label>
              {!all && <label className={labelClass}>Chọn tài khoản
                <select name="accounts" multiple required className="h-36 rounded-md border bg-background p-2 text-sm">
                  {data.accounts.map(account => <option key={account.id} value={account.id}>{account.name} · {account.email}</option>)}
                </select>
              </label>}
              <label className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" name="requiresAck" /> Yêu cầu xác nhận khi bảo trì bắt đầu</label>
            </fieldset>
            <fieldset className="m39-fields">
              <legend>Phạm vi chặn ghi</legend>
              <label className={labelClass}>Thương hiệu
                <select className={selectClass} value={brand} onChange={event => {
                  setBrand(event.target.value)
                  if (event.target.value) setActions(previous => previous.filter(action => action !== 'attendance' && action !== 'payroll'))
                }}>
                  <option value="">Tất cả thương hiệu</option>
                  {data.brands.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                </select>
              </label>
              <div className="m39-choices mt-2">
                {actionEntries.map(([action, label]) => <label key={action} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={actions.includes(action)} disabled={Boolean(brand) && (action === 'payroll' || action === 'attendance')}
                    onChange={event => setActions(previous => event.target.checked ? [...previous, action] : previous.filter(item => item !== action))} />
                  {label}
                </label>)}
              </div>
              <small className="mt-2 block">Bỏ trống để chỉ gửi thông báo. Phạm vi chặn ghi áp dụng cho mọi tài khoản trừ ngoại lệ do Admin cấp. Check-in/out, thay người khẩn cấp do Admin xác nhận, ghi mốc ca đang chạy và lưu nháp báo cáo vẫn hoạt động.</small>
            </fieldset>
            <button type="submit" disabled={pending} className="zb pri w-fit">Lưu lịch bảo trì</button>
          </form>
        </section>
      </div>
      {selected && current && <section className="m39-card">
        <header><h2>{selected.title}</h2></header>
        <div className="space-y-4">
          <div className="space-y-1 text-sm">
            <p className="whitespace-pre-wrap break-words">{selected.message}</p>
            <p className="text-xs text-muted-foreground">
              {selected.brand_id ? (data.brands.find(item => item.id === selected.brand_id)?.name ?? selected.brand_id) : 'Tất cả thương hiệu'}
              {' · '}{selected.reminder_minutes ? `Nhắc trước ${selected.reminder_minutes} phút` : 'Gửi khi bắt đầu'}
              {selected.requires_ack && ' · Yêu cầu xác nhận'}
            </p>
            <p className="text-xs text-muted-foreground">{selected.blocked_actions.length
              ? selected.blocked_actions.map(action => maintenanceActions[action]).join(', ')
              : 'Chỉ thông báo'}</p>
          </div>
          {!selected.cancelled_at && Date.parse(selected.ends_at) > now && <div className="flex items-center gap-2">
            {cancelId === selected.id ? <>
              <Button size="sm" variant="destructive" disabled={pending} onClick={() => void send({ operation: 'cancel', id: selected.id }, 'Đã hủy đợt bảo trì.', () => setCancelId(''))}>Xác nhận hủy đợt</Button>
              <Button size="sm" variant="ghost" onClick={() => setCancelId('')}>Quay lại</Button>
            </> : <Button size="sm" variant="outline" onClick={() => setCancelId(selected.id)}>Hủy đợt bảo trì</Button>}
          </div>}
          {detail && <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Biên nhận · {detail.recipientCount} tài khoản</h3>
              <Button size="sm" variant="outline" onClick={() => setCurrent({ ...current })}>Tải lại biên nhận</Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b"><th className="p-2">Tài khoản</th><th className="p-2">Nhắc trước</th><th className="p-2">Bắt đầu</th></tr></thead>
                <tbody>{detail.recipients.map(recipient => <tr key={recipient.account_id} className="border-b align-top">
                  <td className="p-2">{recipient.name}<div className="text-xs text-muted-foreground">{recipient.email}</div></td>
                  <td className="p-2 text-xs">{receiptText(recipient.receipts.reminder)}</td>
                  <td className="p-2 text-xs">{receiptText(recipient.receipts.start)}</td>
                </tr>)}</tbody>
              </table>
            </div>
            {detail.recipientCount > 50 && <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" disabled={current.page === 0} onClick={() => setCurrent({ ...current, page: current.page - 1 })}>Trước</Button>
              <span className="text-sm">Trang {current.page + 1}</span>
              <Button size="sm" variant="outline" disabled={(current.page + 1) * 50 >= detail.recipientCount} onClick={() => setCurrent({ ...current, page: current.page + 1 })}>Sau</Button>
            </div>}
            {selected.blocked_actions.length > 0 && <>
              <h3 className="text-sm font-semibold">Ngoại lệ ghi</h3>
              {detail.exceptions.map(exception => <div key={exception.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-sm">
                <span>{data.accounts.find(account => account.id === exception.account_id)?.name ?? exception.account_id} · {maintenanceActions[exception.action]} · {exception.revoked_at ? 'Đã thu hồi' : `Hết hạn ${timestamp(exception.expires_at)} ICT`}<br /><span className="text-xs text-muted-foreground">{exception.reason}</span></span>
                {!exception.revoked_at && Date.parse(exception.expires_at) > now && <Button size="sm" variant="outline" disabled={pending} onClick={() => void send({ operation: 'revoke', id: selected.id, exceptionId: exception.id }, 'Đã thu hồi ngoại lệ.')}>Thu hồi</Button>}
              </div>)}
              {!selected.cancelled_at && Date.parse(selected.ends_at) > now && <form key={selected.id} className="grid gap-3 rounded border p-3 sm:grid-cols-2" onSubmit={event => {
                event.preventDefault()
                const form = event.currentTarget
                const fields = new FormData(form)
                void send({ operation: 'grant', id: selected.id, accountId: String(fields.get('account')),
                  action: String(fields.get('action')) as MaintenanceAction, reason: String(fields.get('reason')),
                  expiresAt: maintenanceIctTimestamp(String(fields.get('expires'))),
                }, 'Đã cấp ngoại lệ.', () => form.reset())
              }}>
                <label className={labelClass}>Tài khoản<select required className={selectClass} name="account" defaultValue="">
                  <option value="" disabled>Chọn tài khoản</option>
                  {data.accounts.map(account => <option key={account.id} value={account.id}>{account.name} · {account.email}</option>)}
                </select></label>
                <label className={labelClass}>Thao tác được phép<select required className={selectClass} name="action">
                  {selected.blocked_actions.map(action => <option key={action} value={action}>{maintenanceActions[action]}</option>)}
                </select></label>
                <label className={labelClass}>Hết hạn (ICT)<Input required type="datetime-local" name="expires" max={maintenanceIctInput(new Date(selected.ends_at))} defaultValue={maintenanceIctInput(new Date(selected.ends_at))} /></label>
                <label className={labelClass}>Lý do<Input required name="reason" maxLength={500} /></label>
                <Button type="submit" size="sm" disabled={pending} className="w-fit">Cấp ngoại lệ</Button>
              </form>}
            </>}
          </>}
        </div>
      </section>}
    </>}
  </div>
}
