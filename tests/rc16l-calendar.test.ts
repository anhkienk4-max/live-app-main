import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import { groupTimeGridShifts, shiftsForGridDate } from '@/lib/utils/timeGrid'
import { authorizedExportFields, selectExportFields, safeSpreadsheetValue, type ExportSheet, type ExportRecord } from '@/lib/utils/calendarExport'
import { buildCalendarExport } from '@/lib/utils/calendarExportWorkbook'
import { readCalendarWindow } from '@/lib/services/calendarWindow'
import { shiftService, brandService, platformService, campaignService, userService } from '@/lib/services/dataService'
import { getCalendarReferences, clearCalendarReferences } from '@/lib/services/calendarReferenceData'
import type { ShiftListPage } from '@/lib/services/operationsPageService'
import type { User } from '@/lib/types/database.types'

test('overnight projections preserve the original schedule and include adjacent dates', () => {
  const original = { id: 'overnight', date: '2026-10-14', start_time: '23:30', end_time: '02:30' }
  const next = shiftsForGridDate([original], '2026-10-15')
  assert.equal(next[0].continuation, true)
  assert.equal(next[0].start_time, '00:00')
  assert.equal(next[0].shift, original)
  assert.equal(original.start_time, '23:30')
  assert.equal(shiftsForGridDate([original], '2026-10-16').length, 0)
  assert.equal(shiftsForGridDate([{ ...original, end_time: '00:00' }], '2026-10-15').length, 0)
})
test('overlap clusters retain all real shifts and keep adjacent shifts separate', () => {
  const groups = groupTimeGridShifts([{ id: 'a', start_time: '09:00', end_time: '10:00' }, { id: 'b', start_time: '09:30', end_time: '11:00' }, { id: 'c', start_time: '11:00', end_time: '12:00' }])
  assert.deepEqual(groups.map(group => group.map(shift => shift.id)), [['a', 'b'], ['c']])
  assert.equal(groupTimeGridShifts(Array.from({ length: 100 }, (_, index) => ({ id: String(index), start_time: '10:00', end_time: '11:00' })))[0].length, 100)
})
test('field permissions fail closed before salary, PII, actual staffing or audit can enter a workbook', () => {
  assert.equal(authorizedExportFields('member').length, 0)
  assert.ok(authorizedExportFields('leader').every(field => field.group === 'schedule' || field.group === 'registrations'))
  for (const id of ['salary', 'email', 'actual.actual_start_at', 'audit.actor_id']) assert.throws(() => selectExportFields('leader', [id]), /EXPORT_FIELD_DENIED/)
})
test('XLSX and CSV preserve Vietnamese and times and neutralize formulas', () => {
  const fields = selectExportFields('admin', ['schedule.Shift ID', 'schedule.Date', 'schedule.Start Time', 'schedule.Title'])
  const data: Record<ExportSheet, ExportRecord[]> = { schedule: [{ 'Shift ID': 's1', Date: '2026-10-15', 'Start Time': '02:30', Title: '\t=HYPERLINK("evil","Tiếng Việt")' }], registrations: [] }
  const bytes = buildCalendarExport(data, fields, 'xlsx')
  const book = XLSX.read(bytes, { type: 'array' })
  const sheet = book.Sheets['Lịch ca']
  assert.equal(sheet.B2.v, '2026-10-15'); assert.equal(sheet.C2.v, '02:30'); assert.equal(sheet.C2.t, 's')
  assert.equal(sheet.D2.f, undefined); assert.ok(String(sheet.D2.v).startsWith("'"))
  assert.match(buildCalendarExport(data, fields, 'csv') as string, /Tiếng Việt/)
  for (const value of ['=1+1', '+cmd', '-cmd', '@sum', ' \r=1']) assert.equal(safeSpreadsheetValue(value), "'" + value)
  assert.equal(safeSpreadsheetValue(-1), -1)
  assert.throws(() => buildCalendarExport(data, selectExportFields('admin'), 'csv'), /FLAT_FIELDS/)
})
for (const total of [0, 1, 50, 117, 1001]) test(`bounded Calendar window reads ${total} without duplicates`, async () => {
  const original = shiftService.getCalendarPage
  const calls: number[] = []
  shiftService.getCalendarPage = async query => {
    calls.push(query.page)
    assert.equal(query.pageSize, 50)
    const count = Math.max(0, Math.min(50, total - (query.page - 1) * 50))
    return { items: Array.from({ length: count }, (_, index) => ({ id: String((query.page - 1) * 50 + index) })), total, page: query.page, pageSize: 50, registrations: [], pendingTotal: 0, pendingPage: 1, pendingIds: [], studios: [], ownerKey: 'admin' } as ShiftListPage
  }
  try { const result = await readCalendarWindow({ from: '2026-10-01', to: '2026-10-31' }); assert.equal(result.items.length, total); assert.equal(calls.length, Math.max(1, Math.ceil(total / 50))) }
  finally { shiftService.getCalendarPage = original }
})

test('Calendar reveals the first page, then reads remaining pages in bounded batches of two', async () => {
  const original = shiftService.getCalendarPage
  const pending = new Map<number, () => void>()
  const started: number[] = []
  const snapshots: number[] = []
  shiftService.getCalendarPage = async query => {
    started.push(query.page)
    if (query.page > 1) await new Promise<void>(resolve => pending.set(query.page, () => { pending.delete(query.page); resolve() }))
    return { items: Array.from({ length: 50 }, (_, index) => ({ id: String((query.page - 1) * 50 + index) })), total: 200, page: query.page, pageSize: 50, registrations: [], ownerKey: 'admin' } as ShiftListPage
  }
  try {
    const reading = readCalendarWindow({ from: '2026-10-01', to: '2026-10-31' }, undefined, first => snapshots.push(first.items.length))
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(snapshots, [50])
    assert.deepEqual(started, [1, 2, 3])
    assert.deepEqual([...pending.keys()], [2, 3])
    for (const page of [3, 2]) pending.get(page)!()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(started, [1, 2, 3, 4])
    assert.deepEqual([...pending.keys()], [4])
    pending.get(4)!()
    const result = await reading
    assert.equal(result.items.length, result.total)
    assert.deepEqual(result.items.map(item => item.id), Array.from({ length: 200 }, (_, index) => String(index)))
  } finally { shiftService.getCalendarPage = original }
})
test('Calendar abort and changed owner/count fail closed', async () => {
  const controller = new AbortController(); controller.abort()
  await assert.rejects(readCalendarWindow({ from: '2026-10-01', to: '2026-10-31' }, controller.signal), /aborted/i)
  const original = shiftService.getCalendarPage
  shiftService.getCalendarPage = async query => ({ items: Array.from({ length: 50 }, (_, index) => ({ id: `${query.page}-${index}` })), total: 100, page: query.page, pageSize: 50, registrations: [], ownerKey: query.page === 1 ? 'admin' : 'member' }) as unknown as ShiftListPage
  try { await assert.rejects(readCalendarWindow({ from: '2026-10-01', to: '2026-10-31' }), /COLLECTION_CHANGED/) }
  finally { shiftService.getCalendarPage = original }
})
test('My shift calendar reads every filtered page through the role-scoped registration endpoint', async () => {
  const original = shiftService.getRegistrationPage
  const calls: Array<{ mode: string; page: number }> = []
  shiftService.getRegistrationPage = async (mode, query) => {
    calls.push({ mode, page: query.page })
    assert.equal(query.pageSize, 50)
    assert.equal(query.filters?.from, '2026-10-01')
    assert.equal(query.filters?.to, '2026-10-31')
    const count = query.page === 1 ? 50 : 1
    return {
      items: Array.from({ length: count }, (_, index) => ({ id: `${query.page}-${index}` })),
      total: 51, page: query.page, pageSize: 50, ownerKey: 'member:member',
      registrations: query.page === 1 ? [{ id: 'own-registration', user_id: 'member' }] : [],
      pendingTotal: 0, pendingPage: 1, pendingIds: [], studios: [],
    } as unknown as ShiftListPage
  }
  try {
    const result = await readCalendarWindow({ from: '2026-10-01', to: '2026-10-31' }, undefined, undefined, 'mine')
    assert.deepEqual(calls, [{ mode: 'mine', page: 1 }, { mode: 'mine', page: 2 }])
    assert.equal(result.items.length, 51)
    assert.deepEqual(result.registrations.map(item => item.id), ['own-registration'])
  } finally { shiftService.getRegistrationPage = original }
})
test('reference promises deduplicate same owner and isolate permission/identity', async () => {
  const originals = [brandService.getAll, platformService.getAll, campaignService.getAll, userService.getAllFiltered] as const
  let calls = 0
  brandService.getAll = async () => { calls++; return [] }
  platformService.getAll = async () => []
  campaignService.getAll = async () => []
  userService.getAllFiltered = async () => []
  const user = { id: 'admin', role: 'admin', updated_at: 'v1' } as User
  try {
    clearCalendarReferences()
    const first = getCalendarReferences(user)
    assert.equal(first, getCalendarReferences(user)); await first; assert.equal(calls, 1)
    await getCalendarReferences({ ...user, system_permission: 'leader' }); assert.equal(calls, 2)
    await getCalendarReferences({ ...user, id: 'other' }); assert.equal(calls, 3)
  } finally { [brandService.getAll, platformService.getAll, campaignService.getAll, userService.getAllFiltered] = originals; clearCalendarReferences() }
})
