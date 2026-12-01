import test from 'node:test'
import assert from 'node:assert/strict'
import {
  getShiftNoteDraftKey,
  resolveShiftNoteDraftState,
  executeSaveNoteOperation,
  canPublishShiftNoteDraft,
  type ShiftNoteDraftEntry,
} from '../components/features/shifts/ShiftOperationalNotesSection.tsx'
import type { ShiftOperationalNote, ShiftOperationalNoteCategory } from '../lib/types/database.types.ts'

const makeDraft = (overrides: Partial<ShiftOperationalNote> = {}): ShiftOperationalNote => ({
  id: 'draft-a', shift_id: 'shift-101', business_date: '2026-11-28',
  date: '2026-11-28', category: 'incident', note: 'Server text',
  status: 'draft', author_id: 'user-actor-1',
  actual_event_time: '2026-11-28T10:00:00.000Z',
  created_at: '2026-11-28T10:00:00.000Z', updated_at: '2026-11-28T10:05:00.000Z',
  version: 4, ...overrides,
})
const resolve = (serverNotes: ShiftOperationalNote[], cachedEntry: ShiftNoteDraftEntry | null) =>
  resolveShiftNoteDraftState({
    shiftId: 'shift-101', currentShiftId: 'shift-101',
    currentUser: { id: 'user-actor-1' }, currentUserId: 'user-actor-1', serverNotes, cachedEntry,
  })

test('D06 CAS: unbound local text is not silently attached to a server draft', () => {
  const result = resolve([makeDraft()], { text: 'Unbound local text', noteId: null, dirty: true })
  assert.equal(result.conflict, true)
  assert.equal(result.noteText, 'Unbound local text')
  assert.equal(result.editingNoteId, null)
  assert.equal(result.updatedCacheEntry?.noteId, null)
})

test('D06 CAS: dirty stale text retains original version and reports conflict', () => {
  const result = resolve([makeDraft({ version: 5 })], { text: 'Unsaved v4', noteId: 'draft-a', version: 4, dirty: true })
  assert.equal(result.conflict, true)
  assert.equal(result.noteText, 'Unsaved v4')
  assert.equal(result.editingVersion, 4)
  assert.equal(result.updatedCacheEntry?.version, 4)
})

test('D06 CAS: exact same draft/version preserves local edits without conflict', () => {
  const result = resolve([makeDraft()], { text: 'Local change', noteId: 'draft-a', version: 4, dirty: true })
  assert.equal(result.conflict, false)
  assert.equal(result.noteText, 'Local change')
  assert.equal(result.editingVersion, 4)
})

test('D06 CAS: no rebind to a different draft even if returned first', () => {
  const result = resolve([makeDraft({ id: 'draft-b', version: 9 }), makeDraft()], { text: 'Local change', noteId: 'draft-a', version: 4, dirty: true })
  assert.equal(result.conflict, false)
  assert.equal(result.editingNoteId, 'draft-a')
  assert.equal(result.editingVersion, 4)
})

test('D06 CAS: deleted or inaccessible dirty draft stays bound and blocked', () => {
  const result = resolve([makeDraft({ id: 'draft-b' })], { text: 'Local change', noteId: 'draft-a', version: 4, dirty: true })
  assert.equal(result.conflict, true)
  assert.equal(result.editingNoteId, 'draft-a')
  assert.equal(result.noteText, 'Local change')
})

test('D06 CAS: clean cache adopts authoritative content and version together', () => {
  const result = resolve([makeDraft({ version: 5, note: 'Other session updated' })], { text: 'Old saved text', noteId: 'draft-a', version: 4, dirty: false })
  assert.equal(result.conflict, false)
  assert.equal(result.noteText, 'Other session updated')
  assert.equal(result.editingVersion, 5)
  assert.equal(result.updatedCacheEntry?.dirty, false)
})

test('D06 CAS: clean cache for removed note is cleared instead of rebinding', () => {
  const result = resolve([makeDraft({ id: 'draft-b' })], { text: 'Old saved text', noteId: 'draft-a', version: 4, dirty: false })
  assert.equal(result.editingNoteId, null)
  assert.equal(result.noteText, '')
  assert.equal(result.updatedCacheEntry, null)
})

test('D06 CAS: empty local edits do not restore stale server text', () => {
  const result = resolve([makeDraft()], { text: '', noteId: 'draft-a', version: 4, dirty: true })
  assert.equal(result.noteText, '')
  assert.equal(result.conflict, false)
})

test('D06 CAS: wrong-shift and wrong-author drafts cannot become local edit targets', () => {
  const result = resolve([makeDraft({ shift_id: 'other-shift' }), makeDraft({ author_id: 'other-user' })], { text: 'Own unsaved text', noteId: null, dirty: true })
  assert.equal(result.conflict, false)
  assert.equal(result.editingNoteId, null)
})

test('D06 Persistent Draft: Server draft restores content and seeds cache when local cache has no unsaved text', () => {
  const serverDraftNote: ShiftOperationalNote = {
    id: 'server-note-789',
    shift_id: 'shift-102',
    business_date: '2026-11-28',
    date: '2026-11-28',
    category: 'swap',
    note: 'Authoritative server draft content',
    status: 'draft',
    author_id: 'user-actor-2',
    author_name: 'Staff Two',
    author_role: 'host',
    actual_event_time: '2026-11-28T14:00:00.000Z',
    event_time: '2026-11-28T14:00:00.000Z',
    version: 2,
    created_at: '2026-11-28T14:00:00.000Z',
    updated_at: '2026-11-28T14:10:00.000Z',
  }

  const result = resolveShiftNoteDraftState({
    shiftId: 'shift-102',
    currentShiftId: 'shift-102',
    currentUser: { id: 'user-actor-2' },
    currentUserId: 'user-actor-2',
    serverNotes: [serverDraftNote],
    cachedEntry: null,
  })

  assert.equal(result.isStale, false)
  assert.equal(result.noteText, 'Authoritative server draft content')
  assert.equal(result.category, 'swap')
  assert.equal(result.editingNoteId, 'server-note-789')
  assert.equal(result.editingVersion, 2)

  assert.ok(result.updatedCacheEntry)
  assert.equal(result.updatedCacheEntry?.text, 'Authoritative server draft content')
  assert.equal(result.updatedCacheEntry?.noteId, 'server-note-789')
  assert.equal(result.updatedCacheEntry?.version, 2)
  assert.equal(result.updatedCacheEntry?.category, 'swap')
})

test('D06 Persistent Draft: Mutation payload for saveDraft and submitNote includes authoritative noteId and expectedVersion (prevents duplicate drafts)', async () => {
  interface DraftPayload {
    noteId: string | null
    expectedVersion: number | null
    shiftId: string
    businessDate: string
    category: ShiftOperationalNoteCategory
    note: string
    affectedUserId: string | null
    idempotencyKey: string
  }
  interface SubmitPayload {
    noteId: string
    expectedVersion: number
    idempotencyKey: string
  }

  let saveDraftPayload: DraftPayload | null = null
  let submitNotePayload: SubmitPayload | null = null

  const mockService = {
    saveDraft: async (payload: DraftPayload) => {
      saveDraftPayload = payload
      return { note: { id: payload.noteId || 'created-id', version: (payload.expectedVersion ?? 0) + 1 } }
    },
    submitNote: async (payload: SubmitPayload) => {
      submitNotePayload = payload
      return { success: true }
    },
  }

  const testCache = new Map<string, ShiftNoteDraftEntry>()

  // 1. saveDraft must include noteId and expectedVersion
  const saveResult = await executeSaveNoteOperation({
    asDraft: true,
    shiftId: 'shift-103',
    shiftDate: '2026-11-28',
    currentUser: { id: 'user-author-1' },
    noteText: 'Updated draft content',
    category: 'incident',
    affectedUserId: 'affected-user-55',
    editingNoteId: 'existing-draft-id-999',
    editingVersion: 5,
    idempotencyKey: 'idemp-save-1',
    service: mockService,
    draftCache: testCache,
  })

  assert.equal(saveResult.success, true)
  assert.ok(saveDraftPayload)
  assert.equal(saveDraftPayload?.noteId, 'existing-draft-id-999')
  assert.equal(saveDraftPayload?.expectedVersion, 5)
  assert.equal(saveDraftPayload?.shiftId, 'shift-103')
  assert.equal(saveDraftPayload?.businessDate, '2026-11-28')
  assert.equal(saveDraftPayload?.category, 'incident')
  assert.equal(saveDraftPayload?.note, 'Updated draft content')
  assert.equal(saveDraftPayload?.affectedUserId, 'affected-user-55')
  assert.equal(saveDraftPayload?.idempotencyKey, 'idemp-save-1')

  // Cache was updated with new version
  const cachedAfterSave = testCache.get('shift-103:user-author-1')
  assert.ok(cachedAfterSave)
  assert.equal(cachedAfterSave?.noteId, 'existing-draft-id-999')
  assert.equal(cachedAfterSave?.version, 6)

  // 2. submitNote must also include noteId and expectedVersion
  const submitResult = await executeSaveNoteOperation({
    asDraft: false,
    shiftId: 'shift-103',
    shiftDate: '2026-11-28',
    currentUser: { id: 'user-author-1' },
    noteText: 'Updated draft content',
    persistedDraft: makeDraft({ id: 'existing-draft-id-999', shift_id: 'shift-103', author_id: 'user-author-1', version: 6, note: 'Updated draft content', category: 'incident', affected_user_id: 'affected-user-55' }),
    category: 'incident',
    affectedUserId: 'affected-user-55',
    editingNoteId: 'existing-draft-id-999',
    editingVersion: 6,
    idempotencyKey: 'idemp-submit-1',
    service: mockService,
    draftCache: testCache,
  })

  assert.equal(submitResult.success, true)
  assert.ok(submitNotePayload)
  assert.equal(submitNotePayload?.noteId, 'existing-draft-id-999')
  assert.equal(submitNotePayload?.expectedVersion, 6)
  assert.deepEqual(submitNotePayload, { noteId: 'existing-draft-id-999', expectedVersion: 6, idempotencyKey: 'idemp-submit-1' })

  // Cache entry deleted after submit
  assert.equal(testCache.has('shift-103:user-author-1'), false)
})

test('D06 Persistent Draft: Stale-version writes on CAS conflict (NOTE_VERSION_CONFLICT) are detected and fail safe', async () => {
  const conflictService = {
    saveDraft: async () => {
      const err = Object.assign(new Error('NOTE_VERSION_CONFLICT: Draft version mismatch during CAS write'), {
        code: 'NOTE_VERSION_CONFLICT',
      })
      throw err
    },
    submitNote: async () => {
      throw new Error('Unused')
    },
  }

  const result = await executeSaveNoteOperation({
    asDraft: true,
    shiftId: 'shift-104',
    shiftDate: '2026-11-28',
    currentUser: { id: 'user-author-2' },
    noteText: 'Stale draft edit attempt',
    category: 'normal',
    editingNoteId: 'stale-note-id',
    editingVersion: 1, // Stale version
    idempotencyKey: 'idemp-conflict-test',
    service: conflictService,
  })

  assert.equal(result.success, false)
  assert.equal(result.isConflict, true)
  assert.equal(result.retainedIdempotencyKey, 'idemp-conflict-test')
})

test('D06 Persistent Draft: Protection against stale asynchronous responses when switching shifts or accounts', () => {
  const serverDraftNote: ShiftOperationalNote = {
    id: 'server-note-old',
    shift_id: 'shift-prev',
    business_date: '2026-11-27',
    date: '2026-11-27',
    category: 'normal',
    note: 'Old shift note',
    status: 'draft',
    author_id: 'user-old',
    author_name: 'Old User',
    author_role: 'host',
    actual_event_time: '2026-11-27T10:00:00.000Z',
    event_time: '2026-11-27T10:00:00.000Z',
    created_at: '2026-11-27T10:00:00.000Z',
    updated_at: '2026-11-27T10:00:00.000Z',
  }

  // 1. Shift mismatch (user navigated to shift-curr while shift-prev response was in flight)
  const shiftMismatch = resolveShiftNoteDraftState({
    shiftId: 'shift-curr',
    currentShiftId: 'shift-prev',
    currentUser: { id: 'user-curr' },
    currentUserId: 'user-curr',
    serverNotes: [serverDraftNote],
    cachedEntry: null,
  })
  assert.equal(shiftMismatch.isStale, true)

  // 2. User mismatch (user switched accounts while response was in flight)
  const userMismatch = resolveShiftNoteDraftState({
    shiftId: 'shift-curr',
    currentShiftId: 'shift-curr',
    currentUser: { id: 'user-b' },
    currentUserId: 'user-a',
    serverNotes: [serverDraftNote],
    cachedEntry: null,
  })
  assert.equal(userMismatch.isStale, true)
})

test('D06 Persistent Draft: Cache isolation by authenticated identity and shift (${shift.id}:${currentUser.id})', () => {
  // Key format is strictly `${shiftId}:${userId}`
  assert.equal(getShiftNoteDraftKey('shift-100', 'user-alpha'), 'shift-100:user-alpha')
  assert.equal(getShiftNoteDraftKey('shift-100', 'user-beta'), 'shift-100:user-beta')
  assert.equal(getShiftNoteDraftKey('shift-200', 'user-alpha'), 'shift-200:user-alpha')

  // Different users on same shift have isolated keys
  assert.notEqual(
    getShiftNoteDraftKey('shift-100', 'user-alpha'),
    getShiftNoteDraftKey('shift-100', 'user-beta')
  )

  // Same user on different shifts has isolated keys
  assert.notEqual(
    getShiftNoteDraftKey('shift-100', 'user-alpha'),
    getShiftNoteDraftKey('shift-200', 'user-alpha')
  )

  // Unauthenticated or null user fails closed to empty key (no cross-tenant or unauthenticated leakage)
  assert.equal(getShiftNoteDraftKey('shift-100', null), '')
  assert.equal(getShiftNoteDraftKey('shift-100', undefined), '')
  assert.equal(getShiftNoteDraftKey('shift-100', ''), '')
})

test('D06 Persistent Draft: Idempotency key preserved on retry, new key generated on successful save', async () => {
  let attemptCount = 0
  const flakyService = {
    saveDraft: async () => {
      attemptCount++
      if (attemptCount === 1) {
        throw new Error('Network timeout during save')
      }
      return { note: { id: 'note-retry-success', version: 2 } }
    },
    submitNote: async () => ({ success: true }),
  }

  const initialKey = 'idemp-flaky-retry-key'

  // Attempt 1: Fails
  const firstAttempt = await executeSaveNoteOperation({
    asDraft: true,
    shiftId: 'shift-105',
    shiftDate: '2026-11-28',
    currentUser: { id: 'user-retry-1' },
    noteText: 'Draft to retry',
    category: 'normal',
    editingNoteId: null,
    editingVersion: 1,
    idempotencyKey: initialKey,
    service: flakyService,
  })

  assert.equal(firstAttempt.success, false)
  // MUST retain the exact same idempotency key for safe retry
  assert.equal(firstAttempt.retainedIdempotencyKey, initialKey)

  // Attempt 2: Succeeds using the retained key
  const secondAttempt = await executeSaveNoteOperation({
    asDraft: true,
    shiftId: 'shift-105',
    shiftDate: '2026-11-28',
    currentUser: { id: 'user-retry-1' },
    noteText: 'Draft to retry',
    category: 'normal',
    editingNoteId: null,
    editingVersion: 1,
    idempotencyKey: firstAttempt.retainedIdempotencyKey!,
    service: flakyService,
  })

  assert.equal(secondAttempt.success, true)
  assert.equal(secondAttempt.resolvedNoteId, 'note-retry-success')
  assert.equal(secondAttempt.resolvedVersion, 2)
  // MUST generate a fresh idempotency key for subsequent operations
  assert.ok(secondAttempt.nextIdempotencyKey)
  assert.notEqual(secondAttempt.nextIdempotencyKey, initialKey)
})

test('D06 Publish: new or edited unsaved text never invokes the transition RPC', async () => {
  let calls = 0
  const service = { saveDraft: async () => { throw new Error('unexpected save') }, submitNote: async () => { calls++ } }
  const cache = new Map<string, ShiftNoteDraftEntry>([['shift-101:user-actor-1', { text: 'Unsaved', dirty: true }]])
  const params = {
    asDraft: false, shiftId: 'shift-101', shiftDate: '2026-11-28', currentUser: { id: 'user-actor-1' },
    noteText: 'Unsaved', category: 'incident' as const, editingVersion: 4, idempotencyKey: 'submit-key',
    service, draftCache: cache,
  }
  const newDraft = await executeSaveNoteOperation({ ...params, editingNoteId: null })
  const editedDraft = await executeSaveNoteOperation({ ...params, editingNoteId: 'draft-a', persistedDraft: makeDraft() })
  for (const result of [newDraft, editedDraft]) {
    assert.equal(result.success, false)
    assert.equal((result.error as Error).message, 'NOTE_SAVE_DRAFT_REQUIRED')
  }
  assert.equal(calls, 0)
  assert.equal(cache.get('shift-101:user-actor-1')?.text, 'Unsaved')
})

test('D06 Publish: validates identity, state, exact content, category and subject', () => {
  const input = { shiftId: 'shift-101', userId: 'user-actor-1', noteId: 'draft-a', version: 4,
    text: 'Server text', category: 'incident' as const }
  assert.equal(canPublishShiftNoteDraft(makeDraft(), input), true)
  for (const patch of [
    { version: 5 }, { id: 'other' }, { shift_id: 'other' }, { author_id: 'other' },
    { note: 'Different text' }, { category: 'normal' as const }, { affected_user_id: 'other' },
    { status: 'published' as const },
  ]) assert.equal(canPublishShiftNoteDraft(makeDraft(patch), input), false)
})
