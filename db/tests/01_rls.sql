-- Row-level security on every table; nothing for anon, authenticated or PUBLIC.
select test.suite('rls');
select test.eq('every table in app and public has row-level security', (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('app', 'public') and c.relkind = 'r' and not c.relrowsecurity), 0::bigint);
select test.eq('no table or view grants anything to a browser role', (select count(*) from information_schema.role_table_grants where table_schema in ('app', 'public') and grantee in ('anon', 'authenticated', 'PUBLIC')), 0::bigint);
select test.eq('no policy is a plain true for writes', (select count(*) from pg_policies where schemaname in ('app', 'public') and cmd <> 'SELECT' and coalesce(qual, 'true') = 'true' and coalesce(with_check, 'true') = 'true'), 0::bigint);
set role anon;
select test.eq('anon cannot read accounts', test.visible('select 1 from app.account'), -1::bigint);
select test.eq('anon cannot read rent requests', test.visible('select 1 from app.rent_request'), -1::bigint);
select test.eq('anon cannot read the lister view', test.visible('select 1 from app.v_request_for_lister'), -1::bigint);
select test.throws('anon cannot call the gateway', $$select app.api('site_boot', '{}')$$, 'permission denied');
reset role;
set role authenticated;
select test.eq('authenticated cannot read leads', test.visible('select 1 from app.lead'), -1::bigint);
select test.throws('authenticated cannot call the door', $$select app.door(gen_random_uuid(), 'aal2', 'staff_read', 'whoami')$$, 'permission denied');
reset role;
