export type MediaLease = {
  sessionId: string
  shiftId: string
  mediaPath: string
  mediaOrigin: string
  expiresAt: string
  whipUrl?: string
  whepUrl?: string
}

export function isMediaLeaseLive(lease: MediaLease | null | undefined, now = Date.now()): lease is MediaLease {
  if (!lease || !Number.isFinite(now) || typeof lease.expiresAt !== 'string') return false
  const expiry = Date.parse(lease.expiresAt)
  return Number.isFinite(expiry) && expiry > now
}

export function sameMediaLeaseScope(a: MediaLease, b: MediaLease): boolean {
  return a.sessionId === b.sessionId && a.shiftId === b.shiftId && a.mediaPath === b.mediaPath
    && a.mediaOrigin === b.mediaOrigin && a.whipUrl === b.whipUrl && a.whepUrl === b.whepUrl
}

export function mediaFrameFallbackAllowed(environment: string | undefined, explicitlyAllowed: string | undefined): boolean {
  if (explicitlyAllowed === 'false') return false
  return environment === 'development' || environment === 'test'
    || (environment === 'production' && explicitlyAllowed === 'true')
}

/** Single-flight publisher maintenance with independent lease-expiry check. */
export function startMediaLeaseMonitor<T extends MediaLease>(options: {
  read: () => T | null
  now?: () => number
  maintain: (lease: T) => Promise<void>
  expired: (lease: T) => void
  failed: (lease: T, cause: unknown) => void
  setInterval: (callback: () => void, ms: number) => number
  clearInterval: (id: number) => void
}) {
  let stopped = false
  let busy = false
  const now = options.now ?? Date.now
  const tick = async () => {
    if (stopped) return
    const lease = options.read()
    if (!lease) return
    if (!isMediaLeaseLive(lease, now())) {
      options.expired(lease)
      return
    }
    if (busy) return
    busy = true
    try { await options.maintain(lease) }
    catch (cause) {
      if (!stopped && options.read() === lease) options.failed(lease, cause)
    } finally { busy = false }
  }
  const interval = options.setInterval(() => { void tick() }, 1000)
  return () => {
    if (stopped) return
    stopped = true
    options.clearInterval(interval)
  }
}


/** Recover from a persistently disconnected peer, without restarting a healthy
 * session on a short network hiccup or reusing a prior session's timer. */
export function createMediaDisconnectWatchdog(graceMs = 5_000) {
  let previous: object | null = null
  let disconnectedSince: number | null = null
  return (peer: object | null, state: string | undefined, now: number): boolean => {
    if (peer !== previous) {
      previous = peer
      disconnectedSince = null
    }
    if (!peer || state !== 'disconnected' || !Number.isFinite(now)) {
      disconnectedSince = null
      return false
    }
    if (disconnectedSince === null || now < disconnectedSince) disconnectedSince = now
    if (now - disconnectedSince < graceMs) return false
    disconnectedSince = null
    return true
  }
}
