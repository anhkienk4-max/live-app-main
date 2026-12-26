'use client'

import * as React from 'react'
import Link from 'next/link'
import { Bell, CalendarDays, Camera, Check, ChevronRight, Mail, ShieldCheck, Trash2, User as UserIcon, X, Settings } from 'lucide-react'
import { userService, shiftService } from '@/lib/services/dataService'
import { notificationService } from '@/lib/services/notificationService'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { useTranslation } from '@/lib/i18n'
import { useToast } from '@/components/ui/toast'
import { getAuthMode, isV40DemoPreviewMode } from '@/lib/auth/authMode'
import { V40ProfileScreen } from '@/components/v40/screens/V40ProfileScreen'
import { removeProfileAvatar, uploadProfileAvatar } from '@/lib/services/profileAvatarStorageService'
import { PwaInstallControl } from '@/components/pwa/PwaInstallControl'
import type { Shift } from '@/lib/types/database.types'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'

const acceptedAvatarTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])
const maxAvatarBytes = 5 * 1024 * 1024

function LegacyProfilePage() {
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
      <div className="account-page av5-page animate-pulse" data-testid="profile-loading-shell">
        <div className="av5-profile-hero" style={{ minHeight: 140 }} />
        <div className="av5-kpis">
          <div className="av5-stat" style={{ minHeight: 84 }} />
          <div className="av5-stat" style={{ minHeight: 84 }} />
          <div className="av5-stat" style={{ minHeight: 84 }} />
          <div className="av5-stat" style={{ minHeight: 84 }} />
        </div>
      </div>
    )
  }

  const canEdit = hasPermission(currentUser, 'profile.edit_own')
  const initials = currentUser.full_name.split(' ').filter(Boolean).map(part => part[0]).join('').slice(0, 2).toUpperCase() || 'AD'
  const displayedAvatar = avatarPreview || (!removeAvatar ? currentUser.avatar_url : undefined)
  const avatarDirty = Boolean(avatarFile || removeAvatar)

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

  const handleAvatarSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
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

  const profileTabs = [
    { id: 'overview', label: 'Tổng quan' },
    { id: 'personal', label: 'Thông tin cá nhân' },
    { id: 'jobs', label: 'Công việc' },
    { id: 'hours', label: 'Chấm công' },
    { id: 'ability', label: 'Năng lực' },
    { id: 'permissions', label: 'Tài khoản & quyền' },
    { id: 'preferences', label: 'Tùy chọn' },
  ]

  return (
    <div data-testid="profile-page">
      <div className="heading">
        <div>
          <h1>{t('profile')}</h1>
          <p id="subtitle">{t('accountDetails')}</p>
        </div>
        <div className="row">
          <Link href="/settings" className="btn small"><Settings aria-hidden="true" /> {t('settings')}</Link>
          <Link href="/calendar" className="btn small"><CalendarDays aria-hidden="true" /> Về Lịch</Link>
        </div>
      </div>

      <div className="account-page av5-page">
        <section className="av5-profile-hero">
          <div className="av5-id">
            {displayedAvatar ? (
              <img className="av5-avatar large" src={displayedAvatar} alt={currentUser.full_name} />
            ) : (
              <span className="av5-avatar large">{initials}</span>
            )}
            <div className="av5-id-text">
              <div className="av5-roleline">
                <span className="badge planned capitalize">{permRole}</span>
                <span className={`badge ${accountStatus === 'active' ? 'done' : 'short'}`}>{accountStatusLabel}</span>
              </div>
              <h2>{currentUser.full_name}</h2>
              <p>{currentUser.email} <span>·</span> {currentUser.department || 'Chưa có bộ phận'}</p>
              {currentUser.operational_roles && currentUser.operational_roles.length > 0 && (
                <div className="av5-hero-roles">
                  {currentUser.operational_roles.map(r => <span key={r}>{t(r)}</span>)}
                </div>
              )}
            </div>
          </div>

          <div className="av5-completion">
            <div>
              <span>Hoàn thiện hồ sơ</span>
              <strong>{completenessPct}%</strong>
            </div>
            <div className="av5-progress"><i style={{ width: `${completenessPct}%` }} /></div>
            <small>{doneCount}/{checks.length} mục · {missingLabels.length > 0 ? `Còn thiếu ${missingLabels.join(', ')}` : 'Đã bổ sung đủ'}</small>
          </div>

          <div className="av5-hero-action">
            <button type="button" className="btn primary" disabled={!canEdit} onClick={() => setActiveTab('personal')}>
              <UserIcon aria-hidden="true" /> Chỉnh sửa hồ sơ
            </button>
          </div>
        </section>

        <nav className="av5-profile-tabs" aria-label="Các mục hồ sơ">
          {profileTabs.map(tab => (
            <button
              key={tab.id}
              type="button"
              className={activeTab === tab.id ? 'active' : ''}
              aria-current={activeTab === tab.id ? 'page' : 'false'}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {activeTab === 'overview' && (
          <>
            <div className="av5-kpis">
              <Link href="/calendar?tab=mine" className="av5-stat blue">
                <div className="av5-stat-icon"><CalendarDays aria-hidden="true" /></div>
                <div className="av5-stat-text"><span>Ca được giao</span><strong>{myShifts.length}</strong><small>Từ hôm nay trở đi</small></div>
              </Link>
              <Link href="/calendar?tab=mine" className="av5-stat indigo">
                <div className="av5-stat-icon"><UserIcon aria-hidden="true" /></div>
                <div className="av5-stat-text"><span>Vai trò vận hành</span><strong>{currentUser.operational_roles?.length ?? 0}</strong><small>{permRole}</small></div>
              </Link>
              <Link href="/calendar?tab=attendance" className="av5-stat green">
                <div className="av5-stat-icon"><Check aria-hidden="true" /></div>
                <div className="av5-stat-text"><span>Trạng thái tài khoản</span><strong>{completenessPct}%</strong><small>{accountStatusLabel}</small></div>
              </Link>
              <Link href="/notifications" className="av5-stat amber">
                <div className="av5-stat-icon"><Bell aria-hidden="true" /></div>
                <div className="av5-stat-text"><span>Thông báo chưa đọc</span><strong>{unreadCount !== null ? unreadCount : '—'}</strong><small>Hộp thư tài khoản</small></div>
              </Link>
            </div>

            <div className="av5-profile-grid">
              <div className="av5-stack">
                <section className="panel av5-card">
                  <div className="av5-card-heading">
                    <h2>Thông tin cá nhân</h2>
                    <button type="button" className="btn small" disabled={!canEdit} onClick={() => setActiveTab('personal')}>
                      <UserIcon aria-hidden="true" /> Chỉnh sửa
                    </button>
                  </div>
                  <dl className="av5-facts">
                    <div><dt>Họ và tên</dt><dd>{currentUser.full_name}</dd></div>
                    <div><dt>Email đăng nhập</dt><dd>{currentUser.email}</dd></div>
                    <div><dt>Điện thoại</dt><dd>{currentUser.phone || <span className="av5-missing">Chưa bổ sung</span>}</dd></div>
                    <div><dt>Bộ phận</dt><dd>{currentUser.department || '—'}</dd></div>
                  </dl>
                  {missingLabels.length > 0 && (
                    <div className="av5-callout amber">
                      <span>Bổ sung {missingLabels.join(' và ')} để hoàn thiện hồ sơ.</span>
                      <button type="button" className="btn small ghost" onClick={() => setActiveTab('personal')}>Cập nhật</button>
                    </div>
                  )}
                </section>

                <section className="panel av5-card">
                  <div className="av5-card-heading">
                    <h2>Ca làm việc sắp tới</h2>
                    <Link href="/calendar?tab=mine" className="btn small ghost">Mở lịch của tôi</Link>
                  </div>
                  {myShifts.length > 0 ? myShifts.slice(0, 5).map(s => (
                    <Link key={s.id} href="/calendar?tab=mine" className="av5-shift-row">
                      <CalendarDays aria-hidden="true" />
                      <div>
                        <b>{s.title}</b>
                        <small>{s.date} · {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</small>
                      </div>
                      <span className="badge planned">{s.status}</span>
                      <ChevronRight aria-hidden="true" />
                    </Link>
                  )) : (
                    <div className="x-empty">Chưa có ca sắp tới trong lịch trình của bạn.</div>
                  )}
                </section>
              </div>

              <aside className="av5-stack">
                <section className="panel av5-card">
                  <div className="av5-card-heading">
                    <h2>Thông tin tài khoản</h2>
                    <button type="button" className="btn small ghost" onClick={() => setActiveTab('permissions')}>Xem quyền</button>
                  </div>
                  <dl className="av5-facts">
                    <div><dt>Trạng thái</dt><dd><span className={`badge ${accountStatus === 'active' ? 'done' : 'short'}`}>{accountStatusLabel}</span></dd></div>
                    <div><dt>Email</dt><dd>{currentUser.email_verified ? <span className="badge done">Đã xác minh</span> : <span className="badge short">Chưa xác minh</span>}</dd></div>
                    <div><dt>Đăng nhập</dt><dd>{authProviderLabel}</dd></div>
                    <div><dt>Ngày tham gia</dt><dd>{joinedDateLabel}</dd></div>
                    <div><dt>Vai trò</dt><dd className="capitalize">{permRole}</dd></div>
                  </dl>
                </section>

                <section className="panel av5-card">
                  <div className="av5-card-heading"><h2>Ứng dụng & thiết bị</h2></div>
                  <PwaInstallControl />
                </section>
              </aside>
            </div>
          </>
        )}

        {activeTab === 'personal' && (
          <form onSubmit={save} className="av5-profile-grid personal">
            <section className="panel av5-card">
              <div className="av5-card-heading"><h2>Thông tin cá nhân</h2></div>
              <div className="form-grid">
                <label className="field">
                  <span>{t('fullName')} *</span>
                  <input value={form.full_name} required disabled={!canEdit} onChange={e => setForm(c => ({ ...c, full_name: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{t('email')}</span>
                  <input value={currentUser.email} readOnly disabled />
                </label>
                <label className="field">
                  <span>{t('phone')}</span>
                  <input value={form.phone} disabled={!canEdit} onChange={e => setForm(c => ({ ...c, phone: e.target.value }))} />
                </label>
                <label className="field">
                  <span>{t('department')}</span>
                  <input value={form.department} disabled={!canEdit} onChange={e => setForm(c => ({ ...c, department: e.target.value }))} />
                </label>
              </div>
              <div className="av5-edit-footer">
                <button type="submit" className="btn primary" disabled={!canEdit || saving}>
                  {saving ? t('loading') : t('save')}
                </button>
              </div>
            </section>

            <section className="panel av5-card">
              <div className="av5-card-heading"><h2>{language === 'vi' ? 'Ảnh đại diện' : 'Avatar'}</h2></div>
              <div className="av5-photo-preview">
                {displayedAvatar ? (
                  <img className="av5-avatar edit" src={displayedAvatar} alt={currentUser.full_name} />
                ) : (
                  <span className="av5-avatar edit">{initials}</span>
                )}
                <b>{form.full_name || currentUser.full_name}</b>
                <small>{t('avatarRequirements')}</small>
              </div>
              <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-label={language === 'vi' ? 'Tải ảnh đại diện' : 'Upload avatar'} onChange={handleAvatarSelected} />
              <div className="av5-stack compact">
                <button type="button" className="btn" disabled={!canEdit || saving} onClick={() => fileInputRef.current?.click()}>
                  <Camera aria-hidden="true" /> {language === 'vi' ? 'Đổi ảnh đại diện' : 'Change avatar'}
                </button>
                {displayedAvatar && (
                  <button type="button" className="btn danger-button" disabled={!canEdit || saving} onClick={() => { revokePreview(); setAvatarPreview(null); setAvatarFile(null); setRemoveAvatar(true) }}>
                    <Trash2 aria-hidden="true" /> {language === 'vi' ? 'Xóa ảnh đại diện' : 'Remove avatar'}
                  </button>
                )}
                {avatarDirty && (
                  <button type="button" className="btn ghost" disabled={saving} onClick={cancelAvatarChange}>
                    <X aria-hidden="true" /> {t('cancel')}
                  </button>
                )}
              </div>
            </section>
          </form>
        )}

        {(activeTab === 'jobs' || activeTab === 'hours') && (
          <section className="panel av5-card">
            <div className="av5-card-heading">
              <h2>{activeTab === 'jobs' ? 'Ca làm việc được phân công' : 'Chấm công & Giờ làm'}</h2>
              <Link href={activeTab === 'jobs' ? '/calendar?tab=mine' : '/calendar?tab=attendance'} className="btn small ghost">Mở bảng đầy đủ →</Link>
            </div>
            {myShifts.length === 0 ? (
              <div className="x-empty">Chưa có ca sắp tới trong lịch trình của bạn.</div>
            ) : (
              myShifts.slice(0, 12).map(s => (
                <div key={s.id} className="av5-shift-row">
                  <CalendarDays aria-hidden="true" />
                  <div>
                    <b>{s.title}</b>
                    <small>{s.date} · {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</small>
                  </div>
                  <span className="badge planned">{s.status}</span>
                </div>
              ))
            )}
          </section>
        )}

        {activeTab === 'ability' && (
          <section className="panel av5-card">
            <div className="av5-card-heading"><h2>{t('profileOperationalRoles')}</h2></div>
            <div className="row" style={{ marginTop: 10 }}>
              {currentUser.operational_roles?.length ? currentUser.operational_roles.map(role => <span key={role} className="badge planned">{t(role)}</span>) : <span className="x-muted">—</span>}
            </div>
          </section>
        )}

        {activeTab === 'permissions' && (
          <section className="panel av5-card">
            <div className="av5-card-heading"><h2>{t('accountStatusLabel')}</h2></div>
            <dl className="av5-facts">
              <div><dt><ShieldCheck aria-hidden="true" /> Vai trò hệ thống</dt><dd className="capitalize">{permRole}</dd></div>
              <div><dt><ShieldCheck aria-hidden="true" /> {t('accountStatusLabel')}</dt><dd>{accountStatusLabel}</dd></div>
              <div><dt><CalendarDays aria-hidden="true" /> {t('memberSinceLabel')}</dt><dd>{joinedDateLabel}</dd></div>
              <div><dt><Mail aria-hidden="true" /> {t('emailVerificationLabel')}</dt><dd>{currentUser.email_verified ? t('emailVerifiedStatus') : t('emailNotVerifiedStatus')}</dd></div>
            </dl>
          </section>
        )}

        {activeTab === 'preferences' && (
          <div className="av5-profile-grid">
            <section className="panel av5-card">
              <div className="av5-card-heading"><h2>{t('profilePreferencesTitle')}</h2></div>
              <p className="x-muted" style={{ marginBottom: 12 }}>{t('profilePreferencesDescription')}</p>
              <div className="row">
                <Link href="/settings" className="btn primary"><Bell aria-hidden="true" /> {t('profileSettingsLink')}</Link>
                <Link href="/notifications" className="btn">{t('allNotifications')}</Link>
              </div>
            </section>
            <section className="panel av5-card">
              <div className="av5-card-heading"><h2>Ứng dụng & Thiết bị</h2></div>
              <PwaInstallControl />
            </section>
          </div>
        )}
      </div>
    </div>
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


export default function ProfilePage() {
  if (isV40DemoPreviewMode()) {
    return <V40ProfileScreen />
  }
  return <LegacyProfilePage />
}
