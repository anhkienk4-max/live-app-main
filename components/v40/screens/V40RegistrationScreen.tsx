'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import type { V40OperationalRole, V40Shift } from '@/lib/v40-frontend/contracts'
import { useV40Mutation, useV40Query, useV40Shell, useV40Toast } from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import { formatDateVn, formatTimeRangeVn } from '@/lib/v40-frontend/view-models/shiftViewModels'
import { V40BrandInline, V40Empty, V40MainFrame, V40ShiftDetailModal, V40StaffBadge, V40StatusBadge } from '../common/V40Primitives'

export function V40RegistrationScreen() {
  const router = useRouter()
  const { dataSource, role, language, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canApprove = role !== 'Member'

  const [tab, setTab] = React.useState<'queue' | 'apply' | 'history'>(canApprove ? 'queue' : 'apply')
  const [selectedRegIds, setSelectedRegIds] = React.useState<string[]>([])
  const [detailShift, setDetailShift] = React.useState<V40Shift | null>(null)

  const regsQuery = useV40Query(ds => ds.listRegistrations(), [])
  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts({ registration: 'open' }), [])
  const reviewOne = useV40Mutation((ds, input: Parameters<typeof ds.reviewRegistration>[0]) => ds.reviewRegistration(input))
  const reviewBulk = useV40Mutation((ds, input: Parameters<typeof ds.bulkReviewRegistrations>[0]) => ds.bulkReviewRegistrations(input))

  const regs = regsQuery.data ?? []
  const pendingRegs = regs.filter(r => r.status === 'pending')
  const historyRegs = regs.filter(r => r.status !== 'pending')
  const openShifts = shiftsQuery.data ?? []
  const allShiftsById = new Map<string, V40Shift>()
  for (const s of openShifts) allShiftsById.set(s.id, s)

  const applyForSlot = async (shiftId: string, opRole: V40OperationalRole, segmentId?: string) => {
    const res = await dataSource.registerForShift(shiftId, opRole, segmentId)
    showToast(res.ok ? t('Đã gửi đăng ký ca.', 'Registration submitted.') : res.error.message, res.ok ? 'success' : 'error')
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>
              {t('Điều phối ca', 'Shift Staffing')}{' '}
              <button type="button" className="btn small tour15" onClick={() => router.push('/staffing')}>
                {t('Tính năng V26', 'V26 Features')}
              </button>
            </h1>
            <p id="subtitle" className="subtitle">
              {t('Định biên và xét duyệt đăng ký ca · Toàn hệ thống', 'Staffing & open-shift registration queue · All scope')}
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions">
            <button type="button" className="btn" onClick={() => router.push('/swaps')}>
              <V40HtmlIcon name="swap" /> {t('Đổi ca', 'Swap')}
            </button>
            <button type="button" className="zb mini" onClick={() => router.push('/resources')}>
              <V40HtmlIcon name="calendar" /> {t('Điều phối Studio', 'Studio Coordinator')}
            </button>
          </div>
        </div>
      }
      contentAriaLabel={t('Xét duyệt đăng ký ca', 'Shift registration queue')}
      contentTestId="v40-registration-screen"
    >
      <div className="ops12 v13 root16">
        <nav className="short16" aria-label={t('Lối tắt điều phối V26', 'V26 staffing shortcuts')}>
          <button type="button" className="btn small primary" onClick={() => router.push('/staffing')}>
            {t('V26 · Công cụ', 'V26 · Tools')}
          </button>
          <button type="button" className="btn small" onClick={() => router.push('/staffing')}>
            {t('Danh sách', 'List')}
          </button>
          <button type="button" className="btn small" onClick={() => router.push('/live')}>
            {t('Điều phối live', 'Live Ops')}
          </button>
          <button type="button" className="btn small" onClick={() => router.push('/resources')}>
            {t('Liên studio', 'Studio')}
          </button>
          <button type="button" className="btn small" onClick={() => router.push('/notifications')}>
            {t('Thông báo', 'Alerts')}
          </button>
        </nav>

        <div className="nav13 panel">
          <nav role="tablist" aria-label={t('Phạm vi điều phối', 'Staffing modules')}>
            <button type="button" role="tab" aria-selected="false" onClick={() => router.push('/staffing')}>
              {t('Định biên', 'Staffing')}
            </button>
            <button type="button" role="tab" aria-selected="true" onClick={() => setTab(canApprove ? 'queue' : 'apply')}>
              {t('Xét đăng ký', 'Registrations')}
            </button>
            <button type="button" role="tab" aria-selected="false" onClick={() => router.push('/calendar?tab=attendance')}>
              {t('Nhập chấm công', 'Attendance')}
            </button>
          </nav>
        </div>

        <section className="panel board12" style={{ minWidth: 0, maxWidth: '100%' }}>
          <div style={{ padding: '10px 12px', display: 'grid', gap: 10, minWidth: 0 }}>
            <div className="group" role="tablist" style={{ flexWrap: 'wrap', maxWidth: '100%' }}>
              {canApprove && (
                <button type="button" role="tab" aria-selected={tab === 'queue'} onClick={() => setTab('queue')}>
                  {t('Hàng đợi duyệt', 'Pending Queue')} ({pendingRegs.length})
                </button>
              )}
              <button type="button" role="tab" aria-selected={tab === 'apply'} onClick={() => setTab('apply')}>
                {t('Ca đang mở đăng ký', 'Open Shifts')} ({openShifts.length})
              </button>
              <button type="button" role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>
                {t('Lịch sử xét duyệt', 'History')} ({historyRegs.length})
              </button>
            </div>
          </div>
          <div className="stack" style={{ minWidth: 0, maxWidth: '100%' }}>

      {tab === 'queue' && canApprove && (
        <section className="panel">
          <div className="subhead">
            <h2>{t('Yêu cầu đăng ký đang chờ duyệt', 'Pending Shift Registrations')}</h2>
            {selectedRegIds.length > 0 && (
              <div className="row inline">
                <button
                  type="button"
                  className="btn small primary"
                  disabled={reviewBulk.pending}
                  onClick={() => {
                    const items = pendingRegs
                      .filter(r => selectedRegIds.includes(r.id))
                      .map(r => ({ registrationId: r.id, expectedVersion: r.version }))
                    void reviewBulk.execute({ items, decision: 'approved', note: 'Duyệt hàng loạt' }).then(res => {
                      if (res.ok) {
                        setSelectedRegIds([])
                        showToast(res.data.message, 'success')
                      }
                    })
                  }}
                >
                  {t(`Duyệt ${selectedRegIds.length} đơn`, `Approve ${selectedRegIds.length}`)}
                </button>
              </div>
            )}
          </div>
          {pendingRegs.length === 0 ? (
            <V40Empty title={t('Không có đơn đăng ký đang chờ', 'No pending registrations')} />
          ) : (
            <div className="table-wrap tablebox">
              <table className="data">
                <thead>
                  <tr>
                    <th>{t('Chọn', 'Pick')}</th>
                    <th>{t('Mã đơn', 'ID')}</th>
                    <th>{t('Nhân sự', 'Applicant')}</th>
                    <th>{t('Vai trò', 'Role')}</th>
                    <th>{t('Mã ca', 'Shift')}</th>
                    <th>{t('Thao tác', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingRegs.map(r => (
                    <tr key={r.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedRegIds.includes(r.id)}
                          onChange={e =>
                            setSelectedRegIds(prev => (e.target.checked ? [...prev, r.id] : prev.filter(id => id !== r.id)))
                          }
                        />
                      </td>
                      <td><code>{r.id}</code></td>
                      <td><b>{r.applicantName}</b></td>
                      <td><span className="badge planned">{r.roleLabel}</span></td>
                      <td><code>{r.shiftId}</code></td>
                      <td>
                        <div className="row inline">
                          <button
                            type="button"
                            className="btn small primary"
                            disabled={reviewOne.pending}
                            onClick={() => {
                              void reviewOne
                                .execute({ registrationId: r.id, decision: 'approved', expectedVersion: r.version })
                                .then(res => showToast(res.ok ? t('Đã duyệt đăng ký.', 'Approved.') : res.error.message, res.ok ? 'success' : 'error'))
                            }}
                          >
                            <V40HtmlIcon name="check" /> {t('Duyệt', 'Approve')}
                          </button>
                          <button
                            type="button"
                            className="btn small danger-button"
                            disabled={reviewOne.pending}
                            onClick={() => {
                              void reviewOne
                                .execute({ registrationId: r.id, decision: 'rejected', expectedVersion: r.version, note: 'Từ chối từ hàng đợi' })
                                .then(res => showToast(res.ok ? t('Đã từ chối đơn.', 'Rejected.') : res.error.message, 'warning'))
                            }}
                          >
                            <V40HtmlIcon name="close" /> {t('Từ chối', 'Reject')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'apply' && (
        <section className="panel">
          <div className="subhead">
            <h2>{t('Đăng ký ca đang mở', 'Apply for Open Shifts')}</h2>
          </div>
          {openShifts.length === 0 ? (
            <V40Empty title={t('Không có ca đang mở đăng ký', 'No open shifts available')} />
          ) : (
            <div className="table-wrap tablebox">
              <table className="data">
                <thead>
                  <tr>
                    <th>{t('Thương hiệu / Ca', 'Brand / Shift')}</th>
                    <th>{t('Ngày / giờ', 'Date / Time')}</th>
                    <th>{t('Định biên', 'Staffing')}</th>
                    <th>{t('Trạng thái', 'Status')}</th>
                    <th>{t('Đăng ký nhanh', 'Quick Apply')}</th>
                  </tr>
                </thead>
                <tbody>
                  {openShifts.slice(0, 20).map(s => (
                    <tr key={s.id}>
                      <td>
                        <V40BrandInline brandName={s.brandName} size="mini" />
                        <div className="hint">{s.title}</div>
                      </td>
                      <td>{formatDateVn(s.date)} · {formatTimeRangeVn(s.startMinute, s.endMinute, language)}</td>
                      <td><V40StaffBadge shift={s} language={language} /></td>
                      <td><V40StatusBadge status={s.status} language={language} /></td>
                      <td>
                        <div className="row wrap inline">
                          {s.req.host > 0 && (
                            <button type="button" className="btn small primary" onClick={() => void applyForSlot(s.id, 'host', s.segments[0]?.id)}>
                              {t('Đăng ký Host', 'Apply Host')}
                            </button>
                          )}
                          {s.req.assist > 0 && (
                            <button type="button" className="btn small" onClick={() => void applyForSlot(s.id, 'support', s.segments[0]?.id)}>
                              {t('Đăng ký Hỗ trợ', 'Apply Assistant')}
                            </button>
                          )}
                          <button type="button" className="btn small ghost" onClick={() => setDetailShift(s)}>
                            {t('Chi tiết', 'Details')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'history' && (
        <section className="panel">
          <div className="subhead">
            <h2>{t('Lịch sử đăng ký đã xử lý', 'Reviewed Registrations')}</h2>
          </div>
          {historyRegs.length === 0 ? (
            <V40Empty />
          ) : (
            <div className="table-wrap tablebox">
              <table className="data">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>{t('Nhân sự', 'Applicant')}</th>
                    <th>{t('Vai trò', 'Role')}</th>
                    <th>{t('Ca', 'Shift')}</th>
                    <th>{t('Kết quả', 'Status')}</th>
                    <th>{t('Ghi chú', 'Note')}</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRegs.map(r => (
                    <tr key={r.id}>
                      <td><code>{r.id}</code></td>
                      <td>{r.applicantName}</td>
                      <td>{r.roleLabel}</td>
                      <td><code>{r.shiftId}</code></td>
                      <td>
                        <span className={`badge ${r.status === 'approved' ? 'done' : r.status === 'rejected' ? 'error' : ''}`}>
                          {r.status}
                        </span>
                      </td>
                      <td>{r.reviewNote || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {detailShift && <V40ShiftDetailModal shift={detailShift} initialTab="summary" onClose={() => setDetailShift(null)} />}
          </div>
        </section>
      </div>
    </V40MainFrame>
  )
}
