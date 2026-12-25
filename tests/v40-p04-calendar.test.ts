import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import {
  buildDayEntries,
  computeMonthGridDates,
  computeWeekGridDates,
  formatTimeRangeWithNextDay,
  layoutWeekItems,
  resolveBrandPalette,
  resolveDaySessionRoleNames,
  resolveEventTone,
  weekScale,
} from '../lib/calendar/v40CalendarUtils.ts'
import type { Shift, ShiftRegistration, User } from '../lib/types/database.types.ts'

const makeShift = (overrides: Partial<Shift> = {}): Shift => ({
  id: 'shift-1',
  date: '2026-10-14',
  start_time: '09:00',
  end_time: '11:00',
  brand_id: 'brand-1',
  platform_id: 'plat-1',
  title: 'Morning Live',
  status: 'scheduled',
  required_host_count: 1,
  required_support_count: 1,
  required_technical_count: 0,
  created_at: '2026-10-01T00:00:00Z',
  updated_at: '2026-10-01T00:00:00Z',
  ...overrides,
})

test('V40 P04 pure utilities compute month/week grids, day entries, overnight carryover, and week stacking', () => {
  const anchor = new Date('2026-10-14T12:00:00')
  const monthCells = computeMonthGridDates(anchor)
  assert.equal(monthCells.length, 35)
  assert.equal(monthCells[0], '2026-09-27')
  assert.equal(monthCells[monthCells.length - 1], '2026-10-31')

  const weekCells = computeWeekGridDates(anchor)
  assert.equal(weekCells.length, 7)
  assert.equal(weekCells[0], '2026-10-11')
  assert.equal(weekCells[6], '2026-10-17')

  const normalShift = makeShift({ id: 'normal', date: '2026-10-14', start_time: '09:00', end_time: '12:00' })
  const overnightShift = makeShift({
    id: 'overnight',
    date: '2026-10-13',
    end_date: '2026-10-14',
    start_time: '22:00',
    end_time: '02:00',
    crosses_midnight: true,
  })
  const overlapShift = makeShift({ id: 'overlap', date: '2026-10-14', start_time: '10:00', end_time: '13:00' })

  const entriesOct14 = buildDayEntries([normalShift, overnightShift, overlapShift], '2026-10-14')
  assert.deepEqual(
    entriesOct14.map(e => ({ id: e.shift.id, start: e.start, end: e.end, continued: e.continued })),
    [
      { id: 'overnight', start: 0, end: 120, continued: true },
      { id: 'normal', start: 540, end: 720, continued: false },
      { id: 'overlap', start: 600, end: 780, continued: false },
    ],
  )

  const grouped = layoutWeekItems(entriesOct14, true)
  assert.ok(grouped.some(u => u.items.length >= 2 && u.start === 540 && u.end === 780))

  const expanded = layoutWeekItems(entriesOct14, false)
  const overlapUnits = expanded.filter(u => u.shift.id === 'normal' || u.shift.id === 'overlap')
  assert.equal(overlapUnits[0]?.lanes, 2)
  assert.notEqual(overlapUnits[0]?.lane, overlapUnits[1]?.lane)
})

test('V40 P04 pure helpers handle weekScale, event tone, brand palette, next-day formatting, and day-session role names', () => {
  assert.equal(weekScale(0, 'compact'), 0)
  assert.ok(Math.abs(weekScale(360, 'compact') - 50.4) < 1e-9)
  assert.ok(weekScale(1440, 'full') > weekScale(1440, 'compact'))

  assert.equal(resolveEventTone(makeShift({ status: 'live' }), true), 'live')
  assert.equal(resolveEventTone(makeShift({ status: 'scheduled' }), true), 'short')
  assert.equal(resolveEventTone(makeShift({ status: 'scheduled' }), false), 'planned')
  assert.equal(resolveEventTone(makeShift({ status: 'completed' }), false), 'done')

  assert.equal(formatTimeRangeWithNextDay(1380, 1560, 'vi'), '23:00 – 02:00 (+1 ngày)')
  assert.equal(formatTimeRangeWithNextDay(1380, 1560, 'en'), '23:00 – 02:00 (+1 day)')

  const palette = resolveBrandPalette('brand-1', { id: 'brand-1', name: 'Mars Wrigley', created_at: '', updated_at: '' })
  assert.equal(palette.initials, 'MW')

  const hostUser = { id: 'u1', full_name: 'Alice Host' } as User
  const regs: ShiftRegistration[] = [
    {
      id: 'r1',
      shift_id: 'shift-1',
      user_id: 'u1',
      operational_role: 'host',
      status: 'approved',
      source: 'self_registration',
      requested_at: '',
      created_at: '',
      updated_at: '',
    },
  ]
  assert.equal(resolveDaySessionRoleNames({ shift: makeShift(), registrations: regs, users: [hostUser], role: 'host' }), 'Alice Host')
})

test('V40 P04 Calendar page wires V40CalendarWorkspace and CSS with zero legacy imports or Node-breaking component CSS imports', () => {
  const page = readFileSync(join(process.cwd(), 'app/(dashboard)/calendar/page.tsx'), 'utf8')
  assert.match(page, /from '@\/components\/v40\/calendar\/V40CalendarWorkspace'/)
  assert.match(page, /import '@\/components\/v40\/calendar\/v40-calendar\.css'/)
  assert.doesNotMatch(page, /\bCalendarWorkspace\b|\bCalendarView\b|@\/components\/features\/calendar/)

  for (const dir of ['components/v40/calendar', 'lib/calendar']) {
    for (const file of readdirSync(join(process.cwd(), dir))) {
      if (!file.endsWith('.ts') && !file.endsWith('.tsx')) continue
      const content = readFileSync(join(process.cwd(), dir, file), 'utf8')
      assert.doesNotMatch(content, /import\s+['"][^'"]+\.css['"]/, `${dir}/${file} must not import CSS directly`)
    }
  }
})

test('V40 P04 exposes all 7 tabs and 6 views with official V40 navigation structure', () => {
  const workspace = readFileSync(join(process.cwd(), 'components/v40/calendar/V40CalendarWorkspace.tsx'), 'utf8')
  const toolbar = readFileSync(join(process.cwd(), 'components/v40/calendar/V40CalendarToolbar.tsx'), 'utf8')

  for (const tab of ['calendar', 'open', 'mine', 'attendance', 'notes', 'import', 'history']) {
    assert.ok(workspace.includes(`'${tab}'`), `Missing tab ${tab}`)
  }
  for (const view of ['month', 'week', 'day', 'list', 'table', 'cards']) {
    assert.ok(toolbar.includes(`value: '${view}'`), `Missing view ${view}`)
  }
})
