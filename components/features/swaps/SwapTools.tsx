'use client'
import { useEffect, useState } from 'react'
import { shiftService } from '@/lib/services/dataService'
import type { Shift, SwapRequest } from '@/lib/types/database.types'
import { getSwapUiActions } from '@/lib/utils/swapUi'
import type { useSwapWorkspace } from '@/lib/swaps/useSwapWorkspace'
import { WorkspaceDialog } from '@/components/v40/WorkspaceTools'
import { SwapRequestStatus } from './SwapDetailModal'
import type { SwapCopy } from './SwapPrimitives'
type Workspace = ReturnType<typeof useSwapWorkspace>
export const tools = [
  ['list', 'Danh sách', 'List'],
  ['transfer', 'Chuyển ca', 'Transfer'],
  ['tri', 'Đổi ca ba bên', 'Three-way swap'],
  ['live', 'PASS khẩn cấp', 'Urgent PASS'],
  ['relay', 'Bàn giao', 'Handover'],
  ['limits', 'Hạn mức PASS', 'PASS limits'],
  ['mail', 'Thông báo', 'Notifications'],
]
export function SwapTools({
  copy,
  tool,
  open,
}: {
  copy: SwapCopy
  tool: string
  open: (key: string) => void
}) {
  const [hub, show] = useState(false)
  return (
    <nav className="short16" aria-label={copy('Công cụ V26', 'V26 tools')}>
      <button className="btn small primary" onClick={() => show(true)}>
        V26 · {copy('Công cụ', 'Tools')}
      </button>
      {tools.map(([key, v, e]) => (
        <button key={key} className="btn small" aria-pressed={tool === key} onClick={() => open(key)}>
          {copy(v, e)}
        </button>
      ))}
      {hub && (
        <WorkspaceDialog wide title={copy('Công cụ V26', 'V26 tools')} close={() => show(false)}>
          <div className="x-two">
            {tools.map(([key, v, e]) => (
              <button
                key={key}
                className="btn"
                onClick={() => {
                  show(false)
                  open(key)
                }}
              >
                {copy(v, e)} ↗
              </button>
            ))}
          </div>
        </WorkspaceDialog>
      )}
    </nav>
  )
}

const handovers = new Map<string, string>()
export function SwapToolView({ copy, tool, s }: { copy: SwapCopy; tool: string; s: Workspace }) {
  const [market, filter] = useState('all')
  const [shifts, setShifts] = useState<Shift[]>()
  const [failed, fail] = useState(false)
  const [tri, choose] = useState(['', '', ''])
  const [draft, write] = useState('')
  const owner = s.currentUser?.id
  useEffect(() => {
    if (!owner || !['tri', 'live', 'transfer'].includes(tool)) return
    let active = true
    const q = { page: 1, pageSize: 50 as const }
    const req =
      tool === 'transfer' ? shiftService.getRegistrationPage('mine', q) : shiftService.getCalendarPage(q)
    req.then(
      (result) => {
        if (active)
          setShifts(result.items.filter((r) => !r.deleted_at && !r.archived_at && r.status !== 'cancelled'))
      },
      () => {
        if (active) fail(true)
      },
    )
    return () => {
      active = false
    }
  }, [owner, tool])
  const data = s.data
  if (!data) return <p role="status">{s.error || s.t('loading')}</p>
  const heading = tools.find(([id]) => id === tool)
  const marketRows = data.items.filter(
    (x) =>
      (x.mode ?? 'replacement') === 'replacement' &&
      x.status === 'pending' &&
      (market === 'all' ||
        (market === 'mine' ? x.requester_id === owner : getSwapUiActions(x, s.currentUser).showAccept)),
  )
  const list = tool === 'market' ? marketRows : data.items
  const row = (x: SwapRequest) => (
    <button className="x-row" key={x.id} onClick={() => s.select(x)}>
      <strong>{data.shifts.find((sh) => sh.id === x.shift_id)?.title || x.shift_id}</strong>
      <span>{x.reason}</span>
      <SwapRequestStatus swap={x} />
    </button>
  )
  const create = s.canCreate && (
    <button className="btn primary" onClick={() => s.setCreating(true)}>
      {copy('Tạo yêu cầu', 'New request')}
    </button>
  )
  const entries = (shifts || []).filter((r) =>
    tool === 'live' ? r.status === 'live' : r.status === 'scheduled',
  )
  const empty = (
    <p className="x-empty">{copy('Chưa có dữ liệu trong phạm vi này.', 'No matching entries.')}</p>
  )
  return (
    <section className="panel x-card">
      <div className="x-head">
        <h2>{heading ? copy(heading[1], heading[2]) : copy('Chợ PASS nội bộ', 'Internal PASS board')}</h2>
        {tool === 'market' && create}
      </div>
      <div className="x-body v40-stack">
        {tool === 'market' && (
          <>
            <p>
              {copy(
                'Yêu cầu PASS trong quyền truy cập. Chỉ người được chọn có thể nhận.',
                'Only the selected recipient may accept an authorized request.',
              )}
            </p>
            <div className="x-actions">
              {[
                ['all', 'Tất cả tin', 'All'],
                ['eligible', 'Tôi có thể nhận', 'Eligible'],
                ['mine', 'Tin của tôi', 'Mine'],
              ].map(([id, v, e]) => (
                <button
                  key={id}
                  className={'btn small ' + (id === market ? 'primary' : '')}
                  onClick={() => filter(id)}
                >
                  {copy(v, e)}
                </button>
              ))}
            </div>
            {list.length ? list.map(row) : empty}
          </>
        )}
        {tool === 'relay' && (
          <>
            <h3>{copy('Nhật ký bàn giao', 'Handover log')}</h3>
            {list.length
              ? list.map((x) => (
                  <section className="panel x-body" key={x.id}>
                    {row(x)}
                    <label>
                      {copy('Ghi chú bàn giao · bản nháp trong phiên', 'Handover notes · session draft')}
                      <textarea
                        defaultValue={handovers.get(owner + '|' + x.id) || ''}
                        onChange={(e) => handovers.set(owner + '|' + x.id, e.target.value)}
                      />
                    </label>
                  </section>
                ))
              : empty}
          </>
        )}
        {tool === 'limits' && (
          <>
            <p>
              {copy(
                'Số yêu cầu trong danh sách hiện tại. Hạn mức chỉ được xác nhận khi gửi và duyệt.',
                'Current list counts. Limits are verified on submit and approval.',
              )}
            </p>
            {[...new Set(list.map((x) => x.requester_id))].map((id) => (
              <div className="x-line" key={id}>
                <b>{data.users.find((u) => u.id === id)?.full_name || id}</b>
                {
                  list.filter(
                    (x) =>
                      x.requester_id === id &&
                      x.mode === 'replacement' &&
                      ['pending', 'accepted', 'completed', 'approved'].includes(x.status),
                  ).length
                }{' '}
                PASS
              </div>
            ))}
          </>
        )}
        {['transfer', 'live', 'tri'].includes(tool) &&
          (!shifts ? (
            <p role="status">
              {failed ? copy('Không tải được lịch', 'Could not load shifts') : s.t('loading')}
            </p>
          ) : tool === 'tri' ? (
            <>
              <p>
                {copy(
                  'B nhận khung của A, C nhận khung của B, A nhận khung của C. Chỉ lập phương án trong phiên. API chưa hỗ trợ gửi giao dịch ba bên.',
                  'Draft rotation only. The API does not support three-party submissions.',
                )}
              </p>
              <div className="x-three">
                {tri.map((id, i) => (
                  <label key={i}>
                    {'ABC'[i]}
                    <select
                      value={id}
                      onChange={(e) => {
                        choose(tri.map((v, j) => (i === j ? e.target.value : v)))
                        write('')
                      }}
                    >
                      <option value="">{copy('Chọn ca', 'Select shift')}</option>
                      {entries.map((sh) => (
                        <option key={sh.id} disabled={tri.includes(sh.id) && id !== sh.id} value={sh.id}>
                          {sh.date} · {sh.title}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <button
                className="btn"
                disabled={tri.some((x) => !x)}
                onClick={() =>
                  write(
                    tri
                      .map((v, i) => 'BCA'[i] + ' ← ' + entries.find((sh) => sh.id === v)?.title)
                      .join(' · '),
                  )
                }
              >
                {copy('Xem phương án', 'Preview')}
              </button>
              <output>{draft}</output>
            </>
          ) : (
            <>
              <h3>
                {tool === 'live'
                  ? copy('Điều phối khi đang live', 'Live coordination')
                  : copy('1. Ca của tôi', '1. My shifts')}
              </h3>
              {entries.length
                ? entries.map((sh) => (
                    <a key={sh.id} className="x-row" href={'/calendar?shift_id=' + encodeURIComponent(sh.id)}>
                      {sh.title} · {sh.date} · {sh.start_time} – {sh.end_time} ↗
                    </a>
                  ))
                : empty}
              {tool === 'transfer' && create}
            </>
          ))}
      </div>
    </section>
  )
}
