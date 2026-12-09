import test from 'node:test'
import assert from 'node:assert/strict'
import { negotiateRtcSession, sessionResourceUrl } from '../lib/media/webrtcClient.ts'
const endpoint = 'https://media.example.test/room_a/whip'
const location = '/room_a/whip/session_1'
function fixture(overrides = {}) {
  const pc = new EventTarget()
  Object.assign(pc, {
    iceGatheringState: 'complete', localDescription: { sdp: 'v=0' }, connectionState: 'new',
    closeCount: 0, close() { this.closeCount++; this.connectionState = 'closed' },
    createOffer: async () => ({ type: 'offer', sdp: 'v=0' }),
    setLocalDescription: async () => {}, setRemoteDescription: async () => {},
  }, overrides.pc)
  return { pc, endpoint, token: 'test-token', protocol: 'whip', prepare: () => {}, negotiationTimeoutMs: 100, cleanupTimeoutMs: 30, ...overrides, ...(overrides.pc ? {pc} : {}) }
}
const originalFetch = globalThis.fetch
function useFetch(t, handler = async (_url, init) => init.method === 'POST' ? new Response('v=0', {status:201,headers:{location,'content-type':'application/sdp'}}) : new Response(null,{status:204})) {
  const calls = []
  globalThis.fetch = async (url, init) => { calls.push({url,init}); return handler(url, init) }
  t.after(() => { globalThis.fetch = originalFetch })
  return calls
}
const created = (loc = location, mime = 'application/sdp') => new Response('v=0',{status:201,headers:{location:loc,'content-type':mime}})
test('valid session, close immediately, one scoped DELETE', async t => { const calls=useFetch(t); const x=fixture();const h=await negotiateRtcSession(x);assert.equal(h.locationUrl,new URL(location,endpoint).href);const pending=h.stop();assert.equal(x.pc.closeCount,1);await Promise.all([pending,h.stop()]);assert.equal(calls.length,2);assert.equal(calls[1].url,h.locationUrl);for(const c of calls){assert.equal(c.init.redirect,'error');assert.equal(c.init.credentials,'omit')} })
for(const [name,loc] of [['foreign origin','https://evil.example/room_a/whip/session_1'],['other room','/room_b/whip/session_1'],['collection','/room_a/whip'],['nested path','/room_a/whip/session_1/extra'],['query','/room_a/whip/session_1?token=bad'],['fragment','/room_a/whip/session_1#bad'],['encoded slash','/room_a/whip/a%2Fb'],['userinfo','https://user@media.example.test/room_a/whip/session_1']]) test('reject unsafe Location '+name,async t=>{const calls=useFetch(t,async()=>created(loc));const x=fixture();await assert.rejects(negotiateRtcSession(x),/LOCATION_INVALID/);assert.equal(x.pc.closeCount,1);assert.equal(calls.length,1)})
test('missing Location must not delete collection',async t=>{const calls=useFetch(t,async()=>new Response('v=0',{status:201,headers:{'content-type':'application/sdp'}}));const x=fixture();await assert.rejects(negotiateRtcSession(x),/LOCATION_INVALID/);assert.equal(x.pc.closeCount,1);assert.equal(calls.length,1)})
test('remote plain HTTP denied before fetch',async t=>{const calls=useFetch(t);const x=fixture({endpoint:'http://media.example.test/room_a/whip'});await assert.rejects(negotiateRtcSession(x),/ENDPOINT_INVALID/);assert.equal(x.pc.closeCount,1);assert.equal(calls.length,0)})
test('pre-aborted request does not prepare or POST',async t=>{const calls=useFetch(t);const controller=new AbortController();controller.abort();const x=fixture({signal:controller.signal,prepare:()=>assert.fail()});await assert.rejects(negotiateRtcSession(x),/ABORTED/);assert.equal(x.pc.closeCount,1);assert.equal(calls.length,0)})
for(const stage of ['prepare','createOffer','setLocalDescription','setRemoteDescription']) test('close on '+stage+' failure',async t=>{const calls=useFetch(t);const fail=()=>{throw Error('stage-failure')};const x=stage==='prepare'?fixture({prepare:fail}):fixture({pc:{[stage]:async()=>fail()}});await assert.rejects(negotiateRtcSession(x),/stage-failure/);assert.equal(x.pc.closeCount,1);assert.equal(calls.length,stage==='setRemoteDescription'?2:0)})
test('network POST failure closes connection',async t=>{useFetch(t,async()=>{throw Error('network')});const x=fixture();await assert.rejects(negotiateRtcSession(x),/network/);assert.equal(x.pc.closeCount,1)})
test('wrong answer MIME closes and deletes exact resource',async t=>{const calls=useFetch(t,async(_url,init)=>init.method==='POST'?created(location,'text/html'):new Response(null,{status:204}));const x=fixture();await assert.rejects(negotiateRtcSession(x),/CONTENT_TYPE_INVALID/);assert.equal(calls.length,2);assert.equal(x.pc.closeCount,1)})
test('non-201 never accepted and raw response not exposed',async t=>{const calls=useFetch(t,async()=>new Response('secret body',{status:200}));const x=fixture();await assert.rejects(negotiateRtcSession(x),e=>e.message==='WHIP_OFFER_FAILED:200');assert.equal(calls.length,1);assert.equal(x.pc.closeCount,1)})
test('waits for completed ICE before POST',async t=>{const calls=useFetch(t);const x=fixture({pc:{iceGatheringState:'gathering'}});const p=negotiateRtcSession(x);await new Promise(r=>setImmediate(r));assert.equal(calls.length,0);x.pc.iceGatheringState='complete';x.pc.dispatchEvent(new Event('icegatheringstatechange'));const h=await p;assert.equal(calls.length,1);await h.stop()})
test('incomplete ICE fails closed at deadline',async t=>{const calls=useFetch(t);const x=fixture({negotiationTimeoutMs:10,pc:{iceGatheringState:'gathering'}});await assert.rejects(negotiateRtcSession(x),/ABORTED/);assert.equal(calls.length,0);assert.equal(x.pc.closeCount,1)})
test('abort during remote answer tears down allocated resource',async t=>{const calls=useFetch(t);const controller=new AbortController();let started;const gate=new Promise(r=>started=r);const x=fixture({signal:controller.signal,pc:{setRemoteDescription:()=>{started();return new Promise(()=>{})}}});const p=negotiateRtcSession(x);await gate;controller.abort();await assert.rejects(p,/ABORTED/);assert.equal(calls.length,2);assert.equal(x.pc.closeCount,1)})
test('abort after negotiation closes allocated resource',async t=>{const calls=useFetch(t);const controller=new AbortController();const x=fixture({signal:controller.signal});const h=await negotiateRtcSession(x);controller.abort();await h.stop();assert.equal(calls.length,2);assert.equal(x.pc.closeCount,1)})
test('WHEP 403 keeps viewer-specific denial',async t=>{useFetch(t,async()=>new Response(null,{status:403}));const x=fixture({protocol:'whep',endpoint:endpoint.replace('whip','whep')});await assert.rejects(negotiateRtcSession(x),/MEDIA_VIEWER_DENIED/);assert.equal(x.pc.closeCount,1)})
test('WHEP valid relative location keeps room binding',()=>assert.equal(sessionResourceUrl(new URL('http://127.0.0.1:8889/room_a/whep'),'/room_a/whep/uuid-1'),'http://127.0.0.1:8889/room_a/whep/uuid-1'))
