'use client'

import { Button } from '@/components/ui/button'
import { GlobalSearch } from '@/components/features/search/GlobalSearch'
import { NotificationCenter } from '@/components/features/notifications/NotificationCenter'
import { useTranslation } from '@/lib/i18n'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { resolveSystemPermission } from '@/lib/permissions'
import { filterNav, getNavigationForRole } from '@/lib/ui/role-ux'
import { usePathname, useSearchParams } from 'next/navigation'
import { primaryShellNavigation, resolveActiveNavigation } from './shellConfig'
import { Menu } from 'lucide-react'
import { NavigationDrawer } from './NavigationDrawer'
import { AccountMenu } from './AccountMenu'
import { AdaBrand } from '@/components/branding/AdaBrand'
import { useShellPreferences, type ShellDensity } from './ShellPreferencesContext'

function MobileNavMenu() {
  const pathname = usePathname()
  const search = useSearchParams()
  const { t } = useTranslation()
  const { currentUser, capabilities, effectivePermissions } = useWorkforceCapabilities()
  const roleNav = primaryShellNavigation(filterNav(getNavigationForRole(resolveSystemPermission(currentUser)), currentUser, capabilities, effectivePermissions ?? null))
  const activeHref = resolveActiveNavigation(roleNav, pathname, search)

  return <div className="mr-1.5 hidden md:flex lg:hidden">
    <NavigationDrawer menuId="tablet" items={roleNav} activeHref={activeHref} trigger={<Button variant="ghost" size="icon" aria-label={t('navMain')}><Menu className="h-5 w-5" /></Button>} />
  </div>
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

  return (
    <header data-testid="production-topbar" className="ada-header sticky top-0 z-40 h-[49px] shrink-0 border-b border-[#e2e8f0] bg-white">
      <div className="px-3 sm:px-[22px]">
        <div className="flex h-[48px] items-center justify-between gap-2 sm:gap-3">
          {/* Left: tablet drawer + compact wordmark on <1024px */}
          <div className="flex items-center lg:hidden">
            <MobileNavMenu />
            <AdaBrand inverse compact className="ada-header__brand" />
          </div>

          {/* One responsive search instance preserves the shared keyboard shortcut. */}
          <div className="min-w-0 flex-1"><GlobalSearch /></div>

          {/* Right cluster: Density Switcher + VI/EN + Bell + Account */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <label className="sr-only" htmlFor="v40-density-select">{language === 'vi' ? 'Mật độ hiển thị' : 'Display density'}</label>
            <select
              id="v40-density-select"
              data-testid="density-switcher"
              value={density}
              onChange={(e) => setDensity(e.target.value as ShellDensity)}
              aria-label={language === 'vi' ? 'Mật độ hiển thị' : 'Display density'}
              className="hidden h-[32px] rounded-[6px] border border-[#d6e0ec] bg-white px-2 text-[12px] font-medium text-[#334155] hover:border-[#a4bce2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 sm:inline-block"
            >
              <option value="standard">Standard</option>
              <option value="compact">{language === 'vi' ? 'Gọn (Compact)' : 'Compact'}</option>
            </select>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setLanguage(language === 'en' ? 'vi' : 'en')}
              aria-label={t('language')}
              data-testid="language-toggle"
              className="h-9 min-w-[44px] px-2 text-[12px] font-semibold text-[#334155] hover:bg-slate-100"
            >
              VI / EN
            </Button>

            <NotificationCenter />

            <AccountMenu placement="header" user={user} />
          </div>
        </div>
      </div>
    </header>
  )
}
