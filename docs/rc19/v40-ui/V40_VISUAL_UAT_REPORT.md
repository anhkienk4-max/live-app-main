# ADA OPS Enterprise V40 — Visual UAT Report

- **Tested Commit SHA:** `33483c4344ca9c9e6b936e9426a3cbcade97343c` (`codex/ui-v40-complete`)
- **Runtime Environment:** Isolated local Next.js 16.2.10 production bundle (`http://localhost:3199`) backed by disposable localhost Supabase/GoTrue (`127.0.0.1:58421` / `58432`, 177 local migrations applied cleanly).
- **Authenticated Test Actor:** `uatadm1-6c736e71@example.test` (real GoTrue password grant login; zero mock fallback).

---

## Summary Results

| Viewport | Scope Covered | Pass / Total | Overflow > 1px | `<main>` Count != 1 | Unhandled `pageerror` | HTTP `>= 500` |
| --- | --- | --- | --- | --- | --- | --- |
| Desktop `1440×900` | All 30 catalog routes + 2 preserved compat routes (`32` views) | **32 / 32 PASS** | `0` | `0` | `0` | `0` |
| Tablet `768×1024` | 14 core operational/admin routes | **14 / 14 PASS** | `0` | `0` | `0` | `0` |
| Mobile `390×844` | 14 core operational/admin routes | **14 / 14 PASS** | `0` | `0` | `0` | `0` |
| Role Views `1440×900` | Leader (`/settings`, `/resources`), Member (`/settings`, `/admin`, `/payroll?tab=personal`) | **5 / 5 PASS** | `0` | `0` | `0` | `0` |
| Mock E2E Suites | `e2e/v40-studio-and-rules.spec.ts` + `e2e/rc19-shell01-sidebar-scroll.spec.ts` | **9 / 9 PASS** | `0` | `0` | — | — |

---

## Persistent V40 Shell Geometry Measured (Desktop `1440×900`)

- **Sidebar width:** `224px` (`rgb(16, 42, 67)` / `#102a43`) across all 32 routes.
- **Top Header height:** `49px` with `GlobalSearch` pill, `Standard / Compact` selector (`density-switcher`), `VI / EN` toggle, notification bell, and `AccountMenu`.
- **Tablet & Mobile:** Sidebar collapses cleanly into navigation drawer (`sidebarWidth: 0`), fixed bottom nav preserves `0px` horizontal document overflow (`scrollWidth === innerWidth`).

---

## Desktop 1440×900 Per-Route Measurements

| Route ID | Href | `scrollWidth / innerWidth` | Overflow | `<main>` Count | Result |
| --- | --- | --- | --- | --- | --- |
| `01-dashboard` | `/` | `1440 / 1440` | `0px` | `1` | PASS |
| `02-profile` | `/profile` | `1440 / 1440` | `0px` | `1` | PASS |
| `03-notifications` | `/notifications` | `1440 / 1440` | `0px` | `1` | PASS |
| `04-calendar` | `/calendar` | `1440 / 1440` | `0px` | `1` | PASS |
| `05-shifts` | `/shifts` | `1440 / 1440` | `0px` | `1` | PASS |
| `06-open-shifts` | `/calendar?tab=open` | `1440 / 1440` | `0px` | `1` | PASS |
| `07-my-schedule` | `/calendar?tab=mine` | `1440 / 1440` | `0px` | `1` | PASS |
| `08-registration` | `/staffing?tab=registration` | `1440 / 1440` | `0px` | `1` | PASS |
| `09-staffing` | `/staffing` | `1440 / 1440` | `0px` | `1` | PASS |
| `10-resources` | `/resources` | `1440 / 1440` | `0px` | `1` | PASS |
| `11-swaps` | `/swaps` | `1440 / 1440` | `0px` | `1` | PASS |
| `12-live` | `/live` | `1440 / 1440` | `0px` | `1` | PASS |
| `13-attendance` | `/calendar?tab=attendance` | `1440 / 1440` | `0px` | `1` | PASS |
| `14-reports` | `/reports` | `1440 / 1440` | `0px` | `1` | PASS |
| `15-analytics` | `/analytics` | `1440 / 1440` | `0px` | `1` | PASS |
| `16-storage` | `/storage` | `1440 / 1440` | `0px` | `1` | PASS |
| `17-brand-catalog` | `/brand-catalog` | `1440 / 1440` | `0px` | `1` | PASS |
| `18-workforce` | `/workforce` | `1440 / 1440` | `0px` | `1` | PASS |
| `19-data-quality` | `/data-quality` | `1440 / 1440` | `0px` | `1` | PASS |
| `20-staff` | `/staff` | `1440 / 1440` | `0px` | `1` | PASS |
| `21-payroll` | `/payroll` | `1440 / 1440` | `0px` | `1` | PASS |
| `22-personal-payslip` | `/payroll?tab=personal` | `1440 / 1440` | `0px` | `1` | PASS |
| `23-admin` | `/admin` | `1440 / 1440` | `0px` | `1` | PASS |
| `24-brands` | `/brands` | `1440 / 1440` | `0px` | `1` | PASS |
| `25-platforms` | `/platforms` | `1440 / 1440` | `0px` | `1` | PASS |
| `26-campaigns` | `/campaigns` | `1440 / 1440` | `0px` | `1` | PASS |
| `27-audit` | `/audit` | `1440 / 1440` | `0px` | `1` | PASS |
| `28-rules` | `/rules` | `1440 / 1440` | `0px` | `1` | PASS |
| `29-maintenance` | `/maintenance` | `1440 / 1440` | `0px` | `1` | PASS |
| `30-settings` | `/settings` | `1440 / 1440` | `0px` | `1` | PASS |
| `31-calendar-notes-compat` | `/calendar?tab=notes` | `1440 / 1440` | `0px` | `1` | PASS |
| `32-staff-accounts-compat` | `/staff?tab=accounts` | `1440 / 1440` | `0px` | `1` | PASS |
