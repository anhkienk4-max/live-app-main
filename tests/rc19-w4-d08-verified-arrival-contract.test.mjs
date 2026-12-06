import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
const sql=readFileSync(new URL('../supabase/proposals/rc19-w4-d08-lateness/verified-arrival.sql',import.meta.url),'utf8')
const ui=readFileSync(new URL('../components/features/shifts/StandaloneIncidentPanel.tsx',import.meta.url),'utf8')
test('D08 verified arrival proposal uses the scoped manager, exact source, deadline and immutable revision',()=>{
  assert.match(sql,/private\.rc19_require_incident_manager\(p_shift_id\)/u)
  assert.match(sql,/v_actor=v_incident\.original_staff_id/u)
  assert.match(sql,/assignment_id=v_registration\.id AND staff_id=v_incident\.original_staff_id/u)
  assert.match(sql,/event_kind='check_in'/u)
  assert.match(sql,/v_arrival:=v_event\.recorded_at/u)
  assert.match(sql,/WHEN 'host' THEN 15 WHEN 'support' THEN 30 WHEN 'technical' THEN 30/u)
  assert.match(sql,/ceil\(extract\(epoch FROM \(v_arrival-v_deadline\)\)\/60\)/u)
  assert.match(sql,/INCIDENT_ARRIVAL_ON_TIME_RECLASSIFY/u)
  assert.match(sql,/INCIDENT_ARRIVAL_HANDOVER_REVIEW_REQUIRED/u)
  assert.match(sql,/INCIDENT_VERSION_CONFLICT/u)
  assert.match(sql,/IDEMPOTENCY_KEY_REUSED/u)
  assert.match(sql,/INSERT INTO private\.rc19_standalone_incident_revisions/u)
  assert.doesNotMatch(sql,/(?:UPDATE|INSERT INTO|DELETE FROM) public\.(?:shifts|shift_registrations|self_attendance_events|workforce_actual_segments|workforce_payroll_lines)\b/u)
  assert.match(ui,/data-testid="incident-arrival-source"/u)
  assert.match(ui,/sourcesCurrent/u)
})


test('D08 fixes unreachable scoped Leader without granting global Workforce access',()=>{
  assert.match(sql,/CREATE OR REPLACE FUNCTION private\.rc19_require_incident_manager/u)
  assert.match(sql,/v_permission='admin' AND NOT public\.rbac01_effective_permission\('workforce\.read'\)/u)
  assert.match(sql,/NOT public\.rbac01_effective_permission\('shifts\.assign_staff'\)/u)
  assert.match(sql,/NOT private\.rc19_has_leader_brand_scope\(v_shift\.brand_id,'shifts.manage'\)/u)
  assert.match(sql,/NOT private\.rc19_has_leader_brand_scope\(v_shift\.brand_id,'workforce.read'\)/u)
  assert.match(sql,/NOT private\.rc19_has_active_agency_membership\(v_actor,v_shift\.authoritative_agency_id\)/u)
  assert.doesNotMatch(sql,/(?:UPDATE|INSERT INTO|DELETE FROM) private\.rbac_permission_catalog/u)
})


test('canonical D08 preserves the historically reviewed proposal bytes and transaction boundary',()=>{
  const canonical=readFileSync(new URL('../supabase/migrations/20261206131000_rc19_w4_verified_arrival.sql',import.meta.url),'utf8')
  assert.equal(canonical,sql)
  assert.match(canonical,/^BEGIN;\n/u)
  assert.match(canonical,/COMMIT;\s*$/u)
})
