# Owner-approved PASS/Swap expiry

Policy: [Issue #93 Owner decision](https://github.com/anhkienk4-max/live-app-main/issues/93#issuecomment-7337940275). Supersedes POLICY_PENDING only; no runtime acceptance promotion.

Canonical forward migration `20261202073805_rc19_w4_swap_segment_expiry.sql` was generated with Supabase CLI 3.4.0 after review of proposal `7c76bd4a`. PASS uses the exact source registration segment start; Exchange uses the earlier exact source/counterpart start. Legacy parent fallback is permitted only where the parent has no segments. Missing/mismatched identity fails closed. Positive insert/accept/approve mutations check wall time after registration/shift/segment locks. Receipt replay remains in the existing authorized receipt path. Failed approval rolls back its transaction. Existing lead times, completed decisions, RLS and role scope remain authoritative.

The existing pg_cron scheduler expires at most 100 pending/accepted requests per minute under postgres, preserving the existing cancelled status vocabulary and appending system history with `reason=SWAP_REQUEST_EXPIRED`, exact deadline and assignment IDs. No roster, attendance, payroll or receipt mutation occurs in the sweep. All migration changes and job registration are one transaction, including conflict/owner checks. The public/Auth/service roles receive no scheduler execution authority.

## Evidence and remaining execution

- Canonical SQL fixture: `node --import ./tests/typescript-alias-loader.mjs --test tests/rc19-w4-swap-expiry.test.ts`. PGlite coverage includes before/equal boundary, exact identity, earlier Exchange segment, overnight ICT instants, approval transaction rollback, unchanged roster/completed rows, idempotent sweep/history, denied scheduler privileges. The cron fixture is a shim checking registration intent, not real cron delivery.
- Source inventories: 161 canonical files, 42 forward files, conditional historical projection 117+42=159. This changes source projection only; no historical receipt count was observed or rewritten. Official CLI 3.2 splitter source blob `361f8f74ab168e156e71ae31cf6cf1754236acfc` produced the new 15-statement array; all previous 41 pinned statement arrays were rechecked unchanged.
- Local PG17 attempt failed before container startup with filesystem `no space left on device`. No runtime mutation or PostgreSQL test result was produced. Only the newly extracted task CLI binary was reclaimed; worktrees, WIP, archives and databases preserved.
- Still required on the marked disposable hosted runtime: actual GoTrue actor create/accept/approve/replay, wrong actor/revoked membership, concurrent approval/expiry, authenticated denied mutation readback, nonempty locked payroll/attendance/report fingerprints, actual cron delivery and audit attribution. PGlite fixture results do not close these criteria.
- Antigravity UI handoff: display **Hết hạn / Expired** for system cancellation history with reason `SWAP_REQUEST_EXPIRED`, keep the persisted status `cancelled`, preserve normal cancellation distinction, and refresh on expiry/CAS errors. Browser interaction and DB readback remain required.

The active strict retry was pinned before this migration and cannot certify expiry. A reviewed application containing this migration and an updated harness must be used for expiry runtime acceptance. Production execution is not authorized.
