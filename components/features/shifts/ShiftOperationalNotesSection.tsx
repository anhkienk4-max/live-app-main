'use client'

import * as React from 'react'
import type {
  Shift,
  ShiftOperationalNote,
  ShiftOperationalNoteCategory,
  ShiftRegistration,
  User,
} from '@/lib/types/database.types'
import { StandaloneIncidentPanel } from '@/components/features/shifts/StandaloneIncidentPanel'
import { shiftNoteService } from '@/lib/services/shiftNoteService'
import { createShiftNoteRequestGuard } from '@/lib/utils/shiftNoteRequestGuard'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { format } from 'date-fns'
import { vi, enUS } from 'date-fns/locale'
import { useTranslation } from '@/lib/i18n'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileEdit,
  FileText,
  MessageSquarePlus,
  RefreshCw,
  Save,
  Send,
  ShoppingBag,
  Users,
  XCircle,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

interface ShiftOperationalNotesSectionProps {
  shift: Shift
  currentUser: User | null
  registrations: ShiftRegistration[]
}

interface CategoryTemplate {
  category: ShiftOperationalNoteCategory
  labelVi: string
  labelEn: string
  icon: React.ComponentType<{ className?: string }>
  colorClass: string
  defaultTextVi: string
  defaultTextEn: string
}

const CATEGORY_TEMPLATES: CategoryTemplate[] = [
  {
    category: 'normal',
    labelVi: 'Bình thường',
    labelEn: 'Normal',
    icon: CheckCircle2,
    colorClass: 'border-green-200 bg-green-50 text-green-800',
    defaultTextVi: 'Ca diễn ra bình thường, đầy đủ thiết bị và đúng tiến độ.',
    defaultTextEn: 'Shift completed normally with all equipment and on schedule.',
  },
  {
    category: 'attendance',
    labelVi: 'Đi trễ / Về sớm',
    labelEn: 'Attendance',
    icon: Clock,
    colorClass: 'border-amber-200 bg-amber-50 text-amber-800',
    defaultTextVi: 'Ghi rõ sự kiện, thời điểm quan sát và thông tin đã xác minh.',
    defaultTextEn: 'Record the event, observed time and verified facts.',
  },
  {
    category: 'swap',
    labelVi: 'Đổi ca / PASS',
    labelEn: 'Swap / PASS',
    icon: Users,
    colorClass: 'border-blue-200 bg-blue-50 text-blue-800',
    defaultTextVi: 'Đổi ca: đã xác nhận nhân sự thay thế cho ca trực.',
    defaultTextEn: 'Shift swap confirmed with substitute staff.',
  },
  {
    category: 'incident',
    labelVi: 'Sự cố kỹ thuật',
    labelEn: 'Incident',
    icon: AlertTriangle,
    colorClass: 'border-red-200 bg-red-50 text-red-800',
    defaultTextVi: 'Sự cố kỹ thuật âm thanh / đường truyền 10 phút, đã khắc phục.',
    defaultTextEn: 'Technical audio/network glitch for 10 mins, resolved.',
  },
  {
    category: 'sales',
    labelVi: 'Doanh số / SKU',
    labelEn: 'Sales / Product',
    icon: ShoppingBag,
    colorClass: 'border-purple-200 bg-purple-50 text-purple-800',
    defaultTextVi: 'Bán vượt chỉ tiêu 120%, cháy hàng một số SKU chính.',
    defaultTextEn: 'Exceeded sales target by 120%, top SKUs sold out.',
  },
  {
    category: 'other',
    labelVi: 'Khác',
    labelEn: 'Other',
    icon: FileText,
    colorClass: 'border-slate-200 bg-slate-50 text-slate-700',
    defaultTextVi: '',
    defaultTextEn: '',
  },
]

export interface ShiftNoteDraftEntry {
  text: string
  noteId?: string | null
  version?: number
  category?: ShiftOperationalNoteCategory
  affectedUserId?: string
  authorId?: string
  dirty?: boolean
}

export const SHIFT_NOTE_DRAFT_CACHE = new Map<string, ShiftNoteDraftEntry>()

export function getShiftNoteDraftKey(shiftId: string, userId?: string | null): string {
  return userId ? `${shiftId}:${userId}` : ''
}

export interface ResolveShiftNoteDraftInput {
  shiftId: string
  currentShiftId: string
  currentUser: { id: string; business_user_id?: string } | null
  currentUserId?: string
  serverNotes: ShiftOperationalNote[]
  cachedEntry?: ShiftNoteDraftEntry | null
}

export interface ResolveShiftNoteDraftResult {
  isStale: boolean
  noteText?: string
  category?: ShiftOperationalNoteCategory
  affectedUserId?: string
  editingNoteId: string | null
  editingVersion: number
  updatedCacheEntry?: ShiftNoteDraftEntry | null
  conflict?: boolean
}

export function resolveShiftNoteDraftState(
  input: ResolveShiftNoteDraftInput
): ResolveShiftNoteDraftResult {
  // Protect against stale asynchronous responses when switching shifts or accounts
  if (input.shiftId !== input.currentShiftId || input.currentUser?.id !== input.currentUserId) {
    return {
      isStale: true,
      editingNoteId: null,
      editingVersion: 1,
    }
  }

  const ownDrafts = input.serverNotes.filter(n =>
    n.shift_id === input.shiftId &&
    ((n as unknown as { workflow_state?: string }).workflow_state ?? n.status) === 'draft' &&
    (n.author_id === input.currentUser?.id || n.author_id === input.currentUser?.business_user_id)
  )
  const cached = input.cachedEntry?.authorId && input.cachedEntry.authorId !== input.currentUserId
    ? null : input.cachedEntry
  const matchingDraft = cached?.noteId ? ownDrafts.find(n => n.id === cached.noteId) : undefined
  if (matchingDraft && cached?.version && matchingDraft.version < cached.version) {
    return { isStale: true, editingNoteId: cached.noteId ?? null, editingVersion: cached.version }
  }

  if (cached && cached.dirty !== false) {
    // A locally edited payload is bound to the version and identity it was
    // based on. Never silently rebase it onto a newer server row or another
    // draft. Even an unbound local draft requires explicit selection if a
    // server draft already exists.
    const conflict = cached.noteId
      ? !matchingDraft || !Number.isInteger(cached.version) || matchingDraft.version !== cached.version
      : ownDrafts.length > 0
    return {
      isStale: false,
      conflict,
      noteText: cached.text,
      category: cached.category ?? 'normal',
      affectedUserId: cached.affectedUserId ?? '',
      editingNoteId: cached.noteId ?? null,
      editingVersion: cached.version ?? 1,
      updatedCacheEntry: { ...cached, dirty: true, authorId: input.currentUserId },
    }
  }

  // A clean cache may refresh from the exact server draft; it must not carry
  // stale local text forward. A deleted/submitted cached row is not rebound.
  const myDraft = cached?.noteId ? matchingDraft : ownDrafts[0]
  if (myDraft) {
    return {
      isStale: false,
      conflict: false,
      noteText: myDraft.note,
      category: myDraft.category,
      affectedUserId: myDraft.affected_user_id ?? '',
      editingNoteId: myDraft.id,
      editingVersion: myDraft.version ?? 1,
      updatedCacheEntry: {
        text: myDraft.note,
        noteId: myDraft.id,
        version: myDraft.version ?? 1,
        category: myDraft.category,
        affectedUserId: myDraft.affected_user_id ?? '',
        authorId: input.currentUserId,
        dirty: false,
      },
    }
  }

  return {
    isStale: false,
    conflict: false,
    noteText: '',
    category: 'normal',
    affectedUserId: '',
    editingNoteId: null,
    editingVersion: 1,
    updatedCacheEntry: null,
  }
}

// The v1 RPC submit action is a state transition, not a content mutation.
// Require the exact persisted payload and CAS identity before publishing.
export function canPublishShiftNoteDraft(
  draft: ShiftOperationalNote | undefined,
  input: { shiftId: string; userId: string; noteId: string | null; version: number; text: string; category: ShiftOperationalNoteCategory; affectedUserId?: string | null },
): boolean {
  return Boolean(draft && input.noteId && draft.id === input.noteId
    && draft.shift_id === input.shiftId && draft.author_id === input.userId
    && ((draft as { workflow_state?: string }).workflow_state ?? draft.status) === 'draft'
    && draft.version === input.version && draft.note === input.text.trim()
    && draft.category === input.category
    && (draft.affected_user_id || null) === (input.affectedUserId || null))
}

export interface ExecuteSaveNoteParams {
  asDraft: boolean
  shiftId: string
  shiftDate: string
  currentUser: { id: string } | null
  noteText: string
  category: ShiftOperationalNoteCategory
  affectedUserId?: string | null
  persistedDraft?: ShiftOperationalNote
  existingNoteContext?: Pick<ShiftOperationalNote, 'actual_event_time' | 'affected_role' | 'affected_user_id' | 'staffing_segment_id' | 'canonical_incident_id'>
  editingNoteId: string | null
  editingVersion: number
  idempotencyKey: string
  service?: {
    saveDraft: (params: {
      noteId: string | null
      expectedVersion: number | null
      shiftId: string
      businessDate: string
      category: ShiftOperationalNoteCategory
      note: string
      affectedUserId: string | null
      actualEventTime?: string | null
      affectedRole?: ShiftOperationalNote['affected_role']
      staffingSegmentId?: string | null
      canonicalIncidentId?: string | null
      idempotencyKey: string
    }) => Promise<{ note?: { id?: string; version?: number } } | null | void>
    submitNote: (params: {
      noteId: string
      expectedVersion: number
      idempotencyKey: string
    }) => Promise<unknown>
  }
  draftCache?: Map<string, ShiftNoteDraftEntry>
  canApplyResult?: () => boolean
}

export interface ExecuteSaveNoteResult {
  success: boolean
  isStale?: boolean
  resolvedNoteId?: string | null
  resolvedVersion?: number
  isConflict?: boolean
  isSchemaError?: boolean
  error?: unknown
  retainedIdempotencyKey?: string
  nextIdempotencyKey?: string
}

export async function executeSaveNoteOperation(
  params: ExecuteSaveNoteParams
): Promise<ExecuteSaveNoteResult> {
  const {
    asDraft,
    shiftId,
    shiftDate,
    currentUser,
    noteText,
    category,
    affectedUserId,
    editingNoteId,
    editingVersion,
    idempotencyKey,
    service = shiftNoteService,
    draftCache = SHIFT_NOTE_DRAFT_CACHE,
  } = params

  if (!currentUser || !noteText.trim()) {
    return { success: false }
  }

  const draftKey = getShiftNoteDraftKey(shiftId, currentUser.id)
  const currentKey = idempotencyKey || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `idemp-${Date.now()}`)

  const staleResult = (): ExecuteSaveNoteResult => ({ success: false, isStale: true, retainedIdempotencyKey: currentKey })
  if (params.canApplyResult?.() === false) return staleResult()
  try {
    if (asDraft) {
      const res = await service.saveDraft({
        noteId: editingNoteId,
        expectedVersion: editingNoteId ? editingVersion : null,
        shiftId,
        businessDate: shiftDate,
        category,
        note: noteText.trim(),
        affectedUserId: affectedUserId || null,
        ...(editingNoteId && params.existingNoteContext ? {
          actualEventTime: params.existingNoteContext.actual_event_time ?? null,
          affectedRole: (affectedUserId || null) === (params.existingNoteContext.affected_user_id ?? null)
            ? params.existingNoteContext.affected_role ?? null : null,
          staffingSegmentId: params.existingNoteContext.staffing_segment_id ?? null,
          canonicalIncidentId: params.existingNoteContext.canonical_incident_id ?? null,
        } : {}),
        idempotencyKey: currentKey,
      })
      if (params.canApplyResult?.() === false) return staleResult()
      const resolvedId = (res as { note?: { id?: string } })?.note?.id ?? editingNoteId
      const resolvedVersion = (res as { note?: { version?: number } })?.note?.version ?? editingVersion
      if (draftKey && draftCache) {
        draftCache.set(draftKey, {
          text: noteText.trim(),
          noteId: resolvedId,
          version: resolvedVersion,
          category,
          affectedUserId: affectedUserId || undefined,
          authorId: currentUser.id,
          dirty: false,
        })
      }
      const nextKey = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `idemp-${Date.now()}`
      return {
        success: true,
        resolvedNoteId: resolvedId,
        resolvedVersion,
        nextIdempotencyKey: nextKey,
      }
    } else {
      if (!editingNoteId || !canPublishShiftNoteDraft(params.persistedDraft, {
        shiftId, userId: currentUser.id, noteId: editingNoteId, version: editingVersion,
        text: noteText, category, affectedUserId,
      })) {
        return { success: false, error: new Error('NOTE_SAVE_DRAFT_REQUIRED'), retainedIdempotencyKey: currentKey }
      }
      await service.submitNote({
        noteId: editingNoteId,
        expectedVersion: editingVersion,
        idempotencyKey: currentKey,
      })
      if (params.canApplyResult?.() === false) return staleResult()
      if (draftKey && draftCache) {
        draftCache.delete(draftKey)
      }
      const nextKey = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `idemp-${Date.now()}`
      return {
        success: true,
        resolvedNoteId: null,
        resolvedVersion: 1,
        nextIdempotencyKey: nextKey,
      }
    }
  } catch (err: unknown) {
    if (params.canApplyResult?.() === false) return staleResult()
    const isConflict =
      err instanceof Error &&
      (err.message.includes('NOTE_VERSION_CONFLICT') ||
        (err as { code?: string }).code === 'NOTE_VERSION_CONFLICT')
    const isSchemaError =
      err instanceof Error &&
      (err.message.includes('SCHEMA_NOT_DEPLOYED') ||
        err.message.includes('D2_WORKFLOW_UNAVAILABLE') ||
        (err as { code?: string }).code === 'SCHEMA_NOT_DEPLOYED' ||
        (err as { code?: string }).code === 'D2_WORKFLOW_UNAVAILABLE')

    return {
      success: false,
      isConflict,
      isSchemaError,
      error: err,
      retainedIdempotencyKey: currentKey,
    }
  }
}

export function ShiftOperationalNotesSection(props: ShiftOperationalNotesSectionProps) {
  return <ShiftOperationalNotesEditor key={`${props.shift.id}:${props.currentUser?.id ?? 'anonymous'}`} {...props} />
}

function ShiftOperationalNotesEditor({
  shift,
  currentUser,
  registrations,
}: ShiftOperationalNotesSectionProps) {
  const { language } = useTranslation()
  const { toast } = useToast()
  const isVi = language === 'vi'
  const draftKey = currentUser ? `${shift.id}:${currentUser.id}` : ''
  const initialCached = draftKey ? SHIFT_NOTE_DRAFT_CACHE.get(draftKey) : null
  const [requests] = React.useState(createShiftNoteRequestGuard)
  React.useEffect(() => {
    requests.activate()
    return () => requests.dispose()
  }, [requests])

  const [notes, setNotes] = React.useState<ShiftOperationalNote[]>([])
  const [loading, setLoading] = React.useState(true)
  const [schemaUnavailable, setSchemaUnavailable] = React.useState(false)
  const [category, setCategory] = React.useState<ShiftOperationalNoteCategory>(() => initialCached?.category ?? 'normal')
  const [noteText, setNoteText] = React.useState(() => initialCached?.text ?? '')
  const [submitting, setSubmitting] = React.useState(false)
  const [draftConflict, setDraftConflict] = React.useState(false)
  const [affectedUserId, setAffectedUserId] = React.useState(() => initialCached?.affectedUserId ?? '')
  const [editingNoteId, setEditingNoteId] = React.useState<string | null>(() => initialCached?.noteId ?? null)
  const [editingVersion, setEditingVersion] = React.useState<number>(() => initialCached?.version ?? 1)
  const [saveState, setSaveState] = React.useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
  const [actionInProgress, setActionInProgress] = React.useState<string | null>(null)
  const [reviewDialog, setReviewDialog] = React.useState<{
    note: ShiftOperationalNote
    action: 'request_correction' | 'reject'
  } | null>(null)
  const [reviewReason, setReviewReason] = React.useState('')
  const idempotencyKeyRef = React.useRef<string>('')
  const reviewActionIdempotencyKeysRef = React.useRef<Map<string, string>>(new Map())

  const getReviewActionKey = (actionKey: string) => {
    let key = reviewActionIdempotencyKeysRef.current.get(actionKey)
    if (!key) {
      key = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `idemp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      reviewActionIdempotencyKeysRef.current.set(actionKey, key)
    }
    return key
  }

  const assignedStaff = React.useMemo(() => {
    const list: Array<{ id: string; name: string; role?: string }> = []
    const seen = new Set<string>()
    for (const r of registrations) {
      if (['approved', 'manually_assigned', 'confirmed'].includes(r.status) && !seen.has(r.user_id)) {
        seen.add(r.user_id)
        list.push({ id: r.user_id, name: r.imported_name || r.user_id, role: r.operational_role })
      }
    }
    if (shift.host_id && !seen.has(shift.host_id)) {
      seen.add(shift.host_id)
      list.push({ id: shift.host_id, name: 'Host: ' + shift.host_id, role: 'host' })
    }
    if (shift.support_id && !seen.has(shift.support_id)) {
      seen.add(shift.support_id)
      list.push({ id: shift.support_id, name: 'Trợ livestream: ' + shift.support_id, role: 'support' })
    }
    if (shift.technical_id && !seen.has(shift.technical_id)) {
      seen.add(shift.technical_id)
      list.push({ id: shift.technical_id, name: 'Kỹ thuật: ' + shift.technical_id, role: 'technical' })
    }
    return list
  }, [registrations, shift.host_id, shift.support_id, shift.technical_id])

  const isAssignedStaff = Boolean(
    currentUser &&
      (registrations.some(
        r =>
          r.user_id === currentUser.id &&
          r.shift_id === shift.id &&
          ['approved', 'manually_assigned'].includes(r.status),
      ) ||
        shift.host_id === currentUser.id ||
        shift.support_id === currentUser.id ||
        shift.technical_id === currentUser.id),
  )

  const isLeaderOrAdmin = Boolean(
    currentUser &&
      (currentUser.role === 'admin' ||
        currentUser.role === 'leader' ||
        currentUser.system_permission === 'admin' ||
        currentUser.system_permission === 'leader'),
  )

  const canAddNote = (isAssignedStaff || isLeaderOrAdmin) && !schemaUnavailable

  const currentShiftId = shift.id
  const currentUserId = currentUser?.id

  const loadNotes = React.useCallback(async () => {
    const request = requests.beginLoad()
    if (!request) return
    try {
      setLoading(true)
      const data = await shiftNoteService.getForShift(currentShiftId)

      // Protect against stale asynchronous responses when switching shifts or accounts
      if (!requests.isCurrent(request)) {
        return
      }

      const draftResult = resolveShiftNoteDraftState({
        shiftId: shift.id,
        currentShiftId,
        currentUser,
        currentUserId,
        serverNotes: data,
        cachedEntry: draftKey ? SHIFT_NOTE_DRAFT_CACHE.get(draftKey) : null,
      })

      if (draftResult.isStale) {
        return
      }

      setNotes(data)
      setSchemaUnavailable(false)
      setDraftConflict(Boolean(draftResult.conflict))
      setEditingNoteId(draftResult.editingNoteId)
      setEditingVersion(draftResult.editingVersion)
      if (draftResult.noteText !== undefined) {
        setNoteText(draftResult.noteText)
      }
      if (draftResult.category !== undefined) {
        setCategory(draftResult.category)
      }
      if (draftResult.affectedUserId !== undefined) {
        setAffectedUserId(draftResult.affectedUserId)
      }
      if (draftKey && draftResult.updatedCacheEntry) {
        SHIFT_NOTE_DRAFT_CACHE.set(draftKey, draftResult.updatedCacheEntry)
      } else if (draftKey && draftResult.updatedCacheEntry === null) {
        SHIFT_NOTE_DRAFT_CACHE.delete(draftKey)
      }
    } catch (err: unknown) {
      if (!requests.isCurrent(request)) {
        return
      }
      if (
        err instanceof Error &&
        (err.message.includes('SCHEMA_NOT_DEPLOYED') ||
          (err as { code?: string }).code === 'SCHEMA_NOT_DEPLOYED')
      ) {
        setSchemaUnavailable(true)
      } else {
        toast({
          title: isVi ? 'Lỗi' : 'Error',
          description: err instanceof Error ? err.message : 'Không thể tải ghi chú.',
          variant: 'destructive',
        })
      }
    } finally {
      if (requests.isCurrent(request)) {
        setLoading(false)
      }
    }
  }, [shift.id, currentShiftId, isVi, toast, draftKey, currentUser, currentUserId, requests])

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load of notes for shift
    void loadNotes()
  }, [loadNotes])

  const cacheLocalEdit = (text: string, nextCategory = category, nextUser = affectedUserId) => {
    requests.editorChanged()
    if (draftKey) {
      SHIFT_NOTE_DRAFT_CACHE.set(draftKey, {
        text, noteId: editingNoteId, version: editingVersion, category: nextCategory,
        affectedUserId: nextUser, authorId: currentUser?.id, dirty: true,
      })
    }
    setSaveState('dirty')
  }

  const handleApplyTemplate = (tmpl: CategoryTemplate) => {
    setCategory(tmpl.category)
    const text = (isVi ? tmpl.defaultTextVi : tmpl.defaultTextEn) || noteText
    setNoteText(text)
    cacheLocalEdit(text, tmpl.category)
  }

  const persistedDraft = editingNoteId ? notes.find(note => note.id === editingNoteId && note.shift_id === shift.id) : undefined
  const publishReady = Boolean(currentUser && canPublishShiftNoteDraft(persistedDraft, {
    shiftId: shift.id, userId: currentUser.id, noteId: editingNoteId, version: editingVersion,
    text: noteText, category, affectedUserId,
  }))

  const handleSaveNote = async (asDraft: boolean) => {
    if (!currentUser || !noteText.trim() || loading || draftConflict || submitting || (!asDraft && !publishReady)) return

    // Editing a persisted draft must retain its segment/incident/event context.
    // Do not send default nulls if the selected persisted note is unavailable.
    const existingNoteContext = editingNoteId
      ? notes.find(note => note.id === editingNoteId && note.shift_id === shift.id)
      : undefined
    if (editingNoteId && (loading || !existingNoteContext)) {
      setSaveState('error')
      toast({ title: isVi ? 'Lỗi' : 'Error', description: isVi ? 'Vui lòng tải lại bản nháp trước khi lưu.' : 'Reload the draft before saving.', variant: 'destructive' })
      return
    }

    const currentIdempotencyKey = idempotencyKeyRef.current || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `idemp-${Date.now()}`)
    idempotencyKeyRef.current = currentIdempotencyKey

    const request = requests.beginMutation()
    if (!request) return
    setSubmitting(true)
    setSaveState('saving')
    try {
      const res = await executeSaveNoteOperation({
        asDraft,
        shiftId: shift.id,
        shiftDate: shift.date,
        currentUser,
        noteText,
        category,
        affectedUserId,
        existingNoteContext,
        persistedDraft,
        editingNoteId,
        editingVersion,
        idempotencyKey: currentIdempotencyKey,
        draftCache: SHIFT_NOTE_DRAFT_CACHE,
        canApplyResult: () => requests.isEditorCurrent(request),
      })

      if (!requests.isCurrent(request)) return
      requests.finishMutation(request)
      if (res.isStale) {
        setSaveState('dirty')
        // The server may have committed. Keep newer input and fetch the real
        // CAS identity; never acknowledge an old response as the current edit.
        await loadNotes()
        return
      }
      if (res.success) {
        if (asDraft) {
          toast({
            title: isVi ? 'Thành công' : 'Success',
            description: isVi ? 'Đã lưu nháp ghi chú trên server.' : 'Draft saved to server.',
            variant: 'success',
          })
          if (res.resolvedNoteId) {
            setEditingNoteId(res.resolvedNoteId)
            setEditingVersion(res.resolvedVersion ?? 1)
          }
          setSaveState('saved')
        } else {
          toast({
            title: isVi ? 'Thành công' : 'Success',
            description: isVi ? 'Đã ghi nhận ghi chú vận hành.' : 'Operational note submitted.',
            variant: 'success',
          })
          if (draftKey) SHIFT_NOTE_DRAFT_CACHE.delete(draftKey)
          setSaveState('saved')
          setNoteText('')
          setEditingNoteId(null)
          setEditingVersion(1)
          setAffectedUserId('')
        }
        idempotencyKeyRef.current = res.nextIdempotencyKey || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `idemp-${Date.now()}`)
        await loadNotes()
      } else {
        setSaveState('error')
        if (res.isSchemaError) {
          setSchemaUnavailable(true)
        }
        toast({
          title: isVi ? 'Lỗi' : 'Error',
          description: res.isConflict
            ? isVi
              ? 'Xung đột phiên bản (CAS): ghi chú đã được sửa đổi bởi người khác. Vui lòng tải lại trước khi lưu.'
              : 'Version conflict (CAS): this note was modified elsewhere. Please refresh before saving.'
            : res.error instanceof Error ? res.error.message : 'Không thể lưu ghi chú.',
          variant: 'destructive',
        })
        if (res.isConflict) {
          setDraftConflict(true)
          void loadNotes()
        }
      }
    } finally {
      if (requests.isCurrent(request)) {
        requests.finishMutation(request)
        setSubmitting(false)
      }
    }
  }

  const handleApproveNote = async (note: ShiftOperationalNote) => {
    const request = requests.beginMutation()
    if (!request) return
    setActionInProgress(note.id)
    const actionKey = `approve-${note.id}`
    const idempotencyKey = getReviewActionKey(actionKey)
    try {
      await shiftNoteService.approveNote({
        noteId: note.id,
        expectedVersion: note.version || 1,
        idempotencyKey,
      })
      if (!requests.isCurrent(request)) return
      requests.finishMutation(request)
      reviewActionIdempotencyKeysRef.current.delete(actionKey)
      toast({
        title: isVi ? 'Thành công' : 'Success',
        description: isVi ? 'Đã phê duyệt ghi chú.' : 'Note approved.',
        variant: 'success',
      })
      await loadNotes()
    } catch (err: unknown) {
      if (!requests.isCurrent(request)) return
      const isConflict = err instanceof Error && err.message.includes('NOTE_VERSION_CONFLICT')
      toast({
        title: isVi ? 'Lỗi' : 'Error',
        description: isConflict
          ? isVi ? 'Xung đột phiên bản (CAS): ghi chú đã bị thay đổi.' : 'Version conflict: note modified.'
          : err instanceof Error ? err.message : 'Không thể duyệt ghi chú.',
        variant: 'destructive',
      })
    } finally {
      if (requests.isCurrent(request)) {
        requests.finishMutation(request)
        setActionInProgress(null)
      }
    }
  }

  const handleConfirmReviewDialog = async () => {
    if (!reviewDialog) return
    const request = requests.beginMutation()
    if (!request) return
    const { note, action } = reviewDialog
    setActionInProgress(note.id)
    const actionKey = `${action}-${note.id}`
    const idempotencyKey = getReviewActionKey(actionKey)
    try {
      if (action === 'request_correction') {
        await shiftNoteService.requestCorrection({
          noteId: note.id,
          expectedVersion: note.version || 1,
          note: reviewReason.trim() || null,
          idempotencyKey,
        })
      } else {
        await shiftNoteService.rejectNote({
          noteId: note.id,
          expectedVersion: note.version || 1,
          reason: reviewReason.trim() || null,
          idempotencyKey,
        })
      }
      if (!requests.isCurrent(request)) return
      requests.finishMutation(request)
      reviewActionIdempotencyKeysRef.current.delete(actionKey)
      toast({
        title: isVi ? 'Thành công' : 'Success',
        description: action === 'request_correction'
          ? (isVi ? 'Đã yêu cầu chỉnh sửa ghi chú.' : 'Correction requested.')
          : (isVi ? 'Đã từ chối ghi chú.' : 'Note rejected.'),
        variant: 'success',
      })
      if (requests.isEditorCurrent(request)) {
        setReviewDialog(null)
        setReviewReason('')
      }
      await loadNotes()
    } catch (err: unknown) {
      if (!requests.isCurrent(request)) return
      toast({
        title: isVi ? 'Lỗi' : 'Error',
        description: err instanceof Error ? err.message : 'Thao tác thất bại.',
        variant: 'destructive',
      })
    } finally {
      if (requests.isCurrent(request)) {
        requests.finishMutation(request)
        setActionInProgress(null)
      }
    }
  }

  const handleResumeDraft = (note: ShiftOperationalNote) => {
    if (submitting || loading || (note.author_id !== currentUser?.id)) return
    if (draftKey && SHIFT_NOTE_DRAFT_CACHE.get(draftKey)?.dirty && !window.confirm(isVi ? 'Bỏ nội dung chưa lưu và mở phiên bản trên server?' : 'Discard unsaved content and open the server version?')) return
    requests.editorChanged()
    setDraftConflict(false)
    setEditingNoteId(note.id)
    setEditingVersion(note.version || 1)
    setNoteText(note.note)
    setCategory(note.category)
    setAffectedUserId(note.affected_user_id || '')
    if (draftKey) {
      SHIFT_NOTE_DRAFT_CACHE.set(draftKey, {
        text: note.note,
        noteId: note.id,
        version: note.version || 1,
        category: note.category,
        affectedUserId: note.affected_user_id || '',
        authorId: currentUser?.id,
        dirty: false,
      })
    }
    // eslint-disable-next-line react-hooks/purity -- event callback resetting idempotency key
    idempotencyKeyRef.current = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `idemp-${Date.now()}`
    setSaveState('idle')
  }

  const handleCancelEditing = () => {
    if (submitting || loading) return
    if (draftKey && SHIFT_NOTE_DRAFT_CACHE.get(draftKey)?.dirty && !window.confirm(isVi ? 'Bỏ nội dung chưa lưu?' : 'Discard unsaved content?')) return
    requests.editorChanged()
    setDraftConflict(false)
    idempotencyKeyRef.current = ''
    setEditingNoteId(null)
    setEditingVersion(1)
    setNoteText('')
    if (draftKey) SHIFT_NOTE_DRAFT_CACHE.delete(draftKey)
    setCategory('normal')
    setAffectedUserId('')
    setSaveState('idle')
  }

  const formatNoteTime = (isoString: string) => {
    try {
      return format(new Date(isoString), 'HH:mm · dd/MM/yyyy', {
        locale: isVi ? vi : enUS,
      })
    } catch {
      return isoString
    }
  }

  return (
    <div className="space-y-4" data-testid="shift-operational-notes-section">
      {isLeaderOrAdmin && currentUser && <StandaloneIncidentPanel key={shift.id+':'+currentUser.id} shiftId={shift.id} registrations={registrations} segments={shift.persisted_staffing_segments ?? shift.staffing_segments} onChanged={()=>{void loadNotes()}} />}
      {schemaUnavailable ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900" data-testid="shift-notes-schema-unavailable">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              {isVi
                ? 'Tính năng Ghi chú vận hành chưa được triển khai trên môi trường này.'
                : 'Operational Notes feature is not yet deployed in this environment.'}
            </span>
          </div>
          <p className="mt-1 text-muted-foreground">
            {isVi
              ? 'Bản di chuyển cơ sở dữ liệu P1 (20261107000000_rc19_shift_operational_notes.sql) đang chờ Owner Review và xác minh môi trường.'
              : 'P1 database migration (20261107000000_rc19_shift_operational_notes.sql) is pending Owner Review and environment verification.'}
          </p>
        </div>
      ) : (
        <>
          {canAddNote ? (
            <Card className="border border-slate-200 shadow-xs">
          <CardHeader className="p-3 pb-2">
            <CardTitle className="text-sm font-semibold flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <MessageSquarePlus className="h-4 w-4 text-primary" />
                {editingNoteId
                  ? isVi ? `Sửa bản nháp (v${editingVersion})` : `Edit Draft (v${editingVersion})`
                  : isVi ? 'Thêm ghi chú vận hành' : 'Add Operational Note'}
              </span>
              <div className="flex items-center gap-2">
                {saveState === 'dirty' && (
                  <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-300 bg-amber-50">
                    {isVi ? 'Chưa lưu' : 'Unsaved'}
                  </Badge>
                )}
                {saveState === 'saving' && (
                  <Badge variant="outline" className="text-[10px] text-blue-600 border-blue-300 bg-blue-50">
                    {isVi ? 'Đang lưu...' : 'Saving...'}
                  </Badge>
                )}
                {saveState === 'saved' && (
                  <Badge variant="outline" className="text-[10px] text-emerald-600 border-emerald-300 bg-emerald-50">
                    {isVi ? 'Đã lưu' : 'Saved'}
                  </Badge>
                )}
                {saveState === 'error' && (
                  <Badge variant="outline" className="text-[10px] text-red-600 border-red-300 bg-red-50">
                    {isVi ? 'Lỗi' : 'Error'}
                  </Badge>
                )}
                <span className="text-xs font-normal text-muted-foreground">
                  {isVi ? 'Gắn với ca trực' : 'Attached to shift'} #{shift.id}
                </span>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-3 pt-0 space-y-3">
            {/* Quick templates chips */}
            <div>
              <p className="text-xs font-medium text-muted-foreground mb-1.5">
                {isVi ? 'Mẫu nhanh theo loại sự kiện:' : 'Quick event templates:'}
              </p>
              <div className="flex flex-wrap gap-1.5" data-testid="note-template-chips">
                {CATEGORY_TEMPLATES.map(tmpl => {
                  const Icon = tmpl.icon
                  const active = category === tmpl.category
                  return (
                    <button
                      type="button"
                      key={tmpl.category}
                      data-testid={`note-chip-${tmpl.category}`}
                      onClick={() => handleApplyTemplate(tmpl)}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium border transition-all cursor-pointer ${
                        active
                          ? `${tmpl.colorClass} ring-2 ring-primary ring-offset-1`
                          : 'border-slate-200 bg-background text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-3 w-3" />
                      {isVi ? tmpl.labelVi : tmpl.labelEn}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="w-full sm:w-44">
                  <Select
                    value={category}
                    onValueChange={v => {
                      setCategory(v as ShiftOperationalNoteCategory)
                      cacheLocalEdit(noteText, v as ShiftOperationalNoteCategory)
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs" data-testid="note-category-select">
                      <SelectValue placeholder={isVi ? 'Chọn phân loại' : 'Select category'} />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORY_TEMPLATES.map(tmpl => (
                        <SelectItem key={tmpl.category} value={tmpl.category} className="text-xs">
                          {isVi ? tmpl.labelVi : tmpl.labelEn}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="w-full sm:w-56">
                  <Select
                    value={affectedUserId || 'none'}
                    onValueChange={v => {
                      const nextUser = v === 'none' ? '' : v
                      setAffectedUserId(nextUser)
                      cacheLocalEdit(noteText, category, nextUser)
                    }}
                  >
                    <SelectTrigger className="h-9 text-xs" data-testid="note-affected-user-select">
                      <SelectValue placeholder={isVi ? 'Nhân sự liên quan' : 'Affected staff'} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none" className="text-xs">
                        {isVi ? '-- Không gắn nhân sự --' : '-- No specific staff --'}
                      </SelectItem>
                      {assignedStaff.map(staff => (
                        <SelectItem key={staff.id} value={staff.id} className="text-xs">
                          {staff.name} {staff.role ? `(${staff.role})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div>
                <Textarea
                  data-testid="operational-note-input"
                  value={noteText}
                  onChange={e => {
                    const val = e.target.value
                    setNoteText(val)
                    cacheLocalEdit(val)
                  }}
                  placeholder={
                    isVi
                      ? 'Nhập chi tiết sự kiện vận hành (sự cố, đi trễ, đổi ca, doanh số, v.v.)...'
                      : 'Enter operational event details...'
                  }
                  className="min-h-[70px] text-xs resize-y"
                  rows={2}
                />
              </div>

              {!publishReady && !draftConflict && noteText.trim() && (
                <p data-testid="note-publish-save-first" className="text-xs text-muted-foreground">{isVi ? 'Lưu nháp nội dung hiện tại trước khi gửi.' : 'Save the current draft before publishing.'}</p>
              )}
              {draftConflict && (
                <div role="alert" data-testid="note-draft-conflict" className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                  {isVi ? 'Bản nháp trên server đã thay đổi. Nội dung chưa lưu vẫn được giữ; hãy sao chép nếu cần rồi mở lại bản nháp từ lịch sử hoặc hủy sửa.' : 'The server draft changed. Your unsaved text is retained; copy it if needed, then reopen the server draft from history or cancel editing.'}
                </div>
              )}
              <div className="flex justify-end items-center gap-2">
                {(editingNoteId || draftConflict) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleCancelEditing}
                    data-testid="cancel-edit-note-btn"
                    className="h-8 text-xs font-medium"
                  >
                    {isVi ? 'Hủy sửa' : 'Cancel'}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="save-draft-operational-note-btn"
                  disabled={loading || submitting || draftConflict || !noteText.trim()}
                  onClick={() => void handleSaveNote(true)}
                  className="h-8 text-xs font-medium"
                >
                  <Save className="mr-1.5 h-3.5 w-3.5" />
                  {submitting && saveState === 'saving'
                    ? isVi ? 'Đang lưu...' : 'Saving...'
                    : isVi ? 'Lưu nháp' : 'Save Draft'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  data-testid="submit-operational-note-btn"
                  disabled={loading || submitting || draftConflict || !publishReady}
                  onClick={() => void handleSaveNote(false)}
                  className="h-8 text-xs font-medium"
                >
                  <Send className="mr-1.5 h-3.5 w-3.5" />
                  {submitting && saveState === 'saving'
                    ? isVi ? 'Đang lưu...' : 'Saving...'
                    : editingNoteId
                    ? isVi ? 'Xuất bản bản sửa' : 'Publish Edit'
                    : isVi ? 'Ghi nhận sự kiện' : 'Record Note'}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-muted/30 p-3 text-xs text-muted-foreground">
          {isVi
            ? 'Chỉ nhân sự được phân công vào ca này hoặc Team Leader / Admin mới có quyền ghi nhận sự kiện vận hành.'
            : 'Only assigned shift staff or Leaders/Admins can record operational notes.'}
        </div>
      )}

      {/* Chronological list of notes */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5 text-muted-foreground" />
            {isVi ? 'Lịch sử sự kiện ca trực' : 'Shift Event History'}
            <Badge variant="secondary" className="ml-1 text-[10px] px-1.5 py-0 h-4">
              {notes.length}
            </Badge>
          </h4>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="refresh-operational-notes-btn"
            onClick={() => void loadNotes()}
            disabled={loading}
            className="h-6 px-2 text-[11px] text-muted-foreground"
          >
            <RefreshCw className={`h-3 w-3 mr-1 ${loading ? 'animate-spin' : ''}`} />
            {isVi ? 'Tải lại' : 'Refresh'}
          </Button>
        </div>

        {loading ? (
          <div className="text-center py-6 text-xs text-muted-foreground">
            {isVi ? 'Đang tải ghi chú...' : 'Loading notes...'}
          </div>
        ) : notes.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-muted-foreground">
            {isVi
              ? 'Chưa có ghi chú vận hành nào cho ca này.'
              : 'No operational notes recorded for this shift yet.'}
          </div>
        ) : (
          <div className="space-y-2 max-h-[350px] overflow-y-auto pr-1" data-testid="notes-history-list">
            {notes.map(note => {
              const tmpl = CATEGORY_TEMPLATES.find(c => c.category === note.category)
              const isDraft = ((note as { workflow_state?: string }).workflow_state ?? note.status) === 'draft'
              const subjectStaff = note.affected_user_id
                ? assignedStaff.find(s => s.id === note.affected_user_id)?.name || note.affected_user_id
                : null
              return (
                <div
                  key={note.id}
                  data-testid={`note-item-${note.id}`}
                  className={`rounded-lg border p-3 shadow-2xs space-y-1.5 ${
                    isDraft
                      ? 'border-amber-200 bg-amber-50/40'
                      : 'border-slate-100 bg-card'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium border ${
                          tmpl?.colorClass || 'border-slate-200 bg-slate-50 text-slate-700'
                        }`}
                      >
                        {isVi ? tmpl?.labelVi || note.category : tmpl?.labelEn || note.category}
                      </span>
                      {isDraft && (
                        <Badge variant="outline" className="text-[10px] bg-amber-100 text-amber-800 border-amber-300">
                          {isVi ? 'Bản nháp' : 'Draft'}
                        </Badge>
                      )}
                      <span className="text-xs font-semibold text-foreground">
                        {note.author_name || note.author_id}
                      </span>
                      {note.author_role && (
                        <span className="text-[10px] text-muted-foreground capitalize">
                          ({note.author_role})
                        </span>
                      )}
                      {subjectStaff && (
                        <span className="text-[10px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded font-medium">
                          {isVi ? 'Liên quan:' : 'Subject:'} {subjectStaff}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <time className="text-[11px] text-muted-foreground mr-1">
                        {formatNoteTime(note.actual_event_time || note.created_at || note.event_time || '')}
                      </time>
                      {isDraft && canAddNote && note.author_id === currentUser?.id && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => handleResumeDraft(note)}
                          data-testid={`resume-draft-btn-${note.id}`}
                        >
                          <FileEdit className="h-3 w-3 mr-1" />
                          {isVi ? 'Sửa nháp' : 'Edit Draft'}
                        </Button>
                      )}
                      {isLeaderOrAdmin && !isDraft && (
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-[11px] text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50"
                            disabled={actionInProgress === note.id}
                            onClick={() => void handleApproveNote(note)}
                            data-testid={`approve-note-btn-${note.id}`}
                          >
                            <CheckCircle2 className="h-3 w-3 mr-1" />
                            {isVi ? 'Duyệt' : 'Approve'}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-[11px] text-amber-700 hover:text-amber-800 hover:bg-amber-50"
                            disabled={actionInProgress === note.id}
                            onClick={() => {
                              requests.editorChanged()
                              setReviewDialog({ note, action: 'request_correction' })
                              setReviewReason('')
                            }}
                            data-testid={`request-correction-note-btn-${note.id}`}
                          >
                            <FileEdit className="h-3 w-3 mr-1" />
                            {isVi ? 'Sửa' : 'Correction'}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-[11px] text-red-700 hover:text-red-800 hover:bg-red-50"
                            disabled={actionInProgress === note.id}
                            onClick={() => {
                              requests.editorChanged()
                              setReviewDialog({ note, action: 'reject' })
                              setReviewReason('')
                            }}
                            data-testid={`reject-note-btn-${note.id}`}
                          >
                            <XCircle className="h-3 w-3 mr-1" />
                            {isVi ? 'Từ chối' : 'Reject'}
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                    {note.note}
                  </p>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Review Dialog for Correction or Rejection */}
      <Dialog open={Boolean(reviewDialog)} onOpenChange={(open) => { if (!open) { requests.editorChanged(); setReviewDialog(null) } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              {reviewDialog?.action === 'request_correction'
                ? (isVi ? 'Yêu cầu chỉnh sửa ghi chú' : 'Request Note Correction')
                : (isVi ? 'Từ chối ghi chú vận hành' : 'Reject Operational Note')}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {reviewDialog?.action === 'request_correction'
                ? (isVi ? 'Nhập lý do hoặc nội dung cần tác giả sửa đổi:' : 'Enter revision feedback for author:')
                : (isVi ? 'Nhập lý do từ chối ghi nhận sự kiện này:' : 'Enter justification for rejecting this note:')}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <Textarea
              data-testid="note-review-reason-input"
              value={reviewReason}
              onChange={(e) => { requests.editorChanged(); setReviewReason(e.target.value) }}
              placeholder={isVi ? 'Lý do...' : 'Reason...'}
              className="text-xs min-h-[80px]"
              rows={3}
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => { requests.editorChanged(); setReviewDialog(null) }}
              className="text-xs"
            >
              {isVi ? 'Hủy' : 'Cancel'}
            </Button>
            <Button
              type="button"
              variant={reviewDialog?.action === 'reject' ? 'destructive' : 'default'}
              size="sm"
              data-testid="confirm-note-review-btn"
              disabled={actionInProgress === reviewDialog?.note.id || !reviewReason.trim()}
              onClick={() => void handleConfirmReviewDialog()}
              className="text-xs"
            >
              {actionInProgress === reviewDialog?.note.id
                ? (isVi ? 'Đang gửi...' : 'Submitting...')
                : reviewDialog?.action === 'reject'
                ? (isVi ? 'Xác nhận từ chối' : 'Confirm Rejection')
                : (isVi ? 'Gửi yêu cầu' : 'Send Request')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
        </>
      )}
    </div>
  )
}
