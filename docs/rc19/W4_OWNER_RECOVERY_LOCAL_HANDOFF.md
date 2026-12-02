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
