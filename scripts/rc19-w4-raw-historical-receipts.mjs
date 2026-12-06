import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const OBSERVED_LEDGER = Object.freeze({ count: 117,
  legacy_sha256: '13c5db7b7e8d02c2eb30a8a78be12a06d62aabef96d0ced41315d3a7be3ddd3f' })
const hash = (algorithm, value) => createHash(algorithm).update(value, 'utf8').digest('hex')
const literal = value => "'" + value.replaceAll("'", "''") + "'"

export function receiptLegacyDigest(rows) {
  return hash('sha256', [...rows].sort((a,b) => a.version.localeCompare(b.version)).map(row =>
    `${row.version}|${row.name ?? '<NULL>'}|${row.statements === null ? '<NULL>' : hash('md5', row.statements.filter(x => x !== null).join('\n'))}`
  ).join('\n'))
}

export function validateRawHistoricalReceipts(document, expected = OBSERVED_LEDGER) {
  assert.equal(document.schema, 'rc19-w4-raw-historical-receipts/v1', 'RAW_RECEIPT_SCHEMA_REQUIRED')
  const rows = document.rows
  assert.ok(Array.isArray(rows) && rows.length === expected.count, 'RAW_RECEIPT_COUNT_MISMATCH')
  const versions = new Set()
  for (const row of rows) {
    assert.match(row.version, /^\d{14}$/u)
    assert.ok(!versions.has(row.version), 'RAW_RECEIPT_DUPLICATE_VERSION'); versions.add(row.version)
    assert.ok(Object.hasOwn(row,'name') && (row.name === null || typeof row.name === 'string'), 'RAW_RECEIPT_NAME_REQUIRED')
    assert.ok(Object.hasOwn(row,'statements') && (row.statements === null || Array.isArray(row.statements)), 'RAW_RECEIPT_STATEMENTS_REQUIRED')
    if (row.statements !== null) assert.ok(row.statements.every(s => s === null || typeof s === 'string'), 'RAW_RECEIPT_STATEMENT_INVALID')
    assert.ok(Object.hasOwn(row,'statement_array_dims'), 'RAW_RECEIPT_DIMENSIONS_REQUIRED')
    if (!row.statements?.length) assert.equal(row.statement_array_dims, null, 'RAW_RECEIPT_EMPTY_ARRAY_DIMENSIONS')
    else {
      const match = /^\[(-?\d+):(-?\d+)\]$/u.exec(row.statement_array_dims)
      assert.ok(match && Number.isSafeInteger(Number(match[1])) && Number.isSafeInteger(Number(match[2]))
        && Number(match[2])-Number(match[1])+1 === row.statements.length, 'RAW_RECEIPT_DIMENSIONS_INVALID')
    }
  }
  assert.equal(receiptLegacyDigest(rows), expected.legacy_sha256, 'RAW_RECEIPT_PRODUCTION_FINGERPRINT_MISMATCH')
  return [...rows].sort((a,b) => a.version.localeCompare(b.version))
}

export function rawHistoricalReceiptSql(document, expected = OBSERVED_LEDGER) {
  const rows = validateRawHistoricalReceipts(document, expected)
  return 'SET standard_conforming_strings=on;\n' + rows.map(row => {
    let statements = 'NULL::text[]'
    if (row.statements !== null) {
      if (!row.statements.length) statements = "'{}'::text[]"
      else {
        const elements = row.statements.map(s => s === null ? 'NULL' : '"'+s.replaceAll('\\','\\\\').replaceAll('"','\\"')+'"').join(',')
        statements = literal(row.statement_array_dims+'={'+elements+'}')+'::text[]'
      }
    }
    return `INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES (${literal(row.version)},${row.name === null ? 'NULL' : literal(row.name)},${statements});`
  }).join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Raw SQL is consumed via a captured subprocess pipe; never print to CI logs.
  try { process.stdout.write(rawHistoricalReceiptSql(JSON.parse(readFileSync(process.argv[2] === '-' ? 0 : process.argv[2], 'utf8')))) }
  catch { process.stderr.write('RAW_HISTORICAL_RECEIPTS_REJECTED\n'); process.exitCode = 1 }
}
