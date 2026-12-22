\set ON_ERROR_STOP on
BEGIN;
DO $guard$ BEGIN
  IF current_database() <> 'rc19_internal_scope_rehearsal_20261219' OR current_setting('server_version_num')::int / 10000 <> 17 THEN
    RAISE EXCEPTION 'DISPOSABLE_PG17_REQUIRED';
  END IF;
END $guard$;
-- The schema-only rehearsal clone has no RBAC catalog rows. Seed the canonical
-- staff.manage entry from 20261104085945 for this rollback-only test.
INSERT INTO private.rbac_permission_catalog
  (permission,legacy_defaults,hard_restricted,role_override_roles,account_override_roles,account_allow_roles)
VALUES ('staff.manage','{"member":false,"leader":false,"admin":true}',true,'{}','{}','{}')
ON CONFLICT (permission) DO NOTHING;
INSERT INTO public.brands(id,name) VALUES ('scope-brand-a','Fixture A'),('scope-brand-b','Fixture B');
INSERT INTO public.platforms(id,name) VALUES ('scope-platform','Fixture');
INSERT INTO public.system_settings DEFAULT VALUES;
INSERT INTO auth.users(id) VALUES ('20000000-0000-4000-8000-000000000001');
INSERT INTO auth.users(id) VALUES ('20000000-0000-4000-8000-000000000002');
INSERT INTO public.business_users(id,email,full_name,status,account_status,system_permission,role,workforce_source)
VALUES ('scope-leader','scope-leader@example.invalid','Leader','active','active','leader','leader',NULL),
 ('scope-admin','scope-admin@example.invalid','Admin','active','active','admin','admin',NULL),
 ('scope-unclassified','scope-unclassified@example.invalid','Unclassified','active','active','member','staff',NULL),
 ('scope-internal','scope-internal@example.invalid','Internal','active','active','member','staff','internal'),
 ('scope-external','scope-external@example.invalid','External','active','active','member','staff','agency'),
 ('scope-other','scope-other@example.invalid','Other','active','active','member','staff','agency'),
 ('scope-expired','scope-expired@example.invalid','Expired Agency Member','active','active','member','staff','agency');
UPDATE public.business_users SET auth_user_id='20000000-0000-4000-8000-000000000001' WHERE id='scope-leader';
UPDATE public.business_users SET auth_user_id='20000000-0000-4000-8000-000000000002' WHERE id='scope-admin';
UPDATE public.business_users SET operational_roles=ARRAY['host']::text[] WHERE id='scope-unclassified';
INSERT INTO auth.users(id) VALUES ('20000000-0000-4000-8000-000000000003');
UPDATE public.business_users SET auth_user_id='20000000-0000-4000-8000-000000000003' WHERE id='scope-unclassified';
INSERT INTO public.rc19_leader_brand_scopes(leader_business_user_id,brand_id,scope_key,status,valid_from,version,granted_by,updated_by)
VALUES ('scope-leader','scope-brand-a','workforce.read','active','2020-01-01',1,'scope-leader','scope-leader'),
 ('scope-leader','scope-brand-a','shifts.manage','active','2020-01-01',1,'scope-leader','scope-leader');
INSERT INTO private.rc19_agencies(id,source_system,authoritative_key,display_name,source_version,source_snapshot_sha256)
VALUES ('10000000-0000-4000-8000-000000000001','fixture','a','A','v1',repeat('a',64)),
 ('10000000-0000-4000-8000-000000000002','fixture','b','B','v1',repeat('b',64));
INSERT INTO private.rc19_business_user_agency_memberships(business_user_id,agency_id,effective_from,effective_until,status,
 source_system,source_user_key,source_agency_key,source_record_key,source_version,source_snapshot_sha256)
VALUES ('scope-external','10000000-0000-4000-8000-000000000001','2020-01-01',NULL,'active','fixture','u1','a','m1','v1',repeat('a',64)),
 ('scope-other','10000000-0000-4000-8000-000000000002','2020-01-01',NULL,'active','fixture','u2','b','m2','v1',repeat('b',64)),
 ('scope-expired','10000000-0000-4000-8000-000000000001','2020-01-01','2020-02-01','active','fixture','u3','a','m3','v1',repeat('c',64));
INSERT INTO public.shifts(id,date,start_time,end_time,start_at,end_at,end_date,crosses_midnight,duration_minutes,
 brand_id,platform_id,registration_cutoff_at,execution_source,authoritative_agency_id)
VALUES ('scope-int',current_date+2,'09:00','10:00',statement_timestamp()+interval '2 days',statement_timestamp()+interval '2 days 1 hour',current_date+2,false,60,'scope-brand-a','scope-platform',statement_timestamp()+interval '1 day','internal',NULL),
 ('scope-ext',current_date+3,'09:00','10:00',statement_timestamp()+interval '3 days',statement_timestamp()+interval '3 days 1 hour',current_date+3,false,60,'scope-brand-a','scope-platform',statement_timestamp()+interval '2 days','agency','10000000-0000-4000-8000-000000000001'),
 ('scope-unknown',current_date+4,'09:00','10:00',statement_timestamp()+interval '4 days',statement_timestamp()+interval '4 days 1 hour',current_date+4,false,60,'scope-brand-a','scope-platform',statement_timestamp()+interval '3 days',NULL,NULL);
DO $test$ BEGIN
  PERFORM set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000001',true);
  IF NOT public.rc19_current_workforce_internal_allowed() OR NOT private.can_read_shift('scope-int')
    OR NOT public.rc19_current_workforce_shift_allowed('scope-int','workforce.read')
    OR public.rc19_current_workforce_shift_allowed('scope-unknown','workforce.read')
    OR public.rc19_current_workforce_shift_allowed('scope-int','invalid')
    OR NOT private.rc19_actor_has_shift_agency_scope('scope-leader','scope-ext')
    OR private.rc19_actor_has_shift_agency_scope('scope-other','scope-ext')
    OR private.rc19_has_leader_brand_scope('scope-brand-b','workforce.read') THEN
    RAISE EXCEPTION 'LEADER_SCOPE_FAILED internal=% read=% external=% brand=%',public.rc19_current_workforce_internal_allowed(),
      private.can_read_shift('scope-int'),private.rc19_actor_has_shift_agency_scope('scope-leader','scope-ext'),
      private.rc19_has_leader_brand_scope('scope-brand-b','workforce.read');
  END IF;
  PERFORM public.rc19_workforce_incident_monthly_v2('2026-12-01');
  IF NOT private.rc19_staff_matches_shift('scope-internal','scope-int')
    OR NOT private.rc19_staff_matches_shift('scope-unclassified','scope-int')
    OR private.rc19_staff_matches_shift('scope-external','scope-int')
    OR NOT private.rc19_staff_matches_shift('scope-external','scope-ext') OR private.rc19_staff_matches_shift('scope-other','scope-ext')
    OR private.rc19_staff_matches_shift('scope-expired','scope-ext')
    OR private.rc19_staff_matches_shift('scope-internal','scope-unknown')
    OR NOT private.rc19_actor_matches_shift_source('scope-leader','scope-int',statement_timestamp())
    OR private.rc19_actor_matches_shift_source('scope-external','scope-int',statement_timestamp()) THEN
    RAISE EXCEPTION 'SOURCE_SCOPE_PARITY_FAILED';
  END IF;
  BEGIN
    PERFORM public.rc19_admin_set_staff_source('scope-external','internal','fixture',now());
    RAISE EXCEPTION 'UNEXPECTED_ADMIN_ALLOWED';
  EXCEPTION WHEN insufficient_privilege OR serialization_failure THEN NULL;
  END;
END $test$;
DO $registration$ DECLARE v_registration public.shift_registrations; BEGIN
  -- Exercise the same authenticated PostgreSQL RPC invoked by the browser client.
  PERFORM set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000003',true);
  BEGIN
    PERFORM public.register_for_shift('scope-int','technical');
    RAISE EXCEPTION 'WRONG_ROLE_REGISTRATION_NOT_DENIED';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  SELECT * INTO v_registration FROM public.register_for_shift('scope-int','host');
  IF v_registration.user_id<>'scope-unclassified' OR v_registration.status<>'pending'
    OR v_registration.source<>'self_registration' THEN
    RAISE EXCEPTION 'INTERNAL_SELF_REGISTRATION_FAILED';
  END IF;
  BEGIN
    PERFORM public.register_for_shift('scope-int','host');
    RAISE EXCEPTION 'DUPLICATE_REGISTRATION_NOT_DENIED';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $registration$;
DO $admin$ DECLARE v timestamptz; BEGIN
  PERFORM set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',true);
  SELECT updated_at INTO v FROM public.business_users WHERE id='scope-unclassified';
  PERFORM public.rc19_admin_set_staff_source('scope-unclassified','internal','fixture approval',v);
  IF NOT private.rc19_staff_matches_shift('scope-unclassified','scope-int') OR NOT EXISTS (
    SELECT 1 FROM private.rc19_staff_source_events WHERE business_user_id='scope-unclassified' AND source='internal') THEN
    RAISE EXCEPTION 'STAFF_SOURCE_AUDIT_FAILED';
  END IF;
  SELECT updated_at INTO v FROM public.business_users WHERE id='scope-external';
  BEGIN
    PERFORM public.rc19_admin_set_staff_source('scope-external','internal','fixture conflict',v);
    RAISE EXCEPTION 'MEMBERSHIP_CONFLICT_NOT_DENIED';
  EXCEPTION WHEN check_violation THEN NULL; END;
END $admin$;
ROLLBACK;
\echo INTERNAL_AGENCY_SCOPE_PG17=PASS
