import assert from 'node:assert/strict'
import { test } from 'node:test'
import { seedTemporalAgencyFixture, seedTemporalAttendanceFixture } from './rc19-w4-temporal-agency-fixture.mjs'

test('temporal fixture rejects non-disposable database before any service write', async () => {
  let called = false
  const service = { from() { called = true; throw new Error('unexpected service write') } }
  const args = { databaseContainer: 'production', marker: 'RC19_W4_APPLICATION_1_1', shiftId: 'shift1',
    staffId: 'staff1', assignmentId: 'assignment1', start: '2026-11-12T00:00:00.000Z', end: '2026-11-12T01:00:00.000Z' }
  assert.throws(() => seedTemporalAgencyFixture({ ...args, brandId: 'brand_tpay_01234567890123456789',
    shiftDate: '2026-11-12', actorIds: ['tpay_a', 'tpay_b'] }))
  await assert.rejects(seedTemporalAttendanceFixture({ ...args, service }))
  assert.equal(called, false)
})
