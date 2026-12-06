import { isDeepStrictEqual } from 'node:util'

export const TARGET = Object.freeze({
  shift_id: '6eee2fd7-83cf-4541-b1dc-3b575edd573e',
  batch_id: 'f66388d8-6473-434f-ac4b-da7bf2594b29',
  row_number: 2,
  external_code: 'KAO-20261101-1000-1800',
})
export const DEPENDENCIES = Object.freeze([
  'registrations', 'attendance_events', 'photo_evidence', 'actual_segments',
  'payroll_lines', 'reports', 'report_revisions', 'swap_requests',
  'replacement_receipts', 'incidents', 'operational_notes', 'other_references',
])
const slots = [
  [1, '03:00:00', '04:00:00', 1],
  [2, '04:00:00', '09:00:00', 2],
  [3, '09:00:00', '11:00:00', 1],
].map(([index, start, end, host]) => ({ segment_index: index,
  start_at: `2026-11-01T${start}.000Z`, end_at: `2026-11-01T${end}.000Z`,
  required_host_count: host, required_support_count: 1, required_technical_count: 0 }))
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
const instant = value => { try { return new Date(value).toISOString() } catch { return null } }
const project = row => ({ segment_index: row.segment_index, start_at: instant(row.start_at), end_at: instant(row.end_at),
  required_host_count: row.required_host_count, required_support_count: row.required_support_count,
  required_technical_count: row.required_technical_count })

// Pure preflight classifier: consumes independently collected evidence; never queries or mutates a database.
// A matching snapshot is NOT an authorization to execute a repair.
export function assessKaoRepair(snapshot, approved, mode = 'repair') {
  const errors = []
  const need = (ok, code) => { if (!ok) errors.push(code) }
  const s = snapshot?.shift, b = snapshot?.batch, r = snapshot?.source_row
  need(['repair','rollback'].includes(mode), 'INVALID_MODE')
  need(sha(approved?.source_sha256) && snapshot?.source_sha256 === approved?.source_sha256, 'SOURCE_FINGERPRINT_MISMATCH')
  need(typeof approved?.actor_id === 'string' && approved.actor_id.length > 0 && snapshot?.actor?.id === approved.actor_id && snapshot?.actor?.active === true && snapshot?.actor?.permission === 'admin', 'EXPLICIT_ADMIN_REQUIRED')
  need(s?.id === TARGET.shift_id && s?.title === TARGET.external_code && s?.import_batch_id === TARGET.batch_id && s?.deleted_at === null && s?.archived_at === null && s?.status === 'completed', 'SHIFT_IDENTITY_MISMATCH')
  need(typeof approved?.brand_id === 'string' && approved.brand_id.length > 0 && typeof approved?.platform_id === 'string' && approved.platform_id.length > 0 && s?.brand_id === approved.brand_id && s?.platform_id === approved.platform_id, 'BRAND_PLATFORM_MISMATCH')
  need(b?.id === TARGET.batch_id && b?.status === 'confirmed' && b?.total_rows === 1 && b?.imported_rows === 1, 'BATCH_IDENTITY_MISMATCH')
  need(r?.batch_id === TARGET.batch_id && r?.row_number === TARGET.row_number && r?.shift_id === TARGET.shift_id && r?.outcome === 'imported', 'RECEIPT_IDENTITY_MISMATCH')
  need(snapshot?.collision_count === 0, 'COLLISION_OR_UNVERIFIED')
  const dependencies = snapshot?.dependencies
  const complete = record(dependencies) && DEPENDENCIES.every(key => Object.hasOwn(dependencies, key))
  need(snapshot?.dependency_inventory_complete === true && complete, 'DEPENDENCY_INVENTORY_UNVERIFIED')
  for (const key of DEPENDENCIES) need(record(dependencies) && Object.hasOwn(dependencies, key) && dependencies[key] === 0, `DEPENDENCY_${key.toUpperCase()}_BLOCKED`)
  if (record(dependencies)) need(Object.values(dependencies).every(count => count === 0), 'ADDITIONAL_DEPENDENCY_BLOCKED')
  need(Number.isSafeInteger(s?.version) && s.version > 0, 'SHIFT_VERSION_UNVERIFIED')
  const segmentsVerified = Array.isArray(snapshot?.segments) && snapshot.segments.every(row => record(row) && Number.isSafeInteger(row.segment_index) && row.segment_index > 0)
  need(segmentsVerified, 'SEGMENTS_UNVERIFIED')
  if (mode === 'repair') {
    need(s?.version === approved?.expected_version, 'STALE_SHIFT_VERSION')
    need(s?.date === '2026-01-11' && instant(s?.start_at) === '2026-01-11T03:00:00.000Z' && instant(s?.end_at) === '2026-01-11T11:00:00.000Z', 'UNEXPECTED_ORIGINAL_INTERVAL')
    need(snapshot?.segments?.length === 0, 'UNEXPECTED_EXISTING_SEGMENTS')
  } else if (mode === 'rollback') {
    need(s?.date === '2026-11-01' && instant(s?.start_at) === '2026-11-01T03:00:00.000Z' && instant(s?.end_at) === '2026-11-01T11:00:00.000Z' && s?.required_host_count === 2 && s?.required_support_count === 1 && s?.required_technical_count === 0, 'REPAIRED_PARENT_MISMATCH')
    need(isDeepStrictEqual(s, approved?.post_repair_shift), 'POST_REPAIR_PARENT_CHANGED')
    const current = segmentsVerified ? [...snapshot.segments].sort((a,b) => a.segment_index-b.segment_index) : []
    need(isDeepStrictEqual(current.map(project), slots), 'REPAIRED_SEGMENT_CONTRACT_MISMATCH')
    need(current.length === 3 && new Set(current.map(x=>x.id)).size === 3 && current.every(x=>typeof x.id === 'string' && x.id.length > 0 && x.shift_id === TARGET.shift_id), 'SEGMENT_IDENTITY_MISMATCH')
    need(isDeepStrictEqual(current, approved?.post_repair_segments), 'POST_REPAIR_SEGMENTS_CHANGED')
  }
  return { status: errors.length ? 'BLOCKED' : 'SNAPSHOT_MATCH_ONLY', errors, production_authorized: false }
}
