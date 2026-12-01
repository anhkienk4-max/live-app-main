import assert from 'node:assert/strict'
import test from 'node:test'
import { recoveryShiftSchedule } from '../scripts/rc19-w4-swap-recovery-fixture.mjs'

for (const [clock, expected] of [
  ['2026-12-01T06:21:00Z', '2026-12-02'],
  ['2026-12-01T16:59:59Z', '2026-12-02'],
  ['2026-12-01T17:00:00Z', '2026-12-03'],
  ['2026-12-31T17:00:00Z', '2027-01-02'],
  ['2028-02-28T17:00:00Z', '2028-03-01'],
]) test('real ICT clock ' + clock + ': future segment with already-effective Agency membership', () => {
  const result = recoveryShiftSchedule(clock)
  assert.equal(result.business_date, expected)
  assert.equal(result.start_at, new Date(expected + 'T07:00:00+07:00').toISOString())
  assert.equal(Date.parse(result.end_at) - Date.parse(result.start_at), 3600000)
  assert.ok(Date.parse(result.start_at) - Date.parse(clock) > 2 * 3600000)
  assert.ok(Date.parse(result.membership_effective_from) <= Date.parse(clock))
})

test('original two-days-ahead schedule cannot satisfy canonical current-membership fixture readback', () => {
  const clock = '2026-12-01T06:21:00Z'
  const oldFrom = Date.parse('2026-12-03T00:00:00+07:00') - 86400000
  assert.ok(oldFrom > Date.parse(clock))
  assert.ok(Date.parse(recoveryShiftSchedule(clock).membership_effective_from) <= Date.parse(clock))
})

test('invalid runtime clock never produces a schedule', () => {
  assert.throws(() => recoveryShiftSchedule('invalid'), /RECOVERY_CLOCK_INVALID/)
})
