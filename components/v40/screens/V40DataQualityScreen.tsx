'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
import type { V40DataQualityCheck } from '@/lib/v40-frontend/contracts'
import {
  useV40Mutation,
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40_AS_OF_MINUTES, V40_DEMO_DAY } from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import {
  formatDateVn,
  formatMinutesHm,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import { V40Empty, V40MainFrame, V40Notice } from '../common/V40Primitives'

const SEVERITY_META: Record<V40DataQualityCheck['severity'], { vi: string; en: string; tone: string }> = {
  critical: { vi: 'Nghiêm trọng', en: 'Critical', tone: 'red' },
  warning: { vi: 'Cảnh báo', en: 'Warning', tone: 'amber' },
  info: { vi: 'Thông tin', en: 'Info', tone: 'blue' },
}

export function V40DataQualityScreen() {
  const router = useRouter()
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const [severityFilter, setSeverityFilter] = React.useState<'' | V40DataQualityCheck['severity']>('')
  const [categoryFilter, setCategoryFilter] = React.useState<'' | V40DataQualityCheck['category']>('')
  const [search, setSearch] = React.useState('')

  const checksQuery = useV40Query(ds => ds.listDataQualityChecks(), [])
  const resolveMut = useV40Mutation((ds, id: string) => ds.resolveDataQualityCheck(id))

  const checks = React.useMemo(() => checksQuery.data ?? [], [checksQuery.data])

  const filteredChecks = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return checks
      .filter(c => !severityFilter || c.severity === severityFilter)
      .filter(c => !categoryFilter || c.category === categoryFilter)
      .filter(c => !q || `${c.title} ${c.category} ${c.targetScreen}`.toLowerCase().includes(q))
  }, [categoryFilter, checks, search, severityFilter])

  const handleResolve = async (check: V40DataQualityCheck) => {
    if (!canManage) return
    const res = await resolveMut.execute(check.id)
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể đánh dấu đã xử lý.', 'Resolve failed.'), 'error')
      return
    }
    showToast(t(`Đã xử lý cảnh báo: ${check.title}`, `Resolved: ${check.title}`), 'success')
    await checksQuery.retry()
  }

  const exportQualityXlsx = () => {
    const rows = filteredChecks.map(c => ({
      'Mã': c.id,
      'Vấn đề': c.title,
      'Nhóm': c.category,
      'Mức độ': SEVERITY_META[c.severity].vi,
      'Số mục ảnh hưởng': c.affectedCount,
      'Trạng thái': c.status,
      'Màn xử lý': `/${c.targetScreen}`,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'DataQuality')
    XLSX.writeFile(wb, `ADA_OPS_ChatLuongDuLieu_${V40_DEMO_DAY}.xlsx`)
    showToast(t('Đã xuất danh sách kiểm tra chất lượng dữ liệu.', 'Exported data quality report.'), 'success')
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Chất lượng dữ liệu', 'Data Quality')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · {role}
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Chất lượng dữ liệu', 'Data Quality')}
      contentTestId="v40-data-quality-screen"
    >
      <div className="z long-exempt12 hr25">
        <div className="zhead">
          <h1>{t('Chất lượng dữ liệu', 'Data Quality Checks')}</h1>
          <span style={{ flex: 1 }} />
          <div className="zactions">
            <button type="button" className="zb" onClick={() => router.push('/workforce')}>
              {t('Hiệu suất', 'Workforce')}
            </button>
            <button type="button" className="zb" onClick={exportQualityXlsx}>
              <V40HtmlIcon name="download" /> {t('Xuất Excel', 'Export')}
            </button>
            <button type="button" className="zb pri" onClick={() => void checksQuery.retry()}>
              <V40HtmlIcon name="refresh" /> {t('Kiểm tra lại', 'Re-scan')}
            </button>
          </div>
        </div>

      {/* Summary KPIs */}
      <div className="cards24">
        <button type="button" className="box24" onClick={() => setSeverityFilter('')}>
          <span>{t('Tất cả', 'All Checks')}</span>
          <strong>{checks.length}</strong>
        </button>
        <button type="button" className="box24 red" onClick={() => setSeverityFilter('critical')}>
          <span>{t('Nghiêm trọng', 'Critical')}</span>
          <strong>{checks.filter(c => c.severity === 'critical' && c.status !== 'good').length}</strong>
        </button>
        <button type="button" className="box24 amber" onClick={() => setSeverityFilter('warning')}>
          <span>{t('Cảnh báo', 'Warning')}</span>
          <strong>{checks.filter(c => c.severity === 'warning' && c.status !== 'good').length}</strong>
        </button>
        <button type="button" className="box24 green" onClick={() => setSeverityFilter('')}>
          <span>{t('Đã đạt', 'Healthy')}</span>
          <strong>{checks.filter(c => c.status === 'good').length}</strong>
        </button>
      </div>

      <div className="zslicers" style={{ marginTop: 12 }}>
        <input
          type="search"
          className="control"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={t('Tìm tiêu chí kiểm tra…', 'Search quality check…')}
        />
        <select aria-label={t('Nhóm dữ liệu', 'Category')} className="control" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value as '' | V40DataQualityCheck['category'])}>
          <option value="">{t('Tất cả nhóm', 'All categories')}</option>
          <option value="shifts">shifts</option>
          <option value="staffing">staffing</option>
          <option value="reports">reports</option>
          <option value="payroll">payroll</option>
        </select>
        <select aria-label={t('Mức độ', 'Severity')} className="control" value={severityFilter} onChange={e => setSeverityFilter(e.target.value as '' | V40DataQualityCheck['severity'])}>
          <option value="">{t('Mọi mức độ', 'All severities')}</option>
          <option value="critical">{t('Nghiêm trọng', 'Critical')}</option>
          <option value="warning">{t('Cảnh báo', 'Warning')}</option>
          <option value="info">{t('Thông tin', 'Info')}</option>
        </select>
      </div>

      {!canManage && (
        <V40Notice tone="info">
          {t('Tài khoản Member xem tình trạng dữ liệu tổng quát; Admin/Leader có quyền xác nhận xử lý.', 'Member role has read-only access to quality checks.')}
        </V40Notice>
      )}

      {filteredChecks.length === 0 ? (
        <V40Empty title={t('Không có vấn đề dữ liệu', 'No data quality issues')} hint={t('Mọi kiểm tra đều đạt tiêu chuẩn.', 'All checks passed.')} />
      ) : (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>{t('Vấn đề', 'Check')}</th>
                <th>{t('Nhóm', 'Category')}</th>
                <th>{t('Mức độ', 'Severity')}</th>
                <th>{t('Ảnh hưởng', 'Affected')}</th>
                <th>{t('Trạng thái', 'Status')}</th>
                <th>{t('Hành động', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredChecks.map(c => {
                const meta = SEVERITY_META[c.severity]
                return (
                  <tr key={c.id}>
                    <td><strong>{c.title}</strong></td>
                    <td><span className="tag">{c.category}</span></td>
                    <td><span className={`tag ${meta.tone}`}>{t(meta.vi, meta.en)}</span></td>
                    <td>{c.affectedCount}</td>
                    <td>
                      <span className={`tag ${c.status === 'good' ? 'green' : 'amber'}`}>
                        {c.status === 'good' ? t('Đạt', 'Good') : t('Cần xử lý', c.status)}
                      </span>
                    </td>
                    <td>
                      <div className="row wrap inline">
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => router.push(c.targetScreen === 'home' ? '/' : `/${c.targetScreen}`)}
                        >
                          {t('Mở màn xử lý', 'Go to Screen')}
                        </button>
                        {canManage && c.status !== 'good' && (
                          <button
                            type="button"
                            className="btn small primary"
                            disabled={resolveMut.pending}
                            onClick={() => void handleResolve(c)}
                          >
                            {t('Đánh dấu đạt', 'Mark Resolved')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      </div>
    </V40MainFrame>
  )
}
