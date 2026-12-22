-- Internal operation is explicit. Unclassified and unmapped external shifts remain fail-closed.
ALTER TABLE public.business_users ADD COLUMN workforce_source text
  CHECK (workforce_source IN ('internal','agency'));
CREATE TABLE private.rc19_staff_source_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_user_id text NOT NULL REFERENCES public.business_users(id),
  actor_id text NOT NULL REFERENCES public.business_users(id),
  previous_source text, source text NOT NULL CHECK (source IN ('internal','agency')),
  source_reference text NOT NULL CHECK (length(btrim(source_reference)) BETWEEN 1 AND 250),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE private.rc19_staff_source_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.rc19_staff_source_events FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER rc19_staff_source_events_immutable BEFORE UPDATE OR DELETE ON private.rc19_staff_source_events
  FOR EACH ROW EXECUTE FUNCTION private.rc19_reject_agency_membership_event_mutation();

CREATE FUNCTION private.rc19_guard_staff_source_write() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $fn$
BEGIN
  IF current_user <> 'postgres' AND
    ((TG_OP='INSERT' AND NEW.workforce_source IS NOT NULL) OR
     (TG_OP='UPDATE' AND NEW.workforce_source IS DISTINCT FROM OLD.workforce_source)) THEN
    RAISE EXCEPTION 'STAFF_SOURCE_ADMIN_REQUIRED' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER rc19_guard_staff_source_write BEFORE INSERT OR UPDATE OF workforce_source
  ON public.business_users FOR EACH ROW EXECUTE FUNCTION private.rc19_guard_staff_source_write();

CREATE FUNCTION public.rc19_admin_set_staff_source(p_user_id text, p_source text, p_reference text, p_expected_updated_at timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_actor text := private.current_business_user_id(); v_old text; v_updated timestamptz;
BEGIN
  IF v_actor IS NULL OR private.current_business_user_is_active() IS NOT TRUE
    OR private.current_system_permission() IS DISTINCT FROM 'admin'
    OR public.rbac01_effective_permission('staff.manage') IS NOT TRUE THEN
    RAISE EXCEPTION 'STAFF_ADMIN_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF p_source IS NULL OR p_source NOT IN ('internal','agency')
    OR p_reference IS NULL OR length(btrim(p_reference)) NOT BETWEEN 1 AND 250 THEN
    RAISE EXCEPTION 'STAFF_SOURCE_INVALID' USING ERRCODE='22023';
  END IF;
  SELECT workforce_source, updated_at INTO v_old, v_updated FROM public.business_users
    WHERE id=p_user_id AND deleted_at IS NULL AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND OR v_updated IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'STAFF_SOURCE_VERSION_CONFLICT' USING ERRCODE='40001';
  END IF;
  IF p_source='internal' AND EXISTS (SELECT 1 FROM private.rc19_business_user_agency_memberships
    WHERE business_user_id=p_user_id AND status='active'
      AND (effective_until IS NULL OR effective_until > statement_timestamp())) THEN
    RAISE EXCEPTION 'STAFF_SOURCE_MEMBERSHIP_CONFLICT' USING ERRCODE='23514';
  END IF;
  UPDATE public.business_users SET workforce_source=p_source, updated_at=statement_timestamp() WHERE id=p_user_id;
  INSERT INTO private.rc19_staff_source_events(business_user_id,actor_id,previous_source,source,source_reference)
    VALUES(p_user_id,v_actor,v_old,p_source,btrim(p_reference));
END $fn$;
REVOKE ALL ON FUNCTION public.rc19_admin_set_staff_source(text,text,text,timestamptz) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.rc19_admin_set_staff_source(text,text,text,timestamptz) TO authenticated;

CREATE FUNCTION private.rc19_staff_matches_shift(p_user text,p_shift text,p_at timestamptz DEFAULT statement_timestamp())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.shifts s JOIN public.business_users u ON u.id=p_user
    WHERE s.id=p_shift AND u.status='active' AND u.account_status='active'
      AND u.deleted_at IS NULL AND u.archived_at IS NULL AND
      ((s.execution_source='internal' AND s.authoritative_agency_id IS NULL AND u.workforce_source='internal'
        AND NOT EXISTS (SELECT 1 FROM private.rc19_business_user_agency_memberships m
          WHERE m.business_user_id=u.id AND m.status='active' AND m.effective_from<=p_at
            AND (m.effective_until IS NULL OR p_at<m.effective_until)))
       OR (s.execution_source='agency' AND s.authoritative_agency_id IS NOT NULL
        AND u.workforce_source IS DISTINCT FROM 'internal'
        AND private.rc19_has_active_agency_membership(u.id,s.authoritative_agency_id,p_at)))
  );
$fn$;
CREATE FUNCTION private.rc19_actor_matches_shift_source(p_user text,p_shift text,p_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
  SELECT EXISTS (SELECT 1 FROM public.shifts s JOIN public.business_users u ON u.id=p_user
    WHERE s.id=p_shift AND u.status='active' AND u.account_status='active'
      AND u.deleted_at IS NULL AND u.archived_at IS NULL AND
      ((private.current_system_permission()='admin' AND u.id=private.current_business_user_id()
          AND ((s.execution_source='internal' AND s.authoritative_agency_id IS NULL)
            OR (s.execution_source='agency' AND s.authoritative_agency_id IS NOT NULL)))
       OR (s.execution_source='internal' AND s.authoritative_agency_id IS NULL
         AND u.workforce_source IS DISTINCT FROM 'agency'
         AND NOT EXISTS (SELECT 1 FROM private.rc19_business_user_agency_memberships m
           WHERE m.business_user_id=u.id AND m.status='active' AND m.effective_from<=p_at
             AND (m.effective_until IS NULL OR p_at<m.effective_until)))
       OR (s.execution_source='agency' AND s.authoritative_agency_id IS NOT NULL
         AND (private.rc19_has_active_agency_membership(u.id,s.authoritative_agency_id,p_at)
           OR (u.workforce_source IS DISTINCT FROM 'agency' AND u.id=private.current_business_user_id()
             AND private.current_system_permission()='leader'
             AND NOT EXISTS (SELECT 1 FROM private.rc19_business_user_agency_memberships m
               WHERE m.business_user_id=u.id AND m.status='active' AND m.effective_from<=p_at
                 AND (m.effective_until IS NULL OR p_at<m.effective_until))
             AND private.rc19_has_any_leader_brand_scope(s.brand_id,ARRAY['shifts.read','shifts.manage','workforce.read','reports.read','reports.submit','reports.review','reports.export']::text[]))))));
$fn$;
CREATE FUNCTION public.rc19_current_workforce_internal_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
  SELECT private.current_business_user_is_active() IS TRUE
    AND private.current_system_permission()='leader'
    AND EXISTS (SELECT 1 FROM public.business_users u WHERE u.id=private.current_business_user_id()
      AND u.workforce_source IS DISTINCT FROM 'agency'
      AND NOT EXISTS (SELECT 1 FROM private.rc19_business_user_agency_memberships m
        WHERE m.business_user_id=u.id AND m.status='active' AND m.effective_from<=statement_timestamp()
          AND (m.effective_until IS NULL OR statement_timestamp()<m.effective_until)));
$fn$;
REVOKE ALL ON FUNCTION public.rc19_current_workforce_internal_allowed() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.rc19_current_workforce_internal_allowed() TO authenticated;
CREATE OR REPLACE FUNCTION private.rc19_actor_has_shift_agency_scope(p_business_user_id text,p_shift_id text,
  p_at timestamptz DEFAULT statement_timestamp())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
  SELECT private.rc19_actor_matches_shift_source(p_business_user_id,p_shift_id,p_at);
$fn$;
CREATE OR REPLACE FUNCTION private.rc19_enforce_shift_agency_write_scope()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE
  v_actor text := private.current_business_user_id();
  v_role text := private.current_system_permission();
  v_shift text;
  v_at timestamptz := statement_timestamp();
  v_subject text;
BEGIN
  IF TG_OP='DELETE' THEN v_shift:=OLD.shift_id; ELSE v_shift:=NEW.shift_id; END IF;
  IF v_actor IS NULL OR private.current_business_user_is_active() IS NOT TRUE
    OR private.rc19_actor_has_shift_agency_scope(v_actor,v_shift,v_at) IS NOT TRUE THEN
    RAISE EXCEPTION 'RC19_AGENCY_SCOPE_UNRESOLVED' USING ERRCODE='42501';
  END IF;
  IF private.can_read_shift(v_shift) IS NOT TRUE THEN
    RAISE EXCEPTION 'RC19_AGENCY_ACTOR_SCOPE_DENIED' USING ERRCODE='42501';
  END IF;
  IF TG_OP='UPDATE' AND NEW.shift_id IS DISTINCT FROM OLD.shift_id THEN
    RAISE EXCEPTION 'RC19_AGENCY_SHIFT_CHANGE_DENIED' USING ERRCODE='42501';
  END IF;
  IF TG_OP<>'DELETE' THEN
    IF TG_TABLE_NAME='shift_registrations' THEN
      IF TG_OP='INSERT' OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        v_subject:=NEW.user_id;
      END IF;
    ELSIF TG_TABLE_NAME='shift_operational_notes' THEN v_subject:=NEW.affected_user_id;
    ELSIF TG_TABLE_NAME='rc19_staff_incidents' THEN
      v_at:=coalesce(NEW.effective_at,v_at);
      v_subject:=NEW.original_staff_id;
      IF NEW.replacement_staff_id IS NOT NULL AND
        private.rc19_staff_matches_shift(NEW.replacement_staff_id,v_shift,v_at) IS NOT TRUE THEN
        RAISE EXCEPTION 'RC19_AGENCY_CANDIDATE_MEMBERSHIP_REQUIRED' USING ERRCODE='42501';
      END IF;
    END IF;
    IF v_subject IS NOT NULL AND private.rc19_staff_matches_shift(v_subject,v_shift,v_at) IS NOT TRUE THEN
      RAISE EXCEPTION 'RC19_AGENCY_CANDIDATE_MEMBERSHIP_REQUIRED' USING ERRCODE='42501';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $fn$;

ALTER TABLE public.shifts ADD CONSTRAINT shifts_authoritative_agency_source_check
  CHECK (authoritative_agency_id IS NULL OR execution_source IS NOT DISTINCT FROM 'agency') NOT VALID;
ALTER TABLE public.shifts VALIDATE CONSTRAINT shifts_authoritative_agency_source_check;
CREATE FUNCTION private.rc19_guard_external_membership() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
  IF NEW.status='active' THEN
    PERFORM 1 FROM public.business_users WHERE id=NEW.business_user_id
      AND workforce_source IS DISTINCT FROM 'internal' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'INTERNAL_STAFF_MEMBERSHIP_DENIED' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER rc19_guard_external_membership BEFORE INSERT OR UPDATE
  ON private.rc19_business_user_agency_memberships FOR EACH ROW EXECUTE FUNCTION private.rc19_guard_external_membership();

CREATE OR REPLACE FUNCTION private.rc19_assert_swap_agency_scope(p_business_user_id text,p_shift_id text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_agency uuid; v_source text; v_member uuid;
BEGIN
  SELECT authoritative_agency_id,execution_source INTO v_agency,v_source
    FROM public.shifts WHERE id=p_shift_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'RC19_AGENCY_SCOPE_UNRESOLVED' USING ERRCODE='42501'; END IF;
  IF v_source='internal' AND v_agency IS NULL THEN
    IF private.rc19_staff_matches_shift(p_business_user_id,p_shift_id,statement_timestamp()) IS NOT TRUE THEN
      RAISE EXCEPTION 'RC19_AGENCY_MEMBERSHIP_REQUIRED' USING ERRCODE='42501';
    END IF;
    PERFORM 1 FROM public.business_users WHERE id=p_business_user_id FOR SHARE;
    RETURN;
  END IF;
  IF v_source IS DISTINCT FROM 'agency' OR v_agency IS NULL THEN
    RAISE EXCEPTION 'RC19_AGENCY_SCOPE_UNRESOLVED' USING ERRCODE='42501';
  END IF;
  SELECT m.id INTO v_member FROM private.rc19_business_user_agency_memberships m
    JOIN private.rc19_agencies a ON a.id=m.agency_id
    JOIN public.business_users u ON u.id=m.business_user_id
    WHERE m.business_user_id=p_business_user_id AND m.agency_id=v_agency AND m.status='active'
      AND m.effective_from<=statement_timestamp() AND (m.effective_until IS NULL OR statement_timestamp()<m.effective_until)
      AND a.is_active AND u.status='active' AND u.account_status='active'
      AND u.deleted_at IS NULL AND u.archived_at IS NULL
    FOR SHARE OF m,a,u;
  IF v_member IS NULL THEN RAISE EXCEPTION 'RC19_AGENCY_MEMBERSHIP_REQUIRED' USING ERRCODE='42501'; END IF;
END $fn$;
CREATE OR REPLACE FUNCTION public.rc19_workforce_incident_monthly_v2(
  p_month date,
  p_staff_id text DEFAULT NULL,
  p_brand_id text DEFAULT NULL,
  p_role text DEFAULT NULL,
  p_agency_id uuid DEFAULT NULL,
  p_platform_id text DEFAULT NULL,
  p_review_state text DEFAULT NULL,
  p_incident_type text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor text := private.current_business_user_id();
  v_permission text := private.current_system_permission();
  v_staff_id text := p_staff_id;
  v_result jsonb;
BEGIN
  IF v_actor IS NULL OR NOT private.current_business_user_is_active() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'WORKFORCE_ACTOR_NOT_AUTHORIZED';
  END IF;
  IF p_month IS NULL OR date_trunc('month', p_month)::date <> p_month THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'WORKFORCE_MONTH_INVALID';
  END IF;
  IF p_role IS NOT NULL AND p_role NOT IN ('host', 'support', 'technical') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'WORKFORCE_ROLE_INVALID';
  END IF;
  IF p_review_state IS NOT NULL AND p_review_state NOT IN ('pending', 'confirmed', 'rejected', 'corrected') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'WORKFORCE_REVIEW_STATE_INVALID';
  END IF;
  IF p_incident_type IS NOT NULL AND p_incident_type NOT IN (
    'skip', 'absent', 'authorized_absence', 'late', 'early_leave',
    'approved_pass', 'approved_swap', 'planned_reassignment', 'other'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'WORKFORCE_INCIDENT_TYPE_INVALID';
  END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
     OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'WORKFORCE_PAGE_INVALID';
  END IF;

  IF v_permission = 'member' THEN
    IF p_staff_id IS NOT NULL AND p_staff_id <> v_actor THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'WORKFORCE_SELF_SCOPE_REQUIRED';
    END IF;
    v_staff_id := v_actor;
  ELSIF v_permission = 'admin' THEN
    IF NOT public.rbac01_effective_permission('workforce.read') THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'WORKFORCE_READ_REQUIRED';
    END IF;
  ELSIF v_permission = 'leader' THEN
    IF p_brand_id IS NOT NULL
       AND NOT private.rc19_has_leader_brand_scope(p_brand_id, 'workforce.read') THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'WORKFORCE_BRAND_SCOPE_REQUIRED';
    END IF;
    IF p_agency_id IS NOT NULL
       AND NOT private.rc19_has_active_agency_membership(v_actor, p_agency_id)
       AND NOT public.rc19_current_workforce_internal_allowed() THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'WORKFORCE_AGENCY_SCOPE_REQUIRED';
    END IF;
  ELSE
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'WORKFORCE_ACTOR_NOT_AUTHORIZED';
  END IF;

  WITH scoped AS MATERIALIZED (
    SELECT i.id AS incident_id,
           i.original_staff_id AS staff_id,
           i.shift_id,
           i.staffing_segment_id,
           i.operational_role,
           i.business_date,
           i.incident_type,
           i.review_state,
           i.verified_late_minutes,
           i.version,
           s.brand_id
    FROM private.rc19_staff_incidents AS i
    JOIN public.shifts AS s ON s.id = i.shift_id
    WHERE i.business_date >= p_month
      AND i.business_date < (p_month + interval '1 month')::date
      AND (v_staff_id IS NULL OR i.original_staff_id = v_staff_id)
      AND (p_brand_id IS NULL OR s.brand_id = p_brand_id)
      AND (p_role IS NULL OR i.operational_role = p_role)
      AND (p_agency_id IS NULL OR s.authoritative_agency_id = p_agency_id)
      AND (p_platform_id IS NULL OR s.platform_id = p_platform_id)
      AND (p_review_state IS NULL OR i.review_state = p_review_state)
      AND (p_incident_type IS NULL OR i.incident_type = p_incident_type)
      AND (
        (v_permission = 'admin' AND public.rbac01_effective_permission('workforce.read'))
        OR (v_permission = 'leader'
            AND private.rc19_has_leader_brand_scope(s.brand_id, 'workforce.read')
            AND private.rc19_actor_matches_shift_source(v_actor, s.id, statement_timestamp()))
        OR (v_permission = 'member' AND i.original_staff_id = v_actor)
      )
  ), per_staff AS (
    SELECT staff_id,
      count(*)::integer AS incident_count,
      count(DISTINCT shift_id)::integer AS distinct_shift_count,
      count(*) FILTER (WHERE review_state = 'pending')::integer AS pending_count,
      count(*) FILTER (WHERE review_state = 'confirmed')::integer AS confirmed_count,
      count(*) FILTER (WHERE review_state = 'rejected')::integer AS rejected_count,
      count(*) FILTER (WHERE review_state = 'corrected')::integer AS corrected_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'skip')::integer AS confirmed_skip_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'absent')::integer AS confirmed_absent_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'authorized_absence')::integer AS confirmed_authorized_absence_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'late')::integer AS confirmed_late_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'early_leave')::integer AS confirmed_early_leave_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'approved_pass')::integer AS approved_pass_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'approved_swap')::integer AS approved_swap_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'planned_reassignment')::integer AS confirmed_planned_reassignment_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'other')::integer AS confirmed_other_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'late' AND verified_late_minutes IS NULL)::integer AS unknown_late_minutes_count,
      coalesce(sum(verified_late_minutes) FILTER (
        WHERE review_state = 'confirmed' AND incident_type = 'late' AND verified_late_minutes IS NOT NULL
      ), 0)::integer AS verified_late_minutes_total
    FROM scoped
    GROUP BY staff_id
  ), global_summary AS (
    SELECT count(*) FILTER (WHERE review_state = 'pending')::integer AS pending_count,
      count(*) FILTER (WHERE review_state = 'confirmed')::integer AS confirmed_count,
      count(*) FILTER (WHERE review_state = 'rejected')::integer AS rejected_count,
      count(*) FILTER (WHERE review_state = 'corrected')::integer AS corrected_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'skip')::integer AS confirmed_skip_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'absent')::integer AS confirmed_absent_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'authorized_absence')::integer AS confirmed_authorized_absence_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'late')::integer AS confirmed_late_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'early_leave')::integer AS confirmed_early_leave_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'approved_pass')::integer AS approved_pass_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'approved_swap')::integer AS approved_swap_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'planned_reassignment')::integer AS confirmed_planned_reassignment_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'other')::integer AS confirmed_other_count,
      count(*) FILTER (WHERE review_state = 'confirmed' AND incident_type = 'late' AND verified_late_minutes IS NULL)::integer AS unknown_late_minutes_count,
      coalesce(sum(verified_late_minutes) FILTER (
        WHERE review_state = 'confirmed' AND incident_type = 'late' AND verified_late_minutes IS NOT NULL
      ), 0)::integer AS verified_late_minutes_total
    FROM scoped
  ), paged AS (
    SELECT * FROM scoped
    ORDER BY business_date DESC, shift_id, incident_id
    LIMIT p_limit OFFSET p_offset
  ), details AS (
    SELECT staff_id,
      jsonb_agg(jsonb_build_object(
        'incidentId', incident_id,
        'shiftId', shift_id,
        'staffingSegmentId', staffing_segment_id,
        'role', operational_role,
        'businessDate', business_date,
        'type', incident_type,
        'reviewState', review_state,
        'verifiedLateMinutes', CASE
          WHEN review_state = 'confirmed' AND incident_type = 'late'
            THEN verified_late_minutes
          ELSE NULL
        END,
        'version', version
      ) ORDER BY business_date, shift_id, incident_id) AS items
    FROM paged
    GROUP BY staff_id
  )
  SELECT jsonb_build_object(
    'month', to_char(p_month, 'YYYY-MM'),
    'timezone', 'Asia/Ho_Chi_Minh',
    'pageLimit', p_limit,
    'pageOffset', p_offset,
    'totalIncidents', coalesce((SELECT sum(incident_count) FROM per_staff), 0),
    'totalDistinctShifts', (SELECT count(DISTINCT shift_id)::integer FROM scoped),
    'totalDistinctStaff', (SELECT count(DISTINCT staff_id)::integer FROM scoped),
    'summary', (SELECT jsonb_build_object(
      'pendingCount', pending_count,
      'confirmedCount', confirmed_count,
      'rejectedCount', rejected_count,
      'correctedCount', corrected_count,
      'confirmedSkipCount', confirmed_skip_count,
      'confirmedAbsentCount', confirmed_absent_count,
      'confirmedAuthorizedAbsenceCount', confirmed_authorized_absence_count,
      'confirmedLateCount', confirmed_late_count,
      'confirmedEarlyLeaveCount', confirmed_early_leave_count,
      'approvedPassCount', approved_pass_count,
      'approvedSwapCount', approved_swap_count,
      'confirmedPlannedReassignmentCount', confirmed_planned_reassignment_count,
      'confirmedOtherCount', confirmed_other_count,
      'unknownLateMinutesCount', unknown_late_minutes_count,
      'verifiedLateMinutesTotal', verified_late_minutes_total
    ) FROM global_summary),
    'staff', coalesce((
      SELECT jsonb_agg(to_jsonb(per_staff) || jsonb_build_object('items', coalesce(details.items, '[]'::jsonb))
                       ORDER BY per_staff.staff_id)
      FROM per_staff LEFT JOIN details USING (staff_id)
    ), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$function$;
CREATE OR REPLACE FUNCTION public.rc19_staff_incident_history_v1(
  p_staff_id text, p_limit integer DEFAULT 100,
  p_before_date date DEFAULT NULL, p_before_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_actor text := private.current_business_user_id();
  v_permission text := private.current_system_permission();
  v_result jsonb;
BEGIN
  IF v_actor IS NULL OR NOT private.current_business_user_is_active() THEN
    RAISE EXCEPTION 'WORKFORCE_ACTOR_NOT_AUTHORIZED' USING ERRCODE='42501';
  END IF;
  IF p_staff_id IS NULL OR btrim(p_staff_id)='' OR length(p_staff_id)>128
    OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
    OR (p_before_date IS NULL) <> (p_before_id IS NULL) THEN
    RAISE EXCEPTION 'INCIDENT_HISTORY_QUERY_INVALID' USING ERRCODE='22023';
  END IF;
  IF v_permission='member' THEN
    IF p_staff_id <> v_actor THEN
      RAISE EXCEPTION 'WORKFORCE_SELF_SCOPE_REQUIRED' USING ERRCODE='42501';
    END IF;
  ELSIF v_permission='admin' THEN
    IF NOT public.rbac01_effective_permission('workforce.read') THEN
      RAISE EXCEPTION 'WORKFORCE_READ_REQUIRED' USING ERRCODE='42501';
    END IF;
  ELSIF v_permission IS DISTINCT FROM 'leader' THEN
    RAISE EXCEPTION 'WORKFORCE_ACTOR_NOT_AUTHORIZED' USING ERRCODE='42501';
  END IF;

  WITH authorized AS MATERIALIZED (
    SELECT i.id, i.business_date,
      jsonb_build_object(
        'id',i.id,'shift_id',i.shift_id,'shift_title',s.title,
        'business_date',i.business_date,'brand_id',s.brand_id,'brand_name',b.name,
        'agency_id',s.authoritative_agency_id,'platform',p.name,
        'staffing_segment_id',i.staffing_segment_id,
        'original_registration_id',i.original_registration_id,'original_staff_id',i.original_staff_id,
        'original_staff_name',u.full_name,'replacement_registration_id',i.replacement_registration_id,
        'replacement_staff_id',i.replacement_staff_id,'replacement_staff_name',ru.full_name,
        'role',i.operational_role,'incident_type',i.incident_type,'review_state',i.review_state,
        'verified_late_minutes',CASE WHEN i.incident_type='late' AND i.review_state='confirmed' THEN i.verified_late_minutes ELSE NULL END,
        'reason',i.reason,'version',i.version,'created_at',i.created_at,'updated_at',i.updated_at
      ) AS item
    FROM private.rc19_staff_incidents i
    JOIN public.shifts s ON s.id=i.shift_id
    LEFT JOIN public.brands b ON b.id=s.brand_id
    LEFT JOIN public.platforms p ON p.id=s.platform_id
    JOIN public.business_users u ON u.id=i.original_staff_id
    LEFT JOIN public.business_users ru ON ru.id=i.replacement_staff_id
    WHERE i.original_staff_id=p_staff_id
      AND (p_before_date IS NULL OR (i.business_date,i.id)<(p_before_date,p_before_id))
      AND (v_permission IN ('admin','member') OR
        (v_permission='leader'
         AND private.rc19_has_leader_brand_scope(s.brand_id,'workforce.read')
         AND private.rc19_actor_matches_shift_source(v_actor,s.id,statement_timestamp())))
    ORDER BY i.business_date DESC,i.id DESC
    LIMIT p_limit+1
  ), page AS (
    SELECT * FROM authorized ORDER BY business_date DESC,id DESC LIMIT p_limit
  )
  SELECT jsonb_build_object(
    'items',coalesce((SELECT jsonb_agg(item ORDER BY business_date DESC,id DESC) FROM page),'[]'::jsonb),
    'has_more',(SELECT count(*) FROM authorized)>p_limit
  ) INTO v_result;
  RETURN v_result;
END;
$function$;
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
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INCIDENT_SHIFT_SCOPE_DENIED' USING ERRCODE='42501';
  END IF;
  IF v_permission='leader' AND (
    NOT private.rc19_has_leader_brand_scope(v_shift.brand_id,'shifts.manage')
    OR NOT private.rc19_has_leader_brand_scope(v_shift.brand_id,'workforce.read')
    OR NOT private.rc19_actor_matches_shift_source(v_actor,v_shift.id,statement_timestamp())) THEN
    RAISE EXCEPTION 'INCIDENT_SHIFT_SCOPE_DENIED' USING ERRCODE='42501';
  END IF;
  IF private.rc19_actor_matches_shift_source(v_actor,v_shift.id,statement_timestamp()) IS NOT TRUE THEN
    RAISE EXCEPTION 'INCIDENT_SHIFT_SCOPE_DENIED' USING ERRCODE='42501';
  END IF;
  RETURN v_actor;
END;
$function$;
CREATE OR REPLACE FUNCTION public.search_staffing_candidates(
  p_shift_id text,
  p_role text,
  p_search text DEFAULT '',
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id text;
  actor_role text;
  target_shift public.shifts;
  normalized_search text;
  result jsonb;
BEGIN
  actor_id := private.require_shift_actor(true);
  actor_role := private.current_system_permission();

  IF NOT private.rbac_has_permission('shifts.assign_staff') THEN
    RAISE EXCEPTION 'RBAC_PERMISSION_DENIED' USING ERRCODE = '42501';
  END IF;
  IF actor_role NOT IN ('admin', 'leader') THEN
    RAISE EXCEPTION 'OPERATION_NOT_ALLOWED' USING ERRCODE = '42501';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('host', 'support', 'technical') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'OPERATIONAL_ROLE_INVALID';
  END IF;
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 50
    OR p_offset IS NULL OR p_offset < 0 OR p_offset > 10000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'PAGINATION_INVALID';
  END IF;
  IF pg_catalog.length(coalesce(p_search, '')) > 100 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'SEARCH_TOO_LONG';
  END IF;

  SELECT s.* INTO target_shift
  FROM public.shifts AS s
  WHERE s.id = p_shift_id
    AND s.deleted_at IS NULL
    AND s.archived_at IS NULL
    AND (
      actor_role = 'admin'
      OR (actor_role = 'leader'
        AND private.rc19_has_any_leader_brand_scope(s.brand_id, ARRAY['shifts.manage']::text[]))
    );
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SHIFT_NOT_FOUND';
  END IF;
  IF (target_shift.execution_source='internal' AND target_shift.authoritative_agency_id IS NULL
    OR target_shift.execution_source='agency' AND target_shift.authoritative_agency_id IS NOT NULL) IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'SHIFT_AGENCY_NOT_CONFIGURED';
  END IF;
  IF actor_role = 'leader'
    AND NOT private.rc19_actor_has_shift_agency_scope(actor_id, p_shift_id, statement_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'AGENCY_SCOPE_REQUIRED';
  END IF;

  normalized_search := pg_catalog.lower(pg_catalog.btrim(coalesce(p_search, '')));

  WITH eligible AS MATERIALIZED (
    SELECT u.id AS user_id, u.full_name
    FROM public.business_users AS u
    WHERE u.status = 'active'
      AND u.account_status = 'active'
      AND u.archived_at IS NULL
      AND u.deleted_at IS NULL
      AND u.operational_roles @> ARRAY[p_role]::text[]
      AND private.rc19_staff_matches_shift(u.id,target_shift.id,statement_timestamp())
      AND (normalized_search = '' OR pg_catalog.strpos(pg_catalog.lower(u.full_name), normalized_search) > 0)
  ), paged_users AS MATERIALIZED (
    SELECT user_id, full_name FROM eligible
    ORDER BY pg_catalog.lower(full_name), user_id
    LIMIT p_limit OFFSET p_offset
  ), availability_rows AS (
    SELECT e.user_id, e.full_name,
      CASE
        WHEN EXISTS (
          SELECT 1 FROM public.shift_registrations AS same_shift
          WHERE same_shift.shift_id = target_shift.id
            AND same_shift.user_id = e.user_id
            AND same_shift.status IN ('pending', 'approved', 'manually_assigned')
            AND (same_shift.operational_role = p_role OR NOT target_shift.allow_multi_role)
        ) THEN 'already_on_shift'
        WHEN EXISTS (
          SELECT 1
          FROM public.shift_registrations AS r
          JOIN public.shifts AS other_shift ON other_shift.id = r.shift_id
          WHERE r.user_id = e.user_id
            AND r.shift_id <> target_shift.id
            AND r.status IN ('pending', 'approved', 'manually_assigned')
            AND other_shift.deleted_at IS NULL
            AND other_shift.archived_at IS NULL
            AND other_shift.status <> 'cancelled'
            AND other_shift.start_at < target_shift.end_at
            AND other_shift.end_at > target_shift.start_at
        ) THEN 'conflict'
        ELSE 'available'
      END AS availability
    FROM paged_users AS e
  )
  SELECT pg_catalog.jsonb_build_object(
    'total', (SELECT count(*) FROM eligible),
    'items', coalesce((
      SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(availability_rows)
        ORDER BY pg_catalog.lower(availability_rows.full_name), availability_rows.user_id)
      FROM availability_rows
    ), '[]'::jsonb)
  ) INTO result;

  RETURN result;
END;
$$;
CREATE OR REPLACE FUNCTION public.search_staffing_candidates(
  p_shift_id text,
  p_role text,
  p_search text,
  p_limit integer,
  p_offset integer,
  p_staffing_segment_id text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  target_shift public.shifts;
  normalized_search text;
  target_segment public.shift_staffing_segments;
  result jsonb;
begin
  -- A SECURITY DEFINER read is narrowly scoped to active Leader/Admin business identity.
  perform private.require_shift_actor(true);

  if p_role is null or p_role not in ('host', 'support', 'technical') then
    raise exception using errcode = '22023', message = 'OPERATIONAL_ROLE_INVALID';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50
    or p_offset is null or p_offset < 0 or p_offset > 10000 then
    raise exception using errcode = '22023', message = 'PAGINATION_INVALID';
  end if;
  if pg_catalog.length(coalesce(p_search, '')) > 100 then
    raise exception using errcode = '22023', message = 'SEARCH_TOO_LONG';
  end if;

  select * into target_shift
  from public.shifts as s
  where s.id = p_shift_id and s.deleted_at is null and s.archived_at is null;
  if not found then
    raise exception using errcode = 'P0001', message = 'SHIFT_NOT_FOUND';
  end if;
  select * into target_segment from public.shift_staffing_segments
    where id=p_staffing_segment_id and shift_id=p_shift_id;
  if not found then raise exception using errcode='23503', message='STAFFING_SEGMENT_SHIFT_MISMATCH'; end if;
  if private.current_system_permission()='leader' and not private.rc19_has_any_leader_brand_scope(
    target_shift.brand_id,array['shifts.manage']::text[]) then
    raise exception using errcode='42501', message='LEADER_BRAND_SCOPE_REQUIRED';
  end if;
  if (target_shift.execution_source='internal' and target_shift.authoritative_agency_id is null
    or target_shift.execution_source='agency' and target_shift.authoritative_agency_id is not null) is not true then
    raise exception using errcode='23514', message='SHIFT_AGENCY_NOT_CONFIGURED';
  end if;
  if private.current_system_permission()<>'admin' and not private.rc19_actor_has_shift_agency_scope(private.require_shift_actor(true),p_shift_id,statement_timestamp()) then
    raise exception using errcode='42501', message='AGENCY_SCOPE_REQUIRED';
  end if;
  normalized_search := pg_catalog.lower(pg_catalog.btrim(coalesce(p_search, '')));

  -- A real total survives even if the requested page is empty. Use literal substring
  -- semantics: '%' and '_' are text, not SQL LIKE wildcards.
  with eligible as materialized (
    select u.id as user_id, u.full_name
    from public.business_users as u
    where u.status = 'active'
      and u.account_status = 'active'
      and u.archived_at is null
      and u.deleted_at is null
      and private.rc19_staff_matches_shift(u.id,target_shift.id,statement_timestamp())
      and u.operational_roles @> array[p_role]::text[]
      and (normalized_search = '' or pg_catalog.strpos(pg_catalog.lower(u.full_name), normalized_search) > 0)
  ), paged_users as materialized (
    select user_id, full_name from eligible
    order by pg_catalog.lower(full_name), user_id
    limit p_limit offset p_offset
  ), availability_rows as (
    select e.user_id, e.full_name,
      case
        when exists (
          select 1 from public.shift_registrations as same_shift
          where same_shift.shift_id = target_shift.id
            and same_shift.user_id = e.user_id
            and same_shift.status in ('pending', 'approved', 'manually_assigned')
            and ((same_shift.operational_role <> p_role and not target_shift.allow_multi_role)
              or (same_shift.operational_role = p_role and (same_shift.staffing_segment_id is null
                or same_shift.staffing_segment_id=p_staffing_segment_id)))
        ) then 'already_on_shift'
        when exists (
          select 1 from public.shift_registrations r
          join public.shift_staffing_segments s on s.id=r.staffing_segment_id and s.shift_id=r.shift_id
          where r.shift_id=p_shift_id and r.user_id=e.user_id and r.operational_role=p_role
            and r.status in ('pending','approved','manually_assigned')
            and s.start_at<target_segment.end_at and s.end_at>target_segment.start_at
        ) then 'conflict'
        when exists (
          select 1
          from public.shift_registrations as r
          join public.shifts as other_shift on other_shift.id = r.shift_id
          where r.user_id = e.user_id
            and r.shift_id <> target_shift.id
            and r.status in ('pending', 'approved', 'manually_assigned')
            and other_shift.deleted_at is null
            and other_shift.archived_at is null
            and other_shift.status <> 'cancelled'
            and other_shift.start_at < target_shift.end_at
            and other_shift.end_at > target_shift.start_at
        ) then 'conflict'
        else 'available'
      end as availability
    from paged_users as e
  )
  select pg_catalog.jsonb_build_object(
    'total', (select count(*) from eligible),
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(availability_rows) order by pg_catalog.lower(availability_rows.full_name), availability_rows.user_id) from availability_rows), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
CREATE OR REPLACE FUNCTION public.get_swap_exchange_candidates_v2(
  p_shift_id text,
  p_role text
) RETURNS TABLE (
  registration_id text,
  user_id text,
  full_name text,
  operational_role text,
  shift_id text,
  staffing_segment_id text,
  segment_index smallint,
  effective_start_at timestamptz,
  effective_end_at timestamptz,
  brand_id text,
  authoritative_agency_id uuid
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor text := private.current_business_user_id();
BEGIN
  IF v_actor IS NULL OR NOT private.current_business_user_is_active() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'AUTHENTICATION_REQUIRED';
  END IF;
  IF p_role IS NULL OR p_role NOT IN ('host', 'support', 'technical') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'SWAP_ROLE_INVALID';
  END IF;
  IF NOT private.can_read_shift(p_shift_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'OPERATION_NOT_ALLOWED';
  END IF;
  PERFORM private.rc19_assert_swap_agency_scope(v_actor, p_shift_id);
  RETURN QUERY
  SELECT registration.id, business_user.id, business_user.full_name,
         registration.operational_role::text,
         shift.id, registration.staffing_segment_id, segment.segment_index,
         coalesce(segment.start_at, shift.start_at), coalesce(segment.end_at, shift.end_at),
         shift.brand_id, shift.authoritative_agency_id
  FROM public.shift_registrations AS registration
  JOIN public.shifts AS shift ON shift.id = registration.shift_id
  JOIN public.business_users AS business_user ON business_user.id = registration.user_id
  LEFT JOIN public.shift_staffing_segments AS segment
    ON segment.id = registration.staffing_segment_id AND segment.shift_id = registration.shift_id
  WHERE shift.id = p_shift_id AND shift.status IN ('scheduled', 'preparing')
    AND shift.start_at > statement_timestamp()
    AND shift.archived_at IS NULL AND shift.deleted_at IS NULL
    AND registration.operational_role::text = p_role
    AND registration.status IN ('approved', 'manually_assigned')
    AND business_user.id <> v_actor AND business_user.status = 'active'
    AND business_user.account_status = 'active'
    AND business_user.archived_at IS NULL AND business_user.deleted_at IS NULL
    AND private.rc19_staff_matches_shift(business_user.id,shift.id,statement_timestamp())
    AND (registration.staffing_segment_id IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM public.shift_staffing_segments AS any_segment
      WHERE any_segment.shift_id = shift.id
    ))
  ORDER BY segment.segment_index NULLS FIRST, coalesce(segment.start_at, shift.start_at),
           business_user.full_name, registration.id;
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
    IF NOT private.rc19_actor_has_shift_agency_scope(actor_id,p_shift_id,statement_timestamp()) THEN
      RETURN false;
    END IF;
    IF p_operation = 'read' THEN
      RETURN private.can_read_shift(p_shift_id);
    END IF;
    RETURN private.rc19_has_leader_brand_scope(target_shift.brand_id, 'shifts.manage');
  END IF;

  IF actor_role = 'member' THEN
    IF NOT private.rc19_actor_has_shift_agency_scope(actor_id,p_shift_id,statement_timestamp()) OR NOT private.can_read_shift(p_shift_id) THEN
      RETURN false;
    END IF;
    RETURN p_operation <> 'delete' OR p_created_by IS NOT DISTINCT FROM actor_id;
  END IF;

  RETURN false;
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
      AND private.rc19_actor_has_shift_agency_scope(actor_id,shift.id,statement_timestamp())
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
      AND private.rc19_actor_has_shift_agency_scope(actor_id,shift.id,statement_timestamp())
  );
END;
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
           AND private.rc19_actor_has_shift_agency_scope(actor_id,shift.id,statement_timestamp())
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
           AND private.rc19_actor_has_shift_agency_scope(actor_id,shift.id,statement_timestamp())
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

REVOKE ALL ON FUNCTION private.rc19_staff_matches_shift(text,text,timestamptz),
  private.rc19_actor_matches_shift_source(text,text,timestamptz), private.rc19_guard_external_membership()
  FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.rc19_current_workforce_shift_allowed(p_shift_id text,p_scope_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
  SELECT p_scope_key IN ('workforce.read','staff.manage')
    AND private.current_business_user_is_active() IS TRUE
    AND EXISTS (SELECT 1 FROM public.shifts s WHERE s.id=p_shift_id
      AND s.deleted_at IS NULL AND s.archived_at IS NULL
      AND private.rc19_has_leader_brand_scope(s.brand_id,p_scope_key)
      AND private.rc19_actor_matches_shift_source(private.current_business_user_id(),s.id,statement_timestamp()));
$fn$;
REVOKE ALL ON FUNCTION public.rc19_current_workforce_shift_allowed(text,text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.rc19_current_workforce_shift_allowed(text,text) TO authenticated;
CREATE FUNCTION public.rc19_current_workforce_cancelled_shift_ids()
RETURNS SETOF text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
  SELECT s.id FROM public.shifts s WHERE s.status='cancelled'
    AND public.rc19_current_workforce_shift_allowed(s.id,'staff.manage') IS TRUE;
$fn$;
REVOKE ALL ON FUNCTION public.rc19_current_workforce_cancelled_shift_ids() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.rc19_current_workforce_cancelled_shift_ids() TO authenticated;
NOTIFY pgrst,'reload schema';
