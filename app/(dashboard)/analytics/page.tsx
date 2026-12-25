'use client'

import * as React from 'react'
import { LazyDashboardAnalytics } from '@/lib/utils/lazyComponents'
import { V40AnalyticsScreen } from '@/components/v40/screens/V40AnalyticsScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyAnalyticsPage() {
  return (
    <div className="z long-exempt12 min-w-0 space-y-3">
      <LazyDashboardAnalytics />
    </div>
  )
}

export default function AnalyticsPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40AnalyticsScreen />
      </React.Suspense>
    )
  }
  return <LegacyAnalyticsPage />
}
