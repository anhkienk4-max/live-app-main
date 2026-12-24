'use client'

import * as React from 'react'
import { addDays, format, parseISO } from 'date-fns'
import { isStaffedRegistration, shiftRegistrationService, shiftService, swapRequestService, userService } from '@/lib/services/dataService'
import type { OperationalRole, Shift, ShiftRegistration, SwapExchangeCandidate, User, UserDirectoryEntry } from '@/lib/types/database.types'
import type { ShiftStaffingSegmentOption } from '@/lib/services/supabaseShiftRegistrationService'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import { validateSwapTiming } from '@/lib/utils/swapValidation'
import { hasPermission } from '@/lib/permissions'
import { useTranslation } from '@/lib/i18n'
import { useToast } from '@/components/ui/toast'

type Mode = 'replacement' | 'exchange'
type SourcePage = { key: string; items: Shift[]; registrations: ShiftRegistration[]; total: number; page: number; error: string | null }
type ShiftPage = { key: string; items: Shift[]; total: number; page: number; error: string | null }
export type ConflictVerificationStatus = 'idle' | 'PENDING' | 'VERIFIED_CLEAR' | 'CONFLICT' | 'UNKNOWN' | 'FAILED'
export type ConflictSnapshot = {
  key: string
  status: 'VERIFIED_CLEAR' | 'CONFLICT' | 'UNKNOWN' | 'FAILED'
  reason: string | null
  error: string | null
}
const pageSize = 20


export function useSwapRequestForm({ open, currentUser, fixedSource, providedTargets, onSuccess }: {
  open: boolean
  currentUser: User | null
  fixedSource?: { shift: Shift; registration: ShiftRegistration }
  providedTargets?: Shift[]
  onSuccess: () => void
}) {
  const { language, t } = useTranslation()
  const { toast } = useToast()
  const copy = React.useCallback((vi: string, en: string) => language === 'vi' ? vi : en, [language])
  const owner = currentUser?.id ?? ''
  const [mode, setMode] = React.useState<Mode>('replacement')
  const [sourcePage, setSourcePage] = React.useState(1)
  const [sourceSearchDraft, setSourceSearchDraft] = React.useState('')
  const [sourceSearch, setSourceSearch] = React.useState('')
  const [from, setFrom] = React.useState(getCurrentBusinessDate)
  const [to, setTo] = React.useState('')
  const [brandId, setBrandId] = React.useState('')
  const [platformId, setPlatformId] = React.useState('')
  const [sourceRevision, setSourceRevision] = React.useState(0)
  const [sourceSnapshot, setSourceSnapshot] = React.useState<SourcePage | null>(null)
  const [sourceId, setSourceId] = React.useState(fixedSource?.shift.id ?? '')
  const [sourceRegistrationId, setSourceRegistrationId] = React.useState(fixedSource?.registration.id ?? '')
  const [sourceSegments, setSourceSegments] = React.useState<ShiftStaffingSegmentOption[]>([])
  const [role, setRole] = React.useState<OperationalRole | ''>(fixedSource?.registration.operational_role ?? '')
  const [directorySnapshot, setDirectorySnapshot] = React.useState<{ owner: string; items: UserDirectoryEntry[]; error: string | null } | null>(null)
  const [staffSearch, setStaffSearch] = React.useState('')
  const [staffOnlyEligible, setStaffOnlyEligible] = React.useState(true)
  const [replacementId, setReplacementId] = React.useState('')
  const [conflictSnapshot, setConflictSnapshot] = React.useState<ConflictSnapshot | null>(null)
  const [targetPage, setTargetPage] = React.useState(1)
  const [targetSearchDraft, setTargetSearchDraft] = React.useState('')
  const [targetSearch, setTargetSearch] = React.useState('')
  const [targetRevision, setTargetRevision] = React.useState(0)
  const [targetSnapshot, setTargetSnapshot] = React.useState<ShiftPage | null>(null)
  const [targetId, setTargetId] = React.useState('')
  const [counterpartSnapshot, setCounterpartSnapshot] = React.useState<{ key: string; items: SwapExchangeCandidate[]; error: string | null } | null>(null)
  const [counterpartId, setCounterpartId] = React.useState('')
  const [exchangeConflictSnapshot, setExchangeConflictSnapshot] = React.useState<ConflictSnapshot | null>(null)
  const [reason, setReason] = React.useState('')
  const [verificationRevision, retryVerification] = React.useReducer((revision: number) => revision + 1, 0)
  const [busy, setBusy] = React.useState(false)
  const submitLock = React.useRef(false)

  const sourceKey = JSON.stringify([owner, sourcePage, sourceSearch, from, to, brandId, platformId, sourceRevision])
  const source = !open ? null : fixedSource
    ? { key: sourceKey, items: [fixedSource.shift], registrations: [fixedSource.registration], total: 1, page: 1, error: null }
    : sourceSnapshot?.key === sourceKey ? sourceSnapshot : null
  const sourceRows = source?.items.filter(shift => source.registrations.some(reg => reg.shift_id === shift.id && reg.user_id === owner && isStaffedRegistration(reg))) ?? []
  const selectedSource = sourceRows.find(shift => shift.id === sourceId)
  const timingValidation = selectedSource ? validateSwapTiming(selectedSource, undefined, mode) : null
  const assigned = source?.registrations.filter(reg => reg.shift_id === sourceId && reg.user_id === owner && isStaffedRegistration(reg)) ?? []
  const sourceRegistration = assigned.find(reg => reg.id === sourceRegistrationId) || (assigned.length === 1 ? assigned[0] : (role ? assigned.find(reg => reg.operational_role === role) : undefined))
  const effectiveSourceRegistrationId = sourceRegistration?.id || sourceRegistrationId
  const targetKey = JSON.stringify([owner, sourceId, targetPage, targetSearch, targetRevision])
  const directTargets = providedTargets?.length ? providedTargets.filter(shift =>
    !targetSearch || [shift.title, shift.studio, shift.date, shift.id].join(' ').toLocaleLowerCase().includes(targetSearch.toLocaleLowerCase())
  ) : null
  const target = directTargets ? {
    key: targetKey, items: directTargets.slice((targetPage - 1) * pageSize, targetPage * pageSize),
    total: directTargets.length, page: targetPage, error: null,
  } : open && mode === 'exchange' && targetSnapshot?.key === targetKey ? targetSnapshot : null
  const rawTargetRows = target?.items.filter(shift => ['scheduled', 'preparing'].includes(shift.status) && !shift.deleted_at && !shift.archived_at) ?? []
  const targetRows = selectedSource && !rawTargetRows.some(shift => shift.id === selectedSource.id)
    ? [selectedSource, ...rawTargetRows]
    : rawTargetRows
  const selectedTarget = targetRows.find(shift => shift.id === targetId)
  const counterpartKey = JSON.stringify([owner, sourceId, role, targetId])
  const counterparts = open && selectedTarget && counterpartSnapshot?.key === counterpartKey ? counterpartSnapshot : null
  const directory = open && directorySnapshot?.owner === owner ? directorySnapshot : null
  const conflictKey = JSON.stringify([owner, effectiveSourceRegistrationId, replacementId, verificationRevision])
  const conflict = open && conflictSnapshot?.key === conflictKey ? conflictSnapshot : null
  const replacementCheckStatus: ConflictVerificationStatus = !open || mode !== 'replacement' || !selectedSource || !replacementId
    ? 'idle'
    : !conflict
      ? 'PENDING'
      : conflict.status

  const exchangeConflictKey = JSON.stringify([owner, effectiveSourceRegistrationId, targetId, counterpartId, verificationRevision])
  const exchangeConflict = open && mode === 'exchange' && selectedSource && selectedTarget && counterpartId && exchangeConflictSnapshot?.key === exchangeConflictKey ? exchangeConflictSnapshot : null
  const exchangeCheckStatus: ConflictVerificationStatus = !open || mode !== 'exchange' || !selectedSource || !selectedTarget || !counterpartId
    ? 'idle'
    : !exchangeConflict
      ? 'PENDING'
      : exchangeConflict.status

  React.useEffect(() => {
    if (!open || !owner || fixedSource || !from || (to && to < from)) return
    let active = true
    void shiftService.getRegistrationPage('mine', { page: sourcePage, pageSize, filters: {
      statuses: ['scheduled', 'preparing'], registrationStatuses: ['approved', 'manually_assigned'], from,
      ...(to ? { to } : {}), ...(sourceSearch ? { search: sourceSearch } : {}),
      ...(brandId ? { brandIds: [brandId] } : {}), ...(platformId ? { platformIds: [platformId] } : {}),
    } }).then(result => {
      if (active) setSourceSnapshot({ key: sourceKey, items: result.items, registrations: result.registrations.filter(reg => reg.user_id === owner), total: result.total, page: result.page, error: null })
    }).catch(error => {
      if (active) setSourceSnapshot({ key: sourceKey, items: [], registrations: [], total: 0, page: sourcePage, error: error instanceof Error ? error.message : 'SOURCE_LOAD_FAILED' })
    })
    return () => { active = false }
  }, [open, owner, sourceKey, sourcePage, sourceSearch, from, to, brandId, platformId, fixedSource])

  React.useEffect(() => {
    if (!open || !owner || mode !== 'replacement') return
    let active = true
    void userService.getDirectory().then(items => {
      if (active) setDirectorySnapshot({ owner, items, error: null })
    }).catch(error => {
      if (active) setDirectorySnapshot({ owner, items: [], error: error instanceof Error ? error.message : 'DIRECTORY_LOAD_FAILED' })
    })
    return () => { active = false }
  }, [open, owner, mode])

  React.useEffect(() => {
    if (!open || mode !== 'replacement' || !selectedSource || !effectiveSourceRegistrationId || !replacementId) return
    let active = true
    void swapRequestService.verifyConflict({ sourceRegistrationId: effectiveSourceRegistrationId, mode: 'replacement', replacementStaffId: replacementId })
      .then(status => {
        if (active) setConflictSnapshot({ key: conflictKey, status, reason: status === 'CONFLICT' ? copy('Nhân sự bị trùng lịch hoặc không đủ điều kiện nhận ca', 'The recipient has a schedule conflict or is not eligible') : null, error: null })
      })
      .catch(() => {
        if (active) setConflictSnapshot({ key: conflictKey, status: 'FAILED', reason: null, error: copy('Không thể xác minh điều kiện nhận ca, vui lòng thử lại', 'Eligibility could not be verified; please retry') })
      })
    return () => { active = false }
  }, [open, mode, selectedSource, effectiveSourceRegistrationId, replacementId, conflictKey, copy])

  React.useEffect(() => {
    if (!open || !owner || mode !== 'exchange' || !selectedSource || !role || providedTargets?.length) return
    let active = true
    void shiftService.getPage({ page: targetPage, pageSize, filters: { statuses: ['scheduled', 'preparing'], from: getCurrentBusinessDate(), ...(targetSearch ? { search: targetSearch } : {}) } }).then(result => {
      if (active) setTargetSnapshot({ key: targetKey, items: result.items, total: result.total, page: result.page, error: null })
    }).catch(error => {
      if (active) setTargetSnapshot({ key: targetKey, items: [], total: 0, page: targetPage, error: error instanceof Error ? error.message : 'TARGET_LOAD_FAILED' })
    })
    return () => { active = false }
  }, [open, owner, mode, selectedSource, role, targetKey, targetPage, targetSearch, providedTargets?.length])

  React.useEffect(() => {
    if (!open || !sourceId) return
    let active = true
    void shiftRegistrationService.getSegmentsForShift(sourceId).then(segs => {
      if (active) setSourceSegments(segs)
    }).catch(() => {
      if (active) setSourceSegments([])
    })
    return () => {
      active = false
      setSourceSegments([])
    }
  }, [open, sourceId])

  React.useEffect(() => {
    if (!open || mode !== 'exchange' || !targetId || !role) return
    let active = true
    void shiftRegistrationService.getExchangeCandidates(targetId, role).then(items => {
      if (active) setCounterpartSnapshot({
        key: counterpartKey,
        items: items.filter(item => item.user_id !== owner && item.registration_id !== (effectiveSourceRegistrationId ?? '')),
        error: null,
      })
    }).catch(error => {
      if (active) setCounterpartSnapshot({ key: counterpartKey, items: [], error: error instanceof Error ? error.message : 'CANDIDATE_LOAD_FAILED' })
    })
    return () => { active = false }
  }, [open, mode, targetId, role, counterpartKey, owner, effectiveSourceRegistrationId])

  // The server returns only a generic conflict result, not another employee's schedule.
  React.useEffect(() => {
    if (!open || mode !== 'exchange' || !effectiveSourceRegistrationId || !targetId || !counterpartId) return
    const counterpartCandidate = counterparts?.items.find(item => item.registration_id === counterpartId)
    if (!counterpartCandidate) return
    let active = true
    void swapRequestService.verifyConflict({
      sourceRegistrationId: effectiveSourceRegistrationId,
      mode: 'exchange',
      targetShiftId: targetId,
      counterpartRegistrationId: counterpartCandidate.registration_id,
    }).then(status => {
      if (active) setExchangeConflictSnapshot({ key: exchangeConflictKey, status, reason: status === 'CONFLICT' ? copy('Một bên bị trùng lịch hoặc không đủ điều kiện đổi ca', 'A participant has a schedule conflict or is not eligible') : null, error: null })
    }).catch(() => {
      if (active) setExchangeConflictSnapshot({ key: exchangeConflictKey, status: 'FAILED', reason: null, error: copy('Không thể xác minh điều kiện đổi ca, vui lòng thử lại', 'Exchange eligibility could not be verified; please retry') })
    })
    return () => { active = false }
  }, [open, mode, effectiveSourceRegistrationId, targetId, counterpartId, counterparts?.items, exchangeConflictKey, copy])

  const clearSource = () => {
    setSourceId('')
    setSourceRegistrationId('')
    setRole('')
    setReplacementId('')
    setTargetId('')
    setCounterpartId('')
    setSourceSegments([])
    setConflictSnapshot(null)
    setExchangeConflictSnapshot(null)
  }

  const selectSourceShift = (shiftId: string) => {
    setSourceId(shiftId)
    const shiftAssigned = source?.registrations.filter(
      reg => reg.shift_id === shiftId && reg.user_id === owner && isStaffedRegistration(reg)
    ) ?? []
    if (shiftAssigned.length === 1) {
      setSourceRegistrationId(shiftAssigned[0].id)
      setRole(shiftAssigned[0].operational_role)
    } else {
      setSourceRegistrationId('')
      setRole('')
    }
    setReplacementId('')
    setTargetId('')
    setCounterpartId('')
    setConflictSnapshot(null)
    setExchangeConflictSnapshot(null)
  }

  const resetFilters = () => {
    setFrom(getCurrentBusinessDate())
    setTo('')
    setBrandId('')
    setPlatformId('')
    setSourceSearchDraft('')
    setSourceSearch('')
    setSourcePage(1)
    clearSource()
  }

  const setPresetDays = (days: number | null) => {
    const today = getCurrentBusinessDate()
    setFrom(today)
    if (days === null) {
      setTo('')
    } else {
      setTo(format(addDays(parseISO(today), days), 'yyyy-MM-dd'))
    }
    setSourcePage(1)
    clearSource()
  }

  const staff = directory?.items
    .filter(item => !staffSearch.trim() || item.full_name.toLocaleLowerCase().includes(staffSearch.trim().toLocaleLowerCase()))
    .filter(item => !staffOnlyEligible || !sourceRegistration || (item.id !== owner && item.operational_roles?.includes(sourceRegistration.operational_role)))
    .slice(0, 50) ?? []

  const chosenStaff = directory?.items.find(item => item.id === replacementId)
  const eligibleStaff = Boolean(chosenStaff && chosenStaff.id !== owner && role && chosenStaff.operational_roles?.includes(role))
  const validCandidate = mode === 'replacement'
    ? eligibleStaff && !directory?.error && replacementCheckStatus === 'VERIFIED_CLEAR'
    : Boolean(
        selectedTarget &&
        validateSwapTiming(selectedTarget, undefined, 'exchange').allowed &&
        counterparts &&
        !counterparts.error &&
        validateSwapTiming(selectedTarget, undefined, 'exchange').allowed &&
        counterparts.items.some(item => item.registration_id === counterpartId) &&
        exchangeCheckStatus === 'VERIFIED_CLEAR'
      )

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submitLock.current || busy) return
    if (!owner || !hasPermission(currentUser, 'swaps.request') || currentUser?.id !== owner || !source || source.error || !selectedSource || !['scheduled', 'preparing'].includes(selectedSource.status) || !sourceRegistration || !validCandidate || !timingValidation?.allowed || reason.trim().length < (fixedSource ? 1 : 10) || reason.length > 500) {
      toast({ title: t('validationError'), description: copy('Chọn ca, vai trò, người nhận hợp lệ và nhập lý do ít nhất 10 ký tự.', 'Select a valid shift, role and recipient, then enter a reason of at least 10 characters.'), variant: 'destructive' })
      return
    }
    submitLock.current = true
    setBusy(true)
    try {
      if (mode === 'replacement') {
        await swapRequestService.create({ shift_id: selectedSource.id, requester_id: owner, operational_role: sourceRegistration.operational_role,
          source_registration_id: sourceRegistration.id, replacement_staff_id: replacementId, reason: reason.trim(), mode } as never)
      } else {
        await swapRequestService.create({ shift_id: selectedSource.id, requester_id: owner, operational_role: sourceRegistration.operational_role,
          source_registration_id: sourceRegistration.id, target_shift_id: targetId, counterpart_registration_id: counterpartId, reason: reason.trim(), mode } as never)
      }
      toast({ title: t('success'), description: copy('Đã gửi yêu cầu', 'Request submitted'), variant: 'success' })
      onSuccess()
    } catch (error) {
      toast({ title: t('error'), description: error instanceof Error ? error.message : t('validationError'), variant: 'destructive' })
    } finally { submitLock.current = false; setBusy(false) }
  }


  function changeMode(next: Mode) {
    setMode(next)
    setReplacementId('')
    setTargetId('')
    setCounterpartId('')
    setExchangeConflictSnapshot(null)
  }

  function selectRegistration(registration: ShiftRegistration) {
    setSourceRegistrationId(registration.id)
    setRole(registration.operational_role)
    setReplacementId('')
    setTargetId('')
    setCounterpartId('')
    setConflictSnapshot(null)
    setExchangeConflictSnapshot(null)
  }

  return {
    t, copy, pageSize, mode, changeMode, owner, source, sourceRows, selectedSource,
    sourcePage, setSourcePage, sourceSearchDraft, setSourceSearchDraft, setSourceSearch,
    from, setFrom, to, setTo, brandId, setBrandId, platformId, setPlatformId, setSourceRevision,
    selectSourceShift, clearSource, resetFilters, setPresetDays, assigned, sourceRegistration,
    sourceSegments, selectRegistration, timingValidation, directory, staff, staffSearch, setStaffSearch,
    staffOnlyEligible, setStaffOnlyEligible, replacementId, setReplacementId, chosenStaff,
    replacementCheckStatus, conflict, target, targetRows, selectedTarget, targetPage, setTargetPage,
    targetSearchDraft, setTargetSearchDraft, setTargetSearch, setTargetRevision, targetId, setTargetId,
    counterparts, counterpartId, setCounterpartId, exchangeCheckStatus, exchangeConflict,
    validCandidate, reason, setReason, busy, submit, retryVerification,
  }
}
