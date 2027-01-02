-- Promo codes with rules and the ledger, reward points, the new categories, and tips for the lister.
select test.suite('yp_promos_tips');
update app.setting set value = 'false' where key = 'id_check_on';
update app.setting set value = 'false' where key = 'require_lister_approval';
update app.setting set value = 'false' where key = 'payout_auto';
select test.mk_staff('PtMkt', 'marketing') as mkt \gset
select test.mk_staff('PtSup', 'support') as sup \gset
select app.api('account_register', '{"email": "ptl@example.test", "name": "Pat Lends", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "ptr@example.test", "name": "Poe Rents", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
select (app.api('listing_start', jsonb_build_object('account_id', :'l')) ->> 'id') as lid \gset
select app.api('listing_save', jsonb_build_object('account_id', :'l', 'id', :'lid', 'fields', jsonb_build_object('title', 'Stand-up paddle board with pump', 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good',
  'price_day', '40', 'description', 'Inflatable board with a pump, a paddle and a leash. Fits in a car trunk.')));
insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (:'lid', 'listing/pt/' || replace(:'lid', '-', '') || '.jpg', 'image/jpeg', 1000);
select app.api('listing_submit', jsonb_build_object('account_id', :'l', 'id', :'lid'));
update app.listing set status = 'published', published_at = coalesce(published_at, now()), units = 5, slug = coalesce(slug, 'paddle-board-pt-' || left(replace(id::text, '-', ''), 8)) where id = :'lid';
select slug from app.listing where id = :'lid' \gset
create function pg_temp.pay(p_request uuid, p_intent text) returns jsonb language plpgsql as $$
declare b jsonb; begin
  b := app.api('pay_begin', jsonb_build_object('account_id', (select renter_id from app.rent_request where id = p_request), 'id', p_request, 'token_sha256', encode(sha256(convert_to(p_intent, 'UTF8')), 'hex'), 'use_wallet', 'false'));
  perform app.payreq_attach((b ->> 'payreq_id')::uuid, p_intent);
  return b || app.payreq_settle((b ->> 'payreq_id')::uuid, jsonb_build_object('id', p_intent, 'status', 'succeeded', 'amount', (b ->> 'amount_cents')::bigint, 'amount_received', (b ->> 'amount_cents')::bigint, 'currency', 'cad', 'charge_id', 'ch_' || p_intent,
    'customer_id', 'cus_pt', 'method_id', 'pm_pt', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb));
end $$;
create function pg_temp.lines(p_key text) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(account_code, s), '{}') from (select l.account_code, sum(l.debit_cents - l.credit_cents) s from app.journal j join app.journal_line l on l.journal_id = j.id where j.source_key = p_key group by 1) x $$;

-- codes and rules
select test.throws('Support cannot make codes', format($$select app.door(%L, 'aal2', 'staff_do', 'promo_save', '{"code": "TEST10", "kind": "percent", "value": "10"}')$$, :'sup'), 'role');
select app.door(:'mkt', 'aal2', 'staff_do', 'promo_save', '{"code": "WEEK20", "kind": "percent", "value": "20", "min_days": "3"}');
select app.door(:'mkt', 'aal2', 'staff_do', 'promo_save', '{"code": "BULK5", "kind": "flat", "value": "5", "min_units": "2", "max_uses": "1"}');
select app.door(:'mkt', 'aal2', 'staff_do', 'promo_save', '{"code": "OLDONE", "kind": "percent", "value": "10", "expires": "2020-01-01"}');
select test.throws('a percent above 100 is refused', format($$select app.door(%L, 'aal2', 'staff_do', 'promo_save', '{"code": "BAD200", "kind": "percent", "value": "200"}')$$, :'mkt'), 'percent is 1 to 100');
select test.throws('an expired code says so', format($$select app.api('promo_check', '{"slug": "%s", "start": "%s", "end": "%s", "code": "OLDONE", "account_id": "%s"}')$$, :'slug', pg_temp.d(3), pg_temp.d(6), :'r'), 'expired');
select test.throws('a short rental cannot use a duration code', format($$select app.api('promo_check', '{"slug": "%s", "start": "%s", "end": "%s", "code": "WEEK20", "account_id": "%s"}')$$, :'slug', pg_temp.d(3), pg_temp.d(3), :'r'), '3 days');
select test.throws('a bulk code needs the items', format($$select app.api('promo_check', '{"slug": "%s", "start": "%s", "end": "%s", "code": "BULK5", "account_id": "%s"}')$$, :'slug', pg_temp.d(3), pg_temp.d(3), :'r'), '2 or more');
select test.eq('20% off four days of 40', (app.api('promo_check', jsonb_build_object('slug', :'slug', 'start', pg_temp.d(3), 'end', pg_temp.d(6), 'code', 'week20', 'account_id', :'r')) ->> 'cents')::integer, 3200);

-- a request with a code and a tip: Ajar pays the discount, the lister gets the full share plus the whole tip
select app.api('request_create', jsonb_build_object('slug', :'slug', 'account_id', :'r', 'start', pg_temp.d(3), 'end', pg_temp.d(6), 'promo', 'WEEK20', 'tip_percent', '15')) ->> 'id' as q \gset
select test.ok('the discount and the tip are on the request', (select discount_cents = 3200 and tip_cents = 2400 and promo_code = 'WEEK20' from app.rent_request where id = :'q'));
select test.ok('the total is rental, fee and tax, less the discount, plus the tip', (select total_cents = subtotal_cents + renter_fee_cents + tax_cents - 3200 + 2400 from app.rent_request where id = :'q'));
select test.ok('no fee on the tip: the lister earns the rental less commission, plus the whole tip', (select lister_earnings_cents = subtotal_cents - commission_cents + 2400 from app.rent_request where id = :'q'));
select test.throws('the same code twice is refused', format($$select app.api('promo_check', '{"slug": "%s", "start": "%s", "end": "%s", "code": "WEEK20", "account_id": "%s"}')$$, :'slug', pg_temp.d(10), pg_temp.d(14), :'r'), 'used that code');
select app.api('tip_set', jsonb_build_object('account_id', :'r', 'id', :'q', 'percent', '20'));
select test.eq('changing the tip before paying updates the total', (select tip_cents from app.rent_request where id = :'q'), 3200);
select app.api('tip_set', jsonb_build_object('account_id', :'r', 'id', :'q', 'percent', '15'));
select app.api('request_answer', jsonb_build_object('account_id', :'l', 'id', :'q', 'action', 'accept'));
select test.ok('accepting keeps the discount and the tip', (select discount_cents = 3200 and tip_cents = 2400 from app.rent_request where id = :'q'));
select pg_temp.pay(:'q', 'pi_pt_1');
select id as pay1 from app.payment where reference = (select number from app.rent_request where id = :'q') and kind = 'charge' \gset
select app.api('ledger_sweep');
select pg_temp.lines('pay:' || :'pay1') as j1 \gset
select test.eq('Ajar books the discount to promotions', (:'j1'::jsonb ->> '5020')::bigint, 3200::bigint);
select test.eq('the tip is held for the lister', (:'j1'::jsonb ->> '2200')::bigint, -2400::bigint);
select test.ok('the lister''s share is untouched by the code', (select (:'j1'::jsonb ->> '2000')::bigint = -(lister_earnings_cents - 2400) from app.rent_request where id = :'q'), :'j1');

-- the rental closes: the tip moves to what the lister is owed; points are earned
update app.rent_request set status = 'closed', picked_up_at = now() - interval '2 days', returned_at = now() - interval '1 day', closed_at = now() where id = :'q';
select app.api('ledger_sweep');
select app.api('ledger_sweep');
select test.ok('the tip journal moves it to the lister', pg_temp.lines('tip:' || :'q') = jsonb_build_object('2000', -2400, '2200', 2400) and (select kind from app.journal where source_key = 'tip:' || :'q') = 'tip');
select test.eq('points for each dollar of the rental', (app.api('my_discounts', jsonb_build_object('account_id', :'r')) #>> '{points,balance}')::integer, 160);
select test.throws('not enough points for a credit yet', format($$select app.api('my_discounts', '{"account_id": "%s", "action": "redeem"}')$$, :'r'), '500 points');
update app.setting set value = '100' where key = 'rewards_redeem_points';
select app.api('my_discounts', jsonb_build_object('account_id', :'r', 'action', 'redeem'));
select test.ok('points become wallet credit', exists (select 1 from app.wallet_entry where account_id = :'r' and kind = 'gift' and amount_cents = 500) and (app.reward_points(:'r') ->> 'balance')::integer = 60);
update app.setting set value = '500' where key = 'rewards_redeem_points';

-- a tip after the rental: its own payment, all to the lister, paid out in full
select app.api('tip_set', jsonb_build_object('account_id', :'r', 'id', :'q', 'amount', '10', 'token_sha256', encode(sha256('tip-pt-1'), 'hex'))) as tp \gset
select test.eq('it opens a payment for the tip', (:'tp'::jsonb ->> 'amount_cents')::integer, 1000);
select app.payreq_attach((:'tp'::jsonb ->> 'payreq_id')::uuid, 'pi_pt_tip');
select app.payreq_settle((:'tp'::jsonb ->> 'payreq_id')::uuid, jsonb_build_object('id', 'pi_pt_tip', 'status', 'succeeded', 'amount', 1000, 'amount_received', 1000, 'currency', 'cad', 'charge_id', 'ch_pt_tip',
  'customer_id', 'cus_pt', 'method_id', 'pm_pt', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb));
select test.ok('the tip is paid', (select status = 'paid' and payment_id is not null from app.tip where request_id = :'q'));
select test.eq('the lister is told and the renter gets a receipt', (select string_agg(x ->> 'code', ' ' order by x ->> 'code') from jsonb_array_elements(app.api('tip_notices') -> 'notices') x), 'lister_tip_received renter_balance_paid');
select test.eq('once', jsonb_array_length(app.api('tip_notices') -> 'notices'), 0);
select test.ok('the balance shows it as available', exists (select 1 from jsonb_array_elements(app.lister_balance(:'l') -> 'rows') x where x ->> 'kind' = 'tip' and (x ->> 'earnings_cents')::integer = 1000 and x ->> 'state' = 'available'));
select test.eq('the tips total counts both tips', (app.lister_balance(:'l') ->> 'tips_cents')::integer, 3400);
select app.api('ledger_sweep');
select app.api('ledger_sweep');  -- the move follows the payment on the next sweep
select test.ok('the tip payment and its move to the lister are booked', (select count(*) from app.journal j join app.tip t on j.source_key in ('pay:' || t.payment_id, 'tip:' || t.id) where t.request_id = :'q') = 2);
select app.lister_withdraw(:'l');
select test.ok('the withdrawal pays the tip in full', (select t.payout_id is not null and o.amount_cents = 1000 from app.tip t join app.payout o on o.id = t.payout_id where t.request_id = :'q'));
update app.rent_request set returned_at = now() - interval '30 days' where id = :'q';
select test.throws('a tip long after the return is refused', format($$select app.api('tip_set', '{"account_id": "%s", "id": "%s", "amount": "5", "token_sha256": "%s"}')$$, :'r', :'q', encode(sha256('tip-pt-2'), 'hex')), 'within 14 days');

-- new categories with their attributes
select test.ok('the new industries are categories', (select count(*) from app.category where id in ('equipment-hire', 'vehicles-trailers', 'boats-watercraft', 'adventure-sports')) = 4
  and exists (select 1 from app.category_attribute where category_id = 'boats-watercraft' and key = 'life_jackets'));

-- REQ-132: a greeting on every holiday. Fixed days in 2027, so nothing here depends on the day of the run.
select test.eq('without our mailing address nothing opens', app.api('greeting_open') ->> 'state', 'no mailing address');
update app.setting set value = '"1 Test Street, Toronto"' where key = 'invite_mail_address';
select test.ok('with it the day is looked at', app.api('greeting_open') ->> 'state' <> 'no mailing address');
update app.setting set value = '"2 Test Street, Toronto"' where key = 'invite_mail_address';
select test.eq('an address changed in Settings is in the next email', app.api('greeting_open') ->> 'address', '2 Test Street, Toronto');
delete from app.greeting_run;
create function pg_temp.member(p_name text) returns uuid language plpgsql as $$
declare v uuid := (app.api('account_register', jsonb_build_object('email', p_name || '-greet@example.test', 'name', p_name || ' Greets', 'password_hash', 'x')) ->> 'id')::uuid; begin
  update app.account set email_verified_at = now() where id = v;
  insert into app.contact_consent (email, brand_id, channel, status, basis, at) values (p_name || '-greet@example.test', 'ajar', 'email', 'granted', 'express', '2026-01-01');
  return v;
end $$;
select pg_temp.member('gina') as g \gset
select pg_temp.member('owes') as owes, pg_temp.member('claims') as claims, pg_temp.member('left') as gone, pg_temp.member('works') as works, pg_temp.member('back') as back \gset
-- a member who only has the account and never said yes is not written to
select app.api('account_register', '{"email": "silent-greet@example.test", "name": "Sil Ent", "password_hash": "x"}') ->> 'id' as silent \gset
update app.account set email_verified_at = now() where id = :'silent';
insert into app.lister_fee_due (lister_id, rent_request_id, amount_cents) values (:'owes', :'q', 500);
update app.rent_request set renter_id = :'claims', status = 'disputed' where id = :'q';
select app.api('unsubscribe', '{"email": "left-greet@example.test"}');
insert into app.staff (id, email, name, role) values (gen_random_uuid(), 'works-greet@example.test', 'Works Here', 'support');
select app.api('unsubscribe', '{"email": "back-greet@example.test"}');
select app.api('profile_update', jsonb_build_object('account_id', :'back', 'name', 'Bea Back', 'marketing_email', 'true'));
select test.eq('greetings are on (0251)', (select enabled from app.greeting_settings), true);
-- a text STOP also stops marketing email (REQ-132): until the hub sent the list, no greeting
select test.eq('greetings wait for the STOP list', app.greeting_open('2027-05-24 11:00 America/Toronto'), 'waiting for the STOP list');
select pg_temp.member('stopmember') as stopm \gset
update app.account set phone = '+14165550151' where id = :'stopm';
insert into app.lead (name, email, phone, source, form) values ('Lee Lead', 'stoplead-greet@example.test', '+14165550152', 'test', 'contact');
select app.api('text_stops_set', '{"numbers": ["+14165550151", "+14165550152"]}');
select test.ok('a member and a lead who texted STOP get no marketing email', not app.email_may_send('StopMember-greet@example.test ', 'marketing') and not app.email_may_send('stoplead-greet@example.test', 'marketing'));
select test.ok('email about a rental still goes', app.email_may_send('stopmember-greet@example.test', 'transactional'));
select app.greeting_open('2027-05-24 11:00 America/Toronto');
select test.eq('greeted: who said yes, not who owes, disputes, left, works here or never said yes', (select string_agg(email, ' ' order by email) from app.greeting_send where not partner), 'back-greet@example.test gina-greet@example.test');
select app.greeting_next(20, '2027-05-24 11:01 America/Toronto') as sent \gset
select test.ok('points are on the profile', (app.reward_points(:'g') ->> 'balance')::integer = 100 and (select bool_and((x ->> 'points')::integer = 100) from jsonb_array_elements(:'sent') x where not (x ->> 'partner')::boolean));
-- listers we work with get the words of the day (0299): no points and no code
select test.ok('a lister is greeted without a gift', (select count(*) > 0 and bool_and((x ->> 'points')::integer = 0 and x -> 'offer' = '{}') from jsonb_array_elements(:'sent') x where (x ->> 'partner')::boolean));
select app.greeting_next(20, '2027-05-24 11:02 America/Toronto');
select test.ok('once, and they are not counted as earned', (select count(*) from app.reward_gift where account_id = :'g') = 1 and app.greeting_points('gina-greet@example.test', 100, (select key from app.reward_gift where account_id = :'g'), 'again') = 0 and (app.reward_points(:'g') ->> 'earned')::integer = 0);
-- the code is a real one: from its first day, 5% with a cap, once for each person, one code on a rental
select 'VICTORIADAYGIFT27' as gc \gset
create function pg_temp.check(p_account uuid, p_code text, p_slug text) returns jsonb language sql as $$ select app.api('promo_check', jsonb_build_object('slug', p_slug, 'start', pg_temp.d(40), 'end', pg_temp.d(43), 'code', p_code, 'account_id', p_account)) $$;
select test.throws('the code does not work before its holiday', format($$select pg_temp.check(%L, %L, %L)$$, :'g', :'gc', :'slug'), 'works from');
update app.promo_code set starts_at = now() - interval '1 hour', expires_at = now() + interval '14 days' where code = :'gc';
select test.eq('5% of four days of 40', (pg_temp.check(:'g', :'gc', :'slug') ->> 'cents')::integer, 800);
update app.promo_code set max_off_cents = 500 where code = :'gc';
select test.eq('never more than the cap', (pg_temp.check(:'g', :'gc', :'slug') ->> 'cents')::integer, 500);
select app.api('request_create', jsonb_build_object('slug', :'slug', 'account_id', :'g', 'start', pg_temp.d(40), 'end', pg_temp.d(43), 'promo', :'gc')) ->> 'id' as gq \gset
select test.ok('the capped amount is on the rental', (select discount_cents = 500 and promo_code = :'gc' from app.rent_request where id = :'gq'));
select test.throws('a second use is refused', format($$select app.api('request_create', jsonb_build_object('slug', %L, 'account_id', %L, 'start', pg_temp.d(50), 'end', pg_temp.d(53), 'promo', %L))$$, :'slug', :'g', :'gc'), 'used that code');
select test.throws('two codes on one rental are refused', format($$select pg_temp.check(%L, 'VICTORIADAYGIFT27 WEEK20', %L)$$, :'back', :'slug'), 'not valid');
-- the email limit of the day keeps half its room for the emails about rentals
update app.greeting_run set on_date = (now() at time zone 'America/Toronto')::date;
select test.eq('people still wait', (select count(*) from jsonb_array_elements(app.api('greeting_next', '{"limit": 200}')) x where not (x ->> 'partner')::boolean), 2::bigint);
update app.setting set value = '0' where key = 'email_ses_daily_cap';
select test.eq('no room, no greeting', app.api('greeting_next'), '[]'::jsonb);
update app.setting set value = '200' where key = 'email_ses_daily_cap';
select test.throws('Marketing reads the greetings and cannot change them', format($$select app.door(%L, 'aal2', 'admin_do', 'greeting_save', '{"points": 5}')$$, :'mkt'), 'administrators');
select test.ok('and sees the list', jsonb_array_length(app.door(:'mkt', 'aal2', 'staff_read', 'greetings') -> 'rows') = 25);
update app.setting set value = '""' where key = 'invite_mail_address';
select test.eq('the address taken away stops what still waits', app.api('greeting_next'), '[]'::jsonb);
-- a greeting held back never leaves after its day: at night, and also with no address; other emails wait as before
create function pg_temp.held(p_at timestamptz) returns void language sql as $$
  insert into app.notification_outbox (to_address, subject, html, body_text, category, template, unsubscribe_url, created_at)
  select 'held-greet@example.test', x, 'x', 'x', 'marketing', x, 'https://example.test/u', p_at from unnest(array['holiday_greeting', 'renter_finish_request']) x $$;
create function pg_temp.held_now() returns text language sql as $$ select string_agg(template || ' ' || status, ', ' order by template, created_at) from app.notification_outbox where to_address = 'held-greet@example.test' $$;
select pg_temp.held('2027-05-24 17:00 America/Toronto');
select app.greeting_open('2027-05-24 20:00 America/Toronto');
select test.eq('the evening of its day it may still go', pg_temp.held_now(), 'holiday_greeting queued, renter_finish_request queued');
select app.greeting_open('2027-05-25 00:01 America/Toronto');
select test.eq('after midnight it is stopped, and only it', pg_temp.held_now(), 'holiday_greeting suppressed, renter_finish_request queued');
delete from app.notification_outbox where to_address = 'held-greet@example.test';
select pg_temp.held('2026-01-01 17:00 America/Toronto');
select app.api('greeting_open');
select test.ok('stopped without a mailing address too, and nothing opens', pg_temp.held_now() = 'holiday_greeting suppressed, renter_finish_request queued' and not exists (select 1 from app.greeting_run where on_date <> (now() at time zone 'America/Toronto')::date));
delete from app.notification_outbox where to_address = 'held-greet@example.test';
-- a deleted account leaves the list of who was greeted (0251)
select app.account_erase(:'back');
select test.eq('deleted: gone from the greetings, and only that person', (select string_agg(email, ' ' order by email) from app.greeting_send where not partner), 'gina-greet@example.test');
insert into app.notification_outbox (template, to_address, category, subject, html, body_text) values ('account_birthday_credit', 'stopmember-greet@example.test', 'transactional', 'STOP birthday', 'x', 'x');
select test.eq('the birthday credit email is held too', (select status from app.notification_outbox where subject = 'STOP birthday'), 'suppressed');
select app.api('text_stops_set', '{"numbers": []}');
select test.ok('START ends it', app.email_may_send('stopmember-greet@example.test', 'marketing'));
delete from app.greeting_run;
