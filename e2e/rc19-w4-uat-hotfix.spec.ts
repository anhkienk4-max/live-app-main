import { expect, test } from '@playwright/test'
import { addDays, format } from 'date-fns'

test('weekly embedded staffing attention remains one line in narrow lanes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('livestream-ops-current-user', '1')
    localStorage.setItem('livestream-ops-language', 'vi')
  })
  // Mock s3 is tomorrow and has a staffing gap. Set the week explicitly.
  await page.goto('/calendar?calendar_view=week&calendar_date=' + format(addDays(new Date(), 1), 'yyyy-MM-dd'))
  await expect(page.getByTestId('calendar-week-grouped')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('calendar-week-lanes').click()
  await expect(page.getByTestId('calendar-week-lanes')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('calendar-week-grouped').click()
  await expect(page.getByTestId('calendar-week-grouped')).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('calendar-week-lanes').click()
  const scroller = page.getByTestId('calendar-week-scroller')
  const card = scroller.getByRole('button', { name: /Beauty flash sale/ })
  await expect(card).toBeVisible()
  const attention = card.locator('span[title][aria-label]').first()
  await expect(attention).toBeVisible()
  await expect(attention).toHaveAttribute('title', /.+/)
  const label = attention.locator('span').last()
  await expect(label).toHaveCSS('white-space', 'nowrap')
  await expect(label).toHaveCSS('text-overflow', 'ellipsis')
  // Constrain only the fixture's outer lane to reproduce a dense overlapping shift.
  await card.evaluate(el => { (el.parentElement as HTMLElement).style.width = '48px' })
  const geometry = await label.evaluate(el => ({
    oneLine: el.scrollHeight <= el.clientHeight + 1,
    width: el.clientWidth,
    labelHeight: el.clientHeight,
  }))
  expect(geometry.oneLine).toBe(true)
  expect(geometry.labelHeight).toBeLessThanOrEqual(20)
  await expect(attention).toHaveAttribute('aria-label', /.+/)
  await card.click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

for (const { actor, id, width } of [
  { actor: 'Admin', id: '1', width: 1440 },
  { actor: 'Leader', id: '2', width: 768 },
  { actor: 'Member', id: '3', width: 390 },
]) {
  test(actor + ' renders empty locked-only payslip at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript(userId => {
      localStorage.setItem('livestream-ops-current-user', userId)
      localStorage.setItem('livestream-ops-language', 'vi')
    }, id)
    await page.route('**/api/workforce/capabilities', route => route.fulfill({ json: {
      ok: true, capabilities: { actual_staffing: true, team_performance: false, own_performance: true, payroll: false },
    } }))
    await page.route('**/api/workforce/my-payslip?*', route => route.fulfill({ json: {
      ok: true, scope: 'own_locked_only', limited_to: 12, compensation_available: true, statements: [],
    } }))
    await page.goto('/payroll?tab=personal')
    await expect(page.getByText('Chưa có phiếu lương được phát hành', { exact: false })).toBeVisible()
    await expect(page.getByText('PAYSLIP_RESPONSE_INVALID', { exact: false })).toHaveCount(0)
    await expect(page.getByText('Khung lương & Đơn giá', { exact: true })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true)
  })
}


test('reference grouped card and brand identities render in real Chromium', async ({ page }, info) => {
  test.skip(process.env.RC19_BRAND_GROUP_FIXTURE !== 'true', 'requires isolated synthetic overlap')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('livestream-ops-current-user', '1')
    localStorage.setItem('livestream-ops-language', 'vi')
  })
  // Block external logo fetches to verify the deterministic initials fallback.
  await page.route('https://api.dicebear.com/**', route => route.abort())
  const date = format(new Date(), 'yyyy-MM-dd')
  await page.goto('/calendar?calendar_view=week&calendar_date=' + date)
  const group = page.getByTestId('week-overlap-' + date + '-group-s1')
  await expect(group).toBeVisible()
  await expect(group).toContainText('09:00 · 2 ca')
  await expect(group).toContainText('Xem chi tiết')
  await expect(group).toHaveAttribute('title', '09:00 – 18:00 · 2 ca')
  await expect(group).toHaveCSS('justify-content', 'center')
  const rect = await group.boundingBox()
  expect(rect?.height).toBeCloseTo(4 * 44, 0)
  await group.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByTestId(/^overflow-shift-item-/)).toHaveCount(2)
  const first = dialog.getByTestId('overflow-shift-item-s1')
  const second = dialog.getByTestId('overflow-shift-item-s2')
  await expect(first).toHaveCSS('border-inline-start-color', 'rgb(37, 99, 235)')
  await expect(second).toHaveCSS('border-inline-start-color', 'rgb(236, 72, 153)')
  await expect(first.getByRole('img', { name: 'TechGear Pro logo' })).toBeVisible()
  await expect(second.getByRole('img', { name: 'Fashion Nova logo' })).toBeVisible()
  await expect(first).toContainText('TechGear Pro')
  await expect(second).toContainText('Fashion Nova')
  await page.screenshot({ path: info.outputPath('reference-grouped-brand-popup.png') })
  await second.getByRole('button', { name: 'Xem chi tiết', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Fashion launch live', exact: true })).toBeVisible()
})
