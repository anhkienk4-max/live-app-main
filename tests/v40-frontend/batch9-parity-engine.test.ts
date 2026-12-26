import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createRequire } from 'node:module'
import {
  compareDomTrees,
  comparePngFilesStrict,
  compareSemanticSubtrees,
  evaluateScenarioVerdict,
} from '../../scripts/v40/batch9-parity-engine.mjs'

const require = createRequire(path.join(process.cwd(), 'package.json'))
const sharp = require('sharp')

async function makeSolidPng(filePath, width, height, rgba, flipPixel = null) {
  const buf = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4
    buf[idx] = rgba[0]
    buf[idx + 1] = rgba[1]
    buf[idx + 2] = rgba[2]
    buf[idx + 3] = rgba[3]
  }
  if (flipPixel) {
    const idx = (flipPixel.y * width + flipPixel.x) * 4
    buf[idx] = flipPixel.rgba[0]
    buf[idx + 1] = flipPixel.rgba[1]
    buf[idx + 2] = flipPixel.rgba[2]
    buf[idx + 3] = flipPixel.rgba[3]
  }
  await sharp(buf, { raw: { width, height, channels: 4 } }).png().toFile(filePath)
}

test('NEG-01: parity engine detects missing button and changed text in DOM comparison', () => {
  const htmlDom = {
    tag: 'body',
    id: '',
    className: '',
    ownText: '',
    children: [
      {
        tag: 'main',
        id: 'main',
        className: '',
        ownText: '',
        children: [
          { tag: 'h1', id: '', className: '', ownText: 'Tổng quan vận hành', children: [] },
          { tag: 'button', id: '', className: 'btn primary', ownText: 'Tạo ca mới', children: [] },
        ],
      },
    ],
  }
  const missingButtonDom = {
    tag: 'body',
    id: '',
    className: '',
    ownText: '',
    children: [
      {
        tag: 'main',
        id: 'main',
        className: '',
        ownText: '',
        children: [
          { tag: 'h1', id: '', className: '', ownText: 'Tổng quan cũ', children: [] },
        ],
      },
    ],
  }

  const diff = compareDomTrees(htmlDom, missingButtonDom)
  assert.ok(diff.diffCount >= 2, 'must detect missing button AND changed heading text')
  assert.ok(diff.diffs.some(d => d.type === 'CHILD_COUNT_MISMATCH' || d.type === 'MISSING_NODE_IN_REACT'))
  assert.ok(diff.diffs.some(d => d.type === 'TEXT_MISMATCH' && d.expected === 'Tổng quan vận hành'))
})

test('NEG-02 & NEG-03 & NEG-04: parity engine detects 1px shift, dimension mismatch, and missing screenshot file', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'b9-neg-'))
  try {
    const imgA = path.join(tmpDir, 'html.png')
    const imgBExact = path.join(tmpDir, 'react-exact.png')
    const imgB1px = path.join(tmpDir, 'react-1px.png')
    const imgBGeom = path.join(tmpDir, 'react-geom.png')
    const missingImg = path.join(tmpDir, 'missing.png')

    await makeSolidPng(imgA, 20, 20, [255, 255, 255, 255])
    await makeSolidPng(imgBExact, 20, 20, [255, 255, 255, 255])
    await makeSolidPng(imgB1px, 20, 20, [255, 255, 255, 255], { x: 10, y: 10, rgba: [254, 255, 255, 255] })
    await makeSolidPng(imgBGeom, 21, 20, [255, 255, 255, 255])

    const exact = await comparePngFilesStrict(imgA, imgBExact)
    assert.equal(exact.diffPixels, 0)
    assert.equal(evaluateScenarioVerdict({ pixelComparison: exact, domDiff: { diffCount: 0 }, styleDiffs: [] }).status, 'PASS_1_TO_1')

    const onePx = await comparePngFilesStrict(imgA, imgB1px, path.join(tmpDir, 'diff.png'))
    assert.equal(onePx.diffPixels, 1, 'must catch single-channel 1px change with zero tolerance')
    const onePxVerdict = evaluateScenarioVerdict({ pixelComparison: onePx, domDiff: { diffCount: 0 }, styleDiffs: [] })
    assert.equal(onePxVerdict.status, 'DIFF')
    assert.equal(onePxVerdict.exitOk, false)

    const geom = await comparePngFilesStrict(imgA, imgBGeom)
    assert.equal(geom.status, 'GEOMETRY_MISMATCH')
    assert.equal(evaluateScenarioVerdict({ pixelComparison: geom, domDiff: { diffCount: 0 }, styleDiffs: [] }).status, 'GEOMETRY_MISMATCH')

    const missing = await comparePngFilesStrict(imgA, missingImg)
    assert.equal(missing.status, 'BLOCKED')
    assert.equal(evaluateScenarioVerdict({ pixelComparison: missing, domDiff: { diffCount: 0 }, styleDiffs: [] }).status, 'BLOCKED')
    assert.equal(
      evaluateScenarioVerdict({ pixelComparison: exact, domDiff: { diffCount: 0 }, styleDiffs: [], domTruncated: true }).status,
      'REVIEW',
      'truncated DOM cannot pass 1:1',
    )
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('NEG-05: compares deep DOM beyond depth 6 and semantic subtrees through outer wrapper mismatches', () => {
  const deepLeafA = { tag: 'button', id: '', className: 'btn primary', ownText: 'Tạo ca mới', children: [] }
  const deepLeafB = { tag: 'button', id: '', className: 'btn', ownText: 'Tạo ca cũ', children: [] }
  const makeNested = (depth, leaf) =>
    depth === 0 ? leaf : { tag: 'div', id: '', className: `layer-${depth}`, ownText: '', children: [makeNested(depth - 1, leaf)] }

  const htmlBody = {
    tag: 'body',
    id: '',
    className: '',
    ownText: '',
    children: [
      { tag: 'main', id: 'main', className: '', ownText: '', children: [makeNested(8, deepLeafA)] },
    ],
  }
  const wrappedReactBody = {
    tag: 'body',
    id: '',
    className: '',
    ownText: '',
    children: [
      {
        tag: 'div',
        id: '',
        className: 'extra-wrapper',
        ownText: '',
        children: [{ tag: 'main', id: 'main', className: '', ownText: '', children: [makeNested(8, deepLeafB)] }],
      },
    ],
  }

  const sem = compareSemanticSubtrees(htmlBody, wrappedReactBody)
  assert.ok(sem.regions.main, 'must locate #main inside wrapper')
  assert.ok(sem.totalDiffs >= 2, 'must catch deep MISSING_CLASSES and TEXT_MISMATCH beyond depth 6')
})
