import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { evaluate } from '../scripts/rc19-w4-agency-rollout-preflight.mjs'

const agency = '12345678-1234-4234-8234-123456789abc'
const triggers = ['rc19_shift_registrations_agency_scope', 'rc19_shift_operational_notes_agency_scope', 'rc19_staff_incidents_agency_scope'].map(name => ({ name, enabled: 'O' }))
const row = (id: string, agencyCode: 'ada' | 'snap' | 'live_ai' | null, canonicalAgencyId: string | null = agency) => ({ id, agencyCode, canonicalAgencyId, operational: true })

test('Owner classification exception: synthetic 110 classified and15 NULL rows remain valid without inferred HR authority', () => {
  const snapshot = { canonicalSchema: true, enforcementTriggers: triggers,
    shifts: Array.from({ length: 125 }, (_, i) => row('synthetic_' + i, i < 110 ? 'ada' : null)) }
  const before = structuredClone(snapshot), result = evaluate(snapshot)
  assert.equal(result.classification.status, 'VALID')
  assert.equal(result.classification.blankAllowed, true)
  assert.equal(result.counts.classified, 110)
  assert.equal(result.counts.unclassified, 15)
  assert.equal(result.counts.canonicalMapped, 125)
  assert.equal(result.releaseReady, false)
  assert.deepEqual(snapshot, before)
})
test('classification does not manufacture canonical HR mappings or membership', () => {
  const result = evaluate({ canonicalSchema: true, enforcementTriggers: triggers, shifts: [row('synthetic', 'snap', null)] })
  assert.equal(result.classification.status, 'VALID')
  assert.equal(result.counts.canonicalMapped, 0)
  assert.equal(result.counts.operationalUnmapped, 1)
  assert.deepEqual(result.exceptions, [{ shiftId: 'synthetic', reason: 'CANONICAL_SCOPE_UNRESOLVED' }])
  assert.ok(result.blockers.includes('ENFORCEMENT_CAN_LOCK_UNMAPPED_OPERATIONS'))
  assert.equal(result.releaseReady, false)
})
test('all entity codes and independent NULL classification validate, unknown codes fail closed', () => {
  for (const code of ['ada', 'snap', 'live_ai', null] as const) {
    const result = evaluate({ canonicalSchema: true, enforcementTriggers: triggers, shifts: [row('synthetic', code)] })
    assert.equal(result.catalogStatus, 'CATALOG_PREFLIGHT_CLEAR')
    assert.equal(result.releaseReady, false)
  }
  assert.throws(() => evaluate({ canonicalSchema: true, enforcementTriggers: triggers,
    shifts: [{ ...row('synthetic', null), agencyCode: 'unknown' }] }), /INVALID_AGENCY_CODE/)
})
test('empty inventory and inactive trigger cannot attest readiness', () => {
  const empty = evaluate({ canonicalSchema: true, enforcementTriggers: triggers, shifts: [] })
  assert.ok(empty.blockers.includes('EMPTY_SHIFT_INVENTORY'))
  const inactive = evaluate({ canonicalSchema: true, enforcementTriggers: [], shifts: [row('synthetic', 'live_ai')] })
  assert.ok(inactive.blockers.includes('ENFORCEMENT_NOT_FULLY_ACTIVE'))
  assert.equal(inactive.releaseReady, false)
})
test('invalid JSON diagnostics do not echo supplied private input', () => {
  const script = fileURLToPath(new URL('../scripts/rc19-w4-agency-rollout-preflight.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [script], { input: '{"source":"SYNTHETIC_PRIVATE_VALUE"', encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.equal(JSON.parse(result.stderr).error, 'SNAPSHOT_JSON_INVALID')
  assert.equal(result.stderr.includes('SYNTHETIC_PRIVATE_VALUE'), false)
})

test('reviewed rollout contract self-tests remain mandatory in canonical regression', () => {
  const script = fileURLToPath(new URL('../scripts/rc19-w4-agency-rollout-preflight.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [script, '--self-test'], { encoding: 'utf8' })
  assert.equal(result.status, 0)
  assert.deepEqual(JSON.parse(result.stdout), { passed: 12, failed: 0, scope: 'pure contract tests' })
})
