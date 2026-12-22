#!/usr/bin/env bash
# Run with PostgreSQL 17 binaries on PATH. All writes stay in a new RAM cluster.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
unset PGOPTIONS PGPASSWORD PGSERVICE PGHOST PGPORT PGUSER PGDATABASE DATABASE_URL
[[ "$(pg_config --version)" == "PostgreSQL 17."* ]] || { echo PG17_REQUIRED; exit 1; }
root=$(mktemp -d /dev/shm/rc19-brand-fp.XXXXXX)
port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
cleanup() {
  if [[ -f "$root/data/postmaster.pid" ]]; then pg_ctl -D "$root/data" -m fast -w stop >/dev/null; fi
  [[ "$root" == /dev/shm/rc19-brand-fp.* ]] && rm -rf -- "$root"
}
trap cleanup EXIT
initdb -D "$root/data" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >"$root/init.log"
pg_ctl -D "$root/data" -l "$root/pg.log" -o "-h 127.0.0.1 -p $port -k $root" -w start >/dev/null
createdb -h 127.0.0.1 -p "$port" -U postgres rc19_brand01_disposable
db="postgresql://postgres@127.0.0.1:$port/rc19_brand01_disposable"
proposal=supabase/proposals/rc19-brand01/20261030120000_rc19_brand01_catalog_review_only.sql
migration=supabase/migrations/20261216100001_rc19_brand01_catalog_reconcile.sql
sto=supabase/proposals/rc19-sto02-resource-registry/20261027150000_rc19_sto02_resource_registry.sql
psql "$db" -X -v ON_ERROR_STOP=1 -q -c 'create schema private; create schema auth;' \
  -f tests/brand01/postgres17_setup.sql -f "$sto" -f "$proposal" >"$root/setup.log" 2>&1
psql "$db" -X -v ON_ERROR_STOP=1 -q -c "insert into public.brand01_products(id,product_code,name,owner_id,created_by,updated_by) values ('preservation-test','P-PRESERVE','Preserved','admin-a','admin-a','admin-a')" >/dev/null
before=$(psql "$db" -X -At -v ON_ERROR_STOP=1 -c "select to_jsonb(p)::text from public.brand01_products p where id='preservation-test'")
[[ -n "$before" ]] || exit 1
psql "$db" -X -v ON_ERROR_STOP=1 -q -c 'grant all on all tables in schema public to service_role' -f "$migration" >"$root/existing.log" 2>&1
after=$(psql "$db" -X -At -v ON_ERROR_STOP=1 -c "select to_jsonb(p)::text from public.brand01_products p where id='preservation-test'")
[[ "$before" == "$after" ]] || { echo BRAND_DATA_CHANGED; exit 1; }
psql "$db" -X -v ON_ERROR_STOP=1 -q -c 'begin; set local role authenticated' -f tests/brand01/postgres17_assertions.sql -c rollback >"$root/assert.log" 2>&1
psql "$db" -X -v ON_ERROR_STOP=1 -q -c 'alter table public.brand01_products disable row level security' >/dev/null
if psql "$db" -X -v ON_ERROR_STOP=1 -q -f "$migration" >"$root/drift.log" 2>&1; then echo BRAND_DRIFT_UNEXPECTED_PASS; exit 1; fi
grep -q BRAND01_CATALOG_MISMATCH "$root/drift.log"
createdb -h 127.0.0.1 -p "$port" -U postgres rc19_brand01_fresh
fresh="postgresql://postgres@127.0.0.1:$port/rc19_brand01_fresh"
psql "$fresh" -X -v ON_ERROR_STOP=1 -q -c 'create schema private; create schema auth;' \
  -f <(sed '/^create role /d' tests/brand01/postgres17_setup.sql) -f "$sto" \
  -c 'alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant all on functions to anon, authenticated, service_role; alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;' \
  -f "$migration" >"$root/fresh.log" 2>&1
psql "$fresh" -X -v ON_ERROR_STOP=1 -q -c 'begin; set local role authenticated' -f tests/brand01/postgres17_assertions.sql -c rollback >"$root/fresh-assert.log" 2>&1
echo 'BRAND01_PG17_RECONCILE=PASS existing,fresh,authorization,drift-denial'
