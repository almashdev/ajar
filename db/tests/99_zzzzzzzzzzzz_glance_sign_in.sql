-- 0173: the card of a phone ends with the sign-in of that phone.
select test.suite('glance sign-in');
insert into app.account (email, name, email_verified_at) values ('gs-one@example.test', 'Gale Sample', now()) returning id as gs \gset
insert into app.account_session (token_hash, account_id, expires_at) values (repeat('d1', 32), :'gs', now() + interval '1 day'), (repeat('d2', 32), :'gs', now() + interval '1 day');
create function pg_temp.op(p_acc text, p_token text, p_session text) returns jsonb language sql as $$
  select app.api('glance_open', jsonb_build_object('account_id', p_acc, 'token', p_token, 'platform', 'ios', 'app', '1.1.0', 'start', repeat('ab', 20), 'session', p_session)) $$;
create function pg_temp.of(p_token text) returns text language sql as $$ select who from app.glance_phone where token = p_token $$;
select pg_temp.op(:'gs', 'glance-sign-in-1111111111', repeat('d1', 32)), pg_temp.op(:'gs', 'glance-sign-in-2222222222', repeat('d2', 32));
select app.api('glance_card', jsonb_build_object('account_id', :'gs', 'token', 'glance-sign-in-1111111111', 'key', 'pickup:0001', 'activity', 'a1', 'live', repeat('cd', 20)));
select app.api('glance_due', '{"limit": 500}');
select test.eq('signed in: the phone is theirs', pg_temp.of('glance-sign-in-1111111111'), 'member:' || :'gs');
update app.account_session set expires_at = now() - interval '1 minute' where token_hash = repeat('d1', 32);
select app.api('glance_due', '{"limit": 500}') as due \gset
select test.eq('run out: the phone is looked at once more, for nobody', (select x ->> 'who' from jsonb_array_elements((:'due')::jsonb) x where x ->> 'token' = 'glance-sign-in-1111111111'), 'member:00000000-0000-0000-0000-000000000000');
select test.eq('with its running card, so the tick can end it', (select x ->> 'activity' from jsonb_array_elements((:'due')::jsonb) x where x ->> 'token' = 'glance-sign-in-1111111111'), repeat('cd', 20));
select test.eq('nobody has nothing to show', app.api('glance_facts', '{"who": "member:00000000-0000-0000-0000-000000000000"}') -> 'rentals', '[]'::jsonb);
select test.eq('the other phone stays theirs', pg_temp.of('glance-sign-in-2222222222'), 'member:' || :'gs');
insert into app.account_session (token_hash, account_id, expires_at) values (repeat('d3', 32), :'gs', now() + interval '1 day');
delete from app.account_session where token_hash = repeat('d2', 32);
select test.eq('signed out on one phone: only that one', pg_temp.of('glance-sign-in-2222222222'), 'member:00000000-0000-0000-0000-000000000000');
select pg_temp.op(:'gs', 'glance-sign-in-2222222222', repeat('d3', 32));
select test.eq('signed in again: theirs again', pg_temp.of('glance-sign-in-2222222222'), 'member:' || :'gs');
select pg_temp.op(:'gs', 'glance-sign-in-1111111111', repeat('d3', 32));
select test.eq('the cards this phone was already given stay known', (select count(*) from app.glance_card where token = 'glance-sign-in-1111111111'), 1::bigint);
delete from app.account_session where token_hash = repeat('d3', 32);
insert into app.account (email, name, email_verified_at) values ('gs-two@example.test', 'Terry Sample', now()) returning id as g2 \gset
select pg_temp.op(:'g2', 'glance-sign-in-1111111111', repeat('d4', 32));
select test.eq('another person on the phone starts clean', (select count(*) from app.glance_card where token = 'glance-sign-in-1111111111'), 0::bigint);
