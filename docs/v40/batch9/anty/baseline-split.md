# Anty Baseline Split — `final-9.8` (`aeeac254` / Build `LPJEfkVo8dOaIQM3ITvCF`)

- **Verified Source SHA**: `aeeac25451098a41c70eb1221531adf61afc8ece` (recorded at Stage 9.8 SHA `723c71168df3c7db38ccd1a07089e24fe014755a`)
- **HTML SHA-256**: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`
- **PR #214 CI**: 4/4 checks PASS (`PostgreSQL 16`, `PostgreSQL 17`, `Typecheck, ESLint, Contract & Isolation Suites, Demo Preview Build`)

## 1. `MOD-00` App Shell Baseline (`interaction-results.json`)

- `allPassed`: `true` (10 MOD-00/Runtime checks PASS: Admin=30, Leader=29, Member=26, Locale EN/VI, Density small/large/normal, Command Palette, Create Shift modal, `0` runtime errors).
- Structural DOM checks on `body`: React `#rail`/`nav-item` uses `<Link>` (`a`) vs HTML `<button>`, plus `.app-shell` vs `body` outer structural alignment tracked in `computed-diff.json`.

## 2. `MOD-01`–`MOD-15` Anty Scope Baseline (45 Pairs — Ranked Worst-First by Pixel Diff)

- **React Zero Overflow**: `45/45`
- **HTML Prototype Overflow Cases**: `06-open-390` (`66px`), `13-attendance-390` (`54px`) — prototype-side overflow; React = `0px`
- **Zero Console/Page Errors**: `45/45`
- **Zero Style Diff (`styleDiffCount=0`)**: `4/45`

| Rank | Case ID | Route | Pixel Diff (%) | DOM Diff | Style Diff | React Ovf | HTML Ovf | Status |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | `03-notifications-768` | `/notifications` | 53.0972% | 5 | 5 | 0px | 0px | DIFF |
| 2 | `02-profile-390` | `/profile` | 50.0292% | 5 | 5 | 0px | 0px | DIFF |
| 3 | `08-registration-390` | `/staffing?tab=registration` | 48.7918% | 5 | 6 | 0px | 0px | DIFF |
| 4 | `09-staffing-390` | `/staffing` | 47.1509% | 5 | 6 | 0px | 0px | DIFF |
| 5 | `03-notifications-1440` | `/notifications` | 47.0277% | 5 | 5 | 0px | 0px | DIFF |
| 6 | `08-registration-768` | `/staffing?tab=registration` | 45.5564% | 5 | 6 | 0px | 0px | DIFF |
| 7 | `05-shifts-768` | `/shifts` | 44.3286% | 5 | 6 | 0px | 0px | DIFF |
| 8 | `05-shifts-1440` | `/shifts` | 44.1011% | 5 | 6 | 0px | 0px | DIFF |
| 9 | `03-notifications-390` | `/notifications` | 43.1103% | 5 | 5 | 0px | 0px | DIFF |
| 10 | `13-attendance-390` | `/calendar?tab=attendance` | 43.0478% | 5 | 5 | 0px | 54px | DIFF |
| 11 | `09-staffing-768` | `/staffing` | 42.5074% | 5 | 6 | 0px | 0px | DIFF |
| 12 | `11-swaps-390` | `/swaps` | 41.8641% | 5 | 6 | 0px | 0px | DIFF |
| 13 | `09-staffing-1440` | `/staffing` | 40.8232% | 5 | 6 | 0px | 0px | DIFF |
| 14 | `07-mine-390` | `/calendar?tab=mine` | 39.4061% | 5 | 5 | 0px | 0px | DIFF |
| 15 | `14-reports-390` | `/reports` | 37.9025% | 5 | 6 | 0px | 0px | DIFF |
| 16 | `15-analytics-768` | `/analytics` | 37.6881% | 5 | 5 | 0px | 0px | DIFF |
| 17 | `12-live-390` | `/live` | 37.2567% | 5 | 7 | 0px | 0px | DIFF |
| 18 | `12-live-1440` | `/live` | 36.3945% | 5 | 6 | 0px | 0px | DIFF |
| 19 | `12-live-768` | `/live` | 36.2306% | 5 | 6 | 0px | 0px | DIFF |
| 20 | `05-shifts-390` | `/shifts` | 35.9594% | 5 | 6 | 0px | 0px | DIFF |
| 21 | `15-analytics-390` | `/analytics` | 34.7430% | 5 | 5 | 0px | 0px | DIFF |
| 22 | `15-analytics-1440` | `/analytics` | 33.3168% | 5 | 5 | 0px | 0px | DIFF |
| 23 | `13-attendance-768` | `/calendar?tab=attendance` | 32.2978% | 5 | 5 | 0px | 0px | DIFF |
| 24 | `10-resources-1440` | `/resources` | 32.2657% | 5 | 0 | 0px | 0px | DIFF |
| 25 | `13-attendance-1440` | `/calendar?tab=attendance` | 31.8829% | 5 | 5 | 0px | 0px | DIFF |
| 26 | `10-resources-390` | `/resources` | 31.5953% | 5 | 0 | 0px | 0px | DIFF |
| 27 | `14-reports-1440` | `/reports` | 31.0441% | 5 | 6 | 0px | 0px | DIFF |
| 28 | `08-registration-1440` | `/staffing?tab=registration` | 31.0111% | 5 | 6 | 0px | 0px | DIFF |
| 29 | `14-reports-768` | `/reports` | 29.8940% | 5 | 6 | 0px | 0px | DIFF |
| 30 | `06-open-390` | `/calendar?tab=open` | 29.6339% | 5 | 6 | 0px | 66px | DIFF |
| 31 | `11-swaps-1440` | `/swaps` | 29.2153% | 5 | 6 | 0px | 0px | DIFF |
| 32 | `11-swaps-768` | `/swaps` | 28.9383% | 5 | 6 | 0px | 0px | DIFF |
| 33 | `10-resources-768` | `/resources` | 27.0500% | 5 | 0 | 0px | 0px | DIFF |
| 34 | `07-mine-1440` | `/calendar?tab=mine` | 24.2465% | 5 | 5 | 0px | 0px | DIFF |
| 35 | `01-dashboard-390` | `/` | 23.7028% | 5 | 5 | 0px | 0px | DIFF |
| 36 | `06-open-768` | `/calendar?tab=open` | 23.4098% | 5 | 6 | 0px | 0px | DIFF |
| 37 | `07-mine-768` | `/calendar?tab=mine` | 22.3694% | 5 | 5 | 0px | 0px | DIFF |
| 38 | `06-open-1440` | `/calendar?tab=open` | 22.3552% | 5 | 6 | 0px | 0px | DIFF |
| 39 | `04-calendar-390` | `/calendar` | 20.0240% | 5 | 5 | 0px | 0px | DIFF |
| 40 | `04-calendar-1440` | `/calendar` | 11.6407% | 5 | 5 | 0px | 0px | DIFF |
| 41 | `04-calendar-768` | `/calendar` | 9.3554% | 5 | 0 | 0px | 0px | DIFF |
| 42 | `01-dashboard-1440` | `/` | 9.3090% | 5 | 5 | 0px | 0px | DIFF |
| 43 | `01-dashboard-768` | `/` | 4.0085% | 5 | 5 | 0px | 0px | DIFF |
| 44 | `02-profile-768` | `/profile` | 3.7941% | 5 | 5 | 0px | 0px | DIFF |
| 45 | `02-profile-1440` | `/profile` | 2.4106% | 5 | 5 | 0px | 0px | DIFF |

## 3. `MOD-16`–`MOD-30` Regression-Only Snapshot on Anty Branch (45 Pairs — NOT Luna Source / NOT Luna Acceptance)

> **Important Boundary Note**: Results below reflect the pre-split snapshot on branch `feat/v40-full-react-frontend` (`aeeac254`). They are tracked strictly as read-only regression baselines for Anty and MUST NOT be reported as tests of Codex 6 Luna's source (`codex/luna-v40-ui-parity-16-30`).

- **React Zero Overflow**: `45/45`
- **Zero Style Diff (`styleDiffCount=0`)**: `27/45`
- **HTML Dynamic Baseline Unstable**: `13/45` cases (`16-storage-*`, `24-brands-*`, `25-platforms-1440/768`, `26-campaigns-*`, `29-maintenance-1440/390`)

| Case ID | Route | Pixel Diff (%) | Style Diff | Baseline Stable |
| --- | --- | ---: | ---: | --- |
| `16-storage-1440` | `/storage` | 36.2990% | 6 | false |
| `16-storage-768` | `/storage` | 38.2973% | 6 | false |
| `16-storage-390` | `/storage` | 59.0746% | 6 | false |
| `17-brand-catalog-1440` | `/brand-catalog` | 65.4085% | 5 | true |
| `17-brand-catalog-768` | `/brand-catalog` | 59.6553% | 5 | true |
| `17-brand-catalog-390` | `/brand-catalog` | 61.8666% | 5 | true |
| `18-workforce-1440` | `/workforce` | 36.5060% | 0 | true |
| `18-workforce-768` | `/workforce` | 49.6012% | 0 | true |
| `18-workforce-390` | `/workforce` | 51.1256% | 0 | true |
| `19-data-quality-1440` | `/data-quality` | 59.4096% | 1 | true |
| `19-data-quality-768` | `/data-quality` | 61.7023% | 1 | true |
| `19-data-quality-390` | `/data-quality` | 55.3819% | 1 | true |
| `20-staff-1440` | `/staff` | 24.1738% | 0 | true |
| `20-staff-768` | `/staff` | 25.8404% | 0 | true |
| `20-staff-390` | `/staff` | 54.8201% | 0 | true |
| `21-payroll-1440` | `/payroll` | 56.7559% | 0 | true |
| `21-payroll-768` | `/payroll` | 59.8038% | 0 | true |
| `21-payroll-390` | `/payroll` | 56.3866% | 0 | true |
| `22-my-payslip-1440` | `/payroll?tab=personal` | 33.8586% | 0 | true |
| `22-my-payslip-768` | `/payroll?tab=personal` | 37.7991% | 0 | true |
| `22-my-payslip-390` | `/payroll?tab=personal` | 54.0676% | 0 | true |
| `23-admin-1440` | `/admin` | 42.3685% | 6 | true |
| `23-admin-768` | `/admin` | 49.0349% | 6 | true |
| `23-admin-390` | `/admin` | 45.6778% | 6 | true |
| `24-brands-1440` | `/brands` | 25.3677% | 0 | false |
| `24-brands-768` | `/brands` | 24.4934% | 0 | false |
| `24-brands-390` | `/brands` | 47.0291% | 0 | false |
| `25-platforms-1440` | `/platforms` | 42.2827% | 0 | false |
| `25-platforms-768` | `/platforms` | 37.8911% | 0 | false |
| `25-platforms-390` | `/platforms` | 67.5009% | 0 | true |
| `26-campaigns-1440` | `/campaigns` | 54.3961% | 0 | false |
| `26-campaigns-768` | `/campaigns` | 54.9427% | 0 | false |
| `26-campaigns-390` | `/campaigns` | 60.7592% | 0 | false |
| `27-audit-1440` | `/audit` | 63.7664% | 0 | true |
| `27-audit-768` | `/audit` | 61.6304% | 0 | true |
| `27-audit-390` | `/audit` | 64.1497% | 0 | true |
| `28-rules-1440` | `/rules` | 65.5465% | 0 | true |
| `28-rules-768` | `/rules` | 75.6105% | 0 | true |
| `28-rules-390` | `/rules` | 65.7790% | 0 | true |
| `29-maintenance-1440` | `/maintenance` | 58.5223% | 1 | false |
| `29-maintenance-768` | `/maintenance` | 74.9158% | 1 | true |
| `29-maintenance-390` | `/maintenance` | 71.6658% | 1 | false |
| `30-settings-1440` | `/settings` | 57.6734% | 7 | true |
| `30-settings-768` | `/settings` | 59.6527% | 7 | true |
| `30-settings-390` | `/settings` | 53.7407% | 7 | true |
