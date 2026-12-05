-- What every kit template must hold on a plain database (spec 3.4). Catalog checks, so a new table or function in any
-- template is covered without a new test.
select test.suite('kit security');

-- Functions: none in app is callable by a browser role or by PUBLIC.
select test.eq('no app function is executable by anon, authenticated or PUBLIC',
  (select coalesce(string_agg(p.oid::regprocedure::text || ' (' || r.who || ')', ', ' order by p.proname, r.who), 'none')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     cross join lateral (
       select 'anon' as who where has_function_privilege('anon', p.oid, 'execute')
       union all select 'authenticated' where has_function_privilege('authenticated', p.oid, 'execute')
       union all select 'PUBLIC' where exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')
     ) r
    where n.nspname = 'app'),
  'none');

-- Functions: every one fixes its search_path, and a SECURITY DEFINER one ends it with pg_temp so a temporary object
-- can never be found before the real one.
select test.eq('every app function sets search_path',
  (select coalesce(string_agg(p.oid::regprocedure::text, ', ' order by p.proname), 'none')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),
  'none');
select test.eq('every SECURITY DEFINER search_path names pg_temp last (or is empty)',
  (select coalesce(string_agg(p.oid::regprocedure::text, ', ' order by p.proname), 'none')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.prosecdef
      and not exists (select 1 from unnest(p.proconfig) c where c ~ '^search_path=(""|.*, ?pg_temp)$')),
  'none');
select test.eq('a trigger function is never SECURITY DEFINER here',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.prorettype = 'trigger'::regtype and p.prosecdef), 0::bigint);

-- The server role can run what the kit calls. Without these the kit's calls fail on a database with no default privileges.
select test.ok('service_role may use schema app', has_schema_privilege('service_role', 'app', 'usage'));
select test.eq('service_role may execute every app function that is not a trigger function',
  (select coalesce(string_agg(p.oid::regprocedure::text, ', ' order by p.proname), 'none')
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.prorettype <> 'trigger'::regtype and not has_function_privilege('service_role', p.oid, 'execute')),
  'none');
select test.eq('service_role may read every app table',
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), 'none')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'app' and c.relkind = 'r' and not has_table_privilege('service_role', c.oid, 'select')),
  'none');
select test.eq('service_role holds no TRUNCATE, REFERENCES or TRIGGER on an app table',
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), 'none')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'app' and c.relkind = 'r'
      and (has_table_privilege('service_role', c.oid, 'truncate') or has_table_privilege('service_role', c.oid, 'references') or has_table_privilege('service_role', c.oid, 'trigger'))),
  'none');
select test.ok('service_role may not change or delete the audit log',
  not has_table_privilege('service_role', 'app.audit_log', 'update') and not has_table_privilege('service_role', 'app.audit_log', 'delete'));
select test.ok('service_role may not write the schema marker',
  not has_table_privilege('service_role', 'app.schema_marker', 'insert, update, delete'));

-- Tables: row-level security everywhere, nothing for the browser roles.
select test.eq('every app table has row-level security',
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), 'none')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and c.relkind = 'r' and not c.relrowsecurity),
  'none');
select test.eq('anon and authenticated hold nothing on any app table',
  (select coalesce(string_agg(c.relname, ', ' order by c.relname), 'none')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'app' and c.relkind = 'r'
      and (has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
        or has_table_privilege('authenticated', c.oid, 'select, insert, update, delete, truncate, references, trigger'))),
  'none');
select test.ok('anon and authenticated may not use schema app',
  not has_schema_privilege('anon', 'app', 'usage') and not has_schema_privilege('authenticated', 'app', 'usage'));

-- Foreign keys: each has an index that starts with its columns and covers every row (a partial index does not count).
select test.eq('every foreign key has an index',
  (select coalesce(string_agg(format('%s (%s)', c.conrelid::regclass, c.conname), ', ' order by c.conrelid::regclass::text, c.conname), 'none')
     from pg_constraint c join pg_namespace n on n.oid = c.connamespace
    where c.contype = 'f' and n.nspname = 'app'
      and not exists (
        select 1 from pg_index i
         where i.indrelid = c.conrelid and i.indpred is null and i.indisvalid
           and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(c.conkey)] @> c.conkey
           and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(c.conkey)] <@ c.conkey)),
  'none');
