'use client'

import { Suspense } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useAuthIdentity } from '@/lib/auth/AuthIdentityProvider'
import { PageHeader, PageHeaderContent, PageShell } from '@/components/ui/archetypes'
import { MaintenanceAdmin } from '@/components/features/maintenance/MaintenanceAdmin'
import { MaintenanceInbox } from '@/components/features/maintenance/MaintenanceNotices'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

function MaintenanceWorkspace() {
  const params = useSearchParams()
  const auth = useAuthIdentity()
  const isAdmin = auth?.identity?.system_permission === 'admin'
  return <PageShell archetype="configuration" className="mx-auto max-w-5xl" data-testid="maintenance-page">
    <PageHeader>
      <PageHeaderContent>
        <h1 className="text-2xl font-semibold">Bảo trì hệ thống</h1>
        <p className="text-xs text-muted-foreground">Lập lịch cửa sổ bảo trì, biên nhận popup, ngoại lệ tài khoản và khóa ghi cấp server.</p>
      </PageHeaderContent>
      <div className="flex flex-wrap gap-2">
        <Link href="/notifications" className="text-sm text-primary underline underline-offset-2">Hộp thư chung</Link>
        <Link href="/rules" className="text-sm text-primary underline underline-offset-2">Quy tắc vận hành</Link>
        <Link href="/resources" className="text-sm text-primary underline underline-offset-2">Điều phối Studio</Link>
      </div>
    </PageHeader>
    {auth?.mode === 'supabase' ? isAdmin ? <Tabs defaultValue={params.get('tab') === 'inbox' ? 'inbox' : 'manage'}>
      <TabsList><TabsTrigger value="manage">Lịch và biên nhận</TabsTrigger><TabsTrigger value="inbox">Thông báo của tôi</TabsTrigger></TabsList>
      <TabsContent value="manage"><MaintenanceAdmin /></TabsContent>
      <TabsContent value="inbox"><MaintenanceInbox /></TabsContent>
    </Tabs> : <MaintenanceInbox />
    : <p className="rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">Đăng nhập vào app kết nối Supabase để mở Bảo trì hệ thống (quản lý cửa sổ bảo trì, biên nhận và ngoại lệ).</p>}
  </PageShell>
}

export default function MaintenancePage() {
  return <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Đang tải Bảo trì hệ thống…</p>}>
    <MaintenanceWorkspace />
  </Suspense>
}
