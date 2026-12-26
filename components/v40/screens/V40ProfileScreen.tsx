'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import type { V40CalendarView, V40Language, V40Shift } from '@/lib/v40-frontend/contracts'
import { useV40Mutation, useV40Query, useV40Shell, useV40Toast } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import { V40BrandInline, V40Empty, V40MainFrame, V40ShiftDetailModal, V40StatusBadge, V40XCard } from '../common/V40Primitives'
import { formatDateVn, formatTimeRangeVn } from '@/lib/v40-frontend/view-models/shiftViewModels'

type ProfileTab =
  | 'overview'
  | 'personal'
  | 'jobs'
  | 'hours'
  | 'ability'
  | 'performance'
  | 'permissions'
  | 'preferences'

const PROFILE_TABS: Array<{ key: ProfileTab; vi: string; en: string }> = [
  { key: 'overview', vi: 'Tổng quan', en: 'Overview' },
  { key: 'personal', vi: 'Thông tin cá nhân', en: 'Personal Info' },
  { key: 'jobs', vi: 'Công việc', en: 'Jobs' },
  { key: 'hours', vi: 'Chấm công', en: 'Attendance' },
  { key: 'ability', vi: 'Năng lực', en: 'Skills' },
  { key: 'performance', vi: 'Hiệu suất', en: 'Performance' },
  { key: 'permissions', vi: 'Tài khoản & quyền', en: 'Account & Permissions' },
  { key: 'preferences', vi: 'Tùy chọn', en: 'Preferences' },
]

const NOTIFICATION_CATEGORIES = [
  'Yêu cầu tài khoản',
  'Đăng ký ca',
  'Phân công ca',
  'Duyệt nhân sự',
  'Từ chối nhân sự',
  'Yêu cầu PASS/đổi ca',
  'Đã nhận PASS/đổi ca',
  'Từ chối PASS/đổi ca',
  'Duyệt PASS/đổi ca',
  'Gửi báo cáo',
  'Duyệt báo cáo',
  'Import hoàn tất',
  'Cảnh báo import',
  'Import thất bại',
  'Hệ thống',
]

function ProfilePersonalForm({
  initialName,
  email,
  initialPhone,
  initialDept,
  initialAvatar,
  initials,
  onSaved,
}: {
  initialName: string
  email: string
  initialPhone: string
  initialDept: string
  initialAvatar: string | null
  initials: string
  onSaved: (summary: string) => void
}) {
  const { t } = useV40Shell()
  const { showToast } = useV40Toast()
  const fileRef = React.useRef<HTMLInputElement>(null)
  const [displayName, setDisplayName] = React.useState(initialName)
  const [phone, setPhone] = React.useState(initialPhone)
  const [title, setTitle] = React.useState(initialDept)
  const [avatarDraft, setAvatarDraft] = React.useState<string | null>(null)
  const [removeAvatar, setRemoveAvatar] = React.useState(false)
  const [savedAt, setSavedAt] = React.useState<string | null>(null)

  const updateProfile = useV40Mutation((ds, input: { displayName: string; phone: string; title: string; avatarUrl: string | null }) =>
    ds.updateOwnProfile(input),
  )

  const currentAvatar = removeAvatar ? null : avatarDraft ?? initialAvatar
  const dirty =
    displayName !== initialName ||
    phone !== initialPhone ||
    title !== initialDept ||
    Boolean(avatarDraft) ||
    removeAvatar

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 5 * 1024 * 1024) {
      showToast(t('Chọn ảnh PNG, JPG hoặc WebP tối đa 5 MB.', 'Select PNG, JPG, or WebP up to 5 MB.'), 'error')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      setAvatarDraft(String(reader.result))
      setRemoveAvatar(false)
    }
    reader.readAsDataURL(f)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const res = await updateProfile.execute({
      displayName,
      phone,
      title,
      avatarUrl: currentAvatar,
    })
    if (res.ok) {
      setAvatarDraft(null)
      setRemoveAvatar(false)
      setSavedAt(new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }))
      showToast(t('Đã lưu hồ sơ mẫu.', 'Profile saved.'), 'success')
      onSaved(t('Thông tin cá nhân', 'Personal profile'))
    } else {
      showToast(res.error.message, 'error')
    }
  }

  return (
    <div className="av5-profile-grid personal">
      <section className="panel av5-card">
        <div className="av5-card-heading">
          <h2>{t('Thông tin cá nhân', 'Personal Information')}</h2>
        </div>
        <form id="profile-form" className="form-grid" onSubmit={e => void handleSubmit(e)}>
          <label className="field">
            {t('Họ và tên *', 'Full name *')}
            <input type="text" required maxLength={120} value={displayName} onChange={e => setDisplayName(e.target.value)} />
          </label>
          <label className="field">
            {t('Email đăng nhập', 'Login email')}
            <input type="email" readOnly value={email} />
          </label>
          <label className="field">
            {t('Số điện thoại', 'Phone number')}
            <input type="tel" maxLength={30} value={phone} onChange={e => setPhone(e.target.value)} />
          </label>
          <label className="field">
            {t('Bộ phận / Chức danh', 'Department / Title')}
            <input type="text" maxLength={120} value={title} onChange={e => setTitle(e.target.value)} />
          </label>
          <p className="hint full">
            {t('Email đăng nhập chỉ đọc. Để thay đổi email, liên hệ đơn vị quản trị tài khoản.', 'Login email is read-only.')}
          </p>
          {updateProfile.error && <p className="error full">{updateProfile.error}</p>}
          <div className="full av5-edit-footer">
            <span className="hint">
              {dirty
                ? t('Có thay đổi chưa lưu', 'Unsaved changes')
                : savedAt
                  ? `${t('Đã lưu', 'Saved')} · ${savedAt}`
                  : t('Chưa có thay đổi', 'No changes')}
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setDisplayName(initialName)
                setPhone(initialPhone)
                setTitle(initialDept)
                setAvatarDraft(null)
                setRemoveAvatar(false)
                showToast(t('Đã khôi phục thông tin đã lưu.', 'Restored saved profile.'))
              }}
            >
              {t('Hủy thay đổi', 'Reset')}
            </button>
            <button type="submit" className="btn primary" disabled={updateProfile.pending}>
              {t('Lưu thay đổi', 'Save changes')}
            </button>
          </div>
        </form>
      </section>

      <section className="panel av5-card">
        <div className="av5-card-heading">
          <h2>{t('Ảnh đại diện', 'Avatar')}</h2>
          {(avatarDraft || removeAvatar) && <span className="badge short">{t('Chưa lưu', 'Unsaved')}</span>}
        </div>
        <div className="av5-photo-preview">
          {currentAvatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="av5-avatar edit" src={currentAvatar} alt={displayName} />
          ) : (
            <span className="av5-avatar edit">{initials}</span>
          )}
          <b>{displayName || initialName}</b>
          <small>PNG, JPG, WebP · {t('tối đa 5 MB', 'max 5 MB')}</small>
        </div>
        <div className="av5-stack compact">
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            <V40HtmlIcon name="upload" /> {t('Đổi ảnh đại diện', 'Change avatar')}
          </button>
          {currentAvatar && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setAvatarDraft(null)
                setRemoveAvatar(true)
              }}
            >
              {t('Xóa ảnh đại diện', 'Remove avatar')}
            </button>
          )}
          {(avatarDraft || removeAvatar) && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setAvatarDraft(null)
                setRemoveAvatar(false)
              }}
            >
              {t('Hủy thay đổi ảnh', 'Cancel photo change')}
            </button>
          )}
          <input ref={fileRef} hidden type="file" accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp" onChange={handleFile} />
        </div>
        <p className="hint">{t('Ảnh xem trước chỉ được áp dụng khi lưu hồ sơ.', 'Avatar preview is applied when saving.')}</p>
      </section>
    </div>
  )
}

export function V40ProfileScreen() {
  const router = useRouter()
  const { session, role, language, unreadCount, setLanguage, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const [activeTab, setActiveTab] = React.useState<ProfileTab>('overview')
  const [v26Tab, setV26Tab] = React.useState<'' | 'load' | 'talent' | 'off'>('')
  const [pwaHelp, setPwaHelp] = React.useState(false)
  const [activity, setActivity] = React.useState<Array<{ title: string; desc: string; time: string }>>([])
  const [selectedShift, setSelectedShift] = React.useState<V40Shift | null>(null)
  const [enabledCats, setEnabledCats] = React.useState<string[]>(NOTIFICATION_CATEGORIES)
  const [prefLang, setPrefLang] = React.useState<V40Language>(language)
  const [prefView, setPrefView] = React.useState<V40CalendarView>('week')
  const [prefNotif, setPrefNotif] = React.useState(true)

  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts({}), [])
  const attendanceQuery = useV40Query(ds => ds.listAttendance(), [])
  const regsQuery = useV40Query(ds => ds.listRegistrations(), [])
  const reportsQuery = useV40Query(ds => ds.listReports(), [])
  const savePrefs = useV40Mutation((ds, patch: { language: V40Language; defaultCalendarView: V40CalendarView; notificationsEnabled: boolean }) =>
    ds.updateSettings(patch),
  )

  const ownShifts = React.useMemo(
    () => (shiftsQuery.data ?? []).filter(s => s.isMine || s.hasOwnAssignment),
    [shiftsQuery.data],
  )
  const doneShifts = ownShifts.filter(s => s.status === 'done')
  const upcomingShifts = ownShifts.filter(s => s.status === 'planned')
  const attendanceList = attendanceQuery.data ?? []
  const checkedOutCount = attendanceList.filter(a => a.status === 'out').length
  const exceptionCount = attendanceList.filter(a => a.status === 'exception').length
  const checkoutRatio = doneShifts.length ? Math.round((checkedOutCount / Math.max(doneShifts.length, checkedOutCount)) * 100) : 0

  const completenessFields = [
    { label: t('Họ và tên', 'Full name'), ok: Boolean(session.displayName.trim()) },
    { label: 'Email', ok: Boolean(session.email.trim()) },
    { label: t('Điện thoại', 'Phone'), ok: Boolean(session.phone.trim()) },
    { label: t('Bộ phận', 'Department'), ok: Boolean(session.department.trim()) },
    { label: t('Ảnh đại diện', 'Avatar'), ok: Boolean(session.avatarUrl) },
  ]
  const doneFieldsCount = completenessFields.filter(f => f.ok).length
  const pctComplete = Math.round((doneFieldsCount / completenessFields.length) * 100)
  const missingFieldLabels = completenessFields.filter(f => !f.ok).map(f => f.label)

  const logActivity = (title: string, desc: string) => {
    setActivity(prev => [
      { title, desc, time: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) },
      ...prev.slice(0, 14),
    ])
  }

  const permissionRows: Array<[string, boolean, string]> = [
    [t('Lịch cá nhân / ca đang mở', 'Personal / Open shifts'), true, t('Xem, đăng ký, rút đăng ký', 'View, apply, withdraw')],
    [t('Hồ sơ cá nhân', 'Personal profile'), true, t('Sửa thông tin và ảnh của chính mình', 'Edit own info & avatar')],
    [t('Chấm công', 'Attendance'), true, t('Ghi nhận của bản thân', 'Record own attendance')],
    [t('Báo cáo', 'Reports'), true, role === 'Member' ? t('Gửi báo cáo', 'Submit reports') : t('Gửi, duyệt và xuất báo cáo', 'Submit, review & export')],
    [t('Điều phối ca', 'Staffing'), canManage, t('Phê duyệt đăng ký, phân công, chỉnh ca', 'Approve, assign, edit')],
    [t('Import / xuất lịch', 'Import / export'), canManage, t('Theo phạm vi quản lý', 'Within managed scope')],
    [t('PASS / Đổi ca', 'Swaps / PASS'), true, role === 'Member' ? t('Gửi yêu cầu', 'Submit request') : t('Gửi yêu cầu, duyệt / xuất', 'Submit & approve')],
    [t('Quản trị nhân sự & quyền', 'Staff & permissions'), role === 'Admin', t('Quản lý tài khoản, phân quyền', 'Manage accounts & roles')],
    [t('Kiểm toán', 'Audit log'), role !== 'Member', role === 'Admin' ? t('Toàn hệ thống', 'System-wide') : t('Nhóm được giao', 'Managed team')],
  ]

  return (
    <V40MainFrame
      contentAriaLabel={t('Hồ sơ', 'Profile')}
      contentTestId="profile-page"
      heading={
        <>
          <div>
            <h1>{t('Hồ sơ', 'Profile')}</h1>
            <p id="subtitle">{t('Tài khoản cá nhân và phạm vi hoạt động', 'Personal account and operational scope')}</p>
          </div>
          <div className="row" id="heading-actions">
            <button type="button" className="btn" onClick={() => router.push('/settings')}>
              <V40HtmlIcon name="settings" /> {t('Cài đặt', 'Settings')}
            </button>
            <button type="button" className="btn" onClick={() => router.push('/calendar')}>
              <V40HtmlIcon name="calendar" /> {t('Về Lịch', 'Back to Calendar')}
            </button>
          </div>
        </>
      }
    >
      <div id="p-bar">
        <div className="p-nav">
          <span className="p-new">V26</span>
          {(
            [
              ['load', t('Tải & thu nhập', 'Load & pay'), 'activity'],
              ['talent', t('Năng lực & mục tiêu', 'Skills & goals'), 'users'],
              ['off', t('Lịch rảnh & nghỉ', 'Availability'), 'calendar'],
            ] as const
          ).map(([k, lbl, ic]) => (
            <button
              key={k}
              type="button"
              className={`btn small ${v26Tab === k ? 'p-current' : 'ghost'}`}
              onClick={() => setV26Tab(prev => (prev === k ? '' : k))}
            >
              <V40HtmlIcon name={ic} /> {lbl}
            </button>
          ))}
        </div>
        <div className="p-right">
          <button type="button" className="btn small ghost" onClick={() => window.dispatchEvent(new CustomEvent('v40:open-search'))}>
            <V40HtmlIcon name="search" /> Ctrl K
          </button>
          <button type="button" className="btn small" onClick={() => router.push('/settings')}>
            <V40HtmlIcon name="settings" /> {t('Tiện ích', 'Utilities')}
          </button>
        </div>
      </div>

      {v26Tab !== '' && (
        <div id="p-body">
          <div className="x-line">
            <span className="x-muted">ADA OPS · {role}</span>
            <button type="button" className="btn small ghost" onClick={() => setV26Tab('')}>
              <V40HtmlIcon name="close" /> {t('Thu gọn', 'Collapse')}
            </button>
          </div>
          {v26Tab === 'load' && (
            <V40XCard icon="activity" title={t('Tải công việc & thu nhập ước tính', 'Workload & estimated pay')}>
              <div className="x-stats">
                <div><span>{t('Ca được giao', 'Assigned')}</span><strong>{ownShifts.length}</strong></div>
                <div><span>{t('Đã hoàn thành', 'Completed')}</span><strong>{doneShifts.length}</strong></div>
                <div><span>{t('Tỉ lệ check-out', 'Check-out')}</span><strong>{checkoutRatio}%</strong></div>
                <div><span>{t('Sắp tới', 'Upcoming')}</span><strong>{upcomingShifts.length}</strong></div>
              </div>
            </V40XCard>
          )}
          {v26Tab === 'talent' && (
            <V40XCard icon="users" title={t('Năng lực & mục tiêu cá nhân', 'Skills & goals')}>
              <div className="x-stats">
                <div><span>{t('Vai trò', 'Roles')}</span><strong>{session.operationalRoles.length}</strong></div>
                <div><span>{t('Thương hiệu', 'Brands')}</span><strong>{session.scopedBrands.length}</strong></div>
                <div><span>{t('Hồ sơ hoàn thiện', 'Completion')}</span><strong>{pctComplete}%</strong></div>
              </div>
            </V40XCard>
          )}
          {v26Tab === 'off' && (
            <V40XCard icon="calendar" title={t('Lịch rảnh & ca sắp tới', 'Availability & upcoming')}>
              <p className="x-muted">{t('Dùng Lịch trình của tôi hoặc Đổi ca để cập nhật lịch rảnh.', 'Use My Schedule or Swaps to update availability.')}</p>
            </V40XCard>
          )}
        </div>
      )}

      <div className="account-page av5-page" data-testid="v40-profile-screen">

      <section className="av5-profile-hero">
        <div className="av5-id">
          {session.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="av5-avatar large" src={session.avatarUrl} alt={session.displayName} />
          ) : (
            <span className="av5-avatar large">{session.avatarInitials}</span>
          )}
          <div className="av5-id-text">
            <div className="av5-roleline">
              <span className="badge planned">{role}</span>
              <span className="badge done">{t('Đang hoạt động', 'Active')}</span>
            </div>
            <h2>{session.displayName}</h2>
            <p>
              {session.email} <span>·</span> {session.department || t('Chưa có bộ phận', 'No department')}
            </p>
            <div className="av5-hero-roles">
              {session.operationalRoles.map(r => (
                <span key={r}>{r === 'host' ? 'Host' : r === 'support' ? t('Hỗ trợ', 'Assistant') : t('Kỹ thuật', 'Technical')}</span>
              ))}
            </div>
          </div>
        </div>

        <div className="av5-completion">
          <div>
            <span>{t('Hoàn thiện hồ sơ', 'Profile completion')}</span>
            <strong>{pctComplete}%</strong>
          </div>
          <div className="av5-progress">
            <i style={{ width: `${pctComplete}%` }} />
          </div>
          <small>
            {doneFieldsCount}/{completenessFields.length} {t('mục', 'items')} ·{' '}
            {missingFieldLabels.length ? `${t('Còn thiếu', 'Missing')} ${missingFieldLabels.join(', ')}` : t('Đã bổ sung đủ', 'Complete')}
          </small>
        </div>

        <div className="av5-hero-action">
          <button type="button" className="btn primary" onClick={() => setActiveTab('personal')}>
            <V40HtmlIcon name="person" /> {t('Chỉnh sửa hồ sơ', 'Edit profile')}
          </button>
        </div>
      </section>

      <nav className="av5-profile-tabs" aria-label={t('Các mục hồ sơ', 'Profile sections')}>
        {PROFILE_TABS.map(tab => (
          <button
            key={tab.key}
            type="button"
            className={activeTab === tab.key ? 'active' : ''}
            aria-current={activeTab === tab.key ? 'page' : undefined}
            onClick={() => setActiveTab(tab.key)}
          >
            {language === 'en' ? tab.en : tab.vi}
          </button>
        ))}
      </nav>

      {activeTab === 'overview' && (
        <>
          <div className="av5-kpis">
            <button type="button" className="av5-stat blue" onClick={() => router.push('/calendar?tab=mine')}>
              <div className="av5-stat-icon"><V40HtmlIcon name="calendar" /></div>
              <div className="av5-stat-text">
                <span>{t('Ca được giao', 'Assigned shifts')}</span>
                <strong>{ownShifts.length}</strong>
                <small>{t('30 ngày đến 19/12', '30 days to Dec 19')}</small>
              </div>
            </button>
            <button type="button" className="av5-stat indigo" onClick={() => router.push('/calendar?tab=mine')}>
              <div className="av5-stat-icon"><V40HtmlIcon name="clock" /></div>
              <div className="av5-stat-text">
                <span>{t('Ca sắp tới', 'Upcoming')}</span>
                <strong>{upcomingShifts.length}</strong>
                <small>{t('Trong lịch mẫu', 'In demo schedule')}</small>
              </div>
            </button>
            <button type="button" className="av5-stat green" onClick={() => router.push('/calendar?tab=attendance')}>
              <div className="av5-stat-icon"><V40HtmlIcon name="check" /></div>
              <div className="av5-stat-text">
                <span>{t('Đã check-out', 'Checked out')}</span>
                <strong>{checkedOutCount}/{Math.max(doneShifts.length, checkedOutCount)}</strong>
                <small>{checkoutRatio}%</small>
              </div>
            </button>
            <button type="button" className="av5-stat amber" onClick={() => router.push('/notifications')}>
              <div className="av5-stat-icon"><V40HtmlIcon name="bell" /></div>
              <div className="av5-stat-text">
                <span>{t('Thông báo chưa đọc', 'Unread notices')}</span>
                <strong>{unreadCount}</strong>
                <small>{t('Hộp thư tài khoản mẫu', 'Account inbox')}</small>
              </div>
            </button>
          </div>

          <div className="av5-profile-grid">
            <div className="av5-stack">
              <section className="panel av5-card">
                <div className="av5-card-heading">
                  <h2>{t('Thông tin cá nhân', 'Personal Info')}</h2>
                  <button type="button" className="btn small" onClick={() => setActiveTab('personal')}>
                    <V40HtmlIcon name="person" /> {t('Chỉnh sửa', 'Edit')}
                  </button>
                </div>
                <dl className="av5-facts">
                  <div><dt>{t('Họ và tên', 'Full name')}</dt><dd>{session.displayName}</dd></div>
                  <div><dt>{t('Email đăng nhập', 'Email')}</dt><dd>{session.email}</dd></div>
                  <div><dt>{t('Điện thoại', 'Phone')}</dt><dd>{session.phone || <span className="av5-missing">{t('Chưa bổ sung', 'Not set')}</span>}</dd></div>
                  <div><dt>{t('Bộ phận', 'Department')}</dt><dd>{session.department || '—'}</dd></div>
                </dl>
                {missingFieldLabels.length > 0 && (
                  <div className="av5-callout amber">
                    <V40HtmlIcon name="alert" />
                    <span>{t('Bổ sung', 'Add')} {missingFieldLabels.join(', ')} {t('để hoàn thiện hồ sơ.', 'to complete your profile.')}</span>
                    <button type="button" className="btn small ghost" onClick={() => setActiveTab('personal')}>
                      {t('Cập nhật', 'Update')}
                    </button>
                  </div>
                )}
              </section>

              <section className="panel av5-card">
                <div className="av5-card-heading">
                  <h2>{t('Ca làm việc sắp tới', 'Upcoming shifts')}</h2>
                  <button type="button" className="btn small ghost" onClick={() => router.push('/calendar?tab=mine')}>
                    {t('Mở lịch của tôi', 'My schedule')}
                  </button>
                </div>
                {upcomingShifts.length ? (
                  upcomingShifts.slice(0, 3).map(s => (
                    <button key={s.id} type="button" className="av5-shift-row" onClick={() => setSelectedShift(s)}>
                      <V40BrandInline brandName={s.brandName} size="mini" />
                      <div>
                        <b>{s.title}</b>
                        <small>{formatDateVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute, language)}</small>
                      </div>
                      <V40StatusBadge status={s.status} language={language} />
                      <V40HtmlIcon name="right" />
                    </button>
                  ))
                ) : (
                  <V40Empty title={t('Chưa có ca sắp tới', 'No upcoming shifts')} />
                )}
              </section>
            </div>

            <aside className="av5-stack">
              <section className="panel av5-card">
                <div className="av5-card-heading">
                  <h2>{t('Thông tin tài khoản', 'Account Status')}</h2>
                  <button type="button" className="btn small ghost" onClick={() => setActiveTab('permissions')}>
                    {t('Xem quyền', 'Permissions')}
                  </button>
                </div>
                <dl className="av5-facts">
                  <div><dt>{t('Trạng thái', 'Status')}</dt><dd><span className="badge done">{t('Đang hoạt động', 'Active')}</span></dd></div>
                  <div><dt>Email</dt><dd><span className="badge done">{t('Đã xác minh', 'Verified')}</span></dd></div>
                  <div><dt>{t('Ngày tham gia', 'Joined')}</dt><dd>{formatDateVn(session.joinDate)}</dd></div>
                  <div><dt>{t('Phạm vi', 'Scope')}</dt><dd>{session.capabilities.scopeNote}</dd></div>
                </dl>
              </section>

              <section className="panel av5-card">
                <div className="av5-card-heading">
                  <h2>{t('Hoạt động tài khoản', 'Account Activity')}</h2>
                </div>
                {activity.length ? (
                  activity.slice(0, 4).map((a, idx) => (
                    <div key={`${a.title}-${idx}`} className="av5-activity-row">
                      <i />
                      <div>
                        <b>{a.title}</b>
                        <small>{a.desc} · {a.time}</small>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="av5-activity-row">
                    <i />
                    <div>
                      <b>{t('Chưa có thay đổi trong phiên', 'No changes in this session')}</b>
                      <small>{t('Hoạt động hồ sơ và tùy chọn sẽ hiện tại đây.', 'Profile updates appear here.')}</small>
                    </div>
                  </div>
                )}
              </section>

              <section className="panel av5-card">
                <div className="av5-card-heading">
                  <h2>{t('Đối soát chấm công · 30 ngày', 'Attendance Review · 30 days')}</h2>
                  <button type="button" className="btn small ghost" onClick={() => router.push('/calendar?tab=attendance')}>
                    {t('Mở chấm công', 'Open attendance')}
                  </button>
                </div>
                <dl className="av5-facts">
                  <div><dt>{t('Ca đã hoàn thành', 'Completed')}</dt><dd>{doneShifts.length}</dd></div>
                  <div><dt>{t('Đã check-out', 'Checked out')}</dt><dd>{checkedOutCount}</dd></div>
                  <div><dt>{t('Cần đối soát', 'Exceptions')}</dt><dd><span className={`badge ${exceptionCount ? 'short' : 'done'}`}>{exceptionCount}</span></dd></div>
                  <div><dt>{t('Tỷ lệ check-out', 'Rate')}</dt><dd>{checkoutRatio}%</dd></div>
                </dl>
              </section>

              <section className="panel av5-card">
                <div className="av5-card-heading">
                  <h2>{t('Ứng dụng & thiết bị', 'App & Device')}</h2>
                </div>
                <div className="av5-install">
                  <span className="av5-mini-icon"><V40HtmlIcon name="download" /></span>
                  <div>
                    <b>{t('Cài ADA OPS / Tạo lối tắt', 'Install ADA OPS')}</b>
                    <p className="hint">{t('Mở nhanh trên máy tính hoặc điện thoại.', 'Quick launch on desktop or mobile.')}</p>
                  </div>
                </div>
                <button type="button" className="btn outline" onClick={() => setPwaHelp(v => !v)}>
                  <V40HtmlIcon name="download" /> {pwaHelp ? t('Ẩn hướng dẫn', 'Hide guide') : t('Hướng dẫn cài đặt', 'Install guide')}
                </button>
                {pwaHelp && (
                  <div className="av5-pwa-help">
                    <p><b>iPhone/iPad:</b> Safari → Chia sẻ → Thêm vào màn hình chính.</p>
                    <p><b>Android:</b> Chrome → menu ⋮ → Cài đặt ứng dụng.</p>
                  </div>
                )}
              </section>
            </aside>
          </div>
        </>
      )}

      {activeTab === 'personal' && (
        <ProfilePersonalForm
          key={`${session.id}:${session.displayName}:${session.phone}:${session.department}:${session.avatarUrl ?? ''}`}
          initialName={session.displayName}
          email={session.email}
          initialPhone={session.phone}
          initialDept={session.department}
          initialAvatar={session.avatarUrl}
          initials={session.avatarInitials}
          onSaved={desc => logActivity(t('Đã cập nhật hồ sơ', 'Profile updated'), desc)}
        />
      )}

      {activeTab === 'jobs' && (
        <section className="panel av5-card">
          <div className="av5-card-heading">
            <h2>{t('Công việc & phân công của tôi', 'My Jobs & Assignments')}</h2>
            <div className="row inline">
              <button type="button" className="btn small" onClick={() => router.push('/calendar?tab=mine')}>
                {t('Mở Lịch của tôi', 'Open My Schedule')}
              </button>
              <button type="button" className="btn small" onClick={() => router.push('/swaps')}>
                {t('Đổi ca / PASS', 'Swaps / PASS')}
              </button>
            </div>
          </div>
          <div className="stack">
            {ownShifts.length === 0 ? (
              <V40Empty />
            ) : (
              ownShifts.slice(0, 12).map(s => (
                <button key={s.id} type="button" className="av5-shift-row" onClick={() => setSelectedShift(s)}>
                  <V40BrandInline brandName={s.brandName} size="mini" />
                  <div>
                    <b>{s.title}</b>
                    <small>{formatDateVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute, language)}</small>
                  </div>
                  <V40StatusBadge status={s.status} language={language} />
                </button>
              ))
            )}
          </div>
        </section>
      )}

      {activeTab === 'hours' && (
        <section className="panel av5-card">
          <div className="av5-card-heading">
            <h2>{t('Đối soát chấm công · 30 ngày', 'Attendance Review · 30 days')}</h2>
            <button type="button" className="btn small primary" onClick={() => router.push('/calendar?tab=attendance')}>
              {t('Mở màn Chấm công', 'Open Attendance')}
            </button>
          </div>
          <dl className="av5-facts">
            <div><dt>{t('Ca đã hoàn thành', 'Completed shifts')}</dt><dd>{doneShifts.length}</dd></div>
            <div><dt>{t('Đã check-out', 'Checked out')}</dt><dd>{checkedOutCount}</dd></div>
            <div><dt>{t('Cần đối soát', 'Exceptions')}</dt><dd><span className={`badge ${exceptionCount ? 'short' : 'done'}`}>{exceptionCount}</span></dd></div>
            <div><dt>{t('Tỷ lệ check-out', 'Check-out rate')}</dt><dd>{checkoutRatio}%</dd></div>
          </dl>
        </section>
      )}

      {activeTab === 'ability' && (
        <section className="panel av5-card">
          <div className="av5-card-heading">
            <h2>{t('Năng lực vận hành & Thương hiệu phụ trách', 'Operational Capabilities & Brands')}</h2>
          </div>
          <div className="stack">
            <div className="row wrap inline">
              <b>{t('Vai trò vận hành:', 'Operational roles:')}</b>
              {session.operationalRoles.map(r => (
                <span key={r} className="badge planned">
                  {r === 'host' ? 'Host' : r === 'support' ? t('Hỗ trợ', 'Assistant') : t('Kỹ thuật', 'Technical')}
                </span>
              ))}
            </div>
            <div className="row wrap inline">
              <b>{t('Thương hiệu trong phạm vi:', 'Scoped brands:')}</b>
              {session.scopedBrands.map(b => (
                <V40BrandInline key={b} brandName={b} size="mini" />
              ))}
            </div>
          </div>
        </section>
      )}

      {activeTab === 'performance' && (
        <section className="panel av5-card">
          <div className="av5-card-heading">
            <h2>{t('Hiệu suất cá nhân', 'Personal Performance')}</h2>
            <button type="button" className="btn small primary" onClick={() => router.push('/my-payslip')}>
              {t('Xem phiếu lương', 'View Payslip')}
            </button>
          </div>
          <dl className="av5-facts">
            <div><dt>{t('Tổng ca trong phạm vi', 'Scoped shifts')}</dt><dd>{ownShifts.length}</dd></div>
            <div><dt>{t('Ca đã hoàn tất', 'Completed shifts')}</dt><dd>{doneShifts.length}</dd></div>
            <div><dt>{t('Đơn đăng ký đã gửi', 'Registrations')}</dt><dd>{(regsQuery.data ?? []).length}</dd></div>
            <div><dt>{t('Báo cáo đã nộp', 'Submitted reports')}</dt><dd>{(reportsQuery.data ?? []).length}</dd></div>
          </dl>
        </section>
      )}

      {activeTab === 'permissions' && (
        <div className="av5-profile-grid">
          <section className="panel av5-card">
            <div className="av5-card-heading">
              <h2>{t('Quyền truy cập theo vai trò', 'Role Permissions')}</h2>
            </div>
            <div className="av5-permission-head">
              <span>{t('Vai trò hệ thống', 'System role')}</span>
              <span className="badge planned">{role}</span>
            </div>
            <div className="tablebox">
              <table className="data av5-permissions">
                <thead>
                  <tr>
                    <th>{t('Nhóm chức năng', 'Feature group')}</th>
                    <th>{t('Quyền', 'Access')}</th>
                    <th>{t('Phạm vi thao tác', 'Operational scope')}</th>
                  </tr>
                </thead>
                <tbody>
                  {permissionRows.map(([label, allowed, desc]) => (
                    <tr key={label}>
                      <td><b>{label}</b></td>
                      <td>
                        <span className={`badge ${allowed ? 'done' : ''}`}>
                          {allowed ? t('Có quyền', 'Allowed') : t('Không có quyền', 'Denied')}
                        </span>
                      </td>
                      <td>{allowed ? desc : t('Không áp dụng', 'N/A')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <aside className="av5-stack">
            <section className="panel av5-card">
              <div className="av5-card-heading">
                <h2>{t('Phạm vi dữ liệu', 'Data Scope')}</h2>
              </div>
              <p className="av5-scope">{session.capabilities.scopeNote}</p>
              <div className="row wrap inline">
                {session.scopedBrands.map(b => (
                  <span key={b} className="badge">{b}</span>
                ))}
              </div>
              <p className="hint">{t('Không chỉnh quyền hệ thống từ hồ sơ cá nhân.', 'System roles cannot be edited from personal profile.')}</p>
            </section>
          </aside>
        </div>
      )}

      {activeTab === 'preferences' && (
        <div className="av5-profile-grid">
          <div className="av5-stack">
            <section className="panel av5-card">
              <div className="av5-card-heading">
                <h2>{t('Cài đặt cá nhân', 'Personal Settings')}</h2>
              </div>
              <form
                className="form-grid"
                onSubmit={e => {
                  e.preventDefault()
                  void savePrefs
                    .execute({ language: prefLang, defaultCalendarView: prefView, notificationsEnabled: prefNotif })
                    .then(res => {
                      if (res.ok) {
                        void setLanguage(prefLang)
                        logActivity(t('Đã cập nhật tùy chọn', 'Preferences saved'), t('Cài đặt cá nhân', 'Personal settings'))
                        showToast(t('Đã lưu tùy chọn mẫu.', 'Preferences saved.'), 'success')
                      }
                    })
                }}
              >
                <label className="field">
                  {t('Ngôn ngữ', 'Language')}
                  <select value={prefLang} onChange={e => setPrefLang(e.target.value as V40Language)}>
                    <option value="vi">Tiếng Việt</option>
                    <option value="en">English</option>
                  </select>
                </label>
                <label className="field">
                  {t('Chế độ lịch mặc định', 'Default calendar view')}
                  <select value={prefView} onChange={e => setPrefView(e.target.value as V40CalendarView)}>
                    <option value="month">{t('Tháng', 'Month')}</option>
                    <option value="week">{t('Tuần', 'Week')}</option>
                    <option value="day">{t('Ngày', 'Day')}</option>
                    <option value="list">{t('Danh sách', 'List')}</option>
                  </select>
                </label>
                <label className="av5-switch full">
                  <span>
                    <b>{t('Thông báo', 'Notifications')}</b>
                    <small className="hint">{t('Nhận thông báo mới trong phiên mẫu', 'Receive live demo notices')}</small>
                  </span>
                  <input type="checkbox" checked={prefNotif} onChange={e => setPrefNotif(e.target.checked)} />
                </label>
                <div className="full av5-edit-footer">
                  <button type="submit" className="btn primary" disabled={savePrefs.pending}>
                    {t('Lưu tùy chọn', 'Save preferences')}
                  </button>
                </div>
              </form>
            </section>

            <section className="panel av5-card">
              <div className="av5-card-heading">
                <h2>{t('Loại thông báo nhận', 'Notification Categories')}</h2>
                <span className="badge planned">{enabledCats.length}/{NOTIFICATION_CATEGORIES.length}</span>
              </div>
              <div className="av5-check-chips">
                {NOTIFICATION_CATEGORIES.map(cat => (
                  <label key={cat}>
                    <input
                      type="checkbox"
                      checked={enabledCats.includes(cat)}
                      onChange={e =>
                        setEnabledCats(prev => (e.target.checked ? [...prev, cat] : prev.filter(x => x !== cat)))
                      }
                    />
                    {cat}
                  </label>
                ))}
              </div>
              <div className="av5-edit-footer" style={{ marginTop: 12 }}>
                <button type="button" className="btn" onClick={() => setEnabledCats(NOTIFICATION_CATEGORIES)}>
                  {t('Chọn tất cả', 'Select all')}
                </button>
                <button type="button" className="btn" onClick={() => setEnabledCats([])}>
                  {t('Bỏ chọn tất cả', 'Clear all')}
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    logActivity(t('Đã cập nhật loại thông báo', 'Categories saved'), `${enabledCats.length}/${NOTIFICATION_CATEGORIES.length}`)
                    showToast(t('Đã lưu loại thông báo mẫu.', 'Notification categories saved.'), 'success')
                  }}
                >
                  {t('Lưu loại thông báo', 'Save categories')}
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {selectedShift && <V40ShiftDetailModal shift={selectedShift} onClose={() => setSelectedShift(null)} />}
      </div>
    </V40MainFrame>
  )
}
