import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('calendar command toolbar stays above an isolated week card with an opaque today header', () => {
  const css = readFileSync(new URL('../components/v40/calendar/v40-calendar.css', import.meta.url), 'utf8')
  const views = readFileSync(new URL('../components/v40/calendar/V40CalendarViews.tsx', import.meta.url), 'utf8')
  const workspace = readFileSync(new URL('../components/v40/calendar/V40CalendarWorkspace.tsx', import.meta.url), 'utf8')

  assert.match(css, /\.v40-cal-root \.toolbar\s*\{[\s\S]*?position:\s*sticky;[\s\S]*?top:\s*0;[\s\S]*?z-index:\s*15;/)
  assert.match(workspace, /<section[\s\S]*?className="min-w-0 isolate"/)
  assert.match(views, /className=\{`dayhead\$\{isToday \? ' today' : ''\}`\}/)
  assert.match(workspace, /onEdit=\{\(\) => \{\s*setEditingShift\(selectedShift\)\s*handleSelectShift\(null\)\s*\}\}/)
})

test('shift detail tabs stay navigable on narrow screens', () => {
  const source = readFileSync(new URL('../components/features/shifts/ShiftDetailModal.tsx', import.meta.url), 'utf8')
  assert.match(source, /TabsList className="[^"]*grid-cols-2[^"]*sm:grid-cols-5" data-testid="shift-detail-permanent-tabs"/)
})
