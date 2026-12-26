'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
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
  formatVnd,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import { V40Empty, V40MainFrame, V40Notice } from '../common/V40Primitives'

type PayrollTab = 'workspace' | 'periods' | 'rates'

export function V40PayrollScreen() {
  const router = useRouter()
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const isAdmin = role === 'Admin'

  const [tab, setTab] = React.useState<PayrollTab>('workspace')
  const [selectedPeriodId, setSelectedPeriodId] = React.useState<string>('')
  const [search, setSearch] = React.useState('')

  const periodsQuery = useV40Query(ds => ds.listPayrollPeriods(), [])
  const linesQuery = useV40Query(
    ds => ds.listPayrollLines(selectedPeriodId || undefined),
    [selectedPeriodId],
  )

  const lockMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.togglePayrollPeriodLock>[0]) => ds.togglePayrollPeriodLock(input),
  )

  const periods = React.useMemo(() => periodsQuery.data ?? [], [periodsQuery.data])
  const activePeriod = periods.find(p => p.id === selectedPeriodId) ?? periods[0] ?? null
  const lines = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return (linesQuery.data ?? [])
      .filter(l => !activePeriod || l.periodId === activePeriod.id)
      .filter(l => !q || `${l.staffName} ${l.role} ${l.status}`.toLowerCase().includes(q))
  }, [activePeriod, linesQuery.data, search])

  if (!isAdmin) {
    return (
      <V40MainFrame
        heading={
          <div className="heading">
            <div>
              <h1>{t('Bảng lương', 'Payroll')}</h1>
              <p id="subtitle" className="subtitle">{role}</p>
            </div>
            <div className="row wrap inline" id="heading-actions" />
          </div>
        }
        contentAriaLabel={t('Bảng lương', 'Payroll')}
        contentTestId="v40-payroll-screen"
      >
        <div className="z long-exempt12 hr25">
          <div className="p27">
            <div className="zhead">
              <h1>{t('Bảng lương', 'Payroll')}</h1>
              <span style={{ flex: 1 }} />
              <div className="zactions">
                <button type="button" className="zb pri" onClick={() => router.push('/my-payslip')}>
                  {t('Phiếu lương của tôi', 'My Payslip')}
                </button>
              </div>
            </div>
            <V40Notice tone="warning">
              {t(
                'Bạn không có quyền truy cập bảng lương (403). Bảng lương doanh nghiệp chỉ dành cho Admin.',
                'Access restricted (403). Company payroll is Admin-only; view your personal payslip instead.',
              )}
            </V40Notice>
          </div>
        </div>
      </V40MainFrame>
    )
  }

  const handleToggleLock = async () => {
    if (!activePeriod) return
    const nextLock = activePeriod.status !== 'locked'
    const res = await lockMut.execute({
      periodId: activePeriod.id,
      expectedVersion: activePeriod.version,
      lock: nextLock,
    })
    if (!res.ok) {
      showToast(
        res.error?.code === 'STALE_DATA'
          ? t('Kỳ lương đã thay đổi (STALE_DATA). Đang tải lại.', 'Period version conflict (STALE_DATA). Reloading.')
          : (res.error?.message ?? t('Không thể đổi trạng thái khóa kỳ lương.', 'Toggle lock failed.')),
        'error',
      )
      await periodsQuery.retry()
      return
    }
    showToast(
      nextLock
        ? t(`Đã khóa sổ kỳ lương ${activePeriod.label}.`, `Locked period ${activePeriod.label}.`)
        : t(`Đã mở lại kỳ lương ${activePeriod.label}.`, `Reopened period ${activePeriod.label}.`),
      'success',
    )
    await Promise.all([periodsQuery.retry(), linesQuery.retry()])
  }

  const exportPayrollXlsx = () => {
    const rows = lines.map(l => ({
      'Mã dòng': l.id,
      'Nhân sự': l.staffName,
      'Vai trò': l.role,
      'Giờ công': l.workedHours,
      'Phân đoạn': l.approvedSegmentsCount,
      'Lương cơ bản': l.basePayVnd,
      'Thưởng / OT': l.bonusVnd,
      'Khấu trừ': l.deductionVnd,
      'Thực lĩnh (VND)': l.netPayVnd,
      'Trạng thái': l.status,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Payroll')
    XLSX.writeFile(wb, `ADA_OPS_BangLuong_${activePeriod?.id ?? V40_DEMO_DAY}.xlsx`)
    showToast(t('Đã xuất bảng lương Excel.', 'Exported payroll Excel.'), 'success')
  }

  const totalGross = lines.reduce((acc, l) => acc + l.basePayVnd + l.bonusVnd, 0)
  const totalNet = lines.reduce((acc, l) => acc + l.netPayVnd, 0)
  const totalHours = lines.reduce((acc, l) => acc + l.workedHours, 0)

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Bảng lương', 'Payroll')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · Admin
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Bảng lương', 'Payroll')}
      contentTestId="v40-payroll-screen"
    >
      <div className="z long-exempt12 hr25">
        <div className="p27">
          <div className="zhead">
            <h1>{t('Bảng lương', 'Payroll')}</h1>
            <span style={{ flex: 1 }} />
            <div className="zactions">
              <button type="button" className="zb" onClick={() => router.push('/my-payslip')}>
                {t('Phiếu lương cá nhân', 'My Payslip')}
              </button>
              <button type="button" className="zb" onClick={exportPayrollXlsx}>
                <V40HtmlIcon name="download" /> {t('Xuất Excel', 'Export XLSX')}
              </button>
              {activePeriod && (
                <button type="button" className="zb pri" disabled={lockMut.pending} onClick={() => void handleToggleLock()}>
                  <V40HtmlIcon name="shield" />{' '}
                  {activePeriod.status === 'locked' ? t('Mở khóa kỳ', 'Unlock Period') : t('Khóa sổ kỳ lương', 'Lock Period')}
                </button>
              )}
            </div>
          </div>

          <div className="p27tabs">
            <div className="ztabs" role="tablist">
              {([
                ['workspace', 'Bảng tính lương', 'Payroll Workspace'],
                ['periods', 'Danh sách kỳ lương', 'Periods'],
                ['rates', 'Đơn giá tham chiếu', 'Rate Cards'],
              ] as const).map(([key, vi, en]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  className={`zb${tab === key ? ' on' : ''}`}
                  onClick={() => setTab(key)}
                >
                  {t(vi, en)}
                </button>
              ))}
            </div>
          </div>

      {activePeriod && (
        <div className="row wrap inline" style={{ marginTop: 12, justifyContent: 'space-between' }}>
          <div className="row wrap inline">
            <select
              aria-label={t('Chọn kỳ lương', 'Select payroll period')}
              className="control"
              value={activePeriod.id}
              onChange={e => setSelectedPeriodId(e.target.value)}
            >
              {periods.map(p => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.status === 'locked' ? t('Đã khóa', 'Locked') : t('Đang mở', 'Open')} · v{p.version})
                </option>
              ))}
            </select>
            <span className={`tag ${activePeriod.status === 'locked' ? 'green' : 'amber'}`}>
              {activePeriod.status === 'locked' ? t('Đã khóa sổ', 'Locked') : t('Kỳ nháp / mở', 'Open')} · rev {activePeriod.revision}
            </span>
          </div>
          <input
            type="search"
            className="control"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t('Tìm nhân sự, vai trò…', 'Search staff, role…')}
          />
        </div>
      )}

      {/* KPIs */}
      <div className="p27kpis" style={{ marginTop: 12 }}>
        <div className="zk"><span>{t('Tổng thực lĩnh kỳ', 'Total Net Pay')}</span><strong>{formatVnd(totalNet)}</strong><small>{lines.length} {t('dòng lương', 'lines')}</small></div>
        <div className="zk"><span>{t('Tổng lương gộp', 'Gross Pay')}</span><strong>{formatVnd(totalGross)}</strong><small>{t('Cơ bản + thưởng/OT', 'Base + bonus/OT')}</small></div>
        <div className="zk"><span>{t('Tổng giờ công duyệt', 'Approved Hours')}</span><strong>{totalHours.toFixed(1)} h</strong><small>{t('Theo phân đoạn', 'Approved segments')}</small></div>
      </div>

      {tab === 'workspace' && (
        <section className="panel card14" style={{ marginTop: 14 }}>
          {lines.length === 0 ? (
            <V40Empty title={t('Chưa có dòng lương', 'No payroll lines')} hint={t('Chọn kỳ khác hoặc xóa bộ lọc.', 'Select another period or clear search.')} />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Nhân sự', 'Staff')}</th>
                    <th>{t('Vai trò', 'Role')}</th>
                    <th>{t('Giờ công', 'Hours')}</th>
                    <th>{t('Khung duyệt', 'Segments')}</th>
                    <th>{t('Cơ bản', 'Base')}</th>
                    <th>{t('Thưởng / OT', 'Bonus')}</th>
                    <th>{t('Khấu trừ', 'Deduction')}</th>
                    <th>{t('Thực lĩnh', 'Net Pay')}</th>
                    <th>{t('Trạng thái', 'Status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map(l => (
                    <tr key={l.id}>
                      <td><strong>{l.staffName}</strong></td>
                      <td>{l.role}</td>
                      <td>{l.workedHours.toFixed(1)} h</td>
                      <td>{l.approvedSegmentsCount}</td>
                      <td>{formatVnd(l.basePayVnd)}</td>
                      <td>{formatVnd(l.bonusVnd)}</td>
                      <td>{formatVnd(l.deductionVnd)}</td>
                      <td><strong>{formatVnd(l.netPayVnd)}</strong></td>
                      <td><span className={`tag ${l.status === 'locked' ? 'green' : 'blue'}`}>{l.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'periods' && (
        <section className="panel card14" style={{ marginTop: 14 }}>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Kỳ lương', 'Period')}</th>
                  <th>{t('Từ – Đến', 'Range')}</th>
                  <th>{t('Trạng thái', 'Status')}</th>
                  <th>Version</th>
                  <th>{t('Tổng thực lĩnh', 'Net Total')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {periods.map(p => (
                  <tr key={p.id}>
                    <td><strong>{p.label}</strong></td>
                    <td>{formatDateVn(p.startDate)} – {formatDateVn(p.endDate)}</td>
                    <td><span className={`tag ${p.status === 'locked' ? 'green' : 'amber'}`}>{p.status}</span></td>
                    <td>v{p.version} (rev {p.revision})</td>
                    <td>{formatVnd(p.totalNetPayVnd)}</td>
                    <td>
                      <button type="button" className="btn small" onClick={() => { setSelectedPeriodId(p.id); setTab('workspace') }}>
                        {t('Mở kỳ', 'Inspect')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'rates' && (
        <section className="panel card14" style={{ marginTop: 14 }}>
          <V40Notice tone="info">
            {t('Đơn giá tham chiếu theo vai trò mẫu V40: Host 150.000 ₫/h, Trợ live 95.000 ₫/h, Kỹ thuật 115.000 ₫/h.', 'Demo rate reference: Host 150k/h, Support 95k/h, Technical 115k/h.')}
          </V40Notice>
        </section>
      )}
        </div>
      </div>
    </V40MainFrame>
  )
}
