/**
 * WebRTC WHIP / WHEP client for ADA Monitor real-time livestream sharing (#189).
 * Implements IETF WebRTC HTTP Ingestion Protocol (WHIP) and WebRTC HTTP Egress Protocol (WHEP)
 * compatible with MediaMTX and modern WebRTC media servers.
 */

type Protocol = 'whip' | 'whep'

type SessionOptions = {
  pc: RTCPeerConnection
  endpoint: string
  token: string
  protocol: Protocol
  prepare: () => void
  signal?: AbortSignal
  onConnectionStateChange?: (state: RTCPeerConnectionState) => void
  negotiationTimeoutMs?: number
  cleanupTimeoutMs?: number
}

function endpointUrl(value: string, protocol: Protocol): URL {
  const url = new URL(value)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
    || url.username || url.password || url.search || url.hash
    || !url.pathname.endsWith('/' + protocol)) throw new Error('MEDIA_ENDPOINT_INVALID')
  return url
}

export function sessionResourceUrl(endpoint: URL, location: string | null): string {
  if (!location) throw new Error('MEDIA_SESSION_LOCATION_INVALID')
  const url = new URL(location, endpoint)
  const prefix = endpoint.pathname + '/'
  const id = url.pathname.slice(prefix.length)
  if (url.origin !== endpoint.origin || url.username || url.password || url.search || url.hash
    || !url.pathname.startsWith(prefix) || !/^[a-zA-Z0-9_-]+$/u.test(id)) {
    throw new Error('MEDIA_SESSION_LOCATION_INVALID')
  }
  return url.href
}

function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('MEDIA_NEGOTIATION_ABORTED'))
    signal.addEventListener('abort', abort, { once: true })
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
    if (signal.aborted) abort()
  })
}

function waitForIce(pc: RTCPeerConnection, signal: AbortSignal): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      pc.removeEventListener('icegatheringstatechange', change)
      signal.removeEventListener('abort', abort)
    }
    const change = () => {
      if (pc.iceGatheringState === 'complete') { cleanup(); resolve() }
    }
    const abort = () => { cleanup(); reject(new Error('MEDIA_NEGOTIATION_ABORTED')) }
    pc.addEventListener('icegatheringstatechange', change)
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else change()
  })
}

export async function negotiateRtcSession(options: SessionOptions) {
  const { pc, token, protocol } = options
  let locationUrl: string | null = null
  let stopPromise: Promise<void> | null = null
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const deadline = setTimeout(cancel, options.negotiationTimeoutMs ?? 20_000)
  options.signal?.addEventListener('abort', cancel, { once: true })
  if (options.signal?.aborted) cancel()
  const signal = controller.signal
  const check = () => { if (signal.aborted) throw new Error('MEDIA_NEGOTIATION_ABORTED') }
  const stop = () => {
    if (stopPromise) return stopPromise
    pc.onconnectionstatechange = null
    pc.ontrack = null
    pc.close()
    options.signal?.removeEventListener('abort', onExternalAbort)
    stopPromise = (async () => {
      if (!locationUrl) return
      // Best effort remote teardown; local capture/receive stops immediately even offline.
      await fetch(locationUrl, {
        method: 'DELETE', redirect: 'error', credentials: 'omit', keepalive: true,
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(options.cleanupTimeoutMs ?? 5_000),
      }).catch(() => undefined)
    })()
    return stopPromise
  }
  const onExternalAbort = () => { void stop() }
  try {
    check()
    const endpoint = endpointUrl(options.endpoint, protocol)
    options.prepare()
    const offer = await abortable(pc.createOffer(), signal)
    check()
    await abortable(pc.setLocalDescription(offer), signal)
    // No trickle PATCH implementation: do not send an incomplete candidate set.
    await waitForIce(pc, signal)
    check()
    const sdp = pc.localDescription?.sdp
    if (!sdp) throw new Error('SDP_OFFER_FAILED')
    const response = await fetch(endpoint.href, {
      method: 'POST', redirect: 'error', credentials: 'omit',
      headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${token}` },
      body: sdp, signal,
    })
    if (response.status === 409 && protocol === 'whip') throw new Error('DUPLICATE_ACTIVE_PUBLISHER')
    if (response.status === 404 && protocol === 'whep') throw new Error('MEDIA_SESSION_NOT_ACTIVE')
    if (response.status === 401 || response.status === 403) {
      throw new Error(protocol === 'whip' ? 'MEDIA_PERMISSION_DENIED' : 'MEDIA_VIEWER_DENIED')
    }
    if (response.status !== 201) throw new Error(`${protocol.toUpperCase()}_OFFER_FAILED:${response.status}`)
    locationUrl = sessionResourceUrl(endpoint, response.headers.get('location'))
    check()
    if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/sdp') {
      throw new Error('MEDIA_ANSWER_CONTENT_TYPE_INVALID')
    }
    const answer = await abortable(response.text(), signal)
    check()
    if (!answer.trim()) throw new Error('MEDIA_ANSWER_EMPTY')
    await abortable(pc.setRemoteDescription({ type: 'answer', sdp: answer }), signal)
    check()
    pc.onconnectionstatechange = () => options.onConnectionStateChange?.(pc.connectionState)
    options.signal?.addEventListener('abort', onExternalAbort, { once: true })
    return { pc, locationUrl, get connectionState() { return pc.connectionState }, stop }
  } catch (error) {
    await stop()
    throw error
  } finally {
    clearTimeout(deadline)
    options.signal?.removeEventListener('abort', cancel)
  }
}

export interface WhipPublishOptions {
  stream: MediaStream
  whipUrl: string
  token: string
  iceServers?: RTCIceServer[]
  onConnectionStateChange?: (state: RTCPeerConnectionState) => void
  signal?: AbortSignal
}

export interface WhipPublisherHandle {
  pc: RTCPeerConnection
  locationUrl: string
  connectionState: RTCPeerConnectionState
  stop: () => Promise<void>
}

export interface WhepSubscribeOptions {
  whepUrl: string
  token: string
  iceServers?: RTCIceServer[]
  onTrack: (track: MediaStreamTrack, stream: MediaStream) => void
  onConnectionStateChange?: (state: RTCPeerConnectionState) => void
  signal?: AbortSignal
}

export interface WhepSubscriberHandle {
  pc: RTCPeerConnection
  locationUrl: string
  connectionState: RTCPeerConnectionState
  stop: () => Promise<void>
}

const ALLOWED_ICE_SCHEMES = /^(?:stuns?|turns?):/iu
const DEFAULT_WAN_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
]

function sanitizeIceServer(entry: unknown): RTCIceServer | null {
  if (!entry || typeof entry !== 'object') return null
  const candidate = entry as Record<string, unknown>
  const rawUrls = typeof candidate.urls === 'string'
    ? [candidate.urls]
    : Array.isArray(candidate.urls)
      ? candidate.urls.filter((u): u is string => typeof u === 'string')
      : []
  const validUrls = rawUrls.map(u => u.trim()).filter(u => u.length > 0 && ALLOWED_ICE_SCHEMES.test(u))
  if (validUrls.length === 0) return null
  const server: RTCIceServer = { urls: validUrls.length === 1 ? validUrls[0] : validUrls }
  if (typeof candidate.username === 'string' && candidate.username.trim().length > 0) {
    server.username = candidate.username
  }
  if (typeof candidate.credential === 'string' && candidate.credential.length > 0) {
    server.credential = candidate.credential
  }
  return server
}

function assertNoPublicTurnSecret(env?: Record<string, string | undefined>) {
  if (
    env?.NEXT_PUBLIC_MEDIA_TURN_SHARED_SECRET?.trim()
    || env?.NEXT_PUBLIC_MEDIA_TURN_SECRET?.trim()
  ) {
    throw new Error('MEDIA_PUBLIC_TURN_SECRET_FORBIDDEN')
  }
}

function parseConfiguredIceServers(rawEnv?: string): RTCIceServer[] {
  const trimmed = rawEnv?.trim()
  if (!trimmed) return []
  let entries: unknown[]
  if (trimmed.startsWith('[')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      throw new Error('MEDIA_ICE_SERVERS_INVALID')
    }
    if (!Array.isArray(parsed)) {
      throw new Error('MEDIA_ICE_SERVERS_INVALID')
    }
    entries = parsed
  } else {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (!Array.isArray(parsed)) {
        throw new Error('MEDIA_ICE_SERVERS_INVALID')
      }
      entries = parsed
    } catch {
      entries = trimmed.split(',').map(url => ({ urls: url.trim() })).filter(item => item.urls.length > 0)
    }
  }
  const sanitized: RTCIceServer[] = []
  for (const item of entries) {
    if (
      item
      && typeof item === 'object'
      && 'credential' in item
      && typeof (item as Record<string, unknown>).credential === 'string'
      && ((item as Record<string, unknown>).credential as string).length > 0
    ) {
      throw new Error('MEDIA_PUBLIC_TURN_SECRET_FORBIDDEN')
    }
    const clean = sanitizeIceServer(item)
    if (!clean) {
      throw new Error('MEDIA_ICE_SERVERS_INVALID')
    }
    sanitized.push(clean)
  }
  return sanitized
}

/**
 * Resolves validated ICE servers for WHIP/WHEP negotiation.
 * - Rejects non-STUN/TURN URL schemes fail-closed.
 * - Rejects static TURN credentials embedded in NEXT_PUBLIC_* variables fail-closed.
 * - Uses empty ICE server list on loopback endpoints unless explicitly provided
 *   so isolated/loopback sessions avoid unnecessary external STUN timeouts.
 * - Supports explicit per-session short-lived server-issued TURN/STUN servers
 *   or public STUN lists via NEXT_PUBLIC_MEDIA_ICE_SERVERS for WAN NAT traversal.
 */
export function resolveWebRtcIceServers(
  endpoint: string,
  explicitIceServers?: RTCIceServer[],
  envConfig: string | undefined = typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_MEDIA_ICE_SERVERS : undefined,
): RTCIceServer[] {
  if (typeof process !== 'undefined' && process.env) {
    assertNoPublicTurnSecret(process.env)
  }
  if (Array.isArray(explicitIceServers)) {
    const validated: RTCIceServer[] = []
    for (const entry of explicitIceServers) {
      const clean = sanitizeIceServer(entry)
      if (!clean) {
        throw new Error('MEDIA_ICE_SERVERS_INVALID')
      }
      validated.push(clean)
    }
    return validated
  }
  const configured = parseConfiguredIceServers(envConfig)
  if (configured.length > 0) return configured
  try {
    const parsed = new URL(endpoint)
    if (['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) {
      return []
    }
  } catch {
    // Endpoint validation occurs inside negotiateRtcSession.
  }
  return DEFAULT_WAN_ICE_SERVERS
}

export function isWebRtcSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.RTCPeerConnection !== 'undefined'
}

/** Publishes captured video and optional audio through an authorized WHIP session. */
export async function publishWhipSession(options: WhipPublishOptions): Promise<WhipPublisherHandle> {
  if (!isWebRtcSupported()) throw new Error('WEBRTC_UNSUPPORTED')
  const iceServers = resolveWebRtcIceServers(options.whipUrl, options.iceServers)
  const pc = new RTCPeerConnection({ iceServers })
  return negotiateRtcSession({
    pc, protocol: 'whip', endpoint: options.whipUrl, token: options.token,
    signal: options.signal, onConnectionStateChange: options.onConnectionStateChange,
    prepare: () => { options.stream.getTracks().forEach(track => pc.addTrack(track, options.stream)) },
  })
}

/** Receives authorized video and audio through a WHEP session. */
export async function subscribeWhepSession(options: WhepSubscribeOptions): Promise<WhepSubscriberHandle> {
  if (!isWebRtcSupported()) throw new Error('WEBRTC_UNSUPPORTED')
  const iceServers = resolveWebRtcIceServers(options.whepUrl, options.iceServers)
  const pc = new RTCPeerConnection({ iceServers })
  return negotiateRtcSession({
    pc, protocol: 'whep', endpoint: options.whepUrl, token: options.token,
    signal: options.signal, onConnectionStateChange: options.onConnectionStateChange,
    prepare: () => {
      pc.addTransceiver('video', { direction: 'recvonly' })
      pc.addTransceiver('audio', { direction: 'recvonly' })
      pc.ontrack = event => {
        const stream = event.streams[0] ?? new MediaStream([event.track])
        options.onTrack(event.track, stream)
      }
    },
  })
}

/**
 * Generates an RFC-compliant synthetic WebRTC SDP offer string with video and audio m-lines.
 * Useful for automated Node.js protocol verification without a headless browser window.
 */
export function generateSyntheticSdpOffer(options: {
  sessionId?: string
  ufrag?: string
  pwd?: string
  includeAudio?: boolean
} = {}): string {
  const sessId = options.sessionId ?? '1234567890123456'
  const ufrag = options.ufrag ?? 'ada_ufrag_01'
  const pwd = options.pwd ?? 'ada_pwd_01234567890123456'
  const audio = options.includeAudio ?? true

  const lines = [
    'v=0',
    `o=- ${sessId} 2 IN IP4 127.0.0.1`,
    's=-',
    't=0 0',
    'a=group:BUNDLE 0' + (audio ? ' 1' : ''),
    'a=msid-semantic: WMS *',
    // Video m-line
    'm=video 9 UDP/TLS/RTP/SAVPF 96',
    'c=IN IP4 0.0.0.0',
    'a=rtcp:9 IN IP4 0.0.0.0',
    `a=ice-ufrag:${ufrag}`,
    `a=ice-pwd:${pwd}`,
    'a=ice-options:trickle',
    'a=fingerprint:sha-256 00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF',
    'a=setup:actpass',
    'a=mid:0',
    'a=sendonly',
    'a=rtcp-mux',
    'a=rtpmap:96 H264/90000',
    'a=fmtp:96 level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f',
  ]

  if (audio) {
    lines.push(
      // Audio m-line
      'm=audio 9 UDP/TLS/RTP/SAVPF 111',
      'c=IN IP4 0.0.0.0',
      'a=rtcp:9 IN IP4 0.0.0.0',
      `a=ice-ufrag:${ufrag}`,
      `a=ice-pwd:${pwd}`,
      'a=ice-options:trickle',
      'a=fingerprint:sha-256 00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF',
      'a=setup:actpass',
      'a=mid:1',
      'a=sendonly',
      'a=rtcp-mux',
      'a=rtpmap:111 opus/48000/2',
      'a=fmtp:111 minptime=10;useinbandfec=1',
    )
  }

  return lines.join('\r\n') + '\r\n'
}
