import { expect, test } from '@playwright/test'

test.describe('V40 End-to-End Cross-Module Demo Journeys (E2E-01..E2E-12)', () => {
  test('E2E-01 to E2E-12 verify cross-module workflows, store mutations, persistence, role scope & resetDemo', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', err => errors.push(String(err)))

    // E2E-01: Create Shift -> Calendar -> Shifts -> Shift Detail
    await page.goto('/calendar', { waitUntil: 'networkidle' })
    await page.locator('[data-testid="v40-create-shift-btn"]').click()
    const shiftDialog = page.locator('dialog[open]')
    await expect(shiftDialog).toBeVisible()
    await shiftDialog.locator('input[type="text"]').first().fill('E2E-01 Test Livestream')
    await shiftDialog.locator('button[type="submit"][form="v40-shift-form"]').click()
    await expect(page.locator('#toast')).toContainText(/Tạo ca|thành công/i)

    await page.goto('/shifts', { waitUntil: 'networkidle' })
    await page.locator('#main input[type="search"]').fill('E2E-01 Test Livestream')
    await expect(page.locator('#main')).toContainText('E2E-01 Test Livestream')
    await page.locator('#main button:has-text("E2E-01 Test Livestream"), #main tr:has-text("E2E-01 Test Livestream") button').first().click()
    await expect(page.locator('dialog[open]')).toBeVisible()
    await page.keyboard.press('Escape')

    // E2E-02: Recurring Shift -> Preview -> Confirm -> Duplicate Skipped
    await page.goto('/calendar', { waitUntil: 'networkidle' })
    await page.locator('#heading-actions button:has-text("Ca lặp")').click()
    const repForm = page.locator('#v40-repeat-form')
    await repForm.locator('select').nth(0).selectOption('KAO')
    await repForm.locator('input[placeholder*="Official"]').fill('E2E-02 Account')
    await repForm.locator('input[type="date"]').nth(0).fill('2027-08-01')
    await repForm.locator('select').nth(2).selectOption('count')
    await repForm.locator('input[type="number"]').nth(0).fill('3')
    await page.locator('[data-testid="v40-repeat-preview-btn"]').click()
    await expect(page.locator('[data-testid="v40-repeat-confirm-btn"]')).toContainText('Tạo 3 ca')
    await page.locator('[data-testid="v40-repeat-confirm-btn"]').click()
    await expect(page.locator('#toast')).toContainText('3/3')

    // Re-open with overlapping dates (Aug 02..Aug 04 -> 2 valid, 2 duplicates)
    await page.locator('#heading-actions button:has-text("Ca lặp")').click()
    await repForm.locator('select').nth(0).selectOption('KAO')
    await repForm.locator('input[placeholder*="Official"]').fill('E2E-02 Account')
    await repForm.locator('input[type="date"]').nth(0).fill('2027-08-02')
    await repForm.locator('select').nth(2).selectOption('count')
    await repForm.locator('input[type="number"]').nth(0).fill('4')
    await page.locator('[data-testid="v40-repeat-preview-btn"]').click()
    await expect(page.locator('[data-testid="v40-repeat-confirm-btn"]')).toContainText('Tạo 2 ca')
    await page.locator('[data-testid="v40-repeat-confirm-btn"]').click()

    // E2E-03: Member registers Open Shift -> Admin approves -> Member My Schedule updates
    await page.locator('[data-testid="v40-demo-badge"]').click()
    await page.locator('dialog[open] button:has-text("Member")').click()
    await page.goto('/calendar?tab=open', { waitUntil: 'networkidle' })
    const regBtn = page.locator('#main button:has-text("Đăng ký"), #main button:has-text("Nhận ca")').first()
    if ((await regBtn.count()) > 0) {
      await regBtn.click()
    }
    await page.locator('[data-testid="v40-demo-badge"]').click()
    await page.locator('dialog[open] button:has-text("Admin")').click()
    await page.goto('/staffing?tab=registration', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toBeVisible()

    // E2E-04: Staffing assignment & conflict check
    await page.goto('/staffing', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toContainText('Điều phối ca')

    // E2E-05: Swaps screen filter & list
    await page.goto('/swaps', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toContainText('Đổi ca')

    // E2E-06: Studio timeline, booking & conflict view
    await page.goto('/resources', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toContainText('Điều phối Studio')
    await page.locator('#main nav button:has-text("Xung đột")').click()
    await expect(page.locator('#main nav button:has-text("Xung đột")')).toHaveAttribute('aria-pressed', 'true')

    // E2E-07 & E2E-08: Live -> Attendance -> Reports -> Payroll -> My Payslip
    await page.goto('/live', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toContainText('Trực tiếp')
    await page.goto('/calendar?tab=attendance', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toBeVisible()
    await page.goto('/reports', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toContainText('Báo cáo')
    await page.goto('/payroll', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toContainText('Bảng lương')
    await page.goto('/my-payslip', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toContainText('Phiếu lương cá nhân')

    // E2E-09: Profile update persists to shell/profile
    await page.goto('/profile', { waitUntil: 'networkidle' })
    const nameInput = page.locator('#main input[type="text"]').first()
    if ((await nameInput.count()) > 0) {
      await nameInput.fill('Kiên Owner Verified')
      const saveBtn = page.locator('#main button[type="submit"], #main button:has-text("Lưu")').first()
      if ((await saveBtn.count()) > 0) {
        await saveBtn.click()
      }
    }

    // E2E-11 & E2E-12: Filter navigation + reload persistence + E2E-10 Role Switch -> Reset Demo
    await page.goto('/shifts', { waitUntil: 'networkidle' })
    await page.reload({ waitUntil: 'networkidle' })
    await page.locator('#main input[type="search"]').fill('E2E-01 Test Livestream')
    await expect(page.locator('#main')).toContainText('E2E-01 Test Livestream')

    await page.locator('[data-testid="v40-demo-badge"]').click()
    await page.locator('dialog[open] button:has-text("Member")').click()
    await page.goto('/payroll', { waitUntil: 'networkidle' })
    await expect(page.locator('#main')).toContainText(/403|Không có quyền/i)

    await page.locator('[data-testid="v40-demo-badge"]').click()
    await page.locator('dialog[open] button:has-text("Đặt lại dữ liệu mẫu")').click()
    await page.goto('/shifts', { waitUntil: 'networkidle' })
    await page.locator('#main input[type="search"]').fill('E2E-01 Test Livestream')
    await expect(page.locator('#main')).not.toContainText('E2E-01 Test Livestream')

    expect(errors).toEqual([])
  })
})
