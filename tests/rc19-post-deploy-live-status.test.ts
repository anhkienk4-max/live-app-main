import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isWithinLiveWindow, isOverdueManualLive, nextScheduledLive, summarizeStaffing } from '../lib/ui/dashboard-live-status'
import type { Shift, ShiftStaffingSummary } from '../lib/types/database.types'

const shift = (overrides: Partial<Shift> = {}) => ({
  date: '2026-12-18', start_time: '22:00', end_time: '02:00', timezone: 'Asia/Ho_Chi_Minh',
  status: 'live', status_mode: 'auto', ...overrides,
}) as Shift

test('live window respects business timezone, overnight and exclusive end', () => {
  const overnight = shift()
  assert.equal(isWithinLiveWindow(overnight, Date.parse('2026-12-18T17:00:00Z')), true)
  assert.equal(isWithinLiveWindow(overnight, Date.parse('2026-12-18T19:00:00Z')), false)
  assert.equal(isWithinLiveWindow(overnight, Date.parse('2026-12-18T19:00:00Z') - 1), true)
})

test('manual live after end is flagged without changing the stored status', () => {
  const manual = shift({ status_mode: 'manual' })
  const now = Date.parse('2026-12-18T19:00:00Z')
  assert.equal(isOverdueManualLive(manual, now), true)
  assert.equal(isOverdueManualLive(shift({ status_mode: 'manual', status: 'paused' }), now), false)
  assert.equal(isOverdueManualLive(shift({ status_mode: 'manual', status: 'cancelled' }), now), false)
  assert.equal(manual.status, 'live')
})

test('next shift includes preparing and future dates and excludes elapsed shifts', () => {
  const early = shift({ status: 'scheduled', start_at: '2026-12-18T10:00:00Z' })
  const next = shift({ status: 'preparing', start_at: '2026-12-19T13:00:00Z' })
  const later = shift({ status: 'scheduled', start_at: '2026-12-20T13:00:00Z' })
  assert.equal(nextScheduledLive([later, early, next], Date.parse('2026-12-18T12:00:00Z')), next)
})

test('staffing uses role capacity and preserves unavailable projections', () => {
  const rows = [{ required: 2, approved: 1 }, { required: 1, approved: 3 }] as ShiftStaffingSummary[]
  assert.deepEqual(summarizeStaffing([rows]), { required: 3, filled: 2, missing: 1, pct: 67 })
  assert.equal(summarizeStaffing([rows, undefined]), null)
  assert.equal(summarizeStaffing([[]]), null)
})
