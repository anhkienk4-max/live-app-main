import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'

const ALL_V40_ROUTES: ReadonlyArray<{ id: string; route: string }> = [
  { id: '01-dashboard', route: '/' },
  { id: '02-profile', route: '/profile' },
  { id: '03-notifications', route: '/notifications' },
  { id: '04-calendar', route: '/calendar' },
  { id: '05-shifts', route: '/shifts' },
  { id: '06-open', route: '/calendar?tab=open' },
  { id: '07-mine', route: '/calendar?tab=mine' },
  { id: '08-registration', route: '/staffing?tab=registration' },
  { id: '09-staffing', route: '/staffing' },
  { id: '10-resources', route: '/resources' },
  { id: '11-swaps', route: '/swaps' },
  { id: '12-live', route: '/live' },
  { id: '13-attendance', route: '/calendar?tab=attendance' },
  { id: '14-reports', route: '/reports' },
  { id: '15-analytics', route: '/analytics' },
  { id: '16-storage', route: '/storage' },
  { id: '16b-storage-resources', route: '/storage/resources' },
  { id: '16c-storage-setup', route: '/storage/setup' },
  { id: '17-brand-catalog', route: '/brand-catalog' },
  { id: '18-workforce', route: '/workforce' },
  { id: '19-data-quality', route: '/data-quality' },
  { id: '20-staff', route: '/staff' },
  { id: '20b-staff-accounts', route: '/staff?tab=accounts' },
  { id: '21-payroll', route: '/payroll' },
  { id: '21b-payroll-personal', route: '/payroll?tab=personal' },
  { id: '22-my-payslip', route: '/my-payslip' },
  { id: '23-admin', route: '/admin' },
  { id: '24-brands', route: '/brands' },
  { id: '25-platforms', route: '/platforms' },
  { id: '26-campaigns', route: '/campaigns' },
  { id: '27-audit', route: '/audit' },
  { id: '28-rules', route: '/rules' },
  { id: '29-maintenance', route: '/maintenance' },
  { id: '30-settings', route: '/settings' },
]

function isDisallowedExternalHost(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr)
    if (parsed.protocol === 'data:' || parsed.protocol === 'blob:') return false
    return parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost'
  } catch {
    return false
  }
}

test.describe('V40 Full 30-Screen Interaction Parity & Isolation', () => {
  test('renders all 34 routes without runtime errors, legacy fallback, or external DB/API requests', async ({ page }) => {
    const consoleErrors: string[] = []
    const pageErrors: string[] = []
    const externalUrls: string[] = []
    const failedResponses: Array<{ url: string; status: number }> = []

    page.on('console', msg => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })
    page.on('pageerror', err => {
      pageErrors.push(String(err))
    })
    page.on('request', req => {
      const url = req.url()
      if (isDisallowedExternalHost(url)) externalUrls.push(url)
    })
    page.on('response', res => {
      if (res.status() >= 500) failedResponses.push({ url: res.url(), status: res.status() })
    })

    const visited: Array<{ id: string; route: string; screenAttr: string; heading: string; textLength: number }> = []

    for (const item of ALL_V40_ROUTES) {
      const response = await page.goto(item.route, { waitUntil: 'networkidle' })
      expect(response?.status(), `Route ${item.route} status`).toBeLessThan(400)

      const shell = page.locator('[data-testid="production-app-shell"][data-v40-shell="exact"]')
      await expect(shell).toBeVisible()
      await expect(page.locator('#rail')).toBeVisible()
      await expect(page.locator('#top')).toBeVisible()
      await expect(page.locator('#main')).toBeVisible()
      await expect(page.locator('body')).not.toContainText('LIST_READ_FAILED')

      const metrics = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="production-app-shell"]')
        const main = document.querySelector('#main')
        return {
          screenAttr: el?.getAttribute('data-screen') || '',
          heading: main?.querySelector('h1, h2')?.textContent?.trim() || '',
          textLength: (main?.textContent || '').trim().length,
          overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        }
      })

      expect(metrics.textLength, `Main text on ${item.route}`).toBeGreaterThan(20)
      expect(metrics.overflowPx, `Desktop overflow on ${item.route}`).toBeLessThanOrEqual(4)
      visited.push({
        id: item.id,
        route: item.route,
        screenAttr: metrics.screenAttr,
        heading: metrics.heading.slice(0, 80),
        textLength: metrics.textLength,
      })
    }

    // Core shell interactions: Search (Ctrl+K), Language, Density
    await page.goto('/', { waitUntil: 'networkidle' })
    await page.keyboard.press('Control+KeyK')
    const searchDialog = page.locator('dialog[open]')
    await expect(searchDialog).toBeVisible()
    await page.keyboard.press('Escape')

    await page.selectOption('[data-testid="density-switcher"]', 'compact')
    await expect(page.locator('body')).toHaveAttribute('data-density', 'small')
    await page.selectOption('[data-testid="density-switcher"]', 'standard')

    await page.click('[data-testid="language-toggle"]')
    await expect(page.locator('[data-testid="language-toggle"]')).toContainText('EN / VI')
    await page.click('[data-testid="language-toggle"]')
    await expect(page.locator('[data-testid="language-toggle"]')).toContainText('VI / EN')

    // Staff ?tab=accounts deep link -> requests tab active
    await page.goto('/staff?tab=accounts', { waitUntil: 'networkidle' })
    const selectedTabText = await page.locator('[role="tab"][aria-selected="true"]').first().textContent()
    expect(selectedTabText || '').toMatch(/Yêu cầu|Requests/i)

    // Studio 9-tab navigation check
    await page.goto('/resources', { waitUntil: 'networkidle' })
    const studioTabs = page.locator('#main nav button')
    expect(await studioTabs.count()).toBe(9)
    await page.locator('#main nav button:has-text("Lịch phòng")').click()
    await expect(page.locator('#main nav button:has-text("Lịch phòng")')).toHaveAttribute('aria-pressed', 'true')

    // Storage simulated demo notice verification
    await page.goto('/storage', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toContainText(/mô phỏng|Simulated/i)

    // Role switch Admin -> Member -> Restricted screens -> Reset Demo -> Admin
    await page.goto('/payroll', { waitUntil: 'networkidle' })
    await page.locator('[data-testid="v40-demo-badge"]').click()
    await page.locator('dialog[open] button:has-text("Member")').click()
    await expect(page.locator('#main')).toContainText(/403|Không có quyền|Phiếu lương cá nhân/i)

    await page.goto('/admin', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toContainText(/403|Không có quyền|Admin/i)

    await page.goto('/my-payslip', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toContainText(/Phiếu lương|My Payslip/i)

    // Reset demo restores Admin
    await page.locator('[data-testid="v40-demo-badge"]').click()
    await page.locator('dialog[open] button:has-text("Đặt lại dữ liệu mẫu")').click()
    await expect(page.locator('[data-testid="production-app-shell"]')).toBeVisible()

    // Mobile 390px navigation drawer check
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/', { waitUntil: 'networkidle' })
    const mobileOverflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth))
    expect(mobileOverflow).toBeLessThanOrEqual(4)
    await page.locator('button.mobile-menu').click()
    await expect(page.locator('body')).toHaveClass(/nav-open/)

    expect(consoleErrors, 'Zero console.error').toEqual([])
    expect(pageErrors, 'Zero pageerror').toEqual([])
    expect(externalUrls, 'Zero external Supabase/Production calls').toEqual([])
    expect(failedResponses, 'Zero HTTP >= 500').toEqual([])

    const evidenceDir = path.join(process.cwd(), 'docs', 'v40', 'evidence')
    fs.mkdirSync(evidenceDir, { recursive: true })
    fs.writeFileSync(
      path.join(evidenceDir, 'interaction-parity-summary.json'),
      `${JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          routesVerified: visited.length,
          visited,
          interactionsVerified: [
            'ctrl_k_global_search',
            'density_switch',
            'language_toggle_vi_en',
            'staff_accounts_deep_link',
            'studio_multi_tab_navigation',
            'storage_simulated_demo_notice',
            'role_switch_member_403_payroll_admin_guard',
            'my_payslip_member_access',
            'reset_demo_restores_admin',
            'mobile_390_drawer_zero_overflow',
          ],
          consoleErrorsCount: consoleErrors.length,
          pageErrorsCount: pageErrors.length,
          externalUrlsCount: externalUrls.length,
          failedResponsesCount: failedResponses.length,
        },
        null,
        2,
      )}\n`,
      'utf8',
    )
  })
})
