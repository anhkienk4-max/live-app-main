import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { calculateAggregate } from '../lib/dashboard/dashboardMetrics.ts'

test('U02: calculateAggregate returns null for empty or null-only metrics, numbers otherwise', () => {
  assert.strictEqual(calculateAggregate([], 'revenue'), null)
  assert.strictEqual(calculateAggregate([{ revenue: null }], 'revenue'), null)
  assert.strictEqual(calculateAggregate([{ revenue: 0 }], 'revenue'), 0)
  assert.strictEqual(calculateAggregate([{ revenue: 50 }, { revenue: 150 }], 'revenue'), 200)
  assert.strictEqual(calculateAggregate([{ revenue: 50 }, { revenue: null }], 'revenue'), 50)
})

test('U02: V40DashboardPage & useDashboardData enforce progressive rendering, role skeleton, and stale-while-revalidate', () => {
  const pageSource = readFileSync('components/v40/dashboard/V40DashboardPage.tsx', 'utf8')
  const hookSource = readFileSync('lib/dashboard/useDashboardData.ts', 'utf8')

  assert.match(pageSource, /isRefreshing/, 'V40DashboardPage must render background revalidation indicator')
  assert.match(pageSource, /DashboardRoleSkeleton/, 'V40DashboardPage must render a role-matched layout skeleton')
  assert.match(pageSource, /data-testid="dashboard-progressive-shell"/, 'Must preserve progressive shell testid')
  assert.match(pageSource, /data-testid="dashboard-visible-first"/, 'Must preserve visible-first testid')

  assert.match(hookSource, /reportService\.getAllFiltered[\s\S]*?\.catch/, 'Report service must have graceful fallback')
  assert.match(hookSource, /swapRequestService\.getPage[\s\S]*?\.catch/, 'Swap service must have graceful fallback')
})

test('U02: DashboardRoleSkeleton renders pure V40 placeholders for Admin, Leader, Member', () => {
  const pageSource = readFileSync('components/v40/dashboard/V40DashboardPage.tsx', 'utf8')
  assert.match(pageSource, /role === 'admin'/, 'Admin skeleton branch')
  assert.match(pageSource, /sd-kpis oc-kpis x-kpis/, 'V40 KPI grid in skeleton')
  assert.match(pageSource, /data-testid="content-skeleton"/, 'Must include content-skeleton testid')
})

test('initial dashboard, Calendar and Reports do not declare partial loads ready', () => {
  const dashboard = readFileSync('components/v40/dashboard/V40DashboardPage.tsx', 'utf8')
  const calendar = readFileSync('components/v40/calendar/V40CalendarWorkspace.tsx', 'utf8')
  const reports = readFileSync('components/features/reports/ReportsList.tsx', 'utf8')
  const transition = readFileSync('components/branding/AdaNavigationTransition.tsx', 'utf8')
  assert.match(dashboard, /completedViewKey !== viewKey \? 'pending' : 'ready'/)
  assert.match(calendar, /loading \|\| loadingMore \|\| loadedKey !== requestKey \? 'pending' : 'ready'/)
  assert.match(reports, /data-testid="reports-progressive-shell" data-route-readiness="pending"/)
  assert.match(transition, /visibleRef\.current = true\s+setVisible\(true\)/)
})
