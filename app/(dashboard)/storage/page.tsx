import { Suspense } from 'react'
import { OperationalFileWorkspace } from '@/components/features/storage/OperationalFileWorkspace'
import { V40StorageScreen } from '@/components/v40/screens/V40StorageScreen'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'

function LegacyStoragePage() {
  return (
    <div className="z s29 long-exempt12 min-w-0">
      <Suspense fallback={<p className="p-4 text-sm">Đang tải kho file...</p>}>
        <OperationalFileWorkspace />
      </Suspense>
    </div>
  )
}

export default function StoragePage() {
  if (isV40DemoPreviewMode()) {
    return (
      <Suspense fallback={<p className="p-4 text-sm">Đang tải kho file...</p>}>
        <V40StorageScreen initialSection="explorer" />
      </Suspense>
    )
  }
  return <LegacyStoragePage />
}
