# RC19 Owner acceptance matrix

Baseline `d1f65c0820b4e15a2f7225bd7d974f813193e490`. Scope follows the Antigravity D1F65C08 and BDBC11AD acceptance reports and the local Staff follow-up. The Staff fix is included in the release checkpoint. Focused authenticated evidence applies to the isolated modified tree; baseline evidence is not a full acceptance of the final commit.

| Owner ID | Evidence and remaining scope |
|---|---|
| 01 | VERIFIED: 670-row import, D01 and interactive import evidence |
| 02 | VERIFIED: D01/D02, import source and agency mapping |
| 03 | VERIFIED: import row edit UI and D01 |
| 04 | VERIFIED: import bulk edit UI |
| 05 | VERIFIED: import column filters |
| 06 | VERIFIED: Admin/Leader CSV and XLSX; Member denied |
| 07 | VERIFIED: D01/D03 registration brand |
| 08 | VERIFIED: Leader/Admin bulk assignment UI/API and PG17 readback |
| 09 | VERIFIED: attendance role matrix and D08 arrival UI |
| 10 | VERIFIED: D06 and five-tab shift detail |
| 11 | PARTIAL: local photo/RPC acceptance; real Drive upload needs approved G11 canary |
| 12 | VERIFIED: four-eyes review and D08 |
| 13 | VERIFIED scoped: Strict Payroll #86 B1/B2 and combined lifecycle on recorded SHA |
| 14 | VERIFIED: D07/D09 report ordering |
| 15 | VERIFIED scoped: D10/D11, STG-09 HTTP and persisted readback |
| 16 | PENDING: real Drive report upload and byte readback |
| 17 | PENDING: real Drive provisioning and ACL canary; diagnostics alone insufficient |
| 18 | VERIFIED: D1F65C08 Brand CRUD, grant/revoke and isolation; direct Brand switching UX issue remains |
| 19 | VERIFIED scoped: authenticated login and invalid password at responsive sizes on local modified tree |
| 20 | VERIFIED scoped: role navigation and negative Member API checks on local modified tree |
| 21 | VERIFIED scoped: 1440/768/390 navigation overflow and 320 Staff restricted state on local modified tree |
| 22 | NO-GO: final release, recovery, migration and production acceptance remain separate gates |
| 23 | VERIFIED: KAO segments, notes and idempotent import with PG17 readback |

Evidence provenance: Unified #460, Strict #86, Brand ID18 and the Antigravity reports retain their original SHA and scope. Local Staff regression and navigation were run against the modified isolated build. G11 fail-closed returned 403 STORAGE_PROBE_ORIGIN_INVALID; this is not a provider upload. Full Business UAT on a future committed candidate requires an explicit applicability review.
