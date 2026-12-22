import { shiftService } from './dataService'
import type { ListFilters, ShiftListPage } from './operationsPageService'

const CALENDAR_PAGE_SIZE = 50

/** Collect a stable, complete shift window while keeping reads bounded. */
export async function collectCompleteShiftPages(
  getPage: (page: number, signal?: AbortSignal) => Promise<ShiftListPage>,
  signal?: AbortSignal,
  onFirstPage?: (first: ShiftListPage) => void,
): Promise<ShiftListPage> {
  signal?.throwIfAborted()
  const first = await getPage(1, signal)
  if (first.page !== 1 || first.pageSize !== CALENDAR_PAGE_SIZE || !Number.isSafeInteger(first.total) || first.total < 0 || !Array.isArray(first.items) || !Array.isArray(first.registrations)) {
    throw new Error('CALENDAR_RESPONSE_INVALID')
  }

  const items: ShiftListPage['items'] = []
  const registrations = new Map<string, ShiftListPage['registrations'][number]>()
  const ids = new Set<string>()
  const acceptPage = (result: ShiftListPage, page: number) => {
    if (result.page !== page || result.pageSize !== CALENDAR_PAGE_SIZE || result.total !== first.total || result.ownerKey !== first.ownerKey || !Array.isArray(result.items) || !Array.isArray(result.registrations)) {
      throw new Error('CALENDAR_COLLECTION_CHANGED')
    }
    const expectedRows = Math.min(CALENDAR_PAGE_SIZE, Math.max(0, first.total - (page - 1) * CALENDAR_PAGE_SIZE))
    if (result.items.length !== expectedRows) throw new Error('CALENDAR_READ_INCOMPLETE')
    for (const item of result.items) {
      if (!item.id || ids.has(item.id)) throw new Error('CALENDAR_COLLECTION_CHANGED')
      ids.add(item.id)
      items.push(item)
    }
    for (const registration of result.registrations) {
      if (!registration.id || registrations.has(registration.id)) throw new Error('CALENDAR_COLLECTION_CHANGED')
      registrations.set(registration.id, registration)
    }
  }

  acceptPage(first, 1)
  if (first.items.length < first.total && !signal?.aborted) onFirstPage?.(first)
  const pageCount = Math.ceil(first.total / CALENDAR_PAGE_SIZE)
  for (let page = 2; page <= pageCount; page += 2) {
    signal?.throwIfAborted()
    const pages = Array.from({ length: Math.min(2, pageCount - page + 1) }, (_, index) => page + index)
    const results = await Promise.all(pages.map(nextPage => getPage(nextPage, signal)))
    signal?.throwIfAborted()
    results.forEach((result, index) => acceptPage(result, pages[index]))
  }
  if (items.length !== first.total) throw new Error('CALENDAR_READ_INCOMPLETE')
  return { ...first, items, registrations: [...registrations.values()] }
}

export async function readCalendarWindow(
  filters: ListFilters,
  signal?: AbortSignal,
  onFirstPage?: (first: ShiftListPage) => void,
  registrationMode?: 'open' | 'mine',
): Promise<ShiftListPage> {
  if (!filters.from || !filters.to) throw new Error('CALENDAR_RANGE_REQUIRED')
  signal?.throwIfAborted()
  const getPage = (page: number, requestSignal?: AbortSignal) => registrationMode
    ? shiftService.getRegistrationPage(registrationMode, { page, pageSize: CALENDAR_PAGE_SIZE, filters }, requestSignal)
    : shiftService.getCalendarPage({ page, pageSize: CALENDAR_PAGE_SIZE, filters }, requestSignal)
  return collectCompleteShiftPages(getPage, signal, onFirstPage)
}
