-- 0132: the staff desks by role, the audit log without noise, numbers that agree, Setup that ticks itself.
select test.suite('staff_desks');
select test.mk_staff('DeskSup', 'support') as sup, test.mk_staff('DeskTs', 'trust_safety') as ts, test.mk_staff('DeskFin', 'finance') as fin, test.mk_staff('DeskMkt', 'marketing') as mkt, test.mk_staff('DeskAdm', 'admin') as adm \gset
-- every line of app.door_role, for every role: refused with the same words, or not refused for the role
create temp table desk_try (name text, role text, want boolean, got text);
do $$
declare r record; s record; m text;
begin
  for r in select d.name, d.roles from app.door_role d join app.door_allow a on a.name = d.name and a.call = 'staff_read' loop
    for s in select id, role from app.staff where name like 'Desk%' loop
      m := 'ok';
      begin perform app.door(s.id, 'aal2', 'staff_read', r.name, '{}'); exception when others then m := sqlerrm; end;
      insert into desk_try values (r.name, s.role, s.role = 'admin' or s.role = any (r.roles), m);
    end loop;
  end loop;
end $$;
select test.ok('the rule covers the desks', (select count(distinct name) from desk_try) >= 30);
select test.eq('a role without the desk is refused by the database', (select string_agg(name || ':' || role, ' ') from desk_try where not want and got <> 'Your role cannot do this.'), null);
select test.eq('a role with the desk is let in', (select string_agg(name || ':' || role, ' ') from desk_try where want and got ilike '%role%'), null);
select test.ok('app.door_role is closed to the site role', not has_table_privilege('service_role', 'app.door_role', 'select') and (select relrowsecurity from pg_class where oid = 'app.door_role'::regclass));
-- audit
select count(*) as before from app.audit_log \gset
select app.door(:'sup', 'aal2', 'staff_do', 'alert_read', '{}');
select test.eq('reading an alert is not a change', (select count(*) from app.audit_log), :before::bigint);
insert into app.todo (title, role) values ('Desk snooze me', 'support') returning id as td \gset
select app.door(:'sup', 'aal2', 'staff_do', 'todo_assign', jsonb_build_object('id', :'td', 'staff_id', :'sup'));
select test.eq('giving a to-do is one line in the log, with its record', (select count(*) from jsonb_array_elements(app.door(:'adm', 'aal2', 'admin_read', 'audit', jsonb_build_object('who', :'sup'))) x where x ->> 'subject' = 'todo_assign' and x ->> 'target' = :'td'), 1::bigint);
-- to-dos
select (app.door(:'sup', 'aal2', 'staff_read', 'overview', '{}') ->> 'todos_open')::int as n_sup, (app.door(:'mkt', 'aal2', 'staff_read', 'overview', '{}') ->> 'todos_open')::int as n_mkt \gset
select test.eq('the menu number is the person''s list', :n_sup, (select count(*)::int from jsonb_array_elements(app.door(:'sup', 'aal2', 'staff_read', 'todos', '{}')) t where t ->> 'role' is null or t ->> 'role' = 'support' or t ->> 'assignee_id' = :'sup'));
select app.door(:'sup', 'aal2', 'staff_do', 'todo_snooze', jsonb_build_object('id', :'td', 'until', now() + interval '1 day'));
select test.ok('a snoozed to-do leaves the list and the number', not exists (select 1 from jsonb_array_elements(app.door(:'sup', 'aal2', 'staff_read', 'todos', '{}')) t where t ->> 'id' = :'td')
  and (app.door(:'sup', 'aal2', 'staff_read', 'overview', '{}') ->> 'todos_open')::int = :n_sup - 1);
-- numbers against desks
select app.door(:'adm', 'aal2', 'staff_read', 'overview', '{}') as o \gset
select test.eq('late agrees with Pickups and returns', (:'o'::jsonb ->> 'late')::int, jsonb_array_length(app.door(:'adm', 'aal2', 'staff_read', 'live', '{}') -> 'late'));
select test.eq('claims agree', (:'o'::jsonb ->> 'claims_open')::int, jsonb_array_length(app.door(:'adm', 'aal2', 'staff_read', 'claims', '{}') -> 'open'));
select test.eq('refunds agree', (:'o'::jsonb ->> 'refunds_waiting')::int, jsonb_array_length(app.door(:'adm', 'aal2', 'staff_read', 'approvals', '{}') -> 'refunds'));
select test.eq('disputes agree', (:'o'::jsonb ->> 'disputes_open')::int, jsonb_array_length(app.door(:'adm', 'aal2', 'staff_read', 'money', '{}') -> 'disputes'));
select test.ok('an answered dispute is not open', app.dispute_is_open('needs_response') and not app.dispute_is_open('won') and not app.dispute_is_open('LOST'));
-- a deposit waits for an open claim
insert into app.payment (reference, party_id, kind, status, amount_cents, intent_id) select 'AJ-DSK-1', renter_id, 'hold', 'authorized', 5000, 'int_desk_hold' from app.rent_request limit 1 returning id as h \gset
insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, deposit_cents, deposit_payment_id) select 'AJ-DSK-1', listing_id, renter_id, lister_id, current_date - 400, current_date - 399, 'returned', 1000, 2000, 5000, :'h' from app.rent_request limit 1 returning id as rq \gset
insert into app.claim (request_id, kind, amount_cents, description) values (:'rq', 'damage', 1000, 'A torn cover, it was whole at pickup.') returning id as c \gset
select test.throws('a deposit is not let go while a claim is open', format($$select app.door('%s', 'aal2', 'staff_do', 'deposit_release', '{"id": "%s"}')$$, :'fin', :'rq'), 'claim on this rental is still open');
update app.claim set status = 'declined' where id = :'c';
select test.eq('and it is once the claim is answered', app.door(:'fin', 'aal2', 'staff_do', 'deposit_release', jsonb_build_object('id', :'rq')) ->> 'intent_id', 'int_desk_hold');
-- Setup
select test.eq('finished and dropped steps are closed', (select count(*) from app.owner_step where code in ('github_repo', 'deploy_key', 'server_env', 'dns', 'hub_keys', 'email_ses', 'email_resend', 'stripe') and done_at is null), 0::bigint);
select app.api('owner_steps_seen', '{"state": {"airwallex": true, "turnstile": false}}');
select test.ok('a key on the server ticks its step', (select done_at is not null from app.owner_step where code = 'airwallex') and (select done_at is null from app.owner_step where code = 'turnstile'));
select app.api('owner_steps_seen', '{"state": {"airwallex": false}}');
select test.ok('and the step opens again when the key is gone', (select done_at is null from app.owner_step where code = 'airwallex'));
-- live chat: Support and Admin only
select test.ok('Support and Admin read live chat, Finance does not', app.chat_staff_ok(:'adm') and not app.chat_staff_ok(:'fin'));
