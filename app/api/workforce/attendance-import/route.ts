import { assertMaintenanceWrite } from '@/lib/server/opsMaintenance'
import { createHistoricalAttendanceHandler } from '@/lib/server/historicalAttendanceHandler'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const handler = createHistoricalAttendanceHandler({ checkMaintenance: assertMaintenanceWrite })
export const GET = handler.GET
export const POST = handler.POST
