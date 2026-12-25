import * as React from 'react'
import { OperationalStorageSetupWorkspace } from '@/components/features/storage/OperationalStorageSetupWorkspace'
import { V40StorageScreen } from '@/components/v40/screens/V40StorageScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyStorageSetupPage() {
  return <OperationalStorageSetupWorkspace />
}

export default function StorageSetupPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <React.Suspense fallback={<div className="p-6">Đang tải...</div>}>
        <V40StorageScreen initialSection="setup" />
      </React.Suspense>
    )
  }
  return <LegacyStorageSetupPage />
}
