import assert from 'node:assert/strict'

const automaticStatusAt = snapshot => {
  const clock = Date.parse(snapshot.database_clock)
  if (clock >= Date.parse(snapshot.end_at)) return 'completed'
  if (clock >= Date.parse(snapshot.start_at)) return 'live'
  if (clock >= Date.parse(snapshot.registration_cutoff_at)) return 'preparing'
  return 'scheduled'
}
export async function advanceStrictShiftToLive({
  readSnapshot,
  updateStatus,
  awaitStartBoundary,
  onSnapshot = () => {},
}) {
  const snapshots = []
  const updates = []
  const read = async label => {
    const snapshot = await readSnapshot(label)
    assert.ok(snapshot, `COMBINED_STRICT_${label}_SHIFT_READBACK`)
    assert.ok(['auto', 'manual'].includes(snapshot.status_mode),
      `COMBINED_STRICT_${label}_STATUS_MODE_INVALID`)
    assert.ok(Number.isInteger(snapshot.version), `COMBINED_STRICT_${label}_VERSION_INVALID`)
    assert.equal(snapshot.effective_status,
      snapshot.status_mode === 'auto' ? automaticStatusAt(snapshot) : snapshot.status,
      `COMBINED_STRICT_${label}_EFFECTIVE_STATUS_MISMATCH`)
    snapshots.push(snapshot)
    onSnapshot(snapshot)
    return snapshot
  }

  const beforePreparation = await read('BEFORE_PREPARATION')
  const cutoffAt = Date.parse(beforePreparation.registration_cutoff_at)
  const startAt = Date.parse(beforePreparation.start_at)
  const endAt = Date.parse(beforePreparation.end_at)
  const segmentStartAt = Date.parse(beforePreparation.assigned_segment_start_at)
  const segmentEndAt = Date.parse(beforePreparation.assigned_segment_end_at)
  assert.ok(Number.isFinite(cutoffAt) && cutoffAt < startAt && startAt < endAt
    && segmentStartAt === startAt && startAt < segmentEndAt,
    'COMBINED_STRICT_SHIFT_BOUNDARIES_INVALID')
  assert.ok(Date.parse(beforePreparation.database_clock) >= cutoffAt,
    'COMBINED_STRICT_PREPARATION_BEFORE_CUTOFF')
  assert.ok(Date.parse(beforePreparation.database_clock) < startAt,
    'COMBINED_STRICT_PREPARATION_AT_OR_AFTER_START')
  assert.ok(['scheduled', 'preparing'].includes(beforePreparation.status),
    'COMBINED_STRICT_PREPARATION_SOURCE_STATUS_INVALID')

  if (beforePreparation.status === 'scheduled') {
    const receipt = await updateStatus('preparing', beforePreparation.version)
    updates.push({ status: 'preparing', expected_version: beforePreparation.version, receipt })
  }

  const prepared = await read('PREPARED_BEFORE_START')
  assert.equal(prepared.status, 'preparing', 'COMBINED_STRICT_PREPARING_NOT_PERSISTED')
  assert.ok(Date.parse(prepared.database_clock) < startAt,
    'COMBINED_STRICT_PREPARING_NOT_BEFORE_START')
  assert.ok(Date.parse(prepared.database_clock) < segmentEndAt,
    'COMBINED_STRICT_PREPARING_AFTER_ASSIGNED_SEGMENT')

  await awaitStartBoundary(startAt, segmentEndAt)

  const atStart = await read('AT_START_BOUNDARY')
  assert.ok(Date.parse(atStart.database_clock) >= startAt,
    'COMBINED_STRICT_START_BOUNDARY_NOT_REACHED')
  assert.ok(Date.parse(atStart.database_clock) < segmentEndAt,
    'COMBINED_STRICT_SEGMENT_ENDED_BEFORE_LIVE')
  assert.ok(['preparing', 'live'].includes(atStart.status),
    'COMBINED_STRICT_START_STATUS_INVALID')

  // The minute scheduler may already have advanced an auto-mode shift to live.
  // Never send a backwards live -> preparing request at the real start boundary.
  if (atStart.status === 'preparing') {
    const receipt = await updateStatus('live', atStart.version)
    updates.push({ status: 'live', expected_version: atStart.version, receipt })
  }

  const live = await read('LIVE_AFTER_START')
  assert.equal(live.status, 'live', 'COMBINED_STRICT_LIVE_NOT_PERSISTED')
  assert.ok(Date.parse(live.database_clock) >= startAt,
    'COMBINED_STRICT_LIVE_BEFORE_START')

  return {
    status_transition_receipts: snapshots.map(snapshot => ({
      label: snapshot.label,
      status: snapshot.status,
      effective_status: snapshot.effective_status,
      status_mode: snapshot.status_mode,
      version: snapshot.version,
      database_clock: snapshot.database_clock,
      registration_cutoff_at: snapshot.registration_cutoff_at,
      start_at: snapshot.start_at,
      end_at: snapshot.end_at,
      assigned_segment_start_at: snapshot.assigned_segment_start_at,
      assigned_segment_end_at: snapshot.assigned_segment_end_at,
      authenticated_member_readback: snapshot.authenticated_member_readback,
    })),
    updates,
  }
}
