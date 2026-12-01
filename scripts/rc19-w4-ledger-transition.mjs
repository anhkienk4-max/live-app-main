import assert from 'node:assert/strict'

// The DB returns hashes, not the stored SQL or arbitrary receipt metadata.
// Include array dimensions: JSON serialization alone loses PostgreSQL lower bounds.
export const LEDGER_SNAPSHOT_SQL = `SELECT coalesce(jsonb_agg(jsonb_build_object(
  'version', m.version,
  'name', m.name,
  'statement_count', coalesce(cardinality(m.statements), 0),
  'statements_nonempty', coalesce(cardinality(m.statements) > 0 AND array_ndims(m.statements) = 1
    AND NOT EXISTS (SELECT 1 FROM unnest(m.statements) AS s(statement) WHERE statement IS NULL OR btrim(statement, E' \\t\\n\\r') = ''), false),
  'statement_array_dims', array_dims(m.statements),
  'statement_array_json_sha256', encode(sha256(convert_to(coalesce(array_to_json(m.statements)::text, 'null'), 'UTF8')), 'hex'),
  'receipt_md5', md5(coalesce(m.name, '') || '|' || coalesce(array_to_string(m.statements, E'\\n'), '')),
  'receipt_sha256', encode(sha256(convert_to(jsonb_build_object('row', to_jsonb(m), 'statement_array_dims', array_dims(m.statements))::text, 'UTF8')), 'hex')
) ORDER BY m.version), '[]'::jsonb)::text FROM supabase_migrations.schema_migrations m;`

export function parseLedgerSnapshot(raw) {
  const rows = JSON.parse(raw)
  assert.ok(Array.isArray(rows), 'LEDGER_SNAPSHOT_INVALID')
  const seen = new Set()
  for (const row of rows) {
    assert.ok(row && typeof row === 'object' && !Array.isArray(row), 'LEDGER_ROW_INVALID')
    assert.match(row.version, /^\d{14}$/u, 'LEDGER_VERSION_INVALID')
    assert.ok(!seen.has(row.version), 'LEDGER_VERSION_DUPLICATE')
    seen.add(row.version)
    assert.ok(row.name === null || typeof row.name === 'string', 'LEDGER_NAME_INVALID')
    assert.ok(Number.isSafeInteger(row.statement_count) && row.statement_count >= 0, 'LEDGER_COUNT_INVALID')
    assert.ok(typeof row.statements_nonempty === 'boolean' && (!row.statements_nonempty || row.statement_count > 0), 'LEDGER_STATEMENTS_INVALID')
    assert.match(row.receipt_md5, /^[a-f0-9]{32}$/u, 'LEDGER_LEGACY_HASH_INVALID')
    assert.match(row.receipt_sha256, /^[a-f0-9]{64}$/u, 'LEDGER_HASH_INVALID')
  }
  return rows
}

export function verifyLedgerTransition(before, after, pendingFiles, dryRun) {
  const oldRows = parseLedgerSnapshot(JSON.stringify(before))
  const newRows = parseLedgerSnapshot(JSON.stringify(after))
  const post = new Map(newRows.map(row => [row.version, row]))
  const baseline = new Set(oldRows.map(row => row.version))
  const pending = new Map()
  for (const file of pendingFiles) {
    assert.match(file.version, /^\d{14}$/u, 'PENDING_VERSION_INVALID')
    assert.ok(!baseline.has(file.version) && !pending.has(file.version), 'PENDING_VERSION_COLLISION')
    assert.ok(typeof file.fileName === 'string' && file.fileName.startsWith(file.version + '_') && file.fileName.endsWith('.sql'), 'PENDING_FILENAME_INVALID')
    const name = file.fileName.slice(file.version.length + 1, -4)
    assert.ok(name && !/[/\\]/u.test(name), 'PENDING_FILENAME_INVALID')
    pending.set(file.version, name)
  }
  for (const row of oldRows) {
    assert.equal(post.get(row.version)?.receipt_sha256, row.receipt_sha256, 'HISTORICAL_RECEIPT_CHANGED:' + row.version)
  }
  const additions = newRows.filter(row => !baseline.has(row.version))
  if (dryRun) {
    assert.equal(additions.length, 0, 'DRY_RUN_LEDGER_MUTATED')
    return []
  }
  assert.equal(additions.length, pending.size, 'FORWARD_RECEIPT_COUNT_MISMATCH')
  for (const row of additions) {
    assert.ok(pending.has(row.version), 'UNEXPECTED_FORWARD_RECEIPT:' + row.version)
    assert.equal(row.name, pending.get(row.version), 'FORWARD_RECEIPT_NAME_MISMATCH:' + row.version)
    assert.ok(row.statement_count > 0 && row.statements_nonempty, 'FORWARD_RECEIPT_EMPTY:' + row.version)
    const expected = pendingFiles.find(file => file.version === row.version)
    if (expected.expected_statement_count !== undefined) {
      assert.equal(row.statement_count, expected.expected_statement_count, 'FORWARD_STATEMENT_COUNT_MISMATCH:' + row.version)
      assert.equal(row.statement_array_dims, expected.expected_statement_array_dims, 'FORWARD_STATEMENT_DIMENSIONS_MISMATCH:' + row.version)
      assert.equal(row.statement_array_json_sha256, expected.expected_statement_array_json_sha256, 'FORWARD_STATEMENT_CONTENT_MISMATCH:' + row.version)
    }
  }
  return additions
}

// Full historical mode must bind every pending file to reviewed official CLI
// serialization. Receipt equality and catalogue compatibility remain separate.
export function bindHistoricalSerialization(files, plan, proof, cliVersion) {
  assert.equal(proof.schema, 'rc19-w4-cli-serialization-source-proof/v1', 'CLI_SERIALIZATION_PROOF_INVALID')
  assert.equal(proof.scope, 'OFFICIAL_SOURCE_SERIALIZATION_ONLY')
  assert.equal(proof.cli_version, cliVersion, 'CLI_SERIALIZATION_VERSION_UNVERIFIED')
  assert.equal(proof.full_05_20, false)
  assert.equal(proof.production_authorized, false)
  assert.deepEqual(proof.forward.map(row => row.version), plan.files.map(row => row.version), 'CLI_SERIALIZATION_VERSION_SET_MISMATCH')
  assert.equal(files.length, plan.files.length)
  return files.map((file, i) => {
    const expected = proof.forward[i], source = plan.files[i]
    assert.equal(file.version, expected.version)
    assert.equal(file.sha256, expected.source_sha256, 'CLI_SERIALIZATION_SOURCE_DRIFT')
    assert.equal(expected.source_sha256, source.sha256, 'CLI_SERIALIZATION_SOURCE_DRIFT')
    assert.equal(expected.file, source.file)
    assert.ok(Number.isSafeInteger(expected.statement_count) && expected.statement_count > 0)
    assert.equal(expected.expected_array_dims, '[1:' + expected.statement_count + ']')
    assert.match(expected.statement_array_json_sha256, /^[a-f0-9]{64}$/u)
    return { ...file, expected_statement_count: expected.statement_count,
      expected_statement_array_dims: expected.expected_array_dims,
      expected_statement_array_json_sha256: expected.statement_array_json_sha256 }
  })
}
