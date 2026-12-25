import { isV40DemoPreviewMode } from '@/lib/auth/authMode'
import { ShiftList } from '@/components/features/shifts/ShiftList'
import { V40ShiftsScreen } from '@/components/v40/screens/V40ShiftsScreen'

export default function ShiftsPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <div className="min-w-0" data-testid="shifts-page">
        <V40ShiftsScreen />
      </div>
    )
  }
  return (
    <div className="min-w-0" data-testid="shifts-page">
      <ShiftList />
    </div>
  )
}
