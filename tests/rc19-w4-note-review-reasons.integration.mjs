import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { createTemporalApprovalFixture } from './rc19-w4-temporal-approval-fixture.mjs'

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const requireData = (result, code) => {
  assert.ifError(result.error && new Error(code + ':' + result.error.code))
  assert.ok(result.data, code + ':EMPTY')
  return result.data
}

test('D07 supplement: authenticated note correction/rejection reasons preserve immutable content and receipts', async () => {
  const fixture = await createTemporalApprovalFixture()
  const { pool, member, other, administrator, shift, staffingSegment, shiftDate } = fixture
  let noteId, stage = 'draft_setup', before, after, failure
  const operations = [], negatives = []
  const snapshot = async () => noteId ? (await pool.query(`select
    (select to_jsonb(n) from public.shift_operational_notes n where n.id=$1) as note,
    (select coalesce(jsonb_agg(to_jsonb(r) order by r.version),'[]'::jsonb) from public.shift_operational_note_revisions r where r.note_id=$1) as revisions,
    (select coalesce(jsonb_agg(to_jsonb(r) order by r.actor_id,r.idempotency_key),'[]'::jsonb) from private.rc19_shift_note_idempotency r where r.note_id=$1) as receipts`, [noteId])).rows[0] : null
  const call = async (actor, action, version, key, content = null, draft = false) => {
    const result = await actor.client.rpc('mutate_shift_operational_note_v1', {
      p_action: action, p_note_id: noteId ?? null, p_expected_version: version, p_idempotency_key: key,
      p_shift_id: draft ? shift.id : null, p_business_date: draft ? shiftDate : null,
      p_category: draft ? 'normal' : null, p_note: content, p_actual_event_time: null,
      p_affected_role: draft ? 'technical' : null, p_affected_user_id: draft ? member.businessUserId : null,
      p_staffing_segment_id: draft ? staffingSegment.id : null, p_canonical_incident_id: null,
    })
    operations.push({ action, actor_id: actor.businessUserId, auth_user_id: actor.authUserId,
      key, expected_version: version, sqlstate: result.error?.code ?? null,
      rpc_error_code: /^[A-Z0-9_]{3,160}$/u.test(result.error?.message ?? '') ? result.error.message : null,
      response: result.data ?? null, content_sha256: content === null ? null : digest(content) })
    return result
  }
  try {
    const created = requireData(await call(member, 'save_draft', null, randomUUID(), 'Original technical operational note', true), 'NOTE_REVIEW_DRAFT')
    noteId = created.note.id
    assert.equal(created.note.version, 1)
    const submitted = requireData(await call(member, 'submit', 1, randomUUID()), 'NOTE_REVIEW_SUBMIT')
    assert.equal(submitted.note.workflow_state, 'submitted')
    before = await snapshot()
    assert.equal(before.revisions.length, 2)
    stage = 'request_correction_with_reason'
    const correctionKey = randomUUID(), correctionReason = 'Clarify the observed technical event; do not replace the author content'
    const corrected = requireData(await call(administrator, 'request_correction', 2, correctionKey, correctionReason), 'NOTE_REVIEW_CORRECTION')
    assert.equal(corrected.note.workflow_state, 'correction_requested')
    assert.equal(corrected.note.version, 3)
    after = await snapshot()
    assert.equal(after.note.note, before.note.note)
    assert.deepEqual(after.revisions.slice(0, 2), before.revisions)
    assert.equal(after.revisions[2].snapshot.review_reason, correctionReason)
    assert.equal(after.receipts.find(r => r.idempotency_key === correctionKey).request_payload.note, correctionReason)
    const replay = requireData(await call(administrator, 'request_correction', 2, correctionKey, correctionReason), 'NOTE_REVIEW_REPLAY')
    assert.equal(replay.replayed, true)
    assert.deepEqual(await snapshot(), after)
    stage = 'review_reason_and_actor_binding'
    const changed = await call(administrator, 'request_correction', 2, correctionKey, 'Changed reason')
    assert.equal(changed.error?.code, '23505')
    assert.deepEqual(await snapshot(), after)
    negatives.push({ id: 'CHANGED_REASON_SAME_KEY', sqlstate: changed.error.code, postgres_unchanged: true })
    const unauthorized = await call(other, 'request_correction', 3, randomUUID(), correctionReason)
    assert.equal(unauthorized.error?.code, '42501')
    assert.deepEqual(await snapshot(), after)
    negatives.push({ id: 'MEMBER_REVIEW_DENIAL', actor_id: other.businessUserId, sqlstate: unauthorized.error.code, postgres_unchanged: true })
    stage = 'author_correction_and_rejection'
    const resubmitted = requireData(await call(member, 'save_draft', 3, randomUUID(), 'Author corrected technical operational note', true), 'NOTE_REVIEW_RESUBMIT')
    assert.equal(resubmitted.note.workflow_state, 'submitted')
    assert.equal(resubmitted.note.version, 4)
    const priorRejection = await snapshot(), rejectionReason = 'Correction remains unsupported by the supplied evidence'
    const rejected = requireData(await call(administrator, 'reject', 4, randomUUID(), rejectionReason), 'NOTE_REVIEW_REJECT')
    assert.equal(rejected.note.workflow_state, 'rejected')
    assert.equal(rejected.note.version, 5)
    after = await snapshot()
    assert.deepEqual(after.revisions.slice(0, 4), priorRejection.revisions)
    assert.equal(after.note.note, resubmitted.note.note)
    assert.equal(after.revisions[4].snapshot.review_reason, rejectionReason)
    stage = 'terminal_state_and_transition_only_guards'
    const terminal = await call(member, 'save_draft', 5, randomUUID(), 'Must not reopen rejected note', true)
    assert.equal(terminal.error?.code, '55000')
    const transition = await call(administrator, 'approve', 5, randomUUID(), 'Must not edit through approval')
    assert.equal(transition.error?.code, '22023')
    assert.deepEqual(await snapshot(), after)
    negatives.push({ id: 'TERMINAL_EDIT_DENIAL', sqlstate: terminal.error.code, postgres_unchanged: true },
      { id: 'APPROVAL_CONTENT_DENIAL', sqlstate: transition.error.code, postgres_unchanged: true })
    assert.equal(after.revisions.length, 5)
    assert.equal(after.receipts.length, 5)
    const visible = requireData(await member.client.from('shift_operational_notes').select('id,version,workflow_state,note').eq('id', noteId).single(), 'NOTE_REVIEW_AUTHOR_RLS_READ')
    assert.equal(visible.version, after.note.version)
    assert.equal(visible.workflow_state, 'rejected')
    assert.equal(visible.note, after.note.note)
  } catch (error) { failure = error; console.error('NOTE_REVIEW_FAILURE_STAGE=' + stage); throw error }
  finally {
    const persisted = await snapshot()
    mkdirSync(fixture.evidenceDir, { recursive: true })
    writeFileSync(join(fixture.evidenceDir, 'rc19-w4-note-review-' + fixture.marker + '.json'), JSON.stringify({
      schema: 'rc19-w4-note-review-reasons/v1', status: failure ? 'FAIL' : 'SCOPED_PASS',
      application_sha: fixture.actualApplicationSha, runtime_marker: fixture.marker,
      module_sha256: createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex'), fixture_sha256: fixture.fixture_sha256,
      fixture: { shift_id: shift.id, registration_id: fixture.assignment.id, staffing_segment_id: staffingSegment.id, note_id: noteId ?? null },
      failure_stage: failure ? stage : null, operations, negatives, postgres_readback: persisted,
      original_revision_fingerprint: before ? digest(before.revisions) : null,
      original_revision_fingerprint_after: persisted && before ? digest(persisted.revisions.slice(0, before.revisions.length)) : null,
      full_D07: false, full_06_03: false, credentials_included: false,
    }, null, 2) + '\n', { flag: 'wx' })
    await pool.end()
  }
})
