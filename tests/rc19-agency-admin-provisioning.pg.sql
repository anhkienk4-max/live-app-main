-- Run only in the isolated agency provisioning fixture database.
BEGIN;
DO $test$
DECLARE
  p jsonb := '{"sourceSystem":"fixture","sourceVersion":"v1","sourceSha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","sourceRecordKey":"record-1","agencyKey":"agency-1","displayName":"Fixture Agency"}';
  m jsonb;
BEGIN
  PERFORM set_config('test.actor','member',true);
  PERFORM set_config('test.role','member',true);
  PERFORM set_config('test.permission','yes',true);
  BEGIN
    PERFORM public.rc19_admin_agency_provision('create_agency',p);
    RAISE EXCEPTION 'member unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('test.actor','admin',true);
  PERFORM set_config('test.role','admin',true);
  PERFORM set_config('test.permission','no',true);
  BEGIN
    PERFORM public.rc19_admin_agency_provision('create_agency',p);
    RAISE EXCEPTION 'revoked permission unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('test.permission','yes',true);
  PERFORM public.rc19_admin_agency_provision('create_agency',p);
  m := public.rc19_admin_agency_provision('create_membership',p || '{"businessUserId":"member","userKey":"hr-member","effectiveFrom":"2026-12-18T00:00:00Z","sourceRecordKey":"record-2"}');
  PERFORM public.rc19_admin_agency_provision('assign_shift',p || '{"shiftId":"shift","version":1,"sourceRecordKey":"record-3"}');
  IF (SELECT count(*) FROM private.rc19_shift_agency_events) <> 1 OR (SELECT version FROM public.shifts WHERE id='shift') <> 2 THEN RAISE EXCEPTION 'shift audit failed'; END IF;
  BEGIN
    PERFORM public.rc19_admin_agency_provision('assign_shift',p || '{"shiftId":"shift","version":1}');
    RAISE EXCEPTION 'stale shift unexpectedly allowed';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  PERFORM public.rc19_admin_agency_provision('revoke_membership',p || jsonb_build_object('membershipId',m->>'id','version',1,'sourceRecordKey','record-4'));
  IF (SELECT status FROM private.rc19_business_user_agency_memberships WHERE id=(m->>'id')::uuid) <> 'revoked' THEN RAISE EXCEPTION 'revocation failed'; END IF;
END $test$;
ROLLBACK;
