-- SECURITY DEFINER functions: search_path set, callable only by the server's role. The gateway's list is pinned.
<<<<<<< HEAD
\set API_COUNT 381
\set DOOR_COUNT 207
=======
\set API_COUNT 384
\set DOOR_COUNT 209
>>>>>>> origin/main
\set MARKER 208
select test.suite('security');
select test.eq('every SECURITY DEFINER function sets search_path', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public') and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')), 0::bigint);
select test.eq('no function in app is executable by a browser role', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0::bigint);
select test.ok('the server role may call the gateway and the door', has_function_privilege('service_role', 'app.api(text, jsonb)', 'execute') and has_function_privilege('service_role', 'app.door(uuid, text, text, text, jsonb)', 'execute'));
select test.throws('the gateway refuses a name that is not on its list', $$select app.api('account_json', '{}')$$, 'not available');
select test.throws('the gateway refuses SQL as a name', $$select app.api('x; drop table app.account', '{}')$$, 'not available');
-- the allow-lists: every name has its function, every function its name, and both counts are pinned (adding one is a visible decision)
select test.eq('every gateway name has its function and the reverse', (select count(*) from (select 'api_' || name as f from app.api_allow) a full join (select p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname like 'api\_%') b using (f) where a.f is null or b.f is null), 0::bigint);
select test.eq('the gateway list is pinned', (select count(*) from app.api_allow), :API_COUNT::bigint);
select test.eq('every door name has its function', (select count(*) from app.door_allow d where d.name <> 'whoami' and to_regprocedure('app.d_' || d.name || '(jsonb)') is null), 0::bigint);
select test.eq('every door function is on the list', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname like 'd\_%' and not exists (select 1 from app.door_allow d where 'd_' || d.name = p.proname)), 0::bigint);
select test.eq('the door list is pinned', (select count(*) from app.door_allow), :DOOR_COUNT::bigint);
select test.eq('the schema marker equals the newest migration', (select version from app.schema_marker), :MARKER);
select test.throws('the audit log cannot be changed', $$insert into app.audit_log (actor, action) values ('t', 't'); update app.audit_log set action = 'x'$$, 'cannot be changed');
-- kit 0.1.1 posture: the server role works through the two functions and nothing else
-- (CarmaCars 34c6e64d) pg_temp last in app and in public, and the failing names are listed, not only counted
select test.eq('every SECURITY DEFINER function in public and app ends its search_path with pg_temp (names any other)', (select string_agg(p.oid::regprocedure::text, ', ' order by 1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app', 'public') and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c ~ '^search_path=.*, pg_temp$')), null::text);
select test.eq('every foreign key in app has an index', (select count(*) from pg_constraint c where c.contype = 'f' and c.connamespace = 'app'::regnamespace and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey)), 0::bigint);
set role service_role;
select test.ok('the server role reads the site through the gateway', (app.api('site_boot', '{}') -> 'categories') is not null);
select test.ok('and searches listings without table access', (app.api('listing_search', '{}') -> 'facts') is not null);
select test.eq('the server role cannot read accounts directly', test.visible('select 1 from app.account'), -1::bigint);
select test.eq('or rent requests', test.visible('select 1 from app.rent_request'), -1::bigint);
select test.throws('or rewrite the audit log', $$update app.audit_log set action = 'x'$$, 'permission denied');
reset role;
select test.throws('the audit log refuses TRUNCATE', $$truncate app.audit_log$$, 'cannot be changed');
