select test.suite('alarms are steady: a burst brings no old build back');
select test.mk_staff('Steady Admin', 'admin') as steady_admin \gset
-- right after a deploy: one visitor's burst of broken requests never brings the previous build back, a fault that goes on does
delete from app.site_error;
update app.heal_server_state set deployed_at = now() - interval '12 minutes', web_tag = 'new', previous_tag = 'old';
insert into app.site_error (kind, path, message, signature, at) select 'server', '/', 'Broken request', 'sig-request', date_trunc('minute', now()) - make_interval(mins => 2 + (n % 2) * 2) from generate_series(1, 27) n;
select test.eq('a burst in two minutes after a deploy is no bad build', (select count(*)::int from app.heal_signals() where key = 'deploy_errors'), 0);
insert into app.site_error (kind, path, message, signature, at) select 'server', '/', 'Broken page', 'sig-page', date_trunc('minute', now()) - make_interval(mins => n) from generate_series(5, 7) n;
select test.eq('errors minute after minute are', (select count(*)::int from app.heal_signals() where key = 'deploy_errors'), 1);
delete from app.site_error;
update app.heal_server_state set deployed_at = null, web_tag = null, previous_tag = null;
delete from app.notification_outbox; delete from app.health_problem;
insert into app.notification_outbox (to_address, subject, html, body_text, template, category, status, attempts, created_at, send_after, last_error)
  values ('steady@example.test', 's', 'h', 'b', 't', 'transactional', 'queued', 3, now() - interval '3 hours', now() + interval '5 minutes', 'timeout');
select app.api('tick_health', '{}') as h \gset
select test.ok('mail that is tried again and again is told', exists (select 1 from app.health_problem where code = 'email_waiting'));
select test.ok('in the portal and on the phone, not by email', not (:'h'::jsonb -> 'notices') @> '[{"code": "staff_site_health", "data": {"problem": "1 emails have waited more than 120 minutes to be sent"}}]' and exists (select 1 from app.alert where code = 'site_health' and body like '1 emails have waited%'));
delete from app.notification_outbox;
select test.ok('and its end is no email either', not (app.api('tick_health', '{}') -> 'notices')::text like '%emails have waited%');
delete from app.alert where code = 'site_health' and body like '1 emails have waited%';
