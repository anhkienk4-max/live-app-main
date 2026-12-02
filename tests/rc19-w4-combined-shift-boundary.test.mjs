import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advanceStrictShiftToLive } from './rc19-w4-combined-shift-boundary.mjs'

const time = {
  cutoff: '2026-12-02T08:00:00.000Z',
  start: '2026-12-02T10:00:00.000Z',
  end: '2026-12-02T12:02:00.000Z',
}

function makeSnapshot(status, statusMode, version, databaseClock, label) {
  const automaticStatus = Date.parse(databaseClock) >= Date.parse(time.end) ? 'completed'
    : Date.parse(databaseClock) >= Date.parse(time.start) ? 'live'
      : Date.parse(databaseClock) >= Date.parse(time.cutoff) ? 'preparing' : 'scheduled'
  return {
    label,
    status,
    status_mode: statusMode,
    version,
    registration_cutoff_at: time.cutoff,
    start_at: time.start,
    end_at: time.end,
    assigned_segment_start_at: time.start,
    assigned_segment_end_at: '2026-12-02T12:02:00.000Z',
    database_clock: databaseClock,
    effective_status: statusMode === 'auto' ? automaticStatus : status,
  }
}

test('prepares after cutoff before start and uses valid preparing → live transitions', async () => {
  let current = makeSnapshot('scheduled', 'auto', 1, '2026-12-02T08:01:00.000Z', 'initial')
  const updates = []
  const result = await advanceStrictShiftToLive({
    readSnapshot: async label => ({ ...current, label }),
    updateStatus: async (status, expectedVersion) => {
      updates.push({ from: current.status, to: status, expectedVersion })
      assert.equal(expectedVersion, current.version)
      current = makeSnapshot(status, 'manual', current.version + 1,
        status === 'preparing' ? '2026-12-02T08:01:01.000Z' : '2026-12-02T10:00:01.000Z', 'updated')
    },
    awaitStartBoundary: async (startAt, segmentEndAt) => {
      assert.equal(startAt, Date.parse(time.start))
      assert.equal(segmentEndAt, Date.parse('2026-12-02T12:02:00.000Z'))
      assert.equal(current.status, 'preparing')
      assert.ok(Date.parse(current.database_clock) < Date.parse(time.start))
      current = makeSnapshot('preparing', 'manual', current.version, '2026-12-02T10:00:00.100Z', 'boundary')
    },
  })
  assert.deepEqual(updates.map(({ from, to }) => [from, to]), [
    ['scheduled', 'preparing'], ['preparing', 'live'],
  ])
  assert.equal(result.status_transition_receipts.at(-1).status, 'live')
})
test('does not regress a scheduler-advanced live shift to preparing at start boundary', async () => {
  let current = makeSnapshot('preparing', 'auto', 4, '2026-12-02T09:59:00.000Z', 'initial')
  const updates = []
  const result = await advanceStrictShiftToLive({
    readSnapshot: async label => ({ ...current, label }),
    updateStatus: async (status, expectedVersion) => {
      updates.push({ status, expectedVersion })
      current = makeSnapshot(status, 'manual', current.version + 1, '2026-12-02T10:00:01.000Z', 'updated')
    },
    awaitStartBoundary: async () => {
      current = makeSnapshot('live', 'auto', current.version + 1, '2026-12-02T10:00:00.100Z', 'scheduler')
    },
  })
  assert.deepEqual(updates, [])
  assert.equal(result.status_transition_receipts.at(-2).status, 'live')
  assert.equal(result.status_transition_receipts.at(-2).effective_status, 'live')
})

test('fails closed when persisted status is live before scheduled start', async () => {
  const current = makeSnapshot('live', 'auto', 7, '2026-12-02T09:59:59.000Z', 'early-live')
  await assert.rejects(() => advanceStrictShiftToLive({
    readSnapshot: async label => ({ ...current, label }),
    updateStatus: async () => assert.fail('unexpected lifecycle write'),
    awaitStartBoundary: async () => assert.fail('unexpected wait'),
  }), /COMBINED_STRICT_PREPARATION_SOURCE_STATUS_INVALID/u)
})
