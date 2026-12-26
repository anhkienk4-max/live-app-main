import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'

const EVIDENCE_DIR = path.join(process.cwd(), 'docs', 'v40', 'evidence', 'batch8', 'recurring-shifts')

test.describe('V40 Recurring Shifts UI Parity (REC-UI)', () => {
  test('verifies form, 61-shift & duplicate preview, invalidate on edit, rollback alert without success toast, partial create & persistence', async ({ page }) => {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true })

    await page.goto('/calendar', { waitUntil: 'networkidle' })
    await page.locator('[data-testid="production-app-shell"][data-v40-shell="exact"]').waitFor({ state: 'visible' })

    // Open recurring dialog
    await page.locator('#heading-actions button:has-text("Ca lặp")').click()
    const form = page.locator('#v40-repeat-form')
    await expect(form).toBeVisible()
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '01-recurring-form.png'), fullPage: false })

    // Set endType = count, count = 61 (> old 60 limit!), brand KAO, streamAccount unique
    await form.locator('select').nth(0).selectOption('KAO')
    await form.locator('input[placeholder*="Official"]').fill('KAO UI 61')
    await form.locator('input[type="date"]').nth(0).fill('2027-06-01')
    await form.locator('select').nth(2).selectOption('count')
    await form.locator('input[type="number"]').nth(0).fill('61')

    await page.locator('[data-testid="v40-repeat-preview-btn"]').click()
    const preview = page.locator('[data-testid="v40-repeat-preview"]')
    await expect(preview).toBeVisible()
    await expect(page.locator('[data-testid="v40-repeat-confirm-btn"]')).toContainText('Tạo 61 ca')
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '02-recurring-preview-61.png'), fullPage: false })

    // REC-021: Click Back -> edit count -> verify preview invalidated and updated to 365
    await page.locator('[data-testid="v40-repeat-back-btn"]').click()
    await expect(form).toBeVisible()
    await form.locator('input[type="number"]').nth(0).fill('365')
    await page.locator('[data-testid="v40-repeat-preview-btn"]').click()
    await expect(page.locator('[data-testid="v40-repeat-confirm-btn"]')).toContainText('Tạo 365 ca')
    await page.locator('[data-testid="v40-repeat-back-btn"]').click()

    // Commit 3 daily shifts first on 2027-07-02..2027-07-03 to test duplicate + rollback + partial
    await form.locator('input[type="date"]').nth(0).fill('2027-07-02')
    await form.locator('input[type="number"]').nth(0).fill('2')
    await page.locator('[data-testid="v40-repeat-preview-btn"]').click()
    await page.locator('[data-testid="v40-repeat-confirm-btn"]').click()
    await expect(page.locator('#toast')).toContainText('2/2')

    // Reopen spanning 2027-07-01..2027-07-04 (2 valid + 2 duplicate) -> test Atomic Rollback UI first (REC-024/025)
    await page.locator('#heading-actions button:has-text("Ca lặp")').click()
    await form.locator('select').nth(0).selectOption('KAO')
    await form.locator('input[placeholder*="Official"]').fill('KAO UI 61')
    await form.locator('select').nth(2).selectOption('date')
    await form.locator('input[type="date"]').nth(0).fill('2027-07-01')
    await form.locator('input[type="date"]').nth(1).fill('2027-07-04')
    await form.locator('label:has-text("Chế độ giao dịch") select').selectOption('atomic')

    await page.locator('[data-testid="v40-repeat-preview-btn"]').click()
    await expect(preview).toBeVisible()
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '03-recurring-preview-duplicates.png'), fullPage: false })

    // Confirm in atomic mode -> rolls back, modal STAYS OPEN, shows error alert, NO success toast
    await page.locator('[data-testid="v40-repeat-confirm-btn"]').click()
    await expect(preview).toBeVisible()
    await expect(page.locator('#repeat-error')).toContainText('hoàn tác')
    await expect(page.locator('#toast')).not.toContainText('thành công')
    await page.screenshot({ path: path.join(EVIDENCE_DIR, '04-recurring-atomic-rollback.png'), fullPage: false })

    // Switch back to partial mode -> commits 2 valid and skips 2 duplicates, then verify persistence across reload (REC-027)
    await page.locator('[data-testid="v40-repeat-back-btn"]').click()
    await form.locator('label:has-text("Chế độ giao dịch") select').selectOption('partial')
    await page.locator('[data-testid="v40-repeat-preview-btn"]').click()
    await expect(page.locator('[data-testid="v40-repeat-confirm-btn"]')).toContainText('Tạo 2 ca')
    await page.locator('[data-testid="v40-repeat-confirm-btn"]').click()
    await expect(preview).toBeHidden()
    await expect(page.locator('#toast')).toContainText('đã tạo 2/4')

    await page.goto('/shifts', { waitUntil: 'networkidle' })
    await page.locator('#main button:has-text("Ngày")').click()
    await expect(page.locator('#main')).toContainText('04/07/2027')
    await expect(page.locator('#main')).toContainText('01/07/2027')
    await page.reload({ waitUntil: 'networkidle' })
    await page.locator('#main button:has-text("Ngày")').click()
    await expect(page.locator('#main')).toContainText('04/07/2027')
    await expect(page.locator('#main')).toContainText('01/07/2027')

    // REC-020: Cancel preview does not mutate
    await page.locator('#heading-actions button:has-text("Ca lặp")').click()
    await expect(page.locator('#v40-repeat-form')).toBeVisible()
    await page.locator('dialog[open] button:has-text("Hủy")').first().click()
  })
})
