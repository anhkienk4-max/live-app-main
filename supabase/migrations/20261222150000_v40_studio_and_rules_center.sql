-- V40 Studio Coordinator (9-tab /resources) and Operations Rule Center (/rules).
-- Additive migration #174 following 20261222042300_ops_maintenance.sql.
-- Enforces server-authoritative concurrency, opening/buffer/overlap checks,
-- Leader Brand scope, Admin authority, and PR #201 ops_maintenance write guards.
BEGIN;

DO $dependencies$
BEGIN
  IF to_regclass('public.business_users') IS NULL
     OR to_regclass('public.brands') IS NULL
     OR to_regclass('public.platforms') IS NULL
     OR to_regclass('public.campaigns') IS NULL
     OR to_regclass('public.shifts') IS NULL
     OR to_regprocedure('private.current_business_user_id()') IS NULL
     OR to_regprocedure('private.current_business_user_is_active()') IS NULL
     OR to_regprocedure('private.current_system_permission()') IS NULL
     OR to_regprocedure('private.rc19_has_leader_brand_scope(text,text)') IS NULL
     OR to_regprocedure('private.ops_maintenance_assert(text,text,text)') IS NULL
     OR to_regprocedure('private.can_read_shift(text)') IS NULL THEN
    RAISE EXCEPTION 'V40_STUDIO_RULES_DEPENDENCIES_MISSING';
  END IF;
END;
$dependencies$;

CREATE TABLE public.studio_rooms (
  id text PRIMARY KEY DEFAULT ('studio-' || replace(gen_random_uuid()::text, '-', '')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  brand_id text REFERENCES public.brands(id) ON DELETE SET NULL,
  location text CHECK (location IS NULL OR length(btrim(location)) <= 200),
  layout text CHECK (layout IS NULL OR length(btrim(layout)) <= 120),
  equipment text[] NOT NULL DEFAULT '{}'::text[],
  ready boolean NOT NULL DEFAULT true,
  open_minute integer NOT NULL DEFAULT 0 CHECK (open_minute >= 0 AND open_minute < 1440),
  close_minute integer NOT NULL DEFAULT 1440 CHECK (close_minute > 0 AND close_minute <= 1440),
  setup_minutes integer NOT NULL DEFAULT 0 CHECK (setup_minutes >= 0 AND setup_minutes <= 240),
  clean_minutes integer NOT NULL DEFAULT 0 CHECK (clean_minutes >= 0 AND clean_minutes <= 240),
  hourly_cost_vnd integer CHECK (hourly_cost_vnd IS NULL OR hourly_cost_vnd >= 0),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by text REFERENCES public.business_users(id) ON DELETE RESTRICT,
  updated_by text REFERENCES public.business_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  archived_at timestamptz,
  archived_by text REFERENCES public.business_users(id) ON DELETE RESTRICT,
  deleted_at timestamptz
);

CREATE UNIQUE INDEX studio_rooms_norm_name_uidx
  ON public.studio_rooms (lower(btrim(name)))
  WHERE archived_at IS NULL AND deleted_at IS NULL;

CREATE INDEX studio_rooms_brand_idx ON public.studio_rooms (brand_id) WHERE archived_at IS NULL AND deleted_at IS NULL;

-- Backfill physical rooms only from non-empty distinct shifts.studio strings without altering shifts.
INSERT INTO public.studio_rooms (name)
SELECT DISTINCT btrim(s.studio)
FROM public.shifts AS s
WHERE s.studio IS NOT NULL
  AND length(btrim(s.studio)) BETWEEN 1 AND 120
ON CONFLICT DO NOTHING;

CREATE TABLE public.studio_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id text NOT NULL REFERENCES public.studio_rooms(id) ON DELETE RESTRICT,
  shift_id text REFERENCES public.shifts(id) ON DELETE SET NULL,
  brand_id text REFERENCES public.brands(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('live','production','livecut','prep','training','maintenance','blocked')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  updated_by text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  cancelled_by text REFERENCES public.business_users(id) ON DELETE SET NULL,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  CHECK (end_at > start_at),
  CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
);

CREATE INDEX studio_bookings_room_time_idx
  ON public.studio_bookings (room_id, start_at, end_at)
  WHERE status = 'active';

CREATE TABLE public.studio_allocation_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  assignments jsonb NOT NULL CHECK (jsonb_typeof(assignments) = 'array'),
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  created_by text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  archived_at timestamptz
);

CREATE TABLE public.studio_allocation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_key uuid NOT NULL DEFAULT gen_random_uuid(),
  actor_id text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('batch_assign','undo_batch','room_upsert','booking_upsert','booking_cancel')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  before_state jsonb,
  after_state jsonb NOT NULL,
  undone_at timestamptz,
  undone_by text REFERENCES public.business_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE INDEX studio_allocation_events_created_idx ON public.studio_allocation_events (created_at DESC, id);

CREATE TABLE public.ops_rule_reviews (
  rule_id text PRIMARY KEY CHECK (rule_id ~ '^QT-[0-9]{2,4}$'),
  review_state text NOT NULL DEFAULT 'unclassified' CHECK (review_state IN ('unclassified','review','mapped','gap')),
  note text CHECK (note IS NULL OR length(note) <= 2000),
  updated_by text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE TABLE public.ops_rule_guidance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id text NOT NULL CHECK (rule_id ~ '^QT-[0-9]{2,4}$'),
  brand_id text REFERENCES public.brands(id) ON DELETE RESTRICT,
  platform_id text REFERENCES public.platforms(id) ON DELETE RESTRICT,
  campaign_id text REFERENCES public.campaigns(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','superseded')),
  effective_from date,
  effective_until date,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  created_by text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  reviewed_by text REFERENCES public.business_users(id) ON DELETE RESTRICT,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  CHECK (effective_until IS NULL OR effective_from IS NULL OR effective_until >= effective_from)
);

CREATE INDEX ops_rule_guidance_lookup_idx ON public.ops_rule_guidance (rule_id, status, created_at DESC);

CREATE TABLE public.ops_rule_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id text NOT NULL,
  guidance_id uuid REFERENCES public.ops_rule_guidance(id) ON DELETE SET NULL,
  actor_id text NOT NULL REFERENCES public.business_users(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (length(btrim(action)) BETWEEN 1 AND 80),
  before_state jsonb,
  after_state jsonb NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE INDEX ops_rule_events_created_idx ON public.ops_rule_events (created_at DESC, id);

ALTER TABLE public.studio_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_allocation_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_allocation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_rule_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_rule_guidance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_rule_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.studio_rooms, public.studio_bookings, public.studio_allocation_plans,
  public.studio_allocation_events, public.ops_rule_reviews, public.ops_rule_guidance,
  public.ops_rule_events FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON public.studio_rooms, public.studio_bookings, public.studio_allocation_plans,
  public.studio_allocation_events, public.ops_rule_reviews, public.ops_rule_guidance,
  public.ops_rule_events TO authenticated;

CREATE POLICY studio_rooms_read ON public.studio_rooms
  FOR SELECT TO authenticated
  USING (
    (SELECT private.current_business_user_is_active())
    AND deleted_at IS NULL
    AND (
      (SELECT private.current_system_permission()) = 'admin'
      OR brand_id IS NULL
      OR (SELECT private.rc19_has_leader_brand_scope(brand_id, 'shifts.read'))
    )
  );

CREATE POLICY studio_bookings_read ON public.studio_bookings
  FOR SELECT TO authenticated
  USING (
    (SELECT private.current_business_user_is_active())
    AND (
      (SELECT private.current_system_permission()) = 'admin'
      OR brand_id IS NULL
      OR (SELECT private.rc19_has_leader_brand_scope(brand_id, 'shifts.read'))
      OR (shift_id IS NOT NULL AND (SELECT private.can_read_shift(shift_id)))
    )
  );

CREATE POLICY studio_plans_read ON public.studio_allocation_plans
  FOR SELECT TO authenticated
  USING (
    (SELECT private.current_business_user_is_active())
    AND archived_at IS NULL
    AND (SELECT private.current_system_permission()) IN ('admin','leader')
  );

CREATE POLICY studio_events_read ON public.studio_allocation_events
  FOR SELECT TO authenticated
  USING (
    (SELECT private.current_business_user_is_active())
    AND (SELECT private.current_system_permission()) IN ('admin','leader')
  );

CREATE POLICY ops_rule_reviews_read ON public.ops_rule_reviews
  FOR SELECT TO authenticated
  USING (
    (SELECT private.current_business_user_is_active())
    AND (SELECT private.current_system_permission()) IN ('admin','leader')
  );

CREATE POLICY ops_rule_guidance_read ON public.ops_rule_guidance
  FOR SELECT TO authenticated
  USING (
    (SELECT private.current_business_user_is_active())
    AND (
      (SELECT private.current_system_permission()) = 'admin'
      OR (
        (SELECT private.current_system_permission()) = 'leader'
        AND (
          brand_id IS NULL
          OR (SELECT private.rc19_has_leader_brand_scope(brand_id, 'shifts.read'))
        )
      )
    )
  );

CREATE POLICY ops_rule_events_read ON public.ops_rule_events
  FOR SELECT TO authenticated
  USING (
    (SELECT private.current_business_user_is_active())
    AND (SELECT private.current_system_permission()) IN ('admin','leader')
  );

-- Helper functions kept private and non-executable by public/authenticated roles.
CREATE FUNCTION private.v40_require_actor(p_admin boolean DEFAULT false)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.current_business_user_id();
  v_perm text := private.current_system_permission();
BEGIN
  IF v_actor IS NULL OR NOT private.current_business_user_is_active() THEN
    RAISE SQLSTATE '42501' USING MESSAGE = 'V40_PERMISSION_DENIED';
  END IF;
  IF p_admin AND v_perm IS DISTINCT FROM 'admin' THEN
    RAISE SQLSTATE '42501' USING MESSAGE = 'V40_ADMIN_REQUIRED';
  END IF;
  IF NOT p_admin AND v_perm NOT IN ('admin','leader') THEN
    RAISE SQLSTATE '42501' USING MESSAGE = 'V40_MANAGER_REQUIRED';
  END IF;
  RETURN v_actor;
END;
$$;

CREATE FUNCTION private.v40_fits_opening_hours(
  p_open_minute integer,
  p_close_minute integer,
  p_start_at timestamptz,
  p_end_at timestamptz
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_open integer := coalesce(p_open_minute, 0);
  v_close integer := coalesce(p_close_minute, 1440);
  v_base_day date;
  v_day date;
  v_win_start timestamptz;
  v_win_end timestamptz;
  v_offset integer;
BEGIN
  IF p_start_at IS NULL OR p_end_at IS NULL OR p_end_at <= p_start_at THEN
    RETURN false;
  END IF;
  IF v_open = 0 AND v_close = 1440 THEN
    RETURN true;
  END IF;
  v_base_day := (p_start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  FOR v_offset IN -1..1 LOOP
    v_day := v_base_day + v_offset;
    v_win_start := (v_day::timestamp + make_interval(mins => v_open)) AT TIME ZONE 'Asia/Ho_Chi_Minh';
    v_win_end := (v_day::timestamp + make_interval(mins => v_close + CASE WHEN v_close <= v_open THEN 1440 ELSE 0 END)) AT TIME ZONE 'Asia/Ho_Chi_Minh';
    IF p_start_at >= v_win_start AND p_end_at <= v_win_end THEN
      RETURN true;
    END IF;
  END LOOP;
  RETURN false;
END;
$$;

CREATE FUNCTION public.studio_upsert_room(p_command jsonb)
RETURNS public.studio_rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor(false);
  v_perm text := private.current_system_permission();
  v_id text := nullif(btrim(p_command->>'id'), '');
  v_name text := btrim(coalesce(p_command->>'name', ''));
  v_brand_id text := nullif(btrim(p_command->>'brand_id'), '');
  v_location text := nullif(btrim(p_command->>'location'), '');
  v_layout text := nullif(btrim(p_command->>'layout'), '');
  v_equipment text[];
  v_ready boolean := coalesce((p_command->>'ready')::boolean, true);
  v_open integer := coalesce((p_command->>'open_minute')::integer, 0);
  v_close integer := coalesce((p_command->>'close_minute')::integer, 1440);
  v_setup integer := coalesce((p_command->>'setup_minutes')::integer, 0);
  v_clean integer := coalesce((p_command->>'clean_minutes')::integer, 0);
  v_cost integer := (p_command->>'hourly_cost_vnd')::integer;
  v_notes text := nullif(p_command->>'notes', '');
  v_expected_version integer := (p_command->>'expected_version')::integer;
  v_reason text := coalesce(nullif(btrim(p_command->>'reason'), ''), 'Studio catalog update');
  v_existing public.studio_rooms%rowtype;
  v_saved public.studio_rooms%rowtype;
BEGIN
  IF v_name = '' OR length(v_name) > 120 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_ROOM_NAME_INVALID';
  END IF;
  IF v_perm <> 'admin' THEN
    IF v_brand_id IS NULL OR NOT private.rc19_has_leader_brand_scope(v_brand_id, 'shifts.manage') THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_BRAND_SCOPE_DENIED';
    END IF;
  END IF;

  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_brand_id);

  SELECT coalesce(array_agg(btrim(v)) FILTER (WHERE length(btrim(v)) > 0), '{}'::text[])
  INTO v_equipment
  FROM jsonb_array_elements_text(coalesce(p_command->'equipment', '[]'::jsonb)) AS v;

  IF v_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.studio_rooms WHERE id = v_id AND deleted_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_ROOM_NOT_FOUND';
    END IF;
    IF v_perm <> 'admin' AND (v_existing.brand_id IS NULL OR NOT private.rc19_has_leader_brand_scope(v_existing.brand_id, 'shifts.manage')) THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_BRAND_SCOPE_DENIED';
    END IF;
    IF v_expected_version IS NOT NULL AND v_existing.version <> v_expected_version THEN
      RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'STUDIO_STALE_ROOM_VERSION';
    END IF;
    UPDATE public.studio_rooms
    SET name = v_name,
        brand_id = v_brand_id,
        location = v_location,
        layout = v_layout,
        equipment = v_equipment,
        ready = v_ready,
        open_minute = v_open,
        close_minute = v_close,
        setup_minutes = v_setup,
        clean_minutes = v_clean,
        hourly_cost_vnd = v_cost,
        notes = v_notes,
        version = version + 1,
        updated_by = v_actor,
        updated_at = statement_timestamp()
    WHERE id = v_id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.studio_rooms (
      name, brand_id, location, layout, equipment, ready,
      open_minute, close_minute, setup_minutes, clean_minutes, hourly_cost_vnd,
      notes, created_by, updated_by
    ) VALUES (
      v_name, v_brand_id, v_location, v_layout, v_equipment, v_ready,
      v_open, v_close, v_setup, v_clean, v_cost,
      v_notes, v_actor, v_actor
    )
    RETURNING * INTO v_saved;
  END IF;

  INSERT INTO public.studio_allocation_events (actor_id, action, reason, before_state, after_state)
  VALUES (
    v_actor,
    'room_upsert',
    v_reason,
    CASE WHEN v_existing.id IS NOT NULL THEN to_jsonb(v_existing) ELSE NULL END,
    to_jsonb(v_saved)
  );

  RETURN v_saved;
END;
$$;

CREATE FUNCTION public.studio_upsert_booking(p_command jsonb)
RETURNS public.studio_bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor(false);
  v_perm text := private.current_system_permission();
  v_id uuid := nullif(btrim(p_command->>'id'), '')::uuid;
  v_room_id text := nullif(btrim(p_command->>'room_id'), '');
  v_shift_id text := nullif(btrim(p_command->>'shift_id'), '');
  v_brand_id text := nullif(btrim(p_command->>'brand_id'), '');
  v_kind text := nullif(btrim(p_command->>'kind'), '');
  v_title text := btrim(coalesce(p_command->>'title', ''));
  v_notes text := nullif(p_command->>'notes', '');
  v_start timestamptz := (p_command->>'start_at')::timestamptz;
  v_end timestamptz := (p_command->>'end_at')::timestamptz;
  v_expected_version integer := (p_command->>'expected_version')::integer;
  v_reason text := coalesce(nullif(btrim(p_command->>'reason'), ''), 'Studio booking update');
  v_room public.studio_rooms%rowtype;
  v_existing public.studio_bookings%rowtype;
  v_saved public.studio_bookings%rowtype;
  v_conflict text;
BEGIN
  IF v_room_id IS NULL OR v_title = '' OR v_start IS NULL OR v_end IS NULL OR v_end <= v_start THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_BOOKING_INVALID';
  END IF;

  SELECT * INTO v_room FROM public.studio_rooms WHERE id = v_room_id AND archived_at IS NULL AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_ROOM_NOT_FOUND';
  END IF;
  IF NOT v_room.ready AND v_kind NOT IN ('maintenance','blocked') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_ROOM_NOT_READY';
  END IF;

  v_brand_id := coalesce(v_brand_id, v_room.brand_id);
  IF v_perm <> 'admin' THEN
    IF v_brand_id IS NULL OR NOT private.rc19_has_leader_brand_scope(v_brand_id, 'shifts.manage') THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_BRAND_SCOPE_DENIED';
    END IF;
  END IF;

  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_brand_id);

  IF v_kind NOT IN ('maintenance','blocked')
     AND NOT private.v40_fits_opening_hours(v_room.open_minute, v_room.close_minute, v_start, v_end) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_OUTSIDE_OPENING_HOURS';
  END IF;

  IF v_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.studio_bookings WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_BOOKING_NOT_FOUND';
    END IF;
    IF v_expected_version IS NOT NULL AND v_existing.version <> v_expected_version THEN
      RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'STUDIO_STALE_BOOKING_VERSION';
    END IF;
  END IF;

  -- Overlap against active bookings in same room
  SELECT b.id::text INTO v_conflict
  FROM public.studio_bookings AS b
  WHERE b.room_id = v_room_id
    AND b.status = 'active'
    AND (v_id IS NULL OR b.id <> v_id)
    AND b.start_at < v_end
    AND b.end_at > v_start
  LIMIT 1;
  IF v_conflict IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'STUDIO_BOOKING_OVERLAP';
  END IF;

  -- Overlap against active assigned shifts in same room (including setup/clean buffer)
  SELECT s.id INTO v_conflict
  FROM public.shifts AS s
  WHERE s.deleted_at IS NULL
    AND s.archived_at IS NULL
    AND s.status <> 'cancelled'
    AND (v_shift_id IS NULL OR s.id <> v_shift_id)
    AND s.studio IS NOT NULL
    AND lower(btrim(s.studio)) = lower(btrim(v_room.name))
    AND (s.start_at - make_interval(mins => v_room.setup_minutes)) < v_end
    AND (s.end_at + make_interval(mins => v_room.clean_minutes)) > v_start
  LIMIT 1;
  IF v_conflict IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'STUDIO_SHIFT_OVERLAP';
  END IF;

  IF v_id IS NOT NULL THEN
    UPDATE public.studio_bookings
    SET room_id = v_room_id,
        shift_id = v_shift_id,
        brand_id = v_brand_id,
        kind = v_kind,
        title = v_title,
        notes = v_notes,
        start_at = v_start,
        end_at = v_end,
        status = 'active',
        cancelled_at = NULL,
        cancelled_by = NULL,
        version = version + 1,
        updated_by = v_actor,
        updated_at = statement_timestamp()
    WHERE id = v_id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.studio_bookings (
      room_id, shift_id, brand_id, kind, title, notes, start_at, end_at, created_by, updated_by
    ) VALUES (
      v_room_id, v_shift_id, v_brand_id, v_kind, v_title, v_notes, v_start, v_end, v_actor, v_actor
    )
    RETURNING * INTO v_saved;
  END IF;

  INSERT INTO public.studio_allocation_events (actor_id, action, reason, before_state, after_state)
  VALUES (
    v_actor,
    'booking_upsert',
    v_reason,
    CASE WHEN v_existing.id IS NOT NULL THEN to_jsonb(v_existing) ELSE NULL END,
    to_jsonb(v_saved)
  );

  RETURN v_saved;
END;
$$;

CREATE FUNCTION public.studio_cancel_booking(
  p_booking_id uuid,
  p_expected_version integer,
  p_reason text
)
RETURNS public.studio_bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor(false);
  v_perm text := private.current_system_permission();
  v_existing public.studio_bookings%rowtype;
  v_saved public.studio_bookings%rowtype;
BEGIN
  SELECT * INTO v_existing FROM public.studio_bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_BOOKING_NOT_FOUND';
  END IF;
  IF v_perm <> 'admin' THEN
    IF v_existing.brand_id IS NULL OR NOT private.rc19_has_leader_brand_scope(v_existing.brand_id, 'shifts.manage') THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_BRAND_SCOPE_DENIED';
    END IF;
  END IF;
  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_existing.brand_id);

  IF p_expected_version IS NOT NULL AND v_existing.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'STUDIO_STALE_BOOKING_VERSION';
  END IF;
  IF v_existing.status = 'cancelled' THEN
    RETURN v_existing;
  END IF;

  UPDATE public.studio_bookings
  SET status = 'cancelled',
      cancelled_at = statement_timestamp(),
      cancelled_by = v_actor,
      version = version + 1,
      updated_by = v_actor,
      updated_at = statement_timestamp()
  WHERE id = p_booking_id
  RETURNING * INTO v_saved;

  INSERT INTO public.studio_allocation_events (actor_id, action, reason, before_state, after_state)
  VALUES (v_actor, 'booking_cancel', coalesce(nullif(btrim(p_reason), ''), 'Cancelled booking'), to_jsonb(v_existing), to_jsonb(v_saved));

  RETURN v_saved;
END;
$$;

CREATE FUNCTION public.studio_batch_assign_rooms(
  p_assignments jsonb,
  p_expected_versions jsonb,
  p_reason text,
  p_is_undo boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor(false);
  v_perm text := private.current_system_permission();
  v_item jsonb;
  v_shift_id text;
  v_target_studio text;
  v_expected_ver integer;
  v_shift public.shifts%rowtype;
  v_room public.studio_rooms%rowtype;
  v_before jsonb := '[]'::jsonb;
  v_after jsonb := '[]'::jsonb;
  v_shift_ids text[];
  v_norm_rooms text[];
  v_start_buf timestamptz;
  v_end_buf timestamptz;
  v_conflict text;
  v_event public.studio_allocation_events%rowtype;
  v_reason text := coalesce(nullif(btrim(p_reason), ''), 'Studio batch allocation');
BEGIN
  IF p_assignments IS NULL OR jsonb_typeof(p_assignments) <> 'array' OR jsonb_array_length(p_assignments) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_BATCH_EMPTY';
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS _v40_batch_targets (
    shift_id text PRIMARY KEY,
    target_studio text,
    expected_version integer
  ) ON COMMIT DROP;
  TRUNCATE TABLE _v40_batch_targets;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_assignments) LOOP
    v_shift_id := nullif(btrim(v_item->>'shift_id'), '');
    v_target_studio := nullif(btrim(v_item->>'studio'), '');
    IF v_shift_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_SHIFT_ID_REQUIRED';
    END IF;
    v_expected_ver := (p_expected_versions->>v_shift_id)::integer;
    INSERT INTO _v40_batch_targets (shift_id, target_studio, expected_version)
    VALUES (v_shift_id, v_target_studio, v_expected_ver)
    ON CONFLICT (shift_id) DO UPDATE
      SET target_studio = EXCLUDED.target_studio,
          expected_version = EXCLUDED.expected_version;
  END LOOP;

  SELECT array_agg(shift_id ORDER BY shift_id),
         array_agg(DISTINCT lower(btrim(target_studio))) FILTER (WHERE target_studio IS NOT NULL)
  INTO v_shift_ids, v_norm_rooms
  FROM _v40_batch_targets;

  -- Lock target rooms first in deterministic order to prevent concurrent double-booking races
  IF v_norm_rooms IS NOT NULL AND cardinality(v_norm_rooms) > 0 THEN
    PERFORM 1 FROM public.studio_rooms
    WHERE deleted_at IS NULL AND archived_at IS NULL AND lower(btrim(name)) = ANY(v_norm_rooms)
    ORDER BY id FOR UPDATE;
  END IF;

  -- Lock target shifts in deterministic order
  PERFORM 1 FROM public.shifts WHERE id = ANY(v_shift_ids) ORDER BY id FOR UPDATE;

  -- Validate every shift in the batch before applying any change
  FOR v_shift_id, v_target_studio, v_expected_ver IN
    SELECT shift_id, target_studio, expected_version FROM _v40_batch_targets ORDER BY shift_id
  LOOP
    SELECT * INTO v_shift FROM public.shifts WHERE id = v_shift_id;
    IF NOT FOUND OR v_shift.deleted_at IS NOT NULL OR v_shift.archived_at IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_SHIFT_NOT_FOUND';
    END IF;

    IF v_perm <> 'admin' AND NOT private.rc19_has_leader_brand_scope(v_shift.brand_id, 'shifts.manage') THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_SHIFT_SCOPE_DENIED';
    END IF;

    PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_shift.brand_id);

    IF v_shift.status IN ('live','paused','completed','cancelled') OR v_shift.registration_locked THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_SHIFT_NOT_EDITABLE';
    END IF;
    IF v_expected_ver IS NULL OR v_shift.version <> v_expected_ver THEN
      RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'STUDIO_STALE_SHIFT_VERSION';
    END IF;

    v_before := v_before || jsonb_build_object(
      'shift_id', v_shift.id, 'studio', v_shift.studio, 'version', v_shift.version
    );

    IF v_target_studio IS NOT NULL THEN
      SELECT * INTO v_room FROM public.studio_rooms
      WHERE deleted_at IS NULL AND archived_at IS NULL AND lower(btrim(name)) = lower(btrim(v_target_studio))
      LIMIT 1;
      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_ROOM_NOT_FOUND';
      END IF;
      IF NOT v_room.ready THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_ROOM_NOT_READY';
      END IF;
      IF v_room.brand_id IS NOT NULL AND v_room.brand_id IS DISTINCT FROM v_shift.brand_id THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_ROOM_BRAND_MISMATCH';
      END IF;

      v_start_buf := v_shift.start_at - make_interval(mins => v_room.setup_minutes);
      v_end_buf := v_shift.end_at + make_interval(mins => v_room.clean_minutes);

      IF NOT private.v40_fits_opening_hours(v_room.open_minute, v_room.close_minute, v_start_buf, v_end_buf) THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_OUTSIDE_OPENING_HOURS';
      END IF;

      -- Check active bookings on target room
      SELECT b.id::text INTO v_conflict
      FROM public.studio_bookings AS b
      WHERE b.room_id = v_room.id
        AND b.status = 'active'
        AND b.start_at < v_end_buf
        AND b.end_at > v_start_buf
      LIMIT 1;
      IF v_conflict IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'STUDIO_BOOKING_OVERLAP';
      END IF;

      -- Check effective post-batch shifts assigned to the same room (catches hidden conflicts too!)
      SELECT s2.id INTO v_conflict
      FROM public.shifts AS s2
      LEFT JOIN _v40_batch_targets AS bt ON bt.shift_id = s2.id
      WHERE s2.id <> v_shift.id
        AND s2.deleted_at IS NULL
        AND s2.archived_at IS NULL
        AND s2.status <> 'cancelled'
        AND lower(btrim(coalesce(
          CASE WHEN bt.shift_id IS NOT NULL THEN bt.target_studio ELSE s2.studio END, ''
        ))) = lower(btrim(v_room.name))
        AND (s2.start_at - make_interval(mins => v_room.setup_minutes)) < v_end_buf
        AND (s2.end_at + make_interval(mins => v_room.clean_minutes)) > v_start_buf
      LIMIT 1;
      IF v_conflict IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'STUDIO_ROOM_SHIFT_OVERLAP';
      END IF;
    END IF;
  END LOOP;

  -- Apply updates and record resulting versions
  FOR v_shift_id, v_target_studio IN
    SELECT shift_id, target_studio FROM _v40_batch_targets ORDER BY shift_id
  LOOP
    UPDATE public.shifts
    SET studio = v_target_studio,
        updated_by = v_actor,
        updated_at = statement_timestamp()
    WHERE id = v_shift_id
    RETURNING * INTO v_shift;

    v_after := v_after || jsonb_build_object(
      'shift_id', v_shift.id, 'studio', v_shift.studio, 'version', v_shift.version
    );
  END LOOP;

  INSERT INTO public.studio_allocation_events (actor_id, action, reason, before_state, after_state)
  VALUES (
    v_actor,
    CASE WHEN p_is_undo THEN 'undo_batch' ELSE 'batch_assign' END,
    v_reason,
    v_before,
    v_after
  )
  RETURNING * INTO v_event;

  RETURN jsonb_build_object(
    'event_id', v_event.id,
    'action', v_event.action,
    'before', v_before,
    'after', v_after
  );
END;
$$;

CREATE FUNCTION public.studio_undo_allocation_batch(p_event_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor(false);
  v_evt public.studio_allocation_events%rowtype;
  v_assignments jsonb := '[]'::jsonb;
  v_versions jsonb := '{}'::jsonb;
  v_row jsonb;
  v_after_row jsonb;
  v_res jsonb;
BEGIN
  SELECT * INTO v_evt FROM public.studio_allocation_events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND OR v_evt.action <> 'batch_assign' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_UNDO_EVENT_NOT_FOUND';
  END IF;
  IF v_evt.undone_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_BATCH_ALREADY_UNDONE';
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(coalesce(v_evt.before_state, '[]'::jsonb)) LOOP
    SELECT a INTO v_after_row
    FROM jsonb_array_elements(v_evt.after_state) AS a
    WHERE a->>'shift_id' = v_row->>'shift_id'
    LIMIT 1;
    v_assignments := v_assignments || jsonb_build_object(
      'shift_id', v_row->>'shift_id',
      'studio', v_row->>'studio'
    );
    v_versions := v_versions || jsonb_build_object(
      v_row->>'shift_id', (v_after_row->>'version')::integer
    );
  END LOOP;

  v_res := public.studio_batch_assign_rooms(
    v_assignments,
    v_versions,
    coalesce(nullif(btrim(p_reason), ''), 'Undo batch ' || p_event_id::text),
    true
  );

  UPDATE public.studio_allocation_events
  SET undone_at = statement_timestamp(),
      undone_by = v_actor
  WHERE id = p_event_id;

  RETURN v_res;
END;
$$;

CREATE FUNCTION public.studio_save_allocation_plan(p_name text, p_assignments jsonb, p_notes text DEFAULT NULL)
RETURNS public.studio_allocation_plans
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor(false);
  v_plan public.studio_allocation_plans%rowtype;
BEGIN
  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', NULL);
  INSERT INTO public.studio_allocation_plans (name, assignments, notes, created_by)
  VALUES (btrim(p_name), p_assignments, nullif(p_notes, ''), v_actor)
  RETURNING * INTO v_plan;
  RETURN v_plan;
END;
$$;

CREATE FUNCTION public.studio_archive_allocation_plan(p_plan_id uuid)
RETURNS public.studio_allocation_plans
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor(false);
  v_perm text := private.current_system_permission();
  v_plan public.studio_allocation_plans%rowtype;
BEGIN
  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', NULL);
  SELECT * INTO v_plan FROM public.studio_allocation_plans WHERE id = p_plan_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_PLAN_NOT_FOUND';
  END IF;
  IF v_perm <> 'admin' AND v_plan.created_by <> v_actor THEN
    RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_PLAN_OWNER_OR_ADMIN_REQUIRED';
  END IF;
  UPDATE public.studio_allocation_plans
  SET archived_at = statement_timestamp(), updated_at = statement_timestamp()
  WHERE id = p_plan_id
  RETURNING * INTO v_plan;
  RETURN v_plan;
END;
$$;

CREATE FUNCTION public.ops_rule_upsert_review(
  p_rule_id text,
  p_review_state text,
  p_note text,
  p_expected_version integer DEFAULT NULL
)
RETURNS public.ops_rule_reviews
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor(false);
  v_existing public.ops_rule_reviews%rowtype;
  v_saved public.ops_rule_reviews%rowtype;
BEGIN
  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', NULL);
  SELECT * INTO v_existing FROM public.ops_rule_reviews WHERE rule_id = p_rule_id FOR UPDATE;
  IF FOUND THEN
    IF p_expected_version IS NOT NULL AND v_existing.version <> p_expected_version THEN
      RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'RULE_REVIEW_STALE_VERSION';
    END IF;
    UPDATE public.ops_rule_reviews
    SET review_state = p_review_state,
        note = nullif(p_note, ''),
        updated_by = v_actor,
        updated_at = statement_timestamp(),
        version = version + 1
    WHERE rule_id = p_rule_id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.ops_rule_reviews (rule_id, review_state, note, updated_by)
    VALUES (p_rule_id, p_review_state, nullif(p_note, ''), v_actor)
    RETURNING * INTO v_saved;
  END IF;

  INSERT INTO public.ops_rule_events (rule_id, actor_id, action, before_state, after_state, reason)
  VALUES (
    p_rule_id,
    v_actor,
    'review_updated',
    CASE WHEN v_existing.rule_id IS NOT NULL THEN to_jsonb(v_existing) ELSE NULL END,
    to_jsonb(v_saved),
    coalesce(nullif(btrim(p_note), ''), 'Review status set to ' || p_review_state)
  );
  RETURN v_saved;
END;
$$;

CREATE FUNCTION public.ops_rule_submit_guidance(p_command jsonb)
RETURNS public.ops_rule_guidance
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor(false);
  v_perm text := private.current_system_permission();
  v_rule_id text := btrim(coalesce(p_command->>'rule_id', ''));
  v_brand_id text := nullif(btrim(p_command->>'brand_id'), '');
  v_platform_id text := nullif(btrim(p_command->>'platform_id'), '');
  v_campaign_id text := nullif(btrim(p_command->>'campaign_id'), '');
  v_title text := btrim(coalesce(p_command->>'title', ''));
  v_body text := btrim(coalesce(p_command->>'body', ''));
  v_reason text := btrim(coalesce(p_command->>'reason', 'Submitted guidance revision'));
  v_from date := (p_command->>'effective_from')::date;
  v_until date := (p_command->>'effective_until')::date;
  v_next_rev integer;
  v_saved public.ops_rule_guidance%rowtype;
BEGIN
  IF v_perm <> 'admin' THEN
    IF v_brand_id IS NULL OR NOT private.rc19_has_leader_brand_scope(v_brand_id, 'shifts.manage') THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'RULE_BRAND_SCOPE_DENIED';
    END IF;
  END IF;
  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_brand_id);

  SELECT coalesce(max(g.revision), 0) + 1
  INTO v_next_rev
  FROM public.ops_rule_guidance AS g
  WHERE g.rule_id = v_rule_id
    AND g.brand_id IS NOT DISTINCT FROM v_brand_id
    AND g.platform_id IS NOT DISTINCT FROM v_platform_id
    AND g.campaign_id IS NOT DISTINCT FROM v_campaign_id;

  INSERT INTO public.ops_rule_guidance (
    rule_id, brand_id, platform_id, campaign_id, title, body, status,
    effective_from, effective_until, revision, reason, created_by
  ) VALUES (
    v_rule_id, v_brand_id, v_platform_id, v_campaign_id, v_title, v_body, 'pending',
    v_from, v_until, v_next_rev, v_reason, v_actor
  )
  RETURNING * INTO v_saved;

  INSERT INTO public.ops_rule_events (rule_id, guidance_id, actor_id, action, before_state, after_state, reason)
  VALUES (v_rule_id, v_saved.id, v_actor, 'guidance_submitted', NULL, to_jsonb(v_saved), v_reason);

  RETURN v_saved;
END;
$$;

CREATE FUNCTION public.ops_rule_review_guidance(
  p_guidance_id uuid,
  p_decision text,
  p_reason text
)
RETURNS public.ops_rule_guidance
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor(true);
  v_existing public.ops_rule_guidance%rowtype;
  v_saved public.ops_rule_guidance%rowtype;
BEGIN
  IF p_decision NOT IN ('approved','rejected') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'RULE_DECISION_INVALID';
  END IF;
  SELECT * INTO v_existing FROM public.ops_rule_guidance WHERE id = p_guidance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'RULE_GUIDANCE_NOT_FOUND';
  END IF;
  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_existing.brand_id);

  IF v_existing.status <> 'pending' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'RULE_GUIDANCE_NOT_PENDING';
  END IF;

  IF p_decision = 'approved' THEN
    UPDATE public.ops_rule_guidance
    SET status = 'superseded',
        updated_at = statement_timestamp()
    WHERE rule_id = v_existing.rule_id
      AND brand_id IS NOT DISTINCT FROM v_existing.brand_id
      AND platform_id IS NOT DISTINCT FROM v_existing.platform_id
      AND campaign_id IS NOT DISTINCT FROM v_existing.campaign_id
      AND status = 'approved'
      AND id <> p_guidance_id;
  END IF;

  UPDATE public.ops_rule_guidance
  SET status = p_decision,
      reviewed_by = v_actor,
      reviewed_at = statement_timestamp(),
      updated_at = statement_timestamp()
  WHERE id = p_guidance_id
  RETURNING * INTO v_saved;

  INSERT INTO public.ops_rule_events (rule_id, guidance_id, actor_id, action, before_state, after_state, reason)
  VALUES (
    v_existing.rule_id,
    v_saved.id,
    v_actor,
    'guidance_' || p_decision,
    to_jsonb(v_existing),
    to_jsonb(v_saved),
    coalesce(nullif(btrim(p_reason), ''), p_decision)
  );

  RETURN v_saved;
END;
$$;

REVOKE ALL ON FUNCTION private.v40_require_actor(boolean),
  private.v40_fits_opening_hours(integer,integer,timestamptz,timestamptz)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.studio_upsert_room(jsonb),
  public.studio_upsert_booking(jsonb),
  public.studio_cancel_booking(uuid,integer,text),
  public.studio_batch_assign_rooms(jsonb,jsonb,text,boolean),
  public.studio_undo_allocation_batch(uuid,text),
  public.studio_save_allocation_plan(text,jsonb,text),
  public.studio_archive_allocation_plan(uuid),
  public.ops_rule_upsert_review(text,text,text,integer),
  public.ops_rule_submit_guidance(jsonb),
  public.ops_rule_review_guidance(uuid,text,text)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.studio_upsert_room(jsonb),
  public.studio_upsert_booking(jsonb),
  public.studio_cancel_booking(uuid,integer,text),
  public.studio_batch_assign_rooms(jsonb,jsonb,text,boolean),
  public.studio_undo_allocation_batch(uuid,text),
  public.studio_save_allocation_plan(text,jsonb,text),
  public.studio_archive_allocation_plan(uuid),
  public.ops_rule_upsert_review(text,text,text,integer),
  public.ops_rule_submit_guidance(jsonb),
  public.ops_rule_review_guidance(uuid,text,text)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
