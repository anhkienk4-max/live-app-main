-- RC19 read-only operational Agency preflight, no business or personnel data.
-- Run against an approved DB connection. Input scope is current/future
-- scheduled/preparing/live shifts; old completed shifts are not selected.
-- Run in a shell with pipefail enabled: psql -XqAt -v ON_ERROR_STOP=1 -f scripts/rc19-w4-agency-rollout-preflight.sql | node scripts/rc19-w4-agency-rollout-preflight.mjs
BEGIN READ ONLY;
SELECT jsonb_build_object(
  'canonicalSchema', EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='shifts'
      AND column_name='authoritative_agency_id'
  ),
  'enforcementTriggers', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled) ORDER BY t.tgname)
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE NOT t.tgisinternal AND (n.nspname,c.relname,t.tgname) IN (
      ('public','shift_registrations','rc19_shift_registrations_agency_scope'),
      ('public','shift_operational_notes','rc19_shift_operational_notes_agency_scope'),
      ('private','rc19_staff_incidents','rc19_staff_incidents_agency_scope')
    )
  ),'[]'::jsonb),
  'shifts', COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id',s.id,'agencyCode',s.agency_code,
      'canonicalAgencyId',to_jsonb(s)->>'authoritative_agency_id',
      'operational',true
    ) ORDER BY s.id)
    FROM public.shifts s
    WHERE s.status IN ('scheduled','preparing','live')
      AND to_jsonb(s)->>'deleted_at' IS NULL
      AND to_jsonb(s)->>'archived_at' IS NULL
      AND COALESCE((to_jsonb(s)->>'end_date')::date,s.date) >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
  ),'[]'::jsonb)
) AS agency_rollout_snapshot;
ROLLBACK;
