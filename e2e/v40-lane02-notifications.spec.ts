import { expect, test } from '@playwright/test'

const viewports = [{ width: 1440, height: 900 }, { width: 768, height: 1024 }, { width: 390, height: 844 }]
const densityValues = [['compact', 'small'], ['standard', 'normal'], ['comfortable', 'large']] as const
const actors = [['1', 'admin'], ['2', 'leader'], ['3', 'member']] as const

for (const [id, role] of actors) {
  for (const language of ['vi', 'en'] as const) {
    test(`P03 ${role} ${language}: inbox controls, empty view and responsive densities`, async ({ page }) => {
      await page.addInitScript(({ id, language }) => {
        localStorage.setItem('livestream-ops-current-user', id)
        localStorage.setItem('livestream-ops-language', language)
      }, { id, language })
      const vi = language === 'vi'
      await page.goto('/notifications')
      const workspace = page.getByTestId('notifications-page')
      await expect(workspace.getByRole('heading', { name: vi ? 'Trung tâm thông báo' : 'Notification center', exact: true })).toBeVisible()
      for (const [density, datasetValue] of densityValues) {
        await page.evaluate(value => localStorage.setItem('ops.ui.density', value), density)
        await page.reload()
        await expect(page.locator('body')).toHaveAttribute('data-density', datasetValue)
        await expect(workspace.getByTestId('notifications-loading-shell')).toHaveCount(0)
        for (const viewport of viewports) {
          await page.setViewportSize(viewport)
          await expect(workspace).toBeVisible()
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), `P03 ${density} ${viewport.width}px`).toBe(true)
        }
      }
      await expect(workspace.getByRole('button', { name: vi ? 'Đánh dấu tất cả đã đọc' : 'Mark all read', exact: true })).toBeDisabled()
      await workspace.getByRole('searchbox').fill('no-result-2026')
      await workspace.getByRole('searchbox').press('Enter')
      await expect(workspace.getByText(vi ? 'Chưa có thông báo nào.' : 'No notifications yet.', { exact: true })).toBeVisible()
      await workspace.getByLabel(vi ? 'Mức độ' : 'Severity').selectOption('warning')
      await workspace.getByLabel(vi ? 'Thời gian' : 'Date range').selectOption('week')
      await workspace.getByRole('button', { name: vi ? 'Xóa bộ lọc' : 'Clear filters', exact: true }).click()
      await expect(workspace.getByRole('searchbox')).toHaveValue('')
      await expect(workspace.getByLabel(vi ? 'Mức độ' : 'Severity')).toHaveValue('')
      await workspace.getByRole('button', { name: vi ? 'Gọn' : 'Compact', exact: true }).click()
      await expect(workspace).toHaveAttribute('data-compact', 'true')
      await workspace.getByRole('button', { name: vi ? 'Bảng' : 'Board', exact: true }).click()
      await expect(workspace.getByRole('button', { name: vi ? 'Bảng' : 'Board', exact: true })).toHaveAttribute('aria-pressed', 'true')
    })
  }
}

test('P03 renders a mock registration notification, opens its detail and refreshes the Header badge after reading', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('livestream-ops-current-user', '3')
    localStorage.setItem('livestream-ops-language', 'vi')
  })
  await page.goto('/calendar')
  await page.getByRole('tab', { name: /Open shifts|Ca đang mở/, exact: true }).click()
  await page.getByRole('button', { name: /Card view|Dạng thẻ/, exact: true }).click()
  await page.getByTestId('open-shift-detail-card-s6').click()
  await page.getByTestId('shift-detail-modal').getByRole('tab', { name: /^(Staffing|Điều phối ca)$/i }).click()
  await page.getByTestId('open-registration-roles-s6').click()
  await page.getByTestId('register-shift-s6-host').click()
  await page.getByTestId('registration-confirm-submit-s6').click()
  await expect(page.getByTestId('register-shift-s6-host')).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    localStorage.setItem('livestream-ops-current-user', '1')
    window.dispatchEvent(new Event('livestream-ops-current-user-change'))
  })
  await page.getByTestId('sidebar-notifications').click()
  const workspace = page.getByTestId('notifications-page')
  const notice = workspace.getByRole('button', { name: /Registration pending/ }).first()
  await expect(notice).toBeVisible()
  await notice.click()
  await expect(workspace.getByRole('heading', { name: 'Registration pending', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Notifications · 1 unread/ })).toBeVisible()
  await workspace.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click()
  await expect(workspace.getByRole('status')).toContainText('Đã đánh dấu thông báo là đã đọc.')
  await expect(page.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible()
})
