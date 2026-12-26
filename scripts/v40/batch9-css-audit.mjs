import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(path.join(process.cwd(), 'package.json'))
const postcss = require('postcss')

export const EXPECTED_HTML_SHA256 = '901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838'

export function resolveHtmlPath(explicitPath = null) {
  const argHit = process.argv.find(a => a.startsWith('--html='))
  const candidates = [
    explicitPath,
    argHit ? argHit.slice('--html='.length) : null,
    process.env.V40_HTML_PATH,
    path.join(process.cwd(), 'ADA_OPS_Enterprise_V40.html'),
    path.resolve(process.cwd(), '..', 'ADA_OPS_Enterprise_V40.html'),
  ].filter(Boolean)

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const buf = fs.readFileSync(p)
      const sha = createHash('sha256').update(buf).digest('hex')
      if (sha !== EXPECTED_HTML_SHA256) {
        throw new Error(`HTML_SHA256_MISMATCH: expected ${EXPECTED_HTML_SHA256}, got ${sha}`)
      }
      return { htmlPath: p, htmlText: buf.toString('utf8'), sha256: sha }
    }
  }
  throw new Error('HTML_SOURCE_NOT_FOUND_BLOCKED: Set V40_HTML_PATH or pass --html=<path> to ADA_OPS_Enterprise_V40.html')
}

export function extractStyleBlocksFromHtml(htmlText) {
  const lines = htmlText.split('\n')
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

function splitTopLevelSelectors(selectorText) {
  const out = []
  let depthParen = 0
  let depthBracket = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < selectorText.length; i++) {
    const ch = selectorText[i]
    if (quote) {
      if (ch === quote && selectorText[i - 1] !== '\\') quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '(') depthParen++
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1)
    else if (ch === '[') depthBracket++
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1)
    else if (ch === ',' && depthParen === 0 && depthBracket === 0) {
      const part = selectorText.slice(start, i).trim().replace(/\s+/g, ' ')
      if (part) out.push(part)
      start = i + 1
    }
  }
  const tail = selectorText.slice(start).trim().replace(/\s+/g, ' ')
  if (tail) out.push(tail)
  return out
}

export function analyzeCssWithPostCss(cssText) {
  const root = postcss.parse(cssText)
  let ruleCount = 0
  let declarationCount = 0
  let mediaQueryCount = 0
  let keyframesCount = 0
  let fontFaceCount = 0
  const cssVariables = new Set()
  const mediaQueries = []
  const allSelectorsList = []
  const uniqueSelectors = new Set()

  root.walk(node => {
    if (node.type === 'atrule') {
      const name = String(node.name || '').toLowerCase()
      if (name === 'media') {
        mediaQueryCount++
        mediaQueries.push(`@media ${node.params}`.replace(/\s+/g, ' ').trim())
      } else if (name === 'keyframes' || name.endsWith('-keyframes')) {
        keyframesCount++
      } else if (name === 'font-face') {
        fontFaceCount++
      }
    } else if (node.type === 'rule') {
      const parentName = node.parent?.type === 'atrule' ? String(node.parent.name || '').toLowerCase() : ''
      if (parentName === 'keyframes' || parentName.endsWith('-keyframes')) return
      ruleCount++
      const parts = splitTopLevelSelectors(node.selector)
      for (const s of parts) {
        allSelectorsList.push({
          selector: s,
          media: parentName === 'media' ? `@media ${node.parent.params}`.replace(/\s+/g, ' ').trim() : null,
        })
        uniqueSelectors.add(s)
      }
    } else if (node.type === 'decl') {
      declarationCount++
      if (node.prop.startsWith('--')) cssVariables.add(node.prop)
      const valVars = String(node.value || '').match(/--[A-Za-z0-9_-]+/g) || []
      for (const v of valVars) cssVariables.add(v)
    }
  })

  return {
    ruleCount,
    declarationCount,
    mediaQueryCount,
    keyframesCount,
    fontFaceCount,
    cssVariables: [...cssVariables].sort(),
    mediaQueries,
    uniqueMediaQueries: [...new Set(mediaQueries)].sort(),
    totalSelectorOccurrences: allSelectorsList.length,
    uniqueSelectors: [...uniqueSelectors].sort(),
    selectorEntries: allSelectorsList,
  }
}

export function runBatch9CssAudit({ repoRoot = process.cwd() } = {}) {
  const { htmlText, sha256 } = resolveHtmlPath()
  const blocks = extractStyleBlocksFromHtml(htmlText)
  assert.equal(blocks.length, 13, `Expected 13 <style> blocks in V40 HTML, got ${blocks.length}`)

  const expectedRebuiltCss = blocks
    .map(b => `/* === V40 STYLE BLOCK ${b.index}: #${b.id} (lines ${b.startLine}-${b.endLine}) === */\n${b.css}`)
    .join('\n\n')

  const exactCssPath = path.join(repoRoot, 'app', 'styles', 'v40', 'v40-html-exact.css')
  const exactCssActual = fs.existsSync(exactCssPath) ? fs.readFileSync(exactCssPath, 'utf8') : ''
  const exactCssSha256 = createHash('sha256').update(exactCssActual, 'utf8').digest('hex')
  const expectedCssSha256 = createHash('sha256').update(expectedRebuiltCss, 'utf8').digest('hex')

  const globalVars = new Set()
  const globalUniqueSelectors = new Set()
  const globalUniqueMedia = new Set()
  let totalRuleCount = 0
  let totalDeclCount = 0
  let totalSelectorOccurrences = 0
  let totalKeyframes = 0
  let totalFontFaces = 0

  const analyzedBlocks = blocks.map(b => {
    const parsed = analyzeCssWithPostCss(b.css)
    const blockSha = createHash('sha256').update(b.css, 'utf8').digest('hex')
    totalRuleCount += parsed.ruleCount
    totalDeclCount += parsed.declarationCount
    totalSelectorOccurrences += parsed.totalSelectorOccurrences
    totalKeyframes += parsed.keyframesCount
    totalFontFaces += parsed.fontFaceCount
    for (const v of parsed.cssVariables) globalVars.add(v)
    for (const s of parsed.uniqueSelectors) globalUniqueSelectors.add(s)
    for (const m of parsed.uniqueMediaQueries) globalUniqueMedia.add(m)

    const exactBlockMarker = `/* === V40 STYLE BLOCK ${b.index}: #${b.id} (lines ${b.startLine}-${b.endLine}) === */\n${b.css}`
    const presentVerbatimInExactCss = exactCssActual.includes(exactBlockMarker)

    return {
      index: b.index,
      id: b.id,
      startLine: b.startLine,
      endLine: b.endLine,
      lineCount: b.endLine - b.startLine + 1,
      byteLength: Buffer.byteLength(b.css, 'utf8'),
      sha256: blockSha,
      presentVerbatimInExactCss,
      ruleCount: parsed.ruleCount,
      declarationCount: parsed.declarationCount,
      mediaQueryCount: parsed.mediaQueryCount,
      keyframesCount: parsed.keyframesCount,
      fontFaceCount: parsed.fontFaceCount,
      cssVariableCount: parsed.cssVariables.length,
      cssVariables: parsed.cssVariables,
      mediaQueries: parsed.uniqueMediaQueries,
      totalSelectorOccurrences: parsed.totalSelectorOccurrences,
      uniqueSelectorCount: parsed.uniqueSelectors.length,
      allSelectors: parsed.uniqueSelectors,
      verificationStatus: presentVerbatimInExactCss ? 'EXTRACTED_VERBATIM_UNVERIFIED_RUNTIME' : 'EXTRACT_MISMATCH',
      runtimeMatchedCount: 0,
      runtimeUnmatchedCount: parsed.uniqueSelectors.length,
      overriddenRules: [],
    }
  })

  // Check inline JS-applied styles in V40 HTML script section for full CSS/runtime awareness
  const inlineJsStyleHints = [...new Set(htmlText.match(/\.style\.[A-Za-z0-9_]+|style\.setProperty\([^)]+\)/g) || [])].sort()

  // Compare with old Batch 8 regex inventory counts if present
  const batch8CssInvPath = path.join(repoRoot, 'docs', 'v40', 'inventories', 'css-inventory.json')
  const batch8Meta = fs.existsSync(batch8CssInvPath)
    ? JSON.parse(fs.readFileSync(batch8CssInvPath, 'utf8')).meta || null
    : null

  const out = {
    generatedAt: new Date().toISOString(),
    htmlSha256: sha256,
    parser: 'postcss-ast',
    exactCssFile: {
      path: 'app/styles/v40/v40-html-exact.css',
      byteLength: Buffer.byteLength(exactCssActual, 'utf8'),
      sha256: exactCssSha256,
      expectedSha256: expectedCssSha256,
      matchesAll13BlocksVerbatim: exactCssSha256 === expectedCssSha256,
      importOrderInAppLayout: [
        'app/globals.css',
        'app/styles/v40/v40-html-exact.css',
        'app/styles/v40-p01-foundation.css',
      ],
    },
    totals: {
      styleBlockCount: analyzedBlocks.length,
      totalRuleCount,
      totalDeclarationCount: totalDeclCount,
      totalSelectorOccurrences,
      uniqueSelectorCount: globalUniqueSelectors.size,
      uniqueCssVariableCount: globalVars.size,
      uniqueMediaQueryCount: globalUniqueMedia.size,
      totalKeyframesCount: totalKeyframes,
      totalFontFaceCount: totalFontFaces,
      inlineJsStylePatternsCount: inlineJsStyleHints.length,
    },
    countDeltaExplanationVsBatch8: {
      batch8Meta,
      reason:
        'Batch 8 inventory-html.mjs used naive split("}")/split(",") regex and filtered out selectors >=140 chars while truncating the saved list to 1,500 items and marking all 13 blocks not_run. Batch 9 PostCSS AST parser preserves nested @media rules, comma-inside-functional-pseudos (:is/:not), every selector without truncation, and separates totalSelectorOccurrences from uniqueSelectorCount.',
    },
    uniqueCssVariables: [...globalVars].sort(),
    uniqueMediaQueries: [...globalUniqueMedia].sort(),
    inlineJsStylePatterns: inlineJsStyleHints,
    blocks: analyzedBlocks,
  }

  const outPath = path.join(repoRoot, 'docs', 'v40', 'batch9', 'css-blocks.json')
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2))
  return out
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = runBatch9CssAudit()
  console.log(
    `BATCH9_CSS_AUDIT_OK: blocks=${res.totals.styleBlockCount} rules=${res.totals.totalRuleCount} decls=${res.totals.totalDeclarationCount} uniqueSelectors=${res.totals.uniqueSelectorCount} occurrences=${res.totals.totalSelectorOccurrences} vars=${res.totals.uniqueCssVariableCount} media=${res.totals.uniqueMediaQueryCount} exactMatch=${res.exactCssFile.matchesAll13BlocksVerbatim}`,
  )
}
