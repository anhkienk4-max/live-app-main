import * as React from 'react'
import { AdminWorkspace } from '@/components/features/admin/AdminWorkspace'
import { V40AdminScreen } from '@/components/v40/screens/V40AdminScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyAdminWorkspacePage() {
  return <AdminWorkspace />
}

export default function AdminWorkspacePage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40AdminScreen />
      </React.Suspense>
    )
  }
  return <LegacyAdminWorkspacePage />
}
