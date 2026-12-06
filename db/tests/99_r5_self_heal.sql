-- 0088: site errors, self-healing and the Admin's quiet inbox, through the site's entries (app.api for the tick, app.door
-- for the Admin). The kit's own tests (node_modules/@almash/kit/src/sql/tests/16 to 18) cover each rule; this checks the wiring here.
select test.suite('r5 self heal');
insert into app.staff (id, email, name, role, owner, active) values
  ('00000000-0000-4000-8000-0000000005a1', 'heal-admin@example.test', 'Hana Admin', 'admin', false, true),
  ('00000000-0000-4000-8000-0000000005a2', 'heal-staff@example.test', 'Sol Staff', 'support', false, true);
select test.ok('card jobs are money', app.heal_is_money('tick', 'extensions', null) and app.heal_is_money('tick', 'plans', null) and not app.heal_is_money('tick', 'search_console', null));
set role service_role;
select test.eq('a crash is logged through the gateway', app.api('site_error_log', '{"kind": "crash", "path": "/x?y=1", "message": "Minified React error #418"}') #>> '{}', 'ok');
select test.eq('the tick report hands back reruns', app.api('heal_tick_report', '{"jobs": [{"name": "search_console", "ok": false, "error": "timeout"}]}'), '[]'::jsonb);
select test.ok('the engine runs', app.api('job_heal', '{}') ? 'ran');
select test.eq('the job is queued to run again', app.api('heal_tick_report', '{"jobs": []}'), '["search_console"]'::jsonb);
select test.ok('an Admin reads self-healing through the door', jsonb_array_length(app.door('00000000-0000-4000-8000-0000000005a1', 'aal2', 'admin_read', 'self_healing', '{}') -> 'playbooks') > 10);
select test.throws('staff cannot', $$select app.door('00000000-0000-4000-8000-0000000005a2', 'aal2', 'admin_read', 'self_healing', '{}')$$, 'administrators');
select test.eq('the sweep runs', app.api('crash_todos_sweep', '{}'), '0'::jsonb);
select test.ok('an Admin reads the email rules', jsonb_typeof(app.door('00000000-0000-4000-8000-0000000005a1', 'aal2', 'admin_read', 'email_rules', '{}')) = 'array');
select test.eq('an Admin sets one for themself', app.door('00000000-0000-4000-8000-0000000005a1', 'aal2', 'admin_do', 'email_rule_set', '{"template": "staff_lead_new", "mode": "off"}') ->> 'mode', 'off');
select test.eq('nothing waits for the daily email yet', jsonb_array_length(app.api('admin_digest_due', '{}')), 0);
select test.throws('the server role has no direct grant', $$select app.job_heal()$$, 'permission denied');
reset role;
delete from app.admin_email_pref where staff_id = '00000000-0000-4000-8000-0000000005a1';
-- the outbox keeps the code: an Admin's ordinary staff email waits; an urgent one and other staff go
set role service_role;
select app.api('notify', '{"rows": [{"to": "heal-admin@example.test", "subject": "Listing to review: Tent", "html": "x", "text": "x", "category": "staff", "code": "staff_listing_ready_for_review"},
  {"to": "heal-admin@example.test", "subject": "A card was declined: R-1", "html": "x", "text": "x", "category": "staff", "code": "staff_payment_failed"},
  {"to": "heal-staff@example.test", "subject": "Listing to review: Tent", "html": "x", "text": "x", "category": "staff", "code": "staff_listing_ready_for_review"}]}');
reset role;
select test.eq('an Admin''s ordinary staff email waits for the daily email', (select status || ' ' || last_error from app.notification_outbox where to_address = 'heal-admin@example.test' and template = 'staff_listing_ready_for_review'), 'suppressed admin digest');
select test.eq('as one line', (select count(*)::int from app.admin_digest_line where subject = 'Listing to review: Tent'), 1);
select test.eq('a declined card goes at once', (select status from app.notification_outbox where to_address = 'heal-admin@example.test' and template = 'staff_payment_failed'), 'queued');
select test.eq('other staff are untouched', (select status from app.notification_outbox where to_address = 'heal-staff@example.test'), 'queued');
delete from app.site_error;
update app.admin_digest_line set created_at = now() - interval '2 days' where subject = 'Listing to review: Tent';
select jsonb_agg(id)::text as aj_ids from app.admin_digest_line where subject = 'Listing to review: Tent' \gset
reset role;
select test.eq('the daily email is due', (select count(*)::int from app.admin_digest_due(((now() at time zone 'America/Toronto')::date + time '12:00') at time zone 'America/Toronto')), 1);
set role service_role;
select test.eq('marked sent', app.api('admin_digest_sent', jsonb_build_object('staff_id', '00000000-0000-4000-8000-0000000005a1', 'ids', (:'aj_ids')::jsonb)), '1'::jsonb);
select app.api('notify', '{"rows": [{"to": "heal-admin@example.test", "subject": "Your Ajar daily summary", "html": "x", "text": "x", "category": "staff", "code": "admin_digest"}]}');
reset role;
select test.eq('and the daily email itself is not held back', (select status from app.notification_outbox where template = 'admin_digest' and to_address = 'heal-admin@example.test'), 'queued');
