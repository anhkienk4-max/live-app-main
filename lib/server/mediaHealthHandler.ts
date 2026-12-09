import 'server-only'
import {
  authorizationErrorResponse,
  isAuthorizationError,
  requireUser,
  type ServerUserResolver,
} from '@/lib/server/authGuards'
import {
  loadLiveSessionMediaSettings,
  loadMediaKeySettings,
  resolveServerMediaIceServers,
  type MediaSigningSettings,
} from '@/lib/server/mediaViewerKey'

type MediaHealthDependencies = {
  resolveUser?: ServerUserResolver
  settings?: (env?: NodeJS.ProcessEnv) => MediaSigningSettings
  env?: () => NodeJS.ProcessEnv
}

const headers = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Cookie',
}

function collectSchemes(urls: string | string[]): string[] {
  const list = Array.isArray(urls) ? urls : [urls]
  return list
    .map(item => item.split(':', 1)[0]?.toLowerCase() ?? '')
    .filter(Boolean)
}

function hasTcpOrTlsTurn(urls: string | string[]): { hasTurns: boolean; hasTurnTcp: boolean } {
  const list = Array.isArray(urls) ? urls : [urls]
  let hasTurns = false
  let hasTurnTcp = false
  for (const raw of list) {
    const lower = raw.toLowerCase()
    if (lower.startsWith('turns:')) hasTurns = true
    if ((lower.startsWith('turn:') || lower.startsWith('turns:')) && lower.includes('transport=tcp')) {
      hasTurnTcp = true
    }
  }
  return { hasTurns, hasTurnTcp }
}

export function evaluateMediaWanReadiness(
  env: NodeJS.ProcessEnv = process.env,
  resolveSettings?: (targetEnv?: NodeJS.ProcessEnv) => MediaSigningSettings,
) {
  const loader = resolveSettings ?? (
    env.MEDIA_DEV_EPHEMERAL_KEY_ENABLED === 'true'
    && !env.VERCEL_ENV
    && env.VERCEL !== '1'
    && env.NODE_ENV !== 'production'
      ? loadLiveSessionMediaSettings
      : loadMediaKeySettings
  )

  let settings: MediaSigningSettings | null = null
  let signingErrorCode: string | null = null
  try {
    settings = loader(env)
  } catch (error) {
    signingErrorCode = error instanceof Error && /^[A-Z0-9_]+$/.test(error.message)
      ? error.message
      : 'MEDIA_SIGNING_CONFIG_INVALID'
  }

  let iceServers: ReturnType<typeof resolveServerMediaIceServers> = []
  let iceErrorCode: string | null = null
  if (settings) {
    try {
      iceServers = resolveServerMediaIceServers({
        mediaOrigin: settings.mediaOrigin,
        sub: 'health-probe',
        now: Date.now(),
        ttlSeconds: 60,
        env,
      })
    } catch (error) {
      iceErrorCode = error instanceof Error && /^[A-Z0-9_]+$/.test(error.message)
        ? error.message
        : 'MEDIA_ICE_CONFIG_INVALID'
    }
  }

  const allSchemes = new Set<string>()
  let hasTurns = false
  let hasTurnTcp = false
  for (const server of iceServers) {
    for (const scheme of collectSchemes(server.urls)) {
      allSchemes.add(scheme)
    }
    const turnTransport = hasTcpOrTlsTurn(server.urls)
    if (turnTransport.hasTurns) hasTurns = true
    if (turnTransport.hasTurnTcp) hasTurnTcp = true
  }

  const appOriginHttps = Boolean(settings?.appOrigin.startsWith('https://'))
  const mediaOriginHttps = Boolean(settings?.mediaOrigin.startsWith('https://'))
  const originIsolated = Boolean(settings && settings.appOrigin !== settings.mediaOrigin)
  const turnConfigured = allSchemes.has('turn') || allSchemes.has('turns')
  const stunConfigured = allSchemes.has('stun') || allSchemes.has('stuns')
  const devEphemeralActive = env.MEDIA_DEV_EPHEMERAL_KEY_ENABLED === 'true' && !settings?.appOrigin.startsWith('https://')

  const blockers: string[] = []
  if (signingErrorCode) blockers.push(signingErrorCode)
  if (iceErrorCode) blockers.push(iceErrorCode)
  if (settings && !appOriginHttps) blockers.push('APP_ORIGIN_NOT_HTTPS')
  if (settings && !mediaOriginHttps) blockers.push('MEDIA_ORIGIN_NOT_HTTPS')
  if (settings && !originIsolated) blockers.push('MEDIA_ORIGIN_COLLISION')
  if (!turnConfigured) blockers.push('TURN_RELAY_NOT_CONFIGURED')
  if (devEphemeralActive) blockers.push('MEDIA_DEV_EPHEMERAL_KEY_ACTIVE')

  return {
    ok: signingErrorCode === null && iceErrorCode === null,
    media_signing_ready: settings !== null && signingErrorCode === null,
    app_origin_https: appOriginHttps,
    media_origin_https: mediaOriginHttps,
    origin_isolated: originIsolated,
    stun_configured: stunConfigured,
    turn_configured: turnConfigured,
    turn_tls_configured: hasTurns,
    turn_tcp_configured: hasTurnTcp,
    ice_schemes: [...allSchemes].sort(),
    ice_server_count: iceServers.length,
    wan_ready_for_validation: blockers.length === 0,
    actual_wan_verified: false,
    release_status: 'HOLD_NO_GO' as const,
    blockers,
  }
}

export function createMediaHealthHandler(deps: MediaHealthDependencies = {}) {
  return {
    async GET(request: Request): Promise<Response> {
      try {
        await requireUser(request, deps.resolveUser)
      } catch (error) {
        if (isAuthorizationError(error)) {
          return authorizationErrorResponse(error)
        }
        return Response.json({ ok: false, error: { code: 'MEDIA_HEALTH_AUTH_FAILED' } }, { status: 401, headers })
      }

      const env = deps.env ? deps.env() : process.env
      const telemetry = evaluateMediaWanReadiness(env, deps.settings)
      return Response.json(telemetry, { status: telemetry.ok ? 200 : 503, headers })
    },
  }
}
