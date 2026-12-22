-- Explicit, audited provisioning. No Agency is inferred or seeded by this migration.
CREATE TABLE private.rc19_shift_agency_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id text NOT NULL REFERENCES public.shifts(id) ON DELETE RESTRICT,
  agency_id uuid NOT NULL REFERENCES private.rc19_agencies(id) ON DELETE RESTRICT,
  actor_id text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  source_reference text NOT NULL,
  source_version text NOT NULL,
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  UNIQUE (shift_id, agency_id)
);
ALTER TABLE private.rc19_shift_agency_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.rc19_shift_agency_events FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER rc19_shift_agency_events_immutable BEFORE UPDATE OR DELETE ON private.rc19_shift_agency_events
  FOR EACH ROW EXECUTE FUNCTION private.rc19_reject_agency_membership_event_mutation();

CREATE TABLE private.rc19_agency_directory_events (
  agency_id uuid PRIMARY KEY REFERENCES private.rc19_agencies(id) ON DELETE RESTRICT,
  actor_id text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  source_record_key text NOT NULL,
  source_version text NOT NULL,
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
ALTER TABLE private.rc19_agency_directory_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.rc19_agency_directory_events FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER rc19_agency_directory_events_immutable BEFORE UPDATE OR DELETE ON private.rc19_agency_directory_events
  FOR EACH ROW EXECUTE FUNCTION private.rc19_reject_agency_membership_event_mutation();

CREATE FUNCTION public.rc19_admin_agency_catalog() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF private.current_business_user_is_active() IS NOT TRUE OR private.current_system_permission() IS DISTINCT FROM 'admin'
    OR public.rbac01_effective_permission('staff.manage') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='ACTOR_NOT_AUTHORIZED';
  END IF;
  RETURN jsonb_build_object(
    'agencies', coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.display_name) FROM private.rc19_agencies a), '[]'::jsonb),
    'memberships', coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.created_at DESC) FROM private.rc19_business_user_agency_memberships m), '[]'::jsonb));
END $fn$;
REVOKE ALL ON FUNCTION public.rc19_admin_agency_catalog() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rc19_admin_agency_catalog() TO authenticated;

CREATE FUNCTION public.rc19_admin_agency_provision(p_action text, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE
  actor text := private.current_business_user_id();
  agency uuid;
  member uuid;
  shift_version integer;
  result jsonb;
  src text := btrim(p_input->>'sourceSystem');
  ver text := btrim(p_input->>'sourceVersion');
  sha text := p_input->>'sourceSha256';
  ref text := btrim(p_input->>'sourceRecordKey');
BEGIN
  IF actor IS NULL OR private.current_business_user_is_active() IS NOT TRUE
    OR private.current_system_permission() IS DISTINCT FROM 'admin'
    OR public.rbac01_effective_permission('staff.manage') IS NOT TRUE THEN
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='ACTOR_NOT_AUTHORIZED';
  END IF;
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' OR src IS NULL OR length(src) NOT BETWEEN 1 AND 100
    OR ver IS NULL OR length(ver) NOT BETWEEN 1 AND 200 OR ref IS NULL OR length(ref) NOT BETWEEN 1 AND 250
    OR sha IS NULL OR sha !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='AGENCY_PROVENANCE_REQUIRED';
  END IF;
  IF p_action = 'create_agency' THEN
    INSERT INTO private.rc19_agencies(source_system, authoritative_key, display_name, source_version, source_snapshot_sha256)
    VALUES(src, btrim(p_input->>'agencyKey'), btrim(p_input->>'displayName'), ver, sha)
    RETURNING to_jsonb(rc19_agencies.*) INTO result;
    INSERT INTO private.rc19_agency_directory_events(agency_id,actor_id,source_record_key,source_version,source_sha256)
      VALUES((result->>'id')::uuid,actor,ref,ver,sha);
  ELSIF p_action = 'create_membership' THEN
    SELECT id INTO agency FROM private.rc19_agencies WHERE source_system=src AND authoritative_key=p_input->>'agencyKey' AND is_active FOR SHARE;
    IF agency IS NULL OR NOT EXISTS (SELECT 1 FROM public.business_users WHERE id=p_input->>'businessUserId'
      AND status='active' AND account_status='active' AND deleted_at IS NULL AND archived_at IS NULL) THEN
      RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='AGENCY_OR_USER_INACTIVE';
    END IF;
    INSERT INTO private.rc19_business_user_agency_memberships(business_user_id,agency_id,effective_from,effective_until,status,
      source_system,source_user_key,source_agency_key,source_record_key,source_version,source_snapshot_sha256)
    VALUES(p_input->>'businessUserId',agency,(p_input->>'effectiveFrom')::timestamptz,(p_input->>'effectiveUntil')::timestamptz,'active',
      src,p_input->>'userKey',p_input->>'agencyKey',ref,ver,sha)
    RETURNING to_jsonb(rc19_business_user_agency_memberships.*) INTO result;
  ELSIF p_action = 'revoke_membership' THEN
    member := (p_input->>'membershipId')::uuid;
    UPDATE private.rc19_business_user_agency_memberships SET status='revoked',revoked_at=statement_timestamp(),
      effective_until=greatest(effective_from + interval '1 microsecond', least(coalesce(effective_until,'infinity'),statement_timestamp())),
      source_system=src,source_record_key=ref,source_version=ver,source_snapshot_sha256=sha,
      version=version+1,updated_at=statement_timestamp()
    WHERE id=member AND status='active' AND version=(p_input->>'version')::integer
    RETURNING to_jsonb(rc19_business_user_agency_memberships.*) INTO result;
    IF result IS NULL THEN RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='AGENCY_MEMBERSHIP_VERSION_CONFLICT'; END IF;
  ELSIF p_action = 'assign_shift' THEN
    IF public.rbac01_effective_permission('shifts.assign_staff') IS NOT TRUE THEN
      RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='ACTOR_NOT_AUTHORIZED';
    END IF;
    SELECT id INTO agency FROM private.rc19_agencies WHERE source_system=src AND authoritative_key=p_input->>'agencyKey' AND is_active FOR SHARE;
    SELECT version INTO shift_version FROM public.shifts WHERE id=p_input->>'shiftId' AND deleted_at IS NULL
      AND archived_at IS NULL AND authoritative_agency_id IS NULL FOR UPDATE;
    IF agency IS NULL OR shift_version IS NULL OR shift_version IS DISTINCT FROM (p_input->>'version')::integer THEN
      RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='AGENCY_SHIFT_PRECONDITION_FAILED';
    END IF;
    UPDATE public.shifts SET authoritative_agency_id=agency, version=version+1, updated_at=statement_timestamp(), updated_by=actor
      WHERE id=p_input->>'shiftId';
    INSERT INTO private.rc19_shift_agency_events(shift_id,agency_id,actor_id,source_reference,source_version,source_sha256)
      VALUES(p_input->>'shiftId',agency,actor,ref,ver,sha) RETURNING to_jsonb(rc19_shift_agency_events.*) INTO result;
  ELSE
    RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='AGENCY_ACTION_INVALID';
  END IF;
  RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.rc19_admin_agency_provision(text,jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rc19_admin_agency_provision(text,jsonb) TO authenticated;
