'use client'

import * as React from 'react'
import Link from 'next/link'
import { WorkspaceDialog } from '../WorkspaceTools'
import type { Brand, Platform, Shift } from '@/lib/types/database.types'
import {
  formatShortDate,
  formatVnd,
  shiftBadgeClass,
  shiftStatusText,
  type DashboardFilters,
  type V40DashboardViewModel,
} from '@/lib/dashboard/dashboardMetrics'
import { V40IconClose } from '@/components/v40/V40Icons'

export type DashboardZoneVisibility = {
  studio: boolean
  timeline: boolean
  health: boolean
  overview: boolean
  cards: boolean
  trend: boolean
  activity: boolean
}

export const DEFAULT_ZONE_VISIBILITY: DashboardZoneVisibility = {
  studio: true,
  timeline: true,
  health: true,
  overview: true,
  cards: true,
  trend: true,
  activity: true,
}

export type SavedDashboardPreset = {
  id: string
  name: string
  preset: DashboardFilters['preset']
  start: string
  end: string
  brandIds: string[]
  platformIds: string[]
}

export function V40ShiftDrilldownModal({
  title,
  shifts,
  brands,
  platforms,
  language,
  onClose,
  onSelectShift,
}: {
  title: string
  shifts: Shift[]
  brands: Brand[]
  platforms: Platform[]
  language: 'vi' | 'en'
  onClose: () => void
  onSelectShift: (shift: Shift) => void
}) {
  const brandName = (id: string) => brands.find(b => b.id === id)?.name || '—'
  const platformName = (id: string) => platforms.find(p => p.id === id)?.name || '—'

  function select(shift: Shift) {
    onClose()
    onSelectShift(shift)
  }
  return (
    <WorkspaceDialog wide title={title} close={onClose}>
      <div data-testid="v40-drilldown-modal" className="v40-drill-list">
        <small>{shifts.length} {language === 'vi' ? 'ca' : 'shifts'}</small>
        {shifts.length === 0 && (
          <div className="v40-empty-row">
            {language === 'vi' ? 'Không có ca nào khớp tiêu chí này.' : 'No shifts match this selection.'}
          </div>
        )}
        {shifts.map(s => (
          <article className="x-line" key={s.id}>
            <div className="x-actions">
              <span className="brand-initial">{brandName(s.brand_id).slice(0, 2).toUpperCase()}</span>
              <div>
                <button type="button" className="name x-name" onClick={() => select(s)}>
                  {brandName(s.brand_id)} · {platformName(s.platform_id)}
                </button>
                <p className="x-muted">{s.title} · {formatShortDate(s.date)} · {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)} · {s.studio || '—'}</p>
              </div>
            </div>
            <div className="x-actions">
              <span className={shiftBadgeClass(s.status)}><i />{shiftStatusText(s.status, language)}</span>
              <button type="button" className="btn small primary" onClick={() => select(s)}>
                {language === 'vi' ? 'Xử lý' : 'Review'}
              </button>
            </div>
          </article>
        ))}
      </div>
      <div className="v40-modal-foot">
        <Link href="/calendar" className="btn small" onClick={onClose}>
          {language === 'vi' ? 'Mở Lịch vận hành' : 'Open Calendar'}
        </Link>
        <button type="button" className="btn small" onClick={onClose}>{language === 'vi' ? 'Đóng' : 'Close'}</button>
      </div>
    </WorkspaceDialog>
  )
}

export function V40V26PanelModal({
  filter,
  panel,
  vm,
  language,
  onClose,
  onSelectShift,
}: {
  filter:()=>void
  panel: 'outlook' | 'priority' | 'brief' | 'gmv'
  vm: V40DashboardViewModel
  language: 'vi' | 'en'
  onClose: () => void
  onSelectShift: (shift: Shift) => void
}) {
  const heading =
    panel === 'outlook'
      ? language === 'vi' ? 'Dự báo vận hành' : 'Operations Outlook'
      : panel === 'priority'
        ? language === 'vi' ? 'Ưu tiên xử lý' : 'Priority Queue'
        : panel === 'gmv'
          ? language === 'vi' ? 'Đóng góp GMV đã xác nhận' : 'Confirmed GMV Breakdown'
          : language === 'vi' ? 'Báo cáo nhanh trong kỳ' : 'Quick Period Brief'

  return (
    <div id={panel==='gmv'?undefined:'p-body'} className={panel==='gmv'?'v40-modal-backdrop':''} role={panel==='gmv'?'dialog':'region'} aria-label={heading} data-testid={`v40-panel-${panel}`}>
      <div className={panel==='gmv'?'v40-modal-card':'panel x-card'}>
        <div className="x-head">
          <h2>{heading}</h2>
          <div className="x-actions"><button className="btn small" onClick={filter}>{language==='vi'?'Bộ lọc':'Filter'}</button>
          <button className="btn small" onClick={onClose}>{language==='vi'?'Thu gọn':'Collapse'}</button></div>
        </div>
        <div className="x-body">
          {panel === 'outlook' && (
            <>
              <p style={{ fontSize: 13, color: '#475569' }}>
                {language === 'vi'
                  ? `Kỳ hiện tại có ${vm.filteredShifts.length} ca hoạt động, ${vm.upcomingRows.length} ca sắp diễn ra và ${vm.liveRows.length} ca đang phát sóng.`
                  : `Current period has ${vm.filteredShifts.length} active shifts, ${vm.upcomingRows.length} upcoming, and ${vm.liveRows.length} live now.`}
              </p>
              {vm.upcomingRows.map(row => (
                <button
                  key={row.shift.id}
                  type="button"
                  className="x-row"
                  onClick={() => {
                    onClose()
                    onSelectShift(row.shift)
                  }}
                >
                  <span>
                    <b>{row.brandName}</b>
                    <small className="x-muted">{row.timeLabel}</small>
                  </span>
                  <span className={`x-tag ${row.tagTone}`}>{row.readinessPct}%</span>
                </button>
              ))}
            </>
          )}

          {panel === 'priority' && (
            <>
              {vm.attentionRows.map(row => (
                <div key={row.id} className="x-row" style={{ cursor: 'default' }}>
                  <span><b>{row.label}</b></span>
                  <span className={`x-tag ${row.tone}`}>{row.count} {language === 'vi' ? 'mục' : 'items'}</span>
                </div>
              ))}
            </>
          )}

          {panel === 'brief' && (
            <>
              <div className="x-counts" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                {vm.kpis.map(k => (
                  <div key={k.id} className="oc-jump" style={{ cursor: 'default' }}>
                    <span>{k.label}</span>
                    <b>{k.value ?? '—'}</b>
                  </div>
                ))}
              </div>
              {vm.confirmedGmvVnd != null && (
                <p style={{ fontSize: 13, color: '#0f172a', fontWeight: 600 }}>
                  GMV {language === 'vi' ? 'xác nhận' : 'confirmed'}: {formatVnd(vm.confirmedGmvVnd)}
                </p>
              )}
            </>
          )}

          {panel === 'gmv' && (
            <>
              <p style={{ fontSize: 13, color: '#475569' }}>
                {language === 'vi' ? 'Tổng GMV từ báo cáo đã xác nhận theo thương hiệu:' : 'Confirmed GMV by brand:'}
              </p>
              {vm.brandPerfRows.length === 0 ? (
                <div className="v40-empty-row">{language === 'vi' ? 'Chưa có dữ liệu GMV.' : 'No GMV data.'}</div>
              ) : (
                vm.brandPerfRows.map(b => (
                  <div key={b.brandId} className="x-row" style={{ cursor: 'default' }}>
                    <span><b>{b.brandName}</b> <small className="x-muted">({b.shiftCount} {language === 'vi' ? 'ca' : 'shifts'})</small></span>
                    <span className="x-tag green">{formatVnd(b.gmvVnd)}</span>
                  </div>
                ))
              )}
            </>
          )}
        </div>
        <div className="v40-modal-foot">
          <Link href={panel === 'gmv' ? '/reports' : '/analytics'} className="btn small" onClick={onClose}>
            {panel === 'gmv'
              ? language === 'vi' ? 'Mở Báo cáo' : 'Open Reports'
              : language === 'vi' ? 'Mở Phân tích' : 'Open Analytics'}
          </Link>
          <button type="button" className="btn small primary" onClick={onClose}>
            {language === 'vi' ? 'Đóng' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function V40CustomizeModal({
  order, move,
  zones,
  onChange,
  onReset,
  language,
  onClose,
}: {
  order:string[]; move:(key:string,pos:number)=>void
  zones: DashboardZoneVisibility
  onChange: (next: DashboardZoneVisibility) => void
  onReset: () => void
  language: 'vi' | 'en'
  onClose: () => void
}) {
  const labels: Array<[keyof DashboardZoneVisibility, string]> = [
    ['studio', language === 'vi' ? 'Thanh Studio hôm nay' : 'Studio today bar'],
    ['timeline', language === 'vi' ? 'Lịch vận hành 24h & Cần chú ý' : '24h Timeline & Attention'],
    ['health', language === 'vi' ? 'Sức khỏe vận hành & Tình hình nhân sự' : 'Health & Staffing status'],
    ['overview', language === 'vi' ? 'Tổng quan toàn ứng dụng' : 'Application overview'],
    ['cards', language === 'vi' ? 'Ca sắp tới, Báo cáo gần đây & Thương hiệu' : 'Upcoming, Reports & Brand Perf'],
    ['trend', language === 'vi' ? 'Xu hướng vận hành' : 'Operations trend'],
    ['activity', language === 'vi' ? 'Hoạt động trong kỳ & Nhật ký gần đây' : 'Period activity & Audit log'],
  ]

  return (
    <WorkspaceDialog drawer title={language === 'vi' ? 'Tùy chỉnh Tổng quan' : 'Customize Overview'} close={onClose}>
      <div data-testid="v40-customize-modal">
        <p>{language === 'vi' ? 'Chọn nội dung và thứ tự các khối hiển thị.' : 'Choose visible sections and their order.'}</p>
        {labels.map(([key, label]) => (
          <div className="layout-row" key={key}>
            <input type="checkbox" aria-label={label} checked={zones[key]}
              onChange={e => onChange({ ...zones, [key]: e.target.checked })} />
            <span>{label}</span>
            {key !== 'studio' && <label>{language === 'vi' ? 'Thứ tự' : 'Order'}
              <select aria-label={(language === 'vi' ? 'Thứ tự ' : 'Order ') + label} value={order.indexOf(key)}
                onChange={e => move(key, Number(e.target.value))}>
                {order.map((_, i) => <option key={i} value={i}>{i + 1}</option>)}
              </select>
            </label>}
          </div>
        ))}
      </div>
      <div className="v40-modal-foot">
        <button type="button" className="btn small" onClick={onReset}>{language === 'vi' ? 'Mặc định' : 'Reset default'}</button>
        <button type="button" className="btn small primary" onClick={onClose}>{language === 'vi' ? 'Lưu bố cục' : 'Save layout'}</button>
      </div>
    </WorkspaceDialog>
  )
}

export function V40PresetsModal({
  presets,
  onSaveCurrent,
  onApply,
  onDelete,
  language,
  onClose,
}: {
  presets: SavedDashboardPreset[]
  onSaveCurrent: (name: string) => void
  onApply: (p: SavedDashboardPreset) => void
  onDelete: (id: string) => void
  language: 'vi' | 'en'
  onClose: () => void
}) {
  const [name, setName] = React.useState('')

  return (
    <div
      className="v40-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={language === 'vi' ? 'Bộ lọc đã lưu' : 'Saved filters'}
      data-testid="v40-presets-modal"
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="v40-modal-card">
        <div className="v40-modal-head">
          <h2>{language === 'vi' ? 'Bộ lọc đã lưu' : 'Saved filter presets'}</h2>
          <button type="button" className="btn icon ghost small" aria-label={language === 'vi' ? 'Đóng' : 'Close'} onClick={onClose}>
            <V40IconClose />
          </button>
        </div>
        <div className="v40-modal-body">
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={language === 'vi' ? 'Tên bộ lọc hiện tại...' : 'Name current filter...'}
              style={{ flex: 1, height: 34, border: '1px solid #d6e0ec', borderRadius: 7, padding: '0 10px' }}
            />
            <button
              type="button"
              className="btn small primary"
              disabled={!name.trim()}
              onClick={() => {
                onSaveCurrent(name.trim())
                setName('')
              }}
            >
              {language === 'vi' ? 'Lưu' : 'Save'}
            </button>
          </div>
          {presets.length === 0 ? (
            <div className="v40-empty-row">
              {language === 'vi' ? 'Chưa có bộ lọc nào được lưu.' : 'No saved filter presets yet.'}
            </div>
          ) : (
            presets.map(p => (
              <div key={p.id} className="x-row" style={{ cursor: 'default' }}>
                <button
                  type="button"
                  className="name x-name"
                  onClick={() => {
                    onApply(p)
                    onClose()
                  }}
                >
                  {p.name} ({p.start} → {p.end})
                </button>
                <button type="button" className="btn small ghost" onClick={() => onDelete(p.id)}>
                  {language === 'vi' ? 'Xóa' : 'Delete'}
                </button>
              </div>
            ))
          )}
        </div>
        <div className="v40-modal-foot">
          <button type="button" className="btn small primary" onClick={onClose}>
            {language === 'vi' ? 'Đóng' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  )
}
