-- ADA-managed staff may register for explicitly internal shifts without an
-- Agency membership or prior workforce_source classification. External
-- Agency candidates remain bound to an active membership in the shift Agency.
-- CREATE OR REPLACE preserves the existing function owner and ACL.
BEGIN;

CREATE OR REPLACE FUNCTION private.rc19_staff_matches_shift(
  p_user text,
  p_shift text,
  p_at timestamptz DEFAULT statement_timestamp()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM public.shifts AS s
    JOIN public.business_users AS u ON u.id = p_user
    WHERE s.id = p_shift
      AND u.status = 'active'
      AND u.account_status = 'active'
      AND u.deleted_at IS NULL
      AND u.archived_at IS NULL
      AND (
        (
          s.execution_source = 'internal'
          AND s.authoritative_agency_id IS NULL
          AND u.workforce_source IS DISTINCT FROM 'agency'
          AND NOT EXISTS (
            SELECT 1
            FROM private.rc19_business_user_agency_memberships AS m
            WHERE m.business_user_id = u.id
              AND m.status = 'active'
              AND m.effective_from <= p_at
              AND (m.effective_until IS NULL OR p_at < m.effective_until)
          )
        )
        OR (
          s.execution_source = 'agency'
          AND s.authoritative_agency_id IS NOT NULL
          AND u.workforce_source IS DISTINCT FROM 'internal'
          AND private.rc19_has_active_agency_membership(u.id, s.authoritative_agency_id, p_at)
        )
      )
  );
$fn$;

COMMENT ON FUNCTION private.rc19_staff_matches_shift(text, text, timestamptz) IS
  'Internal shifts accept active ADA-managed staff with no active Agency membership unless explicitly classified as Agency staff; external shifts require active membership in the authoritative Agency.';

COMMIT;
