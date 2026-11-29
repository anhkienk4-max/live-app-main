# Segment staffing lifecycle handoff

Source baseline inspected: integration `5787d51d`, including `957463a1`.
Lane01 imports **only** migration 20261129140000 from that checkpoint, byte-for-byte
(SHA256 `677dc55e104629d5f794f5c29949da90f1b81489dbc6bbe9717ec5dc4ecc71c9`).
Shared runner/workflow/browser and B1/B2 source files are untouched.

Forward migration 20261129160000 adds an exclusion-aware same-parent interval guard,
uses it for self registration, approval (including canonical bulk review), and
reassignment when the excluded registration identifies the exact target segment.
Legacy null-segment calls retain their prior guard. Multi-role restrictions and
conservative cross-parent conflicts remain unchanged. Staffing consistency counts
**distinct roles**, not same-role segment registrations. Self registration locks
parent before segment and refreshes the canonical lock after success. Existing
Agency triggers, capacity triggers, version wrappers and historical FK rows remain
in force. PASS/Swap retains its already segment-aware implementation and timing policy.

Candidate availability has an explicit six-argument overload ending in
`p_staffing_segment_id text`; the legacy five-argument contract remains intact.
The service accepts optional `staffingSegmentId` and forwards it. Segment callers
must supply it. Leader Brand and canonical Agency restrictions precede paging;
candidate Agency membership is not inferred from Brand. Admin authority is retained.

## Existing hosted runtime invocation

Replay both migrations through the integration-owned migration process, then run:

```sh
node tests/rc19-w4-segment-staffing-runtime.integration.mjs
```

Existing runtime variables: `RC19_W4_RUNTIME_URL` (loopback :54321),
`RC19_W4_RUNTIME_DATABASE_URL` (loopback :55432/postgres),
`RC19_W4_RUNTIME_DATABASE_MARKER`, `RC19_W4_RUNTIME_ANON_KEY`.
Additional **file paths**, not new credentials/infrastructure:
`RC19_W4_SEGMENT_STAFFING_FIXTURE` and `RC19_W4_SEGMENT_STAFFING_EVIDENCE`.
The fixture is an owner-only runtime JSON file, never committed/uploaded as evidence.
Reuse canonical runtime-generated actors and Agency mapping. Required shape:

- `sourceSha`: actual application checkout SHA; `runtimeMarker`: existing DB marker.
- `actors`: admin, member, second, third, wrongAgency, wrongBrandLeader. Each has
  `authUserId`, `businessUserId`, `email`, `password` for **synthetic GoTrue** actors.
  member/second/third are qualified Hosts in the correct canonical Agency;
  wrongAgency has no target Agency membership; wrongBrandLeader lacks target Brand scope.
- `shiftId`, `shiftIds` (all tested shifts), `k01`, `k02`, `k03`, `overlap`:
  fresh scheduled future parent, exact persisted segment IDs, Host capacity 1 per
  segment; K01/K03 disjoint; overlap intersects K01; K02 is disjoint from K01/K03.
  No initial active registrations. Registration approval required. At least one
  other unfilled required position must remain so full staffing does not close
  registration before the negative conflict cases. Cancellation must be within
  the existing allowed cutoff. Do not change settings/policies to obtain PASS.
- `memberSearch`: unique member full-name substring for candidate lookup.
- `legacyShiftId`: fresh parent with zero segments, matching Agency and no temporal
  conflict with the segmented parent or any actor fixture. Include in shiftIds.
- `history.assignmentIds`, `history.beforeFingerprint`: separate synthetic pre-existing
  history with nonempty attendance, actual and payroll references. Fingerprint is
  SHA256 of JSON.stringify of the `historyRead()` payload in the module. The module
  also independently reads it before and after mutations; no historical rewrites.

Cases SEG-01/02/03 cover disjoint, duplicate and overlap registration; SEG-APPROVE
covers direct and bulk approval; SEG-04 capacity; SEG-05 Agency/Brand denial;
SEG-06 concurrent manual assignment; SEG-07 stale version; SEG-08 cancellation and
lock/readback; SEG-REASSIGN replacement; SEG-09 nonempty historical fingerprints;
SEG-CANDIDATE interval availability; SEG-10 parent legacy duplicate semantics.
Each case records individual result and independent PostgreSQL rows; failed setup
exits before business certification. Sessions/passwords are omitted from evidence.
History fixture provenance must be labelled synthetic. This module does not claim
normal Attendance/Payroll lifecycle acceptance or rerun PASS/Swap receipt evidence.

## Evidence scope

Local SQL engine regression: PGlite (minimal identity stubs), not actual Auth/RLS/PG17.
Hosted GoTrue/PostgREST/PG17: not executed here; no runtime variables or running
Docker containers were supplied. Integration must provision the isolated fixture
extension on its existing marked runtime and execute the module. No new environment.
05.20 remains BLOCKED pending an authorized historical baseline. All 66 checklist
criteria remain unchanged; this handoff promotes none without runtime evidence.

## Integration compatibility correction

Integration uses Docker psql read-only, not the undeclared pg package. Required runtime also includes RC19_W4_RUNTIME_DATABASE_CONTAINER. Do not create an overlapping segment by direct SQL. Replace the original overlap field with overlapParentShiftId and overlapParentSegmentId, for a valid separate overlapping parent in the same Agency, and overlapCreate (exact canonical create_shift_with_staffing_segments RPC arguments, unique ASCII alphanumeric/hyphen/underscore title, no existing parent with that title, two overlapping in-bounds segments). The module requires canonical 23P01/STAFFING_SEGMENTS_OVERLAP and unchanged parent readback, followed by cross-parent SHIFT_CONFLICT. Include all persisted tested shifts in shiftIds. The negative Agency test uses an empty K02 before assignment. Stale assignment uses P0001/STALE_WRITE; scheduled reassignment uses database statement_timestamp(), not future segment start. Mandatory 14 case IDs. The same-parent interval guard is independently covered by the PGlite regression, not an impossible canonical fixture. Fixture builder and hosted execution remain outstanding. Source review only; no Production or policy changes.

## Executable fixture builder

The runtime module now builds its own isolated fixture through
`tests/rc19-w4-segment-staffing-fixture.mjs` when no fixture path is supplied.
Run with the existing TypeScript loader:

```sh
node --import ./tests/typescript-alias-loader.mjs tests/rc19-w4-segment-staffing-runtime.integration.mjs
```

The existing six RC19_W4_RUNTIME variables are reused; set only the output path
`RC19_W4_SEGMENT_STAFFING_EVIDENCE`. Runtime API port is **55421** (the earlier
54321 reference above is superseded). Fixture credentials stay in memory, never
in the evidence artifact. Builder sessions sign out before independent fresh
actor authentication. Parent/segment creation uses canonical APIs, including the
23P01 overlap negative test. Agency setup reuses the canonical temporal fixture
helper, with membership effective before the test rather than future shift date.
Historical control uses a separate completed synthetic shift, real record/review
and calculation APIs, 3600 seconds / 360000 VND and nonempty PostgreSQL references.
It is not evidence of normal camera/provider capture or B1/B2 closure.

Cancellation fixture clarification: the fresh actor inventory includes `support`, independently qualified for Support. SEG-08 fills all three Support positions, proves full lock and Member cancellation denial; Admin removes Support K01 to unlock, then Member cancels Host K01. Support K02/K03 remain unchanged.

Hosted103 correction: overlap creation uses a different business date so canonical parent identity does not reject it before overlap validation. Full roster self-cancellation must be denied with CANCELLATION_CLOSED and unchanged readback. An authenticated Admin removes only Support K01 to unlock, then Member cancels Host K01; Support K02/K03 remain. Reassignment counts exact Host role. Optional RC19_W4_SEGMENT_STAFFING_CASES is a strict comma-separated subset for diagnostic reporting; unselected SEG-01/APPROVE/06 are isolated fixture prerequisites in setupCases, never silently promoted as selected acceptance.
