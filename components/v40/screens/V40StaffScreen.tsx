'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
import type {
  V40AccountStatus,
  V40OperationalRole,
  V40Role,
  V40StaffMember,
} from '@/lib/v40-frontend/contracts'
import {
  useV40Mutation,
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import {
  V40_AS_OF_MINUTES,
  V40_BRAND_NAMES,
  V40_DEMO_DAY,
} from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import { formatDateVn, formatMinutesHm } from '@/lib/v40-frontend/view-models/shiftViewModels'
import {
  V40Dialog,
  V40Empty,
  V40MainFrame,
  V40Notice,
  V40Pager,
} from '../common/V40Primitives'

type StaffTab = 'all' | 'requests' | 'archived'

const OP_ROLE_LABELS: Record<V40OperationalRole, string> = {
  host: 'Host',
  support: 'Trợ live',
  technical: 'Kỹ thuật',
}

const ACCOUNT_STATUS_META: Record<V40AccountStatus, { vi: string; en: string; tone: string }> = {
  active: { vi: 'Hoạt động', en: 'Active', tone: 'green' },
  inactive: { vi: 'Tạm ngưng', en: 'Inactive', tone: 'amber' },
  pending: { vi: 'Chờ duyệt', en: 'Pending', tone: 'purple' },
  suspended: { vi: 'Đình chỉ', en: 'Suspended', tone: 'red' },
}

export function V40StaffScreen({ initialTab = 'all' }: { initialTab?: StaffTab }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { role, session, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const isAdmin = role === 'Admin'
  const canManage = role !== 'Member'

  const queryTabParam = searchParams.get('tab')
  const [selectedTab, setSelectedTab] = React.useState<StaffTab | null>(null)
  const tab: StaffTab = selectedTab ?? (queryTabParam === 'accounts' ? 'requests' : initialTab)
  const [roleFilter, setRoleFilter] = React.useState<'' | V40Role>('')
  const [opRoleFilter, setOpRoleFilter] = React.useState<'' | V40OperationalRole>('')
  const [statusFilter, setStatusFilter] = React.useState<'' | V40AccountStatus>('')
  const [brandFilter, setBrandFilter] = React.useState('')
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(15)
  const [selectedStaff, setSelectedStaff] = React.useState<V40StaffMember | null>(null)

  const [editTarget, setEditTarget] = React.useState<V40StaffMember | null>(null)
  const [editRole, setEditRole] = React.useState<V40Role>('Member')
  const [editStatus, setEditStatus] = React.useState<V40AccountStatus>('active')
  const [editOpRoles, setEditOpRoles] = React.useState<V40OperationalRole[]>([])
  const [editBrands, setEditBrands] = React.useState<string[]>([])

  const staffQuery = useV40Query(ds => ds.listStaff(), [])
  const shiftsQuery = useV40Query(ds => ds.listAllScopedShifts(), [])
  const updateMut = useV40Mutation(
    (
      ds,
      arg: {
        staffId: string
        patch: Parameters<typeof ds.updateStaffRole>[1]
      },
    ) => ds.updateStaffRole(arg.staffId, arg.patch),
  )

  const allStaff = React.useMemo(() => staffQuery.data ?? [], [staffQuery.data])
  const allShifts = React.useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data])

  const filteredStaff = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return allStaff
      .filter(m => {
        if (!canManage && m.id !== session.id) return false
        if (tab === 'requests') return m.status === 'pending'
        if (tab === 'archived') return m.status === 'inactive' || m.status === 'suspended'
        return m.status === 'active'
      })
      .filter(m => !roleFilter || m.role === roleFilter)
      .filter(m => !opRoleFilter || m.operationalRoles.includes(opRoleFilter))
      .filter(m => !statusFilter || m.status === statusFilter)
      .filter(m => !brandFilter || m.scopedBrands.includes(brandFilter))
      .filter(m => !q || `${m.fullName} ${m.email} ${m.id} ${m.phone ?? ''}`.toLowerCase().includes(q))
  }, [allStaff, brandFilter, canManage, opRoleFilter, roleFilter, search, session.id, statusFilter, tab])

  const openEditor = (m: V40StaffMember) => {
    setEditTarget(m)
    setEditRole(m.role)
    setEditStatus(m.status)
    setEditOpRoles(m.operationalRoles)
    setEditBrands(m.scopedBrands)
  }

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editTarget || !isAdmin) return
    const res = await updateMut.execute({
      staffId: editTarget.id,
      patch: {
        role: editRole,
        status: editStatus,
        operationalRoles: editOpRoles,
        scopedBrands: editBrands,
      },
    })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể cập nhật nhân sự.', 'Update staff failed.'), 'error')
      return
    }
    showToast(t(`Đã cập nhật hồ sơ ${res.data.fullName}.`, `Updated ${res.data.fullName}.`), 'success')
    setEditTarget(null)
    setSelectedStaff(res.data)
    await staffQuery.retry()
  }

  const exportStaffXlsx = () => {
    const rows = filteredStaff.map(m => ({
      'Mã NS': m.id,
      'Họ tên': m.fullName,
      'Email': m.email,
      'SĐT': m.phone ?? '—',
      'Quyền hệ thống': m.role,
      'Vai trò vận hành': m.operationalRoles.map(r => OP_ROLE_LABELS[r]).join(', '),
      'Thương hiệu phạm vi': m.scopedBrands.join(', ') || 'Toàn hệ thống',
      'Trạng thái': ACCOUNT_STATUS_META[m.status].vi,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Staff')
    XLSX.writeFile(wb, `ADA_OPS_DanhBaNhanSu_${V40_DEMO_DAY}.xlsx`)
    showToast(t(`Đã xuất ${rows.length} nhân sự ra Excel.`, `Exported ${rows.length} staff rows.`), 'success')
  }

  const totalPages = Math.max(1, Math.ceil(filteredStaff.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paged = filteredStaff.slice((safePage - 1) * pageSize, safePage * pageSize)

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Danh bạ nhân sự', 'Staff Directory')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · {role}
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Danh bạ nhân sự', 'Staff Directory')}
      contentTestId="v40-staff-screen"
    >
      <div className="z long-exempt12 hr25 sd-page">
        <div className="zhead">
          <h1>{t('Danh bạ nhân sự', 'Staff Directory')}</h1>
          <span style={{ flex: 1 }} />
          <div className="zactions">
            <button type="button" className="zb" onClick={() => router.push('/workforce')}>
              {t('Hiệu suất', 'Workforce')}
            </button>
            <button type="button" className="zb pri" onClick={exportStaffXlsx}>
              <V40HtmlIcon name="download" /> {t('Xuất Excel', 'Export XLSX')}
            </button>
          </div>
        </div>

        {/* Tabs (.tbar25 > .ztabs matching V40 HTML) */}
        <div className="tbar25">
          <div className="ztabs" role="tablist">
            {([
              ['all', canManage ? 'Danh bạ hoạt động' : 'Hồ sơ của tôi', canManage ? 'Active Directory' : 'My Profile'],
              ...(canManage
                ? [
                    ['requests', 'Yêu cầu tài khoản', 'Account Requests'] as const,
                    ['archived', 'Tạm ngưng / Lưu trữ', 'Inactive'] as const,
                  ]
                : []),
            ] as const).map(([key, vi, en]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`zb${tab === key ? ' on' : ''}`}
                onClick={() => { setSelectedTab(key); setPage(1) }}
              >
                {t(vi, en)}
              </button>
            ))}
          </div>
        </div>

      {!canManage && tab === 'requests' && (
        <V40Notice tone="warning">
          {t('Bạn không có quyền xem hàng đợi tài khoản hệ thống (403).', 'Restricted to Admin/Leader.')}
        </V40Notice>
      )}

      {/* Filters */}
      <div className="zslicers" style={{ marginTop: 10 }}>
        <input
          type="search"
          className="control"
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1) }}
          placeholder={t('Tìm tên, email, SĐT…', 'Search name, email, phone…')}
        />
        {canManage && (
          <>
            <select aria-label={t('Quyền hệ thống', 'Role')} className="control" value={roleFilter} onChange={e => { setRoleFilter(e.target.value as '' | V40Role); setPage(1) }}>
              <option value="">{t('Tất cả quyền', 'All roles')}</option>
              <option value="Admin">Admin</option>
              <option value="Leader">Leader</option>
              <option value="Member">Member</option>
            </select>
            <select aria-label={t('Vai trò vận hành', 'Operational role')} className="control" value={opRoleFilter} onChange={e => { setOpRoleFilter(e.target.value as '' | V40OperationalRole); setPage(1) }}>
              <option value="">{t('Mọi vai trò', 'All ops roles')}</option>
              <option value="host">Host</option>
              <option value="support">{t('Trợ live', 'Support')}</option>
              <option value="technical">{t('Kỹ thuật', 'Technical')}</option>
            </select>
            <select aria-label={t('Thương hiệu', 'Brand')} className="control" value={brandFilter} onChange={e => { setBrandFilter(e.target.value); setPage(1) }}>
              <option value="">{t('Tất cả thương hiệu', 'All brands')}</option>
              {V40_BRAND_NAMES.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <select aria-label={t('Trạng thái', 'Status')} className="control" value={statusFilter} onChange={e => { setStatusFilter(e.target.value as '' | V40AccountStatus); setPage(1) }}>
              <option value="">{t('Mọi trạng thái', 'All statuses')}</option>
              {(Object.entries(ACCOUNT_STATUS_META) as Array<[V40AccountStatus, { vi: string; en: string }]>).map(([k, v]) => (
                <option key={k} value={k}>{t(v.vi, v.en)}</option>
              ))}
            </select>
          </>
        )}
      </div>

      <div className={`zsplit zcat ${selectedStaff ? 'show' : ''}`} style={{ marginTop: 12 }}>
        <div className="zfiles">
          {paged.length === 0 ? (
            <V40Empty title={t('Không có nhân sự phù hợp', 'No matching staff')} hint={t('Thử đổi bộ lọc tìm kiếm.', 'Try adjusting filters.')} />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('Nhân sự', 'Staff')}</th>
                    <th>{t('Quyền', 'Role')}</th>
                    <th>{t('Vai trò live', 'Ops Roles')}</th>
                    <th>{t('Phạm vi Brand', 'Brands')}</th>
                    <th>{t('Trạng thái', 'Status')}</th>
                    <th>{t('Liên hệ', 'Contact')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.map(m => {
                    const st = ACCOUNT_STATUS_META[m.status]
                    return (
                      <tr key={m.id} onClick={() => setSelectedStaff(m)} style={{ cursor: 'pointer' }}>
                        <td>
                          <strong>{m.fullName}</strong>
                          <div><small>{m.id}</small></div>
                        </td>
                        <td><span className="tag blue">{m.role}</span></td>
                        <td>{m.operationalRoles.map(r => OP_ROLE_LABELS[r]).join(', ') || '—'}</td>
                        <td>{m.scopedBrands.join(', ') || t('Toàn bộ', 'All')}</td>
                        <td><span className={`tag ${st.tone}`}>{t(st.vi, st.en)}</span></td>
                        <td><small>{m.email}{m.phone ? ` · ${m.phone}` : ''}</small></td>
                        <td>
                          {isAdmin && (
                            <button
                              type="button"
                              className="btn small"
                              onClick={e => {
                                e.stopPropagation()
                                openEditor(m)
                              }}
                            >
                              {t('Phân quyền', 'Permissions')}
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <V40Pager page={safePage} total={filteredStaff.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={sz => { setPageSize(sz); setPage(1) }} />
        </div>

        {selectedStaff && (
          <aside className="zdetail">
            <div className="stack" style={{ padding: 14 }}>
              <div className="line17">
                <div>
                  <h3>{selectedStaff.fullName}</h3>
                  <small>{selectedStaff.id} · {selectedStaff.email}</small>
                </div>
                <button type="button" className="btn small" onClick={() => setSelectedStaff(null)}>×</button>
              </div>
              <div className="table-wrap">
                <table>
                  <tbody>
                    <tr><td><strong>{t('Quyền hệ thống', 'System Role')}</strong></td><td>{selectedStaff.role}</td></tr>
                    <tr><td><strong>{t('Vai trò vận hành', 'Operational')}</strong></td><td>{selectedStaff.operationalRoles.map(r => OP_ROLE_LABELS[r]).join(', ') || '—'}</td></tr>
                    <tr><td><strong>{t('Ngày vào làm', 'Join Date')}</strong></td><td>{formatDateVn(selectedStaff.joinDate)}</td></tr>
                    <tr>
                      <td><strong>{t('Ca phân công', 'Assigned Shifts')}</strong></td>
                      <td>
                        {allShifts.filter(s => !s.archived && (s.assigned.host.includes(selectedStaff.fullName) || s.assigned.assist.includes(selectedStaff.fullName) || s.assigned.tech.includes(selectedStaff.fullName))).length}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {isAdmin && (
                <button type="button" className="btn primary" onClick={() => openEditor(selectedStaff)}>
                  {t('Chỉnh sửa phân quyền', 'Edit Role & Scope')}
                </button>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* EDIT ROLE MODAL */}
      <V40Dialog
        open={Boolean(editTarget)}
        title={editTarget ? `${t('Phân quyền nhân sự', 'Update Staff Role')} · ${editTarget.fullName}` : ''}
        subtitle={editTarget?.email}
        onClose={() => setEditTarget(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setEditTarget(null)}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" form="v40-staff-form" className="btn primary" disabled={updateMut.pending}>
              {t('Lưu phân quyền', 'Save Changes')}
            </button>
          </>
        }
      >
        <form id="v40-staff-form" className="stack" onSubmit={e => void handleSaveStaff(e)}>
          <div className="form-grid">
            <label className="field">
              <span>{t('Quyền hệ thống', 'System Role')}</span>
              <select className="control" value={editRole} onChange={e => setEditRole(e.target.value as V40Role)}>
                <option value="Admin">Admin</option>
                <option value="Leader">Leader</option>
                <option value="Member">Member</option>
              </select>
            </label>
            <label className="field">
              <span>{t('Trạng thái tài khoản', 'Account Status')}</span>
              <select className="control" value={editStatus} onChange={e => setEditStatus(e.target.value as V40AccountStatus)}>
                <option value="active">{t('Hoạt động', 'Active')}</option>
                <option value="inactive">{t('Tạm ngưng', 'Inactive')}</option>
                <option value="pending">{t('Chờ duyệt', 'Pending')}</option>
                <option value="suspended">{t('Đình chỉ', 'Suspended')}</option>
              </select>
            </label>
          </div>

          <fieldset className="field">
            <span>{t('Vai trò vận hành', 'Operational Roles')}</span>
            <div className="row wrap inline">
              {(['host', 'support', 'technical'] as const).map(rk => (
                <label key={rk} className="row wrap inline">
                  <input
                    type="checkbox"
                    checked={editOpRoles.includes(rk)}
                    onChange={e =>
                      setEditOpRoles(prev => (e.target.checked ? [...prev, rk] : prev.filter(x => x !== rk)))
                    }
                  />
                  <span>{OP_ROLE_LABELS[rk]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="field">
            <span>{t('Phạm vi thương hiệu (trống = tất cả)', 'Scoped Brands (empty = all)')}</span>
            <div className="row wrap inline">
              {V40_BRAND_NAMES.map(brand => (
                <label key={brand} className="row wrap inline">
                  <input
                    type="checkbox"
                    checked={editBrands.includes(brand)}
                    onChange={e =>
                      setEditBrands(prev => (e.target.checked ? [...prev, brand] : prev.filter(x => x !== brand)))
                    }
                  />
                  <span>{brand}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </form>
      </V40Dialog>
      </div>
    </V40MainFrame>
  )
}
