-- SECURITY DEFINER functions: search_path set, callable only by the server's role. The gateway's list is pinned.
select test.suite('security');
select test.eq('every SECURITY DEFINER function sets search_path', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public') and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')), 0::bigint);
select test.eq('no function in app is executable by a browser role', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0::bigint);
select test.ok('the server role may call the gateway and the door', has_function_privilege('service_role', 'app.api(text, jsonb)', 'execute') and has_function_privilege('service_role', 'app.door(uuid, text, text, text, jsonb)', 'execute'));
select test.throws('the gateway refuses a name that is not on its list', $$select app.api('account_json', '{}')$$, 'not available');
select test.throws('the gateway refuses SQL as a name', $$select app.api('x; drop table app.account', '{}')$$, 'not available');
select test.eq('every listed gateway name has its function', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname like 'api\_%'), 63::bigint);
select test.eq('the schema marker equals the newest migration', (select version from app.schema_marker), 14);
select test.throws('the audit log cannot be changed', $$insert into app.audit_log (actor, action) values ('t', 't'); update app.audit_log set action = 'x'$$, 'cannot be changed');
-- kit 0.1.1 posture: the server role works through the two functions and nothing else
select test.eq('every SECURITY DEFINER function ends its search_path with pg_temp', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.prosecdef and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%pg_temp')), 0::bigint);
select test.eq('every foreign key in app has an index', (select count(*) from pg_constraint c where c.contype = 'f' and c.connamespace = 'app'::regnamespace and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey)), 0::bigint);
set role service_role;
select test.ok('the server role reads the site through the gateway', (app.api('site_boot', '{}') -> 'categories') is not null);
select test.ok('and searches listings without table access', (app.api('listing_search', '{}') -> 'facts') is not null);
select test.eq('the server role cannot read accounts directly', test.visible('select 1 from app.account'), -1::bigint);
select test.eq('or rent requests', test.visible('select 1 from app.rent_request'), -1::bigint);
select test.throws('or rewrite the audit log', $$update app.audit_log set action = 'x'$$, 'permission denied');
reset role;
select test.throws('the audit log refuses TRUNCATE', $$truncate app.audit_log$$, 'cannot be changed');
