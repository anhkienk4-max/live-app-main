# ADA OPS Enterprise V40 — Backend Integration Handoff (Codex Phase 2)

> **Frontend Status**: **31/31 Modules Implemented (`FRONTEND_READY`)**, **34/34 Routes Playwright Verified**, **21/21 Visual Parity Pairs (`ADA_OPS_Enterprise_V40.html` 1:1)**, **Repo-Relative Links Only (No Local Filesystem URIs)**, **Zero Live Supabase/Storage Leaks in Demo Preview Mode**.

---

## 1. Architecture & Adapter Swap Contract

All V40 React UI screens strictly depend on the typed `V40DataSource` contract interface and never invoke Supabase, Google Drive, OneDrive, or legacy backend routes directly:

```
components/v40/{shell,common,screens}/**
        │  (consumes useV40Shell(), useV40Query(), useV40Mutation())
        ▼
lib/v40-frontend/data-sources/V40DataSourceProvider.tsx
        │  ├── Preview Mode (isV40DemoPreviewMode() === true) ──▶ v40DemoDataSource (isolated local store)
        │  └── Codex Phase 2 Backend Wiring                  ──▶ v40RealDataSource (to implement in lib/v40-backend/)
        ▼
lib/v40-frontend/contracts/{common,storage,domain,dataSource}.ts
```

### Exact Injection Entry Point for Codex
1. Implement `V40DataSource` (including `storage: V40StorageDataSource`, optional `demoControls?: V40DemoControls` left `undefined` in production) inside `lib/v40-backend/v40RealDataSource.ts`.
2. Wire `V40DataSourceProvider` (`lib/v40-frontend/data-sources/V40DataSourceProvider.tsx`) to accept or select `v40RealDataSource` whenever `!isV40DemoPreviewMode()`.
3. Execute the shared invariant contract suite against `v40RealDataSource`:
   - Contract definitions: [dataSource.ts](../../lib/v40-frontend/contracts/dataSource.ts)
   - Domain types & mutations: [domain.ts](../../lib/v40-frontend/contracts/domain.ts)
   - Storage & simulated demo boundary: [storage.ts](../../lib/v40-frontend/contracts/storage.ts)
   - Common envelope, optimistic concurrency, RBAC: [common.ts](../../lib/v40-frontend/contracts/common.ts)
   - Shared contract test runner: [contract-suite.ts](../../tests/v40-frontend/contract-suite.ts)

---

## 2. Critical Contract Guarantees (P0 Rules Preserved)

1. **Zero `any` & Strict `V40Result<T>` Envelopes**:
   Every read/write returns `{ ok: true, data, meta? } | { ok: false, error: { code, message, status?, currentVersion? } }`.
2. **Optimistic Concurrency (`expectedVersion` -> `STALE_DATA`)**:
   Write methods (`updateShift`, `assignStaffToShift`, `transitionSwapRequest`, `transitionLiveStatus`, `submitReport`, `reviewWorkforceIncident`, `resolveDataQualityCheck`, `togglePayrollPeriodLock`, `upsertBrand`, `upsertPlatform`, `upsertCampaign`, `upsertProductSku`, `storage.updateMetadata`, `storage.attachToShift`, `storage.deleteFile`, `toggleRule`, `toggleMaintenanceLock`) require `expectedVersion` and must fail with `error.code === 'STALE_DATA'` when a newer persisted version exists.
3. **RBAC & Actor Scoping Invariants**:
   - **Never accept client-controlled actor overrides** in real backend mode (`staffId` / `targetStaffId` only for Admin/Leader assignment targets; personal routes such as `my-payslip`, `registerForShift`, `selfAttendance` resolve actor strictly from verified session).
   - **Admin-only guards**: Company Payroll (`payroll`, `togglePayrollPeriodLock`), Admin Workspace (`admin`), System Maintenance (`maintenance`), and Account Provisioning enforce HTTP 403 / `FORBIDDEN` on backend and render structured 403 restricted UI on frontend.
   - **Single-identity Account/Role Switcher isolation**: `demoControls` (`switchRole`, `resetDemo`, `signOutDemo`) is strictly isolated under `V40DemoControls` and omitted (`undefined`) in real authenticated sessions.
4. **Simulated Storage Boundary**:
   `V40StorageDataSource` documents simulated upload progress, validation (`ALLOWED_EXTENSIONS`, `MAX_FILE_SIZE`), metadata update, attachment, and history in Demo Preview mode (`providerStatus.isSimulatedDemo = true`), while clearly presenting a persistent simulated-demo banner so owners/testers never mistake mock uploads for Google Drive / OneDrive / Supabase Storage persistence.
5. **Legacy Mode & Security Gate Preservation**:
   All `app/(dashboard)/**/page.tsx` files delegate cleanly between `<V40*Screen />` (when `isV40DemoPreviewMode()` is true — disabled whenever `VERCEL_ENV === 'production'`) and preserved `Legacy*Page` wrappers, keeping all existing security, RBAC, and static contract tests passing (65/65 PASS).

---

## 3. Ownership Boundaries

| Directory / File Group | Owner | Notes |
| --- | --- | --- |
| `lib/v40-frontend/**`, `components/v40/**`, `app/styles/v40*`, `scripts/v40/**`, `tests/v40-frontend/**`, `docs/v40/**`, `docs/v40-frontend/**` | **Anty (Frontend V40)** | Complete 1:1 presentation, demo adapter, contracts (`1.1.0-provisional`), parity tests |
| `lib/v40-backend/**`, `scripts/v40-backend/**`, `tests/v40-backend/**`, `docs/v40-backend/**` | **Codex (Backend Phase 2)** | Real Supabase/RPC adapter implementing `V40DataSource` + contract sync (`origin/codex/v40-backend-preparation` not published yet as of handoff) |

---

## 4. Contract Registry & Parity Evidence

- **31 Module Contracts (`V40-MOD-00` .. `V40-MOD-30`)**: [00-contract-index.md](./00-contract-index.md) and [contract-registry.json](../v40-frontend/contracts/contract-registry.json)
- **Visual Parity Report (HTML vs React across 1440px / 768px / 390px)**: [visual-comparison-report.html](./evidence/visual-comparison-report.html) & [visual-parity-summary.json](./evidence/visual-parity-summary.json)
- **34-Route Playwright Interaction Parity Suite**: [v40-full-interaction-parity.spec.ts](../../tests/v40-frontend/v40-full-interaction-parity.spec.ts) & [interaction-parity-summary.json](./evidence/interaction-parity-summary.json)
- **Normalized Action Matrix (1,890 unique Action IDs / 4,822 occurrences across Admin, Leader, Member)**: [action-registry.json](../v40-frontend/contracts/action-registry.json)
