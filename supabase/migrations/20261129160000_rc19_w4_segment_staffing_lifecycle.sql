BEGIN;
-- Forward-only correction. Preserve 20261129140000 bytes and all legacy parent APIs.
-- Multi-role and cross-parent overlap policy are unchanged. No history is rewritten.
DO $$ BEGIN
 IF to_regprocedure('private.rc19_assert_manual_segment_conflict(text,public.shifts,text,text)') IS NULL THEN
  RAISE EXCEPTION 'SEGMENT_STAFFING_BASELINE_REQUIRED';
 END IF;
END $$;
CREATE OR REPLACE FUNCTION private.rc19_assert_staffing_segment_conflict(
  p_user_id text, p_shift public.shifts, p_role text, p_segment_id text, p_exclude_registration_id text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  target_segment public.shift_staffing_segments;
BEGIN
  SELECT * INTO target_segment FROM public.shift_staffing_segments
    WHERE id = p_segment_id AND shift_id = p_shift.id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'STAFFING_SEGMENT_SHIFT_MISMATCH';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.shift_registrations r
    WHERE r.shift_id = p_shift.id AND r.user_id = p_user_id
      AND (p_exclude_registration_id IS NULL OR r.id <> p_exclude_registration_id)
      AND r.operational_role = p_role AND r.status IN ('pending','approved','manually_assigned')
      AND (r.staffing_segment_id IS NULL OR r.staffing_segment_id = p_segment_id)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'ALREADY_REGISTERED';
  END IF;
  IF NOT p_shift.allow_multi_role AND EXISTS (
    SELECT 1 FROM public.shift_registrations r
    WHERE r.shift_id = p_shift.id AND r.user_id = p_user_id
      AND (p_exclude_registration_id IS NULL OR r.id <> p_exclude_registration_id)
      AND r.operational_role <> p_role AND r.status IN ('pending','approved','manually_assigned')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'MULTI_ROLE_NOT_ALLOWED';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.shift_registrations r
    LEFT JOIN public.shift_staffing_segments s ON s.id = r.staffing_segment_id AND s.shift_id = r.shift_id
    WHERE r.shift_id = p_shift.id AND r.user_id = p_user_id AND r.operational_role = p_role
      AND (p_exclude_registration_id IS NULL OR r.id <> p_exclude_registration_id)
      AND r.status IN ('pending','approved','manually_assigned')
      AND coalesce(s.start_at,p_shift.start_at) < target_segment.end_at
      AND coalesce(s.end_at,p_shift.end_at) > target_segment.start_at
  ) OR EXISTS (
    -- Preserve the existing conservative cross-parent conflict rule.
    SELECT 1 FROM public.shift_registrations r JOIN public.shifts other ON other.id = r.shift_id
    WHERE r.user_id = p_user_id AND r.shift_id <> p_shift.id
      AND (p_exclude_registration_id IS NULL OR r.id <> p_exclude_registration_id)
      AND r.status IN ('pending','approved','manually_assigned')
      AND other.deleted_at IS NULL AND other.archived_at IS NULL AND other.status <> 'cancelled'
      AND other.start_at < p_shift.end_at AND other.end_at > p_shift.start_at
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'SHIFT_CONFLICT';
  END IF;
END;
$$;
ALTER FUNCTION private.rc19_assert_staffing_segment_conflict(text,public.shifts,text,text,text) OWNER TO postgres;
REVOKE ALL ON FUNCTION private.rc19_assert_staffing_segment_conflict(text,public.shifts,text,text,text) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.rc19_assert_manual_segment_conflict(
 p_user_id text, p_shift public.shifts, p_role text, p_segment_id text
) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 PERFORM private.rc19_assert_staffing_segment_conflict(p_user_id,p_shift,p_role,p_segment_id,NULL);
END;
$$;
create or replace function private.assert_no_shift_registration_conflict(
  p_user_id text,
  p_shift public.shifts,
  p_role text,
  p_exclude_registration_id text default null
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare target_segment_id text;
begin
  -- Exact target assignment is available in approval/reassignment. Never infer
  -- a target interval from a registration belonging to another parent shift.
  select staffing_segment_id into target_segment_id from public.shift_registrations
    where id=p_exclude_registration_id and shift_id=p_shift.id;
  if target_segment_id is not null then
    perform private.rc19_assert_staffing_segment_conflict(
      p_user_id,p_shift,p_role,target_segment_id,p_exclude_registration_id);
    return;
  end if;
  if exists (
    select 1
    from public.shift_registrations as registration
    where registration.shift_id = p_shift.id
      and registration.user_id = p_user_id
      and registration.operational_role = p_role
      and registration.status in ('pending', 'approved', 'manually_assigned')
      and (p_exclude_registration_id is null or registration.id <> p_exclude_registration_id)
  ) then
    raise exception using errcode = '23505', message = 'ALREADY_REGISTERED';
  end if;

  if not p_shift.allow_multi_role and exists (
    select 1
    from public.shift_registrations as registration
    where registration.shift_id = p_shift.id
      and registration.user_id = p_user_id
      and registration.status in ('pending', 'approved', 'manually_assigned')
      and (p_exclude_registration_id is null or registration.id <> p_exclude_registration_id)
  ) then
    raise exception using errcode = 'P0001', message = 'MULTI_ROLE_NOT_ALLOWED';
  end if;

  if exists (
    select 1
    from public.shift_registrations as registration
    join public.shifts as other_shift on other_shift.id = registration.shift_id
    where registration.user_id = p_user_id
      and registration.shift_id <> p_shift.id
      and registration.status in ('pending', 'approved', 'manually_assigned')
      and (p_exclude_registration_id is null or registration.id <> p_exclude_registration_id)
      and other_shift.deleted_at is null
      and other_shift.archived_at is null
      and other_shift.status <> 'cancelled'
      and other_shift.start_at < p_shift.end_at
      and other_shift.end_at > p_shift.start_at
  ) then
    raise exception using errcode = 'P0001', message = 'SHIFT_CONFLICT';
  end if;
end;
$$;

revoke all on function private.assert_no_shift_registration_conflict(text, public.shifts, text, text)
from public, anon, authenticated;


create or replace function public.register_for_staffing_segment(p_segment_id text, p_role text)
returns public.shift_registrations
language plpgsql security definer set search_path = '' as $$
declare
  actor_id text := private.require_shift_actor(false);
  segment public.shift_staffing_segments%rowtype;
  target_shift public.shifts%rowtype;
  settings_row public.system_settings%rowtype;
  result public.shift_registrations%rowtype;
  capacity smallint;
  filled integer;
begin
  -- Canonical lock order: parent -> segment -> user advisory (same as manual/review).
  select * into target_shift from public.shifts where id=(
    select shift_id from public.shift_staffing_segments where id=p_segment_id) for update;
  select * into segment from public.shift_staffing_segments where id=p_segment_id for update;
  if not found then raise exception using errcode='P0001', message='STAFFING_SEGMENT_NOT_FOUND'; end if;
  select * into target_shift from public.shifts
    where id=segment.shift_id and deleted_at is null and archived_at is null for update;
  if not found or target_shift.status<>'scheduled' or target_shift.registration_locked
    or target_shift.end_at<=statement_timestamp() or target_shift.registration_cutoff_at<=statement_timestamp() then
    raise exception using errcode='P0001', message='REGISTRATION_CLOSED';
  end if;
  select * into settings_row from public.system_settings limit 1;
  if settings_row.id is null then raise exception using errcode='P0001', message='OPERATIONAL_SETTINGS_NOT_CONFIGURED'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor_id,91731));
  perform private.assert_shift_role_eligibility(actor_id,p_role);
  perform private.rc19_assert_staffing_segment_conflict(actor_id,target_shift,p_role,segment.id,null);
  capacity := case p_role when 'host' then segment.required_host_count
    when 'support' then segment.required_support_count
    when 'technical' then segment.required_technical_count else null end;
  if capacity is null then raise exception using errcode='22023', message='OPERATIONAL_ROLE_INVALID'; end if;
  select count(*) into filled from public.shift_registrations r
    where r.staffing_segment_id=segment.id and r.operational_role=p_role
      and r.status in ('approved','manually_assigned');
  if filled >= capacity then raise exception using errcode='P0001', message='STAFFING_SEGMENT_FULL'; end if;
  insert into public.shift_registrations(shift_id,staffing_segment_id,user_id,operational_role,status,source,reviewed_by,reviewed_at)
  values(target_shift.id,segment.id,actor_id,p_role,
    case when settings_row.require_registration_approval then 'pending' else 'approved' end,
    'self_registration',case when settings_row.require_registration_approval then null else actor_id end,
    case when settings_row.require_registration_approval then null else statement_timestamp() end)
  returning * into result;
  perform private.refresh_shift_registration_lock(target_shift.id, false);
  return result;
end;
$$;
alter function public.register_for_staffing_segment(text,text) owner to postgres;
revoke all on function public.register_for_staffing_segment(text,text) from public, anon, service_role;
grant execute on function public.register_for_staffing_segment(text,text) to authenticated;

create or replace function public.approve_shift_registration(
  p_registration_id text,
  p_notes text default null
)
returns public.shift_registrations
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id text;
  target_shift public.shifts;
  target_registration public.shift_registrations;
begin
  actor_id := private.require_shift_actor(true);
  select shift_id into target_registration.shift_id
  from public.shift_registrations where id = p_registration_id;
  if target_registration.shift_id is null then
    raise exception using errcode = 'P0001', message = 'REGISTRATION_NOT_FOUND';
  end if;
  select * into target_shift from public.shifts
  where id = target_registration.shift_id and deleted_at is null and archived_at is null
  for update;
  select * into target_registration from public.shift_registrations
  where id = p_registration_id for update;
  if target_registration.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'INVALID_REGISTRATION_TRANSITION';
  end if;
  if target_shift.status in ('completed', 'cancelled') then
    raise exception using errcode = 'P0001', message = 'SHIFT_NOT_OPEN';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(target_registration.user_id, 91731));
  perform private.assert_shift_role_eligibility(
    target_registration.user_id,
    target_registration.operational_role
  );
  perform private.assert_shift_capacity(target_shift, target_registration.operational_role, p_registration_id);
  IF target_registration.staffing_segment_id IS NULL THEN
    perform private.assert_no_shift_registration_conflict(
      target_registration.user_id,target_shift,target_registration.operational_role,p_registration_id);
  ELSE
    perform private.rc19_assert_staffing_segment_conflict(
      target_registration.user_id,target_shift,target_registration.operational_role,
      target_registration.staffing_segment_id,p_registration_id);
  END IF;
  update public.shift_registrations
  set status = 'approved', reviewed_by = actor_id,
      reviewed_at = statement_timestamp(), review_notes = p_notes
  where id = p_registration_id
  returning * into target_registration;
  IF target_registration.staffing_segment_id IS NULL THEN
    perform private.reg02_reject_surplus(target_shift.id, target_registration.operational_role, actor_id);
  END IF;
  perform private.refresh_shift_registration_lock(target_shift.id, false);
  return target_registration;
end;
$$;

create or replace function private.assert_shift_staffing_consistent(p_shift public.shifts)
returns void language plpgsql security definer set search_path = '' as $$
declare registrant_id text;
begin
  if (select count(*) from public.shift_registrations r where r.shift_id=p_shift.id and r.staffing_segment_id is null and r.operational_role='host' and r.status in ('approved','manually_assigned')) > p_shift.required_host_count
    or (select count(*) from public.shift_registrations r where r.shift_id=p_shift.id and r.staffing_segment_id is null and r.operational_role='support' and r.status in ('approved','manually_assigned')) > p_shift.required_support_count
    or (select count(*) from public.shift_registrations r where r.shift_id=p_shift.id and r.staffing_segment_id is null and r.operational_role='technical' and r.status in ('approved','manually_assigned')) > p_shift.required_technical_count then
    raise exception using errcode='P0001', message='SHIFT_CAPACITY_BELOW_STAFFING';
  end if;
  if not p_shift.allow_multi_role and exists (
    select 1 from public.shift_registrations r where r.shift_id=p_shift.id
      and r.status in ('pending','approved','manually_assigned') group by r.user_id having count(distinct r.operational_role)>1
  ) then raise exception using errcode='P0001', message='MULTI_ROLE_NOT_ALLOWED'; end if;
  for registrant_id in select distinct r.user_id from public.shift_registrations r
    where r.shift_id=p_shift.id and r.status in ('pending','approved','manually_assigned') order by r.user_id loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(registrant_id,91731));
    if exists (select 1 from public.shift_registrations r join public.shifts other_shift on other_shift.id=r.shift_id
      where r.user_id=registrant_id and r.shift_id<>p_shift.id
        and r.status in ('pending','approved','manually_assigned') and other_shift.deleted_at is null
        and other_shift.archived_at is null and other_shift.status<>'cancelled'
        and other_shift.start_at<p_shift.end_at and other_shift.end_at>p_shift.start_at) then
      raise exception using errcode='P0001', message='SHIFT_CONFLICT';
    end if;
  end loop;
end;
$$;
revoke all on function private.assert_shift_staffing_consistent(public.shifts) from public, anon, authenticated;

create or replace function public.search_staffing_candidates(
  p_shift_id text,
  p_role text,
  p_search text,
  p_limit integer,
  p_offset integer,
  p_staffing_segment_id text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  target_shift public.shifts;
  normalized_search text;
  target_segment public.shift_staffing_segments;
  result jsonb;
begin
  -- A SECURITY DEFINER read is narrowly scoped to active Leader/Admin business identity.
  perform private.require_shift_actor(true);

  if p_role is null or p_role not in ('host', 'support', 'technical') then
    raise exception using errcode = '22023', message = 'OPERATIONAL_ROLE_INVALID';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50
    or p_offset is null or p_offset < 0 or p_offset > 10000 then
    raise exception using errcode = '22023', message = 'PAGINATION_INVALID';
  end if;
  if pg_catalog.length(coalesce(p_search, '')) > 100 then
    raise exception using errcode = '22023', message = 'SEARCH_TOO_LONG';
  end if;

  select * into target_shift
  from public.shifts as s
  where s.id = p_shift_id and s.deleted_at is null and s.archived_at is null;
  if not found then
    raise exception using errcode = 'P0001', message = 'SHIFT_NOT_FOUND';
  end if;
  select * into target_segment from public.shift_staffing_segments
    where id=p_staffing_segment_id and shift_id=p_shift_id;
  if not found then raise exception using errcode='23503', message='STAFFING_SEGMENT_SHIFT_MISMATCH'; end if;
  if private.current_system_permission()='leader' and not private.rc19_has_any_leader_brand_scope(
    target_shift.brand_id,array['shifts.manage']::text[]) then
    raise exception using errcode='42501', message='LEADER_BRAND_SCOPE_REQUIRED';
  end if;
  if private.current_system_permission()<>'admin' and not private.rc19_actor_has_shift_agency_scope(private.require_shift_actor(true),p_shift_id,statement_timestamp()) then
    raise exception using errcode='42501', message='AGENCY_SCOPE_REQUIRED';
  end if;
  normalized_search := pg_catalog.lower(pg_catalog.btrim(coalesce(p_search, '')));

  -- A real total survives even if the requested page is empty. Use literal substring
  -- semantics: '%' and '_' are text, not SQL LIKE wildcards.
  with eligible as materialized (
    select u.id as user_id, u.full_name
    from public.business_users as u
    where u.status = 'active'
      and u.account_status = 'active'
      and u.archived_at is null
      and u.deleted_at is null
      and private.rc19_has_active_agency_membership(u.id,target_shift.authoritative_agency_id,statement_timestamp())
      and u.operational_roles @> array[p_role]::text[]
      and (normalized_search = '' or pg_catalog.strpos(pg_catalog.lower(u.full_name), normalized_search) > 0)
  ), paged_users as materialized (
    select user_id, full_name from eligible
    order by pg_catalog.lower(full_name), user_id
    limit p_limit offset p_offset
  ), availability_rows as (
    select e.user_id, e.full_name,
      case
        when exists (
          select 1 from public.shift_registrations as same_shift
          where same_shift.shift_id = target_shift.id
            and same_shift.user_id = e.user_id
            and same_shift.status in ('pending', 'approved', 'manually_assigned')
            and ((same_shift.operational_role <> p_role and not target_shift.allow_multi_role)
              or (same_shift.operational_role = p_role and (same_shift.staffing_segment_id is null
                or same_shift.staffing_segment_id=p_staffing_segment_id)))
        ) then 'already_on_shift'
        when exists (
          select 1 from public.shift_registrations r
          join public.shift_staffing_segments s on s.id=r.staffing_segment_id and s.shift_id=r.shift_id
          where r.shift_id=p_shift_id and r.user_id=e.user_id and r.operational_role=p_role
            and r.status in ('pending','approved','manually_assigned')
            and s.start_at<target_segment.end_at and s.end_at>target_segment.start_at
        ) then 'conflict'
        when exists (
          select 1
          from public.shift_registrations as r
          join public.shifts as other_shift on other_shift.id = r.shift_id
          where r.user_id = e.user_id
            and r.shift_id <> target_shift.id
            and r.status in ('pending', 'approved', 'manually_assigned')
            and other_shift.deleted_at is null
            and other_shift.archived_at is null
            and other_shift.status <> 'cancelled'
            and other_shift.start_at < target_shift.end_at
            and other_shift.end_at > target_shift.start_at
        ) then 'conflict'
        else 'available'
      end as availability
    from paged_users as e
  )
  select pg_catalog.jsonb_build_object(
    'total', (select count(*) from eligible),
    'items', coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(availability_rows) order by pg_catalog.lower(availability_rows.full_name), availability_rows.user_id) from availability_rows), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

revoke all on function public.search_staffing_candidates(text, text, text, integer, integer, text)
  from public, anon, authenticated;
grant execute on function public.search_staffing_candidates(text, text, text, integer, integer, text)
  to authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
