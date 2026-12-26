# 03 — ACTION CONTRACTS (CANONICAL ACTION REGISTRY)

Phiên bản: `1.1.0-provisional` | Static HTML triggers: **103** | Action ID chuẩn duy nhất: **1890** | Tổng occurrence trên 3 vai trò & mọi surface: **4822**.

- **Phân bổ vai trò**: Admin = 2235, Leader = 1526, Member = 1061
- **Phân bổ surface**: `sidebar`: 88 · `screen`: 3964 · `popover`: 105 · `keyboard`: 60 · `drag_drop`: 151 · `tab`: 214 · `bulk_bar`: 6 · `modal_l1`: 36 · `drawer`: 147 · `modal_l2`: 40 · `mobile_nav`: 5 · `mobile_menu`: 6
- **Toàn bộ dữ liệu máy đọc**: [action-registry.json](./contracts/action-registry.json) và [interaction-parity-matrix.json](../v40/inventories/interaction-parity-matrix.json).

## Chuẩn hóa Action ID & Occurrence ID
- `actionId`: Định danh hành vi nghiệp vụ duy nhất (vd `V40-MOD-04.EDIT`), nhất quán giữa `action-registry.json`, `interaction-parity-matrix.json` và Markdown.
- `occurrenceId`: Vị trí xuất hiện cụ thể trên DOM (`OCC-0001`, ...).
- `scenarioId`: Tình huống kiểm thử (`SCN-<CONTRACT>-<ROLE>-<SURFACE>-<SEQ>`).
- `testCaseId`: Bài kiểm thử (`TC-<CONTRACT>-<SLUG>`).

## Mẫu đối chiếu Action Registry (60 dòng đầu / tổng 1890 Action IDs)

| Action ID | Contract ID | Kind | Roles | Surfaces | HTML Handler | React Handler | DataSource Method | Occurrences | Test Case ID | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `V40-MOD-00.ABOUT` | `V40-MOD-00` | `READ` | Admin, Leader, Member | screen | `about` | `V40AppShell.about` | `getSession` | 3 | `TC-V40-MOD-00-ABOUT` | PARTIAL |
| `V40-MOD-00.CLOSE` | `V40-MOD-00` | `READ` | Admin, Leader, Member | keyboard | `close` | `V40AppShell.close` | `getSession` | 3 | `TC-V40-MOD-00-CLOSE` | PARTIAL |
| `V40-MOD-00.DEMO_SIGNOUT` | `V40-MOD-00` | `UI_ONLY` | Admin, Leader, Member | popover | `demo-signout` | `V40AppShell.demo_signout` | `getSession` | 3 | `TC-V40-MOD-00-DEMO_SIGNOUT` | MANUAL_REVIEW_REQUIRED |
| `V40-MOD-00.DENSITY` | `V40-MOD-00` | `UI_ONLY` | Admin, Leader, Member | screen | `density` | `V40Topbar.setDensity` | `setUiPreferences` | 3 | `TC-V40-MOD-00-DENSITY` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_0` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:0` | `V40AppShell.global_open_0` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_0` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_1` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:1` | `V40AppShell.global_open_1` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_1` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_10` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:10` | `V40AppShell.global_open_10` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_10` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_11` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:11` | `V40AppShell.global_open_11` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_11` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_12` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:12` | `V40AppShell.global_open_12` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_12` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_13` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:13` | `V40AppShell.global_open_13` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_13` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_14` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:14` | `V40AppShell.global_open_14` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_14` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_15` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:15` | `V40AppShell.global_open_15` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_15` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_16` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:16` | `V40AppShell.global_open_16` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_16` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_2` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:2` | `V40AppShell.global_open_2` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_2` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_3` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:3` | `V40AppShell.global_open_3` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_3` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_4` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:4` | `V40AppShell.global_open_4` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_4` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_5` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:5` | `V40AppShell.global_open_5` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_5` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_6` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:6` | `V40AppShell.global_open_6` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_6` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_7` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:7` | `V40AppShell.global_open_7` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_7` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_8` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:8` | `V40AppShell.global_open_8` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_8` | PARTIAL |
| `V40-MOD-00.GLOBAL_OPEN_9` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | keyboard | `global-open:9` | `V40AppShell.global_open_9` | `getSession` | 3 | `TC-V40-MOD-00-GLOBAL_OPEN_9` | PARTIAL |
| `V40-MOD-00.GLOBAL_SEARCH` | `V40-MOD-00` | `READ` | Admin, Leader, Member | screen | `global-search` | `V40CommandPalette.open` | `listAllScopedShifts` | 6 | `TC-V40-MOD-00-GLOBAL_SEARCH` | PARTIAL |
| `V40-MOD-00.GLOBAL_SEARCH_INPUT` | `V40-MOD-00` | `READ` | Admin, Leader, Member | keyboard | `global-search-input` | `V40CommandPalette.open` | `listAllScopedShifts` | 3 | `TC-V40-MOD-00-GLOBAL_SEARCH_INPUT` | PARTIAL |
| `V40-MOD-00.M39ACCOUNTS` | `V40-MOD-00` | `READ` | Admin, Leader, Member | popover | `m39Accounts` | `V40AppShell.m39accounts` | `getSession` | 3 | `TC-V40-MOD-00-M39ACCOUNTS` | PARTIAL |
| `V40-MOD-00.M39ISSUEGLOBAL` | `V40-MOD-00` | `READ` | Admin, Leader, Member | popover | `m39IssueGlobal` | `V40AppShell.m39issueglobal` | `getSession` | 3 | `TC-V40-MOD-00-M39ISSUEGLOBAL` | PARTIAL |
| `V40-MOD-00.NAV` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | screen | `nav` | `V40AppShell.nav` | `getSession` | 6 | `TC-V40-MOD-00-NAV` | PARTIAL |
| `V40-MOD-00.NAV_ADMIN` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:admin` | `V40AppShell.nav_admin` | `getSession` | 3 | `TC-V40-MOD-00-NAV_ADMIN` | PARTIAL |
| `V40-MOD-00.NAV_ANALYTICS` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:analytics` | `V40AppShell.nav_analytics` | `getSession` | 3 | `TC-V40-MOD-00-NAV_ANALYTICS` | PARTIAL |
| `V40-MOD-00.NAV_AUDIT` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:audit` | `V40AppShell.nav_audit` | `getSession` | 3 | `TC-V40-MOD-00-NAV_AUDIT` | PARTIAL |
| `V40-MOD-00.NAV_BRAND_CATALOG` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:brand-catalog` | `V40AppShell.nav_brand_catalog` | `getSession` | 3 | `TC-V40-MOD-00-NAV_BRAND_CATALOG` | PARTIAL |
| `V40-MOD-00.NAV_BRANDS` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:brands` | `V40AppShell.nav_brands` | `getSession` | 3 | `TC-V40-MOD-00-NAV_BRANDS` | PARTIAL |
| `V40-MOD-00.NAV_CAMPAIGNS` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:campaigns` | `V40AppShell.nav_campaigns` | `getSession` | 3 | `TC-V40-MOD-00-NAV_CAMPAIGNS` | PARTIAL |
| `V40-MOD-00.NAV_DATA_QUALITY` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:data-quality` | `V40AppShell.nav_data_quality` | `getSession` | 3 | `TC-V40-MOD-00-NAV_DATA_QUALITY` | PARTIAL |
| `V40-MOD-00.NAV_MAINTENANCE` | `V40-MOD-00` | `NAVIGATION` | Admin | sidebar | `nav:maintenance` | `V40AppShell.nav_maintenance` | `getSession` | 1 | `TC-V40-MOD-00-NAV_MAINTENANCE` | MANUAL_REVIEW_REQUIRED |
| `V40-MOD-00.NAV_MORE` | `V40-MOD-00` | `NAVIGATION` | Admin | mobile_nav | `nav:more` | `V40AppShell.nav_more` | `getSession` | 1 | `TC-V40-MOD-00-NAV_MORE` | MANUAL_REVIEW_REQUIRED |
| `V40-MOD-00.NAV_PAYROLL` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:payroll` | `V40AppShell.nav_payroll` | `getSession` | 3 | `TC-V40-MOD-00-NAV_PAYROLL` | PARTIAL |
| `V40-MOD-00.NAV_PAYROLL_TAB_PERSONAL` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:payroll?tab=personal` | `V40AppShell.nav_payroll_tab_personal` | `getSession` | 3 | `TC-V40-MOD-00-NAV_PAYROLL_TAB_PERSONAL` | PARTIAL |
| `V40-MOD-00.NAV_PLATFORMS` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:platforms` | `V40AppShell.nav_platforms` | `getSession` | 3 | `TC-V40-MOD-00-NAV_PLATFORMS` | PARTIAL |
| `V40-MOD-00.NAV_RESOURCES` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader | sidebar | `nav:resources` | `V40AppShell.nav_resources` | `getSession` | 2 | `TC-V40-MOD-00-NAV_RESOURCES` | PARTIAL |
| `V40-MOD-00.NAV_RULES` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader | sidebar | `nav:rules` | `V40AppShell.nav_rules` | `getSession` | 2 | `TC-V40-MOD-00-NAV_RULES` | PARTIAL |
| `V40-MOD-00.NAV_STAFF` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:staff` | `V40AppShell.nav_staff` | `getSession` | 3 | `TC-V40-MOD-00-NAV_STAFF` | PARTIAL |
| `V40-MOD-00.NAV_STORAGE` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:storage` | `V40AppShell.nav_storage` | `getSession` | 3 | `TC-V40-MOD-00-NAV_STORAGE` | PARTIAL |
| `V40-MOD-00.NAV_WORKFORCE` | `V40-MOD-00` | `NAVIGATION` | Admin, Leader, Member | sidebar | `nav:workforce` | `V40AppShell.nav_workforce` | `getSession` | 3 | `TC-V40-MOD-00-NAV_WORKFORCE` | PARTIAL |
| `V40-MOD-00.NAVIGATE_T_NG_QUAN` | `V40-MOD-00` | `NAVIGATION` | Admin | mobile_nav | `navigate:Tổng quan` | `V40AppShell.navigate_t_ng_quan` | `getSession` | 1 | `TC-V40-MOD-00-NAVIGATE_T_NG_QUAN` | MANUAL_REVIEW_REQUIRED |
| `V40-MOD-00.NAVIGATE_TR_C_TI_P` | `V40-MOD-00` | `NAVIGATION` | Admin | mobile_nav | `navigate:Trực tiếp` | `V40AppShell.navigate_tr_c_ti_p` | `getSession` | 1 | `TC-V40-MOD-00-NAVIGATE_TR_C_TI_P` | MANUAL_REVIEW_REQUIRED |
| `V40-MOD-00.NOTIFICATIONS` | `V40-MOD-00` | `READ` | Admin, Leader, Member | sidebar, popover | `notifications` | `V40AppShell.notifications` | `getSession` | 9 | `TC-V40-MOD-00-NOTIFICATIONS` | PARTIAL |
| `V40-MOD-00.NOTIFY_PREF` | `V40-MOD-00` | `READ` | Admin, Leader, Member | popover | `notify-pref` | `V40AppShell.notify_pref` | `getSession` | 3 | `TC-V40-MOD-00-NOTIFY_PREF` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_001` | `V40-MOD-00` | `CREATE` | Admin, Leader, Member | popover | `notify-route:N-001` | `V40AppShell.notify_route_n_001` | `getSession` | 3 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_001` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_002` | `V40-MOD-00` | `READ` | Admin, Leader | popover | `notify-route:N-002` | `V40AppShell.notify_route_n_002` | `getSession` | 2 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_002` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_003` | `V40-MOD-00` | `READ` | Admin, Leader | popover | `notify-route:N-003` | `V40AppShell.notify_route_n_003` | `getSession` | 2 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_003` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_004` | `V40-MOD-00` | `APPROVE` | Admin, Leader | popover | `notify-route:N-004` | `V40AppShell.notify_route_n_004` | `getSession` | 2 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_004` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_005` | `V40-MOD-00` | `READ` | Admin, Leader, Member | popover | `notify-route:N-005` | `V40AppShell.notify_route_n_005` | `getSession` | 3 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_005` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_006` | `V40-MOD-00` | `IMPORT` | Admin, Leader | popover | `notify-route:N-006` | `V40AppShell.notify_route_n_006` | `getSession` | 2 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_006` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_007` | `V40-MOD-00` | `READ` | Admin, Leader, Member | popover | `notify-route:N-007` | `V40AppShell.notify_route_n_007` | `getSession` | 3 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_007` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_008` | `V40-MOD-00` | `CREATE` | Admin | popover | `notify-route:N-008` | `V40AppShell.notify_route_n_008` | `getSession` | 1 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_008` | MANUAL_REVIEW_REQUIRED |
| `V40-MOD-00.NOTIFY_ROUTE_N_009` | `V40-MOD-00` | `APPROVE` | Admin, Leader, Member | popover | `notify-route:N-009` | `V40AppShell.notify_route_n_009` | `getSession` | 3 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_009` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_010` | `V40-MOD-00` | `APPROVE` | Admin, Leader, Member | popover | `notify-route:N-010` | `V40AppShell.notify_route_n_010` | `getSession` | 3 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_010` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_011` | `V40-MOD-00` | `READ` | Admin, Leader, Member | popover | `notify-route:N-011` | `V40AppShell.notify_route_n_011` | `getSession` | 3 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_011` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_012` | `V40-MOD-00` | `REJECT` | Admin, Leader, Member | popover | `notify-route:N-012` | `V40AppShell.notify_route_n_012` | `getSession` | 3 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_012` | PARTIAL |
| `V40-MOD-00.NOTIFY_ROUTE_N_013` | `V40-MOD-00` | `APPROVE` | Admin, Leader, Member | popover | `notify-route:N-013` | `V40AppShell.notify_route_n_013` | `getSession` | 3 | `TC-V40-MOD-00-NOTIFY_ROUTE_N_013` | PARTIAL |
