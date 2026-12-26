# Batch 9 Stage 9.6 Checkpoint — `04-calendar` & `02-profile`

- **Next Build ID**: `Ia701D9aMT8bZi6W-58o8`
- **Branch**: `feat/v40-full-react-frontend` (PR #214 OPEN, not merged)

## 1. Scope Implemented
- `components/v40/shell/V40AppShell.tsx`: added `'calendar'` and `'profile'` to `EXACT_MAIN_FRAME_SCREENS`.
- `app/(dashboard)/calendar/page.tsx`: removed wrapper `<div>` in demo mode; moved `data-testid="calendar-page"` to `#content` via `V40MainFrame`.
- `components/v40/screens/V40CalendarScreen.tsx`: migrated to `V40MainFrame`, added `#tabs.tabs` with tab icons and labels (`Lịch ca`, `Ca đang mở`, `Ca của tôi`, `Chấm công`, `Import lịch`, `Lịch sử import`), added `Điều phối Studio` `.zb.mini` heading action and `Điều phối ca thiếu` toolbar button, matched view switcher labels (`Danh sách gọn`, `Dạng bảng`, `Dạng thẻ`), exposed `#bulk-strip` across calendar views including `week`, formatted `.dayhead` dates (`13..19`), and added `.calendar-foot` and `.week-mobile`.
- `components/v40/screens/V40ProfileScreen.tsx`: migrated to `V40MainFrame`, added `#p-bar` (`V26`: `Tải & thu nhập`, `Năng lực & mục tiêu`, `Lịch rảnh & nghỉ`, `Ctrl K`, `Tiện ích` + `#p-body`), and added `Đối soát chấm công · 30 ngày` card in overview right aside matching HTML.

## 2. Before (`layer-9.6-cal-prof-before`) vs After (`layer-9.6-cal-prof`)
| Screen & Viewport | Before Diff | After Diff | Change | `styleDiffs` | `overflowPx` |
| --- | --- | --- | --- | ---: | ---: |
| `04-calendar-1440` | `415,137 px` (`32.0322%`) | **`146,439 px` (`11.2993%`)** | `-64.7%` | `5` (from `11`) | `0` |
| `04-calendar-768` | `389,218 px` (`49.4916%`) | **`72,920 px` (`9.2723%`)** | **`-81.3%`** | **`0`** (from `11`) | `0` |
| `04-calendar-390` | `158,766 px` (`48.2337%`) | `120,043 px` (`36.4695%`) | `-24.4%` | `8` (from `14`) | `0` |
| `02-profile-1440` | `489,220 px` (`37.7485%`) | **`31,232 px` (`2.4099%`)** | **`-93.6%`** | `5` (from `8`) | `0` |
| `02-profile-768` | `357,969 px` (`45.5181%`) | **`29,810 px` (`3.7905%`)** | **`-91.7%`** | `5` (from `8`) | `0` |
| `02-profile-390` | `192,804 px` (`58.5746%`) | `174,206 px` (`52.9244%`) | `-9.6%` | `8` (from `11`) | `0` |

## 3. Verification Gates
- `npx eslint --max-warnings=0`: **PASS**
- `npx tsc --noEmit`: **PASS**
- `NEXT_PUBLIC_V40_DEMO_PREVIEW=true V40_LOCAL_DEMO_PREVIEW=true npx next build`: **56/56 PASS**
- Playwright (`v40-network-isolation`, `v40-recurring-ui`, `v40-e2e-journeys` E2E-01..E2E-12): **3/3 PASS**
