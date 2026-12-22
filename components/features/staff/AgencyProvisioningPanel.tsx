'use client'

import * as React from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type Action = 'create_agency' | 'create_membership' | 'revoke_membership' | 'assign_shift'
type Catalog = { agencies: Array<{ id: string; authoritative_key: string; source_system: string; display_name: string; is_active: boolean }>; memberships: Array<{ id: string; business_user_id: string; agency_id: string; status: string; version: number }> }

export function AgencyProvisioningPanel() {
  const [catalog, setCatalog] = React.useState<Catalog | null>(null)
  const [action, setAction] = React.useState<Action>('create_agency')
  const [fields, setFields] = React.useState<Record<string, string>>({})
  const [message, setMessage] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [review, setReview] = React.useState(false)
  const load = React.useCallback(async () => {
    const { data, error } = await createClient().rpc('rc19_admin_agency_catalog')
    if (error) { setMessage('Không thể đọc danh mục Agency. Kiểm tra quyền quản trị.'); return }
    setCatalog(data as Catalog)
  }, [])
  React.useEffect(() => {
    const frame = window.requestAnimationFrame(() => { void load() })
    return () => window.cancelAnimationFrame(frame)
  }, [load])
  const change = (name: string, value: string) => { setFields(current => ({ ...current, [name]: value })); setReview(false) }
  const input = (name: string, label: string, type = 'text') => <label className="grid gap-1 text-sm" key={name}>{label}
    <Input type={type} value={fields[name] ?? ''} onChange={event => change(name, event.target.value)} required />
  </label>
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!review) { setReview(true); return }
    setBusy(true)
    try {
      const payload: Record<string, string | number | null> = { ...fields }
      if (action === 'assign_shift' || action === 'revoke_membership') payload.version = Number(fields.version)
      if (action === 'create_membership') {
        payload.effectiveFrom = new Date(fields.effectiveFrom).toISOString()
        payload.effectiveUntil = fields.effectiveUntil ? new Date(fields.effectiveUntil).toISOString() : null
      }
      const { error } = await createClient().rpc('rc19_admin_agency_provision', { p_action: action, p_input: payload })
      if (error) { setMessage(`Không lưu được (${error.code || 'UNKNOWN'}). Kiểm tra quyền, nguồn và phiên bản.`); return }
      setMessage('Đã lưu thay đổi có nhật ký.'); setFields({}); setReview(false); await load()
    } catch { setMessage('Dữ liệu đầu vào không hợp lệ hoặc kết nối thất bại.') }
    finally { setBusy(false) }
  }
  return <section className="space-y-4 rounded-lg border p-4">
    <h2 className="font-semibold">Quản lý Agency</h2>
    <p className="text-sm text-muted-foreground">Chỉ nhập ánh xạ đã được Owner/HR xác nhận. Không suy diễn từ Brand hoặc tên nhân sự.</p>
    {message && <p role="status">{message}</p>}
    {catalog && <p className="text-sm">{catalog.agencies.length} Agency · {catalog.memberships.length} bản ghi membership</p>}
    <form className="grid gap-3" onSubmit={event => void submit(event)}>
      <label className="grid gap-1 text-sm">Thao tác
        <select className="rounded border p-2" value={action} onChange={event => { setAction(event.target.value as Action); setFields({}); setReview(false); setMessage('') }}>
          <option value="create_agency">Tạo Agency</option><option value="create_membership">Gán membership</option>
          <option value="revoke_membership">Thu hồi membership</option><option value="assign_shift">Gán Agency cho ca chưa gán</option>
        </select>
      </label>
      {input('sourceSystem', 'Nguồn có thẩm quyền')}{input('sourceVersion', 'Phiên bản nguồn')}
      {input('sourceSha256', 'SHA-256 của snapshot nguồn')}{input('sourceRecordKey', 'Mã tham chiếu bản ghi nguồn')}
      {action !== 'revoke_membership' && input('agencyKey', 'Khóa Agency chính thức')}
      {action === 'create_agency' && input('displayName', 'Tên Agency')}
      {action === 'create_membership' && <>{input('businessUserId', 'Business user ID')}{input('userKey', 'Khóa nhân sự chính thức')}{input('effectiveFrom', 'Hiệu lực từ (giờ thiết bị)', 'datetime-local')}
        <label className="grid gap-1 text-sm">Hiệu lực đến (tùy chọn)<Input type="datetime-local" value={fields.effectiveUntil ?? ''} onChange={event => change('effectiveUntil', event.target.value)} /></label></>}
      {action === 'revoke_membership' && input('membershipId', 'Membership ID')}
      {action === 'assign_shift' && input('shiftId', 'Shift ID')}
      {(action === 'assign_shift' || action === 'revoke_membership') && input('version', 'Phiên bản bản ghi hiện tại', 'number')}
      {review && <p role="status" className="text-sm">Kiểm tra lại nguồn, ID và phạm vi trước khi xác nhận thao tác {action}.</p>}
      <Button type="submit" disabled={busy || !catalog}>{review ? 'Xác nhận lưu' : 'Kiểm tra trước khi lưu'}</Button>
    </form>
  </section>
}
