# ADA OPS Enterprise V40 — Full HTML-to-React Migration Progress

## Baseline & Checkpoint
- **HTML Chuẩn Duy Nhất**: `ADA_OPS_Enterprise_V40.html`
- **SHA-256**: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838` (28,866 dòng / 14,443,613 bytes)
- **Nhánh triển khai chính**: `feat/v40-full-react-frontend` (base `integration/ui-v40-preview` @ `300c4870c159e6f6647a13341bce02532db73735`)
- **Vercel Preview duy nhất**: `livestream-ops-demo` (`livestream2`)
- **Mốc GitHub đối soát**:
  - `origin/main`: `ee930c915c99306738b559f4e18c6fb6dfb64940`
  - `origin/integration/ui-v40-preview`: `300c4870c159e6f6647a13341bce02532db73735`
  - `origin/codex/v40-demo-integrated`: `2aae5d50`
  - `origin/feat/v40-p02-profile`: `644186344c9bfb15f1b2ae22b67ce82ca098a7bf` (PR #211)
  - `origin/feat/v40-p04-calendar`: `7cc91761307cc797d796385d86e3a54e0781b1b5` (PR #213)
  - `origin/checkpoint/p04-calendar-a9cdd4fc`: `e3278cfc`
  - `origin/codex/ui-v40-lane04-shift-swaps`: `aa5b0543` (PR #212 DRAFT)
  - `origin/codex/ui-v40-lane04-studio-operations`: `ca2ea847` (PR #209 DRAFT)
  - `origin/codex/ui-v40-strict-replacement`: `05d4f360` (PR #208 DRAFT)
  - `origin/codex/v40-backend-preparation`: `NOT_PUBLISHED_YET`

## Trạng thái các Batch

| Batch | Nội dung | Trạng thái | Commit SHA | Ghi chú |
| --- | --- | --- | --- | --- |
| Batch 0 | Checkpoint + Phase 0 Inventory (7 file JSON) + CSS exact extract + Data Contracts (`docs/v40-frontend/00..08.md`) | Hoàn tất (Checkpoint 1) | xem `git log` | 13 style blocks (341 KB), 135 CSS vars, 4,442 selectors, 1,948 effective FNs, 30/30 sidebar routes, 1,683 seeded interactions, 31 contracts PROVISIONAL |
| Batch 1 | CSS cascade + SVG icons + i18n + Unified Demo Data Store + Contract Tests + V40 App Shell | Hoàn tất | xem `git log` | 34+40 tests PASS, App Shell & Primitives V40, isolated Demo Preview |
| Checkpoint 2 | P0 Contract Correction (Non-overwriting Generator, 31-Module Registry, Normalized Action IDs across Admin/Leader/Member, `staffId`/`targetStaffId`, `expectedVersion`, Bulk & Storage & `V40DemoControls` Split) | Hoàn tất | xem `git log` | 1,890 unique Action IDs / 4,822 occurrences (Admin 2,235 · Leader 1,526 · Member 1,061), repo-relative links only |
| Batch 2 | Nhóm A: 01 Tổng quan, 02 Hồ sơ, 03 Thông báo | Hoàn tất | xem `git log` | V40HomeScreen, V40ProfileScreen (8 tabs), V40NotificationsScreen (`V40-MOD-01..03`) |
| Batch 3 | Nhóm B1: 04 Lịch, 05 Ca trực, 06 Ca đang mở, 07 Lịch trình của tôi, 08 Đăng ký ca | Hoàn tất | `2f4014ae` | V40CalendarScreen (6 views, 6 tabs, repeat/bulk/import/export), V40ShiftsScreen, V40RegistrationScreen (`V40-MOD-04..08`) |
| Batch 4 | Nhóm B2: 09 Điều phối ca, 10 Điều phối Studio, 11 Đổi ca, 12 Trực tiếp, 13 Chấm công | Hoàn tất | `f3f3b73c` | V40StaffingScreen, V40StudioScreen, V40SwapsScreen, V40LiveScreen (`V40-MOD-09..13`) |
| Batch 5 | Nhóm C: 14 Báo cáo, 15 Phân tích, 16 Kho file, 17 Danh mục SP, 18 Hiệu suất NS, 19 Chất lượng DL | Hoàn tất | `745377ba` | V40ReportsScreen, V40AnalyticsScreen, V40StorageScreen, V40BrandCatalogScreen, V40WorkforceScreen, V40DataQualityScreen (`V40-MOD-14..19`) |
| Batch 6 | Nhóm D & E: 20–30 + Màn hình bổ sung | Hoàn tất | `d27d89bb` | V40StaffScreen, V40PayrollScreen, V40MyPayslipScreen, V40AdminScreen, V40MasterDataScreens, V40GovernanceScreens (`V40-MOD-20..30`) |
| Batch 7 | Automated Visual & Interaction Parity, Preview Deploy (`livestream-ops-demo`), Codex Handoff | Hoàn tất | `90d9093c` | Baseline trước kiểm toán độc lập |
| Batch 8 | Corrective Implementation & Full Acceptance Evidence (P0 Recurring `1..365`, Deterministic TS AST Contract Engine, Full Demo Isolation, 13 Screen Heading Alignment, Visual Parity 31 Modules / `sharp` Diff, Interaction Coverage 4,822 Occurrences, 4 Playwright Specs, 70 Node Tests, Non-Demo 307 Check, Conflict Audit) | Hoàn tất (Chờ Owner Preview Acceptance) | App/UI `7b4a5489` · Contract `01bfbd7c` | `tsc` & `eslint --max-warnings=0` PASS, 70/70 Node tests PASS, 4/4 Playwright specs PASS, Next build 56/56 pages PASS, 31/31 contracts `FRONTEND_READY` (`0` `needsRevalidation`, `0` `ALIGNED`), `4,058 PASS / 38 NA_RBAC / 726 MANUAL_REVIEW_REQUIRED` (`0 FAIL`) |
