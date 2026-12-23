# ADA OPS Enterprise V40 — Full UI Implementation Matrix

- **Branch:** `codex/ui-v40-complete`
- **Base `main` SHA:** `ab19514dfc4c195441be11f851ebbc66d294a3ee`
- **Verified Implementation Head (prior to Stage 9 docs):** `33483c4344ca9c9e6b936e9426a3cbcade97343c`
- **Prototype Reference:** `ADA_OPS_Enterprise_V40.html` (`SHA-256: 901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`)
- **Database Schema & Migrations:** Preserved intact (0 migration alterations in V40 UI release; Singapore `eabriaizfbxilgtmtrca` remains at 172 applied migrations).

---

## Commit Ledger (Stages 1–8)

| Stage | Commit SHA | Scope Implemented | Key Verification |
| --- | --- | --- | --- |
| Stage 1 & 2 | `c25fb517` | Gap Docs + V40 Design Tokens (`app/globals.css`), Persistent Shell (`ProductionAppShell`, collapsible `224px/64px` `#102a43` `Sidebar`, `49px` `Header` with `Density` & `Ctrl/Cmd+K` search, `AccountMenu`), `V40Primitives`, `V40Charts` | `tsc --noEmit` + 5 core shell suites: `33/33 PASS` |
| Stage 3 (Group A) | `e4086af1` | Overview (`DashboardOverview`, `AdminDashboardView`, `LeaderDashboardView`, `MemberDashboardView`, `V40OperationalTimeline`), `profile/page.tsx`, `notifications/page.tsx` | `tsc` + ESLint `0 errors` + 9 suites: `103/103 PASS` |
| Stage 4 (Group B) | `c54b9111` | Operations (`ShiftList`, `V40ShiftMonitoringPanel`, `CalendarWorkspace`, `CalendarView` 6 modes, `StaffingWorkspace` matrix/alerts, `SwapRequestList` kanban/stats/alerts, `LiveMonitoringDashboard` TV wall/modes) | `tsc` + ESLint `0 errors` + 11 suites: `78/78 PASS` |
| Stage 5 (Group C) | `225e04df` | Data & Reports (`ReportsList` confirmation insights/queue bar, `DashboardAnalytics` BI sections & Slot×Brand heatmap preserving `null` vs `0` semantics, `OperationalFileWorkspace` canvas & inspected `BrandCatalogWorkspace`) | `tsc` + ESLint `0 errors` + 13 suites `70/70 PASS` & 4 core suites `26/26 PASS` |
| Stage 6 (Group D) | `d4f1a78f` | People & Finance (`WorkforceTeamOverview` KPIs + Recharts comparison bar, `PayrollOverview` V40 KPIs & Role Cost breakdown, `StaffList` V40 summary cards, `MyPayslipPanel` locked-only V40 container & scroll table) | `tsc` + ESLint `0 errors` + 14 suites: `108/108 PASS` |
| Stage 7 (Group E) | `a04e5dc3` | Admin, Master Data & Governance (`DataQualityPanel`, `data-quality/page.tsx`, `AdminWorkspace`, `AuditHistory` preserving C12 cursor keyset, `BrandList`, `PlatformList`, `CampaignList`, `MaintenanceAdmin` 3 KPI cards, `RulesCenterWorkspace`, `settings/page.tsx` V40 context strip) | `tsc` + ESLint `0 errors` + 13 suites: `112/112 PASS` |
| Stage 8 Fixes | `33483c43` | Preserved canonical regex/progressive contracts (`ProductionAppShell`, `Sidebar`/`AccountMenu`, `ShellPreferencesContext` rAF sync, `DashboardOverview` `missingStaffCount={null}` & `DashboardRoleSkeleton({ role })`, `ReportsList` queue label) | `tsc` `0 errors`, `pnpm lint` `0 errors`, `run-final-regression.mjs --exclude-postgres17` `3296 PASS / 0 FAIL / 3 SKIP`, `next build` PASS |

---

## 30 Authenticated Destinations + 2 Compatibility Routes Status

| # | Route | Component / Page Updated | V40 Features Delivered | Preserved Contracts | Final UI Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `/` | `DashboardOverview.tsx`, `AdminDashboardView.tsx`, `LeaderDashboardView.tsx`, `MemberDashboardView.tsx`, `V40OperationalTimeline.tsx` | V40 header, V26 ribbon, Studio today strip, 6 KPI sparklines, 4-mode Timeline + ICT now-line, Operational Health, Staff Status, Brand Performance, Trend chart | Real Supabase reads only; `missingStaffCount={null}`, `performance={null}` unfabricated; role skeletons | **DONE & UAT PASS** |
| 2 | `/profile` | `app/(dashboard)/profile/page.tsx` | V40 navy hero, completion tracker & multi-tab personal/work summary | Self-service scope & `profile-loading-shell` | **DONE & UAT PASS** |
| 3 | `/notifications` | `app/(dashboard)/notifications/page.tsx` | 4 V40 KPIs, status pill strip, grouped-by-shift action cards & bulk toolbar | Single realtime owner, `notifications-loading-shell` | **DONE & UAT PASS** |
| 4 | `/calendar` | `CalendarWorkspace.tsx`, `CalendarView.tsx` | V40 page header + 6 presentation modes (`month/week/day/list/table/cards`) via `displayView` | URL date/filter sync, `ShiftDetailModal` & notes tab | **DONE & UAT PASS** |
| 5 | `/shifts` | `ShiftList.tsx`, `V40ShiftMonitoringPanel.tsx` | 6 KPI cards, collapsible Alert Center / Timeline / Role Readiness panels | `[data-testid="shifts-page"]`, ShiftDetailModal & filters | **DONE & UAT PASS** |
| 6 | `/calendar?tab=open` | `CalendarWorkspace.tsx`, `ShiftRegistrationBoard.tsx` | V40 header/card table + open registration queue | Member registration eligibility & atomic submit | **DONE & UAT PASS** |
| 7 | `/calendar?tab=mine` | `CalendarWorkspace.tsx`, `ShiftRegistrationBoard.tsx` | Assigned segment view & action links | Own-scope segment filtering | **DONE & UAT PASS** |
| 8 | `/staffing?tab=registration` | `StaffingWorkspace.tsx` | Approval queue counts, V40 tabs & conflict readiness | `shifts.approve_registration` & deep links | **DONE & UAT PASS** |
| 9 | `/staffing` | `StaffingWorkspace.tsx` | 4 V40 KPIs + weekly staffing matrix & <24h understaffed alerts | `staffing-open-gaps`, C4 atomic replacement RPC | **DONE & UAT PASS** |
| 10 | `/resources` | `StudioCoordinatorWorkspace.tsx` | PR #202 V40 9-tab Studio Coordinator, live ICT now-line, zoom 50..200, drag-drop, CSV/XLSX | Room conflict checks, AI `0/0/0` External rule | **DONE & UAT PASS** |
| 11 | `/swaps` | `SwapRequestList.tsx` | V40 header, 4 KPIs & `list/kanban/stats/alerts` switcher | `Reg:`/`Target Reg:` & `SwapDetailModal` contracts | **DONE & UAT PASS** |
| 12 | `/live` | `LiveMonitoringDashboard.tsx` | V40 mode switcher (`console/timeline/wall/analysis`), 5 KPIs & status pills | `null` unavailable metrics, WAN-disabled fail-closed | **DONE & UAT PASS** |
| 13 | `/calendar?tab=attendance` | `SelfAttendancePanel.tsx` | Split check-in / check-out UI within V40 Calendar shell | T-120 / T_end+120 boundary & Drive ACLs | **DONE & UAT PASS** |
| 14 | `/reports` | `ReportsList.tsx`, `ReportsContainer.tsx` | 4 V40 KPIs, confirmation progress bar, queue breakdown strip | `queueConfirmedCount` & `pager` exact labels | **DONE & UAT PASS** |
| 15 | `/analytics` | `DashboardAnalytics.tsx` | `biSection` view switcher, 6 V40 KPIs, Recharts workspace, Slot×Brand Revenue Heatmap | `getAnalyticsSnapshot`, `null` vs `0` semantics | **DONE & UAT PASS** |
| 16 | `/storage` | `OperationalFileWorkspace.tsx` | V40 canvas header & workspace card alignment | Scoped search, resource registry & Drive parity | **DONE & UAT PASS** |
| 17 | `/brand-catalog` | `BrandCatalogWorkspace.tsx` | PR #202/ID18 V40 Grid/List, KPIs, Visual Manager & 4-tab Inspector | Brand Admin/Leader CRUD, Member read-only | **DONE & UAT PASS** |
| 18 | `/workforce` | `WorkforceTeamOverview.tsx` | Team overview 4 `V40KpiCard`s + Recharts assigned vs verified bar chart | `team_performance` vs `own_performance` RBAC | **DONE & UAT PASS** |
| 19 | `/data-quality` | `data-quality/page.tsx`, `DataQualityPanel.tsx` | `V40PageHeader`, 4 `V40KpiCard`s (`Total/Error/Warning/Info`) & `.v40-card` issues list | Multi-select severity/source filters & scope | **DONE & UAT PASS** |
| 20 | `/staff` | `StaffList.tsx` | V40 header card & `.v40-card .tnum` summary strip beside directory & inspector | `list_account_requests` RPC on `?tab=accounts` | **DONE & UAT PASS** |
| 21 | `/payroll` | `PayrollOverview.tsx` | 4 `V40KpiCard`s + real Role Cost Breakdown from `activeLines` | `payroll.manage` RBAC, rate lock & AI `0/0/0`/`0/0/1` | **DONE & UAT PASS** |
| 22 | `/payroll?tab=personal` | `MyPayslipPanel.tsx` | `.v40-card` header & `.v40-table-scroll` locked payslip view | Strict `own_locked_only` PAY-01 boundary | **DONE & UAT PASS** |
| 23 | `/admin` | `AdminWorkspace.tsx` | `V40PageHeader`, 4 `V40KpiCard`s, `.v40-card` filter & module hub cards | `admin-workspace-gate` recovery UI, 0 extra `<main>` | **DONE & UAT PASS** |
| 24 | `/brands` | `BrandList.tsx` | `V40PageHeader`, toggle frame & `.v40-card` grid/table wrappers | `<BrandLogo>` & `brands.manage` CRUD | **DONE & UAT PASS** |
| 25 | `/platforms` | `PlatformList.tsx` | `V40PageHeader` & `.v40-card` table container | `platforms.manage` CRUD & secret filter | **DONE & UAT PASS** |
| 26 | `/campaigns` | `CampaignList.tsx` | `V40PageHeader` & `.v40-card` table container | Confirmed-only revenue sum & Excel import | **DONE & UAT PASS** |
| 27 | `/audit` | `AuditHistory.tsx` | `V40PageHeader`, `.v40-card` KPI/filter/table cards & `.v40-table-scroll` | C12 keyset cursor, `cursorHistory`, 365-day bound | **DONE & UAT PASS** |
| 28 | `/rules` | `RulesCenterWorkspace.tsx` | `.v40-card` unified tab strip & search filter surface | 71 rules (QT-01..71), 6 tabs, RBAC | **DONE & UAT PASS** |
| 29 | `/maintenance` | `MaintenanceAdmin.tsx` | 3 V40 KPI cards computed from live `windows` + `.v40-card` form/history panels | Strict Admin-only `ops_maintenance_admin` + Origin guard | **DONE & UAT PASS** |
| 30 | `/settings` | `app/(dashboard)/settings/page.tsx` | V40 4-cell Context Summary Card (`Phạm vi / Tab khả dụng / Trạng thái / Quyền`) + quick links | Member hides `settings_system`, Leader locks `disabled={!isAdmin}`, Admin full edit | **DONE & UAT PASS** |
| C1 | `/calendar?tab=notes` | `CalendarWorkspace.tsx` | Compatibility landing route active inside Calendar shell | Deep link compatibility preserved | **DONE & UAT PASS** |
| C2 | `/staff?tab=accounts` | `StaffList.tsx` + `AccountRequestPanel.tsx` | Account request management tab active inside Staff shell | `list_account_requests` RPC preserved | **DONE & UAT PASS** |
