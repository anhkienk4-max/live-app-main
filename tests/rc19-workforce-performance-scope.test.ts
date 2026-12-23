import assert from 'node:assert/strict'
import test from 'node:test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createWorkforcePerformanceHandler } from '@/lib/server/workforcePerformanceHandler'
import type { AuthenticatedServerUser } from '@/lib/server/authGuards'

type Row = Record<string, unknown>
function memoryDb(tables: Record<string, Row[]>, shiftReads: Array<string[]> = []) {
  return {
    from(table: string) {
      const filters: Array<(row: Row) => boolean> = []
      const query = {
        select() { return query },
        eq(field: string, value: unknown) { filters.push(row => row[field] === value); return query },
        is(field: string, value: unknown) { filters.push(row => row[field] === value); return query },
        gte(field: string, value: unknown) { filters.push(row => String(row[field]) >= String(value)); return query },
        lte(field: string, value: unknown) { filters.push(row => String(row[field]) <= String(value)); return query },
        in(field: string, values: unknown[]) {
          if (table === 'shifts' && field === 'id') shiftReads.push(values.map(String))
          filters.push(row => values.includes(row[field]))
          return query
        },
        order() { return query },
        range(first: number, last: number) {
          const rows = (tables[table] ?? []).filter(row => filters.every(filter => filter(row)))
          return Promise.resolve({ data: rows.slice(first, last + 1), count: rows.length, error: null })
        },
      }
      return query
    },
  } as unknown as SupabaseClient
}

const leader: AuthenticatedServerUser = {
  id: 'auth-leader', businessUserId: 'leader-1', systemPermission: 'leader',
}
const request = () => new Request(
  'https://ops.example/api/workforce/performance?staff_id=staff-x&role=host&period=2026-05',
)
const scopeClient = (allowedAgencies: Set<string>) => ({
  rpc: async (name: string, args: Record<string, unknown>) => name === 'rc19_current_leader_brand_ids'
    ? { data: ['brand-x'], error: null }
    : allowedAgencies.has(String(args.p_agency_id))
      ? { data: {}, error: null }
      : { data: null, error: { code: '42501' } },
})

const baseTables = (shifts: Row[]) => ({
  shifts,
  shift_registrations: [],
  shift_staffing_segments: [],
  workforce_actual_segments: [],
})

test('Leader performance keeps same-Brand shifts inside current Agency membership', async () => {
  const shifts = [
    { id: 'shift-x', date: '2026-05-01', start_at: '2026-05-01T10:00:00Z', status: 'completed',
      brand_id: 'brand-x', execution_source: 'agency', authoritative_agency_id: 'agency-x', host_id: 'staff-x', deleted_at: null, archived_at: null },
    { id: 'shift-y', date: '2026-05-02', start_at: '2026-05-02T10:00:00Z', status: 'completed',
      brand_id: 'brand-x', execution_source: 'agency', authoritative_agency_id: 'agency-y', host_id: 'staff-x', deleted_at: null, archived_at: null },
  ]
  const reads: string[][] = []
  const handler = createWorkforcePerformanceHandler({
    createClient: () => memoryDb(baseTables(shifts), reads),
    createScopeClient: async () => scopeClient(new Set(['agency-x'])),
    resolveUser: async () => leader,
    isEnabled: () => true,
    lateGraceMinutes: () => 5,
  })
  const response = await handler.GET(request())
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
  const body = await response.json() as { performance: { assignedShifts: number } }
  assert.equal(body.performance.assignedShifts, 1)
  assert.deepEqual(reads, [['shift-x']])
})

test('Leader performance rejects the response if Agency membership is revoked during the read', async () => {
  const shifts = [{ id: 'shift-x', date: '2026-05-01', start_at: '2026-05-01T10:00:00Z', status: 'completed',
    brand_id: 'brand-x', execution_source: 'agency', authoritative_agency_id: 'agency-x', host_id: 'staff-x', deleted_at: null, archived_at: null }]
  let agencyChecks = 0
  const handler = createWorkforcePerformanceHandler({
    createClient: () => memoryDb(baseTables(shifts)),
    createScopeClient: async () => ({
      rpc: async (name: string, args: Record<string, unknown>) => {
        if (name === 'rc19_current_leader_brand_ids') return { data: ['brand-x'], error: null }
        agencyChecks++
        return agencyChecks === 1 && args.p_agency_id === 'agency-x'
          ? { data: {}, error: null }
          : { data: null, error: { code: '42501' } }
      },
    }),
    resolveUser: async () => leader,
    isEnabled: () => true,
    lateGraceMinutes: () => 5,
  })
  const response = await handler.GET(request())
  assert.equal(response.status, 409)
  assert.equal((await response.json()).error.code, 'WORKFORCE_LEADER_SCOPE_CHANGED')
})

test('performance punctuality uses the registered staffing segment start and preserves seconds', async () => {
  const shifts = [{ id: 'shift-segment', date: '2026-05-01', start_at: '2026-05-01T10:00:00Z', status: 'completed',
    brand_id: 'brand-x', execution_source: 'agency', authoritative_agency_id: 'agency-x', host_id: 'staff-x', deleted_at: null, archived_at: null }]
  const tables = {
    ...baseTables(shifts),
    shift_registrations: [{ id: 'registration-late-segment', shift_id: 'shift-segment',
      staffing_segment_id: 'segment-late', user_id: 'staff-x', operational_role: 'host', status: 'approved' }],
    shift_staffing_segments: [{ id: 'segment-late', shift_id: 'shift-segment',
      start_at: '2026-05-01T13:00:00Z', end_at: '2026-05-01T15:00:00Z', segment_index: 2 }],
    workforce_actual_segments: [{ id: 'actual-late-segment', shift_id: 'shift-segment', staff_id: 'staff-x',
      assignment_id: 'registration-late-segment', operational_role: 'host', event_kind: 'worked',
      review_status: 'approved', actual_start_at: '2026-05-01T13:00:30Z', actual_end_at: '2026-05-01T13:20:30Z' }],
  }
  const handler = createWorkforcePerformanceHandler({
    createClient: () => memoryDb(tables),
    resolveUser: async () => ({ id: 'auth-staff', businessUserId: 'staff-x', systemPermission: 'member' }),
    isEnabled: () => true,
    lateGraceMinutes: () => 5,
  })
  const response = await handler.GET(request())
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()))
  const body = await response.json() as { performance: {
    assignedAssignments: number; punctualityPct: number | null; approvedActualSeconds: number
    assignmentResults: Array<{ assignmentId: string | null; staffingSegmentId: string | null }>
  } }
  assert.equal(body.performance.assignedAssignments, 1)
  assert.equal(body.performance.punctualityPct, 100)
  assert.equal(body.performance.approvedActualSeconds, 1200)
  assert.deepEqual(body.performance.assignmentResults.map(row => [row.assignmentId, row.staffingSegmentId]),
    [['registration-late-segment', 'segment-late']])
})
