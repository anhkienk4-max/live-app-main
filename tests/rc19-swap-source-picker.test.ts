import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { searchEligibleSwapShifts } from '../lib/utils/swapEligibleShiftPicker.ts'
import type { Shift, OperationalRole } from '../lib/types/database.types.ts'

const make = (id: string, date: string, brand_id = 'b1', platform_id = 'p1'): Shift => ({
  id, date, start_time: '18:00', end_time: '22:00', status: 'scheduled',
  brand_id, platform_id, title: 'Buổi tối', studio: 'Studio 2'
} as Shift)
const roles: Record<string, OperationalRole[]> = { s1: ['host'], s3: ['support'], s4: ['host'] }
const shifts = [make('s4', '2026-10-30'), make('s2', '2026-10-24'), make('s1', '2026-10-23'), make('s3', '2026-10-25', 'b2', 'p2')]
const brands = [{ id: 'b1', name: 'Opella' }, { id: 'b2', name: 'Mars' }]
const platforms = [{ id: 'p1', name: 'TikTok' }, { id: 'p2', name: 'Shopee' }]

test('only assigned roles appear in the swap source-shift picker, ordered by date', () => {
  assert.deepEqual(searchEligibleSwapShifts(shifts, roles, '', brands, platforms).map(s => s.id), ['s1', 's3', 's4'])
})
test('search by brand, platform, day/month/year and title without expanding unauthorized shifts', () => {
  assert.deepEqual(searchEligibleSwapShifts(shifts, roles, 'mars', brands, platforms).map(s => s.id), ['s3'])
  assert.deepEqual(searchEligibleSwapShifts(shifts, roles, 'shopee', brands, platforms).map(s => s.id), ['s3'])
  assert.deepEqual(searchEligibleSwapShifts(shifts, roles, '25/10', brands, platforms).map(s => s.id), ['s3'])
  assert.deepEqual(searchEligibleSwapShifts(shifts, roles, 'STUDIO 2', brands, platforms).map(s => s.id), ['s1','s3','s4'])
  assert.deepEqual(searchEligibleSwapShifts(shifts, roles, 's2', brands, platforms), [])
})
test('cancelled, archived, deleted or unassigned shifts fail closed', () => {
  const cases = [ {...make('s1','2026-10-23'), status:'cancelled' }, {...make('s1','2026-10-23'), archived_at:'2026-01-01' }, {...make('s1','2026-10-23'), deleted_at:'2026-01-01' }] as Shift[]
  for(const shift of cases) assert.equal(searchEligibleSwapShifts([shift],roles,'',brands,platforms).length,0)
})
test('large directories are bounded and missing owner assignments return empty', () => {
  const many=Array.from({length:150},(_,i)=>make('m'+i,'2026-10-23'))
  const all=Object.fromEntries(many.map(s=>[s.id,['host'] as OperationalRole[]]))
  assert.equal(searchEligibleSwapShifts(many,all,'',brands,platforms).length,50)
  assert.equal(searchEligibleSwapShifts(shifts,{},'',brands,platforms).length,0)
  assert.equal(searchEligibleSwapShifts(many,all,'',brands,platforms,3).length,3)
})

const form = readFileSync(new URL('../components/features/swaps/SwapRequestFormModal.tsx', import.meta.url), 'utf8')
const model = readFileSync(new URL('../lib/swaps/useSwapRequestForm.ts', import.meta.url), 'utf8')
const list = readFileSync(new URL('../components/features/swaps/SwapRequestList.tsx', import.meta.url), 'utf8')
const workspace = readFileSync(new URL('../lib/swaps/useSwapWorkspace.ts', import.meta.url), 'utf8')

test('swap request opens immediately and source page errors are retried inside modal', () => {
  assert.match(list, /setCreating\(true\)/)
  assert.doesNotMatch(workspace, /getAllFiltered\(\{[\s\S]*?assignedUserIds/)
  assert.match(model, /getRegistrationPage\('mine'/)
  assert.match(form, /setSourceRevision\(value => value \+ 1\)/)
  assert.match(form, /disabled=\{s\.busy \|\| !s\.validCandidate/)
})

test('source picker pages only staffed registrations for current actor and filters on server', () => {
  assert.match(model, /getRegistrationPage\('mine', \{ page: sourcePage, pageSize, filters:/)
  assert.match(model, /registrationStatuses: \['approved', 'manually_assigned'\], from/)
  assert.match(model, /brandIds: \[brandId\]/)
  assert.match(model, /platformIds: \[platformId\]/)
  assert.match(model, /reg\.user_id === owner && isStaffedRegistration\(reg\)/)
  assert.match(model, /sourceSnapshot\?\.key === sourceKey/)
  assert.match(model, /return \(\) => \{ active = false \}/)
  assert.match(model, /submitLock\.current/)
})

test('empty source state explains the official assignment rule and blocks recipient selection', () => {
  assert.match(form, /An approved registration or a manager assignment is required/)
  assert.match(form, /s\.sourceRegistration && s\.timingValidation\?\.allowed/)
  assert.match(form, /disabled=\{s\.busy \|\| !s\.validCandidate/)
})

test('PASS recipient is blocked when its conflict check is incomplete or fails', () => {
  assert.match(model, /replacementCheckStatus === 'VERIFIED_CLEAR'/)
  assert.match(model, /!validCandidate \|\| !timingValidation\?\.allowed/)
  assert.match(form, /disabled=\{s\.busy \|\| !s\.validCandidate/)
})
test('cancelled shifts do not create a client-side PASS conflict', () => {
  const persistence = readFileSync(fileURLToPath(new URL('../supabase/migrations/20260814085659_p1c_shift_persistence.sql', import.meta.url)), 'utf8')
  const preflight = readFileSync(fileURLToPath(new URL('../supabase/proposals/rc19-swap-conflict-preflight/20261030103157_rc19_swap_conflict_preflight.sql', import.meta.url)), 'utf8')
  assert.match(preflight, /private\.assert_no_shift_registration_conflict/)
  assert.match(persistence, /other_shift\.status <> 'cancelled'[\s\S]*?other_shift\.start_at < p_shift\.end_at/)
})

test('swap detail and cancel actions are rebound to the current actor page and revision', () => {
  assert.match(workspace, /dialog\?\.owner === owner \? data\?\.items\.find/)
  assert.match(workspace, /item\.id === swap\.id && item\.version === swap\.version/)
  assert.match(workspace, /getSwapUiActions\(swap, currentUser\)\[permissions\[action\]\]/)
})
