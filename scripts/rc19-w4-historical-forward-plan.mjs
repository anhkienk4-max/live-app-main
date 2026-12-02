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
