BEGIN;
-- Forward-only fix for observed authenticated response/PG version mismatch.
-- CREATE OR REPLACE retains the existing OID, owner and EXECUTE ACL. No grants,
-- workflow, roles, report scope, revision history or old migration are changed.
SET LOCAL lock_timeout = '5s';
DO $$ BEGIN
  IF to_regprocedure('public.start_report_review(text)') IS NULL
     OR to_regprocedure('private.record_report_revision(text,text,text,text,text,jsonb,jsonb,jsonb,text[])') IS NULL THEN
    RAISE EXCEPTION 'REPORT_REVIEW_VERSION_DEPENDENCIES_MISSING';
  END IF;
END $$;

create or replace function public.start_report_review(p_report_id text)
returns public.reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id text;
  target_report public.reports;
begin
  actor_id := private.require_report_actor(true);
  select * into target_report
  from public.reports
  where id = p_report_id and deleted_at is null and archived_at is null
  for update;
  if target_report.id is null then
    raise exception using errcode = 'P0001', message = 'REPORT_NOT_FOUND';
  end if;
  if target_report.metrics_confirmed then
    raise exception using errcode = 'P0001', message = 'REPORT_CONFIRMED';
  end if;

  update public.reports
  set status = 'in_review', reviewed_by = actor_id, reviewed_at = statement_timestamp(),
      updated_by = actor_id
  where id = p_report_id
  returning * into target_report;

  perform private.record_report_revision(
    p_report_id, actor_id, 'in_review', 'save', 'Started report review',
    private.report_revision_snapshot(target_report),
    target_report.ocr_review,
    target_report.final_recap,
    private.report_image_references(p_report_id)
  );

  -- record_report_revision advances version_number after the UPDATE RETURNING.
  -- Keep the row lock and return the current persisted CAS identity.
  select * into target_report from public.reports where id = p_report_id;
  return target_report;
end;
$$;

DO $$ BEGIN
  IF NOT has_function_privilege('authenticated','public.start_report_review(text)','EXECUTE')
     OR has_function_privilege('anon','public.start_report_review(text)','EXECUTE') THEN
    RAISE EXCEPTION 'REPORT_REVIEW_ACL_CONTRACT_CHANGED';
  END IF;
END $$;
COMMIT;
