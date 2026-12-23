import * as React from 'react'
import { CalendarWorkspace } from '@/components/features/calendar/CalendarWorkspace'

export default function CalendarPage() {
  return (
    <div className="ada-calendar-page min-w-0" data-testid="calendar-page">
      <React.Suspense fallback={<div className="p-4">Đang tải lịch...</div>}>
        <CalendarWorkspace />
      </React.Suspense>
    </div>
  )
}
