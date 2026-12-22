# RC19 Singapore preflight  d1f65c08

Candidate `d1f65c0820b4e15a2f7225bd7d974f813193e490`. Decision **NO-GO**. This is a review package, not authorization to execute. Detailed per-file hashes and live ledger comparisons are in [the reconciliation](RC19_D1F65C08_PREFLIGHT_RECONCILIATION.json).

## Ledger and proposed order

Live PG17.12 read-only repeatable-read query returned 161 receipts, latest 20261207081441. Candidate has 168 files. The 14 same-version cases include 5 normalized whole-text matches, 1 partial match and 8 NULL statement arrays. Preserve all receipts. The 26 version-absent local files include 16 previously mapped whole-file aliases, 9 historical/review candidates and the new Brand migration. Three remote versions remain unmapped. Text matching does not establish catalog equivalence. No historical file is approved for replay.

Unmapped remote receipts: 20261101073720 (STO02), 20261101073742 (Brand catalog), 20261111200000 (PASS/Swap audit repair, NULL statements). Preserve; no manual ledger edits.

| Proposed order | Dependency and remaining acceptance |
|---|---|
| 20261213172533 | Member read helper; compare actor/shift authorization and performance on representative rows. |
| 20261215083813 | DEFECT-03; requires private Dashboard and report buckets, canonical RBAC helpers and policy inventory. Owner privacy approval required. |
| 20261215110948 | STG-09 boolean denial mapping; follows DEFECT-03. Verify actual Storage HTTP denial and object readback. |
| 20261216100000 | Staffing RPC; requires Agency/Brand/RBAC contract and verified five/six-argument resolution. |
| 20261216100001 | Guarded Brand reconciliation; 11 live tables observed. Preserve data and ACLs; reject catalog drift. |

The five SQL files executed in order on a disposable PG17 schema-only clone with synthetic Auth/bucket fixtures and the required permission catalog entry. This excludes business data, provider operations and full ACL fidelity. Initial attempts exposed missing fixture configuration and omitted ACLs; the final run used a catalog dump retaining owners/ACLs. Actual production-equivalent restore, data/ACL parity and retry are still required. No live migration or ledger update occurred.

## Privacy transition

Dashboard is public, report-images private. Public URLs remain accessible until the supported Storage API changes the bucket. Preserve paths, bytes, content type and references. Verify legacy proxy, authorized same-scope read, wrong-scope/anonymous denial, report preview, export and download. Candidate compatibility tests passed 10/10; report storage tests 29/29 and export/dashboard tests passed. These are scoped tests with fixtures, not actual private Storage API acceptance. The container daemon was unavailable locally. Keep DEFECT-03 preflight intact. Re-publication would reopen exposure and requires Owner approval.

## Writers and recovery

PostgreSQL 17 freeze test passed for local DML, in-flight waits, stale snapshots, service_role, truncate, reads and reversal. It did not prove Auth, Storage, integrations, sequence or DDL controls. Inventory and drain app/API, direct Data API/RPC, privileged clients, cron, integrations, Auth and Storage writers separately; restrict DDL/sequence writers and confirm no in-flight jobs. Require a consistent protected watermark and row/ledger/catalog/sequence fingerprints before execution. Singapore is authoritative. Historical 97th relation remains unknown and historical parity unproven. The earlier 328-row observation does not establish a cause. Do not copy Seoul over Singapore.

Before live changes require an approved consistent recovery point, isolated restore with full row/ACL/Auth/Storage verification and rehearsal of partial failure/forward repair. Preserve committed migrations and receipts on retry. Use the supported migration CLI only after its dry run selects exactly the reviewed files. Application rollback must be compatible with post-migration schema. After new writes, freeze and reconcile; do not flip to Seoul.

## Owner decisions

1. Approve Dashboard private transition and maintenance window after object/reference and authorized/denied API checks. Impact is removal of public URL access; use authenticated proxy. Roll back by reviewed forward repair; any public reopening requires approval.
2. Approve the exact five-file allowlist only after consistent baseline, full restore/forward-repair rehearsal and independent ledger/catalog review. Abort on drift or unrecognized pending files.
3. Approve deployment and post-deploy G11 canary only after exact-SHA Business UAT and recovery gates. Retain compatible deployment rollback identity and forward recovery plan. No deployment or writes authorized by this report.

## Evidence boundaries

Unified #460, Strict Payroll #86 and Brand ID18 remain scoped to their recorded SHA. Strict artifact has full_06_05=false and strict_acceptance=false. Await Antigravity full Business UAT and actual G11 canary; diagnostics are scoped only. Brand A-to-B direct switching requires reset to All Brands, a UX issue with no observed authorization leak.
# Full-data rehearsal follow-up

The isolated direct-SQL rehearsal passed all five pinned files, with 96 pre-existing table row fingerprints unchanged and the 161-entry ledger unchanged. RAM cleanup verified. See `RC19_D1F65C08_FULL_FORWARD_RECEIPT.json`. This does not establish CLI application or ledger recording. A synthetic CLI probe of a five-file-only workdir against a ledger containing an unmapped historical version failed with history mismatch even with `--include-all`. Do not use that workaround for Production. The migration execution/ledger contract and live writer controls still require approval and verification. The local Staff fix is uncommitted and needs candidate acceptance.

The subsequent scoped CLI dry-run with a synthetic 161-version index selected exactly five files. A separate small CLI failure probe preserved the first receipt and rolled back the failing file in that fixture. See [execution contract](RC19_D1F65C08_EXECUTION_CONTRACT.md) and [writer controls](RC19_D1F65C08_WRITER_AND_CUTOVER.md). The earlier empty-ledger dry-run and container-unavailable notes above are historical. The later [Storage API results](RC19_D1F65C08_STORAGE_API_RESULTS.json) establish isolated private-bucket compatibility. Live privacy approval and writer isolation remain outstanding. The [Owner matrix](RC19_D1F65C08_OWNER_UAT_MATRIX.md) records the focused Staff follow-up and remaining UAT scope. Decision remains NO-GO.
