# APP OPS incremental release traceability register — 2026-12-13 ICT

Planning-only crosswalk for the Owner-approved incremental roadmap. Canonical PG-001..122 unchanged; primary PG allocation: [PR #186 comment](https://github.com/anhkienk4-max/live-app-main/pull/186#issuecomment-7656226919). This file does not add task IDs, certify implementation, change issue states, or approve deployment. 65 extension aliases and 105 business criteria overlap PG and RC19; never sum denominators. Current R0 gates, WAN deferral and BI HOLD remain controlling. Do not start post-GO implementation before the active release is accepted. Required R0 security/privacy/backup/restore/critical defects are NOT deferred.

## Release / issue organization
These are planned milestone names, not GitHub milestone objects. Reuse listed tickets; their RC19 scope remains in RC19, link only gap follow-ups after acceptance. Do not move active RC19 issues to a post-GO milestone. #80 remains RC19 master and decision authority; draft PR #186 holds the post-GO roadmap; #195 owns LEG. No duplicate issues for aliases. Create a release issue only when existing coverage has been checked and a release actually becomes READY; otherwise use this index. A release can contain multiple PG/alias/criterion links; do not close a source issue merely because an alias is mapped.

| Proposed milestone | Incremental slots / focus | Existing issue anchors (not reassigned) | Gate |
|---|---|---|---|
| V1.0 | 1.0.0 baseline; 1.0.1 stabilization; 1.0.2 Reports UX; 1.0.3 Storage UX; 1.0.4 business flow; 1.0.5 maintenance; 1.0.6 recovery | #80 #173 #174 #175 #41 #79 #84 #85 #90 #97 #100 #101 #161 #168 #183 #184 #185 | R0 GO, exact evidence; 105-row audit |
| V1.1 | 1.1.1 config; 1.1.2 jobs/exceptions; 1.1.3 import; 1.1.4 templates; 1.1.5 bulk schedule; 1.1.6 bulk staffing; 1.1.7 studio/calendar; 1.1.8 notifications/search; 1.1.9 automation | #99 #105 #161 #162 #128 #168 #179 #181 #166 | PG-114 before PG-007/008; PG-018–020 prerequisites before staffing changes; PG-008 before PG-115/116; PG-117 before 118 |
| V1.2 | 1.2.1 staff; 1.2.2 identity; 1.2.3 segments; 1.2.4 replacement; 1.2.5 rules; 1.2.6 attendance import; 1.2.7 matching; 1.2.8 acceptance | #74 #94 #130 #163 #168 #183 #190 #195 | approved time and verified identity; legal policy before activation |
| V1.3 | 1.3.1 legal; 1.3.2 ratecard; 1.3.3 engine; 1.3.4 review; 1.3.5 payslip; 1.3.6 closing; 1.3.7 simulation; 1.3.8 performance | #195 #76 #77 #95 #96 #190 | no new financial rules without HR/Legal/Finance approval; locked history |
| V1.4 | 1.4.1 sessions; 1.4.2 actual; 1.4.3 command; 1.4.4 incidents; 1.4.5 evidence; 1.4.6 reports; 1.4.7 OCR; 1.4.8 review; 1.4.9 KPI/export | #100 #101 #164 #165 #190 #189 #51 | PG-119 after master/studio contracts; local monitoring preserved; WAN HOLD |
| V1.5 | 1.5.1 architecture; 1.5.2 Drive; 1.5.3 file manager; 1.5.4 ingestion; 1.5.5 normalization; 1.5.6 reconciliation; 1.5.7 lifecycle; 1.5.8 verified layer | #97 #98 #165 #78 #195; PR #186 | DFS post-GO; PG-120 after 027/028/056; PG-121 after 042/052/056–059 |
| V1.6 | 1.6.1 developer; 1.6.2 release; 1.6.3 testing; 1.6.4 maintenance; 1.6.5 security/health; 1.6.6 integrations; 1.6.7 features/analytics; 1.6.8 recovery | #80 #182 #84 #85 #90 #103 #104 #195 | baseline controls earlier; advanced closure |
| V1.7 | 1.7.1 KPI; 1.7.2 commercial; 1.7.3 brand/platform; 1.7.4 campaign; 1.7.5 workforce/studio; 1.7.6 executive/cost; 1.7.7 custom BI; 1.7.8 insights | #102 #77; PR #186 | HOLD until verified data/KPI and Owner activation |
| V1.8 | 1.8.1 frontend; 1.8.2 DB; 1.8.3 cost; 1.8.4 scalability; 1.8.5 reliability | #90 #44 #182; PR #186 | PG-122 after 017/051/078/079/081; measured evidence |
| V1.9 | 1.9.1 help; 1.9.2 demo; 1.9.3 lifecycle; 1.9.4 acceptance; 1.9.5 readiness | #78 #79 #80; PR #186 | verify 15 quality dimensions, no artificial scores |
| V2.0–2.4 | Individual approved 2.0.x–2.4.x Enterprise and integration slots from PG mapping | PR #186, #195 for legal overlap | conditional actual need, isolation, official API permission and budget |
| V2.5–2.9 | Individual approved 2.5.x–2.9.x AI pilot slots from PG mapping | PR #186 | verified data, permission, evaluation; separate livestream service |
| V3.0 | 3.0.0 release; 3.0.1 stabilization; 3.0.2 optimization | PR #186 | optional approved AI release; PG-112 final reprioritization |

Version numbers are planning slots, not forced deployments or strict SemVer tags. Dependencies outrank numbering; if a prerequisite is missing, complete it first as linked work without double-counting or inventing release tags. BI HOLD does not block independent governance. No schedule estimates. Mandatory R0 checks remain independent of these planning slots.

## 65 extension aliases — complete primary crosswalk
First slot = planned initial review/implementation of missing scope, Closure slot = target final acceptance of that alias (not present status). Earlier mandatory protections must remain active. Full original scope is preserved verbatim in linked source; the source statement column reproduces the originating row for traceability. No new legal rules approved; #195 remains deferred 0/12 accepted. Legal review/design can be scheduled ahead of implementation without activating rules. DFS-07 conditional. ENG-10 conditional. EXT-06 applies across releases, not only closure.

Sources: [MNT](https://github.com/anhkienk4-max/live-app-main/issues/80#issuecomment-7596167882), [PLM](https://github.com/anhkienk4-max/live-app-main/issues/80#issuecomment-7596464053), [ENG](https://github.com/anhkienk4-max/live-app-main/issues/80#issuecomment-7596500707), [ENG approval](https://github.com/anhkienk4-max/live-app-main/issues/80#issuecomment-7596715017), [LEG #195](https://github.com/anhkienk4-max/live-app-main/issues/195), [DFS original ADR](OPS_DRIVE_FIRST_FULL_DATA_ARCHITECTURE_20261117.md), [EXT](https://github.com/anhkienk4-max/live-app-main/issues/80#issuecomment-7596872783).

| Alias | First slot | Closure slot | Linked requirements / issues | Original source statement |
|---|---|---|---|---|
| MNT-01 | V1.0.5 | V1.6.5 | PG-078/091; #90 | - MNT-01 System health dashboard: read-only service health (app, database, Drive/OneDrive, auth, realtime, cron), checked time, error codes, incident link, last successful operation. Unknown/unconfigured distinct from down. Minimal public status, detailed diagnostics admin-only. |
| MNT-02 | V1.0.0 | V1.6.2 | PG-002/006 | - MNT-02 Release registry: deployed SHA/version, migration receipt, Vercel deployment ID, current/previous release, update history, test/recovery provenance. Derive actual production identity, never infer from local or latest GitHub commit. |
| MNT-03 | V1.0.5 | V1.1.2 | PG-113/073; #80 | - MNT-03 Incident & bug intake: user report with route, version, correlation ID, category/severity, optional redacted evidence; ticket ownership, status, reproduction, link to existing GitHub issues; no raw secrets, session tokens, payroll or other sensitive payload in external issue. |
| MNT-04 | V1.0.5 | V1.6.4 | PG-078/073; #97/#182 | - MNT-04 Safe diagnostics: authorized read-only targeted checks, bounded logs, redacted export, provider ACL/route checks, import/retry receipts and current DB binding. No arbitrary SQL, terminal or code execution from app. |
| MNT-05 | V1.1.2 | V1.6.4 | PG-011/058/073 | - MNT-05 Repair toolbox: allowlisted domain operations reusing existing APIs/RPCs (retry same archive/batch failed items, reconcile missing mapping, refresh cache, retry notifications). Preview target/impact, version/idempotency, reason, permission, audit, readback. No blanket reset, raw DB edit, automatic financial/attendance mutation or destructive repair. |
| MNT-06 | V1.0.5 | V1.6.4 | PG-006/113; R0 freeze separate | - MNT-06 Maintenance scheduling: UTC+7 display, start/end, reason, affected modules/roles, warning lead time, planned vs active vs ended, cancel/reopen; read-only mode or targeted write restriction where feasible; protect live/check-in/out/report/payroll from interruption, audited exception path. Server-side enforcement for protected mutations, not cosmetic overlay only; preserve emergency operational/support access. Fail safely, do not use blanket logout. |
| MNT-07 | V1.1.1 | V1.6.7 | PG-074/075 | - MNT-07 Feature flags: server-side allowlisted typed settings, defaults safe, scope by role/brand where appropriate, expiry, change reason, audit, kill switch for new feature only, preserve existing FULL PASS. No bypass auth/RLS via flag. |
| MNT-08 | V1.0.5 | V1.6.2 | PG-006/079 | - MNT-08 Controlled release management: link GitHub CI/release and Vercel; preflight exact SHA/tests, backup and rollback readiness, approved deployment outside app using existing trusted release workflow; no deployment credentials/client secrets or unrestricted deploy API. Optional narrowly scoped trigger only after separate approval. Deployment rollback not DB rollback; data reconciliation if new writes. Never auto-run migration from app. |
| MNT-09 | V1.1.8 | V1.6.7 | PG-012/013 | - MNT-09 Announcements: draft/schedule/publish/expire, types maintenance/new feature/bugfix/incident/policy; audience by role and relevant scope, localized title/body, links, severity, dedup, optional acknowledgement for critical policy, delivered/read status distinct; no misleading forced read or spam. |
| MNT-10 | V1.0.5 | V1.9.3 | PG-002/113 | - MNT-10 What's New: release notes grouped new/improved/fixed/known issue, tied to actual deployed release and enabled feature scope; onboarding/help links, last seen per account, dismissible toast/banner and persistent history. No popup before feature available. |
| MNT-11 | V1.0.6 | V1.6.8 | PG-079/122 | - MNT-11 Backup/recovery monitor: last verified encrypted offsite backup/hash/restore result/RPO, quota alerts, owner/runbook; no secret export, restore/delete/reset buttons in live application. |
| MNT-12 | V1.0.6 | V1.9.4 | PG-006/113 | - MNT-12 Acceptance and support SOP: role separation (Owner/release operator vs Admin support vs Leader/Member), negative API tests, concurrent/stale changes, targeted maintenance with in-flight live/attendance operations, failed deployment/rollback receipt, no duplicate notices, timezone, banner/read history, mobile/accessibility, safe fallback if center itself unavailable. Maintenance control must not depend solely on broken UI; retain external authorized runbook.  |
| PLM-01 | V1.1.1 | V1.3.7 | PG-074/075/030; LEG-11 | \| PLM-01 \| Configuration Center: typed, validated system/Brand/platform/role rules and effective dates; version/diff, approval, rollback of future policy, immutable historical decisions. Host T−15, Trợ T−30, ±120-minute windows, configurable Dashboard cadence, timezone, approved storage rules; no free-form executable rule or bypass of payroll/RBAC. Define precedence and test scope. \| PG-074/075/030, LEG-11; V1.1 \| |
| PLM-02 | V1.1.9 | V1.4.6 | PG-012/013/037/049/072; DFS-03 | \| PLM-02 \| Automation Center: safe predefined triggers/conditions/actions for shift creation, authorized folder provisioning, staffing gaps, reminders, report obligations and scheduled summaries; dry-run, pause, ownership, rate limits, idempotency and audit. No generic arbitrary code/workflow engine; optional n8n only if approved. \| PG-012/013/037/049/072, DFS-03; V1.1 \| |
| PLM-03 | V1.1.2 | V1.5.6 | PG-011/014/048/058/072/078 | \| PLM-03 \| Job Center: durable job IDs, queued/running/succeeded/failed/partial states, per-item counts, errors, resume/retry failures only, cancel uncommitted work, worker lease and timeout reconciliation. Import/upload/export/archive tasks can survive browser close only with actual supported backend runner. No fake progress or unsupported serverless background execution. \| PG-011/014/048/058/072/078; V1.1 \| |
| PLM-04 | V1.0.5 | V1.1.2 | MNT-03; PG-113/073/078 | \| PLM-04 \| Feedback/Bug Report: user report route, version, timestamp, redacted correlation ID/optional attachment with consent, triage, reproduction, owner, status, fix notification. Internal sensitive evidence stays private; sanitized GitHub link only. \| MNT-03, PG-113/073/078; V1.0.1 \| |
| PLM-05 | V1.0.5 | V1.6.1 | MNT-02/04/08; PG-002/003/006/078 | \| PLM-05 \| Developer Center: exact deployed release/SHA, GitHub PR/issues/CI, migration ledger, test provenance, masked environment diagnostics, dependencies, known issues, feature registry, technical debt, API/contracts and architecture map. Read-only integration/deep links by default, no web IDE or secrets/privileged deploy APIs. \| MNT-02/04/08, PG-002/003/006/078; minimal W0, deeper V1.6 \| |
| PLM-06 | V1.0.1 | V1.6.3 | PG-003–006; MNT-12 | \| PLM-06 \| Testing & Quality: requirement→source→test→run→deployment→Owner acceptance, current SHA and actor evidence, scoped PASS vs missing UAT vs implementation gap; preserve 105 rows and 66 canonical count, no estimated completion. Release comparison and verified regression. \| PG-003–006, MNT-12; V1.0.1 \| |
| PLM-07 | V1.9.2 | V1.9.2 | PG-016/082/113 | \| PLM-07 \| Demo/training: synthetic schedule/register/PASS-Swap/check-in/report/attendance scenarios, strictly isolated local or simulated no-write experience; no Production data/credentials, no extra paid project; guided reset only synthetic data. \| PG-016/082/113; V1.3 \| |
| PLM-08 | V1.9.1 | V1.9.1 | PG-113; LEG-11; MNT-09/10 | \| PLM-08 \| Knowledge & Help: role-specific searchable SOP/FAQ, walkthrough/video/help links, versioned policy and acknowledgement where needed; update docs with released features, support fallback. \| PG-113, LEG-11, MNT-09/10; V1.3 \| |
| PLM-09 | V1.6.7 | V1.8.3 | PG-017/078/090/122; conditional | \| PLM-09 \| Product Analytics (not commerce BI): aggregated active use, feature adoption, task completion, duration, drop-off, search errors, support volume, automation rate/time saved with measured baseline; minimization, notice, retention and no intrusive individual surveillance. \| PG-017/078/090/122; V1.5 conditional \| |
| PLM-10 | V1.6.6 | V2.2.5 | PG-080/094–100; MNT-01/04; integrations conditional | \| PLM-10 \| Integration Center: status, last verified sync, auth expiry, approved scopes, quota and errors for Drive/Sheets/OneDrive/Calendar/GitHub/Vercel/Supabase/TikTok/Shopee as supported. Reconnect via authorized flow; no credential display/storage in app; distinguish not configured/unknown/unavailable. \| PG-080/094–100, MNT-01/04; V1.3 and optional W9 \| |
| PLM-11 | V1.2.2 | V1.5.8 | PG-019/054–058/060/061/120/121; MNT-05; BI HOLD | \| PLM-11 \| Data Governance & Quality: duplicates, orphan files, missing reports, identity aliases, overlapping shifts, storage hash/readback, payroll approved actual parity, GMV attribution, schema drift and locked-history checks. Exception queue + evidence; safe approved repair only, no guesses. \| PG-019/054–058/060/061/120/121, MNT-05; workforce V1.2, platform V1.4 \| |
| PLM-12 | V1.0.1 | V1.6.5 | PG-020/076/077/087/092; LEG-06/07; MNT-12 | \| PLM-12 \| Security & Access: sessions/revocation, login and permission review, sensitive reauth, security alerts, scoped access audit, account recovery and secret rotation metadata. Separate system Owner/release operator from business Admin; enforce on server, least privilege. \| PG-020/076/077/087/092, LEG-06/07, MNT-12; baseline R0, expand V1.2/V1.6 \| |
| PLM-13 | V1.0.5 | V1.8.3 | PG-017/078/081/122; DFS-08 | \| PLM-13 \| Infrastructure & Cost: measured DB growth/size, storage/egress, API, CI, Vercel usage, OCR/AI spend where provider permits; timestamps, source and unknown limits, forecast with assumptions, quota warnings, free-first and no automatic paid upgrade. \| PG-017/078/081/122, DFS-08; V1.4 \| |
| PLM-14 | V1.0.1 | V1.9.3 | PG-004/005/112 | \| PLM-14 \| Product roadmap/feature requests: user problem, impact, effort, dependency, acceptance, intended version, owner and links; read-only GitHub/Notion view or lightweight intake, no duplicate issue tracker/competing progress ledger. \| PG-004/005/112; W0 baseline, optional V1.6 \| |
| PLM-15 | V1.0.5 | V1.6.8 | PG-002/003/006/079/113; LEG-07 | \| PLM-15 \| Handover/continuity: architecture/data dictionary/business rules/API, setup/release/recovery/incident runbooks, ownership inventory, decisions, known limitations, secure access transfer; distinguish personal and ADA-owned assets; no secrets in docs. Independent operator rehearsal and offsite runbook access. \| PG-002/003/006/079/113, LEG-07; V1.0.1 onward \| |
| ENG-01 | V1.0.5 | V1.6.2 | PG-006/017/078/081/122; PLM-05/06/13 | \| ENG-01 \| Release/CI simplification: audit 52 workflows for actual triggers, active dependencies, duplicated gates and cost. Preserve historical evidence and exact-SHA app/harness pinning; propose reusable fast scoped / integration / final release tiers, archive obsolete callers only after parity. Audit Vercel automatic deployment policy including unlisted branches; enforce intentional production-only deployment, don't assume denylist covers future branches. \| PG-006/017/078/081/122, PLM-05/06/13 \| |
| ENG-02 | V1.0.1 | V1.6.1 | PG-003/008/072/074/079 | \| ENG-02 \| Architecture evolution: modular monolith with bounded domain contracts and dependency map; change-impact matrix across shift/segment/staff/attendance/payroll/report/storage. Centralize genuinely shared rules without generic CRUD bypass. API/schema version compatibility, expand/migrate/contract, migration ledger and old/new client compatibility; no microservice rewrite without measured need. \| PG-003/008/072/074/079, PLM-05/15 \| |
| ENG-03 | V1.0.1 | V1.6.3 | PG-003–006; PLM-06/15 | \| ENG-03 \| AI-assisted engineering: canonical decision registry and requirement IDs, agent preflight and task ownership, approved change scope, minimal diff, independent review, executable real actor checks, commit/run receipts, safe session recovery. Existing AGENTS and runbook are foundation; reduce duplicate audits and stale handoff, no additional uncontrolled autonomous production writes. \| PG-003–006, PLM-06/15 \| |
| ENG-04 | V1.1.9 | V1.8.5 | PG-014/016/048/082; PLM-03 | \| ENG-04 \| Mobile/reliability: lost connection while attendance photo/upload/shift mutation, stale tabs after release, session expiry mid-form, draft recovery without storing sensitive files in insecure browser cache. Offline-safe read-only or explicit pending drafts; server receipt is only confirmed result. Never backdate/fabricate attendance from client clock; no offline authorization override. \| PG-014/016/048/082, PLM-03 \| |
| ENG-05 | V1.0.2 | V1.8.1 | PG-010/016/024/082; MNT-10 | \| ENG-05 \| UX/error prevention: preview affected records, required reasons, clearly distinguish actual/plan/approved, scope and units; safe draft, unsaved changes, field-level validation, keyboard/screenreader/contrast/zoom, user testing for Host/Trợ and Leader real work; avoid clutter, role-specific task workspace. \| PG-010/016/024/082, MNT-10, PLM-08/09 \| |
| ENG-06 | V1.0.5 | V1.9.5 | LEG-07/09/10; PLM-12/15 | \| ENG-06 \| Ownership & continuity: organization-controlled domain, Git repo, Vercel/Supabase/Drive accounts, data ownership and IP/permission to use app at company; owner and backup operator, MFA/recovery access, documented renewals, approved handover/export/exit plan. No unilateral account transfer or legal conclusion; get employer/Legal confirmation. \| LEG-07/09/10, PLM-12/15 \| |
| ENG-07 | V1.0.1 | V1.6.5 | PG-076/077/087/092 | \| ENG-07 \| Security supply chain: dependency/license and secret-scanning baseline, lockfile reproducibility, patch policy, dependency review, minimal CI permissions and short-lived credentials where supported, test artifact redaction, incident revocation/rotation runbook; scan first, don't assert vulnerabilities. \| PG-076/077/087/092, PLM-12/13 \| |
| ENG-08 | V1.0.6 | V1.6.8 | PG-079/090/091/113; MNT-06/11/12 | \| ENG-08 \| Business continuity & failure isolation: define approved SLO/RPO/RTO by workflow and live-hours blackout; distinguish app/DB/auth/provider outage, degraded read-only mode, emergency documented manual process, reconcile after recovery. External break-glass runbook, no maintenance-only dependency on app itself. \| PG-079/090/091/113, MNT-06/11/12 \| |
| ENG-09 | V1.5.1 | V1.5.7 | DFS-01–08; PG-048/079/080/121; LEG-10 | \| ENG-09 \| Data lifecycle/portability: versioned complete authorized export, data dictionary/source provenance, archive vs delete vs anonymize, retention/legal hold, restore consistency, migration rehearsal on compatible baseline. Test actual bytes/ACL and no stale links; keep transaction DB authoritative until approved alternative proven. \| DFS-01–08, PG-048/079/080/121, LEG-10 \| |
| ENG-10 | V2.0.0 | V2.0.3 | PG-083/084/087/092; LEG-07; conditional | \| ENG-10 \| Tenant & scope evolution: distinguish Brand/team from company/tenant, design stable boundary and isolation tests before multi-company use; no automatic SaaS conversion or sharing payroll between organizations. Separate configuration overrides and operational ownership, export/data lifecycle per authorized scope. \| PG-083/084/087/092, LEG-07 \| |
| ENG-11 | V1.0.1 | V1.6.7 | PG-004/005/112/113; PLM-09/14 | \| ENG-11 \| Business value/adoption: baseline real task time/errors before each release, measure actual work avoided and support volume, choose improvements by frequency×impact×risk; user pilot and feedback, prioritize not building unused features. No fake 9.9 scores or invented ROI. \| PG-004/005/112/113, PLM-09/14 \| |
| ENG-12 | V1.1.2 | V1.6.6 | PG-014/048/058/059/072/080; PLM-02/03/10 | \| ENG-12 \| Integration failure contracts: versioned provider adapter, scope/expiry/quota, timeouts/backoff, idempotent retries, durable job/outbox receipts and reconciliation; no generic automatic financial repair, no undocumented platform API; provider capability and fallback tested. \| PG-014/048/058/059/072/080, PLM-02/03/10 \| |
| LEG-01 | V1.3.1 | V1.3.1 | #195; contract classification review | - [ ] LEG-01 \| P0 \| Worker Classification — Phân biệt Employee, Freelancer và Agency Staff theo bản chất quan hệ hợp đồng. |
| LEG-02 | V1.3.1 | V1.3.3 | #195; PG-029; legal approval before financial activation | - [ ] LEG-02 \| P0 \| Payroll Compliance — Chặn phạt tiền và cắt lương trái luật đối với người lao động. |
| LEG-03 | V1.3.1 | V1.3.3 | #195; PG-027/029; #76/#183 | - [ ] LEG-03 \| P0 \| Paid Working Time — Tách giờ chuẩn bị, giờ live và giờ hoàn tất công việc. |
| LEG-04 | V1.3.1 | V1.3.3 | #195; PG-029; conditional on applicable law | - [ ] LEG-04 \| P0 \| Night & Overtime Engine — Tính làm đêm, làm thêm giờ, ngày nghỉ và ngày lễ. |
| LEG-05 | V1.2.5 | V1.3.7 | #195; PG-030; approved policy only | - [ ] LEG-05 \| P0 \| Working Time Validator — Kiểm tra giới hạn giờ làm, nghỉ giữa giờ và nghỉ chuyển ca. |
| LEG-06 | V1.0.1 | V1.3.1 | #195; PG-076/077; existing privacy exposure immediate | - [ ] LEG-06 \| P0 \| Privacy & Consent Center — Thông báo xử lý dữ liệu, quản lý căn cứ pháp lý và sự đồng ý khi cần. |
| LEG-07 | V1.0.1 | V1.5.2 | #195; PG-080; #85/#97; current G11 mandatory | - [ ] LEG-07 \| P0 \| Storage & Data Ownership — Kiểm soát RLS, Drive ACL, quyền sở hữu và lưu trữ dữ liệu. |
| LEG-08 | V1.3.4 | V1.3.6 | #195; PG-029; EXT-03 | - [ ] LEG-08 \| P1 \| Payroll Dispute & Correction — Cho phép Host khiếu nại, bổ sung bằng chứng và điều chỉnh bảng lương có audit log. |
| LEG-09 | V1.3.1 | V1.3.1 | #195; contract/insurance review | - [ ] LEG-09 \| P1 \| Contract & Insurance Registry — Quản lý hợp đồng, thời hạn và nghĩa vụ bảo hiểm. |
| LEG-10 | V1.3.1 | V1.5.7 | #195; PG-048/079/122 | - [ ] LEG-10 \| P1 \| Data Retention Policy — Quản lý thời hạn lưu trữ, xóa và xuất dữ liệu cá nhân. |
| LEG-11 | V1.1.1 | V1.3.7 | #195; PG-074; PLM-01 | - [ ] LEG-11 \| P1 \| Policy Versioning — Quản lý phiên bản nội quy, ngày hiệu lực và xác nhận đã đọc. |
| LEG-12 | V1.3.6 | V1.3.6 | #195; HR/Legal/Finance approval before any live rule | - [ ] LEG-12 \| P0 \| Legal Acceptance Gate — HR, Legal và Finance nghiệm thu trước khi kích hoạt Payroll thực tế. |
| DFS-01 | V1.5.1 | V1.5.1 | PG-003–005; post-GO only | \| DFS-01 \| R0/W0 \| Owner architecture decision, inventory all DB domain tables and existing Drive/provider paths; classify transactional/metadata/payload/secret \| Inventory + proposed future authority, schema diff, no business mutation \| PG-003–005 \| |
| DFS-02 | V1.5.2 | V1.5.2 | PG-113/114; G11 separate | \| DFS-02 \| W0/W1 \| Confidential Drive ACL/namespace/recovery destination approval, cost/quotas, fallback \| Actual provider ACL/Brand-scope verification \| PG-113/114 \| |
| DFS-03 | V1.5.2 | V1.5.3 | PG-014/026/047; PLM-02/03 | \| DFS-03 \| W1/W2 \| Durable operational event outbox + retry & readback mechanism, scoped business entities \| Concurrency and provider outage tests, no FULL PASS regression \| PG-014/026/047 \| |
| DFS-04 | V1.5.3 | V1.5.7 | PG-027/029/040/046/118; EXT-03 | \| DFS-04 \| W2/W4 \| Complete versioned Drive archives for staffing/attendance/payroll/reports/catalog and raw files \| Rebuildable export, role correct, source hash and no missing entity \| PG-027/029/040/046/118 \| |
| DFS-05 | V1.5.4 | V1.5.8 | PG-052–058/121 | \| DFS-05 \| W4/W5 \| Bulk source import and data snapshot archival, incremental reconciliation, session and metric lineage \| Import duplicate/no-op, big dataset and wrong parent recovery tests \| PG-052–058, PG-121 \| |
| DFS-06 | V1.5.7 | V1.6.8 | PG-079/080; isolated restore | \| DFS-06 \| W5/W7 \| Offsite full database recovery envelope with Drive receipts; isolated restore proof \| PostgreSQL 17 restore 100% for accepted scope; no C-drive requirement \| PG-079/080 \| |
| DFS-07 | V1.8.2 | V1.8.5 | DFS-01–06; CONDITIONAL, no deletion before approved parity | \| DFS-07 \| W7+ CONDITIONAL \| Evaluate reduction of operational SQL data; no deletion until full production-level restoration and atomic operation parity \| Full security, latency, recovery, multi-actor and integrity acceptance \| DFS-01..06 \| |
| DFS-08 | V1.5.7 | V1.8.3 | PG-122; PLM-13 | \| DFS-08 \| W7+ \| Cost controls and storage/provider portability \| Measured p95, Drive API quota, private retention and failure monitoring \| PG-122 \| |
| EXT-01 | V1.1.1 | V1.3.7 | PLM-01; PG-074/029/030; LEG-02–05/11 | \| EXT-01 Policy Simulation \| Dry-run proposed effective-dated attendance/capacity/registration/report/rate rules against authorized affected future entities; show old/new values, affected counts, exceptions, conflict and financial impact where authorized; no writes during preview, freeze scope/version and approval on apply, never silently recompute closed/locked history. Host -15 and Trợ -30 arrival examples remain distinct from paid work. \| PLM-01, PG-074/029/030, LEG-02–05/11; V1.1 foundation, V1.2 workforce \| |
| EXT-02 | V1.1.2 | V1.5.6 | PG-010/035/039/057/058; PLM-03/11; MNT-03/05 | \| EXT-02 Exception & Resolution \| Unified role-scoped Command Center queue using real existing source states: understaffed shifts, attendance exceptions, failed import/archive, overdue reports, payroll discrepancies, conflicts; exact counts across authorized scope, dedup/correlation, owner/severity/deadline, evidence, resolution reason, audit and verified readback. Avoid duplicate issues/tickets and unsafe generic repair; retry only failed scope. \| PG-010/035/039/057/058, PLM-03/11, MNT-03/05; V1.1 onward \| |
| EXT-03 | V1.3.6 | V1.5.8 | PG-029/041/049/121; LEG-08; DFS-04/06 | \| EXT-03 Period Closing \| Coordinated monthly workflow/checklist across schedule reconciliation, actual staffing/attendance, incidents, confirmed reports, evidence files, payroll approval/lock, authorized acceptance export and verified archive/backup. Separate module/period locks, show blockers/missing evidence and approved exception path, preserve independent reviews and historical snapshots, later correction/adjustment rather than rewriting locked records. Do not invent new universal locks or delay undisputed amounts without approved policy. \| PG-029/041/049/121, LEG-08, DFS-04/06; V1.2 core, V1.3–1.4 integration \| |
| EXT-04 | V1.2.3 | V1.6.5 | PG-020/076/088; PLM-12; complex hierarchy conditional V2.1.1 | \| EXT-04 Delegation & Approval \| Temporary capability/Brand-scoped delegation with effective start/end, explicit grantor authority, revoke/expire at server, audit, no privilege escalation, self-approval or implicit access to private data; reviewer independence and concurrent revocation tests; role semantics preserved until reviewed. \| PG-020/076/088, PLM-12; V1.2/1.6, complex hierarchy conditional \| |
| EXT-05 | V1.1.7 | V1.1.7 | PG-008/115–118/074/090; MNT-06 | \| EXT-05 Business Calendar \| Versioned centralized business calendar for verified holidays, Double Day, Midmonth, Payday, Brand campaigns, payroll close, report deadlines, maintenance and Studio booking; owner/source/timezone and scope; not a source of invented statutory rules or automatic work/pay changes; reuse existing entities, detect resource conflicts and respect effective date. \| PG-008/115–118/074/090, MNT-06; V1.1 onward \| |
| EXT-06 | V1.0.1 | V1.9.4 | ENG-01/02/04/07/08/12; PLM-06; all affected releases | \| EXT-06 Adversarial & resilience testing \| Actual isolated actor/API/DB/provider acceptance for concurrent edits; 50 applicants to one slot; old browser/new schema; import network interruption; Drive write success/metadata failure; repeated report submit; overnight/month/year rollover; spreadsheet formula injection safety (safe text export/import); ZIP path traversal, decompression limits and invalid files; application rollback compatibility after DB migration. Use synthetic safe fixtures, version/idempotency/ACL, exact receipts, no Production load or hostile payload execution. \| ENG-01/02/04/07/08/12, PLM-06, PG-006/014/021/048/055/077/079/082; across all waves \| |

## 105 business criteria — complete routing crosswalk
Source: [original 105 inventory](https://github.com/anhkienk4-max/live-app-main/issues/80#issuecomment-7595234525). Every row receives initial audit at V1.0.1 after active R0 acceptance, except mandatory R0 scope stays in R0; the slot column is the planned gap follow-up, NOT permission to defer existing obligations or rebuild PASS. HOLD rows remain HOLD. Historical P/U/F/H are preserved only as history, not a new status. Current implementation/test/UAT/Owner acceptance UNKNOWN until exact evidence reconciled. For each active row capture source paths/SHA, atomic criteria, integration, automated test counts, actual actor/API/DB/provider receipt, deployment, Owner acceptance and FIX/TEST/REVIEW/HOLD action.

| ID | Original requirement | Old label (historical) | Gap follow-up slot | Existing issue anchors | PG / dependency |
|---|---|---|---|---|---|
| STO-01 | Tự khởi tạo folder và mapping khi thêm Brand/Platform/Agency | F | V1.0.3 | #97 #98 #165 | PG-047/048; routing fix (R0 if mandatory) |
| STO-02 | Tự tạo thư mục năm/tháng/ca/loại tài liệu thiếu | P | V1.0.3 | #97 #98 | PG-047/048 |
| STO-03 | Bảo toàn folder lịch sử, không tạo tầng ADA dư | U | V1.0.3 | #97 #98 | PG-047/048 |
| STO-04 | Lưu bytes thật lên Drive, không chỉ metadata/preview | P | V1.0.3 | #97 #165 | PG-047; G11 R0 |
| STO-05 | Nhiều root và link tài nguyên theo Brand | P | V1.0.3 | #98 | PG-047/080 |
| STO-06 | Duyệt cây thư mục Drive thật trong app | U | V1.5.3 | #97 #98 | PG-047 |
| STO-07 | Google Drive và OneDrive song song | P | V1.5.3 | #97 #98 | PG-080 |
| STO-08 | Retry archive không tạo lại ca/report | P | V1.0.3 | #161 #97 | PG-048/058 |
| STO-09 | Private ACL, file ID/parent/hash/readback | P | V1.0.1 | #85 #97 #165 | PG-077; G11 R0 |
| IMP-01 | Import hàng trăm dòng không lag/treo | P | V1.0.4 | #161 | PG-017 |
| IMP-02 | Agency đối tác khác execution source Internal/Agency | U | V1.0.4 | #133 #161 | PG-114 |
| IMP-03 | Thêm/sửa/xóa dòng preview và cột được phép | U | V1.1.3 | #161 | PG-007/008 |
| IMP-04 | Bulk edit | U | V1.1.3 | #161 | PG-011 |
| IMP-05 | Filter từng cột import | U | V1.1.3 | #161 | PG-007/008 |
| IMP-06 | Ngày giờ Sheets theo locale/typed serial/code, không đoán | P | V1.0.4 | #161 #184 | PG-114 |
| IMP-07 | Reimport cập nhật không trùng | P | V1.0.4 | #161 #184 | PG-008 |
| IMP-08 | Bỏ dòng thực sự trắng, giữ lỗi nghiệp vụ | P | V1.0.4 | #161 | PG-114 |
| IMP-09 | Export đầy đủ trường được phép gồm KPI | U | V1.1.3 | #162 | PG-007 |
| IMP-10 | Khôi phục batch dở dang, không tạo trùng | P | V1.1.2 | #161 #184 | PG-011/058 |
| SEG-01 | Một parent chứa K01/K02/K03 | P | V1.0.4 | #168 | PG-021/023/024; existing RC19 contract |
| SEG-02 | Một dòng/một sheet/multiline ô khung | P | V1.0.4 | #168 #184 | PG-021/023/024; existing RC19 contract |
| SEG-03 | Capacity Host/Trợ/KT từng khung, kể cả KT0 | P | V1.0.4 | #168 #184 | PG-021/023/024; existing RC19 contract |
| SEG-04 | Nhiều Host cùng khung | P | V1.0.4 | #168 | PG-021/023/024; existing RC19 contract |
| SEG-05 | Member đăng ký segment+role | P | V1.0.4 | #168 | PG-021/023/024; existing RC19 contract |
| SEG-06 | Admin/Leader duyệt theo segment/capacity | P | V1.0.4 | #168 | PG-021/023/024; existing RC19 contract |
| SEG-07 | Conflict giữa ca/khung; không cấm hai người khác nhau cùng giờ | P | V1.0.4 | #168 | PG-021/023/024; existing RC19 contract |
| SEG-08 | PASS/Swap đúng assignment khung | P | V1.0.4 | #168 | PG-021/023/024; existing RC19 contract |
| SEG-09 | Check-in/out theo giờ khung, không theo ca cha | P | V1.0.4 | #168 #183 | PG-025; R0 mandatory |
| SEG-10 | Payroll theo approved actual của khung | P | V1.0.4 | #168 #76 | PG-029; R0 mandatory |
| SEG-11 | Calendar ca tổng và chi tiết khung | P | V1.0.4 | #168 | PG-021/023/024; existing RC19 contract |
| SEG-12 | Không nhân đôi GMV/KPI/Report | P | V1.0.4 | #168 | PG-021/023/024; existing RC19 contract |
| STF-01 | Nhiều ứng viên, duyệt đúng capacity | P | V1.0.4 | #128 #181 | PG-021; R0 |
| STF-02 | Phân công/hủy phân công trực tiếp | P | V1.0.4 | #179 #181 | PG-021; R0 |
| STF-03 | Bulk staffing nhiều ca | U | V1.1.6 | #73 #179 #181 | PG-021 |
| STF-04 | PASS cho người đủ điều kiện | P | V1.0.4 | #93 #179 | PG-025; R0 |
| STF-05 | Swap xác nhận hai phía | P | V1.0.4 | #93 #179 | PG-025; R0 |
| STF-06 | Thay khẩn cấp, lý do và effective time | P | V1.2.4 | #190 | PG-025 |
| STF-07 | Bảo toàn lịch sử người bị thay | P | V1.2.4 | #190 | PG-025/027 |
| STF-08 | Incident đi trễ/bỏ ca/vắng ca gắn hồ sơ nhân sự | P | V1.2.4 | #190 | PG-026 |
| STF-09 | Leader đúng Brand/team scope | U | V1.0.1 | #103 #104 #181 | PG-020; R0 |
| STF-10 | Ưu tiên ca sắp tới cần điều phối | U | V1.1.6 | #73 | PG-024 |
| ATT-01 | Tách Check-in/Check-out | P | V1.0.4 | #74 #130 #163 #183 | PG-025/030; existing R0 contract |
| ATT-02 | Mỗi event có chụp và tải ảnh riêng | P | V1.0.4 | #74 #130 #163 #183 | PG-025/030; existing R0 contract |
| ATT-03 | Check-in từ T−120; Check-out đến T_end+120 | P | V1.0.4 | #74 #130 #163 #183 | PG-025/030; existing R0 contract |
| ATT-04 | Host có mặt T−15, Trợ T−30; không suy đoán KT | P | V1.0.4 | #74 #130 #163 #183 | PG-025/030; existing R0 contract |
| ATT-05 | Tách giờ có mặt/giờ làm việc | P | V1.0.4 | #74 #130 #163 #183 | PG-025/030; existing R0 contract |
| ATT-06 | Phút trễ theo khung cá nhân | P | V1.0.4 | #74 #130 #163 #183 | PG-025/030; existing R0 contract |
| ATT-07 | Admin bổ sung ảnh/điều chỉnh giờ với lý do/audit, giữ timestamp gốc | P | V1.0.4 | #74 #130 #163 #183 | PG-025/030; existing R0 contract |
| ATT-08 | Import bảng đối soát Host/Trợ, đối chiếu attendance | P | V1.2.6 | #94 #183 | PG-019/114 |
| ATT-09 | Admin/Leader review bằng chứng đúng quyền | U | V1.0.4 | #74 #130 #163 #183 | PG-025/030; existing R0 contract |
| ATT-10 | Ảnh thật đúng folder Drive riêng tư | P | V1.0.3 | #85 #183 #97 | PG-047/077; G11 R0 |
| PAY-01 | Approved actual worked seconds | P | V1.0.4 | #76 #95 #96 #183 #190 | PG-029; existing R0 payroll contract; LEG review before new rules |
| PAY-02 | Đơn giá theo người/role/effective date | P | V1.0.4 | #76 #95 #96 #183 #190 | PG-029; existing R0 payroll contract; LEG review before new rules |
| PAY-03 | Thay giữa ca, overnight, co-host | P | V1.0.4 | #76 #95 #96 #183 #190 | PG-029; existing R0 payroll contract; LEG review before new rules |
| PAY-04 | Review → Confirm → Payroll Ready → Lock → Export | P | V1.0.4 | #76 #95 #96 #183 #190 | PG-029; existing R0 payroll contract; LEG review before new rules |
| PAY-05 | Member chỉ xem payslip bản thân published/locked | P | V1.0.4 | #76 #95 #96 #183 #190 | PG-029; existing R0 payroll contract; LEG review before new rules |
| PAY-06 | Tách nội quy chung và ngoại lệ từng case | P | V1.0.4 | #76 #95 #96 #183 #190 | PG-029; existing R0 payroll contract; LEG review before new rules |
| PAY-07 | Không tự phạt/trừ lương theo timestamp ảnh | P | V1.0.4 | #76 #95 #96 #183 #190 | PG-029; existing R0 payroll contract; LEG review before new rules |
| WF-01 | Workforce Leaderboard | U | V1.3.8 | #77 | PG-028 |
| WF-02 | Attendance/Punctuality/Completion/Reliability/Trends | U | V1.3.8 | #77 | PG-028 |
| WF-03 | Actual Staffing Timeline, lịch sử thay người | P | V1.2.4 | #190 #77 | PG-027 |
| WF-04 | Aggregate KPI toàn kỳ trước pagination | P | V1.3.8 | #77 | PG-028 |
| WF-05 | Monthly incident/performance summaries | P | V1.3.8 | #77 #190 | PG-028 |
| RPT-01 | Report theo ca/ngày/tuần/tháng | U | V1.0.2 | #100 #101 | PG-040 |
| RPT-02 | Queue counters và trạng thái rõ nghĩa | P | V1.0.2 | #101 | PG-040 |
| RPT-03 | 6 nhóm ảnh minh chứng | P | V1.0.2 | #164 | PG-038/040 |
| RPT-04 | Dashboard 30 phút | P | V1.4.5 | #164 #165 | PG-034 |
| RPT-05 | Ảnh/metrics/insight cuối ca lưu bytes thật trên Drive | P | V1.0.3 | #165 #97 | PG-038/047; G11 R0 |
| RPT-06 | Lưu nháp Note ca | P | V1.0.4 | #190 | PG-040; existing contract |
| RPT-07 | Note ca vào báo cáo cuối ca | P | V1.0.4 | #190 | PG-040; existing contract |
| RPT-08 | External Summary không lộ dữ liệu nội bộ | P | V1.0.4 | #190 #84 | PG-040/077; R0 privacy |
| RPT-09 | Revision/snapshot/lịch sử | P | V1.0.2 | #100 #190 | PG-041 |
| BI-01 | Metric/dimension/filter/chart composer kiểu Power BI | H | V1.7.7 | #102 | PG-070; HOLD |
| BI-02 | Data Quality, chỉ số thật không KPI giả | U | V1.5.8 | #102 #77 | PG-054/061; BI release HOLD |
| LIVE-01 | Link TikTok/Shopee lưu theo ca | P | V1.0.4 | #189 | PG-031/032; preserve existing |
| LIVE-02 | Share tab một lần, chuyển trang không mất stream | P | V1.0.4 | #189 | PG-032; preserve local |
| LIVE-03 | Authorized remote multi-account/device viewing | H | HOLD | #189 | WAN separate owner approval |
| LIVE-04 | Nhiều phiên live độc lập đồng thời | P | V1.4.1 | #189 | PG-031; preserve existing |
| LIVE-05 | Giữ OBS option | U | V1.4.3 | #51 #189 | PG-032; preserve OBS option |
| LIVE-06 | Media server/WebRTC/HLS/WAN thực tế | H | HOLD | #189 #51 | WAN separate owner approval |
| UX-01 | Calendar ngày/tuần/tháng theo tham chiếu | P | V1.0.4 | #177 #178 #185 #72 | PG-016 |
| UX-02 | Ca overlap/group popup xem đủ ca | P | V1.0.4 | #178 #72 | PG-016 |
| UX-03 | Custom date filter đồng bộ viewport | U | V1.0.4 | #185 #177 | PG-016 |
| UX-04 | Giữ view/filter khi chuyển trang | U | V1.0.4 | #79 #91 | PG-016 |
| UX-05 | Shared filters/Apply/Reset/URL state | P | V1.0.4 | #79 #91 #111 | PG-016 |
| UX-06 | Shift Full Detail tab ổn định | U | V1.0.4 | #163 | PG-016 |
| UX-07 | Reports workspace desktop/mobile | P | V1.0.2 | #100 #101 #77 | PG-040 |
| UX-08 | Product Catalog đúng SKU thật | U | V1.1.1 | #166 #99 | PG-117/118 |
| UX-09 | Login/Splash đúng ADA reference | P | V1.0.1 | #79 | PG-016 |
| UX-10 | Logo chính xác, approved assets | P | V1.0.1 | #79 #92 | PG-016 |
| UX-11 | Responsive 320/390/768/1440 | P | V1.0.1 | #79 #92 | PG-016/082 |
| UX-12 | Việt hóa lỗi và UI nhất quán | F | V1.0.1 | #79 #92 | PG-016/082 |
| UX-13 | PWA/install/icon thiết bị | U | V1.0.1 | #79 | PG-082 |
| UX-14 | Visual hierarchy và contextual imagery theo workflow | U | V1.0.2 | #92 #166 #79 | PG-016/082; cross-release |
| ADM-01 | Unified admin Brand/Campaign/Product/Staff/Resource | U | V1.1.1 | #105 #99 | PG-074/118 |
| ADM-02 | Role defaults admin-editable | P | V1.0.1 | #103 | PG-020; R0 |
| ADM-03 | Per-account allow/deny | P | V1.0.1 | #104 | PG-020; R0 |
| ADM-04 | Menu Admin/Leader/Member đúng scope | P | V1.0.1 | #167 #71 | PG-020; R0 |
| SEC-01 | Negative direct URL/API access | P | V1.0.1 | #84 #85 #103 #104 | PG-076/077; R0 |
| SEC-02 | Report/Payroll/Attendance/revision privacy | P | V1.0.1 | #84 #85 | PG-077; R0 |
| SEC-03 | Audit History search/paging không timeout | U | V1.0.1 | #182 | PG-073/078; R0 if critical |
| PERF-01 | Fast navigation, không khóa UI | P | V1.0.1 | #90 #44 #182 | PG-017/081; measure first |
| PERF-02 | Fresh data sau mutation | P | V1.0.1 | #90 #44 #182 | PG-017/081; measure first |
| PERF-03 | Dedupe API và bounded collection | P | V1.0.1 | #90 #44 #182 | PG-017/081; measure first |
| PERF-04 | Measured p50/p95 pre/post | P | V1.0.1 | #90 #44 #182 | PG-017/081; measure first |

## Execution and acceptance
- R0 exact candidate release acceptance and current migration safety gates first; no source/Production change from this register.
- Per release: audit source and evidence → classify SKIP/PATCH/BUILD/TEST/REVIEW/HOLD → verify dependencies → minimal change → CI / independent review → authorized role UAT → Owner GO → exact SHA deployment → Production smoke/readback and closure. No automatic status changes.
- Maintain one primary PG ID per original task; use aliases and criteria as links, not new counts. Existing tickets remain primary for their original scope. No repeat work on FULL PASS without verified regression or approved change.
- Use existing issues, no bulk issue creation, no fake milestone IDs or progress. Milestone objects and actual issue assignments are pending native GitHub access.
- Validated unique counts: MNT 12, PLM 15, ENG 12, LEG 12, DFS 8, EXT 6 = 65 alias rows; business criteria 105 unique IDs. These counts describe mapping coverage, not implementation.
