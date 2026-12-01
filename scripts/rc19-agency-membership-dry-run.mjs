#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const key = (value, max = 200) => typeof value === 'string' && value.length > 0 && value.length <= max && value.trim() === value && !/[\u0000-\u001f\u007f]/u.test(value)
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const instant = value => {
  if (typeof value !== 'string') return NaN
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u.exec(value)
  if (!match) return NaN
  const [, year, month, day, hour, minute, second] = match.map(Number)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(hour, minute, second, 0)
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return NaN
  return Date.parse(value)
}

// Offline completeness/consistency only. The caller must independently verify
// HR authority, inventory freshness, snapshot provenance and approve any writes.
export function validateAgencyMapping(input, sourceFileSha256) {
  const issues = []
  const issue = (section, code, row = null) => issues.push({ section, row, code })
  const root = object(input) ? input : {}
  if (root.schemaVersion !== 2) issue('source', 'MAPPING_SCHEMA_V2_REQUIRED')
  if (!key(root.sourceSystem, 100) || !key(root.sourceVersion) || !digest(root.sourceSnapshotSha256)) issue('source', 'HR_SOURCE_PROVENANCE_REQUIRED')
  if (!Number.isFinite(instant(root.asOf))) issue('source', 'SOURCE_AS_OF_INVALID')
  if (!digest(root.inventorySnapshotSha256)) issue('inventory', 'INVENTORY_SNAPSHOT_HASH_REQUIRED')
  const list = (name) => {
    if (!Array.isArray(root[name]) || root[name].length === 0) {
      issue(name, 'NONEMPTY_INVENTORY_REQUIRED')
      return []
    }
    return root[name]
  }
  const agencies = list('agencies'), memberships = list('memberships')
  const users = list('knownBusinessUserIds'), requiredShifts = list('requiredShifts'), mappings = list('shiftMappings')
  const knownUsers = new Set()
  for (const [i, id] of users.entries()) {
    if (!key(id)) issue('knownBusinessUserIds', 'BUSINESS_USER_ID_INVALID', i + 1)
    else if (knownUsers.has(id)) issue('knownBusinessUserIds', 'DUPLICATE_BUSINESS_USER_ID', i + 1)
    else knownUsers.add(id)
  }
  const agencyByKey = new Map()
  for (const [i, row] of agencies.entries()) {
    if (!object(row) || !key(row.key) || !key(row.displayName, 300) || typeof row.isActive !== 'boolean') {
      issue('agencies', 'AGENCY_RECORD_INVALID', i + 1)
      continue
    }
    if (agencyByKey.has(row.key)) issue('agencies', 'DUPLICATE_AGENCY_KEY', i + 1)
    else agencyByKey.set(row.key, row)
  }
  const hrToUser = new Map(), userToHr = new Map(), records = new Set(), groups = new Map()
  for (const [i, row] of memberships.entries()) {
    const n = i + 1
    if (!object(row) || !key(row.businessUserId) || !key(row.userKey) || !key(row.agencyKey) || !key(row.sourceRecordKey, 250)) {
      issue('memberships', 'MEMBERSHIP_IDENTITY_OR_PROVENANCE_INVALID', n)
      continue
    }
    if (!knownUsers.has(row.businessUserId)) issue('memberships', 'BUSINESS_USER_UNMAPPED', n)
    if (!agencyByKey.has(row.agencyKey)) issue('memberships', 'HR_AGENCY_KEY_UNMAPPED', n)
    if (records.has(row.sourceRecordKey)) issue('memberships', 'DUPLICATE_SOURCE_RECORD_KEY', n)
    records.add(row.sourceRecordKey)
    if ((hrToUser.has(row.userKey) && hrToUser.get(row.userKey) !== row.businessUserId) || (userToHr.has(row.businessUserId) && userToHr.get(row.businessUserId) !== row.userKey)) issue('memberships', 'HR_IDENTITY_MAPPING_CONFLICT', n)
    hrToUser.set(row.userKey, row.businessUserId)
    userToHr.set(row.businessUserId, row.userKey)
    if (!['active', 'revoked'].includes(row.status)) issue('memberships', 'MEMBERSHIP_STATUS_INVALID', n)
    if (row.status === 'revoked' ? !Number.isFinite(instant(row.revokedAt)) : row.revokedAt != null) issue('memberships', 'MEMBERSHIP_REVOCATION_INVALID', n)
    const from = instant(row.effectiveFrom), until = row.effectiveUntil == null ? Infinity : instant(row.effectiveUntil)
    if (!Number.isFinite(from) || !(until > from)) {
      issue('memberships', 'EFFECTIVE_INTERVAL_INVALID', n)
      continue
    }
    const group = JSON.stringify([row.businessUserId, row.agencyKey])
    const intervals = groups.get(group) ?? []
    intervals.push({ row: n, from, until })
    groups.set(group, intervals)
  }
  for (const intervals of groups.values()) {
    intervals.sort((a, b) => a.from - b.from)
    let maxUntil = -Infinity
    for (const interval of intervals) {
      if (interval.from < maxUntil) issue('memberships', 'MEMBERSHIP_INTERVAL_OVERLAP', interval.row)
      maxUntil = Math.max(maxUntil, interval.until)
    }
  }
  const shiftById = new Map(), covered = new Set(), shiftRecords = new Set()
  for (const [i, row] of requiredShifts.entries()) {
    if (!object(row) || !key(row.shiftId) || !Number.isSafeInteger(row.version) || row.version < 1) issue('requiredShifts', 'SHIFT_IDENTITY_INVALID', i + 1)
    else if (shiftById.has(row.shiftId)) issue('requiredShifts', 'DUPLICATE_REQUIRED_SHIFT', i + 1)
    else shiftById.set(row.shiftId, { version: row.version, row: i + 1 })
  }
  for (const [i, row] of mappings.entries()) {
    const n = i + 1
    if (!object(row) || !key(row.shiftId) || !key(row.agencyKey) || !key(row.sourceRecordKey, 250) || !Number.isSafeInteger(row.version) || row.version < 1) {
      issue('shiftMappings', 'SHIFT_MAPPING_INVALID', n)
      continue
    }
    if (covered.has(row.shiftId)) issue('shiftMappings', 'DUPLICATE_SHIFT_MAPPING', n)
    if (shiftRecords.has(row.sourceRecordKey)) issue('shiftMappings', 'DUPLICATE_SHIFT_SOURCE_RECORD', n)
    shiftRecords.add(row.sourceRecordKey)
    const expected = shiftById.get(row.shiftId)
    if (!expected) issue('shiftMappings', 'SHIFT_NOT_IN_REQUIRED_INVENTORY', n)
    else if (expected.version !== row.version) issue('shiftMappings', 'SHIFT_VERSION_MISMATCH', n)
    const agency = agencyByKey.get(row.agencyKey)
    if (!agency?.isActive) issue('shiftMappings', 'SHIFT_AGENCY_UNMAPPED_OR_INACTIVE', n)
    if (expected && expected.version === row.version && agency?.isActive) covered.add(row.shiftId)
  }
  for (const [id, expected] of shiftById) if (!covered.has(id)) issue('requiredShifts', 'REQUIRED_SHIFT_UNMAPPED', expected.row)
  return {
    schemaVersion: 2, result: issues.length ? 'FAIL' : 'PASS',
    scope: 'OFFLINE_MAPPING_CONSISTENCY_ONLY', productionAuthorized: false,
    externalSourceVerified: false, writesPerformed: false,
    sourceFileSha256,
    sourceSnapshotSha256: digest(root.sourceSnapshotSha256) ? root.sourceSnapshotSha256 : null,
    inventorySnapshotSha256: digest(root.inventorySnapshotSha256) ? root.inventorySnapshotSha256 : null,
    counts: { agencies: agencies.length, membershipRows: memberships.length, knownBusinessUsers: knownUsers.size, requiredShifts: shiftById.size, mappedRequiredShifts: covered.size, issues: issues.length },
    issues,
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) {
    console.error('Usage: node scripts/rc19-agency-membership-dry-run.mjs <sanitized-mapping-v2.json>')
    process.exitCode = 2
  } else {
    try {
      const bytes = await readFile(process.argv[2])
      const result = validateAgencyMapping(JSON.parse(bytes.toString('utf8')), createHash('sha256').update(bytes).digest('hex'))
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
      if (result.result !== 'PASS') process.exitCode = 1
    } catch (error) {
      console.error(error instanceof SyntaxError ? 'INPUT_JSON_INVALID' : 'INPUT_READ_FAILED')
      process.exitCode = 1
    }
  }
}
