'use client'

import * as React from 'react'
import * as XLSX from 'xlsx'
import type * as echarts from 'echarts'
import {
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import {
  addV40Days,
  V40_AS_OF_MINUTES,
  V40_BRAND_NAMES,
  V40_DEMO_DAY,
  V40_PLATFORM_NAMES,
} from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import {
  formatDateVn,
  formatDayMonthVn,
  formatMinutesHm,
  formatVnd,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import { V40Chart } from '../common/V40Chart'
import { V40Empty } from '../common/V40Primitives'

type BiTopic = 'revenue' | 'ops' | 'quality' | 'compare'
type RangePreset = '7' | '14' | '30' | 'custom'

export function V40AnalyticsScreen() {
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()

  const [topic, setTopic] = React.useState<BiTopic>('revenue')
  const [rangePreset, setRangePreset] = React.useState<RangePreset>('14')
  const [fromDate, setFromDate] = React.useState(addV40Days(V40_DEMO_DAY, -6))
  const [toDate, setToDate] = React.useState(addV40Days(V40_DEMO_DAY, 7))
  const [brandFilter, setBrandFilter] = React.useState('')
  const [platformFilter, setPlatformFilter] = React.useState('')
  const [onlyApproved, setOnlyApproved] = React.useState(false)

  const reportsQuery = useV40Query(ds => ds.listReports(), [])
  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts(), [])

  const reports = React.useMemo(() => reportsQuery.data ?? [], [reportsQuery.data])
  const shifts = React.useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data])

  const applyRangePreset = (preset: RangePreset) => {
    setRangePreset(preset)
    if (preset === '7') {
      setFromDate(addV40Days(V40_DEMO_DAY, -3))
      setToDate(addV40Days(V40_DEMO_DAY, 3))
    } else if (preset === '14') {
      setFromDate(addV40Days(V40_DEMO_DAY, -6))
      setToDate(addV40Days(V40_DEMO_DAY, 7))
    } else if (preset === '30') {
      setFromDate(addV40Days(V40_DEMO_DAY, -14))
      setToDate(addV40Days(V40_DEMO_DAY, 15))
    }
  }

  const scopedShifts = React.useMemo(() => {
    return shifts
      .filter(s => !s.archived && s.date >= fromDate && s.date <= toDate)
      .filter(s => !brandFilter || s.brandName === brandFilter)
      .filter(s => !platformFilter || s.platformName === platformFilter)
  }, [brandFilter, fromDate, platformFilter, shifts, toDate])

  const reportByShift = React.useMemo(
    () => new Map(reports.map(r => [r.shiftId, r])),
    [reports],
  )

  const scopedRows = React.useMemo(() => {
    return scopedShifts
      .map(s => {
        const rep = reportByShift.get(s.id) ?? null
        return { shift: s, report: rep }
      })
      .filter(row => !onlyApproved || row.report?.status === 'approved')
  }, [onlyApproved, reportByShift, scopedShifts])

  const kpis = React.useMemo(() => {
    const withRep = scopedRows.filter(x => x.report && (!onlyApproved || x.report.status === 'approved'))
    const gmv = withRep.reduce((acc, x) => acc + (x.report?.gmvVnd ?? 0), 0)
    const orders = withRep.reduce((acc, x) => acc + (x.report?.ordersCount ?? 0), 0)
    const views = withRep.reduce((acc, x) => acc + (x.report?.viewsCount ?? 0), 0)
    const doneShifts = scopedRows.filter(x => x.shift.status === 'done').length
    return {
      shiftsCount: scopedRows.length,
      doneRate: scopedRows.length > 0 ? Math.round((doneShifts / scopedRows.length) * 100) : 0,
      gmv,
      orders,
      aov: orders > 0 ? Math.round(gmv / orders) : 0,
      views,
    }
  }, [onlyApproved, scopedRows])

  // Daily trend chart option
  const dailyOption = React.useMemo<echarts.EChartsCoreOption>(() => {
    const map = new Map<string, { gmv: number; shifts: number }>()
    for (const row of scopedRows) {
      const cur = map.get(row.shift.date) ?? { gmv: 0, shifts: 0 }
      cur.shifts += 1
      cur.gmv += row.report?.gmvVnd ?? 0
      map.set(row.shift.date, cur)
    }
    const dates = [...map.keys()].sort()
    return {
      tooltip: { trigger: 'axis' },
      legend: { bottom: 0 },
      grid: { left: 16, right: 16, top: 20, bottom: 36, containLabel: true },
      xAxis: { type: 'category', data: dates.map(formatDayMonthVn) },
      yAxis: [
        { type: 'value', name: 'GMV (M)', axisLabel: { formatter: (v: number) => `${Math.round(v / 1_000_000)}M` } },
        { type: 'value', name: t('Ca', 'Shifts') },
      ],
      series: [
        { name: 'GMV', type: 'bar', data: dates.map(d => map.get(d)?.gmv ?? 0), itemStyle: { color: '#2768e7', borderRadius: 4 } },
        { name: t('Số ca', 'Shifts'), type: 'line', yAxisIndex: 1, data: dates.map(d => map.get(d)?.shifts ?? 0), itemStyle: { color: '#0ca897' } },
      ],
    }
  }, [scopedRows, t])

  // Brand breakdown donut option
  const brandOption = React.useMemo<echarts.EChartsCoreOption>(() => {
    const byBrand = new Map<string, number>()
    for (const row of scopedRows) {
      const val = topic === 'ops' ? 1 : (row.report?.gmvVnd ?? 0)
      byBrand.set(row.shift.brandName, (byBrand.get(row.shift.brandName) ?? 0) + val)
    }
    return {
      tooltip: { trigger: 'item' },
      legend: { bottom: 0 },
      series: [
        {
          type: 'pie',
          radius: ['45%', '75%'],
          center: ['50%', '44%'],
          data: [...byBrand.entries()].map(([name, value]) => ({ name, value })),
        },
      ],
    }
  }, [scopedRows, topic])

  const exportBiWorkbook = () => {
    const sheetRows = scopedRows.map(({ shift, report }) => ({
      'Mã ca': shift.code,
      'Ngày': shift.date,
      'Thương hiệu': shift.brandName,
      'Nền tảng': shift.platformName,
      'Studio': shift.studio || '—',
      'Trạng thái ca': shift.status,
      'Trạng thái báo cáo': report?.status ?? 'missing',
      'GMV (VND)': report?.gmvVnd ?? 0,
      'Đơn hàng': report?.ordersCount ?? 0,
      'Lượt xem': report?.viewsCount ?? 0,
    }))
    const ws = XLSX.utils.json_to_sheet(sheetRows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Analytics')
    XLSX.writeFile(wb, `ADA_OPS_PhanTich_${fromDate}_${toDate}.xlsx`)
    showToast(t('Đã xuất dữ liệu phân tích ra Excel.', 'Exported BI workbook.'), 'success')
  }

  return (
    <div className="z" data-testid="v40-analytics-screen">
      <div className="heading">
        <div>
          <h1>{t('Phân tích & BI vận hành', 'Analytics & Business Intelligence')}</h1>
          <p id="subtitle" className="subtitle">
            <span>{formatDateVn(fromDate)} – {formatDateVn(toDate)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · {role}
          </p>
        </div>
        <div className="row wrap inline" id="heading-actions">
          <select aria-label={t('Khoảng thời gian', 'Period')} className="control" value={rangePreset} onChange={e => applyRangePreset(e.target.value as RangePreset)}>
            <option value="7">{t('7 ngày quanh mốc', '7 days')}</option>
            <option value="14">{t('14 ngày', '14 days')}</option>
            <option value="30">{t('30 ngày', '30 days')}</option>
            <option value="custom">{t('Tùy chọn', 'Custom')}</option>
          </select>
          <button type="button" className="btn primary" onClick={exportBiWorkbook}>
            <V40HtmlIcon name="download" /> {t('Xuất Excel', 'Export Excel')}
          </button>
        </div>
      </div>

      {/* Topic Tabs */}
      <div className="tabs" role="tablist">
        {([
          ['revenue', 'Doanh thu & GMV', 'Revenue & GMV'],
          ['ops', 'Vận hành & Định biên', 'Operations'],
          ['quality', 'Độ phủ báo cáo', 'Report Coverage'],
          ['compare', 'So sánh thương hiệu', 'Brand Mix'],
        ] as const).map(([key, vi, en]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={topic === key}
            className={`tab ${topic === key ? 'on' : ''}`}
            onClick={() => setTopic(key)}
          >
            {t(vi, en)}
          </button>
        ))}
      </div>

      {/* Slicers */}
      <div className="zslicers">
        <input type="date" aria-label={t('Từ ngày', 'From')} className="control" value={fromDate} onChange={e => { setFromDate(e.target.value); setRangePreset('custom') }} />
        <input type="date" aria-label={t('Đến ngày', 'To')} className="control" value={toDate} onChange={e => { setToDate(e.target.value); setRangePreset('custom') }} />
        <select aria-label={t('Thương hiệu', 'Brand')} className="control" value={brandFilter} onChange={e => setBrandFilter(e.target.value)}>
          <option value="">{t('Tất cả thương hiệu', 'All brands')}</option>
          {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
        </select>
        <select aria-label={t('Nền tảng', 'Platform')} className="control" value={platformFilter} onChange={e => setPlatformFilter(e.target.value)}>
          <option value="">{t('Tất cả nền tảng', 'All platforms')}</option>
          {V40_PLATFORM_NAMES.map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        <label className="row wrap inline">
          <input type="checkbox" checked={onlyApproved} onChange={e => setOnlyApproved(e.target.checked)} />
          <span>{t('Chỉ báo cáo đã duyệt', 'Approved only')}</span>
        </label>
      </div>

      {/* KPI Cards */}
      <div className="zkpis">
        <div className="zk"><span>{t('Số ca trong kỳ', 'Shifts')}</span><strong>{kpis.shiftsCount}</strong><small>{kpis.doneRate}% {t('hoàn thành', 'done')}</small></div>
        <div className="zk"><span>GMV</span><strong>{formatVnd(kpis.gmv)}</strong><small>{onlyApproved ? t('Đã duyệt', 'Approved') : t('Tạm tính + duyệt', 'All reports')}</small></div>
        <div className="zk"><span>{t('Đơn hàng', 'Orders')}</span><strong>{kpis.orders}</strong><small>AOV {formatVnd(kpis.aov)}</small></div>
        <div className="zk"><span>{t('Lượt xem', 'Views')}</span><strong>{kpis.views.toLocaleString('vi-VN')}</strong><small>{role}</small></div>
      </div>

      {scopedRows.length === 0 ? (
        <V40Empty title={t('Chưa có dữ liệu phân tích', 'No analytics data')} hint={t('Thử mở rộng khoảng ngày hoặc xóa bộ lọc.', 'Expand date range or clear filters.')} />
      ) : (
        <>
          <div className="zboards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14, marginTop: 14 }}>
            <article className="zcard" style={{ padding: 14 }}>
              <div className="zct"><b>{t('Diễn biến GMV & số ca theo ngày', 'Daily GMV & Shift Volume')}</b></div>
              <V40Chart option={dailyOption} height={280} ariaLabel={t('Biểu đồ GMV và số ca theo ngày', 'Daily GMV and shifts chart')} />
            </article>
            <article className="zcard" style={{ padding: 14 }}>
              <div className="zct"><b>{topic === 'ops' ? t('Tỷ trọng ca theo thương hiệu', 'Shift Share by Brand') : t('Tỷ trọng GMV theo thương hiệu', 'GMV Share by Brand')}</b></div>
              <V40Chart option={brandOption} height={280} ariaLabel={t('Biểu đồ tỷ trọng theo thương hiệu', 'Brand share chart')} />
            </article>
          </div>

          <section className="zp zsource" style={{ marginTop: 16 }}>
            <div className="line17">
              <h3>{t('Ca đóng góp', 'Contributing Shifts')} · {scopedRows.length}</h3>
            </div>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table>
                <thead>
                  <tr>
                    <th>{t('Mã ca', 'Shift')}</th>
                    <th>{t('Ngày', 'Date')}</th>
                    <th>{t('Thương hiệu', 'Brand')}</th>
                    <th>{t('Nền tảng', 'Platform')}</th>
                    <th>GMV</th>
                    <th>{t('Đơn', 'Orders')}</th>
                    <th>{t('Lượt xem', 'Views')}</th>
                    <th>{t('Báo cáo', 'Report')}</th>
                  </tr>
                </thead>
                <tbody>
                  {scopedRows.slice(0, 40).map(({ shift, report }) => (
                    <tr key={shift.id}>
                      <td><strong>{shift.code}</strong></td>
                      <td>{formatDayMonthVn(shift.date)}</td>
                      <td>{shift.brandName}</td>
                      <td>{shift.platformName}</td>
                      <td>{report?.gmvVnd != null ? formatVnd(report.gmvVnd) : '—'}</td>
                      <td>{report?.ordersCount ?? '—'}</td>
                      <td>{report?.viewsCount ?? '—'}</td>
                      <td><span className="tag">{report?.status ?? 'missing'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
