# SG06 Final Delta Cutover Readiness

Status: rehearsal and source contract only. This document and the local PostgreSQL test do not authorize or perform a Production freeze, final-delta apply, scheduler activation, binding change, or deployment.

## Write-barrier coverage

| Writer path | Local rehearsal | Production evidence still required |
| --- | --- | --- |
| Public/private application DML and TRUNCATE | PG17 trigger tests cover `anon`, `authenticated`, and `service_role`; partition writes and stale snapshots are tested. | Exact relation inventory and installed trigger coverage on both projects. |
| In-flight application transactions | Advisory-lock rehearsal confirms freeze waits for guarded writes to finish. | Freeze event and transaction drain evidence from Seoul and Singapore. |
| Application routes and Server Actions | Not covered by the database trigger. | Maintenance enforcement and negative write probes across every mutation route. |
| Supabase Data API and RPC | SQL rehearsal only covers requests whose database role reaches guarded public/private relations. | Disable or block every direct table/RPC writer and prove denial without changing data. |
| Auth API | Not covered; managed Auth is excluded from application triggers. | Provider-side write control, drain evidence, target login acceptance, and old Seoul session denial. |
| Storage API | Not covered; Storage metadata and object APIs are managed separately. | Provider-side write control and object/policy/ownership parity evidence. |
| Cron and background workers | Freeze procedure refuses active or running cron jobs; local fixture tests this. | Disable and drain both Seoul jobs and every other queue/worker before capturing the final watermark. Create Singapore jobs inactive; activate only after binding switch. |
| Direct database clients and privileged jobs | Non-operator DML is guarded. `postgres` is deliberately retained as an operator recovery role and can bypass the trigger. | Inventory/restrict all credentials and sessions; prove only the authorized operator remains. |
| Sequence `nextval`/`setval`, DDL, event triggers | Not blocked by row/statement triggers. | Revoke or otherwise block sequence writes for application roles and prevent DDL/event-trigger writers; preserve and verify exact grants on thaw. |
| External integrations | Not covered by SQL. | Pause/drain each integration and queue; provide a sanitized control receipt per writer. |

The final manifest requires receipts for application routes, browser/server Supabase clients, Data API/RPC, Auth, Storage, integrations/queues, cron, direct database roles, sequences, and DDL/event triggers. A `true` flag or hash in a local fixture is not operational proof. Do not apply a final delta until the receipts are independently supported by current source/target evidence.

## Final-delta binding

The planner accepts an apply candidate only from a fresh `final_frozen` capture with the full 97-table inventory, primary-key contracts, managed Auth/Storage exclusions, source and target manifest/catalog digests, matching freeze epoch, event IDs, timestamps and watermarks. `pre_freeze_diagnostic` output is diagnostic only and is rejected by the applier.

The planner computes INSERT/UPDATE/DELETE by primary-key and row hashes. It binds approved Singapore URL overlays to the exact row key, URL field, source/target project refs, URL-value hashes and non-URL column hash. Append-only `public.audit_logs` is never UPDATE/DELETE eligible; the applier enforces this independently of plan approval. Trigger and function definitions plus operation-specific side-effect fingerprints must reconcile before apply.

Sequence adjustment is post-commit and monotonic across source sequence state, target sequence state, and both table maxima. Only positive, bounded, non-cycling sequences with a verified owned-column mapping are supported. If sequence adjustment fails after the data transaction commits, rerun the same bound bundle: already-applied row images are recognized, and sequence high-water is applied without replaying different data.

Auth core identity hashes remain separate from mutable sessions. Do not copy sessions or refresh tokens; require successful fresh Singapore password login and a negative test proving an old Seoul session is rejected. Storage transfer is a separate Storage API operation. Compare object bytes, size, owner fingerprint, ACL, metadata and content type; allow only the exact approved orphan-owner exception, with no automatic object deletion.

## Rehearsal boundary and next gate

The PG17 rehearsal is disposable and local. It proves trigger-based application DML behavior and planner/applier contracts; it does not prove Supabase provider controls, external integration drainage, Production Auth/Storage behavior, final frozen data parity, or cutover readiness.

Before Owner GO, capture and review current source/target freeze receipts and final manifests, complete the all-writer control matrix above, verify both cron queues drained, review the exact delta and trigger/audit exceptions, and retain a pre-first-Singapore-write rollback option. After Singapore accepts a Production write, Seoul is no longer a safe flip-back target; freeze both regions and reconcile before any rollback decision.
