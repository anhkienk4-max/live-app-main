import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
const sql = readFileSync(new URL('../supabase/migrations/20261130110000_rc19_w4_standalone_incident_workflow.sql', import.meta.url), 'utf8')
test('standalone incident write is scoped, versioned and independent of payroll', () => {
  assert.match(sql, /auth\.uid\(\) IS NULL/u)
  assert.match(sql, /private\.rc19_has_leader_brand_scope\(v_shift\.brand_id,'shifts.manage'\)/u)
  assert.match(sql, /private\.rc19_has_active_agency_membership\(v_actor,v_shift\.authoritative_agency_id\)/u)
  assert.match(sql, /WHERE id=p_registration_id AND shift_id=p_shift_id FOR UPDATE/u)
  assert.match(sql, /INCIDENT_VERSION_CONFLICT/u)
  assert.match(sql, /IDEMPOTENCY_KEY_REUSED/u)
  assert.match(sql, /INCIDENT_NOTE_LINK_IMMUTABLE/u)
  assert.match(sql, /v_registration\.operational_role,v_shift\.date,p_incident_type,'pending'/u)
  assert.match(sql, /verified_late_minutes=NULL/u)
  assert.doesNotMatch(sql, /(?:UPDATE|INSERT INTO|DELETE FROM) public\.(?:shifts|shift_registrations|self_attendance_events|workforce_actual_segments|workforce_payroll_lines)\b/u)
})
