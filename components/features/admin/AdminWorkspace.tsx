'use client'

import Link from 'next/link'
import * as React from 'react'
import {
  ArrowRight,
  BookOpenCheck,
  Boxes,
  Building2,
  ClipboardList,
  FileStack,
  Layers,
  Megaphone,
  Search,
  ShieldCheck,
  UserCog,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation, type TranslationKey } from '@/lib/i18n'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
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

  return <section className="z adm31 space-y-4" data-testid="admin-workspace" data-route-readiness="ready" aria-label={t('adminWorkspaceTitle')}>
    <div className="zhead">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1>{t('adminWorkspaceTitle')}</h1>
          <span className="zt">{t('adminWorkspaceEyebrow')}</span>
        </div>
        <p className="text-xs text-[#64748b]">{t('adminWorkspaceDescription')}</p>
      </div>
      <div className="zactions flex-wrap">
        <Link href="/maintenance" className="zb inline-flex items-center no-underline">{t('adminSystemMaintenanceTitle')}</Link>
        <Link href="/rules" className="zb pri inline-flex items-center no-underline">{t('adminOpsRulesTitle')}</Link>
      </div>
    </div>

    <div className="zkpis grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="zk">
        <div className="flex items-center justify-between"><span>{t('adminWorkspaceTitle')}</span><Layers className="h-4 w-4 text-blue-600" /></div>
        <strong>{items.length}</strong>
        <small>Admin control hubs</small>
      </div>
      <div className="zk">
        <div className="flex items-center justify-between"><span>{t('adminReferenceGroup')}</span><Building2 className="h-4 w-4 text-emerald-600" /></div>
        <strong>{items.filter(i => i.group === 'reference').length}</strong>
        <small>Brands, Campaigns, Platforms, SKU</small>
      </div>
      <div className="zk">
        <div className="flex items-center justify-between"><span>{t('adminResourcesGroup')}</span><FileStack className="h-4 w-4 text-amber-600" /></div>
        <strong>{items.filter(i => i.group === 'resources').length}</strong>
        <small>Storage & Studio Coordinator</small>
      </div>
      <div className="zk">
        <div className="flex items-center justify-between"><span>{t('adminAccessGroup')}</span><ShieldCheck className="h-4 w-4 text-purple-600" /></div>
        <strong>{items.filter(i => i.group === 'access').length}</strong>
        <small>Staff, RBAC, Rules, Audit</small>
      </div>
    </div>

    <section className="v40-card grid gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_220px_auto] sm:items-end" aria-label={t('filters')}>
      <label className="grid gap-1 text-sm font-medium" htmlFor="admin-workspace-search">
        {t('search')}
        <span className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input id="admin-workspace-search" className="pl-9" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('adminSearchPlaceholder')} /></span>
      </label>
      <label className="grid gap-1 text-sm font-medium" htmlFor="admin-workspace-group">{t('filters')}
        <select id="admin-workspace-group" className="h-10 rounded-md border bg-background px-3 text-sm" value={group} onChange={event => setGroup(event.target.value as typeof group)}>
          <option value="all">{t('all')}</option>
          <option value="reference">{t('adminReferenceGroup')}</option>
          <option value="resources">{t('adminResourcesGroup')}</option>
          <option value="access">{t('adminAccessGroup')}</option>
        </select>
      </label>
      <Button type="button" variant="outline" onClick={() => { setSearch(''); setGroup('all') }}>{t('resetFilters')}</Button>
    </section>

    {filteredItems.length === 0 ? <section className="zp"><div className="p-6 text-sm text-muted-foreground" role="status">{t('adminNoResults')}</div></section>
      : (['reference', 'resources', 'access'] as const).filter(section => group === 'all' || group === section).map(section => {
        const sectionItems = filteredItems.filter(item => item.group === section)
        if (!sectionItems.length) return null
        return <section key={section} className="space-y-3" aria-labelledby={`admin-group-${section}`}>
          <h2 id={`admin-group-${section}`} className="text-base font-semibold">{t(groupTitle[section])}</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {sectionItems.map(item => {
              const Icon = item.icon
              const content = <div className="flex h-full gap-3 p-4 sm:p-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="flex items-start justify-between gap-2"><span className="font-semibold text-foreground">{t(item.title)}</span>{item.state === 'pending' && <span className="shrink-0 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-900">{t('adminDependencyPending')}</span>}</span>
                  <span className="block text-sm leading-5 text-muted-foreground">{t(item.description)}</span>
                  {item.href && <span className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-blue-700">{t('openWorkspace')}<ArrowRight className="h-4 w-4" aria-hidden="true" /></span>}
                </span>
              </div>
              return item.href ? <Link key={item.id} href={item.href} className="block rounded-[9px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600" data-testid={`admin-link-${item.id}`}><section className="zp v40-card h-full transition-colors hover:border-[#93c5fd] hover:bg-[#fafcff]">{content}</section></Link>
                : <section key={item.id} className="zp h-full border-dashed" data-testid={`admin-pending-${item.id}`} aria-disabled="true">{content}</section>
            })}
          </div>
        </section>
      })}
  </section>
}
