import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Shift, ShiftRegistration, User } from '@/lib/types/database.types'
import { reviewAssignmentLabel, reviewAssignmentTime, reviewSegmentCapacity } from '@/lib/utils/registrationReview'
import { resolveRegistrationCta, runEligibleRegistration, resolveSegmentRegistrationCta, type RegistrationSegment, type RegistrationCtaState } from '@/lib/utils/shiftRegistration'

const user: User = {
  id: 'member-1',
  email: 'member@example.com',
  full_name: 'Member',
  role: 'staff',
  system_permission: 'member',
  operational_roles: ['host', 'support'],
  status: 'active',
  join_date: '2026-01-01',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
}

const shift = (overrides: Partial<Shift> = {}): Shift => ({
  id: 'shift-1',
  date: '2026-08-28',
  start_time: '10:00',
  end_time: '12:00',
  brand_id: 'brand-1',
  platform_id: 'platform-1',
  status: 'scheduled',
  required_host_count: 1,
  required_support_count: 1,
  required_technical_count: 1,
  registration_locked: false,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  ...overrides,
})

const registration = (overrides: Partial<ShiftRegistration> = {}): ShiftRegistration => ({
  id: 'registration-1',
  shift_id: 'shift-1',
  user_id: 'member-1',
  operational_role: 'host',
  status: 'pending',
  source: 'self_registration',
  requested_at: '2026-08-27T00:00:00.000Z',
  created_at: '2026-08-27T00:00:00.000Z',
  updated_at: '2026-08-27T00:00:00.000Z',
  ...overrides,
})

const stateFor = (target: Shift, role: 'host' | 'support' | 'technical', registrations: ShiftRegistration[] = [], allShifts: Shift[] = [target]) =>
  resolveRegistrationCta({
    allShifts,
    now: new Date('2026-08-27T12:00:00.000Z'),
    registrations,
    shift: target,
    user,
  }).find(state => state.role === role)!.state

test('shift registration eligibility', async (t) => {
  await t.test('allows a future eligible registration', () => {
    assert.equal(stateFor(shift(), 'host'), 'eligible')
  })

  await t.test('closes started and past shifts', () => {
    assert.equal(stateFor(shift({ date: '2026-08-27', start_time: '08:00', end_time: '10:00' }), 'host'), 'closed')
    assert.equal(stateFor(shift({ date: '2026-08-26', start_time: '10:00', end_time: '12:00' }), 'host'), 'closed')
  })

  await t.test('reports full capacity, pending, and approved states', () => {
    assert.equal(stateFor(shift(), 'host', [registration({ id: 'other', user_id: 'other-user', status: 'approved' })]), 'full')
    assert.equal(stateFor(shift(), 'host', [registration()]), 'pending')
    assert.equal(stateFor(shift(), 'host', [registration({ status: 'approved' })]), 'approved')
  })

  await t.test('reports overlap conflicts and preserves role eligibility', () => {
    const overlapping = shift({ id: 'shift-2', start_time: '11:00', end_time: '13:00' })
    assert.equal(stateFor(overlapping, 'host', [registration({ shift_id: 'shift-1', status: 'approved' })], [shift(), overlapping]), 'conflict')
    assert.equal(stateFor(shift(), 'technical'), 'not_eligible')
  })

  await t.test('preserves conflicts across business-date and month boundaries', () => {
    const sep30 = shift({ id: 'sep-30', date: '2026-09-30', start_time: '23:00', end_time: '01:00' })
    const oct1 = shift({ id: 'oct-1', date: '2026-10-01', start_time: '00:30', end_time: '02:00' })
    assert.equal(stateFor(oct1, 'host', [registration({ shift_id: sep30.id, status: 'approved' })], [sep30, oct1]), 'conflict')
    assert.equal(stateFor(sep30, 'host', [registration({ shift_id: oct1.id, status: 'approved' })], [sep30, oct1]), 'conflict')
  })

  await t.test('closes locked and cutoff-passed shifts', () => {
    assert.equal(stateFor(shift({ registration_locked: true }), 'host'), 'closed')
    assert.equal(stateFor(shift({ registration_cutoff_at: '2026-08-26T23:59:00.000Z' }), 'host'), 'closed')
  })
})

test('only an eligible canonical role state can execute registration', async () => {
  const calls: string[] = []
  const register = async (role: 'host' | 'support' | 'technical') => { calls.push(role) }

  assert.equal(await runEligibleRegistration({ role: 'host', state: 'eligible' }, register), true)
  for (const state of ['full', 'conflict', 'closed', 'not_eligible', 'pending', 'approved'] satisfies RegistrationCtaState[]) {
    assert.equal(await runEligibleRegistration({ role: 'support', state }, register), false)
  }
  assert.deepEqual(calls, ['host'])
})

test('registration surfaces expose one permission-gated role dialog backed by canonical state and capacity', () => {
  const root = resolve(process.cwd())
  const actions = readFileSync(resolve(root, 'components/features/calendar/ShiftRegistrationActions.tsx'), 'utf8')
  const board = readFileSync(resolve(root, 'components/features/calendar/ShiftRegistrationBoard.tsx'), 'utf8')

  assert.match(actions, /if \(!currentUser \|\| !hasPermission\(currentUser, 'shifts\.register'\)\) return null/)
  assert.match(actions, /resolveRegistrationCta\(/)
  assert.match(actions, /getShiftRoleCapacities\(shift, registrations\)/)
  assert.match(actions, /data-testid=\{`registration-role-dialog-/)
  assert.match(actions, /state\.state !== 'eligible'/)
  for (const state of ['eligible', 'pending', 'approved', 'full', 'conflict', 'closed']) {
    assert.match(actions, new RegExp(`state\\.state === '${state}'|state: '${state}'`))
  }
  assert.match(actions, /const visibleStates = states\.filter\(state => !role \|\| state\.role === role\)/)
  assert.match(actions, /: t\('roleNotEligible'\)/)

  assert.doesNotMatch(board, /shifts\.flatMap\(/)
  assert.match(board, /shifts\.map\(shift => \{/)
  assert.equal(board.match(/<ShiftRegistrationActions/g)?.length, 3)
  assert.match(board, /data-testid=\{`open-shift-row-\$\{shift\.id\}`\} key=\{shift\.id\}/)
})

test('calendar day, list and detail surfaces use the shared registration actions', () => {
  const root = resolve(process.cwd())
  const day = readFileSync(resolve(root, 'components/features/calendar/DayView.tsx'), 'utf8')
  const list = readFileSync(resolve(root, 'components/features/calendar/ListView.tsx'), 'utf8')
  const detail = readFileSync(resolve(root, 'components/features/shifts/ShiftDetailModal.tsx'), 'utf8')
  assert.match(day, /ShiftRegistrationActions/)
  assert.match(list, /ShiftRegistrationActions/)
  assert.match(detail, /ShiftRegistrationActions/)
})


test('segment registration permits distinct adjacent slots and blocks duplicates, overlap, zero demand and locks', () => {
  const k1: RegistrationSegment = { id:'k1', segment_index:1, start_at:'2026-08-28T03:00:00Z', end_at:'2026-08-28T04:00:00Z', required_host_count:1, required_support_count:0, required_technical_count:0 }
  const k2 = { ...k1, id:'k2', segment_index:2, start_at:'2026-08-28T04:00:00Z', end_at:'2026-08-28T05:00:00Z' }
  const k3 = { ...k1, id:'k3', segment_index:3, start_at:'2026-08-28T03:30:00Z', end_at:'2026-08-28T04:30:00Z' }
  const rows = [registration({ staffing_segment_id:'k1' })]
  const resolveState = (segment: RegistrationSegment, role: 'host'|'support' = 'host', target = shift(), registrations = rows) => resolveSegmentRegistrationCta({shift:target, segment, segments:[k1,k2,k3], registrations, user, now:new Date('2026-08-27T12:00:00Z')}).find(row=>row.role===role)?.state
  assert.equal(resolveState(k1), 'pending')
  assert.equal(resolveState(k2), 'eligible')
  assert.equal(resolveState(k3), 'conflict')
  assert.equal(resolveState(k2,'support'), 'full')
  assert.equal(resolveState(k2,'host',shift({registration_locked:true})), 'closed')
  assert.equal(resolveState(k2,'host',shift(),[registration({staffing_segment_id:undefined})]), 'conflict')
  assert.equal(resolveState(k2,'host',shift(),[registration({staffing_segment_id:'k2',user_id:'other',status:'approved'})]), 'full')
})

test('all shared registration entry points carry the exact persisted segment and gate unknown reads', () => {
  const read = (p:string) => readFileSync(resolve(process.cwd(),p),'utf8')
  const actions = read('components/features/calendar/ShiftRegistrationActions.tsx')
  assert.match(actions,/shiftRegistrationService.getSegmentsForShift\(shift.id\)/)
  assert.match(actions,/!segmentReadReady/)
  assert.match(actions,/snapshot.segments.length > 0/)
  assert.match(actions,/onRegister\(selectedRole, state.segment\?\.id\)/)
  for (const path of ['components/features/calendar/DayView.tsx','components/features/calendar/ListView.tsx','components/features/calendar/ShiftRegistrationBoard.tsx']) assert.match(read(path),/onRegister\(shift.id, role, segmentId\)/)
  for (const path of ['components/features/calendar/CalendarView.tsx','components/features/calendar/ShiftRegistrationBoard.tsx','components/features/shifts/ShiftDetailModal.tsx']) assert.match(read(path),/shiftRegistrationService.registerForSegment\(segmentId, currentUser.id, role\)/)
})


test('review resolves exact segment timing and occupancy without parent or other-segment substitution', () => {
  const base = { id:'k1', shift_id:'shift-1', segment_index:1, start_at:'2026-08-28T03:00:00Z', end_at:'2026-08-28T04:00:00Z', required_host_count:2, required_support_count:0, required_technical_count:0, planned_host_names:[], planned_support_names:[], planned_technical_names:[] }
  const target = shift({ persisted_staffing_segments:[base, {...base,id:'k2',segment_index:2,start_at:'2026-08-28T04:00:00Z',end_at:'2026-08-28T05:00:00Z'}] })
  const reg = registration({staffing_segment_id:'k1'})
  const rows = [reg, registration({id:'a',staffing_segment_id:'k1',status:'approved'}), registration({id:'b',staffing_segment_id:'k2',status:'approved'}), registration({id:'c',status:'approved'})]
  assert.match(reviewAssignmentLabel(target,reg), /K01.*10:00.*11:00/)
  assert.deepEqual(reviewSegmentCapacity(target,reg,rows), {role:'host',required:2,approved:1,pending:1,remaining:1})
  assert.equal(reviewAssignmentTime(target,reg)?.endAt.getTime(),Date.parse(base.end_at))
  assert.equal(reviewAssignmentTime(shift(),reg),undefined)
  assert.equal(reviewSegmentCapacity(target,registration({staffing_segment_id:'missing'}),rows),undefined)
  assert.equal(reviewAssignmentLabel(target,registration({staffing_segment_id:'missing'})),'Khung ca chưa xác minh')
})
