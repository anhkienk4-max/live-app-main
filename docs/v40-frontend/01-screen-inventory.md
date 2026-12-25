# 01 — SCREEN INVENTORY (HTML V40 CRAWL)

Nguồn: `docs/v40/inventories/screen-inventory.json` (SHA-256 HTML: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`).

| # | Screen ID | Nhãn Menu | Route React | Heading HTML Thực tế | Sidebar Selector | Crawled | Buttons | Tables | Charts | Tabs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `01-dashboard` | Tổng quan | `/` | Tổng quan vận hành | `[data-action="x-home"]` | YES | 120 | 1 | 0 | 0 |
| 2 | `02-profile` | Hồ sơ | `/profile` | Hồ sơ | `[data-action="profile"]` | YES | 30 | 0 | 0 | 0 |
| 3 | `03-notifications` | Thông báo | `/notifications` | Trung tâm thông báo | `[data-action="notifications"]` | YES | 522 | 0 | 0 | 0 |
| 4 | `04-calendar` | Lịch | `/calendar` | Lịch vận hành | `[data-action="tab"][data-value="calendar"]` | YES | 103 | 0 | 0 | 6 |
| 5 | `05-shifts` | Ca trực | `/shifts` | Ca trực | `[data-action="shifts"]` | YES | 212 | 7 | 0 | 6 |
| 6 | `06-open` | Ca đang mở | `/calendar?tab=open` | Lịch vận hành | `[data-action="tab"][data-value="open"]` | YES | 92 | 1 | 0 | 6 |
| 7 | `07-mine` | Lịch trình của tôi | `/calendar?tab=mine` | Lịch vận hành | `[data-action="tab"][data-value="mine"]` | YES | 70 | 1 | 0 | 6 |
| 8 | `08-registration` | Đăng ký ca | `/staffing?tab=registration` | Điều phối caTính năng V26 | `[data-action="registration36"]` | YES | 39 | 0 | 0 | 6 |
| 9 | `09-staffing` | Điều phối ca | `/staffing` | Điều phối caTính năng V26 | `[data-action="staffing"]` | YES | 39 | 0 | 0 | 6 |
| 10 | `10-resources` | Điều phối Studio | `/resources` | Điều phối Studio | `[data-z="nav"][data-v="resources"], [data-action="st40Open"]` | YES | 64 | 3 | 0 | 6 |
| 11 | `11-swaps` | Đổi ca | `/swaps` | Đổi caTính năng V26 | `[data-action="swap-center"]` | YES | 49 | 0 | 0 | 6 |
| 12 | `12-live` | Trực tiếp | `/live` | Trực tiếp | `[data-action="page17"][data-value="live"]` | YES | 76 | 0 | 0 | 6 |
| 13 | `13-attendance` | Chấm công | `/calendar?tab=attendance` | Lịch vận hành | `[data-action="tab"][data-value="attendance"]` | YES | 52 | 1 | 0 | 6 |
| 14 | `14-reports` | Báo cáo | `/reports` | Báo cáo | `[data-action="page17"][data-value="reports"]` | YES | 56 | 1 | 0 | 6 |
| 15 | `15-analytics` | Phân tích | `/analytics` | Phân tích | `[data-z="nav"][data-v="analytics"]` | YES | 133 | 1 | 10 | 6 |
| 16 | `16-storage` | Kho file | `/storage` | Kho file | `[data-z="nav"][data-v="storage"]` | YES | 6 | 1 | 0 | 6 |
| 17 | `17-brand-catalog` | Danh mục sản phẩm | `/brand-catalog` | Danh mục sản phẩm | `[data-z="nav"][data-v="brand-catalog"]` | YES | 64 | 1 | 0 | 6 |
| 18 | `18-workforce` | Hiệu suất nhân sự | `/workforce` | Hiệu suất nhân sự | `[data-z="nav"][data-v="workforce"]` | YES | 129 | 1 | 10 | 6 |
| 19 | `19-data-quality` | Chất lượng dữ liệu | `/data-quality` | Chất lượng dữ liệu | `[data-z="nav"][data-v="data-quality"]` | YES | 57 | 1 | 0 | 6 |
| 20 | `20-staff` | Danh bạ nhân sự | `/staff` | Danh bạ nhân sự | `[data-z="nav"][data-v="staff"]` | YES | 57 | 1 | 0 | 6 |
| 21 | `21-payroll` | Bảng lương | `/payroll` | Bảng lương | `[data-z="nav"][data-v="payroll"]` | YES | 61 | 0 | 4 | 6 |
| 22 | `22-my-payslip` | Phiếu lương cá nhân | `/my-payslip` | Phiếu lương cá nhân | `[data-z="nav"][data-v="payroll?tab=personal"]` | YES | 17 | 0 | 0 | 6 |
| 23 | `23-admin` | Không gian quản trị | `/admin` | Không gian quản trị | `[data-z="nav"][data-v="admin"]` | YES | 30 | 0 | 0 | 6 |
| 24 | `24-brands` | Thương hiệu | `/brands` | Thương hiệu | `[data-z="nav"][data-v="brands"]` | YES | 32 | 1 | 0 | 6 |
| 25 | `25-platforms` | Nền tảng | `/platforms` | Nền tảng | `[data-z="nav"][data-v="platforms"]` | YES | 60 | 1 | 0 | 6 |
| 26 | `26-campaigns` | Chiến dịch | `/campaigns` | Chiến dịch | `[data-z="nav"][data-v="campaigns"]` | YES | 79 | 1 | 0 | 6 |
| 27 | `27-audit` | Lịch sử kiểm toán | `/audit` | Lịch sử kiểm toán | `[data-z="nav"][data-v="audit"]` | YES | 45 | 1 | 0 | 6 |
| 28 | `28-rules` | Quy tắc vận hành | `/rules` | Trung tâm Quy tắc vận hành | `[data-z="nav"][data-v="rules"]` | YES | 103 | 0 | 0 | 6 |
| 29 | `29-maintenance` | Bảo trì hệ thống | `/maintenance` | Bảo trì hệ thống | `[data-z="nav"][data-v="maintenance"]` | YES | 28 | 0 | 0 | 6 |
| 30 | `30-settings` | Cài đặt | `/settings` | Cài đặt | `[data-action="settings"]` | YES | 32 | 0 | 0 | 6 |

## Các tab trong màn Lịch (`/calendar`)
- `tab=calendar`: 94 action buttons trong vùng nội dung
- `tab=open`: 94 action buttons trong vùng nội dung
- `tab=mine`: 94 action buttons trong vùng nội dung
- `tab=attendance`: 94 action buttons trong vùng nội dung
- `tab=notes`: 94 action buttons trong vùng nội dung
- `tab=import`: 94 action buttons trong vùng nội dung
- `tab=history`: 94 action buttons trong vùng nội dung
