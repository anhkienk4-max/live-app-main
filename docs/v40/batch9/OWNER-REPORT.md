# BÁO CÁO NGHIỆM THU BATCH 9 — ADA OPS ENTERPRISE V40 (STAGE 9.8)

- **Repository**: `anhkienk4-max/live-app-main`
- **Branch**: `feat/v40-full-react-frontend` (PR `#214` — **CHƯA MERGE**)
- **Application Source SHA đã kiểm định**: `aeeac25451098a41c70eb1221531adf61afc8ece`
- **HTML Chuẩn (`ADA_OPS_Enterprise_V40.html`) SHA-256**: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`
- **Next.js Build ID**: `LPJEfkVo8dOaIQM3ITvCF`
- **Owner Acceptance**: **`PENDING`**

---

## 1. Tóm tắt kiến trúc đã tái cấu trúc (Batch 9.0 -> 9.8)

1. **Shell & DOM chuẩn 1:1 ngoài vào trong (`MOD-00`)**:
   - `app/(dashboard)/layout.tsx`: bỏ wrapper thừa khi `v40DemoPreview === true` (giữ nguyên non-demo/Production).
   - `components/v40/shell/V40AppShell.tsx` & `V40Primitives.tsx`: bổ sung `V40MainFrame`, chuẩn hóa `EXACT_MAIN_FRAME_SCREENS` cho **đủ 30/30 module**, đưa `<dialog id="dialog">` và `<div className="toast" id="toast">` về đúng sibling trực tiếp dưới `<body>`.
   - `V40Sidebar.tsx` & `V40MobileNav.tsx`: chuẩn hóa `.rail-caption`, chuyển `#mobileNav` sang `<button>`, đồng bộ nav `/` và badge theo HTML gốc.
2. **CSS Cascade, Responsive Breakpoint & Primitives (`9.3 -> 9.6`)**:
   - Khôi phục breakpoint mobile `@media (max-width: 760px)` trong `v40-p01-foundation.css` để bảo toàn layout desktop/tablet ở `768px`.
   - Xử lý triệt để lỗi touch target 44px trong `app/globals.css` bằng selector `html:not([data-v40-demo="1"]) body:not(.ada-v40-body)`, đưa toàn bộ mobile header/nav `390px` về đúng kích thước HTML (`mobileNav` `54px`, `.mobile-menu` `36x36`).
   - Thay toàn bộ `className="segmented"` bằng `className="group"` và dựng lại `V40XCard`, KPI sparklines, 24h timeline, bảng và bảng lọc chuẩn HTML V40.
3. **Di trú đầy đủ 30/30 màn hình lên `V40MainFrame`**:
   - **Stage 9.5–9.6**: `01-dashboard`, `02-profile`, `04-calendar`, `09-staffing`, `10-resources`, `15-analytics`.
   - **Stage 9.7A**: `03-notifications`, `05-shifts`, `06-open`, `07-mine`, `08-registration`, `11-swaps`, `12-live`, `13-attendance`, `14-reports` (xử lý `08-registration-390` overflow `75px -> 0px`).
   - **Stage 9.7B**: `16-storage`, `17-brand-catalog`, `18-workforce`, `19-data-quality`, `20-staff`, `21-payroll`, `22-my-payslip`.
   - **Stage 9.7C**: `23-admin`, `24-brands`, `25-platforms`, `26-campaigns`, `27-audit`, `28-rules`, `29-maintenance`, `30-settings`.

---

## 2. Kết quả kiểm thử trên Source `aeeac254` (Build `LPJEfkVo8dOaIQM3ITvCF`)

- **ESLint (`--max-warnings=0`)**: **PASS** (`0` errors, `0` warnings).
- **TypeScript (`tsc --noEmit --incremental false`)**: **PASS**.
- **Node CI Regression (13 files, gồm `batch9-parity-engine.test.ts` + 12 suite CI)**: **73/73 PASS**, `0` FAIL.
- **Next.js Credential-Free Demo Build (`CI=true`)**: **56/56 routes PASS** (`[ENV GUARD] local: credential_free_build`).
- **Non-Demo Auth Isolation (`:3143`)**: `HTTP/1.1 307 Temporary Redirect` -> `/login?reason=auth_unavailable&next=%2F` (**PASS**).
- **Playwright (4 specs / 34 routes + `MOD-00` checks)**: **PASS** (`allPassed: true`, `Admin=30`, `Leader=29`, `Member=26`, `VI/EN toggle`, `Density small/large/normal`, Command Palette, Create Shift modal, `0` page errors).

---

## 3. Tổng hợp Parity Matrix 90 kịch bản (`30 modules × 1440 / 768 / 390`)

- **Zero Horizontal Overflow phía React**: **`90/90` (`reactOverflowPx = 0`)**.
- **Zero Console / Runtime Page Errors**: **`90/90`**.
- **Zero Computed Style Diff (`styleDiffCount = 0`)**: **`31/90` kịch bản**, gồm:
  - `04-calendar-768` (`9.3554%`)
  - `10-resources` (`1440/768/390`)
  - `18-workforce` (`1440/768/390`)
  - `20-staff` (`1440/768/390`)
  - `21-payroll` (`1440/768/390`)
  - `22-my-payslip` (`1440/768/390`)
  - `24-brands` (`1440/768/390`)
  - `25-platforms` (`1440/768/390`)
  - `26-campaigns` (`1440/768/390`)
  - `27-audit` (`1440/768/390`)
  - `28-rules` (`1440/768/390`)
- **Pixel Diff thấp nhất đạt gần sát HTML gốc**:
  - `02-profile-1440`: `2.4106%` | `02-profile-768`: `3.7941%`
  - `01-dashboard-768`: `4.0085%` | `01-dashboard-1440`: `9.309%`
  - `04-calendar-768`: `9.3554%` | `04-calendar-1440`: `11.6407%`
- **Pixel Diff trung bình 90 kịch bản**: `42.16%`.

### Ghi nhận minh bạch các sai khác còn tồn tại (Không che giấu)

1. **`UNSTABLE_BASELINE` phía HTML prototype (`13/90` kịch bản)**: `16-storage-*`, `24-brands-*`, `25-platforms-1440/768`, `26-campaigns-*`, `29-maintenance-1440/390` có dao động render động giữa 2 lần chụp liên tiếp của chính file HTML nguồn.
2. **Overflow phía HTML prototype (`2/90` kịch bản)**: `06-open-390` (`66px`) và `13-attendance-390` (`54px`) tràn ngang ở HTML prototype khi viewport = `390px`, trong khi bản React đã kiểm soát `0px`.
3. **Sai khác dữ liệu seed & DOM sâu (`domDiffCount = 5`)**: Nhiều màn vẫn còn chênh lệch nội dung seed/biểu đồ hoặc phân nhánh bảng/panel bên trong so với HTML tĩnh, dẫn đến `averageDiffPct = 42.16%` dù layout shell, typography, màu sắc, bảng tab và responsive `0px` overflow đã đồng bộ.

---

## 4. Phạm vi bàn giao & Bước tiếp theo

- **Không merge PR `#214`**, **không deploy Production**, **không chạm backend/Codex branch**.
- Trạng thái nghiệm thu: **`Owner Acceptance: PENDING`** — chờ Owner kiểm tra Preview (`livestream-ops-demo`) và đối chiếu trực tiếp với `visual-report.html`.
