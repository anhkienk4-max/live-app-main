'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslation } from '@/lib/i18n'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { resolveSystemPermission } from '@/lib/permissions'
import { filterNav, getNavigationForRole, groupNavigation, type NavItem } from '@/lib/ui/role-ux'
import { primaryShellNavigation, resolveActiveNavigation } from './shellConfig'
import { AccountMenu } from './AccountMenu'
import { useShellPreferences } from './ShellPreferencesContext'
import {
  V40AdaMark,
  V40IconChevronDown,
  V40IconChevronsLeft,
  V40IconChevronsRight,
  V40IconLock,
  V40RouteIcon,
} from '@/components/v40/V40Icons'

function renderNavLink(
  item: NavItem,
  activeHref: string | undefined,
  railCollapsed: boolean,
  t: ReturnType<typeof useTranslation>['t']
) {
  const active = item.href === activeHref
  const label = item.labelKey ? t(item.labelKey as Parameters<typeof t>[0]) : t(item.name.toLowerCase() as Parameters<typeof t>[0]) || item.name
  const isRestricted = item.accessStatus === 'restricted' || item.accessStatus === 'unavailable' || item.accessStatus === 'pending'
  const accessLabel = item.accessStatus === 'read_only' ? t('readOnly') : isRestricted ? t('accessRestricted') : label
  return (
    <Link
      key={item.name + item.href}
      href={item.href}
      aria-current={active ? 'page' : undefined}
      title={railCollapsed ? label : `${label} (${accessLabel})`}
      data-testid={'sidebar-' + item.name.toLowerCase().replace(/\s+/g, '-')}
      data-access-status={item.accessStatus || 'available'}
      className={`nav-item${active ? ' active' : ''}${isRestricted && !active ? ' nav-restricted' : ''}`}
    >
      <V40RouteIcon href={item.href} />
      <span>{label}</span>
      {!railCollapsed && isRestricted && (
        <V40IconLock className="v40-nav-lock" aria-label={accessLabel} />
      )}
    </Link>
  )
}

export function Sidebar() {
  const pathname = usePathname()
  const search = useSearchParams()
  const { language, t } = useTranslation()
  const { railCollapsed, toggleRailCollapsed } = useShellPreferences()
  const { currentUser, capabilities, effectivePermissions } = useWorkforceCapabilities()
  const permission = resolveSystemPermission(currentUser)
  const navigation = primaryShellNavigation(filterNav(getNavigationForRole(permission), currentUser, capabilities, effectivePermissions ?? null))
  const activeHref = resolveActiveNavigation(navigation, pathname, search)
  const [collapsed, setCollapsed] = useState<string[]>([])
  const [preferencesKey, setPreferencesKey] = useState('')
  const storageKey = 'ops.navigation.groups:' + (currentUser?.id ?? '') + ':' + permission
  const activeGroup = navigation.find(item => item.href === activeHref)?.group

  useEffect(() => {
    let value: string[] = []
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
      if (Array.isArray(parsed)) value = parsed.filter((id): id is string => typeof id === 'string')
    } catch { /* Menu preferences are optional. */ }
    const frame = requestAnimationFrame(() => { setCollapsed(value.filter(id => id !== activeGroup)); setPreferencesKey(storageKey) })
    return () => cancelAnimationFrame(frame)
  }, [storageKey, activeGroup, activeHref])

  const toggleGroup = (id: string) => {
    const next = collapsed.includes(id) ? collapsed.filter(value => value !== id) : [...collapsed, id]
    setCollapsed(next)
    try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* Storage can be disabled. */ }
  }

  return (
    <aside id="rail" data-testid="production-sidebar" className="rail" aria-label={t('navMain')}>
      <div className="brand" data-testid="production-sidebar-brand">
        <V40AdaMark />
        <span>
          ADA OPS
          <small>Livestream</small>
        </span>
        <button
          type="button"
          onClick={toggleRailCollapsed}
          data-testid="sidebar-collapse-toggle"
          aria-label={language === 'vi' ? (railCollapsed ? 'Mở rộng điều hướng' : 'Thu gọn điều hướng') : (railCollapsed ? 'Expand sidebar' : 'Collapse sidebar')}
          className="rail-close"
        >
          {railCollapsed ? <V40IconChevronsRight /> : <V40IconChevronsLeft />}
        </button>
      </div>

      <nav aria-label={t('navMain')}>
        {groupNavigation(navigation).map(group => {
          const isOverview = group.id === 'overview'
          const expanded = isOverview || preferencesKey !== storageKey || !collapsed.includes(group.id)
          if (isOverview) {
            return (
              <div key={group.id} className="overview-link">
                {group.items.map(item => renderNavLink(item, activeHref, railCollapsed, t))}
              </div>
            )
          }
          return (
            <div key={group.id} className="rail-section">
              <button
                type="button"
                className="rail-caption"
                disabled={preferencesKey !== storageKey}
                onClick={() => toggleGroup(group.id)}
                aria-expanded={expanded}
                aria-controls={'sidebar-group-' + group.id}
              >
                <span>{t(group.labelKey)}</span>
                <V40IconChevronDown />
              </button>
              <div id={'sidebar-group-' + group.id} hidden={!expanded}>
                {group.items.map(item => renderNavLink(item, activeHref, railCollapsed, t))}
              </div>
            </div>
          )
        })}
      </nav>

      <div className="rail-foot" data-testid="production-sidebar-profile">
        <AccountMenu placement="sidebar" />
      </div>
    </aside>
  )
}
