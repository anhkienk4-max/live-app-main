import * as React from 'react'
import { RulesCenterWorkspace } from '@/components/features/rules/RulesCenterWorkspace'
import { V40RulesScreen } from '@/components/v40/screens/V40GovernanceScreens'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyRulesPage() {
  return (
    <React.Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Đang tải Quy tắc vận hành…</div>}>
      <RulesCenterWorkspace />
    </React.Suspense>
  )
}

export default function RulesPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Đang tải Quy tắc vận hành…</div>}>
        <V40RulesScreen />
      </React.Suspense>
    )
  }
  return <LegacyRulesPage />
}
