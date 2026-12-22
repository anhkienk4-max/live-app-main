'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { BellRing } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { maintenanceActions, maintenanceTime, type MaintenanceCommand, type MaintenanceNotice } from '@/lib/opsMaintenance'

export async function maintenanceRequest<T>(command?: MaintenanceCommand): Promise<T> {
  const response = await fetch('/api/maintenance', {
    cache: 'no-store',
    ...(command && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) }),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload?.ok) {
    const code = payload?.error?.code
    if (response.status === 403) throw new Error('Tài khoản không có quyền thực hiện thao tác này.')
    if (response.status === 400) throw new Error('Kiểm tra lại thời gian, người nhận và phạm vi của đợt bảo trì.')
    if (response.status === 404) throw new Error('Không tìm thấy đợt bảo trì.')
    throw new Error(typeof code === 'string' && response.status === 401
      ? 'Phiên đăng nhập đã hết hạn.' : 'Chưa kết nối được máy chủ bảo trì. Vui lòng thử lại.')
  }
  return payload.data as T
}

function NoticeText({ notice }: { notice: MaintenanceNotice }) {
  return <>
    <div className="text-xs font-medium text-amber-800">
      {notice.cancelled_at ? 'Đã hủy' : notice.phase === 'reminder' ? 'Nhắc trước bảo trì' : 'Thông báo bắt đầu bảo trì'}
    </div>
    <h3 className="break-words font-semibold">{notice.title}</h3>
    <p className="text-xs text-muted-foreground">{maintenanceTime.format(new Date(notice.starts_at))} – {maintenanceTime.format(new Date(notice.ends_at))} ICT</p>
    <p className="whitespace-pre-wrap break-words text-sm">{notice.message}</p>
    {notice.blocked_actions.length > 0 && <p className="text-xs text-muted-foreground">
      Chức năng hạn chế gồm {notice.blocked_actions.map(action => maintenanceActions[action]).join(', ')}.
    </p>}
  </>
}

function ReceiptActions({ notice, onSaved, onDismiss }: {
  notice: MaintenanceNotice
  onSaved: (changes: Partial<MaintenanceNotice>) => void
  onDismiss?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const canAck = notice.requires_ack && !notice.acknowledged_at && !notice.cancelled_at

  async function apply(operation: 'read' | 'ack') {
    setBusy(true)
    setError('')
    try {
      if (!await maintenanceRequest<boolean>({ operation, id: notice.id, phase: notice.phase })) {
        throw new Error('Thông báo này đã thay đổi. Vui lòng tải lại hộp thư.')
      }
      const time = new Date().toISOString()
      onSaved({ read_at: notice.read_at ?? time, ...(operation === 'ack' && { acknowledged_at: time }) })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa lưu được biên nhận.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      {canAck && <Button size="sm" disabled={busy} onClick={() => void apply('ack')}>Xác nhận đã nhận</Button>}
      {!notice.read_at && <Button size="sm" variant="outline" disabled={busy} onClick={() => void apply('read')}>Đánh dấu đã đọc</Button>}
      {onDismiss && <Button size="sm" variant="ghost" onClick={onDismiss}>Để sau</Button>}
      {notice.acknowledged_at && <span className="text-xs text-emerald-700">Đã xác nhận</span>}
      {notice.read_at && !notice.acknowledged_at && <span className="text-xs text-muted-foreground">Đã đọc</span>}
    </div>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </div>
}

export function MaintenancePopup() {
  const [notice, setNotice] = useState<(MaintenanceNotice & { token: string }) | null>(null)

  useEffect(() => {
    let stopped = false
    let loading = false
    async function refresh() {
      if (stopped || loading || document.visibilityState !== 'visible' || document.fullscreenElement) return
      loading = true
      try {
        const feed = await maintenanceRequest<MaintenanceNotice[]>()
        if (stopped) return
        if (notice) {
          const current = feed.find(item => item.id === notice.id && item.phase === notice.phase)
          if (!current?.popup_due || current.read_at || current.acknowledged_at) setNotice(null)
          return
        }
        if (document.visibilityState !== 'visible' || document.fullscreenElement
          || document.querySelector('[aria-modal="true"], [role="alertdialog"]')) return
        for (const candidate of feed.filter(item => item.popup_due && !item.shown_at && !item.read_at)) {
          if (stopped) return
          const token = await maintenanceRequest<string | false>({ operation: 'claim', id: candidate.id, phase: candidate.phase })
          if (token) {
            if (!stopped && document.visibilityState === 'visible') setNotice({ ...candidate, token })
            break
          }
        }
      } catch {
        // The inbox displays connection errors. Keep the background popup quiet and retry on the next poll.
      } finally {
        loading = false
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    document.addEventListener('fullscreenchange', refresh)
    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      document.removeEventListener('fullscreenchange', refresh)
    }
  }, [notice])

  useEffect(() => {
    if (!notice) return
    let delivered = false
    const command = { operation: 'shown', id: notice.id, phase: notice.phase, token: notice.token } as const
    async function recordDisplay() {
      if (delivered || document.visibilityState !== 'visible' || document.fullscreenElement) return
      try {
        delivered = await maintenanceRequest<boolean>(command)
      } catch {
        // A short retry covers a failed request. The server lease expires if the tab goes away.
      }
    }
    let animation = requestAnimationFrame(() => {
      animation = requestAnimationFrame(() => void recordDisplay())
    })
    const retry = window.setInterval(recordDisplay, 5000)
    return () => { cancelAnimationFrame(animation); window.clearInterval(retry) }
  }, [notice])

  if (!notice) return null

  return <aside aria-label="Thông báo bảo trì" className="fixed bottom-4 right-4 z-40 max-h-[60vh] w-[calc(100%-2rem)] max-w-sm space-y-3 overflow-auto rounded-xl border border-amber-300 bg-card p-4 text-card-foreground shadow-lg">
    <div aria-live="polite" className="space-y-1.5"><NoticeText notice={notice} /></div>
    <ReceiptActions key={`${notice.id}:${notice.phase}`} notice={notice} onSaved={() => setNotice(null)} onDismiss={() => setNotice(null)} />
    <Link href="/maintenance?tab=inbox" className="text-sm text-primary underline underline-offset-2">Mở hộp thư bảo trì</Link>
  </aside>
}

export function MaintenanceInbox() {
  const [items, setItems] = useState<MaintenanceNotice[] | null>(null)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    try {
      setItems(await maintenanceRequest<MaintenanceNotice[]>())
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa tải được thông báo.')
    }
  }, [])
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => void refresh())
    return () => window.cancelAnimationFrame(frame)
  }, [refresh])
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-base font-semibold"><BellRing className="size-4" /> Hộp thư bảo trì của tôi</h2>
      <Button size="sm" variant="outline" onClick={() => void refresh()}>Tải lại</Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {!items && !error && <p className="text-sm text-muted-foreground">Đang tải thông báo…</p>}
    {items?.length === 0 && <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Chưa có thông báo bảo trì.</p>}
    {items?.map(item => <article key={`${item.id}:${item.phase}`} className="space-y-2 rounded-lg border bg-card p-4">
      <NoticeText notice={item} />
      <ReceiptActions notice={item} onSaved={changes => setItems(previous => previous?.map(row =>
        row.id === item.id && row.phase === item.phase ? { ...row, ...changes } : row) ?? null)} />
    </article>)}
  </section>
}
