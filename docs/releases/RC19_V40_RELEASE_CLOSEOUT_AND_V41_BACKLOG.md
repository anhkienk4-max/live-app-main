# ADA OPS Livestream — RC19 V40 Release Closeout & V41 Backlog

- **Release Version:** RC19 V40 (`codex/rc19-singapore-migration` → `main`)
- **Production URL:** https://ops5729.top (`sin1`)
- **Deployed Application Commit SHA:** `5993b2d2e49efe5d142ab43a655240d92a3c14aa` (Vercel deployment `dpl_9YrDvQs1oXgss9EcQu3Fc4pUureg`, zero app delta from candidate `83bbf6dc5643344a819979bf214dd172c5179cc1`)
- **Supabase Singapore Project:** `eabriaizfbxilgtmtrca` (`ap-southeast-1`, PostgreSQL `17.12`, `172` migration receipts through `20261222150000_v40_studio_and_rules_center.sql`)
- **Verified Backup Snapshot:** `20261223T084036Z` (5 GPG archives + manifest + `7/7 PASS` CLI 3.2.0 rehearsal)
- **pg_cron Recovery:** Job `1` (`refresh-automatic-shift-statuses`) & Job `2` (`rc19-expire-unapproved-swaps`) restored to `active = true` and verified `succeeded`.

## V40 Feature Scope Closed

1. **Ops Maintenance Windows (`20261222042300_ops_maintenance.sql`):** Scoped PT423 write guards, reminder/start ack receipts, emergency replacement permit exception, and `/maintenance` control center.
2. **Studio Coordinator 9-Tab & Operations Rules Center (`20261222150000_v40_studio_and_rules_center.sql`):** Backfilled `studio_rooms`, booking/shift overlap locks (`23P01`), batch assign/undo, rules guidance & review workflow, and full RBAC/RLS isolation.
3. **Staff Account Requests P1 Fix (PR #203):** `/staff?tab=accounts` routed via authorized `list_account_requests` RPC without widening direct table grants.
4. **Livestream AI Support:** AI External (`0/0/0`, no forced Studio booking), AI ADA (`0/0/1`), and Human shifts reconciled end-to-end across Calendar, Staffing, Attendance, and Payroll.

## Deferred to V41 Backlog (P1 / P2)

1. **External Agency / Live AI Partner Management:** Partner directory, SLA tracking, contract rates, and external settlement reporting.
2. **One-Click AI Shift Presets & Excel AI Import Template:** Dedicated `0/0/0 AI External` and `0/0/1 AI ADA` creation templates and sample workbooks.
3. **AI vs Human & Studio Operational ROI Analytics:** Cost-per-shift, Studio utilization, and GMV/hour efficiency analytics comparing Human, AI ADA, and AI External.
4. **Non-P0 UX Refinements:**
   - `ShiftFormDialog` `handleSyncCapacityFromSegments()`: allow `Math.max(0, ...)` when zeroing staffing capacities directly.
   - Display explicit `"Không yêu cầu nhân sự"` badge on `ShiftCard` / `StaffingWorkspace` when `0/0/0`.
   - Add option to exclude `agency`/`external` shifts in `v40StudioEngine.ts` auto-suggest room planner.
5. **External WAN Media Playback (`MEDIA_VIEWER_ENABLED`):** Deferred under explicit Owner decision until WAN gateway cutover is scheduled.
