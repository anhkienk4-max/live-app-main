import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const handler = readFileSync(new URL('../lib/server/workforceActualHandler.ts', import.meta.url), 'utf8')
const migration = readFileSync(new URL('../supabase/migrations/20261129074442_rc19_w4_historical_replacement_actuals.sql', import.meta.url), 'utf8')

test('historical replacement actual requires completed shift and authenticated Admin receipt validation', () => {
  assert.match(handler, /shift\.data\.status === 'completed'/u)
  assert.match(handler, /createScopeClient\(request\)[\s\S]{0,250}historical_actual_registration_valid/u)
  assert.match(handler, /createScopeClient\(request\)[\s\S]{0,250}rc19_d1_historical_actual_assignment_valid/u)
  assert.match(handler, /WORKFORCE_SHIFT_NOT_COMPLETED/u)
  assert.match(handler, /WORKFORCE_HISTORICAL_ASSIGNMENT_NOT_AUTHORIZED/u)
  assert.match(handler, /WORKFORCE_HISTORICAL_ACTUAL_OVERLAP/u)
})

test('historical registration RPC binds immutable receipt, exact segment, actor role and handover', () => {
  assert.match(migration, /private\.require_shift_actor\(true\)/u)
  assert.match(migration, /private\.current_system_permission\(\) IS DISTINCT FROM 'admin'/u)
  assert.match(migration, /public\.rbac01_effective_permission\('shifts\.assign_staff'\)/u)
  assert.match(migration, /private\.can_read_shift\(p_shift_id\)/u)
  assert.match(migration, /old_registration\.id=p_assignment_id[\s\S]*?old_registration\.shift_id=shift\.id[\s\S]*?old_registration\.user_id=p_staff_id[\s\S]*?old_registration\.operational_role=p_operational_role[\s\S]*?old_registration\.status='removed'/u)
  assert.match(migration, /outgoing\.old_registration_id=old_registration\.id[\s\S]*?outgoing\.staffing_segment_id=segment\.id[\s\S]*?outgoing\.old_user_id=old_registration\.user_id[\s\S]*?outgoing\.operational_role=old_registration\.operational_role/u)
  assert.match(migration, /shift\.status='completed'[\s\S]*?p_actual_end_at <= outgoing\.effective_at/u)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.rc19_d1_historical_actual_registration_valid[^;]*FROM PUBLIC, anon, service_role/u)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.rc19_d1_historical_actual_registration_valid[^;]*TO authenticated/u)
  assert.match(migration, /pg_advisory_xact_lock[\s\S]*?WORKFORCE_HISTORICAL_ACTUAL_OVERLAP/u)
  assert.match(migration, /CREATE TRIGGER rc19_historical_actual_overlap_guard[\s\S]*?BEFORE INSERT OR UPDATE ON public\.workforce_actual_segments/u)
  assert.doesNotMatch(migration, /GRANT SELECT[^;]*rc19_shift_assignment_replacements/iu)
})
