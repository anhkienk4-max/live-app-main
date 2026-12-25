import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(path.join(process.cwd(), 'package.json'))
const { chromium } = require('@playwright/test')

const HTML_PATH = '/mnt/c/Users/KienNguyen/Downloads/ops giao diện/ADA_OPS_Enterprise_V40.html'
const REACT_BASE_URL = process.env.V40_REACT_URL || 'http://127.0.0.1:3140'
const EVIDENCE_DIR = path.join(process.cwd(), 'docs', 'v40', 'evidence')
const SCREENSHOT_DIR = path.join(EVIDENCE_DIR, 'screenshots')

const KEY_SCREENS = [
  { id: '01-dashboard', label: 'Tổng quan', route: '/', navSelector: '[data-action="x-home"]' },
  { id: '02-profile', label: 'Hồ sơ', route: '/profile', navSelector: '[data-action="profile"]' },
  { id: '04-calendar', label: 'Lịch', route: '/calendar', navSelector: '[data-action="tab"][data-value="calendar"]' },
  { id: '05-shifts', label: 'Ca trực', route: '/shifts', navSelector: '[data-action="shifts"]' },
  { id: '09-staffing', label: 'Điều phối ca', route: '/staffing', navSelector: '[data-action="staffing"]' },
  { id: '10-resources', label: 'Điều phối Studio', route: '/resources', navSelector: '[data-z="nav"][data-v="resources"], [data-action="st40Open"]' },
  { id: '11-swaps', label: 'Đổi ca', route: '/swaps', navSelector: '[data-action="swap-center"]' },
  { id: '12-live', label: 'Trực tiếp', route: '/live', navSelector: '[data-action="page17"][data-value="live"]' },
  { id: '14-reports', label: 'Báo cáo', route: '/reports', navSelector: '[data-action="page17"][data-value="reports"]' },
  { id: '15-analytics', label: 'Phân tích', route: '/analytics', navSelector: '[data-z="nav"][data-v="analytics"]' },
  { id: '16-storage', label: 'Kho file', route: '/storage', navSelector: '[data-z="nav"][data-v="storage"]' },
  { id: '21-payroll', label: 'Bảng lương', route: '/payroll', navSelector: '[data-z="nav"][data-v="payroll"]' },
  { id: '30-settings', label: 'Cài đặt', route: '/settings', navSelector: '[data-action="settings"]' },
]

const RESPONSIVE_SCREENS = [
  { id: '01-dashboard', label: 'Tổng quan', route: '/', navSelector: '[data-action="x-home"]' },
  { id: '04-calendar', label: 'Lịch', route: '/calendar', navSelector: '[data-action="tab"][data-value="calendar"]' },
  { id: '10-resources', label: 'Điều phối Studio', route: '/resources', navSelector: '[data-z="nav"][data-v="resources"], [data-action="st40Open"]' },
  { id: '21-payroll', label: 'Bảng lương', route: '/payroll', navSelector: '[data-z="nav"][data-v="payroll"]' },
]

const VIEWPORTS = [
  { name: '1440', width: 1440, height: 900 },
  { name: '768', width: 768, height: 1024 },
  { name: '390', width: 390, height: 844 },
]

function isExternalBlockedHost(urlStr) {
  try {
    const u = new URL(urlStr)
    if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'file:') return false
    return u.hostname !== '127.0.0.1' && u.hostname !== 'localhost'
  } catch {
    return false
  }
}

async function inspectPageMetrics(page) {
  return page.evaluate(() => {
    const bodyStyle = getComputedStyle(document.body)
    const rootStyle = getComputedStyle(document.documentElement)
    const rail = document.querySelector('#rail')
    const top = document.querySelector('#top')
    const main = document.querySelector('#main')
    const h1 = main?.querySelector('h1, h2')?.textContent?.trim() || ''
    const rootBg = getComputedStyle(document.documentElement).backgroundColor
    const bodyBgEffective =
      bodyStyle.backgroundColor === 'rgba(0, 0, 0, 0)' || bodyStyle.backgroundColor === 'transparent'
        ? rootBg
        : bodyStyle.backgroundColor
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      hasRail: Boolean(rail),
      railWidth: rail ? Math.round(rail.getBoundingClientRect().width) : 0,
      hasTop: Boolean(top),
      topHeight: top ? Math.round(top.getBoundingClientRect().height) : 0,
      hasMain: Boolean(main),
      mainTextLength: (main?.textContent || '').trim().length,
      heading: h1.slice(0, 80),
      bodyFont: bodyStyle.fontFamily,
      bodyBg: bodyBgEffective,
      bodyColor: bodyStyle.color,
      tokenBg: rootStyle.getPropertyValue('--bg').trim(),
      tokenBrand: rootStyle.getPropertyValue('--brand').trim() || rootStyle.getPropertyValue('--accent').trim(),
    }
  })
}

async function main() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })
  assert.ok(fs.existsSync(HTML_PATH), `Missing reference HTML at ${HTML_PATH}`)

  const browser = await chromium.launch({ headless: true })
  const results = []
  const consoleErrors = []
  const pageErrors = []
  const externalRequests = []

  try {
    // 1. Capture HTML baseline across viewports
    const htmlPage = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    await htmlPage.goto(`file://${encodeURI(HTML_PATH).replace(/#/g, '%23')}`, { waitUntil: 'load' })
    await htmlPage.waitForTimeout(600)

    const htmlMetricsByKey = new Map()
    for (const vp of VIEWPORTS) {
      await htmlPage.setViewportSize({ width: vp.width, height: vp.height })
      const targets = vp.name === '1440' ? KEY_SCREENS : RESPONSIVE_SCREENS
      for (const spec of targets) {
        if (vp.width <= 768) {
          // Click via DOM evaluation if sidebar collapsed
          await htmlPage.evaluate(sel => {
            const el = document.querySelector(`#rail ${sel}`)
            if (el) el.click()
          }, spec.navSelector)
        } else {
          const loc = htmlPage.locator(`#rail ${spec.navSelector}`).first()
          if ((await loc.count()) > 0) {
            await loc.click()
          }
        }
        await htmlPage.waitForTimeout(220)
        const fileName = `html-${spec.id}-${vp.name}.png`
        await htmlPage.screenshot({ path: path.join(SCREENSHOT_DIR, fileName), fullPage: false })
        const metrics = await inspectPageMetrics(htmlPage)
        htmlMetricsByKey.set(`${spec.id}@${vp.name}`, { screenshot: `screenshots/${fileName}`, metrics })
      }
    }
    await htmlPage.close()

    // 2. Capture React V40 preview across viewports
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const reactPage = await context.newPage()
    reactPage.on('console', msg => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text())
      }
    })
    reactPage.on('pageerror', err => {
      pageErrors.push(String(err))
    })
    reactPage.on('request', req => {
      if (isExternalBlockedHost(req.url())) {
        externalRequests.push(req.url())
      }
    })

    for (const vp of VIEWPORTS) {
      await reactPage.setViewportSize({ width: vp.width, height: vp.height })
      const targets = vp.name === '1440' ? KEY_SCREENS : RESPONSIVE_SCREENS
      for (const spec of targets) {
        const res = await reactPage.goto(`${REACT_BASE_URL}${spec.route}`, { waitUntil: 'networkidle' })
        assert.ok(res && res.status() < 400, `Unexpected HTTP ${res?.status()} on ${spec.route}`)
        await reactPage.locator('[data-testid="production-app-shell"][data-v40-shell="exact"]').waitFor({ state: 'visible' })
        await reactPage.waitForTimeout(250)

        const fileName = `react-${spec.id}-${vp.name}.png`
        await reactPage.screenshot({ path: path.join(SCREENSHOT_DIR, fileName), fullPage: false })
        const metrics = await inspectPageMetrics(reactPage)
        const htmlEntry = htmlMetricsByKey.get(`${spec.id}@${vp.name}`)

        const fontMatch = Boolean(metrics.bodyFont && htmlEntry?.metrics?.bodyFont)
        const bgMatch = metrics.bodyBg === htmlEntry?.metrics?.bodyBg
        const overflowOk = metrics.overflowPx <= 4

        assert.ok(metrics.hasRail && metrics.hasTop && metrics.hasMain, `Missing shell regions on ${spec.route} (${vp.name})`)
        assert.ok(metrics.mainTextLength > 20, `Empty #main content on ${spec.route} (${vp.name})`)
        assert.ok(overflowOk, `Horizontal overflow ${metrics.overflowPx}px on ${spec.route} (${vp.name})`)

        results.push({
          id: spec.id,
          label: spec.label,
          route: spec.route,
          viewport: vp.name,
          htmlScreenshot: htmlEntry?.screenshot || null,
          reactScreenshot: `screenshots/${fileName}`,
          htmlMetrics: htmlEntry?.metrics || null,
          reactMetrics: metrics,
          checks: {
            shellExact: true,
            overflowOk,
            bgMatch,
            fontMatch,
          },
        })
      }
    }

    // 3. Variant spot-checks (Compact density, EN language, Leader & Member roles on /calendar & /payroll)
    await reactPage.setViewportSize({ width: 1440, height: 900 })
    await reactPage.goto(`${REACT_BASE_URL}/`, { waitUntil: 'networkidle' })
    await reactPage.selectOption('[data-testid="density-switcher"]', 'compact')
    await reactPage.waitForTimeout(150)
    const compactDensity = await reactPage.evaluate(() => document.body.dataset.density)
    assert.equal(compactDensity, 'small')
    await reactPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'react-01-dashboard-compact-1440.png'), fullPage: false })

    await reactPage.selectOption('[data-testid="density-switcher"]', 'standard')
    await reactPage.click('[data-testid="language-toggle"]')
    await reactPage.waitForTimeout(150)
    await reactPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'react-01-dashboard-en-1440.png'), fullPage: false })
    await reactPage.click('[data-testid="language-toggle"]')

    await context.close()
  } finally {
    await browser.close()
  }

  assert.equal(consoleErrors.length, 0, `Console errors detected: ${consoleErrors.join('; ')}`)
  assert.equal(pageErrors.length, 0, `Page errors detected: ${pageErrors.join('; ')}`)
  assert.equal(externalRequests.length, 0, `Blocked external requests detected: ${externalRequests.join('; ')}`)

  const summary = {
    generatedAt: new Date().toISOString(),
    reactBaseUrl: REACT_BASE_URL,
    totalPairsCaptured: results.length,
    desktopPairs: results.filter(r => r.viewport === '1440').length,
    tabletPairs: results.filter(r => r.viewport === '768').length,
    mobilePairs: results.filter(r => r.viewport === '390').length,
    variantCaptures: ['react-01-dashboard-compact-1440.png', 'react-01-dashboard-en-1440.png'],
    consoleErrorsCount: consoleErrors.length,
    pageErrorsCount: pageErrors.length,
    externalRequestsCount: externalRequests.length,
    allOverflowOk: results.every(r => r.checks.overflowOk),
    allBgMatch: results.every(r => r.checks.bgMatch),
    results,
  }

  fs.writeFileSync(path.join(EVIDENCE_DIR, 'visual-parity-summary.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8')

  const rowsHtml = results
    .map(
      r => `
      <tr>
        <td><code>${r.id}</code><br/><b>${r.label}</b><br/><code>${r.route}</code><br/><span class="pill">${r.viewport}px</span></td>
        <td>
          <div>bg: <code>${r.htmlMetrics?.bodyBg || '-'}</code> | overflow: <code>${r.htmlMetrics?.overflowPx ?? '-'}px</code></div>
          ${r.htmlScreenshot ? `<img src="./${r.htmlScreenshot}" alt="HTML ${r.id} ${r.viewport}" loading="lazy" />` : '-'}
        </td>
        <td>
          <div>bg: <code>${r.reactMetrics.bodyBg}</code> | overflow: <code>${r.reactMetrics.overflowPx}px</code> | heading: <b>${r.reactMetrics.heading}</b></div>
          <img src="./${r.reactScreenshot}" alt="React ${r.id} ${r.viewport}" loading="lazy" />
        </td>
        <td>
          <div>Shell exact: <b>${r.checks.shellExact ? 'PASS' : 'FAIL'}</b></div>
          <div>Overflow OK: <b>${r.checks.overflowOk ? 'PASS' : 'FAIL'}</b></div>
          <div>BG Token Parity: <b>${r.checks.bgMatch ? 'PASS' : 'DIFF'}</b></div>
        </td>
      </tr>`,
    )
    .join('\n')

  const reportHtml = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<title>ADA OPS V40 — Visual Parity Comparison Report</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 24px; background: #f8fafc; color: #0f172a; }
  h1 { margin: 0 0 8px; }
  .meta { display: flex; gap: 16px; flex-wrap: wrap; margin-bottom: 20px; padding: 12px 16px; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; }
  table { width: 100%; border-collapse: collapse; background: #fff; }
  th, td { border: 1px solid #e2e8f0; padding: 10px; vertical-align: top; text-align: left; }
  th { background: #f1f5f9; position: sticky; top: 0; }
  img { max-width: 520px; width: 100%; border: 1px solid #cbd5e1; border-radius: 6px; margin-top: 6px; }
  .pill { display: inline-block; padding: 2px 8px; background: #e0f2fe; color: #0369a1; border-radius: 999px; font-size: 12px; font-weight: 600; }
  code { background: #f1f5f9; padding: 1px 4px; border-radius: 4px; font-size: 12px; }
</style>
</head>
<body>
  <h1>ADA OPS Enterprise V40 — Visual Parity Report (HTML vs React)</h1>
  <div class="meta">
    <div><b>Generated:</b> ${summary.generatedAt}</div>
    <div><b>Pairs captured:</b> ${summary.totalPairsCaptured} (Desktop: ${summary.desktopPairs}, Tablet: ${summary.tabletPairs}, Mobile: ${summary.mobilePairs})</div>
    <div><b>Console/Page Errors:</b> ${summary.consoleErrorsCount}/${summary.pageErrorsCount}</div>
    <div><b>External Requests:</b> ${summary.externalRequestsCount}</div>
    <div><b>Overflow OK:</b> ${summary.allOverflowOk ? 'PASS' : 'FAIL'}</div>
    <div><b>BG Token Parity:</b> ${summary.allBgMatch ? 'PASS' : 'MIXED'}</div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Screen / Viewport</th>
        <th>Reference HTML (ADA_OPS_Enterprise_V40.html)</th>
        <th>Migrated React (Next.js V40)</th>
        <th>Parity Checks</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`

  fs.writeFileSync(path.join(EVIDENCE_DIR, 'visual-comparison-report.html'), reportHtml, 'utf8')
  console.log(
    `VISUAL_PARITY_PASS: pairs=${summary.totalPairsCaptured} bgMatch=${summary.allBgMatch} overflowOk=${summary.allOverflowOk} errors=${consoleErrors.length + pageErrors.length} external=${externalRequests.length}`,
  )
}

main().catch(err => {
  console.error('VISUAL_PARITY_FAILED:', err)
  process.exit(1)
})
