'use client'

import { AlertTriangle, ChartNoAxesColumn, Clock, Download, List, Plus, Search } from 'lucide-react'
import { SwapTools, SwapToolView } from './SwapTools'
import {WorkspaceDialog} from '@/components/v40/WorkspaceTools'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useTranslation, type TranslationKey } from '@/lib/i18n'
import { deriveSwapAttention } from '@/lib/ui/operational-attention'
import { getSwapUiActions } from '@/lib/utils/swapUi'
import { formatShiftTimeRange } from '@/lib/utils/shiftUtils'
import { SWAP_REQUEST_STATUSES, swapRecipient, swapRole, useSwapWorkspace } from '@/lib/swaps/useSwapWorkspace'
import type { SwapRequest, SwapStatus } from '@/lib/types/database.types'
import { SwapDetailModal, SwapRequestStatus, formatSwapTimestamp } from './SwapDetailModal'
import { SwapRequestFormModal } from './SwapRequestFormModal'
import { SwapMultiSelect, SwapPager, type SwapCopy } from './SwapPrimitives'

export { SWAP_REQUEST_STATUSES }

type Workspace = ReturnType<typeof useSwapWorkspace>
type Data = NonNullable<Workspace['data']>

export function SwapRequestList() {
  const s = useSwapWorkspace()
  const { t, data } = s
  const copy = (vi: string, en: string) => s.language === 'vi' ? vi : en
  const [tool,setTool]=useState('list')
  const [cards,setCards]=useState(false)
  const [density,resize]=useState('normal')
  const {mode, selectMode: setMode} = s
  const router=useRouter()
  const demo=process.env.NEXT_PUBLIC_V40_DEMO==='true'
  const openTool=(key:string)=>{
    if(key==='mail'){router.push('/notifications?tab=mail');return}
    setTool(key)
    s.setView('list')
    s.selectScope('all')
  }
  const [showFilters, setShowFilters] = useState(false)
  const shiftById = new Map(data?.shifts.map(shift => [shift.id, shift]))
  const userName = (id?: string | null) => data?.users.find(user => user.id === id)?.full_name ?? '—'
  const select = (swap: SwapRequest) => s.select(swap)
  const selectedShift = s.selection ? shiftById.get(s.selection.shift_id) : undefined

  const visible = data
  return <div className="swap-v40 root16" data-scale={density}>
    <div className="swap-workspace">
      <header className="swap-heading">
        <div><h1>{copy('Đổi ca', 'Swaps & PASS')}{demo&&<button className="btn small tour15" onClick={()=>document.querySelector<HTMLButtonElement>('.short16 .primary')?.click()}>{copy('Tính năng V26','V26 tools')}</button>}</h1><p className="swap-secondary">{copy('PASS và hoán đổi phân công', 'PASS transfers and assignment exchanges')} · {s.currentUser?.system_permission==='admin'?copy('Toàn hệ thống','System'):s.currentUser?.full_name} · {new Date().toLocaleString('en-GB',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})} ICT</p></div>
        <div className="swap-actions">
          {demo&&<button className="btn go15" onClick={()=>openTool('transfer')}>{copy('Chuyển ca','Transfer')}</button>}
          <a href="/staffing"  className="swap-button">{copy('Điều phối ca', 'Staffing')}</a>
          {s.canCreate && <button type="button" className="swap-button swap-primary" data-testid="create-swap-btn" aria-label={copy('Yêu cầu đổi ca', 'Swap Requests')} onClick={() => s.setCreating(true)}><Plus aria-hidden="true" />{copy('Tạo yêu cầu', 'New request')}</button>}
        </div>
      </header>
      {demo&&<SwapTools copy={copy} tool={tool} open={openTool}/>}
      {tool!=='list'&&tool!=='market'?<SwapToolView key={tool} copy={copy} tool={tool} s={s}/>:<>
      <div className="swap-panel swap-nav">
        <nav aria-label={copy('Phạm vi yêu cầu', 'Request scope')}>
          {([
            ['all', t('all'), data?.counts.all], ['replacement', copy('PASS của tôi', 'My Pass'), undefined],
            ['exchange', copy('Đổi ca của tôi', 'My exchanges'), undefined], ['forMe', copy('Gửi cho tôi', 'For me'), data?.counts.forMe],
          ] as const).map(([key, label, count]) => <button key={key} type="button" className="swap-button" aria-pressed={s.scope === key}
            onClick={() => s.selectScope(key)}>{label}{count != null && <b>{count}</b>}</button>)}
        </nav>
        {s.canExport && <button type="button" className="swap-button" onClick={s.downloadTemplate}><Download aria-hidden="true" />{copy('Tải biểu mẫu', 'Template')}</button>}
      </div>
      <nav className="swap-mode-nav" aria-label={copy('Chế độ xem', 'View')}>
        {([
          ['list', copy('Danh sách', 'List')], ['market',copy('Chợ PASS','PASS board')], ['kanban', 'Kanban'], ['stats', copy('Thống kê', 'Statistics')], ['alerts', copy('Cảnh báo', 'Alerts')],
        ] as const).map(([key, label]) => <button key={key} type="button" className="swap-button" aria-pressed={tool==='market'?key==='market':s.view===key} onClick={() => {if(key==='market')openTool('market');else{setTool('list');s.setView(key)}}}>{label}{key==='market'?' · '+(data?.items.filter(x=>x.mode==='replacement'&&x.status==='pending').length??0):''}</button>)}
        <select aria-label={copy('Mật độ đổi ca','Request density')} value={density} onChange={e=>resize(e.target.value)}><option value="compact">{copy('Gọn','Compact')}</option><option value="normal">{copy('Tiêu chuẩn','Standard')}</option><option value="detail">{copy('Chi tiết','Detailed')}</option></select>
        <button className="btn small" onClick={()=>void s.refresh()}><Clock size={13}/>{new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'})}</button>
      </nav>
      {tool==='market'?<SwapToolView tool={tool} copy={copy} s={s}/>:<>
      <div className="swap-metrics">
        {([
          [copy('Tất cả yêu cầu', 'Total requests'), data?.counts.all, List, []],
          [copy('Chờ người nhận', 'Pending recipient'), data?.counts.pending, Clock, ['pending']],
          [copy('Chờ duyệt', 'Pending review'), data?.counts.review, AlertTriangle, ['accepted']],
          [copy('Đã duyệt / Hoàn tất', 'Approved / Completed'), data?.counts.done, ChartNoAxesColumn, ['approved', 'completed']],
        ] satisfies [string, number | undefined, typeof List, SwapStatus[]][]).map(([label, count, Icon, statuses]) =>
          <button key={label} type="button" className="swap-panel swap-metric" onClick={() => s.selectStatus(statuses)}>
            <i><Icon aria-hidden="true" /></i><span><span className="swap-secondary">{label}</span><b>{count ?? '—'}</b></span>
          </button>)}
      </div>

      <section className="swap-panel">
        <div className="swap-filters">
          <div className="swap-actions">
            <label className="swap-search"><Search aria-hidden="true" />
              <input type="search" aria-label="Search swaps" placeholder={copy('Tìm mã, tên ca, nhân sự, lý do…', 'Search request, shift, staff or reason')}
                value={s.filters.search ?? ''} maxLength={256} onChange={event => s.changeFilters({ ...s.filters, search: event.target.value })} />
            </label>
            <select aria-label={copy('Hình thức','Request type')} value={mode} onChange={e=>setMode(e.target.value)}><option value="">{copy('Mọi hình thức','All modes')}</option><option value="replacement">PASS</option><option value="exchange">{copy('Đổi ca','Exchange')}</option></select>
            <select aria-label={copy('Trạng thái','Request status')} value={s.filters.statuses?.length===1?s.filters.statuses[0]:''} onChange={e=>s.changeFilters({...s.filters,statuses:e.target.value?[e.target.value]:[]})}><option value="">{copy('Mọi trạng thái','All statuses')}</option>{SWAP_REQUEST_STATUSES.map(st=><option key={st} value={st}>{t(st)}</option>)}</select>
            <button type="button" className="swap-button" aria-expanded={showFilters} onClick={() => setShowFilters(value => !value)}>{copy('Bộ lọc', 'Filters')}</button>
            <button type="button" className="swap-button" onClick={() => {setMode('');s.changeFilters({})}}>{copy('Đặt lại', 'Reset')}</button>
            <button className="swap-button" aria-label={copy('Làm mới','Refresh')} onClick={()=>void s.refresh()}>↻</button>
            <button className="swap-button" aria-pressed={!cards} onClick={()=>setCards(false)}>{copy('Bảng','Table')}</button><button className="swap-button" aria-pressed={cards} onClick={()=>setCards(true)}>{copy('Thẻ','Cards')}</button>
          </div>
           {showFilters && <WorkspaceDialog wide title={copy('Bộ lọc nâng cao','Advanced filters')} close={()=>setShowFilters(false)}><div className="swap-advanced">            <SwapMultiSelect copy={copy} label={t('role')} values={s.filters.roles ?? []} options={['host', 'support', 'technical'].map(value => ({ value, label: t(value as 'host' | 'support' | 'technical') }))} onChange={roles => s.changeFilters({ ...s.filters, roles })} />
            <SwapMultiSelect copy={copy} label={t('status')} values={s.filters.statuses ?? []} options={SWAP_REQUEST_STATUSES.map(status => ({ value: status, label: t(status) }))} onChange={statuses => s.changeFilters({ ...s.filters, statuses })} />

            <label className="swap-field">{t('startDate')}<input type="date" value={s.filters.from ?? ''} onChange={event => s.changeFilters({ ...s.filters, from: event.target.value || undefined })} /></label>
            <label className="swap-field">{t('endDate')}<input type="date" min={s.filters.from} value={s.filters.to ?? ''} onChange={event => s.changeFilters({ ...s.filters, to: event.target.value || undefined })} /></label>
            <SwapMultiSelect copy={copy} label={t('requester')} values={s.filters.requesterIds ?? []} options={s.catalog?.users.map(user => ({ value: user.id, label: user.full_name })) ?? []} onChange={requesterIds => s.changeFilters({ ...s.filters, requesterIds })} />
            <SwapMultiSelect copy={copy} label={t('brand')} values={s.filters.brandIds ?? []} options={s.catalog?.brands.map(brand => ({ value: brand.id, label: brand.name })) ?? []} onChange={brandIds => s.changeFilters({ ...s.filters, brandIds })} />
            <SwapMultiSelect copy={copy} label={t('campaign')} values={s.filters.campaignIds ?? []} options={s.catalog?.campaigns.map(campaign => ({ value: campaign.id, label: campaign.name })) ?? []} onChange={campaignIds => s.changeFilters({ ...s.filters, campaignIds })} />
          </div><div className="swap-actions"><button className="swap-button" onClick={()=>{s.changeFilters({});setMode('')}}>{copy('Xóa tất cả','Clear all')}</button><button className="swap-button swap-primary" onClick={()=>setShowFilters(false)}>{copy('Áp dụng bộ lọc','Apply filters')}</button></div></WorkspaceDialog>}
        </div>
        <div className="swap-panel-head">
          <h2>{copy('Yêu cầu', 'Requests')} {data && <span className="swap-status">{data.total}</span>}</h2>
          {s.canExport && <div className="swap-actions">
            <button type="button" className="swap-button" disabled={s.exporting || !data?.total} onClick={() => void s.download()}>{copy('Xuất Excel', 'Export Excel')}</button>
            <button type="button" className="swap-button" disabled={s.exporting || !data?.total} onClick={() => void s.download(true)}>{copy('Xuất lịch sử', 'Export history')}</button>
          </div>}
        </div>
        {!s.validRange ? <p className="swap-notice" data-tone="danger" role="alert">{copy('Ngày kết thúc phải từ ngày bắt đầu trở đi.', 'End date must be on or after the start date.')}</p>
          : s.error ? <div role="alert" className="swap-notice swap-actions" data-tone="danger">{s.error}<button type="button" className="swap-button" onClick={() => void s.refresh()}>{copy('Thử lại', 'Retry')}</button></div>
            : !data ? <p className="swap-empty" data-testid="swaps-loading-shell" role="status">{s.userLoading || s.currentUser ? t('loading') : copy('Đăng nhập để xem yêu cầu đổi ca.', 'Sign in to view swap requests.')}</p>
              : s.view === 'list' && visible && (cards?<div className="swap-cards">{visible.items.map(x=><article className="swap-panel swap-stack" key={x.id}><b>{shiftById.get(x.shift_id)?.title||x.shift_id}</b><p>{userName(x.requester_id)} → {userName(swapRecipient(x))}</p><SwapRequestStatus swap={x}/><p>{x.reason}</p><button className="swap-button" onClick={()=>select(x)}>{t('viewDetails')}</button></article>)}{!visible.items.length&&<p className="swap-empty">{t('noSwaps')}</p>}</div>:<SwapTable data={visible} s={s} select={select} userName={userName} copy={copy} />)}
        {data && (s.view === 'list' || s.view === 'kanban') && <SwapPager copy={copy} page={s.page} pageSize={s.pageSize} total={data.total} onPage={s.setPage} onSize={s.setPageSize} />}
      </section>

      {visible && s.view !== 'list' && <SwapAlternateView data={visible} view={s.view} userName={userName} select={select} copy={copy} />}
      </>}</>}
    </div>
    {s.creating && s.catalog && <SwapRequestFormModal open onOpenChange={s.setCreating} brands={s.catalog.brands} platforms={s.catalog.platforms}
      onSuccess={() => { s.setCreating(false); void s.refresh() }} />}
    {s.selection && <SwapDetailModal key={s.selection.id} swap={s.selection} shift={selectedShift}
      targetShift={shiftById.get(s.selection.target_shift_id ?? '')} actor={s.currentUser}
      requester={userName(s.selection.requester_id)} recipient={userName(swapRecipient(s.selection))}
      brand={data?.brands.find(brand => brand.id === selectedShift?.brand_id)?.name} platform={data?.platforms.find(platform => platform.id === selectedShift?.platform_id)?.name}
      busy={s.busy} onClose={() => s.select()} onAction={(action, reason) => s.runAction(s.selection!, action, reason)} />}
  </div>
}

function SwapTable({ data, s, select, userName, copy }: {
  data: Data; s: Workspace; select: (swap: SwapRequest) => void; userName: (id?: string | null) => string; copy: SwapCopy
}) {
  const shifts = new Map(data.shifts.map(shift => [shift.id, shift]))
  const headings = [copy('Ca nguồn', 'Source shift'), copy('Người gửi → Người nhận', 'Requester → Recipient'), copy('Lý do', 'Reason'), s.t('status'), s.t('actions')]
  if (!data.items.length) return <p className="swap-empty">{s.t('noSwaps')}</p>
  return <div className="swap-table-wrap">
    <table className="swap-table swap-requests" aria-label={copy('Danh sách yêu cầu đổi ca', 'Swap request list')}>
      <thead><tr>{headings.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{data.items.map(swap => {
        const shift = shifts.get(swap.shift_id)
        const title = shift?.title || swap.shift_id
        const brand = data.brands.find(item => item.id === shift?.brand_id)
        const initials = brand?.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase() || 'CA'
        const actions = getSwapUiActions(swap, s.currentUser)
        const attention = deriveSwapAttention({
          swapId: swap.id, status: swap.status,
          actorHasValidAction: actions.showAccept || actions.showCounterpartReject || actions.showApprove || actions.showReviewerReject,
        })
        return <tr key={swap.id} data-swap-id={swap.id}>
          <td>
            <button type="button" className="swap-row-link" aria-label={title} onClick={() => select(swap)}>
              <span className="swap-monogram" aria-hidden="true">{initials}</span><span>{title}<span className="swap-secondary">{swap.id}</span></span>
            </button>
            {shift && <span className="swap-secondary">{shift.date} · {formatShiftTimeRange(shift)}{shift.studio ? ` · ${shift.studio}` : ''}</span>}
            <span className="swap-secondary">{[brand?.name, data.platforms.find(item => item.id === shift?.platform_id)?.name, data.campaigns.find(item => item.id === shift?.campaign_id)?.name].filter(Boolean).join(' · ')}</span>
          </td>
          <td className="swap-person" data-label={headings[1]}>
            <strong>{userName(swap.requester_id)} → {userName(swapRecipient(swap))}</strong>
            <span className="swap-secondary">{swap.mode === 'exchange' ? copy('Đổi ca', 'Exchange') : swap.mode === 'move' ? copy('Chuyển lịch', 'Reschedule') : 'PASS'} · {s.t(swapRole(swap))}</span>
            {swap.target_shift_id && <span className="swap-secondary">{shifts.get(swap.target_shift_id)?.title || swap.target_shift_id}</span>}
            {swap.original_staff_id && swap.original_staff_id !== swap.requester_id && <span className="swap-secondary">{s.t('originalStaff')} · {userName(swap.original_staff_id)}</span>}
          </td>
          <td data-label={headings[2]}>{swap.reason || '—'}<span className="swap-secondary">{formatSwapTimestamp(swap.created_at)}</span></td>
          <td><SwapRequestStatus swap={swap} />{attention.map(item => <span className="swap-secondary" key={item.key}>{s.t(item.label as TranslationKey)}</span>)}</td>
          <td className="swap-row-actions"><div className="swap-actions">
            <button type="button" className="swap-button" onClick={() => select(swap)}>{s.t('viewDetails')}</button>
            {actions.showAccept && <button type="button" className="swap-button swap-primary" disabled={s.busy} data-testid="action-accept" onClick={() => void s.runAction(swap, 'accept')}>{s.t('accept')}</button>}
            {actions.showApprove && <button type="button" className="swap-button swap-primary" disabled={s.busy} data-testid="action-approve" onClick={() => void s.runAction(swap, 'approve')}>{s.t('approve')}</button>}
            {(actions.showCounterpartReject || actions.showReviewerReject) && <button type="button" className="swap-button swap-danger"
              disabled={s.busy} data-testid="action-reject" onClick={() => void s.runAction(swap, actions.showCounterpartReject ? 'counterpart_reject' : 'reject')}>{s.t('reject')}</button>}
            {actions.showCancel && <button type="button" className="swap-button swap-danger" onClick={() => select(swap)}>{copy('Rút yêu cầu', 'Withdraw')}</button>}
          </div></td>
        </tr>
      })}</tbody>
    </table>
  </div>
}

function SwapAlternateView({ data, view, userName, select, copy }: {
  data: Data; view: Exclude<Workspace['view'], 'list'>; userName: (id?: string | null) => string; select: (swap: SwapRequest) => void; copy: SwapCopy
}) {
  const { t } = useTranslation()
  const shiftName = (swap: SwapRequest) => data.shifts.find(shift => shift.id === swap.shift_id)?.title ?? swap.shift_id
  const names = (swap: SwapRequest) => `${userName(swap.requester_id)} → ${userName(swapRecipient(swap))}`
  const isActive = (swap: SwapRequest) => swap.status === 'pending' || swap.status === 'accepted'
  if (view === 'kanban') {
    const columns: [string, SwapStatus[]][] = [
      [copy('Chờ người nhận', 'Pending recipient'), ['pending']], [copy('Chờ duyệt', 'Pending review'), ['accepted']],
      [copy('Hoàn tất', 'Completed'), ['approved', 'completed']], [copy('Từ chối / Đã đóng', 'Rejected / Closed'), ['rejected', 'cancelled']],
    ]
    return <div className="swap-board" data-testid="swaps-v40-kanban">
      {columns.map(([title, statuses]) => {
        const items = data.items.filter(swap => statuses.includes(swap.status))
        return <section key={title} className="swap-panel swap-board-column">
          <h2>{title} <span className="swap-status">{items.length}</span></h2>
          {items.length ? items.map(swap => <article className="swap-panel swap-board-card" key={swap.id}>
            <h3>{shiftName(swap)}</h3><span className="swap-secondary">{names(swap)}</span>
            <SwapRequestStatus swap={swap} /><button type="button" className="swap-button" onClick={() => select(swap)}>{t('viewDetails')}</button>
          </article>) : <p className="swap-empty">{copy('Không có yêu cầu', 'No requests')}</p>}
        </section>
      })}
    </div>
  }
  if (view === 'alerts') {
    const items = data.items.filter(isActive)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
    return <section className="swap-panel" data-testid="swaps-v40-alerts">
      <header className="swap-panel-head"><h2>{copy('Yêu cầu chờ xử lý', 'Requests requiring attention')}</h2></header>
      <div className="swap-stack swap-alert-list">{items.length ? items.map(swap => <article key={swap.id} className="swap-panel swap-alert-row">
        <div><h3>{shiftName(swap)}</h3><span className="swap-secondary">{names(swap)}</span><SwapRequestStatus swap={swap} /></div>
        <button type="button" className="swap-button" onClick={() => select(swap)}>{t('viewDetails')}</button>
      </article>) : <p className="swap-empty">{copy('Không có yêu cầu chờ xử lý.', 'No active requests.')}</p>}</div>
    </section>
  }
  const people = new Map<string, { total: number; pass: number; approved: number; closed: number }>()
  for (const swap of data.items) {
    const row = people.get(swap.requester_id) ?? { total: 0, pass: 0, approved: 0, closed: 0 }
    row.total++
    if (!swap.mode || swap.mode === 'replacement') row.pass++
    if (swap.status === 'approved' || swap.status === 'completed') row.approved++
    if (swap.status === 'rejected' || swap.status === 'cancelled') row.closed++
    people.set(swap.requester_id, row)
  }
  return <section className="swap-panel" data-testid="swaps-v40-stats">
    <header className="swap-panel-head"><h2>{copy('Thống kê PASS / Đổi ca', 'PASS / exchange statistics')}</h2></header>
    {!people.size ? <p className="swap-empty">{t('noSwaps')}</p> : <div className="swap-table-wrap"><table className="swap-table">
      <thead><tr>{[t('requester'), copy('Tổng', 'Total'), 'PASS', copy('Đã duyệt', 'Approved'), copy('Từ chối / Hủy', 'Rejected / Cancelled'), copy('Tỷ lệ duyệt', 'Approval rate')].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{[...people].sort(([, a], [, b]) => b.total - a.total).map(([id, counts]) => <tr key={id}>
        <td>{userName(id)}</td><td>{counts.total}</td><td>{counts.pass}{counts.pass >= 3 && <span className="swap-secondary">{copy('Tần suất cao', 'High frequency')}</span>}</td><td>{counts.approved}</td><td>{counts.closed}</td>
        <td>{Math.round(counts.approved / counts.total * 100)}%<meter className="swap-stats-bar" min={0} max={counts.total} value={counts.approved} aria-label={copy('Tỷ lệ duyệt', 'Approval rate')} /></td>
      </tr>)}</tbody>
    </table></div>}
  </section>
}
