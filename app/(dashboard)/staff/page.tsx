import * as React from 'react'
import { StaffList } from '@/components/features/staff/StaffList'
import { V40StaffScreen } from '@/components/v40/screens/V40StaffScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyStaffPage() {
  return (
    <div className="z sd-page long-exempt12 space-y-4" data-testid="staff-page">
      <React.Suspense fallback={<div className="p-4">Đang tải...</div>}>
        <StaffList />
      </React.Suspense>
    </div>
  )
}

export default function StaffPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-4">Đang tải...</div>}>
        <V40StaffScreen />
      </React.Suspense>
    )
  }
  return <LegacyStaffPage />
}
