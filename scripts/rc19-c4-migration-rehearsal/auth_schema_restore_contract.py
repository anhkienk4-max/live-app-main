"""Read-only metadata contract for a marked disposable Auth schema restore."""
import hashlib
import json
import re

AUTH_CATALOG_SQL = """
select json_build_object(
  'versions', (select coalesce(json_agg(version order by version), '[]'::json) from auth.schema_migrations),
  'columns', (select coalesce(json_agg(row_to_json(c) order by c.table_name, c.ordinal_position), '[]'::json)
    from (select table_name, column_name, ordinal_position, data_type, udt_schema, udt_name,
      is_nullable, column_default, is_identity, identity_generation, is_generated, generation_expression,
      character_maximum_length, numeric_precision, numeric_scale, datetime_precision
      from information_schema.columns where table_schema = 'auth') c)
)::text;
"""


def capture_auth_catalog(query, database):
    return json.loads(query(AUTH_CATALOG_SQL, database).strip())


def verify_auth_restore(source_before, restored, source_after):
    for snapshot in (source_before, restored, source_after):
        versions = snapshot.get('versions')
        columns = snapshot.get('columns')
        if (not isinstance(versions, list) or not versions
                or any(not isinstance(v, str) or not re.fullmatch(r'00|[0-9]{14}', v) for v in versions)
                or len(set(versions)) != len(versions)):
            raise RuntimeError('AUTH_LEDGER_VERSION_SET_INVALID')
        if (not isinstance(columns, list) or not columns
                or any(not isinstance(c, dict) or not c.get('table_name') or not c.get('column_name') for c in columns)):
            raise RuntimeError('AUTH_COLUMN_INVENTORY_INVALID')
        keys = [(c['table_name'], c['column_name']) for c in columns]
        if len(set(keys)) != len(keys) or ('users', 'id') not in keys or ('schema_migrations', 'version') not in keys:
            raise RuntimeError('AUTH_COLUMN_INVENTORY_INVALID')
    if source_before != source_after:
        raise RuntimeError('AUTH_SOURCE_CHANGED_DURING_RESTORE')
    if source_before['versions'] != restored['versions']:
        raise RuntimeError('AUTH_MIGRATION_LEDGER_VERSION_MISMATCH')
    if source_before['columns'] != restored['columns']:
        raise RuntimeError('AUTH_SCHEMA_COLUMN_CONTRACT_MISMATCH')
    return {
        'scope': 'local_auth_source_metadata_parity_only',
        'version_count': len(restored['versions']),
        'column_count': len(restored['columns']),
        'metadata_sha256': hashlib.sha256(json.dumps(restored, sort_keys=True, separators=(',', ':')).encode()).hexdigest(),
        'production_auth_compatibility': 'NOT_VERIFIED',
    }
