import * as React from 'react'
import { StorageResourceRegistry } from '@/components/features/storage/StorageResourceRegistry'
import { V40StorageScreen } from '@/components/v40/screens/V40StorageScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyStorageResourcesPage() {
  return <StorageResourceRegistry />
}

export default function StorageResourcesPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40StorageScreen initialSection="resources" />
      </React.Suspense>
    )
  }
  return <LegacyStorageResourcesPage />
}
