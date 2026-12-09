import copy
import json
import unittest
from auth_schema_restore_contract import capture_auth_catalog, verify_auth_restore


def fixture():
    return {'versions': ['00', '20261116120000'], 'columns': [
        {'table_name': 'schema_migrations', 'column_name': 'version', 'data_type': 'character varying'},
        {'table_name': 'users', 'column_name': 'id', 'data_type': 'uuid', 'is_nullable': 'NO'},
        {'table_name': 'users', 'column_name': 'email', 'data_type': 'text', 'is_nullable': 'YES'},
    ]}


class RestoreContractTests(unittest.TestCase):
    def test_exact(self):
        a = fixture()
        result = verify_auth_restore(a, copy.deepcopy(a), copy.deepcopy(a))
        self.assertEqual(result['version_count'], 2)
        self.assertEqual(result['column_count'], 3)
        self.assertEqual(len(result['metadata_sha256']), 64)
        self.assertEqual(result['production_auth_compatibility'], 'NOT_VERIFIED')

    def test_same_count_different_version(self):
        a, b = fixture(), fixture()
        b['versions'][1] = '20261115120000'
        with self.assertRaisesRegex(RuntimeError, 'LEDGER_VERSION_MISMATCH'):
            verify_auth_restore(a, b, a)

    def test_column_missing(self):
        a, b = fixture(), fixture()
        b['columns'].pop()
        with self.assertRaisesRegex(RuntimeError, 'COLUMN_CONTRACT_MISMATCH'):
            verify_auth_restore(a, b, a)

    def test_type_change(self):
        a, b = fixture(), fixture()
        b['columns'][1]['data_type'] = 'text'
        with self.assertRaisesRegex(RuntimeError, 'COLUMN_CONTRACT_MISMATCH'):
            verify_auth_restore(a, b, a)

    def test_nullable_change(self):
        a, b = fixture(), fixture()
        b['columns'][1]['is_nullable'] = 'YES'
        with self.assertRaisesRegex(RuntimeError, 'COLUMN_CONTRACT_MISMATCH'):
            verify_auth_restore(a, b, a)

    def test_default_change(self):
        a, b = fixture(), fixture()
        b['columns'][1]['column_default'] = 'gen_random_uuid()'
        with self.assertRaisesRegex(RuntimeError, 'COLUMN_CONTRACT_MISMATCH'):
            verify_auth_restore(a, b, a)

    def test_duplicate_version(self):
        a = fixture()
        a['versions'].append(a['versions'][0])
        with self.assertRaisesRegex(RuntimeError, 'VERSION_SET_INVALID'):
            verify_auth_restore(a, a, a)

    def test_empty_version(self):
        a = fixture()
        a['versions'] = []
        with self.assertRaisesRegex(RuntimeError, 'VERSION_SET_INVALID'):
            verify_auth_restore(a, a, a)

    def test_invalid_version(self):
        a = fixture()
        a['versions'][1] = 'invalid'
        with self.assertRaisesRegex(RuntimeError, 'VERSION_SET_INVALID'):
            verify_auth_restore(a, a, a)

    def test_source_drift(self):
        a, b = fixture(), fixture()
        b['versions'].append('20261117120000')
        with self.assertRaisesRegex(RuntimeError, 'SOURCE_CHANGED'):
            verify_auth_restore(a, a, b)

    def test_missing_required_column(self):
        a = fixture()
        a['columns'].pop(1)
        with self.assertRaisesRegex(RuntimeError, 'COLUMN_INVENTORY_INVALID'):
            verify_auth_restore(a, a, a)

    def test_duplicate_column(self):
        a = fixture()
        a['columns'].append(a['columns'][0])
        with self.assertRaisesRegex(RuntimeError, 'COLUMN_INVENTORY_INVALID'):
            verify_auth_restore(a, a, a)

    def test_capture_uses_metadata_query(self):
        def read(sql, database):
            self.assertEqual(database, 'marked_fixture')
            self.assertIn('auth.schema_migrations', sql)
            self.assertIn('information_schema.columns', sql)
            self.assertNotIn('auth.users', sql)
            return json.dumps(fixture()) + '\n'
        self.assertEqual(capture_auth_catalog(read, 'marked_fixture'), fixture())


if __name__ == '__main__':
    unittest.main()
