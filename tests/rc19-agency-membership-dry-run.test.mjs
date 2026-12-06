import test from 'node:test'
import assert from 'node:assert/strict'
import { validateAgencyMapping } from '../scripts/rc19-agency-membership-dry-run.mjs'
const hash = 'a'.repeat(64)
const fixture = () => ({ schemaVersion: 2, sourceSystem: 'hr-fixture', sourceVersion: 'v1', sourceSnapshotSha256: hash, inventorySnapshotSha256: hash, asOf: '2026-12-01T10:00:00+07:00', agencies: [{ key: 'agency-a', displayName: 'A', isActive: true }, { key: 'agency-b', displayName: 'B', isActive: true }], knownBusinessUserIds: ['u1', 'u2'], memberships: [{ businessUserId: 'u1', userKey: 'hr1', agencyKey: 'agency-a', sourceRecordKey: 'm1', status: 'active', effectiveFrom: '2026-01-01T00:00:00Z' }], requiredShifts: [{ shiftId: 's1', version: 3 }, { shiftId: 's2', version: 1 }], shiftMappings: [{ shiftId: 's1', version: 3, agencyKey: 'agency-a', sourceRecordKey: 's-map-1' }, { shiftId: 's2', version: 1, agencyKey: 'agency-b', sourceRecordKey: 's-map-2' }] })
const check = input => validateAgencyMapping(input, hash)
const reject = (input, code) => { const result = check(input); assert.equal(result.result, 'FAIL'); assert.ok(result.issues.some(i => i.code === code), JSON.stringify(result.issues)); assert.equal(result.productionAuthorized, false) }
test('complete explicit mapping is only offline PASS', () => { const r = check(fixture()); assert.equal(r.result, 'PASS'); assert.equal(r.counts.mappedRequiredShifts, 2); assert.equal(r.externalSourceVerified, false); assert.equal(r.productionAuthorized, false); assert.equal(r.writesPerformed, false) })
test('empty input denied', () => reject({}, 'NONEMPTY_INVENTORY_REQUIRED'))
test('null input denied', () => reject(null, 'MAPPING_SCHEMA_V2_REQUIRED'))
for (const [name, mutate, code] of [
  ['missing HR provenance', m => delete m.sourceSnapshotSha256, 'HR_SOURCE_PROVENANCE_REQUIRED'],
  ['missing inventory provenance', m => delete m.inventorySnapshotSha256, 'INVENTORY_SNAPSHOT_HASH_REQUIRED'],
  ['empty users', m => m.knownBusinessUserIds = [], 'BUSINESS_USER_UNMAPPED'],
  ['duplicate users', m => m.knownBusinessUserIds.push('u1'), 'DUPLICATE_BUSINESS_USER_ID'],
  ['unknown user', m => m.memberships[0].businessUserId = 'missing', 'BUSINESS_USER_UNMAPPED'],
  ['no shifts', m => m.requiredShifts = [], 'NONEMPTY_INVENTORY_REQUIRED'],
  ['missing shift mapping', m => m.shiftMappings.pop(), 'REQUIRED_SHIFT_UNMAPPED'],
  ['unknown shift', m => m.shiftMappings[1].shiftId = 'foreign', 'SHIFT_NOT_IN_REQUIRED_INVENTORY'],
  ['stale shift version', m => m.shiftMappings[0].version = 2, 'SHIFT_VERSION_MISMATCH'],
  ['duplicate shift mapping', m => m.shiftMappings.push({ ...m.shiftMappings[0], sourceRecordKey: 's-map-3' }), 'DUPLICATE_SHIFT_MAPPING'],
  ['duplicate shift record', m => m.shiftMappings[1].sourceRecordKey = 's-map-1', 'DUPLICATE_SHIFT_SOURCE_RECORD'],
  ['inactive agency', m => m.agencies[0].isActive = false, 'SHIFT_AGENCY_UNMAPPED_OR_INACTIVE'],
  ['unknown agency', m => m.shiftMappings[0].agencyKey = 'ada', 'SHIFT_AGENCY_UNMAPPED_OR_INACTIVE'],
  ['ambiguous HR identity', m => m.memberships.push({ ...m.memberships[0], businessUserId: 'u2', sourceRecordKey: 'm2' }), 'HR_IDENTITY_MAPPING_CONFLICT'],
  ['ambiguous business identity', m => m.memberships.push({ ...m.memberships[0], userKey: 'hr2', sourceRecordKey: 'm2' }), 'HR_IDENTITY_MAPPING_CONFLICT'],
  ['duplicate source record', m => m.memberships.push({ ...m.memberships[0], agencyKey: 'agency-b' }), 'DUPLICATE_SOURCE_RECORD_KEY'],
  ['timezone omitted', m => m.memberships[0].effectiveFrom = '2026-01-01T00:00:00', 'EFFECTIVE_INTERVAL_INVALID'],
  ['invalid calendar date', m => m.memberships[0].effectiveFrom = '2026-02-30T00:00:00Z', 'EFFECTIVE_INTERVAL_INVALID'],
  ['revoked without timestamp', m => m.memberships[0].status = 'revoked', 'MEMBERSHIP_REVOCATION_INVALID'],
  ['active with revoked timestamp', m => m.memberships[0].revokedAt = '2026-01-02T00:00:00Z', 'MEMBERSHIP_REVOCATION_INVALID'],
]) test(name, () => { const m = fixture(); mutate(m); reject(m, code) })
test('nested interval sweep reports both conflicts', () => { const m = fixture(), a = m.memberships[0]; m.memberships.push({ ...a, sourceRecordKey: 'm2', effectiveFrom: '2026-02-01T00:00:00Z', effectiveUntil: '2026-03-01T00:00:00Z' }, { ...a, sourceRecordKey: 'm3', effectiveFrom: '2026-04-01T00:00:00Z' }); assert.equal(check(m).issues.filter(i => i.code === 'MEMBERSHIP_INTERVAL_OVERLAP').length, 2) })
test('adjacent same-agency and overlapping different-agency intervals allowed', () => { const m = fixture(), a = m.memberships[0]; a.effectiveUntil = '2026-02-01T00:00:00Z'; m.memberships.push({ ...a, sourceRecordKey: 'm2', effectiveFrom: a.effectiveUntil, effectiveUntil: null }, { ...a, sourceRecordKey: 'm3', agencyKey: 'agency-b' }); assert.equal(check(m).result, 'PASS') })
test('report never returns raw HR or shift identity values', () => { const m = fixture(); m.memberships[0].userKey = 'PRIVATE-HR-KEY'; m.shiftMappings[0].shiftId = 'PRIVATE-SHIFT-ID'; const raw = JSON.stringify(check(m)); assert.equal(raw.includes('PRIVATE-HR-KEY'), false); assert.equal(raw.includes('PRIVATE-SHIFT-ID'), false) })
