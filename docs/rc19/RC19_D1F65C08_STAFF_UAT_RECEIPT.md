# Staff account restriction focused acceptance

Baseline `d1f65c0820b4e15a2f7225bd7d974f813193e490`. The fix is uncommitted and is not covered by baseline CI or the prior full UAT receipt.

The Member account-management route was hidden at 1440 and 768 pixels by an automatically opened staff detail overlay. The detail auto-selection now runs only on the staff directory tab. The off-tab overlay was removed. Directory details remain inline.

The focused browser rehearsal used a disposable PG17.12 / GoTrue / PostgREST runtime and a local production build containing the fix. At 1440, 768, 390 and 320 pixels the restricted state was visible, no dialog opened, and the admin workspace API returned 403. The source-contract and destination tests passed 6/6. Scoped ESLint and the isolated Next production build, including TypeScript, passed.

This receipt covers the Staff defect only. It does not establish full Business UAT or exact-SHA release acceptance for the modified tree. Prior Antigravity evidence remains scoped to its recorded SHA and checks. G11 fail-closed checks do not establish a real Drive upload. Production G11 canary remains pending approval.

## Navigation follow-up

The isolated authenticated navigation rerun passed for Admin, Leader and Member at 1440/768/390 pixels, with zero page errors or HTTP 409 conflicts. Login layout and invalid-password rejection were checked. Member administrative endpoints denied access and the Admin G11 probe failed closed. This covers IDs 19–21 navigation and the disabled probe only. The isolated runtime used synthetic fixtures and the uncommitted Staff fix.
