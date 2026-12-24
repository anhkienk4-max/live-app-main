import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('calendar command toolbar stays above an isolated week card with an opaque today header', () => {
  const calendar = readFileSync(new URL('../components/features/calendar/CalendarView.tsx', import.meta.url), 'utf8')
  const week = readFileSync(new URL('../components/features/calendar/WeekView.tsx', import.meta.url), 'utf8')

  assert.match(calendar, /sticky top-0 z-40 flex flex-col bg-background pb-2/)
  assert.match(calendar, /md:sticky md:top-0 md:z-40/)
  assert.match(calendar, /(?:Card|section) className="(?:zp )?min-w-0 isolate overflow-hidden/)
  assert.match(week, /sticky top-0 z-30 bg-background flex flex-col/)
  assert.match(week, /isToday \? "border-primary\/40" : "border-border"/)
  assert.doesNotMatch(week, /sticky top-0 z-30 bg-background flex flex-col[^\n]*bg-primary\/\[0\.04\]/)
  assert.match(calendar, /onEdit=\{\(\) => \{\s*setEditingShift\(selectedShift\)\s*handleSelectShift\(null\)\s*\}\}/)
})

test('shift detail tabs stay navigable on narrow screens', () => {
  const source = readFileSync(new URL('../components/features/shifts/ShiftDetailModal.tsx', import.meta.url), 'utf8')
  assert.match(source, /TabsList className="[^"]*grid-cols-2[^"]*sm:grid-cols-5" data-testid="shift-detail-permanent-tabs"/)
})
