import * as React from 'react'
import { StudioCoordinatorWorkspace, StudioLoading } from '@/components/features/studio/StudioCoordinatorWorkspace'
import { V40StudioScreen } from '@/components/v40/screens/V40StudioScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyResourcesPage() {
  return (
    <React.Suspense fallback={<StudioLoading />}>
      <StudioCoordinatorWorkspace />
    </React.Suspense>
  )
}

export default function ResourcesPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40StudioScreen />
      </React.Suspense>
    )
  }
  return <LegacyResourcesPage />
}
