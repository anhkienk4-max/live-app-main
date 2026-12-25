import * as React from 'react'
import { PlatformList } from '@/components/features/platforms/PlatformList'
import { V40PlatformsScreen } from '@/components/v40/screens/V40MasterDataScreens'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyPlatformsPage() {
  return (
    <div className="z p33 long-exempt12 space-y-4">
      <PlatformList />
    </div>
  )
}

export default function PlatformsPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40PlatformsScreen />
      </React.Suspense>
    )
  }
  return <LegacyPlatformsPage />
}
