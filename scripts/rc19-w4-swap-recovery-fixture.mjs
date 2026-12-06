import assert from 'node:assert/strict'

// Synthetic schedule only. Match the canonical Agency fixture's effective-from
// rule (shift business midnight minus one day), without changing that helper or
// temporal authorization. Tomorrow's 07:00 ICT is always >7h ahead and its
// membership is already effective at the real runtime clock.
export function recoveryShiftSchedule(clock) {
  const instant = Date.parse(clock)
  assert.ok(Number.isFinite(instant), 'RECOVERY_CLOCK_INVALID')
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(instant + 86400000)).map(part => [part.type, part.value]))
  const date = parts.year + '-' + parts.month + '-' + parts.day
  const start = new Date(date + 'T07:00:00+07:00').toISOString()
  const end = new Date(date + 'T08:00:00+07:00').toISOString()
  const membershipFrom = new Date(Date.parse(date + 'T00:00:00+07:00') - 86400000).toISOString()
  assert.ok(Date.parse(membershipFrom) <= instant, 'RECOVERY_MEMBERSHIP_NOT_YET_EFFECTIVE')
  assert.ok(Date.parse(start) - instant > 2 * 3600000, 'RECOVERY_LEAD_TIME_INVALID')
  return { business_date: date, start_at: start, end_at: end, membership_effective_from: membershipFrom }
}
