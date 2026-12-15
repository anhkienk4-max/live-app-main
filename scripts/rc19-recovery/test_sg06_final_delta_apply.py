"""Contract and isolated PG17 tests for the one-shot SG06 delta applier."""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import time
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from sg06_final_delta_apply import (  # noqa: E402
    ApplyError,
    BUNDLE_VERSION,
    _sqlstate_suffix,
    apply_bundle,
    validate_bundle,
)
from sg06_final_delta_runner import ARTIFACT_VERSION, build_final_delta_plan  # noqa: E402
from test_sg06_final_delta_runner import frozen_manifest, reseal  # noqa: E402


def h(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


class FinalDeltaApplyContractTests(unittest.TestCase):
    def test_psql_verbose_sqlstate_formats_are_preserved(self):
        self.assertEqual(_sqlstate_suffix("ERROR:  23503: fk failed\\nSQL state: 23503"), ":SQLSTATE=23503")
        self.assertEqual(_sqlstate_suffix("ERROR:  42501: denied"), ":SQLSTATE=42501")

    def test_refuses_changed_or_unreviewed_hashes_and_unresolved_plan(self):
        plan = {"source_ref": "egdjnpmoasarrttvhgds", "target_ref": "eabriaizfbxilgtmtrca",
                "status": "DRY_RUN_COMPLETE", "capture_mode": "local_fixture", "blockers": [],
                "auth": {"runtime_status": "FRESH_LOGIN_ACCEPTED_NO_SESSION_COPY"},
                "hash_algorithms": {"row": {"source": "pg_jsonb_text_sha256/v1", "target": "pg_jsonb_text_sha256/v1"},
                                    "primary_key": {"source": "pg_jsonb_pk_object_text_sha256/v1",
                                                    "target": "pg_jsonb_pk_object_text_sha256/v1"}},
                "storage": {"operation_count": 0}, "apply_order": [],
                "preserved_target_changes": [], "sequence_adjustments": []}
        digest = h("plan-bytes")
        bundle_digest = h("bundle-bytes")
        bundle = {"artifact_version": BUNDLE_VERSION, "source_ref": "egdjnpmoasarrttvhgds",
                  "target_ref": "eabriaizfbxilgtmtrca", "plan_sha256": digest,
                  "source_freeze": {"enabled": True, "manifest_sha256": None,
                                    "auth_storage_integrations_drained": True, "sequence_calls_blocked": True},
                  "target_freeze": {"enabled": True, "manifest_sha256": None,
                                    "auth_storage_integrations_drained": True, "sequence_calls_blocked": True},
                  "operations": [], "preserved_rows": [], "sequences": []}
        with self.assertRaisesRegex(ApplyError, "APPROVED_PLAN_SHA256_MISMATCH"):
            validate_bundle(plan, bundle, plan_digest=digest, approved_plan_digest=h("other"),
                            bundle_digest=bundle_digest, approved_bundle_digest=bundle_digest)
        plan["blockers"] = ["TRIGGER_SIDE_EFFECT_RECONCILIATION_REQUIRED"]
        with self.assertRaisesRegex(ApplyError, "PLAN_HAS_UNRESOLVED_BLOCKERS"):
            validate_bundle(plan, bundle, plan_digest=digest, approved_plan_digest=digest,
                            bundle_digest=bundle_digest, approved_bundle_digest=bundle_digest,
                            allow_local_fixture=True)

    def test_rejects_managed_schemas_and_unscoped_sequences(self):
        plan = {"source_ref": "egdjnpmoasarrttvhgds", "target_ref": "eabriaizfbxilgtmtrca",
                "status": "DRY_RUN_COMPLETE", "capture_mode": "local_fixture", "blockers": [],
                "auth": {"runtime_status": "FRESH_LOGIN_ACCEPTED_NO_SESSION_COPY"},
                "hash_algorithms": {"row": {"source": "pg_jsonb_text_sha256/v1", "target": "pg_jsonb_text_sha256/v1"},
                                    "primary_key": {"source": "pg_jsonb_pk_object_text_sha256/v1",
                                                    "target": "pg_jsonb_pk_object_text_sha256/v1"}},
                "storage": {"operation_count": 0}, "apply_order": [],
                "preserved_target_changes": [], "sequence_adjustments": []}
        digest = h("plan-bytes")
        bundle_digest = h("bundle-bytes")
        bundle = {"artifact_version": BUNDLE_VERSION, "source_ref": "egdjnpmoasarrttvhgds",
                  "target_ref": "eabriaizfbxilgtmtrca", "plan_sha256": digest,
                  "source_freeze": {"enabled": True, "manifest_sha256": None,
                                    "auth_storage_integrations_drained": True, "sequence_calls_blocked": True},
                  "target_freeze": {"enabled": True, "manifest_sha256": None,
                                    "auth_storage_integrations_drained": True, "sequence_calls_blocked": True},
                  "operations": [], "preserved_rows": [], "sequences": []}
        plan["apply_order"] = [{"operation": "DELETE", "table": "auth.users", "pk_sha256": h("pk"),
                                "pk_columns": ["id"], "before_row_sha256": h("before"),
                                "after_row_sha256": None}]
        bundle["operations"] = [{"operation": "DELETE", "table": "auth.users", "pk_sha256": h("pk"),
                                 "pk_columns": ["id"], "pk_values": {"id": "x"},
                                 "before_row_sha256": h("before"), "after_row_sha256": None,
                                 "after_row": None}]
        with self.assertRaisesRegex(ApplyError, "TABLE_SCHEMA_NOT_ALLOWED"):
            validate_bundle(plan, bundle, plan_digest=digest, approved_plan_digest=digest,
                            bundle_digest=bundle_digest, approved_bundle_digest=bundle_digest,
                            allow_local_fixture=True)

    def test_append_only_audit_update_and_delete_are_never_authorized(self):
        for operation, after_hash in (("UPDATE", h("after")), ("DELETE", None)):
            with self.subTest(operation=operation):
                digest = h("approved-plan")
                bundle_digest = h("approved-bundle")
                pk_hash, before_hash = h("audit-pk"), h("before")
                plan = {"source_ref": "egdjnpmoasarrttvhgds", "target_ref": "eabriaizfbxilgtmtrca",
                        "status": "DRY_RUN_COMPLETE", "capture_mode": "local_fixture", "blockers": [],
                        "auth": {"runtime_status": "FRESH_LOGIN_ACCEPTED_NO_SESSION_COPY"},
                        "hash_algorithms": {"row": {"source": "pg_jsonb_text_sha256/v1",
                                                         "target": "pg_jsonb_text_sha256/v1"},
                                            "primary_key": {"source": "pg_jsonb_pk_object_text_sha256/v1",
                                                             "target": "pg_jsonb_pk_object_text_sha256/v1"}},
                        "storage": {"operation_count": 0}, "preserved_target_changes": [],
                        "sequence_adjustments": [], "apply_order": [{
                            "operation": operation, "table": "public.audit_logs", "pk_sha256": pk_hash,
                            "pk_columns": ["id"], "before_row_sha256": before_hash,
                            "after_row_sha256": after_hash}]}
                row = {"operation": operation, "table": "public.audit_logs", "pk_sha256": pk_hash,
                       "pk_columns": ["id"], "pk_values": {"id": "audit-id"},
                       "before_row_sha256": before_hash, "after_row_sha256": after_hash,
                       "after_row": ({"id": "audit-id", "message": "changed"}
                                     if operation == "UPDATE" else None)}
                bundle = {"artifact_version": BUNDLE_VERSION,
                          "source_ref": "egdjnpmoasarrttvhgds", "target_ref": "eabriaizfbxilgtmtrca",
                          "plan_sha256": digest, "operations": [row], "preserved_rows": [], "sequences": []}
                with self.assertRaisesRegex(ApplyError, "APPEND_ONLY_AUDIT_MUTATION_PROHIBITED"):
                    validate_bundle(plan, bundle, plan_digest=digest, approved_plan_digest=digest,
                                    bundle_digest=bundle_digest, approved_bundle_digest=bundle_digest,
                                    allow_local_fixture=True)

    def test_final_frozen_inventory_counts_application_dml_separately_from_read_only_ledger(self):
        source = frozen_manifest("egdjnpmoasarrttvhgds", event_id=17)
        target = frozen_manifest("eabriaizfbxilgtmtrca", event_id=19)
        for manifest_value in (source, target):
            manifest_value["row_hash_algorithm"] = "pg_jsonb_text_sha256/v1"
            manifest_value["primary_key_hash_algorithm"] = "pg_jsonb_pk_object_text_sha256/v1"
            reseal(manifest_value)
        plan = build_final_delta_plan(source, target)
        self.assertEqual(plan["application_table_count"], 96)
        self.assertEqual(plan["accepted_snapshot_relation_count"], 97)
        self.assertEqual(plan["inventory"]["included_table_count"], 96)
        self.assertEqual(plan["inventory"]["accepted_snapshot_table_count"], 97)
        self.assertFalse(plan["inventory"]["accepted_snapshot_relations"]["migration_ledger"]["dml_included"])

        def bundle_for(candidate: dict) -> tuple[dict, str]:
            digest = h(json.dumps(candidate, sort_keys=True, separators=(",", ":"), ensure_ascii=False))
            bundle_digest = h("reviewed-final-frozen-bundle")
            bundle = {
                "artifact_version": BUNDLE_VERSION,
                "source_ref": "egdjnpmoasarrttvhgds",
                "target_ref": "eabriaizfbxilgtmtrca",
                "plan_sha256": digest,
                "source_freeze": {
                    **candidate["freeze_receipts"]["source"],
                    "manifest_sha256": candidate["source_manifest_sha256"],
                },
                "target_freeze": {
                    **candidate["freeze_receipts"]["target"],
                    "manifest_sha256": candidate["target_manifest_sha256"],
                },
                "operations": candidate["apply_order"],
                "preserved_rows": candidate["preserved_target_changes"],
                "sequences": candidate["sequence_adjustments"],
            }
            validate_bundle(
                candidate, bundle, plan_digest=digest, approved_plan_digest=digest,
                bundle_digest=bundle_digest, approved_bundle_digest=bundle_digest,
            )
            return bundle, digest

        bundle_for(plan)

        for field, mutate in (
            ("application table count", lambda value: value["inventory"].update({"included_table_count": 97})),
            ("ledger DML scope", lambda value: value["inventory"]["accepted_snapshot_relations"]["migration_ledger"].update({"dml_included": True})),
            ("ledger primary key", lambda value: value["inventory"]["accepted_snapshot_relations"]["migration_ledger"].update({"primary_key": ["id"]})),
        ):
            with self.subTest(field=field):
                invalid = json.loads(json.dumps(plan))
                mutate(invalid)
                with self.assertRaisesRegex(ApplyError, "ACCEPTED_FULL_TABLE_INVENTORY_REQUIRED"):
                    bundle_for(invalid)


@unittest.skipUnless(os.environ.get("RC19_SG06_APPLY_TEST") == "1",
                     "set RC19_SG06_APPLY_TEST=1 with the dedicated isolated PG17 cluster")
class FinalDeltaApplyPG17Tests(unittest.TestCase):
    base_env: dict[str, str]
    database: str

    @classmethod
    def setUpClass(cls):
        cls.base_env = dict(os.environ)
        host = cls.base_env.get("PGHOST", "")
        if (not host.startswith("/tmp/rc19-freeze-pg17-") or cls.base_env.get("PGPORT") != "57417"
                or cls.base_env.get("PGDATABASE") != "postgres" or cls.base_env.get("PGUSER") != "postgres"):
            raise RuntimeError("REFUSED: PG17 apply tests require the dedicated local /tmp test cluster")

    def setUp(self):
        self.database = "rc19_delta_test_" + uuid.uuid4().hex[:12]
        subprocess.run(["createdb", self.database], env=self.base_env, check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        self.env = dict(self.base_env, PGDATABASE=self.database)
        self.psql("""
CREATE EXTENSION pgcrypto;
CREATE SCHEMA rc19_sg06_restore;
CREATE TABLE rc19_sg06_restore.restore_state(source_ref text NOT NULL, target_ref text NOT NULL);
INSERT INTO rc19_sg06_restore.restore_state VALUES('egdjnpmoasarrttvhgds','eabriaizfbxilgtmtrca');
CREATE SCHEMA cron;
CREATE TABLE cron.job(jobid integer PRIMARY KEY, active boolean NOT NULL);
CREATE TABLE cron.job_run_details(jobid integer, status text NOT NULL);
CREATE TABLE public.parent(id integer PRIMARY KEY, label text NOT NULL);
CREATE TABLE public.child(id integer PRIMARY KEY, parent_id integer NOT NULL REFERENCES public.parent(id), value text NOT NULL);
CREATE SEQUENCE public.parent_id_seq;
ALTER SEQUENCE public.parent_id_seq OWNED BY public.parent.id;
SELECT setval('public.parent_id_seq',2,true);
INSERT INTO public.parent VALUES(1,'keep'),(3,'delete');
INSERT INTO public.child VALUES(10,1,'old'),(12,3,'delete-child');
""")
        proposal = (HERE.parent.parent / "supabase/proposals/rc19-singapore-cutover/maintenance-write-freeze.pg.sql")
        self.psql(proposal.read_text(encoding="utf-8"))
        self.enable_freeze()

    def tearDown(self):
        subprocess.run(["dropdb", "--if-exists", self.database], env=self.base_env, check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

    def psql(self, sql: str, *, check: bool = True) -> subprocess.CompletedProcess:
        result = subprocess.run(["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"],
                                env=self.env, input=sql, text=True, capture_output=True, check=False)
        if check and result.returncode != 0:
            self.fail("local PG17 SQL failed: " + " ".join(line for line in result.stderr.splitlines()
                                                              if "SQL state:" in line or "ERROR:" in line))
        return result

    def enable_freeze(self) -> None:
        self.psql("SELECT pg_catalog.set_config('app.rc19_freeze_epoch','dd6acb31-1838-4b6d-9798-dd38d77c22a9',false); "
                  "SELECT * FROM private.set_rc19_cutover_write_freeze(true)")

    def rows(self, table: str) -> list[dict]:
        result = self.psql(f"SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb)::text FROM public.{table} t")
        return json.loads(result.stdout)

    def fingerprints(self, table: str) -> list[dict]:
        result = self.psql(f"""
SELECT coalesce(jsonb_agg(jsonb_build_object(
  'pk_sha256', encode(digest(convert_to(jsonb_build_object('id',to_jsonb(t)->'id')::text,'UTF8'),'sha256'),'hex'),
  'row_sha256', encode(digest(convert_to(to_jsonb(t)::text,'UTF8'),'sha256'),'hex')
) ORDER BY id),'[]'::jsonb)::text FROM public.{table} t
""")
        return json.loads(result.stdout)

    def manifest(self, project: str, tables: dict, *, source: bool, sequence_last: int,
                 jobs: list[dict]) -> dict:
        names = sorted(tables)
        fk = {"name": "child_parent", "child": "public.child", "parent": "public.parent",
              "deferrable": False, "initially_deferred": False, "on_delete": "a"}
        fk["definition_sha256"] = h(json.dumps(fk, sort_keys=True))
        return {
            "artifact_version": ARTIFACT_VERSION,
            "capture_mode": "local_fixture",
            "project_ref": project,
            "snapshot_manifest_sha256": h("snapshot"),
            "schema_sha256": h("schema"),
            "captured_at_utc": "2026-12-13T00:00:00Z",
            "inventory": {
                "table_names": names, "included_table_count": len(names),
                "accepted_snapshot_table_count": len(names),
                "table_names_sha256": h(json.dumps(names, separators=(",", ":"))),
                "pk_contracts_sha256": h(json.dumps(
                    {name: tables[name]["pk_columns"] for name in names}, sort_keys=True, separators=(",", ":"))),
                "snapshot_receipt_sha256": h("snapshot"), "catalog_sha256": h("schema"),
                "managed_schema_exclusions": {
                    "auth": "provider_managed_schema_and_auth_contract_separate",
                    "storage": "provider_managed_schema_and_storage_api_contract_separate",
                },
            },
            "row_hash_algorithm": "pg_jsonb_text_sha256/v1",
            "primary_key_hash_algorithm": "pg_jsonb_pk_object_text_sha256/v1",
            "tables": tables,
            "foreign_keys": [fk],
            "triggers": [],
            "auth": {"core": {"user_count": 0, "identity_count": 0, "users_sha256": h("u"),
                               "identities_sha256": h("i"), "identity_contract": "rc19-auth-core-identity/v1"},
                     "runtime": {"sessions": 0, "refresh_tokens": 0, "mfa_claims": 0,
                         "session_policy": "fresh_login_required_no_session_copy",
                         "acceptance": {"target_password_login_pass": True,
                             "old_source_session_denied": True,
                             "fresh_login_test_sha256": h("login"),
                             "old_source_session_fingerprint_sha256": h("source-session")}}},
            "storage": {"bucket_settings_sha256": h("b"), "policies_sha256": h("p"),
                        "objects": [], "owner_exception_key_sha256": None,
                        "owner_exception_source_fingerprint_sha256": None},
            "cron": {"jobs": jobs, "running_jobs": 0,
                     "drain_evidence_sha256": h("source-cron-drained" if source else "target-cron-empty")},
            "sequences": [{"name": "public.parent_id_seq", "last_value": sequence_last,
                           "table_max_value": 2 if source else 3,
                           "increment_by": 1, "cycle": False, "is_called": True,
                           "min_value": 1, "max_value": 9223372036854775807,
                           "data_type": "bigint", "owned_table": "public.parent",
                           "owned_column": "id"}],
        }

    def make_package(self):
        # Source state is built from the intended final images, independent of target tables.
        source_tables = {
            "parent": {"pk_columns": ["id"], "rows": [
                self.fingerprints("parent")[0],
                {"pk_sha256": self.db_hash("{\"id\": 2}"), "row_sha256": self.db_hash("{\"id\": 2, \"label\": \"new\"}")},
            ]},
            "child": {"pk_columns": ["id"], "rows": [
                {"pk_sha256": self.db_hash("{\"id\": 10}"), "row_sha256": self.db_hash("{\"id\": 10, \"parent_id\": 1, \"value\": \"updated\"}")},
                {"pk_sha256": self.db_hash("{\"id\": 11}"), "row_sha256": self.db_hash("{\"id\": 11, \"parent_id\": 2, \"value\": \"new-child\"}")},
            ]},
        }
        target_tables = {
            "parent": {"pk_columns": ["id"], "rows": self.fingerprints("parent")},
            "child": {"pk_columns": ["id"], "rows": self.fingerprints("child")},
        }
        # Replace the generic schema names with the planner's qualified form.
        source_tables = {"public." + k: v for k, v in source_tables.items()}
        target_tables = {"public." + k: v for k, v in target_tables.items()}
        src_jobs = [
            {"name": "rc19-expire-unapproved-swaps", "schedule": "* * * * *", "active": False,
             "command_sha256": h("1"), "definition_sha256": h("job-1")},
            {"name": "refresh-automatic-shift-statuses", "schedule": "* * * * *", "active": False,
             "command_sha256": h("2"), "definition_sha256": h("job-2")},
        ]
        source = self.manifest("egdjnpmoasarrttvhgds", source_tables, source=True, sequence_last=8, jobs=src_jobs)
        target = self.manifest("eabriaizfbxilgtmtrca", target_tables, source=False, sequence_last=2, jobs=[])
        plan = build_final_delta_plan(source, target)
        self.assertEqual(plan["status"], "DRY_RUN_COMPLETE")
        self.assertEqual(plan["blockers"], [])

        source_rows = {
            "public.parent": [{"id": 1, "label": "keep"}, {"id": 2, "label": "new"}],
            "public.child": [{"id": 10, "parent_id": 1, "value": "updated"},
                             {"id": 11, "parent_id": 2, "value": "new-child"}],
        }
        target_rows = {"public.parent": self.rows("parent"), "public.child": self.rows("child")}
        bundles = []
        for operation in plan["apply_order"]:
            table = operation["table"]
            pk = operation["pk_sha256"]
            keys = source_rows[table] if operation["operation"] in {"INSERT", "UPDATE"} else target_rows[table]
            values = next(row for row in keys if self.db_hash(json.dumps({"id": row["id"]}, sort_keys=True,
                                                                         separators=(",", ":"))) == pk)
            bundles.append({
                **{key: operation.get(key) for key in ("operation", "table", "pk_sha256", "before_row_sha256", "after_row_sha256")},
                "pk_columns": operation["pk_columns"],
                "pk_values": {"id": values["id"]},
                "after_row": next((row for row in source_rows[table] if row["id"] == values["id"]), None)
                if operation["operation"] != "DELETE" else None,
            })
        raw_plan = json.dumps(plan, indent=2, sort_keys=True).encode("utf-8")
        plan_digest = hashlib.sha256(raw_plan).hexdigest()
        bundle = {
            "artifact_version": BUNDLE_VERSION,
            "source_ref": "egdjnpmoasarrttvhgds", "target_ref": "eabriaizfbxilgtmtrca",
            "plan_sha256": plan_digest,
            "source_freeze": {"enabled": True, "manifest_sha256": plan["source_manifest_sha256"],
                              "auth_storage_integrations_drained": True, "sequence_calls_blocked": True},
            "target_freeze": {"enabled": True, "manifest_sha256": plan["target_manifest_sha256"],
                              "auth_storage_integrations_drained": True, "sequence_calls_blocked": True},
            "operations": bundles, "preserved_rows": [],
            "sequences": [{"name": "public.parent_id_seq", "set_value": 8,
                           "owned_table": "public.parent", "owned_column": "id",
                           "is_called": True, "increment_by": 1, "min_value": 1,
                           "max_value": 9223372036854775807, "data_type": "bigint", "cycle": False}],
        }
        plan_path = HERE / (".local-apply-test-plan-" + self.database + ".json")
        plan_path.write_bytes(raw_plan)
        self.addCleanup(lambda: plan_path.unlink(missing_ok=True))
        return plan, bundle, plan_digest

    def db_hash(self, text: str) -> str:
        query = "SELECT encode(digest(convert_to(" + "'" + text.replace("'", "''") + "'::jsonb::text,'UTF8'),'sha256'),'hex')"
        return self.psql(query).stdout.strip()

    def test_apply_atomic_fk_order_sequences_and_idempotent_retry(self):
        plan, bundle, digest = self.make_package()
        bundle_raw = json.dumps(bundle, sort_keys=True, separators=(",", ":")).encode()
        validate_bundle(plan, bundle, plan_digest=digest, approved_plan_digest=digest,
                        bundle_digest=hashlib.sha256(bundle_raw).hexdigest(),
                        approved_bundle_digest=hashlib.sha256(bundle_raw).hexdigest(),
                        allow_local_fixture=True)
        result = apply_bundle(plan, bundle, env=self.env, local_test=True)
        self.assertEqual(result["status"], "DATA_TRANSACTION_COMMITTED")
        self.assertEqual(self.rows("parent"), [{"id": 1, "label": "keep"}, {"id": 2, "label": "new"}])
        self.assertEqual(self.rows("child"), [{"id": 10, "parent_id": 1, "value": "updated"},
                                                {"id": 11, "parent_id": 2, "value": "new-child"}])
        self.assertEqual(self.psql("SELECT last_value FROM public.parent_id_seq").stdout.strip(), "8")
        retry = apply_bundle(plan, bundle, env=self.env, local_test=True)
        self.assertEqual(retry["status"], "DATA_TRANSACTION_COMMITTED")
        self.assertEqual(self.psql("SELECT count(*) FROM public.child WHERE id=11").stdout.strip(), "1")
        self.assertEqual(self.psql("SELECT last_value FROM public.parent_id_seq").stdout.strip(), "8")

    def test_sequence_failure_after_commit_resumes_without_replaying_rows(self):
        plan, bundle, _ = self.make_package()
        original_run = subprocess.run
        failed_once = False

        def fail_sequence_adjustment_once(command, *args, **kwargs):
            nonlocal failed_once
            if not failed_once and "-c" in command:
                sql = command[command.index("-c") + 1]
                if "setval(" in sql:
                    failed_once = True
                    return subprocess.CompletedProcess(command, 1, "", "ERROR: injected local test failure\\nSQL state: XX000")
            return original_run(command, *args, **kwargs)

        with patch("sg06_final_delta_apply.subprocess.run", side_effect=fail_sequence_adjustment_once):
            with self.assertRaisesRegex(ApplyError, "DATA_COMMITTED_SEQUENCE_ADJUSTMENT_FAILED:SQLSTATE=XX000"):
                apply_bundle(plan, bundle, env=self.env, local_test=True)
        self.assertTrue(failed_once)
        self.assertEqual(self.rows("parent"), [{"id": 1, "label": "keep"}, {"id": 2, "label": "new"}])
        self.assertEqual(self.rows("child"), [{"id": 10, "parent_id": 1, "value": "updated"},
                                                {"id": 11, "parent_id": 2, "value": "new-child"}])
        self.assertEqual(self.psql("SELECT last_value FROM public.parent_id_seq").stdout.strip(), "2")

        retry = apply_bundle(plan, bundle, env=self.env, local_test=True)
        self.assertEqual(retry["status"], "DATA_TRANSACTION_COMMITTED")
        self.assertEqual(self.psql("SELECT count(*) FROM public.child WHERE id=11").stdout.strip(), "1")
        self.assertEqual(self.psql("SELECT last_value FROM public.parent_id_seq").stdout.strip(), "8")

    def test_invalid_fk_payload_rolls_back_the_entire_delta(self):
        plan, bundle, digest = self.make_package()
        child_insert = next(op for op in bundle["operations"]
                            if op["table"] == "public.child" and op["operation"] == "INSERT")
        child_insert["after_row"]["parent_id"] = 999999
        raw = json.dumps(bundle, sort_keys=True, separators=(",", ":")).encode()
        validate_bundle(plan, bundle, plan_digest=digest, approved_plan_digest=digest,
                        bundle_digest=hashlib.sha256(raw).hexdigest(),
                        approved_bundle_digest=hashlib.sha256(raw).hexdigest(),
                        allow_local_fixture=True)
        with self.assertRaisesRegex(ApplyError, "DELTA_TRANSACTION_FAILED:SQLSTATE=23503"):
            apply_bundle(plan, bundle, env=self.env, local_test=True)
        self.assertEqual(self.psql("SELECT string_agg(id::text,',' ORDER BY id) FROM public.parent").stdout.strip(), "1,3")
        self.assertEqual(self.psql("SELECT string_agg(id::text,',' ORDER BY id) FROM public.child").stdout.strip(), "10,12")

    def test_changed_target_row_refuses_stale_plan_without_writes(self):
        plan, bundle, _ = self.make_package()
        self.psql("UPDATE public.child SET value='concurrent-change' WHERE id=10")
        with self.assertRaisesRegex(ApplyError, "DELTA_TRANSACTION_FAILED:SQLSTATE=40001"):
            apply_bundle(plan, bundle, env=self.env, local_test=True)
        self.assertEqual(self.psql("SELECT count(*) FROM public.parent WHERE id=2").stdout.strip(), "0")
        self.assertEqual(self.psql("SELECT value FROM public.child WHERE id=10").stdout.strip(), "concurrent-change")

    def test_inflight_writer_is_drained_then_delta_refuses_stale_snapshot(self):
        plan, bundle, _ = self.make_package()
        writer_env = dict(self.env, PGAPPNAME="rc19_delta_concurrent_writer_test")
        writer = subprocess.Popen(
            ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], env=writer_env,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        )
        self.assertIsNotNone(writer.stdin)
        writer.stdin.write("BEGIN; UPDATE public.child SET value='concurrent-change' WHERE id=10; SELECT pg_sleep(2); COMMIT;\n")
        writer.stdin.close()
        writer.stdin = None
        try:
            for _ in range(100):
                active = self.psql("""
SELECT EXISTS (
  SELECT 1 FROM pg_catalog.pg_stat_activity
  WHERE application_name='rc19_delta_concurrent_writer_test'
    AND state='active' AND query LIKE '%pg_sleep(2)%'
)
""").stdout.strip()
                if active == "t":
                    break
                time.sleep(0.03)
            else:
                self.fail("concurrent writer did not reach its held-transaction marker")

            with self.assertRaisesRegex(ApplyError, "DELTA_TRANSACTION_FAILED:SQLSTATE=40001"):
                apply_bundle(plan, bundle, env=self.env, local_test=True)
        finally:
            _, writer_error = writer.communicate(timeout=10)
            if writer.returncode != 0:
                self.fail("concurrent writer failed: " + " ".join(
                    line for line in writer_error.splitlines() if "SQL state:" in line or "ERROR:" in line
                ))

        self.assertEqual(self.psql("SELECT count(*) FROM public.parent WHERE id=2").stdout.strip(), "0")
        self.assertEqual(self.psql("SELECT value FROM public.child WHERE id=10").stdout.strip(), "concurrent-change")

    def test_target_identity_and_freeze_are_mandatory(self):
        plan, bundle, _ = self.make_package()
        wrong = dict(self.env, PGUSER="postgres.wrongproject")
        with self.assertRaisesRegex(ApplyError, "LOCAL_TEST_IDENTITY_INVALID"):
            apply_bundle(plan, bundle, env=wrong, local_test=True)
        self.psql("SELECT * FROM private.set_rc19_cutover_write_freeze(false)")
        with self.assertRaisesRegex(ApplyError, "TARGET_RESTORE_MARKER_OR_FREEZE_MISSING"):
            apply_bundle(plan, bundle, env=self.env, local_test=True)


if __name__ == "__main__":
    unittest.main()
