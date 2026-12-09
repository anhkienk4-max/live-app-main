# Existing Owner archives: local verification and recovery handoff

Owner supplied the retained117-migration/115-table recovery proof and four encrypted archive hashes. Their existence is accepted as Owner-provided evidence. Current Cloud workspace has no Windows drive mount: `LOCAL_FILES_NOT_MOUNTED`, not ARCHIVES_MISSING. No request to upload archives, passphrase or Production data to GitHub.

## Exact read-only PowerShell check (Windows)

This only reads encrypted files and JSON. It never invokes the original backup script, gpg, restore, database tools, or a write operation.

```powershell
$ErrorActionPreference = 'Stop'
$archives = 'C:\Users\KienNguyen\AppData\Local\rc19-w4-encrypted-backups\egdjnpmoasarrttvhgds-117-verified-20261122T104225Z'
$closure = 'C:\Users\KienNguyen\Downloads\KIEN ADA code\OPS LIVESTREAM PLATFORM\rc19-w4-final-integration\test_reports\rc19-w4-release-closure-0f66b14f'
$expected = [ordered]@{
 '01-roles-extensions-pre.sql.gz.gpg' = 'a026e16e959067b33660e44a647987a07d710deff7e48070942f71e1880d5c07'
 '02-full-database-117.sql.gz.gpg' = 'c3482a95fe79ad2e244eb41e21c623c323225f021b016379c77f1a90c85b1763'
 '03-default-acl-and-event-triggers-post.sql.gz.gpg' = '782dab4ea45327c8ebed60191c53b9c64060156711f80720e6d8cd2bc35b52e4'
 '04-supabase-storage-objects.tar.gz.gpg' = '8392e7ad7d8696b6057b70bac2bbe269b0a6e89930c5da5104c28b5b6532ddca'
}
foreach ($name in $expected.Keys) {
 $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $archives $name)).Hash.ToLowerInvariant()
 if ($hash -ne $expected[$name]) { throw "ARCHIVE_HASH_MISMATCH: $name" }
 [pscustomobject]@{ file=$name; sha256=$hash; matches=$true }
}
$signoffs = @((Join-Path $closure 'RC19_W4_LANE_A_RELEASE_SIGNOFF.json'), 'C:\Users\KienNguyen\AppData\Local\rc19-w4-local-uat\RC19_W4_LANE_A_RELEASE_SIGNOFF.json')
foreach ($path in $signoffs) {
 $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant()
 if ($hash -ne 'c54f5f432816f96882d9a478464e7a02fbdc2703d2977b02c6b23d1375fa2725') { throw 'SIGNOFF_HASH_MISMATCH' }
 [pscustomobject]@{ signoff=$path; sha256=$hash; matches=$true }
}
$proofPath = Join-Path $closure 'prod-117-recovery-proof.json'
$proof = Get-Content -LiteralPath $proofPath -Raw | ConvertFrom-Json
[pscustomobject]@{
 proof_sha256=(Get-FileHash -Algorithm SHA256 -LiteralPath $proofPath).Hash.ToLowerInvariant()
 artifact_version=$proof.artifact_version; generated_at_utc=$proof.generated_at_utc
 target_project_ref=$proof.target_project_ref; recovery_gate_status=$proof.recovery_gate_status
 receipts_count=$proof.receipts_count; latest_receipt=$proof.latest_receipt
 ledger_full_row_md5=$proof.ledger_full_row_md5; tables_verified_count=$proof.tables_verified_count
 row_count_mismatches=$proof.row_count_mismatches; ledger_match=$proof.ledger_match
 constraints_and_indexes_match=$proof.constraints_and_indexes_match
 app_catalog_parity_match=$proof.app_catalog_parity_match
 auth_users_and_identities_match=$proof.auth_users_and_identities_match
 passphrase_escrow_confirmed_separate=$proof.passphrase_escrow_confirmed_separate
 drive_upload_executed=$proof.drive_upload_verification.executed
} | ConvertTo-Json -Depth 4
```

The executable Node verifier `scripts/rc19-recovery/verify-owner-retained-artifacts.mjs` additionally enforces all Owner-provided proof fields and independently checks both signoff copies. Run from a reviewed checkout (no checkout/reset of local WIP required):

```powershell
node .\scripts\rc19-recovery\verify-owner-retained-artifacts.mjs --archives $archives --proof $proofPath --repo-signoff $signoffs[0] --shared-signoff $signoffs[1]
```

Only the sanitized verifier result is needed for handoff. Do not send the passphrase, decrypted files, Auth rows or archive bytes. A hash match verifies retained artifact identity, not a new restore or migration acceptance.

## Isolated rehearsal boundary

Use the existing local compatible Supabase/PG17 runtime and separate escrow. Verify its marker, loopback identity, GoTrue version/image and database binding first. Stream-decrypt through binary-safe pipes directly into that isolated runtime; do not use text-encoding PowerShell pipelines for compressed SQL/storage or write plaintext dumps to SSD. Do not invoke the original script's backup/export functionality. Do not run in GitHub Actions with Production database/Auth data. Do not alter Production or managed Auth catalogs to force compatibility.

Retain the original classification:15 application-restorable default ACL groups,12 managed ACL groups omitted,1 application ensure_rls trigger,6 managed event triggers omitted. These are explicit recovery-scope limitations; no universal managed-schema parity claim follows. Capture exact failing GoTrue SQLSTATE42703 statement and corresponding catalog before proposing compatibility changes.

The raw receipt loader accepts stdin (`-`) and the legacy runner supports `RC19_W4_RAW_HISTORICAL_RECEIPTS=-`; SHA256 verification and SQL generation occur in memory. An archive hash is not the hash of a raw receipt JSON stream. Bind any receipt stream to reviewed recovery provenance and the appropriate raw-stream hash independently. Preserve array bounds, NULLs, statement boundaries and full-row fingerprints. Restore ledger bytes from the original archive, never regenerate them from source SQL. Legacy constructed-schema rehearsal is still not historical upgrade proof.

## Rollback compatibility from actual source leads

`node scripts/rc19-recovery/check-rollback-client-contract.mjs` reads Git objects only. The checked source module at all four supplied leads9b571c98/fd87de94/72571ce5/e573b97b calls five retired mutation RPC names (nine overloads). It is incompatible with the receipt-migration interface. Current integration's same module uses shift_swap_operation_v1. See W4_ROLLBACK_OWNER_LEADS_SOURCE_CONTRACT.json for exact source/module hashes.

| Application/source | Existing historical schema | Forward receipt schema |
| --- | --- | --- |
| Primary/secondary/historical deployment | Exact deployed tree still requires dirty-tree/source-manifest reconciliation | Cannot certify. Supplied source leads are incompatible with retired mutation permissions |
| Receipt-aware integration candidate | Compatibility with old schema not established; receipt RPC is a forward dependency | Static module compatible candidate only; existing scoped runtime receipts preserved, full recovery rehearsal pending |

Do not restore retired EXECUTE privileges. Recovery preference is a reviewed receipt-aware forward-repair application on the forward schema, followed by fresh-session authorization/replay and before/after nonempty roster, attendance, reports, receipt and locked-payroll fingerprints in the isolated runtime. This is application recovery, not database rollback. No Production recovery is authorized here. Freeze0f66b14f is not proof of the retained11-Nov deployed tree. No full05.20/07.07 closure from this handoff.

## 06 Dec ICT — historical forward complete; next managed Auth source preflight

Owner screenshot (receipt timestamp 2026-12-05T17:04:00.070Z) reports `SCOPED_HISTORICAL_FORWARD_PASS`, 117 unchanged + 42 applied = 159, exact statement receipts, registered expiry job, local cron paused, RAM cleaned. Preserve that result; do not repeat the archive-only or forward-only drill. Original sanitized JSON is still required for durable receipt attachment. The prior RAM database no longer exists; a new, separately approved **Auth-specific** local cold-start rehearsal needs a private restored database, not a GitHub runner with real Auth data.

Actual read-only Production Auth ledger (85 versions) covers all 78 upstream migration version IDs at official `supabase/auth` tag `v2.199.0`, commit `0725a1d90cd9fbbb2a26f3baf18afd400a436f66`. Seven retained 2017–2018 versions are absent from this upstream tree and must be preserved. See [W4_MANAGED_AUTH_RELEASE_SOURCE_PREFLIGHT.json](./W4_MANAGED_AUTH_RELEASE_SOURCE_PREFLIGHT.json) for all source blob IDs and the official Linux amd64 asset SHA256. This is a source-version candidate, not proof of deployed Auth version, binary bytes, SQL content parity or GoTrue startup.

Before any private archive access, download and verify the official asset in WSL as ordinary user, with no Production credentials. Verify architecture and archive listing; reject hash mismatch. Do not execute unreviewed tar entries. Then prepare an isolated no-egress cold-start harness that checks exact restored Auth ledger/catalog before and after startup, no replay of removed OAuth column DDL, actual service health and synthetic-only login/refresh, negative authorization and cleanup. Do not mutate restored real identities, enable outbound email/hooks, fabricate receipts, or restore old RPC grants. The seven legacy receipts are not deleted. No new backup or Production writes. Managed Auth and full 05.20/07.07 remain open until this runtime proof exists.

## 06 Dec ICT — current recovery and release pointer

The historical forward, baseline Auth and combined same-restored-database post-forward Auth rehearsals are scoped PASS; see [combined receipt](https://github.com/anhkienk4-max/live-app-main/issues/80#issuecomment-7442483270). Owner approved Scoped DONE of 05.20 while preserving full recovery and 07.07 separately. Do not run these earlier drills again. The current execution reference is [one-shot cutover review plan](../../ONE_SHOT_PRODUCTION_CUTOVER_PLAN.md); the legacy commands and older local archive paths above are historical evidence only. No new backup or Production restore authorized. Current canonical local CLI rehearsal117+43=160 is SCOPED PASS; all162 canonical SQL paths match reviewed inventory. Receipt-aware application45284201 passed actual hosted recovery replay with fresh GoTrue session; exact post-lock same-fixture recovery, managed Auth on the160 baseline and immutable recovery deployment identity remain pending. G11 current app OAuth scoped PASS, cutover canary pending. Historical deployed Git SHA remains unknown. Do not infer it from source leads.


## 07 Dec ICT — final 160-receipt combined Auth rehearsal

Use the existing private WSL pipeline, retained four ciphertext archives, verified CLI 3.2.0, and pinned official GoTrue asset. The runner now explicitly accepts both `--combined-recovery` and `--d08-canonical-rehearsal` together with `--auth-asset=...`. This selects the already pinned canonical 43-file source `39cd12d50024ff7c5919f5224d549bba2ead86f0`, verifies 117+43=160 and D08 catalog ACL before and after GoTrue cold start, and compares the business projections (including D08 tables after migration). No production URL, unreviewed CLI, passphrase transfer or network egress is allowed. Keep old 159 and standalone 160 receipts intact.

From the existing reviewed WSL invocation, retain the exact existing `--repo-dir`, `--archive-dir`, `--cli`, `--auth-asset` and isolated network namespace; set a new nonexisting `--receipt-out` and add both flags above. First use `--check-only`; only after `COMBINED_D08_CANONICAL_PREFLIGHT_PASS`, use the same invocation without `--check-only` and with the existing local escrow mechanism. Do not paste secrets into chat, shell history, or CI. This is a private isolated recovery rehearsal, not creation of a backup or Production cutover. The required sanitized receipt has schema `rc19-owner-combined-d08-canonical-recovery-rehearsal/v1`, target `LOCAL_RAM_PG17_COMBINED_D08_CANONICAL`, status `SCOPED_COMBINED_POST_FORWARD_AUTH_PASS`, post_receipts=160, post_forward_auth_verified=true and ram_drill_cleaned=true. Runtime must actually pass; runner support alone is not evidence.


## 07 Dec ICT — canonical 161 combined rehearsal (source implementation)

The scheduler-notification correction changes the pinned release plan to 163 canonical files, 44 forward migrations and 117+44=161 receipts; latest 20261207081441. Use the same reviewed isolated WSL invocation and the existing archive, CLI 3.2.0, official Auth asset and escrow mechanism. Fetch the reviewed source and runner while outside the isolated namespace. Keep all previous 159/160 receipts unchanged. Do not execute an additional 160 rehearsal solely to obtain a superseded count.

Replace the old D08 canonical mode flag with `--canonical-161-rehearsal`, retain `--combined-recovery`, use a fresh nonexisting receipt path and first add `--check-only`. This mode requires the Auth asset and rejects combining with either old D08 mode. The immutable source pin is `e4d07526113979d075621f5b67b5d3174ffc73f3`. Continue only after `COMBINED_CANONICAL_161_PREFLIGHT_PASS` then remove only `--check-only` using the existing private escrow mechanism.

Required receipt: schema `rc19-owner-combined-canonical-161-recovery-rehearsal/v1`, target `LOCAL_RAM_PG17_COMBINED_CANONICAL_161`, status `SCOPED_COMBINED_POST_FORWARD_AUTH_PASS`, post_receipts=161, latest=20261207081441, forward.exact_forward_statement_receipts_verified=true, post_forward_auth_verified=true, business_forward.all_match=true, business_after_auth.all_match=true, canonical161_scheduler_catalog_verified=true, ram_drill_cleaned=true. Cron remains paused on the restored historical data; scheduler execution is proved separately in synthetic hosted acceptance, not by mutating historical requests. This is scoped recovery evidence, not full rollback, Storage restore, final acceptance or Production authorization. No private runtime execution is claimed by this source change.
