# RC19 isolated preflight — d1f65c08

Candidate d1f65c0820b4e15a2f7225bd7d974f813193e490. Scope isolated only. Singapore remains authoritative; no live changes.

## Full-data forward rehearsal follow-up

The corrected diagnostic runner passed on a RAM-only PostgreSQL 17 restore. All five pinned forward SQL files exited 0 in order, with Git blob and SHA-256 checked against the candidate. All 96 pre-existing public/private table row fingerprints were unchanged, the 161-receipt ledger remained unchanged, and RAM cleanup was verified. See `RC19_D1F65C08_FULL_FORWARD_RECEIPT.json`.

This is a direct SQL rehearsal. It did not apply migrations to Production or create ledger receipts. The previous CLI dry-run still reports historical ledger mismatch and was not rerun. A supported exact allowlist execution and ledger reconciliation remain necessary. The rehearsal does not independently prove full provider, Auth, external-writer or live recovery parity. The earlier runner failure was an undefined `allow` variable before any migration ran.

## Actual Storage API and application tests

Disposable Supabase CLI 3.2.0, PostgreSQL 17.12, GoTrue, PostgREST and Storage API on loopback. Candidate built with webpack and started on local port. Synthetic actors and files only. Bucket switched from public to private via Storage API and read back; public URL 200 before and 400 after. Authenticated dashboard scoped reads and writes passed for admin, matching leader and member. Wrong agency, inactive and malformed paths denied with persisted readback. Report image reads, upload, report export workbook ZIP integrity and denied cross-scope exports checked. Unauthorized delete returned HTTP 200 with no deletion, confirmed through independent service readback. Upsert denied and original bytes unchanged. Legacy dashboard proxy and report image endpoint returned exact SHA-256 for authorized users and denial for unauthorized/anonymous. This is not Google Drive or Production acceptance. Fixtures were constructed locally against a schema-only clone; full-data migration is a separate gate.

## Ledger and migration contract

See migration-reconciliation-d1f65c08.json and ledger-preflight-d1f65c08.json. Singapore read-only: 161 receipts, latest 20261207081441, candidate 168 files. 14 same-version: 5 normalized whole-text matches, 1 partial and 8 NULL. 26 absent versions include 16 mapped aliases, 9 historical reviews and 1 new Brand. 3 unmapped remote receipts. Never repair or replay history. Proposed five forward files in order 20261213172533, 20261215083813, 20261215110948, 20261216100000, 20261216100001; hashes in reconciliation. SQL schema-only rehearsal previously passed. Actual CLI dry-run on empty synthetic stack exited 0 and proposed historical files too: NOT an acceptable Production allowlist. Run against restored ledger before approval; no actual push.

## Writer controls and maintenance

Application routes, Server Actions, browser Supabase clients, and privileged server clients must all be gated. Existing SQL freeze covers public/private DML and TRUNCATE with advisory locks; local in-flight, stale snapshot and service_role tests were previously passed. It does not cover managed Auth/Storage, privileged postgres, direct sequence operations, DDL, integrations or external schedulers. Inventory includes lib/db/src/index.ts direct pool, accountRequestProvisioningService and staff invite Auth admin, profileAvatarStorageService, supabaseReportService and screenshot/report handlers, googleDriveFileProvider, pg_cron and any external queues. These code references do not prove a complete live writer inventory. Require owner/operator receipts for each writer, disable/drain jobs, restrict direct credentials, prevent DDL/sequence writes, block Auth/Storage mutations at provider boundary, verify negative requests and drain in-flight transactions. Preserve read access and break-glass operator. Do not claim full freeze from a banner or database trigger alone.

## Maintenance and recovery

Before maintenance: verify exact SHA, fresh encrypted recovery point and off-machine readback, rehearsed restore, exact allowed SQL hashes, current authoritative Singapore ledger/catalog and provider settings. Obtain separate Owner approval for private bucket transition, maintenance and migration. No Seoul overwrite. Freeze and drain all writers; record epoch and sequence watermarks; capture final consistent manifests. If anything fails before writes, keep Singapore authoritative and restore controls. After any new writes, freeze and reconcile forward from Singapore; do not flip back to stale Seoul. Preserve audit rows, URL exceptions and sequences. Switch bucket via supported API only after legacy proxy verified, then apply approved forward files in order with actual migration ledger receipts. Verify RLS, ACL, data, object hashes and negative authorization; restore controls only after verification. Scheduler remains inactive until separately approved. No live operations performed.

## Go/No-Go

NO-GO. Full-data replay result and exact-ledger CLI dry-run required; historical parity remains unproven. External writer controls and live operational receipts not established. Dashboard privacy transition requires separate approval. Exact candidate Business UAT and G11 remain distinct gates. No Production ACL, writes, deployment or scheduler changes.
