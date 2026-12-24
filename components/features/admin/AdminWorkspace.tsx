'use client'

import Link from 'next/link'
import * as React from 'react'
import {
  BookOpenCheck,
  Boxes,
  Building2,
  ClipboardList,
  FileStack,
  Layers,
  Megaphone,
  ShieldCheck,
  UserCog,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation, type TranslationKey } from '@/lib/i18n'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'

type WorkspaceGroup = 'reference' | 'resources' | 'access'
type WorkspaceItem = {
  id: string
  group: WorkspaceGroup
  title: TranslationKey
  description: TranslationKey
  href?: string
  icon: LucideIcon
  state: 'ready' | 'pending'
}

const items: WorkspaceItem[] = [
  { id: 'brands', group: 'reference', title: 'adminBrandsTitle', description: 'adminBrandsDescription', href: '/brands', icon: Building2, state: 'ready' },
  { id: 'campaigns', group: 'reference', title: 'adminCampaignsTitle', description: 'adminCampaignsDescription', href: '/campaigns', icon: Megaphone, state: 'ready' },
  { id: 'platforms', group: 'reference', title: 'adminPlatformsTitle', description: 'adminPlatformsDescription', href: '/platforms', icon: Boxes, state: 'ready' },
  { id: 'products', group: 'reference', title: 'adminProductsTitle', description: 'adminProductsDescription', href: '/brand-catalog', icon: BookOpenCheck, state: 'ready' },
  { id: 'resources', group: 'resources', title: 'adminResourcesTitle', description: 'adminResourcesDescription', href: '/storage', icon: FileStack, state: 'ready' },
  { id: 'studio-coordinator', group: 'resources', title: 'adminStudioCoordinatorTitle', description: 'adminStudioCoordinatorDescription', href: '/resources', icon: Layers, state: 'ready' },
  { id: 'staff', group: 'access', title: 'adminStaffTitle', description: 'adminStaffDescription', href: '/staff', icon: Users, state: 'ready' },
  { id: 'role-defaults', group: 'access', title: 'adminRoleDefaultsTitle', description: 'adminRoleDefaultsDescription', href: '/settings?tab=system', icon: ShieldCheck, state: 'ready' },
  { id: 'account-overrides', group: 'access', title: 'adminAccountOverridesTitle', description: 'adminAccountOverridesDescription', href: '/settings?tab=accountPermissions', icon: UserCog, state: 'ready' },
  { id: 'ops-rules', group: 'access', title: 'adminOpsRulesTitle', description: 'adminOpsRulesDescription', href: '/rules', icon: BookOpenCheck, state: 'ready' },
  { id: 'system-maintenance', group: 'access', title: 'adminSystemMaintenanceTitle', description: 'adminSystemMaintenanceDescription', href: '/maintenance', icon: Wrench, state: 'ready' },
  { id: 'audit', group: 'access', title: 'adminAuditTitle', description: 'adminAuditDescription', href: '/audit', icon: ClipboardList, state: 'ready' },
]

const groupTitle: Record<WorkspaceGroup, TranslationKey> = {
  reference: 'adminReferenceGroup',
  resources: 'adminResourcesGroup',
  access: 'adminAccessGroup',
}

export function AdminWorkspace() {
  const { t } = useTranslation()
  const { currentUser, authIdentity, loading } = useCurrentUser()
  const identityKey = `${authIdentity?.auth_user_id ?? ''}:${currentUser?.id ?? ''}:${currentUser?.system_permission ?? ''}`
  const [authorization, setAuthorization] = React.useState<{ state: 'checking' | 'allowed' | 'denied' | 'error'; identityKey: string; retry: number }>({ state: 'checking', identityKey: '', retry: -1 })
  const [search, setSearch] = React.useState('')
  const [group, setGroup] = React.useState<'all' | WorkspaceGroup>('all')
  const [retry, setRetry] = React.useState(0)

  React.useEffect(() => {
    if (loading) return
    const controller = new AbortController()
    void fetch('/api/admin/workspace', { cache: 'no-store', credentials: 'same-origin', signal: controller.signal })
      .then(response => {
        if (response.status === 401 || response.status === 403) {
          setAuthorization({ state: 'denied', identityKey, retry })
          return
        }
        if (!response.ok) throw new Error('ADMIN_WORKSPACE_UNAVAILABLE')
        return response.json().then(result => {
          setAuthorization({ state: result?.ok === true ? 'allowed' : 'denied', identityKey, retry })
        })
      })
      .catch(() => {
        if (!controller.signal.aborted) setAuthorization({ state: 'error', identityKey, retry })
      })
    const handleIdentityChange = () => {
      setRetry(value => value + 1)
    }
    window.addEventListener('livestream-ops-current-user-change', handleIdentityChange)
    return () => {
      controller.abort()
      window.removeEventListener('livestream-ops-current-user-change', handleIdentityChange)
    }
  }, [identityKey, loading, retry])

  const normalizedSearch = search.trim().toLocaleLowerCase()
  const filteredItems = items.filter(item => {
    const matchesGroup = group === 'all' || item.group === group
    const matchesText = !normalizedSearch || `${t(item.title)} ${t(item.description)}`.toLocaleLowerCase().includes(normalizedSearch)
    return matchesGroup && matchesText
  })

  const authorizationState = authorization.identityKey === identityKey && authorization.retry === retry
    ? authorization.state
    : 'checking'
  if (authorizationState !== 'allowed') {
    const denied = authorizationState === 'denied'
    return <section className="mx-auto max-w-6xl space-y-4 p-4 md:p-6" data-testid="admin-workspace-gate" data-route-readiness={authorizationState === 'checking' ? 'pending' : 'error'} aria-label={t('adminWorkspaceTitle')}>
      <h1 className="text-2xl font-semibold">{t('adminWorkspaceTitle')}</h1>
      {authorizationState === 'checking' ? <p role="status" className="rounded-lg border p-4 text-sm text-muted-foreground">{t('adminCheckingAccess')}</p>
        : denied ? (
          <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900" data-testid="admin-access-denied-box">
            <p role="alert" className="font-medium">{t('adminAccessDenied')}</p>
            <p className="text-xs text-amber-800/80">Khu vực dành riêng cho Quản trị viên (Admin). Bạn có thể quay lại trang chủ.</p>
            <Link href="/" className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), "bg-white hover:bg-amber-100/60 border-amber-300")}>
              Về trang chủ
            </Link>
          </div>
        )
          : <div className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900"><p role="alert">{t('adminAccessError')}</p><Button className="mt-3" variant="outline" onClick={() => setRetry(value => value + 1)}>{t('tryAgain')}</Button></div>}
    </section>
  }

  return <section className="z long-exempt12" data-testid="admin-workspace" data-route-readiness="ready" aria-label={t('adminWorkspaceTitle')}>
    <div className="zhead">
      <h1>{t('adminWorkspaceTitle')}</h1>
      <div className="zactions">
        <Link href="/maintenance" className="zb">{t('adminSystemMaintenanceTitle')}</Link>
        <Link href="/rules" className="zb pri">{t('adminOpsRulesTitle')}</Link>
      </div>
    </div>

    <div className="admin-page31">
      <div className="admin-filters31">
        <input
          id="admin-workspace-search"
          type="search"
          value={search}
          onChange={event => setSearch(event.target.value)}
          placeholder={t('adminSearchPlaceholder')}
          aria-label={t('search')}
        />
        <button type="button" className="zb" onClick={() => { setSearch(''); setGroup('all') }}>{t('resetFilters')}</button>
      </div>

      <div className="ztabs" role="group" aria-label={t('filters')}>
        {([
          ['all', t('all')],
          ['reference', t('adminReferenceGroup')],
          ['resources', t('adminResourcesGroup')],
          ['access', t('adminAccessGroup')],
        ] as const).map(([id, label]) => (
          <button key={id} type="button" className={group === id ? 'zb on' : 'zb'} aria-pressed={group === id} onClick={() => setGroup(id)}>
            {label}
          </button>
        ))}
      </div>

      <div className="admin-kpi31">
        <button type="button" className="admin-stat31" onClick={() => setGroup('all')}>
          <span>{t('adminWorkspaceTitle')}</span>
          <strong>{items.length}</strong>
          <small>Không gian quản trị</small>
        </button>
        <button type="button" className="admin-stat31" onClick={() => setGroup('reference')}>
          <span>{t('adminReferenceGroup')}</span>
          <strong>{items.filter(i => i.group === 'reference').length}</strong>
          <small>Thương hiệu, chiến dịch, sàn, SKU</small>
        </button>
        <button type="button" className="admin-stat31 amber" onClick={() => setGroup('resources')}>
          <span>{t('adminResourcesGroup')}</span>
          <strong>{items.filter(i => i.group === 'resources').length}</strong>
          <small>Kho file & Điều phối Studio</small>
        </button>
        <button type="button" className="admin-stat31" onClick={() => setGroup('access')}>
          <span>{t('adminAccessGroup')}</span>
          <strong>{items.filter(i => i.group === 'access').length}</strong>
          <small>Nhân sự, quyền, quy tắc, kiểm toán</small>
        </button>
      </div>

      {filteredItems.length === 0 ? (
        <section className="zp"><div className="zempty" role="status">{t('adminNoResults')}</div></section>
      ) : (
        (['reference', 'resources', 'access'] as const)
          .filter(section => group === 'all' || group === section)
          .map(section => {
            const sectionItems = filteredItems.filter(item => item.group === section)
            if (!sectionItems.length) return null
            return (
              <section key={section} className="admin-section31" aria-labelledby={`admin-group-${section}`}>
                <h2 id={`admin-group-${section}`}>{t(groupTitle[section])}</h2>
                <div className="admin-cards31">
                  {sectionItems.map(item => {
                    const Icon = item.icon
                    return (
                      <article key={item.id} className="zp flex flex-col justify-between gap-3" data-testid={item.href ? `admin-card-${item.id}` : `admin-pending-${item.id}`}>
                        <div className="flex items-start gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eff6ff] text-[#2563eb]">
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-[13.5px] text-[#0f172a]">{t(item.title)}</div>
                            <p className="zn" style={{ marginTop: 2 }}>{t(item.description)}</p>
                          </div>
                        </div>
                        <div className="zl">
                          {item.href ? (
                            <Link href={item.href} className="zb pri" data-testid={`admin-link-${item.id}`}>
                              {t('openWorkspace') || 'Mở không gian'}
                            </Link>
                          ) : (
                            <span className="zt amber">{t('adminDependencyPending')}</span>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>
            )
          })
      )}
    </div>
  </section>
}
