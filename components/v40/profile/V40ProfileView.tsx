'use client'

import * as React from 'react'
import Link from 'next/link'
import { PwaInstallControl } from '@/components/pwa/PwaInstallControl'
import {
  V40IconActivity,
  V40IconAlertTriangle,
  V40IconBell,
  V40IconCalendar,
  V40IconCheckCircle,
  V40IconChevronRight,
  V40IconClock,
  V40IconFolder,
  V40IconRefresh,
  V40IconShieldCheck,
  V40IconSliders,
  V40IconSwap,
  V40IconTag,
  V40IconUpload,
  V40IconUser,
  V40IconUsers,
} from '@/components/v40/V40Icons'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import {
  PROFILE_TAB_ORDER,
  buildBrandParticipation,
  buildMyRequestsSummary,
  buildPermissionMatrixRows,
  computeProfileCompleteness,
  computeShiftPlannedMinutes,
  filterShiftsForPeriod,
  formatDurationMinutes,
  resolveAccountScopeLabel,
  resolveProfileUserInitials,
  summarizeShiftAttendance,
  type ProfileCalendarView,
  type ProfileDateFormat,
  type ProfilePeriod,
  type ProfileTabId,
} from '@/lib/profile/profileMetrics'
import type { ProfileController } from '@/lib/profile/useProfileData'
import type { Language } from '@/lib/i18n'
import type { ShellDensity } from '@/components/layout/ShellPreferencesContext'
import type { OperationalRole } from '@/lib/types/database.types'
import type { WorkforceRole } from '@/lib/services/workforceService'

export function V40ProfileView({ ctrl }: { ctrl: ProfileController }) {
  const user = ctrl.currentUser!
  const vi = ctrl.language === 'vi'
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const [pwaHelpOpen, setPwaHelpOpen] = React.useState(false)

  const sysPerm = resolveSystemPermission(user)
  const permBadgeLabel = sysPerm === 'admin' ? 'Admin' : sysPerm === 'leader' ? 'Leader' : 'Member'
  const canOpenSettings = hasPermission(user, 'settings.admin') || hasPermission(user, 'settings.leader')
  const canOpenStorage = hasPermission(user, 'storage.upload') || hasPermission(user, 'storage.resource_manage')
  const canOpenWorkforce = Boolean(ctrl.capabilities?.team_performance || ctrl.capabilities?.payroll || sysPerm === 'admin' || sysPerm === 'leader')
  const canOpenPayslip = Boolean(ctrl.capabilities?.own_performance && hasPermission(user, 'payroll.view_own'))

  const accountStatus = user.account_status ?? user.status
  const accountStatusLabel = accountStatus === 'pending_email_verification'
    ? (vi ? 'Chờ xác minh email' : 'Pending email verification')
    : accountStatus === 'pending_approval'
      ? (vi ? 'Chờ phê duyệt' : 'Pending approval')
      : accountStatus === 'rejected'
        ? ctrl.t('rejected')
        : accountStatus === 'active'
          ? (vi ? 'Đang hoạt động' : 'Active')
          : (vi ? 'Ngừng hoạt động' : 'Inactive')

  const joinedDate = new Date(user.join_date)
  const joinedDateLabel = Number.isNaN(joinedDate.getTime())
    ? '—'
    : joinedDate.toLocaleDateString(vi ? 'vi-VN' : 'en-US')
  const authProviderLabel = (ctrl.authSession?.provider || user.auth_provider) === 'google' ? 'Google' : 'Email'
  const initials = resolveProfileUserInitials(user.full_name)
  const completeness = computeProfileCompleteness(user, ctrl.displayedAvatar, ctrl.form, ctrl.language)

  const periodShifts = React.useMemo(
    () => filterShiftsForPeriod(ctrl.myShifts, ctrl.period, ctrl.businessToday),
    [ctrl.myShifts, ctrl.period, ctrl.businessToday],
  )
  const upcomingShifts = React.useMemo(
    () => ctrl.myShifts
      .filter(s => s.status !== 'cancelled' && !s.deleted_at && !s.archived_at && s.date >= ctrl.businessToday && s.status !== 'completed')
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time)),
    [ctrl.myShifts, ctrl.businessToday],
  )
  const completedShifts = React.useMemo(
    () => ctrl.myShifts.filter(s => s.status === 'completed' && !s.deleted_at && !s.archived_at),
    [ctrl.myShifts],
  )

  const attendanceRollups = React.useMemo(
    () => periodShifts.map(s => summarizeShiftAttendance(s, ctrl.attendanceByShift[s.id] ?? [], user.id, ctrl.language, ctrl.myRegistrations)),
    [periodShifts, ctrl.attendanceByShift, user.id, ctrl.language, ctrl.myRegistrations],
  )
  const doneRollups = React.useMemo(
    () => completedShifts.map(s => summarizeShiftAttendance(s, ctrl.attendanceByShift[s.id] ?? [], user.id, ctrl.language, ctrl.myRegistrations)),
    [completedShifts, ctrl.attendanceByShift, user.id, ctrl.language, ctrl.myRegistrations],
  )
  const checkedOutDoneCount = doneRollups.filter(r => Boolean(r.checkOutAt)).length
  const missingDoneCount = Math.max(0, doneRollups.length - checkedOutDoneCount)
  const checkOutRatio = doneRollups.length > 0 ? Math.round((checkedOutDoneCount / doneRollups.length) * 100) : 0

  const plannedTotalMinutes = React.useMemo(
    () => periodShifts.reduce((acc, s) => acc + computeShiftPlannedMinutes(s, user.id, ctrl.myRegistrations), 0),
    [periodShifts, user.id, ctrl.myRegistrations],
  )
  const recordedShifts = attendanceRollups.filter(r => r.recordedMinutes !== null)
  const recordedTotalMinutes = recordedShifts.reduce((acc, r) => acc + (r.recordedMinutes ?? 0), 0)
  const totalPhotoEvents = attendanceRollups.reduce((acc, r) => acc + (r.photoVerified ? 1 : 0), 0)

  const brandParticipation = React.useMemo(
    () => buildBrandParticipation(ctrl.myShifts, ctrl.brands, ctrl.platforms),
    [ctrl.myShifts, ctrl.brands, ctrl.platforms],
  )
  const brandNameById = React.useMemo(
    () => new Map(ctrl.brands.map(b => [b.id, b.name])),
    [ctrl.brands],
  )
  const myRequests = React.useMemo(
    () => buildMyRequestsSummary(ctrl.myShifts, ctrl.myRegistrations, ctrl.mySwaps, user.id, ctrl.language),
    [ctrl.myShifts, ctrl.myRegistrations, ctrl.mySwaps, user.id, ctrl.language],
  )
  const permissionRows = React.useMemo(
    () => buildPermissionMatrixRows(user, ctrl.capabilities, ctrl.effectivePermissions, ctrl.language),
    [user, ctrl.capabilities, ctrl.effectivePermissions, ctrl.language],
  )

  const tabMeta: Record<ProfileTabId, string> = {
    overview: vi ? 'Tổng quan' : 'Overview',
    personal: vi ? 'Thông tin cá nhân' : 'Personal info',
    jobs: vi ? 'Công việc' : 'Work & Shifts',
    hours: vi ? 'Chấm công' : 'Attendance',
    ability: vi ? 'Năng lực' : 'Capabilities',
    performance: vi ? 'Hiệu suất' : 'Performance',
    permissions: vi ? 'Tài khoản & quyền' : 'Account & permissions',
    preferences: vi ? 'Tùy chọn' : 'Preferences',
  }

  const periodOptions: Array<{ id: ProfilePeriod; label: string }> = [
    { id: 'day', label: vi ? 'Hôm nay' : 'Today' },
    { id: 'week', label: vi ? 'Tuần' : 'Week' },
    { id: 'month', label: vi ? 'Tháng' : 'Month' },
    { id: 'all', label: vi ? 'Tất cả' : 'All' },
  ]

  const renderAccountStatusCard = () => (
    <section className="panel av5-card">
      <div className="av5-card-heading">
        <h2>{vi ? 'Thông tin tài khoản' : 'Account summary'}</h2>
        <button type="button" className="btn small ghost" onClick={() => ctrl.setActiveTab('permissions')}>
          {vi ? 'Xem quyền' : 'Permissions'}
        </button>
      </div>
      <dl className="av5-facts">
        <div>
          <dt>{vi ? 'Trạng thái' : 'Status'}</dt>
          <dd><span className={`badge ${accountStatus === 'active' ? 'done' : 'short'}`}>{accountStatusLabel}</span></dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>
            {user.email_verified
              ? <span className="badge done">{vi ? 'Đã xác minh' : 'Verified'}</span>
              : <span className="badge short">{vi ? 'Chưa xác minh' : 'Unverified'}</span>}
          </dd>
        </div>
        <div><dt>{vi ? 'Đăng nhập' : 'Sign-in'}</dt><dd>{authProviderLabel}</dd></div>
        <div><dt>{vi ? 'Ngày tham gia' : 'Joined'}</dt><dd>{joinedDateLabel}</dd></div>
        <div><dt>{vi ? 'Phạm vi' : 'Scope'}</dt><dd>{resolveAccountScopeLabel(user, ctrl.language)}</dd></div>
      </dl>
    </section>
  )

  const downloadIcon = (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4v12m-5-5 5 5 5-5M4 18v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
    </svg>
  )

  const renderPwaCard = () => (
    <section className="panel av5-card">
      <div className="av5-card-heading">
        <h2>{vi ? 'Ứng dụng & thiết bị' : 'App & device'}</h2>
      </div>
      <div className="av5-install">
        <span className="av5-mini-icon">{downloadIcon}</span>
        <div>
          <b>{vi ? 'Cài ADA OPS / Tạo lối tắt' : 'Install ADA OPS / Shortcut'}</b>
          <p className="hint">{vi ? 'Mở nhanh trên máy tính hoặc điện thoại.' : 'Quick launch on desktop or mobile.'}</p>
        </div>
      </div>
      <PwaInstallControl />
      <button
        type="button"
        className="btn outline"
        onClick={() => setPwaHelpOpen(prev => !prev)}
        style={{ width: '100%', marginTop: 8, justifyContent: 'center' }}
      >
        {downloadIcon} {pwaHelpOpen ? (vi ? 'Ẩn hướng dẫn' : 'Hide instructions') : (vi ? 'Hướng dẫn cài đặt' : 'Install guide')}
      </button>
      {pwaHelpOpen && (
        <div className="av5-pwa-help">
          <p><b>iPhone/iPad:</b> {vi ? 'Safari → Chia sẻ → Thêm vào màn hình chính.' : 'Safari → Share → Add to Home Screen.'}</p>
          <p><b>Android:</b> {vi ? 'Chrome → menu ⋮ → Cài đặt ứng dụng / Thêm vào màn hình chính.' : 'Chrome → menu ⋮ → Install app / Add to Home screen.'}</p>
          <p><b>{vi ? 'Máy tính:' : 'Desktop:'}</b> {vi ? 'Chọn biểu tượng cài đặt trên thanh địa chỉ trình duyệt nếu hỗ trợ.' : 'Use the browser address bar install icon when supported.'}</p>
        </div>
      )}
    </section>
  )

  const renderPeriodBar = () => (
    <div className="x-line">
      <div className="group" role="group" aria-label={vi ? 'Kỳ cá nhân' : 'Personal period'}>
        {periodOptions.map(opt => (
          <button
            key={opt.id}
            type="button"
            aria-pressed={ctrl.period === opt.id}
            onClick={() => ctrl.setPeriod(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <div className="x-actions">
        {ctrl.shiftsLoading && <span className="hint">{ctrl.t('loading')}</span>}
        <button type="button" className="btn small" onClick={() => ctrl.reloadShifts()} disabled={ctrl.shiftsLoading}>
          <V40IconRefresh /> {vi ? 'Làm mới' : 'Refresh'}
        </button>
        <Link href="/calendar?tab=mine" className="btn small ghost">
          <V40IconCalendar /> {vi ? 'Mở lịch' : 'Open calendar'}
        </Link>
      </div>
    </div>
  )

  return (
    <div data-testid="profile-page" data-v40-profile="true">
      <div className="heading">
        <div>
          <h1>{ctrl.t('profile')}</h1>
          <p id="subtitle">{vi ? 'Tài khoản cá nhân và phạm vi hoạt động' : 'Personal account and operational scope'}</p>
        </div>
        <div id="heading-actions" className="row">
          <button
            type="button"
            className="btn small"
            onClick={() => ctrl.setActiveTab('preferences')}
          >
            <V40IconSliders /> {vi ? 'Tùy chọn' : 'Preferences'}
          </button>
          {canOpenSettings && (
            <Link href="/settings" className="btn small">
              <V40IconShieldCheck /> {ctrl.t('settings')}
            </Link>
          )}
          <Link href="/calendar" className="btn small primary">
            <V40IconCalendar /> {vi ? 'Về Lịch' : 'Calendar'}
          </Link>
        </div>
      </div>

      <div className="account-page av5-page">
        {/* V40 Profile Hero */}
        <section className="av5-profile-hero" data-testid="profile-hero">
          <div className="av5-id">
            {ctrl.displayedAvatar ? (
              <img className="av5-avatar large" src={ctrl.displayedAvatar} alt={user.full_name} />
            ) : (
              <span className="av5-avatar large">{initials}</span>
            )}
            <div className="av5-id-text">
              <div className="av5-roleline">
                <span className="badge planned">{permBadgeLabel}</span>
                <span className={`badge ${accountStatus === 'active' ? 'done' : 'short'}`}>{accountStatusLabel}</span>
              </div>
              <h2>{user.full_name}</h2>
              <p>
                {user.email} <span>·</span> {user.department || (vi ? 'Chưa có bộ phận' : 'No department')}
              </p>
              {user.operational_roles && user.operational_roles.length > 0 && (
                <div className="av5-hero-roles">
                  {user.operational_roles.map(r => <span key={r}>{ctrl.t(r)}</span>)}
                </div>
              )}
            </div>
          </div>

          <div className="av5-completion">
            <div>
              <span>{vi ? 'Hoàn thiện hồ sơ' : 'Profile completeness'}</span>
              <strong>{completeness.percent}%</strong>
            </div>
            <div className="av5-progress"><i style={{ width: `${completeness.percent}%` }} /></div>
            <small>
              {completeness.doneCount}/{completeness.totalCount} {vi ? 'mục' : 'items'} ·{' '}
              {completeness.missingLabels.length > 0
                ? (vi ? `Còn thiếu ${completeness.missingLabels.join(', ')}` : `Missing ${completeness.missingLabels.join(', ')}`)
                : (vi ? 'Đã bổ sung đủ' : 'Complete')}
            </small>
          </div>

          <div className="av5-hero-action">
            <button
              type="button"
              className="btn primary"
              disabled={!ctrl.canEdit}
              onClick={() => ctrl.setActiveTab('personal')}
            >
              <V40IconUser /> {vi ? 'Chỉnh sửa hồ sơ' : 'Edit profile'}
            </button>
          </div>
        </section>

        {/* V40 8-Tab Navigation (exact order matching ADA_OPS_Enterprise_V40.html) */}
        <nav className="av5-profile-tabs" aria-label={vi ? 'Các mục hồ sơ' : 'Profile sections'} data-testid="profile-tabs-nav">
          {PROFILE_TAB_ORDER.map(tabId => (
            <button
              key={tabId}
              type="button"
              data-profile-tab={tabId}
              className={ctrl.activeTab === tabId ? 'active' : ''}
              aria-current={ctrl.activeTab === tabId ? 'page' : 'false'}
              onClick={() => ctrl.setActiveTab(tabId)}
            >
              {tabMeta[tabId]}
              {tabId === 'personal' && ctrl.profileDirty && (
                <i className="unread-dot" aria-label={vi ? 'Có thay đổi chưa lưu' : 'Unsaved changes'} />
              )}
            </button>
          ))}
        </nav>

        {/* Shared error feedback if core collections failed */}
        {ctrl.shiftsError && (
          <div className="notice warning v40-profile-alert" role="alert">
            <V40IconAlertTriangle />
            <span>
              {vi
                ? `Không tải được danh sách ca cá nhân (${ctrl.shiftsError}). `
                : `Unable to load your shifts (${ctrl.shiftsError}). `}
            </span>
            <button type="button" className="btn small" onClick={() => ctrl.reloadShifts()}>
              {vi ? 'Thử lại' : 'Retry'}
            </button>
          </div>
        )}

        {/* TAB 1: TỔNG QUAN */}
        {ctrl.activeTab === 'overview' && (
          <div data-testid="profile-tab-overview">
            <div className="av5-kpis">
              <Link href="/calendar?tab=mine" className="av5-stat blue">
                <div className="av5-stat-icon"><V40IconCalendar /></div>
                <div className="av5-stat-text">
                  <span>{vi ? 'Ca được giao' : 'Assigned shifts'}</span>
                  <strong>{ctrl.shiftsLoading ? '…' : ctrl.myShifts.length}</strong>
                  <small>{vi ? 'Theo phân công tài khoản' : 'Current scope'}</small>
                </div>
              </Link>
              <Link href="/calendar?tab=mine" className="av5-stat indigo">
                <div className="av5-stat-icon"><V40IconClock /></div>
                <div className="av5-stat-text">
                  <span>{vi ? 'Ca sắp tới' : 'Upcoming shifts'}</span>
                  <strong>{ctrl.shiftsLoading ? '…' : upcomingShifts.length}</strong>
                  <small>{vi ? 'Từ hôm nay trở đi' : 'From today onward'}</small>
                </div>
              </Link>
              <Link href="/calendar?tab=attendance" className="av5-stat green">
                <div className="av5-stat-icon"><V40IconCheckCircle /></div>
                <div className="av5-stat-text">
                  <span>{vi ? 'Đã check-out' : 'Checked out'}</span>
                  <strong>
                    {ctrl.selfAttendanceEnabled
                      ? `${checkedOutDoneCount}/${doneRollups.length}`
                      : '—'}
                  </strong>
                  <small>
                    {!ctrl.selfAttendanceEnabled
                      ? (vi ? 'Tính năng chấm công đang tắt' : 'Self-attendance disabled')
                      : doneRollups.length > 0
                        ? (vi ? `${checkOutRatio}% ca hoàn thành` : `${checkOutRatio}% completed shifts`)
                        : (vi ? 'Chưa có ca hoàn thành' : 'No completed shifts')}
                  </small>
                </div>
              </Link>
              <Link href="/notifications" className="av5-stat amber">
                <div className="av5-stat-icon"><V40IconBell /></div>
                <div className="av5-stat-text">
                  <span>{vi ? 'Thông báo chưa đọc' : 'Unread notices'}</span>
                  <strong>{ctrl.unreadCount !== null ? ctrl.unreadCount : '—'}</strong>
                  <small>{vi ? 'Hộp thư tài khoản' : 'Account inbox'}</small>
                </div>
              </Link>
            </div>

            <div className="av5-profile-grid">
              <div className="av5-stack">
                <section className="panel av5-card">
                  <div className="av5-card-heading">
                    <h2>{vi ? 'Thông tin cá nhân' : 'Personal information'}</h2>
                    <button
                      type="button"
                      className="btn small"
                      disabled={!ctrl.canEdit}
                      onClick={() => ctrl.setActiveTab('personal')}
                    >
                      <V40IconUser /> {vi ? 'Chỉnh sửa' : 'Edit'}
                    </button>
                  </div>
                  <dl className="av5-facts">
                    <div><dt>{vi ? 'Họ và tên' : 'Full name'}</dt><dd>{user.full_name}</dd></div>
                    <div><dt>{vi ? 'Email đăng nhập' : 'Login email'}</dt><dd>{user.email}</dd></div>
                    <div>
                      <dt>{vi ? 'Điện thoại' : 'Phone'}</dt>
                      <dd>{user.phone || <span className="av5-missing">{vi ? 'Chưa bổ sung' : 'Missing'}</span>}</dd>
                    </div>
                    <div><dt>{vi ? 'Bộ phận' : 'Department'}</dt><dd>{user.department || '—'}</dd></div>
                  </dl>
                  {completeness.missingLabels.length > 0 && (
                    <div className="av5-callout amber">
                      <V40IconAlertTriangle />
                      <span>
                        {vi
                          ? `Bổ sung ${completeness.missingLabels.join(' và ')} để hoàn thiện hồ sơ.`
                          : `Complete ${completeness.missingLabels.join(' and ')} to finish your profile.`}
                      </span>
                      <button type="button" className="btn small ghost" onClick={() => ctrl.setActiveTab('personal')}>
                        {vi ? 'Cập nhật' : 'Update'}
                      </button>
                    </div>
                  )}
                </section>

                <section className="panel av5-card">
                  <div className="av5-card-heading">
                    <h2>{vi ? 'Ca làm việc sắp tới' : 'Upcoming shifts'}</h2>
                    <Link href="/calendar?tab=mine" className="btn small ghost">
                      {vi ? 'Mở lịch của tôi' : 'Open my calendar'}
                    </Link>
                  </div>
                  {ctrl.shiftsLoading ? (
                    <div className="x-empty">{ctrl.t('loading')}</div>
                  ) : upcomingShifts.length > 0 ? (
                    upcomingShifts.slice(0, 5).map(s => (
                      <Link key={s.id} href={`/calendar?tab=mine&shift_id=${encodeURIComponent(s.id)}`} className="av5-shift-row">
                        <span className="badge">{brandNameById.get(s.brand_id) || s.brand_id}</span>
                        <div>
                          <b>{s.title}</b>
                          <small>{s.date} · {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</small>
                        </div>
                        <span className="badge planned">{s.status}</span>
                        <V40IconChevronRight />
                      </Link>
                    ))
                  ) : (
                    <div className="x-empty">
                      <V40IconCalendar />
                      <span>{vi ? 'Chưa có ca sắp tới. Xem các ca đang mở để đăng ký.' : 'No upcoming shifts yet.'}</span>
                    </div>
                  )}
                </section>
              </div>

              <aside className="av5-stack">
                {renderAccountStatusCard()}

                <section className="panel av5-card">
                  <div className="av5-card-heading">
                    <h2>{vi ? 'Hoạt động tài khoản' : 'Account activity'}</h2>
                  </div>
                  {ctrl.accountActivity.length > 0 ? (
                    ctrl.accountActivity.slice(0, 4).map(item => (
                      <div key={item.id} className="av5-activity-row">
                        <i />
                        <div>
                          <b>{item.title}</b>
                          <small>{item.description} · {item.time}</small>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="av5-activity-row">
                      <i />
                      <div>
                        <b>{vi ? 'Chưa có thay đổi trong phiên' : 'No edits in this session'}</b>
                        <small>{vi ? 'Hoạt động cập nhật hồ sơ và tùy chọn sẽ hiện tại đây.' : 'Profile & preference changes appear here.'}</small>
                      </div>
                    </div>
                  )}
                </section>

                <section className="panel av5-card">
                  <div className="av5-card-heading">
                    <h2>{vi ? 'Đối soát chấm công · Đã xong' : 'Attendance · Completed'}</h2>
                    <Link href="/calendar?tab=attendance" className="btn small ghost">
                      {vi ? 'Mở chấm công' : 'Open'}
                    </Link>
                  </div>
                  <dl className="av5-facts">
                    <div><dt>{vi ? 'Ca đã hoàn thành' : 'Completed shifts'}</dt><dd>{doneRollups.length}</dd></div>
                    <div><dt>{vi ? 'Đã check-out' : 'Checked out'}</dt><dd>{checkedOutDoneCount}</dd></div>
                    <div>
                      <dt>{vi ? 'Thiếu chấm công' : 'Missing checkout'}</dt>
                      <dd>
                        <span className={`badge ${missingDoneCount > 0 ? 'short' : 'done'}`}>
                          {missingDoneCount} {vi ? 'ca' : 'shifts'}
                        </span>
                      </dd>
                    </div>
                    <div><dt>{vi ? 'Tỷ lệ check-out' : 'Check-out rate'}</dt><dd>{doneRollups.length > 0 ? `${checkOutRatio}%` : '—'}</dd></div>
                  </dl>
                  {doneRollups.length > 0 && (
                    <div className="av5-progress light"><i style={{ width: `${checkOutRatio}%` }} /></div>
                  )}
                </section>

                {renderPwaCard()}
              </aside>
            </div>
          </div>
        )}

        {/* TAB 2: THÔNG TIN CÁ NHÂN */}
        {ctrl.activeTab === 'personal' && (
          <div className="av5-profile-grid personal" data-testid="profile-tab-personal">
            <section className="panel av5-card">
              <div className="av5-card-heading">
                <h2>{vi ? 'Thông tin cá nhân' : 'Personal information'}</h2>
                {!ctrl.canEdit && <span className="badge short">{vi ? 'Chỉ đọc' : 'Read-only'}</span>}
              </div>

              {!ctrl.canEdit && (
                <div className="av5-callout amber" role="status">
                  <V40IconAlertTriangle />
                  <span>{vi ? 'Tài khoản hiện không có quyền chỉnh sửa hồ sơ cá nhân.' : 'Your account does not have permission to edit own profile.'}</span>
                </div>
              )}

              {ctrl.saveError && (
                <div className="notice warning v40-profile-alert" role="alert" data-testid="profile-save-error">
                  <V40IconAlertTriangle />
                  <span>{ctrl.saveError}</span>
                </div>
              )}

              <form
                id="profile-form"
                className="form-grid"
                onSubmit={e => ctrl.saveProfile(e, fileInputRef)}
                noValidate
              >
                <div className="field">
                  <label htmlFor="profile-full-name">{vi ? 'Họ và tên *' : 'Full name *'}</label>
                  <input
                    id="profile-full-name"
                    name="name"
                    type="text"
                    required
                    maxLength={120}
                    disabled={!ctrl.canEdit || ctrl.saving}
                    value={ctrl.form.full_name}
                    onChange={e => ctrl.setForm(prev => ({ ...prev, full_name: e.target.value }))}
                  />
                </div>

                <div className="field">
                  <label htmlFor="profile-email">{vi ? 'Email đăng nhập' : 'Login email'}</label>
                  <input
                    id="profile-email"
                    name="email"
                    type="email"
                    readOnly
                    aria-readonly="true"
                    value={user.email}
                  />
                </div>

                <div className="field">
                  <label htmlFor="profile-phone">{vi ? 'Số điện thoại' : 'Phone number'}</label>
                  <input
                    id="profile-phone"
                    name="phone"
                    type="tel"
                    maxLength={30}
                    disabled={!ctrl.canEdit || ctrl.saving}
                    value={ctrl.form.phone}
                    onChange={e => ctrl.setForm(prev => ({ ...prev, phone: e.target.value }))}
                  />
                </div>

                <div className="field">
                  <label htmlFor="profile-department">{vi ? 'Bộ phận' : 'Department'}</label>
                  <input
                    id="profile-department"
                    name="dept"
                    type="text"
                    maxLength={120}
                    disabled={!ctrl.canEdit || ctrl.saving}
                    value={ctrl.form.department}
                    onChange={e => ctrl.setForm(prev => ({ ...prev, department: e.target.value }))}
                  />
                </div>

                <p className="hint full">
                  {vi
                    ? 'Email đăng nhập chỉ đọc. Để thay đổi email, liên hệ đơn vị quản trị tài khoản.'
                    : 'Login email is read-only. Contact an administrator to change your login email.'}
                </p>

                <div className="full av5-edit-footer">
                  <span className="hint" id="profile-dirty" data-testid="profile-dirty-status">
                    {ctrl.profileDirty
                      ? (vi ? 'Có thay đổi chưa lưu' : 'Unsaved changes')
                      : ctrl.savedAt
                        ? (vi ? `Đã lưu · ${ctrl.savedAt}` : `Saved · ${ctrl.savedAt}`)
                        : (vi ? 'Chưa có thay đổi' : 'No changes')}
                  </span>
                  <button
                    type="button"
                    className="btn"
                    disabled={!ctrl.profileDirty || ctrl.saving}
                    onClick={() => ctrl.resetAllProfileChanges(fileInputRef)}
                  >
                    {vi ? 'Hủy thay đổi' : 'Cancel changes'}
                  </button>
                  <button
                    type="submit"
                    className="btn primary"
                    disabled={!ctrl.canEdit || ctrl.saving || !ctrl.profileDirty}
                  >
                    {ctrl.saving ? (vi ? 'Đang lưu…' : 'Saving…') : (vi ? 'Lưu thay đổi' : 'Save changes')}
                  </button>
                </div>
              </form>
            </section>

            <section className="panel av5-card">
              <div className="av5-card-heading">
                <h2>{vi ? 'Ảnh đại diện' : 'Avatar'}</h2>
                {ctrl.avatarDirty && <span className="badge short">{vi ? 'Chưa lưu' : 'Unsaved'}</span>}
              </div>

              <div className="av5-photo-preview">
                {ctrl.displayedAvatar ? (
                  <img className="av5-avatar edit" src={ctrl.displayedAvatar} alt={vi ? 'Xem trước ảnh đại diện' : 'Avatar preview'} />
                ) : (
                  <span className="av5-avatar edit">{initials}</span>
                )}
                <b>{ctrl.form.full_name || user.full_name}</b>
                <small>{ctrl.t('avatarRequirements')}</small>
              </div>

              {ctrl.avatarError && (
                <div className="notice warning v40-profile-alert" role="alert" data-testid="avatar-validation-error">
                  <V40IconAlertTriangle />
                  <span>{ctrl.avatarError}</span>
                </div>
              )}

              <input
                ref={fileInputRef}
                id="profile-image"
                type="file"
                accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                hidden
                aria-label={ctrl.t('changeAvatar')}
                onChange={ctrl.handleAvatarSelected}
              />

              <div className="av5-stack compact">
                <button
                  type="button"
                  className="btn"
                  disabled={!ctrl.canEdit || ctrl.saving}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <V40IconUpload /> {ctrl.t('changeAvatar')}
                </button>
                {ctrl.displayedAvatar && (
                  <button
                    type="button"
                    className="btn danger-button"
                    disabled={!ctrl.canEdit || ctrl.saving}
                    onClick={ctrl.triggerRemoveAvatar}
                  >
                    {ctrl.t('removeAvatar')}
                  </button>
                )}
                {ctrl.avatarDirty && (
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={ctrl.saving}
                    onClick={() => ctrl.cancelAvatarChange(fileInputRef)}
                  >
                    {ctrl.t('cancelAvatarChange')}
                  </button>
                )}
              </div>

              <p className="hint" style={{ marginTop: 12 }}>
                {vi ? 'Ảnh xem trước chỉ được áp dụng khi lưu hồ sơ.' : 'Avatar preview takes effect only when you save.'}
              </p>
            </section>
          </div>
        )}

        {/* TAB 3: CÔNG VIỆC */}
        {ctrl.activeTab === 'jobs' && (
          <div className="x-page" data-testid="profile-tab-jobs">
            {renderPeriodBar()}

            <div className="x-stats">
              <div>
                <span>{vi ? 'Giờ kế hoạch' : 'Planned hours'}</span>
                <strong>{formatDurationMinutes(plannedTotalMinutes)}</strong>
              </div>
              <div>
                <span>{vi ? 'Giờ ghi nhận' : 'Recorded hours'}</span>
                <strong>{recordedShifts.length ? formatDurationMinutes(recordedTotalMinutes) : '—'}</strong>
              </div>
              <div>
                <span>{vi ? 'Ca trong kỳ' : 'Shifts in period'}</span>
                <strong>{periodShifts.length}</strong>
              </div>
              <div>
                <span>{vi ? 'Yêu cầu của tôi' : 'My requests'}</span>
                <strong>{myRequests.length}</strong>
              </div>
            </div>

            <div className="x-two">
              <section className="panel x-card">
                <div className="x-head">
                  <h2><V40IconCalendar /> {vi ? 'Lịch làm việc' : 'Assigned schedule'}</h2>
                  <Link href="/calendar?tab=mine" className="btn small">{vi ? 'Mở lịch' : 'Open calendar'}</Link>
                </div>
                <div className="x-body">
                  {periodShifts.length > 0 ? (
                    periodShifts.slice(0, 12).map(s => (
                      <Link key={s.id} href={`/calendar?tab=mine&shift_id=${encodeURIComponent(s.id)}`} className="av5-shift-row">
                        <span className="badge">{brandNameById.get(s.brand_id) || s.brand_id}</span>
                        <div>
                          <b>{s.title}</b>
                          <small>{s.date} · {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}</small>
                        </div>
                        <span className="badge planned">{s.status}</span>
                        <V40IconChevronRight />
                      </Link>
                    ))
                  ) : (
                    <div className="x-empty">
                      <V40IconCalendar />
                      <span>{vi ? 'Chưa có ca nào trong kỳ đã chọn.' : 'No shifts in selected period.'}</span>
                    </div>
                  )}
                </div>
              </section>

              <section className="panel x-card">
                <div className="x-head">
                  <h2><V40IconClock /> {vi ? 'Lịch rảnh cá nhân' : 'Personal availability'}</h2>
                  <Link href="/calendar?tab=open" className="btn small ghost">{vi ? 'Ca đang mở' : 'Open shifts'}</Link>
                </div>
                <div className="x-body">
                  <div className="x-empty">
                    <V40IconClock />
                    <span>{vi ? 'Chưa có API lưu lịch rảnh định kỳ cá nhân.' : 'No backend API for recurring personal availability.'}</span>
                  </div>
                  <p className="v40-gap-note">
                    {vi
                      ? 'Hệ thống hiện đối chiếu lịch trùng và đề xuất thay ca dựa trực tiếp trên các ca đã phân công/đăng ký trên Supabase (rc19_1b2_staffing_candidate_availability).'
                      : 'Conflict and replacement availability are currently computed from assigned shifts/registrations rather than a standalone availability table.'}
                  </p>
                </div>
              </section>
            </div>

            <section className="panel x-card">
              <div className="x-head">
                <h2><V40IconSwap /> {vi ? 'Tất cả yêu cầu của tôi' : 'My requests'}</h2>
                <Link href="/swaps" className="btn small">PASS / {vi ? 'Đổi ca' : 'Swaps'}</Link>
              </div>
              <div className="x-body">
                {ctrl.swapsError && (
                  <div className="notice warning v40-profile-alert" role="alert">
                    <V40IconAlertTriangle />
                    <span>{vi ? `Không tải được yêu cầu PASS/đổi ca (${ctrl.swapsError}).` : `Failed to load swap requests (${ctrl.swapsError}).`}</span>
                  </div>
                )}
                {myRequests.length > 0 ? (
                  <div className="tablebox">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>{vi ? 'Ca' : 'Shift'}</th>
                          <th>{vi ? 'Ngày' : 'Date'}</th>
                          <th>{vi ? 'Yêu cầu' : 'Request'}</th>
                          <th>{vi ? 'Trạng thái' : 'Status'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {myRequests.slice(0, 20).map(req => (
                          <tr key={req.id}>
                            <td>
                              <Link href={req.href} className="name">{req.shiftTitle}</Link>
                            </td>
                            <td>{req.shiftDate}</td>
                            <td>{req.kindLabel}</td>
                            <td><span className={`badge ${req.statusTone}`}>{req.statusLabel}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="x-empty">
                    <V40IconSwap />
                    <span>{vi ? 'Chưa có yêu cầu đăng ký hoặc PASS/đổi ca nào.' : 'No shift registrations or PASS/swap requests yet.'}</span>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: CHẤM CÔNG */}
        {ctrl.activeTab === 'hours' && (
          <div className="x-page" data-testid="profile-tab-hours">
            {renderPeriodBar()}

            <div className="x-stats">
              <div>
                <span>{vi ? 'Giờ kế hoạch' : 'Planned hours'}</span>
                <strong>{formatDurationMinutes(plannedTotalMinutes)}</strong>
              </div>
              <div>
                <span>{vi ? 'Giờ ghi nhận (Check-in/out)' : 'Recorded (In/Out)'}</span>
                <strong>{recordedShifts.length ? formatDurationMinutes(recordedTotalMinutes) : '—'}</strong>
              </div>
              <div>
                <span>{vi ? 'Ca đủ cặp Vào/Ra' : 'Matched pairs'}</span>
                <strong>{recordedShifts.length}/{attendanceRollups.length}</strong>
              </div>
              <div>
                <span>{vi ? 'Ca có minh chứng ảnh' : 'With photo evidence'}</span>
                <strong>{totalPhotoEvents}</strong>
              </div>
            </div>

            {!ctrl.selfAttendanceEnabled && (
              <div className="notice warning" role="status">
                <V40IconAlertTriangle />
                <span>{vi ? 'Tính năng tự chấm công (SELF_ATTENDANCE) đang tắt trong môi trường hiện tại.' : 'Self-attendance is disabled in this environment.'}</span>
              </div>
            )}

            {ctrl.attendanceError && (
              <div className="notice warning" role="alert">
                <V40IconAlertTriangle />
                <span>{vi ? `Không đọc được đầy đủ sự kiện chấm công (${ctrl.attendanceError}).` : `Unable to load full attendance events (${ctrl.attendanceError}).`}</span>
              </div>
            )}

            <section className="panel x-card">
              <div className="x-head">
                <h2><V40IconClock /> {vi ? 'Đối soát chấm công' : 'Attendance reconciliation'}</h2>
                <div className="x-actions">
                  {canOpenPayslip && (
                    <Link href="/my-payslip" className="btn small">{vi ? 'Phiếu lương' : 'My payslip'}</Link>
                  )}
                  <Link href="/calendar?tab=attendance" className="btn small primary">
                    {vi ? 'Mở màn Chấm công →' : 'Open Attendance →'}
                  </Link>
                </div>
              </div>
              <div className="x-body">
                {ctrl.attendanceLoading ? (
                  <div className="x-empty">{ctrl.t('loading')}</div>
                ) : attendanceRollups.length > 0 ? (
                  <div className="tablebox">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>{vi ? 'Ca' : 'Shift'}</th>
                          <th>{vi ? 'Kế hoạch' : 'Planned'}</th>
                          <th>Check-in</th>
                          <th>Check-out</th>
                          <th>{vi ? 'Ghi nhận' : 'Recorded'}</th>
                          <th>{vi ? 'Ảnh' : 'Photo'}</th>
                          <th>{vi ? 'Tình trạng' : 'Status'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attendanceRollups.map(row => (
                          <tr key={row.shift.id}>
                            <td className="td-main">
                              <Link href="/calendar?tab=attendance" className="name">{row.shift.title}</Link>
                              <small>{row.shift.date} · {brandNameById.get(row.shift.brand_id) || row.shift.brand_id}</small>
                            </td>
                            <td className="hours">{formatDurationMinutes(row.plannedMinutes)}</td>
                            <td>{row.checkInAt ? new Date(row.checkInAt).toLocaleTimeString(vi ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                            <td>{row.checkOutAt ? new Date(row.checkOutAt).toLocaleTimeString(vi ? 'vi-VN' : 'en-US', { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                            <td className="hours">{formatDurationMinutes(row.recordedMinutes)}</td>
                            <td>
                              {row.photoVerified
                                ? <span className="badge done">{vi ? 'Có ảnh' : 'Attached'}</span>
                                : <span className="hint">—</span>}
                            </td>
                            <td><span className={`badge ${row.statusTone}`}>{row.statusLabel}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="x-empty">
                    <V40IconClock />
                    <span>{vi ? 'Chưa có ca làm việc trong kỳ đã chọn.' : 'No shifts found for the selected period.'}</span>
                  </div>
                )}
                <p className="hint" style={{ marginTop: 10 }}>
                  {vi
                    ? 'Chỉ tổng hợp các ca có cặp giờ vào và ra hợp lệ trên máy chủ; thao tác chấm công ảnh hoặc đề nghị điều chỉnh giờ thực hiện tại màn Chấm công.'
                    : 'Only shifts with valid check-in and check-out timestamps are totaled here; submit photo check-ins or time adjustments from the Attendance view.'}
                </p>
              </div>
            </section>
          </div>
        )}

        {/* TAB 5: NĂNG LỰC */}
        {ctrl.activeTab === 'ability' && (
          <div className="x-page" data-testid="profile-tab-ability">
            <section className="panel x-card">
              <div className="x-head">
                <h2><V40IconUsers /> {vi ? 'Năng lực vận hành' : 'Operational capabilities'}</h2>
              </div>
              <div className="x-body">
                <div className="x-actions" style={{ marginBottom: 10 }}>
                  {user.operational_roles && user.operational_roles.length > 0 ? (
                    user.operational_roles.map(role => (
                      <span key={role} className="badge planned">{ctrl.t(role)}</span>
                    ))
                  ) : (
                    <span className="hint">{vi ? 'Chưa gán vai trò vận hành.' : 'No operational roles assigned.'}</span>
                  )}
                </div>
                <p className="hint">
                  {vi
                    ? 'Vai trò vận hành (Host / Hỗ trợ / Kỹ thuật) do Admin/Quản lý phân công trên danh bạ nhân sự. Tự khai kỹ năng/kênh bổ sung chưa mở API cập nhật từ hồ sơ cá nhân.'
                    : 'Operational roles (Host / Support / Technical) are managed in Staff Directory. Self-declared skill/channel tagging does not have a backend write contract yet.'}
                </p>
              </div>
            </section>

            <section className="panel x-card">
              <div className="x-head">
                <h2><V40IconTag /> {vi ? 'Thương hiệu đã tham gia' : 'Participated brands'}</h2>
              </div>
              <div className="x-body">
                {brandParticipation.length > 0 ? (
                  <div className="tablebox">
                    <table className="data">
                      <thead>
                        <tr>
                          <th>{vi ? 'Thương hiệu' : 'Brand'}</th>
                          <th>{vi ? 'Ca được giao' : 'Assigned shifts'}</th>
                          <th>{vi ? 'Phiên hoàn thành' : 'Completed'}</th>
                          <th>{vi ? 'Nền tảng' : 'Platforms'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {brandParticipation.map(row => (
                          <tr key={row.brandId}>
                            <td><b>{row.brandName}</b></td>
                            <td>{row.totalShifts}</td>
                            <td>{row.completedShifts}</td>
                            <td>{row.platforms.join(', ') || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="x-empty">
                    <V40IconTag />
                    <span>{vi ? 'Chưa ghi nhận thương hiệu tham gia từ danh sách ca.' : 'No brand participation recorded from assigned shifts yet.'}</span>
                  </div>
                )}
              </div>
            </section>

            <section className="panel x-card">
              <div className="x-head">
                <h2><V40IconFolder /> {vi ? 'Tài liệu cá nhân' : 'Personal documents'}</h2>
                {canOpenStorage && (
                  <Link href="/storage" className="btn small">{vi ? 'Mở Kho file' : 'Open Storage'}</Link>
                )}
              </div>
              <div className="x-body">
                <div className="x-empty">
                  <V40IconFolder />
                  <span>{vi ? 'Chưa có API lưu trữ tài liệu cá nhân riêng cho từng hồ sơ.' : 'Personal profile document storage is not yet backed by a server API.'}</span>
                </div>
                <p className="v40-gap-note">
                  {vi
                    ? 'Tài liệu vận hành theo ca/thương hiệu (Google Drive / Storage nội bộ) được quản lý tập trung tại Kho file (/storage).'
                    : 'Shift and brand operational files are stored in File Storage (/storage) rather than per-profile local browser attachments.'}
                </p>
              </div>
            </section>
          </div>
        )}

        {/* TAB 6: HIỆU SUẤT (V40 P02 — connected to /api/workforce/performance) */}
        {ctrl.activeTab === 'performance' && (
          <div className="x-page" data-testid="profile-tab-performance">
            <div className="x-line">
              <div className="x-actions">
                <div className="field" style={{ minWidth: 150 }}>
                  <label htmlFor="profile-perf-month">{vi ? 'Tháng' : 'Month'}</label>
                  <input
                    id="profile-perf-month"
                    type="month"
                    value={ctrl.perfPeriod}
                    onChange={e => { if (e.target.value) ctrl.setPerfPeriod(e.target.value) }}
                  />
                </div>
                <div className="field" style={{ minWidth: 140 }}>
                  <label htmlFor="profile-perf-role">{vi ? 'Vai trò' : 'Role'}</label>
                  <select
                    id="profile-perf-role"
                    value={ctrl.perfRole}
                    onChange={e => ctrl.setPerfRole(e.target.value as WorkforceRole)}
                  >
                    <option value="host">Host</option>
                    <option value="support">{vi ? 'Hỗ trợ' : 'Support'}</option>
                    <option value="technical">{vi ? 'Kỹ thuật' : 'Technical'}</option>
                  </select>
                </div>
              </div>
              <div className="x-actions">
                <button type="button" className="btn small" onClick={() => ctrl.reloadPerformance()} disabled={ctrl.perfLoading}>
                  <V40IconRefresh /> {vi ? 'Tải lại' : 'Reload'}
                </button>
                {canOpenWorkforce && (
                  <Link href="/workforce" className="btn small primary">
                    <V40IconActivity /> {vi ? 'Mở Hiệu suất nhân sự →' : 'Open Workforce →'}
                  </Link>
                )}
              </div>
            </div>

            {ctrl.perfError && (
              <div className="notice warning" role="alert" data-testid="profile-perf-error">
                <V40IconAlertTriangle />
                <span>
                  {ctrl.perfError === 'WORKFORCE_FEATURE_DISABLED'
                    ? (vi ? 'Chức năng Hiệu suất nhân sự hiện đang tắt (WORKFORCE_FEATURE_DISABLED).' : 'Workforce performance feature is disabled.')
                    : (vi ? `Không tải được dữ liệu hiệu suất (${ctrl.perfError}).` : `Failed to load performance (${ctrl.perfError}).`)}
                </span>
              </div>
            )}

            <div className="x-stats">
              <div>
                <span>{vi ? 'Ca đã giao' : 'Assigned shifts'}</span>
                <strong>{ctrl.perfLoading ? '…' : (ctrl.performance ? ctrl.performance.assignedShifts : '—')}</strong>
              </div>
              <div>
                <span>{vi ? 'Vào đúng giờ' : 'Punctuality'}</span>
                <strong>
                  {ctrl.perfLoading
                    ? '…'
                    : ctrl.performance?.punctualityPct != null
                      ? `${ctrl.performance.punctualityPct}%`
                      : '—'}
                </strong>
              </div>
              <div>
                <span>{vi ? 'Độ phủ chấm công' : 'Attendance coverage'}</span>
                <strong>
                  {ctrl.perfLoading
                    ? '…'
                    : ctrl.performance?.attendanceCoveragePct != null
                      ? `${ctrl.performance.attendanceCoveragePct}%`
                      : '—'}
                </strong>
              </div>
              <div>
                <span>{vi ? 'Giờ duyệt thực tế' : 'Approved hours'}</span>
                <strong>
                  {ctrl.perfLoading
                    ? '…'
                    : ctrl.performance
                      ? formatDurationMinutes(ctrl.performance.approvedActualMinutes)
                      : '—'}
                </strong>
              </div>
            </div>

            <section className="panel x-card">
              <div className="x-head">
                <h2><V40IconActivity /> {vi ? 'Chi tiết hiệu suất cá nhân' : 'Personal performance details'}</h2>
                {ctrl.performance?.warning === 'INCOMPLETE_ATTENDANCE_EVIDENCE' && (
                  <span className="badge short">{vi ? 'Thiếu dữ liệu chấm công' : 'Incomplete evidence'}</span>
                )}
              </div>
              <div className="x-body">
                {ctrl.perfLoading ? (
                  <div className="x-empty">{ctrl.t('loading')}</div>
                ) : ctrl.performance && ctrl.performance.assignedShifts > 0 ? (
                  <>
                    <dl className="av5-facts" style={{ marginBottom: 12 }}>
                      <div><dt>{vi ? 'Số ca xác minh công' : 'Verified shifts'}</dt><dd>{ctrl.performance.verifiedShifts} / {ctrl.performance.assignedShifts}</dd></div>
                      <div><dt>{vi ? 'Đúng giờ / Trễ' : 'On-time / Late'}</dt><dd>{ctrl.performance.onTimeShifts} / {ctrl.performance.lateShifts}</dd></div>
                      <div><dt>{vi ? 'Chưa có minh chứng' : 'Unknown attendance'}</dt><dd>{ctrl.performance.unknownAttendanceShifts}</dd></div>
                      <div><dt>{vi ? 'Độ tin cậy ghi nhận' : 'Known reliability'}</dt><dd>{ctrl.performance.knownReliabilityPct != null ? `${ctrl.performance.knownReliabilityPct}%` : '—'}</dd></div>
                    </dl>
                    {ctrl.performance.assignmentResults && ctrl.performance.assignmentResults.length > 0 && (
                      <div className="tablebox">
                        <table className="data">
                          <thead>
                            <tr>
                              <th>{vi ? 'Mã ca' : 'Shift'}</th>
                              <th>{vi ? 'Trạng thái công' : 'Status'}</th>
                              <th>{vi ? 'Đúng giờ' : 'Punctuality'}</th>
                              <th>{vi ? 'Thời lượng duyệt' : 'Approved time'}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {ctrl.performance.assignmentResults.map((row, idx) => (
                              <tr key={`${row.shiftId}-${row.assignmentId || idx}`}>
                                <td><code>{row.shiftId.slice(0, 12)}</code></td>
                                <td>
                                  <span className={`badge ${row.status === 'worked' ? 'done' : row.status === 'no_show' ? 'live' : 'short'}`}>
                                    {row.status === 'worked' ? (vi ? 'Đã làm' : 'Worked') : row.status === 'no_show' ? (vi ? 'Vắng' : 'No-show') : (vi ? 'Chưa rõ' : 'Unknown')}
                                  </span>
                                </td>
                                <td>{row.late === null ? '—' : row.late ? (vi ? 'Trễ' : 'Late') : (vi ? 'Đúng giờ' : 'On time')}</td>
                                <td className="hours">{formatDurationMinutes(Math.round(row.actualSeconds / 60))}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="x-empty">
                    <V40IconActivity />
                    <span>
                      {vi
                        ? `Không có phân công vai trò ${ctrl.perfRole} trong kỳ ${ctrl.perfPeriod}.`
                        : `No assignments as ${ctrl.perfRole} in ${ctrl.perfPeriod}.`}
                    </span>
                  </div>
                )}
                <p className="hint" style={{ marginTop: 10 }}>
                  {vi
                    ? 'Chỉ số hiệu suất tính từ dữ liệu chấm công và phê duyệt thực tế trên máy chủ; không nội suy doanh số (GMV) theo ca khi chưa có đối soát chính thức.'
                    : 'Performance is computed from server-verified actual attendance segments; no shift-level GMV attribution is inferred.'}
                </p>
              </div>
            </section>
          </div>
        )}

        {/* TAB 7: TÀI KHOẢN & QUYỀN */}
        {ctrl.activeTab === 'permissions' && (
          <div className="av5-stack" data-testid="profile-tab-permissions">
            <div className="av5-profile-grid">
              <section className="panel av5-card">
                <div className="av5-card-heading">
                  <h2>{vi ? 'Quyền truy cập theo vai trò' : 'Role-based access matrix'}</h2>
                  {ctrl.capLoading && <span className="hint">{ctrl.t('loading')}</span>}
                </div>
                <div className="av5-permission-head">
                  <span>{vi ? 'Vai trò hệ thống' : 'System role'}</span>
                  <span className="badge planned">{permBadgeLabel}</span>
                  <span>{vi ? 'Vai trò vận hành' : 'Operational roles'}</span>
                  <div className="row wrap">
                    {user.operational_roles && user.operational_roles.length > 0
                      ? user.operational_roles.map(r => <span key={r} className="badge">{ctrl.t(r)}</span>)
                      : <span className="hint">—</span>}
                  </div>
                </div>

                {ctrl.capError && (
                  <div className="notice warning v40-profile-alert" role="status">
                    <V40IconAlertTriangle />
                    <span>{ctrl.capError}</span>
                  </div>
                )}

                <div className="tablebox">
                  <table className="data av5-permissions">
                    <thead>
                      <tr>
                        <th>{vi ? 'Nhóm chức năng' : 'Capability'}</th>
                        <th>{vi ? 'Quyền' : 'Access'}</th>
                        <th>{vi ? 'Phạm vi thao tác' : 'Scope'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {permissionRows.map(row => (
                        <tr key={row.group}>
                          <td><b>{row.group}</b></td>
                          <td>
                            <span className={`badge ${row.allowed ? 'done' : ''}`}>
                              {row.allowed ? (vi ? 'Có quyền' : 'Allowed') : (vi ? 'Không có quyền' : 'No access')}
                            </span>
                          </td>
                          <td>{row.scopeText}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="hint" style={{ marginTop: 10 }}>
                  {vi
                    ? 'Quyền hiệu lực được đối chiếu với máy chủ ADA OPS và các feature flag đang bật.'
                    : 'Effective permissions reflect server RBAC rules and active environment feature flags.'}
                </p>
              </section>

              <aside className="av5-stack">
                {renderAccountStatusCard()}
                <section className="panel av5-card">
                  <div className="av5-card-heading"><h2>{vi ? 'Phạm vi dữ liệu' : 'Data scope'}</h2></div>
                  <p className="av5-scope">{resolveAccountScopeLabel(user, ctrl.language)}</p>
                  <p className="hint" style={{ marginTop: 8 }}>
                    {vi ? 'Không chỉnh quyền hệ thống từ hồ sơ cá nhân.' : 'System permissions cannot be modified from your personal profile.'}
                  </p>
                  {canOpenSettings && (
                    <Link href="/settings" className="btn" style={{ marginTop: 10, width: '100%', justifyContent: 'center' }}>
                      {vi ? 'Mở quản trị cài đặt & quyền' : 'Open Settings & RBAC'}
                    </Link>
                  )}
                </section>
              </aside>
            </div>

            <section className="panel x-card">
              <div className="x-head">
                <h2><V40IconShieldCheck /> {vi ? 'Phiên đăng nhập & bảo mật' : 'Session & security'}</h2>
              </div>
              <div className="x-body">
                <div className="x-line" style={{ paddingBottom: 10, borderBottom: '1px solid #edf1f6' }}>
                  <div>
                    <b>{vi ? `Phiên trình duyệt hiện tại (${authProviderLabel})` : `Current browser session (${authProviderLabel})`}</b>
                    <small style={{ display: 'block', color: '#64758a', marginTop: 3 }}>
                      {ctrl.authSession?.lastSignInAt
                        ? (vi ? `Đăng nhập gần nhất: ${new Date(ctrl.authSession.lastSignInAt).toLocaleString('vi-VN')}` : `Last sign-in: ${new Date(ctrl.authSession.lastSignInAt).toLocaleString('en-US')}`)
                        : (vi ? 'Đang xác thực phiên hiện tại' : 'Authenticated current session')}
                    </small>
                  </div>
                  <span className="badge done">{vi ? 'Hiện tại' : 'Current'}</span>
                </div>
                <p className="v40-gap-note">
                  {vi
                    ? 'Danh sách thiết bị đăng nhập đa phiên và thu hồi phiên từ xa chưa có API quản trị riêng cho tài khoản cá nhân.'
                    : 'Multi-device session inventory and remote session revocation are not yet exposed via a self-service API.'}
                </p>
                <div style={{ marginTop: 10 }}>
                  <h3 style={{ marginBottom: 6 }}>{vi ? 'Hoạt động trong phiên' : 'Session activity'}</h3>
                  {ctrl.accountActivity.length > 0 ? (
                    ctrl.accountActivity.map(a => (
                      <p key={a.id} className="oc-log">{a.time} · {a.title} · {a.description}</p>
                    ))
                  ) : (
                    <p className="hint">{vi ? 'Chưa có hoạt động trong phiên.' : 'No actions recorded in this session.'}</p>
                  )}
                </div>
              </div>
            </section>
          </div>
        )}

        {/* TAB 8: TÙY CHỌN */}
        {ctrl.activeTab === 'preferences' && (
          <div className="av5-profile-grid" data-testid="profile-tab-preferences">
            <div className="av5-stack">
              <section className="panel av5-card">
                <div className="av5-card-heading">
                  <h2>{vi ? 'Cài đặt cá nhân' : 'Personal preferences'}</h2>
                  {ctrl.prefsDirty && <span className="badge short">{vi ? 'Chưa lưu' : 'Unsaved'}</span>}
                </div>

                <form id="personal-prefs-form" className="form-grid" onSubmit={ctrl.savePreferences}>
                  <div className="field">
                    <label htmlFor="pref-language">{vi ? 'Ngôn ngữ hiển thị' : 'Language'}</label>
                    <select
                      id="pref-language"
                      value={ctrl.prefsDraft.language}
                      onChange={e => ctrl.setPrefsDraft(prev => ({ ...prev, language: e.target.value as Language }))}
                    >
                      <option value="vi">Tiếng Việt</option>
                      <option value="en">English</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="pref-density">{vi ? 'Mật độ giao diện' : 'Display density'}</label>
                    <select
                      id="pref-density"
                      value={ctrl.prefsDraft.density}
                      onChange={e => ctrl.setPrefsDraft(prev => ({ ...prev, density: e.target.value as ShellDensity }))}
                    >
                      <option value="compact">{vi ? 'Gọn (Compact)' : 'Compact'}</option>
                      <option value="standard">{vi ? 'Tiêu chuẩn (Standard)' : 'Standard'}</option>
                      <option value="comfortable">{vi ? 'Thoáng (Comfortable)' : 'Comfortable'}</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="pref-timezone">{vi ? 'Múi giờ vận hành' : 'Operational timezone'}</label>
                    <input id="pref-timezone" type="text" readOnly value="Asia/Ho_Chi_Minh (ICT, UTC+7)" />
                  </div>

                  <div className="field">
                    <label htmlFor="pref-date-format">{vi ? 'Định dạng ngày (cục bộ)' : 'Date format (local)'}</label>
                    <select
                      id="pref-date-format"
                      value={ctrl.prefsDraft.dateFormat}
                      onChange={e => ctrl.setPrefsDraft(prev => ({ ...prev, dateFormat: e.target.value as ProfileDateFormat }))}
                    >
                      <option value="dd/MM/yyyy">DD/MM/YYYY</option>
                      <option value="MM/dd/yyyy">MM/DD/YYYY</option>
                      <option value="yyyy-MM-dd">YYYY-MM-DD</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="pref-calendar-view">{vi ? 'Chế độ lịch mặc định (cục bộ)' : 'Default calendar view (local)'}</label>
                    <select
                      id="pref-calendar-view"
                      value={ctrl.prefsDraft.calendarView}
                      onChange={e => ctrl.setPrefsDraft(prev => ({ ...prev, calendarView: e.target.value as ProfileCalendarView }))}
                    >
                      <option value="month">{vi ? 'Tháng' : 'Month'}</option>
                      <option value="week">{vi ? 'Tuần' : 'Week'}</option>
                      <option value="day">{vi ? 'Ngày' : 'Day'}</option>
                      <option value="list">{vi ? 'Danh sách' : 'List'}</option>
                    </select>
                  </div>

                  <div className="full">
                    <label className="av5-switch">
                      <span>
                        <b>{vi ? 'Hiển thị nhắc việc trên trình duyệt' : 'Browser notice badge preference'}</b>
                        <small className="hint">{vi ? 'Lưu trên trình duyệt hiện tại.' : 'Stored locally in this browser.'}</small>
                      </span>
                      <input
                        type="checkbox"
                        checked={ctrl.prefsDraft.inAppNotices}
                        onChange={e => ctrl.setPrefsDraft(prev => ({ ...prev, inAppNotices: e.target.checked }))}
                      />
                    </label>
                  </div>

                  <div className="full">
                    <b>{vi ? 'Vai trò ưu tiên tham chiếu (cục bộ)' : 'Preferred roles (local)'}</b>
                    <div className="av5-check-chips">
                      {(['host', 'support', 'technical'] as OperationalRole[]).map(roleKey => (
                        <label key={roleKey}>
                          <input
                            type="checkbox"
                            checked={ctrl.prefsDraft.preferredRoles.includes(roleKey)}
                            onChange={e => {
                              const checked = e.target.checked
                              ctrl.setPrefsDraft(prev => ({
                                ...prev,
                                preferredRoles: checked
                                  ? [...new Set([...prev.preferredRoles, roleKey])]
                                  : prev.preferredRoles.filter(r => r !== roleKey),
                              }))
                            }}
                          />
                          {ctrl.t(roleKey)}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="full av5-edit-footer">
                    <span className="hint">
                      {ctrl.prefsDirty
                        ? (vi ? 'Có tùy chọn chưa lưu' : 'Unsaved preference changes')
                        : ctrl.prefsSavedAt
                          ? (vi ? `Đã lưu · ${ctrl.prefsSavedAt}` : `Saved · ${ctrl.prefsSavedAt}`)
                          : (vi ? 'Đang dùng cấu hình hiện tại' : 'Using current preferences')}
                    </span>
                    <button
                      type="button"
                      className="btn"
                      disabled={!ctrl.prefsDirty}
                      onClick={ctrl.resetPreferences}
                    >
                      {vi ? 'Khôi phục giá trị đã lưu' : 'Reset'}
                    </button>
                    <button type="submit" className="btn primary" disabled={!ctrl.prefsDirty}>
                      {vi ? 'Lưu tùy chọn' : 'Save preferences'}
                    </button>
                  </div>
                </form>

                <p className="v40-gap-note">
                  {vi
                    ? 'Ngôn ngữ và mật độ giao diện áp dụng ngay toàn ứng dụng; các tùy chọn cá nhân khác lưu cục bộ theo trình duyệt cho đến khi có API user_preferences đồng bộ máy chủ.'
                    : 'Language and display density apply immediately app-wide; other personal options persist per-browser pending a server user_preferences API.'}
                </p>
              </section>

              <section className="panel av5-card">
                <div className="av5-card-heading">
                  <h2>{vi ? 'Loại thông báo nhận' : 'Notification categories'}</h2>
                  <span className="badge">{vi ? 'Theo hệ thống' : 'System-managed'}</span>
                </div>
                <p className="hint">
                  {vi
                    ? 'Bộ lọc đăng ký/hủy theo từng loại thông báo cá nhân chưa có bảng notification_preferences trên máy chủ; toàn bộ thông báo của bạn vẫn hiển thị đầy đủ tại Trung tâm thông báo.'
                    : 'Per-category notification opt-in/out does not have a backend notification_preferences table yet; all account alerts remain visible in Notifications.'}
                </p>
                <div className="v40-card-foot">
                  <Link href="/notifications" className="btn primary">
                    <V40IconBell /> {ctrl.t('allNotifications')}
                  </Link>
                </div>
              </section>
            </div>

            <aside className="av5-stack">
              <section className="panel av5-card">
                <div className="av5-card-heading">
                  <h2>{vi ? 'Trung tâm thông báo' : 'Notification center'}</h2>
                </div>
                <dl className="av5-facts">
                  <div>
                    <dt>{vi ? 'Nhắc việc cá nhân' : 'In-app notices'}</dt>
                    <dd>
                      <span className={`badge ${ctrl.prefsDraft.inAppNotices ? 'done' : ''}`}>
                        {ctrl.prefsDraft.inAppNotices ? (vi ? 'Bật' : 'On') : (vi ? 'Tắt' : 'Off')}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt>{vi ? 'Chưa đọc' : 'Unread'}</dt>
                    <dd>{ctrl.unreadCount !== null ? ctrl.unreadCount : '—'}</dd>
                  </div>
                </dl>
                <Link href="/notifications" className="btn primary" style={{ marginTop: 10 }}>
                  <V40IconBell /> {vi ? 'Mở tất cả thông báo' : 'Open all notifications'}
                </Link>
                {canOpenSettings && (
                  <Link href="/settings" className="btn" style={{ marginTop: 8 }}>
                    <V40IconSliders /> {ctrl.t('settings')}
                  </Link>
                )}
              </section>
              {renderPwaCard()}
            </aside>
          </div>
        )}
      </div>
    </div>
  )
}
