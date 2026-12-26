# Anty Coordination Scope — ADA OPS Enterprise V40 (Batch 9.8+)

- **Repository**: `anhkienk4-max/live-app-main`
- **Anty Branch (ONLY writable branch)**: `feat/v40-full-react-frontend`
- **PR**: `#214` (target `integration/ui-v40-preview`, state `OPEN`, DO NOT MERGE)
- **Handoff Assignment SHA (Batch 9.7C)**: `aeeac25451098a41c70eb1221531adf61afc8ece`
- **Stage 9.8 Baseline Snapshot SHA**: `723c71168df3c7db38ccd1a07089e24fe014755a` (`BUILD_ID`: `LPJEfkVo8dOaIQM3ITvCF`)
- **HTML Reference SHA-256**: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`
- **Dedicated Loopback Ports**: Anty = `127.0.0.1:3142` | Luna = `127.0.0.1:3196` (do not touch Luna processes)

## Luna Parallel Lane Status
- **Luna Branch**: `origin/codex/luna-v40-ui-parity-16-30` — **`LUNA_BASE_UNCONFIRMED`** / **`LUNA_DIFF_UNAVAILABLE`** (branch not present on remote at initialization).
- **Proposed Handoff Base vs Actual Luna Base**: Proposed = `aeeac25451098a41c70eb1221531adf61afc8ece`; Actual Luna Base = `UNCONFIRMED` (pending Luna push/report).
- **Luna `requests-to-anty.md`**: `chưa xác minh` (not yet readable from remote).

## Strict Ownership Boundaries
- **Anty Owns (Write Allowed)**:
  - `MOD-00` (`components/v40/shell/`)
  - `MOD-01`–`MOD-15` (`V40HomeScreen.tsx`, `V40ProfileScreen.tsx`, `V40NotificationsScreen.tsx`, `V40CalendarScreen.tsx`, `V40ShiftsScreen.tsx`, `V40RegistrationScreen.tsx`, `V40StaffingScreen.tsx`, `V40StudioScreen.tsx`, `V40SwapsScreen.tsx`, `V40LiveScreen.tsx`, `V40ReportsScreen.tsx`, `V40AnalyticsScreen.tsx`)
  - `components/v40/common/`, `components/v40/dashboard/V40Timeline24h.tsx`, `components/v40/anty/`
  - `app/styles/v40/`, `app/styles/v40-p01-foundation.css` (preserving all 13 blocks in `v40-html-exact.css`)
  - `lib/v40-frontend/` (Demo Adapter/Store/Fixtures/Contracts, preserving exports & compatibility for `MOD-16`–`MOD-30`)
  - `scripts/v40/`, `tests/v40-frontend/`, `playwright.v40.config.ts`, `docs/v40/batch9/anty/`, `docs/v40/evidence/batch9/anty/`
- **Read-Only / Forbidden for Anty**:
  - Luna's 10 screen files: `V40StorageScreen.tsx`, `V40BrandCatalogScreen.tsx`, `V40WorkforceScreen.tsx`, `V40DataQualityScreen.tsx`, `V40StaffScreen.tsx`, `V40PayrollScreen.tsx`, `V40MyPayslipScreen.tsx`, `V40AdminScreen.tsx`, `V40MasterDataScreens.tsx`, `V40GovernanceScreens.tsx`
  - `components/v40/luna/`, `scripts/v40-luna/`, `tests/v40-luna/`, `docs/v40-luna/`
  - Non-demo routes/branches, `lib/v40-backend/`, `docs/v40-backend/`, `scripts/v40-backend/`, `tests/v40-backend/`, DB/migrations/auth/proxy/workflow/env files.

## Preserved WIP (8 Files — Outside Luna Scope)
- `next-env.d.ts`
- `docs/v40/evidence/batch8/network-summary.json`
- `docs/v40/evidence/batch8/recurring-shifts/01-recurring-form.png`
- `docs/v40/evidence/batch8/recurring-shifts/02-recurring-preview-61.png`
- `docs/v40/evidence/batch8/recurring-shifts/03-recurring-preview-duplicates.png`
- `docs/v40/evidence/batch8/recurring-shifts/04-recurring-atomic-rollback.png`
- `docs/v40/evidence/interaction-parity-summary.json`
- `docs/v40/inventories/interaction-parity-matrix.json`
*(Zero WIP files belong to Luna's 10 screen files.)*

## Shared Change Compatibility Log
*(Each shared change to CSS/Shell/Primitives/DemoStore must get its own commit, regression check, affected module list, and compatibility note below.)*
- **[Commit pending] `app/styles/v40-p01-foundation.css` (`@media (max-width: 760px)`)**: Removed `.x-quick { flex-wrap: wrap; }` and `#p-bar, #p-bar .p-nav { flex-wrap: wrap; gap: 6px; }` overrides that contradicted `v40-html-exact.css:409,420-421` (restoring horizontal scrollable single-row `.x-quick` and native `4px` `.p-nav` gap at `<= 760px`, eliminating the `+116.04px` height shift on `01-dashboard-390`). Affected modules: `01-dashboard`, `02-profile`, `03-notifications`, `05-shifts`, and `30-settings` (`MOD-30` Luna: compatible, preserves `#p-bar` horizontal overflow=0px). No selector/export removals.
