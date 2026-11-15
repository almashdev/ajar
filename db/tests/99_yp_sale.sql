-- YP-36 rent plus sell: sale listings, orders, stock, handover, return window, refunds, earnings; search on base prices.
select test.suite('yp_sale');
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "ysl@example.test", "name": "Sela Seller", "password_hash": "x"}') ->> 'id' as sl \gset
select app.api('account_register', '{"email": "ysb@example.test", "name": "Bo Buyer", "password_hash": "x"}') ->> 'id' as sb \gset
update app.account set email_verified_at = now() where id in (:'sl', :'sb');
select test.mk_staff('YsSup', 'support') as sup \gset
select test.mk_staff('YsMkt', 'marketing') as mkt \gset
create function pg_temp.listing(p_lister uuid, p_title text, p_price text) returns uuid language plpgsql as $$
declare v uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_lister)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_lister, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', p_price,
    'description', 'Kept clean, works well and comes with everything shown in the photos, ready for the next job.', 'pickup_address', '1 Example Street', 'pickup_postal', 'M5V 1A1')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/ys/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  return v;
end $$;
create function pg_temp.pay(p_ref text, p_party uuid, p_cents bigint) returns void language plpgsql as $$
declare y uuid; begin
  insert into app.payment (reference, party_id, kind, status, amount_cents, captured_cents) values (p_ref, p_party, 'charge', 'succeeded', p_cents, p_cents) returning id into y;
  update app.payment_request set status = 'paid', payment_id = y where reference = p_ref;
end $$;
select pg_temp.listing(:'sl', 'Mitre saw with stand', '30') as l1 \gset
select pg_temp.listing(:'sl', 'Clearance tile cutter', '20') as l2 \gset

-- setting up a sale
select test.throws('a sale price is needed to sell', format($$select app.api('listing_sale_set', '{"account_id": "%s", "id": "%s", "sale_mode": "both"}')$$, :'sl', :'l1'), 'sale price');
select test.throws('clearance needs an old price above the new one', format($$select app.api('listing_sale_set', '{"account_id": "%s", "id": "%s", "sale_mode": "sell", "sale_price": "90", "sale_was": "80", "sale_qty": "1", "clearance": true}')$$, :'sl', :'l2'), 'old price');
select test.throws('only the lister sets a sale', format($$select app.api('listing_sale_set', '{"account_id": "%s", "id": "%s", "sale_mode": "both", "sale_price": "250"}')$$, :'sb', :'l1'), 'not found');
select app.api('listing_sale_set', jsonb_build_object('account_id', :'sl', 'id', :'l1', 'sale_mode', 'both', 'sale_price', '250', 'sale_qty', '2'));
select app.api('listing_sale_set', jsonb_build_object('account_id', :'sl', 'id', :'l2', 'sale_mode', 'sell', 'sale_price', '60', 'sale_was', '100', 'sale_qty', '1', 'clearance', true));
update app.listing set price_day_cents = null where id = :'l2';
select test.eq('a sale-only listing needs no day price', (select count(*) from unnest(app.listing_missing(:'l2')) x where x like 'Price per day%'), 0::bigint);
select app.api('listing_submit', jsonb_build_object('account_id', :'sl', 'id', :'l1')) ->> 'slug' as s1 \gset
select app.api('listing_submit', jsonb_build_object('account_id', :'sl', 'id', :'l2')) ->> 'slug' as s2 \gset
select test.eq('the listing page shows the sale', (app.api('listing_get', jsonb_build_object('slug', :'s1')) #>> '{sale,left}')::integer, 2);
select test.ok('clearance is final sale', (app.api('listing_get', jsonb_build_object('slug', :'s2')) #>> '{sale,final_sale}')::boolean);
select test.throws('a sale-only item cannot be rented', format($$select app.api('request_create', '{"slug": "%s", "account_id": "%s", "start": "%s", "end": "%s"}')$$, :'s2', :'sb', current_date + 5, current_date + 6), 'for sale only');
select test.ok('"for sale" search finds both', (select count(*) from jsonb_array_elements(app.api('listing_search', '{"sale": "buy", "per": 60}') -> 'rows') r where r ->> 'slug' in (:'s1', :'s2')) = 2);
select test.ok('clearance search finds only clearance', (select bool_and((r ->> 'clearance')::boolean) from jsonb_array_elements(app.api('listing_search', '{"sale": "clearance", "per": 60}') -> 'rows') r));
select test.ok('the rent search leaves out nothing still for rent', exists (select 1 from jsonb_array_elements(app.api('listing_search', '{"per": 60}') -> 'rows') r where r ->> 'slug' = :'s1'));

-- buying: the lister cannot buy their own, stock limits, the pay link and the stock coming down
select test.throws('a lister cannot buy their own item', format($$select app.api('sale_begin', '{"account_id": "%s", "slug": "%s", "token_sha256": "%s"}')$$, :'sl', :'s1', encode(sha256('ys-0'::bytea), 'hex')), 'your own');
select test.throws('no more than the stock', format($$select app.api('sale_begin', '{"account_id": "%s", "slug": "%s", "qty": "3", "token_sha256": "%s"}')$$, :'sb', :'s1', encode(sha256('ys-1'::bytea), 'hex')), 'Only 2 left');
select app.api('sale_begin', jsonb_build_object('account_id', :'sb', 'slug', :'s1', 'qty', '1', 'token_sha256', encode(sha256('ys-2'::bytea), 'hex'))) as b1 \gset
select test.eq('the order is the item price plus fee and tax', (:'b1'::jsonb ->> 'amount_cents')::bigint, (select total_cents::bigint from app.sale_order where number = :'b1'::jsonb ->> 'reference'));
select test.eq('the pay page shows the order', app.api('sale_view', jsonb_build_object('token_sha256', encode(sha256('ys-2'::bytea), 'hex'))) ->> 'kind', 'sale');
select test.eq('an open pay link holds the stock', (app.api('listing_get', jsonb_build_object('slug', :'s1')) #>> '{sale,left}')::integer, 1);
select pg_temp.pay(:'b1'::jsonb ->> 'reference', :'sb', (:'b1'::jsonb ->> 'amount_cents')::bigint);
select (select id from app.sale_order where number = :'b1'::jsonb ->> 'reference') as o1 \gset
select test.eq('paying brings the stock down', (select sale_qty from app.listing where id = :'l1'), 1);
select test.eq('the order is paid', (select status from app.sale_order where id = :'o1'), 'paid');
select app.api('tick_market') as t1 \gset
select test.ok('the buyer gets a receipt and the seller is told', :'t1'::jsonb -> 'notices' @> '[{"code": "buyer_sale_paid"}, {"code": "lister_sale_new"}]');
select test.eq('the receipt goes once', jsonb_array_length(app.api('tick_market') -> 'notices'), 0);
select test.eq('the balance shows the sale as pending', (app.lister_balance(:'sl') ->> 'pending_cents')::bigint, (select lister_earnings_cents::bigint from app.sale_order where id = :'o1'));

-- handover and the return window
select test.throws('the buyer cannot cancel inside the handover days', format($$select app.api('sale_act', '{"account_id": "%s", "id": "%s", "what": "cancel"}')$$, :'sb', :'o1'), 'has until');
select test.throws('the buyer cannot mark it handed over', format($$select app.api('sale_act', '{"account_id": "%s", "id": "%s", "what": "handed"}')$$, :'sb', :'o1'), 'Only the seller');
select test.eq('the seller hands it over and the buyer hears', app.api('sale_act', jsonb_build_object('account_id', :'sl', 'id', :'o1', 'what', 'handed', 'text', 'Picked up at the door')) #>> '{notices,0,code}', 'buyer_sale_handed');
select test.eq('the buyer writes to the seller through Ajar', app.api('sale_act', jsonb_build_object('account_id', :'sb', 'id', :'o1', 'what', 'message', 'text', 'Call me on 416 555 0123')) #>> '{notices,0,code}', 'lister_sale_message');
select test.ok('the number is masked', (select body not like '%555 0123%' from app.sale_message where order_id = :'o1'));
select test.throws('a return needs a reason', format($$select app.api('sale_act', '{"account_id": "%s", "id": "%s", "what": "return"}')$$, :'sb', :'o1'), 'why you are sending');
select test.ok('the buyer asks to return it inside the window', app.api('sale_act', jsonb_build_object('account_id', :'sb', 'id', :'o1', 'what', 'return', 'text', 'The blade guard is cracked')) -> 'notices' @> '[{"code": "lister_sale_return_asked"}]');
select test.eq('the seller confirms it came back and the buyer is told', app.api('sale_act', jsonb_build_object('account_id', :'sl', 'id', :'o1', 'what', 'received')) #>> '{notices,0,code}', 'buyer_sale_returned');
select test.eq('the refund is the whole order', (select amount_cents::bigint from app.refund_ask where sale_order_id = :'o1'), (select total_cents::bigint from app.sale_order where id = :'o1'));
select test.eq('the refund is approved by the rules', (select status from app.refund_ask where sale_order_id = :'o1'), 'approved');
select test.eq('the item goes back into stock', (select sale_qty from app.listing where id = :'l1'), 2);
select test.eq('a returned sale earns nothing', (select lister_earnings_cents from app.sale_order where id = :'o1'), 0);
update app.refund_ask set status = 'sending' where sale_order_id = :'o1';
select test.eq('the refund result tells the buyer', app.api('refund_result', jsonb_build_object('id', (select id from app.refund_ask where sale_order_id = :'o1'), 'ok', true, 'refund_id', 're_ys')) #>> '{notice,code}', 'buyer_sale_refunded');

-- clearance: final sale, no return; the window closes and the money becomes available
select app.api('sale_begin', jsonb_build_object('account_id', :'sb', 'slug', :'s2', 'token_sha256', encode(sha256('ys-3'::bytea), 'hex'))) ->> 'reference' as r2 \gset
select pg_temp.pay(:'r2', :'sb', (select total_cents from app.sale_order where number = :'r2'));
select (select id from app.sale_order where number = :'r2') as o2 \gset
select test.eq('the last one sells out', (select sale_qty from app.listing where id = :'l2'), 0);
select test.ok('a sold-out sale-only item leaves the rent search', not exists (select 1 from jsonb_array_elements(app.api('listing_search', '{"per": 60}') -> 'rows') r where r ->> 'slug' = :'s2'));
select test.throws('a sold-out item cannot be bought', format($$select app.api('sale_begin', '{"account_id": "%s", "slug": "%s", "token_sha256": "%s"}')$$, :'sb', :'s2', encode(sha256('ys-4'::bytea), 'hex')), 'Sold out');
insert into app.sale_order (listing_id, buyer_id, lister_id, title, qty, unit_cents, subtotal_cents, total_cents, currency, number) values (:'l2', :'sb', :'sl', 'Late buyer', 1, 6000, 6000, 6000, 'CAD', 'AJS-YS9') returning id as o9 \gset
insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, expires_at) values (encode(sha256('ys-9'::bytea), 'hex'), 'AJS-YS9', :'sb', 'charge', 6000, now() + interval '1 hour');
select pg_temp.pay('AJS-YS9', :'sb', 6000);
select test.ok('an order paid with none left gives Support a to do', exists (select 1 from app.todo where subject = 'oversold:' || :'o9'));
select test.eq('the stock never goes below zero', (select sale_qty from app.listing where id = :'l2'), 0);
select app.api('sale_act', jsonb_build_object('account_id', :'sl', 'id', :'o2', 'what', 'handed'));
select test.throws('clearance cannot be returned', format($$select app.api('sale_act', '{"account_id": "%s", "id": "%s", "what": "return", "text": "Changed my mind"}')$$, :'sb', :'o2'), 'final sale');
select app.api('tick_market') as t2 \gset
select test.ok('a final sale closes and the seller hears', :'t2'::jsonb -> 'notices' @> '[{"code": "lister_sale_final"}]');
select test.eq('the closed sale is available to withdraw', (app.lister_balance(:'sl') ->> 'available_cents')::bigint, (select lister_earnings_cents::bigint from app.sale_order where id = :'o2'));
select test.eq('a withdrawal pays the sale out', (app.api('withdraw', jsonb_build_object('account_id', :'sl')) ->> 'payouts')::integer, 1);
select test.ok('the order carries its payout', (select payout_id is not null from app.sale_order where id = :'o2'));

-- a paid order nobody hands over: a nudge, then Support and the buyer, then the buyer may cancel
select app.api('sale_begin', jsonb_build_object('account_id', :'sb', 'slug', :'s1', 'token_sha256', encode(sha256('ys-5'::bytea), 'hex'))) ->> 'reference' as r3 \gset
select pg_temp.pay(:'r3', :'sb', (select total_cents from app.sale_order where number = :'r3'));
select (select id from app.sale_order where number = :'r3') as o3 \gset
update app.sale_order set paid_at = now() - interval '8 days', noticed_at = now() where id = :'o3';
select app.api('tick_market') as t3 \gset
select test.ok('the seller is nudged and Support is told', :'t3'::jsonb -> 'notices' @> '[{"code": "lister_sale_handover_due"}, {"code": "staff_sale_stuck"}, {"code": "buyer_sale_may_cancel"}]');
select test.ok('Support gets a to do', exists (select 1 from app.todo where subject = 'sale-stuck:' || :'o3' and done_at is null));
select test.ok('the buyer cancels and both sides hear', app.api('sale_act', jsonb_build_object('account_id', :'sb', 'id', :'o3', 'what', 'cancel')) -> 'notices' @> '[{"code": "buyer_sale_cancelled"}, {"code": "lister_sale_cancelled"}]');
select test.ok('the to do closes', not exists (select 1 from app.todo where subject = 'sale-stuck:' || :'o3' and done_at is null));
select test.eq('the buyer sees their orders', jsonb_array_length(app.api('sale_mine', jsonb_build_object('account_id', :'sb')) -> 'bought'), 4);

-- staff
select test.ok('Support sees every order', jsonb_array_length(app.door(:'sup', 'aal2', 'staff_read', 'sales', '{}') -> 'rows') >= 3);
select test.throws('Marketing cannot settle an order', format($$select app.door(%L, 'aal2', 'staff_do', 'sale_resolve', '{"id": "%s", "what": "close", "note": "done"}')$$, :'mkt', :'o2'), 'role');

-- search prices are compared in the base currency (YP-35)
insert into app.fx_rate (currency, day, per_base, source) values ('USD', (now() at time zone 'America/Toronto')::date, 0.5, 'bank') on conflict (currency, day) do update set per_base = 0.5;
update app.account set currency = 'USD' where id = :'sl';
select test.ok('a price filter uses the converted price', exists (select 1 from jsonb_array_elements(app.api('listing_search', '{"price_min": "55", "price_max": "65", "per": 60}') -> 'rows') r where r ->> 'slug' = :'s1'));
update app.account set currency = null where id = :'sl';
