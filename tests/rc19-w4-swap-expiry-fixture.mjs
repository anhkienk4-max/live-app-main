// Scoped SQL fixture proof only; no GoTrue/RLS/real cron or historical upgrade claim.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { readExpiredRace, encodeExpiryCronTimestamp, expiryCronDeliverySql } from './rc19-w4-expiry-readback.mjs'
import { PGlite } from '@electric-sql/pglite'
const sql = await readFile(new URL('../supabase/migrations/20261202073805_rc19_w4_swap_segment_expiry.sql', import.meta.url), 'utf8')
const baseline = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA private;
CREATE SCHEMA cron;
CREATE TABLE cron.job(jobname text, username text, command text);
CREATE FUNCTION cron.schedule(text,text,text) RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN
 DELETE FROM cron.job WHERE jobname=$1;
 INSERT INTO cron.job VALUES($1,current_user,$3); RETURN 1;
END $$;
CREATE TABLE public.shifts (id text PRIMARY KEY,start_at timestamptz NOT NULL,deleted_at timestamptz,archived_at timestamptz);
CREATE TABLE public.shift_staffing_segments (id text PRIMARY KEY,shift_id text NOT NULL REFERENCES public.shifts(id),start_at timestamptz NOT NULL);
CREATE TABLE public.shift_registrations (id text PRIMARY KEY,shift_id text NOT NULL,user_id text NOT NULL,operational_role text NOT NULL,staffing_segment_id text,status text DEFAULT 'approved');
CREATE TABLE public.swap_requests (id text PRIMARY KEY,requester_id text,source_registration_id text,source_shift_id text,target_shift_id text,counterpart_registration_id text,counterpart_id text,operational_role text,mode text,status text,version integer DEFAULT 1,deleted_at timestamptz,approval_history jsonb NOT NULL DEFAULT '[]');
CREATE FUNCTION private.lock_swap_registrations(p_ids text[]) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM id FROM public.shift_registrations WHERE id=ANY(p_ids) ORDER BY id FOR UPDATE; END $$;
CREATE FUNCTION private.lock_swap_shifts(p_ids text[]) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM id FROM public.shifts WHERE id=ANY(p_ids) ORDER BY id FOR UPDATE; END $$;
CREATE FUNCTION private.bump_concurrency_version() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.version:=OLD.version+1;RETURN NEW;END $$;
CREATE TRIGGER swap_requests_bump_concurrency_version BEFORE UPDATE ON public.swap_requests FOR EACH ROW EXECUTE FUNCTION private.bump_concurrency_version();
INSERT INTO public.shifts VALUES ('parent',clock_timestamp()-interval '3 hours',NULL,NULL),('target',clock_timestamp()-interval '4 hours',NULL,NULL),('legacy',clock_timestamp()+interval '2 hours',NULL,NULL);
INSERT INTO public.shift_staffing_segments VALUES ('later','parent',clock_timestamp()+interval '2 hours'),('past','target',clock_timestamp()-interval '1 hour'),('future','target',clock_timestamp()+interval '1 hour');
INSERT INTO public.shift_registrations VALUES ('source','parent','u1','host','later','approved'),('old-target','target','u2','host','past','approved'),('new-target','target','u3','host','future','approved'),('missing','parent','u4','host',NULL,'approved'),('legacy-reg','legacy','u5','host',NULL,'approved');
-- Historical unapproved and completed rows exist before migration.
INSERT INTO public.swap_requests VALUES
 ('pass','u1','source','parent',NULL,NULL,NULL,'host','replacement','pending',1,NULL,'[]'),
 ('exchange','u1','source','parent','target','old-target','u2','host','exchange','pending',1,NULL,'[]'),
 ('accepted-expired','u1','source','parent','target','old-target','u2','host','exchange','accepted',4,NULL,'[]'),
 ('completed','u1','source','parent','target','old-target','u2','host','exchange','completed',5,NULL,'[]'),
 ('future-exchange','u1','source','parent','target','new-target','u3','host','exchange','accepted',2,NULL,'[]'),
 ('bad','u4','missing','parent',NULL,NULL,NULL,'host','replacement','pending',1,NULL,'[]'),
 ('legacy','u5','legacy-reg','legacy',NULL,NULL,NULL,'host','replacement','pending',1,NULL,'[]');
`
async function database() { const db = new PGlite(); await db.exec(baseline); await db.exec(sql); return db }
async function rows(db, query) { return (await db.query(query)).rows }
test('authoritative assignment cutoff, earlier exchange segment, legacy and equality', async () => {
  const db = await database()
  try {
    const result = await rows(db,`SELECT id,
      private.rc19_swap_expiry_deadline(r) AS deadline,
      private.rc19_swap_expiry_due(private.rc19_swap_expiry_deadline(r),clock_timestamp()) AS due
      FROM public.swap_requests r ORDER BY id`)
    const by = Object.fromEntries(result.map(r=>[r.id,r]))
    assert.equal(by.pass.due,false)
    assert.equal(by.exchange.due,true)
    assert.equal(by['future-exchange'].due,false)
    assert.equal(by.legacy.due,false)
    assert.equal(by.bad.deadline,null)
    const [bounds] = await rows(db,`SELECT
      private.rc19_swap_expiry_due('2030-01-01 07:00:00+07','2030-01-01 00:00:00+00') AS equal,
      private.rc19_swap_expiry_due('2030-01-01 00:00:00+00','2029-12-31 23:59:59.999+00') AS before`)
    assert.deepEqual(bounds,{equal:true,before:false})
    await assert.rejects(db.exec("UPDATE public.swap_requests SET status='accepted' WHERE id='exchange'"),/SWAP_REQUEST_EXPIRED/)
    await assert.rejects(db.exec("UPDATE public.swap_requests SET status='accepted' WHERE id='bad'"),/SWAP_EXPIRY_ASSIGNMENT_UNRESOLVED/)
    await db.exec("UPDATE public.swap_requests SET status='accepted' WHERE id='pass'")
    assert.equal((await rows(db,"SELECT status FROM public.swap_requests WHERE id='pass'"))[0].status,'accepted')
  } finally { await db.close() }
})
test('late approval is atomic, expiry sweep is idempotent, roster and completed history unchanged', async () => {
  const db = await database()
  try {
    const roster = await rows(db,'SELECT * FROM public.shift_registrations ORDER BY id')
    const completed = await rows(db,"SELECT * FROM public.swap_requests WHERE id='completed'")
    await db.exec('BEGIN')
    await db.exec("UPDATE public.shift_registrations SET status='cancelled' WHERE id='source'")
    await assert.rejects(db.exec("UPDATE public.swap_requests SET status='approved' WHERE id='accepted-expired'"),/SWAP_REQUEST_EXPIRED/)
    await db.exec('ROLLBACK')
    assert.deepEqual(await rows(db,'SELECT * FROM public.shift_registrations ORDER BY id'),roster)
    const [first] = await rows(db,'SELECT private.rc19_expire_unapproved_swaps() AS n')
    assert.equal(first.n,2)
    const expired = await rows(db,"SELECT id,status,version,deleted_at,approval_history FROM public.swap_requests WHERE id IN ('exchange','accepted-expired') ORDER BY id")
    assert.deepEqual(expired.map(r=>[r.id,r.status,r.version,r.deleted_at]),[['accepted-expired','cancelled',5,null],['exchange','cancelled',2,null]])
    for(const r of expired) {
      assert.equal(r.approval_history.length,1)
      assert.equal(r.approval_history[0].actor_id,'system')
      assert.equal(r.approval_history[0].reason,'SWAP_REQUEST_EXPIRED')
    }
    assert.equal((await rows(db,'SELECT private.rc19_expire_unapproved_swaps() AS n'))[0].n,0)
    assert.deepEqual(await rows(db,"SELECT id,status,version,deleted_at,approval_history FROM public.swap_requests WHERE id IN ('exchange','accepted-expired') ORDER BY id"),expired)
    assert.deepEqual(await rows(db,'SELECT * FROM public.shift_registrations ORDER BY id'),roster)
    assert.deepEqual(await rows(db,"SELECT * FROM public.swap_requests WHERE id='completed'"),completed)
    const [privs] = await rows(db,`SELECT has_function_privilege('authenticated','private.rc19_expire_unapproved_swaps()','EXECUTE') AS member,
      has_function_privilege('anon','private.rc19_expire_unapproved_swaps()','EXECUTE') AS anon,
      has_function_privilege('service_role','private.rc19_expire_unapproved_swaps()','EXECUTE') AS service`)
    assert.deepEqual(privs,{member:false,anon:false,service:false})
  } finally { await db.close() }
})

test('wrong staff, shift, segment and role fail closed rather than falling back to parent time', async () => {
  const db = await database()
  try {
    for (const args of ["'source','parent','other','host'", "'source','target','u1','host'", "'source','parent','u1','support'"]) {
      assert.equal((await rows(db,`SELECT private.rc19_swap_expiry_assignment_start(${args}) AS at`))[0].at,null)
    }
    await db.exec("UPDATE public.shift_registrations SET staffing_segment_id='not-a-segment' WHERE id='source'")
    await assert.rejects(db.exec("UPDATE public.swap_requests SET status='accepted' WHERE id='pass'"), /SWAP_EXPIRY_ASSIGNMENT_UNRESOLVED/)
  } finally { await db.close() }
})
test('deadline comparison preserves overnight ICT instants and scheduler command owner', async () => {
  const db = await database()
  try {
    const [boundary] = await rows(db,`SELECT
      private.rc19_swap_expiry_due('2030-01-02 00:15:00+07','2030-01-01 17:14:59.999+00') AS before,
      private.rc19_swap_expiry_due('2030-01-02 00:15:00+07','2030-01-01 17:15:00+00') AS at`)
    assert.deepEqual(boundary,{before:false,at:true})
    // cron.schedule is a fixture shim; this proves registered command, not real cron delivery.
    assert.deepEqual(await rows(db,"SELECT jobname,username,command FROM cron.job"),[
      {jobname:'rc19-expire-unapproved-swaps',username:'postgres',command:'select private.rc19_expire_unapproved_swaps();'}])
  } finally { await db.close() }
})


test('expiry race readback survives a later PASS deadline without extending expiry tolerance', async () => {
  const deadline = Date.parse('2026-12-07T11:17:00Z')
  const expired = {request:{status:'cancelled',version:4,approval_history:[{reason:'SWAP_REQUEST_EXPIRED',actor_id:'system',to_status:'cancelled',deadline_at:new Date(deadline).toISOString(),at:new Date(deadline+15).toISOString()}]}}
  let reads=0
  const args={read:async()=>{reads++;return expired},now:async()=>deadline+15*60000,wait:async()=>assert.fail('late readback must not poll'),deadline,beforeVersion:3}
  assert.deepEqual(await readExpiredRace(args),expired)
  assert.equal(reads,1)
  await assert.rejects(readExpiredRace({...args,read:async()=>({request:{...expired.request,status:'accepted'}})}),/EXPIRY_RACE_NOT_EXPIRED/)
  await assert.rejects(readExpiredRace({...args,read:async()=>({request:{...expired.request,approval_history:[{...expired.request.approval_history[0],at:new Date(deadline+150001).toISOString()}]}})}),/EXPIRY_RACE_EVENT_OUTSIDE_WINDOW/)
  await assert.rejects(readExpiredRace({...args,beforeVersion:2}),/EXPIRY_RACE_VERSION/)
  let now=deadline, polled=0
  assert.deepEqual(await readExpiredRace({...args,now:async()=>now,wait:async ms=>{now+=ms},read:async()=>++polled===1?{request:{...expired.request,status:'accepted'}}:expired}),expired)
  assert.equal(polled,2)
})


test('strict browser cron readback preserves timestamp microseconds and the safe SQL parameter alphabet', async () => {
  const event = '2026-12-08T01:02:03.123456+00:00'
  const encoded = encodeExpiryCronTimestamp(event)
  assert.match(encoded, /^[A-Za-z0-9_-]+$/u)
  assert.equal(Buffer.from(encoded, 'hex').toString('utf8'), event)
  assert.throws(() => encodeExpiryCronTimestamp(event + "'; select 1; --"), /EXPIRY_CRON_TIMESTAMP_FORMAT/)
  assert.throws(() => encodeExpiryCronTimestamp('invalid'), /EXPIRY_CRON_TIMESTAMP_FORMAT/)
  const db = new PGlite()
  try {
    await db.exec(`create schema cron;
      create table cron.job(jobid int, jobname text);
      create table cron.job_run_details(jobid int, status text, start_time timestamptz, end_time timestamptz);
      insert into cron.job values (1,'rc19-expire-unapproved-swaps'),(2,'unrelated');
      insert into cron.job_run_details values
        (1,'succeeded','2026-12-08T01:02:03.123455Z','2026-12-08T01:02:03.123455Z'),
        (1,'succeeded','2026-12-08T01:02:03.123456Z','2026-12-08T01:02:03.123456Z'),
        (1,'failed','2026-12-08T01:02:03.123456Z','2026-12-08T01:02:03.123456Z'),
        (2,'succeeded','2026-12-08T01:02:03.123456Z','2026-12-08T01:02:03.123456Z');`)
    assert.deepEqual((await db.query(expiryCronDeliverySql,[encoded])).rows,[{count:1}])
    assert.deepEqual((await db.query(expiryCronDeliverySql,[encodeExpiryCronTimestamp('2026-12-08T01:02:03.123457Z')])).rows,[{count:0}])
  } finally { await db.close() }
})
