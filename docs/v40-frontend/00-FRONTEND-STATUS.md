# 00 — FRONTEND STATUS (ADA OPS ENTERPRISE V40)

- **Branch**: `feat/v40-full-react-frontend` (base `integration/ui-v40-preview` @ `300c4870c159e6f6647a13341bce02532db73735`)
- **Frontend SHA**: `5a633a652875e9ae91f0492fa0ec8495c0e8a8e0`
- **HTML Baseline**: `ADA_OPS_Enterprise_V40.html` (SHA-256: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`)
- **Codex Backend Branch Checked**: `origin/codex/v40-backend-preparation` → `NOT_PUBLISHED_YET`
- **Contract Version**: `1.1.0-provisional`
- **Machine-Readable Registries**: [contract-registry.json](./contracts/contract-registry.json) · [action-registry.json](./contracts/action-registry.json) · [sync-state.json](./contracts/sync-state.json) · [compatibility-report.json](./contracts/compatibility-report.json) · [change-requests.json](./contracts/change-requests.json)

## Số liệu kiểm kê thực tế (Multi-Role Automated Inventory)

| Chỉ số | Giá trị đo được |
| --- | --- |
| Tổng số màn hình Sidebar HTML đã crawl | 30 / 30 |
| Tổng số mục Sidebar HTML (Admin) | 30 |
| Tổng số hàm JS unique trong HTML V40 | 1948 (6 hàm được định nghĩa lại) |
| Tổng số khối CSS / Biến CSS / Selector | 13 blocks · 135 vars · 4442 selectors · 58 @media |
| Tổng số static `data-action` / `data-z` triggers | 103 |
| Tổng số global DOM event listeners | 117 |
| Số Action ID chuẩn duy nhất / Tổng occurrence | 1890 unique Action IDs · 4822 occurrences |
| Phân bổ occurrence theo vai trò | Admin: 2235 · Leader: 1526 · Member: 1061 |
| Số Action đã PASS kiểm thử parity | 0 / 1890 |
| Tổng số module contracts (`V40-MOD-00`..`V40-MOD-30`) | 31 |
| Số contract đã `ALIGNED` | 0 |
| Số `CONTRACT_MISMATCH` / `BACKEND_GAP` | 0 / 7 |

## Bảng tiến độ từng module (đọc từ `contract-registry.json`)

| Contract ID | Module | Route | UI 1:1 | Actions | Demo Data | Compatibility | Tests | Owner Acceptance | Revalidation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `V40-MOD-00` | App Shell & Navigation | `/ (App Shell)` | DONE | 100% | COMPLETE | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-01` | 01. Tổng quan | `/` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-02` | 02. Hồ sơ cá nhân | `/profile` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-03` | 03. Thông báo | `/notifications` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-04` | 04. Lịch | `/calendar` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-05` | 05. Ca trực | `/shifts` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-06` | 06. Ca đang mở | `/calendar?tab=open` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-07` | 07. Lịch trình của tôi | `/calendar?tab=mine` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-08` | 08. Đăng ký ca | `/staffing?tab=registration` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-09` | 09. Điều phối ca | `/staffing` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-10` | 10. Điều phối Studio | `/resources` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-11` | 11. Đổi ca | `/swaps` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-12` | 12. Trực tiếp | `/live` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-13` | 13. Chấm công | `/calendar?tab=attendance` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-14` | 14. Báo cáo | `/reports` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-15` | 15. Phân tích | `/analytics` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-16` | 16. Kho file | `/storage` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-17` | 17. Danh mục sản phẩm | `/brand-catalog` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-18` | 18. Hiệu suất nhân sự | `/workforce` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-19` | 19. Chất lượng dữ liệu | `/data-quality` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-20` | 20. Danh bạ nhân sự | `/staff` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-21` | 21. Bảng lương | `/payroll` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-22` | 22. Phiếu lương cá nhân | `/my-payslip` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-23` | 23. Không gian quản trị | `/admin` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-24` | 24. Thương hiệu | `/brands` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-25` | 25. Nền tảng | `/platforms` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-26` | 26. Chiến dịch | `/campaigns` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-27` | 27. Lịch sử kiểm toán | `/audit` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-28` | 28. Quy tắc vận hành | `/rules` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-29` | 29. Bảo trì hệ thống | `/maintenance` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
| `V40-MOD-30` | 30. Cài đặt | `/settings` | PENDING | 0% | SEED_INVENTORIED | `PROVISIONAL` | NOT_RUN | PENDING | OK |
