-- 0146: the Almash login opens the account of a proven address, and never one that is closed.
select test.suite('almash_login');
update app.setting set value = 'true' where key = 'almash_login_on'; -- 0154: an Admin setting shows it
create or replace function pg_temp.tok(t text) returns text language sql as $$ select encode(sha256(t::bytea), 'hex') $$;
select test.eq('no account for the address: nothing is made', app.api('almash_signin', '{"email": "al-none@example.test"}'), '{"id": null, "closed": false}'::jsonb);
select app.api('account_register', '{"email": "al-a@example.test", "name": "Al Aday", "password_hash": "somebody-elses"}') ->> 'id' as a \gset
insert into app.account_session (token_hash, account_id, expires_at) values (pg_temp.tok('al-s'), :'a', now() + interval '1 day');
insert into app.account_token (token_hash, account_id, kind, expires_at) values (pg_temp.tok('al-l'), :'a', 'reset', now() + interval '1 hour');
select test.eq('the account of the address, however it is typed', app.api('almash_signin', '{"email": " AL-A@example.test "}') ->> 'id', :'a');
select test.ok('an account nobody had confirmed loses its password, sessions and open links, and is confirmed',
  (select password_hash is null and email_verified_at is not null from app.account where id = :'a')
  and not exists (select 1 from app.account_session where account_id = :'a') and not exists (select 1 from app.account_token where account_id = :'a' and used_at is null));
update app.account set password_hash = 'mine' where id = :'a';
insert into app.account_session (token_hash, account_id, expires_at) values (pg_temp.tok('al-s2'), :'a', now() + interval '1 day');
select app.api('almash_signin', '{"email": "al-a@example.test"}');
select test.ok('a confirmed account keeps its password and sessions', (select password_hash = 'mine' from app.account where id = :'a') and exists (select 1 from app.account_session where account_id = :'a'));
update app.account set suspended_at = now(), suspended_reason = 'test' where id = :'a';
select test.eq('a suspended account stays closed', app.api('almash_signin', '{"email": "al-a@example.test"}'), '{"id": null, "closed": true}'::jsonb);
update app.setting set value = 'false' where key = 'almash_login_on';
