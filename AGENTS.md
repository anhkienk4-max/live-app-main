<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

<!-- BEGIN:session-recovery-protocol -->
# SESSION RECOVERY / WRITE SAFETY

A resumed, compacted, or continued session carries stale context. Never treat a session summary TODO as proof that a task is current.

## Pre-flight Check — BEFORE ANY CODE/MIGRATION/DB WRITE

Before any write operation (code, migration, staging, commit, push, deployment, DB mutation), verify live repository state:

```bash
git status --short
git branch -vv
git log -5 --oneline --decorate
git rev-parse HEAD
git rev-parse origin/main
```

If target is a Supabase environment, also resolve explicitly as LOCAL / STAGING / PRODUCTION. Never infer target from old session context.

## Precedence Order (highest wins)

1. **Live Git / Remote repository state** — current HEAD, origin/main, staged index
2. **PROJECT_STATE.md** — verified checkpoint
3. **Long-term memory files** — `.agents/memory/`
4. **Resumed session summary / TODO** — stale by definition

A resumed-session TODO is NEVER sufficient evidence that a task is still current or unapplied.

## Before Remote-Affecting Operations — Explicit Verification

State explicitly:
- CURRENT TASK:
- CURRENT BRANCH:
- HEAD:
- ORIGIN/MAIN:
- TARGET ENVIRONMENT:
- EXPECTED CHANGE:
- FILES/DB OBJECTS AFFECTED:

If session context conflicts with live Git or PROJECT_STATE.md: STOP. Report `STALE SESSION CONTEXT`. Do not continue the old TODO automatically.

## Owner Rule — Recover Without Repeating Blockers (2026-11-19)

This supplements, but NEVER bypasses, the mandatory stale-session STOP and write-safety checks.

1. **STOP the stale plan, not all progress forever.** When live Git differs from a resumed checkpoint, report `STALE SESSION CONTEXT`, discard the stale assumptions, reread the current Owner task and authoritative files, and establish a new explicit preflight. Once that is verified, resume permitted, independent work without waiting for the obsolete SHA to reappear. Never silently execute the old TODO.
2. **Live Git wins over generated metadata.** `project-memory/current-state.json`, `PROJECT_STATE.md`, and session notes may contain an older branch/HEAD due to projection or commit timing. Report the mismatch. Do not overwrite canonical business rules or manually fake the recorded HEAD to clear the warning. Update derived memory using the documented validation/sync workflow at a verified, conflict-free checkpoint. Stale metadata alone must not prevent read-only investigation.
3. **Dirty worktree is a scope boundary, not an automatic global deadlock.** Inventory changed/untracked paths, inspect their diffs and recent commits, identify file ownership, and preserve every WIP byte. Do not touch an unowned/conflicting file, stage it, stash it, reset it, or silently commit it. Continue read-only work and tasks demonstrably independent of those paths; block only overlapping writes or unsafe executions until ownership is resolved.
4. **No empty-database migration proof.** A CLI dry-run or empty/disposable PG database does NOT prove Production migration readiness. The rehearsal must use a verified Production-compatible baseline (schema, dependencies, roles/ACL/default ACL, triggers/event triggers, RLS and existing ledger), record actual execution/rollback/retry evidence, and label missing proof accurately. Fix specific export/connectivity errors (for example, check IPv4/direct versus pooler routing) rather than repeatedly retrying an already-failed method or declaring an empty baseline sufficient.
5. **Do the repair, then verify it.** For each blocker, identify a root cause, the smallest permitted corrective action, an accountable existing agent, and objective acceptance evidence. Do not invent new audit lanes, worktrees, projects, Preview or Staging deployments, or repeat already-passing tests just to produce another `BLOCKED` report. Distinguish missing access/Owner authorization from a code defect; never fabricate PASS.
6. **Owner Production-only deployment policy remains in force.** The deployment target is the existing Production app and database. Offline tests and isolated local PostgreSQL rehearsal are allowed, but are not Production UAT and must not be promoted or deployed as extra environments. No Production SQL writes, migration, ACL changes, merge, or deployment without the existing release gates and specific authorization.
7. **Existing ownership:** Codex owns independent migration-parity/proof work; Gemini/Antigravity owns the current Attendance ACL, Drive G11, backup/recovery and migration-runner source patch. Coordinate before changing any shared file. New remote commits change the candidate SHA; recheck live HEAD/CI and do not treat old-SHA evidence as proof of new code.

<!-- BEGIN:acceptance-acceleration-protocol -->
## Owner Rule — Acceptance Acceleration / Checklist Closure First (2026-11-28 ICT)

This supplements the Owner Rule dated 2026-11-19. It changes execution ownership and the diagnostic cadence, not business policy, authorization, release criteria or the original Master Issue #80 denominator (8 phases / 66 items). For RC19 W4, it supersedes only the earlier single-active-lane acceptance allocation when the Owner explicitly assigns independent work. Keep V1 frozen, Analytics HOLD, and Production HOLD / NO-GO until the required release gates and Owner GO.

### 1. Parallel acceptance, single integration owner

- **Codex 01 / Lane01:** own assigned backend acceptance, actual authenticated PostgreSQL/RPC/RBAC/RLS readbacks, PASS/Swap lifecycle, KAO #184 / C511 persisted import, and temporal Attendance/Payroll backend proof. Fix verified backend defects and publish independently reviewable source plus executable regression evidence.
- **Antigravity / Gemini:** own assigned frontend behavioral and authenticated browser acceptance for Attendance, Payroll, Import/Calendar, PASS/Swap and Delta D. Use real UI/API interactions and same-runtime database readback where available; coordinate fixture/readback requirements with Lane01. No mock/source-regex substitution for actual UAT.
- **Codex 02:** remain the sole unified integration owner, including shared runtime/harness/workflow pins, common fixture/evidence contract, D07/D09 while assigned, final combined acceptance and exact-SHA release gate. Review/select compatible source changes; never blindly merge stale lane trees or overwrite newer safeguards. Delegate independent defects/acceptance instead of serializing all work in one session.
- Assign each task an exclusive file/DB-object scope, exact input checkpoint and one accountable agent. Independent tests and uniquely named test files are permitted on existing guarded lanes. Shared runner, workflow, fixture, test inventory and migration ordering changes require explicit coordination. No agent edits another active lane's branch or worktree without coordination. Preserve all unowned WIP.
- Use only existing authorized disposable local or hosted CI paths. Independent jobs may use the same reviewed application SHA with isolated runtime markers and synthetic data; different jobs never share mutable fixtures or credentials. If a lane lacks runtime access, report the precise missing prerequisite and provide an executable handoff to the existing runtime owner; do not create new projects, agent lanes, Preview/Staging deployments or live writes. Parallel execution is conditional on safe access and nonoverlapping ownership, not an authorization to provision infrastructure.

### 2. Small acceptance batches and explicit stop conditions

- Every assigned batch must name 1–3 original checklist items or bounded subcases, current exact SHA, expected/actual outcome, dependencies, evidence requirements, files/DB objects, owner and stop condition. Avoid repeating the entire historical convergence prompt.
- Fix the observed root cause, execute the focused reproducer, and publish each coherent, verified package without waiting for unrelated cases. Distinguish source implementation, local behavioral tests, authenticated DB acceptance, browser acceptance, and final release readiness.
- Keep unrelated cases independent. A failed report revision, revoked PASS/Swap fixture or unavailable provider must not block independent Calendar, Import, Attendance or Payroll cases whose own authorized fixtures and readbacks are valid. Do not remove legitimate business prerequisites; separate fixtures/case-level dependencies and record exact reasons for BLOCKED or NOT RUN.
- When a scoped case passes its full original criterion, submit its exact evidence to Codex02 for immediate checklist reconciliation. Do not wait for the whole batch, and do not promote an item solely for code completion or a green job. Do not add new denominator items, split existing items to inflate progress, or silently substitute weaker acceptance criteria.
- After two consecutive unsuccessful attempts on the same blocker without materially new evidence, stop repeating the same method. Capture the failed boundary, exact error, expected/actual, prior attempts and smallest next experiment. Escalate to the relevant existing owner or move to an independent case; this is not a reason to stop all progress.

### 3. Fast feedback before expensive CI

- Run the smallest executable behavioral/contract/SQL reproducer first, then scoped lint, necessary typecheck and diff checks. Validate affected test inventory (including new TS/TSX files), migration timestamps/order, workflow syntax, guard markers, and exact app/harness/caller allowlist consistency BEFORE publication. Never weaken a test, RBAC/RLS, privacy contract or pin guard merely to turn CI green.
- Diagnose and group compatible reviewed changes into a coherent candidate. Avoid publishing one new app/harness/caller chain and dispatching full regression for each small UI/telemetry/documentation correction. Use focused tests and existing no-deploy diagnostic jobs for intermediate checkpoints where supported.
- Reuse a running disposable runtime within the same authorized job for multiple independent cases when fixture isolation, marker binding, cleanup and exact tested application identity remain valid. Never reuse another SHA's running application or mutable contaminated fixture as proof of new code. A changed migration or required clean state demands fresh/reconciled runtime as appropriate.
- Deduplicate runs by application SHA, harness SHA, case selection and runtime contract. Inspect existing run status and evidence before dispatch. Do not cancel another agent's work; cancel a redundant queued run only when the existing equivalent run is verified and ownership permits. Do not rerun green suites solely to repeat evidence or to obtain another copy of the same artifact.
- A failed setup/pin/fixture/test-runner step is not an application failure, and a successful diagnostic workflow is not business PASS. Classify the first actual failure boundary. Instrument sanitized expected/actual values, typed response envelope, stable IDs and failing step in the existing report before another costly rerun. Keep exact-SHA final gate requirements intact.

### 4. Evidence first, no false PASS

- Record original issue/checklist ID, exact application/harness SHA, run ID, runtime marker, case ID and attempt, authenticated actor/role/scope, exact fixture IDs, expected vs actual, observable UI/API action/status, and independent persisted DB readback with negative authorization results where required. Keep credentials, personal data and live secrets out of evidence. Evidence must be retrievable by the coordinator.
- Label PASS, FAIL, BLOCKED, NOT RUN and POLICY_PENDING accurately. A mock, source assertion, discovery-only test, missing/empty fixture, optional skipped assertion, HTTP 200 without business assertions, or prior-SHA result is not actual acceptance. A scoped historical PASS remains scoped; it must not be advertised as final candidate proof.
- Preserve per-attempt evidence correlation and fail-closed checks. A 403 artifact proxy failure is an evidence-access blocker, not a reason to repeat the unchanged full runtime: use existing authorized artifact download, job summary/logs, or coordinator retrieval first. If evidence is genuinely unavailable, mark the relevant claim unverified. Do not fabricate a result.
- Retain actual historical upgrade/rollback proof, real Google Drive G11 OAuth/ACL/readback, actual WAN L01–L15, KAO repair safety and production identity/backup gates as separate requirements. Fresh-stack tests cannot prove historical migration readiness. No blind historical reimport, destructive repair, or invented policy (including PASS/Swap expiry).

### 5. Compact-safe progress and memory checkpoints

- Before context compaction, handoff, or a stable checkpoint, record a short durable status in the existing issue/PR or canonical checkpoint: current task, live branch/HEAD and origin/main, integrated source refs, completed case/run evidence, unresolved blocker, active run IDs, changed/owned files, and the next exact action. Do not invent additional workstreams or a second source of truth.
- After resume/compaction, perform the mandatory live Git and write-safety preflight and reread the latest Owner assignment/checkpoint. Do not reapply an old convergence prompt, re-review an already integrated lane, download the same superseded artifact, or redesign a verified evidence mechanism without new conflicting evidence. Resume the first unresolved action. On conflict, apply the existing STALE SESSION CONTEXT recovery rule.
- Run memory validation and sync at coherent verified checkpoints when objective repository facts change, and whenever required by the release gate. Keep mandatory validation intact. Avoid sync churn on speculative or temporary diagnostic edits; batch compatible source/pin changes before the documented clean sync. Never edit generated facts manually or stage unrelated WIP. Reuse an existing authorized clean checkout when feasible.
- Do not interrupt a running agent with duplicate instructions. At its next completed handoff, the coordinator checks live evidence, assigns the smallest next task, and records exact closure or remaining blocker. CI completion alone does not mean the agent has finished.

### 6. Final convergence and release safety

Codex02 reconciles the original #80 statuses from reviewed evidence, integrates the reviewed changes, freezes the final application/harness/caller SHA set, executes required combined ABCD and actual authenticated acceptance, runs the full exact-SHA Unified Release Gate, and completes the approved non-production UAT and Production preflight. Relevant changes invalidate prior proof for affected scopes; final candidate must pass its own required gates. Do not trade safety for speed or merge/deploy before explicit Owner approval. No Production/Staging write, new Preview, ACL relaxation, secret exposure or unauthorized database mutation is permitted by this rule.
<!-- END:acceptance-acceleration-protocol -->

## Git Safety (non-negotiable)

- **Never** `git add .` or `git add -A`
- **Never** `git reset`, `git clean`, `git restore .` on unrelated files
- **Never** force push (`git push --force`)
- Use selective file/hunk staging only
- Verify state after every remote-affecting operation

## DB Safety (non-negotiable)

- **Never** run migrations on an unverified target environment
- Resolve target (LOCAL/STAGING/PRODUCTION) explicitly before any `supabase db push`, `db apply`, or raw SQL
- Never expose `service_role` in `NEXT_PUBLIC_*` variables
- No silent Supabase → mock fallback in production

## Resume Protocol

After `/continue`, resume, or auto-compaction:
1. Read `AGENTS.md`, `PROJECT_STATE.md`
2. Run `git status`, `git rev-parse HEAD`, `git rev-parse origin/main`
3. Compare live state against session summary
4. Report conflicts before proceeding with any prior TODO
<!-- END:session-recovery-protocol -->

## Project Memory V1 Protocol

Project memory is shared by Gemini, Codex Antigravity, Codex VS Code, Codex CLI, and OpenCode.
Machine-readable records under `project-memory/` are canonical. Session context, chat history,
and generated Markdown are projections or navigation aids and are never the source of truth.

### Before Task

- Verify live Git state: status, branch, recent log, `HEAD`, and `origin/main`.
- Read the relevant records under `project-memory/` before making decisions.
- Resolve conflicts in favor of live Git, then canonical project-memory JSON, then generated views.

### After Task

- Run the relevant tests and record objective evidence.
- Run `npm run memory:validate` and inspect the generated projection.
- Run `npm run memory:sync` when objective repository facts changed.
- Update canonical memory records only for verified facts or explicitly decided business rules.
- Validate that no business decision was invented or changed by automation.
