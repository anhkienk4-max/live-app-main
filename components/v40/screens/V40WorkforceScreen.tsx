'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import type * as echarts from 'echarts'
import type { V40WorkforceIncident } from '@/lib/v40-frontend/contracts'
import {
  useV40Mutation,
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40_AS_OF_MINUTES, V40_DEMO_DAY } from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import {
  formatDateVn,
  formatMinutesHm,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import { V40Chart } from '../common/V40Chart'
import { V40Empty, V40MainFrame, V40Notice } from '../common/V40Primitives'

type WorkforceTab = 'overview' | 'individual' | 'incidents' | 'photos' | 'ranking'

const INCIDENT_STATE_META: Record<V40WorkforceIncident['state'], { vi: string; en: string; tone: string }> = {
  pending: { vi: 'Chờ duyệt', en: 'Pending', tone: 'amber' },
  approved: { vi: 'Đã xác nhận', en: 'Approved', tone: 'green' },
  waived: { vi: 'Miễn trừ', en: 'Waived', tone: 'blue' },
}

export function V40WorkforceScreen() {
  const router = useRouter()
  const { role, session, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const [tab, setTab] = React.useState<WorkforceTab>(canManage ? 'overview' : 'individual')
  const [search, setSearch] = React.useState('')
  const [selectedStaffName, setSelectedStaffName] = React.useState(session.fullName)

  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts(), [])
  const staffQuery = useV40Query(ds => ds.listStaff(), [])
  const attendanceQuery = useV40Query(ds => ds.listAttendance(), [])
  const incidentsQuery = useV40Query(ds => ds.listWorkforceIncidents(), [])

  const reviewMut = useV40Mutation(
    (
      ds,
      arg: {
        id: string
        decision: Parameters<typeof ds.reviewWorkforceIncident>[1]
      },
    ) => ds.reviewWorkforceIncident(arg.id, arg.decision),
  )

  const shifts = React.useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data])
  const staffList = React.useMemo(() => staffQuery.data ?? [], [staffQuery.data])
  const attendance = React.useMemo(() => attendanceQuery.data ?? [], [attendanceQuery.data])
  const incidents = React.useMemo(() => incidentsQuery.data ?? [], [incidentsQuery.data])

  const staffMetrics = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return staffList
      .map(member => {
        const assignedShifts = shifts.filter(
          s =>
            !s.archived &&
            s.status !== 'cancelled' &&
            (s.assigned.host.includes(member.fullName) ||
              s.assigned.assist.includes(member.fullName) ||
              s.assigned.tech.includes(member.fullName)),
        )
        const plannedHours = assignedShifts.reduce((acc, s) => acc + (s.endMinute - s.startMinute) / 60, 0)
        const memberAtt = attendance.filter(a => a.staffId === member.id || a.staffName === member.fullName)
        const verifiedCount = memberAtt.filter(a => a.photoState === 'verified').length
        const memberInc = incidents.filter(i => i.staffName === member.fullName)
        const lateCount = memberInc.filter(i => i.kind === 'late').length
        const punctuality = memberAtt.length > 0 ? Math.max(60, Math.round(100 - (lateCount / Math.max(1, assignedShifts.length)) * 100)) : 100
        return {
          member,
          shiftsCount: assignedShifts.length,
          plannedHours,
          attendanceCount: memberAtt.length,
          verifiedCount,
          lateCount,
          punctuality,
        }
      })
      .filter(r => !q || `${r.member.fullName} ${r.member.email}`.toLowerCase().includes(q))
      .sort((a, b) => b.shiftsCount - a.shiftsCount)
  }, [attendance, incidents, search, shifts, staffList])

  const hoursChartOption = React.useMemo<echarts.EChartsCoreOption>(() => {
    const top = staffMetrics.slice(0, 8)
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: 16, right: 16, top: 20, bottom: 32, containLabel: true },
      xAxis: { type: 'category', data: top.map(x => x.member.fullName.split(' ').slice(-2).join(' ')) },
      yAxis: { type: 'value', name: t('Giờ lịch', 'Hours') },
      series: [
        {
          name: t('Giờ phân công', 'Planned Hours'),
          type: 'bar',
          data: top.map(x => Number(x.plannedHours.toFixed(1))),
          itemStyle: { color: '#2768e7', borderRadius: 4 },
        },
      ],
    }
  }, [staffMetrics, t])

  const handleReviewIncident = async (
    id: string,
    decision: { state?: V40WorkforceIncident['state']; photoReviewState?: V40WorkforceIncident['photoReviewState'] },
  ) => {
    if (!canManage) return
    const res = await reviewMut.execute({ id, decision })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể duyệt sự cố.', 'Review failed.'), 'error')
      return
    }
    showToast(t('Đã cập nhật trạng thái xét duyệt.', 'Updated workforce review.'), 'success')
    await incidentsQuery.retry()
  }

  const activeIndividual =
    staffMetrics.find(x => x.member.fullName === selectedStaffName) ??
    staffMetrics[0] ??
    null

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Hiệu suất nhân sự', 'Workforce Performance')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · {role}
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Hiệu suất nhân sự', 'Workforce Performance')}
      contentTestId="v40-workforce-screen"
    >
      <div className="z long-exempt12 hr25">
        <div className="wf26">
          <div className="zhead">
            <h1>{t('Hiệu suất nhân sự', 'Workforce Performance')}</h1>
            <span style={{ flex: 1 }} />
            <div className="zactions">
              <button type="button" className="zb" onClick={() => router.push('/my-payslip')}>
                {t('Phiếu lương của tôi', 'My Payslip')}
              </button>
              <button type="button" className="zb" onClick={() => router.push('/data-quality')}>
                {t('Chất lượng dữ liệu', 'Data Quality')}
              </button>
              <button type="button" className="zb" onClick={() => router.push('/calendar?tab=attendance')}>
                {t('Chấm công', 'Attendance')}
              </button>
            </div>
          </div>

      <div className="tbar25">
        <div className="ztabs" role="tablist">
          {([
            ...(canManage ? [['overview', 'Tổng quan đội ngũ', 'Team Overview']] as const : []),
            ['individual', 'Hồ sơ cá nhân', 'Individual'],
            ['incidents', `Sự cố & Chuyên cần · ${incidents.length}`, `Incidents · ${incidents.length}`],
            ['photos', 'Đối soát minh chứng', 'Photo Review'],
            ...(canManage ? [['ranking', 'Xếp hạng', 'Ranking']] as const : []),
          ] as const).map(([key, vi, en]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={`zb ${tab === key ? 'on' : ''}`}
              onClick={() => setTab(key)}
            >
              {t(vi, en)}
            </button>
          ))}
        </div>
      </div>

      {tab === 'overview' && canManage && (
        <div className="stack">
          <div className="zkpis four">
            <div className="zk"><span>{t('Nhân sự đang hoạt động', 'Active Staff')}</span><strong>{staffMetrics.length}</strong><small>{role}</small></div>
            <div className="zk"><span>{t('Tổng lượt phân công', 'Total Assignments')}</span><strong>{staffMetrics.reduce((a, b) => a + b.shiftsCount, 0)}</strong><small>{t('Theo lịch', 'Scheduled')}</small></div>
            <div className="zk"><span>{t('Chờ duyệt sự cố', 'Pending Incidents')}</span><strong>{incidents.filter(i => i.state === 'pending').length}</strong><small>{t('Cần xác nhận', 'Needs review')}</small></div>
            <div className="zk"><span>{t('Ảnh chấm công đạt', 'Verified Photos')}</span><strong>{attendance.filter(a => a.photoState === 'verified').length}/{attendance.length}</strong><small>{t('Minh chứng ca', 'Shift evidence')}</small></div>
          </div>

          <article className="zcard" style={{ padding: 14 }}>
            <div className="zct"><b>{t('Khối lượng giờ theo nhân sự', 'Planned Hours by Staff')}</b></div>
            <V40Chart option={hoursChartOption} height={260} ariaLabel={t('Biểu đồ giờ phân công theo nhân sự', 'Staff planned hours')} />
          </article>

          <section className="wf26tablepanel">
            <div className="wf26sectionbar">
              <h2>{t('Bảng chỉ số nhân sự', 'Workforce Metrics')}</h2>
              <input
                type="search"
                className="control"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder={t('Tìm nhân sự…', 'Search staff…')}
              />
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Nhân sự', 'Staff')}</th>
                    <th>{t('Vai trò', 'Roles')}</th>
                    <th>{t('Số ca', 'Shifts')}</th>
                    <th>{t('Giờ lịch', 'Planned Hours')}</th>
                    <th>{t('Đúng giờ', 'Punctuality')}</th>
                    <th>{t('Sự cố trễ', 'Late')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {staffMetrics.map(row => (
                    <tr key={row.member.id}>
                      <td><strong>{row.member.fullName}</strong></td>
                      <td>{row.member.operationalRoles.join(', ')}</td>
                      <td>{row.shiftsCount}</td>
                      <td>{row.plannedHours.toFixed(1)}h</td>
                      <td><span className="tag green">{row.punctuality}%</span></td>
                      <td>{row.lateCount}</td>
                      <td>
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => {
                            setSelectedStaffName(row.member.fullName)
                            setTab('individual')
                          }}
                        >
                          {t('Chi tiết', 'Inspect')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === 'individual' && activeIndividual && (
        <div className="stack">
          {canManage && (
            <div className="row wrap inline">
              <select className="control" value={activeIndividual.member.fullName} onChange={e => setSelectedStaffName(e.target.value)}>
                {staffMetrics.map(x => <option key={x.member.id} value={x.member.fullName}>{x.member.fullName}</option>)}
              </select>
            </div>
          )}
          <div className="zkpis four">
            <div className="zk"><span>{t('Ca phân công', 'Assigned Shifts')}</span><strong>{activeIndividual.shiftsCount}</strong><small>{activeIndividual.member.role}</small></div>
            <div className="zk"><span>{t('Tổng giờ lịch', 'Planned Hours')}</span><strong>{activeIndividual.plannedHours.toFixed(1)}h</strong><small>{t('Theo ca', 'Scheduled')}</small></div>
            <div className="zk"><span>{t('Tỷ lệ đúng giờ', 'Punctuality')}</span><strong>{activeIndividual.punctuality}%</strong><small>{activeIndividual.lateCount} {t('lần trễ', 'late')}</small></div>
            <div className="zk"><span>{t('Minh chứng ảnh', 'Verified Photos')}</span><strong>{activeIndividual.verifiedCount}/{activeIndividual.attendanceCount}</strong><small>{t('Chấm công', 'Attendance')}</small></div>
          </div>
          <V40Notice tone="info">
            {t('Doanh thu ca tham gia chỉ mang tính tham khảo vận hành, không trực tiếp quy đổi bảng lương nếu chưa duyệt giờ công.', 'Shift GMV is informational; payroll is strictly calculated from approved worked hours.')}
          </V40Notice>
        </div>
      )}

      {tab === 'incidents' && (
        <section className="panel card14">
          <div className="head14">
            <h2>{t('Sổ sự cố & xét duyệt chuyên cần', 'Attendance Incidents & Review')}</h2>
          </div>
          {incidents.length === 0 ? (
            <V40Empty title={t('Không có sự cố', 'No incidents')} hint={t('Tất cả chấm công hợp lệ.', 'All attendance clean.')} />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Nhân sự', 'Staff')}</th>
                    <th>{t('Mã ca', 'Shift')}</th>
                    <th>{t('Loại', 'Kind')}</th>
                    <th>{t('Chênh lệch', 'Delta')}</th>
                    <th>{t('Trạng thái', 'State')}</th>
                    <th>{t('Ghi chú', 'Notes')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {incidents.map(inc => {
                    const meta = INCIDENT_STATE_META[inc.state]
                    return (
                      <tr key={inc.id}>
                        <td><strong>{inc.staffName}</strong></td>
                        <td>{inc.shiftId}</td>
                        <td><span className="tag">{inc.kind}</span></td>
                        <td>{inc.minutesDelta} phút</td>
                        <td><span className={`tag ${meta.tone}`}>{t(meta.vi, meta.en)}</span></td>
                        <td>{inc.notes}</td>
                        <td>
                          {canManage && inc.state === 'pending' && (
                            <div className="row wrap inline">
                              <button
                                type="button"
                                className="btn small primary"
                                disabled={reviewMut.pending}
                                onClick={() => void handleReviewIncident(inc.id, { state: 'approved' })}
                              >
                                {t('Xác nhận', 'Approve')}
                              </button>
                              <button
                                type="button"
                                className="btn small"
                                disabled={reviewMut.pending}
                                onClick={() => void handleReviewIncident(inc.id, { state: 'waived' })}
                              >
                                {t('Miễn trừ', 'Waive')}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'photos' && (
        <section className="panel card14">
          <div className="head14">
            <h2>{t('Đối soát minh chứng ảnh chấm công', 'Attendance Photo Evidence Review')}</h2>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Nhân sự', 'Staff')}</th>
                  <th>{t('Mã ca', 'Shift')}</th>
                  <th>{t('Check-in / Check-out', 'Check-in / Out')}</th>
                  <th>{t('Trạng thái ảnh', 'Photo State')}</th>
                  <th>{t('Ghi chú', 'Notes')}</th>
                </tr>
              </thead>
              <tbody>
                {attendance.map(a => (
                  <tr key={a.id}>
                    <td><strong>{a.staffName}</strong></td>
                    <td>{a.shiftId}</td>
                    <td>{a.checkInMinute != null ? formatMinutesHm(a.checkInMinute) : '—'} / {a.checkOutMinute != null ? formatMinutesHm(a.checkOutMinute) : '—'}</td>
                    <td><span className={`tag ${a.photoState === 'verified' ? 'green' : 'amber'}`}>{a.photoState}</span></td>
                    <td>{a.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'ranking' && canManage && (
        <section className="panel card14">
          <div className="head14">
            <h2>{t('Bảng xếp hạng chuyên cần theo giờ lịch & đúng giờ', 'Workforce Punctuality & Hours Ranking')}</h2>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('Nhân sự', 'Staff')}</th>
                  <th>{t('Số ca', 'Shifts')}</th>
                  <th>{t('Giờ lịch', 'Planned Hours')}</th>
                  <th>{t('Đúng giờ', 'Punctuality')}</th>
                </tr>
              </thead>
              <tbody>
                {[...staffMetrics]
                  .sort((a, b) => b.punctuality - a.punctuality || b.shiftsCount - a.shiftsCount)
                  .map((row, idx) => (
                    <tr key={row.member.id}>
                      <td><span className="tag blue">#{idx + 1}</span></td>
                      <td><strong>{row.member.fullName}</strong></td>
                      <td>{row.shiftsCount}</td>
                      <td>{row.plannedHours.toFixed(1)}h</td>
                      <td><span className="tag green">{row.punctuality}%</span></td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
        </div>
      </div>
    </V40MainFrame>
  )
}
