'use client'

import { ShiftBrandLogo } from '@/components/features/brands/BrandLogo'
import { useSearchParams } from 'next/navigation'
import * as React from 'react'
import { format, isValid, parseISO } from 'date-fns'
import { enUS, vi } from 'date-fns/locale'
import {
  isStaffedRegistration,
  shiftRegistrationService,
  shiftService,
  swapRequestService,
  type ShiftRoleCapacity,
} from '@/lib/services/dataService'
import type {
  Brand,
  Campaign,
  DeletionImpact,
  OperationalRole,
  Platform,
  Shift,
  ShiftRegistration,
  SupplementalShiftField,
  SupplementalShiftFields,
  ShiftStaffIdentityMatchMethod,
  ShiftStatus,
  User,
  SwapRequest,
} from '@/lib/types/database.types'
import { formatRegistrationErrorMessage, canSelfCancelRegistration } from '@/lib/utils/shiftRegistration'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Calendar,
  Check,
  Clock,
  Download,
  ExternalLink,
  Lock,
  LockOpen,
  MapPin,
  Pencil,
  Trash2,
  UserPlus,
  X,
  Info,
  RefreshCw,
  Layers,
  ShieldAlert,
} from 'lucide-react'
import { useToast } from '@/components/ui/toast'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { CalendarExportDialog } from './CalendarExportDialog'
import { SelfAttendancePanel } from '@/components/features/attendance/SelfAttendancePanel'
import { AdminProxyAttendanceModal } from '@/components/features/attendance/AdminProxyAttendanceModal'
import type { ListFilters } from '@/lib/services/operationsPageService'
import { useTranslation, type Language, type TranslationKey } from '@/lib/i18n'
import { getCurrentBusinessDate, resolveShiftDateTime } from '@/lib/utils/shiftUtils'
import { agencyDisplayLabel, executionSourceDisplayLabel, shiftSourceWarning } from '@/lib/utils/executionSource'
import { LifecycleActionDialog } from '@/components/ui/lifecycle-action-dialog'
import { HistoryPagination } from '@/components/ui/history-pagination'
import { normalizeStaffingDisplayNames } from '@/lib/utils/scheduleImportPreview'
import { deriveShiftStaffIdentityMatches } from '@/lib/utils/staffIdentityMatching'
import { SwapRequestDialog } from '@/components/features/swaps/SwapRequestDialog'
import { ShiftRegistrationActions } from '@/components/features/calendar/ShiftRegistrationActions'
import { deriveShiftAttention } from '@/lib/ui/operational-attention'
import { OperationalStatusStrip } from '@/components/ui/operational-status'
import { ShiftLifecycleActions } from './ShiftLifecycleActions'
import { resolveStaffingLabelsForRole, StaffingLabel } from '@/lib/utils/staffingResolver'
import { ActualStaffingPanel } from './ActualStaffingPanel'
import { AttendancePhotoReviewPanel } from '@/components/features/attendance/AttendancePhotoReviewPanel'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { ShiftOperationalNotesSection } from './ShiftOperationalNotesSection'
import { ShiftStaffingSegmentsPanel } from './ShiftStaffingSegmentsPanel'
import { persistedSegmentToDraft } from '@/lib/utils/staffingSemantics'
import { AtomicStaffingReplacementDialog } from '@/components/features/calendar/AtomicStaffingReplacementDialog'

const operationalRoles: OperationalRole[] = ['host', 'support', 'technical']

const roleRequiredField: Record<OperationalRole, 'required_host_count' | 'required_support_count' | 'required_technical_count'> = {
  host: 'required_host_count',
  support: 'required_support_count',
  technical: 'required_technical_count',
}

const roleImportedNameField: Record<OperationalRole, 'host_names' | 'assistant_names' | 'technical_names'> = {
  host: 'host_names',
  support: 'assistant_names',
  technical: 'technical_names',
}

export type ShiftStaffingLabelValues = {
  host_names: string[]
  assistant_names: string[]
  technical_names: string[]
}

type ShiftStaffingLabelDraft = Record<OperationalRole, string>

export function normalizeShiftStaffingLabelDraft(
  draft: ShiftStaffingLabelDraft,
): ShiftStaffingLabelValues {
  return {
    host_names: normalizeStaffingDisplayNames(draft.host),
    assistant_names: normalizeStaffingDisplayNames(draft.support),
    technical_names: normalizeStaffingDisplayNames(draft.technical),
  }
}

function staffingLabelValuesFromShift(shift: Shift): ShiftStaffingLabelValues {
  return {
    host_names: shift.host_names ?? [],
    assistant_names: shift.assistant_names ?? [],
    technical_names: shift.technical_names ?? [],
  }
}

function staffingLabelDraftFromValues(values: ShiftStaffingLabelValues): ShiftStaffingLabelDraft {
  return {
    host: values.host_names.join(', '),
    support: values.assistant_names.join(', '),
    technical: values.technical_names.join(', '),
  }
}

export function ShiftImportedStaffingLabels({
  shift,
  t,
  testId = 'shift-detail-imported-staffing',
  variant = 'embedded',
}: {
  shift: Shift
  t: (key: TranslationKey) => string
  testId?: string
  variant?: 'embedded' | 'standalone'
}) {
  if (!operationalRoles.some(role => (shift[roleImportedNameField[role]]?.length ?? 0) > 0)) {
    return null
  }

  return (
    <div
      className={variant === 'standalone' ? 'rounded-lg border bg-muted/20 p-4' : 'mt-5 border-t pt-4'}
      data-testid={testId}
    >
      <h4 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('importedStaffingLabels')}</h4>
      <dl className="grid gap-3 sm:grid-cols-3">
        {operationalRoles.map(role => (
          <div key={role}>
            <dt className="text-xs text-muted-foreground">{t(role)}</dt>
            <dd className="mt-1 break-words text-sm font-medium" data-testid={`${testId}-${role}`}>
              {shift[roleImportedNameField[role]]?.join(', ') || '—'}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export function ImportedStaffIdentityMapping({
  busy,
  canAssign,
  onAssign,
  registrations,
  shift,
  t,
  users,
}: {
  busy: boolean
  canAssign: boolean
  onAssign: (
    role: OperationalRole,
    importedName: string,
    userId: string,
    matchMethod: ShiftStaffIdentityMatchMethod,
  ) => Promise<void>
  registrations: ShiftRegistration[]
  shift: Shift
  t: (key: TranslationKey) => string
  users: User[]
}) {
  const [selectedUsers, setSelectedUsers] = React.useState<Record<string, string>>({})
  const matches = React.useMemo(() => deriveShiftStaffIdentityMatches({
    host: shift.host_names ?? [],
    support: shift.assistant_names ?? [],
    technical: shift.technical_names ?? [],
  }, users), [shift.assistant_names, shift.host_names, shift.technical_names, users])

  if (matches.length === 0) return null

  return (
    <Card data-testid="shift-imported-staff-identity-mapping">
      <CardContent className="space-y-3 pt-5">
        <div>
          <h4 className="font-semibold">{t('staffIdentityMapping')}</h4>
          <p className="mt-1 text-xs text-muted-foreground">{t('staffIdentityMappingHelp')}</p>
        </div>
        <div className="space-y-3">
          {matches.map((match, index) => {
            const itemKey = `${match.role}:${index}:${match.importedName}`
            const assignedRegistration = registrations.find(registration =>
              registration.shift_id === shift.id &&
              registration.operational_role === match.role &&
              isStaffedRegistration(registration) &&
              registration.imported_name === match.importedName,
            )
            const assignedUser = assignedRegistration
              ? users.find(user => user.id === assignedRegistration.user_id)
              : undefined
            const selectedUserId = selectedUsers[itemKey] ?? match.suggestedUser?.id ?? ''
            const selectedMethod: ShiftStaffIdentityMatchMethod =
              selectedUserId === match.suggestedUser?.id && match.method
                ? match.method
                : 'manual'
            const eligibleUsers = users.filter(user =>
              user.status === 'active' && user.operational_roles?.includes(match.role),
            )
            const statusKey: TranslationKey = assignedRegistration
              ? 'staffMatchAssigned'
              : match.status === 'candidate'
                ? 'staffMatchCandidate'
                : match.status === 'ambiguous'
                  ? 'staffMatchAmbiguous'
                  : 'staffMatchUnmatched'

            return (
              <div
                className="rounded-lg border p-3"
                data-testid={`staff-identity-${match.role}-${index}`}
                key={itemKey}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">{t(match.role)} · {t('scheduleStaffingName')}</p>
                    <p className="break-words font-medium">{match.importedName}</p>
                  </div>
                  <Badge variant={assignedRegistration ? 'secondary' : 'outline'}>{t(statusKey)}</Badge>
                </div>

                {assignedRegistration ? (
                  <p className="mt-2 text-sm" data-testid={`${itemKey}-assignment`}>
                    {t('actualAssignment')}: {assignedUser?.full_name ?? assignedRegistration.user_id}
                    {assignedRegistration.match_method ? ` · ${t(assignedRegistration.match_method === 'exact' ? 'staffMatchExact' : assignedRegistration.match_method === 'normalized' ? 'staffMatchNormalized' : 'staffMatchManual')}` : ''}
                  </p>
                ) : (
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                    <label className="min-w-0 flex-1 text-xs font-medium">
                      {t('actualAssignment')}
                      <Select
                        disabled={!canAssign || busy}
                        onValueChange={value => setSelectedUsers(current => ({ ...current, [itemKey]: value }))}
                        value={selectedUserId}
                      >
                        <SelectTrigger className="mt-1 w-full" data-testid={`${itemKey}-select`}>
                          <SelectValue placeholder={t('chooseStaff')} />
                        </SelectTrigger>
                        <SelectContent>
                          {eligibleUsers.map(user => (
                            <SelectItem key={user.id} value={user.id}>{user.full_name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </label>
                    {canAssign ? (
                      <Button
                        data-testid={`${itemKey}-confirm`}
                        disabled={busy || !selectedUserId}
                        onClick={() => onAssign(match.role, match.importedName, selectedUserId, selectedMethod)}
                        size="sm"
                      >
                        <UserPlus className="mr-2 h-4 w-4" />{t('confirmStaffIdentity')}
                      </Button>
                    ) : null}
                  </div>
                )}

                {!assignedRegistration && match.status === 'candidate' && match.suggestedUser ? (
                  <p className="mt-2 text-xs text-muted-foreground" data-testid={`${itemKey}-suggestion`}>
                    {t('suggestedCandidate')}: {match.suggestedUser.full_name} · {t(match.method === 'exact' ? 'staffMatchExact' : 'staffMatchNormalized')}
                  </p>
                ) : null}
                {!assignedRegistration && match.status === 'ambiguous' ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t('matchingCandidates')}: {match.candidates.map(candidate => candidate.full_name).join(', ')}
                  </p>
                ) : null}
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

export function ShiftStaffingLabelsEditor({
  disabled = false,
  onSave,
  shift,
  t,
}: {
  disabled?: boolean
  onSave: (labels: ShiftStaffingLabelValues) => Promise<void>
  shift: Shift
  t: (key: TranslationKey) => string
}) {
  const initialValues = staffingLabelValuesFromShift(shift)
  const [savedValues, setSavedValues] = React.useState(initialValues)
  const [draft, setDraft] = React.useState(() => staffingLabelDraftFromValues(initialValues))
  const [editing, setEditing] = React.useState(false)
  const [saving, setSaving] = React.useState(false)

  const startEditing = () => {
    setDraft(staffingLabelDraftFromValues(savedValues))
    setEditing(true)
  }

  const cancelEditing = () => {
    setDraft(staffingLabelDraftFromValues(savedValues))
    setEditing(false)
  }

  const save = async () => {
    const normalized = normalizeShiftStaffingLabelDraft(draft)
    setSaving(true)
    try {
      await onSave(normalized)
      setSavedValues(normalized)
      setDraft(staffingLabelDraftFromValues(normalized))
      setEditing(false)
    } catch {
      // The caller owns user-facing error reporting. Keep the draft open.
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="rounded-lg border bg-muted/20 p-4" data-testid="shift-detail-staffing-labels-editor">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t('importedStaffingLabels')}
        </h4>
        {!editing ? (
          <Button
            data-testid="edit-shift-staffing-labels"
            disabled={disabled}
            onClick={startEditing}
            size="sm"
            type="button"
            variant="outline"
          >
            <Pencil className="mr-2 h-4 w-4" />{t('edit')}
          </Button>
        ) : null}
      </div>

      {editing ? (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            {operationalRoles.map(role => (
              <label className="text-xs font-medium" key={role}>
                {t(role)}
                <Textarea
                  className="mt-1 min-h-20"
                  data-testid={`shift-staffing-labels-${role}`}
                  disabled={saving}
                  value={draft[role]}
                  onChange={event => setDraft(current => ({ ...current, [role]: event.target.value }))}
                />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button disabled={saving} onClick={cancelEditing} type="button" variant="outline">
              {t('cancel')}
            </Button>
            <Button data-testid="save-shift-staffing-labels" disabled={saving} onClick={() => void save()} type="button">
              {t('save')}
            </Button>
          </div>
        </div>
      ) : (
        <dl className="grid gap-3 sm:grid-cols-3">
          {operationalRoles.map(role => (
            <div key={role}>
              <dt className="text-xs text-muted-foreground">{t(role)}</dt>
              <dd className="mt-1 break-words text-sm font-medium" data-testid={`shift-detail-staffing-labels-${role}`}>
                {savedValues[roleImportedNameField[role]].join(', ') || '—'}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

const statusStyles: Record<ShiftStatus, string> = {
  scheduled: 'border-blue-200 bg-blue-50 text-blue-800',
  preparing: 'border-amber-200 bg-amber-50 text-amber-800',
  live: 'border-red-200 bg-red-50 text-red-800',
  paused: 'border-orange-200 bg-orange-50 text-orange-800',
  completed: 'border-green-200 bg-green-50 text-green-800',
  cancelled: 'border-gray-200 bg-gray-100 text-gray-700',
}



interface ShiftDetailModalProps {
  initialTab?: 'overview' | 'staffing' | 'details' | 'attendance' | string
  onTabChange?: (tab: string) => void
  exportFilters?: ListFilters
  open: boolean
  onOpenChange: (open: boolean) => void
  shift: Shift
  brands: Brand[]
  platforms: Platform[]
  campaigns: Campaign[]
  users: User[]
  allShifts?: Shift[]
  allRegistrations?: ShiftRegistration[]
  onUpdate: () => void
  onEdit?: () => void
  onDelete: () => void
}

export function getShiftStatusClass(status: ShiftStatus) {
  return statusStyles[status]
}

export function safeFormatShiftDate(
  value: string | undefined,
  pattern: string,
  language: Language,
  fallback: string,
) {
  if (!value) return fallback
  const parsed = parseISO(value)
  return isValid(parsed)
    ? format(parsed, pattern, { locale: language === 'vi' ? vi : enUS })
    : fallback
}


export function ShiftDetailActions({
  currentUser,
  busy,
  onEdit,
  onDelete,
  onClose,
  editLabel,
  deleteLabel,
  closeLabel,
}: {
  currentUser: User | null
  busy: boolean
  onEdit?: () => void
  onDelete: () => void
  onClose: () => void
  editLabel: string
  deleteLabel: string
  closeLabel: string
}) {
  const canEdit = Boolean(onEdit && currentUser && hasPermission(currentUser, 'shifts.edit'))
  const canDelete = Boolean(currentUser && hasPermission(currentUser, 'shifts.delete'))
  return (
    <DialogFooter className="flex w-full flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-0 sm:space-x-2 mt-4">
      <Button className="w-full sm:w-auto" type="button" variant="outline" disabled={busy} onClick={onClose} data-testid="close-shift-detail">
        {closeLabel}
      </Button>
      {canDelete ? (
        <Button className="w-full sm:w-auto text-red-600" type="button" variant="outline" disabled={busy} onClick={onDelete} data-testid="delete-shift-detail">
          <Trash2 className="mr-2 h-4 w-4" />
          {deleteLabel}
        </Button>
      ) : null}
      {canEdit ? (
        <Button className="w-full sm:w-auto" type="button" variant="outline" disabled={busy} onClick={onEdit} data-testid="edit-shift-detail">
          <Pencil className="mr-2 h-4 w-4" />
          {editLabel}
        </Button>
      ) : null}
    </DialogFooter>
  )
}

export interface AttendanceResolutionResult {
  status: 'valid' | 'missing_segment' | 'invalid_timing' | 'shift_time_invalid'
  segmentId?: string
  segmentIndex?: string | null
  segmentTime?: string | null
  date: string
  startTime: string
  endTime: string
  crossesMidnight: boolean
  isSegmented: boolean
}

export function parseStrictAttendanceTime(
  value: unknown,
  timezone = 'Asia/Ho_Chi_Minh',
): { time: string; date?: string } | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null

  // 1. Strict time format: HH:mm or HH:mm:ss (hours 00-23, minutes 00-59, seconds 00-59)
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(trimmed)
  if (timeMatch) {
    return { time: `${timeMatch[1]}:${timeMatch[2]}` }
  }

  // 2. Strict ISO timestamp format (must include date and time)
  if (trimmed.includes('T') || (trimmed.includes('-') && trimmed.includes(':'))) {
    const d = new Date(trimmed)
    if (!Number.isNaN(d.getTime())) {
      try {
        const time = new Intl.DateTimeFormat('en-GB', {
          timeZone: timezone,
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
        }).format(d)
        const date = new Intl.DateTimeFormat('en-CA', {
          timeZone: timezone,
        }).format(d)
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
          return { time, date }
        }
      } catch {
        return null
      }
    }
  }

  return null
}

export function resolveAttendanceSegmentContext({
  shift,
  registration,
}: {
  shift: Shift
  registration: ShiftRegistration
}): AttendanceResolutionResult {
  const isSegmented = Boolean(
    (shift.persisted_staffing_segments && shift.persisted_staffing_segments.length > 0) ||
    (shift.staffing_segments && shift.staffing_segments.length > 0) ||
    registration.staffing_segment_id
  )

  if (!isSegmented) {
    // Non-segmented: resolve strictly from parent shift boundaries
    const shiftDateTime = resolveShiftDateTime(shift.date, shift.start_time, shift.end_time, shift.timezone)
    const timezone = shift.timezone || 'Asia/Ho_Chi_Minh'
    const parsedStart = parseStrictAttendanceTime(shift.start_time, timezone)
    const parsedEnd = parseStrictAttendanceTime(shift.end_time, timezone)
    if (!parsedStart || !parsedEnd) {
      return {
        status: 'shift_time_invalid',
        date: shift.date,
        startTime: '',
        endTime: '',
        crossesMidnight: false,
        isSegmented: false,
      }
    }
    return {
      status: 'valid',
      date: shift.date,
      startTime: parsedStart.time,
      endTime: parsedEnd.time,
      crossesMidnight: Boolean(shiftDateTime?.valid && shiftDateTime.crossesMidnight),
      isSegmented: false,
    }
  }

  // Segmented registration: must resolve exact segment belonging to this shift
  if (!registration.staffing_segment_id) {
    return {
      status: 'missing_segment',
      date: shift.date,
      startTime: '',
      endTime: '',
      crossesMidnight: false,
      isSegmented: true,
    }
  }

  const segment = shift.persisted_staffing_segments?.find(
    item => item.shift_id === shift.id && item.id === registration.staffing_segment_id
  ) ?? (shift.staffing_segments as unknown as Array<{ id?: string; shift_id?: string }> | undefined)?.find(
    item => (!item.shift_id || item.shift_id === shift.id) && item.id === registration.staffing_segment_id
  )

  if (!segment) {
    return {
      status: 'missing_segment',
      date: shift.date,
      startTime: '',
      endTime: '',
      crossesMidnight: false,
      isSegmented: true,
    }
  }

  // Extract times strictly from the segment itself; never fall back to parent shift boundaries
  const rawStart = ('start_at' in segment && typeof segment.start_at === 'string' && segment.start_at)
    || ('start_time' in segment && typeof (segment as { start_time?: unknown }).start_time === 'string' && (segment as { start_time?: string }).start_time)
    || null
  const rawEnd = ('end_at' in segment && typeof segment.end_at === 'string' && segment.end_at)
    || ('end_time' in segment && typeof (segment as { end_time?: unknown }).end_time === 'string' && (segment as { end_time?: string }).end_time)
    || null

  const timezone = shift.timezone || 'Asia/Ho_Chi_Minh'
  const parsedStart = parseStrictAttendanceTime(rawStart, timezone)
  const parsedEnd = parseStrictAttendanceTime(rawEnd, timezone)

  if (!parsedStart || !parsedEnd) {
    return {
      status: 'invalid_timing',
      segmentId: segment.id,
      date: shift.date,
      startTime: '',
      endTime: '',
      crossesMidnight: false,
      isSegmented: true,
    }
  }

  const segmentDate = parsedStart.date || shift.date
  const crossesMidnight = parsedEnd.time < parsedStart.time || Boolean(parsedStart.date && parsedEnd.date && parsedEnd.date > parsedStart.date)
  const segmentIndexLabel = 'segment_index' in segment && segment.segment_index != null
    ? `K${segment.segment_index}`
    : 'K1'

  return {
    status: 'valid',
    segmentId: segment.id,
    segmentIndex: segmentIndexLabel,
    segmentTime: `${parsedStart.time}–${parsedEnd.time}`,
    date: segmentDate,
    startTime: parsedStart.time,
    endTime: parsedEnd.time,
    crossesMidnight,
    isSegmented: true,
  }
}

export function ShiftDetailModal({
  initialTab,
  onTabChange,
  exportFilters,
  open,
  onOpenChange,
  shift,
  brands,
  platforms,
  campaigns,
  users,
  allShifts,
  allRegistrations,
  onUpdate,
  onEdit,
  onDelete,
}: ShiftDetailModalProps) {
  const { toast } = useToast()
  const { language, t, translate } = useTranslation()
  const { currentUser } = useCurrentUser()
  const { capabilities } = useWorkforceCapabilities()
  const [exportOpen, setExportOpen] = React.useState(false)
  const [registrations, setRegistrations] = React.useState<ShiftRegistration[]>([])
  const [capacities, setCapacities] = React.useState<ShiftRoleCapacity[]>([])
  const [selectedRole, setSelectedRole] = React.useState<OperationalRole>('host')
  const [selectedStaff, setSelectedStaff] = React.useState('')
  const [isLocked, setIsLocked] = React.useState(Boolean(shift.registration_locked))
  const [busy, setBusy] = React.useState(false)
  const [staffingLoading, setStaffingLoading] = React.useState(false)
  const [staffingError, setStaffingError] = React.useState(false)
  const [segmentRead, setSegmentRead] = React.useState<{ shiftId: string; state: 'loading' | 'ready' | 'error' }>({ shiftId: shift.id, state: 'loading' })
  const segmentReadState = segmentRead.shiftId === shift.id ? segmentRead.state : 'loading'
  const [staffingActorId, setStaffingActorId] = React.useState<string | undefined>()
  const staffingRead = React.useRef(0)
  const [deleteImpact, setDeleteImpact] = React.useState<DeletionImpact | null>(null)
  const [activeShiftState, setActiveShiftState] = React.useState<{ shiftId: string; value: Shift }>({ shiftId: shift.id, value: shift })
  const activeShift = activeShiftState.shiftId === shift.id ? activeShiftState.value : shift
  const [registrationPage, setRegistrationPage] = React.useState(1)
  const [registrationPageSize, setRegistrationPageSize] = React.useState(20)
  const [showSwapDialog, setShowSwapDialog] = React.useState(false)
  const [replacingRegistration, setReplacingRegistration] = React.useState<ShiftRegistration | null>(null)
  const [shiftSwaps, setShiftSwaps] = React.useState<SwapRequest[]>([])
  const [supplementalDraft, setSupplementalDraft] = React.useState<Record<string, string>>({})
  const [adminProxyOpen, setAdminProxyOpen] = React.useState(false)
  const searchParams = useSearchParams()
  const initialParamTab = searchParams?.get('shift_tab')
  const validTabs = React.useMemo(() => ['overview', 'staffing', 'details', 'attendance', 'notes'], [])
  const resolvedInitialTab = initialTab && validTabs.includes(initialTab)
    ? initialTab
    : initialParamTab && validTabs.includes(initialParamTab)
      ? initialParamTab
      : 'overview'
  const [tabOverride, setTabOverride] = React.useState<string | null>(null)
  const [lastShiftId, setLastShiftId] = React.useState(shift.id)
  if (shift.id !== lastShiftId) {
    setLastShiftId(shift.id)
    setTabOverride(null)
  }
  const currentTab = tabOverride ?? resolvedInitialTab

  const handleTabChange = (nextTab: string) => {
    setTabOverride(nextTab)
    onTabChange?.(nextTab)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      url.searchParams.set('shift_tab', nextTab)
      window.history.replaceState(null, '', url.toString())
    }
  }
  const canDeleteShift = Boolean(currentUser && hasPermission(currentUser, 'shifts.delete'))
  const canEdit = Boolean(currentUser && hasPermission(currentUser, 'shifts.edit'))
  const canEditStaffingLabels = canEdit
  const canAssignStaff = Boolean(currentUser && hasPermission(currentUser, 'shifts.assign_staff'))
  const registrationTotalPages = Math.max(1, Math.ceil(registrations.length / registrationPageSize))
  const safeRegistrationPage = Math.min(registrationPage, registrationTotalPages)
  const sortedRegistrations = [...registrations].sort((left, right) =>
    operationalRoles.indexOf(left.operational_role) - operationalRoles.indexOf(right.operational_role) ||
    left.requested_at.localeCompare(right.requested_at) ||
    left.id.localeCompare(right.id),
  )
  const visibleRegistrations = sortedRegistrations.slice(
    (safeRegistrationPage - 1) * registrationPageSize,
    safeRegistrationPage * registrationPageSize,
  )

  const actorId = currentUser?.id
  const loadStaffing = React.useCallback(async () => {
    const sequence = ++staffingRead.current
    setStaffingActorId(undefined)
    setStaffingLoading(true)
    setStaffingError(false)
    setSegmentRead({ shiftId: shift.id, state: 'loading' })
    try {
      const [loadedRegistrations, loadedCapacities, updatedShift, loadedSwaps, segmentRead] = await Promise.all([
        shiftRegistrationService.getForShift(shift.id),
        shiftRegistrationService.getCapacity(shift.id),
        shiftService.getById(shift.id),
        swapRequestService.getAllFiltered({ shiftIds: [shift.id] }).catch(() => []),
        shiftRegistrationService.getSegmentsForShift(shift.id)
          .then(data => ({ data, failed: false as const }))
          .catch(() => ({ data: [], failed: true as const })),
      ])
      if (sequence !== staffingRead.current) return
      if (!updatedShift) {
        setStaffingError(true)
        setSegmentRead({ shiftId: shift.id, state: 'error' })
        return
      }
      setSegmentRead({ shiftId: shift.id, state: segmentRead.failed ? 'error' : 'ready' })
      setRegistrations(loadedRegistrations)
      setStaffingActorId(actorId)
      setCapacities(loadedCapacities)
      setIsLocked(Boolean(updatedShift?.registration_locked))
      setActiveShiftState(prev => {
        const priorShift = prev.shiftId === updatedShift.id ? prev.value : undefined
        const prevPersisted = priorShift?.persisted_staffing_segments
        const prevDrafts = priorShift?.staffing_segments
        const persistedById = new Map([
          ...(prevPersisted ?? []).map(seg => [seg.id, seg] as const),
          ...(updatedShift.persisted_staffing_segments ?? []).map(seg => [seg.id, seg] as const),
        ])
        const resolvedPersisted = !segmentRead.failed
          ? segmentRead.data.map(seg => {
              const prior = persistedById.get(seg.id)
              return {
                id: seg.id,
                shift_id: updatedShift.id,
                segment_index: seg.segment_index,
                start_at: seg.start_at,
                end_at: seg.end_at,
                required_host_count: seg.required_host_count,
                required_support_count: seg.required_support_count,
                required_technical_count: seg.required_technical_count,
                planned_host_names: prior?.planned_host_names ?? [],
                planned_support_names: prior?.planned_support_names ?? [],
                planned_technical_names: prior?.planned_technical_names ?? [],
              }
            })
          : undefined
        const resolvedDrafts = updatedShift.staffing_segments?.length
          ? updatedShift.staffing_segments
          : resolvedPersisted
            ? resolvedPersisted.map(seg => persistedSegmentToDraft(seg, updatedShift.timezone))
            : prevDrafts
        return {
          shiftId: updatedShift.id,
          value: {
            ...updatedShift,
            ...(resolvedPersisted ? { persisted_staffing_segments: resolvedPersisted } : {}),
            ...(resolvedDrafts ? { staffing_segments: resolvedDrafts } : {}),
          },
        }
      })
      setShiftSwaps(loadedSwaps)
    } catch {
      if (sequence === staffingRead.current) {
        setStaffingError(true)
        setSegmentRead({ shiftId: shift.id, state: 'error' })
      }
    } finally {
      if (sequence === staffingRead.current) setStaffingLoading(false)
    }
  }, [shift.id, actorId])

  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- required immediate staffing refresh contract
    if (open) void loadStaffing()
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- this sequence is intentionally invalidated in cleanup
      staffingRead.current++
    }
  }, [loadStaffing, open])
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- required immediate shift-state reconciliation contract
    setRegistrationPage(1)
    setIsLocked(Boolean(shift.registration_locked))
  }, [shift.id, shift.registration_locked])
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate the editor when the persisted Shift revision changes
    setSupplementalDraft(Object.fromEntries(Object.entries(shift.supplemental_fields ?? {}).map(([key, field]) => [key, String(field.value)])))
  }, [shift.id, shift.updated_at, shift.supplemental_fields])


  const myRegistration = staffingActorId === currentUser?.id && currentUser
    ? registrations.find(r => r.user_id === currentUser.id && r.shift_id === shift.id && isStaffedRegistration(r)) : undefined
  const myAttendanceRegistration = myRegistration ?? (staffingActorId === currentUser?.id && currentUser
    ? registrations.find(r => r.user_id === currentUser.id && r.shift_id === shift.id) : undefined)
  const attendanceShiftEligible = activeShift.id === shift.id && !activeShift.deleted_at && !activeShift.archived_at && ['scheduled', 'preparing', 'live', 'paused', 'completed'].includes(activeShift.status)
  const registrationContext = allRegistrations ?? registrations
  const canRequestSwap = Boolean(myRegistration && shift.status === 'scheduled' && !shift.deleted_at && !shift.archived_at)
  const dateTime = resolveShiftDateTime(shift.date, shift.start_time, shift.end_time, shift.timezone)
  const fallback = t('notProvided')
  const brand = brands.find(item => item.id === shift.brand_id)
  const platform = platforms.find(item => item.id === shift.platform_id)
  const campaign = shift.campaign_id ? campaigns.find(item => item.id === shift.campaign_id) : undefined
  const renderMyAttendancePanels = () => {
    if (activeShift.id !== shift.id || segmentReadState === 'loading') {
      return <p role="status" className="text-sm text-muted-foreground" data-testid="attendance-segments-loading">{language === 'en' ? 'Loading assigned segment details…' : 'Đang tải thông tin khung giờ được phân công…'}</p>
    }
    if (segmentReadState === 'error') {
      return <div role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="attendance-segments-error">
        <p>{language === 'en' ? 'Assigned segment details could not be loaded. Check-in is unavailable until they are verified.' : 'Không tải được khung giờ được phân công. Chấm công sẽ bị khóa đến khi xác minh được dữ liệu.'}</p>
        <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => void loadStaffing()}>{language === 'en' ? 'Retry' : 'Thử lại'}</Button>
      </div>
    }
    if (activeShift.id !== shift.id) return null
    const attendanceShift = activeShift
    const mine = registrations.filter(r => r.user_id === currentUser?.id && r.shift_id === shift.id && isStaffedRegistration(r))
    const segmented = Boolean(attendanceShift.persisted_staffing_segments?.length || attendanceShift.staffing_segments?.length || mine.some(r => r.staffing_segment_id))
    return mine.map(registration => {
      const segment = attendanceShift.persisted_staffing_segments?.find(item => item.shift_id === attendanceShift.id && item.id === registration.staffing_segment_id)
        ?? (attendanceShift.staffing_segments as unknown as Array<{ id?: string; shift_id?: string }> | undefined)?.find(item => (!item.shift_id || item.shift_id === attendanceShift.id) && item.id === registration.staffing_segment_id)

      if (segmented && (!registration.staffing_segment_id || !segment)) {
        return (
          <div
            key={registration.id}
            role="status"
            className="rounded-md border p-3 text-sm text-amber-900 bg-amber-50 border-amber-200"
            data-testid="attendance-segment-unavailable"
          >
            {language === 'en'
              ? 'Assigned segment details are unavailable. Please refresh or contact an administrator.'
              : 'Không có thông tin khung đã phân công. Vui lòng tải lại hoặc liên hệ quản trị viên.'}
          </div>
        )
      }

      const res = resolveAttendanceSegmentContext({ shift: attendanceShift, registration })

      if (res.status === 'invalid_timing') {
        return (
          <div
            key={registration.id}
            role="status"
            className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
            data-testid="attendance-segment-time-invalid"
          >
            {language === 'en'
              ? 'Assigned segment timing is invalid or missing. Check-in is blocked until verified by an administrator.'
              : 'Khung giờ được phân công không hợp lệ hoặc thiếu dữ liệu thời gian. Chấm công bị khóa đến khi xác minh dữ liệu.'}
          </div>
        )
      }

      if (res.status === 'shift_time_invalid') {
        return (
          <div
            key={registration.id}
            role="status"
            className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
            data-testid="attendance-parent-time-invalid"
          >
            {language === 'en'
              ? 'Shift timing is invalid. Check-in is blocked.'
              : 'Thời gian ca trực không hợp lệ. Chấm công bị khóa.'}
          </div>
        )
      }

      const formattedStart = res.startTime
      const formattedEnd = res.endTime

      return (
        <SelfAttendancePanel
          key={registration.id}
          actorId={currentUser!.id}
          shiftId={attendanceShift.id}
          role={registration.operational_role} assignmentId={segment ? registration.id : undefined}
          shiftContext={{ date: attendanceShift.date,
            start_time: formattedStart,
            end_time: formattedEnd,
            brand: brands.find(item => item.id === attendanceShift.brand_id)?.name ?? attendanceShift.brand_id,
            platform: platforms.find(item => item.id === attendanceShift.platform_id)?.name ?? attendanceShift.platform_id,
            title: attendanceShift.title,
            studio: attendanceShift.studio,
            crossesMidnight: segment ? formattedEnd < formattedStart : res.crossesMidnight,
            staffName: currentUser?.full_name || 'Nhân sự',
            segmentIndex: res.segmentIndex,
            segmentTime: res.segmentTime,
          }}
        />
      )
    })
  }
  const userName = (id?: string) => id ? users.find(user => user.id === id)?.full_name || fallback : fallback
  const statusKey: TranslationKey = shift.status === 'live' ? 'liveStatus' : shift.status
  const overviewStaffing = operationalRoles.map(role => ({
    role,
    capacity: capacities.find(capacity => capacity.role === role),
    labels: resolveStaffingLabelsForRole(shift, registrations, users, role, t)
      .filter(label => {
        const name = String(label.name ?? '').trim().toLowerCase()
        return name !== '' && name !== 'undefined' && name !== 'null'
      }),
  }))

  // E5: Exception-first attention derivation
    const todayDate = getCurrentBusinessDate()
  const isUpcoming = shift.date >= todayDate

  const required = { host: 0, support: 0, technical: 0 }
  const staffed = { host: 0, support: 0, technical: 0 }
  let totalPendingCount = 0
  capacities.forEach(c => {
    totalPendingCount += c.pending
    if (c.role === 'host' || c.role === 'support' || c.role === 'technical') {
      staffed[c.role] = c.approved
      required[c.role] = c.required
    }
  })

  const attention = deriveShiftAttention({
    shiftId: shift.id,
    shiftDate: shift.date,
    shiftStatus: shift.status,
    pendingCount: totalPendingCount,
    isUpcoming,
    required,
    staffed,
  })

  const requestDelete = async () => {
    if (!canDeleteShift) {
      toast({ title: t('error'), description: t('permissionDenied'), variant: 'destructive' })
      return
    }
    setDeleteImpact(await shiftService.getDeletionImpact(shift.id))
  }

  const handleDelete = async (reason: string) => {
    if (!currentUser) return
    try {
      await shiftService.remove(shift.id, currentUser.id, reason, shift.version)
      toast({
        title: deleteImpact?.action === 'delete' ? t('shiftDeleted') : t('shiftCancelled'),
        description: deleteImpact?.consequence,
        variant: 'success',
      })
      setDeleteImpact(null)
      onDelete()
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('validationError')
      if (msg.toLowerCase().includes('version') || msg.toLowerCase().includes('stale') || msg.toLowerCase().includes('conflict') || msg.toLowerCase().includes('modified')) {
        toast({ title: t('error'), description: "This shift was modified by another user. Please refresh and try again.", variant: 'destructive' })
      } else {
        toast({ title: t('error'), description: msg, variant: 'destructive' })
      }
      throw error
    }
  }

  const runStaffingAction = async (action: () => Promise<unknown>, message: string, throwAfterToast = false) => {
    if (!currentUser) return
    setBusy(true)
    try {
      await action()
      toast({ title: t('success'), description: message, variant: 'success' })
      await loadStaffing()
      onUpdate()
    } catch (error) {
      toast({ title: t('error'), description: error instanceof Error ? formatRegistrationErrorMessage(error.message) : t('validationError'), variant: 'destructive' })
      if (throwAfterToast) throw error
    } finally {
      setBusy(false)
    }
  }

  const saveStaffingLabels = async (labels: ShiftStaffingLabelValues) => {
    if (!currentUser) throw new Error(t('permissionDenied'))
    try {
      const updated = await shiftService.updateStaffingLabels(shift.id, labels, currentUser.id, shift.version)
      if (!updated) throw new Error(t('validationError'))
      toast({ title: t('success'), description: t('shiftUpdated'), variant: 'success' })
      onUpdate()
    } catch (error) {
      toast({
        title: t('error'),
        description: error instanceof Error ? error.message : t('validationError'),
        variant: 'destructive',
      })
      throw error
    }
  }

  const saveSupplementalFields = async () => {
    if (!currentUser || !hasPermission(currentUser, 'shifts.edit')) return
    const next: SupplementalShiftFields = {}
    for (const [key, field] of Object.entries(shift.supplemental_fields ?? {}) as Array<[string, SupplementalShiftField]>) {
      const raw = supplementalDraft[key] ?? ''
      if (!raw.trim()) continue
      let value: string | number | boolean = raw
      if (field.type === 'number') {
        if (!/^-?(?:\d+|\d*\.\d+)$/.test(raw.trim()) || !Number.isFinite(Number(raw))) {
          toast({ title: t('error'), description: `${field.label}: enter a valid number.`, variant: 'destructive' })
          return
        }
        value = Number(raw)
      } else if (field.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
        toast({ title: t('error'), description: `${field.label}: use YYYY-MM-DD.`, variant: 'destructive' })
        return
      } else if (field.type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) {
        toast({ title: t('error'), description: `${field.label}: use HH:MM.`, variant: 'destructive' })
        return
      } else if (field.type === 'boolean') value = raw === 'true'
      next[key] = { ...field, value }
    }
    setBusy(true)
    try {
      const saved = await shiftService.update(shift.id, { supplemental_fields: next, version: shift.version }, currentUser.id)
      if (!saved) throw new Error(t('validationError'))
      toast({ title: t('success'), description: t('shiftUpdated'), variant: 'success' })
      onUpdate()
    } catch (error) {
      toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  const assignImportedStaff = async (
    role: OperationalRole,
    importedName: string,
    userId: string,
    matchMethod: ShiftStaffIdentityMatchMethod,
  ) => {
    if (!currentUser) return
    await runStaffingAction(
      () => shiftRegistrationService.assignImported(
        shift.id,
        userId,
        role,
        importedName,
        matchMethod,
        currentUser.id,
        shift.version,
      ),
      t('staffIdentityAssigned'),
    )
  }

  const registerForRole = async (role: OperationalRole, segmentId?: string) => {
    if (!currentUser) throw new Error(t('permissionDenied'))
    await runStaffingAction(
      () => segmentId ? shiftRegistrationService.registerForSegment(segmentId, currentUser.id, role) : shiftRegistrationService.register(shift.id, currentUser.id, role),
      t('registrationPending'),
      true,
    )
  }

  return (
    <>
      <CalendarExportDialog open={exportOpen} onOpenChange={setExportOpen} shiftId={shift.id} selectedIds={[shift.id]} filters={exportFilters} />
      <AdminProxyAttendanceModal
        open={adminProxyOpen}
        onOpenChange={setAdminProxyOpen}
        shift={shift}
        registrations={registrations}
        users={users}
      />
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          size="xl"
          className="max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-[calc(100vw-1rem)] sm:max-w-5xl h-auto grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden gap-0 p-0"
          data-testid="shift-detail-modal"
        >
          {/* A. COMMAND HEADER */}
          <DialogHeader className="border-b px-6 py-4 bg-background z-10">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-3">
                  <Badge className={`${getShiftStatusClass(shift.status)} shrink-0`} variant="outline" data-testid="shift-detail-status">
                    {t(statusKey)}
                  </Badge>
                  <DialogTitle className="min-w-0 flex-1 break-words text-xl sm:text-2xl font-bold leading-none" data-testid="shift-detail-title">
                    {shift.title?.trim() || t('shiftDetail')}
                  </DialogTitle>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1.5 font-medium text-foreground">
                    <ShiftBrandLogo brandId={shift.brand_id} brand={brand} size={28} />
                    {brand?.name || fallback}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="text-muted-foreground/40">•</span>
                    {platform?.name || fallback}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Calendar className="h-4 w-4" />
                    {safeFormatShiftDate(shift.date, 'PP', language, fallback)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Clock className="h-4 w-4" />
                    {shift.start_time || fallback} – {shift.end_time || fallback}
                  </span>
                  {shift.studio?.trim() && (
                    <span className="flex items-center gap-1.5">
                      <MapPin className="h-4 w-4" />
                      {shift.studio.trim()}
                    </span>
                  )}
                </div>
              </div>

              {/* Header Actions */}
              <div className="flex min-w-0 max-w-full flex-col items-stretch gap-3 sm:shrink-0 sm:items-end">
                <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
                   {currentUser && hasPermission(currentUser, 'shifts.export') ? (
                    <Button size="sm" variant="outline" onClick={() => setExportOpen(true)}>
                      <Download className="mr-2 h-4 w-4" />{t('exportStaffing')}
                    </Button>
                  ) : null}
                  {currentUser && hasPermission(currentUser, 'shifts.lock') ? (
                    isLocked
                      ? <Button size="sm" variant="outline" disabled={busy || shift.status !== 'scheduled'} onClick={() => runStaffingAction(() => shiftService.reopen(shift.id, undefined, shift.version), t('reopenShift'))}><LockOpen className="mr-2 h-4 w-4" />{t('reopenShift')}</Button>
                      : <Button size="sm" variant="outline" disabled={busy} onClick={() => runStaffingAction(() => shiftService.lock(shift.id, undefined, shift.version), t('lockShift'))}><Lock className="mr-2 h-4 w-4" />{t('lockShift')}</Button>
                  ) : null}
                </div>
                <ShiftLifecycleActions shift={shift} onSuccess={onUpdate} />
              </div>
            </div>

            {attention.length > 0 && (
              <div className="mt-4">
                <OperationalStatusStrip items={attention} compact />
              </div>
            )}
            {currentUser && !hasPermission(currentUser, 'shifts.edit') && (
              <div className="mt-4 p-3 flex items-start gap-2 rounded-md bg-muted/50 border text-sm text-muted-foreground">
                <Info className="h-4 w-4 mt-0.5 shrink-0" />
                <p>{t('readOnlyShiftExplanation')}</p>
              </div>
            )}
            <DialogDescription className="sr-only">{t('shiftDetailDescription')}</DialogDescription>
          </DialogHeader>

          <DialogBody className="mx-0 pb-1 bg-muted/5 p-0 overflow-y-auto">
            <Tabs key={`${shift.id}:${currentUser?.id ?? ''}`} value={currentTab} onValueChange={handleTabChange} className="min-w-0">
              <TabsList className="mx-4 mt-4 grid h-auto w-auto grid-cols-2 gap-1 sm:mx-6 sm:grid-cols-5" data-testid="shift-detail-permanent-tabs">
                <TabsTrigger className="min-w-0 px-2 text-xs sm:text-sm" value="overview">{t('shiftOverview')}</TabsTrigger>
                <TabsTrigger className="min-w-0 px-2 text-xs sm:text-sm" value="staffing">{t('staffing')}</TabsTrigger>
                <TabsTrigger className="min-w-0 px-2 text-xs sm:text-sm" value="details">{t('additionalInfo')}</TabsTrigger>
                <TabsTrigger className="min-w-0 px-2 text-xs sm:text-sm" value="attendance" data-testid="tab-attendance">
                  {myAttendanceRegistration ? 'Check-in / Check-out' : language === 'en' ? 'Attendance' : 'Chấm công thực tế'}
                </TabsTrigger>
                <TabsTrigger className="min-w-0 px-2 text-xs sm:text-sm" value="notes" data-testid="tab-operational-notes">
                  {language === 'en' ? 'Notes' : 'Ghi chú'}
                </TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="space-y-6 p-4 sm:p-6">
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  <div className="space-y-4 lg:col-span-7">
                    <section className="rounded-lg border bg-white p-4 shadow-sm">
                      <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">{t('shiftOverview')}</h3>
                      <dl className="grid gap-x-5 gap-y-4 text-sm sm:grid-cols-2">
                        <div><dt className="text-xs text-muted-foreground">{t('brand')}</dt><dd className="mt-1 font-medium">{brand?.name || fallback}</dd></div>
                        <div><dt className="text-xs text-muted-foreground">{t('platform')}</dt><dd className="mt-1 font-medium">{platform?.name || fallback}</dd></div>
                        <div><dt className="text-xs text-muted-foreground">{t('campaign')}</dt><dd className="mt-1 font-medium">{campaign?.name || fallback}</dd></div>
                        <div><dt className="text-xs text-muted-foreground">{t('studio')}</dt><dd className="mt-1 font-medium">{shift.studio?.trim() || fallback}</dd></div>
                        <div>
                          <dt className="text-xs text-muted-foreground">{language === 'vi' ? 'Nguồn thực hiện' : 'Execution Source'}</dt>
                          <dd className="mt-1 font-medium">
                            {executionSourceDisplayLabel(shift.execution_source, language) || fallback}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">Agency</dt>
                          <dd className="mt-1 font-medium">
                            {shift.execution_source === 'internal' ? (language === 'vi' ? 'Không áp dụng' : 'Not applicable') : shift.agency_code ? agencyDisplayLabel(shift.agency_code) : fallback}
                          </dd>
                        </div>
                        {shiftSourceWarning(shift, language) && <div className="sm:col-span-2 text-sm text-amber-800 dark:text-amber-300" role="note">{shiftSourceWarning(shift, language)}</div>}
                        <div><dt className="text-xs text-muted-foreground">{t('date')}</dt><dd className="mt-1 font-medium">{safeFormatShiftDate(shift.date, 'EEEE, PP', language, fallback)}</dd></div>
                        <div><dt className="text-xs text-muted-foreground">{t('time')}</dt><dd className="mt-1 font-medium">{shift.start_time || fallback} – {shift.end_time || fallback}{dateTime?.valid && dateTime.crossesMidnight && <span className="mt-1 block text-xs font-semibold text-indigo-700" data-testid="shift-detail-overnight">{t('endsNextDay')}: {safeFormatShiftDate(dateTime.endDate, 'MMM d', language, fallback)}</span>}</dd></div>
                        <div><dt className="text-xs text-muted-foreground">{t('timezone')}</dt><dd className="mt-1 break-all font-medium">{shift.timezone || fallback}</dd></div>
                        <div><dt className="text-xs text-muted-foreground">{translate('Duration')}</dt><dd className="mt-1 font-medium">{dateTime?.valid ? `${dateTime.durationMinutes} min` : fallback}</dd></div>
                        <div><dt className="text-xs text-muted-foreground">{t('shiftIdentifier')}</dt><dd className="mt-1 break-all font-mono text-xs">{shift.id || fallback}</dd></div>
                        <div><dt className="text-xs text-muted-foreground">{t('version')}</dt><dd className="mt-1 font-medium">{shift.version ?? fallback}</dd></div>
                      </dl>
                    </section>

                    {/* Staffing Segments View (if present) */}
                    {(() => {
                      const displaySegments = (activeShift.staffing_segments && activeShift.staffing_segments.length > 0)
                        ? activeShift.staffing_segments
                        : (activeShift.persisted_staffing_segments?.map(seg => persistedSegmentToDraft(seg, activeShift.timezone)) ?? [])
                      if (displaySegments.length === 0) {
                        return (
                          <section className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 p-3 text-xs text-slate-500">
                            <div className="flex items-center justify-between">
                              <span>Ca đơn (Toàn bộ khung giờ {activeShift.start_time} – {activeShift.end_time})</span>
                              {canEdit && (
                                <span className="text-indigo-600 font-medium">Bấm &quot;Sửa ca&quot; để thêm khung giờ (segments)</span>
                              )}
                            </div>
                          </section>
                        )
                      }
                      return (
                        <section className="rounded-lg border bg-white p-4 shadow-sm space-y-3" data-testid="shift-detail-segments-section">
                          <div className="flex items-center justify-between border-b pb-2">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                              <Layers className="h-3.5 w-3.5 text-indigo-600" />
                              {language === 'vi' ? 'Khung giờ chi tiết (Staffing Segments)' : 'Staffing Segments'}
                            </h3>
                            <Badge variant="outline" className="border-indigo-200 bg-indigo-50 text-indigo-700 text-xs font-semibold">
                              {displaySegments.length} {language === 'vi' ? 'khung giờ' : 'segments'}
                            </Badge>
                          </div>
                          <div className="divide-y divide-slate-100 space-y-3 pt-1">
                            {displaySegments.map(seg => {
                            const segDuration = resolveShiftDateTime('2000-01-01', seg.start_time, seg.end_time)?.durationMinutes ?? 0
                            return (
                              <div key={seg.segment_index} className="pt-2.5 first:pt-0" data-testid={`detail-segment-row-${seg.segment_index}`}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="inline-flex items-center rounded bg-indigo-100 px-2 py-0.5 text-xs font-bold text-indigo-800">
                                      K{String(seg.segment_index).padStart(2, '0')}
                                    </span>
                                    <span className="font-semibold text-slate-800 text-xs">
                                      {seg.start_time} – {seg.end_time}
                                    </span>
                                    <span className="text-[11px] text-slate-500">
                                      ({segDuration > 0 ? `${segDuration} min` : '—'})
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 text-xs">
                                    <span className="text-[11px] font-medium text-slate-600">Định biên:</span>
                                    <Badge variant="secondary" className="text-[10px] py-0 px-1.5">H: {seg.required_host_count}</Badge>
                                    <Badge variant="secondary" className="text-[10px] py-0 px-1.5">S: {seg.required_support_count}</Badge>
                                    <Badge variant="secondary" className="text-[10px] py-0 px-1.5">T: {seg.required_technical_count}</Badge>
                                  </div>
                                </div>

                                {/* Planned Names (Display Only) */}
                                {((seg.planned_host_names && seg.planned_host_names.length > 0) ||
                                  (seg.planned_support_names && seg.planned_support_names.length > 0) ||
                                  (seg.planned_technical_names && seg.planned_technical_names.length > 0)) && (
                                  <div className="mt-2 rounded bg-amber-50/70 p-2 border border-amber-200/60 text-xs space-y-1">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[10px] font-semibold text-amber-900 uppercase tracking-wide">
                                        Nhân sự dự kiến (Chưa duyệt / Display-only)
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {seg.planned_host_names?.map((name, i) => (
                                        <Badge key={`host-${i}`} variant="outline" className="border-amber-300 bg-white text-amber-900 text-[10px]">
                                          Host: {name}
                                        </Badge>
                                      ))}
                                      {seg.planned_support_names?.map((name, i) => (
                                        <Badge key={`sup-${i}`} variant="outline" className="border-amber-300 bg-white text-amber-900 text-[10px]">
                                          Trợ: {name}
                                        </Badge>
                                      ))}
                                      {seg.planned_technical_names?.map((name, i) => (
                                        <Badge key={`tech-${i}`} variant="outline" className="border-amber-300 bg-white text-amber-900 text-[10px]">
                                          Tech: {name}
                                        </Badge>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )
                          })}
                            </div>
                          </section>
                        )
                      })()}

                    <section className="rounded-lg border bg-white p-4 shadow-sm">
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">{t('productNotes')}</h3>
                      <p className="whitespace-pre-wrap break-words text-sm">{shift.product_notes?.trim() || fallback}</p>
                    </section>
                  </div>

                  <aside className="space-y-4 lg:col-span-5">
                    <section className="rounded-lg border bg-white p-4 shadow-sm">
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{t('status')}</h3>
                        <Badge variant={shift.status === 'live' ? 'destructive' : 'secondary'}>{t(statusKey)}</Badge>
                      </div>
                      <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                        <div><dt className="text-muted-foreground">{translate('Status mode')}</dt><dd className="mt-1 font-medium">{shift.status_mode || fallback}</dd></div>
                        <div><dt className="text-muted-foreground">{t('registration')}</dt><dd className="mt-1 font-medium">{isLocked ? t('registrationLocked') : translate('Open')}</dd></div>
                      </dl>
                      {shift.import_batch_id && <div className="mt-3 border-t pt-3 text-xs"><span className="text-muted-foreground">{translate('Import batch')}: </span><span className="break-all font-medium">{shift.import_batch_id}</span></div>}
                    </section>

                    <section className="rounded-lg border bg-white p-4 shadow-sm">
                      <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">{t('staffing')}</h3>
                      {staffingLoading ? <p className="text-xs text-muted-foreground">{t('loading')}</p> : staffingError ? <p className="text-xs text-muted-foreground">{t('notProvided')}</p> : <div className="space-y-3">{overviewStaffing.map(({ role, capacity, labels }) => <div key={role} className="border-b pb-2 last:border-0 last:pb-0"><div className="flex items-center justify-between gap-2"><span className="text-xs font-medium">{t(role)}</span><span className={capacity?.remaining ? 'text-xs font-semibold text-amber-700' : 'text-xs font-semibold text-emerald-700'}>{capacity ? `${capacity.approved}/${capacity.required}` : fallback}</span></div><div className="mt-1 truncate text-xs text-muted-foreground">{labels.length ? labels.slice(0, 2).map(label => `${label.name} (${label.isImportedOnly ? t('scheduleStaffingName') : label.isUnassigned ? translate('Unassigned') : t('approved')})`).join(', ') : translate('Unassigned')}{labels.length > 2 ? ` +${labels.length - 2}` : ''}</div></div>)}</div>}
                    </section>
                  </aside>
                </div>
              </TabsContent>

              {/* TAB 4: UNIFIED ATTENDANCE (Permanent 4-tab architecture, Issue #163) */}
              <TabsContent value="attendance" className="min-w-0 p-4 sm:p-6 space-y-6">
                {/* 0. Admin Proxy Attendance Trigger */}
                {currentUser && resolveSystemPermission(currentUser) === 'admin' && (
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="text-xs font-medium"
                      onClick={() => setAdminProxyOpen(true)}
                      data-testid="open-admin-proxy-attendance-btn"
                    >
                      <ShieldAlert className="mr-1.5 h-3.5 w-3.5 text-indigo-600" />
                      {language === 'en' ? 'Admin Proxy Attendance' : 'Bổ sung chấm công (Admin)'}
                    </Button>
                  </div>
                )}

                {/* 1. Self Attendance for assigned personnel */}
                {process.env.NEXT_PUBLIC_FEATURE_SELF_ATTENDANCE === 'true' && myRegistration && attendanceShiftEligible ? (
                  <section className="rounded-lg border bg-white p-4 shadow-sm space-y-3">
                    <div className="flex items-center justify-between border-b pb-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        {language === 'en' ? 'Personal Check-in / Check-out' : 'Chấm công cá nhân (Check-in / Check-out)'}
                      </h3>
                      <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-[10px] text-emerald-800 uppercase font-bold">
                        {myRegistration.operational_role}
                      </Badge>
                    </div>
                    {renderMyAttendancePanels()}
                  </section>
                ) : myRegistration && process.env.NEXT_PUBLIC_FEATURE_SELF_ATTENDANCE !== 'true' ? (
                  <div role="status" className="rounded-md border border-amber-200 bg-amber-50/50 p-4 text-sm text-amber-900" data-testid="self-attendance-unavailable">
                    <p className="font-medium">
                      {language === 'en'
                        ? 'Personal Check-in / Check-out is disabled in this environment.'
                        : 'Tính năng Chấm công cá nhân (Check-in / Check-out) chưa khả dụng trong môi trường này.'}
                    </p>
                    <p className="mt-1 text-xs text-amber-800">
                      {language === 'en'
                        ? 'Feature flag NEXT_PUBLIC_FEATURE_SELF_ATTENDANCE is disabled. Attendance photo persistence requires verified Google Drive configuration.'
                        : 'Cấu hình NEXT_PUBLIC_FEATURE_SELF_ATTENDANCE đang tắt. Chấm công ảnh yêu cầu định tuyến Google Drive đã xác thực.'}
                    </p>
                  </div>
                ) : myRegistration && !attendanceShiftEligible ? (
                  <div role="status" className="rounded-md border bg-muted/30 p-4 text-sm" data-testid="self-attendance-unavailable">
                    {language === 'en'
                      ? 'This shift is not eligible for check-in / check-out.'
                      : 'Ca này không đủ điều kiện check-in / check-out.'}
                  </div>
                ) : myAttendanceRegistration && !myRegistration ? (
                  <div role="status" className="rounded-md border bg-muted/30 p-4 text-sm" data-testid="self-attendance-unavailable">
                    {language === 'en'
                      ? 'Check-in / Check-out is unavailable until your shift assignment is approved.'
                      : 'Chưa thể check-in / check-out khi ca chưa được phân công chính thức.'}
                  </div>
                ) : null}

                {/* 2. Photo Review for Admin/Leader */}
                {capabilities?.self_attendance_review && (
                  <section className="rounded-lg border bg-white p-4 shadow-sm space-y-3">
                    <div className="flex items-center justify-between border-b pb-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        {language === 'en' ? 'Evidence Photo Review (Check-in / Check-out)' : 'Đối soát minh chứng ảnh (Check-in / Check-out)'}
                      </h3>
                      <Badge variant="outline" className="text-[10px] text-slate-500">
                        Photo Review
                      </Badge>
                    </div>
                    <AttendancePhotoReviewPanel key={`${shift.id}:${currentUser?.id ?? ''}`} shiftId={shift.id} currentUser={currentUser} />
                  </section>
                )}

                {/* 3. Actual Staffing / Final Approved Hours for Admin/Leader */}
                {capabilities?.actual_staffing && (
                  <section className="rounded-lg border bg-white p-4 shadow-sm space-y-3">
                    <div className="flex items-center justify-between border-b pb-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        {language === 'en' ? 'Approved Actual Hours & Attendance' : 'Chấm công thực tế & Phê duyệt giờ'}
                      </h3>
                      <Badge variant="outline" className="text-[10px] text-slate-500">
                        Final Approved Hours
                      </Badge>
                    </div>
                    <ActualStaffingPanel shift={shift} currentUser={currentUser} />
                  </section>
                )}

                {/* Non-assigned member fallback */}
                {!myAttendanceRegistration && !capabilities?.actual_staffing && !capabilities?.self_attendance_review && (
                  <div role="status" className="rounded-md border bg-muted/20 p-6 text-center text-sm text-muted-foreground">
                    {language === 'en'
                      ? 'No attendance actions required for your account on this shift.'
                      : 'Bạn không được phân công trên ca trực này nên không cần chấm công hoặc đối soát.'}
                  </div>
                )}
              </TabsContent>

              {/* Legacy Tab Fallbacks for contract parity */}
              {myAttendanceRegistration && (
                <TabsContent value="self-attendance" className="min-w-0 p-4 sm:p-6">
                  {process.env.NEXT_PUBLIC_FEATURE_SELF_ATTENDANCE === 'true' && myRegistration && attendanceShiftEligible ? (
                    renderMyAttendancePanels()
                  ) : (
                    <div role="status" className="rounded-md border bg-muted/30 p-4 text-sm" data-testid="self-attendance-unavailable">
                      {!myRegistration
                        ? (language === 'en' ? 'Check-in / Check-out is unavailable until your shift assignment is approved.' : 'Chưa thể check-in / check-out khi ca chưa được phân công chính thức.')
                        : !attendanceShiftEligible
                        ? (language === 'en' ? 'This shift is not eligible for check-in / check-out.' : 'Ca này không đủ điều kiện check-in / check-out.')
                        : (language === 'en' ? 'Check-in / Check-out is not available in this environment.' : 'Check-in / Check-out chưa khả dụng trong môi trường này.')}
                    </div>
                  )}
                </TabsContent>
              )}

              {capabilities?.actual_staffing && (
                <TabsContent value="actual" className="min-w-0 p-4 sm:p-6">
                  <ActualStaffingPanel shift={shift} currentUser={currentUser} />
                </TabsContent>
              )}

              {capabilities?.self_attendance_review && (
                <TabsContent value="attendance-review" className="min-w-0 p-4 sm:p-6">
                  <AttendancePhotoReviewPanel key={`${shift.id}:${currentUser?.id ?? ''}`} shiftId={shift.id} />
                </TabsContent>
              )}

              <TabsContent value="details" className="space-y-4 p-4 sm:p-6">
                <dl className="grid gap-3 rounded-lg border bg-white p-4 text-xs sm:grid-cols-3" data-testid="shift-production-provenance">{[
                  ['Mã ca', shift.id], ['Múi giờ', shift.timezone], ['Ngày kết thúc', shift.end_date],
                  ['Nguồn thực hiện', executionSourceDisplayLabel(shift.execution_source, 'vi') || undefined],
                  ['Agency', shift.agency_code ? agencyDisplayLabel(shift.agency_code) : undefined],
                  ['Thời lượng', dateTime?.valid ? dateTime.durationMinutes + ' phút' : undefined],
                  ['Chế độ trạng thái', shift.status_mode], ['Lô nhập', shift.import_batch_id],
                  ['Phiên bản', shift.version], ['Bắt đầu (UTC)', shift.start_at], ['Kết thúc (UTC)', shift.end_at],
                ].map(([label,value]) => <div key={label}><dt className="text-slate-500">{label}</dt><dd className="mt-1 break-words font-medium">{value ?? '—'}</dd></div>)}</dl>
                 <section>
                   <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">{t('additionalInfo')}</h3>
                   <div className="rounded-lg border bg-card shadow-sm divide-y text-sm">
                      <div className="p-4 space-y-2">
                        <div className="text-muted-foreground text-xs font-medium uppercase tracking-wide">{t('liveUrl')}</div>
                        {shift.live_link?.trim() ? (
                          <a
                            className="inline-flex max-w-full items-center gap-1.5 break-all font-medium text-blue-600 hover:text-blue-800 hover:underline"
                            href={shift.live_link}
                            rel="noreferrer"
                            target="_blank"
                          >
                            <ExternalLink className="h-4 w-4 shrink-0" />
                            {shift.live_link.trim()}
                          </a>
                        ) : (
                          <div className="text-foreground">{fallback}</div>
                        )}
                      </div>

                      <div className="p-4 space-y-2">
                        <div className="text-muted-foreground text-xs font-medium uppercase tracking-wide">{t('productNotes')}</div>
                        <div className={`text-foreground break-words ${shift.product_notes?.trim() ? 'whitespace-pre-wrap' : ''}`}>
                          {shift.product_notes?.trim() || fallback}
                        </div>
                      </div>

                      <div className="p-4 grid grid-cols-2 gap-5 text-sm">
                        <div>
                           <div className="text-muted-foreground text-micro uppercase font-semibold mb-1">{t('createdAt')}</div>
                           <div className="font-medium text-xs">{safeFormatShiftDate(shift.created_at, 'Pp', language, fallback)}</div>
                        </div>
                        <div>
                           <div className="text-muted-foreground text-micro uppercase font-semibold mb-1">{t('updatedAt')}</div>
                           <div className="font-medium text-xs">{safeFormatShiftDate(shift.updated_at, 'Pp', language, fallback)}</div>
                        </div>
                        <div className="col-span-2">
                           <div className="text-muted-foreground text-micro uppercase font-semibold mb-1">{t('updatedBy')}</div>
                           <div className="font-medium text-xs">{shift.updated_by ? userName(shift.updated_by) : fallback}</div>
                        </div>
                      </div>
                   </div>
                  </section>
                  {Object.keys(shift.supplemental_fields ?? {}).length > 0 && (
                    <section className="rounded-lg border bg-card p-4">
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{language === 'vi' ? 'Thông tin bổ sung từ nguồn nhập' : 'Imported supplemental fields'}</h3>
                        {currentUser && hasPermission(currentUser, 'shifts.edit') && <Button size="sm" disabled={busy} onClick={() => void saveSupplementalFields()}>{language === 'vi' ? 'Lưu' : 'Save'}</Button>}
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {Object.entries(shift.supplemental_fields ?? {}).map(([key, field]) => (
                          <label key={key} className="space-y-1 text-sm">
                            <span className="text-muted-foreground">{field.label} <span className="text-xs">({field.type})</span></span>
                            {currentUser && hasPermission(currentUser, 'shifts.edit') ? field.type === 'boolean' ? (
                              <Select value={supplementalDraft[key] ?? ''} onValueChange={value => setSupplementalDraft(current => ({ ...current, [key]: value }))}>
                                <SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="true">Yes</SelectItem><SelectItem value="false">No</SelectItem></SelectContent>
                              </Select>
                            ) : <Input type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : field.type === 'time' ? 'time' : 'text'} value={supplementalDraft[key] ?? ''} onChange={event => setSupplementalDraft(current => ({ ...current, [key]: event.target.value }))} />
                              : <span className="block break-words font-medium">{String(field.value)}</span>}
                          </label>
                        ))}
                      </div>
                      {currentUser && hasPermission(currentUser, 'shifts.edit') && <p className="mt-2 text-xs text-muted-foreground">{language === 'vi' ? 'Để trống để xóa giá trị.' : 'Leave a field blank to remove it.'}</p>}
                    </section>
                  )}
                </TabsContent>

                <TabsContent value="staffing" className="space-y-6 p-4 sm:p-6">
                {/* RIGHT COLUMN: Staffing & Workflow */}
                <div className="space-y-6">

                 {/* C. STAFFING */}
                 <section>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{t('staffing')}</h3>
                    </div>

                    {staffingLoading ? (
                      <div className="space-y-3" data-testid="staffing-skeleton">
                        {Array.from({ length: 3 }).map((_, index) => (
                          <Card key={index}><CardContent className="space-y-2 pt-5"><Skeleton className="h-4 w-24" /><Skeleton className="h-8 w-full" /></CardContent></Card>
                        ))}
                      </div>
                    ) : staffingError ? (
                      <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-center text-sm text-destructive font-medium">{t('staffingUnavailable')}</div>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-3 mb-4">
                        {capacities.map(capacity => (
                          <div key={capacity.role} className="rounded-lg border bg-card p-3 shadow-sm">
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                                <span className="font-bold text-sm text-foreground">{t(capacity.role)}</span>
                                <Badge variant={capacity.remaining > 0 ? 'outline' : 'secondary'} className="h-5 px-1.5 text-micro">{capacity.remaining}/{capacity.required}</Badge>
                            </div>
                            <div className="flex items-center gap-2 text-mini font-medium text-muted-foreground">
                                <span className="text-green-700 bg-green-50 px-1 rounded-sm">{capacity.approved} {t('approved')}</span>
                                {capacity.pending > 0 && <span className="text-amber-700 bg-amber-50 px-1 rounded-sm">{capacity.pending} {t('pending')}</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="space-y-3">
                      {operationalRoles.map(role => (
                        <RoleAssignments
                          labels={resolveStaffingLabelsForRole(activeShift, registrations, users, role, t)}
                          key={role}
                          label={t(role)}
                          notAssignedLabel={t('notAssigned')}
                          required={activeShift[roleRequiredField[role]]}
                          requiredLabel={t('required')}
                          t={t}
                          testId={`shift-detail-role-${role}`}
                        />
                      ))}
                    </div>

                    <ShiftStaffingSegmentsPanel
                      shift={activeShift}
                      registrations={registrations}
                      language={language}
                      t={t}
                    />
                  </section>

                 {/* D. REGISTRATION / WORKFLOW STATE */}
                 <section className="space-y-4">
                    <ShiftRegistrationActions
                      allShifts={allShifts ?? [activeShift]}
                      brandName={brand?.name}
                      platformName={platform?.name}
                      disabled={busy}
                      currentUser={currentUser}
                      onRegister={registerForRole}
                      onCancel={async (regId) => {
                        const targetReg = registrations.find(r => r.id === regId)
                        await runStaffingAction(
                          () => shiftRegistrationService.cancel(regId, currentUser!.id, 'Tự hủy đăng ký', targetReg?.version),
                          t('registrationCancelled'),
                        )
                      }}
                      registrations={registrationContext}
                      shift={activeShift}
                    />

                    {shiftSwaps.length > 0 && (
                      <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3 text-xs space-y-1.5" data-testid="shift-swaps-summary">
                        <div className="font-semibold text-blue-900 flex items-center justify-between">
                          <span>Yêu cầu đổi ca / PASS liên quan ({shiftSwaps.length}) · Đang chờ xử lý (Chưa hoàn tất)</span>
                          <Badge variant="outline" className="text-[10px] uppercase">{shiftSwaps[0].status}</Badge>
                        </div>
                        {shiftSwaps.map(swap => (
                          <div key={swap.id} className="flex items-center justify-between gap-2 border-t border-blue-100 pt-1 text-[11px] text-blue-800">
                            <span>
                              <strong>{userName(swap.requester_id)}</strong> ({t(swap.operational_role || 'host')})
                              {swap.counterpart_id ? ` ⇄ ${userName(swap.counterpart_id)}` : swap.replacement_staff_id ? ` → ${userName(swap.replacement_staff_id)}` : ''}
                            </span>
                            <span className="font-medium capitalize">{swap.status}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {canRequestSwap && myRegistration && (
                      <Card><CardContent className="pt-5 flex justify-end"><Button variant="outline" data-testid="initiate-swap-btn" onClick={() => setShowSwapDialog(true)}>Đổi ca</Button></CardContent></Card>
                    )}
                    {canRequestSwap && myRegistration && (
                      <SwapRequestDialog open={showSwapDialog} onOpenChange={setShowSwapDialog} sourceShift={shift} sourceRegistration={myRegistration} shifts={allShifts || []} users={users} currentUser={currentUser!} onSuccess={loadStaffing} />
                    )}

                    {canEditStaffingLabels ? (
                      <ShiftStaffingLabelsEditor
                        disabled={busy}
                        key={`${shift.id}:${shift.host_names?.join('|')}:${shift.assistant_names?.join('|')}:${shift.technical_names?.join('|')}`}
                        onSave={saveStaffingLabels}
                        shift={shift}
                        t={t}
                      />
                    ) : (
                      <ShiftImportedStaffingLabels
                        shift={shift}
                        t={t}
                        testId="shift-detail-staffing-imported-labels"
                        variant="standalone"
                      />
                    )}

                    <ImportedStaffIdentityMapping
                      busy={busy}
                      canAssign={canAssignStaff}
                      onAssign={assignImportedStaff}
                      registrations={registrations}
                      shift={shift}
                      t={t}
                      users={users}
                    />

                    {canAssignStaff && currentUser ? (
                      <Card>
                        <CardContent className="pt-5">
                          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-end">
                            <label className="min-w-40 flex-1 text-xs font-medium">
                              {t('role')}
                              <Select value={selectedRole} onValueChange={value => { setSelectedRole(value as OperationalRole); setSelectedStaff('') }}>
                                <SelectTrigger className="mt-1 w-full"><SelectValue /></SelectTrigger>
                                <SelectContent>{operationalRoles.map(role => <SelectItem key={role} value={role}>{t(role)}</SelectItem>)}</SelectContent>
                              </Select>
                            </label>
                            <label className="min-w-0 flex-[2] text-xs font-medium sm:min-w-56">
                              {t('staff')}
                              <Select value={selectedStaff} onValueChange={setSelectedStaff}>
                                <SelectTrigger className="mt-1 w-full"><SelectValue placeholder={t('assignStaff')} /></SelectTrigger>
                                <SelectContent>{users.filter(user => user.status === 'active' && user.operational_roles?.includes(selectedRole)).map(user => <SelectItem key={user.id} value={user.id}>{user.full_name}</SelectItem>)}</SelectContent>
                              </Select>
                            </label>
                            <Button disabled={busy || !selectedStaff} onClick={() => runStaffingAction(() => shiftRegistrationService.assignManually(shift.id, selectedStaff, selectedRole, currentUser.id, shift.version), t('registrationApproved'))}>
                              <UserPlus className="mr-2 h-4 w-4" />{t('assignStaff')}
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    ) : null}

                    {/* Registrations List */}
                    {registrations.length > 0 && (
                      <div className="rounded-lg border bg-card shadow-sm overflow-hidden mt-6">
                        <div className="p-3.5 border-b bg-muted/10 font-semibold text-sm text-foreground">
                           {t('staffing')} ({registrations.length})
                        </div>
                        <div className="p-0">
                          <div className="max-h-[400px] overflow-auto p-2 space-y-2">
                            {visibleRegistrations.map((registration, index) => (
                              <React.Fragment key={registration.id}>
                              {(index === 0 || visibleRegistrations[index - 1].operational_role !== registration.operational_role) && (
                                <div className="rounded-md bg-muted/30 px-3 py-2 text-xs font-semibold" data-testid={`reg02-role-group-${registration.operational_role}`}>
                                  {t(registration.operational_role)} · Định biên {capacities.find(item => item.role === registration.operational_role)?.required ?? 0}
                                  {' / Đã duyệt '}{capacities.find(item => item.role === registration.operational_role)?.approved ?? 0}
                                  {' / Chờ duyệt '}{capacities.find(item => item.role === registration.operational_role)?.pending ?? 0}
                                </div>
                              )}
                              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-muted/50 bg-background p-3 hover:bg-muted/10 transition-colors">
                                <div className="min-w-0">
                                  <p className="break-words font-medium text-sm text-foreground">
                                    {userName(registration.user_id)}
                                    <span className="text-muted-foreground/40 font-normal mx-1.5">•</span>
                                    {t(registration.operational_role)}
                                  </p>
                                  <p className="text-mini font-medium text-muted-foreground mt-0.5">
                                    <span className="uppercase tracking-wider">{registration.source}</span>
                                    <span className="mx-1.5 text-muted-foreground/40">•</span>
                                    {safeFormatShiftDate(registration.requested_at, 'Pp', language, fallback)}
                                  </p>
                                  {registration.review_notes ? <p className="mt-2 break-words text-xs text-muted-foreground italic border-l-2 pl-2 border-muted">{registration.review_notes}</p> : null}
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge className={registration.status === 'approved' || registration.status === 'manually_assigned' ? 'bg-green-100 text-green-800 border-green-200' : registration.status === 'pending' ? 'bg-amber-100 text-amber-800 border-amber-200' : 'bg-muted text-muted-foreground'} variant="outline">
                                    {registration.status === 'manually_assigned' ? t('manuallyAssigned') : registration.status === 'removed' ? t('removed') : registration.status === 'available' ? t('available') : t(registration.status)}
                                  </Badge>
                                  {registration.status === 'pending' && currentUser && hasPermission(currentUser, 'shifts.approve_registration') ? (
                                    <>
                                      <Button size="sm" variant="outline" className="h-7 text-xs border-green-200 text-green-700 hover:bg-green-50" disabled={busy} onClick={() => { if (window.confirm(`Xác nhận duyệt ${userName(registration.user_id)} cho vai trò ${t(registration.operational_role)}?`)) void runStaffingAction(() => shiftRegistrationService.approve(registration.id, currentUser.id, undefined, registration.version), t('registrationApproved')) }}><Check className="mr-1 h-3 w-3" />{t('approve')}</Button>
                                      <Button size="sm" variant="outline" className="h-7 text-xs border-red-200 text-red-700 hover:bg-red-50" disabled={busy} onClick={() => { if (window.confirm(`Xác nhận từ chối ${userName(registration.user_id)} cho vai trò ${t(registration.operational_role)}?`)) void runStaffingAction(() => shiftRegistrationService.reject(registration.id, currentUser.id, undefined, registration.version), t('rejected')) }}><X className="mr-1 h-3 w-3" />{t('reject')}</Button>
                                    </>
                                  ) : null}
                                  {(registration.status === 'approved' || registration.status === 'manually_assigned') && currentUser && hasPermission(currentUser, 'shifts.assign_staff') ? (
                                    <>
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-7 text-xs border-amber-200 text-amber-700 hover:bg-amber-50"
                                        disabled={busy}
                                        data-testid={`replace-staffing-${registration.id}`}
                                        onClick={() => {
                                          setReplacingRegistration(registration)
                                        }}
                                      >
                                        <RefreshCw className="mr-1 h-3 w-3" />
                                        Thay người
                                      </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 text-xs border-red-200 text-red-700 hover:bg-red-50"
                                      disabled={busy}
                                      data-testid={`remove-staffing-${registration.id}`}
                                      onClick={() => {
                                        const reason = window.prompt(`Lý do gỡ phân công ${userName(registration.user_id)}?`, 'Điều chỉnh nhân sự vận hành')
                                        if (reason !== null) {
                                          void runStaffingAction(
                                            () => shiftRegistrationService.removeAssignment(registration.id, currentUser.id, reason.trim() || undefined, registration.version),
                                            'Đã gỡ phân công nhân sự',
                                          )
                                        }
                                      }}
                                    >
                                      <Trash2 className="mr-1 h-3 w-3" />
                                      {t('removeAssignment')}
                                      </Button>
                                    </>
                                  ) : null}
                                  {currentUser && currentUser.id === registration.user_id && (registration.status === 'pending' || registration.status === 'approved' || registration.status === 'manually_assigned') ? (
                                    canSelfCancelRegistration(registration, activeShift) ? (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-7 text-xs border-red-200 text-red-700 hover:bg-red-50"
                                        disabled={busy}
                                        data-testid={`cancel-registration-${registration.id}`}
                                        onClick={() => {
                                          if (window.confirm('Bạn có chắc chắn muốn hủy đăng ký ca này?')) {
                                            void runStaffingAction(
                                              () => shiftRegistrationService.cancel(registration.id, currentUser.id, 'Tự hủy đăng ký', registration.version),
                                              t('registrationCancelled'),
                                            )
                                          }
                                        }}
                                      >
                                        <X className="mr-1 h-3 w-3" />
                                        {t('cancelRegistration')}
                                      </Button>
                                    ) : (registration.source === 'manual_assignment' || registration.status === 'manually_assigned') ? (
                                      <span className="text-[11px] text-muted-foreground italic" data-testid={`manual-assignment-notice-${registration.id}`}>
                                        Chỉ định (cần Quản lý gỡ)
                                      </span>
                                    ) : null
                                  ) : null}
                                </div>
                              </div>
                              </React.Fragment>
                            ))}
                          </div>
                          {registrations.length > registrationPageSize && (
                            <div className="border-t p-2 bg-muted/5">
                              <HistoryPagination
                                page={safeRegistrationPage}
                                pageSize={registrationPageSize}
                                total={registrations.length}
                                onPageChange={setRegistrationPage}
                                onPageSizeChange={size => {
                                  setRegistrationPageSize(size)
                                  setRegistrationPage(1)
                                }}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                 </section>

                </div>
                </TabsContent>
                <TabsContent value="notes" className="m-0 focus-visible:outline-none">
                  <div className="p-4 sm:p-6 space-y-4">
                    <ShiftOperationalNotesSection
                      shift={activeShift}
                      currentUser={currentUser}
                      registrations={registrations}
                    />
                  </div>
                </TabsContent>
              </Tabs>
          </DialogBody>

          <div className="px-6 py-4 border-t bg-background">
             <ShiftDetailActions
                currentUser={currentUser}
                busy={busy}
                onEdit={onEdit}
                onDelete={() => void requestDelete()}
                onClose={() => onOpenChange(false)}
                editLabel={t('edit')}
                deleteLabel={t('delete')}
                closeLabel={t('close')}
              />
          </div>
        </DialogContent>
      </Dialog>

      {replacingRegistration && currentUser && <AtomicStaffingReplacementDialog
        open
        shift={activeShift}
        registration={replacingRegistration}
        registrations={registrations}
        users={users}
        currentUser={currentUser}
        onOpenChange={isOpen => { if (!isOpen) setReplacingRegistration(null) }}
        onUpdated={async () => {
          await loadStaffing()
          onUpdate()
        }}
      />}

      <LifecycleActionDialog
        open={Boolean(deleteImpact)}
        onOpenChange={nextOpen => { if (!nextOpen) setDeleteImpact(null) }}
        title={deleteImpact?.action === 'delete' ? t('deleteShiftTitle') : t('cancelArchiveShiftTitle')}
        impact={deleteImpact}
        confirmText={deleteImpact?.action === 'delete' ? t('delete') : t('cancel')}
        onConfirm={handleDelete}
      />
    </>
  )
}



function RoleAssignments({
  labels,
  label,
  notAssignedLabel,
  required,
  requiredLabel,
  t,
  testId,
}: {
  labels: StaffingLabel[]
  label: string
  notAssignedLabel: string
  required?: number
  requiredLabel: string
  t: (key: TranslationKey, variables?: Record<string, string | number>) => string
  testId: string
}) {
  const requiredValue = typeof required === 'number' && Number.isFinite(required) ? required : '—'

  return (
    <section className="min-w-0 rounded-lg border p-4" data-testid={testId}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">{label}</h4>
        <Badge variant="outline">{requiredLabel}: {requiredValue}</Badge>
      </div>
      {labels.length === 0 ? (
        <p className="text-sm text-muted-foreground">{notAssignedLabel}</p>
      ) : (
        <div className="space-y-3">
          {labels.map((lbl, idx) => {
            const name = lbl.name
            const initials = lbl.isUnassigned
              ? '?'
              : name.split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join('')
            return (
              <div className="flex min-w-0 items-center gap-3" key={lbl.id + idx}>
                <Avatar>
                  {lbl.avatarUrl ? <AvatarImage alt={name} src={lbl.avatarUrl} /> : null}
                  <AvatarFallback>{initials}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className={`break-words font-medium ${lbl.isUnassigned ? 'text-muted-foreground italic' : ''}`}>{name}</p>
                  {!lbl.isUnassigned && (
                    <Badge className="mt-1" variant="secondary">
                      {lbl.isImportedOnly ? t('scheduleStaffingName') : t('approved')}
                    </Badge>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
