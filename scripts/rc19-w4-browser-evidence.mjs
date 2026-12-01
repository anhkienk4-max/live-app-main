import { isDeepStrictEqual } from 'node:util'

export const BROWSER_CASE_EVIDENCE_ATTACHMENT = 'rc19-w4-case-evidence.json'

// The existing hosted gates expect exact case IDs, not substring matches.
// D03/D08 deliberately includes D08-DETAIL (three-case retained contract).
// Keep unrelated selectors unchanged, including the full operational suite.
export function resolveBrowserAcceptanceGrep(selector) {
  const exactCases = {
    D04: ['D04'],
    'D04|D05': ['D04', 'D05'],
    D08: ['D08'],
    'D03|D08': ['D03', 'D08', 'D08-DETAIL'],
    'D01|D02|D03|D04|D04-MANAGER|D05|D06|D07 & D09|D07-D09-PRIVACY|D08|D08-DETAIL|D10|D11': ["D01","D02","D03","D04","D04-MANAGER","D05","D06","D07 & D09","D07-D09-PRIVACY","D08","D08-DETAIL","D10","D11"],
  }
  if (!Object.hasOwn(exactCases, selector)) return selector
  return '(?:^|\\s)(?:' + exactCases[selector].join('|') + '):'
}

/**
 * Read the observation attached to one specific Playwright attempt. A missing,
 * stale, or cross-test attachment is not evidence and is never correlated by
 * title alone.
 */
export function readCaseEvidence(result, expected) {
  const attachment = result?.attachments?.find(item => item.name === BROWSER_CASE_EVIDENCE_ATTACHMENT
    && item.contentType === 'application/json' && typeof item.body === 'string')
  if (!attachment) return null

  let evidence
  try {
    // Playwright's JSON reporter serializes Buffer attachment bodies as base64.
    // Accept raw JSON too for older report fixtures, but prefer the reporter format.
    evidence = JSON.parse(Buffer.from(attachment.body, 'base64').toString('utf8'))
  } catch {
    try { evidence = JSON.parse(attachment.body) } catch { return null }
  }
  if (evidence?.schema !== 'rc19-w4-browser-case-evidence/v1'
    || evidence.test_id !== expected.testId
    || evidence.project_name !== expected.projectName
    || evidence.attempt !== expected.attempt
    || evidence.runtime_marker !== expected.runtimeMarker
    || evidence.application_sha !== expected.applicationSha
    || typeof evidence.case_id !== 'string') return null
  return evidence
}

/**
 * Preserve evidence from every Playwright retry for one stable test identity.
 * The case classifier still uses the last result, while diagnostics can show
 * whether an earlier completed attempt was lost or superseded by a worker retry.
 */
export function readCaseEvidenceAttempts(testItem, expected) {
  return (testItem?.results ?? []).map(result => ({
    attempt: result?.retry ?? null,
    result_status: result?.status ?? 'unknown',
    observation: readCaseEvidence(result, {
      ...expected,
      attempt: result?.retry,
    }),
  }))
}

export function classifyBrowserCase({ uiPassed, skipped, observation, readback, actorMatches }) {
  if (skipped) return 'NOT RUN'
  if (!uiPassed) return 'FAIL'
  if (!observation || observation.authenticated !== true || !actorMatches
    || !Number.isInteger(observation.successful_ui_actions) || observation.successful_ui_actions < 1
    || !observation.fixture_identity || !readback?.fixture_identity || readback?.status !== 'passed'
    || readback.matches_expected !== true
    || !isDeepStrictEqual(readback.fixture_identity, observation.fixture_identity)) {
    return 'BLOCKED'
  }
  return 'PASS'
}

export function classifyBrowserFailure({ caseId, failureClass, observation, expectedReportId }) {
  if (!observation) return 'TEST_OR_REPORTER_EVIDENCE_MISSING'
  if (caseId.startsWith('D07')) {
    const matchingReportRead = expectedReportId
      ? (observation.collection_reads ?? []).find(read => read.entity === 'reports' && read.search === expectedReportId)
      : null
    if (!matchingReportRead) return 'TEST_FILTER_NOT_OBSERVED_IN_REPORT_QUERY'
    if (matchingReportRead.status !== 200 || matchingReportRead.total === 0
      || !matchingReportRead.row_ids?.includes(expectedReportId)) {
      return 'APPLICATION_REPORT_QUERY_OR_AUTHORIZED_SCOPE'
    }
    if (failureClass === 'LOCATOR_AMBIGUITY') return 'TEST_DUPLICATE_RESPONSIVE_LOCATOR'
    const failure = String(observation.failure ?? '')
    if (/report-view-|reports_view=table/iu.test(failure)) return 'TEST_VIEW_MODE_LOCATOR_MISMATCH'
    if ((observation.responses ?? []).some(response => response.route === '/api/reports/revision-snapshots'
      && response.status >= 500)) return 'APPLICATION_EXTERNAL_REVISION_SNAPSHOT'
    return 'APPLICATION_REPORT_DETAIL_RENDER_OR_LOCATOR'
  }
  if (failureClass === 'TIMEOUT') return 'BROWSER_ACTION_OR_APPLICATION_READINESS_TIMEOUT'
  return 'APPLICATION_OR_BROWSER_ASSERTION_REQUIRES_CASE_EVIDENCE'
}
