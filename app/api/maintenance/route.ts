import { hasExactOrigin, readJsonBody, RequestBodyError } from '@/lib/server/apiSecurity'
import { authorizationErrorResponse, isAuthorizationError, requireUser } from '@/lib/server/authGuards'
import { maintenanceCommand } from '@/lib/opsMaintenance'
import { MaintenanceApiError, maintenanceErrorResponse } from '@/lib/server/opsMaintenance'
import { createClient } from '@/lib/supabase/server'

const headers = { 'Cache-Control': 'private, no-store' }

function respond(data: unknown) {
  return Response.json({ ok: true, data }, { headers })
}

async function withActor(request: Request, work: () => Promise<Response>) {
  try {
    await requireUser(request)
    return await work()
  } catch (error) {
    if (isAuthorizationError(error)) return authorizationErrorResponse(error)
    if (error instanceof RequestBodyError) return maintenanceErrorResponse(new MaintenanceApiError(error.status, error.code))
    if (error instanceof MaintenanceApiError) return maintenanceErrorResponse(error)
    return maintenanceErrorResponse(new MaintenanceApiError(503, 'MAINTENANCE_SERVICE_UNAVAILABLE'))
  }
}

function check(error: { code: string } | null) {
  if (!error) return
  if (error.code === '42501') throw new MaintenanceApiError(403, 'MAINTENANCE_PERMISSION_DENIED')
  if (error.code === 'PT404') throw new MaintenanceApiError(404, 'MAINTENANCE_WINDOW_NOT_FOUND')
  if (error.code.startsWith('22') || error.code.startsWith('23')) {
    throw new MaintenanceApiError(400, 'MAINTENANCE_REQUEST_INVALID')
  }
  throw new MaintenanceApiError(503, 'MAINTENANCE_SERVICE_UNAVAILABLE')
}

export async function GET(request: Request) {
  return withActor(request, async () => {
    const { data, error } = await (await createClient()).rpc('ops_maintenance_feed')
    check(error)
    return respond(data)
  })
}

export async function POST(request: Request) {
  return withActor(request, async () => {
    if (!hasExactOrigin(request)) throw new MaintenanceApiError(403, 'MAINTENANCE_ORIGIN_INVALID')
    const payload = maintenanceCommand.safeParse(await readJsonBody(request, 512 * 1024))
    if (!payload.success) throw new MaintenanceApiError(400, 'MAINTENANCE_REQUEST_INVALID')
    const command = payload.data
    const db = await createClient()
    if ('phase' in command) {
      const { data, error } = await db.rpc('ops_maintenance_receipt', {
        p_id: command.id, p_phase: command.phase, p_action: command.operation,
        ...('token' in command && { p_token: command.token }),
      })
      check(error)
      return respond(data)
    }
    const { data, error } = await db.rpc('ops_maintenance_admin', { p_command: command })
    check(error)
    return respond(data)
  })
}
