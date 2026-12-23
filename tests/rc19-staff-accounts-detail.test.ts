import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('Staff directory auto-selection cannot open a detail overlay on account management', () => {
  const source = readFileSync(new URL('../components/features/staff/StaffList.tsx', import.meta.url), 'utf8')
  assert.match(source, /if \(tab !== 'staff' \|\| loading \|\| detailInitialized\.current \|\| !visibleStaff\.length\) return/)
  assert.match(source, /\}, \[tab, loading, visibleStaff\]\)/)
  assert.doesNotMatch(source, /detailStaff && tab !== 'staff' && \(\s*<StaffDetail/)
  assert.match(source, /detailStaff && <div id="staff-selected-detail"/)
})
