import { Suspense } from 'react'
import { AuditHistory } from '@/components/features/audit/AuditHistory'
import { V40AuditScreen } from '@/components/v40/screens/V40GovernanceScreens'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyAuditPage() {
  return (
    <div className="z audit35 long-exempt12 space-y-4">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading Audit History…</p>}>
        <AuditHistory />
      </Suspense>
    </div>
  )
}

export default function AuditPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading Audit History…</p>}>
        <V40AuditScreen />
      </Suspense>
    )
  }
  return <LegacyAuditPage />
}
