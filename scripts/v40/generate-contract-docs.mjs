import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const INV_DIR = path.join(ROOT, 'docs', 'v40', 'inventories')
const DOC_DIR = path.join(ROOT, 'docs', 'v40-frontend')

fs.mkdirSync(DOC_DIR, { recursive: true })

const screenInv = JSON.parse(fs.readFileSync(path.join(INV_DIR, 'screen-inventory.json'), 'utf8'))
const compInv = JSON.parse(fs.readFileSync(path.join(INV_DIR, 'component-inventory.json'), 'utf8'))
const cssInv = JSON.parse(fs.readFileSync(path.join(INV_DIR, 'css-inventory.json'), 'utf8'))
const actionInv = JSON.parse(fs.readFileSync(path.join(INV_DIR, 'action-inventory.json'), 'utf8'))
const stateInv = JSON.parse(fs.readFileSync(path.join(INV_DIR, 'state-inventory.json'), 'utf8'))
const demoInv = JSON.parse(fs.readFileSync(path.join(INV_DIR, 'demo-data-inventory.json'), 'utf8'))
const matrixInv = JSON.parse(fs.readFileSync(path.join(INV_DIR, 'interaction-parity-matrix.json'), 'utf8'))

const MODULES = [
  { id: 'V40-MOD-00', route: '/ (App Shell)', module: 'App Shell & Navigation', group: 'Core', ui: 'IN_PROGRESS', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-01', route: '/', module: '01. Tổng quan', group: 'Nhóm A', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-02', route: '/profile', module: '02. Hồ sơ cá nhân', group: 'Nhóm A', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-03', route: '/notifications', module: '03. Thông báo', group: 'Nhóm A', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-04', route: '/calendar', module: '04. Lịch', group: 'Nhóm B1', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-05', route: '/shifts', module: '05. Ca trực', group: 'Nhóm B1', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-06', route: '/calendar?tab=open', module: '06. Ca đang mở', group: 'Nhóm B1', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-07', route: '/calendar?tab=mine', module: '07. Lịch trình của tôi', group: 'Nhóm B1', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-08', route: '/staffing?tab=registration', module: '08. Đăng ký ca', group: 'Nhóm B1', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-09', route: '/staffing', module: '09. Điều phối ca', group: 'Nhóm B2', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-10', route: '/resources', module: '10. Điều phối Studio', group: 'Nhóm B2', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-11', route: '/swaps', module: '11. Đổi ca', group: 'Nhóm B2', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-12', route: '/live', module: '12. Trực tiếp', group: 'Nhóm B2', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-13', route: '/calendar?tab=attendance', module: '13. Chấm công', group: 'Nhóm B2', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-14', route: '/reports', module: '14. Báo cáo', group: 'Nhóm C', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-15', route: '/analytics', module: '15. Phân tích', group: 'Nhóm C', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-16', route: '/storage', module: '16. Kho file', group: 'Nhóm C', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-17', route: '/brand-catalog', module: '17. Danh mục sản phẩm', group: 'Nhóm C', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-18', route: '/workforce', module: '18. Hiệu suất nhân sự', group: 'Nhóm C', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-19', route: '/data-quality', module: '19. Chất lượng dữ liệu', group: 'Nhóm C', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-20', route: '/staff', module: '20. Danh bạ nhân sự', group: 'Nhóm D', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-21', route: '/payroll', module: '21. Bảng lương', group: 'Nhóm D', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-22', route: '/my-payslip', module: '22. Phiếu lương cá nhân', group: 'Nhóm D', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-23', route: '/admin', module: '23. Không gian quản trị', group: 'Nhóm E', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-24', route: '/brands', module: '24. Thương hiệu', group: 'Nhóm E', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-25', route: '/platforms', module: '25. Nền tảng', group: 'Nhóm E', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-26', route: '/campaigns', module: '26. Chiến dịch', group: 'Nhóm E', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-27', route: '/audit', module: '27. Lịch sử kiểm toán', group: 'Nhóm E', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-28', route: '/rules', module: '28. Quy tắc vận hành', group: 'Nhóm E', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-29', route: '/maintenance', module: '29. Bảo trì hệ thống', group: 'Nhóm E', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
  { id: 'V40-MOD-30', route: '/settings', module: '30. Cài đặt', group: 'Nhóm E', ui: 'PENDING', contract: 'PROVISIONAL', tests: 'NOT_RUN' },
]

// 00-FRONTEND-STATUS.md
const doc00 = `# 00 — FRONTEND STATUS (ADA OPS ENTERPRISE V40)

- **Branch**: \`feat/v40-full-react-frontend\` (base \`integration/ui-v40-preview\` @ \`300c4870c159e6f6647a13341bce02532db73735\`)
- **HTML Baseline**: \`ADA_OPS_Enterprise_V40.html\` (SHA-256: \`${cssInv.meta.htmlSha256}\`)
- **Codex Backend Branch Checked**: \`origin/codex/v40-backend-preparation\` → \`NOT_PUBLISHED_YET\` (2026-12-25)
- **Contract Status**: Toàn bộ 31 contract IDs khởi tạo trạng thái \`PROVISIONAL\` từ HTML V40, sẵn sàng để Codex đối chiếu.

## Số liệu kiểm kê thực tế (Phase 0 Automated Inventory)

| Chỉ số | Giá trị đo được |
| --- | --- |
| Tổng số màn hình Sidebar HTML đã crawl | ${screenInv.screens.filter(s => s.clicked).length} / ${screenInv.screens.length} |
| Tổng số mục Sidebar HTML (Admin) | ${screenInv.meta.sidebarItemCount} |
| Tổng số hàm JS unique trong HTML V40 | ${compInv.meta.uniqueEffectiveFunctions} (${compInv.meta.redefinedFunctions.length} hàm được định nghĩa lại) |
| Tổng số khối CSS / Biến CSS / Selector | ${cssInv.meta.styleBlockCount} blocks · ${cssInv.meta.cssVariableCount} vars · ${cssInv.meta.uniqueSelectorCount} selectors · ${cssInv.meta.mediaQueryCount} @media |
| Tổng số static \`data-action\` / \`data-z\` triggers | ${actionInv.meta.staticActionTriggerCount} |
| Tổng số global DOM event listeners | ${actionInv.meta.globalEventListenerCount} |
| Tổng số dòng tương tác crawl được ban đầu | ${matrixInv.meta.totalCrawledInteractions} |
| Số action đã chuyển sang React V40 Store | 0 (Batch 0 hoàn tất; bắt đầu Batch 1) |
| Số contract đã tạo (\`lib/v40-frontend/contracts/\`) | ${MODULES.length} |
| Số contract đã đối chiếu Codex | 0 (\`codex/v40-backend-preparation\` chưa publish) |
| Số contract còn \`PROVISIONAL\` | ${MODULES.length} |
| Số \`CONTRACT_MISMATCH\` / \`BACKEND_GAP\` | 0 / 0 (chờ đối chiếu Codex) |

## Bảng tiến độ từng nhóm chức năng

| Module | UI 1:1 | Actions | Demo Data | Contract | Codex Alignment | Tests | Owner Acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- |
${MODULES.map(m => `| ${m.module} (\`${m.route}\`) | ${m.ui} | 0% | SEED_INVENTORIED | ${m.contract} (\`${m.id}\`) | NOT_CHECKED (branch absent) | ${m.tests} | PENDING |`).join('\n')}
`
fs.writeFileSync(path.join(DOC_DIR, '00-FRONTEND-STATUS.md'), doc00)

// 01-screen-inventory.md
const doc01 = `# 01 — SCREEN INVENTORY (HTML V40 CRAWL)

Nguồn: \`docs/v40/inventories/screen-inventory.json\` (SHA-256 HTML: \`${cssInv.meta.htmlSha256}\`).

| # | Screen ID | Nhãn Menu | Route React | Heading HTML Thực tế | Sidebar Selector | Crawled | Buttons | Tables | Charts | Tabs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${screenInv.screens
  .map(
    (s, i) =>
      `| ${i + 1} | \`${s.id}\` | ${s.screen} | \`${s.route}\` | ${(s.heading || '—').replace(/\|/g, '/')} | \`${s.htmlLocation}\` | ${s.clicked ? 'YES' : 'NO'} | ${s.buttonCount} | ${s.tableCount} | ${s.chartCount} | ${s.tabs?.length || 0} |`,
  )
  .join('\n')}

## Các tab trong màn Lịch (\`/calendar\`)
${screenInv.calendarTabs.map(t => `- \`tab=${t.tab}\`: ${t.buttonCount} action buttons trong vùng nội dung`).join('\n')}
`
fs.writeFileSync(path.join(DOC_DIR, '01-screen-inventory.md'), doc01)

// 02-data-requirements.md
const doc02 = `# 02 — FRONTEND DATA REQUIREMENTS (V40 CONTRACTS)

Source TypeScript Contracts:
- [common.ts](file:///mnt/c/Users/KienNguyen/../../home/anhkienk4/v40-full-react-frontend/lib/v40-frontend/contracts/common.ts)
- [domain.ts](file:///mnt/c/Users/KienNguyen/../../home/anhkienk4/v40-full-react-frontend/lib/v40-frontend/contracts/domain.ts)
- [dataSource.ts](file:///mnt/c/Users/KienNguyen/../../home/anhkienk4/v40-full-react-frontend/lib/v40-frontend/contracts/dataSource.ts)

Mọi component trình bày trong \`components/v40/\` CHỈ sử dụng \`V40DataSource\` và các model trong \`lib/v40-frontend/contracts/\`, **không dùng \`any\`, không gọi Supabase/API/SDK trực tiếp, không đọc database row thô**.

## Yêu cầu dữ liệu cốt lõi theo từng Entity

1. **\`V40SessionAccount\` & \`V40Capabilities\`**:
   - \`role\`: \`'Admin' | 'Leader' | 'Member'\`
   - \`scopedBrands\`: \`string[]\` (Leader lọc theo danh sách brand quản lý; Admin = toàn bộ; Member = ca mở + ca của tôi)
   - \`capabilities\`: \`canView\`, \`canCreate\`, \`canEdit\`, \`canDelete\`, \`canApprove\`, \`canReject\`, \`canAssign\`, \`canImport\`, \`canExport\`, \`canDownload\`, \`canManage\`.
2. **\`V40Shift\` & \`V40ShiftSegment\`**:
   - \`DEMO_DAY = '2026-12-19'\`, \`AS_OF = 924\` (15:24 ICT), múi giờ \`Asia/Ho_Chi_Minh\`.
   - Hỗ trợ đầy đủ ca qua đêm (\`endMinute > 1440\`), \`segments[]\` độc lập định biên (\`host\`, \`assist\`, \`tech\`) và phân công thực tế theo khung giờ.
   - Hỗ trợ bộ lọc \`V40ShiftQueryFilters\` (date range, time range, multi-brand/platform/status/studio/campaign, role, staff, coverage, registration, source, agency, batchId, search).
   - Mutation \`updateShift\` hỗ trợ \`expectedVersion\` (chống ghi đè đồng thời / stale data).
3. **\`V40ShiftRegistration\`**: Trạng thái \`pending | approved | rejected | cancelled\`, liên kết \`shiftId\` + \`segmentId | null\`.
4. **\`V40StudioRoom\` & \`V40StudioBooking\`**: Quản lý phòng thu, thiết bị, booking theo ngày/khung giờ và version lock.
5. **\`V40SwapRequest\`**: Hỗ trợ cả 2 luồng \`pass\` (nhường ca) và \`swap\` (đổi ca 2 chiều) với trạng thái \`pending_target | accepted_target | rejected_target | pending_approval | approved | rejected_manager | withdrawn | expired\`.
6. **\`V40AttendanceRecord\`**: Tách bạch \`checkInMinute\`/\`checkOutMinute\`, \`status\`, \`isOutsideWindow\`, và trạng thái ảnh \`photoState\` (\`none | pending | verified | correction_requested\`).
7. **\`V40LiveSessionEvent\`**: Ghi nhận chuyển trạng thái live, sự cố, ghi chú trong phiên live theo phút ICT.
8. **\`V40EndOfShiftReport\`**: GMV, orders, views, tiến độ chỉ số bắt buộc, \`ocrPendingCount\`, \`hasDashboardProof\`, \`excelExportState\`, \`issues[]\`, \`revision\`.
9. **\`V40NotificationItem\` & \`V40TaskItem\`**: Đồng bộ unread badge trên Topbar + đánh dấu đã đọc + chuyển đổi trạng thái hoàn tất công việc.
10. **\`V40StorageFile\`**, **\`V40ProductSku\`**, **\`V40WorkforceIncident\`**, **\`V40DataQualityCheck\`**, **\`V40PayrollPeriod\` & \`V40PayrollLine\`**, **\`V40Brand\` / \`V40Platform\` / \`V40Campaign\` / \`V40StaffMember\`**, **\`V40AuditLogEntry\`**, **\`V40OperationalRule\`**, **\`V40MaintenanceItem\`**, **\`V40ImportBatch\`**, **\`V40AppSettings\`**.
`
fs.writeFileSync(path.join(DOC_DIR, '02-data-requirements.md'), doc02)

// 03-action-contracts.md
const doc03 = `# 03 — ACTION CONTRACTS (19-COLUMN SCHEMA)

Phiên bản: \`1.0.0-provisional\` | Tổng số static triggers trong HTML: **${actionInv.meta.staticActionTriggerCount}** | Tổng dòng tương tác đã crawl: **${matrixInv.meta.totalCrawledInteractions}**.

## Phân loại 15 Action Kind chuẩn
\`UI_ONLY\`, \`READ\`, \`CREATE\`, \`UPDATE\`, \`DELETE\`, \`APPROVE\`, \`REJECT\`, \`ASSIGN\`, \`IMPORT\`, \`EXPORT\`, \`UPLOAD\`, \`DOWNLOAD\`, \`NAVIGATION\`, \`BULK_ACTION\`, \`EXTERNAL_INTEGRATION\`.

## Core Shell & Calendar/Shift Action Contracts (Mẫu chuẩn cho Codex)

| Action ID | Module | Screen | Tab | Button / Control | HTML Handler | Trigger | Preconditions | Input | Validation | Expected Result | UI Before | UI After | Data Changes | Permission | Error Handling | Backend Requirement | Demo Implementation | Test Case |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| \`SHELL-NAV-ROLE\` | Shell | All | Header | Đổi vai trò Demo | \`data-action="quick-account"\` -> switch role | Click | Môi trường demo | \`Admin/Leader/Member\` | Vai trò hợp lệ | Đổi ngữ cảnh toàn app | Đang ở role A | Shell + Sidebar + Dữ liệu render theo role B | \`session.role\` | Demo switch | Toast lỗi nếu invalid | N/A (Demo only; Production dùng Supabase Auth session) | \`dataSource.switchRole()\` | \`E2E-SHELL-01\` |
| \`SHELL-LANG\` | Shell | All | Header | \`VI / EN\` | \`[data-lang36]\` / \`pickLanguage36\` | Click | Luôn bật | \`'vi' \| 'en'\` | \`vi\|en\` | Chuyển ngôn ngữ tức thì | Ngôn ngữ cũ | Toàn UI + Toast + Header đổi ngôn ngữ | \`settings.language\` | Public | Fallback \`vi\` | Lưu preference người dùng (optional) | \`dataSource.setUiPreferences()\` | \`E2E-SHELL-02\` |
| \`SHELL-SEARCH\` | Shell | All | Header | Tìm kiếm toàn app / \`Ctrl+K\` | \`data-action="global-search"\` | Click / Keydown | Đã đăng nhập | \`searchQuery\` | Min 0 chars | Mở Command Palette lọc ca/NS/brand/route | Đóng popup | Hiện kết quả theo scope role | None (\`READ\`) | \`canView\` | Empty state khi 0 kết quả | Endpoint search tổng hợp hoặc client index | \`useV40DataSource\` search | \`E2E-SHELL-03\` |
| \`CAL-CREATE-SHIFT\` | Calendar | \`04-calendar\` | \`calendar\` | \`+ Ca mới\` | \`makeShift\` / create form submit | Click + Submit | \`capabilities.canCreate\` | \`V40CreateShiftInput\` | \`date\`, \`start!=end\`, \`brand\`, \`platform\`, \`req>=0\` | Thêm ca mới, đóng modal | Lịch hiện tại | Ca mới xuất hiện trên Lịch + Ca trực | Insert \`V40Shift\` (\`CREATE\`) | \`canCreate\` | Giữ form + báo lỗi inline | \`POST /api/shifts\` / \`create_shift\` RPC | \`dataSource.createShift()\` | \`E2E-CAL-01\` |
| \`CAL-BULK-REG-LOCK\` | Calendar | \`04-calendar\` | \`calendar\` | \`Mở / khóa đăng ký\` | \`batch\` lock/open | Click + Confirm | \`selectedIds.length > 0 && canManage\` | \`shiftIds[], open\` | Chỉ áp dụng ca \`planned\` | Cập nhật trạng thái mở/khóa đăng ký | \`selectedIds\` đã tick | Badge/trạng thái đăng ký đổi | Update \`V40Shift[]\` (\`BULK_ACTION\`) | \`canManage\` | Báo lỗi từng ca fail | Bulk registration lock RPC (hiện thiếu batch RPC) | \`dataSource.toggleRegistrationLock()\` | \`E2E-CAL-02\` |
| \`CAL-BULK-DELETE\` | Calendar | \`04-calendar\` | \`calendar\` | \`Xóa nhiều ca\` | \`batch\` delete | Click + Reason + Confirm | \`selectedIds.length > 0 && canDelete\` | \`shiftIds[], reason\` | Có lý do xóa | Xóa/archive ca khỏi danh sách | N ca được chọn | Các ca biến mất + toast kết quả | Archive \`V40Shift[]\` (\`DELETE\`) | \`canDelete\` | Giữ modal + hiện partial fail | \`bulkRemove\` RPC | \`dataSource.deleteShifts()\` | \`E2E-CAL-03\` |
| \`CAL-IMPORT-COMMIT\` | Calendar | \`04-calendar\` | \`import\` | Xác nhận import bước 3 | \`import\` wizard step 1→2→3 | Upload + Review + Click | \`canImport && validRows > 0\` | \`rows[], source, sourceName\` | Parse Excel/Sheets + kiểm tra cột bắt buộc | Tạo ca từ dòng hợp lệ + lưu batch history | Bước 2 review | Chuyển Bước 3 Kết quả + cập nhật Lịch & History | Insert \`V40Shift[]\` + \`V40ImportBatch\` (\`IMPORT\`) | \`canImport\` | Báo rõ dòng lỗi/cảnh báo | \`import_schedule\` batch RPC | \`dataSource.commitImportRows()\` | \`E2E-CAL-04\` |
| \`REG-APPLY\` | Registration | \`06-open\` | \`open\` | \`Đăng ký\` vai trò | \`pick\` slot | Click | \`canView && shift.registrationOpen\` | \`shiftId, segmentId?, role\` | Đủ điều kiện vai trò & không trùng giờ | Tạo đơn đăng ký \`pending\` | Nút Đăng ký enable | Đổi sang trạng thái Đã đăng ký / Chờ duyệt | Insert \`V40ShiftRegistration\` (\`CREATE\`) | Authenticated | Báo lỗi xung đột giờ / khóa | \`register_for_shift\` RPC | \`dataSource.registerForShift()\` | \`E2E-REG-01\` |
| \`STAFF-APPROVE\` | Staffing | \`09-staffing\` | Queue | \`Duyệt\` / \`Từ chối\` | \`approve\` / \`reject\` | Click | \`canApprove && status==='pending'\` | \`registrationId, decision, note?\` | Check capacity + active status | Cập nhật đơn + phân bổ vào ca | Đơn \`pending\` | Ca cập nhật định biên thiếu/đủ | Update \`Registration\` + \`Shift\` (\`APPROVE\`/\`REJECT\`) | \`canApprove\` | Giữ trạng thái + báo conflict | \`approve_shift_registration\` RPC | \`dataSource.reviewRegistration()\` | \`E2E-STF-01\` |
| \`STUDIO-BOOKING\` | Studio | \`10-resources\` | Timeline | Kéo thả / lưu đặt phòng | \`st40-drag\` / \`st40-drop\` / form submit | Drop / Click | \`canManage\` | \`V40StudioBooking\` + \`expectedVersion\` | Không trùng phòng/khung giờ | Lưu lịch phòng Studio | Phòng trống | Hiện block đặt phòng trên timeline | Upsert \`V40StudioBooking\` (\`CREATE\`/\`UPDATE\`) | \`canManage\` | Reject overlap + giữ form | \`studio_upsert_booking\` RPC | \`dataSource.upsertStudioBooking()\` | \`E2E-STU-01\` |
| \`SWAP-TRANSITION\` | Swaps | \`11-swaps\` | All | Gửi / Chấp nhận / Từ chối / Rút / Duyệt | \`swap15\` / \`approve15\` | Click + Submit | Theo từng trạng thái & actor | \`swapId, action, note?\` | Chuyển trạng thái hợp lệ + không trùng lịch | Cập nhật đơn + phân công ca khi approved | Đơn ở trạng thái hiện tại | Chuyển trạng thái tiếp theo + thông báo | Update \`V40SwapRequest\` + \`V40Shift\` | Owner / Leader / Admin | Rollback state + báo lỗi | Swap lifecycle API/RPC | \`dataSource.transitionSwapRequest()\` | \`E2E-SWP-01\` |
| \`ATT-CHECKIN-OUT\` | Attendance | \`13-attendance\` | \`attendance\` | Check-in / Check-out / Upload ảnh | \`clock\` / \`photo\` | Click / Upload | Đúng ca được phân công hoặc quản lý | \`shiftId, action, minute?, photoUrl?\` | Độc lập trạng thái sự kiện & trạng thái ảnh | Cập nhật chấm công & minh chứng | Chưa check-in | Hiển thị giờ check-in/out + trạng thái ảnh riêng | Upsert \`V40AttendanceRecord\` (\`UPDATE\`/\`UPLOAD\`) | Assigned / Admin | Không sửa nhầm event kind | \`self-attendance-photo\` API | \`dataSource.recordAttendanceAction()\` | \`E2E-ATT-01\` |
| \`RPT-SUBMIT-EXPORT\` | Reports | \`14-reports\` | Overview/Queue | Lưu / Gửi báo cáo / Xuất Excel | \`r29\` handlers | Submit / Click | \`canEdit\` / \`canExport\` | \`shiftId, metrics\` | Đủ chỉ số bắt buộc khi gửi | Lưu/cập nhật revision + export file | Bản nháp / thiếu số liệu | Cập nhật KPI + Queue + Excel state | Update \`V40EndOfShiftReport\` (\`UPDATE\`/\`EXPORT\`) | \`canEdit\` / \`canExport\` | Giữ dữ liệu form khi lỗi | \`/api/reports/export\` & report API | \`dataSource.saveReportDraft()\` | \`E2E-RPT-01\` |

> Đầy đủ **${matrixInv.meta.totalCrawledInteractions}** action từng nút chi tiết trên toàn 30 màn hình được lưu máy đọc tại \`docs/v40/inventories/action-inventory.json\` và \`docs/v40/inventories/interaction-parity-matrix.json\` và sẽ được cập nhật trạng thái kiểm thử \`PASS/FAIL\` theo từng Batch.
`
fs.writeFileSync(path.join(DOC_DIR, '03-action-contracts.md'), doc03)

// 04-view-models.md
const doc04 = `# 04 — VIEW MODELS & ARCHITECTURE BOUNDARY

## Kiến trúc 5 lớp chuẩn V40
\`\`\`
1. Presentation Layer     (components/v40/** + app/styles/v40/v40-html-exact.css)
         │  Chỉ nhận View Models + Callbacks + Capabilities (0 SQL, 0 Supabase, 0 fetch trực tiếp)
         ▼
2. UI State / Controller  (hooks React quản lý filter, search, tab, view mode, modal stack, pending/retry)
         │  Chống bấm đúp (in-flight lock), giữ nguyên form input khi error
         ▼
3. Typed Data Interface   (lib/v40-frontend/contracts/dataSource.ts -> V40DataSource)
         │  Strict TypeScript (zero any), async V40AsyncResult<T>
         ▼
4. Mappers & Adapters     (lib/v40-frontend/demo-adapters/  <-- Codex thay bằng real-adapters/)
         │
         ▼
5. Data Source            (Demo Store cố định từ HTML V40   |   Real API / RPC / Supabase ở Phase 2)
\`\`\`

## Danh sách Contract Module (\`PROVISIONAL\` v1.0.0)
- \`V40-MOD-00\`.. \`V40-MOD-30\` định nghĩa đầy đủ trong \`lib/v40-frontend/contracts/domain.ts\` & \`dataSource.ts\`.
- Tất cả timestamp/lịch sử sử dụng ISO string và phút ICT (\`Asia/Ho_Chi_Minh\`), tách biệt hoàn toàn với cấu trúc bảng Postgres nội bộ.
`
fs.writeFileSync(path.join(DOC_DIR, '04-view-models.md'), doc04)

// 05-demo-adapter-guide.md
const doc05 = `# 05 — DEMO ADAPTER GUIDE

## Mục tiêu
Demo Adapter tái hiện **chính xác 100% tập dữ liệu mẫu và tương tác trong phiên** của \`ADA_OPS_Enterprise_V40.html\`:
- Mốc thời gian chuẩn: \`DEMO_DAY = '2026-12-19'\`, \`AS_OF = 15:24 ICT\` (\`924\` phút).
- Thương hiệu & Nền tảng chuẩn: 8 brands (\`Female AI\`, \`Male AI\`, \`ASM AI\`, \`KAO\`, \`ADA\`, \`Mars\`, \`Pepsico\`, \`Curel\`) × 2 platforms (\`Shopee Live\`, \`TikTok Shop\`), đầy đủ ~215+ ca mẫu sinh từ \`layouts\` (\`offset = -11..+12\`) + các ca đặc biệt (\`groupedSingleton\`, \`registrationExample\`, \`cohostExample\`).
- Quan hệ thống nhất toàn hệ thống qua một \`V40DemoStore\` duy nhất (tạo/sửa/duyệt/đổi ca/chấm công/báo cáo/đọc thông báo phản ánh đồng bộ trên mọi màn hình).
- Lưu phiên demo vào \`localStorage\` (\`ada_v40_demo_v1\`) và hỗ trợ nút **Đặt lại dữ liệu mẫu (\`resetDemo()\`)**.
- **An toàn môi trường**: Khi \`NEXT_PUBLIC_V40_DEMO_PREVIEW=true\` (chỉ chạy local hoặc Vercel Preview \`livestream-ops-demo\`, bị cấm khi \`VERCEL_ENV === 'production'\`), không phát sinh bất kỳ request nào tới Supabase Staging/Production, Google Drive, OneDrive hoặc email thật.
`
fs.writeFileSync(path.join(DOC_DIR, '05-demo-adapter-guide.md'), doc05)

// 06-backend-gap-report.md
const doc06 = `# 06 — BACKEND GAP REPORT (PROVISIONAL PRE-CODEX AUDIT)

Ghi nhận các điểm cần Codex thiết kế/bổ sung API hoặc RPC ở Giai đoạn 2 dựa trên đối chiếu HTML V40 với backend hiện có:

1. **\`GAP-01\` Tạo ca lặp (\`V40RepeatShiftDialog\`)**: HTML V40 tạo hàng loạt theo lịch lặp (\`daily/weekly/monthly\`) có kiểm tra trùng. Backend hiện mới có \`create_shift\` đơn lẻ; cần RPC batch hoặc rule engine hỗ trợ tạo nguyên tử (atomic) tối đa 60 ca.
2. **\`GAP-02\` Mở / Khóa đăng ký hàng loạt (\`V40BulkRegistrationDialog\`)**: Hiện backend mới có \`lock\` / \`reopen\` từng ca; cần batch endpoint/RPC trả kết quả từng ca.
3. **\`GAP-03\` Lọc ca thiếu nhân sự cấp server (\`coverage=missing\`) & bộ lọc nâng cao đa chiều**: Cần đảm bảo API \`/api/operations/collection\` hỗ trợ lọc server-side đầy đủ khi phân trang lớn thay vì lọc hậu xử lý.
4. **\`GAP-04\` Chức năng "Lưu bộ lọc cá nhân / nhóm"\` & \`Preset báo cáo\`**: HTML V40 cho phép lưu mặc định và chia sẻ bộ lọc nhóm; cần bảng/endpoint lưu user filter presets nếu triển khai thật.
5. **\`GAP-05\` Trực tiếp (\`Live\`) Rotator / Fullscreen check log & Sự cố phiên live**: Cần chuẩn hóa endpoint ghi event sự cố real-time tách khỏi bảng \`shifts\`.
6. **\`GAP-06\` Hồ sơ (\`Profile\`) tab Tùy chọn & Năng lực**: Kiểm tra parity mutation cho avatar, tùy chọn mật độ/ngôn ngữ và chế độ thông báo theo tài khoản.
`
fs.writeFileSync(path.join(DOC_DIR, '06-backend-gap-report.md'), doc06)

// 07-contract-compatibility.md
const doc07 = `# 07 — CONTRACT COMPATIBILITY MATRIX (ANTY ↔ CODEX)

- **Lần đối chiếu gần nhất**: \`2026-12-25T07:20:00Z\`
- **Branch backend Codex kiểm tra (read-only)**: \`origin/codex/v40-backend-preparation\` → **\`NOT_PUBLISHED_YET\`**
- **Tài liệu Codex cần đối chiếu khi có**:
  - \`docs/v40-backend/04-api-contracts.md\`
  - \`docs/v40-backend/05-data-mapping.md\`
  - \`docs/v40-backend/06-frontend-integration-guide.md\`

| Contract ID | Module | Version | Frontend SHA | Backend SHA | Status | Ghi chú tương thích |
| --- | --- | --- | --- | --- | --- | --- |
${MODULES.map(m => `| \`${m.id}\` | ${m.module} | \`1.0.0-provisional\` | \`feat/v40-full-react-frontend\` | \`pending\` | \`PROVISIONAL\` | Chờ \`codex/v40-backend-preparation\` publish |`).join('\n')}
`
fs.writeFileSync(path.join(DOC_DIR, '07-contract-compatibility.md'), doc07)

// 08-integration-handoff.md
const doc08 = `# 08 — BACKEND INTEGRATION HANDOFF OVERVIEW (CHO CODEX GIAI ĐOẠN 2)

> Tài liệu này được duy trì xuyên suốt từ Checkpoint 1 để Codex theo dõi trực tiếp cấu trúc frontend V40 và chuẩn bị \`RealAdapter\`.

## Cách Codex tích hợp Real Adapter ở Giai đoạn 2 (không sửa JSX/CSS)
1. Cài đặt class/factory implement interface \`V40DataSource\` tại \`lib/v40-frontend/contracts/dataSource.ts\`.
2. Ánh xạ DTO backend sang View Models trong \`lib/v40-frontend/mappers/\` (tuân thủ nguyên tắc: chỉ sửa mapper/adapter trước, không tự đổi giao diện V40 đã duyệt).
3. Chạy lại bộ Contract Compatibility Test \`runV40DataSourceContractSuite(createRealAdapter)\` trong \`tests/v40-frontend/\` để xác nhận 100% tương thích trước khi bật \`RealAdapter\` tại \`V40DataSourceProvider\`.
4. Kiểm tra \`docs/v40-frontend/06-backend-gap-report.md\` và \`07-contract-compatibility.md\` để đóng toàn bộ \`PROVISIONAL\` → \`ALIGNED\`.
`
fs.writeFileSync(path.join(DOC_DIR, '08-integration-handoff.md'), doc08)

console.log('Generated docs/v40-frontend/00..08 successfully.')
