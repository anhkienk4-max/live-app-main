'use client'

import { useEffect, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { BottomNav } from './BottomNav'
import { ShellPreferencesProvider, useShellPreferences } from './ShellPreferencesContext'
import { cn } from '@/lib/utils'

function resolveScreenName(pathname: string): string {
  return pathname.split('/').filter(Boolean)[0] || 'home'
}

function ShellFrame({ children, user }: { children: ReactNode; user?: Parameters<typeof Header>[0]['user'] }) {
  const { density, railCollapsed } = useShellPreferences()
  const pathname = usePathname() || '/'
  const screen = resolveScreenName(pathname)

  useEffect(() => {
    const body = document.body
    if (density === 'compact') body.dataset.density = 'small'
    else delete body.dataset.density
    body.dataset.screen = screen
    body.classList.toggle('nav-collapsed', railCollapsed)
    return () => { body.classList.remove('nav-collapsed') }
  }, [density, railCollapsed, screen])

  return (
    <div
      data-testid="production-app-shell"
      data-shell="persistent"
      data-density={density}
      data-nav-collapsed={railCollapsed ? 'true' : 'false'}
      data-screen={screen}
      className={cn('ada-v40-app ada-pwa-shell', railCollapsed && 'nav-collapsed')}
    >
      <Sidebar />
      <div className="shell flex h-dvh min-w-0 flex-col overflow-hidden">
        <Header user={user} />
        <main id="main" data-testid="production-main-content" className="min-w-0 flex-1 overflow-y-auto pb-24 md:pb-4">
          {children}
        </main>
        <BottomNav />
      </div>
    </div>
  )
}

export function ProductionAppShell({ children, user }: { children: ReactNode; user?: Parameters<typeof Header>[0]['user'] }) {
  return (
    <ShellPreferencesProvider>
      <ShellFrame user={user}>{children}</ShellFrame>
    </ShellPreferencesProvider>
  )
}
