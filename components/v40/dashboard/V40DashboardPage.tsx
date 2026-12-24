'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { addDays, format } from 'date-fns'
import type { Shift, User } from '@/lib/types/database.types'
import { useCurrentTime } from '@/lib/hooks/useCurrentTime'
import { useTranslation } from '@/lib/i18n'
import { resolveSystemPermission } from '@/lib/permissions'
import { filterNav, getNavigationForRole } from '@/lib/ui/role-ux'
import { filterWorkforceNavigation } from '@/lib/ui/workforceNavigation'
import type { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { ShiftDetailModal } from '@/components/features/shifts/ShiftDetailModal'
import { PageLoadError } from '@/components/ui/page-load-error'
import {
  buildDashboardViewModel,
  initialDashboardFilters,
  rangeForPreset,
  type DashboardDataset,
  type DashboardFilters,
  type DashboardPreset,
} from '@/lib/dashboard/dashboardMetrics'
import { useDashboardData } from '@/lib/dashboard/useDashboardData'
import { V40DashboardView } from './V40DashboardView'

export function DashboardRoleSkeleton({ role }: { role: string }) {
  return (
    <div className="x-page" data-testid="content-skeleton" style={{ paddingTop: 14 }}>
      <div className="sd-kpis oc-kpis x-kpis">
        {Array.from({ length: role === 'admin' ? 6 : 4 }).map((_, i) => (
          <div key={`kpi-skel-${i}`} className="panel sd-kpi" style={{ cursor: 'default' }}>
            <div className="v40-skel" style={{ width: 34, height: 34, borderRadius: 8 }} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="v40-skel" style={{ height: 12, width: '60%' }} />
              <div className="v40-skel" style={{ height: 22, width: '40%' }} />
            </div>
          </div>
        ))}
      </div>
      <div className="x-split">
        <div className="panel x-card" style={{ padding: 16 }}>
          <div className="v40-skel" style={{ height: 240, width: '100%' }} />
        </div>
        <div className="panel x-card" style={{ padding: 16 }}>
          <div className="v40-skel" style={{ height: 240, width: '100%' }} />
        </div>
      </div>
    </div>
  )
}

export function V40DashboardWorkspace({
  data,
  currentUser,
  workforceCapabilities,
  onUpdate,
  filterState,
  onFilterChange,
  onRetryWidget,
}: {
  data: DashboardDataset
  currentUser: User
  workforceCapabilities?: ReturnType<typeof useWorkforceCapabilities>['capabilities']
  effectivePermissions?: ReturnType<typeof useWorkforceCapabilities>['effectivePermissions']
  onUpdate: () => void | Promise<void>
  filterState?: DashboardFilters | null
  onFilterChange?: React.Dispatch<React.SetStateAction<DashboardFilters | null>>
  onRetryWidget?: (widget: 'reports' | 'swaps' | 'registrations') => void
}) {
  const router = useRouter()
  const now = useCurrentTime()
  const { language } = useTranslation()
  const [localFilters, setLocalFilters] = React.useState<DashboardFilters | null>(null)
  const [trendDays, setTrendDays] = React.useState<7 | 30 | 0>(7)
  const [selectedShift, setSelectedShift] = React.useState<Shift | null>(null)

  const filters = filterState ?? localFilters
  const setFilters = onFilterChange ?? setLocalFilters

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setLocalFilters(initialDashboardFilters()))
    return () => cancelAnimationFrame(frame)
  }, [])

  if (!filters) {
    return <DashboardRoleSkeleton role={resolveSystemPermission(currentUser)} />
  }

  const role = resolveSystemPermission(currentUser)
  const baseNav = filterNav(getNavigationForRole(role), currentUser)
  const visibleFeatures = (
    workforceCapabilities !== undefined
      ? filterWorkforceNavigation(baseNav, workforceCapabilities ?? undefined)
      : baseNav
  ).filter(item => item.href !== '/')

  const vm = buildDashboardViewModel({
    data,
    currentUser,
    filters,
    now,
    language,
    trendDays,
  })

  const handleSelectPreset = (preset: Exclude<DashboardPreset, 'custom'>) => {
    setFilters(cur => ({
      ...(cur ?? initialDashboardFilters()),
      preset,
      ...rangeForPreset(preset, preset === 'today' ? undefined : cur?.anchor),
    }))
  }

  const handleAnchorChange = (isoDate: string) => {
    setFilters(cur => {
      const base = cur ?? initialDashboardFilters()
      const nextPreset = base.preset === 'custom' ? 'day' : base.preset
      return {
        ...base,
        preset: nextPreset,
        ...rangeForPreset(nextPreset, isoDate),
      }
    })
  }

  const handleStepDate = (deltaDays: number) => {
    setFilters(cur => {
      const base = cur ?? initialDashboardFilters()
      const step = base.preset === 'week' || base.preset === '7d' ? deltaDays * 7 : base.preset === 'month' || base.preset === '30d' ? deltaDays * 30 : deltaDays
      const nextAnchor = format(addDays(new Date(`${base.anchor}T00:00:00`), step), 'yyyy-MM-dd')
      const nextStart = format(addDays(new Date(`${base.start}T00:00:00`), step), 'yyyy-MM-dd')
      const nextEnd = format(addDays(new Date(`${base.end}T00:00:00`), step), 'yyyy-MM-dd')
      return { ...base, anchor: nextAnchor, start: nextStart, end: nextEnd }
    })
  }

  const handleUpdateFilters = (patch: Partial<DashboardFilters>) => {
    setFilters(cur => ({ ...(cur ?? initialDashboardFilters()), ...patch }))
  }

  const widgetErrors = data.widgetErrors
  const hasPartialError = Boolean(widgetErrors && (widgetErrors.reports || widgetErrors.registrations || widgetErrors.swaps))

  return (
    <div>
      {hasPartialError && (
        <div className="v40-warn-banner" role="alert">
          <span>
            {language === 'vi'
              ? 'Một số dữ liệu thứ cấp (báo cáo, đăng ký ca hoặc đổi ca) tải chưa hoàn tất.'
              : 'Some secondary data (reports, registrations, or swaps) failed to load.'}
          </span>
          {onRetryWidget && (
            <button
              type="button"
              className="btn small primary"
              onClick={() => {
                if (widgetErrors?.reports) onRetryWidget('reports')
                if (widgetErrors?.registrations) onRetryWidget('registrations')
                if (widgetErrors?.swaps) onRetryWidget('swaps')
              }}
            >
              {language === 'vi' ? 'Thử lại' : 'Retry'}
            </button>
          )}
        </div>
      )}

      <V40DashboardView
        vm={vm}
        filters={filters}
        brands={data.brands}
        platforms={data.platforms}
        visibleFeatures={visibleFeatures}
        trendDays={trendDays}
        onTrendDaysChange={setTrendDays}
        onSelectPreset={handleSelectPreset}
        onAnchorChange={handleAnchorChange}
        onStepDate={handleStepDate}
        onUpdateFilters={handleUpdateFilters}
        onResetFilters={() => setFilters(initialDashboardFilters())}
        onRefresh={() => void onUpdate()}
        onSelectShift={setSelectedShift}
      />

      {selectedShift && (
        <ShiftDetailModal
          open
          shift={selectedShift}
          brands={data.brands}
          platforms={data.platforms}
          campaigns={data.campaigns}
          users={data.users}
          allRegistrations={data.registrations ?? []}
          onOpenChange={open => !open && setSelectedShift(null)}
          onUpdate={onUpdate}
          onEdit={() => {
            const shiftId = selectedShift.id
            setSelectedShift(null)
            router.push(`/shifts?edit_shift_id=${encodeURIComponent(shiftId)}`)
          }}
          onDelete={() => {
            setSelectedShift(null)
            void onUpdate()
          }}
        />
      )}
    </div>
  )
}

export function V40DashboardPage() {
  const { language } = useTranslation()
  const {
    currentUser,
    capabilities,
    effectivePermissions,
    capabilitiesLoading,
    capabilitiesError,
    reloadCapabilities,
    filters,
    setFilters,
    data,
    loading,
    isRefreshing,
    loadError,
    completedViewKey,
    viewKey,
    early,
    loadData,
    retryWidget,
  } = useDashboardData()

  if (capabilitiesError) {
    return (
      <div data-route-readiness="error">
        <PageLoadError error={capabilitiesError} onRetry={reloadCapabilities} />
      </div>
    )
  }

  if (loadError && completedViewKey !== viewKey) {
    return (
      <div data-route-readiness="error">
        <PageLoadError error={loadError} onRetry={() => void loadData()} />
      </div>
    )
  }

  if ((loading && !data) || !data || !currentUser) {
    return (
      <div data-testid="dashboard-progressive-shell" data-route-readiness="pending">
        {early?.key === viewKey && early.items.length > 0 && (
          <section className="panel x-card" data-testid="dashboard-visible-first" style={{ marginTop: 12 }}>
            <div className="x-head">
              <h2>{language === 'vi' ? 'Ca livestream sắp tới' : 'Upcoming livestream shifts'}</h2>
            </div>
            <div className="x-body">
              {early.items.slice(0, 8).map(shift => (
                <div key={shift.id} className="x-line">
                  <b>{shift.title}</b>
                  <small className="x-muted">{shift.date} · {shift.start_time.slice(0, 5)}–{shift.end_time.slice(0, 5)}</small>
                </div>
              ))}
            </div>
          </section>
        )}
        <DashboardRoleSkeleton role={currentUser ? resolveSystemPermission(currentUser) : 'admin'} />
      </div>
    )
  }

  return (
    <div data-route-readiness={capabilitiesLoading || completedViewKey !== viewKey ? 'pending' : 'ready'}>
      {isRefreshing && (
        <div className="v40-refresh-bar">
          <span className="v40-refresh-dot" />
          <span>{language === 'vi' ? 'Đang cập nhật dữ liệu vận hành mới nhất...' : 'Refreshing latest operations data...'}</span>
        </div>
      )}
      <V40DashboardWorkspace
        data={data}
        currentUser={currentUser}
        workforceCapabilities={capabilities}
        effectivePermissions={effectivePermissions}
        onUpdate={() => loadData(false)}
        filterState={filters}
        onFilterChange={setFilters}
        onRetryWidget={retryWidget}
      />
    </div>
  )
}
