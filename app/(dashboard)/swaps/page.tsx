import * as React from 'react'
import { LazySwapRequestList } from '@/lib/utils/lazyComponents'
import { V40SwapsScreen } from '@/components/v40/screens/V40SwapsScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacySwapsPage() {
  return (
    <div className="ops12 root16 min-w-0">
      <LazySwapRequestList />
    </div>
  )
}

export default function SwapsPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40SwapsScreen />
      </React.Suspense>
    )
  }
  return <LegacySwapsPage />
}
