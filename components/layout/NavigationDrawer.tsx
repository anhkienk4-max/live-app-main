'use client'

import * as React from 'react'
import Link from 'next/link'
import { useTranslation } from '@/lib/i18n'
import { groupNavigation, type NavItem } from '@/lib/ui/role-ux'
import { AccountMenu } from './AccountMenu'
import { V40AdaMark, V40IconClose, V40IconLock, V40RouteIcon } from '@/components/v40/V40Icons'

export function NavigationDrawer({
  items,
  activeHref,
  trigger,
  menuId = 'drawer',
}: {
  items: NavItem[]
  activeHref: string | undefined
  trigger: React.ReactElement<{ onClick?: React.MouseEventHandler }>
  menuId?: string
}) {
  const [open, setOpen] = React.useState(false)
  const { t } = useTranslation()

  React.useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const triggerWithOpen = React.cloneElement(trigger, {
    onClick: (e: React.MouseEvent) => {
      trigger.props.onClick?.(e)
      setOpen(true)
    },
  })

  return (
    <>
      {triggerWithOpen}
      {open && (
        <div
          className="v40-drawer-backdrop"
          data-testid={`v40-nav-drawer-${menuId}`}
          role="dialog"
          aria-modal="true"
          aria-label={t('navMain')}
          onClick={(e) => { if (e.target === e.currentTarget) setOpen(false) }}
        >
          <aside className="v40-drawer-rail">
            <div className="brand">
              <V40AdaMark />
              <span>
                ADA OPS
                <small>Livestream</small>
              </span>
              <button
                type="button"
                className="rail-close"
                aria-label={t('close')}
                onClick={() => setOpen(false)}
              >
                <V40IconClose />
              </button>
            </div>
            <nav aria-label={t('navMain')} style={{ flex: 1 }}>
              {groupNavigation(items).map(group => (
                <div key={group.id} className={group.id === 'overview' ? 'overview-link' : 'rail-section'}>
                  {group.id !== 'overview' && (
                    <div className="rail-caption">
                      <span>{t(group.labelKey)}</span>
                    </div>
                  )}
                  {group.items.map(item => {
                    const active = item.href === activeHref
                    const label = item.labelKey ? t(item.labelKey as Parameters<typeof t>[0]) : t(item.name.toLowerCase() as Parameters<typeof t>[0]) || item.name
                    const isRestricted = item.accessStatus === 'restricted' || item.accessStatus === 'unavailable' || item.accessStatus === 'pending'
                    return (
                      <Link
                        key={item.name + item.href}
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => setOpen(false)}
                        data-access-status={item.accessStatus || 'available'}
                        className={`nav-item${active ? ' active' : ''}${isRestricted && !active ? ' nav-restricted' : ''}`}
                      >
                        <V40RouteIcon href={item.href} />
                        <span>{label}</span>
                        {isRestricted && <V40IconLock className="v40-nav-lock" />}
                      </Link>
                    )
                  })}
                </div>
              ))}
            </nav>
            <div className="rail-foot">
              <AccountMenu placement="sidebar" />
            </div>
          </aside>
        </div>
      )}
    </>
  )
}
