import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  buildCompatibilityReport,
  buildModuleDefinitions,
  buildSyncState,
  CONTRACT_VERSION,
  reconcileChangeRequests,
  reconcileContractRegistry,
  renderContractMarkdownDocs,
} from '../../scripts/v40/contract-registry-engine.mjs'

test('1. Generator runs twice without losing data or mutating unchanged state', () => {
  const defs = buildModuleDefinitions({ actions: [] })
  const r1 = reconcileContractRegistry({
    existingRegistry: null,
    definitions: defs,
    frontendSourceSha: 'sha-test-1',
    backendSync: { backendSha: null, backendRegistry: null },
    nowIso: '2026-12-25T10:00:00Z',
  })
  assert.equal(r1.totalContracts, 31)

  // Annotate first contract as FRONTEND_READY with testEvidence
  r1.contracts[0].compatibilityStatus = 'FRONTEND_READY'
  r1.contracts[0].testStatus = 'PASS'
  r1.contracts[0].testEvidence = ['tests/v40-frontend/demo-adapter.contract.test.ts']

  const r2 = reconcileContractRegistry({
    existingRegistry: r1,
    definitions: defs,
    frontendSourceSha: 'sha-test-1',
    backendSync: { backendSha: null, backendRegistry: null },
    nowIso: '2026-12-25T11:00:00Z',
  })
  assert.deepEqual(r2.contracts[0], r1.contracts[0])
})

test('2 & 4. ALIGNED contract, testEvidence, and ownerAcceptance are preserved when schemaHash & version are unchanged', () => {
  const defs = buildModuleDefinitions({ actions: [] })
  const initial = reconcileContractRegistry({
    existingRegistry: null,
    definitions: defs,
    frontendSourceSha: 'sha-front',
    backendSync: { backendSha: 'sha-back', backendRegistry: null },
  })
  const cal = initial.contracts.find(c => c.contractId === 'V40-MOD-04')
  assert.ok(cal)
  cal.compatibilityStatus = 'ALIGNED'
  cal.testStatus = 'PASS'
  cal.ownerAcceptance = 'ACCEPTED'
  cal.testEvidence = ['e2e/v40-calendar.spec.ts#L1-L40']
  cal.remainingGaps = []

  const second = reconcileContractRegistry({
    existingRegistry: initial,
    definitions: defs,
    frontendSourceSha: 'sha-front-next',
    backendSync: { backendSha: 'sha-back', backendRegistry: null },
  })
  const calAfter = second.contracts.find(c => c.contractId === 'V40-MOD-04')
  assert.ok(calAfter)
  assert.equal(calAfter.compatibilityStatus, 'ALIGNED')
  assert.equal(calAfter.needsRevalidation, false)
  assert.equal(calAfter.ownerAcceptance, 'ACCEPTED')
  assert.equal(calAfter.testStatus, 'PASS')
  assert.deepEqual(calAfter.testEvidence, ['e2e/v40-calendar.spec.ts#L1-L40'])
})

test('3. Modified contract is detected, downgraded from ALIGNED to PENDING_REVIEW, and keeps testEvidence/ownerAcceptance', () => {
  const defs = buildModuleDefinitions({ actions: [] })
  const initial = reconcileContractRegistry({
    existingRegistry: null,
    definitions: defs,
    frontendSourceSha: 'sha-1',
    backendSync: { backendSha: 'sha-b1', backendRegistry: null },
  })
  const target = initial.contracts.find(c => c.contractId === 'V40-MOD-09')
  assert.ok(target)
  target.compatibilityStatus = 'ALIGNED'
  target.ownerAcceptance = 'ACCEPTED'
  target.testStatus = 'PASS'
  target.testEvidence = ['tests/v40-frontend/staffing.test.ts']

  // Mutate V40-MOD-09 schemaHash
  const modifiedDefs = defs.map(d =>
    d.contractId === 'V40-MOD-09'
      ? { ...d, version: CONTRACT_VERSION, schemaHash: 'changed-hash-value' }
      : d,
  )

  const after = reconcileContractRegistry({
    existingRegistry: initial,
    definitions: modifiedDefs,
    frontendSourceSha: 'sha-2',
    backendSync: { backendSha: 'sha-b1', backendRegistry: null },
  })
  const updated = after.contracts.find(c => c.contractId === 'V40-MOD-09')
  assert.ok(updated)
  assert.equal(updated.compatibilityStatus, 'PENDING_REVIEW')
  assert.equal(updated.needsRevalidation, true)
  assert.equal(updated.ownerAcceptance, 'ACCEPTED')
  assert.deepEqual(updated.testEvidence, ['tests/v40-frontend/staffing.test.ts'])
  assert.equal(updated.history.length, 1)
})

test('5. Duplicate contractId throws immediately', () => {
  const defs = buildModuleDefinitions({ actions: [] })
  assert.throws(
    () =>
      reconcileContractRegistry({
        existingRegistry: null,
        definitions: [...defs, defs[0]],
        frontendSourceSha: 'sha-dup',
        backendSync: { backendSha: null, backendRegistry: null },
      }),
    /DUPLICATE_CONTRACT_ID/,
  )
})

test('Rendered markdown documentation uses relative GitHub paths with zero file:/// URLs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v40-docgen-'))
  try {
    const defs = buildModuleDefinitions({ actions: [] })
    const registry = reconcileContractRegistry({
      existingRegistry: null,
      definitions: defs,
      frontendSourceSha: 'sha-doc',
      backendSync: { backendSha: null, backendRegistry: null },
    })
    const syncState = buildSyncState({
      existingSyncState: null,
      registry,
      backendSync: {
        backendBranch: 'codex/v40-backend-preparation',
        backendBranchExists: false,
        backendSha: null,
        syncStatus: 'NOT_PUBLISHED_YET',
      },
    })
    const compatibilityReport = buildCompatibilityReport({ registry, syncState })
    const changeRequests = reconcileChangeRequests({ existingChangeRequests: null })

    renderContractMarkdownDocs({
      docDir: tmpDir,
      registry,
      actionRegistry: {
        summary: { uniqueActions: 0, totalOccurrences: 0, byRole: { Admin: 0, Leader: 0, Member: 0 }, bySurface: {} },
        actions: [],
      },
      syncState,
      changeRequests,
      compatibilityReport,
      screenInv: { meta: { sidebarItemCount: 30 }, screens: [], calendarTabs: [] },
      compInv: { meta: { uniqueEffectiveFunctions: 1948, redefinedFunctions: [] } },
      cssInv: { meta: { htmlSha256: 'test', styleBlockCount: 13, cssVariableCount: 135, uniqueSelectorCount: 4442, mediaQueryCount: 58 } },
      actionInv: { meta: { staticActionTriggerCount: 103, globalEventListenerCount: 117 } },
    })

    for (let i = 0; i <= 8; i++) {
      const files = fs.readdirSync(tmpDir).filter(f => f.startsWith(`0${i}-`))
      assert.equal(files.length, 1)
      const content = fs.readFileSync(path.join(tmpDir, files[0]), 'utf8')
      assert.equal(content.includes('file:///'), false, `${files[0]} must not contain file:/// paths`)
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
