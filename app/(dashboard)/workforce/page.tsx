'use client'

import * as React from 'react'
import {
  Activity,
  RefreshCw,
} from 'lucide-react'
import { useSearchParams } from 'next/navigation'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { useWorkforceCapabilities } from '@/lib/hooks/useWorkforceCapabilities'
import { useTranslation } from '@/lib/i18n'
import type { User as BusinessUser } from '@/lib/types/database.types'
import { resolveSystemPermission } from '@/lib/permissions'
import { useToast } from '@/components/ui/toast'
import {
  workforceService,
  workforceErrorMessage,
  type WorkforceOverviewResponse,
  type WorkforceRole,
} from '@/lib/services/workforceService'
import { WorkforceTeamOverview } from '@/components/features/workforce/WorkforceTeamOverview'
import { WorkforceIndividualView } from '@/components/features/workforce/WorkforceIndividualView'
import { WorkforceLeaderboard } from '@/components/features/workforce/WorkforceLeaderboard'
import { AttendanceEvidenceReviewPanel } from '@/components/features/workforce/AttendanceEvidenceReviewPanel'
import { CancellationCompensationPanel } from '@/components/features/workforce/CancellationCompensationPanel'
import { WorkforceIncidentSummaryPanel } from '@/components/features/workforce/WorkforceIncidentSummaryPanel'
import { useShiftChangeRefresh } from '@/lib/hooks/useShiftChangeRefresh'
import { parseWorkforceYearDraft } from '@/lib/workforce/workforcePeriod'
import { useListPagination } from '@/lib/hooks/useListPagination'

export default function WorkforcePage() {
  const { translate } = useTranslation()
  const { currentUser, loading, error, capabilities, identityKey, reload } = useWorkforceCapabilities()
  if (loading) return <div data-route-readiness="pending" className="z wf26 p-4"><p role="status">{translate('Đang xác minh phiên đăng nhập và quyền truy cập…')}</p></div>
  if (error) return <div data-route-readiness="error" className="z wf26 space-y-3 p-4"><p role="alert">{translate(error)}</p><Button onClick={reload}>{translate('Thử lại')}</Button></div>
  if (!currentUser || !capabilities?.own_performance) return <div data-route-readiness="ready" className="z wf26 p-4"><p role="status">{translate('Tính năng đang tắt. Vui lòng chờ cấu hình được phê duyệt.')}</p></div>
  return <WorkforceWorkspace key={identityKey} currentUser={currentUser} canViewTeam={capabilities.team_performance} />
}

function WorkforceWorkspace({ currentUser, canViewTeam }: { currentUser: BusinessUser; canViewTeam: boolean }) {
  const permission = resolveSystemPermission(currentUser)
  const isSupervisor = canViewTeam && (permission === 'admin' || permission === 'leader')
  const { toast } = useToast()
  const { language } = useTranslation()
  const en = language === 'en'
  const params = useSearchParams()
  const pagination = useListPagination('workforce_staff', 20)

  // Workforce periods use the shift's business calendar date.
  const currentMonthStr = React.useMemo(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  }, [])

  const periodParam = params.get('workforce_period')
  const period = periodParam && /^\d{4}(?:-(0[1-9]|1[0-2]))?$/u.test(periodParam) ? periodParam : currentMonthStr
  const roleParam = params.get('workforce_role')
  const role: WorkforceRole = roleParam === 'support' || roleParam === 'technical' ? roleParam : 'host'
  const viewParam = params.get('workforce_view')
  const canReviewAttendanceEvidence = process.env.NEXT_PUBLIC_FEATURE_SELF_ATTENDANCE_REVIEW === 'true'
  const canReviewCancellationCases = permission === 'leader'
  const activeTab = viewParam === 'table' || viewParam === 'cards' || viewParam === 'individual' || viewParam === 'leaderboard'
    || (canReviewAttendanceEvidence && viewParam === 'attendance_reviews')
    || (canReviewCancellationCases && viewParam === 'cancellation_compensation') ? viewParam : 'team'
  const search = params.get('workforce_search') || ''
  const staffFilter = params.get('workforce_staff_id') || ''
  const sortParam = params.get('workforce_sort')
  const sort = sortParam === 'assigned' || sortParam === 'approved_minutes' || sortParam === 'punctuality' ? sortParam : 'name'
  const direction = params.get('workforce_direction') === 'desc' ? 'desc' : 'asc'
  const recordParam = params.get('workforce_record')
  const record = recordParam === 'complete' || recordParam === 'incomplete' ? recordParam : null
  const [yearDraft, setYearDraft] = React.useState(period.slice(0, 4))
  const updateQuery = (values: Record<string, string | null>, resetPage = false) =>
    pagination.navigate({ ...values, ...(resetPage ? { workforce_staff_page: null } : {}) })
  const updatePeriod = (value: string) => {
    setYearDraft(value.slice(0, 4))
    updateQuery({ workforce_period: value }, true)
  }
  const updateRole = (value: WorkforceRole) => updateQuery({ workforce_role: value }, true)
  const setActiveTab = (value: string) => updateQuery({ workforce_view: value === 'team' ? null : value })
  const selectedStaffId = staffFilter || currentUser.id
  const needsOverview = isSupervisor && activeTab !== 'individual' && activeTab !== 'attendance_reviews'

  // Overview response state
  const [overviewState, setOverviewState] = React.useState<{ key: string; data?: WorkforceOverviewResponse; error?: string } | null>(null)
  const [loadingOverview, setLoadingOverview] = React.useState(false)
  const queryKey = [period, role, pagination.page, pagination.pageSize, search, staffFilter, record, sort, direction].join('|')
  const overviewData = overviewState?.key === queryKey ? overviewState.data || null : null
  const overviewError = overviewState?.key === queryKey ? overviewState.error || null : null
  const routeReadiness = needsOverview ? overviewError ? 'error' : loadingOverview || !overviewData ? 'pending' : 'ready' : 'ready'

  // Load Team Overview for Supervisors
  const readSequence = React.useRef(0)
  const overviewRequest = React.useRef<AbortController | null>(null)
  const loadOverview = React.useCallback(async () => {
    if (!needsOverview) return
    const sequence = ++readSequence.current
    overviewRequest.current?.abort()
    const controller = new AbortController()
    overviewRequest.current = controller
    setLoadingOverview(true)
    try {
      const res = await workforceService.getWorkforceOverview({
        period, role, page: pagination.page, pageSize: pagination.pageSize,
        search, staffId: staffFilter, record: record || undefined,
        sort, direction, signal: controller.signal,
      })
      if (sequence !== readSequence.current) return
      setOverviewState({ key: queryKey, data: res })
    } catch (err: unknown) {
      if (sequence !== readSequence.current || controller.signal.aborted) return
      setOverviewState({ key: queryKey, error: workforceErrorMessage(err) })
      toast({
        title: en ? 'Could not load team performance' : 'Không thể tải tổng quan hiệu suất đội ngũ',
        description: workforceErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      if (sequence === readSequence.current) setLoadingOverview(false)
    }
  }, [needsOverview, period, role, pagination.page, pagination.pageSize, search, staffFilter, record, sort, direction, queryKey, toast, en])
  useShiftChangeRefresh(loadOverview)

  React.useEffect(() => {
    const generation = readSequence
    let frame: number | undefined
    if (needsOverview) {
      frame = requestAnimationFrame(() => {
        void loadOverview()
      })
    }
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      generation.current++
      overviewRequest.current?.abort()
    }
  }, [needsOverview, loadOverview])

  const handleDrilldownStaff = (staffId: string) => {
    updateQuery({ workforce_staff_id: staffId, workforce_view: 'individual' })
  }

  // If Member: strictly individual performance view
  if (!isSupervisor) {
    const myStaffId = currentUser!.id
    return (
      <div data-route-readiness="ready" className="z wf26 ada-workforce-page min-w-0 space-y-4">
        <div className="flex flex-col gap-2 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-600 text-white">
              <Activity className="h-4 w-4" />
            </span>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              {en ? 'Individual Performance & Attendance' : 'Hiệu suất & Chấm công cá nhân'}
            </h1>
          </div>
          <p className="text-xs text-slate-500">
            {en ? 'Track approved work, attendance and verified timeliness.' : 'Theo dõi khối lượng làm việc thực tế, thời lượng và tỷ lệ đúng giờ được xác nhận độc lập.'}
          </p>
        </div>

        <WorkforceIncidentSummaryPanel
          currentUser={currentUser}
          initialPeriod={period}
          initialRole={roleParam ?? 'all'}
        />

        <WorkforceIndividualView
          key={`${myStaffId}:${role}:${period}`}
          staffId={myStaffId}
          role={role}
          period={period}
          canSelectOtherStaff={false}
          onRoleChange={updateRole}
          onPeriodChange={updatePeriod}
        />
      </div>
    )
  }

  // Admin & Leader workspace with V40 wf26 chrome
  return (
    <div data-route-readiness={routeReadiness} className="z long-exempt12 hr25 ada-workforce-page min-w-0">
      <div className="wf26">
        <div className="zhead">
          <h1>{en ? 'Workforce Performance' : 'Hiệu suất nhân sự'}</h1>
          <div className="zactions">
            <a href="/my-payslip" className="zb">Phiếu lương của tôi</a>
            <a href="/data-quality" className="zb">Chất lượng dữ liệu</a>
            <a href="/payroll" className="zb">Bảng lương</a>
            <a href="/calendar?tab=attendance" className="zb">Chấm công</a>
          </div>
        </div>

        {activeTab !== 'individual' && activeTab !== 'attendance_reviews' && (
          <div className="wf26tools">
            <div className="zl">
              <select
                aria-label={en ? 'Operational role' : 'Vai trò vận hành'}
                value={role}
                onChange={e => updateRole(e.target.value as WorkforceRole)}
              >
                <option value="host">Host Livestream</option>
                <option value="support">{en ? 'Support' : 'Trợ lý phiên Live'}</option>
                <option value="technical">{en ? 'Technical' : 'Kỹ thuật viên'}</option>
              </select>
              <select
                aria-label={en ? 'Period mode' : 'Chế độ thời gian'}
                value={period.length === 4 ? 'year' : 'month'}
                onChange={e => updatePeriod(e.target.value === 'year' ? period.slice(0, 4) : `${period.slice(0, 4)}-01`)}
              >
                <option value="month">{en ? 'Monthly' : 'Theo tháng'}</option>
                <option value="year">{en ? 'Yearly' : 'Theo năm'}</option>
              </select>
              <input
                type={period.length === 4 ? 'number' : 'month'}
                aria-label={en ? 'Performance period' : 'Kỳ hiệu suất'}
                min={period.length === 4 ? 1900 : undefined}
                max={period.length === 4 ? 9999 : undefined}
                step={period.length === 4 ? 1 : undefined}
                value={period.length === 4 ? yearDraft : period}
                onChange={(e) => {
                  const value = e.target.value
                  if (period.length === 4) {
                    const parsed = parseWorkforceYearDraft(value)
                    if (parsed) {
                      setYearDraft(parsed.draft)
                      if (parsed.period) updatePeriod(parsed.period)
                    }
                  } else if (/^\d{4}-\d{2}$/u.test(value)) {
                    updatePeriod(value)
                  }
                }}
                onBlur={() => {
                  if (!/^\d{4}$/u.test(yearDraft)) setYearDraft(period.slice(0, 4))
                }}
              />
              <button type="button" className="zb" onClick={() => loadOverview()} disabled={loadingOverview}>
                <RefreshCw className={loadingOverview ? 'animate-spin' : ''} aria-hidden="true" />
                {en ? 'Refresh' : 'Làm mới'}
              </button>
            </div>
          </div>
        )}

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-3">
          <div className="tbar25">
            <div className="ztabs" role="tablist">
              <button type="button" className={activeTab === 'team' ? 'zb on' : 'zb'} onClick={() => setActiveTab('team')}>{en ? 'Overview' : 'Tổng quan'}</button>
              <button type="button" className={activeTab === 'table' ? 'zb on' : 'zb'} onClick={() => setActiveTab('table')}>{en ? 'Table' : 'Bảng'}</button>
              <button type="button" className={activeTab === 'cards' ? 'zb on' : 'zb'} onClick={() => setActiveTab('cards')}>{en ? 'Cards' : 'Thẻ'}</button>
              <button type="button" className={activeTab === 'individual' ? 'zb on' : 'zb'} onClick={() => setActiveTab('individual')}>{en ? 'Individual' : 'Cá nhân'}</button>
              <button type="button" className={activeTab === 'leaderboard' ? 'zb on' : 'zb'} onClick={() => setActiveTab('leaderboard')}>{en ? 'Ranking' : 'Xếp hạng'}</button>
              {canReviewAttendanceEvidence && (
                <button type="button" data-testid="attendance-evidence-review-tab" className={activeTab === 'attendance_reviews' ? 'zb on' : 'zb'} onClick={() => setActiveTab('attendance_reviews')}>Minh chứng</button>
              )}
              {canReviewCancellationCases && (
                <button type="button" data-testid="cancellation-compensation-tab" className={activeTab === 'cancellation_compensation' ? 'zb on' : 'zb'} onClick={() => setActiveTab('cancellation_compensation')}>Hủy ca</button>
              )}
            </div>
            <TabsList className="hidden" aria-hidden="true">
              <TabsTrigger value="team">team</TabsTrigger>
              <TabsTrigger value="table">table</TabsTrigger>
              <TabsTrigger value="cards">cards</TabsTrigger>
              <TabsTrigger value="individual">individual</TabsTrigger>
              <TabsTrigger value="leaderboard">leaderboard</TabsTrigger>
              {canReviewAttendanceEvidence ? <TabsTrigger value="attendance_reviews">Photo review</TabsTrigger> : null}
              {canReviewCancellationCases ? <TabsTrigger value="cancellation_compensation">Hủy ca</TabsTrigger> : null}
            </TabsList>
          </div>

          <div className="wf26period">
            <span>{period}</span>
            <span>Phạm vi {permission === 'admin' ? 'Admin' : 'Leader'}</span>
            <span>Vai trò: {role}</span>
          </div>

          {/* Workforce Incident Summary Panel */}
          <WorkforceIncidentSummaryPanel
            currentUser={currentUser}
            initialPeriod={period}
            initialRole={roleParam ?? 'all'}
            onSelectStaff={handleDrilldownStaff}
          />

        {(['team', 'table', 'cards'] as const).map(view => <TabsContent key={view} value={view} className="mt-0">
          <WorkforceTeamOverview view={view} overview={overviewData?.team || null}
            staffList={overviewData?.staff || []} staffPagination={overviewData?.staff_pagination}
            period={period} role={role} loading={loadingOverview || (!overviewState || overviewState.key !== queryKey) && !overviewError}
            error={overviewError} onRetry={loadOverview} onSelectStaff={handleDrilldownStaff}
            page={pagination.page} pageSize={pagination.pageSize} onPageChange={pagination.setPage} onPageSizeChange={pagination.setPageSize}
            searchDraft={search} staffDraft={staffFilter}
            onApplyFilters={(searchValue, staffValue) => updateQuery({ workforce_search: searchValue.trim() || null, workforce_staff_id: staffValue.trim() || null }, true)}
            sort={sort} direction={direction} onSortChange={(value, dir) => updateQuery({ workforce_sort: value, workforce_direction: dir, workforce_staff_page: null })}
            record={record} onRecordChange={value => updateQuery({ workforce_record: value, workforce_staff_page: null })}
          />
        </TabsContent>)}

        {/* INDIVIDUAL PERFORMANCE TAB */}
        <TabsContent value="individual" className="mt-0">
          <WorkforceIndividualView
            key={`${selectedStaffId}:${role}:${period}`}
            staffId={selectedStaffId || currentUser?.id || ''}
            role={role}
            period={period}
            canSelectOtherStaff={isSupervisor}
            onStaffChange={value => updateQuery({ workforce_staff_id: value || null })}
            onRoleChange={updateRole}
            onPeriodChange={updatePeriod}
          />
        </TabsContent>

        {canReviewAttendanceEvidence ? <TabsContent value="attendance_reviews" className="mt-0"><AttendanceEvidenceReviewPanel /></TabsContent> : null}
        {canReviewCancellationCases ? <TabsContent value="cancellation_compensation" className="mt-0"><CancellationCompensationPanel /></TabsContent> : null}

        {/* LEADERBOARD TAB */}
        <TabsContent value="leaderboard" className="mt-0">
          <WorkforceLeaderboard
            leaderboard={overviewData?.leaderboard || []}
            isConfigured={overviewData?.leaderboard_policy_configured || false}
            loading={loadingOverview || (!overviewState || overviewState.key !== queryKey) && !overviewError}
            error={overviewError}
            period={period}
            role={role}
            search={search}
            staffFilter={staffFilter}
            onRetry={loadOverview}
          />
        </TabsContent>
      </Tabs>
      </div>
    </div>
  )
}
