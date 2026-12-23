# ADA OPS Enterprise V40 — Functional & 3-Role GoTrue UAT Report

- **Tested Commit SHA:** `33483c4344ca9c9e6b936e9426a3cbcade97343c` (`codex/ui-v40-complete`)
- **Runtime Mode:** `NEXT_PUBLIC_DATA_SOURCE=supabase` against isolated disposable localhost GoTrue/Postgres (`127.0.0.1:58421` / `58432`) with ephemeral non-privileged UAT credentials deleted cleanly post-run.

---

## 1. Real GoTrue 3-Role Authorization Matrix Verified in Live Browser

| Role / Actor | Functional Assertions Tested | Outcome |
| --- | --- | --- |
| **Admin** (`uatadm1-6c736e71@example.test`) | Real GoTrue sign-in; `density-switcher` toggles `[data-density="compact"]` & restores `"standard"`; `/settings` renders `settings-v40-context` (`ADMIN \| 6 \| Đã đồng bộ \| Admin (Đầy đủ)`) and editable `settings-system-tab`; `GET /api/studio` -> `200`; `GET /api/rules` -> `200`; `POST /api/maintenance` (`{operation:'list'}` exact origin) -> `200`; `GET /api/account-requests` -> `200` via `list_account_requests` RPC. | **PASS** |
| **Leader** (`uatldra-b118b281@example.test`) | Real GoTrue sign-in; `/settings` shows `settings-team-tab` and keeps `settings-system-tab` visible yet `disabled` (`locked: true`); `/resources` Studio Coordinator loads; `POST /api/maintenance` fails closed with HTTP `403`. | **PASS** |
| **Member** (`uatmema-3ad3712a@example.test`) | Real GoTrue sign-in; `/settings` strictly hides `settings-system-tab` (`count=0`) and `settings-team-tab` (`count=0`); `/admin` fails closed showing `admin-workspace-gate` recovery UI without extra `<main>` landmarks; `/payroll?tab=personal` honors locked-only payslip rules while `GET /api/workforce/payroll` and `GET /api/account-requests` both return HTTP `403`. | **PASS** |

---

## 2. Static, Regression & E2E Evidence at `33483c43`

| Gate | Command | Scope & Counts | Result |
| --- | --- | --- | --- |
| TypeScript | `corepack pnpm run type-check` | Full repo (`tsc --noEmit --incremental false`) | **PASS (0 errors)** |
| ESLint | `corepack pnpm run lint` | Full repo | **PASS (0 errors)** |
| Canonical Regression | `node scripts/run-final-regression.mjs --exclude-postgres17` | Full canonical non-PG17 Node suite (`3299` tests: `3296` PASS, `0` FAIL, `3` explicitly-named opt-in staging SKIP) | **PASS** |
| Credential-Free Build | `corepack pnpm run build` (empty Supabase vars) | Compiles Next.js 16.2.10 production routes | **PASS** |
| Mock E2E Suites | `playwright test e2e/v40-studio-and-rules.spec.ts e2e/rc19-shell01-sidebar-scroll.spec.ts` | Studio 9 tabs/batch save + Rules 71/6 tabs + Member restriction + Sidebar scroll across 1440/1366/1024/768/390px | **9 / 9 PASS** |

---

## 3. Preserved Domain & Security Invariants

1. **No Metric Fabrication:** Dashboard `missingStaffCount={null}`, Live revenue/orders (`—` when no live snapshot), Analytics `Giờ livestream: —` when unrecorded, and `report.metrics_confirmed` strictly enforced across Analytics and Campaigns.
2. **Audit C12 & Settings U12 Boundaries:** `AuditHistory.tsx` retains keyset pagination, `cursorHistory`, and 365-day validation; `settings/page.tsx` retains `disabled={!isAdmin}` and `{isAdmin && <TabsContent value="system">}`.
3. **Maintenance Exact-Origin Guard:** Verified that `POST /api/maintenance` strictly enforces `hasExactOrigin(request)` in production mode (`403 MAINTENANCE_ORIGIN_INVALID` on mismatched origin hostnames, `200` on exact same origin).
4. **Livestream AI Rules:** `0/0/0` AI External and `0/0/1` AI ADA rules remain enforced across Shifts/Staffing/Payroll contracts in canonical regression.
