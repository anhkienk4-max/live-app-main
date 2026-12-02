# One authorized fresh backup — secure terminal handoff

Authorization: Owner #80 comment7353253662. Existing destination168iIkmPqQOo3BHnWo7qUs6tBX9Zvo_gt; no new folder. Live Production preflight is retained in W4_FRESH_BACKUP_PRODUCTION_PREFLIGHT.json. No backup has started in Cloud, so local operator must claim exactly one execution and check the destination again before starting.

Cloud cannot mount C:, access the original22-Nov pipeline/escrow, or establish a pg_dump connection. Supabase connector supports aggregate/read-only SQL, not a lossless pg_dump/Storage stream. Do not reconstruct a backup by collecting table rows through chat/tool output. No PostgreSQL client, configured DB/Storage credentials, escrow or reviewed pipeline exists in this Cloud environment. Do not install/retry another full Supabase stack to bypass these dependencies.

## Local Antigravity: first read-only action

From a reviewed local checkout containing this source, run:

```powershell
& .\scripts\rc19-recovery\inspect-owner-backup-pipeline.ps1
```

The default path is the exact Owner-provided run-owner-prod-encrypted-full-backup.ps1 in rc19-w4-release-closure-0f66b14f. This inspector parses but never invokes or dot-sources it. It emits only source SHA256, parameter names, parser error IDs and installed tool paths; no parameter defaults, credentials or passphrase. Return only that sanitized result. If the new inspector is not available in the local checkout, this equivalent inline command is read-only:

```powershell
$p='C:\Users\KienNguyen\Downloads\KIEN ADA code\OPS LIVESTREAM PLATFORM\rc19-w4-final-integration\test_reports\rc19-w4-release-closure-0f66b14f\run-owner-prod-encrypted-full-backup.ps1'
$tokens=$null; $errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile($p,[ref]$tokens,[ref]$errors)
[pscustomobject]@{ pipeline_sha256=(Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash; parameter_names=@($ast.ParamBlock.Parameters | ForEach-Object {$_.Name.VariablePath.UserPath}); parse_error_ids=@($errors | ForEach-Object {$_.ErrorId}); backup_executed=$false } | ConvertTo-Json -Depth 4
```

## Execution by the existing local lane

Review the actual original pipeline and its parameter contract locally before invocation; do not guess flags or blindly run its defaults. Confirm all four stream-encrypted outputs, independent key escrow and correct target/read-only connection. Credentials belong in the existing secure terminal mechanism (protected credential store/pgpass with restricted permissions or secure interactive prompt), never CLI arguments, transcript/history, chat, source or logs. Retrieve the passphrase using the established separate escrow on that terminal; Cloud does not require it.

Execute exactly one fresh complete backup set using that original reviewed pipeline. Preserve managed Auth/schema/ledger bytes and explicitly scope managed ACL/event-trigger restore differences. Keep compressed plaintext streams in binary pipes/RAM, never SSD. Check every subprocess exit code; a failed pg_dump/encrypt/storage stream cannot become a completed archive. Do not create a second backup merely because upload failed: retry upload of the same verified ciphertext.

Upload the four encrypted outputs plus their actual manifest to the existing Drive folder. Verify parent ID, no anyone/domain/group or non-owner effective access, download each completed object and compare SHA256/byte size with the same local ciphertext. Higher platform-root sharing must not be changed; check the limited-access boundary and each actual uploaded file. No plaintext DB/Auth/Storage data in GitHub Actions or repository.

Restore only to an explicitly marked compatible isolated Supabase/PG17 runtime via binary stream decryption; verify raw receipt rows/arrays, row counts, schema/indexes/constraints/RLS/default ACL/event triggers, Auth users/identities and Storage object bytes/hashes. Record image/version/target marker and preserve the original archive set. Compare scope against the22-Nov classification15 app/12 managed ACL and1 app/6 managed event triggers; never manufacture omitted managed catalogs.

Use this same baseline for the complete current forward plan and receipt/retry/rollback tests, then receipt-aware application recovery. Reconcile retained deployment source/dirty changes before any rollback compatibility claim. No retired RPC EXECUTE restoration and no Production restore/migration/deploy.

Return only sanitized manifest/recovery receipt with encrypted archive Drive IDs, parent/ACL evidence, SHA256/byte size/readback results, ledger fingerprints/count/latest, catalog/Auth/Storage parity summaries, isolated runtime identity, exact source/harness SHA and per-case failures. Do not return secrets, Auth rows, decrypted files or archive bytes in GitHub. Checkpoints01.03/07.06/05.20/07.07 remain open until their respective actual evidence passes.
