-- YP-37 one checkout for rentals from several listers.
select test.suite('yp_cart');
update app.setting set value = 'false' where key = 'id_check_on';  -- ID checks have their own suite (99_yp_ids)
update app.setting set value = 'false' where key = 'require_lister_approval';
select app.api('account_register', '{"email": "ycal1@example.test", "name": "Ana First", "password_hash": "x"}') ->> 'id' as l1 \gset
select app.api('account_register', '{"email": "ycal2@example.test", "name": "Ben Second", "password_hash": "x"}') ->> 'id' as l2 \gset
select app.api('account_register', '{"email": "ycar@example.test", "name": "Cy Cart", "password_hash": "x"}') ->> 'id' as cr \gset
update app.account set email_verified_at = now() where id in (:'l1', :'l2', :'cr');
create function pg_temp.d(n integer) returns text language sql as $$ select ((now() at time zone 'America/Toronto')::date + n)::text $$;
create function pg_temp.rental(p_lister uuid, p_renter uuid, p_title text, p_price text, p_accept boolean default true) returns uuid language plpgsql as $$
declare v uuid; s text; q uuid; begin
  v := (app.api('listing_start', jsonb_build_object('account_id', p_lister)) ->> 'id')::uuid;
  perform app.api('listing_save', jsonb_build_object('account_id', p_lister, 'id', v, 'fields', jsonb_build_object('title', p_title, 'category_id', 'tools', 'place_id', 'toronto', 'condition', 'good', 'price_day', p_price, 'description', 'Clean, complete and ready to use for a weekend job around the house or the yard.')));
  insert into app.listing_photo (listing_id, storage_key, content_type, bytes) values (v, 'listing/yca/' || replace(v::text, '-', '') || '.jpg', 'image/jpeg', 1000);
  s := app.api('listing_submit', jsonb_build_object('account_id', p_lister, 'id', v)) ->> 'slug';
  q := (app.api('request_create', jsonb_build_object('slug', s, 'account_id', p_renter, 'start', pg_temp.d(4), 'end', pg_temp.d(5))) ->> 'id')::uuid;
  if p_accept then perform app.api('request_answer', jsonb_build_object('account_id', p_lister, 'id', q, 'action', 'accept')); end if;
  return q;
end $$;
select pg_temp.rental(:'l1', :'cr', 'Pressure washer for the deck', '35') as q1 \gset
select pg_temp.rental(:'l2', :'cr', 'Tile saw with water tray', '45') as q2 \gset
select pg_temp.rental(:'l2', :'cr', 'Long ladder for gutters', '20', false) as q3 \gset

select test.throws('the cart needs a pay link token', format($$select app.api('cart_begin', '{"account_id": "%s"}')$$, :'cr'), 'did not work');
select test.eq('two accepted rentals from two listers are ready', jsonb_array_length(app.api('cart', jsonb_build_object('account_id', :'cr')) -> 'ready'), 2);
select test.eq('the request still waiting is listed apart', jsonb_array_length(app.api('cart', jsonb_build_object('account_id', :'cr')) -> 'waiting'), 1);
update app.setting set value = '1' where key = 'cart_max_rentals';
select test.throws('the limit per checkout holds', format($$select app.api('cart_begin', '{"account_id": "%s", "token_sha256": "%s"}')$$, :'cr', encode(sha256('yc-0'::bytea), 'hex')), 'at most 1');
update app.setting set value = '10' where key = 'cart_max_rentals';
select app.api('cart_begin', jsonb_build_object('account_id', :'cr', 'token_sha256', encode(sha256('yc-1'::bytea), 'hex'))) as b \gset
select test.eq('one pay link for the sum of both', (:'b'::jsonb ->> 'amount_cents')::bigint, (select sum(total_cents)::bigint from app.rent_request where id in (:'q1', :'q2')));
select test.eq('the pay page lists both', jsonb_array_length(app.api('cart_view', jsonb_build_object('token_sha256', encode(sha256('yc-1'::bytea), 'hex'))) -> 'lines'), 2);
select test.ok('the terms are not signed yet', not (app.api('cart_view', jsonb_build_object('token_sha256', encode(sha256('yc-1'::bytea), 'hex'))) ->> 'signed')::boolean);
select test.ok('signing on the cart link starts with a rental in it', app.api('terms_begin', jsonb_build_object('token_sha256', encode(sha256('yc-1'::bytea), 'hex'))) ->> 'number' in ((select number from app.rent_request where id = :'q1'), (select number from app.rent_request where id = :'q2')));
update app.rent_request set signed_at = now() where id = :'q1';
select test.eq('the next unsigned rental comes next', app.api('terms_begin', jsonb_build_object('token_sha256', encode(sha256('yc-1'::bytea), 'hex'))) ->> 'number', (select number from app.rent_request where id = :'q2'));
update app.rent_request set signed_at = now() where id = :'q2';
select test.ok('all signed', (app.api('cart_view', jsonb_build_object('token_sha256', encode(sha256('yc-1'::bytea), 'hex'))) ->> 'signed')::boolean);
select app.payreq_attach((:'b'::jsonb ->> 'payreq_id')::uuid, 'pi_yc1');
select app.payreq_settle((:'b'::jsonb ->> 'payreq_id')::uuid, jsonb_build_object('id', 'pi_yc1', 'status', 'succeeded', 'amount', (:'b'::jsonb ->> 'amount_cents')::bigint, 'amount_received', (:'b'::jsonb ->> 'amount_cents')::bigint, 'currency', 'cad', 'charge_id', 'ch_yc1',
  'customer_id', 'cus_yc', 'method_id', 'pm_yc', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb));
select test.eq('both rentals are booked', (select count(*) from app.rent_request where id in (:'q1', :'q2') and status = 'confirmed'), 2::bigint);
select test.eq('with the one payment', (select count(distinct payment_id) from app.rent_request where id in (:'q1', :'q2')), 1::bigint);
select test.ok('each lister earns their own share', (select bool_and(lister_earnings_cents > 0) from app.rent_request where id in (:'q1', :'q2')));
select test.ok('the cart summary goes once', app.api('tick_market') -> 'notices' @> '[{"code": "renter_cart_paid"}]');
select test.eq('and only once', (select count(*) from jsonb_array_elements(app.api('tick_market') -> 'notices') x where x ->> 'code' = 'renter_cart_paid'), 0::bigint);
select test.ok('each rental still gets its own receipt and lister notice', app.api('tick_money') -> 'notices' @> '[{"code": "renter_payment_receipt"}, {"code": "lister_booking_confirmed"}]');
select test.eq('the cart is empty now', jsonb_array_length(app.api('cart', jsonb_build_object('account_id', :'cr')) -> 'ready'), 0);

-- a rental cancelled while the cart link was open: the link closes, so its price is never charged; the rest is paid with a new link
create function pg_temp.settle(b jsonb, p_intent text) returns jsonb language sql as $$
  select app.payreq_settle((b ->> 'payreq_id')::uuid, jsonb_build_object('id', p_intent, 'status', 'succeeded', 'amount', (b ->> 'amount_cents')::bigint, 'amount_received', (b ->> 'amount_cents')::bigint, 'currency', 'cad', 'charge_id', 'ch_' || p_intent,
    'customer_id', 'cus_yc', 'method_id', 'pm_yc', 'card', '{"brand": "visa", "last4": "4242", "exp_month": 12, "exp_year": 2030, "funding": "credit"}'::jsonb)) $$;
select pg_temp.rental(:'l1', :'cr', 'Hedge trimmer, cordless', '25') as q4 \gset
select pg_temp.rental(:'l2', :'cr', 'Wet and dry vacuum', '30') as q5 \gset
select app.api('cart_begin', jsonb_build_object('account_id', :'cr', 'token_sha256', encode(sha256('yc-2'::bytea), 'hex'))) as b2 \gset
select app.payreq_attach((:'b2'::jsonb ->> 'payreq_id')::uuid, 'pi_yc2');
update app.rent_request set status = 'cancelled' where id = :'q5';
select test.eq('a cancelled rental closes the cart link', pg_temp.settle(:'b2'::jsonb, 'pi_yc2') ->> 'reason', 'canceled');
select app.api('cart_begin', jsonb_build_object('account_id', :'cr', 'token_sha256', encode(sha256('yc-3'::bytea), 'hex'))) as b3 \gset
select test.eq('the new cart holds the rental that is left', (:'b3'::jsonb ->> 'count')::integer, 1);
select app.payreq_attach((:'b3'::jsonb ->> 'payreq_id')::uuid, 'pi_yc3'); select pg_temp.settle(:'b3'::jsonb, 'pi_yc3');
select test.eq('the open rental is booked', (select status from app.rent_request where id = :'q4'), 'confirmed');
-- the same moment: the link was being paid while the rental was cancelled, so the share goes back
select pg_temp.rental(:'l2', :'cr', 'Carpet cleaner, upright', '30') as q6 \gset
select app.api('cart_begin', jsonb_build_object('account_id', :'cr', 'token_sha256', encode(sha256('yc-4'::bytea), 'hex'))) as b4 \gset
select app.payreq_attach((:'b4'::jsonb ->> 'payreq_id')::uuid, 'pi_yc4');
update app.rent_request set status = 'cancelled' where id = :'q6';
update app.payment_request set status = 'open' where id = (:'b4'::jsonb ->> 'payreq_id')::uuid; select pg_temp.settle(:'b4'::jsonb, 'pi_yc4');
select test.eq('a share paid for a cancelled rental is refunded', (select amount_cents::bigint from app.refund_ask where request_id = :'q6'), (select total_cents::bigint from app.rent_request where id = :'q6'));
select test.ok('the staff rental page names the cart', app.door(test.mk_staff('YcaSup', 'support'), 'aal2', 'staff_read', 'request_more', jsonb_build_object('id', :'q4')) ->> 'cart' like 'AJC-%');
select test.throws('a listing with an open rental cannot turn sale-only', format($$select app.api('listing_sale_set', '{"account_id": "%s", "id": "%s", "sale_mode": "sell", "sale_price": "300"}')$$, :'l2', (select listing_id from app.rent_request where id = :'q3')), 'rentals open');
