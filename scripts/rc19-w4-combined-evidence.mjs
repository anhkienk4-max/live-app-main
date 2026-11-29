import { isDeepStrictEqual } from 'node:util'

// This validates evidence emitted by actual runtime actions. It does not create
// fixtures or treat independently executed scenarios as one lifecycle.
export const COMBINED_STAGES = Object.freeze([
  'import', 'calendar', 'segments', 'assignment', 'attendance', 'actual_work',
  'approval', 'payroll', 'reporting', 'live_monitoring',
])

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
