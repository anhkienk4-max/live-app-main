# 02 — FRONTEND DATA REQUIREMENTS (V40 CONTRACTS v1.1.0-provisional)

Source TypeScript Contracts (tất cả đường dẫn tương đối GitHub):
- [roles.ts](../../lib/v40-frontend/contracts/roles.ts)
- [common.ts](../../lib/v40-frontend/contracts/common.ts)
- [storage.ts](../../lib/v40-frontend/contracts/storage.ts)
- [domain.ts](../../lib/v40-frontend/contracts/domain.ts)
- [dataSource.ts](../../lib/v40-frontend/contracts/dataSource.ts)

Mọi component trình bày trong `components/v40/` CHỈ sử dụng `V40DataSource` và các model trong `lib/v40-frontend/contracts/`, **không dùng `any`, không gọi Supabase/API/SDK trực tiếp, không đọc database row thô**.

## Bảng chuẩn hóa Operational Role (`roles.ts`)

| HTML V40 Role Key | Frontend Contract Role | Backend `OperationalRole` | Requirement Field | Assignment Key | Nhãn UI VI / EN (giữ nguyên 1:1) |
| --- | --- | --- | --- | --- | --- |
| `host` | `host` | `host` | `reqHost` | `host` | Host / Host (`H`) |
| `assist` | `support` | `support` | `reqAssist` | `assist` | Hỗ trợ / Assistant (`T`) |
| `tech` | `technical` | `technical` | `reqTech` | `tech` | Kỹ thuật / Technical (`K`) |

## Chuẩn hóa định danh & chống ghi đè đồng thời (`expectedVersion`)

1. **Phân bổ nhân sự (`V40-MOD-09`)**: `assignStaffToShift` / `unassignStaffFromShift` / `bulkAssignStaff` bắt buộc truyền `staffId` (ổn định theo `public.users.id`) + `expectedVersion`; `staffName` chỉ dùng để hiển thị.
2. **Đổi ca / PASS (`V40-MOD-11`)**: `V40SwapRequest` mang `sourceShiftId`, `targetShiftId`, `sourceSegmentId`, `targetSegmentId`, `requesterId`, `targetStaffId`, `expectedVersion`, `reason`, `handoverNote`. Không lookup nhân sự bằng `targetStaffName`.
3. **Khóa phiên bản chống ghi đè đồng thời**: `updateShift`, `bulkDeleteShifts`, `bulkRegistrationLock`, `reviewRegistration`, `bulkReviewRegistrations`, `assignStaffToShift`, `unassignStaffFromShift`, `bulkAssignStaff`, `upsertStudioBooking` (khi update), `cancelStudioBooking`, `transitionSwapRequest`, `transitionLiveStatus`, `updateAttendanceStatus`, `saveReportDraft`, `togglePayrollPeriodLock`, `storage.attachFile`, `storage.updateFileMetadata`, `storage.deleteFile` trả về `STALE_DATA` hoặc `CONCURRENT_CHANGE` khi sai version.
4. **Ca lặp & Bulk Mutations**: `createRecurringShifts`, `bulkRegistrationLock`, `bulkAssignStaff`, `bulkReviewRegistrations`, `bulkDeleteShifts`, `commitImportRows` trả về `V40BulkMutationResult` (`transactionMode`, `transactionOutcome`, `requestedCount`, `succeededCount`, `failedCount`, `results[]`).
5. **Kho file độc lập (`V40-MOD-16` / `V40StorageDataSource`)**: Tách biệt `providerStatus` (`isSimulatedDemo`), `routingRules`, `resourceRegistry`, `listFiles`, `validateFile`, `uploadFile` (Blob hoặc `uploadSessionId` + progress + AbortSignal), `cancelUpload`, `retryUpload`, `getDownloadReference`, `getPreviewReference`, `attachFile`, `updateFileMetadata`, `listFileHistory`, `getAccessCapabilities`, `deleteFile`.
6. **Tách Demo-only Capabilities (`V40DemoControls`)**: `switchRole`, `resetDemo`, `getDemoClock`, `setDemoClock`, `seedDemoFixture` chỉ tồn tại trên `V40DemoDataSource.demoControls` (optional trên `V40DataSource`); `RealAdapter` không cài đặt interface này.
