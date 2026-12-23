import { Suspense } from 'react'
import { AuditHistory } from '@/components/features/audit/AuditHistory'

export default function AuditPage() {
  return (
    <div className="z audit35 long-exempt12 space-y-4">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading Audit History…</p>}>
        <AuditHistory />
      </Suspense>
    </div>
  )
}
