# Batch 9 Layer 9.7A Report (`03-notifications`, `05-shifts`, `06-open`, `07-mine`, `08-registration`, `11-swaps`, `12-live`, `13-attendance`, `14-reports`)

- **Branch**: `feat/v40-full-react-frontend`
- **Build ID**: `nk4NdNUyGirBpzbq-t_vr`
- **HTML Source SHA-256**: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`

## 1. Migrations Applied

- `components/v40/shell/V40AppShell.tsx`: added `'notifications'`, `'shifts'`, `'swaps'`, `'live'`, and `'reports'` to `EXACT_MAIN_FRAME_SCREENS`.
- `app/(dashboard)/shifts/page.tsx`: removed extra demo-mode wrapper `<div className="min-w-0" data-testid="shifts-page">`; moved `contentTestId="shifts-page"` onto `#content` via `V40MainFrame`.
- `components/v40/screens/V40NotificationsScreen.tsx` (`03-notifications`): wrapped in `V40MainFrame` (`heading`, `#subtitle`, `#heading-actions`), added `#p-bar` (V26 controls) and `.x-page` > `.x-tabs.panel` wrapping the existing inbox & task workspace.
- `components/v40/screens/V40ShiftsScreen.tsx` (`05-shifts`): wrapped in `V40MainFrame` (`heading`, `#subtitle` `.oc-clock`, `#heading-actions` incl. `Điều phối Studio`), added `#p-bar` V26 controls above `.sd-page` while keeping `#main input[type="search"]` for E2E-01.
- `components/v40/screens/V40RegistrationScreen.tsx` (`08-registration`): aligned heading (`Điều phối ca`, `Tính năng V26`) and body (`ops12 v13 root16`, `nav.short16`, `div.nav13.panel`, `section.panel.board12`), added `.table-wrap` & wrapping `.group` to fix `390px` `overflow=75px -> 0px`.
- `components/v40/screens/V40SwapsScreen.tsx` (`11-swaps`): wrapped in `V40MainFrame` (`heading` + `Tính năng V26`), upgraded body to `ops12 v13 normal14 root16` with `nav.short16`, `div.nav13.panel`, `div.nav14`, and `div.metrics12`.
- `components/v40/screens/V40LiveScreen.tsx` (`12-live`): wrapped in `V40MainFrame` (`heading`, `#subtitle`, `#heading-actions`), aligned `.d17.app20.long-exempt12.density-normal` + `.rail18`.
- `components/v40/screens/V40ReportsScreen.tsx` (`14-reports`): wrapped in `V40MainFrame` (`heading`, `#subtitle`, `#heading-actions`), aligned `.d17.app20.r29-page.long-exempt12.density-normal`.

## 2. Exact Verification Metrics (`layer-9.7a` vs `layer-9.7a-before`)

| Case ID | Before DiffPx (%) | After DiffPx (%) | Before StyleDiff / Overflow | After StyleDiff / Overflow |
| --- | --- | --- | --- | --- |
| `03-notifications-1440` | 655,605 (50.5868%) | 609,479 (47.0277%) | 8 / 0px | 5 / 0px |
| `03-notifications-768` | 428,821 (54.5274%) | 417,573 (53.0972%) | 8 / 0px | 5 / 0px |
| `03-notifications-390` | 148,991 (45.2640%) | 141,902 (43.1103%) | 11 / 0px | 5 / 0px |
| `05-shifts-1440` | 498,120 (38.4352%) | 571,550 (44.1011%) | 7 / 0px | 6 / 0px |
| `05-shifts-768` | 303,526 (38.5953%) | 348,589 (44.3254%) | 7 / 0px | 6 / 0px |
| `05-shifts-390` | 146,452 (44.4926%) | 118,364 (35.9594%) | 7 / 0px | 6 / 0px |
| `06-open-1440` | 286,364 (22.0960%) | 289,701 (22.3535%) | 6 / 0px | 6 / 0px |
| `06-open-768` | 184,059 (23.4043%) | 184,102 (23.4098%) | 6 / 0px | 6 / 0px |
| `06-open-390` | 97,543 (29.6339%) | 97,547 (29.6351%) | 6 / 0px | 6 / 0px |
| `07-mine-1440` | 314,210 (24.2446%) | 314,235 (24.2465%) | 5 / 0px | 5 / 0px |
| `07-mine-768` | 175,920 (22.3694%) | 175,920 (22.3694%) | 5 / 0px | 5 / 0px |
| `07-mine-390` | 129,709 (39.4061%) | 129,709 (39.4061%) | 5 / 0px | 5 / 0px |
| `08-registration-1440` | 508,076 (39.2034%) | 401,908 (31.0114%) | 12 / 0px | 6 / 0px |
| `08-registration-768` | 402,007 (51.1178%) | 358,273 (45.5568%) | 12 / 0px | 6 / 0px |
| `08-registration-390` | 207,775 (63.1228%) | 160,603 (48.7918%) | 12 / 75px | 6 / 0px |
| `11-swaps-1440` | 436,154 (33.6539%) | 378,630 (29.2153%) | 12 / 0px | 6 / 0px |
| `11-swaps-768` | 289,492 (36.8108%) | 227,580 (28.9383%) | 12 / 0px | 6 / 0px |
| `11-swaps-390` | 112,672 (34.2302%) | 137,798 (41.8635%) | 18 / 0px | 6 / 0px |
| `12-live-1440` | 447,927 (34.5623%) | 471,674 (36.3946%) | 10 / 0px | 6 / 0px |
| `12-live-768` | 345,187 (43.8928%) | 284,929 (36.2306%) | 10 / 0px | 6 / 0px |
| `12-live-390` | 148,081 (44.9875%) | 122,636 (37.2573%) | 10 / 0px | 7 / 0px |
| `13-attendance-1440` | 412,607 (31.8370%) | 413,250 (31.8866%) | 5 / 0px | 5 / 0px |
| `13-attendance-768` | 254,000 (32.2978%) | 254,000 (32.2978%) | 5 / 0px | 5 / 0px |
| `13-attendance-390` | 141,696 (43.0478%) | 141,696 (43.0478%) | 5 / 0px | 5 / 0px |
| `14-reports-1440` | 396,761 (30.6143%) | 402,331 (31.0441%) | 10 / 0px | 6 / 0px |
| `14-reports-768` | 256,514 (32.6174%) | 235,096 (29.8940%) | 10 / 0px | 6 / 0px |
| `14-reports-390` | 142,565 (43.3118%) | 124,745 (37.8980%) | 10 / 0px | 6 / 0px |

## 3. Quality Gates Executed

- ESLint (`--max-warnings=0` on V40 paths): PASS (0 errors, 0 warnings)
- TypeScript (`tsc --noEmit --incremental false`): PASS
- Node `tests/v40-frontend/*.test.ts`: 15/15 PASS
- Next.js Production Demo Build (`NEXT_PUBLIC_V40_DEMO_PREVIEW=true V40_LOCAL_DEMO_PREVIEW=true`): 56/56 PASS
- Playwright E2E (`v40-e2e-journeys`, `v40-network-isolation`, `v40-recurring-ui`): 3/3 PASS
