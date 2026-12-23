import { assertMaintenanceWrite } from '@/lib/server/opsMaintenance'
import { createReportImageRouteHandler } from '@/lib/server/reportImageRouteHandler'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const handler = createReportImageRouteHandler({ checkMaintenance: assertMaintenanceWrite })

export const GET = handler.GET
export const POST = handler.POST
export const DELETE = handler.DELETE
