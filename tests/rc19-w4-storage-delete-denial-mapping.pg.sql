\set ON_ERROR_STOP on
BEGIN;

DO $marker$
DECLARE
  marker text;
BEGIN
  SELECT pg_catalog.shobj_description(db.oid, 'pg_database')
    INTO marker
  FROM pg_catalog.pg_database AS db
  WHERE db.datname = pg_catalog.current_database();

  IF marker IS DISTINCT FROM 'RC19_STG09_DISPOSABLE_TEST_DATABASE' THEN
    RAISE EXCEPTION 'RC19_STG09_DISPOSABLE_MARKER_MISMATCH';
  END IF;
END;
$marker$;

CREATE SCHEMA private;
CREATE SCHEMA auth;

CREATE TABLE public.report_images (
  id text PRIMARY KEY,
  report_id text NOT NULL,
  storage_path text,
  image_url text
);

CREATE TABLE public.live_report_images (
  id text PRIMARY KEY,
  report_id text NOT NULL,
  file_url text NOT NULL
);

CREATE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $function$
  SELECT pg_catalog.current_setting('rc19_test.auth_uid', true)::uuid;
$function$;

CREATE FUNCTION private.current_system_permission()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$
  SELECT pg_catalog.current_setting('rc19_test.actor_role', true);
$function$;

CREATE FUNCTION private.current_business_user_is_active()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$
  SELECT coalesce(pg_catalog.current_setting('rc19_test.actor_active', true)::boolean, false);
$function$;

CREATE FUNCTION private.rc19_w4_storage_path_is_safe(text, text, integer, integer)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$
  SELECT true;
$function$;

CREATE FUNCTION private.rc19_w4_report_image_delete_allowed(text, text, boolean)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  requested_state text := pg_catalog.current_setting('rc19_test.denial_sqlstate', true);
  requested_message text := pg_catalog.current_setting('rc19_test.denial_message', true);
BEGIN
  IF nullif(requested_state, '') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = requested_state, MESSAGE = requested_message;
  END IF;
  RETURN true;
END;
$function$;

\ir ../supabase/migrations/20261215110948_rc19_w4_storage_delete_denial_mapping.sql

INSERT INTO public.report_images (id, report_id, storage_path)
VALUES ('image-1', 'report-1', 'reports/report-1/image.png');

SELECT pg_catalog.set_config('rc19_test.actor_role', 'admin', true);
SELECT pg_catalog.set_config('rc19_test.actor_active', 'true', true);
SELECT pg_catalog.set_config('rc19_test.auth_uid', '11111111-1111-4111-8111-111111111111', true);
SELECT pg_catalog.set_config('rc19_test.denial_sqlstate', '', true);
SELECT pg_catalog.set_config('rc19_test.denial_message', '', true);

DO $positive_admin$
BEGIN
  IF private.rc19_w4_can_delete_report_storage_object(
    'reports/report-1/image.png', 'report', NULL
  ) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'STG09_ADMIN_DELETE_PREDICATE_EXPECTED_TRUE';
  END IF;
END;
$positive_admin$;

DO $expected_denials$
DECLARE
  expected record;
BEGIN
  FOR expected IN
    SELECT *
    FROM (VALUES
      ('P0001', 'REPORT_CONFIRMED'),
      ('P0001', 'REPORT_NOT_FOUND'),
      ('P0001', 'REPORT_IMAGE_OBJECT_SHARED'),
      ('42501', 'AUTHENTICATION_REQUIRED'),
      ('42501', 'REPORT_SCOPE_DENIED'),
      ('42501', 'OPERATION_NOT_ALLOWED')
    ) AS cases(error_code, message)
  LOOP
    PERFORM pg_catalog.set_config('rc19_test.denial_sqlstate', expected.error_code, true);
    PERFORM pg_catalog.set_config('rc19_test.denial_message', expected.message, true);
    IF private.rc19_w4_can_delete_report_storage_object(
      'reports/report-1/image.png', 'report', NULL
    ) IS DISTINCT FROM false THEN
      RAISE EXCEPTION 'STG09_EXPECTED_DENIAL_NOT_FALSE: %/%', expected.error_code, expected.message;
    END IF;
  END LOOP;
END;
$expected_denials$;

DO $shared_reference$
BEGIN
  INSERT INTO public.report_images (id, report_id, storage_path)
  VALUES ('image-2', 'report-1', 'reports/report-1/image.png');
  PERFORM pg_catalog.set_config('rc19_test.denial_sqlstate', 'XX000', true);
  PERFORM pg_catalog.set_config('rc19_test.denial_message', 'SHOULD_NOT_REACH_HELPER', true);

  IF private.rc19_w4_can_delete_report_storage_object(
    'reports/report-1/image.png', 'report', NULL
  ) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'STG09_SHARED_REFERENCE_EXPECTED_FALSE';
  END IF;

  DELETE FROM public.report_images WHERE id = 'image-2';
END;
$shared_reference$;

DO $unknown_errors$
DECLARE
  actual_state text;
  actual_message text;
  observed boolean;
BEGIN
  FOR actual_state, actual_message IN
    SELECT * FROM (VALUES
      ('P0001', 'UNEXPECTED_P0001'),
      ('42501', 'UNEXPECTED_PRIVILEGE_FAILURE'),
      ('XX000', 'UNEXPECTED_INTERNAL_FAILURE')
    ) AS failures(error_code, message)
  LOOP
    PERFORM pg_catalog.set_config('rc19_test.denial_sqlstate', actual_state, true);
    PERFORM pg_catalog.set_config('rc19_test.denial_message', actual_message, true);
    observed := false;

    BEGIN
      PERFORM private.rc19_w4_can_delete_report_storage_object(
        'reports/report-1/image.png', 'report', NULL
      );
    EXCEPTION
      WHEN OTHERS THEN
        IF SQLSTATE IS DISTINCT FROM actual_state OR SQLERRM IS DISTINCT FROM actual_message THEN
          RAISE;
        END IF;
        observed := true;
    END;

    IF NOT observed THEN
      RAISE EXCEPTION 'STG09_UNKNOWN_ERROR_WAS_SWALLOWED: %/%', actual_state, actual_message;
    END IF;
  END LOOP;
END;
$unknown_errors$;

ROLLBACK;
