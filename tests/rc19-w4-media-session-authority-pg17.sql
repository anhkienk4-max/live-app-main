\set ON_ERROR_STOP on
-- Run only inside the existing disposable Delta C PG17 fixture after seeding
-- and before its cleanup. The entire proposal and test state are rolled back.
BEGIN;
DO $$
BEGIN
  IF current_database() NOT IN ('rc19_w4_deltac_verify', 'rc19_deltac_authority_disposable')
     OR coalesce((SELECT shobj_description(oid, 'pg_database') FROM pg_database
       WHERE datname = current_database()), '') <> 'RC19_DELTAC_MEDIA_AUTHORITY_DISPOSABLE_TEST_DATABASE'
     OR current_setting('server_version_num')::int / 10000 <> 17
     OR NOT EXISTS (SELECT 1 FROM public.business_users
       WHERE id = 'u_support_a' AND email = 'supporta@deltac.test'
       AND auth_user_id = '44444444-4444-4444-8444-444444444444'::uuid)
     OR NOT EXISTS (SELECT 1 FROM public.shifts WHERE id = 'shift_a' AND brand_id = 'b_a')
     OR EXISTS (SELECT 1 FROM public.media_publish_sessions WHERE shift_id = 'shift_a' AND status = 'active')
  THEN RAISE EXCEPTION 'DISPOSABLE_DELTAC_FIXTURE_REQUIRED'; END IF;
END $$;

DO $$
BEGIN
  IF has_function_privilege('anon','public.heartbeat_shift_media_publish_session(text,uuid)','EXECUTE')
    OR has_function_privilege('service_role','public.heartbeat_shift_media_publish_session(text,uuid)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.heartbeat_shift_media_publish_session(text,uuid)','EXECUTE')
    OR has_table_privilege('authenticated','public.media_publish_sessions','UPDATE')
    OR has_table_privilege('authenticated','public.media_viewer_grants','UPDATE')
  THEN RAISE EXCEPTION 'HEARTBEAT_ACL_DRIFT'; END IF;
END $$;

-- Create one independently provisioned viewer-only grant and record its bounds.
INSERT INTO public.media_viewer_grants(auth_user_id,shift_id,valid_from,valid_until,active)
VALUES ('77777777-7777-4777-8777-777777777777','shift_a',
 clock_timestamp()-interval '1 minute',clock_timestamp()+interval '2 minutes',true);
CREATE TEMP TABLE media_authority_baseline AS
SELECT * FROM public.media_viewer_grants WHERE shift_id='shift_a';
GRANT SELECT ON media_authority_baseline TO authenticated;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
SELECT set_config('request.jwt.claim.role','authenticated',true);
SELECT set_config('request.jwt.claims','{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated","aud":"authenticated"}',true);
SELECT set_config('test.media_session_id',
 public.start_shift_media_publish_session('shift_a',false)->>'session_id',true);
RESET ROLE;
DO $$
BEGIN
  IF EXISTS ((SELECT * FROM public.media_viewer_grants WHERE shift_id='shift_a'
      EXCEPT SELECT * FROM media_authority_baseline)
      UNION ALL (SELECT * FROM media_authority_baseline EXCEPT
       SELECT * FROM public.media_viewer_grants WHERE shift_id='shift_a'))
  THEN RAISE EXCEPTION 'START_MUTATED_OBS_ACL'; END IF;
END $$;
UPDATE public.media_publish_sessions SET last_heartbeat_at=clock_timestamp()-interval '1 minute'
WHERE id=current_setting('test.media_session_id')::uuid;
SELECT set_config('test.media_old_heartbeat',
 (SELECT last_heartbeat_at::text FROM public.media_publish_sessions
  WHERE id=current_setting('test.media_session_id')::uuid),true);

SET LOCAL ROLE authenticated;
SELECT set_config('test.media_heartbeat_receipt',
 public.heartbeat_shift_media_publish_session('shift_a',current_setting('test.media_session_id')::uuid)::text,true);
RESET ROLE;
DO $$
DECLARE receipt jsonb := current_setting('test.media_heartbeat_receipt')::jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.media_publish_sessions
    WHERE id=current_setting('test.media_session_id')::uuid
      AND status='active' AND publisher_business_user_id='u_support_a'
      AND last_heartbeat_at>current_setting('test.media_old_heartbeat')::timestamptz
      AND last_heartbeat_at=(receipt->>'last_heartbeat_at')::timestamptz
      AND id::text=receipt->>'id')
  THEN RAISE EXCEPTION 'HEARTBEAT_PERSISTED_RECEIPT_MISMATCH'; END IF;
END $$;

-- A viewer-only subject may view, but cannot renew the publisher or extend ACL.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','77777777-7777-4777-8777-777777777777',true);
SELECT set_config('request.jwt.claims','{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated","aud":"authenticated"}',true);
DO $$
DECLARE receipt jsonb;
BEGIN
  BEGIN
    PERFORM public.heartbeat_shift_media_publish_session('shift_a',current_setting('test.media_session_id')::uuid);
    RAISE EXCEPTION 'VIEWER_RENEWED_PUBLISHER';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  receipt := public.authorize_shift_media_viewer('shift_a');
  IF receipt->>'session_id' IS DISTINCT FROM current_setting('test.media_session_id')
     OR (receipt->>'valid_until')::timestamptz >
       (SELECT valid_until FROM media_authority_baseline WHERE auth_user_id=auth.uid())
  THEN RAISE EXCEPTION 'VIEWER_RECEIPT_SCOPE_OR_EXPIRY_MISMATCH'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF EXISTS ((SELECT * FROM public.media_viewer_grants WHERE shift_id='shift_a'
      EXCEPT SELECT * FROM media_authority_baseline)
      UNION ALL (SELECT * FROM media_authority_baseline EXCEPT
       SELECT * FROM public.media_viewer_grants WHERE shift_id='shift_a'))
  THEN RAISE EXCEPTION 'VIEW_MUTATED_OBS_ACL'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.media_publish_sessions
    WHERE id=current_setting('test.media_session_id')::uuid
    AND last_heartbeat_at=(current_setting('test.media_heartbeat_receipt')::jsonb->>'last_heartbeat_at')::timestamptz)
  THEN RAISE EXCEPTION 'DENIED_HEARTBEAT_MUTATED_SESSION'; END IF;
END $$;

UPDATE public.media_viewer_grants SET active=false
WHERE auth_user_id='77777777-7777-4777-8777-777777777777' AND shift_id='shift_a';
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  BEGIN
    PERFORM public.authorize_shift_media_viewer('shift_a');
    RAISE EXCEPTION 'REVOKED_VIEWER_RENEWED';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

-- Assigned publisher loses business authority but still owns its old session.
UPDATE public.business_users SET account_status='rejected'
WHERE id='u_support_a';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','44444444-4444-4444-8444-444444444444',true);
SELECT set_config('request.jwt.claims','{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated","aud":"authenticated"}',true);
DO $$
BEGIN
  BEGIN
    PERFORM public.heartbeat_shift_media_publish_session('shift_a',current_setting('test.media_session_id')::uuid);
    RAISE EXCEPTION 'REVOKED_PUBLISHER_RENEWED';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.media_publish_sessions
    WHERE id=current_setting('test.media_session_id')::uuid
    AND last_heartbeat_at=(current_setting('test.media_heartbeat_receipt')::jsonb->>'last_heartbeat_at')::timestamptz)
  THEN RAISE EXCEPTION 'REVOKED_HEARTBEAT_MUTATED_SESSION'; END IF;
  IF EXISTS (SELECT 1 FROM public.media_viewer_grants
    WHERE auth_user_id='77777777-7777-4777-8777-777777777777'
      AND shift_id='shift_a' AND active)
  THEN RAISE EXCEPTION 'REVOKED_ACL_RESURRECTED'; END IF;
END $$;
ROLLBACK;
\echo SCOPED_DB_AUTHORITY_PASS
