/** Browser-only read queue. Keep the existing concurrency cap and fail closed
 * on a deadline or caller cancellation, including while waiting for a slot. */
export class ReadDeadlineError extends Error {
  constructor() { super('LIST_READ_TIMEOUT'); this.name = 'ReadDeadlineError' }
}

export function createBoundedReadQueue(limit: number, timeoutMs: number) {
  if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('INVALID_READ_QUEUE_CONFIGURATION')
  }
  let active = 0
  const waiting: Array<() => void> = []

  const acquire = (signal: AbortSignal): Promise<void> => {
    signal.throwIfAborted()
    if (active < limit) {
      active++
      return Promise.resolve()
    }
    return new Promise<void>((resolve, reject) => {
      const grant = () => {
        signal.removeEventListener('abort', cancel)
        resolve()
      }
      const cancel = () => {
        const index = waiting.indexOf(grant)
        if (index !== -1) waiting.splice(index, 1)
        reject(signal.reason)
      }
      waiting.push(grant)
      signal.addEventListener('abort', cancel, { once: true })
      if (signal.aborted) cancel()
    })
  }
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else active--
  }

  return async function run<T>(task: (signal: AbortSignal) => Promise<T>, caller?: AbortSignal): Promise<T> {
    caller?.throwIfAborted()
    const controller = new AbortController()
    const deadline = new ReadDeadlineError()
    const onAbort = () => controller.abort(caller?.reason)
    caller?.addEventListener('abort', onAbort, { once: true })
    if (caller?.aborted) onAbort()
    const timer = setTimeout(() => controller.abort(deadline), timeoutMs)
    let acquired = false
    try {
      await acquire(controller.signal)
      acquired = true
      controller.signal.throwIfAborted()
      // Native fetch/response body consumption honors this signal. Do not
      // release the occupied slot while a transport is still outstanding.
      const result = await task(controller.signal)
      controller.signal.throwIfAborted()
      return result
    } catch (error) {
      if (controller.signal.aborted) throw controller.signal.reason
      throw error
    } finally {
      clearTimeout(timer)
      caller?.removeEventListener('abort', onAbort)
      if (acquired) release()
    }
  }
}
