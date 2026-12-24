'use client'

import { Menu } from 'lucide-react'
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
          <Menu aria-hidden="true" />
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
  const pageLabel = activeItem ? t((activeItem.labelKey ?? activeItem.name.toLowerCase()) as Parameters<typeof t>[0]) : t('calendar')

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
        <label className="sr-only" htmlFor="v40-density-select">{language === 'vi' ? 'Mật độ hiển thị' : 'Display density'}</label>
        <select
          id="v40-density-select"
          data-testid="density-switcher"
          value={density}
          onChange={(e) => setDensity(e.target.value as ShellDensity)}
          aria-label={language === 'vi' ? 'Mật độ hiển thị' : 'Display density'}
          className="zdensity"
        >
          <option value="compact">{language === 'vi' ? 'Gọn (Small)' : 'Small'}</option>
          <option value="standard">{language === 'vi' ? 'Mặc định (Normal)' : 'Normal'}</option>
          <option value="comfortable">{language === 'vi' ? 'Rộng (Large)' : 'Large'}</option>
        </select>

        <button
          type="button"
          onClick={() => setLanguage(language === 'en' ? 'vi' : 'en')}
          aria-label={t('language')}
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
