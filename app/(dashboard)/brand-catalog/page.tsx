import * as React from 'react'
import { BrandCatalogWorkspace } from '@/components/features/brand-catalog/BrandCatalogWorkspace'
import { V40BrandCatalogScreen } from '@/components/v40/screens/V40BrandCatalogScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyBrandCatalogPage() {
  return <BrandCatalogWorkspace />
}

export default function BrandCatalogPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40BrandCatalogScreen />
      </React.Suspense>
    )
  }
  return <LegacyBrandCatalogPage />
}
