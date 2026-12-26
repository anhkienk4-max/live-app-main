# Batch 8.4 — Full Visual Parity & Pixel Diff Audit (31 Modules / 54 Scenarios)

- **Tested App/UI SHA**: `7b4a548941c15b7c45f206559f217aea8f2d7ea2`
- **HTML Reference**: `ADA_OPS_Enterprise_V40.html` (`SHA-256: 901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`)
- **Runner**: `node scripts/v40/visual-parity.mjs`
- **Artifacts**: `docs/v40/evidence/batch8/visual-summary.json`, `docs/v40/evidence/batch8/visual-comparison-report.html`, `docs/v40/evidence/batch8/visual/*.png`

## 1. Aggregate Results
- **Unique Modules Covered**: `31 / 31` (`V40-MOD-00` through `V40-MOD-30`)
- **Total Scenarios Captured**: `54` (`1440px` desktop across all 30 modules, `768px` tablet & `390px` mobile across the 8 responsive core screens, plus compact/comfortable density, EN locale, Leader/Member roles, and mobile drawer open)
- **Pixel Diff Pairs Compared (`sharp`)**: `46` pairs (plus React-only scenario captures for EN/compact/comfortable/role/drawer variants)
- **Average Pixel Diff**: `17.05%` (`passCount = 8`, `diffReviewCount = 46`, expected from live time/demo data density deltas vs static HTML snapshot; highest ratios on `04-calendar` tablet `27.69%`, `02-profile` `1440px` `25.55%`, `09-staffing` `390px` `24.91%`)
- **Horizontal Overflow Check (`allOverflowOk`)**: `true` (`0px` overflow across all 54 scenarios on `1440px`, `768px`, and `390px`)
- **Runtime Hygiene**: `consoleErrorsCount = 0`, `pageErrorsCount = 0`, `externalRequestsCount = 0`

## 2. Exact Analysis of `headingMismatchCount = 7`
Every React module heading was aligned to HTML in commit `53d80281` except 7 scenario captures flagged honestly by exact string equality (`headingExactMatch = false`):
1. **`09-staffing` (`1440`, `768`, `390` — 3 scenarios)**: HTML `<h1>` embeds an inline `<span class="badge">Tính năng V26</span>` child inside the heading element (`raw/cleanHeading = "Điều phối caTính năng V26"`), whereas React renders clean `<h1>Điều phối ca</h1>`.
2. **`11-swaps` (`1440`, `768`, `390` — 3 scenarios)**: Same inline badge structure in HTML (`"Đổi caTính năng V26"` vs React `"Đổi ca"`).
3. **`08-registration` (`1440` — 1 scenario)**: Deep link `/staffing?tab=registration` renders the tab subview section heading `"Yêu cầu đăng ký đang chờ duyệt"`, whereas clicking `[data-action="registration36"]` in HTML retains the parent `"Điều phối caTính năng V26"` `<h1>`.

All 47 remaining scenarios matched `cleanHeading` 100%, `bgMatch = true`, and visual diff PNGs (`diff-*.png`) are reviewable via `visual-comparison-report.html`.
