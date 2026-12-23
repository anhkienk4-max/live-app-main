'use client'

import type { ReactNode } from 'react'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { BottomNav } from './BottomNav'
import { ShellPreferencesProvider, useShellPreferences } from './ShellPreferencesContext'

function ShellFrame({ children, user }: { children: ReactNode; user?: Parameters<typeof Header>[0]['user'] }) {
  const { density, railCollapsed } = useShellPreferences()
  return (
    <div
      data-testid="production-app-shell"
      data-shell="persistent"
      data-density={density}
      data-nav-collapsed={railCollapsed ? 'true' : 'false'}
      className="ada-pwa-shell flex h-dvh min-w-0 overflow-hidden bg-[#f6f8fb] text-[#0f172a]"
    >
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Header user={user} />
        <main data-testid="production-main-content" className="min-w-0 flex-1 overflow-y-auto px-3 pb-24 sm:px-[22px] md:pb-8">{children}</main>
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
