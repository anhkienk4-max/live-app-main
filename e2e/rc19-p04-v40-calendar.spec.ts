import { expect, test } from '@playwright/test'

for (const width of [390, 768, 1440]) {
  test(`Calendar V40 navigation and controls at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript(() => {
      localStorage.setItem('livestream-ops-current-user', '1')
      localStorage.setItem('livestream-ops-language', 'vi')
    })
    await page.goto('/calendar?calendar_view=month')
    const month = page.getByTestId('calendar-full-month-view')
    await expect(month).toBeVisible()
    await month.getByTestId(/^calendar-event-/).first().click()
    await expect(page.getByTestId('shift-preview-drawer')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('shift-preview-drawer')).toBeHidden()
    await month.getByTestId(/^calendar-day-open-/).first().click()
    await expect(page.getByTestId('calendar-day-sessions')).toBeVisible()
    await page.keyboard.press('Escape')

    for (const view of ['week', 'day', 'list', 'table', 'cards']) {
      const button = page.getByTestId(`calendar-view-${view}-btn`)
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('[data-route-readiness="ready"]').first()).toBeVisible()
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    }

    await page.getByTestId('calendar-filter-toggle').click()
    const drawer = page.getByTestId('calendar-filter-drawer')
    await drawer.getByTestId('calendar-status-filter').click()
    await drawer.getByRole('checkbox', { name: /Đã lên lịch|Đã lập lịch|Đã đặt/i }).first().check()
    expect(new URL(page.url()).searchParams.has('calendar_filters')).toBe(false)
    await drawer.getByTestId('calendar-filter-apply').click()
    await expect(drawer).toBeHidden()
    await expect.poll(() => JSON.parse(new URL(page.url()).searchParams.get('calendar_filters') ?? '{}').statuses).toEqual(['scheduled'])

    await page.getByTestId('calendar-tab-calendar').focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByTestId('calendar-tab-open')).toHaveAttribute('aria-selected', 'true')
    await page.goBack()
    await expect(page.getByTestId('calendar-view-cards-btn')).toBeVisible()
  })
}

test('Member direct import link terminates and leaves calendar navigation available', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('livestream-ops-current-user', '3')
    localStorage.setItem('livestream-ops-language', 'vi')
  })
  await page.goto('/calendar?tab=import')
  await expect(page.getByTestId('calendar-stable-tabs')).toBeVisible()
  await expect(page.getByText('Quyền hiện tại không cho phép thao tác này.')).toBeVisible()
  await expect(page.getByTestId('calendar-tab-import')).toHaveCount(0)
  await expect(page.getByTestId('calendar-tab-history')).toHaveCount(0)
  await page.getByTestId('calendar-tab-mine').click()
  await expect(page.getByTestId('calendar-tab-mine')).toHaveAttribute('aria-selected', 'true')
})

test('An unknown calendar tab settles on the authorized default', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('livestream-ops-current-user', '1'))
  await page.goto('/calendar?tab=unknown')
  await expect(page.getByTestId('calendar-tab-calendar')).toBeVisible()
  await expect(page.getByTestId('calendar-tab-calendar')).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => new URL(page.url()).searchParams.get('tab')).toBe('calendar')
})
