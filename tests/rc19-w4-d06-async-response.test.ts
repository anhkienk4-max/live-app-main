import assert from 'node:assert/strict'
import test from 'node:test'
import { createShiftNoteRequestGuard } from '../lib/utils/shiftNoteRequestGuard.ts'
import {
  executeSaveNoteOperation, resolveShiftNoteDraftState,
  type ShiftNoteDraftEntry,
} from '../components/features/shifts/ShiftOperationalNotesSection.tsx'
import type { ShiftOperationalNote } from '../lib/types/database.types.ts'

const deferred = <T>() => {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const guard = () => { const value = createShiftNoteRequestGuard(); value.activate(); return value }
const draft = (version: number): ShiftOperationalNote => ({
  id: 'note-a', shift_id: 'shift-a', author_id: 'actor-a', business_date: '2026-11-30',
  date: '2026-11-30', category: 'normal', note: 'Saved', status: 'draft', version,
  created_at: '2026-11-30T00:00:00Z', updated_at: '2026-11-30T00:00:00Z',
})
const saveParams = (cache: Map<string, ShiftNoteDraftEntry>) => ({
  asDraft: true, shiftId: 'shift-a', shiftDate: '2026-11-30', currentUser: { id: 'actor-a' },
  noteText: 'Saved', category: 'normal' as const, editingNoteId: 'note-a', editingVersion: 1,
  idempotencyKey: 'stable-request-key', draftCache: cache,
})

test('D06 async: delayed A load cannot apply to B or revive after A -> B -> A', async () => {
  const oldA = guard(), b = guard(), newA = guard()
  const request = oldA.beginLoad()!
  const response = deferred<string>()
  let visible = 'B draft'
  const completion = response.promise.then(value => { if (oldA.isCurrent(request)) visible = value })
  oldA.dispose()
  assert.ok(b.isCurrent(b.beginLoad()!))
  visible = 'New A draft'
  assert.ok(newA.isCurrent(newA.beginLoad()!))
  response.resolve('Old A draft')
  await completion
  assert.equal(visible, 'New A draft')
})

test('D06 async: latest load wins even when an older request resolves last', async () => {
  const requests = guard(), old = requests.beginLoad()!, latest = requests.beginLoad()!
  const first = deferred<number>(), second = deferred<number>()
  let version = 1
  const one = first.promise.then(value => { if (requests.isCurrent(old)) version = value })
  const two = second.promise.then(value => { if (requests.isCurrent(latest)) version = value })
  second.resolve(4); await two
  first.resolve(2); await one
  assert.equal(version, 4)
})

test('D06 async: load started before a mutation is invalid and busy mutations cannot duplicate', () => {
  const requests = guard(), load = requests.beginLoad()!, mutation = requests.beginMutation()!
  assert.equal(requests.isCurrent(load), false)
  assert.equal(requests.beginMutation(), null)
  assert.equal(requests.beginLoad(), null)
  requests.finishMutation(mutation)
  assert.ok(requests.beginLoad())
  const next = requests.beginMutation()!
  assert.equal(requests.isCurrent(mutation), false)
  assert.equal(requests.isCurrent(next), true)
})

test('D06 async: disposed save cannot overwrite a new A cache after leaving and returning', async () => {
  const requests = guard(), request = requests.beginMutation()!
  const response = deferred<{ note: { id: string; version: number } }>()
  const cache = new Map<string, ShiftNoteDraftEntry>([['shift-a:actor-a', { text: 'Saved', noteId: 'note-a', version: 1, dirty: true }]])
  const pending = executeSaveNoteOperation({ ...saveParams(cache), canApplyResult: () => requests.isEditorCurrent(request),
    service: { saveDraft: () => response.promise, submitNote: async () => undefined } })
  requests.dispose()
  const newer = { text: 'New A text', noteId: 'note-a', version: 4, dirty: true }
  cache.set('shift-a:actor-a', newer)
  response.resolve({ note: { id: 'note-a', version: 2 } })
  const result = await pending
  assert.equal(result.isStale, true)
  assert.equal(cache.get('shift-a:actor-a'), newer)
  assert.equal(result.retainedIdempotencyKey, 'stable-request-key')
})

test('D06 async: typing or changing segment-bound note during save preserves new text and CAS', async () => {
  for (const noteId of ['note-a', 'note-in-another-segment']) {
    const requests = guard(), request = requests.beginMutation()!
    const response = deferred<{ note: { id: string; version: number } }>()
    const cache = new Map<string, ShiftNoteDraftEntry>()
    const pending = executeSaveNoteOperation({ ...saveParams(cache), canApplyResult: () => requests.isEditorCurrent(request),
      service: { saveDraft: () => response.promise, submitNote: async () => undefined } })
    requests.editorChanged()
    const newer = { text: 'Typed while waiting', noteId, version: 7, dirty: true }
    cache.set('shift-a:actor-a', newer)
    response.resolve({ note: { id: 'note-a', version: 2 } })
    assert.equal((await pending).isStale, true)
    assert.equal(cache.get('shift-a:actor-a'), newer)
    // A changed editor must not leave the request's busy state stuck forever.
    requests.finishMutation(request)
    assert.ok(requests.beginMutation())
  }
})

test('D06 async: old submit after account switch cannot delete either account cache', async () => {
  const requests = guard(), request = requests.beginMutation()!
  const response = deferred<unknown>()
  const cache = new Map<string, ShiftNoteDraftEntry>([
    ['shift-a:actor-a', { text: 'Saved', noteId: 'note-a', version: 1 }],
    ['shift-a:actor-b', { text: 'Other account private draft', noteId: 'note-b', version: 9, dirty: true }],
  ])
  const before = structuredClone([...cache])
  const pending = executeSaveNoteOperation({ ...saveParams(cache), asDraft: false, persistedDraft: draft(1),
    canApplyResult: () => requests.isEditorCurrent(request),
    service: { saveDraft: async () => undefined, submitNote: () => response.promise } })
  requests.dispose()
  response.resolve({ note: { id: 'note-a', version: 2 } })
  assert.equal((await pending).isStale, true)
  assert.deepEqual([...cache], before)
})

test('D06 async: failed request retains input, original CAS and retry key', async () => {
  const requests = guard(), request = requests.beginMutation()!
  const response = deferred<{ note: { id: string; version: number } }>()
  const cache = new Map<string, ShiftNoteDraftEntry>([['shift-a:actor-a', { text: 'Unsaved draft', noteId: 'note-a', version: 1, dirty: true }]])
  const before = structuredClone([...cache])
  const pending = executeSaveNoteOperation({ ...saveParams(cache), canApplyResult: () => requests.isEditorCurrent(request),
    service: { saveDraft: () => response.promise, submitNote: async () => undefined } })
  response.reject(new Error('NETWORK_ERROR'))
  const result = await pending
  assert.equal(result.success, false)
  assert.equal(result.retainedIdempotencyKey, 'stable-request-key')
  assert.deepEqual([...cache], before)
})

test('D06 async: stale failure after disposal cannot mutate a newer draft or clear it', async () => {
  const requests = guard(), request = requests.beginMutation()!
  const response = deferred<{ note: { id: string; version: number } }>()
  const cache = new Map<string, ShiftNoteDraftEntry>()
  const pending = executeSaveNoteOperation({ ...saveParams(cache), canApplyResult: () => requests.isEditorCurrent(request),
    service: { saveDraft: () => response.promise, submitNote: async () => undefined } })
  requests.dispose()
  const newer = { text: 'Newer text', dirty: true }
  cache.set('shift-a:actor-a', newer)
  response.reject(new Error('NOTE_VERSION_CONFLICT'))
  const result = await pending
  assert.equal(result.isStale, true)
  assert.equal(cache.get('shift-a:actor-a'), newer)
})

test('D06 async: older server CAS cannot downgrade a clean or dirty persisted draft', () => {
  for (const dirty of [false, true]) {
    const result = resolveShiftNoteDraftState({ shiftId: 'shift-a', currentShiftId: 'shift-a',
      currentUser: { id: 'actor-a' }, currentUserId: 'actor-a', serverNotes: [draft(2)],
      cachedEntry: { text: 'Version four', noteId: 'note-a', version: 4, dirty } })
    assert.equal(result.isStale, true)
    assert.equal(result.editingVersion, 4)
  }
})

test('D06 async: StrictMode cleanup invalidates old tokens after reactivation', () => {
  const requests = guard(), before = requests.beginLoad()!
  requests.dispose(); requests.activate()
  assert.equal(requests.isCurrent(before), false)
  assert.ok(requests.isCurrent(requests.beginLoad()!))
})
