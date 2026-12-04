-- kit self-heal (self-heal.sql.tmpl): signals, a fix and its check, escalation once, money never, the breaker, the agent.
select test.suite('kit self heal');
select test.mk_staff('HealAdmin', 'admin', true) as heal_admin \gset
select test.mk_staff('HealSales', 'sales') as heal_sales \gset
set role service_role;
-- a job failed: the tick reports it, the engine runs it again through the tick
select test.eq('the tick report hands back no reruns yet', app.heal_tick_report('[{"name": "job_digest", "ok": false, "error": "boom"}, {"name": "job_seo", "ok": true}]'), '[]'::jsonb);
select test.eq('the engine opens one incident and runs the fix', (app.job_heal() ->> 'ran')::int, 1);
reset role;
select test.eq('the job is queued to run again', (select count(*)::int from app.heal_rerun where job = 'job_digest'), 1);
set role service_role;
select test.eq('the tick claims the rerun once', app.heal_tick_report('[{"name": "job_digest", "ok": true}]'), '["job_digest"]'::jsonb);
select test.eq('and not twice', app.heal_tick_report('[]'), '[]'::jsonb);
select app.job_heal(now() + interval '5 minutes');
reset role;
select test.eq('the check after the fix: healed by the playbook', (select status || ' ' || healed_by from app.heal_incident where key = 'job_digest'), 'healed playbook');
select test.eq('the playbook counts a success', (select successes from app.heal_playbook where key = 'tick.rerun'), 1);
-- money: escalated at once, never tried
set role service_role;
select app.heal_tick_report('[{"name": "job_payouts", "ok": false, "error": "timeout"}]');
select app.job_heal();
reset role;
select test.eq('money is escalated, not fixed', (select status || ' ' || money::text || ' ' || attempts from app.heal_incident where key = 'job_payouts'), 'escalated true 0');
select test.eq('one top To do', (select count(*)::int from app.todo where source like 'heal:%' and priority = 1), 1);
select test.eq('one urgent alert to each Admin', (select count(*)::int from app.alert where code = 'self_heal_escalated'), (select count(*)::int from app.staff s where s.active and (s.owner or s.role = 'admin')));
select test.eq('and none to other staff', (select count(*)::int from app.alert where code = 'self_heal_escalated' and staff_id = :'heal_sales'), 0);
select count(*) as heal_alerts from app.alert where code = 'self_heal_escalated' \gset
set role service_role;
select app.job_heal(now() + interval '1 minute');
reset role;
select test.eq('escalated once, never again', (select count(*)::int from app.alert where code = 'self_heal_escalated'), :heal_alerts);
-- it clears by itself: the To do closes
set role service_role;
select app.heal_tick_report('[{"name": "job_payouts", "ok": true}]');
select app.job_heal(now() + interval '2 minutes');
reset role;
select test.eq('cleared by itself closes its To do', (select count(*)::int from app.todo where source like 'heal:%' and done_at is null), 0);
-- a server action is queued for the agent, claimed and answered
update app.heal_server_state set reported_at = now(), problems = '[{"key": "disk_full", "title": "Disk 92% full"}]';
set role service_role;
select app.job_heal();
reset role;
select test.eq('free_disk is queued for the agent', (select count(*)::int from app.heal_request where action = 'free_disk' and status = 'pending'), 1);
select test.eq('the agent claims it', jsonb_array_length(app.heal_agent_tick('{"web_tag": "abc", "disk_pct": "92", "problems": [{"key": "disk_full"}]}') -> 'actions'), 1);
select id as req_id from app.heal_request where action = 'free_disk' \gset
select test.eq('and answers', app.heal_agent_done(jsonb_build_object('id', :'req_id', 'ok', true, 'result', 'freed 4 GB')) ->> 'ok', 'true');
-- Admin side
select id as pb_disk from app.heal_playbook where key = 'server.disk' \gset
select id as pb_rerun from app.heal_playbook where key = 'tick.rerun' \gset
set role service_role;
select test.throws('staff cannot read self-healing', format($$select app.heal_status(%L)$$, :'heal_sales'), 'Only an Admin');
select test.ok('an Admin reads it', jsonb_array_length(app.heal_status(:'heal_admin') -> 'playbooks') > 10);
select test.eq('an Admin switches a fix off', app.heal_playbook_toggle(:'heal_admin', jsonb_build_object('id', :'pb_disk', 'enabled', false)) ->> 'enabled', 'false');
reset role;
-- the breaker: four failures in a row switch a fix off
update app.heal_playbook set consecutive_failures = 4 where key = 'tick.rerun';
set role service_role;
select test.eq('the breaker switches it off', app.heal_breaker(:'pb_rerun'), true);
reset role;
select test.eq('with one alert to each Admin', (select count(*)::int from app.alert where code = 'self_heal_breaker'), :heal_alerts);
set role anon;
select test.throws('a browser role cannot run the engine', $$select app.job_heal()$$, 'permission denied');
reset role;
