-- R48 security audit (docs/handoff/SECURITY_AUDIT.md): the database half of items 6, 12 and 13.
select test.suite('r48_security');

-- 12: no view or materialised view reads past row-level security
select test.eq('every view in app and public runs as the caller (security_invoker)',
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'v' and n.nspname in ('app', 'public') and not coalesce('security_invoker=true' = any (c.reloptions), false)), 0::bigint);
select test.eq('no materialised view in app or public is readable by anon or authenticated',
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'm' and n.nspname in ('app', 'public') and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'))), 0::bigint);
select test.eq('every security definer function pins its search_path',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('app', 'public') and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) x where x like 'search_path=%')), 0::bigint);

-- 6 and 13: one-time links work once, expire, and only their hash is stored
select app.api('account_register', '{"email": "secaudit@example.test", "name": "Sam Audit", "password_hash": "x"}') ->> 'id' as a \gset
select app.api('token_create', jsonb_build_object('account_id', :'a', 'kind', 'reset', 'token_hash', repeat('a', 64), 'minutes', 60));
select test.eq('a reset link works the first time', app.api('token_use', jsonb_build_object('token_hash', repeat('a', 64), 'kind', 'reset')) ->> 'account_id', :'a');
select test.throws('and never again', $$ select app.api('token_use', jsonb_build_object('token_hash', repeat('a', 64), 'kind', 'reset')) $$);
select app.api('token_create', jsonb_build_object('account_id', :'a', 'kind', 'link', 'token_hash', repeat('b', 64), 'minutes', 20));
select test.throws('a sign-in link is not a reset link', $$ select app.api('token_use', jsonb_build_object('token_hash', repeat('b', 64), 'kind', 'reset')) $$);
update app.account_token set expires_at = now() - interval '1 second' where token_hash = repeat('b', 64);
select test.throws('an expired link is refused', $$ select app.api('token_use', jsonb_build_object('token_hash', repeat('b', 64), 'kind', 'link')) $$);
select test.eq('session and link tables hold hashes, not tokens',
  (select count(*) from information_schema.columns where table_schema = 'app' and table_name in ('account_session', 'account_token') and column_name in ('token', 'raw_token', 'secret')), 0::bigint);

-- a session token from the app and one from the site are the same kind of row: signing out or a password change ends both
select app.api('session_create', jsonb_build_object('account_id', :'a', 'token_hash', repeat('c', 64), 'days', 30));
select test.ok('the app token signs in', app.api('session_get', jsonb_build_object('token_hash', repeat('c', 64))) ->> 'id' = :'a');
select app.api('password_set', jsonb_build_object('account_id', :'a', 'password_hash', 'y'));
select test.ok('a password change ends the app token too', app.api('session_get', jsonb_build_object('token_hash', repeat('c', 64))) is null or app.api('session_get', jsonb_build_object('token_hash', repeat('c', 64))) = 'null'::jsonb);

-- 13: no code, label or token is built from random() (gen_random_uuid and gen_random_bytes are crypto sources)
select test.eq('no function builds a code from random()', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.prosrc ~ 'floor\(random\(\)'), 0::bigint);
