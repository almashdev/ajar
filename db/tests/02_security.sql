-- SECURITY DEFINER functions: search_path set, callable only by the server's role. The gateway's list is pinned.
select test.suite('security');
select test.eq('every SECURITY DEFINER function sets search_path', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public') and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')), 0::bigint);
select test.eq('no function in app is executable by a browser role', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0::bigint);
select test.ok('the server role may call the gateway and the door', has_function_privilege('service_role', 'app.api(text, jsonb)', 'execute') and has_function_privilege('service_role', 'app.door(uuid, text, text, text, jsonb)', 'execute'));
select test.throws('the gateway refuses a name that is not on its list', $$select app.api('account_json', '{}')$$, 'not available');
select test.throws('the gateway refuses SQL as a name', $$select app.api('x; drop table app.account', '{}')$$, 'not available');
select test.eq('every listed gateway name has its function', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname like 'api\_%'), 63::bigint);
select test.eq('the schema marker equals the newest migration', (select version from app.schema_marker), 13);
select test.throws('the audit log cannot be changed', $$insert into app.audit_log (actor, action) values ('t', 't'); update app.audit_log set action = 'x'$$, 'cannot be changed');
