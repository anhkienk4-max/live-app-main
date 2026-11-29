# RC19 W4 — Multi-agent execution and code acceptance protocol

Effective 2026-11-29 ICT. Applies to the current RC19 W4 Go-Live convergence. This runbook records the Owner-directed parallel working method and the integration review safeguards already in use. It supplements AGENTS.md; it does not redefine business policy, the canonical 66-item checklist, release authorization, or historical evidence.

## 1. Source of truth and active ownership

Read AGENTS.md, this runbook, Master Issue #80 and relevant canonical project-memory records. Fetch live remote HEAD and inspect current issue comments before acting. A screenshot, chat, delivery report, generated projection or stale TODO is not proof of current remote state. The latest verified Owner assignment supersedes older standby/ownership notes for the current task only.

| Lane | Current responsibility | Write boundary |
| --- | --- | --- |
| Codex 01 | 02.09 Temporal Payroll; remaining B1/B2 replacement lifecycle and uncovered criteria | `codex/rc19-w4-lane01-business-acceptance`; owned backend/acceptance files |
| Codex 02 | 06.05 Combined ABCD executable lifecycle | `integration/rc19-w4-codex02`; combined runner and its focused tests |
| Antigravity | 04.05 Actual Browser UAT, 06.03 D01–D11; complete real scenarios | `feat/rc19-w4-pass-swap-acceptance`; owned browser and D-case harness changes |
| Integration/reviewer (ChatGPT or Owner-designated integrator) | Independent source/evidence review, selective handoff integration, hosted CI orchestration, Master reconciliation | Shared CI caller, harness pins/markers, reviewed test adaptations and coordination records |
| Owner | Business policy, authorization, final release decision | Explicit approval required for policy changes and Production actions |

Codex02 and integration share a remote branch but NOT file ownership: communicate expected file list, fetch before commit/push, preserve all concurrent commits. Antigravity must coordinate its D-case runner changes before integration. No parallel edits to the same file without an explicit handoff. Do not create additional lanes or duplicate an active assignment. Current lane ownership does not automatically transfer historical workstreams or permission to alter canonical memory.

## 2. Execution loop: implement → verify → push → review → hosted evidence

1. Preflight: fetch, check status, branch, HEAD, origin/main, remote lane HEAD, ownership, target environment and expected affected paths. If remote advanced, re-read diff and rebase/fast-forward only where safe; never force push, reset or discard another lane's work. Use explicit file staging and optimistic expected-SHA checks for API ref updates.
2. Read canonical business criteria, migrations, actual API/RPC and existing tests before changing code. Reuse established patterns and focused fixtures. Check real table/column names, actor business ID vs Auth ID, Agency/Brand scope, shift/segment/assignment identity, UTC vs ICT and temporal boundaries. Follow the Next.js version guidance in AGENTS.md.
3. Implement the smallest coherent executable scenario or fix. Do not stop after a plan, a validator, a classifier, a status change, or a smoke test if business actions remain missing. Continue independent criteria if one is blocked. Keep changes scoped, readable, typed where applicable, and fail closed. No magic expected values standing in for measured behavior; no unrelated refactors.
4. Run applicable syntax/type/ESLint, focused contract/regression tests, diff checks and memory validation. Record commands and actual outcomes. A missing PostgreSQL runtime prevents runtime acceptance, not writing executable tests; push source-validated checkpoints for existing hosted CI. A missing dependency, failed test or unavailable environment is not PASS. No repeat of identical failing attempts without a corrective change.
5. Commit and push small, reviewable checkpoints to the owned lane. Check remote readback and provide exact SHA, file list, criterion-to-test mapping, checks run/not run, dependencies, blockers and next action. Do not report a local commit as pushed.
6. Integration independently reviews the diff, source semantics and evidence; accept, reject or accept only a scoped subset. Stage only reviewed files from exact SHAs, preserve concurrent work and already-accepted probe versions. Do not blindly merge a branch, overwrite another lane's runner, or modify the application to satisfy an incorrect test.
7. Use the existing marked disposable GitHub Actions runtime for authorized bounded diagnostics. Pin caller, harness and reviewed application SHA independently; record any staged test overlays, original lane SHA, helper/module hashes and scope. Guard database target, PostgreSQL version, runtime marker and PostgREST/Auth identity. No Production credentials or target. Run independent unfinished probes separately where possible; a failed probe must not conceal others' evidence.
8. Inspect actual workflow job outcomes and sanitized artifacts, including per-case failures even if the overall workflow fails. Record verified evidence in #80 and relevant workstream issues. Do not promote checklist items until all mandatory criteria for that item are satisfied; final candidate still needs its own exact-SHA gate.

## 3. Code and evidence integrity (mandatory)

- Business acceptance must exercise actual authorized application/API/RPC/browser actions as appropriate to the criterion, followed by independent persisted PostgreSQL readback tied to the same fixture, actor, request/receipt, exact IDs and runtime. For a provider-specific criterion, use the real authorized provider and actual bytes/hash/parent/ACL checks; synthetic storage is not Google Drive G11.
- Derive assertions from real observed data and the approved business contract. Verify expected HTTP status and error code, persisted row cardinality/values, before/after immutable history, negative authorization, retry/idempotency, concurrency, rollback and cross-scope denials where required.
- Do not hardcode PASS readbacks or return a literal object from page.evaluate then assert it. Table/bucket/segment existence, UI visibility/login redirect, or a pre-seeded row alone is smoke/fixture evidence, not proof of import, replacement, check-in/out, upload or authorization. Do not use a broader period count in place of matching exact fixture identity.
- Never default authenticated=true, interaction_count=1, matches_expected=true or infer success from absent evidence. Missing/mismatched identity, zero interaction, absent independent readback or unexecuted required steps remain NOT RUN/BLOCKED; observed assertion failure remains FAIL. Backend-only and browser-only success do not establish a full criterion requiring both.
- Synthetic fixtures are allowed only inside the verified disposable runtime, narrowly guarded, explicitly labeled and isolated. A synthetic historical actual or photo receipt cannot prove the normal business workflow or provider capture occurred. Never weaken RLS, bypass authorization, disable integrity triggers, reopen completed shifts or change lifecycle rules just to make a test pass. If a genuine contract conflict exists, document reachable states, required behavior, risks and regression coverage; obtain Owner approval for any new business policy.
- Separate source checks, scoped runtime PASS, full business acceptance and release acceptance. A green CI run is not automatically full business acceptance; a red run does not invalidate independently verified passing probes.
- Preserve previous exact-SHA evidence. Do not rerun unchanged, verified passing probes in diagnostic batches merely to increase test counts. Re-run affected coverage when application, relevant helper, dependency, contract or runtime assumptions change; never waive final unified exact-SHA regression. A newly extended scenario is a separate scope, not retroactive proof of old or new criteria.
- Evidence must contain no credentials, tokens, personal data or real employee photos. Log safe failure stage/code, HTTP/SQLSTATE, expected/actual values where safe, exact SHA/fixture/runtime provenance; retain raw sensitive logs only in appropriately controlled runtime, not public issue comments.

## 4. Status and handoff standard

Use the original 01–08, 66-item checklist from Issue #80. Keep formal Master status separate from operational WIP. Do not add phantom items, count probes as Master items, or present the completion ratio as Production readiness.

| Status | Meaning |
| --- | --- |
| SOURCE VALIDATED | Executable code exists; listed source checks passed, no runtime claim |
| NOT RUN | Required execution did not happen |
| BLOCKED | A required prerequisite, policy, access or evidence is absent |
| FAIL | An executed required assertion failed |
| SCOPED PASS | Actual verified evidence for a named limited scope and exact SHA |
| DONE | All mandatory criteria for that checklist item accepted by integration; scope retained |

Every handoff: task/checklist ID; branch and exact remote SHA; application/harness/caller SHAs when relevant; changed files and ownership; criterion/expected/actual/evidence/status matrix; test commands/results; runtime marker and artifact/run link; remaining independent work; blockers (cause, permitted repair, owner); explicit safety boundary. Update derived memory only using documented sync/validate at conflict-free owned checkpoints. Do not overwrite canonical JSON or fake HEAD to clear memory validation. Report stale projection separately and coordinate sync with its owner.

## 5. Current focus and release constraints

- 02.09: preserve the six scoped Payroll probe PASS results (runs 46235355889, 46235900058, 46236433236, application 41a9a960). B1/B2 and uncovered criteria remain open. Synthetic historical fixture does not resolve the live/completed state-machine contract by itself.
- 02.07: preserve scoped SWAP browser 3/3, run 46230796204. 06.04: preserve SWAP lifecycle 11/11, run 46232660159; expiry policy remains pending until resolved under the canonical contract.
- 04.05/06.03: D01–D11 must prove actual per-criterion behavior, not mere database object existence. Close individually with fixture-linked evidence.
- 06.05: one executable fixture chain across import, Calendar, segments, assignment, authenticated attendance, actual work, approval, Payroll, reporting and Live Monitoring; validator alone is insufficient. Distinguish synthetic attendance from real check-in/out.
- Final convergence: reviewed unified SHA, strict CI, authorized non-production UAT path, historical migration reconciliation and Production preflight; then explicit Owner GO. No new Preview/Staging environment, no extra backups or repeat backup/recovery tasks under the current Owner instruction. Preserve existing recovery evidence; do not pretend unverified freshness is PASS.
- No main merge, Production migration, SQL/data/config/ACL mutation, repair, deploy or live UAT without required gates and specific Owner authorization. No blind KAO reimport. Preserve existing Production data, Drive files, immutable history and rollback compatibility.

Master #80 is the authoritative progress tracker. This document is a process rule, not a status promotion or approval to release.
