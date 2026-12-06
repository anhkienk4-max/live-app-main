-- Owner-approved segment expiry policy, 2026-12-02 ICT.
-- Canonical forward migration generated with Supabase CLI 3.4.0.
-- Owner policy: Issue #93, comment 7337940275. No Production execution authorization.
BEGIN;
DO $scheduler_baseline$ BEGIN
 IF to_regclass('cron.job') IS NULL THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='SWAP_EXPIRY_SCHEDULER_BASELINE_REQUIRED'; END IF;
END $scheduler_baseline$;
DO $guard$
BEGIN
  IF current_user <> 'postgres'
     OR to_regclass('public.swap_requests') IS NULL
     OR to_regclass('public.shift_staffing_segments') IS NULL
     OR to_regprocedure('private.lock_swap_registrations(text[])') IS NULL
     OR to_regprocedure('private.lock_swap_shifts(text[])') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
       WHERE tgrelid = 'public.swap_requests'::regclass
       AND tgname = 'swap_requests_bump_concurrency_version' AND tgenabled <> 'D') THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'SWAP_EXPIRY_BASELINE_REQUIRED';
  END IF;
END
$guard$;

-- Missing or mismatched assignment identity is unresolved, never a parent fallback.
-- No registration status filter: approval may have cancelled the original row
-- in the same transaction before updating the request to approved.
CREATE FUNCTION private.rc19_swap_expiry_assignment_start(
  p_registration_id text, p_shift_id text, p_user_id text, p_role text
) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path = ''
AS $fn$
  SELECT CASE WHEN r.staffing_segment_id IS NULL THEN s.start_at ELSE seg.start_at END
  FROM public.shift_registrations r
  JOIN public.shifts s ON s.id = r.shift_id
  LEFT JOIN public.shift_staffing_segments seg
    ON seg.id = r.staffing_segment_id AND seg.shift_id = s.id
  WHERE r.id = p_registration_id AND r.shift_id = p_shift_id
    AND r.user_id = p_user_id AND r.operational_role::text = p_role
    AND s.deleted_at IS NULL AND s.archived_at IS NULL
    AND ((r.staffing_segment_id IS NOT NULL AND seg.id IS NOT NULL)
      OR (r.staffing_segment_id IS NULL AND NOT EXISTS (
        SELECT 1 FROM public.shift_staffing_segments existing WHERE existing.shift_id = s.id)))
$fn$;

CREATE FUNCTION private.rc19_swap_expiry_deadline(p_request public.swap_requests)
RETURNS timestamptz LANGUAGE plpgsql STABLE SET search_path = ''
AS $fn$
DECLARE
  source_start timestamptz;
  target_start timestamptz;
BEGIN
  IF p_request.mode NOT IN ('replacement','exchange') THEN RETURN NULL; END IF;
  source_start := private.rc19_swap_expiry_assignment_start(
    p_request.source_registration_id,p_request.source_shift_id,p_request.requester_id,p_request.operational_role);
  IF source_start IS NULL THEN RETURN NULL; END IF;
  IF p_request.mode = 'replacement' THEN RETURN source_start; END IF;
  target_start := private.rc19_swap_expiry_assignment_start(
    p_request.counterpart_registration_id,p_request.target_shift_id,p_request.counterpart_id,p_request.operational_role);
  IF target_start IS NULL THEN RETURN NULL; END IF;
  RETURN least(source_start,target_start);
END
$fn$;

CREATE FUNCTION private.rc19_swap_expiry_due(p_deadline timestamptz,p_now timestamptz)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $fn$ SELECT p_now >= p_deadline $fn$;

-- Same registration/shift lock order as the current mutation cores, then
-- segment locks. Re-resolve the persisted schedule after acquiring locks.
CREATE FUNCTION private.rc19_swap_expiry_locked_deadline(p_request public.swap_requests)
RETURNS timestamptz LANGUAGE plpgsql VOLATILE SET search_path = ''
AS $fn$
BEGIN
  PERFORM private.lock_swap_registrations(array_remove(ARRAY[
    p_request.source_registration_id,p_request.counterpart_registration_id]::text[],NULL));
  PERFORM private.lock_swap_shifts(array_remove(ARRAY[
    p_request.source_shift_id,p_request.target_shift_id]::text[],NULL));
  PERFORM seg.id FROM public.shift_staffing_segments seg
    WHERE seg.shift_id = ANY(array_remove(ARRAY[
      p_request.source_shift_id,p_request.target_shift_id]::text[],NULL))
    ORDER BY seg.id FOR SHARE;
  RETURN private.rc19_swap_expiry_deadline(p_request);
END
$fn$;

-- Check positive transitions at wall-clock time AFTER locks, even if a long
-- transaction began before the cutoff. Raising rolls back any roster writes
-- and receipt writes in the same approval transaction. Never guard historical
-- receipt replay (no row mutation), cancellation, or approved -> completed.
CREATE FUNCTION private.rc19_enforce_swap_segment_expiry()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $fn$
DECLARE
  deadline timestamptz;
BEGIN
  IF NEW.mode NOT IN ('replacement','exchange') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' THEN RETURN NEW; END IF;
  ELSE
    IF NEW.status = OLD.status OR NEW.status NOT IN ('accepted','approved') THEN RETURN NEW; END IF;
  END IF;
  deadline := private.rc19_swap_expiry_locked_deadline(NEW);
  IF deadline IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SWAP_EXPIRY_ASSIGNMENT_UNRESOLVED';
  END IF;
  IF private.rc19_swap_expiry_due(deadline,clock_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SWAP_REQUEST_EXPIRED';
  END IF;
  RETURN NEW;
END
$fn$;

CREATE TRIGGER swap_requests_segment_expiry
BEFORE INSERT OR UPDATE OF status ON public.swap_requests
FOR EACH ROW EXECUTE FUNCTION private.rc19_enforce_swap_segment_expiry();

-- Scheduler-only closure. No roster writes, deletion, impersonation or
-- fabricated approval. Existing status vocabulary stays compatible; a system
-- cancellation with reason SWAP_REQUEST_EXPIRED is visible in history.
-- The existing concurrency trigger bumps version. Invalid legacy assignment
-- identities are not silently auto-cancelled; they need reconciliation.
CREATE FUNCTION private.rc19_expire_unapproved_swaps()
RETURNS integer LANGUAGE plpgsql SET search_path = ''
AS $fn$
DECLARE
  req public.swap_requests%ROWTYPE;
  deadline timestamptz;
  expired_at timestamptz;
  changed integer := 0;
BEGIN
  PERFORM set_config('app.audit_source','system',true);
  FOR req IN
    SELECT r.* FROM public.swap_requests r
    WHERE r.mode IN ('replacement','exchange') AND r.status IN ('pending','accepted')
      AND r.deleted_at IS NULL
      AND private.rc19_swap_expiry_due(private.rc19_swap_expiry_deadline(r),clock_timestamp())
    ORDER BY r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED
  LOOP
    deadline := private.rc19_swap_expiry_locked_deadline(req);
    expired_at := clock_timestamp();
    IF NOT coalesce(private.rc19_swap_expiry_due(deadline,expired_at),false) THEN CONTINUE; END IF;
    UPDATE public.swap_requests r
      SET status = 'cancelled',
        approval_history = r.approval_history || jsonb_build_array(jsonb_build_object(
          'action','cancelled','actor_id','system','from_status',req.status,'to_status','cancelled',
          'reason','SWAP_REQUEST_EXPIRED','notes','SWAP_REQUEST_EXPIRED',
          'requester_id',req.requester_id,'source_registration_id',req.source_registration_id,
          'source_shift_id',req.source_shift_id,'counterpart_registration_id',req.counterpart_registration_id,
          'target_shift_id',req.target_shift_id,'mode',req.mode,'operational_role',req.operational_role,
          'deadline_at',deadline,'at',expired_at))
      WHERE r.id = req.id AND r.version = req.version AND r.status IN ('pending','accepted')
      AND r.deleted_at IS NULL;
    IF FOUND THEN changed := changed + 1; END IF;
  END LOOP;
  RETURN changed;
END
$fn$;

REVOKE ALL ON FUNCTION private.rc19_swap_expiry_assignment_start(text,text,text,text),
  private.rc19_swap_expiry_deadline(public.swap_requests),
  private.rc19_swap_expiry_due(timestamptz,timestamptz),
  private.rc19_swap_expiry_locked_deadline(public.swap_requests),
  private.rc19_enforce_swap_segment_expiry(),
  private.rc19_expire_unapproved_swaps()
FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.rc19_expire_unapproved_swaps() TO postgres;
-- Install only after expiry guard migration is accepted; existing pg_cron prerequisite.
-- No new infrastructure. Guard the named job against a different owner.
DO $guard$
BEGIN
  IF current_user <> 'postgres'
     OR to_regprocedure('private.rc19_expire_unapproved_swaps()') IS NULL
     OR to_regclass('cron.job') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'SWAP_EXPIRY_SCHEDULER_BASELINE_REQUIRED';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname='rc19-expire-unapproved-swaps'
       AND (username <> current_user OR command <> 'select private.rc19_expire_unapproved_swaps();')) THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'SWAP_EXPIRY_JOB_CONFLICT';
  END IF;
END
$guard$;
SELECT cron.schedule('rc19-expire-unapproved-swaps','* * * * *',
  'select private.rc19_expire_unapproved_swaps();');
COMMIT;
