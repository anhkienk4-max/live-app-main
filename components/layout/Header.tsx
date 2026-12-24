'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { GlobalSearch } from '@/components/features/search/GlobalSearch'
import { NotificationCenter } from '@/components/features/notifications/NotificationCenter'
import { useTranslation } from '@/lib/i18n'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { resolveSystemPermission } from '@/lib/permissions'
import { filterNav, getNavigationForRole, NAVIGATION_GROUPS } from '@/lib/ui/role-ux'
import { primaryShellNavigation, resolveActiveNavigation } from './shellConfig'
import { NavigationDrawer } from './NavigationDrawer'
import { AccountMenu } from './AccountMenu'
import { useShellPreferences, type ShellDensity } from './ShellPreferencesContext'
import { V40IconMenu } from '@/components/v40/V40Icons'

function MobileNavMenu() {
  const pathname = usePathname()
  const search = useSearchParams()
  const { t } = useTranslation()
  const { currentUser, capabilities, effectivePermissions } = useWorkforceCapabilities()
  const roleNav = primaryShellNavigation(filterNav(getNavigationForRole(resolveSystemPermission(currentUser)), currentUser, capabilities, effectivePermissions ?? null))
  const activeHref = resolveActiveNavigation(roleNav, pathname, search)

  return (
    <NavigationDrawer
      menuId="mobile"
      items={roleNav}
      activeHref={activeHref}
      trigger={
        <button type="button" className="btn icon ghost mobile-menu" aria-label={t('navMain')}>
          <V40IconMenu />
        </button>
      }
    />
  )
}

interface HeaderProps {
  user?: {
    email?: string
    user_metadata?: {
      full_name?: string
      avatar_url?: string
    }
  }
}

export function Header({ user }: HeaderProps) {
  const { language, setLanguage, t } = useTranslation()
  const { density, setDensity } = useShellPreferences()
  const pathname = usePathname()
  const search = useSearchParams()
  const { currentUser, capabilities, effectivePermissions } = useWorkforceCapabilities()
  const roleNav = primaryShellNavigation(filterNav(getNavigationForRole(resolveSystemPermission(currentUser)), currentUser, capabilities, effectivePermissions ?? null))
  const activeHref = resolveActiveNavigation(roleNav, pathname, search)
  const activeItem = roleNav.find(item => item.href === activeHref)
  const activeGroup = activeItem ? NAVIGATION_GROUPS.find(g => g.id === activeItem.group) : undefined
  const sectionLabel = t(activeGroup?.labelKey ?? NAVIGATION_GROUPS[0].labelKey)
  const pageLabel = activeItem ? t((activeItem.labelKey ?? activeItem.name.toLowerCase()) as Parameters<typeof t>[0]) : t('dashboard')

  return (
    <header id="top" data-testid="production-topbar" className="top">
      <div className="top-left">
        <MobileNavMenu />
        <GlobalSearch />
        <div className="breadcrumbs only-mobile">
          <span>{sectionLabel}&nbsp; / &nbsp;</span>
          <b>{pageLabel}</b>
        </div>
      </div>

      <div className="top-right">
        <select
          id="v40-density-select"
          data-testid="density-switcher"
          value={density}
          onChange={(e) => setDensity(e.target.value as ShellDensity)}
          aria-label={language === 'vi' ? 'Mật độ giao diện' : 'Display density'}
          title={language === 'vi' ? 'Mật độ giao diện' : 'Display density'}
          className="zdensity"
        >
          <option value="compact">Compact</option>
          <option value="standard">Standard</option>
          <option value="comfortable">Comfortable</option>
        </select>

        <button
          type="button"
          onClick={() => setLanguage(language === 'en' ? 'vi' : 'en')}
          aria-label={t('language')}
          title={language === 'en' ? 'Chuyển sang Tiếng Việt' : 'Switch to English'}
          data-testid="language-toggle"
          className="btn ghost lang36"
        >
          {language === 'en' ? 'EN / VI' : 'VI / EN'}
        </button>

        <NotificationCenter />

        <AccountMenu placement="header" user={user} />
      </div>
    </header>
  )
}
