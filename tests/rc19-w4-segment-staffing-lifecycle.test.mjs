import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
const sql = name => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8')
const forward = sql('20261129160000_rc19_w4_segment_staffing_lifecycle')
const old = sql('20261109100000_rc19_c511_persisted_staffing_segments')
const extract = (s, start, end) => s.slice(s.indexOf(start), s.indexOf(end, s.indexOf(start)))

// SQL engine regression only. Minimal catalog/identity stubs do not certify Auth/RLS or PG17.
test('segment conflict SQL preserves half-open intervals, identity exclusion and legacy policy', async () => {
 const db = new PGlite()
 try {
 await db.exec(`create role anon; create role authenticated; create role service_role; create schema private;
 create table shifts(id text primary key,start_at timestamptz,end_at timestamptz,allow_multi_role boolean default false,
 status text default 'scheduled',deleted_at timestamptz,archived_at timestamptz,
 required_host_count int default 2,required_support_count int default 0,required_technical_count int default 0);
 create table shift_staffing_segments(id text primary key,shift_id text,start_at timestamptz,end_at timestamptz);
 create table shift_registrations(id text primary key,shift_id text,user_id text,operational_role text,staffing_segment_id text,status text);
 insert into shifts(id,start_at,end_at) values ('parent','2099-01-01 03:00Z','2099-01-01 11:00Z'),('other','2099-01-01 03:30Z','2099-01-01 04:00Z');
 insert into shift_staffing_segments values ('K01','parent','2099-01-01 03:00Z','2099-01-01 04:00Z'),
 ('K02','parent','2099-01-01 04:00Z','2099-01-01 09:00Z'),('K03','parent','2099-01-01 09:00Z','2099-01-01 11:00Z'),
 ('overlap','parent','2099-01-01 03:30Z','2099-01-01 05:00Z');
 insert into shift_registrations values ('r1','parent','worker','host','K01','approved');`)
 await db.exec(extract(forward,'CREATE OR REPLACE FUNCTION private.rc19_assert_staffing_segment_conflict','create or replace function public.register_for_staffing_segment'))
 await db.exec(extract(forward,'create or replace function private.assert_shift_staffing_consistent','create or replace function public.search_staffing_candidates'))
 const check = (seg, role='host',exclude=null) => db.query(`select private.rc19_assert_staffing_segment_conflict('worker',s,$1,$2,$3) from shifts s where id='parent'`,[role,seg,exclude])
 await check('K03'); await check('K02')
 await assert.rejects(check('K01'), /ALREADY_REGISTERED/)
 await assert.rejects(check('overlap'), /SHIFT_CONFLICT/)
 await assert.rejects(check('K03','support'), /MULTI_ROLE_NOT_ALLOWED/)
 await assert.rejects(check('missing'), /STAFFING_SEGMENT_SHIFT_MISMATCH/)
 await check('K01','host','r1')
 await db.exec("insert into shift_registrations values ('r3','parent','worker','host','K03','approved')")
 await db.query("select private.assert_shift_staffing_consistent(s) from shifts s where id='parent'")
 // Reassignment callers carry the old exact target registration; they now share
 // the same segment guard without changing the replacement lifecycle function.
 await db.query("select private.assert_no_shift_registration_conflict('worker',s,'host','r1') from shifts s where id='parent'")
 await assert.rejects(db.query("select private.assert_no_shift_registration_conflict('worker',s,'host',null) from shifts s where id='parent'"),/ALREADY_REGISTERED/)
 await db.exec("update shift_registrations set status='cancelled' where id='r1'")
 await check('K01')
 await db.exec("insert into shift_registrations values ('cross','other','worker','host',null,'approved')")
 await assert.rejects(check('K01'), /SHIFT_CONFLICT/)
 await db.exec("delete from shift_registrations where id='cross'; update shift_registrations set staffing_segment_id=null where id='r3'")
 await assert.rejects(check('K01'), /ALREADY_REGISTERED/)
 assert.equal((await db.query("select count(*)::int n from shift_registrations where status='approved'")).rows[0].n,1)
 } finally { await db.close() }
})

test('segment approval and self registration execute real migrated SQL with capacity and summary refresh', async () => {
 const db = new PGlite()
 try {
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;
 create table shifts(id text primary key,start_at timestamptz,end_at timestamptz,allow_multi_role boolean default false,
 status text default 'scheduled',deleted_at timestamptz,archived_at timestamptz,registration_locked boolean default false,
 registration_cutoff_at timestamptz,required_host_count int default 1,required_support_count int default 0,required_technical_count int default 0);
 create table shift_staffing_segments(id text primary key,shift_id text,start_at timestamptz,end_at timestamptz,
 required_host_count smallint default 1,required_support_count smallint default 0,required_technical_count smallint default 0);
 create table system_settings(id text,require_registration_approval boolean);insert into system_settings values ('settings',true);
 create table shift_registrations(id text primary key default gen_random_uuid()::text,shift_id text,user_id text,operational_role text,staffing_segment_id text,status text,
 source text,reviewed_by text,reviewed_at timestamptz,review_notes text);
 create function private.require_shift_actor(boolean) returns text language sql as $$select current_setting('test.actor')$$;
 create function private.assert_shift_role_eligibility(text,text) returns void language plpgsql as $$begin end$$;
 create function private.assert_shift_capacity(public.shifts,text,text) returns void language plpgsql as $$begin end$$;
 create function private.assert_no_shift_registration_conflict(text,public.shifts,text,text) returns void language plpgsql as $$begin raise exception 'LEGACY_PATH'; end$$;
 create function private.reg02_reject_surplus(text,text,text) returns void language plpgsql as $$begin raise exception 'WRONG_PARENT_SURPLUS';end$$;
 create function private.current_system_permission() returns text language sql as $$select 'admin'::text$$;
 insert into shifts(id,start_at,end_at,registration_cutoff_at) values ('p','2099-01-01 03:00Z','2099-01-01 11:00Z','2099-01-01 02:00Z');
 insert into shift_staffing_segments(id,shift_id,start_at,end_at) values ('K01','p','2099-01-01 03:00Z','2099-01-01 04:00Z'),('K03','p','2099-01-01 09:00Z','2099-01-01 11:00Z');
 select set_config('test.actor','worker',false);`)
 await db.exec(extract(forward,'CREATE OR REPLACE FUNCTION private.rc19_assert_staffing_segment_conflict','create or replace function private.assert_shift_staffing_consistent'))
 await db.exec(extract(old,'create or replace function private.refresh_shift_registration_lock','create or replace function private.assert_shift_staffing_consistent'))
 await db.exec(extract(old,'create or replace function private.c511_guard_segment_registration','create or replace function private.c511_replace_shift_segments'))
 const r1=(await db.query("select * from public.register_for_staffing_segment('K01','host')")).rows[0]
 const r3=(await db.query("select * from public.register_for_staffing_segment('K03','host')")).rows[0]
 assert.equal(r1.status,'pending');assert.equal(r3.status,'pending')
 await assert.rejects(db.query("select public.register_for_staffing_segment('K01','host')"),/ALREADY_REGISTERED/)
 for (const r of [r1,r3]) { await db.query("select public.approve_shift_registration($1,null)",[r.id]) }
 assert.equal((await db.query("select registration_locked from shifts where id='p'")).rows[0].registration_locked,true)
 assert.equal((await db.query("select count(*)::int n from shift_registrations where status='approved'")).rows[0].n,2)
 await db.exec("update shifts set registration_locked=false;select set_config('test.actor','second',false)")
 await assert.rejects(db.query("select public.register_for_staffing_segment('K01','host')"),/STAFFING_SEGMENT_FULL/)
 await db.exec("update shift_registrations set status='cancelled' where staffing_segment_id='K01';select private.refresh_shift_registration_lock('p',true)")
 assert.equal((await db.query("select registration_locked from shifts where id='p'")).rows[0].registration_locked,false)
 } finally { await db.close() }
})

test('segment candidate overload filters Agency and preserves paged interval availability',async()=>{
 const db=new PGlite()
 try{
 await db.exec(`create role anon;create role authenticated;create schema private;
 create table shifts(id text,brand_id text,authoritative_agency_id uuid,allow_multi_role boolean,start_at timestamptz,end_at timestamptz,deleted_at timestamptz,archived_at timestamptz,status text);
 create table shift_staffing_segments(id text,shift_id text,start_at timestamptz,end_at timestamptz);
 create table shift_registrations(id text,shift_id text,user_id text,operational_role text,status text,staffing_segment_id text);
 create table business_users(id text,full_name text,status text,account_status text,archived_at timestamptz,deleted_at timestamptz,operational_roles text[]);
 create function private.require_shift_actor(boolean) returns text language sql as $$select 'admin'::text$$;
 create function private.current_system_permission() returns text language sql as $$select 'admin'::text$$;
 create function private.rc19_has_any_leader_brand_scope(text,text[]) returns boolean language sql as $$select false$$;
 create function private.rc19_actor_has_shift_agency_scope(text,text,timestamptz) returns boolean language sql as $$select false$$;
 create function private.rc19_has_active_agency_membership(text,uuid,timestamptz) returns boolean language sql as $$select $1<>'wrong-agency'$$;
 insert into shifts values('p','brand','00000000-0000-0000-0000-000000000001',false,'2099-01-01 03:00Z','2099-01-01 11:00Z',null,null,'scheduled');
 insert into shift_staffing_segments values('K01','p','2099-01-01 03:00Z','2099-01-01 04:00Z'),('K03','p','2099-01-01 09:00Z','2099-01-01 11:00Z');
 insert into business_users values('w','Worker','active','active',null,null,array['host']),('wrong-agency','Other','active','active',null,null,array['host']);
 insert into shift_registrations values('r','p','w','host','approved','K01');`)
 await db.exec(forward.slice(forward.indexOf('create or replace function public.search_staffing_candidates'),forward.indexOf("NOTIFY pgrst")))
 const q=async seg=>(await db.query("select public.search_staffing_candidates('p','host','',20,0,$1) result",[seg])).rows[0].result
 assert.deepEqual(await q('K03'),{total:1,items:[{user_id:'w',full_name:'Worker',availability:'available'}]})
 assert.equal((await q('K01')).items[0].availability,'already_on_shift')
 const empty=(await db.query("select public.search_staffing_candidates('p','host','',20,20,'K03') result")).rows[0].result
 assert.equal(empty.total,1);assert.deepEqual(empty.items,[])
 await assert.rejects(q('wrong-parent'),/STAFFING_SEGMENT_SHIFT_MISMATCH/)
 } finally {await db.close()}
})
