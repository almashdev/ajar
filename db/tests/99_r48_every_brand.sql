-- R48 every-business list: notification preferences, comms fallbacks, the terms notice, data checks, the birthday
-- credit, the social plan, lead origin and merge.
select test.suite('r48_every_brand');
update app.setting set value = 'false' where key in ('require_lister_approval', 'id_check_on');
select app.api('account_register', '{"email": "ebmember@example.test", "name": "Mona Member", "password_hash": "x"}') ->> 'id' as m \gset
select app.api('account_register', '{"email": "ebother@example.test", "name": "Solo", "password_hash": "x"}') ->> 'id' as o \gset
update app.account set email_verified_at = now(), phone = '+15550100123' where id = :'m';
create function pg_temp.send(p_to text, p_code text, p_sms text default null) returns jsonb language sql as $$
  select app.api('notify', jsonb_build_object('rows', jsonb_build_array(jsonb_build_object('to', p_to, 'code', p_code, 'subject', 'Subject for ' || p_code, 'html', '<p>x</p>', 'text', 'x', 'link', '/account', 'sms', p_sms)))) $$;

-- types and locks
select test.ok('security, legal, money and booking notices are locked on', (select count(*) from app.notify_type where locked and code in ('security', 'legal', 'money', 'booking')) = 4);
select test.ok('a code no rule knows is locked on, never dropped', (app.notify_plan(:'m', 'something_new_entirely') ->> 'locked')::boolean);
select test.ok('receipts, charges and codes map to locked types', app.notify_type_of('renter_payment_receipt') = 'money' and app.notify_type_of('renter_charge_approved') = 'money' and app.notify_type_of('account_sign_in_link') = 'security' and app.notify_type_of('renter_agreement_signed') = 'legal' and app.notify_type_of('rent_request_confirmed') = 'booking');
select test.eq('with no preferences everything goes at once', (pg_temp.send('ebmember@example.test', 'rental_pickup_soon', 'Pickup tomorrow') ->> 'queued') || '/' || (pg_temp.send('ebmember@example.test', 'renter_request_message') ->> 'updates'), '1/1');
select test.ok('a member sees every type; lister types only for listers', jsonb_array_length(app.api('notify_prefs', jsonb_build_object('account_id', :'m')) -> 'types') = 9);
-- email off for reminders, text off; locked types cannot be switched off
select app.api('notify_prefs_save', jsonb_build_object('account_id', :'m', 'frequency', 'instant', 'types', '{"reminders": {"email": false, "push": true, "text": false}, "requests": {"email": true, "push": false, "text": true}, "messages": {"email": true, "push": true, "text": true}, "reviews": {"email": true, "push": true, "text": true}, "news": {"email": true, "push": true, "text": true}, "money": {"email": false, "push": false, "text": false}}'::jsonb));
select pg_temp.send('ebmember@example.test', 'rental_pickup_soon', 'Pickup tomorrow') as r1 \gset
select test.ok('a reminder with email and text off: no email, no text, the update stays', (:'r1'::jsonb ->> 'queued')::integer = 0 and (:'r1'::jsonb ->> 'texts')::integer = 0 and (:'r1'::jsonb ->> 'updates')::integer = 1);
select test.ok('a receipt still goes, whatever the form sent', (pg_temp.send('ebmember@example.test', 'renter_payment_receipt') ->> 'queued')::integer = 1 and not exists (select 1 from app.notify_pref where account_id = :'m' and type = 'money'));
select test.ok('an urgent locked text still goes', (pg_temp.send('ebmember@example.test', 'renter_payment_failed', 'Your payment failed') ->> 'texts')::integer = 1);
select test.ok('phone alerts follow the type: requests off, bookings locked on', not (app.notify_plan(:'m', 'push_requests') ->> 'push')::boolean and (app.notify_plan(:'m', 'push_bookings') ->> 'push')::boolean);
insert into app.push_device (account_id, platform, token, device) values (:'m', 'ios', 'tok-eb' || '-1-012' || '345678' || '9abcde' || 'f', 'Test phone');
select test.eq('so a request alert is not queued for the phone', app.push_notify(:'m', null, 'requests', 'New request', 'x', '/account', null, false), 0);
select test.eq('and a booking alert is', app.push_notify(:'m', null, 'bookings', 'Booked', 'x', '/account', null, false), 1);
-- quiet hours: the whole day quiet, so "now" is inside
select app.api('notify_prefs_save', jsonb_build_object('account_id', :'m', 'frequency', 'instant', 'quiet_on', true, 'quiet_from', to_char((now() at time zone 'America/Toronto') - interval '1 hour', 'HH24:MI'), 'quiet_until', to_char((now() at time zone 'America/Toronto') + interval '2 hours', 'HH24:MI'),
  'types', '{"reminders": {"email": true, "push": true, "text": true}, "requests": {"email": true, "push": true, "text": true}, "messages": {"email": true, "push": true, "text": true}, "reviews": {"email": true, "push": true, "text": true}, "news": {"email": true, "push": true, "text": true}}'::jsonb));
select pg_temp.send('ebmember@example.test', 'rental_return_due', 'Return due') as r2 \gset
select test.ok('in quiet hours an email waits until they end and a text is not sent late', (:'r2'::jsonb ->> 'queued')::integer = 1 and (:'r2'::jsonb ->> 'texts')::integer = 0
  and (select send_after > now() + interval '1 hour' from app.notification_outbox where to_address = 'ebmember@example.test' and subject = 'Subject for rental_return_due' order by created_at desc limit 1));
select test.ok('a locked notice ignores quiet hours', (select send_after <= now() from app.notification_outbox where to_address = 'ebmember@example.test' and subject = 'Subject for renter_payment_failed' order by created_at desc limit 1)
  and (pg_temp.send('ebmember@example.test', 'renter_deposit_declined', 'Deposit declined') ->> 'texts')::integer = 1);
select test.throws('quiet hours are times', format($$select app.api('notify_prefs_save', '{"account_id": "%s", "quiet_from": "late"}')$$, :'m'), 'times');
-- daily summary
select app.api('notify_prefs_save', jsonb_build_object('account_id', :'m', 'frequency', 'daily', 'types', '{"reminders": {"email": true, "push": true, "text": true}, "requests": {"email": true, "push": true, "text": true}, "messages": {"email": true, "push": true, "text": true}, "reviews": {"email": true, "push": true, "text": true}, "news": {"email": true, "push": true, "text": true}}'::jsonb));
select pg_temp.send('ebmember@example.test', 'rent_offer_ready') as r3 \gset
select pg_temp.send('ebmember@example.test', 'renter_review_request');
select test.ok('on daily, an unlocked notice waits for the summary', (:'r3'::jsonb ->> 'queued')::integer = 0 and (:'r3'::jsonb ->> 'digest')::integer = 1 and (select count(*) from app.notify_digest_item where account_id = :'m') = 2);
select test.eq('a receipt does not wait', (pg_temp.send('ebmember@example.test', 'renter_refund_issued') ->> 'queued')::integer, 1);
update app.setting set value = '0' where key = 'notify_digest_hour';
select app.api('notify_digest_due', '{}') as dg \gset
select test.ok('the summary is one email with both', :'dg'::jsonb -> 'notices' -> 0 ->> 'code' = 'account_digest' and (:'dg'::jsonb -> 'notices' -> 0 -> 'data' ->> 'count')::integer = 2 and not exists (select 1 from app.notify_digest_item where account_id = :'m'));
select test.eq('the summary itself is sent, not kept for the next one', (pg_temp.send('ebmember@example.test', 'account_digest') ->> 'queued')::integer, 1);
select pg_temp.send('ebmember@example.test', 'rent_offer_ready');
select test.eq('once a day', jsonb_array_length(app.api('notify_digest_due', '{}') -> 'notices'), 0);

-- comms fallbacks
insert into app.text_outbox (account_id, to_phone, code, body, status, attempts) values (:'m', '+15550100123', 'rental_pickup_soon', 'Pickup tomorrow', 'sending', 5) returning id as kept \gset
select app.api('text_result', jsonb_build_object('outcomes', jsonb_build_array(jsonb_build_object('id', :'kept', 'status', 'held', 'error', 'hub 409'))));
select test.ok('a text the line keeps back at night is dropped and nobody is told their number is wrong', (select status from app.text_outbox where id = :'kept') = 'dropped' and not exists (select 1 from app.account_update where account_id = :'m' and code = 'text_failed'));
insert into app.text_outbox (account_id, to_phone, code, body, status, attempts) values (:'m', '+15550100123', 'rental_pickup_soon', 'Pickup tomorrow', 'sending', 1) returning id as tx \gset
select app.api('text_result', jsonb_build_object('outcomes', jsonb_build_array(jsonb_build_object('id', :'tx', 'status', 'failed', 'error', 'invalid_number'))));
select test.ok('a text that failed tells the member on their account', exists (select 1 from app.account_update where account_id = :'m' and code = 'text_failed'));
insert into app.text_outbox (account_id, to_phone, code, body, created_at) values (:'m', '+15550100123', 'rental_pickup_soon', 'Old news', now() - interval '2 days') returning id as old \gset
select app.api('text_due', '{}');
select test.eq('a text older than a day is dropped, not sent late', (select status from app.text_outbox where id = :'old'), 'dropped');
update app.push_device set fails = 2 where token = 'tok-eb' || '-1-012' || '345678' || '9abcde' || 'f';
select app.api('push_result', jsonb_build_object('results', (select jsonb_agg(jsonb_build_object('id', id, 'outcome', 'refused', 'error', 'BadDeviceToken')) from app.push_outbox where device_id = (select id from app.push_device where token = 'tok-eb' || '-1-012' || '345678' || '9abcde' || 'f') and status = 'queued')));
select test.ok('a phone that refuses three times is removed and the member is told alerts stopped', not exists (select 1 from app.push_device where token = 'tok-eb' || '-1-012' || '345678' || '9abcde' || 'f') and exists (select 1 from app.account_update where account_id = :'m' and code = 'push_stopped'));

-- the terms notice
select test.mk_staff('EbAdm', 'admin') as adm \gset
select test.mk_staff('EbSup', 'support') as sup \gset
select test.throws('only an Admin publishes', format($$select app.door(%L, 'aal2', 'admin_do', 'terms_publish', '{"title": "We updated our terms", "summary": "Deposits on debit cards are now doubled.", "audience": "all"}')$$, :'sup'), '');
select (app.door(:'adm', 'aal2', 'admin_do', 'terms_publish', '{"title": "We updated our terms", "summary": "Deposits on debit cards are now held at double the amount.", "audience": "all", "url": "/terms"}') ->> 'id')::integer as tn \gset
select test.eq('a member sees it once', app.api('terms_pending', jsonb_build_object('account_id', :'m')) -> 'notice' ->> 'title', 'We updated our terms');
select app.api('terms_ack', jsonb_build_object('account_id', :'m', 'id', :tn));
select app.api('terms_ack', jsonb_build_object('account_id', :'m', 'id', :tn));
select test.ok('one click, logged once, then gone', app.api('terms_pending', jsonb_build_object('account_id', :'m')) -> 'notice' = 'null'::jsonb and (select count(*) from app.audit_log where action = 'terms.acknowledged' and actor = :'m') = 1);
select test.ok('staff see it too and acknowledge for themselves', app.door(:'sup', 'aal2', 'staff_read', 'terms_pending', '{}') -> 'notice' ->> 'id' = :'tn'::text and (app.door(:'sup', 'aal2', 'staff_do', 'terms_ack', jsonb_build_object('id', :tn)) ->> 'ok')::boolean
  and app.door(:'sup', 'aal2', 'staff_read', 'terms_pending', '{}') -> 'notice' = 'null'::jsonb);
select test.eq('the Admin sees who acknowledged', (app.door(:'adm', 'aal2', 'admin_read', 'terms_notices', '{}') -> 'rows' -> 0 ->> 'acks')::integer, 2);
select app.api('account_register', '{"email": "eblate@example.test", "name": "Late Joiner", "password_hash": "x"}') ->> 'id' as late \gset
update app.account set created_at = now() + interval '1 minute' where id = :'late';
select test.ok('someone who joined after it is not asked', app.api('terms_pending', jsonb_build_object('account_id', :'late')) -> 'notice' = 'null'::jsonb);

-- data checks
select test.ok('one name and no phone are warnings with a fix link', (select count(*) from jsonb_array_elements(app.api('data_checks', jsonb_build_object('account_id', :'o')) -> 'checks') c where c ->> 'code' in ('name', 'phone') and c ->> 'level' = 'warn' and c ->> 'fix_url' = '/account/profile') = 2);
select test.eq('a complete member has none', jsonb_array_length(app.api('data_checks', jsonb_build_object('account_id', :'m')) -> 'checks'), 0);
insert into app.id_check (account_id, doc_kind, status, expires_on) values (:'m', 'drivers_licence', 'approved', current_date - 2);
select test.eq('an expired ID blocks', (select c ->> 'level' from jsonb_array_elements(app.api('data_checks', jsonb_build_object('account_id', :'m')) -> 'checks') c where c ->> 'code' = 'id_expired'), 'block');
update app.id_check set expires_on = current_date + 10 where account_id = :'m';
select test.eq('one that expires soon warns', (select c ->> 'level' from jsonb_array_elements(app.api('data_checks', jsonb_build_object('account_id', :'m')) -> 'checks') c where c ->> 'code' = 'id_expiring'), 'warn');
update app.account set lister_status = 'approved' where id = :'m';
select (app.api('listing_start', jsonb_build_object('account_id', :'m')) ->> 'id') as li \gset
update app.listing set status = 'published', title = 'Folding tables, set of six', category_id = 'party-events', place_id = 'toronto', price_day_cents = 2000, pickup_postal = '90210' where id = :'li';
select test.eq('a pickup address with a US ZIP blocks', (select c ->> 'level' from jsonb_array_elements(app.api('data_checks', jsonb_build_object('account_id', :'m')) -> 'checks') c where c ->> 'code' = 'address_region'), 'block');
update app.listing set pickup_postal = 'M5V 2T6' where id = :'li';
select test.ok('a Canadian postal code clears it', not exists (select 1 from jsonb_array_elements(app.api('data_checks', jsonb_build_object('account_id', :'m')) -> 'checks') c where c ->> 'code' = 'address_region'));

-- the birthday credit
select test.throws('a birthday is a real day', format($$select app.api('birthday_set', '{"account_id": "%s", "month": "2", "day": "31"}')$$, :'m'), 'month and the day');
select app.api('birthday_set', jsonb_build_object('account_id', :'m', 'month', extract(month from (now() at time zone 'America/Toronto'))::text, 'day', extract(day from (now() at time zone 'America/Toronto'))::text));
select test.eq('a birthday added today earns nothing today', jsonb_array_length(app.api('birthday_credits', '{}') -> 'notices'), 0);
select test.throws('and cannot be moved around the year', format($$select app.api('birthday_set', '{"account_id": "%s", "month": "%s", "day": "1"}')$$, :'m', case when extract(month from now()) = 1 then 2 else 1 end), 'once a year');
update app.account set birthday_set_at = now() - interval '40 days' where id = :'m';
select app.api('birthday_credits', '{}') as bc \gset
select test.ok('on the day: 25 dollars of wallet credit and an email', :'bc'::jsonb -> 'notices' -> 0 ->> 'code' = 'account_birthday_credit' and app.wallet_balance(:'m') = 2500);
select test.ok('once a year', jsonb_array_length(app.api('birthday_credits', '{}') -> 'notices') = 0 and app.wallet_balance(:'m') = 2500);
select app.api('ledger_sweep', '{}');
select test.ok('the books carry it as goodwill credit', (select sum(l.debit_cents) from app.journal_line l where l.account_code = '5020') >= 2500 and (select sum(debit_cents) = sum(credit_cents) from app.journal_line));

-- the social plan
select test.mk_staff('EbMkt', 'marketing') as mkt \gset
select app.api('social_generate', '{"month": "2027-02-01"}') as sg \gset
select test.ok('a month is written for each channel, spread over the month', (:'sg'::jsonb ->> 'created')::integer = 36 and (select count(distinct channel) = 3 and min(day) = '2027-02-01' and max(day) <= '2027-02-28' from app.social_plan_post where month = '2027-02-01'));
select test.ok('marketing are told and get a task', :'sg'::jsonb -> 'notices' -> 0 ->> 'code' = 'staff_social_plan_ready' and exists (select 1 from app.todo where subject = 'social:2027-02-01' and done_at is null));
select test.eq('a second run writes nothing', (app.api('social_generate', '{"month": "2027-02-01"}') ->> 'created')::integer, 0);
select id as sp from app.social_plan_post where month = '2027-02-01' order by day, channel limit 1 \gset
select test.throws('Support does not see the plan', format($$select app.door(%L, 'aal2', 'staff_read', 'social', '{"month": "2027-02-01"}')$$, :'sup'), 'role');
select test.eq('marketing see the queue', jsonb_array_length(app.door(:'mkt', 'aal2', 'staff_read', 'social', '{"month": "2027-02-01"}') -> 'rows'), 36);
select test.throws('nothing is marked posted unapproved', format($$select app.door(%L, 'aal2', 'staff_do', 'social_decide', '{"id": "%s", "do": "posted"}')$$, :'mkt', :'sp'), 'Approve');
select test.throws('not even straight in the table', format($$update app.social_plan_post set status = 'posted' where id = %L$$, :'sp'), 'Approve');
select app.door(:'mkt', 'aal2', 'staff_do', 'social_decide', jsonb_build_object('id', :'sp', 'do', 'approve'));
select app.door(:'mkt', 'aal2', 'staff_do', 'social_decide', jsonb_build_object('id', :'sp', 'do', 'save', 'caption', 'A new caption written after the approval.'));
select test.eq('an edit after approval needs approval again', (select status from app.social_plan_post where id = :'sp'), 'draft');
select app.door(:'mkt', 'aal2', 'staff_do', 'social_decide', jsonb_build_object('id', :'sp', 'do', 'approve_all'));
select test.ok('approve all closes the task; an approved post can be marked posted with its link', not exists (select 1 from app.todo where subject = 'social:2027-02-01' and done_at is null)
  and (app.door(:'mkt', 'aal2', 'staff_do', 'social_decide', jsonb_build_object('id', :'sp', 'do', 'posted', 'url', 'https://example.test/p/1')) ->> 'ok')::boolean);

-- leads: origin and merge
select app.api('lead_create', '{"email": "eblead@example.test", "name": "Lee Lead", "message": "Do you rent tents?", "dedupe": "eb-1", "origin": {"utm_source": "newsletter", "utm_campaign": "spring", "evil": "x", "referrer": "https://example.test/blog"}}') ->> 'id' as l1 \gset
select test.ok('a lead keeps where it came from, known keys only', (select source = 'newsletter' and origin ->> 'utm_campaign' = 'spring' and not origin ? 'evil' from app.lead where id = :'l1'));
select app.api('lead_create', '{"email": "eblead@example.test", "phone": "+15550100177", "message": "And tables?", "dedupe": "eb-2", "origin": {"gclid": "abc"}}') ->> 'id' as l2 \gset
select test.eq('a paid click is named', (select source from app.lead where id = :'l2'), 'google_ads');
select app.door(:'sup', 'aal2', 'staff_do', 'lead_note', jsonb_build_object('id', :'l2', 'text', 'Called, wants six tables.'));
select test.eq('the two show as possible duplicates, the older one kept', app.door(:'sup', 'aal2', 'staff_read', 'lead_duplicates', '{}') -> 'rows' -> 0 -> 'keep' ->> 'id', :'l1');
select app.api('lead_create', '{"email": "ebelse@example.test", "dedupe": "eb-3"}') ->> 'id' as l3 \gset
select test.throws('leads that share nothing are not merged', format($$select app.door(%L, 'aal2', 'staff_do', 'lead_merge', '{"keep": "%s", "other": "%s"}')$$, :'sup', :'l1', :'l3'), 'do not share');
select app.door(:'sup', 'aal2', 'staff_do', 'lead_merge', jsonb_build_object('keep', :'l1', 'other', :'l2'));
select test.ok('merged: one lead with the phone, the notes and both origins; the other points at it', (select phone = '+15550100177' and origin ? 'gclid' and origin ->> 'utm_source' = 'newsletter' from app.lead where id = :'l1')
  and (select count(*) from app.lead_note where lead_id = :'l1') >= 2 and (select status = 'merged' and merged_into = :'l1' from app.lead where id = :'l2'));
select test.eq('and the pair is gone from the list', jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'lead_duplicates', '{}') -> 'rows'), 0);
