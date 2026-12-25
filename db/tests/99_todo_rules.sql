-- To do rules (REQ-112): the kinds of this business. The rules themselves are tested in the kit (sql/tests/49_todo_rules.sql).
select test.suite('to do rules');
begin;
select test.eq('every rule names a role that somebody can have, and every Admin kind says why',
  (select count(*) from app.todo_rule r where (r.role = 'admin' and r.admin_only is null) or r.role not in ('admin', 'support', 'finance', 'trust_safety', 'marketing')), 0::bigint);
insert into app.todo (title, source) values ('tr waits', 'reply_unanswered:chat:tr');
select test.eq('a message nobody answered goes to the role that answers', (select role from app.todo where title = 'tr waits'), 'support');
insert into app.lead (id, email) select gen_random_uuid(), 'tr.one@example.test' from generate_series(1, 2);
insert into app.todo (title, role, url, kind, subject) select 'tr contact ' || row_number() over (order by id), 'sales', '/staff/leads/' || id, 'lead', 'lead:' || id from app.lead where email = 'tr.one@example.test' order by id;
select test.eq('one person has one To do, and it names the second one', (select string_agg(title || ' ' || detail, '|') from app.todo where title like 'tr contact%' and done_at is null), 'tr contact 1 Also: tr contact 2');
select test.eq('the answer to a refund request goes back to who asked', (select count(*) from pg_trigger where tgname = 'refund_ask_told' and tgrelid = 'app.refund_ask'::regclass), 1::bigint);
commit;
