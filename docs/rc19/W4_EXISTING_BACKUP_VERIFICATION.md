# Verify the existing 03-Dec encrypted archives

This is a standalone archive-only restore, not another backup. Keep the original four archives unchanged. Download both `scripts/rc19-recovery/verify-existing-owner-backup.ps1` and `.mjs` into the same Windows directory. Neither depends on the original repository or backup pipeline. Use Windows PowerShell5.1 and the existing Ubuntu-24.04 WSL installation with PG17, Node, Python3, GPG and gzip.

```powershell
& "$env:USERPROFILE\Downloads\verify-existing-owner-backup.ps1" -CheckOnly
& "$env:USERPROFILE\Downloads\verify-existing-owner-backup.ps1"
```

The default archive directory is `%LOCALAPPDATA%\rc19-w4-encrypted-backups\egdjnpmoasarrttvhgds-117-fresh-20261203`. Override `-ArchiveDir` only for the same pinned archive set. Enter the existing encryption passphrase only at the masked terminal prompt. No Production password or OAuth token is needed. Do not send the passphrase or run the original backup pipeline again.

The first command verifies script/archive SHA256 and Node syntax without secrets or database execution. The second starts socket-only PG17 in private `/dev/shm`, restores archives01–03, independently reads the persisted catalog/ledger and validates archive04 against restored Storage metadata. It stops PG and removes the RAM workspace. It writes `archive-only-restore-verification.json` beside the archives, without overwriting an existing receipt. If a previous receipt exists, preserve it and use a new explicit `-ReceiptPath` for any justified retry.

Share only this sanitized JSON receipt. Do not upload plaintext database contents, Auth rows, decrypted photos or raw PostgreSQL logs. Failure output identifies the stage, code and SQLSTATE where available. If PostgreSQL cannot stop, the result is FAIL and private RAM is retained for controlled local cleanup rather than deleting a running database.

`SCOPED_ARCHIVE_RESTORE_PASS` proves only the named restore/readback scope. The original source snapshot inventory was held in memory and lost when upload failed before manifest persistence. Its parity cannot be reconstructed from a restored database alone. Full source row/content parity, original Storage object hashes, compatible managed Auth service startup, historical forward migration and application recovery are separate acceptance requirements. The verifier explicitly keeps all full gates false. Never use the old 22-Nov pinned archive verifier for this fresh set.

Source root cause: Owner pipeline SHA256 `f1ef4bb9dde38ea4a9c5b0f0aa010f9863336a67ac8354ef22e9cbacfc8d3609`; `finalizeManifest` awaits upload before writing the manifest, after restore and RAM cleanup. A rejected upload discards the in-memory outcome. The new module has no upload step and durably writes a scoped receipt after cleanup. It does not recreate a historical PASS manifest.
