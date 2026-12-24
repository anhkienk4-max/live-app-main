// Set dates before the browser-only fixture store takes its initial snapshot.
import { mockShifts, mockUsers, mockBrands, mockSwapRequests } from '@/lib/services/mockData'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
const today = getCurrentBusinessDate()
for (const [i, shift] of mockShifts.entries()) {
  const date = new Date(today + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + [0, 0, 3, 4, -1, 5][i])
  shift.date = date.toISOString().slice(0, 10)
  shift.version = 1
  if (shift.id === 's1') shift.registration_locked = false
  shift.studio = ['Studio A', 'Studio B', 'Studio A', 'Studio C', 'Studio B', undefined][i]
}
for (const user of mockUsers) user.avatar_url = undefined

for (const brand of mockBrands) brand.logo_url = undefined
const hour = Number(
  new Intl.DateTimeFormat('en-GB', { hour: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()),
)
const live = mockShifts.find((s) => s.status === 'live')!
live.start_time = String(Math.max(0, hour - 1)).padStart(2, '0') + ':00'
live.end_time = String((hour + 2) % 24).padStart(2, '0') + ':00'

for (const request of mockSwapRequests) {
  request.mode = 'replacement'
  request.source_shift_id = request.shift_id
  request.source_registration_id = 'legacy-' + request.shift_id + '-host'
  // Keep a history entry without reserving the assignment for a pending PASS.
  request.status = 'cancelled'
  request.version = 2
  request.approval_history?.push({
    action: 'cancelled',
    actor_id: request.requester_id,
    from_status: 'pending',
    to_status: 'cancelled',
    source_registration_id: request.source_registration_id,
    at: request.updated_at,
  })
}
