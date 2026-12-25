import { expect, test } from '@playwright/test'
import { format } from 'date-fns'

// Responsive visual behavior only. Uses local seeded mock shifts, no Production API
// and no credentials. Authenticated Production Calendar UAT is separate.
for (const width of [375, 390, 430, 768, 1440]) {
  test('V40 responsive Month and Week surfaces render cleanly without overflow at ' + width + 'px', async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript(() => {
      localStorage.setItem('livestream-ops-current-user', '1')
      localStorage.setItem('livestream-ops-language', 'vi')
    })
    await page.goto('/calendar?calendar_view=month&calendar_date=' + format(new Date(), 'yyyy-MM-dd'))

    if (width >= 768) {
      const fullMonth = page.getByTestId('calendar-full-month-view')
      await expect(fullMonth).toBeVisible({ timeout: 30_000 })
      await expect(page.getByTestId('calendar-mobile-month-summary')).toBeHidden()
      const dayCells = fullMonth.getByTestId(/^calendar-day-\d{4}-\d{2}-\d{2}$/)
      expect(await dayCells.count()).toBeGreaterThanOrEqual(28)

      const monthEvent = page.locator('[data-testid^="calendar-event-"]:visible').first()
      await expect(monthEvent).toBeVisible({ timeout: 30_000 })
      await expect(monthEvent).toHaveAttribute('title', /.+/)
      expect(await monthEvent.evaluate(element => Boolean(element.closest('[data-testid^="calendar-day-"]')))).toBe(true)

      const fields = await monthEvent.locator('[data-calendar-field]').evaluateAll(elements =>
        elements.map(element => ({
          field: element.getAttribute('data-calendar-field'),
          text: element.textContent?.trim() || '',
        })),
      )
      for (const field of ['time', 'brand', 'platform', 'status']) {
        expect(fields.find(item => item.field === field)?.text, `${field} should be populated`).toBeTruthy()
      }

      const monthCards = await fullMonth.locator('[data-testid^="calendar-event-"]:visible').count()
      expect(monthCards).toBeGreaterThan(0)
      await page.screenshot({ path: info.outputPath('calendar-' + width + '.png'), caret: 'initial' })

      await monthEvent.click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toBeHidden()

      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)

      await page.getByRole('button', { name: 'Tuần', exact: true }).click()
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
      const scroller = page.getByTestId('calendar-week-scroller')
      await expect(scroller).toBeVisible()
      const dims = await scroller.evaluate(el => ({
        viewportWidth: el.clientWidth,
        contentWidth: el.scrollWidth,
      }))
      expect(dims.contentWidth).toBeGreaterThan(0)
      expect(dims.contentWidth).toBeLessThanOrEqual(dims.viewportWidth + 1)
    } else {
      const mobileSummary = page.getByTestId('calendar-mobile-month-summary')
      await expect(mobileSummary).toBeVisible({ timeout: 30_000 })
      await expect(page.getByTestId('calendar-full-month-view')).toBeHidden()
      const mobileDays = mobileSummary.getByTestId(/^calendar-mobile-day-\d{4}-\d{2}-\d{2}$/)
      expect(await mobileDays.count()).toBeGreaterThanOrEqual(28)

      const firstBusyDay = mobileDays.filter({ hasNotText: '0 ca' }).first()
      await expect(firstBusyDay).toBeVisible({ timeout: 30_000 })
      await page.screenshot({ path: info.outputPath('calendar-' + width + '.png'), caret: 'initial' })

      const lastDay = mobileDays.last()
      const bottomNav = page.getByTestId('production-bottom-nav')
      await lastDay.scrollIntoViewIfNeeded()
      await page.evaluate(() => {
        const main = document.querySelector('[data-testid="production-main-content"]')
        if (main) main.scrollTop = main.scrollHeight
        window.scrollTo(0, document.documentElement.scrollHeight)
      })
      if ((await bottomNav.count()) > 0) {
        await expect
          .poll(async () => {
            const [dayBounds, navBounds] = await Promise.all([lastDay.boundingBox(), bottomNav.boundingBox()])
            return !!dayBounds && !!navBounds && dayBounds.y >= 0 && dayBounds.y + dayBounds.height <= navBounds.y + 1
          })
          .toBe(true)
      }

      await firstBusyDay.scrollIntoViewIfNeeded()
      await firstBusyDay.click()
      await expect(page.getByTestId('day-sessions-dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('day-sessions-dialog')).toBeHidden()

      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)

      await page.getByRole('button', { name: 'Tuần', exact: true }).click()
      await expect(page.getByTestId('calendar-mobile-week-view')).toBeVisible()
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
    }
  })
}
