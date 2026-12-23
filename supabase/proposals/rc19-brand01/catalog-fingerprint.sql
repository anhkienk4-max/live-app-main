-- Read-only logical catalog fingerprint. Only the exact provider service_role table grant is normalized.
WITH raw AS (SELECT jsonb_build_object(
 'tables',coalesce((select jsonb_object_agg(c.relname,jsonb_build_object(
  'owner',pg_get_userbyid(c.relowner),'rls',c.relrowsecurity,'force',c.relforcerowsecurity,
  'acl',c.relacl::text,
  'columns',(select jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,pg_get_expr(d.adbin,d.adrelid),a.attacl::text) order by a.attnum) from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped),
  'constraints',(select jsonb_agg(jsonb_build_array(k.conname,pg_get_constraintdef(k.oid,true),k.convalidated) order by k.conname) from pg_constraint k where k.conrelid=c.oid),
  'indexes',(select jsonb_agg(pg_get_indexdef(i.indexrelid) order by ci.relname) from pg_index i join pg_class ci on ci.oid=i.indexrelid where i.indrelid=c.oid),
  'policies',(select jsonb_agg(to_jsonb(p)-'schemaname'-'tablename' order by p.policyname) from pg_policies p where p.schemaname=n.nspname and p.tablename=c.relname),
  'triggers',(select jsonb_agg(jsonb_build_array(t.tgname,pg_get_triggerdef(t.oid,true),t.tgenabled) order by t.tgname) from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal)
 )) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and left(c.relname,8)='brand01_'),'{}'::jsonb),
 'rpcs',coalesce((select jsonb_object_agg(n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',jsonb_build_object(
  'owner',pg_get_userbyid(p.proowner),'acl',p.proacl::text,'security_definer',p.prosecdef,'config',p.proconfig,
  'definition',encode(sha256(convert_to(replace(pg_get_functiondef(p.oid),E'\r\n',E'\n'),'UTF8')),'hex')
 )) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and left(p.proname,8)='brand01_'),'{}'::jsonb)
) AS doc),
normalized AS (
 SELECT jsonb_build_object(
 'tables', coalesce((SELECT jsonb_object_agg(key,
   CASE WHEN value->>'acl' IS NULL THEN value ELSE jsonb_set(value, '{acl}',
     to_jsonb(replace(replace(value->>'acl', ',service_role=arwdDxtm/postgres}', '}'), ',service_role=arwdDxtm/postgres,', ','))) END)
   FROM jsonb_each(doc->'tables')), '{}'::jsonb),
 'rpcs', coalesce((SELECT jsonb_object_agg(key,
   CASE WHEN value->>'acl' IS NULL THEN value ELSE jsonb_set(value, '{acl}',
     to_jsonb(replace(replace(value->>'acl', ',service_role=X/postgres}', '}'), ',service_role=X/postgres,', ','))) END)
   FROM jsonb_each(doc->'rpcs')), '{}'::jsonb)) AS doc FROM raw
)
SELECT encode(sha256(convert_to(doc::text,'UTF8')),'hex') AS fingerprint FROM normalized;
