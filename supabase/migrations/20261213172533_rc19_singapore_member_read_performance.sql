-- RC19 Singapore Member read performance: reviewed migration candidate, NOT applied.
-- Generate the tracked migration with the local Supabase CLI only after
-- rollback-only equivalence/performance rehearsal on the compatible PG17 clone.
-- Existing function identity, signature, owner, grants and RLS policies are retained.
-- No table writes, new grants, role changes, or changes to the leader scope helper.
CREATE OR REPLACE FUNCTION private.can_read_shift(p_shift_id text)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  actor_id text;
  actor_permission text;
  allowed boolean;
BEGIN
  -- Same active-actor predicates as current_business_user_id,
  -- current_system_permission and current_business_user_is_active.
  -- Resolve once per call instead of repeatedly invoking nested SQL helpers.
  SELECT b.id, b.system_permission
    INTO actor_id, actor_permission
  FROM public.business_users AS b
  WHERE b.auth_user_id = (SELECT auth.uid())
    AND b.status = 'active'
    AND b.account_status = 'active'
    AND b.archived_at IS NULL
    AND b.deleted_at IS NULL
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT CASE
    WHEN actor_permission = 'admin' THEN true
    WHEN s.deleted_at IS NOT NULL OR s.archived_at IS NOT NULL THEN false
    WHEN actor_permission = 'leader' THEN
      private.rc19_has_any_leader_brand_scope(s.brand_id,
        ARRAY['shifts.read', 'shifts.manage']::text[])
    ELSE (
      (s.status = 'scheduled' AND s.end_at > statement_timestamp())
      OR actor_id IN (s.host_id, s.support_id, s.technical_id)
      OR EXISTS (
        SELECT 1 FROM public.shift_registrations AS r
        WHERE r.shift_id = s.id AND r.user_id = actor_id
          AND r.status IN ('pending', 'approved', 'manually_assigned')
      )
      OR EXISTS (
        SELECT 1 FROM public.swap_requests AS sw
        WHERE (sw.shift_id = s.id OR sw.source_shift_id = s.id OR sw.target_shift_id = s.id)
          AND actor_id IN (sw.requester_id, sw.counterpart_id, sw.replacement_staff_id,
            sw.new_host_id, sw.new_support_id, sw.new_technical_id)
          AND sw.deleted_at IS NULL
      )
    )
  END INTO allowed
  FROM public.shifts AS s
  WHERE s.id = p_shift_id;

  RETURN coalesce(allowed, false);
END;
$function$;
