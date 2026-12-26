# Batch 8 — Frontend-to-Backend Codex Integration Handoff

- **Frontend Branch**: `feat/v40-full-react-frontend`
- **PR Target**: `anhkienk4-max/live-app-main#214` (`feat/v40-full-react-frontend` -> `integration/ui-v40-preview`, **OPEN / DO NOT MERGE BY AGENTS**)
- **Verified Frontend SHAs**:
  - App / UI / Playwright / Visual / Coverage SHA: `7b4a548941c15b7c45f206559f217aea8f2d7ea2`
  - Contract AST Hasher / Node Test SHA: `01bfbd7c4309004048d01b6e45b77b87facdf91c`
- **Reference HTML SHA-256**: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`

## 1. What Codex Backend Adapter (`lib/v40-backend/`) Must Implement
1. Implement `V40DataSource` from [contracts/index.ts](../lib/v40-frontend/contracts/index.ts) inside `lib/v40-backend/`, keeping `demoControls?: undefined`.
2. **Recurring Shifts Parity (Batch 8 P0-02)**:
   - Implement `previewRecurringShifts(input)` as strictly read-only (`dryRun`) returning `totalPlanned`, `validCount`, `duplicateCount`, `invalidCount`, `items[]`.
   - Support `1..365` shifts (`endType: 'date' | 'count' | 'never'`, `interval: 1..365`, `weekdays[]`, monthly exact calendar day `dt.getUTCDate() === start.getUTCDate()`), `streamAccountName`, `assistCoverage`, `idempotencyKey`, and `transactionMode: 'partial' | 'atomic'` (rollback DB transaction & emit zero audit entries on `atomic` conflict).
3. **Storage Separation (Batch 8 P0-06 + CR-P0-04)**:
   - Implement `V40StorageDataSource` (`getProviderStatus`, `listRoutingRules`, `listResourceRegistry`, `listFiles`, `validateFile`, `uploadFile`, `cancelUpload`, `retryUpload`, `getDownloadReference`, `getPreviewReference`, `attachFile`, `updateFileMetadata`, `listFileHistory`, `getAccessCapabilities`, `deleteFile`) backed by real Supabase Storage + Google Drive/OneDrive ACL, setting `isSimulatedDemo: false`.
4. **Concurrency & Versioning**:
   - Enforce `expectedVersion` and return `STALE_DATA` / `CONCURRENT_CHANGE` across Shift, Recurring, Swap, Staffing, Studio Booking, Attendance, and Payroll mutations.
5. **Two-Way Contract Sync (`origin/codex/v40-backend-preparation`)**:
   - Publish `docs/v40-backend/contracts/{contract-registry.json,sync-state.json,compatibility-report.json}` matching the TS AST `schemaHash` values in [contract-registry.json](./contracts/contract-registry.json).
   - Once cross-lane integration tests pass with `scope: 'cross_lane'` and matching `schemaHash` + SHAs + 0 remaining gaps, re-running `node scripts/v40/generate-contract-docs.mjs` will promote eligible modules from `FRONTEND_READY` to `ALIGNED`.

## 2. Known Items Still Open for Codex & Owner
- `origin/codex/v40-backend-preparation`: `NOT_PUBLISHED_YET` (`0/31 ALIGNED`).
- All documented backend gaps preserved in [06-backend-gap-report.md](./06-backend-gap-report.md).
- `726 / 4822` interaction occurrences remain classified as `MANUAL_REVIEW_REQUIRED` (`UNMATCHED_DOM_TRIGGER_TEXT`); `ownerAcceptance` remains `PENDING`.
- `scripts/memory-validate.mjs`: `.agents/memory/` snapshot is intentionally left for final coordinated update so Codex lanes are not disrupted.
