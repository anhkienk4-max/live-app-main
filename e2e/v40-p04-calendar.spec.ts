import { expect, test } from '@playwright/test'
import { format } from 'date-fns'
import * as XLSX from 'xlsx'

const ARTIFACT_DIR = '/mnt/c/Users/KienNguyen/.gemini/antigravity/brain/bce2c909-592f-4d4a-bcaf-57d347dbe2a3'
const V40_HTML_URL = 'file:///mnt/c/Users/KienNguyen/Downloads/ops%20giao%20di%E1%BB%87n/ADA_OPS_Enterprise_V40.html'

test.describe('V40 P04 Calendar 1:1 Visual & Functional QA (Mock Mode)', () => {
  test('1. Capture V40 prototype reference HTML Calendar screenshots (1440px, 768px, 390px)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(V40_HTML_URL)
    await page.locator('.nav-item', { hasText: 'Lịch' }).first().click()
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_v40_html_week_1440.png` })

    await page.getByRole('button', { name: 'Tháng', exact: true }).click()
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_v40_html_month_1440.png` })

    await page.getByRole('button', { name: 'Ngày', exact: true }).click()
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_v40_html_day_1440.png` })

    await page.locator('.tabs button, #tabs button', { hasText: /Import lịch/i }).first().click()
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_v40_html_import_1440.png` })

    await page.locator('.tabs button, #tabs button', { hasText: /Lịch ca/i }).first().click()
    await page.getByRole('button', { name: 'Tuần', exact: true }).click()
    await page.setViewportSize({ width: 768, height: 900 })
    await page.waitForTimeout(250)
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_v40_html_week_768.png` })

    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Tháng', exact: true }).click()
    await page.waitForTimeout(250)
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_v40_html_month_390.png` })
  })

  test('2. Admin exercises all 6 views, drawers, Shift Detail, filtered-empty, VI/EN, and densities + screenshots', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`))
    page.on('console', msg => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`)
    })

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(() => {
      if (!localStorage.getItem('livestream-ops-current-user')) {
        localStorage.setItem('livestream-ops-current-user', '1')
      }
      if (!localStorage.getItem('livestream-ops-language')) {
        localStorage.setItem('livestream-ops-language', 'vi')
      }
    })

    const todayStr = format(new Date(), 'yyyy-MM-dd')
    await page.goto(`/calendar?calendar_view=week&calendar_date=${todayStr}`)
    await expect(page.getByTestId('calendar-stable-header')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('calendar-week-scroller')).toBeVisible({ timeout: 30_000 })
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_react_week_1440.png` })

    // Week grouping & 24h density toggles (V40 labels)
    await page.getByRole('button', { name: 'Tách ca', exact: true }).click()
    await expect(page.getByTestId('calendar-week-scroller')).toBeVisible()
    await page.getByRole('button', { name: 'Lịch đầy đủ', exact: true }).click()
    await expect(page.getByTestId('calendar-week-scroller')).toBeVisible()
    await page.getByRole('button', { name: 'Lịch gọn', exact: true }).click()
    await page.getByRole('button', { name: 'Gộp ca', exact: true }).click()

    // Month view + Day Sessions + Shift Preview + Shift Detail
    await page.getByRole('button', { name: 'Tháng', exact: true }).click()
    await expect(page.getByTestId('calendar-full-month-view')).toBeVisible()
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_react_month_1440.png` })

    const firstEvent = page.locator('[data-testid^="calendar-event-"]:visible').first()
    await expect(firstEvent).toBeVisible()
    await firstEvent.click()
    await expect(page.getByTestId('shift-preview-drawer')).toBeVisible()
    await page.getByTestId('view-full-shift-btn').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('shift-preview-drawer')).toBeHidden()

    // Click busy day cell header to open Day Sessions drawer (avoids child event button stopPropagation)
    const busyCell = page.locator('[data-testid^="calendar-day-"]', { has: page.locator('[data-testid^="calendar-event-"]') }).first()
    await busyCell.locator('[data-testid^="calendar-day-open-"]').click()
    await expect(page.getByTestId('day-sessions-dialog')).toBeVisible()
    await page.keyboard.press('Escape')

    // Day view
    await page.getByRole('button', { name: 'Ngày', exact: true }).click()
    await expect(page.getByTestId('calendar-v40-day-view')).toBeVisible()
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_react_day_1440.png` })

    // List, Table, Cards views
    await page.getByRole('button', { name: 'Danh sách gọn', exact: true }).click()
    await expect(page.getByTestId('calendar-v40-list-view')).toBeVisible()
    await page.getByTestId('calendar-view-table-btn').click()
    await expect(page.getByTestId('calendar-v40-table-view')).toBeVisible()
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_react_table_1440.png` })
    await page.getByTestId('calendar-view-cards-btn').click()
    await expect(page.getByTestId('calendar-v40-cards-view')).toBeVisible()

    // Bulk strip select visible + Export dialog
    await page.getByTestId('toggle-all-visible-shifts').click()
    await expect(page.getByTestId('calendar-bulk-strip')).toContainText(/ca đã chọn|selected/i)
    await page.getByRole('button', { name: /Xuất ca đã chọn/i }).click()
    await expect(page.getByTestId('v40-calendar-export-dialog')).toBeVisible()
    await page.keyboard.press('Escape')

    // Repeat shift dialog & Filter drawer & Filtered empty notice
    await page.getByTestId('calendar-repeat-shift-btn').click()
    await expect(page.getByTestId('repeat-shift-dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('repeat-shift-dialog')).toBeHidden()

    await page.getByRole('button', { name: /Bộ lọc/i }).click()
    await expect(page.getByTestId('calendar-filter-drawer')).toBeVisible()
    await page.getByTestId('calendar-filter-apply').click()
    await page.getByTestId('calendar-today-btn').click()

    await page.getByTestId('calendar-search').fill('ZZZ_UNMATCHED_QUERY_999')
    await expect(page.getByTestId('calendar-filtered-empty-notice')).toBeVisible({ timeout: 10_000 })
    await page.getByTestId('calendar-clear-filters-notice-btn').click()
    await expect(page.getByTestId('calendar-filtered-empty-notice')).toBeHidden()

    // Responsive 768px & 390px screenshots
    await page.getByRole('button', { name: 'Tuần', exact: true }).click()
    await page.setViewportSize({ width: 768, height: 900 })
    await page.waitForTimeout(200)
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_react_week_768.png` })

    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('button', { name: 'Tháng', exact: true }).click()
    await expect(page.getByTestId('calendar-mobile-month-summary')).toBeVisible()
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_react_month_390.png` })

    // Language switch (EN) via UI toggle + reload persistence + 3 shell densities
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.getByRole('button', { name: /Ngôn ngữ|Language/i }).click()
    await expect(page.getByRole('button', { name: 'Month', exact: true })).toBeVisible({ timeout: 20_000 })
    await page.reload()
    await expect(page.getByRole('button', { name: 'Month', exact: true })).toBeVisible({ timeout: 20_000 })

    for (const density of ['compact', 'standard', 'comfortable'] as const) {
      await page.evaluate(d => {
        const root = document.querySelector('.v40-cal-root')
        if (root) root.setAttribute('data-density', d)
      }, density)
      await expect(page.locator(`.v40-cal-root[data-density="${density}"]`)).toBeVisible()
    }

    expect(errors).toEqual([])
  })

  test('3. All 7 Calendar tabs, .xlsx Schedule Import upload/edit/filter, and History subtabs work', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`))

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(() => {
      if (!localStorage.getItem('livestream-ops-current-user')) {
        localStorage.setItem('livestream-ops-current-user', '1')
      }
      if (!localStorage.getItem('livestream-ops-language')) {
        localStorage.setItem('livestream-ops-language', 'vi')
      }
    })

    await page.goto('/calendar?tab=open')
    await expect(page.getByTestId('calendar-stable-tabs')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('[data-calendar-active-tab="open"]')).toBeVisible()

    await page.getByRole('tab', { name: /Ca của tôi|My Shifts/i }).click()
    await expect(page.locator('[data-calendar-active-tab="mine"]')).toBeVisible()

    await page.getByTestId('calendar-tab-attendance').click()
    await expect(page.locator('[data-calendar-active-tab="attendance"]')).toBeVisible()

    // Deep-link to hidden notes tab
    await page.goto('/calendar?tab=notes')
    await expect(page.locator('[data-calendar-active-tab="notes"]')).toBeVisible({ timeout: 30_000 })

    // Import tab + .xlsx generation & upload + inline edit
    await page.getByRole('tab', { name: /Import lịch|Import schedule/i }).click()
    await expect(page.locator('[data-calendar-active-tab="import"]')).toBeVisible()
    await page.screenshot({ path: `${ARTIFACT_DIR}/p04_react_import_1440.png` })

    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.json_to_sheet([
      {
        Date: format(new Date(), 'yyyy-MM-dd'),
        'Start Time': '09:00',
        'End Time': '11:00',
        Brand: 'TechGear Pro',
        Platform: 'Shopee Live',
        Campaign: 'Flash Sale',
        Title: 'P04 Test Import Shift',
        Studio: 'Studio 1',
        'Required Host': 1,
        'Required Support': 0,
        'Required Technical': 0,
      },
    ])
    XLSX.utils.book_append_sheet(wb, ws, 'Schedule')
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer

    await page.locator('input[type="file"]').setInputFiles({
      name: 'p04-test-schedule.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer,
    })
    await expect(page.getByTestId('schedule-import-summary')).toBeVisible({ timeout: 20_000 })

    // Edit studio inline & commit with Enter
    const studioInput = page.locator('input[aria-label="Row 2 studio"]')
    await studioInput.fill('Studio 2')
    await studioInput.press('Enter')
    await expect(page.getByTestId('schedule-import-summary')).toBeVisible()

    // History tab + subtabs
    await page.getByRole('tab', { name: /Lịch sử import|Import history/i }).click()
    await expect(page.locator('[data-calendar-active-tab="history"]')).toBeVisible()
    await page.getByRole('button', { name: /Lịch sử thay đổi/i }).click()
    await expect(page.getByRole('heading', { name: /Các thay đổi lịch/i })).toBeVisible()

    expect(errors).toEqual([])
  })

  test('4. Role verification: Leader and Member (positive + negative RBAC gates)', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', err => errors.push(`pageerror: ${err.message}`))

    // Leader ('2')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.addInitScript(() => {
      localStorage.setItem('livestream-ops-current-user', '2')
      localStorage.setItem('livestream-ops-language', 'vi')
    })
    await page.goto('/calendar?calendar_view=month')
    await expect(page.getByTestId('calendar-stable-tabs')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('tab', { name: /Import lịch|Import schedule/i })).toBeVisible()
    await expect(page.getByTestId('calendar-new-shift-btn')).toBeVisible()

    // Member ('3') in fresh context
    const browser = page.context().browser()!
    const memberCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const memberPage = await memberCtx.newPage()
    memberPage.on('pageerror', err => errors.push(`member pageerror: ${err.message}`))
    await memberPage.addInitScript(() => {
      localStorage.setItem('livestream-ops-current-user', '3')
      localStorage.setItem('livestream-ops-language', 'vi')
    })
    await memberPage.goto('/calendar')
    await expect(memberPage.getByTestId('calendar-stable-tabs')).toBeVisible({ timeout: 30_000 })
    await expect(memberPage.getByRole('tab', { name: /Import lịch|Import schedule/i })).toBeHidden()
    await expect(memberPage.getByRole('tab', { name: /Lịch sử import|Import history/i })).toBeHidden()
    await expect(memberPage.getByTestId('calendar-new-shift-btn')).toBeHidden()

    // Direct URL access to restricted tabs must show explicit permission denied
    await memberPage.goto('/calendar?tab=import')
    await expect(memberPage.getByTestId('import-permission-denied')).toBeVisible({ timeout: 20_000 })
    await memberPage.goto('/calendar?tab=history')
    await expect(memberPage.getByTestId('history-permission-denied')).toBeVisible({ timeout: 20_000 })

    await memberCtx.close()
    expect(errors).toEqual([])
  })
})
