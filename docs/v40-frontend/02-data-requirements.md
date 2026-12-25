# 02 — FRONTEND DATA REQUIREMENTS (V40 CONTRACTS)

Source TypeScript Contracts:
- [common.ts](file:///mnt/c/Users/KienNguyen/../../home/anhkienk4/v40-full-react-frontend/lib/v40-frontend/contracts/common.ts)
- [domain.ts](file:///mnt/c/Users/KienNguyen/../../home/anhkienk4/v40-full-react-frontend/lib/v40-frontend/contracts/domain.ts)
- [dataSource.ts](file:///mnt/c/Users/KienNguyen/../../home/anhkienk4/v40-full-react-frontend/lib/v40-frontend/contracts/dataSource.ts)

Mọi component trình bày trong `components/v40/` CHỈ sử dụng `V40DataSource` và các model trong `lib/v40-frontend/contracts/`, **không dùng `any`, không gọi Supabase/API/SDK trực tiếp, không đọc database row thô**.

## Yêu cầu dữ liệu cốt lõi theo từng Entity

1. **`V40SessionAccount` & `V40Capabilities`**:
   - `role`: `'Admin' | 'Leader' | 'Member'`
   - `scopedBrands`: `string[]` (Leader lọc theo danh sách brand quản lý; Admin = toàn bộ; Member = ca mở + ca của tôi)
   - `capabilities`: `canView`, `canCreate`, `canEdit`, `canDelete`, `canApprove`, `canReject`, `canAssign`, `canImport`, `canExport`, `canDownload`, `canManage`.
2. **`V40Shift` & `V40ShiftSegment`**:
   - `DEMO_DAY = '2026-12-19'`, `AS_OF = 924` (15:24 ICT), múi giờ `Asia/Ho_Chi_Minh`.
   - Hỗ trợ đầy đủ ca qua đêm (`endMinute > 1440`), `segments[]` độc lập định biên (`host`, `assist`, `tech`) và phân công thực tế theo khung giờ.
   - Hỗ trợ bộ lọc `V40ShiftQueryFilters` (date range, time range, multi-brand/platform/status/studio/campaign, role, staff, coverage, registration, source, agency, batchId, search).
   - Mutation `updateShift` hỗ trợ `expectedVersion` (chống ghi đè đồng thời / stale data).
3. **`V40ShiftRegistration`**: Trạng thái `pending | approved | rejected | cancelled`, liên kết `shiftId` + `segmentId | null`.
4. **`V40StudioRoom` & `V40StudioBooking`**: Quản lý phòng thu, thiết bị, booking theo ngày/khung giờ và version lock.
5. **`V40SwapRequest`**: Hỗ trợ cả 2 luồng `pass` (nhường ca) và `swap` (đổi ca 2 chiều) với trạng thái `pending_target | accepted_target | rejected_target | pending_approval | approved | rejected_manager | withdrawn | expired`.
6. **`V40AttendanceRecord`**: Tách bạch `checkInMinute`/`checkOutMinute`, `status`, `isOutsideWindow`, và trạng thái ảnh `photoState` (`none | pending | verified | correction_requested`).
7. **`V40LiveSessionEvent`**: Ghi nhận chuyển trạng thái live, sự cố, ghi chú trong phiên live theo phút ICT.
8. **`V40EndOfShiftReport`**: GMV, orders, views, tiến độ chỉ số bắt buộc, `ocrPendingCount`, `hasDashboardProof`, `excelExportState`, `issues[]`, `revision`.
9. **`V40NotificationItem` & `V40TaskItem`**: Đồng bộ unread badge trên Topbar + đánh dấu đã đọc + chuyển đổi trạng thái hoàn tất công việc.
10. **`V40StorageFile`**, **`V40ProductSku`**, **`V40WorkforceIncident`**, **`V40DataQualityCheck`**, **`V40PayrollPeriod` & `V40PayrollLine`**, **`V40Brand` / `V40Platform` / `V40Campaign` / `V40StaffMember`**, **`V40AuditLogEntry`**, **`V40OperationalRule`**, **`V40MaintenanceItem`**, **`V40ImportBatch`**, **`V40AppSettings`**.
