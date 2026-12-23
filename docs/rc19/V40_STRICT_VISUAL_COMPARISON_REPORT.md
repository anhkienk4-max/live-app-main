# ADA OPS Enterprise V40 — Strict Visual & DOM Parity Comparison Report

- **Branch:** `codex/ui-v40-strict-replacement`
- **Prototype Reference:** `ADA_OPS_Enterprise_V40.html` (`SHA-256: 901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`)
- **Comparison Matrix Run:** `2026-12-23T17:00:51.041Z` on disposable runtime (`127.0.0.1:58421`, real Supabase GoTrue Admin `uatadm1-6c736e71@example.test`, Leader `uatldra-b118b281@example.test`, Member `uatmema-3ad3712a@example.test`)
- **Composite Pairs Captured:** **99** (33 routes/tabs × 3 viewports: `1440×900`, `768×1024`, `390×844`)
- **Additional 3-Role Checks:** **16** (Leader & Member × 4 core routes `/`, `/shifts`, `/staffing`, `/settings` × `1440px` / `390px`)
- **Legacy Ledger:** [`V40_LEGACY_ELIMINATION_LEDGER.md`](./V40_LEGACY_ELIMINATION_LEDGER.md)

## Executive Gate Metrics

| Check | Result |
| --- | --- |
| Horizontal Overflow Failures (`overflowX > 2`) across all 99 pairs | **0 / 99** |
| Horizontal Overflow across all 16 Leader & Member checks | **0 / 16** |
| Legacy Presentation Containers (`PageShell`, `OpsMobileHome`) rendered | **0 / 99** |
| Rail Geometry Parity at 1440px (`railWidth = 220px`) | **33 / 33 routes match Prototype (220px)** |
| Mobile Bottom Navigation Parity at 390px (`mobileNavHeight = 54px`) | **33 / 33 routes match Prototype (54px)** |
| HTTP 5xx Responses During Navigation | **0** |
| Console Errors Observed (local UAT env expected states) | **6** (`400` on `/storage` due to `FILE_STORAGE_DISABLED=false` in local UAT env; `403` `MAINTENANCE_PERMISSION_DENIED` in local `ops_maintenance_feed` fixture across 3 viewports) |

## Visual Inspection Findings & Polish Applied (`commit 453b897a`)

Visual inspection of the side-by-side composites caught and resolved 5 concrete UI defects, each re-verified cleanly at `1440×900` and `390×844` with `overflowX = 0`:

1. **Analytics (`/analytics`) KPI Clipping:** `.z .zk` fixed `height: 76px; overflow: hidden` clipped top labels and formula captions. Updated `app/styles/v40/v40-z-workforce-payroll.css` (`min-height: var(--zk); height: auto`) and truncated notes cleanly in `DashboardAnalytics.tsx`.
2. **Reports (`/reports`) KPI Currency Wrapping & Empty Grid Columns:** `.d17.r29-page .summary17.r29-summary` forced 6 columns over 4 cards and wrapped `25.000.000 ₫`. Updated `ReportsList.tsx` to keep 4 equal columns on desktop (`lg:grid-cols-4`) and `whitespace-nowrap` on currency totals.
3. **Studio Coordinator (`/resources`) KPI Container:** Added V40 root `.z` class in `StudioCoordinatorWorkspace.tsx` so all 6 Studio KPI cards stack cleanly as V40 `.zk` blocks instead of inline text.
4. **Rules Center (`/rules`) Overlapping Tab Triggers & Header Clip:** Enforced `!flex-none whitespace-nowrap px-3 py-1.5` on `TabsTrigger` items in `RulesCenterWorkspace.tsx` and `flex-wrap` on `.zhead` / `.zactions`.
5. **Maintenance (`/maintenance`) Tab Contrast:** Styled `TabsList` and `TabsTrigger` in `app/(dashboard)/maintenance/page.tsx` on clean white V40 pill container so inactive tabs remain legible.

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
