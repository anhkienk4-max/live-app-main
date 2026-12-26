# 04 — VIEW MODELS & ARCHITECTURE BOUNDARY

## Kiến trúc 5 lớp chuẩn V40
```
1. Presentation Layer     (components/v40/** + app/styles/v40/v40-html-exact.css)
         │  Chỉ nhận View Models + Callbacks + Capabilities (0 SQL, 0 Supabase, 0 fetch trực tiếp)
         ▼
2. UI State / Controller  (hooks React quản lý filter, search, tab, view mode, modal stack, STALE_DATA, pending/retry)
         │  Chống bấm đúp (in-flight lock), giữ nguyên form input khi lỗi / xung đột version
         ▼
3. Typed Data Interface   (lib/v40-frontend/contracts/dataSource.ts -> V40DataSource)
         │  Strict TypeScript (zero any), async V40AsyncResult<T>
         ▼
4. Adapters & Mappers     (Anty: lib/v40-frontend/demo-adapters/  |  Codex Phase 2: lib/v40-backend/)
         │
         ▼
5. Data Source            (Demo Store cố định từ HTML V40   |   Real API / RPC / Supabase ở Phase 2)
```

## Danh sách 31 Module Contracts (`V40-MOD-00`..`V40-MOD-30`)
Xem chi tiết schemaHash, phương thức và trạng thái từng module tại [contract-registry.json](./contracts/contract-registry.json).
