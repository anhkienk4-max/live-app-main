import { handleRulesGet, handleRulesPost } from '@/lib/server/v40RulesHandler'

export async function GET(request: Request) {
  return handleRulesGet(request)
}

export async function POST(request: Request) {
  return handleRulesPost(request)
}
