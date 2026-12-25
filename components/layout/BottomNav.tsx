'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslation } from '@/lib/i18n'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { resolveSystemPermission } from '@/lib/permissions'
import { filterNav, getNavigationForRole, mobilePrimaryNavigation } from '@/lib/ui/role-ux'
import { primaryShellNavigation, resolveActiveNavigation } from './shellConfig'
import { NavigationDrawer } from './NavigationDrawer'
import { V40IconMenu, V40RouteIcon } from '@/components/v40/V40Icons'

export function BottomNav() {
  const pathname = usePathname()
  const search = useSearchParams()
  const { t, language } = useTranslation()
  const { currentUser, capabilities, effectivePermissions } = useWorkforceCapabilities()
  const roleNav = primaryShellNavigation(filterNav(getNavigationForRole(resolveSystemPermission(currentUser)), currentUser, capabilities, effectivePermissions ?? null))
  const activeHref = resolveActiveNavigation(roleNav, pathname, search)
  const routes: Record<string, string[]> = {
    '/': ['/', '/calendar', '/shifts', '/notifications'],
    '/profile': ['/', '/shifts', '/notifications', '/profile'],
    '/notifications': ['/', '/shifts', '/notifications', '/profile'],
    '/resources': ['/analytics', '/storage', '/brand-catalog', '/live'],
    '/swaps': ['/', '/calendar', '/staffing', '/swaps'],
  }
  const preferred = process.env.NEXT_PUBLIC_V40_DEMO === 'true' ? routes[pathname] : undefined
  const primaryNav = preferred
    ? [...new Set([...preferred, ...mobilePrimaryNavigation(roleNav).map(item => item.href)])]
      .flatMap(href => roleNav.filter(item => item.href === href)).slice(0, 4)
    : mobilePrimaryNavigation(roleNav)
  const shortNames: Record<string, string> = {
    '/calendar': 'Lịch', '/staffing': 'Điều phối', '/brand-catalog': 'Sản phẩm', '/live': 'Live',
  }
  const moreActive = !!activeHref && !primaryNav.some(item => item.href === activeHref)

  return (
    <nav id="mobileNav" data-testid="production-bottom-nav" className="mobile-nav" aria-label={t('navMain')}>
      {primaryNav.map(item => {
        const active = activeHref === item.href
        const label = (preferred && language === 'vi' && shortNames[item.href]) || t((item.shortLabelKey ?? item.labelKey ?? item.name.toLowerCase()) as Parameters<typeof t>[0])
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            title={label}
            data-testid={'nav-' + item.name.toLowerCase()}
          >
            <V40RouteIcon href={item.href} />
            <span>{label}</span>
          </Link>
        )
      })}
      <NavigationDrawer
        items={roleNav}
        activeHref={activeHref}
        trigger={
          <button
            type="button"
            data-testid="nav-menu-more"
            aria-label={t('moreMenu')}
            aria-current={moreActive ? 'page' : undefined}
          >
            <V40IconMenu />
            <span>{t('moreMenu')}</span>
          </button>
        }
      />
    </nav>
  )
}
