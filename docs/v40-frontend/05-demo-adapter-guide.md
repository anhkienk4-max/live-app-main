# 05 — DEMO ADAPTER GUIDE

## Mục tiêu
Demo Adapter tái hiện **chính xác 100% tập dữ liệu mẫu và tương tác trong phiên** của `ADA_OPS_Enterprise_V40.html`:
- Mốc thời gian chuẩn: `DEMO_DAY = '2026-12-19'`, `AS_OF = 15:24 ICT` (`924` phút).
- Thương hiệu & Nền tảng chuẩn: 8 brands (`Female AI`, `Male AI`, `ASM AI`, `KAO`, `ADA`, `Mars`, `Pepsico`, `Curel`) × 2 platforms (`Shopee Live`, `TikTok Shop`), đầy đủ ~215+ ca mẫu sinh từ `layouts` (`offset = -11..+12`) + các ca đặc biệt (`groupedSingleton`, `registrationExample`, `cohostExample`).
- Quan hệ thống nhất toàn hệ thống qua một `V40DemoStore` duy nhất (tạo/sửa/duyệt/đổi ca/chấm công/báo cáo/đọc thông báo phản ánh đồng bộ trên mọi màn hình).
- Lưu phiên demo vào `localStorage` (`ada_v40_demo_v1`) và hỗ trợ nút **Đặt lại dữ liệu mẫu (`resetDemo()`)**.
- **An toàn môi trường**: Khi `NEXT_PUBLIC_V40_DEMO_PREVIEW=true` (chỉ chạy local hoặc Vercel Preview `livestream-ops-demo`, bị cấm khi `VERCEL_ENV === 'production'`), không phát sinh bất kỳ request nào tới Supabase Staging/Production, Google Drive, OneDrive hoặc email thật.
