import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  PROFILE_TAB_ORDER,
  buildBrandParticipation,
  buildMyRequestsSummary,
  buildPermissionMatrixRows,
  computeProfileCompleteness,
  computeShiftPlannedMinutes,
  filterShiftsForPeriod,
  formatDurationMinutes,
  isProfileTabId,
  resolveAccountScopeLabel,
  resolvePrimaryWorkforceRole,
  resolveProfileUserInitials,
  summarizeShiftAttendance,
  validateAvatarFile,
} from '@/lib/profile/profileMetrics'
import type { Brand, Platform, Shift, ShiftRegistration, SwapRequest, User } from '@/lib/types/database.types'

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    email: 'member@ada.ops',
    full_name: 'Nguyen Van A',
    role: 'host',
    system_permission: 'member',
    operational_roles: ['host', 'support'],
    department: 'Livestream Ops',
    phone: '0901234567',
    status: 'active',
    account_status: 'active',
    email_verified: true,
    auth_provider: 'email',
    join_date: '2026-01-10',
    created_at: '2026-01-10T00:00:00Z',
    updated_at: '2026-01-10T00:00:00Z',
    ...overrides,
  }
}

function makeShift(overrides: Partial<Shift> = {}): Shift {
  return {
    id: 'shift-1',
    title: 'Ca Chiều ADA',
    brand_id: 'b-1',
    platform_id: 'p-1',
    date: '2026-12-24',
    start_time: '13:00',
    end_time: '17:00',
    timezone: 'Asia/Ho_Chi_Minh',
    status: 'scheduled',
    host_id: 'user-1',
    required_host_count: 1,
    required_support_count: 1,
    required_technical_count: 0,
    registration_locked: false,
    version: 1,
    created_at: '2026-12-20T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
    ...overrides,
  }
}

test('P02 V40 Profile preserves the exact 8-tab order matching ADA_OPS_Enterprise_V40.html', () => {
  assert.deepEqual([...PROFILE_TAB_ORDER], [
    'overview',
    'personal',
    'jobs',
    'hours',
    'ability',
    'performance',
    'permissions',
    'preferences',
  ])
  assert.equal(isProfileTabId('performance'), true)
  assert.equal(isProfileTabId('unknown-tab'), false)
  assert.equal(isProfileTabId(null), false)
})

test('P02 Avatar validation enforces PNG/JPG/WebP and <= 5 MB', () => {
  assert.deepEqual(validateAvatarFile({ type: 'image/png', size: 1024 }), { ok: true })
  assert.deepEqual(validateAvatarFile({ type: 'image/jpeg', size: 5 * 1024 * 1024 }), { ok: true })
  assert.deepEqual(validateAvatarFile({ type: 'image/webp', size: 2048 }), { ok: true })
  assert.deepEqual(validateAvatarFile({ type: 'image/gif', size: 1024 }), { ok: false, reason: 'invalid_type' })
  assert.deepEqual(validateAvatarFile({ type: 'application/pdf', size: 1024 }), { ok: false, reason: 'invalid_type' })
  assert.deepEqual(validateAvatarFile({ type: 'image/png', size: 5 * 1024 * 1024 + 1 }), { ok: false, reason: 'too_large' })
  assert.deepEqual(validateAvatarFile({ type: 'image/png', size: 0 }), { ok: false, reason: 'too_large' })
})

test('P02 Completeness reflects missing fields and avatar truthfully', () => {
  const user = makeUser({ phone: '', department: '' })
  const incomplete = computeProfileCompleteness(
    user,
    undefined,
    { full_name: user.full_name, phone: '', department: '' },
    'vi',
  )
  assert.equal(incomplete.doneCount, 2)
  assert.equal(incomplete.totalCount, 5)
  assert.equal(incomplete.percent, 40)
  assert.deepEqual(incomplete.missingLabels, ['Điện thoại', 'Bộ phận', 'Ảnh đại diện'])

  const full = computeProfileCompleteness(
    makeUser(),
    'https://cdn.example/avatar.png',
    { full_name: 'Nguyen Van A', phone: '0901234567', department: 'Ops' },
    'en',
  )
  assert.equal(full.percent, 100)
  assert.deepEqual(full.missingLabels, [])
})

test('P02 Period filtering, overnight duration, brand participation, and attendance rollup', () => {
  const shifts: Shift[] = [
    makeShift({ id: 's-today', date: '2026-12-24', start_time: '09:00', end_time: '13:00', status: 'completed' }),
    makeShift({ id: 's-night', date: '2026-12-25', start_time: '22:00', end_time: '02:00', brand_id: 'b-2', platform_id: 'p-2' }),
    makeShift({ id: 's-cancelled', date: '2026-12-24', status: 'cancelled' }),
    makeShift({ id: 's-next-month', date: '2027-01-05' }),
  ]

  assert.deepEqual(filterShiftsForPeriod(shifts, 'day', '2026-12-24').map(s => s.id), ['s-today'])
  assert.deepEqual(filterShiftsForPeriod(shifts, 'week', '2026-12-24').map(s => s.id), ['s-today', 's-night'])
  assert.deepEqual(filterShiftsForPeriod(shifts, 'month', '2026-12-24').map(s => s.id), ['s-today', 's-night'])
  assert.deepEqual(filterShiftsForPeriod(shifts, 'all', '2026-12-24').map(s => s.id), ['s-today', 's-night', 's-next-month'])

  assert.equal(computeShiftPlannedMinutes(shifts[1]!), 240)
  assert.equal(formatDurationMinutes(240), '4h 00')
  assert.equal(formatDurationMinutes(null), '—')

  const brands: Brand[] = [
    { id: 'b-1', name: 'ADA', created_at: '', updated_at: '' },
    { id: 'b-2', name: 'KAO', created_at: '', updated_at: '' },
  ]
  const platforms: Platform[] = [
    { id: 'p-1', name: 'TikTok', created_at: '', updated_at: '' },
    { id: 'p-2', name: 'Shopee', created_at: '', updated_at: '' },
  ]
  const participation = buildBrandParticipation(shifts, brands, platforms)
  assert.equal(participation.length, 2)
  assert.equal(participation[0]!.totalShifts >= 1, true)

  const rollup = summarizeShiftAttendance(
    shifts[0]!,
    [
      { id: 'e1', shift_id: 's-today', staff_id: 'user-1', role: 'host', event: 'check_in', recorded_at: '2026-12-24T09:00:00Z', photo_available: true },
      { id: 'e2', shift_id: 's-today', staff_id: 'user-1', role: 'host', event: 'check_out', recorded_at: '2026-12-24T13:00:00Z', photo_available: true },
    ],
    'user-1',
    'vi',
  )
  assert.equal(rollup.recordedMinutes, 240)
  assert.equal(rollup.photoVerified, true)
  assert.equal(rollup.statusTone, 'done')
})

test('P02 RBAC permission matrix enforces Admin/Leader/Member boundaries', () => {
  const member = makeUser({ system_permission: 'member', role: 'host' })
  const leader = makeUser({ system_permission: 'leader', role: 'leader' })
  const admin = makeUser({ system_permission: 'admin', role: 'admin' })

  const mRows = buildPermissionMatrixRows(member, { actual_staffing: true, self_attendance_review: false, team_performance: false, own_performance: true, payroll: false }, null, 'vi')
  const aRows = buildPermissionMatrixRows(admin, { actual_staffing: true, self_attendance_review: true, team_performance: true, own_performance: true, payroll: true }, null, 'vi')
  const lRows = buildPermissionMatrixRows(leader, { actual_staffing: true, self_attendance_review: true, team_performance: true, own_performance: true, payroll: false }, null, 'en')

  assert.equal(mRows.find(r => r.group.includes('Quản trị'))?.allowed, false)
  assert.equal(mRows.find(r => r.group.includes('Điều phối ca'))?.allowed, false)
  assert.equal(mRows.find(r => r.group.includes('Hồ sơ cá nhân'))?.allowed, true)
  assert.equal(lRows.find(r => r.group.includes('Shift coordination'))?.allowed, true)
  assert.equal(lRows.find(r => r.group.includes('Staff & RBAC'))?.allowed, false)
  assert.equal(aRows.find(r => r.group.includes('Quản trị'))?.allowed, true)

  assert.equal(resolveAccountScopeLabel(admin, 'vi'), 'Toàn hệ thống')
  assert.equal(resolveAccountScopeLabel(leader, 'vi'), 'Thương hiệu & nhóm được gán')
  assert.equal(resolveAccountScopeLabel(member, 'en'), 'Personal (own shifts & records)')
  assert.equal(resolvePrimaryWorkforceRole(makeUser({ operational_roles: ['technical'] })), 'technical')
  assert.equal(resolveProfileUserInitials('Tran Thi Bich'), 'TT')
})

test('P02 My Requests merges owned registrations and swaps cleanly', () => {
  const shift = makeShift()
  const registrations: ShiftRegistration[] = [
    { id: 'reg-1', shift_id: 'shift-1', user_id: 'user-1', operational_role: 'host', status: 'pending', source: 'self_registration', requested_at: '2026-12-20T00:00:00Z', created_at: '2026-12-20T00:00:00Z' },
    { id: 'reg-other', shift_id: 'shift-1', user_id: 'user-2', operational_role: 'support', status: 'approved', source: 'self_registration', requested_at: '2026-12-20T00:00:00Z', created_at: '2026-12-20T00:00:00Z' },
  ]
  const swap: SwapRequest = {
    id: 'swap-1',
    shift_id: 'shift-1',
    requester_id: 'user-1',
    mode: 'replacement',
    status: 'pending',
    reason: 'Busy',
    created_at: '2026-12-21T00:00:00Z',
    updated_at: '2026-12-21T00:00:00Z',
  }
  const rows = buildMyRequestsSummary([shift], registrations, [swap], 'user-1', 'vi')
  assert.equal(rows.length, 2)
  assert.equal(rows.some(r => r.kindLabel === 'PASS'), true)
  assert.equal(rows.some(r => r.kindLabel.includes('host')), true)
})

test('P02 V40 Profile views contain no demo seed bypasses and preserve read-only login email', () => {
  const viewSource = readFileSync(new URL('../components/v40/profile/V40ProfileView.tsx', import.meta.url), 'utf8')
  const pageSource = readFileSync(new URL('../app/(dashboard)/profile/page.tsx', import.meta.url), 'utf8')
  assert.match(pageSource, /data-testid="profile-loading-shell"/)
  assert.match(pageSource, /V40ProfilePage/)
  assert.match(viewSource, /id="profile-email"[\s\S]*readOnly/)
  assert.doesNotMatch(viewSource, /demoProfile|demoNotifications|Nguyễn Minh Anh|nguyenthiminh/)
})
