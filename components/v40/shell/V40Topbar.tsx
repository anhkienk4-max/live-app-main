'use client'

import { usePathname, useRouter } from 'next/navigation'
import * as React from 'react'
import type { V40Density, V40NotificationItem, V40Role, V40TaskItem } from '@/lib/v40-frontend/contracts'
import { useV40Shell } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'

const SCREEN_BREADCRUMB_LABELS: Readonly<Record<string, { vi: string; en: string }>> = {
  home: { vi: 'Tổng quan', en: 'Overview' },
  profile: { vi: 'Hồ sơ', en: 'Profile' },
  notifications: { vi: 'Thông báo', en: 'Notifications' },
  calendar: { vi: 'Lịch', en: 'Calendar' },
  shifts: { vi: 'Ca trực', en: 'Shifts' },
  staffing: { vi: 'Điều phối ca', en: 'Shift Staffing' },
  resources: { vi: 'Điều phối Studio', en: 'Studio Coordinator' },
  swaps: { vi: 'Đổi ca', en: 'Shift Swaps' },
  live: { vi: 'Trực tiếp', en: 'Live Operations' },
  reports: { vi: 'Báo cáo', en: 'Reports' },
  analytics: { vi: 'Phân tích', en: 'Analytics' },
  storage: { vi: 'Kho file', en: 'Storage' },
  'brand-catalog': { vi: 'Danh mục sản phẩm', en: 'Product Catalog' },
  workforce: { vi: 'Hiệu suất nhân sự', en: 'Workforce' },
  'data-quality': { vi: 'Chất lượng dữ liệu', en: 'Data Quality' },
  staff: { vi: 'Danh bạ nhân sự', en: 'Staff Directory' },
  payroll: { vi: 'Bảng lương', en: 'Payroll' },
  'my-payslip': { vi: 'Phiếu lương cá nhân', en: 'My Payslip' },
  admin: { vi: 'Không gian quản trị', en: 'Admin' },
  brands: { vi: 'Thương hiệu', en: 'Brands' },
  platforms: { vi: 'Nền tảng', en: 'Platforms' },
  campaigns: { vi: 'Chiến dịch', en: 'Campaigns' },
  audit: { vi: 'Lịch sử kiểm toán', en: 'Audit Log' },
  rules: { vi: 'Quy tắc vận hành', en: 'Operational Rules' },
  maintenance: { vi: 'Bảo trì hệ thống', en: 'Maintenance' },
  settings: { vi: 'Cài đặt', en: 'Settings' },
}

export function V40Topbar({
  popover,
  onSetPopover,
  onToggleMobileNav,
  onOpenSearch,
  onOpenDemoModal,
}: {
  popover: '' | 'notifications' | 'account'
  onSetPopover: (next: '' | 'notifications' | 'account') => void
  onToggleMobileNav: () => void
  onOpenSearch: () => void
  onOpenDemoModal: () => void
}) {
  const router = useRouter()
  const pathname = usePathname() || '/'
  const screenKey = pathname.split('/').filter(Boolean)[0] || 'home'
  const {
    dataSource,
    isDemoMode,
    session,
    role,
    language,
    density,
    unreadCount,
    demoSignedOut,
    revision,
    switchRole,
    setLanguage,
    setDensity,
    signOutDemo,
    signInDemo,
    resetDemo,
    t,
  } = useV40Shell()

  const [notices, setNotices] = React.useState<V40NotificationItem[]>([])
  const [tasks, setTasks] = React.useState<V40TaskItem[]>([])

  React.useEffect(() => {
    let cancelled = false
    void Promise.all([dataSource.listNotifications(), dataSource.listTasks()]).then(([nRes, tRes]) => {
      if (cancelled) return
      if (nRes.ok) setNotices(nRes.data)
      if (tRes.ok) setTasks(tRes.data)
    })
    return () => {
      cancelled = true
    }
  }, [dataSource, revision, role])

  const unreadList = notices.filter(n => !n.read)
  const readList = notices.filter(n => n.read)
  const openTasks = tasks.filter(task => !task.done && (role === 'Admin' || task.assigneeRole === role))
  const crumb = SCREEN_BREADCRUMB_LABELS[screenKey] ?? { vi: 'Lịch', en: 'Calendar' }

  if (demoSignedOut) {
    return (
      <header className="top" id="top" data-testid="production-topbar">
        <div className="top-left">
          <b>{t('ADA OPS · Bản mẫu', 'ADA OPS · Demo')}</b>
        </div>
        <div className="top-right">
          <button
            type="button"
            className="btn ghost lang36"
            onClick={() => void setLanguage(language === 'en' ? 'vi' : 'en')}
          >
            {language === 'en' ? 'EN / VI' : 'VI / EN'}
          </button>
          <button type="button" className="btn primary" onClick={signInDemo}>
            {t('Đăng nhập mẫu', 'Sign in demo')}
          </button>
        </div>
      </header>
    )
  }

  return (
    <header className="top" id="top" data-testid="production-topbar">
      <div className="top-left">
        <button
          type="button"
          className="btn icon ghost mobile-menu"
          aria-label={t('Mở điều hướng', 'Open navigation')}
          onClick={onToggleMobileNav}
        >
          <V40HtmlIcon name="menu" />
        </button>

        <button
          type="button"
          className="top-search"
          aria-label={t('Tìm kiếm toàn app', 'Global search')}
          onClick={onOpenSearch}
        >
          <V40HtmlIcon name="search" />
          <span className="search-text">{t('Tìm ca, nhân sự, thương hiệu, chiến dịch…', 'Search shifts, staff, brands, campaigns…')}</span>
          <kbd>Ctrl / ⌘ K</kbd>
        </button>

        <button
          type="button"
          className="btn icon ghost top-global"
          aria-label={t('Tìm kiếm toàn app', 'Global search')}
          onClick={onOpenSearch}
        >
          <V40HtmlIcon name="search" />
        </button>

        <div className="breadcrumbs only-mobile">
          <span>{t('Vận hành', 'Operations')}&nbsp; / &nbsp;</span>
          <b>{language === 'en' ? crumb.en : crumb.vi}</b>
        </div>
      </div>

      <div className="top-right">
        <select
          className="zdensity"
          data-testid="density-switcher"
          aria-label={t('Mật độ giao diện', 'Display density')}
          title={t('Mật độ giao diện', 'Display density')}
          value={density}
          onChange={e => void setDensity(e.target.value as V40Density)}
        >
          <option value="compact">Compact</option>
          <option value="standard">Standard</option>
          <option value="comfortable">Comfortable</option>
        </select>

        <button
          type="button"
          className="btn ghost lang36"
          data-testid="language-toggle"
          aria-label={t('Ngôn ngữ', 'Language')}
          title={language === 'en' ? 'Đổi sang tiếng Việt' : 'Switch to English'}
          onClick={() => void setLanguage(language === 'en' ? 'vi' : 'en')}
        >
          {language === 'en' ? 'EN / VI' : 'VI / EN'}
        </button>

        {isDemoMode && (
          <button
            type="button"
            className="zb mini preview-tag"
            data-testid="v40-demo-badge"
            title={t('Giới thiệu, đổi vai trò và đặt lại dữ liệu mẫu', 'About demo data, role switcher & reset')}
            onClick={onOpenDemoModal}
          >
            {t('V40 · Dữ liệu mẫu', 'V40 · Demo data')}
          </button>
        )}

        <span className="bell-wrap">
          <button
            type="button"
            className="btn icon ghost top-alert"
            aria-expanded={popover === 'notifications'}
            aria-label={t(`Thông báo · ${unreadCount} chưa đọc`, `Notifications · ${unreadCount} unread`)}
            onClick={() => onSetPopover(popover === 'notifications' ? '' : 'notifications')}
          >
            <V40HtmlIcon name="bell" />
          </button>
          {unreadCount > 0 && (
            <span className="bell-count">{unreadCount > 99 ? '99+' : unreadCount}</span>
          )}
        </span>

        <button
          type="button"
          className="av5-header-account"
          aria-expanded={popover === 'account'}
          aria-label={t('Menu hồ sơ', 'Profile menu')}
          onClick={() => onSetPopover(popover === 'account' ? '' : 'account')}
        >
          {session.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="av5-avatar small" src={session.avatarUrl} alt={session.displayName} />
          ) : (
            <span className="av5-avatar small">{session.avatarInitials}</span>
          )}
          <span>
            <b>{session.displayName}</b>
            <small>{role}</small>
          </span>
          <V40HtmlIcon name="down" />
        </button>
      </div>

      {popover === 'notifications' && (
        <section className="av5-shell-pop av5-quick-notices" aria-label={t('Thông báo nhanh', 'Quick notifications')}>
          <div className="av5-pop-head">
            <div>
              <b>{t('Thông báo', 'Notifications')}</b>
              <small>{unreadCount} {t('chưa đọc', 'unread')}</small>
            </div>
            <div className="row inline">
              <button
                type="button"
                className="btn small"
                disabled={unreadList.length === 0}
                onClick={() => void dataSource.markAllNotificationsRead()}
              >
                {t('Đọc tất cả', 'Mark all read')}
              </button>
              <button
                type="button"
                className="btn icon ghost small"
                aria-label={t('Đóng', 'Close')}
                onClick={() => onSetPopover('')}
              >
                <V40HtmlIcon name="close" />
              </button>
            </div>
          </div>

          <div className="av5-quick-scroll">
            <div className="row" style={{ marginBottom: 8 }}>
              <button
                type="button"
                className="zb mini"
                onClick={() => {
                  onSetPopover('')
                  router.push('/notifications')
                }}
              >
                <V40HtmlIcon name="list" />
                {t(`Công việc · ${openTasks.length}`, `Tasks · ${openTasks.length}`)}
              </button>
              <button
                type="button"
                className="zb mini"
                onClick={() => {
                  onSetPopover('')
                  router.push('/notifications')
                }}
              >
                <V40HtmlIcon name="bell" />
                {t('Hộp thư', 'Inbox')}
              </button>
            </div>

            {unreadList.length > 0 && (
              <>
                <h3>{t('Mới', 'Unread')}</h3>
                {unreadList.slice(0, 10).map(item => (
                  <div key={item.id} className="av5-quick-entry">
                    <button
                      type="button"
                      onClick={() => {
                        void dataSource.markNotificationRead(item.id, true)
                        onSetPopover('')
                        router.push(item.targetScreen === 'home' ? '/' : `/${item.targetScreen}`)
                      }}
                    >
                      <span className="av5-notify-icon planned">
                        <V40HtmlIcon name="bell" />
                      </span>
                      <span>
                        <b>{item.title}</b>
                        <small>{item.body}</small>
                      </span>
                      <i className="unread-dot" />
                    </button>
                    <button
                      type="button"
                      className="btn icon ghost small"
                      aria-label={t('Đánh dấu đã đọc', 'Mark read')}
                      onClick={() => void dataSource.markNotificationRead(item.id, true)}
                    >
                      <V40HtmlIcon name="check" />
                    </button>
                  </div>
                ))}
              </>
            )}

            {readList.length > 0 && (
              <>
                <h3>{t('Trước đó', 'Earlier')}</h3>
                {readList.slice(0, 5).map(item => (
                  <div key={item.id} className="av5-quick-entry">
                    <button
                      type="button"
                      onClick={() => {
                        onSetPopover('')
                        router.push(item.targetScreen === 'home' ? '/' : `/${item.targetScreen}`)
                      }}
                    >
                      <span className="av5-notify-icon">
                        <V40HtmlIcon name="file" />
                      </span>
                      <span>
                        <b>{item.title}</b>
                        <small>{item.body}</small>
                      </span>
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>

          <div className="av5-pop-foot">
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                onSetPopover('')
                router.push('/notifications')
              }}
            >
              {t('Xem tất cả thông báo', 'View all notifications')}
            </button>
          </div>
        </section>
      )}

      {popover === 'account' && (
        <section className="av5-shell-pop av5-account-pop" aria-label={t('Menu tài khoản', 'Account menu')}>
          <div className="av5-pop-account">
            <span className="av5-avatar small">{session.avatarInitials}</span>
            <div>
              <b>{session.displayName}</b>
              <small>{session.email}</small>
              <span className="badge planned">{role}</span>
            </div>
          </div>

          <button
            type="button"
            className="btn"
            onClick={() => {
              onSetPopover('')
              router.push('/profile')
            }}
          >
            <V40HtmlIcon name="person" />
            {t('Hồ sơ', 'Profile')}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              onSetPopover('')
              router.push('/settings')
            }}
          >
            <V40HtmlIcon name="settings" />
            {t('Cài đặt', 'Settings')}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              onSetPopover('')
              router.push('/notifications')
            }}
          >
            <V40HtmlIcon name="bell" />
            {t('Thông báo', 'Notifications')}
          </button>

          {isDemoMode && (
            <>
              <div className="row wrap inline" style={{ padding: '4px 0' }}>
                {(['Admin', 'Leader', 'Member'] as V40Role[]).map(r => (
                  <button
                    key={r}
                    type="button"
                    className={`btn small${role === r ? ' primary' : ''}`}
                    data-testid={`v40-role-switch-${r.toLowerCase()}`}
                    onClick={() => {
                      void switchRole(r)
                      onSetPopover('')
                    }}
                  >
                    {r}
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="btn"
                data-testid="v40-reset-demo-btn"
                onClick={() => {
                  void resetDemo()
                  onSetPopover('')
                }}
              >
                <V40HtmlIcon name="refresh" />
                {t('Đặt lại dữ liệu mẫu', 'Reset demo data')}
              </button>

              <button
                type="button"
                className="btn"
                onClick={() => {
                  onSetPopover('')
                  signOutDemo()
                }}
              >
                <V40HtmlIcon name="close" />
                {t('Đăng xuất bản mẫu', 'Sign out demo')}
              </button>
            </>
          )}
        </section>
      )}
    </header>
  )
}
