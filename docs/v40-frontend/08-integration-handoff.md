# 08 — BACKEND INTEGRATION HANDOFF OVERVIEW (ANTY ↔ CODEX OWNERSHIP)

## Ranh giới sở hữu thư mục (Bắt buộc)

| Chủ sở hữu | Thư mục sở hữu | Phạm vi trách nhiệm |
| --- | --- | --- |
| **Anty (Frontend Lane)** | `lib/v40-frontend/`, `components/v40/`, `docs/v40-frontend/`, `docs/v40/`, `scripts/v40/`, `tests/v40-frontend/` | Toàn bộ React/Next.js presentation layer, App Shell, CSS, icons, modal/drawer, UI state, `V40DataSource` interface & view-models, `V40DemoDataSource`, contract/visual/interaction tests |
| **Codex (Backend Lane)** | `lib/v40-backend/`, `docs/v40-backend/`, `scripts/v40-backend/`, `tests/v40-backend/` | Database & schema audit, API/RPC/services, validation, RBAC & RLS, Real Adapter implementing `V40DataSource`, backend tests |

## Quy tắc tích hợp Real Adapter cho Codex (không sửa thư mục Anty)
1. Triển khai `createRealV40DataSource(): V40DataSource` bên trong **`lib/v40-backend/`** (KHÔNG đặt hoặc sửa file trực tiếp trong `lib/v40-frontend/`).
2. Import interface và kiểu dữ liệu từ [contracts/index.ts](../../lib/v40-frontend/contracts/index.ts); ánh xạ DTO backend sang View Models trong `lib/v40-backend/mappers/` (không thay đổi giao diện HTML V40 đã nghiệm thu).
3. `RealAdapter` KHÔNG cài đặt `demoControls` (trên `V40DataSource`, `demoControls` là thuộc tính tùy chọn `undefined`), đồng thời phải cài đặt đầy đủ `storage: V40StorageDataSource` kết nối Storage API / Google Drive / OneDrive thật.
4. Chạy lại bộ Contract Compatibility Test [contract-suite.ts](../../tests/v40-frontend/contract-suite.ts) với factory của `RealAdapter` để chứng minh 100% tương thích.
5. Công bố kết quả đối chiếu tại `docs/v40-backend/contracts/{contract-registry.json,sync-state.json,compatibility-report.json}`, `18-contract-mismatch-report.md`, và `20-contract-change-requests.md` để chu kỳ đồng bộ 2 chiều tự động cập nhật trạng thái `ALIGNED`.
