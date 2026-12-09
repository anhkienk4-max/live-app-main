BEGIN;

-- Standalone incident workflow. No roster, attendance, actual or payroll writes.
CREATE TABLE private.rc19_standalone_incident_notes (
  incident_id uuid PRIMARY KEY REFERENCES private.rc19_staff_incidents(id) ON DELETE RESTRICT,
  note_id text NOT NULL UNIQUE REFERENCES public.shift_operational_notes(id) ON DELETE RESTRICT
);
CREATE TABLE private.rc19_standalone_incident_revisions (
  incident_id uuid NOT NULL REFERENCES private.rc19_staff_incidents(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version>0),
  actor_id text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('record','confirm','reject','correct')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (incident_id,version)
);
CREATE TABLE private.rc19_standalone_incident_requests (
  actor_id text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL,
  payload jsonb NOT NULL,
  response jsonb NOT NULL,
  PRIMARY KEY (actor_id,idempotency_key)
);
ALTER TABLE private.rc19_standalone_incident_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.rc19_standalone_incident_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.rc19_standalone_incident_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.rc19_standalone_incident_notes,private.rc19_standalone_incident_revisions,
  private.rc19_standalone_incident_requests FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.rc19_require_incident_manager(p_shift_id text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_actor text:=private.current_business_user_id();
  v_permission text:=private.current_system_permission();
  v_shift public.shifts%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR v_actor IS NULL OR NOT private.current_business_user_is_active()
    OR v_permission IS NULL OR v_permission NOT IN ('admin','leader')
    OR NOT public.rbac01_effective_permission('shifts.assign_staff')
    OR NOT public.rbac01_effective_permission('workforce.read') THEN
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

CREATE FUNCTION private.rc19_incident_family(p_type text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=''
AS $$ SELECT CASE WHEN p_type IN ('skip','absent','authorized_absence') THEN 'absence' ELSE p_type END $$;
REVOKE ALL ON FUNCTION private.rc19_incident_family(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.mutate_staff_incident_v1(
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
    AND deleted_at IS NULL AND archived_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INCIDENT_SHIFT_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
  -- Recheck current scope after taking the lock.
  PERFORM private.rc19_require_incident_manager(p_shift_id);
  SELECT * INTO v_registration FROM public.shift_registrations
    WHERE id=p_registration_id AND shift_id=p_shift_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INCIDENT_ASSIGNMENT_SCOPE_MISMATCH' USING ERRCODE='42501'; END IF;
  v_payload:=jsonb_build_object('action',p_action,'shift',p_shift_id,'registration',p_registration_id,
    'incident',p_incident_id,'version',p_expected_version,'type',p_incident_type,'reason',btrim(p_reason),'effective_at',p_effective_at);
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_actor||':'||p_idempotency_key::text,91732));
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

CREATE FUNCTION public.list_shift_standalone_incidents_v1(p_shift_id text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_result jsonb;
BEGIN
  PERFORM private.rc19_require_incident_manager(p_shift_id);
  SELECT coalesce(jsonb_agg(jsonb_build_object('incident',to_jsonb(i)-'evidence_reference_id',
    'note_id',n.note_id) ORDER BY i.business_date DESC,i.id),'[]'::jsonb) INTO v_result
  FROM private.rc19_staff_incidents i JOIN private.rc19_standalone_incident_notes n ON n.incident_id=i.id
  WHERE i.shift_id=p_shift_id;
  RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.list_shift_standalone_incidents_v1(text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.list_shift_standalone_incidents_v1(text) TO authenticated;

-- Preserve canonical linkage; edits to the neutral note cannot change incident identity.
CREATE FUNCTION private.rc19_guard_standalone_incident_note_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM private.rc19_standalone_incident_notes WHERE note_id=OLD.id) THEN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'INCIDENT_NOTE_LINK_IMMUTABLE' USING ERRCODE='55000'; END IF;
    IF NEW.canonical_incident_id IS DISTINCT FROM OLD.canonical_incident_id
      OR NEW.shift_id IS DISTINCT FROM OLD.shift_id OR NEW.staffing_segment_id IS DISTINCT FROM OLD.staffing_segment_id
      OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
      RAISE EXCEPTION 'INCIDENT_NOTE_LINK_IMMUTABLE' USING ERRCODE='55000';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.rc19_guard_standalone_incident_note_link() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER rc19_guard_standalone_incident_note_link BEFORE UPDATE OR DELETE ON public.shift_operational_notes
  FOR EACH ROW EXECUTE FUNCTION private.rc19_guard_standalone_incident_note_link();
COMMIT;
