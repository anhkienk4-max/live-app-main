'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import * as React from 'react'
import { useV40Shell } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40HtmlIcon, V40HtmlLogo, type V40SvgName } from '@/lib/v40-frontend/icons'

interface NavLinkSpec {
  labelVi: string
  labelEn: string
  icon: V40SvgName
  href: string
  minRole?: 'Admin' | 'Leader' | 'Member'
}

interface NavGroupSpec {
  id: string
  labelVi: string
  labelEn: string
  items: NavLinkSpec[]
}

export const V40_OVERVIEW_LINKS: NavLinkSpec[] = [
  { labelVi: 'Tổng quan', labelEn: 'Overview', icon: 'home', href: '/' },
  { labelVi: 'Hồ sơ', labelEn: 'Profile', icon: 'person', href: '/profile' },
  { labelVi: 'Thông báo', labelEn: 'Notifications', icon: 'bell', href: '/notifications' },
]

export const V40_NAV_GROUPS: NavGroupSpec[] = [
  {
    id: 'operations',
    labelVi: 'Vận hành',
    labelEn: 'Operations',
    items: [
      { labelVi: 'Lịch', labelEn: 'Calendar', icon: 'calendar', href: '/calendar' },
      { labelVi: 'Ca trực', labelEn: 'Shifts', icon: 'users', href: '/shifts' },
      { labelVi: 'Ca đang mở', labelEn: 'Open Shifts', icon: 'clock', href: '/calendar?tab=open' },
      { labelVi: 'Lịch trình của tôi', labelEn: 'My Schedule', icon: 'calendar', href: '/calendar?tab=mine' },
      { labelVi: 'Đăng ký ca', labelEn: 'Registration Queue', icon: 'check', href: '/staffing?tab=registration', minRole: 'Leader' },
      { labelVi: 'Điều phối ca', labelEn: 'Shift Staffing', icon: 'users', href: '/staffing' },
      { labelVi: 'Điều phối Studio', labelEn: 'Studio Coordinator', icon: 'stack', href: '/resources', minRole: 'Leader' },
      { labelVi: 'Đổi ca', labelEn: 'Shift Swaps', icon: 'swap', href: '/swaps' },
      { labelVi: 'Trực tiếp', labelEn: 'Live Operations', icon: 'live', href: '/live' },
      { labelVi: 'Chấm công', labelEn: 'Attendance', icon: 'check', href: '/calendar?tab=attendance' },
    ],
  },
  {
    id: 'data-reports',
    labelVi: 'Dữ liệu & báo cáo',
    labelEn: 'Data & Reports',
    items: [
      { labelVi: 'Báo cáo', labelEn: 'Reports', icon: 'file', href: '/reports' },
      { labelVi: 'Phân tích', labelEn: 'Analytics', icon: 'activity', href: '/analytics' },
      { labelVi: 'Kho file', labelEn: 'Storage', icon: 'folder', href: '/storage' },
      { labelVi: 'Danh mục sản phẩm', labelEn: 'Product Catalog', icon: 'stack', href: '/brand-catalog' },
      { labelVi: 'Hiệu suất nhân sự', labelEn: 'Workforce', icon: 'activity', href: '/workforce' },
      { labelVi: 'Chất lượng dữ liệu', labelEn: 'Data Quality', icon: 'shield', href: '/data-quality' },
    ],
  },
  {
    id: 'people-finance',
    labelVi: 'Nhân sự & tài chính',
    labelEn: 'People & Finance',
    items: [
      { labelVi: 'Danh bạ nhân sự', labelEn: 'Staff Directory', icon: 'users', href: '/staff' },
      { labelVi: 'Bảng lương', labelEn: 'Payroll', icon: 'file', href: '/payroll' },
      { labelVi: 'Phiếu lương cá nhân', labelEn: 'My Payslip', icon: 'file', href: '/payroll?tab=personal' },
    ],
  },
  {
    id: 'admin',
    labelVi: 'Quản trị',
    labelEn: 'Administration',
    items: [
      { labelVi: 'Không gian quản trị', labelEn: 'Admin Workspace', icon: 'shield', href: '/admin' },
      { labelVi: 'Thương hiệu', labelEn: 'Brands', icon: 'tag', href: '/brands' },
      { labelVi: 'Nền tảng', labelEn: 'Platforms', icon: 'stack', href: '/platforms' },
      { labelVi: 'Chiến dịch', labelEn: 'Campaigns', icon: 'tag', href: '/campaigns' },
      { labelVi: 'Lịch sử kiểm toán', labelEn: 'Audit Log', icon: 'file', href: '/audit' },
      { labelVi: 'Quy tắc vận hành', labelEn: 'Operational Rules', icon: 'shield', href: '/rules', minRole: 'Leader' },
      { labelVi: 'Bảo trì hệ thống', labelEn: 'Maintenance', icon: 'settings', href: '/maintenance', minRole: 'Admin' },
      { labelVi: 'Cài đặt', labelEn: 'Settings', icon: 'settings', href: '/settings' },
    ],
  },
]

function canShowNavLink(item: NavLinkSpec, role: 'Admin' | 'Leader' | 'Member'): boolean {
  if (!item.minRole) return true
  if (item.minRole === 'Admin') return role === 'Admin'
  if (item.minRole === 'Leader') return role === 'Admin' || role === 'Leader'
  return true
}

function isHrefActive(href: string, pathname: string, tabParam: string | null): boolean {
  if (href === '/') return pathname === '/'
  if (href === '/calendar') return pathname === '/calendar' && (!tabParam || !['open', 'mine', 'attendance'].includes(tabParam))
  if (href === '/calendar?tab=open') return pathname === '/calendar' && tabParam === 'open'
  if (href === '/calendar?tab=mine') return pathname === '/calendar' && tabParam === 'mine'
  if (href === '/calendar?tab=attendance') return pathname === '/calendar' && tabParam === 'attendance'
  if (href === '/staffing?tab=registration') return pathname === '/staffing' && tabParam === 'registration'
  if (href === '/staffing') return pathname === '/staffing' && tabParam !== 'registration'
  if (href === '/payroll?tab=personal') return pathname === '/my-payslip' || (pathname === '/payroll' && tabParam === 'personal')
  if (href === '/payroll') return pathname === '/payroll' && tabParam !== 'personal'
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function V40Sidebar({
  onToggleAccountPopover,
  onNavigateCloseMobile,
}: {
  onToggleAccountPopover: () => void
  onNavigateCloseMobile: () => void
}) {
  const pathname = usePathname() || '/'
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab')
  const { session, role, language, railCollapsed, toggleRailCollapsed, t } = useV40Shell()
  const [collapsedSections, setCollapsedSections] = React.useState<Set<string>>(new Set())

  const toggleSection = (id: string) => {
    setCollapsedSections(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <aside className="rail" id="rail" data-testid="production-sidebar" aria-label={t('Điều hướng ADA OPS', 'ADA OPS Navigation')}>
      <div className="brand" data-testid="production-sidebar-brand">
        <V40HtmlLogo />
        <span>
          ADA OPS
          <small>Livestream</small>
        </span>
        <button
          className="rail-close"
          type="button"
          data-testid="sidebar-collapse-toggle"
          aria-label={railCollapsed ? t('Mở rộng điều hướng', 'Expand navigation') : t('Thu gọn điều hướng', 'Collapse navigation')}
          onClick={toggleRailCollapsed}
        >
          <V40HtmlIcon name="double" />
        </button>
      </div>

      <nav aria-label={t('Thanh điều hướng chính', 'Main navigation')}>
        <div className="overview-link">
          {V40_OVERVIEW_LINKS.map(item => {
            const active = isHrefActive(item.href, pathname, tabParam)
            const label = language === 'en' ? item.labelEn : item.labelVi
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-item${active ? ' active' : ''}`}
                title={label}
                aria-current={active ? 'page' : undefined}
                onClick={onNavigateCloseMobile}
              >
                <V40HtmlIcon name={item.icon} />
                <span>{label}</span>
              </Link>
            )
          })}
        </div>

        {V40_NAV_GROUPS.map(group => {
          const visibleItems = group.items.filter(item => canShowNavLink(item, role))
          if (visibleItems.length === 0) return null
          const isCollapsed = collapsedSections.has(group.id)
          const groupLabel = language === 'en' ? group.labelEn : group.labelVi
          return (
            <div key={group.id} className="rail-section">
              <div
                role="button"
                tabIndex={0}
                className="rail-caption"
                aria-expanded={!isCollapsed}
                onClick={() => toggleSection(group.id)}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    toggleSection(group.id)
                  }
                }}
              >
                <span>{groupLabel}</span>
                <V40HtmlIcon name="down" />
              </div>
              {!isCollapsed &&
                visibleItems.map(item => {
                  const active = isHrefActive(item.href, pathname, tabParam)
                  const label = language === 'en' ? item.labelEn : item.labelVi
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`nav-item${active ? ' active' : ''}`}
                      title={label}
                      aria-current={active ? 'page' : undefined}
                      onClick={onNavigateCloseMobile}
                    >
                      <V40HtmlIcon name={item.icon} />
                      <span>{label}</span>
                    </Link>
                  )
                })}
            </div>
          )
        })}
      </nav>

      <div className="rail-foot">
        <button
          className="av5-rail-account"
          type="button"
          aria-label={t('Menu tài khoản', 'Account menu')}
          onClick={onToggleAccountPopover}
        >
          {session.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="av5-avatar small" src={session.avatarUrl} alt={session.displayName} />
          ) : (
            <span className="av5-avatar small">{session.avatarInitials}</span>
          )}
          <div>
            <b>{session.displayName}</b>
            <small>{role}</small>
          </div>
          <V40HtmlIcon name="down" />
        </button>
      </div>
    </aside>
  )
}
