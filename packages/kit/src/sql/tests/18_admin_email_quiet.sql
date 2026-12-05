-- kit admin-email-quiet (admin-email-quiet.sql.tmpl): the gate, the cap of 3 an hour, locked kinds, the daily email.
select test.suite('kit admin email quiet');
select test.mk_staff('QuietAdmin', 'admin', true) as q_admin \gset
select test.mk_staff('QuietSales', 'sales') as q_sales \gset
insert into app.admin_email_rule (template, mode) values ('dispute_opened', 'now');
insert into app.notification_outbox (to_address, subject, html, body_text, category, template) values
  ('quietadmin@example.test', 'New review', 'x', 'x', 'staff', 'review_new'),
  ('quietsales@example.test', 'New review', 'x', 'x', 'staff', 'review_new'),
  ('quietadmin@example.test', 'Your sign-in code', 'x', 'x', 'staff', 'signin_code'),
  ('quietadmin@example.test', 'Receipt', 'x', 'x', 'payment', 'review_new');
select test.eq('an Admin''s ordinary email waits for the daily one', (select status || ' ' || last_error from app.notification_outbox where to_address = 'quietadmin@example.test' and template = 'review_new' and category = 'staff'), 'suppressed admin digest');
select test.eq('other staff are untouched', (select status from app.notification_outbox where to_address = 'quietsales@example.test' and template = 'review_new'), 'queued');
select test.eq('a sign-in code always goes', (select status from app.notification_outbox where template = 'signin_code' and to_address = 'quietadmin@example.test'), 'queued');
select test.eq('a non-staff category is untouched', (select status from app.notification_outbox where category = 'payment' and to_address = 'quietadmin@example.test'), 'queued');
insert into app.notification_outbox (to_address, subject, html, body_text, category, template)
select 'quietadmin@example.test', 'Dispute ' || g, 'x', 'x', 'staff', 'dispute_opened' from generate_series(1, 5) g;
select test.eq('urgent ones go at once, 3 an hour', (select count(*)::int from app.notification_outbox where template = 'dispute_opened' and status = 'queued'), 3);
select test.eq('past the cap they wait in the daily email', (select count(*)::int from app.admin_digest_line where template = 'dispute_opened'), 2);
insert into app.notification_outbox (to_address, subject, html, body_text, category, template) values ('quietadmin@example.test', 'New review', 'x', 'x', 'staff', 'review_new');
select test.eq('the same line again counts up', (select times from app.admin_digest_line where subject = 'New review'), 2);
select array_agg(id)::text as line_ids from app.admin_digest_line \gset
set role service_role;
select test.eq('nothing is due before 07:00', (select count(*)::int from app.admin_digest_due((current_date + time '05:00') at time zone 'America/Toronto')), 0);
select test.eq('the daily email has every line', (select jsonb_array_length(lines) from app.admin_digest_due((current_date + 1 + time '07:05') at time zone 'America/Toronto')), 3);
select test.eq('marked sent', app.admin_digest_sent(:'q_admin', (:'line_ids')::bigint[]), 3);
select test.eq('one email a day: nothing more is due', (select count(*)::int from app.admin_digest_due((current_date + 1 + time '09:00') at time zone 'America/Toronto')), 0);
select test.eq('an Admin turns a kind off for themself', app.admin_email_rule_set(:'q_admin', '{"template": "review_new", "mode": "off"}') ->> 'mode', 'off');
select test.throws('a locked kind cannot change', format($$select app.admin_email_rule_set(%L, '{"template": "signin_code", "mode": "off"}')$$, :'q_admin'), 'always goes');
select test.throws('staff cannot set Admin rules', format($$select app.admin_email_rule_set(%L, '{"template": "review_new", "mode": "off"}')$$, :'q_sales'), 'Only an Admin');
select test.ok('the rules list shows the kinds seen', jsonb_array_length(app.admin_email_rules_read(:'q_admin')) >= 3);
reset role;
insert into app.notification_outbox (to_address, subject, html, body_text, category, template) values ('quietadmin@example.test', 'Another review', 'x', 'x', 'staff', 'review_new');
select test.eq('off: nothing sent, no line', (select count(*)::int from app.admin_digest_line where subject = 'Another review'), 0);
select test.eq('the digest itself passes', (select count(*)::int from app.notification_outbox where template = 'admin_digest'), 0);
insert into app.notification_outbox (to_address, subject, html, body_text, category, template) values ('quietadmin@example.test', 'Your daily email', 'x', 'x', 'staff', 'admin_digest');
select test.eq('the digest is queued', (select status from app.notification_outbox where template = 'admin_digest'), 'queued');
