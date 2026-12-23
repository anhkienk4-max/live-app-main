# ADA OPS Enterprise V40 — Design System Specification

Baseline Source: `ADA_OPS_Enterprise_V40.html` (`SHA-256: 901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`)
Target Implementation: `app/globals.css`, `components/layout/*`, `components/ui/*`, and all 30 authenticated destinations under `app/(dashboard)/` on branch `codex/ui-v40-complete`.

---

## 1. Visual Design Tokens

### Colors & Surfaces
| Token | Prototype Value | Role |
| --- | --- | --- |
| `--nav` | `#102a43` (`rgb(16, 42, 67)`) | Persistent left navigation rail |
| `--nav-hover` | `#1d3c58` | Sidebar item hover background |
| `--nav-border` | `#2a435a` | Sidebar section & footer hairline divider |
| `--bg` / `--canvas` | `#f6f8fb` | Main workspace viewport canvas |
| `--card` / `--surface` | `#ffffff` | Primary card, modal, sticky header, toolbar surface |
| `--ink` | `#0f172a` | Primary typography & active numbers |
| `--muted` | `#475569` | Secondary captions, table subheadings, metadata |
| `--line` | `#e2e8f0` (panels: `#d6e0ec` / `#dce5f0`) | Card, table, input, and divider hairlines |
| `--blue` | `#2563eb` (hover/text `#1d4ed8`) | Primary brand action, active rail pill, active tab indicator |
| `--green` | `#16a34a` / `#059669` (`#ecfdf5` tint) | Verified, completed, live-ready, on-time |
| `--amber` | `#d97706` / `#b45309` (`#fff7e6` tint) | Pending approval, missing staffing, warning |
| `--red` | `#dc2626` / `#bc2d42` (`#fff1f2` tint) | Live / urgent / error / conflict / ICT red now-line |
| `--purple` | `#7c3aed` (`#f3e8ff` tint) | Override / policy / pending swap status |

### Radii & Borders
- `--radius`: `9px` (`rounded-[9px]`) for cards, KPI tiles, charts, panels, alert strips.
- Buttons / inputs / filter chips: `6px–7px` (`rounded-[7px]`), search box: `6px`.
- Badges / status pills: `9999px` pill or `5px` compact tag (`.preview-tag`).
- Zero heavy drop shadows on resting cards; flat crisp `1px solid var(--line)` border on `#ffffff` over `#f6f8fb`.

---

## 2. Layout & Persistent App Shell Geometry

- **Desktop Rail (`#rail` / `[data-testid="production-sidebar"]`):**
  - Expanded width: `224px` (`--nav-width: 224px`), fixed left, `background: #102a43`, `color: #dce8f3`.
  - Collapsible mode (`.nav-collapsed`): `64px` (`--nav-width: 64px`), icon-only centered nav buttons + vertical compact brand header (`74px`), persisted per user/device preference cleanly in UI preferences (never for operational domain data!).
  - Brand Header (`65px` expanded): ADA Triangle SVG mark (`34×34px` 3-path logo `#4285ff`, `#b9d3fa`, `#2756ad`) + `"ADA OPS"` / `"Livestream"` + collapse `«` toggle button.
  - Navigation Hierarchy (matching V40 Prototype order & existing RBAC discovery parity):
    - **Pinned Top Links (no group header):** `Tổng quan` (`/`), `Hồ sơ` (`/profile`), `Thông báo` (`/notifications`).
    - **Collapsible Groups** separated by `1px solid #2a435a`:
      1. `Vận hành`: `Lịch` (`/calendar`), `Ca trực` (`/shifts`), `Ca đang mở` (`/calendar?tab=open`), `Lịch trình của tôi` (`/calendar?tab=mine`), `Đăng ký ca` (`/staffing?tab=registration`), `Điều phối ca` (`/staffing`), `Điều phối Studio` (`/resources`), `Đổi ca` (`/swaps`), `Trực tiếp` (`/live`), `Chấm công` (`/calendar?tab=attendance`).
      2. `Dữ liệu & báo cáo`: `Báo cáo` (`/reports`), `Phân tích` (`/analytics`), `Kho file` (`/storage`), `Danh mục sản phẩm` (`/brand-catalog`), `Hiệu suất nhân sự` (`/workforce`), `Chất lượng dữ liệu` (`/data-quality`).
      3. `Nhân sự & tài chính`: `Danh bạ nhân sự` (`/staff`), `Bảng lương` (`/payroll`), `Phiếu lương cá nhân` (`/payroll?tab=personal` & `/my-payslip`).
      4. `Quản trị`: `Không gian quản trị` (`/admin`), `Thương hiệu` (`/brands`), `Nền tảng` (`/platforms`), `Chiến dịch` (`/campaigns`), `Lịch sử kiểm toán` (`/audit`), `Quy tắc vận hành` (`/rules`), `Bảo trì hệ thống` (`/maintenance`), `Cài đặt` (`/settings`).
  - Footer Profile Tile (`.rail-foot`): circular avatar initials + User Full Name + Role subtitle (`Admin / Leader / Member`), opening shared `AccountMenu`.

- **Sticky Top Header (`[data-testid="production-topbar"]`):**
  - Height: `49px` (`--head: 49px`), `#ffffff` background, `1px solid #e2e8f0` bottom border.
  - Left (Tablet/Mobile `<1024px`): Hamburger drawer trigger + compact ADA brand mark.
  - Center-Left: Unified `<GlobalSearch />` pill (`width: min(490px, 100%)`, `32px` height, `#f8fafd`, border `#dce5f0`, `Ctrl / ⌘ K` keycap hint).
  - Right Cluster:
    - **Density Switcher** (`Standard` / `Compact` — applies `[data-density="compact"]` on shell with `--gap: 10px`, `--fz: 13px`, tightened row heights without dropping functionality or readability).
    - **Language Toggle** (`VI / EN`).
    - **Notifications Trigger** (`NotificationCenter` with unread pill `99+` when applicable).
    - **Account Menu** (`KM` circular pill + display name + role subtitle).

- **Mobile Bottom Navigation (`<768px`):**
  - Preserved `[data-testid="production-bottom-nav"]` (`bg-white pb-safe border-t border-slate-200`) with 4 primary destinations (`Tổng quan`, `Lịch`, `Ca trực`, `Trực tiếp`) + drawer trigger (`Thêm`) opening all remaining accessible destinations.

---

## 3. Typography & Numeric Discipline

- Font Stack: `Inter, "Segoe UI", Arial, sans-serif`, base `14px` (`13px` in `compact` density), `--ink: #0f172a`.
- Headings:
  - Page `h1`: `24px–25px`, `font-weight: 750`, `letter-spacing: -0.55px`, `line-height: 1.12`.
  - Card / section headings (`h2`, `.panel-title`): `14px–15px`, `font-weight: 700`.
  - Helper captions & metadata: `12px–13px`, `#475569`.
- **Tabular Numerals (`tabular-nums` / `font-variant-numeric: tabular-nums`):** Mandatory on ALL KPI numbers, table metrics, financial VND figures, timestamps, durations, deltas, and calendar time tracks.

---

## 4. Shared Enterprise Components (`components/ui/v40/*`)

1. **V40 PageHeader + Meta Strip + V26 Context Bar:**
   - Left: `h1` + metadata pill row (`Toàn hệ thống · Date · Asia/Ho_Chi_Minh (ICT)`).
   - Right: Secondary outline buttons (`border-[#d6e0ec] bg-white hover:border-blue-300`) + single Primary CTA (`bg-[#2563eb] text-white`).
   - Optional V26 tool ribbon (`Dự báo`, `Ưu tiên`, `Báo cáo nhanh`, `Điều phối thử`, `Phân tích sâu`, `Sự cố`, `Ctrl K`, `Tiện ích`) aligned right below page heading where specified in prototype.
2. **V40 Underline Tabs & Pill Sub-tabs:**
   - Underline primary module tabs (`height: 39px`, `border-bottom: 2px solid #2563eb` active, horizontal scroll on narrow widths without wrapping).
   - Segmented pill group (`rounded-[7px] border border-[#d6e0ec] bg-white p-0.5`) for view switchers (`Tháng | Tuần | Ngày | Danh sách | Bảng | Thẻ`).
3. **V40 KPI Strip (`KpiStrip` / `KpiCard`):**
   - 4 to 6 equal columns on desktop (`grid-cols-2 md:grid-cols-3 xl:grid-cols-6`), `rounded-[9px] border border-[#e2e8f0] bg-white p-3`.
   - Top row: `30×30px` rounded icon square (`bg-blue-50 text-blue-600`, etc.) + label + optional trend sparkline SVG on right.
   - Bottom row: `22px–24px` bold `tabular-nums` metric + delta / explanatory caption.
4. **V40 Unified Sticky Table (`StickyDataTable` + `EnterpriseDataTable`):**
   - Independent scroll viewport (`max-h-[70vh] overflow-auto`) so `thead th` stays sticky (`sticky top-0 z-10 bg-slate-50`) and first label column optionally sticky (`sticky left-0`) WITHOUT breaking page-level sticky elements.
   - Row height: `44px` standard, `36px` compact, clean hover highlight (`hover:bg-slate-50/90`), explicit column alignment (`right` for numeric/VND, `left` for entities/titles).
   - Pagination bar with explicit rows-per-page selector (`10 / 20 / 50`), visible range (`1–20 / N`), and `Cột` visibility toggle.
5. **V40 Timeline & Calendar Tracks:**
   - Interactive hourly `00:00 → 24:00` grid with vertical sticky resource column (`165px–178px`), red ICT (`Asia/Ho_Chi_Minh`) current-time indicator badge (`15:24` style badge + vertical line), color-coded shift chips matching status tokens (`scheduled`, `preparing`, `live`, `paused`, `completed`, `understaffed`, `cancelled`), and grouping toggle (`Thương hiệu | Nhân sự | Studio | Nền tảng`).
6. **V40 Recharts Visualizations (`V40ChartCard`):**
   - Crisp white `rounded-[9px] border border-[#e2e8f0]` container with title + subtitle, top-right chart controls (`Bảng` toggle / metric selector / expand), Recharts `ResponsiveContainer`, custom tooltip showing exact VND/%, explicit `missing / unsynced` state messaging (NEVER showing `0` when telemetry is absent!).

---

## 5. Responsive Breakpoints

- **`1440px` (Desktop):** Persistent `224px` (or `64px` collapsed) `#102a43` rail + multi-column KPIs (`4–6` cols) + side-by-side split/drawer workspaces + full tables/timelines.
- **`768px` (Tablet):** Collapsible drawer or compact rail, `2–3` column KPIs, horizontal scrollable tabs/toolbars without clipping, `0px` horizontal document overflow (`scrollWidth <= innerWidth`).
- **`390px` (Mobile):** Top bar (`49px`) + mobile drawer + fixed BottomNav (`Tổng quan`, `Lịch`, `Ca trực`, `Thông báo`/`Trực tiếp`, `Thêm`), card-based mobile stacked rows replacing wide tables, `min-h-[44px]` touch targets preserved, `0px` horizontal document overflow.
