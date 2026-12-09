# RC19 W4 unified release — one-shot Production cutover plan

**Status: REVIEW ONLY / NO-GO. No executable Production migration allowlist or deploy authorization.**

This replaces the obsolete Batch01.3.1 seven-file command example. Master [#80](https://github.com/anhkienk4-max/live-app-main/issues/80) governs original 66 gates. The plan is not an instruction to execute now.

## 1. Reviewed checkpoints (06 Dec 2026 ICT)

- Target: Supabase Production `egdjnpmoasarrttvhgds`, Vercel `livestream-ops-demo`, `ops5729.top`.
- Review PR [#194](https://github.com/anhkienk4-max/live-app-main/pull/194), base main `9b5f3889b243f9ee795e4466a18f24cd896c162f`. Technically green checkpoint `f8cd2d437ff2555ff16af912b0279539bb4e9133`, all 11 workflows SUCCESS, including [push CI 47668553970](https://github.com/anhkienk4-max/live-app-main/actions/runs/47668553970), [PR CI 47668548588](https://github.com/anhkienk4-max/live-app-main/actions/runs/47668548588), [Storage 47668554023](https://github.com/anhkienk4-max/live-app-main/actions/runs/47668554023) and [D08 UI 47668548583](https://github.com/anhkienk4-max/live-app-main/actions/runs/47668548583). Not final frozen release.
- Prior strict temporal [47631121239](https://github.com/anhkienk4-max/live-app-main/actions/runs/47631121239) completed SUCCESS: 20/20 actual same-fixture stages, app64279867/harnessbc54642f, synthetic Drive. Retain evidence; new canonical migration requires final exact-candidate convergence, including post-lock recovery replay. Do not repeat identical old-SHA runs.
- Historical recovery: prior117+42=159 with same-runtime GoTrue and business preservation scoped PASS; Owner supplied new canonical CLI receipt117+43=160, latest20261206131000, 117 original receipts unchanged, 10/10 business-table parity, Auth core rows unchanged, ACL verified, RAM cleaned. [Recorded evidence](docs/rc19/W4_D08_HISTORICAL_PROMOTION_EVIDENCE.json). That retained checkpoint verified 162 canonical SQL / 43 forward paths. The candidate now adds the scheduler-notification forward fix; retained160 evidence remains immutable and does not certify the new161 projection. Managed Auth on the new160 baseline and full recovery remain separate.
- Retained verified encrypted Google Drive backup, four files, 15,025,604 bytes, no duplicate export or restore. Two authorized October parent metadata corrections after the archive are a known freshness delta. Reconcile at cutover; do not call the old archive an exact current copy or silently lose the repair.
- Current authenticated app Drive OAuth refresh token, read/write capability and attendance preflight scoped PASS, [diagnostics](https://github.com/anhkienk4-max/live-app-main/issues/165#issuecomment-7455118550). No actual canary until approved cutover.
- Production deployment `dpl_B2vKu9EzXWgxWhLQFV5m1oZtRmE9`, historical anchor `dpl_GHPSqMNBQ1yMVwGGGkZn1ygd8N3E`: exact legacy build SHA unknown; no rollback authorization. WAN owner HOLD remains. Owner manages direct link sharing; preserve all app authorization, ACL guards and existing folder structure.

## 1.1. Current evidence reconciliation (08 Dec 2026 ICT; review only)

Reviewed application `c16aeba59c50c03c42e7c02f5e4d0a554aab7bca`, Git tree `9d9535ee13b022f5753ef8354344a673b057460f`. Integration checkpoint `c66c89ee542f60d1f010d4a32c6a8123207ce0c6` differs only in CI markers/workflows and Project Memory; ten exact-checkpoint technical workflows succeeded (Unified [#388](https://github.com/anhkienk4-max/live-app-main/actions/runs/48014939755), [#389](https://github.com/anhkienk4-max/live-app-main/actions/runs/48014948346)). This is a pinned application source candidate, **not final release freeze**.

- [Fast scoped parallel #1](https://github.com/anhkienk4-max/live-app-main/actions/runs/48012479163), harness `26097e62d4148391b439ad508738c8c12c122f69`: four independent jobs SUCCESS; combined/overnight scoped PASS, 17 lifecycle steps, 7200-second approved synthetic actual => 720000 VND, five locked payroll lines total 726200 VND, own payslip 726000 VND, six gallery cases, actual Exchange scheduler/concurrency and receipt-aware recovery scoped PASS, authenticated Swap browser job SUCCESS. Overall elapsed 13m25s. Artifacts 16147061426/16146257925/16146016975/16146351549; sanitized log and validator readback, raw ZIP not independently unpacked here.
- [Isolated D matrix and WAN-disabled #1](https://github.com/anhkienk4-max/live-app-main/actions/runs/48014939906), harness `e5260ac042125cfffe0b5437a15670d03718286c`, artifact [16147850674](https://github.com/anhkienk4-max/live-app-main/actions/runs/48014939906/artifacts/16147850674), API digest `sha256:67f8b09a847a42c6a8312fcab62e862b95d7b78c986410869528b551f8ae0f9f` (metadata only). Job SUCCESS; source validator requires full 13-case D browser matrix, seven backend cases and WAN-disabled probe for Admin/Leader/Member, 4 remote HTTP503 responses each, zero browser media requests and sessions, anonymous401, official link and local capture/stop. D11 actual provider and real WAN still unaccepted. No duplicate WAN run needed; old queued #70 should be canceled by Owner, not #176.
- [Owner-local canonical161 rehearsal](https://github.com/anhkienk4-max/live-app-main/issues/80#issuecomment-7489666939): reported actual 117+44=161, exact receipts, Auth cold start, seven nonempty business tables, scheduler catalog, RAM cleanup. Empty historical staffing/swap/payroll tables and paused cron limit scope; raw local receipt bytes not independently rehashed here. Do not repeat backup/restore.
- Owner explicitly defers comparison to Strict #176 for now. Retain prior real scheduler #174 scoped PASS. No automatic waiver or promotion of full 06.04 or full 07.07. Original WAN exclusion decision and 66-item denominator remain unchanged.

## 2. Migration contract — review inventory only

Source: [W4_HISTORICAL_UPGRADE_INVENTORY.json](docs/rc19/W4_HISTORICAL_UPGRADE_INVENTORY.json), validated by [historical plan helper](scripts/rc19-w4-historical-forward-plan.mjs). At the checkpoint above every one of the 44 inventory forward file Git blobs matches the exact tree. Original inventory status fields are historical offline evidence; do not relabel its receipt fields to imply Production execution.

Before authorizing execution, read-only compare exact live 117 receipt version set, full statement arrays including dimensions, Auth logical catalog and all approved migration hashes against the retained evidence. 163 canonical source files are not the number of Production receipts. Exclude the 21 historical alias versions and fresh-runtime bridge versions; never replay or repair historical receipts merely to align filenames. Any drift stops the cutover. A full fresh-environment reset or unrestricted migration push is not a reviewed Production procedure.

| Order | Version | Canonical file |
| ---: | --- | --- |
| 1 | `20261112000000` | `20261112000000_rc19_c2_calendar_overlap_range.sql` |
| 2 | `20261112120000` | `20261112120000_rc19_audit_history_keyset.sql` |
| 3 | `20261112130000` | `20261112130000_rc19_c6_import_source_reconciliation.sql` |
| 4 | `20261113083000` | `20261113083000_rc19_c4_audit_dependency.sql` |
| 5 | `20261113084154` | `20261113084154_rc19_c4_atomic_staffing_replacement.sql` |
| 6 | `20261115120000` | `20261115120000_rc19_w4_legacy_segment_compatibility.sql` |
| 7 | `20261115130000` | `20261115130000_rc19_w4_segmented_manual_assignment.sql` |
| 8 | `20261115140000` | `20261115140000_rc19_w4_pass_swap_segment_preservation.sql` |
| 9 | `20261115174231` | `20261115174231_rc19_w4_retire_unguarded_swap_approval.sql` |
| 10 | `20261116120000` | `20261116120000_rc19_w4_swap_preflight_and_segment_capacity.sql` |
| 11 | `20261117160000` | `20261117160000_rc19_w4_pass_recipient_visibility.sql` |
| 12 | `20261118140000` | `20261118140000_rc19_w4_atomic_overtime_payroll_sync.sql` |
| 13 | `20261118150000` | `20261118150000_rc19_w4_overtime_payroll_defect_fixes.sql` |
| 14 | `20261124093722` | `20261124093722_rc19_w4_attendance_assignment_links.sql` |
| 15 | `20261124104803` | `20261124104803_rc19_w4_actual_assignment_evidence.sql` |
| 16 | `20261124120000` | `20261124120000_rc19_w4_import_staffing_integrity.sql` |
| 17 | `20261124150000` | `20261124150000_rc19_w4_deltac_live_monitoring_sharing.sql` |
| 18 | `20261125042222` | `20261125042222_rc19_w4_delta_d_incident_foundation.sql` |
| 19 | `20261125042647` | `20261125042647_rc19_w4_delta_d_atomic_replacement.sql` |
| 20 | `20261125175629` | `20261125175629_rc19_w4_delta_d_workforce_monthly_read_model.sql` |
| 21 | `20261125175702` | `20261125175702_rc19_w4_delta_d_note_workflow_v1.sql` |
| 22 | `20261126051534` | `20261126051534_rc19_w4_d3_report_revision_snapshot.sql` |
| 23 | `20261126120000` | `20261126120000_rc19_w4_d3_external_operational_summary.sql` |
| 24 | `20261126130000` | `20261126130000_rc19_w4_canonical_agency_membership.sql` |
| 25 | `20261126140000` | `20261126140000_rc19_w4_workforce_monthly_scope_totals.sql` |
| 26 | `20261126150000` | `20261126150000_rc19_w4_segment_aware_pass_swap.sql` |
| 27 | `20261127090000` | `20261127090000_rc19_w4_workforce_monthly_full_scope_totals.sql` |
| 28 | `20261127100000` | `20261127100000_rc19_w4_segment_aware_swap_receipts.sql` |
| 29 | `20261128100000` | `20261128100000_rc19_w4_reports_agency_code_filter.sql` |
| 30 | `20261128120757` | `20261128120757_rc19_w4_fix_swap_receipt_replay_actor_binding.sql` |
| 31 | `20261129074442` | `20261129074442_rc19_w4_historical_replacement_actuals.sql` |
| 32 | `20261129130000` | `20261129130000_rc19_w4_kao_atomic_repair_rollback.sql` |
| 33 | `20261129140000` | `20261129140000_rc19_w4_segment_assignment_conflict.sql` |
| 34 | `20261129160000` | `20261129160000_rc19_w4_segment_staffing_lifecycle.sql` |
| 35 | `20261130100000` | `20261130100000_rc19_w4_staff_incident_history.sql` |
| 36 | `20261130110000` | `20261130110000_rc19_w4_standalone_incident_workflow.sql` |
| 37 | `20261130120000` | `20261130120000_rc19_w4_incident_replacement_dedup.sql` |
| 38 | `20261201053955` | `20261201053955_rc19_w4_note_review_reasons.sql` |
| 39 | `20261201071532` | `20261201071532_rc19_w4_report_review_version.sql` |
| 40 | `20261201100000` | `20261201100000_rc19_w4_media_session_authority.sql` |
| 41 | `20261201120000` | `20261201120000_rc19_w4_pass_swap_preparing_eligibility.sql` |
| 42 | `20261202073805` | `20261202073805_rc19_w4_swap_segment_expiry.sql` |
| 43 | `20261206131000` | `20261206131000_rc19_w4_verified_arrival.sql` |
| 44 | `20261207081441` | `20261207081441_rc19_w4_scheduler_expiry_notification.sql` |

The table is a review aid, not an execution allowlist. Use the manifest's complete path, SHA-256 and Git blob, not only names. Required candidate terminal ledger if baseline is unchanged: 161 receipts, latest 20261207081441, 117 original full rows intact, exact statement receipts for 44 forward files. Retained canonical160 rehearsal is not relabeled as161 evidence. The final production operator sequence and allowlist require separate approval, same reviewed CLI statement handling and verified recovery prerequisites. Do not run the old seven-file example, fabricate receipts, or use the isolated archive runner on Production.

## 3. Release sequence and hard stops

Owner decision 06 Dec ICT ([#80](https://github.com/anhkienk4-max/live-app-main/issues/80#issuecomment-7455467879)): consolidated Hosted Disposable UAT instead of a new Staging/Preview; remote WAN excluded from this release, original 02.10/L01–L15 remain unaccepted. For the reviewed WAN-excluded candidate require `MEDIA_REMOTE_WAN_DEFERRED=true`, `MEDIA_VIEWER_ENABLED=false`, `MEDIA_DEV_EPHEMERAL_KEY_ENABLED=false` and `NEXT_PUBLIC_MEDIA_PLAYER_UI_ENABLED=false`. Verify local capture/official links and non-media core role workflows, no remote viewer polling or publisher credentials, and separately verify existing gateway/session access is not active. Source flags are not proof of deployed settings or gateway revocation. Do not change Production configuration before Owner GO.

| Step | Required before advancing | Action |
| --- | --- | --- |
| A. Acceptance and freeze | Original pre-deployment 06.03–06.05 business gates, strict temporal result, reviewed final source, no unresolved source changes; real Drive G11 is a separate post-approved-deploy gate, not waived | Record immutable candidate SHA/tree and exact push/PR test attestations; no merge |
| B. Hosted Disposable UAT (original Staging UAT gate) | Explicitly authorized consolidated non-production path, isolated target and provider scope, exact candidate | Admin/Leader/Member workflows and independent DB readback. Never use Production credentials or records for test writes |
| C. Preflight | Current backup freshness/recovery, historical provenance or separately reviewed replacement recovery strategy, candidate binding, required WAN release-scope decision | Record signed scope, source/deployment target, ledger state, recovery operator, maintenance window and current Drive diagnostics |
| D. Owner GO | A–C and all mandatory original gates reviewed; explicit release approval | Approve final source and 44-file execution allowlist plus recovery target. Confirm Vercel automatic main deploy cannot race DB migration; if unverified, STOP before merge |
| E. Merge and migration | D; exact intended merge source and no automatic deployment race | Merge only reviewed PR, execute approved ordered migration plan using pinned CLI semantics, independently verify 117+44 ledger, app catalog and required scheduler state |
| F. Single deployment | E PASS; exact release tree and provenance, approved Production target | Build/deploy from clean exact approved checkout. Bind RC19_BUILD_COMMIT_SHA to actual source commit, record build workflow run if applicable; never populate a historical unknown SHA by guess. Capture immutable deployment ID, verify candidate source before domain promotion. No probe-only deployment |
| G. Post-deploy G11 and UAT | Exact deployment ID/SHA and DB binding confirmed through authenticated runtime | Execute single approved time-bounded G11 canary, independent provider and audit readback, then approved role/business smoke and Production UAT |
| H. Monitoring | UAT PASS | Monitor error rates, Auth, DB locks and critical workflows during reviewed window. Record stop/recovery decision, not a silent release promotion |

**Git auto-deploy guard:** the reviewed candidate explicitly sets `git.deploymentEnabled.main=false` and keeps the integration branch disabled. This is a source-level safeguard, not confirmation of the live project's Git connection or deployment settings. Before merge, independently confirm the live project cannot auto-promote a Git deployment (including existing hooks or queued jobs); perform only the separately authorized manual deployment after migration. If that evidence is missing, stop before merge. Do not alter the Production project settings solely to collect evidence.

Any unexpected ledger, identity, data, permission or release-source change is a hard stop. At partial migration failure, preserve actual ledger and diagnose against reviewed recovery; never blindly re-run the whole set or switch the old deployment. No automatic reverse migration or restore of retired RPC EXECUTE privileges.

## 4. Forward recovery source binding and stop procedure (review only)

Owner [decision 08 Dec](https://github.com/anhkienk4-max/live-app-main/issues/80#issuecomment-7505304475): prioritize receipt-aware forward recovery on schema161 rather than reconstructing the unknown legacy deployment source. Historical deployment provenance remains UNKNOWN; no blind rollback. The retained 160-era source `45284201f13cd13c1fa4e240df91c42a615d0580` remains historical evidence only.

### 4.1. Reviewed recovery candidate

| Binding | Value / scope |
| --- | --- |
| Application source | `c16aeba59c50c03c42e7c02f5e4d0a554aab7bca` |
| Git tree | `9d9535ee13b022f5753ef8354344a673b057460f` |
| Forward ledger | 161 receipts, latest 20261207081441, subject to exact live 117 baseline verification |
| Historical Auth/schema compatibility | Owner-local canonical161 scoped PASS (see §1.1) |
| Receipt-aware authorization/replay | Fast #1 recovery scoped PASS, same application SHA; validator requires nine retired RPC denials, five authenticated SQLSTATE42501 denials, three receipts and distinct GoTrue replay unchanged |
| Nonempty business and locked payroll | Fast #1 combined/overnight scoped PASS; separate fixtures, not proof of complete same-fixture strict recovery |
| Recovery immutable deployment ID | NOT YET BOUND; no new deployment permitted before Owner GO |
| Full 07.07 | PENDING remaining evidence and reviewed operational binding |

This pins a candidate source/tree, not a deployment or a preapproved alternate binary. Do not use it as an automatic alias-switch target. If the release tree changes, re-evaluate compatibility and evidence scope; workflow-only changes may be reviewed by explicit Git tree diff, not assumed equivalent. Before release, Owner approves exact final source, recovery strategy, operator, stop conditions and the approved target; at authorized deployment bind immutable ID to actual source, ledger, provider and release provenance. A forward repair built after a failure requires its own reviewed compatible SHA, tests and explicit approval. Keep legacy deployments retained but do not restore retired EXECUTE grants or reverse migrations.

### 4.2. Operator checklist and hard stops

Owner designates the cutover/recovery operator and approval window before any write. No credentials or raw Production data in issues, chat or hosted test fixtures.

| Trigger | Stop action | Evidence required before proceeding |
| --- | --- | --- |
| Baseline 117 differs, unknown receipt/hash, stale backup or unresolved data delta | Stop before merge/migration; preserve retained archives; read-only reconcile current state | Exact ledger + statement array parity, known October parent correction reconciliation, verified restore evidence and Owner-approved freshness |
| Live Git deployment automation/hooks cannot be excluded | Stop before merge | Verify main project Git settings and hooks/queued builds; two unused projects to be disconnected only when authorized, retain project/deployment/domain/secret records |
| Migration fails or only partially applies | Stop next migration and deployment; preserve actual ledger and logs; avoid replaying entire batch | Compare exact applied versions/statements and catalog, review bounded compatible forward repair and authorize it |
| Deployment identity, DB target, Auth or WAN fail-closed differs | Do not promote candidate or reopen affected writes; maintain controlled maintenance state using approved operator procedure | Immutable build/deployment identity, actual target binding, role denials, flags and gateway/session checks |
| Payroll, receipt/history, provider or scope regression | Stop affected operations and canary, preserve audit and readbacks; do not delete or alter historical records | Reconcile actual business state, reproduce on isolated candidate, prove repair on compatible schema, obtain Owner approval |
| Recovery necessary after schema161 | Do not blindly switch alias to old deployment; do not restore retired grants or reverse migrations | Explicitly reviewed receipt-aware forward repair source/tree, fresh exact-CI and applicable runtime evidence, recovery deployment ID and verified ledger binding |

Do not run the old backup example or create a duplicate archive. Actual preflight freshness, live automation guard, operator sign-off, remaining acceptance and explicit Owner GO are still pending. See [Backup and G11 runbook](docs/releases/RC19_W4_PRODUCTION_BACKUP_AND_G11_RUNBOOK.md) for the existing scope and canary window. No production mutation is authorized by this section.

## 5. Post-deploy evidence

Read-only authenticated `/api/internal/release-provenance`, `/api/internal/file-provider-diagnostics`, `/api/workforce/self-attendance-photo/preflight` must confirm actual final deployment identity, current Supabase target and server binding, configured Drive provider, read/capability and app-side access checks. Record approved synthetic upload/readback SHA-256, parent ID, audit receipt, cleanup and relogin under G11 only in the authorized window. Keep all real operational data, photos, Drive ACLs and backup archives unchanged by smoke tests.

No source freeze, Production merge, DB migration, deploy, staging or canary is performed by this documentation.
