'use client'

import * as React from 'react'
import Link from 'next/link'
import { Bell, Briefcase, CalendarDays, Camera, Mail, Phone, ShieldCheck, Trash2, User as UserIcon, X, Settings } from 'lucide-react'
import { userService, shiftService } from '@/lib/services/dataService'
import { notificationService } from '@/lib/services/notificationService'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { useTranslation } from '@/lib/i18n'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import { getAuthMode } from '@/lib/auth/authMode'
import { removeProfileAvatar, uploadProfileAvatar } from '@/lib/services/profileAvatarStorageService'
import { PwaInstallControl } from '@/components/pwa/PwaInstallControl'
import { V40PageHeader, V40UnderlineTabs, V40KpiCard, V40Panel } from '@/components/ui/v40/V40Primitives'
import type { Shift } from '@/lib/types/database.types'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'

const acceptedAvatarTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])
const maxAvatarBytes = 5 * 1024 * 1024

export default function ProfilePage() {
  const { currentUser, loading, reload } = useCurrentUser()
  const { t, language } = useTranslation()
  const { toast } = useToast()
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const objectUrlRef = React.useRef<string | null>(null)
  const [activeTab, setActiveTab] = React.useState('overview')
  const [form, setForm] = React.useState({ full_name: '', phone: '', department: '' })
  const [avatarFile, setAvatarFile] = React.useState<File | null>(null)
  const [avatarPreview, setAvatarPreview] = React.useState<string | null>(null)
  const [removeAvatar, setRemoveAvatar] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [myShifts, setMyShifts] = React.useState<Shift[]>([])
  const [unreadCount, setUnreadCount] = React.useState<number | null>(null)

  const revokePreview = React.useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current)
      objectUrlRef.current = null
    }
  }, [])

  React.useEffect(() => () => revokePreview(), [revokePreview])
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (currentUser) {
        setForm({ full_name: currentUser.full_name, phone: currentUser.phone || '', department: currentUser.department || '' })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [currentUser])

  React.useEffect(() => {
    if (!currentUser) return
    const today = getCurrentBusinessDate()
    shiftService.getRegistrationPage('mine', { page: 1, pageSize: 20, filters: { from: today } })
      .then(res => setMyShifts(res.items))
      .catch(() => {})
    notificationService.getUnreadCount().then(setUnreadCount).catch(() => setUnreadCount(null))
  }, [currentUser])

  if (loading || !currentUser) {
    return (
      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 animate-pulse" data-testid="profile-loading-shell">
        <div className="flex items-center gap-4">
          <div className="h-16 w-16 rounded-full bg-slate-200" />
          <div className="space-y-2">
            <div className="h-6 w-40 rounded bg-slate-200" />
            <div className="h-4 w-60 rounded bg-slate-100" />
          </div>
        </div>
        <div className="h-72 rounded-lg border border-slate-200 bg-white p-6" />
      </div>
    )
  }

  const canEdit = hasPermission(currentUser, 'profile.edit_own')
  const initials = currentUser.full_name.split(' ').filter(Boolean).map(part => part[0]).join('').slice(0, 2).toUpperCase()
  const displayedAvatar = avatarPreview || (!removeAvatar ? currentUser.avatar_url : undefined)
  const avatarDirty = Boolean(avatarFile || removeAvatar)

  // Real profile completeness calculation
  const checks = [
    { label: t('fullName'), done: Boolean(form.full_name.trim()) },
    { label: t('email'), done: Boolean(currentUser.email) },
    { label: t('phone'), done: Boolean((form.phone || currentUser.phone || '').trim()) },
    { label: t('department'), done: Boolean((form.department || currentUser.department || '').trim()) },
    { label: 'Ảnh đại diện', done: Boolean(displayedAvatar) },
  ]
  const doneCount = checks.filter(c => c.done).length
  const completenessPct = Math.round((doneCount / checks.length) * 100)
  const missingLabels = checks.filter(c => !c.done).map(c => c.label)

  const cancelAvatarChange = () => {
    revokePreview()
    setAvatarPreview(null)
    setAvatarFile(null)
    setRemoveAvatar(false)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const selectAvatar = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!acceptedAvatarTypes.has(file.type)) {
      toast({ title: t('error'), description: t('avatarTypeError'), variant: 'destructive' })
      event.target.value = ''
      return
    }
    if (file.size > maxAvatarBytes) {
      toast({ title: t('error'), description: t('avatarSizeError'), variant: 'destructive' })
      event.target.value = ''
      return
    }
    revokePreview()
    const objectUrl = URL.createObjectURL(file)
    objectUrlRef.current = objectUrl
    setAvatarPreview(objectUrl)
    setAvatarFile(file)
    setRemoveAvatar(false)
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canEdit) {
      toast({ title: t('error'), description: t('permissionDenied'), variant: 'destructive' })
      return
    }
    if (!form.full_name.trim()) {
      toast({ title: t('error'), description: t('validationError'), variant: 'destructive' })
      return
    }
    setSaving(true)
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
          ...form,
          full_name: form.full_name.trim(),
          avatar_url: avatarUrl,
          avatar_storage_path: storagePath,
        })
      } catch (error) {
        if (uploadedStoragePath) {
          await removeProfileAvatar(uploadedStoragePath, currentUser.id).catch(() => undefined)
        }
        throw error
      }
      if (supabaseMode && previousStoragePath && previousStoragePath !== storagePath) {
        await removeProfileAvatar(previousStoragePath, currentUser.id).catch(() => undefined)
      }
      cancelAvatarChange()
      await reload()
      toast({ title: t('success'), description: avatarDirty ? t('avatarSaved') : t('profileSaved'), variant: 'success' })
    } catch {
      toast({ title: t('error'), description: t('profileSaveFailed'), variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const accountStatus = currentUser.account_status ?? currentUser.status
  const accountStatusLabel = accountStatus === 'pending_email_verification'
    ? (language === 'vi' ? 'Chờ xác minh email' : 'Pending email verification')
    : accountStatus === 'pending_approval'
      ? (language === 'vi' ? 'Chờ phê duyệt' : 'Pending approval')
      : accountStatus === 'rejected' ? t('rejected') : t(currentUser.status)
  const joinedDate = new Date(currentUser.join_date)
  const joinedDateLabel = Number.isNaN(joinedDate.getTime()) ? '—' : joinedDate.toLocaleDateString(language === 'vi' ? 'vi-VN' : 'en-US')
  const authProviderLabel = currentUser.auth_provider === 'google' ? 'Google' : 'Email'
  const permRole = resolveSystemPermission(currentUser)

  return (
    <div className="min-w-0 space-y-3 pb-8" data-testid="profile-page">
      <V40PageHeader
        title={t('profile')}
        subtitle={t('accountDetails')}
        actions={
          <>
            <Link href="/settings" className="inline-flex h-9 items-center gap-1.5 rounded-[7px] border border-[#d6e0ec] bg-white px-3 text-[12.5px] font-semibold text-[#0f172a] hover:border-[#93c5fd]">
              <Settings className="h-3.5 w-3.5" /> {t('settings')}
            </Link>
            <Link href="/calendar" className="inline-flex h-9 items-center gap-1.5 rounded-[7px] border border-[#d6e0ec] bg-white px-3 text-[12.5px] font-semibold text-[#0f172a] hover:border-[#93c5fd]">
              <CalendarDays className="h-3.5 w-3.5" /> Về Lịch
            </Link>
          </>
        }
        v26Ribbon={
          <>
            <div className="flex flex-wrap items-center gap-3 text-[12.5px]">
              <span className="rounded bg-[#eff6ff] px-2 py-0.5 text-[11px] font-bold text-[#1d4ed8]">V26</span>
              <Link href="/my-payslip" className="font-medium text-[#334155] hover:text-[#1d4ed8]">Tải & Thu nhập</Link>
              <Link href="/workforce" className="font-medium text-[#334155] hover:text-[#1d4ed8]">Năng lực & Hiệu suất</Link>
              <Link href="/calendar?tab=mine" className="font-medium text-[#334155] hover:text-[#1d4ed8]">Lịch trình của tôi</Link>
            </div>
            <span className="text-[12px] text-[#64748b] capitalize">{permRole}</span>
          </>
        }
      />

      {/* Navy V40 Profile Hero Banner */}
      <section className="rounded-[9px] bg-[#102a43] p-5 text-white border border-[#2a435a]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <Avatar className="h-16 w-16 border-2 border-white/25 bg-[#eaf1f9] text-[#102a43]">
              <AvatarImage src={displayedAvatar} />
              <AvatarFallback className="text-lg font-bold">{initials}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-white/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide">{permRole}</span>
                <span className="rounded bg-[#ecfdf5] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">{accountStatusLabel}</span>
              </div>
              <h2 className="truncate text-[20px] font-bold">{currentUser.full_name}</h2>
              <p className="truncate text-[12.5px] text-[#bacbdb]">
                {currentUser.email}{currentUser.department ? ` · ${currentUser.department}` : ''}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {currentUser.operational_roles?.map(r => (
                  <span key={r} className="rounded border border-white/20 bg-white/10 px-2 py-0.5 text-[11px] font-medium">{t(r)}</span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2 min-w-[230px]">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="text-[#dce8f3]">Hoàn thiện hồ sơ</span>
              <strong className="text-[16px] tnum">{completenessPct}%</strong>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
              <div className="h-full rounded-full bg-[#3b82f6]" style={{ width: `${completenessPct}%` }} />
            </div>
            <div className="text-[11px] text-[#bacbdb]">
              {doneCount}/{checks.length} mục {missingLabels.length ? `· Còn thiếu ${missingLabels.join(', ')}` : '· Đã bổ sung đủ'}
            </div>
          </div>

          <div>
            <Button type="button" onClick={() => setActiveTab('personal')} disabled={!canEdit} className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]">
              <UserIcon className="mr-1.5 h-4 w-4" /> Chỉnh sửa hồ sơ
            </Button>
          </div>
        </div>
      </section>

      <V40UnderlineTabs
        testIdPrefix="profile-tab"
        activeId={activeTab}
        onSelect={setActiveTab}
        tabs={[
          { id: 'overview', label: 'Tổng quan' },
          { id: 'personal', label: 'Thông tin cá nhân' },
          { id: 'jobs', label: 'Công việc', count: myShifts.length },
          { id: 'hours', label: 'Chấm công' },
          { id: 'ability', label: 'Năng lực' },
          { id: 'permissions', label: 'Tài khoản & quyền' },
          { id: 'preferences', label: 'Tùy chọn' },
        ]}
      />

      {activeTab === 'overview' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <V40KpiCard item={{ id: 'assigned', label: 'Ca sắp tới', value: myShifts.length, caption: 'Trong lịch trình của bạn', icon: <CalendarDays className="h-4 w-4" />, iconTone: 'blue', href: '/calendar?tab=mine' }} />
            <V40KpiCard item={{ id: 'roles', label: 'Vai trò vận hành', value: currentUser.operational_roles?.length ?? 0, caption: 'Phạm vi chuyên môn', icon: <ShieldCheck className="h-4 w-4" />, iconTone: 'purple' }} />
            <V40KpiCard item={{ id: 'unread', label: 'Thông báo chưa đọc', value: unreadCount !== null ? unreadCount : '—', caption: 'Hộp thư tài khoản', icon: <Bell className="h-4 w-4" />, iconTone: 'amber', href: '/notifications' }} />
            <V40KpiCard item={{ id: 'status', label: 'Xác thực email', value: currentUser.email_verified ? 'Đã xác minh' : 'Chưa', caption: authProviderLabel, icon: <Mail className="h-4 w-4" />, iconTone: 'green' }} />
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <V40Panel title={t('profileInformation')} rightSlot={<Button size="sm" variant="outline" onClick={() => setActiveTab('personal')}>Chỉnh sửa</Button>}>
              <dl className="divide-y divide-[#f1f5f9] text-[13px]">
                <div className="flex justify-between py-2"><dt className="text-[#64748b]">{t('fullName')}</dt><dd className="font-semibold">{currentUser.full_name}</dd></div>
                <div className="flex justify-between py-2"><dt className="text-[#64748b]">{t('email')}</dt><dd className="font-semibold">{currentUser.email}</dd></div>
                <div className="flex justify-between py-2"><dt className="text-[#64748b]">{t('phone')}</dt><dd className="font-semibold">{currentUser.phone || 'Chưa bổ sung'}</dd></div>
                <div className="flex justify-between py-2"><dt className="text-[#64748b]">{t('department')}</dt><dd className="font-semibold">{currentUser.department || 'Chưa bổ sung'}</dd></div>
              </dl>
            </V40Panel>

            <V40Panel title={t('accountStatusLabel')}>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <ProfileInfo icon={<ShieldCheck className="h-4 w-4" />} label={t('accountStatusLabel')} value={accountStatusLabel} />
                <ProfileInfo icon={<CalendarDays className="h-4 w-4" />} label={t('memberSinceLabel')} value={joinedDateLabel} />
                <ProfileInfo icon={<Mail className="h-4 w-4" />} label={t('emailVerificationLabel')} value={currentUser.email_verified ? t('emailVerifiedStatus') : t('emailNotVerifiedStatus')} />
                <ProfileInfo icon={<UserIcon className="h-4 w-4" />} label={t('authenticationProviderLabel')} value={authProviderLabel} />
              </div>
            </V40Panel>
          </div>
        </div>
      )}

      {activeTab === 'personal' && (
        <form onSubmit={save}>
          <div className="grid gap-4 lg:grid-cols-3">
            <V40Panel title="Ảnh đại diện">
              <div className="flex flex-col items-center gap-3">
                <Avatar className="h-24 w-24"><AvatarImage src={displayedAvatar} /><AvatarFallback>{initials}</AvatarFallback></Avatar>
                <input ref={fileInputRef} className="sr-only" type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={selectAvatar} />
                <Button className="w-full" type="button" variant="outline" disabled={!canEdit || saving} onClick={() => fileInputRef.current?.click()}><Camera className="mr-2 h-4 w-4" />{t('changeAvatar')}</Button>
                {(displayedAvatar || avatarDirty) && <Button className="w-full" type="button" variant="outline" disabled={!canEdit || saving} onClick={() => { revokePreview(); setAvatarPreview(null); setAvatarFile(null); setRemoveAvatar(true) }}><Trash2 className="mr-2 h-4 w-4" />{t('removeAvatar')}</Button>}
                {avatarDirty && <Button className="w-full" type="button" variant="ghost" disabled={saving} onClick={cancelAvatarChange}><X className="mr-2 h-4 w-4" />{t('cancelAvatarChange')}</Button>}
                <p className="text-center text-xs text-muted-foreground">{t('avatarRequirements')}</p>
              </div>
            </V40Panel>

            <V40Panel title={t('profileInformation')} subtitle={t('accountDetails')} className="lg:col-span-2">
              <div className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <Field required icon={<UserIcon className="h-4 w-4" />} label={t('fullName')} value={form.full_name} disabled={!canEdit} onChange={value => setForm(current => ({ ...current, full_name: value }))} />
                  <div><Field icon={<Mail className="h-4 w-4" />} label={t('email')} value={currentUser.email} disabled /><p className="mt-1 text-xs text-muted-foreground">{t('emailReadOnlyHelp')}</p></div>
                  <Field icon={<Phone className="h-4 w-4" />} label={t('phone')} value={form.phone} disabled={!canEdit} onChange={value => setForm(current => ({ ...current, phone: value }))} />
                  <Field icon={<Briefcase className="h-4 w-4" />} label={t('department')} value={form.department} disabled={!canEdit} onChange={value => setForm(current => ({ ...current, department: value }))} />
                </div>
                <div className="flex justify-end"><Button type="submit" disabled={!canEdit || saving}>{saving ? t('loading') : t('save')}</Button></div>
              </div>
            </V40Panel>
          </div>
        </form>
      )}

      {(activeTab === 'jobs' || activeTab === 'hours') && (
        <V40Panel title={activeTab === 'jobs' ? 'Ca làm việc được phân công' : 'Chấm công & Giờ làm'} rightSlot={<Link href={activeTab === 'jobs' ? '/calendar?tab=mine' : '/calendar?tab=attendance'} className="text-[12px] font-semibold text-[#2563eb] hover:underline">Mở bảng đầy đủ →</Link>}>
          {myShifts.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-[#64748b]">Chưa có ca sắp tới trong lịch trình của bạn.</p>
          ) : (
            <div className="divide-y divide-[#f1f5f9]">
              {myShifts.slice(0, 12).map(s => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px]">
                  <div>
                    <div className="font-semibold text-[#0f172a]">{s.title}</div>
                    <div className="text-[12px] text-[#64748b] tnum">{s.date} · {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</div>
                  </div>
                  <Badge variant="outline">{s.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </V40Panel>
      )}

      {activeTab === 'ability' && (
        <V40Panel title={t('profileOperationalRoles')}>
          <div className="flex flex-wrap gap-2">
            {currentUser.operational_roles?.length ? currentUser.operational_roles.map(role => <Badge key={role} variant="outline">{t(role)}</Badge>) : <span className="text-sm text-muted-foreground">—</span>}
          </div>
        </V40Panel>
      )}

      {activeTab === 'permissions' && (
        <V40Panel title={t('accountStatusLabel')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <ProfileInfo icon={<ShieldCheck className="h-4 w-4" />} label="Vai trò hệ thống" value={permRole} />
            <ProfileInfo icon={<ShieldCheck className="h-4 w-4" />} label={t('accountStatusLabel')} value={accountStatusLabel} />
            <ProfileInfo icon={<CalendarDays className="h-4 w-4" />} label={t('memberSinceLabel')} value={joinedDateLabel} />
            <ProfileInfo icon={<Mail className="h-4 w-4" />} label={t('emailVerificationLabel')} value={currentUser.email_verified ? t('emailVerifiedStatus') : t('emailNotVerifiedStatus')} />
          </div>
        </V40Panel>
      )}

      {activeTab === 'preferences' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <V40Panel title={t('profilePreferencesTitle')} subtitle={t('profilePreferencesDescription')}>
            <div className="space-y-3">
              <Link href="/settings" className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-[7px] bg-[#2563eb] px-4 text-sm font-medium text-white hover:bg-[#1d4ed8]"><Bell className="h-4 w-4" />{t('profileSettingsLink')}</Link>
              <Link href="/notifications" className="inline-flex min-h-10 w-full items-center justify-center rounded-[7px] border border-[#d6e0ec] bg-white px-4 text-sm font-medium hover:bg-slate-50">{t('allNotifications')}</Link>
            </div>
          </V40Panel>
          <V40Panel title="Ứng dụng & Thiết bị">
            <PwaInstallControl />
          </V40Panel>
        </div>
      )}
    </div>
  )
}

function ProfileInfo({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-[7px] border border-[#e2e8f0] bg-[#f8fafc] p-3">
      <p className="flex items-center gap-2 text-xs font-medium text-[#64748b]">{icon}{label}</p>
      <p className="mt-1.5 break-words text-sm font-semibold text-[#0f172a]">{value}</p>
    </div>
  )
}

function Field({ icon, label, value, onChange, disabled = false, required = false }: { icon: React.ReactNode; label: string; value: string; onChange?: (value: string) => void; disabled?: boolean; required?: boolean }) {
  return (
    <label className="space-y-1.5 text-sm font-medium block">
      <span className="flex items-center gap-2 text-[#334155]">{icon}{label}</span>
      <Input value={value} disabled={disabled} required={required} onChange={event => onChange?.(event.target.value)} />
    </label>
  )
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Avatar could not be read.'))
    reader.onerror = () => reject(reader.error || new Error('Avatar could not be read.'))
    reader.readAsDataURL(file)
  })
}
