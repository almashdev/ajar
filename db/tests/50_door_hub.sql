select test.suite('door and hub');
select test.mk_staff('Ada', 'admin') as ada \gset
select test.mk_staff('Sam', 'support') as sam \gset
select test.mk_staff('Mo', 'marketing') as mo \gset
select test.throws('no second step, no door', format($$select app.door(%L, 'aal1', 'staff_read', 'overview')$$, :'sam'), 'second step');
select test.throws('an unknown person has no access', $$select app.door(gen_random_uuid(), 'aal2', 'staff_read', 'overview')$$, 'do not have access');
select test.throws('admin reads are for administrators', format($$select app.door(%L, 'aal2', 'admin_read', 'settings')$$, :'sam'), 'administrators');
select test.throws('a name off the list is refused', format($$select app.door(%L, 'aal2', 'staff_read', 'settings')$$, :'ada'), 'not available');
select test.ok('the overview counts', (app.door(:'sam', 'aal2', 'staff_read', 'overview') ->> 'listings_live')::integer >= 1);
select test.throws('a setting keeps its form', format($$select app.door(%L, 'aal2', 'admin_do', 'setting_set', '{"key": "request_expiry_hours", "value": "soon"}')$$, :'ada'), 'wrong form');
select test.lives('an admin changes a setting', format($$select app.door(%L, 'aal2', 'admin_do', 'setting_set', '{"key": "request_expiry_hours", "value": 24}')$$, :'ada'));
select test.ok('and it is in the audit log', exists (select 1 from app.audit_log where action = 'setting_set' and subject = 'request_expiry_hours'));
select test.ok('call scripts read numbers from settings, not typed', app.door(:'sam', 'aal2', 'staff_read', 'scripts')::text like '%24 hours%' and app.door(:'sam', 'aal2', 'staff_read', 'scripts')::text not like '%{{%');
select test.ok('no greeting names the business', (select count(*) from app.call_script where body::text ~* 'thank you for calling ajar|this is ajar') = 0);
update app.staff set active = false where id = :'mo';
select test.throws('an ended person is out at once', format($$select app.door(%L, 'aal2', 'staff_read', 'overview')$$, :'mo'), 'do not have access');
-- hub contract read models
select test.eq('to-dos page by limit plus one', jsonb_array_length(app.api('int_todos', '{"limit": 1, "status": "open"}')), 2);
select test.ok('activity summaries carry no email or phone', (select bool_and(a ->> 'summary' !~ '@' and a ->> 'summary' !~ '\d{3}[\s.-]?\d{3}[\s.-]?\d{4}') from jsonb_array_elements(app.api('int_activity', '{"limit": 200}')) a));
update app.account set phone = '+14165550177' where email = 'rae@example.test';
select test.eq('the shared line finds a renter by phone', app.api('int_customer', '{"phone": "+14165550177"}') ->> 'kind', 'renter');
select test.eq('and a lister', app.api('int_customer', jsonb_build_object('phone', (select phone from app.account where email = 'lina@example.test'))) ->> 'kind', 'lister');
select test.ok('with the open items for the pop-up', jsonb_array_length(app.api('int_customer', '{"phone": "+14165550177"}') -> 'open_items') >= 1);
select test.ok('an unknown number is found nowhere', app.api('int_customer', '{"phone": "+14165550000"}') is null);
select test.ok('the phone lookup uses the index', (select count(*) from pg_indexes where schemaname = 'app' and indexname in ('account_phone', 'lead_phone')) = 2);
select test.lives('staff sync adds a person', $$select app.api('int_staff_sync', '{"staff_id": "11111111-1111-4111-8111-111111111111", "email": "new@example.test", "name": "New", "role": "finance", "status": "active"}')$$);
select test.throws('with a role this business knows', $$select app.api('int_staff_sync', '{"staff_id": "11111111-1111-4111-8111-111111111112", "email": "n2@example.test", "name": "N", "role": "wizard"}')$$, 'not known');
select app.api('int_staff_sync', '{"staff_id": "11111111-1111-4111-8111-111111111111", "email": "new@example.test", "name": "New", "role": "finance", "status": "ended"}');
select test.ok('ended removes access and revokes sessions', (app.api('staff_gate', '{"sid": "s", "staff_id": "11111111-1111-4111-8111-111111111111"}') ->> 'revoked')::boolean);
select test.lives('revoke is idempotent', $$select app.api('int_revoke', '{"sid": "abc"}'), app.api('int_revoke', '{"sid": "abc"}')$$);
select (select id from app.todo where done_at is null and kind = 'rent_request' limit 1) as todo \gset
select test.throws('a to-do that closes itself cannot be closed by hand', format($$select app.api('int_action', '{"key": "k1", "staff_id": "%s", "action": "todo.close", "target": {"kind": "todo", "id": "%s"}}')$$, :'sam', :'todo'), 'closes by itself');
insert into app.todo (title) values ('Call the print shop') returning id as t2 \gset
select app.api('int_action', jsonb_build_object('key', 'k2', 'staff_id', :'sam'::uuid, 'action', 'todo.close', 'target', jsonb_build_object('kind', 'todo', 'id', :'t2'))) as a1 \gset
select test.ok('a hub action runs through the door and is audited as via hub', (:'a1'::jsonb ->> 'ok')::boolean and exists (select 1 from app.audit_log where detail ->> 'via' = 'hub'));
select test.eq('the same key replays the first answer', app.api('int_action', jsonb_build_object('key', 'k2', 'staff_id', :'sam'::uuid, 'action', 'todo.close', 'target', jsonb_build_object('kind', 'todo', 'id', :'t2'))), :'a1'::jsonb);
select test.throws('snooze is at most 7 days', format($$select app.door(%L, 'aal2', 'staff_do', 'todo_snooze', '{"id": "%s", "until": "%s"}')$$, :'sam', :'todo', now() + interval '9 days'), 'up to 7 days');
select test.eq('money is zero until payments ship, cents are integers', (app.api('int_money', jsonb_build_object('from', current_date - 5, 'to', current_date)) #>> '{summary,gross_cents}')::integer, 0);
select test.ok('a jti is accepted once', (app.api('jti', jsonb_build_object('jti', 'j1', 'expires', now() + interval '5 minutes')) ->> 'fresh')::boolean and not (app.api('jti', jsonb_build_object('jti', 'j1', 'expires', now() + interval '5 minutes')) ->> 'fresh')::boolean);
