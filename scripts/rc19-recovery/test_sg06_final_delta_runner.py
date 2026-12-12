"""Unit and isolated PostgreSQL 17 tests for the SG06 final delta planner."""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import socket
import subprocess
import tempfile
import unittest
from pathlib import Path

from sg06_final_delta_runner import (
    ARTIFACT_VERSION,
    DeltaPlanError,
    build_final_delta_plan,
    _dependency_order,
)

PG_BIN = Path(os.environ.get("RC19_SG06_PG_BIN", "/usr/lib/postgresql/17/bin"))
SNAPSHOT = "a" * 64
SCHEMA = "b" * 64


def h(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def table(rows: list[tuple[str, str]], pk=("id",)) -> dict:
    return {"pk_columns": list(pk), "rows": [
        {"pk_sha256": h(key), "row_sha256": h(value)} for key, value in rows
    ]}


def manifest(project_ref: str, tables: dict, *, foreign_keys=None, triggers=None,
             auth=None, storage=None, cron=None, sequences=None) -> dict:
    return {
        "artifact_version": ARTIFACT_VERSION,
        "project_ref": project_ref,
        "snapshot_manifest_sha256": SNAPSHOT,
        "schema_sha256": SCHEMA,
        "captured_at_utc": "2026-12-12T00:00:00Z",
        "tables": tables,
        "foreign_keys": foreign_keys or [],
        "triggers": triggers or [],
        "auth": auth or {
            "core": {"user_count": 11, "identity_count": 11, "users_sha256": h("users"),
                     "identities_sha256": h("identities")},
            "runtime": {"sessions": 2, "refresh_tokens": 3, "mfa_claims": 2},
        },
        "storage": storage or {
            "bucket_settings_sha256": h("buckets"), "policies_sha256": h("policies"),
            "objects": [], "owner_exception_key_sha256": None,
        },
        "cron": cron if cron is not None else ({
            "jobs": [
                {"name": "rc19-expire-unapproved-swaps", "schedule": "* * * * *",
                 "active": True, "command_sha256": h("cmd1")},
                {"name": "refresh-automatic-shift-statuses", "schedule": "* * * * *",
                 "active": True, "command_sha256": h("cmd2")},
            ],
        } if project_ref == "egdjnpmoasarrttvhgds" else {"jobs": []}),
        "sequences": sequences or [],
    }


class FinalDeltaPlannerTests(unittest.TestCase):
    def test_primary_key_hash_diff_includes_insert_update_delete(self):
        src = manifest("egdjnpmoasarrttvhgds", {"public.items": table([("1", "same"), ("2", "new"), ("3", "after")])})
        dst = manifest("eabriaizfbxilgtmtrca", {"public.items": table([("1", "same"), ("3", "before"), ("4", "removed")])})
        plan = build_final_delta_plan(src, dst)
        self.assertEqual(plan["row_operations"], {"insert": 1, "update": 1, "delete": 1})
        self.assertFalse(plan["apply_allowed"])
        self.assertTrue(all(len(row["pk_sha256"]) == 64 for row in plan["apply_order"]))

    def test_duplicate_primary_key_fingerprint_is_rejected(self):
        src = manifest("egdjnpmoasarrttvhgds", {"public.items": table([("1", "a"), ("1", "b")])})
        dst = manifest("eabriaizfbxilgtmtrca", {"public.items": table([])})
        with self.assertRaisesRegex(DeltaPlanError, "DUPLICATE_PRIMARY_KEY"):
            build_final_delta_plan(src, dst)

    def test_schema_or_snapshot_identity_mismatch_fails_closed(self):
        src = manifest("egdjnpmoasarrttvhgds", {"public.items": table([])})
        dst = manifest("eabriaizfbxilgtmtrca", {"public.items": table([])})
        dst["schema_sha256"] = h("different")
        with self.assertRaisesRegex(DeltaPlanError, "SCHEMA_CONTRACT_MISMATCH"):
            build_final_delta_plan(src, dst)

    def test_foreign_key_order_parent_first_and_reverse_for_deletes(self):
        fk = [{"name": "fk_child_parent", "parent": "public.parent",
               "child": "public.child", "deferrable": False}]
        order, deferred = _dependency_order({"public.parent", "public.child"}, fk)
        self.assertEqual(order, ["public.parent", "public.child"])
        self.assertEqual(deferred, [])
        src = manifest("egdjnpmoasarrttvhgds", {
            "public.parent": table([("p2", "p2")]), "public.child": table([("c2", "c2")])
        }, foreign_keys=fk)
        dst = manifest("eabriaizfbxilgtmtrca", {
            "public.parent": table([("p3", "p3")]), "public.child": table([("c3", "c3")])
        }, foreign_keys=fk)
        plan = build_final_delta_plan(src, dst)
        self.assertEqual([(x["operation"], x["table"]) for x in plan["apply_order"]], [
            ("INSERT", "public.parent"), ("INSERT", "public.child"),
            ("DELETE", "public.child"), ("DELETE", "public.parent"),
        ])

    def test_non_deferrable_cycle_is_rejected(self):
        edges = [
            {"name": "fk_a_b", "parent": "public.b", "child": "public.a", "deferrable": False},
            {"name": "fk_b_a", "parent": "public.a", "child": "public.b", "deferrable": False},
        ]
        with self.assertRaisesRegex(DeltaPlanError, "NON_DEFERRABLE_FOREIGN_KEY_CYCLE"):
            _dependency_order({"public.a", "public.b"}, edges)

    def test_deferrable_cycle_is_reported_for_explicit_transaction_setup(self):
        edges = [
            {"name": "fk_a_b", "parent": "public.b", "child": "public.a", "deferrable": True},
            {"name": "fk_b_a", "parent": "public.a", "child": "public.b", "deferrable": True},
        ]
        order, deferred = _dependency_order({"public.a", "public.b"}, edges)
        self.assertEqual(order, ["public.a", "public.b"])
        self.assertEqual(deferred, ["fk_a_b", "fk_b_a"])

    def test_deferrable_cycle_keeps_downstream_dependency_out_of_cycle(self):
        edges = [
            {"name": "fk_a_b", "parent": "public.b", "child": "public.a", "deferrable": True},
            {"name": "fk_b_a", "parent": "public.a", "child": "public.b", "deferrable": True},
            {"name": "fk_b_c", "parent": "public.b", "child": "public.c", "deferrable": False},
        ]
        order, deferred = _dependency_order({"public.a", "public.b", "public.c"}, edges)
        self.assertEqual(order, ["public.a", "public.b", "public.c"])
        self.assertEqual(deferred, ["fk_a_b", "fk_b_a"])

    def test_enabled_business_triggers_are_reported_and_block_apply(self):
        trigger = {"table": "public.items", "name": "audit_items_change", "enabled": "O",
                   "function": "capture_audit"}
        src = manifest("egdjnpmoasarrttvhgds", {"public.items": table([("1", "new")])}, triggers=[trigger])
        dst = manifest("eabriaizfbxilgtmtrca", {"public.items": table([])}, triggers=[trigger])
        plan = build_final_delta_plan(src, dst)
        self.assertIn("TRIGGER_SIDE_EFFECT_RECONCILIATION_REQUIRED", plan["blockers"])
        self.assertEqual(plan["trigger_review"], {"public.items": ["audit_items_change"]})
        self.assertFalse(plan["apply_allowed"])

    def test_audit_log_update_or_delete_requires_review(self):
        src = manifest("egdjnpmoasarrttvhgds", {"public.audit_logs": table([])})
        dst = manifest("eabriaizfbxilgtmtrca", {"public.audit_logs": table([("1", "old")])})
        plan = build_final_delta_plan(src, dst)
        self.assertIn("APPEND_ONLY_AUDIT_MUTATION_REQUIRES_OWNER_REVIEW", plan["blockers"])

    def test_exact_target_audit_row_exception_is_preserved_and_hash_bound(self):
        source = manifest("egdjnpmoasarrttvhgds", {"public.audit_logs": table([])})
        target = manifest("eabriaizfbxilgtmtrca", {
            "public.audit_logs": table([("audit-id", "approved-target-only-row")])
        })
        exception = {"table": "public.audit_logs", "pk_sha256": h("audit-id"),
                     "target_row_sha256": h("approved-target-only-row"),
                     "reason": "approved_singapore_append_only_audit_preservation"}
        source["target_only_exceptions"] = [dict(exception)]
        target["target_only_exceptions"] = [dict(exception)]
        plan = build_final_delta_plan(source, target)
        self.assertEqual(plan["row_operations"]["delete"], 0)
        self.assertEqual(plan["preserved_target_changes"], [{
            "table": "public.audit_logs", "pk_sha256": h("audit-id"),
            "reason": "approved_singapore_append_only_audit_preservation",
            "target_row_sha256": h("approved-target-only-row"),
        }])

        target["target_only_exceptions"][0]["target_row_sha256"] = h("different-row")
        with self.assertRaisesRegex(DeltaPlanError, "TARGET_ONLY_EXCEPTION_ROW_HASH_MISMATCH"):
            build_final_delta_plan(source, target)

    def test_auth_core_and_mutable_runtime_reconcile_separately(self):
        core = {"user_count": 11, "identity_count": 11, "users_sha256": h("u"),
                "identities_sha256": h("i")}
        src_auth = {"core": core, "runtime": {"sessions": 306, "refresh_tokens": 613, "mfa_claims": 306}}
        dst_auth = {"core": dict(core), "runtime": {"sessions": 255, "refresh_tokens": 300, "mfa_claims": 255}}
        src = manifest("egdjnpmoasarrttvhgds", {"public.items": table([])}, auth=src_auth)
        dst = manifest("eabriaizfbxilgtmtrca", {"public.items": table([])}, auth=dst_auth)
        plan = build_final_delta_plan(src, dst)
        self.assertEqual(plan["auth"]["core_status"], "MATCH")
        self.assertEqual(plan["auth"]["runtime_status"], "OWNER_DECISION_REQUIRED_NO_AUTOMATIC_TOKEN_COPY")
        self.assertIn("AUTH_RUNTIME_OWNER_DECISION_REQUIRED", plan["blockers"])
        self.assertFalse(plan["auth"]["tokens_or_user_data_included"])

    def test_storage_owner_exception_is_exact_and_requires_byte_match(self):
        key, settings, policies = h("bucket/path"), h("settings"), h("policies")
        s_storage = {"bucket_settings_sha256": settings, "policies_sha256": policies,
                     "owner_exception_key_sha256": key,
                     "objects": [{"key_sha256": key, "sha256": h("bytes"), "size_bytes": 42, "owner_state": "ORPHAN"}]}
        t_storage = {"bucket_settings_sha256": settings, "policies_sha256": policies,
                     "owner_exception_key_sha256": key,
                     "objects": [{"key_sha256": key, "sha256": h("bytes"), "size_bytes": 42, "owner_state": "NULL"}]}
        src = manifest("egdjnpmoasarrttvhgds", {"public.items": table([])}, storage=s_storage)
        dst = manifest("eabriaizfbxilgtmtrca", {"public.items": table([])}, storage=t_storage)
        self.assertEqual(build_final_delta_plan(src, dst)["storage"]["owner_exception"], "VERIFIED_SCOPED")
        t_storage["objects"][0]["sha256"] = h("other")
        with self.assertRaisesRegex(DeltaPlanError, "STORAGE_OWNER_EXCEPTION_OBJECT_MISMATCH"):
            build_final_delta_plan(src, manifest("eabriaizfbxilgtmtrca", {"public.items": table([])}, storage=t_storage))

    def test_manifest_auth_cron_sequence_and_storage_metadata_fail_closed(self):
        src = manifest("egdjnpmoasarrttvhgds", {"public.items": table([])})
        dst = manifest("eabriaizfbxilgtmtrca", {"public.items": table([])})
        src["auth"]["core"]["users_sha256"] = "not-a-sha256"
        with self.assertRaisesRegex(DeltaPlanError, "INVALID_SHA256:auth.core.users_sha256"):
            build_final_delta_plan(src, dst)

        src = manifest("egdjnpmoasarrttvhgds", {"public.items": table([])})
        src["cron"]["jobs"][0]["command_sha256"] = "0" * 32
        with self.assertRaisesRegex(DeltaPlanError, "INVALID_SHA256:cron.command_sha256"):
            build_final_delta_plan(src, dst)

        src = manifest("egdjnpmoasarrttvhgds", {"public.items": table([])},
                       sequences=[{"name": "public.items_id_seq", "last_value": True,
                                   "table_max_value": 10, "increment_by": 1, "cycle": False}])
        with self.assertRaisesRegex(DeltaPlanError, "INVALID_NONNEGATIVE_INTEGER:sequence"):
            build_final_delta_plan(src, dst)

        src = manifest("egdjnpmoasarrttvhgds", {"public.items": table([])})
        dst["storage"]["owner_exception_key_sha256"] = h("unexpected-scope")
        with self.assertRaisesRegex(DeltaPlanError, "STORAGE_OWNER_EXCEPTION_SCOPE_MISMATCH"):
            build_final_delta_plan(src, dst)

    def test_only_exact_approved_singapore_url_rows_are_preserved(self):
        tables = {
            "public.business_users": table([("business-user-id", "source-avatar-url")]),
            "public.dashboard_updates": table([("dashboard-update-id", "source-screenshot-url")]),
        }
        overlays = [
            {"table": "public.business_users", "pk_sha256": h("business-user-id"),
             "source_row_sha256": h("source-avatar-url"), "target_row_sha256": h("singapore-avatar-url"),
             "column": "avatar_url", "reason": "approved_singapore_storage_url_rebind"},
            {"table": "public.dashboard_updates", "pk_sha256": h("dashboard-update-id"),
             "source_row_sha256": h("source-screenshot-url"), "target_row_sha256": h("singapore-screenshot-url"),
             "column": "screenshot_url", "reason": "approved_singapore_storage_url_rebind"},
        ]
        src = manifest("egdjnpmoasarrttvhgds", tables)
        dst = manifest("eabriaizfbxilgtmtrca", {
            "public.business_users": table([("business-user-id", "singapore-avatar-url")]),
            "public.dashboard_updates": table([("dashboard-update-id", "singapore-screenshot-url")]),
        })
        src["target_preserved_rows"] = overlays
        dst["target_preserved_rows"] = [dict(row) for row in overlays]
        plan = build_final_delta_plan(src, dst)
        self.assertEqual(plan["row_operations"], {"insert": 0, "update": 0, "delete": 0})
        self.assertEqual({(x["table"], x["column"]) for x in plan["preserved_target_changes"]}, {
            ("public.business_users", "avatar_url"),
            ("public.dashboard_updates", "screenshot_url"),
        })

        src["tables"]["public.business_users"]["rows"][0]["row_sha256"] = h("unexpected-source-row")
        with self.assertRaisesRegex(DeltaPlanError, "TARGET_PRESERVATION_ROW_HASH_MISMATCH"):
            build_final_delta_plan(src, dst)

    def test_sequence_adjustment_is_after_commit_and_idempotent(self):
        source_seq = [{"name": "public.items_id_seq", "last_value": 55, "table_max_value": 55,
                       "increment_by": 1, "cycle": False}]
        target_seq = [{"name": "public.items_id_seq", "last_value": 40, "table_max_value": 41,
                       "increment_by": 1, "cycle": False}]
        src = manifest("egdjnpmoasarrttvhgds", {"public.items": table([])}, sequences=source_seq)
        dst = manifest("eabriaizfbxilgtmtrca", {"public.items": table([])}, sequences=target_seq)
        plan = build_final_delta_plan(src, dst)
        self.assertEqual(plan["sequence_adjustments"], [{
            "name": "public.items_id_seq", "set_value": 55,
            "timing": "AFTER_DATA_COMMIT", "transactional": False,
        }])
        dst["sequences"] = [{"name": "public.items_id_seq", "last_value": 55, "table_max_value": 55,
                             "increment_by": 1, "cycle": False}]
        self.assertEqual(build_final_delta_plan(src, dst)["sequence_adjustments"], [])

    @unittest.skipUnless((PG_BIN / "initdb").is_file(), "PostgreSQL 17 binaries unavailable")
    def test_pg17_dependency_fk_trigger_rollback_sequence_and_retry_idempotency(self):
        root = Path(tempfile.mkdtemp(prefix="rc19-sg06-delta-pg17.", dir="/dev/shm"))
        os.chmod(root, 0o700)
        data, log = root / "data", root / "postgres.log"
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()
        started = False

        def psql(sql: str, *, check: bool = True):
            env = {**os.environ, "PGHOST": "127.0.0.1", "PGPORT": str(port),
                   "PGUSER": "postgres", "PGDATABASE": "postgres", "PGAPPNAME": "sg06_delta_test"}
            result = subprocess.run([str(PG_BIN / "psql"), "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1",
                                     "-c", sql], env=env, text=True, capture_output=True)
            if check and result.returncode:
                self.fail(f"psql failed ({result.returncode}): {result.stderr[-900:]}")
            return result

        def row_values(schema: str, table_name: str) -> list[dict]:
            raw = psql(f"SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb)::text FROM {schema}.{table_name} t").stdout.strip()
            return json.loads(raw)

        def row_fingerprints(values: list[dict]) -> list[dict]:
            result = []
            for row in values:
                key = json.dumps({"id": row["id"]}, sort_keys=True, separators=(",", ":"))
                body = json.dumps(row, sort_keys=True, separators=(",", ":"), default=str)
                result.append({"pk_sha256": h(key), "row_sha256": h(body)})
            return result

        def sql_literal(value: str) -> str:
            return "'" + value.replace("'", "''") + "'"

        def current_manifest(project: str, parent_seq_last: int) -> dict:
            return manifest(project, {
                "public.parent": {"pk_columns": ["id"], "rows": row_fingerprints(row_values("src_data", "parent" if project.endswith("source") else "parent"))},
                "public.child": {"pk_columns": ["id"], "rows": row_fingerprints(row_values("src_data" if project.endswith("source") else "dst_data", "child"))},
            })

        try:
            subprocess.run([str(PG_BIN / "initdb"), "-D", str(data), "-U", "postgres",
                            "--auth=trust", "-E", "UTF8", "--locale=C.UTF-8"],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            with (data / "postgresql.conf").open("a", encoding="utf-8") as conf:
                conf.write(f"\nlisten_addresses='127.0.0.1'\nport={port}\nunix_socket_directories='{root}'\nfsync=off\nsynchronous_commit=off\n")
            subprocess.run([str(PG_BIN / "pg_ctl"), "-D", str(data), "-l", str(log), "-w", "start"],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            started = True
            psql("""
              CREATE SCHEMA src_data; CREATE SCHEMA dst_data;
              CREATE TABLE src_data.parent(id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,label text NOT NULL);
              CREATE TABLE dst_data.parent(id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,label text NOT NULL);
              CREATE TABLE src_data.child(id integer PRIMARY KEY,parent_id integer NOT NULL REFERENCES src_data.parent(id),value text NOT NULL);
              CREATE TABLE dst_data.child(id integer PRIMARY KEY,parent_id integer NOT NULL REFERENCES dst_data.parent(id),value text NOT NULL);
              CREATE TABLE src_data.audit_log(id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,table_name text NOT NULL,op text NOT NULL);
              CREATE TABLE dst_data.audit_log(id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,table_name text NOT NULL,op text NOT NULL);
              INSERT INTO src_data.parent(id,label) VALUES(1,'keep'),(2,'new');
              INSERT INTO src_data.child VALUES(10,1,'updated'),(11,2,'new-child');
              INSERT INTO dst_data.parent(id,label) VALUES(1,'keep'),(3,'delete');
              INSERT INTO dst_data.child VALUES(10,1,'old'),(12,3,'delete-child');
              CREATE FUNCTION src_data.record_delta_audit() RETURNS trigger LANGUAGE plpgsql AS $$
              BEGIN INSERT INTO src_data.audit_log(table_name,op) VALUES(TG_TABLE_NAME,TG_OP);
                IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END $$;
              CREATE FUNCTION dst_data.record_delta_audit() RETURNS trigger LANGUAGE plpgsql AS $$
              BEGIN INSERT INTO dst_data.audit_log(table_name,op) VALUES(TG_TABLE_NAME,TG_OP);
                IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF; END $$;
              CREATE TRIGGER parent_audit AFTER INSERT OR UPDATE OR DELETE ON src_data.parent FOR EACH ROW EXECUTE FUNCTION src_data.record_delta_audit();
              CREATE TRIGGER child_audit AFTER INSERT OR UPDATE OR DELETE ON src_data.child FOR EACH ROW EXECUTE FUNCTION src_data.record_delta_audit();
              CREATE TRIGGER parent_audit AFTER INSERT OR UPDATE OR DELETE ON dst_data.parent FOR EACH ROW EXECUTE FUNCTION dst_data.record_delta_audit();
              CREATE TRIGGER child_audit AFTER INSERT OR UPDATE OR DELETE ON dst_data.child FOR EACH ROW EXECUTE FUNCTION dst_data.record_delta_audit();
            """)
            fk = [{"name": "fk_child_parent", "parent": "public.parent", "child": "public.child", "deferrable": False}]
            triggers = [
                {"table": "public.parent", "name": "parent_audit", "enabled": "O", "function": "record_delta_audit"},
                {"table": "public.child", "name": "child_audit", "enabled": "O", "function": "record_delta_audit"},
            ]
            src_parent = row_fingerprints(row_values("src_data", "parent"))
            src_child = row_fingerprints(row_values("src_data", "child"))
            dst_parent = row_fingerprints(row_values("dst_data", "parent"))
            dst_child = row_fingerprints(row_values("dst_data", "child"))
            seqs_source = [{"name": "public.parent_id_seq", "last_value": 1, "table_max_value": 2,
                            "increment_by": 1, "cycle": False}]
            seqs_target = [{"name": "public.parent_id_seq", "last_value": 1, "table_max_value": 3,
                            "increment_by": 1, "cycle": False}]
            src = manifest("egdjnpmoasarrttvhgds", {
                "public.parent": {"pk_columns": ["id"], "rows": src_parent},
                "public.child": {"pk_columns": ["id"], "rows": src_child},
            }, foreign_keys=fk, triggers=triggers, sequences=seqs_source)
            dst = manifest("eabriaizfbxilgtmtrca", {
                "public.parent": {"pk_columns": ["id"], "rows": dst_parent},
                "public.child": {"pk_columns": ["id"], "rows": dst_child},
            }, foreign_keys=fk, triggers=triggers, sequences=seqs_target)
            plan = build_final_delta_plan(src, dst)
            self.assertEqual([(x["operation"], x["table"]) for x in plan["apply_order"]], [
                ("INSERT", "public.parent"), ("INSERT", "public.child"), ("UPDATE", "public.child"),
                ("DELETE", "public.child"), ("DELETE", "public.parent"),
            ])
            self.assertIn("TRIGGER_SIDE_EFFECT_RECONCILIATION_REQUIRED", plan["blockers"])
            self.assertFalse(plan["apply_allowed"])

            failed = psql("BEGIN; INSERT INTO dst_data.child VALUES(98,99,'bad-fk'); COMMIT;", check=False)
            self.assertNotEqual(failed.returncode, 0)
            self.assertEqual(psql("SELECT count(*) FROM dst_data.child").stdout.strip(), "2")
            self.assertEqual(psql("SELECT count(*) FROM dst_data.audit_log").stdout.strip(), "0")

            source_rows = {
                "public.parent": {h(json.dumps({"id": row["id"]}, sort_keys=True, separators=(",", ":"))): row for row in row_values("src_data", "parent")},
                "public.child": {h(json.dumps({"id": row["id"]}, sort_keys=True, separators=(",", ":"))): row for row in row_values("src_data", "child")},
            }
            target_rows = {
                "public.parent": {h(json.dumps({"id": row["id"]}, sort_keys=True, separators=(",", ":"))): row for row in row_values("dst_data", "parent")},
                "public.child": {h(json.dumps({"id": row["id"]}, sort_keys=True, separators=(",", ":"))): row for row in row_values("dst_data", "child")},
            }
            statements = ["BEGIN"]
            for op in plan["apply_order"]:
                schema_table = "dst_data." + op["table"].split(".", 1)[1]
                if op["operation"] == "DELETE":
                    row = target_rows[op["table"]][op["pk_sha256"]]
                    statements.append(f"DELETE FROM {schema_table} WHERE id={int(row['id'])}")
                else:
                    row = source_rows[op["table"]][op["pk_sha256"]]
                    if op["table"] == "public.parent":
                        statements.append(
                            f"INSERT INTO {schema_table}(id,label) VALUES({int(row['id'])},{sql_literal(str(row['label']))}) "
                            f"ON CONFLICT(id) DO UPDATE SET label=EXCLUDED.label")
                    else:
                        statements.append(
                            f"INSERT INTO {schema_table}(id,parent_id,value) VALUES({int(row['id'])},{int(row['parent_id'])},{sql_literal(str(row['value']))}) "
                            f"ON CONFLICT(id) DO UPDATE SET parent_id=EXCLUDED.parent_id,value=EXCLUDED.value")
            statements.append("COMMIT")
            psql(";".join(statements))

            self.assertEqual(psql("SELECT count(*) FROM dst_data.audit_log").stdout.strip(), "5")
            psql("SELECT setval(pg_get_serial_sequence('dst_data.parent','id'),2,true)")
            self.assertEqual(psql("SELECT nextval(pg_get_serial_sequence('dst_data.parent','id'))").stdout.strip(), "3")
            final_dst = manifest("eabriaizfbxilgtmtrca", {
                "public.parent": {"pk_columns": ["id"], "rows": row_fingerprints(row_values("dst_data", "parent"))},
                "public.child": {"pk_columns": ["id"], "rows": row_fingerprints(row_values("dst_data", "child"))},
            }, foreign_keys=fk, triggers=triggers,
                sequences=[{"name": "public.parent_id_seq", "last_value": 3, "table_max_value": 2,
                            "increment_by": 1, "cycle": False}])
            final_src = manifest("egdjnpmoasarrttvhgds", {
                "public.parent": {"pk_columns": ["id"], "rows": row_fingerprints(row_values("src_data", "parent"))},
                "public.child": {"pk_columns": ["id"], "rows": row_fingerprints(row_values("src_data", "child"))},
            }, foreign_keys=fk, triggers=triggers, sequences=seqs_source)
            retry = build_final_delta_plan(final_src, final_dst)
            self.assertEqual(retry["row_operations"], {"insert": 0, "update": 0, "delete": 0})
            self.assertEqual(psql("SELECT count(*) FROM dst_data.audit_log").stdout.strip(), "5")
        finally:
            if started:
                subprocess.run([str(PG_BIN / "pg_ctl"), "-D", str(data), "-m", "fast", "-w", "stop"],
                               stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
            shutil.rmtree(root, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
