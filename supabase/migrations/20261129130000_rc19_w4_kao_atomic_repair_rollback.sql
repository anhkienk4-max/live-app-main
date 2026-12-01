BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.shifts') IS NULL
    OR to_regclass('public.shift_staffing_segments') IS NULL
    OR to_regclass('public.schedule_import_batches') IS NULL
    OR to_regclass('public.schedule_import_batch_rows') IS NULL
    OR to_regclass('public.audit_logs') IS NULL
    OR to_regprocedure('private.require_shift_actor(boolean)') IS NULL
    OR to_regprocedure('private.current_business_user_is_active()') IS NULL
    OR to_regprocedure('private.current_system_permission()') IS NULL
    OR to_regprocedure('public.rbac01_effective_permission(text)') IS NULL
    OR to_regprocedure('private.capture_audit_row_change()') IS NULL THEN
    RAISE EXCEPTION 'W4_KAO_REPAIR_DEPENDENCIES_MISSING';
  END IF;
END;
$preflight$;

CREATE TABLE private.rc19_w4_kao_repair_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key uuid NOT NULL UNIQUE,
  actor_id text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  batch_id text NOT NULL REFERENCES public.schedule_import_batches(id) ON DELETE RESTRICT,
  row_number integer NOT NULL CHECK (row_number > 0),
  shift_id text NOT NULL REFERENCES public.shifts(id) ON DELETE RESTRICT,
  brand_id text NOT NULL REFERENCES public.brands(id) ON DELETE RESTRICT,
  platform_id text NOT NULL REFERENCES public.platforms(id) ON DELETE RESTRICT,
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  request_payload jsonb NOT NULL CHECK (jsonb_typeof(request_payload) = 'object'),
  before_shift jsonb NOT NULL CHECK (jsonb_typeof(before_shift) = 'object'),
  after_shift jsonb NOT NULL CHECK (jsonb_typeof(after_shift) = 'object'),
  before_segments jsonb NOT NULL CHECK (jsonb_typeof(before_segments) = 'array'),
  after_segments jsonb NOT NULL CHECK (jsonb_typeof(after_segments) = 'array'),
  created_segment_ids text[] NOT NULL CHECK (cardinality(created_segment_ids) = 3),
  status text NOT NULL DEFAULT 'repaired' CHECK (status IN ('repaired','rolled_back')),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  rolled_back_at timestamptz,
  rolled_back_by text REFERENCES public.business_users(id) ON DELETE RESTRICT,
  CHECK ((status = 'repaired' AND rolled_back_at IS NULL AND rolled_back_by IS NULL)
      OR (status = 'rolled_back' AND rolled_back_at IS NOT NULL AND rolled_back_by IS NOT NULL)),
  UNIQUE (id, shift_id)
);
CREATE UNIQUE INDEX rc19_w4_kao_one_active_repair_per_shift
  ON private.rc19_w4_kao_repair_receipts (shift_id) WHERE status = 'repaired';
ALTER TABLE private.rc19_w4_kao_repair_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.rc19_w4_kao_repair_receipts OWNER TO postgres;
REVOKE ALL ON private.rc19_w4_kao_repair_receipts FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON TABLE private.rc19_w4_kao_repair_receipts IS
  'Append-only synthetic KAO repair evidence. The only permitted update is the one-way rollback status transition.';

CREATE FUNCTION private.rc19_w4_kao_receipt_transition_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'KAO_REPAIR_RECEIPT_IMMUTABLE';
  END IF;
  IF OLD.status = 'repaired' AND NEW.status = 'rolled_back'
    AND (to_jsonb(NEW) - ARRAY['status','rolled_back_at','rolled_back_by'])
        = (to_jsonb(OLD) - ARRAY['status','rolled_back_at','rolled_back_by'])
    AND NEW.rolled_back_at IS NOT NULL AND NEW.rolled_back_by IS NOT NULL THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'KAO_REPAIR_RECEIPT_IMMUTABLE';
END;
$function$;
ALTER FUNCTION private.rc19_w4_kao_receipt_transition_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION private.rc19_w4_kao_receipt_transition_guard() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER rc19_w4_kao_receipt_immutable
  BEFORE UPDATE OR DELETE ON private.rc19_w4_kao_repair_receipts
  FOR EACH ROW EXECUTE FUNCTION private.rc19_w4_kao_receipt_transition_guard();

CREATE FUNCTION private.rc19_w4_kao_dependency_snapshot(p_shift_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_counts jsonb;
  v_other bigint := 0;
  v_ref record;
  v_count bigint;
BEGIN
  IF to_regclass('public.shift_registrations') IS NULL
    OR to_regclass('public.self_attendance_events') IS NULL
    OR to_regclass('public.self_attendance_photo_evidence') IS NULL
    OR to_regclass('public.self_attendance_photo_review_events') IS NULL
    OR to_regclass('public.self_attendance_photo_evidence_revisions') IS NULL
    OR to_regclass('public.workforce_actual_segments') IS NULL
    OR to_regclass('public.workforce_payroll_lines') IS NULL
    OR to_regclass('public.reports') IS NULL
    OR to_regclass('public.report_revisions') IS NULL
    OR to_regclass('public.report_images') IS NULL
    OR to_regclass('public.live_report_images') IS NULL
    OR to_regclass('public.swap_requests') IS NULL
    OR to_regclass('public.rc19_shift_assignment_replacements') IS NULL
    OR to_regclass('private.rc19_staff_incidents') IS NULL
    OR to_regclass('private.rc19_incident_replacement_requests') IS NULL
    OR to_regclass('public.shift_operational_notes') IS NULL
    OR to_regclass('public.shift_operational_note_revisions') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'KAO_DEPENDENCY_SCHEMA_INCOMPLETE';
  END IF;

  v_counts := jsonb_build_object(
    'registrations', (SELECT count(*) FROM public.shift_registrations WHERE shift_id = p_shift_id),
    'attendance_events', (SELECT count(*) FROM public.self_attendance_events WHERE shift_id = p_shift_id),
    'photo_evidence', (SELECT count(*) FROM public.self_attendance_photo_evidence WHERE shift_id = p_shift_id),
    'photo_review_events', (SELECT count(*) FROM public.self_attendance_photo_review_events e
      JOIN public.self_attendance_events a ON a.id = e.attendance_event_id WHERE a.shift_id = p_shift_id),
    'photo_evidence_revisions', (SELECT count(*) FROM public.self_attendance_photo_evidence_revisions e
      JOIN public.self_attendance_events a ON a.id = e.attendance_event_id WHERE a.shift_id = p_shift_id),
    'actual_segments', (SELECT count(*) FROM public.workforce_actual_segments WHERE shift_id = p_shift_id),
    'payroll_lines', (SELECT count(*) FROM public.workforce_payroll_lines l
      JOIN public.workforce_actual_segments a ON a.id = l.segment_id WHERE a.shift_id = p_shift_id),
    'reports', (SELECT count(*) FROM public.reports WHERE shift_id = p_shift_id),
    'report_revisions', (SELECT count(*) FROM public.report_revisions r JOIN public.reports p ON p.id = r.report_id WHERE p.shift_id = p_shift_id),
    'report_images', (SELECT count(*) FROM public.report_images r JOIN public.reports p ON p.id = r.report_id WHERE p.shift_id = p_shift_id),
    'live_report_images', (SELECT count(*) FROM public.live_report_images r JOIN public.reports p ON p.id = r.report_id WHERE p.shift_id = p_shift_id),
    'swap_requests', (SELECT count(*) FROM public.swap_requests WHERE shift_id = p_shift_id OR source_shift_id = p_shift_id OR target_shift_id = p_shift_id),
    'replacement_receipts', (SELECT count(*) FROM public.rc19_shift_assignment_replacements WHERE shift_id = p_shift_id),
    'incidents', (SELECT count(*) FROM private.rc19_staff_incidents WHERE shift_id = p_shift_id),
    'incident_replacement_requests', (SELECT count(*) FROM private.rc19_incident_replacement_requests r
      JOIN private.rc19_staff_incidents i ON i.id = r.incident_id WHERE i.shift_id = p_shift_id),
    'operational_notes', (SELECT count(*) FROM public.shift_operational_notes WHERE shift_id = p_shift_id),
    'operational_note_revisions', (SELECT count(*) FROM public.shift_operational_note_revisions r
      JOIN public.shift_operational_notes n ON n.id = r.note_id WHERE n.shift_id = p_shift_id)
  );

  -- Fail closed for any additional relation that stores this shift directly.
  -- Known relations are counted above; import-row provenance is deliberately retained.
  FOR v_ref IN
    SELECT n.nspname AS schema_name, c.relname AS table_name, a.attname AS column_name
    FROM pg_catalog.pg_attribute a
    JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE a.attnum > 0 AND NOT a.attisdropped AND a.attname = 'shift_id'
      AND c.relkind IN ('r','p') AND n.nspname IN ('public','private')
      AND (n.nspname || '.' || c.relname) NOT IN (
        'public.shifts','public.shift_registrations','public.self_attendance_events',
        'public.self_attendance_photo_evidence','public.workforce_actual_segments',
        'public.workforce_payroll_lines','public.reports','public.swap_requests',
        'public.rc19_shift_assignment_replacements','private.rc19_staff_incidents',
        'public.shift_operational_notes','public.shift_staffing_segments',
        'public.schedule_import_batch_rows','private.rc19_w4_kao_repair_receipts'
      )
  LOOP
    EXECUTE format('SELECT count(*) FROM %I.%I WHERE %I = $1', v_ref.schema_name, v_ref.table_name, v_ref.column_name)
      INTO v_count USING p_shift_id;
    v_other := v_other + v_count;
  END LOOP;
  v_counts := v_counts || jsonb_build_object('other_references', v_other);
  RETURN v_counts;
END;
$function$;
ALTER FUNCTION private.rc19_w4_kao_dependency_snapshot(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.rc19_w4_kao_dependency_snapshot(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.rc19_w4_kao_runtime_marker_valid(p_marker text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_valid boolean := false;
BEGIN
  IF p_marker !~ '^RC19_W4_APPLICATION_[0-9]+_[0-9]+$'
    OR current_database() <> 'postgres'
    OR pg_catalog.current_setting('server_version_num')::integer / 10000 <> 17
    OR to_regclass('public.rc19_w4_application_runtime_probe') IS NULL THEN
    RETURN false;
  END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.rc19_w4_application_runtime_probe WHERE marker = $1)'
    INTO v_valid USING p_marker;
  RETURN coalesce(v_valid, false);
END;
$function$;
ALTER FUNCTION private.rc19_w4_kao_runtime_marker_valid(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.rc19_w4_kao_runtime_marker_valid(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.rc19_w4_repair_kao_schedule_v1(
  p_batch_id text,
  p_row_number integer,
  p_shift_id text,
  p_brand_id text,
  p_platform_id text,
  p_expected_version integer,
  p_source_sha256 text,
  p_idempotency_key uuid,
  p_runtime_marker text,
  p_fault_injection text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor text := private.require_shift_actor(true);
  v_batch public.schedule_import_batches%ROWTYPE;
  v_import public.schedule_import_batch_rows%ROWTYPE;
  v_shift public.shifts%ROWTYPE;
  v_receipt private.rc19_w4_kao_repair_receipts%ROWTYPE;
  v_payload jsonb;
  v_deps jsonb;
  v_slot_text text;
  v_brand_name text;
  v_platform_name text;
  v_segments jsonb;
  v_ids text[];
  v_hours jsonb;
  v_before_shift jsonb;
  v_fault text := p_fault_injection;
BEGIN
  IF v_actor IS NULL OR NOT private.current_business_user_is_active()
    OR private.current_system_permission() IS DISTINCT FROM 'admin'
    OR NOT public.rbac01_effective_permission('shifts.edit') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'KAO_REPAIR_ADMIN_REQUIRED';
  END IF;
  IF NOT private.rc19_w4_kao_runtime_marker_valid(p_runtime_marker) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'KAO_DISPOSABLE_RUNTIME_REQUIRED';
  END IF;
  IF p_fault_injection IS NOT NULL AND p_fault_injection NOT IN ('repair_after_parent') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'KAO_FAULT_INJECTION_INVALID';
  END IF;
  IF p_batch_id IS NULL OR p_row_number IS DISTINCT FROM 2 OR p_shift_id IS NULL
    OR p_brand_id IS NULL OR p_platform_id IS NULL OR p_expected_version IS NULL
    OR p_expected_version < 1 OR p_idempotency_key IS NULL
    OR p_source_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'KAO_REPAIR_REQUEST_INVALID';
  END IF;

  v_payload := jsonb_build_object(
    'batch_id',p_batch_id,'row_number',p_row_number,'shift_id',p_shift_id,
    'brand_id',p_brand_id,'platform_id',p_platform_id,
    'expected_version',p_expected_version,'source_sha256',p_source_sha256
  );
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_shift_id, 914207));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text, 914208));
  SELECT * INTO v_receipt FROM private.rc19_w4_kao_repair_receipts
    WHERE idempotency_key = p_idempotency_key FOR UPDATE;
  IF FOUND THEN
    IF v_receipt.actor_id IS DISTINCT FROM v_actor OR v_receipt.request_payload IS DISTINCT FROM v_payload THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'KAO_REPAIR_IDEMPOTENCY_MISMATCH';
    END IF;
    RETURN jsonb_build_object('status',v_receipt.status,'receipt_id',v_receipt.id,
      'shift_id',v_receipt.shift_id,'replayed',true,'after_shift',v_receipt.after_shift,
      'segments',v_receipt.after_segments,'created_segment_ids',v_receipt.created_segment_ids);
  END IF;
  IF EXISTS (SELECT 1 FROM private.rc19_w4_kao_repair_receipts r
      WHERE r.shift_id = p_shift_id AND r.status = 'repaired') THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'KAO_REPAIR_ALREADY_APPLIED';
  END IF;

  SELECT * INTO v_batch FROM public.schedule_import_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND OR v_batch.status IS DISTINCT FROM 'confirmed' OR v_batch.total_rows <> 1
    OR v_batch.imported_rows <> 1 OR v_batch.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'KAO_BATCH_IDENTITY_MISMATCH';
  END IF;
  SELECT * INTO v_import FROM public.schedule_import_batch_rows
    WHERE batch_id = p_batch_id AND row_number = p_row_number FOR UPDATE;
  IF NOT FOUND OR v_import.shift_id IS DISTINCT FROM p_shift_id OR v_import.outcome IS DISTINCT FROM 'imported'
    OR v_import.source_row->>'external_code' IS DISTINCT FROM 'KAO-20261101-1000-1800'
    OR v_import.source_row->>'source_sha256' IS DISTINCT FROM p_source_sha256
    OR v_import.source_row->>'date' IS DISTINCT FROM '2026-01-11'
    OR v_import.source_row->>'source_date_display' IS DISTINCT FROM '11/1/2026' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'KAO_SOURCE_PROVENANCE_MISMATCH';
  END IF;
  v_slot_text := regexp_replace(coalesce(v_import.source_row #>> '{custom_fields,Khung nhân sự}',''), E'\r\n?', E'\n', 'g');
  IF v_slot_text IS DISTINCT FROM E'K01 10:00-11:00 H1 T1 KT0\nK02 11:00-16:00 H2 T1 KT0\nK03 16:00-18:00 H1 T1 KT0' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'KAO_SOURCE_SEGMENT_PROVENANCE_MISMATCH';
  END IF;

  SELECT name INTO v_brand_name FROM public.brands WHERE id = p_brand_id AND status = 'active';
  SELECT name INTO v_platform_name FROM public.platforms WHERE id = p_platform_id AND status = 'active';
  IF v_brand_name IS NULL OR v_platform_name IS NULL
    OR lower(btrim(replace(v_import.source_row->>'brand_name',chr(160),' '))) <> lower(btrim(replace(v_brand_name,chr(160),' ')))
    OR lower(btrim(v_import.source_row->>'platform_name')) <> lower(btrim(v_platform_name)) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'KAO_BRAND_PLATFORM_MAPPING_MISMATCH';
  END IF;

  SELECT * INTO v_shift FROM public.shifts WHERE id = p_shift_id FOR UPDATE;
  IF NOT FOUND OR v_shift.title IS DISTINCT FROM 'KAO-20261101-1000-1800'
    OR v_shift.import_batch_id IS DISTINCT FROM p_batch_id
    OR v_shift.brand_id IS DISTINCT FROM p_brand_id OR v_shift.platform_id IS DISTINCT FROM p_platform_id
    OR v_shift.status IS DISTINCT FROM 'completed' OR v_shift.deleted_at IS NOT NULL OR v_shift.archived_at IS NOT NULL
    OR v_shift.date IS DISTINCT FROM DATE '2026-01-11'
    OR v_shift.start_at IS DISTINCT FROM TIMESTAMPTZ '2026-01-11 03:00:00+00'
    OR v_shift.end_at IS DISTINCT FROM TIMESTAMPTZ '2026-01-11 11:00:00+00' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'KAO_SHIFT_PRESTATE_MISMATCH';
  END IF;
  IF v_shift.version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'KAO_SHIFT_VERSION_STALE';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shift_staffing_segments WHERE shift_id = p_shift_id) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'KAO_EXISTING_SEGMENTS_PRESENT';
  END IF;
  IF EXISTS (SELECT 1 FROM public.shifts s WHERE s.id <> p_shift_id AND s.brand_id = p_brand_id
      AND s.platform_id = p_platform_id AND s.date = DATE '2026-11-01'
      AND s.start_time = TIME '10:00' AND s.end_time = TIME '18:00'
      AND s.deleted_at IS NULL AND s.archived_at IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'KAO_REPAIR_IDENTITY_COLLISION';
  END IF;

  v_deps := private.rc19_w4_kao_dependency_snapshot(p_shift_id);
  IF EXISTS (SELECT 1 FROM jsonb_each_text(v_deps) AS dep(k,v) WHERE dep.v::bigint <> 0) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'KAO_REPAIR_DEPENDENCIES_PRESENT', DETAIL = v_deps::text;
  END IF;

  v_before_shift := to_jsonb(v_shift);
  PERFORM set_config('rc19.w4.kao_repair','on',true);
  UPDATE public.shifts SET date = DATE '2026-11-01', start_time = TIME '10:00', end_time = TIME '18:00',
    required_host_count = 2, required_support_count = 1, required_technical_count = 0,
    updated_by = v_actor
  WHERE id = p_shift_id RETURNING * INTO v_shift;
  IF v_fault = 'repair_after_parent' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'KAO_FAULT_INJECTED_REPAIR_AFTER_PARENT';
  END IF;

  v_ids := ARRAY[gen_random_uuid()::text,gen_random_uuid()::text,gen_random_uuid()::text];
  INSERT INTO public.shift_staffing_segments (
    id,
    shift_id,segment_index,start_at,end_at,required_host_count,required_support_count,
    required_technical_count,planned_host_names,planned_support_names,planned_technical_names,created_by
  ) VALUES
    (v_ids[1],p_shift_id,1,TIMESTAMPTZ '2026-11-01 03:00:00+00',TIMESTAMPTZ '2026-11-01 04:00:00+00',1,1,0,'{}','{}','{}',v_actor),
    (v_ids[2],p_shift_id,2,TIMESTAMPTZ '2026-11-01 04:00:00+00',TIMESTAMPTZ '2026-11-01 09:00:00+00',2,1,0,'{}','{}','{}',v_actor),
    (v_ids[3],p_shift_id,3,TIMESTAMPTZ '2026-11-01 09:00:00+00',TIMESTAMPTZ '2026-11-01 11:00:00+00',1,1,0,'{}','{}','{}',v_actor);

  SELECT array_agg(id ORDER BY segment_index,id),
    jsonb_agg(to_jsonb(s) ORDER BY segment_index,id),
    jsonb_build_object(
      'host_seconds',sum(extract(epoch FROM (end_at-start_at)) * required_host_count)::bigint,
      'support_seconds',sum(extract(epoch FROM (end_at-start_at)) * required_support_count)::bigint,
      'technical_seconds',sum(extract(epoch FROM (end_at-start_at)) * required_technical_count)::bigint
    )
  INTO v_ids,v_segments,v_hours
  FROM public.shift_staffing_segments s WHERE shift_id = p_shift_id;
  IF cardinality(v_ids) <> 3 OR v_hours <> jsonb_build_object('host_seconds',46800,'support_seconds',28800,'technical_seconds',0) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'KAO_REPAIR_POSTSTATE_MISMATCH';
  END IF;
  INSERT INTO private.rc19_w4_kao_repair_receipts (
    idempotency_key,actor_id,batch_id,row_number,shift_id,brand_id,platform_id,source_sha256,
    request_payload,before_shift,after_shift,before_segments,after_segments,created_segment_ids
  ) VALUES (
    p_idempotency_key,v_actor,p_batch_id,p_row_number,p_shift_id,p_brand_id,p_platform_id,p_source_sha256,
    v_payload,v_before_shift,
    to_jsonb(v_shift),'[]'::jsonb,v_segments,v_ids
  ) RETURNING * INTO v_receipt;
  RETURN jsonb_build_object('status','repaired','receipt_id',v_receipt.id,'shift_id',p_shift_id,
    'replayed',false,'after_shift',v_receipt.after_shift,'segments',v_receipt.after_segments,
    'created_segment_ids',v_receipt.created_segment_ids,'staffing_seconds',v_hours);
END;
$function$;
ALTER FUNCTION public.rc19_w4_repair_kao_schedule_v1(text,integer,text,text,text,integer,text,uuid,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.rc19_w4_repair_kao_schedule_v1(text,integer,text,text,text,integer,text,uuid,text,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rc19_w4_repair_kao_schedule_v1(text,integer,text,text,text,integer,text,uuid,text,text) TO authenticated;

CREATE FUNCTION public.rc19_w4_rollback_kao_schedule_repair_v1(
  p_idempotency_key uuid,
  p_expected_repaired_version integer,
  p_runtime_marker text,
  p_fault_injection text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor text := private.require_shift_actor(true);
  v_receipt private.rc19_w4_kao_repair_receipts%ROWTYPE;
  v_shift public.shifts%ROWTYPE;
  v_current_segments jsonb;
  v_current_count integer;
  v_deps jsonb;
  v_expected_business_shift jsonb;
  v_actual_business_shift jsonb;
  v_deleted integer;
BEGIN
  IF v_actor IS NULL OR NOT private.current_business_user_is_active()
    OR private.current_system_permission() IS DISTINCT FROM 'admin'
    OR NOT public.rbac01_effective_permission('shifts.edit') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'KAO_ROLLBACK_ADMIN_REQUIRED';
  END IF;
  IF NOT private.rc19_w4_kao_runtime_marker_valid(p_runtime_marker) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'KAO_DISPOSABLE_RUNTIME_REQUIRED';
  END IF;
  IF p_fault_injection IS NOT NULL AND p_fault_injection NOT IN ('rollback_after_parent','rollback_after_segment_delete') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'KAO_FAULT_INJECTION_INVALID';
  END IF;
  IF p_idempotency_key IS NULL OR p_expected_repaired_version IS NULL OR p_expected_repaired_version < 1 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'KAO_ROLLBACK_REQUEST_INVALID';
  END IF;

  -- Read the shift identity without locking the receipt, then take locks in the
  -- same shift-before-receipt order used by repair retries.
  SELECT * INTO v_receipt FROM private.rc19_w4_kao_repair_receipts
    WHERE idempotency_key = p_idempotency_key;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'KAO_REPAIR_RECEIPT_NOT_FOUND'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_receipt.shift_id, 914207));
  SELECT * INTO v_receipt FROM private.rc19_w4_kao_repair_receipts
    WHERE idempotency_key = p_idempotency_key FOR UPDATE;
  IF v_receipt.status = 'rolled_back' THEN
    RETURN jsonb_build_object('status','rolled_back','receipt_id',v_receipt.id,
      'shift_id',v_receipt.shift_id,'replayed',true);
  END IF;
  SELECT * INTO v_shift FROM public.shifts WHERE id = v_receipt.shift_id FOR UPDATE;
  IF NOT FOUND OR v_shift.version IS DISTINCT FROM p_expected_repaired_version
    OR (to_jsonb(v_shift) - ARRAY['version','updated_at','updated_by'])
       IS DISTINCT FROM (v_receipt.after_shift - ARRAY['version','updated_at','updated_by']) THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'KAO_ROLLBACK_PARENT_CHANGED';
  END IF;
  SELECT count(*)::integer, coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.segment_index,s.id),'[]'::jsonb)
    INTO v_current_count,v_current_segments
    FROM public.shift_staffing_segments s WHERE s.shift_id = v_receipt.shift_id;
  IF v_current_count <> 3 OR v_current_segments IS DISTINCT FROM v_receipt.after_segments THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'KAO_ROLLBACK_SEGMENTS_CHANGED';
  END IF;
  v_deps := private.rc19_w4_kao_dependency_snapshot(v_receipt.shift_id);
  IF EXISTS (SELECT 1 FROM jsonb_each_text(v_deps) AS dep(k,v) WHERE dep.v::bigint <> 0) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'KAO_ROLLBACK_DEPENDENCIES_PRESENT', DETAIL = v_deps::text;
  END IF;

  v_expected_business_shift := v_receipt.before_shift - ARRAY['version','updated_at','updated_by'];
  PERFORM set_config('rc19.w4.kao_repair','on',true);
  -- Segment bounds are enforced by a BEFORE trigger on the parent. Widen the
  -- repaired parent to contain its own children before the delete; this is
  -- transaction-local and no concurrent reader can observe the intermediate row.
  UPDATE public.shifts SET start_time = TIME '00:00', end_time = TIME '23:59',
    updated_by = v_actor
  WHERE id = v_receipt.shift_id RETURNING * INTO v_shift;
  IF p_fault_injection = 'rollback_after_parent' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'KAO_FAULT_INJECTED_ROLLBACK_AFTER_PARENT';
  END IF;
  DELETE FROM public.shift_staffing_segments
    WHERE shift_id = v_receipt.shift_id AND id = ANY(v_receipt.created_segment_ids);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted <> cardinality(v_receipt.created_segment_ids) THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'KAO_ROLLBACK_CHILD_DELETE_MISMATCH';
  END IF;
  IF p_fault_injection = 'rollback_after_segment_delete' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'KAO_FAULT_INJECTED_ROLLBACK_AFTER_SEGMENT_DELETE';
  END IF;
  UPDATE public.shifts SET date = (v_receipt.before_shift->>'date')::date,
    start_time = (v_receipt.before_shift->>'start_time')::time,
    end_time = (v_receipt.before_shift->>'end_time')::time,
    required_host_count = (v_receipt.before_shift->>'required_host_count')::smallint,
    required_support_count = (v_receipt.before_shift->>'required_support_count')::smallint,
    required_technical_count = (v_receipt.before_shift->>'required_technical_count')::smallint,
    registration_cutoff_at = (v_receipt.before_shift->>'registration_cutoff_at')::timestamptz,
    updated_by = v_actor
  WHERE id = v_receipt.shift_id RETURNING * INTO v_shift;
  v_actual_business_shift := to_jsonb(v_shift) - ARRAY['version','updated_at','updated_by'];
  IF v_actual_business_shift IS DISTINCT FROM v_expected_business_shift THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'KAO_ROLLBACK_BEFORE_STATE_MISMATCH';
  END IF;
  UPDATE private.rc19_w4_kao_repair_receipts SET status = 'rolled_back',
    rolled_back_at = statement_timestamp(), rolled_back_by = v_actor
  WHERE id = v_receipt.id;
  RETURN jsonb_build_object('status','rolled_back','receipt_id',v_receipt.id,
    'shift_id',v_receipt.shift_id,'replayed',false,'deleted_segment_ids',v_receipt.created_segment_ids,
    'restored_shift',to_jsonb(v_shift));
END;
$function$;
ALTER FUNCTION public.rc19_w4_rollback_kao_schedule_repair_v1(uuid,integer,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.rc19_w4_rollback_kao_schedule_repair_v1(uuid,integer,text,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rc19_w4_rollback_kao_schedule_repair_v1(uuid,integer,text,text) TO authenticated;

CREATE TRIGGER audit_kao_repaired_segments
  AFTER INSERT OR DELETE ON public.shift_staffing_segments
  FOR EACH ROW WHEN (current_setting('rc19.w4.kao_repair',true) = 'on')
  EXECUTE FUNCTION private.capture_audit_row_change();

COMMIT;
