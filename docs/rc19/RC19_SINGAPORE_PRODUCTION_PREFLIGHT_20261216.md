# RC19 Singapore production preflight

**Decision: NO-GO.** Candidate `bdbc11ad46ab346d43af11dbdde00e5e743b80a9`. This is a read-only assessment. No migration, deployment, bucket change, scheduler activation or Production write was performed.

## Authority and scope

Singapore `eabriaizfbxilgtmtrca` is the operational authority per [Owner decision](https://github.com/anhkienk4-max/live-app-main/issues/80#issuecomment-7732568965). Vercel resolves `ops5729.top` to production deployment `dpl_FxrC6tqihvJdyA9CvkS1CGWtd4Wg`, source CLI, SHA `262bd48db31625f6de02ef11f3650ceeab14d0c3`, region sin1. The deployment creation timestamp is 2026-12-13 11:50:52 UTC. This does not establish the first request served. The prior authenticated runtime diagnostic established Singapore binding for that SHA.

Read-only observation on 2026-12-16 found 4 Auth users with sign-in timestamps after deployment, 259 sessions total, and no audit rows after deployment. No post-deployment created/updated timestamps were found in the 80 tables with such timestamp columns. This cannot exclude writes without reliable timestamps, deleted rows, or writes before the deployment timestamp. Singapore must be preserved. Seoul is INACTIVE. Cross-region row divergence and the reported 328-row difference remain unverified; no data is copied or overwritten. Do not reactivate Seoul or apply a Seoul delta without separate authorization and reconciliation.

The [prospective inventory](RC19_SINGAPORE_PROSPECTIVE_REVIEW_20261216.json) records 96 relations with ordered primary keys, catalog digests, 96 row fingerprints, 161 migration receipts, 85 managed Auth versions from the earlier capture, and current full-row ledger fingerprints. The prior 96 names and PKs match the new capture. The original 97-name historical manifest remains NOT RECOVERED; historical parity is NOT PROVEN. Row fingerprints were captured across separate read-only statements, without a freeze, so they are not a transaction-consistent recovery snapshot. Independent review remains required. Managed Auth, Storage and provider ledgers are excluded from application migration execution.

## Migration decision

The [ledger matrix](RC19_SINGAPORE_LEDGER_COMPATIBILITY_20261216.json) compares all 167 tracked files to 161 live receipts. It records 121 normalized statement-array matches, 7 whole-file matches with different boundaries, 16 whole-file version aliases, 14 same-version cases requiring review and 9 local-only files. Three remote receipts remain unmapped, including the empty `20261111200000` receipt. Array comparison uses the pinned Supabase CLI source splitter with normalized line endings and surrounding ASCII spaces. Whole-file comparison is weaker and does not establish array identity. No receipt is repaired or replayed.

The forward **review order** is

1. Resolve the five older local-only versions and 14 same-version conflicts against current catalog definitions and historical source. Examples include the RC12 provider columns, RC13 storage routes and the report revision invoker property. Review the two remote-only 20261101 receipts and the empty 20261111200000 receipt. Preserve all live receipt rows. Do not run these files based on version absence alone.
2. Review `20261213172533` Member read optimization. The current `private.can_read_shift(text)` body differs from the candidate. Rehearse authorization equivalence and performance against the prospective baseline before approving a forward application.
3. Resolve the dashboard contract below before `20261215083813`. Its private-bucket preflight currently fails against the live public bucket. `20261215110948` depends on its helper and must follow it. The live helper is absent.
4. Review `20261216100000` after the Agency and RBAC dependencies. Singapore currently has both five- and six-argument `search_staffing_candidates` overloads. Verify signature resolution, grants and segment behavior in the rehearsal. The five-argument candidate body differs from the installed one.
5. Generate the actual allowlist only after catalog reconciliation and successful isolated execution, rollback and retry. Pin source bytes, ordered statement arrays and full baseline ledger. Reject unrecognized changes. Use the supported CLI receipt path; do not manually insert or repair receipts.

The legacy production runner is locked to Seoul and a historical baseline. It must not be pointed at Singapore. Its historical dry run does not authorize execution. A Singapore-specific target guard and independently reviewed rehearsal are required before any live command can be approved.

## Execution envelope after approval

1. Verify the deployment identity, target project reference and PostgreSQL version independently. Confirm the recovery receipt and isolated restore result. Take a new consistent, protected baseline under the approved writer controls. Compare the complete migration ledger, ordered PKs, row hashes, sequence high-water values, grants, policies, trigger definitions and dependencies with the rehearsed manifest. Stop on drift. Do not treat the observation in this document as a freeze.
2. Rehearse the four proposed versions in order on the isolated Singapore restore. For DEFECT-03, use the supported Storage API to make the dashboard bucket private only after verifying all object references and authenticated proxy behavior. Confirm API readback before the SQL preflight. Keep cron inactive in the rehearsal. Resolve older ledger discrepancies separately; exclude those files from the executable set until independently reconciled.
3. Record the precise CLI version, source file hashes, ordered SQL statement hashes, dependency order and before/after ledger fingerprints. Verify the CLI's dry run contains exactly the approved files and no historical aliases or unrelated migrations. A nonmatching dry run is a stop condition. No blanket repair or direct receipt insertion.
4. In an approved maintenance window only, verify writer controls and recovery again. Apply the reviewed allowlist with the supported migration tooling and the Singapore target guard. Verify each committed version, object definition, grants, RLS, sequences and data preservation before advancing. Test the Storage API and authenticated proxy with authorized and denied actors. Record the actual resulting ledger and deployment SHA.
5. If a step fails, keep writers controlled and inspect committed state and the actual ledger. Recover with a reviewed forward repair or restore the verified recovery point into an isolated environment for reconciliation. Do not replay committed migrations or flip to Seoul. Release writers only after parity and functional checks pass. Any application rollback requires a compatible deployment and must preserve Singapore writes.

This is a conditional execution envelope. There is no approved runnable production command yet because the isolated restore, ledger reconciliation and privacy decision have not passed.

The following source files are the forward candidates, in order, subject to the blockers above. Their SHA256 values are recorded in the ledger matrix.

| Version | Read-only finding | Required rehearsal |
| --- | --- | --- |
| 20261213172533 | Existing `private.can_read_shift(text)` has a different body | Compare permission results and plans for identical actors and shifts, including revoked users |
| 20261215083813 | Private bucket precondition fails; new Storage helper absent | Verify Storage bytes and linked paths, privatize only in disposable rehearsal, then verify direct API denials |
| 20261215110948 | Storage denial wrapper absent | Apply after DEFECT-03; verify expected denial and unchanged object bytes, plus authorized deletion |
| 20261216100000 | Five and six argument staffing RPCs exist; five argument body differs | Verify named argument resolution, Agency scope, pagination and negative access for both signatures |

All four versions are absent from the live ledger. Absence does not establish absence of equivalent DDL. Stop if catalog definitions, permissions, or dependencies differ from the reviewed rehearsal. Verify the five older local-only files and all remote-only receipts separately before constructing a runnable allowlist. The existing CLI runner refuses Production execution and its Seoul target is incompatible with this plan.

After approval of the recovery scope, rehearse the exact allowlist on a current isolated Singapore restore. Compare full ledger rows before and after, expected new statement arrays, function signatures and ACLs, RLS, triggers, data fingerprints and sequence high-water values. Test failure and retry without replaying committed work. Record the actual resulting ledger and catalog digest. The resulting reviewed manifest must bind the candidate SHA, project ref, baseline digest, ordered source hashes and recovery receipt. Use the official CLI only after reconciling remote aliases and proving the actual pending set. No `db push` against the current unaligned directory is approved.

## Dashboard contract

`live-dashboard-images` is public, with one linked dashboard row and no missing storage path in the observed query. Its public object URLs remain readable by anyone holding the URL. RLS on authenticated reads cannot revoke public URL access. Report images are in a private bucket.

The existing `20261215083813` explicitly requires a private dashboard bucket and replaces both read and mutation policies. Keep its bytes and guard intact. Prefer the Owner-approved temporary public state until the Owner authorizes privatization. For the final release, first verify every historical reference and object, test authenticated proxy access and denial, then use the Storage API to set the bucket private and verify readback before applying DEFECT-03 and its STG-09 forward fix. Preserve paths and bytes. Test Dashboard, Reports, export and download, including legacy URLs. A failed transition needs a reviewed forward repair. Restoring public access reopens disclosure and requires explicit Owner approval.

An alternative that hardens mutation while retaining public reads requires separately reviewed forward SQL and migration ordering, with compatibility across every applied ledger. It leaves public-read risk open. It needs a new Owner decision and cannot satisfy final private-read acceptance. Do not modify the applied historical migration or remove its guard.

## Recovery and release gates

The five encrypted Seoul archives from 2026-12-10 and their reported escrow/readback and local restore prove the earlier source only. A current Singapore recovery point and isolated restore are NOT VERIFIED. The existing `run-owner-forward-ram.mjs` describes a historical local restore and must not be treated as current Singapore recovery proof.

Obtain approval for a fresh encrypted Singapore backup covering application schema/data, full ledger, Auth compatibility, Storage bytes and metadata, roles/grants, extensions, sequences and scheduler configuration. Verify independent escrow and restricted off-machine readback. Restore into an isolated compatible PG17/Supabase runtime, compare row and catalog fingerprints, constraints, RLS, grants, Auth and object hashes. Preserve managed schemas and keep jobs inactive. Record exact scope and limitations. No new backup or export was made here.

Before an approved release, establish writer controls and a consistent recovery watermark, validate the exact migration allowlist in the restored baseline, and rehearse forward repair after partial failure. An application rollback must use an exact deployed source and prove compatibility with the post-migration schema and Auth behavior. A previous deployment ID alone is insufficient. After Singapore accepts writes, a flip to Seoul would lose or diverge data. Freeze and reconcile before any rollback decision.

## Owner decisions

1. Authorize a current encrypted Singapore recovery capture, storage destination and isolated restore verification, or provide equivalent verified evidence.
2. Choose the final dashboard privacy transition and maintenance window. The current public setting is temporary and does not satisfy private-read acceptance.
3. Approve the reviewed Singapore migration allowlist and forward recovery procedure after rehearsal. Resolve the unknown ledger/catalog cases and confirm the deployment rollback target.
4. Approve Production deployment and any live migration only after the exact candidate, hosted acceptance, recovery and runtime gates are complete. Strict Payroll #79 remains a separate real-clock run. Google Drive diagnostics are scoped evidence; the authorized post-deploy G11 canary remains pending.
