import * as React from 'react'
import { CampaignList } from '@/components/features/campaigns/CampaignList'
import { V40CampaignsScreen } from '@/components/v40/screens/V40MasterDataScreens'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyCampaignsPage() {
  return (
    <div className="z c34 long-exempt12 space-y-4" data-testid="campaigns-page">
      <CampaignList />
    </div>
  )
}

export default function CampaignsPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40CampaignsScreen />
      </React.Suspense>
    )
  }
  return <LegacyCampaignsPage />
}
