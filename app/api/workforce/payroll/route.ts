import { assertMaintenanceWrite } from '@/lib/server/opsMaintenance'
import { createWorkforcePayrollHandler } from '@/lib/server/workforcePayrollHandler'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const handler = createWorkforcePayrollHandler({ checkMaintenance: assertMaintenanceWrite })

export async function GET(request: Request): Promise<Response> {
  return handler.GET(request)
}

export async function POST(request: Request): Promise<Response> {
  return handler.POST(request)
}
