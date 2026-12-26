# Batch 9 Layer 9.7B Report (`16-storage`, `17-brand-catalog`, `18-workforce`, `19-data-quality`, `20-staff`, `21-payroll`, `22-my-payslip`)

- **Branch**: `feat/v40-full-react-frontend`
- **Build ID**: `NzdzLYbtOeJHG08T4QTOG`
- **HTML Source SHA-256**: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`

## 1. Migrations Applied

- `components/v40/shell/V40AppShell.tsx`: added `'storage'`, `'brand-catalog'`, `'workforce'`, `'data-quality'`, `'staff'`, `'payroll'`, and `'my-payslip'` to `EXACT_MAIN_FRAME_SCREENS`.
- `components/v40/screens/V40StorageScreen.tsx` (`16-storage`): wrapped in `V40MainFrame`, aligned `#content > div.z.long-exempt12 > div#s29-root.s29` with `header.s29header` and `nav.s29tabs`. Note: `16-storage` HTML baseline itself reports `UNSTABLE_BASELINE` between two consecutive HTML captures; React geometry/overflow verified cleanly (`overflow=0`).
- `components/v40/screens/V40BrandCatalogScreen.tsx` (`17-brand-catalog`): wrapped in `V40MainFrame`, aligned `div.z.long-exempt12 > div.cat30 > div.zhead` + `.catFilters30.zslicers`.
- `components/v40/screens/V40WorkforceScreen.tsx` (`18-workforce`): wrapped in `V40MainFrame`, aligned `div.z.long-exempt12.hr25 > div.wf26 > div.zhead` (`styleDiff` dropped `11 -> 0` across all viewports).
- `components/v40/screens/V40DataQualityScreen.tsx` (`19-data-quality`): wrapped in `V40MainFrame`, aligned `div.z.long-exempt12.hr25 > div.zhead` (`styleDiff` dropped `6/6/7 -> 1/1/1`).
- `components/v40/screens/V40StaffScreen.tsx` (`20-staff`): wrapped in `V40MainFrame`, aligned `div.z.long-exempt12.hr25.sd-page > div.zhead` and `.tbar25 > .ztabs` (`styleDiff` dropped `9 -> 0` across all viewports).
- `components/v40/screens/V40PayrollScreen.tsx` (`21-payroll`): wrapped both Admin and restricted 403 views in `V40MainFrame`, aligned `div.z.long-exempt12.hr25 > div.p27 > div.zhead` and `.p27tabs > .ztabs` (`styleDiff` dropped `11 -> 0` across all viewports).
- `components/v40/screens/V40MyPayslipScreen.tsx` (`22-my-payslip`): wrapped in `V40MainFrame`, aligned `div.z.long-exempt12.hr25 > div.p28space > div.zhead` (`styleDiff` dropped `9 -> 0` across all viewports).

## 2. Exact Verification Metrics (`layer-9.7b` vs `layer-9.7b-before`)

| Case ID | Before DiffPx (%) | After DiffPx (%) | Before StyleDiff / Overflow | After StyleDiff / Overflow |
| --- | --- | --- | --- | --- |
| `16-storage-1440` | 445,755 (34.3947%) | 470,373 (36.2942%) | 14 / 0px | 6 / 0px |
| `16-storage-768` | 290,979 (36.9999%) | 301,006 (38.2749%) | 14 / 0px | 6 / 0px |
| `16-storage-390` | 194,461 (59.0780%) | 194,522 (59.0965%) | 14 / 0px | 6 / 0px |
| `17-brand-catalog-1440` | 346,441 (26.7316%) | 847,694 (65.4085%) | 10 / 0px | 5 / 0px |
| `17-brand-catalog-768` | 270,219 (34.3601%) | 469,148 (59.6553%) | 10 / 0px | 5 / 0px |
| `17-brand-catalog-390` | 164,013 (49.8277%) | 203,640 (61.8666%) | 10 / 0px | 5 / 0px |
| `18-workforce-1440` | 511,364 (39.4571%) | 473,118 (36.5060%) | 11 / 0px | 0 / 0px |
| `18-workforce-768` | 386,007 (49.0833%) | 390,080 (49.6012%) | 11 / 0px | 0 / 0px |
| `18-workforce-390` | 180,371 (54.7974%) | 168,285 (51.1256%) | 11 / 0px | 0 / 0px |
| `19-data-quality-1440` | 792,333 (61.1368%) | 769,948 (59.4096%) | 6 / 0px | 1 / 0px |
| `19-data-quality-768` | 488,232 (62.0819%) | 485,247 (61.7023%) | 6 / 0px | 1 / 0px |
| `19-data-quality-390` | 193,351 (58.7407%) | 182,295 (55.3819%) | 7 / 0px | 1 / 0px |
| `20-staff-1440` | 308,809 (23.8279%) | 313,293 (24.1738%) | 9 / 0px | 0 / 0px |
| `20-staff-768` | 204,829 (26.0454%) | 203,217 (25.8404%) | 9 / 0px | 0 / 0px |
| `20-staff-390` | 177,235 (53.8446%) | 180,446 (54.8201%) | 9 / 0px | 0 / 0px |
| `21-payroll-1440` | 775,957 (59.8732%) | 735,557 (56.7559%) | 11 / 0px | 0 / 0px |
| `21-payroll-768` | 513,858 (65.3404%) | 470,316 (59.8038%) | 11 / 0px | 0 / 0px |
| `21-payroll-390` | 191,156 (58.0739%) | 185,602 (56.3866%) | 11 / 0px | 0 / 0px |
| `22-my-payslip-1440` | 352,319 (27.1851%) | 438,815 (33.8592%) | 9 / 0px | 0 / 0px |
| `22-my-payslip-768` | 228,396 (29.0421%) | 297,264 (37.7991%) | 9 / 0px | 0 / 0px |
| `22-my-payslip-390` | 180,862 (54.9465%) | 177,969 (54.0676%) | 9 / 0px | 0 / 0px |

## 3. Quality Gates Executed

- ESLint (`--max-warnings=0` on V40 paths): PASS (0 errors, 0 warnings)
- TypeScript (`tsc --noEmit --incremental false`): PASS
- Node `tests/v40-frontend/*.test.ts`: 15/15 PASS
- Next.js Production Demo Build (`NEXT_PUBLIC_V40_DEMO_PREVIEW=true V40_LOCAL_DEMO_PREVIEW=true`): 56/56 PASS
- Playwright E2E (`v40-e2e-journeys`, `v40-network-isolation`, `v40-recurring-ui`): 3/3 PASS
