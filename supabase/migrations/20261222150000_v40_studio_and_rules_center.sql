-- V40 Studio Coordinator (9-tab /resources) and Operations Rule Center (/rules).
-- Additive migration #174 following 20261222042300_ops_maintenance.sql.
-- Enforces server-authoritative concurrency, opening/buffer/overlap checks,
-- dynamic RBAC + account overrides, scoped RLS, idempotency receipts,
-- public.shifts room-overlap protection across all write paths, audit/notifications,
-- and PR #201 ops_maintenance write guards.
BEGIN;

DO $dependencies$
BEGIN
  IF to_regclass('public.business_users') IS NULL
     OR to_regclass('public.brands') IS NULL
     OR to_regclass('public.platforms') IS NULL
     OR to_regclass('public.campaigns') IS NULL
     OR to_regclass('public.shifts') IS NULL
     OR to_regclass('public.audit_logs') IS NULL
     OR to_regclass('public.notifications') IS NULL
     OR to_regprocedure('private.current_business_user_id()') IS NULL
     OR to_regprocedure('private.current_business_user_is_active()') IS NULL
     OR to_regprocedure('private.current_system_permission()') IS NULL
     OR to_regprocedure('private.rbac_has_permission(text)') IS NULL
     OR to_regprocedure('private.rc19_has_leader_brand_scope(text,text)') IS NULL
     OR to_regprocedure('private.ops_maintenance_assert(text,text,text)') IS NULL
     OR to_regprocedure('private.can_read_shift(text)') IS NULL
     OR to_regprocedure('private.insert_notification(text,text,text,text,text,text,text,text,text,text)') IS NULL
     OR to_regprocedure('private.audit_sanitize_row(jsonb)') IS NULL
     OR to_regprocedure('public.normalize_shift_qualifier(text)') IS NULL THEN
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
  ON public.studio_rooms (public.normalize_shift_qualifier(name))
  WHERE archived_at IS NULL AND deleted_at IS NULL;

CREATE INDEX studio_rooms_brand_idx ON public.studio_rooms (brand_id) WHERE archived_at IS NULL AND deleted_at IS NULL;

-- Backfill physical rooms from non-empty distinct normalized shifts.studio strings without altering shifts.
INSERT INTO public.studio_rooms (name)
SELECT DISTINCT ON (public.normalize_shift_qualifier(s.studio)) btrim(s.studio)
FROM public.shifts AS s
WHERE s.studio IS NOT NULL
  AND length(btrim(s.studio)) BETWEEN 1 AND 120
  AND public.normalize_shift_qualifier(s.studio) <> ''
ORDER BY public.normalize_shift_qualifier(s.studio), length(btrim(s.studio)) ASC, btrim(s.studio) ASC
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

CREATE TABLE public.v40_idempotency_receipts (
  actor_id text NOT NULL REFERENCES public.business_users(id) ON DELETE CASCADE,
  operation text NOT NULL CHECK (length(btrim(operation)) BETWEEN 1 AND 80),
  idempotency_key text NOT NULL CHECK (length(btrim(idempotency_key)) BETWEEN 8 AND 128),
  request_hash text NOT NULL CHECK (length(request_hash) = 64),
  response_payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (actor_id, operation, idempotency_key)
);

CREATE INDEX v40_idempotency_created_idx ON public.v40_idempotency_receipts (created_at DESC);

ALTER TABLE public.studio_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_allocation_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studio_allocation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_rule_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_rule_guidance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_rule_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.v40_idempotency_receipts ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.v40_idempotency_receipts FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.studio_rooms, public.studio_bookings, public.studio_allocation_plans,
  public.studio_allocation_events, public.ops_rule_reviews, public.ops_rule_guidance,
  public.ops_rule_events, public.v40_idempotency_receipts FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON public.studio_rooms, public.studio_bookings, public.studio_allocation_plans,
  public.studio_allocation_events, public.ops_rule_reviews, public.ops_rule_guidance,
  public.ops_rule_events TO authenticated;

-- Private authorization, scope, idempotency, locking, audit & notification helpers.
CREATE FUNCTION private.v40_has_studio_privilege()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.current_business_user_is_active()
    AND (
      private.current_system_permission() = 'admin'
      OR (
        private.current_system_permission() = 'leader'
        AND private.rbac_has_permission('shifts.assign_staff')
      )
    );
$$;

CREATE FUNCTION private.v40_has_rules_privilege(p_admin boolean DEFAULT false)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.current_business_user_is_active()
    AND CASE
      WHEN p_admin THEN private.current_system_permission() = 'admin' AND private.rbac_has_permission('settings.admin')
      ELSE (
        (private.current_system_permission() = 'admin' AND private.rbac_has_permission('settings.admin'))
        OR (private.current_system_permission() = 'leader' AND private.rbac_has_permission('settings.leader'))
      )
    END;
$$;

CREATE FUNCTION private.v40_require_actor(p_mode text DEFAULT 'studio')
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.current_business_user_id();
BEGIN
  IF v_actor IS NULL OR NOT private.current_business_user_is_active() THEN
    RAISE SQLSTATE '42501' USING MESSAGE = 'V40_PERMISSION_DENIED';
  END IF;
  IF p_mode = 'admin' THEN
    IF NOT private.v40_has_rules_privilege(true) THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'V40_ADMIN_REQUIRED';
    END IF;
  ELSIF p_mode = 'rules' THEN
    IF NOT private.v40_has_rules_privilege(false) THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'V40_RULES_PERMISSION_DENIED';
    END IF;
  ELSE
    IF NOT private.v40_has_studio_privilege() THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'V40_STUDIO_PERMISSION_DENIED';
    END IF;
  END IF;
  RETURN v_actor;
END;
$$;

-- Backward-compatible 1-arg wrapper (unused directly by external roles, preserved cleanly).
CREATE FUNCTION private.v40_require_actor(p_admin boolean)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.v40_require_actor(CASE WHEN p_admin THEN 'admin' ELSE 'studio' END);
$$;

CREATE FUNCTION private.v40_can_read_studio_assignments(p_created_by text, p_assignments jsonb)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.current_business_user_id();
  v_perm text := private.current_system_permission();
BEGIN
  IF NOT private.current_business_user_is_active() THEN
    RETURN false;
  END IF;
  IF v_perm = 'admin' THEN
    RETURN true;
  END IF;
  IF NOT private.v40_has_studio_privilege() THEN
    RETURN false;
  END IF;
  IF p_assignments IS NULL OR jsonb_typeof(p_assignments) <> 'array' THEN
    RETURN false;
  END IF;
  IF jsonb_array_length(p_assignments) = 0 THEN
    RETURN p_created_by = v_actor;
  END IF;
  RETURN NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_assignments) AS elem
    LEFT JOIN public.shifts AS sh ON sh.id = (elem->>'shift_id')
    WHERE sh.id IS NULL
       OR sh.deleted_at IS NOT NULL
       OR sh.archived_at IS NOT NULL
       OR NOT private.can_read_shift(sh.id)
       OR NOT private.rc19_has_leader_brand_scope(sh.brand_id, 'shifts.read')
  );
END;
$$;

CREATE FUNCTION private.v40_can_read_studio_event(p_action text, p_before jsonb, p_after jsonb)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_perm text := private.current_system_permission();
  v_before_brand text;
  v_after_brand text;
  v_shift_id text;
BEGIN
  IF NOT private.current_business_user_is_active() THEN
    RETURN false;
  END IF;
  IF v_perm = 'admin' THEN
    RETURN true;
  END IF;
  IF NOT private.v40_has_studio_privilege() THEN
    RETURN false;
  END IF;

  IF p_action = 'room_upsert' THEN
    v_after_brand := nullif(btrim(p_after->>'brand_id'), '');
    v_before_brand := nullif(btrim(p_before->>'brand_id'), '');
    IF v_after_brand IS NULL THEN
      RETURN false;
    END IF;
    IF NOT private.rc19_has_leader_brand_scope(v_after_brand, 'shifts.read') THEN
      RETURN false;
    END IF;
    IF v_before_brand IS NOT NULL AND NOT private.rc19_has_leader_brand_scope(v_before_brand, 'shifts.read') THEN
      RETURN false;
    END IF;
    RETURN true;
  ELSIF p_action IN ('booking_upsert','booking_cancel') THEN
    v_after_brand := nullif(btrim(coalesce(p_after->>'brand_id', '')), '');
    v_before_brand := nullif(btrim(coalesce(p_before->>'brand_id', '')), '');
    IF v_after_brand IS NULL THEN
      RETURN false;
    END IF;
    IF NOT private.rc19_has_leader_brand_scope(v_after_brand, 'shifts.read') THEN
      RETURN false;
    END IF;
    IF v_before_brand IS NOT NULL AND NOT private.rc19_has_leader_brand_scope(v_before_brand, 'shifts.read') THEN
      RETURN false;
    END IF;
    v_shift_id := nullif(btrim(coalesce(p_after->>'shift_id', '')), '');
    IF v_shift_id IS NOT NULL AND NOT private.can_read_shift(v_shift_id) THEN
      RETURN false;
    END IF;
    RETURN true;
  ELSIF p_action IN ('batch_assign','undo_batch') THEN
    IF p_after IS NULL OR jsonb_typeof(p_after) <> 'array' OR jsonb_array_length(p_after) = 0 THEN
      RETURN false;
    END IF;
    RETURN NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(p_after) AS elem
      LEFT JOIN public.shifts AS sh ON sh.id = (elem->>'shift_id')
      WHERE sh.id IS NULL
         OR sh.deleted_at IS NOT NULL
         OR NOT private.can_read_shift(sh.id)
         OR NOT private.rc19_has_leader_brand_scope(sh.brand_id, 'shifts.read')
    );
  END IF;
  RETURN false;
END;
$$;

CREATE FUNCTION private.v40_can_read_rule_event(p_guidance_id uuid, p_before jsonb, p_after jsonb)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_brand_id text;
BEGIN
  IF NOT private.v40_has_rules_privilege(false) THEN
    RETURN false;
  END IF;
  IF private.current_system_permission() = 'admin' THEN
    RETURN true;
  END IF;

  IF p_guidance_id IS NOT NULL THEN
    SELECT g.brand_id INTO v_brand_id FROM public.ops_rule_guidance AS g WHERE g.id = p_guidance_id;
  END IF;
  v_brand_id := coalesce(
    v_brand_id,
    nullif(btrim(p_after->>'brand_id'), ''),
    nullif(btrim(p_before->>'brand_id'), '')
  );

  IF v_brand_id IS NOT NULL THEN
    RETURN private.rc19_has_leader_brand_scope(v_brand_id, 'shifts.read');
  END IF;

  -- Global rule catalog reviews or Admin-approved global guidance events are visible to permitted Leaders.
  IF coalesce(p_after->>'review_state', '') <> '' THEN
    RETURN true;
  END IF;
  RETURN coalesce(p_after->>'status', '') IN ('approved', 'superseded');
END;
$$;

CREATE POLICY studio_rooms_read ON public.studio_rooms
  FOR SELECT TO authenticated
  USING (
    private.current_business_user_is_active()
    AND deleted_at IS NULL
    AND (
      private.current_system_permission() = 'admin'
      OR (
        private.v40_has_studio_privilege()
        AND (brand_id IS NULL OR private.rc19_has_leader_brand_scope(brand_id, 'shifts.read'))
      )
    )
  );

CREATE POLICY studio_bookings_read ON public.studio_bookings
  FOR SELECT TO authenticated
  USING (
    private.current_business_user_is_active()
    AND (
      private.current_system_permission() = 'admin'
      OR (
        private.v40_has_studio_privilege()
        AND (
          (brand_id IS NOT NULL AND private.rc19_has_leader_brand_scope(brand_id, 'shifts.read'))
          OR (brand_id IS NULL AND shift_id IS NULL)
          OR (shift_id IS NOT NULL AND private.can_read_shift(shift_id))
        )
      )
      OR (shift_id IS NOT NULL AND private.can_read_shift(shift_id))
    )
  );

CREATE POLICY studio_plans_read ON public.studio_allocation_plans
  FOR SELECT TO authenticated
  USING (
    archived_at IS NULL
    AND private.v40_can_read_studio_assignments(created_by, assignments)
  );

CREATE POLICY studio_events_read ON public.studio_allocation_events
  FOR SELECT TO authenticated
  USING (
    private.v40_can_read_studio_event(action, before_state, after_state)
  );

CREATE POLICY ops_rule_reviews_read ON public.ops_rule_reviews
  FOR SELECT TO authenticated
  USING (private.v40_has_rules_privilege(false));

CREATE POLICY ops_rule_guidance_read ON public.ops_rule_guidance
  FOR SELECT TO authenticated
  USING (
    private.v40_has_rules_privilege(false)
    AND (
      private.current_system_permission() = 'admin'
      OR (
        brand_id IS NULL AND status IN ('approved','superseded')
      )
      OR (
        brand_id IS NOT NULL AND private.rc19_has_leader_brand_scope(brand_id, 'shifts.read')
      )
    )
  );

CREATE POLICY ops_rule_events_read ON public.ops_rule_events
  FOR SELECT TO authenticated
  USING (
    private.v40_can_read_rule_event(guidance_id, before_state, after_state)
  );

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

CREATE FUNCTION private.v40_idempotency_lookup(
  p_actor text,
  p_operation text,
  p_key text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean_key text := nullif(btrim(p_key), '');
  v_hash text;
  v_rec public.v40_idempotency_receipts%rowtype;
BEGIN
  IF v_clean_key IS NULL THEN
    RETURN NULL;
  END IF;
  IF length(v_clean_key) < 8 OR length(v_clean_key) > 128 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'IDEMPOTENCY_KEY_INVALID';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('v40_idem:' || p_actor || ':' || p_operation || ':' || v_clean_key));
  v_hash := encode(sha256(convert_to(coalesce(p_payload, '{}'::jsonb)::text, 'UTF8')), 'hex');

  SELECT * INTO v_rec
  FROM public.v40_idempotency_receipts
  WHERE actor_id = p_actor
    AND operation = p_operation
    AND idempotency_key = v_clean_key;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF v_rec.request_hash <> v_hash THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'IDEMPOTENCY_KEY_PAYLOAD_MISMATCH';
  END IF;
  RETURN v_rec.response_payload;
END;
$$;

CREATE FUNCTION private.v40_idempotency_store(
  p_actor text,
  p_operation text,
  p_key text,
  p_payload jsonb,
  p_response jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean_key text := nullif(btrim(p_key), '');
  v_hash text;
BEGIN
  IF v_clean_key IS NULL THEN
    RETURN;
  END IF;
  v_hash := encode(sha256(convert_to(coalesce(p_payload, '{}'::jsonb)::text, 'UTF8')), 'hex');
  INSERT INTO public.v40_idempotency_receipts (actor_id, operation, idempotency_key, request_hash, response_payload)
  VALUES (p_actor, p_operation, v_clean_key, v_hash, coalesce(p_response, '{}'::jsonb))
  ON CONFLICT (actor_id, operation, idempotency_key) DO NOTHING;
END;
$$;

CREATE FUNCTION private.v40_record_audit(
  p_actor text,
  p_module text,
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_entity_name text,
  p_before jsonb,
  p_after jsonb,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name text;
  v_role text;
  v_changed text[] := '{}'::text[];
  v_before_san jsonb := private.audit_sanitize_row(p_before);
  v_after_san jsonb := private.audit_sanitize_row(p_after);
BEGIN
  SELECT u.full_name, u.system_permission INTO v_name, v_role
  FROM public.business_users AS u WHERE u.id = p_actor;

  SELECT coalesce(array_agg(k ORDER BY k), '{}'::text[]) INTO v_changed
  FROM (
    SELECT k FROM jsonb_object_keys(coalesce(v_before_san, '{}'::jsonb)) AS old_keys(k)
    UNION
    SELECT k FROM jsonb_object_keys(coalesce(v_after_san, '{}'::jsonb)) AS new_keys(k)
  ) AS keys
  WHERE (v_before_san -> k) IS DISTINCT FROM (v_after_san -> k);

  INSERT INTO public.audit_logs (
    actor_auth_user_id, actor_business_user_id, actor_name, actor_role,
    module, action, entity_type, entity_id, entity_name,
    before_data, after_data, changed_fields, reason, source, correlation_id,
    metadata, entity_exists
  ) VALUES (
    auth.uid(), p_actor, coalesce(v_name, p_actor), v_role,
    p_module, p_action, p_entity_type, p_entity_id, coalesce(nullif(btrim(p_entity_name), ''), p_entity_id),
    v_before_san, v_after_san, v_changed, nullif(btrim(p_reason), ''), 'manual',
    coalesce(nullif(current_setting('request.header.x-request-id', true), ''), gen_random_uuid()::text),
    jsonb_build_object('source', 'v40', 'entity_type', p_entity_type), true
  );
END;
$$;

CREATE FUNCTION private.v40_lock_studio_names(p_name_a text, p_name_b text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_a text := public.normalize_shift_qualifier(p_name_a);
  v_b text := public.normalize_shift_qualifier(p_name_b);
  v_first text;
  v_second text;
BEGIN
  IF v_a = '' AND v_b = '' THEN
    RETURN;
  END IF;
  IF v_a = '' THEN
    v_first := v_b; v_second := '';
  ELSIF v_b = '' OR v_a = v_b THEN
    v_first := v_a; v_second := '';
  ELSE
    v_first := least(v_a, v_b);
    v_second := greatest(v_a, v_b);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('v40_studio_norm:' || v_first));
  IF v_second <> '' THEN
    PERFORM pg_advisory_xact_lock(hashtext('v40_studio_norm:' || v_second));
  END IF;

  PERFORM 1
  FROM public.studio_rooms
  WHERE deleted_at IS NULL
    AND archived_at IS NULL
    AND (
      public.normalize_shift_qualifier(name) = v_first
      OR (v_second <> '' AND public.normalize_shift_qualifier(name) = v_second)
    )
  ORDER BY id
  FOR UPDATE;
END;
$$;

CREATE FUNCTION private.v40_shifts_studio_lock_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_new_norm text := public.normalize_shift_qualifier(NEW.studio);
  v_old_norm text := CASE WHEN TG_OP = 'UPDATE' THEN public.normalize_shift_qualifier(OLD.studio) ELSE '' END;
BEGIN
  IF NEW.deleted_at IS NULL AND NEW.archived_at IS NULL AND NEW.status <> 'cancelled' AND v_new_norm <> '' THEN
    IF TG_OP = 'INSERT'
       OR v_new_norm IS DISTINCT FROM v_old_norm
       OR NEW.start_at IS DISTINCT FROM OLD.start_at
       OR NEW.end_at IS DISTINCT FROM OLD.end_at
       OR OLD.status = 'cancelled'
       OR OLD.deleted_at IS NOT NULL
       OR OLD.archived_at IS NOT NULL THEN
      PERFORM private.v40_lock_studio_names(NEW.studio, CASE WHEN TG_OP = 'UPDATE' THEN OLD.studio ELSE NULL END);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION private.v40_enforce_shift_studio_overlap()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_new_norm text := public.normalize_shift_qualifier(NEW.studio);
  v_old_norm text := CASE WHEN TG_OP = 'UPDATE' THEN public.normalize_shift_qualifier(OLD.studio) ELSE '' END;
  v_room public.studio_rooms%rowtype;
  v_setup integer := 0;
  v_clean integer := 0;
  v_start_buf timestamptz;
  v_end_buf timestamptz;
  v_conflict text;
BEGIN
  IF NEW.deleted_at IS NOT NULL OR NEW.archived_at IS NOT NULL OR NEW.status = 'cancelled' OR v_new_norm = '' THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.deleted_at IS NULL
     AND OLD.archived_at IS NULL
     AND OLD.status <> 'cancelled'
     AND v_new_norm = v_old_norm
     AND NEW.start_at = OLD.start_at
     AND NEW.end_at = OLD.end_at THEN
    RETURN NULL;
  END IF;

  PERFORM private.v40_lock_studio_names(NEW.studio, CASE WHEN TG_OP = 'UPDATE' THEN OLD.studio ELSE NULL END);

  SELECT * INTO v_room
  FROM public.studio_rooms
  WHERE deleted_at IS NULL
    AND archived_at IS NULL
    AND public.normalize_shift_qualifier(name) = v_new_norm
  LIMIT 1;

  IF FOUND THEN
    v_setup := coalesce(v_room.setup_minutes, 0);
    v_clean := coalesce(v_room.clean_minutes, 0);
    IF NOT v_room.ready AND (TG_OP = 'INSERT' OR v_new_norm IS DISTINCT FROM v_old_norm) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_ROOM_NOT_READY';
    END IF;
    IF v_room.brand_id IS NOT NULL AND v_room.brand_id IS DISTINCT FROM NEW.brand_id
       AND (TG_OP = 'INSERT' OR v_new_norm IS DISTINCT FROM v_old_norm OR NEW.brand_id IS DISTINCT FROM OLD.brand_id) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_ROOM_BRAND_MISMATCH';
    END IF;

    SELECT b.id::text INTO v_conflict
    FROM public.studio_bookings AS b
    WHERE b.room_id = v_room.id
      AND b.status = 'active'
      AND b.shift_id IS DISTINCT FROM NEW.id
      AND b.start_at < (NEW.end_at + make_interval(mins => v_clean))
      AND b.end_at > (NEW.start_at - make_interval(mins => v_setup))
    LIMIT 1;
    IF v_conflict IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'STUDIO_BOOKING_OVERLAP';
    END IF;
  END IF;

  v_start_buf := NEW.start_at - make_interval(mins => v_setup);
  v_end_buf := NEW.end_at + make_interval(mins => v_clean);

  SELECT s2.id INTO v_conflict
  FROM public.shifts AS s2
  WHERE s2.id <> NEW.id
    AND s2.deleted_at IS NULL
    AND s2.archived_at IS NULL
    AND s2.status <> 'cancelled'
    AND public.normalize_shift_qualifier(s2.studio) = v_new_norm
    AND (s2.start_at - make_interval(mins => v_setup)) < v_end_buf
    AND (s2.end_at + make_interval(mins => v_clean)) > v_start_buf
  LIMIT 1;
  IF v_conflict IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'STUDIO_ROOM_SHIFT_OVERLAP';
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER v40_shifts_studio_lock_trg
  BEFORE INSERT OR UPDATE ON public.shifts
  FOR EACH ROW
  EXECUTE FUNCTION private.v40_shifts_studio_lock_row();

CREATE CONSTRAINT TRIGGER v40_shifts_studio_overlap_trg
  AFTER INSERT OR UPDATE ON public.shifts
  DEFERRABLE INITIALLY IMMEDIATE
  FOR EACH ROW
  EXECUTE FUNCTION private.v40_enforce_shift_studio_overlap();

CREATE FUNCTION public.studio_upsert_room(p_command jsonb)
RETURNS public.studio_rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor('studio');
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
  v_idempotency_key text := nullif(btrim(p_command->>'idempotency_key'), '');
  v_reason text := coalesce(nullif(btrim(p_command->>'reason'), ''), 'Studio catalog update');
  v_existing public.studio_rooms%rowtype;
  v_saved public.studio_rooms%rowtype;
  v_cached jsonb;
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

  v_cached := private.v40_idempotency_lookup(v_actor, 'upsert_room', v_idempotency_key, p_command);
  IF v_cached IS NOT NULL THEN
    RETURN jsonb_populate_record(NULL::public.studio_rooms, v_cached);
  END IF;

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
    PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_existing.brand_id);
    IF v_expected_version IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_ROOM_VERSION_REQUIRED';
    END IF;
    IF v_existing.version <> v_expected_version THEN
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

  PERFORM private.v40_record_audit(
    v_actor, 'calendar', CASE WHEN v_existing.id IS NOT NULL THEN 'update' ELSE 'create' END,
    'studio room', v_saved.id, v_saved.name,
    CASE WHEN v_existing.id IS NOT NULL THEN to_jsonb(v_existing) ELSE NULL END,
    to_jsonb(v_saved), v_reason
  );

  PERFORM private.v40_idempotency_store(v_actor, 'upsert_room', v_idempotency_key, p_command, to_jsonb(v_saved));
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
  v_actor text := private.v40_require_actor('studio');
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
  v_idempotency_key text := nullif(btrim(p_command->>'idempotency_key'), '');
  v_reason text := coalesce(nullif(btrim(p_command->>'reason'), ''), 'Studio booking update');
  v_room public.studio_rooms%rowtype;
  v_old_room public.studio_rooms%rowtype;
  v_existing public.studio_bookings%rowtype;
  v_linked_shift public.shifts%rowtype;
  v_old_shift public.shifts%rowtype;
  v_saved public.studio_bookings%rowtype;
  v_conflict text;
  v_cached jsonb;
BEGIN
  IF v_room_id IS NULL OR v_title = '' OR v_start IS NULL OR v_end IS NULL OR v_end <= v_start THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_BOOKING_INVALID';
  END IF;
  IF v_kind IS NULL OR v_kind NOT IN ('live','production','livecut','prep','training','maintenance','blocked') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_BOOKING_KIND_INVALID';
  END IF;
  IF v_kind IN ('maintenance','blocked') AND v_shift_id IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_MAINTENANCE_BOOKING_CANNOT_LINK_SHIFT';
  END IF;

  v_cached := private.v40_idempotency_lookup(v_actor, 'upsert_booking', v_idempotency_key, p_command);
  IF v_cached IS NOT NULL THEN
    RETURN jsonb_populate_record(NULL::public.studio_bookings, v_cached);
  END IF;

  IF v_id IS NOT NULL THEN
    IF v_expected_version IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_BOOKING_VERSION_REQUIRED';
    END IF;
    SELECT * INTO v_existing FROM public.studio_bookings WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_BOOKING_NOT_FOUND';
    END IF;
    IF v_existing.version <> v_expected_version THEN
      RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'STUDIO_STALE_BOOKING_VERSION';
    END IF;

    -- Lock old and new rooms in deterministic ID order before checking old booking scope
    PERFORM 1 FROM public.studio_rooms
    WHERE id IN (v_existing.room_id, v_room_id)
    ORDER BY id FOR UPDATE;

    SELECT * INTO v_old_room FROM public.studio_rooms WHERE id = v_existing.room_id;
    IF v_perm <> 'admin' THEN
      IF v_existing.brand_id IS NULL OR NOT private.rc19_has_leader_brand_scope(v_existing.brand_id, 'shifts.manage') THEN
        RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_EXISTING_BOOKING_SCOPE_DENIED';
      END IF;
      IF v_old_room.id IS NOT NULL AND v_old_room.brand_id IS NOT NULL
         AND NOT private.rc19_has_leader_brand_scope(v_old_room.brand_id, 'shifts.manage') THEN
        RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_EXISTING_ROOM_SCOPE_DENIED';
      END IF;
      IF v_existing.shift_id IS NOT NULL THEN
        SELECT * INTO v_old_shift FROM public.shifts WHERE id = v_existing.shift_id;
        IF FOUND AND NOT private.rc19_has_leader_brand_scope(v_old_shift.brand_id, 'shifts.manage') THEN
          RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_EXISTING_SHIFT_SCOPE_DENIED';
        END IF;
      END IF;
    END IF;
    PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_existing.brand_id);
  END IF;

  SELECT * INTO v_room FROM public.studio_rooms
  WHERE id = v_room_id AND archived_at IS NULL AND deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_ROOM_NOT_FOUND';
  END IF;
  IF NOT v_room.ready AND v_kind NOT IN ('maintenance','blocked') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_ROOM_NOT_READY';
  END IF;
  IF v_perm <> 'admin' AND v_room.brand_id IS NOT NULL
     AND NOT private.rc19_has_leader_brand_scope(v_room.brand_id, 'shifts.manage') THEN
    RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_ROOM_SCOPE_DENIED';
  END IF;
  IF v_room.brand_id IS NOT NULL AND v_brand_id IS NOT NULL AND v_room.brand_id IS DISTINCT FROM v_brand_id THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_ROOM_BRAND_MISMATCH';
  END IF;

  -- Lock & authorize linked shift if specified
  IF v_shift_id IS NOT NULL THEN
    SELECT * INTO v_linked_shift FROM public.shifts
    WHERE id = v_shift_id AND deleted_at IS NULL AND archived_at IS NULL AND status <> 'cancelled'
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_SHIFT_NOT_FOUND';
    END IF;
    IF v_perm <> 'admin' AND NOT private.rc19_has_leader_brand_scope(v_linked_shift.brand_id, 'shifts.manage') THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_LINKED_SHIFT_SCOPE_DENIED';
    END IF;
    IF v_brand_id IS NOT NULL AND v_brand_id IS DISTINCT FROM v_linked_shift.brand_id THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_BOOKING_BRAND_SHIFT_MISMATCH';
    END IF;
    IF v_linked_shift.studio IS NOT NULL
       AND public.normalize_shift_qualifier(v_linked_shift.studio) <> ''
       AND public.normalize_shift_qualifier(v_linked_shift.studio) IS DISTINCT FROM public.normalize_shift_qualifier(v_room.name) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_SHIFT_ROOM_MISMATCH';
    END IF;
    PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_linked_shift.brand_id);
  END IF;

  v_brand_id := coalesce(v_brand_id, v_linked_shift.brand_id, v_room.brand_id);
  IF v_perm <> 'admin' THEN
    IF v_brand_id IS NULL OR NOT private.rc19_has_leader_brand_scope(v_brand_id, 'shifts.manage') THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_BRAND_SCOPE_DENIED';
    END IF;
  END IF;

  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_brand_id);
  PERFORM private.v40_lock_studio_names(v_room.name, v_old_room.name);

  IF v_kind NOT IN ('maintenance','blocked')
     AND NOT private.v40_fits_opening_hours(v_room.open_minute, v_room.close_minute, v_start, v_end) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_OUTSIDE_OPENING_HOURS';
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

  -- Overlap against active assigned shifts in same normalized room (including setup/clean buffer)
  SELECT s.id INTO v_conflict
  FROM public.shifts AS s
  WHERE s.deleted_at IS NULL
    AND s.archived_at IS NULL
    AND s.status <> 'cancelled'
    AND (v_shift_id IS NULL OR s.id <> v_shift_id)
    AND s.studio IS NOT NULL
    AND public.normalize_shift_qualifier(s.studio) = public.normalize_shift_qualifier(v_room.name)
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

  PERFORM private.v40_record_audit(
    v_actor, 'calendar', CASE WHEN v_existing.id IS NOT NULL THEN 'update' ELSE 'create' END,
    'studio booking', v_saved.id::text, v_saved.title,
    CASE WHEN v_existing.id IS NOT NULL THEN to_jsonb(v_existing) ELSE NULL END,
    to_jsonb(v_saved), v_reason
  );

  PERFORM private.v40_idempotency_store(v_actor, 'upsert_booking', v_idempotency_key, p_command, to_jsonb(v_saved));
  RETURN v_saved;
END;
$$;

CREATE FUNCTION public.studio_cancel_booking(
  p_booking_id uuid,
  p_expected_version integer,
  p_reason text,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.studio_bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor('studio');
  v_perm text := private.current_system_permission();
  v_existing public.studio_bookings%rowtype;
  v_room public.studio_rooms%rowtype;
  v_linked_shift public.shifts%rowtype;
  v_saved public.studio_bookings%rowtype;
  v_req_payload jsonb := jsonb_build_object('id', p_booking_id, 'expected_version', p_expected_version, 'reason', p_reason);
  v_cached jsonb;
BEGIN
  v_cached := private.v40_idempotency_lookup(v_actor, 'cancel_booking', p_idempotency_key, v_req_payload);
  IF v_cached IS NOT NULL THEN
    RETURN jsonb_populate_record(NULL::public.studio_bookings, v_cached);
  END IF;

  IF p_expected_version IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_BOOKING_VERSION_REQUIRED';
  END IF;

  SELECT * INTO v_existing FROM public.studio_bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_BOOKING_NOT_FOUND';
  END IF;
  SELECT * INTO v_room FROM public.studio_rooms WHERE id = v_existing.room_id;

  IF v_perm <> 'admin' THEN
    IF v_existing.brand_id IS NULL OR NOT private.rc19_has_leader_brand_scope(v_existing.brand_id, 'shifts.manage') THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_BRAND_SCOPE_DENIED';
    END IF;
    IF v_room.id IS NOT NULL AND v_room.brand_id IS NOT NULL
       AND NOT private.rc19_has_leader_brand_scope(v_room.brand_id, 'shifts.manage') THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_ROOM_SCOPE_DENIED';
    END IF;
    IF v_existing.shift_id IS NOT NULL THEN
      SELECT * INTO v_linked_shift FROM public.shifts WHERE id = v_existing.shift_id;
      IF FOUND AND NOT private.rc19_has_leader_brand_scope(v_linked_shift.brand_id, 'shifts.manage') THEN
        RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_LINKED_SHIFT_SCOPE_DENIED';
      END IF;
    END IF;
  END IF;
  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_existing.brand_id);

  IF v_existing.version <> p_expected_version THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'STUDIO_STALE_BOOKING_VERSION';
  END IF;
  IF v_existing.status = 'cancelled' THEN
    PERFORM private.v40_idempotency_store(v_actor, 'cancel_booking', p_idempotency_key, v_req_payload, to_jsonb(v_existing));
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

  PERFORM private.v40_record_audit(
    v_actor, 'calendar', 'cancel_registration',
    'studio booking', v_saved.id::text, v_saved.title,
    to_jsonb(v_existing), to_jsonb(v_saved), p_reason
  );

  PERFORM private.v40_idempotency_store(v_actor, 'cancel_booking', p_idempotency_key, v_req_payload, to_jsonb(v_saved));
  RETURN v_saved;
END;
$$;

CREATE FUNCTION public.studio_batch_assign_rooms(
  p_assignments jsonb,
  p_expected_versions jsonb,
  p_reason text,
  p_is_undo boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor('studio');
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
  v_req_payload jsonb := jsonb_build_object(
    'assignments', p_assignments, 'expected_versions', p_expected_versions, 'reason', p_reason, 'is_undo', p_is_undo
  );
  v_cached jsonb;
  v_staff_id text;
  v_res jsonb;
BEGIN
  IF p_assignments IS NULL OR jsonb_typeof(p_assignments) <> 'array' OR jsonb_array_length(p_assignments) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_BATCH_EMPTY';
  END IF;

  v_cached := private.v40_idempotency_lookup(v_actor, 'batch_assign', p_idempotency_key, v_req_payload);
  IF v_cached IS NOT NULL THEN
    RETURN v_cached;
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
         array_agg(DISTINCT public.normalize_shift_qualifier(target_studio))
           FILTER (WHERE public.normalize_shift_qualifier(target_studio) <> '')
  INTO v_shift_ids, v_norm_rooms
  FROM _v40_batch_targets;

  -- Lock target rooms first in deterministic order (and existing shift rooms too)
  IF v_norm_rooms IS NOT NULL AND cardinality(v_norm_rooms) > 0 THEN
    PERFORM 1 FROM public.studio_rooms
    WHERE deleted_at IS NULL AND archived_at IS NULL
      AND public.normalize_shift_qualifier(name) = ANY(v_norm_rooms)
    ORDER BY id FOR UPDATE;
  END IF;

  -- Lock target shifts in deterministic order
  PERFORM 1 FROM public.shifts WHERE id = ANY(v_shift_ids) ORDER BY id FOR UPDATE;

  -- Lock normalized advisory locks in sorted order for target rooms
  IF v_norm_rooms IS NOT NULL AND cardinality(v_norm_rooms) > 0 THEN
    FOR v_target_studio IN SELECT unnest(v_norm_rooms) ORDER BY 1 LOOP
      PERFORM pg_advisory_xact_lock(hashtext('v40_studio_norm:' || v_target_studio));
    END LOOP;
  END IF;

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
      WHERE deleted_at IS NULL AND archived_at IS NULL
        AND public.normalize_shift_qualifier(name) = public.normalize_shift_qualifier(v_target_studio)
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
        AND b.shift_id IS DISTINCT FROM v_shift.id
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
        AND public.normalize_shift_qualifier(coalesce(
          CASE WHEN bt.shift_id IS NOT NULL THEN bt.target_studio ELSE s2.studio END, ''
        )) = public.normalize_shift_qualifier(v_room.name)
        AND (s2.start_at - make_interval(mins => v_room.setup_minutes)) < v_end_buf
        AND (s2.end_at + make_interval(mins => v_room.clean_minutes)) > v_start_buf
      LIMIT 1;
      IF v_conflict IS NOT NULL THEN
        RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'STUDIO_ROOM_SHIFT_OVERLAP';
      END IF;
    END IF;
  END LOOP;

  -- Defer the per-row shift overlap constraint trigger during atomic batch/swap, then enforce immediately after loop
  SET CONSTRAINTS public.v40_shifts_studio_overlap_trg DEFERRED;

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

  SET CONSTRAINTS public.v40_shifts_studio_overlap_trg IMMEDIATE;

  INSERT INTO public.studio_allocation_events (actor_id, action, reason, before_state, after_state)
  VALUES (
    v_actor,
    CASE WHEN p_is_undo THEN 'undo_batch' ELSE 'batch_assign' END,
    v_reason,
    v_before,
    v_after
  )
  RETURNING * INTO v_event;

  -- Notify assigned staff on changed shifts (idempotent per event+shift+staff)
  FOR v_shift_id IN SELECT shift_id FROM _v40_batch_targets ORDER BY shift_id LOOP
    SELECT * INTO v_shift FROM public.shifts WHERE id = v_shift_id;
    FOR v_staff_id IN
      SELECT DISTINCT u_id
      FROM unnest(ARRAY[v_shift.host_id, v_shift.support_id, v_shift.technical_id]) AS u_id
      WHERE u_id IS NOT NULL AND u_id <> v_actor
    LOOP
      PERFORM private.insert_notification(
        v_staff_id,
        'shift',
        'shift_assigned',
        'info',
        'Cập nhật phòng Studio',
        format('Ca %s (%s %s-%s) chuyển sang phòng: %s',
          coalesce(nullif(btrim(v_shift.title), ''), v_shift.id),
          v_shift.date::text, left(v_shift.start_time::text, 5), left(v_shift.end_time::text, 5),
          coalesce(nullif(btrim(v_shift.studio), ''), 'Chưa gán phòng')),
        'shift',
        v_shift.id,
        '/calendar?shift=' || v_shift.id,
        'v40_studio:' || v_event.id::text || ':' || v_shift.id || ':' || v_staff_id
      );
    END LOOP;
  END LOOP;

  v_res := jsonb_build_object(
    'event_id', v_event.id,
    'action', v_event.action,
    'before', v_before,
    'after', v_after
  );
  PERFORM private.v40_idempotency_store(v_actor, 'batch_assign', p_idempotency_key, v_req_payload, v_res);
  RETURN v_res;
END;
$$;

CREATE FUNCTION public.studio_undo_allocation_batch(
  p_event_id uuid,
  p_reason text,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor('studio');
  v_perm text := private.current_system_permission();
  v_evt public.studio_allocation_events%rowtype;
  v_assignments jsonb := '[]'::jsonb;
  v_versions jsonb := '{}'::jsonb;
  v_row jsonb;
  v_after_row jsonb;
  v_shift public.shifts%rowtype;
  v_req_payload jsonb := jsonb_build_object('event_id', p_event_id, 'reason', p_reason);
  v_cached jsonb;
  v_res jsonb;
BEGIN
  v_cached := private.v40_idempotency_lookup(v_actor, 'undo_batch', p_idempotency_key, v_req_payload);
  IF v_cached IS NOT NULL THEN
    RETURN v_cached;
  END IF;

  SELECT * INTO v_evt FROM public.studio_allocation_events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND OR v_evt.action <> 'batch_assign' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_UNDO_EVENT_NOT_FOUND';
  END IF;
  IF v_evt.undone_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_BATCH_ALREADY_UNDONE';
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(coalesce(v_evt.before_state, '[]'::jsonb)) LOOP
    IF v_perm <> 'admin' THEN
      SELECT * INTO v_shift FROM public.shifts WHERE id = (v_row->>'shift_id');
      IF NOT FOUND OR NOT private.rc19_has_leader_brand_scope(v_shift.brand_id, 'shifts.manage') THEN
        RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_UNDO_SCOPE_DENIED';
      END IF;
    END IF;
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
    true,
    NULL
  );

  UPDATE public.studio_allocation_events
  SET undone_at = statement_timestamp(),
      undone_by = v_actor
  WHERE id = p_event_id;

  PERFORM private.v40_idempotency_store(v_actor, 'undo_batch', p_idempotency_key, v_req_payload, v_res);
  RETURN v_res;
END;
$$;

CREATE FUNCTION public.studio_save_allocation_plan(
  p_name text,
  p_assignments jsonb,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.studio_allocation_plans
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor('studio');
  v_perm text := private.current_system_permission();
  v_elem jsonb;
  v_shift public.shifts%rowtype;
  v_plan public.studio_allocation_plans%rowtype;
  v_req_payload jsonb := jsonb_build_object('name', p_name, 'assignments', p_assignments, 'notes', p_notes);
  v_cached jsonb;
BEGIN
  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', NULL);
  v_cached := private.v40_idempotency_lookup(v_actor, 'save_plan', p_idempotency_key, v_req_payload);
  IF v_cached IS NOT NULL THEN
    RETURN jsonb_populate_record(NULL::public.studio_allocation_plans, v_cached);
  END IF;

  IF p_assignments IS NULL OR jsonb_typeof(p_assignments) <> 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'STUDIO_PLAN_ASSIGNMENTS_INVALID';
  END IF;
  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_assignments) LOOP
    SELECT * INTO v_shift FROM public.shifts
    WHERE id = (v_elem->>'shift_id') AND deleted_at IS NULL AND archived_at IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'STUDIO_SHIFT_NOT_FOUND';
    END IF;
    IF v_perm <> 'admin' AND NOT private.rc19_has_leader_brand_scope(v_shift.brand_id, 'shifts.manage') THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'STUDIO_SHIFT_SCOPE_DENIED';
    END IF;
    PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_shift.brand_id);
  END LOOP;

  INSERT INTO public.studio_allocation_plans (name, assignments, notes, created_by)
  VALUES (btrim(p_name), p_assignments, nullif(p_notes, ''), v_actor)
  RETURNING * INTO v_plan;

  PERFORM private.v40_idempotency_store(v_actor, 'save_plan', p_idempotency_key, v_req_payload, to_jsonb(v_plan));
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
  v_actor text := private.v40_require_actor('studio');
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
  p_expected_version integer DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.ops_rule_reviews
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor('rules');
  v_existing public.ops_rule_reviews%rowtype;
  v_saved public.ops_rule_reviews%rowtype;
  v_req_payload jsonb := jsonb_build_object(
    'rule_id', p_rule_id, 'review_state', p_review_state, 'note', p_note, 'expected_version', p_expected_version
  );
  v_cached jsonb;
BEGIN
  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', NULL);
  v_cached := private.v40_idempotency_lookup(v_actor, 'upsert_review', p_idempotency_key, v_req_payload);
  IF v_cached IS NOT NULL THEN
    RETURN jsonb_populate_record(NULL::public.ops_rule_reviews, v_cached);
  END IF;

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

  PERFORM private.v40_record_audit(
    v_actor, 'settings', 'update',
    'ops rule review', p_rule_id, p_rule_id,
    CASE WHEN v_existing.rule_id IS NOT NULL THEN to_jsonb(v_existing) ELSE NULL END,
    to_jsonb(v_saved), p_note
  );

  PERFORM private.v40_idempotency_store(v_actor, 'upsert_review', p_idempotency_key, v_req_payload, to_jsonb(v_saved));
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
  v_actor text := private.v40_require_actor('rules');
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
  v_idempotency_key text := nullif(btrim(p_command->>'idempotency_key'), '');
  v_next_rev integer;
  v_saved public.ops_rule_guidance%rowtype;
  v_admin_id text;
  v_cached jsonb;
BEGIN
  IF v_perm <> 'admin' THEN
    IF v_brand_id IS NULL OR NOT private.rc19_has_leader_brand_scope(v_brand_id, 'shifts.manage') THEN
      RAISE SQLSTATE '42501' USING MESSAGE = 'RULE_BRAND_SCOPE_DENIED';
    END IF;
  END IF;
  PERFORM private.ops_maintenance_assert(v_actor, 'schedule', v_brand_id);

  v_cached := private.v40_idempotency_lookup(v_actor, 'submit_guidance', v_idempotency_key, p_command);
  IF v_cached IS NOT NULL THEN
    RETURN jsonb_populate_record(NULL::public.ops_rule_guidance, v_cached);
  END IF;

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

  PERFORM private.v40_record_audit(
    v_actor, 'settings', 'create',
    'ops rule guidance', v_saved.id::text, v_saved.title,
    NULL, to_jsonb(v_saved), v_reason
  );

  FOR v_admin_id IN
    SELECT u.id FROM public.business_users AS u
    WHERE u.system_permission = 'admin' AND u.status = 'active' AND u.account_status = 'active'
      AND u.archived_at IS NULL AND u.deleted_at IS NULL AND u.id <> v_actor
    ORDER BY u.id LIMIT 10
  LOOP
    PERFORM private.insert_notification(
      v_admin_id, 'dashboard', 'system', 'info',
      'Đề xuất hướng dẫn quy tắc chờ duyệt',
      format('%s đề xuất hướng dẫn cho %s (v%s)', v_saved.title, v_rule_id, v_next_rev),
      'ops_rule_guidance', v_saved.id::text,
      '/rules?tab=records',
      'v40_rule_submit:' || v_saved.id::text || ':' || v_admin_id
    );
  END LOOP;

  PERFORM private.v40_idempotency_store(v_actor, 'submit_guidance', v_idempotency_key, p_command, to_jsonb(v_saved));
  RETURN v_saved;
END;
$$;

CREATE FUNCTION public.ops_rule_review_guidance(
  p_guidance_id uuid,
  p_decision text,
  p_reason text,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.ops_rule_guidance
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor text := private.v40_require_actor('admin');
  v_existing public.ops_rule_guidance%rowtype;
  v_saved public.ops_rule_guidance%rowtype;
  v_req_payload jsonb := jsonb_build_object('guidance_id', p_guidance_id, 'decision', p_decision, 'reason', p_reason);
  v_cached jsonb;
BEGIN
  IF p_decision NOT IN ('approved','rejected') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'RULE_DECISION_INVALID';
  END IF;

  v_cached := private.v40_idempotency_lookup(v_actor, 'review_guidance', p_idempotency_key, v_req_payload);
  IF v_cached IS NOT NULL THEN
    RETURN jsonb_populate_record(NULL::public.ops_rule_guidance, v_cached);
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

  PERFORM private.v40_record_audit(
    v_actor, 'settings', CASE WHEN p_decision = 'approved' THEN 'approve' ELSE 'reject' END,
    'ops rule guidance', v_saved.id::text, v_saved.title,
    to_jsonb(v_existing), to_jsonb(v_saved), p_reason
  );

  IF v_existing.created_by <> v_actor THEN
    PERFORM private.insert_notification(
      v_existing.created_by, 'dashboard', 'system',
      CASE WHEN p_decision = 'approved' THEN 'success' ELSE 'warning' END,
      CASE WHEN p_decision = 'approved' THEN 'Đề xuất quy tắc đã được duyệt' ELSE 'Đề xuất quy tắc bị từ chối' END,
      format('%s (%s): %s', v_saved.title, v_existing.rule_id, coalesce(nullif(btrim(p_reason), ''), p_decision)),
      'ops_rule_guidance', v_saved.id::text,
      '/rules?tab=records',
      'v40_rule_review:' || v_saved.id::text
    );
  END IF;

  PERFORM private.v40_idempotency_store(v_actor, 'review_guidance', p_idempotency_key, v_req_payload, to_jsonb(v_saved));
  RETURN v_saved;
END;
$$;

REVOKE ALL ON FUNCTION private.v40_has_studio_privilege(),
  private.v40_has_rules_privilege(boolean),
  private.v40_require_actor(text),
  private.v40_require_actor(boolean),
  private.v40_can_read_studio_assignments(text,jsonb),
  private.v40_can_read_studio_event(text,jsonb,jsonb),
  private.v40_can_read_rule_event(uuid,jsonb,jsonb),
  private.v40_fits_opening_hours(integer,integer,timestamptz,timestamptz),
  private.v40_idempotency_lookup(text,text,text,jsonb),
  private.v40_idempotency_store(text,text,text,jsonb,jsonb),
  private.v40_record_audit(text,text,text,text,text,text,jsonb,jsonb,text),
  private.v40_lock_studio_names(text,text),
  private.v40_shifts_studio_lock_row(),
  private.v40_enforce_shift_studio_overlap()
  FROM PUBLIC, anon, authenticated, service_role;

-- RLS policy predicate helpers evaluate under invoker role during SELECT queries and
-- remain fail-closed via current_business_user_is_active() + RBAC/brand-scope checks.
GRANT EXECUTE ON FUNCTION private.v40_has_studio_privilege(),
  private.v40_has_rules_privilege(boolean),
  private.v40_can_read_studio_assignments(text,jsonb),
  private.v40_can_read_studio_event(text,jsonb,jsonb),
  private.v40_can_read_rule_event(uuid,jsonb,jsonb)
  TO authenticated;

REVOKE ALL ON FUNCTION public.studio_upsert_room(jsonb),
  public.studio_upsert_booking(jsonb),
  public.studio_cancel_booking(uuid,integer,text,text),
  public.studio_batch_assign_rooms(jsonb,jsonb,text,boolean,text),
  public.studio_undo_allocation_batch(uuid,text,text),
  public.studio_save_allocation_plan(text,jsonb,text,text),
  public.studio_archive_allocation_plan(uuid),
  public.ops_rule_upsert_review(text,text,text,integer,text),
  public.ops_rule_submit_guidance(jsonb),
  public.ops_rule_review_guidance(uuid,text,text,text)
  FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.studio_upsert_room(jsonb),
  public.studio_upsert_booking(jsonb),
  public.studio_cancel_booking(uuid,integer,text,text),
  public.studio_batch_assign_rooms(jsonb,jsonb,text,boolean,text),
  public.studio_undo_allocation_batch(uuid,text,text),
  public.studio_save_allocation_plan(text,jsonb,text,text),
  public.studio_archive_allocation_plan(uuid),
  public.ops_rule_upsert_review(text,text,text,integer,text),
  public.ops_rule_submit_guidance(jsonb),
  public.ops_rule_review_guidance(uuid,text,text,text)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
