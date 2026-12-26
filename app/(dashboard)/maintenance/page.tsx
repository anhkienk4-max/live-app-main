'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useAuthIdentity } from '@/lib/auth/AuthIdentityProvider'
import { MaintenanceAdmin } from '@/components/features/maintenance/MaintenanceAdmin'
import { MaintenanceInbox } from '@/components/features/maintenance/MaintenanceNotices'
import { V40MaintenanceScreen } from '@/components/v40/screens/V40GovernanceScreens'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function MaintenanceWorkspace() {
  const params = useSearchParams()
  const auth = useAuthIdentity()
  const isAdmin = auth?.identity?.system_permission === 'admin'
  const [tab, setTab] = useState<'manage' | 'inbox'>(params.get('tab') === 'inbox' ? 'inbox' : 'manage')
  return (
    <div className="z long-exempt12" data-testid="maintenance-page">
      <div className="zhead">
        <h1>Bảo trì hệ thống</h1>
        <span>Cửa sổ bảo trì, biên nhận popup, ngoại lệ tài khoản và khóa ghi cấp server (ICT)</span>
        <div className="zactions">
          <Link href="/notifications" className="zb no-underline">Thông báo chung</Link>
          <Link href="/rules" className="zb no-underline">Quy tắc vận hành</Link>
          <Link href="/resources" className="zb pri no-underline">Điều phối Studio</Link>
        </div>
      </div>
      <div className="r36-workspace">
        <div className="m39-shell density-normal">
          <div className="m39-context">
            <span>Vai trò: <strong>{auth?.identity?.system_permission?.toUpperCase() || '—'}</strong></span>
            <span>· Múi giờ: <strong>Asia/Ho_Chi_Minh (ICT)</strong></span>
            <Link href="/rules" className="zb mini no-underline">Quy tắc vận hành</Link>
            <Link href="/audit" className="zb mini no-underline">Nhật ký kiểm toán</Link>
          </div>
          {auth?.mode === 'supabase' ? (
            isAdmin ? (
              <>
                <nav className="m39-tabs" aria-label="Phân khu bảo trì">
                  <button
                    type="button"
                    className={`m39-tab${tab === 'manage' ? ' selected' : ''}`}
                    onClick={() => setTab('manage')}
                  >
                    Tổng quan &amp; Lịch bảo trì
                  </button>
                  <button
                    type="button"
                    className={`m39-tab${tab === 'inbox' ? ' selected' : ''}`}
                    onClick={() => setTab('inbox')}
                  >
                    Thông báo của tôi
                  </button>
                </nav>
                <div className="m39-stack">
                  {tab === 'manage' ? <MaintenanceAdmin /> : <MaintenanceInbox />}
                </div>
              </>
            ) : (
              <div className="m39-stack">
                <MaintenanceInbox />
              </div>
            )
          ) : (
            <div className="m39-card">
              <p className="m39-empty">Đăng nhập vào app kết nối Supabase để mở Bảo trì hệ thống (quản lý cửa sổ bảo trì, biên nhận và ngoại lệ).</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default function MaintenancePage() {
  if (isV40DemoPreviewMode()) {
    return (
      <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Đang tải Bảo trì hệ thống…</p>}>
        <V40MaintenanceScreen />
      </Suspense>
    )
  }
  return <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Đang tải Bảo trì hệ thống…</p>}>
    <MaintenanceWorkspace />
  </Suspense>
}
