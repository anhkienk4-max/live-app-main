import test from 'node:test'
import assert from 'node:assert/strict'
import { createBoundedReadQueue, ReadDeadlineError, withReadDeadline } from '../lib/services/boundedReadQueue.ts'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason)
    else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}

test('two active requests keep FIFO order and never exceed the cap', async () => {
  const run = createBoundedReadQueue(2, 2000)
  const gates = [deferred(), deferred(), deferred()]
  const started: number[] = []
  const tasks = gates.map((gate, index) => run(async () => {
    started.push(index)
    await gate.promise
    return index
  }))
  await Promise.resolve()
  assert.deepEqual(started, [0, 1])
  gates[0].resolve()
  assert.equal(await tasks[0], 0)
  await Promise.resolve()
  assert.deepEqual(started, [0, 1, 2])
  gates[1].resolve()
  gates[2].resolve()
  assert.deepEqual(await Promise.all(tasks), [0, 1, 2])
})

test('queued cancellation removes the request and does not consume a slot', async () => {
  const run = createBoundedReadQueue(1, 2000)
  const gate = deferred()
  const first = run(async () => gate.promise)
  const controller = new AbortController()
  let canceledStarted = false
  const canceled = run(async () => { canceledStarted = true }, controller.signal)
  const rejected = assert.rejects(canceled, { name: 'AbortError' })
  const third = run(async () => 'next')
  controller.abort()
  await rejected
  gate.resolve()
  await first
  assert.equal(await third, 'next')
  assert.equal(canceledStarted, false)
})

test('active deadline aborts the transport and frees capacity', async () => {
  const run = createBoundedReadQueue(1, 40)
  const first = run(waitForAbort)
  await assert.rejects(first, ReadDeadlineError)
  assert.equal(await run(async () => 'retry'), 'retry')
})

test('deadline includes queue wait and never starts an expired request', async () => {
  const run = createBoundedReadQueue(1, 40)
  const gate = deferred()
  const first = run(async () => gate.promise)
  const rejectedFirst = assert.rejects(first, ReadDeadlineError)
  let started = false
  const queued = run(async () => { started = true })
  await assert.rejects(queued, ReadDeadlineError)
  gate.resolve()
  await rejectedFirst
  assert.equal(started, false)
  assert.equal(await run(async () => 7), 7)
})

test('active caller abort is not misclassified as a deadline', async () => {
  const run = createBoundedReadQueue(1, 2000)
  const controller = new AbortController()
  const task = run(waitForAbort, controller.signal)
  const rejected = assert.rejects(task, { name: 'AbortError' })
  controller.abort()
  await rejected
  assert.equal(await run(async () => 'after abort'), 'after abort')
})

test('a rejected read does not block the next request', async () => {
  const run = createBoundedReadQueue(1, 2000)
  const first = run(async () => { throw new Error('transport failure') })
  const rejected = assert.rejects(first, /transport failure/)
  const second = run(async () => 'ok')
  await rejected
  assert.equal(await second, 'ok')
})

test('end-to-end deadline rejects even when a dependency ignores abort', async () => {
  let finish!: (value: string) => void
  let observed: AbortSignal | undefined
  const task = withReadDeadline(signal => {
    observed = signal
    return new Promise<string>(resolve => { finish = resolve })
  }, 25)
  await assert.rejects(task, ReadDeadlineError)
  assert.equal(observed?.aborted, true)
  finish('late identity')
  assert.equal(await withReadDeadline(async () => 'retry', 1000), 'retry')
})

test('caller cancellation keeps its original reason and ignores a late rejection', async () => {
  const caller = new AbortController()
  const reason = new Error('navigation')
  let fail!: (error: Error) => void
  const task = withReadDeadline(() => new Promise<never>((_, reject) => { fail = reject }), 1000, caller.signal)
  await Promise.resolve()
  caller.abort(reason)
  await assert.rejects(task, error => error === reason)
  fail(new Error('late transport rejection'))
  await new Promise(resolve => setImmediate(resolve))
})

test('already canceled callers never start the dependency', async () => {
  const caller = new AbortController()
  caller.abort()
  let started = false
  await assert.rejects(withReadDeadline(async () => { started = true }, 1000, caller.signal), { name: 'AbortError' })
  assert.equal(started, false)
})
