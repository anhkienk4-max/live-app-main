import { isDeepStrictEqual } from 'node:util'

// This validates evidence emitted by actual runtime actions. It does not create
// fixtures or treat independently executed scenarios as one lifecycle.
export const COMBINED_STAGES = Object.freeze([
  'import', 'calendar', 'segments', 'assignment', 'pass_swap', 'attendance', 'actual_work',
  'approval', 'payroll', 'reporting', 'storage', 'live_monitoring',
])

const isSha256 = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
const hasText = value => typeof value === 'string' && value.trim().length > 0

function validatePassSwapEvidence(item, fixture, fail) {
  const evidence = item?.pass_swap
  if (!evidence || !Array.isArray(evidence.operations) || evidence.operations.length < 2) {
    fail('PASS_SWAP_OPERATIONS_MISSING')
    return
  }
  for (const operation of evidence.operations) {
    const { request, response, receipt } = operation ?? {}
    if (!hasText(operation?.actor_id) || !request || !response || !receipt
      || !hasText(request.action) || !hasText(request.idempotency_key)
      || request.idempotency_key !== receipt.idempotency_key
      || operation.actor_id !== receipt.actor_id
      || request.action !== receipt.action
      || request.request_id !== receipt.request_id
      || !isDeepStrictEqual(request.payload, receipt.request_payload)
      || !isDeepStrictEqual(response, receipt.response)) {
      fail('PASS_SWAP_RECEIPT_BINDING_MISMATCH')
      break
    }
    if (!/^[0-9a-f-]{36}$/iu.test(request.idempotency_key)) {
      fail('PASS_SWAP_IDEMPOTENCY_KEY_NOT_UUID')
      break
    }
  }
  if (evidence.same_key_replay_original !== true
    || !Number.isInteger(evidence.concurrent_waiters) || evidence.concurrent_waiters < 2
    || evidence.concurrent_winners !== 1
    || !isSha256(evidence.history_sha256_before)
    || evidence.history_sha256_before !== evidence.history_sha256_after) {
    fail('PASS_SWAP_RETRY_CONCURRENCY_OR_HISTORY_UNPROVEN')
  }
  const downstream = evidence.downstream_readback
  if (!downstream || downstream.assignment_id !== fixture.assignment_id
    || downstream.segment_id !== fixture.segment_id || downstream.independent_postgres !== true
    || downstream.persisted === false) {
    fail('PASS_SWAP_DOWNSTREAM_SEGMENT_READBACK_MISMATCH')
  }
}

function validateStorageEvidence(item, fixture, fail) {
  const evidence = item?.storage
  const provider = evidence?.provider_readback
  const reference = evidence?.database_artifact_reference
  if (evidence?.provider_scope !== 'actual_google_drive'
    || evidence?.synthetic_adapter === true
    || evidence?.provider !== 'google_drive'
    || !hasText(evidence?.provider_file_id) || !hasText(evidence?.provider_parent_id)
    || !Number.isInteger(evidence?.size_bytes) || evidence.size_bytes < 1
    || !isSha256(evidence?.checksum_sha256)
    || evidence?.authenticated_upload !== true
    || !provider || provider.id !== evidence.provider_file_id
    || provider.parent_id !== evidence.provider_parent_id
    || provider.size_bytes !== evidence.size_bytes
    || provider.checksum_sha256 !== evidence.checksum_sha256
    || provider.authenticated_readback !== true
    || !reference || reference.shift_id !== fixture.shift_id
    || reference.segment_id !== fixture.segment_id
    || reference.provider_file_id !== evidence.provider_file_id
    || reference.provider_parent_id !== evidence.provider_parent_id
    || reference.checksum_sha256 !== evidence.checksum_sha256
    || reference.independent_postgres !== true) {
    fail('ACTUAL_STORAGE_PROVIDER_READBACK_UNPROVEN')
  }
}

export function assessCombinedEvidence(report) {
  const errors = []
  const fail = message => errors.push(message)
  if (report?.schema !== 'rc19-w4-combined-abcd/v1') fail('INVALID_SCHEMA')
  if (!/^[a-f0-9]{40}$/u.test(report?.application_sha ?? '')) fail('INVALID_APPLICATION_SHA')
  if (!/^RC19_W4_APPLICATION_\d+_\d+$/u.test(report?.runtime_marker ?? '')) fail('INVALID_RUNTIME_MARKER')
  const fixture = report?.fixture
  for (const key of ['shift_id', 'segment_id', 'assignment_id', 'actor_id', 'brand_id', 'agency_id']) {
    if (typeof fixture?.[key] !== 'string' || !fixture[key].trim()) fail(`MISSING_FIXTURE_${key.toUpperCase()}`)
  }
  const results = {}
  for (const stage of COMBINED_STAGES) {
    const item = report?.stages?.[stage]
    if (!item || item.status === 'NOT RUN' || item.status === 'BLOCKED') {
      results[stage] = item?.status === 'BLOCKED' ? 'BLOCKED' : 'NOT RUN'
      continue
    }
    const valid = item.status === 'PASS' && item.authenticated_api?.passed === true
      && item.database_readback?.passed === true
      && isDeepStrictEqual(item.fixture, fixture)
      && item.runtime_marker === report.runtime_marker && item.application_sha === report.application_sha
    results[stage] = valid ? 'PASS' : 'FAIL'
    if (!valid) fail(`INVALID_STAGE_${stage.toUpperCase()}`)
  }
  validatePassSwapEvidence(report?.stages?.pass_swap, fixture, fail)
  validateStorageEvidence(report?.stages?.storage, fixture, fail)
  const reportEvidence = report?.stages?.reporting?.reporting
  if (!hasText(reportEvidence?.revision_id) || !hasText(reportEvidence?.artifact_reference_id)
    || !reportEvidence?.immutable_revision_readback
    || reportEvidence.immutable_revision_readback.before_sha256 !== reportEvidence.immutable_revision_readback.after_sha256
    || !isSha256(reportEvidence.immutable_revision_readback.before_sha256)
    || reportEvidence.artifact_reference_readback?.revision_id !== reportEvidence.revision_id
    || reportEvidence.artifact_reference_readback?.artifact_reference_id !== reportEvidence.artifact_reference_id
    || reportEvidence.artifact_reference_readback?.independent_postgres !== true) {
    fail('REPORT_REVISION_ARTIFACT_REFERENCE_UNPROVEN')
  }
  const checks = ['role_scope', 'wrong_agency', 'wrong_brand', 'unauthorized_mutation',
    'idempotency', 'duplicate_prevention', 'stale_version', 'rollback']
  for (const check of checks) {
    if (report?.negative_checks?.[check] !== true) fail(`MISSING_CHECK_${check.toUpperCase()}`)
  }
  const temporal = report?.temporal
  if (!Number.isInteger(temporal?.actual_seconds) || temporal.actual_seconds <= 0
    || temporal.payroll_seconds !== temporal.actual_seconds
    || temporal.reporting_actual_seconds !== temporal.actual_seconds
    || temporal.assignment_id !== fixture?.assignment_id || temporal.segment_id !== fixture?.segment_id) {
    fail('TEMPORAL_LINKAGE_UNPROVEN')
  }
  const delta = {
    A: ['attendance', 'actual_work', 'approval', 'payroll'],
    B: ['import', 'calendar', 'segments', 'assignment'],
    C: ['live_monitoring'],
    D: ['approval', 'reporting'],
  }
  const deltas = Object.fromEntries(Object.entries(delta).map(([name, stages]) => [name,
    stages.every(stage => results[stage] === 'PASS') ? 'PASS'
      : stages.some(stage => results[stage] === 'FAIL') ? 'FAIL' : 'NOT RUN']))
  return { schema: 'rc19-w4-combined-assessment/v1', stages: results, deltas,
    status: errors.length ? 'FAIL' : Object.values(results).every(value => value === 'PASS') ? 'PASS' : 'NOT RUN', errors }
}
