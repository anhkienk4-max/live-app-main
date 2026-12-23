import { LazyReportsList } from '@/lib/utils/lazyComponents'
import { LocalizedPageHeading } from '@/lib/i18n'
import { Suspense } from 'react'

export default function ReportsPage() {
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
