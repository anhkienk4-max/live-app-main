'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Menu } from 'lucide-react'
import { useTranslation } from '@/lib/i18n'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { resolveSystemPermission } from '@/lib/permissions'
import { filterNav, getNavigationForRole, mobilePrimaryNavigation } from '@/lib/ui/role-ux'
import { primaryShellNavigation, resolveActiveNavigation } from './shellConfig'
import { NavigationDrawer } from './NavigationDrawer'

export function BottomNav() {
  const pathname = usePathname()
  const search = useSearchParams()
  const { t } = useTranslation()
  const { currentUser, capabilities, effectivePermissions } = useWorkforceCapabilities()
  const roleNav = primaryShellNavigation(filterNav(getNavigationForRole(resolveSystemPermission(currentUser)), currentUser, capabilities, effectivePermissions ?? null))
  const activeHref = resolveActiveNavigation(roleNav, pathname, search)
  const primaryNav = mobilePrimaryNavigation(roleNav)
  const moreActive = !!activeHref && !primaryNav.some(item => item.href === activeHref)

  return (
    <nav id="mobileNav" data-testid="production-bottom-nav" className="mobile-nav" aria-label={t('navMain')}>
      {primaryNav.map(item => {
        const active = activeHref === item.href
        const Icon = item.icon
        const label = t((item.shortLabelKey ?? item.labelKey ?? item.name.toLowerCase()) as Parameters<typeof t>[0])
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            title={label}
            data-testid={'nav-' + item.name.toLowerCase()}
          >
            <Icon aria-hidden="true" />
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
            <Menu aria-hidden="true" />
            <span>{t('moreMenu')}</span>
          </button>
        }
      />
    </nav>
  )
}
