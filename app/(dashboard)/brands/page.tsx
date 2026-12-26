import * as React from 'react'
import { BrandList } from '@/components/features/brands/BrandList'
import { V40BrandsScreen } from '@/components/v40/screens/V40MasterDataScreens'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyBrandsPage() {
  return (
    <div className="z p32 long-exempt12 space-y-4" data-testid="brands-page">
      <BrandList />
    </div>
  )
}

export default function BrandsPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40BrandsScreen />
      </React.Suspense>
    )
  }
  return <LegacyBrandsPage />
}
