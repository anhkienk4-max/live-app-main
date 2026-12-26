'use client'

import { useRouter } from 'next/navigation'
import * as React from 'react'
import * as XLSX from 'xlsx'
import {
  type V40AppSettings,
  type V40CalendarView,
  type V40Density,
  type V40Language,
  type V40OperationalRule,
  type V40Role,
} from '@/lib/v40-frontend/contracts'
import {
  useV40Mutation,
  useV40Query,
  useV40Shell,
  useV40Toast,
} from '@/lib/v40-frontend/data-sources/V40DataSourceProvider'
import { V40_AS_OF_MINUTES, V40_DEMO_DAY } from '@/lib/v40-frontend/fixtures/v40SeedFixtures'
import { V40HtmlIcon } from '@/lib/v40-frontend/icons'
import { formatDateVn, formatMinutesHm } from '@/lib/v40-frontend/view-models/shiftViewModels'
import {
  V40Dialog,
  V40Empty,
  V40MainFrame,
  V40Notice,
  V40Pager,
} from '../common/V40Primitives'

// ============================================================================
// 27. AUDIT TRAIL (/audit)
// ============================================================================
export function V40AuditScreen() {
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const [moduleFilter, setModuleFilter] = React.useState('')
  const [roleFilter, setRoleFilter] = React.useState<'' | V40Role>('')
  const [search, setSearch] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(20)

  const logsQuery = useV40Query(ds => ds.listAuditLogs(), [])
  const logs = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    return (logsQuery.data ?? [])
      .filter(l => !moduleFilter || l.module === moduleFilter)
      .filter(l => !roleFilter || l.actorRole === roleFilter)
      .filter(
        l =>
          !q ||
          `${l.actorName} ${l.module} ${l.action} ${l.targetId} ${l.afterSummary ?? ''}`.toLowerCase().includes(q),
      )
  }, [logsQuery.data, moduleFilter, roleFilter, search])

  const modules = React.useMemo(
    () => [...new Set((logsQuery.data ?? []).map(l => l.module))].sort(),
    [logsQuery.data],
  )

  const exportAuditXlsx = () => {
    const rows = logs.map(l => ({
      'Thời điểm': l.timestampIso,
      'Người thực hiện': l.actorName,
      'Vai trò': l.actorRole,
      'Module': l.module,
      'Hành động': l.action,
      'Đối tượng': l.targetId,
      'Trước': l.beforeSummary ?? '',
      'Sau': l.afterSummary ?? '',
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Audit')
    XLSX.writeFile(wb, `ADA_OPS_KiemToan_${V40_DEMO_DAY}.xlsx`)
    showToast(t(`Đã xuất ${rows.length} dòng nhật ký.`, `Exported ${rows.length} audit logs.`), 'success')
  }

  const totalPages = Math.max(1, Math.ceil(logs.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paged = logs.slice((safePage - 1) * pageSize, safePage * pageSize)

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Lịch sử kiểm toán', 'Audit Log')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · {role}
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Lịch sử kiểm toán', 'Audit Log')}
      contentTestId="v40-audit-screen"
    >
      <div className="z long-exempt12">
        <div className="zhead">
          <h1>{t('Lịch sử kiểm toán', 'Audit Log')}</h1>
          <span style={{ flex: 1 }} />
          <div className="zactions">
            <button type="button" className="zb" onClick={() => void logsQuery.retry()}>
              <V40HtmlIcon name="refresh" /> {t('Làm mới', 'Refresh')}
            </button>
            <button type="button" className="zb pri" onClick={exportAuditXlsx}>
              <V40HtmlIcon name="download" /> {t('Xuất Excel', 'Export XLSX')}
            </button>
          </div>
        </div>
        <div className="audit35">

      <div className="zslicers">
        <input
          type="search"
          className="control"
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1) }}
          placeholder={t('Tìm người thực hiện, hành động, mã đối tượng…', 'Search actor, action, target…')}
        />
        <select aria-label="Module" className="control" value={moduleFilter} onChange={e => { setModuleFilter(e.target.value); setPage(1) }}>
          <option value="">{t('Tất cả module', 'All modules')}</option>
          {modules.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <select aria-label={t('Vai trò', 'Role')} className="control" value={roleFilter} onChange={e => { setRoleFilter(e.target.value as '' | V40Role); setPage(1) }}>
          <option value="">{t('Tất cả vai trò', 'All roles')}</option>
          <option value="Admin">Admin</option>
          <option value="Leader">Leader</option>
          <option value="Member">Member</option>
        </select>
      </div>

      {paged.length === 0 ? (
        <V40Empty title={t('Chưa có nhật ký phù hợp', 'No matching audit logs')} hint={t('Thử xóa bộ lọc.', 'Clear filters.')} />
      ) : (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>{t('Thời gian', 'Timestamp')}</th>
                <th>{t('Người thực hiện', 'Actor')}</th>
                <th>Module</th>
                <th>{t('Hành động', 'Action')}</th>
                <th>{t('Đối tượng', 'Target')}</th>
                <th>{t('Chi tiết thay đổi', 'Diff')}</th>
              </tr>
            </thead>
            <tbody>
              {paged.map(l => (
                <tr key={l.id}>
                  <td>{l.timestampIso.slice(0, 19).replace('T', ' ')}</td>
                  <td><strong>{l.actorName}</strong> <span className="tag">{l.actorRole}</span></td>
                  <td><code>{l.module}</code></td>
                  <td>{l.action}</td>
                  <td>{l.targetId}</td>
                  <td><small>{[l.beforeSummary, l.afterSummary].filter(Boolean).join(' → ') || '—'}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <V40Pager page={safePage} total={logs.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={sz => { setPageSize(sz); setPage(1) }} />
        </div>
      </div>
    </V40MainFrame>
  )
}

// ============================================================================
// 28. RULES CENTER (/rules)
// ============================================================================
export function V40RulesScreen() {
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const isAdmin = role === 'Admin'

  const [catFilter, setCatFilter] = React.useState<'' | V40OperationalRule['category']>('')
  const [editRule, setEditRule] = React.useState<V40OperationalRule | null>(null)
  const [thresholdDraft, setThresholdDraft] = React.useState('')

  const rulesQuery = useV40Query(ds => ds.listRules(), [])
  const toggleMut = useV40Mutation(
    (ds, arg: { ruleId: string; enabled: boolean; thresholdValue?: string }) =>
      ds.toggleRule(arg.ruleId, arg.enabled, arg.thresholdValue),
  )

  const rules = React.useMemo(
    () => (rulesQuery.data ?? []).filter(r => !catFilter || r.category === catFilter),
    [catFilter, rulesQuery.data],
  )

  const handleToggle = async (rule: V40OperationalRule) => {
    if (!isAdmin) {
      showToast(t('Chỉ Admin được thay đổi trạng thái quy tắc.', 'Only Admin can modify operational rules.'), 'warning')
      return
    }
    const res = await toggleMut.execute({ ruleId: rule.id, enabled: !rule.enabled })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể cập nhật quy tắc.', 'Toggle rule failed.'), 'error')
      return
    }
    showToast(t(`Đã ${res.data.enabled ? 'bật' : 'tắt'} quy tắc ${res.data.code}.`, `Updated rule ${res.data.code}.`), 'success')
    await rulesQuery.retry()
  }

  const handleSaveThreshold = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editRule || !isAdmin) return
    const res = await toggleMut.execute({
      ruleId: editRule.id,
      enabled: editRule.enabled,
      thresholdValue: thresholdDraft.trim(),
    })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể lưu ngưỡng quy tắc.', 'Update threshold failed.'), 'error')
      return
    }
    showToast(t(`Đã cập nhật ngưỡng cho ${res.data.code}.`, `Updated threshold for ${res.data.code}.`), 'success')
    setEditRule(null)
    await rulesQuery.retry()
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Trung tâm Quy tắc vận hành', 'Operational Rules Center')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{formatDateVn(V40_DEMO_DAY)}</span> · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT · {role}
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Quy tắc vận hành', 'Operational Rules')}
      contentTestId="v40-rules-screen"
    >
      <div className="z long-exempt12">
        <div className="zhead">
          <h1>{t('Trung tâm Quy tắc vận hành', 'Operational Rules Center')}</h1>
          <span style={{ flex: 1 }} />
          <div className="zactions">
            <select aria-label={t('Nhóm quy tắc', 'Category')} className="control" value={catFilter} onChange={e => setCatFilter(e.target.value as '' | V40OperationalRule['category'])}>
            <option value="">{t('Tất cả nhóm', 'All categories')}</option>
            <option value="staffing">staffing</option>
            <option value="attendance">attendance</option>
            <option value="studio">studio</option>
            <option value="payroll">payroll</option>
            <option value="security">security</option>
          </select>
        </div>
      </div>

      {!isAdmin && (
        <V40Notice tone="info">
          {t('Tài khoản đang ở chế độ chỉ xem; Admin có quyền bật/tắt và chỉnh ngưỡng quy tắc.', 'Read-only preview; only Admin can toggle or modify thresholds.')}
        </V40Notice>
      )}

      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table>
          <thead>
            <tr>
              <th>{t('Mã quy tắc', 'Code')}</th>
              <th>{t('Tên & Mô tả', 'Title & Description')}</th>
              <th>{t('Nhóm', 'Category')}</th>
              <th>{t('Ngưỡng áp dụng', 'Threshold')}</th>
              <th>{t('Trạng thái', 'State')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rules.map(rule => (
              <tr key={rule.id}>
                <td><strong>{rule.code}</strong><div><small>v{rule.version}</small></div></td>
                <td>
                  <strong>{rule.title}</strong>
                  <div><small>{rule.description}</small></div>
                </td>
                <td><span className="tag">{rule.category}</span></td>
                <td><strong>{rule.thresholdValue}</strong></td>
                <td>
                  <span className={`tag ${rule.enabled ? 'green' : ''}`}>
                    {rule.enabled ? t('Đang bật', 'Enabled') : t('Đang tắt', 'Disabled')}
                  </span>
                </td>
                <td>
                  {isAdmin && (
                    <div className="row wrap inline">
                      <button
                        type="button"
                        className="btn small"
                        disabled={toggleMut.pending}
                        onClick={() => void handleToggle(rule)}
                      >
                        {rule.enabled ? t('Tắt', 'Disable') : t('Bật', 'Enable')}
                      </button>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => {
                          setEditRule(rule)
                          setThresholdDraft(rule.thresholdValue)
                        }}
                      >
                        {t('Sửa ngưỡng', 'Edit')}
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <V40Dialog
        open={Boolean(editRule)}
        title={editRule ? `${t('Chỉnh ngưỡng quy tắc', 'Edit Rule Threshold')} · ${editRule.code}` : ''}
        subtitle={editRule?.title}
        onClose={() => setEditRule(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setEditRule(null)}>{t('Hủy', 'Cancel')}</button>
            <button type="submit" form="v40-rule-form" className="btn primary" disabled={toggleMut.pending}>
              {t('Lưu ngưỡng', 'Save Threshold')}
            </button>
          </>
        }
      >
        <form id="v40-rule-form" className="stack" onSubmit={e => void handleSaveThreshold(e)}>
          <label className="field">
            <span>{t('Giá trị ngưỡng', 'Threshold Value')}</span>
            <input type="text" className="control" required value={thresholdDraft} onChange={e => setThresholdDraft(e.target.value)} />
          </label>
        </form>
      </V40Dialog>
      </div>
    </V40MainFrame>
  )
}

// ============================================================================
// 29. MAINTENANCE (/maintenance)
// ============================================================================
export function V40MaintenanceScreen() {
  const router = useRouter()
  const { role, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const isAdmin = role === 'Admin'

  const maintQuery = useV40Query(ds => ds.listMaintenanceItems(), [])
  const toggleMut = useV40Mutation(
    (ds, arg: { itemId: string; active: boolean }) => ds.toggleMaintenanceLock(arg.itemId, arg.active),
  )

  const items = maintQuery.data ?? []

  const handleToggleLock = async (itemId: string, active: boolean) => {
    if (!isAdmin) return
    const res = await toggleMut.execute({ itemId, active })
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể đổi trạng thái bảo trì.', 'Toggle failed.'), 'error')
      return
    }
    showToast(
      res.data.active
        ? t(`Đã kích hoạt: ${res.data.title}`, `Activated: ${res.data.title}`)
        : t(`Đã tắt khóa bảo trì: ${res.data.title}`, `Deactivated: ${res.data.title}`),
      'success',
    )
    await maintQuery.retry()
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Bảo trì hệ thống', 'System Maintenance')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{t('Cửa sổ bảo trì, thông báo và khóa ghi cấp server (ICT)', 'Maintenance windows, notices and write locks')}</span>
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions" />
        </div>
      }
      contentAriaLabel={t('Bảo trì hệ thống', 'System Maintenance')}
      contentTestId="v40-maintenance-screen"
    >
      <div className="z long-exempt12">
        <div className="zhead">
          <h1>{t('Bảo trì hệ thống', 'System Maintenance')}</h1>
          <span style={{ flex: 1 }} />
          <div className="zactions">
            <button type="button" className="zb" onClick={() => router.push('/notifications')}>{t('Thông báo', 'Notifications')}</button>
            <button type="button" className="zb" onClick={() => router.push('/rules')}>{t('Quy tắc', 'Rules')}</button>
            <button type="button" className="zb pri" onClick={() => router.push('/resources')}>{t('Điều phối Studio', 'Studio')}</button>
          </div>
        </div>
        <div className="r36-workspace">
          <div className="m39-shell density-normal m39">

      {!isAdmin && (
        <V40Notice tone="info">
          {t('Chỉ Admin được bật hoặc tắt cửa sổ bảo trì và khóa ghi hệ thống.', 'Only Admin can activate or deactivate maintenance locks.')}
        </V40Notice>
      )}

      {items.length === 0 ? (
        <V40Empty title={t('Không có lịch bảo trì', 'No maintenance windows')} hint={t('Hệ thống đang vận hành bình thường.', 'Operating normally.')} />
      ) : (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>{t('Đợt bảo trì', 'Window')}</th>
                <th>{t('Thời gian ICT', 'Schedule ICT')}</th>
                <th>{t('Mức độ', 'Severity')}</th>
                <th>{t('Trạng thái', 'Status')}</th>
                <th>{t('Mô tả', 'Summary')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map(item => (
                <tr key={item.id}>
                  <td><strong>{item.title}</strong><div><small>{item.id}</small></div></td>
                  <td><small>{item.windowStartIso.slice(0, 16).replace('T', ' ')} → {item.windowEndIso.slice(0, 16).replace('T', ' ')}</small></td>
                  <td><span className={`tag ${item.severity === 'write_lock' ? 'red' : 'amber'}`}>{item.severity}</span></td>
                  <td><span className={`tag ${item.active ? 'red' : 'green'}`}>{item.active ? t('Đang kích hoạt', 'Active') : t('Chờ / Tắt', 'Inactive')}</span></td>
                  <td>{item.summary}</td>
                  <td>
                    {isAdmin && (
                      <button
                        type="button"
                        className={`btn small ${item.active ? '' : 'primary'}`}
                        disabled={toggleMut.pending}
                        onClick={() => void handleToggleLock(item.id, !item.active)}
                      >
                        {item.active ? t('Tắt khóa', 'Deactivate') : t('Kích hoạt', 'Activate')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
          </div>
        </div>
      </div>
    </V40MainFrame>
  )
}

// ============================================================================
// 30. SETTINGS (/settings)
// ============================================================================
export function V40SettingsScreen() {
  const router = useRouter()
  const { isDemoMode, role, setLanguage, setDensity, switchRole, resetDemo, t } = useV40Shell()
  const { showToast } = useV40Toast()
  const isAdmin = role === 'Admin'
  const isLeaderOrAdmin = role === 'Admin' || role === 'Leader'

  const settingsQuery = useV40Query(ds => ds.getSettings(), [])
  const updateMut = useV40Mutation(
    (ds, patch: Partial<V40AppSettings>) => ds.updateSettings(patch),
  )

  const s = settingsQuery.data

  const applyPatch = async (patch: Partial<V40AppSettings>, message: string) => {
    const res = await updateMut.execute(patch)
    if (!res.ok) {
      showToast(res.error?.message ?? t('Không thể lưu cài đặt.', 'Settings save failed.'), 'error')
      return
    }
    if (patch.language) await setLanguage(patch.language)
    if (patch.density) await setDensity(patch.density)
    showToast(message, 'success')
    await settingsQuery.retry()
  }

  return (
    <V40MainFrame
      heading={
        <div className="heading">
          <div>
            <h1>{t('Cài đặt', 'Settings')}</h1>
            <p id="subtitle" className="subtitle">
              <span>{t('Quản lý cấu hình cá nhân, vận hành và hệ thống', 'Manage personal, operational & system configuration')}</span> · {role} · {formatDateVn(V40_DEMO_DAY)} · {formatMinutesHm(V40_AS_OF_MINUTES)} ICT
            </p>
          </div>
          <div className="row wrap inline" id="heading-actions">
            <button type="button" className="btn" onClick={() => router.push('/calendar')}>
              <V40HtmlIcon name="calendar" /> {t('Về Lịch', 'Calendar')}
            </button>
            <button type="button" className="zb mini" onClick={() => router.push('/resources')}>
              <V40HtmlIcon name="settings" /> {t('Cấu hình studio', 'Studio Config')}
            </button>
          </div>
        </div>
      }
      contentAriaLabel={t('Cài đặt', 'Settings')}
      contentTestId="v40-settings-screen"
    >
      <div id="p-bar">
        <div className="p-nav">
          <span className="p-new">V26</span>
          <button type="button" className="btn small ghost" onClick={() => router.push('/rules')}>
            {t('Tự động hóa', 'Automation')}
          </button>
          <button type="button" className="btn small ghost" onClick={() => router.push('/staff')}>
            {t('Quyền & phê duyệt', 'Permissions')}
          </button>
          <button type="button" className="btn small ghost" onClick={() => router.push('/storage')}>
            {t('Dữ liệu & kết nối', 'Storage & Connections')}
          </button>
        </div>
        <div className="p-right">
          <button type="button" className="btn small ghost" onClick={() => window.dispatchEvent(new Event('v40:open-search'))}>
            Ctrl K
          </button>
          <button type="button" className="btn small" onClick={() => router.push('/profile')}>
            {t('Tiện ích', 'Utilities')}
          </button>
        </div>
      </div>

      <div className="cfg-page">

      {s && (
        <div className="stack">
          <section className="panel card14">
            <h2>{t('Tùy chọn hiển thị & cá nhân', 'Personal Display Preferences')}</h2>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label className="field">
                <span>{t('Ngôn ngữ', 'Language')}</span>
                <select
                  className="control"
                  value={s.language}
                  onChange={e => void applyPatch({ language: e.target.value as V40Language }, t('Đã đổi ngôn ngữ.', 'Language updated.'))}
                >
                  <option value="vi">Tiếng Việt</option>
                  <option value="en">English</option>
                </select>
              </label>
              <label className="field">
                <span>{t('Mật độ giao diện', 'UI Density')}</span>
                <select
                  className="control"
                  value={s.density}
                  onChange={e => void applyPatch({ density: e.target.value as V40Density }, t('Đã đổi mật độ giao diện.', 'Density updated.'))}
                >
                  <option value="compact">{t('Gọn (Compact)', 'Compact')}</option>
                  <option value="standard">{t('Tiêu chuẩn (Standard)', 'Standard')}</option>
                  <option value="comfortable">{t('Thoáng (Comfortable)', 'Comfortable')}</option>
                </select>
              </label>
              <label className="field">
                <span>{t('Chế độ xem Lịch mặc định', 'Default Calendar View')}</span>
                <select
                  className="control"
                  value={s.defaultCalendarView}
                  onChange={e => void applyPatch({ defaultCalendarView: e.target.value as V40CalendarView }, t('Đã lưu chế độ xem Lịch mặc định.', 'Default calendar view saved.'))}
                >
                  <option value="month">{t('Tháng', 'Month')}</option>
                  <option value="week">{t('Tuần', 'Week')}</option>
                  <option value="day">{t('Ngày', 'Day')}</option>
                  <option value="table">{t('Bảng', 'Table')}</option>
                  <option value="list">{t('Danh sách', 'List')}</option>
                  <option value="cards">{t('Thẻ', 'Cards')}</option>
                </select>
              </label>
              <label className="field">
                <span>{t('Thông báo trong ứng dụng', 'In-App Notifications')}</span>
                <select
                  className="control"
                  value={String(s.notificationsEnabled)}
                  onChange={e => void applyPatch({ notificationsEnabled: e.target.value === 'true' }, t('Đã lưu tùy chọn thông báo.', 'Notifications updated.'))}
                >
                  <option value="true">{t('Bật', 'Enabled')}</option>
                  <option value="false">{t('Tắt', 'Disabled')}</option>
                </select>
              </label>
            </div>
          </section>

          <section className="panel card14">
            <h2>{t('Cài đặt vận hành & hệ thống (theo phân quyền)', 'Operational & System Settings')}</h2>
            {!isLeaderOrAdmin && (
              <V40Notice tone="info">
                {t('Tài khoản Member chỉ chỉnh được tùy chọn cá nhân. Cài đặt nhóm yêu cầu Leader/Admin.', 'Team & system settings require Leader/Admin role.')}
              </V40Notice>
            )}
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label className="field">
                <span>{t('Thu gọn trục tuần (Leader/Admin)', 'Compact Week Axis')}</span>
                <select
                  className="control"
                  disabled={!isLeaderOrAdmin}
                  value={String(s.compactWeekAxis)}
                  onChange={e => void applyPatch({ compactWeekAxis: e.target.value === 'true' }, t('Đã lưu trục tuần.', 'Week axis updated.'))}
                >
                  <option value="false">{t('Đầy đủ', 'Full')}</option>
                  <option value="true">{t('Thu gọn', 'Compact')}</option>
                </select>
              </label>
              <label className="field">
                <span>{t('Chu kỳ snapshot live (Admin · phút)', 'Live Snapshot Interval (Admin · mins)')}</span>
                <input
                  type="number"
                  min={5}
                  max={120}
                  className="control"
                  disabled={!isAdmin}
                  value={s.autoSnapshotMinutes}
                  onChange={e => {
                    const n = Number(e.target.value)
                    if (Number.isFinite(n) && n >= 5) {
                      void applyPatch({ autoSnapshotMinutes: n }, t('Đã lưu chu kỳ snapshot.', 'Snapshot interval saved.'))
                    }
                  }}
                />
              </label>
            </div>
          </section>

          {isDemoMode && (
            <section className="panel card14">
              <h2>{t('Công cụ Demo Preview (Cô lập cục bộ)', 'Demo Preview Controls')}</h2>
              <div className="row wrap inline" style={{ marginTop: 10 }}>
                {(['Admin', 'Leader', 'Member'] as const).map(r => (
                  <button
                    key={r}
                    type="button"
                    className={`btn small ${role === r ? 'primary' : ''}`}
                    onClick={() => void switchRole(r)}
                  >
                    {t(`Chuyển vai trò ${r}`, `Switch to ${r}`)}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn small"
                  onClick={async () => {
                    await resetDemo()
                    showToast(t('Đã khôi phục toàn bộ dữ liệu mẫu V40.', 'Reset V40 demo fixture store.'), 'default')
                    await settingsQuery.retry()
                  }}
                >
                  <V40HtmlIcon name="refresh" /> {t('Đặt lại dữ liệu mẫu', 'Reset Demo Store')}
                </button>
              </div>
            </section>
          )}
        </div>
      )}
      </div>
    </V40MainFrame>
  )
}
