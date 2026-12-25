-- 0187: two people of the team, one opens a waiting chat, both numbers drop and it still waits; an alert opened on one device is
-- read on the other, for that person only.
select test.suite('alert seen');
select test.mk_staff('Seen Ada', 'support') as ada, test.mk_staff('Seen Sam', 'support') as sam \gset
create function pg_temp.see(p_who uuid, p_key text) returns integer language sql as $$ select (app.door(p_who, 'aal2', 'staff_read', 'overview', '{}') ->> p_key)::integer $$;
select pg_temp.see(:'ada', 'chats_unread') as c0, pg_temp.see(:'ada', 'chats_waiting') as w0, pg_temp.see(:'ada', 'alerts_unread') as a0, pg_temp.see(:'sam', 'alerts_unread') as s0 \gset
select app.chat_open('{"vid": "00000000-0000-4000-8000-0000000190e1", "page": "/"}') ->> 'token' as tok \gset
select app.chat_visitor_message(:'tok', 'May I speak with a person?');
select app.chat_handoff(:'tok', 'asked for a person');
select id as cid from app.chat_conversation where token = :'tok' \gset
insert into app.alert (staff_id, code, tier, title, url) select x, 'test_187', 'normal', 'A chat waits', '/staff/chat?c=' || :'cid' from unnest(array[:'ada', :'sam']::uuid[]) x;
select test.ok('it waits: the menu counts it for both, with an alert each', pg_temp.see(:'ada', 'chats_unread') = :c0 + 1 and pg_temp.see(:'sam', 'chats_unread') = :c0 + 1 and pg_temp.see(:'ada', 'alerts_unread') > :a0 and pg_temp.see(:'sam', 'alerts_unread') > :s0);
select app.chat_thread(:'ada', jsonb_build_object('id', :'cid'));
select test.eq('Ada opens it: Sam''s chat number drops', pg_temp.see(:'sam', 'chats_unread'), :c0);
select test.eq('and the alerts of both', concat_ws(' ', pg_temp.see(:'ada', 'alerts_unread'), pg_temp.see(:'sam', 'alerts_unread')), concat_ws(' ', :a0, :s0));
select test.eq('Today still lists it as waiting', pg_temp.see(:'sam', 'chats_waiting'), :w0 + 1);

insert into app.alert (staff_id, code, tier, title, url) select x, 'test_187', 'normal', 'A request', '/staff/requests/00000000-0000-4000-8000-0000000190aa' from unnest(array[:'ada', :'sam']::uuid[]) x;
select test.eq('Ada opens the page on her phone', app.alert_seen(:'ada', null, '/staff/requests/00000000-0000-4000-8000-0000000190aa'), 1);
select test.eq('it is read on her computer, and Sam still has his', concat_ws(' ', pg_temp.see(:'ada', 'alerts_unread'), pg_temp.see(:'sam', 'alerts_unread')), concat_ws(' ', :a0, :s0 + 1));

insert into app.alert (staff_id, code, tier, title, url, created_at) values (:'sam', 'test_187', 'normal', 'Old and unread', '/staff/leads', now() - interval '90 days');
insert into app.alert (staff_id, code, tier, title, url, read_at) select :'sam', 'test_187', 'normal', 'Read ' || n, '/staff/leads', now() from generate_series(1, 120) n;
select test.eq('the list holds every alert the menu counts', (select count(*)::integer from jsonb_array_elements(app.door(:'sam', 'aal2', 'staff_read', 'alerts', '{}')) x where x ->> 'read_at' is null), pg_temp.see(:'sam', 'alerts_unread'));
