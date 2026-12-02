import test from 'node:test'
import assert from 'node:assert/strict'
import { assessCombinedEvidence, COMBINED_STAGES } from '../scripts/rc19-w4-combined-evidence.mjs'
import { combinedEndpointSeconds } from './rc19-w4-combined-strict-temporal-pass-swap.mjs'
import { readFileSync } from 'node:fs'

function complete() {
  const application_sha = 'a'.repeat(40)
  const runtime_marker = 'RC19_W4_APPLICATION_123_1'
  const fixture = { shift_id: 'shift', segment_id: 'segment', assignment_id: 'assignment', actor_id: 'actor', brand_id: 'brand', agency_id: 'agency' }
  const stages = Object.fromEntries(COMBINED_STAGES.map(stage => [stage, {
    status: 'PASS', fixture: { ...fixture }, application_sha, runtime_marker,
    authenticated_api: { passed: true }, database_readback: { passed: true },
  }]))
  const passOperation = (action, key, response) => ({
    actor_id: 'actor',
    request: { action, idempotency_key: key, request_id: 'request', payload: { segment_id: 'segment' } },
    response,
    receipt: { id: 'receipt-' + action, actor_id: 'actor', action, idempotency_key: key, request_id: 'request',
      request_payload: { segment_id: 'segment' }, response },
  })
  stages.pass_swap.pass_swap = {
    operations: [
      passOperation('create', '11111111-1111-4111-8111-111111111111', { status: 'pending' }),
      passOperation('approve', '22222222-2222-4222-8222-222222222222', { status: 'completed' }),
    ],
    same_key_replay_original: true,
    same_key_replay_readback: true,
    same_key_replay_response: { status: 'completed' },
    concurrent_waiters: 2,
    concurrent_winners: 1,
    history_sha256_before: 'b'.repeat(64),
    history_sha256_after: 'b'.repeat(64),
    downstream_readback: { assignment_id: 'assignment', segment_id: 'segment', independent_postgres: true, persisted: true },
  }
  stages.storage.storage = {
    provider_scope: 'actual_google_drive', synthetic_adapter: false, provider: 'google_drive',
    provider_file_id: 'drive-file-1', provider_parent_id: 'drive-parent-1', size_bytes: 12,
    checksum_sha256: 'c'.repeat(64), authenticated_upload: true,
    provider_readback: { id: 'drive-file-1', parent_id: 'drive-parent-1', size_bytes: 12,
      checksum_sha256: 'c'.repeat(64), authenticated_readback: true },
    database_artifact_reference: { shift_id: 'shift', segment_id: 'segment', provider_file_id: 'drive-file-1',
      provider_parent_id: 'drive-parent-1', checksum_sha256: 'c'.repeat(64), independent_postgres: true },
  }
  stages.reporting.reporting = {
    revision_id: 'revision-1', artifact_reference_id: 'artifact-reference-1',
    immutable_revision_readback: { before_sha256: 'd'.repeat(64), after_sha256: 'd'.repeat(64) },
    artifact_reference_readback: { revision_id: 'revision-1', artifact_reference_id: 'artifact-reference-1', independent_postgres: true },
  }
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

test('PASS/Swap requires actor-bound receipts, retry, concurrency, segment readback and immutable history', () => {
  const input = complete()
  input.stages.pass_swap.pass_swap.operations[0].receipt.request_payload.segment_id = 'other-segment'
  input.stages.pass_swap.pass_swap.same_key_replay_original = false
  input.stages.pass_swap.pass_swap.same_key_replay_readback = false
  input.stages.pass_swap.pass_swap.downstream_readback.assignment_id = 'other-assignment'
  const result = assessCombinedEvidence(input)
  assert.equal(result.status, 'FAIL')
  assert.ok(result.errors.includes('PASS_SWAP_RECEIPT_BINDING_MISMATCH'))
  assert.ok(result.errors.includes('PASS_SWAP_RETRY_CONCURRENCY_OR_HISTORY_UNPROVEN'))
  assert.ok(result.errors.includes('PASS_SWAP_DOWNSTREAM_SEGMENT_READBACK_MISMATCH'))
})

test('synthetic Storage and unlinked report artifacts cannot satisfy strict Combined acceptance', () => {
  const input = complete()
  input.stages.storage.storage.provider_scope = 'synthetic_adapter_not_G11'
  input.stages.storage.storage.synthetic_adapter = true
  input.stages.reporting.reporting.artifact_reference_readback.revision_id = 'other-revision'
  const result = assessCombinedEvidence(input)
  assert.equal(result.status, 'FAIL')
  assert.equal(result.stages.storage, 'BLOCKED')
  assert.ok(result.errors.includes('REPORT_REVISION_ARTIFACT_REFERENCE_UNPROVEN'))
})

test('missing criteria remain NOT RUN and synthetic provider evidence remains BLOCKED', () => {
  const input = complete()
  delete input.stages.pass_swap.pass_swap
  input.stages.storage.storage.provider_scope = 'synthetic_adapter_not_G11'
  input.stages.storage.storage.synthetic_adapter = true
  const result = assessCombinedEvidence(input)
  assert.equal(result.status, 'BLOCKED')
  assert.equal(result.stages.pass_swap, 'NOT RUN')
  assert.equal(result.stages.storage, 'BLOCKED')
  assert.equal(result.deltas.B, 'NOT RUN')
  assert.equal(result.deltas.C, 'BLOCKED')
  assert.deepEqual(result.errors, [])
})


test('strict temporal payable seconds use measured endpoints instead of a fixed two-hour fixture', () => {
  const start = '2026-12-02T01:00:00.900Z'
  assert.equal(combinedEndpointSeconds(start, '2026-12-02T03:00:01.100Z'), 7201)
  assert.equal(combinedEndpointSeconds(start, '2026-12-02T03:00:03.900Z'), 7203)
  assert.equal(combinedEndpointSeconds('2026-12-02T01:00:00Z', '2026-12-02T03:00:00Z'), 7200)
  assert.equal(combinedEndpointSeconds('2026-12-02T01:00:00.999Z', '2026-12-02T01:00:01.001Z'), 1)
  assert.throws(() => combinedEndpointSeconds(start, 'invalid'), /COMBINED_ENDPOINT_INTERVAL_INVALID/u)
  assert.throws(() => combinedEndpointSeconds(start, start), /COMBINED_ENDPOINT_INTERVAL_INVALID/u)
})

test('strict real clock minimum and independently verified payroll expectations remain separate', () => {
  const probe = readFileSync(new URL('./rc19-w4-combined-hosted-probe.integration.mjs', import.meta.url), 'utf8')
  assert.match(probe, /Date\.parse\(actualEndAt\) - Date\.parse\(actualStartAt\) >= 7200_000/u)
  assert.match(probe, /actualWorkedSeconds = combinedEndpointSeconds\(actualStartAt, actualEndAt\)/u)
  assert.match(probe, /\[30,30,actualWorkedSeconds\]/u)
  assert.match(probe, /COMBINED_OWN_ACTUAL_IDENTITY_MISMATCH/u)
  assert.match(probe, /expected_worked_seconds:actualWorkedSeconds\+60/u)
  assert.match(probe, /expected_net_vnd:\(actualWorkedSeconds\+60\)\*100/u)
  assert.match(probe, /expectedOwnSeconds:temporalClosureRequested\?actualWorkedSeconds\+60:actualWorkedSeconds/u)
  assert.match(probe, /assert\.equal\(row\.worked_seconds, actualWorkedSeconds,/u)
  assert.match(probe, /assert\.equal\(line\.actual_seconds, actualRow\.worked_seconds\)/u)
})
