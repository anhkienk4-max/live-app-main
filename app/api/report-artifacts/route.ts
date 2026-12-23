import { assertMaintenanceWrite } from '@/lib/server/opsMaintenance'
import { createReportArtifactRouteHandler } from '@/lib/server/reportArtifactRouteHandler'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const handler = createReportArtifactRouteHandler({ checkMaintenance: assertMaintenanceWrite })

export const GET = handler.GET
export const POST = handler.POST
export const DELETE = handler.DELETE
