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
