-- Generated with Supabase CLI 3.4.0. Forward-only fix for hosted run47771506019.
BEGIN;
DO $guard$ BEGIN
  IF current_user <> 'postgres'
     OR to_regprocedure('private.emit_swap_notification()') IS NULL
     OR to_regprocedure('private.rc19_expire_unapproved_swaps()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
         WHERE tgrelid='public.swap_requests'::regclass
         AND tgname='swap_requests_notification_events' AND tgenabled <> 'D'
         AND tgfoid='private.emit_swap_notification()'::regprocedure) THEN
    RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='SWAP_EXPIRY_NOTIFICATION_BASELINE_REQUIRED';
  END IF;
END $guard$;

create or replace function private.emit_swap_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id text;
  participant_id text;
  recipient_id text;
  event_type text;
  title text;
  message text;
  related_id text;
begin
  -- Only the scheduler's non-notifying expiry transition may lack a user.
  -- SECURITY DEFINER current_user alone is not an authority check: retain
  -- the login role AND active SET ROLE checks to reject PostgREST/role spoofing.
  -- User notification-producing transitions still use the unchanged actor guard.
  IF TG_OP = 'UPDATE' AND OLD.status IN ('pending', 'accepted')
     AND NEW.status = 'cancelled' AND NEW.mode IN ('replacement', 'exchange')
     AND session_user = 'postgres'
     AND coalesce(current_setting('role', true), 'none') IN ('none', 'postgres')
     AND auth.uid() IS NULL
     AND current_setting('app.audit_source', true) = 'system'
     AND NEW.version = OLD.version + 1
     AND NEW.deleted_at IS NULL
     AND NEW.approval_history = OLD.approval_history || jsonb_build_array(NEW.approval_history->-1)
     AND NEW.approval_history->-1->>'actor_id' = 'system'
     AND NEW.approval_history->-1->>'action' = 'cancelled'
     AND NEW.approval_history->-1->>'reason' = 'SWAP_REQUEST_EXPIRED'
     AND NEW.approval_history->-1->>'from_status' = OLD.status::text
     AND NEW.approval_history->-1->>'to_status' = 'cancelled'
     AND (to_jsonb(NEW) - ARRAY['status','approval_history','version','updated_at'])
       = (to_jsonb(OLD) - ARRAY['status','approval_history','version','updated_at'])
     AND private.rc19_swap_expiry_due(private.rc19_swap_expiry_deadline(NEW), clock_timestamp()) THEN
    -- Existing event mapping does not emit cancelled/expired notifications.
    -- Audit and version triggers remain enabled; no actor is impersonated.
    RETURN NEW;
  END IF;
  actor_id := private.current_business_user_id();
  if actor_id is null then
    raise exception using errcode = '42501', message = 'AUTHENTICATION_REQUIRED';
  end if;
  related_id := new.id;
  if tg_op = 'INSERT' and new.status = 'pending' then
    participant_id := coalesce(new.counterpart_id, new.replacement_staff_id);
    if participant_id is not null then
      perform private.insert_notification(
        participant_id, 'swap_request', 'swap', 'info',
        'Swap request', 'A swap request needs your response.',
        'swap_request', related_id, '/swaps',
        'swap_request:' || related_id || ':' || participant_id
      );
    end if;
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
    event_type := case
      when new.status = 'accepted' then 'swap_accepted'
      when new.status = 'rejected' then 'swap_rejected'
      when new.status in ('approved', 'completed') then 'swap_approved'
      else null
    end;
    if event_type is null then return new; end if;
    title := case event_type
      when 'swap_accepted' then 'Swap accepted'
      when 'swap_rejected' then 'Swap rejected'
      else 'Swap approved'
    end;
    message := case event_type
      when 'swap_accepted' then 'The selected participant accepted the swap request.'
      when 'swap_rejected' then 'The swap request was rejected.'
      else 'Your swap request was completed.'
    end;
    for recipient_id in
      select distinct id from unnest(array_remove(array[new.requester_id, new.counterpart_id, new.replacement_staff_id], null)) as ids(id)
    loop
      perform private.insert_notification(
        recipient_id, event_type, 'swap', case when event_type = 'swap_rejected' then 'warning' else 'success' end,
        title, message, 'swap_request', related_id, '/swaps',
        event_type || ':' || related_id || ':' || recipient_id || ':' || new.status
      );
    end loop;
  end if;
  return new;
end;
$$;

-- CREATE OR REPLACE preserves the existing owner and ACL. No table/RLS,
-- scheduler, timing, notification payload, audit or retired RPC grant changes.
REVOKE ALL ON FUNCTION private.emit_swap_notification() FROM PUBLIC, anon, authenticated;
COMMIT;
