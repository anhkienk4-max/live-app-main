// Executed SQL fixture regression, not real GoTrue/cron or hosted acceptance.
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
const expiry = readFileSync(new URL('../supabase/migrations/20261202073805_rc19_w4_swap_segment_expiry.sql', import.meta.url), 'utf8')
const fix = readFileSync(new URL('../supabase/migrations/20261207081441_rc19_w4_scheduler_expiry_notification.sql', import.meta.url), 'utf8')
const original = readFileSync(new URL('../supabase/migrations/20260827110001_notifications_persistent_realtime.sql', import.meta.url), 'utf8')
const emitter = original.slice(original.indexOf('create or replace function private.emit_swap_notification()'), original.indexOf('create or replace function private.emit_report_notification()'))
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

CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION private.current_business_user_id() RETURNS text LANGUAGE sql AS $$ SELECT nullif(current_setting('test.actor',true),'') $$;
ALTER TABLE public.swap_requests ADD COLUMN replacement_staff_id text;
CREATE TABLE public.notification_sink(recipient text,event text,severity text,title text,message text,entity text,entity_id text,url text,event_key text UNIQUE);
CREATE FUNCTION private.insert_notification(text,text,text,text,text,text,text,text,text,text) RETURNS void LANGUAGE sql AS $$
 INSERT INTO public.notification_sink VALUES($1,$2,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(event_key) DO NOTHING $$;
INSERT INTO public.swap_requests(id,requester_id,source_registration_id,source_shift_id,operational_role,mode,status)
 VALUES('past-pass','u2','old-target','target','host','replacement','pending'),('approved','u2','old-target','target','host','replacement','approved');
`
async function database(patched = true) {
 const db = new PGlite()
 await db.exec(baseline); await db.exec(expiry); await db.exec(emitter)
 if (patched) await db.exec(fix)
 return db
}
const state = async db => (await db.query('select id,status,version,approval_history from public.swap_requests order by id')).rows
const denied = error => { assert.equal(error.code,'42501'); assert.match(error.message,/AUTHENTICATION_REQUIRED|permission denied/); return true }
test('reproduces actual 42501 scheduler notification failure before forward fix', async () => {
 const db=await database(false)
 try { const before=await state(db); await assert.rejects(db.exec('select private.rc19_expire_unapproved_swaps()'),denied); assert.deepEqual(await state(db),before) }
 finally { await db.close() }
})
test('scheduler expires pending PASS and accepted Exchange at exact segment; version/history once; protected statuses intact', async () => {
 const db=await database()
 try {
  const roster=(await db.query('select * from public.shift_registrations order by id')).rows
  assert.equal((await db.query('select private.rc19_expire_unapproved_swaps() as n')).rows[0].n,3)
  const rows=await state(db)
  for(const id of ['exchange','accepted-expired','past-pass']) {
   const row=rows.find(r=>r.id===id); assert.equal(row.status,'cancelled'); assert.equal(row.version,id==='accepted-expired'?5:2)
   assert.equal(row.approval_history.length,1); assert.equal(row.approval_history[0].actor_id,'system'); assert.equal(row.approval_history[0].reason,'SWAP_REQUEST_EXPIRED')
  }
  for(const [id,status] of [['completed','completed'],['approved','approved'],['pass','pending'],['future-exchange','accepted']]) assert.equal(rows.find(r=>r.id===id).status,status)
  assert.equal((await db.query('select private.rc19_expire_unapproved_swaps() as n')).rows[0].n,0)
  assert.deepEqual(await state(db),rows); assert.deepEqual((await db.query('select * from public.shift_registrations order by id')).rows,roster)
  assert.equal((await db.query('select count(*) as n from public.notification_sink')).rows[0].n,0)
 } finally { await db.close() }
})
test('ordinary unauthenticated cancellation, insert and rejection remain fail-closed', async () => {
 const db=await database()
 try {
  for(const sql of ["update public.swap_requests set status='cancelled' where id='future-exchange'", "update public.swap_requests set status='rejected' where id='future-exchange'", "insert into public.swap_requests(id,requester_id,source_registration_id,source_shift_id,operational_role,mode,status) values('invalid','u1','source','parent','host','replacement','pending')"]) await assert.rejects(db.exec(sql),denied)
 } finally { await db.close() }
})
test('SET ROLE authenticated plus spoofed system audit/history cannot use scheduler exception or execute scheduler', async () => {
 const db=await database()
 try {
  await db.exec('grant usage on schema private,auth to authenticated; grant select,update on public.swap_requests to authenticated;')
  await db.exec("set role authenticated; select set_config('app.audit_source','system',false);")
  await assert.rejects(db.exec('select private.rc19_expire_unapproved_swaps()'),denied)
  await assert.rejects(db.exec(`update public.swap_requests set status='cancelled',approval_history=jsonb_build_array(jsonb_build_object('actor_id','system','action','cancelled','reason','SWAP_REQUEST_EXPIRED','from_status','accepted','to_status','cancelled')) where id='accepted-expired'`),denied)
  await db.exec('reset role')
  assert.equal((await db.query("select status from public.swap_requests where id='accepted-expired'")).rows[0].status,'accepted')
 } finally { await db.close() }
})
test('expiry and notification writes roll back atomically on later fault; retry succeeds', async () => {
 const db=await database()
 try {
  const before=await state(db)
  await assert.rejects(db.exec('begin; select private.rc19_expire_unapproved_swaps(); select 1/0; commit;'), e=>e.code==='22012')
  await db.exec('rollback'); assert.deepEqual(await state(db),before)
  assert.equal((await db.query('select private.rc19_expire_unapproved_swaps() as n')).rows[0].n,3)
 } finally { await db.close() }
})
test('all existing authenticated notification payloads and dedupe keys remain byte-equivalent', async () => {
 const observations=[]
 for(const patched of [false,true]) {
  const db=await database(patched)
  try {
   await db.exec("select set_config('test.actor','u1',false); update public.swap_requests set status='rejected' where id='future-exchange'; update public.swap_requests set status='completed' where id='approved'; insert into public.swap_requests(id,requester_id,source_registration_id,source_shift_id,target_shift_id,counterpart_registration_id,counterpart_id,operational_role,mode,status) values('notify','u1','source','parent','target','new-target','u3','host','exchange','pending'); update public.swap_requests set status='accepted' where id='notify'; update public.swap_requests set status='approved' where id='notify'; update public.swap_requests set status='completed' where id='notify';")
   observations.push((await db.query('select * from public.notification_sink order by event_key')).rows)
  } finally { await db.close() }
 }
 assert.deepEqual(observations[0],observations[1]); assert.equal(observations[1].length,10)
 assert.ok(observations[1].some(row=>row.event==='swap_approved')); assert.ok(observations[1].some(row=>row.event==='swap_rejected'))
})
test('non-scheduler login and JWT identity cannot borrow the system-only non-notification exception', async () => {
 const db=await database()
 try {
  await db.exec("create role authenticator; grant usage on schema public,auth to authenticator; grant select,update on public.swap_requests to authenticator; set session authorization authenticator; select set_config('app.audit_source','system',false);")
  await assert.rejects(db.exec(`update public.swap_requests set status='cancelled',approval_history=jsonb_build_array(jsonb_build_object('actor_id','system','action','cancelled','reason','SWAP_REQUEST_EXPIRED','from_status','accepted','to_status','cancelled')) where id='accepted-expired'`),denied)
  await db.exec("reset session authorization; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);")
  await assert.rejects(db.exec('select private.rc19_expire_unapproved_swaps()'),denied)
 } finally { await db.close() }
})
