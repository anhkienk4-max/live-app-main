import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { evaluateOriginalD06, reconcileOriginalD06 } from '../scripts/rc19-w4-d06-criterion-evidence.mjs'

// Regression inputs are retained actual authenticated hosted evidence, not
// synthetic outcomes. Unit results do not count as a new acceptance execution.
const retained = JSON.parse(readFileSync(new URL('./fixtures/rc19-w4-d06-hosted-46474929496.json', import.meta.url)))
const expected = { application_sha: 'dd1248be3bcc8198994e38f52023f0ab2a134fb5', runtime_marker: 'RC19_W4_APPLICATION_46474929496_1' }
const copy = () => structuredClone(retained.report)

test('D06 original criterion is proven by retained browser and independent PostgreSQL evidence', () => {
  const report = copy(), d07 = structuredClone(report.business_cases.find(c => c.case_id === 'D07'))
  const beforeStatus = report.status
  assert.equal(reconcileOriginalD06(report, expected).status, 'PASS')
  assert.equal(report.business_cases.find(c => c.case_id === 'D06').status, 'pass')
  assert.deepEqual(report.business_cases.find(c => c.case_id === 'D07'), d07)
  assert.equal(report.status, beforeStatus)
  assert.equal(report.status, 'BLOCKED')
  assert.equal(report.cases.filter(c => c.case_id === 'D06').length, 1)
  assert.equal(report.cases.find(c => c.case_id === 'D06').status, 'PASS')
  assert.equal(report.business_cases.find(c => c.case_id === 'D06').actor.business_user_id, '0f9efb59-ccf8-4e14-bb40-b3b62de3889b')
})

const invalid: Array<[string, (report: ReturnType<typeof copy>) => void]> = [
  ['SHA mismatch', r => { r.application_sha = 'a'.repeat(40) }],
  ['runtime mismatch', r => { r.runtime_database_marker = 'RC19_W4_APPLICATION_1_1' }],
  ['database binding missing', r => { r.database_binding.application_target_match = false }],
  ['unmapped actor', r => { r.synthetic_users.admin.canonical_business_user_mapping = false }],
  ['zero browser interaction', r => { r.browser_cases[0].browser_interaction.interaction_count = 0 }],
  ['missing readback', r => { delete r.browser_cases[0].database_readback }],
  ['identity mismatch', r => { r.browser_cases[0].database_readback.fixture_identity.version = 2 }],
  ['wrong segment', r => { r.fixture_manifest.browser_fixture_manifest.staffing_segment_id = 'a'.repeat(36) }],
  ['unproved delayed save', r => { delete r.browser_cases[0].actor.fixture_identity.async_response_checks }],
  ['reused retry key', r => { const a = r.browser_cases[0].actor.fixture_identity.async_response_checks; a.late_submit_idempotency_key = a.late_save_idempotency_key }],
  ['browser retry after failure', r => { r.browser_cases[0].evidence_attempts[0].attempt = 1 }],
  ['missing observation', r => { r.browser_cases[0].evidence_attempts[0].observation_present = false }],
  ['backend CAS denial missing', r => { r.cases[0].actual.stale_write = null }],
  ['negative authorization missing', r => { r.cases[0].negative_authorization.passed = false }],
  ['fresh relogin missing', r => { r.cases[0].actual.diagnostics.fresh_session = false }],
  ['wrong shift denial missing', r => { r.cases[0].actual.diagnostics.wrong_shift_denial = null }],
  ['duplicate browser result', r => { r.browser_cases.push(structuredClone(r.browser_cases[0])) }],
]
for (const [name, mutate] of invalid) test('D06 stays blocked: ' + name, () => {
  const report = copy(); mutate(report)
  const before = structuredClone(report)
  assert.equal(evaluateOriginalD06(report, expected).status, 'BLOCKED')
  assert.equal(reconcileOriginalD06(report, expected).status, 'BLOCKED')
  assert.deepEqual(report, before)
})
test('an original business failure or changed criterion cannot be silently promoted', () => {
  for (const key of ['status', 'source_criteria']) {
    const report = copy(), d06 = report.business_cases.find(c => c.case_id === 'D06')
    if (key === 'status') d06.status = 'fail'
    else d06.source_criteria[0].criterion = 'different criterion'
    const before = structuredClone(report)
    assert.equal(reconcileOriginalD06(report, expected).status, 'BLOCKED')
    assert.deepEqual(report, before)
  }
})
