/** Resolve Agency membership through the same authenticated RPC contract used
 * by the W4 Workforce incident read model. No service-role data is read until
 * each candidate Agency has been checked for the current actor. */
export interface WorkforceAgencyScopeClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{
    data: unknown
    error: { code?: string } | null
  }>
}

export class WorkforceAgencyScopeError extends Error {
  constructor() {
    super('WORKFORCE_AGENCY_SCOPE_UNAVAILABLE')
    this.name = 'WorkforceAgencyScopeError'
  }
}

export function leaderCanReadWorkforceShift(
  shift: Parameters<typeof workforceShiftSource>[0],
  allowedAgencies: ReadonlySet<string>,
  internalAllowed: boolean,
): boolean {
  const source = workforceShiftSource(shift)
  return (source === 'internal' && internalAllowed) || (source === 'agency' && allowedAgencies.has(shift.authoritative_agency_id!))
}

export async function resolveLeaderInternalScope(client: WorkforceAgencyScopeClient): Promise<boolean> {
  const result = await client.rpc('rc19_current_workforce_internal_allowed', {})
  if (result.error || typeof result.data !== 'boolean') throw new WorkforceAgencyScopeError()
  return result.data
}

/** Unknown or contradictory source records must not enter a Leader's scope. */
export function workforceShiftSource(shift: {
  execution_source?: string | null
  authoritative_agency_id?: string | null
}): 'internal' | 'agency' | 'unresolved' {
  if (shift.execution_source === 'internal' && !shift.authoritative_agency_id) return 'internal'
  if (shift.execution_source === 'agency' && shift.authoritative_agency_id) return 'agency'
  return 'unresolved'
}

export async function resolveLeaderWorkforceAgencyIds(
  client: WorkforceAgencyScopeClient,
  month: string,
  candidateAgencyIds: readonly string[],
): Promise<Set<string>> {
  const allowed = new Set<string>()
  for (const agencyId of [...new Set(candidateAgencyIds)].sort()) {
    let result: Awaited<ReturnType<WorkforceAgencyScopeClient['rpc']>>
    try {
      result = await client.rpc('rc19_workforce_incident_monthly_v2', {
        p_month: month,
        p_staff_id: null,
        p_brand_id: null,
        p_role: null,
        p_agency_id: agencyId,
        p_platform_id: null,
        p_review_state: null,
        p_incident_type: null,
        p_limit: 1,
        p_offset: 0,
      })
    } catch {
      throw new WorkforceAgencyScopeError()
    }
    if (result.error?.code === '42501') continue
    if (result.error) throw new WorkforceAgencyScopeError()
    allowed.add(agencyId)
  }
  return allowed
}
