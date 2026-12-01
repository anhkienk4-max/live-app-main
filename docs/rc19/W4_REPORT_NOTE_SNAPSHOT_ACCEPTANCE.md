# D07 backend saved-note/report revision supplement

Owned independent module: `tests/rc19-w4-report-note-snapshots.integration.mjs`. It reuses the canonical marked PG17/GoTrue/Agency fixture. No Browser suite, Payroll B1/B2, provider, workflow policy or product code is changed. The existing shared orchestration selects only `REPORT_NOTE_SNAPSHOTS_ONLY`; all runtime safety/build/readiness gates remain required.

The fixture's assigned Member writes a note at an exact staffing-segment timestamp and creates their own report. Actual Admin preview uses the real report snapshot handler, with a real GoTrue identity resolver and the actor's real PostgREST client. This is an in-process API handler execution, not a browser or a network HTTP request. The report is saved twice concurrently with one key, then enters the existing authorized Admin review and confirmation flow. Independent PostgreSQL reads verify versions, sources and receipts.

Three cases:

- `REPORT-NOTE-PREVIEW-SUBMIT`: exact shift/segment/author/note/version, saved-note preview, Member report save/retry (one receipt), authorized Admin review and confirmation.
- `REPORT-NOTE-CORRECTION-IMMUTABILITY`: later author correction changes preview only; old report/source revisions stay byte-equivalent as JSON. A confirmed edit is denied. Authorized reopen and confirmation capture note v2 without rewriting old v1 snapshots.
- `REPORT-NOTE-RELOGIN-REPLAY-PRIVACY`: distinct real GoTrue session and independent auth.sessions readback; old/new API source snapshots match persisted versions; external projection contains no personnel note content/identities; same-key replay leaves history unchanged; changed payload, wrong actor, stale version, Member internal read, unassigned Member read and anonymous read are denied.

Expected final state: report v6 confirmed;6 report revisions/6 immutable source snapshots/4 report mutation receipts; original snapshot at report v4 contains note v1, report v6 contains note v2. API/PG snapshot fingerprints use recursive key ordering to avoid treating JSON object serialization order as content drift. Negative results and expected/actual errors are recorded without tokens, sessions or OTP values.

Existing six runtime variables plus `RC19_W4_TEMPORAL_APPLICATION_SHA` and `RC19_W4_TEMPORAL_EVIDENCE_DIR` are supplied by the authorized reusable workflow. Standalone invocation from its exact reviewed application checkout:

```sh
node --import ./tests/typescript-alias-loader.mjs --test --test-isolation=none tests/rc19-w4-report-note-snapshots.integration.mjs
```

Artifacts identify exact application/module/fixture SHAs, marker, actors, registration, segment, report/note, API observations, operations, negatives and independent PG rows. A setup or assertion failure remains FAIL with partial evidence. There is no mock authentication or default PASS. Full D07/06.03, actual browser interaction, report export download, provider G11 and strict Combined remain separate; the module explicitly reports those scope limits.

First actual run46593899568 (artifact15461270729, ZIP SHA256 db7e00bedaa1c9eab7627e3177e97cc47f8efe60e5ff4bddc7393b083653b3c3) reached real Member note creation, then correctly returned23505/REPORT_ALREADY_EXISTS. The canonical Payroll fixture already creates a confirmed Final Report and KV before approving actual work. No product SQL change is needed. The probe now creates its own shift through parser/normalized preview/repository APIs, its own canonical Agency mapping/segment assignment and authorized preparing→live→completed transitions on a separate past business date. It never deletes/reopens the original report or changes its submitter. Nonempty approved actual and confirmed report/revision/source fingerprints of the original fixture must remain unchanged. Shared fixture files and Payroll business logic are untouched.

Second run46594891797 (artifact15459964337, ZIP SHA256 5e59d16a79688837ff50d3dc02dbec069a6e635030283ec46a031ff37c42236f) created the isolated shift/segment but stopped before assignment. Its early assertion wrapper omitted the underlying RPC code; no D07 case passed and no product SQL defect is inferred. The next bounded correction matches the already-verified canonical fixture's00:00–23:59 parent and07:00–09:00 K01 template on the separate date, and journals exact assignment SQLSTATE/error code plus independent pre-assignment shift/version/lock state and all setup substages. It retains the same assigned interval, Member actor, required denials and normal lifecycle. Failed runs remain evidence, not PASS.
