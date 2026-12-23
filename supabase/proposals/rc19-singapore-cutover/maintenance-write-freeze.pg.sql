-- LOCAL / PROPOSAL ONLY. Do not run against Seoul or Singapore as part of this
-- checkpoint. A separately reviewed, project-identity-scoped operator must
-- execute this only after Owner GO and after external Auth/Storage controls are
-- understood. This does not modify managed Auth or Storage schemas.
--
-- Covers DML and TRUNCATE on application tables in public/private. It does not
-- freeze Auth API writes, Storage secret-key requests, external integrations,
-- DDL, or direct sequence functions. Do not claim a complete freeze from this
-- file alone.

BEGIN;

CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS private.rc19_cutover_write_freeze_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_by name NOT NULL DEFAULT session_user
);

CREATE TABLE IF NOT EXISTS private.rc19_cutover_write_freeze_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  enabled boolean NOT NULL,
  changed_at timestamptz NOT NULL,
  changed_by name NOT NULL
);

ALTER TABLE private.rc19_cutover_write_freeze_state
  ADD COLUMN IF NOT EXISTS freeze_epoch uuid;
ALTER TABLE private.rc19_cutover_write_freeze_events
  ADD COLUMN IF NOT EXISTS freeze_epoch uuid;

INSERT INTO private.rc19_cutover_write_freeze_state(singleton, enabled)
VALUES (true, false)
ON CONFLICT (singleton) DO NOTHING;

REVOKE ALL ON TABLE private.rc19_cutover_write_freeze_state FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE private.rc19_cutover_write_freeze_events FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.rc19_cutover_write_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  freeze_enabled boolean;
  effective_role text;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock_shared(621905501731::bigint);
  SELECT state.enabled INTO freeze_enabled
    FROM private.rc19_cutover_write_freeze_state AS state
   WHERE state.singleton
   FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'RC19_CUTOVER_FREEZE_STATE_MISSING';
  END IF;

  IF NOT freeze_enabled THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  effective_role := NULLIF(pg_catalog.current_setting('role', true), 'none');
  effective_role := COALESCE(effective_role, session_user::text);
  IF effective_role = 'postgres' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION USING
    ERRCODE = '55000',
    MESSAGE = 'RC19_CUTOVER_WRITE_FREEZE_ACTIVE',
    DETAIL = pg_catalog.format('table=%I.%I operation=%s', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP);
END;
$$;

CREATE OR REPLACE FUNCTION private.rc19_cutover_truncate_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  freeze_enabled boolean;
  effective_role text;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock_shared(621905501731::bigint);
  SELECT state.enabled INTO freeze_enabled
    FROM private.rc19_cutover_write_freeze_state AS state
   WHERE state.singleton
   FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'RC19_CUTOVER_FREEZE_STATE_MISSING';
  END IF;
  IF NOT freeze_enabled THEN RETURN NULL; END IF;

  effective_role := NULLIF(pg_catalog.current_setting('role', true), 'none');
  effective_role := COALESCE(effective_role, session_user::text);
  IF effective_role = 'postgres' THEN RETURN NULL; END IF;

  RAISE EXCEPTION USING
    ERRCODE = '55000',
    MESSAGE = 'RC19_CUTOVER_WRITE_FREEZE_ACTIVE',
    DETAIL = pg_catalog.format('table=%I.%I operation=TRUNCATE', TG_TABLE_SCHEMA, TG_TABLE_NAME);
END;
$$;

CREATE OR REPLACE FUNCTION private.set_rc19_cutover_write_freeze(p_enabled boolean)
RETURNS TABLE(enabled boolean, changed_at timestamptz, event_id bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  effective_role text;
  active_jobs bigint := 0;
  running_jobs bigint := 0;
  changed_at_value timestamptz;
  event_id_value bigint;
  freeze_epoch_value uuid;
BEGIN
  effective_role := NULLIF(pg_catalog.current_setting('role', true), 'none');
  effective_role := COALESCE(effective_role, session_user::text);
  IF session_user <> 'postgres' OR effective_role <> 'postgres' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'RC19_CUTOVER_OPERATOR_REQUIRED';
  END IF;

  IF p_enabled THEN
    freeze_epoch_value := NULLIF(pg_catalog.current_setting('app.rc19_freeze_epoch', true), '')::uuid;
    IF freeze_epoch_value IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'RC19_CUTOVER_FREEZE_EPOCH_REQUIRED';
    END IF;
  END IF;

  -- Exclusive transaction lock drains guarded writes. New writers wait, then
  -- observe the committed state under a row lock; stale snapshots fail closed.
  PERFORM pg_catalog.pg_advisory_xact_lock(621905501731::bigint);

  IF p_enabled AND pg_catalog.to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM cron.job WHERE active' INTO active_jobs;
    IF active_jobs <> 0 THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'RC19_CUTOVER_CRON_JOBS_ACTIVE';
    END IF;
  END IF;
  IF p_enabled AND pg_catalog.to_regclass('cron.job_run_details') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM cron.job_run_details WHERE status = ''running''' INTO running_jobs;
    IF running_jobs <> 0 THEN
      RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'RC19_CUTOVER_CRON_JOB_RUNNING';
    END IF;
  END IF;

  UPDATE private.rc19_cutover_write_freeze_state AS state
     SET enabled = p_enabled,
         freeze_epoch = CASE WHEN p_enabled THEN freeze_epoch_value ELSE NULL END,
         changed_at = pg_catalog.clock_timestamp(),
         changed_by = session_user
   WHERE state.singleton
  RETURNING state.changed_at INTO changed_at_value;
  IF changed_at_value IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'RC19_CUTOVER_FREEZE_STATE_MISSING';
  END IF;

  INSERT INTO private.rc19_cutover_write_freeze_events AS inserted_event(enabled, changed_at, changed_by, freeze_epoch)
  VALUES (p_enabled, changed_at_value, session_user, freeze_epoch_value)
  RETURNING inserted_event.event_id INTO event_id_value;

  RETURN QUERY SELECT p_enabled, changed_at_value, event_id_value;
END;
$$;

REVOKE ALL ON FUNCTION private.rc19_cutover_write_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.rc19_cutover_truncate_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.set_rc19_cutover_write_freeze(boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.set_rc19_cutover_write_freeze(boolean) TO postgres;

DO $$
DECLARE
  relation record;
  existing_function oid;
BEGIN
  FOR relation IN
    SELECT c.oid, n.nspname, c.relname, c.relispartition
      FROM pg_catalog.pg_class AS c
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
     WHERE n.nspname IN ('public', 'private')
       AND c.relkind IN ('r', 'p')
       AND NOT (n.nspname = 'private' AND c.relname IN (
         'rc19_cutover_write_freeze_state',
         'rc19_cutover_write_freeze_events'
       ))
       AND NOT EXISTS (
         SELECT 1
           FROM pg_catalog.pg_depend AS dependency
          WHERE dependency.classid = 'pg_catalog.pg_class'::pg_catalog.regclass
            AND dependency.objid = c.oid
            AND dependency.deptype = 'e'
       )
     ORDER BY n.nspname, c.relname
  LOOP
    IF NOT relation.relispartition THEN
      SELECT trigger.tgfoid INTO existing_function
        FROM pg_catalog.pg_trigger AS trigger
       WHERE trigger.tgrelid = relation.oid
         AND trigger.tgname = 'rc19_cutover_write_guard'
         AND NOT trigger.tgisinternal;

      IF FOUND AND existing_function <> 'private.rc19_cutover_write_guard()'::pg_catalog.regprocedure THEN
        RAISE EXCEPTION 'RC19_CUTOVER_TRIGGER_NAME_CONFLICT table=%.%', relation.nspname, relation.relname;
      ELSIF NOT FOUND THEN
        EXECUTE pg_catalog.format(
          'CREATE TRIGGER rc19_cutover_write_guard BEFORE INSERT OR UPDATE OR DELETE ON %I.%I FOR EACH ROW EXECUTE FUNCTION private.rc19_cutover_write_guard()',
          relation.nspname, relation.relname
        );
      END IF;
    END IF;

    existing_function := NULL;
    SELECT trigger.tgfoid INTO existing_function
      FROM pg_catalog.pg_trigger AS trigger
     WHERE trigger.tgrelid = relation.oid
       AND trigger.tgname = 'rc19_cutover_truncate_guard'
       AND NOT trigger.tgisinternal;

    IF FOUND AND existing_function <> 'private.rc19_cutover_truncate_guard()'::pg_catalog.regprocedure THEN
      RAISE EXCEPTION 'RC19_CUTOVER_TRIGGER_NAME_CONFLICT table=%.%', relation.nspname, relation.relname;
    ELSIF NOT FOUND THEN
      EXECUTE pg_catalog.format(
        'CREATE TRIGGER rc19_cutover_truncate_guard BEFORE TRUNCATE ON %I.%I FOR EACH STATEMENT EXECUTE FUNCTION private.rc19_cutover_truncate_guard()',
        relation.nspname, relation.relname
      );
    END IF;
  END LOOP;
END;
$$;

COMMIT;

SELECT current_database() AS local_database,
       (SELECT state.enabled FROM private.rc19_cutover_write_freeze_state AS state WHERE state.singleton) AS freeze_enabled,
       count(DISTINCT trigger.tgrelid)::integer AS application_relations_guarded
  FROM pg_catalog.pg_trigger AS trigger
  JOIN pg_catalog.pg_class AS relation ON relation.oid = trigger.tgrelid
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
 WHERE namespace.nspname IN ('public', 'private')
   AND trigger.tgname IN ('rc19_cutover_write_guard', 'rc19_cutover_truncate_guard')
   AND NOT trigger.tgisinternal;
