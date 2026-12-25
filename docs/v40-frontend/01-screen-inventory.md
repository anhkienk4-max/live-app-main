# 01 — SCREEN INVENTORY (HTML V40 CRAWL)

Nguồn: [screen-inventory.json](../v40/inventories/screen-inventory.json) (SHA-256 HTML: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`).

| # | Contract ID | Screen ID | Nhãn Menu | Route React | Heading HTML Thực tế | Sidebar Selector | Crawled | Buttons | Tables | Charts | Tabs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `V40-MOD-01` | `01-dashboard` | Tổng quan | `/` | Tổng quan vận hành | `[data-action="x-home"]` | YES | 120 | 1 | 0 | 0 |
| 2 | `V40-MOD-02` | `02-profile` | Hồ sơ | `/profile` | Hồ sơ | `[data-action="profile"]` | YES | 30 | 0 | 0 | 0 |
| 3 | `V40-MOD-03` | `03-notifications` | Thông báo | `/notifications` | Trung tâm thông báo | `[data-action="notifications"]` | YES | 522 | 0 | 0 | 0 |
| 4 | `V40-MOD-04` | `04-calendar` | Lịch | `/calendar` | Lịch vận hành | `[data-action="tab"][data-value="calendar"]` | YES | 103 | 0 | 0 | 6 |
| 5 | `V40-MOD-05` | `05-shifts` | Ca trực | `/shifts` | Ca trực | `[data-action="shifts"]` | YES | 212 | 7 | 0 | 6 |
| 6 | `V40-MOD-06` | `06-open` | Ca đang mở | `/calendar?tab=open` | Lịch vận hành | `[data-action="tab"][data-value="open"]` | YES | 92 | 1 | 0 | 6 |
| 7 | `V40-MOD-07` | `07-mine` | Lịch trình của tôi | `/calendar?tab=mine` | Lịch vận hành | `[data-action="tab"][data-value="mine"]` | YES | 70 | 1 | 0 | 6 |
| 8 | `V40-MOD-08` | `08-registration` | Đăng ký ca | `/staffing?tab=registration` | Điều phối caTính năng V26 | `[data-action="registration36"]` | YES | 39 | 0 | 0 | 6 |
| 9 | `V40-MOD-09` | `09-staffing` | Điều phối ca | `/staffing` | Điều phối caTính năng V26 | `[data-action="staffing"]` | YES | 39 | 0 | 0 | 6 |
| 10 | `V40-MOD-10` | `10-resources` | Điều phối Studio | `/resources` | Điều phối Studio | `[data-z="nav"][data-v="resources"], [data-action="st40Open"]` | YES | 64 | 3 | 0 | 6 |
| 11 | `V40-MOD-11` | `11-swaps` | Đổi ca | `/swaps` | Đổi caTính năng V26 | `[data-action="swap-center"]` | YES | 49 | 0 | 0 | 6 |
| 12 | `V40-MOD-12` | `12-live` | Trực tiếp | `/live` | Trực tiếp | `[data-action="page17"][data-value="live"]` | YES | 80 | 0 | 0 | 6 |
| 13 | `V40-MOD-13` | `13-attendance` | Chấm công | `/calendar?tab=attendance` | Lịch vận hành | `[data-action="tab"][data-value="attendance"]` | YES | 52 | 1 | 0 | 6 |
| 14 | `V40-MOD-14` | `14-reports` | Báo cáo | `/reports` | Báo cáo | `[data-action="page17"][data-value="reports"]` | YES | 56 | 1 | 0 | 6 |
| 15 | `V40-MOD-15` | `15-analytics` | Phân tích | `/analytics` | Phân tích | `[data-z="nav"][data-v="analytics"]` | YES | 153 | 1 | 10 | 6 |
| 16 | `V40-MOD-16` | `16-storage` | Kho file | `/storage` | Kho file | `[data-z="nav"][data-v="storage"]` | YES | 10 | 1 | 0 | 6 |
| 17 | `V40-MOD-17` | `17-brand-catalog` | Danh mục sản phẩm | `/brand-catalog` | Danh mục sản phẩm | `[data-z="nav"][data-v="brand-catalog"]` | YES | 64 | 1 | 0 | 6 |
| 18 | `V40-MOD-18` | `18-workforce` | Hiệu suất nhân sự | `/workforce` | Hiệu suất nhân sự | `[data-z="nav"][data-v="workforce"]` | YES | 146 | 1 | 10 | 6 |
| 19 | `V40-MOD-19` | `19-data-quality` | Chất lượng dữ liệu | `/data-quality` | Chất lượng dữ liệu | `[data-z="nav"][data-v="data-quality"]` | YES | 63 | 1 | 0 | 6 |
| 20 | `V40-MOD-20` | `20-staff` | Danh bạ nhân sự | `/staff` | Danh bạ nhân sự | `[data-z="nav"][data-v="staff"]` | YES | 64 | 1 | 0 | 6 |
| 21 | `V40-MOD-21` | `21-payroll` | Bảng lương | `/payroll` | Bảng lương | `[data-z="nav"][data-v="payroll"]` | YES | 61 | 0 | 4 | 6 |
| 22 | `V40-MOD-22` | `22-my-payslip` | Phiếu lương cá nhân | `/my-payslip` | Phiếu lương cá nhân | `[data-z="nav"][data-v="payroll?tab=personal"]` | YES | 17 | 0 | 0 | 6 |
| 23 | `V40-MOD-23` | `23-admin` | Không gian quản trị | `/admin` | Không gian quản trị | `[data-z="nav"][data-v="admin"]` | YES | 30 | 0 | 0 | 6 |
| 24 | `V40-MOD-24` | `24-brands` | Thương hiệu | `/brands` | Thương hiệu | `[data-z="nav"][data-v="brands"]` | YES | 32 | 1 | 0 | 6 |
| 25 | `V40-MOD-25` | `25-platforms` | Nền tảng | `/platforms` | Nền tảng | `[data-z="nav"][data-v="platforms"]` | YES | 60 | 1 | 0 | 6 |
| 26 | `V40-MOD-26` | `26-campaigns` | Chiến dịch | `/campaigns` | Chiến dịch | `[data-z="nav"][data-v="campaigns"]` | YES | 79 | 1 | 0 | 6 |
| 27 | `V40-MOD-27` | `27-audit` | Lịch sử kiểm toán | `/audit` | Lịch sử kiểm toán | `[data-z="nav"][data-v="audit"]` | YES | 45 | 1 | 0 | 6 |
| 28 | `V40-MOD-28` | `28-rules` | Quy tắc vận hành | `/rules` | Trung tâm Quy tắc vận hành | `[data-z="nav"][data-v="rules"]` | YES | 103 | 0 | 0 | 6 |
| 29 | `V40-MOD-29` | `29-maintenance` | Bảo trì hệ thống | `/maintenance` | Bảo trì hệ thống | `[data-z="nav"][data-v="maintenance"]` | YES | 28 | 0 | 0 | 6 |
| 30 | `V40-MOD-30` | `30-settings` | Cài đặt | `/settings` | Cài đặt | `[data-action="settings"]` | YES | 32 | 0 | 0 | 6 |

## Các tab trong màn Lịch (`/calendar`)
- `tab=calendar`: 94 action buttons trong vùng nội dung
- `tab=open`: 85 action buttons trong vùng nội dung
- `tab=mine`: 62 action buttons trong vùng nội dung
- `tab=attendance`: 44 action buttons trong vùng nội dung
- `tab=notes`: 44 action buttons trong vùng nội dung
- `tab=import`: 4 action buttons trong vùng nội dung
- `tab=history`: 13 action buttons trong vùng nội dung
