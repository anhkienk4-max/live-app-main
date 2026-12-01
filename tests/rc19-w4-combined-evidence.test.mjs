import test from 'node:test'
import assert from 'node:assert/strict'
import { assessCombinedEvidence, COMBINED_STAGES } from '../scripts/rc19-w4-combined-evidence.mjs'

function complete() {
  const application_sha = 'a'.repeat(40)
  const runtime_marker = 'RC19_W4_APPLICATION_123_1'
  const fixture = { shift_id: 'shift', segment_id: 'segment', assignment_id: 'assignment', actor_id: 'actor', brand_id: 'brand', agency_id: 'agency' }
  const stages = Object.fromEntries(COMBINED_STAGES.map(stage => [stage, {
    status: 'PASS', fixture: { ...fixture }, application_sha, runtime_marker,
    authenticated_api: { passed: true }, database_readback: { passed: true },
  }]))
  return { schema: 'rc19-w4-combined-abcd/v1', application_sha, runtime_marker, fixture, stages,
    temporal: { actual_seconds: 900, payroll_seconds: 900, reporting_actual_seconds: 900, assignment_id: 'assignment', segment_id: 'segment' },
    negative_checks: Object.fromEntries(['role_scope', 'wrong_agency', 'wrong_brand', 'unauthorized_mutation', 'idempotency', 'duplicate_prevention', 'stale_version', 'rollback'].map(key => [key, true])) }
}

test('complete linked evidence passes only with matching identity and time', () => {
  assert.equal(assessCombinedEvidence(complete()).status, 'PASS')
})

test('evidence from a different fixture or runtime cannot be combined', () => {
  const input = complete()
  input.stages.attendance.fixture.assignment_id = 'other'
  input.stages.reporting.runtime_marker = 'RC19_W4_APPLICATION_999_1'
  const result = assessCombinedEvidence(input)
  assert.equal(result.status, 'FAIL')
  assert.equal(result.stages.attendance, 'FAIL')
  assert.equal(result.stages.reporting, 'FAIL')
})

test('missing payroll, negative checks and mismatched seconds cannot pass', () => {
  const input = complete()
  input.stages.payroll = { status: 'BLOCKED' }
  input.negative_checks.rollback = false
  input.temporal.payroll_seconds = 0
  const result = assessCombinedEvidence(input)
  assert.equal(result.status, 'FAIL')
  assert.equal(result.stages.payroll, 'BLOCKED')
  assert.ok(result.errors.includes('TEMPORAL_LINKAGE_UNPROVEN'))
  assert.ok(result.errors.includes('MISSING_CHECK_ROLLBACK'))
})
