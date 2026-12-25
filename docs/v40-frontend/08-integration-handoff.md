# 08 — BACKEND INTEGRATION HANDOFF OVERVIEW (CHO CODEX GIAI ĐOẠN 2)

> Tài liệu này được duy trì xuyên suốt từ Checkpoint 1 để Codex theo dõi trực tiếp cấu trúc frontend V40 và chuẩn bị `RealAdapter`.

## Cách Codex tích hợp Real Adapter ở Giai đoạn 2 (không sửa JSX/CSS)
1. Cài đặt class/factory implement interface `V40DataSource` tại `lib/v40-frontend/contracts/dataSource.ts`.
2. Ánh xạ DTO backend sang View Models trong `lib/v40-frontend/mappers/` (tuân thủ nguyên tắc: chỉ sửa mapper/adapter trước, không tự đổi giao diện V40 đã duyệt).
3. Chạy lại bộ Contract Compatibility Test `runV40DataSourceContractSuite(createRealAdapter)` trong `tests/v40-frontend/` để xác nhận 100% tương thích trước khi bật `RealAdapter` tại `V40DataSourceProvider`.
4. Kiểm tra `docs/v40-frontend/06-backend-gap-report.md` và `07-contract-compatibility.md` để đóng toàn bộ `PROVISIONAL` → `ALIGNED`.
