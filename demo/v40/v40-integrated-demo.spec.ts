import { test, expect, type Page } from '@playwright/test'
const nav = async (p: Page, path: string) => {
  const link = p.locator('a[href="' + path + '"]:visible').first()
  if (!(await link.isVisible())) await p.locator('button.mobile-menu:visible').first().click()
  await link.click()
  await expect(p).toHaveURL((url) => url.pathname === path)
}
const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const avatar = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
for (const width of [1440, 768, 390]) {
  test('V40 complete flow ' + width, async ({ page: p }, testInfo) => {
    p.setDefaultTimeout(12000)
    const errors: string[] = []
    p.on('pageerror', (error) => errors.push(error.message))
    await p.setViewportSize({ width, height: width === 390 ? 844 : 1024 })
    const save = async (name: string) => {
      await expect(p.getByTestId('shift-detail-modal')).toHaveCount(0)
      await expect
        .poll(() => p.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width)
      await p.screenshot({ path: testInfo.outputPath(name + '.png'), animations: 'disabled' })
    }
    await p.goto('/')
    const home = p.getByTestId('production-main-content')
    await expect(home).toContainText('2/2 ca đã có phòng')
    await expect(p.locator('.sd8-tl-event')).toHaveCount(2)
    await save('home')
    await p.locator('.sd8-tl-event').first().click()
    const d = p.getByTestId('v40-shift-detail')
    await expect(d).toBeVisible()
    await save('shift')
    for (let i = 0; i < 6; i++) {
      await d.getByRole('tab').nth(i).click()
      await expect(d.getByRole('tab').nth(i)).toHaveAttribute('aria-selected', 'true')
    }
    const download = p.waitForEvent('download')
    await d.getByText('Xuất Excel ca này').click()
    expect((await download).suggestedFilename()).toMatch(/xlsx$/)
    await d.getByText('Sửa', { exact: true }).click()
    await d.locator('[name=title]').fill('V40 · Lịch đồng bộ')
    await d.locator('[name=studio]').fill('Studio C')
    await d.getByText('Lưu', { exact: true }).click()
    await expect(d.locator('h2')).toHaveText('V40 · Lịch đồng bộ')
    await expect(d.getByText('Đóng', { exact: true })).toBeEnabled()
    await p.keyboard.press('Escape')
    await expect(d).toBeHidden()
    await home.getByRole('button', { name: 'Danh sách', exact: true }).first().click()
    await p.locator('.oc-table tr').filter({ hasText: 'Studio C' }).locator('.x-name').first().click()
    await expect(d.locator('h2')).toHaveText('V40 · Lịch đồng bộ')
    await d.getByRole('tab').nth(4).click()
    await d.locator('textarea').fill('Kiểm tra ghi chú trong phiên')
    await d.getByText('Thêm ghi chú').click()
    await expect(d.locator('article')).toContainText('Kiểm tra ghi chú')
    await expect(d.getByText('Đóng', { exact: true })).toBeEnabled()
    await p.keyboard.press('Escape')
    await nav(p, '/resources')
    const studio = p.getByTestId('studio-coordinator-workspace')
    await expect(studio).toContainText(/Ca theo lịch\s*2/)
    await save('studio')
    for (const tab of [
      'schedule',
      'bulk',
      'conflicts',
      'optimize',
      'booking',
      'analytics',
      'history',
      'catalog',
      'overview',
    ]) {
      await p.getByTestId('studio-tab-' + tab).click()
      await expect(p.getByTestId('studio-tab-' + tab)).toHaveAttribute('aria-current', 'page')
      if (tab === 'bulk') await expect(studio).toContainText('V40 · Lịch đồng bộ')
    }
    await nav(p, '/profile')
    const tabs = p.getByTestId('profile-tabs-nav').locator('button')
    await expect(tabs).toHaveCount(8)
    await save('profile')
    for (const [i, key] of [
      'overview',
      'personal',
      'jobs',
      'hours',
      'ability',
      'performance',
      'permissions',
      'preferences',
    ].entries()) {
      await tabs.nth(i).click()
      await expect(p.getByTestId('profile-tab-' + key)).toBeVisible()
    }
    await tabs.nth(1).click()
    await p.locator('#profile-full-name').fill('V40 Demo Admin')
    await p
      .locator('input[type=file]')
      .first()
      .setInputFiles({ name: 'demo.png', mimeType: 'image/png', buffer: avatar })
    await p.locator('#profile-form button[type=submit]').click()
    await expect(p.getByTestId('profile-dirty-status')).toContainText('Đã lưu')
    await nav(p, '/notifications')
    await p.getByTestId('task-tab-mail').click()
    const inbox = p.getByTestId('notifications-page')
    const badge = p.getByTestId('notification-unread-count')
    await expect(badge).toHaveText('3')
    await expect(inbox.locator('button[data-unread]')).toHaveCount(3)
    await save('inbox')
    await inbox.getByRole('searchbox').fill('không tìm thấy zzz')
    await inbox.getByRole('searchbox').press('Enter')
    await expect(inbox.locator('button[data-unread]')).toHaveCount(0)
    await inbox.getByRole('searchbox').fill('Beauty flash sale')
    await inbox.getByRole('searchbox').press('Enter')
    await inbox.locator('button[data-unread]').filter({ hasText: 'Beauty flash sale' }).last().click()
    await inbox.locator('article button').first().click()
    await expect(badge).toHaveText('2')
    await inbox.getByRole('button', { name: 'Đánh dấu tất cả đã đọc' }).click()
    await expect(badge).toHaveCount(0)
    await nav(p, '/profile')
    await expect(p.getByTestId('profile-hero')).toContainText('V40 Demo Admin')
    await expect(p.getByTestId('profile-hero').locator('img')).toBeVisible()
    await nav(p, '/swaps')
    await expect(p.locator('tr[data-swap-id]')).toHaveCount(1)
    await save('swaps')
    for (const name of ['Kanban', 'Thống kê', 'Cảnh báo', 'Danh sách']) await btn(p, name).first().click()
    await p.locator('tr[data-swap-id] button').first().click()
    await expect(p.getByRole('dialog')).toBeVisible()
    await p.keyboard.press('Escape')
    await btn(p, 'Tìm kiếm toàn app').first().click()
    await p.getByTestId('global-search-input').fill('Lịch đồng bộ')
    await p
      .getByTestId('global-search-dialog')
      .getByText('V40 · Lịch đồng bộ', { exact: true })
      .first()
      .click()
    await expect(d.locator('h2')).toHaveText('V40 · Lịch đồng bộ')
    expect(errors).toEqual([])
  })
}
test('Studio assignment updates shift, room and history', async ({ page: p }) => {
  p.setDefaultTimeout(12000)
  await p.goto('/resources?tab=bulk')
  await p.getByLabel('Chọn phòng cho ca s1').selectOption('Studio C')
  await p.getByTestId('studio-commit-batch-btn').click()
  const d = p.getByRole('dialog')
  await d.getByLabel('Lý do thay đổi').fill('Điều phối ca sáng')
  await d.getByLabel('Xác nhận thông báo và lưu lịch chính thức').check()
  await d.getByRole('button', { name: 'Áp dụng lô' }).click()
  await expect(d).toBeHidden()
  await expect(p.getByLabel('Chọn phòng cho ca s1')).toHaveValue('Studio C')
  await p.getByTestId('studio-tab-history').click()
  await expect(p.getByTestId('studio-coordinator-workspace')).toContainText('Điều phối ca sáng')
  await nav(p, '/calendar')
  await expect(p.getByRole('button', { name: /TechGear morning live/ })).toContainText('Studio C')
  await nav(p, '/')
  await p
    .getByTestId('production-main-content')
    .getByRole('button', { name: 'Danh sách', exact: true })
    .first()
    .click()
  const row = p.locator('.oc-table tr').filter({ hasText: 'TechGear Pro' }).first()
  await expect(row).toContainText('Studio C')
  await row.locator('.x-name').click()
  await expect(p.getByTestId('v40-shift-detail').locator('h2')).toHaveText('TechGear morning live')
})
test('Studio booking create and edit', async ({ page: p }) => {
  p.setDefaultTimeout(12000)
  await p.goto('/resources?tab=booking')
  await btn(p, '+ Đặt phòng').click()
  const d = p.getByRole('dialog')
  await d.getByLabel('Tài nguyên').selectOption('C')
  await d.locator('input[name=title]').fill('V40 Review')
  await p.getByTestId('studio-save-booking-btn').click()
  await expect(d).toBeHidden()
  await p.locator('[data-testid^=studio-edit-booking-]').first().click()
  await d.locator('input[name=title]').fill('V40 Review cập nhật')
  await p.getByTestId('studio-save-booking-btn').click()
  await expect(d).toBeHidden()
  await expect(p.getByTestId('studio-coordinator-workspace')).toContainText('V40 Review cập nhật')
})

test('Member submits, Leader approves, Member opens the correct shift from the inbox', async ({
  page: p,
}) => {
  p.setDefaultTimeout(12000)
  await p.addInitScript(() => localStorage.setItem('livestream-ops-current-user', '3'))
  await p.goto('/calendar?tab=open')
  await p.getByRole('button', { name: /Beauty evening deal/ }).click()
  const d = p.getByTestId('v40-shift-detail')
  await expect(d.getByText('Sửa', { exact: true })).toHaveCount(0)
  await d.getByRole('tab').nth(1).click()
  await d.getByText('Đăng ký host', { exact: true }).click()
  await expect(d).toContainText('pending')
  await expect(d.getByText('Đóng', { exact: true })).toBeEnabled()
  await p.keyboard.press('Escape')
  await p.getByLabel('Vai trò demo').selectOption('2')
  await expect(p.getByLabel('Vai trò demo')).toHaveValue('2')
  await nav(p, '/notifications')
  await p.getByTestId('task-tab-mail').click()
  const inbox = p.getByTestId('notifications-page')
  await inbox.locator('button[data-unread]').filter({ hasText: 'Registration pending' }).click()
  await inbox.locator('article button').last().click()
  await expect(d.locator('h2')).toHaveText('Beauty evening deal')
  await d.getByRole('tab').nth(1).click()
  await d.getByText('Duyệt', { exact: true }).click()
  await expect(d).toContainText('approved')
  await expect(d.getByText('Đóng', { exact: true })).toBeEnabled()
  await p.keyboard.press('Escape')
  await p.getByLabel('Vai trò demo').selectOption('3')
  await expect(p.getByLabel('Vai trò demo')).toHaveValue('3')
  await nav(p, '/notifications')
  await p.getByTestId('task-tab-mail').click()
  await inbox.locator('button[data-unread]').filter({ hasText: 'Registration approved' }).click()
  await inbox.locator('article button').last().click()
  await expect(d.locator('h2')).toHaveText('Beauty evening deal')
})
test('notification → swap detail → recipient accepts → Admin approves', async ({ page: p }) => {
  p.setDefaultTimeout(12000)
  await p.addInitScript(() => localStorage.setItem('livestream-ops-current-user', '3'))
  await p.goto('/swaps')
  await p.getByTestId('create-swap-btn').click()
  const form = p.getByRole('dialog')
  await form
    .getByRole('group', { name: 'Chọn ca được phân công' })
    .getByRole('button', { name: /Beauty flash sale/ })
    .click()
  await form.getByRole('button', { name: /Michael Chen/ }).click()
  await form.getByLabel('Lý do').fill('Cần người thay ca vào cuối tuần')
  await form.getByRole('button', { name: 'Gửi yêu cầu' }).click()
  await expect(form).toBeHidden()
  await p.getByLabel('Vai trò demo').selectOption('4')
  await expect(p.getByLabel('Vai trò demo')).toHaveValue('4')
  await nav(p, '/notifications')
  await p.getByTestId('task-tab-mail').click()
  await p.locator('button[data-unread]').filter({ hasText: 'Swap request' }).first().click()
  await p.locator('article button').last().click()
  const d = p.getByRole('dialog')
  await expect(d).toContainText('Beauty flash sale')
  await d.getByRole('button', { name: /Đồng ý|Chấp nhận|Nhận ca/ }).click()
  await expect(d).toContainText('Chờ duyệt')
  await d.getByRole('button', { name: 'Đóng', exact: true }).click()
  await expect(d).toBeHidden()
  await p.getByLabel('Vai trò demo').selectOption('1')
  await expect(p.getByLabel('Vai trò demo')).toHaveValue('1')
  await p.getByTestId('action-approve').first().click()
  await expect(p.locator('tr[data-swap-id]').filter({ hasText: /Hoàn thành|Hoàn tất/ })).toHaveCount(1)
  await p.getByLabel('Vai trò demo').selectOption('3')
  await expect(p.getByLabel('Vai trò demo')).toHaveValue('3')
  await nav(p, '/notifications')
  await p.getByTestId('task-tab-mail').click()
  await expect(p.locator('button[data-unread]').filter({ hasText: 'Swap approved' })).toHaveCount(1)
})
for (const [actor, role] of [
  ['1', 'Admin'],
  ['2', 'Leader'],
  ['3', 'Member'],
]) {
  test(role + ' responsive, language and density', async ({ page: p }) => {
    test.setTimeout(120000)
    p.setDefaultTimeout(12000)
    await p.addInitScript((id) => localStorage.setItem('livestream-ops-current-user', id), actor)
    for (const [path, selector] of [
      ['/', '[data-route-readiness="ready"]'],
      ['/profile', '[data-testid=profile-tabs-nav]'],
      ['/notifications', '[data-testid=notifications-page]'],
      [
        '/resources',
        actor === '3'
          ? '[data-testid=studio-restricted-banner]'
          : '[data-testid=studio-coordinator-workspace]',
      ],
      ['/swaps', '.swap-v40'],
    ]) {
      await p.goto(path)
      await expect(p.locator(selector).first()).toBeVisible()
      for (const lang of ['vi', 'en']) {
        await p.setViewportSize({ width: 1440, height: 950 })
        const langButton = p.getByTestId('language-toggle')
        if (!(await langButton.innerText()).startsWith(lang.toUpperCase())) await langButton.click()
        await expect(langButton).toHaveText(lang === 'vi' ? 'VI / EN' : 'EN / VI')
        for (const density of ['standard', 'compact', 'comfortable']) {
          await p.setViewportSize({ width: 1440, height: 950 })
          await p.getByTestId('density-switcher').selectOption(density)
          await expect(p.getByTestId('production-app-shell')).toHaveAttribute('data-density', density)
          for (const width of [1440, 768, 390]) {
            await p.setViewportSize({ width, height: 900 })
            await expect(p.locator(selector).first()).toBeVisible()
            expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
          }
        }
      }
    }
  })
}
test('create, update room, lock, reopen, copy, remove and confirm absence', async ({ page: p }) => {
  p.setDefaultTimeout(12000)
  await p.goto('/calendar')
  const future = (days: number) =>
    new Date(Date.now() + days * 86400000 + 7 * 3600000).toISOString().slice(0, 10)
  await btn(p, 'Tạo ca').click()
  const d = p.getByTestId('v40-shift-detail')
  await d.locator('input[name=title]').fill('V40 Test')
  await d.locator('input[name=date]').fill(future(20))
  await d.locator('input[name=studio]').fill('Studio A')
  await d.getByText('Lưu', { exact: true }).click()
  await expect(d).toBeHidden()
  await p.getByRole('button', { name: /V40 Test/ }).click()
  await d.getByText('Khóa đăng ký', { exact: true }).click()
  await d.getByText('Mở đăng ký', { exact: true }).click()
  await expect(d.getByText('Khóa đăng ký', { exact: true })).toBeEnabled()
  await d.getByText('Sao chép ca').click()
  await d.locator('input[name=title]').fill('V40 Copy')
  await d.locator('input[name=date]').fill(future(21))
  await d.getByText('Lưu', { exact: true }).click()
  await expect(d).toBeHidden()
  await p.getByRole('button', { name: /V40 Copy/ }).click()
  await d.getByText('Xóa', { exact: true }).click()
  await d.locator('[name=reason]').fill('Đã xong kiểm tra')
  await d.getByRole('button', { name: 'Xác nhận xóa', exact: true }).click()
  await expect(d).toBeHidden()
  await expect(p.getByRole('button', { name: /V40 Copy/ })).toHaveCount(0)
  await expect(p.getByRole('button', { name: /V40 Test/ })).toBeVisible()
})

test('Admin sidebar keeps all 30 destinations, menu groups, and the V40 shell', async ({ page: p }, info) => {
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.setViewportSize({ width: 1440, height: 1000 })
  await p.goto('/')
  const rail = p.getByTestId('production-sidebar')
  const items = rail.locator('a.nav-item')
  await expect(items).toHaveCount(30)
  const links = await items.evaluateAll((els) => els.map((e) => e.getAttribute('href')!))
  expect(new Set(links).size).toBe(30)
  const report = []
  for (const href of links) {
    await rail.locator('a.nav-item[href="' + href + '"]').click()
    if (href === '/settings') await expect(p).toHaveURL(/profile\?tab=preferences/)
    else await expect(p).toHaveURL((url) => url.pathname + url.search === href)
    await expect(rail).toBeVisible()
    await expect(p.getByTestId('shift-detail-modal')).toHaveCount(0)
    const outside = await p.getByText('Ngoài phạm vi nghiệm thu đợt này').isVisible()
    if (['/', '/profile', '/notifications', '/resources', '/swaps', '/calendar'].includes(href))
      expect(outside).toBe(false)
    report.push({ href, outside })
  }
  await info.attach('sidebar.json', { body: JSON.stringify(report), contentType: 'application/json' })
  expect(errors).toEqual([])
})

test('V40 shift checklist, handover, incident register and follow-up actions', async ({ page: p }) => {
  await p.goto('/')
  await p.locator('.sd8-tl-event').first().click()
  const d = p.getByTestId('v40-shift-detail')
  const op = d.locator('dialog[open]')
  for (const key of ['before', 'handover', 'issue']) {
    await d.locator('[data-op=' + key + ']').click()
    await expect(op).toBeVisible()
    if (key === 'before') await op.locator('textarea').fill('Kiểm tra âm thanh')
    if (key === 'handover') {
      await op.locator('input[type=text]').first().fill('Vận hành')
      await op.locator('textarea').fill('Đã giao micro')
    }
    if (key === 'issue') await op.locator('input[type=text]').first().fill('Mất tiếng tại bàn trộn')
    await op.locator('form button.primary').click()
    await expect(op).toContainText(
      key === 'before' ? 'Kiểm tra âm thanh' : key === 'issue' ? 'Mất tiếng tại bàn trộn' : 'Đã giao micro',
    )
    await p.keyboard.press('Escape')
    await expect(op).toHaveCount(0)
    await expect(d).toBeVisible()
  }
  await d.locator('[data-op=issues]').click()
  await expect(op).toContainText('Mất tiếng tại bàn trộn')
  await op.getByText('Về ca').click()
  await d.locator('[data-op=after]').click()
  await op.getByText('Mở', { exact: true }).nth(1).click()
  await expect(d.getByRole('tab').nth(3)).toHaveAttribute('aria-selected', 'true')
})

test('V40 task progress, archive, restore and quiet hours keep inbox state independent', async ({
  page: p,
}) => {
  await p.goto('/notifications')
  const mail = p.getByTestId('task-tab-mail')
  await expect(mail).toContainText('3')
  await btn(p, 'Ghim').first().click()
  await expect(btn(p, 'Bỏ ghim')).toHaveCount(1)
  await btn(p, 'Nhận').first().click()
  await p.getByTestId('task-tab-doing').click()
  await expect(p.locator('.x-task-title')).toHaveCount(1)
  await p.locator('.x-task input[type=checkbox]').first().check()
  await btn(p, 'Lưu trữ').click()
  await p.getByTestId('task-tab-archive').click()
  await p.locator('.x-task input[type=checkbox]').first().check()
  await btn(p, 'Khôi phục').click()
  await expect(p.getByTestId('task-tab-archive')).toContainText('0')
  await btn(p, 'Cách nhận tin').click()
  const dialog = p.locator('dialog[open]')
  await dialog.locator('[name=enabled]').check()
  await dialog.getByText('Lưu', { exact: true }).click()
  await btn(p, 'Cách nhận tin').click()
  await expect(dialog.locator('[name=enabled]')).toBeChecked()
  await p.keyboard.press('Escape')
  await expect(mail).toContainText('3')
})

test('V40 customize, keyboard navigation, Studio deep link and swap type filter', async ({ page: p }) => {
  await p.goto('/')
  await btn(p, 'Tùy chỉnh').click()
  const order = p.getByTestId('v40-customize-modal').locator('select').first()
  await order.selectOption({ value: '2' })
  await btn(p, 'Lưu bố cục').click()
  await p.reload()
  await btn(p, 'Tùy chỉnh').click()
  await expect(order).toHaveValue('2')
  await btn(p, 'Mặc định').click()
  await p.keyboard.press('Escape')
  await nav(p, '/resources')
  await p.locator('.sv40-bar').first().click()
  const name = await p.locator('.sv40-dialog h2').innerText()
  await p.getByRole('link', { name: 'Chi tiết ca', exact: true }).click()
  await expect(p.getByTestId('v40-shift-detail').locator('h2').first()).toHaveText(name)
  await p.keyboard.press('Escape')
  await nav(p, '/swaps')
  await expect(p.locator('tr[data-swap-id]')).toHaveCount(1)
  await p.getByLabel('Hình thức', { exact: true }).selectOption('exchange')
  await expect(p.locator('tr[data-swap-id]')).toHaveCount(0)
  await expect(btn(p, 'Xuất Excel')).toBeDisabled()
  await btn(p, 'Đặt lại').click()
  await expect(p.locator('tr[data-swap-id]')).toHaveCount(1)
  await btn(p, 'Thẻ').click()
  await expect(p.locator('.swap-cards article')).toHaveCount(1)
})

test('KPI list opens the selected session and Studio room picker stages a draft', async ({ page: p }) => {
  await p.goto('/')
  await p.getByTestId('v40-kpi-grid').locator('button').first().click()
  const list = p.getByTestId('v40-drilldown-modal')
  await expect(list.locator('article')).toHaveCount(2)
  await list.getByText('Xử lý', { exact: true }).first().click()
  await expect(p.getByTestId('v40-shift-detail')).toBeVisible()
  await p.keyboard.press('Escape')
  await nav(p, '/resources')
  await p.locator('.sv40-bar').first().click()
  await btn(p, 'Gán / đổi phòng').click()
  const d = p.getByRole('dialog')
  await d.getByRole('combobox').selectOption('Studio C')
  await btn(p, 'Đưa vào bản nháp').click()
  await expect(d).toBeHidden()
  await p.getByTestId('studio-tab-bulk').click()
  await expect(p.getByLabel('Chọn phòng cho ca s1')).toHaveValue('Studio C')
})

test('Dashboard applies, cancels, saves and isolates shift filters per account', async ({ page: p }) => {
  await p.goto('/')
  const shifts = p.locator('.sd8-tl-event')
  const open = p.getByTestId('v40-filter-toggle')
  await expect(shifts).toHaveCount(2)
  await open.click()
  const panel = p.getByTestId('v40-filter-panel')
  await panel.locator('#v40-filter-status').selectOption('live')
  await panel.getByText('Hủy').click()
  await expect(shifts).toHaveCount(2)
  await open.click()
  await expect(panel.locator('#v40-filter-status')).toHaveValue('')
  await panel.locator('#v40-filter-status').selectOption('live')
  await panel.getByText('Áp dụng').click()
  await expect(shifts).toHaveCount(1)
  const saved = p.getByTestId('v40-presets-modal')
  await btn(p, 'Đã lưu').click()
  await saved.getByRole('textbox').fill('Ca live của Admin')
  await saved.getByText('Lưu bộ lọc', { exact: true }).click()
  await expect(saved.getByText(/Ca live của Admin/)).toBeVisible()
  await p.keyboard.press('Escape')
  await open.click()
  await panel.getByText('Đặt lại').click()
  await expect(shifts).toHaveCount(2)
  await btn(p, 'Đã lưu').click()
  await saved.getByText(/Ca live của Admin/).click()
  await expect(shifts).toHaveCount(1)
  await p.getByLabel('Vai trò demo').selectOption('2')
  await expect(p.getByTestId('v40-dashboard-leader')).toBeVisible()
  await btn(p, 'Đã lưu').click()
  await expect(saved).toBeVisible()
  await expect(saved.getByText(/Ca live của Admin/)).toHaveCount(0)
})
