# Batch 9 Layer 9.6-SRA Report (`09-staffing`, `10-resources`, `15-analytics` + Global 390px Touch Fix)

- **Branch**: `feat/v40-full-react-frontend`
- **Build ID**: `aiFh5co7wTPnYk_l3Uyge`
- **HTML Source SHA-256**: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`

## 1. Root Fixes Applied

1. **Global 390px Mobile Shell Geometry (`app/globals.css`)**:
   - Scoped `@media (max-width: 767px)` legacy touch overrides (`min-height: 44px; min-width: 44px`) to `html:not([data-v40-demo="1"]) body:not(.ada-v40-body)` because V40 Demo sets `data-v40-demo="1"` on `<html>` with no `.ada-v40-body` class.
   - Eliminated the `mobileNav` height drift (`47px` -> `54px`) and `.top .mobile-menu` button drift (`44x44` -> `36x36`) across all V40 screens at `390px`.
2. **Exact `V40MainFrame` Shell Alignment (`components/v40/shell/V40AppShell.tsx`)**:
   - Added `'staffing'`, `'resources'`, and `'analytics'` to `EXACT_MAIN_FRAME_SCREENS`.
3. **09-Staffing & Registration (`components/v40/screens/V40StaffingScreen.tsx`, `V40RegistrationScreen.tsx`)**:
   - Wrapped both `/staffing` modes (`V40StaffingScreen`, `V40RegistrationScreen`) in `V40MainFrame`.
   - Rebuilt `09-staffing` heading (`Tính năng V26`, `Chuyển ca`, `Đổi ca`, `Duyệt nhanh`, `Điều phối Studio`), `ops12.v13.normal14.root16`, `nav.short16` (9 quick actions), `div.nav13.panel` (`Định biên | Xét đăng ký | Nhập chấm công` + scope `.group`), `div.metrics12` (4 KPI metric cards), and `div.split13.with13` (`section.panel.board12` + `aside.panel.aside13` shift inspector).
4. **10-Resources / Studio Coordinator (`components/v40/screens/V40StudioScreen.tsx`)**:
   - Wrapped in `V40MainFrame` and rendered `#content > div.z.long-exempt12 > div.zhead` (`Điều phối Studio`, `Lịch ca`, `Đặt phòng`) + `div.r36-workspace > div.st40`, matching `.zactive` height and preserving `#main nav button` `aria-pressed` semantics for E2E-06.
5. **15-Analytics (`components/v40/screens/V40AnalyticsScreen.tsx`)**:
   - Wrapped in `V40MainFrame` and rendered `#content > div.z.long-exempt12` with `div.zhead`, `div.ztabs` (`.zb`/`.zb.on`), `div.zslicers`, `div.zkpis` (6 `button.zb.zk` cards), responsive `.zboards` (`--w: 6`, removing inline `minmax(320px, 1fr)` overflow), `section.zp.zsource` (`.zl` + `.ztable` + `.zfoot`), and `div.zn`.

## 2. Exact Verification Metrics (`layer-9.6-sra` vs `layer-9.6-sra-before`)

| Case ID | Before DiffPx (%) | After DiffPx (%) | Before StyleDiff / Overflow | After StyleDiff / Overflow |
| --- | --- | --- | --- | --- |
| `01-dashboard-390` | 164,770 (50.0577%) | 78,022 (23.7034%) | 8 / 0px | 5 / 0px |
| `09-staffing-1440` | 454,915 (35.1015%) | 529,069 (40.8232%) | 13 / 0px | 6 / 0px |
| `09-staffing-768` | 371,414 (47.2277%) | 334,292 (42.5074%) | 13 / 0px | 6 / 0px |
| `09-staffing-390` | 162,874 (49.4817%) | 155,202 (47.1509%) | 21 / 0px | 6 / 0px |
| `10-resources-1440` | 533,298 (41.1495%) | 418,164 (32.2657%) | 9 / 0px | 0 / 0px |
| `10-resources-768` | 273,636 (34.7946%) | 212,689 (27.0448%) | 9 / 0px | 0 / 0px |
| `10-resources-390` | 147,723 (44.8788%) | 103,965 (31.5849%) | 12 / 0px | 0 / 0px |
| `15-analytics-1440` | 551,447 (42.5499%) | 431,786 (33.3168%) | 14 / 0px | 5 / 0px |
| `15-analytics-768` | 366,389 (46.5888%) | 296,391 (37.6881%) | 14 / 20px | 5 / 0px |
| `15-analytics-390` | 188,906 (57.3903%) | 114,360 (34.7430%) | 17 / 8px | 5 / 0px |

## 3. Quality Gates Executed

- ESLint (`--max-warnings=0` on V40 paths): PASS (0 errors, 0 warnings)
- TypeScript (`tsc --noEmit --incremental false`): PASS
- Node `tests/v40-frontend/*.test.ts`: 15/15 PASS
- Next.js Production Demo Build (`NEXT_PUBLIC_V40_DEMO_PREVIEW=true V40_LOCAL_DEMO_PREVIEW=true`): 56/56 PASS
- Playwright E2E (`v40-e2e-journeys`, `v40-network-isolation`, `v40-recurring-ui`): 3/3 PASS
