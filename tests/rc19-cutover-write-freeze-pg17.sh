#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SQL_FILE="$REPO_ROOT/supabase/proposals/rc19-singapore-cutover/maintenance-write-freeze.pg.sql"

: "${PGHOST:?Set PGHOST to the isolated PostgreSQL 17 socket directory}"
: "${PGPORT:?Set PGPORT to the isolated PostgreSQL 17 port}"
: "${PGUSER:?Set PGUSER to postgres in the isolated PostgreSQL 17 cluster}"
: "${PGDATABASE:?Set PGDATABASE to a disposable rc19_freeze_test_* database}"

case "$PGHOST" in
  /tmp/*|/var/run/postgresql|localhost|127.0.0.1) ;;
  *) echo 'REFUSED: PGHOST must be local to the isolated test cluster.' >&2; exit 2 ;;
esac
case "$PGUSER" in
  postgres) ;;
  *) echo 'REFUSED: PGUSER must be postgres in the isolated test cluster.' >&2; exit 2 ;;
esac
case "$PGDATABASE" in
  rc19_freeze_test_*) ;;
  *) echo 'REFUSED: PGDATABASE must start with rc19_freeze_test_.' >&2; exit 2 ;;
esac

version_num="$(psql -X -qAt -v ON_ERROR_STOP=1 -c 'SHOW server_version_num')"
if (( version_num < 170000 )); then
  echo "REFUSED: PostgreSQL 17 required; server_version_num=$version_num" >&2
  exit 2
fi

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT
last_freeze_epoch=''
last_freeze_event_id=''

psql -X -q -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN BYPASSRLS; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA IF NOT EXISTS cron;
CREATE TABLE IF NOT EXISTS cron.job(jobid integer PRIMARY KEY, active boolean NOT NULL);
CREATE TABLE IF NOT EXISTS cron.job_run_details(jobid integer, status text NOT NULL);
TRUNCATE cron.job, cron.job_run_details;
INSERT INTO cron.job VALUES (1, true);
DROP TABLE IF EXISTS public.rc19_cutover_write_freeze_probe;
DROP TABLE IF EXISTS public.rc19_cutover_write_freeze_partitioned CASCADE;
CREATE TABLE public.rc19_cutover_write_freeze_probe(id integer PRIMARY KEY, value text NOT NULL);
CREATE TABLE public.rc19_cutover_write_freeze_partitioned(id integer NOT NULL, value text NOT NULL)
  PARTITION BY RANGE (id);
CREATE TABLE public.rc19_cutover_write_freeze_partition_0
  PARTITION OF public.rc19_cutover_write_freeze_partitioned FOR VALUES FROM (0) TO (10);
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON public.rc19_cutover_write_freeze_probe TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON public.rc19_cutover_write_freeze_partitioned TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON public.rc19_cutover_write_freeze_partition_0 TO anon, authenticated, service_role;
INSERT INTO public.rc19_cutover_write_freeze_probe VALUES (1, 'seed');
INSERT INTO public.rc19_cutover_write_freeze_partitioned VALUES (1, 'partition-seed');
SQL

psql -X -q -v ON_ERROR_STOP=1 -f "$SQL_FILE"

expect_denial() {
  local expected="$1"
  local sql="$2"
  local output="$tmp_dir/denial.log"
  if psql -X -q -v ON_ERROR_STOP=1 -c "$sql" >"$output" 2>&1; then
    echo "FAIL: statement unexpectedly succeeded; expected=$expected" >&2
    exit 1
  fi
  if ! grep -q "$expected" "$output"; then
    echo "FAIL: denial reason did not match; expected=$expected" >&2
    sed -n '/ERROR:/p' "$output" >&2
    exit 1
  fi
}

expect_freeze_denial() {
  local expected="$1"
  local epoch
  epoch="$(cat /proc/sys/kernel/random/uuid)"
  expect_denial "$expected" "SELECT pg_catalog.set_config('app.rc19_freeze_epoch', '$epoch', false); SELECT * FROM private.set_rc19_cutover_write_freeze(true)"
}

enable_freeze() {
  last_freeze_epoch="$(cat /proc/sys/kernel/random/uuid)"
  psql -X -q -v ON_ERROR_STOP=1 -c "SELECT pg_catalog.set_config('app.rc19_freeze_epoch', '$last_freeze_epoch', false); SELECT * FROM private.set_rc19_cutover_write_freeze(true)" >/dev/null
  local receipt
  receipt="$(psql -X -qAt -F '|' -v ON_ERROR_STOP=1 -c "SELECT state.freeze_epoch::text, event.event_id FROM private.rc19_cutover_write_freeze_state state JOIN LATERAL (SELECT event_id, freeze_epoch FROM private.rc19_cutover_write_freeze_events WHERE enabled ORDER BY event_id DESC LIMIT 1) event ON event.freeze_epoch=state.freeze_epoch WHERE state.singleton AND state.enabled")"
  IFS='|' read -r last_freeze_epoch_verified last_freeze_event_id <<<"$receipt"
  [[ "$last_freeze_epoch_verified" == "$last_freeze_epoch" && "$last_freeze_event_id" =~ ^[0-9]+$ ]] || {
    echo 'FAIL: freeze state and append-only event do not share the generated freeze epoch.' >&2
    exit 1
  }
}

expect_denial 'RC19_CUTOVER_FREEZE_EPOCH_REQUIRED' "SELECT * FROM private.set_rc19_cutover_write_freeze(true)"
expect_freeze_denial 'RC19_CUTOVER_CRON_JOBS_ACTIVE'
psql -X -q -v ON_ERROR_STOP=1 -c 'UPDATE cron.job SET active = false'
psql -X -q -v ON_ERROR_STOP=1 -c "INSERT INTO cron.job_run_details VALUES (1, 'running')"
expect_freeze_denial 'RC19_CUTOVER_CRON_JOB_RUNNING'
psql -X -q -v ON_ERROR_STOP=1 -c "UPDATE cron.job_run_details SET status = 'succeeded'"
enable_freeze

read_count="$(psql -X -qAt -v ON_ERROR_STOP=1 -c 'SET ROLE anon; SELECT count(*) FROM public.rc19_cutover_write_freeze_probe')"
[[ "$read_count" == '1' ]] || { echo "FAIL: read-only access changed count=$read_count" >&2; exit 1; }
expect_denial 'RC19_CUTOVER_WRITE_FREEZE_ACTIVE' "SET ROLE anon; INSERT INTO public.rc19_cutover_write_freeze_probe VALUES (2, 'blocked')"
expect_denial 'RC19_CUTOVER_WRITE_FREEZE_ACTIVE' "SET ROLE authenticated; UPDATE public.rc19_cutover_write_freeze_probe SET value = 'blocked' WHERE id = 1"
expect_denial 'RC19_CUTOVER_WRITE_FREEZE_ACTIVE' "SET ROLE service_role; DELETE FROM public.rc19_cutover_write_freeze_probe WHERE id = 1"
expect_denial 'RC19_CUTOVER_WRITE_FREEZE_ACTIVE' "SET ROLE anon; TRUNCATE public.rc19_cutover_write_freeze_probe"
expect_denial 'RC19_CUTOVER_WRITE_FREEZE_ACTIVE' "SET ROLE anon; TRUNCATE public.rc19_cutover_write_freeze_partition_0"
expect_denial 'RC19_CUTOVER_WRITE_FREEZE_ACTIVE' "SET ROLE authenticated; INSERT INTO public.rc19_cutover_write_freeze_partitioned VALUES (2, 'blocked')"

count_after_denials="$(psql -X -qAt -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM public.rc19_cutover_write_freeze_probe')"
[[ "$count_after_denials" == '1' ]] || { echo "FAIL: denied writes changed data count=$count_after_denials" >&2; exit 1; }

# The explicit postgres database operator retains a narrow recovery path.
psql -X -q -v ON_ERROR_STOP=1 -c "INSERT INTO public.rc19_cutover_write_freeze_probe VALUES (2, 'operator-recovery')"

# Enabling the barrier waits for an in-flight guarded writer to finish.
psql -X -q -v ON_ERROR_STOP=1 -c 'SELECT * FROM private.set_rc19_cutover_write_freeze(false)' >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -c "SET ROLE authenticated; BEGIN; UPDATE public.rc19_cutover_write_freeze_probe SET value = 'writer-complete' WHERE id = 1; SELECT pg_sleep(2); COMMIT" >/dev/null 2>&1 &
writer_pid=$!
sleep 0.2
started_ms="$(date +%s%3N)"
enable_freeze
finished_ms="$(date +%s%3N)"
wait "$writer_pid"
wait_ms=$((finished_ms - started_ms))
(( wait_ms >= 1200 )) || { echo "FAIL: freeze did not wait for in-flight writer; wait_ms=$wait_ms" >&2; exit 1; }

# A stale REPEATABLE READ snapshot cannot write after the committed barrier.
psql -X -q -v ON_ERROR_STOP=1 -c 'SELECT * FROM private.set_rc19_cutover_write_freeze(false)' >/dev/null
stale_log="$tmp_dir/stale-writer.log"
psql -X -q -v ON_ERROR_STOP=1 -c "BEGIN ISOLATION LEVEL REPEATABLE READ; SET ROLE authenticated; SELECT count(*) FROM public.rc19_cutover_write_freeze_probe; SELECT pg_sleep(1); UPDATE public.rc19_cutover_write_freeze_probe SET value = 'stale-snapshot-write' WHERE id = 1; COMMIT" >"$stale_log" 2>&1 &
stale_pid=$!
sleep 0.2
enable_freeze
if wait "$stale_pid"; then
  echo 'FAIL: stale REPEATABLE READ writer succeeded after freeze.' >&2
  exit 1
fi
grep -Eq 'could not serialize access|RC19_CUTOVER_WRITE_FREEZE_ACTIVE' "$stale_log" || {
  echo 'FAIL: stale writer failed for an unexpected reason.' >&2
  sed -n '/ERROR:/p' "$stale_log" >&2
  exit 1
}
[[ "$(psql -X -qAt -v ON_ERROR_STOP=1 -c "SELECT value FROM public.rc19_cutover_write_freeze_probe WHERE id = 1")" == 'writer-complete' ]] || {
  echo 'FAIL: stale writer changed the persisted row.' >&2
  exit 1
}

psql -X -q -v ON_ERROR_STOP=1 -c 'SELECT * FROM private.set_rc19_cutover_write_freeze(false)' >/dev/null
psql -X -q -v ON_ERROR_STOP=1 -c "SET ROLE anon; INSERT INTO public.rc19_cutover_write_freeze_probe VALUES (3, 'after-thaw')"

echo "PG17_WRITE_FREEZE_TEST=PASS database=$PGDATABASE version=$version_num in_flight_wait_ms=$wait_ms stale_snapshot=DENIED service_role=DENIED truncate=DENIED read_only=PASS reversible=PASS freeze_epoch=$last_freeze_epoch event_id=$last_freeze_event_id external_auth_storage_integration_sequence_ddl_controls=REQUIRED_NOT_PROVEN"
