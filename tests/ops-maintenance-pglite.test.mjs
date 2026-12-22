import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { bindHistoricalSerialization } from '../scripts/rc19-w4-ledger-transition.mjs'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const migration = await readFile(new URL('../supabase/migrations/20261222042300_ops_maintenance.sql', import.meta.url), 'utf8')
test('maintenance source binds to the separately measured CLI receipt without extending historical approval', async () => {
  const proof = JSON.parse(await readFile(new URL('../docs/rc19/OPS_MAINTENANCE_CLI_RECEIPT.json', import.meta.url), 'utf8'))
  const file = {
    version: '20261222042300',
    file: 'supabase/migrations/20261222042300_ops_maintenance.sql',
    sha256: createHash('sha256').update(migration).digest('hex'),
  }
  const [bound] = bindHistoricalSerialization([file], { files: [file] }, proof, '3.2.0')
  assert.equal(bound.expected_statement_count, 31)
  assert.equal(bound.expected_statement_array_dims, '[1:31]')
  assert.equal(bound.expected_statement_array_json_sha256, '17c01f374873c7e579c94f8252bcf977c2326bd50091100e58cce2bd71dc572d')
  assert.equal(proof.maintenance_cli_rehearsal.production_receipt, 'NOT_RUN')
})

const admin = '10000000-0000-0000-0000-000000000001'
const leader = '10000000-0000-0000-0000-000000000002'
const member = '10000000-0000-0000-0000-000000000003'
const other = '10000000-0000-0000-0000-000000000004'
const replacementId = '10000000-0000-0000-0000-000000000005'

const baseline = `
create role anon;
create role authenticated;
create role service_role;
create schema private;
create schema auth;
create function auth.uid() returns uuid language sql stable as
  $$select nullif(current_setting('app.test_actor', true), '')::uuid$$;
create table public.business_users (
  id text primary key, auth_user_id uuid, full_name text, email text, system_permission text,
  status text default 'active', account_status text default 'active', archived_at timestamptz, deleted_at timestamptz
);
create table public.brands (id text primary key, name text, archived_at timestamptz, deleted_at timestamptz);
create table public.shifts (
  id text primary key, brand_id text, title text, host_id text, updated_at timestamptz, updated_by text, status text default 'scheduled', deleted_at timestamptz, archived_at timestamptz
);
create table public.shift_registrations (id text primary key, shift_id text, user_id text, status text);
create table public.reports (id text primary key, shift_id text, status text, note text, deleted_at timestamptz, archived_at timestamptz);
create table public.swap_requests (id text primary key, source_shift_id text, target_shift_id text);
create table public.self_attendance_events (id text primary key, shift_id text, event_type text);
create table public.self_attendance_photo_evidence (id text primary key, shift_id text);
create table public.operational_files (id text primary key, brand_id text, shift_id text);
create table public.staff_incidents_fixture (id text primary key);
insert into public.business_users (id, auth_user_id, full_name, email, system_permission) values
  ('admin', '${admin}', 'Admin', 'admin@example.test', 'admin'),
  ('leader', '${leader}', 'Leader', 'leader@example.test', 'leader'),
  ('member', '${member}', 'Member', 'member@example.test', 'member'),
  ('other', '${other}', 'Other', 'other@example.test', 'member');
insert into public.brands (id,name) values ('one','One'), ('two','Two');
insert into public.shifts (id,brand_id,host_id,title) values
  ('first','one','member','First'), ('second','two','leader','Second');
insert into public.shift_registrations values ('original','first','member','approved');
update public.shifts set status='live' where id='first';
insert into public.reports values ('confirmed','first','confirmed','existing',null,null),
  ('reopened','first','reopened','existing',null,null), ('review','first','in_review','existing',null,null);
create function private.current_business_user_id() returns text language sql stable security definer as
  $$select id from public.business_users where auth_user_id=auth.uid() and account_status='active'$$;
create function private.current_system_permission() returns text language sql stable security definer as
  $$select system_permission from public.business_users where id=private.current_business_user_id()$$;

-- Stub for the existing authorized replacement body. Its own validations have separate repository coverage.
create function public.replace_shift_assignment(
  text,text,text,text,text,integer,integer,timestamptz,text,boolean,uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if private.current_system_permission() not in ('admin','leader')
    or ($10 and private.current_system_permission() <> 'admin') then raise sqlstate '42501'; end if;
  update public.shift_registrations set status='closed' where id=$3 and shift_id=$1;
  insert into public.shift_registrations values ($11::text,$1,$4,'approved');
  update public.shifts set updated_at=statement_timestamp(),updated_by=private.current_business_user_id() where id=$1;
  return jsonb_build_object('registration', $11);
end; $$;

create function private.sync_staffing_projection_fixture() returns trigger
  language plpgsql security definer set search_path='' as $$
begin
  update public.shifts set host_id=(select user_id from public.shift_registrations
    where shift_id=new.shift_id and status='approved' limit 1) where id=new.shift_id;
  return new;
end; $$;
create trigger project_registration after insert or update on public.shift_registrations
  for each row execute function private.sync_staffing_projection_fixture();

create function public.incident_replace_fixture(emergency boolean, effective_id uuid) returns jsonb
  language plpgsql security definer set search_path='' as $$
begin
  insert into public.staff_incidents_fixture values (effective_id::text);
  return public.replace_shift_assignment('first','segment','original','other','host',1,1,
    statement_timestamp(),'Emergency',emergency,effective_id);
end; $$;

grant usage on schema auth, private to authenticated, anon;
grant select, insert, update, delete on public.shifts, public.shift_registrations,
  public.reports, public.swap_requests, public.operational_files, public.self_attendance_events,
  public.self_attendance_photo_evidence to authenticated;
`

const otherTables = [
  'shift_staffing_segments', 'dashboard_updates', 'workforce_actual_segments',
  'workforce_attendance_import_batches', 'workforce_attendance_import_rows', 'workforce_rate_cards',
  'workforce_payroll_periods', 'workforce_payroll_lines', 'workforce_payroll_segment_decisions',
  'workforce_overtime_requests', 'workforce_cancellation_compensation_cases', 'workforce_payroll_adjustments',
]

async function setup(t) {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(baseline)
  for (const table of otherTables) {
    await db.exec(`create table public.${table} (id text primary key, shift_id text);
      grant select,insert,update,delete on public.${table} to authenticated;`)
  }
  await db.exec(migration)
  return db
}

async function actor(db, id, role = 'authenticated') {
  await db.exec(`reset role; select set_config('app.test_actor', '${id}', false); set role ${role};`)
}
const value = async (db, sql, args) => (await db.query(sql, args)).rows[0]?.value
const command = (db, data) => value(db, 'select public.ops_maintenance_admin($1) as value', [data])
const feed = db => value(db, 'select public.ops_maintenance_feed() as value')
const receipt = (db, id, phase, operation, token = null) => value(db, 'select public.ops_maintenance_receipt($1,$2,$3,$4) as value', [id, phase, operation, token])
const after = minutes => new Date(Date.now() + minutes * 60000).toISOString()
async function window(db, fields = {}) {
  await actor(db, admin)
  return command(db, {
    operation: 'create', title: 'Bảo trì kho và lịch', message: 'Thông báo trên server',
    startsAt: after(-1), endsAt: after(45), reminderMinutes: 30,
    requiresAck: true, accountIds: ['member', 'other'], actions: [], ...fields,
  })
}
async function owner(db) { await db.exec("reset role; select set_config('app.test_actor','',false)") }

test('per-account reminders, claims, inbox and acknowledgement persist without disclosure across accounts', async t => {
  const db = await setup(t)
  const plan = await window(db, { startsAt: after(25), accountIds: ['member', 'other'] })
  await actor(db, member)
  assert.deepEqual((await feed(db)).map(item => item.phase), ['reminder'])
  assert.equal(await receipt(db, plan.id, 'start', 'claim'), false)
  assert.equal(await receipt(db, plan.id, 'reminder', 'ack'), false)
  const claims = await Promise.all([receipt(db, plan.id, 'reminder', 'claim'), receipt(db, plan.id, 'reminder', 'claim')])
  const claimed = claims.find(entry => typeof entry === 'string')
  assert.ok(claimed)
  assert.equal(claims.filter(entry => entry === false).length, 1)
  assert.equal((await feed(db))[0].shown_at, null)
  assert.equal(await receipt(db, plan.id, 'reminder', 'shown', replacementId), false)
  assert.equal(await receipt(db, plan.id, 'reminder', 'shown', claimed), true)
  assert.ok((await feed(db))[0].shown_at)
  assert.equal(await receipt(db, plan.id, 'reminder', 'read'), true)
  const originalRead = (await feed(db))[0].read_at
  assert.equal(await receipt(db, plan.id, 'reminder', 'read'), true)
  assert.equal((await feed(db))[0].read_at, originalRead)
  await assert.rejects(command(db, { operation: 'detail', id: plan.id }), { code: '42501' })
  await assert.rejects(db.query('select * from private.ops_maintenance_receipts'), { code: '42501' })

  await actor(db, other)
  assert.equal((await feed(db))[0].read_at, null)
  const otherClaim = await receipt(db, plan.id, 'reminder', 'claim')
  assert.equal(typeof otherClaim, 'string')
  assert.equal(await receipt(db, plan.id, 'reminder', 'shown', claimed), false)
  await owner(db)
  await db.query(`update private.ops_maintenance_receipts set lease_until=statement_timestamp()-interval '1 second'
    where window_id=$1 and account_id='other'`, [plan.id])
  await actor(db, other)
  const recovered = await receipt(db, plan.id, 'reminder', 'claim')
  assert.equal(typeof recovered, 'string')
  assert.notEqual(recovered, otherClaim)
  assert.equal(await receipt(db, plan.id, 'reminder', 'shown', otherClaim), false)
  assert.equal(await receipt(db, plan.id, 'reminder', 'shown', recovered), true)
  await actor(db, leader)
  assert.deepEqual(await feed(db), [])
  assert.equal(await receipt(db, plan.id, 'reminder', 'claim'), false)
  await actor(db, '', 'anon')
  await assert.rejects(feed(db), { code: '42501' })

  await owner(db)
  await db.query("update private.ops_maintenance_windows set starts_at=statement_timestamp()-interval '1 minute' where id=$1", [plan.id])
  await actor(db, member)
  assert.equal(await receipt(db, plan.id, 'reminder', 'claim'), false)
  const startClaim = await receipt(db, plan.id, 'start', 'claim')
  assert.equal(typeof startClaim, 'string')
  assert.equal(await receipt(db, plan.id, 'start', 'shown', startClaim), true)
  assert.equal(await receipt(db, plan.id, 'start', 'read'), true)
  assert.equal((await feed(db)).find(item => item.phase === 'start').acknowledged_at, null)
  assert.equal(await receipt(db, plan.id, 'start', 'ack'), true)
  assert.ok((await feed(db)).find(item => item.phase === 'start').acknowledged_at)
  await actor(db, admin)
  const detail = await command(db, { operation: 'detail', id: plan.id })
  assert.equal(detail.recipientCount, 2)
  assert.ok(detail.recipients.find(person => person.account_id === 'member').receipts.start.acknowledged_at)
  assert.equal(detail.recipients.find(person => person.account_id === 'other').receipts.start, undefined)
  await command(db, { operation: 'cancel', id: plan.id })
  await actor(db, other)
  assert.equal(await receipt(db, plan.id, 'start', 'claim'), false)
  assert.equal((await feed(db)).find(item => item.phase === 'reminder').popup_due, false)
})

test('write authorization checks window, brand, action, expiring and revoked exceptions, and overlapping schedules', async t => {
  const db = await setup(t)
  await window(db, { startsAt: after(40), actions: ['schedule'] })
  await actor(db, member)
  await db.exec("update public.shifts set title='Before start' where id='first'")
  const plan = await window(db, { actions: ['schedule','staffing'], brandId: 'one', accountIds: ['admin'] })
  await actor(db, member)
  await assert.rejects(db.exec("update public.shifts set title='Blocked' where id='first'"), { code: 'PT423' })
  await db.exec("update public.shifts set title='Other brand' where id='second'")
  await assert.rejects(db.exec("update public.shifts set brand_id='two' where id='first'"), { code: 'PT423' })
  await assert.rejects(db.exec("update public.shifts set brand_id='one' where id='second'"), { code: 'PT423' })
  await assert.rejects(db.exec("insert into public.swap_requests values ('cross','second','first')"), { code: 'PT423' })
  const grant = { operation: 'grant', id: plan.id, accountId: 'member', action: 'schedule', expiresAt: after(10), reason: 'Ops exception' }
  await assert.rejects(command(db, grant), { code: '42501' })
  await actor(db, admin)
  await assert.rejects(command(db, { ...grant, expiresAt: after(200) }), { code: '22023' })
  await command(db, grant)
  await actor(db, member)
  await db.exec("update public.shifts set title='Temporarily allowed' where id='first'")
  await assert.rejects(db.exec("insert into public.shift_registrations values ('extra','first','other','approved')"), { code: 'PT423' })
  assert.deepEqual(await feed(db), [])

  const overlap = await window(db, { actions: ['schedule'], brandId: 'one' })
  await actor(db, member)
  await assert.rejects(db.query("select public.ops_maintenance_assert_write('schedule','one')"), { code: 'PT423' })
  await actor(db, admin)
  await command(db, { operation: 'cancel', id: overlap.id })
  await owner(db)
  await db.query("update private.ops_maintenance_exceptions set expires_at=statement_timestamp()-interval '1 second' where window_id=$1", [plan.id])
  await actor(db, member)
  await assert.rejects(db.query("select public.ops_maintenance_assert_write('schedule','one')"), { code: 'PT423' })

  await actor(db, admin)
  await command(db, grant)
  const { exceptions } = await command(db, { operation: 'detail', id: plan.id })
  const active = exceptions.find(exception => Date.parse(exception.expires_at) > Date.now())
  await command(db, { operation: 'revoke', id: plan.id, exceptionId: active.id })
  await actor(db, member)
  await assert.rejects(db.query("select public.ops_maintenance_assert_write('schedule','one')"), { code: 'PT423' })
  await owner(db)
  await db.query("update private.ops_maintenance_windows set ends_at=statement_timestamp()-interval '1 second' where id=$1", [plan.id])
  await actor(db, member)
  await db.exec("update public.shifts set title='After maintenance' where id='first'")
})

test('active maintenance preserves draft saves, check-in/out and authorized emergency replacement', async t => {
  const db = await setup(t)
  await window(db, { actions: ['schedule','staffing','live','reports','attendance','storage','payroll'] })
  await actor(db, member)
  await db.exec(`insert into public.reports values ('draft','first','draft','one',null,null);
    update public.reports set note='updated draft' where id='draft';
    update public.reports set note='saved after reopening' where id='reopened';
    update public.reports set status='draft' where id='review';
    insert into public.self_attendance_events values ('checkin','first','check_in'), ('checkout','first','check_out');
    insert into public.self_attendance_photo_evidence values ('photo','first');
    insert into public.dashboard_updates values ('active-capture','first')`)
  for (const sql of [
    "update public.reports set status='in_review' where id='draft'",
    "update public.reports set note='change' where id='confirmed'",
    "update public.reports set deleted_at=now() where id='draft'",
    "delete from public.reports where id='draft'",
    "update public.reports set shift_id='second' where id='draft'",
    "insert into public.dashboard_updates values ('metrics','second')",
    "delete from public.dashboard_updates where id='active-capture'",
    "insert into public.workforce_actual_segments values ('actual','first')",
    "insert into public.workforce_payroll_periods values ('payroll','first')",
    "insert into public.operational_files values ('receipt','one','first')",
  ]) await assert.rejects(db.exec(sql), { code: 'PT423' })

  await actor(db, leader)
  await assert.rejects(db.query('select public.incident_replace_fixture(true,$1)', [replacementId]), { code: '42501' })
  await assert.rejects(db.query('select public.incident_replace_fixture(false,$1)', [replacementId]), { code: 'PT423' })
  await actor(db, admin)
  await assert.rejects(db.query("select private.replace_shift_assignment('first','segment','original','other','host',1,1,now(),'Emergency',true,$1)", [replacementId]), { code: '42501' })
  await db.query('select public.incident_replace_fixture(true,$1)', [replacementId])
  assert.equal(await value(db, "select status as value from public.shift_registrations where id='original'"), 'closed')
  assert.equal(await value(db, "select host_id as value from public.shifts where id='first'"), 'other')
  await assert.rejects(db.exec("update public.shift_registrations set user_id='member' where shift_id='first'"), { code: 'PT423' })
  await owner(db)
  assert.equal(await value(db, 'select count(*)::int as value from private.ops_maintenance_emergency_permits'), 0)
  assert.equal(await value(db, 'select count(*)::int as value from public.staff_incidents_fixture'), 1)
  assert.equal(await value(db, 'select count(*)::int as value from public.self_attendance_events'), 2)
})
