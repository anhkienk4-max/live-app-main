import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const migration = readFileSync(
  new URL('../supabase/migrations/20261220130000_rc19_shift_staffing_segments_update_rpc.sql', import.meta.url),
  'utf8',
)
const rpcDefinition = migration.match(/CREATE OR REPLACE FUNCTION public\.update_shift_with_staffing_segments\([\s\S]*?\$function\$;/i)?.[0]

test('transactional segment RPC commits parent and segment changes together', async () => {
  assert.ok(rpcDefinition, 'forward migration defines the segment update RPC')
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE SCHEMA private;
      CREATE TABLE public.shifts(id text primary key, title text not null);
      CREATE TABLE public.shift_staffing_segments(shift_id text, segment_index integer, start_time text);
      INSERT INTO public.shifts VALUES ('s1', 'before');
      INSERT INTO public.shift_staffing_segments VALUES ('s1', 1, '09:00');
      CREATE FUNCTION public.update_shift(text,jsonb,boolean,integer) RETURNS public.shifts
      LANGUAGE plpgsql AS $$ DECLARE result public.shifts; BEGIN
        UPDATE public.shifts SET title=$2->>'title' WHERE id=$1 RETURNING * INTO result;
        RETURN result;
      END $$;
      CREATE FUNCTION private.c511_replace_shift_segments(text,jsonb) RETURNS void
      LANGUAGE plpgsql AS $$ BEGIN
        DELETE FROM public.shift_staffing_segments WHERE shift_id=$1;
        IF EXISTS (SELECT 1 FROM jsonb_array_elements($2) item WHERE item->>'segment_index'='99') THEN
          RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='STAFFING_SEGMENT_FIXTURE_REJECTED';
        END IF;
        INSERT INTO public.shift_staffing_segments
          SELECT $1, (item->>'segment_index')::integer, item->>'start_time'
          FROM jsonb_array_elements($2) item;
      END $$;
      CREATE FUNCTION private.assert_shift_staffing_consistent(public.shifts) RETURNS void
      LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
    `)
    await db.exec(rpcDefinition)

    await db.query(`SELECT public.update_shift_with_staffing_segments(
      's1', '{"title":"committed"}'::jsonb,
      '[{"segment_index":1,"start_time":"10:00"},{"segment_index":2,"start_time":"11:00"}]'::jsonb,
      false, null)`)
    const committed = await db.query('SELECT title FROM public.shifts WHERE id=$1', ['s1'])
    const committedSegments = await db.query('SELECT segment_index,start_time FROM public.shift_staffing_segments WHERE shift_id=$1 ORDER BY segment_index', ['s1'])
    assert.equal(committed.rows[0].title, 'committed')
    assert.deepEqual(committedSegments.rows, [
      { segment_index: 1, start_time: '10:00' },
      { segment_index: 2, start_time: '11:00' },
    ])

    await assert.rejects(db.query(`SELECT public.update_shift_with_staffing_segments(
      's1', '{"title":"must roll back"}'::jsonb,
      '[{"segment_index":99,"start_time":"12:00"}]'::jsonb,
      false, null)`), /STAFFING_SEGMENT_FIXTURE_REJECTED/)
    const afterFailure = await db.query('SELECT title FROM public.shifts WHERE id=$1', ['s1'])
    const afterFailureSegments = await db.query('SELECT segment_index,start_time FROM public.shift_staffing_segments WHERE shift_id=$1 ORDER BY segment_index', ['s1'])
    assert.equal(afterFailure.rows[0].title, 'committed')
    assert.deepEqual(afterFailureSegments.rows, [
      { segment_index: 1, start_time: '10:00' },
      { segment_index: 2, start_time: '11:00' },
    ])
  } finally {
    await db.close()
  }
})

test('segment update RPC is granted only to authenticated and pins search_path', () => {
  assert.match(migration, /SET search_path\s*=\s*''/i)
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.update_shift_with_staffing_segments[\s\S]*?FROM PUBLIC, anon, service_role/i)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.update_shift_with_staffing_segments[\s\S]*?TO authenticated/i)
  assert.match(migration, /CREATE OR REPLACE FUNCTION private\.capture_shift_staffing_segment_audit\([\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path\s*=\s*''/i)
  assert.match(migration, /CREATE TRIGGER audit_shift_staffing_segments_change[\s\S]*?ON public\.shift_staffing_segments[\s\S]*?EXECUTE FUNCTION private\.capture_shift_staffing_segment_audit\(\)/i)
})
