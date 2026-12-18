# RC19 forward execution contract

Candidate `d1f65c0820b4e15a2f7225bd7d974f813193e490`. **NO-GO for live execution.** This document and the local runner are review material. No live writes are authorized.

## Locked evidence

The full-data direct-SQL rehearsal receipt records 5/5 successful files, 96/96 unchanged existing-table fingerprints, 161 unchanged historical receipts and RAM cleanup. It does not establish CLI receipt creation, live writer exclusion, historical 97-relation parity or a live restore. Do not repeat it without an affecting change. The exact blobs and SHA-256 values are in [the forward contract](RC19_D1F65C08_FORWARD_CONTRACT.json). Read bytes from the pinned Git blob to avoid CRLF conversion.

## Order and gates

The listed order is the conservative reviewed execution order. Before each file, require all preceding actual receipts and unchanged baseline catalog/ledger. Stop on drift.

| Version | Preconditions | Postconditions |
|---|---|---|
| 20261213172533 | Existing private.can_read_shift(text), canonical actor and scope helpers | Function definition and grants match the rehearsed version; Member authorization and paging remain equivalent. |
| 20261215083813 | Required Auth, application and RBAC helpers, reviewed storage policies, both target buckets private via supported API | Scoped report/dashboard policies and helper ACLs match; direct API positive and negative cases pass. Private transition requires separate approval. |
| 20261215110948 | DEFECT-03 delete helper installed | Expected business denial maps to false; unknown SQL errors propagate; positive deletion and denied object readback pass. |
| 20261216100000 | Shift, business user and registration tables, agency/brand helpers, shifts.assign_staff permission and authoritative_agency_id | Five-argument staffing RPC and restricted EXECUTE; role and scope checks remain effective. |
| 20261216100001 | Master/STO02 dependencies; either no Brand catalog or all 11 reviewed relations with matching catalog | All 11 relations, constraints, indexes, RLS, grants, functions and triggers match reviewed catalog; existing data preserved. Partial or divergent catalog stops. |

The SQL files contain authoritative preflights. Confirm catalog, ACL, RLS, trigger and data fingerprints against the approved baseline before and after execution. Preserve the three unvalidated constraints as such. Record actual sequence high-water marks without advancing or resetting them.

## Historical ledger and execution

The live ledger observation is 161 receipts through 20261207081441. Fourteen same-version reviews, 16 aliases, 9 historical candidates and 3 unmapped remote versions are documented in the reconciliation. Normalized text matches are not proof of catalog equivalence. Preserve all historical rows including NULL statements; no repair, replay, fabricated receipt or historical rename.

A normal CLI dry-run with only the five files fails history matching. The local-only [runner](../../scripts/rc19-recovery/sg-forward-local.mjs) tests a separate temporary CLI workspace containing a version index for every independently fingerprinted baseline receipt and the five exact candidate files. Baseline index files are inert placeholders used solely for CLI version matching. They must never execute or be treated as historical SQL. The exact ordered dry-run output must contain only the five forward files. No `--include-all` or ledger repair. The fixture dry-run passed with 161 synthetic receipts. A subsequent [schema-only CLI rehearsal](RC19_D1F65C08_CLI_SCHEMA_RECEIPT.json) used the actual historical ledger, executed all five files and verified the five exact statement-array receipts and unchanged history. Original owners and ACLs were omitted from that clone. Direct SQL full-data PASS remains separate. A small real CLI failure probe showed the prior file and receipt committed, the failing file rolled back in that probe, and no failing receipt. Explicit transaction control and other failures can differ.

Before any live execution, independently approve the actual full ledger fingerprint, version index, schema baseline, CLI version and byte hashes, private-bucket transition and exclusive operator window. The local runner rejects remote targets and is not a Production executor. A separately reviewed operator procedure must recheck target identity, all-writer controls and exact dry-run immediately before execution, use the supported CLI to record real new receipts, and compare historical receipt hashes plus exact new statement arrays. Do not substitute the local fixture digest. Retain sanitized per-version receipt hashes and timestamps in protected evidence.

On failure stop. Inspect actual catalog, transaction state and ledger before retry; a missing receipt is insufficient proof of no SQL effects, particularly around explicit BEGIN/COMMIT. Preserve committed versions. Rehearse a targeted forward repair against a compatible isolated snapshot, review it and obtain approval before continuing. Application rollback requires compatibility with the actual committed schema. After new writes, freeze and reconcile forward from Singapore; never flip to stale Seoul.

## Owner-approved Bulk Staffing wrapper correction

Version 20261216100000 is unapplied in the verified Singapore and staging ledgers. Remove only the outer BEGIN and COMMIT. The inner PL/pgSQL blocks are unchanged. The pinned CLI 3.2.0 serialization now has seven statements. The updated blob, byte hash and statement-array hash are in the forward contract and lane delta. The original direct-SQL rehearsal receipt remains historical evidence for the original bytes.

A scoped PG17 synthetic dependency probe with the real CLI reproduced a receipt-insert failure and backend termination. The original retained the function without a receipt. The corrected file rolled back the function in both cases. A successful corrected run produced one receipt. This probe does not establish hosted five-file acceptance or full-data parity. Inspect catalog and receipts after any uncertain connection outcome. Stop on applied-without-receipt or drift and review forward recovery. Never automatically retry or manufacture history.
