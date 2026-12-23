-- Run with psql -X -v ON_ERROR_STOP=1 -f tests/rc19-member-read-performance.pg.sql
-- ONLY on a verified, restored, local PostgreSQL 17 disposable clone, explicitly
-- marked RC19_MEMBER_READ_PERFORMANCE_DISPOSABLE by the operator.
-- No production connection; rollback-only. Seed scoped leader, assigned/open,
-- expired/archived, registration and swap fixtures in the clone before running.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '10min';
DO $guard$
BEGIN
  IF current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
    OR current_database() NOT LIKE 'rc19_%'
    OR (inet_server_addr() IS NOT NULL AND inet_server_addr() NOT IN ('127.0.0.1'::inet,'::1'::inet))
    OR (SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database())
      IS DISTINCT FROM 'RC19_MEMBER_READ_PERFORMANCE_DISPOSABLE'
  THEN RAISE EXCEPTION 'DISPOSABLE_PG17_IDENTITY_REQUIRED'; END IF;
  IF (SELECT count(DISTINCT system_permission) FROM public.business_users
      WHERE auth_user_id IS NOT NULL AND status='active' AND account_status='active'
      AND deleted_at IS NULL AND archived_at IS NULL
      AND system_permission IN ('admin','leader','member')) <> 3
  THEN RAISE EXCEPTION 'ACTIVE_ROLE_FIXTURES_REQUIRED'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.business_users WHERE auth_user_id IS NOT NULL
      AND (status IS DISTINCT FROM 'active' OR account_status IS DISTINCT FROM 'active'
        OR deleted_at IS NOT NULL OR archived_at IS NOT NULL))
    OR NOT EXISTS (SELECT 1 FROM public.shifts)
    OR NOT EXISTS (SELECT 1 FROM public.shift_registrations)
    OR NOT EXISTS (SELECT 1 FROM public.swap_requests WHERE deleted_at IS NULL)
    OR NOT EXISTS (SELECT 1 FROM public.shifts WHERE deleted_at IS NOT NULL OR archived_at IS NOT NULL)
  THEN RAISE EXCEPTION 'NEGATIVE_AND_ASSIGNMENT_FIXTURES_REQUIRED'; END IF;
END
$guard$;

CREATE TEMP TABLE old_function_contract ON COMMIT DROP AS
SELECT oid, proowner, proacl, prosecdef, provolatile, proconfig
FROM pg_proc WHERE oid='private.can_read_shift(text)'::regprocedure;
CREATE TEMP TABLE old_shift_read_decisions (
  actor uuid NOT NULL, shift_id text NOT NULL, allowed boolean NOT NULL,
  PRIMARY KEY(actor,shift_id)
) ON COMMIT DROP;

DO $baseline$
DECLARE a record;
BEGIN
  FOR a IN SELECT DISTINCT auth_user_id FROM public.business_users WHERE auth_user_id IS NOT NULL LOOP
    PERFORM set_config('request.jwt.claim.sub',a.auth_user_id::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a.auth_user_id::text,'role','authenticated')::text,true);
    INSERT INTO pg_temp.old_shift_read_decisions
      SELECT a.auth_user_id,s.id,private.can_read_shift(s.id) FROM public.shifts s;
  END LOOP;
END
$baseline$;

\ir ../supabase/proposals/rc19-singapore-cutover/member-read-performance.pg.sql

DO $verify$
DECLARE a record; mismatch_count bigint := 0; n bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_temp.old_function_contract o
    JOIN pg_proc p ON p.oid=o.oid
    WHERE p.proowner=o.proowner AND p.proacl IS NOT DISTINCT FROM o.proacl
      AND p.prosecdef=o.prosecdef AND p.provolatile=o.provolatile
      AND p.proconfig IS NOT DISTINCT FROM o.proconfig
  ) THEN RAISE EXCEPTION 'FUNCTION_SECURITY_CONTRACT_CHANGED'; END IF;
  FOR a IN SELECT DISTINCT actor FROM pg_temp.old_shift_read_decisions LOOP
    PERFORM set_config('request.jwt.claim.sub',a.actor::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',a.actor::text,'role','authenticated')::text,true);
    SELECT count(*) INTO n FROM pg_temp.old_shift_read_decisions d
    WHERE d.actor=a.actor AND d.allowed IS DISTINCT FROM private.can_read_shift(d.shift_id);
    mismatch_count := mismatch_count+n;
    IF private.can_read_shift(NULL) THEN RAISE EXCEPTION 'NULL_SHIFT_ALLOWED'; END IF;
  END LOOP;
  IF mismatch_count<>0 THEN RAISE EXCEPTION 'ROW_AUTHORIZATION_CHANGED: %',mismatch_count; END IF;
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{}',true);
  IF EXISTS (SELECT 1 FROM public.shifts s WHERE private.can_read_shift(s.id))
  THEN RAISE EXCEPTION 'UNAUTHENTICATED_SHIFT_ALLOWED'; END IF;
  RAISE NOTICE 'ROW_AUTHORIZATION_PARITY_PASS: % decisions',
    (SELECT count(*) FROM pg_temp.old_shift_read_decisions);
END
$verify$;

-- Verify actual RLS/RPC execution for a real linked active Member, not postgres.
SELECT set_config('request.jwt.claim.sub',auth_user_id::text,true) IS NOT NULL AS member_claim_set,
       set_config('request.jwt.claims',jsonb_build_object('sub',auth_user_id::text,'role','authenticated')::text,true) IS NOT NULL AS member_claims_set
FROM public.business_users WHERE auth_user_id IS NOT NULL AND system_permission='member'
  AND status='active' AND account_status='active' AND archived_at IS NULL AND deleted_at IS NULL
ORDER BY id LIMIT 1;
SET LOCAL ROLE authenticated;
SET LOCAL statement_timeout='8s';
DO $rpc$
DECLARE body jsonb; started timestamptz := clock_timestamp();
BEGIN
  body := public.get_shift_list_page(p_scope:='mine',p_page:=1,p_page_size:=10,
    p_filters:='{}'::jsonb,p_pending_page:=1,p_include_live:=false)::jsonb;
  IF body IS NULL OR jsonb_typeof(body->'rows') IS DISTINCT FROM 'array'
    OR jsonb_typeof(body->'studios') IS DISTINCT FROM 'array'
    OR jsonb_array_length(body->'rows')>10 OR (body->>'page')::int<>1
    OR (body->>'pageSize')::int<>10
  THEN RAISE EXCEPTION 'MEMBER_RPC_RESPONSE_INVALID'; END IF;
  RAISE NOTICE 'MEMBER_MINE_RPC_PASS: % ms',round(extract(epoch FROM clock_timestamp()-started)*1000);
END
$rpc$;
RESET ROLE;
ROLLBACK;
