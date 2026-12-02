import { createMediaHealthHandler } from '@/lib/server/mediaHealthHandler'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const handler = createMediaHealthHandler()

export async function GET(request: Request): Promise<Response> {
  return handler.GET(request)
}
