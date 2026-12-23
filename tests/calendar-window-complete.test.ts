import assert from 'node:assert/strict'
import test from 'node:test'
import type { Shift } from '../lib/types/database.types.ts'
import type { ShiftListPage } from '../lib/services/operationsPageService.ts'
import { collectCompleteShiftPages } from '../lib/services/calendarWindow.ts'

const makePage = (page: number, total: number, ownerKey = 'member:member') => {
  const start = (page - 1) * 50
  const count = Math.min(50, Math.max(0, total - start))
  return {
    items: Array.from({ length: count }, (_, offset) => ({ id: `shift-${start + offset}` } as Shift)),
    registrations: [], total, page, pageSize: 50, ownerKey,
    pendingTotal: 0, pendingPage: 1, pendingIds: [], studios: [],
  } as ShiftListPage
}

test('complete calendar read collects all pages in stable bounded batches of two', async () => {
  const calls: number[] = []
  let active = 0
  let maximumActive = 0
  let firstPageNotified = false
  const result = await collectCompleteShiftPages(async page => {
    calls.push(page)
    active += 1
    maximumActive = Math.max(maximumActive, active)
    await new Promise(resolve => setTimeout(resolve, 2))
    active -= 1
    return makePage(page, 176)
  }, undefined, () => { firstPageNotified = true })

  assert.deepEqual(calls, [1, 2, 3, 4])
  assert.equal(maximumActive, 2)
  assert.equal(firstPageNotified, true)
  assert.equal(result.items.length, 176)
  assert.equal(result.items[175].id, 'shift-175')
})

test('complete calendar read fails closed on changing owner, totals, duplicate rows, or short page', async () => {
  await assert.rejects(collectCompleteShiftPages(async page => makePage(page, 51, page === 1 ? 'member:one' : 'member:two')), /CALENDAR_COLLECTION_CHANGED/)
  await assert.rejects(collectCompleteShiftPages(async page => makePage(page, page === 1 ? 51 : 50)), /CALENDAR_COLLECTION_CHANGED/)
  await assert.rejects(collectCompleteShiftPages(async page => {
    const result = makePage(page, 51)
    if (page === 2) result.items[0].id = 'shift-49'
    return result
  }), /CALENDAR_COLLECTION_CHANGED/)
  await assert.rejects(collectCompleteShiftPages(async page => {
    const result = makePage(page, 51)
    if (page === 2) result.items.pop()
    return result
  }), /CALENDAR_READ_INCOMPLETE/)
})

test('complete calendar read propagates cancellation after the visible first page', async () => {
  const controller = new AbortController()
  await assert.rejects(collectCompleteShiftPages(async page => makePage(page, 51), controller.signal, () => controller.abort()), /AbortError/)
})
