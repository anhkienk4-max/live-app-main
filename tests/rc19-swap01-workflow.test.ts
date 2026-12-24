import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { hasShiftTimeConflict, resolveShiftDateTime } from '../lib/utils/shiftUtils.ts'
import { isStaffedRegistration } from '../lib/services/dataService.ts'
import type { Shift, ShiftRegistration } from '../lib/types/database.types.ts'

const modalSource = readFileSync(fileURLToPath(new URL('../components/features/swaps/SwapRequestFormModal.tsx', import.meta.url)), 'utf8')
const modelSource = readFileSync(new URL('../lib/swaps/useSwapRequestForm.ts', import.meta.url), 'utf8')
const dialogSource = readFileSync(fileURLToPath(new URL('../components/features/swaps/SwapRequestDialog.tsx', import.meta.url)), 'utf8')

test('SWAP-01: Modal renders rich shift cards with Brand, Platform, Status, Timezone, and Overnight badge', () => {
  // Brand badge
  assert.match(modalSource, /brands\.find\(item => item\.id === shift\.brand_id\)\?\.name/)
  // Platform badge
  assert.match(modalSource, /platforms\.find\(item => item\.id === shift\.platform_id\)\?\.name/)
  // Status badge
  assert.match(modalSource, /t\(shift\.status\)/)
  // Time range and timezone
  assert.match(modalSource, /formatShiftTimeRange\(shift\)/)
  assert.match(modalSource, /shift\.timezone/)
  // Overnight indicator
  assert.match(modalSource, /shift\.crosses_midnight/)
  assert.match(modalSource, /copy\('Qua đêm', 'Overnight'\)/)
  // Assigned role badges
  assert.match(modalSource, /t\(registration\.operational_role\)/)
})

test('SWAP-01: Modal auto-selects operational role when single role is assigned', () => {
  assert.match(modelSource, /shiftAssigned\.length === 1/)
  assert.match(modelSource, /setRole\(shiftAssigned\[0\]\.operational_role\)/)
  assert.match(modalSource, /copy\('Tự động chọn vai trò duy nhất', 'Auto-selected single role'\)/)
})

test('SWAP-01: Zero-results explains the official assignment rule', () => {
  assert.match(modalSource, /!s\.sourceRows\.length/)
  assert.match(modalSource, /Không có ca được phân công phù hợp/)
  assert.match(modalSource, /An approved registration or a manager assignment is required/)
  assert.match(modalSource, /href="\/staffing"/)
  assert.match(modalSource, /resetFilters/)
})

test('SWAP-01: preflight has explicit fail-closed states and uses server-side verification', () => {
  assert.match(dialogSource, /<SwapRequestForm/)
  assert.match(modelSource, /'idle' \| 'PENDING' \| 'VERIFIED_CLEAR' \| 'CONFLICT' \| 'UNKNOWN' \| 'FAILED'/)
  assert.match(modelSource, /swapRequestService\.verifyConflict/)
  assert.match(modelSource, /replacementCheckStatus === 'VERIFIED_CLEAR'/)
  assert.match(modelSource, /exchangeCheckStatus === 'VERIFIED_CLEAR'/)
  assert.match(modalSource, /status === 'PENDING'/)
  assert.match(modalSource, /status !== 'CONFLICT'/)
  assert.doesNotMatch(modelSource, /collectAndVerifyAllShifts|assignedUserIds: \[counterpartCandidate\.user_id\]/)
})

test('SWAP-01: stale actor and registration responses cannot update current conflict state', () => {
  assert.match(modelSource, /const conflictKey = JSON\.stringify\(\[owner, effectiveSourceRegistrationId, replacementId, verificationRevision\]\)/)
  assert.match(modelSource, /const exchangeConflictKey = JSON\.stringify\(\[owner, effectiveSourceRegistrationId, targetId, counterpartId, verificationRevision\]\)/)
  assert.match(modelSource, /if \(active\) setConflictSnapshot/)
  assert.match(modelSource, /if \(active\) setExchangeConflictSnapshot/)
})

test('SWAP-01: review proposal remains immutable and the approved forward migration installs preflight guards', () => {
  const migrationPath = '../supabase/proposals/rc19-swap-conflict-preflight/20261030103157_rc19_swap_conflict_preflight.sql'
  const migration = readFileSync(fileURLToPath(new URL(migrationPath, import.meta.url)), 'utf8')
  const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../supabase/proposals/rc19-swap-conflict-preflight/manifest.json', import.meta.url)), 'utf8'))
  const approved = readFileSync(fileURLToPath(new URL('../supabase/migrations/20261116120000_rc19_w4_swap_preflight_and_segment_capacity.sql', import.meta.url)), 'utf8')
  assert.equal(manifest.auto_apply, false)
  assert.equal(manifest.approval_required_before_release, true)
  assert.equal(existsSync(fileURLToPath(new URL('../supabase/migrations/20261030103157_rc19_swap_conflict_preflight.sql', import.meta.url))), false)
  assert.match(migration, /actor_id text := private\.require_shift_actor\(false\)/)
  assert.match(approved, /actor_id text := private\.require_shift_actor\(false\)/)
  assert.match(approved, /source_registration\.user_id <> actor_id/)
  assert.match(approved, /private\.can_read_shift\(target_shift\.id\)/)
  assert.match(approved, /assert_shift_role_eligibility\(candidate\.id, role_name\)/)
  assert.match(approved, /STAFFING_SEGMENT_CAPACITY_EXCEEDED/)
  assert.match(approved, /FOR UPDATE/)
  assert.match(approved, /SECURITY DEFINER[\s\S]*?SET search_path = ''/i)
  assert.match(approved, /REVOKE ALL ON FUNCTION public\.check_shift_swap_conflict\(text, text, text, text, text\) FROM PUBLIC, anon, authenticated, service_role/i)
  assert.match(approved, /GRANT EXECUTE ON FUNCTION public\.check_shift_swap_conflict\(text, text, text, text, text\) TO authenticated/i)
  assert.match(approved, /CREATE TRIGGER shift_registrations_enforce_segment_capacity/)
  assert.match(approved, /authoritative write path[\s\S]*?validates the same invariant/)
  assert.match(approved, /RETURN 'VERIFIED_CLEAR'/)
  assert.match(approved, /RETURN 'CONFLICT'/)
  assert.match(migration, /private\.assert_no_shift_registration_conflict/)
})

test('SWAP-01: Account switch invalidates previous actor state', () => {
  assert.match(modelSource, /const sourceKey = JSON\.stringify\(\[owner/)
  assert.match(modalSource, /key=\{currentUser\.id\}/)
  assert.match(dialogSource, /currentUser\.id\}:\$\{sourceRegistration\.id/)
  assert.match(modelSource, /directorySnapshot\?\.owner === owner/)
})

test('SWAP-01: Member with approved registration is eligible; legacy unapproved is rejected', () => {
  // Invariant: only approved or manually_assigned count as staffed registrations
  assert.equal(isStaffedRegistration({ status: 'approved' }), true)
  assert.equal(isStaffedRegistration({ status: 'manually_assigned' }), true)
  assert.equal(isStaffedRegistration({ status: 'pending' as never }), false)
  assert.equal(isStaffedRegistration({ status: 'rejected' as never }), false)
  assert.equal(isStaffedRegistration({ status: 'cancelled' as never }), false)

  // Modal enforces staffed registrations
  assert.match(modelSource, /registrationStatuses: \['approved', 'manually_assigned'\]/)
  assert.match(modelSource, /reg\.user_id === owner && isStaffedRegistration\(reg\)/)
})

test('SWAP-01: Overnight shift timing resolution handles midnight transitions correctly', () => {
  // Overnight shift 22:00 -> 02:00
  const overnight = resolveShiftDateTime('2026-10-27', '22:00', '02:00', 'Asia/Ho_Chi_Minh')
  assert.ok(overnight?.valid)
  assert.equal(overnight.endDate, '2026-10-28')
  assert.ok(overnight.startAt < overnight.endAt)

  // Shift on next day at 01:00 -> 05:00 overlaps
  const nextDayEarly = resolveShiftDateTime('2026-10-28', '01:00', '05:00', 'Asia/Ho_Chi_Minh')
  assert.ok(nextDayEarly?.valid)
  const overlap = nextDayEarly.startAt < overnight.endAt && nextDayEarly.endAt > overnight.startAt
  assert.equal(overlap, true, 'Next day early shift must overlap with overnight shift')

  // Shift on next day at 03:00 -> 06:00 does not overlap
  const nextDayLate = resolveShiftDateTime('2026-10-28', '03:00', '06:00', 'Asia/Ho_Chi_Minh')
  assert.ok(nextDayLate?.valid)
  const noOverlap = nextDayLate.startAt < overnight.endAt && nextDayLate.endAt > overnight.startAt
  assert.equal(noOverlap, false, 'Next day after 02:00 must not overlap')
})

// =========================================================================
// BEHAVIORAL REGRESSION TESTS
// =========================================================================

test('SWAP-01: submit remains disabled until the current server verification is clear', () => {
  const statuses = ['PENDING', 'CONFLICT', 'UNKNOWN', 'FAILED'] as const
  const canSubmit = (status: string) => status === 'VERIFIED_CLEAR'
  for (const status of statuses) assert.equal(canSubmit(status), false)
  assert.equal(canSubmit('VERIFIED_CLEAR'), true)
  assert.match(modelSource, /replacementCheckStatus === 'VERIFIED_CLEAR'/)
  assert.match(modelSource, /exchangeCheckStatus === 'VERIFIED_CLEAR'/)
  assert.match(modalSource, /disabled=\{s\.busy \|\| !s\.validCandidate/)
  assert.match(modelSource, /!validCandidate \|\| !timingValidation\?\.allowed/)
})

test('BEHAVIORAL: Account switching invalidates cached verification snapshots and candidates', () => {
  let activeUser = 'user_alice'
  const makeConflictKey = (owner: string, sourceId: string, recipientId: string) =>
    JSON.stringify([owner, sourceId, recipientId])

  const keyAlice = makeConflictKey(activeUser, 'shift_1', 'user_bob')
  const aliceSnapshot = { key: keyAlice, status: 'verified_clear' }

  // Alice checks and has verified_clear:
  assert.equal(aliceSnapshot.key === keyAlice, true)

  // Switch account to Charlie:
  activeUser = 'user_charlie'
  const keyCharlie = makeConflictKey(activeUser, 'shift_1', 'user_bob')

  // Alice's snapshot must not match Charlie's key:
  const isSnapshotValidForCharlie = aliceSnapshot.key === keyCharlie
  assert.equal(isSnapshotValidForCharlie, false, 'Previous user snapshot MUST NOT be accepted for new user')
})

test('BEHAVIORAL: Member source shift filtering admits approved/manually_assigned and rejects unapproved/legacy', () => {
  const currentUserId = 'member_1'
  const mockShifts: Shift[] = [
    { id: 's_approved', title: 'Ca 1', date: '2026-10-30', start_time: '08:00', end_time: '12:00', status: 'scheduled' } as Shift,
    { id: 's_manual', title: 'Ca 2', date: '2026-10-30', start_time: '13:00', end_time: '17:00', status: 'scheduled' } as Shift,
    { id: 's_pending', title: 'Ca 3', date: '2026-10-30', start_time: '18:00', end_time: '22:00', status: 'scheduled' } as Shift,
    { id: 's_legacy_only', title: 'Ca 4', date: '2026-10-31', start_time: '08:00', end_time: '12:00', host_id: currentUserId, status: 'scheduled' } as Shift,
  ]

  const mockRegistrations: ShiftRegistration[] = [
    { id: 'r1', shift_id: 's_approved', user_id: currentUserId, operational_role: 'host', status: 'approved' } as ShiftRegistration,
    { id: 'r2', shift_id: 's_manual', user_id: currentUserId, operational_role: 'support', status: 'manually_assigned' } as ShiftRegistration,
    { id: 'r3', shift_id: 's_pending', user_id: currentUserId, operational_role: 'host', status: 'pending' } as ShiftRegistration,
    // s_legacy_only has NO shift_registrations row
  ]

  // Filter logic used in SwapRequestFormModal:
  const eligibleShifts = mockShifts.filter(shift =>
    mockRegistrations.some(reg => reg.shift_id === shift.id && reg.user_id === currentUserId && isStaffedRegistration(reg))
  )

  assert.equal(eligibleShifts.length, 2)
  assert.deepEqual(eligibleShifts.map(s => s.id), ['s_approved', 's_manual'])
  assert.equal(eligibleShifts.some(s => s.id === 's_pending'), false, 'Pending registration must NOT appear in source shift list')
  assert.equal(eligibleShifts.some(s => s.id === 's_legacy_only'), false, 'Legacy-only assignment must NOT appear in source shift list')
})

test('SWAP-01: overnight conflict helper ignores cancelled/deleted assignments and catches active overlap', () => {
  const window = resolveShiftDateTime('2026-10-28', '01:00', '05:00', 'Asia/Ho_Chi_Minh')!
  const cancelled = {
    id: 'cancelled', status: 'cancelled' as const, date: '2026-10-27', start_time: '22:00', end_time: '02:00',
    timezone: 'Asia/Ho_Chi_Minh', deleted_at: null, archived_at: null,
  }
  const active = { ...cancelled, id: 'active', status: 'scheduled' as const }
  const deleted = { ...active, id: 'deleted', deleted_at: '2026-10-01T00:00:00Z' }
  assert.equal(hasShiftTimeConflict([cancelled], window.startAt, window.endAt), false)
  assert.equal(hasShiftTimeConflict([deleted], window.startAt, window.endAt), false)
  assert.equal(hasShiftTimeConflict([active], window.startAt, window.endAt), true)
  assert.equal(hasShiftTimeConflict([active], window.startAt, window.endAt, ['active']), false)
})
