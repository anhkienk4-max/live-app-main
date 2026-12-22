DO $guard$
BEGIN
  IF to_regprocedure('public.update_shift(text,jsonb,boolean,integer)') IS NULL
    OR to_regprocedure('private.c511_replace_shift_segments(text,jsonb)') IS NULL
    OR to_regprocedure('private.assert_shift_staffing_consistent(public.shifts)') IS NULL
    OR to_regprocedure('private.current_business_user_id()') IS NULL
    OR to_regprocedure('private.audit_sanitize_row(jsonb)') IS NULL
    OR to_regprocedure('private.audit_action_for_change(text,text,jsonb,jsonb)') IS NULL
    OR to_regclass('public.shift_staffing_segments') IS NULL
    OR to_regclass('public.audit_logs') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'SHIFT_SEGMENT_UPDATE_BASELINE_REQUIRED';
  END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.update_shift_with_staffing_segments(
  p_shift_id text,
  p_patch jsonb,
  p_segments jsonb,
  p_confirm_impact boolean,
  p_expected_version integer
)
RETURNS public.shifts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  updated_shift public.shifts%ROWTYPE;
BEGIN
  IF p_segments IS NULL OR jsonb_typeof(p_segments) <> 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STAFFING_SEGMENTS_INVALID';
  END IF;

  -- Both calls run inside this RPC transaction. Any segment validation,
  -- registration, capacity, or conflict failure rolls back the parent update.
  updated_shift := public.update_shift(
    p_shift_id,
    p_patch,
    coalesce(p_confirm_impact, false),
    p_expected_version
  );
  PERFORM private.c511_replace_shift_segments(p_shift_id, p_segments);

  SELECT * INTO updated_shift
  FROM public.shifts
  WHERE id = p_shift_id;
  IF updated_shift.id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SHIFT_NOT_FOUND';
  END IF;
  PERFORM private.assert_shift_staffing_consistent(updated_shift);
  RETURN updated_shift;
END;
$function$;

CREATE OR REPLACE FUNCTION private.capture_shift_staffing_segment_audit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  before_row jsonb;
  after_row jsonb;
  actor_business_id text;
  actor_auth_id uuid;
  actor_display_name text;
  actor_permission text;
  segment_id text;
  shift_id_value text;
  segment_index_value integer;
  shift_title text;
BEGIN
  before_row := private.audit_sanitize_row(
    CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE NULL END
  );
  after_row := private.audit_sanitize_row(
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) ELSE NULL END
  );
  segment_id := coalesce(after_row->>'id', before_row->>'id');
  shift_id_value := coalesce(after_row->>'shift_id', before_row->>'shift_id');
  segment_index_value := coalesce((after_row->>'segment_index')::integer, (before_row->>'segment_index')::integer);
  actor_auth_id := auth.uid();
  actor_business_id := private.current_business_user_id();

  SELECT business_user.full_name, business_user.system_permission
    INTO actor_display_name, actor_permission
  FROM public.business_users AS business_user
  WHERE business_user.id = actor_business_id;
  SELECT shift.title INTO shift_title
  FROM public.shifts AS shift
  WHERE shift.id = shift_id_value;

  INSERT INTO public.audit_logs (
    actor_auth_user_id, actor_business_user_id, actor_name, actor_role,
    module, action, entity_type, entity_id, entity_name,
    before_data, after_data, changed_fields, source, correlation_id,
    metadata, entity_exists
  ) VALUES (
    actor_auth_id, actor_business_id, actor_display_name, actor_permission,
    'calendar', private.audit_action_for_change('shift_staffing_segments', TG_OP, before_row, after_row),
    'shift staffing segment', segment_id,
    coalesce(shift_title, shift_id_value) || ' / K' || segment_index_value::text,
    before_row, after_row,
    ARRAY(SELECT key FROM (
      SELECT key FROM jsonb_object_keys(coalesce(before_row, '{}'::jsonb)) AS before_keys(key)
      UNION
      SELECT key FROM jsonb_object_keys(coalesce(after_row, '{}'::jsonb)) AS after_keys(key)
    ) AS keys WHERE before_row->key IS DISTINCT FROM after_row->key ORDER BY key),
    'manual',
    coalesce(nullif(current_setting('request.header.x-request-id', true), ''), gen_random_uuid()::text),
    jsonb_build_object('table', 'shift_staffing_segments', 'shift_id', shift_id_value, 'segment_index', segment_index_value),
    TG_OP <> 'DELETE'
  );

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.update_shift_with_staffing_segments(text, jsonb, jsonb, boolean, integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_shift_with_staffing_segments(text, jsonb, jsonb, boolean, integer)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.update_shift_with_staffing_segments(text, jsonb, jsonb, boolean, integer)
  TO authenticated;

ALTER FUNCTION private.capture_shift_staffing_segment_audit() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.capture_shift_staffing_segment_audit() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER audit_shift_staffing_segments_change
  AFTER INSERT OR UPDATE OR DELETE ON public.shift_staffing_segments
  FOR EACH ROW EXECUTE FUNCTION private.capture_shift_staffing_segment_audit();
