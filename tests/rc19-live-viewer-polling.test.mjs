import test from 'node:test'
import assert from 'node:assert/strict'
import { startLiveViewerPolling } from '../lib/media/liveViewerPolling.ts'

const flush = () => new Promise(resolve => setImmediate(resolve))
function setup(overrides = {}) {
  let callback, intervalMs, calls = 0, clears = 0, allowed = true
  const stop = startLiveViewerPolling({
    poll: async () => { calls++; await overrides.poll?.() },
    canPoll: () => allowed,
    setInterval: (fn, ms) => { callback = fn; intervalMs = ms; return 7 },
    clearInterval: id => { assert.equal(id, 7); clears++ },
  })
  return { stop, tick: () => callback(), get calls() { return calls }, get clears() { return clears }, get intervalMs() { return intervalMs }, deny: () => { allowed = false }, allow: () => { allowed = true } }
}

test('startup discovers a session even without an existing grant or frame loop', async () => {
  const x = setup(); assert.equal(x.calls, 1); assert.equal(x.intervalMs, 1500); await flush(); x.tick(); assert.equal(x.calls, 2); x.stop()
})
test('continues discovery when publisher starts later', async () => {
  let publisherActive = false, grants = 0
  const x = setup({ poll: async () => { if (publisherActive) grants++ } })
  await flush(); assert.equal(grants, 0); publisherActive = true; x.tick(); await flush(); assert.equal(grants, 1); x.stop()
})
test('no overlapping polls', async () => {
  let release; const pending = new Promise(resolve => { release = resolve }); const x = setup({ poll: () => pending }); x.tick(); x.tick(); assert.equal(x.calls, 1); release(); await flush(); x.tick(); assert.equal(x.calls, 2); x.stop()
})
test('retries after transient failure', async () => {
  let fail = true; const x = setup({ poll: async () => { if (fail) throw Error('network') } }); await flush(); fail = false; x.tick(); await flush(); assert.equal(x.calls, 2); x.stop()
})
test('denied viewer does not make further requests', async () => {
  const x = setup(); await flush(); x.deny(); x.tick(); assert.equal(x.calls, 1); x.stop()
})
test('stopped poller is idempotent and ignores queued callbacks', async () => {
  const x = setup(); await flush(); x.stop(); x.stop(); x.tick(); assert.equal(x.calls, 1); assert.equal(x.clears, 1)
})
test('stop during pending request prevents later poll', async () => {
  let release; const x = setup({ poll: () => new Promise(resolve => { release = resolve }) }); x.stop(); release(); await flush(); x.tick(); assert.equal(x.calls, 1); assert.equal(x.clears, 1)
})
