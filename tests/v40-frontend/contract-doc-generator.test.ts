import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { extractTypeScriptContractSchemas } from '../../scripts/v40/ts-contract-hasher.mjs'
import {
  buildCompatibilityReport,
  buildModuleDefinitions,
  buildSyncState,
  CONTRACT_VERSION,
  computeSchemaHash,
  reconcileChangeRequests,
  reconcileContractRegistry,
  renderContractMarkdownDocs,
} from '../../scripts/v40/contract-registry-engine.mjs'

function hashFromVirtualSource(tsSource: string): string {
  const schemas = extractTypeScriptContractSchemas({
    contractFiles: ['virtual-contracts.ts'],
    virtualFiles: { 'virtual-contracts.ts': tsSource },
  })
  return computeSchemaHash(
    {
      contractId: 'V40-MOD-TEST',
      module: 'Test Module',
      version: '1.1.0-provisional',
      sourcePath: 'virtual-contracts.ts',
      dataSourceMethods: ['submitItem'],
      requiredFields: ['id'],
      permissionCapabilities: ['canEdit'],
      validationRules: ['non-empty'],
      errorCodes: ['VALIDATION_ERROR'],
      subContracts: ['TEST.SUBMIT'],
    },
    schemas,
  )
}

function makeBaseContractTs(body: string): string {
  return `
export type V40ErrorCode = 'VALIDATION_ERROR' | 'PERMISSION_DENIED' | 'STALE_DATA';
export interface V40Error { code: V40ErrorCode; message: string; retryable: boolean; }
export type V40AsyncResult<T> = { ok: true; data: T } | { ok: false; error: V40Error };
export interface V40PageResult<T> { items: T[]; total: number; page: number; pageSize: number; }
export type V40BulkOutcome = 'committed' | 'partial_committed' | 'rolled_back';
export interface V40BulkMutationResult { batchId: string; transactionOutcome: V40BulkOutcome; succeededCount: number; }
export interface V40Capabilities { canView: boolean; canEdit: boolean; }
${body}
`
}

test('GEN-001 to GEN-012 & GEN-022: TS AST schema hash catches semantic changes and ignores formatting/order/comments', () => {
  const baseTs = makeBaseContractTs(`
export type ItemStatus = 'draft' | 'published';
export interface NestedMeta { tag: string; count: number; }
export interface SubmitInput {
  id: string;
  label: string;
  note?: string;
  nullableRef: string | null;
  meta: NestedMeta;
  tags: string[];
  status: ItemStatus;
}
export interface SubmitOutput { ok: boolean; status: ItemStatus; version: number; }
export interface V40DataSource {
  submitItem(input: SubmitInput): Promise<V40AsyncResult<SubmitOutput>>;
}
`)
  const baseHash = hashFromVirtualSource(baseTs)

  // GEN-001: string -> number
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace('label: string;', 'label: number;')),
    baseHash,
    'GEN-001 string->number',
  )
  // GEN-002: required -> optional
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace('label: string;', 'label?: string;')),
    baseHash,
    'GEN-002 required->optional',
  )
  // GEN-003: optional -> required
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace('note?: string;', 'note: string;')),
    baseHash,
    'GEN-003 optional->required',
  )
  // GEN-004: nullable -> non-nullable
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace('nullableRef: string | null;', 'nullableRef: string;')),
    baseHash,
    'GEN-004 nullable->non-nullable',
  )
  // GEN-005: non-nullable -> nullable
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace('label: string;', 'label: string | null;')),
    baseHash,
    'GEN-005 non-nullable->nullable',
  )
  // GEN-006: nested field change
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace('tag: string;', 'tag: number;')),
    baseHash,
    'GEN-006 nested field',
  )
  // GEN-007: array item change
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace('tags: string[];', 'tags: number[];')),
    baseHash,
    'GEN-007 array item',
  )
  // GEN-008: enum/union member change
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace("'published'", "'archived'")),
    baseHash,
    'GEN-008 enum change',
  )
  // GEN-009: input param change
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace('submitItem(input: SubmitInput)', 'submitItem(input: SubmitInput, force?: boolean)')),
    baseHash,
    'GEN-009 input change',
  )
  // GEN-010: output type change
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace('version: number;', 'version: string;')),
    baseHash,
    'GEN-010 output change',
  )
  // GEN-011: error envelope change
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace("retryable: boolean;", "retryable: boolean; detail?: string;")),
    baseHash,
    'GEN-011 error envelope change',
  )
  // GEN-012: bulk transaction result change
  assert.notEqual(
    hashFromVirtualSource(baseTs.replace("'rolled_back'", "'noop_all_skipped'")),
    baseHash,
    'GEN-012 bulk transaction result',
  )

  // GEN-022: formatting, JSDoc comments & field declaration order MUST NOT change schemaHash
  const reformatted = makeBaseContractTs(`
// Added documentation comment
export type ItemStatus = 'published' | 'draft';
export interface NestedMeta {
  count: number; // reordered
  tag: string;
}
export interface SubmitInput {
  tags: string[];
  status: ItemStatus;
  nullableRef: string | null;
  meta: NestedMeta;
  note?: string;
  label: string;
  id: string;
}
export interface SubmitOutput { version: number; status: ItemStatus; ok: boolean; }
export interface V40DataSource {
  submitItem(
    input: SubmitInput
  ): Promise<V40AsyncResult<SubmitOutput>>;
}
`)
  assert.equal(hashFromVirtualSource(reformatted), baseHash, 'GEN-022 formatting & field order invariance')
})

test('GEN-013 to GEN-024: revalidation, ALIGNED gating, history preservation & MOD-04 stale PASS repro', () => {
  const defs = buildModuleDefinitions({ actions: [] })
  const mod04 = defs.find(d => d.contractId === 'V40-MOD-04')
  const mod09 = defs.find(d => d.contractId === 'V40-MOD-09')
  assert.ok(mod04 && mod09)

  // GEN-021: Running generator twice without changes preserves state
  const r1 = reconcileContractRegistry({
    existingRegistry: null,
    definitions: defs,
    frontendSourceSha: 'sha-f1',
    frontendTestedSha: 'sha-f1',
    backendSync: { backendBranchExists: false, backendSha: null, backendRegistry: null },
  })
  const r2 = reconcileContractRegistry({
    existingRegistry: r1,
    definitions: defs,
    frontendSourceSha: 'sha-f1',
    frontendTestedSha: 'sha-f1',
    backendSync: { backendBranchExists: false, backendSha: null, backendRegistry: null },
  })
  assert.deepEqual(r2.contracts[0], r1.contracts[0], 'GEN-021 idempotent across runs')

  // GEN-017 & GEN-019: Frontend-only PASS with unpublished backend stays non-ALIGNED
  r1.contracts[0].testStatus = 'PASS'
  r1.contracts[0].compatibilityStatus = 'ALIGNED'
  r1.contracts[0].testEvidence = [
    {
      contractId: r1.contracts[0].contractId,
      contractVersion: r1.contracts[0].version,
      schemaHash: r1.contracts[0].schemaHash,
      frontendSourceSha: 'sha-f1',
      backendSourceSha: null,
      scope: 'frontend_only',
      testSuite: 'demo-adapter.contract.test.ts',
      testCase: 'contract',
      result: 'PASS',
      timestamp: '2026-12-25T10:00:00Z',
      evidencePath: 'tests/v40-frontend/demo-adapter.contract.test.ts',
    },
  ]
  const gen17 = reconcileContractRegistry({
    existingRegistry: r1,
    definitions: defs,
    frontendSourceSha: 'sha-f1',
    backendSync: { backendBranchExists: false, backendSha: null, backendRegistry: null },
  })
  assert.notEqual(gen17.contracts[0].compatibilityStatus, 'ALIGNED', 'GEN-017 backend unpublished cannot be ALIGNED')

  // GEN-018: Backend published but missing contract stays PENDING_REVIEW
  const gen18 = reconcileContractRegistry({
    existingRegistry: r1,
    definitions: defs,
    frontendSourceSha: 'sha-f1',
    backendSync: {
      backendBranchExists: true,
      backendSha: 'sha-b1',
      backendRegistry: { contracts: [] },
    },
  })
  assert.equal(gen18.contracts[0].compatibilityStatus, 'PENDING_REVIEW', 'GEN-018 backend missing contract')

  // GEN-023: Matching backend + exact cross_lane PASS evidence + zero gaps => ALIGNED & preserves ownerAcceptance
  const mod01Def = defs.find(d => d.contractId === 'V40-MOD-01')!
  const alignedSeed = reconcileContractRegistry({
    existingRegistry: null,
    definitions: defs,
    frontendSourceSha: 'sha-f1',
    frontendTestedSha: 'sha-f1',
    backendSync: { backendBranchExists: false, backendSha: null, backendRegistry: null },
  })
  const mod01 = alignedSeed.contracts.find(c => c.contractId === 'V40-MOD-01')!
  mod01.ownerAcceptance = 'ACCEPTED'
  mod01.remainingGaps = []
  mod01.testEvidence = [
    {
      contractId: 'V40-MOD-01',
      contractVersion: mod01Def.version,
      schemaHash: mod01Def.schemaHash,
      frontendSourceSha: 'sha-f1',
      backendSourceSha: 'sha-b1',
      scope: 'cross_lane',
      testSuite: 'cross-lane.spec.ts',
      testCase: 'MOD-01-COMPAT',
      result: 'PASS',
      timestamp: '2026-12-25T10:00:00Z',
      evidencePath: 'tests/v40-backend/mod01.test.ts',
    },
  ]
  const gen23 = reconcileContractRegistry({
    existingRegistry: alignedSeed,
    definitions: defs,
    frontendSourceSha: 'sha-f1',
    frontendTestedSha: 'sha-f1',
    backendSync: {
      backendBranchExists: true,
      backendSha: 'sha-b1',
      backendRegistry: {
        contracts: [
          {
            contractId: 'V40-MOD-01',
            version: mod01Def.version,
            schemaHash: mod01Def.schemaHash,
            testStatus: 'PASS',
          },
        ],
      },
    },
  })
  const aligned01 = gen23.contracts.find(c => c.contractId === 'V40-MOD-01')!
  assert.equal(aligned01.compatibilityStatus, 'ALIGNED', 'GEN-023 valid cross_lane achieves ALIGNED')
  assert.equal(aligned01.ownerAcceptance, 'ACCEPTED', 'GEN-023 preserves ownerAcceptance')
  assert.equal(aligned01.needsRevalidation, false)

  // GEN-013, GEN-014, GEN-015, GEN-016, GEN-020: Any version, hash, backendSha, or evidence SHA mismatch invalidates ALIGNED & stale PASS
  const gen13 = reconcileContractRegistry({
    existingRegistry: gen23,
    definitions: defs.map(d => (d.contractId === 'V40-MOD-01' ? { ...d, version: '1.2.0-provisional' } : d)),
    frontendSourceSha: 'sha-f1',
    frontendTestedSha: 'sha-f1',
    backendSync: {
      backendBranchExists: true,
      backendSha: 'sha-b1',
      backendRegistry: {
        contracts: [{ contractId: 'V40-MOD-01', version: '1.2.0-provisional', schemaHash: mod01Def.schemaHash, testStatus: 'PASS' }],
      },
    },
  })
  assert.equal(gen13.contracts.find(c => c.contractId === 'V40-MOD-01')!.compatibilityStatus, 'PENDING_REVIEW', 'GEN-013 version bump invalidates ALIGNED')
  assert.equal(gen13.contracts.find(c => c.contractId === 'V40-MOD-01')!.testStatus, 'PENDING_REVALIDATION', 'GEN-013 invalidates stale PASS')

  const gen14 = reconcileContractRegistry({
    existingRegistry: gen23,
    definitions: defs.map(d => (d.contractId === 'V40-MOD-01' ? { ...d, schemaHash: 'new-schema-hash' } : d)),
    frontendSourceSha: 'sha-f1',
    frontendTestedSha: 'sha-f1',
    backendSync: {
      backendBranchExists: true,
      backendSha: 'sha-b1',
      backendRegistry: {
        contracts: [{ contractId: 'V40-MOD-01', version: mod01Def.version, schemaHash: 'new-schema-hash', testStatus: 'PASS' }],
      },
    },
  })
  assert.equal(gen14.contracts.find(c => c.contractId === 'V40-MOD-01')!.needsRevalidation, true, 'GEN-014 hash change triggers revalidation')
  assert.equal(gen14.contracts.find(c => c.contractId === 'V40-MOD-01')!.testStatus, 'PENDING_REVALIDATION')

  const gen15 = reconcileContractRegistry({
    existingRegistry: gen23,
    definitions: defs,
    frontendSourceSha: 'sha-f1',
    frontendTestedSha: 'sha-f1',
    backendSync: {
      backendBranchExists: true,
      backendSha: 'sha-b2-changed',
      backendRegistry: {
        contracts: [{ contractId: 'V40-MOD-01', version: mod01Def.version, schemaHash: mod01Def.schemaHash, testStatus: 'PASS' }],
      },
    },
  })
  assert.equal(gen15.contracts.find(c => c.contractId === 'V40-MOD-01')!.compatibilityStatus, 'PENDING_REVIEW', 'GEN-015 backendSha change invalidates ALIGNED')

  const gen16and20 = reconcileContractRegistry({
    existingRegistry: gen23,
    definitions: defs,
    frontendSourceSha: 'sha-f2-changed',
    frontendTestedSha: 'sha-f2-changed',
    backendSync: {
      backendBranchExists: true,
      backendSha: 'sha-b1',
      backendRegistry: {
        contracts: [{ contractId: 'V40-MOD-01', version: mod01Def.version, schemaHash: mod01Def.schemaHash, testStatus: 'PASS' }],
      },
    },
  })
  assert.equal(gen16and20.contracts.find(c => c.contractId === 'V40-MOD-01')!.compatibilityStatus, 'PENDING_REVIEW', 'GEN-016/020 evidence from another SHA cannot hold ALIGNED')

  // GEN-024: Reproduce exact Owner finding on MOD-04 (old legacy string PASS + schema/version mutation cannot stay PASS or re-promote to ALIGNED)
  const mod04Legacy = structuredClone(alignedSeed)
  const mod04Entry = mod04Legacy.contracts.find(c => c.contractId === 'V40-MOD-04')!
  mod04Entry.version = '1.0.0-old'
  mod04Entry.schemaHash = 'old-hash-000'
  mod04Entry.testStatus = 'PASS'
  mod04Entry.compatibilityStatus = 'ALIGNED'
  mod04Entry.remainingGaps = []
  mod04Entry.testEvidence = ['tests/v40-frontend/demo-adapter.contract.test.ts']

  const mod04After = reconcileContractRegistry({
    existingRegistry: mod04Legacy,
    definitions: defs,
    frontendSourceSha: 'sha-f1',
    frontendTestedSha: 'sha-f1',
    backendSync: {
      backendBranchExists: true,
      backendSha: 'sha-b1',
      backendRegistry: {
        contracts: [{ contractId: 'V40-MOD-04', version: mod04.version, schemaHash: mod04.schemaHash, testStatus: 'PASS' }],
      },
    },
  })
  const mod04Reconciled = mod04After.contracts.find(c => c.contractId === 'V40-MOD-04')!
  assert.equal(mod04Reconciled.compatibilityStatus, 'PENDING_REVIEW', 'GEN-024 blocks auto-ALIGNED from legacy/stale PASS')
  assert.equal(mod04Reconciled.testStatus, 'PENDING_REVALIDATION', 'GEN-024 invalidates stale PASS')
  assert.equal(mod04Reconciled.needsRevalidation, true)
  assert.equal(mod04Reconciled.history.length, 1)
})

test('Duplicate contractId throws and rendered docs have zero file:/// links', () => {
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

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v40-docgen-'))
  try {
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
    assert.equal(CONTRACT_VERSION, '1.1.0-provisional')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('GEN-025: extractTypeScriptContractSchemas is deterministic across repeated calls for DOM builtin types', () => {
  const s1 = extractTypeScriptContractSchemas({ repoRoot: process.cwd() })
  const s2 = extractTypeScriptContractSchemas({ repoRoot: process.cwd() })
  const s3 = extractTypeScriptContractSchemas({ repoRoot: process.cwd() })
  assert.deepEqual(s2.methodHashes, s1.methodHashes, 'GEN-025 call 2 methodHashes must equal call 1')
  assert.deepEqual(s3.methodHashes, s1.methodHashes, 'GEN-025 call 3 methodHashes must equal call 1')
  assert.ok(s1.methodHashes['storage.uploadFile'], 'storage.uploadFile hash present')
  assert.equal(s2.methodHashes['storage.uploadFile'], s1.methodHashes['storage.uploadFile'])
  assert.equal(s2.methodHashes['storage.retryUpload'], s1.methodHashes['storage.retryUpload'])
})
