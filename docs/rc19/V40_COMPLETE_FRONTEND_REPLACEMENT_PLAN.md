# P00 — ADA OPS Enterprise V40 Complete Frontend Replacement Plan

## 1. Strategic Mandate & Single Source of Truth

- **Strategy:** Complete Frontend Replacement — **V40 Only** (no legacy UI patching, no legacy fallback, no dual frontend after completion).
- **Authoritative Design & DOM Source:** `ADA_OPS_Enterprise_V40.html`
  - **SHA-256:** `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`
- **Safe Checkpoint (PR #208):**
  - Tag: `checkpoint/v40-pr208-05d4f360`
  - Commit SHA: `05d4f36045afe14cb8961a4b45ebb27becf8c513`
  - Active Replacement Branch: `codex/v40-frontend-replacement`
  - `origin/main`: `ee930c915c99306738b559f4e18c6fb6dfb64940` (**UNTOUCHED**)
- **Preserved Backend & Business Layer:**
  - All Next.js Route Handlers (`app/api/**`), Supabase services (`lib/services/**`), hooks (`lib/hooks/**`), permissions/RBAC (`lib/permissions.ts`, `lib/ui/role-ux.ts`), i18n (`lib/i18n.tsx`), 172 PostgreSQL migrations, RLS policies, and `BRAND-01` remain completely untouched.

---

## 2. Target V40 Frontend Architecture

```text
app/styles/
  v40-foundation.css          # Authoritative V40 CSS tokens, shell, rail, topbar, mobile-nav, popovers, dialogs, P01 home
lib/dashboard/
  dashboardMetrics.ts         # Pure business aggregations (calculateAggregate, role metrics, timeline, health, trends, alerts)
  useDashboardData.ts         # Data fetching, bounded read queue, transient cache, stale-while-revalidate, partial widget retry
components/v40/
  V40Icons.tsx                # Exact V40 SVG icon set extracted from ADA_OPS_Enterprise_V40.html
  shell/
    V40AppShell.tsx           # Persistent V40 frame (<aside#rail> + <div.shell><header#top><main#main><div#content><nav#mobileNav>)
    V40Rail.tsx               # V40 Sidebar navigation with role scoping, group collapse, rail collapse, account footer
    V40Topbar.tsx             # V40 Header with Global Search trigger, mobile breadcrumbs, Density (Compact/Standard/Comfortable), VI/EN, Notify, Account
    V40GlobalSearch.tsx       # V40 Ctrl/Cmd+K command dialog connected to real API collections + role-scoped navigation
    V40MobileNav.tsx          # V40 Mobile bottom bar + slide-over drawer
    V40AccountMenu.tsx        # V40 Account popover (av5-header-account / av5-rail-account) with Profile, Settings, Sign Out
    V40NotificationPopover.tsx# V40 Quick Notifications popover (av5-shell-pop) with real notificationService
  dashboard/
    V40DashboardPage.tsx      # P01 orchestrator: loading skeleton, error/retry, refreshing bar, modals/drawers, role views
    V40DashboardView.tsx      # Pure V40 DOM presentation for Admin, Leader, and Member dashboards
    V40Timeline24h.tsx        # Pure V40 24h operational timeline (Brand/Person/Studio/Platform axes, 7-state legend, live ICT now-marker)
    V40DashboardDrawers.tsx   # V40 interactive dialogs: Drilldown list, V26 panels (Dự báo/Ưu tiên/Báo cáo nhanh), Tùy chỉnh, Đã lưu presets, Bộ lọc, GMV breakdown
```

### Legacy Removal Policy (Per Phase)
- Before deleting any legacy UI file, all business logic is extracted into `lib/<domain>/` and all imports/tests are audited.
- Once verified with zero remaining references, legacy presentation files and redundant CSS are permanently deleted.

---

## 3. Sidebar-Ordered Replacement Roadmap

| Phase | Module / Scope | Routes | Status |
| --- | --- | --- | --- |
| **P00** | Safe Checkpoint + V40 Foundation (CSS tokens, Icons, App Shell, Rail, Topbar, Global Search, Mobile Nav, Account & Notify Popovers) | All `(dashboard)` routes | **IN PROGRESS** |
| **P01** | **Tổng quan (Dashboard)** — Admin, Leader, Member + 24h Timeline + KPIs + Health + Staffing + App Overview + Upcoming/Reports/Brand Perf + 7d/30d Trend + Period Activity + Audit Log + V26 Panels + Filters/Presets + Legacy Dashboard Removal | `/` | **IN PROGRESS** |
| **P02** | Hồ sơ (Profile) | `/profile` | Pending Owner P01 sign-off |
| **P03** | Thông báo (Notifications) | `/notifications` | Pending |
| **P04** | Lịch (Calendar: Month/Week/Day/List/Import) | `/calendar` | Pending |
| **P05** | Ca trực (Shifts) | `/shifts` | Pending |
| **P06** | Ca đang mở & Lịch trình của tôi | `/calendar?tab=open`, `/calendar?tab=mine` | Pending |
| **P07** | Đăng ký ca & Điều phối ca | `/registration`, `/staffing` | Pending |
| **P08** | Điều phối Studio (9 tabs) | `/resources` | Pending |
| **P09** | Đổi ca (Swaps) | `/swaps` | Pending |
| **P10** | Trực tiếp (Live Monitoring) | `/live` | Pending |
| **P11** | Chấm công (Attendance) | `/calendar?tab=attendance` | Pending |
| **P12** | Báo cáo (Reports) | `/reports` | Pending |
| **P13** | Phân tích (Analytics) | `/analytics` | Pending |
| **P14** | Kho file (Storage) | `/storage` | Pending |
| **P15** | Danh mục sản phẩm (Brand Catalog) | `/brand-catalog` | Pending |
| **P16** | Hiệu suất nhân sự (Workforce) | `/workforce` | Pending |
| **P17** | Chất lượng dữ liệu (Data Quality) | `/data-quality` | Pending |
| **P18** | Danh bạ nhân sự (Staff) | `/staff` | Pending |
| **P19** | Bảng lương & Phiếu lương cá nhân | `/payroll`, `/my-payslip` | Pending |
| **P20** | Quản trị & Master Data (Admin, Brands, Platforms, Campaigns) | `/admin`, `/brands`, `/platforms`, `/campaigns` | Pending |
| **P21** | Kiểm toán, Quy tắc, Bảo trì & Cài đặt | `/audit`, `/rules`, `/maintenance`, `/settings` | Pending |
| **P22** | Final Legacy Presentation Audit & Complete Purge + Full Release Gate | Repository-wide | Pending |

---

## 4. Per-Phase Definition of Done

1. 100% V40 HTML/CSS structure and interactions built fresh from `ADA_OPS_Enterprise_V40.html`.
2. Connected to real Supabase/Next.js APIs with real UAT data (never empty/skeleton-only).
3. Loading, empty, error, and retry states verified.
4. Responsive verified at `1440×900` (Desktop), `768×1024` (Tablet), `390×844` (Mobile) with `0px` horizontal overflow.
5. `VI / EN` toggle and 3 Density modes (`Compact`, `Standard`, `Comfortable`) verified.
6. All 3 roles (Admin, Leader, Member) and RBAC boundaries verified.
7. Legacy presentation files for the phase deleted after dependency audit.
8. TypeScript, ESLint, unit/regression tests, and production build PASS.
9. Vercel Preview deployed (non-prod) + visual comparison screenshots delivered for Owner sign-off before advancing.
