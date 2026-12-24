'use client'

import * as React from 'react'
import Link from 'next/link'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'
import { getAuthMode, getSupabasePublicConfig } from '@/lib/auth/authMode'
import { clearLocalSession } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/client'
import { resolveSystemPermission } from '@/lib/permissions'
import { useToast } from '@/components/ui/toast'
import { useShellPreferences } from './ShellPreferencesContext'
import {
  V40IconChevronDown,
  V40IconClose,
  V40IconSliders,
  V40IconUser,
} from '@/components/v40/V40Icons'

export type AccountMenuUser = {
  email?: string
  user_metadata?: {
    full_name?: string
    avatar_url?: string
  }
}

export function AccountMenu({ placement, user }: { placement: 'header' | 'sidebar'; user?: AccountMenuUser }) {
  const { language, t } = useTranslation()
  const { railCollapsed } = useShellPreferences()
  const { currentUser, clearIdentity } = useCurrentUser()
  const { toast } = useToast()
  const [open, setOpen] = React.useState(false)
  const [signingOut, setSigningOut] = React.useState(false)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const [pos, setPos] = React.useState<{ top?: number; bottom?: number; left?: number; right?: number }>({})

  const displayUser = currentUser
    ? { email: currentUser.email, full_name: currentUser.full_name, avatar_url: currentUser.avatar_url }
    : user
      ? { email: user.email, full_name: user.user_metadata?.full_name, avatar_url: user.user_metadata?.avatar_url }
      : undefined
  const name = displayUser?.full_name || displayUser?.email || t('profile')
  const email = displayUser?.email || ''
  const avatarUrl = displayUser?.avatar_url
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0])
    .join('')
    .toUpperCase() || 'OP'
  const isCollapsed = placement === 'sidebar' && railCollapsed
  const systemPermission = currentUser ? resolveSystemPermission(currentUser) : null
  const roleLabel = systemPermission === 'admin' ? 'Admin' : systemPermission === 'leader' ? 'Leader' : systemPermission === 'member' ? 'Member' : ''

  const updatePos = React.useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect()
    if (!rect) return
    if (placement === 'header') {
      setPos({ top: rect.bottom + 8, right: Math.max(12, window.innerWidth - rect.right) })
    } else {
      setPos({ bottom: Math.max(12, window.innerHeight - rect.top + 8), left: Math.max(12, rect.left) })
    }
  }, [placement])

  React.useEffect(() => {
    if (!open) return
    updatePos()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onClick)
    window.addEventListener('resize', updatePos)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onClick)
      window.removeEventListener('resize', updatePos)
    }
  }, [open, updatePos])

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

  const avatar = (
    <span className="av5-avatar small">
      {avatarUrl ? (
        <img src={avatarUrl} alt={name} style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }} />
      ) : (
        initials
      )}
    </span>
  )

  return (
    <div className={placement === 'sidebar' ? 'v40-pop-anchor sidebar-anchor' : 'v40-pop-anchor'}>
      {placement === 'header' ? (
        <button
          ref={triggerRef}
          type="button"
          className="av5-header-account"
          aria-label={t('profile')}
          aria-expanded={open}
          data-testid="user-menu-btn"
          onClick={() => setOpen(v => !v)}
        >
          {avatar}
          <span>
            <b>{name}</b>
            <small>{roleLabel}</small>
          </span>
          <V40IconChevronDown />
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          className="av5-rail-account"
          aria-label={t('profile')}
          aria-expanded={open}
          data-testid="sidebar-account-trigger"
          onClick={() => setOpen(v => !v)}
        >
          {avatar}
          {!isCollapsed && (
            <>
              <div>
                <b>{name}</b>
                <small data-testid="sidebar-system-permission">{roleLabel}</small>
              </div>
              <V40IconChevronDown />
            </>
          )}
        </button>
      )}

      {open && (
        <section
          ref={panelRef}
          role="dialog"
          aria-label={t('profile')}
          className="v40-pop-panel"
          style={{ ...pos, width: 'min(268px, calc(100vw - 24px))' }}
        >
          <div className="v40-pop-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
              {avatar}
              <div style={{ minWidth: 0 }}>
                <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</b>
                {email && (
                  <small style={{ display: 'block', color: '#64748b', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {email}
                  </small>
                )}
              </div>
            </div>
            <button type="button" className="btn icon ghost small" aria-label={t('close')} onClick={() => setOpen(false)}>
              <V40IconClose />
            </button>
          </div>
          <div className="v40-pop-body">
            <Link href="/profile" className="v40-pop-item" onClick={() => setOpen(false)}>
              <V40IconUser />
              <span>{t('profile')}</span>
            </Link>
            <Link href="/settings" className="v40-pop-item" onClick={() => setOpen(false)}>
              <V40IconSliders />
              <span>{t('settings')}</span>
            </Link>
          </div>
          <div className="v40-pop-foot">
            <button
              type="button"
              data-testid="signout-btn"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              className="v40-pop-item danger"
            >
              <V40IconClose />
              <span>{signingOut ? (language === 'vi' ? 'Đang đăng xuất...' : 'Signing out...') : t('signOut')}</span>
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
