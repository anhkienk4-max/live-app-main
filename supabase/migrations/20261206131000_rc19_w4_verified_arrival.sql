BEGIN;
-- D08 proposal: apply ONLY to the marked disposable runtime for review.
-- Do not rewrite existing canonical migration files or apply to Production.
ALTER TABLE private.rc19_standalone_incident_revisions
  DROP CONSTRAINT rc19_standalone_incident_revisions_action_check,
  ADD CONSTRAINT rc19_standalone_incident_revisions_action_check
    CHECK (action IN ('record','confirm','reject','correct','link_replacement','verify_lateness'));

-- workforce.read is an intentionally hard-restricted GLOBAL Admin privilege.
-- Scoped Leaders must instead satisfy BOTH existing Brand scopes plus Agency
-- membership and the effective shifts.assign_staff action. Do not change the
-- global permission catalog or grant a broader scope to make a test pass.
CREATE OR REPLACE FUNCTION private.rc19_require_incident_manager(p_shift_id text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_actor text:=private.current_business_user_id();
  v_permission text:=private.current_system_permission();
  v_shift public.shifts%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR v_actor IS NULL OR NOT private.current_business_user_is_active()
    OR v_permission IS NULL OR v_permission NOT IN ('admin','leader')
    OR NOT public.rbac01_effective_permission('shifts.assign_staff')
    OR (v_permission='admin' AND NOT public.rbac01_effective_permission('workforce.read')) THEN
    RAISE EXCEPTION 'INCIDENT_MANAGER_REQUIRED' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_shift FROM public.shifts WHERE id=p_shift_id
    AND deleted_at IS NULL AND archived_at IS NULL;
  IF NOT FOUND OR v_shift.authoritative_agency_id IS NULL THEN
    RAISE EXCEPTION 'INCIDENT_SHIFT_SCOPE_DENIED' USING ERRCODE='42501';
  END IF;
  IF v_permission='leader' AND (
    NOT private.rc19_has_leader_brand_scope(v_shift.brand_id,'shifts.manage')
    OR NOT private.rc19_has_leader_brand_scope(v_shift.brand_id,'workforce.read')
    OR NOT private.rc19_has_active_agency_membership(v_actor,v_shift.authoritative_agency_id)) THEN
    RAISE EXCEPTION 'INCIDENT_SHIFT_SCOPE_DENIED' USING ERRCODE='42501';
  END IF;
  RETURN v_actor;
END;
$function$;
REVOKE ALL ON FUNCTION private.rc19_require_incident_manager(text) FROM PUBLIC,anon,authenticated,service_role;

-- Candidate timestamps are not proof of physical presence. A scoped manager
-- explicitly attests to one source; the server binds app events to assignment.
CREATE FUNCTION public.get_staff_incident_arrival_sources_v1(p_shift_id text,p_incident_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_actor text; v_incident private.rc19_staff_incidents%ROWTYPE;
  v_ops jsonb; v_verification jsonb;
BEGIN
  v_actor:=private.rc19_require_incident_manager(p_shift_id);
  SELECT i.* INTO v_incident FROM private.rc19_staff_incidents i
    JOIN private.rc19_standalone_incident_notes n ON n.incident_id=i.id
    WHERE i.id=p_incident_id AND i.shift_id=p_shift_id;
  IF NOT FOUND OR v_actor=v_incident.original_staff_id THEN
    RAISE EXCEPTION 'INCIDENT_ARRIVAL_SCOPE_DENIED' USING ERRCODE='42501';
  END IF;
  SELECT jsonb_build_object('event_id',e.id,'recorded_at',e.recorded_at)
    INTO v_ops FROM public.self_attendance_events e
    WHERE e.shift_id=p_shift_id AND e.assignment_id=v_incident.original_registration_id
      AND e.staff_id=v_incident.original_staff_id AND e.operational_role=v_incident.operational_role
      AND e.event_kind='check_in';
  SELECT snapshot->'arrival_verification' INTO v_verification
    FROM private.rc19_standalone_incident_revisions
    WHERE incident_id=p_incident_id AND version=v_incident.version AND action='verify_lateness';
  RETURN jsonb_build_object('incident_id',v_incident.id,'version',v_incident.version,
    'ops_check_in',v_ops,'verification',v_verification);
END;
$function$;
ALTER FUNCTION public.get_staff_incident_arrival_sources_v1(text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.get_staff_incident_arrival_sources_v1(text,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.get_staff_incident_arrival_sources_v1(text,uuid) TO authenticated;

CREATE FUNCTION public.verify_staff_incident_lateness_v1(
  p_shift_id text,p_incident_id uuid,p_expected_version integer,p_source text,
  p_ops_event_id uuid,p_zalo_arrival_at timestamptz,p_evidence_ref text,p_reason text,p_idempotency_key uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_actor text; v_shift public.shifts%ROWTYPE; v_registration public.shift_registrations%ROWTYPE;
  v_incident private.rc19_staff_incidents%ROWTYPE; v_receipt private.rc19_standalone_incident_requests%ROWTYPE;
  v_event public.self_attendance_events%ROWTYPE; v_start timestamptz; v_end timestamptz;
  v_new_handover timestamptz; v_old_handover timestamptz; v_deadline timestamptz; v_arrival timestamptz;
  v_offset integer; v_minutes integer; v_payload jsonb; v_verification jsonb; v_response jsonb;
  v_now timestamptz:=statement_timestamp(); v_registration_id text;
BEGIN
  v_actor:=private.rc19_require_incident_manager(p_shift_id);
  IF p_incident_id IS NULL OR p_expected_version IS NULL OR p_expected_version<1 OR p_idempotency_key IS NULL
    OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 1000
    OR p_source IS NULL OR p_source NOT IN ('ops_check_in','zalo_evidence')
    OR (p_source='ops_check_in' AND (p_ops_event_id IS NULL OR p_zalo_arrival_at IS NOT NULL OR p_evidence_ref IS NOT NULL))
    OR (p_source='zalo_evidence' AND (p_ops_event_id IS NOT NULL OR p_zalo_arrival_at IS NULL OR p_evidence_ref IS NULL OR length(btrim(p_evidence_ref)) NOT BETWEEN 1 AND 200))
  THEN RAISE EXCEPTION 'INCIDENT_ARRIVAL_REQUEST_INVALID' USING ERRCODE='22023'; END IF;
  -- Same lock order as canonical incident and replacement writes.
  SELECT * INTO v_shift FROM public.shifts WHERE id=p_shift_id AND deleted_at IS NULL AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INCIDENT_SHIFT_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
  PERFORM private.rc19_require_incident_manager(p_shift_id);
  SELECT i.original_registration_id INTO v_registration_id FROM private.rc19_staff_incidents i
    JOIN private.rc19_standalone_incident_notes n ON n.incident_id=i.id
    WHERE i.id=p_incident_id AND i.shift_id=p_shift_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'INCIDENT_ARRIVAL_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_registration FROM public.shift_registrations WHERE id=v_registration_id AND shift_id=p_shift_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INCIDENT_ASSIGNMENT_SCOPE_MISMATCH' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_incident FROM private.rc19_staff_incidents WHERE id=p_incident_id AND shift_id=p_shift_id
    AND original_registration_id=v_registration.id FOR UPDATE;
  IF NOT FOUND OR v_actor=v_incident.original_staff_id OR v_registration.user_id IS DISTINCT FROM v_incident.original_staff_id
    OR v_registration.operational_role IS DISTINCT FROM v_incident.operational_role
    OR v_registration.staffing_segment_id IS DISTINCT FROM v_incident.staffing_segment_id
  THEN RAISE EXCEPTION 'INCIDENT_ARRIVAL_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
  v_payload:=jsonb_build_object('action','verify_lateness','shift',p_shift_id,'incident',p_incident_id,
    'version',p_expected_version,'source',p_source,'ops_event',p_ops_event_id,'zalo_arrival',p_zalo_arrival_at,
    'evidence_ref',btrim(p_evidence_ref),'reason',btrim(p_reason));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor||':'||p_idempotency_key::text,91732));
  IF EXISTS (SELECT 1 FROM private.rc19_incident_replacement_requests WHERE actor_id=v_actor AND idempotency_key=p_idempotency_key)
    OR EXISTS (SELECT 1 FROM public.rc19_shift_assignment_replacements WHERE actor_business_user_id=v_actor AND idempotency_key=p_idempotency_key)
  THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED' USING ERRCODE='23505'; END IF;
  SELECT * INTO v_receipt FROM private.rc19_standalone_incident_requests WHERE actor_id=v_actor AND idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF v_receipt.payload IS DISTINCT FROM v_payload THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED' USING ERRCODE='23505'; END IF;
    RETURN v_receipt.response || jsonb_build_object('replayed',true);
  END IF;
  IF v_incident.version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'INCIDENT_VERSION_CONFLICT' USING ERRCODE='40001';
  END IF;
  IF v_incident.incident_type<>'late' OR v_incident.review_state<>'confirmed' THEN
    RAISE EXCEPTION 'INCIDENT_ARRIVAL_REQUIRES_CONFIRMED_LATE' USING ERRCODE='55000';
  END IF;
  IF v_incident.business_date<'2026-10-22'::date THEN
    RAISE EXCEPTION 'INCIDENT_ARRIVAL_OUTSIDE_POLICY' USING ERRCODE='22023';
  END IF;
  IF v_incident.staffing_segment_id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.shift_staffing_segments WHERE shift_id=p_shift_id) THEN
      RAISE EXCEPTION 'INCIDENT_ASSIGNMENT_SCOPE_MISMATCH' USING ERRCODE='42501'; END IF;
    v_start:=v_shift.start_at; v_end:=v_shift.end_at;
  ELSE
    SELECT start_at,end_at INTO v_start,v_end FROM public.shift_staffing_segments
      WHERE id=v_incident.staffing_segment_id AND shift_id=p_shift_id;
  END IF;
  IF v_start IS NULL OR v_end IS NULL OR v_start>=v_end THEN
    RAISE EXCEPTION 'INCIDENT_ARRIVAL_INTERVAL_INVALID' USING ERRCODE='22023'; END IF;
  SELECT max(effective_at) INTO v_new_handover FROM public.rc19_shift_assignment_replacements WHERE new_registration_id=v_registration.id;
  SELECT min(effective_at) INTO v_old_handover FROM public.rc19_shift_assignment_replacements WHERE old_registration_id=v_registration.id;
  -- A mid-segment replacement cannot be retroactively late for the predecessor's
  -- preparation deadline. Leave it unknown until a specific handover rule exists.
  IF v_new_handover>v_start THEN RAISE EXCEPTION 'INCIDENT_ARRIVAL_HANDOVER_REVIEW_REQUIRED' USING ERRCODE='22023'; END IF;
  IF v_old_handover IS NOT NULL THEN v_end:=least(v_end,v_old_handover); END IF;
  v_offset:=CASE v_incident.operational_role WHEN 'host' THEN 15 WHEN 'support' THEN 30 WHEN 'technical' THEN 30 END;
  IF v_offset IS NULL THEN RAISE EXCEPTION 'INCIDENT_ARRIVAL_ROLE_INVALID' USING ERRCODE='22023'; END IF;
  v_deadline:=v_start-make_interval(mins=>v_offset);
  IF p_source='ops_check_in' THEN
    SELECT * INTO v_event FROM public.self_attendance_events WHERE id=p_ops_event_id AND shift_id=p_shift_id
      AND assignment_id=v_registration.id AND staff_id=v_incident.original_staff_id
      AND operational_role=v_incident.operational_role AND event_kind='check_in';
    IF NOT FOUND THEN RAISE EXCEPTION 'INCIDENT_ARRIVAL_EVENT_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
    v_arrival:=v_event.recorded_at;
  ELSE v_arrival:=p_zalo_arrival_at;
  END IF;
  IF v_arrival<=v_deadline THEN
    RAISE EXCEPTION 'INCIDENT_ARRIVAL_ON_TIME_RECLASSIFY' USING ERRCODE='22023';
  END IF;
  IF v_arrival>v_now OR v_arrival>v_end THEN
    RAISE EXCEPTION 'INCIDENT_ARRIVAL_TIME_INVALID' USING ERRCODE='22023';
  END IF;
  v_minutes:=ceil(extract(epoch FROM (v_arrival-v_deadline))/60)::integer;
  v_verification:=jsonb_build_object('policy_version','ADA-D08-2026-12-06','source',p_source,
    'ops_event_id',p_ops_event_id,'evidence_ref',btrim(p_evidence_ref),'arrival_at',v_arrival,
    'deadline_at',v_deadline,'segment_start_at',v_start,'offset_minutes',v_offset,
    'reviewer_id',v_actor,'reviewed_at',v_now,'verified_late_minutes',v_minutes);
  UPDATE private.rc19_staff_incidents SET verified_late_minutes=v_minutes,version=version+1,updated_at=v_now
    WHERE id=v_incident.id RETURNING * INTO v_incident;
  INSERT INTO private.rc19_standalone_incident_revisions(incident_id,version,actor_id,action,reason,snapshot)
    VALUES(v_incident.id,v_incident.version,v_actor,'verify_lateness',btrim(p_reason),
      to_jsonb(v_incident)||jsonb_build_object('arrival_verification',v_verification));
  v_response:=jsonb_build_object('incident_id',v_incident.id,'version',v_incident.version,'verification',v_verification,'replayed',false);
  INSERT INTO private.rc19_standalone_incident_requests VALUES(v_actor,p_idempotency_key,v_payload,v_response);
  RETURN v_response;
END;
$function$;
ALTER FUNCTION public.verify_staff_incident_lateness_v1(text,uuid,integer,text,uuid,timestamptz,text,text,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.verify_staff_incident_lateness_v1(text,uuid,integer,text,uuid,timestamptz,text,text,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.verify_staff_incident_lateness_v1(text,uuid,integer,text,uuid,timestamptz,text,text,uuid) TO authenticated;
COMMIT;
