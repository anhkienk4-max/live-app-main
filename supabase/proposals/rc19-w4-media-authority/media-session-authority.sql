-- RC19 W4 #189 — REVIEW ONLY, NOT A CANONICAL MIGRATION.
-- Based on 20261124150000_rc19_w4_deltac_live_monitoring_sharing.sql.
-- Do not execute against Production or shared staging. Integration owner must
-- review historical ACL provenance and register a new forward migration.
-- No data backfill, deletion, new table grants, or change to OBS route policy.
-- No claim that existing RTP peers are kicked by a DB/JWT change.

CREATE OR REPLACE FUNCTION public.start_shift_media_publish_session(
  p_shift_id text,
  p_force_handover boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid uuid := auth.uid();
  v_actor_id text := private.require_shift_actor(false);
  v_shift public.shifts;
  v_existing public.media_publish_sessions;
  v_created public.media_publish_sessions;
  v_media_path text;
BEGIN
  IF v_auth_uid IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'AUTHENTICATION_REQUIRED';
  END IF;

  SELECT *
  INTO v_shift
  FROM public.shifts
  WHERE id = p_shift_id
    AND deleted_at IS NULL
    AND archived_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SHIFT_NOT_FOUND';
  END IF;

  IF NOT coalesce(private.can_manage_shift_live_session(p_shift_id), false) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OPERATION_NOT_ALLOWED';
  END IF;

  SELECT *
  INTO v_existing
  FROM public.media_publish_sessions
  WHERE shift_id = p_shift_id
    AND status = 'active'
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.publisher_auth_user_id <> v_auth_uid THEN
      IF NOT coalesce(p_force_handover, false) THEN
        RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'DUPLICATE_ACTIVE_PUBLISHER';
      END IF;
      IF private.current_system_permission() = 'member' THEN
        RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'HANDOVER_REQUIRES_MANAGER';
      END IF;
    END IF;

    UPDATE public.media_publish_sessions
    SET status = 'superseded',
        ended_at = statement_timestamp(),
        ended_by_auth_user_id = v_auth_uid
    WHERE id = v_existing.id;
  END IF;

  v_media_path := private.resolve_shift_live_media_path(p_shift_id);

  INSERT INTO public.media_publish_sessions (
    shift_id,
    media_path,
    publisher_auth_user_id,
    publisher_business_user_id,
    status
  ) VALUES (
    p_shift_id,
    v_media_path,
    v_auth_uid,
    v_actor_id,
    'active'
  )
  RETURNING * INTO v_created;

  -- Tab publishing does not create or renew operator-provisioned OBS viewer ACLs.

  RETURN jsonb_build_object(
    'session_id', v_created.id,
    'shift_id', v_created.shift_id,
    'media_path', v_created.media_path,
    'publisher_auth_user_id', v_created.publisher_auth_user_id,
    'publisher_business_user_id', v_created.publisher_business_user_id,
    'started_at', v_created.started_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_shift_media_publish_session(text, boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.start_shift_media_publish_session(text, boolean) TO authenticated;


-- New exact-session write RPC. Keep the existing SELECT-only table ACL.
CREATE OR REPLACE FUNCTION public.heartbeat_shift_media_publish_session(
  p_shift_id text,
  p_session_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid uuid := auth.uid();
  v_actor_id text;
  v_session public.media_publish_sessions;
BEGIN
  IF v_auth_uid IS NULL OR NOT private.current_business_user_is_active() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'AUTHENTICATION_REQUIRED';
  END IF;
  v_actor_id := private.require_shift_actor(false);

  -- Match the lock order of start_shift_media_publish_session and the
  -- shift termination trigger: shift first, then its active session.
  PERFORM 1 FROM public.shifts
  WHERE id = p_shift_id AND deleted_at IS NULL AND archived_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'MEDIA_SESSION_NOT_ACTIVE';
  END IF;

  SELECT * INTO v_session FROM public.media_publish_sessions
  WHERE id = p_session_id AND shift_id = p_shift_id AND status = 'active'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'MEDIA_SESSION_NOT_ACTIVE';
  END IF;
  IF v_session.publisher_auth_user_id IS DISTINCT FROM v_auth_uid
     OR v_session.publisher_business_user_id IS DISTINCT FROM v_actor_id
     OR NOT coalesce(private.can_manage_shift_live_session(p_shift_id), false) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'MEDIA_PERMISSION_DENIED';
  END IF;
  IF v_session.media_path IS DISTINCT FROM private.resolve_shift_live_media_path(p_shift_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'MEDIA_SESSION_NOT_ACTIVE';
  END IF;

  UPDATE public.media_publish_sessions
  SET last_heartbeat_at = greatest(last_heartbeat_at, clock_timestamp())
  WHERE id = v_session.id
  RETURNING * INTO v_session;

  RETURN jsonb_build_object(
    'id', v_session.id,
    'shift_id', v_session.shift_id,
    'media_path', v_session.media_path,
    'publisher_auth_user_id', v_session.publisher_auth_user_id,
    'publisher_business_user_id', v_session.publisher_business_user_id,
    'status', v_session.status,
    'last_heartbeat_at', v_session.last_heartbeat_at
  );
END;
$$;
REVOKE ALL ON FUNCTION public.heartbeat_shift_media_publish_session(text, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.heartbeat_shift_media_publish_session(text, uuid) TO authenticated;

-- Preserve independent assignment/Brand authority. Explicit grants are
-- read-only here; their original validity is never extended by viewing.
CREATE OR REPLACE FUNCTION public.authorize_shift_media_viewer(p_shift_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_auth_uid uuid := auth.uid();
  v_shift public.shifts;
  v_session public.media_publish_sessions;
  v_grant public.media_viewer_grants;
  v_now timestamptz := clock_timestamp();
  v_valid_until timestamptz;
  v_independent_authority boolean;
BEGIN
  IF v_auth_uid IS NULL OR private.current_business_user_id() IS NULL
     OR NOT private.current_business_user_is_active() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'AUTHENTICATION_REQUIRED';
  END IF;

  SELECT * INTO v_shift FROM public.shifts
  WHERE id = p_shift_id AND deleted_at IS NULL AND archived_at IS NULL
    AND status IN ('scheduled', 'preparing', 'live', 'paused')
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'MEDIA_PERMISSION_DENIED';
  END IF;

  v_independent_authority := coalesce(private.can_manage_shift_live_session(p_shift_id), false)
    OR (private.current_system_permission() = 'leader'
      AND coalesce(private.rc19_has_any_leader_brand_scope(v_shift.brand_id,
        ARRAY['shifts.read', 'shifts.manage']::text[]), false));

  IF NOT coalesce(v_independent_authority, false) THEN
    -- Existing explicit grants only; never INSERT, UPDATE or revive them.
    SELECT * INTO v_grant FROM public.media_viewer_grants
    WHERE auth_user_id = v_auth_uid AND shift_id = p_shift_id
      AND active = true
    FOR SHARE;
    IF NOT FOUND OR clock_timestamp() < v_grant.valid_from
      OR clock_timestamp() >= v_grant.valid_until THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'MEDIA_PERMISSION_DENIED';
    END IF;
  END IF;

  SELECT * INTO v_session FROM public.media_publish_sessions
  WHERE shift_id = p_shift_id AND status = 'active'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'MEDIA_SESSION_NOT_ACTIVE';
  END IF;
  IF v_session.media_path IS DISTINCT FROM private.resolve_shift_live_media_path(p_shift_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'MEDIA_SESSION_NOT_ACTIVE';
  END IF;

  v_now := clock_timestamp();
  v_valid_until := v_now + interval '15 minutes';
  IF NOT coalesce(v_independent_authority, false) THEN
    v_valid_until := least(v_valid_until, v_grant.valid_until);
    IF v_valid_until <= v_now THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'MEDIA_PERMISSION_DENIED';
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'session_id', v_session.id,
    'shift_id', v_session.shift_id,
    'media_path', v_session.media_path,
    'publisher_auth_user_id', v_session.publisher_auth_user_id,
    'publisher_business_user_id', v_session.publisher_business_user_id,
    'valid_until', v_valid_until
  );
END;
$$;
REVOKE ALL ON FUNCTION public.authorize_shift_media_viewer(text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.authorize_shift_media_viewer(text) TO authenticated;
