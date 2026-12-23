import * as React from 'react'
import { RulesCenterWorkspace } from '@/components/features/rules/RulesCenterWorkspace'

export default function RulesPage() {
  return (
    <React.Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Đang tải Quy tắc vận hành…</div>}>
      <RulesCenterWorkspace />
    </React.Suspense>
  )
}
