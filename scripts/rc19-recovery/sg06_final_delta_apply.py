#!/usr/bin/env python3
"""Apply one Owner-reviewed, row-hash-bound SG06 final-delta bundle.

The bundle is sensitive and is read from stdin only. It is never persisted or
printed. The planner output stays fingerprint-only; this runner adds a narrowly
scoped PostgreSQL DML path and refuses plans with unresolved blockers.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

SOURCE_REF = "egdjnpmoasarrttvhgds"
TARGET_REF = "eabriaizfbxilgtmtrca"
TARGET_HOST = "aws-1-ap-southeast-1.pooler.supabase.com"
TARGET_USER = f"postgres.{TARGET_REF}"
BUNDLE_VERSION = "rc19-sg06-final-delta-apply-bundle/v1"
ROW_HASH_ALGORITHM = "pg_jsonb_text_sha256/v1"
PRIMARY_KEY_HASH_ALGORITHM = "pg_jsonb_pk_object_text_sha256/v1"
IDENTIFIER = re.compile(r"^[a-z_][a-z0-9_]*$")
SHA256 = re.compile(r"^[0-9a-f]{64}$")


class ApplyError(ValueError):
    """A sanitized fail-closed apply-contract error."""


def _sha(value: Any, label: str) -> str:
    if not isinstance(value, str) or not SHA256.fullmatch(value):
        raise ApplyError(f"INVALID_SHA256:{label}")
    return value


def _ident(value: Any, label: str) -> str:
    if not isinstance(value, str) or not IDENTIFIER.fullmatch(value):
        raise ApplyError(f"INVALID_IDENTIFIER:{label}")
    return '"' + value + '"'


def _qualified(value: Any) -> tuple[str, str, str]:
    if not isinstance(value, str) or value.count(".") != 1:
        raise ApplyError("INVALID_TABLE_NAME")
    schema, table = value.split(".")
    if schema not in {"public", "private"}:
        raise ApplyError("TABLE_SCHEMA_NOT_ALLOWED")
    return schema, table, f"{_ident(schema, 'schema')}.{_ident(table, 'table')}"


def _literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _json(value: Any) -> str:
    try:
        return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                          allow_nan=False)
    except (TypeError, ValueError) as exc:
        raise ApplyError("BUNDLE_JSON_VALUE_INVALID") from exc


def plan_sha256(plan_raw: bytes) -> str:
    return hashlib.sha256(plan_raw).hexdigest()


def validate_bundle(plan: dict[str, Any], bundle: dict[str, Any], *,
                    plan_digest: str, approved_plan_digest: str,
                    bundle_digest: str, approved_bundle_digest: str) -> None:
    if not SHA256.fullmatch(plan_digest) or plan_digest != approved_plan_digest:
        raise ApplyError("APPROVED_PLAN_SHA256_MISMATCH")
    if not SHA256.fullmatch(bundle_digest) or bundle_digest != approved_bundle_digest:
        raise ApplyError("APPROVED_BUNDLE_SHA256_MISMATCH")
    if plan.get("source_ref") != SOURCE_REF or plan.get("target_ref") != TARGET_REF:
        raise ApplyError("PLAN_PROJECT_IDENTITY_MISMATCH")
    if plan.get("status") != "DRY_RUN_COMPLETE" or plan.get("blockers"):
        raise ApplyError("PLAN_HAS_UNRESOLVED_BLOCKERS")
    algorithms = plan.get("hash_algorithms", {})
    if (algorithms.get("row") != {"source": ROW_HASH_ALGORITHM, "target": ROW_HASH_ALGORITHM}
            or algorithms.get("primary_key") != {"source": PRIMARY_KEY_HASH_ALGORITHM,
                                                  "target": PRIMARY_KEY_HASH_ALGORITHM}):
        raise ApplyError("PLAN_HASH_ALGORITHM_UNSUPPORTED")
    if plan.get("auth", {}).get("runtime_status") != "MATCH":
        raise ApplyError("AUTH_RUNTIME_POLICY_NOT_CLOSED")
    if plan.get("storage", {}).get("operation_count") != 0:
        raise ApplyError("STORAGE_DELTA_REQUIRES_SEPARATE_API_TRANSFER")
    if bundle.get("artifact_version") != BUNDLE_VERSION:
        raise ApplyError("BUNDLE_VERSION_MISMATCH")
    if (bundle.get("source_ref") != SOURCE_REF or bundle.get("target_ref") != TARGET_REF
            or bundle.get("plan_sha256") != plan_digest):
        raise ApplyError("BUNDLE_PLAN_IDENTITY_MISMATCH")

    source_freeze = bundle.get("source_freeze")
    target_freeze = bundle.get("target_freeze")
    if (not isinstance(source_freeze, dict) or source_freeze.get("enabled") is not True
            or source_freeze.get("manifest_sha256") != plan.get("source_manifest_sha256")
            or source_freeze.get("auth_storage_integrations_drained") is not True
            or source_freeze.get("sequence_calls_blocked") is not True):
        raise ApplyError("SOURCE_FREEZE_RECEIPT_INCOMPLETE")
    if (not isinstance(target_freeze, dict) or target_freeze.get("enabled") is not True
            or target_freeze.get("manifest_sha256") != plan.get("target_manifest_sha256")
            or target_freeze.get("auth_storage_integrations_drained") is not True
            or target_freeze.get("sequence_calls_blocked") is not True):
        raise ApplyError("TARGET_FREEZE_RECEIPT_INCOMPLETE")

    expected = plan.get("apply_order")
    supplied = bundle.get("operations")
    if not isinstance(expected, list) or not isinstance(supplied, list) or len(expected) != len(supplied):
        raise ApplyError("APPLY_OPERATION_SET_MISMATCH")
    for index, (operation, payload) in enumerate(zip(expected, supplied, strict=True)):
        if not isinstance(payload, dict):
            raise ApplyError("APPLY_OPERATION_INVALID")
        for key in ("operation", "table", "pk_sha256", "before_row_sha256", "after_row_sha256"):
            if payload.get(key) != operation.get(key):
                raise ApplyError(f"APPLY_OPERATION_PLAN_MISMATCH:{index}:{key}")
        schema, table, _ = _qualified(operation.get("table"))
        _ = schema, table
        pk_columns = operation.get("pk_columns")
        if not isinstance(pk_columns, list) or not pk_columns:
            raise ApplyError("PLAN_PRIMARY_KEY_CONTRACT_MISSING")
        for column in pk_columns:
            _ident(column, "primary_key")
        pk_values = payload.get("pk_values")
        if not isinstance(pk_values, dict) or set(pk_values) != set(pk_columns):
            raise ApplyError("PRIMARY_KEY_VALUES_INVALID")
        if payload.get("pk_columns") != pk_columns:
            raise ApplyError("PRIMARY_KEY_CONTRACT_MISMATCH")
        _sha(operation.get("pk_sha256"), "operation.pk_sha256")
        if operation.get("before_row_sha256") is not None:
            _sha(operation.get("before_row_sha256"), "operation.before_row_sha256")
        if operation.get("after_row_sha256") is not None:
            _sha(operation.get("after_row_sha256"), "operation.after_row_sha256")
        if operation.get("operation") in {"INSERT", "UPDATE"}:
            row = payload.get("after_row")
            if not isinstance(row, dict) or not set(pk_columns).issubset(row):
                raise ApplyError("AFTER_ROW_PAYLOAD_INVALID")
            if any(row[key] != pk_values[key] for key in pk_columns):
                raise ApplyError("AFTER_ROW_PRIMARY_KEY_MISMATCH")
            for column in row:
                _ident(column, "after_row")
        elif operation.get("operation") == "DELETE":
            if payload.get("after_row") is not None or operation.get("after_row_sha256") is not None:
                raise ApplyError("DELETE_AFTER_IMAGE_INVALID")
        else:
            raise ApplyError("OPERATION_NOT_ALLOWED")

    preserved = plan.get("preserved_target_changes", [])
    preserved_payload = bundle.get("preserved_rows", [])
    if not isinstance(preserved, list) or not isinstance(preserved_payload, list):
        raise ApplyError("PRESERVED_ROW_CONTRACT_INVALID")
    if len(preserved) != len(preserved_payload):
        raise ApplyError("PRESERVED_ROW_SET_MISMATCH")
    for expected_row, actual_row in zip(preserved, preserved_payload, strict=True):
        if not isinstance(actual_row, dict):
            raise ApplyError("PRESERVED_ROW_CONTRACT_INVALID")
        if any(actual_row.get(key) != expected_row.get(key)
               for key in ("table", "pk_sha256", "column", "reason", "target_row_sha256")):
            raise ApplyError("PRESERVED_ROW_PLAN_MISMATCH")
        _qualified(actual_row.get("table"))
        if not isinstance(actual_row.get("pk_columns"), list) or not isinstance(actual_row.get("pk_values"), dict):
            raise ApplyError("PRESERVED_ROW_KEY_INVALID")
        if set(actual_row["pk_columns"]) != set(actual_row["pk_values"]):
            raise ApplyError("PRESERVED_ROW_KEY_INVALID")
        _sha(actual_row.get("row_sha256"), "preserved.row_sha256")
        if actual_row["row_sha256"] != expected_row.get("target_row_sha256"):
            raise ApplyError("PRESERVED_ROW_HASH_MISMATCH")

    planned_sequences = plan.get("sequence_adjustments", [])
    supplied_sequences = bundle.get("sequences", [])
    if not isinstance(planned_sequences, list) or not isinstance(supplied_sequences, list):
        raise ApplyError("SEQUENCE_CONTRACT_INVALID")
    if len(planned_sequences) != len(supplied_sequences):
        raise ApplyError("SEQUENCE_SET_MISMATCH")
    for planned, actual in zip(planned_sequences, supplied_sequences, strict=True):
        if (not isinstance(actual, dict) or actual.get("name") != planned.get("name")
                or actual.get("set_value") != planned.get("set_value")):
            raise ApplyError("SEQUENCE_PLAN_MISMATCH")
        if not isinstance(actual.get("owned_table"), str) or not isinstance(actual.get("owned_column"), str):
            raise ApplyError("SEQUENCE_OWNER_MAPPING_REQUIRED")
        _qualified(actual["name"])
        _qualified(actual["owned_table"])
        _ident(actual["owned_column"], "sequence.owned_column")
        if isinstance(actual["set_value"], bool) or not isinstance(actual["set_value"], int) or actual["set_value"] < 0:
            raise ApplyError("SEQUENCE_HIGH_WATER_INVALID")
        if isinstance(actual.get("increment_by"), bool) or actual.get("increment_by") != 1:
            raise ApplyError("ONLY_POSITIVE_UNIT_SEQUENCE_SUPPORTED")
        if actual.get("cycle") is not False:
            raise ApplyError("CYCLING_SEQUENCE_NOT_SUPPORTED")


def _row_hash_sql(qualified_table: str, pk_columns: list[str], pk_values: dict[str, Any], digest: str) -> str:
    pairs = ", ".join(f"{_literal(column)}, pg_catalog.to_jsonb(row_value)->{_literal(column)}"
                       for column in pk_columns)
    predicates = " AND ".join(
        f"row_value.{_ident(column, 'pk')} IS NOT DISTINCT FROM "
        f"(pg_catalog.jsonb_populate_record(NULL::{qualified_table}, {_literal(_json(pk_values))}::jsonb)).{_ident(column, 'pk')}"
        for column in pk_columns
    )
    return (
        f"SELECT pg_catalog.encode({digest}(pg_catalog.convert_to(pg_catalog.to_jsonb(row_value)::text, 'UTF8'), 'sha256'), 'hex'), "
        f"pg_catalog.encode({digest}(pg_catalog.convert_to(pg_catalog.jsonb_build_object({pairs})::text, 'UTF8'), 'sha256'), 'hex') "
        f"FROM {qualified_table} AS row_value WHERE {predicates} FOR UPDATE"
    )


def _select_into(row_hash_query: str) -> str:
    select_part, from_part = row_hash_query.split(" FROM ", 1)
    return f"{select_part} INTO current_hash,current_pk_hash FROM {from_part}"


def _catalog_columns(env: dict[str, str], psql: str, table_name: str) -> list[dict[str, str]]:
    schema, table, _ = _qualified(table_name)
    sql = f"""
SELECT coalesce(jsonb_agg(jsonb_build_object(
  'name', a.attname, 'generated', a.attgenerated, 'identity', a.attidentity
) ORDER BY a.attnum), '[]'::jsonb)::text
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
WHERE n.nspname={_literal(schema)} AND c.relname={_literal(table)}
  AND c.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped
"""
    result = subprocess.run([psql, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-c", sql],
                            env=env, text=True, capture_output=True, check=False)
    if result.returncode != 0:
        raise ApplyError("TARGET_COLUMN_CATALOG_QUERY_FAILED" + _sqlstate_suffix(result.stderr))
    try:
        columns = json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise ApplyError("TARGET_COLUMN_CATALOG_INVALID") from exc
    if not columns:
        raise ApplyError("TARGET_TABLE_NOT_FOUND")
    return columns


def _sqlstate_suffix(stderr: str) -> str:
    match = re.search(r"(?:SQLSTATE|ERROR):?\s*([0-9A-Z]{5})", stderr)
    return f":SQLSTATE={match.group(1)}" if match else ""


def _target_preflight(env: dict[str, str], psql: str, *, local_test: bool) -> str:
    if local_test:
        host = env.get("PGHOST", "")
        db = env.get("PGDATABASE", "")
        if not (host.startswith("/tmp/") or host in {"localhost", "127.0.0.1"}):
            raise ApplyError("LOCAL_TEST_REQUIRES_LOCAL_HOST")
        if not db.startswith("rc19_delta_test_") or env.get("PGUSER") != "postgres":
            raise ApplyError("LOCAL_TEST_IDENTITY_INVALID")
    elif (env.get("PGHOST") != TARGET_HOST or env.get("PGPORT") != "5432"
          or env.get("PGDATABASE") != "postgres" or env.get("PGUSER") != TARGET_USER
          or env.get("PGSSLMODE") != "require"):
        raise ApplyError("SINGAPORE_CONNECTION_IDENTITY_MISMATCH")

    query = """
SELECT jsonb_build_object(
  'database', current_database(),
  'version', current_setting('server_version_num')::integer,
  'session_user', session_user,
  'restore_marker', EXISTS (
    SELECT 1 FROM rc19_sg06_restore.restore_state
     WHERE source_ref='egdjnpmoasarrttvhgds' AND target_ref='eabriaizfbxilgtmtrca'
  ),
  'freeze_enabled', coalesce((
    SELECT enabled FROM private.rc19_cutover_write_freeze_state WHERE singleton
  ), false),
  'active_jobs', CASE WHEN pg_catalog.to_regclass('cron.job') IS NULL THEN 0
    ELSE (SELECT count(*) FROM cron.job WHERE active) END,
  'running_jobs', CASE WHEN pg_catalog.to_regclass('cron.job_run_details') IS NULL THEN 0
    ELSE (SELECT count(*) FROM cron.job_run_details WHERE status='running') END,
  'digest_schema', (
    SELECT n.nspname FROM pg_catalog.pg_extension e
    JOIN pg_catalog.pg_namespace n ON n.oid=e.extnamespace
    WHERE e.extname='pgcrypto'
  )
)::text
"""
    result = subprocess.run([psql, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-c", query],
                            env=env, text=True, capture_output=True, check=False)
    if result.returncode != 0:
        raise ApplyError("TARGET_PREFLIGHT_QUERY_FAILED" + _sqlstate_suffix(result.stderr))
    try:
        identity = json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise ApplyError("TARGET_PREFLIGHT_IDENTITY_INVALID") from exc
    if identity.get("database") != "postgres" and not local_test:
        raise ApplyError("TARGET_DATABASE_MISMATCH")
    if identity.get("session_user") != "postgres":
        raise ApplyError("POSTGRES_OPERATOR_ROLE_REQUIRED")
    if identity.get("version", 0) < 170000:
        raise ApplyError("TARGET_POSTGRESQL_17_REQUIRED")
    if not identity.get("restore_marker") or not identity.get("freeze_enabled"):
        raise ApplyError("TARGET_RESTORE_MARKER_OR_FREEZE_MISSING")
    if identity.get("active_jobs") != 0 or identity.get("running_jobs") != 0:
        raise ApplyError("TARGET_CRON_NOT_QUIESCED")
    digest_schema = identity.get("digest_schema")
    if not isinstance(digest_schema, str) or not IDENTIFIER.fullmatch(digest_schema):
        raise ApplyError("PGCRYPTO_DIGEST_REQUIRED")
    return f'{_ident(digest_schema, "digest_schema")}.digest'


def _operation_sql(operation: dict[str, Any], columns: list[dict[str, str]], digest: str) -> tuple[str, str, str]:
    schema, table, qualified = _qualified(operation["table"])
    pk_columns = operation["pk_columns"]
    pk_values = operation["pk_values"]
    row = operation.get("after_row")
    by_name = {column["name"]: column for column in columns}
    if any(column not in by_name for column in pk_columns):
        raise ApplyError("TARGET_PRIMARY_KEY_COLUMN_MISSING")
    if isinstance(row, dict):
        if any(column not in by_name or by_name[column]["generated"] for column in row):
            raise ApplyError("AFTER_ROW_COLUMN_NOT_WRITABLE")
        writable = [column for column in by_name if column in row and not by_name[column]["generated"]]
    else:
        writable = []

    where = " AND ".join(
        f"target.{_ident(column, 'pk')} IS NOT DISTINCT FROM "
        f"(pg_catalog.jsonb_populate_record(NULL::{qualified}, {_literal(_json(pk_values))}::jsonb)).{_ident(column, 'pk')}"
        for column in pk_columns
    )
    precheck = _row_hash_sql(qualified, pk_columns, pk_values, digest)
    after = precheck
    op = operation["operation"]
    if op == "INSERT":
        if not writable:
            raise ApplyError("INSERT_HAS_NO_WRITABLE_COLUMNS")
        insert_cols = ", ".join(_ident(column, "insert") for column in writable)
        select_cols = ", ".join(f"source_row.{_ident(column, 'insert')}" for column in writable)
        override = " OVERRIDING SYSTEM VALUE" if any(by_name[column]["identity"] == "a" for column in writable) else ""
        body = (f"INSERT INTO {qualified} ({insert_cols}){override} "
                f"SELECT {select_cols} FROM pg_catalog.jsonb_populate_record(NULL::{qualified}, "
                f"{_literal(_json(row))}::jsonb) AS source_row;")
    elif op == "UPDATE":
        update_cols = [column for column in writable if column not in pk_columns]
        if not update_cols:
            raise ApplyError("UPDATE_HAS_NO_WRITABLE_NON_KEY_COLUMNS")
        assignments = ", ".join(f"{_ident(column, 'update')}=source_row.{_ident(column, 'update')}"
                                for column in update_cols)
        body = (f"UPDATE {qualified} AS target SET {assignments} "
                f"FROM pg_catalog.jsonb_populate_record(NULL::{qualified}, {_literal(_json(row))}::jsonb) AS source_row "
                f"WHERE {where};")
    else:
        body = f"DELETE FROM {qualified} AS target WHERE {where};"
    return precheck, body, after


def build_transaction(plan: dict[str, Any], bundle: dict[str, Any], *, digest: str,
                       catalog: dict[str, list[dict[str, str]]]) -> str:
    operations = bundle["operations"]
    touched = sorted({op["table"] for op in operations} |
                     {row["table"] for row in bundle["preserved_rows"]})
    lock_sql = "\n".join(f"LOCK TABLE {_qualified(name)[2]} IN SHARE ROW EXCLUSIVE MODE;" for name in touched)
    snippets: list[tuple[str, str, str, dict[str, Any]]] = []
    for operation in operations:
        snippets.append((*_operation_sql(operation, catalog[operation["table"]], digest), operation))
    preserved_snippets = []
    for row in bundle["preserved_rows"]:
        _, _, qualified = _qualified(row["table"])
        preserved_snippets.append((row, _row_hash_sql(qualified, row["pk_columns"], row["pk_values"], digest)))

    lines = [
        "BEGIN;",
        "SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;",
        "SELECT pg_catalog.pg_advisory_xact_lock_shared(621905501731::bigint);",
        "DO $rc19_freeze$ DECLARE freeze_enabled boolean; BEGIN "
        "SELECT enabled INTO freeze_enabled FROM private.rc19_cutover_write_freeze_state WHERE singleton FOR SHARE; "
        "IF freeze_enabled IS DISTINCT FROM true THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='RC19_FREEZE_NOT_ACTIVE'; END IF; "
        "IF NOT EXISTS (SELECT 1 FROM rc19_sg06_restore.restore_state WHERE source_ref='egdjnpmoasarrttvhgds' AND target_ref='eabriaizfbxilgtmtrca') THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='RC19_TARGET_MARKER_CHANGED'; END IF; "
        "IF pg_catalog.to_regclass('cron.job') IS NOT NULL AND EXISTS (SELECT 1 FROM cron.job WHERE active) THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='RC19_TARGET_CRON_ACTIVE'; END IF; "
        "IF pg_catalog.to_regclass('cron.job_run_details') IS NOT NULL AND EXISTS (SELECT 1 FROM cron.job_run_details WHERE status='running') THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='RC19_TARGET_CRON_RUNNING'; END IF; END $rc19_freeze$;",
        lock_sql,
        "DO $rc19_apply$ DECLARE current_hash text; current_pk_hash text; before_count integer:=0; after_count integer:=0; apply_mode boolean; affected integer; BEGIN",
    ]
    for precheck, _, _, operation in snippets:
        lines.append(f"  current_hash:=NULL; current_pk_hash:=NULL; {_select_into(precheck)};")
        expected_pk = _literal(operation["pk_sha256"])
        is_before = ("current_hash IS NULL AND current_pk_hash IS NULL" if operation["operation"] == "INSERT"
                     else f"current_hash={_literal(operation['before_row_sha256'])} AND current_pk_hash={expected_pk}")
        is_after = ("current_hash IS NULL AND current_pk_hash IS NULL" if operation["operation"] == "DELETE"
                    else f"current_hash={_literal(operation['after_row_sha256'])} AND current_pk_hash={expected_pk}")
        lines.append(f"  IF {is_before} THEN before_count:=before_count+1; ELSIF {is_after} THEN after_count:=after_count+1; ELSE RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='RC19_DELTA_ROW_PRECONDITION_FAILED'; END IF;")
    operation_count = len(snippets)
    lines.append(f"  IF before_count={operation_count} THEN apply_mode:=true; ELSIF after_count={operation_count} THEN apply_mode:=false; ELSE RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='RC19_DELTA_PARTIAL_STATE_REFUSED'; END IF;")
    for row, query in preserved_snippets:
        lines.append(f"  current_hash:=NULL; current_pk_hash:=NULL; {_select_into(query)};")
        lines.append(f"  IF current_hash IS DISTINCT FROM {_literal(row['row_sha256'])} OR current_pk_hash IS DISTINCT FROM {_literal(row['pk_sha256'])} THEN RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='RC19_PRESERVED_ROW_FINGERPRINT_MISMATCH'; END IF;")
    lines.append("  IF apply_mode THEN")
    for _, body, postcheck, operation in snippets:
        lines.append(f"    {body}")
        lines.append("    GET DIAGNOSTICS affected=ROW_COUNT; IF affected<>1 THEN RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='RC19_DELTA_ROW_COUNT_MISMATCH'; END IF;")
        if operation["operation"] == "DELETE":
            lines.append(f"    current_hash:=NULL; current_pk_hash:=NULL; {_select_into(postcheck)};")
            lines.append("    IF current_hash IS NOT NULL THEN RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='RC19_DELTA_DELETE_VERIFY_FAILED'; END IF;")
        else:
            lines.append(f"    current_hash:=NULL; current_pk_hash:=NULL; {_select_into(postcheck)};")
            lines.append(f"    IF current_hash IS DISTINCT FROM {_literal(operation['after_row_sha256'])} OR current_pk_hash IS DISTINCT FROM {_literal(operation['pk_sha256'])} THEN RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='RC19_DELTA_AFTER_IMAGE_VERIFY_FAILED'; END IF;")
    lines.append("  END IF;")
    for row, query in preserved_snippets:
        lines.append(f"  current_hash:=NULL; current_pk_hash:=NULL; {_select_into(query)};")
        lines.append(f"  IF current_hash IS DISTINCT FROM {_literal(row['row_sha256'])} OR current_pk_hash IS DISTINCT FROM {_literal(row['pk_sha256'])} THEN RAISE EXCEPTION USING ERRCODE='40001', MESSAGE='RC19_PRESERVED_ROW_CHANGED'; END IF;")
    lines.extend(["END $rc19_apply$;", "COMMIT;"])
    return "\n".join(lines) + "\n"


def apply_bundle(plan: dict[str, Any], bundle: dict[str, Any], *, env: dict[str, str],
                 psql: str = "psql", local_test: bool = False,
                 cutover_go_ref: str | None = None) -> dict[str, Any]:
    if not local_test and (not isinstance(cutover_go_ref, str) or not cutover_go_ref.strip()):
        raise ApplyError("OWNER_CUTOVER_GO_REQUIRED")
    digest = _target_preflight(env, psql, local_test=local_test)
    catalog: dict[str, list[dict[str, str]]] = {}
    for table in sorted({op["table"] for op in bundle["operations"]} |
                        {row["table"] for row in bundle["preserved_rows"]}):
        catalog[table] = _catalog_columns(env, psql, table)
    sql = build_transaction(plan, bundle, digest=digest, catalog=catalog)
    result = subprocess.run([psql, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-f", "-"],
                            env=env, input=sql, text=True, capture_output=True, check=False)
    if result.returncode != 0:
        raise ApplyError("DELTA_TRANSACTION_FAILED" + _sqlstate_suffix(result.stderr))
    for sequence in bundle["sequences"]:
        _, _, qualified_sequence = _qualified(sequence["name"])
        _, _, owned_table = _qualified(sequence["owned_table"])
        owned_column = _ident(sequence["owned_column"], "sequence.owned_column")
        owned_table_text = sequence["owned_table"].replace('"', '')
        verify_ownership = (
            f"SELECT pg_catalog.pg_get_serial_sequence({_literal(owned_table_text)}, {_literal(sequence['owned_column'])}) "
            f"::regclass = {_literal(sequence['name'])}::regclass"
        )
        ownership_result = subprocess.run(
            [psql, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-c", verify_ownership],
            env=env, text=True, capture_output=True, check=False,
        )
        if ownership_result.returncode != 0 or ownership_result.stdout.strip() != "t":
            raise ApplyError("DATA_COMMITTED_SEQUENCE_OWNER_MISMATCH" + _sqlstate_suffix(ownership_result.stderr))
        sequence_sql = (
            f"SELECT pg_catalog.setval({_literal(sequence['name'])}::regclass, "
            f"GREATEST((SELECT last_value FROM {qualified_sequence}), {sequence['set_value']}, "
            f"COALESCE((SELECT max({owned_column})::bigint FROM {owned_table}), 0)), true)"
        )
        sequence_result = subprocess.run(
            [psql, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-c", sequence_sql],
            env=env, text=True, capture_output=True, check=False,
        )
        if sequence_result.returncode != 0:
            raise ApplyError("DATA_COMMITTED_SEQUENCE_ADJUSTMENT_FAILED" + _sqlstate_suffix(sequence_result.stderr))
    return {"status": "DATA_TRANSACTION_COMMITTED", "operation_count": len(bundle["operations"]),
            "sequences_adjusted": len(bundle["sequences"]), "plan_sha256": bundle["plan_sha256"]}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Apply one reviewed SG06 delta; sensitive bundle is stdin-only.")
    parser.add_argument("--plan", required=True, type=Path, help="Sanitized fingerprint-only planner JSON.")
    parser.add_argument("--approved-plan-sha256", required=True)
    parser.add_argument("--approved-bundle-sha256", required=True)
    parser.add_argument("--execute", action="store_true", help="Required to run target DML.")
    parser.add_argument("--owner-go-ref", help="Required cutover GO receipt reference for target execution.")
    parser.add_argument("--local-pg17-test", action="store_true", help="Explicit isolated test-only connection mode.")
    args = parser.parse_args(argv)
    try:
        plan_raw = args.plan.read_bytes()
        plan = json.loads(plan_raw)
        bundle_raw = sys.stdin.buffer.read()
        bundle = json.loads(bundle_raw)
        plan_digest = plan_sha256(plan_raw)
        bundle_digest = hashlib.sha256(bundle_raw).hexdigest()
        validate_bundle(plan, bundle, plan_digest=plan_digest,
                        approved_plan_digest=args.approved_plan_sha256,
                        bundle_digest=bundle_digest, approved_bundle_digest=args.approved_bundle_sha256)
        if not args.execute:
            print(json.dumps({"status": "PACKAGE_VALIDATED_NO_DATABASE_ACCESS",
                              "plan_sha256": plan_digest,
                              "operation_count": len(bundle["operations"])}, separators=(",", ":")))
            return 0
        if not args.local_pg17_test and (not args.owner_go_ref or not args.owner_go_ref.strip()):
            raise ApplyError("OWNER_CUTOVER_GO_REQUIRED")
        result = apply_bundle(plan, bundle, env=dict(os.environ), local_test=args.local_pg17_test,
                              cutover_go_ref=args.owner_go_ref)
        print(json.dumps(result, separators=(",", ":")))
        return 0
    except (OSError, json.JSONDecodeError, ApplyError) as exc:
        message = str(exc)
        if isinstance(exc, json.JSONDecodeError):
            message = "INPUT_JSON_INVALID"
        print(json.dumps({"status": "BLOCKED", "error": message}, separators=(",", ":")), file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
