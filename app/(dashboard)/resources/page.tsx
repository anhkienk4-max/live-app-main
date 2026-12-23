import * as React from 'react'
import { StudioCoordinatorWorkspace } from '@/components/features/studio/StudioCoordinatorWorkspace'

export default function ResourcesPage() {
  return (
    <React.Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Đang tải Điều phối Studio…</div>}>
      <StudioCoordinatorWorkspace />
    </React.Suspense>
  )
}
