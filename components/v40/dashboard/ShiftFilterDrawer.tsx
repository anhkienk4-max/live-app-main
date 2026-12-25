'use client'

import { useState } from 'react'
import {
  type DashboardFilters,
  type DashboardDataset,
  shiftStatusText,
} from '@/lib/dashboard/dashboardMetrics'
import { useTranslation } from '@/lib/i18n'
import { WorkspaceDialog } from '../WorkspaceTools'

export function ShiftFilterDrawer({
  filters,
  data,
  apply,
  reset,
  close,
}: {
  filters: DashboardFilters
  data: DashboardDataset
  apply: (filters: DashboardFilters) => void
  reset: () => void
  close: () => void
}) {
  const { language } = useTranslation()
  const t = (vi: string, en: string) => (language === 'vi' ? vi : en)
  const [draft, set] = useState(filters)
  const any = t('Tất cả', 'All')
  const people = data.users.map((u) => ({ id: u.id, name: u.full_name }))
  function options(
    key: 'brandIds' | 'platformIds' | 'campaignIds' | 'hostIds' | 'supportIds' | 'technicalIds',
    label: string,
    rows: { id: string; name: string }[],
  ) {
    return (
      <label>
        {label}
        <select
          id={'v40-filter-' + key.replace('Ids', '')}
          value={draft[key][0] || ''}
          onChange={(e) => set({ ...draft, [key]: e.target.value ? [e.target.value] : [] })}
        >
          <option value="">{any}</option>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <WorkspaceDialog drawer title={t('Bộ lọc ca trực', 'Shift filters')} close={close}>
      <form
        data-testid="v40-filter-panel"
        onSubmit={(e) => {
          e.preventDefault()
          apply(draft)
          close()
        }}
      >
        <div className="x-two">
          <label>
            {t('Từ ngày', 'From date')}
            <input
              required
              type="date"
              id="v40-filter-start"
              value={draft.start}
              onChange={(e) =>
                set({ ...draft, preset: 'custom', start: e.target.value, anchor: e.target.value })
              }
            />
          </label>
          <label>
            {t('Đến ngày', 'To date')}
            <input
              required
              type="date"
              id="v40-filter-end"
              min={draft.start}
              value={draft.end}
              onChange={(e) => set({ ...draft, preset: 'custom', end: e.target.value })}
            />
          </label>
        </div>
        <h3>{t('Ca & thương hiệu', 'Shifts & brands')}</h3>
        <div className="x-two">
          {options('brandIds', t('Thương hiệu', 'Brand'), data.brands)}
          {options('platformIds', t('Nền tảng', 'Platform'), data.platforms)}
          {options('campaignIds', t('Chiến dịch', 'Campaign'), data.campaigns)}
          <label>
            {t('Trạng thái ca', 'Shift status')}
            <select
              id="v40-filter-status"
              value={draft.shiftStatus || ''}
              onChange={(e) =>
                set({ ...draft, shiftStatus: e.target.value as DashboardFilters['shiftStatus'] })
              }
            >
              <option value="">{any}</option>
              {(['scheduled', 'preparing', 'live', 'paused', 'completed'] as const).map((v) => (
                <option key={v} value={v}>
                  {shiftStatusText(v, language)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Studio
            <select value={draft.studio || ''} onChange={(e) => set({ ...draft, studio: e.target.value })}>
              <option value="">{any}</option>
              {Array.from(new Set(data.shifts.map((s) => s.studio).filter(Boolean))).map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <h3>{t('Vận hành & nhân sự', 'Operations & staffing')}</h3>
        <div className="x-two">
          {options('hostIds', 'Host', people)}
          {options('supportIds', t('Trợ live', 'Support'), people)}
          {options('technicalIds', t('Kỹ thuật', 'Technical'), people)}
          <label>
            {t('Link livestream', 'Stream link')}
            <select
              value={draft.linkFilter || ''}
              onChange={(e) =>
                set({ ...draft, linkFilter: e.target.value as DashboardFilters['linkFilter'] })
              }
            >
              <option value="">{any}</option>
              <option value="yes">{t('Có link', 'With link')}</option>
              <option value="no">{t('Chưa có link', 'Missing link')}</option>
            </select>
          </label>
        </div>
        <label>
          {t('Tên ca, thương hiệu hoặc mã ca', 'Shift, brand or ID')}
          <input
            type="search"
            value={draft.shiftQuery || ''}
            onChange={(e) => set({ ...draft, shiftQuery: e.target.value })}
          />
        </label>
        <div className="x-actions">
          <button
            type="button"
            className="btn small"
            onClick={() => {
              reset()
              close()
            }}
          >
            {t('Đặt lại', 'Reset')}
          </button>
          <button type="button" className="btn small ghost" onClick={close}>
            {t('Hủy', 'Cancel')}
          </button>
          <button type="submit" className="btn small primary">
            {t('Áp dụng', 'Apply')}
          </button>
        </div>
      </form>
    </WorkspaceDialog>
  )
}
