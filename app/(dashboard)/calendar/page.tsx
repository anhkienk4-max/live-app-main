import { Suspense } from 'react'
import { CalendarWorkspace } from '@/components/features/calendar/CalendarWorkspace'
import '@/components/features/calendar/calendar-v40.css'

export default function CalendarPage() {
  return (
    <div className="calV40-route" data-testid="calendar-page">
      <Suspense fallback={<p role="status" className="calV40-status" data-route-readiness="pending">Đang tải lịch...</p>}>
        <CalendarWorkspace />
      </Suspense>
    </div>
  )
}
