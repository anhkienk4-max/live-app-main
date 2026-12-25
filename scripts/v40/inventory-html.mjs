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
const CONTRACT_DOCS_DIR = path.join(process.cwd(), 'docs', 'v40-frontend', 'contracts')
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
    const cleaned = block.css.replace(/\/\*[\s\S]*?\*\//g, '')
    for (const part of cleaned.split('}')) {
      const brace = part.lastIndexOf('{')
      if (brace < 0) continue
      const selRaw = part.slice(0, brace).trim()
      if (!selRaw || selRaw.startsWith('@keyframes') || selRaw.startsWith('@font-face')) continue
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
  const start = 3282
  const end = 28399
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
  { id: '01-dashboard', contractId: 'V40-MOD-01', label: 'Tổng quan', route: '/', navSelector: '[data-action="x-home"]' },
  { id: '02-profile', contractId: 'V40-MOD-02', label: 'Hồ sơ', route: '/profile', navSelector: '[data-action="profile"]' },
  { id: '03-notifications', contractId: 'V40-MOD-03', label: 'Thông báo', route: '/notifications', navSelector: '[data-action="notifications"]' },
  { id: '04-calendar', contractId: 'V40-MOD-04', label: 'Lịch', route: '/calendar', navSelector: '[data-action="tab"][data-value="calendar"]' },
  { id: '05-shifts', contractId: 'V40-MOD-05', label: 'Ca trực', route: '/shifts', navSelector: '[data-action="shifts"]' },
  { id: '06-open', contractId: 'V40-MOD-06', label: 'Ca đang mở', route: '/calendar?tab=open', navSelector: '[data-action="tab"][data-value="open"]' },
  { id: '07-mine', contractId: 'V40-MOD-07', label: 'Lịch trình của tôi', route: '/calendar?tab=mine', navSelector: '[data-action="tab"][data-value="mine"]' },
  { id: '08-registration', contractId: 'V40-MOD-08', label: 'Đăng ký ca', route: '/staffing?tab=registration', navSelector: '[data-action="registration36"]' },
  { id: '09-staffing', contractId: 'V40-MOD-09', label: 'Điều phối ca', route: '/staffing', navSelector: '[data-action="staffing"]' },
  { id: '10-resources', contractId: 'V40-MOD-10', label: 'Điều phối Studio', route: '/resources', navSelector: '[data-z="nav"][data-v="resources"], [data-action="st40Open"]' },
  { id: '11-swaps', contractId: 'V40-MOD-11', label: 'Đổi ca', route: '/swaps', navSelector: '[data-action="swap-center"]' },
  { id: '12-live', contractId: 'V40-MOD-12', label: 'Trực tiếp', route: '/live', navSelector: '[data-action="page17"][data-value="live"]' },
  { id: '13-attendance', contractId: 'V40-MOD-13', label: 'Chấm công', route: '/calendar?tab=attendance', navSelector: '[data-action="tab"][data-value="attendance"]' },
  { id: '14-reports', contractId: 'V40-MOD-14', label: 'Báo cáo', route: '/reports', navSelector: '[data-action="page17"][data-value="reports"]' },
  { id: '15-analytics', contractId: 'V40-MOD-15', label: 'Phân tích', route: '/analytics', navSelector: '[data-z="nav"][data-v="analytics"]' },
  { id: '16-storage', contractId: 'V40-MOD-16', label: 'Kho file', route: '/storage', navSelector: '[data-z="nav"][data-v="storage"]' },
  { id: '17-brand-catalog', contractId: 'V40-MOD-17', label: 'Danh mục sản phẩm', route: '/brand-catalog', navSelector: '[data-z="nav"][data-v="brand-catalog"]' },
  { id: '18-workforce', contractId: 'V40-MOD-18', label: 'Hiệu suất nhân sự', route: '/workforce', navSelector: '[data-z="nav"][data-v="workforce"]' },
  { id: '19-data-quality', contractId: 'V40-MOD-19', label: 'Chất lượng dữ liệu', route: '/data-quality', navSelector: '[data-z="nav"][data-v="data-quality"]' },
  { id: '20-staff', contractId: 'V40-MOD-20', label: 'Danh bạ nhân sự', route: '/staff', navSelector: '[data-z="nav"][data-v="staff"]' },
  { id: '21-payroll', contractId: 'V40-MOD-21', label: 'Bảng lương', route: '/payroll', navSelector: '[data-z="nav"][data-v="payroll"]' },
  { id: '22-my-payslip', contractId: 'V40-MOD-22', label: 'Phiếu lương cá nhân', route: '/my-payslip', navSelector: '[data-z="nav"][data-v="payroll?tab=personal"]' },
  { id: '23-admin', contractId: 'V40-MOD-23', label: 'Không gian quản trị', route: '/admin', navSelector: '[data-z="nav"][data-v="admin"]' },
  { id: '24-brands', contractId: 'V40-MOD-24', label: 'Thương hiệu', route: '/brands', navSelector: '[data-z="nav"][data-v="brands"]' },
  { id: '25-platforms', contractId: 'V40-MOD-25', label: 'Nền tảng', route: '/platforms', navSelector: '[data-z="nav"][data-v="platforms"]' },
  { id: '26-campaigns', contractId: 'V40-MOD-26', label: 'Chiến dịch', route: '/campaigns', navSelector: '[data-z="nav"][data-v="campaigns"]' },
  { id: '27-audit', contractId: 'V40-MOD-27', label: 'Lịch sử kiểm toán', route: '/audit', navSelector: '[data-z="nav"][data-v="audit"]' },
  { id: '28-rules', contractId: 'V40-MOD-28', label: 'Quy tắc vận hành', route: '/rules', navSelector: '[data-z="nav"][data-v="rules"]' },
  { id: '29-maintenance', contractId: 'V40-MOD-29', label: 'Bảo trì hệ thống', route: '/maintenance', navSelector: '[data-z="nav"][data-v="maintenance"]' },
  { id: '30-settings', contractId: 'V40-MOD-30', label: 'Cài đặt', route: '/settings', navSelector: '[data-action="settings"]' },
]

function sanitizeKeyPart(raw) {
  return String(raw || 'ACTION')
    .trim()
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase() || 'ACTION'
}

function resolveContractIdForScreen(screenId) {
  if (!screenId || screenId === '00-shell') return 'V40-MOD-00'
  return TARGET_ROUTES.find(r => r.id === screenId)?.contractId || 'V40-MOD-00'
}

function inferActionKind(handler, label) {
  const h = (handler || '').toLowerCase()
  const l = (label || '').toLowerCase()
  if (h.includes('role') || h.includes('demo') || h.includes('density')) return 'UI_ONLY'
  if (h.includes('nav') || h.includes('tab') || h.includes('x-home') || h.includes('profile') || h.includes('settings') || h.includes('open') || h.includes('goto')) return 'NAVIGATION'
  if (h.includes('delete') || h.includes('remove') || l.includes('xóa')) return 'DELETE'
  if (h.includes('approve') || l.includes('duyệt')) return 'APPROVE'
  if (h.includes('reject') || l.includes('từ chối')) return 'REJECT'
  if (h.includes('assign') || l.includes('gán') || l.includes('phân bổ')) return 'ASSIGN'
  if (h.includes('import') || l.includes('import')) return 'IMPORT'
  if (h.includes('export') || l.includes('xuất')) return 'EXPORT'
  if (h.includes('upload') || h.includes('pick-proof') || h.includes('camera')) return 'UPLOAD'
  if (h.includes('download') || l.includes('tải')) return 'DOWNLOAD'
  if (h.includes('batch') || h.includes('bulk')) return 'BULK_ACTION'
  if (h.includes('edit') || h.includes('create') || h.includes('add') || l.includes('tạo') || l.includes('mới')) return 'CREATE'
  if (h.includes('save') || h.includes('update') || h.includes('lock') || h.includes('toggle') || h.includes('clock')) return 'UPDATE'
  return 'READ'
}

function inferReactMapping(contractId, actionSlug) {
  if (contractId === 'V40-MOD-00') {
    if (actionSlug.includes('ROLE')) return { reactHandler: 'V40AppShell / V40Topbar.switchRole', dataSourceMethod: 'demoControls.switchRole' }
    if (actionSlug.includes('RESET')) return { reactHandler: 'V40AppShell / V40Topbar.resetDemo', dataSourceMethod: 'demoControls.resetDemo' }
    if (actionSlug.includes('LANG')) return { reactHandler: 'V40Topbar.setLanguage', dataSourceMethod: 'setUiPreferences' }
    if (actionSlug.includes('DENSITY')) return { reactHandler: 'V40Topbar.setDensity', dataSourceMethod: 'setUiPreferences' }
    if (actionSlug.includes('SEARCH') || actionSlug.includes('CTRL_K')) return { reactHandler: 'V40CommandPalette.open', dataSourceMethod: 'listAllScopedShifts' }
    if (actionSlug.includes('QUICK_ALL')) return { reactHandler: 'V40Topbar.markAllRead', dataSourceMethod: 'markAllNotificationsRead' }
    return { reactHandler: `V40AppShell.${actionSlug.toLowerCase()}`, dataSourceMethod: 'getSession' }
  }
  const byMod = {
    'V40-MOD-01': 'getDashboardSummary',
    'V40-MOD-02': 'updateOwnProfile',
    'V40-MOD-03': 'listNotifications',
    'V40-MOD-04': 'listShifts',
    'V40-MOD-05': 'listAllScopedShifts',
    'V40-MOD-06': 'listShifts',
    'V40-MOD-07': 'listShifts',
    'V40-MOD-08': 'registerForShift',
    'V40-MOD-09': 'assignStaffToShift',
    'V40-MOD-10': 'upsertStudioBooking',
    'V40-MOD-11': 'transitionSwapRequest',
    'V40-MOD-12': 'transitionLiveStatus',
    'V40-MOD-13': 'recordAttendanceAction',
    'V40-MOD-14': 'saveReportDraft',
    'V40-MOD-15': 'listReports',
    'V40-MOD-16': 'storage.uploadFile',
    'V40-MOD-17': 'upsertProductSku',
    'V40-MOD-18': 'reviewWorkforceIncident',
    'V40-MOD-19': 'resolveDataQualityCheck',
    'V40-MOD-20': 'updateStaffRole',
    'V40-MOD-21': 'togglePayrollPeriodLock',
    'V40-MOD-22': 'listPayrollLines',
    'V40-MOD-23': 'getDashboardSummary',
    'V40-MOD-24': 'upsertBrand',
    'V40-MOD-25': 'upsertPlatform',
    'V40-MOD-26': 'upsertCampaign',
    'V40-MOD-27': 'listAuditLogs',
    'V40-MOD-28': 'toggleRule',
    'V40-MOD-29': 'toggleMaintenanceLock',
    'V40-MOD-30': 'updateSettings',
  }
  return {
    reactHandler: `V40Screen.${actionSlug.toLowerCase()}`,
    dataSourceMethod: byMod[contractId] || 'getSession',
  }
}

async function crawlHtmlRuntime() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`file://${encodeURI(HTML_PATH).replace(/#/g, '%23')}`, { waitUntil: 'load' })
  await page.waitForTimeout(500)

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

  const rawOccurrences = []
  const screenSummaryById = new Map()
  const roles = ['Admin', 'Leader', 'Member']

  const pushOccurrence = occ => {
    rawOccurrences.push(occ)
  }

  for (const role of roles) {
    // Switch HTML role via real UI role switcher modal
    if (role !== 'Admin') {
      await page.evaluate(r => {
        const dlg = document.querySelector('dialog[open]')
        if (dlg && typeof dlg.close === 'function') dlg.close()
        const accBtn = document.querySelector('#top [data-action="quick-account"], #rail [data-action="quick-account"]')
        if (accBtn) accBtn.click()
        const roleMenuBtn = document.querySelector('[data-action="role"]')
        if (roleMenuBtn) roleMenuBtn.click()
        const roleBtn = [...document.querySelectorAll('dialog[open] button')].find(
          b => b.getAttribute('data-value') === r || (b.textContent || '').trim().startsWith(r),
        )
        if (roleBtn) roleBtn.click()
      }, role)
      await page.waitForTimeout(160)
    }

    // 1. Topbar & Shell actions
    const topActions = await page.evaluate(() => {
      const els = [...document.querySelectorAll('#top button, #top select, #rail .nav-item, #rail .av5-rail-account')]
      return els.map(el => ({
        text: el.textContent?.trim().slice(0, 60) || el.getAttribute('aria-label') || '',
        action: el.getAttribute('data-action') || el.getAttribute('data-z') || el.getAttribute('data-lang36') ? (el.getAttribute('data-action') || el.getAttribute('data-z') || 'lang36') : (el.tagName === 'SELECT' ? 'density' : 'nav'),
        value: el.getAttribute('data-value') || el.getAttribute('data-v') || '',
        surface: el.closest('#rail') ? 'sidebar' : 'screen',
      }))
    })
    for (const btn of topActions) {
      pushOccurrence({
        screenId: '00-shell',
        tab: 'header',
        role,
        surface: btn.surface,
        trigger: btn.text || `[${btn.action}]`,
        actionKey: `${btn.action}${btn.value ? `_${btn.value}` : ''}`,
        htmlHandler: `${btn.action}${btn.value ? `:${btn.value}` : ''}`,
      })
    }

    // 2. Shell popovers (notifications + account)
    for (const popAction of ['quick-notify', 'quick-account']) {
      await page.evaluate(act => {
        const b = document.querySelector(`#top [data-action="${act}"]`)
        if (b) b.click()
      }, popAction)
      await page.waitForTimeout(100)
      const popBtns = await page.evaluate(() => {
        return [...document.querySelectorAll('.av5-shell-pop button, .av5-shell-pop a')].map(b => ({
          text: b.textContent?.trim().slice(0, 60) || b.getAttribute('aria-label') || '',
          action: b.getAttribute('data-action') || 'link',
          value: b.getAttribute('data-value') || '',
        }))
      })
      for (const btn of popBtns) {
        pushOccurrence({
          screenId: '00-shell',
          tab: popAction,
          role,
          surface: 'popover',
          trigger: btn.text || `[${btn.action}]`,
          actionKey: `${btn.action}${btn.value ? `_${btn.value}` : ''}`,
          htmlHandler: `${btn.action}${btn.value ? `:${btn.value}` : ''}`,
        })
      }
      await page.evaluate(() => {
        if (typeof window.closeShellPopover === 'function') window.closeShellPopover()
      })
    }

    // 3. Global Search (Ctrl+K) + Keyboard Escape
    await page.keyboard.press('Control+KeyK')
    await page.waitForTimeout(120)
    const searchBtns = await page.evaluate(() => {
      const dlg = document.querySelector('dialog[open]')
      if (!dlg) return []
      return [...dlg.querySelectorAll('button, input')].slice(0, 20).map(b => ({
        text: b.textContent?.trim().slice(0, 60) || b.getAttribute('placeholder') || b.getAttribute('aria-label') || 'search-input',
        action: b.getAttribute('data-action') || b.getAttribute('name') || 'global-search-input',
        value: b.getAttribute('data-value') || '',
      }))
    })
    for (const btn of searchBtns) {
      pushOccurrence({
        screenId: '00-shell',
        tab: 'global-search',
        role,
        surface: 'keyboard',
        trigger: btn.text,
        actionKey: `${btn.action}${btn.value ? `_${btn.value}` : ''}`,
        htmlHandler: `${btn.action}${btn.value ? `:${btn.value}` : ''}`,
      })
    }
    await page.keyboard.press('Escape')
    await page.waitForTimeout(80)

    // 4. All 30 screens under this role
    for (const target of TARGET_ROUTES) {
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
          await page.waitForTimeout(160)
          clicked = true
        }
      }

      if (clicked) {
        const snapshot = await page.evaluate(() => {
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
            ? [...main.querySelectorAll('button[data-action], button[data-z], a.btn, [data-z="nav"], [draggable="true"], [data-st40-drag]')].map(b => ({
                text: b.textContent?.trim().slice(0, 60) || b.getAttribute('aria-label') || '',
                action: b.getAttribute('data-action') || b.getAttribute('data-z') || (b.hasAttribute('draggable') ? 'drag-item' : 'link'),
                value: b.getAttribute('data-value') || b.getAttribute('data-v') || '',
                isDrag: b.hasAttribute('draggable') || b.hasAttribute('data-st40-drag'),
              }))
            : []
          const tables = main ? main.querySelectorAll('table').length : 0
          const charts = main ? main.querySelectorAll('canvas, [_echarts_instance_]').length : 0
          return {
            h1,
            subtitle,
            tabs,
            buttons: btns.slice(0, 90),
            buttonCount: btns.length,
            tables,
            charts,
            screenState: window.state?.screen || '',
          }
        })

        for (const btn of snapshot.buttons) {
          pushOccurrence({
            screenId: target.id,
            tab: snapshot.tabs.find(t => t.active)?.text || 'default',
            role,
            surface: btn.isDrag ? 'drag_drop' : 'screen',
            trigger: btn.text || `[${btn.action}]`,
            actionKey: `${btn.action}${btn.value ? `_${btn.value}` : ''}`,
            htmlHandler: `${btn.action}${btn.value ? `:${btn.value}` : ''}`,
          })
        }

        if (role === 'Admin') {
          screenSummaryById.set(
            target.id,
            makeRecord({
              id: target.id,
              contractId: target.contractId,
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
      } else if (role === 'Admin' && !screenSummaryById.has(target.id)) {
        screenSummaryById.set(
          target.id,
          makeRecord({
            id: target.id,
            contractId: target.contractId,
            screen: target.label,
            route: target.route,
            component: target.label,
            htmlLocation: target.navSelector,
            htmlHandler: 'not-found',
            navFoundInSidebar: count > 0,
            clicked: false,
            navHref,
            heading: '',
            subtitle: '',
            tabs: [],
            buttonCount: 0,
            tableCount: 0,
            chartCount: 0,
          }),
        )
      }
    }
  }

  // Switch back to Admin for deep modal/drawer/tab/bulk/mobile crawl
  await page.evaluate(() => {
    const dlg = document.querySelector('dialog[open]')
    if (dlg && typeof dlg.close === 'function') dlg.close()
    const accBtn = document.querySelector('#top [data-action="quick-account"], #rail [data-action="quick-account"]')
    if (accBtn) accBtn.click()
    const roleMenuBtn = document.querySelector('[data-action="role"]')
    if (roleMenuBtn) roleMenuBtn.click()
    const adminBtn = [...document.querySelectorAll('dialog[open] button')].find(
      b => b.getAttribute('data-value') === 'Admin' || (b.textContent || '').trim().startsWith('Admin'),
    )
    if (adminBtn) adminBtn.click()
    const calBtn = document.querySelector('#rail [data-action="tab"][data-value="calendar"]')
    if (calBtn) calBtn.click()
  })
  await page.waitForTimeout(180)

  // Calendar 7 tabs & views
  const calendarTabSnapshots = []
  for (const tabKey of ['calendar', 'open', 'mine', 'attendance', 'notes', 'import', 'history']) {
    await page.evaluate(k => {
      const tabBtn = document.querySelector(`#tabs [data-action="tab"][data-value="${k}"], #rail [data-action="tab"][data-value="${k}"]`)
      if (tabBtn) tabBtn.click()
    }, tabKey)
    await page.waitForTimeout(120)
    const tabInfo = await page.evaluate(k => {
      const btns = [...document.querySelectorAll('#content button[data-action]')].map(b => ({
        text: b.textContent?.trim().slice(0, 60) || b.getAttribute('aria-label') || '',
        action: b.getAttribute('data-action'),
        value: b.getAttribute('data-value') || '',
      }))
      return { tab: k, buttonCount: btns.length, sampleActions: btns.slice(0, 40) }
    }, tabKey)
    calendarTabSnapshots.push(tabInfo)
    for (const btn of tabInfo.sampleActions) {
      pushOccurrence({
        screenId: tabKey === 'open' ? '06-open' : tabKey === 'mine' ? '07-mine' : tabKey === 'attendance' ? '13-attendance' : '04-calendar',
        tab: tabKey,
        role: 'Admin',
        surface: 'tab',
        trigger: btn.text || `[${btn.action}]`,
        actionKey: `${btn.action}${btn.value ? `_${btn.value}` : ''}`,
        htmlHandler: `${btn.action}${btn.value ? `:${btn.value}` : ''}`,
      })
    }
  }

  // Bulk selection state (post-mutation / selection strip)
  await page.evaluate(() => {
    const calTab = document.querySelector('#tabs [data-action="tab"][data-value="calendar"], #rail [data-action="tab"][data-value="calendar"]')
    if (calTab) calTab.click()
    const tableBtn = document.querySelector('[data-action="view"][data-value="table"]')
    if (tableBtn) tableBtn.click()
  })
  await page.waitForTimeout(120)
  await page.evaluate(() => {
    const box = document.querySelector('[data-select-shift]')
    if (box) {
      box.checked = true
      box.dispatchEvent(new Event('change', { bubbles: true }))
    }
  })
  await page.waitForTimeout(100)
  const bulkBtns = await page.evaluate(() => {
    return [...document.querySelectorAll('#bulk-strip button[data-action], #content .bulk-strip button[data-action]')].map(b => ({
      text: b.textContent?.trim().slice(0, 60) || '',
      action: b.getAttribute('data-action'),
      value: b.getAttribute('data-value') || '',
    }))
  })
  for (const btn of bulkBtns) {
    pushOccurrence({
      screenId: '04-calendar',
      tab: 'table',
      role: 'Admin',
      surface: 'bulk_bar',
      trigger: btn.text || `[${btn.action}]`,
      actionKey: `${btn.action}${btn.value ? `_${btn.value}` : ''}`,
      htmlHandler: `${btn.action}${btn.value ? `:${btn.value}` : ''}`,
    })
  }

  // Modal L1 & Shift Detail Drawer + all 6 tabs + L2 modals
  for (const modalAction of ['edit', 'repeat', 'review', 'export']) {
    await page.evaluate(act => {
      const b = document.querySelector(`[data-action="${act}"]`)
      if (b) b.click()
    }, modalAction)
    await page.waitForTimeout(120)
    const modalBtns = await page.evaluate(() => {
      const dlg = document.querySelector('dialog[open]')
      if (!dlg) return []
      return [...dlg.querySelectorAll('button[data-action], button[type="submit"]')].slice(0, 40).map(b => ({
        text: b.textContent?.trim().slice(0, 60) || b.getAttribute('aria-label') || '',
        action: b.getAttribute('data-action') || 'submit',
        value: b.getAttribute('data-value') || '',
      }))
    })
    for (const btn of modalBtns) {
      pushOccurrence({
        screenId: '04-calendar',
        tab: `modal:${modalAction}`,
        role: 'Admin',
        surface: 'modal_l1',
        trigger: btn.text || `[${btn.action}]`,
        actionKey: `${btn.action}${btn.value ? `_${btn.value}` : ''}`,
        htmlHandler: `${btn.action}${btn.value ? `:${btn.value}` : ''}`,
      })
    }
    await page.evaluate(() => {
      const dlg = document.querySelector('dialog[open]')
      if (dlg && typeof dlg.close === 'function') dlg.close()
    })
  }

  // Open Shift Detail Drawer & crawl all 6 drawer tabs + L2 modals
  await page.evaluate(() => {
    const first = document.querySelector('[data-action="shift"]')
    if (first) first.click()
  })
  await page.waitForTimeout(120)
  for (const detailTab of ['summary', 'staff', 'detail', 'attendance', 'notes', 'report']) {
    await page.evaluate(dt => {
      const btn = document.querySelector(`dialog[open] [data-action="detail-tab"][data-value="${dt}"]`)
      if (btn) btn.click()
    }, detailTab)
    await page.waitForTimeout(100)
    const drawerBtns = await page.evaluate(() => {
      const dlg = document.querySelector('dialog[open]')
      if (!dlg) return []
      return [...dlg.querySelectorAll('button[data-action], button[type="submit"]')].slice(0, 40).map(b => ({
        text: b.textContent?.trim().slice(0, 60) || b.getAttribute('aria-label') || '',
        action: b.getAttribute('data-action') || 'submit',
        value: b.getAttribute('data-value') || '',
      }))
    })
    for (const btn of drawerBtns) {
      pushOccurrence({
        screenId: '05-shifts',
        tab: `drawer:${detailTab}`,
        role: 'Admin',
        surface: 'drawer',
        trigger: btn.text || `[${btn.action}]`,
        actionKey: `${btn.action}${btn.value ? `_${btn.value}` : ''}`,
        htmlHandler: `${btn.action}${btn.value ? `:${btn.value}` : ''}`,
      })
    }
  }
  // Open L2 modal from drawer (`status-edit` & `remove-shift`)
  for (const l2Act of ['status-edit', 'remove-shift']) {
    await page.evaluate(act => {
      const b = document.querySelector(`dialog[open] [data-action="${act}"]`)
      if (b) b.click()
    }, l2Act)
    await page.waitForTimeout(100)
    const l2Btns = await page.evaluate(() => {
      const dlg = document.querySelector('dialog[open]')
      if (!dlg) return []
      return [...dlg.querySelectorAll('button[data-action], button[type="submit"]')].slice(0, 20).map(b => ({
        text: b.textContent?.trim().slice(0, 60) || b.getAttribute('aria-label') || '',
        action: b.getAttribute('data-action') || 'submit',
        value: b.getAttribute('data-value') || '',
      }))
    })
    for (const btn of l2Btns) {
      pushOccurrence({
        screenId: '05-shifts',
        tab: `modal_l2:${l2Act}`,
        role: 'Admin',
        surface: 'modal_l2',
        trigger: btn.text || `[${btn.action}]`,
        actionKey: `${btn.action}${btn.value ? `_${btn.value}` : ''}`,
        htmlHandler: `${btn.action}${btn.value ? `:${btn.value}` : ''}`,
      })
    }
  }

  // Mobile 390px crawl (3-dot calendar-more + bottom nav)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(() => {
    const dlg = document.querySelector('dialog[open]')
    if (dlg && typeof dlg.close === 'function') dlg.close()
    const calTab = document.querySelector('#rail [data-action="tab"][data-value="calendar"]')
    if (calTab) calTab.click()
  })
  await page.waitForTimeout(120)
  const mobileNavBtns = await page.evaluate(() => {
    return [...document.querySelectorAll('#mobileNav button')].map(b => ({
      text: b.textContent?.trim().slice(0, 60) || '',
      action: b.getAttribute('data-action') || 'mobile-nav',
      value: b.getAttribute('data-value') || '',
    }))
  })
  for (const btn of mobileNavBtns) {
    pushOccurrence({
      screenId: '00-shell',
      tab: 'mobile-nav',
      role: 'Admin',
      surface: 'mobile_nav',
      trigger: btn.text || `[${btn.action}]`,
      actionKey: `${btn.action}${btn.value ? `_${btn.value}` : ''}`,
      htmlHandler: `${btn.action}${btn.value ? `:${btn.value}` : ''}`,
    })
  }
  await page.evaluate(() => {
    const more = document.querySelector('[data-action="calendar-actions"]')
    if (more) more.click()
  })
  await page.waitForTimeout(100)
  const mobileMenuBtns = await page.evaluate(() => {
    const dlg = document.querySelector('dialog[open]')
    if (!dlg) return []
    return [...dlg.querySelectorAll('button[data-action]')].map(b => ({
      text: b.textContent?.trim().slice(0, 60) || '',
      action: b.getAttribute('data-action'),
      value: b.getAttribute('data-value') || '',
    }))
  })
  for (const btn of mobileMenuBtns) {
    pushOccurrence({
      screenId: '04-calendar',
      tab: 'calendar-actions-390',
      role: 'Admin',
      surface: 'mobile_menu',
      trigger: btn.text || `[${btn.action}]`,
      actionKey: `${btn.action}${btn.value ? `_${btn.value}` : ''}`,
      htmlHandler: `${btn.action}${btn.value ? `:${btn.value}` : ''}`,
    })
  }

  await browser.close()

  // Preserve any existing matrix statuses/evidence if matrix already exists
  const matrixPath = path.join(INVENTORY_DIR, 'interaction-parity-matrix.json')
  const prevByKey = new Map()
  if (fs.existsSync(matrixPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(matrixPath, 'utf8'))
      for (const row of prev.rows || []) {
        const k = `${row.contractId || ''}|${row.screen}|${row.role || row.precondition}|${row.surface || 'screen'}|${row.actionId}|${row.trigger}`
        prevByKey.set(k, row)
      }
    } catch {
      // ignore parse errors on old format
    }
  }

  // Deduplicate exact identical placement keys while building canonical Action IDs & unique occurrence IDs
  const seenPlacements = new Set()
  const occurrenceRows = []
  const canonicalActionsMap = new Map()
  let occSeq = 0

  for (const raw of rawOccurrences) {
    const contractId = resolveContractIdForScreen(raw.screenId)
    const slug = sanitizeKeyPart(raw.actionKey)
    const actionId = `${contractId}.${slug}`
    const placementKey = `${contractId}|${raw.screenId}|${raw.tab}|${raw.role}|${raw.surface}|${actionId}|${raw.trigger}`
    if (seenPlacements.has(placementKey)) continue
    seenPlacements.add(placementKey)

    occSeq += 1
    const occurrenceId = `OCC-${String(occSeq).padStart(4, '0')}`
    const scenarioId = `SCN-${contractId}-${sanitizeKeyPart(raw.role)}-${sanitizeKeyPart(raw.surface)}-${String(occSeq).padStart(4, '0')}`
    const testCaseId = `TC-${contractId}-${slug.slice(0, 32)}`
    const { reactHandler, dataSourceMethod } = inferReactMapping(contractId, slug)
    const actionKind = inferActionKind(raw.htmlHandler, raw.trigger)

    const prevKey = `${contractId}|${raw.screenId}|${raw.role}|${raw.surface}|${actionId}|${raw.trigger}`
    const prev = prevByKey.get(prevKey)

    const row = {
      occurrenceId,
      actionId,
      scenarioId,
      contractId,
      testCaseId,
      screen: raw.screenId,
      tab: raw.tab,
      role: raw.role,
      surface: raw.surface,
      actionKind,
      trigger: raw.trigger,
      htmlHandler: raw.htmlHandler,
      reactHandler,
      dataSourceMethod,
      precondition: `role=${raw.role}, surface=${raw.surface}`,
      htmlExpectedBehavior: `Handler ${raw.htmlHandler} on ${raw.screenId} (${raw.tab})`,
      reactActualBehavior: prev?.reactActualBehavior ?? null,
      expectedState: prev?.expectedState ?? null,
      actualState: prev?.actualState ?? null,
      screenshotEvidence: prev?.screenshotEvidence ?? null,
      status: prev?.status ?? 'NOT RUN',
    }
    occurrenceRows.push(row)

    if (!canonicalActionsMap.has(actionId)) {
      canonicalActionsMap.set(actionId, {
        actionId,
        contractId,
        screen: raw.screenId,
        actionKind,
        htmlHandler: raw.htmlHandler,
        reactHandler,
        dataSourceMethod,
        testCaseId,
        roles: [raw.role],
        surfaces: [raw.surface],
        triggers: [raw.trigger],
        occurrenceIds: [occurrenceId],
        scenarioIds: [scenarioId],
        occurrenceCount: 1,
        status: prev?.status ?? 'NOT RUN',
      })
    } else {
      const entry = canonicalActionsMap.get(actionId)
      if (!entry.roles.includes(raw.role)) entry.roles.push(raw.role)
      if (!entry.surfaces.includes(raw.surface)) entry.surfaces.push(raw.surface)
      if (!entry.triggers.includes(raw.trigger) && entry.triggers.length < 10) entry.triggers.push(raw.trigger)
      entry.occurrenceIds.push(occurrenceId)
      entry.scenarioIds.push(scenarioId)
      entry.occurrenceCount += 1
    }
  }

  const canonicalActions = [...canonicalActionsMap.values()].sort((a, b) => a.actionId.localeCompare(b.actionId))
  const byRole = {
    Admin: occurrenceRows.filter(r => r.role === 'Admin').length,
    Leader: occurrenceRows.filter(r => r.role === 'Leader').length,
    Member: occurrenceRows.filter(r => r.role === 'Member').length,
  }
  const bySurface = {}
  for (const r of occurrenceRows) {
    bySurface[r.surface] = (bySurface[r.surface] || 0) + 1
  }

  const screenRecords = TARGET_ROUTES.map(r => screenSummaryById.get(r.id)).filter(Boolean)

  return {
    sidebarItems,
    screenRecords,
    calendarTabSnapshots,
    occurrenceRows,
    canonicalActions,
    stats: {
      uniqueActionCount: canonicalActions.length,
      totalOccurrenceCount: occurrenceRows.length,
      byRole,
      bySurface,
    },
  }
}

async function main() {
  const buf = fs.readFileSync(HTML_PATH)
  const sha = createHash('sha256').update(buf).digest('hex')
  assert.equal(sha, EXPECTED_SHA256, `Unexpected HTML SHA256: ${sha}`)

  const html = buf.toString('utf8')
  const lines = html.splitlines ? html.splitlines() : html.split(/\r?\n/)

  ensureDir(INVENTORY_DIR)
  ensureDir(CONTRACT_DOCS_DIR)

  const styleBlocks = parseStyleBlocks(lines)
  const cssInv = extractCssInventory(styleBlocks)
  fs.writeFileSync(path.join(INVENTORY_DIR, 'css-inventory.json'), JSON.stringify(cssInv, null, 2))

  const parsed = parseScriptInventory(lines)
  fs.writeFileSync(path.join(INVENTORY_DIR, 'component-inventory.json'), JSON.stringify(parsed.componentInventory, null, 2))
  fs.writeFileSync(path.join(INVENTORY_DIR, 'state-inventory.json'), JSON.stringify(parsed.stateInventory, null, 2))
  fs.writeFileSync(path.join(INVENTORY_DIR, 'demo-data-inventory.json'), JSON.stringify(parsed.demoDataInventory, null, 2))

  const crawled = await crawlHtmlRuntime()
  fs.writeFileSync(
    path.join(INVENTORY_DIR, 'action-inventory.json'),
    JSON.stringify(
      {
        meta: {
          ...parsed.actionInventory.meta,
          uniqueNormalizedActionCount: crawled.stats.uniqueActionCount,
          totalOccurrenceCount: crawled.stats.totalOccurrenceCount,
          byRole: crawled.stats.byRole,
          bySurface: crawled.stats.bySurface,
        },
        staticTriggers: parsed.actionInventory.actions,
        listeners: parsed.actionInventory.listeners,
        canonicalActions: crawled.canonicalActions,
      },
      null,
      2,
    ),
  )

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
          uniqueActionCount: crawled.stats.uniqueActionCount,
          totalCrawledOccurrences: crawled.stats.totalOccurrenceCount,
          byRole: crawled.stats.byRole,
          bySurface: crawled.stats.bySurface,
        },
        rows: crawled.occurrenceRows,
      },
      null,
      2,
    ),
  )

  fs.writeFileSync(
    path.join(CONTRACT_DOCS_DIR, 'action-registry.json'),
    JSON.stringify(
      {
        schemaVersion: '1.1.0',
        generatedAt: new Date().toISOString(),
        htmlSha256: EXPECTED_SHA256,
        summary: {
          uniqueActions: crawled.stats.uniqueActionCount,
          totalOccurrences: crawled.stats.totalOccurrenceCount,
          byRole: crawled.stats.byRole,
          bySurface: crawled.stats.bySurface,
        },
        actions: crawled.canonicalActions,
      },
      null,
      2,
    ),
  )

  console.log('=== MULTI-ROLE PHASE 0 / CHECKPOINT 2 INVENTORY COMPLETE ===')
  console.log('Unique normalized actions:', crawled.stats.uniqueActionCount)
  console.log('Total occurrences:', crawled.stats.totalOccurrenceCount)
  console.log('By role:', JSON.stringify(crawled.stats.byRole))
  console.log('By surface:', JSON.stringify(crawled.stats.bySurface))
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
