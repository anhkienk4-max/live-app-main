'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useV40Shell } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40HtmlIcon, type V40SvgName } from '@/lib/v40-frontend/icons'

interface MobileNavItem {
  labelVi: string
  labelEn: string
  icon: V40SvgName
  href?: string
  action?: 'more'
}

export function V40MobileNav({ onOpenMenuDrawer }: { onOpenMenuDrawer: () => void }) {
  const router = useRouter()
  const pathname = usePathname() || '/'
  const searchParams = useSearchParams()
  const tab = searchParams.get('tab')
  const { role, language, demoSignedOut } = useV40Shell()

  if (demoSignedOut) return null

  let items: MobileNavItem[]
  if (pathname.startsWith('/reports') || pathname.startsWith('/live')) {
    items = [
      { labelVi: 'Tổng quan', labelEn: 'Home', icon: 'home', href: '/' },
      { labelVi: 'Lịch', labelEn: 'Calendar', icon: 'calendar', href: '/calendar' },
      { labelVi: 'Trực tiếp', labelEn: 'Live', icon: 'live', href: '/live' },
      { labelVi: 'Báo cáo', labelEn: 'Reports', icon: 'file', href: '/reports' },
      { labelVi: 'Thêm', labelEn: 'More', icon: 'menu', action: 'more' },
    ]
  } else if (pathname.startsWith('/staffing') || pathname.startsWith('/swaps')) {
    items = [
      { labelVi: 'Tổng quan', labelEn: 'Home', icon: 'home', href: '/' },
      { labelVi: 'Lịch', labelEn: 'Calendar', icon: 'calendar', href: '/calendar' },
      { labelVi: 'Điều phối', labelEn: 'Staffing', icon: 'users', href: '/staffing' },
      { labelVi: 'Đổi ca', labelEn: 'Swaps', icon: 'swap', href: '/swaps' },
      { labelVi: 'Thêm', labelEn: 'More', icon: 'menu', action: 'more' },
    ]
  } else if (pathname.startsWith('/profile') || pathname.startsWith('/notifications') || pathname.startsWith('/settings')) {
    items = [
      { labelVi: 'Tổng quan', labelEn: 'Home', icon: 'home', href: '/' },
      { labelVi: 'Ca trực', labelEn: 'Shifts', icon: 'users', href: '/shifts' },
      { labelVi: 'Thông báo', labelEn: 'Alerts', icon: 'bell', href: '/notifications' },
      { labelVi: 'Hồ sơ', labelEn: 'Profile', icon: 'person', href: '/profile' },
      { labelVi: 'Thêm', labelEn: 'More', icon: 'menu', action: 'more' },
    ]
  } else if (pathname === '/') {
    items = [
      { labelVi: 'Tổng quan', labelEn: 'Home', icon: 'home', href: '/' },
      { labelVi: 'Lịch', labelEn: 'Calendar', icon: 'calendar', href: '/calendar' },
      { labelVi: 'Ca trực', labelEn: 'Shifts', icon: 'users', href: '/shifts' },
      { labelVi: 'Thông báo', labelEn: 'Alerts', icon: 'bell', href: '/notifications' },
      { labelVi: 'Thêm', labelEn: 'More', icon: 'menu', action: 'more' },
    ]
  } else if (role === 'Member') {
    items = [
      { labelVi: 'Hôm nay', labelEn: 'Today', icon: 'home', href: '/calendar' },
      { labelVi: 'Lịch của tôi', labelEn: 'My shifts', icon: 'calendar', href: '/calendar?tab=mine' },
      { labelVi: 'Chấm công', labelEn: 'Attendance', icon: 'check', href: '/calendar?tab=attendance' },
      { labelVi: 'Thông báo', labelEn: 'Alerts', icon: 'info', href: '/notifications' },
      { labelVi: 'Thêm', labelEn: 'More', icon: 'menu', action: 'more' },
    ]
  } else if (role === 'Leader') {
    items = [
      { labelVi: 'Tổng quan', labelEn: 'Home', icon: 'home', href: '/' },
      { labelVi: 'Lịch', labelEn: 'Calendar', icon: 'calendar', href: '/calendar' },
      { labelVi: 'Điều phối', labelEn: 'Staffing', icon: 'users', href: '/staffing' },
      { labelVi: 'Trực tiếp', labelEn: 'Live', icon: 'live', href: '/live' },
      { labelVi: 'Thêm', labelEn: 'More', icon: 'menu', action: 'more' },
    ]
  } else {
    items = [
      { labelVi: 'Tổng quan', labelEn: 'Home', icon: 'home', href: '/' },
      { labelVi: 'Lịch', labelEn: 'Calendar', icon: 'calendar', href: '/calendar' },
      { labelVi: 'Trực tiếp', labelEn: 'Live', icon: 'live', href: '/live' },
      { labelVi: 'Cần xử lý', labelEn: 'Shortages', icon: 'alert', href: '/staffing' },
      { labelVi: 'Thêm', labelEn: 'More', icon: 'menu', action: 'more' },
    ]
  }

  return (
    <nav className="mobile-nav" id="mobileNav" aria-label={language === 'en' ? 'Mobile navigation' : 'Điều hướng trên điện thoại'}>
      {items.map(item => {
        const label = language === 'en' ? item.labelEn : item.labelVi
        if (item.action === 'more') {
          return (
            <button key={label} type="button" onClick={onOpenMenuDrawer}>
              <V40HtmlIcon name={item.icon} />
              {label}
            </button>
          )
        }
        const href = item.href ?? '/'
        const active = href.includes('tab=')
          ? pathname === '/calendar' && href.endsWith(`tab=${tab}`)
          : pathname === href
        return (
          <button key={href + label} type="button" onClick={() => router.push(href)} aria-current={active ? 'page' : undefined}>
            <V40HtmlIcon name={item.icon} />
            {label}
          </button>
        )
      })}
    </nav>
  )
}
