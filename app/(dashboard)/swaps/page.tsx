import { Suspense } from 'react'
import { SwapRequestList } from '@/components/features/swaps/SwapRequestList'

export default function SwapsPage() {
  return <Suspense fallback={<p role="status">Đang tải yêu cầu đổi ca…</p>}>
    <SwapRequestList />
  </Suspense>
}
