# Agency rollout offline input contract

The reviewed read-only collector/evaluator derives from Owner handoff d7f5b358. It reports data and catalog exceptions and never opens a DB connection, writes mappings, creates memberships or authorizes release. SQL execution still requires an explicitly approved target; no Production snapshot was collected in this batch.

`agencyCode` is the existing nullable source classification (`ada`, `snap`, `live_ai`). Owner permits unresolved NULL values, including the retained110/125 classification observation. There is no100-percent classification requirement. `canonicalAgencyId` is a separate HR-authoritative authorization key and cannot be manufactured from classification, Brand, staff name, email similarity, execution source or schedules. The synthetic125-row regression proves only validator behavior, not real HR mappings.

Required supplied inputs before real authorization rollout:

- Approved snapshot scope and source reference/checksum; exact existing `shifts.id` values, source classification (including NULL), independently verified canonical Agency UUID or unresolved NULL.
- HR source name/version/checksum and immutable HR user and Agency keys.
- Approved exact HR-user-key → `business_users.id` mapping; duplicate or unresolved people remain exceptions.
- Canonical Agency directory mapping, membership effective start/end and active/revoked state, with existing provenance/approval fields from the canonical membership contract.
- Explicit operational review of current/future canonical-unmapped rows before enforcing a trigger that denies their non-Admin mutations. A classification NULL is valid data and does not itself grant or revoke membership.

The collector excludes soft-deleted/archived shifts and tolerates a baseline without `end_date` or `authoritative_agency_id`. It reads the existing scheduled/preparing/live current/future scope; it is not a complete historical or all-lifecycle authorization census. Missing schema, unknown canonical scope, disabled triggers and empty scope remain visible. Exceptions contain shift IDs and reason codes; invalid JSON diagnostics do not echo input.

`catalogStatus=CATALOG_PREFLIGHT_CLEAR` remains data/catalog scope only. `releaseReady` always stays false. Actual authenticated role/scope behavior, the historical migration baseline and recovery compatibility remain independent required evidence. This tooling does not change the original66-item tracker or the15 unresolved classifications.

The independent HR mapping validator `scripts/rc19-agency-membership-dry-run.mjs` now takes schemaVersion2 input (selectively reviewed from d0e0d728). It requires explicit HR and inventory hashes, nonempty known users, Agency directory, membership records, a declared required-shift inventory and exact version-bound mappings. The required-shift set is the independently approved authorization rollout scope, not a demand to classify all125 source rows. Do not manufacture missing mappings or omit an operational shift to clear the validator; unresolved operational exceptions stay visible in the separate read-only collector and require authoritative resolution or Owner policy. Neither validator verifies the external source itself.

Invocation: `node scripts/rc19-agency-membership-dry-run.mjs /approved/input-v2.json`. Output contains codes, row indexes, counts and hashes; no HR identity values. Invalid input exits nonzero. `PASS` is offline input consistency only (`externalSourceVerified=false`, `productionAuthorized=false`, `writesPerformed=false`). The26 standalone regression cases are mandatory in the Unified gate alongside the existing rollout evaluator6 tests/12 retained self-tests. No Production data was collected or written during this implementation.
