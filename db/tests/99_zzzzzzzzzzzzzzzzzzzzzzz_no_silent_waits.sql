-- 0228: a waiting chat stays open and is told again, a late email stops, a person-only customer, night alerts, an ID that waits,
-- the pickup check from the last return, the phone's owner, what a job did.
select test.suite('nobody waits without an answer');
select test.mk_staff('Wait Support', 'support') as sup \gset
select test.mk_staff('Wait Safety', 'trust_safety') as ts \gset
select test.mk_staff('Wait Finance', 'finance') as fin \gset
-- ---- chats
insert into app.chat_conversation (id, token, status, email, name, last_message_at, created_at) values
  ('00000000-0000-4000-8000-00000000d001', 'wait-1', 'waiting', 'waits@example.test', 'Wanda Waits', now() - interval '3 days', now() - interval '3 days'),
  ('00000000-0000-4000-8000-00000000d002', 'wait-2', 'waiting', null, null, now() - interval '3 days', now() - interval '3 days'),
  ('00000000-0000-4000-8000-00000000d003', 'wait-3', 'waiting', null, null, now() - interval '8 days', now() - interval '8 days'),
  ('00000000-0000-4000-8000-00000000d004', 'wait-4', 'ai', null, null, now() - interval '1 hour', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-00000000d005', 'wait-5', 'waiting', 'said@example.test', null, now() - interval '1 hour', now() - interval '2 hours');
insert into app.chat_message (conversation_id, sender, body, at) values
  ('00000000-0000-4000-8000-00000000d001', 'visitor', 'Can I pick up on Sunday?', now() - interval '3 days'),
  ('00000000-0000-4000-8000-00000000d005', 'visitor', 'Is it free?', now() - interval '2 hours');
insert into app.chat_message (conversation_id, sender, staff_id, body, at) values ('00000000-0000-4000-8000-00000000d005', 'staff', :'sup', 'Yes.', now() - interval '1 hour');
select app.job_chat_auto_close();
select test.eq('a chat that waits for a person stays open', (select string_agg(right(id::text, 1) || ':' || status, ' ' order by id) from app.chat_conversation where id::text like '00000000-0000-4000-8000-00000000d00%'), '1:waiting 2:waiting 3:closed 4:closed 5:closed');
select (((now() at time zone 'America/Toronto')::date + time '12:00') at time zone 'America/Toronto') as noon, (((now() at time zone 'America/Toronto')::date + time '03:00') at time zone 'America/Toronto') as night \gset
select test.eq('nothing at night', jsonb_array_length(app.api('chat_hold_due', jsonb_build_object('now', :'night')) -> 'notices'), 0);
select app.api('chat_hold_due', jsonb_build_object('now', :'noon')) as held \gset
select test.ok('one email says we have the question', (select count(*) from jsonb_array_elements(:'held'::jsonb -> 'notices') x where x -> 'to' ->> 0 = 'waits@example.test' and x ->> 'code' = 'customer_chat_waiting') = 1);
select test.eq('and Support is alerted again, not Finance', (select count(*) filter (where staff_id = :'sup') || ':' || count(*) filter (where staff_id = :'fin') from app.alert where title = 'A visitor still waits for an answer' and url like '%d001'), '1:0');
select test.ok('once for one wait', not exists (select 1 from jsonb_array_elements(app.api('chat_hold_due', jsonb_build_object('now', :'noon')) -> 'notices') x where x -> 'to' ->> 0 = 'waits@example.test'));
select app.reply_watch();
select test.eq('the late message has a To do', (select count(*)::integer from app.todo where source = 'reply_unanswered:chat:00000000-0000-4000-8000-00000000d001' and done_at is null), 1);
select app.reply_out(jsonb_build_object('channel', 'chat', 'ref', '00000000-0000-4000-8000-00000000d001', 'by', 'person', 'at', now() - interval '4 days'));
select test.eq('an older reply does not close it', (select count(*)::integer from app.todo where source = 'reply_unanswered:chat:00000000-0000-4000-8000-00000000d001' and done_at is null), 1);
insert into app.chat_message (conversation_id, sender, staff_id, body) values ('00000000-0000-4000-8000-00000000d001', 'staff', :'sup', 'Yes, from ten.');
select test.eq('the reply closes its To do', (select count(*)::integer from app.todo where source = 'reply_unanswered:chat:00000000-0000-4000-8000-00000000d001' and done_at is null), 0);
-- ---- email
insert into app.notification_outbox (to_address, subject, html, body_text, category, template, created_at) values
  ('late1@example.test', 's', 'h', 't', 'transactional', 'rental_pickup_soon', now() - interval '13 hours'), ('late2@example.test', 's', 'h', 't', 'transactional', 'rental_pickup_soon', now() - interval '1 hour'),
  ('late3@example.test', 's', 'h', 't', 'transactional', 'renter_payment_receipt', now() - interval '13 hours');
select app.api('mail_late', '{}');
select test.eq('an email about a moment that passed stops, the others wait', (select string_agg(status, ',' order by to_address) from app.notification_outbox where to_address like 'late_@example.test'), 'failed,queued,queued');
update app.notification_outbox set attempts = 1, created_at = now(), last_error = 'MessageRejected: Email address is not verified' where to_address = 'late3@example.test';
select app.api('tick_health', '{}');
select test.ok('a refusal of the provider is told with its words', (select detail from app.health_problem where code = 'email_refused') like '%not verified%');
update app.notification_outbox set created_at = now() - interval '3 hours', attempts = 0, send_after = now() + interval '5 minutes', last_error = 'held: no_provider' where to_address = 'late3@example.test';
select app.api('tick_health', '{}');
select test.ok('mail that nobody can send is told, although it is put back every few minutes', exists (select 1 from app.health_problem where code = 'email_waiting'));
delete from app.notification_outbox where to_address like 'late_@example.test'; delete from app.health_problem where code in ('email_refused', 'email_waiting');
-- ---- only a person writes to them
select test.mk_account('persononly') as po \gset
select email as pomail from app.account where id = :'po' \gset
select test.throws('a reason is needed', format($$select app.door('%s', 'aal2', 'staff_do', 'account_person_only', '{"id": "%s", "on": true}')$$, :'sup', :'po'), 'Say why');
select test.throws('Finance does not set it', format($$select app.door('%s', 'aal2', 'staff_do', 'account_person_only', '{"id": "%s", "on": true, "reason": "asked us"}')$$, :'fin', :'po'), 'Your role');
select app.door(:'sup', 'aal2', 'staff_do', 'account_person_only', jsonb_build_object('id', :'po', 'on', true, 'reason', 'Asked for one person'));
select app.api('notify', jsonb_build_object('rows', jsonb_build_array(jsonb_build_object('to', :'pomail', 'subject', 'Remember', 'html', 'h', 'text', 't', 'code', 'rental_pickup_soon', 'sms', 'soon'),
  jsonb_build_object('to', :'pomail', 'subject', 'Receipt', 'html', 'h', 'text', 't', 'code', 'renter_payment_receipt'))));
select test.eq('no reminder, the receipt still goes', (select string_agg(subject, ',') from app.notification_outbox where to_address = :'pomail'), 'Receipt');
select test.eq('both stand on their page', (select count(*)::integer from app.account_update where account_id = :'po'), 2);
select test.ok('a yes to their request still reaches them', (app.notify_plan(:'po', 'rent_request_accepted') ->> 'email')::boolean);
select test.eq('and no marketing', app.email_may_send(:'pomail', 'marketing'), false);
select app.door(:'sup', 'aal2', 'staff_do', 'account_person_only', jsonb_build_object('id', :'po', 'on', false));
-- staff see that no email reaches a person
select test.eq('an address that works says nothing', app.door(:'sup', 'aal2', 'staff_read', 'account', jsonb_build_object('id', :'po')) ->> 'email_stopped', null);
insert into app.email_suppression (address, reason) select lower(email), 'bounce' from app.account where id = :'po';
select test.eq('an address that bounced is named on the account', app.door(:'sup', 'aal2', 'staff_read', 'account', jsonb_build_object('id', :'po')) ->> 'email_stopped', 'bounce');
delete from app.email_suppression where address = (select lower(email) from app.account where id = :'po');
select test.eq('it can be undone', (app.notify_plan(:'po', 'rental_pickup_soon') ->> 'email')::boolean, true);
-- ---- the agents' words
select test.ok('no promise of money or free days, no "nobody is here", no "wait to sign"', (select bool_and(x ~* s.banned) from app.agent_setting s, unnest(array['We will give you two free days.', 'We can refund you today.', 'I''ll add a credit.', 'We have paused your charge.', 'Nobody is here right now.', 'Please wait to sign.', 'Do not pay yet.', 'Hold off on signing for now.']) x));
select test.ok('the facts can still be said', (select bool_and(x !~* s.banned) from app.agent_setting s, unnest(array['A full refund until 48 hours before pickup: the rule is on the rental page.', 'You can pay on your rental page.', 'You do not pay for a request.', 'Sign the terms, then pay.', 'Do not sign until you have read the terms.', 'You do not need to wait to pay.', 'If you cancel more than 48 hours before, you will get a full refund.', 'We added the fee details to your rental page.', 'We give you the deposit rules below.']) x));
-- ---- night alerts
insert into app.push_device (account_id, token, platform) values (:'po', 'tok-wait-226-aaaaaaaaaaaaaaaaaaaa', 'ios');
update app.setting set value = to_jsonb(extract(hour from now() at time zone 'America/Toronto')::integer) where key = 'push_night_from';
update app.setting set value = to_jsonb(((extract(hour from now() at time zone 'America/Toronto')::integer) + 2) % 24) where key = 'push_night_until';
select app.push_notify(:'po', null, 'bookings', 'Quiet', '', '/', null, false), app.push_notify(:'po', null, 'bookings', 'Urgent', '', '/', null, true), app.push_notify(:'po', null, 'messages', 'Talk', '', '/', null, false);
select test.eq('at night only what is not urgent waits', (select string_agg(payload ->> 'title', ',') from app.push_outbox o join app.push_device d on d.id = o.device_id where d.account_id = :'po' and o.send_after > now()), 'Quiet');
insert into app.notify_setting (account_id, quiet_on) values (:'po', false);
select test.eq('a member who chose no quiet hours gets it at once', app.push_night_until(:'po'), null);
update app.setting set value = '0' where key in ('push_night_from', 'push_night_until');
-- ---- an ID waits
select app.api('id_add', jsonb_build_object('account_id', :'po', 'side', 'front', 'key', 'id/' || replace(:'po', '-', '') || '/front.jpg', 'content_type', 'image/jpeg'));
update app.setting set value = 'false' where key = 'id_selfie_required';
select app.api('id_submit', jsonb_build_object('account_id', :'po', 'doc_kind', 'passport'));
select test.eq('Trust and Safety hear it at once, Support does not', (select count(*) filter (where staff_id = :'ts') || ':' || count(*) filter (where staff_id = :'sup') from app.alert where code = 'id_waiting'), '1:0');
update app.id_check set submitted_at = now() - interval '2 hours' where account_id = :'po';
select app.api('id_chase', '{}'); select app.api('id_chase', '{}');
select test.eq('and once more after an hour', (select count(*)::integer from app.alert where code = 'id_waiting' and staff_id = :'ts' and title like '%still%'), 1);
-- ---- the pickup check from the last return
select id as hl from app.account where email = 'hoverlister@example.test' \gset
select id as hr from app.account where email = 'hoverrenter@example.test' \gset
select listing_id as tent from app.rent_request where number = 'AJ-HO-1' \gset
insert into app.rent_request (number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, deposit_cents, lister_earnings_cents)
  values ('AJ-HO-226', :'tent', :'hr', :'hl', current_date + 40, current_date + 41, 'confirmed', 4000, 8000, 0, 7200) returning id as rq2 \gset
select app.api('handover_get', jsonb_build_object('account_id', :'hl', 'id', :'rq2', 'stage', 'pickup')) -> 'last' as last \gset
select test.eq('the lister sees the photo of the last return', :'last'::jsonb #>> '{photos,0,key}', 'handover/t2.jpg');
select test.eq('and its answers, never the note about the other renter', :'last'::jsonb #>> '{results,0,ok}' || ':' || (:'last'::jsonb #>> '{results,0,note}'), 'false:');
select test.ok('the renter does not', app.api('handover_get', jsonb_build_object('account_id', :'hr', 'id', :'rq2', 'stage', 'pickup')) -> 'last' in ('null'));
select app.api('handover_photo_add', jsonb_build_object('account_id', :'hl', 'id', :'rq2', 'stage', 'pickup', 'item', 0, 'key', 'handover/last-t2.jpg', 'content_type', 'image/jpeg', 'bytes', 1000, 'taken_at', '2026-12-01T10:00:00Z'));
select test.eq('the copy keeps the day it was taken', (select created_at from app.handover_photo where storage_key = 'handover/last-t2.jpg'), '2026-12-01T10:00:00Z'::timestamptz);
-- ---- whose phone it is
select test.mk_account('phoneold') as p1 \gset
select test.mk_account('phonenow') as p2 \gset
update app.account set phone = '+15550102280', phone_verified_at = now() where id = :'p2'; update app.account set phone = '+15550102280', updated_at = now() + interval '1 minute' where id = :'p1';
select test.eq('a number belongs to who confirmed it', app.api_int_customer('{"phone": "+15550102280"}') ->> 'id', :'p2');
-- ---- what a job did
select app.api('job_report', '{"jobs": [{"name": "wait_job", "ok": true, "did": 4}]}'); select app.api('job_report', '{"jobs": [{"name": "wait_job", "ok": true, "did": 0}]}');
select test.ok('it ran and did nothing, and the day it did something stays', (select did = 0 and last_did_at is not null and last_ok_at is not null from app.job_run where name = 'wait_job'));
select test.eq('words made from the title are not stored', (select count(*)::integer from app.listing_photo where alt ~ ', photo \d+$'), 0);
select test.ok('every social caption opens with words people search for', (select bool_and(app.social_compose(i, 'facebook', date '2027-01-01') ->> 'caption' ~* '^(rent |rentals in |make money renting|how to rent|rental pickup)') from generate_series(0, 23) i));
select test.ok('a city in a caption is one with things to rent, or near Toronto', (select bool_and(coalesce((select g.gta or exists (select 1 from app.listing l where l.place_id = g.id and l.status = 'published') or exists (select 1 from app.source_business b where b.place_id = g.id and b.stock_n > 0) from app.place g where '/in/' || g.id = x ->> 'path'), true))
  from (select app.social_compose(i, 'facebook', date '2027-01-01') as x from generate_series(1, 45, 4) i) z));
