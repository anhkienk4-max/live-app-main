# RC19 Singapore cutover controls

Candidate `d1f65c0820b4e15a2f7225bd7d974f813193e490`. **NO-GO**. Singapore is the authoritative system. The proposed Seoul-to-Singapore delta applier is not a recovery or release path for current Singapore writes. Do not run it against Production.

## Writer controls

The existing [database barrier](../../supabase/proposals/rc19-singapore-cutover/maintenance-write-freeze.pg.sql) and PG17 test cover application DML, TRUNCATE, in-flight guarded transactions, stale snapshots, service_role, reads and reversal. The postgres operator remains exempt. It does not cover managed Auth/Storage, DDL, sequences or external writers. Installing or enabling it on Production requires Owner approval. Verify trigger coverage against the actual catalog, including partitions and objects created after installation.

| Writer | Operator control before freeze | Required proof |
|---|---|---|
| App routes, Server Actions, browser and privileged clients | Gate mutation entry points; database barrier remains the backstop for direct Data API/RPC and privileged clients | Read succeeds, representative writes denied and persisted fingerprints unchanged |
| Direct DB, operator, DDL and sequences | Stop pools and direct jobs, restrict privileged sessions to named operator, drain in-flight transactions; prohibit DDL and nextval/setval outside the approved session | Session inventory, zero unapproved writers, schema and sequence watermarks stable |
| Auth | Gate signup, password/profile changes and other Auth mutations at supported provider/application boundaries; account for login, refresh, session and token writes | Provider configuration, drained requests and observed Auth fingerprints; explicitly account for unavoidable provider writes |
| Storage | Gate upload, update, delete, move and bucket changes, including service-key callers and direct API clients | Provider/API denial and object inventory, bytes and ACL fingerprints unchanged |
| Scheduler | Disable and drain actual jobs and external schedulers, including pg_cron; keep jobs inactive | Active and running job counts zero, no external queued invocation |
| Integrations and queues | Pause producers, consumers, webhooks and retries; drain or quarantine pending work with a resume order | Integration owner receipts, queue depth/in-flight counts and replay plan |

The inventory is a starting point. Code search cannot prove completeness of live integrations. Obtain signed operator evidence per writer and verify independently. If any provider cannot enforce the required isolation, do not declare a freeze. The existing final-delta planner requires a freeze epoch, event ID, watermark, evidence digest and all external control flags; flags alone are not proof. Keep break-glass access restricted and audited.

## Ordered release checklist

1. Confirm exact deployed and candidate SHA, Singapore identity, current authority and reviewed ledger/catalog/sequence fingerprints. Verify current recovery point and independent restore evidence, and compatible application rollback identity.
2. Obtain Owner approval for the maintenance window, writer isolation, Dashboard privacy transition, exact five-file execution and deployment. Keep Seoul untouched.
3. Stop and drain external writers and schedulers. Establish a uniquely identified database barrier epoch, verify negative writes and read access, record the event and consistent final fingerprints. Abort on drift.
4. Verify Dashboard legacy authenticated proxy, report preview/export/download and object hashes. After separate approval change the bucket through the Storage API, read back private state and verify anonymous denial and scoped reads. Preserve object bytes and paths. If not approved, DEFECT-03 cannot run.
5. Follow the [forward contract](RC19_D1F65C08_EXECUTION_CONTRACT.md). Verify exact CLI dry-run selection and target identity before any write. Check actual receipts, catalog, ACL/RLS, business fingerprints, Auth, Storage and sequences after each stage.
6. On failure keep writers paused, inspect committed state and receipts and rehearse the narrow repair. Before new writes, compatible application rollback may be possible. After new writes, keep Singapore authoritative and reconcile forward. Never reopen public access or flip to stale Seoul as an automatic rollback.
7. Deploy only after exact-SHA mandatory gates and Owner GO. Run authenticated Admin/Leader/Member UAT and one authorized G11 canary, verify provider bytes and ACL. Re-enable approved writers and scheduler in order with monitoring; retain receipts and abort on unexpected divergence.

## Evidence boundary

Full-data SQL rehearsal and scoped private Storage API acceptance passed in isolation. They do not prove live isolation or private transition. The [Owner matrix](RC19_D1F65C08_OWNER_UAT_MATRIX.md) preserves scoped UAT evidence and identifies the pending real Drive canary and final candidate checks. No Production settings, data, ACLs or schedules were changed.
