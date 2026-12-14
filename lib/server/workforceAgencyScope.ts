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
