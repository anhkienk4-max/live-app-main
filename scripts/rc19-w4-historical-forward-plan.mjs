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
