'use client'

import * as React from 'react'
import { addDays, format, parseISO } from 'date-fns'
import { Loader2, Calendar, CheckCircle2, AlertCircle, RotateCcw, Search, Clock, ArrowRightLeft } from 'lucide-react'
import { isStaffedRegistration, shiftRegistrationService, shiftService, swapRequestService, userService } from '@/lib/services/dataService'
import type { Brand, OperationalRole, Platform, Shift, ShiftRegistration, SwapExchangeCandidate, UserDirectoryEntry } from '@/lib/types/database.types'
import type { ShiftStaffingSegmentOption } from '@/lib/services/supabaseShiftRegistrationService'
import { formatShiftTimeRange, getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import { formatSegmentCode, formatSegmentTimeRange } from '@/lib/utils/swapUi'
import { validateSwapTiming } from '@/lib/utils/swapValidation'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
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


export function SwapRequestFormModal({ open, onOpenChange, brands, platforms, onSuccess }: {
  open: boolean; onOpenChange: (open: boolean) => void; brands: Brand[]; platforms: Platform[]; onSuccess: () => void
}) {
  const { currentUser } = useCurrentUser()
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
  const [sourceId, setSourceId] = React.useState('')
  const [sourceRegistrationId, setSourceRegistrationId] = React.useState('')
  const [sourceSegments, setSourceSegments] = React.useState<ShiftStaffingSegmentOption[]>([])
  const [role, setRole] = React.useState<OperationalRole | ''>('')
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
  const [busy, setBusy] = React.useState(false)
  const submitLock = React.useRef(false)

  const sourceKey = JSON.stringify([owner, sourcePage, sourceSearch, from, to, brandId, platformId, sourceRevision])
  const source = open && sourceSnapshot?.key === sourceKey ? sourceSnapshot : null
  const sourceRows = source?.items.filter(shift => source.registrations.some(reg => reg.shift_id === shift.id && reg.user_id === owner && isStaffedRegistration(reg))) ?? []
  const selectedSource = sourceRows.find(shift => shift.id === sourceId)
  const timingValidation = selectedSource ? validateSwapTiming(selectedSource, undefined, mode) : null
  const assigned = source?.registrations.filter(reg => reg.shift_id === sourceId && reg.user_id === owner && isStaffedRegistration(reg)) ?? []
  const sourceRegistration = assigned.find(reg => reg.id === sourceRegistrationId) || (assigned.length === 1 ? assigned[0] : (role ? assigned.find(reg => reg.operational_role === role) : undefined))
  const effectiveSourceRegistrationId = sourceRegistration?.id || sourceRegistrationId
  const targetKey = JSON.stringify([owner, sourceId, targetPage, targetSearch, targetRevision])
  const target = open && mode === 'exchange' && targetSnapshot?.key === targetKey ? targetSnapshot : null
  const rawTargetRows = target?.items.filter(shift => ['scheduled', 'preparing'].includes(shift.status) && !shift.deleted_at && !shift.archived_at) ?? []
  const targetRows = selectedSource && !rawTargetRows.some(shift => shift.id === selectedSource.id)
    ? [selectedSource, ...rawTargetRows]
    : rawTargetRows
  const selectedTarget = targetRows.find(shift => shift.id === targetId)
  const counterpartKey = JSON.stringify([owner, sourceId, role, targetId])
  const counterparts = open && selectedTarget && counterpartSnapshot?.key === counterpartKey ? counterpartSnapshot : null
  const directory = open && directorySnapshot?.owner === owner ? directorySnapshot : null
  const conflictKey = JSON.stringify([owner, sourceId, replacementId])
  const conflict = open && conflictSnapshot?.key === conflictKey ? conflictSnapshot : null
  const replacementCheckStatus: ConflictVerificationStatus = !open || mode !== 'replacement' || !selectedSource || !replacementId
    ? 'idle'
    : !conflict
      ? 'PENDING'
      : conflict.status

  const exchangeConflictKey = JSON.stringify([owner, sourceId, targetId, counterpartId])
  const exchangeConflict = open && mode === 'exchange' && selectedSource && selectedTarget && counterpartId && exchangeConflictSnapshot?.key === exchangeConflictKey ? exchangeConflictSnapshot : null
  const exchangeCheckStatus: ConflictVerificationStatus = !open || mode !== 'exchange' || !selectedSource || !selectedTarget || !counterpartId
    ? 'idle'
    : !exchangeConflict
      ? 'PENDING'
      : exchangeConflict.status

  React.useEffect(() => {
    if (!open || !owner || (from && to && to < from)) return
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
  }, [open, owner, sourceKey, sourcePage, sourceSearch, from, to, brandId, platformId])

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
    if (!open || !owner || mode !== 'exchange' || !selectedSource || !role) return
    let active = true
    void shiftService.getPage({ page: targetPage, pageSize, filters: { statuses: ['scheduled', 'preparing'], from: getCurrentBusinessDate(), ...(targetSearch ? { search: targetSearch } : {}) } }).then(result => {
      if (active) setTargetSnapshot({ key: targetKey, items: result.items, total: result.total, page: result.page, error: null })
    }).catch(error => {
      if (active) setTargetSnapshot({ key: targetKey, items: [], total: 0, page: targetPage, error: error instanceof Error ? error.message : 'TARGET_LOAD_FAILED' })
    })
    return () => { active = false }
  }, [open, owner, mode, selectedSource, role, targetKey, targetPage, targetSearch])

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
        counterparts &&
        !counterparts.error &&
        counterparts.items.some(item => item.registration_id === counterpartId) &&
        exchangeCheckStatus === 'VERIFIED_CLEAR'
      )

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submitLock.current || busy) return
    if (!owner || currentUser?.id !== owner || !source || source.error || !selectedSource || !['scheduled', 'preparing'].includes(selectedSource.status) || !sourceRegistration || !validCandidate || reason.trim().length < 10) {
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

  return (
    <Dialog open={open} onOpenChange={busy ? undefined : onOpenChange}>
      <DialogContent size="lg" className="max-h-[92vh] overflow-y-auto max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">{copy('Tạo yêu cầu PASS / Đổi ca', 'Create pass / exchange request')}</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {copy('Chọn ca bạn được phân công, chỉ định người nhận hoặc ca muốn đổi chéo. Yêu cầu cần người nhận xác nhận trước khi quản lý phê duyệt.',
              'Choose your assigned shift, pick a recipient or target shift. The request requires recipient confirmation prior to manager approval.')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5 pt-1">
          {/* STEP 1: CHỌN CA CỦA TÔI */}
          <fieldset disabled={busy} className="space-y-3 rounded-lg border p-3.5 bg-card">
            <legend className="px-1 text-sm font-semibold flex items-center gap-1.5 text-primary">
              <span>1. {copy('Ca của tôi', 'My assigned shift')}</span>
            </legend>

            {/* Mode selection */}
            <div className="flex flex-wrap gap-2 items-center" role="group" aria-label={copy('Loại yêu cầu', 'Request type')}>
              {(['replacement', 'exchange'] as Mode[]).map(value => (
                <Button
                  key={value}
                  type="button"
                  variant={mode === value ? 'default' : 'outline'}
                  size="sm"
                  aria-pressed={mode === value}
                  onClick={() => { setMode(value); setReplacementId(''); setTargetId(''); setCounterpartId(''); setExchangeConflictSnapshot(null) }}
                  className="font-medium text-xs h-8 px-3"
                >
                  {value === 'replacement' ? 'PASS' : copy('Đổi ca', 'Exchange')}
                </Button>
              ))}
              <span className="text-xs text-muted-foreground ml-auto">
                {mode === 'replacement'
                  ? copy('Nhờ đồng nghiệp nhận thay ca', 'Colleague covers your shift')
                  : copy('Đổi chéo ca trực với đồng nghiệp', 'Direct exchange with a counterpart')}
              </span>
            </div>

            {/* Quick date presets */}
            <div className="flex items-center gap-1.5 flex-wrap pt-1">
              <span className="text-xs text-muted-foreground mr-1">{copy('Khoảng thời gian:', 'Preset:')}</span>
              <Button type="button" variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={() => setPresetDays(7)}>7 {copy('ngày', 'days')}</Button>
              <Button type="button" variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={() => setPresetDays(14)}>14 {copy('ngày', 'days')}</Button>
              <Button type="button" variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={() => setPresetDays(30)}>30 {copy('ngày', 'days')}</Button>
              <Button type="button" variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={() => setPresetDays(null)}>{copy('Tất cả', 'All upcoming')}</Button>
              {(brandId || platformId || sourceSearch || to) && (
                <Button type="button" variant="ghost" size="sm" className="h-6 text-xs px-2 ml-auto text-muted-foreground hover:text-foreground" onClick={resetFilters}>
                  <RotateCcw className="h-3 w-3 mr-1" />
                  {copy('Đặt lại', 'Reset')}
                </Button>
              )}
            </div>

            {/* Filter controls */}
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-xs font-medium">
                {copy('Từ ngày', 'From date')}
                <Input type="date" value={from} onChange={event => { setFrom(event.target.value); setSourcePage(1); clearSource() }} className="mt-1 h-8 text-xs" />
              </label>
              <label className="text-xs font-medium">
                {copy('Đến ngày', 'To date')}
                <Input type="date" min={from} value={to} onChange={event => { setTo(event.target.value); setSourcePage(1); clearSource() }} className="mt-1 h-8 text-xs" />
              </label>
              <label className="text-xs font-medium">
                Brand
                <select className="mt-1 h-8 w-full rounded-md border bg-background px-2 text-xs" value={brandId} onChange={event => { setBrandId(event.target.value); setSourcePage(1); clearSource() }}>
                  <option value="">{t('all')}</option>
                  {brands.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              <label className="text-xs font-medium">
                Platform
                <select className="mt-1 h-8 w-full rounded-md border bg-background px-2 text-xs" value={platformId} onChange={event => { setPlatformId(event.target.value); setSourcePage(1); clearSource() }}>
                  <option value="">{t('all')}</option>
                  {platforms.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            </div>

            {/* Search input */}
            <div className="flex gap-2">
              <Input
                data-testid="swap-source-shift-search"
                aria-label={copy('Tìm ca', 'Search shifts')}
                value={sourceSearchDraft}
                onChange={event => setSourceSearchDraft(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); setSourceSearch(sourceSearchDraft.trim()); setSourcePage(1); clearSource() } }}
                placeholder={copy('Tìm theo tên ca, Brand, Platform, Studio...', 'Search shift, brand, platform or studio...')}
                className="h-8 text-xs"
              />
              <Button type="button" variant="outline" size="sm" className="h-8 text-xs px-3" onClick={() => { setSourceSearch(sourceSearchDraft.trim()); setSourcePage(1); clearSource() }}>
                <Search className="h-3.5 w-3.5 mr-1" />
                {t('search')}
              </Button>
            </div>

            {/* Validation & status feedback */}
            {to && to < from && <p role="alert" className="text-xs text-red-600 font-medium">{copy('Ngày kết thúc phải sau ngày bắt đầu', 'End date must follow start date')}</p>}
            {!from && <p role="alert" className="text-xs text-red-600 font-medium">{copy('Chọn ngày bắt đầu', 'Choose a start date')}</p>}
            {!source && from && !(to && to < from) && (
              <div role="status" className="flex items-center gap-2 py-3 text-xs text-muted-foreground justify-center">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span>{t('loading')}</span>
              </div>
            )}
            {source?.error && (
              <div role="alert" className="p-3 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive flex items-center justify-between">
                <span>{source.error}</span>
                <Button type="button" size="sm" variant="outline" className="h-6 text-xs" onClick={() => setSourceRevision(n => n + 1)}>
                  <RotateCcw className="h-3 w-3 mr-1" />
                  {copy('Thử lại', 'Retry')}
                </Button>
              </div>
            )}

            {/* Rich Zero-Results Banner */}
            {source && !source.error && sourceRows.length === 0 && (
              <div className="rounded-lg border border-dashed border-muted-foreground/30 p-4 text-center space-y-2 bg-muted/20">
                <div className="mx-auto w-8 h-8 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                  <Calendar className="h-4 w-4" />
                </div>
                <p className="text-xs font-semibold text-foreground">
                  {copy('Không có ca được phân công phù hợp trong khoảng thời gian này', 'No matching assigned shifts in this date range')}
                </p>
                <div className="text-[11px] text-muted-foreground max-w-md mx-auto space-y-1 text-left">
                  <p>• {copy('Chỉ ca có trạng thái Được duyệt (Approved) hoặc Phân công (Manually Assigned) mới có thể tạo yêu cầu đổi ca.', 'Only shifts with status Approved or Manually Assigned can be passed or exchanged.')}</p>
                  <p>• {copy('Các ca đã hoàn thành, ca đã qua hoặc đang có yêu cầu đổi ca chưa xử lý sẽ không hiển thị.', 'Completed shifts, past shifts, or shifts with pending swap requests are excluded.')}</p>
                  <p className="text-muted-foreground">
                    • {copy('Nếu ca chỉ mới được gán tên trực tiếp (Host/Trợ trì) mà chưa có phiếu phân công chính thức: Quản trị viên/Leader cần vào trang Điều phối ca (Staffing) để duyệt hoặc phân công ca cho nhân sự. Hệ thống tuân thủ hợp đồng backend và không cho phép đổi ca khi thiếu registration được duyệt.',
                      'If a shift only has a legacy name assignment without an official registration: an Admin or Leader must approve or assign the shift in Staffing. The system enforces backend safety and disallows swaps without an approved registration.')}
                  </p>
                  {(brandId || platformId || sourceSearch) && (
                    <p className="text-amber-600 dark:text-amber-400 font-medium">
                      • {copy('Bộ lọc Brand, Platform hoặc từ khóa tìm kiếm đang thu hẹp kết quả.', 'Current Brand, Platform, or search filters may be restricting results.')}
                    </p>
                  )}
                </div>
                <div className="pt-1 flex items-center justify-center gap-2">
                  <Button type="button" size="sm" variant="outline" className="text-xs h-7" onClick={resetFilters}>
                    <RotateCcw className="h-3 w-3 mr-1" />
                    {copy('Đặt lại bộ lọc', 'Reset filters')}
                  </Button>
                </div>
              </div>
            )}

            {/* Explicit shift table: the user can choose a source shift directly. */}
            {source && !source.error && sourceRows.length > 0 && (
              <div className="max-h-64 overflow-auto rounded-md border" role="group" aria-label={copy('Chọn ca được phân công', 'Choose assigned shift')}>
                <table className="w-full min-w-[620px] text-left text-xs">
                  <thead className="sticky top-0 bg-muted/90 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">{copy('Ca trực', 'Shift')}</th>
                      <th className="px-3 py-2 font-medium">Brand / Platform</th>
                      <th className="px-3 py-2 font-medium">{copy('Ngày · Giờ', 'Date · Time')}</th>
                      <th className="px-3 py-2 font-medium">{copy('Trạng thái', 'Status')}</th>
                      <th className="px-3 py-2 font-medium">{copy('Vai trò', 'Role')}</th>
                      <th className="px-3 py-2 text-right font-medium">{copy('Chọn', 'Select')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {sourceRows.map(shift => {
                      const shiftRegs = source.registrations.filter(reg => reg.shift_id === shift.id && reg.user_id === owner && isStaffedRegistration(reg))
                      const isSelected = sourceId === shift.id
                      return (
                        <tr key={shift.id} data-shift-id={shift.id} className={isSelected ? 'bg-primary/5' : 'hover:bg-muted/40'}>
                          <td className="px-3 py-2 font-medium">{shift.title || copy('Ca trực', 'Shift')} {shift.crosses_midnight && <span className="ml-1 text-amber-700">· {copy('Qua đêm', 'Overnight')}</span>}</td>
                          <td className="px-3 py-2">{brands.find(item => item.id === shift.brand_id)?.name ?? '—'} · {platforms.find(item => item.id === shift.platform_id)?.name ?? '—'}</td>
                          <td className="whitespace-nowrap px-3 py-2">{shift.date} · {formatShiftTimeRange(shift)} <span className="text-muted-foreground">{shift.timezone || 'ICT / GMT+7'}{shift.studio ? ` · ${shift.studio}` : ''}</span></td>
                          <td className="px-3 py-2"><Badge variant="secondary" className="text-[10px] uppercase font-bold tracking-wider">{t(shift.status)}</Badge></td>
                          <td className="px-3 py-2">{shiftRegs.map(reg => t(reg.operational_role)).join(', ') || '—'}</td>
                          <td className="px-3 py-2 text-right">
                            <Button type="button" size="sm" variant={isSelected ? 'default' : 'outline'} aria-pressed={isSelected} onClick={() => selectSourceShift(shift.id)}>
                              {isSelected ? copy('Đã chọn', 'Selected') : copy('Chọn ca', 'Choose shift')}
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination */}
            {source && source.total > pageSize && (
              <div className="flex items-center justify-between text-xs pt-1">
                <Button type="button" size="sm" variant="outline" disabled={source.page <= 1} onClick={() => { setSourcePage(source.page - 1); clearSource() }}>
                  {copy('Trước', 'Previous')}
                </Button>
                <span className="text-muted-foreground">{source.page}/{Math.ceil(source.total / pageSize)} · {source.total} {copy('ca', 'shifts')}</span>
                <Button type="button" size="sm" variant="outline" disabled={source.page * pageSize >= source.total} onClick={() => { setSourcePage(source.page + 1); clearSource() }}>
                  {copy('Sau', 'Next')}
                </Button>
              </div>
            )}

            {/* Lead time & live shift validation alert */}
            {timingValidation && !timingValidation.allowed && (
              <div role="alert" className="p-2.5 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{copy(timingValidation.messageVi || '', timingValidation.messageEn || '')}</span>
                </div>
                {timingValidation.isEmergencyBackupEligible && (
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {copy(
                      'Lưu ý: Ca đang diễn ra không thể tạo PASS tự phục vụ. Nhân sự mệt hoặc phát sinh khẩn cấp phải thực hiện Emergency Backup Reassignment bởi Leader/Quản lý.',
                      'Notice: Live shifts do not allow self-service PASS. Emergency substitutions during live require Emergency Backup Reassignment by Leader/Manager.',
                    )}
                  </p>
                )}
              </div>
            )}

            {/* Role selection / confirmation */}
            {selectedSource && (
              <div className="rounded-md border p-2.5 bg-muted/30 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground">
                    {copy('Vai trò & Khung giờ thực hiện đổi ca', 'Role & Segment for swap')}
                  </label>
                  {assigned.length === 1 && (
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                      ✓ {copy('Tự động chọn vai trò duy nhất', 'Auto-selected single role')}
                    </span>
                  )}
                </div>
                {assigned.length > 1 ? (
                  <div className="space-y-2 pt-1" role="group" aria-label={copy('Chọn khung giờ và vai trò phân công', 'Choose assigned segment and role')}>
                    <span className="text-[11px] text-muted-foreground block font-medium">
                      {copy('Bạn có nhiều phân công trong ca này. Vui lòng chọn đúng khung giờ và vai trò:', 'You have multiple assignments in this shift. Please select the exact segment and role:')}
                    </span>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {assigned.map(reg => {
                        const seg = sourceSegments.find(s => s.id === reg.staffing_segment_id)
                        const segCode = formatSegmentCode(seg?.segment_index)
                        const segTime = formatSegmentTimeRange(seg?.start_at, seg?.end_at) || formatShiftTimeRange(selectedSource)
                        const isSelected = sourceRegistration?.id === reg.id
                        return (
                          <button
                            type="button"
                            key={reg.id}
                            data-testid={`source-segment-option-${reg.id}`}
                            aria-pressed={isSelected}
                            onClick={() => {
                              setSourceRegistrationId(reg.id)
                              setRole(reg.operational_role)
                              setReplacementId('')
                              setTargetId('')
                              setCounterpartId('')
                              setConflictSnapshot(null)
                              setExchangeConflictSnapshot(null)
                            }}
                            className={`p-2.5 rounded-md border text-left text-xs transition-all focus-visible:ring-2 focus-visible:ring-primary ${
                              isSelected
                                ? 'border-primary bg-primary/10 ring-1 ring-primary font-medium'
                                : 'hover:bg-muted/60 border-border/70 bg-card'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <Badge variant={isSelected ? 'default' : 'outline'} className="text-[10px] font-mono px-1.5 py-0">
                                {segCode}
                              </Badge>
                              <Badge variant="secondary" className="text-[10px] capitalize px-1.5 py-0">
                                {t(reg.operational_role)}
                              </Badge>
                            </div>
                            <div className="text-[11px] text-muted-foreground flex items-center gap-1 font-mono">
                              <Clock className="h-3 w-3 shrink-0" />
                              <span>{segTime}</span>
                            </div>
                            <div className="text-[10px] text-muted-foreground/80 mt-1 truncate font-mono">
                              ID: {reg.id}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="default" className="text-xs capitalize py-0.5 px-2.5">
                      {role ? t(role) : assigned[0]?.operational_role ? t(assigned[0].operational_role) : '—'}
                    </Badge>
                    {(() => {
                      const seg = sourceSegments.find(s => s.id === assigned[0]?.staffing_segment_id)
                      const segCode = formatSegmentCode(seg?.segment_index)
                      const segTime = formatSegmentTimeRange(seg?.start_at, seg?.end_at) || formatShiftTimeRange(selectedSource)
                      return (
                        <span className="text-xs text-muted-foreground font-mono">
                          {segCode} · {segTime}
                        </span>
                      )
                    })()}
                    <span className="text-xs text-muted-foreground">
                      ({selectedSource.title} · {selectedSource.date})
                    </span>
                  </div>
                )}
              </div>
            )}
          </fieldset>

          {/* STEP 2: CHỌN NGƯỜI NHẬN HOẶC CA ĐỔI CHÉO */}
          {!(sourceRegistration && selectedSource) && (
            <fieldset disabled className="space-y-2 rounded-lg border border-dashed p-3.5 text-muted-foreground">
              <legend className="px-1 text-sm font-semibold text-muted-foreground">
                2. {mode === 'replacement' ? copy('Chọn người nhận PASS', 'Choose a pass recipient') : copy('Chọn ca và người đổi chéo', 'Choose an exchange shift and counterpart')}
              </legend>
              <p className="text-xs leading-relaxed">
                {copy(
                  'Bước này sẽ hiện sau khi bạn chọn một ca ở bước 1. Danh sách chỉ gồm ca sắp tới của bạn có đăng ký Đã duyệt hoặc được Admin/Leader phân công; nếu chưa có ca phù hợp, hãy kiểm tra bộ lọc hoặc nhờ quản lý hoàn tất phân công.',
                  'This step appears after you select a shift in step 1. Only your upcoming shifts with an Approved registration or an Admin/Leader assignment are eligible. If none appear, check the filters or ask a manager to complete the assignment.',
                )}
              </p>
            </fieldset>
          )}
          {sourceRegistration && selectedSource && (
            <fieldset disabled={busy} className="space-y-3 rounded-lg border p-3.5 bg-card">
              <legend className="px-1 text-sm font-semibold flex items-center gap-1.5 text-primary">
                <span>2. {mode === 'replacement' ? copy('Người nhận PASS', 'Pass recipient') : copy('Ca và người đổi chéo', 'Exchange shift and counterpart')}</span>
              </legend>

              {mode === 'replacement' ? (
                <div className="space-y-2.5">
                  <div className="flex gap-2">
                    <Input
                      data-testid="swap-recipient-search"
                      aria-label={copy('Tìm nhân sự', 'Search staff')}
                      value={staffSearch}
                      onChange={event => setStaffSearch(event.target.value)}
                      placeholder={copy('Tìm theo tên nhân sự...', 'Search staff by name...')}
                      className="h-8 text-xs"
                    />
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground whitespace-nowrap cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={staffOnlyEligible}
                        onChange={e => setStaffOnlyEligible(e.target.checked)}
                        className="rounded border"
                      />
                      {copy('Chỉ đúng vai trò', 'Matching role only')}
                    </label>
                  </div>

                  {!directory && (
                    <div role="status" className="flex items-center gap-2 py-2 text-xs text-muted-foreground justify-center">
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      <span>{t('loading')}</span>
                    </div>
                  )}
                  {directory?.error && <p role="alert" className="text-xs text-red-600 font-medium">{directory.error}</p>}
                  {directory && !directory.error && staff.length === 0 && (
                    <div role="status" className="p-3 text-center rounded-md border border-dashed text-xs text-muted-foreground">
                      {copy('Không tìm thấy nhân sự phù hợp với vai trò này', 'No matching staff found for this role')}
                    </div>
                  )}

                  <div role="group" aria-label={copy('Chọn người nhận', 'Choose recipient')} className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                    {staff.map(item => {
                      const isSelf = item.id === owner
                      const hasRole = item.operational_roles?.includes(sourceRegistration.operational_role)
                      const why = isSelf
                        ? copy('Không thể chọn chính mình', 'Cannot choose yourself')
                        : !hasRole
                        ? copy(`Thiếu năng lực ${t(sourceRegistration.operational_role)}`, `Missing ${sourceRegistration.operational_role} role`)
                        : ''
                      const isSelected = replacementId === item.id

                      return (
                        <button
                          type="button"
                          key={item.id}
                          data-candidate-id={item.id}
                          disabled={Boolean(why)}
                          aria-pressed={isSelected}
                          onClick={() => setReplacementId(item.id)}
                          className={`w-full rounded-md border p-2 text-left text-xs transition-all focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 ${
                            isSelected
                              ? 'border-primary bg-primary/5 ring-1 ring-primary/40 font-medium'
                              : 'hover:bg-muted/50 border-border/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-foreground">{item.full_name}</span>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {item.operational_roles?.map(r => (
                                <Badge
                                  key={r}
                                  variant={r === sourceRegistration.operational_role ? 'default' : 'outline'}
                                  className="text-[10px] py-0 px-1.5 h-4 capitalize"
                                >
                                  {t(r)}
                                </Badge>
                              ))}
                              {why && <span className="text-[11px] text-destructive font-medium">({why})</span>}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>

                  {/* Schedule Conflict Status */}
                  {replacementId && replacementCheckStatus === 'PENDING' && (
                    <div role="status" className="flex items-center gap-2 py-1.5 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                      <span>{copy('Đang kiểm tra lịch nhân sự...', 'Checking schedule...')}</span>
                    </div>
                  )}
                  {replacementCheckStatus === 'CONFLICT' && conflict?.reason && (
                    <div role="alert" className="p-2.5 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive flex items-center gap-2 font-medium">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{conflict.reason}</span>
                    </div>
                  )}
                  {(replacementCheckStatus === 'UNKNOWN' || replacementCheckStatus === 'FAILED') && (
                    <div role="alert" className="p-2.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2 font-medium">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                        <span>{conflict?.error || copy('Chưa thể xác minh lịch ca; vui lòng thử lại hoặc liên hệ Quản lý/Leader để xác nhận trước khi gửi.', 'Schedule could not be verified; please retry or contact Manager/Leader to verify before submitting.')}</span>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[11px] shrink-0 bg-white"
                        onClick={() => setConflictSnapshot(null)}
                      >
                        <RotateCcw className="mr-1 h-3 w-3" />
                        {copy('Thử lại', 'Retry')}
                      </Button>
                    </div>
                  )}
                  {replacementCheckStatus === 'VERIFIED_CLEAR' && (
                    <div className="p-2 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-medium">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>{copy('Lịch trống - đủ điều kiện nhận ca', 'Schedule available - recipient is eligible')}</span>
                    </div>
                  )}
                  {replacementId && replacementCheckStatus === 'VERIFIED_CLEAR' && (
                    <p className="text-xs text-muted-foreground pt-0.5">
                      {copy('Điều kiện cuối cùng được kiểm tra lại khi gửi và khi duyệt.', 'Final eligibility is rechecked on submit and approval.')}
                    </p>
                  )}

                  {/* PASS Summary Card */}
                  {chosenStaff && sourceRegistration && (
                    <div data-testid="pass-summary-card" className="rounded-lg border p-3 bg-muted/20 space-y-2 mt-3">
                      <div className="flex items-center justify-between gap-2 border-b pb-1.5">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                          {copy('Tóm tắt phân công PASS', 'PASS Assignment Summary')}
                        </span>
                        <Badge variant="outline" className="text-[10px] uppercase font-mono">
                          {copy('Chỉ chuyển khung giờ này', 'Segment only')}
                        </Badge>
                      </div>
                      <div className="grid gap-2 text-xs sm:grid-cols-2">
                        <div>
                          <span className="text-muted-foreground block text-[11px]">{copy('Ca tổng', 'Parent Shift')}</span>
                          <span className="font-medium text-foreground">{selectedSource.title || 'Ca trực'} ({selectedSource.date})</span>
                          <span className="block text-[11px] text-muted-foreground">
                            {brands.find(b => b.id === selectedSource.brand_id)?.name ?? '—'} · {platforms.find(p => p.id === selectedSource.platform_id)?.name ?? '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[11px]">{copy('Khung giờ PASS & Vai trò', 'PASS Segment & Role')}</span>
                          {(() => {
                            const seg = sourceSegments.find(s => s.id === sourceRegistration.staffing_segment_id)
                            const segCode = formatSegmentCode(seg?.segment_index)
                            const segTime = formatSegmentTimeRange(seg?.start_at, seg?.end_at) || formatShiftTimeRange(selectedSource)
                            return (
                              <div className="space-y-0.5">
                                <span className="font-semibold text-primary font-mono">{segCode} · {segTime}</span>
                                <div className="text-[11px] text-muted-foreground">
                                  {copy('Vai trò:', 'Role:')} <Badge variant="secondary" className="text-[10px] capitalize py-0 px-1">{t(sourceRegistration.operational_role)}</Badge>
                                </div>
                              </div>
                            )
                          })()}
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[11px]">{copy('Người đang được phân công', 'Current Assignee')}</span>
                          <span className="font-medium">{currentUser?.full_name || owner}</span>
                          <span className="block text-[10px] text-muted-foreground font-mono truncate">ID: {sourceRegistration.id}</span>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[11px]">{copy('Người nhận thay', 'Recipient Staff')}</span>
                          <span className="font-medium text-foreground">{chosenStaff.full_name}</span>
                          <span className="block text-[10px] text-muted-foreground font-mono truncate">ID: {chosenStaff.id}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex gap-2">
                    <Input
                      data-testid="swap-target-shift-search"
                      aria-label={copy('Tìm ca đổi chéo', 'Search exchange shifts')}
                      value={targetSearchDraft}
                      onChange={event => setTargetSearchDraft(event.target.value)}
                      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); setTargetSearch(targetSearchDraft.trim()); setTargetPage(1); setTargetId(''); setCounterpartId(''); setExchangeConflictSnapshot(null) } }}
                      placeholder={copy('Tìm ca đổi chéo theo tên, studio...', 'Search exchange shift by title, studio...')}
                      className="h-8 text-xs"
                    />
                    <Button type="button" variant="outline" size="sm" className="h-8 text-xs px-3" onClick={() => { setTargetSearch(targetSearchDraft.trim()); setTargetPage(1); setTargetId(''); setCounterpartId(''); setExchangeConflictSnapshot(null) }}>
                      <Search className="h-3.5 w-3.5 mr-1" />
                      {t('search')}
                    </Button>
                  </div>

                  {!target && (
                    <div role="status" className="flex items-center gap-2 py-2 text-xs text-muted-foreground justify-center">
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                      <span>{t('loading')}</span>
                    </div>
                  )}
                  {target?.error && (
                    <div role="alert" className="p-2.5 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive flex items-center justify-between">
                      <span>{target.error}</span>
                      <Button type="button" size="sm" variant="outline" className="h-6 text-xs" onClick={() => setTargetRevision(n => n + 1)}>
                        {copy('Thử lại', 'Retry')}
                      </Button>
                    </div>
                  )}
                  {target && !target.error && targetRows.length === 0 && (
                    <div role="status" className="p-3 text-center rounded-md border border-dashed text-xs text-muted-foreground">
                      {copy('Không có ca đổi phù hợp trong hệ thống', 'No matching exchange shifts found')}
                    </div>
                  )}

                  <div role="group" aria-label={copy('Chọn ca đổi', 'Choose exchange shift')} className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                    {targetRows.map(shift => {
                      const isSelected = targetId === shift.id
                      return (
                        <button
                          type="button"
                          key={shift.id}
                          data-shift-id={shift.id}
                          aria-pressed={isSelected}
                          onClick={() => { setTargetId(shift.id); setCounterpartId(''); setExchangeConflictSnapshot(null) }}
                          className={`w-full rounded-md border p-2 text-left text-xs transition-all focus-visible:ring-2 focus-visible:ring-primary ${
                            isSelected
                              ? 'border-primary bg-primary/5 ring-1 ring-primary/40'
                              : 'hover:bg-muted/50 border-border/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="font-medium text-foreground">{shift.title || copy('Ca trực', 'Shift')}</span>
                            <div className="flex items-center gap-1.5">
                              <Badge variant="outline" className="text-[10px] py-0 px-1.5 h-4">
                                {brands.find(item => item.id === shift.brand_id)?.name ?? '—'}
                              </Badge>
                              <Badge variant="outline" className="text-[10px] py-0 px-1.5 h-4 text-muted-foreground">
                                {platforms.find(item => item.id === shift.platform_id)?.name ?? '—'}
                              </Badge>
                              {shift.crosses_midnight && (
                                <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-300 py-0 px-1 h-4">
                                  {copy('Qua đêm', 'Overnight')}
                                </Badge>
                              )}
                            </div>
                          </div>
                          <div className="text-[11px] text-muted-foreground pt-0.5">
                            {shift.date} · {formatShiftTimeRange(shift)} {shift.studio ? `· Studio ${shift.studio}` : ''}
                          </div>
                        </button>
                      )
                    })}
                  </div>

                  {target && target.total > pageSize && (
                    <div className="flex items-center justify-between text-xs pt-1">
                      <Button type="button" size="sm" variant="outline" disabled={target.page <= 1} onClick={() => { setTargetPage(target.page - 1); setTargetId(''); setCounterpartId('') }}>
                        {copy('Trước', 'Previous')}
                      </Button>
                      <span className="text-muted-foreground">{target.page}/{Math.ceil(target.total / pageSize)} · {target.total}</span>
                      <Button type="button" size="sm" variant="outline" disabled={target.page * pageSize >= target.total} onClick={() => { setTargetPage(target.page + 1); setTargetId(''); setCounterpartId('') }}>
                        {copy('Sau', 'Next')}
                      </Button>
                    </div>
                  )}

                  {selectedTarget && (
                    <div className="rounded-md border p-2.5 bg-muted/20 space-y-2 mt-2">
                      <label className="text-xs font-semibold text-foreground block">
                        {copy('Người đổi ca trên ca đích (cùng vai trò)', 'Counterpart on target shift (same role)')}
                      </label>
                      {!counterparts && (
                        <div role="status" className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                          <span>{copy('Đang kiểm tra nhân sự trên ca đích...', 'Checking counterparts on target shift...')}</span>
                        </div>
                      )}
                      {counterparts?.error && <p role="alert" className="text-xs text-red-600 font-medium">{counterparts.error}</p>}
                      {counterparts && !counterparts.error && counterparts.items.length === 0 && (
                        <p role="status" className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                          {copy(`Không có nhân sự nào được phân công vai trò ${t(sourceRegistration.operational_role)} trên ca này`,
                            `No counterpart assigned with role ${sourceRegistration.operational_role} on this shift`)}
                        </p>
                      )}
                      <div role="group" aria-label={copy('Chọn người đổi chéo', 'Choose counterpart')} className="space-y-1.5">
                        {counterparts?.items.map(item => {
                          const isSelected = counterpartId === item.registration_id
                          const counterpartSegCode = formatSegmentCode(item.segment_index)
                          const counterpartTime = formatSegmentTimeRange(item.effective_start_at, item.effective_end_at) || (selectedTarget ? formatShiftTimeRange(selectedTarget) : '')
                          return (
                            <button
                              type="button"
                              key={item.registration_id}
                              data-testid={`counterpart-option-${item.registration_id}`}
                              aria-pressed={isSelected}
                              onClick={() => setCounterpartId(item.registration_id)}
                              className={`w-full rounded-md border p-2 text-left text-xs transition-all focus-visible:ring-2 focus-visible:ring-primary ${
                                isSelected
                                  ? 'border-primary bg-primary/10 ring-1 ring-primary/40 font-medium'
                                  : 'hover:bg-muted/50 border-border/60'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1 flex-wrap">
                                <span className="font-medium text-foreground">{item.full_name}</span>
                                <div className="flex items-center gap-1.5">
                                  <Badge variant="outline" className="text-[10px] font-mono py-0 px-1.5 h-4">
                                    {counterpartSegCode}
                                  </Badge>
                                  <Badge variant="default" className="text-[10px] capitalize py-0 px-1.5 h-4">
                                    {t(item.operational_role || sourceRegistration.operational_role)}
                                  </Badge>
                                </div>
                              </div>
                              <div className="text-[11px] text-muted-foreground flex items-center justify-between gap-2 mt-1 font-mono">
                                <span className="flex items-center gap-1">
                                  <Clock className="h-3 w-3 shrink-0" />
                                  {counterpartTime}
                                </span>
                                <span className="text-[10px] text-muted-foreground/80 truncate">
                                  ID: {item.registration_id}
                                </span>
                              </div>
                            </button>
                          )
                        })}
                      </div>

                      {/* Before & After Exchange Preview Card */}
                      {counterpartId && (() => {
                        const candidate = counterparts?.items.find(i => i.registration_id === counterpartId)
                        if (!candidate) return null
                        const srcSeg = sourceSegments.find(s => s.id === sourceRegistration.staffing_segment_id)
                        const srcCode = formatSegmentCode(srcSeg?.segment_index)
                        const srcTime = formatSegmentTimeRange(srcSeg?.start_at, srcSeg?.end_at) || formatShiftTimeRange(selectedSource)
                        const tgtCode = formatSegmentCode(candidate.segment_index)
                        const tgtTime = formatSegmentTimeRange(candidate.effective_start_at, candidate.effective_end_at) || formatShiftTimeRange(selectedTarget)
                        const isSameShift = selectedSource.id === selectedTarget.id

                        return (
                          <div data-testid="swap-exchange-preview" className="rounded-lg border p-3 bg-muted/20 space-y-2 mt-3">
                            <div className="flex items-center justify-between gap-2 border-b pb-1.5">
                              <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                                <ArrowRightLeft className="h-3.5 w-3.5 text-primary" />
                                {copy('Xem trước kết quả đổi ca (Before & After)', 'Exchange Preview (Before & After)')}
                              </span>
                              {isSameShift && (
                                <Badge variant="secondary" className="text-[10px] bg-primary/10 text-primary border-primary/20">
                                  {copy('Đổi khung giờ trong cùng ca', 'Same-shift segment swap')}
                                </Badge>
                              )}
                            </div>
                            <div className="grid gap-3 text-xs sm:grid-cols-2">
                              <div className="space-y-1.5 rounded-md border p-2 bg-background/50">
                                <span className="text-[11px] font-semibold text-muted-foreground block uppercase tracking-wider">
                                  {copy('1. Trước khi đổi (Before)', '1. Before Exchange')}
                                </span>
                                <div className="text-[11px] space-y-1">
                                  <p>
                                    <strong className="text-foreground">{copy('Bạn:', 'You:')}</strong> {selectedSource.title} · <span className="font-mono text-primary font-medium">{srcCode} ({srcTime})</span>
                                  </p>
                                  <p>
                                    <strong className="text-foreground">{candidate.full_name}:</strong> {selectedTarget.title} · <span className="font-mono text-primary font-medium">{tgtCode} ({tgtTime})</span>
                                  </p>
                                </div>
                              </div>
                              <div className="space-y-1.5 rounded-md border border-primary/30 p-2 bg-primary/5">
                                <span className="text-[11px] font-semibold text-primary block uppercase tracking-wider">
                                  {copy('2. Sau khi duyệt (After Approval)', '2. After Approval')}
                                </span>
                                <div className="text-[11px] space-y-1">
                                  <p>
                                    <strong className="text-foreground">{copy('Bạn sẽ làm:', 'You will do:')}</strong> {selectedTarget.title} · <span className="font-mono text-primary font-semibold">{tgtCode} ({tgtTime})</span>
                                  </p>
                                  <p>
                                    <strong className="text-foreground">{candidate.full_name} {copy('sẽ làm:', 'will do:')}:</strong> {selectedSource.title} · <span className="font-mono text-primary font-semibold">{srcCode} ({srcTime})</span>
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>
                        )
                      })()}

                      {/* Two-sided conflict checking feedback */}
                      {counterpartId && exchangeCheckStatus === 'PENDING' && (
                        <div role="status" className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                          <span>{copy('Đang kiểm tra trùng lịch hai phía...', 'Checking two-sided schedule conflicts...')}</span>
                        </div>
                      )}
                      {exchangeCheckStatus === 'CONFLICT' && exchangeConflict?.reason && (
                        <div data-testid="swap-exchange-status-conflict" role="alert" className="p-2.5 rounded-md bg-destructive/10 border border-destructive/20 text-xs text-destructive flex items-center gap-2 font-medium">
                          <AlertCircle className="h-4 w-4 shrink-0" />
                          <span>{exchangeConflict.reason}</span>
                        </div>
                      )}
                      {(exchangeCheckStatus === 'UNKNOWN' || exchangeCheckStatus === 'FAILED') && (
                        <div data-testid="swap-exchange-status-failed" role="alert" className="p-2.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2 font-medium">
                          <div className="flex items-center gap-2">
                            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                            <span>{exchangeConflict?.error || copy('Chưa thể xác minh lịch ca; vui lòng thử lại hoặc liên hệ Quản lý/Leader để xác nhận trước khi gửi.', 'Schedule could not be verified; please retry or contact Manager/Leader to verify before submitting.')}</span>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 px-2 text-[11px] shrink-0 bg-white"
                            onClick={() => setExchangeConflictSnapshot(null)}
                          >
                            <RotateCcw className="mr-1 h-3 w-3" />
                            {copy('Thử lại', 'Retry')}
                          </Button>
                        </div>
                      )}
                      {exchangeCheckStatus === 'VERIFIED_CLEAR' && (
                        <div data-testid="swap-exchange-status-clear" className="p-2 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2 font-medium">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                          <span>{copy('Lịch hai bên hợp lệ - sẵn sàng gửi yêu cầu đổi chéo', 'Both schedules valid - ready for exchange')}</span>
                        </div>
                      )}
                      {counterpartId && exchangeCheckStatus === 'VERIFIED_CLEAR' && (
                        <p className="text-xs text-muted-foreground pt-0.5">
                          {copy('Điều kiện cuối cùng được kiểm tra lại khi gửi và khi duyệt.', 'Final eligibility is rechecked on submit and approval.')}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </fieldset>
          )}

          {/* STEP 3: LÝ DO */}
          <div className="space-y-1.5">
            <label htmlFor="swap-request-reason" className="block text-sm font-semibold text-foreground">
              3. {copy('Lý do yêu cầu', 'Reason for request')} <span className="text-destructive">*</span>
            </label>
            <Textarea
              id="swap-request-reason"
              className="mt-1 text-xs"
              value={reason}
              onChange={event => setReason(event.target.value)}
              placeholder={copy('Nhập lý do chi tiết (tối thiểu 10 ký tự)...', 'Enter a detailed reason (minimum 10 characters)...')}
              maxLength={500}
              rows={3}
              required
              minLength={10}
            />
            <div className="flex justify-between text-[11px] text-muted-foreground">
              <span>{copy('Tối thiểu 10 ký tự', 'Minimum 10 characters')}</span>
              <span>{reason.trim().length}/500</span>
            </div>
          </div>

          <DialogFooter className="gap-2 pt-2 border-t">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="submit"
              size="sm"
              data-testid="submit-swap-request"
              data-conflict-status={exchangeCheckStatus}
              disabled={busy || !sourceRegistration || !validCandidate || reason.trim().length < 10 || Boolean(timingValidation && !timingValidation.allowed)}
              className="font-medium"
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {copy('Gửi yêu cầu', 'Submit request')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
