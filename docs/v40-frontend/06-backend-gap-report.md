# 06 — BACKEND GAP REPORT (PROVISIONAL PRE-CODEX AUDIT)

Ghi nhận các điểm cần Codex thiết kế/bổ sung API hoặc RPC ở Giai đoạn 2 dựa trên đối chiếu HTML V40 với backend hiện có:

1. **`GAP-01` Tạo ca lặp (`V40RepeatShiftDialog`)**: HTML V40 tạo hàng loạt theo lịch lặp (`daily/weekly/monthly`) có kiểm tra trùng. Backend hiện mới có `create_shift` đơn lẻ; cần RPC batch hoặc rule engine hỗ trợ tạo nguyên tử (atomic) tối đa 60 ca.
2. **`GAP-02` Mở / Khóa đăng ký hàng loạt (`V40BulkRegistrationDialog`)**: Hiện backend mới có `lock` / `reopen` từng ca; cần batch endpoint/RPC trả kết quả từng ca.
3. **`GAP-03` Lọc ca thiếu nhân sự cấp server (`coverage=missing`) & bộ lọc nâng cao đa chiều**: Cần đảm bảo API `/api/operations/collection` hỗ trợ lọc server-side đầy đủ khi phân trang lớn thay vì lọc hậu xử lý.
4. **`GAP-04` Chức năng "Lưu bộ lọc cá nhân / nhóm"` & `Preset báo cáo`**: HTML V40 cho phép lưu mặc định và chia sẻ bộ lọc nhóm; cần bảng/endpoint lưu user filter presets nếu triển khai thật.
5. **`GAP-05` Trực tiếp (`Live`) Rotator / Fullscreen check log & Sự cố phiên live**: Cần chuẩn hóa endpoint ghi event sự cố real-time tách khỏi bảng `shifts`.
6. **`GAP-06` Hồ sơ (`Profile`) tab Tùy chọn & Năng lực**: Kiểm tra parity mutation cho avatar, tùy chọn mật độ/ngôn ngữ và chế độ thông báo theo tài khoản.
