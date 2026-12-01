import { isDeepStrictEqual } from 'node:util'

const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/u.test(value)
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value)
const readbackPassed = value => value?.status === 'passed' && value.matches_expected === true

// This evaluator consumes measured evidence; it never executes or manufactures a
// browser/DB assertion. Callers must supply the independently reviewed SHA/marker.
// Original #190 D06 is the draft persistence criterion, not all D-series workflow.
export function evaluateOriginalD06(report, expected) {
  const missing = []
  const require = (condition, code) => { if (!condition) missing.push(code) }
  require(sha(expected?.application_sha) && report?.application_sha === expected.application_sha, 'APPLICATION_SHA')
  require(/^RC19_W4_APPLICATION_\d+_\d+$/u.test(expected?.runtime_marker ?? '') && report?.runtime_database_marker === expected.runtime_marker, 'RUNTIME_MARKER')
  require(report?.schema === 'rc19-w4-application-acceptance/v2' && report.database_binding?.runtime_marker_match === true && report.database_binding?.application_target_match === true, 'DATABASE_BINDING')
  require(report?.next_app?.ready === true && report.next_app.readiness_http_status === 200 && report.next_app.authenticated_browser === true, 'NEXT_AUTHENTICATED')
  const browsers = report?.browser_cases?.filter(item => item.case_id === 'D06') ?? []
  const backends = report?.cases?.filter(item => item.case_id === 'operational-note-draft-submit-review-revisions') ?? []
  require(browsers.length === 1 && backends.length === 1, 'UNIQUE_EXECUTED_CASES')
  const browser = browsers[0], backend = backends[0]
  const actor = browser?.actor, identity = actor?.fixture_identity, fixture = report?.fixture_manifest?.browser_fixture_manifest
  const canonicalActor = Object.values(report?.synthetic_users ?? {}).find(value => value.auth_user_id === actor?.auth_user_id && value.business_user_id === actor?.business_user_id && value.role === actor?.role)
  require(uuid(actor?.auth_user_id) && uuid(actor?.business_user_id) && canonicalActor?.login === true && canonicalActor.canonical_business_user_mapping === true, 'ACTOR_MAPPING')
  require(fixture?.runtime_marker === expected?.runtime_marker && uuid(identity?.note_id) && uuid(identity?.staffing_segment_id) && identity?.shift_id === fixture?.shift_id && identity?.staffing_segment_id === fixture?.staffing_segment_id && identity?.author_id === actor?.business_user_id, 'EXACT_FIXTURE')
  require(identity?.version === 3 && identity?.workflow_state === 'submitted' && hash(identity?.original_note_sha256) && hash(identity?.edited_note_sha256) && identity?.original_note_sha256 !== identity?.edited_note_sha256, 'PERSISTED_DRAFT_EDIT_SUBMIT')
  require(browser?.status === 'PASS' && browser.browser_interaction?.status === 'PASS' && browser.browser_interaction.performed === true && browser.browser_interaction.authenticated === true && browser.browser_interaction.interaction_count > 0, 'AUTHENTICATED_INTERACTION')
  require(readbackPassed(browser?.database_readback) && isDeepStrictEqual(browser?.database_readback?.fixture_identity, identity), 'INDEPENDENT_POSTGRES_IDENTITY')
  const attempts = browser?.evidence_attempts ?? []
  require(attempts.length === 1 && attempts[0].attempt === 0 && attempts[0].result_status === 'passed' && attempts[0].observation_present === true && attempts[0].authenticated === true && attempts[0].actor?.auth_user_id === actor?.auth_user_id && attempts[0].actor?.business_user_id === actor?.business_user_id && attempts[0].successful_ui_actions > 0 && isDeepStrictEqual(attempts[0].fixture_identity, identity), 'UNRETRIED_BROWSER_OBSERVATION')
  const async = identity?.async_response_checks
  require(async && async.late_load_note_id === identity.note_id && async.late_save_note_id === identity.note_id && async.late_submit_note_id === identity.note_id && async.late_load_version === 1 && async.late_save_version === 2 && async.late_submit_version === 3 && uuid(async.late_save_idempotency_key) && uuid(async.late_submit_idempotency_key) && async.late_save_idempotency_key !== async.late_submit_idempotency_key && async.unsubmitted_text_sha256s?.length === 3 && async.unsubmitted_text_sha256s.every(hash) && new Set(async.unsubmitted_text_sha256s).size === 3, 'DELAYED_LOAD_SAVE_SUBMIT')
  const actual = backend?.actual, diagnostics = actual?.diagnostics
  require(backend?.status === 'PASS' && readbackPassed(backend.database_readback) && backend.negative_authorization?.tested === true && backend.negative_authorization.passed === true && actual?.rpc_code === 'DRAFT_EDIT_SUBMIT_REVIEW_OK' && actual.replayed === true && actual.stale_write === 'NOTE_VERSION_CONFLICT' && actual.revision_count === 4, 'BACKEND_REPLAY_CAS_AUTHORIZATION')
  require(diagnostics?.fresh_session === true && diagnostics.prior_session_cleared === true && diagnostics.shift_a_b_a_readback === true && diagnostics.wrong_shift_denial === 'NOTE_SHIFT_IMMUTABLE' && diagnostics.original_revision_count === 4 && diagnostics.other_draft_revision_count === 1 && diagnostics.exact_draft_rows === 2, 'FRESH_SESSION_AND_SHIFT_ISOLATION')
  return { criterion: 'draft_save_switch_reload_relogin_resume_edit_version_conflict', status: missing.length ? 'BLOCKED' : 'PASS', missing, browser, backend }
}

export function reconcileOriginalD06(report, expected) {
  const result = evaluateOriginalD06(report, expected)
  if (result.status !== 'PASS') return result
  const original = report.business_cases?.find(item => item.case_id === 'D06')
  if (!original || original.source_criteria?.length !== 1 || original.source_criteria[0].criterion !== result.criterion || original.status === 'fail') return { ...result, status: 'BLOCKED', missing: ['ORIGINAL_CRITERION_MISMATCH'] }
  Object.assign(original, {
    actor: result.browser.actor, actual: { backend: result.backend.actual, browser: { rpc_code: result.browser.actual.rpc_code, fixture_identity: result.browser.actor.fixture_identity } },
    database_readback: result.browser.database_readback, negative_authorization: result.backend.negative_authorization,
    browser_interaction: result.browser.browser_interaction, status: 'pass',
  })
  // Remove only the obsolete hardcoded placeholder. Retain all actual cases,
  // failures and other original criteria; overall strict acceptance stays open.
  report.cases = report.cases.filter(item => !(item.case_id === 'D06' && item.status === 'NOT RUN' && item.evidence_scope === 'No runtime case evidence.'))
  return result
}
