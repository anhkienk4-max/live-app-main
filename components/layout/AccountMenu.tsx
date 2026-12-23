'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ChevronDown, LogOut, Settings, UserRound } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslation } from '@/lib/i18n'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useToast } from '@/components/ui/toast'
import { createClient } from '@/lib/supabase/client'
import { getAuthMode, getSupabasePublicConfig } from '@/lib/auth/authMode'
import { clearLocalSession } from '@/lib/auth/session'
import { resolveSystemPermission } from '@/lib/permissions'
import { useShellPreferences } from './ShellPreferencesContext'

export function AccountMenu({
  placement,
  user,
}: {
  placement: 'header' | 'sidebar'
  user?: { email?: string; user_metadata?: { full_name?: string; avatar_url?: string } }
}) {
  const { t } = useTranslation()
  const { railCollapsed } = useShellPreferences()
  const { currentUser, clearIdentity } = useCurrentUser()
  const { toast } = useToast()
  const [signingOut, setSigningOut] = useState(false)
  const displayUser = currentUser
    ? { email: currentUser.email, full_name: currentUser.full_name, avatar_url: currentUser.avatar_url }
    : user
      ? { email: user.email, full_name: user.user_metadata?.full_name, avatar_url: user.user_metadata?.avatar_url }
      : undefined
  const name = displayUser?.full_name || displayUser?.email || t('profile')
  const avatarUrl = displayUser?.avatar_url
  const initials = name.slice(0, 2).toUpperCase() || 'OP'
  const isCollapsed = placement === 'sidebar' && railCollapsed

  const handleSignOut = async () => {
    setSigningOut(true)
    try {
      if (getAuthMode() === 'mock' || !getSupabasePublicConfig()) {
        clearIdentity()
        window.location.replace('/login?reason=signed_out')
        return
      }
      const signedOut = await clearLocalSession(createClient())
      if (!signedOut) {
        toast({ title: t('signOutFailed'), description: t('tryAgain'), variant: 'destructive' })
        setSigningOut(false)
        return
      }
      clearIdentity()
      window.location.replace('/login?reason=signed_out')
    } catch {
      toast({ title: t('signOutFailed'), description: t('tryAgain'), variant: 'destructive' })
      setSigningOut(false)
    }
  }

  const systemPermission = currentUser ? resolveSystemPermission(currentUser) : null

  const avatar = (
    <span className="av5-avatar small">
      {avatarUrl ? (
        <img src={avatarUrl} alt={name} className="h-full w-full rounded-full object-cover" />
      ) : (
        initials
      )}
    </span>
  )

  return (
    <DropdownMenu>
      {placement === 'header' ? (
        <DropdownMenuTrigger render={<button type="button" className="av5-header-account" aria-label={t('profile')} data-testid="user-menu-btn" />}>
          {avatar}
          <span>
            <b>{name}</b>
            <small className="capitalize">{systemPermission}</small>
          </span>
          <ChevronDown aria-hidden="true" />
        </DropdownMenuTrigger>
      ) : (
        <DropdownMenuTrigger render={<button type="button" className="av5-rail-account" aria-label={t('profile')} data-testid="sidebar-account-trigger" />}>
          {avatar}
          {!isCollapsed && (
            <>
              <div>
                <b>{name}</b>
                <small data-testid="sidebar-system-permission" className="capitalize">
                  {systemPermission}
                </small>
              </div>
              <ChevronDown aria-hidden="true" />
            </>
          )}
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent className="w-56" align={placement === 'sidebar' ? 'start' : 'end'} side={placement === 'sidebar' ? 'top' : 'bottom'}>
        <DropdownMenuGroup>
          <DropdownMenuLabel className="py-2 font-normal">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="truncate text-sm font-medium text-foreground">{name}</span>
              <span className="truncate text-xs text-muted-foreground">{displayUser?.email}</span>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem render={<Link href="/profile" />} data-testid="account-profile-link">
            <UserRound className="mr-2 h-4 w-4" aria-hidden="true" />
            <span>{t('profile')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href="/settings" />} data-testid="account-settings-link">
            <Settings className="mr-2 h-4 w-4" aria-hidden="true" />
            <span>{t('settings')}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void handleSignOut()} disabled={signingOut} data-testid="signout-btn">
            <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
            <span>{t('signOut')}</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
