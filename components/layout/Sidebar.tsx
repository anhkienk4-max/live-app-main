'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { ChevronDown, ChevronsLeft, ChevronsRight, Lock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useTranslation } from '@/lib/i18n'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { resolveSystemPermission } from '@/lib/permissions'
import { filterNav, getNavigationForRole, groupNavigation } from '@/lib/ui/role-ux'
import { primaryShellNavigation, resolveActiveNavigation } from './shellConfig'
import { AccountMenu } from './AccountMenu'
import { useShellPreferences } from './ShellPreferencesContext'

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
    <aside
      data-testid="production-sidebar"
      className={cn(
        'hidden shrink-0 flex-col bg-[#102a43] text-[#dce8f3] transition-[width] duration-150 lg:flex',
        railCollapsed ? 'w-[64px]' : 'w-[224px]'
      )}
    >
      <div
        data-testid="production-sidebar-brand"
        className={cn(
          'flex shrink-0 items-center text-white',
          railCollapsed ? 'h-[65px] flex-col justify-center gap-1 px-2 py-2' : 'h-[65px] gap-2.5 px-[18px]'
        )}
      >
        <svg className="h-[30px] w-[30px] shrink-0" viewBox="0 0 36 35" aria-hidden="true">
          <path fill="#4285ff" d="m17 2 5 7-14 24H0z" />
          <path fill="#b9d3fa" d="m22 11 14 22h-9l-9-15z" />
          <path fill="#2756ad" d="m16 3 1-1 5 7-4 7-5-7z" />
        </svg>
        {!railCollapsed && (
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[15px] font-bold tracking-tight text-white">ADA OPS</div>
            <div className="truncate text-[12px] font-semibold text-[#e8f1ff]">Livestream</div>
          </div>
        )}
        <button
          type="button"
          onClick={toggleRailCollapsed}
          data-testid="sidebar-collapse-toggle"
          aria-label={language === 'vi' ? (railCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng') : (railCollapsed ? 'Expand sidebar' : 'Collapse sidebar')}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#dce8f3] hover:bg-[#1d3c58] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          {railCollapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
        </button>
      </div>

      <nav
        className="min-h-0 flex-1 overflow-y-auto px-[9px] py-2"
        style={{ scrollbarWidth: 'thin', scrollbarColor: '#486581 transparent' }}
        aria-label={t('navMain')}
      >
        {groupNavigation(navigation).map(group => {
          const isOverview = group.id === 'overview'
          const expanded = isOverview || preferencesKey !== storageKey || !collapsed.includes(group.id)
          return (
            <section
              key={group.id}
              className={cn(!isOverview && 'mt-[10px] border-t border-[#2a435a] pt-[9px]')}
            >
              {!isOverview && !railCollapsed && (
                <button
                  type="button"
                  disabled={preferencesKey !== storageKey}
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={expanded}
                  aria-controls={'sidebar-group-' + group.id}
                  className="mb-1 flex min-h-[28px] w-full items-center justify-between gap-2 rounded px-2.5 text-left text-[12px] font-bold text-[#eef5fb] hover:bg-[#1d3c58]/60 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                >
                  <span>{t(group.labelKey)}</span>
                  <ChevronDown aria-hidden="true" className={cn('h-3.5 w-3.5 shrink-0 transition-transform', !expanded && '-rotate-90')} />
                </button>
              )}
              <div id={'sidebar-group-' + group.id} hidden={!expanded}>
                {group.items.map((item) => {
                  const active = item.href === activeHref
                  const Icon = item.icon
                  const label = item.labelKey ? t(item.labelKey as Parameters<typeof t>[0]) : t(item.name.toLowerCase() as Parameters<typeof t>[0]) || item.name
                  const isRestricted = item.accessStatus === 'restricted' || item.accessStatus === 'unavailable' || item.accessStatus === 'pending'
                  const accessLabel = item.accessStatus === 'read_only' ? t('readOnly') : isRestricted ? t('accessRestricted') : label
                  return (
                    <div key={item.name + item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? 'page' : undefined}
                        title={railCollapsed ? label : label + ' (' + accessLabel + ')'}
                        data-testid={'sidebar-' + item.name.toLowerCase().replace(/s+/g, '-')}
                        data-access-status={item.accessStatus || 'available'}
                        className={cn(
                          'mb-0.5 flex min-h-[32px] items-center rounded-[6px] text-[13px] transition-colors',
                          railCollapsed ? 'justify-center px-0' : 'justify-between gap-2.5 px-2.5 py-1.5',
                          active ? 'bg-[#2563eb] font-semibold text-white' : 'font-normal text-[#dce8f3] hover:bg-[#1d3c58] hover:text-white',
                          isRestricted && !active && 'text-[#9fb3c8] opacity-85'
                        )}
                      >
                        <div className={cn('flex min-w-0 items-center', railCollapsed ? 'justify-center' : 'gap-2.5')}>
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {!railCollapsed && <span className="truncate">{label}</span>}
                        </div>
                        {!railCollapsed && isRestricted && (
                          <span title={accessLabel} className="shrink-0 text-[#9fb3c8]" aria-label={accessLabel}>
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                        )}
                      </Link>
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })}
      </nav>
      <div data-testid="production-sidebar-profile" className="shrink-0">
        <AccountMenu placement="sidebar" collapsed={railCollapsed} />
      </div>
    </aside>
  )
}
