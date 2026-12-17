import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { assertDryRun, assertLocalTarget, validatePlan } from '../scripts/rc19-recovery/sg-forward-local.mjs'

const contract = JSON.parse(readFileSync(new URL('../docs/rc19/RC19_D1F65C08_FORWARD_CONTRACT.json', import.meta.url)))
const readBlob = file => execFileSync('git', ['show', contract.candidate + ':supabase/migrations/' + file])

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
