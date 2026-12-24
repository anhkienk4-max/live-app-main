# ADA OPS Enterprise V40 — Strict Visual & DOM Parity Comparison Report

- **Branch:** `codex/ui-v40-strict-replacement`
- **Prototype Reference:** `ADA_OPS_Enterprise_V40.html` (`SHA-256: 901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`)
- **Pass-2 Strict 1:1 Replacement Matrix Run:** `2026-12-23T18:37:02Z` on disposable runtime (`127.0.0.1:58421`, real Supabase GoTrue Admin `uatadm1-6c736e71@example.test`, Leader `uatldra-b118b281@example.test`, Member `uatmema-3ad3712a@example.test`, seeded with representative real Brand/Platform/Campaign/Shift/Notification/Payroll rows)
- **Composite Pairs Captured (Pass 2):** **90** (30 canonical authenticated destinations × 3 viewports: `1440×900`, `768×1024`, `390×844`)
- **Additional 3-Role Checks:** **16** (Leader & Member × 4 core routes `/`, `/shifts`, `/staffing`, `/settings` × `1440px` / `390px`)
- **Legacy Ledger:** [`V40_LEGACY_ELIMINATION_LEDGER.md`](./V40_LEGACY_ELIMINATION_LEDGER.md)

## Executive Gate Metrics (Pass 2 — 1:1 Structural Replacement)

| Check | Result |
| --- | --- |
| Horizontal Overflow Failures (`overflowX > 2`) across all 90 pairs | **0 / 90** |
| Horizontal Overflow across all 16 Leader & Member checks | **0 / 16** |
| Legacy Presentation Containers (`PageShell`, `OpsMobileHome`) rendered | **0 / 90** |
| Rail Geometry Parity at 1440px (`railWidth = 220px`) | **30 / 30 routes match Prototype (220px)** |
| Mobile Bottom Navigation Parity at 390px (`mobileNavHeight = 54px`) | **30 / 30 routes match Prototype (54px)** |
| HTTP 5xx Responses During Navigation | **0** |
| Console Errors Observed (local UAT env expected states) | **6** (`400` on `/storage` due to `FILE_STORAGE_DISABLED` in local UAT env; `403` `MAINTENANCE_ORIGIN_INVALID` / permission check on local `127.0.0.1:3199` across 3 viewports) |

## Pass-2 Structural 1:1 Replacement & Visual Inspection Fixes

Every screen was visually audited side-by-side against `ADA_OPS_Enterprise_V40.html` at `1440px`, `768px`, and `390px`, resolving all root structural discrepancies:

1. **Shell & Global V40 CSS (`ProductionAppShell`, `Header`, `ShellPreferencesContext`, `v40-z-workforce-payroll.css`):** Restored `body.dataset.density = 'normal' | 'small' | 'large'`, `body.classList.toggle('zactive', isZActive)`, `<div id="content">` inside `<main id="main">`, reordered density selector before `VI / EN`, and fixed `.z input.pl-8/9/10` padding so search icons never overlap placeholder text.
2. **Home (`AdminDashboardView`, `LeaderDashboardView`, `MemberDashboardView`, `DashboardOverview`, `V40OperationalTimeline`):** Ported `.heading`, `.st40-home` ("Studio hôm nay"), compact `Tất cả chức năng` popover inside `.panel.x-quick`, 6 `.panel.sd-kpi` cards with sparklines, 24h `<V40OperationalTimeline>` in `.x-split` (Admin), and 4-column `.x-four` `.panel.sd-kpi` grids (Leader & Member) across Desktop and Mobile (`390px`).
3. **Shifts (`/shifts`), Notifications (`/notifications`), Studio (`/resources`), Swaps (`/swaps`), Live (`/live`):** Fixed 6-col `.sd-kpis.oc-kpis` + 3-col `.oc-sevs` alert center + 24h timeline; ported Notifications `.x-four` + `.notify-layout`; ported Studio `.st40-tabs` above `.st40-tools` + 6 `.st40-kpi` + room capacity table + inline room timeline + horizontal mobile tab scroll (`flex: 0 0 auto`); ported Swaps `.ops12` + 4 `.metric12` vertical KPIs; ported Live `.d17.app20` + 5 `.stat17` vertical KPIs while preserving all hydration & scope regression contracts.
4. **Analytics (`/analytics`), Data Quality (`/data-quality`), Workforce (`/workforce`), Payroll (`/payroll`), Brand Catalog (`/brand-catalog`), Staff (`/staff`):** Ported Analytics `.zslicers`, 6 `.zk` KPIs, 3-chart `.zboards` above fold, and collapsible `<details>` KPI glossary; ported Data Quality compact `.list24.list25` table default; ported Workforce `.wf26` and Payroll `.p27` with 10 `.p27kpi` cards; switched Brand Catalog & Brands default view to Table; gated Staff right-pane pagination on `assigned.total > 0`.
5. **Admin (`/admin`), Brands (`/brands`), Platforms (`/platforms`), Campaigns (`/campaigns`), Audit (`/audit`), Rules (`/rules`), Maintenance (`/maintenance`), Storage (`/storage`), Settings (`/settings`):** Ported Admin `.admin-page31` 4-stat + 3-col cards; Brands `.brandPage32`; Platforms `.p33`; Campaigns `.c34` 5-card summary; Audit `.audit35` tabs/controls/chips/table/mobile cards with C12 keyset pagination intact; Rules 3-column `.r36-layout.has-rule` with 9-group sidebar; Maintenance `.m39-shell` 4 `.m39-kpi` + `.m39-split`; Storage `#s29-root.s29` header/tabs/strip; Settings `.heading` + `.cfg-page` (`.r36-settings-entry`, `.cfg-overview.panel`, `.cfg-tabs`, 2×2 `.cfg-grid`, sticky `.panel.cfg-actions`) preserving all Admin/Leader/Member RBAC locks.

## Per-Route & Viewport Matrix (33 Routes × 3 Viewports = 99 Pairs)

| # | Route | Overflow 1440 / 768 / 390 | Rail (1440) | Mobile Nav (390) | Legacy DOM | Observed Heading |
| --- | --- | --- | ---: | ---: | ---: | --- |
| `01_home` | `/` | 0px / 0px / 0px | 220px | 54px | 0 | Tổng quan vận hành livestream |
| `02_profile` | `/profile` | 0px / 0px / 0px | 220px | 54px | 0 | Hồ sơ |
| `03_notifications` | `/notifications` | 0px / 0px / 0px | 220px | 54px | 0 | Xem tất cả thông báo |
| `04_calendar` | `/calendar` | 0px / 0px / 0px | 220px | 54px | 0 | Lịch |
| `05_shifts` | `/shifts` | 0px / 0px / 0px | 220px | 54px | 0 | Quản lý ca |
| `06_calendar_open` | `/calendar?tab=open` | 0px / 0px / 0px | 220px | 54px | 0 | Lịch |
| `07_calendar_mine` | `/calendar?tab=mine` | 0px / 0px / 0px | 220px | 54px | 0 | Lịch |
| `08_staffing_registration` | `/staffing?tab=registration` | 0px / 0px / 0px | 220px | 54px | 0 | Điều phối ca |
| `09_staffing` | `/staffing` | 0px / 0px / 0px | 220px | 54px | 0 | Điều phối ca |
| `10_resources` | `/resources` | 0px / 0px / 0px | 220px | 54px | 0 | Trung tâm điều phối Studio |
| `11_swaps` | `/swaps` | 0px / 0px / 0px | 220px | 54px | 0 | Yêu cầu đổi ca |
| `12_live` | `/live` | 0px / 0px / 0px | 220px | 54px | 0 | Giám sát live |
| `13_calendar_attendance` | `/calendar?tab=attendance` | 0px / 0px / 0px | 220px | 54px | 0 | Lịch |
| `14_reports` | `/reports` | 0px / 0px / 0px | 220px | 54px | 0 | Báo cáo |
| `15_analytics` | `/analytics` | 0px / 0px / 0px | 220px | 54px | 0 | Phân tích |
| `16_storage` | `/storage` | 0px / 0px / 0px | 220px | 54px | 0 | Kho file vận hành |
| `17_brand_catalog` | `/brand-catalog` | 0px / 0px / 0px | 220px | 54px | 0 | Product & SKU Catalog |
| `18_workforce` | `/workforce` | 0px / 0px / 0px | 220px | 54px | 0 | Quản lý Hiệu suất Nhân sự |
| `19_data_quality` | `/data-quality` | 0px / 0px / 0px | 220px | 54px | 0 | Data Quality |
| `20_staff` | `/staff` | 0px / 0px / 0px | 220px | 54px | 0 | Quản lý nhân sự |
| `21_payroll` | `/payroll` | 0px / 0px / 0px | 220px | 54px | 0 | Quản lý Bảng lương & Quyết toán |
| `22_payroll_personal` | `/payroll?tab=personal` | 0px / 0px / 0px | 220px | 54px | 0 | Phiếu lương của tôi |
| `23_admin` | `/admin` | 0px / 0px / 0px | 220px | 54px | 0 | Không gian quản trị |
| `24_brands` | `/brands` | 0px / 0px / 0px | 220px | 54px | 0 | Kho kiến thức thương hiệu |
| `25_platforms` | `/platforms` | 0px / 0px / 0px | 220px | 54px | 0 | Kho kiến thức nền tảng |
| `26_campaigns` | `/campaigns` | 0px / 0px / 0px | 220px | 54px | 0 | Chiến dịch |
| `27_audit` | `/audit` | 0px / 0px / 0px | 220px | 54px | 0 | Lịch sử thao tác |
| `28_rules` | `/rules` | 0px / 0px / 0px | 220px | 54px | 0 | Trung tâm Quy tắc vận hành |
| `29_maintenance` | `/maintenance` | 0px / 0px / 0px | 220px | 54px | 0 | Bảo trì hệ thống |
| `30_settings` | `/settings` | 0px / 0px / 0px | 220px | 54px | 0 | Cài đặt |
| `31_staff_accounts` | `/staff?tab=accounts` | 0px / 0px / 0px | 220px | 54px | 0 | Quản lý nhân sự |
| `32_calendar_import` | `/calendar?tab=import` | 0px / 0px / 0px | 220px | 54px | 0 | Lịch |
| `33_my_payslip` | `/my-payslip` | 0px / 0px / 0px | 220px | 54px | 0 | Phiếu lương của tôi |

## Leader & Member Multi-Role Spot Matrix (16 Checks)

| Role | Viewport | Route | Overflow X | Rail Width | Top Height | Mobile Nav | Legacy DOM |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| leader | 1440px | `/` | 0px | 220px | 48px | 0px | 0 |
| leader | 1440px | `/shifts` | 0px | 220px | 48px | 0px | 0 |
| leader | 1440px | `/staffing` | 0px | 220px | 48px | 0px | 0 |
| leader | 1440px | `/settings` | 0px | 220px | 48px | 0px | 0 |
| leader | 390px | `/` | 0px | 0px | 48px | 54px | 0 |
| leader | 390px | `/shifts` | 0px | 0px | 48px | 54px | 0 |
| leader | 390px | `/staffing` | 0px | 0px | 48px | 54px | 0 |
| leader | 390px | `/settings` | 0px | 0px | 48px | 54px | 0 |
| member | 1440px | `/` | 0px | 220px | 48px | 0px | 0 |
| member | 1440px | `/shifts` | 0px | 220px | 48px | 0px | 0 |
| member | 1440px | `/staffing` | 0px | 220px | 48px | 0px | 0 |
| member | 1440px | `/settings` | 0px | 220px | 48px | 0px | 0 |
| member | 390px | `/` | 0px | 0px | 48px | 54px | 0 |
| member | 390px | `/shifts` | 0px | 0px | 48px | 54px | 0 |
| member | 390px | `/staffing` | 0px | 0px | 48px | 54px | 0 |
| member | 390px | `/settings` | 0px | 0px | 48px | 54px | 0 |

## Full 3-Role Interactive Functional, RBAC, Density & Locale Verification (Pass 3)

Verified on isolated disposable UAT runtime (`127.0.0.1:58421`) + Storage mock browser (`playwright.rc19-storage.config.ts`) + isolated PGlite Storage contract suite:

| Gate / Verification Scope | Result |
| --- | --- |
| Storage Mock Browser Regression (`e2e/rc19-storage-explorer.spec.ts`: `390px vi`, `768px en`, `1440px en`, Member RBAC, Resource Registry) | **7 / 7 PASS** |
| PGlite Storage Contract & Preflight Regression (`rc15-operational-file-storage`, `rc15-storage-setup`, `operational-storage-placement`, `rc19-sto01-storage-seed-preflight`) | **74 / 74 PASS** |
| Leader Full Allowed-Route Coverage (26 routes × `1440px` & `390px`, `0` overflow, `0` legacy) | **52 / 52 PASS** |
| Member Full Allowed-Route Coverage (13 routes × `1440px` & `390px`, `0` overflow, `0` legacy) | **26 / 26 PASS** |
| RBAC Negative Boundary Checks (Leader denied Admin `/payroll` & `/admin`, Leader `/settings` System locked; Member denied `/storage` & `/rules`, Member `/settings` System hidden) | **6 / 6 PASS** |
| Interactive Workflows (Calendar filter drawer, Staffing → Registration tab, Studio 9 tabs, Swaps Kanban & Create modal, Attendance, Reports view toggles & Export Excel, Storage `Tải file lên` + upload modal + POST submit, Payroll 4 tabs + 10 KPIs, Member My Payslip, Rules 3-col inspector) | **13 / 13 PASS** |
| Density Modes (`compact→small`, `standard→normal`, `comfortable→large`), `VI / EN` topbar toggle & Tablet `768×1024` dense routes (`0` overflow) | **11 / 11 PASS** |
| HTTP 5xx Responses across all 108 checks | **0** |
