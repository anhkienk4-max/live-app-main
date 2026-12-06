# RC19 W4 #189 — media authority forward patch (review-only)

Status: SOURCE PROPOSAL, NOT APPLIED. Existing 158 canonical migration files and their reviewed inventory stay unchanged. This directory is outside supabase/migrations and is not auto-applied. No target environment is authorized.

## Actual code

- media-session-authority.sql: replace start/authorize RPCs to stop mutating the OBS ACL; new exact-session heartbeat RPC locks shift then session, checks current Auth + business identity and manage authority and persists last_heartbeat_at before returning a receipt.
- media-session-authority.test.sql: disposable PG17 fixture transaction, asserts grants/privileges, successful persisted receipt, unchanged OBS ACL on start/view, denial and unchanged heartbeat after wrong actor or revoked account, explicit viewer bound and revocation. Rollback all changes. Execute with psql -X -v ON_ERROR_STOP=1 -f <absolute path to test.sql> in the existing seeded rc19_w4_deltac_verify fixture, before any publisher starts. This is not a Production test.
- heartbeat-handler.patch: exact-source API + existing injected-test adapter; use git apply --check then git apply after reviewed RPC availability. Do not apply on its own.
- Reuse the current private.can_manage_shift_live_session and leader Brand scopes; do not grant direct table UPDATE or create new role capabilities.

## Integration handoff (Codex01)

Create the forward migration through the existing CLI workflow only after review; preserve old migration hashes, update ordered migration provenance and inventory, run fresh PG17 + historical compatibility. Do not apply this file automatically to any shared DB. After schema availability, switch only the authenticated Supabase heartbeat branch in lib/server/mediaPublisherSessionHandler.ts from RLS SELECT to:

```ts
const heartbeat = await db.rpc('heartbeat_shift_media_publish_session', {
  p_shift_id: data.shiftId, p_session_id: data.sessionId,
})
if (heartbeat.error) return mapSupabaseRpcError(heartbeat.error)
const row = heartbeat.data as {
  id: string; shift_id: string; media_path: string;
  publisher_auth_user_id: string; publisher_business_user_id: string;
  status: string; last_heartbeat_at: string;
} | null
if (!row) return errorResponse('MEDIA_SESSION_NOT_ACTIVE', 404)
```

Keep existing exact receipt identity checks. Validate last_heartbeat_at as a finite timestamp before signing; update current injected tests to expect the new RPC, not SELECT. No silent fallback to prior SELECT if RPC missing. Existing viewer handler already caps token at valid_until. Verify with actual caller GoTrue identities and independent PostgreSQL readback; additional wrong-shift/old-session, concurrent stop/handover/heartbeat, assignment and Leader scope removal, exact expiration boundary, and old-client rollback tests are mandatory.

## Decisions and limitations

Existing independently authorized Admin/Leader/assigned Member retains tab-view rights; explicit grant-only viewer never extends an ACL. The historical table was used for both manually issued OBS grants and automatically generated tab grants. Their provenance is indistinguishable from these columns alone; **no blanket deactivation or migration of existing grants**. Review original issuance/audit before rollout; distinguish proven explicit grants from generated entries and obtain Owner approval for any reconciliation. Existing OBS route policy is untouched. The patch prevents future ACL self-renewal; it does not prove all historical rows legitimate.

No new heartbeat timeout value, stale-session reaper or gateway disconnect mechanism is silently introduced. Existing active RTP sessions and previously issued bearer credentials can survive a DB permission change; native gateway revocation, token/session-specific enforcement, explicit disconnect timeout, WAN and rollback compatibility remain separately gated. Current client lease watchdog is not server-side cleanup. SQL is unexecuted in this session (no local PG17 or approved disposable endpoint).
