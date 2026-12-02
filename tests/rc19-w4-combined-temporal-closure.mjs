import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { createClient } from '@supabase/supabase-js'
import { createAttendancePhotoReviewHandler } from '../lib/server/attendancePhotoReviewHandler.ts'

export const temporalClosureHash = createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex')
const digest = value => createHash('sha256').update(value).digest('hex')
const jsonRequest = (actor, body) => new Request('http://127.0.0.1/api/workforce/attendance-photo-review', {
  method: 'POST', headers: { Origin: 'http://127.0.0.1', Authorization: `Bearer ${actor.token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

// Extends the canonical Combined fixture. Auth/RPC/DB are real; only provider
// transport is the same explicitly synthetic adapter used by Combined. Never G11.
export async function executeGalleryTemporalClosure({ pool, marker, shift, segment, assignment, member,
  administrator, outsider, resolveUser, adapter, runtimeUrl, anonKey, awaitBoundary, stage, initialBoundaryWaitMs = 150_000 }) {
  assert.ok([150_000, 630_000].includes(initialBoundaryWaitMs), 'COMBINED_GALLERY_BOUNDARY_BUDGET_INVALID')
  assert.match(marker, /^RC19_W4_APPLICATION_\d+_\d+$/u)
  const url = new URL(runtimeUrl)
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(url.hostname))
  assert.equal(url.port, '55421')
  assert.equal((await pool.query('select marker from public.rc19_w4_application_runtime_probe where marker=$1', [marker])).rows.length, 1)
  const assigned = (await pool.query(`select user_id,shift_id,staffing_segment_id from public.shift_registrations where id=$1`, [assignment.id])).rows
  assert.deepEqual(assigned, [{ user_id: member.businessUserId, shift_id: shift.id, staffing_segment_id: segment.id }])
  const snapshot = async () => (await pool.query(`select
    (select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) from public.self_attendance_events e where e.assignment_id=$1) as events,
    (select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) from public.self_attendance_photo_evidence p where p.assignment_id=$1) as photos,
    (select count(*)::integer from public.workforce_actual_segments a where a.assignment_id=$1) as actual_count,
    (select count(*)::integer from public.workforce_payroll_lines l join public.workforce_actual_segments a on a.id=l.segment_id where a.assignment_id=$1) as payroll_count`, [assignment.id])).rows[0]
  const cases = [], requests = [], claimedAt = '2001-01-01T00:00:00.000Z'
  const exifDate = '2001:01:01 00:00:00'
  const photoBytes = async (event, correction = false) => sharp({ create: { width: 8, height: 8, channels: 3,
    background: correction ? '#2f7d44' : event === 'check_in' ? '#d46d14' : '#6b22ac' } })
    .jpeg().withExif({ IFD0: { DateTime: exifDate }, IFD2: { DateTimeOriginal: exifDate } }).toBuffer()
  const submit = async ({ actor = member, event, key, recover = false, correctionEventId = null }) => {
    const form = new FormData()
    for (const [k, v] of Object.entries({ shift_id: shift.id, role: 'technical', event_kind: event,
      assignment_id: assignment.id, request_id: key, captured_at: claimedAt, recorded_at: claimedAt, browser_clock: claimedAt })) form.set(k, v)
    if (recover) form.set('recover_only', 'true')
    else {
      const bytes = await photoBytes(event, Boolean(correctionEventId))
      assert.ok((await sharp(bytes).metadata()).exif, 'COMBINED_GALLERY_EXIF_FIXTURE_REQUIRED')
      form.set('capture_source', 'file_picker')
      form.set('file', new File([bytes], 'synthetic-gallery.jpg', { type: 'image/jpeg' }))
    }
    if (correctionEventId) form.set('correction_event_id', correctionEventId)
    const response = await adapter.post(new Request('http://127.0.0.1/api/workforce/self-attendance-photo', {
      method: 'POST', headers: { Origin: 'http://127.0.0.1', Authorization: `Bearer ${actor.token}` }, body: form,
    }))
    return { status: response.status, body: await response.json() }
  }
  stage('gallery_k03_real_clock_boundary')
  await awaitBoundary(Date.parse(segment.start_at) + 1000, Date.parse(segment.end_at), initialBoundaryWaitMs)
  const start = Date.parse(segment.start_at), actualEnd = start + 60_000
  const initial = await snapshot()
  assert.equal(initial.events.length, 0)
  assert.equal(initial.photos.length, 0)
  assert.equal(initial.actual_count, 0)
  assert.equal(initial.payroll_count, 0)
  const outsiderResult = await submit({ actor: outsider, event: 'check_in', key: randomUUID() })
  assert.equal(outsiderResult.status, 403, 'COMBINED_GALLERY_WRONG_ACTOR_DENIAL')
  assert.deepEqual(await snapshot(), initial)
  cases.push({ id: 'P14-WRONG-ACTOR', status: 'PASS', http_status: outsiderResult.status, postgres_unchanged: initial })

  for (const event of ['check_in', 'check_out']) {
    stage('gallery_' + event + '_failed_upload_and_retry')
    if (event === 'check_out') await awaitBoundary(start + 55_000, Date.parse(segment.end_at), 65_000)
    const beforeFailure = await snapshot(), fileCount = adapter.files.size
    adapter.failNextUpload()
    const failed = await submit({ event, key: randomUUID() })
    assert.equal(failed.status, 503, 'COMBINED_GALLERY_PROVIDER_FAULT_HTTP')
    assert.equal(failed.body.error.code, 'ATTENDANCE_PHOTO_UPLOAD_FAILED')
    assert.deepEqual(await snapshot(), beforeFailure, 'COMBINED_GALLERY_FAILED_UPLOAD_PERSISTED')
    assert.equal(adapter.files.size, fileCount, 'COMBINED_GALLERY_FAILED_UPLOAD_ORPHAN')
    cases.push({ id: 'P14-FAILED-' + event.toUpperCase(), status: 'PASS', http_status: failed.status, postgres_unchanged: beforeFailure })
    const key = randomUUID()
    const beforeClock = (await pool.query('select clock_timestamp() as instant')).rows[0].instant
    const accepted = await submit({ event, key })
    const afterClock = (await pool.query('select clock_timestamp() as instant')).rows[0].instant
    assert.equal(accepted.status, 200, 'COMBINED_GALLERY_ACCEPT_HTTP')
    const persisted = await snapshot(), storedEvent = persisted.events.find(e => e.request_id === key), photo = persisted.photos.find(p => p.request_id === key)
    assert.ok(storedEvent && photo, 'COMBINED_GALLERY_EVENT_RECEIPT_REQUIRED')
    assert.equal(storedEvent.staff_id, member.businessUserId)
    assert.equal(storedEvent.shift_id, shift.id)
    assert.equal(storedEvent.assignment_id, assignment.id)
    assert.equal(photo.capture_source, 'file_picker')
    assert.ok(Date.parse(storedEvent.recorded_at) >= Date.parse(beforeClock) && Date.parse(storedEvent.recorded_at) <= Date.parse(afterClock), 'COMBINED_GALLERY_SERVER_TIMESTAMP_BOUND')
    assert.ok(Date.parse(photo.created_at) <= Date.parse(storedEvent.recorded_at), 'COMBINED_GALLERY_RECEIPT_TIMESTAMP_ORDER')
    assert.notEqual(Date.parse(storedEvent.recorded_at), Date.parse(claimedAt), 'COMBINED_GALLERY_CLIENT_CLOCK_TRUSTED')
    assert.equal(accepted.body.event.event_id, storedEvent.id)
    const provider = adapter.files.get(photo.external_file_id)
    assert.ok(provider)
    assert.equal(provider.parentId, photo.external_parent_id)
    assert.equal(provider.bytes.length, photo.size_bytes)
    assert.equal(digest(provider.bytes), photo.checksum_sha256)
    assert.equal((await sharp(provider.bytes).metadata()).exif, undefined, 'COMBINED_GALLERY_EXIF_NOT_STRIPPED')
    const replay = await submit({ event, key, recover: true })
    assert.equal(replay.status, 200, 'COMBINED_GALLERY_RECOVERY_HTTP')
    assert.equal(replay.body.event.event_id, storedEvent.id)
    assert.equal(replay.body.event.replayed, true)
    assert.deepEqual(await snapshot(), persisted, 'COMBINED_GALLERY_RETRY_CHANGED_ACCEPTED_TIME')
    requests.push({ event_id: storedEvent.id, request_id: key, kind: event, recorded_at: storedEvent.recorded_at,
      receipt_created_at: photo.created_at, before_database_clock: beforeClock, after_database_clock: afterClock,
      provider_file_id: photo.external_file_id, provider_parent_id: photo.external_parent_id, checksum_sha256: photo.checksum_sha256 })
    cases.push({ id: 'P14-SERVER-' + event.toUpperCase(), status: 'PASS', assignment_id: assignment.id,
      accepted: requests.at(-1), rejected_client_clock: claimedAt, exif_removed: true, replayed: replay.body.event.replayed,
      independent_postgres_readback: persisted })
  }
  stage('gallery_review_correction_preserves_original_timestamp')
  const checkOut = requests.find(r => r.kind === 'check_out'), original = await snapshot()
  const premature = await submit({ event: 'check_out', key: randomUUID(), correctionEventId: checkOut.event_id })
  assert.equal(premature.status, 403, 'COMBINED_GALLERY_UNREQUESTED_CORRECTION_DENIED')
  assert.deepEqual(await snapshot(), original)
  const reviewHandler = createAttendancePhotoReviewHandler({ resolveUser, createClient: async () => administrator.client,
    createAdminClient: () => serviceUnused(), isEnabled: () => true })
  // POST uses the authenticated session RPC; the admin reader must never be
  // called here. Keep that dependency fail-closed rather than substitute data.
  function serviceUnused() { throw new Error('COMBINED_GALLERY_UNEXPECTED_REVIEW_ADMIN_READ') }
  const requestedBody = { event_id: checkOut.event_id, expected_version: 0, expected_evidence_revision: 1,
    decision: 'correction_requested', reason: 'Admin requests clearer synthetic gallery evidence, preserving original timestamp', idempotency_key: randomUUID() }
  const deniedReview = await reviewHandler.POST(jsonRequest(member, requestedBody))
  assert.equal(deniedReview.status, 403, 'COMBINED_GALLERY_MEMBER_REVIEW_DENIED')
  const requestedReview = await reviewHandler.POST(jsonRequest(administrator, requestedBody))
  assert.equal(requestedReview.status, 200, 'COMBINED_GALLERY_CORRECTION_REQUEST_FAILED')
  assert.deepEqual(await snapshot(), original)
  const correctionKey = randomUUID(), correction = await submit({ event: 'check_out', key: correctionKey, correctionEventId: checkOut.event_id })
  assert.equal(correction.status, 200, 'COMBINED_GALLERY_CORRECTION_COMMIT_FAILED')
  const revision = (await pool.query(`select to_jsonb(r) as revision from public.self_attendance_photo_evidence_revisions r
    where r.attendance_event_id=$1 order by r.revision`, [checkOut.event_id])).rows
  assert.equal(revision.length, 1)
  assert.equal(revision[0].revision.revision, 2)
  assert.equal(revision[0].revision.request_id, correctionKey)
  assert.equal(revision[0].revision.submitted_by, member.businessUserId)
  assert.deepEqual(await snapshot(), original, 'COMBINED_GALLERY_CORRECTION_REWROTE_ORIGINAL')
  const correctionReplay = await submit({ event: 'check_out', key: correctionKey, correctionEventId: checkOut.event_id })
  assert.equal(correctionReplay.status, 200, 'COMBINED_GALLERY_CORRECTION_REPLAY_HTTP')
  assert.equal(correctionReplay.body.correction.replayed, true)
  assert.deepEqual((await pool.query(`select to_jsonb(r) as revision from public.self_attendance_photo_evidence_revisions r
    where r.attendance_event_id=$1 order by r.revision`, [checkOut.event_id])).rows, revision)
  const approvedReview = await reviewHandler.POST(jsonRequest(administrator, { ...requestedBody,
    expected_version: 1, expected_evidence_revision: 2, decision: 'approved', idempotency_key: randomUUID(),
    reason: 'Independent Admin approves replacement gallery evidence with immutable original event' }))
  assert.equal(approvedReview.status, 200, 'COMBINED_GALLERY_FINAL_REVIEW_HTTP')
  const reviews = (await pool.query('select decision,reviewer_id,version,evidence_revision from public.self_attendance_photo_review_events where attendance_event_id=$1 order by version', [checkOut.event_id])).rows
  assert.deepEqual(reviews.map(r => [r.decision, r.version, r.evidence_revision]), [['correction_requested', 1, 1], ['approved', 2, 2]])
  assert.ok(reviews.every(r => r.reviewer_id === administrator.businessUserId))
  assert.deepEqual(await snapshot(), original)
  cases.push({ id: 'P14-CORRECTION-AUDIT', status: 'PASS', unrequested_http: premature.status, member_review_http: deniedReview.status,
    original_event_id: checkOut.event_id, original_timestamp: checkOut.recorded_at, revisions: revision, review_audit: reviews,
    before_sha256: digest(JSON.stringify(original)), after_sha256: digest(JSON.stringify(await snapshot())) })

  const fresh = createClient(runtimeUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const signedIn = await fresh.auth.signInWithPassword({ email: member.email, password: member.password })
  assert.ifError(signedIn.error)
  assert.equal(signedIn.data.user.id, member.authUserId)
  const own = await fresh.rpc('get_my_self_attendance', { p_shift_id: shift.id, p_limit: 100 })
  assert.ifError(own.error)
  for (const expected of requests) {
    const actual = own.data.find(e => e.event_id === expected.event_id)
    assert.ok(actual)
    assert.equal(Date.parse(actual.recorded_at), Date.parse(expected.recorded_at))
    assert.equal(actual.assignment_id, assignment.id)
  }
  const originalBeforeLogout=await member.client.auth.getUser(member.token)
  assert.ifError(originalBeforeLogout.error)
  assert.equal(originalBeforeLogout.data.user.id,member.authUserId)
  assert.ifError((await fresh.auth.signOut({scope:'local'})).error)
  const originalAfterLogout=await member.client.auth.getUser(member.token)
  assert.ifError(originalAfterLogout.error)
  assert.equal(originalAfterLogout.data.user.id,member.authUserId,'COMBINED_GALLERY_ORIGINAL_SESSION_AFTER_LOCAL_LOGOUT')
  const sessionContinuity={logout_scope:'local',before_auth_user_id:originalBeforeLogout.data.user.id,
    after_auth_user_id:originalAfterLogout.data.user.id,reauthenticated_auth_user_id:signedIn.data.user.id}
  await awaitBoundary(actualEnd, Date.parse(segment.end_at), 15_000)
  return { schema: 'rc19-w4-gallery-temporal-closure/v1', helper_sha256: temporalClosureHash, runtime_marker: marker,
    shift_id: shift.id, shift_business_date: shift.date, staffing_segment_id: segment.id, assignment_id: assignment.id,
    actor_business_user_id: member.businessUserId, actor_auth_user_id: member.authUserId,
    interval: { start_at: new Date(start).toISOString(), split_at: new Date(start + 30_000).toISOString(), end_at: new Date(actualEnd).toISOString() },
    cases, original_events: requests, reauthenticated_readback_count: requests.length, session_continuity:sessionContinuity, provider_scope: 'synthetic_adapter_not_G11', credentials_included: false }
}
