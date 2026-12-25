import fs from 'node:fs'
import path from 'node:path'
import { expect, test } from '@playwright/test'

const ROUTES = ['/', '/calendar', '/shifts', '/staffing', '/resources', '/swaps', '/live', '/reports', '/storage', '/payroll', '/settings']

function classifyRequest(urlStr: string): 'local_next_asset' | 'same_origin_api' | 'supabase_or_prod' | 'cloud_storage' | 'other_external' {
  try {
    const u = new URL(urlStr)
    if (u.protocol === 'data:' || u.protocol === 'blob:') return 'local_next_asset'
    const host = u.hostname.toLowerCase()
    if (host.includes('supabase') || host === 'ops5729.top') return 'supabase_or_prod'
    if (host.includes('googleapis.com') || host.includes('onedrive') || host.includes('microsoft.com')) return 'cloud_storage'
    if (host !== '127.0.0.1' && host !== 'localhost') return 'other_external'
    if (u.pathname.startsWith('/api/')) return 'same_origin_api'
    return 'local_next_asset'
  } catch {
    return 'local_next_asset'
  }
}

test.describe('V40 Network, Provider & Hydration Isolation (ISO-009..ISO-018)', () => {
  test('zero external DB/storage/API calls and zero hydration warnings across core routes + role switch + reset', async ({ page }) => {
    const counts = {
      localNextAsset: 0,
      sameOriginApi: [] as string[],
      supabaseOrProd: [] as string[],
      cloudStorage: [] as string[],
      otherExternal: [] as string[],
      hydrationWarnings: [] as string[],
      consoleErrors: [] as string[],
      pageErrors: [] as string[],
    }

    await page.addInitScript(() => {
      const win = window as unknown as {
        __v40WSAttempts?: number
        __v40ESAttempts?: number
        __v40BeaconAttempts?: number
      }
      win.__v40WSAttempts = 0
      win.__v40ESAttempts = 0
      win.__v40BeaconAttempts = 0
      const OrigWS = window.WebSocket
      window.WebSocket = new Proxy(OrigWS, {
        construct(target, args, newTarget) {
          const url = String(args[0] || '')
          if (!url.includes('/_next/webpack-hmr')) {
            win.__v40WSAttempts = (win.__v40WSAttempts || 0) + 1
          }
          return Reflect.construct(target, args, newTarget)
        },
      })
      if (typeof window.EventSource !== 'undefined') {
        const OrigES = window.EventSource
        window.EventSource = new Proxy(OrigES, {
          construct(target, args, newTarget) {
            win.__v40ESAttempts = (win.__v40ESAttempts || 0) + 1
            return Reflect.construct(target, args, newTarget)
          },
        })
      }
      const origBeacon = navigator.sendBeacon?.bind(navigator)
      if (origBeacon) {
        navigator.sendBeacon = ((...args: Parameters<typeof navigator.sendBeacon>) => {
          win.__v40BeaconAttempts = (win.__v40BeaconAttempts || 0) + 1
          return origBeacon(...args)
        }) as typeof navigator.sendBeacon
      }
    })

    page.on('console', msg => {
      const text = msg.text()
      if (/hydrat/i.test(text)) counts.hydrationWarnings.push(text)
      if (msg.type() === 'error') counts.consoleErrors.push(text)
    })
    page.on('pageerror', err => counts.pageErrors.push(String(err)))
    page.on('request', req => {
      const cat = classifyRequest(req.url())
      if (cat === 'local_next_asset') counts.localNextAsset += 1
      else if (cat === 'same_origin_api') counts.sameOriginApi.push(req.url())
      else if (cat === 'supabase_or_prod') counts.supabaseOrProd.push(req.url())
      else if (cat === 'cloud_storage') counts.cloudStorage.push(req.url())
      else counts.otherExternal.push(req.url())
    })

    for (const r of ROUTES) {
      await page.goto(r, { waitUntil: 'networkidle' })
      await expect(page.locator('[data-testid="production-app-shell"][data-v40-shell="exact"]')).toBeVisible()
      const rootAttr = await page.evaluate(() => document.documentElement.dataset.v40Demo)
      expect(rootAttr).toBe('1')
    }

    // ISO-009 & ISO-010: Demo role switch & reset without external calls
    await page.locator('[data-testid="v40-demo-badge"]').click()
    await page.locator('dialog[open] button:has-text("Member")').click()
    await page.locator('[data-testid="v40-demo-badge"]').click()
    await page.locator('dialog[open] button:has-text("Đặt lại dữ liệu mẫu")').click()

    const channelStats = await page.evaluate(() => {
      const win = window as unknown as {
        __v40WSAttempts?: number
        __v40ESAttempts?: number
        __v40BeaconAttempts?: number
      }
      return {
        wsAttempts: win.__v40WSAttempts ?? 0,
        esAttempts: win.__v40ESAttempts ?? 0,
        beaconAttempts: win.__v40BeaconAttempts ?? 0,
      }
    })

    expect(counts.supabaseOrProd).toEqual([])
    expect(counts.cloudStorage).toEqual([])
    expect(counts.sameOriginApi).toEqual([])
    expect(counts.otherExternal).toEqual([])
    expect(counts.hydrationWarnings).toEqual([])
    expect(counts.consoleErrors).toEqual([])
    expect(counts.pageErrors).toEqual([])
    expect(channelStats.wsAttempts).toBe(0)
    expect(channelStats.esAttempts).toBe(0)
    expect(channelStats.beaconAttempts).toBe(0)

    const outDir = path.join(process.cwd(), 'docs', 'v40', 'evidence', 'batch8')
    fs.mkdirSync(outDir, { recursive: true })
    fs.writeFileSync(
      path.join(outDir, 'network-summary.json'),
      `${JSON.stringify(
        {
          generatedAt: new Date().toISOString(),
          routesTested: ROUTES.length,
          ...counts,
          ...channelStats,
          status: 'PASS',
        },
        null,
        2,
      )}\n`,
      'utf8',
    )
  })
})
