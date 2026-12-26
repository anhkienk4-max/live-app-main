import * as React from 'react'
import { LazyLiveMonitoringDashboard } from '@/lib/utils/lazyComponents'
import { V40LiveScreen } from '@/components/v40/screens/V40LiveScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyLivePage() {
  return (
    <div className="d17 app20 min-w-0">
      <LazyLiveMonitoringDashboard />
    </div>
  )
}

export default function LivePage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40LiveScreen />
      </React.Suspense>
    )
  }
  return <LegacyLivePage />
}
