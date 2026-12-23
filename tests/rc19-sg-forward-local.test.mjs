import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { assertDryRun, assertLocalTarget, validatePlan } from '../scripts/rc19-recovery/sg-forward-local.mjs'

const contract = JSON.parse(readFileSync(new URL('../docs/rc19/RC19_D1F65C08_FORWARD_CONTRACT.json', import.meta.url)))
const readBlob = file => execFileSync('git', ['cat-file', 'blob', contract.forward.find(row => row.file === file).git_blob])

test('Singapore forward plan binds the five exact candidate blobs and dependency order', () => {
  const plan = validatePlan(contract.forward, readBlob)
  assert.equal(plan.length, 5)
  assert.throws(() => validatePlan([...contract.forward].reverse(), readBlob))
  assert.throws(() => validatePlan([{ ...contract.forward[0], sha256: '0'.repeat(64) }], readBlob))
  assert.throws(() => validatePlan([{ ...contract.forward[0], git_blob: '0'.repeat(40) }], readBlob))
})

test('local rehearsal rejects remote, credential-bearing and unmarked database URLs', () => {
  assertLocalTarget('postgresql://postgres@127.0.0.1:56200/rc19_forward_test_fixture?sslmode=disable')
  for (const url of [
    'postgresql://postgres@db.example.com/rc19_forward_test_fixture?sslmode=disable',
    'postgresql://postgres:password@127.0.0.1/rc19_forward_test_fixture?sslmode=disable',
    'postgresql://postgres@127.0.0.1/postgres?sslmode=disable',
    'postgresql://postgres@127.0.0.1/rc19_forward_test_fixture?sslmode=require',
  ]) assert.throws(() => assertLocalTarget(url))
})

test('dry-run accepts only the exact ordered five-file selection', () => {
  const lines = contract.forward.map(e => ' • ' + e.file)
  assertDryRun(lines.join('\n'), contract.forward)
  assert.throws(() => assertDryRun(lines.slice(1).join('\n'), contract.forward))
  assert.throws(() => assertDryRun([...lines, ' • 20261101000000_historical.sql'].join('\n'), contract.forward))
})

test('Bulk Staffing leaves transaction ownership to CLI 3.2.0', () => {
  const bytes = readBlob('20261216100000_rc19_w4_bulk_staffing_agency_candidates.sql')
  const sql = bytes.toString('utf8')
  assert.doesNotMatch(sql, /^\s*(?:BEGIN|COMMIT|ROLLBACK)\s*;/mu)
  assert.match(sql, /DO \$\$\s*BEGIN/u)
  assert.match(sql, /AS \$\$[\s\S]*?BEGIN/u)
  assert.equal(contract.forward.find(row => row.version === '20261216100000').statement_count, 7)
})
