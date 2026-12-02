import assert from 'node:assert/strict'
import test from 'node:test'
import { validateTarget, checkJob, checkDelivery } from './verify-rc19-expiry-cron.mjs'
const env = {RC19_W4_RUNTIME_DATABASE_CONTAINER:'supabase_db_rc19-w4-123-1',RC19_W4_RUNTIME_DATABASE_MARKER:'RC19_W4_APPLICATION_123_1',RC19_W4_RUNTIME_DATABASE_URL:'postgresql://postgres:dummy@127.0.0.1:55432/postgres'}
const job = {job_count:1,active:true,schedule:'* * * * *',command:'select private.rc19_expire_unapproved_swaps();',username:'postgres',database:'postgres',log_run:true,scheduler_denied_anon:true,scheduler_denied_authenticated:true,scheduler_denied_service:true}
test('accept marked loopback only',()=>assert.deepEqual(validateTarget(env),{container:env.RC19_W4_RUNTIME_DATABASE_CONTAINER,marker:env.RC19_W4_RUNTIME_DATABASE_MARKER}))
test('reject remote url',()=>assert.throws(()=>validateTarget({...env,RC19_W4_RUNTIME_DATABASE_URL:'postgresql://postgres:dummy@db.example.com:55432/postgres'}),/NON_DISPOSABLE/))
test('reject wrong marker',()=>assert.throws(()=>validateTarget({...env,RC19_W4_RUNTIME_DATABASE_MARKER:'RC19_W4_APPLICATION_123_2'}),/MISMATCH/))
test('reject unmarked container',()=>assert.throws(()=>validateTarget({...env,RC19_W4_RUNTIME_DATABASE_CONTAINER:'supabase_db_prod'}),/UNMARKED/))
test('verify exact job and owner',()=>{assert.doesNotThrow(()=>checkJob(job));assert.throws(()=>checkJob({...job,active:false}),/CONTRACT/);assert.throws(()=>checkJob({...job,username:'authenticated'}),/CONTRACT/)})
test('reject missing logging or role access',()=>{assert.throws(()=>checkJob({...job,log_run:false}),/PRIVILEGE/);assert.throws(()=>checkJob({...job,scheduler_denied_service:false}),/PRIVILEGE/)})
test('require completed success and reject failed run',()=>{assert.equal(checkDelivery([]),false);assert.equal(checkDelivery([{status:'running',ended:false}]),false);assert.equal(checkDelivery([{status:'succeeded',ended:true}]),true);assert.throws(()=>checkDelivery([{status:'failed',ended:true}]),/EXECUTION_FAILED/)})
