'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
import type {
  V40OperationalRole,
  V40Shift,
  V40StaffMember,
  V40SwapRequest,
  V40SwapStatus,
} from '@/lib/v40-frontend/contracts'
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
  formatTimeRangeVn,
} from '@/lib/v40-frontend/view-models/shiftViewModels'
import {
  V40BrandMark,
  V40Dialog,
  V40Empty,
  V40MainFrame,
  V40Notice,
  V40Pager,
  V40ShiftDetailModal,
} from '../common/V40Primitives'

type SwapTab = 'list' | 'market' | 'kanban' | 'stats'

const SWAP_STATUS_META: Record<V40SwapStatus, { vi: string; en: string; tone: string }> = {
  pending_target: { vi: 'Chờ người nhận', en: 'Pending target', tone: 'amber' },
  accepted_target: { vi: 'Người nhận đã đồng ý', en: 'Recipient accepted', tone: 'blue' },
  pending_approval: { vi: 'Chờ điều phối duyệt', en: 'Pending approval', tone: 'purple' },
  approved: { vi: 'Đã duyệt', en: 'Approved', tone: 'green' },
  rejected_target: { vi: 'Người nhận từ chối', en: 'Recipient declined', tone: 'red' },
  rejected_manager: { vi: 'Điều phối từ chối', en: 'Manager rejected', tone: 'red' },
  withdrawn: { vi: 'Đã rút đơn', en: 'Withdrawn', tone: '' },
  expired: { vi: 'Hết hạn', en: 'Expired', tone: '' },
}

const ROLE_LABELS: Record<V40OperationalRole, string> = {
  host: 'Host',
  support: 'Trợ live',
  technical: 'Kỹ thuật',
}

export function V40SwapsScreen() {
  const router = useRouter()
  const { role, session, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const canManage = role !== 'Member'

  const [tab, setTab] = React.useState<SwapTab>('list')
  const [statusFilter, setStatusFilter] = React.useState<'' | V40SwapStatus>('')
  const [kindFilter, setKindFilter] = React.useState<'' | 'pass' | 'swap'>('')
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(15)

  const [detailSwap, setDetailSwap] = React.useState<V40SwapRequest | null>(null)
  const [actionNote, setActionNote] = React.useState('')
  const [detailShift, setDetailShift] = React.useState<V40Shift | null>(null)

  const [createOpen, setCreateOpen] = React.useState(false)
  const [createKind, setCreateKind] = React.useState<'pass' | 'swap'>('pass')
  const [sourceShiftId, setSourceShiftId] = React.useState('')
  const [targetShiftId, setTargetShiftId] = React.useState('')
  const [createRole, setCreateRole] = React.useState<V40OperationalRole>('host')
  const [targetStaffId, setTargetStaffId] = React.useState('')
  const [reason, setReason] = React.useState('')
  const [handoverNote, setHandoverNote] = React.useState('')

  const swapsQuery = useV40Query(ds => ds.listSwapRequests(), [])
  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts(), [])
  const staffQuery = useV40Query(ds => ds.listStaff(), [])

  const createMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.createSwapRequest>[0]) => ds.createSwapRequest(input),
  )
  const transitionMut = useV40Mutation(
    (ds, input: Parameters<typeof ds.transitionSwapRequest>[0]) => ds.transitionSwapRequest(input),
  )

  const swaps = React.useMemo(() => swapsQuery.data ?? [], [swapsQuery.data])
  const allShifts = React.useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data])
  const staffPool: V40StaffMember[] = React.useMemo(
    () => (staffQuery.data ?? []).filter(m => m.status === 'active'),
    [staffQuery.data],
  )

  const shiftById = React.useMemo(
    () => new Map(allShifts.map(s => [s.id, s])),
    [allShifts],
  )

  const filteredSwaps = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return swaps
      .filter(r => !statusFilter || r.status === statusFilter)
      .filter(r => !kindFilter || r.kind === kindFilter)
      .filter(r => {
        if (!q) return true
        const src = shiftById.get(r.sourceShiftId)
        return `${r.id} ${r.requesterName} ${r.targetStaffName ?? ''} ${r.reason} ${src?.brandName ?? ''} ${src?.code ?? ''}`
          .toLowerCase()
          .includes(q)
      })
  }, [kindFilter, search, shiftById, statusFilter, swaps])

  const openPassMarket = React.useMemo(
    () => swaps.filter(r => r.kind === 'pass' && r.status === 'pending_target' && !r.targetStaffId),
    [swaps],
  )

  const totalPages = Math.max(1, Math.ceil(filteredSwaps.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedSwaps = filteredSwaps.slice((safePage - 1) * pageSize, safePage * pageSize)

  const handleTransition = async (
    swap: V40SwapRequest,
    action: 'accept' | 'reject_target' | 'withdraw' | 'approve' | 'reject_manager',
  ) => {
    if ((action === 'reject_target' || action === 'reject_manager' || action === 'withdraw') && actionNote.trim().length < 3 && detailSwap?.id === swap.id) {
      showToast(t('Nhập lý do tối thiểu 3 ký tự.', 'Enter a note of at least 3 chars.'), 'warning')
      return
    }
    const res = await transitionMut.execute({
      swapId: swap.id,
      expectedVersion: swap.version,
      action,
      note: actionNote.trim() || undefined,
    })
    if (!res.ok) {
      showToast(
        res.error?.code === 'STALE_DATA'
          ? t('Yêu cầu đổi ca đã thay đổi (STALE_DATA). Vui lòng mở lại.', 'Swap version stale conflict. Reloading.')
          : (res.error?.message ?? t('Không thể cập nhật yêu cầu.', 'Transition failed.')),
        'error',
      )
      await swapsQuery.retry()
      return
    }
    showToast(t(`Đã cập nhật ${swap.id}.`, `Updated ${swap.id}.`), 'success')
    setActionNote('')
    setDetailSwap(res.data ?? null)
    await swapsQuery.retry()
    await shiftsQuery.retry()
  }

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!sourceShiftId) {
      showToast(t('Chọn ca nguồn.', 'Select source shift.'), 'warning')
      return
    }
    if (reason.trim().length < 10) {
      showToast(t('Nhập lý do tối thiểu 10 ký tự.', 'Reason must be at least 10 characters.'), 'warning')
      return
    }
    const targetStaff = staffPool.find(m => m.id === targetStaffId) ?? null
    const srcShift = shiftById.get(sourceShiftId) ?? null
    const res = await createMut.execute({
      kind: createKind,
      sourceShiftId,
      targetShiftId: createKind === 'swap' ? (targetShiftId || null) : null,
      sourceSegmentId: srcShift?.segments[0]?.id ?? null,
      targetSegmentId: createKind === 'swap' ? (shiftById.get(targetShiftId)?.segments[0]?.id ?? null) : null,
      role: createRole,
      targetStaffId: targetStaff?.id ?? null,
      targetStaffName: targetStaff?.fullName ?? null,
      reason: reason.trim(),
      handoverNote: handoverNote.trim(),
    })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể tạo yêu cầu.', 'Create failed.'), 'error')
      return
    }
    showToast(t('Đã gửi yêu cầu PASS / Đổi ca.', 'Submitted swap request.'), 'success')
    setCreateOpen(false)
    setReason('')
    setHandoverNote('')
    await swapsQuery.retry()
  }

  const exportSwapsXlsx = () => {
    const rows = filteredSwaps.map(r => {
      const s = shiftById.get(r.sourceShiftId)
      return {
        'Mã YC': r.id,
        'Hình thức': r.kind.toUpperCase(),
        'Ca nguồn': s ? `${s.code} · ${s.brandName} (${s.date})` : r.sourceShiftId,
        'Vai trò': ROLE_LABELS[r.role],
        'Người gửi': r.requesterName,
        'Người nhận': r.targetStaffName || t('Mở trên Chợ PASS', 'Open PASS Market'),
        'Trạng thái': SWAP_STATUS_META[r.status].vi,
        'Lý do': r.reason,
      }
    })
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Swaps')
    XLSX.writeFile(wb, `ADA_OPS_DoiCa_${V40_DEMO_DAY}.xlsx`)
    showToast(t('Đã xuất danh sách PASS / Đổi ca.', 'Exported swap requests.'), 'success')
  }

  const eligibleSourceShifts = allShifts.filter(s => !s.archived && s.status === 'planned')
  const swapCounterpartShifts = eligibleSourceShifts.filter(s => s.id !== sourceShiftId)

  const passStatsByStaff = React.useMemo(() => {
    const counts = new Map<string, { name: string; total: number; approved: number; rejected: number }>()
    for (const r of swaps.filter(x => x.kind === 'pass')) {
      const cur = counts.get(r.requesterId) ?? { name: r.requesterName, total: 0, approved: 0, rejected: 0 }
      cur.total += 1
      if (r.status === 'approved') cur.approved += 1
      if (r.status === 'rejected_manager' || r.status === 'rejected_target') cur.rejected += 1
      counts.set(r.requesterId, cur)
    }
    return [...counts.values()]
  }, [swaps])

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>
              {t('Đổi ca', 'Shift Swaps')}{' '}
              <button type="button" className="btn small tour15" onClick={() => setTab('list')}>
                {t('Tính năng V26', 'V26 Features')}
              </button>
            </h1>
            <p id="subtitle" className="subtitle">
              <span>{t('PASS và hoán đổi phân công · Toàn hệ thống', 'PASS & shift swap approvals · All scope')}</span> · {formatDateVn(V40_DEMO_DAY)} · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions">
            <button type="button" className="btn go15" onClick={() => setTab('market')}>
              <V40HtmlIcon name="swap" /> {t('Chuyển ca', 'Transfer')}
            </button>
            <button type="button" className="btn" onClick={() => router.push('/staffing')}>
              <V40HtmlIcon name="users" /> {t('Điều phối ca', 'Shift Staffing')}
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setSourceShiftId(eligibleSourceShifts[0]?.id ?? '')
                setTargetStaffId(staffPool.find(m => m.id !== session.id)?.id ?? '')
                setCreateOpen(true)
              }}
            >
              <V40HtmlIcon name="plus" /> {t('Tạo yêu cầu', 'New Swap / PASS')}
            </button>
          </div>
        </div>
      }
      contentAriaLabel={t('Trung tâm đổi ca', 'Shift swaps console')}
      contentTestId="v40-swaps-screen"
    >
      <div className="ops12 v13 normal14 root16">
        <nav className="short16" aria-label={t('Lối tắt đổi ca V26', 'V26 swap shortcuts')}>
          <button type="button" className="btn small primary" onClick={() => setTab('list')}>
            {t('V26 · Công cụ', 'V26 · Tools')}
          </button>
          <button type="button" className="btn small" onClick={() => setTab('list')}>
            {t('Danh sách', 'List')}
          </button>
          <button type="button" className="btn small" onClick={() => setTab('market')}>
            {t('Chuyển ca', 'Transfer')}
          </button>
          <button type="button" className="btn small" onClick={() => setTab('kanban')}>
            {t('Đổi ca ba bên', '3-way swap')}
          </button>
          <button type="button" className="btn small" onClick={() => setTab('market')}>
            {t('PASS khẩn cấp', 'Urgent PASS')}
          </button>
          <button type="button" className="btn small" onClick={() => setTab('stats')}>
            {t('Hạn mức PASS', 'PASS quota')}
          </button>
          <button type="button" className="btn small" onClick={() => router.push('/notifications')}>
            {t('Thông báo', 'Alerts')}
          </button>
        </nav>

        <div className="nav13 panel">
          <nav role="tablist" aria-label={t('Phạm vi đổi ca', 'Swap modules')}>
            <button type="button" role="tab" aria-selected={tab === 'list'} onClick={() => setTab('list')}>
              {t('Yêu cầu đổi / PASS', 'Swap / PASS')}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'market'} onClick={() => setTab('market')}>
              {t('Chợ PASS', 'PASS Market')}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'kanban'} onClick={() => setTab('kanban')}>
              {t('Bảng Kanban', 'Kanban')}
            </button>
          </nav>
          <button type="button" className="btn small" onClick={exportSwapsXlsx}>
            <V40HtmlIcon name="download" /> {t('Tải biểu mẫu', 'Export XLSX')}
          </button>
        </div>

        {/* Sub nav */}
        <div className="nav14">
          <div className="flow14" role="tablist">
            {([
              ['list', 'Danh sách yêu cầu', 'Requests List', 'swap'],
              ['market', `Chợ PASS · ${openPassMarket.length}`, `PASS Market · ${openPassMarket.length}`, 'tag'],
              ['kanban', 'Tiến trình Kanban', 'Kanban Board', 'stack'],
              ['stats', 'Thống kê PASS', 'PASS Analytics', 'activity'],
            ] as const).map(([key, vi, en, ic]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`btn small ${tab === key ? 'on14' : 'ghost'}`}
                onClick={() => setTab(key)}
              >
                <V40HtmlIcon name={ic} />
                <span>{t(vi, en)}</span>
              </button>
            ))}
          </div>
          <div className="row14">
            <button type="button" className="btn small" onClick={() => swapsQuery.retry()}>
              {formatMinutesHm(V40_AS_OF_MINUTES)}
            </button>
          </div>
        </div>

        <div className="metrics12">
          <button type="button" className="panel metric12 blue" onClick={() => { setStatusFilter(''); setTab('list') }}>
            <i />
            <div>
              <strong>{swaps.length}</strong>
              <span>{t('Tổng yêu cầu', 'Total requests')}</span>
            </div>
          </button>
          <button type="button" className="panel metric12 orange" onClick={() => { setStatusFilter('pending_approval'); setTab('list') }}>
            <i />
            <div>
              <strong>{swaps.filter(s => s.status === 'pending_approval' || s.status === 'pending_target').length}</strong>
              <span>{t('Đang chờ duyệt', 'Pending')}</span>
            </div>
          </button>
          <button type="button" className="panel metric12 purple" onClick={() => setTab('market')}>
            <i />
            <div>
              <strong>{openPassMarket.length}</strong>
              <span>{t('PASS mở nhận', 'Open PASS')}</span>
            </div>
          </button>
          <button type="button" className="panel metric12 green" onClick={() => { setStatusFilter('approved'); setTab('list') }}>
            <i />
            <div>
              <strong>{swaps.filter(s => s.status === 'approved').length}</strong>
              <span>{t('Đã duyệt', 'Approved')}</span>
            </div>
          </button>
        </div>

      {/* LIST VIEW */}
      {tab === 'list' && (
        <section className="panel card14">
          <div className="row14 strip14">
            <input
              type="search"
              className="control"
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1) }}
              placeholder={t('Tìm mã yêu cầu, nhân sự, thương hiệu…', 'Search request, staff, brand…')}
            />
            <select aria-label={t('Hình thức', 'Kind')} className="control" value={kindFilter} onChange={e => { setKindFilter(e.target.value as '' | 'pass' | 'swap'); setPage(1) }}>
              <option value="">{t('Tất cả hình thức', 'All kinds')}</option>
              <option value="pass">PASS</option>
              <option value="swap">{t('Đổi ca', 'SWAP')}</option>
            </select>
            <select aria-label={t('Trạng thái', 'Status')} className="control" value={statusFilter} onChange={e => { setStatusFilter(e.target.value as '' | V40SwapStatus); setPage(1) }}>
              <option value="">{t('Mọi trạng thái', 'All statuses')}</option>
              {(Object.entries(SWAP_STATUS_META) as Array<[V40SwapStatus, { vi: string; en: string }]>).map(([k, v]) => (
                <option key={k} value={k}>{t(v.vi, v.en)}</option>
              ))}
            </select>
          </div>

          {pagedSwaps.length === 0 ? (
            <V40Empty title={t('Chưa có yêu cầu phù hợp', 'No matching requests')} hint={t('Thử đổi bộ lọc hoặc tạo yêu cầu PASS / Đổi ca mới.', 'Try changing filters or create a request.')} />
          ) : (
            <div className="stack">
              {pagedSwaps.map(r => {
                const src = shiftById.get(r.sourceShiftId)
                const tgt = r.targetShiftId ? shiftById.get(r.targetShiftId) : null
                const meta = SWAP_STATUS_META[r.status]
                const isRecipient = r.targetStaffId === session.id || (!r.targetStaffId && r.requesterId !== session.id)
                const isRequester = r.requesterId === session.id
                return (
                  <article key={r.id} className="exchange13">
                    <div className="brand12">
                      {src && <V40BrandMark brandName={src.brandName} />}
                      <div>
                        <b>{src?.brandName ?? r.sourceShiftId} · {r.kind === 'pass' ? 'PASS' : t('Đổi ca', 'SWAP')}</b>
                        <div><small>{src ? `${formatDateVn(src.date)} · ${formatTimeRangeVn(src.startMinute, src.endMinute)}` : r.sourceShiftId}</small></div>
                        <div><small>{r.id} · {ROLE_LABELS[r.role]} · v{r.version}</small></div>
                      </div>
                    </div>

                    <div>
                      <b>{r.requesterName} → {r.targetStaffName || t('Chưa có người nhận', 'Open Market')}</b>
                      <div>
                        <small>
                          {tgt ? `${tgt.brandName} · ${formatDateVn(tgt.date)} ${formatTimeRangeVn(tgt.startMinute, tgt.endMinute)}` : t('Nhận thay một khung', 'Single segment PASS')}
                        </small>
                      </div>
                    </div>

                    <div className="reason13" title={r.reason}>
                      <span>{r.reason}</span>
                      <div><small>{r.conflictWarning || t('Không có cảnh báo trùng giờ', 'No conflict warning')}</small></div>
                    </div>

                    <div>
                      <span className={`tag ${meta.tone}`}>{t(meta.vi, meta.en)}</span>
                    </div>

                    <div className="tools13">
                      <button type="button" className="btn small" onClick={() => setDetailSwap(r)}>
                        {r.status === 'pending_approval' && canManage ? t('Xét duyệt', 'Review') : t('Chi tiết', 'Details')}
                      </button>
                      {r.status === 'pending_target' && (isRecipient || canManage) && (
                        <>
                          <button type="button" className="btn small primary" onClick={() => void handleTransition(r, 'accept')}>
                            {t('Đồng ý', 'Accept')}
                          </button>
                          <button type="button" className="btn small" onClick={() => void handleTransition(r, 'reject_target')}>
                            {t('Từ chối', 'Decline')}
                          </button>
                        </>
                      )}
                      {(r.status === 'pending_approval' || r.status === 'accepted_target') && canManage && (
                        <button type="button" className="btn small primary" onClick={() => void handleTransition(r, 'approve')}>
                          {t('Duyệt', 'Approve')}
                        </button>
                      )}
                      {(r.status === 'pending_target' || r.status === 'accepted_target' || r.status === 'pending_approval') && (isRequester || canManage) && (
                        <button type="button" className="btn small" onClick={() => void handleTransition(r, 'withdraw')}>
                          {t('Rút đơn', 'Withdraw')}
                        </button>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}

          <V40Pager page={safePage} total={filteredSwaps.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={sz => { setPageSize(sz); setPage(1) }} />
        </section>
      )}

      {/* PASS MARKET */}
      {tab === 'market' && (
        <section className="panel card14">
          <div className="head14">
            <div>
              <h2>{t('Chợ PASS nội bộ', 'Internal PASS Market')}</h2>
              <p className="subtitle">{t('Nhận một khung đang mở; lịch chỉ cập nhật sau khi điều phối duyệt.', 'Claim an open PASS slot; shift updates only after manager approval.')}</p>
            </div>
          </div>
          {openPassMarket.length === 0 ? (
            <V40Empty title={t('Chưa có tin PASS mở', 'No open PASS posts')} hint={t('Nhân sự có thể tạo yêu cầu PASS không chỉ định người nhận để đăng lên chợ.', 'Create an unassigned PASS request to post here.')} />
          ) : (
            <div className="items14">
              {openPassMarket.map(p => {
                const s = shiftById.get(p.sourceShiftId)
                return (
                  <article key={p.id} className="item14">
                    <div className="row14">
                      {s && <V40BrandMark brandName={s.brandName} size="mini" />}
                      <b>{s?.brandName ?? p.sourceShiftId} · {ROLE_LABELS[p.role]}</b>
                      <span className="tag blue">{t('Đang tìm người', 'Open')}</span>
                    </div>
                    <h3>{s ? `${formatDateVn(s.date)} · ${formatTimeRangeVn(s.startMinute, s.endMinute)}` : p.sourceShiftId}</h3>
                    <small>{p.requesterName} · {p.reason}</small>
                    <div className="row14" style={{ marginTop: 8 }}>
                      <button type="button" className="btn small primary" onClick={() => void handleTransition(p, 'accept')}>
                        {t('Nhận ca', 'Claim Slot')}
                      </button>
                      <button type="button" className="btn small" onClick={() => setDetailSwap(p)}>
                        {t('Chi tiết', 'Details')}
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* KANBAN */}
      {tab === 'kanban' && (
        <section className="panel card14">
          <div className="lanes14">
            {([
              ['Chờ người nhận', 'Pending Target', ['pending_target'], 'amber'],
              ['Chờ duyệt', 'Pending Approval', ['accepted_target', 'pending_approval'], 'purple'],
              ['Hoàn tất', 'Approved', ['approved'], 'green'],
              ['Đã đóng', 'Closed', ['rejected_target', 'rejected_manager', 'withdrawn', 'expired'], ''],
            ] as const).map(([vi, en, states, tone]) => {
              const items = filteredSwaps.filter(r => (states as readonly string[]).includes(r.status))
              return (
                <section key={vi}>
                  <span className={`tag ${tone}`}>{t(vi, en)} · {items.length}</span>
                  {items.map(r => {
                    const s = shiftById.get(r.sourceShiftId)
                    return (
                      <article key={r.id} className="item14">
                        <b>{s?.brandName ?? r.sourceShiftId} · {r.kind === 'pass' ? 'PASS' : t('Đổi ca', 'SWAP')}</b>
                        <small>{r.id} · {ROLE_LABELS[r.role]}</small>
                        <div>{r.requesterName} → {r.targetStaffName || t('Chợ PASS', 'Open')}</div>
                        <button type="button" className="btn small" onClick={() => setDetailSwap(r)}>
                          {t('Chi tiết', 'Open')}
                        </button>
                      </article>
                    )
                  })}
                </section>
              )
            })}
          </div>
        </section>
      )}

      {/* STATS */}
      {tab === 'stats' && (
        <section className="panel card14">
          <div className="head14">
            <div>
              <h2>{t('Phân tích PASS theo nhân sự', 'PASS Activity Summary')}</h2>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{t('Người gửi', 'Requester')}</th>
                  <th>{t('Tổng PASS', 'Total PASS')}</th>
                  <th>{t('Đã duyệt', 'Approved')}</th>
                  <th>{t('Từ chối', 'Rejected')}</th>
                </tr>
              </thead>
              <tbody>
                {passStatsByStaff.map(row => (
                  <tr key={row.name}>
                    <td><strong>{row.name}</strong></td>
                    <td>{row.total}</td>
                    <td><span className="tag green">{row.approved}</span></td>
                    <td><span className="tag red">{row.rejected}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* CREATE MODAL */}
      <V40Dialog
        open={createOpen}
        title={t('Tạo yêu cầu PASS / Đổi ca', 'Create PASS / Swap Request')}
        subtitle={t('Phân công chính thức chỉ cập nhật sau khi quản lý duyệt.', 'Official shift assignments update only after manager approval.')}
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setCreateOpen(false)}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" form="v40-create-swap-form" className="btn primary" disabled={createMut.pending}>
              {t('Gửi yêu cầu', 'Submit Request')}
            </button>
          </>
        }
      >
        <form id="v40-create-swap-form" className="stack" onSubmit={e => void handleCreateSubmit(e)}>
          <div className="form-grid">
            <label className="field">
              <span>{t('Hình thức', 'Kind')}</span>
              <select className="control" value={createKind} onChange={e => setCreateKind(e.target.value as 'pass' | 'swap')}>
                <option value="pass">{t('PASS · Chuyển cho người khác', 'PASS · Handover slot')}</option>
                <option value="swap">{t('Đổi ca · Hoán đổi hai ca', 'SWAP · Exchange shifts')}</option>
              </select>
            </label>
            <label className="field">
              <span>{t('Vai trò', 'Operational Role')}</span>
              <select className="control" value={createRole} onChange={e => setCreateRole(e.target.value as V40OperationalRole)}>
                <option value="host">Host</option>
                <option value="support">{t('Trợ live', 'Assistant')}</option>
                <option value="technical">{t('Kỹ thuật', 'Technical')}</option>
              </select>
            </label>
          </div>

          <label className="field">
            <span>{t('Ca nguồn', 'Source Shift')}</span>
            <select className="control" value={sourceShiftId} onChange={e => setSourceShiftId(e.target.value)}>
              {eligibleSourceShifts.map(s => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.brandName} · {formatDateVn(s.date)} ({formatTimeRangeVn(s.startMinute, s.endMinute)})
                </option>
              ))}
            </select>
          </label>

          {createKind === 'swap' && (
            <label className="field">
              <span>{t('Ca đối ứng', 'Target Shift')}</span>
              <select className="control" value={targetShiftId} onChange={e => setTargetShiftId(e.target.value)}>
                <option value="">{t('Chọn ca đối ứng…', 'Select target shift…')}</option>
                {swapCounterpartShifts.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.brandName} · {formatDateVn(s.date)} ({formatTimeRangeVn(s.startMinute, s.endMinute)})
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="field">
            <span>{t('Người nhận (để trống để đăng lên Chợ PASS)', 'Target Staff (blank for PASS Market)')}</span>
            <select className="control" value={targetStaffId} onChange={e => setTargetStaffId(e.target.value)}>
              <option value="">{t('Đăng lên Chợ PASS', 'Post to Open PASS Market')}</option>
              {staffPool.map(m => (
                <option key={m.id} value={m.id}>{m.fullName}</option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>{t('Lý do yêu cầu (tối thiểu 10 ký tự)', 'Reason (min 10 characters)')}</span>
            <textarea className="control" rows={2} required minLength={10} value={reason} onChange={e => setReason(e.target.value)} />
          </label>

          <label className="field">
            <span>{t('Ghi chú bàn giao', 'Handover Note')}</span>
            <input type="text" className="control" value={handoverNote} onChange={e => setHandoverNote(e.target.value)} placeholder={t('Kịch bản, thiết bị, link brief…', 'Brief links, setup checklist…')} />
          </label>
        </form>
      </V40Dialog>

      {/* DETAIL MODAL */}
      <V40Dialog
        open={Boolean(detailSwap)}
        title={detailSwap ? `${detailSwap.kind === 'pass' ? 'PASS' : t('Đổi ca', 'Swap')} · ${detailSwap.id}` : ''}
        subtitle={detailSwap ? `${ROLE_LABELS[detailSwap.role]} · ${t(SWAP_STATUS_META[detailSwap.status].vi, SWAP_STATUS_META[detailSwap.status].en)} · v${detailSwap.version}` : ''}
        onClose={() => setDetailSwap(null)}
        footer={
          detailSwap && (
            <>
              <button type="button" className="btn" onClick={() => setDetailSwap(null)}>{t('Đóng', 'Close')}</button>
              {detailSwap.status === 'pending_target' && (
                <>
                  <button type="button" className="btn" onClick={() => void handleTransition(detailSwap, 'reject_target')}>{t('Từ chối nhận', 'Decline')}</button>
                  <button type="button" className="btn primary" onClick={() => void handleTransition(detailSwap, 'accept')}>{t('Đồng ý nhận', 'Accept')}</button>
                </>
              )}
              {(detailSwap.status === 'pending_approval' || detailSwap.status === 'accepted_target') && canManage && (
                <>
                  <button type="button" className="btn" onClick={() => void handleTransition(detailSwap, 'reject_manager')}>{t('Từ chối duyệt', 'Reject')}</button>
                  <button type="button" className="btn primary" onClick={() => void handleTransition(detailSwap, 'approve')}>{t('Duyệt phân công', 'Approve')}</button>
                </>
              )}
              {(detailSwap.status === 'pending_target' || detailSwap.status === 'accepted_target' || detailSwap.status === 'pending_approval') && (
                <button type="button" className="btn" onClick={() => void handleTransition(detailSwap, 'withdraw')}>{t('Rút yêu cầu', 'Withdraw')}</button>
              )}
            </>
          )
        }
      >
        {detailSwap && (
          <div className="stack">
            <div className="table-wrap">
              <table>
                <tbody>
                  <tr>
                    <td><strong>{t('Người gửi', 'Requester')}</strong></td>
                    <td>{detailSwap.requesterName}</td>
                  </tr>
                  <tr>
                    <td><strong>{t('Người nhận', 'Target')}</strong></td>
                    <td>{detailSwap.targetStaffName || t('Mở trên Chợ PASS', 'Open Market')}</td>
                  </tr>
                  <tr>
                    <td><strong>{t('Ca nguồn', 'Source Shift')}</strong></td>
                    <td>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => {
                          const s = shiftById.get(detailSwap.sourceShiftId)
                          if (s) {
                            setDetailSwap(null)
                            setDetailShift(s)
                          }
                        }}
                      >
                        {shiftById.get(detailSwap.sourceShiftId)?.code ?? detailSwap.sourceShiftId}
                      </button>
                    </td>
                  </tr>
                  <tr>
                    <td><strong>{t('Lý do', 'Reason')}</strong></td>
                    <td>{detailSwap.reason}</td>
                  </tr>
                  <tr>
                    <td><strong>{t('Bàn giao', 'Handover')}</strong></td>
                    <td>{detailSwap.handoverNote || '—'}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {detailSwap.conflictWarning && (
              <V40Notice tone="warning">{detailSwap.conflictWarning}</V40Notice>
            )}

            {(detailSwap.status === 'pending_target' || detailSwap.status === 'accepted_target' || detailSwap.status === 'pending_approval') && (
              <label className="field">
                <span>{t('Ghi chú xử lý / lý do từ chối', 'Resolution note / rejection reason')}</span>
                <input
                  type="text"
                  className="control"
                  value={actionNote}
                  onChange={e => setActionNote(e.target.value)}
                  placeholder={t('Nhập ghi chú trước khi từ chối hoặc rút đơn…', 'Required when rejecting or withdrawing…')}
                />
              </label>
            )}
          </div>
        )}
      </V40Dialog>

      <V40ShiftDetailModal
        shift={detailShift}
        onClose={() => {
          setDetailShift(null)
          void shiftsQuery.retry()
        }}
      />
      </div>
    </V40MainFrame>
  )
}
