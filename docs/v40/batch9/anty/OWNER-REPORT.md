# BÁO CÁO TIẾN ĐỘ ANTY (`MOD-00`–`MOD-15`, SONG SONG CODEX 6 LUNA)

- **Repository**: `anhkienk4-max/live-app-main`
- **Branch**: `feat/v40-full-react-frontend` (PR `#214` OPEN — CHƯA MERGE)
- **Mốc bàn giao (9.7C)**: `aeeac25451098a41c70eb1221531adf61afc8ece`
- **Next.js Build ID gần nhất**: `GXg1DKWlCF_Wrliu_-qim`
- **HTML Chuẩn SHA-256**: `901013e1a6abd1911afab14c7c65c06d6bdf14fd944651bbf46e20c16afee838`
- **Luna (`origin/codex/luna-v40-ui-parity-16-30`)**: `LUNA_BASE_UNCONFIRMED` / `LUNA_DIFF_UNAVAILABLE` (khóa tuyệt đối 10 file màn hình Luna).
- **Owner Acceptance**: **`PENDING`**

---

## 1. Các mốc Commit & Push đã xác minh

1. **`3604700463d4327027d079dc2e7b4b606a6a645f`**: Khởi tạo tài liệu phối hợp `docs/v40/batch9/anty/` và bỏ override CSS mobile sai ở `app/styles/v40-p01-foundation.css` (`.x-quick` & `#p-bar`).
2. **`938901e837ff6eec70abac5af69521dcad2d0357` (P0 Data Parity — `MOD-17`)**:
   - Khôi phục `createSeedSkus(shifts?)` đúng chuẩn 72 SKU (`8` brands × `9` names từ HTML `seed()`, `64 active / 8 draft`).
   - Bảo toàn `V40ProductSku` schemaHash (`74a81d12...`); bổ sung `createSeedHtmlSkuMeta()`, `linkedSkusCount = 9`/brand, phân quyền `Admin=72 / Leader=36 / Member=32`, nâng cấp `STORAGE_KEY = 'ada_v40_demo_v3'` và xóa key cũ `ada_v40_demo_v2` khi init/`resetDemo()`.
   - Xuất báo cáo đối soát `docs/v40/batch9/anty/demo-data-parity.json` cho toàn bộ dataset `MOD-00`–`MOD-30`.
3. **`[Pending current commit]` (`MOD-01` Dashboard Parity)**:
   - `components/v40/screens/V40HomeScreen.tsx`: sửa lỗi sort timeline A→Z, bổ sung `resolveTimelineLiveState` đủ 6 trạng thái (`planned`, `preparing`, `live`, `paused`, `done`, `waiting`), đồng bộ legend `.sd8-viz-legend`, và áp dụng ngưỡng `soon = 120` phút cho KPI `Sắp bắt đầu` (`4 -> 1`).

---

## 2. Kết quả đo Pixel Diff `MOD-01` Dashboard (Trước `723c7116` vs Sau `after-002`)

| Case ID | Trước sửa (`final-9.8`) | Sau sửa (`after-002`) | Giảm | StyleDiff / Overflow | Trạng thái |
| --- | --- | --- | ---: | --- | --- |
| `01-dashboard-1440` | `120,644 px` (`9.3090%`) | **`7,008 px` (`0.5407%`)** | **`-94.2%`** | `0` / `0px` | `PARTIAL` |
| `01-dashboard-768` | `31,524 px` (`4.0085%`) | **`2,305 px` (`0.2931%`)** | **`-92.7%`** | `5` / `0px` | `PARTIAL` |
| `01-dashboard-390` | `78,020 px` (`23.7028%`) | **`1,331 px` (`0.4044%`)** | **`-98.3%`** | `5` / `0px` | `PARTIAL` |

- **Kiểm tra đi kèm Build `GXg1DKWlCF_Wrliu_-qim`**: ESLint `--max-warnings=0` PASS, `tsc` PASS, Node tests **17/17 PASS**, Playwright `v40-network-isolation.spec.ts` + `v40-e2e-journeys.spec.ts` **2/2 PASS**, `0` console/page errors.

---

## 3. Các module đang tiếp tục (`PARTIAL`)

- `MOD-02` (`02-profile-390`: đang kiểm tra nguyên nhân lệch `50.0292%`), `MOD-04/06/07/13`, `MOD-05`, `MOD-08/09`, `MOD-10`, `MOD-11`, `MOD-12`, `MOD-14/15`, `MOD-03`, `MOD-00` và kiểm thử hành vi `OCC-4394` + 1.265 Action ID / 3.473 lượt.
