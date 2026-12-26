'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
import type {
  V40Brand,
  V40Campaign,
  V40Platform,
} from '@/lib/v40-frontend/contracts'
import {
  useV40Mutation,
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import {
  V40_AS_OF_MINUTES,
  V40_DEMO_DAY,
} from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import {
  formatDateVn,
  formatMinutesHm,
  formatVnd,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import {
  V40BrandMark,
  V40Dialog,
  V40Empty,
  V40MainFrame,
  V40PlatformBadge,
} from '../common/V40Primitives'

// ============================================================================
// 24. BRANDS (/brands)
// ============================================================================
export function V40BrandsScreen() {
  const router = useRouter()
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role === 'Admin' || role === 'Leader'

  const [statusFilter, setStatusFilter] = React.useState<'' | V40Brand['status']>('')
  const [search, setSearch] = React.useState('')
  const [viewMode, setViewMode] = React.useState<'table' | 'grid'>('table')
  const [selected, setSelected] = React.useState<V40Brand | null>(null)
  const [modalOpen, setModalOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<V40Brand | null>(null)
  const [form, setForm] = React.useState({
    code: '',
    name: '',
    shortCode: '',
    colorHex: '#2563eb',
    bgHex: '#eff6ff',
    status: 'active' as V40Brand['status'],
    ownerName: '',
  })

  const brandsQuery = useV40Query(ds => ds.listBrands(), [])
  const upsertMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.upsertBrand>[0]) => ds.upsertBrand(input),
  )

  const brands = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return (brandsQuery.data ?? [])
      .filter(b => !statusFilter || b.status === statusFilter)
      .filter(b => !q || `${b.code} ${b.name} ${b.shortCode}`.toLowerCase().includes(q))
  }, [brandsQuery.data, search, statusFilter])

  const openModal = (b: V40Brand | null) => {
    setEditing(b)
    setForm(
      b
        ? {
            code: b.code,
            name: b.name,
            shortCode: b.shortCode,
            colorHex: b.colorHex,
            bgHex: b.bgHex,
            status: b.status,
            ownerName: b.ownerName ?? '',
          }
        : {
            code: '',
            name: '',
            shortCode: '',
            colorHex: '#2563eb',
            bgHex: '#eff6ff',
            status: 'active',
            ownerName: 'Admin',
          },
    )
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canManage) return
    const res = await upsertMut.execute({
      id: editing?.id,
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      shortCode: form.shortCode.trim().toUpperCase() || form.code.trim().slice(0, 3).toUpperCase(),
      colorHex: form.colorHex,
      bgHex: form.bgHex,
      status: form.status,
      ownerName: form.ownerName.trim() || null,
      logoUrl: editing?.logoUrl ?? null,
    })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể lưu thương hiệu.', 'Save brand failed.'), 'error')
      return
    }
    showToast(t(`Đã lưu thương hiệu ${res.data.name}.`, `Saved brand ${res.data.name}.`), 'success')
    setModalOpen(false)
    setSelected(res.data)
    await brandsQuery.retry()
  }

  const exportBrands = () => {
    const rows = brands.map(b => ({
      'Mã': b.code,
      'Tên': b.name,
      'Viết tắt': b.shortCode,
      'Trạng thái': b.status,
      'Số ca': b.linkedShiftsCount,
      'Chiến dịch': b.linkedCampaignsCount,
      'Số SKU': b.linkedSkusCount,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Brands')
    XLSX.writeFile(wb, `ADA_OPS_ThuongHieu_${V40_DEMO_DAY}.xlsx`)
    showToast(t('Đã xuất danh sách thương hiệu.', 'Exported brands Excel.'), 'success')
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Thương hiệu', 'Brands')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · {role}
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Thương hiệu', 'Brands')}
      contentTestId="v40-brands-screen"
    >
      <div className="z long-exempt12">
        <div className="zhead">
          <h1>{t('Thương hiệu', 'Brands')}</h1>
          <span style={{ flex: 1 }} />
          <div className="zactions">
            <button type="button" className="zb" onClick={exportBrands}>
              <V40HtmlIcon name="download" /> {t('Xuất Excel', 'Export')}
            </button>
            {canManage && (
              <button type="button" className="zb pri" onClick={() => openModal(null)}>
                <V40HtmlIcon name="plus" /> {t('Thêm thương hiệu', 'Add Brand')}
              </button>
            )}
          </div>
        </div>
        <div className="brandPage32 p32">

      <div className="controls32">
        <input
          type="search"
          className="control"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={t('Tìm tên, mã thương hiệu…', 'Search brand name, code…')}
        />
        <select aria-label={t('Trạng thái', 'Status')} className="control" value={statusFilter} onChange={e => setStatusFilter(e.target.value as '' | V40Brand['status'])}>
          <option value="">{t('Mọi trạng thái', 'All statuses')}</option>
          <option value="active">active</option>
          <option value="draft">draft</option>
          <option value="inactive">inactive</option>
          <option value="archived">archived</option>
        </select>
        <div className="group" role="group">
          <button type="button" aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')}>{t('Bảng', 'Table')}</button>
          <button type="button" aria-pressed={viewMode === 'grid'} onClick={() => setViewMode('grid')}>{t('Lưới', 'Grid')}</button>
        </div>
      </div>

      <div className={`layout32 ${selected ? 'chosen32' : ''}`} style={{ marginTop: 12 }}>
        <section className="list32">
          {brands.length === 0 ? (
            <V40Empty title={t('Chưa có thương hiệu', 'No brands found')} hint={t('Thử xóa bộ lọc.', 'Clear filters.')} />
          ) : viewMode === 'grid' ? (
            <div className="ztiles">
              {brands.map(b => (
                <button key={b.id} type="button" className="zthumb" style={{ textAlign: 'left', padding: 12 }} onClick={() => setSelected(b)}>
                  <V40BrandMark brandName={b.name} />
                  <div><b>{b.name}</b></div>
                  <small>{b.code} · {b.linkedShiftsCount} {t('ca', 'shifts')}</small>
                </button>
              ))}
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Thương hiệu', 'Brand')}</th>
                    <th>{t('Mã', 'Code')}</th>
                    <th>{t('Ca liên kết', 'Shifts')}</th>
                    <th>{t('Chiến dịch', 'Campaigns')}</th>
                    <th>SKU</th>
                    <th>{t('Trạng thái', 'Status')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {brands.map(b => (
                    <tr key={b.id} onClick={() => setSelected(b)} style={{ cursor: 'pointer' }}>
                      <td><V40BrandMark brandName={b.name} size="mini" /> <strong>{b.name}</strong></td>
                      <td>{b.code}</td>
                      <td>{b.linkedShiftsCount}</td>
                      <td>{b.linkedCampaignsCount}</td>
                      <td>{b.linkedSkusCount}</td>
                      <td><span className={`tag ${b.status === 'active' ? 'green' : 'amber'}`}>{b.status}</span></td>
                      <td>
                        {canManage && (
                          <button type="button" className="btn small" onClick={e => { e.stopPropagation(); openModal(b) }}>
                            {t('Sửa', 'Edit')}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {selected && (
          <aside className="zdetail" style={{ padding: 14 }}>
            <div className="line17">
              <h3>{selected.name}</h3>
              <button type="button" className="btn small" onClick={() => setSelected(null)}>×</button>
            </div>
            <div className="stack" style={{ marginTop: 10 }}>
              <small>{t('Mã:', 'Code:')} {selected.code} ({selected.shortCode})</small>
              <small>{t('Phụ trách:', 'Owner:')} {selected.ownerName || '—'}</small>
              <small>{t('Số ca / Chiến dịch / SKU:', 'Links:')} {selected.linkedShiftsCount} / {selected.linkedCampaignsCount} / {selected.linkedSkusCount}</small>
              <div className="row wrap inline">
                <button type="button" className="btn small" onClick={() => router.push('/brand-catalog')}>{t('Mở Catalog SKU', 'SKU Catalog')}</button>
                <button type="button" className="btn small" onClick={() => router.push('/campaigns')}>{t('Chiến dịch', 'Campaigns')}</button>
              </div>
            </div>
          </aside>
        )}
      </div>

      <V40Dialog
        open={modalOpen}
        title={editing ? `${t('Sửa thương hiệu', 'Edit Brand')} · ${editing.name}` : t('Thêm thương hiệu mới', 'Add Brand')}
        subtitle={t('Cập nhật qua V40DataSource.upsertBrand', 'Updated via V40DataSource.upsertBrand')}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setModalOpen(false)}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" form="v40-brand-form" className="btn primary" disabled={upsertMut.pending}>
              {t('Lưu thương hiệu', 'Save Brand')}
            </button>
          </>
        }
      >
        <form id="v40-brand-form" className="form-grid" onSubmit={e => void handleSave(e)}>
          <label className="field">
            <span>{t('Mã thương hiệu', 'Brand Code')}</span>
            <input type="text" className="control" required value={form.code} onChange={e => setForm(p => ({ ...p, code: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Ký hiệu ngắn', 'Short Code')}</span>
            <input type="text" className="control" required value={form.shortCode} onChange={e => setForm(p => ({ ...p, shortCode: e.target.value }))} />
          </label>
          <label className="field full">
            <span>{t('Tên thương hiệu', 'Brand Name')}</span>
            <input type="text" className="control" required value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Phụ trách', 'Owner')}</span>
            <input type="text" className="control" value={form.ownerName} onChange={e => setForm(p => ({ ...p, ownerName: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Trạng thái', 'Status')}</span>
            <select className="control" value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value as V40Brand['status'] }))}>
              <option value="active">active</option>
              <option value="draft">draft</option>
              <option value="inactive">inactive</option>
              <option value="archived">archived</option>
            </select>
          </label>
        </form>
      </V40Dialog>
        </div>
      </div>
    </V40MainFrame>
  )
}

// ============================================================================
// 25. PLATFORMS (/platforms)
// ============================================================================
export function V40PlatformsScreen() {
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const isAdmin = role === 'Admin'

  const [statusFilter, setStatusFilter] = React.useState<'' | V40Platform['status']>('')
  const [search, setSearch] = React.useState('')
  const [modalOpen, setModalOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<V40Platform | null>(null)
  const [form, setForm] = React.useState({
    code: '',
    name: '',
    badgeChar: 'S',
    isShopee: true,
    status: 'active' as V40Platform['status'],
  })

  const platformsQuery = useV40Query(ds => ds.listPlatforms(), [])
  const upsertMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.upsertPlatform>[0]) => ds.upsertPlatform(input),
  )

  const platforms = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return (platformsQuery.data ?? [])
      .filter(p => !statusFilter || p.status === statusFilter)
      .filter(p => !q || `${p.code} ${p.name}`.toLowerCase().includes(q))
  }, [platformsQuery.data, search, statusFilter])

  const openModal = (p: V40Platform | null) => {
    setEditing(p)
    setForm(
      p
        ? { code: p.code, name: p.name, badgeChar: p.badgeChar, isShopee: p.isShopee, status: p.status }
        : { code: '', name: '', badgeChar: 'T', isShopee: false, status: 'active' },
    )
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isAdmin) return
    const res = await upsertMut.execute({
      id: editing?.id,
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      badgeChar: form.badgeChar.trim().slice(0, 2) || 'P',
      isShopee: form.isShopee,
      status: form.status,
    })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể lưu nền tảng.', 'Save platform failed.'), 'error')
      return
    }
    showToast(t(`Đã lưu nền tảng ${res.data.name}.`, `Saved platform ${res.data.name}.`), 'success')
    setModalOpen(false)
    await platformsQuery.retry()
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Nền tảng', 'Platforms')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · {role}
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Nền tảng', 'Platforms')}
      contentTestId="v40-platforms-screen"
    >
      <div className="z long-exempt12">
        <div className="zhead">
          <h1>{t('Nền tảng', 'Platforms')}</h1>
          <span style={{ flex: 1 }} />
          <div className="zactions">
            {isAdmin && (
              <button type="button" className="zb pri" onClick={() => openModal(null)}>
                <V40HtmlIcon name="plus" /> {t('Thêm nền tảng', 'Add Platform')}
              </button>
            )}
          </div>
        </div>
        <section className="p33">

      <div className="p33-filters">
        <input
          type="search"
          className="control"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={t('Tìm tên, mã nền tảng…', 'Search platform…')}
        />
        <select aria-label={t('Trạng thái', 'Status')} className="control" value={statusFilter} onChange={e => setStatusFilter(e.target.value as '' | V40Platform['status'])}>
          <option value="">{t('Tất cả', 'All')}</option>
          <option value="active">active</option>
          <option value="inactive">inactive</option>
        </select>
      </div>

      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table>
          <thead>
            <tr>
              <th>{t('Nền tảng', 'Platform')}</th>
              <th>{t('Mã', 'Code')}</th>
              <th>{t('Số ca liên kết', 'Linked Shifts')}</th>
              <th>{t('Trạng thái', 'Status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {platforms.map(p => (
              <tr key={p.id}>
                <td><V40PlatformBadge platformName={p.name} /> <strong>{p.name}</strong></td>
                <td>{p.code}</td>
                <td>{p.linkedShiftsCount}</td>
                <td><span className={`tag ${p.status === 'active' ? 'green' : 'amber'}`}>{p.status}</span></td>
                <td>
                  {isAdmin && (
                    <button type="button" className="btn small" onClick={() => openModal(p)}>
                      {t('Sửa', 'Edit')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <V40Dialog
        open={modalOpen}
        title={editing ? `${t('Sửa nền tảng', 'Edit Platform')} · ${editing.name}` : t('Thêm nền tảng mới', 'Add Platform')}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setModalOpen(false)}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" form="v40-platform-form" className="btn primary" disabled={upsertMut.pending}>
              {t('Lưu', 'Save')}
            </button>
          </>
        }
      >
        <form id="v40-platform-form" className="form-grid" onSubmit={e => void handleSave(e)}>
          <label className="field">
            <span>{t('Mã nền tảng', 'Code')}</span>
            <input type="text" className="control" required value={form.code} onChange={e => setForm(p => ({ ...p, code: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Tên nền tảng', 'Name')}</span>
            <input type="text" className="control" required value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Ký tự nhãn', 'Badge Char')}</span>
            <input type="text" className="control" required value={form.badgeChar} onChange={e => setForm(p => ({ ...p, badgeChar: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Trạng thái', 'Status')}</span>
            <select className="control" value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value as V40Platform['status'] }))}>
              <option value="active">active</option>
              <option value="inactive">inactive</option>
            </select>
          </label>
        </form>
      </V40Dialog>
        </section>
      </div>
    </V40MainFrame>
  )
}

// ============================================================================
// 26. CAMPAIGNS (/campaigns)
// ============================================================================
export function V40CampaignsScreen() {
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role === 'Admin' || role === 'Leader'

  const [statusFilter, setStatusFilter] = React.useState<'' | V40Campaign['status']>('')
  const [search, setSearch] = React.useState('')
  const [modalOpen, setModalOpen] = React.useState(false)
  const [editing, setEditing] = React.useState<V40Campaign | null>(null)
  const [form, setForm] = React.useState({
    code: '',
    name: '',
    brandId: '',
    platformId: '',
    startDate: V40_DEMO_DAY,
    endDate: V40_DEMO_DAY,
    status: 'active' as V40Campaign['status'],
    budgetVnd: '20000000',
    targetGmvVnd: '150000000',
  })

  const campaignsQuery = useV40Query(ds => ds.listCampaigns(), [])
  const brandsQuery = useV40Query(ds => ds.listBrands(), [])
  const platformsQuery = useV40Query(ds => ds.listPlatforms(), [])
  const upsertMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.upsertCampaign>[0]) => ds.upsertCampaign(input),
  )

  const brands = React.useMemo(() => brandsQuery.data ?? [], [brandsQuery.data])
  const platforms = React.useMemo(() => platformsQuery.data ?? [], [platformsQuery.data])
  const campaigns = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return (campaignsQuery.data ?? [])
      .filter(c => !statusFilter || c.status === statusFilter)
      .filter(c => !q || `${c.code} ${c.name} ${c.brandName} ${c.platformName}`.toLowerCase().includes(q))
  }, [campaignsQuery.data, search, statusFilter])

  const openModal = (c: V40Campaign | null) => {
    setEditing(c)
    setForm(
      c
        ? {
            code: c.code,
            name: c.name,
            brandId: c.brandId,
            platformId: c.platformId,
            startDate: c.startDate,
            endDate: c.endDate,
            status: c.status,
            budgetVnd: c.budgetVnd != null ? String(c.budgetVnd) : '',
            targetGmvVnd: c.targetGmvVnd != null ? String(c.targetGmvVnd) : '',
          }
        : {
            code: '',
            name: '',
            brandId: brands[0]?.id ?? '',
            platformId: platforms[0]?.id ?? '',
            startDate: V40_DEMO_DAY,
            endDate: V40_DEMO_DAY,
            status: 'active',
            budgetVnd: '20000000',
            targetGmvVnd: '150000000',
          },
    )
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canManage) return
    const brand = brands.find(b => b.id === form.brandId) ?? brands[0]
    const platform = platforms.find(p => p.id === form.platformId) ?? platforms[0]
    if (!brand || !platform) return
    const res = await upsertMut.execute({
      id: editing?.id,
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      brandId: brand.id,
      brandName: brand.name,
      platformId: platform.id,
      platformName: platform.name,
      startDate: form.startDate,
      endDate: form.endDate,
      status: form.status,
      budgetVnd: form.budgetVnd ? Number(form.budgetVnd) : null,
      targetGmvVnd: form.targetGmvVnd ? Number(form.targetGmvVnd) : null,
    })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể lưu chiến dịch.', 'Save campaign failed.'), 'error')
      return
    }
    showToast(t(`Đã lưu chiến dịch ${res.data.name}.`, `Saved campaign ${res.data.name}.`), 'success')
    setModalOpen(false)
    await campaignsQuery.retry()
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Chiến dịch', 'Campaigns')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · {role}
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Chiến dịch', 'Campaigns')}
      contentTestId="v40-campaigns-screen"
    >
      <div className="z long-exempt12">
        <div className="zhead">
          <h1>{t('Chiến dịch', 'Campaigns')}</h1>
          <span style={{ flex: 1 }} />
          <div className="zactions">
            {canManage && (
              <button type="button" className="zb pri" onClick={() => openModal(null)}>
                <V40HtmlIcon name="plus" /> {t('Thêm chiến dịch', 'Add Campaign')}
              </button>
            )}
          </div>
        </div>
        <section className="p33 c34">

      <div className="zslicers">
        <input
          type="search"
          className="control"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={t('Tìm tên, mã chiến dịch, thương hiệu…', 'Search campaign…')}
        />
        <select aria-label={t('Trạng thái', 'Status')} className="control" value={statusFilter} onChange={e => setStatusFilter(e.target.value as '' | V40Campaign['status'])}>
          <option value="">{t('Tất cả', 'All')}</option>
          <option value="active">active</option>
          <option value="planned">planned</option>
          <option value="completed">completed</option>
          <option value="paused">paused</option>
        </select>
      </div>

      {campaigns.length === 0 ? (
        <V40Empty title={t('Chưa có chiến dịch phù hợp', 'No matching campaigns')} hint={t('Thử xóa bộ lọc.', 'Clear filters.')} />
      ) : (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>{t('Chiến dịch', 'Campaign')}</th>
                <th>{t('Thương hiệu / Sàn', 'Brand / Platform')}</th>
                <th>{t('Thời gian', 'Dates')}</th>
                <th>{t('Mục tiêu GMV', 'Target GMV')}</th>
                <th>{t('Ngân sách', 'Budget')}</th>
                <th>{t('Trạng thái', 'Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {campaigns.map(c => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong><div><small>{c.code}</small></div></td>
                  <td>{c.brandName} · {c.platformName}</td>
                  <td>{formatDateVn(c.startDate)} – {formatDateVn(c.endDate)}</td>
                  <td>{c.targetGmvVnd != null ? formatVnd(c.targetGmvVnd) : '—'}</td>
                  <td>{c.budgetVnd != null ? formatVnd(c.budgetVnd) : '—'}</td>
                  <td><span className={`tag ${c.status === 'active' ? 'green' : 'blue'}`}>{c.status}</span></td>
                  <td>
                    {canManage && (
                      <button type="button" className="btn small" onClick={() => openModal(c)}>
                        {t('Sửa', 'Edit')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <V40Dialog
        open={modalOpen}
        title={editing ? `${t('Sửa chiến dịch', 'Edit Campaign')} · ${editing.name}` : t('Thêm chiến dịch mới', 'New Campaign')}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setModalOpen(false)}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" form="v40-campaign-form" className="btn primary" disabled={upsertMut.pending}>
              {t('Lưu chiến dịch', 'Save')}
            </button>
          </>
        }
      >
        <form id="v40-campaign-form" className="form-grid" onSubmit={e => void handleSave(e)}>
          <label className="field">
            <span>{t('Mã chiến dịch', 'Code')}</span>
            <input type="text" className="control" required value={form.code} onChange={e => setForm(p => ({ ...p, code: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Tên chiến dịch', 'Name')}</span>
            <input type="text" className="control" required value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Thương hiệu', 'Brand')}</span>
            <select className="control" value={form.brandId} onChange={e => setForm(p => ({ ...p, brandId: e.target.value }))}>
              {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>{t('Nền tảng', 'Platform')}</span>
            <select className="control" value={form.platformId} onChange={e => setForm(p => ({ ...p, platformId: e.target.value }))}>
              {platforms.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>{t('Từ ngày', 'Start')}</span>
            <input type="date" className="control" required value={form.startDate} onChange={e => setForm(p => ({ ...p, startDate: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Đến ngày', 'End')}</span>
            <input type="date" className="control" required value={form.endDate} onChange={e => setForm(p => ({ ...p, endDate: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Mục tiêu GMV (VND)', 'Target GMV')}</span>
            <input type="number" min={0} className="control" value={form.targetGmvVnd} onChange={e => setForm(p => ({ ...p, targetGmvVnd: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Trạng thái', 'Status')}</span>
            <select className="control" value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value as V40Campaign['status'] }))}>
              <option value="active">active</option>
              <option value="planned">planned</option>
              <option value="completed">completed</option>
              <option value="paused">paused</option>
            </select>
          </label>
        </form>
      </V40Dialog>
        </section>
      </div>
    </V40MainFrame>
  )
}
