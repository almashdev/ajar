-- 0137 the whole life of the money (REQ-031): one open link, credit spent once, cancellations that give back every payment,
-- cash fees less the promo, fees before payouts, collections and refunds that can be tried again.
select test.suite('money life');
-- here the lister is asked about extra days and the card on file is charged (0279 made that the other way)
update app.setting set value = 'false' where key = 'extensions_at_once';
update app.setting set value = 'false' where key in ('id_check_on', 'require_lister_approval', 'payout_auto', 'rental_terms_required');
update app.setting set value = 'true' where key in ('cart_on', 'wallet_on', 'promo_on', 'tips_on', 'pay_at_pickup_on', 'extensions_on', 'instalments_on');
select app.api('account_register', '{"email": "mllister@example.test", "name": "Lou Lister", "password_hash": "x"}') ->> 'id' as l \gset
select app.api('account_register', '{"email": "mlrenter@example.test", "name": "Rae Renter", "password_hash": "x"}') ->> 'id' as r \gset
update app.account set email_verified_at = now() where id in (:'l', :'r');
select test.mk_staff('MlFin', 'finance') as fin \gset
select test.mk_staff('MlAdm', 'admin') as adm \gset
create function pg_temp.d(n integer) returns date language sql as $$ select (now() at time zone 'America/Toronto')::date + n $$;
-- a rental the lister accepted: 2 days from now + p_day
create function pg_temp.rental(l uuid, r uuid, p_title text, p_day integer, x jsonb default '{}') returns uuid language plpgsql as $$
declare v uuid; s text; q uuid; begin
  update app.listing set status = 'archived' where account_id = l;  -- the free plan holds ten
  v := (app.api('listing_start', jsonb_build_object('account_id', l)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', l, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'music-gear', 'place_id', 'toronto', 'condition', 'good', 'price_day', '50', 'description', 'Clean, complete and ready to use for a gig or a week of practice.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/ml/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  s := app.api('listing_submit', jsonb_build_object('account_id', l, 'id', v)) ->> 'slug';
  update app.listing set pay_at_pickup = true, instant_book = false where id = v;
  q := (app.api('request_create', jsonb_build_object('slug', s, 'account_id', r, 'start', pg_temp.d(p_day), 'end', pg_temp.d(p_day + 1)) || x) ->> 'id')::uuid;
  perform app.api('request_answer', jsonb_build_object('account_id', l, 'id', q, 'action', 'accept'));
  return q;
end $$;
create function pg_temp.link(q uuid, r uuid, p_key text, x jsonb default '{}') returns jsonb language plpgsql as $$
declare b jsonb; begin
  b := app.api('pay_begin', jsonb_build_object('account_id', r, 'id', q, 'token_sha256', encode(sha256(convert_to(p_key, 'UTF8')), 'hex')) || x);
  perform app.payreq_attach((b ->> 'payreq_id')::uuid, 'pi_' || p_key); return b || jsonb_build_object('key', p_key);
end $$;
create function pg_temp.settle(b jsonb) returns jsonb language sql as $$
  select app.payreq_settle((b ->> 'payreq_id')::uuid, jsonb_build_object('id', 'pi_' || (b ->> 'key'), 'status', 'succeeded', 'amount', (b ->> 'amount_cents')::bigint, 'amount_received', (b ->> 'amount_cents')::bigint, 'currency', 'cad', 'charge_id', 'ch_' || (b ->> 'key'),
    'customer_id', 'cus_ml', 'method_id', 'pm_ml', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb)) $$;
create function pg_temp.charge(p_ref text, r uuid, p_key text, p_cents bigint, p_kind text default 'charge') returns uuid language sql as $$
  select app.payment_record(jsonb_build_object('reference', p_ref, 'party_id', r, 'kind', p_kind, 'off_session', true, 'intent', jsonb_build_object('id', 'pi_' || p_key, 'status', case p_kind when 'hold' then 'requires_capture' else 'succeeded' end, 'amount', p_cents, 'amount_received', case p_kind when 'hold' then 0 else p_cents end, 'currency', 'cad', 'charge_id', 'ch_' || p_key))) $$;
-- the provider refunds what is due
create function pg_temp.refunds() returns integer language plpgsql as $$
declare x jsonb; n integer := 0; begin
  for x in select * from jsonb_array_elements(app.api('refunds_due')) loop
    perform app.refund_event(jsonb_build_object('refund_id', 're_' || (x ->> 'id'), 'status', 'succeeded', 'amount', (x ->> 'amount_cents')::bigint, 'intent_id', x ->> 'intent_id'));
    perform app.api('refund_result', jsonb_build_object('id', x ->> 'id', 'ok', true, 'refund_id', 're_' || (x ->> 'id'))); n := n + 1;
  end loop; return n; end $$;
create function pg_temp.q(p uuid) returns app.rent_request language sql as $$ select q from app.rent_request q where id = p $$;

-- wallet credit offered on two open links is spent once
select app.door(:'adm', 'aal2', 'staff_do', 'wallet_credit', '{"email": "mlrenter@example.test", "amount": "50", "note": "A thank you from the team"}');
select pg_temp.rental(:'l', :'r', 'Drum kit five piece', 20) as a1 \gset
select pg_temp.rental(:'l', :'r', 'Bass amp with cable', 20) as a2 \gset
select pg_temp.link(:'a1', :'r', 'ml1') as k1 \gset
select pg_temp.link(:'a2', :'r', 'ml2') as k2 \gset
select test.eq('the first link takes the credit', (:'k1'::jsonb ->> 'wallet_cents')::bigint, 5000::bigint);
select test.eq('the second link is not offered the same credit', (:'k2'::jsonb ->> 'wallet_cents')::bigint, 0::bigint);
select pg_temp.settle(:'k1'::jsonb); select pg_temp.settle(:'k2'::jsonb);
select test.eq('the wallet never goes below zero', app.wallet_balance(:'r'), 0::bigint);
select app.api('rental_cancel', jsonb_build_object('account_id', :'r', 'id', :'a1')); select app.api('rental_cancel', jsonb_build_object('account_id', :'r', 'id', :'a2'));
select test.ok('an early cancellation gives everything back, credit to the wallet and the rest to the card', app.wallet_balance(:'r') = 5000
  and (select sum(amount_cents) from app.refund_ask where request_id in (:'a1', :'a2')) = (pg_temp.q(:'a1')).total_cents + (pg_temp.q(:'a2')).total_cents - 5000);
select pg_temp.refunds();

-- a late cancellation: the policy's share of the price, first to the card, the rest to the wallet
select app.door(:'adm', 'aal2', 'staff_do', 'wallet_credit', '{"email": "mlrenter@example.test", "amount": "50", "note": "A thank you from the team"}');
select pg_temp.rental(:'l', :'r', 'Keyboard with stand', 1) as b1 \gset
select pg_temp.settle(pg_temp.link(:'b1', :'r', 'ml3'));
select (pg_temp.q(:'b1')).subtotal_cents as sub, (pg_temp.q(:'b1')).total_cents as tot \gset
select app.api('cancel_quote', jsonb_build_object('account_id', :'r', 'id', :'b1')) as cq \gset
select test.eq('the quote counts the credit as paid', (:'cq'::jsonb ->> 'paid_cents')::bigint, :tot::bigint);
select app.api('rental_cancel', jsonb_build_object('account_id', :'r', 'id', :'b1')) as c1 \gset
select test.eq('the cancellation gives back what the quote said', :'c1'::jsonb ->> 'refund_cents', :'cq'::jsonb ->> 'refund_cents');
select test.eq('half the price comes back, card and wallet together', coalesce((select sum(amount_cents) from app.refund_ask where request_id = :'b1'), 0) + (pg_temp.q(:'b1')).wallet_back_cents, (:sub / 2)::bigint);
select test.eq('the cancellation says how much goes to the card and to the wallet', (:'c1'::jsonb ->> 'card_cents')::bigint + (:'c1'::jsonb ->> 'wallet_cents')::bigint, (:'c1'::jsonb ->> 'refund_cents')::bigint);
select test.eq('the lister earns the other half less the commission', (pg_temp.q(:'b1')).lister_earnings_cents, (:sub / 2 - round(:sub / 2 * (pg_temp.q(:'b1')).commission_bps / 10000.0))::integer);
select pg_temp.refunds();

-- a late cancellation: a tip goes back, nobody else is owed it
select pg_temp.rental(:'l', :'r', 'Cymbal set of three', 1, '{"tip": "15"}') as b2 \gset
select pg_temp.settle(pg_temp.link(:'b2', :'r', 'ml4', '{"use_wallet": "false"}'));
select app.api('rental_cancel', jsonb_build_object('account_id', :'r', 'id', :'b2'));
select test.ok('the tip comes back with the late refund', (select (select sum(amount_cents) from app.refund_ask where request_id = q.id) = q.subtotal_cents / 2 + 1500 and q.tip_cents = 1500 from app.rent_request q where q.id = :'b2'));
select test.ok('what is kept is the lister''s part, the commission, the fee and the tax', (select app.kept_cents(q) - (select sum(amount_cents) from app.refund_ask where request_id = q.id) = q.lister_earnings_cents + q.commission_cents + q.renter_fee_cents + q.tax_cents from app.rent_request q where q.id = :'b2'));
select pg_temp.refunds();
select app.api('ledger_sweep'); select app.api('ledger_sweep');
-- a payment split between card and wallet is shared out twice, so a few cents of rounding can fall on the largest part
select test.ok('the ledger owes the lister that much', (select abs((select sum(j.credit_cents - j.debit_cents) from app.journal_line j where j.account_code = '2000' and j.party_id = :'l')
  - (select sum(lister_earnings_cents) from app.rent_request where id in (:'b1', :'b2')))) <= 4);
select test.eq('and no tip stays held', coalesce((select sum(j.credit_cents - j.debit_cents) from app.journal_line j where j.account_code = '2200' and j.party_id = :'l'), 0), 0::numeric);

-- a single link and a cart link are never open for the same rental, and a new price closes the link
select pg_temp.rental(:'l', :'r', 'Guitar amp combo', 20) as c1 \gset
select pg_temp.rental(:'l', :'r', 'Microphone pair', 20) as c2 \gset
select pg_temp.link(:'c1', :'r', 'ml5', '{"use_wallet": "false"}') as k5 \gset
select app.api('cart_begin', jsonb_build_object('account_id', :'r', 'token_sha256', repeat('5', 64))) as cb \gset
select test.eq('the cart closes the single link', pg_temp.settle(:'k5'::jsonb) ->> 'reason', 'canceled');
select pg_temp.link(:'c1', :'r', 'ml6', '{"use_wallet": "false"}') as k6 \gset
select test.eq('and a single link closes the cart', (select status from app.payment_request where id = (:'cb'::jsonb ->> 'payreq_id')::uuid), 'canceled');
select app.api('tip_set', jsonb_build_object('account_id', :'r', 'id', :'c1', 'amount', '10'));
select test.eq('a changed total closes the link of the old total', pg_temp.settle(:'k6'::jsonb) ->> 'reason', 'canceled');
select app.api('cart_begin', jsonb_build_object('account_id', :'r', 'token_sha256', repeat('6', 64))) || '{"key": "ml7"}' as cc \gset
select app.payreq_attach((:'cc'::jsonb ->> 'payreq_id')::uuid, 'pi_ml7'); select pg_temp.settle(:'cc'::jsonb);
select app.api('rental_cancel', jsonb_build_object('account_id', :'l', 'id', :'c2', 'reason', 'The microphones were damaged at a show'));
select test.eq('cancelling one rental of a cart gives back that rental only', (select sum(amount_cents) from app.refund_ask where payment_id = (pg_temp.q(:'c1')).payment_id), (pg_temp.q(:'c2')).total_cents::bigint);
select pg_temp.refunds();

-- money that arrived in the very moment the rental was cancelled goes back
select pg_temp.rental(:'l', :'r', 'Studio monitor pair', 20) as c3 \gset
select pg_temp.link(:'c3', :'r', 'ml8', '{"use_wallet": "false"}') as k8 \gset
select app.api('request_cancel', jsonb_build_object('account_id', :'r', 'id', :'c3'));
update app.payment_request set status = 'open' where id = (:'k8'::jsonb ->> 'payreq_id')::uuid; select pg_temp.settle(:'k8'::jsonb);
select test.eq('a payment that crossed a cancellation is refunded', (select sum(amount_cents) from app.refund_ask where request_id = :'c3'), (pg_temp.q(:'c3')).total_cents::bigint);
select pg_temp.refunds();

-- an extension: its charge names the currency, and a cancellation gives it back too
select pg_temp.rental(:'l', :'r', 'Lighting truss short', 20) as e1 \gset
select pg_temp.settle(pg_temp.link(:'e1', :'r', 'ml9', '{"use_wallet": "false"}'));
select app.api('extension_ask', jsonb_build_object('account_id', :'r', 'id', :'e1', 'end', pg_temp.d(23)));
select app.api('extension_answer', jsonb_build_object('account_id', :'l', 'extension_id', (select id from app.rental_extension where request_id = :'e1'), 'accept', true));
select e.id as xid, e.number as xno, e.total_cents as xt from app.rental_extension e where request_id = :'e1' \gset
select app.api('extension_result', jsonb_build_object('id', :'xid', 'payment_id', pg_temp.charge(:'xno', :'r', 'ml10', :xt)));
select test.eq('staff see both payments as refundable', (app.door(:'fin', 'aal2', 'staff_read', 'request_more', jsonb_build_object('id', :'e1')) ->> 'refund_left_cents')::integer, (pg_temp.q(:'e1')).total_cents);
select app.api('rental_cancel', jsonb_build_object('account_id', :'r', 'id', :'e1')); select pg_temp.refunds();
select test.eq('nothing of the rental or its extension is kept', app.kept_cents(pg_temp.q(:'e1')), 0::bigint);

-- monthly payments: every month paid comes back when the lister cancels
select pg_temp.rental(:'l', :'r', 'Upright piano, black', 20) as m0 \gset
update app.setting set value = '2' where key = 'instalments_min_days';
update app.rent_request set end_date = start_date + 59 where id = :'m0';
select app.rental_price_set(q.id, app.quote(l, q.start_date, q.end_date, q.units)) from app.rent_request q join app.listing l on l.id = q.listing_id where q.id = :'m0';
select pg_temp.settle(pg_temp.link(:'m0', :'r', 'ml11', '{"plan": "monthly", "use_wallet": "false"}'));
select i.id as iid, i.amount_cents as ic from app.instalment i where rent_request_id = :'m0' and seq = 2 \gset
select app.api('instalment_result', jsonb_build_object('id', :'iid', 'payment_id', pg_temp.charge((pg_temp.q(:'m0')).number, :'r', 'ml12', :ic)));
select app.api('rental_cancel', jsonb_build_object('account_id', :'l', 'id', :'m0', 'reason', 'The piano was sold to its player'));
select test.eq('both months are refunded', (select sum(amount_cents) from app.refund_ask where request_id = :'m0'), (pg_temp.q(:'m0')).total_cents::bigint);
select pg_temp.refunds();

-- cash at pickup: the promo is on Ajar, the lister nets the same, and an extension is not mixed in
insert into app.promo_code (code, kind, value, label) values ('MLTEN', 'percent', 10, 'Ten percent off');
select pg_temp.rental(:'l', :'r', 'Banjo with case', 20, '{"promo": "MLTEN"}') as p1 \gset
select app.api('pay_begin', jsonb_build_object('account_id', :'r', 'id', :'p1', 'token_sha256', repeat('8', 64), 'plan', 'pickup')) as pb \gset
update app.payment_request set status = 'paid' where id = (:'pb'::jsonb ->> 'payreq_id')::uuid;
select app.api('cash_received', jsonb_build_object('account_id', :'l', 'id', :'p1'));
select test.ok('cash less the fees is what the lister earns', (select q.discount_cents > 0 and q.total_cents - f.amount_cents = q.lister_earnings_cents from app.rent_request q join app.lister_fee_due f on f.rent_request_id = q.id where q.id = :'p1'));
select test.throws('a cash rental is not extended on the card', format($$select app.api('extension_ask', '{"account_id": "%s", "id": "%s", "end": "%s"}')$$, :'r', :'p1', pg_temp.d(24)), 'cash at pickup');
-- fees owed are taken even when only a tip is ready
update app.rent_request set payout_id = null, lister_earnings_cents = 0 where lister_id = :'l' and status in ('closed', 'cancelled');
insert into app.tip (request_id, renter_id, lister_id, cents, currency, status, paid_at, payment_id) values (:'p1', :'r', :'l', 5000, 'CAD', 'paid', now(), pg_temp.charge('AJT-ml', :'r', 'ml13', 5000));
select amount_cents as fee from app.lister_fee_due where rent_request_id = :'p1' \gset
select app.api('withdraw', jsonb_build_object('account_id', :'l'));
select test.eq('the payout is the tip less the fees owed', (select sum(amount_cents) from app.payout where party_id = :'l'), (5000 - :fee)::bigint::numeric);

-- the last use of a promo code goes to one rental
update app.promo_code set max_uses = uses where code = 'MLTEN';
select test.throws('a code used up is refused', format($$select pg_temp.rental('%s', '%s', 'Violin half size', 20, '{"promo": "MLTEN"}')$$, :'l', :'r'), 'used');

-- the days have passed: nothing is charged for them
select pg_temp.rental(:'l', :'r', 'Trumpet with case', 20) as z1 \gset
update app.rent_request set start_date = pg_temp.d(-4), end_date = pg_temp.d(-3) where id = :'z1';
select test.throws('a rental whose days have passed cannot be paid', format($$select app.api('pay_begin', '{"account_id": "%s", "id": "%s", "token_sha256": "%s"}')$$, :'r', :'z1', repeat('9', 64)), 'have passed');

-- a charge from the deposit that stopped half way: the hold already collected counts, the card pays the rest only
select pg_temp.rental(:'l', :'r', 'Mixing desk 12 channel', 20) as h1 \gset
select pg_temp.settle(pg_temp.link(:'h1', :'r', 'ml14', '{"use_wallet": "false"}'));
select pg_temp.charge((pg_temp.q(:'h1')).number, :'r', 'ml15', 5000, 'hold') as hp \gset
update app.rent_request set deposit_payment_id = :'hp', deposit_cents = 5000, status = 'returned', picked_up_at = now() - interval '1 day', returned_at = now() where id = :'h1';
insert into app.claim (request_id, kind, amount_cents, description, status, approved_cents) values (:'h1', (select code from app.charge_type order by 1 limit 1), 8000, 'Two channel strips are broken and the lid is cracked.', 'approved', 8000) returning id as cl \gset
select app.door(:'adm', 'aal2', 'staff_do', 'claim_capture', jsonb_build_object('id', :'cl')) as cp \gset
select test.ok('the hold pays first, the card the rest', (:'cp'::jsonb ->> 'amount_cents')::integer = 5000 and (:'cp'::jsonb ->> 'extra_cents')::integer = 3000 and :'cp'::jsonb ->> 'intent_id' = 'pi_ml15');
select app.hold_captured('pi_ml15', 5000);
select app.door(:'adm', 'aal2', 'staff_do', 'claim_capture', jsonb_build_object('id', :'cl')) as cp \gset
select test.ok('tried again, the hold is not charged to the card a second time', (:'cp'::jsonb ->> 'amount_cents')::integer = 5000 and (:'cp'::jsonb ->> 'extra_cents')::integer = 3000 and :'cp'::jsonb ->> 'intent_id' is null);

-- a refund whose run died is sent again with the same key
select app.door(:'adm', 'aal2', 'staff_do', 'refund_ask', jsonb_build_object('id', :'h1', 'amount', '5', 'reason', 'A small thank you'));
select app.api('refunds_due') as d1 \gset
select test.ok('a refund being sent is not taken twice', jsonb_array_length(:'d1'::jsonb) = 1 and jsonb_array_length(app.api('refunds_due')) = 0);
update app.refund_ask set sending_at = now() - interval '16 minutes' where id = (:'d1'::jsonb #>> '{0,id}')::uuid;
select test.eq('one that never got its answer is sent again under the same key', app.api('refunds_due') #>> '{0,key}', :'d1'::jsonb #>> '{0,key}');
select pg_temp.refunds();

-- the delivery tax is in the tax once, on the ledger and on a company's invoice
select test.ok('the ledger split adds up to the total with a delivery', (select sum((e ->> 'cents')::bigint) = 11900 and max((e ->> 'cents')::bigint) filter (where e ->> 'a' = '2100') = 260
  from jsonb_array_elements(app.ledger_rental_parts(jsonb_populate_record(null::app.rent_request, jsonb_build_object('lister_id', :'l', 'renter_fee_cents', 1000, 'commission_cents', 1000, 'tax_cents', 260, 'handoff_tax_cents', 130, 'handoff_cents', 640, 'subtotal_cents', 10000, 'total_cents', 11900, 'tip_cents', 0, 'discount_cents', 0)))) e));
-- a company's credit limit holds while two of its rentals are being booked at the same moment
select app.api('company_save', jsonb_build_object('account_id', :'r', 'name', 'Sample Events', 'legal_name', 'Sample Events Ltd.', 'billing_email', 'mlbill@example.test')) ->> 'id' as co \gset
select pg_temp.rental(:'l', :'r', 'Company tent one', 30) as i1 \gset
select pg_temp.rental(:'l', :'r', 'Company tent two', 34) as i2 \gset
update app.company set status = 'approved', net_days = 30, credit_limit_cents = (pg_temp.q(:'i1')).total_cents + 100 where id = :'co';
select pg_temp.link(:'i1', :'r', 'mli1', '{"plan": "invoice"}') as ki1 \gset
select test.throws('the second link would go over the limit', format($$select pg_temp.link('%s', '%s', 'mli2', '{"plan": "invoice"}')$$, :'i2', :'r'), 'credit limit');
select test.ok('the first can be started again', pg_temp.link(:'i1', :'r', 'mli3', '{"plan": "invoice"}') ->> 'plan' = 'invoice');

select test.eq('every journal balances', (select count(*) from (select journal_id from app.journal_line group by 1 having sum(debit_cents) <> sum(credit_cents)) x), 0::bigint);
select test.eq('no function uses the UTC day', (select count(*) from pg_proc where pronamespace = 'app'::regnamespace and prosrc ~* '\mcurrent_date\M'), 0::bigint);
update app.setting set value = 'true' where key = 'extensions_at_once';
