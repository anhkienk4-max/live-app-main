import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(path.join(process.cwd(), 'package.json'))
const { chromium } = require('@playwright/test')

const HTML_PATH = '/mnt/c/Users/KienNguyen/Downloads/ops giao diện/ADA_OPS_Enterprise_V40.html'
const EXPECTED_SHA256 = '901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838'
const INVENTORY_DIR = path.join(process.cwd(), 'docs', 'v40', 'inventories')
const EXACT_CSS_OUT = path.join(process.cwd(), 'app', 'styles', 'v40', 'v40-html-exact.css')

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function makeRecord({
  id,
  screen,
  component,
  htmlLocation,
  htmlHandler,
  reactComponent = null,
  implementationStatus = 'pending',
  testStatus = 'not_run',
  evidence = null,
  remainingDiscrepancies = [],
  ...extra
}) {
  return {
    id,
    screen,
    component,
    htmlLocation,
    htmlHandler,
    reactComponent,
    implementationStatus,
    testStatus,
    evidence,
    remainingDiscrepancies,
    ...extra,
  }
}

function parseStyleBlocks(lines) {
  const blocks = []
  let cur = null
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const openMatch = line.match(/<style(?:\s+id="([^"]+)")?[^>]*>(.*)$/)
    if (openMatch && !cur) {
      cur = {
        index: blocks.length + 1,
        id: openMatch[1] || `style-${blocks.length + 1}`,
        startLine: i + 1,
        chunks: [],
      }
      const rest = openMatch[2]
      const closeIdx = rest.indexOf('</style>')
      if (closeIdx >= 0) {
        cur.chunks.push(rest.slice(0, closeIdx))
        cur.endLine = i + 1
        cur.css = cur.chunks.join('\n')
        blocks.push(cur)
        cur = null
      } else if (rest) {
        cur.chunks.push(rest)
      }
      continue
    }
    if (cur) {
      const closeIdx = line.indexOf('</style>')
      if (closeIdx >= 0) {
        if (closeIdx > 0) cur.chunks.push(line.slice(0, closeIdx))
        cur.endLine = i + 1
        cur.css = cur.chunks.join('\n')
        blocks.push(cur)
        cur = null
      } else {
        cur.chunks.push(line)
      }
    }
  }
  return blocks
}

function extractCssInventory(blocks) {
  const fullCss = blocks
    .map(b => `/* === V40 STYLE BLOCK ${b.index}: #${b.id} (lines ${b.startLine}-${b.endLine}) === */\n${b.css}`)
    .join('\n\n')

  ensureDir(path.dirname(EXACT_CSS_OUT))
  fs.writeFileSync(EXACT_CSS_OUT, fullCss, 'utf8')

  const cssVars = new Set()
  const mediaQueries = new Set()
  const selectors = new Set()
  const varMatches = fullCss.match(/--[A-Za-z0-9_-]+/g) || []
  for (const v of varMatches) cssVars.add(v)

  const mediaMatches = fullCss.match(/@media[^{]+/g) || []
  for (const m of mediaMatches) mediaQueries.add(m.trim().replace(/\s+/g, ' '))

  for (const block of blocks) {
    // Strip media wrappers naively for top-level selector capture
    const cleaned = block.css.replace(/\/\*[\s\S]*?\*\//g, '')
    for (const part of cleaned.split('}')) {
      const brace = part.lastIndexOf('{')
      if (brace < 0) continue
      const selRaw = part.slice(0, brace).trim()
      if (!selRaw || selRaw.startsWith('@keyframes') || selRaw.startsWith('@font-face')) continue
      // Handle nested selector after @media ... {
      const lastOpen = selRaw.lastIndexOf('{')
      const finalSel = (lastOpen >= 0 ? selRaw.slice(lastOpen + 1) : selRaw).trim()
      if (!finalSel || finalSel.startsWith('@') || /^\d+%$|^from$|^to$/.test(finalSel)) continue
      for (const s of finalSel.split(',')) {
        const t = s.trim()
        if (t && t.length < 140) selectors.add(t)
      }
    }
  }

  return {
    meta: {
      htmlSha256: EXPECTED_SHA256,
      styleBlockCount: blocks.length,
      exactCssPath: 'app/styles/v40/v40-html-exact.css',
      totalCssBytes: Buffer.byteLength(fullCss, 'utf8'),
      cssVariableCount: cssVars.size,
      mediaQueryCount: mediaQueries.size,
      uniqueSelectorCount: selectors.size,
    },
    cssVariables: [...cssVars].sort(),
    mediaQueries: [...mediaQueries].sort(),
    blocks: blocks.map(b =>
      makeRecord({
        id: `css-block-${b.index}-${b.id}`,
        screen: 'global-design-system',
        component: `<style id="${b.id}">`,
        htmlLocation: `ADA_OPS_Enterprise_V40.html:${b.startLine}-${b.endLine}`,
        htmlHandler: 'CSS cascade rule block',
        reactComponent: 'app/styles/v40/v40-html-exact.css',
        implementationStatus: 'extracted',
        testStatus: 'not_run',
        bytes: Buffer.byteLength(b.css, 'utf8'),
      }),
    ),
    selectors: [...selectors].sort().slice(0, 1500),
  }
}

function parseScriptInventory(lines) {
  const start = 3282 // line 3283
  const end = 28399 // line 28399
  const scriptLines = lines.slice(start, end)
  const fnDefs = []
  const fnCounts = new Map()

  for (let i = 0; i < scriptLines.length; i++) {
    const lineNo = start + i + 1
    const line = scriptLines[i]
    const m = line.match(/^(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(([^)]*)\)/)
    if (m) {
      const name = m[1]
      fnCounts.set(name, (fnCounts.get(name) || 0) + 1)
      fnDefs.push({ name, line: lineNo, params: m[2], occurrence: fnCounts.get(name) })
    }
  }

  const effectiveFns = new Map()
  for (const fn of fnDefs) {
    effectiveFns.set(fn.name, fn)
  }

  const actionsMap = new Map()
  const listeners = []
  const localStorageKeys = new Set()

  for (let i = 0; i < scriptLines.length; i++) {
    const lineNo = start + i + 1
    const line = scriptLines[i]

    for (const m of line.matchAll(/data-action="([^"]+)"/g)) {
      const val = m[1]
      if (!val.includes("'+") && !val.includes('"+')) {
        if (!actionsMap.has(`data-action:${val}`)) {
          actionsMap.set(`data-action:${val}`, { attr: 'data-action', value: val, lines: [] })
        }
        actionsMap.get(`data-action:${val}`).lines.push(lineNo)
      }
    }
    for (const m of line.matchAll(/data-z="([^"]+)"/g)) {
      const val = m[1]
      if (!val.includes("'+")) {
        if (!actionsMap.has(`data-z:${val}`)) {
          actionsMap.set(`data-z:${val}`, { attr: 'data-z', value: val, lines: [] })
        }
        actionsMap.get(`data-z:${val}`).lines.push(lineNo)
      }
    }

    const ev = line.match(/(document|window)\.addEventListener\(['"]([^'"]+)['"]/)
    if (ev) {
      listeners.push({ target: ev[1], event: ev[2], line: lineNo, snippet: line.trim().slice(0, 140) })
    }

    for (const ls of line.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\(['"]([^'"]+)['"]/g)) {
      localStorageKeys.add(ls[1])
    }
  }

  // Drawings SVG inventory
  const drawings = []
  for (let i = 3388; i <= 3421; i++) {
    const l = lines[i - 1]
    for (const m of l.matchAll(/([a-z0-9]+):'(<[^']+|[^']+)'/g)) {
      drawings.push({ name: m[1], line: i })
    }
  }

  const componentRecords = [...effectiveFns.values()].map(fn =>
    makeRecord({
      id: `fn-${fn.name}`,
      screen: inferScreenFromFn(fn.name),
      component: `${fn.name}(${fn.params})`,
      htmlLocation: `ADA_OPS_Enterprise_V40.html:${fn.line}`,
      htmlHandler: fn.name,
      redefinedCount: fnCounts.get(fn.name) || 1,
    }),
  )

  const actionRecords = [...actionsMap.values()].map(a =>
    makeRecord({
      id: `act-${a.attr}-${a.value}`,
      screen: inferScreenFromFn(a.value),
      component: `[${a.attr}="${a.value}"]`,
      htmlLocation: `ADA_OPS_Enterprise_V40.html:${a.lines.slice(0, 5).join(',')}`,
      htmlHandler: `${a.attr}=${a.value}`,
      occurrences: a.lines.length,
    }),
  )

  const listenerRecords = listeners.map((l, idx) =>
    makeRecord({
      id: `listener-${idx + 1}-${l.event}-${l.line}`,
      screen: 'global-events',
      component: `${l.target}.addEventListener('${l.event}')`,
      htmlLocation: `ADA_OPS_Enterprise_V40.html:${l.line}`,
      htmlHandler: l.snippet,
    }),
  )

  const stateKeys = []
  for (let i = 3468; i < 3475; i++) {
    const l = lines[i]
    for (const m of l.matchAll(/([A-Za-z0-9_]+):/g)) {
      stateKeys.push(m[1])
    }
  }

  return {
    componentInventory: {
      meta: {
        totalTopLevelFunctionDefs: fnDefs.length,
        uniqueEffectiveFunctions: effectiveFns.size,
        redefinedFunctions: [...fnCounts.entries()].filter(([, c]) => c > 1),
        svgDrawingsCount: drawings.length,
      },
      drawings,
      functions: componentRecords,
    },
    actionInventory: {
      meta: {
        staticActionTriggerCount: actionRecords.length,
        globalEventListenerCount: listenerRecords.length,
      },
      actions: actionRecords,
      listeners: listenerRecords,
    },
    stateInventory: {
      meta: {
        rootStateKeysCount: stateKeys.length,
        localStorageKeyCount: localStorageKeys.size,
      },
      records: [
        ...stateKeys.map(k =>
          makeRecord({
            id: `state-${k}`,
            screen: 'global-store',
            component: `state.${k}`,
            htmlLocation: 'ADA_OPS_Enterprise_V40.html:3469-3474',
            htmlHandler: `state.${k}`,
          }),
        ),
        ...[...localStorageKeys].sort().map(k =>
          makeRecord({
            id: `storage-key-${k}`,
            screen: 'persistence',
            component: `localStorage['${k}']`,
            htmlLocation: 'ADA_OPS_Enterprise_V40.html',
            htmlHandler: k,
          }),
        ),
      ],
    },
    demoDataInventory: {
      meta: {
        demoDay: '2026-12-19',
        asOfMinutes: 15 * 60 + 24,
        timezone: 'Asia/Ho_Chi_Minh',
      },
      records: [
        { id: 'demo-constants', line: '3432-3437', component: 'DEMO_DAY, AS_OF, brands, platforms, statusNames' },
        { id: 'demo-shifts-seed', line: '3484-3529', component: 'makeShift(), layouts, shifts[] (~215 shifts)' },
        { id: 'demo-accounts', line: '3471,4390-4420', component: 'accounts (Admin, Leader, Member)' },
        { id: 'demo-reports-seed', line: '3790-3900,26611-28395', component: 'initReports(), seed17()' },
        { id: 'demo-work-fixtures', line: '6840-9850', component: 'fixtures9(), seed13(), seed14(), seed15(), init16(), boot18()' },
        { id: 'demo-z22-seed', line: '12335-23800', component: 'z22.adminRefs31() & V20/V26-V39 seeds' },
        { id: 'demo-studio-rules', line: '23250-26605', component: 'r37 rules, m39 maintenance, st40 studio planner' },
      ].map(r =>
        makeRecord({
          id: r.id,
          screen: 'demo-data-store',
          component: r.component,
          htmlLocation: `ADA_OPS_Enterprise_V40.html:${r.line}`,
          htmlHandler: r.id,
        }),
      ),
    },
  }
}

function inferScreenFromFn(name) {
  const n = name.toLowerCase()
  if (n.includes('home') || n.includes('10')) return 'dashboard'
  if (n.includes('profile') || n.includes('av5')) return 'profile'
  if (n.includes('notif')) return 'notifications'
  if (n.includes('sd') || n === 'shifts') return 'shifts'
  if (n.includes('staff') || n.includes('13') || n.includes('14')) return 'staffing'
  if (n.includes('st40') || n.includes('studio') || n.includes('resource')) return 'resources'
  if (n.includes('swap') || n.includes('pass') || n.includes('15') || n.includes('16')) return 'swaps'
  if (n.includes('live') || n.includes('v10')) return 'live'
  if (n.includes('r29') || n.includes('17') || n.includes('18') || n.includes('report')) return 'reports'
  if (n.includes('20') || n.includes('analytic')) return 'analytics'
  if (n.includes('s29') || n.includes('storage') || n.includes('file')) return 'storage'
  if (n.includes('cat') || n.includes('30')) return 'brand-catalog'
  if (n.includes('wf26') || n.includes('workforce')) return 'workforce'
  if (n.includes('dq') || n.includes('quality')) return 'data-quality'
  if (n.includes('p27') || n.includes('payroll')) return 'payroll'
  if (n.includes('p28') || n.includes('personal')) return 'my-payslip'
  if (n.includes('32') || n.includes('brand')) return 'brands'
  if (n.includes('33') || n.includes('platform')) return 'platforms'
  if (n.includes('34') || n.includes('campaign')) return 'campaigns'
  if (n.includes('35') || n.includes('audit')) return 'audit'
  if (n.includes('36') || n.includes('37') || n.includes('rule')) return 'rules'
  if (n.includes('39') || n.includes('maint')) return 'maintenance'
  if (n.includes('setting') || n.includes('config')) return 'settings'
  if (n.includes('cal') || n.includes('week') || n.includes('month') || n.includes('day') || n.includes('import')) return 'calendar'
  return 'shared-or-core'
}

const TARGET_ROUTES = [
  { id: '01-dashboard', label: 'Tổng quan', route: '/', navSelector: '[data-action="x-home"]' },
  { id: '02-profile', label: 'Hồ sơ', route: '/profile', navSelector: '[data-action="profile"]' },
  { id: '03-notifications', label: 'Thông báo', route: '/notifications', navSelector: '[data-action="notifications"]' },
  { id: '04-calendar', label: 'Lịch', route: '/calendar', navSelector: '[data-action="tab"][data-value="calendar"]' },
  { id: '05-shifts', label: 'Ca trực', route: '/shifts', navSelector: '[data-action="shifts"]' },
  { id: '06-open', label: 'Ca đang mở', route: '/calendar?tab=open', navSelector: '[data-action="tab"][data-value="open"]' },
  { id: '07-mine', label: 'Lịch trình của tôi', route: '/calendar?tab=mine', navSelector: '[data-action="tab"][data-value="mine"]' },
  { id: '08-registration', label: 'Đăng ký ca', route: '/staffing?tab=registration', navSelector: '[data-action="registration36"]' },
  { id: '09-staffing', label: 'Điều phối ca', route: '/staffing', navSelector: '[data-action="staffing"]' },
  { id: '10-resources', label: 'Điều phối Studio', route: '/resources', navSelector: '[data-z="nav"][data-v="resources"], [data-action="st40Open"]' },
  { id: '11-swaps', label: 'Đổi ca', route: '/swaps', navSelector: '[data-action="swap-center"]' },
  { id: '12-live', label: 'Trực tiếp', route: '/live', navSelector: '[data-action="page17"][data-value="live"]' },
  { id: '13-attendance', label: 'Chấm công', route: '/calendar?tab=attendance', navSelector: '[data-action="tab"][data-value="attendance"]' },
  { id: '14-reports', label: 'Báo cáo', route: '/reports', navSelector: '[data-action="page17"][data-value="reports"]' },
  { id: '15-analytics', label: 'Phân tích', route: '/analytics', navSelector: '[data-z="nav"][data-v="analytics"]' },
  { id: '16-storage', label: 'Kho file', route: '/storage', navSelector: '[data-z="nav"][data-v="storage"]' },
  { id: '17-brand-catalog', label: 'Danh mục sản phẩm', route: '/brand-catalog', navSelector: '[data-z="nav"][data-v="brand-catalog"]' },
  { id: '18-workforce', label: 'Hiệu suất nhân sự', route: '/workforce', navSelector: '[data-z="nav"][data-v="workforce"]' },
  { id: '19-data-quality', label: 'Chất lượng dữ liệu', route: '/data-quality', navSelector: '[data-z="nav"][data-v="data-quality"]' },
  { id: '20-staff', label: 'Danh bạ nhân sự', route: '/staff', navSelector: '[data-z="nav"][data-v="staff"]' },
  { id: '21-payroll', label: 'Bảng lương', route: '/payroll', navSelector: '[data-z="nav"][data-v="payroll"]' },
  { id: '22-my-payslip', label: 'Phiếu lương cá nhân', route: '/my-payslip', navSelector: '[data-z="nav"][data-v="payroll?tab=personal"]' },
  { id: '23-admin', label: 'Không gian quản trị', route: '/admin', navSelector: '[data-z="nav"][data-v="admin"]' },
  { id: '24-brands', label: 'Thương hiệu', route: '/brands', navSelector: '[data-z="nav"][data-v="brands"]' },
  { id: '25-platforms', label: 'Nền tảng', route: '/platforms', navSelector: '[data-z="nav"][data-v="platforms"]' },
  { id: '26-campaigns', label: 'Chiến dịch', route: '/campaigns', navSelector: '[data-z="nav"][data-v="campaigns"]' },
  { id: '27-audit', label: 'Lịch sử kiểm toán', route: '/audit', navSelector: '[data-z="nav"][data-v="audit"]' },
  { id: '28-rules', label: 'Quy tắc vận hành', route: '/rules', navSelector: '[data-z="nav"][data-v="rules"]' },
  { id: '29-maintenance', label: 'Bảo trì hệ thống', route: '/maintenance', navSelector: '[data-z="nav"][data-v="maintenance"]' },
  { id: '30-settings', label: 'Cài đặt', route: '/settings', navSelector: '[data-action="settings"]' },
]

async function crawlHtmlRuntime() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`file://${encodeURI(HTML_PATH).replace(/#/g, '%23')}`, { waitUntil: 'load' })
  await page.waitForTimeout(500)

  // Check sidebar elements present at runtime (Admin role)
  const sidebarItems = await page.evaluate(() => {
    return [...document.querySelectorAll('#rail .nav-item')].map(el => ({
      text: el.textContent?.trim() || '',
      tag: el.tagName,
      href: el.getAttribute('href'),
      dataAction: el.getAttribute('data-action'),
      dataValue: el.getAttribute('data-value'),
      dataZ: el.getAttribute('data-z'),
      dataV: el.getAttribute('data-v'),
    }))
  })

  const screenRecords = []
  const interactionRows = []

  for (const target of TARGET_ROUTES) {
    // Close any open modal first
    await page.evaluate(() => {
      const dlg = document.querySelector('dialog[open]')
      if (dlg && typeof dlg.close === 'function') dlg.close()
    })

    const locator = page.locator(`#rail ${target.navSelector}`).first()
    const count = await locator.count()
    let clicked = false
    let navHref = null
    if (count > 0) {
      navHref = await locator.getAttribute('href')
      if (!navHref) {
        await locator.click()
        await page.waitForTimeout(250)
        clicked = true
      }
    }

    let snapshot = { h1: '', subtitle: '', tabs: [], buttons: [], actions: [], tables: 0, charts: 0, screenState: '' }
    if (clicked) {
      snapshot = await page.evaluate(() => {
        const h1 = document.querySelector('#main h1, .heading h1')?.textContent?.trim() || ''
        const subtitle = document.querySelector('#subtitle')?.textContent?.trim() || ''
        const tabs = [...document.querySelectorAll('#tabs button, #tabs .tab')].map(b => ({
          text: b.textContent?.trim() || '',
          action: b.getAttribute('data-action'),
          value: b.getAttribute('data-value'),
          active: b.getAttribute('aria-selected') === 'true' || b.classList.contains('active'),
        }))
        const main = document.querySelector('#main')
        const btns = main
          ? [...main.querySelectorAll('button[data-action], button[data-z], a.btn')].map(b => ({
              text: b.textContent?.trim().slice(0, 60) || '',
              action: b.getAttribute('data-action') || b.getAttribute('data-z') || 'link',
              value: b.getAttribute('data-value') || b.getAttribute('data-v') || '',
            }))
          : []
        const tables = main ? main.querySelectorAll('table').length : 0
        const charts = main ? main.querySelectorAll('canvas, [_echarts_instance_]').length : 0
        return {
          h1,
          subtitle,
          tabs,
          buttons: btns.slice(0, 80),
          buttonCount: btns.length,
          tables,
          charts,
          screenState: window.state?.screen || '',
        }
      })

      for (const btn of snapshot.buttons) {
        interactionRows.push({
          screen: target.id,
          tab: snapshot.tabs.find(t => t.active)?.text || 'default',
          actionId: `${target.id}::${btn.action}${btn.value ? ':' + btn.value : ''}`,
          trigger: btn.text || `[${btn.action}]`,
          precondition: 'role=Admin',
          htmlExpectedBehavior: `Handler ${btn.action} (value=${btn.value}) on ${snapshot.h1 || target.label}`,
          reactActualBehavior: null,
          expectedState: null,
          actualState: null,
          screenshotEvidence: null,
          status: 'NOT RUN',
        })
      }
    }

    screenRecords.push(
      makeRecord({
        id: target.id,
        screen: target.label,
        route: target.route,
        component: snapshot.h1 || target.label,
        htmlLocation: target.navSelector,
        htmlHandler: navHref ? `external:${navHref}` : `screen:${snapshot.screenState || target.id}`,
        navFoundInSidebar: count > 0,
        clicked,
        navHref,
        heading: snapshot.h1,
        subtitle: snapshot.subtitle,
        tabs: snapshot.tabs,
        buttonCount: snapshot.buttonCount || 0,
        tableCount: snapshot.tables,
        chartCount: snapshot.charts,
      }),
    )
  }

  // Also test Calendar's 7 tabs and extra screens
  const calBtn = page.locator('#rail [data-action="tab"][data-value="calendar"]').first()
  if ((await calBtn.count()) > 0) {
    await calBtn.click()
    await page.waitForTimeout(200)
  }
  const calendarTabSnapshots = []
  for (const tabKey of ['calendar', 'open', 'mine', 'attendance', 'notes', 'import', 'history']) {
    await page.evaluate(k => {
      if (typeof window.state === 'object') {
        window.state.screen = 'calendar'
        window.state.tab = k
        if (typeof window.render === 'function') window.render()
      }
    }, tabKey)
    await page.waitForTimeout(150)
    const tabInfo = await page.evaluate(k => {
      const btns = [...document.querySelectorAll('#content button[data-action]')].map(b => ({
        text: b.textContent?.trim().slice(0, 60) || '',
        action: b.getAttribute('data-action'),
        value: b.getAttribute('data-value') || '',
      }))
      return { tab: k, buttonCount: btns.length, sampleActions: btns.slice(0, 25) }
    }, tabKey)
    calendarTabSnapshots.push(tabInfo)
  }

  await browser.close()
  return { sidebarItems, screenRecords, calendarTabSnapshots, interactionRows }
}

async function main() {
  const buf = fs.readFileSync(HTML_PATH)
  const sha = createHash('sha256').update(buf).digest('hex')
  assert.equal(sha, EXPECTED_SHA256, `Unexpected HTML SHA256: ${sha}`)

  const html = buf.toString('utf8')
  const lines = html.splitlines ? html.splitlines() : html.split(/\r?\n/)

  ensureDir(INVENTORY_DIR)

  const styleBlocks = parseStyleBlocks(lines)
  const cssInv = extractCssInventory(styleBlocks)
  fs.writeFileSync(path.join(INVENTORY_DIR, 'css-inventory.json'), JSON.stringify(cssInv, null, 2))

  const parsed = parseScriptInventory(lines)
  fs.writeFileSync(path.join(INVENTORY_DIR, 'component-inventory.json'), JSON.stringify(parsed.componentInventory, null, 2))
  fs.writeFileSync(path.join(INVENTORY_DIR, 'action-inventory.json'), JSON.stringify(parsed.actionInventory, null, 2))
  fs.writeFileSync(path.join(INVENTORY_DIR, 'state-inventory.json'), JSON.stringify(parsed.stateInventory, null, 2))
  fs.writeFileSync(path.join(INVENTORY_DIR, 'demo-data-inventory.json'), JSON.stringify(parsed.demoDataInventory, null, 2))

  const crawled = await crawlHtmlRuntime()
  fs.writeFileSync(
    path.join(INVENTORY_DIR, 'screen-inventory.json'),
    JSON.stringify(
      {
        meta: {
          htmlSha256: EXPECTED_SHA256,
          sidebarItemCount: crawled.sidebarItems.length,
          crawledScreens: crawled.screenRecords.length,
        },
        sidebarItems: crawled.sidebarItems,
        screens: crawled.screenRecords,
        calendarTabs: crawled.calendarTabSnapshots,
      },
      null,
      2,
    ),
  )
  fs.writeFileSync(
    path.join(INVENTORY_DIR, 'interaction-parity-matrix.json'),
    JSON.stringify(
      {
        meta: {
          htmlSha256: EXPECTED_SHA256,
          totalCrawledInteractions: crawled.interactionRows.length,
        },
        rows: crawled.interactionRows,
      },
      null,
      2,
    ),
  )

  console.log('=== PHASE 0 INVENTORY COMPLETE ===')
  console.log('CSS blocks:', cssInv.blocks.length, 'Vars:', cssInv.meta.cssVariableCount, 'Selectors:', cssInv.meta.uniqueSelectorCount)
  console.log('Top-level FNs:', parsed.componentInventory.meta.uniqueEffectiveFunctions, 'Redefined:', parsed.componentInventory.meta.redefinedFunctions.length)
  console.log('Static actions:', parsed.actionInventory.meta.staticActionTriggerCount, 'Listeners:', parsed.actionInventory.meta.globalEventListenerCount)
  console.log('Sidebar items:', crawled.sidebarItems.length, 'Screens crawled:', crawled.screenRecords.filter(s => s.clicked).length, '/', crawled.screenRecords.length)
  console.log('Interaction rows seeded:', crawled.interactionRows.length)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
