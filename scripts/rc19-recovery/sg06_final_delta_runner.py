#!/usr/bin/env python3
"""Task-scoped, read-only RC19 SG06 final-delta planner.

Inputs are sanitized manifests containing SHA-256 fingerprints only; no row values,
credentials, tokens, Storage paths, or archive data are accepted. This module does
not execute SQL or apply Storage/Auth changes.
"""
from __future__ import annotations

import argparse
import hashlib
import heapq
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SOURCE_REF = "egdjnpmoasarrttvhgds"
TARGET_REF = "eabriaizfbxilgtmtrca"
ARTIFACT_VERSION = "rc19-sg06-final-delta-manifest/v2"
PLAN_VERSION = "rc19-sg06-final-delta-plan/v2"
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_LSN = re.compile(r"^[0-9A-F]+/[0-9A-F]+$")
_APPEND_ONLY = frozenset({"public.audit_logs"})
_TARGET_OVERLAY_COLUMNS = {
    "public.business_users": "avatar_url",
    "public.dashboard_updates": "screenshot_url",
}


class DeltaPlanError(ValueError):
    """A fail-closed manifest or dependency contract error."""


def _sha(value: Any, field: str) -> str:
    if not isinstance(value, str) or not _SHA256.fullmatch(value):
        raise DeltaPlanError(f"INVALID_SHA256:{field}")
    return value


def _count(value: Any, field: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise DeltaPlanError(f"INVALID_NONNEGATIVE_INTEGER:{field}")
    return value


def _integer(value: Any, field: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise DeltaPlanError(f"INVALID_INTEGER:{field}")
    return value


def _canonical_sha(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"),
                                  ensure_ascii=False, allow_nan=False).encode("utf-8")).hexdigest()


def _utc(value: Any, field: str) -> datetime:
    if not isinstance(value, str):
        raise DeltaPlanError(f"CAPTURE_TIME_INVALID:{field}")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise DeltaPlanError(f"CAPTURE_TIME_INVALID:{field}") from exc
    if parsed.tzinfo is None or parsed.utcoffset() != timezone.utc.utcoffset(parsed):
        raise DeltaPlanError(f"CAPTURE_TIME_MUST_BE_UTC:{field}")
    return parsed.astimezone(timezone.utc)


def _manifest_digest(value: dict[str, Any]) -> str:
    return _canonical_sha({key: item for key, item in value.items() if key != "manifest_sha256"})


def _validate_inventory(value: dict[str, Any], tables: dict[str, Any], *, fixture: bool,
                        final_release: bool) -> None:
    inventory = value.get("inventory")
    if not isinstance(inventory, dict):
        raise DeltaPlanError("TABLE_INVENTORY_RECEIPT_REQUIRED")
    names = sorted(tables)
    if inventory.get("table_names") != names or inventory.get("included_table_count") != len(names):
        raise DeltaPlanError("TABLE_INVENTORY_DOES_NOT_MATCH_MANIFEST")
    if inventory.get("table_names_sha256") != _canonical_sha(names):
        raise DeltaPlanError("TABLE_INVENTORY_HASH_MISMATCH")
    pk_contracts = {name: tables[name]["pk_columns"] for name in names}
    if inventory.get("pk_contracts_sha256") != _canonical_sha(pk_contracts):
        raise DeltaPlanError("PRIMARY_KEY_INVENTORY_HASH_MISMATCH")
    if inventory.get("snapshot_receipt_sha256") != value.get("snapshot_manifest_sha256"):
        raise DeltaPlanError("SNAPSHOT_INVENTORY_RECEIPT_MISMATCH")
    if inventory.get("catalog_sha256") != value.get("schema_sha256"):
        raise DeltaPlanError("CATALOG_INVENTORY_HASH_MISMATCH")
    exclusions = inventory.get("managed_schema_exclusions")
    expected_exclusions = {
        "auth": "provider_managed_schema_and_auth_contract_separate",
        "storage": "provider_managed_schema_and_storage_api_contract_separate",
    }
    if exclusions != expected_exclusions:
        raise DeltaPlanError("MANAGED_SCHEMA_EXCLUSIONS_INVALID")
    if not fixture and inventory.get("accepted_snapshot_table_count") != 97:
        raise DeltaPlanError("ACCEPTED_SNAPSHOT_TABLE_COUNT_MISMATCH")
    if fixture and inventory.get("accepted_snapshot_table_count") != len(names):
        raise DeltaPlanError("LOCAL_FIXTURE_TABLE_COUNT_MISMATCH")
    if final_release and len(names) != 97:
        raise DeltaPlanError("FINAL_TABLE_INVENTORY_INCOMPLETE")


def _validate_freeze(value: dict[str, Any], label: str) -> dict[str, Any]:
    freeze = value.get("freeze")
    if not isinstance(freeze, dict) or freeze.get("enabled") is not True:
        raise DeltaPlanError(f"{label}_FREEZE_PROOF_MISSING")
    epoch = freeze.get("epoch_id")
    if not isinstance(epoch, str) or not re.fullmatch(
        r"[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", epoch
    ):
        raise DeltaPlanError(f"{label}_FREEZE_EPOCH_INVALID")
    _count(freeze.get("event_id"), f"{label}.freeze.event_id")
    changed_at = _utc(freeze.get("changed_at_utc"), f"{label}.freeze.changed_at_utc")
    captured_at = _utc(value.get("captured_at_utc"), f"{label}.captured_at_utc")
    if captured_at < changed_at or (captured_at - changed_at).total_seconds() > 300:
        raise DeltaPlanError(f"{label}_CAPTURE_OUTSIDE_FREEZE_WINDOW")
    watermark = freeze.get("watermark")
    if not isinstance(watermark, str) or not _LSN.fullmatch(watermark):
        raise DeltaPlanError(f"{label}_FREEZE_WATERMARK_INVALID")
    if value.get("snapshot_watermark") != watermark:
        raise DeltaPlanError(f"{label}_SNAPSHOT_WATERMARK_MISMATCH")
    controls = freeze.get("external_writer_controls")
    expected_controls = {
        "application_routes", "browser_and_server_supabase_clients", "data_api_and_rpc",
        "auth_api", "storage_api", "integrations_and_queues", "source_and_target_cron",
        "direct_database_roles", "sequence_calls", "ddl_and_event_triggers",
    }
    if not isinstance(controls, dict) or set(controls) != expected_controls or any(
        controls.get(name) is not True for name in expected_controls
    ):
        raise DeltaPlanError(f"{label}_EXTERNAL_WRITER_CONTROLS_INCOMPLETE")
    _sha(freeze.get("evidence_sha256"), f"{label}.freeze.evidence_sha256")
    if value.get("manifest_sha256") != _manifest_digest(value):
        raise DeltaPlanError(f"{label}_MANIFEST_DIGEST_MISMATCH")
    return freeze


def _validate_manifest(value: dict[str, Any], expected_ref: str) -> None:
    if value.get("artifact_version") != ARTIFACT_VERSION:
        raise DeltaPlanError("MANIFEST_VERSION_MISMATCH")
    if value.get("project_ref") != expected_ref:
        raise DeltaPlanError("PROJECT_IDENTITY_MISMATCH")
    _sha(value.get("snapshot_manifest_sha256"), "snapshot_manifest_sha256")
    _sha(value.get("schema_sha256"), "schema_sha256")
    capture_mode = value.get("capture_mode")
    if capture_mode not in {"local_fixture", "pre_freeze_diagnostic", "final_frozen"}:
        raise DeltaPlanError("CAPTURE_MODE_INVALID")
    captured_at = _utc(value.get("captured_at_utc"), f"{expected_ref}.captured_at_utc")

    tables = value.get("tables")
    if not isinstance(tables, dict) or not tables:
        raise DeltaPlanError("TABLE_MANIFEST_MISSING")
    for table, contract in tables.items():
        if (not isinstance(table, str) or not re.fullmatch(r"(?:public|private)\.[a-z_][a-z0-9_]*", table)):
            raise DeltaPlanError("TABLE_NAME_INVALID")
        if not isinstance(contract, dict):
            raise DeltaPlanError(f"TABLE_CONTRACT_INVALID:{table}")
        cols = contract.get("pk_columns")
        if not isinstance(cols, list) or not cols or any(not isinstance(c, str) or not c for c in cols):
            raise DeltaPlanError(f"PRIMARY_KEY_REQUIRED:{table}")
        rows = contract.get("rows")
        if not isinstance(rows, list):
            raise DeltaPlanError(f"ROW_HASH_MANIFEST_MISSING:{table}")
        seen: set[str] = set()
        for row in rows:
            if (not isinstance(row, dict) or not {"pk_sha256", "row_sha256"}.issubset(row)
                    or not set(row).issubset({"pk_sha256", "row_sha256", "column_excluded_sha256", "url_value_sha256"})):
                raise DeltaPlanError(f"RAW_OR_UNKNOWN_ROW_FIELD:{table}")
            key = _sha(row.get("pk_sha256"), f"{table}.pk_sha256")
            _sha(row.get("row_sha256"), f"{table}.row_sha256")
            if "column_excluded_sha256" in row:
                _sha(row.get("column_excluded_sha256"), f"{table}.column_excluded_sha256")
                _sha(row.get("url_value_sha256"), f"{table}.url_value_sha256")
            if key in seen:
                raise DeltaPlanError(f"DUPLICATE_PRIMARY_KEY_FINGERPRINT:{table}")
            seen.add(key)

    fixture = capture_mode == "local_fixture"
    _validate_inventory(value, tables, fixture=fixture, final_release=capture_mode == "final_frozen")
    if capture_mode == "final_frozen":
        freeze = _validate_freeze(value, expected_ref)
        if value.get("snapshot_watermark") != freeze["watermark"]:
            raise DeltaPlanError("SNAPSHOT_WATERMARK_MISMATCH")
    elif capture_mode == "pre_freeze_diagnostic":
        if value.get("manifest_sha256") != _manifest_digest(value):
            raise DeltaPlanError("MANIFEST_DIGEST_MISMATCH")
        if captured_at.tzinfo is None:
            raise DeltaPlanError("CAPTURE_TIME_INVALID")

    overlays = value.get("target_preserved_rows", [])
    if not isinstance(overlays, list):
        raise DeltaPlanError("TARGET_PRESERVATION_MANIFEST_INVALID")
    overlay_tables: set[str] = set()
    for overlay in overlays:
        if not isinstance(overlay, dict):
            raise DeltaPlanError("TARGET_PRESERVATION_MANIFEST_INVALID")
        table = overlay.get("table")
        if table not in _TARGET_OVERLAY_COLUMNS or table not in tables:
            raise DeltaPlanError("TARGET_PRESERVATION_TABLE_NOT_ALLOWED")
        if table in overlay_tables:
            raise DeltaPlanError("DUPLICATE_TARGET_PRESERVATION_ROW")
        overlay_tables.add(table)
        if overlay.get("column") != _TARGET_OVERLAY_COLUMNS[table]:
            raise DeltaPlanError("TARGET_PRESERVATION_COLUMN_NOT_ALLOWED")
        if overlay.get("reason") != "approved_singapore_storage_url_rebind":
            raise DeltaPlanError("TARGET_PRESERVATION_REASON_NOT_ALLOWED")
        _sha(overlay.get("pk_sha256"), "target_preserved_rows.pk_sha256")
        _sha(overlay.get("source_row_sha256"), "target_preserved_rows.source_row_sha256")
        _sha(overlay.get("target_row_sha256"), "target_preserved_rows.target_row_sha256")
        _sha(overlay.get("source_url_sha256"), "target_preserved_rows.source_url_sha256")
        _sha(overlay.get("target_url_sha256"), "target_preserved_rows.target_url_sha256")
        _sha(overlay.get("non_url_columns_sha256"), "target_preserved_rows.non_url_columns_sha256")
        if (overlay.get("source_project_ref") != SOURCE_REF
                or overlay.get("target_project_ref") != TARGET_REF
                or overlay.get("transform") != "supabase_storage_project_ref_rebind"):
            raise DeltaPlanError("TARGET_PRESERVATION_TRANSFORM_INVALID")
        if overlay["source_row_sha256"] == overlay["target_row_sha256"]:
            raise DeltaPlanError("TARGET_PRESERVATION_MUST_IDENTIFY_A_DIFFERENCE")
    required_overlay_tables = set(_TARGET_OVERLAY_COLUMNS) & set(tables)
    if overlay_tables != required_overlay_tables:
        raise DeltaPlanError("TARGET_REGION_URL_PRESERVATION_RECEIPT_REQUIRED")

    exceptions = value.get("target_only_exceptions", [])
    if not isinstance(exceptions, list):
        raise DeltaPlanError("TARGET_ONLY_EXCEPTION_MANIFEST_INVALID")
    seen_exceptions: set[tuple[str, str]] = set()
    for exception in exceptions:
        if not isinstance(exception, dict) or exception.get("table") != "public.audit_logs":
            raise DeltaPlanError("TARGET_ONLY_EXCEPTION_NOT_ALLOWED")
        if exception.get("reason") != "approved_singapore_append_only_audit_preservation":
            raise DeltaPlanError("TARGET_ONLY_EXCEPTION_REASON_INVALID")
        key = _sha(exception.get("pk_sha256"), "target_only_exception.pk_sha256")
        row_sha = _sha(exception.get("target_row_sha256"), "target_only_exception.target_row_sha256")
        identity = (exception["table"], key)
        if identity in seen_exceptions:
            raise DeltaPlanError("DUPLICATE_TARGET_ONLY_EXCEPTION")
        seen_exceptions.add(identity)

    foreign_keys = value.get("foreign_keys", [])
    if not isinstance(foreign_keys, list):
        raise DeltaPlanError("FOREIGN_KEY_METADATA_INVALID")
    for fk in foreign_keys:
        if not isinstance(fk, dict) or not all(
            isinstance(fk.get(k), str) and fk[k] for k in ("name", "child", "parent")
        ):
            raise DeltaPlanError("FOREIGN_KEY_METADATA_INVALID")
        if not isinstance(fk.get("deferrable"), bool):
            raise DeltaPlanError("FOREIGN_KEY_DEFERRABILITY_MISSING")
        _sha(fk.get("definition_sha256"), "foreign_key.definition_sha256")
        for field in ("initially_deferred",):
            if field in fk and not isinstance(fk[field], bool):
                raise DeltaPlanError(f"FOREIGN_KEY_METADATA_INVALID:{field}")

    triggers = value.get("triggers", [])
    if not isinstance(triggers, list):
        raise DeltaPlanError("TRIGGER_METADATA_INVALID")
    for trigger in triggers:
        if not isinstance(trigger, dict) or not all(
            isinstance(trigger.get(k), str) and trigger[k] for k in ("table", "name")
        ):
            raise DeltaPlanError("TRIGGER_METADATA_INVALID")
        if trigger.get("enabled") not in {"O", "A", "R", "D"}:
            raise DeltaPlanError("TRIGGER_ENABLED_STATE_INVALID")
        _sha(trigger.get("definition_sha256"), "trigger.definition_sha256")
        _sha(trigger.get("function_definition_sha256"), "trigger.function_definition_sha256")
    trigger_effects = value.get("trigger_side_effects", {})
    if not isinstance(trigger_effects, dict):
        raise DeltaPlanError("TRIGGER_SIDE_EFFECT_RECEIPT_INVALID")
    for table_name, receipt in trigger_effects.items():
        if not isinstance(table_name, str) or not isinstance(receipt, dict):
            raise DeltaPlanError("TRIGGER_SIDE_EFFECT_RECEIPT_INVALID")
        for field in ("definition_bundle_sha256", "expected_side_effects_sha256", "observed_side_effects_sha256"):
            _sha(receipt.get(field), f"trigger_side_effects.{field}")
        if receipt.get("verified") is not True:
            raise DeltaPlanError("TRIGGER_SIDE_EFFECT_RECEIPT_UNVERIFIED")

    auth = value.get("auth")
    if not isinstance(auth, dict) or not isinstance(auth.get("core"), dict) or not isinstance(auth.get("runtime"), dict):
        raise DeltaPlanError("AUTH_MANIFEST_INVALID")
    for field in ("user_count", "identity_count"):
        _count(auth["core"].get(field), f"auth.core.{field}")
    for field in ("users_sha256", "identities_sha256"):
        _sha(auth["core"].get(field), f"auth.core.{field}")
    if auth["core"].get("identity_contract") != "rc19-auth-core-identity/v1":
        raise DeltaPlanError("AUTH_IDENTITY_CONTRACT_MISSING")
    for field in ("sessions", "refresh_tokens", "mfa_claims"):
        _count(auth["runtime"].get(field), f"auth.runtime.{field}")
    if auth["runtime"].get("session_policy") != "fresh_login_required_no_session_copy":
        raise DeltaPlanError("AUTH_SESSION_POLICY_MISSING")
    login = auth["runtime"].get("acceptance")
    if login is not None:
        if not isinstance(login, dict):
            raise DeltaPlanError("AUTH_LOGIN_ACCEPTANCE_INVALID")
        for field in ("fresh_login_test_sha256", "old_source_session_fingerprint_sha256"):
            _sha(login.get(field), f"auth.runtime.acceptance.{field}")
        for field in ("target_password_login_pass", "old_source_session_denied"):
            if not isinstance(login.get(field), bool):
                raise DeltaPlanError(f"AUTH_LOGIN_ACCEPTANCE_INVALID:{field}")

    storage = value.get("storage")
    if not isinstance(storage, dict):
        raise DeltaPlanError("STORAGE_MANIFEST_INVALID")
    _sha(storage.get("bucket_settings_sha256"), "storage.bucket_settings_sha256")
    _sha(storage.get("policies_sha256"), "storage.policies_sha256")
    exception = storage.get("owner_exception_key_sha256")
    if exception is not None:
        _sha(exception, "storage.owner_exception_key_sha256")
        source_owner_fingerprint = storage.get("owner_exception_source_fingerprint_sha256")
        if source_owner_fingerprint is None:
            raise DeltaPlanError("STORAGE_OWNER_EXCEPTION_SCOPE_MISMATCH")
        _sha(source_owner_fingerprint, "storage.owner_exception_source_fingerprint_sha256")
    elif storage.get("owner_exception_source_fingerprint_sha256") is not None:
        raise DeltaPlanError("STORAGE_OWNER_EXCEPTION_SCOPE_MISMATCH")
    objects = storage.get("objects")
    if not isinstance(objects, list):
        raise DeltaPlanError("STORAGE_OBJECT_MANIFEST_INVALID")
    object_keys: set[str] = set()
    for row in objects:
        if not isinstance(row, dict):
            raise DeltaPlanError("STORAGE_OBJECT_MANIFEST_INVALID")
        key = _sha(row.get("key_sha256"), "storage.object.key_sha256")
        _sha(row.get("sha256"), "storage.object.sha256")
        _count(row.get("size_bytes"), "storage.object.size_bytes")
        if row.get("owner_state") not in {"AUTH_USER", "NULL", "ORPHAN"}:
            raise DeltaPlanError("STORAGE_OWNER_STATE_MISSING")
        if row.get("owner_state") == "NULL":
            if row.get("owner_fingerprint_sha256") is not None:
                raise DeltaPlanError("STORAGE_NULL_OWNER_FINGERPRINT_INVALID")
        else:
            _sha(row.get("owner_fingerprint_sha256"), "storage.object.owner_fingerprint_sha256")
        for field in ("acl_sha256", "metadata_sha256", "content_type_sha256"):
            _sha(row.get(field), f"storage.object.{field}")
        if key in object_keys:
            raise DeltaPlanError("DUPLICATE_STORAGE_KEY")
        object_keys.add(key)

    cron = value.get("cron")
    if not isinstance(cron, dict) or not isinstance(cron.get("jobs"), list):
        raise DeltaPlanError("CRON_MANIFEST_INVALID")
    job_names: set[str] = set()
    for job in cron["jobs"]:
        if not isinstance(job, dict) or not isinstance(job.get("name"), str) or not job["name"]:
            raise DeltaPlanError("CRON_JOB_METADATA_INVALID")
        if job["name"] in job_names:
            raise DeltaPlanError("DUPLICATE_CRON_JOB")
        job_names.add(job["name"])
        if not isinstance(job.get("schedule"), str) or not job["schedule"]:
            raise DeltaPlanError("CRON_SCHEDULE_MISSING")
        if not isinstance(job.get("active"), bool):
            raise DeltaPlanError("CRON_ACTIVE_STATE_MISSING")
        _sha(job.get("command_sha256"), "cron.command_sha256")
        _sha(job.get("definition_sha256"), "cron.definition_sha256")
    _count(cron.get("running_jobs"), "cron.running_jobs")
    if cron.get("drain_evidence_sha256") is not None:
        _sha(cron.get("drain_evidence_sha256"), "cron.drain_evidence_sha256")

    sequences = value.get("sequences", [])
    if not isinstance(sequences, list):
        raise DeltaPlanError("SEQUENCE_MANIFEST_INVALID")
    sequence_names: set[str] = set()
    for sequence in sequences:
        if not isinstance(sequence, dict) or not isinstance(sequence.get("name"), str) or not sequence["name"]:
            raise DeltaPlanError("SEQUENCE_MANIFEST_INVALID")
        if sequence["name"] in sequence_names:
            raise DeltaPlanError("DUPLICATE_SEQUENCE")
        sequence_names.add(sequence["name"])
        for field in ("last_value", "min_value", "max_value"):
            _integer(sequence.get(field), f"sequence.{sequence['name']}.{field}")
        table_max = sequence.get("table_max_value")
        if table_max is not None:
            _integer(table_max, f"sequence.{sequence['name']}.table_max_value")
        increment = sequence.get("increment_by")
        if isinstance(increment, bool) or not isinstance(increment, int) or increment <= 0:
            raise DeltaPlanError(f"SEQUENCE_INCREMENT_INVALID:{sequence['name']}")
        if not isinstance(sequence.get("cycle"), bool):
            raise DeltaPlanError(f"SEQUENCE_CYCLE_INVALID:{sequence['name']}")
        if sequence["cycle"]:
            raise DeltaPlanError(f"CYCLING_SEQUENCE_NOT_SUPPORTED:{sequence['name']}")
        if not isinstance(sequence.get("is_called"), bool):
            raise DeltaPlanError(f"SEQUENCE_IS_CALLED_MISSING:{sequence['name']}")
        if sequence.get("data_type") not in {"smallint", "integer", "bigint"}:
            raise DeltaPlanError(f"SEQUENCE_TYPE_UNSUPPORTED:{sequence['name']}")
        if not isinstance(sequence.get("owned_table"), str) or not isinstance(sequence.get("owned_column"), str):
            raise DeltaPlanError(f"SEQUENCE_OWNER_MAPPING_REQUIRED:{sequence['name']}")
        if sequence["min_value"] > sequence["max_value"] or not (
            sequence["min_value"] <= sequence["last_value"] <= sequence["max_value"]
        ):
            raise DeltaPlanError(f"SEQUENCE_BOUNDS_INVALID:{sequence['name']}")


def _row_map(contract: dict[str, Any]) -> dict[str, str]:
    return {row["pk_sha256"]: row["row_sha256"] for row in contract["rows"]}


def _fk_key(fk: dict[str, Any]) -> tuple:
    return (fk["name"], fk["child"], fk["parent"], fk["deferrable"],
            bool(fk.get("initially_deferred", False)), fk.get("on_delete", ""),
            fk["definition_sha256"])


def _trigger_key(trigger: dict[str, Any]) -> tuple:
    return (trigger["table"], trigger["name"], trigger["enabled"],
            trigger.get("function", ""), bool(trigger.get("constraint_trigger", False)),
            trigger["definition_sha256"], trigger["function_definition_sha256"])


def _dependency_order(changed: set[str], foreign_keys: list[dict[str, Any]]) -> tuple[list[str], list[str]]:
    """Return parent-first order; report deferrable cycles for transaction setup."""
    outgoing: dict[str, set[str]] = {table: set() for table in changed}
    edges: list[dict[str, Any]] = []
    for fk in foreign_keys:
        parent, child = fk["parent"], fk["child"]
        if parent in changed and child in changed:
            outgoing[parent].add(child)
            edges.append(fk)

    def reaches(start: str, goal: str) -> bool:
        pending, visited = [start], set()
        while pending:
            node = pending.pop()
            if node == goal:
                return True
            if node in visited:
                continue
            visited.add(node)
            pending.extend(outgoing[node] - visited)
        return False

    cycle_edges = [fk for fk in edges if reaches(fk["child"], fk["parent"])]
    if any(not fk["deferrable"] for fk in cycle_edges):
        raise DeltaPlanError("NON_DEFERRABLE_FOREIGN_KEY_CYCLE")
    deferred = sorted({fk["name"] for fk in cycle_edges})
    cycle_edge_ids = {id(fk) for fk in cycle_edges}

    dag_outgoing: dict[str, set[str]] = {table: set() for table in changed}
    indegree = {table: 0 for table in changed}
    for fk in edges:
        if id(fk) in cycle_edge_ids:
            continue
        parent, child = fk["parent"], fk["child"]
        if child not in dag_outgoing[parent]:
            dag_outgoing[parent].add(child)
            indegree[child] += 1

    queue = [table for table, degree in indegree.items() if degree == 0]
    heapq.heapify(queue)
    order: list[str] = []
    while queue:
        table = heapq.heappop(queue)
        order.append(table)
        for child in sorted(dag_outgoing[table]):
            indegree[child] -= 1
            if indegree[child] == 0:
                heapq.heappush(queue, child)

    if set(order) != changed:
        raise DeltaPlanError("DEPENDENCY_ORDER_INCOMPLETE")
    return order, deferred


def _sequence_plan(source: dict[str, Any], target: dict[str, Any]) -> list[dict[str, Any]]:
    src = {row["name"]: row for row in source.get("sequences", [])}
    dst = {row["name"]: row for row in target.get("sequences", [])}
    if set(src) != set(dst):
        raise DeltaPlanError("SEQUENCE_CATALOG_MISMATCH")
    plan = []
    for name in sorted(src):
        s, t = src[name], dst[name]
        definition_fields = ("increment_by", "cycle", "min_value", "max_value", "data_type",
                             "owned_table", "owned_column")
        if any(s.get(field) != t.get(field) for field in definition_fields):
            raise DeltaPlanError(f"SEQUENCE_DEFINITION_MISMATCH:{name}")
        increment = int(s["increment_by"])
        source_consumed = int(s["last_value"]) if s["is_called"] else int(s["last_value"]) - increment
        target_consumed = int(t["last_value"]) if t["is_called"] else int(t["last_value"]) - increment
        source_floor = max(source_consumed, s.get("table_max_value") if s.get("table_max_value") is not None else source_consumed)
        target_floor = max(target_consumed, t.get("table_max_value") if t.get("table_max_value") is not None else target_consumed)
        high_water = max(source_floor, target_floor)
        if high_water > int(t["max_value"]):
            raise DeltaPlanError(f"SEQUENCE_HIGH_WATER_EXCEEDS_MAX:{name}")
        if high_water > target_consumed:
            plan.append({
                "name": name, "set_value": high_water, "is_called": True,
                "increment_by": increment, "min_value": int(t["min_value"]),
                "max_value": int(t["max_value"]), "data_type": t["data_type"],
                "owned_table": t["owned_table"], "owned_column": t["owned_column"],
                "timing": "AFTER_DATA_COMMIT", "transactional": False,
                "retry": "MONOTONIC_SETVAL_FROM_LIVE_SEQUENCE_AND_TABLE_MAX",
            })
    return plan


def _auth_plan(source: dict[str, Any], target: dict[str, Any]) -> dict[str, Any]:
    s_core, t_core = source.get("core", {}), target.get("core", {})
    core_equal = (
        s_core.get("user_count") == t_core.get("user_count")
        and s_core.get("identity_count") == t_core.get("identity_count")
        and s_core.get("users_sha256") == t_core.get("users_sha256")
        and s_core.get("identities_sha256") == t_core.get("identities_sha256")
    )
    s_runtime, t_runtime = source.get("runtime", {}), target.get("runtime", {})
    fields = ("sessions", "refresh_tokens", "mfa_claims")
    acceptance = t_runtime.get("acceptance")
    fresh_login_accepted = (
        t_runtime.get("session_policy") == "fresh_login_required_no_session_copy"
        and isinstance(acceptance, dict)
        and acceptance.get("target_password_login_pass") is True
        and acceptance.get("old_source_session_denied") is True
    )
    return {
        "core_status": "MATCH" if core_equal else "MISMATCH_REQUIRES_AUTH_SPECIFIC_RECONCILIATION",
        "user_count": s_core.get("user_count"),
        "identity_count": s_core.get("identity_count"),
        "runtime_counts": {field: {"source": s_runtime.get(field), "target": t_runtime.get(field)}
                           for field in fields},
        "runtime_status": "FRESH_LOGIN_ACCEPTED_NO_SESSION_COPY" if fresh_login_accepted
        else "FRESH_LOGIN_AND_OLD_SESSION_NEGATIVE_TEST_REQUIRED",
        "session_policy": "fresh_login_required_no_session_copy",
        "source_sessions_copied": False,
        "refresh_tokens_copied": False,
        "old_source_session_denied": bool(fresh_login_accepted),
        "tokens_or_user_data_included": False,
    }


def _storage_plan(source: dict[str, Any], target: dict[str, Any]) -> dict[str, Any]:
    if source.get("bucket_settings_sha256") != target.get("bucket_settings_sha256"):
        raise DeltaPlanError("STORAGE_BUCKET_SETTINGS_MISMATCH")
    if source.get("policies_sha256") != target.get("policies_sha256"):
        raise DeltaPlanError("STORAGE_POLICY_MISMATCH")
    srows, trows = {}, {}
    for target_map, rows, label in ((srows, source.get("objects", []), "source"),
                                    (trows, target.get("objects", []), "target")):
        for row in rows:
            key = _sha(row.get("key_sha256"), f"storage.{label}.key_sha256")
            _sha(row.get("sha256"), f"storage.{label}.sha256")
            if key in target_map:
                raise DeltaPlanError(f"DUPLICATE_STORAGE_KEY:{label}")
            target_map[key] = row
    operations: list[dict[str, Any]] = []
    exception = source.get("owner_exception_key_sha256")
    if exception != target.get("owner_exception_key_sha256"):
        raise DeltaPlanError("STORAGE_OWNER_EXCEPTION_SCOPE_MISMATCH")
    if source.get("owner_exception_source_fingerprint_sha256") != target.get("owner_exception_source_fingerprint_sha256"):
        raise DeltaPlanError("STORAGE_OWNER_EXCEPTION_FINGERPRINT_MISMATCH")
    target_only = 0
    for key in sorted(set(srows) | set(trows)):
        s, t = srows.get(key), trows.get(key)
        op = None
        if s is None:
            target_only += 1
        elif t is None:
            op = "UPLOAD"
        elif any(s.get(field) != t.get(field) for field in
                 ("sha256", "size_bytes", "acl_sha256", "metadata_sha256", "content_type_sha256")):
            op = "REPLACE"
        if op:
            operations.append({"operation": op, "key_sha256": key,
                               "size_bytes": (s or t).get("size_bytes")})
        if s and t and (s.get("owner_state") != t.get("owner_state")
                        or s.get("owner_fingerprint_sha256") != t.get("owner_fingerprint_sha256")):
            allowed = (key == exception and s.get("owner_state") == "ORPHAN"
                       and t.get("owner_state") == "NULL"
                       and s.get("owner_fingerprint_sha256") == source.get("owner_exception_source_fingerprint_sha256")
                       and t.get("owner_fingerprint_sha256") is None)
            if not allowed:
                raise DeltaPlanError("STORAGE_OWNER_METADATA_MISMATCH")
    if exception:
        _sha(exception, "owner_exception_key_sha256")
        s, t = srows.get(exception), trows.get(exception)
        if (not s or not t or s.get("sha256") != t.get("sha256")
                or s.get("size_bytes") != t.get("size_bytes")
                or s.get("acl_sha256") != t.get("acl_sha256")
                or s.get("metadata_sha256") != t.get("metadata_sha256")
                or s.get("content_type_sha256") != t.get("content_type_sha256")):
            raise DeltaPlanError("STORAGE_OWNER_EXCEPTION_OBJECT_MISMATCH")
        if s.get("owner_state") != "ORPHAN" or t.get("owner_state") != "NULL":
            raise DeltaPlanError("STORAGE_OWNER_EXCEPTION_SCOPE_MISMATCH")
    return {"operation_count": len(operations), "operations": operations,
            "target_only_objects_preserved": target_only,
            "automatic_storage_deletes": False,
            "owner_exception": "VERIFIED_SCOPED" if exception else "NONE",
            "transfer_channel": "SUPABASE_STORAGE_API_ONLY"}


def _cron_plan(source: dict[str, Any], target: dict[str, Any]) -> dict[str, Any]:
    src = sorted(source.get("jobs", []), key=lambda row: row.get("name", ""))
    dst = sorted(target.get("jobs", []), key=lambda row: row.get("name", ""))
    expected = {"rc19-expire-unapproved-swaps", "refresh-automatic-shift-statuses"}
    if {row.get("name") for row in src} != expected:
        raise DeltaPlanError("SOURCE_CRON_DEFINITION_SET_MISMATCH")
    if any(not row.get("command_sha256") or not row.get("definition_sha256")
           or not row.get("schedule") or row.get("username") != "postgres"
           or row.get("database") != "postgres" for row in src):
        raise DeltaPlanError("SOURCE_CRON_PROVENANCE_MISSING")
    target_prestaged = False
    if dst:
        if {row.get("name") for row in dst} != expected:
            raise DeltaPlanError("TARGET_CRON_DEFINITION_SET_MISMATCH")
        source_by_name = {row["name"]: row for row in src}
        for row in dst:
            original = source_by_name[row["name"]]
            if (row.get("active") is not False or row.get("schedule") != original.get("schedule")
                    or row.get("command_sha256") != original.get("command_sha256")
                    or row.get("definition_sha256") != original.get("definition_sha256")
                    or row.get("username") != "postgres" or row.get("database") != "postgres"):
                raise DeltaPlanError("TARGET_CRON_PRESTAGE_DRIFT")
        target_prestaged = True
    source_active = sum(bool(row.get("active")) for row in src)
    source_running = int(source.get("running_jobs", 0))
    target_running = int(target.get("running_jobs", 0))
    drained = (source_active == 0 and source_running == 0 and target_running == 0
               and isinstance(source.get("drain_evidence_sha256"), str)
               and bool(_SHA256.fullmatch(source["drain_evidence_sha256"])))
    return {
        "source_jobs": len(src),
        "source_active_jobs": source_active,
        "source_running_jobs": source_running,
        "target_jobs": len(dst),
        "target_running_jobs": target_running,
        "target_jobs_created": False,
        "target_prestaged_inactive": target_prestaged,
        "source_drain_verified": drained,
        "order": ["freeze_source_writers", "disable_and_drain_seoul_jobs", "verify_final_delta",
                  ("verify_singapore_jobs_prestaged_inactive" if target_prestaged else
                   "create_singapore_jobs_inactive_in_one_transaction"),
                  "switch_application_binding", "activate_singapore_jobs"],
        "status": ("PRESTAGED_INACTIVE" if drained and target_prestaged else
                   "DEFERRED_UNTIL_CUTOVER" if drained else "SOURCE_WRITER_DRAIN_REQUIRED"),
    }


def build_final_delta_plan(source: dict[str, Any], target: dict[str, Any]) -> dict[str, Any]:
    _validate_manifest(source, SOURCE_REF)
    _validate_manifest(target, TARGET_REF)
    if source["snapshot_manifest_sha256"] != target["snapshot_manifest_sha256"]:
        raise DeltaPlanError("SNAPSHOT_IDENTITY_MISMATCH")
    if source["schema_sha256"] != target["schema_sha256"]:
        raise DeltaPlanError("SCHEMA_CONTRACT_MISMATCH")
    if sorted(map(_fk_key, source.get("foreign_keys", []))) != sorted(map(_fk_key, target.get("foreign_keys", []))):
        raise DeltaPlanError("FOREIGN_KEY_CATALOG_MISMATCH")
    if sorted(map(_trigger_key, source.get("triggers", []))) != sorted(map(_trigger_key, target.get("triggers", []))):
        raise DeltaPlanError("TRIGGER_CATALOG_MISMATCH")
    source_overlays = {row["table"]: row for row in source.get("target_preserved_rows", [])}
    target_overlays = {row["table"]: row for row in target.get("target_preserved_rows", [])}
    if source_overlays != target_overlays:
        raise DeltaPlanError("TARGET_PRESERVATION_RECEIPT_MISMATCH")
    source_only_exceptions = {(row["table"], row["pk_sha256"]): row
                              for row in source.get("target_only_exceptions", [])}
    target_only_exceptions = {(row["table"], row["pk_sha256"]): row
                              for row in target.get("target_only_exceptions", [])}
    if set(source_only_exceptions) != set(target_only_exceptions):
        raise DeltaPlanError("TARGET_ONLY_EXCEPTION_RECEIPT_MISMATCH")
    for identity, source_exception in source_only_exceptions.items():
        target_exception = target_only_exceptions[identity]
        if source_exception["reason"] != target_exception["reason"]:
            raise DeltaPlanError("TARGET_ONLY_EXCEPTION_RECEIPT_MISMATCH")
        if source_exception["target_row_sha256"] != target_exception["target_row_sha256"]:
            raise DeltaPlanError("TARGET_ONLY_EXCEPTION_ROW_HASH_MISMATCH")
    if set(source["tables"]) != set(target["tables"]):
        raise DeltaPlanError("TABLE_SET_MISMATCH")
    source_mode, target_mode = source["capture_mode"], target["capture_mode"]
    if source_mode != target_mode:
        raise DeltaPlanError("CAPTURE_MODE_MISMATCH")
    if source_mode == "final_frozen":
        source_freeze = source["freeze"]
        target_freeze = target["freeze"]
        if source_freeze["epoch_id"] != target_freeze["epoch_id"]:
            raise DeltaPlanError("FREEZE_EPOCH_MISMATCH")
        if source["inventory"]["table_names_sha256"] != target["inventory"]["table_names_sha256"]:
            raise DeltaPlanError("ACCEPTED_TABLE_INVENTORY_MISMATCH")
    elif source_mode == "pre_freeze_diagnostic":
        source_freeze = target_freeze = None
    else:
        source_freeze = target_freeze = None

    operations: list[dict[str, Any]] = []
    preserved_target_changes: list[dict[str, str]] = []
    blockers: list[str] = []
    overlays_by_key = {
        (row["table"], row["pk_sha256"]): row for row in source_overlays.values()
    }
    overlay_details: dict[tuple[str, str], tuple[dict[str, Any], dict[str, Any]]] = {}
    for table_name, overlay in source_overlays.items():
        src_row = next((r for r in source["tables"][table_name]["rows"]
                        if r["pk_sha256"] == overlay["pk_sha256"]), None)
        dst_row = next((r for r in target["tables"][table_name]["rows"]
                        if r["pk_sha256"] == overlay["pk_sha256"]), None)
        if src_row is None or dst_row is None:
            raise DeltaPlanError("TARGET_PRESERVATION_ROW_NOT_FOUND")
        if (src_row.get("column_excluded_sha256") != overlay["non_url_columns_sha256"]
                or dst_row.get("column_excluded_sha256") != overlay["non_url_columns_sha256"]):
            raise DeltaPlanError("TARGET_PRESERVATION_NON_URL_COLUMNS_MISMATCH")
        if (src_row.get("url_value_sha256") != overlay["source_url_sha256"]
                or dst_row.get("url_value_sha256") != overlay["target_url_sha256"]):
            raise DeltaPlanError("TARGET_PRESERVATION_URL_TRANSFORM_MISMATCH")
        overlay_details[(table_name, overlay["pk_sha256"])] = (src_row, dst_row)
    applied_overlays: set[tuple[str, str]] = set()
    applied_only_exceptions: set[tuple[str, str]] = set()
    for table in sorted(source["tables"]):
        src, dst = source["tables"][table], target["tables"][table]
        if src["pk_columns"] != dst["pk_columns"]:
            raise DeltaPlanError(f"PRIMARY_KEY_CONTRACT_MISMATCH:{table}")
        srows, trows = _row_map(src), _row_map(dst)
        for key in sorted(set(srows) - set(trows)):
            operations.append({"operation": "INSERT", "table": table, "pk_sha256": key,
                               "pk_columns": src["pk_columns"],
                               "before_row_sha256": None, "after_row_sha256": srows[key]})
        for key in sorted(set(srows) & set(trows)):
            if srows[key] != trows[key]:
                overlay = overlays_by_key.get((table, key))
                if overlay:
                    if (srows[key] != overlay["source_row_sha256"]
                            or trows[key] != overlay["target_row_sha256"]):
                        raise DeltaPlanError("TARGET_PRESERVATION_ROW_HASH_MISMATCH")
                    applied_overlays.add((table, key))
                    preserved_target_changes.append({
                        "table": table, "pk_sha256": key, "column": overlay["column"],
                        "reason": overlay["reason"], "target_row_sha256": overlay["target_row_sha256"],
                        "source_url_sha256": overlay["source_url_sha256"],
                        "target_url_sha256": overlay["target_url_sha256"],
                        "non_url_columns_sha256": overlay["non_url_columns_sha256"],
                    })
                    continue
                if table in _APPEND_ONLY:
                    blockers.append("APPEND_ONLY_AUDIT_UPDATE_PROHIBITED")
                    preserved_target_changes.append({"table": table, "pk_sha256": key,
                        "reason": "append_only_audit_update_not_applied", "target_row_sha256": trows[key]})
                else:
                    operations.append({"operation": "UPDATE", "table": table, "pk_sha256": key,
                                       "pk_columns": src["pk_columns"],
                                       "before_row_sha256": trows[key], "after_row_sha256": srows[key]})
        for key in sorted(set(trows) - set(srows)):
            exception = target_only_exceptions.get((table, key))
            if exception:
                if table != "public.audit_logs" or trows[key] != exception["target_row_sha256"]:
                    raise DeltaPlanError("TARGET_ONLY_EXCEPTION_ROW_HASH_MISMATCH")
                applied_only_exceptions.add((table, key))
                preserved_target_changes.append({
                    "table": table, "pk_sha256": key, "reason": exception["reason"],
                    "target_row_sha256": exception["target_row_sha256"],
                })
                continue
            if table in _APPEND_ONLY:
                blockers.append("APPEND_ONLY_AUDIT_DELETE_PROHIBITED")
                preserved_target_changes.append({"table": table, "pk_sha256": key,
                    "reason": "append_only_audit_delete_not_applied", "target_row_sha256": trows[key]})
            else:
                operations.append({"operation": "DELETE", "table": table, "pk_sha256": key,
                                   "pk_columns": src["pk_columns"],
                                   "before_row_sha256": trows[key], "after_row_sha256": None})

    if applied_overlays != set(overlays_by_key):
        raise DeltaPlanError("TARGET_PRESERVATION_ROW_NOT_FOUND")
    if applied_only_exceptions != set(target_only_exceptions):
        raise DeltaPlanError("TARGET_ONLY_EXCEPTION_ROW_NOT_FOUND")

    changed_tables = {row["table"] for row in operations}
    table_order, deferred_constraints = _dependency_order(changed_tables, source.get("foreign_keys", []))
    rank = {table: i for i, table in enumerate(table_order)}
    op_rank = {"INSERT": 0, "UPDATE": 1, "DELETE": 2}
    apply_order = sorted(operations, key=lambda row: (
        op_rank[row["operation"]],
        -rank[row["table"]] if row["operation"] == "DELETE" else rank[row["table"]],
        row["table"], row["pk_sha256"]))

    for row in operations:
        if row["table"] in _APPEND_ONLY and row["operation"] != "INSERT":
            blockers.append("APPEND_ONLY_AUDIT_MUTATION_REQUIRES_OWNER_REVIEW")
    triggers_by_table: dict[str, list[dict[str, str]]] = {}
    for trigger in source.get("triggers", []):
        if trigger["enabled"] != "D" and trigger["table"] in changed_tables:
            triggers_by_table.setdefault(trigger["table"], []).append({
                "name": trigger["name"],
                "definition_sha256": trigger["definition_sha256"],
                "function_definition_sha256": trigger["function_definition_sha256"],
            })
    trigger_side_effect_review: dict[str, Any] = {}
    for table_name, definitions in sorted(triggers_by_table.items()):
        definition_bundle_sha256 = _canonical_sha(sorted(definitions, key=lambda row: row["name"]))
        table_operations = [row for row in operations if row["table"] == table_name]
        operations_sha256 = _canonical_sha(table_operations)
        source_receipt = source.get("trigger_side_effects", {}).get(table_name)
        target_receipt = target.get("trigger_side_effects", {}).get(table_name)
        receipt_valid = (
            isinstance(source_receipt, dict) and source_receipt == target_receipt
            and source_receipt.get("definition_bundle_sha256") == definition_bundle_sha256
            and source_receipt.get("operations_sha256") == operations_sha256
            and source_receipt.get("expected_side_effects_sha256") == source_receipt.get("observed_side_effects_sha256")
            and source_receipt.get("verified") is True
        )
        trigger_side_effect_review[table_name] = {
            "definitions": sorted(definitions, key=lambda row: row["name"]),
            "definition_bundle_sha256": definition_bundle_sha256,
            "operations_sha256": operations_sha256,
            "side_effects_reconciled": receipt_valid,
        }
        if not receipt_valid:
            blockers.append("TRIGGER_SIDE_EFFECT_RECONCILIATION_REQUIRED")
    if deferred_constraints:
        blockers.append("DEFERRABLE_CYCLE_REQUIRES_TRANSACTIONAL_CONSTRAINT_REVIEW")

    auth = _auth_plan(source.get("auth", {}), target.get("auth", {}))
    if auth["core_status"] != "MATCH":
        blockers.append("AUTH_CORE_RECONCILIATION_REQUIRED")
    if auth["runtime_status"] != "FRESH_LOGIN_ACCEPTED_NO_SESSION_COPY":
        blockers.append("AUTH_FRESH_LOGIN_ACCEPTANCE_REQUIRED")
    storage = _storage_plan(source.get("storage", {}), target.get("storage", {}))
    if storage["operation_count"]:
        blockers.append("STORAGE_API_DELTA_TRANSFER_REQUIRED")
    if storage["target_only_objects_preserved"]:
        blockers.append("STORAGE_TARGET_ONLY_OBJECT_REQUIRES_OWNER_REVIEW")
    cron = _cron_plan(source.get("cron", {}), target.get("cron", {}))
    if not cron["source_drain_verified"]:
        blockers.append("SOURCE_CRON_DRAIN_EVIDENCE_REQUIRED")
    sequence_adjustments = _sequence_plan(source, target)
    if source_mode == "pre_freeze_diagnostic":
        blockers.append("FINAL_FREEZE_EVIDENCE_REQUIRED")

    counts = {name.lower(): sum(row["operation"] == name for row in operations)
              for name in ("INSERT", "UPDATE", "DELETE")}
    return {
        "artifact_version": PLAN_VERSION,
        "status": ("PREFREEZE_DIAGNOSTIC_ONLY" if source_mode == "pre_freeze_diagnostic"
                   else "DRY_RUN_COMPLETE_REVIEW_REQUIRED" if blockers else "DRY_RUN_COMPLETE"),
        "apply_allowed": False,
        "apply_reason": "This artifact contains fingerprints only and has no write path.",
        "source_ref": SOURCE_REF, "target_ref": TARGET_REF,
        "snapshot_manifest_sha256": source["snapshot_manifest_sha256"],
        "hash_algorithms": {
            "row": {"source": source.get("row_hash_algorithm"), "target": target.get("row_hash_algorithm")},
            "primary_key": {"source": source.get("primary_key_hash_algorithm"),
                            "target": target.get("primary_key_hash_algorithm")},
        },
        "source_manifest_sha256": source.get("manifest_sha256") or _canonical_sha(source),
        "target_manifest_sha256": target.get("manifest_sha256") or _canonical_sha(target),
        "source_captured_at_utc": source["captured_at_utc"],
        "target_captured_at_utc": target["captured_at_utc"],
        "capture_mode": source_mode,
        "inventory": source["inventory"],
        "freeze_receipts": {"source": source_freeze, "target": target_freeze},
        "table_count": len(source["tables"]),
        "row_operations": counts, "apply_order": apply_order,
        "table_dependency_order": table_order, "deferred_constraints": deferred_constraints,
        "trigger_review": trigger_side_effect_review,
        "preserved_target_changes": preserved_target_changes,
        "audit_policy": "public.audit_logs is append-only; UPDATE/DELETE requires owner review",
        "sequence_adjustments": sequence_adjustments, "auth": auth, "storage": storage, "cron": cron,
        "blockers": sorted(set(blockers)),
        "cutover_checklist": [
            "Verify source/target identity, snapshot ID, schema/FK/trigger catalog hashes and final row-hash manifests.",
            "Freeze and prove writes are blocked at app, direct Data API, Auth/Storage API, integrations, direct DB clients, and both schedulers.",
            "Drain source jobs and integration queues; record a final source watermark.",
            "Review INSERT/UPDATE/DELETE operations and exact FK dependency order; keep constraints and triggers enabled.",
            "Resolve trigger/audit side effects and Auth runtime-session policy before applying any delta.",
            "Transfer Storage deltas through the Storage API and verify bytes, checksum, bucket policy and owner exception.",
            "Apply only in a target-scoped transaction; verify parity; synchronize sequences after data commit.",
            "Create Singapore cron jobs inactive in one transaction, switch application binding, then activate Singapore jobs.",
            "Before the first Singapore production write, rollback may return to Seoul after disabling Singapore jobs.",
            "After Singapore production writes, do not flip back; freeze both sides and reconcile a reverse delta or keep Singapore authoritative.",
        ],
        "sensitive_data_included": False,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Plan, but never apply, the RC19 SG06 final delta.")
    parser.add_argument("--source-manifest", required=True, type=Path)
    parser.add_argument("--target-manifest", required=True, type=Path)
    parser.add_argument("--output", type=Path, help="Optional sanitized local plan path (created mode 0600).")
    args = parser.parse_args(argv)
    try:
        source = json.loads(args.source_manifest.read_text(encoding="utf-8"))
        target = json.loads(args.target_manifest.read_text(encoding="utf-8"))
        plan = build_final_delta_plan(source, target)
    except (OSError, json.JSONDecodeError, DeltaPlanError) as exc:
        print(json.dumps({"status": "BLOCKED", "error": str(exc)}, separators=(",", ":")), file=sys.stderr)
        return 2
    serialized = json.dumps(plan, indent=2, sort_keys=True) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(serialized)
    else:
        sys.stdout.write(serialized)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
