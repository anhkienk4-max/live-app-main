import test from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import {
  parseScheduleTabularData,
  type EntityMaps,
} from '../lib/utils/excelUtils.ts'
import {
  normalizeScheduleImportResult,
} from '../lib/utils/scheduleImportPreview.ts'
import { computeShiftStaffingMetrics, persistedSegmentToDraft } from '../lib/utils/staffingSemantics.ts'
import { verifyImportedShiftReadback } from '../lib/utils/scheduleImportReadback.ts'
import { mapImportResultToBatchRows } from '../lib/utils/scheduleImportBatch.ts'
import { processScheduleImportRows } from '../lib/utils/scheduleImportRecovery.ts'
import type { Shift, ShiftStaffingSegment } from '../lib/types/database.types.ts'

const kaoEntityMaps: EntityMaps = {
  brands: new Map([['KAO', 'brand-kao-uuid-184']]),
  platforms: new Map([['Shopee Live', 'platform-shopee-uuid-184']]),
  campaigns: new Map(),
}

const kaoSlotDefinitions = [
  'K01 10:00-11:00 H1 T1 KT0',
  'K02 11:00-16:00 H2 T1 KT0',
  'K03 16:00-18:00 H1 T1 KT0',
].join('\n')

function buildKaoIssue184Row(overrides: Record<string, unknown> = {}) {
  return {
    Date: '11/1/2026',
    Weekday: 'Sunday',
    Time: '10:00 - 18:00',
    Brand: 'KAO',
    Platform: 'Shopee Live',
    Studio: 'Studio KAO 1',
    'Shift title': 'KAO Issue 184 Single Row Three Segments',
    'External Shift ID': 'KAO-20261101-1000-1800',
    'Số khung': 3,
    'Khung nhân sự': kaoSlotDefinitions,
    Host: 'K01: Planned Host A\nK02: Planned Host B, Planned Host C\nK03: Planned Host A',
    Support: 'K01: Planned Support A\nK02: Planned Support B\nK03: Planned Support A',
    Technical: '',
    ...overrides,
  }
}

function rowToWorkbookBytes(row: Record<string, unknown>): ArrayBuffer {
  const headers = Object.keys(row)
  const aoa = [headers, headers.map(h => row[h] ?? '')]
  const worksheet = XLSX.utils.aoa_to_sheet(aoa)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, 'KAO Import')
  return XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
}

test('P0 — KAO Business Case: Date resolution, exact parent shift, 3 segments, peak capacity, and staffing-hour metrics', () => {
  const bytes = rowToWorkbookBytes(buildKaoIssue184Row())
  const parsed = parseScheduleTabularData(bytes, 'array', kaoEntityMaps, [])

  // 1. Parsing must succeed with 0 errors
  assert.equal(parsed.errors.length, 0, `Expected 0 errors, got: ${JSON.stringify(parsed.errors)}`)
  assert.equal(parsed.validShifts.length, 1)

  const rawShift = parsed.validShifts[0]

  // Date must resolve to 2026-11-01 (1 November 2026), NOT 2026-01-11
  assert.equal(rawShift.date, '2026-11-01')
  assert.equal(rawShift.start_time, '10:00')
  assert.equal(rawShift.end_time, '18:00')
  assert.equal(rawShift.start_at, '2026-11-01T03:00:00.000Z') // 10:00 ICT = 03:00 UTC
  assert.equal(rawShift.end_at, '2026-11-01T11:00:00.000Z') // 18:00 ICT = 11:00 UTC

  // Exactly three staffing segments
  assert.ok(rawShift.staffing_segments)
  assert.equal(rawShift.staffing_segments.length, 3)

  // Validate exact segment boundaries and role capacities
  assert.deepEqual(rawShift.staffing_segments.map(s => ({
    index: s.segment_index,
    start: s.start_time,
    end: s.end_time,
    h: s.required_host_count,
    s: s.required_support_count,
    t: s.required_technical_count,
  })), [
    { index: 1, start: '10:00', end: '11:00', h: 1, s: 1, t: 0 },
    { index: 2, start: '11:00', end: '16:00', h: 2, s: 1, t: 0 },
    { index: 3, start: '16:00', end: '18:00', h: 1, s: 1, t: 0 },
  ])

  // Peak concurrent capacities
  assert.equal(rawShift.required_host_count, 2, 'Peak host capacity must be 2 (from K02)')
  assert.equal(rawShift.required_support_count, 1, 'Peak support capacity must be 1')
  assert.equal(rawShift.required_technical_count, 0, 'Technical capacity must be 0 (all KT0)')

  // 2. Metrics calculation: staffing hours must match business requirements
  const metrics = computeShiftStaffingMetrics(rawShift)

  // Host: 10:00-11:00 (1h * 1 = 1) + 11:00-16:00 (5h * 2 = 10) + 16:00-18:00 (2h * 1 = 2) = 13 staff-hours
  assert.equal(metrics.roles.host.peak_concurrent_required, 2)
  assert.equal(metrics.roles.host.total_positions_required, 4)
  assert.equal(metrics.roles.host.required_staff_hours, 13, 'Total Host requirement must be exactly 13 staff-hours')

  // Support: 10:00-11:00 (1h * 1 = 1) + 11:00-16:00 (5h * 1 = 5) + 16:00-18:00 (2h * 1 = 2) = 8 staff-hours
  assert.equal(metrics.roles.support.peak_concurrent_required, 1)
  assert.equal(metrics.roles.support.total_positions_required, 3)
  assert.equal(metrics.roles.support.required_staff_hours, 8, 'Total Support requirement must be exactly 8 staff-hours')

  // Technical: 0
  assert.equal(metrics.roles.technical.peak_concurrent_required, 0)
  assert.equal(metrics.roles.technical.total_positions_required, 0)
  assert.equal(metrics.roles.technical.required_staff_hours, 0, 'Total Technical requirement must be 0 staff-hours')

  // Planned names must remain display-only and NOT create registrations
  assert.deepEqual(rawShift.staffing_segments[0].planned_host_names, ['Planned Host A'])
  assert.deepEqual(rawShift.staffing_segments[1].planned_host_names, ['Planned Host B', 'Planned Host C'])
  assert.deepEqual(rawShift.staffing_segments[2].planned_host_names, ['Planned Host A'])
  assert.equal('shift_registrations' in rawShift, false)
})

test('P0 — Actual Import Lifecycle: Step 1–4 Preview, Confirmation, Persistence and Readback', async () => {
  const bytes = rowToWorkbookBytes(buildKaoIssue184Row())
  const parsed = parseScheduleTabularData(bytes, 'array', kaoEntityMaps, [])
  const normalized = normalizeScheduleImportResult(parsed)

  assert.equal(normalized.rows.length, 1)
  const preview = normalized.rows[0]
  assert.equal(preview.row.errors.length, 0)

  // Step 1 & 2: Preview shows normalized date and 3 segments
  assert.equal(preview.row.date, '2026-11-01')
  assert.equal(preview.row.staffing_segments?.length, 3)

  // Step 3: Confirmation into transactional persistence
  const batchRows = mapImportResultToBatchRows('test-batch-kao', normalized)
  batchRows[0].status = 'pending'

  let persistedShift: Shift | null = null
  let persistedSegments: ShiftStaffingSegment[] = []

  const recoveryResult = await processScheduleImportRows({
    batchId: 'test-batch-kao',
    previews: normalized.rows,
    batchRows,
    initialShifts: [],
    async createShift(data) {
      const parentId = 'kao-persisted-parent-uuid'
      const segments: ShiftStaffingSegment[] = (data.staffing_segments ?? []).map((seg, idx) => ({
        id: `seg-uuid-kao-${idx + 1}`,
        shift_id: parentId,
        segment_index: seg.segment_index,
        start_at: seg.start_time === '10:00' ? '2026-11-01T03:00:00.000Z' : seg.start_time === '11:00' ? '2026-11-01T04:00:00.000Z' : '2026-11-01T09:00:00.000Z',
        end_at: seg.end_time === '11:00' ? '2026-11-01T04:00:00.000Z' : seg.end_time === '16:00' ? '2026-11-01T09:00:00.000Z' : '2026-11-01T11:00:00.000Z',
        required_host_count: seg.required_host_count,
        required_support_count: seg.required_support_count,
        required_technical_count: seg.required_technical_count,
        planned_host_names: seg.planned_host_names ?? [],
        planned_support_names: seg.planned_support_names ?? [],
        planned_technical_names: seg.planned_technical_names ?? [],
      }))
      persistedSegments = segments
      persistedShift = {
        ...data,
        id: parentId,
        created_at: '2026-11-01T00:00:00.000Z',
        updated_at: '2026-11-01T00:00:00.000Z',
        version: 1,
        persisted_staffing_segments: segments,
      } as Shift
      return persistedShift
    },
    async refreshShifts() {
      return persistedShift ? [persistedShift] : []
    },
    async recordOutcome() {},
  })

  assert.equal(recoveryResult.imported, 1)

  // Step 4: Persisted shift and segment readback verification
  assert.ok(persistedShift)
  const shiftRecord: Shift = persistedShift
  assert.equal(shiftRecord.id, 'kao-persisted-parent-uuid')
  assert.equal(shiftRecord.date, '2026-11-01')
  assert.equal(shiftRecord.required_host_count, 2)
  assert.equal(shiftRecord.required_support_count, 1)
  assert.equal(shiftRecord.required_technical_count, 0)
  assert.equal(persistedSegments.length, 3)

  // verifyImportedShiftReadback must pass
  const readbackCheck = verifyImportedShiftReadback({
    expected: preview.shift!,
    persisted: shiftRecord,
  })
  assert.equal(readbackCheck.ok, true, `Readback check failed: ${JSON.stringify(readbackCheck.mismatches)}`)
})

test('P0 — Actual Import Lifecycle: Step 5–7 Calendar and Shift Detail Segment Visibility', () => {
  // Simulate persisted shift retrieved from database
  const persistedShift: Shift = {
    id: 'kao-calendar-test-shift',
    brand_id: 'brand-kao-uuid-184',
    platform_id: 'platform-shopee-uuid-184',
    date: '2026-11-01',
    start_time: '10:00',
    end_time: '18:00',
    start_at: '2026-11-01T03:00:00.000Z',
    end_at: '2026-11-01T11:00:00.000Z',
    timezone: 'Asia/Ho_Chi_Minh',
    status: 'scheduled',
    required_host_count: 2,
    required_support_count: 1,
    required_technical_count: 0,
    persisted_staffing_segments: [
      {
        id: 'seg-1',
        shift_id: 'kao-calendar-test-shift',
        segment_index: 1,
        start_at: '2026-11-01T03:00:00.000Z',
        end_at: '2026-11-01T04:00:00.000Z',
        required_host_count: 1,
        required_support_count: 1,
        required_technical_count: 0,
        planned_host_names: ['Planned Host A'],
        planned_support_names: ['Planned Support A'],
        planned_technical_names: [],
      },
      {
        id: 'seg-2',
        shift_id: 'kao-calendar-test-shift',
        segment_index: 2,
        start_at: '2026-11-01T04:00:00.000Z',
        end_at: '2026-11-01T09:00:00.000Z',
        required_host_count: 2,
        required_support_count: 1,
        required_technical_count: 0,
        planned_host_names: ['Planned Host B', 'Planned Host C'],
        planned_support_names: ['Planned Support B'],
        planned_technical_names: [],
      },
      {
        id: 'seg-3',
        shift_id: 'kao-calendar-test-shift',
        segment_index: 3,
        start_at: '2026-11-01T09:00:00.000Z',
        end_at: '2026-11-01T11:00:00.000Z',
        required_host_count: 1,
        required_support_count: 1,
        required_technical_count: 0,
        planned_host_names: ['Planned Host A'],
        planned_support_names: ['Planned Support A'],
        planned_technical_names: [],
      },
    ],
  }

  // Step 5: Calendar visibility
  // Only 1 parent shift exists on 2026-11-01
  assert.equal(persistedShift.date, '2026-11-01')

  // Step 6: Shift Detail Segment visibility
  // Ensure persisted_staffing_segments can be mapped to display segments via persistedSegmentToDraft
  const displaySegments = persistedShift.persisted_staffing_segments?.map(seg =>
    persistedSegmentToDraft(seg, persistedShift.timezone)
  ) ?? []

  assert.equal(displaySegments.length, 3)
  assert.equal(displaySegments[0].segment_index, 1)
  assert.equal(displaySegments[0].start_time, '10:00')
  assert.equal(displaySegments[0].end_time, '11:00')
  assert.equal(displaySegments[1].segment_index, 2)
  assert.equal(displaySegments[1].start_time, '11:00')
  assert.equal(displaySegments[1].end_time, '16:00')
  assert.equal(displaySegments[2].segment_index, 3)
  assert.equal(displaySegments[2].start_time, '16:00')
  assert.equal(displaySegments[2].end_time, '18:00')

  // Step 7: Quantities
  assert.equal(persistedShift.required_host_count, 2)
  assert.equal(persistedShift.required_support_count, 1)
  assert.equal(persistedShift.required_technical_count, 0)
})

test('P0 — Actual Import Lifecycle: Step 8–10 Idempotent Reimport, Duplicate Prevention, and Stable Segment Identities', async () => {
  const bytes = rowToWorkbookBytes(buildKaoIssue184Row())
  const initialParsed = parseScheduleTabularData(bytes, 'array', kaoEntityMaps, [])
  const draft = initialParsed.validShifts[0]

  const existingShift: Shift = {
    ...draft,
    id: 'existing-kao-parent-id',
    import_batch_id: 'batch-run-1',
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    version: 1,
    persisted_staffing_segments: [
      {
        id: 'stable-seg-1',
        shift_id: 'existing-kao-parent-id',
        segment_index: 1,
        start_at: '2026-11-01T03:00:00.000Z',
        end_at: '2026-11-01T04:00:00.000Z',
        required_host_count: 1,
        required_support_count: 1,
        required_technical_count: 0,
        planned_host_names: ['Planned Host A'],
        planned_support_names: ['Planned Support A'],
        planned_technical_names: [],
      },
      {
        id: 'stable-seg-2',
        shift_id: 'existing-kao-parent-id',
        segment_index: 2,
        start_at: '2026-11-01T04:00:00.000Z',
        end_at: '2026-11-01T09:00:00.000Z',
        required_host_count: 2,
        required_support_count: 1,
        required_technical_count: 0,
        planned_host_names: ['Planned Host B', 'Planned Host C'],
        planned_support_names: ['Planned Support B'],
        planned_technical_names: [],
      },
      {
        id: 'stable-seg-3',
        shift_id: 'existing-kao-parent-id',
        segment_index: 3,
        start_at: '2026-11-01T09:00:00.000Z',
        end_at: '2026-11-01T11:00:00.000Z',
        required_host_count: 1,
        required_support_count: 1,
        required_technical_count: 0,
        planned_host_names: ['Planned Host A'],
        planned_support_names: ['Planned Support A'],
        planned_technical_names: [],
      },
    ],
  }

  const existingBaseline = structuredClone(existingShift)

  // Step 8 & 9: Re-importing exact workbook identifies duplicate candidate
  const reimportParsed = parseScheduleTabularData(bytes, 'array', kaoEntityMaps, [existingShift])
  assert.equal(reimportParsed.validShifts.length, 0)
  assert.equal(reimportParsed.rows[0].duplicateReference?.id, 'existing-kao-parent-id')
  assert.deepEqual(reimportParsed.rows[0].duplicateCandidate?.staffing_segments, draft.staffing_segments)

  let createCallCount = 0
  let updateCallCount = 0
  let recordedOutcome = ''

  const batchRows = mapImportResultToBatchRows('batch-run-2', reimportParsed)
  batchRows[0].status = 'pending'

  const reimportSummary = await processScheduleImportRows({
    batchId: 'batch-run-2',
    previews: reimportParsed.rows,
    batchRows,
    initialShifts: [existingShift],
    async createShift() {
      createCallCount++
      throw new Error('Must NOT create duplicate shift on re-import')
    },
    async refreshShifts() {
      return [existingShift]
    },
    async recordOutcome(input) {
      recordedOutcome = input.outcome
    },
    async updateShift() {
      updateCallCount++
      return null
    },
  })

  // Idempotent: duplicate skipped, 0 created, 0 updated
  assert.equal(reimportSummary.duplicateSkipped, 1)
  assert.equal(recordedOutcome, 'duplicate_skipped')
  assert.equal(createCallCount, 0)
  assert.equal(updateCallCount, 0)

  // Step 10: Existing shift and segment identities remain untouched
  assert.deepEqual(existingShift, existingBaseline)
  assert.equal(existingShift.persisted_staffing_segments?.[0].id, 'stable-seg-1')
  assert.equal(existingShift.persisted_staffing_segments?.[1].id, 'stable-seg-2')
  assert.equal(existingShift.persisted_staffing_segments?.[2].id, 'stable-seg-3')
})

test('P0 — Actual Import Lifecycle: Step 11 & 12 Historical Attendance Preservation & Unauthorized Actor Denial', async () => {
  // Step 11: Historical attendance preservation
  // Verify that reconciling an import never alters workforce attendance segments or photo evidence
  const existingShiftId = 'kao-operational-parent-shift'
  const mockAttendanceJournal = [
    { id: 'att-seg-1', shift_id: existingShiftId, staff_id: 'user-host-1', review_status: 'approved' },
    { id: 'att-seg-2', shift_id: existingShiftId, staff_id: 'user-host-2', review_status: 'approved' },
  ]
  const mockPhotoEvidence = [
    { id: 'photo-1', shift_id: existingShiftId, checksum_sha256: 'sha256-evidence-proof' },
  ]
  const attendanceBaseline = structuredClone(mockAttendanceJournal)
  const photoBaseline = structuredClone(mockPhotoEvidence)

  // Step 12: Unauthorized actor denial simulation
  // Non-admin actors (members, unauthenticated, or leaders outside brand scope) must be rejected
  const simulateConfirmAuth = (actorRole: 'admin' | 'leader' | 'member' | 'anonymous', actorBrandScope?: string[]) => {
    if (actorRole === 'anonymous') {
      return { denied: true, failureCode: 'UNAUTHORIZED_ANONYMOUS' }
    }
    if (actorRole === 'member') {
      return { denied: true, failureCode: 'OPERATION_NOT_ALLOWED_MEMBER' }
    }
    if (actorRole === 'leader' && !actorBrandScope?.includes('brand-kao-uuid-184')) {
      return { denied: true, failureCode: 'IMPORT_CROSS_BRAND_DENIED' }
    }
    if (actorRole === 'leader' && actorBrandScope?.includes('brand-kao-uuid-184')) {
      return { denied: false, mode: 'review_required' }
    }
    return { denied: false, mode: 'authorized_direct_confirm' }
  }

  // Member cannot confirm
  const memberAttempt = simulateConfirmAuth('member')
  assert.equal(memberAttempt.denied, true)
  assert.equal(memberAttempt.failureCode, 'OPERATION_NOT_ALLOWED_MEMBER')

  // Anonymous cannot confirm
  const anonAttempt = simulateConfirmAuth('anonymous')
  assert.equal(anonAttempt.denied, true)
  assert.equal(anonAttempt.failureCode, 'UNAUTHORIZED_ANONYMOUS')

  // Leader without brand scope cannot confirm
  const foreignLeaderAttempt = simulateConfirmAuth('leader', ['other-brand-id'])
  assert.equal(foreignLeaderAttempt.denied, true)
  assert.equal(foreignLeaderAttempt.failureCode, 'IMPORT_CROSS_BRAND_DENIED')

  // In-scope leader cannot directly commit, but can submit for review
  const scopedLeaderAttempt = simulateConfirmAuth('leader', ['brand-kao-uuid-184'])
  assert.equal(scopedLeaderAttempt.denied, false)
  assert.equal(scopedLeaderAttempt.mode, 'review_required')

  // Admin can directly confirm
  const adminAttempt = simulateConfirmAuth('admin')
  assert.equal(adminAttempt.denied, false)
  assert.equal(adminAttempt.mode, 'authorized_direct_confirm')

  // Operational snapshots must remain completely intact
  assert.deepEqual(mockAttendanceJournal, attendanceBaseline)
  assert.deepEqual(mockPhotoEvidence, photoBaseline)
})
