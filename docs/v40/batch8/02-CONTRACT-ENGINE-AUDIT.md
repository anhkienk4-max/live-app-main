# Batch 8.2 — P0-03 Contract Registry Engine Audit & Overhaul

## 1. Fixes Implemented
1. **TypeScript Compiler AST Schema Hasher** (`scripts/v40/ts-contract-hasher.mjs`):
   - Uses `typescript` (`ts.createProgram` + `ts.TypeChecker` with `strictNullChecks: true`) across `lib/v40-frontend/contracts/{roles,common,storage,domain,dataSource}.ts`.
   - Canonicalizes every method on `V40DataSource`, `V40StorageDataSource`, and `V40DemoControls`, including parameter optionality, return/Promise types, nested objects (sorted keys), `null` vs `undefined` vs non-null unions, arrays, literal unions/enums, and shared envelopes (`V40AsyncResult`, `V40Error`, `V40ErrorCode`, `V40PageResult`, `V40BulkMutationResult`, `V40Capabilities`).
   - Whitespace, JSDoc comments, and property declaration order produce identical hashes (`GEN-022`).
2. **Structured Evidence & Strict Invalidation** (`scripts/v40/contract-registry-engine.mjs`):
   - Added `isEvidenceValidForContract()` requiring structured `{ contractId, contractVersion, schemaHash, frontendSourceSha, backendSourceSha, scope, result, ... }`.
   - Any change to `version`, `schemaHash`, `backendReviewedSha`, or affected `frontendTestedSha` invalidates `testStatus` -> `PENDING_REVALIDATION`, sets `needsRevalidation: true`, downgrades `ALIGNED` -> `PENDING_REVIEW`, and preserves full `history` and `testEvidence`.
   - Enforces zero false `ALIGNED`: requires published backend branch (`backendBranchExists && backendSha`), matching `version` & `schemaHash`, `backendEntry.testStatus === 'PASS'`, `remainingGaps.length === 0`, and valid `cross_lane` PASS evidence bound to exact current SHAs. Frontend-only or legacy string PASS never produces `ALIGNED`. `ownerAcceptance` is never mutated automatically.

## 2. Regression Suite Coverage (GEN-001 to GEN-024)
Executed via `node --import ./tests/typescript-alias-loader.mjs --test tests/v40-frontend/contract-doc-generator.test.ts` (exit code 0):
- **GEN-001..GEN-012**: `string->number`, `required->optional`, `optional->required`, `nullable<->non-nullable`, nested fields, array items, enum/union changes, input/output changes, error envelope, and bulk transaction result all produce distinct `schemaHash` values.
- **GEN-013..GEN-016, GEN-020**: Version bump, hash mutation, `backendSha` change, and mismatched evidence SHA invalidate prior `ALIGNED` / `PASS`.
- **GEN-017..GEN-019, GEN-021..GEN-023**: Unpublished backend, missing backend contract, missing evidence, idempotent double-run, formatting/comment invariance, and strict valid cross-lane `ALIGNED`.
- **GEN-024**: Reproduces legacy `MOD-04` stale-PASS bug (old version + old hash + legacy string PASS + `ALIGNED`) and verifies the upgraded engine forces `PENDING_REVIEW`, `PENDING_REVALIDATION`, and `needsRevalidation: true`.
