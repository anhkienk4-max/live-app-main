import { LazyReportsList } from '@/lib/utils/lazyComponents'
import { LocalizedPageHeading } from '@/lib/i18n'
import { Suspense } from 'react'
import { V40ReportsScreen } from '@/components/v40/screens/V40ReportsScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyReportsPage() {
  return (
    <div className="d17 app20 r29-page long-exempt12 min-w-0 space-y-3">
      <div className="heading">
        <div>
          <LocalizedPageHeading title="reports" subtitle="reportsSubtitle" />
        </div>
      </div>
      <Suspense><LazyReportsList /></Suspense>
    </div>
  )
}

export default function ReportsPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40ReportsScreen />
      </Suspense>
    )
  }
  return <LegacyReportsPage />
}
