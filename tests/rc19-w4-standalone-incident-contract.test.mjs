import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  extractStandaloneIncidentErrorCode,
  mapStandaloneIncidentError,
} from '@/lib/services/standaloneIncidentService'

const sql = readFileSync(new URL('../supabase/migrations/20261130110000_rc19_w4_standalone_incident_workflow.sql', import.meta.url), 'utf8')
const workforcePanelSource = readFileSync(new URL('../components/features/workforce/WorkforceIncidentSummaryPanel.tsx', import.meta.url), 'utf8')
const standalonePanelSource = readFileSync(new URL('../components/features/shifts/StandaloneIncidentPanel.tsx', import.meta.url), 'utf8')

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

test('extractStandaloneIncidentErrorCode preserves domain errors behind PostgREST P0001 and maps actionable messages', () => {
  assert.equal(
    extractStandaloneIncidentErrorCode({ code: 'P0001', message: 'INCIDENT_VERSION_CONFLICT' }, 'FALLBACK'),
    'INCIDENT_VERSION_CONFLICT',
  )
  assert.equal(
    extractStandaloneIncidentErrorCode({ code: '42501', message: 'permission denied' }, 'FALLBACK'),
    '42501',
  )
  assert.match(mapStandaloneIncidentError(new Error('INCIDENT_VERSION_CONFLICT'), true), /Xung đột phiên bản/u)
  assert.match(mapStandaloneIncidentError(new Error('PAYROLL_PERIOD_LOCKED'), false), /locked/i)
  assert.match(mapStandaloneIncidentError(new Error('WORKFORCE_AGENCY_SCOPE_REQUIRED'), true), /phạm vi Brand\/Agency/u)
})

test('Workforce and Standalone incident panels remove fake placeholders, guard async races, and format segment labels', () => {
  assert.doesNotMatch(workforcePanelSource, /Brand Alpha|Agency Standard|Agency In-House/u)
  assert.match(workforcePanelSource, /requestSeqRef\.current/u)
  assert.match(workforcePanelSource, /data-testid="workforce-incident-error"/u)
  assert.match(standalonePanelSource, /formatSegmentLabel/u)
  assert.match(standalonePanelSource, /mapStandaloneIncidentError/u)
  assert.match(standalonePanelSource, /data-testid="standalone-incident-error"/u)
})

test('scope changes remount summary and invalidate in-flight responses', () => {
  assert.match(workforcePanelSource, /WorkforceIncidentSummaryPanelContent key=\{scopeKey\}/u)
  assert.match(workforcePanelSource, /return \(\) => \{ requestSeqRef\.current \+= 1 \}/u)
  assert.doesNotMatch(workforcePanelSource, /setLoadError\(err\.message/u)
})
