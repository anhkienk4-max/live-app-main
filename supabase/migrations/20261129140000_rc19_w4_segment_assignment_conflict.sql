BEGIN;

-- A segmented manual assignment must use its own time interval for repeat
-- assignments in the same parent, rather than the legacy parent-wide duplicate check.
CREATE OR REPLACE FUNCTION private.rc19_assert_manual_segment_conflict(
  p_user_id text, p_shift public.shifts, p_role text, p_segment_id text
) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target_segment public.shift_staffing_segments;
BEGIN
  SELECT * INTO target_segment FROM public.shift_staffing_segments
    WHERE id = p_segment_id AND shift_id = p_shift.id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'STAFFING_SEGMENT_SHIFT_MISMATCH';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.shift_registrations r
    WHERE r.shift_id = p_shift.id AND r.user_id = p_user_id
      AND r.operational_role = p_role AND r.status IN ('pending','approved','manually_assigned')
      AND (r.staffing_segment_id IS NULL OR r.staffing_segment_id = p_segment_id)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'ALREADY_REGISTERED';
  END IF;
  IF NOT p_shift.allow_multi_role AND EXISTS (
    SELECT 1 FROM public.shift_registrations r
    WHERE r.shift_id = p_shift.id AND r.user_id = p_user_id
      AND r.operational_role <> p_role AND r.status IN ('pending','approved','manually_assigned')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'MULTI_ROLE_NOT_ALLOWED';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.shift_registrations r
    LEFT JOIN public.shift_staffing_segments s ON s.id = r.staffing_segment_id AND s.shift_id = r.shift_id
    WHERE r.shift_id = p_shift.id AND r.user_id = p_user_id AND r.operational_role = p_role
      AND r.status IN ('pending','approved','manually_assigned')
      AND coalesce(s.start_at,p_shift.start_at) < target_segment.end_at
      AND coalesce(s.end_at,p_shift.end_at) > target_segment.start_at
  ) OR EXISTS (
    -- Preserve the existing conservative cross-parent conflict rule.
    SELECT 1 FROM public.shift_registrations r JOIN public.shifts other ON other.id = r.shift_id
    WHERE r.user_id = p_user_id AND r.shift_id <> p_shift.id
      AND r.status IN ('pending','approved','manually_assigned')
      AND other.deleted_at IS NULL AND other.archived_at IS NULL AND other.status <> 'cancelled'
      AND other.start_at < p_shift.end_at AND other.end_at > p_shift.start_at
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SHIFT_CONFLICT';
  END IF;
END;
$$;
ALTER FUNCTION private.rc19_assert_manual_segment_conflict(text,public.shifts,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.rc19_assert_manual_segment_conflict(text,public.shifts,text,text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.insert_manual_shift_assignment_to_segment(
  p_shift_id text, p_user_id text, p_role text, p_actor_id text, p_notes text, p_staffing_segment_id text
) RETURNS public.shift_registrations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target_shift public.shifts;
  created_registration public.shift_registrations;
BEGIN
  SELECT * INTO target_shift FROM public.shifts
    WHERE id = p_shift_id AND deleted_at IS NULL AND archived_at IS NULL FOR UPDATE;
  IF target_shift.id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SHIFT_NOT_FOUND';
  END IF;
  IF target_shift.status <> 'scheduled' OR target_shift.registration_locked THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SHIFT_NOT_OPEN';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id, 91731));
  PERFORM private.assert_shift_role_eligibility(p_user_id, p_role);
  PERFORM private.rc19_assert_manual_segment_conflict(p_user_id, target_shift, p_role, p_staffing_segment_id);
  INSERT INTO public.shift_registrations (
    shift_id, user_id, operational_role, status, source,
    reviewed_by, reviewed_at, review_notes, staffing_segment_id
  ) VALUES (
    p_shift_id, p_user_id, p_role, 'manually_assigned', 'manual_assignment',
    p_actor_id, statement_timestamp(), p_notes, p_staffing_segment_id
  ) RETURNING * INTO created_registration;
  PERFORM private.refresh_shift_registration_lock(p_shift_id, false);
  RETURN created_registration;
END;
$$;
ALTER FUNCTION private.insert_manual_shift_assignment_to_segment(text,text,text,text,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.insert_manual_shift_assignment_to_segment(text,text,text,text,text,text) FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
