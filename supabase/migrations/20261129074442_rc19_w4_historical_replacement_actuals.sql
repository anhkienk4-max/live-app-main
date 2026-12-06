BEGIN;

-- Historical work for a replaced registration is an Admin-only exception.
-- The replacement receipt stays private; callers receive only a boolean after
-- the exact registration, segment, role, staff and handover interval validate.
CREATE FUNCTION public.rc19_d1_historical_actual_registration_valid(
  p_shift_id text,
  p_assignment_id text,
  p_staff_id text,
  p_operational_role text,
  p_actual_start_at timestamptz,
  p_actual_end_at timestamptz
) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor text;
BEGIN
  v_actor := private.require_shift_actor(true);
  IF v_actor IS NULL OR NOT private.current_business_user_is_active()
    OR private.current_system_permission() IS DISTINCT FROM 'admin'
    OR NOT public.rbac01_effective_permission('shifts.assign_staff') THEN
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='ACTOR_NOT_AUTHORIZED';
  END IF;

  IF p_shift_id IS NULL OR p_assignment_id IS NULL OR p_staff_id IS NULL
    OR p_operational_role NOT IN ('host','support','technical')
    OR p_actual_start_at IS NULL OR p_actual_end_at IS NULL
    OR p_actual_end_at <= p_actual_start_at
    OR NOT private.can_read_shift(p_shift_id) THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.shifts shift
    JOIN public.shift_registrations old_registration
      ON old_registration.id=p_assignment_id
      AND old_registration.shift_id=shift.id
      AND old_registration.user_id=p_staff_id
      AND old_registration.operational_role=p_operational_role
      AND old_registration.status='removed'
    JOIN public.shift_staffing_segments segment
      ON segment.id=old_registration.staffing_segment_id
      AND segment.shift_id=shift.id
    JOIN public.rc19_shift_assignment_replacements outgoing
      ON outgoing.old_registration_id=old_registration.id
      AND outgoing.shift_id=shift.id
      AND outgoing.staffing_segment_id=segment.id
      AND outgoing.old_user_id=old_registration.user_id
      AND outgoing.operational_role=old_registration.operational_role
    WHERE shift.id=p_shift_id
      AND shift.status='completed'
      AND shift.deleted_at IS NULL
      AND shift.archived_at IS NULL
      AND segment.start_at <= p_actual_start_at
      AND p_actual_end_at <= segment.end_at
      AND p_actual_end_at <= outgoing.effective_at
      AND NOT EXISTS (
        SELECT 1 FROM public.rc19_shift_assignment_replacements incoming
        WHERE incoming.new_registration_id=old_registration.id
          AND p_actual_start_at < incoming.effective_at
      )
  );
END;
$function$;

ALTER FUNCTION public.rc19_d1_historical_actual_registration_valid(text,text,text,text,timestamptz,timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.rc19_d1_historical_actual_registration_valid(text,text,text,text,timestamptz,timestamptz)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rc19_d1_historical_actual_registration_valid(text,text,text,text,timestamptz,timestamptz)
  TO authenticated;

-- The API performs a helpful overlap check before insert. This trigger makes
-- that check race-safe for a removed assignment without exposing receipts or
-- changing overlap policy for active registrations.
CREATE FUNCTION private.rc19_historical_actual_overlap_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF NEW.assignment_id IS NOT NULL AND NEW.event_kind='worked' AND EXISTS (
    SELECT 1 FROM public.shift_registrations registration
    WHERE registration.id=NEW.assignment_id AND registration.shift_id=NEW.shift_id
      AND registration.user_id=NEW.staff_id AND registration.operational_role=NEW.operational_role
      AND registration.status='removed'
  ) THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(NEW.assignment_id, 74103));
    IF EXISTS (
      SELECT 1 FROM public.workforce_actual_segments actual
      WHERE actual.assignment_id=NEW.assignment_id
        AND actual.staff_id=NEW.staff_id
        AND actual.event_kind='worked'
        AND actual.actual_start_at < NEW.actual_end_at
        AND actual.actual_end_at > NEW.actual_start_at
        AND actual.id IS DISTINCT FROM NEW.id
    ) THEN
      RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='WORKFORCE_HISTORICAL_ACTUAL_OVERLAP';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
ALTER FUNCTION private.rc19_historical_actual_overlap_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.rc19_historical_actual_overlap_guard() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER rc19_historical_actual_overlap_guard
  BEFORE INSERT OR UPDATE ON public.workforce_actual_segments
  FOR EACH ROW EXECUTE FUNCTION private.rc19_historical_actual_overlap_guard();

COMMIT;
