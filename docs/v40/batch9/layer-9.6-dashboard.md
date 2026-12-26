# Batch 9 Stage 9.5 + 9.6 Checkpoint — Primitives, `.group`, & `01-dashboard`

- **Next Build ID**: `8AK2gW03hjtZG4RyJFYm3`
- **Branch**: `feat/v40-full-react-frontend` (PR #214 OPEN, not merged)

## 1. Scope Implemented
- **Stage 9.5 (`MOD-00` + Shared Primitives)**:
  - `components/v40/common/V40Primitives.tsx`: added `V40MainFrame` (renders direct `#main` children: `.heading`, `#tabs`, `#content`) and `V40XCard` (renders HTML `.panel.x-card` > `.x-head > h2` + `.x-body`).
  - `components/v40/shell/V40AppShell.tsx`: added `EXACT_MAIN_FRAME_SCREENS` opt-in (`'home'`) and `v40:open-search` event listener.
  - `components/v40/shell/V40Sidebar.tsx`: removed `<span>` wrapper inside `.rail-caption` matching HTML.
  - `components/v40/shell/V40MobileNav.tsx`: converted links to `<button>` elements matching HTML `#mobileNav` and added `pathname === '/'` navigation items (`Tổng quan`, `Lịch`, `Ca trực`, `Thông báo`, `Thêm`).
  - `app/styles/v40-p01-foundation.css`: removed `.rail-caption svg` `14px` override (restoring HTML `17px` and 0px sidebar drift), removed `.mobile-nav` overrides, and added `.group button[aria-selected=true]` compatibility rule.
  - Replaced all `19` `className="segmented"` occurrences with `className="group"` across 9 screen files (`V40HomeScreen`, `V40CalendarScreen`, `V40NotificationsScreen`, `V40RegistrationScreen`, `V40BrandCatalogScreen`, `V40MasterDataScreens`, `V40LiveScreen`, `V40ShiftsScreen`, `V40ReportsScreen`).
- **Stage 9.6 (`01-dashboard` / `V40HomeScreen.tsx` + `app/(dashboard)/page.tsx`)**:
  - Removed wrapper `<div>` around `V40HomeScreen` in demo mode; passed `contentTestId="dashboard-page"` to `V40MainFrame`.
  - Defaulted `range = 'day'` (`19/12/2026`, `13 ca` via `buildV40DayEntries` including overnight carryover) and matched `.heading`, `#heading-actions` (`Thương hiệu`, `GMV`, `Tùy chỉnh`, `Giám sát`, `Xem lịch`, `Điều phối Studio`), `.st40-home` (`Studio hôm nay`), `#p-bar` (`V26`: `Dự báo`, `Ưu tiên`, `Báo cáo nhanh`, `Ctrl K`, `Tiện ích` + `#p-body`), `.x-quick > div`, `.x-line.x-filter > .x-actions`, 6 `.panel.sd-kpi` cards with `.x-spark` sparklines, 24h `sd8-visual` timeline grid, `Cần chú ý`, `Đang live`, `health` (`.oc-criterion`/`.oc-meter` + `.x-people`), `totals` (`.x-counts`), `recent` (`.x-three`), `trend` (`.oc-trend`), and `activity` (`.oc-table` + recent log).

## 2. Before (`layer-9.4`) vs After (`layer-9.6-dashboard`) on `01-dashboard`
| Viewport | Layer 9.4 Diff | Layer 9.6 Diff | Change | `styleDiffs` | `overflowPx` | Key Regions |
| --- | --- | --- | --- | ---: | ---: | --- |
| `1440x900` | `510,143 px` (`39.3629%`) | **`120,648 px` (`9.3093%`)** | **`-76.4%`** | `5` (from `9`) | `0` | `#top`, `#tabs`, `#mobileNav`, `#toast`: `0` diff; `#rail` height/sections aligned |
| `768x1024` | `339,576 px` (`43.1793%`) | **`31,435 px` (`3.9972%`)** | **`-90.7%`** | `5` (from `9`) | `0` | Tablet layout near parity |
| `390x844` | `173,001 px` (`52.5583%`) | `164,770 px` (`50.0577%`) | `-4.8%` | `8` (from `12`) | `0` | `#mobileNav` 0 semantic diff; remaining `.x-quick` wrap & fixture value deltas tracked |

## 3. Verification Gates
- `npx eslint --max-warnings=0`: **PASS** (0 warnings)
- `npx tsc --noEmit`: **PASS**
- `node --import ./tests/typescript-alias-loader.mjs --test tests/v40-frontend/*.test.ts`: **15/15 PASS**
- `NEXT_PUBLIC_V40_DEMO_PREVIEW=true V40_LOCAL_DEMO_PREVIEW=true npx next build`: **56/56 PASS**
- `npx playwright test --config=playwright.v40.config.ts tests/v40-frontend/v40-network-isolation.spec.ts`: **1/1 PASS**

## 4. Remaining Tracked Deltas on `01-dashboard` (Partial UI Polish Carried Forward)
- `.x-quick` wrapping on `390px` mobile vs single-row horizontal scroll in HTML.
- Timeline brand sort order & 7th legend item (`waiting`) causing 1-line vs 2-line wrap in `.sd8-visual-head`.
- Seed fixture numerical deltas (`GMV`, `Cần chú ý` counts) preserving existing Node test fixture invariants.
