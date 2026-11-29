BEGIN;

-- Enable SELECT on public.rc19_shift_assignment_replacements for authenticated and service_role
-- so workforceActualHandler and audit services can verify historical replaced assignments.
GRANT SELECT ON public.rc19_shift_assignment_replacements TO authenticated, service_role;

DROP POLICY IF EXISTS rc19_shift_assignment_replacements_read ON public.rc19_shift_assignment_replacements;

CREATE POLICY rc19_shift_assignment_replacements_read ON public.rc19_shift_assignment_replacements
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.shifts s
      WHERE s.id = rc19_shift_assignment_replacements.shift_id
        AND s.deleted_at IS NULL AND s.archived_at IS NULL
    )
  );

CREATE OR REPLACE FUNCTION public.rc19_get_shift_assignment_replacements(p_shift_id text)
RETURNS TABLE (
  id uuid,
  old_registration_id text,
  new_registration_id text,
  old_user_id text,
  replacement_user_id text,
  operational_role text,
  effective_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT r.id, r.old_registration_id, r.new_registration_id, r.old_user_id, r.replacement_user_id, r.operational_role, r.effective_at
  FROM public.rc19_shift_assignment_replacements r
  WHERE r.shift_id = p_shift_id;
$$;

REVOKE ALL ON FUNCTION public.rc19_get_shift_assignment_replacements(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rc19_get_shift_assignment_replacements(text) TO authenticated, service_role;

COMMIT;
