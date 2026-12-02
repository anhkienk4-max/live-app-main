import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { correlateOriginalDScopedEvidence } from '../scripts/rc19-w4-browser-evidence.mjs'
// The canonical release manifest enumerates TS tests; register the existing
// Combined evidence suite here so its MJS tests also run in the required gate.
import './rc19-w4-combined-evidence.test.mjs'

const entrypoint = readFileSync(new URL('../scripts/rc19-w4-application-acceptance.mjs', import.meta.url), 'utf8')
const browserAcceptance = readFileSync(new URL('../e2e/rc19-w4-browser-acceptance.spec.ts', import.meta.url), 'utf8')
const reportDetailModal = readFileSync(new URL('../components/features/reports/ReportDetailModal.tsx', import.meta.url), 'utf8')
const hostedPlaywrightConfig = readFileSync(new URL('../playwright.rc19-w4-hosted-acceptance.config.ts', import.meta.url), 'utf8')
const browserEvidence = readFileSync(new URL('../scripts/rc19-w4-browser-evidence.mjs', import.meta.url), 'utf8')
const fixtureManifest = JSON.parse(readFileSync(new URL('../docs/rc19/W4_EXECUTABLE_ACCEPTANCE_FIXTURE_MANIFEST.json', import.meta.url), 'utf8')) as {
  schema: string
  credentials_included: boolean
  runtime_id_policy: string
  attendance_payroll: { status: string }
  current_staffing_fixture: {
    d01_atomic_replacement: { case: string; segments: Array<{ segment_index: number }> }
    pass_swap: { lifecycle_execution_status: string; expiry_status: string }
    operational_note_lifecycle: { execution_status: string }
  }
}

test('application acceptance runs actor-backed Agency, Workforce and receipt cases without upgrading unfinished groups', () => {
  assert.match(entrypoint, /rc19-w4-application-acceptance\/v2/u)
  assert.match(entrypoint, /rc19_workforce_incident_monthly_v2/u)
  assert.match(entrypoint, /shift_swap_operation_v1/u)
  assert.match(entrypoint, /agency-wrong-agency-denial/u)
  assert.match(entrypoint, /function stop\(code, diagnostics = null\)/u)
  assert.match(entrypoint, /error\?\.rc19Diagnostics \? \{ diagnostics: error\.rc19Diagnostics \}/u)
  assert.match(entrypoint, /actual_shift_ids: \(obligations\.rows \?\? \[\]\)\.map\(row => row\.shift\?\.id \?\? null\)\.sort\(\)/u)
  assert.match(entrypoint, /const pageMembersMatch = \(result, expectedRows, getId\) => \{[\s\S]*?new Set\(actualIds\)\.size === actualIds\.length[\s\S]*?actualIds\.every\(id => expectedIds\.has\(id\)\)/u)
  assert.match(entrypoint, /const reportIdFor = value => value\.reportId \?\? value\.id/u)
  assert.match(entrypoint, /const shiftIdFor = value => value\.shiftId \?\? value\.shift\?\.id/u)
  assert.match(entrypoint, /actual_report_ids:/u)
  assert.match(browserAcceptance, /reports-search-filter/u)
  assert.equal(browserAcceptance.split('name: /^(Yêu cầu đổi ca|Swap Requests)$/u').length - 1, 3,
    'SWAP browser flows must target the create-request button, not the exchange filter tab')
  assert.match(browserAcceptance, /reportSearch\.fill\(SYNTHETIC_FIXTURES\.reportId\)/u)
  assert.match(browserAcceptance, /getByRole\('button', \{ name: 'Chế độ bảng' \}\)\.click\(\)[\s\S]*?reports_view=table/u)
  assert.match(browserAcceptance, /view_mode: activeObservation\.viewMode \?\? null/u)
  assert.match(entrypoint, /const exactIds = \(rows, getId, expectedIds\) => \{\s*const actual = rows\.map\(getId\)\.sort\(\)\s*const wanted = \[\.\.\.expectedIds\]\.sort\(\)/u)
  assert.match(entrypoint, /browserShiftA[\s\S]*?\[segment\(1, '10:00', '12:00', 'support'\), segment\(2, '12:00', '14:00', 'host'\)\]/u)
  assert.match(entrypoint, /browserSourceSegment = storedSegments\.find\(row => row\.shift_id === browserShiftA && row\.segment_index === 2\)/u)
  assert.match(entrypoint, /Promise\.all\(\[invoke\(\), invoke\(\)\]\)/u)
  assert.match(entrypoint, /E2E_ADMIN_EMAIL: byRole\.admin\.email/u)
  assert.match(entrypoint, /p_scope_key: 'reports\.read'[\s\S]*?LEADER_REPORT_READ_SCOPE_FIXTURE_FAILED/u,
    'Leader Agency Reports acceptance requires the scoped report read capability')
  assert.match(entrypoint, /authenticated-browser/u)
  assert.match(hostedPlaywrightConfig, /baseURL: process\.env\.RC19_W4_NEXT_BASE_URL/u)
  assert.doesNotMatch(hostedPlaywrightConfig, /webServer:/u)
  assert.match(entrypoint, /SWAP_IDEMPOTENCY_KEY_REUSED/u)
  assert.match(entrypoint, /SWAP_APPROVAL_DID_NOT_REVALIDATE_CANDIDATE_CONFLICT/u)
  assert.match(entrypoint, /SWAP_INVALIDATION_ROLLBACK_READBACK_MISMATCH/u)
  assert.match(entrypoint, /p_content: `\$\{contentA\} changed`/u)
  assert.doesNotMatch(entrypoint, /p_content: `\$\{content\} changed`/u)
  assert.match(entrypoint, /\.\.\.\(studio \? \{ studio \} : \{\}\)/u)
  assert.match(entrypoint, /reciprocal segment exchange`[\s\S]*?'2099-12-04',[\s\S]*?null, 'RC19 synthetic swap studio'/u)
  assert.match(entrypoint, /post-acceptance conflict`[\s\S]*?'2099-12-04',[\s\S]*?null, 'RC19 synthetic conflict studio'/u)
  assert.match(entrypoint, /pass-swap-expiry[\s\S]*status: 'NOT RUN'/u)
  assert.match(entrypoint, /pass-swap-expiry[\s\S]*EXPIRY_RUNTIME_ACCEPTANCE_PENDING/u)
  assert.match(entrypoint, /lifecycle: passSwapFixtures/u)
  assert.match(entrypoint, /passSwapSubcaseExpectations\.map/u)
  assert.match(entrypoint, /pass-swap-reciprocal-segment-exchange/u)
  assert.match(entrypoint, /pass-swap-approval-conflict-invalidation/u)
  assert.match(entrypoint, /operational-note-draft-submit-review-revisions/u)
  assert.match(entrypoint, /OPERATIONAL_NOTE_IMMUTABLE_REVISION_READBACK_MISMATCH/u)
  assert.match(entrypoint, /D01'[\s\S]*D11/u)
  assert.match(entrypoint, /const originalD = \[[\s\S]*\['D11'/u)
  assert.match(entrypoint, /const originalL = \[[\s\S]*\['L15'/u)
  assert.match(entrypoint, /\.\.\.originalD,[\s\S]*\.\.\.originalL/u)
  assert.match(entrypoint, /status: 'not_run'/u)
  assert.match(entrypoint, /CASE_LEVEL_AUTH_OR_READBACK_EVIDENCE_INCOMPLETE/u)
  assert.match(entrypoint, /readCaseEvidence\(lastResult/u)
  assert.match(entrypoint, /readCaseEvidenceAttempts\(testItem/u)
  assert.match(entrypoint, /evidence_attempts: evidenceAttempts\.map/u)
  assert.match(entrypoint, /classifyBrowserCase\(/u)
  assert.match(entrypoint, /if \(realtimeMember\.id === member\.id\) stop\('BROWSER_MEMBER_FIXTURE_NOT_ISOLATED'\)/u)
  assert.match(entrypoint, /const passSwapRevocationEvidence = caseResults\.find\(item => item\.case_id === 'pass-swap-same-key-concurrency-and-replay'\)/u)
  assert.match(entrypoint, /pass_swap_mutations_completed_before_browser: passSwapRevocationEvidence\?\.status === 'PASS'/u)
  assert.doesNotMatch(entrypoint, /BROWSER_PASS_SWAP_REVOCATION_CASE_NOT_PASSED/u)
  assert.match(entrypoint, /browserFixtureReadback !== '1\|1\|1\|1'/u)
  assert.match(entrypoint, /member: \{ authUserId: realtimeMember\.id, businessUserId: realtimeMember\.id, role: 'member' \}/u)
  assert.doesNotMatch(entrypoint, /BROWSER_REQUESTER_REVOCATION_READBACK_MISMATCH/u)
  assert.doesNotMatch(entrypoint, /BROWSER_EVIDENCE_PATH/u)
  assert.ok(browserAcceptance.includes("name: /^(Brand|Thương hiệu)$/u }).first()"))
  assert.match(browserAcceptance, /Hold the first authenticated revision-A response/u)
  assert.match(browserAcceptance, /await expect\.poll\(\(\) => heldRevisionA, \{ timeout: 20_000 \}\)\.toBe\(true\)/u)
  assert.match(browserAcceptance, /data-testid="report-action-menu-\$\{SYNTHETIC_FIXTURES\.reportId\}"\]:visible/u)
  assert.match(entrypoint, /classifyBrowserFailure/u)
  assert.match(browserEvidence, /TEST_DUPLICATE_RESPONSIVE_LOCATOR/u)
  assert.match(browserAcceptance, /approvedSummaryContentB/u)
  assert.match(browserAcceptance, /historical-revision-immutable-notice/u)
  assert.doesNotMatch(browserAcceptance, /revisionAHeld/u)
  assert.match(entrypoint, /authenticatedBrowserInteractionCount/u)
  assert.match(entrypoint, /fixture_manifest:[\s\S]*runtime_marker: marker/u)
  assert.match(entrypoint, /replace_shift_assignment_with_incident_v1/u)
  assert.match(entrypoint, /D01_SAME_KEY_REPLAY_MISMATCH/u)
  assert.match(entrypoint, /D01_CHANGED_PAYLOAD_NOT_REJECTED/u)
  assert.match(entrypoint, /D01_INCIDENT_RECEIPT_POSTGRES_READBACK_MISMATCH/u)
  assert.match(entrypoint, /D01_NON_ADMIN_EMERGENCY_NOT_DENIED/u)
  assert.match(entrypoint, /RC19_AGENCY_MEMBERSHIP_REQUIRED/u)
  assert.match(entrypoint, /Date\.now\(\) - 48 \* 60 \* 60 \* 1000/u)
  assert.match(entrypoint, /auth_user_id::text=id/u)
  const agencySeed = entrypoint.indexOf('const { agencyIds, membershipRows } = seedSyntheticAgencyFixtures(databaseContainer, marker')
  const firstRegistration = entrypoint.indexOf('manual_assign_shift_staff_to_segment', agencySeed)
  assert.ok(agencySeed >= 0 && firstRegistration > agencySeed,
    'authoritative Agency scope and memberships must exist before registration triggers run')
  assert.match(entrypoint, /UPDATE public\.shifts SET authoritative_agency_id=/u)
  assert.match(entrypoint, /actors\.memberUnassigned\.id, agencyIds\.inScope/u)
  assert.match(entrypoint, /databaseFailureCode\('ASSIGNMENT_FIXTURE_CREATE_FAILED', assigned\.error\)/u)
  assert.match(entrypoint, /if \(result\.error\) stop\(databaseFailureCode\(code, result\.error\)\)/u)
  assert.match(entrypoint, /DO \$rc19_fixture\$ BEGIN PERFORM set_config\('request\.jwt\.claim\.sub', \$\{fixtureAdminId\}, true\)/u)
  assert.match(entrypoint, /request\.jwt\.claims',[\s\S]*'role', 'authenticated'/u)
  assert.match(entrypoint, /VERBOSITY=verbose/u)
  assert.match(entrypoint, /DATABASE_READBACK_FAILED_\$\{sqlState\}_\$\{messageToken \?\? objectName/u)
  assert.match(entrypoint, /error\.message\.match\(\/\^\[A-Z\]\[A-Z0-9_\]\{1,119\}\$\/u\)/u)
  assert.equal(fixtureManifest.schema, 'rc19-w4-synthetic-fixtures/v1')
  assert.equal(fixtureManifest.credentials_included, false)
  assert.match(fixtureManifest.runtime_id_policy, /same runtime marker/u)
  assert.equal(fixtureManifest.attendance_payroll.status, 'NOT RUN')
  assert.equal(fixtureManifest.current_staffing_fixture.pass_swap.lifecycle_execution_status, 'SOURCE_IMPLEMENTED_NOT_EXECUTED')
  assert.match(fixtureManifest.current_staffing_fixture.pass_swap.expiry_status, /BLOCKED/u)
  assert.equal(fixtureManifest.current_staffing_fixture.operational_note_lifecycle.execution_status, 'SOURCE_IMPLEMENTED_NOT_EXECUTED')
  assert.match(fixtureManifest.current_staffing_fixture.d01_atomic_replacement.case, /independent PostgreSQL readback/u)
  assert.deepEqual(fixtureManifest.current_staffing_fixture.d01_atomic_replacement.segments.map(row => row.segment_index), [1, 2, 3])
  assert.match(entrypoint, /authenticated-browser'[\s\S]*status: 'NOT RUN'/u)
  assert.doesNotMatch(entrypoint, /AGENCY_FIXTURE_PROVISIONING_NOT_IMPLEMENTED/u)
  assert.doesNotMatch(entrypoint, /BROWSER_UAT_REQUIRES_SEPARATE_REVIEWED_APP_RUNTIME/u)
  assert.match(entrypoint, /specItem\.title\.replace\(\/\^browser:\/iu, ''\)/u)
  assert.match(entrypoint, /case_id: titleCaseId \?\? `browser:\$\{specItem\.title\}`/u)
  assert.match(browserAcceptance, /input\[aria-label="Tìm nhân sự"\]/u)
  assert.match(browserAcceptance, /getByTestId\('swap-exchange-status-clear'\)/u)
  assert.match(browserAcceptance, /expect\(verifiedConflictStatus\)\.toBe\('VERIFIED_CLEAR'\)/u)
})

test('bounded SWAP and Temporal Payroll batch requires persisted payload identity and actual application provenance', () => {
  assert.match(entrypoint, /isDeepStrictEqual\(submittedPayload, persistedPayload\)/u)
  assert.match(entrypoint, /request_payload: persistedPayload/u)
  assert.match(entrypoint, /TARGETED_ACCEPTANCE_BATCH_REQUIRES_BOUNDED_BROWSER_DIAGNOSTIC/u)
  assert.match(entrypoint, /NOT_EXECUTED_OUTSIDE_TARGET_BATCH/u)
  const temporal = readFileSync(new URL('../tests/rc19-w4-temporal-payroll-acceptance.integration.mjs', import.meta.url), 'utf8')
  assert.match(temporal, /execFileSync\('git', \['rev-parse', 'HEAD'\]/u)
  assert.match(temporal, /CHECKED_OUT_APPLICATION_SOURCE_MISMATCH/u)
  assert.match(temporal, /source_application_sha_method/u)
  assert.match(readFileSync(new URL('../.github/workflows/rc19-w4-hosted-application-acceptance.yml', import.meta.url), 'utf8'), /evidence:\$temporal_evidence\[0\]/u)
})

test('D07 diagnostic distinguishes revision RPC request, failure, response, and rendered selector state', () => {
  assert.match(browserAcceptance, /reportRevisionHistory\.rpc\.requestCount\s*\+=\s*1/u)
  assert.match(browserAcceptance, /page\.on\('requestfailed'/u)
  assert.match(browserAcceptance, /reportRevisionHistory\.rpc\.responses\.push/u)
  assert.match(browserAcceptance, /renderedRevisionSelectors/u)
})

test('PASS/Swap rejection lifecycle uses a clear candidate after the PASS candidate is assigned', () => {
  const rejectionFixture = entrypoint.match(/const supportRequestPayload = \{[\s\S]*?\n      \}/u)?.[0]
  assert.ok(rejectionFixture, 'support rejection fixture is present')
  assert.match(rejectionFixture, /replacement_staff_id:\s*memberBrowserCandidate\.id/u)
  assert.doesNotMatch(rejectionFixture, /replacement_staff_id:\s*memberUnassigned\.id/u)
  const rejectionResponse = entrypoint.match(/const rejected = await requireNoError\([\s\S]*?SWAP_CANDIDATE_REJECTION_FAILED/u)?.[0]
  assert.ok(rejectionResponse, 'candidate rejection action is present')
  assert.match(rejectionResponse, /memberBrowserCandidate\.client\.rpc/u)
})

test('D07 diagnostic captures actual snapshot API results and report-history RPC observations', () => {
  assert.match(browserAcceptance, /\/api\/reports\/revision-snapshots/u)
  assert.match(browserAcceptance, /reportRevisionHistory\.snapshotApi\.responses\.push/u)
  assert.match(browserAcceptance, /reportIdMatchesFixture/u)
  assert.match(reportDetailModal, /data-testid="report-versions-tab"/u)
  assert.match(browserAcceptance, /report-action-menu-\$\{SYNTHETIC_FIXTURES\.reportId\}/u)
  assert.match(browserAcceptance, /getByRole\('menuitem', \{ name: 'Xem bản đầy đủ' \}\)/u)
  assert.match(browserAcceptance, /visibleVersions:\s*visibleHistoryVersions/u)
  assert.match(browserAcceptance, /renderedRevisionSelectors/u)
})


test('past and live synthetic D fixtures pin manual status only while still scheduled', () => {
  const guard = entrypoint.slice(entrypoint.indexOf('function pinFreshScheduledFixture('), entrypoint.indexOf('async function createShift('))
  assert.match(guard, /UPDATE public\.shifts SET status_mode='manual'/u)
  assert.match(guard, /AND status='scheduled'/u)
  assert.match(guard, /AND deleted_at IS NULL AND archived_at IS NULL/u)
  assert.match(guard, /current_setting\('server_version_num'\)::integer BETWEEN 170000 AND 179999/u)
  assert.match(guard, /public\.rc19_w4_application_runtime_probe WHERE marker=/u)
  assert.match(guard, /changed !== '1'/u)
  assert.match(guard, /readback !== 'scheduled\|manual'/u)
  assert.doesNotMatch(entrypoint, /SET[^;\n]*status='scheduled'\s*,\s*status_mode='manual'/u)
  assert.match(entrypoint, /D01_FIXTURE_STATUS_TRANSITIONED/u)
  assert.match(entrypoint, /const statusGuard = requireManualStatus \? " AND status='scheduled' AND status_mode='manual'"/u)
  assert.match(entrypoint, /if \(options\.manualFixture\) \{\s*pinFreshScheduledFixture/u)
})


test('D03/D08 scoped PASS/Swap neutrality compares exact persisted state and authenticated employee history', () => {
  assert.match(entrypoint, /neutralityBefore = readNeutralitySnapshot\(\)/u)
  assert.match(entrypoint, /!isDeepStrictEqual\(neutralityBefore, after\)/u)
  assert.match(entrypoint, /public\.workforce_payroll_lines p JOIN public\.workforce_actual_segments a ON a\.id=p\.segment_id/u)
  assert.match(entrypoint, /D03_APPROVED_PASS_SWAP_READBACK_FAILED/u)
  assert.match(entrypoint, /D08_REPLACEMENT_CROSS_STAFF_HISTORY_NOT_DENIED/u)
  assert.match(entrypoint, /pending\[0\]\.reviewState !== 'pending'/u)
  assert.match(entrypoint, /late\[0\]\.verifiedLateMinutes !== 7/u)
  assert.match(entrypoint, /replacementOwn\.totalIncidents !== 0/u)
  assert.match(entrypoint, /source_case_ids:[\s\S]*?\['D03','D08'\]/u)
})


test('D06 recovers independent persisted drafts after fresh login and rejects cross-shift mutation', () => {
  assert.match(entrypoint, /firstSession\.auth\.signOut\(\{ scope: 'local' \}\)/u)
  assert.match(entrypoint, /loggedOut\.data\.session !== null/u)
  assert.match(entrypoint, /const freshNoteActor = await signInNoteActor\(\)/u)
  assert.match(entrypoint, /const firstA = await readShiftDrafts\(scopedShiftId\)/u)
  assert.match(entrypoint, /const switchedB = await readShiftDrafts\(swapShiftId\)/u)
  assert.match(entrypoint, /!isDeepStrictEqual\(firstA, returnedA\)/u)
  assert.match(entrypoint, /NOTE_SHIFT_IMMUTABLE/u)
  assert.match(entrypoint, /D06_RELOGIN_POSTGRES_READBACK_MISMATCH/u)
  assert.match(entrypoint, /D06_OTHER_DRAFT_REVISION_CHANGED/u)
})


test('canonical Staff Incident History uses scoped RPC and independent exact-row regression', () => {
  const service = readFileSync(new URL('../lib/services/shiftIncidentService.ts', import.meta.url), 'utf8')
  const migration = readFileSync(new URL('../supabase/migrations/20261130100000_rc19_w4_staff_incident_history.sql', import.meta.url), 'utf8')
  assert.match(service, /rpc\('rc19_staff_incident_history_v1'/u)
  assert.doesNotMatch(service, /\.from\('shift_incidents'\)/u)
  assert.match(service, /row\.original_staff_id !== staffId/u)
  assert.match(migration, /WHERE i\.original_staff_id=p_staff_id/u)
  assert.match(migration, /private\.rc19_has_leader_brand_scope\(s\.brand_id,'workforce\.read'\)/u)
  assert.match(migration, /private\.rc19_has_active_agency_membership\(v_actor,s\.authoritative_agency_id\)/u)
  assert.match(entrypoint, /INCIDENT_HISTORY_EXACT_ROW_MISMATCH/u)
  assert.match(entrypoint, /INCIDENT_HISTORY_SCOPE_OR_CURSOR_DENIAL_MISMATCH/u)
})

test('original D correlation records measured backend and browser evidence without promoting partial criteria', () => {
  const backend = [
    { case_id: 'delta-d04-standalone-incident-workflow', status: 'PASS' },
    { case_id: 'workforce-full-scope-pagination', status: 'PASS' },
    { case_id: 'delta-d08-d09-canonical-staff-history', status: 'PASS' },
  ]
  const browser = [
    { case_id: 'D04', status: 'PASS' },
    { case_id: 'D04-MANAGER', status: 'PASS' },
    { case_id: 'D08-DETAIL', status: 'PASS' },
  ]
  const d04 = correlateOriginalDScopedEvidence('D04', backend, browser)
  assert.equal(d04.backendResult.case_id, 'delta-d04-standalone-incident-workflow')
  assert.equal(d04.status, 'blocked')
  assert.deepEqual(d04.scoped_case_evidence.browser.map(item => item.case_id), ['D04', 'D04-MANAGER'])
  assert.equal(correlateOriginalDScopedEvidence('D08', backend, browser).backendResult.case_id, 'delta-d08-d09-canonical-staff-history')
  assert.equal(correlateOriginalDScopedEvidence('D02', backend, browser).status, 'not_run')
  assert.match(entrypoint, /correlateOriginalDScopedEvidence\(case_id, caseResults,/u)
})

test('original D correlation never hides a later backend or paired browser failure', () => {
  const backend = [
    { case_id: 'agency-membership-effective-scope', status: 'PASS' },
    { case_id: 'agency-wrong-agency-denial', status: 'FAIL' },
    { case_id: 'delta-d05-incident-replacement-concurrent-reconciliation', status: 'PASS' },
  ]
  const d05 = correlateOriginalDScopedEvidence('D05', backend, [{ case_id: 'D05', status: 'PASS' }])
  assert.equal(d05.status, 'fail')
  assert.equal(d05.backendResult.case_id, 'agency-wrong-agency-denial')
  const browser = [{ case_id: 'D07 & D09', status: 'PASS' }, { case_id: 'D07-D09-PRIVACY', status: 'FAIL' }]
  for (const id of ['D07', 'D09']) {
    const result = correlateOriginalDScopedEvidence(id, [], browser)
    assert.equal(result.status, 'fail')
    assert.equal(result.browserCaseItem.case_id, 'D07-D09-PRIVACY')
  }
  assert.equal(correlateOriginalDScopedEvidence('D01', [], [{ case_id: 'D010', status: 'FAIL' }]).status, 'not_run')
})
