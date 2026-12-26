# Batch 9 Layer 9.7C Report (`23-admin`, `24-brands`, `25-platforms`, `26-campaigns`, `27-audit`, `28-rules`, `29-maintenance`, `30-settings`)

- **Branch**: `feat/v40-full-react-frontend`
- **Build ID**: `x4z137vPIjNM4RI6FVPRb`
- **HTML Source SHA-256**: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`

## 1. Migrations Applied (Completing 30/30 `EXACT_MAIN_FRAME_SCREENS`)

- `components/v40/shell/V40AppShell.tsx`: added `'admin'`, `'brands'`, `'platforms'`, `'campaigns'`, `'audit'`, `'rules'`, `'maintenance'`, and `'settings'` to `EXACT_MAIN_FRAME_SCREENS`.
- `components/v40/screens/V40AdminScreen.tsx` (`23-admin`): wrapped both restricted 403 and Admin views in `V40MainFrame` (`div.z.long-exempt12 > div.zhead + div.admin-page31`).
- `components/v40/screens/V40MasterDataScreens.tsx` (`24-brands`, `25-platforms`, `26-campaigns`): wrapped all 3 screens in `V40MainFrame` with `div.z.long-exempt12 > div.zhead` (`brandPage32 p32`, `section.p33`, `section.p33.c34`), achieving `styleDiff=0` across all 9 viewports. Note: `24-brands`, `25-platforms`, and `26-campaigns` HTML baselines report `UNSTABLE_BASELINE` on consecutive HTML captures at desktop/tablet; React geometry/styles matched cleanly (`styleDiff=0`, `overflow=0`).
- `components/v40/screens/V40GovernanceScreens.tsx`:
  - `27-audit`: `V40MainFrame` + `div.z.long-exempt12 > div.zhead + div.audit35` (`styleDiff=0`).
  - `28-rules`: `V40MainFrame` + `div.z.long-exempt12 > div.zhead + div.r36-workspace` (`styleDiff=0`).
  - `29-maintenance`: `V40MainFrame` + `div.z.long-exempt12 > div.zhead + div.r36-workspace > div.m39-shell.density-normal.m39` (`styleDiff=6 -> 1`).
  - `30-settings`: `V40MainFrame` (`#subtitle`, `#heading-actions`: `Về Lịch`, `Cấu hình studio .zb.mini`), `#p-bar` V26 controls, and `.cfg-page` (`styleDiff=12 -> 7`).

## 2. Exact Verification Metrics (`layer-9.7c` vs `layer-9.7c-before`)

| Case ID | Before DiffPx (%) | After DiffPx (%) | Before StyleDiff / Overflow | After StyleDiff / Overflow |
| --- | --- | --- | --- | --- |
| `23-admin-1440` | 472,890 (36.4884%) | 549,096 (42.3685%) | 10 / 0px | 6 / 0px |
| `23-admin-768` | 357,851 (45.5031%) | 385,626 (49.0349%) | 10 / 0px | 6 / 0px |
| `23-admin-390` | 129,268 (39.2721%) | 150,353 (45.6778%) | 10 / 0px | 6 / 0px |
| `24-brands-1440` | 459,793 (35.4779%) | 328,456 (25.3438%) | 5 / 0px | 0 / 0px |
| `24-brands-768` | 262,819 (33.4192%) | 192,520 (24.4802%) | 5 / 0px | 0 / 0px |
| `24-brands-390` | 175,617 (53.3531%) | 154,859 (47.0467%) | 5 / 0px | 0 / 0px |
| `25-platforms-1440` | 542,357 (41.8485%) | 547,984 (42.2827%) | 5 / 0px | 0 / 0px |
| `25-platforms-768` | 297,373 (37.8129%) | 297,988 (37.8911%) | 5 / 0px | 0 / 0px |
| `25-platforms-390` | 220,817 (67.0850%) | 222,186 (67.5009%) | 5 / 0px | 0 / 0px |
| `26-campaigns-1440` | 709,069 (54.7121%) | 704,973 (54.3961%) | 5 / 0px | 0 / 0px |
| `26-campaigns-768` | 410,039 (52.1392%) | 432,087 (54.9427%) | 5 / 0px | 0 / 0px |
| `26-campaigns-390` | 207,009 (62.8901%) | 199,995 (60.7592%) | 5 / 0px | 0 / 0px |
| `27-audit-1440` | 865,616 (66.7914%) | 826,412 (63.7664%) | 5 / 0px | 0 / 0px |
| `27-audit-768` | 483,154 (61.4362%) | 484,681 (61.6304%) | 5 / 0px | 0 / 0px |
| `27-audit-390` | 211,012 (64.1062%) | 211,155 (64.1497%) | 5 / 0px | 0 / 0px |
| `28-rules-1440` | 790,679 (61.0092%) | 849,482 (65.5465%) | 4 / 0px | 0 / 0px |
| `28-rules-768` | 554,108 (70.4585%) | 594,625 (75.6105%) | 4 / 0px | 0 / 0px |
| `28-rules-390` | 201,678 (61.2705%) | 216,518 (65.7790%) | 4 / 0px | 0 / 0px |
| `29-maintenance-1440` | 772,528 (59.6086%) | 758,443 (58.5218%) | 6 / 0px | 1 / 0px |
| `29-maintenance-768` | 597,476 (75.9730%) | 589,156 (74.9151%) | 6 / 0px | 1 / 0px |
| `29-maintenance-390` | 239,492 (72.7585%) | 235,889 (71.6639%) | 6 / 0px | 1 / 0px |
| `30-settings-1440` | 707,266 (54.5730%) | 747,447 (57.6734%) | 12 / 0px | 7 / 0px |
| `30-settings-768` | 445,720 (56.6762%) | 469,128 (59.6527%) | 12 / 0px | 7 / 0px |
| `30-settings-390` | 158,459 (48.1404%) | 176,893 (53.7407%) | 12 / 0px | 7 / 0px |

## 3. Quality Gates Executed

- ESLint (`--max-warnings=0` on V40 paths): PASS (0 errors, 0 warnings)
- TypeScript (`tsc --noEmit --incremental false`): PASS
- Node `tests/v40-frontend/*.test.ts`: 15/15 PASS
- Next.js Production Demo Build (`NEXT_PUBLIC_V40_DEMO_PREVIEW=true V40_LOCAL_DEMO_PREVIEW=true`): 56/56 PASS
- Playwright E2E (`v40-e2e-journeys`, `v40-network-isolation`, `v40-recurring-ui`): 3/3 PASS
