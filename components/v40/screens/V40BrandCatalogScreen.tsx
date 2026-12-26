'use client'

import * as React from 'react'
import * as XLSX from 'xlsx'
import type { V40ProductSku } from '@/lib/v40-frontend/contracts'
import {
  useV40Mutation,
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import {
  V40_AS_OF_MINUTES,
  V40_BRAND_NAMES,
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
  V40Pager,
} from '../common/V40Primitives'

type CatalogView = 'list' | 'grid'
type SkuStatus = V40ProductSku['status']

const SKU_STATUS_LABEL: Record<SkuStatus, { vi: string; en: string; tone: string }> = {
  active: { vi: 'Hoạt động', en: 'Active', tone: 'green' },
  draft: { vi: 'Bản nháp', en: 'Draft', tone: 'amber' },
  out_of_stock: { vi: 'Hết hàng', en: 'Out of Stock', tone: 'red' },
}

export function V40BrandCatalogScreen() {
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canEdit = role === 'Admin' || role === 'Leader'

  const [viewMode, setViewMode] = React.useState<CatalogView>('list')
  const [brandFilter, setBrandFilter] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState<'' | SkuStatus>('')
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(15)
  const [selectedSku, setSelectedSku] = React.useState<V40ProductSku | null>(null)

  const [modalOpen, setModalOpen] = React.useState(false)
  const [editingSku, setEditingSku] = React.useState<V40ProductSku | null>(null)
  const [form, setForm] = React.useState({
    sku: '',
    name: '',
    brandName: String(V40_BRAND_NAMES[0]),
    priceVnd: '199000',
    stockCount: '50',
    status: 'active' as SkuStatus,
    variantsCount: '1',
  })

  const skusQuery = useV40Query(ds => ds.listProductSkus(), [])
  const upsertMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.upsertProductSku>[0]) => ds.upsertProductSku(input),
  )

  const allSkus = React.useMemo(() => skusQuery.data ?? [], [skusQuery.data])

  const filteredSkus = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return allSkus
      .filter(s => !brandFilter || s.brandName === brandFilter)
      .filter(s => !statusFilter || s.status === statusFilter)
      .filter(s => !q || `${s.sku} ${s.name} ${s.brandName}`.toLowerCase().includes(q))
  }, [allSkus, brandFilter, search, statusFilter])

  const openSkuModal = (sku: V40ProductSku | null) => {
    setEditingSku(sku)
    if (sku) {
      setForm({
        sku: sku.sku,
        name: sku.name,
        brandName: sku.brandName,
        priceVnd: String(sku.priceVnd),
        stockCount: String(sku.stockCount),
        status: sku.status,
        variantsCount: String(sku.variantsCount),
      })
    } else {
      setForm({
        sku: '',
        name: '',
        brandName: brandFilter || V40_BRAND_NAMES[0],
        priceVnd: '199000',
        stockCount: '50',
        status: 'active',
        variantsCount: '1',
      })
    }
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canEdit) return
    const priceVnd = Number(form.priceVnd)
    const stockCount = Number(form.stockCount)
    const variantsCount = Math.max(1, Number(form.variantsCount) || 1)
    if (!form.sku.trim() || !form.name.trim() || !Number.isFinite(priceVnd) || priceVnd < 0) {
      showToast(t('Kiểm tra mã SKU, tên sản phẩm và đơn giá.', 'Check SKU, name and price.'), 'warning')
      return
    }
    const res = await upsertMut.execute({
      id: editingSku?.id,
      sku: form.sku.trim().toUpperCase(),
      name: form.name.trim(),
      brandName: form.brandName,
      priceVnd,
      stockCount: Number.isFinite(stockCount) ? stockCount : 0,
      status: form.status,
      variantsCount,
    })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể lưu sản phẩm.', 'Save SKU failed.'), 'error')
      return
    }
    showToast(t(`Đã lưu SKU ${res.data.sku}.`, `Saved SKU ${res.data.sku}.`), 'success')
    setModalOpen(false)
    setSelectedSku(res.data)
    await skusQuery.retry()
  }

  const exportCatalogXlsx = () => {
    const rows = filteredSkus.map(s => ({
      'Mã SKU': s.sku,
      'Tên sản phẩm': s.name,
      'Thương hiệu': s.brandName,
      'Giá bán (VND)': s.priceVnd,
      'Tồn kho': s.stockCount,
      'Biến thể': s.variantsCount,
      'Trạng thái': SKU_STATUS_LABEL[s.status].vi,
      'Phiên bản công bố': s.publishProfileVersion,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'BrandCatalog')
    XLSX.writeFile(wb, `ADA_OPS_DanhMucSanPham_${V40_DEMO_DAY}.xlsx`)
    showToast(t(`Đã xuất ${rows.length} SKU ra Excel.`, `Exported ${rows.length} SKUs.`), 'success')
  }

  const totalPages = Math.max(1, Math.ceil(filteredSkus.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paged = filteredSkus.slice((safePage - 1) * pageSize, safePage * pageSize)

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Danh mục sản phẩm', 'Product Catalog')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · {role}
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Danh mục sản phẩm', 'Product Catalog')}
      contentTestId="v40-brand-catalog-screen"
    >
      <div className="z long-exempt12">
        <div className="cat30">
          <div className="zhead">
            <h1>{t('Danh mục sản phẩm', 'Product Catalog')}</h1>
            <span style={{ flex: 1 }} />
            <div className="zactions">
              <button type="button" className="zb" onClick={exportCatalogXlsx}>
                <V40HtmlIcon name="download" /> {t('Xuất Excel', 'Export XLSX')}
              </button>
              {canEdit && (
                <button type="button" className="zb pri" onClick={() => openSkuModal(null)}>
                  <V40HtmlIcon name="plus" /> {t('Thêm sản phẩm', 'Add SKU')}
                </button>
              )}
            </div>
          </div>

          {/* Filters */}
          <div className="catFilters30 zslicers">
        <input
          type="search"
          className="control"
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1) }}
          placeholder={t('Tìm tên sản phẩm, mã SKU…', 'Search product, SKU…')}
        />
        <select aria-label={t('Thương hiệu', 'Brand')} className="control" value={brandFilter} onChange={e => { setBrandFilter(e.target.value); setPage(1) }}>
          <option value="">{t('Tất cả thương hiệu', 'All brands')}</option>
          {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
        </select>
        <select aria-label={t('Trạng thái', 'Status')} className="control" value={statusFilter} onChange={e => { setStatusFilter(e.target.value as '' | SkuStatus); setPage(1) }}>
          <option value="">{t('Mọi trạng thái', 'All statuses')}</option>
          {(Object.entries(SKU_STATUS_LABEL) as Array<[SkuStatus, { vi: string; en: string }]>).map(([k, v]) => (
            <option key={k} value={k}>{t(v.vi, v.en)}</option>
          ))}
        </select>
        <div className="group" role="group">
          <button type="button" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')}>{t('Danh mục', 'Table')}</button>
          <button type="button" aria-pressed={viewMode === 'grid'} onClick={() => setViewMode('grid')}>{t('Lưới', 'Grid')}</button>
        </div>
      </div>

      {/* KPIs */}
      <div className="zkpis four">
        <div className="zk"><span>{t('Tổng SKU', 'Total SKUs')}</span><strong>{filteredSkus.length}</strong><small>{filteredSkus.filter(s => s.status === 'active').length} {t('hoạt động', 'active')}</small></div>
        <div className="zk"><span>{t('Bản nháp', 'Drafts')}</span><strong>{filteredSkus.filter(s => s.status === 'draft').length}</strong><small>{t('Chờ hoàn thiện', 'Needs publish')}</small></div>
        <div className="zk"><span>{t('Hết hàng', 'Out of Stock')}</span><strong>{filteredSkus.filter(s => s.status === 'out_of_stock' || s.stockCount === 0).length}</strong><small>{t('Cần bổ sung kho', 'Restock needed')}</small></div>
        <div className="zk"><span>{t('Biến thể', 'Variants')}</span><strong>{filteredSkus.reduce((acc, s) => acc + s.variantsCount, 0)}</strong><small>{t('Tổng quy cách', 'Total variants')}</small></div>
      </div>

      <div className={`zsplit zcat ${selectedSku ? 'show' : ''}`} style={{ marginTop: 12 }}>
        <div className="zfiles">
          {paged.length === 0 ? (
            <V40Empty title={t('Chưa có sản phẩm phù hợp', 'No matching SKUs')} hint={t('Thử xóa bộ lọc hoặc thêm SKU mới.', 'Clear filters or add a new SKU.')} />
          ) : viewMode === 'grid' ? (
            <div className="ztiles">
              {paged.map(sku => (
                <button
                  key={sku.id}
                  type="button"
                  className="zthumb"
                  style={{ textAlign: 'left', padding: 12 }}
                  onClick={() => setSelectedSku(sku)}
                >
                  <V40BrandMark brandName={sku.brandName} size="mini" />
                  <div><b>{sku.name}</b></div>
                  <small>{sku.brandName} · {sku.sku}</small>
                  <div><strong>{formatVnd(sku.priceVnd)}</strong></div>
                </button>
              ))}
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>{t('Sản phẩm', 'Product')}</th>
                    <th>{t('Thương hiệu', 'Brand')}</th>
                    <th>{t('Đơn giá', 'Price')}</th>
                    <th>{t('Tồn kho', 'Stock')}</th>
                    <th>{t('Trạng thái', 'Status')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.map(sku => {
                    const st = SKU_STATUS_LABEL[sku.status]
                    return (
                      <tr key={sku.id} onClick={() => setSelectedSku(sku)} style={{ cursor: 'pointer' }}>
                        <td><strong>{sku.sku}</strong></td>
                        <td>{sku.name}</td>
                        <td><V40BrandMark brandName={sku.brandName} size="mini" /> {sku.brandName}</td>
                        <td>{formatVnd(sku.priceVnd)}</td>
                        <td>{sku.stockCount}</td>
                        <td><span className={`tag ${st.tone}`}>{t(st.vi, st.en)}</span></td>
                        <td>
                          {canEdit && (
                            <button
                              type="button"
                              className="btn small"
                              onClick={e => {
                                e.stopPropagation()
                                openSkuModal(sku)
                              }}
                            >
                              {t('Sửa', 'Edit')}
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <V40Pager page={safePage} total={filteredSkus.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={sz => { setPageSize(sz); setPage(1) }} />
        </div>

        {selectedSku && (
          <aside className="zdetail">
            <div className="stack" style={{ padding: 14 }}>
              <div className="line17">
                <div>
                  <h3>{selectedSku.name}</h3>
                  <small>{selectedSku.brandName} · {selectedSku.sku} · v{selectedSku.publishProfileVersion}</small>
                </div>
                <button type="button" className="btn small" onClick={() => setSelectedSku(null)}>×</button>
              </div>
              <div className="table-wrap">
                <table>
                  <tbody>
                    <tr><td><strong>{t('Đơn giá', 'Price')}</strong></td><td>{formatVnd(selectedSku.priceVnd)}</td></tr>
                    <tr><td><strong>{t('Tồn kho', 'Stock')}</strong></td><td>{selectedSku.stockCount}</td></tr>
                    <tr><td><strong>{t('Số biến thể', 'Variants')}</strong></td><td>{selectedSku.variantsCount}</td></tr>
                    <tr><td><strong>{t('Trạng thái', 'Status')}</strong></td><td>{t(SKU_STATUS_LABEL[selectedSku.status].vi, SKU_STATUS_LABEL[selectedSku.status].en)}</td></tr>
                  </tbody>
                </table>
              </div>
              {canEdit && (
                <button type="button" className="btn primary" onClick={() => openSkuModal(selectedSku)}>
                  {t('Chỉnh sửa SKU', 'Edit SKU')}
                </button>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* ADD / EDIT SKU MODAL */}
      <V40Dialog
        open={modalOpen}
        title={editingSku ? `${t('Sửa SKU', 'Edit SKU')} · ${editingSku.sku}` : t('Thêm sản phẩm mới', 'Add Product SKU')}
        subtitle={t('Dữ liệu đồng bộ qua V40DataSource.upsertProductSku', 'Synced through V40DataSource.upsertProductSku')}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setModalOpen(false)}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" form="v40-sku-form" className="btn primary" disabled={upsertMut.pending}>
              {t('Lưu SKU', 'Save SKU')}
            </button>
          </>
        }
      >
        <form id="v40-sku-form" className="form-grid" onSubmit={e => void handleSave(e)}>
          <label className="field">
            <span>{t('Mã SKU', 'SKU Code')}</span>
            <input type="text" className="control" required value={form.sku} onChange={e => setForm(p => ({ ...p, sku: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Thương hiệu', 'Brand')}</span>
            <select className="control" value={form.brandName} onChange={e => setForm(p => ({ ...p, brandName: e.target.value }))}>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          <label className="field full">
            <span>{t('Tên sản phẩm', 'Product Name')}</span>
            <input type="text" className="control" required value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Đơn giá (VND)', 'Price (VND)')}</span>
            <input type="number" min={0} className="control" required value={form.priceVnd} onChange={e => setForm(p => ({ ...p, priceVnd: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Tồn kho', 'Stock')}</span>
            <input type="number" min={0} step={1} className="control" required value={form.stockCount} onChange={e => setForm(p => ({ ...p, stockCount: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Số biến thể', 'Variants')}</span>
            <input type="number" min={1} step={1} className="control" value={form.variantsCount} onChange={e => setForm(p => ({ ...p, variantsCount: e.target.value }))} />
          </label>
          <label className="field">
            <span>{t('Trạng thái', 'Status')}</span>
            <select className="control" value={form.status} onChange={e => setForm(p => ({ ...p, status: e.target.value as SkuStatus }))}>
              <option value="active">{t('Hoạt động', 'Active')}</option>
              <option value="draft">{t('Bản nháp', 'Draft')}</option>
              <option value="out_of_stock">{t('Hết hàng', 'Out of stock')}</option>
            </select>
          </label>
        </form>
      </V40Dialog>
        </div>
      </div>
    </V40MainFrame>
  )
}
