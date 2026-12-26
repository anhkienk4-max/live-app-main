# Batch 8.7 — Contract Sync & Non-Overwriting Engine Audit

- **Verified Contract SHA**: `01bfbd7c4309004048d01b6e45b77b87facdf91c`
- **Engine**: `scripts/v40/contract-registry-engine.mjs` + `scripts/v40/ts-contract-hasher.mjs`

## 1. Root Cause Fixed in Batch 8 (P0-03 & AST Determinism)
1. **TypeScript Compiler API AST Hasher (`scripts/v40/ts-contract-hasher.mjs`)**:
   - Replaced shallow text heuristics with real `ts.createProgram` + `ts.TypeChecker` (`strictNullChecks: true`) across `roles.ts`, `common.ts`, `storage.ts`, `domain.ts`, and `dataSource.ts` (`94` extracted methods + `7` shared envelope types).
   - Fixed non-deterministic hashing discovered during Batch 8 sync on `V40-MOD-16` (`storage.uploadFile`, `storage.retryUpload`, `storage`) caused by deep DOM global traversal (`File | Blob -> ReadableStream -> ...`) hitting recursion limits: mapped Web/DOM builtins (`File`, `Blob`, `FormData`, `Date`, `URL`, `Uint8Array`, `ArrayBuffer`, `ReadableStream`, `AbortSignal`, `RegExp`, `Error`, `Map`, `Set`) deterministically to `{ kind: 'builtin', name }`.
   - Verified with `GEN-025` across 3 consecutive calls (`tests/v40-frontend/contract-doc-generator.test.ts`): **94/94 method hashes identical**.
2. **Strict Validation & Anti-Auto-ALIGNED Rules (`contract-registry-engine.mjs`)**:
   - Stale version, schemaHash, backendSha, or evidence SHA mismatch invalidates `ALIGNED` -> `PENDING_REVIEW` and stale `PASS` -> `PENDING_REVALIDATION` (`needsRevalidation: true`).
   - Unconditional block against promoting to `ALIGNED` when `origin/codex/v40-backend-preparation` is `NOT_PUBLISHED_YET` or `scope !== 'cross_lane'`.

## 2. Consecutive 2x Generator Sync Output (`generate-contract-docs.mjs`)
- **Total Contracts**: `31` (`V40-MOD-00` .. `V40-MOD-30`)
- **Compatibility Status**: `31 FRONTEND_READY`, `0 ALIGNED`, `0 CONTRACT_MISMATCH`, `0 BLOCKED`
- **Backend Ref Check (`origin/codex/v40-backend-preparation`)**: `NOT_PUBLISHED_YET` (`backendBranchExists: false`, `backendSha: null`)
- **Test Status & Revalidation**: `31 PASS` (`frontend_only` structured evidence bound to `01bfbd7c4309004048d01b6e45b77b87facdf91c` and current AST `schemaHash`), `needsRevalidationIds: []` (`0` contracts needing revalidation across 2 consecutive runs)
- **Owner Acceptance**: `31 PENDING` (preserved across regenerations)
- **Action Coverage**: Populated from actual `docs/v40/evidence/batch8/coverage-by-module.json` counts per contract without inflating `MANUAL_REVIEW_REQUIRED` occurrences.
- **Generated Deliverables**: `docs/v40-frontend/contracts/{contract-registry.json,sync-state.json,compatibility-report.json,change-requests.json}` and `docs/v40-frontend/00..08.md`.
