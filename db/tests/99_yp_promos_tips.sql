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
select test.eq('the lister is told once', jsonb_array_length(app.api('tip_notices') -> 'notices'), 1);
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
