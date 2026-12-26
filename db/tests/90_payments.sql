-- R2 payments: a paid link books the rental; the deposit hold lists; the lister's balance and the withdrawal rules
-- (YP-07); refunds above the limit need an Admin; each side still sees only its own money.
select test.suite('payments');
update app.setting set value = 'false' where key = 'id_check_on';  -- ID checks have their own suite (99_yp_ids)
update app.setting set value = 'false' where key = 'require_lister_approval';
update app.setting set value = 'false' where key = 'payout_auto';
select app.api('account_register', '{"email": "paylister@example.test", "name": "Lia Lister", "password_hash": "x"}') ->> 'id' as lister \gset
select app.api('account_register', '{"email": "payrenter@example.test", "name": "Rob Renter", "password_hash": "x"}') ->> 'id' as renter \gset
update app.account set email_verified_at = now() where id in (:'lister', :'renter');
update app.category set deposit_cents = 5000, commission_bps = 1000 where id = 'music-gear';
select test.mk_staff('Fern', 'finance') as fin \gset
select test.mk_staff('Abe', 'admin') as adm \gset
select test.mk_staff('Sue', 'support') as sup \gset
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
create function pg_temp.rental(p_lister uuid, p_renter uuid, p_title text, p_price text, p_day integer) returns uuid language plpgsql as $$
declare v uuid; s text; q uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_lister)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_lister, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'music-gear', 'place_id', 'toronto', 'condition', 'good', 'price_day', p_price, 'description', 'Clean, complete and ready to use for a gig or a week of practice.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/pay/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  s := app.api('listing_submit', jsonb_build_object('account_id', p_lister, 'id', v)) ->> 'slug';
  q := (app.api('request_create', jsonb_build_object('slug', s, 'account_id', p_renter, 'start', pg_temp.d(p_day), 'end', pg_temp.d(p_day))) ->> 'id')::uuid;
  perform app.api('request_answer', jsonb_build_object('account_id', p_lister, 'id', q, 'action', 'accept'));
  return q;
end $$;
-- what the server does with the provider, here by hand: a link, its intent, the settled payment
create function pg_temp.pay(p_request uuid, p_renter uuid, p_intent text) returns jsonb language plpgsql as $$
declare b jsonb; begin
  b := app.api('pay_begin', jsonb_build_object('account_id', p_renter, 'id', p_request, 'token_sha256', encode(sha256(convert_to(p_intent, 'UTF8')), 'hex')));
  perform app.payreq_attach((b ->> 'payreq_id')::uuid, p_intent);
  return app.payreq_settle((b ->> 'payreq_id')::uuid, jsonb_build_object('id', p_intent, 'status', 'succeeded', 'amount', (b ->> 'amount_cents')::bigint, 'amount_received', (b ->> 'amount_cents')::bigint, 'currency', 'cad', 'charge_id', 'ch_' || p_intent,
    'customer_id', 'cus_test_1', 'method_id', 'pm_test_1', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb));
end $$;

select pg_temp.rental(:'lister', :'renter', 'Stage piano 88 keys', '100', 0) as r1 \gset
select test.throws('only the renter pays', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s"}')$$, :'lister', :'r1', repeat('a', 64)), 'not found');
select app.api('pay_begin', jsonb_build_object('account_id', :'renter', 'id', :'r1', 'token_sha256', repeat('b', 64))) as b0 \gset
select test.eq('the link is for the whole amount: rental, fee and tax', (:'b0'::jsonb ->> 'amount_cents')::integer, 10000 + 1000 + 130);
select test.ok('the pay page reads the rental by the link, with no contact details', (app.api('pay_view', jsonb_build_object('token_sha256', repeat('b', 64))) ->> 'total_cents')::integer = 11130
  and app.api('pay_view', jsonb_build_object('token_sha256', repeat('b', 64)))::text !~ 'example\.test');
select pg_temp.pay(:'r1', :'renter', 'pi_test_r1') as s1 \gset
select test.eq('starting again closes the older link', (select status from app.payment_request where token_sha256 = repeat('b', 64)), 'canceled');
select test.ok('a paid link books the rental at once', (:'s1'::jsonb ->> 'ok')::boolean and (select status = 'confirmed' and paid_at is not null and payment_mode = 'card' and payment_id is not null from app.rent_request where id = :'r1'));
select test.ok('the to-do to confirm by hand is closed', not exists (select 1 from app.todo where subject = 'request:' || :'r1' and done_at is null));
select test.throws('a paid rental cannot be paid twice', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s"}')$$, :'renter', :'r1', repeat('c', 64)), 'already paid');
select test.eq('the card is kept on file for the deposit hold, without its number', (select card_brand || ' ' || card_last4 from app.payment_customer where party_id = :'renter'), 'visa 4242');
select app.api('tick_money') as tm \gset
select test.ok('the tick sends the receipt and tells the lister, once', (select count(*) from jsonb_array_elements(:'tm'::jsonb -> 'notices') n where n ->> 'code' in ('renter_payment_receipt', 'lister_booking_confirmed')) = 2
  and jsonb_array_length(app.api('tick_money') -> 'notices') = 0);
select test.ok('the receipt carries the renter side only, the lister notice the lister side only', (select not (n -> 'data') ? 'lister_earnings_cents' from jsonb_array_elements(:'tm'::jsonb -> 'notices') n where n ->> 'code' = 'renter_payment_receipt')
  and (select not (n -> 'data') ? 'total_cents' from jsonb_array_elements(:'tm'::jsonb -> 'notices') n where n ->> 'code' = 'lister_booking_confirmed'));

-- the deposit hold: listed for the pickup day from the set hour, then recorded or flagged
update app.setting set value = '0' where key = 'deposit_hold_hour';
select test.ok('the hold for today''s pickup is listed with the card on file', (app.api('tick_money') #>> '{holds,0,number}') = (select number from app.rent_request where id = :'r1') and (app.api('tick_money') #>> '{holds,0,amount_cents}')::integer = 5000);
select app.api('deposit_result', jsonb_build_object('id', :'r1', 'error', 'Your card has insufficient funds.')) as dr \gset
select test.ok('a hold the bank refuses tells the renter and gives Trust and Safety a to-do', :'dr'::jsonb #>> '{notice,code}' = 'renter_deposit_declined' and exists (select 1 from app.todo where subject = 'deposit:' || :'r1' and role = 'trust_safety'));
select test.eq('and is not tried again for three hours', jsonb_array_length(app.api('tick_money') -> 'holds'), 0);
select app.payment_record(jsonb_build_object('reference', (select number from app.rent_request where id = :'r1'), 'party_id', :'renter', 'kind', 'hold', 'off_session', true, 'intent', '{"id": "pi_hold_r1", "status": "requires_capture", "amount": 5000, "currency": "cad"}'::jsonb)) as hold \gset
select app.api('deposit_result', jsonb_build_object('id', :'r1', 'payment_id', :'hold'));
select test.throws('the deposit is released only after the return', format($$select app.door(%L, 'aal2', 'staff_do', 'deposit_release', '{"id": "%s"}')$$, :'fin', :'r1'), 'after the item is returned');
select test.throws('releasing a deposit is for Finance and Admin', format($$select app.door(%L, 'aal2', 'staff_do', 'deposit_release', '{"id": "%s"}')$$, :'sup', :'r1'), 'role cannot');

-- the lister's balance: pending, then available when the rental closes
select test.eq('paid and not finished: pending', (app.api('balance', jsonb_build_object('account_id', :'lister')) ->> 'pending_cents') || '/' || (app.api('balance', jsonb_build_object('account_id', :'lister')) ->> 'available_cents'), '9000/0');
select app.api('request_mark', jsonb_build_object('account_id', :'lister', 'id', :'r1', 'what', 'picked_up'));
select app.api('request_mark', jsonb_build_object('account_id', :'lister', 'id', :'r1', 'what', 'returned'));
select test.eq('Finance may release the hold once it is back', app.door(:'fin', 'aal2', 'staff_do', 'deposit_release', jsonb_build_object('id', :'r1')) ->> 'intent_id', 'pi_hold_r1');
update app.rent_request set returned_at = now() - interval '3 days' where id = :'r1';
select app.api('tick_rentals');
select test.eq('after the return window: available', (app.api('balance', jsonb_build_object('account_id', :'lister')) ->> 'pending_cents') || '/' || (app.api('balance', jsonb_build_object('account_id', :'lister')) ->> 'available_cents'), '0/9000');
select test.eq('a closed rental lists its hold to give back', app.api('tick_money') #>> '{releases,0,intent_id}', 'pi_hold_r1');
select test.ok('the balance never shows the renter fee', app.api('balance', jsonb_build_object('account_id', :'lister'))::text !~ 'renter_fee|total_cents|tax_cents');

-- YP-07 the withdrawal rules
update app.setting set value = '10000' where key = 'payout_min_cents';
select test.throws('below the smallest withdrawal is refused with the reason', format($$select app.api('withdraw', '{"account_id": "%s"}')$$, :'lister'), 'smallest withdrawal is \$100.00');
update app.setting set value = '5000' where key = 'payout_min_cents';
select app.api('withdraw', jsonb_build_object('account_id', :'lister')) as w1 \gset
select test.ok('a withdrawal makes one payout for the rental, waiting for the payout account', (:'w1'::jsonb ->> 'payouts')::integer = 1 and not (:'w1'::jsonb ->> 'account_ready')::boolean
  and (select amount_cents = 9000 and status = 'pending' from app.payout where party_id = :'lister'));
select test.eq('available moves to withdrawn', (app.api('balance', jsonb_build_object('account_id', :'lister')) ->> 'available_cents') || '/' || (app.api('balance', jsonb_build_object('account_id', :'lister')) ->> 'withdrawn_cents'), '0/9000');
select test.throws('nothing left to withdraw', format($$select app.api('withdraw', '{"account_id": "%s"}')$$, :'lister'), 'nothing to withdraw');
select test.eq('no payout is sent before the payout account can be paid', jsonb_array_length(app.payout_claim(20)), 0);
select app.connect_account_sync(jsonb_build_object('account_id', 'acct_test_1', 'party_id', :'lister', 'charges_enabled', true, 'payouts_enabled', true, 'details_submitted', true, 'country', 'CA', 'currently_due', '[]'::jsonb));
select app.payout_claim(20) as claim \gset
select test.ok('once it can, the payout is claimed once, from the rental''s own charge', jsonb_array_length(:'claim'::jsonb) = 1 and :'claim'::jsonb #>> '{0,source_charge_id}' = 'ch_pi_test_r1' and jsonb_array_length(app.payout_claim(20)) = 0);
select app.payout_sent((:'claim'::jsonb #>> '{0,id}')::uuid, 'tr_test_1');
select test.eq('the ledger equals the transfers', (app.api('balance', jsonb_build_object('account_id', :'lister')) ->> 'withdrawn_cents')::bigint, (select sum(amount_cents - reversed_cents) from app.payout where party_id = :'lister' and status = 'sent'));
select test.eq('the lister is told once', jsonb_array_length(app.api('payout_notices') -> 'notices') || ',' || jsonb_array_length(app.api('payout_notices') -> 'notices'), '1,0');
-- the interval between withdrawals
update app.setting set value = '0' where key = 'payout_min_cents';
update app.setting set value = '7' where key = 'payout_min_days';
select pg_temp.rental(:'lister', :'renter', 'Bass amp combo', '60', 3) as r2 \gset
select pg_temp.pay(:'r2', :'renter', 'pi_test_r2');
update app.rent_request set status = 'closed', closed_at = now() where id = :'r2';
select test.throws('a second withdrawal inside the interval is refused', format($$select app.api('withdraw', '{"account_id": "%s"}')$$, :'lister'), 'once every 7 days');
update app.payout set created_at = now() - interval '8 days' where party_id = :'lister';
select test.lives('and goes through after it', format($$select app.api('withdraw', '{"account_id": "%s"}')$$, :'lister'));
-- automatic payouts follow the same rules
update app.setting set value = '0' where key = 'payout_min_days';
update app.setting set value = 'true' where key = 'payout_auto';
select pg_temp.rental(:'lister', :'renter', 'Drum kit five piece', '80', 6) as r3 \gset
select pg_temp.pay(:'r3', :'renter', 'pi_test_r3');
update app.rent_request set status = 'closed', closed_at = now() where id = :'r3';
select app.api('tick_money');
select test.ok('with automatic payouts the tick queues a closed rental by itself', (select payout_id is not null from app.rent_request where id = :'r3'));
select test.throws('a payout cannot be queued twice with another amount', format($$select app.payout_queue('{"party_id": "%s", "reference": "%s", "amount_cents": 1}')$$, :'lister', (select number from app.rent_request where id = :'r3')), 'already exists');

-- refunds: Finance at once up to the Finance limit; above it a second Admin approves; never more than was taken
select id as pay1 from app.payment where intent_id = 'pi_test_r1' \gset
select test.mk_staff('Ann', 'admin') as adm2 \gset
select test.throws('Support does not refund', format($$select app.door(%L, 'aal2', 'staff_do', 'refund_ask', '{"id": "%s", "amount": "10", "reason": "goodwill"}')$$, :'sup', :'r1'), 'role cannot');
select test.throws('a refund needs a reason', format($$select app.door(%L, 'aal2', 'staff_do', 'refund_ask', '{"id": "%s", "amount": "10", "reason": ""}')$$, :'fin', :'r1'), 'Write why');
select test.eq('Finance refunds up to the limit at once', app.door(:'fin', 'aal2', 'staff_do', 'refund_ask', jsonb_build_object('id', :'r1', 'amount', '50', 'reason', 'late pickup')) ->> 'status', 'approved');
update app.setting set value = '4000' where key = 'refund_admin_above_cents';
select app.door(:'adm', 'aal2', 'staff_do', 'refund_ask', jsonb_build_object('id', :'r1', 'amount', '45', 'reason', 'goodwill for a late item')) ->> 'id' as ask2 \gset
select test.eq('above the limit it waits for approval, even when an Admin asks', (select status from app.refund_ask where id = :'ask2'), 'waiting');
select test.ok('the other Admins are alerted and get a to do', exists (select 1 from app.alert where code = 'refund_approval' and staff_id = :'adm2') and not exists (select 1 from app.alert where code = 'refund_approval' and staff_id = :'adm'));
select test.throws('nobody approves their own refund', format($$select app.door(%L, 'aal2', 'admin_do', 'refund_decide', '{"id": "%s", "approve": true}')$$, :'adm', :'ask2'), 'another Admin');
select test.throws('Finance does not approve', format($$select app.door(%L, 'aal2', 'admin_do', 'refund_decide', '{"id": "%s", "approve": true}')$$, :'fin', :'ask2'), 'administrators');
select test.ok('the approvals page lists it', jsonb_array_length(app.door(:'adm2', 'aal2', 'staff_read', 'approvals') -> 'refunds') = 1);
select test.eq('a second Admin decides', app.door(:'adm2', 'aal2', 'admin_do', 'refund_decide', jsonb_build_object('id', :'ask2', 'approve', false)) ->> 'status', 'declined');
select test.throws('never more than was taken', format($$select app.door(%L, 'aal2', 'staff_do', 'refund_ask', '{"id": "%s", "amount": "999", "reason": "x y z"}')$$, :'adm', :'r1'), 'Refund up to');
select app.api('refunds_due') -> 0 ->> 'id' as ask1 \gset
select test.eq('the tick claims each approved refund once', jsonb_array_length(app.api('refunds_due')), 0);
select app.refund_event(jsonb_build_object('refund_id', 're_test_1', 'status', 'succeeded', 'amount', 5000, 'intent_id', 'pi_test_r1'));
select test.eq('the provider''s answer emails the renter', app.api('refund_result', jsonb_build_object('id', :'ask1', 'ok', true, 'refund_id', 're_test_1')) #>> '{notice,code}', 'renter_refund_issued');
select test.eq('the refund is in the ledger and the hub sees what is left', (select refunded_cents from app.payment where id = :'pay1') || '/' || (app.order_row(q) ->> 'paid_cents'), '5000/6130') from app.rent_request q where q.id = :'r1';
select test.ok('the money page reads for staff with the totals', (app.door(:'fin', 'aal2', 'staff_read', 'money') #>> '{totals,paid_out_cents}')::bigint = 9000 and jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'money') -> 'payments') >= 3);
-- by hand still works, marked as such
select pg_temp.rental(:'lister', :'renter', 'Microphone stand pair', '10', 9) as r4 \gset
select app.door(:'sup', 'aal2', 'ops_do', 'request_confirm', jsonb_build_object('id', :'r4'));
select test.ok('a rental confirmed by hand is marked manual and stays out of card payouts', (select payment_mode = 'manual' and payment_id is null from app.rent_request where id = :'r4') and not (app.api('balance', jsonb_build_object('account_id', :'lister')) -> 'rows')::text like '%Microphone%');
-- the older link of the first rental closed when the renter pressed Pay again; the card form of it was still open
select id as oldlink from app.payment_request where token_sha256 = repeat('b', 64) \gset
select test.eq('a card only authorized on a closed link books nothing', app.payreq_settle(:'oldlink', '{"id": "pi_old_r1", "status": "requires_capture", "amount": 11130}') ->> 'ok', 'false');
select test.eq('money taken on a closed link books nothing', app.payreq_settle(:'oldlink', '{"id": "pi_old_r1", "status": "succeeded", "amount": 11130, "amount_received": 11130, "currency": "cad", "charge_id": "ch_old_r1"}') ->> 'reason', 'canceled');
select test.ok('the rental keeps its first payment and Finance gets one to-do', (select payment_id = :'pay1' from app.rent_request where id = :'r1')
  and (select count(*) from app.todo where subject = 'closed-link:' || :'oldlink' and role = 'finance' and done_at is null) = 1);
set role service_role;
select test.eq('the server role reads the ledger and cannot write it', test.visible('select 1 from app.payment') >= 0, true);
select test.throws('no direct write', $$update app.payment set status = 'succeeded'$$, 'permission denied');
reset role;
update app.category set deposit_cents = 0, commission_bps = null where id = 'music-gear';
