import type { MaintenanceAction } from '@/lib/opsMaintenance'
import { createClient } from '@/lib/supabase/server'

export class MaintenanceApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, public readonly details?: string) {
    super(code)
  }
}

export function maintenanceErrorResponse(error: MaintenanceApiError) {
  return Response.json({
    ok: false, error: { code: error.code, details: error.details },
  }, { status: error.status, headers: { 'Cache-Control': 'private, no-store' } })
}

// Call with the session client, before making any change with service or provider credentials.
export async function assertMaintenanceWrite(action: MaintenanceAction, brandId: string | null = null) {
  let error
  try {
    const db = await createClient()
    const result = await db.rpc('ops_maintenance_assert_write', { p_action: action, p_brand_id: brandId })
    error = result.error
  } catch {
    throw new MaintenanceApiError(503, 'MAINTENANCE_POLICY_UNAVAILABLE')
  }
  if (!error) return
  if (error.code === 'PT423') throw new MaintenanceApiError(423, 'MAINTENANCE_WRITE_BLOCKED', error.details)
  if (error.code === '42501') throw new MaintenanceApiError(403, 'MAINTENANCE_PERMISSION_DENIED')
  throw new MaintenanceApiError(503, 'MAINTENANCE_POLICY_UNAVAILABLE')
}
