import assert from 'node:assert/strict'
import test from 'node:test'
import { createWorkforcePayrollHandler } from '@/lib/server/workforcePayrollHandler'
import { createHistoricalAttendanceHandler } from '@/lib/server/historicalAttendanceHandler'
import { MaintenanceApiError } from '@/lib/server/opsMaintenance'
import { maintenanceIctTimestamp } from '@/lib/opsMaintenance'

const resolveUser = async () => ({ id: 'auth-admin', businessUserId: 'admin', systemPermission: 'admin' as const })
const createRequest = (path: string, body: Record<string, unknown>) => new Request(`https://example.test${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

test('payroll enforcement returns 423 before using service credentials, even for Admin', async () => {
  const seen: string[] = []
  let usedDatabase = false
  const handler = createWorkforcePayrollHandler({
    resolveUser, isEnabled: () => true,
    createClient: () => { usedDatabase = true; throw new Error('Unexpected service connection') },
    checkMaintenance: async action => {
      seen.push(action)
      throw new MaintenanceApiError(423, 'MAINTENANCE_WRITE_BLOCKED')
    },
  })
  const response = await handler.POST(createRequest('/api/workforce/payroll', {
    action: 'create_period', period_start: '2026-12-01', period_end: '2026-12-31',
  }))
  assert.equal(response.status, 423)
  assert.equal((await response.json()).error.code, 'MAINTENANCE_WRITE_BLOCKED')
  assert.equal(usedDatabase, false)
  assert.deepEqual(seen, ['payroll'])
})

test('attendance import staging and confirmation are both gated before service writes', async () => {
  const seen: string[] = []
  const handler = createHistoricalAttendanceHandler({
    resolveUser, isEnabled: () => true,
    client: () => { assert.fail('Service connection opened during blocked maintenance') },
    checkMaintenance: async action => {
      seen.push(action)
      throw new MaintenanceApiError(423, 'MAINTENANCE_WRITE_BLOCKED')
    },
  })
  for (const action of ['preview', 'confirm_drafts']) {
    const response = await handler.POST(createRequest('/api/workforce/attendance-import', { action }))
    assert.equal(response.status, 423)
  }
  assert.deepEqual(seen, ['attendance', 'attendance'])
})

test('maintenance dates interpret dashboard inputs as ICT independently of device zone', () => {
  assert.equal(maintenanceIctTimestamp('2026-12-24T00:15'), '2026-12-23T17:15:00.000Z')
})
