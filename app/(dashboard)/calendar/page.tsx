import * as React from 'react'
import { isV40DemoPreviewMode } from '@/lib/auth/authMode'
import { CalendarWorkspace } from '@/components/features/calendar/CalendarWorkspace'
import { V40CalendarScreen } from '@/components/v40/screens/V40CalendarScreen'

export default function CalendarPage() {
  if (isV40DemoPreviewMode()) {
    return (
      <div className="ada-calendar-page min-w-0" data-testid="calendar-page">
        <React.Suspense fallback={<div className="p-4">Đang tải lịch...</div>}>
          <V40CalendarScreen />
        </React.Suspense>
      </div>
    )
  }
  return (
    <div className="ada-calendar-page min-w-0" data-testid="calendar-page">
      <React.Suspense fallback={<div className="p-4">Đang tải lịch...</div>}>
        <CalendarWorkspace />
      </React.Suspense>
    </div>
  )
}
