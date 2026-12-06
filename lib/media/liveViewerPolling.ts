/** Keep session discovery/renewal independent from optional HTTP frame transport. */
export function startLiveViewerPolling(options: {
  poll: () => Promise<unknown>
  canPoll: () => boolean
  setInterval: (callback: () => void, ms: number) => number
  clearInterval: (id: number) => void
}) {
  let stopped = false
  let inFlight = false
  const tick = async () => {
    if (stopped || inFlight || !options.canPoll()) return
    inFlight = true
    try { await options.poll() }
    catch { /* The next authorized poll can recover from a transient failure. */ }
    finally { inFlight = false }
  }
  void tick()
  const interval = options.setInterval(() => { void tick() }, 1500)
  return () => {
    if (stopped) return
    stopped = true
    options.clearInterval(interval)
  }
}
