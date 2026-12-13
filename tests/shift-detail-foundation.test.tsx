import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  getShiftStatusClass,
  safeFormatShiftDate,
  ShiftDetailActions,
} from '../components/features/shifts/ShiftDetailModal.tsx'
import { resolveShiftDateTime } from '../lib/utils/shiftUtils.ts'
import { resolveStaffingLabelsForRole } from '../lib/utils/staffingResolver.ts'
import type { Shift, ShiftRegistration, ShiftStatus, User } from '../lib/types/database.types.ts'

;(globalThis as typeof globalThis & { React: typeof React }).React = React

const baseShift: Shift = {
  id: 'shift-s1-test',
  title: 'Overnight campaign live',
  date: '2026-08-11',
  start_time: '22:00',
  end_time: '02:00',
  brand_id: 'brand-1',
  platform_id: 'platform-1',
  host_id: 'host-1',
  technical_id: 'technical-1',
  required_host_count: 2,
  required_support_count: 1,
  required_technical_count: 1,
  status: 'scheduled',
  created_at: '2026-08-01T08:00:00.000Z',
  updated_at: '2026-08-02T09:00:00.000Z',
}

const user = (
  id: string,
  fullName: string,
  systemPermission: 'admin' | 'leader' | 'member' = 'member',
): User => ({
  id,
  email: `${id}@example.test`,
  full_name: fullName,
  role: systemPermission === 'member' ? 'staff' : systemPermission,
  system_permission: systemPermission,
  operational_roles: [],
  status: 'active',
  join_date: '2026-01-01',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
})

const registration = (
  id: string,
  userId: string,
  role: 'host' | 'support' | 'technical',
  status: ShiftRegistration['status'],
): ShiftRegistration => ({
  id,
  shift_id: baseShift.id,
  user_id: userId,
  operational_role: role,
  status,
  source: 'self_registration',
  requested_at: '2026-08-01T10:00:00.000Z',
  created_at: '2026-08-01T10:00:00.000Z',
  updated_at: '2026-08-01T10:00:00.000Z',
})

test('Shift Detail uses canonical staffed registrations without borrowing pending records', () => {
  const users = [
    user('host-1', 'Direct Host'),
    user('host-2', 'Approved Host'),
    user('support-1', 'Pending Support'),
    user('technical-1', 'Direct Technical'),
    user('technical-2', 'Manual Technical'),
  ]
  const registrations = [
    registration('registration-host', 'host-2', 'host', 'approved'),
    registration('registration-support', 'support-1', 'support', 'pending'),
    registration('registration-technical', 'technical-2', 'technical', 'manually_assigned'),
  ]
  const labels = (role: 'host' | 'support' | 'technical') =>
    resolveStaffingLabelsForRole(baseShift, registrations, users, role, key => key)

  assert.deepEqual(labels('host').map(item => item.name), ['Approved Host', 'unassigned'])
  assert.deepEqual(labels('support').map(item => item.name), ['unassigned'])
  assert.deepEqual(labels('technical').map(item => item.name), ['Manual Technical'])
})

test('Shift Detail ignores legacy direct projections when canonical registration history exists', () => {
  const staffing = resolveStaffingLabelsForRole(baseShift, [
    registration('registration-host', 'host-1', 'host', 'manually_assigned'),
  ], [user('host-1', 'Direct Host')], 'host', key => key)

  assert.equal(staffing.length, 2)
  assert.equal(staffing[0].name, 'Direct Host')
  assert.equal(staffing[0].isImportedOnly, false)
})

test('overnight shift resolves to the next day with a positive duration', () => {
  const resolved = resolveShiftDateTime(baseShift.date, baseShift.start_time, baseShift.end_time)
  assert.ok(resolved?.valid)
  assert.equal(resolved.crossesMidnight, true)
  assert.equal(resolved.endDate, '2026-08-12')
  assert.equal(resolved.durationMinutes, 240)
})

test('safe date formatting never emits Invalid Date for partial records', () => {
  assert.equal(safeFormatShiftDate(undefined, 'PP', 'en', 'Not provided'), 'Not provided')
  assert.equal(safeFormatShiftDate('not-a-date', 'PP', 'en', 'Not provided'), 'Not provided')
  assert.doesNotMatch(safeFormatShiftDate('2026-08-11', 'PP', 'en', 'Not provided'), /Invalid Date/)
  assert.doesNotMatch(safeFormatShiftDate('2026-08-11', 'PP', 'vi', 'Chưa cung cấp'), /Invalid Date/)
})

test('status presentation covers only the six persisted Shift statuses', () => {
  const statuses: ShiftStatus[] = ['scheduled', 'preparing', 'live', 'paused', 'completed', 'cancelled']
  assert.equal(new Set(statuses.map(getShiftStatusClass)).size, statuses.length)
  assert.ok(statuses.every(status => getShiftStatusClass(status).length > 0))
})

const renderActions = (currentUser: User, withEdit = true) => renderToStaticMarkup(React.createElement(ShiftDetailActions, {
  currentUser,
  busy: false,
  onEdit: withEdit ? () => undefined : undefined,
  onDelete: () => undefined,
  onClose: () => undefined,
  editLabel: 'Edit',
  deleteLabel: 'Delete',
  closeLabel: 'Close',
}))

test('Shift Detail actions remain permission-aware and never expose a fake edit action', () => {
  const memberMarkup = renderActions(user('member', 'Member', 'member'))
  assert.doesNotMatch(memberMarkup, /edit-shift-detail/)
  assert.doesNotMatch(memberMarkup, /delete-shift-detail/)

  const leaderMarkup = renderActions(user('leader', 'Leader', 'leader'))
  assert.match(leaderMarkup, /edit-shift-detail/)
  assert.doesNotMatch(leaderMarkup, /delete-shift-detail/)

  const adminMarkup = renderActions(user('admin', 'Admin', 'admin'))
  assert.match(adminMarkup, /edit-shift-detail/)
  assert.match(adminMarkup, /delete-shift-detail/)

  const unsupportedEditMarkup = renderActions(user('leader-no-edit-surface', 'Leader', 'leader'), false)
  assert.doesNotMatch(unsupportedEditMarkup, /edit-shift-detail/)
})

test('Calendar, Day Sessions, Shift List, compact and table surfaces share the canonical modal', () => {
  const read = (relativePath: string) => readFileSync(join(process.cwd(), relativePath), 'utf8')
  const calendar = read('components/features/calendar/CalendarView.tsx')
  const daySessions = read('components/features/calendar/DaySessionsDialog.tsx')
  const shiftList = read('components/features/shifts/ShiftList.tsx')
  const registrationBoard = read('components/features/calendar/ShiftRegistrationBoard.tsx')

  assert.match(calendar, /<ShiftDetailModal/)
  assert.match(calendar, /onShiftClick=\{setPreviewShift\}/)
  assert.match(calendar, /<ShiftPreviewDrawer/)
  assert.match(calendar, /onViewFullShift=\{[\s\S]*?setSelectedShift/)
  assert.match(daySessions, /day-session-view-shift-/)
  assert.match(shiftList, /<ShiftDetailModal/)
  assert.match(shiftList, /onView: \(\) => setDetailShift\(row\)/)
  assert.match(registrationBoard, /open-shift-detail-compact-/)
  assert.match(registrationBoard, /open-shift-detail-table-/)
  assert.doesNotMatch(registrationBoard, /onManage=\{\(\) => changeViewMode\('card'\)\}/)
})


test('Calendar child dialogs retain parent date, group, preview and list state', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  const calendar = read('components/features/calendar/CalendarView.tsx')
  const week = read('components/features/calendar/WeekView.tsx')
  const overflow = read('components/features/calendar/CalendarOverflowDialog.tsx')
  assert.match(calendar, /open=\{!!selectedDay && !shiftChildOpen\}/)
  assert.match(calendar, /open=\{!!previewShift && !selectedShift && !editingShift\}/)
  assert.match(calendar, /onViewShift=\{setPreviewShift\}/)
  assert.match(week, /open=\{!!activeOverflowBadge && !childOpen\}/)
  assert.match(week, /open=\{!!detailDay && !childOpen\}/)
  assert.match(week, /onShiftClick=\{onShiftClick\}/)
  assert.match(overflow, /CalendarOverflowDialogState key=\{props.badge.id\}/)
  assert.match(overflow, /scrollTop = listScroll.current/)
  assert.match(overflow, /ref=\{restoreListScroll\} onScroll=\{onListScroll\}/)
  assert.doesNotMatch(overflow, /listScroll: React.RefObject/)
  assert.doesNotMatch(overflow, /onOpenChange\(false\)/)
})

test('Overflow and preview use canonical role capacity and separate imported labels', () => {
  for (const path of ['components/features/calendar/CalendarOverflowDialog.tsx', 'components/features/shifts/ShiftPreviewDrawer.tsx']) {
    const source = readFileSync(join(process.cwd(), path), 'utf8')
    assert.match(source, /getShiftRoleCapacities\(shift, shiftRegistrations\)/)
    assert.match(source, /resolveStaffingLabelsForRole\(shift, shiftRegistrations, users, capacity.role, t\)/)
    assert.match(source, /label.isImportedOnly/)
    assert.match(source, /capacity.pending/)
    assert.match(source, /capacity.remaining/)
  }
})


test('Shared dialog and button motion uses bounded transitions without fetch delays', () => {
  const dialog = readFileSync(join(process.cwd(), 'components/ui/dialog.tsx'), 'utf8')
  const button = readFileSync(join(process.cwd(), 'components/ui/button.tsx'), 'utf8')
  const preview = readFileSync(join(process.cwd(), 'components/features/shifts/ShiftPreviewDrawer.tsx'), 'utf8')
  assert.ok(dialog.includes('data-open:duration-[240ms] data-closed:duration-[180ms]'))
  assert.ok(dialog.includes('motion-reduce:animate-none'))
  assert.ok(button.includes('motion-reduce:transition-none'))
  assert.doesNotMatch(button, /transition-all/)
  assert.ok(preview.includes('data-open:duration-[280ms] data-closed:duration-[200ms]'))
  assert.doesNotMatch(dialog, /setTimeout|onAnimationEnd/)
})


test('Tabs, menus, selects and brand accents share restrained motion and styling', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  const tabs = read('components/ui/tabs.tsx')
  const menu = read('components/ui/dropdown-menu.tsx')
  const select = read('components/ui/select.tsx')
  const badge = read('components/ui/badge.tsx')
  const brand = read('components/features/brands/BrandLogo.tsx')
  const css = read('app/globals.css')
  assert.ok(tabs.includes('ada-tab-panel-motion'))
  assert.doesNotMatch(tabs, /transition-all/)
  assert.ok(css.includes('.ada-tab-panel-motion:not([hidden]):not([data-hidden])'))
  assert.ok(css.includes('animation: ada-tab-reveal 160ms ease-out'))
  for (const source of [menu, select]) {
    assert.ok(source.includes('data-open:duration-[180ms] data-closed:duration-[140ms]'))
    assert.ok(source.includes('motion-reduce:animate-none'))
  }
  assert.ok(select.includes('data-[align-trigger=true]:animate-none'))
  assert.doesNotMatch(badge, /transition-all/)
  assert.ok(brand.includes('42%, var(--border))'))
  assert.ok(brand.includes('safeLogoUrl'))
})
