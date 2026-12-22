# RC19 Final Owner Decision Pack

**Decision: NO-GO pending exact-candidate gates and separate Owner approvals.** Singapore is authoritative. This pack authorizes no Production writes or deployment.

## Evidence

- Locked baseline `d1f65c0820b4e15a2f7225bd7d974f813193e490`. Full-data direct SQL 5/5, 96/96 pre-existing fingerprints unchanged, 161 historical receipts unchanged and RAM cleanup verified. See [receipt](RC19_D1F65C08_FULL_FORWARD_RECEIPT.json).
- CLI 3.2.0 executed the exact five on an isolated schema clone with the actual 161-version ledger and synthetic configuration. Five new receipt hashes match official CLI serialization, historical hashes unchanged. See [CLI schema receipt](RC19_D1F65C08_CLI_SCHEMA_RECEIPT.json). Original owners/ACLs and business rows were not included in this CLI run. The separate full-data SQL receipt covers data preservation.
- [Storage API results](RC19_D1F65C08_STORAGE_API_RESULTS.json) cover private bucket, authorized reads, denied access, byte preservation, legacy proxy and export on isolated runtime. Production Dashboard remains public.
- [Owner UAT matrix](RC19_D1F65C08_OWNER_UAT_MATRIX.md) retains scoped prior evidence, Strict Payroll #86 and Brand ID18. Staff fix has focused authenticated local evidence. Exact committed candidate requires its own Unified gate and applicability review. Actual G11 canary remains pending.
- [Execution contract](RC19_D1F65C08_EXECUTION_CONTRACT.md) and [writer controls](RC19_D1F65C08_WRITER_AND_CUTOVER.md) specify the five versions, preconditions, postconditions and abort procedure. Historical 97th relation is unknown; prospective baseline does not prove historical parity.

## Read-only Production inventory

Singapore project `eabriaizfbxilgtmtrca`, PG 17.12, 96 public/private relations, 161 receipts. Dashboard bucket public, report bucket private. At the observation, pg_cron had 0 jobs and 0 running. Table write privileges were present on 2 relations for anon, 19 for authenticated, 67 for service_role and 96 for postgres. These are privilege counts, not effective RLS permissions. Provider connections include PostgREST, pooler, pg_net, pg_cron launcher, Realtime and managed admin sessions. 260 Auth sessions were present. A snapshot does not identify all external clients or prove no active writes.

Application writer inventory includes API routes, Server Actions, browser and privileged Supabase clients, direct pool in `lib/db/src/index.ts`, Auth provisioning, Storage report/profile/dashboard handlers, Google Drive provider, pg_cron and external integrations. The database barrier covers application DML/TRUNCATE with a postgres operator exception. Provider Auth/Storage, service keys, DDL, sequences, external automation and direct connections require independent controls. Operator must identify each owner, credential path and queue, stop/drain them, test denial and capture a protected freeze epoch and watermarks. Do not disable provider-managed internals blindly. If a writer cannot be controlled, abort.

## Window and sequence

Planning allowance 30–60 minutes of write downtime, subject to operator timing and rehearsal on the approved baseline. This is an estimate, not a measured Production duration. Extend only with Owner approval. Reads may remain available where verified.

1. Before the window, confirm exact candidate, successful Unified Gate, compatible deployed rollback SHA, current recovery proof, independent ledger/catalog review and authorized UAT scope. Confirm the Vercel branch deployment guard and no deployment hooks.
2. Obtain separate approval for maintenance and writer isolation, Dashboard privacy, five-file migration, and deployment/G11. Confirm external integration owners and a stop time.
3. Drain writers and jobs; enable the application barrier only under approval. Verify read access, negative writes, no unapproved privileged sessions, stable ledger, sequence and object fingerprints. Capture final Singapore watermark. Abort if any writer or identity is unknown.
4. Verify legacy authenticated proxy and report preview/export/download. Change Dashboard bucket via supported Storage API only after approval, read back private, verify authorized and anonymous-denied access. Preserve bytes and paths.
5. Use the reviewed exact-five CLI workspace and dry-run contract with the actual ledger fingerprint. Stop if any extra file is selected. Execute in order after approval; compare real receipts and schema/ACL/RLS/data/sequence fingerprints. No historical repair or replay.
6. Deploy the exact approved candidate to the existing Production project in sin1 only after the release gate. Verify deployed SHA and Singapore binding, authenticated Admin/Leader/Member UAT, then one authorized G11 canary with actual Drive byte and ACL readback. Resume writers in order only after acceptance; activate approved scheduler separately.

## Abort and recovery

Abort on target/SHA drift, missing writer receipt, live unapproved session, unexpected CLI selection, SQL failure, receipt mismatch, data/ACL drift, failed privacy denial or failed UAT. Preserve actual committed receipts. Inspect catalog and ledger before retry. Rehearse a targeted forward repair on a compatible isolated baseline. Application rollback requires post-migration compatibility. Once Singapore accepts writes, keep it authoritative and reconcile forward. Do not restore Seoul over it or automatically reopen public access. Restore writer controls only after a reviewed recovery decision.

## Owner decisions

Separate approvals remain required for the maintenance window and writer controls, Dashboard privacy transition, exact migration execution, Production deployment and G11 canary, and scheduler activation if needed. The private transition removes public URL access. No live action has been taken by this pack.
