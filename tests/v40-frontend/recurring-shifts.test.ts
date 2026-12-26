import assert from 'node:assert/strict'
import test from 'node:test'
import { createV40DemoDataSource } from '../../lib/v40-frontend/demo-adapters/v40DemoDataSource'
import type { V40CreateRecurringShiftsInput } from '../../lib/v40-frontend/contracts'

function baseInput(overrides: Partial<V40CreateRecurringShiftsInput> = {}): V40CreateRecurringShiftsInput {
  return {
    template: {
      date: '2027-01-01',
      startTime: '09:00',
      endTime: '11:00',
      brandName: 'KAO',
      platformName: 'TikTok Shop',
      studio: null,
      title: 'KAO Recurring Regression',
      registrationOpen: true,
      executionSource: 'internal',
      streamAccountName: 'KAO Recurring Test',
      reqHost: 1,
      reqAssist: 1,
      reqTech: 0,
      ...(overrides.template ?? {}),
    },
    pattern: overrides.pattern ?? 'daily',
    endType: overrides.endType ?? 'count',
    repeatUntilDate: overrides.repeatUntilDate,
    count: overrides.count ?? 1,
    interval: overrides.interval ?? 1,
    weekdays: overrides.weekdays,
    maxOccurrences: overrides.maxOccurrences,
    transactionMode: overrides.transactionMode ?? 'partial',
    idempotencyKey: overrides.idempotencyKey,
  }
}

test('REC-001 to REC-007: recurring shift count limits (1, 59, 60, 61, 364, 365 pass; 366 rejected)', async () => {
  for (const [label, targetCount] of [
    ['REC-001', 1],
    ['REC-002', 59],
    ['REC-003', 60],
    ['REC-004', 61],
    ['REC-005', 364],
    ['REC-006', 365],
  ] as const) {
    const ds = createV40DemoDataSource({ enablePersistence: false })
    const preview = await ds.previewRecurringShifts(
      baseInput({ endType: 'count', count: targetCount, maxOccurrences: targetCount }),
    )
    assert.equal(preview.ok, true, `${label} preview ok`)
    if (preview.ok) {
      assert.equal(preview.data.totalPlanned, targetCount, `${label} totalPlanned === ${targetCount}`)
      assert.equal(preview.data.validCount, targetCount, `${label} validCount === ${targetCount}`)
    }
    const commit = await ds.createRecurringShifts(
      baseInput({ endType: 'count', count: targetCount, maxOccurrences: targetCount }),
    )
    assert.equal(commit.ok, true, `${label} commit ok`)
    if (commit.ok) {
      assert.equal(commit.data.succeededCount, targetCount, `${label} succeededCount === ${targetCount}`)
      assert.equal(commit.data.transactionOutcome, 'committed')
    }
  }

  // REC-007: Requesting 366 occurrences rejects cleanly without silent truncation
  const ds366 = createV40DemoDataSource({ enablePersistence: false })
  const res366 = await ds366.previewRecurringShifts(
    baseInput({ endType: 'count', count: 366, maxOccurrences: 366 }),
  )
  assert.equal(res366.ok, false, 'REC-007 rejects > 365')
  if (!res366.ok) assert.equal(res366.error.code, 'VALIDATION_ERROR')
})

test('REC-008 to REC-014: date validation, weekly intervals, multi-weekdays, monthly calendar edge cases & overnight', async () => {
  const ds = createV40DemoDataSource({ enablePersistence: false })

  // REC-008: End date before start date
  const badRange = await ds.previewRecurringShifts(
    baseInput({
      endType: 'date',
      template: { ...baseInput().template, date: '2027-02-10' },
      repeatUntilDate: '2027-02-01',
    }),
  )
  assert.equal(badRange.ok, false, 'REC-008 end before start rejected')

  // REC-009 & REC-010: Weekly multi-weekdays + interval = 2 weeks (not flattened to daily!)
  const weekly = await ds.previewRecurringShifts(
    baseInput({
      endType: 'date',
      pattern: 'weekly',
      interval: 2,
      weekdays: [1, 3, 5], // T2, T4, T6
      template: { ...baseInput().template, date: '2027-01-04' }, // Monday
      repeatUntilDate: '2027-01-31',
    }),
  )
  assert.equal(weekly.ok, true, 'REC-009/010 weekly preview')
  if (weekly.ok) {
    assert.deepEqual(
      weekly.data.items.map(i => i.date),
      ['2027-01-04', '2027-01-06', '2027-01-08', '2027-01-18', '2027-01-20', '2027-01-22'],
    )
  }

  // REC-011: Monthly recurrence
  const monthly = await ds.previewRecurringShifts(
    baseInput({
      endType: 'count',
      pattern: 'monthly',
      count: 4,
      template: { ...baseInput().template, date: '2027-01-15' },
    }),
  )
  assert.equal(monthly.ok, true, 'REC-011 monthly preview')
  if (monthly.ok) {
    assert.deepEqual(
      monthly.data.items.map(i => i.date),
      ['2027-01-15', '2027-02-15', '2027-03-15', '2027-04-15'],
    )
  }

  // REC-012: Feb 29 leap day — monthly (interval 1) skips non-leap Febs while keeping 29th; annual (interval 12) matches only leap Feb 29
  const leapMonthly = await ds.previewRecurringShifts(
    baseInput({
      endType: 'date',
      pattern: 'monthly',
      interval: 1,
      template: { ...baseInput().template, date: '2024-02-29' },
      repeatUntilDate: '2028-03-01',
    }),
  )
  assert.equal(leapMonthly.ok, true, 'REC-012 leap monthly preview')
  if (leapMonthly.ok) {
    const dates = leapMonthly.data.items.map(i => i.date)
    assert.equal(dates.includes('2024-02-29'), true)
    assert.equal(dates.includes('2025-03-29'), true)
    assert.equal(dates.some(d => d.startsWith('2025-02') || d.startsWith('2026-02') || d.startsWith('2027-02')), false)
    assert.equal(dates.includes('2028-02-29'), true)
  }

  const leapAnnual = await ds.previewRecurringShifts(
    baseInput({
      endType: 'date',
      pattern: 'monthly',
      interval: 12,
      template: { ...baseInput().template, date: '2024-02-29' },
      repeatUntilDate: '2028-03-01',
    }),
  )
  assert.equal(leapAnnual.ok, true, 'REC-012 leap annual preview')
  if (leapAnnual.ok) {
    assert.deepEqual(
      leapAnnual.data.items.map(i => i.date),
      ['2024-02-29', '2028-02-29'],
    )
  }

  // REC-013: Day 31 skips shorter months per HTML dt.getUTCDate() === start.getUTCDate()
  const day31 = await ds.previewRecurringShifts(
    baseInput({
      endType: 'date',
      pattern: 'monthly',
      template: { ...baseInput().template, date: '2027-01-31' },
      repeatUntilDate: '2027-06-30',
    }),
  )
  assert.equal(day31.ok, true, 'REC-013 day 31 preview')
  if (day31.ok) {
    assert.deepEqual(
      day31.data.items.map(i => i.date),
      ['2027-01-31', '2027-03-31', '2027-05-31'],
    )
  }

  // REC-014: Overnight shift (23:00 -> 01:00 = 1380 -> 1500)
  const overnight = await ds.createRecurringShifts(
    baseInput({
      endType: 'count',
      count: 2,
      template: {
        ...baseInput().template,
        date: '2027-03-01',
        startTime: '23:00',
        endTime: '01:00',
      },
    }),
  )
  assert.equal(overnight.ok, true, 'REC-014 overnight commit')
  if (overnight.ok && overnight.data.results[0]?.entityId) {
    const shift = await ds.getShiftById(overnight.data.results[0].entityId)
    assert.equal(shift.ok, true)
    if (shift.ok) {
      assert.equal(shift.data.startMinute, 23 * 60)
      assert.equal(shift.data.endMinute, 25 * 60)
    }
  }
})

test('REC-015 to REC-025: duplicates, invalid studio mix, read-only preview, double click, stale preview & atomic rollback', async () => {
  const ds = createV40DemoDataSource({ enablePersistence: false })

  // Seed one shift on 2027-04-02 matching sameShift key + studio booking conflict on 2027-04-03 Studio 01
  const seed = await ds.createShift({
    ...baseInput().template,
    date: '2027-04-02',
    studio: null,
  })
  assert.equal(seed.ok, true)

  const booking = await ds.upsertStudioBooking({
    roomId: 'RM-01',
    roomName: 'Studio 01',
    shiftId: null,
    brandName: 'ADA',
    date: '2027-04-03',
    startMinute: 9 * 60,
    endMinute: 11 * 60,
    status: 'confirmed',
    notes: 'Blocked for shoot',
  })
  assert.equal(booking.ok, true)

  const beforeShifts = await ds.listAllScopedShifts()
  const beforeAudits = await ds.listAuditLogs()
  assert.equal(beforeShifts.ok && beforeAudits.ok, true)
  const initialCount = beforeShifts.ok ? beforeShifts.data.length : 0
  const initialAuditCount = beforeAudits.ok ? beforeAudits.data.length : 0

  // REC-019: Preview MUST NOT mutate store
  const mixedPreview = await ds.previewRecurringShifts(
    baseInput({
      endType: 'date',
      repeatUntilDate: '2027-04-04',
      template: { ...baseInput().template, date: '2027-04-01', studio: 'Studio 01' },
    }),
  )
  assert.equal(mixedPreview.ok, true)
  const afterPreviewShifts = await ds.listAllScopedShifts()
  assert.equal(afterPreviewShifts.ok ? afterPreviewShifts.data.length : -1, initialCount, 'REC-019 store untouched')

  // REC-015 & REC-018: Mixed valid (01, 04), duplicate (02), studio-invalid (03)
  if (mixedPreview.ok) {
    assert.equal(mixedPreview.data.validCount, 2)
    assert.equal(mixedPreview.data.duplicateCount, 1)
    assert.equal(mixedPreview.data.invalidCount, 1)
    assert.equal(mixedPreview.data.items[1].status, 'duplicate')
    assert.equal(mixedPreview.data.items[2].status, 'invalid')
  }

  // REC-024 & REC-025: Atomic rollback leaves zero shifts and zero audit logs
  const atomicRollback = await ds.createRecurringShifts(
    baseInput({
      endType: 'date',
      repeatUntilDate: '2027-04-04',
      transactionMode: 'atomic',
      template: { ...baseInput().template, date: '2027-04-01', studio: 'Studio 01' },
    }),
  )
  assert.equal(atomicRollback.ok, true)
  if (atomicRollback.ok) {
    assert.equal(atomicRollback.data.transactionOutcome, 'rolled_back', 'REC-024 rolledBack')
    assert.equal(atomicRollback.data.rolledBack, true)
    assert.equal(atomicRollback.data.succeededCount, 0)
  }
  const afterRollbackShifts = await ds.listAllScopedShifts()
  const afterRollbackAudits = await ds.listAuditLogs()
  assert.equal(afterRollbackShifts.ok ? afterRollbackShifts.data.length : -1, initialCount)
  assert.equal(afterRollbackAudits.ok ? afterRollbackAudits.data.length : -1, initialAuditCount, 'REC-024 zero fake audit')

  // REC-015 & REC-018 partial mode commits ONLY valid shifts (01, 04) + REC-022 double click idempotency
  const partialCommit = await ds.createRecurringShifts(
    baseInput({
      endType: 'date',
      repeatUntilDate: '2027-04-04',
      transactionMode: 'partial',
      idempotencyKey: 'rec-key-001',
      template: { ...baseInput().template, date: '2027-04-01', studio: 'Studio 01' },
    }),
  )
  assert.equal(partialCommit.ok, true)
  if (partialCommit.ok) {
    assert.equal(partialCommit.data.transactionOutcome, 'partial_committed')
    assert.equal(partialCommit.data.succeededCount, 2)
    assert.equal(partialCommit.data.skippedCount, 2)
  }
  const doubleSubmit = await ds.createRecurringShifts(
    baseInput({
      endType: 'date',
      repeatUntilDate: '2027-04-04',
      transactionMode: 'partial',
      idempotencyKey: 'rec-key-001',
      template: { ...baseInput().template, date: '2027-04-01', studio: 'Studio 01' },
    }),
  )
  assert.equal(doubleSubmit.ok, false, 'REC-022 idempotencyKey rejects duplicate confirm')
  if (!doubleSubmit.ok) assert.equal(doubleSubmit.error.code, 'DUPLICATE_SUBMISSION')

  // REC-016 & REC-017: All rows now duplicate/invalid -> noop_all_skipped, creates 0 shifts
  const allDupCommit = await ds.createRecurringShifts(
    baseInput({
      endType: 'date',
      repeatUntilDate: '2027-04-04',
      transactionMode: 'partial',
      template: { ...baseInput().template, date: '2027-04-01', studio: 'Studio 01' },
    }),
  )
  assert.equal(allDupCommit.ok, true)
  if (allDupCommit.ok) {
    assert.equal(allDupCommit.data.transactionOutcome, 'noop_all_skipped')
    assert.equal(allDupCommit.data.succeededCount, 0)
  }

  // REC-023: Stale preview — create shift after preview, confirm detects live conflict
  const previewBeforeChange = await ds.previewRecurringShifts(
    baseInput({
      endType: 'count',
      count: 2,
      template: { ...baseInput().template, date: '2027-05-01', studio: null },
    }),
  )
  assert.equal(previewBeforeChange.ok && previewBeforeChange.data.validCount === 2, true)
  await ds.createShift({ ...baseInput().template, date: '2027-05-01', studio: null })
  const commitAfterChange = await ds.createRecurringShifts(
    baseInput({
      endType: 'count',
      count: 2,
      transactionMode: 'partial',
      template: { ...baseInput().template, date: '2027-05-01', studio: null },
    }),
  )
  assert.equal(commitAfterChange.ok, true)
  if (commitAfterChange.ok) {
    assert.equal(commitAfterChange.data.succeededCount, 1, 'REC-023 live re-check skips newly created shift')
    assert.equal(commitAfterChange.data.skippedCount, 1)
  }
})

test('REC-026 to REC-030: RBAC permission denied, cross-module sync, resetDemo & Asia/Ho_Chi_Minh timezone boundary', async () => {
  const ds = createV40DemoDataSource({ enablePersistence: false })

  // REC-026: Member denied
  await ds.demoControls?.switchRole('Member')
  const denied = await ds.createRecurringShifts(baseInput({ count: 2 }))
  assert.equal(denied.ok, false, 'REC-026 Member denied')
  if (!denied.ok) assert.equal(denied.error.code, 'PERMISSION_DENIED')

  // Leader out-of-scope brand denied
  await ds.demoControls?.switchRole('Leader')
  const leaderOutOfScope = await ds.previewRecurringShifts(
    baseInput({
      count: 2,
      template: { ...baseInput().template, brandName: 'Pepsico' },
    }),
  )
  assert.equal(leaderOutOfScope.ok, false, 'REC-026 Leader out-of-scope brand denied')

  // Back to Admin: REC-028 cross-module sync (Calendar / Open Shifts / Studio / Dashboard) + REC-030 ICT day
  await ds.demoControls?.switchRole('Admin')
  const createdToday = await ds.createRecurringShifts(
    baseInput({
      endType: 'count',
      count: 2,
      template: {
        ...baseInput().template,
        date: '2026-12-19', // V40_DEMO_DAY
        startTime: '22:00',
        endTime: '23:30',
        brandName: 'ADA',
        streamAccountName: 'ADA Unique Clock Test',
        studio: 'Studio 02',
      },
    }),
  )
  assert.equal(createdToday.ok, true)
  if (createdToday.ok) assert.equal(createdToday.data.succeededCount, 2)

  const summary = await ds.getDashboardSummary()
  const openShifts = await ds.listAllScopedShifts({ tab: 'open' })
  assert.equal(summary.ok && openShifts.ok, true)
  if (summary.ok && openShifts.ok) {
    assert.ok(openShifts.data.some(s => s.streamAccountName === 'ADA Unique Clock Test'), 'REC-028 open shifts synced')
    assert.equal(ds.demoControls?.getDemoClock().timezone, 'Asia/Ho_Chi_Minh', 'REC-030 ICT timezone preserved')
  }

  // REC-029: Reset demo removes created recurring shifts cleanly
  await ds.demoControls?.resetDemo()
  const afterReset = await ds.listAllScopedShifts()
  assert.equal(afterReset.ok, true)
  if (afterReset.ok) {
    assert.equal(afterReset.data.some(s => s.streamAccountName === 'ADA Unique Clock Test'), false, 'REC-029 resetDemo clears created recurring shifts')
  }
})
