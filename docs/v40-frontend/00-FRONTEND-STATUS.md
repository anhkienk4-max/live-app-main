# 00 — FRONTEND STATUS (ADA OPS ENTERPRISE V40)

- **Branch**: `feat/v40-full-react-frontend` (base `integration/ui-v40-preview` @ `300c4870c159e6f6647a13341bce02532db73735`)
- **HTML Baseline**: `ADA_OPS_Enterprise_V40.html` (SHA-256: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`)
- **Codex Backend Branch Checked**: `origin/codex/v40-backend-preparation` → `NOT_PUBLISHED_YET` (2026-12-25)
- **Contract Status**: Toàn bộ 31 contract IDs khởi tạo trạng thái `PROVISIONAL` từ HTML V40, sẵn sàng để Codex đối chiếu.

## Số liệu kiểm kê thực tế (Phase 0 Automated Inventory)

| Chỉ số | Giá trị đo được |
| --- | --- |
| Tổng số màn hình Sidebar HTML đã crawl | 30 / 30 |
| Tổng số mục Sidebar HTML (Admin) | 30 |
| Tổng số hàm JS unique trong HTML V40 | 1948 (6 hàm được định nghĩa lại) |
| Tổng số khối CSS / Biến CSS / Selector | 13 blocks · 135 vars · 4442 selectors · 58 @media |
| Tổng số static `data-action` / `data-z` triggers | 103 |
| Tổng số global DOM event listeners | 117 |
| Tổng số dòng tương tác crawl được ban đầu | 1683 |
| Số action đã chuyển sang React V40 Store | 0 (Batch 0 hoàn tất; bắt đầu Batch 1) |
| Số contract đã tạo (`lib/v40-frontend/contracts/`) | 31 |
| Số contract đã đối chiếu Codex | 0 (`codex/v40-backend-preparation` chưa publish) |
| Số contract còn `PROVISIONAL` | 31 |
| Số `CONTRACT_MISMATCH` / `BACKEND_GAP` | 0 / 0 (chờ đối chiếu Codex) |

## Bảng tiến độ từng nhóm chức năng

| Module | UI 1:1 | Actions | Demo Data | Contract | Codex Alignment | Tests | Owner Acceptance |
| --- | --- | --- | --- | --- | --- | --- | --- |
| App Shell & Navigation (`/ (App Shell)`) | IN_PROGRESS | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-00`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 01. Tổng quan (`/`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-01`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 02. Hồ sơ cá nhân (`/profile`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-02`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 03. Thông báo (`/notifications`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-03`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 04. Lịch (`/calendar`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-04`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 05. Ca trực (`/shifts`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-05`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 06. Ca đang mở (`/calendar?tab=open`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-06`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 07. Lịch trình của tôi (`/calendar?tab=mine`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-07`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 08. Đăng ký ca (`/staffing?tab=registration`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-08`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 09. Điều phối ca (`/staffing`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-09`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 10. Điều phối Studio (`/resources`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-10`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 11. Đổi ca (`/swaps`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-11`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 12. Trực tiếp (`/live`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-12`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 13. Chấm công (`/calendar?tab=attendance`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-13`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 14. Báo cáo (`/reports`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-14`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 15. Phân tích (`/analytics`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-15`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 16. Kho file (`/storage`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-16`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 17. Danh mục sản phẩm (`/brand-catalog`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-17`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 18. Hiệu suất nhân sự (`/workforce`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-18`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 19. Chất lượng dữ liệu (`/data-quality`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-19`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 20. Danh bạ nhân sự (`/staff`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-20`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 21. Bảng lương (`/payroll`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-21`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 22. Phiếu lương cá nhân (`/my-payslip`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-22`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 23. Không gian quản trị (`/admin`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-23`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 24. Thương hiệu (`/brands`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-24`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 25. Nền tảng (`/platforms`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-25`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 26. Chiến dịch (`/campaigns`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-26`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 27. Lịch sử kiểm toán (`/audit`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-27`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 28. Quy tắc vận hành (`/rules`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-28`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 29. Bảo trì hệ thống (`/maintenance`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-29`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
| 30. Cài đặt (`/settings`) | PENDING | 0% | SEED_INVENTORIED | PROVISIONAL (`V40-MOD-30`) | NOT_CHECKED (branch absent) | NOT_RUN | PENDING |
