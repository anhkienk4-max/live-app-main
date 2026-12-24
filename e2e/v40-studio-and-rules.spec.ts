import { expect, test, type Page } from '@playwright/test'

function getTodayIctDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
}

function buildStudioFixture(today: string) {
  let rooms = [
    {
      id: 'room-1',
      name: 'Studio A',
      brand_id: null,
      location: 'Tầng 3',
      layout: 'Livestream 2 máy',
      equipment: ['Đèn Key', 'Micro'],
      ready: true,
      open_minute: 0,
      close_minute: 1440,
      setup_minutes: 15,
      clean_minutes: 15,
      hourly_cost_vnd: 250000,
      notes: 'Phòng chính',
      version: 1,
    },
    {
      id: 'room-2',
      name: 'Studio B',
      brand_id: 'b1',
      location: 'Tầng 4',
      layout: 'Phông xanh',
      equipment: ['ATEM Mini'],
      ready: true,
      open_minute: 360,
      close_minute: 1380,
      setup_minutes: 0,
      clean_minutes: 0,
      hourly_cost_vnd: 300000,
      notes: null,
      version: 1,
    },
  ]

  let shifts = [
    {
      id: 'sh-1',
      date: today,
      start_time: '09:00:00',
      end_time: '11:00:00',
      start_at: `${today}T09:00:00+07:00`,
      end_at: `${today}T11:00:00+07:00`,
      brand_id: 'b1',
      platform_id: 'p1',
      campaign_id: null,
      title: 'Ca sáng Studio A',
      studio: 'Studio A',
      status: 'scheduled',
      registration_locked: false,
      version: 1,
      confirmed_gmv_vnd: 42000000,
    },
    {
      id: 'sh-2',
      date: today,
      start_time: '13:00:00',
      end_time: '15:00:00',
      start_at: `${today}T13:00:00+07:00`,
      end_at: `${today}T15:00:00+07:00`,
      brand_id: 'b1',
      platform_id: 'p1',
      campaign_id: null,
      title: 'Ca chiều chưa gán phòng',
      studio: null,
      status: 'scheduled',
      registration_locked: false,
      version: 1,
      confirmed_gmv_vnd: null,
    },
  ]

  let bookings = [
    {
      id: '00000000-0000-4000-8000-00000000b101',
      room_id: 'room-2',
      shift_id: null,
      brand_id: 'b1',
      kind: 'prep',
      title: 'Setup ánh sáng',
      start_at: `${today}T08:00:00+07:00`,
      end_at: `${today}T09:30:00+07:00`,
      status: 'active',
      notes: null,
      version: 1,
    },
  ]

  const plans = [
    {
      id: 'plan-1',
      name: 'Phương án chuẩn sáng nay',
      assignments: [{ shift_id: 'sh-2', studio: 'Studio B' }],
      notes: null,
      created_at: `${today}T07:00:00+07:00`,
    },
  ]

  const events: Array<{
    id: string
    actor_id: string
    action: string
    reason: string
    before_state: unknown
    after_state: unknown
    undone_at: string | null
    created_at: string
  }> = []

  return {
    getPayload: () => ({
      rooms,
      bookings,
      plans,
      events,
      shifts,
      brands: [{ id: 'b1', name: 'Brand Alpha' }],
      platforms: [{ id: 'p1', name: 'Shopee Live' }],
      canManage: true,
    }),
    handlePost: (body: { operation?: string; payload?: Record<string, unknown> }) => {
      if (body.operation === 'batch_assign') {
        const list = (body.payload?.assignments as Array<{ shift_id: string; studio: string | null }>) ?? []
        const before = list.map((a) => ({
          shift_id: a.shift_id,
          studio: shifts.find((s) => s.id === a.shift_id)?.studio ?? null,
        }))
        shifts = shifts.map((s) => {
          const hit = list.find((a) => a.shift_id === s.id)
          return hit ? { ...s, studio: hit.studio, version: s.version + 1 } : s
        })
        events.unshift({
          id: `evt-${events.length + 1}`,
          actor_id: '1',
          action: 'batch_assign',
          reason: String(body.payload?.reason ?? 'Bulk assign'),
          before_state: before,
          after_state: list,
          undone_at: null,
          created_at: new Date().toISOString(),
        })
      }
      if (body.operation === 'upsert_booking') {
        const p = body.payload ?? {}
        if (p.id) {
          bookings = bookings.map((b) =>
            b.id === p.id
              ? {
                  ...b,
                  title: String(p.title ?? b.title),
                  version: b.version + 1,
                }
              : b,
          )
        }
      }
      if (body.operation === 'upsert_room') {
        const p = body.payload ?? {}
        rooms = [
          ...rooms,
          {
            id: `room-${rooms.length + 1}`,
            name: String(p.name ?? 'Studio C'),
            brand_id: null,
            location: null,
            layout: null,
            equipment: [],
            ready: true,
            open_minute: 0,
            close_minute: 1440,
            setup_minutes: 0,
            clean_minutes: 0,
            hourly_cost_vnd: null,
            notes: null,
            version: 1,
          },
        ]
      }
    },
  }
}

async function installUser(page: Page, userId: '1' | '2' | '3', language: 'vi' | 'en' = 'vi') {
  const install = ({ id, lang }: { id: string; lang: string }) => {
    localStorage.setItem('livestream-ops-current-user', id)
    localStorage.setItem('livestream-ops-language', lang)
  }
  await page.addInitScript(install, { id: userId, lang: language })
}

test.describe('V40 Studio Coordinator, Rules Center & Maintenance UX', () => {
  test('Admin traverses 9 Studio Coordinator tabs, commits batch room assignment, and fits 1440px, 768px and 390px', async ({ page }) => {
    const today = getTodayIctDate()
    const fixture = buildStudioFixture(today)
    const batchPayloads: unknown[] = []
    const pageErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    await page.route('**/api/studio**', async (route) => {
      const req = route.request()
      if (req.method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, data: fixture.getPayload() }),
        })
        return
      }
      const body = req.postDataJSON() as { operation?: string; payload?: Record<string, unknown> }
      batchPayloads.push(body)
      fixture.handlePost(body)
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, data: { updated: true } }),
      })
    })

    await installUser(page, '1', 'vi')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/resources', { waitUntil: 'domcontentloaded' })

    await expect(page.getByTestId('studio-coordinator-workspace')).toBeVisible()
    await expect(page.getByTestId('production-sidebar').locator('a[href="/resources"]')).toBeVisible()
    await expect(page.getByTestId('production-sidebar').locator('a[href="/rules"]')).toBeVisible()
    await expect(page.getByTestId('production-sidebar').locator('a[href="/maintenance"]')).toBeVisible()

    for (const tab of ['schedule', 'bulk', 'conflicts', 'optimize', 'booking', 'analytics', 'history', 'catalog', 'overview']) {
      await page.getByTestId(`studio-tab-${tab}`).click()
      await expect(page).toHaveURL(new RegExp(`tab=${tab}`))
    }

    // Timeline tab: zoom, current ICT line, unassign drop zone
    await page.getByTestId('studio-tab-schedule').click()
    await expect(page.getByTestId('studio-timeline-now-line')).toBeAttached()
    await expect(page.getByTestId('studio-timeline-unassign-drop')).toBeVisible()
    await page.getByTestId('studio-timeline-zoom-150').click()

    // Booking tab: edit existing booking with mandatory version
    await page.getByTestId('studio-tab-booking').click()
    await page.getByTestId('studio-edit-booking-00000000-0000-4000-8000-00000000b101').click()
    await page.getByPlaceholder('Tiêu đề đặt chỗ…').fill('Setup ánh sáng (đã chỉnh)')
    await page.getByTestId('studio-save-booking-btn').click()
    await expect.poll(() => batchPayloads.length).toBe(1)
    expect(batchPayloads[0]).toMatchObject({
      operation: 'upsert_booking',
      payload: {
        id: '00000000-0000-4000-8000-00000000b101',
        expected_version: 1,
        title: 'Setup ánh sáng (đã chỉnh)',
      },
    })

    // Bulk tab: XLSX export/import controls + batch assign sh-2 -> Studio B
    await page.getByTestId('studio-tab-bulk').click()
    await expect(page.getByTestId('studio-export-xlsx-btn')).toBeVisible()
    await expect(page.getByTestId('studio-import-file-input')).toBeAttached()
    const selectSh2 = page.getByLabel('Chọn phòng cho ca sh-2')
    await expect(selectSh2).toBeVisible()
    await selectSh2.selectOption('Studio B')
    await expect(page.getByTestId('studio-draft-badge')).toContainText('1 thay đổi nháp')
    await page.getByTestId('studio-commit-batch-btn').click()
    expect(batchPayloads).toHaveLength(1)
    const review = page.getByRole('dialog', { name: 'Xem trước lô phân bổ' })
    await expect(review.getByRole('table')).toContainText('Studio B')
    await review.getByLabel('Lý do thay đổi').fill('Điều phối ca chiều')
    await review.getByLabel('Xác nhận thông báo và lưu lịch chính thức').check()
    await review.getByRole('button', { name: 'Áp dụng lô' }).click()

    await expect.poll(() => batchPayloads.length).toBe(2)
    expect(batchPayloads[1]).toMatchObject({
      operation: 'batch_assign',
      payload: {
        assignments: [{ shift_id: 'sh-2', studio: 'Studio B' }],
        expected_versions: { 'sh-2': 1 },
      },
    })
    await expect(page.getByTestId('studio-draft-badge')).toHaveCount(0)

    // Analytics union check should render '—' when any shift lacks GMV (sh-2 has null GMV)
    await page.getByTestId('studio-tab-analytics').click()
    await expect(page.getByTestId('studio-coordinator-workspace')).toContainText('—')

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

    // Check each tab at tablet and phone widths, including inner scrolling surfaces.
    for (const width of [768, 390]) {
      await page.setViewportSize({ width, height: 844 })
      for (const tab of ['overview', 'schedule', 'bulk', 'conflicts', 'optimize', 'booking', 'analytics', 'history', 'catalog']) {
        await page.getByTestId(`studio-tab-${tab}`).click()
        await expect(page).toHaveURL(new RegExp(`tab=${tab}`))
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      }
    }
    expect(pageErrors).toEqual([])
  })

  test('Leader sees a retryable Studio error and an empty workspace after reload', async ({ page }) => {
    await installUser(page, '2')
    let authorized = false
    await page.route('**/api/studio**', async (route) => route.fulfill({
      status: authorized ? 200 : 503,
      json: authorized ? {
        ok: true, data: { canManage: true, canExport: false, rooms: [], bookings: [], shifts: [], plans: [], events: [], brands: [], platforms: [] },
      } : { ok: false, error: { code: 'STUDIO_SERVICE_UNAVAILABLE' } },
    }))
    await page.goto('/resources', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('alert').filter({ hasText: 'STUDIO_SERVICE_UNAVAILABLE' })).toBeVisible()
    authorized = true
    await page.getByRole('button', { name: 'Thử lại' }).click()
    const workspace = page.getByTestId('studio-coordinator-workspace')
    await expect(workspace.getByText('Không có phòng phù hợp')).toBeVisible()
    await expect(workspace.getByRole('button', { name: 'Xuất lịch' })).toHaveCount(0)
  })

  test('Leader with an API permission denial sees the Studio restriction banner', async ({ page }) => {
    await installUser(page, '2')
    await page.route('**/api/studio**', (route) => route.fulfill({ status: 403, json: { ok: false, error: { code: 'STUDIO_PERMISSION_DENIED' } } }))
    await page.goto('/resources', { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('studio-restricted-banner')).toBeVisible()
    await expect(page.getByRole('button', { name: '+ Đặt phòng' })).toHaveCount(0)
  })

  test('Admin filters 71 rules and navigates 6 Rules Center tabs cleanly at 1440px & 390px', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    await page.route('**/api/rules**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          data: {
            reviews: [
              {
                rule_id: 'QT-01',
                review_state: 'mapped',
                note: 'Đã map API tạo ca',
                updated_by: '1',
                updated_at: new Date().toISOString(),
                version: 1,
              },
            ],
            guidance: [],
            events: [],
            operationalSettings: { checkin_grace_minutes: 15, auto_checkout_hours: 12 },
            brands: [{ id: 'b1', name: 'Brand Alpha' }],
            platforms: [{ id: 'p1', name: 'Shopee Live' }],
            campaigns: [],
            canEditReviews: true,
            canApproveGuidance: true,
          },
        }),
      })
    })

    await installUser(page, '1', 'vi')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/rules', { waitUntil: 'domcontentloaded' })

    await expect(page.getByTestId('rules-center-workspace')).toBeVisible()
    await expect(page.getByTestId('rules-center-workspace')).toContainText('71 / 71')

    await page.getByTestId('rules-search-input').fill('QT-01')
    await expect(page.getByTestId('rule-row-QT-01')).toBeVisible()
    await page.getByTestId('rule-row-QT-01').click()
    await expect(page.getByTestId('rule-detail-panel')).toContainText('QT-01')

    for (const tab of ['attendance', 'sources', 'records', 'versions', 'analysis', 'catalog']) {
      await page.getByTestId(`rules-tab-${tab}`).click()
      await expect(page).toHaveURL(new RegExp(`tab=${tab}`))
    }

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByTestId('rules-center-workspace')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    expect(pageErrors).toEqual([])
  })

  test('Member sees restricted banners on /resources and /rules', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    await installUser(page, '3', 'vi')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/resources', { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('studio-restricted-banner')).toBeVisible()

    await page.goto('/rules', { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('rules-restricted-banner')).toBeVisible()

    expect(pageErrors).toEqual([])
  })

  test('Admin can reach Studio from Settings and the Admin workspace', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    await installUser(page, '1', 'en')
    await page.goto('/settings', { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('settings-page').locator('a[href="/rules"]')).toBeVisible()
    await expect(page.getByTestId('settings-page').getByRole('link', { name: 'Studio Coordinator', exact: true })).toBeVisible()
    await expect(page.getByTestId('settings-page').locator('a[href="/maintenance"]')).toBeVisible()

    await page.route('**/api/admin/workspace', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }),
    )
    await page.goto('/admin', { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('admin-link-studio-coordinator')).toHaveAttribute('href', '/resources')
    await expect(page.getByTestId('admin-link-ops-rules')).toHaveAttribute('href', '/rules')
    await expect(page.getByTestId('admin-link-system-maintenance')).toHaveAttribute('href', '/maintenance')
    expect(pageErrors).toEqual([])
  })
})
