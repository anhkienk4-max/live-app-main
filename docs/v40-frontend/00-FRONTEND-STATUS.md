# 00 — FRONTEND STATUS (ADA OPS ENTERPRISE V40)

- **Branch**: `feat/v40-full-react-frontend` (base `integration/ui-v40-preview` @ `300c4870c159e6f6647a13341bce02532db73735`)
- **Frontend SHA**: `01bfbd7c4309004048d01b6e45b77b87facdf91c`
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
| Số Action đã PASS kiểm thử parity | 1508 / 1890 |
| Tổng số module contracts (`V40-MOD-00`..`V40-MOD-30`) | 31 |
| Số contract đã `ALIGNED` | 0 |
| Số `CONTRACT_MISMATCH` / `BACKEND_GAP` | 0 / 7 |

## Bảng tiến độ từng module (đọc từ `contract-registry.json`)

| Contract ID | Module | Route | UI 1:1 | Actions | Demo Data | Compatibility | Tests | Owner Acceptance | Revalidation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `V40-MOD-00` | App Shell & Navigation | `/ (App Shell)` | BUILT_DEMO_VERIFIED | 177/282 (62.77%) PASS (105 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-01` | 01. Tổng quan | `/` | BUILT_DEMO_VERIFIED | 173/265 (65.28%) PASS (92 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-02` | 02. Hồ sơ cá nhân | `/profile` | BUILT_DEMO_VERIFIED | 101/101 (100.00%) PASS (0 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-03` | 03. Thông báo | `/notifications` | BUILT_DEMO_VERIFIED | 227/232 (97.84%) PASS (5 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-04` | 04. Lịch | `/calendar` | BUILT_DEMO_VERIFIED | 377/406 (92.86%) PASS (29 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-05` | 05. Ca trực | `/shifts` | BUILT_DEMO_VERIFIED | 255/457 (55.80%) PASS (202 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-06` | 06. Ca đang mở | `/calendar?tab=open` | BUILT_DEMO_VERIFIED | 278/293 (94.88%) PASS (15 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-07` | 07. Lịch trình của tôi | `/calendar?tab=mine` | BUILT_DEMO_VERIFIED | 221/227 (97.36%) PASS (6 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-08` | 08. Đăng ký ca | `/staffing?tab=registration` | BUILT_DEMO_VERIFIED | 76/78 (97.44%) PASS (2 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-09` | 09. Điều phối ca | `/staffing` | BUILT_DEMO_VERIFIED | 153/168 (91.07%) PASS (15 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-10` | 10. Điều phối Studio | `/resources` | BUILT_DEMO_VERIFIED | 111/118 (94.07%) PASS (7 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-11` | 11. Đổi ca | `/swaps` | BUILT_DEMO_VERIFIED | 122/134 (91.04%) PASS (12 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-12` | 12. Trực tiếp | `/live` | BUILT_DEMO_VERIFIED | 185/224 (82.59%) PASS (39 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-13` | 13. Chấm công | `/calendar?tab=attendance` | BUILT_DEMO_VERIFIED | 161/178 (90.45%) PASS (17 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-14` | 14. Báo cáo | `/reports` | BUILT_DEMO_VERIFIED | 118/129 (91.47%) PASS (11 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-15` | 15. Phân tích | `/analytics` | BUILT_DEMO_VERIFIED | 135/181 (74.59%) PASS (46 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-16` | 16. Kho file | `/storage` | BUILT_DEMO_VERIFIED | 16/20 (80.00%) PASS (4 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-17` | 17. Danh mục sản phẩm | `/brand-catalog` | BUILT_DEMO_VERIFIED | 176/182 (96.70%) PASS (6 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-18` | 18. Hiệu suất nhân sự | `/workforce` | BUILT_DEMO_VERIFIED | 151/205 (73.66%) PASS (54 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-19` | 19. Chất lượng dữ liệu | `/data-quality` | BUILT_DEMO_VERIFIED | 77/91 (84.62%) PASS (14 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-20` | 20. Danh bạ nhân sự | `/staff` | BUILT_DEMO_VERIFIED | 94/115 (81.74%) PASS (21 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-21` | 21. Bảng lương | `/payroll` | BUILT_DEMO_VERIFIED | 50/60 (83.33%) PASS (26 NA_RBAC, 10 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-22` | 22. Phiếu lương cá nhân | `/my-payslip` | BUILT_DEMO_VERIFIED | 40/43 (93.02%) PASS (3 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-23` | 23. Không gian quản trị | `/admin` | BUILT_DEMO_VERIFIED | 29/30 (96.67%) PASS (12 NA_RBAC, 1 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-24` | 24. Thương hiệu | `/brands` | BUILT_DEMO_VERIFIED | 66/66 (100.00%) PASS (0 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-25` | 25. Nền tảng | `/platforms` | BUILT_DEMO_VERIFIED | 51/52 (98.08%) PASS (1 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-26` | 26. Chiến dịch | `/campaigns` | BUILT_DEMO_VERIFIED | 84/86 (97.67%) PASS (2 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-27` | 27. Lịch sử kiểm toán | `/audit` | BUILT_DEMO_VERIFIED | 76/77 (98.70%) PASS (1 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-28` | 28. Quy tắc vận hành | `/rules` | BUILT_DEMO_VERIFIED | 178/180 (98.89%) PASS (2 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-29` | 29. Bảo trì hệ thống | `/maintenance` | BUILT_DEMO_VERIFIED | 27/28 (96.43%) PASS (1 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
| `V40-MOD-30` | 30. Cài đặt | `/settings` | BUILT_DEMO_VERIFIED | 73/76 (96.05%) PASS (3 MANUAL_REVIEW_REQUIRED) | HTML_V40_SEED_ALIGNED | `FRONTEND_READY` | PASS | PENDING | OK |
