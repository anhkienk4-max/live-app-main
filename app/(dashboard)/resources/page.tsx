import * as React from 'react'
import { StudioCoordinatorWorkspace, StudioLoading } from '@/components/features/studio/StudioCoordinatorWorkspace'

export default function ResourcesPage() {
  return (
    <React.Suspense fallback={<StudioLoading />}>
      <StudioCoordinatorWorkspace />
    </React.Suspense>
  )
}
