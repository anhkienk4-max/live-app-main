import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { calendarAuthorityScope, calendarDataScope } from '../lib/utils/calendarRange.ts'
import { calendarTimeScope } from '../lib/utils/calendarFilters.ts'

test('calendar scopes normal views to their visible business dates', () => {
  const date = new Date('2026-10-14T12:00:00.000Z')
  assert.deepEqual(calendarDataScope('month', date, 'all'), {
    startDate: '2026-09-27', endDate: '2026-10-31', allTime: false,
  })
  assert.deepEqual(calendarDataScope('week', date, 'all'), {
    startDate: '2026-10-11', endDate: '2026-10-17', allTime: false,
  })
  assert.deepEqual(calendarDataScope('day', date, 'all'), {
    startDate: '2026-10-14', endDate: '2026-10-14', allTime: false,
  })
  assert.deepEqual(calendarDataScope('list', date, 'current_month'), {
    startDate: '2026-10-01', endDate: '2026-10-31', allTime: false,
  })
})

test('explicit list All Time and custom ranges retain their semantics', () => {
  const date = new Date('2026-10-14T12:00:00.000Z')
  assert.equal(calendarDataScope('list', date, 'all').allTime, true)
  assert.equal(calendarDataScope('month', date, 'all', '', '', true).allTime, true)
  assert.deepEqual(calendarDataScope('list', date, 'today', '', '', false, '2026-10-14'), {
    startDate: '2026-10-14', endDate: '2026-10-14', allTime: false,
  })
  assert.deepEqual(calendarDataScope('list', date, 'custom', '2026-09-30', '2026-10-01'), {
    startDate: '2026-09-30', endDate: '2026-10-01', allTime: false,
  })
  assert.deepEqual(calendarAuthorityScope({ startDate: '2026-09-30', endDate: '2026-10-01', allTime: false }), {
    startDate: '2026-09-29', endDate: '2026-10-02', allTime: false,
  })
})

test('Calendar uses bounded windows, on-demand reports and abort guards', () => {
  const source = readFileSync('lib/calendar/useCalendarData.ts', 'utf8')
  const workspace = readFileSync('components/v40/calendar/V40CalendarWorkspace.tsx', 'utf8')
  assert.match(source, /readCalendarWindow\(filters, controller\.signal, first =>/)
  assert.match(source, /if \(version !== requestVersion\.current \|\| controller\.signal\.aborted\) return/)
  assert.match(source, /if \(!dayReportIds\) return/)
  assert.match(source, /setLoadingMore\(true\)/)
  assert.match(source, /setWindowComplete\(false\)/)
  assert.match(source, /setWindowComplete\(true\)/)
  assert.match(workspace, /bulkApprovalDisabled=\{bulkApprovalLoading \|\| loadingMore \|\| !windowComplete \|\| loadedKey !== requestKey\}/)
  assert.doesNotMatch(source, /shiftService\.getAllComplete\(\)|shiftRegistrationService\.getAll\(\)/)
  assert.doesNotMatch(workspace, /shiftService\.getAllComplete\(\)|shiftRegistrationService\.getAll\(\)/)
})

test('invalid custom dates from shared URLs cannot crash or expand the Calendar range', () => {
  const date = new Date('2026-10-14T12:00:00.000Z')
  for (const value of ['2026-02-30', 'bad', '2026-1-01', '2026-10-15T00:00:00Z']) {
    assert.equal(calendarTimeScope('custom', date, value, '2026-12-31').valid, false)
    const scope = calendarDataScope('day', date, 'custom', value, '2026-12-31')
    assert.deepEqual(scope, { startDate: '2026-10-14', endDate: '2026-10-14', allTime: false })
    assert.doesNotThrow(() => calendarAuthorityScope(scope))
  }
})
