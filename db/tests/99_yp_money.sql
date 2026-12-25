-- YP-30 reports, YP-31 monthly payments, YP-32 pay at pickup, YP-33 the renter wallet.
select test.suite('yp_money');
update app.setting set value = 'false' where key = 'id_check_on';  -- ID checks have their own suite (99_yp_ids)
update app.setting set value = 'false' where key = 'require_lister_approval';
update app.setting set value = 'false' where key = 'payout_auto';
select app.api('account_register', '{"email": "ymlister@example.test", "name": "Yara Money", "password_hash": "x"}') ->> 'id' as ml \gset
select app.api('account_register', '{"email": "ymrenter@example.test", "name": "Theo Wallet", "password_hash": "x"}') ->> 'id' as mr \gset
update app.account set email_verified_at = now() where id in (:'ml', :'mr');
select test.mk_staff('YmFin', 'finance') as fin \gset
select test.mk_staff('YmAdm', 'admin') as adm \gset
select test.mk_staff('YmSup', 'support') as sup \gset
select test.mk_staff('YmMkt', 'marketing') as mkt \gset
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
create function pg_temp.rental(p_lister uuid, p_renter uuid, p_title text, p_price text, p_from integer, p_to integer) returns uuid language plpgsql as $$
declare v uuid; s text; q uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_lister)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_lister, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'music-gear', 'place_id', 'toronto', 'condition', 'good', 'price_day', p_price, 'description', 'Clean, complete and ready to use for a gig or a long stretch of practice.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/ym/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  s := app.api('listing_submit', jsonb_build_object('account_id', p_lister, 'id', v)) ->> 'slug';
  q := (app.api('request_create', jsonb_build_object('slug', s, 'account_id', p_renter, 'start', pg_temp.d(p_from), 'end', pg_temp.d(p_to))) ->> 'id')::uuid;
  perform app.api('request_answer', jsonb_build_object('account_id', p_lister, 'id', q, 'action', 'accept'));
  return q;
end $$;
create function pg_temp.pay(p_request uuid, p_renter uuid, p_intent text, p_more jsonb default '{}') returns jsonb language plpgsql as $$
declare b jsonb; begin
  b := app.api('pay_begin', jsonb_build_object('account_id', p_renter, 'id', p_request, 'token_sha256', encode(sha256(convert_to(p_intent, 'UTF8')), 'hex')) || p_more);
  perform app.payreq_attach((b ->> 'payreq_id')::uuid, p_intent);
  return b || app.payreq_settle((b ->> 'payreq_id')::uuid, jsonb_build_object('id', p_intent, 'status', 'succeeded', 'amount', (b ->> 'amount_cents')::bigint, 'amount_received', (b ->> 'amount_cents')::bigint, 'currency', 'cad', 'charge_id', case when b ->> 'kind' = 'charge' then 'ch_' || p_intent end,
    'customer_id', 'cus_ym', 'method_id', 'pm_ym', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb));
end $$;

-- YP-33: Finance gives credit; the limit; the renter spends it at checkout, the card pays at least a dollar
select test.throws('Support cannot give wallet credit', format($$select app.door(%L, 'aal2', 'staff_do', 'wallet_credit', '{"email": "ymrenter@example.test", "amount": "20", "note": "Sorry for the late pickup"}')$$, :'sup'), 'role');
select test.throws('a credit needs a reason', format($$select app.door(%L, 'aal2', 'staff_do', 'wallet_credit', '{"email": "ymrenter@example.test", "amount": "20", "note": "x"}')$$, :'fin'), 'reason');
select test.throws('large credit is for an Admin', format($$select app.door(%L, 'aal2', 'staff_do', 'wallet_credit', '{"email": "ymrenter@example.test", "amount": "500", "note": "Make good for a broken item"}')$$, :'fin'), 'Admin');
select test.throws('a correction cannot take the wallet below zero', format($$select app.door(%L, 'aal2', 'staff_do', 'wallet_credit', '{"email": "ymrenter@example.test", "amount": "-5", "kind": "adjust", "note": "Correction of a mistake"}')$$, :'fin'), 'below zero');
select test.eq('Finance gives credit and the renter is emailed', app.door(:'fin', 'aal2', 'staff_do', 'wallet_credit', '{"email": "ymrenter@example.test", "amount": "20", "kind": "gift", "note": "Welcome credit for your first rental"}') #>> '{notices,0,code}', 'renter_wallet_credit');
select test.eq('the balance shows on the account', (app.api('wallet', jsonb_build_object('account_id', :'mr')) ->> 'balance_cents')::bigint, 2000::bigint);
select pg_temp.rental(:'ml', :'mr', 'Bass amp 300 watt', '10', 2, 2) as r1 \gset
select pg_temp.pay(:'r1', :'mr', 'pi_ym_r1') as p1 \gset
select test.eq('the card pays what the wallet leaves, and at least a dollar', (:'p1'::jsonb ->> 'amount_cents')::bigint, greatest((select total_cents from app.rent_request where id = :'r1') - 2000, 100)::bigint);
select test.ok('the rental is booked and the credit is spent', (select status = 'confirmed' and wallet_cents = (:'p1'::jsonb ->> 'wallet_cents')::bigint from app.rent_request where id = :'r1')
  and app.wallet_balance(:'mr') = 2000 - (:'p1'::jsonb ->> 'wallet_cents')::bigint);
select app.api('tick_money') as tm1 \gset
select test.ok('the receipt names the wallet credit', (select (n #>> '{data,wallet_cents}')::bigint > 0 from jsonb_array_elements(:'tm1'::jsonb -> 'notices') n where n ->> 'code' = 'renter_payment_receipt' and n #>> '{data,id}' = :'r1'));
select app.api('rental_cancel', jsonb_build_object('account_id', :'ml', 'id', :'r1', 'reason', 'The amp broke during a gig')) as c1 \gset
select test.eq('a rental cancelled before pickup gives the credit back', app.wallet_balance(:'mr'), 2000::bigint);
select test.ok('and the renter hears about it at the next tick', exists (select 1 from jsonb_array_elements(app.api('tick_money') -> 'notices') n where n ->> 'code' = 'renter_wallet_credit' and n #>> '{data,kind}' = 'returned'));
-- refunds to the wallet when the renter chose it
select app.api('wallet_pref', jsonb_build_object('account_id', :'mr', 'refund_to', 'wallet'));
select pg_temp.rental(:'ml', :'mr', 'Drum kit five piece', '30', 3, 3) as r2 \gset
select pg_temp.pay(:'r2', :'mr', 'pi_ym_r2', '{"use_wallet": false}') as p2 \gset
select test.eq('the renter may keep the credit for later', (:'p2'::jsonb ->> 'wallet_cents')::bigint, 0::bigint);
insert into app.refund_ask (request_id, payment_id, amount_cents, reason, status) select id, payment_id, 1000, 'Part refund for a missing cymbal', 'approved' from app.rent_request where id = :'r2';
select test.ok('a refund for a wallet member becomes credit at once', (select status = 'done' and refund_id like 'wallet:%' from app.refund_ask where request_id = :'r2') and app.wallet_balance(:'mr') = 3000);
do $$ declare y app.payment; k app.refund_ask; begin
  select * into k from app.refund_ask where refund_id like 'wallet:%' order by created_at desc limit 1; select * into y from app.payment where id = k.payment_id;
  perform app.refund_event(jsonb_build_object('refund_id', 're_after_wallet', 'status', 'succeeded', 'amount', 100, 'intent_id', y.intent_id)); end $$;
select test.eq('a card refund after a wallet refund counts both (0162)', (select y.refunded_cents from app.payment y join app.payment r on r.parent_id = y.id where r.refund_id = 're_after_wallet'), (select sum(k.amount_cents) + 100 from app.refund_ask k join app.payment r on r.parent_id = k.payment_id where r.refund_id = 're_after_wallet' and k.refund_id like 'wallet:%'));
select test.eq('and counts as refunded on the payment', (select refunded_cents from app.payment where id = (select payment_id from app.rent_request where id = :'r2')), 1000::bigint);

-- YP-31: monthly payments on a long rental
select pg_temp.rental(:'ml', :'mr', 'Upright piano for a season', '5', 1, 50) as r3 \gset
select pg_temp.rental(:'ml', :'mr', 'Mic stand for a weekend', '5', 4, 5) as r4 \gset
select test.throws('a short rental is paid in full', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s", "plan": "monthly"}')$$, :'mr', :'r4', repeat('d', 64)), 'Monthly payments are for rentals');
select pg_temp.pay(:'r3', :'mr', 'pi_ym_r3', '{"plan": "monthly", "use_wallet": false}') as p3 \gset
select test.ok('the first month is paid today and the rest is a schedule', (select count(*) = 2 and sum(amount_cents) = (select total_cents from app.rent_request where id = :'r3') and min(status) filter (where seq = 1) = 'paid' from app.instalment where rent_request_id = :'r3'));
select test.eq('the rental is booked on the first payment', (select status || '/' || payment_plan from app.rent_request where id = :'r3'), 'confirmed/monthly');
update app.instalment set due_on = (now() at time zone 'America/Toronto')::date where rent_request_id = :'r3' and seq = 2;
select app.api('tick_money') as tm3 \gset
select test.ok('the renter is reminded and the payment is listed with the card on file', exists (select 1 from jsonb_array_elements(:'tm3'::jsonb -> 'notices') n where n ->> 'code' = 'renter_instalment_soon')
  and exists (select 1 from jsonb_array_elements(:'tm3'::jsonb -> 'instalments') i where (i ->> 'seq')::integer = 2 and i ->> 'method_id' = 'pm_ym'));
select id as i2 from app.instalment where rent_request_id = :'r3' and seq = 2 \gset
select test.eq('a decline tells the renter (urgent, so a text too)', app.api('instalment_result', jsonb_build_object('id', :'i2', 'error', 'card_declined')) #>> '{notices,0,code}', 'renter_instalment_failed');
select test.ok('the urgent list names it', app.setting('texts_urgent_codes') ? 'renter_instalment_failed');
select test.eq('it waits before the next try', (select count(*) from jsonb_array_elements(app.api('tick_money') -> 'instalments') i where i ->> 'id' = :'i2'), 0::bigint);
update app.instalment set tries = 2 where id = :'i2';
select app.api('instalment_result', jsonb_build_object('id', :'i2', 'error', 'card_declined')) as f3 \gset
select test.ok('the last try tells Finance and leaves them a to do', (select count(*) = 2 from jsonb_array_elements(:'f3'::jsonb -> 'notices')) and exists (select 1 from app.todo where subject = 'instalment:' || :'i2' and role = 'finance'));
select app.payment_record(jsonb_build_object('reference', (select number from app.rent_request where id = :'r3'), 'party_id', :'mr', 'kind', 'charge', 'off_session', true, 'intent', jsonb_build_object('id', 'pi_ym_i3', 'status', 'succeeded', 'amount', 100, 'amount_received', 100, 'currency', 'cad', 'charge_id', 'ch_ym_i3'))) as py \gset
select test.eq('Finance takes a payment by card later and it is marked paid', app.api('instalment_result', jsonb_build_object('id', :'i2', 'payment_id', :'py')) #>> '{notices,0,code}', 'renter_instalment_paid');
insert into app.instalment (rent_request_id, seq, due_on, amount_cents) values (:'r3', 3, '2099-01-01', 100);
select app.api('rental_cancel', jsonb_build_object('account_id', :'ml', 'id', :'r3', 'reason', 'The piano needs repairs first')) as c3 \gset
select test.eq('a cancelled rental drops the payments still to come', (select count(*) from app.instalment where rent_request_id = :'r3' and status in ('due', 'failed')), 0::bigint);

-- YP-32: pay at pickup
select test.throws('pay at pickup is the lister''s choice', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s", "plan": "pickup"}')$$, :'mr', :'r4', repeat('e', 64)), 'online only');
select test.throws('only the lister sets it', format($$select app.api('listing_pay_options', '{"account_id": "%s", "id": "%s", "pay_at_pickup": true}')$$, :'mr', (select listing_id from app.rent_request where id = :'r4')), 'not found');
select app.api('listing_pay_options', jsonb_build_object('account_id', :'ml', 'id', (select listing_id from app.rent_request where id = :'r4'), 'pay_at_pickup', true));
select test.ok('the rental page offers it', (app.api('rental_money', jsonb_build_object('account_id', :'mr', 'id', :'r4')) ->> 'pickup')::boolean);
select pg_temp.pay(:'r4', :'mr', 'seti_ym_r4', '{"plan": "pickup"}') as p4 \gset
select test.ok('the renter saves a card (nothing charged) and the rental is booked', :'p4'::jsonb ->> 'kind' = 'setup' and (:'p4'::jsonb ->> 'amount_cents')::bigint = 0
  and (select status = 'confirmed' and payment_plan = 'pickup' and paid_at is null from app.rent_request where id = :'r4'));
select app.api('tick_money') as tm4 \gset
select test.ok('both sides hear it is booked, to pay at pickup', (select count(*) = 2 from jsonb_array_elements(:'tm4'::jsonb -> 'notices') n where n ->> 'code' in ('renter_booked_pay_pickup', 'lister_booked_pay_pickup') and n #>> '{data,id}' = :'r4'));
select test.throws('the renter cannot confirm the cash', format($$select app.api('cash_received', '{"account_id": "%s", "id": "%s"}')$$, :'mr', :'r4'), 'not found');
select test.eq('the lister confirms the cash and the renter gets a receipt', app.api('cash_received', jsonb_build_object('account_id', :'ml', 'id', :'r4')) #>> '{notices,0,code}', 'renter_cash_receipt');
select test.ok('Ajar''s share is owed by the lister', (select amount_cents = (select renter_fee_cents + tax_cents + commission_cents from app.rent_request where id = :'r4') from app.lister_fee_due where rent_request_id = :'r4'));
select test.throws('only once', format($$select app.api('cash_received', '{"account_id": "%s", "id": "%s"}')$$, :'ml', :'r4'), 'already');
select test.ok('the balance shows the fee owed', (app.lister_balance(:'ml') ->> 'fees_owed_cents')::bigint > 0);
-- the drum kit closes: the withdrawal nets the cash fee off
update app.rent_request set status = 'closed', closed_at = now() where id = :'r2';
update app.setting set value = '0' where key in ('payout_min_cents', 'payout_min_days');
select app.api('withdraw', jsonb_build_object('account_id', :'ml')) as w \gset
select test.eq('the withdrawal is the earnings less the cash fee', (:'w'::jsonb ->> 'amount_cents')::bigint,
  (select lister_earnings_cents from app.rent_request where id = :'r2') - (select amount_cents from app.lister_fee_due where rent_request_id = :'r4'));
select test.ok('and the fee is settled with it', (select settled_at is not null and payout_id is not null from app.lister_fee_due where rent_request_id = :'r4'));

-- YP-30: reports
select test.throws('Trust and Safety does not read reports', format($$select app.door(%L, 'aal2', 'staff_read', 'reports', '{}')$$, (select test.mk_staff('YmTs', 'trust_safety'))), 'role');
select test.ok('the sales report counts paid rentals and the money', (app.door(:'fin', 'aal2', 'staff_read', 'reports', '{"report": "sales"}') #>> '{totals,rentals}')::integer >= 1
  and (app.door(:'fin', 'aal2', 'staff_read', 'reports', '{"report": "sales"}') #>> '{totals,refund_cents}')::bigint >= 1000);
select test.ok('the listings report has the four lists', (select app.door(:'mkt', 'aal2', 'staff_read', 'reports', '{"report": "listings"}') ?& array['top', 'idle', 'refunded', 'saved']));
select test.ok('the lister report has the lister', exists (select 1 from jsonb_array_elements(app.door(:'adm', 'aal2', 'staff_read', 'reports', '{"report": "listers"}') -> 'rows') x where x ->> 'name' = 'Yara Money'));
select test.ok('the user report shows the wallet', exists (select 1 from jsonb_array_elements(app.door(:'adm', 'aal2', 'staff_read', 'reports', '{"report": "users"}') -> 'rows') x where x ->> 'name' = 'Theo Wallet' and (x ->> 'wallet_cents')::bigint = app.wallet_balance(:'mr') and app.wallet_balance(:'mr') > 3000));
select test.ok('the inventory report reads by category', jsonb_array_length(app.door(:'adm', 'aal2', 'staff_read', 'reports', '{"report": "inventory"}') -> 'by_category') > 0);
select test.throws('a period is checked', format($$select app.door(%L, 'aal2', 'staff_read', 'reports', '{"from": "2026-05-01", "to": "2026-01-01"}')$$, :'adm'), 'after the end');
