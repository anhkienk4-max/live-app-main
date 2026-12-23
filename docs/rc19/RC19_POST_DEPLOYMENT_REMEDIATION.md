# RC19 post-deployment remediation

Production deployment `dpl_2aBG4MN9MgGJzdFtjGnJxd3vEYdz` serves
`dcb3bc5b5b0beb31ebd52b5b9f644778ab741dea` at ops5729.top in sin1.
[Unified #468](https://github.com/anhkienk4-max/live-app-main/actions/runs/50264850577) passed.

## Delivered

- Dashboard live counts use the scheduled time window. Leader upcoming shifts,
  staffing summaries and scoped activity are displayed when available.
- Manual live overrides show an overdue warning and can return to automatic.
  The Owner confirmed the KAO 09:00–14:00 session ended. Its targeted,
  audited correction was verified.
- Admin settings provide guarded Agency, membership and unassigned-shift
  provisioning with source provenance. Migration `20261218085630` was applied
  to Singapore. All 166 previous ledger receipts retained their fingerprint.

## Production evidence and remaining acceptance

Leader dashboard showed zero live shifts, the 19:00 KAO shift, staffing 0/6
and activity entries. The minute scheduler had 15 recent successful runs.
Workforce still reported a scope conflict. Agency directory, memberships and
assigned Agency shifts remain empty. No mappings were inferred or backfilled.

Obtain authoritative Agency keys, source system/version and snapshot SHA-256,
business-user membership and effective intervals, and shift IDs with current
versions. Provision through the Admin controls, then verify Leader scope and
cross-Agency denial. Full role-based business UAT remains pending.
Go-live closure and v1.0.0 acceptance remain unconfirmed.
