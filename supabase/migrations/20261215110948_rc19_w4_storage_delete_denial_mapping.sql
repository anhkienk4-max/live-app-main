-- Map only the report-storage business denials to the boolean contract required by
-- storage.objects RLS. Public RPCs continue to surface their typed business errors.
CREATE OR REPLACE FUNCTION private.rc19_w4_can_delete_report_storage_object(
  p_name text,
  p_kind text,
  p_owner_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  parts text[];
  v_report_id text;
  image_id text;
  reference_count bigint;
  actor_role text := private.current_system_permission();
  denial_sqlstate text;
  denial_message text;
BEGIN
  IF p_kind = 'report' THEN
    IF NOT private.rc19_w4_storage_path_is_safe(p_name, 'reports', 3, 4) THEN RETURN false; END IF;
  ELSIF p_kind = 'live' THEN
    IF NOT private.rc19_w4_storage_path_is_safe(p_name, 'live', 3, 3) THEN RETURN false; END IF;
  ELSE
    RETURN false;
  END IF;
  parts := pg_catalog.string_to_array(p_name, '/');
  v_report_id := parts[2];

  IF p_kind = 'report' THEN
    SELECT pg_catalog.count(*) INTO reference_count
    FROM (
      SELECT image.id FROM public.report_images AS image
      WHERE image.report_id = v_report_id
        AND (image.storage_path = p_name OR image.image_url = p_name)
      UNION ALL
      SELECT image.id FROM public.live_report_images AS image
      WHERE image.file_url = p_name
    ) AS object_references;
    IF reference_count <> 1 THEN RETURN false; END IF;
    SELECT image.id INTO image_id
    FROM public.report_images AS image
    WHERE image.report_id = v_report_id
      AND (image.storage_path = p_name OR image.image_url = p_name);
  ELSE
    SELECT pg_catalog.count(*) INTO reference_count
    FROM (
      SELECT image.id FROM public.live_report_images AS image
      WHERE image.report_id = v_report_id AND image.file_url = p_name
      UNION ALL
      SELECT image.id FROM public.report_images AS image
      WHERE image.storage_path = p_name OR image.image_url = p_name
    ) AS object_references;
    IF reference_count <> 1 THEN RETURN false; END IF;
    SELECT image.id INTO image_id
    FROM public.live_report_images AS image
    WHERE image.report_id = v_report_id AND image.file_url = p_name;
  END IF;

  IF image_id IS NULL THEN RETURN false; END IF;
  BEGIN
    IF NOT private.rc19_w4_report_image_delete_allowed(image_id, p_kind, true) THEN
      RETURN false;
    END IF;
  EXCEPTION
    WHEN SQLSTATE 'P0001' OR SQLSTATE '42501' THEN
      GET STACKED DIAGNOSTICS
        denial_sqlstate = RETURNED_SQLSTATE,
        denial_message = MESSAGE_TEXT;

      IF (denial_sqlstate = 'P0001' AND denial_message IN (
            'REPORT_CONFIRMED',
            'REPORT_NOT_FOUND',
            'REPORT_IMAGE_OBJECT_SHARED'
          ))
         OR (denial_sqlstate = '42501' AND denial_message IN (
            'AUTHENTICATION_REQUIRED',
            'REPORT_SCOPE_DENIED',
            'OPERATION_NOT_ALLOWED'
          )) THEN
        RETURN false;
      END IF;
      RAISE;
  END;

  IF actor_role = 'member' THEN
    RETURN p_owner_id IS NOT DISTINCT FROM (SELECT auth.uid()::text);
  END IF;
  RETURN actor_role IN ('admin', 'leader') AND private.current_business_user_is_active();
END;
$function$;
