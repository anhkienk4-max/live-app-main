import * as React from 'react'
import '@/components/v40/calendar/v40-calendar.css'
import { V40CalendarWorkspace } from '@/components/v40/calendar/V40CalendarWorkspace'

export default function CalendarPage() {
  return (
    <div className="ada-calendar-page min-w-0" data-testid="calendar-page">
      <React.Suspense fallback={<div className="p-4">Đang tải lịch...</div>}>
        <V40CalendarWorkspace />
      </React.Suspense>
    </div>
  )
}
