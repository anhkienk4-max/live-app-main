import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { EXPECTED_HTML_SHA256, resolveHtmlPath } from './batch9-css-audit.mjs'

const require = createRequire(path.join(process.cwd(), 'package.json'))
const { chromium } = require('@playwright/test')
const sharp = require('sharp')

export const ENGINE_VERSION = '9.0.0'

export const ALL_MODULES = [
  { id: '01-dashboard', contractId: 'V40-MOD-01', label: 'Tổng quan', route: '/', navSelector: '[data-action="x-home"]', expectedHeading: 'Tổng quan vận hành' },
  { id: '02-profile', contractId: 'V40-MOD-02', label: 'Hồ sơ', route: '/profile', navSelector: '[data-action="profile"]', expectedHeading: 'Hồ sơ' },
  { id: '03-notifications', contractId: 'V40-MOD-03', label: 'Thông báo', route: '/notifications', navSelector: '[data-action="notifications"]', expectedHeading: 'Thông báo' },
  { id: '04-calendar', contractId: 'V40-MOD-04', label: 'Lịch', route: '/calendar', navSelector: '[data-action="tab"][data-value="calendar"]', expectedHeading: 'Lịch vận hành' },
  { id: '05-shifts', contractId: 'V40-MOD-05', label: 'Ca trực', route: '/shifts', navSelector: '[data-action="shifts"]', expectedHeading: 'Ca trực' },
  { id: '06-open', contractId: 'V40-MOD-06', label: 'Ca đang mở', route: '/calendar?tab=open', navSelector: '[data-action="tab"][data-value="open"]', expectedHeading: 'Lịch vận hành' },
  { id: '07-mine', contractId: 'V40-MOD-07', label: 'Lịch trình của tôi', route: '/calendar?tab=mine', navSelector: '[data-action="tab"][data-value="mine"]', expectedHeading: 'Lịch vận hành' },
  { id: '08-registration', contractId: 'V40-MOD-08', label: 'Đăng ký ca', route: '/staffing?tab=registration', navSelector: '[data-action="registration36"]', expectedHeading: 'Điều phối ca' },
  { id: '09-staffing', contractId: 'V40-MOD-09', label: 'Điều phối ca', route: '/staffing', navSelector: '[data-action="staffing"]', expectedHeading: 'Điều phối ca' },
  { id: '10-resources', contractId: 'V40-MOD-10', label: 'Điều phối Studio', route: '/resources', navSelector: '[data-z="nav"][data-v="resources"], [data-action="st40Open"]', expectedHeading: 'Điều phối Studio' },
  { id: '11-swaps', contractId: 'V40-MOD-11', label: 'Đổi ca', route: '/swaps', navSelector: '[data-action="swap-center"]', expectedHeading: 'Đổi ca' },
  { id: '12-live', contractId: 'V40-MOD-12', label: 'Trực tiếp', route: '/live', navSelector: '[data-action="page17"][data-value="live"]', expectedHeading: 'Trực tiếp' },
  { id: '13-attendance', contractId: 'V40-MOD-13', label: 'Chấm công', route: '/calendar?tab=attendance', navSelector: '[data-action="tab"][data-value="attendance"]', expectedHeading: 'Lịch vận hành' },
  { id: '14-reports', contractId: 'V40-MOD-14', label: 'Báo cáo', route: '/reports', navSelector: '[data-action="page17"][data-value="reports"]', expectedHeading: 'Báo cáo' },
  { id: '15-analytics', contractId: 'V40-MOD-15', label: 'Phân tích', route: '/analytics', navSelector: '[data-z="nav"][data-v="analytics"]', expectedHeading: 'Phân tích' },
  { id: '16-storage', contractId: 'V40-MOD-16', label: 'Kho file', route: '/storage', navSelector: '[data-z="nav"][data-v="storage"]', expectedHeading: 'Kho file' },
  { id: '17-brand-catalog', contractId: 'V40-MOD-17', label: 'Danh mục sản phẩm', route: '/brand-catalog', navSelector: '[data-z="nav"][data-v="brand-catalog"]', expectedHeading: 'Danh mục sản phẩm' },
  { id: '18-workforce', contractId: 'V40-MOD-18', label: 'Hiệu suất nhân sự', route: '/workforce', navSelector: '[data-z="nav"][data-v="workforce"]', expectedHeading: 'Hiệu suất nhân sự' },
  { id: '19-data-quality', contractId: 'V40-MOD-19', label: 'Chất lượng dữ liệu', route: '/data-quality', navSelector: '[data-z="nav"][data-v="data-quality"]', expectedHeading: 'Chất lượng dữ liệu' },
  { id: '20-staff', contractId: 'V40-MOD-20', label: 'Danh bạ nhân sự', route: '/staff', navSelector: '[data-z="nav"][data-v="staff"]', expectedHeading: 'Danh bạ nhân sự' },
  { id: '21-payroll', contractId: 'V40-MOD-21', label: 'Bảng lương', route: '/payroll', navSelector: '[data-z="nav"][data-v="payroll"]', expectedHeading: 'Bảng lương' },
  { id: '22-my-payslip', contractId: 'V40-MOD-22', label: 'Phiếu lương cá nhân', route: '/payroll?tab=personal', navSelector: '[data-z="nav"][data-v="payroll?tab=personal"]', expectedHeading: 'Phiếu lương cá nhân' },
  { id: '23-admin', contractId: 'V40-MOD-23', label: 'Không gian quản trị', route: '/admin', navSelector: '[data-z="nav"][data-v="admin"]', expectedHeading: 'Không gian quản trị' },
  { id: '24-brands', contractId: 'V40-MOD-24', label: 'Thương hiệu', route: '/brands', navSelector: '[data-z="nav"][data-v="brands"]', expectedHeading: 'Thương hiệu' },
  { id: '25-platforms', contractId: 'V40-MOD-25', label: 'Nền tảng', route: '/platforms', navSelector: '[data-z="nav"][data-v="platforms"]', expectedHeading: 'Nền tảng' },
  { id: '26-campaigns', contractId: 'V40-MOD-26', label: 'Chiến dịch', route: '/campaigns', navSelector: '[data-z="nav"][data-v="campaigns"]', expectedHeading: 'Chiến dịch' },
  { id: '27-audit', contractId: 'V40-MOD-27', label: 'Lịch sử kiểm toán', route: '/audit', navSelector: '[data-z="nav"][data-v="audit"]', expectedHeading: 'Lịch sử kiểm toán' },
  { id: '28-rules', contractId: 'V40-MOD-28', label: 'Quy tắc vận hành', route: '/rules', navSelector: '[data-z="nav"][data-v="rules"]', expectedHeading: 'Quy tắc vận hành' },
  { id: '29-maintenance', contractId: 'V40-MOD-29', label: 'Bảo trì hệ thống', route: '/maintenance', navSelector: '[data-z="nav"][data-v="maintenance"]', expectedHeading: 'Bảo trì hệ thống' },
  { id: '30-settings', contractId: 'V40-MOD-30', label: 'Cài đặt', route: '/settings', navSelector: '[data-action="settings"]', expectedHeading: 'Cài đặt' },
]

export const STYLE_PROBE_NODES = [
  { name: 'html', selector: 'html' },
  { name: 'body', selector: 'body' },
  { name: 'rail', selector: '#rail, .rail' },
  { name: 'shell', selector: '.shell' },
  { name: 'top', selector: '#top, .top' },
  { name: 'main', selector: '#main' },
  { name: 'heading', selector: '#main .heading h1, main h1, .z h1' },
  { name: 'tabs', selector: '#tabs, .tabs, .ztabs' },
  { name: 'content', selector: '#content' },
  { name: 'mobileNav', selector: '#mobileNav, .mobile-nav' },
  { name: 'primaryBtn', selector: '.btn.primary, .zb.primary' },
  { name: 'btn', selector: '.btn, .zb' },
  { name: 'svg', selector: '.rail svg, .top svg, #main svg' },
]

export const STYLE_PROPS = [
  'display',
  'position',
  'boxSizing',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'lineHeight',
  'color',
  'backgroundColor',
  'marginTop',
  'marginLeft',
  'paddingTop',
  'paddingLeft',
  'borderTopWidth',
  'borderTopColor',
  'borderRadius',
  'width',
  'height',
  'gap',
  'overflowX',
  'overflowY',
  'zIndex',
]

export function compareDomTrees(htmlNode, reactNode, { maxDiffs = 250, rootLabel = 'body' } = {}) {
  const diffs = []
  let firstDivergentAncestor = null

  function stripTechChildren(node) {
    if (!node || !Array.isArray(node.children)) return []
    return node.children.filter(c => !c.isTechnicalNextNode)
  }

  function walk(h, r, pathStr) {
    if (diffs.length >= maxDiffs) return
    if (!h && !r) return
    if (!h || !r) {
      const item = {
        path: pathStr,
        type: !h ? 'EXTRA_NODE_IN_REACT' : 'MISSING_NODE_IN_REACT',
        htmlTag: h ? `${h.tag}${h.id ? '#' + h.id : ''}${h.className ? '.' + h.className.split(/\s+/).slice(0, 3).join('.') : ''}` : null,
        reactTag: r ? `${r.tag}${r.id ? '#' + r.id : ''}${r.className ? '.' + r.className.split(/\s+/).slice(0, 3).join('.') : ''}` : null,
      }
      if (!firstDivergentAncestor) firstDivergentAncestor = item
      diffs.push(item)
      return
    }

    if (h.tag !== r.tag) {
      const item = {
        path: pathStr,
        type: 'TAG_MISMATCH',
        expected: h.tag,
        actual: r.tag,
        htmlId: h.id || null,
        reactId: r.id || null,
        htmlClass: h.className || '',
        reactClass: r.className || '',
      }
      if (!firstDivergentAncestor) firstDivergentAncestor = item
      diffs.push(item)
      return
    }

    const hId = h.id || ''
    const rId = r.id || ''
    if (hId !== rId && (hId || rId)) {
      const item = { path: pathStr, type: 'ID_MISMATCH', expected: hId, actual: rId }
      if (!firstDivergentAncestor) firstDivergentAncestor = item
      diffs.push(item)
    }

    const hCls = new Set((h.className || '').split(/\s+/).filter(Boolean))
    const rCls = new Set((r.className || '').split(/\s+/).filter(Boolean))
    const missingClasses = [...hCls].filter(c => !rCls.has(c))
    if (missingClasses.length > 0) {
      const item = {
        path: pathStr,
        type: 'MISSING_CLASSES',
        missingClasses,
        expectedClasses: [...hCls],
        actualClasses: [...rCls],
      }
      if (!firstDivergentAncestor) firstDivergentAncestor = item
      diffs.push(item)
    }

    if (
      (h.tag === 'h1' || h.tag === 'h2' || h.tag === 'h3' || h.tag === 'button' || h.tag === 'a' || h.tag === 'th' || h.tag === 'label') &&
      h.ownText &&
      h.ownText !== r.ownText
    ) {
      diffs.push({
        path: pathStr,
        type: 'TEXT_MISMATCH',
        tag: h.tag,
        expected: h.ownText,
        actual: r.ownText,
      })
    }

    if (h.tag === 'svg' && h.svgViewBox && h.svgViewBox !== r.svgViewBox) {
      diffs.push({
        path: pathStr,
        type: 'SVG_VIEWBOX_MISMATCH',
        expected: h.svgViewBox,
        actual: r.svgViewBox || '',
      })
    }

    const hKids = stripTechChildren(h)
    const rKids = stripTechChildren(r)
    if (hKids.length !== rKids.length) {
      const item = {
        path: pathStr,
        type: 'CHILD_COUNT_MISMATCH',
        expectedCount: hKids.length,
        actualCount: rKids.length,
        htmlChildTags: hKids.slice(0, 12).map(k => `${k.tag}${k.id ? '#' + k.id : ''}${k.className ? '.' + k.className.split(/\s+/)[0] : ''}`),
        reactChildTags: rKids.slice(0, 12).map(k => `${k.tag}${k.id ? '#' + k.id : ''}${k.className ? '.' + k.className.split(/\s+/)[0] : ''}`),
      }
      if (!firstDivergentAncestor) firstDivergentAncestor = item
      diffs.push(item)
    }

    const maxLen = Math.min(hKids.length, rKids.length)
    for (let i = 0; i < maxLen; i++) {
      const nextSeg = `${hKids[i]?.tag || rKids[i]?.tag}[${i}]`
      walk(hKids[i], rKids[i], `${pathStr} > ${nextSeg}`)
      if (diffs.length >= maxDiffs) break
    }
  }

  walk(htmlNode, reactNode, rootLabel)
  return { firstDivergentAncestor, diffCount: diffs.length, diffs }
}

function findDomNode(root, predicate) {
  if (!root || root.isTechnicalNextNode) return null
  if (predicate(root)) return root
  for (const child of root.children || []) {
    const hit = findDomNode(child, predicate)
    if (hit) return hit
  }
  return null
}

export function compareSemanticSubtrees(htmlBodyDom, reactBodyDom) {
  const landmarks = [
    { key: 'rail', pred: n => n.id === 'rail' || String(n.className || '').split(/\s+/).includes('rail') },
    { key: 'shell', pred: n => String(n.className || '').split(/\s+/).includes('shell') },
    { key: 'top', pred: n => n.id === 'top' || String(n.className || '').split(/\s+/).includes('top') },
    { key: 'main', pred: n => n.id === 'main' || n.tag === 'main' },
    { key: 'tabs', pred: n => n.id === 'tabs' },
    { key: 'content', pred: n => n.id === 'content' },
    { key: 'mobileNav', pred: n => n.id === 'mobileNav' || String(n.className || '').split(/\s+/).includes('mobile-nav') },
    { key: 'toast', pred: n => n.id === 'toast' || String(n.className || '').split(/\s+/).includes('toast') },
  ]
  const regions = {}
  let totalDiffs = 0
  for (const lm of landmarks) {
    const hSub = findDomNode(htmlBodyDom, lm.pred)
    const rSub = findDomNode(reactBodyDom, lm.pred)
    if (!hSub && !rSub) continue
    const cmp = compareDomTrees(hSub, rSub, { maxDiffs: 120, rootLabel: lm.key })
    regions[lm.key] = {
      htmlPresent: Boolean(hSub),
      reactPresent: Boolean(rSub),
      diffCount: cmp.diffCount,
      firstDivergentNode: cmp.firstDivergentAncestor,
      diffs: cmp.diffs.slice(0, 30),
    }
    totalDiffs += cmp.diffCount
  }
  return { totalDiffs, regions }
}

export async function comparePngFilesStrict(htmlPngPath, reactPngPath, diffOutPath = null) {
  if (!fs.existsSync(htmlPngPath)) {
    return { status: 'BLOCKED', reason: `MISSING_HTML_IMAGE: ${path.basename(htmlPngPath)}`, diffPixels: null, totalPixels: null, diffPct: null }
  }
  if (!fs.existsSync(reactPngPath)) {
    return { status: 'BLOCKED', reason: `MISSING_REACT_IMAGE: ${path.basename(reactPngPath)}`, diffPixels: null, totalPixels: null, diffPct: null }
  }

  const hBuf = await sharp(htmlPngPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const rBuf = await sharp(reactPngPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true })

  const { width: hw, height: hh } = hBuf.info
  const { width: rw, height: rh } = rBuf.info
  if (hw !== rw || hh !== rh) {
    return {
      status: 'GEOMETRY_MISMATCH',
      reason: `Dimensions differ without resize: html=${hw}x${hh}, react=${rw}x${rh}`,
      htmlSize: { width: hw, height: hh },
      reactSize: { width: rw, height: rh },
      diffPixels: null,
      totalPixels: hw * hh,
      diffPct: null,
    }
  }

  const totalPixels = hw * hh
  const diffRaw = Buffer.alloc(totalPixels * 4)
  let rawDiffPixels = 0
  let tolerantDiffPixels = 0
  let maxChannelDelta = 0
  let minX = hw, minY = hh, maxX = -1, maxY = -1

  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4
    const dr = Math.abs(hBuf.data[idx] - rBuf.data[idx])
    const dg = Math.abs(hBuf.data[idx + 1] - rBuf.data[idx + 1])
    const db = Math.abs(hBuf.data[idx + 2] - rBuf.data[idx + 2])
    const da = Math.abs(hBuf.data[idx + 3] - rBuf.data[idx + 3])
    const maxD = Math.max(dr, dg, db, da)
    if (maxD > maxChannelDelta) maxChannelDelta = maxD

    if (dr !== 0 || dg !== 0 || db !== 0 || da !== 0) {
      rawDiffPixels++
      if (maxD > 8) tolerantDiffPixels++
      const px = i % hw
      const py = Math.floor(i / hw)
      if (px < minX) minX = px
      if (py < minY) minY = py
      if (px > maxX) maxX = px
      if (py > maxY) maxY = py
      diffRaw[idx] = 225
      diffRaw[idx + 1] = 29
      diffRaw[idx + 2] = 72
      diffRaw[idx + 3] = 255
    } else {
      diffRaw[idx] = Math.round(rBuf.data[idx] * 0.25 + 245 * 0.75)
      diffRaw[idx + 1] = Math.round(rBuf.data[idx + 1] * 0.25 + 248 * 0.75)
      diffRaw[idx + 2] = Math.round(rBuf.data[idx + 2] * 0.25 + 252 * 0.75)
      diffRaw[idx + 3] = 255
    }
  }

  if (diffOutPath) {
    fs.mkdirSync(path.dirname(diffOutPath), { recursive: true })
    await sharp(diffRaw, { raw: { width: hw, height: hh, channels: 4 } }).png().toFile(diffOutPath)
  }

  const diffPct = Number(((rawDiffPixels / totalPixels) * 100).toFixed(4))
  const tolerantDiffPct = Number(((tolerantDiffPixels / totalPixels) * 100).toFixed(4))

  return {
    status: rawDiffPixels === 0 ? 'RAW_PIXEL_MATCH' : 'PIXEL_DIFF',
    width: hw,
    height: hh,
    totalPixels,
    diffPixels: rawDiffPixels,
    diffPct,
    tolerantDiffPixels,
    tolerantDiffPct,
    maxChannelDelta,
    diffBoundingBox: rawDiffPixels > 0 ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
  }
}

export function evaluateScenarioVerdict({
  pixelComparison,
  domDiff,
  semanticSubtreeDiffs = null,
  styleDiffs,
  targetValid = true,
  baselineStable = true,
  domTruncated = false,
}) {
  if (!baselineStable) return { status: 'UNSTABLE_BASELINE', exitOk: false }
  if (!targetValid) return { status: 'BLOCKED', exitOk: false }
  if (!pixelComparison || pixelComparison.status === 'BLOCKED') return { status: 'BLOCKED', exitOk: false }
  if (pixelComparison.status === 'GEOMETRY_MISMATCH') return { status: 'GEOMETRY_MISMATCH', exitOk: false }
  if (domTruncated) return { status: 'REVIEW', exitOk: false }

  const hasDomDiff = (domDiff?.diffCount || 0) > 0 || (semanticSubtreeDiffs?.totalDiffs || 0) > 0
  const hasStyleDiff = (styleDiffs?.length || 0) > 0
  if (pixelComparison.diffPixels === 0 && !hasDomDiff && !hasStyleDiff) {
    return { status: 'PASS_1_TO_1', exitOk: true }
  }
  return { status: 'DIFF', exitOk: false }
}

function freezeUiScript() {
  return () => {
    const inject = () => {
      if (document.getElementById('__batch9_freeze__')) return
      const s = document.createElement('style')
      s.id = '__batch9_freeze__'
      s.textContent =
        '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important;transition-delay:0s!important;caret-color:transparent!important;}'
      ;(document.head || document.documentElement).appendChild(s)
    }
    if (document.head || document.documentElement) inject()
    else document.addEventListener('DOMContentLoaded', inject, { once: true })
  }
}

async function stabilizeAndCaptureDomAndCss(page, maxDepth = 40, maxNodes = 25000) {
  await page.evaluate(async () => {
    if (document.fonts && document.fonts.ready) await document.fonts.ready
    const imgs = [...document.images]
    await Promise.all(
      imgs.map(img => (img.complete ? Promise.resolve() : new Promise(res => { img.onload = res; img.onerror = res }))),
    )
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  })

  // Capture DOM tree (full depth up to maxDepth / maxNodes) + styleSheets + computed styles
  const snap = await page.evaluate(({ depthLimit, nodeLimit, probeNodes, styleProps }) => {
    const isTechnical = el => {
      if (!el || el.nodeType !== 1) return false
      const tag = el.tagName.toLowerCase()
      if (tag === 'script' || tag === 'style' || tag === 'link' || tag === 'template') return true
      if (tag === 'next-route-announcer' || el.id === '__next_error__') return true
      if (el.hasAttribute('data-nextjs-toast')) return true
      return false
    }

    let visited = 0
    let truncated = false
    const walkDom = (el, depth) => {
      visited++
      if (visited > nodeLimit) {
        truncated = true
        return null
      }
      const tag = el.tagName.toLowerCase()
      const rect = el.getBoundingClientRect()
      let ownText = ''
      for (const n of el.childNodes) {
        if (n.nodeType === 3) ownText += n.textContent
      }
      ownText = ownText.replace(/\s+/g, ' ').trim()
      const dataAttrs = {}
      for (const attr of el.attributes) {
        if (attr.name.startsWith('data-') || attr.name === 'role' || attr.name.startsWith('aria-') || attr.name === 'form' || attr.name === 'type') {
          dataAttrs[attr.name] = attr.value
        }
      }
      let children = []
      if (el.children.length > 0) {
        if (depth >= depthLimit) {
          truncated = true
        } else {
          for (const c of el.children) {
            const childNode = walkDom(c, depth + 1)
            if (childNode) children.push(childNode)
          }
        }
      }
      const node = {
        tag,
        id: el.id || '',
        className: typeof el.className === 'string' ? el.className.trim() : '',
        isTechnicalNextNode: isTechnical(el),
        ownText: ownText.slice(0, 140),
        dataAttrs,
        rect: {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        },
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        childCount: el.children.length,
        children,
      }
      if (tag === 'svg') {
        node.svgViewBox = el.getAttribute('viewBox') || ''
        node.svgPathCount = el.querySelectorAll('path,rect,circle,line,polyline,polygon').length
      }
      return node
    }

    const styles = {}
    for (const probe of probeNodes) {
      const el = document.querySelector(probe.selector)
      if (!el) {
        styles[probe.name] = { present: false, selector: probe.selector }
        continue
      }
      const cs = getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      const picked = {
        present: true,
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        className: typeof el.className === 'string' ? el.className.trim() : '',
        rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
      }
      for (const p of styleProps) picked[p] = cs[p]
      styles[probe.name] = picked
    }

    const stylesheets = [...document.styleSheets].map((ss, idx) => {
      let ruleCount = 0
      let sample = []
      try {
        ruleCount = ss.cssRules?.length || 0
        sample = [...(ss.cssRules || [])].slice(0, 5).map(r => r.cssText?.slice(0, 100))
      } catch {
        ruleCount = -1
      }
      return {
        index: idx,
        href: ss.href ? ss.href.replace(/^https?:\/\/127\.0\.0\.1:\d+/, '') : 'inline',
        ownerTag: ss.ownerNode?.tagName?.toLowerCase() || null,
        ownerId: ss.ownerNode?.id || null,
        ruleCount,
        sample,
      }
    })

    const h1 = document.querySelector('#main .heading h1, main h1, .z h1')
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)

    return {
      title: document.title,
      url: location.pathname + location.search,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      overflowPx,
      headingText: h1 ? h1.textContent.replace(/\s+/g, ' ').trim() : '',
      bodyDom: walkDom(document.body, 0),
      totalNodesVisited: visited,
      domTruncated: truncated,
      computedNodes: styles,
      stylesheets,
    }
  }, { depthLimit: maxDepth, nodeLimit: maxNodes, probeNodes: STYLE_PROBE_NODES, styleProps: STYLE_PROPS })

  // CDP Cascade & Platform Fonts on html, body, rail, top, h1, primaryBtn
  const cdp = await page.context().newCDPSession(page)
  const cascade = {}
  try {
    await cdp.send('DOM.enable')
    await cdp.send('CSS.enable')
    const doc = await cdp.send('DOM.getDocument', { depth: 1 })
    const targets = [
      { name: 'html', selector: 'html' },
      { name: 'body', selector: 'body' },
      { name: 'rail', selector: '#rail, .rail' },
      { name: 'top', selector: '#top, .top' },
      { name: 'heading', selector: '#main .heading h1, main h1, .z h1' },
    ]
    for (const t of targets) {
      const q = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: t.selector }).catch(() => ({ nodeId: 0 }))
      if (!q?.nodeId) {
        cascade[t.name] = { present: false }
        continue
      }
      const [matched, fonts] = await Promise.all([
        cdp.send('CSS.getMatchedStylesForNode', { nodeId: q.nodeId }).catch(() => null),
        cdp.send('CSS.getPlatformFontsForNode', { nodeId: q.nodeId }).catch(() => null),
      ])
      const matchedRules = (matched?.matchedCSSRules || [])
        .filter(r => r.rule?.origin !== 'user-agent' || t.name === 'body' || t.name === 'heading')
        .slice(-12)
        .map(r => ({
          origin: r.rule.origin,
          selector: r.rule.selectorList?.text || '',
          stylesheetId: r.rule.styleSheetId || null,
          cssProps: (r.rule.style?.cssProperties || []).slice(0, 12).map(p => `${p.name}:${p.value}`),
        }))
      cascade[t.name] = {
        present: true,
        inlineStyle: matched?.inlineStyle?.cssProperties?.map(p => `${p.name}:${p.value}`) || [],
        platformFonts: fonts?.fonts || [],
        matchedRulesTail: matchedRules,
      }
    }
  } finally {
    await cdp.detach().catch(() => {})
  }

  return { ...snap, cdpCascade: cascade }
}

function compareComputedNodes(htmlNodes, reactNodes) {
  const diffs = []
  for (const probe of STYLE_PROBE_NODES) {
    const h = htmlNodes?.[probe.name]
    const r = reactNodes?.[probe.name]
    if (!h?.present && !r?.present) continue
    if (!h?.present || !r?.present) {
      diffs.push({ node: probe.name, prop: 'presence', expected: Boolean(h?.present), actual: Boolean(r?.present) })
      continue
    }
    for (const p of STYLE_PROPS) {
      if (p === 'width' || p === 'height') {
        const hv = parseFloat(h[p])
        const rv = parseFloat(r[p])
        if (Number.isFinite(hv) && Number.isFinite(rv) && Math.abs(hv - rv) >= 1) {
          diffs.push({ node: probe.name, prop: p, expected: h[p], actual: r[p] })
        }
      } else if (h[p] !== r[p]) {
        diffs.push({ node: probe.name, prop: p, expected: h[p], actual: r[p] })
      }
    }
  }
  return diffs
}

async function openIsolatedPage(browser, { width, height }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  await page.addInitScript(freezeUiScript())
  return { context, page }
}

async function navigateHtmlModule(page, htmlUrl, mod, { width }) {
  await page.goto(htmlUrl, { waitUntil: 'load' })
  await page.waitForSelector('#rail .nav-item', { state: 'attached', timeout: 15000 })
  await page.waitForSelector('#content > *', { state: 'attached', timeout: 15000 })
  if (width <= 760) {
    const menuBtn = page.locator('.top .mobile-menu').first()
    if (await menuBtn.isVisible()) {
      await menuBtn.click().catch(() => {})
      await page.waitForTimeout(120)
    }
  }
  if (mod.navSelector) {
    const target = page.locator(`#rail ${mod.navSelector}`).first()
    if ((await target.count()) > 0) {
      await target.click({ force: true })
    }
  }
  if (width <= 760) {
    await page.evaluate(() => { document.body.classList.remove('nav-open') })
  }
  await page.waitForTimeout(250)
}

async function navigateReactModule(page, baseUrl, mod) {
  const consoleErrors = []
  const pageErrors = []
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
  page.on('pageerror', err => pageErrors.push(String(err)))

  await page.goto(`${baseUrl}${mod.route}`, { waitUntil: 'networkidle' })
  await page.locator('[data-testid="production-main-content"]').waitFor({ state: 'visible', timeout: 15000 })
  await page.waitForTimeout(250)
  return { consoleErrors, pageErrors }
}

function sha256File(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null
  return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

export async function runParityComparison({
  screens = ['01-dashboard'],
  viewports = [
    { name: '1440', width: 1440, height: 900 },
    { name: '768', width: 768, height: 1024 },
    { name: '390', width: 390, height: 844 },
  ],
  outDir = path.join(process.cwd(), 'docs', 'v40', 'evidence', 'batch9', 'baseline'),
  writeCheckpointDocs = false,
  checkBaselineStability = true,
  fullPage = false,
} = {}) {
  const { htmlPath, sha256 } = resolveHtmlPath()
  if (sha256 !== EXPECTED_HTML_SHA256) {
    throw new Error(`HTML_SHA256_MISMATCH: expected ${EXPECTED_HTML_SHA256}, got ${sha256}`)
  }
  const htmlUrl = pathToFileURL(htmlPath).href
  const reactUrl = process.env.V40_REACT_URL || 'http://127.0.0.1:3142'
  const modList = ALL_MODULES.filter(m => screens.includes(m.id))

  const browser = await chromium.launch({ headless: true })
  const results = []
  let bodyDomMap = null
  let cssCascadeCheckpoint = null

  try {
    // Compare each screen x viewport with independent per-scenario HTML self-stability check
    for (const mod of modList) {
      for (const vp of viewports) {
        const caseId = `${mod.id}-${vp.name}`
        const caseDir = path.join(outDir, caseId)
        fs.mkdirSync(caseDir, { recursive: true })
        const htmlPng = path.join(caseDir, 'html.png')
        const htmlRun2Png = path.join(caseDir, 'html-stability-run2.png')
        const reactPng = path.join(caseDir, 'react.png')
        const diffPng = path.join(caseDir, 'diff.png')

        let htmlSnap
        let reactSnap
        let runtimeErr = { consoleErrors: [], pageErrors: [] }

        const hCtx = await openIsolatedPage(browser, vp)
        try {
          await navigateHtmlModule(hCtx.page, htmlUrl, mod, vp)
          htmlSnap = await stabilizeAndCaptureDomAndCss(hCtx.page, 40, 25000)
          await hCtx.page.screenshot({ path: htmlPng, fullPage })
        } finally {
          await hCtx.context.close()
        }

        let baselineStable = true
        let stabilityDiffPixels = 0
        if (checkBaselineStability) {
          const hCtx2 = await openIsolatedPage(browser, vp)
          try {
            await navigateHtmlModule(hCtx2.page, htmlUrl, mod, vp)
            await stabilizeAndCaptureDomAndCss(hCtx2.page, 10, 5000)
            await hCtx2.page.screenshot({ path: htmlRun2Png, fullPage })
          } finally {
            await hCtx2.context.close()
          }
          const stabCmp = await comparePngFilesStrict(htmlPng, htmlRun2Png)
          stabilityDiffPixels = stabCmp.diffPixels ?? -1
          baselineStable = stabilityDiffPixels === 0
        }

        const rCtx = await openIsolatedPage(browser, vp)
        try {
          runtimeErr = await navigateReactModule(rCtx.page, reactUrl, mod)
          reactSnap = await stabilizeAndCaptureDomAndCss(rCtx.page, 40, 25000)
          await rCtx.page.screenshot({ path: reactPng, fullPage })
        } finally {
          await rCtx.context.close()
        }

        const validTarget = !reactSnap.url.includes('/login') && !reactSnap.headingText.includes('403') && runtimeErr.pageErrors.length === 0
        const pixelCmp = await comparePngFilesStrict(htmlPng, reactPng, diffPng)
        const domDiff = compareDomTrees(htmlSnap.bodyDom, reactSnap.bodyDom)
        const semanticSubtreeDiffs = compareSemanticSubtrees(htmlSnap.bodyDom, reactSnap.bodyDom)
        const styleDiffs = compareComputedNodes(htmlSnap.computedNodes, reactSnap.computedNodes)
        const domTruncated = Boolean(htmlSnap.domTruncated || reactSnap.domTruncated)
        const verdict = evaluateScenarioVerdict({
          pixelComparison: pixelCmp,
          domDiff,
          semanticSubtreeDiffs,
          styleDiffs,
          targetValid: validTarget,
          baselineStable,
          domTruncated,
        })

        fs.writeFileSync(path.join(caseDir, 'html-dom.json'), JSON.stringify(htmlSnap.bodyDom, null, 2))
        fs.writeFileSync(path.join(caseDir, 'react-dom.json'), JSON.stringify(reactSnap.bodyDom, null, 2))
        fs.writeFileSync(
          path.join(caseDir, 'computed-diff.json'),
          JSON.stringify(
            {
              caseId,
              htmlHeading: htmlSnap.headingText,
              reactHeading: reactSnap.headingText,
              htmlOverflowPx: htmlSnap.overflowPx,
              reactOverflowPx: reactSnap.overflowPx,
              htmlTotalNodes: htmlSnap.totalNodesVisited,
              reactTotalNodes: reactSnap.totalNodesVisited,
              domTruncated,
              domDiff,
              semanticSubtreeDiffs,
              styleDiffs,
              htmlCascade: htmlSnap.cdpCascade,
              reactCascade: reactSnap.cdpCascade,
              reactStylesheets: reactSnap.stylesheets,
            },
            null,
            2,
          ),
        )

        const caseResult = {
          caseId,
          moduleId: mod.id,
          contractId: mod.contractId,
          route: mod.route,
          viewport: vp.name,
          width: vp.width,
          height: vp.height,
          baselineStable,
          stabilityDiffPixels,
          validTarget,
          domTruncated,
          htmlTotalNodes: htmlSnap.totalNodesVisited,
          reactTotalNodes: reactSnap.totalNodesVisited,
          status: verdict.status,
          pixelComparison: pixelCmp,
          imageHashes: {
            htmlPngSha256: sha256File(htmlPng),
            reactPngSha256: sha256File(reactPng),
            diffPngSha256: sha256File(diffPng),
          },
          domDiffCount: domDiff.diffCount,
          semanticSubtreeDiffCount: semanticSubtreeDiffs.totalDiffs,
          firstDivergentAncestor: domDiff.firstDivergentAncestor,
          styleDiffCount: styleDiffs.length,
          htmlOverflowPx: htmlSnap.overflowPx,
          reactOverflowPx: reactSnap.overflowPx,
          consoleErrorsCount: runtimeErr.consoleErrors.length,
          pageErrorsCount: runtimeErr.pageErrors.length,
          consoleErrors: runtimeErr.consoleErrors,
          pageErrors: runtimeErr.pageErrors,
        }
        fs.writeFileSync(path.join(caseDir, 'result.json'), JSON.stringify(caseResult, null, 2))
        results.push(caseResult)

        if (writeCheckpointDocs && mod.id === '01-dashboard' && vp.name === '1440') {
          bodyDomMap = {
            generatedAt: new Date().toISOString(),
            htmlSha256: sha256,
            screen: '01-dashboard',
            viewport: '1440x900',
            htmlStaticBodySummary: [
              '<aside class="rail" id="rail" aria-label="Điều hướng ADA OPS">',
              '<div class="shell"> -> <header class="top" id="top">, <main id="main"> (.heading + #tabs + #content), <nav class="mobile-nav" id="mobileNav">',
              '<dialog id="dialog" aria-labelledby="dialog-title">',
              '<div class="toast" id="toast" role="status" aria-live="polite">',
              '<script>',
            ],
            htmlDirectBodyChildren: (htmlSnap.bodyDom.children || []).map(c => ({
              tag: c.tag, id: c.id, className: c.className, rect: c.rect,
            })),
            reactDirectBodyChildren: (reactSnap.bodyDom.children || []).map(c => ({
              tag: c.tag, id: c.id, className: c.className, isTechnicalNextNode: c.isTechnicalNextNode, rect: c.rect,
            })),
            firstDivergentAncestor: domDiff.firstDivergentAncestor,
            structuralDiffs: domDiff.diffs,
          }
          cssCascadeCheckpoint = {
            generatedAt: new Date().toISOString(),
            screen: '01-dashboard',
            viewport: '1440x900',
            reactStylesheetsOrder: reactSnap.stylesheets,
            htmlComputedNodes: htmlSnap.computedNodes,
            reactComputedNodes: reactSnap.computedNodes,
            styleDiffs,
            htmlCdpCascade: htmlSnap.cdpCascade,
            reactCdpCascade: reactSnap.cdpCascade,
          }
        }
      }
    }
  } finally {
    await browser.close()
  }

  if (writeCheckpointDocs && bodyDomMap && cssCascadeCheckpoint) {
    const b9Dir = path.join(process.cwd(), 'docs', 'v40', 'batch9')
    fs.mkdirSync(b9Dir, { recursive: true })
    fs.writeFileSync(path.join(b9Dir, 'body-dom-map.json'), JSON.stringify(bodyDomMap, null, 2))
    fs.writeFileSync(path.join(b9Dir, 'css-cascade-checkpoint1.json'), JSON.stringify(cssCascadeCheckpoint, null, 2))
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    engineVersion: ENGINE_VERSION,
    htmlSha256: sha256,
    totalCases: results.length,
    pass1To1Count: results.filter(r => r.status === 'PASS_1_TO_1').length,
    results,
  }
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  return summary
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2)
  const argVal = name => {
    const hit = args.find(a => a.startsWith(`--${name}=`))
    return hit ? hit.slice(name.length + 3) : null
  }
  const screens = (argVal('screens') || '01-dashboard').split(',').map(s => s.trim()).filter(Boolean)
  const checkpoint = argVal('checkpoint')
  const outSub = argVal('out') || (checkpoint === '9.0' ? 'baseline' : checkpoint || 'latest')
  const outDir = path.join(process.cwd(), 'docs', 'v40', 'evidence', 'batch9', outSub)
  const strict = args.includes('--strict')

  runParityComparison({
    screens,
    outDir,
    writeCheckpointDocs: checkpoint === '9.0',
    checkBaselineStability: !args.includes('--no-stability'),
  })
    .then(summary => {
      for (const r of summary.results) {
        console.log(
          `${r.caseId}: status=${r.status} diffPx=${r.pixelComparison?.diffPixels} (${r.pixelComparison?.diffPct}%) domDiff=${r.domDiffCount} styleDiff=${r.styleDiffCount} overflow=${r.reactOverflowPx}`,
        )
      }
      if (strict && summary.pass1To1Count !== summary.totalCases) {
        process.exit(1)
      }
    })
    .catch(err => {
      console.error(err)
      process.exit(2)
    })
}
