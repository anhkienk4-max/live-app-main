import { handleStudioGet, handleStudioPost } from '@/lib/server/v40StudioHandler'

export async function GET(request: Request) {
  return handleStudioGet(request)
}

export async function POST(request: Request) {
  return handleStudioPost(request)
}
