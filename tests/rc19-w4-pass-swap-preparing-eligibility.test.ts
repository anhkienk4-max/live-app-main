import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const migration = readFileSync(
  new URL('../supabase/migrations/20261201120000_rc19_w4_pass_swap_preparing_eligibility.sql', import.meta.url),
  'utf8',
)

test('pre-start scheduled and preparing states use actual start time in every PASS/Exchange RPC path', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.get_swap_exchange_candidates_v2/)
  assert.match(migration, /shift\.status IN \('scheduled', 'preparing'\)[\s\S]*?shift\.start_at > statement_timestamp\(\)/)
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.check_shift_swap_conflict/)
  assert.match(migration, /v_source_shift\.status NOT IN \('scheduled', 'preparing'\)[\s\S]*?v_source_shift\.start_at <= statement_timestamp\(\)/)
  assert.match(migration, /v_target_shift\.status NOT IN \('scheduled', 'preparing'\)[\s\S]*?v_target_shift\.start_at <= statement_timestamp\(\)/)
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.create_shift_swap_request/i)
  assert.match(migration, /source_shift\.status not in \('scheduled', 'preparing'\)[\s\S]*?source_shift\.start_at <= statement_timestamp\(\)/)
  assert.match(migration, /target_shift\.status not in \('scheduled', 'preparing'\)[\s\S]*?target_shift\.start_at <= statement_timestamp\(\)/)
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.approve_shift_swap_request/i)
  assert.match(migration, /source_shift\.status not in \('scheduled', 'preparing'\)[\s\S]*?target_shift\.status not in \('scheduled', 'preparing'\)[\s\S]*?source_shift\.start_at <= now_at/)
})

test('forward RPC retains approved timing, segment checks, receipt grants, and no broader execution rights', () => {
  assert.match(migration, /DAILY_PASS_DEADLINE_EXCEEDED/)
  assert.match(migration, /CAMPAIGN_PASS_DEADLINE_EXCEEDED/)
  assert.match(migration, /CAMPAIGN_PASS_APPROVAL_DEADLINE_EXCEEDED/)
  assert.match(migration, /EXCHANGE_DURING_LIVE_NOT_ALLOWED/)
  assert.match(migration, /rc19_swap_assignment_range/)
  assert.match(migration, /rc19_assert_swap_agency_scope/)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.approve_shift_swap_request\(text,text\)[\s\S]*?FROM PUBLIC, anon, authenticated, service_role/)
  assert.match(migration, /NOT has_function_privilege\('authenticated', 'public\.shift_swap_operation_v1\(text,text,jsonb,uuid\)', 'EXECUTE'\)/)
  assert.match(migration, /W4_SEGMENT_SWAP_RPC_PRIVILEGE_CHECK_FAILED/)
  assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION public\.approve_shift_swap_request\(text,text\)[\s\S]*?TO authenticated/)
})

test('all nine retired mutation overloads remain non-executable and receipt entrypoint remains authoritative', () => {
  const retired = [
    "create_shift_swap_request(text,text,text,text,text,text,text)",
    "approve_shift_swap_request(text,text)",
    "approve_shift_swap_request(text,text,integer)",
    "respond_shift_swap_request(text,text,text)",
    "respond_shift_swap_request(text,text,text,integer)",
    "reject_shift_swap_request(text,text)",
    "reject_shift_swap_request(text,text,integer)",
    "cancel_own_shift_swap_request(text,text)",
    "cancel_own_shift_swap_request(text,text,integer)"
  ]
  for (const signature of retired) {
    assert.ok(migration.includes('REVOKE ALL ON FUNCTION public.' + signature + ' FROM PUBLIC, anon, authenticated, service_role;'), signature)
    assert.ok(!migration.includes('GRANT EXECUTE ON FUNCTION public.' + signature), signature)
    assert.ok(migration.includes("'public." + signature + "'"), signature)
  }
  assert.match(migration, /WHERE has_function_privilege\(client\.role_name, retired\.signature, 'EXECUTE'\)/)
})
