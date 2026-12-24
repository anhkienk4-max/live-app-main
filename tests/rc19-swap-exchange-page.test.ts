import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const dialog = readFileSync(new URL('../components/features/swaps/SwapRequestDialog.tsx', import.meta.url), 'utf8')
const form = readFileSync(new URL('../components/features/swaps/SwapRequestFormModal.tsx', import.meta.url), 'utf8')
const model = readFileSync(new URL('../lib/swaps/useSwapRequestForm.ts', import.meta.url), 'utf8')

test('shift detail and workspace use a bounded target-shift picker', () => {
  assert.match(dialog, /<SwapRequestForm/)
  assert.match(dialog, /fixedSource=\{\{ shift: sourceShift, registration: sourceRegistration \}\}/)
  assert.match(model, /shiftService\.getPage\(\{ page: targetPage, pageSize/)
  assert.match(model, /const pageSize = 20/)
  assert.doesNotMatch(model, /shiftService\.getAll\(/)
})

test('target picker has search, pagination, retry, and account key', () => {
  assert.match(form, /setTargetSearch\(s\.targetSearchDraft\.trim\(\)\)/)
  assert.match(form, /onPage=\{page => \{ s\.setTargetPage\(page\)/)
  assert.match(form, /setTargetRevision\(value => value \+ 1\)/)
  assert.match(model, /\[owner, sourceId, targetPage, targetSearch, targetRevision\]/)
})

test('candidate read-after-target selection is scoped; submit fails closed', () => {
  assert.match(model, /counterpartSnapshot\?\.key === counterpartKey/)
  assert.match(model, /counterparts\.items\.some\(item => item\.registration_id === counterpartId\)/)
  assert.match(model, /exchangeCheckStatus === 'VERIFIED_CLEAR'/)
  assert.match(model, /submitLock\.current/)
})

test('recipient selection is bounded and tied to the current actor and role', () => {
  assert.match(model, /directorySnapshot\?\.owner === owner/)
  assert.match(model, /eligibleStaff && !directory\?\.error/)
  assert.match(model, /\.slice\(0, 50\)/)
  assert.match(model, /chosenStaff\.operational_roles\?\.includes\(role\)/)
})
