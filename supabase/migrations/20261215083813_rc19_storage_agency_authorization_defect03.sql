-- RC19 DEFECT-03: enforce authenticated, Agency/Brand/shift-scoped Storage access.
-- This migration deliberately does not update storage.buckets or storage.objects.
-- live-dashboard-images must be made private through the supported Storage API
-- before applying this migration; a public bucket bypasses SELECT RLS.

DO $preflight$
DECLARE
  policy_row record;
  policy_predicate text;
BEGIN
  IF to_regclass('storage.buckets') IS NULL
     OR to_regclass('storage.objects') IS NULL
     OR to_regclass('public.shifts') IS NULL
     OR to_regclass('public.dashboard_updates') IS NULL
     OR to_regclass('public.reports') IS NULL
     OR to_regclass('public.report_images') IS NULL
     OR to_regclass('public.live_report_images') IS NULL THEN
    RAISE EXCEPTION 'RC19_STORAGE_DEFECT03_REQUIRED_SCHEMA_MISSING';
  END IF;

  IF to_regprocedure('auth.uid()') IS NULL
     OR to_regprocedure('private.current_business_user_id()') IS NULL
     OR to_regprocedure('private.current_system_permission()') IS NULL
     OR to_regprocedure('private.current_business_user_is_active()') IS NULL
     OR to_regprocedure('private.can_read_shift(text)') IS NULL
     OR to_regprocedure('private.can_read_report(text)') IS NULL
     OR to_regprocedure('private.rc19_can_mutate_report(text)') IS NULL
     OR to_regprocedure('private.rc19_has_leader_brand_scope(text,text)') IS NULL
     OR to_regprocedure('private.rc19_has_active_agency_membership(text,uuid,timestamp with time zone)') IS NULL
     OR to_regprocedure('public.delete_dashboard_update(text,text)') IS NULL
     OR to_regprocedure('public.authorize_report_image_delete(text)') IS NULL
     OR to_regprocedure('public.authorize_live_report_image_delete(text)') IS NULL
     OR to_regprocedure('public.remove_report_image(text)') IS NULL
     OR to_regprocedure('public.remove_live_report_image(text)') IS NULL THEN
    RAISE EXCEPTION 'RC19_STORAGE_DEFECT03_CANONICAL_CONTRACT_MISSING';
  END IF;

  IF (SELECT bucket.public FROM storage.buckets AS bucket WHERE bucket.id = 'live-dashboard-images') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'RC19_STORAGE_LIVE_DASHBOARD_BUCKET_MUST_BE_PRIVATE_VIA_STORAGE_API';
  END IF;
  IF (SELECT bucket.public FROM storage.buckets AS bucket WHERE bucket.id = 'report-images') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'RC19_STORAGE_REPORT_BUCKET_MUST_BE_PRIVATE';
  END IF;

  -- Fail closed if an unreviewed permissive object policy could OR-bypass the
  -- named bucket policies. Existing unrelated bucket policies must be explicitly
  -- bucket-scoped. Unknown policies for either protected bucket are not removed.
  FOR policy_row IN
    SELECT policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
  LOOP
    policy_predicate := pg_catalog.lower(
      coalesce(policy_row.qual, '') || ' ' || coalesce(policy_row.with_check, '')
    );
    IF (policy_predicate LIKE '%live-dashboard-images%'
        OR policy_predicate LIKE '%report-images%')
       AND policy_row.policyname NOT IN (
         'live dashboard image upload', 'live dashboard image public read',
         'live dashboard image scoped read', 'live dashboard image delete',
         'live dashboard image insert', 'live dashboard image update',
         'live-dashboard-images-read', 'live-dashboard-images-insert',
         'live-dashboard-images-update', 'live-dashboard-images-delete',
         'report-images-read', 'report-images-authenticated-read',
         'report-images-upload', 'report-images-delete', 'report-images-update',
         'rc19 live dashboard image scoped read', 'rc19 live dashboard image insert',
         'rc19 live dashboard image delete', 'rc19 report images authenticated read',
         'rc19 report images insert', 'rc19 report images delete'
       ) THEN
      RAISE EXCEPTION 'RC19_STORAGE_DEFECT03_UNKNOWN_TARGET_POLICY: %', policy_row.policyname;
    END IF;
    IF policy_predicate !~* ('bucket_id[[:space:]]*=[[:space:]]*' || pg_catalog.chr(39)) THEN
      RAISE EXCEPTION 'RC19_STORAGE_DEFECT03_UNSCOPED_OBJECT_POLICY: %', policy_row.policyname;
    END IF;
  END LOOP;
END;
$preflight$;

CREATE OR REPLACE FUNCTION private.rc19_w4_storage_path_is_safe(
  p_name text,
  p_root text,
  p_min_segments integer,
  p_max_segments integer
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $function$
DECLARE
  parts text[];
BEGIN
  IF p_name IS NULL OR p_root NOT IN ('dashboard', 'reports', 'live')
     OR p_min_segments < 2 OR p_max_segments < p_min_segments
     OR pg_catalog.length(p_name) > 1024
     OR p_name ~ '[[:cntrl:]]'
     OR pg_catalog.strpos(p_name, pg_catalog.chr(92)) > 0
     OR p_name ~* '%(2f|5c|2e)' THEN
    RETURN false;
  END IF;
  parts := pg_catalog.string_to_array(p_name, '/');
  IF pg_catalog.array_length(parts, 1) NOT BETWEEN p_min_segments AND p_max_segments
     OR parts[1] IS DISTINCT FROM p_root THEN
    RETURN false;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(parts) AS segment
    WHERE segment IS NULL OR segment = '' OR segment IN ('.', '..')
  ) THEN
    RETURN false;
  END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION private.rc19_w4_dashboard_actor_can_access_shift(
  p_shift_id text,
  p_created_by text,
  p_operation text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  actor_id text := private.current_business_user_id();
  actor_role text := private.current_system_permission();
  target_shift record;
BEGIN
  IF actor_id IS NULL OR NOT private.current_business_user_is_active()
     OR p_operation NOT IN ('read', 'insert', 'delete') THEN
    RETURN false;
  END IF;

  SELECT shift.brand_id, shift.authoritative_agency_id, shift.deleted_at, shift.archived_at
    INTO target_shift
  FROM public.shifts AS shift
  WHERE shift.id = p_shift_id;
  IF NOT FOUND THEN RETURN false; END IF;

  IF actor_role = 'admin' THEN
    RETURN target_shift.deleted_at IS NULL AND target_shift.archived_at IS NULL;
  END IF;
  IF target_shift.deleted_at IS NOT NULL OR target_shift.archived_at IS NOT NULL THEN
    RETURN false;
  END IF;

  IF actor_role = 'leader' THEN
    IF NOT private.rc19_has_active_agency_membership(
      actor_id, target_shift.authoritative_agency_id, statement_timestamp()
    ) THEN
      RETURN false;
    END IF;
    IF p_operation = 'read' THEN
      RETURN private.can_read_shift(p_shift_id);
    END IF;
    RETURN private.rc19_has_leader_brand_scope(target_shift.brand_id, 'shifts.manage');
  END IF;

  IF actor_role = 'member' THEN
    IF NOT private.rc19_has_active_agency_membership(
      actor_id, target_shift.authoritative_agency_id, statement_timestamp()
    ) OR NOT private.can_read_shift(p_shift_id) THEN
      RETURN false;
    END IF;
    RETURN p_operation <> 'delete' OR p_created_by IS NOT DISTINCT FROM actor_id;
  END IF;

  RETURN false;
END;
$function$;

CREATE OR REPLACE FUNCTION private.rc19_w4_can_read_live_dashboard_image(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT private.rc19_w4_storage_path_is_safe(p_name, 'dashboard', 3, 3)
    AND EXISTS (
      SELECT 1
      FROM public.dashboard_updates AS update_row
      WHERE update_row.screenshot_storage_path = p_name
        AND update_row.deleted_at IS NULL
        AND private.rc19_w4_dashboard_actor_can_access_shift(
          update_row.shift_id, update_row.created_by, 'read'
        )
    );
$function$;

CREATE OR REPLACE FUNCTION private.rc19_w4_can_insert_live_dashboard_image(p_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  shift_id text;
BEGIN
  IF NOT private.rc19_w4_storage_path_is_safe(p_name, 'dashboard', 3, 3) THEN
    RETURN false;
  END IF;
  shift_id := pg_catalog.split_part(p_name, '/', 2);
  RETURN EXISTS (
    SELECT 1 FROM public.shifts AS shift
    WHERE shift.id = shift_id
      AND shift.status IN ('preparing', 'live', 'paused')
      AND shift.deleted_at IS NULL
      AND shift.archived_at IS NULL
      AND private.rc19_w4_dashboard_actor_can_access_shift(shift.id, NULL, 'insert')
  );
END;
$function$;

CREATE OR REPLACE FUNCTION private.rc19_w4_can_delete_live_dashboard_image(
  p_name text,
  p_owner_id text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  actor_id text := private.current_business_user_id();
  actor_role text := private.current_system_permission();
  reference_count bigint;
  target_row public.dashboard_updates;
BEGIN
  IF NOT private.rc19_w4_storage_path_is_safe(p_name, 'dashboard', 3, 3)
     OR actor_id IS NULL OR NOT private.current_business_user_is_active() THEN
    RETURN false;
  END IF;

  SELECT pg_catalog.count(*) INTO reference_count
  FROM public.dashboard_updates AS update_row
  WHERE update_row.screenshot_storage_path = p_name;
  IF reference_count <> 1 THEN RETURN false; END IF;

  SELECT * INTO target_row
  FROM public.dashboard_updates AS update_row
  WHERE update_row.screenshot_storage_path = p_name
    AND update_row.deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND OR NOT private.rc19_w4_dashboard_actor_can_access_shift(
    target_row.shift_id, target_row.created_by, 'delete'
  ) THEN
    RETURN false;
  END IF;

  IF actor_role = 'member' THEN
    RETURN p_owner_id IS NOT DISTINCT FROM (SELECT auth.uid()::text)
      AND target_row.created_by IS NOT DISTINCT FROM actor_id;
  END IF;
  RETURN actor_role IN ('admin', 'leader');
END;
$function$;

CREATE OR REPLACE FUNCTION private.rc19_w4_can_delete_dashboard_update(p_update_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.dashboard_updates AS update_row
    WHERE update_row.id = p_update_id
      AND update_row.deleted_at IS NULL
      AND private.rc19_w4_dashboard_actor_can_access_shift(
        update_row.shift_id, update_row.created_by, 'delete'
      )
  );
$function$;

CREATE OR REPLACE FUNCTION private.rc19_w4_report_image_delete_allowed(
  p_image_id text,
  p_kind text,
  p_require_unshared boolean DEFAULT false
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  actor_id text := private.current_business_user_id();
  actor_role text := private.current_system_permission();
  target_report public.reports;
  target_report_id text;
  target_uploader text;
  target_provider text;
  target_external_id text;
  target_path text;
BEGIN
  IF actor_id IS NULL OR NOT private.current_business_user_is_active() THEN
    RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_kind = 'report' THEN
    SELECT image.report_id, image.uploaded_by, image.provider, image.external_file_id,
           coalesce(image.storage_path, image.image_url)
      INTO target_report_id, target_uploader, target_provider, target_external_id, target_path
    FROM public.report_images AS image
    WHERE image.id = p_image_id;
  ELSIF p_kind = 'live' THEN
    SELECT image.report_id, image.uploaded_by, image.provider, image.external_file_id, image.file_url
      INTO target_report_id, target_uploader, target_provider, target_external_id, target_path
    FROM public.live_report_images AS image
    WHERE image.id = p_image_id;
  ELSE
    RAISE EXCEPTION 'REPORT_IMAGE_KIND_INVALID' USING ERRCODE = '22023';
  END IF;
  IF target_report_id IS NULL THEN RETURN false; END IF;

  SELECT * INTO target_report
  FROM public.reports AS report
  WHERE report.id = target_report_id
    AND report.deleted_at IS NULL
    AND report.archived_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REPORT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF target_report.metrics_confirmed OR target_report.status = 'confirmed' THEN
    RAISE EXCEPTION 'REPORT_CONFIRMED' USING ERRCODE = 'P0001';
  END IF;

  IF actor_role = 'admin' THEN
    NULL;
  ELSIF actor_role = 'leader' THEN
    IF NOT private.rc19_can_mutate_report(target_report.id)
       OR NOT EXISTS (
         SELECT 1 FROM public.shifts AS shift
         WHERE shift.id = target_report.shift_id
           AND private.rc19_has_active_agency_membership(
             actor_id, shift.authoritative_agency_id, statement_timestamp()
           )
       ) THEN
      RAISE EXCEPTION 'REPORT_SCOPE_DENIED' USING ERRCODE = '42501';
    END IF;
  ELSIF actor_role = 'member' THEN
    IF target_uploader IS DISTINCT FROM actor_id
       OR target_report.submitted_by IS DISTINCT FROM actor_id
       OR NOT private.can_read_shift(target_report.shift_id)
       OR NOT EXISTS (
         SELECT 1 FROM public.shifts AS shift
         WHERE shift.id = target_report.shift_id
           AND private.rc19_has_active_agency_membership(
             actor_id, shift.authoritative_agency_id, statement_timestamp()
           )
       ) THEN
      RAISE EXCEPTION 'OPERATION_NOT_ALLOWED' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'OPERATION_NOT_ALLOWED' USING ERRCODE = '42501';
  END IF;

  IF p_require_unshared THEN
    IF target_provider IS NOT NULL AND target_external_id IS NOT NULL THEN
      IF (p_kind = 'report' AND (
            EXISTS (SELECT 1 FROM public.report_images AS image
              WHERE image.id <> p_image_id AND image.provider = target_provider
                AND image.external_file_id = target_external_id)
            OR EXISTS (SELECT 1 FROM public.live_report_images AS image
              WHERE image.provider = target_provider AND image.external_file_id = target_external_id)
          ))
         OR (p_kind = 'live' AND (
            EXISTS (SELECT 1 FROM public.live_report_images AS image
              WHERE image.id <> p_image_id AND image.provider = target_provider
                AND image.external_file_id = target_external_id)
            OR EXISTS (SELECT 1 FROM public.report_images AS image
              WHERE image.provider = target_provider AND image.external_file_id = target_external_id)
          )) THEN
        RAISE EXCEPTION 'REPORT_IMAGE_OBJECT_SHARED' USING ERRCODE = 'P0001';
      END IF;
    ELSIF target_path IS NOT NULL THEN
      IF (p_kind = 'report' AND (
            EXISTS (SELECT 1 FROM public.report_images AS image
              WHERE image.id <> p_image_id
                AND coalesce(image.storage_path, image.image_url) = target_path)
            OR EXISTS (SELECT 1 FROM public.live_report_images AS image WHERE image.file_url = target_path)
          ))
         OR (p_kind = 'live' AND (
            EXISTS (SELECT 1 FROM public.live_report_images AS image
              WHERE image.id <> p_image_id AND image.file_url = target_path)
            OR EXISTS (SELECT 1 FROM public.report_images AS image
              WHERE coalesce(image.storage_path, image.image_url) = target_path)
          )) THEN
        RAISE EXCEPTION 'REPORT_IMAGE_OBJECT_SHARED' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION private.rc19_w4_report_actor_can_read(p_report_id text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  actor_id text := private.current_business_user_id();
  actor_role text := private.current_system_permission();
BEGIN
  IF actor_id IS NULL OR NOT private.current_business_user_is_active()
     OR NOT private.can_read_report(p_report_id) THEN
    RETURN false;
  END IF;
  IF actor_role = 'admin' THEN RETURN true; END IF;
  IF actor_role NOT IN ('leader', 'member') THEN RETURN false; END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.reports AS report
    JOIN public.shifts AS shift ON shift.id = report.shift_id
    WHERE report.id = p_report_id
      AND private.rc19_has_active_agency_membership(
        actor_id, shift.authoritative_agency_id, statement_timestamp()
      )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION private.rc19_w4_report_actor_can_mutate(p_report_id text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  actor_id text := private.current_business_user_id();
  actor_role text := private.current_system_permission();
BEGIN
  IF actor_id IS NULL OR NOT private.current_business_user_is_active()
     OR NOT private.rc19_can_mutate_report(p_report_id)
     OR EXISTS (
       SELECT 1 FROM public.reports AS report
       WHERE report.id = p_report_id
         AND (report.deleted_at IS NOT NULL OR report.archived_at IS NOT NULL
           OR report.metrics_confirmed OR report.status = 'confirmed')
     ) THEN
    RETURN false;
  END IF;
  IF actor_role = 'admin' THEN RETURN true; END IF;
  IF actor_role NOT IN ('leader', 'member') THEN RETURN false; END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.reports AS report
    JOIN public.shifts AS shift ON shift.id = report.shift_id
    WHERE report.id = p_report_id
      AND private.can_read_shift(shift.id)
      AND private.rc19_has_active_agency_membership(
        actor_id, shift.authoritative_agency_id, statement_timestamp()
      )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION private.rc19_w4_can_read_report_storage_object(p_name text, p_kind text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  parts text[];
  v_report_id text;
  reference_count bigint;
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
    FROM public.report_images AS image
    WHERE image.report_id = v_report_id
      AND (image.storage_path = p_name OR image.image_url = p_name)
      AND to_jsonb(image)->>'deleted_at' IS NULL;
  ELSE
    SELECT pg_catalog.count(*) INTO reference_count
    FROM public.live_report_images AS image
    WHERE image.report_id = v_report_id
      AND image.file_url = p_name
      AND to_jsonb(image)->>'deleted_at' IS NULL;
  END IF;
  RETURN reference_count > 0 AND private.rc19_w4_report_actor_can_read(v_report_id);
END;
$function$;

CREATE OR REPLACE FUNCTION private.rc19_w4_can_insert_report_storage_object(p_name text, p_kind text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  parts text[];
BEGIN
  IF p_kind = 'report' THEN
    IF NOT private.rc19_w4_storage_path_is_safe(p_name, 'reports', 3, 4) THEN RETURN false; END IF;
  ELSIF p_kind = 'live' THEN
    IF NOT private.rc19_w4_storage_path_is_safe(p_name, 'live', 3, 3) THEN RETURN false; END IF;
  ELSE
    RETURN false;
  END IF;
  parts := pg_catalog.string_to_array(p_name, '/');
  RETURN private.rc19_w4_report_actor_can_mutate(parts[2]);
END;
$function$;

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
  IF image_id IS NULL OR NOT private.rc19_w4_report_image_delete_allowed(image_id, p_kind, true) THEN
    RETURN false;
  END IF;
  IF actor_role = 'member' THEN
    RETURN p_owner_id IS NOT DISTINCT FROM (SELECT auth.uid()::text);
  END IF;
  RETURN actor_role IN ('admin', 'leader') AND private.current_business_user_is_active();
END;
$function$;

ALTER FUNCTION private.rc19_w4_storage_path_is_safe(text,text,integer,integer) OWNER TO postgres;
ALTER FUNCTION private.rc19_w4_dashboard_actor_can_access_shift(text,text,text) OWNER TO postgres;
ALTER FUNCTION private.rc19_w4_can_read_live_dashboard_image(text) OWNER TO postgres;
ALTER FUNCTION private.rc19_w4_can_insert_live_dashboard_image(text) OWNER TO postgres;
ALTER FUNCTION private.rc19_w4_can_delete_live_dashboard_image(text,text) OWNER TO postgres;
ALTER FUNCTION private.rc19_w4_can_delete_dashboard_update(text) OWNER TO postgres;
ALTER FUNCTION private.rc19_w4_report_image_delete_allowed(text,text,boolean) OWNER TO postgres;
ALTER FUNCTION private.rc19_w4_report_actor_can_read(text) OWNER TO postgres;
ALTER FUNCTION private.rc19_w4_report_actor_can_mutate(text) OWNER TO postgres;
ALTER FUNCTION private.rc19_w4_can_read_report_storage_object(text,text) OWNER TO postgres;
ALTER FUNCTION private.rc19_w4_can_insert_report_storage_object(text,text) OWNER TO postgres;
ALTER FUNCTION private.rc19_w4_can_delete_report_storage_object(text,text,text) OWNER TO postgres;

REVOKE ALL ON FUNCTION private.rc19_w4_storage_path_is_safe(text,text,integer,integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_w4_dashboard_actor_can_access_shift(text,text,text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_w4_can_read_live_dashboard_image(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_w4_can_insert_live_dashboard_image(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_w4_can_delete_live_dashboard_image(text,text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_w4_can_delete_dashboard_update(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_w4_report_image_delete_allowed(text,text,boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_w4_report_actor_can_read(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_w4_report_actor_can_mutate(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_w4_can_read_report_storage_object(text,text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_w4_can_insert_report_storage_object(text,text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_w4_can_delete_report_storage_object(text,text,text) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION private.rc19_w4_can_read_live_dashboard_image(text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.rc19_w4_can_insert_live_dashboard_image(text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.rc19_w4_can_delete_live_dashboard_image(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.rc19_w4_can_read_report_storage_object(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.rc19_w4_can_insert_report_storage_object(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.rc19_w4_can_delete_report_storage_object(text,text,text) TO authenticated;

DROP POLICY IF EXISTS "live dashboard image public read" ON storage.objects;
DROP POLICY IF EXISTS "live dashboard image scoped read" ON storage.objects;
DROP POLICY IF EXISTS "live dashboard image upload" ON storage.objects;
DROP POLICY IF EXISTS "live dashboard image insert" ON storage.objects;
DROP POLICY IF EXISTS "live dashboard image delete" ON storage.objects;
DROP POLICY IF EXISTS "live dashboard image update" ON storage.objects;
DROP POLICY IF EXISTS "live-dashboard-images-read" ON storage.objects;
DROP POLICY IF EXISTS "live-dashboard-images-insert" ON storage.objects;
DROP POLICY IF EXISTS "live-dashboard-images-update" ON storage.objects;
DROP POLICY IF EXISTS "live-dashboard-images-delete" ON storage.objects;

CREATE POLICY "rc19 live dashboard image scoped read"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'live-dashboard-images'
    AND private.rc19_w4_can_read_live_dashboard_image(name)
  );
CREATE POLICY "rc19 live dashboard image insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'live-dashboard-images'
    AND private.rc19_w4_can_insert_live_dashboard_image(name)
  );
CREATE POLICY "rc19 live dashboard image delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'live-dashboard-images'
    AND private.rc19_w4_can_delete_live_dashboard_image(name, owner_id)
  );

DROP POLICY IF EXISTS "report-images-read" ON storage.objects;
DROP POLICY IF EXISTS "report-images-authenticated-read" ON storage.objects;
DROP POLICY IF EXISTS "report-images-upload" ON storage.objects;
DROP POLICY IF EXISTS "report-images-delete" ON storage.objects;
DROP POLICY IF EXISTS "report-images-update" ON storage.objects;

CREATE POLICY "rc19 report images authenticated read"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'report-images'
    AND (
      private.rc19_w4_can_read_report_storage_object(name, 'report')
      OR private.rc19_w4_can_read_report_storage_object(name, 'live')
    )
  );
CREATE POLICY "rc19 report images insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'report-images'
    AND (
      private.rc19_w4_can_insert_report_storage_object(name, 'report')
      OR private.rc19_w4_can_insert_report_storage_object(name, 'live')
    )
  );
CREATE POLICY "rc19 report images delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'report-images'
    AND (
      private.rc19_w4_can_delete_report_storage_object(name, 'report', owner_id)
      OR private.rc19_w4_can_delete_report_storage_object(name, 'live', owner_id)
    )
  );

CREATE OR REPLACE FUNCTION public.delete_dashboard_update(p_update_id text, p_reason text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  actor_id text := private.current_business_user_id();
  target_row public.dashboard_updates;
BEGIN
  IF actor_id IS NULL OR NOT private.current_business_user_is_active() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'AUTHENTICATION_REQUIRED';
  END IF;
  SELECT * INTO target_row
  FROM public.dashboard_updates
  WHERE id = p_update_id AND deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT private.rc19_w4_can_delete_dashboard_update(target_row.id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'DASHBOARD_UPDATE_DELETE_NOT_ALLOWED';
  END IF;
  UPDATE public.dashboard_updates
  SET deleted_at = statement_timestamp(),
      notes = coalesce(notes, '') || CASE
        WHEN p_reason IS NULL OR pg_catalog.btrim(p_reason) = '' THEN '' ELSE E'\n' || pg_catalog.btrim(p_reason)
      END
  WHERE id = p_update_id;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.authorize_report_image_delete(p_image_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  RETURN private.rc19_w4_report_image_delete_allowed(p_image_id, 'report', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.authorize_live_report_image_delete(p_image_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  RETURN private.rc19_w4_report_image_delete_allowed(p_image_id, 'live', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.remove_report_image(p_image_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  actor_id text := private.current_business_user_id();
  target_image public.report_images;
  target_report public.reports;
BEGIN
  IF NOT private.rc19_w4_report_image_delete_allowed(p_image_id, 'report', false) THEN
    RETURN false;
  END IF;
  SELECT * INTO target_image FROM public.report_images WHERE id = p_image_id;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO target_report FROM public.reports
  WHERE id = target_image.report_id AND deleted_at IS NULL AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REPORT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  DELETE FROM public.report_images WHERE id = p_image_id;
  PERFORM private.record_report_revision(
    target_report.id, actor_id, target_report.status, 'remove_image',
    'Removed report evidence image', private.report_revision_snapshot(target_report),
    target_report.ocr_review, target_report.final_recap,
    private.report_image_references(target_report.id)
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.remove_live_report_image(p_image_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  actor_id text := private.current_business_user_id();
  target_image public.live_report_images;
  target_report public.reports;
  remaining integer;
  removed_sort_order integer;
BEGIN
  IF NOT private.rc19_w4_report_image_delete_allowed(p_image_id, 'live', false) THEN
    RETURN false;
  END IF;
  SELECT * INTO target_image FROM public.live_report_images WHERE id = p_image_id;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO target_report FROM public.reports
  WHERE id = target_image.report_id AND deleted_at IS NULL AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REPORT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  removed_sort_order := target_image.sort_order;
  DELETE FROM public.live_report_images WHERE id = p_image_id;
  IF target_image.is_cover THEN
    SELECT pg_catalog.count(*) INTO remaining
    FROM public.live_report_images WHERE report_id = target_image.report_id;
    IF remaining > 0 THEN
      UPDATE public.live_report_images SET is_cover = true
      WHERE id = (
        SELECT id FROM public.live_report_images WHERE report_id = target_image.report_id
        ORDER BY sort_order, created_at LIMIT 1
      );
      UPDATE public.live_report_images SET sort_order = sort_order - 1
      WHERE report_id = target_image.report_id AND sort_order > removed_sort_order;
    END IF;
  END IF;
  PERFORM private.record_report_revision(
    target_report.id, actor_id, target_report.status, 'remove_image',
    'Removed live-session image', private.report_revision_snapshot(target_report),
    target_report.ocr_review, target_report.final_recap,
    private.report_image_references(target_report.id)
  );
  RETURN true;
END;
$function$;

ALTER FUNCTION public.delete_dashboard_update(text,text) OWNER TO postgres;
ALTER FUNCTION public.authorize_report_image_delete(text) OWNER TO postgres;
ALTER FUNCTION public.authorize_live_report_image_delete(text) OWNER TO postgres;
ALTER FUNCTION public.remove_report_image(text) OWNER TO postgres;
ALTER FUNCTION public.remove_live_report_image(text) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.delete_dashboard_update(text,text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.authorize_report_image_delete(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.authorize_live_report_image_delete(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.remove_report_image(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.remove_live_report_image(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_dashboard_update(text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_report_image_delete(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.authorize_live_report_image_delete(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_report_image(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_live_report_image(text) TO authenticated;

DO $postflight$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND (pg_catalog.lower(coalesce(qual, '') || ' ' || coalesce(with_check, ''))
        LIKE '%live-dashboard-images%'
        OR pg_catalog.lower(coalesce(qual, '') || ' ' || coalesce(with_check, ''))
        LIKE '%report-images%')
      AND policyname NOT IN (
        'rc19 live dashboard image scoped read', 'rc19 live dashboard image insert',
        'rc19 live dashboard image delete', 'rc19 report images authenticated read',
        'rc19 report images insert', 'rc19 report images delete'
      )
  ) THEN
    RAISE EXCEPTION 'RC19_STORAGE_DEFECT03_UNREVIEWED_TARGET_POLICY_REMAINS';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND (policyname IN ('rc19 live dashboard image update', 'rc19 report images update')
        OR (cmd = 'UPDATE' AND
          (pg_catalog.lower(coalesce(qual, '') || ' ' || coalesce(with_check, ''))
            LIKE '%live-dashboard-images%'
           OR pg_catalog.lower(coalesce(qual, '') || ' ' || coalesce(with_check, ''))
            LIKE '%report-images%')))
  ) THEN
    RAISE EXCEPTION 'RC19_STORAGE_DEFECT03_UNEXPECTED_UPDATE_POLICY';
  END IF;
END;
$postflight$;
