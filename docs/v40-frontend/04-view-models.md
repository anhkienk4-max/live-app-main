# 04 — VIEW MODELS & ARCHITECTURE BOUNDARY

## Kiến trúc 5 lớp chuẩn V40
```
1. Presentation Layer     (components/v40/** + app/styles/v40/v40-html-exact.css)
         │  Chỉ nhận View Models + Callbacks + Capabilities (0 SQL, 0 Supabase, 0 fetch trực tiếp)
         ▼
2. UI State / Controller  (hooks React quản lý filter, search, tab, view mode, modal stack, pending/retry)
         │  Chống bấm đúp (in-flight lock), giữ nguyên form input khi error
         ▼
3. Typed Data Interface   (lib/v40-frontend/contracts/dataSource.ts -> V40DataSource)
         │  Strict TypeScript (zero any), async V40AsyncResult<T>
         ▼
4. Mappers & Adapters     (lib/v40-frontend/demo-adapters/  <-- Codex thay bằng real-adapters/)
         │
         ▼
5. Data Source            (Demo Store cố định từ HTML V40   |   Real API / RPC / Supabase ở Phase 2)
```

## Danh sách Contract Module (`PROVISIONAL` v1.0.0)
- `V40-MOD-00`.. `V40-MOD-30` định nghĩa đầy đủ trong `lib/v40-frontend/contracts/domain.ts` & `dataSource.ts`.
- Tất cả timestamp/lịch sử sử dụng ISO string và phút ICT (`Asia/Ho_Chi_Minh`), tách biệt hoàn toàn với cấu trúc bảng Postgres nội bộ.
