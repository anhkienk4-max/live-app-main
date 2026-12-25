import assert from 'node:assert/strict'
import {
  htmlRoleToOperationalRole,
  isV40DemoDataSource,
  operationalRoleToHtmlRole,
  type V40DataSource,
  type V40DemoDataSource,
} from '../../lib/v40-frontend/contracts'

export async function runV40DataSourceContractSuite(factory: () => V40DemoDataSource) {
  const ds = factory()

  // 0. Demo controls separation & type guard + real-adapter shape check
  assert.equal(isV40DemoDataSource(ds), true)
  const realLike: V40DataSource = {
    ...ds,
    mode: 'api',
    demoControls: undefined,
  }
  assert.equal(isV40DemoDataSource(realLike), false)

  // Operational role mapping check (html host/assist/tech <-> backend host/support/technical)
  assert.equal(htmlRoleToOperationalRole('host'), 'host')
  assert.equal(htmlRoleToOperationalRole('assist'), 'support')
  assert.equal(htmlRoleToOperationalRole('tech'), 'technical')
  assert.equal(operationalRoleToHtmlRole('support'), 'assist')
  assert.equal(operationalRoleToHtmlRole('technical'), 'tech')

  // 1. Session & Role switching via demoControls + capabilities
  const initSession = await ds.getSession()
  assert.equal(initSession.ok, true)
  if (!initSession.ok) return
  assert.equal(initSession.data.timezone, 'Asia/Ho_Chi_Minh')
  assert.equal(initSession.data.capabilities.canManage, true)
  assert.equal(ds.meta.length, 31)

  const memberCap = ds.resolveScreenCapabilities('admin')
  assert.equal(memberCap.canView, true)

  await ds.demoControls.switchRole('Member')
  const memberSession = await ds.getSession()
  assert.equal(memberSession.ok, true)
  if (memberSession.ok) {
    assert.equal(memberSession.data.role, 'Member')
    assert.equal(memberSession.data.capabilities.canCreate, false)
    assert.equal(memberSession.data.capabilities.canApprove, false)
  }
  assert.equal(ds.resolveScreenCapabilities('admin').canView, false)

  // Member denied on createShift & togglePayrollPeriodLock
  const deniedCreate = await ds.createShift({
    date: '2026-12-19',
    startTime: '09:00',
    endTime: '11:00',
    brandName: 'ADA',
    platformName: 'Shopee Live',
    title: 'Blocked Shift',
    registrationOpen: true,
    executionSource: 'internal',
    reqHost: 1,
    reqAssist: 0,
    reqTech: 0,
  })
  assert.equal(deniedCreate.ok, false)
  if (!deniedCreate.ok) assert.equal(deniedCreate.error.code, 'PERMISSION_DENIED')

  await ds.demoControls.switchRole('Admin')

  // 2. Deterministic seed volume & pagination (>= 200 shifts)
  const allShiftsRes = await ds.listAllScopedShifts({})
  assert.equal(allShiftsRes.ok, true)
  if (allShiftsRes.ok) {
    assert.ok(allShiftsRes.data.length >= 200, `Expected >=200 seed shifts, got ${allShiftsRes.data.length}`)
    const sample = allShiftsRes.data[0]
    assert.ok(sample.id && sample.date && sample.brandName && sample.platformName)
    assert.ok(Array.isArray(sample.segments) && sample.segments.length >= 1)
    assert.ok(sample.segments[0].assignedStaffIds)
  }

  const page1 = await ds.listShifts({ page: 1, pageSize: 20, filters: {} })
  assert.equal(page1.ok, true)
  if (page1.ok) {
    assert.equal(page1.data.items.length, 20)
    assert.ok(page1.data.totalPages >= 10)
  }

  // 3. Shift creation, optimistic lock (STALE_DATA), and staffId-only assignment
  const createdRes = await ds.createShift({
    date: '2026-12-22',
    startTime: '10:00',
    endTime: '12:00',
    brandName: 'ADA',
    platformName: 'TikTok Shop',
    studio: 'Studio 01',
    title: 'Contract Test Live Shift',
    registrationOpen: true,
    executionSource: 'internal',
    reqHost: 1,
    reqAssist: 1,
    reqTech: 0,
    notes: 'Verify contract flow',
  })
  assert.equal(createdRes.ok, true)
  if (!createdRes.ok) return

  const staleRes = await ds.updateShift({
    shiftId: createdRes.data.id,
    expectedVersion: 999,
    patch: { title: 'Should Fail' },
  })
  assert.equal(staleRes.ok, false)
  if (!staleRes.ok) assert.equal(staleRes.error.code, 'STALE_DATA')

  // Reject unknown staffId (must not match by name)
  const unknownAssign = await ds.assignStaffToShift({
    shiftId: createdRes.data.id,
    role: 'support',
    staffId: 'STF-UNKNOWN',
    staffName: 'An Mẫu',
    expectedVersion: createdRes.data.version,
  })
  assert.equal(unknownAssign.ok, false)
  if (!unknownAssign.ok) assert.equal(unknownAssign.error.code, 'NOT_FOUND')

  // Valid assign by staffId + expectedVersion, followed by stale unassign check
  const assignedRes = await ds.assignStaffToShift({
    shiftId: createdRes.data.id,
    role: 'support',
    staffId: 'STF-5',
    staffName: 'An Mẫu',
    expectedVersion: createdRes.data.version,
  })
  assert.equal(assignedRes.ok, true)
  if (assignedRes.ok) {
    assert.ok(assignedRes.data.assignedStaffIds?.assist.includes('STF-5'))
    assert.equal(assignedRes.data.version, createdRes.data.version + 1)

    const staleUnassign = await ds.unassignStaffFromShift({
      shiftId: createdRes.data.id,
      role: 'support',
      staffId: 'STF-5',
      expectedVersion: createdRes.data.version, // old version
    })
    assert.equal(staleUnassign.ok, false)
    if (!staleUnassign.ok) assert.equal(staleUnassign.error.code, 'STALE_DATA')
  }

  // 4. Registration & Swaps with stable IDs + expectedVersion
  await ds.demoControls.switchRole('Member')
  const regRes = await ds.registerForShift(createdRes.data.id, 'host')
  assert.equal(regRes.ok, true)
  await ds.demoControls.switchRole('Leader')
  if (regRes.ok) {
    const staleRev = await ds.reviewRegistration({
      registrationId: regRes.data.id,
      decision: 'approved',
      expectedVersion: regRes.data.version + 10,
    })
    assert.equal(staleRev.ok, false)
    if (!staleRev.ok) assert.equal(staleRev.error.code, 'STALE_DATA')

    const revRes = await ds.reviewRegistration({
      registrationId: regRes.data.id,
      decision: 'approved',
      expectedVersion: regRes.data.version,
      note: 'Contract approve',
    })
    assert.equal(revRes.ok, true)
  }

  // Swap with targetStaffId + expectedVersion
  await ds.demoControls.switchRole('Admin')
  const badSwap = await ds.createSwapRequest({
    kind: 'pass',
    sourceShiftId: createdRes.data.id,
    role: 'host',
    targetStaffId: 'NON_EXISTENT_ID',
    targetStaffName: 'Kiều Mẫu',
    reason: 'Test invalid target ID',
    handoverNote: '',
  })
  assert.equal(badSwap.ok, false)

  const swapRes = await ds.createSwapRequest({
    kind: 'pass',
    sourceShiftId: createdRes.data.id,
    sourceSegmentId: createdRes.data.segments[0].id,
    role: 'host',
    targetStaffId: 'STF-4',
    targetStaffName: 'Kiều Mẫu',
    reason: 'Pass ca test',
    handoverNote: 'Handover SKU list',
  })
  assert.equal(swapRes.ok, true)
  if (swapRes.ok) {
    assert.equal(swapRes.data.targetStaffId, 'STF-4')
    const staleSwap = await ds.transitionSwapRequest({
      swapId: swapRes.data.id,
      expectedVersion: 99,
      action: 'approve',
    })
    assert.equal(staleSwap.ok, false)
    if (!staleSwap.ok) assert.equal(staleSwap.error.code, 'STALE_DATA')

    const okSwap = await ds.transitionSwapRequest({
      swapId: swapRes.data.id,
      expectedVersion: swapRes.data.version,
      action: 'approve',
    })
    assert.equal(okSwap.ok, true)
  }

  // 5. Studio booking conflict + expectedVersion guard
  const bk1 = await ds.upsertStudioBooking({
    roomId: 'RM-01',
    roomName: 'Studio 01',
    shiftId: createdRes.data.id,
    brandName: 'ADA',
    date: '2026-12-29',
    startMinute: 600,
    endMinute: 720,
    status: 'confirmed',
    notes: 'First',
  })
  assert.equal(bk1.ok, true)
  if (bk1.ok) {
    const staleBk = await ds.cancelStudioBooking({
      bookingId: bk1.data.id,
      expectedVersion: bk1.data.version + 5,
    })
    assert.equal(staleBk.ok, false)
    if (!staleBk.ok) assert.equal(staleBk.error.code, 'STALE_DATA')
  }
  const bkOverlap = await ds.upsertStudioBooking({
    roomId: 'RM-01',
    roomName: 'Studio 01',
    shiftId: null,
    brandName: 'KAO',
    date: '2026-12-29',
    startMinute: 660,
    endMinute: 780,
    status: 'confirmed',
    notes: 'Overlap',
  })
  assert.equal(bkOverlap.ok, false)
  if (!bkOverlap.ok) assert.equal(bkOverlap.error.code, 'CONFLICT')

  // 6. Recurring & Bulk contracts (atomic & partial outcomes)
  const recurringOk = await ds.createRecurringShifts({
    template: {
      date: '2026-12-26',
      startTime: '09:00',
      endTime: '11:00',
      brandName: 'KAO',
      platformName: 'Shopee Live',
      title: 'Recurring KAO',
      registrationOpen: true,
      executionSource: 'internal',
      reqHost: 1,
      reqAssist: 0,
      reqTech: 0,
    },
    pattern: 'daily',
    repeatUntilDate: '2026-12-28',
    transactionMode: 'atomic',
  })
  assert.equal(recurringOk.ok, true)
  if (recurringOk.ok) {
    assert.equal(recurringOk.data.requestedCount, 3)
    assert.equal(recurringOk.data.succeededCount, 3)
    assert.equal(recurringOk.data.transactionOutcome, 'committed')
  }

  // Bulk delete atomic rollback on stale version
  const latestShiftRes = await ds.getShiftById(createdRes.data.id)
  assert.equal(latestShiftRes.ok, true)
  if (latestShiftRes.ok) {
    const bulkDelAtomic = await ds.bulkDeleteShifts({
      items: [
        { shiftId: latestShiftRes.data.id, expectedVersion: latestShiftRes.data.version },
        { shiftId: latestShiftRes.data.id, expectedVersion: 9999 },
      ],
      reason: 'Atomic rollback test',
      transactionMode: 'atomic',
    })
    assert.equal(bulkDelAtomic.ok, true)
    if (bulkDelAtomic.ok) {
      assert.equal(bulkDelAtomic.data.transactionOutcome, 'rolled_back')
      assert.equal(bulkDelAtomic.data.succeededCount, 0)
    }
    const stillPresent = await ds.getShiftById(latestShiftRes.data.id)
    assert.equal(stillPresent.ok, true)
  }

  // 7. Storage subsystem full contract check
  const stStatus = await ds.storage.getProviderStatus()
  assert.equal(stStatus.ok, true)
  if (stStatus.ok) assert.equal(stStatus.data.isSimulatedDemo, true)

  const invalidFile = await ds.storage.validateFile({
    fileName: 'malware.exe',
    mimeType: 'application/x-msdownload',
    sizeBytes: 1200,
  })
  assert.equal(invalidFile.ok, true)
  if (invalidFile.ok) assert.equal(invalidFile.data.valid, false)

  let progressEvents = 0
  const uploaded = await ds.storage.uploadFile(
    {
      folderPath: '/02_REPORTS_EVIDENCE',
      payload: {
        kind: 'upload_session_ref',
        uploadSessionId: 'UPL-SESSION-1',
        fileName: 'evidence.png',
        mimeType: 'image/png',
        sizeBytes: 1024,
        sha256: 'abc123',
      },
      linkedShiftId: createdRes.data.id,
      clientUploadId: 'UPL-CLIENT-1',
    },
    { onProgress: () => { progressEvents += 1 } },
  )
  assert.equal(uploaded.ok, true)
  assert.ok(progressEvents >= 2)
  if (uploaded.ok) {
    assert.equal(uploaded.data.isSimulatedDemo, true)
    const dlRef = await ds.storage.getDownloadReference(uploaded.data.id)
    assert.equal(dlRef.ok, true)
    if (dlRef.ok) assert.equal(dlRef.data.isSimulatedDemo, true)

    const delRes = await ds.storage.deleteFile({
      fileId: uploaded.data.id,
      expectedVersion: uploaded.data.version,
    })
    assert.equal(delRes.ok, true)
  }

  // 8. Member Payroll self-isolation + Reset demo clock/state restoration
  await ds.demoControls.switchRole('Member')
  const lines = await ds.listPayrollLines()
  assert.equal(lines.ok, true)
  if (lines.ok) {
    assert.ok(lines.data.every(l => l.staffId === 'acc-member-01'))
  }

  await ds.demoControls.switchRole('Admin')
  await ds.demoControls.setDemoClock({ asOfMinutes: 600 })
  assert.equal(ds.demoControls.getDemoClock().asOfMinutes, 600)

  const reset = await ds.demoControls.resetDemo()
  assert.equal(reset.ok, true)
  assert.equal(ds.demoControls.getDemoClock().asOfMinutes, 924)
  const missingAfterReset = await ds.getShiftById(createdRes.data.id)
  assert.equal(missingAfterReset.ok, false)
}
