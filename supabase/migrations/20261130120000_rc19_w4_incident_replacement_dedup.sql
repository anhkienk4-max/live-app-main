BEGIN;

-- Existing historical duplicates must be explicitly reconciled, never deleted by a migration.
CREATE UNIQUE INDEX rc19_incident_assignment_violation_family_unique
  ON private.rc19_staff_incidents(original_registration_id,private.rc19_incident_family(incident_type))
  WHERE incident_type IN ('skip','absent','authorized_absence','late','early_leave');

ALTER TABLE private.rc19_standalone_incident_revisions
  DROP CONSTRAINT rc19_standalone_incident_revisions_action_check,
  ADD CONSTRAINT rc19_standalone_incident_revisions_action_check
    CHECK (action IN ('record','confirm','reject','correct','link_replacement'));

-- Preserve approved work and locked payroll when either raw C4 or its incident facade
-- writes a handover receipt. Throwing here rolls back the entire roster transaction.
CREATE FUNCTION private.rc19_guard_replacement_approved_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.workforce_actual_segments a
    WHERE a.assignment_id=NEW.old_registration_id AND a.shift_id=NEW.shift_id
      AND a.event_kind='worked' AND a.actual_end_at>NEW.effective_at
      AND (a.review_status='approved' OR EXISTS (
        SELECT 1 FROM public.workforce_payroll_lines l
        JOIN public.workforce_payroll_periods p ON p.id=l.period_id
        WHERE l.segment_id=a.id AND p.status='locked'
      ))
  ) THEN
    RAISE EXCEPTION 'REPLACEMENT_APPROVED_HISTORY_CONFLICT' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.rc19_guard_replacement_approved_history() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER rc19_guard_replacement_approved_history
  BEFORE INSERT ON public.rc19_shift_assignment_replacements
  FOR EACH ROW EXECUTE FUNCTION private.rc19_guard_replacement_approved_history();

CREATE OR REPLACE FUNCTION public.mutate_staff_incident_v1(
  p_action text, p_shift_id text, p_registration_id text, p_incident_id uuid,
  p_expected_version integer, p_incident_type text, p_reason text,
  p_effective_at timestamptz, p_idempotency_key uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_actor text; v_shift public.shifts%ROWTYPE; v_registration public.shift_registrations%ROWTYPE;
  v_incident private.rc19_staff_incidents%ROWTYPE; v_receipt private.rc19_standalone_incident_requests%ROWTYPE;
  v_start timestamptz; v_end timestamptz; v_note_id text; v_note jsonb; v_payload jsonb; v_response jsonb;
  v_type text; v_now timestamptz:=statement_timestamp();
BEGIN
  v_actor:=private.rc19_require_incident_manager(p_shift_id);
  IF p_action IS NULL OR p_action NOT IN ('record','confirm','reject','correct')
    OR p_registration_id IS NULL OR p_idempotency_key IS NULL
    OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'INCIDENT_REQUEST_INVALID' USING ERRCODE='22023';
  END IF;
  IF (p_action IN ('record','correct') AND
      (p_incident_type IS NULL OR p_incident_type NOT IN ('skip','absent','authorized_absence','late','early_leave')))
    OR (p_action IN ('confirm','reject') AND p_incident_type IS NOT NULL)
    OR (p_action='record' AND (p_incident_id IS NOT NULL OR p_expected_version IS NOT NULL OR p_effective_at IS NULL))
    OR (p_action<>'record' AND (p_incident_id IS NULL OR p_expected_version IS NULL OR p_effective_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'INCIDENT_REQUEST_INVALID' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_shift FROM public.shifts WHERE id=p_shift_id
    AND deleted_at IS NULL AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INCIDENT_SHIFT_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
  -- Recheck current scope after taking the lock.
  PERFORM private.rc19_require_incident_manager(p_shift_id);
  SELECT * INTO v_registration FROM public.shift_registrations
    WHERE id=p_registration_id AND shift_id=p_shift_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INCIDENT_ASSIGNMENT_SCOPE_MISMATCH' USING ERRCODE='42501'; END IF;
  v_payload:=jsonb_build_object('action',p_action,'shift',p_shift_id,'registration',p_registration_id,
    'incident',p_incident_id,'version',p_expected_version,'type',p_incident_type,'reason',btrim(p_reason),'effective_at',p_effective_at);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor||':'||p_idempotency_key::text,91732));
  IF EXISTS (SELECT 1 FROM private.rc19_incident_replacement_requests
      WHERE actor_id=v_actor AND idempotency_key=p_idempotency_key)
    OR EXISTS (SELECT 1 FROM public.rc19_shift_assignment_replacements
      WHERE actor_business_user_id=v_actor AND idempotency_key=p_idempotency_key) THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED' USING ERRCODE='23505';
  END IF;
  SELECT * INTO v_receipt FROM private.rc19_standalone_incident_requests
    WHERE actor_id=v_actor AND idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF v_receipt.payload IS DISTINCT FROM v_payload THEN
      RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED' USING ERRCODE='23505';
    END IF;
    RETURN v_receipt.response || jsonb_build_object('replayed',true);
  END IF;
  IF p_action='record' THEN
    IF v_registration.status NOT IN ('approved','manually_assigned')
      OR v_shift.status NOT IN ('scheduled','preparing','live','paused','completed') THEN
      RAISE EXCEPTION 'INCIDENT_ASSIGNMENT_NOT_ELIGIBLE' USING ERRCODE='55000';
    END IF;
    IF v_registration.staffing_segment_id IS NULL THEN
      IF EXISTS (SELECT 1 FROM public.shift_staffing_segments WHERE shift_id=p_shift_id) THEN
        RAISE EXCEPTION 'INCIDENT_ASSIGNMENT_SCOPE_MISMATCH' USING ERRCODE='42501';
      END IF;
      v_start:=v_shift.start_at; v_end:=v_shift.end_at;
    ELSE
      SELECT start_at,end_at INTO v_start,v_end FROM public.shift_staffing_segments
      WHERE id=v_registration.staffing_segment_id AND shift_id=p_shift_id;
    END IF;
    SELECT greatest(v_start,coalesce(max(effective_at),v_start)) INTO v_start
      FROM public.rc19_shift_assignment_replacements WHERE new_registration_id=v_registration.id;
    IF v_start IS NULL OR v_end IS NULL OR v_start>=v_end
      OR p_effective_at<v_start OR p_effective_at>v_end OR p_effective_at>v_now THEN
      RAISE EXCEPTION 'INCIDENT_OBSERVED_TIME_OUTSIDE_ASSIGNMENT' USING ERRCODE='22023';
    END IF;
    IF EXISTS (SELECT 1 FROM private.rc19_staff_incidents
      WHERE original_registration_id=p_registration_id
        AND private.rc19_incident_family(incident_type)=private.rc19_incident_family(p_incident_type)) THEN
      RAISE EXCEPTION 'INCIDENT_ALREADY_RECORDED' USING ERRCODE='23505';
    END IF;
    INSERT INTO private.rc19_staff_incidents(shift_id,staffing_segment_id,original_registration_id,original_staff_id,
      operational_role,business_date,incident_type,review_state,effective_at,reason,verified_late_minutes,created_by)
    VALUES(p_shift_id,v_registration.staffing_segment_id,v_registration.id,v_registration.user_id,
      v_registration.operational_role,v_shift.date,p_incident_type,'pending',p_effective_at,btrim(p_reason),NULL,v_actor)
    RETURNING * INTO v_incident;
    -- Shared Note ca contains a neutral link only, not a personnel allegation/reason.
    v_note:=public.mutate_shift_operational_note_v1('save_draft',NULL,NULL,gen_random_uuid(),
      p_shift_id,v_shift.date,'attendance','Staff event recorded for authorized review.',
      p_effective_at,NULL,NULL,v_registration.staffing_segment_id,v_incident.id);
    v_note_id:=v_note->'note'->>'id';
    IF v_note_id IS NULL THEN RAISE EXCEPTION 'INCIDENT_NOTE_LINK_FAILED' USING ERRCODE='55000'; END IF;
    PERFORM public.mutate_shift_operational_note_v1('submit',v_note_id,1,gen_random_uuid());
    INSERT INTO private.rc19_standalone_incident_notes VALUES(v_incident.id,v_note_id);
  ELSE
    SELECT i.* INTO v_incident FROM private.rc19_staff_incidents i
      JOIN private.rc19_standalone_incident_notes n ON n.incident_id=i.id
      WHERE i.id=p_incident_id AND i.shift_id=p_shift_id AND i.original_registration_id=p_registration_id
      FOR UPDATE OF i;
    IF NOT FOUND THEN RAISE EXCEPTION 'INCIDENT_SCOPE_MISMATCH' USING ERRCODE='42501'; END IF;
    IF v_incident.version IS DISTINCT FROM p_expected_version THEN
      RAISE EXCEPTION 'INCIDENT_VERSION_CONFLICT' USING ERRCODE='40001';
    END IF;
    IF p_action IN ('confirm','reject') AND v_incident.review_state NOT IN ('pending','corrected') THEN
      RAISE EXCEPTION 'INCIDENT_NOT_REVIEWABLE' USING ERRCODE='55000';
    END IF;
    v_type:=coalesce(p_incident_type,v_incident.incident_type);
    IF EXISTS (SELECT 1 FROM private.rc19_staff_incidents
      WHERE original_registration_id=p_registration_id AND id<>v_incident.id
        AND private.rc19_incident_family(incident_type)=private.rc19_incident_family(v_type)) THEN
      RAISE EXCEPTION 'INCIDENT_ALREADY_RECORDED' USING ERRCODE='23505';
    END IF;
    UPDATE private.rc19_staff_incidents SET incident_type=v_type,
      review_state=CASE p_action WHEN 'confirm' THEN 'confirmed' WHEN 'reject' THEN 'rejected' ELSE 'corrected' END,
      reason=CASE WHEN p_action='correct' THEN btrim(p_reason) ELSE reason END,
      verified_late_minutes=NULL,version=version+1,updated_at=v_now
    WHERE id=v_incident.id RETURNING * INTO v_incident;
    SELECT note_id INTO STRICT v_note_id FROM private.rc19_standalone_incident_notes WHERE incident_id=v_incident.id;
  END IF;
  INSERT INTO private.rc19_standalone_incident_revisions(incident_id,version,actor_id,action,reason,snapshot)
    VALUES(v_incident.id,v_incident.version,v_actor,p_action,btrim(p_reason),to_jsonb(v_incident));
  v_response:=jsonb_build_object('incident',to_jsonb(v_incident)-'evidence_reference_id',
    'note_id',v_note_id,'replayed',false);
  INSERT INTO private.rc19_standalone_incident_requests VALUES(v_actor,p_idempotency_key,v_payload,v_response);
  RETURN v_response;
END;
$function$;
REVOKE ALL ON FUNCTION public.mutate_staff_incident_v1(text,text,text,uuid,integer,text,text,timestamptz,uuid)
  FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.mutate_staff_incident_v1(text,text,text,uuid,integer,text,text,timestamptz,uuid) TO authenticated;


CREATE OR REPLACE FUNCTION public.replace_shift_assignment_with_incident_v1(
  p_shift_id text, p_staffing_segment_id text, p_registration_id text,
  p_replacement_user_id text, p_role text, p_expected_shift_version integer,
  p_expected_registration_version integer, p_effective_at timestamptz,
  p_reason text, p_is_emergency boolean, p_idempotency_key uuid,
  p_incident_type text, p_evidence_reference_id text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor text;
  v_permission text;
  v_brand text;
  v_payload jsonb;
  v_binding private.rc19_incident_replacement_requests%ROWTYPE;
  v_incident private.rc19_staff_incidents%ROWTYPE;
  v_receipt public.rc19_shift_assignment_replacements%ROWTYPE;
  v_result jsonb;
  v_date date;
  v_existing_count integer;
  v_linked boolean := false;
BEGIN
  v_actor := private.require_shift_actor(true);
  v_permission := private.current_system_permission();
  IF v_actor IS NULL OR NOT private.current_business_user_is_active()
    OR v_permission NOT IN ('admin', 'leader')
    OR NOT public.rbac01_effective_permission('shifts.assign_staff') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ACTOR_NOT_AUTHORIZED';
  END IF;
  IF p_is_emergency IS NULL OR (p_is_emergency AND v_permission <> 'admin') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'EMERGENCY_REPLACEMENT_ADMIN_ONLY';
  END IF;
  IF p_idempotency_key IS NULL OR p_incident_type IS NULL OR p_incident_type NOT IN
    ('skip','absent','authorized_absence','late','early_leave','approved_pass','approved_swap','planned_reassignment','other') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INCIDENT_REQUEST_INVALID';
  END IF;
  -- Evidence validation/ACL has not yet been implemented. Never accept an
  -- unchecked reference while the review and storage contracts are pending.
  IF p_evidence_reference_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INCIDENT_EVIDENCE_REFERENCE_UNAVAILABLE';
  END IF;
  SELECT brand_id, date INTO v_brand, v_date FROM public.shifts
    WHERE id = p_shift_id AND deleted_at IS NULL AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SHIFT_NOT_FOUND'; END IF;
  IF v_permission = 'leader' AND NOT private.rc19_has_any_leader_brand_scope(v_brand, ARRAY['shifts.manage']::text[]) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'LEADER_BRAND_SCOPE_REQUIRED';
  END IF;
  v_payload := jsonb_build_object('shift_id',p_shift_id,'segment_id',p_staffing_segment_id,
    'registration_id',p_registration_id,'replacement_user_id',p_replacement_user_id,'role',p_role,
    'shift_version',p_expected_shift_version,'registration_version',p_expected_registration_version,
    'effective_at',p_effective_at,'reason',btrim(p_reason),'emergency',p_is_emergency,
    'incident_type',p_incident_type,'evidence_reference_id',p_evidence_reference_id);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor || ':' || p_idempotency_key::text, 91732));
  IF EXISTS (SELECT 1 FROM private.rc19_standalone_incident_requests
    WHERE actor_id=v_actor AND idempotency_key=p_idempotency_key) THEN
    RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED' USING ERRCODE='23505';
  END IF;
  SELECT * INTO v_binding FROM private.rc19_incident_replacement_requests
    WHERE actor_id=v_actor AND idempotency_key=p_idempotency_key FOR UPDATE;
  IF FOUND AND v_binding.request_payload IS DISTINCT FROM v_payload THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'IDEMPOTENCY_KEY_REUSED';
  END IF;
  IF v_binding.incident_id IS NULL AND EXISTS (
    SELECT 1 FROM public.rc19_shift_assignment_replacements
    WHERE actor_business_user_id=v_actor AND idempotency_key=p_idempotency_key
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'IDEMPOTENCY_KEY_REUSED';
  END IF;
  -- C4 performs actor, brand scope, version, timing, eligibility, capacity and
  -- overlap checks in this transaction. Locked-history coverage requires its
  -- own verification and must not be inferred from this call.
  v_result := public.replace_shift_assignment(p_shift_id,p_staffing_segment_id,p_registration_id,
    p_replacement_user_id,p_role,p_expected_shift_version,p_expected_registration_version,
    p_effective_at,p_reason,p_is_emergency,p_idempotency_key);
  IF v_binding.incident_id IS NOT NULL THEN
    SELECT * INTO STRICT v_incident FROM private.rc19_staff_incidents WHERE id=v_binding.incident_id;
  ELSE
    SELECT * INTO STRICT v_receipt FROM public.rc19_shift_assignment_replacements
      WHERE id=(v_result->>'replacement_id')::uuid AND actor_business_user_id=v_actor;
    -- The core C4 call holds the exact parent and original-registration locks.
    -- Reuse only the matching standalone event; never silently reclassify or revive one.
    SELECT count(*) INTO v_existing_count FROM private.rc19_staff_incidents i
      WHERE i.original_registration_id=v_receipt.old_registration_id
        AND private.rc19_incident_family(i.incident_type)=private.rc19_incident_family(p_incident_type);
    IF v_existing_count>1 THEN
      RAISE EXCEPTION 'INCIDENT_EXISTING_DUPLICATES_REQUIRE_REVIEW' USING ERRCODE='23505';
    ELSIF v_existing_count=1 THEN
      SELECT i.* INTO STRICT v_incident FROM private.rc19_staff_incidents i
        WHERE i.original_registration_id=v_receipt.old_registration_id
          AND private.rc19_incident_family(i.incident_type)=private.rc19_incident_family(p_incident_type)
        FOR UPDATE;
      IF v_incident.incident_type IS DISTINCT FROM p_incident_type OR v_incident.review_state='rejected'
        OR v_incident.replacement_receipt_id IS NOT NULL
        OR v_incident.shift_id IS DISTINCT FROM v_receipt.shift_id
        OR v_incident.staffing_segment_id IS DISTINCT FROM v_receipt.staffing_segment_id
        OR v_incident.original_staff_id IS DISTINCT FROM v_receipt.old_user_id
        OR v_incident.operational_role IS DISTINCT FROM v_receipt.operational_role
        OR NOT EXISTS (SELECT 1 FROM private.rc19_standalone_incident_notes n WHERE n.incident_id=v_incident.id) THEN
        RAISE EXCEPTION 'INCIDENT_RECONCILIATION_REQUIRED' USING ERRCODE='23505';
      END IF;
      UPDATE private.rc19_staff_incidents SET replacement_registration_id=v_receipt.new_registration_id,
        replacement_staff_id=v_receipt.replacement_user_id,replacement_receipt_id=v_receipt.id,
        version=version+1,updated_at=statement_timestamp()
      WHERE id=v_incident.id RETURNING * INTO v_incident;
      INSERT INTO private.rc19_standalone_incident_revisions(incident_id,version,actor_id,action,reason,snapshot)
        VALUES(v_incident.id,v_incident.version,v_actor,'link_replacement',btrim(p_reason),to_jsonb(v_incident));
      v_linked:=true;
    ELSE
      INSERT INTO private.rc19_staff_incidents (shift_id,staffing_segment_id,original_registration_id,
        original_staff_id,replacement_registration_id,replacement_staff_id,replacement_receipt_id,
        operational_role,business_date,incident_type,effective_at,reason,created_by)
      VALUES (v_receipt.shift_id,v_receipt.staffing_segment_id,v_receipt.old_registration_id,
        v_receipt.old_user_id,v_receipt.new_registration_id,v_receipt.replacement_user_id,v_receipt.id,
        v_receipt.operational_role,v_date,p_incident_type,v_receipt.effective_at,btrim(p_reason),v_actor)
      RETURNING * INTO v_incident;
    END IF;
    INSERT INTO private.rc19_incident_replacement_requests(actor_id,idempotency_key,request_payload,incident_id)
      VALUES(v_actor,p_idempotency_key,v_payload,v_incident.id);
    -- The legacy audit helper may swallow errors. This write intentionally
    -- propagates failure so replacement, receipt and incident roll back together.
    INSERT INTO public.audit_logs (actor_auth_user_id,actor_business_user_id,actor_name,actor_role,
      module,action,entity_type,entity_id,entity_name,reason,source,status,metadata,related_records)
    SELECT auth.uid(),v_actor,u.full_name,v_permission,'staffing',CASE WHEN v_linked THEN 'incident_replacement_linked' ELSE 'incident_recorded' END,'staff_incident',
      v_incident.id::text,'staff_incident:' || v_incident.id::text,btrim(p_reason),'system','success',
      jsonb_build_object('incident_id',v_incident.id,'replacement_id',v_receipt.id,
        'original_registration_id',v_receipt.old_registration_id,'review_state',v_incident.review_state,'reused_existing_incident',v_linked),
      jsonb_build_array(jsonb_build_object('entity_type','shift','entity_id',p_shift_id))
    FROM public.business_users u WHERE u.id=v_actor;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='ACTOR_NOT_AUTHORIZED'; END IF;
  END IF;
  RETURN v_result || jsonb_build_object('canonical_incident',jsonb_build_object(
    'id',v_incident.id,'shift_id',v_incident.shift_id,'staffing_segment_id',v_incident.staffing_segment_id,
    'original_registration_id',v_incident.original_registration_id,'original_staff_id',v_incident.original_staff_id,
    'replacement_registration_id',v_incident.replacement_registration_id,'replacement_staff_id',v_incident.replacement_staff_id,
    'role',v_incident.operational_role,'business_date',v_incident.business_date,'incident_type',v_incident.incident_type,
    'review_state',v_incident.review_state,'verified_late_minutes',v_incident.verified_late_minutes,'version',v_incident.version));
END;
$$;
ALTER FUNCTION public.replace_shift_assignment_with_incident_v1(text,text,text,text,text,integer,integer,timestamptz,text,boolean,uuid,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.replace_shift_assignment_with_incident_v1(text,text,text,text,text,integer,integer,timestamptz,text,boolean,uuid,text,text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.replace_shift_assignment_with_incident_v1(text,text,text,text,text,integer,integer,timestamptz,text,boolean,uuid,text,text) TO authenticated;

COMMIT;
