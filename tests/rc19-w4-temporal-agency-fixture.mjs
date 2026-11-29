import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'

// Synthetic fixture provisioning only. Do not use for real Agency backfills.
// Mirror the reviewed application acceptance runner's canonical membership setup.
export function seedTemporalAgencyFixture({ databaseContainer, marker, shiftId, brandId, shiftDate, actorIds }) {
  assert.match(databaseContainer, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u)
  assert.match(marker, /^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u)
  const url = new URL(process.env.RC19_W4_RUNTIME_DATABASE_URL ?? '')
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(url.hostname))
  assert.equal(url.port, '55432')
  assert.equal(url.pathname, '/postgres')
  assert.equal(url.username, 'postgres')
  assert.ok(url.password)
  assert.match(shiftId, /^[A-Za-z0-9_-]{1,120}$/u)
  assert.match(brandId, /^brand_tpay_[a-f0-9]{20}$/u)
  assert.match(shiftDate, /^\d{4}-\d{2}-\d{2}$/u)
  assert.ok(actorIds.length >= 2 && new Set(actorIds).size === actorIds.length)
  for (const id of actorIds) assert.match(id, /^tpay_[a-f0-9]{24}$/u)
  const agencyId = randomUUID()
  const source = 'rc19-disposable-temporal-fixture'
  const agencyKey = 'synthetic-' + agencyId
  const effectiveFrom = new Date(Date.parse(shiftDate + 'T00:00:00+07:00') - 86400000).toISOString()
  const hash = value => createHash('sha256').update(value).digest('hex')
  const q = value => "'" + value.replaceAll("'", "''") + "'"
  const ids = actorIds.map(q).join(',')
  const sql = [
    'BEGIN',
    `DO $$ BEGIN
      IF current_database() <> 'postgres' OR current_setting('server_version_num')::int / 10000 <> 17 OR
        NOT EXISTS (SELECT 1 FROM public.rc19_w4_application_runtime_probe WHERE marker=${q(marker)})
      THEN RAISE EXCEPTION 'TEMPORAL_FIXTURE_RUNTIME_MISMATCH'; END IF;
      IF (SELECT count(*) FROM public.business_users WHERE id IN (${ids}) AND status='active' AND account_status='active') <> ${actorIds.length}
      THEN RAISE EXCEPTION 'TEMPORAL_FIXTURE_ACTOR_MISMATCH'; END IF;
      IF (SELECT count(*) FROM public.shifts WHERE id=${q(shiftId)} AND brand_id=${q(brandId)}) <> 1
      THEN RAISE EXCEPTION 'TEMPORAL_FIXTURE_SHIFT_MISMATCH'; END IF;
      END $$`,
    `INSERT INTO private.rc19_agencies (id,source_system,authoritative_key,display_name,source_version,source_snapshot_sha256)
       VALUES (${q(agencyId)},${q(source)},${q(agencyKey)},'Synthetic Temporal Payroll Agency',${q(marker)},${q(hash(marker + agencyKey))})`,
    `UPDATE public.shifts SET authoritative_agency_id=${q(agencyId)} WHERE id=${q(shiftId)} AND brand_id=${q(brandId)}`,
    ...actorIds.map(id => `INSERT INTO private.rc19_business_user_agency_memberships
       (business_user_id,agency_id,effective_from,status,source_system,source_user_key,source_agency_key,source_record_key,source_version,source_snapshot_sha256)
       VALUES (${q(id)},${q(agencyId)},${q(effectiveFrom)},'active',${q(source)},${q(id)},${q(agencyKey)},${q(marker + ':' + agencyId + ':' + id)},${q(marker)},${q(hash(marker + agencyId + id))})`),
    `DO $$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM public.shifts WHERE id=${q(shiftId)} AND authoritative_agency_id=${q(agencyId)})
       OR (SELECT count(*) FROM private.rc19_business_user_agency_memberships WHERE business_user_id IN (${ids}) AND agency_id=${q(agencyId)} AND status='active' AND effective_from<=statement_timestamp() AND effective_until IS NULL) <> ${actorIds.length}
       THEN RAISE EXCEPTION 'TEMPORAL_FIXTURE_AGENCY_READBACK_MISMATCH'; END IF;
       END $$`,
    'COMMIT',
  ].join(';\n') + ';'
  execFileSync('docker', ['exec', '-i', databaseContainer, 'psql', '-X', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], {
    input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000,
  })
  return agencyId
}

// Attendance events are append-only and are not writable through service_role.
// This provisions synthetic receipts and events only in the marked job-local runtime.
export async function seedTemporalAttendanceFixture({ service, databaseContainer, marker, shiftId, staffId, assignmentId, start, end, role = 'technical' }) {
  assert.match(databaseContainer, /^supabase_db_rc19-w4-[0-9]+-[0-9]+$/u)
  assert.match(marker, /^RC19_W4_APPLICATION_[0-9]+_[0-9]+$/u)
  const url = new URL(process.env.RC19_W4_RUNTIME_DATABASE_URL ?? '')
  assert.ok(['127.0.0.1', 'localhost', '::1'].includes(url.hostname))
  assert.equal(url.port, '55432')
  assert.equal(url.pathname, '/postgres')
  assert.equal(url.username, 'postgres')
  assert.ok(url.password)
  for (const id of [shiftId, staffId, assignmentId]) assert.match(id, /^[A-Za-z0-9_-]{1,120}$/u)
  assert.ok(['host', 'support', 'technical'].includes(role), 'TEMPORAL_ATTENDANCE_ROLE_INVALID')
  for (const instant of [start, end]) assert.equal(new Date(instant).toISOString(), instant)
  const verified = execFileSync('docker', ['exec', '-i', databaseContainer, 'psql', '-X', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], {
    input: `SELECT count(*) FROM public.rc19_w4_application_runtime_probe WHERE marker='${marker}' AND current_database()='postgres' AND current_setting('server_version_num')::int / 10000=17 AND EXISTS (SELECT 1 FROM public.shift_registrations WHERE id='${assignmentId}' AND shift_id='${shiftId}' AND user_id='${staffId}' AND operational_role='${role}');`,
    encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000,
  }).trim()
  assert.equal(verified, '1', 'TEMPORAL_ATTENDANCE_RUNTIME_MISMATCH')
  const restProbe = await service.from('rc19_w4_application_runtime_probe').select('marker').eq('marker', marker)
  assert.ifError(restProbe.error)
  assert.equal(restProbe.data?.length, 1, 'TEMPORAL_ATTENDANCE_POSTGREST_IDENTITY_MISMATCH')
  const events = [{ event_kind: 'check_in', request_id: randomUUID(), recorded_at: start },
    { event_kind: 'check_out', request_id: randomUUID(), recorded_at: end }]
  const checksum = createHash('sha256').update(`synthetic attendance ${marker} ${assignmentId}`).digest('hex')
  const photos = await service.from('self_attendance_photo_evidence').insert(events.map(event => ({
    request_id: event.request_id, shift_id: shiftId, staff_id: staffId, assignment_id: assignmentId,
    operational_role: role, event_kind: event.event_kind, provider: 'google_drive',
    external_file_id: `synthetic-${event.request_id}`, external_parent_id: `synthetic-${marker}`,
    file_name: `synthetic-${event.event_kind}.jpg`, mime_type: 'image/jpeg', size_bytes: 1,
    checksum_sha256: checksum, shift_context: { synthetic_fixture: true }, capture_source: 'camera',
  }))).select('id')
  assert.ifError(photos.error)
  assert.equal(photos.data?.length, 2, 'TEMPORAL_SYNTHETIC_PHOTO_RECEIPT_COUNT')
  const q = value => "'" + value.replaceAll("'", "''") + "'"
  const sql = [`BEGIN`, `DO $$ BEGIN
    IF current_database() <> 'postgres' OR current_setting('server_version_num')::int / 10000 <> 17 OR
      NOT EXISTS (SELECT 1 FROM public.rc19_w4_application_runtime_probe WHERE marker=${q(marker)}) OR
      NOT EXISTS (SELECT 1 FROM public.shift_registrations WHERE id=${q(assignmentId)}
        AND shift_id=${q(shiftId)} AND user_id=${q(staffId)} AND operational_role=${q(role)})
    THEN RAISE EXCEPTION 'TEMPORAL_ATTENDANCE_RUNTIME_OR_ASSIGNMENT_MISMATCH'; END IF;
    END $$`, ...events.map(event => `INSERT INTO public.self_attendance_events
      (request_id,shift_id,staff_id,assignment_id,operational_role,event_kind,recorded_at,verification_status,evidence_note)
      VALUES (${q(event.request_id)},${q(shiftId)},${q(staffId)},${q(assignmentId)},${q(role)},
        ${q(event.event_kind)},${q(event.recorded_at)},'pending_verification','Synthetic disposable fixture')`), 'COMMIT'].join(';\n') + ';'
  execFileSync('docker', ['exec', '-i', databaseContainer, 'psql', '-X', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atq'], {
    input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 30000,
  })
  return { events, checksum }
}
