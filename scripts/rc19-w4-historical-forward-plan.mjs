import assert from 'node:assert/strict'

// Consumes the existing offline-verified inventory, not a live DB attestation.
export function buildHistoricalForwardPlan(inventory) {
  assert.equal(inventory.schema, 'rc19-w4-historical-upgrade-inventory/v1')
  assert.equal(inventory.production_authorized, false)
  assert.equal(inventory.full_05_20, false)
  assert.equal(inventory.historical_upgrade, 'BLOCKED')
  const baseline = inventory.production_observation.versions
  const forward = inventory.forward
  const versions = forward.map(row => row.version)
  assert.equal(baseline.length, inventory.production_observation.production_receipts)
  assert.equal(new Set(baseline).size, baseline.length)
  assert.equal(new Set(versions).size, versions.length)
  assert.deepEqual(versions, [...versions].sort())
  assert.equal(forward.length, inventory.counts.forward)
  assert.equal(baseline.length + forward.length, inventory.counts.expected_ledger_after_forward_if_baseline_unchanged)
  const forbidden = new Set([...baseline, ...inventory.aliases, ...inventory.fresh_runtime.bridge_versions])
  const files = forward.map((row, index) => {
    assert.match(row.version, /^\d{14}$/u)
    assert.ok(row.version > inventory.production_observation.latest_receipt)
    assert.ok(!forbidden.has(row.version), 'HISTORICAL_PLAN_FORBIDDEN_VERSION')
    assert.match(row.file, /^supabase\/migrations\/\d{14}_[^/\\]+\.sql$/u)
    assert.equal(row.file.split('/').at(-1).slice(0, 14), row.version)
    assert.equal(row.execution_order, index + 1)
    assert.equal(row.previous_ordered_version, index ? forward[index - 1].version : null)
    assert.match(row.sha256, /^[a-f0-9]{64}$/u)
    assert.match(row.git_blob, /^[a-f0-9]{40}$/u)
    return { version: row.version, file: row.file, sha256: row.sha256, git_blob: row.git_blob }
  })
  return { status: 'OFFLINE_PLAN_ONLY', baseline_versions: [...baseline].sort(), files,
    expected_receipts: baseline.length + files.length, historical_upgrade: 'BLOCKED', production_authorized: false }
}

export function assertHistoricalRunnerCoverage(allowlist, plan) {
  const expected = plan.files.map(row => row.file.split('/').at(-1))
  assert.deepEqual(allowlist, expected, 'HISTORICAL_RUNNER_ALLOWLIST_INCOMPLETE_OR_CHANGED')
}

export function assertHistoricalBaselineVersions(ledger, plan) {
  const observed = ledger.map(row => row.version).sort()
  assert.deepEqual(observed, plan.baseline_versions, 'HISTORICAL_BASELINE_VERSION_SET_MISMATCH')
}


export function assertRetainedRuntimeSource(current, retained, runtime, pendingVersions = []) {
  assert.equal(new Set(current.map(row => row.version)).size, current.length)
  assert.equal(new Set(retained.map(row => row.version)).size, retained.length)
  assert.equal(runtime.canonical_receipts, retained.length, 'RETAINED_RUNTIME_SOURCE_COUNT_MISMATCH')
  assert.equal(runtime.total_receipts, retained.length + runtime.bridge_versions.length, 'RETAINED_RUNTIME_BRIDGE_COUNT_MISMATCH')
  for (const row of retained) assert.deepEqual(current.find(value => value.version === row.version), row, 'RETAINED_RUNTIME_MIGRATION_CHANGED')
  const prior = new Set(retained.map(row => row.version)), delta = current.filter(row => !prior.has(row.version))
  assert.deepEqual(delta.map(row => row.version), pendingVersions, 'UNDECLARED_SOURCE_RUNTIME_DELTA')
  const latest = retained.map(row => row.version).sort().at(-1)
  assert.ok(delta.every(row => row.version > latest), 'NON_FORWARD_SOURCE_RUNTIME_DELTA')
  return delta
}

// A retained aggregate digest is not a receipt-by-receipt proof. Explicitly
// compare every reported target, including official CLI, without rewriting
// the original evidence or treating an equal legacy digest as exact parity.
export function assessLegacyRehearsal(history) {
  const keys = ['rc19_w4_stepwise', 'rc19_w4_manifest', 'rc19_w4_preexisting_audit', 'rc19_w4_supabase_cli']
  const report = history.catalog_parity_across_stepwise_manifest_preexisting_cli
  assert.equal(history.baseline_production_receipt_count, 117, 'LEGACY_BASELINE_COUNT')
  assert.equal(history.total_receipts_after_cutover, 130, 'LEGACY_FORWARD_COUNT')
  assert.match(history.baseline_117_receipts_sha256, /^[a-f0-9]{64}$/u)
  assert.ok(report && typeof report === 'object', 'LEGACY_TARGETS_MISSING')
  assert.equal(typeof history.ledger_parity_match, 'boolean', 'LEGACY_PARITY_FLAG_INVALID')
  const digests = keys.map(key => {
    assert.ok(Object.hasOwn(report, key), 'LEGACY_TARGET_MISSING:' + key)
    const target = report[key]
    assert.equal(target.preserved_117_receipts, history.baseline_117_receipts_sha256, 'LEGACY_BASELINE_DIGEST_DRIFT:' + key)
    assert.match(target.receipts_130, /^[a-f0-9]{64}$/u)
    return target.receipts_130
  })
  const all_targets_legacy_digest_match = new Set(digests).size === 1
  return {
    all_targets_legacy_digest_match,
    reported_parity_contradiction: history.ledger_parity_match !== all_targets_legacy_digest_match,
    exact_receipt_equivalence: 'UNVERIFIED',
    historical_upgrade: 'BLOCKED',
    full_05_20: false,
    production_authorized: false,
  }
}

// Exact legacy projection used by the retained 117 -> 130 rehearsal and the
// Owner-supplied read-only observation (#80 comment 7320035110). Matching this
// diagnostic is necessary, never sufficient for full-row/catalog equivalence.
export const HISTORICAL_BASELINE_LEGACY_SQL = `SELECT encode(sha256(convert_to(
  btrim(string_agg(version || '|' || coalesce(name, '<NULL>') || '|' ||
    coalesce(md5(array_to_string(statements, E'\\n')), '<NULL>'), E'\\n' ORDER BY version), E' \\t\\n\\r'),
  'UTF8')), 'hex') FROM supabase_migrations.schema_migrations;`

export function assertHistoricalBaselineDigest(actual) {
  assert.match(actual, /^[a-f0-9]{64}$/u, 'HISTORICAL_BASELINE_DIGEST_INVALID')
  assert.equal(actual, '13c5db7b7e8d02c2eb30a8a78be12a06d62aabef96d0ced41315d3a7be3ddd3f',
    'HISTORICAL_BASELINE_RECEIPT_DIGEST_MISMATCH')
  return { legacy_digest_match: true, exact_receipt_equivalence: 'UNVERIFIED',
    historical_upgrade: 'BLOCKED', full_05_20: false, production_authorized: false }
}

// Production READ ONLY observation 2026-12-05T15:05:42Z. Full row JSON digest also
// matches the verified 03-Dec archive restore receipt. Array bounds and Auth
// metadata require an actual readback on the marked local restored baseline.
// No user rows or stored migration SQL are returned by this projection.
export const HISTORICAL_BASELINE_EXACT = Object.freeze({
  "receipts": 117,
  "latest": "20261111200000",
  "full_row_json_sha256": "672a6123339ffca04f6c5c218b006cab4fedc8f94920e768988a5815cd479954",
  "full_row_dims_sha256": "601d84a6800e7321ee2fa133dc311393e81d24b74779697f1e7f09a29956f8c2",
  "auth_versions_count": 85,
  "auth_versions_sha256": "f67922b2fb89d0cacfc0629b7b000197eede0f003eda2bc3fc8a65396c9d1754",
  "auth_column_count": 275,
  "auth_columns_sha256": "50be0f9651c62306b9004b2f788cd8316cdcde18ed1296e33a989171e2880051"
})
// Stable catalog deparsing and ordering across managed and restored PG17.
export const HISTORICAL_BASELINE_EXACT_PGOPTIONS = '-c search_path=pg_catalog -c TimeZone=UTC'
export const HISTORICAL_BASELINE_EXACT_SQL = `SELECT jsonb_build_object(
  'receipts', (SELECT count(*) FROM supabase_migrations.schema_migrations),
  'latest', (SELECT max(version) FROM supabase_migrations.schema_migrations),
  'full_row_json_sha256', (SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(m) ORDER BY version COLLATE "C")::text,'UTF8')),'hex') FROM supabase_migrations.schema_migrations m),
  'full_row_dims_sha256', (SELECT encode(sha256(convert_to(jsonb_agg(jsonb_build_object('row',to_jsonb(m),'statement_array_dims',array_dims(m.statements)) ORDER BY version COLLATE "C")::text,'UTF8')),'hex') FROM supabase_migrations.schema_migrations m),
  'auth_versions_count', (SELECT count(*) FROM auth.schema_migrations),
  'auth_versions_sha256', (SELECT encode(sha256(convert_to(jsonb_agg(version ORDER BY version COLLATE "C")::text,'UTF8')),'hex') FROM auth.schema_migrations),
  'auth_column_count', (SELECT count(*) FROM information_schema.columns WHERE table_schema='auth'),
  'auth_columns_sha256', (SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(c) ORDER BY c.table_name COLLATE "C",c.ordinal_position)::text,'UTF8')),'hex') FROM (SELECT table_name,column_name,ordinal_position,data_type,udt_schema,udt_name,is_nullable,column_default,is_identity,identity_generation,is_generated,generation_expression,character_maximum_length,numeric_precision,numeric_scale,datetime_precision FROM information_schema.columns WHERE table_schema='auth') c)
)::text;`

// Independently verified 05-Dec Production catalog: dropped physical slots
// oauth_clients.attnum=2 and saml_relay_states.attnum=6 shift 15 ordinals.
// Logical row_number() over surviving columns yields exactly the restored digest.
// This is an enumerated exact fingerprint, not a general ignore-ordinal rule.
export const HISTORICAL_AUTH_COMPACT_SHA256 = '493ed835670e21862a7dcba952d71269f36530c1c60fce478cd5b3f47e6514ac'
export function classifyHistoricalAuthLayout(hash) {
  if (hash === HISTORICAL_BASELINE_EXACT.auth_columns_sha256) return 'EXACT_PRODUCTION_PHYSICAL_LAYOUT'
  if (hash === HISTORICAL_AUTH_COMPACT_SHA256) return 'VERIFIED_DUMP_RESTORE_COMPACT_LAYOUT'
  return null
}

export function assertHistoricalExactBaseline(actual) {
  assert.ok(actual && typeof actual === 'object' && !Array.isArray(actual), 'HISTORICAL_EXACT_BASELINE_INVALID')
  for (const [key, expected] of Object.entries(HISTORICAL_BASELINE_EXACT)) {
    // Do not print actual catalog/row content on mismatch.
    const match = key === 'auth_columns_sha256' ? classifyHistoricalAuthLayout(actual[key]) !== null : actual[key] === expected
    if (!match) throw new Error('HISTORICAL_EXACT_BASELINE_MISMATCH:' + key)
  }
  return { full_row_and_array_bounds_match: true, auth_metadata_match: true,
    auth_metadata_layout: classifyHistoricalAuthLayout(actual.auth_columns_sha256),
    auth_physical_hash_match: actual.auth_columns_sha256 === HISTORICAL_BASELINE_EXACT.auth_columns_sha256,
    managed_auth_runtime_compatibility: 'NOT_VERIFIED', full_05_20: false, production_authorized: false }
}
