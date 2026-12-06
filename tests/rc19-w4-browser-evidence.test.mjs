import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { classifyBrowserCase, classifyBrowserFailure, readCaseEvidence, readCaseEvidenceAttempts, BROWSER_CASE_EVIDENCE_ATTACHMENT, resolveBrowserAcceptanceGrep, correlateOriginalDScopedEvidence } from '../scripts/rc19-w4-browser-evidence.mjs'

const identity = {
  testId: 'spec-42', projectName: 'hosted-chromium', attempt: 0,
  runtimeMarker: 'disposable-pg17-abc', applicationSha: 'a'.repeat(40),
}

function resultFor(attempt, worker, caseId, fixtureIdentity) {
  const evidence = {
    schema: 'rc19-w4-browser-case-evidence/v1', test_id: identity.testId,
    project_name: identity.projectName, attempt, runtime_marker: identity.runtimeMarker,
    application_sha: identity.applicationSha, case_id: caseId, fixture_identity: fixtureIdentity,
    authenticated: true, auth_user_id: 'actor-1', business_user_id: 'actor-1', role: 'member',
    successful_ui_actions: 1, expected_routes: ['/calendar'], actual_routes: ['/calendar'],
    responses: [], status: 'passed', worker_marker: worker,
  }
  return { status: 'passed', retry: attempt, attachments: [{
    name: BROWSER_CASE_EVIDENCE_ATTACHMENT, contentType: 'application/json',
    // Playwright's JSON reporter serializes Buffer attachment bodies as base64.
    body: Buffer.from(JSON.stringify(evidence)).toString('base64'),
  }] }
}

test('observations survive worker restart and are correlated to the exact test attempt', () => {
  const firstWorker = resultFor(0, 'worker-1', 'BROWSER-AUTH-01', { auth_user_id: 'actor-1' })
  const restartedWorker = resultFor(1, 'worker-2', 'BROWSER-AUTH-01', { auth_user_id: 'actor-1' })
  const first = readCaseEvidence(firstWorker, { ...identity, attempt: 0 })
  const retry = readCaseEvidence(restartedWorker, { ...identity, attempt: 1 })
  const attempts = readCaseEvidenceAttempts({ results: [firstWorker, restartedWorker] }, identity)

  assert.equal(first.worker_marker, 'worker-1')
  assert.equal(retry.worker_marker, 'worker-2')
  assert.deepEqual(attempts.map(item => [item.attempt, item.observation?.worker_marker]), [
    [0, 'worker-1'], [1, 'worker-2'],
  ])
  assert.equal(first.case_id, 'BROWSER-AUTH-01')
  assert.equal(classifyBrowserCase({ uiPassed: true, skipped: false, observation: first,
    actorMatches: true, readback: { status: 'passed', matches_expected: true,
      fixture_identity: { auth_user_id: 'actor-1' } } }), 'PASS')
  assert.equal(readCaseEvidence(firstWorker, { ...identity, testId: 'another-test' }), null)
  assert.equal(readCaseEvidence(firstWorker, { ...identity, runtimeMarker: 'other-runtime' }), null)
})

test('a worker restart preserves a completed attempt while exposing a missing retry observation', () => {
  const completed = resultFor(0, 'worker-1', 'BROWSER-AUTH-01', { auth_user_id: 'actor-1' })
  const restarted = { status: 'failed', retry: 1, attachments: [] }
  const attempts = readCaseEvidenceAttempts({ results: [completed, restarted] }, identity)

  assert.deepEqual(attempts.map(item => ({
    attempt: item.attempt,
    result_status: item.result_status,
    observation_present: item.observation !== null,
    worker_marker: item.observation?.worker_marker ?? null,
  })), [
    { attempt: 0, result_status: 'passed', observation_present: true, worker_marker: 'worker-1' },
    { attempt: 1, result_status: 'failed', observation_present: false, worker_marker: null },
  ])
})

test('a UI pass without matching independent fixture readback stays blocked', () => {
  const observation = readCaseEvidence(resultFor(0, 'worker-1', 'CALENDAR-DETAIL-01', { shift_id: 'shift-A' }), identity)
  assert.equal(classifyBrowserCase({ uiPassed: true, skipped: false, observation, actorMatches: true,
    readback: { status: 'passed', matches_expected: true, fixture_identity: { shift_id: 'shift-B' } } }), 'BLOCKED')
  assert.equal(classifyBrowserCase({ uiPassed: false, skipped: false, observation, actorMatches: true,
    readback: null }), 'FAIL')
})

test('missing authentication, interaction, readback or fixture cannot create a pass', () => {
  const observation = readCaseEvidence(resultFor(0, 'worker-1', 'D01', { shift_id: 'shift-A' }), identity)
  const readback = { status: 'passed', matches_expected: true, fixture_identity: { shift_id: 'shift-A' } }
  for (const input of [
    { observation: { ...observation, authenticated: false }, readback },
    { observation: { ...observation, successful_ui_actions: 0 }, readback },
    { observation, readback: null },
    { observation: { ...observation, fixture_identity: null }, readback: { ...readback, fixture_identity: null } },
    { observation, readback: { ...readback, fixture_identity: { shift_id: 'shift-B' } } },
  ]) assert.equal(classifyBrowserCase({ uiPassed: true, skipped: false, actorMatches: true, ...input }), 'BLOCKED')
})

test('unverified D-case readbacks and UI-only fallbacks cannot promote original criteria', () => {
  const runner = readFileSync(new URL('../scripts/rc19-w4-application-acceptance.mjs', import.meta.url), 'utf8')
  const readbacks = runner.slice(runner.indexOf('const browserReadbacks = {'), runner.indexOf('browserResult = await runBrowserAcceptance', runner.indexOf('const browserReadbacks = {')))
  for (const id of ['D01', 'D02', 'D03', 'D04', 'D05', 'D08', 'D10', 'D11']) {
    assert.doesNotMatch(readbacks, new RegExp(`['"]${id}['"]\\s*:`))
  }
  const originals = runner.slice(runner.indexOf('const originalD = ['), runner.indexOf('const originalL = ['))
  assert.doesNotMatch(originals, /authenticated\s*\?\?\s*true|interaction_count\s*\?\?\s*1|backendResult\?\.status === 'PASS' \? 'passed'/u)
  assert.match(originals, /correlateOriginalDScopedEvidence\(case_id, caseResults, browserResult\.cases \?\? browserResult\.suiteCases \?\? \[\]\)/u)
  assert.match(originals, /status: resultStatus/u)
})

test('D07 classifies the observed revision endpoint failure instead of an unrelated view-mode value', () => {
  const observation = {
    view_mode: 'cards',
    failure: "toBeVisible failed for getByTestId('report-approved-external-summary')",
    collection_reads: [{ entity: 'reports', search: 'report-expected', status: 200,
      total: 1, row_ids: ['report-expected'] }],
    responses: [{ route: '/api/reports/revision-snapshots', status: 200 },
      { route: '/api/reports/external-operational-summary', status: 200 },
      { route: '/api/reports/revision-snapshots', status: 502 }],
  }
  assert.equal(classifyBrowserFailure({ caseId: 'D07', failureClass: 'TIMEOUT', observation,
    expectedReportId: 'report-expected' }), 'APPLICATION_EXTERNAL_REVISION_SNAPSHOT')
  assert.equal(classifyBrowserFailure({ caseId: 'D07', failureClass: 'TIMEOUT',
    observation: { ...observation, failure: 'failed while selecting report-view-123' },
    expectedReportId: 'report-expected' }), 'TEST_VIEW_MODE_LOCATOR_MISMATCH')
})

// Use the real current spec titles, including the full Playwright title prefix,
// so adding a similarly named case cannot silently inflate a scoped run.
test('bounded D04/D05 and D08 selectors match exactly the cases required by hosted gates', () => {
  const spec = readFileSync(new URL('../e2e/rc19-w4-browser-acceptance.spec.ts', import.meta.url), 'utf8')
  const titles = [...spec.matchAll(/^\s*test\('([^']+)'/gmu)].map(match => match[1])
  const expected = [
    ['D04', ['D04']],
    ['D04|D05', ['D04', 'D05']],
    ['D08', ['D08']],
    ['D03|D08', ['D03', 'D08', 'D08-DETAIL']],
    ['D01|D02|D03|D04|D04-MANAGER|D05|D06|D07 & D09|D07-D09-PRIVACY|D08|D08-DETAIL|D10|D11', ["D01","D02","D03","D04","D04-MANAGER","D05","D06","D07 & D09","D07-D09-PRIVACY","D08","D08-DETAIL","D10","D11"]],
  ]
  for (const [selector, ids] of expected) {
    const grep = new RegExp(resolveBrowserAcceptanceGrep(selector), 'u')
    const actual = titles.filter(title => grep.test('hosted-chromium e2e spec ' + title)).map(title => title.split(':')[0]).sort()
    assert.deepEqual(actual, [...ids].sort(), selector)
    assert.equal(grep.test('hosted-chromium unrelated XD04: fake'), false)
  }
  for (const selector of ['D04-MANAGER', 'D08-DETAIL', 'D07 & D09|D07-D09-PRIVACY', 'D01|D02', 'BROWSER-AUTH-01|D03|D04|D08']) {
    assert.equal(resolveBrowserAcceptanceGrep(selector), selector)
  }
})

// Closing-case evidence is scoped; later failures take precedence over earlier passes.
test('all six new D closing cases correlate without promoting full criteria', () => {
  const pairs = [['D01','D01-UI'],['D02','D02-PARTIAL'],['D03','D03-NONVIOLATION'],['D05','D05-DENIALS'],['D07','D07-WORKFLOW'],['D08','D08-BOUNDARY']]
  for (const [original, closing] of pairs) {
    const passed = { case_id: `browser:${original}`, status: 'PASS' }
    const later = { case_id: `browser:${closing}:exact-fixture`, status: 'FAIL' }
    const unrelated = { case_id: `browser:${closing}-UNRELATED`, status: 'FAIL' }
    assert.equal(correlateOriginalDScopedEvidence(original).status, 'not_run')
    assert.equal(correlateOriginalDScopedEvidence(original, [], [passed, unrelated]).status, 'blocked')
    const observed = correlateOriginalDScopedEvidence(original, [], [passed, later, unrelated])
    assert.equal(observed.status, 'fail')
    assert.equal(observed.browserCaseItem, later)
    assert.deepEqual(observed.scoped_case_evidence.browser, [passed, later])
    assert.equal(correlateOriginalDScopedEvidence(original, [], [{ ...later, status: 'PASS' }]).status, 'blocked')
  }
  const backendFailure = { case_id: 'delta-d01-atomic-skip-replacement', status: 'FAIL' }
  assert.equal(correlateOriginalDScopedEvidence('D01', [backendFailure], [{case_id:'D01-UI',status:'PASS'}]).status, 'fail')
})

test('closing-case selectors are exact and cannot match similarly named cases', () => {
  const ids = ['D01-UI','D02-PARTIAL','D03-NONVIOLATION','D05-DENIALS','D07-WORKFLOW','D08-BOUNDARY','L01-EDIT','L08-MEMBER','RESPONSIVE-MULTITAB']
  const combined = new RegExp(resolveBrowserAcceptanceGrep(ids.join('|')), 'u')
  for (const id of ids) {
    const single = new RegExp(resolveBrowserAcceptanceGrep(id), 'u')
    for (const pattern of [single, combined]) {
      assert.equal(pattern.test(`hosted-chromium spec ${id}: exact case`), true)
      assert.equal(pattern.test(`hosted-chromium spec X${id}: unrelated`), false)
      assert.equal(pattern.test(`hosted-chromium spec ${id}-OTHER: unrelated`), false)
    }
  }
})


test('D08 arrival UI selector matches only the new source selection case',()=>{
  const grep=new RegExp(resolveBrowserAcceptanceGrep('D08-ARRIVAL-UI'),'u')
  assert.equal(grep.test('D08-ARRIVAL-UI: source selection'),true)
  assert.equal(grep.test('D08: monthly summary'),false)
  assert.equal(grep.test('D08-DETAIL: staff history'),false)
  assert.equal(new RegExp(resolveBrowserAcceptanceGrep('D08'),'u').test('D08-ARRIVAL-UI: source selection'),false)
})
