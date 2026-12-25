import './fixtures'
import '@/app/styles/v40/v40-core.css'
import '@/app/styles/v40/v40-account-home-shifts.css'
import '@/app/styles/v40/v40-ops-live-dq.css'
import '@/app/styles/v40/v40-admin-master.css'
import '@/app/styles/v40/v40-z-workforce-payroll.css'
import '@/app/styles/v40/v40-storage-reports.css'
import '@/app/styles/v40/v40-governance-studio.css'
import '@/app/styles/v40-p01-foundation.css'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { ProductionAppShell } from '@/components/layout/ProductionAppShell'
import { ToastProvider } from '@/components/ui/toast'
import { LanguageProvider, useTranslation } from '@/lib/i18n'
import { QueryProvider } from '@/components/providers/QueryProvider'
import { useCurrentUser } from '@/lib/hooks/useCurrentUser'
import { hasPermission, resolveSystemPermission } from '@/lib/permissions'
import { getOperationalReferences } from '@/lib/services/operationalReferences'
import { invalidatePageCache } from '@/lib/services/operationsPageCache'
import { shiftService, reportService, currentUserService } from '@/lib/services/dataService'
import { getCurrentBusinessDate } from '@/lib/utils/shiftUtils'
import type { Shift, User } from '@/lib/types/database.types'
import type { DashboardDataset } from '@/lib/dashboard/dashboardMetrics'
import { V40ShiftDetail } from '@/components/v40/dashboard/V40ShiftDetail'
import { V40DashboardPage as Dashboard } from '@/components/v40/dashboard/V40DashboardPage'
import Profile from '@/app/(dashboard)/profile/page'
import Inbox from '@/app/(dashboard)/notifications/page'
import Swaps from '@/app/(dashboard)/swaps/page'
import { StudioCoordinatorWorkspace as Studio } from '@/components/features/studio/StudioCoordinatorWorkspace'
import { setupDemo } from './store'
import { usePathname, useSearchParams, useRouter } from './navigation'
import './preview.css'

function Schedule({ user }: { user: User }) {
  const path = usePathname(),
    params = useSearchParams(),
    router = useRouter()
  const { language } = useTranslation()
  const vi = language === 'vi'
  const [data, setData] = useState<DashboardDataset>()
  const [revision, refresh] = useState(0)
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [selected, select] = useState(
    params.get('shift_id') ||
      params.get('edit_shift_id') ||
      params.get('shiftId') ||
      (params.get('create') === '1' ? 'new' : ''),
  )
  const tab = params.get('tab')
  const day = params.get('date')
  const canEdit = hasPermission(user, 'shifts.edit')
  useEffect(() => {
    let active = true
    const q = { page: 1, pageSize: 50 as const }
    const page =
      tab === 'mine' || tab === 'attendance'
        ? shiftService.getRegistrationPage('mine', q)
        : tab === 'open'
          ? shiftService.getRegistrationPage('open', q)
          : shiftService.getCalendarPage(q)
    Promise.all([
      page,
      getOperationalReferences(user),
      resolveSystemPermission(user) === 'member' ? Promise.resolve([]) : reportService.getAllFiltered({}),
    ]).then(
      ([rows, refs, reports]) => {
        if (!active) return
        setData({
          ...refs,
          shifts: rows.items,
          registrations: rows.registrations,
          reports,
          swapRequests: null,
        })
      },
      (e) => {
        if (active) setError(e.message)
      },
    )
    return () => {
      active = false
    }
  }, [user, revision, tab])
  if (error) return <p role="alert">{error}</p>
  if (!data) return <p role="status">…</p>
  const template: Shift = {
    id: '',
    date: getCurrentBusinessDate(),
    start_time: '09:00',
    end_time: '11:00',
    status: 'scheduled',
    brand_id: data.brands[0]?.id,
    platform_id: data.platforms[0]?.id,
    created_at: '',
    updated_at: '',
  }
  const shift = selected === 'new' && canEdit ? template : data.shifts.find((s) => s.id === selected)
  const report = path === '/reports'
  const rows = data.shifts.filter(
    (s) =>
      (!day || day === s.date) &&
      (!report || data.reports?.some((r) => r.shift_id === s.id)) &&
      (path !== '/live' || s.status === 'live') &&
      [s.title, s.id, s.studio, s.date].join(' ').toLowerCase().includes(search.toLowerCase()),
  )
  return (
    <section className="panel x-card demo-shifts">
      <h1>
        {report
          ? vi
            ? 'Báo cáo ca'
            : 'Shift reports'
          : path === '/live'
            ? vi
              ? 'Đang live'
              : 'Live'
            : vi
              ? 'Lịch vận hành'
              : 'Shift schedule'}
      </h1>
      <div className="row wrap">
        <input
          type="search"
          placeholder={vi ? 'Tìm ca, phòng, ngày…' : 'Search shifts…'}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <a className="btn" href="/calendar">
          {vi ? 'Tất cả' : 'All'}
        </a>
        <a className="btn" href="/calendar?tab=mine">
          {vi ? 'Ca của tôi' : 'Mine'}
        </a>
        <a className="btn" href="/calendar?tab=open">
          {vi ? 'Ca đang mở' : 'Open'}
        </a>
        {canEdit && (
          <button className="btn primary" onClick={() => select('new')}>
            {vi ? 'Tạo ca' : 'New shift'}
          </button>
        )}
      </div>
      {!rows.length && <p>{vi ? 'Không có ca phù hợp.' : 'No matching shifts.'}</p>}
      {rows.map((s) => (
        <button type="button" className="x-row" key={s.id} onClick={() => select(s.id)}>
          <b>{s.title || s.id}</b>
          <span>
            {s.date} · {s.start_time.slice(0, 5)} – {s.end_time.slice(0, 5)}
          </span>
          <span>
            {s.studio || '—'} · {s.status}
          </span>
        </button>
      ))}
      {selected && !shift && (
        <p role="alert">{vi ? 'Không tìm thấy ca trong phạm vi truy cập.' : 'Shift not available.'}</p>
      )}
      {shift && (
        <V40ShiftDetail
          key={selected}
          shift={shift}
          initialMode={!shift.id ? 'new' : params.get('edit_shift_id') && canEdit ? 'edit' : 'view'}
          data={data}
          currentUser={user}
          onUpdate={() => {
            invalidatePageCache()
            refresh((n) => n + 1)
          }}
          onClose={() => {
            select('')
            if (params.has('shift_id') || params.has('edit_shift_id') || params.has('create'))
              router.replace(path)
          }}
        />
      )}
    </section>
  )
}
function TopSlot({ children }: { children: React.ReactNode }) {
  const [target, setTarget] = useState<Element | null>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setTarget(document.querySelector('#top .top-right')))
    return () => cancelAnimationFrame(frame)
  }, [])
  return target ? createPortal(children, target) : null
}
function Demo() {
  const { language } = useTranslation()
  const { users, currentUser, setCurrentUser } = useCurrentUser()
  const path = usePathname(),
    params = useSearchParams(),
    router = useRouter()
  const vi = language === 'vi'
  useEffect(() => {
    if (path === '/settings') router.replace('/profile?tab=preferences')
  }, [path, router])
  if (!currentUser) return <p role="status">ADA OPS…</p>
  return (
    <ProductionAppShell key={currentUser.id}>
      <TopSlot>
        {' '}
        <div className="demo-top" title={vi ? 'Đổi vai trò demo' : 'Switch role'}>
          <span>
            <b>V40</b> · {vi ? 'Dữ liệu mẫu' : 'Demo'}
          </span>
          <select
            aria-label="Vai trò demo"
            value={currentUser.id}
            onChange={async (e) => {
              const id = e.target.value
              invalidatePageCache()
              await setCurrentUser(id)
              router.replace(location.pathname)
            }}
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {{ admin: 'Admin', leader: 'Leader', member: 'Member' }[resolveSystemPermission(u)]} ·{' '}
                {u.full_name}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label={vi ? 'Đặt lại dữ liệu' : 'Reset data'}
            title={vi ? 'Đặt lại dữ liệu' : 'Reset data'}
            className="btn small"
            onClick={() => location.reload()}
          >
            ↻
          </button>
        </div>
      </TopSlot>
      {path === '/' ? (
        <Dashboard startToday />
      ) : path === '/profile' ? (
        <Profile key={params.get('tab')} />
      ) : path === '/notifications' ? (
        <Inbox />
      ) : path === '/resources' ? (
        <Studio startToday />
      ) : path === '/swaps' ? (
        <Swaps />
      ) : ['/calendar', '/shifts', '/staffing', '/live', '/reports'].includes(path) ? (
        <Schedule key={path + params.toString()} user={currentUser} />
      ) : (
        <section className="panel x-card demo-shifts">
          <h2>{vi ? 'Ngoài phạm vi nghiệm thu đợt này' : 'Outside this review'}</h2>
          <div className="row wrap">
            {[
              ['/', 'Tổng quan'],
              ['/profile', 'Hồ sơ'],
              ['/notifications', 'Thông báo'],
              ['/calendar', 'Lịch ca'],
              ['/resources', 'Studio'],
              ['/swaps', 'Đổi ca'],
            ]
              .filter(([p]) => p !== '/resources' || hasPermission(currentUser, 'shifts.assign_staff'))
              .map(([p, t]) => (
                <a key={p} className="btn" href={p}>
                  {t}
                </a>
              ))}
          </div>
        </section>
      )}
    </ProductionAppShell>
  )
}
setupDemo()
addEventListener('popstate', () => {
  if (location.pathname === '/') invalidatePageCache()
})
addEventListener('storage', (e) => {
  if (e.key === 'livestream-ops-current-user' && currentUserService.getId()) location.reload()
})
createRoot(document.getElementById('root')!).render(
  <QueryProvider>
    <LanguageProvider
      defaultLanguage={localStorage.getItem('livestream-ops-language') === 'en' ? 'en' : 'vi'}
    >
      <ToastProvider>
        <Demo />
      </ToastProvider>
    </LanguageProvider>
  </QueryProvider>,
)
