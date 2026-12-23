'use client'

import * as React from 'react'
import { Eye, LayoutGrid, List, Pencil, Plus, Power, PowerOff } from 'lucide-react'
import { brandService, campaignService, platformService, userService } from '@/lib/services/dataService'
import { Brand, Campaign, Platform, User } from '@/lib/types/database.types'
import { hasPermission } from '@/lib/permissions'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'
import { AlertDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Column, DataTable } from '@/components/ui/data-table'
import { useToast } from '@/components/ui/toast'
import { BrandDetailDialog } from './BrandDetailDialog'
import { BrandFormDialog } from './BrandFormDialog'
import { BrandLogo } from './BrandLogo'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { usePagedList } from '@/lib/hooks/usePagedList'
import { HistoryPagination } from '@/components/ui/history-pagination'
import { Input } from '@/components/ui/input'
import { PageLoadError } from '@/components/ui/page-load-error'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { operationalReferenceIdentity } from '@/lib/services/operationalReferences'
import { V40PageHeader } from '@/components/ui/v40/V40Primitives'

export function BrandList() {
  const { currentUser } = useCurrentUser()
  const referenceKey = currentUser ? operationalReferenceIdentity(currentUser) : ''
  const [loadedReferenceKey, setLoadedReferenceKey] = React.useState('')
  const referenceVersion = React.useRef(0)
  const { t } = useTranslation()
  const { toast } = useToast()

  const [campaigns, setCampaigns] = React.useState<Campaign[]>([])
  const [platforms, setPlatforms] = React.useState<Platform[]>([])
  const [users, setUsers] = React.useState<User[]>([])

  const [loadError, setLoadError] = React.useState<unknown>(null)
  const [selectedBrand, setSelectedBrand] = React.useState<Brand | null>(null)
  const [detailBrand, setDetailBrand] = React.useState<Brand | null>(null)
  const [statusTarget, setStatusTarget] = React.useState<Brand | null>(null)
  const [formOpen, setFormOpen] = React.useState(false)
  const [viewMode, setViewMode] = React.useState<'grid' | 'table'>('grid')
  const [search, setSearch] = React.useState('')
  const list = usePagedList(brandService, 'brands', { search }, viewMode === 'grid' ? 10 : 20)
  const { items: brands, loading } = list
  const changeView = (value: 'grid' | 'table') => {
    setViewMode(value)
    list.setPageSize(value === 'grid' ? 10 : 20)
  }

  const loadData = React.useCallback(async (signal?: AbortSignal) => {
    if (!referenceKey || signal?.aborted) return
    const request = ++referenceVersion.current
    setLoadedReferenceKey('')
    setLoadError(null)
    try {
      const [loadedCampaigns, loadedPlatforms, loadedUsers] = await withReadDeadline(() => Promise.all([
        campaignService.getAll(), platformService.getAll(), userService.getAll(),
      ]), 30_000, signal)
      if (signal?.aborted || request !== referenceVersion.current) return
      setCampaigns(loadedCampaigns); setPlatforms(loadedPlatforms); setUsers(loadedUsers)
      setLoadedReferenceKey(referenceKey)
    } catch (error) {
      if (!signal?.aborted && request === referenceVersion.current) setLoadError(error)
    }
  }, [referenceKey])
  React.useEffect(() => {
    const controller = new AbortController()
    const frame = requestAnimationFrame(() => { void loadData(controller.signal) })
    return () => { cancelAnimationFrame(frame); controller.abort(); referenceVersion.current++ }
  }, [loadData])
  const refreshBrands = list.reload
  const canManage = Boolean(currentUser && hasPermission(currentUser, 'brands.manage'))
  const edit = (brand: Brand) => { setSelectedBrand(brand); setFormOpen(true) }
  const toggleStatus = async () => {
    if (!statusTarget) return
    if (!canManage) return
    const status = statusTarget.status === 'inactive' ? 'active' : 'inactive'
    await brandService.update(statusTarget.id, { status })
    toast({ title: t('success'), description: t(status === 'active' ? 'activate' : 'deactivate'), variant: 'success' })
    setStatusTarget(null)
    await refreshBrands()
  }
  const actions = (brand: Brand) => <div className="flex gap-1"><Button variant="ghost" size="icon" aria-label={t('viewDetails')} onClick={() => setDetailBrand(brand)}><Eye className="h-4 w-4" /></Button>{canManage && <><Button variant="ghost" size="icon" aria-label={t('edit')} onClick={() => edit(brand)}><Pencil className="h-4 w-4" /></Button><Button variant="ghost" size="icon" aria-label={t(brand.status === 'inactive' ? 'activate' : 'deactivate')} onClick={() => setStatusTarget(brand)}>{brand.status === 'inactive' ? <Power className="h-4 w-4 text-green-600" /> : <PowerOff className="h-4 w-4 text-amber-600" />}</Button></>}</div>
  const columns: Column<Brand>[] = [
    { header: t('brand'), accessor: row => <div className="flex items-center gap-3"><BrandLogo brandId={row.id} brandName={row.name} logoUrl={row.logo_url} size={40} className="rounded border" /><div><p className="font-medium">{row.name}</p><p className="text-xs text-muted-foreground">{row.category || '—'}</p></div></div> },
    { header: t('status'), accessor: row => t(row.status || 'active') },
    { header: t('lastUpdated'), accessor: row => new Date(row.updated_at).toLocaleDateString() },
    { header: t('actions'), accessor: actions },
  ]

  if (loadError || list.error) return <PageLoadError error={loadError || list.error} onRetry={() => { void loadData(); void list.reload() }} />
  if (loading || !referenceKey || loadedReferenceKey !== referenceKey) return <ContentSkeleton />
  return <>
    <V40PageHeader
      title={t('brandKnowledge')}
      subtitle={t('description')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-[7px] border border-[#e2e8f0] bg-white p-0.5">
            <Button variant={viewMode === 'grid' ? 'default' : 'ghost'} size="icon" aria-label="Grid view" onClick={() => changeView('grid')}><LayoutGrid className="h-4 w-4" /></Button>
            <Button variant={viewMode === 'table' ? 'default' : 'ghost'} size="icon" aria-label="Table view" onClick={() => changeView('table')}><List className="h-4 w-4" /></Button>
          </div>
          {canManage && <Button onClick={() => { setSelectedBrand(null); setFormOpen(true) }}><Plus className="mr-2 h-4 w-4" />{t('create')} {t('brand')}</Button>}
        </div>
      }
    />
    {viewMode === 'grid' && <Input className="mb-3 bg-white" value={search} aria-label={t('search')} placeholder={t('search')} onChange={event => { setSearch(event.target.value); list.reset() }} />}
    {viewMode === 'table' ? <div className="v40-card p-3"><DataTable data={brands} columns={columns} pagination={{ loading: list.refreshing, page: list.page, pageSize: list.pageSize, total: list.total, onPageChange: list.setPage, onPageSizeChange: list.setPageSize }} search={search} onSearch={value => { setSearch(value); list.reset() }} searchPlaceholder={`${t('search')} ${t('brands')}`} /></div> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{brands.map(brand => <Card key={brand.id} className="v40-card"><CardContent className="space-y-4 pt-5"><div className="flex items-start justify-between"><BrandLogo brandId={brand.id} brandName={brand.name} logoUrl={brand.logo_url} size={64} className="rounded-lg" />{actions(brand)}</div><div><h3 className="text-lg font-semibold text-[#0f172a]">{brand.name}</h3><p className="text-sm text-muted-foreground">{brand.category || '—'} · {t(brand.status || 'active')}</p></div><p className="line-clamp-3 text-sm">{brand.description || '—'}</p><Button className="w-full" variant="outline" onClick={() => setDetailBrand(brand)}>{t('viewDetails')}</Button></CardContent></Card>)}</div>}
    {viewMode === 'grid' && <HistoryPagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} />}
    <BrandFormDialog open={formOpen} onOpenChange={setFormOpen} brand={selectedBrand} onSuccess={refreshBrands} />
    {detailBrand && <BrandDetailDialog open brand={detailBrand} campaigns={campaigns} platforms={platforms} users={users} onOpenChange={open => !open && setDetailBrand(null)} onEdit={() => { edit(detailBrand); setDetailBrand(null) }} />}
    <AlertDialog open={Boolean(statusTarget)} onOpenChange={open => !open && setStatusTarget(null)} title={`${t(statusTarget?.status === 'inactive' ? 'activate' : 'deactivate')} ${t('brand')}`} description={statusTarget?.name || ''} onConfirm={toggleStatus} confirmText={t(statusTarget?.status === 'inactive' ? 'activate' : 'deactivate')} variant={statusTarget?.status === 'inactive' ? 'default' : 'destructive'} />
  </>
}
