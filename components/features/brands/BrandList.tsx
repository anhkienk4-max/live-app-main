'use client'

import * as React from 'react'
import { Eye, Pencil, Plus, Power, PowerOff } from 'lucide-react'
import { brandService, campaignService, platformService, userService } from '@/lib/services/dataService'
import { Brand, Campaign, Platform, User } from '@/lib/types/database.types'
import { hasPermission } from '@/lib/permissions'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { useTranslation } from '@/lib/i18n'
import { AlertDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Column, DataTable } from '@/components/ui/data-table'
import { useToast } from '@/components/ui/toast'
import { BrandDetailDialog } from './BrandDetailDialog'
import { BrandFormDialog } from './BrandFormDialog'
import { BrandLogo } from './BrandLogo'
import { ContentSkeleton } from '@/components/ui/content-skeleton'
import { usePagedList } from '@/lib/hooks/usePagedList'
import { HistoryPagination } from '@/components/ui/history-pagination'
import { PageLoadError } from '@/components/ui/page-load-error'
import { withReadDeadline } from '@/lib/services/boundedReadQueue'
import { operationalReferenceIdentity } from '@/lib/services/operationalReferences'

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
  const [viewMode, setViewMode] = React.useState<'grid' | 'table'>('table')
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
  return <div className="z long-exempt12">
    <div className="zhead">
      <h1>{t('brands') || 'Thương hiệu'}</h1>
      <div className="zactions">
        {canManage && (
          <button type="button" className="zb pri" onClick={() => { setSelectedBrand(null); setFormOpen(true) }}>
            <Plus aria-hidden="true" /> {t('create')} {t('brand')}
          </button>
        )}
      </div>
    </div>
    <div className="brandPage32">
      <div className="controls32">
        <input type="search" value={search} aria-label={t('search')} placeholder="Tìm tên, danh mục…" onChange={event => { setSearch(event.target.value); list.reset() }} />
        <button type="button" className="zb" onClick={() => { setSearch(''); list.reset() }}>Đặt lại</button>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" className={viewMode === 'table' ? 'zb on' : 'zb'} aria-label="Table view" onClick={() => changeView('table')}>Bảng</button>
          <button type="button" className={viewMode === 'grid' ? 'zb on' : 'zb'} aria-label="Grid view" onClick={() => changeView('grid')}>Lưới</button>
        </div>
      </div>
      <div className="ztabs"><button type="button" className="zb on">Danh sách ({list.total})</button></div>
      <div className="layout32">
        <section className="list32">
          {viewMode === 'table' ? (
            <DataTable data={brands} columns={columns} pagination={{ loading: list.refreshing, page: list.page, pageSize: list.pageSize, total: list.total, onPageChange: list.setPage, onPageSizeChange: list.setPageSize }} search={search} onSearch={value => { setSearch(value); list.reset() }} searchPlaceholder={`${t('search')} ${t('brands')}`} />
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {brands.map(brand => (
                <section key={brand.id} className="zp">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between"><BrandLogo brandId={brand.id} brandName={brand.name} logoUrl={brand.logo_url} size={48} className="rounded-lg" />{actions(brand)}</div>
                    <div><h3 className="font-semibold text-[#0f172a]">{brand.name}</h3><p className="zn" style={{ margin: 0 }}>{brand.category || '—'} · {t(brand.status || 'active')}</p></div>
                    <p className="line-clamp-2 text-xs text-slate-600">{brand.description || '—'}</p>
                    <button type="button" className="zb w-full" onClick={() => setDetailBrand(brand)}>{t('viewDetails')}</button>
                  </div>
                </section>
              ))}
            </div>
          )}
          {viewMode === 'grid' && <HistoryPagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} />}
        </section>
      </div>
    </div>
    <BrandFormDialog open={formOpen} onOpenChange={setFormOpen} brand={selectedBrand} onSuccess={refreshBrands} />
    {detailBrand && <BrandDetailDialog open brand={detailBrand} campaigns={campaigns} platforms={platforms} users={users} onOpenChange={open => !open && setDetailBrand(null)} onEdit={() => { edit(detailBrand); setDetailBrand(null) }} />}
    <AlertDialog open={Boolean(statusTarget)} onOpenChange={open => !open && setStatusTarget(null)} title={`${t(statusTarget?.status === 'inactive' ? 'activate' : 'deactivate')} ${t('brand')}`} description={statusTarget?.name || ''} onConfirm={toggleStatus} confirmText={t(statusTarget?.status === 'inactive' ? 'activate' : 'deactivate')} variant={statusTarget?.status === 'inactive' ? 'default' : 'destructive'} />
  </div>
}
