import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { createClient } from '@supabase/supabase-js'
import { classifyBrowserCase, classifyBrowserFailure, readCaseEvidence, readCaseEvidenceAttempts, resolveBrowserAcceptanceGrep, correlateOriginalDScopedEvidence } from './rc19-w4-browser-evidence.mjs'
import { reconcileOriginalD06 } from './rc19-w4-d06-criterion-evidence.mjs'
import { runWanDisabledProbe } from './rc19-w4-wan-disabled-probe.mjs'

const schema = 'rc19-w4-application-acceptance/v2'
const root = process.cwd()

function stop(code, diagnostics = null) {
  const error = new Error(code)
  if (diagnostics) error.rc19Diagnostics = diagnostics
  throw error
}

function required(name) {
  const value = process.env[name]?.trim()
  if (!value) stop(`REQUIRED_ENV_MISSING_${name}`)
  return value
}

function parseLoopbackUrl(value, expectedPort, code) {
  let url
  try {
    url = new URL(value)
  } catch {
    stop(code)
  }
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '::1'].includes(url.hostname)
    || url.port !== String(expectedPort) || url.username || url.password
    || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    stop(code)
  }
  return url.origin
}

async function runBrowserAcceptance(credentials, fixtureManifestPath, verifiedReadbacks = {}, options = {}) {
  const appOrigin = parseLoopbackUrl(required('RC19_W4_NEXT_BASE_URL'), 3000, 'NEXT_APP_URL_NOT_DISPOSABLE_LOOPBACK')
  const readiness = await fetch(`${appOrigin}/login`, { signal: AbortSignal.timeout(10000) })
  if (readiness.status !== 200) stop('NEXT_APP_NOT_READY_FOR_BROWSER_UAT')
  let browserBaseUrl = appOrigin
  if (appOrigin === 'http://127.0.0.1:3000') {
    try {
      const localhostProbe = await fetch('http://localhost:3000/login', { signal: AbortSignal.timeout(5000) })
      if (localhostProbe.status === 200) browserBaseUrl = 'http://localhost:3000'
    } catch { /* keep appOrigin if localhost loopback is not resolvable */ }
  }
  const cli = join(root, 'node_modules', '@playwright', 'test', 'cli.js')
  const spec = join(root, 'e2e', 'rc19-w4-browser-acceptance.spec.ts')
  const config = join(root, 'playwright.rc19-w4-hosted-acceptance.config.ts')
  if (!existsSync(cli) || !existsSync(spec) || !existsSync(config)) stop('BROWSER_ACCEPTANCE_INPUT_MISSING')
  const byRole = Object.fromEntries(credentials.map(item => [item.role, item]))
  const browserArgs = [cli, 'test', spec, `--config=${config}`, '--reporter=json']
  const requestedGrep = process.env.RC19_W4_BROWSER_GREP?.trim()
  if (requestedGrep) browserArgs.push(`--grep=${resolveBrowserAcceptanceGrep(requestedGrep)}`)
  const result = spawnSync(process.execPath, browserArgs, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: {
      ...process.env,
      RC19_W4_NEXT_BASE_URL: browserBaseUrl,
      E2E_BASE_URL: browserBaseUrl,
      E2E_ADMIN_EMAIL: byRole.admin.email,
      E2E_ADMIN_PASSWORD: byRole.admin.password,
      E2E_LEADER_EMAIL: byRole.leader.email,
      E2E_LEADER_PASSWORD: byRole.leader.password,
      E2E_MEMBER_EMAIL: byRole.member.email,
      E2E_MEMBER_PASSWORD: byRole.member.password,
      FIXTURE_MANIFEST_PATH: fixtureManifestPath,
      DISPOSABLE_DATABASE_MARKER: required('RC19_W4_RUNTIME_DATABASE_MARKER'),
      ATTESTED_APPLICATION_SHA: candidateSha(),
    },
  })
  if (result.error) stop('BROWSER_ACCEPTANCE_RUNNER_FAILED')
  let playwrightReport
  try {
    const start = result.stdout.indexOf('{')
    playwrightReport = JSON.parse(result.stdout.slice(start))
  } catch {
    stop('BROWSER_ACCEPTANCE_REPORT_INVALID')
  }
  const stats = playwrightReport?.stats
  if (!stats || !Number.isInteger(stats.expected) || !Number.isInteger(stats.skipped)
    || !Number.isInteger(stats.unexpected) || !Number.isInteger(stats.flaky)) {
    stop('BROWSER_ACCEPTANCE_REPORT_INVALID')
  }
  const suiteCases = []
  let authenticatedBrowserInteractionCount = 0
  let authenticatedTestCount = 0
  const collectCases = suite => {
    for (const nested of suite.suites ?? []) collectCases(nested)
    for (const specItem of suite.specs ?? []) {
      for (const testItem of specItem.tests ?? []) {
        const lastResult = testItem.results?.at(-1)
        const failureText = (lastResult?.errors ?? []).map(error => String(error?.message ?? '')).join('\n').toLowerCase()
        const failureClass = lastResult?.status === 'failed'
          ? failureText.includes('strict mode violation') || failureText.includes('resolved to') ? 'LOCATOR_AMBIGUITY'
            : failureText.includes('timeout') ? 'TIMEOUT'
              : failureText.includes('to be visible') || failureText.includes('not visible') ? 'VISIBILITY_ASSERTION'
                : failureText.includes('to have url') || failureText.includes('navigation') ? 'NAVIGATION_ASSERTION'
                  : failureText.includes('401') || failureText.includes('403') || failureText.includes('unauthorized') ? 'AUTHORIZATION'
                    : 'BROWSER_ASSERTION'
          : null
        const uiStatus = testItem.status === 'expected' && lastResult?.status === 'passed' ? 'PASS'
          : testItem.status === 'skipped' || testItem.expectedStatus === 'skipped' ? 'NOT RUN' : 'FAIL'
        const normalizedCaseTitle = specItem.title.replace(/^browser:/iu, '')
        const titleCaseId = normalizedCaseTitle.match(/^(BROWSER-[A-Z0-9-]+|CALENDAR-[A-Z0-9-]+|SWAP-\d+|D04-MANAGER|D08-ARRIVAL-UI|D08-DETAIL|D07-D09-PRIVACY|D\d+(?:\/D\d+|\s*&\s*D\d+)?|L\d+(?:\/L\d+)?|ATT-\d+|PAY-\d+|RESPONSIVE-[A-Z]+|REPORT-[A-Z0-9-]+)/u)?.[1]
        const observation = readCaseEvidence(lastResult, {
          testId: specItem.id,
          projectName: testItem.projectName ?? '',
          attempt: lastResult?.retry,
          runtimeMarker: required('RC19_W4_RUNTIME_DATABASE_MARKER'),
          applicationSha: candidateSha(),
        })
        const evidenceAttempts = readCaseEvidenceAttempts(testItem, {
          testId: specItem.id,
          projectName: testItem.projectName ?? '',
          runtimeMarker: required('RC19_W4_RUNTIME_DATABASE_MARKER'),
          applicationSha: candidateSha(),
        })
        const actualFailure = (lastResult?.errors ?? []).map(error => [error?.message, error?.stack]
          .filter(value => typeof value === 'string' && value.length > 0).join('\n')).join('\n')
          .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, '[synthetic-email]')
          .replace(/Bearer\s+\S+/giu, 'Bearer [redacted]')
          .replace(/https?:\/\/[^\s)]+/giu, value => {
            try { return new URL(value).pathname } catch { return '[url]' }
          })
          .slice(0, 1000)
        const isAnonymousDenial = /^L08:/u.test(specItem.title)
        const testInteractionCount = Number.isInteger(observation?.successful_ui_actions) ? observation.successful_ui_actions : 0
        let readback = verifiedReadbacks[titleCaseId] ?? null
        if (titleCaseId === 'L01') {
          const fixture = options.browserFixtures
          const identity = observation?.fixture_identity ?? {}
          const savedLink = identity.saved_live_link
          const expectedShiftId = fixture?.shiftA
          const validSyntheticLink = savedLink === 'https://www.tiktok.com/@rc19_acceptance/live'
          if (uiStatus === 'PASS' && options.databaseContainer && expectedShiftId
            && identity.shift_id === expectedShiftId && validSyntheticLink) {
            const persistedLink = readDatabase(options.databaseContainer,
              `SELECT live_link FROM public.shifts WHERE id=${sqlLiteral(expectedShiftId)} AND date=${sqlLiteral(fixture.shiftABusinessDate)}::date`)
            const passed = persistedLink === savedLink
            readback = {
              role: 'admin',
              status: passed ? 'passed' : 'failed',
              matches_expected: passed,
              fixture_identity: { shift_id: expectedShiftId, business_date: fixture.shiftABusinessDate,
                saved_link_sha256: createHash('sha256').update(savedLink).digest('hex') },
              source: 'Independent PostgreSQL readback of the exact synthetic live_link after the authenticated browser save and reload.',
            }
          } else {
            readback = {
              role: 'admin',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'L01 requires authenticated browser save, fixture identity and independent PostgreSQL readback.',
            }
          }
        }
        if (titleCaseId === 'SWAP-04') {
          const createdSwapRequestId = observation?.fixture_identity?.created_swap_request_id
          const idempotencyKey = observation?.fixture_identity?.idempotency_key
          const counterpartId = options.browserFixtures?.counterpartId
          const hasValidCreatedId = typeof createdSwapRequestId === 'string'
            && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(createdSwapRequestId)
          const hasValidIdempotencyKey = typeof idempotencyKey === 'string'
            && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idempotencyKey)

          if (uiStatus === 'PASS' && hasValidCreatedId && hasValidIdempotencyKey && observation?.fixture_identity?.counterpart_id === counterpartId && options.databaseContainer && options.browserFixtures) {
            const memberId = options.browserFixtures.actors.member.authUserId
            const shiftA = options.browserFixtures.shiftA
            const shiftB = options.browserFixtures.shiftB
            const sourceRegId = options.browserFixtures.sourceRegistrationId
            const counterpartRegId = options.browserFixtures.counterpartRegistrationId
            const sourceSegId = options.browserFixtures.sourceSegmentId
            const counterpartSegId = options.browserFixtures.counterpartSegmentId

            const swapPostgresReadback = JSON.parse(readDatabase(
              options.databaseContainer,
              `SELECT jsonb_build_object(
                'receipt_count', (SELECT count(*)::integer FROM private.rc19_swap_operation_receipts WHERE actor_id=${sqlLiteral(memberId)} AND idempotency_key=${sqlLiteral(idempotencyKey)}::uuid AND action='create'),
                'receipt_payload', (SELECT request_payload FROM private.rc19_swap_operation_receipts WHERE actor_id=${sqlLiteral(memberId)} AND idempotency_key=${sqlLiteral(idempotencyKey)}::uuid AND action='create' LIMIT 1),
                'receipt_response_id', (SELECT response->>'id' FROM private.rc19_swap_operation_receipts WHERE actor_id=${sqlLiteral(memberId)} AND idempotency_key=${sqlLiteral(idempotencyKey)}::uuid AND action='create' LIMIT 1),
                'request_count', (SELECT count(*)::integer FROM public.swap_requests WHERE id=${sqlLiteral(createdSwapRequestId)} AND requester_id=${sqlLiteral(memberId)} AND counterpart_id=${sqlLiteral(counterpartId)} AND mode='exchange' AND status='pending' AND shift_id=${sqlLiteral(shiftA)} AND target_shift_id=${sqlLiteral(shiftB)} AND source_registration_id=${sqlLiteral(sourceRegId)} AND counterpart_registration_id=${sqlLiteral(counterpartRegId)}),
                'source_registration_count', (SELECT count(*)::integer FROM public.shift_registrations WHERE id=${sqlLiteral(sourceRegId)} AND user_id=${sqlLiteral(memberId)} AND shift_id=${sqlLiteral(shiftA)} AND staffing_segment_id=${sqlLiteral(sourceSegId)} AND status='manually_assigned'),
                'counterpart_registration_count', (SELECT count(*)::integer FROM public.shift_registrations WHERE id=${sqlLiteral(counterpartRegId)} AND user_id=${sqlLiteral(counterpartId)} AND shift_id=${sqlLiteral(shiftB)} AND staffing_segment_id=${sqlLiteral(counterpartSegId)} AND status='manually_assigned')
              )::text`
            ))
            const submittedPayload = observation?.fixture_identity?.request_payload
            const persistedPayload = swapPostgresReadback.receipt_payload
            const payloadMatchesReceipt = isDeepStrictEqual(submittedPayload, persistedPayload)
              && persistedPayload?.mode === 'exchange'
              && persistedPayload?.source_registration_id === sourceRegId
              && persistedPayload?.target_shift_id === shiftB
              && persistedPayload?.counterpart_registration_id === counterpartRegId
            const swapReadbackPassed = swapPostgresReadback.receipt_count === 1
              && swapPostgresReadback.receipt_response_id === createdSwapRequestId
              && swapPostgresReadback.request_count === 1
              && swapPostgresReadback.source_registration_count === 1
              && swapPostgresReadback.counterpart_registration_count === 1
              && payloadMatchesReceipt
            if (swapReadbackPassed) {
              readback = {
                role: 'member',
                status: 'passed',
                matches_expected: true,
                fixture_identity: {
                  created_swap_request_id: createdSwapRequestId,
                  idempotency_key: idempotencyKey,
                  operation: 'shift_swap_operation_v1',
                  action: 'create',
                  mode: 'exchange',
                  requester_id: memberId,
                  counterpart_id: counterpartId,
                  source_shift_id: shiftA,
                  target_shift_id: shiftB,
                  source_registration_id: sourceRegId,
                  counterpart_registration_id: counterpartRegId,
                  source_segment_id: sourceSegId,
                  counterpart_segment_id: counterpartSegId,
                  request_payload: persistedPayload,
                  // Expected UI assertions are bound to the independently verified registration identities.
                  // The classifier still requires exact equality against the actual browser observation.
                  conflict_verification_status: 'VERIFIED_CLEAR',
                  eligibility_response: 'VERIFIED_CLEAR',
                  selected_source_registration_id: sourceRegId,
                  selected_counterpart_registration_id: counterpartRegId,
                  counterpart_identity: counterpartId,
                },
                source: 'Post-submission independent PostgreSQL readback compares the exact submitted request payload with private.rc19_swap_operation_receipts.request_payload and verifies its response ID, the pending public.swap_requests row, and exact reciprocal registration/segment identities.',
              }
            } else {
              readback = {
                role: 'member',
                status: 'failed',
                matches_expected: false,
                fixture_identity: { created_swap_request_id: createdSwapRequestId, idempotency_key: idempotencyKey,
                  request_payload: persistedPayload ?? null },
                source: `Post-submission PostgreSQL readback mismatch: receipt=${swapPostgresReadback.receipt_count}, request=${swapPostgresReadback.request_count}, source_registration=${swapPostgresReadback.source_registration_count}, counterpart_registration=${swapPostgresReadback.counterpart_registration_count}, submitted_payload_matches_receipt=${payloadMatchesReceipt}.`,
              }
            }
          } else {
            readback = {
              role: 'member',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'Post-submission independent PostgreSQL readback requires disposable database execution, valid created_swap_request_id, and valid submitted idempotency_key.',
            }
          }
        }
        if (titleCaseId === 'D06') {
          const noteId = observation?.fixture_identity?.note_id
          const shiftId = observation?.fixture_identity?.shift_id
          const version = observation?.fixture_identity?.version
          const authorId = observation?.fixture_identity?.author_id
          const segmentId = observation?.fixture_identity?.staffing_segment_id
          const originalHash = observation?.fixture_identity?.original_note_sha256
          const editedHash = observation?.fixture_identity?.edited_note_sha256
          const asyncChecks = observation?.fixture_identity?.async_response_checks
          const validAsyncChecks = asyncChecks && typeof asyncChecks === 'object'
            && /^[a-f0-9-]{36}$/iu.test(asyncChecks.late_save_idempotency_key ?? '')
            && /^[a-f0-9-]{36}$/iu.test(asyncChecks.late_submit_idempotency_key ?? '')
            && asyncChecks.late_submit_idempotency_key !== asyncChecks.late_save_idempotency_key
            && Array.isArray(asyncChecks.unsubmitted_text_sha256s)
            && asyncChecks.unsubmitted_text_sha256s.length === 3
            && new Set(asyncChecks.unsubmitted_text_sha256s).size === 3
            && asyncChecks.unsubmitted_text_sha256s.every(value => /^[a-f0-9]{64}$/u.test(value))
          const hasValidNoteId = typeof noteId === 'string'
            && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(noteId)

          if (uiStatus === 'PASS' && hasValidNoteId && shiftId && segmentId && validAsyncChecks && /^[0-9a-f]{64}$/u.test(originalHash ?? '') && /^[0-9a-f]{64}$/u.test(editedHash ?? '') && Number(version) === 3 && options.databaseContainer) {
            const notePostgresReadback = JSON.parse(readDatabase(
              options.databaseContainer,
              `SELECT jsonb_build_object(
                'notes',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'shift_id',shift_id,'author_id',author_id,'version',version,'workflow_state',workflow_state,'note',note,'staffing_segment_id',staffing_segment_id)),'[]'::jsonb) FROM public.shift_operational_notes WHERE id=${sqlLiteral(noteId)} AND shift_id=${sqlLiteral(shiftId)} AND author_id=${sqlLiteral(authorId)} AND version=3 AND workflow_state='submitted' AND deleted_at IS NULL),
                'revisions',(SELECT coalesce(jsonb_agg(jsonb_build_object('note_id',note_id,'version',version,'note',snapshot->>'note','segment',snapshot->>'staffing_segment_id','workflow_state',snapshot->>'workflow_state') ORDER BY version),'[]'::jsonb) FROM public.shift_operational_note_revisions WHERE note_id=${sqlLiteral(noteId)}),
                'delayed_receipt',(SELECT jsonb_build_object('note_id',note_id,'actor_id',actor_id,'version',resulting_version,'action',action,'key',idempotency_key) FROM private.rc19_shift_note_idempotency WHERE note_id=${sqlLiteral(noteId)} AND actor_id=${sqlLiteral(authorId)} AND idempotency_key=${sqlLiteral(asyncChecks.late_save_idempotency_key)}::uuid),
                'delayed_submit_receipt',(SELECT jsonb_build_object('note_id',note_id,'actor_id',actor_id,'version',resulting_version,'action',action,'key',idempotency_key) FROM private.rc19_shift_note_idempotency WHERE note_id=${sqlLiteral(noteId)} AND actor_id=${sqlLiteral(authorId)} AND idempotency_key=${sqlLiteral(asyncChecks.late_submit_idempotency_key)}::uuid),
                'receipt_count',(SELECT count(*)::integer FROM private.rc19_shift_note_idempotency WHERE note_id=${sqlLiteral(noteId)})
              )::text`
            ))
            const sha256 = value => typeof value === 'string' ? createHash('sha256').update(value).digest('hex') : null
            const revisions = notePostgresReadback.revisions ?? []
            const persisted = notePostgresReadback.notes ?? []
            const delayedReceipt = notePostgresReadback.delayed_receipt
            const delayedSubmit = notePostgresReadback.delayed_submit_receipt
            const matchedAsync = revisions.length === 3 && delayedReceipt && delayedSubmit
              && delayedReceipt.action === 'save_draft' && delayedReceipt.version === 2
              && delayedReceipt.note_id === revisions[1].note_id && delayedReceipt.actor_id === authorId
              && asyncChecks.late_load_note_id === revisions[0].note_id && asyncChecks.late_load_version === revisions[0].version
              && asyncChecks.late_save_note_id === revisions[1].note_id && asyncChecks.late_save_version === revisions[1].version
              && delayedSubmit.action === 'submit' && delayedSubmit.version === 3 && delayedSubmit.actor_id === authorId
              && delayedSubmit.note_id === revisions[2].note_id
              && asyncChecks.late_submit_note_id === delayedSubmit.note_id && asyncChecks.late_submit_version === delayedSubmit.version
              && revisions.every(row => !asyncChecks.unsubmitted_text_sha256s.includes(sha256(row.note)))
            const matched = persisted.length === 1 && persisted[0].staffing_segment_id === segmentId
              && sha256(persisted[0].note) === editedHash && revisions.length === 3
              && revisions[0].version === 1 && revisions[1].version === 2 && revisions[2].version === 3
              && revisions[0].workflow_state === 'draft' && revisions[1].workflow_state === 'draft' && revisions[2].workflow_state === 'submitted'
              && revisions.every(row => row.segment === segmentId)
              && sha256(revisions[0].note) === originalHash && sha256(revisions[1].note) === editedHash
              && sha256(revisions[2].note) === editedHash
              && notePostgresReadback.receipt_count === 3 && matchedAsync
            if (matched) {
              readback = {
                role: 'admin',
                status: 'passed',
                matches_expected: true,
                fixture_identity: {
                  note_id: persisted[0].id,
                  shift_id: persisted[0].shift_id,
                  version: persisted[0].version,
                  author_id: persisted[0].author_id,
                  staffing_segment_id: persisted[0].staffing_segment_id,
                  original_note_sha256: sha256(revisions[0].note),
                  edited_note_sha256: sha256(persisted[0].note),
                  workflow_state: 'submitted',
                  async_response_checks: {
                    late_load_note_id: revisions[0].note_id,
                    late_load_version: revisions[0].version,
                    late_save_note_id: delayedReceipt.note_id,
                    late_save_version: delayedReceipt.version,
                    late_save_idempotency_key: delayedReceipt.key,
                    late_submit_note_id: delayedSubmit.note_id,
                    late_submit_version: delayedSubmit.version,
                    late_submit_idempotency_key: delayedSubmit.key,
                    unsubmitted_text_sha256s: asyncChecks.unsubmitted_text_sha256s,
                  },
                },
                source: 'Post-UI-publish PostgreSQL readback confirms exact content hashes, segment, three immutable revisions/receipts, delayed save/submit receipt versions and absence of the three unsaved texts after actual delayed response interactions.',
              }
            } else {
              readback = {
                role: 'admin',
                status: 'failed',
                matches_expected: false,
                fixture_identity: { note_id: noteId, shift_id: shiftId, version: Number(version), author_id: authorId, workflow_state: 'submitted' },
                source: 'Post-publish PostgreSQL content, segment, revision or receipt mismatch.',
              }
            }
          } else {
            readback = {
              role: 'admin',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'Post-submission independent PostgreSQL readback requires disposable database execution and valid created note_id.',
            }
          }
        }
        if (titleCaseId === 'D03') {
          if (uiStatus === 'PASS' && options.databaseContainer && options.browserFixtures) {
            const shiftId = options.browserFixtures.shiftId
            const agencyId = options.browserFixtures.agencyId
            const pendingId = options.browserFixtures.pendingIncidentId
            const confirmedId = options.browserFixtures.confirmedIncidentId
            const hostStaffId = options.browserFixtures.workforceHostStaffId
            const supportStaffId = options.browserFixtures.workforceSupportStaffId
            const d03Db = JSON.parse(readDatabase(
              options.databaseContainer,
              `SELECT jsonb_build_object(
                'pending_exists', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE i.id=${sqlLiteral(pendingId)}::uuid AND i.shift_id=${sqlLiteral(shiftId)} AND s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.original_staff_id=${sqlLiteral(hostStaffId)} AND i.operational_role='host' AND i.incident_type='skip' AND i.review_state='pending' AND i.business_date='2099-12-01' AND EXISTS (SELECT 1 FROM private.rc19_business_user_agency_memberships m WHERE m.business_user_id=i.original_staff_id AND m.agency_id=s.authoritative_agency_id AND m.effective_from<=i.created_at AND (m.effective_until IS NULL OR m.effective_until>i.created_at))),
                'confirmed_exists', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE i.id=${sqlLiteral(confirmedId)}::uuid AND i.shift_id=${sqlLiteral(shiftId)} AND s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.original_staff_id=${sqlLiteral(supportStaffId)} AND i.operational_role='support' AND i.incident_type='late' AND i.review_state='confirmed' AND i.verified_late_minutes=7 AND i.business_date='2099-12-01' AND EXISTS (SELECT 1 FROM private.rc19_business_user_agency_memberships m WHERE m.business_user_id=i.original_staff_id AND m.agency_id=s.authoritative_agency_id AND m.status='active' AND m.effective_from<=statement_timestamp() AND (m.effective_until IS NULL OR m.effective_until>statement_timestamp()))),
                'total_incidents', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.business_date >= '2099-12-01' AND i.business_date <= '2099-12-31'),
                'pending_skip_count', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.business_date >= '2099-12-01' AND i.business_date <= '2099-12-31' AND i.incident_type='skip' AND i.review_state='pending'),
                'confirmed_late_count', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.business_date >= '2099-12-01' AND i.business_date <= '2099-12-31' AND i.incident_type='late' AND i.review_state='confirmed'),
                'confirmed_violations', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.business_date >= '2099-12-01' AND i.business_date <= '2099-12-31' AND i.incident_type IN ('skip', 'absent') AND i.review_state='confirmed'),
                'verified_late_minutes', (SELECT coalesce(sum(i.verified_late_minutes), 0)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.business_date >= '2099-12-01' AND i.business_date <= '2099-12-31' AND i.review_state='confirmed'),
                'distinct_shifts', (SELECT count(DISTINCT i.shift_id)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.business_date >= '2099-12-01' AND i.business_date <= '2099-12-31'),
                'distinct_staff', (SELECT count(DISTINCT i.original_staff_id)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.business_date >= '2099-12-01' AND i.business_date <= '2099-12-31')
              )::text`
            ))
            const passed = d03Db.pending_exists === 1
              && d03Db.confirmed_exists === 1
              && d03Db.total_incidents === 2
              && d03Db.pending_skip_count === 1
              && d03Db.confirmed_late_count === 1
              && d03Db.confirmed_violations === 0
              && d03Db.verified_late_minutes === 7
              && d03Db.distinct_shifts === 1
              && d03Db.distinct_staff === 2
            if (passed) {
              readback = {
                role: 'admin',
                status: 'passed',
                matches_expected: true,
                fixture_identity: {
                  period: '2099-12',
                  shift_id: shiftId,
                  agency_id: agencyId,
                  pending_incident_id: pendingId,
                  confirmed_incident_id: confirmedId,
                  host_staff_id: hostStaffId,
                  support_staff_id: supportStaffId,
                  total_incidents: 2,
                  confirmed_violations: 0,
                  confirmed_punctuality: 1,
                  total_distinct_shifts: 1,
                  total_distinct_staff: 2,
                },
                source: 'Independent PostgreSQL readback confirms exact synthetic incident IDs, actor business IDs, shift ID, and Agency scope with active membership and canonical absent contract.',
              }
            } else {
              readback = {
                role: 'admin',
                status: 'failed',
                matches_expected: false,
                fixture_identity: { period: '2099-12', shift_id: shiftId, agency_id: agencyId, db: d03Db },
                source: `PostgreSQL D03 readback mismatch: ${JSON.stringify(d03Db)}`,
              }
            }
          } else {
            readback = {
              role: 'admin',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'Post-submission independent PostgreSQL readback requires disposable database execution.',
            }
          }
        }
        if (titleCaseId === 'D08') {
          if (uiStatus === 'PASS' && options.databaseContainer && options.browserFixtures) {
            const shiftId = options.browserFixtures.shiftId
            const agencyId = options.browserFixtures.agencyId
            const pendingId = options.browserFixtures.pendingIncidentId
            const confirmedId = options.browserFixtures.confirmedIncidentId
            const hostStaffId = options.browserFixtures.workforceHostStaffId
            const supportStaffId = options.browserFixtures.workforceSupportStaffId
            const replacementStaffId = options.browserFixtures.replacementStaffId
            const replacementReceiptId = options.browserFixtures.replacementReceiptId
            const d08Db = JSON.parse(readDatabase(
              options.databaseContainer,
              `SELECT jsonb_build_object(
                'host_incident_exact', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE i.id=${sqlLiteral(pendingId)}::uuid AND i.shift_id=${sqlLiteral(shiftId)} AND s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.original_staff_id=${sqlLiteral(hostStaffId)} AND i.operational_role='host' AND i.incident_type='skip' AND i.review_state='pending' AND i.business_date='2099-12-01' AND EXISTS (SELECT 1 FROM private.rc19_business_user_agency_memberships m WHERE m.business_user_id=i.original_staff_id AND m.agency_id=s.authoritative_agency_id AND m.effective_from<=i.created_at AND (m.effective_until IS NULL OR m.effective_until>i.created_at))),
                'support_late_exact', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE i.id=${sqlLiteral(confirmedId)}::uuid AND i.shift_id=${sqlLiteral(shiftId)} AND s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.original_staff_id=${sqlLiteral(supportStaffId)} AND i.operational_role='support' AND i.incident_type='late' AND i.review_state='confirmed' AND i.verified_late_minutes=7 AND i.business_date='2099-12-01' AND EXISTS (SELECT 1 FROM private.rc19_business_user_agency_memberships m WHERE m.business_user_id=i.original_staff_id AND m.agency_id=s.authoritative_agency_id AND m.status='active' AND m.effective_from<=statement_timestamp() AND (m.effective_until IS NULL OR m.effective_until>statement_timestamp()))),
                'replacement_receipt_linked', (SELECT count(*)::integer FROM public.rc19_shift_assignment_replacements r WHERE r.id=${sqlLiteral(replacementReceiptId)}::uuid AND r.old_user_id=${sqlLiteral(hostStaffId)} AND r.replacement_user_id=${sqlLiteral(replacementStaffId)}),
                'replacement_incident_receipt', (SELECT count(*)::integer FROM private.rc19_staff_incidents i WHERE i.replacement_receipt_id=${sqlLiteral(replacementReceiptId)}::uuid AND i.original_staff_id=${sqlLiteral(hostStaffId)} AND i.replacement_staff_id=${sqlLiteral(replacementStaffId)} AND i.incident_type='skip'),
                'replacement_inherited_violations', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.original_staff_id=${sqlLiteral(replacementStaffId)} AND i.incident_type IN ('skip', 'absent') AND i.business_date >= '2099-12-01' AND i.business_date <= '2099-12-31')
              )::text`
            ))
            const passed = d08Db.host_incident_exact === 1
              && d08Db.support_late_exact === 1
              && d08Db.replacement_receipt_linked === 1
              && d08Db.replacement_incident_receipt === 1
              && d08Db.replacement_inherited_violations === 0
            if (passed) {
              readback = {
                role: 'admin',
                status: 'passed',
                matches_expected: true,
                fixture_identity: {
                  period: '2099-12',
                  shift_id: shiftId,
                  agency_id: agencyId,
                  pending_incident_id: pendingId,
                  confirmed_incident_id: confirmedId,
                  original_staff_id: hostStaffId,
                  support_staff_id: supportStaffId,
                  replacement_staff_id: replacementStaffId,
                  replacement_receipt_id: replacementReceiptId,
                  verified_late_minutes: 7,
                },
                source: 'Independent PostgreSQL readback confirms exact Member A pending skip incident ID, Support confirmed late incident ID with 7m, shift ID, and Agency scope with replacement receipt linking replacement personnel and zero inherited violations.',
              }
            } else {
              readback = {
                role: 'admin',
                status: 'failed',
                matches_expected: false,
                fixture_identity: { period: '2099-12', shift_id: shiftId, agency_id: agencyId, db: d08Db },
                source: `PostgreSQL D08 readback mismatch: ${JSON.stringify(d08Db)}`,
              }
            }
          } else {
            readback = {
              role: 'admin',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'Post-submission independent PostgreSQL readback requires disposable database execution and fixture context.',
            }
          }
        }
        if (titleCaseId === 'D05') {
          const obs = observation?.fixture_identity ?? {}
          const fixture = options.browserFixtures
          const member = fixture?.actors?.member
          const leader = fixture?.actors?.leader
          const validInputs = Boolean(fixture && member && leader
            && typeof fixture.agencyId === 'string' && typeof fixture.brandId === 'string'
            && typeof fixture.runtimeMarker === 'string'
            && member.businessUserId !== leader.businessUserId
            && obs.member_business_user_id === member.businessUserId
            && obs.leader_business_user_id === leader.businessUserId
            && obs.member_auth_user_id === member.authUserId
            && obs.leader_auth_user_id === leader.authUserId
            && obs.member_capability_role === 'member' && obs.leader_capability_role === 'leader'
            && obs.member_payroll_denied === 403 && obs.leader_payroll_denied === 403
            && obs.agency_id === fixture.agencyId && obs.brand_id === fixture.brandId
            && observation?.negative_authorization_tested === true
            && observation?.negative_authorization_passed === true)
          if (uiStatus === 'PASS' && options.databaseContainer && validInputs) {
            const { agencyId, brandId, runtimeMarker } = fixture
            const actorCount = (actor, permission) => `(SELECT count(*)::integer FROM public.business_users u WHERE u.id=${sqlLiteral(actor.businessUserId)} AND u.auth_user_id::text=${sqlLiteral(actor.authUserId)} AND u.system_permission=${sqlLiteral(permission)} AND u.status='active' AND u.account_status='active' AND u.deleted_at IS NULL AND u.archived_at IS NULL AND EXISTS (SELECT 1 FROM private.rc19_business_user_agency_memberships m WHERE m.business_user_id=u.id AND m.agency_id=${sqlLiteral(agencyId)}::uuid AND m.status='active' AND m.revoked_at IS NULL AND m.source_version=${sqlLiteral(runtimeMarker)} AND (m.effective_from IS NULL OR m.effective_from<=statement_timestamp()) AND (m.effective_until IS NULL OR m.effective_until>statement_timestamp())))`
            const d05Db = JSON.parse(readDatabase(options.databaseContainer,
              `SELECT jsonb_build_object(
                'member_exact', ${actorCount(member, 'member')},
                'leader_exact', ${actorCount(leader, 'leader')},
                'brand_active', (SELECT count(*)::integer FROM public.brands b WHERE b.id=${sqlLiteral(brandId)} AND b.status='active')
              )::text`))
            const passed = d05Db.member_exact === 1 && d05Db.leader_exact === 1 && d05Db.brand_active === 1
            readback = {
              role: 'leader',
              status: passed ? 'passed' : 'failed',
              matches_expected: passed,
              fixture_identity: obs,
              database_counts: d05Db,
              source: 'Scoped D05 browser evidence: independently matches both exact active Auth/business identities and fixture Agency memberships, active Brand, and observed HTTP 403 for both roles. Not full D05 replacement lifecycle.',
            }
          } else {
            readback = {
              role: 'leader',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'D05 requires both exact fixture actors, verified capability roles, observed 403 denials, matching Agency/Brand and disposable PostgreSQL readback.',
            }
          }
        }
        if (titleCaseId === 'D01') {
          const obs = observation?.fixture_identity ?? {}
          const shiftId = typeof obs.shift_id === 'string' ? obs.shift_id : null
          const segmentId = typeof obs.segment_id === 'string' ? obs.segment_id : null
          const replacementId = typeof obs.replacement_id === 'string' ? obs.replacement_id : null
          const incidentId = typeof obs.incident_id === 'string' ? obs.incident_id : null
          const origRegId = typeof obs.original_registration_id === 'string' ? obs.original_registration_id : null
          const repRegId = typeof obs.replacement_registration_id === 'string' ? obs.replacement_registration_id : null
          const origStaffId = typeof obs.original_staff_id === 'string' ? obs.original_staff_id : null
          const repStaffId = typeof obs.replacement_staff_id === 'string' ? obs.replacement_staff_id : null
          const idempKey = typeof obs.idempotency_key === 'string' ? obs.idempotency_key : null
          const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
          if (uiStatus === 'PASS' && options.databaseContainer && shiftId && segmentId && origRegId && repRegId
            && origStaffId && repStaffId && uuidRe.test(replacementId ?? '') && uuidRe.test(incidentId ?? '') && uuidRe.test(idempKey ?? '')) {
            const d01Fixture = options.browserFixtures?.d01BrowserReplacement
            const d01Db = JSON.parse(readDatabase(
              options.databaseContainer,
              `SELECT jsonb_build_object(
                'receipt_exact', (SELECT count(*)::integer FROM public.rc19_shift_assignment_replacements r WHERE r.id=${sqlLiteral(replacementId)}::uuid AND r.shift_id=${sqlLiteral(shiftId)} AND r.old_user_id=${sqlLiteral(origStaffId)} AND r.replacement_user_id=${sqlLiteral(repStaffId)} AND r.idempotency_key=${sqlLiteral(idempKey)}::uuid),
                'incident_linked', (SELECT count(*)::integer FROM private.rc19_staff_incidents i WHERE i.id=${sqlLiteral(incidentId)}::uuid AND i.shift_id=${sqlLiteral(shiftId)} AND i.staffing_segment_id=${sqlLiteral(segmentId)} AND i.original_registration_id=${sqlLiteral(origRegId)} AND i.original_staff_id=${sqlLiteral(origStaffId)} AND i.replacement_registration_id=${sqlLiteral(repRegId)} AND i.replacement_staff_id=${sqlLiteral(repStaffId)} AND i.replacement_receipt_id=${sqlLiteral(replacementId)}::uuid AND i.incident_type='skip' AND i.review_state='pending'),
                'original_removed', (SELECT count(*)::integer FROM public.shift_registrations r WHERE r.id=${sqlLiteral(origRegId)} AND r.shift_id=${sqlLiteral(shiftId)} AND r.staffing_segment_id=${sqlLiteral(segmentId)} AND r.user_id=${sqlLiteral(origStaffId)} AND r.status='removed'),
                'replacement_assigned', (SELECT count(*)::integer FROM public.shift_registrations r WHERE r.id=${sqlLiteral(repRegId)} AND r.shift_id=${sqlLiteral(shiftId)} AND r.staffing_segment_id=${sqlLiteral(segmentId)} AND r.user_id=${sqlLiteral(repStaffId)} AND r.status='manually_assigned'),
                'k01_preserved', (SELECT count(*)::integer FROM public.shift_registrations r WHERE r.id=${sqlLiteral(d01Fixture?.k01RegistrationId ?? '')} AND r.shift_id=${sqlLiteral(shiftId)} AND r.staffing_segment_id=${sqlLiteral(d01Fixture?.k01SegmentId ?? '')} AND r.user_id=${sqlLiteral(d01Fixture?.k01StaffId ?? '')} AND r.status='manually_assigned' AND r.version=${Number(d01Fixture?.k01Version ?? 0)}),
                'k03_preserved', (SELECT count(*)::integer FROM public.shift_registrations r WHERE r.id=${sqlLiteral(d01Fixture?.k03RegistrationId ?? '')} AND r.shift_id=${sqlLiteral(shiftId)} AND r.staffing_segment_id=${sqlLiteral(d01Fixture?.k03SegmentId ?? '')} AND r.user_id=${sqlLiteral(d01Fixture?.k03StaffId ?? '')} AND r.status='manually_assigned' AND r.version=${Number(d01Fixture?.k03Version ?? 0)}),
                'other_segments_total', (SELECT count(*)::integer FROM public.shift_registrations r WHERE r.shift_id=${sqlLiteral(shiftId)} AND r.staffing_segment_id IS DISTINCT FROM ${sqlLiteral(segmentId)}),
                'replacement_inherited_skips', (SELECT count(*)::integer FROM private.rc19_staff_incidents i WHERE i.shift_id=${sqlLiteral(shiftId)} AND i.original_staff_id=${sqlLiteral(repStaffId)} AND i.incident_type IN ('skip','absent'))
              )::text`
            ))
            const passed = d01Db.receipt_exact === 1
              && d01Db.incident_linked === 1
              && d01Db.original_removed === 1
              && d01Db.replacement_assigned === 1
              && d01Db.k01_preserved === 1
              && d01Db.k03_preserved === 1
              && d01Db.other_segments_total === 2
              && d01Db.replacement_inherited_skips === 0
            if (passed) {
              readback = {
                role: 'admin',
                status: 'passed',
                matches_expected: true,
                fixture_identity: {
                  shift_id: shiftId,
                  segment_id: segmentId,
                  replacement_id: replacementId,
                  incident_id: incidentId,
                  original_registration_id: origRegId,
                  replacement_registration_id: repRegId,
                  original_staff_id: origStaffId,
                  replacement_staff_id: repStaffId,
                  idempotency_key: idempKey,
                },
                source: 'Independent PostgreSQL readback confirms atomic replacement receipt, linked pending skip incident, original removed registration, replacement manually_assigned registration on exact K02 segment, populated K01/K03 registrations preserved byte-for-version untouched, and zero inherited skip violations.',
              }
            } else {
              readback = {
                role: 'admin',
                status: 'failed',
                matches_expected: false,
                fixture_identity: { shift_id: shiftId, segment_id: segmentId, replacement_id: replacementId, incident_id: incidentId, db: d01Db },
                source: `PostgreSQL D01 atomic replacement readback mismatch: ${JSON.stringify(d01Db)}`,
              }
            }
          } else {
            readback = {
              role: 'admin',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'Post-mutation independent PostgreSQL readback requires valid replacement_id, incident_id, idempotency_key, and registration IDs from browser execution.',
            }
          }
        }
        if (titleCaseId === 'D02') {
          const d02 = options.browserFixtures?.d02Attendance
          if (uiStatus === 'PASS' && options.databaseContainer && d02?.shiftId && d02?.k01SegmentId && d02?.k03SegmentId
            && d02?.k01AssignmentId && d02?.k03AssignmentId) {
            const d02Db = JSON.parse(readDatabase(
              options.databaseContainer,
              `SELECT jsonb_build_object(
                'k01_strictly_narrower', (SELECT count(*)::integer FROM public.shift_staffing_segments s JOIN public.shifts sh ON sh.id=s.shift_id WHERE s.id=${sqlLiteral(d02.k01SegmentId)} AND s.shift_id=${sqlLiteral(d02.shiftId)} AND (s.start_at > sh.start_at OR s.end_at < sh.end_at)),
                'k03_strictly_narrower', (SELECT count(*)::integer FROM public.shift_staffing_segments s JOIN public.shifts sh ON sh.id=s.shift_id WHERE s.id=${sqlLiteral(d02.k03SegmentId)} AND s.shift_id=${sqlLiteral(d02.shiftId)} AND (s.start_at > sh.start_at OR s.end_at < sh.end_at)),
                'k01_assignment_linked', (SELECT count(*)::integer FROM public.shift_registrations r WHERE r.id=${sqlLiteral(d02.k01AssignmentId)} AND r.shift_id=${sqlLiteral(d02.shiftId)} AND r.staffing_segment_id=${sqlLiteral(d02.k01SegmentId)} AND r.user_id=${sqlLiteral(d02.k01MemberId)} AND r.status='manually_assigned'),
                'k03_assignment_linked', (SELECT count(*)::integer FROM public.shift_registrations r WHERE r.id=${sqlLiteral(d02.k03AssignmentId)} AND r.shift_id=${sqlLiteral(d02.shiftId)} AND r.staffing_segment_id=${sqlLiteral(d02.k03SegmentId)} AND r.user_id=${sqlLiteral(d02.k03MemberId)} AND r.status='manually_assigned'),
                'browser_shift_segments', (SELECT count(*)::integer FROM public.shift_staffing_segments s WHERE s.shift_id=${sqlLiteral(options.browserFixtures.shiftA)} AND ((s.segment_index=1 AND to_char(s.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI')='10:00' AND to_char(s.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI')='12:00') OR (s.segment_index=2 AND to_char(s.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI')='12:00' AND to_char(s.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI')='14:00')))
              )::text`
            ))
            const passed = d02Db.k01_strictly_narrower === 1
              && d02Db.k03_strictly_narrower === 1
              && d02Db.k01_assignment_linked === 1
              && d02Db.k03_assignment_linked === 1
              && d02Db.browser_shift_segments === 2
              && d02.inWindowContextMatched === true
              && d02.outsideWindowRejected === true
              && d02.missingPhotoRejected === true
              && d02.missingAssignmentRejected === true
            if (passed) {
              readback = {
                role: 'member',
                status: 'passed',
                matches_expected: true,
                fixture_identity: {
                  shift_id: d02.shiftId,
                  k01_segment_id: d02.k01SegmentId,
                  k03_segment_id: d02.k03SegmentId,
                  k01_assignment_id: d02.k01AssignmentId,
                  k03_assignment_id: d02.k03AssignmentId,
                  browser_shift_id: options.browserFixtures.shiftA,
                  in_window_context_matched: true,
                  outside_window_rejected: true,
                  missing_photo_rejected: true,
                  missing_assignment_rejected: true,
                },
                source: 'Independent PostgreSQL readback and live RPC execution confirm segment-bounded attendance windows distinct from parent shift: K01 in-window context returns exact segment bounds, K03 inside parent shift but outside K03 window fails closed with ATTENDANCE_OUTSIDE_WINDOW, and missing photo/assignment fail closed.',
              }
            } else {
              readback = {
                role: 'member',
                status: 'failed',
                matches_expected: false,
                fixture_identity: { shift_id: d02.shiftId, db: d02Db, checks: d02 },
                source: `PostgreSQL D02 attendance segment boundary readback mismatch: ${JSON.stringify(d02Db)}`,
              }
            }
          } else {
            readback = {
              role: 'member',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'Post-execution independent PostgreSQL readback requires live D02 attendance boundary fixture context.',
            }
          }
        }
        if (titleCaseId === 'D04') {
          const d04 = options.browserFixtures?.d04Overnight
          if (uiStatus === 'PASS' && options.databaseContainer && options.browserFixtures && d04?.shiftId && d04?.technicalIncidentId) {
            const agencyId = options.browserFixtures.agencyId
            const d04Db = JSON.parse(readDatabase(
              options.databaseContainer,
              `SELECT jsonb_build_object(
                'technical_overnight_unknown_exact', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE i.id=${sqlLiteral(d04.technicalIncidentId)}::uuid AND i.shift_id=${sqlLiteral(d04.shiftId)} AND s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.operational_role='technical' AND i.business_date='2099-11-30' AND i.incident_type='late' AND i.review_state='confirmed' AND i.verified_late_minutes IS NULL AND (s.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = date '2099-12-01'),
                'december_host_count', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.business_date >= '2099-12-01' AND i.business_date <= '2099-12-31' AND i.operational_role='host'),
                'december_support_count', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.business_date >= '2099-12-01' AND i.business_date <= '2099-12-31' AND i.operational_role='support'),
                'december_technical_leak', (SELECT count(*)::integer FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE s.authoritative_agency_id=${sqlLiteral(agencyId)}::uuid AND i.business_date >= '2099-12-01' AND i.business_date <= '2099-12-31' AND i.operational_role='technical')
              )::text`
            ))
            const passed = d04Db.technical_overnight_unknown_exact === 1
              && d04Db.december_host_count === 1
              && d04Db.december_support_count === 1
              && d04Db.december_technical_leak === 0
            if (passed) {
              readback = {
                role: 'leader',
                status: 'passed',
                matches_expected: true,
                fixture_identity: {
                  overnight_period: '2099-11',
                  overnight_shift_id: d04.shiftId,
                  technical_incident_id: d04.technicalIncidentId,
                  technical_staff_id: d04.technicalStaffId,
                  unknown_late_minutes_count: 1,
                  december_host_count: 1,
                  december_support_count: 1,
                  december_technical_leak: 0,
                },
                source: 'Independent PostgreSQL readback confirms Technical-role confirmed late incident with NULL (unknown) minutes on overnight shift 2099-11-30 22:00-02:00 ICT stays attributed to business month 2099-11 without leaking into 2099-12, alongside Host and Support coverage.',
              }
            } else {
              readback = {
                role: 'leader',
                status: 'failed',
                matches_expected: false,
                fixture_identity: { overnight_shift_id: d04.shiftId, technical_incident_id: d04.technicalIncidentId, db: d04Db },
                source: `PostgreSQL D04 readback mismatch: ${JSON.stringify(d04Db)}`,
              }
            }
          } else {
            readback = {
              role: 'leader',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'Post-execution independent PostgreSQL readback requires overnight Technical incident fixture context.',
            }
          }
        }
        if(titleCaseId==='D07-D09-PRIVACY'){
          const f=options.browserFixtures
          if(uiStatus==='PASS'&&f&&options.databaseContainer){
            const q=sqlLiteral(f.reportId)
            const rows=JSON.parse(readDatabase(options.databaseContainer,`SELECT coalesce(jsonb_agg(jsonb_build_object('version',revision_version,'source',source_snapshot,'external',external_projection) ORDER BY revision_version),'[]')::text FROM private.rc19_report_revision_sources WHERE report_id=${q} AND revision_version IN (${Number(f.approvedSummaryRevision)},${Number(f.approvedSummaryRevisionB)})`))
            let notes=0,incidents=0
            const sensitive=new Set()
            for(const row of rows){
              notes+=row.source?.notes?.length??0
              incidents+=row.source?.incidents?.length??0
              for(const n of row.source?.notes??[])for(const v of [n.noteId,n.authorId,n.affectedUserId,n.canonicalIncidentId,n.note])if(typeof v==='string'&&v.length>=8)sensitive.add(v)
              for(const i of row.source?.incidents??[])for(const v of [i.incidentId,i.originalStaffId,i.replacementStaffId,i.originalRegistrationId,i.replacementRegistrationId,i.reason,i.evidenceReferenceId])if(typeof v==='string'&&v.length>=8)sensitive.add(v)
            }
            const ok=rows.length===2&&rows.every(row=>row.source?.notes?.length>0&&row.source?.incidents?.length>0&&row.external&&!Object.hasOwn(row.external,'sourceSnapshot'))
              &&rows[0].version===f.approvedSummaryRevision&&rows[1].version===f.approvedSummaryRevisionB
              &&rows[0].external.operationalSummary?.content===f.approvedSummaryContent&&rows[1].external.operationalSummary?.content===f.approvedSummaryContentB
              &&rows.every(row=>[...sensitive].every(value=>!JSON.stringify(row.external).includes(value)))
            readback={role:'admin',status:ok?'passed':'failed',matches_expected:ok,fixture_identity:{report_id:f.reportId,approved_revision:f.approvedSummaryRevision,approved_revision_b:f.approvedSummaryRevisionB,internal_note_count:notes,internal_incident_count:incidents},source:'Independent nonempty internal source snapshots and persisted external projection A/B exact content and no private values.'}
          }
        }
        if(titleCaseId==='D08-DETAIL'){
          const f=options.browserFixtures?.d08Detail
          if(uiStatus==='PASS'&&f&&options.databaseContainer){
            const original=staffHistoryRows(options.databaseContainer,f.original.id), replacement=staffHistoryRows(options.databaseContainer,f.replacement.id), support=staffHistoryRows(options.databaseContainer,f.support.id)
            const ids=items=>items.map(i=>i.id).sort().join(',')
            const expected={original_staff_id:f.original.id,replacement_staff_id:f.replacement.id,support_staff_id:f.support.id,original_ids:ids(original),replacement_ids:ids(replacement),support_ids:ids(support),restored_ids:ids(original)}
            const ok=original.length===2&&replacement.length===0&&ids(original)===f.originalIds.join(',')&&ids(support)===f.supportIds.join(',')
              &&original.some(i=>i.id===options.browserFixtures.pendingIncidentId&&i.state==='pending')
              &&original.some(i=>i.replacement===f.replacement.id)
              &&support.some(i=>i.id===options.browserFixtures.confirmedIncidentId&&i.state==='confirmed'&&i.late===7)
            readback={role:'admin',status:ok?'passed':'failed',matches_expected:ok,fixture_identity:expected,source:'Independent original-subject history rows, exact replacement non-inheritance and confirmed late minutes.'}
          }
        }
        if(titleCaseId==='D08-ARRIVAL-UI'){
          const a=options.browserFixtures?.d08ArrivalUi,f=a
          const identity=observation?.fixture_identity
          if(uiStatus==='PASS'&&f&&a&&options.databaseContainer&&/^[a-f0-9-]{36}$/u.test(identity?.incident_id??'')){
            const q=sqlLiteral(f.shiftId),id=sqlLiteral(identity.incident_id)
            const db=JSON.parse(readDatabase(options.databaseContainer,`SELECT jsonb_build_object(
              'incident',(SELECT to_jsonb(i) FROM private.rc19_staff_incidents i WHERE i.id=${id}::uuid AND i.shift_id=${q}),
              'incident_count',(SELECT count(*) FROM private.rc19_staff_incidents WHERE shift_id=${q}),
              'revisions',(SELECT coalesce(jsonb_agg(jsonb_build_object('action',action,'version',version,'actor',actor_id,'verification',snapshot->'arrival_verification') ORDER BY version),'[]') FROM private.rc19_standalone_incident_revisions WHERE incident_id=${id}::uuid),
              'verification_receipts',(SELECT count(*) FROM private.rc19_standalone_incident_requests WHERE payload->>'action'='verify_lateness' AND payload->>'incident'=${id}),
              'neutral_notes',(SELECT count(*) FROM public.shift_operational_notes WHERE canonical_incident_id=${id}::uuid AND shift_id=${q} AND note='Staff event recorded for authorized review.'),
              'ops_event',(SELECT id FROM public.self_attendance_events WHERE id=${sqlLiteral(a.eventId)}::uuid AND shift_id=${q} AND assignment_id=${sqlLiteral(f.assignmentId)} AND event_kind='check_in'),
              'deadline',(SELECT start_at-interval '15 minutes' FROM public.shift_staffing_segments WHERE id=${sqlLiteral(f.segmentId)} AND shift_id=${q}),
              'segment_not_parent',(SELECT s.start_at<g.start_at FROM public.shifts s JOIN public.shift_staffing_segments g ON g.shift_id=s.id WHERE s.id=${q} AND g.id=${sqlLiteral(f.segmentId)}))::text`))
            const i=db.incident,r=db.revisions,ops=r[2]?.verification,zalo=r[3]?.verification,adminId=options.browserFixtures.actors.admin.businessUserId
            const expected={shift_id:f.shiftId,assignment_id:f.assignmentId,incident_id:i?.id,ops_event_id:db.ops_event,ops_minutes:ops?.verified_late_minutes,zalo_minutes:zalo?.verified_late_minutes,version:i?.version,source:zalo?.source}
            const ok=i?.id===identity.incident_id&&i.original_registration_id===f.assignmentId&&i.original_staff_id===f.staffId&&i.staffing_segment_id===f.segmentId&&i.version===4&&i.review_state==='confirmed'&&i.verified_late_minutes===7&&db.incident_count===1&&db.neutral_notes===1&&db.verification_receipts===2
              &&isDeepStrictEqual(r.map(x=>[x.action,x.version,x.actor]),[['record',1,adminId],['confirm',2,adminId],['verify_lateness',3,adminId],['verify_lateness',4,adminId]])
              &&db.segment_not_parent===true&&db.ops_event===a.eventId&&ops?.source==='ops_check_in'&&ops.ops_event_id===a.eventId&&ops.evidence_ref===null&&ops.verified_late_minutes===11&&Date.parse(ops.arrival_at)===Date.parse(a.opsArrival)
              &&zalo?.source==='zalo_evidence'&&zalo.ops_event_id===null&&zalo.evidence_ref===a.evidenceRef&&zalo.verified_late_minutes===7&&Date.parse(zalo.arrival_at)===Date.parse(a.zaloArrival)
              &&[ops,zalo].every(v=>v.offset_minutes===15&&Date.parse(v.deadline_at)===Date.parse(db.deadline))
              &&managerIncidentNeutralSnapshot(options.databaseContainer,f.shiftId)===f.neutralSnapshot
              &&arrivalUiAttendanceSnapshot(options.databaseContainer,f.shiftId)===a.attendanceSnapshot
            readback={role:'admin',status:ok?'passed':'failed',matches_expected:ok,fixture_identity:expected,source:'Independent exact two source revisions/receipts, deadline, note, attendance and operational parity.'}
          }
        }
        if (titleCaseId === 'D04-MANAGER') {
          const f=options.browserFixtures?.d04Manager
          const identity=observation?.fixture_identity
          if(uiStatus==='PASS'&&f&&options.databaseContainer&&identity?.incident_id&&identity?.note_id){
            const q=sqlLiteral(f.shiftId), id=sqlLiteral(identity.incident_id), note=sqlLiteral(identity.note_id)
            const db=JSON.parse(readDatabase(options.databaseContainer,`SELECT jsonb_build_object(
              'incident',(SELECT to_jsonb(i) FROM private.rc19_staff_incidents i WHERE i.id=${id}::uuid AND i.shift_id=${q}),
              'incident_count',(SELECT count(*) FROM private.rc19_staff_incidents WHERE shift_id=${q}),
              'note_count',(SELECT count(*) FROM public.shift_operational_notes n WHERE n.id=${note} AND n.shift_id=${q} AND n.canonical_incident_id=${id}::uuid),
              'revisions',(SELECT coalesce(jsonb_agg(jsonb_build_object('action',action,'version',version,'actor',actor_id,'state',snapshot->>'review_state') ORDER BY version),'[]') FROM private.rc19_standalone_incident_revisions WHERE incident_id=${id}::uuid))::text`))
            const i=db.incident, adminId=options.browserFixtures.actors.admin.businessUserId
            const expected={shift_id:f.shiftId,assignment_id:f.assignmentId,staff_id:f.staffId,segment_id:f.segmentId,incident_id:i?.id,note_id:identity.note_id,version:4,review_state:'rejected'}
            const ok=i?.id===identity.incident_id&&i.original_registration_id===f.assignmentId&&i.original_staff_id===f.staffId
              &&i.staffing_segment_id===f.segmentId&&i.business_date===f.businessDate&&i.version===4&&i.review_state==='rejected'&&i.verified_late_minutes===null
              &&db.incident_count===1&&db.note_count===1
              &&isDeepStrictEqual(db.revisions.map(v=>[v.action,v.version,v.actor,v.state]),[['record',1,adminId,'pending'],['confirm',2,adminId,'confirmed'],['correct',3,adminId,'corrected'],['reject',4,adminId,'rejected']])
              &&managerIncidentNeutralSnapshot(options.databaseContainer,f.shiftId)===f.neutralSnapshot
            readback={role:'admin',status:ok?'passed':'failed',matches_expected:ok,fixture_identity:expected,source:'Independent same-runtime incident/note/revisions and unchanged roster/actual/payroll/receipt/shift snapshot.'}
          }
        }
        if (titleCaseId === 'D10') {
          const d10 = options.browserFixtures?.d10Import
          if (uiStatus === 'PASS' && options.databaseContainer && d10?.importBatchId && d10?.reimportBatchId && d10?.shiftId) {
            const d10Db = JSON.parse(readDatabase(
              options.databaseContainer,
              `SELECT jsonb_build_object(
                'batches_confirmed', (SELECT count(*)::integer FROM public.schedule_import_batches b WHERE b.id IN (${sqlLiteral(d10.importBatchId)}, ${sqlLiteral(d10.reimportBatchId)}) AND b.status='confirmed' AND b.deleted_at IS NULL),
                'import_row_imported', (SELECT count(*)::integer FROM public.schedule_import_batch_rows r WHERE r.batch_id=${sqlLiteral(d10.importBatchId)} AND r.outcome='imported' AND r.shift_id=${sqlLiteral(d10.shiftId)}),
                'reimport_row_duplicate', (SELECT count(*)::integer FROM public.schedule_import_batch_rows r WHERE r.batch_id=${sqlLiteral(d10.reimportBatchId)} AND r.outcome='duplicate_skipped'),
                'shift_exact', (SELECT count(*)::integer FROM public.shifts s WHERE s.id=${sqlLiteral(d10.shiftId)} AND s.date=${sqlLiteral(d10.shiftDate)}::date AND s.required_host_count=2 AND s.required_support_count=1 AND s.required_technical_count=0 AND s.deleted_at IS NULL),
                'slot_shift_count', (SELECT count(*)::integer FROM public.shifts s WHERE s.brand_id=${sqlLiteral(options.browserFixtures.brandId)} AND s.date=${sqlLiteral(d10.shiftDate)}::date AND left(s.start_time::text,5)='08:00' AND left(s.end_time::text,5)='22:00' AND s.deleted_at IS NULL),
                'segments_exact', (SELECT count(*)::integer FROM public.shift_staffing_segments seg WHERE seg.shift_id=${sqlLiteral(d10.shiftId)} AND seg.required_technical_count=0 AND ((seg.segment_index=1 AND to_char(seg.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI')='08:00' AND to_char(seg.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI')='12:00' AND seg.required_host_count=2 AND seg.required_support_count=1) OR (seg.segment_index=2 AND to_char(seg.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI')='12:00' AND to_char(seg.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI')='17:00' AND seg.required_host_count=1 AND seg.required_support_count=1) OR (seg.segment_index=3 AND to_char(seg.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI')='17:00' AND to_char(seg.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh','HH24:MI')='22:00' AND seg.required_host_count=2 AND seg.required_support_count=1)))
              )::text`
            ))
            const passed = d10Db.batches_confirmed === 2
              && d10Db.import_row_imported === 1
              && d10Db.reimport_row_duplicate === 1
              && d10Db.shift_exact === 1
              && d10Db.slot_shift_count === 1
              && d10Db.segments_exact === 3
            if (passed) {
              readback = {
                role: 'admin',
                status: 'passed',
                matches_expected: true,
                fixture_identity: {
                  import_batch_id: d10.importBatchId,
                  reimport_batch_id: d10.reimportBatchId,
                  shift_id: d10.shiftId,
                  source_name: d10.sourceName,
                  shift_date: d10.shiftDate,
                  first_outcome: d10.firstOutcome,
                  reimport_outcome: d10.reimportOutcome,
                  segment_count: 3,
                },
                source: 'Independent PostgreSQL readback confirms real KAO-184 import batch confirmation, 3 exact staffing segments with KT0=0 and H2/S1/T0 peaks, and reimport duplicate_skipped detection without duplicating or rewriting the persisted shift.',
              }
            } else {
              readback = {
                role: 'admin',
                status: 'failed',
                matches_expected: false,
                fixture_identity: { import_batch_id: d10.importBatchId, reimport_batch_id: d10.reimportBatchId, shift_id: d10.shiftId, db: d10Db },
                source: `PostgreSQL D10 import/reimport readback mismatch: ${JSON.stringify(d10Db)}`,
              }
            }
          } else {
            readback = {
              role: 'admin',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'Post-execution independent PostgreSQL readback requires real D10 import/confirm/reimport batch IDs.',
            }
          }
        }
        if (titleCaseId === 'D11') {
          const d11 = options.browserFixtures?.d11Storage
          const obs = observation?.fixture_identity ?? {}
          const resourceId = typeof obs.resource_id === 'string' ? obs.resource_id : null
          const grantedMemberId = typeof obs.granted_member_id === 'string' ? obs.granted_member_id : null
          if (uiStatus === 'PASS' && options.databaseContainer && d11?.bucket && d11?.objectPath && resourceId && grantedMemberId) {
            const d11Db = JSON.parse(readDatabase(
              options.databaseContainer,
              `SELECT jsonb_build_object(
                'storage_object_exact', (SELECT count(*)::integer FROM storage.objects o JOIN storage.buckets b ON b.id=o.bucket_id WHERE o.bucket_id=${sqlLiteral(d11.bucket)} AND o.name=${sqlLiteral(d11.objectPath)} AND b.public=false AND (o.metadata->>'size')::bigint=${Number(d11.byteLength)}),
                'canonical_registry_exact',(SELECT count(*)::integer FROM public.storage_resources WHERE id=${sqlLiteral(resourceId)} AND provider='google_drive' AND canonical_id=${sqlLiteral(obs.canonical_id)} AND canonical_url=${sqlLiteral(obs.canonical_url)} AND visibility='granted_users' AND resource_type='guideline'),
                'brand_scope_exact',(SELECT count(*)::integer FROM public.storage_resource_scopes WHERE resource_id=${sqlLiteral(resourceId)} AND brand_id=${sqlLiteral(options.browserFixtures.brandId)}),
                'duplicate_registry_count',(SELECT count(*)::integer FROM public.storage_resources WHERE provider='google_drive' AND canonical_id=${sqlLiteral(obs.canonical_id)}),
                'denied_attendance_rows',(SELECT count(*)::integer FROM public.storage_resources WHERE provider='google_drive' AND canonical_id IN (${sqlLiteral(obs.canonical_id+'_public')},${sqlLiteral(obs.canonical_id+'_brand')})),
                'resource_exact', (SELECT count(*)::integer FROM public.storage_resources r WHERE r.id=${sqlLiteral(resourceId)} AND r.visibility='granted_users'),
                'grant_revoked', (SELECT count(*)::integer FROM public.storage_resource_user_grants g WHERE g.resource_id=${sqlLiteral(resourceId)} AND g.user_id=${sqlLiteral(grantedMemberId)} AND g.revoked_at IS NOT NULL)
              )::text`
            ))
            const passed = d11Db.storage_object_exact === 1
              && d11Db.resource_exact === 1
              && d11Db.grant_revoked === 1
              && d11Db.canonical_registry_exact===1 && d11Db.brand_scope_exact===1 && d11Db.duplicate_registry_count===1 && d11Db.denied_attendance_rows===0
              && d11.memberReadDenied===true && d11.leaderReadDenied===true
              && obs.private_attendance_create_denied===true && obs.duplicate_registry_denied===true && obs.public_redirect_denied===true
              && d11.readbackSha256Match === true
              && d11.anonReadDenied === true
            if (passed) {
              readback = {
                role: 'admin',
                status: 'passed',
                matches_expected: true,
                fixture_identity: {
                  storage_bucket: d11.bucket,
                  storage_object_path: d11.objectPath,
                  sha256: d11.sha256,
                  byte_length: d11.byteLength,
                  anon_denial_status: d11.anonDenialStatus,
                  resource_id: resourceId,
                  granted_member_id: grantedMemberId,
                  grant_revoked: true,
                  canonical_id:obs.canonical_id,
                  canonical_url:obs.canonical_url,
                  brand_id:options.browserFixtures.brandId,
                  member_raw_read_denied:d11.memberReadDenied,
                  leader_raw_read_denied:d11.leaderReadDenied,
                  private_attendance_create_denied:true,
                  duplicate_registry_denied:true,
                  public_redirect_denied:true,
                },
                source: 'Independent PostgreSQL readback confirms Supabase Storage object persistence with byte-exact SHA-256 readback and unauthenticated denial, plus Storage Resource Registry create/member-deny/grant/revoke ACL enforcement (external Google Drive G11 is not claimed).',
              }
            } else {
              readback = {
                role: 'admin',
                status: 'failed',
                matches_expected: false,
                fixture_identity: { bucket: d11.bucket, objectPath: d11.objectPath, resourceId, db: d11Db },
                source: `PostgreSQL D11 storage/ACL readback mismatch: ${JSON.stringify(d11Db)}`,
              }
            }
          } else {
            readback = {
              role: 'admin',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'Post-execution independent PostgreSQL readback requires real Storage upload/hash and Storage Resource Registry grant/revoke IDs.',
            }
          }
        }
        if (titleCaseId === 'CALENDAR-STAFFING-01') {
          const st = options.browserFixtures?.staffingBrowser
          if (uiStatus === 'PASS' && options.databaseContainer && st?.shiftId && st?.k01SegmentId && st?.k02SegmentId
            && st?.pendingHostRegistrationId && st?.cancelledSupportRegistrationId) {
            const stDb = JSON.parse(readDatabase(
              options.databaseContainer,
              `SELECT jsonb_build_object(
                'approved_host_exact', (SELECT count(*)::integer FROM public.shift_registrations r WHERE r.id=${sqlLiteral(st.pendingHostRegistrationId)} AND r.shift_id=${sqlLiteral(st.shiftId)} AND r.staffing_segment_id=${sqlLiteral(st.k01SegmentId)} AND r.user_id=${sqlLiteral(st.memberId)} AND r.operational_role='host' AND r.status='approved'),
                'cancelled_support_exact', (SELECT count(*)::integer FROM public.shift_registrations r WHERE r.id=${sqlLiteral(st.cancelledSupportRegistrationId)} AND r.shift_id=${sqlLiteral(st.shiftId)} AND r.staffing_segment_id=${sqlLiteral(st.k02SegmentId)} AND r.user_id=${sqlLiteral(st.memberId)} AND r.operational_role='support' AND r.status='cancelled')
              )::text`
            ))
            const passed = stDb.approved_host_exact === 1 && stDb.cancelled_support_exact === 1
            if (passed) {
              readback = {
                role: 'admin',
                status: 'passed',
                matches_expected: true,
                fixture_identity: {
                  shift_id: st.shiftId,
                  k01_segment_id: st.k01SegmentId,
                  k02_segment_id: st.k02SegmentId,
                  approved_registration_id: st.pendingHostRegistrationId,
                  cancelled_registration_id: st.cancelledSupportRegistrationId,
                },
                source: 'Independent PostgreSQL readback confirms StaffingActionPanel browser approval persisted status=approved on K01 Host segment and Member cancellation persisted status=cancelled on K02 Support segment without occupying quota.',
              }
            } else {
              readback = {
                role: 'admin',
                status: 'failed',
                matches_expected: false,
                fixture_identity: { shift_id: st.shiftId, db: stDb },
                source: `PostgreSQL CALENDAR-STAFFING-01 readback mismatch: ${JSON.stringify(stDb)}`,
              }
            }
          } else {
            readback = {
              role: 'admin',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'Post-execution independent PostgreSQL readback requires staffingBrowser fixture context.',
            }
          }
        }
        if (titleCaseId === 'PAY-01') {
          const obs = observation?.fixture_identity ?? {}
          if (uiStatus === 'PASS' && options.databaseContainer && options.browserFixtures
            && Number(obs.member_payroll_denied) === 403 && Number(obs.leader_payroll_denied) === 403) {
            const memberId = options.browserFixtures.actors.member.businessUserId
            const leaderId = options.browserFixtures.actors.leader.businessUserId
            const adminId = options.browserFixtures.actors.admin.businessUserId
            const payDb = JSON.parse(readDatabase(
              options.databaseContainer,
              `SELECT jsonb_build_object(
                'member_role_exact', (SELECT count(*)::integer FROM public.business_users u WHERE u.id=${sqlLiteral(memberId)} AND u.system_permission='member' AND u.status='active'),
                'leader_role_exact', (SELECT count(*)::integer FROM public.business_users u WHERE u.id=${sqlLiteral(leaderId)} AND u.system_permission='leader' AND u.status='active'),
                'admin_role_exact', (SELECT count(*)::integer FROM public.business_users u WHERE u.id=${sqlLiteral(adminId)} AND u.system_permission='admin' AND u.status='active')
              )::text`
            ))
            const passed = payDb.member_role_exact === 1 && payDb.leader_role_exact === 1 && payDb.admin_role_exact === 1
            if (passed) {
              readback = {
                role: 'member',
                status: 'passed',
                matches_expected: true,
                fixture_identity: {
                  member_id: memberId,
                  member_payroll_denied: 403,
                  leader_payroll_denied: 403,
                },
                source: 'Independent PostgreSQL readback confirms canonical active member/leader/admin permissions matching observed 403 denials on /api/workforce/payroll and authorized My Payslip rendering.',
              }
            } else {
              readback = {
                role: 'member',
                status: 'failed',
                matches_expected: false,
                fixture_identity: { member_id: memberId, db: payDb },
                source: `PostgreSQL PAY-01 readback mismatch: ${JSON.stringify(payDb)}`,
              }
            }
          } else {
            readback = {
              role: 'member',
              status: 'not_asserted_by_browser_suite',
              matches_expected: false,
              source: 'Post-execution independent PostgreSQL readback requires verified 403 payroll RBAC denials.',
            }
          }
        }
        const expectedReportId = typeof observation?.fixture_identity?.report_id === 'string'
          ? observation.fixture_identity.report_id : null
        const failureCauseClassification = uiStatus === 'FAIL'
          ? classifyBrowserFailure({ caseId: titleCaseId ?? '', failureClass,
            observation: observation ? {
              ...observation,
              collection_reads: (observation.collection_reads ?? []).map(read => ({
                ...read, row_ids: read.rowIds,
              })),
            } : null, expectedReportId })
          : null
        const authenticatedActor = observation?.authenticated === true
          && typeof observation?.auth_user_id === 'string' && observation.auth_user_id === observation?.business_user_id
        const authenticatedRoleMatches = readback?.role === observation?.role
        const caseStatus = classifyBrowserCase({
          uiPassed: uiStatus === 'PASS',
          skipped: uiStatus === 'NOT RUN',
          observation,
          actorMatches: authenticatedActor && authenticatedRoleMatches,
          readback,
        })
        const status = caseStatus
        if (authenticatedActor && !isAnonymousDenial) {
          authenticatedTestCount += 1
          authenticatedBrowserInteractionCount += testInteractionCount
        }
        suiteCases.push({
          case_id: titleCaseId ?? `browser:${specItem.title}`,
          actor: isAnonymousDenial ? { role: 'Anonymous' } : {
            role: observation?.role ?? 'unresolved', auth_user_id: observation?.auth_user_id ?? null,
            business_user_id: observation?.business_user_id ?? null,
            fixture_identity: observation?.fixture_identity ?? null,
          },
          expected: specItem.title,
          actual: {
            rpc_code: uiStatus,
            expected_route: observation?.expected_routes?.at(-1) ?? null,
            actual_route: observation?.actual_routes?.at(-1) ?? null,
            response_statuses: observation?.responses ?? [],
            collection_reads: observation?.collection_reads ?? [],
            view_mode: observation?.view_mode ?? null,
            locator_failure_class: failureClass,
            failure_evidence: uiStatus === 'FAIL' ? (observation?.failure ?? actualFailure).slice(0, 1000) : null,
            cause_classification: failureCauseClassification,
          },
          database_readback: readback && uiStatus === 'PASS'
            ? readback
            : { status: 'not_asserted_by_browser_suite', matches_expected: false },
          negative_authorization: {
            tested: isAnonymousDenial || (titleCaseId === 'D05' && observation?.negative_authorization_tested === true),
            passed: uiStatus === 'PASS' && (isAnonymousDenial || (titleCaseId === 'D05'
              && observation?.negative_authorization_tested === true && observation?.negative_authorization_passed === true
              && readback?.matches_expected === true)),
          },
          browser_interaction: { performed: testInteractionCount > 0,
            authenticated: authenticatedActor && !isAnonymousDenial,
            interaction_count: testInteractionCount, status },
          evidence_attempts: evidenceAttempts.map(({ attempt, result_status, observation: attemptObservation }) => ({
            attempt,
            result_status,
            observation_present: attemptObservation !== null,
            actor: attemptObservation ? {
              role: attemptObservation.role ?? null,
              auth_user_id: attemptObservation.auth_user_id ?? null,
              business_user_id: attemptObservation.business_user_id ?? null,
            } : null,
            fixture_identity: attemptObservation?.fixture_identity ?? null,
            authenticated: attemptObservation?.authenticated === true,
            routes: {
              expected: attemptObservation?.expected_routes ?? [],
              actual: attemptObservation?.actual_routes ?? [],
            },
            responses: attemptObservation?.responses ?? [],
            successful_ui_actions: attemptObservation?.successful_ui_actions ?? 0,
            failure: attemptObservation?.failure ?? null,
          })),
          evidence_scope: 'Authenticated Playwright against exact local Next.js app; this UI assertion does not replace independent PostgreSQL readback.',
          status,
        })
      }
    }
  }
  for (const topSuite of playwrightReport.suites ?? []) collectCases(topSuite)
  if (suiteCases.length === 0) stop('BROWSER_ACCEPTANCE_CASES_MISSING')
        const suitePassed = result.status === 0 && stats.expected > 0 && stats.skipped === 0
    && stats.unexpected === 0 && stats.flaky === 0
  const allRequestedCasesPassed = suiteCases.length > 0 && suiteCases.every(item => item.status === 'PASS')
  return {
    app_ready: true,
    readiness_http_status: readiness.status,
    ran: true,
    suite_passed: suitePassed,
    passed: suitePassed && allRequestedCasesPassed,
    authenticated: authenticatedTestCount > 0 && authenticatedBrowserInteractionCount > 0,
    interaction_count: authenticatedBrowserInteractionCount,
    expected: stats.expected,
    skipped: stats.skipped,
    failed: stats.unexpected,
    flaky: stats.flaky,
    cases: suiteCases,
    status: !suitePassed ? 'FAIL' : allRequestedCasesPassed ? 'PASS' : 'BLOCKED',
    blocker: !suitePassed ? null : allRequestedCasesPassed ? null : 'CASE_LEVEL_AUTH_OR_READBACK_EVIDENCE_INCOMPLETE',
  }
}

function candidateSha() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  } catch {
    stop('APPLICATION_GIT_SHA_UNAVAILABLE')
  }
}

function expectedSha() {
  const explicit = process.env.RC19_W4_EXPECTED_APPLICATION_SHA?.trim()
  if (explicit) return explicit
  const runnerTemp = process.env.RUNNER_TEMP?.trim()
  if (!runnerTemp) stop('APPLICATION_SHA_ATTESTATION_REQUIRED')
  const artifact = join(runnerTemp, 'rc19-w4-app-artifact', 'acceptance.json')
  if (!existsSync(artifact)) stop('APPLICATION_SHA_ATTESTATION_MISSING')
  let manifest
  try {
    manifest = JSON.parse(readFileSync(artifact, 'utf8'))
  } catch {
    stop('APPLICATION_SHA_ATTESTATION_INVALID')
  }
  if (manifest?.scope !== 'application-acceptance' || manifest?.deployment !== false
    || manifest?.steps?.runtime?.status !== 'passed'
    || manifest?.steps?.migrations?.status !== 'passed'
    || typeof manifest.application_sha !== 'string') {
    stop('APPLICATION_SHA_ATTESTATION_INVALID')
  }
  return manifest.application_sha
}

function persistWorkflowEvidence(report) {
  const runnerTemp = process.env.RUNNER_TEMP?.trim()
  if (!runnerTemp) return
  const directory = join(runnerTemp, 'rc19-w4-app-artifact')
  const artifact = join(directory, 'acceptance.json')
  if (!existsSync(artifact)) return
  try {
    const current = JSON.parse(readFileSync(artifact, 'utf8'))
    const combined = { ...current, rc19_w4_application_report: report,
      steps: { ...current.steps, application: report } }
    mkdirSync(directory, { recursive: true })
    writeFileSync(artifact, `${JSON.stringify(combined)}\n`, { mode: 0o600 })
  } catch {
    stop('ACCEPTANCE_EVIDENCE_WRITE_FAILED')
  }
}

function validateSha(value) {
  if (!/^[0-9a-f]{40}$/u.test(value)) stop('APPLICATION_SHA_INVALID')
  return value
}

function assertNoRemoteLink() {
  const linkedProject = resolve(root, 'supabase', '.temp', 'project-ref')
  if (existsSync(linkedProject)) stop('REMOTE_SUPABASE_LINK_PRESENT')
  for (const name of ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_URL', 'SUPABASE_PROJECT_REF']) {
    if (process.env[name]?.trim()) stop('REMOTE_SUPABASE_ENV_PRESENT')
  }
}

function safeClient(url, key) {
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
}

function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`
}

function staffHistoryRows(databaseContainer, staffId) {
  return JSON.parse(readDatabase(databaseContainer,`SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'state',review_state,'type',incident_type,'late',verified_late_minutes,'replacement',replacement_staff_id) ORDER BY business_date DESC,id DESC),'[]'::jsonb)::text FROM private.rc19_staff_incidents WHERE original_staff_id=${sqlLiteral(staffId)}`))
}

function managerIncidentNeutralSnapshot(databaseContainer, shiftId) {
  const q=sqlLiteral(shiftId)
  return readDatabase(databaseContainer,`SELECT jsonb_build_object(
    'shift',(SELECT to_jsonb(s) FROM public.shifts s WHERE id=${q}),
    'roster',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY id),'[]') FROM public.shift_registrations r WHERE shift_id=${q}),
    'actual',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY id),'[]') FROM public.workforce_actual_segments a WHERE shift_id=${q}),
    'payroll',(SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.id),'[]') FROM public.workforce_payroll_lines l JOIN public.workforce_actual_segments a ON a.id=l.segment_id WHERE a.shift_id=${q}),
    'receipts',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY id),'[]') FROM public.rc19_shift_assignment_replacements r WHERE shift_id=${q}),
    'photos',(SELECT count(*) FROM public.self_attendance_photo_evidence WHERE shift_id=${q}))::text`)
}

function arrivalUiAttendanceSnapshot(databaseContainer,shiftId){
  const q=sqlLiteral(shiftId)
  return readDatabase(databaseContainer,`SELECT jsonb_build_object(
    'events',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY id),'[]') FROM public.self_attendance_events e WHERE shift_id=${q}),
    'photos',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY id),'[]') FROM public.self_attendance_photo_evidence e WHERE shift_id=${q}))::text`)
}

function databaseFailureCode(prefix, error) {
  const sqlState = typeof error?.code === 'string' && /^[0-9A-Z]{5}$/u.test(error.code)
    ? error.code : 'UNKNOWN'
  const messageToken = typeof error?.message === 'string'
    ? error.message.match(/^[A-Z][A-Z0-9_]{1,119}$/u)?.[0]
    : null
  return `${prefix}_${sqlState}_${messageToken ?? 'UNKNOWN'}`
}

function seedSyntheticAgencyFixtures(databaseContainer, marker, actors, shifts) {
  if (!/^supabase_db_[a-z0-9-]+$/u.test(databaseContainer)) stop('DATABASE_CONTAINER_INVALID')
  const agencyIds = { inScope: randomUUID(), outOfScope: randomUUID() }
  const sourceSystem = 'rc19-disposable-acceptance-fixture'
  const sourceVersion = marker
  const agencyKeys = {
    inScope: `synthetic-${randomUUID()}`,
    outOfScope: `synthetic-${randomUUID()}`,
  }
  const sourceHash = value => createHash('sha256').update(value).digest('hex')
  const agencies = [
    [agencyIds.inScope, agencyKeys.inScope, 'Synthetic in-scope Agency'],
    [agencyIds.outOfScope, agencyKeys.outOfScope, 'Synthetic out-of-scope Agency'],
  ]
  const memberships = [
    [actors.leader.id, agencyIds.inScope, 'leader-in-scope', 'active'],
    [actors.member.id, agencyIds.inScope, 'member-in-scope', 'active'],
    [actors.realtimeMember.id, agencyIds.inScope, 'realtime-member-in-scope', 'active'],
    [actors.d04Host.id, agencyIds.inScope, 'd04-standalone-host-in-scope', 'active'],
    [actors.memberSupport.id, agencyIds.inScope, 'member-support-in-scope', 'active'],
    [actors.memberUnassigned.id, agencyIds.inScope, 'member-unassigned-in-scope', 'active'],
    [actors.memberBrowserCandidate.id, agencyIds.inScope, 'member-browser-clear-candidate', 'active'],
    [actors.leaderOtherBrand.id, agencyIds.outOfScope, 'leader-other-brand', 'active'],
    [actors.memberOutAgency.id, agencyIds.outOfScope, 'member-out-of-scope', 'active'],
    [actors.leaderRevoked.id, agencyIds.inScope, 'leader-revoked', 'revoked'],
  ]
  const lines = ['BEGIN']
  for (const [id, key, name] of agencies) {
    const digest = sourceHash(`${marker}:${key}:${name}`)
    lines.push(`INSERT INTO private.rc19_agencies (id,source_system,authoritative_key,display_name,source_version,source_snapshot_sha256) VALUES (${sqlLiteral(id)},${sqlLiteral(sourceSystem)},${sqlLiteral(key)},${sqlLiteral(name)},${sqlLiteral(sourceVersion)},${sqlLiteral(digest)})`)
  }
  lines.push(`UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)} WHERE id=${sqlLiteral(shifts.inScope)}`)
  lines.push(`UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)} WHERE id=${sqlLiteral(shifts.realtime)}`)
  lines.push(`UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)} WHERE id=${sqlLiteral(shifts.browserA)}`)
  lines.push(`UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)} WHERE id=${sqlLiteral(shifts.browserB)}`)
  lines.push(`UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)} WHERE id=${sqlLiteral(shifts.swap)}`)
  lines.push(`UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)} WHERE id=${sqlLiteral(shifts.swapConflict)}`)
  for (const fixture of shifts.agencyFilterRows ?? []) {
    const agencyId = fixture.brandId === shifts.inScopeBrandId ? agencyIds.inScope : agencyIds.outOfScope
    lines.push(`UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyId)} WHERE id=${sqlLiteral(fixture.shiftId)}`)
  }
  lines.push(`UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.outOfScope)} WHERE id=${sqlLiteral(shifts.outOfScope)}`)
  // Pin mode immediately after creation. Never reopen a completed shift.
  lines.push(`DO $rc19_fixture$ BEGIN IF NOT EXISTS (SELECT 1 FROM public.shifts WHERE id=${sqlLiteral(shifts.d01)} AND status='scheduled' AND status_mode='manual') THEN RAISE EXCEPTION 'D01_FIXTURE_STATUS_TRANSITIONED'; END IF; END $rc19_fixture$`)
  lines.push(`UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)} WHERE id=${sqlLiteral(shifts.d01)} AND status='scheduled' AND status_mode='manual'`)
  // D01 is a historical emergency replacement at the previous day's segment boundary.
  // Keep this synthetic membership effective before that timestamp so the production
  // temporal-membership trigger evaluates the fixture actor as a valid original subject.
  const effectiveFrom = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
  const now = new Date().toISOString()
  for (const [businessUserId, agencyId, recordKey, status] of memberships) {
    const digest = sourceHash(`${marker}:${businessUserId}:${agencyId}:${recordKey}:${status}`)
    const revoked = status === 'revoked'
    lines.push(`INSERT INTO private.rc19_business_user_agency_memberships (business_user_id,agency_id,effective_from,effective_until,status,revoked_at,source_system,source_user_key,source_agency_key,source_record_key,source_version,source_snapshot_sha256) VALUES (${sqlLiteral(businessUserId)},${sqlLiteral(agencyId)},${sqlLiteral(effectiveFrom)},${revoked ? sqlLiteral(now) : 'NULL'},${sqlLiteral(status)},${revoked ? sqlLiteral(now) : 'NULL'},${sqlLiteral(sourceSystem)},${sqlLiteral(businessUserId)},${sqlLiteral(agencyId)},${sqlLiteral(`${marker}:${recordKey}`)},${sqlLiteral(sourceVersion)},${sqlLiteral(digest)})`)
  }
  lines.push('COMMIT')
  lines.push(`SELECT 'MEMBERSHIP|' || business_user_id || '|' || agency_id::text || '|' || status FROM private.rc19_business_user_agency_memberships WHERE source_system=${sqlLiteral(sourceSystem)} AND source_version=${sqlLiteral(sourceVersion)} ORDER BY source_record_key`)
  try {
    const output = execFileSync('docker', [
      'exec', databaseContainer, 'psql', '-U', 'postgres', '-d', 'postgres',
      '-v', 'ON_ERROR_STOP=1', '-Atqc', `${lines.join(';')};`,
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    const membershipRows = output.trim().split('\n').filter(row => row.startsWith('MEMBERSHIP|'))
      .map(row => {
        const [, businessUserId, agencyId, status] = row.split('|')
        return { businessUserId, agencyId, status }
      })
    return { agencyIds, membershipRows }
  } catch {
    stop('AGENCY_FIXTURE_PROVISIONING_FAILED')
  }
}

function readDatabase(databaseContainer, query) {
  if (!/^supabase_db_[a-z0-9-]+$/u.test(databaseContainer)) stop('DATABASE_CONTAINER_INVALID')
  try {
    return execFileSync('docker', ['exec', databaseContainer, 'psql', '-U', 'postgres', '-d', 'postgres',
      '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-Atqc', query], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch (error) {
    const stderr = String(error?.stderr ?? '')
    const sqlState = stderr.match(/ERROR:\s+([0-9A-Z]{5}):/u)?.[1] ?? 'UNKNOWN'
    const messageToken = stderr.match(/ERROR:\s+[0-9A-Z]{5}:\s*([A-Z][A-Z0-9_]{1,119})\b/u)?.[1]
    const objectName = stderr.match(/(?:column|constraint|relation) "([a-z][a-z0-9_]{0,62})"/iu)?.[1]?.toUpperCase()
    stop(`DATABASE_READBACK_FAILED_${sqlState}_${messageToken ?? objectName ?? 'UNKNOWN'}`)
  }
}

function seedSyntheticIncidents(databaseContainer, marker, actors, shifts, assignments, segments) {
  const host = assignments.find(row => row.user_id === actors.member.id)
  const support = assignments.find(row => row.user_id === actors.memberSupport.id)
  const hostSegment = segments.find(row => row.shift_id === shifts.inScope && row.segment_index === 1)
  const supportSegment = segments.find(row => row.shift_id === shifts.inScope && row.segment_index === 2)
  if (!host || !support || !hostSegment || !supportSegment) stop('WORKFORCE_INCIDENT_FIXTURE_SOURCE_MISSING')
  const pendingId = randomUUID()
  const confirmedId = randomUUID()
  const fixtureAdminId = sqlLiteral(actors.admin.id)
  const statements = [
    'BEGIN',
    // The privileged fixture connection supplies the verified synthetic Admin's request identity
    // for this seed transaction; the Agency trigger remains enabled and validates actor status,
    // Agency scope, and each incident subject against canonical membership rows.
    `DO $rc19_fixture$ BEGIN PERFORM set_config('request.jwt.claim.sub', ${fixtureAdminId}, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', ${fixtureAdminId}, 'role', 'authenticated')::text, true); END $rc19_fixture$`,
    `INSERT INTO private.rc19_staff_incidents (id,shift_id,staffing_segment_id,original_registration_id,original_staff_id,operational_role,business_date,incident_type,review_state,effective_at,reason,created_by) VALUES (${sqlLiteral(pendingId)}::uuid,${sqlLiteral(shifts.inScope)},${sqlLiteral(hostSegment.id)},${sqlLiteral(host.id)},${sqlLiteral(actors.member.id)},'host','2099-12-01','skip','pending','2099-12-01T12:00:00Z',${sqlLiteral(`${marker} synthetic pending incident`)},${sqlLiteral(actors.admin.id)})`,
    `INSERT INTO private.rc19_staff_incidents (id,shift_id,staffing_segment_id,original_registration_id,original_staff_id,operational_role,business_date,incident_type,review_state,effective_at,reason,verified_late_minutes,created_by) VALUES (${sqlLiteral(confirmedId)}::uuid,${sqlLiteral(shifts.inScope)},${sqlLiteral(supportSegment.id)},${sqlLiteral(support.id)},${sqlLiteral(actors.memberSupport.id)},'support','2099-12-01','late','confirmed','2099-12-01T13:00:00Z',${sqlLiteral(`${marker} synthetic confirmed incident`)},7,${sqlLiteral(actors.admin.id)})`,
    'COMMIT',
    `SELECT count(*) FROM private.rc19_staff_incidents WHERE id IN (${sqlLiteral(pendingId)}::uuid,${sqlLiteral(confirmedId)}::uuid)`,
  ]
  if (readDatabase(databaseContainer, `${statements.join(';')};`) !== '2') stop('WORKFORCE_INCIDENT_FIXTURE_READBACK_MISMATCH')
  return { pendingId, confirmedId }
}

async function requireNoError(result, code) {
  if (result.error) stop(databaseFailureCode(code, result.error))
  return result.data
}

async function createActor(service, url, anonKey, role, email, password, suffix) {
  const authResult = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { system_permission: role, business_user_id: '' },
    user_metadata: { full_name: `RC19 synthetic ${suffix}` },
  })
  const created = await requireNoError(authResult, `AUTH_FIXTURE_CREATE_FAILED_${suffix.toUpperCase()}`)
  if (!created?.user?.id) stop(`AUTH_FIXTURE_CREATE_FAILED_${suffix.toUpperCase()}`)
  const authId = created.user.id
  const metadata = await service.auth.admin.updateUserById(authId, {
    app_metadata: { system_permission: role, business_user_id: authId },
  })
  await requireNoError(metadata, `AUTH_FIXTURE_METADATA_FAILED_${suffix.toUpperCase()}`)

  const businessUser = {
    id: authId,
    auth_user_id: authId,
    email,
    full_name: `RC19 synthetic ${suffix}`,
    role: role === 'member' ? 'staff' : role,
    system_permission: role,
    operational_roles: role === 'member' ? ['host', 'support'] : ['host', 'support', 'technical'],
    status: 'active',
    account_status: 'active',
    email_verified: true,
    auth_provider: 'email',
    join_date: '2099-01-01',
  }
  const inserted = await service.from('business_users').insert(businessUser)
  await requireNoError(inserted, `BUSINESS_USER_FIXTURE_CREATE_FAILED_${suffix.toUpperCase()}`)

  const client = safeClient(url, anonKey)
  const signedIn = await client.auth.signInWithPassword({ email, password })
  if (signedIn.error || !signedIn.data.session) stop(`AUTH_FIXTURE_LOGIN_FAILED_${suffix.toUpperCase()}`)
  const userResult = await client.auth.getUser()
  if (userResult.error || !userResult.data.user
    || userResult.data.user.id !== authId
    || userResult.data.user.app_metadata?.system_permission !== role
    || userResult.data.user.app_metadata?.business_user_id !== authId) {
    stop(`AUTH_FIXTURE_IDENTITY_FAILED_${suffix.toUpperCase()}`)
  }
  const mapping = await service.from('business_users')
    .select('id,auth_user_id,email,system_permission,status,account_status,deleted_at,archived_at')
    .eq('id', authId)
    .maybeSingle()
  const row = await requireNoError(mapping, `BUSINESS_USER_MAPPING_READ_FAILED_${suffix.toUpperCase()}`)
  if (!row || row.id !== authId || row.auth_user_id !== authId || row.email !== email
    || row.system_permission !== role || row.status !== 'active' || row.account_status !== 'active'
    || row.deleted_at !== null || row.archived_at !== null) {
    stop(`BUSINESS_USER_MAPPING_MISMATCH_${suffix.toUpperCase()}`)
  }
  return { id: authId, email, client }
}

function segment(segmentIndex, startTime, endTime, operationalRole) {
  return {
    segment_index: segmentIndex,
    start_time: startTime,
    end_time: endTime,
    required_host_count: operationalRole === 'host' ? 1 : 0,
    required_support_count: operationalRole === 'support' ? 1 : 0,
    required_technical_count: operationalRole === 'technical' ? 1 : 0,
    planned_host_names: [],
    planned_support_names: [],
    planned_technical_names: [],
  }
}

function pinFreshScheduledFixture({ databaseContainer, marker, shiftId, title, brandId }) {
  const runtime = /^RC19_W4_APPLICATION_([0-9]+)_([0-9]+)$/u.exec(marker)
  if (!runtime || databaseContainer !== `supabase_db_rc19-w4-${runtime[1]}-${runtime[2]}`
    || !/^RC19 acceptance [a-f0-9-]{36} /u.test(title)) {
    stop('MANUAL_FIXTURE_RUNTIME_NOT_VERIFIED')
  }
  const changed = readDatabase(databaseContainer, `
    WITH pinned AS (
      UPDATE public.shifts SET status_mode='manual'
      WHERE id=${sqlLiteral(shiftId)} AND title=${sqlLiteral(title)}
        AND brand_id=${sqlLiteral(brandId)} AND status='scheduled'
        AND deleted_at IS NULL AND archived_at IS NULL
        AND current_setting('server_version_num')::integer BETWEEN 170000 AND 179999
        AND EXISTS (SELECT 1 FROM public.rc19_w4_application_runtime_probe WHERE marker=${sqlLiteral(marker)})
      RETURNING id
    ) SELECT count(*) FROM pinned
  `)
  if (changed !== '1') stop('MANUAL_FIXTURE_ALREADY_TRANSITIONED_OR_IDENTITY_MISMATCH')
  const readback = readDatabase(databaseContainer, `
    SELECT status || '|' || status_mode FROM public.shifts
    WHERE id=${sqlLiteral(shiftId)} AND title=${sqlLiteral(title)}
      AND brand_id=${sqlLiteral(brandId)}
  `)
  if (readback !== 'scheduled|manual') stop('MANUAL_FIXTURE_MODE_READBACK_FAILED')
}

async function createShift(admin, service, brandId, platformId, title, date, segmentRows, agencyCode = null, studio = null, options = {}) {
  const result = await admin.rpc('create_shift_with_staffing_segments', {
    p_data: {
      date,
      start_time: options.startTime ?? '10:00',
      end_time: options.endTime ?? '14:00',
      timezone: 'Asia/Ho_Chi_Minh',
      brand_id: brandId,
      platform_id: platformId,
      title,
      required_host_count: options.requiredHostCount ?? 1,
      required_support_count: options.requiredSupportCount ?? 1,
      required_technical_count: options.requiredTechnicalCount ?? 0,
      status: 'scheduled',
      ...(agencyCode ? {
        agency_code: agencyCode,
        execution_source: agencyCode === 'ada' ? 'internal' : 'agency',
      } : {}),
      ...(studio ? { studio } : {}),
    },
    p_segments: segmentRows,
  }).single()
  const row = await requireNoError(result, 'SHIFT_FIXTURE_CREATE_FAILED')
  if (!row?.id) stop('SHIFT_FIXTURE_CREATE_FAILED')
  if (options.manualFixture) {
    pinFreshScheduledFixture({ ...options.manualFixture, shiftId: row.id, title, brandId })
  }
  const persisted = await service.from('shifts').select('id,brand_id,status,status_mode')
    .eq('id', row.id).maybeSingle()
  const stored = await requireNoError(persisted, 'SHIFT_FIXTURE_READBACK_FAILED')
  if (!stored || stored.id !== row.id || stored.brand_id !== brandId || stored.status !== 'scheduled'
    || (options.manualFixture && stored.status_mode !== 'manual')) {
    stop('SHIFT_FIXTURE_READBACK_MISMATCH')
  }
  return row.id
}

async function main() {
  const sha = validateSha(candidateSha())
  if (sha !== validateSha(expectedSha())) stop('APPLICATION_SHA_MISMATCH')
  const targetedBatch = process.env.RC19_W4_TARGETED_BATCH?.trim() ?? ''
  const targetSwapPayrollBatch = ['SWAP_BROWSER_TEMPORAL_PAYROLL_A1_A3', 'SWAP_BROWSER_ONLY'].includes(targetedBatch)
  const targetLifecycle = targetedBatch === 'SWAP_LIFECYCLE_TEMPORAL_A1_A3'
  const targetD03 = targetedBatch === 'D03_CLASSIFICATION_ONLY'
  const targetD08 = targetedBatch === 'D08_VERIFIED_ARRIVAL_ONLY'
  if (targetedBatch && !targetSwapPayrollBatch && !targetLifecycle && !targetD03 && !targetD08) stop('TARGETED_ACCEPTANCE_BATCH_INVALID')
  if ((targetLifecycle || targetD03 || targetD08) && (process.env.RC19_W4_DIAGNOSTIC_ONLY !== 'true'
    || process.env.RC19_W4_RUN_BROWSER_UAT?.trim().toLowerCase() !== 'false')) {
    stop('LIFECYCLE_BATCH_REQUIRES_BOUNDED_NON_BROWSER_DIAGNOSTIC')
  }
  if (targetSwapPayrollBatch && (process.env.RC19_W4_DIAGNOSTIC_ONLY !== 'true'
    || process.env.RC19_W4_RUN_BROWSER_UAT?.trim().toLowerCase() !== 'true')) {
    stop('TARGETED_ACCEPTANCE_BATCH_REQUIRES_BOUNDED_BROWSER_DIAGNOSTIC')
  }
  assertNoRemoteLink()

  const url = parseLoopbackUrl(required('RC19_W4_RUNTIME_URL'), 55421, 'RUNTIME_URL_NOT_DISPOSABLE_LOOPBACK')
  const databaseUrl = new URL(required('RC19_W4_RUNTIME_DATABASE_URL'))
  if (!['127.0.0.1', 'localhost', '::1'].includes(databaseUrl.hostname)
    || databaseUrl.port !== '55432' || databaseUrl.pathname !== '/postgres'
    || databaseUrl.username !== 'postgres' || !databaseUrl.password) {
    stop('DATABASE_URL_NOT_DISPOSABLE_LOOPBACK')
  }
  const marker = required('RC19_W4_RUNTIME_DATABASE_MARKER')
  if (!/^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u.test(marker)) stop('DATABASE_MARKER_INVALID')
  const anonKey = required('RC19_W4_RUNTIME_ANON_KEY')
  const serviceKey = required('RC19_W4_RUNTIME_SERVICE_ROLE_KEY')
  const actorInputs = [
    ['admin', 'admin', 'RC19_W4_SYNTHETIC_ADMIN_EMAIL', 'RC19_W4_SYNTHETIC_ADMIN_PASSWORD'],
    ['leader', 'leader', 'RC19_W4_SYNTHETIC_LEADER_EMAIL', 'RC19_W4_SYNTHETIC_LEADER_PASSWORD'],
    ['member', 'member', 'RC19_W4_SYNTHETIC_MEMBER_EMAIL', 'RC19_W4_SYNTHETIC_MEMBER_PASSWORD'],
  ]
  const credentials = actorInputs.map(([name, role, emailKey, passwordKey]) => ({
    name, role, email: required(emailKey), password: required(passwordKey),
  }))
  if (credentials.some(item => !item.email.toLowerCase().endsWith('@example.test') || item.password.length < 16)
    || new Set(credentials.map(item => item.email.toLowerCase())).size !== credentials.length) {
    stop('SYNTHETIC_CREDENTIAL_CONTRACT_INVALID')
  }

  const health = await fetch(`${url}/auth/v1/health`, { signal: AbortSignal.timeout(10000) })
  if (!health.ok) stop('GOTRUE_HEALTH_FAILED')
  const authSettings = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: anonKey }, signal: AbortSignal.timeout(10000),
  })
  if (!authSettings.ok) stop('GOTRUE_SETTINGS_FAILED')
  const rest = await fetch(`${url}/rest/v1/`, {
    headers: { apikey: anonKey }, signal: AbortSignal.timeout(10000),
  })
  if (!rest.ok) stop('POSTGREST_HEALTH_FAILED')

  const service = safeClient(url, serviceKey)
  const markerResult = await service.from('rc19_w4_application_runtime_probe')
    .select('marker').eq('marker', marker).limit(2)
  const markerRows = await requireNoError(markerResult, 'DATABASE_MARKER_READ_FAILED')
  if (!Array.isArray(markerRows) || markerRows.length !== 1 || markerRows[0].marker !== marker) {
    stop('DATABASE_MARKER_MISMATCH')
  }

  const authUsers = []
  for (const item of credentials) {
    authUsers.push(await createActor(
      service, url, anonKey, item.role, item.email, item.password, item.name,
    ))
  }
  const [admin, leader, member] = authUsers
  const supportPassword = `${randomBytes(24).toString('base64url')}Aa9!`
  const unassignedPassword = `${randomBytes(24).toString('base64url')}Ub7!`
  const foreignLeaderPassword = `${randomBytes(24).toString('base64url')}Lf5!`
  const realtimeMemberEmail = `rc19-${randomUUID()}-realtime@example.test`
  const realtimeMemberPassword = `${randomBytes(24).toString('base64url')}Rt8!`
  const outAgencyEmail = `rc19-${randomUUID()}-out-agency@example.test`
  const outAgencyPassword = `${randomBytes(24).toString('base64url')}Aa3!`
  const browserCandidatePassword = `${randomBytes(24).toString('base64url')}Bc6!`
  const [memberSupport, memberUnassigned, leaderOtherBrand, realtimeMember, memberBrowserCandidate] = await Promise.all([
    createActor(service, url, anonKey, 'member', `rc19-${randomUUID()}-support@example.test`, supportPassword, 'member-support'),
    createActor(service, url, anonKey, 'member', `rc19-${randomUUID()}-unassigned@example.test`, unassignedPassword, 'member-unassigned'),
    createActor(service, url, anonKey, 'leader', `rc19-${randomUUID()}-other-brand@example.test`, foreignLeaderPassword, 'leader-other-brand'),
    createActor(service, url, anonKey, 'member', realtimeMemberEmail, realtimeMemberPassword, 'member-realtime'),
    createActor(service, url, anonKey, 'member', `rc19-${randomUUID()}-browser-clear-candidate@example.test`, browserCandidatePassword, 'member-browser-clear-candidate'),
  ])
  const [memberOutAgency, leaderRevoked] = await Promise.all([
    createActor(service, url, anonKey, 'member', outAgencyEmail, outAgencyPassword, 'member-out-agency'),
    createActor(service, url, anonKey, 'leader', `rc19-${randomUUID()}-revoked@example.test`, `${randomBytes(24).toString('base64url')}Rb9!`, 'leader-revoked'),
  ])

  // D04 crosses midnight and can overlap D02's real-clock attendance window.
  // Keep its assigned Host independent from the shared authenticated Browser actor.
  const d04Host = await createActor(service, url, anonKey, 'member', `rc19-${randomUUID()}-d04-host@example.test`,
    `${randomBytes(24).toString('base64url')}Dh9!`, 'member-d04-standalone-host')

  const brandIds = [randomUUID(), randomUUID()]
  const platformId = randomUUID()
  const brands = await service.from('brands').insert(brandIds.map((id, index) => ({
    id, name: `RC19 synthetic Brand ${index + 1}`, status: 'active',
  })))
  await requireNoError(brands, 'BRAND_FIXTURE_CREATE_FAILED')
  const platform = await service.from('platforms').insert({
    id: platformId, name: 'RC19 synthetic Platform', status: 'active',
  })
  await requireNoError(platform, 'PLATFORM_FIXTURE_CREATE_FAILED')

  for (const [actorId, brandId] of [[leader.id, brandIds[0]], [leaderOtherBrand.id, brandIds[1]], [leaderRevoked.id, brandIds[0]]]) {
    const scope = await admin.client.rpc('rc19_set_leader_brand_scope', {
      p_user_id: actorId,
      p_brand_id: brandId,
      p_scope_key: 'shifts.read',
      p_enabled: true,
      p_expected_version: 0,
      p_valid_from: new Date(Date.now() - 5000).toISOString(),
      p_valid_until: null,
      p_reason: 'Disposable RC19 application acceptance fixture',
    })
    await requireNoError(scope, 'LEADER_SCOPE_FIXTURE_CREATE_FAILED')
  }
  const leaderReportReadScope = await admin.client.rpc('rc19_set_leader_brand_scope', {
    p_user_id: leader.id,
    p_brand_id: brandIds[0],
    p_scope_key: 'reports.read',
    p_enabled: true,
    p_expected_version: 0,
    p_valid_from: new Date(Date.now() - 5000).toISOString(),
    p_valid_until: null,
    p_reason: 'Disposable Agency Reports acceptance fixture',
  })
  await requireNoError(leaderReportReadScope, 'LEADER_REPORT_READ_SCOPE_FIXTURE_FAILED')
  const swapApprovalScope = await admin.client.rpc('rc19_set_leader_brand_scope', {
    p_user_id: leader.id, p_brand_id: brandIds[0], p_scope_key: 'shifts.manage', p_enabled: true,
    p_expected_version: 0, p_valid_from: new Date(Date.now() - 5000).toISOString(),
    p_valid_until: null, p_reason: 'Disposable PASS/Swap leader approval fixture',
  })
  await requireNoError(swapApprovalScope, 'LEADER_SWAP_APPROVAL_SCOPE_FIXTURE_FAILED')
  for (const actorId of [leader.id, leaderRevoked.id]) {
    const scope = await admin.client.rpc('rc19_set_leader_brand_scope', {
      p_user_id: actorId,
      p_brand_id: brandIds[0],
      p_scope_key: 'workforce.read',
      p_enabled: true,
      p_expected_version: 0,
      p_valid_from: new Date(Date.now() - 5000).toISOString(),
      p_valid_until: null,
      p_reason: 'Disposable RC19 workforce acceptance fixture',
    })
    await requireNoError(scope, 'LEADER_WORKFORCE_SCOPE_FIXTURE_CREATE_FAILED')
  }

  const suffix = randomUUID()
  const databaseContainer = required('RC19_W4_RUNTIME_DATABASE_CONTAINER')
  const manualFixture = { databaseContainer, marker }
  const scopedShiftId = await createShift(
    admin.client, service, brandIds[0], platformId, `RC19 acceptance ${suffix} scoped`, '2099-12-01',
    [segment(1, '10:00', '12:00', 'host'), segment(2, '12:00', '14:00', 'support')],
  )
  const foreignShiftId = await createShift(
    admin.client, service, brandIds[1], platformId, `RC19 acceptance ${suffix} foreign`, '2099-12-02',
    [segment(1, '10:00', '14:00', 'host')],
  )
  const d01BusinessDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const d01ShiftId = await createShift(
    admin.client, service, brandIds[0], platformId, `RC19 acceptance ${suffix} D01 K02 replacement`, d01BusinessDate,
    [segment(1, '10:00', '11:00', 'host'), segment(2, '11:00', '12:00', 'host'),
      segment(3, '12:00', '14:00', 'host')], null, null, { manualFixture },
  )
  const realtimeShiftId = await createShift(
    admin.client, service, brandIds[0], platformId, `RC19 acceptance ${suffix} realtime`, '2099-12-03',
    [segment(1, '10:00', '14:00', 'host')],
  )
  const browserShiftA = await createShift(
    admin.client, service, brandIds[0], platformId, `RC19 acceptance ${suffix} isolated browser source`, '2099-12-04',
    [segment(1, '10:00', '12:00', 'support'), segment(2, '12:00', '14:00', 'host')],
  )
  const browserShiftB = await createShift(
    admin.client, service, brandIds[0], platformId, `RC19 acceptance ${suffix} isolated browser counterpart`, '2099-12-05',
    [segment(1, '12:00', '14:00', 'host')],
  )
  const swapShiftId = await createShift(
    admin.client, service, brandIds[0], platformId, `RC19 acceptance ${suffix} reciprocal segment exchange`, '2099-12-04',
    [segment(1, '10:00', '12:30', 'host'), segment(2, '12:30', '14:00', 'host')], null, 'RC19 synthetic swap studio',
  )
  const swapConflictShiftId = await createShift(
    admin.client, service, brandIds[0], platformId, `RC19 acceptance ${suffix} post-acceptance conflict`, '2099-12-04',
    [segment(1, '12:30', '14:00', 'host')], null, 'RC19 synthetic conflict studio',
  )
  const agencyFilterRows = []
  for (let index = 0; index < 12; index += 1) {
    const agencyCode = ['ada', 'snap', 'live_ai'][index % 3]
    const brandId = index < 6 ? brandIds[0] : brandIds[1]
    const date = `2099-12-${String(10 + index).padStart(2, '0')}`
    const shiftId = await createShift(admin.client, service, brandId, platformId,
      `RC19 acceptance ${suffix} agency filter ${agencyCode} ${index + 1}`, date,
      [segment(1, '10:00', '12:00', 'host')], agencyCode)
    agencyFilterRows.push({ shiftId, agencyCode, brandId })
  }

  const segmentRows = await service.from('shift_staffing_segments')
    .select('id,shift_id,segment_index,start_at,end_at').in('shift_id', [scopedShiftId, foreignShiftId, d01ShiftId, realtimeShiftId, browserShiftA, browserShiftB, swapShiftId, swapConflictShiftId, ...agencyFilterRows.map(row => row.shiftId)])
  const storedSegments = await requireNoError(segmentRows, 'SEGMENT_FIXTURE_READBACK_FAILED')
  if (!Array.isArray(storedSegments) || storedSegments.length !== 25
    || storedSegments.some(row => !row.id || ![scopedShiftId, foreignShiftId, d01ShiftId, realtimeShiftId, browserShiftA, browserShiftB, swapShiftId, swapConflictShiftId, ...agencyFilterRows.map(item => item.shiftId)].includes(row.shift_id))) {
    stop('SEGMENT_FIXTURE_READBACK_MISMATCH')
  }
  const segmentByKey = new Map(storedSegments.map(row => [`${row.shift_id}:${row.segment_index}`, row.id]))
  const { agencyIds, membershipRows } = seedSyntheticAgencyFixtures(databaseContainer, marker, {
    leader, member, realtimeMember, memberSupport, memberUnassigned, memberBrowserCandidate, leaderOtherBrand,
    memberOutAgency, leaderRevoked, d04Host,
  }, { inScope: scopedShiftId, realtime: realtimeShiftId, browserA: browserShiftA, browserB: browserShiftB,
    outOfScope: foreignShiftId, d01: d01ShiftId, swap: swapShiftId, swapConflict: swapConflictShiftId,
    agencyFilterRows, inScopeBrandId: brandIds[0] })
  const agencyReadback = await service.from('shifts')
    .select('id,brand_id,authoritative_agency_id').in('id', [scopedShiftId, foreignShiftId, d01ShiftId, realtimeShiftId, swapShiftId, swapConflictShiftId])
  const agencyRows = await requireNoError(agencyReadback, 'AGENCY_FIXTURE_READBACK_FAILED')
  if (!Array.isArray(agencyRows) || agencyRows.length !== 6
    || agencyRows.find(row => row.id === scopedShiftId)?.authoritative_agency_id !== agencyIds.inScope
    || agencyRows.find(row => row.id === foreignShiftId)?.authoritative_agency_id !== agencyIds.outOfScope
    || agencyRows.find(row => row.id === d01ShiftId)?.authoritative_agency_id !== agencyIds.inScope
    || agencyRows.find(row => row.id === realtimeShiftId)?.authoritative_agency_id !== agencyIds.inScope
    || agencyRows.find(row => row.id === swapShiftId)?.authoritative_agency_id !== agencyIds.inScope
    || agencyRows.find(row => row.id === swapConflictShiftId)?.authoritative_agency_id !== agencyIds.inScope
    || agencyRows.find(row => row.id === realtimeShiftId)?.brand_id !== brandIds[0]) {
    stop('AGENCY_FIXTURE_READBACK_MISMATCH')
  }
  if (!Array.isArray(membershipRows) || membershipRows.length !== 10
    || membershipRows.find(row => row.businessUserId === member.id)?.agencyId !== agencyIds.inScope
    || membershipRows.find(row => row.businessUserId === realtimeMember.id)?.agencyId !== agencyIds.inScope
    || membershipRows.find(row => row.businessUserId === realtimeMember.id)?.status !== 'active'
    || membershipRows.find(row => row.businessUserId === d04Host.id)?.agencyId !== agencyIds.inScope
    || membershipRows.find(row => row.businessUserId === d04Host.id)?.status !== 'active'
    || [member.id, realtimeMember.id, memberBrowserCandidate.id].includes(d04Host.id)
    || membershipRows.find(row => row.businessUserId === memberBrowserCandidate.id)?.agencyId !== agencyIds.inScope
    || membershipRows.find(row => row.businessUserId === memberOutAgency.id)?.agencyId !== agencyIds.outOfScope
    || membershipRows.find(row => row.businessUserId === leaderRevoked.id)?.status !== 'revoked') {
    stop('AGENCY_MEMBERSHIP_FIXTURE_READBACK_MISMATCH')
  }

  const memberAgencyFixture = agencyFilterRows[0]
  const memberAgencySegment = segmentByKey.get(`${memberAgencyFixture.shiftId}:1`)
  if (!memberAgencySegment) stop('AGENCY_FILTER_MEMBER_SEGMENT_MISSING')
  const memberAgencyVersion = await service.from('shifts').select('version').eq('id', memberAgencyFixture.shiftId).single()
  const memberAgencyShift = await requireNoError(memberAgencyVersion, 'AGENCY_FILTER_MEMBER_SHIFT_READ_FAILED')
  const memberAgencyAssignment = await admin.client.rpc('manual_assign_shift_staff_to_segment', {
    p_shift_id: memberAgencyFixture.shiftId, p_user_id: member.id, p_role: 'host',
    p_notes: 'Isolated Agency report-filter Member fixture',
    p_expected_version: memberAgencyShift.version, p_staffing_segment_id: memberAgencySegment,
  }).single()
  const memberAgencyRegistration = await requireNoError(memberAgencyAssignment, 'AGENCY_FILTER_MEMBER_ASSIGNMENT_FAILED')
  if (memberAgencyRegistration?.user_id !== member.id
    || memberAgencyRegistration.staffing_segment_id !== memberAgencySegment) stop('AGENCY_FILTER_MEMBER_ASSIGNMENT_MISMATCH')

  const agencyFilterReportRows = []
  for (const fixture of agencyFilterRows) {
    const completed = await service.from('shifts').update({ status: 'completed' })
      .eq('id', fixture.shiftId).select('id').single()
    const completedShift = await requireNoError(completed, 'AGENCY_FILTER_SHIFT_COMPLETION_FAILED')
    if (completedShift.id !== fixture.shiftId) stop('AGENCY_FILTER_SHIFT_COMPLETION_MISMATCH')
    const createdReport = await admin.client.rpc('create_report', { p_data: {
      shift_id: fixture.shiftId, revenue: 100 + agencyFilterReportRows.length,
      orders: 1 + agencyFilterReportRows.length, dashboard_platform: 'other',
      insights_good: `synthetic agency filter ${fixture.agencyCode}`,
    } }).single()
    const report = await requireNoError(createdReport, 'AGENCY_FILTER_REPORT_CREATE_FAILED')
    if (!report?.id || report.shift_id && report.shift_id !== fixture.shiftId) stop('AGENCY_FILTER_REPORT_CREATE_MISMATCH')
    agencyFilterReportRows.push({ ...fixture, reportId: report.id })
  }
  const persistedAgencyReports = await service.from('reports').select('id,shift_id,status')
    .in('id', agencyFilterReportRows.map(row => row.reportId))
  const agencyReports = await requireNoError(persistedAgencyReports, 'AGENCY_FILTER_REPORT_READBACK_FAILED')
  if (!Array.isArray(agencyReports) || agencyReports.length !== 12
    || agencyFilterReportRows.some(fixture => !agencyReports.some(row => row.id === fixture.reportId
      && row.shift_id === fixture.shiftId && row.status === 'draft'))) {
    stop('AGENCY_FILTER_REPORT_READBACK_MISMATCH')
  }

  const assignmentInputs = [
    { actorId: member.id, role: 'host', segmentId: segmentByKey.get(`${scopedShiftId}:1`) },
    { actorId: memberSupport.id, role: 'support', segmentId: segmentByKey.get(`${scopedShiftId}:2`) },
  ]
  for (const assignment of assignmentInputs) {
    if (!assignment.segmentId) stop('ASSIGNMENT_FIXTURE_SEGMENT_MISSING')
    const versionResult = await service.from('shifts').select('version').eq('id', scopedShiftId).single()
    const versionRow = await requireNoError(versionResult, 'ASSIGNMENT_FIXTURE_VERSION_READ_FAILED')
    const assigned = await admin.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: scopedShiftId,
      p_user_id: assignment.actorId,
      p_role: assignment.role,
      p_notes: 'RC19 disposable application acceptance fixture',
      p_expected_version: versionRow.version,
      p_staffing_segment_id: assignment.segmentId,
    }).single()
    if (assigned.error) stop(databaseFailureCode('ASSIGNMENT_FIXTURE_CREATE_FAILED', assigned.error))
    const assignmentRow = assigned.data
    if (!assignmentRow?.id || assignmentRow.staffing_segment_id !== assignment.segmentId
      || assignmentRow.user_id !== assignment.actorId || assignmentRow.operational_role !== assignment.role) {
      stop('ASSIGNMENT_FIXTURE_CREATE_MISMATCH')
    }
  }
  const swapAssignments = []
  for (const [userId, segmentIndex] of [[member.id, 1], [memberSupport.id, 2]]) {
    const staffingSegmentId = segmentByKey.get(`${swapShiftId}:${segmentIndex}`)
    if (!staffingSegmentId) stop('SWAP_SEGMENT_FIXTURE_MISSING')
    const versionResult = await service.from('shifts').select('version').eq('id', swapShiftId).single()
    const versionRow = await requireNoError(versionResult, 'SWAP_SHIFT_VERSION_FIXTURE_FAILED')
    const assigned = await admin.client.rpc('manual_assign_shift_staff_to_segment', {
      p_shift_id: swapShiftId, p_user_id: userId, p_role: 'host',
      p_notes: 'RC19 reciprocal segment exchange fixture', p_expected_version: versionRow.version,
      p_staffing_segment_id: staffingSegmentId,
    }).single()
    const row = await requireNoError(assigned, 'SWAP_ASSIGNMENT_FIXTURE_FAILED')
    if (!row?.id || row.user_id !== userId || row.staffing_segment_id !== staffingSegmentId
      || row.operational_role !== 'host') stop('SWAP_ASSIGNMENT_FIXTURE_MISMATCH')
    swapAssignments.push(row)
  }
  const d01K02Segment = storedSegments.find(row => row.shift_id === d01ShiftId && row.segment_index === 2)
  if (!d01K02Segment?.id) stop('D01_K02_SEGMENT_FIXTURE_MISSING')
  const d01ShiftVersion = await service.from('shifts').select('version').eq('id', d01ShiftId).single()
  const d01ShiftVersionRow = await requireNoError(d01ShiftVersion, 'D01_SHIFT_VERSION_READ_FAILED')
  const d01Assigned = await admin.client.rpc('manual_assign_shift_staff_to_segment', {
    p_shift_id: d01ShiftId,
    p_user_id: member.id,
    p_role: 'host',
    p_notes: 'RC19 D01 synthetic original K02 assignment',
    p_expected_version: d01ShiftVersionRow.version,
    p_staffing_segment_id: d01K02Segment.id,
  }).single()
  if (d01Assigned.error) stop(databaseFailureCode('D01_ASSIGNMENT_FIXTURE_CREATE_FAILED', d01Assigned.error))
  const d01OriginalAssignment = d01Assigned.data
  if (!d01OriginalAssignment?.id
    || d01OriginalAssignment.staffing_segment_id !== d01K02Segment.id
    || d01OriginalAssignment.user_id !== member.id || d01OriginalAssignment.operational_role !== 'host') {
    stop('D01_ASSIGNMENT_FIXTURE_CREATE_MISMATCH')
  }
  const realtimeSegment = storedSegments.find(row => row.shift_id === realtimeShiftId && row.segment_index === 1)
  if (!realtimeSegment?.id) stop('REALTIME_SEGMENT_FIXTURE_MISSING')
  const realtimeVersion = await service.from('shifts').select('version').eq('id', realtimeShiftId).single()
  const realtimeVersionRow = await requireNoError(realtimeVersion, 'REALTIME_SHIFT_VERSION_READ_FAILED')
  const realtimeAssigned = await admin.client.rpc('manual_assign_shift_staff_to_segment', {
    p_shift_id: realtimeShiftId,
    p_user_id: realtimeMember.id,
    p_role: 'host',
    p_notes: 'RC19 disposable Realtime diagnostic fixture',
    p_expected_version: realtimeVersionRow.version,
    p_staffing_segment_id: realtimeSegment.id,
  }).single()
  if (realtimeAssigned.error) stop(databaseFailureCode('REALTIME_ASSIGNMENT_FIXTURE_CREATE_FAILED', realtimeAssigned.error))
  const realtimeRegistration = realtimeAssigned.data
  if (!realtimeRegistration?.id || realtimeRegistration.staffing_segment_id !== realtimeSegment.id
    || realtimeRegistration.user_id !== realtimeMember.id || realtimeRegistration.operational_role !== 'host') {
    stop('REALTIME_ASSIGNMENT_FIXTURE_CREATE_MISMATCH')
  }
  const browserSourceSegment = storedSegments.find(row => row.shift_id === browserShiftA && row.segment_index === 2)
  const browserCounterpartSegment = storedSegments.find(row => row.shift_id === browserShiftB && row.segment_index === 1)
  if (!browserSourceSegment?.id || !browserCounterpartSegment?.id) stop('BROWSER_ASSIGNMENT_SEGMENT_FIXTURE_MISSING')
  const browserSourceVersionResult = await service.from('shifts').select('version').eq('id', browserShiftA).single()
  const browserSourceVersion = await requireNoError(browserSourceVersionResult, 'BROWSER_SOURCE_SHIFT_VERSION_FAILED')
  const browserSourceResult = await admin.client.rpc('manual_assign_shift_staff_to_segment', {
    p_shift_id: browserShiftA, p_user_id: realtimeMember.id, p_role: 'host',
    p_notes: 'Isolated authenticated browser Member source fixture',
    p_expected_version: browserSourceVersion.version, p_staffing_segment_id: browserSourceSegment.id,
  }).single()
  const browserSourceRegistration = await requireNoError(browserSourceResult, 'BROWSER_SOURCE_REGISTRATION_CREATE_FAILED')
  const browserCounterpartVersionResult = await service.from('shifts').select('version').eq('id', browserShiftB).single()
  const browserCounterpartVersion = await requireNoError(browserCounterpartVersionResult, 'BROWSER_COUNTERPART_SHIFT_VERSION_FAILED')
  const browserCounterpartResult = await admin.client.rpc('manual_assign_shift_staff_to_segment', {
    p_shift_id: browserShiftB, p_user_id: memberBrowserCandidate.id, p_role: 'host',
    p_notes: 'Isolated browser Exchange counterpart fixture',
    p_expected_version: browserCounterpartVersion.version, p_staffing_segment_id: browserCounterpartSegment.id,
  }).single()
  const browserCounterpartRegistration = await requireNoError(browserCounterpartResult, 'BROWSER_COUNTERPART_REGISTRATION_CREATE_FAILED')
  if (browserSourceRegistration?.user_id !== realtimeMember.id
    || browserSourceRegistration.staffing_segment_id !== browserSourceSegment.id
    || browserCounterpartRegistration?.user_id !== memberBrowserCandidate.id
    || browserCounterpartRegistration.staffing_segment_id !== browserCounterpartSegment.id) {
    stop('BROWSER_ASSIGNMENT_FIXTURE_MISMATCH')
  }
  const realtimeActorShift = await realtimeMember.client.from('shifts').select('id,brand_id,authoritative_agency_id')
    .eq('id', realtimeShiftId).maybeSingle()
  const realtimeActorVisible = await requireNoError(realtimeActorShift, 'REALTIME_MEMBER_SHIFT_READ_FAILED')
  const realtimeActorRegistration = await realtimeMember.client.from('shift_registrations')
    .select('id,shift_id,user_id,staffing_segment_id').eq('id', realtimeRegistration.id).maybeSingle()
  const realtimeActorRegistrationRow = await requireNoError(realtimeActorRegistration, 'REALTIME_MEMBER_REGISTRATION_READ_FAILED')
  if (realtimeActorVisible?.id !== realtimeShiftId || realtimeActorVisible.brand_id !== brandIds[0]
    || realtimeActorVisible.authoritative_agency_id !== agencyIds.inScope
    || realtimeActorRegistrationRow?.id !== realtimeRegistration.id
    || realtimeActorRegistrationRow.user_id !== realtimeMember.id
    || realtimeActorRegistrationRow.shift_id !== realtimeShiftId) stop('REALTIME_MEMBER_SCOPE_FIXTURE_READBACK_MISMATCH')
  const realtimeMembershipProof = readDatabase(databaseContainer,
    `SELECT count(*) FROM public.business_users u JOIN private.rc19_business_user_agency_memberships m ON m.business_user_id=u.id JOIN public.shifts s ON s.id=${sqlLiteral(realtimeShiftId)} JOIN public.shift_registrations r ON r.id=${sqlLiteral(realtimeRegistration.id)} WHERE u.id=${sqlLiteral(realtimeMember.id)} AND u.auth_user_id::text=${sqlLiteral(realtimeMember.id)} AND u.status='active' AND u.account_status='active' AND u.deleted_at IS NULL AND u.archived_at IS NULL AND m.agency_id=${sqlLiteral(agencyIds.inScope)}::uuid AND m.status='active' AND m.revoked_at IS NULL AND m.source_version=${sqlLiteral(marker)} AND (m.effective_from IS NULL OR m.effective_from<=statement_timestamp()) AND (m.effective_until IS NULL OR m.effective_until>statement_timestamp()) AND s.brand_id=${sqlLiteral(brandIds[0])} AND s.authoritative_agency_id=${sqlLiteral(agencyIds.inScope)}::uuid AND r.user_id=u.id AND r.shift_id=s.id AND r.staffing_segment_id=${sqlLiteral(realtimeSegment.id)}`)
  if (realtimeMembershipProof !== '1') stop('REALTIME_MEMBER_DATABASE_SCOPE_PROOF_FAILED')
  const wrongScopeRealtimeRead = await leaderOtherBrand.client.from('shifts').select('id').eq('id', realtimeShiftId)
  const wrongScopeRealtimeRows = await requireNoError(wrongScopeRealtimeRead, 'REALTIME_WRONG_SCOPE_READ_FAILED')
  if (!Array.isArray(wrongScopeRealtimeRows) || wrongScopeRealtimeRows.length !== 0) stop('REALTIME_WRONG_BRAND_SHIFT_VISIBLE')
  const realtimeFixturePath = join(required('RUNNER_TEMP'), 'rc19-w4-realtime-fixture.json')
  writeFileSync(realtimeFixturePath, `${JSON.stringify({
    runtime_marker: marker,
    actor: { auth_user_id: realtimeMember.id, business_user_id: realtimeMember.id,
      email: realtimeMemberEmail, password: realtimeMemberPassword, brand_id: brandIds[0],
      agency_id: agencyIds.inScope, shift_id: realtimeShiftId, registration_id: realtimeRegistration.id,
      staffing_segment_id: realtimeSegment.id, database_scope_proof: true },
    wrong_scope_actor: { auth_user_id: leaderOtherBrand.id, email: leaderOtherBrand.email,
      password: foreignLeaderPassword, brand_id: brandIds[1], agency_id: agencyIds.outOfScope },
  })}\n`, { mode: 0o600 })

  const leaderBrandsResult = await leader.client.rpc('rc19_current_leader_brand_ids', {
    p_scope_key: 'shifts.read',
  })
  const leaderBrands = await requireNoError(leaderBrandsResult, 'LEADER_SCOPE_API_FAILED')
  if (!Array.isArray(leaderBrands) || leaderBrands.length !== 1 || leaderBrands[0] !== brandIds[0]) {
    stop('LEADER_SCOPE_API_MISMATCH')
  }

  const adminShiftsResult = await admin.client.from('shifts').select('id,brand_id')
    .in('id', [scopedShiftId, foreignShiftId])
  const adminShifts = await requireNoError(adminShiftsResult, 'ADMIN_POSTGREST_READ_FAILED')
  if (!Array.isArray(adminShifts) || adminShifts.length !== 2) stop('ADMIN_POSTGREST_SCOPE_MISMATCH')

  const leaderShiftsResult = await leader.client.from('shifts').select('id,brand_id')
    .in('id', [scopedShiftId, foreignShiftId])
  const leaderShifts = await requireNoError(leaderShiftsResult, 'LEADER_POSTGREST_READ_FAILED')
  if (!Array.isArray(leaderShifts) || leaderShifts.length !== 1
    || leaderShifts[0].id !== scopedShiftId || leaderShifts[0].brand_id !== brandIds[0]) {
    stop('LEADER_BRAND_ISOLATION_FAILED')
  }

  const memberDirectoryResult = await member.client.from('business_users')
    .select('id,auth_user_id').order('id', { ascending: true })
  const memberDirectory = await requireNoError(memberDirectoryResult, 'MEMBER_POSTGREST_READ_FAILED')
  if (!Array.isArray(memberDirectory) || memberDirectory.length !== 1
    || memberDirectory[0].id !== member.id || memberDirectory[0].auth_user_id !== member.id) {
    stop('MEMBER_SELF_ONLY_RLS_FAILED')
  }
  const memberForeignResult = await member.client.from('business_users')
    .select('id').eq('id', admin.id)
  const memberForeign = await requireNoError(memberForeignResult, 'MEMBER_FOREIGN_READ_FAILED')
  if (!Array.isArray(memberForeign) || memberForeign.length !== 0) stop('MEMBER_FOREIGN_READ_VISIBLE')

  const wrongScopeShifts = await leaderOtherBrand.client.from('shifts').select('id')
    .eq('id', scopedShiftId)
  const wrongScopeRows = await requireNoError(wrongScopeShifts, 'UNSCOPED_LEADER_API_FAILED')
  if (!Array.isArray(wrongScopeRows) || wrongScopeRows.length !== 0) stop('WRONG_BRAND_LEADER_VISIBLE')

  const anonymous = safeClient(url, anonKey)
  const anonymousRead = await anonymous.from('business_users').select('id').limit(1)
  if (!anonymousRead.error || (anonymousRead.data?.length ?? 0) > 0) stop('ANONYMOUS_POSTGREST_NOT_DENIED')

  const caseResults = []
  const externalSummaryFixtures = []
  const passSwapFixtures = []
  const passSwapSubcaseResults = []
  const passSwapSubcaseExpectations = [
    ['pass-swap-concurrent-create-replay', 'Concurrent same-UUID CREATE, subsequent retry and one persisted request/receipt.'],
    ['pass-swap-reauthenticated-replay', 'A fresh GoTrue session for the requester replays the same receipt and reads the same persisted request.'],
    ['pass-swap-payload-action-actor-binding', 'Changed payload/action and a different actor cannot reuse the request receipt.'],
    ['pass-swap-cross-agency-and-clear-preflight', 'A clear same-Agency candidate passes preflight; an out-of-Agency candidate is denied.'],
    ['pass-swap-stale-version-and-candidate-acceptance', 'Stale version is rejected and the authorized candidate accepts once with same-key replay.'],
    ['pass-swap-leader-approval-exact-segment-pass', 'Scoped Leader approval replaces the exact registration and segment while preserving the old row.'],
    ['pass-swap-reciprocal-segment-exchange', 'Reciprocal exchange creates active registrations on each other’s exact segments.'],
    ['pass-swap-candidate-rejection-and-requester-cancellation', 'Candidate rejection and requester cancellation persist their distinct terminal states.'],
    ['pass-swap-approval-conflict-invalidation', 'A new candidate overlap after acceptance denies Leader approval and preserves the source assignment.'],
    ['pass-swap-revoked-membership-replay', 'Replay after Agency membership revocation is denied and revocation is independently read back.'],
  ]
  const recordPassSwapSubcase = (caseId, actor, rpcCode, negativeAuthorization = false, readbackVerified = false) => {
    const expected = passSwapSubcaseExpectations.find(([id]) => id === caseId)?.[1]
    if (!expected) stop('SWAP_SUBCASE_CONTRACT_MISSING')
    passSwapSubcaseResults.push({ case_id: caseId, actor,
      expected, actual: { rpc_code: rpcCode },
      database_readback: { status: readbackVerified ? 'passed' : 'not_asserted', matches_expected: readbackVerified },
      negative_authorization: { tested: negativeAuthorization, passed: negativeAuthorization },
      evidence_scope: readbackVerified
        ? 'Authenticated GoTrue API/RPC with independent disposable PostgreSQL readback'
        : 'Authenticated GoTrue API/RPC; independent PostgreSQL readback not asserted',
      status: readbackVerified ? 'PASS' : 'BLOCKED' })
  }
  async function executeCase(caseId, actor, expected, run) {
    const startedAt = new Date().toISOString()
    if (targetSwapPayrollBatch || (targetLifecycle && caseId !== 'pass-swap-same-key-concurrency-and-replay') || (targetD08 && caseId !== 'delta-d08-verified-arrival')) {
      caseResults.push({ case_id: caseId, actor, expected,
        actual: { rpc_code: 'NOT_EXECUTED_OUTSIDE_TARGET_BATCH' },
        database_readback: { status: 'not_run', matches_expected: false },
        negative_authorization: { tested: false, passed: false },
        evidence_scope: 'Excluded from the explicitly bounded acceptance batch.',
        started_at: startedAt, completed_at: startedAt, status: 'NOT RUN' })
      return
    }
    try {
      const result = await run()
      caseResults.push({ case_id: caseId, actor, expected, actual: result.actual,
        database_readback: result.database_readback, negative_authorization: result.negative_authorization,
        evidence_scope: 'Disposable local PG17 candidate with real GoTrue/PostgREST actor sessions',
        started_at: startedAt, completed_at: new Date().toISOString(), status: 'PASS' })
    } catch (error) {
      const code = typeof error?.message === 'string' ? error.message : 'ASSERTION_FAILED'
      caseResults.push({ case_id: caseId, actor, expected, actual: { rpc_code: code,
        ...(error?.rc19Diagnostics ? { diagnostics: error.rc19Diagnostics } : {}) },
        database_readback: { status: 'failed', matches_expected: false },
        negative_authorization: { tested: false, passed: false },
        evidence_scope: 'Disposable local PG17 candidate with real GoTrue/PostgREST actor sessions',
        started_at: startedAt, completed_at: new Date().toISOString(), status: 'FAIL' })
    }
  }
  await executeCase('auth-canonical-business-identity', 'Authenticated Admin, Leader, Member',
    'Each GoTrue actor session resolves to the matching active canonical business user; anonymous PostgREST access is denied.', async () => {
      const ids = [admin.id, leader.id, member.id]
      const storedCount = readDatabase(databaseContainer,
        `SELECT count(*) FROM public.business_users WHERE id IN (${ids.map(sqlLiteral).join(',')}) AND auth_user_id::text=id AND status='active' AND account_status='active' AND deleted_at IS NULL AND archived_at IS NULL`)
      if (storedCount !== '3' || !anonymousRead.error) stop('AUTH_CANONICAL_IDENTITY_POSTGRES_READBACK_MISMATCH')
      return { actual: { rpc_code: 'AUTHENTICATED_GOTRUE_AND_ANONYMOUS_DENIED' },
        database_readback: { status: 'passed', matches_expected: true },
        negative_authorization: { tested: true, passed: true } }
    })

  await executeCase('reports-agency-code-filter-rpc-matrix', 'Authenticated Admin, scoped Leader, assigned Member',
    'Both report RPCs filter ADA/SNAP/Live AI independently and in combinations before count/pagination; role, Brand, exact rows and invalid values are verified against same-runtime PostgreSQL fixtures.', async () => {
      const reportIdFor = value => value.reportId ?? value.id
      const shiftIdFor = value => value.shiftId ?? value.shift?.id
      const expectedFor = codes => agencyFilterReportRows.filter(row => codes.includes(row.agencyCode))
      const readReportList = async (actor, page, filters) => requireNoError(
        await actor.client.rpc('get_report_list_with_history', { p_page: page, p_page_size: 10, p_filters: filters }),
        'AGENCY_REPORT_LIST_RPC_FAILED')
      const readObligations = async (actor, page, filters) => requireNoError(
        await actor.client.rpc('get_report_obligation_page', { p_page: page, p_page_size: 10, p_filters: filters }),
        'AGENCY_REPORT_OBLIGATION_RPC_FAILED')
      const exactIds = (rows, getId, expectedIds) => {
        const actual = rows.map(getId).sort()
        const wanted = [...expectedIds].sort()
        return actual.length === wanted.length && actual.every((id, index) => id === wanted[index])
      }
      const pageMembersMatch = (result, expectedRows, getId) => {
        const pageSize = result.pageSize
        if (result.page !== 1 || !Number.isInteger(pageSize) || pageSize < 1) return false
        const actualIds = (result.rows ?? []).map(getId)
        const expectedIds = new Set(expectedRows.map(getId))
        return actualIds.length === Math.min(expectedRows.length, pageSize)
          && new Set(actualIds).size === actualIds.length
          && actualIds.every(id => expectedIds.has(id))
      }
      for (const code of ['ada', 'snap', 'live_ai']) {
        const expected = expectedFor([code])
        const list = await readReportList(admin, 1, { agencyCodes: [code] })
        if (list.total !== expected.length || list.page !== 1 || list.pageSize !== 10
          || !exactIds(list.rows ?? [], row => row.id, expected.map(reportIdFor))) {
          stop('AGENCY_REPORT_LIST_SINGLE_CODE_MISMATCH')
        }
        const obligations = await readObligations(admin, 1, { agencyCodes: [code] })
        if (obligations.total !== expected.length || obligations.page !== 1 || obligations.pageSize !== 10
          || !exactIds(obligations.rows ?? [], row => row.shift?.id, expected.map(shiftIdFor))) {
          stop('AGENCY_REPORT_OBLIGATION_SINGLE_CODE_MISMATCH', {
            agency_code: code,
            expected_total: expected.length,
            actual_total: obligations.total ?? null,
            page: obligations.page ?? null,
            page_size: obligations.pageSize ?? null,
            expected_shift_ids: expected.map(shiftIdFor).sort(),
            actual_shift_ids: (obligations.rows ?? []).map(row => row.shift?.id ?? null).sort(),
            report_list_total: list.total ?? null,
          })
        }
      }
      for (const codes of [['ada', 'snap'], ['ada', 'live_ai'], ['snap', 'live_ai'], ['ada', 'snap', 'live_ai']]) {
        const expected = expectedFor(codes)
        const list = await readReportList(admin, 1, { agencyCodes: codes })
        const obligations = await readObligations(admin, 1, { agencyCodes: codes })
        if (list.total !== expected.length || list.page !== 1 || list.pageSize !== 10
          || !pageMembersMatch(list, expected, reportIdFor)) {
          stop('AGENCY_REPORT_LIST_COMBINATION_MISMATCH', {
            agency_codes: codes,
            expected_total: expected.length,
            actual_total: list.total ?? null,
            page: list.page ?? null,
            page_size: list.pageSize ?? null,
            expected_report_ids: expected.map(reportIdFor).sort(),
            actual_report_ids: (list.rows ?? []).map(row => row.id ?? null).sort(),
          })
        }
        if (obligations.total !== expected.length || obligations.page !== 1 || obligations.pageSize !== 10
          || !pageMembersMatch(obligations, expected, shiftIdFor)) {
          stop('AGENCY_REPORT_OBLIGATION_COMBINATION_MISMATCH', {
            agency_codes: codes,
            expected_total: expected.length,
            actual_total: obligations.total ?? null,
            page: obligations.page ?? null,
            page_size: obligations.pageSize ?? null,
            expected_shift_ids: expected.map(shiftIdFor).sort(),
            actual_shift_ids: (obligations.rows ?? []).map(row => row.shift?.id ?? null).sort(),
          })
        }
      }
      const allCodes = ['ada', 'snap', 'live_ai']
      const firstListPage = await readReportList(admin, 1, { agencyCodes: allCodes })
      const secondListPage = await readReportList(admin, 2, { agencyCodes: allCodes })
      if (firstListPage.total !== 12 || firstListPage.rows.length !== 10
        || secondListPage.total !== 12 || secondListPage.page !== 2 || secondListPage.rows.length !== 2
        || !exactIds([...firstListPage.rows, ...secondListPage.rows], row => row.id,
          agencyFilterReportRows.map(row => row.reportId))) stop('AGENCY_REPORT_LIST_PAGINATION_MISMATCH')
      const firstObligationPage = await readObligations(admin, 1, { agencyCodes: allCodes })
      const secondObligationPage = await readObligations(admin, 2, { agencyCodes: allCodes })
      if (firstObligationPage.total !== 12 || firstObligationPage.rows.length !== 10
        || secondObligationPage.total !== 12 || secondObligationPage.page !== 2 || secondObligationPage.rows.length !== 2
        || !exactIds([...firstObligationPage.rows, ...secondObligationPage.rows], row => row.shift?.id,
          agencyFilterRows.map(row => row.shiftId))) stop('AGENCY_REPORT_OBLIGATION_PAGINATION_MISMATCH')

      const leaderBrandRows = agencyFilterRows.filter(row => row.brandId === brandIds[0])
      const leaderAda = await readReportList(leader, 1, { agencyCodes: ['ada'], brandIds: [brandIds[0]] })
      const leaderWrongBrand = await readReportList(leader, 1, { agencyCodes: ['live_ai'], brandIds: [brandIds[1]] })
      const leaderQueue = await readObligations(leader, 1, { agencyCodes: ['ada', 'snap', 'live_ai'], brandIds: [brandIds[0]] })
      const memberAda = await readReportList(member, 1, { agencyCodes: ['ada'] })
      const memberOtherAgency = await readReportList(member, 1, { agencyCodes: ['snap', 'live_ai'] })
      const memberObligations = await readObligations(member, 1, { agencyCodes: ['ada', 'snap', 'live_ai'] })
      if (leaderAda.total !== 2 || leaderAda.rows.length !== 2
        || leaderWrongBrand.total !== 0 || leaderWrongBrand.rows.length !== 0
        || leaderQueue.total !== leaderBrandRows.length || leaderQueue.rows.length !== leaderBrandRows.length
        || memberAda.total !== 1 || memberAda.rows.length !== 1
        || memberAda.rows[0]?.shift_id !== memberAgencyFixture.shiftId
        || memberOtherAgency.total !== 0 || memberOtherAgency.rows.length !== 0
        || memberObligations.total !== 1 || memberObligations.rows[0]?.shift?.id !== memberAgencyFixture.shiftId) {
        stop('AGENCY_REPORT_ROLE_BRAND_SCOPE_MISMATCH', {
          expected: {
            leader_ada_total: 2,
            leader_wrong_brand_total: 0,
            leader_brand_obligations_total: leaderBrandRows.length,
            member_ada_total: 1,
            member_other_agency_total: 0,
            member_obligations_total: 1,
            member_shift_id: memberAgencyFixture.shiftId,
          },
          actual: {
            leader_ada: { total: leaderAda.total ?? null, row_ids: (leaderAda.rows ?? []).map(row => row.id ?? null).sort() },
            leader_wrong_brand: { total: leaderWrongBrand.total ?? null, row_ids: (leaderWrongBrand.rows ?? []).map(row => row.id ?? null).sort() },
            leader_brand_obligations: { total: leaderQueue.total ?? null,
              shift_ids: (leaderQueue.rows ?? []).map(row => row.shift?.id ?? null).sort() },
            member_ada: { total: memberAda.total ?? null,
              shift_ids: (memberAda.rows ?? []).map(row => row.shift_id ?? null).sort() },
            member_other_agency: { total: memberOtherAgency.total ?? null,
              row_ids: (memberOtherAgency.rows ?? []).map(row => row.id ?? null).sort() },
            member_obligations: { total: memberObligations.total ?? null,
              shift_ids: (memberObligations.rows ?? []).map(row => row.shift?.id ?? null).sort() },
          },
        })
      }
      for (const [actor, rpc] of [[admin, 'get_report_list_with_history'], [admin, 'get_report_obligation_page']]) {
        const invalid = await actor.client.rpc(rpc, { p_page: 1, p_page_size: 10, p_filters: { agencyCodes: ['other'] } })
        if (!invalid.error || !/LIST_FILTER_INVALID/u.test(String(invalid.error.message))) stop('AGENCY_REPORT_INVALID_ENUM_NOT_REJECTED')
      }
      const persistedCodes = readDatabase(databaseContainer,
        `SELECT count(*) FROM public.shifts s JOIN public.reports r ON r.shift_id=s.id WHERE s.id IN (${agencyFilterRows.map(row => sqlLiteral(row.shiftId)).join(',')}) AND s.agency_code IN ('ada','snap','live_ai') AND r.id IN (${agencyFilterReportRows.map(row => sqlLiteral(row.reportId)).join(',')})`)
      if (persistedCodes !== '12') stop('AGENCY_REPORT_POSTGRES_FIXTURE_READBACK_MISMATCH')
      const historicalFixture = agencyFilterReportRows.find(row => row.agencyCode === 'snap' && row.brandId === brandIds[1])
      if (!historicalFixture) stop('AGENCY_REPORT_HISTORICAL_FIXTURE_MISSING')
      const archived = await service.from('shifts').update({ archived_at: new Date().toISOString() })
        .eq('id', historicalFixture.shiftId).select('id,archived_at').single()
      await requireNoError(archived, 'AGENCY_REPORT_HISTORICAL_FIXTURE_ARCHIVE_FAILED')
      const historicalPages = [await readReportList(admin, 1, {}), await readReportList(admin, 2, {})]
      const historicalRow = historicalPages.flatMap(page => page.rows ?? []).find(row => row.id === historicalFixture.reportId)
      const historicalContext = historicalPages.map(page => page.historicalShiftContexts?.[historicalFixture.reportId])
        .find(Boolean)
      if (!historicalRow || !historicalContext || historicalContext.brand_id !== brandIds[1]) {
        stop('AGENCY_REPORT_HISTORICAL_SNAPSHOT_NOT_PRESERVED')
      }
      const agencyFilteredPages = [await readReportList(admin, 1, { agencyCodes: ['snap'] }),
        await readReportList(admin, 2, { agencyCodes: ['snap'] })]
      if (agencyFilteredPages.some(page => (page.rows ?? []).some(row => row.id === historicalFixture.reportId))
        || agencyFilteredPages[0].total !== 3) stop('AGENCY_REPORT_HISTORICAL_AGENCY_FILTER_NOT_FAIL_CLOSED')
      return { actual: { rpc_code: 'OK', combinations: 7, admin_rows: 12,
        page_counts: { reports: [10, 2], obligations: [10, 2] },
        scoped: { leader_brand_rows: leaderQueue.total, member_rows: memberAda.total },
        historical_report: { preserved_without_agency_filter: true, excluded_from_current_agency_filter: true } },
        database_readback: { status: 'passed', matches_expected: true, exact_report_and_shift_ids: true },
        negative_authorization: { tested: true, passed: true } }
    })

  const persistedAssignments = await service.from('shift_registrations')
    .select('id,shift_id,user_id,operational_role,staffing_segment_id')
    .in('shift_id', [scopedShiftId, foreignShiftId])
  const assignments = await requireNoError(persistedAssignments, 'ASSIGNMENT_FIXTURE_READBACK_FAILED')
  if (!Array.isArray(assignments) || assignments.length !== 2
    || assignments.some(row => !row.id || row.shift_id !== scopedShiftId
      || ![member.id, memberSupport.id].includes(row.user_id))
    || new Set(assignments.map(row => row.staffing_segment_id)).size !== 2) {
    stop('ASSIGNMENT_FIXTURE_READBACK_MISMATCH')
  }
  const incidentFixtures = seedSyntheticIncidents(databaseContainer, marker, { admin, member, memberSupport },
    { inScope: scopedShiftId }, assignments, storedSegments)
  let d01Receipt = null
  await executeCase('delta-d01-atomic-skip-replacement', 'Admin actor; Member A and Member B fixtures',
    'Replace A with B on exact K02 at its segment boundary; persist one linked pending skip incident and one receipt, preserve A history and other segments, and replay the same key.', async () => {
      const currentShift = await service.from('shifts').select('version').eq('id', d01ShiftId).single()
      const shiftRow = await requireNoError(currentShift, 'D01_SHIFT_READBACK_FAILED')
      const currentRegistration = await service.from('shift_registrations').select('version,status')
        .eq('id', d01OriginalAssignment.id).single()
      const registrationRow = await requireNoError(currentRegistration, 'D01_ORIGINAL_REGISTRATION_READBACK_FAILED')
      if (registrationRow.status !== 'manually_assigned' || !d01K02Segment.start_at) stop('D01_ORIGINAL_FIXTURE_INVALID')
      const idempotencyKey = randomUUID()
      const invoke = (actor, reason = 'Synthetic K02 skip replacement') => actor.client.rpc('replace_shift_assignment_with_incident_v1', {
        p_shift_id: d01ShiftId, p_staffing_segment_id: d01K02Segment.id,
        p_registration_id: d01OriginalAssignment.id, p_replacement_user_id: memberUnassigned.id,
        p_role: 'host', p_expected_shift_version: shiftRow.version,
        p_expected_registration_version: registrationRow.version, p_effective_at: d01K02Segment.start_at,
        p_reason: reason, p_is_emergency: true, p_idempotency_key: idempotencyKey,
        p_incident_type: 'skip', p_evidence_reference_id: null,
      }).single()
      const response = await requireNoError(await invoke(admin), 'D01_ATOMIC_REPLACEMENT_FAILED')
      const incident = response?.canonical_incident
      if (!response?.replacement_id || !incident?.id || incident.shift_id !== d01ShiftId
        || incident.staffing_segment_id !== d01K02Segment.id
        || incident.original_registration_id !== d01OriginalAssignment.id
        || incident.original_staff_id !== member.id || incident.replacement_staff_id !== memberUnassigned.id
        || incident.incident_type !== 'skip' || incident.review_state !== 'pending') {
        stop('D01_RESPONSE_MISMATCH')
      }
      const replay = await requireNoError(await invoke(admin), 'D01_SAME_KEY_REPLAY_FAILED')
      if (replay.replacement_id !== response.replacement_id
        || replay.canonical_incident?.id !== incident.id
        || replay.registration?.id !== response.registration?.id) stop('D01_SAME_KEY_REPLAY_MISMATCH')
      const changedPayload = await invoke(admin, 'Changed payload must not be accepted')
      if (!changedPayload.error || !String(changedPayload.error.message).includes('IDEMPOTENCY_KEY_REUSED')) {
        stop('D01_CHANGED_PAYLOAD_NOT_REJECTED')
      }
      const unauthorizedLeader = await invoke(leader)
      if (!unauthorizedLeader.error
        || !/STAFFING_PERMISSION_REQUIRED|ACTOR_NOT_AUTHORIZED|EMERGENCY_REPLACEMENT_ADMIN_ONLY/u.test(String(unauthorizedLeader.error.message))) {
        stop('D01_NON_ADMIN_EMERGENCY_NOT_DENIED')
      }
      const registrationReadback = await service.from('shift_registrations')
        .select('id,user_id,operational_role,status,staffing_segment_id')
        .in('id', [d01OriginalAssignment.id, response.registration.id])
      const registrations = await requireNoError(registrationReadback, 'D01_REGISTRATION_READBACK_FAILED')
      const original = registrations.find(row => row.id === d01OriginalAssignment.id)
      const replacement = registrations.find(row => row.id === response.registration.id)
      if (registrations.length !== 2 || original?.user_id !== member.id || original.status !== 'removed'
        || replacement?.user_id !== memberUnassigned.id || replacement.status !== 'manually_assigned'
        || replacement.staffing_segment_id !== d01K02Segment.id) stop('D01_REGISTRATION_STATE_MISMATCH')
      const postgresCount = readDatabase(databaseContainer,
        `SELECT count(*) FROM private.rc19_staff_incidents i JOIN public.rc19_shift_assignment_replacements r ON r.id=i.replacement_receipt_id WHERE i.id=${sqlLiteral(incident.id)}::uuid AND i.shift_id=${sqlLiteral(d01ShiftId)} AND i.staffing_segment_id=${sqlLiteral(d01K02Segment.id)} AND i.original_registration_id=${sqlLiteral(d01OriginalAssignment.id)} AND i.original_staff_id=${sqlLiteral(member.id)} AND i.replacement_registration_id=${sqlLiteral(response.registration.id)} AND i.replacement_staff_id=${sqlLiteral(memberUnassigned.id)} AND i.incident_type='skip' AND i.review_state='pending' AND r.id=${sqlLiteral(response.replacement_id)}::uuid AND r.idempotency_key=${sqlLiteral(idempotencyKey)}::uuid AND (SELECT count(*) FROM private.rc19_incident_replacement_requests b WHERE b.actor_id=${sqlLiteral(admin.id)} AND b.idempotency_key=${sqlLiteral(idempotencyKey)}::uuid AND b.incident_id=i.id)=1`)
      if (postgresCount !== '1') stop('D01_INCIDENT_RECEIPT_POSTGRES_READBACK_MISMATCH')
      const otherSegmentRows = readDatabase(databaseContainer,
        `SELECT count(*) FROM public.shift_registrations WHERE shift_id=${sqlLiteral(d01ShiftId)} AND staffing_segment_id IN (${sqlLiteral(storedSegments.find(row => row.shift_id === d01ShiftId && row.segment_index === 1).id)},${sqlLiteral(storedSegments.find(row => row.shift_id === d01ShiftId && row.segment_index === 3).id)})`)
      if (otherSegmentRows !== '0') stop('D01_OTHER_SEGMENTS_CHANGED')
      const replacementHistory = readDatabase(databaseContainer,
        `SELECT count(*) FROM private.rc19_staff_incidents WHERE shift_id=${sqlLiteral(d01ShiftId)} AND original_staff_id=${sqlLiteral(memberUnassigned.id)} AND incident_type='skip'`)
      if (replacementHistory !== '0') stop('D01_REPLACEMENT_INHERITED_SKIP_HISTORY')
      d01Receipt = { shiftId: d01ShiftId, segmentId: d01K02Segment.id,
        originalRegistrationId: d01OriginalAssignment.id, replacementRegistrationId: response.registration.id,
        incidentId: incident.id, replacementReceiptId: response.replacement_id, idempotencyKey }
      return { actual: { rpc_code: 'OK', response: {
        replacement_id: response.replacement_id, incident_id: incident.id,
        original_registration_id: incident.original_registration_id,
        replacement_registration_id: response.registration.id,
      } }, database_readback: { status: 'passed', matches_expected: true },
      negative_authorization: { tested: true, passed: true } }
    })
  const unassignedMemberResult = await service.from('shift_registrations')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', memberUnassigned.id)
    .in('shift_id', [scopedShiftId, foreignShiftId])
  await requireNoError(unassignedMemberResult, 'UNASSIGNED_MEMBER_READBACK_FAILED')
  if (unassignedMemberResult.count !== 0) stop('UNASSIGNED_MEMBER_HAS_ASSIGNMENT')

  const workforceArgs = (agencyId, brandId, staffId = null, limit = 1, offset = 0) => ({
    p_month: '2099-12-01', p_staff_id: staffId, p_brand_id: brandId, p_role: null,
    p_agency_id: agencyId, p_platform_id: null, p_review_state: null, p_incident_type: null,
    p_limit: limit, p_offset: offset,
  })
  await executeCase('agency-membership-effective-scope', 'scoped Leader',
    'Active Brand and canonical Agency membership permit the scoped Workforce RPC; readback remains within scope.', async () => {
      const result = await leader.client.rpc('rc19_workforce_incident_monthly_v2',
        workforceArgs(agencyIds.inScope, brandIds[0], null, 1, 0))
      const data = await requireNoError(result, 'AGENCY_IN_SCOPE_RPC_DENIED')
      if (!data || data.month !== '2099-12' || data.pageLimit !== 1 || data.pageOffset !== 0) stop('AGENCY_IN_SCOPE_RESULT_INVALID')
      return { actual: { rpc_code: 'OK' }, database_readback: { status: 'passed', matches_expected: true },
        negative_authorization: { tested: false, passed: false } }
    })
  await executeCase('agency-wrong-agency-denial', 'scoped Leader',
    'A valid Brand-scoped Leader without membership in the requested Agency is denied.', async () => {
      const result = await leader.client.rpc('rc19_workforce_incident_monthly_v2',
        workforceArgs(agencyIds.outOfScope, brandIds[0], null, 1, 0))
      if (!result.error || !String(result.error.message).includes('WORKFORCE_AGENCY_SCOPE_REQUIRED')) stop('AGENCY_WRONG_SCOPE_NOT_DENIED')
      return { actual: { rpc_code: 'WORKFORCE_AGENCY_SCOPE_REQUIRED' },
        database_readback: { status: 'passed', matches_expected: true },
        negative_authorization: { tested: true, passed: true } }
    })
  await executeCase('agency-revocation-denial', 'Brand-scoped Leader with revoked Agency membership',
    'Revoked canonical Agency membership denies access even when the independent Brand scope remains active.', async () => {
      const result = await leaderRevoked.client.rpc('rc19_workforce_incident_monthly_v2',
        workforceArgs(agencyIds.inScope, brandIds[0], null, 1, 0))
      if (!result.error || !String(result.error.message).includes('WORKFORCE_AGENCY_SCOPE_REQUIRED')) stop('AGENCY_REVOKED_MEMBERSHIP_NOT_DENIED')
      return { actual: { rpc_code: 'WORKFORCE_AGENCY_SCOPE_REQUIRED' },
        database_readback: { status: 'passed', matches_expected: true },
        negative_authorization: { tested: true, passed: true } }
    })
  await executeCase('workforce-full-scope-pagination', 'Admin and scoped Leader',
    'Identical filters return equal aggregate totals across pages and persisted rows match the actor RPC projection.', async () => {
      const args1 = workforceArgs(agencyIds.inScope, brandIds[0], null, 1, 0)
      const args2 = workforceArgs(agencyIds.inScope, brandIds[0], null, 1, 1)
      const [page1, page2] = await Promise.all([
        leader.client.rpc('rc19_workforce_incident_monthly_v2', args1),
        leader.client.rpc('rc19_workforce_incident_monthly_v2', args2),
      ])
      const first = await requireNoError(page1, 'WORKFORCE_PAGE_ONE_FAILED')
      const second = await requireNoError(page2, 'WORKFORCE_PAGE_TWO_FAILED')
      const aggregateKeys = ['totalIncidents','totalDistinctShifts','totalDistinctStaff','summary']
      if (aggregateKeys.some(key => JSON.stringify(first?.[key]) !== JSON.stringify(second?.[key]))) stop('WORKFORCE_TOTALS_CHANGED_ACROSS_PAGES')
      if (first.totalIncidents !== 2 || first.totalDistinctShifts !== 1 || first.totalDistinctStaff !== 2
        || first.summary?.pendingCount !== 1 || first.summary?.confirmedCount !== 1
        || first.summary?.confirmedLateCount !== 1 || first.summary?.verifiedLateMinutesTotal !== 7) {
        stop('WORKFORCE_FULL_SCOPE_TOTALS_MISMATCH')
      }
      const persistedCount = readDatabase(databaseContainer,
        `SELECT count(*) FROM private.rc19_staff_incidents WHERE id IN (${sqlLiteral(incidentFixtures.pendingId)}::uuid,${sqlLiteral(incidentFixtures.confirmedId)}::uuid)`)
      if (persistedCount !== '2') stop('WORKFORCE_POSTGRES_READBACK_MISMATCH')
      const selfScopeDenial = await member.client.rpc('rc19_workforce_incident_monthly_v2',
        workforceArgs(agencyIds.inScope, brandIds[0], admin.id, 1, 0))
      if (!selfScopeDenial.error || !String(selfScopeDenial.error.message).includes('WORKFORCE_SELF_SCOPE_REQUIRED')) {
        stop('WORKFORCE_MEMBER_SELF_SCOPE_NOT_ENFORCED')
      }
      return { actual: { rpc_code: 'OK' }, database_readback: { status: 'passed', matches_expected: true },
        negative_authorization: { tested: true, passed: true } }
    })
  await executeCase('delta-d08-d09-canonical-staff-history', 'Admin, scoped Leader, original Member and replacement Member',
    'Canonical history RPC returns exact original incident rows across pages, hides unrelated staff and revoked scopes, and never attributes a replacement incident to its replacement worker.', async () => {
      if (!d01Receipt) stop('INCIDENT_HISTORY_REPLACEMENT_PREREQUISITE_FAILED')
      const args = { p_staff_id: member.id, p_limit: 1, p_before_date: null, p_before_id: null }
      const invoke = (actor, parameters = args) => actor.client.rpc('rc19_staff_incident_history_v1', parameters)
      const pg = JSON.parse(readDatabase(databaseContainer, `
        SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id,'business_date',i.business_date,
          'shift_id',i.shift_id,'original_staff_id',i.original_staff_id,'replacement_staff_id',i.replacement_staff_id,
          'review_state',i.review_state,'incident_type',i.incident_type) ORDER BY i.business_date DESC,i.id DESC),'[]'::jsonb)::text
        FROM private.rc19_staff_incidents i WHERE i.original_staff_id=${sqlLiteral(member.id)}
      `))
      if (pg.length !== 2 || !pg.some(row => row.id === incidentFixtures.pendingId)
        || !pg.some(row => row.id === d01Receipt.incidentId && row.replacement_staff_id === memberUnassigned.id)) {
        stop('INCIDENT_HISTORY_POSTGRES_FIXTURE_MISMATCH')
      }
      const readPages = async actor => {
        const first = await requireNoError(await invoke(actor), 'INCIDENT_HISTORY_PAGE_ONE_FAILED')
        if (first.items?.length !== 1 || first.has_more !== true) stop('INCIDENT_HISTORY_FIRST_CURSOR_MISMATCH')
        const second = await requireNoError(await invoke(actor, { ...args,
          p_before_date: first.items[0].business_date, p_before_id: first.items[0].id,
        }), 'INCIDENT_HISTORY_PAGE_TWO_FAILED')
        if (second.items?.length !== 1 || second.has_more !== false) stop('INCIDENT_HISTORY_SECOND_CURSOR_MISMATCH')
        const rows = [...first.items, ...second.items]
        const projection = rows.map(row => Object.fromEntries(Object.keys(pg[0]).map(key => [key,row[key]])))
        if (!isDeepStrictEqual(projection, pg) || rows.some(row => !row.reason || !row.original_registration_id
          || Object.hasOwn(row,'evidence_reference_id') || row.verified_late_minutes !== null)) {
          stop('INCIDENT_HISTORY_EXACT_ROW_MISMATCH')
        }
        return rows.length
      }
      const adminCount = await readPages(admin)
      const leaderCount = await readPages(leader)
      const memberCount = await readPages(member)
      const replacement = await requireNoError(await invoke(memberUnassigned, { ...args, p_staff_id: memberUnassigned.id }),
        'INCIDENT_HISTORY_REPLACEMENT_SELF_FAILED')
      const denied = await invoke(memberUnassigned)
      const foreign = await requireNoError(await invoke(leaderOtherBrand), 'INCIDENT_HISTORY_FOREIGN_BRAND_FAILED')
      const revoked = await requireNoError(await invoke(leaderRevoked), 'INCIDENT_HISTORY_REVOKED_FAILED')
      const anonymousResult = await anonymous.rpc('rc19_staff_incident_history_v1', args)
      const invalidCursor = await invoke(admin, { ...args, p_before_id: pg[0].id })
      if (replacement.items?.length !== 0 || replacement.has_more !== false
        || denied.error?.code !== '42501' || !String(denied.error.message).includes('WORKFORCE_SELF_SCOPE_REQUIRED')
        || foreign.items?.length !== 0 || revoked.items?.length !== 0
        || !anonymousResult.error || invalidCursor.error?.code !== '22023') {
        stop('INCIDENT_HISTORY_SCOPE_OR_CURSOR_DENIAL_MISMATCH')
      }
      return { actual: { rpc_code: 'INCIDENT_HISTORY_SCOPED_OK', diagnostics: {
        exact_pg_rows: pg.length, admin_rows: adminCount, leader_rows: leaderCount, member_rows: memberCount,
        replacement_rows: replacement.items.length, foreign_brand_rows: foreign.items.length,
        revoked_agency_rows: revoked.items.length, cross_member_denied: true, anonymous_denied: true,
        invalid_cursor_denied: true, cursor_pages: 2,
      } }, database_readback: { status: 'passed', matches_expected: true },
        negative_authorization: { tested: true, passed: true } }
    })
  await executeCase('operational-note-draft-submit-review-revisions', 'Assigned Member, wrong author Member, Admin reviewer',
    'Actor-bound draft replay/edit, stale-version rejection, submit, wrong-author denial, review, immutable revisions and independent PostgreSQL readback.', async () => {
      const noteIdempotencyKey = randomUUID()
      const noteContent = `Synthetic D06 note ${randomUUID()}`
      const noteArgs = { p_action: 'save_draft', p_note_id: null, p_expected_version: null,
        p_idempotency_key: noteIdempotencyKey, p_shift_id: scopedShiftId, p_business_date: '2099-12-01',
        p_category: 'attendance', p_note: noteContent, p_actual_event_time: '2099-12-01T03:30:00.000Z',
        p_affected_role: 'host', p_affected_user_id: member.id,
        p_staffing_segment_id: segmentByKey.get(`${scopedShiftId}:1`), p_canonical_incident_id: null }
      const created = await requireNoError(await member.client.rpc('mutate_shift_operational_note_v1', noteArgs),
        'OPERATIONAL_NOTE_DRAFT_CREATE_FAILED')
      if (!created?.note?.id || created.note.author_id !== member.id || created.note.workflow_state !== 'draft'
        || created.note.version !== 1 || created.note.staffing_segment_id !== noteArgs.p_staffing_segment_id) {
        stop('OPERATIONAL_NOTE_DRAFT_STATE_MISMATCH')
      }
      const replay = await requireNoError(await member.client.rpc('mutate_shift_operational_note_v1', noteArgs),
        'OPERATIONAL_NOTE_DRAFT_REPLAY_FAILED')
      if (replay.note?.id !== created.note.id || replay.replayed !== true || replay.revision !== 1) {
        stop('OPERATIONAL_NOTE_DRAFT_REPLAY_MISMATCH')
      }
      // A distinct authenticated session must actually recover the saved draft.
      // Keep the primary runner session independent so subsequent probes are unaffected.
      const noteCredentials = credentials.find(item => item.name === 'member')
      if (!noteCredentials) stop('D06_RELOGIN_CREDENTIAL_MISSING')
      const signInNoteActor = async () => {
        const client = safeClient(url, anonKey)
        const login = await client.auth.signInWithPassword({ email: noteCredentials.email, password: noteCredentials.password })
        if (login.error || login.data.user?.id !== member.id || !login.data.session) stop('D06_RELOGIN_IDENTITY_MISMATCH')
        return client
      }
      const firstSession = await signInNoteActor()
      const otherContent = `Synthetic D06 separate shift ${randomUUID()}`
      const otherDraft = await requireNoError(await firstSession.rpc('mutate_shift_operational_note_v1', {
        ...noteArgs, p_shift_id: swapShiftId, p_business_date: '2099-12-04',
        p_category: 'normal', p_note: otherContent, p_actual_event_time: '2099-12-04T03:30:00.000Z',
        p_idempotency_key: randomUUID(), p_affected_role: null, p_affected_user_id: null,
        p_staffing_segment_id: null,
      }), 'D06_OTHER_SHIFT_DRAFT_FAILED')
      if (!otherDraft?.note?.id || otherDraft.note.id === created.note.id
        || otherDraft.note.shift_id !== swapShiftId || otherDraft.note.author_id !== member.id) {
        stop('D06_OTHER_SHIFT_DRAFT_IDENTITY_MISMATCH')
      }
      const logout = await firstSession.auth.signOut({ scope: 'local' })
      if (logout.error) stop('D06_LOCAL_LOGOUT_FAILED')
      const loggedOut = await firstSession.auth.getSession()
      if (loggedOut.error || loggedOut.data.session !== null) stop('D06_SESSION_NOT_CLEARED')
      const freshNoteActor = await signInNoteActor()
      const readShiftDrafts = async shiftId => requireNoError(await freshNoteActor
        .from('shift_operational_notes').select('id,shift_id,note,version,workflow_state,author_id')
        .eq('shift_id', shiftId).in('id', [created.note.id, otherDraft.note.id]), 'D06_AUTHENTICATED_DRAFT_READ_FAILED')
      const firstA = await readShiftDrafts(scopedShiftId)
      const switchedB = await readShiftDrafts(swapShiftId)
      const returnedA = await readShiftDrafts(scopedShiftId)
      const matchesDraft = (rows, id, shiftId, content) => Array.isArray(rows) && rows.length === 1
        && rows[0].id === id && rows[0].shift_id === shiftId && rows[0].author_id === member.id
        && rows[0].note === content && rows[0].version === 1 && rows[0].workflow_state === 'draft'
      if (!matchesDraft(firstA, created.note.id, scopedShiftId, noteContent)
        || !matchesDraft(switchedB, otherDraft.note.id, swapShiftId, otherContent)
        || !isDeepStrictEqual(firstA, returnedA)) stop('D06_RELOGIN_SHIFT_ISOLATION_MISMATCH')
      const wrongShift = await freshNoteActor.rpc('mutate_shift_operational_note_v1', {
        ...noteArgs, p_note_id: created.note.id, p_expected_version: 1, p_shift_id: swapShiftId,
        p_business_date: '2099-12-04', p_idempotency_key: randomUUID(), p_staffing_segment_id: null,
        p_affected_role: null, p_affected_user_id: null,
      })
      if (!wrongShift.error || wrongShift.error.code !== '22023'
        || !String(wrongShift.error.message).includes('NOTE_SHIFT_IMMUTABLE')) stop('D06_WRONG_SHIFT_MUTATION_NOT_DENIED')
      const draftReadback = JSON.parse(readDatabase(databaseContainer, `
        SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'shift_id',shift_id,'note',note,'author_id',author_id,
          'version',version,'workflow_state',workflow_state) ORDER BY id),'[]'::jsonb)::text
        FROM public.shift_operational_notes WHERE id IN (${sqlLiteral(created.note.id)},${sqlLiteral(otherDraft.note.id)}) AND deleted_at IS NULL
      `))
      if (!Array.isArray(draftReadback) || draftReadback.length !== 2
        || !matchesDraft(draftReadback.filter(row => row.id === created.note.id), created.note.id, scopedShiftId, noteContent)
        || !matchesDraft(draftReadback.filter(row => row.id === otherDraft.note.id), otherDraft.note.id, swapShiftId, otherContent)) {
        stop('D06_RELOGIN_POSTGRES_READBACK_MISMATCH')
      }
      const editedContent = `${noteContent} edited after shift navigation`
      const edited = await requireNoError(await freshNoteActor.rpc('mutate_shift_operational_note_v1', {
        ...noteArgs, p_note_id: created.note.id, p_expected_version: 1,
        p_idempotency_key: randomUUID(), p_note: editedContent,
      }), 'OPERATIONAL_NOTE_DRAFT_EDIT_FAILED')
      if (edited.note?.version !== 2 || edited.note.note !== editedContent || edited.note.workflow_state !== 'draft') {
        stop('OPERATIONAL_NOTE_DRAFT_EDIT_STATE_MISMATCH')
      }
      const staleEdit = await member.client.rpc('mutate_shift_operational_note_v1', {
        ...noteArgs, p_note_id: created.note.id, p_expected_version: 1,
        p_idempotency_key: randomUUID(), p_note: `${editedContent} stale write`,
      })
      if (!staleEdit.error || !String(staleEdit.error.message).includes('NOTE_VERSION_CONFLICT')) {
        stop('OPERATIONAL_NOTE_STALE_VERSION_NOT_REJECTED')
      }
      const reviewArgs = { p_note_id: created.note.id, p_expected_version: 2,
        p_idempotency_key: randomUUID(), p_shift_id: null, p_business_date: null, p_category: null,
        p_note: null, p_actual_event_time: null, p_affected_role: null, p_affected_user_id: null,
        p_staffing_segment_id: null, p_canonical_incident_id: null }
      const wrongAuthorSubmit = await memberSupport.client.rpc('mutate_shift_operational_note_v1', {
        ...reviewArgs, p_action: 'submit', p_expected_version: 2,
      })
      if (!wrongAuthorSubmit.error || !String(wrongAuthorSubmit.error.message).includes('NOTE_AUTHOR_REQUIRED')) {
        stop('OPERATIONAL_NOTE_WRONG_AUTHOR_NOT_DENIED')
      }
      const submitted = await requireNoError(await member.client.rpc('mutate_shift_operational_note_v1', {
        ...reviewArgs, p_action: 'submit', p_expected_version: 2,
      }), 'OPERATIONAL_NOTE_SUBMIT_FAILED')
      if (submitted.note?.workflow_state !== 'submitted' || submitted.note.version !== 3) {
        stop('OPERATIONAL_NOTE_SUBMIT_STATE_MISMATCH')
      }
      const approved = await requireNoError(await admin.client.rpc('mutate_shift_operational_note_v1', {
        ...reviewArgs, p_action: 'approve', p_expected_version: 3, p_idempotency_key: randomUUID(),
      }), 'OPERATIONAL_NOTE_REVIEW_FAILED')
      if (approved.note?.workflow_state !== 'reviewed' || approved.note.version !== 4) {
        stop('OPERATIONAL_NOTE_REVIEW_STATE_MISMATCH')
      }
      const storedJson = readDatabase(databaseContainer,
        `SELECT json_build_object('id',id,'shift_id',shift_id,'business_date',business_date,'category',category,'note',note,'author_id',author_id,'version',version,'workflow_state',workflow_state,'staffing_segment_id',staffing_segment_id)::text FROM public.shift_operational_notes WHERE id=${sqlLiteral(created.note.id)} AND deleted_at IS NULL`)
      let stored
      try { stored = JSON.parse(storedJson) } catch { stop('OPERATIONAL_NOTE_DATABASE_READBACK_INVALID') }
      if (!stored || stored.shift_id !== scopedShiftId || stored.author_id !== member.id
        || stored.business_date !== '2099-12-01' || stored.category !== 'attendance'
        || stored.note !== editedContent || stored.version !== 4 || stored.workflow_state !== 'reviewed'
        || stored.staffing_segment_id !== noteArgs.p_staffing_segment_id) stop('OPERATIONAL_NOTE_DATABASE_READBACK_MISMATCH')
      const revisionsJson = readDatabase(databaseContainer,
        `SELECT coalesce(json_agg(json_build_object('version',version,'action',action,'snapshot',snapshot,'actor_id',actor_id) ORDER BY version),'[]'::json)::text FROM public.shift_operational_note_revisions WHERE note_id=${sqlLiteral(created.note.id)}`)
      let revisions
      try { revisions = JSON.parse(revisionsJson) } catch { stop('OPERATIONAL_NOTE_REVISION_READBACK_INVALID') }
      if (!Array.isArray(revisions) || revisions.length !== 4 || revisions.map(row => row.version).join(',') !== '1,2,3,4'
        || revisions[0].snapshot?.note !== noteContent || revisions[1].snapshot?.note !== editedContent
        || revisions[3].snapshot?.workflow_state !== 'reviewed') stop('OPERATIONAL_NOTE_IMMUTABLE_REVISION_READBACK_MISMATCH')
      const receiptCount = readDatabase(databaseContainer,
        `SELECT count(*) FROM private.rc19_shift_note_idempotency WHERE note_id=${sqlLiteral(created.note.id)} AND actor_id IN (${sqlLiteral(member.id)},${sqlLiteral(admin.id)})`)
      if (receiptCount !== '4') stop('OPERATIONAL_NOTE_RECEIPT_POSTGRES_READBACK_MISMATCH')
      const unchangedOther = await readShiftDrafts(swapShiftId)
      if (!matchesDraft(unchangedOther, otherDraft.note.id, swapShiftId, otherContent)) stop('D06_OTHER_DRAFT_MUTATED')
      const otherRevisionCount = readDatabase(databaseContainer,
        `SELECT count(*) FROM public.shift_operational_note_revisions WHERE note_id=${sqlLiteral(otherDraft.note.id)}`)
      if (otherRevisionCount !== '1') stop('D06_OTHER_DRAFT_REVISION_CHANGED')
      return { actual: { rpc_code: 'DRAFT_EDIT_SUBMIT_REVIEW_OK', revision_count: 4,
        replayed: replay.replayed === true, stale_write: 'NOTE_VERSION_CONFLICT',
        diagnostics: { fresh_session: true, prior_session_cleared: true, shift_a_b_a_readback: true,
          wrong_shift_denial: 'NOTE_SHIFT_IMMUTABLE', original_revision_count: revisions.length,
          other_draft_revision_count: Number(otherRevisionCount), exact_draft_rows: draftReadback.length } },
        database_readback: { status: 'passed', matches_expected: true },
        negative_authorization: { tested: true, passed: true } }
    })
  // Snapshot the exact shifts on which real PASS/Swap will execute. Do not
  // infer incident neutrality from a pre-seeded row or from successful UI.
  const neutralShiftIds = [scopedShiftId, swapShiftId, swapConflictShiftId].map(sqlLiteral).join(',')
  const readNeutralitySnapshot = () => JSON.parse(readDatabase(databaseContainer, `
    SELECT jsonb_build_object(
      'incident_count', (SELECT count(*) FROM private.rc19_staff_incidents WHERE shift_id IN (${neutralShiftIds})),
      'incident_hash', (SELECT md5(coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id)::text,'[]')) FROM private.rc19_staff_incidents i WHERE i.shift_id IN (${neutralShiftIds})),
      'actual_count', (SELECT count(*) FROM public.workforce_actual_segments WHERE shift_id IN (${neutralShiftIds})),
      'actual_hash', (SELECT md5(coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id)::text,'[]')) FROM public.workforce_actual_segments a WHERE a.shift_id IN (${neutralShiftIds})),
      'payroll_count', (SELECT count(*) FROM public.workforce_payroll_lines p JOIN public.workforce_actual_segments a ON a.id=p.segment_id WHERE a.shift_id IN (${neutralShiftIds})),
      'payroll_hash', (SELECT md5(coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.id)::text,'[]')) FROM public.workforce_payroll_lines p JOIN public.workforce_actual_segments a ON a.id=p.segment_id WHERE a.shift_id IN (${neutralShiftIds})),
      'photo_count', (SELECT count(*) FROM public.self_attendance_photo_evidence WHERE shift_id IN (${neutralShiftIds}))
    )::text
  `))
  let neutralityBefore = null
  await executeCase('pass-swap-same-key-concurrency-and-replay', 'Requester Member',
    'Exact-segment PASS, reciprocal Exchange, submit/accept/reject/Leader approval/cancel, conflict validation, same-key replay after authorization changes, and persisted assignment identities.', async () => {
      const source = assignments.find(row => row.user_id === member.id)
      const sourceSegment = storedSegments.find(row => row.id === source?.staffing_segment_id)
      if (!source || !sourceSegment) stop('SWAP_SOURCE_ASSIGNMENT_FIXTURE_MISSING')
      neutralityBefore = readNeutralitySnapshot()
      if (neutralityBefore.incident_count !== 2 || neutralityBefore.photo_count !== 0) {
        stop('D03_NEUTRALITY_FIXTURE_MISMATCH')
      }
      const key = randomUUID()
      const payload = { source_registration_id: source.id, mode: 'replacement', reason: 'RC19 acceptance',
        target_shift_id: null, replacement_staff_id: memberUnassigned.id,
        counterpart_registration_id: null, notes: 'Disposable receipt acceptance' }
      const preflight = await member.client.rpc('check_shift_swap_conflict', {
        p_source_registration_id: source.id, p_mode: 'replacement', p_replacement_staff_id: memberUnassigned.id,
        p_target_shift_id: null, p_counterpart_registration_id: null,
      })
      if (preflight.error || preflight.data !== 'VERIFIED_CLEAR') stop('SWAP_CLEAR_CANDIDATE_PREFLIGHT_FAILED')
      const crossAgencyKey = randomUUID()
      const crossAgency = await member.client.rpc('shift_swap_operation_v1', {
        p_action: 'create', p_request_id: null,
        p_payload: { ...payload, replacement_staff_id: memberOutAgency.id }, p_idempotency_key: crossAgencyKey,
      })
      if (!crossAgency.error || !String(crossAgency.error.message).includes('RC19_AGENCY_MEMBERSHIP_REQUIRED')) {
        stop('SWAP_CROSS_AGENCY_CANDIDATE_NOT_DENIED')
      }
      if (readDatabase(databaseContainer,
        `SELECT count(*) FROM private.rc19_swap_operation_receipts WHERE actor_id=${sqlLiteral(member.id)} AND idempotency_key=${sqlLiteral(crossAgencyKey)}::uuid`) !== '0') {
        stop('SWAP_CROSS_AGENCY_DENIAL_PERSISTED_RECEIPT')
      }
      recordPassSwapSubcase('pass-swap-cross-agency-and-clear-preflight', 'Requester Member and cross-Agency Member',
        'VERIFIED_CLEAR plus RC19_AGENCY_MEMBERSHIP_REQUIRED', true, true)
      const invoke = () => member.client.rpc('shift_swap_operation_v1', {
        p_action: 'create', p_request_id: null, p_payload: payload, p_idempotency_key: key,
      }).single()
      const [first, concurrent] = await Promise.all([invoke(), invoke()])
      const firstRow = await requireNoError(first, 'SWAP_CREATE_FAILED')
      const concurrentRow = await requireNoError(concurrent, 'SWAP_CONCURRENT_RETRY_FAILED')
      if (firstRow.id !== concurrentRow.id) stop('SWAP_CONCURRENT_DUPLICATE_REQUEST')
      const replay = await invoke()
      const replayRow = await requireNoError(replay, 'SWAP_REPLAY_FAILED')
      if (replayRow.id !== firstRow.id) stop('SWAP_REPLAY_RESULT_MISMATCH')
      const freshMember = safeClient(url, anonKey)
      const memberCredentials = credentials.find(item => item.name === 'member')
      if (!memberCredentials) stop('SWAP_REAUTH_CREDENTIAL_MISSING')
      const relogin = await freshMember.auth.signInWithPassword({ email: memberCredentials.email, password: memberCredentials.password })
      if (relogin.error || relogin.data.user?.id !== member.id || !relogin.data.session) stop('SWAP_REAUTH_IDENTITY_MISMATCH')
      const freshReplay = await requireNoError(await freshMember.rpc('shift_swap_operation_v1', {
        p_action: 'create', p_request_id: null, p_payload: payload, p_idempotency_key: key,
      }).single(), 'SWAP_REAUTH_REPLAY_FAILED')
      if (freshReplay.id !== firstRow.id || freshReplay.version !== firstRow.version) stop('SWAP_REAUTH_REPLAY_MISMATCH')
      const reauthReadback = readDatabase(databaseContainer,
        `SELECT count(*) FROM public.swap_requests q WHERE q.id=${sqlLiteral(firstRow.id)} AND q.requester_id=${sqlLiteral(member.id)} AND q.version=${Number(firstRow.version)} AND (SELECT count(*) FROM private.rc19_swap_operation_receipts r WHERE r.actor_id=${sqlLiteral(member.id)} AND r.idempotency_key=${sqlLiteral(key)}::uuid AND r.action='create')=1`)
      if (reauthReadback !== '1') stop('SWAP_REAUTH_POSTGRES_READBACK_MISMATCH')
      recordPassSwapSubcase('pass-swap-reauthenticated-replay', 'Requester Member in fresh GoTrue session',
        'SAME_REQUEST_AND_ONE_RECEIPT_AFTER_REAUTH', false, true)
      const changed = await member.client.rpc('shift_swap_operation_v1', {
        p_action: 'create', p_request_id: null, p_payload: { ...payload, reason: 'changed payload' }, p_idempotency_key: key,
      }).single()
      if (!changed.error || !String(changed.error.message).includes('SWAP_IDEMPOTENCY_KEY_REUSED')) stop('SWAP_CHANGED_PAYLOAD_NOT_REJECTED')
      const changedAction = await member.client.rpc('shift_swap_operation_v1', {
        p_action: 'respond_reject', p_request_id: firstRow.id,
        p_payload: { expected_version: 1, notes: 'action binding check' }, p_idempotency_key: key,
      })
      if (!changedAction.error || !String(changedAction.error.message).includes('SWAP_IDEMPOTENCY_KEY_REUSED')) {
        stop('SWAP_CHANGED_ACTION_NOT_REJECTED')
      }
      const crossActor = await memberSupport.client.rpc('shift_swap_operation_v1', {
        p_action: 'create', p_request_id: null, p_payload: payload, p_idempotency_key: key,
      })
      if (!crossActor.error || !/SWAP_ACTOR_NOT_AUTHORIZED|SWAP_NOT_OWNER|SWAP_REQUEST_NOT_AUTHORIZED/u.test(String(crossActor.error.message))) {
        stop('SWAP_CROSS_ACTOR_MUTATION_NOT_DENIED')
      }
      const staleAccept = await memberUnassigned.client.rpc('shift_swap_operation_v1', {
        p_action: 'accept', p_request_id: firstRow.id,
        p_payload: { expected_version: firstRow.version + 99, notes: 'Stale acceptance must fail' }, p_idempotency_key: randomUUID(),
      })
      if (!staleAccept.error || !/STALE|VERSION/u.test(String(staleAccept.error.message))) stop('SWAP_STALE_VERSION_NOT_REJECTED')
      const acceptKey = randomUUID()
      const accepted = await requireNoError(await memberUnassigned.client.rpc('shift_swap_operation_v1', {
        p_action: 'accept', p_request_id: firstRow.id,
        p_payload: { expected_version: firstRow.version, notes: 'Synthetic candidate acceptance' }, p_idempotency_key: acceptKey,
      }).single(), 'SWAP_CANDIDATE_ACCEPT_FAILED')
      if (accepted.status !== 'accepted' || accepted.requester_id !== member.id
        || accepted.replacement_staff_id !== memberUnassigned.id) stop('SWAP_CANDIDATE_ACCEPT_STATE_MISMATCH')
      const acceptedReplay = await requireNoError(await memberUnassigned.client.rpc('shift_swap_operation_v1', {
        p_action: 'accept', p_request_id: firstRow.id,
        p_payload: { expected_version: firstRow.version, notes: 'Synthetic candidate acceptance' }, p_idempotency_key: acceptKey,
      }).single(), 'SWAP_CANDIDATE_ACCEPT_REPLAY_FAILED')
      if (acceptedReplay.id !== accepted.id || acceptedReplay.version !== accepted.version) stop('SWAP_ACCEPT_REPLAY_MISMATCH')
      if (readDatabase(databaseContainer,
        `SELECT count(*) FROM public.swap_requests WHERE id=${sqlLiteral(firstRow.id)} AND status='accepted' AND version=${Number(accepted.version)}`) !== '1') {
        stop('SWAP_ACCEPTED_STATE_POSTGRES_READBACK_MISMATCH')
      }
      recordPassSwapSubcase('pass-swap-stale-version-and-candidate-acceptance', 'Clear candidate Member',
        'STALE_VERSION_DENIED_AND_ACCEPTED_REPLAY_STABLE', true, true)
      const approvalKey = randomUUID()
      const approved = await requireNoError(await leader.client.rpc('shift_swap_operation_v1', {
        p_action: 'approve', p_request_id: firstRow.id,
        p_payload: { expected_version: accepted.version, notes: 'Synthetic scoped Leader approval' }, p_idempotency_key: approvalKey,
      }).single(), 'SWAP_LEADER_APPROVAL_FAILED')
      if (approved.status !== 'completed' || approved.approved_by !== leader.id
        || approved.source_registration_id !== source.id) stop('SWAP_LEADER_APPROVAL_STATE_MISMATCH')
      const readback = await service.from('swap_requests').select('id,requester_id,source_registration_id,status,approved_by,version')
        .eq('id', firstRow.id).maybeSingle()
      const stored = await requireNoError(readback, 'SWAP_PERSISTED_READBACK_FAILED')
      if (!stored || stored.id !== firstRow.id || stored.requester_id !== member.id || stored.source_registration_id !== source.id
        || stored.status !== 'completed' || stored.approved_by !== leader.id) stop('SWAP_PERSISTED_READBACK_MISMATCH')
      const registrationRead = await service.from('shift_registrations')
        .select('id,user_id,operational_role,status,staffing_segment_id')
        .eq('shift_id', source.shift_id).in('user_id', [member.id, memberUnassigned.id])
      const registrationRows = await requireNoError(registrationRead, 'SWAP_REGISTRATION_READBACK_FAILED')
      const retiredSource = registrationRows.find(row => row.id === source.id)
      const acceptedReplacement = registrationRows.find(row => row.user_id === memberUnassigned.id
        && row.operational_role === source.operational_role && row.staffing_segment_id === source.staffing_segment_id
        && row.status === 'approved')
      if (retiredSource?.status !== 'cancelled' || !acceptedReplacement) stop('SWAP_EXACT_SEGMENT_PASS_READBACK_MISMATCH')
      const passPostgresReadback = readDatabase(databaseContainer,
        `SELECT count(*) FROM public.swap_requests q WHERE q.id=${sqlLiteral(firstRow.id)} AND q.status='completed' AND q.approved_by=${sqlLiteral(leader.id)} AND EXISTS (SELECT 1 FROM public.shift_registrations r WHERE r.id=${sqlLiteral(source.id)} AND r.status='cancelled' AND r.staffing_segment_id=${sqlLiteral(source.staffing_segment_id)}) AND EXISTS (SELECT 1 FROM public.shift_registrations r WHERE r.id=${sqlLiteral(acceptedReplacement.id)} AND r.user_id=${sqlLiteral(memberUnassigned.id)} AND r.status='approved' AND r.staffing_segment_id=${sqlLiteral(source.staffing_segment_id)})`)
      if (passPostgresReadback !== '1') stop('SWAP_EXACT_SEGMENT_PASS_POSTGRES_READBACK_MISMATCH')
      recordPassSwapSubcase('pass-swap-leader-approval-exact-segment-pass', 'Scoped Leader',
        'COMPLETED_EXACT_SEGMENT_REPLACEMENT', false, true)
      const swapShiftSource = swapAssignments.find(row => row.user_id === member.id)
      const swapShiftCounterpart = swapAssignments.find(row => row.user_id === memberSupport.id)
      const exchangeConflict = await member.client.rpc('check_shift_swap_conflict', {
        p_source_registration_id: swapShiftSource.id, p_mode: 'exchange', p_replacement_staff_id: null,
        p_target_shift_id: swapShiftId, p_counterpart_registration_id: swapShiftCounterpart.id,
      })
      if (exchangeConflict.error || exchangeConflict.data !== 'VERIFIED_CLEAR') stop('SWAP_EXCHANGE_PREFLIGHT_FAILED')
      const exchangePayload = { source_registration_id: swapShiftSource.id, mode: 'exchange',
        reason: 'RC19 reciprocal segment exchange', target_shift_id: swapShiftId,
        replacement_staff_id: null, counterpart_registration_id: swapShiftCounterpart.id,
        notes: 'Exact segment identities must exchange' }
      const exchange = await requireNoError(await member.client.rpc('shift_swap_operation_v1', {
        p_action: 'create', p_request_id: null, p_payload: exchangePayload, p_idempotency_key: randomUUID(),
      }).single(), 'SWAP_EXCHANGE_SUBMIT_FAILED')
      const exchangeAccepted = await requireNoError(await memberSupport.client.rpc('shift_swap_operation_v1', {
        p_action: 'accept', p_request_id: exchange.id,
        p_payload: { expected_version: exchange.version, notes: 'Synthetic reciprocal acceptance' },
        p_idempotency_key: randomUUID(),
      }).single(), 'SWAP_EXCHANGE_ACCEPT_FAILED')
      const exchangeApproved = await requireNoError(await leader.client.rpc('shift_swap_operation_v1', {
        p_action: 'approve', p_request_id: exchange.id,
        p_payload: { expected_version: exchangeAccepted.version, notes: 'Synthetic reciprocal Leader approval' },
        p_idempotency_key: randomUUID(),
      }).single(), 'SWAP_EXCHANGE_APPROVAL_FAILED')
      if (exchangeApproved.status !== 'completed') stop('SWAP_EXCHANGE_NOT_COMPLETED')
      const exchangedRegsResult = await service.from('shift_registrations')
        .select('id,user_id,operational_role,status,staffing_segment_id').eq('shift_id', swapShiftId)
      const exchangedRegs = await requireNoError(exchangedRegsResult, 'SWAP_EXCHANGE_REGISTRATION_READBACK_FAILED')
      const segmentOne = segmentByKey.get(`${swapShiftId}:1`)
      const segmentTwo = segmentByKey.get(`${swapShiftId}:2`)
      const memberInTwo = exchangedRegs.find(row => row.user_id === member.id && row.status === 'approved')
      const supportInOne = exchangedRegs.find(row => row.user_id === memberSupport.id && row.status === 'approved')
      if (!exchangedRegs.some(row => row.id === swapShiftSource.id && row.status === 'cancelled')
        || !exchangedRegs.some(row => row.id === swapShiftCounterpart.id && row.status === 'cancelled')
        || memberInTwo?.staffing_segment_id !== segmentTwo || supportInOne?.staffing_segment_id !== segmentOne) {
        stop('SWAP_EXCHANGE_EXACT_SEGMENT_READBACK_MISMATCH')
      }
      const exchangePostgresReadback = readDatabase(databaseContainer,
        `SELECT count(*) FROM public.swap_requests q WHERE q.id=${sqlLiteral(exchange.id)} AND q.status='completed' AND EXISTS (SELECT 1 FROM public.shift_registrations r WHERE r.id=${sqlLiteral(swapShiftSource.id)} AND r.status='cancelled') AND EXISTS (SELECT 1 FROM public.shift_registrations r WHERE r.id=${sqlLiteral(swapShiftCounterpart.id)} AND r.status='cancelled') AND EXISTS (SELECT 1 FROM public.shift_registrations r WHERE r.user_id=${sqlLiteral(member.id)} AND r.status='approved' AND r.staffing_segment_id=${sqlLiteral(segmentTwo)}) AND EXISTS (SELECT 1 FROM public.shift_registrations r WHERE r.user_id=${sqlLiteral(memberSupport.id)} AND r.status='approved' AND r.staffing_segment_id=${sqlLiteral(segmentOne)})`)
      if (exchangePostgresReadback !== '1') stop('SWAP_EXCHANGE_POSTGRES_READBACK_MISMATCH')
      recordPassSwapSubcase('pass-swap-reciprocal-segment-exchange', 'Requester, counterpart and scoped Leader',
        'COMPLETED_RECIPROCAL_SEGMENT_EXCHANGE', false, true)
      const invalidationPayload = { source_registration_id: memberInTwo.id, mode: 'replacement',
        reason: 'RC19 post-acceptance conflict invalidation', target_shift_id: null,
        replacement_staff_id: memberUnassigned.id, counterpart_registration_id: null,
        notes: 'Approval must revalidate the candidate interval' }
      const invalidationRequest = await requireNoError(await member.client.rpc('shift_swap_operation_v1', {
        p_action: 'create', p_request_id: null, p_payload: invalidationPayload, p_idempotency_key: randomUUID(),
      }).single(), 'SWAP_INVALIDATION_REQUEST_CREATE_FAILED')
      const invalidationAccepted = await requireNoError(await memberUnassigned.client.rpc('shift_swap_operation_v1', {
        p_action: 'accept', p_request_id: invalidationRequest.id,
        p_payload: { expected_version: invalidationRequest.version, notes: 'Accept before conflict is introduced' },
        p_idempotency_key: randomUUID(),
      }).single(), 'SWAP_INVALIDATION_CANDIDATE_ACCEPT_FAILED')
      const conflictSegment = segmentByKey.get(`${swapConflictShiftId}:1`)
      const conflictShiftVersionResult = await service.from('shifts').select('version').eq('id', swapConflictShiftId).single()
      const conflictShiftVersion = await requireNoError(conflictShiftVersionResult, 'SWAP_INVALIDATION_SHIFT_VERSION_FAILED')
      const conflictAssignmentResult = await admin.client.rpc('manual_assign_shift_staff_to_segment', {
        p_shift_id: swapConflictShiftId, p_user_id: memberUnassigned.id, p_role: 'host',
        p_notes: 'Introduce synthetic overlap after candidate acceptance',
        p_expected_version: conflictShiftVersion.version, p_staffing_segment_id: conflictSegment,
      }).single()
      const conflictAssignment = await requireNoError(conflictAssignmentResult, 'SWAP_INVALIDATION_CONFLICT_FIXTURE_FAILED')
      if (!conflictAssignment?.id || conflictAssignment.user_id !== memberUnassigned.id
        || conflictAssignment.staffing_segment_id !== conflictSegment) stop('SWAP_INVALIDATION_CONFLICT_FIXTURE_MISMATCH')
      const invalidatedApproval = await leader.client.rpc('shift_swap_operation_v1', {
        p_action: 'approve', p_request_id: invalidationRequest.id,
        p_payload: { expected_version: invalidationAccepted.version, notes: 'Must reject newly conflicting candidate' },
        p_idempotency_key: randomUUID(),
      })
      if (!invalidatedApproval.error || !/SHIFT_CONFLICT|REPLACEMENT_ALREADY_ASSIGNED|CONFLICT/u.test(String(invalidatedApproval.error.message))) {
        stop('SWAP_APPROVAL_DID_NOT_REVALIDATE_CANDIDATE_CONFLICT')
      }
      const invalidationRead = await service.from('swap_requests').select('id,status,version')
        .eq('id', invalidationRequest.id).maybeSingle()
      const invalidationStored = await requireNoError(invalidationRead, 'SWAP_INVALIDATION_REQUEST_READBACK_FAILED')
      const invalidatedSourceRead = await service.from('shift_registrations')
        .select('id,status,staffing_segment_id').eq('id', memberInTwo.id).maybeSingle()
      const invalidatedSource = await requireNoError(invalidatedSourceRead, 'SWAP_INVALIDATION_SOURCE_READBACK_FAILED')
      if (invalidationStored?.status !== 'accepted' || invalidationStored.version !== invalidationAccepted.version
        || invalidatedSource?.status !== 'approved' || invalidatedSource.staffing_segment_id !== segmentTwo) {
        stop('SWAP_INVALIDATION_ROLLBACK_READBACK_MISMATCH')
      }
      const conflictAssignmentRead = await service.from('shift_registrations')
        .select('id,user_id,status,staffing_segment_id').eq('id', conflictAssignment.id).maybeSingle()
      const persistedConflictAssignment = await requireNoError(conflictAssignmentRead, 'SWAP_INVALIDATION_CONFLICT_READBACK_FAILED')
      if (persistedConflictAssignment?.user_id !== memberUnassigned.id
        || persistedConflictAssignment.status !== 'manually_assigned'
        || persistedConflictAssignment.staffing_segment_id !== conflictSegment) {
        stop('SWAP_INVALIDATION_CONFLICT_READBACK_MISMATCH')
      }
      const conflictPostgresReadback = readDatabase(databaseContainer,
        `SELECT count(*) FROM public.swap_requests q WHERE q.id=${sqlLiteral(invalidationRequest.id)} AND q.status='accepted' AND q.version=${Number(invalidationAccepted.version)} AND EXISTS (SELECT 1 FROM public.shift_registrations r WHERE r.id=${sqlLiteral(memberInTwo.id)} AND r.status='approved' AND r.staffing_segment_id=${sqlLiteral(segmentTwo)}) AND EXISTS (SELECT 1 FROM public.shift_registrations r WHERE r.id=${sqlLiteral(conflictAssignment.id)} AND r.user_id=${sqlLiteral(memberUnassigned.id)} AND r.status='manually_assigned' AND r.staffing_segment_id=${sqlLiteral(conflictSegment)})`)
      if (conflictPostgresReadback !== '1') stop('SWAP_INVALIDATION_POSTGRES_READBACK_MISMATCH')
      recordPassSwapSubcase('pass-swap-approval-conflict-invalidation', 'Candidate and scoped Leader',
        'APPROVAL_CONFLICT_DENIED_SOURCE_PRESERVED', false, true)
      const supportSource = assignments.find(row => row.user_id === memberSupport.id)
      const supportRequestPayload = { source_registration_id: supportSource.id, mode: 'replacement',
        reason: 'RC19 candidate rejection fixture', target_shift_id: null,
        // The earlier PASS lifecycle has already assigned memberUnassigned to
        // this same shift. Keep rejection/cancellation on an independently
        // clear synthetic candidate so the fixture does not violate the
        // database's same-shift multi-role invariant before the action runs.
        replacement_staff_id: memberBrowserCandidate.id, counterpart_registration_id: null, notes: 'Reject then cancel fixture' }
      const rejectedRequest = await requireNoError(await memberSupport.client.rpc('shift_swap_operation_v1', {
        p_action: 'create', p_request_id: null, p_payload: supportRequestPayload, p_idempotency_key: randomUUID(),
      }).single(), 'SWAP_REJECTION_REQUEST_CREATE_FAILED')
      const rejected = await requireNoError(await memberBrowserCandidate.client.rpc('shift_swap_operation_v1', {
        p_action: 'respond_reject', p_request_id: rejectedRequest.id,
        p_payload: { expected_version: rejectedRequest.version, notes: 'Synthetic candidate rejection' },
        p_idempotency_key: randomUUID(),
      }).single(), 'SWAP_CANDIDATE_REJECTION_FAILED')
      if (rejected.status !== 'rejected') stop('SWAP_CANDIDATE_REJECTION_STATE_MISMATCH')
      const cancelRequest = await requireNoError(await memberSupport.client.rpc('shift_swap_operation_v1', {
        p_action: 'create', p_request_id: null, p_payload: { ...supportRequestPayload, reason: 'RC19 cancellation fixture' },
        p_idempotency_key: randomUUID(),
      }).single(), 'SWAP_CANCELLATION_REQUEST_CREATE_FAILED')
      const cancelled = await requireNoError(await memberSupport.client.rpc('shift_swap_operation_v1', {
        p_action: 'cancel', p_request_id: cancelRequest.id,
        p_payload: { expected_version: cancelRequest.version, reason: 'Requester cancelled synthetic request' },
        p_idempotency_key: randomUUID(),
      }).single(), 'SWAP_REQUEST_CANCELLATION_FAILED')
      if (cancelled.status !== 'cancelled') stop('SWAP_CANCELLATION_STATE_MISMATCH')
      const lifecycleRows = await service.from('swap_requests').select('id,status')
        .in('id', [firstRow.id, exchange.id, rejectedRequest.id, cancelRequest.id])
      const lifecycle = await requireNoError(lifecycleRows, 'SWAP_LIFECYCLE_DATABASE_READBACK_FAILED')
      if (new Map(lifecycle.map(row => [row.id, row.status])).get(firstRow.id) !== 'completed'
        || new Map(lifecycle.map(row => [row.id, row.status])).get(exchange.id) !== 'completed'
        || new Map(lifecycle.map(row => [row.id, row.status])).get(rejectedRequest.id) !== 'rejected'
        || new Map(lifecycle.map(row => [row.id, row.status])).get(cancelRequest.id) !== 'cancelled') {
        stop('SWAP_LIFECYCLE_DATABASE_READBACK_MISMATCH')
      }
      const lifecyclePostgresReadback = readDatabase(databaseContainer,
        `SELECT (SELECT status FROM public.swap_requests WHERE id=${sqlLiteral(rejectedRequest.id)}) || '|' || (SELECT status FROM public.swap_requests WHERE id=${sqlLiteral(cancelRequest.id)})`)
      if (lifecyclePostgresReadback !== 'rejected|cancelled') stop('SWAP_REJECTION_CANCELLATION_POSTGRES_READBACK_MISMATCH')
      recordPassSwapSubcase('pass-swap-candidate-rejection-and-requester-cancellation',
        'Candidate Member and requester Member', 'REJECTED_AND_CANCELLED_READBACK', false, true)
      const receiptReadback = readDatabase(databaseContainer,
        `SELECT count(*) FROM private.rc19_swap_operation_receipts WHERE (actor_id=${sqlLiteral(member.id)} AND idempotency_key=${sqlLiteral(key)}::uuid AND response->>'id'=${sqlLiteral(firstRow.id)}) OR (actor_id=${sqlLiteral(memberUnassigned.id)} AND idempotency_key=${sqlLiteral(acceptKey)}::uuid AND response->>'id'=${sqlLiteral(firstRow.id)}) OR (actor_id=${sqlLiteral(leader.id)} AND idempotency_key=${sqlLiteral(approvalKey)}::uuid AND response->>'id'=${sqlLiteral(firstRow.id)})`)
      if (receiptReadback !== '3') stop('SWAP_LIFECYCLE_RECEIPT_POSTGRES_READBACK_MISMATCH')
      const payloadBindingReadback = readDatabase(databaseContainer,
        `SELECT (SELECT count(*) FROM private.rc19_swap_operation_receipts WHERE actor_id=${sqlLiteral(member.id)} AND idempotency_key=${sqlLiteral(key)}::uuid AND action='create' AND request_payload->>'reason'=${sqlLiteral(payload.reason)})::text || '|' || (SELECT count(*) FROM private.rc19_swap_operation_receipts WHERE actor_id=${sqlLiteral(memberSupport.id)} AND idempotency_key=${sqlLiteral(key)}::uuid)::text`)
      if (payloadBindingReadback !== '1|0') stop('SWAP_RECEIPT_ACTOR_PAYLOAD_POSTGRES_READBACK_MISMATCH')
      recordPassSwapSubcase('pass-swap-concurrent-create-replay', 'Requester Member', 'ONE_REQUEST_ONE_RECEIPT', false, true)
      recordPassSwapSubcase('pass-swap-payload-action-actor-binding', 'Requester Member and wrong actor',
        'SWAP_IDEMPOTENCY_KEY_REUSED_AND_SWAP_NOT_OWNER', true, true)
      passSwapFixtures.push({ passRequestId: firstRow.id, passSourceRegistrationId: source.id,
        passReplacementRegistrationId: acceptedReplacement.id, passSegmentId: source.staffing_segment_id,
        exchangeRequestId: exchange.id, exchangeSourceRegistrationId: swapShiftSource.id,
        exchangeCounterpartRegistrationId: swapShiftCounterpart.id, exchangeSegmentIds: [segmentOne, segmentTwo],
        rejectedRequestId: rejectedRequest.id, cancelledRequestId: cancelRequest.id,
        invalidationRequestId: invalidationRequest.id, conflictShiftId: swapConflictShiftId,
        conflictAssignmentId: conflictAssignment.id, invalidationState: invalidationStored.status,
        states: { pass: stored.status, exchange: exchangeApproved.status,
          rejection: rejected.status, cancellation: cancelled.status } })
      const revokedMembership = readDatabase(databaseContainer,
        `WITH changed AS (UPDATE private.rc19_business_user_agency_memberships SET status='revoked',effective_until=statement_timestamp(),revoked_at=statement_timestamp(),version=version+1 WHERE business_user_id=${sqlLiteral(member.id)} AND source_version=${sqlLiteral(marker)} AND status='active' RETURNING 1) SELECT count(*) FROM changed`)
      if (revokedMembership !== '1') stop('SWAP_REVOKE_FIXTURE_FAILED')
      const revokedReplay = await invoke()
      if (!revokedReplay.error || !/SWAP_RECEIPT_REPLAY_NOT_AUTHORIZED|SWAP_RECEIPT_REPLAY_SCOPE_UNRESOLVED|SWAP_ACTOR_NOT_AUTHORIZED|RC19_AGENCY_MEMBERSHIP_REQUIRED/u.test(String(revokedReplay.error.message))) {
        stop('SWAP_REVOKED_REPLAY_NOT_DENIED')
      }
      if (readDatabase(databaseContainer,
        `SELECT count(*) FROM private.rc19_business_user_agency_memberships WHERE business_user_id=${sqlLiteral(member.id)} AND source_version=${sqlLiteral(marker)} AND status='revoked'`) !== '1') {
        stop('SWAP_REVOKED_MEMBERSHIP_POSTGRES_READBACK_MISMATCH')
      }
      const revokedReceiptReadback = readDatabase(databaseContainer,
        `SELECT count(*) FROM private.rc19_swap_operation_receipts WHERE actor_id=${sqlLiteral(member.id)} AND idempotency_key=${sqlLiteral(key)}::uuid AND action='create'`)
      if (revokedReceiptReadback !== '1') stop('SWAP_REVOKED_REPLAY_RECEIPT_READBACK_MISMATCH')
      recordPassSwapSubcase('pass-swap-revoked-membership-replay', 'Requester after Agency revocation',
        'REPLAY_DENIED_AFTER_MEMBERSHIP_REVOCATION', true, true)
      return { actual: { rpc_code: 'OK' }, database_readback: { status: 'passed', matches_expected: true },
        negative_authorization: { tested: true, passed: true } }
    })
  await executeCase('delta-d03-d08-pass-swap-no-automatic-penalty', 'Scoped Leader and replacement Member',
    'Completed authenticated PASS and reciprocal Swap preserve exact incident/actual/payroll fingerprints; absent photos do not create violations; employee read model keeps original pending skip and confirmed late separate from replacement staff.', async () => {
      const lifecycle = caseResults.find(item => item.case_id === 'pass-swap-same-key-concurrency-and-replay')
      if (lifecycle?.status !== 'PASS' || !neutralityBefore || passSwapFixtures.length !== 1) {
        stop('D03_D08_NEUTRALITY_PREREQUISITE_FAILED')
      }
      const receipt = passSwapFixtures[0]
      const completedRequests = readDatabase(databaseContainer,
        `SELECT count(*) FROM public.swap_requests WHERE id IN (${sqlLiteral(receipt.passRequestId)},${sqlLiteral(receipt.exchangeRequestId)}) AND status='completed'`)
      if (completedRequests !== '2') stop('D03_APPROVED_PASS_SWAP_READBACK_FAILED')
      const after = readNeutralitySnapshot()
      if (!isDeepStrictEqual(neutralityBefore, after)) {
        stop('D03_D08_INCIDENT_ACTUAL_PAYROLL_MUTATED', { before: neutralityBefore, after })
      }
      const [leaderResponse, ownResponse, otherResponse] = await Promise.all([
        leader.client.rpc('rc19_workforce_incident_monthly_v2', workforceArgs(agencyIds.inScope, brandIds[0], null, 100, 0)),
        memberUnassigned.client.rpc('rc19_workforce_incident_monthly_v2', workforceArgs(agencyIds.inScope, brandIds[0], memberUnassigned.id, 100, 0)),
        memberUnassigned.client.rpc('rc19_workforce_incident_monthly_v2', workforceArgs(agencyIds.inScope, brandIds[0], member.id, 100, 0)),
      ])
      const monthly = await requireNoError(leaderResponse, 'D08_LEADER_SUMMARY_FAILED')
      const replacementOwn = await requireNoError(ownResponse, 'D08_REPLACEMENT_SELF_HISTORY_FAILED')
      if (!otherResponse.error || !String(otherResponse.error.message).includes('WORKFORCE_SELF_SCOPE_REQUIRED')) {
        stop('D08_REPLACEMENT_CROSS_STAFF_HISTORY_NOT_DENIED')
      }
      const host = monthly.staff?.find(row => row.staff_id === member.id)
      const support = monthly.staff?.find(row => row.staff_id === memberSupport.id)
      const pending = host?.items?.filter(item => item.incidentId === incidentFixtures.pendingId) ?? []
      const late = support?.items?.filter(item => item.incidentId === incidentFixtures.confirmedId) ?? []
      if (monthly.totalIncidents !== 2 || monthly.totalDistinctShifts !== 1 || monthly.totalDistinctStaff !== 2
        || monthly.summary?.pendingCount !== 1 || monthly.summary?.confirmedSkipCount !== 0
        || monthly.summary?.confirmedAbsentCount !== 0 || monthly.summary?.confirmedLateCount !== 1
        || monthly.summary?.verifiedLateMinutesTotal !== 7
        || host?.confirmed_count !== 0 || host?.incident_count !== 1
        || pending.length !== 1 || pending[0].reviewState !== 'pending' || pending[0].verifiedLateMinutes !== null
        || support?.incident_count !== 1 || late.length !== 1 || late[0].reviewState !== 'confirmed'
        || late[0].role !== 'support' || late[0].verifiedLateMinutes !== 7
        || monthly.staff?.some(row => row.staff_id === memberUnassigned.id)
        || replacementOwn.totalIncidents !== 0 || replacementOwn.staff?.length !== 0) {
        stop('D08_EMPLOYEE_HISTORY_CLASSIFICATION_MISMATCH')
      }
      return { actual: { rpc_code: 'D03_D08_NEUTRALITY_OK', diagnostics: {
        completed_requests: Number(completedRequests), before: neutralityBefore, after,
        original_pending_count: pending.length, original_confirmed_late_count: late.length,
        replacement_history_count: replacementOwn.totalIncidents,
        verified_late_minutes: monthly.summary.verifiedLateMinutesTotal,
        scope: 'PASS/Swap neutrality and read-model attribution; no nonempty locked payroll, standalone incident review or verified arrival workflow claim',
      } }, database_readback: { status: 'passed', matches_expected: true },
        negative_authorization: { tested: true, passed: true } }
    })
  caseResults.push({ case_id: 'pass-swap-expiry', actor: 'Synthetic requester/candidate/Leader',
    expected: 'PASS expires at exact source segment start; Exchange at the earlier segment start; unapproved expiry leaves roster unchanged (Owner #93 comment 7337940275).',
    actual: { rpc_code: 'EXPIRY_RUNTIME_ACCEPTANCE_PENDING' },
    database_readback: { status: 'not_run', matches_expected: false },
    negative_authorization: { tested: false, passed: false },
    evidence_scope: 'Owner policy approved; canonical forward expiry implementation requires actual authenticated PG17 lifecycle, concurrency, receipt and scheduler acceptance.',
    started_at: new Date().toISOString(), completed_at: new Date().toISOString(), status: 'NOT RUN' })
  await executeCase('delta-d04-standalone-incident-workflow', 'Authenticated Admin and scoped actors',
    'Actual record/review/correction without replacement for all operational roles, overnight business date, unknown late minutes, immutable notes, idempotency and no roster/payroll changes.', async () => {
      const clock = JSON.parse(readDatabase(databaseContainer, `SELECT json_build_object('date',((statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-1)::text,'now',statement_timestamp())::text`))
      const shiftId = await createShift(admin.client,service,brandIds[0],platformId,
        `RC19 acceptance ${suffix} standalone D04`,clock.date,
        [{...segment(1,'22:00','02:00','host'),required_support_count:1,required_technical_count:1}],null,null,
        {startTime:'22:00',endTime:'02:00',requiredHostCount:1,requiredSupportCount:1,requiredTechnicalCount:1,manualFixture})
      const bound = readDatabase(databaseContainer,`WITH bound AS (UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)}
        WHERE id=${sqlLiteral(shiftId)} AND status='scheduled' AND status_mode='manual' RETURNING id) SELECT count(*) FROM bound`)
      if(bound!=='1') stop('D04_STANDALONE_AGENCY_BIND_FAILED')
      const segments = await requireNoError(await service.from('shift_staffing_segments').select('id,start_at,end_at').eq('shift_id',shiftId),'D04_STANDALONE_SEGMENTS_FAILED')
      if(segments.length!==1) stop('D04_STANDALONE_SEGMENT_CARDINALITY')
      const seg=segments[0]
      const observed=new Date(Date.parse(seg.start_at)+5*60_000).toISOString()
      if(Date.parse(observed)>Date.parse(clock.now)) stop('D04_STANDALONE_OBSERVED_FUTURE')
      // Keep the revoked PASS/Swap actor revoked and avoid sharing D02's real-clock Host.
      // D04's overnight assignment must not affect the Browser attendance fixture.
      const activeRoles=readDatabase(databaseContainer,`SELECT count(DISTINCT business_user_id) FROM private.rc19_business_user_agency_memberships
        WHERE business_user_id IN (${[d04Host.id,memberSupport.id,leader.id].map(sqlLiteral).join(',')})
          AND agency_id=${sqlLiteral(agencyIds.inScope)}::uuid AND status='active' AND revoked_at IS NULL
          AND effective_from<=${sqlLiteral(observed)}::timestamptz AND (effective_until IS NULL OR effective_until>statement_timestamp())`)
      if(activeRoles!=='3')stop('D04_STANDALONE_ACTIVE_MEMBERSHIPS_MISSING')
      const assignments=[]
      for(const [actor,role,type] of [[d04Host,'host','late'],[memberSupport,'support','absent'],[leader,'technical','late']]){
        const version=await requireNoError(await service.from('shifts').select('version').eq('id',shiftId).single(),'D04_STANDALONE_SHIFT_VERSION')
        const registration=await requireNoError(await admin.client.rpc('manual_assign_shift_staff_to_segment',{
          p_shift_id:shiftId,p_staffing_segment_id:seg.id,p_user_id:actor.id,p_role:role,p_expected_version:version.version,p_notes:'Synthetic standalone incident fixture'
        }).single(),'D04_STANDALONE_ASSIGN_FAILED')
        if(registration.user_id!==actor.id||registration.staffing_segment_id!==seg.id||registration.operational_role!==role) stop('D04_STANDALONE_ASSIGN_MISMATCH')
        assignments.push({actor,role,type,registration})
      }
      const snapshot=()=>readDatabase(databaseContainer,`SELECT jsonb_build_object(
        'shift',(SELECT to_jsonb(s) FROM public.shifts s WHERE id=${sqlLiteral(shiftId)}),
        'registrations',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY id),'[]') FROM public.shift_registrations r WHERE shift_id=${sqlLiteral(shiftId)}),
        'actual',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY id),'[]') FROM public.workforce_actual_segments a WHERE shift_id=${sqlLiteral(shiftId)}),
        'payroll',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]') FROM public.workforce_payroll_lines p JOIN public.workforce_actual_segments a ON a.id=p.segment_id WHERE a.shift_id=${sqlLiteral(shiftId)}),
        'photos',(SELECT count(*) FROM public.self_attendance_photo_evidence WHERE shift_id=${sqlLiteral(shiftId)}))::text`)
      const before=snapshot()
      const call=(actor,args)=>actor.client.rpc('mutate_staff_incident_v1',args)
      const deny=(result,code,reason)=>{if(result.error?.code!==code || !String(result.error.message).includes(reason)) stop(databaseFailureCode('D04_STANDALONE_DENIAL_MISMATCH',result.error))}
      const rows=[]
      for(const item of assignments){
        const args={p_action:'record',p_shift_id:shiftId,p_registration_id:item.registration.id,p_incident_id:null,p_expected_version:null,
          p_incident_type:item.type,p_reason:'Synthetic manager observation, not an automatic photo inference',p_effective_at:observed,p_idempotency_key:randomUUID()}
        deny(await call(member,args),'42501','INCIDENT_MANAGER_REQUIRED')
        const foreign=await call(leaderOtherBrand,args)
        if(foreign.error?.code!=='42501'||!/INCIDENT_SHIFT_SCOPE_DENIED|INCIDENT_MANAGER_REQUIRED/u.test(String(foreign.error.message)))stop(databaseFailureCode('D04_STANDALONE_FOREIGN_BRAND_DENIAL_FAILED',foreign.error))
        const recorded=await requireNoError(await call(admin,args),'D04_STANDALONE_RECORD_FAILED')
        const event=recorded.incident
        if(!event?.id||!recorded.note_id||event.original_registration_id!==item.registration.id||event.original_staff_id!==item.actor.id
          ||event.staffing_segment_id!==seg.id||event.operational_role!==item.role||event.business_date!==clock.date
          ||event.review_state!=='pending'||event.verified_late_minutes!==null||event.version!==1) stop('D04_STANDALONE_RECORD_MISMATCH')
        const replay=await requireNoError(await call(admin,args),'D04_STANDALONE_REPLAY_FAILED')
        if(replay.replayed!==true||replay.incident.id!==event.id||replay.note_id!==recorded.note_id) stop('D04_STANDALONE_REPLAY_MISMATCH')
        deny(await call(admin,{...args,p_reason:'Changed payload'}),'23505','IDEMPOTENCY_KEY_REUSED')
        deny(await call(admin,{...args,p_idempotency_key:randomUUID(),p_incident_type:item.type==='absent'?'skip':item.type}),'23505','INCIDENT_ALREADY_RECORDED')
        const review={...args,p_action:'confirm',p_incident_id:event.id,p_expected_version:1,p_incident_type:null,p_effective_at:null,
          p_reason:'Synthetic authorized review; verified arrival minutes unavailable',p_idempotency_key:randomUUID()}
        const confirmed=await requireNoError(await call(admin,review),'D04_STANDALONE_CONFIRM_FAILED')
        if(confirmed.incident.review_state!=='confirmed'||confirmed.incident.version!==2||confirmed.incident.verified_late_minutes!==null) stop('D04_STANDALONE_CONFIRM_MISMATCH')
        deny(await call(admin,{...review,p_idempotency_key:randomUUID()}),'40001','INCIDENT_VERSION_CONFLICT')
        let expectedVersion=2,expectedState='confirmed',expectedType=item.type
        if(item.role==='host'){
          const corrected=await requireNoError(await call(admin,{...review,p_action:'correct',p_expected_version:2,p_incident_type:'late',
            p_reason:'Synthetic correction requires another review',p_idempotency_key:randomUUID()}),'D04_STANDALONE_CORRECT_FAILED')
          if(corrected.incident.review_state!=='corrected'||corrected.incident.version!==3) stop('D04_STANDALONE_CORRECT_MISMATCH')
          const rejected=await requireNoError(await call(admin,{...review,p_action:'reject',p_expected_version:3,p_idempotency_key:randomUUID()}),'D04_STANDALONE_REJECT_FAILED')
          if(rejected.incident.review_state!=='rejected'||rejected.incident.version!==4) stop('D04_STANDALONE_REJECT_MISMATCH')
          expectedVersion=4;expectedState='rejected'
        }
        rows.push({id:event.id,noteId:recorded.note_id,role:item.role,staffId:item.actor.id,assignmentId:item.registration.id,expectedVersion,expectedState,expectedType})
      }
      const after=snapshot()
      if(before!==after) stop('D04_STANDALONE_ROSTER_ACTUAL_PAYROLL_CHANGED')
      const listed=await requireNoError(await admin.client.rpc('list_shift_standalone_incidents_v1',{p_shift_id:shiftId}),'D04_STANDALONE_LIST_FAILED')
      if(listed.length!==3) stop('D04_STANDALONE_LIST_MISMATCH')
      const unauthorized=await member.client.rpc('list_shift_standalone_incidents_v1',{p_shift_id:shiftId})
      deny(unauthorized,'42501','INCIDENT_MANAGER_REQUIRED')
      for(const row of rows){
        const persisted=JSON.parse(readDatabase(databaseContainer,`SELECT jsonb_build_object(
          'version',i.version,'state',i.review_state,'type',i.incident_type,'staff',i.original_staff_id,'assignment',i.original_registration_id,
          'role',i.operational_role,'date',i.business_date,'late',i.verified_late_minutes,'replacement',i.replacement_registration_id,
          'note_count',(SELECT count(*) FROM public.shift_operational_notes n WHERE n.id=${sqlLiteral(row.noteId)} AND n.canonical_incident_id=i.id AND n.shift_id=i.shift_id AND n.note='Staff event recorded for authorized review.'),
          'revision_count',(SELECT count(*) FROM private.rc19_standalone_incident_revisions rev WHERE rev.incident_id=i.id),
          'first_state',(SELECT snapshot->>'review_state' FROM private.rc19_standalone_incident_revisions WHERE incident_id=i.id AND version=1),
          'overnight',(s.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date>i.business_date)::text
          FROM private.rc19_staff_incidents i JOIN public.shifts s ON s.id=i.shift_id WHERE i.id=${sqlLiteral(row.id)}::uuid`))
        if(persisted.version!==row.expectedVersion||persisted.state!==row.expectedState||persisted.type!==row.expectedType
          ||persisted.staff!==row.staffId||persisted.assignment!==row.assignmentId||persisted.role!==row.role||persisted.date!==clock.date
          ||persisted.late!==null||persisted.replacement!==null||persisted.note_count!==1||persisted.revision_count!==row.expectedVersion
          ||persisted.first_state!=='pending'||persisted.overnight!==true) stop('D04_STANDALONE_EXACT_POSTGRES_MISMATCH')
      }
      return {actual:{rpc_code:'D04_STANDALONE_OK',diagnostics:{roles:rows.map(row=>row.role),exact_rows:rows.length,
        confirmed:rows.filter(row=>row.expectedState==='confirmed').length,rejected:rows.filter(row=>row.expectedState==='rejected').length,
        unknown_late_minutes:true,roster_actual_payroll_unchanged:before===after,overnight_business_date:clock.date}},
        database_readback:{status:'passed',matches_expected:true},negative_authorization:{tested:true,passed:true}}
    })
  if (targetD08) await executeCase('delta-d08-verified-arrival','Authenticated Admin/Leader/Member',
    'Explicitly selected Zalo and immutable exact-assignment OPS timestamp, role-specific segment deadline, independent manager review, version/retry/privacy and unchanged compensation.',async()=>{
      const {seedTemporalAttendanceFixture}=await import('../tests/rc19-w4-temporal-agency-fixture.mjs')
      const date=readDatabase(databaseContainer,"SELECT ((clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-1)::text")
      const canonicalReceipt=readDatabase(databaseContainer,"SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version='20261206131000'")
      if(!['0','1'].includes(canonicalReceipt))stop('D08_CANONICAL_RECEIPT_COUNT_INVALID')
      const proposalOnly=canonicalReceipt==='0'
      const results=[]
      let firstEventId=null
      const leaderGlobal=await requireNoError(await leader.client.rpc('rbac01_effective_permission',{p_permission:'workforce.read'}),'D08_LEADER_GLOBAL_PERMISSION_READ_FAILED')
      const leaderAssign=await requireNoError(await leader.client.rpc('rbac01_effective_permission',{p_permission:'shifts.assign_staff'}),'D08_LEADER_ASSIGN_PERMISSION_READ_FAILED')
      if(leaderGlobal!==false||leaderAssign!==true)stop('D08_LEADER_SCOPE_BASELINE_INVALID')
      for(const [index,actor,role,source,offset] of [[0,d04Host,'host','zalo_evidence',15],[1,memberSupport,'support','ops_check_in',30],[2,leader,'technical','zalo_evidence',30]]){
        const parentStart=String(index*2+2).padStart(2,'0')+':00',parentEnd=String(index*2+4).padStart(2,'0')+':00'
        const start=String(index*2+3).padStart(2,'0')+':00',end=String(index*2+3).padStart(2,'0')+':30'
        const counts={required_host_count:role==='host'?1:0,required_support_count:role==='support'?1:0,required_technical_count:role==='technical'?1:0}
        const shiftId=await createShift(admin.client,service,brandIds[0],platformId,'RC19 acceptance '+suffix+' D08 '+role,date,
          [{...segment(1,start,end,role),...counts}],null,null,
          {startTime:parentStart,endTime:parentEnd,requiredHostCount:counts.required_host_count,requiredSupportCount:counts.required_support_count,requiredTechnicalCount:counts.required_technical_count,manualFixture})
        if(readDatabase(databaseContainer,`WITH x AS (UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)} WHERE id=${sqlLiteral(shiftId)} AND status='scheduled' AND status_mode='manual' RETURNING id) SELECT count(*) FROM x`)!=='1')stop('D08_ARRIVAL_AGENCY_BIND_FAILED')
        const [seg]=await requireNoError(await service.from('shift_staffing_segments').select('id,start_at,end_at').eq('shift_id',shiftId),'D08_ARRIVAL_SEGMENT_FAILED')
        const shift=await requireNoError(await service.from('shifts').select('version,start_at').eq('id',shiftId).single(),'D08_ARRIVAL_SHIFT_FAILED')
        if(Date.parse(shift.start_at)>=Date.parse(seg.start_at))stop('D08_ARRIVAL_PARENT_SEGMENT_NOT_DISTINCT')
        const reg=await requireNoError(await admin.client.rpc('manual_assign_shift_staff_to_segment',{
          p_shift_id:shiftId,p_staffing_segment_id:seg.id,p_user_id:actor.id,p_role:role,p_expected_version:shift.version,p_notes:'Disposable D08 exact assignment'}).single(),'D08_ARRIVAL_ASSIGN_FAILED')
        const deadline=new Date(Date.parse(seg.start_at)-offset*60000).toISOString()
        const chosen=new Date(Date.parse(deadline)+6*60000+1000).toISOString()
        // Synthetic input timestamps only; do not claim real provider or human arrival.
        // Both sources intentionally differ, demonstrating explicit selection, not min/max.
        const appArrival=new Date(Date.parse(deadline)+11*60000).toISOString()
        const seeded=await seedTemporalAttendanceFixture({service,databaseContainer,marker,shiftId,staffId:actor.id,assignmentId:reg.id,start:appArrival,end:new Date(Date.parse(seg.end_at)).toISOString(),role})
        const eventId=readDatabase(databaseContainer,`SELECT id FROM public.self_attendance_events WHERE request_id=${sqlLiteral(seeded.events[0].request_id)}::uuid AND assignment_id=${sqlLiteral(reg.id)}`)
        const mutation={p_action:'record',p_shift_id:shiftId,p_registration_id:reg.id,p_incident_id:null,p_expected_version:null,
          p_incident_type:'late',p_reason:'Synthetic observed late, arrival still unknown',p_effective_at:seg.start_at,p_idempotency_key:randomUUID()}
        const created=await requireNoError(await admin.client.rpc('mutate_staff_incident_v1',mutation),'D08_ARRIVAL_RECORD_FAILED')
        const confirmed=await requireNoError(await admin.client.rpc('mutate_staff_incident_v1',{...mutation,p_action:'confirm',p_incident_id:created.incident.id,p_expected_version:1,p_incident_type:null,p_effective_at:null,p_reason:'Synthetic confirmed late, minutes unknown',p_idempotency_key:randomUUID()}),'D08_ARRIVAL_CONFIRM_FAILED')
        if(confirmed.incident.verified_late_minutes!==null||confirmed.incident.version!==2)stop('D08_ARRIVAL_UNKNOWN_NOT_PRESERVED')
        const snapshot=()=>readDatabase(databaseContainer,`SELECT jsonb_build_object(
          'shift',(SELECT to_jsonb(s) FROM public.shifts s WHERE id=${sqlLiteral(shiftId)}),
          'roster',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY id),'[]') FROM public.shift_registrations r WHERE shift_id=${sqlLiteral(shiftId)}),
          'actual',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY id),'[]') FROM public.workforce_actual_segments a WHERE shift_id=${sqlLiteral(shiftId)}),
          'payroll',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]') FROM public.workforce_payroll_lines p JOIN public.workforce_actual_segments a ON a.id=p.segment_id WHERE a.shift_id=${sqlLiteral(shiftId)}),
          'events',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY id),'[]') FROM public.self_attendance_events e WHERE shift_id=${sqlLiteral(shiftId)}),
          'photos',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY id),'[]') FROM public.self_attendance_photo_evidence e WHERE shift_id=${sqlLiteral(shiftId)}))::text`)
        const pre=snapshot()
        const manager=index===0?leader:admin
        const sourceArgs={p_shift_id:shiftId,p_incident_id:created.incident.id}
        const candidates=await requireNoError(await manager.client.rpc('get_staff_incident_arrival_sources_v1',sourceArgs),'D08_ARRIVAL_READ_SOURCES_FAILED')
        if(index===0){
          const scopedList=await requireNoError(await leader.client.rpc('list_shift_standalone_incidents_v1',{p_shift_id:shiftId}),'D08_LEADER_EXISTING_INCIDENT_LIST_FAILED')
          if(!scopedList.some(x=>x.incident.id===created.incident.id))stop('D08_LEADER_EXISTING_INCIDENT_SCOPE_MISMATCH')
        }
        for(const denied of [actor,leaderOtherBrand,leaderRevoked]){
          const res=await denied.client.rpc('get_staff_incident_arrival_sources_v1',sourceArgs)
          if(res.error?.code!=='42501')stop('D08_ARRIVAL_READ_DENIAL_MISMATCH')
        }
        if(candidates.version!==2||candidates.ops_check_in?.event_id!==eventId||Date.parse(candidates.ops_check_in.recorded_at)!==Date.parse(appArrival)||candidates.verification!==null)stop('D08_ARRIVAL_CANDIDATES_MISMATCH')
        const body={...sourceArgs,p_expected_version:2,p_source:source,p_ops_event_id:source==='ops_check_in'?eventId:null,
          p_zalo_arrival_at:source==='zalo_evidence'?chosen:null,p_evidence_ref:source==='zalo_evidence'?'synthetic-zalo-message-'+index:null,
          p_reason:'Synthetic manager explicitly attests chosen source',p_idempotency_key:randomUUID()}
        const call=(who,input)=>who.client.rpc('verify_staff_incident_lateness_v1',input)
        const deny=async(who,input,code)=>{const res=await call(who,input);if(res.error?.code!==code)stop('D08_ARRIVAL_DENIAL_MISMATCH_'+code)}
        await deny(actor,body,'42501')
        await deny(leaderOtherBrand,body,'42501')
        await deny(leaderRevoked,body,'42501')
        await deny(manager,{...body,p_source:'zalo_evidence',p_ops_event_id:null,p_zalo_arrival_at:deadline,p_evidence_ref:'synthetic-on-time',p_idempotency_key:randomUUID()},'22023')
        await deny(manager,{...body,p_source:'zalo_evidence',p_ops_event_id:null,p_zalo_arrival_at:new Date(Date.now()+86400000).toISOString(),p_evidence_ref:'synthetic-future',p_idempotency_key:randomUUID()},'22023')
        if(firstEventId)await deny(manager,{...body,p_source:'ops_check_in',p_ops_event_id:firstEventId,p_zalo_arrival_at:null,p_evidence_ref:null,p_idempotency_key:randomUUID()},'42501')
        firstEventId??=eventId
        const verified=await requireNoError(await call(manager,body),'D08_ARRIVAL_VERIFY_FAILED')
        const expected=source==='ops_check_in'?11:7, chosenAt=source==='ops_check_in'?appArrival:chosen
        const proof=verified.verification
        if(verified.version!==3||verified.incident_id!==created.incident.id||proof.source!==source||proof.offset_minutes!==offset||proof.verified_late_minutes!==expected||Date.parse(proof.deadline_at)!==Date.parse(deadline)||Date.parse(proof.arrival_at)!==Date.parse(chosenAt)||proof.reviewer_id!==manager.id)stop('D08_ARRIVAL_RECEIPT_MISMATCH')
        const repeat=await requireNoError(await call(manager,body),'D08_ARRIVAL_REPLAY_FAILED')
        if(repeat.replayed!==true||repeat.version!==3||!isDeepStrictEqual(repeat.verification,proof))stop('D08_ARRIVAL_REPLAY_MISMATCH')
        await deny(manager,{...body,p_reason:'Changed verified evidence'},'23505')
        await deny(manager,{...body,p_idempotency_key:randomUUID()},'40001')
        const pg=JSON.parse(readDatabase(databaseContainer,`SELECT jsonb_build_object('minutes',i.verified_late_minutes,'version',i.version,'state',i.review_state,
          'revision_count',(SELECT count(*) FROM private.rc19_standalone_incident_revisions x WHERE x.incident_id=i.id),
          'verification',(SELECT snapshot->'arrival_verification' FROM private.rc19_standalone_incident_revisions WHERE incident_id=i.id AND version=i.version),
          'receipt_count',(SELECT count(*) FROM private.rc19_standalone_incident_requests WHERE actor_id=${sqlLiteral(manager.id)} AND idempotency_key=${sqlLiteral(body.p_idempotency_key)}::uuid))::text
          FROM private.rc19_staff_incidents i WHERE i.id=${sqlLiteral(created.incident.id)}::uuid`))
        if(pg.minutes!==expected||pg.version!==3||pg.state!=='confirmed'||pg.revision_count!==3||pg.receipt_count!==1||!isDeepStrictEqual(pg.verification,proof)||snapshot()!==pre)stop('D08_ARRIVAL_POSTGRES_MISMATCH')
        const summary=await requireNoError(await manager.client.rpc('rc19_workforce_incident_monthly_v2',{...workforceArgs(agencyIds.inScope,brandIds[0],actor.id,100,0),p_month:date.slice(0,7)+'-01'}),'D08_ARRIVAL_MONTHLY_READ_FAILED')
        const item=summary.staff?.find(row=>row.staff_id===actor.id)?.items?.filter(x=>x.incidentId===created.incident.id)
        if(item?.length!==1||item[0].verifiedLateMinutes!==expected||item[0].role!==role||item[0].reviewState!=='confirmed')stop('D08_ARRIVAL_SUMMARY_MISMATCH')
        // D09: read the newly persisted verification through each actual actor,
        // then inspect the separate public projections and private catalog ACL.
        const managerRead=await requireNoError(await manager.client.rpc('get_staff_incident_arrival_sources_v1',sourceArgs),'D09_ARRIVAL_MANAGER_READ_FAILED')
        if(managerRead.incident_id!==created.incident.id||managerRead.version!==3||!isDeepStrictEqual(managerRead.verification,pg.verification))stop('D09_MANAGER_POST_VERIFY_READBACK_MISMATCH')
        const privateKeys=new Set(['arrival_verification','verification','ops_event_id','evidence_ref','evidence_reference_id','reviewer_id','reviewed_at','arrival_at','deadline_at','offset_minutes','segment_start_at','policy_version','payload','snapshot'])
        const privateValues=[body.p_reason,body.p_evidence_ref,eventId].filter(Boolean)
        const privateLeak=value=>{
          if(Array.isArray(value))return value.some(privateLeak)
          if(value&&typeof value==='object')return Object.entries(value).some(([k,v])=>privateKeys.has(k)||privateLeak(v))
          return typeof value==='string'&&privateValues.some(secret=>value.includes(secret))
        }
        const historyArgs={p_staff_id:actor.id,p_limit:100,p_before_date:null,p_before_id:null}
        const privacyChecks=[]
        for(const viewer of [admin,leader,actor]){
          const history=await requireNoError(await viewer.client.rpc('rc19_staff_incident_history_v1',historyArgs),'D09_HISTORY_READ_FAILED')
          const found=history.items?.filter(x=>x.id===created.incident.id)
          if(found?.length!==1||found[0].verified_late_minutes!==pg.minutes||found[0].original_staff_id!==actor.id||privateLeak(history))stop('D09_HISTORY_PRIVATE_PROJECTION_MISMATCH')
          privacyChecks.push('authorized_history_redacted')
        }
        if(privateLeak(summary))stop('D09_MONTHLY_PRIVATE_PROJECTION_MISMATCH')
        const managerList=await requireNoError(await manager.client.rpc('list_shift_standalone_incidents_v1',{p_shift_id:shiftId}),'D09_MANAGER_LIST_FAILED')
        if(!managerList.some(x=>x.incident.id===created.incident.id&&x.incident.verified_late_minutes===pg.minutes)||privateLeak(managerList))stop('D09_MANAGER_LIST_PRIVATE_PROJECTION_MISMATCH')
        for(const viewer of [actor,memberUnassigned,leaderOtherBrand,leaderRevoked]){
          const denied=await viewer.client.rpc('get_staff_incident_arrival_sources_v1',sourceArgs)
          if(denied.error?.code!=='42501'||denied.data!=null)stop('D09_POST_VERIFY_SOURCE_SCOPE_DENIAL_MISMATCH')
          privacyChecks.push('source_scope_denied')
        }
        const anonSource=await anonymous.rpc('get_staff_incident_arrival_sources_v1',sourceArgs)
        if(!anonSource.error||anonSource.data!=null)stop('D09_ANONYMOUS_SOURCE_EXPOSED')
        privacyChecks.push('anonymous_source_denied')
        const wrongMember=await memberUnassigned.client.rpc('rc19_staff_incident_history_v1',historyArgs)
        if(wrongMember.error?.code!=='42501'||wrongMember.data!=null)stop('D09_CROSS_MEMBER_HISTORY_EXPOSED')
        privacyChecks.push('cross_member_history_denied')
        for(const viewer of [leaderOtherBrand,leaderRevoked]){
          const history=await requireNoError(await viewer.client.rpc('rc19_staff_incident_history_v1',historyArgs),'D09_FOREIGN_HISTORY_READ_FAILED')
          if(history.items?.some(x=>x.id===created.incident.id)||privateLeak(history))stop('D09_FOREIGN_HISTORY_EXPOSED')
          privacyChecks.push('foreign_history_redacted')
        }
        const note=JSON.parse(readDatabase(databaseContainer,`SELECT jsonb_build_object('count',count(*),'neutral_count',count(*) FILTER(WHERE n.note='Staff event recorded for authorized review.'))::text FROM public.shift_operational_notes n JOIN private.rc19_standalone_incident_notes link ON link.note_id=n.id WHERE link.incident_id=${sqlLiteral(created.incident.id)}::uuid AND n.shift_id=${sqlLiteral(shiftId)}`))
        if(note.count!==1||note.neutral_count!==1)stop('D09_SHARED_NOTE_PRIVATE_DETAIL_EXPOSED')
        const acl=JSON.parse(readDatabase(databaseContainer,`SELECT jsonb_build_object('tables',count(*),'protected',count(*) FILTER(WHERE c.relrowsecurity AND NOT has_table_privilege('anon',c.oid,'SELECT') AND NOT has_table_privilege('authenticated',c.oid,'SELECT') AND NOT has_table_privilege('service_role',c.oid,'SELECT')))::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='private' AND c.relname IN ('rc19_standalone_incident_notes','rc19_standalone_incident_revisions','rc19_standalone_incident_requests')`))
        if(acl.tables!==3||acl.protected!==3)stop('D09_PRIVATE_AUDIT_ACL_MISMATCH')
        const unchanged=readDatabase(databaseContainer,`SELECT jsonb_build_object('version',i.version,'revision_count',(SELECT count(*) FROM private.rc19_standalone_incident_revisions x WHERE x.incident_id=i.id),'verification',(SELECT snapshot->'arrival_verification' FROM private.rc19_standalone_incident_revisions WHERE incident_id=i.id AND version=i.version))::text FROM private.rc19_staff_incidents i WHERE i.id=${sqlLiteral(created.incident.id)}::uuid`)
        const finalPg=JSON.parse(unchanged)
        if(finalPg.version!==pg.version||finalPg.revision_count!==pg.revision_count||!isDeepStrictEqual(finalPg.verification,pg.verification)||snapshot()!==pre)stop('D09_PRIVACY_PROBES_CHANGED_HISTORY')
        results.push({role,source,expected_minutes:expected,actual_minutes:pg.minutes,offset_minutes:offset,segment_not_parent:true,other_source_not_selected:true,history_unique:true,operational_unchanged:true,replay_unchanged:true,negative_denials:index===0?10:11,privacy_checks:privacyChecks,private_acl_tables:acl.protected,neutral_note_count:note.neutral_count,post_verify_manager_readback:true,public_projections_redacted:true,history_unchanged_after_privacy:true})
      }
      return {actual:{rpc_code:'D08_VERIFIED_ARRIVAL_OK',diagnostics:{roles:results,leader_global_workforce_read:false,leader_assign_staff:true,scoped_leader_existing_list:true,revoked_and_foreign_scope_denied:true,source_fixture:'synthetic marked exact-assignment attendance records; actual authenticated verification RPC',full_D08:false,proposal_only:proposalOnly}},database_readback:{status:'passed',matches_expected:true},negative_authorization:{tested:true,passed:true}}
    })
  if (targetD03) await executeCase('delta-d03-classification-confirmed-nonpunitive', 'Authenticated Admin and scoped Leader/Member',
    'Distinguish confirmed skip/no-show/authorized absence/late, rejected and pending incidents, and missing photo without incident. No attendance or compensation mutation.', async () => {
      const date = readDatabase(databaseContainer, "SELECT ((clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-1)::text")
      const month = date.slice(0,7) + '-01'
      const args = {...workforceArgs(agencyIds.inScope,brandIds[0],d04Host.id,100,0),p_month:month}
      const monthly = async actor => requireNoError(await actor.client.rpc('rc19_workforce_incident_monthly_v2',args),'D03_CLASSIFICATION_MONTHLY_READ_FAILED')
      const before = await monthly(leader)
      const fixtureRows = []
      const cases = [
        ['skip','confirm'],['absent','confirm'],['authorized_absence','confirm'],
        ['late','confirm'],['skip','reject'],['skip',null],[null,null],
      ]
      for (const [index,[type,review]] of cases.entries()) {
        const hour=String(index+3).padStart(2,'0'), start=hour+':00', end=hour+':30'
        const shiftId=await createShift(admin.client,service,brandIds[0],platformId,
          'RC19 acceptance '+suffix+' D03 classification '+index,date,[segment(1,start,end,'host')],null,null,
          {startTime:start,endTime:end,requiredHostCount:1,requiredSupportCount:0,requiredTechnicalCount:0,manualFixture})
        const bound=readDatabase(databaseContainer,`WITH bound AS (UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)}
          WHERE id=${sqlLiteral(shiftId)} AND status='scheduled' AND status_mode='manual' RETURNING id) SELECT count(*) FROM bound`)
        if(bound!=='1')stop('D03_CLASSIFICATION_AGENCY_BIND_FAILED')
        const [seg]=await requireNoError(await service.from('shift_staffing_segments').select('id,start_at,end_at').eq('shift_id',shiftId),'D03_CLASSIFICATION_SEGMENT_FAILED')
        const row=await requireNoError(await service.from('shifts').select('version').eq('id',shiftId).single(),'D03_CLASSIFICATION_SHIFT_VERSION_FAILED')
        const registration=await requireNoError(await admin.client.rpc('manual_assign_shift_staff_to_segment',{
          p_shift_id:shiftId,p_staffing_segment_id:seg.id,p_user_id:d04Host.id,p_role:'host',
          p_expected_version:row.version,p_notes:'Disposable D03 classification assignment'}).single(),'D03_CLASSIFICATION_ASSIGN_FAILED')
        if(registration.user_id!==d04Host.id||registration.staffing_segment_id!==seg.id)stop('D03_CLASSIFICATION_ASSIGN_MISMATCH')
        const snapshot=()=>readDatabase(databaseContainer,`SELECT jsonb_build_object(
          'shift',(SELECT to_jsonb(s) FROM public.shifts s WHERE id=${sqlLiteral(shiftId)}),
          'roster',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY id),'[]') FROM public.shift_registrations r WHERE shift_id=${sqlLiteral(shiftId)}),
          'actual',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY id),'[]') FROM public.workforce_actual_segments a WHERE shift_id=${sqlLiteral(shiftId)}),
          'payroll',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]') FROM public.workforce_payroll_lines p JOIN public.workforce_actual_segments a ON a.id=p.segment_id WHERE a.shift_id=${sqlLiteral(shiftId)}),
          'photos',(SELECT count(*) FROM public.self_attendance_photo_evidence WHERE shift_id=${sqlLiteral(shiftId)}))::text`)
        const pre=snapshot()
        let incidentId=null, expectedState=null
        if(type){
          const payload={p_action:'record',p_shift_id:shiftId,p_registration_id:registration.id,p_incident_id:null,p_expected_version:null,
            p_incident_type:type,p_reason:'Synthetic classification observation, not inferred from missing photo',
            p_effective_at:seg.start_at,p_idempotency_key:randomUUID()}
          const unauthorized=await d04Host.client.rpc('mutate_staff_incident_v1',payload)
          if(unauthorized.error?.code!=='42501')stop('D03_CLASSIFICATION_SELF_CONFIRM_NOT_DENIED')
          const created=await requireNoError(await admin.client.rpc('mutate_staff_incident_v1',payload),'D03_CLASSIFICATION_RECORD_FAILED')
          incidentId=created.incident.id;expectedState='pending'
          if(created.incident.review_state!==expectedState||created.incident.incident_type!==type)stop('D03_CLASSIFICATION_RECORD_MISMATCH')
          if(review){
            const reviewed=await requireNoError(await admin.client.rpc('mutate_staff_incident_v1',{
              ...payload,p_action:review,p_incident_id:incidentId,p_expected_version:1,p_incident_type:null,
              p_effective_at:null,p_reason:'Synthetic explicit manager decision',p_idempotency_key:randomUUID()}),'D03_CLASSIFICATION_REVIEW_FAILED')
            expectedState=review==='confirm'?'confirmed':'rejected'
            if(reviewed.incident.review_state!==expectedState||reviewed.incident.version!==2)stop('D03_CLASSIFICATION_REVIEW_MISMATCH')
          }
        }
        const pg=JSON.parse(readDatabase(databaseContainer,`SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'type',incident_type,'state',review_state,'staff',original_staff_id,'assignment',original_registration_id,'segment',staffing_segment_id,'late',verified_late_minutes) ORDER BY id),'[]')::text FROM private.rc19_staff_incidents WHERE shift_id=${sqlLiteral(shiftId)}`))
        if(type ? pg.length!==1||pg[0].id!==incidentId||pg[0].type!==type||pg[0].state!==expectedState||pg[0].staff!==d04Host.id||pg[0].assignment!==registration.id||pg[0].segment!==seg.id||pg[0].late!==null : pg.length!==0)stop('D03_CLASSIFICATION_POSTGRES_MISMATCH')
        if(pre!==snapshot()||JSON.parse(pre).photos!==0)stop('D03_CLASSIFICATION_OPERATIONAL_STATE_MUTATED')
        fixtureRows.push({shift_id:shiftId,assignment_id:registration.id,incident_id:incidentId,type,state:expectedState,photo_count:0,postgres_unchanged:true})
      }
      const after=await monthly(leader), own=await monthly(d04Host)
      const delta = Object.fromEntries(['pendingCount','confirmedCount','rejectedCount','confirmedSkipCount','confirmedAbsentCount','confirmedAuthorizedAbsenceCount','confirmedLateCount','unknownLateMinutesCount','verifiedLateMinutesTotal','approvedPassCount','approvedSwapCount','confirmedPlannedReassignmentCount'].map(key=>[key,after.summary[key]-before.summary[key]]))
      const expected={pendingCount:1,confirmedCount:4,rejectedCount:1,confirmedSkipCount:1,confirmedAbsentCount:1,confirmedAuthorizedAbsenceCount:1,confirmedLateCount:1,unknownLateMinutesCount:1,verifiedLateMinutesTotal:0,approvedPassCount:0,approvedSwapCount:0,confirmedPlannedReassignmentCount:0}
      if(!isDeepStrictEqual(delta,expected)||after.totalIncidents-before.totalIncidents!==6||after.totalDistinctShifts-before.totalDistinctShifts!==6||!isDeepStrictEqual(after.summary,own.summary))stop('D03_CLASSIFICATION_SUMMARY_MISMATCH')
      const items=after.staff?.find(row=>row.staff_id===d04Host.id)?.items??[]
      if(fixtureRows.filter(row=>row.incident_id).some(row=>items.filter(item=>item.incidentId===row.incident_id&&item.reviewState===row.state).length!==1))stop('D03_CLASSIFICATION_UNIQUE_HISTORY_MISMATCH')
      const denial=await memberUnassigned.client.rpc('rc19_workforce_incident_monthly_v2',args)
      if(denial.error?.code!=='42501')stop('D03_CLASSIFICATION_CROSS_STAFF_NOT_DENIED')
      return {actual:{rpc_code:'D03_CLASSIFICATION_OK',diagnostics:{month,delta,fixtures:fixtureRows,unique_history:true,member_summary_matches:true,no_photo_no_incident:true}},
        database_readback:{status:'passed',matches_expected:true},negative_authorization:{tested:true,passed:true}}
    })
  await executeCase('delta-d05-incident-replacement-concurrent-reconciliation', 'Authenticated Admin, Leader and Member',
    'Reconcile an already confirmed standalone incident with a concurrent emergency replacement; reject conflicting classification, wrong segment, unauthorized actor, stale and reused keys without partial persistence.', async () => {
      const shiftId=await createShift(admin.client,service,brandIds[0],platformId,
        `RC19 acceptance ${suffix} D05 dedup`,d01BusinessDate,[segment(1,'06:00','08:00','host')],null,null,
        {startTime:'06:00',endTime:'08:00',requiredHostCount:1,requiredSupportCount:0,requiredTechnicalCount:0,manualFixture})
      const bound=readDatabase(databaseContainer,`WITH bound AS (UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)}
        WHERE id=${sqlLiteral(shiftId)} AND status='scheduled' AND status_mode='manual' RETURNING id) SELECT count(*) FROM bound`)
      if(bound!=='1') stop('D05_DEDUP_AGENCY_BIND_FAILED')
      const segments=await requireNoError(await service.from('shift_staffing_segments').select('id,start_at,end_at').eq('shift_id',shiftId),'D05_DEDUP_SEGMENTS_FAILED')
      if(segments.length!==1) stop('D05_DEDUP_SEGMENT_CARDINALITY')
      const seg=segments[0]
      const version=async()=>await requireNoError(await service.from('shifts').select('version').eq('id',shiftId).single(),'D05_DEDUP_SHIFT_VERSION')
      const assignment=await requireNoError(await admin.client.rpc('manual_assign_shift_staff_to_segment',{
        p_shift_id:shiftId,p_staffing_segment_id:seg.id,p_user_id:realtimeMember.id,p_role:'host',
        p_expected_version:(await version()).version,p_notes:'Synthetic D05 original assignment'}).single(),'D05_DEDUP_ASSIGN_FAILED')
      if(assignment.user_id!==realtimeMember.id||assignment.staffing_segment_id!==seg.id) stop('D05_DEDUP_ASSIGN_MISMATCH')
      const recordArgs={p_action:'record',p_shift_id:shiftId,p_registration_id:assignment.id,p_incident_id:null,p_expected_version:null,
        p_incident_type:'skip',p_reason:'Synthetic manager observation of skip',p_effective_at:seg.start_at,p_idempotency_key:randomUUID()}
      const mutate=(args)=>admin.client.rpc('mutate_staff_incident_v1',args)
      const recorded=await requireNoError(await mutate(recordArgs),'D05_DEDUP_RECORD_FAILED')
      if(!recorded.incident?.id||!recorded.note_id||recorded.incident.version!==1) stop('D05_DEDUP_RECORD_INVALID')
      const confirmArgs={...recordArgs,p_action:'confirm',p_incident_id:recorded.incident.id,p_expected_version:1,
        p_incident_type:null,p_effective_at:null,p_reason:'Synthetic authorized confirmation',p_idempotency_key:randomUUID()}
      const confirmed=await requireNoError(await mutate(confirmArgs),'D05_DEDUP_CONFIRM_FAILED')
      if(confirmed.incident.review_state!=='confirmed'||confirmed.incident.version!==2) stop('D05_DEDUP_CONFIRM_INVALID')
      const snapshot=()=>readDatabase(databaseContainer,`SELECT jsonb_build_object(
        'shift',(SELECT to_jsonb(s) FROM public.shifts s WHERE id=${sqlLiteral(shiftId)}),
        'registrations',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id),'[]') FROM public.shift_registrations r WHERE shift_id=${sqlLiteral(shiftId)}),
        'incidents',(SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id),'[]') FROM private.rc19_staff_incidents i WHERE shift_id=${sqlLiteral(shiftId)}),
        'receipts',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id),'[]') FROM public.rc19_shift_assignment_replacements r WHERE shift_id=${sqlLiteral(shiftId)}),
        'revisions',(SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.version),'[]') FROM private.rc19_standalone_incident_revisions v WHERE v.incident_id=${sqlLiteral(recorded.incident.id)}::uuid),
        'notes',(SELECT coalesce(jsonb_agg(to_jsonb(n) ORDER BY n.id),'[]') FROM public.shift_operational_notes n WHERE shift_id=${sqlLiteral(shiftId)}),
        'actual',(SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id),'[]') FROM public.workforce_actual_segments a WHERE shift_id=${sqlLiteral(shiftId)}),
        'payroll',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]') FROM public.workforce_payroll_lines p JOIN public.workforce_actual_segments a ON a.id=p.segment_id WHERE a.shift_id=${sqlLiteral(shiftId)}))::text`)
      const before=snapshot()
      const base={p_shift_id:shiftId,p_staffing_segment_id:seg.id,p_registration_id:assignment.id,
        p_replacement_user_id:memberUnassigned.id,p_role:'host',p_expected_shift_version:(await version()).version,
        p_expected_registration_version:assignment.version,p_effective_at:seg.start_at,p_reason:'Synthetic D05 emergency replacement',
        p_is_emergency:true,p_incident_type:'skip',p_evidence_reference_id:null}
      const replace=(actor,args)=>actor.client.rpc('replace_shift_assignment_with_incident_v1',args).single()
      const deny=(res,code,reason)=>{if(res.error?.code!==code||!String(res.error.message).includes(reason))stop(databaseFailureCode('D05_DEDUP_DENIAL_MISMATCH',res.error))}
      deny(await replace(admin,{...base,p_idempotency_key:randomUUID(),p_incident_type:'absent'}),'23505','INCIDENT_RECONCILIATION_REQUIRED')
      deny(await replace(admin,{...base,p_idempotency_key:recordArgs.p_idempotency_key}),'23505','IDEMPOTENCY_KEY_REUSED')
      deny(await replace(admin,{...base,p_idempotency_key:randomUUID(),p_staffing_segment_id:d01K02Segment.id}),'P0001','STAFFING_SEGMENT_SHIFT_MISMATCH')
      const unauthorized=await replace(member,{...base,p_idempotency_key:randomUUID()})
      if(unauthorized.error?.code!=='42501')stop('D05_DEDUP_UNAUTHORIZED_NOT_DENIED')
      const wrongAgency=await replace(admin,{...base,p_idempotency_key:randomUUID(),p_replacement_user_id:memberOutAgency.id})
      if(wrongAgency.error?.code!=='42501')stop(databaseFailureCode('D05_DEDUP_WRONG_AGENCY_NOT_DENIED',wrongAgency.error))
      if(snapshot()!==before)stop('D05_DEDUP_DENIAL_ROLLBACK_MISMATCH')
      const requests=[{...base,p_idempotency_key:randomUUID()},{...base,p_idempotency_key:randomUUID()}]
      const results=await Promise.all(requests.map(args=>replace(admin,args)))
      const winners=results.map((res,i)=>({res,i})).filter(x=>!x.res.error)
      const losers=results.filter(res=>res.error)
      if(winners.length!==1||losers.length!==1||losers[0].error.code!=='40001')stop('D05_DEDUP_CONCURRENCY_OUTCOME_MISMATCH')
      const winner=winners[0], receipt=winner.res.data, event=receipt?.canonical_incident
      if(!receipt?.replacement_id||!receipt.registration?.id||event?.id!==recorded.incident.id
        ||event.review_state!=='confirmed'||event.version!==3||event.replacement_staff_id!==memberUnassigned.id)stop('D05_DEDUP_REUSED_INCIDENT_MISMATCH')
      const after=snapshot()
      const replay=await requireNoError(await replace(admin,requests[winner.i]),'D05_DEDUP_REPLAY_FAILED')
      if(replay.replayed!==true||replay.replacement_id!==receipt.replacement_id||replay.canonical_incident.id!==event.id)stop('D05_DEDUP_REPLAY_MISMATCH')
      deny(await replace(admin,{...requests[winner.i],p_reason:'Changed payload'}),'23505','IDEMPOTENCY_KEY_REUSED')
      deny(await mutate({...confirmArgs,p_action:'correct',p_expected_version:3,p_incident_type:'skip',p_idempotency_key:requests[winner.i].p_idempotency_key}),'23505','IDEMPOTENCY_KEY_REUSED')
      if(snapshot()!==after)stop('D05_DEDUP_REPLAY_MUTATED_HISTORY')
      const persisted=JSON.parse(after), original=persisted.registrations.find(row=>row.id===assignment.id)
      const replacement=persisted.registrations.find(row=>row.id===receipt.registration.id)
      const linked=persisted.incidents[0], first=JSON.parse(before)
      if(persisted.registrations.length!==2||original?.status!=='removed'||replacement?.status!=='manually_assigned'
        ||replacement.user_id!==memberUnassigned.id||persisted.incidents.length!==1||persisted.receipts.length!==1
        ||linked.id!==recorded.incident.id||linked.original_staff_id!==realtimeMember.id||linked.original_registration_id!==assignment.id
        ||linked.review_state!=='confirmed'||linked.reason!==first.incidents[0].reason||linked.effective_at!==first.incidents[0].effective_at
        ||linked.replacement_registration_id!==replacement.id||linked.replacement_receipt_id!==receipt.replacement_id
        ||persisted.revisions.length!==3||persisted.revisions[2].action!=='link_replacement'
        ||!isDeepStrictEqual(persisted.revisions.slice(0,2),first.revisions)
        ||!isDeepStrictEqual(persisted.notes,first.notes)||persisted.notes.length!==1
        ||!isDeepStrictEqual(persisted.actual,first.actual)||!isDeepStrictEqual(persisted.payroll,first.payroll))stop('D05_DEDUP_EXACT_POSTGRES_MISMATCH')
      return {actual:{rpc_code:'D05_DEDUP_OK',diagnostics:{winner_count:1,loser_count:1,canonical_incident_count:persisted.incidents.length,
        receipt_count:persisted.receipts.length,note_count:persisted.notes.length,revision_count:persisted.revisions.length,
        existing_review_preserved:true,denials_rolled_back:true,replay_unchanged:true,actual_count:persisted.actual.length,payroll_count:persisted.payroll.length}},
        database_readback:{status:'passed',matches_expected:true},negative_authorization:{tested:true,passed:true}}
    })
  await executeCase('external-summary-approval-revisions-privacy-retry', 'Member submitter and Admin reviewer',
    'Authenticated draft/submit/approve calls create replay receipts, immutable approved revision data and an external projection without personnel details.', async () => {
      const externalActor = memberSupport
      const completed = await service.from('shifts').update({ status: 'completed' }).eq('id', scopedShiftId).select('id').single()
      const completedShift = await requireNoError(completed, 'EXTERNAL_REPORT_SHIFT_FIXTURE_FAILED')
      if (completedShift.id !== scopedShiftId) stop('EXTERNAL_REPORT_SHIFT_FIXTURE_FAILED')
      const created = await externalActor.client.rpc('create_report', { p_data: {
        shift_id: scopedShiftId, revenue: 1200, orders: 12, dashboard_platform: 'other',
        insights_good: 'synthetic private report fixture',
      } }).single()
      const report = await requireNoError(created, 'EXTERNAL_REPORT_FIXTURE_CREATE_FAILED')
      if (!report?.id) stop('EXTERNAL_REPORT_FIXTURE_CREATE_FAILED')
      const summaryKey = randomUUID()
      const contentA = `Approved synthetic external summary A ${randomUUID()}`
      const contentB = `Approved synthetic external summary B ${randomUUID()}`
      const saveArgs = { p_action: 'save_draft', p_report_id: report.id, p_summary_id: null,
        p_content: contentA, p_expected_version: 0, p_reason: null, p_idempotency_key: summaryKey }
      const [saved, duplicateSave] = await Promise.all([
        externalActor.client.rpc('external_report_summary_workflow_v1', saveArgs),
        externalActor.client.rpc('external_report_summary_workflow_v1', saveArgs),
      ])
      const saveReceipt = await requireNoError(saved, 'EXTERNAL_SUMMARY_SAVE_FAILED')
      const replayReceipt = await requireNoError(duplicateSave, 'EXTERNAL_SUMMARY_RETRY_FAILED')
      if (!saveReceipt?.summaryId || saveReceipt.summaryId !== replayReceipt.summaryId
        || saveReceipt.version !== replayReceipt.version) stop('EXTERNAL_SUMMARY_RETRY_MISMATCH')
      const receiptCount = readDatabase(databaseContainer,
        `SELECT count(*) FROM private.rc19_report_external_summary_idempotency WHERE actor_id=${sqlLiteral(externalActor.id)} AND idempotency_key=${sqlLiteral(summaryKey)}::uuid AND response->>'summaryId'=${sqlLiteral(saveReceipt.summaryId)}`)
      if (receiptCount !== '1') stop('EXTERNAL_SUMMARY_RECEIPT_POSTGRES_READBACK_MISMATCH')
      const changedPayload = await externalActor.client.rpc('external_report_summary_workflow_v1', {
        ...saveArgs, p_content: `${contentA} changed`,
      })
      if (!changedPayload.error || !String(changedPayload.error.message).includes('REPORT_EXTERNAL_SUMMARY_IDEMPOTENCY_CONFLICT')) {
        stop('EXTERNAL_SUMMARY_CHANGED_PAYLOAD_NOT_REJECTED')
      }
      const submitted = await externalActor.client.rpc('external_report_summary_workflow_v1', {
        p_action: 'submit', p_report_id: report.id, p_summary_id: saveReceipt.summaryId,
        p_content: null, p_expected_version: saveReceipt.version, p_reason: null, p_idempotency_key: randomUUID(),
      })
      const submitReceipt = await requireNoError(submitted, 'EXTERNAL_SUMMARY_SUBMIT_FAILED')
      const memberApproval = await externalActor.client.rpc('external_report_summary_workflow_v1', {
        p_action: 'approve', p_report_id: report.id, p_summary_id: saveReceipt.summaryId,
        p_content: null, p_expected_version: submitReceipt.version, p_reason: null, p_idempotency_key: randomUUID(),
      })
      if (!memberApproval.error || !String(memberApproval.error.message).includes('REPORT_EXTERNAL_SUMMARY_REVIEW_FORBIDDEN')) {
        stop('EXTERNAL_SUMMARY_MEMBER_REVIEW_NOT_DENIED')
      }
      const approved = await admin.client.rpc('external_report_summary_workflow_v1', {
        p_action: 'approve', p_report_id: report.id, p_summary_id: saveReceipt.summaryId,
        p_content: null, p_expected_version: submitReceipt.version, p_reason: null, p_idempotency_key: randomUUID(),
      })
      const approval = await requireNoError(approved, 'EXTERNAL_SUMMARY_APPROVAL_FAILED')
      const summaryRead = await admin.client.rpc('get_report_external_summary_workflow_v1', { p_report_id: report.id })
      const summaryState = await requireNoError(summaryRead, 'EXTERNAL_SUMMARY_READBACK_FAILED')
      if (summaryState?.summary?.workflowState !== 'approved' || summaryState.summary.content !== contentA
        || summaryState.summary.version !== approval.version) stop('EXTERNAL_SUMMARY_READBACK_MISMATCH')
      if (!approval.reportRevisionId) stop('EXTERNAL_SUMMARY_REVISION_ID_MISSING')
      const revisionRows = await service.from('report_revisions').select('version')
        .eq('report_id', report.id).order('version', { ascending: true })
      const revisions = await requireNoError(revisionRows, 'EXTERNAL_SUMMARY_REVISION_READBACK_FAILED')
      const approvedRevision = revisions.find(row => row.version && row.version > 1)
      if (!approvedRevision) stop('EXTERNAL_SUMMARY_REVISION_READBACK_MISSING')
      const immutableRead = await admin.client.rpc('get_report_revision_sources_v1', {
        p_report_id: report.id, p_revision_version: approvedRevision.version, p_audience: 'external',
      })
      const immutable = await requireNoError(immutableRead, 'EXTERNAL_SUMMARY_IMMUTABLE_READBACK_FAILED')
      const projection = immutable?.externalProjection
      if (!projection || projection.operationalSummary?.content !== contentA
        || projection.operationalSummary.version !== approval.version
        || JSON.stringify(projection).includes(externalActor.id)
        || JSON.stringify(projection).includes('synthetic private report fixture')) stop('EXTERNAL_SUMMARY_PRIVACY_OR_REVISION_MISMATCH')
      const correction = await admin.client.rpc('external_report_summary_workflow_v1', {
        p_action: 'request_correction', p_report_id: report.id, p_summary_id: saveReceipt.summaryId,
        p_content: null, p_expected_version: approval.version, p_reason: 'Synthetic correction test',
        p_idempotency_key: randomUUID(),
      })
      const correctionReceipt = await requireNoError(correction, 'EXTERNAL_SUMMARY_CORRECTION_FAILED')
      const historical = await admin.client.rpc('get_report_revision_sources_v1', {
        p_report_id: report.id, p_revision_version: approvedRevision.version, p_audience: 'external',
      })
      const oldRevision = await requireNoError(historical, 'EXTERNAL_SUMMARY_HISTORICAL_READBACK_FAILED')
      if (oldRevision?.externalProjection?.operationalSummary?.content !== contentA
        || correctionReceipt.workflowState !== 'correction_requested') stop('EXTERNAL_SUMMARY_IMMUTABILITY_FAILED')
      const correctedDraft = await externalActor.client.rpc('external_report_summary_workflow_v1', {
        p_action: 'save_draft', p_report_id: report.id, p_summary_id: saveReceipt.summaryId,
        p_content: contentB, p_expected_version: correctionReceipt.version, p_reason: null,
        p_idempotency_key: randomUUID(),
      })
      const correctedDraftReceipt = await requireNoError(correctedDraft, 'EXTERNAL_SUMMARY_REVISION_B_DRAFT_FAILED')
      const submittedB = await externalActor.client.rpc('external_report_summary_workflow_v1', {
        p_action: 'submit', p_report_id: report.id, p_summary_id: saveReceipt.summaryId,
        p_content: null, p_expected_version: correctedDraftReceipt.version, p_reason: null,
        p_idempotency_key: randomUUID(),
      })
      const submittedBReceipt = await requireNoError(submittedB, 'EXTERNAL_SUMMARY_REVISION_B_SUBMIT_FAILED')
      const approvedB = await admin.client.rpc('external_report_summary_workflow_v1', {
        p_action: 'approve', p_report_id: report.id, p_summary_id: saveReceipt.summaryId,
        p_content: null, p_expected_version: submittedBReceipt.version, p_reason: null,
        p_idempotency_key: randomUUID(),
      })
      const approvalB = await requireNoError(approvedB, 'EXTERNAL_SUMMARY_REVISION_B_APPROVAL_FAILED')
      const revisionRowsAfterB = await service.from('report_revisions').select('id,version')
        .eq('report_id', report.id).order('version', { ascending: true })
      const revisionsAfterB = await requireNoError(revisionRowsAfterB, 'EXTERNAL_SUMMARY_REVISION_B_READBACK_FAILED')
      const approvedRevisionB = revisionsAfterB.find(row => row.id === approvalB.reportRevisionId)
      if (!approvedRevisionB || approvedRevisionB.version <= approvedRevision.version) {
        stop('EXTERNAL_SUMMARY_REVISION_B_SNAPSHOT_MISSING')
      }
      const historicalAReadback = await admin.client.rpc('get_report_revision_sources_v1', {
        p_report_id: report.id, p_revision_version: approvedRevision.version, p_audience: 'external',
      })
      const revisionBReadback = await admin.client.rpc('get_report_revision_sources_v1', {
        p_report_id: report.id, p_revision_version: approvedRevisionB.version, p_audience: 'external',
      })
      const historicalA = await requireNoError(historicalAReadback, 'EXTERNAL_SUMMARY_REVISION_A_POST_READBACK_FAILED')
      const revisionB = await requireNoError(revisionBReadback, 'EXTERNAL_SUMMARY_REVISION_B_POST_READBACK_FAILED')
      const finalSummary = await admin.client.rpc('get_report_external_summary_workflow_v1', { p_report_id: report.id })
      const finalSummaryState = await requireNoError(finalSummary, 'EXTERNAL_SUMMARY_REVISION_B_STATE_READBACK_FAILED')
      if (historicalA?.externalProjection?.operationalSummary?.content !== contentA
        || revisionB?.externalProjection?.operationalSummary?.content !== contentB
        || finalSummaryState?.summary?.workflowState !== 'approved'
        || finalSummaryState.summary.content !== contentB
        || finalSummaryState.summary.version !== approvalB.version
        || JSON.stringify(historicalA.externalProjection).includes(externalActor.id)
        || JSON.stringify(revisionB.externalProjection).includes(externalActor.id)) {
        stop('EXTERNAL_SUMMARY_IMMUTABLE_A_B_READBACK_MISMATCH')
      }
      externalSummaryFixtures.push({ reportId: report.id, summaryId: saveReceipt.summaryId,
        approvedRevisionId: approval.reportRevisionId, approvedRevisionVersion: approvedRevision.version,
        approvedRevisionBId: approvalB.reportRevisionId, approvedRevisionBVersion: approvedRevisionB.version,
        summaryVersion: approval.version, summaryVersionB: approvalB.version,
        correctionVersion: correctionReceipt.version, contentA, contentB })
      return { actual: { rpc_code: 'OK', approved_revision_a: approvedRevision.version,
        approved_revision_b: approvedRevisionB.version }, database_readback: { status: 'passed', matches_expected: true,
        immutable_a_and_current_b: true },
        negative_authorization: { tested: true, passed: true } }
    })

  let wanDisabledUat = null
  const browserRequested = process.env.RC19_W4_RUN_BROWSER_UAT?.trim().toLowerCase() === 'true'
  let browserResult = { app_ready: false, readiness_http_status: null, ran: false, passed: false,
    authenticated: false, interaction_count: 0, status: 'NOT RUN', blocker: null }
  if (browserRequested) {
    try {
      const browserSummaryFixture = externalSummaryFixtures[0]
      if (!browserSummaryFixture?.reportId && !targetSwapPayrollBatch) stop('BROWSER_REPORT_FIXTURE_NOT_READY')
      const browserCredentials = credentials.map(item => item.role === 'member'
        ? { ...item, email: realtimeMemberEmail, password: realtimeMemberPassword }
        : item)
      const browserMemberEmail = browserCredentials.find(item => item.role === 'member')?.email
      const browserMember = browserMemberEmail === realtimeMemberEmail
      if (!browserMember) stop('BROWSER_MEMBER_FIXTURE_MAPPING_FAILED')
      if (realtimeMember.id === member.id) stop('BROWSER_MEMBER_FIXTURE_NOT_ISOLATED')
      const browserFixtureReadback = readDatabase(databaseContainer,
        `SELECT (SELECT count(*) FROM public.shift_registrations WHERE id=${sqlLiteral(browserSourceRegistration.id)} AND user_id=${sqlLiteral(realtimeMember.id)} AND shift_id=${sqlLiteral(browserShiftA)} AND staffing_segment_id=${sqlLiteral(browserSourceSegment.id)} AND status='manually_assigned')::text || '|' || (SELECT count(*) FROM public.shift_registrations WHERE id=${sqlLiteral(browserCounterpartRegistration.id)} AND user_id=${sqlLiteral(memberBrowserCandidate.id)} AND shift_id=${sqlLiteral(browserShiftB)} AND staffing_segment_id=${sqlLiteral(browserCounterpartSegment.id)} AND status='manually_assigned')::text || '|' || (SELECT count(*) FROM private.rc19_business_user_agency_memberships WHERE business_user_id=${sqlLiteral(realtimeMember.id)} AND agency_id=${sqlLiteral(agencyIds.inScope)}::uuid AND status='active' AND effective_from<=statement_timestamp() AND (effective_until IS NULL OR effective_until>statement_timestamp()))::text || '|' || (SELECT count(*) FROM private.rc19_business_user_agency_memberships WHERE business_user_id=${sqlLiteral(memberBrowserCandidate.id)} AND agency_id=${sqlLiteral(agencyIds.inScope)}::uuid AND status='active' AND effective_from<=statement_timestamp() AND (effective_until IS NULL OR effective_until>statement_timestamp()))::text`)
      if (browserFixtureReadback !== '1|1|1|1') stop('BROWSER_FIXTURE_POSTGRES_READBACK_MISMATCH')
      const passSwapRevocationEvidence = caseResults.find(item => item.case_id === 'pass-swap-same-key-concurrency-and-replay')
      const externalRevisionReadback = browserSummaryFixture
        ? readDatabase(databaseContainer,
          `SELECT (SELECT count(*) FROM private.rc19_report_revision_sources WHERE report_id=${sqlLiteral(browserSummaryFixture.reportId)} AND revision_version=${Number(browserSummaryFixture.approvedRevisionVersion)} AND external_projection->'operationalSummary'->>'content'=${sqlLiteral(browserSummaryFixture.contentA)})::text || '|' || (SELECT count(*) FROM private.rc19_report_revision_sources WHERE report_id=${sqlLiteral(browserSummaryFixture.reportId)} AND revision_version=${Number(browserSummaryFixture.approvedRevisionBVersion)} AND external_projection->'operationalSummary'->>'content'=${sqlLiteral(browserSummaryFixture.contentB)})::text`)
        : 'NOT RUN - external summary is outside targeted batch'
      if (browserSummaryFixture && externalRevisionReadback !== '1|1') stop('BROWSER_EXTERNAL_REVISION_POSTGRES_READBACK_MISMATCH')
      const bindShiftAgency = (shiftId, requireManualStatus = false) => {
        const statusGuard = requireManualStatus ? " AND status='scheduled' AND status_mode='manual'" : ''
        if (readDatabase(databaseContainer,
          `WITH bound AS (UPDATE public.shifts SET authoritative_agency_id=${sqlLiteral(agencyIds.inScope)}
            WHERE id=${sqlLiteral(shiftId)}${statusGuard} RETURNING id)
            SELECT count(*) FROM bound;`
        ) !== '1') {
          stop('SHIFT_AUTHORITATIVE_AGENCY_BIND_FAILED')
        }
      }

      await executeCase('storage-stg09-confirmed-report-delete-denial',
        'Synthetic Member owner; Admin positive control',
        'Admin can delete an unconfirmed report image; after report confirmation the owning Member receives an HTTP denial and independent API/database readback proves the object bytes and row remain unchanged.', async () => {
          const shiftId = await createShift(
            admin.client, service, brandIds[0], platformId,
            `RC19 acceptance ${suffix} STG09 confirmed-image denial`, '2099-12-06',
            [segment(1, '10:00', '11:00', 'host')], null, null,
            { startTime: '10:00', endTime: '11:00', requiredHostCount: 1,
              requiredSupportCount: 0, requiredTechnicalCount: 0 },
          )
          bindShiftAgency(shiftId)
          const segmentResult = await service.from('shift_staffing_segments')
            .select('id').eq('shift_id', shiftId).order('segment_index').limit(1).single()
          const assignedSegment = await requireNoError(segmentResult, 'STG09_SEGMENT_READBACK_FAILED')
          const versionResult = await service.from('shifts').select('version').eq('id', shiftId).single()
          const shiftVersion = await requireNoError(versionResult, 'STG09_SHIFT_VERSION_READ_FAILED')
          const assigned = await admin.client.rpc('manual_assign_shift_staff_to_segment', {
            p_shift_id: shiftId, p_staffing_segment_id: assignedSegment.id,
            p_user_id: memberSupport.id, p_role: 'host', p_expected_version: shiftVersion.version,
            p_notes: 'Disposable STG-09 authorization fixture',
          }).single()
          const assignment = await requireNoError(assigned, 'STG09_MEMBER_ASSIGNMENT_FAILED')
          if (assignment.user_id !== memberSupport.id || assignment.staffing_segment_id !== assignedSegment.id) {
            stop('STG09_MEMBER_ASSIGNMENT_MISMATCH')
          }
          const completed = await service.from('shifts').update({ status: 'completed' })
            .eq('id', shiftId).select('id').single()
          const completedShift = await requireNoError(completed, 'STG09_SHIFT_COMPLETION_FAILED')
          if (completedShift.id !== shiftId) stop('STG09_SHIFT_COMPLETION_MISMATCH')

          const reportResult = await memberSupport.client.rpc('create_report', { p_data: {
            shift_id: shiftId, revenue: 17, orders: 1, dashboard_platform: 'other',
            insights_good: 'Synthetic Storage authorization fixture',
          } }).single()
          const report = await requireNoError(reportResult, 'STG09_REPORT_CREATE_FAILED')
          if (!report?.id) stop('STG09_REPORT_CREATE_FAILED')

          const payload = Buffer.from(`${marker}:stg09:${suffix}`, 'utf8')
          const expectedHash = createHash('sha256').update(payload).digest('hex')
          const objectPaths = {
            admin_control: `reports/${report.id}/${randomUUID()}.png`,
            confirmed_denial: `reports/${report.id}/${randomUUID()}.png`,
          }
          const uploadFixture = async (path, label) => {
            const metadata = await memberSupport.client.rpc('upload_report_image', {
              p_report_id: report.id, p_storage_path: path, p_image_url: path,
              p_original_name: `${label}.png`, p_mime_type: 'image/png',
              p_size_bytes: payload.byteLength, p_image_type: 'other',
            }).single()
            await requireNoError(metadata, `STG09_${label.toUpperCase()}_METADATA_FAILED`)
            const uploaded = await memberSupport.client.storage.from('report-images')
              .upload(path, payload, { contentType: 'image/png', upsert: false })
            await requireNoError(uploaded, `STG09_${label.toUpperCase()}_UPLOAD_FAILED`)
          }
          await uploadFixture(objectPaths.admin_control, 'admin_control')
          await uploadFixture(objectPaths.confirmed_denial, 'confirmed_denial')

          const actorToken = async actor => {
            const sessionResult = await actor.client.auth.getSession()
            const session = await requireNoError(sessionResult, 'STG09_ACTOR_SESSION_READ_FAILED')
            if (!session?.session?.access_token) stop('STG09_ACTOR_SESSION_MISSING')
            return session.session.access_token
          }
          const deleteThroughStorageApi = async (actor, path) => {
            const encodedPath = path.split('/').map(encodeURIComponent).join('/')
            return fetch(`${url}/storage/v1/object/report-images/${encodedPath}`, {
              method: 'DELETE',
              headers: {
                apikey: anonKey,
                Authorization: `Bearer ${await actorToken(actor)}`,
              },
            })
          }
          const serviceObjectReadback = async path => {
            const encodedPath = path.split('/').map(encodeURIComponent).join('/')
            return fetch(`${url}/storage/v1/object/report-images/${encodedPath}`, {
              headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
            })
          }
          const storageRowCount = path => readDatabase(databaseContainer,
            `SELECT count(*) FROM storage.objects WHERE bucket_id='report-images' AND name=${sqlLiteral(path)}`)

          const positiveDelete = await deleteThroughStorageApi(admin, objectPaths.admin_control)
          const positiveDeleteRows = storageRowCount(objectPaths.admin_control)
          if (positiveDelete.status !== 200 || positiveDeleteRows !== '0') {
            stop('STG09_ADMIN_POSITIVE_DELETE_CONTROL_FAILED')
          }

          const reportVersionResult = await admin.client.from('reports')
            .select('version_number').eq('id', report.id).single()
          const reportVersionRow = await requireNoError(reportVersionResult, 'STG09_REPORT_VERSION_READ_FAILED')
          const confirmationResult = await admin.client.rpc('update_report', {
            p_report_id: report.id,
            p_patch: { status: 'confirmed', metrics_confirmed: true,
              confirmed_at: new Date().toISOString(), confirmed_by: admin.id },
            p_expected_version: reportVersionRow.version_number,
            p_reason: 'Synthetic STG-09 denial fixture', p_event: 'confirm',
          }).single()
          const confirmedReport = await requireNoError(confirmationResult, 'STG09_REPORT_CONFIRM_FAILED')
          if (confirmedReport.status !== 'confirmed' || confirmedReport.metrics_confirmed !== true) {
            stop('STG09_REPORT_CONFIRM_READBACK_MISMATCH')
          }

          const deniedDelete = await deleteThroughStorageApi(memberSupport, objectPaths.confirmed_denial)
          if (![400, 403, 404].includes(deniedDelete.status)) stop('STG09_CONFIRMED_DELETE_HTTP_DENIAL_MISMATCH')
          const persistedObject = await serviceObjectReadback(objectPaths.confirmed_denial)
          const persistedBytes = Buffer.from(await persistedObject.arrayBuffer())
          const persistedHash = createHash('sha256').update(persistedBytes).digest('hex')
          const persistedRows = storageRowCount(objectPaths.confirmed_denial)
          const reportState = readDatabase(databaseContainer,
            `SELECT status || '|' || metrics_confirmed::text FROM public.reports WHERE id=${sqlLiteral(report.id)}`)
          if (persistedObject.status !== 200 || persistedHash !== expectedHash
            || persistedRows !== '1' || reportState !== 'confirmed|true') {
            stop('STG09_DENIED_DELETE_PERSISTED_READBACK_MISMATCH')
          }
          return {
            actual: { admin_positive_http_status: positiveDelete.status,
              confirmed_member_denial_http_status: deniedDelete.status,
              unknown_error_body_logged: false },
            database_readback: { status: 'passed', matches_expected: true,
              admin_deleted_object_row_count: Number(positiveDeleteRows),
              denied_object_row_count: Number(persistedRows), report_remains_confirmed: true,
              object_sha256_matches_upload: persistedHash === expectedHash },
            negative_authorization: { tested: true, passed: true },
          }
        })

      // --- D01 browser shift fixture: isolated yesterday shift for authenticated browser POST /api/staffing/replacements/incident-v1 ---
      const d01BrowserShiftId = await createShift(
        admin.client, service, brandIds[0], platformId,
        `RC19 acceptance ${suffix} D01 browser replacement`, d01BusinessDate,
        [segment(1, '15:00', '16:00', 'host'), segment(2, '16:00', '17:00', 'host'), segment(3, '17:00', '18:00', 'host')],
        null, null, { startTime: '15:00', endTime: '18:00', requiredHostCount: 1, requiredSupportCount: 0, requiredTechnicalCount: 0, manualFixture },
      )
      bindShiftAgency(d01BrowserShiftId, true)
      const d01BrowserSegsRes = await service.from('shift_staffing_segments')
        .select('id,segment_index,start_at,end_at').eq('shift_id', d01BrowserShiftId).order('segment_index')
      const d01BrowserSegs = await requireNoError(d01BrowserSegsRes, 'D01_BROWSER_SEGMENTS_READ_FAILED')
      const d01BrowserK01 = d01BrowserSegs.find(row => row.segment_index === 1)
      const d01BrowserK02 = d01BrowserSegs.find(row => row.segment_index === 2)
      const d01BrowserK03 = d01BrowserSegs.find(row => row.segment_index === 3)
      if (!d01BrowserK01?.id || !d01BrowserK02?.id || !d01BrowserK02.start_at || !d01BrowserK03?.id) stop('D01_BROWSER_SEGMENTS_MISSING')
      const d01BrowserShiftVer0 = await requireNoError(
        await service.from('shifts').select('version').eq('id', d01BrowserShiftId).single(),
        'D01_BROWSER_SHIFT_VERSION_FAILED',
      )
      const d01BrowserK01Assigned = await requireNoError(
        await admin.client.rpc('manual_assign_shift_staff_to_segment', {
          p_shift_id: d01BrowserShiftId, p_user_id: memberSupport.id, p_role: 'host',
          p_notes: 'D01 browser populated unaffected K01 assignment',
          p_expected_version: d01BrowserShiftVer0.version, p_staffing_segment_id: d01BrowserK01.id,
        }).single(),
        'D01_BROWSER_K01_ASSIGNMENT_FAILED',
      )
      const d01BrowserShiftVer1 = await requireNoError(
        await service.from('shifts').select('version').eq('id', d01BrowserShiftId).single(),
        'D01_BROWSER_SHIFT_VERSION_FAILED',
      )
      const d01BrowserAssigned = await requireNoError(
        await admin.client.rpc('manual_assign_shift_staff_to_segment', {
          p_shift_id: d01BrowserShiftId, p_user_id: realtimeMember.id, p_role: 'host',
          p_notes: 'D01 browser atomic replacement original K02 assignment',
          p_expected_version: d01BrowserShiftVer1.version, p_staffing_segment_id: d01BrowserK02.id,
        }).single(),
        'D01_BROWSER_ASSIGNMENT_FAILED',
      )
      const d01BrowserShiftVer2 = await requireNoError(
        await service.from('shifts').select('version').eq('id', d01BrowserShiftId).single(),
        'D01_BROWSER_SHIFT_VERSION_FAILED',
      )
      const d01BrowserK03Assigned = await requireNoError(
        await admin.client.rpc('manual_assign_shift_staff_to_segment', {
          p_shift_id: d01BrowserShiftId, p_user_id: leader.id, p_role: 'host',
          p_notes: 'D01 browser populated unaffected K03 assignment',
          p_expected_version: d01BrowserShiftVer2.version, p_staffing_segment_id: d01BrowserK03.id,
        }).single(),
        'D01_BROWSER_K03_ASSIGNMENT_FAILED',
      )
      const d01BrowserPostVer = await requireNoError(
        await service.from('shifts').select('version').eq('id', d01BrowserShiftId).single(),
        'D01_BROWSER_POST_SHIFT_VERSION_FAILED',
      )

      // --- D02 live PG-clock attendance segment-boundary fixture & executable RPC assertions ---
      const d02Clock = JSON.parse(readDatabase(
        databaseContainer,
        `WITH base AS (SELECT date_trunc('minute', statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh') - interval '30 minutes' AS s)
         SELECT jsonb_build_object(
           'date', to_char(s, 'YYYY-MM-DD'),
           'k01_start', to_char(s, 'HH24:MI'),
           'k01_end', to_char(s + interval '90 minutes', 'HH24:MI'),
           'k02_end', to_char(s + interval '210 minutes', 'HH24:MI'),
           'k03_end', to_char(s + interval '270 minutes', 'HH24:MI')
         )::text FROM base`
      ))
      const d02ShiftId = await createShift(
        admin.client, service, brandIds[0], platformId,
        `RC19 acceptance ${suffix} D02 attendance boundaries`, d02Clock.date,
        [
          segment(1, d02Clock.k01_start, d02Clock.k01_end, 'host'),
          segment(2, d02Clock.k01_end, d02Clock.k02_end, 'support'),
          segment(3, d02Clock.k02_end, d02Clock.k03_end, 'host'),
        ],
        null, null,
        { startTime: d02Clock.k01_start, endTime: d02Clock.k03_end, requiredHostCount: 1, requiredSupportCount: 1, requiredTechnicalCount: 0, manualFixture },
      )
      bindShiftAgency(d02ShiftId, true)
      const d02Segs = await requireNoError(
        await service.from('shift_staffing_segments').select('id,segment_index,start_at,end_at').eq('shift_id', d02ShiftId).order('segment_index'),
        'D02_SEGMENTS_READ_FAILED',
      )
      const d02K01 = d02Segs.find(row => row.segment_index === 1)
      const d02K03 = d02Segs.find(row => row.segment_index === 3)
      if (!d02K01?.id || !d02K03?.id) stop('D02_SEGMENTS_MISSING')
      const d02Ver1 = await requireNoError(await service.from('shifts').select('version').eq('id', d02ShiftId).single(), 'D02_SHIFT_VER1_FAILED')
      const d02K01Assign = await requireNoError(
        await admin.client.rpc('manual_assign_shift_staff_to_segment', {
          p_shift_id: d02ShiftId, p_user_id: realtimeMember.id, p_role: 'host',
          p_notes: 'D02 in-window K01 segment assignment', p_expected_version: d02Ver1.version, p_staffing_segment_id: d02K01.id,
        }).single(),
        'D02_K01_ASSIGN_FAILED',
      )
      const d02Ver2 = await requireNoError(await service.from('shifts').select('version').eq('id', d02ShiftId).single(), 'D02_SHIFT_VER2_FAILED')
      const d02K03Assign = await requireNoError(
        await admin.client.rpc('manual_assign_shift_staff_to_segment', {
          p_shift_id: d02ShiftId, p_user_id: memberBrowserCandidate.id, p_role: 'host',
          p_notes: 'D02 future K03 segment assignment inside parent shift', p_expected_version: d02Ver2.version, p_staffing_segment_id: d02K03.id,
        }).single(),
        'D02_K03_ASSIGN_FAILED',
      )
      const d02InWindow = await realtimeMember.client.rpc('get_self_attendance_assignment_context', {
        p_shift_id: d02ShiftId, p_operational_role: 'host', p_event_kind: 'check_in', p_assignment_id: d02K01Assign.id,
      })
      const d02InWindowData = await requireNoError(d02InWindow, 'D02_K01_IN_WINDOW_CONTEXT_FAILED')
      const d02InWindowMatched = Boolean(
        d02InWindowData?.assignment_id === d02K01Assign.id
        && String(d02InWindowData?.start_time ?? '').startsWith(d02Clock.k01_start)
        && String(d02InWindowData?.end_time ?? '').startsWith(d02Clock.k01_end)
      )
      const d02OutOfWindow = await memberBrowserCandidate.client.rpc('get_self_attendance_assignment_context', {
        p_shift_id: d02ShiftId, p_operational_role: 'host', p_event_kind: 'check_in', p_assignment_id: d02K03Assign.id,
      })
      const d02OutOfWindowRejected = Boolean(d02OutOfWindow.error && String(d02OutOfWindow.error.message).includes('ATTENDANCE_OUTSIDE_WINDOW'))
      const d02MissingPhoto = await realtimeMember.client.rpc('self_attendance_record_assignment', {
        p_shift_id: d02ShiftId, p_operational_role: 'host', p_event_kind: 'check_in',
        p_request_id: randomUUID(), p_assignment_id: d02K01Assign.id,
      })
      const d02MissingPhotoRejected = Boolean(d02MissingPhoto.error && String(d02MissingPhoto.error.message).includes('ATTENDANCE_PHOTO_REQUIRED'))
      const d02MissingAssignment = await realtimeMember.client.rpc('self_attendance_record', {
        p_shift_id: d02ShiftId, p_operational_role: 'host', p_event_kind: 'check_in', p_request_id: randomUUID(),
      })
      const d02MissingAssignmentRejected = Boolean(d02MissingAssignment.error && String(d02MissingAssignment.error.message).includes('ATTENDANCE_ASSIGNMENT_REQUIRED'))
      if (!d02InWindowMatched || !d02OutOfWindowRejected || !d02MissingPhotoRejected || !d02MissingAssignmentRejected) {
        stop('D02_ATTENDANCE_SEGMENT_BOUNDARY_GUARD_MISMATCH')
      }

      // Separate real-clock historical fixture; no pre-seeded incident and no shared D02 actor.
      const d04ManagerDate = readDatabase(databaseContainer, "SELECT ((statement_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-1)::text")
      const d04ManagerShift = await createShift(admin.client, service, brandIds[0], platformId,
        `RC19 acceptance ${suffix} D04 manager UI`, d04ManagerDate, [segment(1,'12:00','13:00','host')], null, null,
        {startTime:'12:00',endTime:'13:00',requiredHostCount:1,requiredSupportCount:0,requiredTechnicalCount:0,manualFixture})
      bindShiftAgency(d04ManagerShift,true)
      const managerSegments=await requireNoError(await service.from('shift_staffing_segments').select('id,start_at,end_at').eq('shift_id',d04ManagerShift),'D04_MANAGER_SEGMENTS')
      if(managerSegments.length!==1)stop('D04_MANAGER_SEGMENT_CARDINALITY')
      const managerSegment=managerSegments[0]
      const managerVersion=await requireNoError(await service.from('shifts').select('version').eq('id',d04ManagerShift).single(),'D04_MANAGER_SHIFT_VERSION')
      const managerAssignment=await requireNoError(await admin.client.rpc('manual_assign_shift_staff_to_segment',{
        p_shift_id:d04ManagerShift,p_user_id:d04Host.id,p_role:'host',p_notes:'Isolated D04 manager UI fixture',
        p_expected_version:managerVersion.version,p_staffing_segment_id:managerSegment.id
      }).single(),'D04_MANAGER_ASSIGN')
      if(managerAssignment.user_id!==d04Host.id||managerAssignment.staffing_segment_id!==managerSegment.id)stop('D04_MANAGER_ASSIGN_MISMATCH')
      let d08ArrivalUi
      const requestedArrivalUiGrep=process.env.RC19_W4_BROWSER_GREP?.trim()??''
      if(!requestedArrivalUiGrep||new RegExp(resolveBrowserAcceptanceGrep(requestedArrivalUiGrep),'u').test('D08-ARRIVAL-UI: manager chooses OPS then Zalo evidence and persists exact verified minutes')){
        const {seedTemporalAttendanceFixture}=await import('../tests/rc19-w4-temporal-agency-fixture.mjs')
        const businessDate=d04ManagerDate
        const observedLocal=businessDate+'T15:05'
        const observedAt=new Date(observedLocal+'+07:00').toISOString()
        // Membership was provisioned 48h before the real clock; verify the exact
        // historical subject at the observed instant before creating this fixture.
        if(readDatabase(databaseContainer,`SELECT CASE WHEN private.rc19_has_active_agency_membership(${sqlLiteral(d04Host.id)},${sqlLiteral(agencyIds.inScope)}::uuid,${sqlLiteral(observedAt)}::timestamptz) THEN 1 ELSE 0 END`)!=='1')stop('D08_UI_ORIGINAL_MEMBERSHIP_NOT_EFFECTIVE')
        const shiftId=await createShift(admin.client,service,brandIds[0],platformId,`RC19 acceptance ${suffix} D08 source UI`,businessDate,[segment(1,'15:00','16:00','host')],null,null,{startTime:'14:00',endTime:'16:00',requiredHostCount:1,requiredSupportCount:0,requiredTechnicalCount:0,manualFixture})
        bindShiftAgency(shiftId,true)
        const segs=await requireNoError(await service.from('shift_staffing_segments').select('id,start_at,end_at').eq('shift_id',shiftId),'D08_UI_SEGMENTS')
        if(segs.length!==1)stop('D08_UI_SEGMENT_CARDINALITY')
        const seg=segs[0]
        const shift=await requireNoError(await service.from('shifts').select('version,start_at').eq('id',shiftId).single(),'D08_UI_SHIFT')
        if(Date.parse(shift.start_at)>=Date.parse(seg.start_at))stop('D08_UI_PARENT_SEGMENT_NOT_DISTINCT')
        const reg=await requireNoError(await admin.client.rpc('manual_assign_shift_staff_to_segment',{p_shift_id:shiftId,p_user_id:d04Host.id,p_role:'host',p_notes:'Isolated D08 source UI fixture',p_expected_version:shift.version,p_staffing_segment_id:seg.id}).single(),'D08_UI_ASSIGN')
        if(reg.user_id!==d04Host.id||reg.staffing_segment_id!==seg.id)stop('D08_UI_ASSIGN_MISMATCH')
        const opsArrival=new Date(businessDate+'T14:56:00+07:00').toISOString()
        const zaloLocal=businessDate+'T14:52'
        const zaloArrival=new Date(zaloLocal+'+07:00').toISOString()
        const seeded=await seedTemporalAttendanceFixture({service,databaseContainer,marker,shiftId,staffId:d04Host.id,assignmentId:reg.id,start:opsArrival,end:new Date(Date.parse(seg.end_at)).toISOString(),role:'host'})
        const eventId=readDatabase(databaseContainer,`SELECT id FROM public.self_attendance_events WHERE request_id=${sqlLiteral(seeded.events[0].request_id)}::uuid AND assignment_id=${sqlLiteral(reg.id)}`)
        if(!/^[a-f0-9-]{36}$/u.test(eventId)||readDatabase(databaseContainer,`SELECT count(*) FROM private.rc19_staff_incidents WHERE shift_id=${sqlLiteral(shiftId)}`)!=='0')stop('D08_UI_FIXTURE_MISMATCH')
        d08ArrivalUi={shiftId,businessDate,assignmentId:reg.id,staffId:d04Host.id,segmentId:seg.id,observedLocal,eventId,opsArrival,zaloArrival,zaloLocal,evidenceRef:'synthetic-d08-ui-'+marker,attendanceSnapshot:arrivalUiAttendanceSnapshot(databaseContainer,shiftId),neutralSnapshot:managerIncidentNeutralSnapshot(databaseContainer,shiftId)}
      }
      const managerSnapshot=managerIncidentNeutralSnapshot(databaseContainer,d04ManagerShift)
      const managerEmpty=readDatabase(databaseContainer,`SELECT count(*) FROM private.rc19_staff_incidents WHERE shift_id=${sqlLiteral(d04ManagerShift)}`)
      if(managerEmpty!=='0')stop('D04_MANAGER_NOT_EMPTY')

      // --- D04 overnight Technical role + unknown late minutes fixture (2099-11-30 22:00-02:00 ICT -> month 2099-11, no 2099-12 leak) ---
      const d04OvernightShiftId = await createShift(
        admin.client, service, brandIds[0], platformId,
        `RC19 acceptance ${suffix} D04 overnight technical`, '2099-11-30',
        [segment(1, '22:00', '02:00', 'technical')],
        null, null,
        { startTime: '22:00', endTime: '02:00', requiredHostCount: 0, requiredSupportCount: 0, requiredTechnicalCount: 1 },
      )
      bindShiftAgency(d04OvernightShiftId)
      const d04Segs = await requireNoError(
        await service.from('shift_staffing_segments').select('id,segment_index').eq('shift_id', d04OvernightShiftId),
        'D04_OVERNIGHT_SEGMENTS_FAILED',
      )
      const d04TechSeg = d04Segs[0]
      const d04ShiftVer = await requireNoError(await service.from('shifts').select('version').eq('id', d04OvernightShiftId).single(), 'D04_SHIFT_VER_FAILED')
      const d04TechAssign = await requireNoError(
        await admin.client.rpc('manual_assign_shift_staff_to_segment', {
          p_shift_id: d04OvernightShiftId, p_user_id: leader.id, p_role: 'technical',
          p_notes: 'D04 overnight technical assignment', p_expected_version: d04ShiftVer.version, p_staffing_segment_id: d04TechSeg.id,
        }).single(),
        'D04_TECH_ASSIGN_FAILED',
      )
      const d04TechnicalIncidentId = randomUUID()
      const d04SeedResult = readDatabase(databaseContainer, [
        'BEGIN',
        `DO $rc19_d04$ BEGIN PERFORM set_config('request.jwt.claim.sub', ${sqlLiteral(admin.id)}, true); PERFORM set_config('request.jwt.claims', json_build_object('sub', ${sqlLiteral(admin.id)}, 'role', 'authenticated')::text, true); END $rc19_d04$`,
        `INSERT INTO private.rc19_staff_incidents (id,shift_id,staffing_segment_id,original_registration_id,original_staff_id,operational_role,business_date,incident_type,review_state,effective_at,reason,verified_late_minutes,created_by) VALUES (${sqlLiteral(d04TechnicalIncidentId)}::uuid,${sqlLiteral(d04OvernightShiftId)},${sqlLiteral(d04TechSeg.id)},${sqlLiteral(d04TechAssign.id)},${sqlLiteral(leader.id)},'technical','2099-11-30','late','confirmed','2099-11-30T15:15:00Z',${sqlLiteral(`${marker} synthetic D04 overnight technical unknown minutes`)},NULL,${sqlLiteral(admin.id)})`,
        'COMMIT',
        `SELECT count(*) FROM private.rc19_staff_incidents WHERE id=${sqlLiteral(d04TechnicalIncidentId)}::uuid`,
      ].join(';') + ';')
      if (d04SeedResult !== '1') stop('D04_OVERNIGHT_TECHNICAL_INCIDENT_SEED_MISMATCH')

      // --- D10 real KAO-184 import -> confirm -> reimport duplicate_skipped flow ---
      const d10ShiftDate = '2099-10-15'
      const d10SourceName = `KAO-184-acceptance-${suffix.slice(0, 8)}`
      const d10Studio = `Studio KAO-${suffix.slice(0, 6)}`
      const d10Brand = await requireNoError(
        await service.from('brands').select('name').eq('id', brandIds[0]).single(),
        'D10_BRAND_LOOKUP_FAILED',
      )
      const d10Platform = await requireNoError(
        await service.from('platforms').select('name').eq('id', platformId).single(),
        'D10_PLATFORM_LOOKUP_FAILED',
      )
      const d10RowSnapshot = {
        row_number: 1, date: d10ShiftDate, start_time: '08:00', end_time: '22:00',
        brand_id: brandIds[0], brand_name: d10Brand.name,
        platform_id: platformId, platform_name: d10Platform.name, studio: d10Studio,
        title: `KAO Mega Day ${suffix.slice(0, 6)}`, required_host_count: 2, required_support_count: 1, required_technical_count: 0,
      }
      const d10SegmentsPayload = [
        { segment_index: 1, start_time: '08:00', end_time: '12:00', required_host_count: 2, required_support_count: 1, required_technical_count: 0, planned_host_names: ['Host Mai', 'Host Lan'], planned_support_names: ['Sup Nam'], planned_technical_names: [] },
        { segment_index: 2, start_time: '12:00', end_time: '17:00', required_host_count: 1, required_support_count: 1, required_technical_count: 0, planned_host_names: ['Host Hoa'], planned_support_names: ['Sup Binh'], planned_technical_names: [] },
        { segment_index: 3, start_time: '17:00', end_time: '22:00', required_host_count: 2, required_support_count: 1, required_technical_count: 0, planned_host_names: ['Host Mai', 'Host Linh'], planned_support_names: ['Sup Nam'], planned_technical_names: [] },
      ]
      const d10ShiftPayload = {
        date: d10ShiftDate, start_time: '08:00', end_time: '22:00', timezone: 'Asia/Ho_Chi_Minh',
        brand_id: brandIds[0], platform_id: platformId, studio: d10Studio,
        title: d10RowSnapshot.title, required_host_count: 2, required_support_count: 1, required_technical_count: 0,
        status: 'scheduled', agency_code: 'ada', execution_source: 'internal',
      }
      const d10Batch1 = await requireNoError(
        await admin.client.rpc('create_schedule_import_batch', {
          p_source: 'google_sheets', p_source_name: d10SourceName,
          p_summary: { total_rows: 1, valid_rows: 1, invalid_rows: 0, warning_rows: 0, duplicate_rows: 0 },
          p_rows: [d10RowSnapshot],
        }).single(),
        'D10_IMPORT_BATCH1_CREATE_FAILED',
      )
      const d10ImportRes = await requireNoError(
        await admin.client.rpc('reconcile_schedule_import_shift', {
          p_batch_id: d10Batch1.id, p_row_number: 1,
          p_data: d10ShiftPayload, p_segments: d10SegmentsPayload, p_allow_safe_update: true,
        }).single(),
        'D10_IMPORT_RECONCILE1_FAILED',
      )
      if (d10ImportRes?.outcome !== 'imported' || !d10ImportRes?.shift_id) stop('D10_IMPORT_OUTCOME_MISMATCH')
      bindShiftAgency(d10ImportRes.shift_id)
      await requireNoError(
        await admin.client.rpc('confirm_schedule_import_batch', { p_batch_id: d10Batch1.id }).single(),
        'D10_IMPORT_BATCH1_CONFIRM_FAILED',
      )
      const d10Batch2 = await requireNoError(
        await admin.client.rpc('create_schedule_import_batch', {
          p_source: 'google_sheets', p_source_name: `${d10SourceName}-reimport`,
          p_summary: { total_rows: 1, valid_rows: 1, invalid_rows: 0, warning_rows: 0, duplicate_rows: 1 },
          p_rows: [d10RowSnapshot],
        }).single(),
        'D10_IMPORT_BATCH2_CREATE_FAILED',
      )
      const d10ReimportRes = await requireNoError(
        await admin.client.rpc('reconcile_schedule_import_shift', {
          p_batch_id: d10Batch2.id, p_row_number: 1,
          p_data: d10ShiftPayload, p_segments: d10SegmentsPayload, p_allow_safe_update: true,
        }).single(),
        'D10_IMPORT_RECONCILE2_FAILED',
      )
      if (d10ReimportRes?.outcome !== 'duplicate_skipped') stop('D10_REIMPORT_DUPLICATE_NOT_DETECTED')
      await requireNoError(
        await admin.client.rpc('confirm_schedule_import_batch', { p_batch_id: d10Batch2.id }).single(),
        'D10_IMPORT_BATCH2_CONFIRM_FAILED',
      )

      // --- D11 real Supabase Storage private bucket upload + SHA-256 readback + anon denial ---
      const d11Bucket = `rc19-w4-d11-${suffix.slice(0, 12)}`
      const d11ObjectPath = `acceptance/${suffix.slice(0, 8)}/d11-probe.txt`
      const d11Payload = Buffer.from(`${marker}:d11-storage-integrity:${suffix}`, 'utf8')
      const d11ExpectedSha256 = createHash('sha256').update(d11Payload).digest('hex')
      const d11CreateBucket = await fetch(`${url}/storage/v1/bucket`, {
        method: 'POST',
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: d11Bucket, name: d11Bucket, public: false, file_size_limit: 1048576, allowed_mime_types: ['text/plain'] }),
      })
      if (![200, 201].includes(d11CreateBucket.status)) stop('D11_STORAGE_BUCKET_CREATE_FAILED')
      const d11Upload = await fetch(`${url}/storage/v1/object/${d11Bucket}/${d11ObjectPath}`, {
        method: 'POST',
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'text/plain' },
        body: d11Payload,
      })
      if (d11Upload.status !== 200) stop('D11_STORAGE_UPLOAD_FAILED')
      const d11Readback = await fetch(`${url}/storage/v1/object/${d11Bucket}/${d11ObjectPath}`, {
        headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      })
      const d11ReadbackBytes = Buffer.from(await d11Readback.arrayBuffer())
      const d11ReadbackSha256 = createHash('sha256').update(d11ReadbackBytes).digest('hex')
      if (d11Readback.status !== 200 || d11ReadbackSha256 !== d11ExpectedSha256) stop('D11_STORAGE_READBACK_HASH_MISMATCH')
      const d11AnonRead = await fetch(`${url}/storage/v1/object/${d11Bucket}/${d11ObjectPath}`, {
        headers: { apikey: anonKey },
      })
      const d11AnonDenied = [400, 401, 403, 404].includes(d11AnonRead.status)
      if (!d11AnonDenied) stop('D11_STORAGE_ANON_NOT_DENIED')
      // Physical storage and external registry are distinct contracts. This private
      // disposable bucket has no grants to either ordinary authenticated actor.
      const rawMember=await realtimeMember.client.storage.from(d11Bucket).download(d11ObjectPath)
      const rawLeader=await leader.client.storage.from(d11Bucket).download(d11ObjectPath)
      const d11MemberReadDenied=Boolean(rawMember.error&&!rawMember.data)
      const d11LeaderReadDenied=Boolean(rawLeader.error&&!rawLeader.data)
      if(process.env.RC19_W4_BROWSER_GREP?.includes('D11')&&(!d11MemberReadDenied||!d11LeaderReadDenied))stop('D11_PRIVATE_STORAGE_AUTHENTICATED_READ_LEAK')

      // --- CALENDAR-STAFFING-01 fixture: open segmented shift for StaffingActionPanel approval, quota, candidate availability, and cancellation ---
      const staffingBrowserTitle = `RC19 staffing panel ${suffix.slice(0, 8)}`
      const staffingBrowserShiftId = await createShift(
        admin.client, service, brandIds[0], platformId,
        staffingBrowserTitle, '2099-12-06',
        [segment(1, '10:00', '12:00', 'host'), segment(2, '12:00', '14:00', 'support')],
        null, null,
        { startTime: '10:00', endTime: '14:00', requiredHostCount: 1, requiredSupportCount: 1, requiredTechnicalCount: 0 },
      )
      bindShiftAgency(staffingBrowserShiftId)
      const staffingSegs = await requireNoError(
        await service.from('shift_staffing_segments').select('id,segment_index').eq('shift_id', staffingBrowserShiftId).order('segment_index'),
        'STAFFING_BROWSER_SEGMENTS_FAILED',
      )
      const staffingK01 = staffingSegs.find(row => row.segment_index === 1)
      const staffingK02 = staffingSegs.find(row => row.segment_index === 2)
      if (!staffingK01?.id || !staffingK02?.id) stop('STAFFING_BROWSER_SEGMENTS_MISSING')
      const staffingSupportPending = await requireNoError(
        await realtimeMember.client.rpc('register_for_staffing_segment', {
          p_segment_id: staffingK02.id, p_role: 'support',
        }).single(),
        'STAFFING_BROWSER_SUPPORT_REGISTER_FAILED',
      )
      const staffingSupportCancelled = await requireNoError(
        await realtimeMember.client.rpc('cancel_own_shift_registration', {
          p_registration_id: staffingSupportPending.id,
          p_notes: 'Member self-cancellation before Host registration',
          p_expected_version: staffingSupportPending.version ?? 1,
        }).single(),
        'STAFFING_BROWSER_SUPPORT_CANCEL_FAILED',
      )
      if (staffingSupportCancelled?.status !== 'cancelled') stop('STAFFING_BROWSER_SUPPORT_CANCEL_MISMATCH')
      const staffingHostPending = await requireNoError(
        await realtimeMember.client.rpc('register_for_staffing_segment', {
          p_segment_id: staffingK01.id, p_role: 'host',
        }).single(),
        'STAFFING_BROWSER_HOST_REGISTER_FAILED',
      )
      if (staffingHostPending?.status !== 'pending') stop('STAFFING_BROWSER_HOST_PENDING_MISMATCH')

      const browserFixturePath = join(required('RUNNER_TEMP'), 'rc19-w4-browser-fixtures.json')
      const historyActors=JSON.parse(readDatabase(databaseContainer,`SELECT jsonb_object_agg(id,full_name)::text FROM public.business_users WHERE id IN (${[member.id,memberUnassigned.id,memberSupport.id].map(sqlLiteral).join(',')})`))
      const originalHistory=staffHistoryRows(databaseContainer,member.id)
      const replacementHistory=staffHistoryRows(databaseContainer,memberUnassigned.id)
      const supportHistory=staffHistoryRows(databaseContainer,memberSupport.id)
      if(process.env.RC19_W4_BROWSER_GREP?.includes('D08-DETAIL')&&(originalHistory.length!==2||replacementHistory.length!==0||!originalHistory.some(i=>i.id===incidentFixtures.pendingId)||!originalHistory.some(i=>i.id===d01Receipt?.incidentId&&i.replacement===memberUnassigned.id)||!supportHistory.some(i=>i.id===incidentFixtures.confirmedId&&i.late===7)))stop('D08_DETAIL_FIXTURE_MISMATCH')
      const browserFixtures = {
        schema: 'rc19-w4-browser-fixtures/v1', applicationSha: sha,
        runtimeMarker: marker, runtimeDatabaseContainer: databaseContainer,
        actors: {
          admin: { authUserId: admin.id, businessUserId: admin.id, role: 'admin' },
          leader: { authUserId: leader.id, businessUserId: leader.id, role: 'leader' },
          member: { authUserId: realtimeMember.id, businessUserId: realtimeMember.id, role: 'member' },
        },
        shiftA: browserShiftA, shiftABusinessDate: '2099-12-04', shiftB: browserShiftB,
        sourceRegistrationId: browserSourceRegistration.id,
        counterpartRegistrationId: browserCounterpartRegistration.id,
        counterpartId: memberBrowserCandidate.id,
        sourceSegmentId: browserSourceSegment.id,
        counterpartSegmentId: browserCounterpartSegment.id,
        conflictCandidateId: memberSupport.id, clearCandidateId: memberBrowserCandidate.id,
        reportId: browserSummaryFixture?.reportId ?? agencyFilterReportRows[0]?.reportId,
        periodId: randomUUID(),
        approvedSummaryRevision: browserSummaryFixture?.approvedRevisionVersion ?? 1,
        approvedSummaryContent: browserSummaryFixture?.contentA ?? 'Unused in targeted SWAP batch A',
        approvedSummaryRevisionB: browserSummaryFixture?.approvedRevisionBVersion ?? 2,
        approvedSummaryContentB: browserSummaryFixture?.contentB ?? 'Unused in targeted SWAP batch B',
        approvedSummaryRevisionIds: browserSummaryFixture
          ? [browserSummaryFixture.approvedRevisionId, browserSummaryFixture.approvedRevisionBId] : [],
        agencyFilterRows: agencyFilterReportRows.map(row => ({ reportId: row.reportId,
          shiftId: row.shiftId, agencyCode: row.agencyCode, brandId: row.brandId })),
        brandId: brandIds[0], agencyId: agencyIds.inScope, shiftId: scopedShiftId,
        pendingIncidentId: incidentFixtures.pendingId,
        confirmedIncidentId: incidentFixtures.confirmedId,
        workforceHostStaffId: member.id,
        workforceSupportStaffId: memberSupport.id,
        replacementStaffId: memberUnassigned.id,
        replacementReceiptId: d01Receipt?.replacementReceiptId ?? randomUUID(),
        d01BrowserReplacement: {
          shiftId: d01BrowserShiftId,
          businessDate: d01BusinessDate,
          segmentId: d01BrowserK02.id,
          originalRegistrationId: d01BrowserAssigned.id,
          originalStaffId: realtimeMember.id,
          replacementUserId: memberBrowserCandidate.id,
          expectedShiftVersion: d01BrowserPostVer.version,
          expectedRegistrationVersion: d01BrowserAssigned.version ?? 1,
          effectiveAt: d01BrowserK02.start_at,
          k01SegmentId: d01BrowserK01.id,
          k01RegistrationId: d01BrowserK01Assigned.id,
          k01StaffId: memberSupport.id,
          k01Version: d01BrowserK01Assigned.version ?? 1,
          k03SegmentId: d01BrowserK03.id,
          k03RegistrationId: d01BrowserK03Assigned.id,
          k03StaffId: leader.id,
          k03Version: d01BrowserK03Assigned.version ?? 1,
        },
        d02Attendance: {
          shiftId: d02ShiftId,
          businessDate: d02Clock.date,
          k01SegmentId: d02K01.id,
          k03SegmentId: d02K03.id,
          k01AssignmentId: d02K01Assign.id,
          k03AssignmentId: d02K03Assign.id,
          k01MemberId: realtimeMember.id,
          k03MemberId: memberBrowserCandidate.id,
          inWindowContextMatched: d02InWindowMatched,
          outsideWindowRejected: d02OutOfWindowRejected,
          missingPhotoRejected: d02MissingPhotoRejected,
          missingAssignmentRejected: d02MissingAssignmentRejected,
        },
        d08Detail: {
          original:{id:member.id,name:historyActors[member.id]},replacement:{id:memberUnassigned.id,name:historyActors[memberUnassigned.id]},support:{id:memberSupport.id,name:historyActors[memberSupport.id]},
          originalIds:originalHistory.map(i=>i.id).sort(),supportIds:supportHistory.map(i=>i.id).sort()
        },
        d04Manager: {shiftId:d04ManagerShift,businessDate:d04ManagerDate,assignmentId:managerAssignment.id,
          staffId:d04Host.id,segmentId:managerSegment.id,observedLocal:d04ManagerDate+'T12:05',neutralSnapshot:managerSnapshot},
        ...(d08ArrivalUi?{d08ArrivalUi}:{}),
        d04Overnight: {
          shiftId: d04OvernightShiftId,
          businessDate: '2099-11-30',
          period: '2099-11',
          technicalIncidentId: d04TechnicalIncidentId,
          technicalStaffId: leader.id,
        },
        d10Import: {
          importBatchId: d10Batch1.id,
          reimportBatchId: d10Batch2.id,
          shiftId: d10ImportRes.shift_id,
          sourceName: d10SourceName,
          shiftDate: d10ShiftDate,
          firstOutcome: d10ImportRes.outcome,
          reimportOutcome: d10ReimportRes.outcome,
        },
        d11Storage: {
          bucket: d11Bucket,
          objectPath: d11ObjectPath,
          sha256: d11ExpectedSha256,
          byteLength: d11Payload.byteLength,
          uploadStatus: d11Upload.status,
          readbackStatus: d11Readback.status,
          readbackSha256Match: d11ReadbackSha256 === d11ExpectedSha256,
          anonDenialStatus: d11AnonRead.status,
          anonReadDenied: d11AnonDenied,
          memberReadDenied:d11MemberReadDenied,
          leaderReadDenied:d11LeaderReadDenied,
        },
        staffingBrowser: {
          shiftId: staffingBrowserShiftId,
          title: staffingBrowserTitle,
          businessDate: '2099-12-06',
          k01SegmentId: staffingK01.id,
          k02SegmentId: staffingK02.id,
          pendingHostRegistrationId: staffingHostPending.id,
          cancelledSupportRegistrationId: staffingSupportCancelled.id,
          memberId: realtimeMember.id,
          candidateId: memberBrowserCandidate.id,
        },
        expectedState: {
          pass_swap_mutations_completed_before_browser: passSwapRevocationEvidence?.status === 'PASS',
          requester_membership: passSwapRevocationEvidence?.status === 'PASS'
            ? 'PASS/Swap revocation case passed with its own independent readback'
            : `PASS/Swap revocation case ${passSwapRevocationEvidence?.status ?? 'NOT RUN'}; browser actor is independent`,
          browser_member_membership: 'active and independent of PASS/Swap lifecycle',
          browser_member_registration: 'manually assigned to the isolated browser source segment',
          counterpart_registration: 'manually assigned to the isolated browser counterpart segment',
          immutable_external_summary_revisions: browserSummaryFixture
            ? [browserSummaryFixture.approvedRevisionVersion, browserSummaryFixture.approvedRevisionBVersion] : [],
          external_revision_postgres_readback: externalRevisionReadback,
          clear_candidate_membership: 'active and independently read back',
          independent_postgres_readback: browserFixtureReadback,
        },
        credentials_included: false,
      }
      if (Object.values(browserFixtures).some(value => value === '')) stop('BROWSER_FIXTURE_MAPPING_FAILED')
      writeFileSync(browserFixturePath, `${JSON.stringify(browserFixtures)}\n`, { mode: 0o600 })
      const browserReadbacks = {
        'BROWSER-AUTH-01': { role: 'member', status: 'passed', matches_expected: true,
          fixture_identity: { auth_user_id: browserFixtures.actors.member.authUserId,
            business_user_id: browserFixtures.actors.member.businessUserId },
          source: 'Same-run GoTrue getUser and canonical business_users auth_user_id readback for this exact actor.' },
        'CALENDAR-DETAIL-01': { role: 'member', status: 'passed', matches_expected: true,
          fixture_identity: { shift_id: browserFixtures.shiftA,
            staffing_segment_id: browserFixtures.sourceSegmentId,
            registration_id: browserFixtures.sourceRegistrationId },
          source: 'Same-run authenticated registration readback binds this actor to this exact shift and staffing segment.' },
        'SWAP-01': { role: 'member', status: 'passed', matches_expected: true,
          fixture_identity: { shift_id: browserFixtures.shiftA,
            staffing_segment_id: browserFixtures.sourceSegmentId,
            registration_id: browserFixtures.sourceRegistrationId },
          source: 'Same-run authenticated registration readback binds this actor to this exact shift and staffing segment.' },
        'SWAP-03': { role: 'member', status: 'passed', matches_expected: true,
          fixture_identity: { shift_id: browserFixtures.shiftA,
            conflict_candidate_id: browserFixtures.conflictCandidateId,
            clear_candidate_id: browserFixtures.clearCandidateId },
          source: 'Same-run business user schedule and membership readback verifies conflicting vs eligible candidate status.' },
        ...(caseResults.find(item => item.case_id === 'external-summary-approval-revisions-privacy-retry')?.status === 'PASS'
          ? { 'D07 & D09': { role: 'admin', status: 'passed', matches_expected: true,
            fixture_identity: { report_id: browserFixtures.reportId,
              approved_revision: browserFixtures.approvedSummaryRevision,
              approved_revision_b: browserFixtures.approvedSummaryRevisionB },
            source: 'Same-run immutable external revision RPC and PostgreSQL readback for this exact report and approved revision.' } }
          : {}),
        ...(caseResults.find(item => item.case_id === 'reports-agency-code-filter-rpc-matrix')?.status === 'PASS'
          ? { 'REPORT-WORKSPACE-01': { role: 'admin', status: 'passed', matches_expected: true,
            fixture_identity: { brand_id: brandIds[0], agency_codes: 'ada',
              report_ids: agencyFilterReportRows.filter(row => row.agencyCode === 'ada' && row.brandId === brandIds[0])
                .map(row => row.reportId).sort().join(','), total: 2 },
            source: 'Same-run authenticated RPC matrix and exact direct PostgreSQL readback for the ADA and Brand 1 report fixture set.' } }
          : {}),
      }
      if (process.env.RC19_W4_WAN_DISABLED_UAT === 'true') {
        wanDisabledUat = await runWanDisabledProbe({ credentials: browserCredentials, fixtures: browserFixtures,
          readDatabase: query => readDatabase(databaseContainer, query), applicationSha: sha, runtimeMarker: marker })
      }
      const wanOnly = process.env.RC19_W4_BROWSER_GREP === 'WAN_DISABLED_ONLY'
      if (wanOnly) {
        if (process.env.RC19_W4_WAN_DISABLED_UAT !== 'true') stop('WAN_ONLY_SELECTOR_REQUIRES_REVIEWED_MODE')
        // Keep earlier D browser evidence at its original run/SHA; do not re-run
        // it or synthesize a browser matrix PASS in this targeted retry.
        browserResult.blocker = 'WAN_ONLY_D_BROWSER_NOT_RERUN'
      } else {
        browserResult = await runBrowserAcceptance(browserCredentials, browserFixturePath, browserReadbacks, {
          databaseContainer,
          browserFixtures,
        })
      }
    } catch (error) {
      browserResult.blocker = typeof error?.message === 'string' && /^[A-Z0-9_]+$/u.test(error.message)
        ? error.message : 'BROWSER_ACCEPTANCE_BLOCKED'
      browserResult.status = 'BLOCKED'
    }
  } else if (process.env.RC19_W4_NEXT_BASE_URL?.trim()) {
    try {
      const appOrigin = parseLoopbackUrl(process.env.RC19_W4_NEXT_BASE_URL, 3000, 'NEXT_APP_URL_NOT_DISPOSABLE_LOOPBACK')
      const response = await fetch(`${appOrigin}/login`, { signal: AbortSignal.timeout(10000) })
      browserResult.app_ready = response.status === 200
      browserResult.readiness_http_status = response.status
    } catch { /* no browser request: readiness is recorded as unavailable */ }
  }
  const browserCase = {
    case_id: 'authenticated-browser', actor: 'Admin, Leader, Member',
    expected: 'Run Antigravity authenticated GoTrue browser workflows against the exact candidate Next.js runtime and retain each UI result.',
    actual: { http_status: browserResult.readiness_http_status, rpc_code: browserResult.blocker ?? (browserResult.passed ? 'PLAYWRIGHT_PASS' : browserResult.status) },
    database_readback: { status: 'not_asserted_by_browser_suite', matches_expected: false },
    negative_authorization: { tested: browserResult.ran, passed: browserResult.passed },
    browser_interaction: { performed: browserResult.ran && browserResult.interaction_count > 0,
      authenticated: browserResult.authenticated, interaction_count: browserResult.interaction_count,
      status: browserResult.status },
    evidence_scope: browserResult.ran
      ? 'Authenticated Playwright against exact local Next.js app and marked disposable runtime; DB evidence is separately reported by API cases.'
      : 'No browser evidence.',
    status: browserResult.status,
  }

  const originalD = [
    ['D01', 'atomic_staffing_replacement', 'full_segment_skip_emergency_replacement_atomic_receipt_history'],
    ['D02', 'attendance_segment_boundaries', 'partial_replacement_preserves_actual_attendance_and_payroll_intervals'],
    ['D03', 'workforce_reporting', 'distinguish_pass_reassignment_authorized_absence_and_confirmed_incidents'],
    ['D04', 'workforce_reporting', 'host_support_technical_overnight_business_month_unknown_minutes'],
    ['D05', 'brand_agency_authorization_boundaries', 'unauthorized_scope_segment_version_lock_concurrency_retry_denial'],
    ['D06', 'operational_notes_lifecycle', 'draft_save_switch_reload_relogin_resume_edit_version_conflict'],
    ['D07', 'report_revision_snapshots', 'saved_notes_preview_submit_readback_retry_correction_revision'],
    ['D08', 'workforce_reporting', 'employee_summary_unique_incident_pending_late_minutes_no_deduction'],
    ['D09', 'external_summary', 'history_note_and_external_report_privacy_authorization'],
    ['D10', 'import_staffing_updates', 'combined_import_reimport_replacement_attendance_actual_payroll_report_history'],
    ['D11', 'storage_authorization_upload_readback', 'authenticated_api_database_browser_migration_and_provider_evidence'],
  ].map(([case_id, area, criterion]) => {
    const { backendResult, browserCaseItem, status: resultStatus, scoped_case_evidence } =
      correlateOriginalDScopedEvidence(case_id, caseResults, browserResult.cases ?? browserResult.suiteCases ?? [])
    // Partial browser and backend cases do not cover the original complete criterion.
    return ({
    case_id, area, source_case_ids: [case_id], source_criteria: [{ id: case_id, criterion }],
    actor: { role: 'Admin, Leader, Member per original D case', scope_key: 'synthetic-disposable-runtime' },
    expected: { authorization: 'Original #190 role and scope rules; deny unauthorized and cross-scope actions.',
      result: `Demonstrate original ${case_id} criterion ${criterion} with authenticated API/UI behavior and independent persisted readback.` },
    actual: backendResult?.actual ?? { rpc_code: 'NOT_RUN' },
    database_readback: backendResult?.database_readback ?? { status: 'not_run', matches_expected: false },
    negative_authorization: backendResult?.negative_authorization ?? { tested: false, passed: false },
    browser_interaction: browserCaseItem ? {
      performed: browserCaseItem.browser_interaction?.performed === true,
      authenticated: browserCaseItem.browser_interaction?.authenticated === true,
      interaction_count: browserCaseItem.browser_interaction?.interaction_count ?? 0,
      status: browserCaseItem.browser_interaction?.status ?? 'NOT RUN',
    } : { performed: false, authenticated: false, status: 'NOT RUN' },
    scoped_case_evidence,
    status: resultStatus,
  })})
  const originalL = [
    ['L01', 'live_monitoring_authorization', 'save_link_db_readback_reload_other_account_stale_write'],
    ['L02', 'live_monitoring_authorization', 'publisher_consent_and_actual_video'],
    ['L03', 'live_monitoring_authorization', 'publisher_shift_a_b_a_continuity'],
    ['L04', 'live_monitoring_authorization', 'publisher_reports_navigation_continuity'],
    ['L05', 'live_monitoring_authorization', 'independent_admin_receives_changing_frames'],
    ['L06', 'live_monitoring_authorization', 'independent_leader_receives_changing_frames'],
    ['L07', 'live_monitoring_authorization', 'member_receives_only_permitted_shift_media'],
    ['L08', 'storage_authorization_upload_readback', 'anonymous_wrong_scope_and_direct_media_denial'],
    ['L09', 'live_monitoring_authorization', 'viewer_reload_reconnect_without_stopping_publisher'],
    ['L10', 'live_monitoring_authorization', 'concurrent_room_isolation_and_duplicate_publisher_guard'],
    ['L11', 'live_monitoring_authorization', 'publisher_stop_ends_viewer_and_releases_resources'],
    ['L12', 'live_monitoring_authorization', 'capture_browser_network_interruption_and_consent_restart'],
    ['L13', 'live_monitoring_authorization', 'token_expiry_revocation_logout_and_termination'],
    ['L14', 'live_monitoring_authorization', 'privacy_no_recording_and_audio_when_available'],
    ['L15', 'live_monitoring_authorization', 'live_reports_calendar_shift_obs_regression_and_resource_metrics'],
  ].map(([case_id, area, criterion]) => ({
    case_id, area, source_case_ids: [case_id], source_criteria: [{ id: case_id, criterion }],
    actor: { role: 'Admin, Leader, Member, publisher/viewer per original L case', scope_key: 'synthetic-disposable-runtime' },
    expected: { authorization: 'Only authorized authenticated users can publish or view within the approved scope.',
      result: `Demonstrate original #189 ${case_id} criterion ${criterion} with real media and sanitized runtime evidence.` },
    actual: { rpc_code: 'NOT_RUN' },
    database_readback: { status: 'not_run', matches_expected: false },
    negative_authorization: { tested: false, passed: false },
    browser_interaction: { performed: false, authenticated: false, status: 'NOT RUN' },
    status: 'not_run',
  }))

  const report = {
    schema,
    status: [...caseResults, browserCase].some(item => item.status === 'FAIL') ? 'FAIL' : 'BLOCKED',
    application_sha: sha,
    runtime_database_marker: marker,
    database_binding: { runtime_marker_match: true, application_target_match: true },
    next_app: { ready: browserResult.app_ready, readiness_http_status: browserResult.readiness_http_status,
      authenticated_browser: browserResult.ran && browserResult.authenticated },
    synthetic_users: {
      admin: { login: true, canonical_business_user_mapping: true,
        auth_user_id: admin.id, business_user_id: admin.id, role: 'admin' },
      leader: { login: true, canonical_business_user_mapping: true,
        auth_user_id: leader.id, business_user_id: leader.id, role: 'leader' },
      member: { login: true, canonical_business_user_mapping: true,
        auth_user_id: member.id, business_user_id: member.id, role: 'member' },
    },
    fixture_manifest: {
      schema: 'rc19-w4-synthetic-fixtures/v1',
      runtime_marker: marker,
      runtime_database_container: databaseContainer,
      actors: [
        { key: 'admin', auth_user_id: admin.id, business_user_id: admin.id, role: 'admin',
          brand_scope: 'Admin policy scope', agency_membership: 'Admin behavior unchanged by Agency fixture' },
        { key: 'leader_in_scope', auth_user_id: leader.id, business_user_id: leader.id, role: 'leader',
          brand_id: brandIds[0], agency_id: agencyIds.inScope, agency_membership: 'active' },
        { key: 'member_requester', auth_user_id: member.id, business_user_id: member.id, role: 'member',
          brand_id: brandIds[0], agency_id: agencyIds.inScope, agency_membership: 'active before replay revocation' },
        { key: 'member_realtime', auth_user_id: realtimeMember.id, business_user_id: realtimeMember.id, role: 'member',
          brand_id: brandIds[0], agency_id: agencyIds.inScope, agency_membership: 'active; independent of PASS/Swap revocation',
          shift_id: realtimeShiftId, registration_id: realtimeRegistration.id, database_scope_proof: true,
          negative_actor_key: 'leader_wrong_brand' },
        { key: 'member_support_submitter', auth_user_id: memberSupport.id, business_user_id: memberSupport.id,
          role: 'member', brand_id: brandIds[0], agency_id: agencyIds.inScope, agency_membership: 'active' },
        { key: 'member_clear_candidate', auth_user_id: memberUnassigned.id, business_user_id: memberUnassigned.id,
          role: 'member', brand_id: brandIds[0], agency_id: agencyIds.inScope, agency_membership: 'active', assignment: 'unassigned' },
        { key: 'leader_wrong_brand', auth_user_id: leaderOtherBrand.id, business_user_id: leaderOtherBrand.id,
          role: 'leader', brand_id: brandIds[1], agency_id: agencyIds.outOfScope, agency_membership: 'active' },
        { key: 'member_wrong_agency', auth_user_id: memberOutAgency.id, business_user_id: memberOutAgency.id,
          role: 'member', agency_id: agencyIds.outOfScope, agency_membership: 'active' },
        { key: 'leader_revoked_agency', auth_user_id: leaderRevoked.id, business_user_id: leaderRevoked.id,
          role: 'leader', brand_id: brandIds[0], agency_id: agencyIds.inScope, agency_membership: 'revoked' },
      ],
      browser_fixture_manifest: browserRequested ? {
        path: 'runner-temporary/rc19-w4-browser-fixtures.json',
        schema: 'rc19-w4-browser-fixtures/v1', runtime_marker: marker,
        member_actor_id: realtimeMember.id, shift_id: browserShiftA,
        staffing_segment_id: browserSourceSegment.id,
        report_id: externalSummaryFixtures[0]?.reportId ?? null,
      } : null,
      brands: [{ id: brandIds[0], scope: 'primary synthetic Brand' },
        { id: brandIds[1], scope: 'wrong-Brand denial' }],
      agencies: [{ id: agencyIds.inScope, scope: 'authorized synthetic Agency' },
        { id: agencyIds.outOfScope, scope: 'cross-Agency denial' }],
      shifts: [
        { id: scopedShiftId, brand_id: brandIds[0], agency_id: agencyIds.inScope, business_date: '2099-12-01' },
        { id: foreignShiftId, brand_id: brandIds[1], agency_id: agencyIds.outOfScope, business_date: '2099-12-02' },
        { id: d01ShiftId, brand_id: brandIds[0], agency_id: agencyIds.inScope, business_date: d01BusinessDate,
          purpose: 'D01 exact K02 atomic skip and replacement',
          segment_start_at: d01K02Segment.start_at, segment_end_at: d01K02Segment.end_at },
        { id: realtimeShiftId, brand_id: brandIds[0], agency_id: agencyIds.inScope, business_date: '2099-12-03',
          purpose: 'dedicated authenticated Realtime delivery and wrong-scope event denial' },
        { id: swapShiftId, brand_id: brandIds[0], agency_id: agencyIds.inScope, business_date: '2099-12-04',
          studio: 'RC19 synthetic swap studio',
          purpose: 'reciprocal exact-segment PASS/Swap exchange' },
        { id: swapConflictShiftId, brand_id: brandIds[0], agency_id: agencyIds.inScope, business_date: '2099-12-04',
          studio: 'RC19 synthetic conflict studio',
          purpose: 'approval-time candidate conflict invalidation' },
      ],
      staffing_segments: storedSegments.map(row => ({ id: row.id, shift_id: row.shift_id,
        segment_index: row.segment_index })),
      registrations: [
        ...assignments.map(row => ({ id: row.id, shift_id: row.shift_id,
          business_user_id: row.user_id, role: row.operational_role, staffing_segment_id: row.staffing_segment_id })),
        { id: realtimeRegistration.id, shift_id: realtimeRegistration.shift_id,
          business_user_id: realtimeRegistration.user_id, role: realtimeRegistration.operational_role,
          staffing_segment_id: realtimeRegistration.staffing_segment_id },
        ...swapAssignments.map(row => ({ id: row.id, shift_id: row.shift_id,
          business_user_id: row.user_id, role: row.operational_role, staffing_segment_id: row.staffing_segment_id })),
        { id: d01OriginalAssignment.id, shift_id: d01ShiftId, business_user_id: member.id,
          role: d01OriginalAssignment.operational_role, staffing_segment_id: d01OriginalAssignment.staffing_segment_id,
          status: d01Receipt ? 'removed_after_D01_replacement' : 'manually_assigned_before_D01_execution' },
        ...(d01Receipt ? [{ id: d01Receipt.replacementRegistrationId, shift_id: d01ShiftId,
          business_user_id: memberUnassigned.id, role: 'host', staffing_segment_id: d01K02Segment.id,
          status: 'manually_assigned_after_D01_replacement' }] : []),
      ],
      d01_atomic_replacement: {
        case_id: 'D01',
        segment_index: 2,
        original_actor: member.id,
        replacement_actor: memberUnassigned.id,
        receipt: d01Receipt,
      },
      pass_swap_candidates: {
        clear_replacement_candidate: memberUnassigned.id,
        candidate_initial_state: 'unassigned before business case execution',
        candidate_post_case_state: passSwapFixtures.length ? 'assigned by accepted PASS and approval-invalidation fixture' : 'unchanged by PASS/Swap case',
        same_actor_conflict: member.id,
        cross_agency_candidate: memberOutAgency.id,
        source_registration_id: assignments.find(row => row.user_id === member.id)?.id ?? null,
        schedule_overlap_candidate: swapConflictShiftId,
        schedule_overlap_status: passSwapFixtures.length ? 'APPROVAL_REVALIDATION_DENIED_AND_ROLLED_BACK' : 'NOT RUN',
        lifecycle: passSwapFixtures,
      },
      pass_swap_expiry: { status: 'BLOCKED', reason: 'Published RPC and swap_requests schema expose no expiry transition or expired state.' },
      workforce: { month: '2099-12', agency_id: agencyIds.inScope, brand_id: brandIds[0],
        expected: { total_incidents: 2, total_distinct_shifts: 1, total_distinct_staff: 2,
          pending_count: 1, confirmed_count: 1, confirmed_late_count: 1, verified_late_minutes_total: 7 } },
      external_summaries: externalSummaryFixtures,
      attendance_payroll: { status: 'NOT RUN',
        expected: 'No temporal Attendance or Payroll row was created or mutated by this fixture runner.' },
      required_environment_variable_names: [
        'RC19_W4_EXPECTED_APPLICATION_SHA', 'RC19_W4_RUNTIME_URL',
        'RC19_W4_RUNTIME_DATABASE_URL', 'RC19_W4_RUNTIME_DATABASE_MARKER',
        'RC19_W4_RUNTIME_DATABASE_CONTAINER', 'RC19_W4_RUNTIME_ANON_KEY',
        'RC19_W4_RUNTIME_SERVICE_ROLE_KEY', 'RC19_W4_SYNTHETIC_ADMIN_EMAIL',
        'RC19_W4_SYNTHETIC_ADMIN_PASSWORD', 'RC19_W4_SYNTHETIC_LEADER_EMAIL',
        'RC19_W4_SYNTHETIC_LEADER_PASSWORD', 'RC19_W4_SYNTHETIC_MEMBER_EMAIL',
        'RC19_W4_SYNTHETIC_MEMBER_PASSWORD', 'RC19_W4_RUN_BROWSER_UAT', 'RC19_W4_NEXT_BASE_URL',
      ],
      credentials_included: false,
      independent_database_readback: 'The runtime marker is bound to this report; service-role PostgreSQL readback targets RC19_W4_RUNTIME_DATABASE_CONTAINER in this disposable runtime.',
    },
    browser_uat: { requested: browserRequested, ran: browserResult.ran, passed: browserResult.passed,
      authenticated: browserResult.authenticated, interaction_count: browserResult.interaction_count,
      expected: browserResult.expected ?? 0, skipped: browserResult.skipped ?? 0,
      failed: browserResult.failed ?? 0, flaky: browserResult.flaky ?? 0,
      suite_passed: browserResult.suite_passed ?? false,
      status: browserResult.status, blocker: browserResult.blocker },
    browser_cases: browserResult.cases ?? [],
    wan_disabled_uat: wanDisabledUat,
    business_cases: [
      ...caseResults.map(item => ({
      case_id: item.case_id,
      area: item.case_id.startsWith('delta-d01-') ? 'atomic_staffing_replacement'
        : item.case_id.startsWith('agency-') ? 'brand_agency_authorization_boundaries'
        : (item.case_id.startsWith('workforce-') || item.case_id === 'delta-d03-d08-pass-swap-no-automatic-penalty' || item.case_id === 'delta-d03-classification-confirmed-nonpunitive') ? 'workforce_reporting'
          : item.case_id.startsWith('external-summary-') ? 'external_summary'
            : item.case_id.startsWith('operational-note-') ? 'operational_notes_lifecycle' : 'pass_swap_lifecycle',
      source_case_ids: item.case_id === 'delta-d01-atomic-skip-replacement' ? ['D01']
        : item.case_id === 'delta-d03-d08-pass-swap-no-automatic-penalty' ? ['D03','D08'] : [item.case_id],
      source_criteria: [{ id: item.case_id === 'delta-d01-atomic-skip-replacement' ? 'D01' : item.case_id,
        criterion: item.case_id === 'delta-d01-atomic-skip-replacement'
          ? 'full_segment_skip_emergency_replacement_atomic_receipt_history' : item.expected }],
      actor: { role: item.actor, scope_key: 'synthetic-disposable-runtime' },
      expected: { authorization: item.expected, result: item.expected },
      actual: item.actual,
      database_readback: item.database_readback,
      negative_authorization: item.negative_authorization,
      browser_interaction: { performed: false, authenticated: false, status: 'NOT RUN' },
      status: item.status.toLowerCase(),
      })),
      ...originalD,
      ...originalL,
      ...[
        ['calendar-shift-creation-fixture', 'calendar_shift_creation', 'shift fixture creation and canonical database readback'],
        ['segmented-staffing-fixture', 'segmented_staffing', 'exact segment fixtures and canonical registration readback'],
        ['shift-registration-fixture', 'shift_registration', 'authorized registration fixture and canonical identity readback'],
        ['temporal-payroll-runtime', 'temporal_payroll', 'Attendance and Payroll effective-time linkage and immutable actual hours'],
        ['report-revision-snapshot-api', 'report_revision_snapshots', 'approved External Summary immutable revision snapshot'],
      ].map(([case_id, area, criterion]) => ({
        case_id, area, source_case_ids: [case_id], source_criteria: [{ id: case_id, criterion }],
        actor: { role: 'Synthetic Admin, Leader, Member', scope_key: 'synthetic-disposable-runtime' },
        expected: { authorization: 'Use the active GoTrue actor and its approved role/scope.', result: criterion },
        actual: { rpc_code: 'NOT_RUN' }, database_readback: { status: 'not_run', matches_expected: false },
        negative_authorization: { tested: false, passed: false },
        browser_interaction: { performed: false, authenticated: false, status: 'NOT RUN' }, status: 'not_run',
      })),
    ],
    cases: [
      ...caseResults,
      ...passSwapSubcaseExpectations.map(([case_id, expected]) => passSwapSubcaseResults.find(item => item.case_id === case_id)
        ?? { case_id, actor: 'Synthetic requester/candidate/Leader per case', expected,
          actual: { rpc_code: 'NOT_RUN' }, database_readback: { status: 'not_run', matches_expected: false },
          negative_authorization: { tested: false, passed: false },
          evidence_scope: 'No case execution evidence.', status: 'NOT RUN' }),
      ...(browserResult.cases ?? []),
      ...[
        ['temporal-attendance-payroll', 'Attendance and actual-work temporal boundaries persist into Payroll without changing historical evidence.'],
        ['kao-184-parse-preview-confirm-readback', 'Synthetic KAO #184 input parses, previews, confirms and reads back through authorized APIs.'],
      ].map(([case_id, expected]) => ({ case_id, actor: 'Admin, Leader, Member as required', expected,
        actual: 'NOT RUN: executable API and persisted-readback flow is not implemented in this runner.',
        evidence_scope: 'No runtime case evidence.', status: 'NOT RUN' })),
      ...[
        'D01','D02','D03','D04','D05','D06','D07','D08','D09','D10','D11',
      ].map((case_id, index) => ({ case_id, actor: 'Original D-series actor per acceptance contract',
        expected: [
          'Full A skip to B emergency replacement on exact segment; atomic roster, incident and receipt; preserve A history and other segments.',
          'Partial replacement preserves A worked interval, evidence, approved actual and payroll references; B is separate with no overlap or double pay.',
          'Distinguish approved PASS/reassignment/authorized absence from confirmed skip/no-show/late; pending and missing-photo cases are not auto-violations.',
          'Late or absence without replacement covers Host/Support/Technical, overnight/business month and unknown minutes.',
          'Unauthorized, cross-Agency/Brand, wrong segment/actor, stale version and locked history deny; concurrency/retry create no duplicate or orphan.',
          'Draft note survives shift switch, reload/relogin, resume/edit and version conflict without loss or wrong-shift association.',
          'End-of-shift report uses saved notes, submit/readback/relogin/export snapshot; duplicate/retry/reopen/correction preserve prior revision.',
          'Monthly employee summary/drilldown counts incidents once; B unaffected; pending/rejected are not confirmed; verified late minutes do not auto-deduct.',
          'Employee history, notes and internal/external report visibility enforce authorization and privacy.',
          'Combined A+B+D import/reimport, replacement, attendance, actual approval, payroll, report/history preserve prior fingerprints and no automatic penalty.',
          'Actual authenticated Admin/Leader/Member API, DB and browser tests; migration/regression/type/lint/build evidence and exact SHA.',
        ][index], actual: 'NOT RUN: this D-series interaction and persisted-readback flow is not implemented in this runner.',
        evidence_scope: 'No runtime case evidence.', status: 'NOT RUN' })),
      ...[
        ['L01', 'save_link_db_readback_reload_other_account_stale_write'],
        ['L02', 'publisher_consent_and_actual_video'],
        ['L03', 'publisher_shift_a_b_a_continuity'],
        ['L04', 'publisher_reports_navigation_continuity'],
        ['L05', 'independent_admin_receives_changing_frames'],
        ['L06', 'independent_leader_receives_changing_frames'],
        ['L07', 'member_receives_only_permitted_shift_media'],
        ['L08', 'anonymous_wrong_scope_and_direct_media_denial'],
        ['L09', 'viewer_reload_reconnect_without_stopping_publisher'],
        ['L10', 'concurrent_room_isolation_and_duplicate_publisher_guard'],
        ['L11', 'publisher_stop_ends_viewer_and_releases_resources'],
        ['L12', 'capture_browser_network_interruption_and_consent_restart'],
        ['L13', 'token_expiry_revocation_logout_and_termination'],
        ['L14', 'privacy_no_recording_and_audio_when_available'],
        ['L15', 'live_reports_calendar_shift_obs_regression_and_resource_metrics'],
      ].map(([case_id, expected]) => ({ case_id, actor: 'Admin, Leader, Member, publisher/viewer as required',
        expected, actual: 'NOT RUN: current browser smoke assertions do not demonstrate the original live media criterion.',
        evidence_scope: 'No full live media/browser evidence.', status: 'NOT RUN' })),
      browserCase,
    ],
    fixtures: {
      authenticated_users: authUsers.length + 8,
      brands: brandIds.length,
      platforms: 1,
      parent_shifts: 6,
      staffing_segments: storedSegments.length,
      canonical_assignments: assignments.length + swapAssignments.length + 2 + (d01Receipt ? 1 : 0),
      wrong_brand_denied: true,
      unassigned_member_has_no_assignment: true,
      wrong_agency_denied: caseResults.some(item => item.case_id === 'agency-wrong-agency-denial' && item.status === 'PASS'),
      anonymous_denied: true,
      agency_membership_readback_rows: membershipRows.length,
    },
  }
  reconcileOriginalD06(report, { application_sha: sha, runtime_marker: marker })
  persistWorkflowEvidence(report)
  process.stdout.write(`${JSON.stringify(report)}\n`)
}

main().catch(error => {
  const code = typeof error?.message === 'string' && /^[A-Z0-9_]+$/u.test(error.message)
    ? error.message : 'APPLICATION_ACCEPTANCE_FAILED'
  process.stderr.write(`${code}\n`)
  process.exitCode = 1
})
