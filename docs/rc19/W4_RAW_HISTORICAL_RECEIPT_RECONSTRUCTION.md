# Historical receipt reconstruction correction

Owner-authorized scope: Issue #93 comment7337940275, reuse retained artifacts for isolated rehearsal only. No new backup/export, Production restore, ledger rewrite or Auth catalog changes.

## Defect and correction

The legacy rehearsal runner built 117 ledger rows from source manifests, normalizing CRLF and storing entire files as one-element statement arrays. This is not a restore of Production receipts. The independently observed Production digest `13c5db7b…` differs from reconstructed `72a7e0e9…`; 49 Production rows had multiple statements (Master #80 comment7320035110).

The legacy runner now refuses to create a runtime without both:

- `RC19_W4_RAW_HISTORICAL_RECEIPTS`: path to the retained raw receipt JSON.
- `RC19_W4_RAW_HISTORICAL_RECEIPTS_SHA256`: independently reviewed SHA256 from the retained artifact/escrow receipt, not a hash invented to approve a reconstruction.

The JSON envelope is `{"schema":"rc19-w4-raw-historical-receipts/v1","rows":[...]}`. Each row must explicitly include `version`, nullable `name`, nullable `statements` (array of strings/NULL), and nullable `statement_array_dims` from PostgreSQL `array_dims(statements)`. The loader preserves byte content, NULL versus empty, element boundaries, NULL elements, and array lower bounds. It validates 117 unique versions and the observed legacy fingerprint before emitting captured SQL. SQL must not be logged or published. Source schema predecessor SQL is applied separately; receipt rows are never regenerated from those files.

Matching the legacy digest is necessary but insufficient: newline-joined MD5 ignores NULL elements and cannot distinguish collapsed statement boundaries or array bounds. Regression demonstrates this collision in canonicalization and verifies that the SQL loader still preserves the original arrays. The reviewed raw artifact SHA binds the file independently. Full-row PostgreSQL JSONB receipt parity and all catalog/data comparisons remain separate required evidence. No full05.20 promotion is implied by this source repair.

## Current missing evidence

No four encrypted Production archives, escrow, raw117 receipt snapshot, raw manifest/CLI130 pair, or original Auth42703 failing statement/catalog was found in the current local workspace. The two retained ~60KiB custom dumps are explicitly named disposable rehearsal records; their existence does not certify the117/115 Production baseline. Owner has been asked for existing paths/file IDs; no secret keys requested in chat.

The retained aggregate historical receipt is unchanged. The runner remains LEGACY_DISPOSABLE_REHEARSAL_ONLY and full05.20=false. Its schema is reconstructed; even a verified ledger input does not establish Production-compatible schema/Auth/data. Use the actual retained baseline and catalog provenance before historical upgrade acceptance. This change does not rerun the obsolete thirteen-file plan or modify the current complete forward plan.

Verification: focused PGlite SQL round-trip and negative fixtures, Python syntax, fail-closed missing-input check, TypeScript/ESLint, memory validation. PGlite results are source/fixture proof only. PG17 historical execution, Auth42703 and actual recovery remain dependent on the missing retained evidence.
