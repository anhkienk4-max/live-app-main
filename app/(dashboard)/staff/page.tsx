import * as React from 'react'
import { StaffList } from '@/components/features/staff/StaffList'

export default function StaffPage() {
  return (
    <div className="z sd-page long-exempt12 space-y-4" data-testid="staff-page">
      <React.Suspense fallback={<div className="p-4">Đang tải...</div>}>
        <StaffList />
      </React.Suspense>
    </div>
  )
}
