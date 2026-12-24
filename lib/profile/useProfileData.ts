'use client'

import * as React from 'react'
import { useSearchParams } from 'next/navigation'
import { useToast } from '@/components/ui/toast'
import { useShellPreferences, type ShellDensity } from '@/components/layout/ShellPreferencesContext'
import { getAuthMode } from '@/lib/auth/authMode'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { useTranslation, type Language } from '@/lib/i18n'
import { hasPermission } from '@/lib/permissions'
import {
  DEFAULT_PROFILE_LOCAL_PREFS,
  isProfileTabId,
  resolvePrimaryWorkforceRole,
  validateAvatarFile,
  type ProfileAccountActivity,
  type ProfileCalendarView,
  type ProfileDateFormat,
  type ProfileLocalPrefs,
  type ProfilePeriod,
  type ProfileTabId,
} from '@/lib/profile/profileMetrics'
import { brandService, platformService, shiftService, swapRequestService, userService } from '@/lib/services/dataService'
import { notificationService } from '@/lib/services/notificationService'
import { removeProfileAvatar, uploadProfileAvatar } from '@/lib/services/profileAvatarStorageService'
import { readMySelfAttendance } from '@/lib/services/supabaseSelfAttendanceService'
import { workforceService, type WorkforceRole } from '@/lib/services/workforceService'
import { createClient } from '@/lib/supabase/client'
import type { Brand, OperationalRole, Platform, Shift, ShiftRegistration, SwapRequest } from '@/lib/types/database.types'
import type { SelfAttendanceEvent } from '@/lib/utils/selfAttendanceContract'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import type { WorkforcePerformanceSummary } from '@/lib/workforce/workforcePerformance'

export interface AuthSessionSummary {
  provider: string
  lastSignInAt: string | null
  emailConfirmedAt: string | null
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('AVATAR_READ_FAILED')))
    reader.onerror = () => reject(reader.error || new Error('AVATAR_READ_FAILED'))
    reader.readAsDataURL(file)
  })
}

function readStoredLocalPrefs(userId: string): ProfileLocalPrefs {
  try {
    const raw = window.localStorage.getItem(`ops.profile.prefs.v1.${userId}`)
    if (!raw) return DEFAULT_PROFILE_LOCAL_PREFS
    const parsed = JSON.parse(raw) as Partial<ProfileLocalPrefs>
    const dateFormat: ProfileDateFormat =
      parsed.dateFormat === 'MM/dd/yyyy' || parsed.dateFormat === 'yyyy-MM-dd' ? parsed.dateFormat : 'dd/MM/yyyy'
    const calendarView: ProfileCalendarView =
      parsed.calendarView === 'month' || parsed.calendarView === 'day' || parsed.calendarView === 'list' ? parsed.calendarView : 'week'
    const inAppNotices = typeof parsed.inAppNotices === 'boolean' ? parsed.inAppNotices : true
    const preferredRoles = Array.isArray(parsed.preferredRoles)
      ? parsed.preferredRoles.filter((r): r is OperationalRole => r === 'host' || r === 'support' || r === 'technical')
      : []
    return { dateFormat, calendarView, inAppNotices, preferredRoles }
  } catch {
    return DEFAULT_PROFILE_LOCAL_PREFS
  }
}

export function useProfileData() {
  const searchParams = useSearchParams()
  const { currentUser, loading: userLoading, reload: reloadUser } = useCurrentUser()
  const { capabilities, effectivePermissions, loading: capLoading, error: capError } = useWorkforceCapabilities()
  const { t, language, setLanguage } = useTranslation()
  const { density, setDensity } = useShellPreferences()
  const { toast } = useToast()

  const initialTabParam = searchParams.get('tab')
  const [tabOverride, setTabOverride] = React.useState<ProfileTabId | null>(null)
  const tabParam = searchParams.get('tab')
  const activeTab: ProfileTabId = tabOverride ?? (isProfileTabId(tabParam) ? tabParam : (isProfileTabId(initialTabParam) ? initialTabParam : 'overview'))
  const setActiveTab = setTabOverride

  // Edit profile form & avatar state
  const [form, setForm] = React.useState({ full_name: '', phone: '', department: '' })
  const [avatarFile, setAvatarFile] = React.useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = React.useState<string | null>(null)
  const [removeAvatar, setRemoveAvatar] = React.useState(false)
  const [avatarError, setAvatarError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [saveError, setSaveError] = React.useState<string | null>(null)
  const [savedAt, setSavedAt] = React.useState<string | null>(null)

  const objectUrlRef = React.useRef<string | null>(null)
  const revokePreview = React.useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current)
      objectUrlRef.current = null
    }
  }, [])
  React.useEffect(() => () => revokePreview(), [revokePreview])

  // Account activity (in-session actions log, strictly scoped per user)
  const [accountActivity, setAccountActivity] = React.useState<ProfileAccountActivity[]>([])
  const logActivity = React.useCallback((title: string, description: string) => {
    const stamp = new Date().toLocaleTimeString(language === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })
    setAccountActivity(prev => [{ id: `${Date.now()}-${prev.length}`, title, description, time: stamp }, ...prev].slice(0, 8))
  }, [language])

  // Sync form + prefs on identity change
  const [savedLocalPrefs, setSavedLocalPrefs] = React.useState<ProfileLocalPrefs>(DEFAULT_PROFILE_LOCAL_PREFS)
  const [prefsDraft, setPrefsDraft] = React.useState<{
    language: Language
    density: ShellDensity
    dateFormat: ProfileDateFormat
    calendarView: ProfileCalendarView
    inAppNotices: boolean
    preferredRoles: OperationalRole[]
  }>({
    language,
    density,
    ...DEFAULT_PROFILE_LOCAL_PREFS,
  })
  const [prefsSavedAt, setPrefsSavedAt] = React.useState<string | null>(null)

  const userId = currentUser?.id ?? null
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (currentUser) {
        setForm({
          full_name: currentUser.full_name || '',
          phone: currentUser.phone || '',
          department: currentUser.department || '',
        })
        const stored = readStoredLocalPrefs(currentUser.id)
        setSavedLocalPrefs(stored)
        setPrefsDraft({ language, density, ...stored })
      } else {
        setAccountActivity([])
      }
      setSaveError(null)
      setAvatarError(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [currentUser, language, density])

  // Period filter shared across Jobs / Hours tabs
  const [period, setPeriod] = React.useState<ProfilePeriod>('month')

  // Operational data: myShifts, myRegistrations, swaps, brands, platforms, unreadCount, attendance
  const [myShifts, setMyShifts] = React.useState<Shift[]>([])
  const [myRegistrations, setMyRegistrations] = React.useState<ShiftRegistration[]>([])
  const [shiftsLoading, setShiftsLoading] = React.useState(false)
  const [shiftsError, setShiftsError] = React.useState<string | null>(null)

  const [mySwaps, setMySwaps] = React.useState<SwapRequest[]>([])
  const [swapsLoading, setSwapsLoading] = React.useState(false)
  const [swapsError, setSwapsError] = React.useState<string | null>(null)

  const [brands, setBrands] = React.useState<Brand[]>([])
  const [platforms, setPlatforms] = React.useState<Platform[]>([])
  const [unreadCount, setUnreadCount] = React.useState<number | null>(null)

  const [attendanceByShift, setAttendanceByShift] = React.useState<Record<string, SelfAttendanceEvent[]>>({})
  const [attendanceLoading, setAttendanceLoading] = React.useState(false)
  const [attendanceError, setAttendanceError] = React.useState<string | null>(null)

  // Performance tab state (lazy read from /api/workforce/performance)
  const businessToday = React.useMemo(() => getCurrentBusinessDate(), [])
  const [perfPeriod, setPerfPeriod] = React.useState<string>(() => businessToday.slice(0, 7))
  const [perfRoleSelection, setPerfRole] = React.useState<WorkforceRole | null>(null)
  const perfRole: WorkforceRole = perfRoleSelection ?? (currentUser ? resolvePrimaryWorkforceRole(currentUser) : 'host')
  const [performance, setPerformance] = React.useState<WorkforcePerformanceSummary | null>(null)
  const [perfLoading, setPerfLoading] = React.useState(false)
  const [perfError, setPerfError] = React.useState<string | null>(null)

  // Auth session metadata (Supabase Auth read-only)
  const [authSession, setAuthSession] = React.useState<AuthSessionSummary | null>(null)

  const loadCoreData = React.useCallback((signal?: AbortSignal) => {
    if (!currentUser) return
    setShiftsLoading(true)
    setShiftsError(null)
    setSwapsLoading(true)
    setSwapsError(null)

    void shiftService.getRegistrationPage('mine', { page: 1, pageSize: 50 }, signal)
      .then(res => {
        if (!signal?.aborted) {
          setMyShifts(res.items)
          setMyRegistrations(res.registrations ?? [])
        }
      })
      .catch(err => {
        if (!signal?.aborted) setShiftsError(err instanceof Error ? err.message : 'SHIFT_READ_FAILED')
      })
      .finally(() => {
        if (!signal?.aborted) setShiftsLoading(false)
      })

    void swapRequestService.getPage({ page: 1, pageSize: 50, filters: { scope: 'mine' } }, signal)
      .then(res => {
        if (!signal?.aborted) setMySwaps(res.items)
      })
      .catch(err => {
        if (!signal?.aborted) setSwapsError(err instanceof Error ? err.message : 'SWAP_READ_FAILED')
      })
      .finally(() => {
        if (!signal?.aborted) setSwapsLoading(false)
      })

    void Promise.allSettled([brandService.getAll(), platformService.getAll()])
      .then(([bRes, pRes]) => {
        if (signal?.aborted) return
        if (bRes.status === 'fulfilled') setBrands(bRes.value)
        if (pRes.status === 'fulfilled') setPlatforms(pRes.value)
      })

    void notificationService.getUnreadCount()
      .then(count => { if (!signal?.aborted) setUnreadCount(count) })
      .catch(() => { if (!signal?.aborted) setUnreadCount(null) })

    if (getAuthMode() === 'supabase') {
      void createClient().auth.getUser()
        .then(({ data }) => {
          if (signal?.aborted || !data?.user) return
          setAuthSession({
            provider: String(data.user.app_metadata?.provider || currentUser.auth_provider || 'email'),
            lastSignInAt: data.user.last_sign_in_at ?? null,
            emailConfirmedAt: data.user.email_confirmed_at ?? null,
          })
        })
        .catch(() => {
          if (!signal?.aborted) setAuthSession(null)
        })
    } else {
      setAuthSession({
        provider: currentUser.auth_provider || 'email',
        lastSignInAt: null,
        emailConfirmedAt: currentUser.email_verified ? currentUser.join_date : null,
      })
    }
  }, [currentUser])

  React.useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    const frame = window.requestAnimationFrame(() => loadCoreData(controller.signal))
    return () => {
      window.cancelAnimationFrame(frame)
      controller.abort()
    }
  }, [userId, loadCoreData])

  // Load bounded self-attendance records for the user's shifts when enabled
  const selfAttendanceEnabled = process.env.NEXT_PUBLIC_FEATURE_SELF_ATTENDANCE !== 'false'
  React.useEffect(() => {
    let cancelled = false
    if (!currentUser || !myShifts.length || !selfAttendanceEnabled || getAuthMode() !== 'supabase') {
      const frame = window.requestAnimationFrame(() => {
        if (!cancelled) setAttendanceByShift({})
      })
      return () => {
        cancelled = true
        window.cancelAnimationFrame(frame)
      }
    }
    const candidates = myShifts
      .filter(s => s.status !== 'cancelled')
      .slice(0, 12)
    const frame = window.requestAnimationFrame(() => {
      if (cancelled) return
      setAttendanceLoading(true)
      setAttendanceError(null)
      void Promise.allSettled(
        candidates.map(async s => [s.id, await readMySelfAttendance(s.id, currentUser.id)] as const)
      )
        .then(settled => {
          if (cancelled) return
          const next: Record<string, SelfAttendanceEvent[]> = {}
          let failedCount = 0
          for (const item of settled) {
            if (item.status === 'fulfilled') next[item.value[0]] = item.value[1]
            else failedCount += 1
          }
          setAttendanceByShift(next)
          if (failedCount > 0 && failedCount === candidates.length) {
            setAttendanceError('ATTENDANCE_READ_UNAVAILABLE')
          }
        })
        .finally(() => {
          if (!cancelled) setAttendanceLoading(false)
        })
    })
    return () => {
      cancelled = true
      window.cancelAnimationFrame(frame)
    }
  }, [currentUser, myShifts, selfAttendanceEnabled])

  // Load server-authoritative performance summary when Performance tab is active
  const ownPerfAllowed = capabilities?.own_performance !== false && capabilities?.actual_staffing !== false
  const loadPerformance = React.useCallback((isCancelled?: () => boolean) => {
    if (!currentUser || activeTab !== 'performance') return
    if (capabilities && (!capabilities.own_performance || !capabilities.actual_staffing)) {
      setPerformance(null)
      setPerfError('WORKFORCE_FEATURE_DISABLED')
      return
    }
    setPerfLoading(true)
    setPerfError(null)
    void workforceService.getWorkforcePerformance({
      staffId: currentUser.id,
      role: perfRole,
      period: perfPeriod,
    })
      .then(res => {
        if (!isCancelled?.()) setPerformance(res.performance)
      })
      .catch(err => {
        if (!isCancelled?.()) {
          setPerformance(null)
          setPerfError(err instanceof Error ? err.message : 'WORKFORCE_PERFORMANCE_FAILED')
        }
      })
      .finally(() => {
        if (!isCancelled?.()) setPerfLoading(false)
      })
  }, [currentUser, activeTab, capabilities, perfRole, perfPeriod])

  React.useEffect(() => {
    let cancelled = false
    const frame = window.requestAnimationFrame(() => loadPerformance(() => cancelled))
    return () => {
      cancelled = true
      window.cancelAnimationFrame(frame)
    }
  }, [loadPerformance])

  // Dirty checks & avatar handlers
  const canEdit = currentUser ? hasPermission(currentUser, 'profile.edit_own') : false
  const avatarDirty = Boolean(avatarFile || removeAvatar)
  const formTextDirty = Boolean(
    currentUser && (
      form.full_name.trim() !== (currentUser.full_name || '').trim()
      || form.phone.trim() !== (currentUser.phone || '').trim()
      || form.department.trim() !== (currentUser.department || '').trim()
    )
  )
  const profileDirty = avatarDirty || formTextDirty
  const displayedAvatar = avatarPreview || (!removeAvatar ? currentUser?.avatar_url : undefined)

  const cancelAvatarChange = React.useCallback((inputRef?: React.RefObject<HTMLInputElement | null>) => {
    revokePreview()
    setAvatarPreview(null)
    setAvatarFile(null)
    setRemoveAvatar(false)
    setAvatarError(null)
    if (inputRef?.current) inputRef.current.value = ''
  }, [revokePreview])

  const resetAllProfileChanges = React.useCallback((inputRef?: React.RefObject<HTMLInputElement | null>) => {
    if (currentUser) {
      setForm({
        full_name: currentUser.full_name || '',
        phone: currentUser.phone || '',
        department: currentUser.department || '',
      })
    }
    cancelAvatarChange(inputRef)
    setSaveError(null)
  }, [currentUser, cancelAvatarChange])

  const handleAvatarSelected = React.useCallback((
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0]
    if (!file) return
    const check = validateAvatarFile(file)
    if (!check.ok) {
      const msg = check.reason === 'invalid_type' ? t('avatarTypeError') : t('avatarSizeError')
      setAvatarError(msg)
      toast({ title: t('error'), description: msg, variant: 'destructive' })
      event.target.value = ''
      return
    }
    setAvatarError(null)
    revokePreview()
    const objectUrl = URL.createObjectURL(file)
    objectUrlRef.current = objectUrl
    setAvatarPreview(objectUrl)
    setAvatarFile(file)
    setRemoveAvatar(false)
  }, [revokePreview, t, toast])

  const triggerRemoveAvatar = React.useCallback(() => {
    if (!canEdit || saving) return
    revokePreview()
    setAvatarPreview(null)
    setAvatarFile(null)
    setRemoveAvatar(true)
    setAvatarError(null)
  }, [canEdit, saving, revokePreview])

  const saveProfile = React.useCallback(async (
    event: React.FormEvent,
    inputRef?: React.RefObject<HTMLInputElement | null>,
  ) => {
    event.preventDefault()
    if (!currentUser) return
    if (!canEdit) {
      const msg = t('permissionDenied')
      setSaveError(msg)
      toast({ title: t('error'), description: msg, variant: 'destructive' })
      return
    }
    const trimmedName = form.full_name.trim()
    if (!trimmedName) {
      const msg = language === 'vi' ? 'Họ và tên là bắt buộc.' : 'Full name is required.'
      setSaveError(msg)
      toast({ title: t('error'), description: msg, variant: 'destructive' })
      return
    }
    setSaving(true)
    setSaveError(null)
    const supabaseMode = getAuthMode() === 'supabase'
    const previousStoragePath = currentUser.avatar_storage_path
    let uploadedStoragePath: string | undefined

    try {
      let avatarUrl = removeAvatar ? undefined : currentUser.avatar_url
      let storagePath = removeAvatar ? undefined : currentUser.avatar_storage_path
      if (avatarFile) {
        if (supabaseMode) {
          const uploaded = await uploadProfileAvatar(avatarFile, currentUser.id)
          avatarUrl = uploaded.avatarUrl
          storagePath = uploaded.storagePath
          uploadedStoragePath = uploaded.storagePath
        } else {
          avatarUrl = await fileToDataUrl(avatarFile)
          storagePath = `mock/profiles/${currentUser.id}/avatar/${avatarFile.name}`
        }
      }

      try {
        await userService.update(currentUser.id, {
          full_name: trimmedName,
          phone: form.phone.trim(),
          department: form.department.trim(),
          avatar_url: avatarUrl,
          avatar_storage_path: storagePath,
        })
      } catch (err) {
        if (uploadedStoragePath) {
          await removeProfileAvatar(uploadedStoragePath, currentUser.id).catch(() => undefined)
        }
        throw err
      }

      if (supabaseMode && previousStoragePath && previousStoragePath !== storagePath) {
        await removeProfileAvatar(previousStoragePath, currentUser.id).catch(() => undefined)
      }

      cancelAvatarChange(inputRef)
      await reloadUser()
      if (!supabaseMode) window.dispatchEvent(new CustomEvent('livestream-ops-current-user-change',{detail:currentUser.id}))
      const stamp = new Date().toLocaleTimeString(language === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })
      setSavedAt(stamp)
      logActivity(
        language === 'vi' ? 'Đã cập nhật hồ sơ' : 'Updated profile',
        avatarDirty
          ? (language === 'vi' ? 'Thông tin và ảnh đại diện' : 'Personal info & avatar')
          : (language === 'vi' ? 'Thông tin cá nhân' : 'Personal info'),
      )
      toast({ title: t('success'), description: avatarDirty ? t('avatarSaved') : t('profileSaved'), variant: 'success' })
    } catch (err) {
      const msg = err instanceof Error && err.message ? `${t('profileSaveFailed')} (${err.message})` : t('profileSaveFailed')
      setSaveError(msg)
      toast({ title: t('error'), description: t('profileSaveFailed'), variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }, [currentUser, canEdit, form, removeAvatar, avatarFile, avatarDirty, cancelAvatarChange, reloadUser, language, logActivity, t, toast])

  // Preferences actions
  const prefsDirty =
    prefsDraft.language !== language
    || prefsDraft.density !== density
    || prefsDraft.dateFormat !== savedLocalPrefs.dateFormat
    || prefsDraft.calendarView !== savedLocalPrefs.calendarView
    || prefsDraft.inAppNotices !== savedLocalPrefs.inAppNotices
    || JSON.stringify(prefsDraft.preferredRoles) !== JSON.stringify(savedLocalPrefs.preferredRoles)

  const savePreferences = React.useCallback((event: React.FormEvent) => {
    event.preventDefault()
    if (!currentUser) return
    setLanguage(prefsDraft.language)
    setDensity(prefsDraft.density)
    const nextLocal: ProfileLocalPrefs = {
      dateFormat: prefsDraft.dateFormat,
      calendarView: prefsDraft.calendarView,
      inAppNotices: prefsDraft.inAppNotices,
      preferredRoles: prefsDraft.preferredRoles,
    }
    try {
      window.localStorage.setItem(`ops.profile.prefs.v1.${currentUser.id}`, JSON.stringify(nextLocal))
    } catch {
      /* optional browser localStorage */
    }
    setSavedLocalPrefs(nextLocal)
    const stamp = new Date().toLocaleTimeString(prefsDraft.language === 'vi' ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' })
    setPrefsSavedAt(stamp)
    logActivity(
      prefsDraft.language === 'vi' ? 'Đã lưu tùy chọn cá nhân' : 'Saved personal preferences',
      `${prefsDraft.language.toUpperCase()} · ${prefsDraft.density}`,
    )
    toast({
      title: prefsDraft.language === 'vi' ? 'Thành công' : 'Success',
      description: prefsDraft.language === 'vi' ? 'Đã áp dụng tùy chọn giao diện & cục bộ.' : 'Preferences applied.',
      variant: 'success',
    })
  }, [currentUser, prefsDraft, setLanguage, setDensity, logActivity, toast])

  const resetPreferences = React.useCallback(() => {
    setPrefsDraft({ language, density, ...savedLocalPrefs })
    toast({
      title: language === 'vi' ? 'Đã khôi phục' : 'Reset',
      description: language === 'vi' ? 'Đã khôi phục tùy chọn đã lưu.' : 'Restored saved preferences.',
    })
  }, [language, density, savedLocalPrefs, toast])

  return {
    currentUser,
    userLoading,
    reloadUser,
    capabilities,
    effectivePermissions,
    capLoading,
    capError,
    language,
    density,
    t,
    activeTab,
    setActiveTab,
    period,
    setPeriod,
    businessToday,
    form,
    setForm,
    avatarFile,
    avatarPreview,
    removeAvatar,
    displayedAvatar,
    avatarDirty,
    avatarError,
    profileDirty,
    canEdit,
    saving,
    saveError,
    savedAt,
    handleAvatarSelected,
    triggerRemoveAvatar,
    cancelAvatarChange,
    resetAllProfileChanges,
    saveProfile,
    myShifts,
    myRegistrations,
    shiftsLoading,
    shiftsError,
    reloadShifts: () => loadCoreData(),
    mySwaps,
    swapsLoading,
    swapsError,
    brands,
    platforms,
    unreadCount,
    attendanceByShift,
    attendanceLoading,
    attendanceError,
    selfAttendanceEnabled,
    perfPeriod,
    setPerfPeriod,
    perfRole,
    setPerfRole,
    performance,
    perfLoading,
    perfError,
    ownPerfAllowed,
    reloadPerformance: loadPerformance,
    authSession,
    accountActivity,
    prefsDraft,
    setPrefsDraft,
    prefsDirty,
    prefsSavedAt,
    savePreferences,
    resetPreferences,
  }
}

export type ProfileController = ReturnType<typeof useProfileData>
