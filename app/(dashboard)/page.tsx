import { isV40DemoPreviewMode } from '@/lib/auth/authMode'
import { V40DashboardPage } from '@/components/v40/dashboard/V40DashboardPage'
import { V40HomeScreen } from '@/components/v40/screens/V40HomeScreen'

export default function DashboardPage() {
  if (isV40DemoPreviewMode()) {
    return <V40HomeScreen />
  }
  return <div data-testid="dashboard-page"><V40DashboardPage /></div>
}
