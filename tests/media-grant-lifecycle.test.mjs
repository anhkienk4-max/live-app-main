import test from 'node:test'
import assert from 'node:assert/strict'
import { isMediaLeaseLive, sameMediaLeaseScope, mediaFrameFallbackAllowed, startMediaLeaseMonitor } from '../lib/media/mediaGrantLifecycle.ts'
const at = Date.parse('2026-12-01T06:00:00Z')
const lease = {sessionId:'s1',shiftId:'shift1',mediaPath:'room_a',mediaOrigin:'https://media.example.test',whipUrl:'https://media.example.test/room_a/whip',expiresAt:new Date(at+90000).toISOString()}
test('valid only before expiry',()=>{assert.equal(isMediaLeaseLive(lease,at),true);assert.equal(isMediaLeaseLive(lease,at+90000),false);assert.equal(isMediaLeaseLive(lease,at+90001),false)})
test('invalid or absent expiry fails closed',()=>{for(const v of [null,undefined,{...lease,expiresAt:'bad'},{...lease,expiresAt:''}])assert.equal(isMediaLeaseLive(v,at),false)})
test('renewal may extend expiry without changing scope',()=>assert.equal(sameMediaLeaseScope(lease,{...lease,expiresAt:new Date(at+120000).toISOString()}),true))
for(const field of ['sessionId','shiftId','mediaPath','mediaOrigin','whipUrl','whepUrl'])test('reject changed '+field,()=>assert.equal(sameMediaLeaseScope(lease,{...lease,[field]:'foreign'}),false))
for(const [env,flag,expected] of [['production',undefined,false],['production','false',false],['production','true',true],['production','TRUE',false],['development',undefined,true],['test',undefined,true],[undefined,'true',false]])test('fallback '+env+' '+flag,()=>assert.equal(mediaFrameFallbackAllowed(env,flag),expected))
const flush=()=>new Promise(r=>setImmediate(r))
function fixture(maintain=async()=>{}){let current=lease,time=at,callback,calls=0,expired=0,failed=0,clears=0;const stop=startMediaLeaseMonitor({read:()=>current,now:()=>time,maintain:async l=>{calls++;await maintain(l)},expired:()=>{expired++;current=null},failed:()=>{failed++},setInterval:(fn,ms)=>{assert.equal(ms,1000);callback=fn;return 7},clearInterval:id=>{assert.equal(id,7);clears++}});return{tick:()=>callback(),stop,change:x=>current=x,advance:x=>time+=x,get calls(){return calls},get expired(){return expired},get failed(){return failed},get clears(){return clears}}}
test('single flight while maintenance hangs',async()=>{let release;const x=fixture(()=>new Promise(r=>release=r));x.tick();x.tick();assert.equal(x.calls,1);release();await flush();x.tick();assert.equal(x.calls,2);x.stop();release()})
test('expiry enforced while heartbeat is stuck',async()=>{let release;const x=fixture(()=>new Promise(r=>release=r));x.tick();x.advance(90000);x.tick();assert.equal(x.expired,1);assert.equal(x.calls,1);release();await flush();x.tick();assert.equal(x.calls,1);x.stop()})
test('expired lease never maintained',()=>{const x=fixture();x.advance(90001);x.tick();assert.equal(x.expired,1);assert.equal(x.calls,0);x.stop()})
test('no lease no maintenance',()=>{const x=fixture();x.change(null);x.tick();assert.equal(x.calls,0);x.stop()})
test('failure on current lease reported',async()=>{const x=fixture(async()=>{throw Error('denial')});x.tick();await flush();assert.equal(x.failed,1);x.stop()})
test('late failure cannot affect replacement lease',async()=>{let reject;const x=fixture(()=>new Promise((_,r)=>reject=r));x.tick();x.change({...lease,sessionId:'s2'});reject(Error('late'));await flush();assert.equal(x.failed,0);x.stop()})
test('stop is idempotent and suppresses queued callbacks',async()=>{const x=fixture();x.stop();x.stop();x.tick();assert.equal(x.calls,0);assert.equal(x.clears,1)})
