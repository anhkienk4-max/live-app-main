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
  return <main className="mx-auto max-w-5xl space-y-4 p-4 md:p-6">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-semibold">Bảo trì hệ thống</h1>
      <Link href="/notifications" className="text-sm text-primary underline underline-offset-2">Hộp thư chung</Link>
    </div>
    {auth?.mode === 'supabase' ? isAdmin ? <Tabs defaultValue={params.get('tab') === 'inbox' ? 'inbox' : 'manage'}>
      <TabsList><TabsTrigger value="manage">Lịch và biên nhận</TabsTrigger><TabsTrigger value="inbox">Thông báo của tôi</TabsTrigger></TabsList>
      <TabsContent value="manage"><MaintenanceAdmin /></TabsContent>
      <TabsContent value="inbox"><MaintenanceInbox /></TabsContent>
    </Tabs> : <MaintenanceInbox />
    : <p className="text-sm text-muted-foreground">Đăng nhập vào app kết nối Supabase để mở Bảo trì hệ thống.</p>}
  </main>
}

export default function MaintenancePage() {
  return <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Đang tải Bảo trì hệ thống…</p>}>
    <MaintenanceWorkspace />
  </Suspense>
}
