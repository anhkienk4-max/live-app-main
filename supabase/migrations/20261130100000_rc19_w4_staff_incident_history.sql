BEGIN;

-- Read-only original-subject history. Keep the same authorization boundary as monthly v2.
CREATE FUNCTION public.rc19_staff_incident_history_v1(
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
         AND private.rc19_has_active_agency_membership(v_actor,s.authoritative_agency_id)))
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
ALTER FUNCTION public.rc19_staff_incident_history_v1(text,integer,date,uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.rc19_staff_incident_history_v1(text,integer,date,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.rc19_staff_incident_history_v1(text,integer,date,uuid) TO authenticated;
COMMENT ON FUNCTION public.rc19_staff_incident_history_v1(text,integer,date,uuid) IS
  'Original-subject incident history; actor-bound Brand/Agency/self scope, stable descending keyset, no evidence references or mutation.';
COMMIT;
