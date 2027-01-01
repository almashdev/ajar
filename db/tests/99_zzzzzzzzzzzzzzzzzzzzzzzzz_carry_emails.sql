-- Emails at the right moment (REQ-150, 0257): each one once, to the right person, in the right state, and never behind a switch that is off.
select test.suite('carry emails');
-- a Monday at 10:00 in Toronto, and other moments counted from it
create function pg_temp.at(p_day integer, p_time time) returns timestamptz language sql stable as $$ select ((date_trunc('week', app.toronto_today())::date + 21 + p_day) + p_time) at time zone 'America/Toronto' $$;
create temp table said (code text, who text, data jsonb, run integer);
create sequence pg_temp.run;
/* one run of both jobs: what it said, kept */
create function pg_temp.go(p_at timestamptz) returns integer language plpgsql as $$
declare n integer := nextval('pg_temp.run');
begin
  insert into said select x ->> 'code', w.who, x -> 'data', n from jsonb_array_elements(app.notice_moments(p_at) || app.notice_rounds(p_at)) x cross join lateral jsonb_array_elements_text(x -> 'to') w(who);
  return n;
end $$;
create function pg_temp.n(p_code text, p_who text default null) returns integer language sql stable as $$ select count(*)::int from said where code = p_code and who like coalesce(p_who, 'ce-%') $$;

insert into app.account (id, email, name, email_verified_at, lister_status, lister_type, place_id, marketing_email, created_at) values
  (test.id('ce:lister'), 'ce-lou@example.test', 'Lou Lister', now(), 'approved', 'individual', null, false, now() - interval '90 days'),
  (test.id('ce:renter'), 'ce-ray@example.test', 'Ray Renter', now(), 'none', null, null, false, now() - interval '90 days'),
  (test.id('ce:wait'), 'ce-wes@example.test', 'Wes Waiting', now(), 'pending', 'individual', null, false, now() - interval '9 days'),
  (test.id('ce:fan'), 'ce-fay@example.test', 'Fay Fan', now(), 'none', null, (select id from app.place where lat is not null order by id limit 1), true, now() - interval '90 days');
insert into app.listing (id, account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at, pickup_address, pickup_postal)
  select test.id('ce:item' || i), test.id('ce:lister'), 'published', 'ce-item-' || i, 'Floor sander ' || i, 'tools', (select id from app.place where lat is not null order by id limit 1), 'good', 'A floor sander with paper for two rooms.', 4000, now() - interval '60 days', '12 Sample Lane', 'M5V 0A1' from generate_series(1, 2) i;
create function pg_temp.rent(p_key text, p_number text, p_status text, p_start date, p_more jsonb default '{}') returns uuid language sql as $$
  insert into app.rent_request (id, number, listing_id, renter_id, lister_id, start_date, end_date, status, price_day_cents, subtotal_cents, total_cents, lister_earnings_cents, answered_at, created_at, handoff, handoff_address, start_at, end_at, reminded_pickup_at, renter_chased_at, closed_at)
  values (test.id(p_key), p_number, test.id('ce:item1'), coalesce((p_more ->> 'renter')::uuid, test.id('ce:renter')), test.id('ce:lister'), p_start, p_start + 1, p_status, 4000, 8000, 9000, 7200, now(), coalesce((p_more ->> 'created')::timestamptz, now() - interval '9 days'), coalesce(p_more ->> 'handoff', 'pickup'), p_more ->> 'address',
    (p_more ->> 'start_at')::timestamptz, (p_more ->> 'start_at')::timestamptz + interval '4 hours', (p_more ->> 'reminded')::timestamptz, (p_more ->> 'chased')::timestamptz, (p_more ->> 'closed')::timestamptz) returning id $$;

-- other tests leave their own hours and switches
update app.setting set value = '8' where key = 'digest_hour';

-- ---- leads
insert into app.lead (id, name, email, phone, message, source, form, brand_id, created_at) values
  (test.id('ce:l1'), 'Ann Asker', 'ce-ann@example.test', null, 'Do you rent tables?', 'website', 'contact', 'ajar', pg_temp.at(0, '09:50')),
  (test.id('ce:l2'), 'Ann Asker', 'ce-ann@example.test', null, 'And chairs?', 'website', 'chat', 'ajar', pg_temp.at(0, '09:55')),
  (test.id('ce:l3'), 'Lee Lister', 'ce-lee@example.test', null, 'I have tools', 'website', 'lister', 'ajar', pg_temp.at(0, '09:55')),
  (test.id('ce:l4'), null, 'ce-typed@example.test', null, null, 'unfinished_form', 'contact', 'ajar', pg_temp.at(0, '09:55')),
  (test.id('ce:l5'), 'Old One', 'ce-old@example.test', null, 'Hello', 'website', 'contact', 'ajar', pg_temp.at(-1, '09:00')),
  (test.id('ce:l6'), 'Spam', 'ce-spam@example.test', null, 'Buy', 'website', 'contact', 'ajar', pg_temp.at(0, '09:55')),
  (test.id('ce:l7'), 'Mail', 'ce-mail@example.test', null, 'Hi', 'email', 'contact', 'ajar', pg_temp.at(0, '09:55'));
update app.lead set status = 'spam' where id = test.id('ce:l6');
select pg_temp.go(pg_temp.at(0, '10:00')); select pg_temp.go(pg_temp.at(0, '10:01'));
select test.eq('a person who leaves an address gets one confirmation, also after two forms', pg_temp.n('lead_received', 'ce-ann%'), 1);
select test.eq('a would-be lister is answered as one', (select data ->> 'form' from said where code = 'lead_received' and who like 'ce-lee%'), 'lister');
select test.eq('nobody else: a form not sent, a day old, spam, an email to us', (select count(*) from said where code = 'lead_received')::int, 2);
select test.ok('it repeats no name and no words: anyone can type an address', not exists (select 1 from said where code = 'lead_received' and data::text ~ 'Ann|tables'));
select test.ok('the lead says so', exists (select 1 from app.lead_note where lead_id = test.id('ce:l1') and body like 'They got an email%'));

-- the alert that repeats while nobody took it
create function pg_temp.alerts(p_code text, p_id uuid) returns integer language sql stable as $$ select count(distinct created_at || a.id::text)::int from app.alert a where code = p_code and url like '%' || p_id $$;
insert into app.staff (id, email, name, role, active) values (test.id('ce:sam'), 'ce-sam@example.test', 'Sam Support', 'support', true), (test.id('ce:fin'), 'ce-fin@example.test', 'Fin Finance', 'finance', true), (test.id('ce:adm'), 'ce-adm@example.test', 'Ada Admin', 'admin', true) on conflict do nothing;
create function pg_temp.mine(p_code text, p_id uuid) returns integer language sql stable as $$ select count(*)::int from app.alert where code = p_code and url like '%' || p_id and staff_id = test.id('ce:sam') $$;
select pg_temp.go(pg_temp.at(0, '10:10')); select test.eq('no alert in the first half an hour', pg_temp.mine('lead_untaken', test.id('ce:l3')), 0);
select pg_temp.go(pg_temp.at(0, '10:27')); select pg_temp.go(pg_temp.at(0, '10:30')); select test.eq('one when nobody took it', pg_temp.mine('lead_untaken', test.id('ce:l3')), 1);
select pg_temp.go(pg_temp.at(0, '10:57')); select test.eq('again half an hour later', pg_temp.mine('lead_untaken', test.id('ce:l3')), 2);
select test.eq('and only the last one is unread', (select count(*) from app.alert where code = 'lead_untaken' and url like '%' || test.id('ce:l3') and staff_id = test.id('ce:sam') and read_at is null)::int, 1);
update app.lead set owner_id = test.id('ce:sam') where id = test.id('ce:l3');
select pg_temp.go(pg_temp.at(0, '11:27')); select test.eq('taken: it stops', pg_temp.mine('lead_untaken', test.id('ce:l3')), 2);
select pg_temp.rent('ce:new', 'AJ-880001', 'new', (pg_temp.at(20, '10:00'))::date, jsonb_build_object('created', pg_temp.at(0, '09:00')));
update app.rent_request set answered_at = null where id = test.id('ce:new');
select pg_temp.go(pg_temp.at(0, '10:59')); select test.eq('a new request is the lister''s first', pg_temp.mine('request_untaken', test.id('ce:new')), 0);
select pg_temp.go(pg_temp.at(0, '11:01')); select pg_temp.go(pg_temp.at(0, '11:32')); select test.eq('after two hours the team hears it again and again', pg_temp.mine('request_untaken', test.id('ce:new')), 2);
select pg_temp.go(pg_temp.at(0, '23:30')); select test.eq('not at night', pg_temp.mine('request_untaken', test.id('ce:new')), 2);
update app.rent_request set assignee_staff_id = test.id('ce:sam') where id = test.id('ce:new');
select pg_temp.go(pg_temp.at(1, '09:00')); select test.eq('taken: it stops', pg_temp.mine('request_untaken', test.id('ce:new')), 2);

-- ---- offers
select pg_temp.rent('ce:off', 'AJ-880002', 'offered', (pg_temp.at(25, '10:00'))::date), pg_temp.rent('ce:off2', 'AJ-880003', 'offered', (pg_temp.at(28, '10:00'))::date);
insert into app.rent_offer (id, request_id, start_date, end_date, subtotal_cents, expires_at, created_at) values
  (test.id('ce:o1'), test.id('ce:off'), (pg_temp.at(25, '10:00'))::date, (pg_temp.at(26, '10:00'))::date, 8000, pg_temp.at(3, '10:00'), pg_temp.at(2, '10:00')),
  (test.id('ce:o2'), test.id('ce:off2'), (pg_temp.at(28, '10:00'))::date, (pg_temp.at(29, '10:00'))::date, 8000, pg_temp.at(5, '10:00'), pg_temp.at(4, '10:00'));
select pg_temp.go(pg_temp.at(2, '13:00')); select test.eq('an offer is not followed up in three hours', pg_temp.n('renter_offer_waiting'), 0);
select pg_temp.go(pg_temp.at(2, '14:05')); select pg_temp.go(pg_temp.at(2, '14:06')); select test.eq('once after four hours, to the renter', pg_temp.n('renter_offer_waiting', 'ce-ray%'), 1);
select test.eq('and to nobody else', pg_temp.n('renter_offer_waiting'), 1);
select pg_temp.go(pg_temp.at(2, '18:30')); select pg_temp.go(pg_temp.at(3, '08:30')); select test.eq('the evening before an offer that ends in the morning: one reminder', pg_temp.n('renter_offer_expiring'), 0 + (select count(distinct data ->> 'id')::int from said where code = 'renter_offer_expiring'));
select test.eq('that one is for this offer', (select count(*) from said where code = 'renter_offer_expiring' and data ->> 'number' = 'AJ-880002')::int, 1);
select test.throws('another lister cannot take an offer back', format('select app.rental_offer_withdraw(%L, %L, null)', test.id('ce:off2'), test.id('ce:wait')), 'not found');
create temp table back as select app.api_request_offer_withdraw(jsonb_build_object('id', test.id('ce:off2'), 'account_id', test.id('ce:lister'), 'note', 'It broke, sorry. Call 416 555 0123.')) as r;
select test.eq('the lister takes an offer back: the renter hears it', (select r -> 'notices' -> 0 ->> 'code' || ' ' || (r -> 'notices' -> 0 -> 'to' ->> 0) from back), 'renter_offer_withdrawn ce-ray@example.test');
select test.ok('without a phone number in the note', (select r -> 'notices' -> 0 -> 'data' ->> 'note' from back) not like '%555%');
select test.eq('the request is closed and the days are free', (select q.status || ' ' || o.status from app.rent_request q join app.rent_offer o on o.request_id = q.id where q.id = test.id('ce:off2')), 'declined withdrawn');
select test.throws('it works once', format('select app.rental_offer_withdraw(%L, %L, null)', test.id('ce:off2'), test.id('ce:lister')), 'no open offer');
select pg_temp.go(pg_temp.at(4, '15:00')); select test.eq('an offer taken back is not followed up', pg_temp.n('renter_offer_waiting'), 1);

-- ---- starts
select pg_temp.rent('ce:s1', 'AJ-880004', 'confirmed', (pg_temp.at(1, '10:00'))::date, jsonb_build_object('reminded', pg_temp.at(0, '09:00'))),
       pg_temp.rent('ce:s2', 'AJ-880005', 'confirmed', (pg_temp.at(1, '10:00'))::date, jsonb_build_object('handoff', 'delivery', 'address', '9 Renter Road', 'start_at', pg_temp.at(1, '17:00'), 'reminded', pg_temp.at(0, '17:00'))),
       pg_temp.rent('ce:s3', 'AJ-880006', 'accepted', (pg_temp.at(1, '10:00'))::date, jsonb_build_object('reminded', pg_temp.at(0, '09:00')));
select test.eq('the renter reads where and with whom', app.start_facts(test.id('ce:s1'), test.id('ce:renter')), '{"with": "Lou", "handoff": "pickup", "place": "12 Sample Lane, M5V 0A1"}'::jsonb);
select test.ok('before it is booked there is no address', not app.start_facts(test.id('ce:s3'), test.id('ce:renter')) ? 'place');
select test.ok('a stranger reads nothing', app.start_facts(test.id('ce:s1'), test.id('ce:fan')) is null);
select pg_temp.go(pg_temp.at(1, '08:30')); select pg_temp.go(pg_temp.at(1, '08:45')); select pg_temp.go(pg_temp.at(1, '14:30'));
select test.eq('the second reminder on the day: both sides of both rentals, once', (select string_agg((data ->> 'number') || ' ' || (data ->> 'role') || ' ' || (data ->> 'with'), ', ' order by data ->> 'number', data ->> 'role') from said where code = 'rental_pickup_today'), 'AJ-880004 lister Ray, AJ-880004 renter Lou, AJ-880005 lister Ray, AJ-880005 renter Lou');
select test.ok('no phone number and no email address in it', not exists (select 1 from said where code = 'rental_pickup_today' and data::text ~ '@|\+1'));
-- it starts in three hours, so it is due at any time of the day
update app.rent_request set start_at = now() + interval '3 hours', end_at = now() + interval '27 hours', start_date = ((now() + interval '3 hours') at time zone 'America/Toronto')::date, end_date = ((now() + interval '27 hours') at time zone 'America/Toronto')::date, reminded_pickup_at = null where id = test.id('ce:s1');
create temp table soon as select x from jsonb_array_elements(app.api_tick_rentals('{}') -> 'notices') x where x ->> 'code' = 'rental_pickup_soon' and x -> 'data' ->> 'number' = 'AJ-880004';
select test.ok('the first reminder names the place and the person too', (select count(*) = 2 and count(distinct x -> 'data' ->> 'with') = 2 and bool_and(x -> 'data' ->> 'with' in ('Lou', 'Ray') and x -> 'data' ->> 'place' like '12 Sample Lane%') from soon));
update app.rent_request set status = 'cancelled' where id in (test.id('ce:s1'), test.id('ce:s2'), test.id('ce:s3'), test.id('ce:off'));

-- ---- money owed
select pg_temp.rent('ce:m1', 'AJ-880007', 'confirmed', (app.toronto_today() + 60)), pg_temp.rent('ce:m2', 'AJ-880008', 'confirmed', (app.toronto_today() + 70)), pg_temp.rent('ce:m3', 'AJ-880009', 'accepted', (app.toronto_today() + 75), jsonb_build_object('chased', now()));
insert into app.instalment (rent_request_id, seq, due_on, amount_cents, status) values (test.id('ce:m1'), 1, app.toronto_today() - 1, 9000, 'due'), (test.id('ce:m2'), 1, app.toronto_today() + 40, 9000, 'due');
update app.instalment set shown = true where rent_request_id in (test.id('ce:m1'), test.id('ce:m2'));
delete from said;
select pg_temp.go(pg_temp.at(0, '10:00')); select test.eq('the first time it is only written down', pg_temp.n('renter_balance_reminder'), 0);
select pg_temp.go(pg_temp.at(2, '10:00')); select pg_temp.go(pg_temp.at(3, '10:01')); select pg_temp.go(pg_temp.at(3, '10:20')); select test.eq('after three days one reminder', pg_temp.n('renter_balance_reminder', 'ce-ray%'), 1);
select test.eq('with every open amount', (select (data ->> 'owed_cents') || ' ' || jsonb_array_length(data -> 'owed') from said where code = 'renter_balance_reminder'), '9000 1');
select pg_temp.go(pg_temp.at(6, '10:02')); select pg_temp.go(pg_temp.at(9, '10:03')); select pg_temp.go(pg_temp.at(12, '10:04')); select pg_temp.go(pg_temp.at(15, '10:05')); select pg_temp.go(pg_temp.at(18, '10:06')); select pg_temp.go(pg_temp.at(21, '10:07'));
select test.eq('five at most', pg_temp.n('renter_balance_reminder'), 5);
select test.ok('a rental that was not late is never named', not exists (select 1 from said where code in ('renter_balance_reminder', 'staff_balances_digest') and data::text like '%AJ-880008%'));
select test.ok('nor one that was accepted and never paid: that is no debt', not exists (select 1 from app.balances_owed() where request_id = test.id('ce:m3')) and not exists (select 1 from said where data::text like '%AJ-880009%' and code in ('renter_balance_reminder', 'staff_balances_digest')));
delete from said where code = 'staff_balances_digest';
select pg_temp.go(pg_temp.at(4, '08:10')); select pg_temp.go(pg_temp.at(4, '08:25')); select test.eq('Finance gets one list in the morning', (select count(*) from said where code = 'staff_balances_digest' and who = 'ce-fin@example.test')::int, 1);
select test.ok('with the rental and no name', (select bool_or(data::text like '%AJ-880007%') and not bool_or(data::text like '%Ray%') from said where code = 'staff_balances_digest'));
select test.ok('the Money desk lists it', app.door(test.id('ce:fin'), 'aal2', 'staff_read', 'balances_owed', '{}')::text like '%AJ-880007%');
select test.throws('Support does not open it', format('select app.door(%L, ''aal2'', ''staff_read'', ''balances_owed'', ''{}'')', test.id('ce:sam')), null);
update app.rent_request set status = 'cancelled' where id = test.id('ce:m1');
select pg_temp.go(pg_temp.at(24, '10:00')); select test.ok('paid or cancelled: the count starts again', not exists (select 1 from app.rental_chase where request_id = test.id('ce:m1') and what = 'balance'));

-- ---- decisions on a lister
select test.eq('a lister is asked for more: the profile stays open', (select (r ->> 'status') || ' ' || (r -> 'notices' -> 0 ->> 'code') || ' ' || (r -> 'notices' -> 0 -> 'data' ->> 'why') from (select app.door(test.id('ce:sam'), 'aal2', 'ops_do', 'lister_decide', jsonb_build_object('id', test.id('ce:wait'), 'ask', true, 'note', 'Send a photo of the licence.')) as r) x), 'pending lister_needs_info Send a photo of the licence.');
select test.throws('with a question in it', format('select app.door(%L, ''aal2'', ''ops_do'', ''lister_decide'', %L)', test.id('ce:sam'), jsonb_build_object('id', test.id('ce:wait'), 'ask', true)), 'what is missing');
select test.eq('a no carries the reason', (select (r ->> 'status') || ' ' || (r -> 'notices' -> 0 ->> 'code') from (select app.door(test.id('ce:sam'), 'aal2', 'ops_do', 'lister_decide', jsonb_build_object('id', test.id('ce:wait'), 'approve', false, 'note', 'The name does not match.')) as r) x), 'rejected lister_declined');
select test.ok('said once', (select app.door(test.id('ce:sam'), 'aal2', 'ops_do', 'lister_decide', jsonb_build_object('id', test.id('ce:wait'), 'approve', false))) -> 'notices' is null);

select app.door(test.id('ce:sam'), 'aal2', 'ops_do', 'lister_decide', jsonb_build_object('id', test.id('ce:wait'), 'approve', true));
select test.eq('a lister who was approved reads other words', (select r -> 'notices' -> 0 -> 'data' ->> 'was_approved' from (select app.door(test.id('ce:sam'), 'aal2', 'ops_do', 'lister_decide', jsonb_build_object('id', test.id('ce:wait'), 'approve', false, 'note', 'The licence ran out.')) as r) x), 'true');

-- ---- a payout without a bank account
delete from said;
insert into app.payout (party_id, reference, amount_cents, currency, eligible_at, status, created_at) values (test.id('ce:lister'), 'AJ-880099', 7200, 'cad', now(), 'pending', pg_temp.at(0, '08:00'));
update app.payout_switch set on_ = false where one;
select pg_temp.go(pg_temp.at(0, '09:30')); select test.eq('an e-Transfer waits for nothing: with bank payouts off nobody is asked', pg_temp.n('lister_payout_bank_needed', 'ce-lou%'), 0);
update app.payout_switch set on_ = true where one;
select pg_temp.go(pg_temp.at(0, '10:00')); select pg_temp.go(pg_temp.at(0, '10:15')); select pg_temp.go(pg_temp.at(7, '10:15')); select pg_temp.go(pg_temp.at(14, '10:15'));
select test.eq('with them on, a lister hears once that it is possible, as a choice', (select string_agg(data ->> 'needed', ',') from said where code = 'lister_payout_bank_needed' and who like 'ce-lou%'), 'false');
update app.payout set request_id = 'ce-try', status = 'failed' where reference = 'AJ-880099';
select pg_temp.go(pg_temp.at(1, '10:00')); select pg_temp.go(pg_temp.at(1, '10:15')); select pg_temp.go(pg_temp.at(7, '10:16'));
select test.eq('one that was tried at the bank waits for the lister: asked, and again after a week', (select string_agg(data ->> 'needed', ',' order by run) from said where code = 'lister_payout_bank_needed' and who like 'ce-lou%'), 'false,true,true');
update app.payout set status = 'canceled' where reference = 'AJ-880099';
select pg_temp.go(pg_temp.at(15, '10:15')); select test.eq('not when nothing waits', pg_temp.n('lister_payout_bank_needed', 'ce-lou%'), 3);

-- ---- a commission change
delete from said;
select app.door(test.id('ce:fin'), 'aal2', 'staff_do', 'commission_set', jsonb_build_object('account', test.id('ce:lister'), 'percent', '7', 'from', pg_temp.at(10, '10:00')::date));
select test.ok('a planned rate does not count yet', (select commission_bps is null from app.account where id = test.id('ce:lister')));
select test.ok('it stands on the Fees page', app.door(test.id('ce:fin'), 'aal2', 'staff_read', 'rental_rules', '{}') -> 'planned' -> 0 ->> 'bps' = '700');
update app.fee_change set created_at = pg_temp.at(0, '12:00') where ref = test.id('ce:lister')::text;
select pg_temp.go(pg_temp.at(0, '12:05')); select test.eq('not told for ten minutes', pg_temp.n('lister_terms_fee_change'), 0);
select pg_temp.go(pg_temp.at(0, '12:11')); select pg_temp.go(pg_temp.at(0, '12:12')); select test.eq('then its lister is, once', pg_temp.n('lister_terms_fee_change', 'ce-lou%'), 1);
select test.eq('nobody else', pg_temp.n('lister_terms_fee_change', '%'), 1);
select pg_temp.go(pg_temp.at(10, '00:05')); select test.eq('on its day it starts', (select commission_bps from app.account where id = test.id('ce:lister')), 700);
select test.eq('with no second email', pg_temp.n('lister_terms_fee_change', 'ce-lou%'), 1);
select app.door(test.id('ce:fin'), 'aal2', 'staff_do', 'commission_set', jsonb_build_object('account', test.id('ce:lister'), 'percent', '9', 'from', pg_temp.at(12, '10:00')::date));
update app.fee_change set created_at = pg_temp.at(11, '10:00') where ref = test.id('ce:lister')::text and applied_at is null;
select pg_temp.go(pg_temp.at(11, '10:15'));
select app.door(test.id('ce:fin'), 'aal2', 'staff_do', 'fee_change_cancel', jsonb_build_object('id', (select id from app.fee_change where ref = test.id('ce:lister')::text and applied_at is null and cancelled_at is null)));
update app.fee_change set cancelled_at = pg_temp.at(11, '10:20') where taken_back;
select pg_temp.go(pg_temp.at(11, '10:30')); select pg_temp.go(pg_temp.at(11, '10:31')); select test.eq('a change that is taken back is taken back in words too', (select count(*) filter (where data ? 'stays') || ' of ' || count(*) from said where code = 'lister_terms_fee_change' and who like 'ce-lou%'), '1 of 3');
select pg_temp.go(pg_temp.at(12, '10:30')); select test.eq('and never starts', (select commission_bps from app.account where id = test.id('ce:lister')), 700);
select test.throws('Support cannot take one back', format('select app.door(%L, ''aal2'', ''staff_do'', ''fee_change_cancel'', ''{}'')', test.id('ce:sam')), null);

-- a slip: two saves within ten minutes are one email, from the rate they know; put back is none
delete from said; update app.fee_change set created_at = now() - interval '9 days' where ref = test.id('ce:lister')::text;
create function pg_temp.fee(p text) returns void language sql as $$ select app.door(test.id('ce:fin'), 'aal2', 'staff_do', 'commission_set', jsonb_build_object('account', test.id('ce:lister'), 'percent', p)) $$;
create function pg_temp.aged() returns void language sql as $$ update app.fee_change set created_at = now() - interval '11 minutes' where ref = test.id('ce:lister')::text and created_at > now() - interval '10 minutes' $$;
select pg_temp.fee('20'); select pg_temp.fee('8'); select pg_temp.aged(); select pg_temp.go(now());
select test.eq('a slip put right is one email, from the old rate to the last one', (select string_agg((data ->> 'before_bps') || ' ' || (data ->> 'bps'), ', ') from said where code = 'lister_terms_fee_change' and who like 'ce-lou%'), '700 800');
select pg_temp.fee('20'); select pg_temp.fee('8'); select pg_temp.aged(); select pg_temp.go(now());
select test.eq('put back where it was: no email', pg_temp.n('lister_terms_fee_change', 'ce-lou%'), 1);
-- a rate of their own goes, and the category asks the same
update app.category set commission_bps = 800 where id = 'tools';
select pg_temp.fee(''); select pg_temp.aged(); select pg_temp.go(now());
select test.eq('another rule with the same rate: no email', pg_temp.n('lister_terms_fee_change', 'ce-lou%'), 1);

-- a booked rental keeps its commission: extra days, and a tip that changes before the renter pays
select pg_temp.rent('ce:k1', 'AJ-880013', 'accepted', app.toronto_today() + 90);
update app.rent_request set commission_bps = 1000, commission_cents = 800 where id = test.id('ce:k1');
select pg_temp.fee('30'); update app.setting set value = 'true' where key = 'tips_on';
select test.eq('extra days are split at the rate of the rental', (select (v ->> 'commission_bps') || ' ' || ((v ->> 'commission_cents')::integer = round((v ->> 'subtotal_cents')::integer * 0.1)) || ' ' || ((v ->> 'lister_earnings_cents')::integer + (v ->> 'commission_cents')::integer = (v ->> 'subtotal_cents')::integer)
  from (select app.extension_quote(q, l, q.end_date + 2) as v from app.rent_request q join app.listing l on l.id = q.listing_id where q.id = test.id('ce:k1')) x), '1000 true true');
select app.api_tip_set(jsonb_build_object('id', test.id('ce:k1'), 'account_id', test.id('ce:renter'), 'percent', '10'));
select test.eq('a tip leaves the commission alone', (select commission_bps || ' ' || commission_cents || ' ' || (lister_earnings_cents - tip_cents) from app.rent_request where id = test.id('ce:k1')), '1000 800 7200');
update app.rent_request set status = 'cancelled' where id = test.id('ce:k1');

-- ---- a terms notice
delete from said;
select app.door(test.id('ce:adm'), 'aal2', 'admin_do', 'terms_publish', jsonb_build_object('title', 'We changed the terms', 'summary', 'Claims have three days now, not two.', 'audience', 'member', 'from', app.toronto_today() + 30));
update app.terms_notice set published_at = pg_temp.at(0, '10:00') where title = 'We changed the terms';
-- 50 a minute: other tests leave listers too
select pg_temp.go(pg_temp.at(0, '10:01') + i * interval '1 second') from generate_series(0, 12) i; select test.eq('listers read a terms change ahead, once', pg_temp.n('lister_terms_change', 'ce-lou%'), 1);
select test.eq('with its day', (select data ->> 'starts_on' from said where code = 'lister_terms_change' and who like 'ce-lou%'), (app.toronto_today() + 30)::text);
select test.eq('a renter does not', pg_temp.n('lister_terms_change', 'ce-ray%'), 0);

-- ---- the week of a lister
delete from said; delete from app.notice_once where code = 'lister_weekly_digest';
select pg_temp.rent('ce:w1', 'AJ-880010', 'confirmed', (pg_temp.at(16, '10:00'))::date, jsonb_build_object('handoff', 'shipping'));
select pg_temp.go(pg_temp.at(14, '09:05')); select pg_temp.go(pg_temp.at(14, '09:20')); select pg_temp.go(pg_temp.at(15, '09:20')); select test.eq('a lister with a rental this week gets one summary on Monday', pg_temp.n('lister_weekly_digest', 'ce-lou%'), 1);
select test.eq('with what starts', (select (data ->> 'starts') || ' ' || (data -> 'next' -> 0 ->> 'title') from said where code = 'lister_weekly_digest' and who like 'ce-lou%'), '1 Floor sander 1');
update app.rent_request set status = 'cancelled' where id in (test.id('ce:w1'), test.id('ce:new'), test.id('ce:m2'), test.id('ce:m3'));
select pg_temp.go(pg_temp.at(21, '09:05')); select test.eq('an empty week sends nothing', pg_temp.n('lister_weekly_digest', 'ce-lou%'), 1);

-- ---- offers by email: consent, the switch, our address, the STOP list
delete from said;
select pg_temp.rent('ce:a1', 'AJ-880011', 'closed', app.toronto_today() - 20, jsonb_build_object('renter', test.id('ce:fan'), 'closed', pg_temp.at(3, '10:00') - interval '8 days')),
       pg_temp.rent('ce:a2', 'AJ-880012', 'closed', app.toronto_today() - 30, jsonb_build_object('closed', pg_temp.at(3, '10:00') - interval '8 days'));
update app.listing set published_at = pg_temp.at(1, '10:00') where id in (test.id('ce:item1'), test.id('ce:item2'));
insert into app.listing_photo (listing_id, sort, storage_key, alt, content_type, bytes, status) select test.id('ce:item' || i), 0, 'listing/ce/' || i || '.jpg', 'A sander', 'image/jpeg', 1000, 'ready' from generate_series(1, 2) i;
insert into app.contact_consent (email, brand_id, channel, status, basis) values ('ce-fay@example.test', 'ajar', 'email', 'granted', 'express');
insert into app.text_stop_sync (synced_at) select now() where not exists (select 1 from app.text_stop_sync); update app.text_stop_sync set synced_at = now() where true;
update app.greeting_settings set enabled = true where true;
update app.setting set value = '""' where key = 'invite_mail_address';
create function pg_temp.sold() returns integer language sql stable as $$ select count(*)::int from said where code in ('renter_rent_again', 'member_new_listings', 'game_code_ending') $$;
select pg_temp.go(pg_temp.at(3, '11:00')); select test.eq('without our mailing address nothing that sells goes out', pg_temp.sold(), 0);
update app.setting set value = '"100 Sample Street, Toronto"' where key = 'invite_mail_address';
update app.greeting_settings set enabled = false where true;
select pg_temp.go(pg_temp.at(3, '11:15')); select test.eq('nor with the switch off', pg_temp.sold(), 0);
update app.greeting_settings set enabled = true where true;
select pg_temp.go(pg_temp.at(3, '11:30')); select pg_temp.go(pg_temp.at(3, '11:45'));
select test.eq('a week after the rental: rent again, once, to the one who said yes', (select string_agg(code || ' ' || who || ' ' || (data ->> 'path'), ', ') from said where code in ('renter_rent_again', 'member_new_listings')), 'renter_rent_again ce-fay@example.test /listing/ce-item-1');
select pg_temp.go(pg_temp.at(10, '11:00')); select test.eq('a week later nothing new is near: nothing', pg_temp.n('member_new_listings'), 0);
update app.listing set published_at = pg_temp.at(15, '10:00') where id in (test.id('ce:item1'), test.id('ce:item2'));
select pg_temp.go(pg_temp.at(17, '11:00')); select pg_temp.go(pg_temp.at(17, '11:15')); select test.eq('two new listings near a member: one email', pg_temp.n('member_new_listings', 'ce-fay%'), 1);
insert into app.contact_consent (email, brand_id, channel, status, basis, at) values ('ce-fay@example.test', 'ajar', 'email', 'withdrawn', 'express', now() + interval '1 second');
update app.listing set published_at = pg_temp.at(22, '10:00') where id in (test.id('ce:item1'), test.id('ce:item2'));
select pg_temp.go(pg_temp.at(24, '11:00')); select test.eq('unsubscribed: nothing more', pg_temp.sold(), 2);

-- ---- leads who went quiet, and what staff may write
update app.lead set created_at = now() - interval '5 days' where email like 'ce-%';
update app.lead set status = 'contacted', last_contact_at = now() - interval '3 days', owner_id = test.id('ce:sam') where id in (test.id('ce:l1'), test.id('ce:l3'));
insert into app.contact_consent (email, brand_id, channel, status, basis) values ('ce-lee@example.test', 'ajar', 'email', 'withdrawn', 'express');
select test.eq('the list shows who is quiet, and not who asked us to stop', (select string_agg(x ->> 'email', ',') from jsonb_array_elements(app.door(test.id('ce:sam'), 'aal2', 'staff_read', 'lead_followups', '{}')) x where x ->> 'email' like 'ce-%'), 'ce-ann@example.test');
-- they came back another way: a text, a call, the chat, another form
update app.lead set phone = '+14165550142' where id = test.id('ce:l1');
create function pg_temp.quiet() returns boolean language sql stable as $$ select exists (select 1 from app.lead_followups() where email = 'ce-ann@example.test') $$;
insert into app.phone_thread (id, phone) values (test.id('ce:th'), '+14165550142');
insert into app.phone_message (id, thread_id, direction, at, body) values ('ce-sms', test.id('ce:th'), 'in', now() - interval '4 days', 'Hi');
select test.ok('a text from before our message changes nothing', pg_temp.quiet());
update app.phone_message set at = now() - interval '1 day' where id = 'ce-sms'; select test.ok('a text since then: not asked', not pg_temp.quiet()); delete from app.phone_message where id = 'ce-sms';
insert into app.phone_call (id, thread_id, direction, started_at) values ('ce-call', test.id('ce:th'), 'in', now() - interval '1 day'); select test.ok('a call: not asked', not pg_temp.quiet()); delete from app.phone_call where id = 'ce-call';
insert into app.chat_conversation (id, email) values (test.id('ce:chat'), 'ce-ann@example.test'); insert into app.chat_message (conversation_id, sender, body, at) values (test.id('ce:chat'), 'visitor', 'Still there?', now() - interval '1 day');
select test.ok('the chat: not asked', not pg_temp.quiet()); delete from app.chat_conversation where id = test.id('ce:chat');
insert into app.lead (id, email, source, form, brand_id) values (test.id('ce:l8'), 'ce-ann@example.test', 'website', 'contact', 'ajar'); select test.ok('another form: not asked', not pg_temp.quiet()); delete from app.lead where id = test.id('ce:l8');
select test.ok('quiet again: on the list', pg_temp.quiet());
create temp table asked as select app.door(test.id('ce:sam'), 'aal2', 'staff_do', 'lead_followup_send', jsonb_build_object('ids', test.id('ce:l1') || ',' || test.id('ce:l3'))) as r;
select test.eq('it goes as an offer, with the unsubscribe link', (select r -> 'notices' -> 0 ->> 'marketing' from asked), 'true');
select test.eq('each is asked once', (select (r ->> 'sent') || (app.door(test.id('ce:sam'), 'aal2', 'staff_do', 'lead_followup_send', jsonb_build_object('ids', test.id('ce:l1'))) ->> 'sent') from asked), '10');
select test.throws('an address that is not ours stays out of an email', $$select app.staff_words_check('Write to me at sam@other.example.test')$$, 'Leave out');
select test.throws('and so does another phone number', $$select app.staff_words_check('Call me on 416-555-0199')$$, 'Leave out');
select app.staff_words_check('Write to help@ajar.rent or ce-ann@example.test about AJ-10001: $1,250.00 on Jan 5 2027.', '{ce-ann@example.test}');
select test.ok('our own, theirs, numbers and dates are fine', true);
