# 05 — DEMO ADAPTER GUIDE

## Mục tiêu
Demo Adapter (`V40DemoDataSource`) tái hiện **chính xác 100% tập dữ liệu mẫu và tương tác trong phiên** của `ADA_OPS_Enterprise_V40.html`:
- Mốc thời gian chuẩn: `DEMO_DAY = '2026-12-19'`, `AS_OF = 15:24 ICT` (`924` phút).
- Thương hiệu & Nền tảng chuẩn: 8 brands × 2 platforms, 215+ ca mẫu, 8 nhân sự có `staffId` ổn định (`acc-admin-01`, `acc-leader-01`, `acc-member-01`, `STF-4`..`STF-8`).
- Các thao tác chỉ dành cho Demo (`switchRole`, `resetDemo`, `getDemoClock`, `setDemoClock`, `seedDemoFixture`) được cô lập hoàn toàn trong `dataSource.demoControls` (`V40DemoControls`).
- Kho file demo (`dataSource.storage`) đánh dấu `isSimulatedDemo: true` và KHÔNG bao giờ gửi request hoặc giả lập thành công lên Google Drive / OneDrive / Supabase thật.
- **An toàn môi trường**: Khi `NEXT_PUBLIC_V40_DEMO_PREVIEW=true` (chỉ chạy local hoặc Vercel Preview `livestream-ops-demo`, bị cấm khi `VERCEL_ENV === 'production'`), không phát sinh request tới Supabase Staging/Production.
