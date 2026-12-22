BEGIN;

-- Maintenance schedules and delivery receipts are authoritative on the server.
create table private.ops_maintenance_windows (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 150),
  message text not null check (length(btrim(message)) between 1 and 2000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reminder_minutes integer not null default 30 check (reminder_minutes between 0 and 1440),
  requires_ack boolean not null default false,
  blocked_actions text[] not null check (
    blocked_actions <@ array['schedule','staffing','live','reports','attendance','storage','payroll']
    and array_position(blocked_actions, null) is null
  ),
  brand_id text references public.brands(id),
  created_by text not null references public.business_users(id),
  created_at timestamptz not null default statement_timestamp(),
  cancelled_at timestamptz,
  cancelled_by text references public.business_users(id),
  check (starts_at < ends_at),
  check (brand_id is null or not blocked_actions && array['payroll','attendance'])
);

create table private.ops_maintenance_recipients (
  window_id uuid references private.ops_maintenance_windows(id),
  account_id text references public.business_users(id),
  primary key (window_id, account_id)
);

create table private.ops_maintenance_receipts (
  window_id uuid not null,
  account_id text not null,
  phase text not null check (phase in ('reminder','start')),
  shown_at timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  read_at timestamptz,
  acknowledged_at timestamptz,
  primary key (window_id, account_id, phase),
  foreign key (window_id, account_id) references private.ops_maintenance_recipients(window_id, account_id)
);

create table private.ops_maintenance_exceptions (
  id uuid primary key default gen_random_uuid(),
  window_id uuid not null references private.ops_maintenance_windows(id),
  account_id text not null references public.business_users(id),
  action text not null,
  expires_at timestamptz not null,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  created_by text not null references public.business_users(id),
  created_at timestamptz not null default statement_timestamp(),
  revoked_at timestamptz,
  revoked_by text references public.business_users(id)
);

-- Only the canonical emergency replacement RPC can grant this transaction-local permit.
create table private.ops_maintenance_emergency_permits (
  transaction_id bigint not null,
  account_id text not null,
  shift_id text not null,
  primary key (transaction_id, account_id, shift_id)
);

create index ops_maintenance_active_idx on private.ops_maintenance_windows(starts_at, ends_at)
  where cancelled_at is null and cardinality(blocked_actions) > 0;
create index ops_maintenance_account_idx on private.ops_maintenance_recipients(account_id, window_id);
create index ops_maintenance_exception_lookup on private.ops_maintenance_exceptions(window_id, account_id, action, expires_at)
  where revoked_at is null;

alter table private.ops_maintenance_windows enable row level security;
alter table private.ops_maintenance_recipients enable row level security;
alter table private.ops_maintenance_receipts enable row level security;
alter table private.ops_maintenance_exceptions enable row level security;
alter table private.ops_maintenance_emergency_permits enable row level security;

revoke all on private.ops_maintenance_windows, private.ops_maintenance_recipients,
  private.ops_maintenance_receipts, private.ops_maintenance_exceptions,
  private.ops_maintenance_emergency_permits from public, anon, authenticated, service_role;

create function private.ops_maintenance_actor(p_admin boolean default false)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor text := private.current_business_user_id();
begin
  if v_actor is null or (p_admin and private.current_system_permission() is distinct from 'admin') then
    raise sqlstate '42501' using message = 'MAINTENANCE_PERMISSION_DENIED';
  end if;
  return v_actor;
end;
$$;

create function public.ops_maintenance_admin(p_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor text := private.ops_maintenance_actor(true);
  v_now timestamptz := statement_timestamp();
  v_plan private.ops_maintenance_windows%rowtype;
  v_operation text := p_command->>'operation';
  v_id uuid := (p_command->>'id')::uuid;
  v_accounts text[];
  v_actions text[];
  v_expiry timestamptz;
  v_page integer := coalesce((p_command->>'page')::integer, 0);
begin
  if v_operation = 'list' then
    return jsonb_build_object(
      'windows', coalesce((select jsonb_agg(to_jsonb(w) order by w.starts_at desc, w.id)
        from (select * from private.ops_maintenance_windows order by starts_at desc, id limit 100) w), '[]'::jsonb),
      'brands', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name, b.id)
        from public.brands b where b.archived_at is null and b.deleted_at is null), '[]'::jsonb),
      'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.full_name,
        'email', b.email, 'role', b.system_permission) order by b.full_name, b.id)
        from public.business_users b where b.status = 'active' and b.account_status = 'active'
          and b.auth_user_id is not null and b.archived_at is null and b.deleted_at is null), '[]'::jsonb)
    );
  end if;

  if v_operation = 'create' then
    select array(select distinct value from jsonb_array_elements_text(coalesce(p_command->'accountIds', '[]')))
      into v_accounts;
    select array(select distinct value from jsonb_array_elements_text(coalesce(p_command->'actions', '[]')))
      into v_actions;

    if (p_command->>'endsAt')::timestamptz <= v_now
      or exists (
        select 1 from unnest(v_accounts) account_id
        where not exists (
          select 1 from public.business_users b where b.id = account_id
            and b.status = 'active' and b.account_status = 'active' and b.auth_user_id is not null
            and b.archived_at is null and b.deleted_at is null
        )
      ) then
      raise sqlstate '22023' using message = 'MAINTENANCE_WINDOW_OR_RECIPIENT_INVALID';
    end if;

    insert into private.ops_maintenance_windows (
      title, message, starts_at, ends_at, reminder_minutes, requires_ack, blocked_actions, brand_id, created_by
    ) values (
      btrim(p_command->>'title'), btrim(p_command->>'message'), (p_command->>'startsAt')::timestamptz,
      (p_command->>'endsAt')::timestamptz, coalesce((p_command->>'reminderMinutes')::integer, 30),
      coalesce((p_command->>'requiresAck')::boolean, false), v_actions, nullif(p_command->>'brandId', ''), v_actor
    ) returning * into v_plan;

    insert into private.ops_maintenance_recipients(window_id, account_id)
    select v_plan.id, b.id from public.business_users b
    where b.status = 'active' and b.account_status = 'active' and b.auth_user_id is not null
      and b.archived_at is null and b.deleted_at is null
      and (cardinality(v_accounts) = 0 or b.id = any(v_accounts));
    return to_jsonb(v_plan);
  end if;

  select * into v_plan from private.ops_maintenance_windows where id = v_id;
  if not found then
    raise sqlstate 'PT404' using message = 'MAINTENANCE_WINDOW_NOT_FOUND';
  end if;

  if v_operation = 'detail' and v_page between 0 and 100000 then
    return jsonb_build_object(
      'recipients', coalesce((select jsonb_agg(to_jsonb(result) order by result.name, result.account_id)
        from (
          select r.account_id, b.full_name as name, b.email,
            coalesce((select jsonb_object_agg(phase, to_jsonb(receipt) - array['window_id','account_id','lease_token','lease_until'])
              from private.ops_maintenance_receipts receipt
              where receipt.window_id = r.window_id and receipt.account_id = r.account_id
                and coalesce(receipt.shown_at, receipt.read_at) is not null), '{}'::jsonb) as receipts
          from private.ops_maintenance_recipients r join public.business_users b on b.id = r.account_id
          where r.window_id = v_id order by b.full_name, r.account_id limit 50 offset v_page * 50
        ) result), '[]'::jsonb),
      'recipientCount', (select count(*) from private.ops_maintenance_recipients where window_id = v_id),
      'exceptions', coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc)
        from private.ops_maintenance_exceptions e where e.window_id = v_id), '[]'::jsonb)
    );
  end if;

  -- Re-read under the window lock so concurrent cancellation and exception edits serialize.
  select * into v_plan from private.ops_maintenance_windows where id = v_id for update;
  if v_operation = 'cancel' then
    update private.ops_maintenance_windows set cancelled_at = v_now, cancelled_by = v_actor
      where id = v_id and cancelled_at is null and ends_at > v_now;
    return jsonb_build_object('id', v_id);
  end if;

  if v_operation = 'grant' then
    v_expiry := (p_command->>'expiresAt')::timestamptz;
    if v_plan.cancelled_at is not null or v_expiry is null
      or v_expiry <= greatest(v_now, v_plan.starts_at) or v_expiry > v_plan.ends_at
      or not coalesce(p_command->>'action' = any(v_plan.blocked_actions), false)
      or not exists (select 1 from public.business_users b where b.id = p_command->>'accountId'
        and b.status = 'active' and b.account_status = 'active' and b.auth_user_id is not null
        and b.archived_at is null and b.deleted_at is null) then
      raise sqlstate '22023' using message = 'MAINTENANCE_EXCEPTION_INVALID';
    end if;
    insert into private.ops_maintenance_exceptions(window_id, account_id, action, expires_at, reason, created_by)
      values (v_id, p_command->>'accountId', p_command->>'action', v_expiry, btrim(p_command->>'reason'), v_actor);
    return jsonb_build_object('id', v_id);
  end if;

  if v_operation = 'revoke' then
    update private.ops_maintenance_exceptions set revoked_at = v_now, revoked_by = v_actor
      where window_id = v_id and id = (p_command->>'exceptionId')::uuid and revoked_at is null;
    return jsonb_build_object('id', v_id);
  end if;
  raise sqlstate '22023' using message = 'MAINTENANCE_OPERATION_INVALID';
end;
$$;

create function public.ops_maintenance_feed()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(item) order by item.ends_at desc, item.starts_at desc, item.phase desc, item.id), '[]')
    from (
      select w.id, w.title, w.message, w.starts_at, w.ends_at, w.cancelled_at, w.blocked_actions,
        phase.name as phase, w.requires_ack and phase.name = 'start' as requires_ack,
        w.cancelled_at is null and w.ends_at > statement_timestamp()
          and (phase.name = 'start' or statement_timestamp() < w.starts_at) as popup_due,
        receipt.shown_at, receipt.read_at, receipt.acknowledged_at
      from private.ops_maintenance_recipients recipient
      join private.ops_maintenance_windows w on w.id = recipient.window_id
      cross join lateral (values ('reminder', w.starts_at - make_interval(mins => w.reminder_minutes)),
        ('start', w.starts_at)) phase(name, due_at)
      left join private.ops_maintenance_receipts receipt
        on receipt.window_id = w.id and receipt.account_id = recipient.account_id and receipt.phase = phase.name
      where recipient.account_id = (select private.ops_maintenance_actor())
        and phase.due_at <= statement_timestamp()
        and (coalesce(receipt.shown_at, receipt.read_at) is not null or (w.cancelled_at is null
          and (phase.name = 'start' or (w.reminder_minutes > 0 and statement_timestamp() < w.starts_at))))
      order by (w.cancelled_at is null and w.ends_at > statement_timestamp()) desc, w.ends_at desc, w.id, phase.name desc
      limit 100
    ) item;
$$;

create function public.ops_maintenance_receipt(p_id uuid, p_phase text, p_action text, p_token uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor text := private.ops_maintenance_actor();
  v_now timestamptz := statement_timestamp();
  v_plan private.ops_maintenance_windows%rowtype;
  v_token uuid;
begin
  if not coalesce(p_phase in ('reminder','start') and p_action in ('claim','shown','read','ack'), false) then
    raise sqlstate '22023' using message = 'MAINTENANCE_RECEIPT_INVALID';
  end if;

  select w.* into v_plan
  from private.ops_maintenance_windows w
  join private.ops_maintenance_recipients r on r.window_id = w.id
  where w.id = p_id and r.account_id = v_actor for share of w;
  if not found then return 'false'::jsonb; end if;

  if (p_phase = 'start' and v_now < v_plan.starts_at)
    or (p_phase = 'reminder' and (v_plan.reminder_minutes = 0
      or v_now < v_plan.starts_at - make_interval(mins => v_plan.reminder_minutes))) then return 'false'::jsonb; end if;

  if p_action = 'claim' then
    if v_plan.cancelled_at is not null or v_now >= v_plan.ends_at
      or (p_phase = 'reminder' and v_now >= v_plan.starts_at) then return 'false'::jsonb; end if;
    insert into private.ops_maintenance_receipts(window_id, account_id, phase, lease_token, lease_until)
      values (p_id, v_actor, p_phase, gen_random_uuid(), v_now + interval '90 seconds')
    on conflict (window_id, account_id, phase) do update
      set lease_token = excluded.lease_token, lease_until = excluded.lease_until
      where ops_maintenance_receipts.shown_at is null and ops_maintenance_receipts.read_at is null
        and coalesce(ops_maintenance_receipts.lease_until, '-infinity') <= v_now
    returning lease_token into v_token;
    return coalesce(to_jsonb(v_token), 'false'::jsonb);
  end if;

  if p_action = 'shown' then
    update private.ops_maintenance_receipts
      set shown_at = v_now, lease_token = null, lease_until = null
      where window_id = p_id and account_id = v_actor and phase = p_phase and lease_token = p_token
        and lease_until > v_now and shown_at is null;
    return to_jsonb(found);
  end if;

  if p_action = 'ack' and (p_phase <> 'start' or not v_plan.requires_ack or v_plan.cancelled_at is not null) then
    return 'false'::jsonb;
  end if;
  if (v_plan.cancelled_at is not null or (p_phase = 'reminder' and v_now >= v_plan.starts_at))
    and not exists (select 1 from private.ops_maintenance_receipts
      where window_id = p_id and account_id = v_actor and phase = p_phase
        and coalesce(shown_at, read_at) is not null) then return 'false'::jsonb; end if;

  insert into private.ops_maintenance_receipts(window_id, account_id, phase, read_at, acknowledged_at)
    values (p_id, v_actor, p_phase, v_now, case when p_action = 'ack' then v_now end)
  on conflict (window_id, account_id, phase) do update
    set read_at = coalesce(ops_maintenance_receipts.read_at, excluded.read_at),
        acknowledged_at = coalesce(ops_maintenance_receipts.acknowledged_at, excluded.acknowledged_at);
  return 'true'::jsonb;
end;
$$;

create function private.ops_maintenance_assert(p_actor text, p_action text, p_brand_id text)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_block record;
begin
  select w.id, w.ends_at into v_block
  from private.ops_maintenance_windows w
  where w.cancelled_at is null and w.starts_at <= statement_timestamp() and w.ends_at > statement_timestamp()
    and cardinality(w.blocked_actions) > 0 and p_action = any(w.blocked_actions)
    and (w.brand_id is null or w.brand_id = p_brand_id)
    and not exists (
      select 1 from private.ops_maintenance_exceptions e
      where e.window_id = w.id and e.account_id = p_actor and e.action = p_action
        and e.revoked_at is null and e.expires_at > statement_timestamp()
    )
  order by w.ends_at desc, w.id limit 1;
  if found then
    raise sqlstate 'PT423' using message = 'MAINTENANCE_WRITE_BLOCKED',
      detail = jsonb_build_object('windowId', v_block.id, 'action', p_action, 'endsAt', v_block.ends_at)::text;
  end if;
end;
$$;

create function public.ops_maintenance_assert_write(p_action text, p_brand_id text default null)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(p_action in ('schedule','staffing','live','reports','attendance','storage','payroll'), false) then
    raise sqlstate '22023' using message = 'MAINTENANCE_ACTION_INVALID';
  end if;
  perform private.ops_maintenance_assert(private.ops_maintenance_actor(), p_action, p_brand_id);
end;
$$;

create function private.ops_maintenance_guard_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_actor text;
  v_action text := tg_argv[0];
  v_before jsonb;
  v_after jsonb;
  v_row jsonb;
  v_brand text;
  v_shift text;
  v_target_brand text;
  v_shift_fields text[] := array['updated_at','updated_by','host_id','support_id','technical_id','registration_locked'];
begin
  -- Trusted jobs/providers without an end-user JWT retain their existing ACLs.
  -- End-user requests through privileged Next.js handlers call the same assertion as that user.
  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if not exists (
    select 1 from private.ops_maintenance_windows w
    where w.cancelled_at is null and w.starts_at <= statement_timestamp() and w.ends_at > statement_timestamp()
      and cardinality(w.blocked_actions) > 0 and v_action = any(w.blocked_actions)
  ) then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  v_actor := private.ops_maintenance_actor();
  if tg_op <> 'INSERT' then v_before := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_after := to_jsonb(new); end if;

  if tg_table_name = 'reports'
    and v_after->>'deleted_at' is null and v_after->>'archived_at' is null
    and not coalesce((v_after->>'metrics_confirmed')::boolean, false)
    and (
      (v_before is null and v_after->>'status' = 'draft'
        and v_after->>'confirmed_at' is null and v_after->>'confirmed_by' is null)
      or (v_before->>'deleted_at' is null and v_before->>'archived_at' is null
        and not coalesce((v_before->>'metrics_confirmed')::boolean, false)
        and v_before->>'shift_id' = v_after->>'shift_id'
        and v_before->>'confirmed_at' is not distinct from v_after->>'confirmed_at'
        and v_before->>'confirmed_by' is not distinct from v_after->>'confirmed_by'
        and ((v_after->>'status' in ('draft','reopened') and v_before->>'status' = v_after->>'status')
          or (v_before->>'status' = 'in_review' and v_after->>'status' = 'draft')))
    ) then return new; end if;

  -- The capture path on a running shift stays available. Editing and removing
  -- an existing dashboard snapshot remains subject to the live policy.
  if tg_table_name = 'dashboard_updates' and tg_op = 'INSERT' and exists (
    select 1 from public.shifts s where s.id = v_after->>'shift_id'
      and s.status in ('preparing','live','paused') and s.deleted_at is null and s.archived_at is null
  ) then return new; end if;

  -- Registration projection and segment bounds are part of their original operation.
  if tg_table_name = 'shifts' and tg_op = 'UPDATE' and pg_trigger_depth() > 1
    and (v_before - v_shift_fields) = (v_after - v_shift_fields) then return new; end if;

  for v_row in select v_before where v_before is not null
    union select v_after where v_after is not null
  loop
    v_shift := coalesce(v_row->>'source_shift_id', v_row->>'shift_id',
      case when tg_table_name = 'shifts' then v_row->>'id' end);
    if v_shift is not null and (tg_table_name = 'shift_registrations'
      or (tg_table_name = 'shifts' and tg_op = 'UPDATE'
        and (v_before - v_shift_fields) = (v_after - v_shift_fields)))
      and exists (select 1 from private.ops_maintenance_emergency_permits permit
        where permit.account_id = v_actor and permit.shift_id = v_shift
          and permit.transaction_id = txid_current_if_assigned()) then continue; end if;
    v_brand := v_row->>'brand_id';
    if v_brand is null and v_shift is not null then
      select s.brand_id into v_brand from public.shifts s where s.id = v_shift;
    end if;
    perform private.ops_maintenance_assert(v_actor, v_action, v_brand);
    if tg_table_name = 'swap_requests' and v_row->>'target_shift_id' is not null then
      select s.brand_id into v_target_brand from public.shifts s where s.id = v_row->>'target_shift_id';
      if v_target_brand is distinct from v_brand then
        perform private.ops_maintenance_assert(v_actor, v_action, v_target_brand);
      end if;
    end if;
  end loop;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

do $$
declare
  v_table record;
begin
  for v_table in select * from (values
    ('shifts','schedule'), ('shift_staffing_segments','staffing'), ('shift_registrations','staffing'),
    ('swap_requests','staffing'), ('dashboard_updates','live'), ('reports','reports'),
    ('operational_files','storage'), ('workforce_actual_segments','attendance'),
    ('workforce_attendance_import_batches','attendance'), ('workforce_attendance_import_rows','attendance'),
    ('workforce_rate_cards','payroll'), ('workforce_payroll_periods','payroll'), ('workforce_payroll_lines','payroll'),
    ('workforce_payroll_segment_decisions','payroll'), ('workforce_overtime_requests','payroll'),
    ('workforce_cancellation_compensation_cases','payroll'), ('workforce_payroll_adjustments','payroll')
  ) table_action(table_name, action)
  loop
    execute format('create trigger ops_maintenance_guard before insert or update or delete on public.%I
      for each row execute function private.ops_maintenance_guard_row(%L)', v_table.table_name, v_table.action);
  end loop;
end;
$$;

alter function public.replace_shift_assignment(text,text,text,text,text,integer,integer,timestamptz,text,boolean,uuid)
  set schema private;
revoke all on function private.replace_shift_assignment(text,text,text,text,text,integer,integer,timestamptz,text,boolean,uuid)
  from public, anon, authenticated, service_role;

create function public.replace_shift_assignment(
  p_shift_id text, p_staffing_segment_id text, p_registration_id text, p_replacement_user_id text, p_role text,
  p_expected_shift_version integer, p_expected_registration_version integer, p_effective_at timestamptz,
  p_reason text, p_is_emergency boolean, p_idempotency_key uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor text;
  v_transaction bigint;
  v_result jsonb;
begin
  if p_is_emergency and p_shift_id is not null and private.current_system_permission() = 'admin' then
    v_actor := private.ops_maintenance_actor(true);
    v_transaction := txid_current();
    insert into private.ops_maintenance_emergency_permits values (v_transaction, v_actor, p_shift_id);
  end if;

  v_result := private.replace_shift_assignment(p_shift_id, p_staffing_segment_id, p_registration_id,
    p_replacement_user_id, p_role, p_expected_shift_version, p_expected_registration_version,
    p_effective_at, p_reason, p_is_emergency, p_idempotency_key);

  if v_transaction is not null then
    delete from private.ops_maintenance_emergency_permits
      where transaction_id = v_transaction and account_id = v_actor and shift_id = p_shift_id;
  end if;
  return v_result;
end;
$$;

revoke all on function private.ops_maintenance_actor(boolean),
  private.ops_maintenance_assert(text,text,text), private.ops_maintenance_guard_row()
  from public, anon, authenticated, service_role;
revoke all on function public.ops_maintenance_admin(jsonb), public.ops_maintenance_feed(),
  public.ops_maintenance_receipt(uuid,text,text,uuid), public.ops_maintenance_assert_write(text,text),
  public.replace_shift_assignment(text,text,text,text,text,integer,integer,timestamptz,text,boolean,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.ops_maintenance_admin(jsonb), public.ops_maintenance_feed(),
  public.ops_maintenance_receipt(uuid,text,text,uuid), public.ops_maintenance_assert_write(text,text),
  public.replace_shift_assignment(text,text,text,text,text,integer,integer,timestamptz,text,boolean,uuid)
  to authenticated;

notify pgrst, 'reload schema';

COMMIT;
