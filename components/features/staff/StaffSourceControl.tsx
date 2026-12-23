'use client'

import * as React from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { User } from '@/lib/types/database.types'

export function StaffSourceControl({ staff, onSuccess }: { staff: User; onSuccess: () => void }) {
  const [source, setSource] = React.useState('')
  const [reference, setReference] = React.useState('')
  const [message, setMessage] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [review, setReview] = React.useState(false)
  async function save() {
    if (!source || !reference.trim() || busy) return
    if (!review) { setReview(true); return }
    setBusy(true)
    try {
      const { error } = await createClient().rpc('rc19_admin_set_staff_source', {
        p_user_id: staff.id, p_source: source, p_reference: reference.trim(), p_expected_updated_at: staff.updated_at,
      })
      if (error) { setMessage(`Không lưu được (${error.code || 'UNKNOWN'}). Kiểm tra quyền, membership và phiên bản.`); return }
      setMessage('Đã lưu phân loại có nhật ký.'); setReview(false); setReference(''); onSuccess()
    } catch { setMessage('Không thể lưu phân loại.') }
    finally { setBusy(false) }
  }
  return <section className="mt-4 grid gap-3 rounded-lg border p-3" aria-label="Nguồn nhân sự">
    <h3 className="font-medium">Nguồn nhân sự</h3>
    <p className="text-sm text-muted-foreground">Chỉ phân loại theo nguồn đã xác nhận. Nhân sự nội bộ không cần Agency ID.</p>
    <label className="grid gap-1 text-sm">Phân loại
      <select className="rounded border p-2" value={source} onChange={event => { setSource(event.target.value); setReview(false) }}>
        <option value="">Chọn nguồn</option><option value="internal">ADA Internal</option><option value="agency">External Agency</option>
      </select>
    </label>
    <label className="grid gap-1 text-sm">Tham chiếu xác nhận
      <Input maxLength={250} value={reference} onChange={event => { setReference(event.target.value); setReview(false) }} />
    </label>
    {message && <p role="status">{message}</p>}
    {review && <p role="status">Xác nhận phân loại cho {staff.full_name}.</p>}
    <Button type="button" disabled={!source || !reference.trim() || busy} onClick={() => void save()}>{review ? 'Xác nhận lưu' : 'Kiểm tra'}</Button>
  </section>
}
