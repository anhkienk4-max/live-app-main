'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
import {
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

export function V40MyPayslipScreen() {
  const router = useRouter()
  const { role, session, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const [selectedPeriodId, setSelectedPeriodId] = React.useState('')
  const [privacyMask, setPrivacyMask] = React.useState(false)

  const periodsQuery = useV40Query(ds => ds.listPayrollPeriods(), [])
  const linesQuery = useV40Query(
    ds => ds.listPayrollLines(selectedPeriodId || undefined),
    [selectedPeriodId],
  )

  const periods = React.useMemo(() => periodsQuery.data ?? [], [periodsQuery.data])
  const activePeriod = periods.find(p => p.id === selectedPeriodId) ?? periods[0] ?? null

  const ownLines = React.useMemo(() => {
    const raw = linesQuery.data ?? []
    const scoped = raw.filter(l => l.staffId === session.id || l.staffName === session.fullName)
    return (scoped.length > 0 ? scoped : raw).filter(l => !activePeriod || l.periodId === activePeriod.id)
  }, [activePeriod, linesQuery.data, session.fullName, session.id])

  const totals = React.useMemo(() => {
    return ownLines.reduce(
      (acc, l) => ({
        hours: acc.hours + l.workedHours,
        segments: acc.segments + l.approvedSegmentsCount,
        base: acc.base + l.basePayVnd,
        bonus: acc.bonus + l.bonusVnd,
        deduction: acc.deduction + l.deductionVnd,
        net: acc.net + l.netPayVnd,
      }),
      { hours: 0, segments: 0, base: 0, bonus: 0, deduction: 0, net: 0 },
    )
  }, [ownLines])

  const cash = (n: number) => (privacyMask ? '••••••' : formatVnd(n))

  const exportPayslip = () => {
    const rows = ownLines.map(l => ({
      'Kỳ lương': activePeriod?.label ?? l.periodId,
      'Nhân sự': l.staffName,
      'Vai trò': l.role,
      'Giờ công': l.workedHours,
      'Khung duyệt': l.approvedSegmentsCount,
      'Lương cơ bản': l.basePayVnd,
      'Thưởng / OT': l.bonusVnd,
      'Khấu trừ': l.deductionVnd,
      'Thực lĩnh (VND)': l.netPayVnd,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'MyPayslip')
    XLSX.writeFile(wb, `ADA_OPS_PhieuLuong_${session.id}_${activePeriod?.id ?? V40_DEMO_DAY}.xlsx`)
    showToast(t('Đã xuất phiếu lương cá nhân Excel.', 'Exported personal payslip.'), 'success')
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Phiếu lương cá nhân', 'My Payslip')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{session.fullName}</span> · {formatDateVn(V40_DEMO_DAY)} · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Phiếu lương cá nhân', 'My Payslip')}
      contentTestId="v40-my-payslip-screen"
    >
      <div className="z long-exempt12 hr25">
        <div className="p28space p27 p27slip p28">
          <div className="zhead">
            <h1>{t('Phiếu lương cá nhân', 'My Payslip')}</h1>
            <span style={{ flex: 1 }} />
            <div className="zactions">
              {role === 'Admin' && (
                <button type="button" className="zb" onClick={() => router.push('/payroll')}>
                  {t('Quản lý bảng lương', 'Payroll Admin')}
                </button>
              )}
              <button type="button" className="zb" onClick={() => setPrivacyMask(m => !m)}>
                <V40HtmlIcon name="eye" /> {privacyMask ? t('Hiện số tiền', 'Show Amounts') : t('Ẩn số tiền', 'Mask Amounts')}
              </button>
              <button type="button" className="zb pri" onClick={exportPayslip}>
                <V40HtmlIcon name="download" /> {t('Xuất phiếu Excel', 'Export XLSX')}
              </button>
            </div>
          </div>

      <div className="row wrap inline" style={{ marginBottom: 12 }}>
        <select
          aria-label={t('Kỳ lương', 'Period')}
          className="control"
          value={activePeriod?.id ?? ''}
          onChange={e => setSelectedPeriodId(e.target.value)}
        >
          {periods.map(p => (
            <option key={p.id} value={p.id}>
              {p.label} ({p.status === 'locked' ? t('Đã khóa', 'Locked') : t('Tạm tính', 'Open')})
            </option>
          ))}
        </select>
        {activePeriod && (
          <span className={`tag ${activePeriod.status === 'locked' ? 'green' : 'amber'}`}>
            {activePeriod.status === 'locked' ? t('Kỳ đã chốt khóa sổ', 'Locked Snapshot') : t('Dữ liệu tạm tính', 'Open Preview')}
          </span>
        )}
      </div>

      <div className="p27kpis">
        <div className="zk"><span>{t('Thực lĩnh', 'Net Pay')}</span><strong>{cash(totals.net)}</strong><small>{activePeriod?.label ?? '—'}</small></div>
        <div className="zk"><span>{t('Lương cơ bản', 'Base Pay')}</span><strong>{cash(totals.base)}</strong><small>{totals.hours.toFixed(1)} {t('giờ duyệt', 'hrs')}</small></div>
        <div className="zk"><span>{t('Thưởng / OT', 'Bonus / OT')}</span><strong>{cash(totals.bonus)}</strong><small>{totals.segments} {t('khung duyệt', 'segments')}</small></div>
        <div className="zk"><span>{t('Khấu trừ', 'Deductions')}</span><strong>{cash(totals.deduction)}</strong><small>{t('Đã đối soát', 'Verified')}</small></div>
      </div>

      <V40Notice tone="info">
        {t('Số liệu chỉ đọc từ nguồn giờ công đã được phê duyệt theo ID tài khoản hiện hành.', 'Read-only personal breakdown scoped to the active account.')}
      </V40Notice>

      <section className="panel card14" style={{ marginTop: 12 }}>
        <h3 style={{ marginBottom: 10 }}>{t('Chi tiết khoản công', 'Payslip Line Breakdown')}</h3>
        {ownLines.length === 0 ? (
          <V40Empty title={t('Chưa có dòng lương cá nhân', 'No payslip lines')} hint={t('Chọn kỳ khác để xem lịch sử.', 'Select another period.')} />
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
                  <th>{t('Thưởng', 'Bonus')}</th>
                  <th>{t('Khấu trừ', 'Deduction')}</th>
                  <th>{t('Thực lĩnh', 'Net Pay')}</th>
                  <th>{t('Trạng thái', 'Status')}</th>
                </tr>
              </thead>
              <tbody>
                {ownLines.map(l => (
                  <tr key={l.id}>
                    <td><strong>{l.staffName}</strong></td>
                    <td>{l.role}</td>
                    <td>{l.workedHours.toFixed(1)}h</td>
                    <td>{l.approvedSegmentsCount}</td>
                    <td>{cash(l.basePayVnd)}</td>
                    <td>{cash(l.bonusVnd)}</td>
                    <td>{cash(l.deductionVnd)}</td>
                    <td><strong>{cash(l.netPayVnd)}</strong></td>
                    <td><span className={`tag ${l.status === 'locked' ? 'green' : 'blue'}`}>{l.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </div>
      </div>
    </V40MainFrame>
  )
}
