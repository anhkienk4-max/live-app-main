'use client'

import { Suspense } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useAuthIdentity } from '@/lib/auth/AuthIdentityProvider'
import { MaintenanceAdmin } from '@/components/features/maintenance/MaintenanceAdmin'
import { MaintenanceInbox } from '@/components/features/maintenance/MaintenanceNotices'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

function MaintenanceWorkspace() {
  const params = useSearchParams()
  const auth = useAuthIdentity()
  const isAdmin = auth?.identity?.system_permission === 'admin'
  return <div className="z m39 long-exempt12 space-y-4" data-testid="maintenance-page">
    <div className="zhead">
      <div>
        <h1>Bảo trì hệ thống</h1>
        <p className="text-xs text-[#64748b]">Lập lịch cửa sổ bảo trì, biên nhận popup, ngoại lệ tài khoản và khóa ghi cấp server.</p>
      </div>
      <div className="zactions flex-wrap">
        <Link href="/notifications" className="zb inline-flex items-center no-underline">Hộp thư chung</Link>
        <Link href="/rules" className="zb inline-flex items-center no-underline">Quy tắc vận hành</Link>
        <Link href="/resources" className="zb inline-flex items-center no-underline">Điều phối Studio</Link>
      </div>
    </div>
    {auth?.mode === 'supabase' ? isAdmin ? <Tabs defaultValue={params.get('tab') === 'inbox' ? 'inbox' : 'manage'}>
      <TabsList className="inline-flex h-auto gap-1 rounded-[9px] border border-[#e2e8f0] bg-white p-1"><TabsTrigger className="!flex-none whitespace-nowrap px-3 py-1.5" value="manage">Lịch và biên nhận</TabsTrigger><TabsTrigger className="!flex-none whitespace-nowrap px-3 py-1.5" value="inbox">Thông báo của tôi</TabsTrigger></TabsList>
      <TabsContent value="manage"><MaintenanceAdmin /></TabsContent>
      <TabsContent value="inbox"><MaintenanceInbox /></TabsContent>
    </Tabs> : <MaintenanceInbox />
    : <p className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">Đăng nhập vào app kết nối Supabase để mở Bảo trì hệ thống (quản lý cửa sổ bảo trì, biên nhận và ngoại lệ).</p>}
  </div>
}

export default function MaintenancePage() {
  return <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Đang tải Bảo trì hệ thống…</p>}>
    <MaintenanceWorkspace />
  </Suspense>
}
