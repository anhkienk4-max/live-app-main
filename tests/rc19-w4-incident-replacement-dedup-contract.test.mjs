import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
const sql=readFileSync(new URL('../supabase/migrations/20261130120000_rc19_w4_incident_replacement_dedup.sql',import.meta.url),'utf8')
test('D05 preserves one canonical incident and original review history',()=>{
  assert.match(sql,/CREATE UNIQUE INDEX rc19_incident_assignment_violation_family_unique/u)
  assert.match(sql,/INCIDENT_RECONCILIATION_REQUIRED/u)
  assert.match(sql,/replacement_receipt_id=v_receipt.id,\s*version=version\+1/u)
  assert.match(sql,/'link_replacement',btrim\(p_reason\),to_jsonb\(v_incident\)/u)
  assert.match(sql,/BEFORE INSERT ON public\.rc19_shift_assignment_replacements/u)
  assert.match(sql,/a\.actual_end_at>NEW\.effective_at/u)
  assert.match(sql,/p\.status='locked'/u)
  assert.match(sql,/REPLACEMENT_APPROVED_HISTORY_CONFLICT/u)
  assert.match(sql,/deleted_at IS NULL AND archived_at IS NULL FOR UPDATE/u)
})
