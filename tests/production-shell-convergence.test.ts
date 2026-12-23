import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { primaryShellNavigation, resolveActiveNavigation } from '../components/layout/shellConfig'
import { getNavigationForRole, filterNav } from '../lib/ui/role-ux'
import { formatChartAxis, formatDimensionTick } from '../lib/utils/chartLabels'

test('authenticated routes use one persistent production frame', () => {
  const shell = readFileSync('components/layout/ProductionAppShell.tsx', 'utf8')
  const sidebar = readFileSync('components/layout/Sidebar.tsx', 'utf8')
  const header = readFileSync('components/layout/Header.tsx', 'utf8')
  const bottomNav = readFileSync('components/layout/BottomNav.tsx', 'utf8')
  const v40CoreCss = readFileSync('app/styles/v40/v40-core.css', 'utf8')
  assert.ok(shell.includes('data-shell="persistent"') && shell.includes('ada-v40-app') && shell.includes('className="shell'))
  assert.ok(shell.includes('<Sidebar />') && shell.includes('<Header user={user} />') && shell.includes('<BottomNav />'))
  assert.ok(sidebar.includes('className="rail"') && sidebar.includes('className="brand"') && sidebar.includes('className="rail-foot"'))
  assert.ok(v40CoreCss.includes('--nav:#102a43') && v40CoreCss.includes('--nav-width:224px') && v40CoreCss.includes('--head:49px') && v40CoreCss.includes('height:65px'))
  assert.ok(header.includes('className="top"') && header.includes('density-switcher') && !header.includes('ProductionShellVariant'))
  assert.ok(bottomNav.includes('className="mobile-nav"') && !bottomNav.includes('variant'))
  assert.ok(!/resolveProductionShell|ProductionShellVariant|w-\[230px\]|h-\[44px\]|bg-white text-slate-600/.test(`${shell}\n${sidebar}\n${header}\n${bottomNav}`))
})
test('nested and query navigation highlight one canonical destination per role', () => {
  const admin = getNavigationForRole('admin')
  assert.equal(resolveActiveNavigation(admin, '/shifts/create', new URLSearchParams()), '/shifts')
  assert.equal(resolveActiveNavigation(admin, '/shifts/real-id', new URLSearchParams()), '/shifts')
  assert.equal(resolveActiveNavigation(admin, '/staffing', new URLSearchParams('tab=registration')), '/staffing?tab=registration')
  assert.equal(resolveActiveNavigation(admin, '/calendar', new URLSearchParams('tab=import')), '/calendar')
  assert.equal(resolveActiveNavigation(admin, '/settings/personal', new URLSearchParams()), '/settings')
  assert.equal(resolveActiveNavigation(admin, '/shifts-other', new URLSearchParams()), undefined)
  const member = filterNav(getNavigationForRole('member'), { role: 'staff', system_permission: 'member' })
  assert.equal(resolveActiveNavigation(member, '/calendar', new URLSearchParams('tab=mine')), '/calendar?tab=mine')
  assert.equal(resolveActiveNavigation(member, '/calendar', new URLSearchParams('tab=open')), '/calendar?tab=open')
  assert.equal(member.find(item => item.href.includes('registration'))?.accessStatus, 'read_only')
})
test('chart ticks stay compact; full values are not changed', () => {
  assert.equal(formatChartAxis(1000000000, true), '1B \u20ab')
  assert.equal(formatChartAxis(0, true), '0 \u20ab')
  assert.equal(formatDimensionTick('Long campaign name exceeding width').length, 12)
  assert.equal(formatDimensionTick('Brand'), 'Brand')
})
test('layout authentication gates and Settings mutation boundary remain present', () => {
  const layout = readFileSync('app/(dashboard)/layout.tsx', 'utf8')
  for (const gate of ['getVerifiedUser', 'createAuthIdentity', 'mapAuthIdentityToBusinessUser', 'identity_unavailable', 'session_expired', 'AuthIdentityProvider', 'RoleLensProvider']) assert.ok(layout.includes(gate))
  const settings = readFileSync('app/(dashboard)/settings/page.tsx', 'utf8')
  assert.ok(settings.includes('disabled={!isAdmin}'))
  assert.ok(settings.includes("hasPermission(currentUser, 'settings.admin')"))
  assert.ok(settings.includes('{isAdmin && <TabsContent value="system">'))
  const shell = readFileSync('components/layout/ProductionAppShell.tsx', 'utf8')
  assert.ok(!/ReferenceMock|visual-fixtures|min-w-\[/.test(shell))
})

test('browser Settings contract preserves Member hiding and Leader locking', () => {
  const harness = readFileSync('e2e/harness/core-v1-harness.ts', 'utf8').split('export const BROWSER_ROLE_EXPECTATIONS')[1]
  const member = harness.split('  member: {')[1].split('  leader: {')[0]
  const leader = harness.split('  leader: {')[1].split('  admin: {')[0]
  assert.ok(member.includes('settings_system: { visible: false }'))
  assert.ok(leader.includes('settings_system: { visible: true, locked: true }'))
  const header = readFileSync('components/layout/Header.tsx', 'utf8')
  assert.equal((header.match(/<GlobalSearch/g) || []).length, 1)
})


test('Staffing owns registration review in all shell navigation surfaces while deep links remain discoverable', () => {
  for (const role of ['admin', 'leader', 'member'] as const) {
    const catalog = getNavigationForRole(role)
    const shell = primaryShellNavigation(catalog)
    assert.ok(catalog.some(item => item.href === '/staffing?tab=registration'))
    assert.equal(shell.filter(item => item.href === '/staffing').length, 1)
    assert.ok(!shell.some(item => item.href === '/staffing?tab=registration'))
    assert.ok(shell.some(item => item.href === '/calendar?tab=open'))
    assert.equal(resolveActiveNavigation(shell, '/staffing', new URLSearchParams('tab=registration')), '/staffing')
  }
  assert.equal(primaryShellNavigation([{ href: '/staffing?tab=registration' }]).length, 1)
  for (const path of ['components/layout/Sidebar.tsx', 'components/layout/Header.tsx', 'components/layout/BottomNav.tsx']) {
    assert.match(readFileSync(path, 'utf8'), /primaryShellNavigation\(filterNav\(/)
  }
  const staffing = readFileSync('app/(dashboard)/staffing/page.tsx', 'utf8')
  assert.ok(staffing.includes('grid-cols-2'))
  assert.ok(staffing.includes('data-testid="staffing-tab-registration"'))
  assert.ok(staffing.includes("aria-pressed={activeTab === 'registration'}"))
  assert.ok(staffing.includes('<RegistrationReviewWorkspace />'))
  assert.ok(staffing.includes("router.push('/staffing?tab=registration')"))
  assert.ok(readFileSync('app/(dashboard)/registration/page.tsx', 'utf8').includes("redirect('/staffing?tab=registration')"))
})
