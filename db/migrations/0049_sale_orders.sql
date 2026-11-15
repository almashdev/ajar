-- Marketplace parity, part 6: rent plus sell (YP-36). A listing may be for rent, for sale or both; clearance items are
-- marked down and final sale by default. A buyer pays on the same pay page as a purchase (AJS- numbers), stock comes
-- down when the payment lands, the lister hands the item over (or ships it), and the buyer may send it back inside
-- the return window for a full refund. Earnings join the lister balance once the window closes. Also: search sorts
-- and filters on prices converted to the base currency (YP-35 gap). New build of YORENT_PARITY, see docs/changes.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('sale_on', 'true', 'Sales: listers may sell items as well as rent them', 'listings', true),
  ('sale_return_days', '14', 'Sales: days after handover a buyer may send an item back for a full refund', 'returns', true),
  ('sale_clearance_final', 'true', 'Sales: clearance items are final sale (no return window)', 'returns', true),
  ('sale_handover_days', '7', 'Sales: days a lister has to hand over or ship a paid item before the buyer may cancel', 'returns', true),
  ('sale_return_confirm_days', '10', 'Sales: days a lister has to confirm a returned item before Support steps in', 'returns', false);

-- ------------------------------------------------------------------ listings for sale
alter table app.listing add column sale_mode text not null default 'rent' check (sale_mode in ('rent', 'sell', 'both')),
  add column sale_price_cents integer check (sale_price_cents is null or sale_price_cents between 100 and 100000000),
  add column sale_was_cents integer check (sale_was_cents is null or sale_was_cents between 100 and 100000000),
  add column sale_qty integer not null default 0 check (sale_qty between 0 and 10000),
  add column clearance boolean not null default false;
create index listing_for_sale on app.listing (category_id, published_at desc) where status = 'published' and sale_mode <> 'rent';

create sequence app.sale_number start 70001;
create table app.sale_order (
  id              uuid primary key default gen_random_uuid(),
  number          text not null unique default 'AJS-' || nextval('app.sale_number'),
  listing_id      uuid not null references app.listing (id),
  buyer_id        uuid not null references app.account (id),
  lister_id       uuid not null references app.account (id),
  title           text not null,
  qty             integer not null check (qty between 1 and 100),
  unit_cents      integer not null check (unit_cents > 0),
  subtotal_cents  integer not null check (subtotal_cents > 0),
  fee_cents       integer not null default 0 check (fee_cents >= 0),
  tax_cents       integer not null default 0 check (tax_cents >= 0),
  total_cents     integer not null check (total_cents > 0),
  commission_cents integer not null default 0 check (commission_cents >= 0),
  lister_earnings_cents integer not null default 0 check (lister_earnings_cents >= 0),
  currency        text not null check (currency ~ '^[A-Z]{3}$'),
  clearance       boolean not null default false,
  final_sale      boolean not null default false,
  return_days     integer not null default 14 check (return_days between 0 and 90),
  status          text not null default 'open' check (status in ('open', 'paid', 'handed_over', 'return_asked', 'returned', 'closed', 'cancelled', 'expired')),
  payment_id      uuid references app.payment (id),
  payout_id       uuid references app.payout (id),
  tracking        text check (tracking is null or length(tracking) <= 200),
  return_reason   text check (return_reason is null or length(return_reason) <= 500),
  cancel_reason   text check (cancel_reason is null or length(cancel_reason) <= 300),
  created_at      timestamptz not null default now(),
  paid_at         timestamptz,
  handed_at       timestamptz,
  return_asked_at timestamptz,
  returned_at     timestamptz,
  closed_at       timestamptz,
  cancelled_at    timestamptz,
  noticed_at      timestamptz,
  nudged_at       timestamptz,
  stuck_at        timestamptz
);
create index sale_order_listing on app.sale_order (listing_id, created_at desc);
create index sale_order_buyer on app.sale_order (buyer_id, created_at desc);
create index sale_order_lister on app.sale_order (lister_id, created_at desc);
create index sale_order_payment on app.sale_order (payment_id);
create index sale_order_payout on app.sale_order (payout_id);
create index sale_order_live on app.sale_order (status, paid_at) where status in ('open', 'paid', 'handed_over', 'return_asked');
create index sale_order_unnoticed on app.sale_order (paid_at) where status = 'paid' and noticed_at is null;

-- buyer and seller arrange the handover here; contact details stay masked as on rentals
create table app.sale_message (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references app.sale_order (id) on delete cascade,
  author_id  uuid not null references app.account (id),
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index sale_message_order on app.sale_message (order_id, created_at);
create index sale_message_author on app.sale_message (author_id);

-- refunds can belong to a sale order (the refund path and its webhook stay the same)
alter table app.refund_ask alter column request_id drop not null, add column sale_order_id uuid references app.sale_order (id),
  add constraint refund_ask_one_source check (request_id is not null or sale_order_id is not null);
create index refund_ask_sale on app.refund_ask (sale_order_id);

-- what is left to buy: the stock less the orders waiting on their pay link (2 hours)
create function app.sale_left(l app.listing) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select greatest(l.sale_qty - coalesce((select sum(qty) from app.sale_order o where o.listing_id = l.id and o.status = 'open' and o.created_at > now() - interval '2 hours'), 0), 0)::integer $$;
create function app.sale_return_until(o app.sale_order) returns timestamptz language sql immutable as $$
  select case when o.final_sale or o.handed_at is null then null else o.handed_at + make_interval(days => o.return_days) end $$;

create function app.sale_json(o app.sale_order) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', o.id, 'number', o.number, 'title', o.title, 'slug', l.slug, 'qty', o.qty, 'unit_cents', o.unit_cents, 'subtotal_cents', o.subtotal_cents, 'fee_cents', o.fee_cents,
    'tax_cents', o.tax_cents, 'total_cents', o.total_cents, 'commission_cents', o.commission_cents, 'lister_earnings_cents', o.lister_earnings_cents, 'currency', o.currency, 'clearance', o.clearance,
    'final_sale', o.final_sale, 'return_days', o.return_days, 'status', o.status, 'tracking', o.tracking, 'return_reason', o.return_reason, 'cancel_reason', o.cancel_reason, 'created_at', o.created_at,
    'paid_at', o.paid_at, 'handed_at', o.handed_at, 'return_asked_at', o.return_asked_at, 'returned_at', o.returned_at, 'closed_at', o.closed_at, 'cancelled_at', o.cancelled_at,
    'return_until', app.sale_return_until(o), 'place', (select name from app.place where id = l.place_id),
    'buyer', (select app.first_name(name) from app.account where id = o.buyer_id), 'lister', (select app.first_name(name) from app.account where id = o.lister_id),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('by', case when m.author_id = o.buyer_id then 'buyer' else 'seller' end, 'body', m.body, 'at', m.created_at) order by m.created_at), '[]'::jsonb)
      from (select * from app.sale_message where order_id = o.id order by created_at desc limit 30) m),
    'photo', (select jsonb_build_object('key', ph.storage_key, 'alt', ph.alt) from app.listing_photo ph where ph.listing_id = l.id and ph.status = 'ready' order by ph.sort, ph.created_at limit 1))
  from app.listing l where l.id = o.listing_id $$;

-- the lister's sale settings for one listing
create function app.api_listing_sale_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v_mode text := coalesce(nullif(p ->> 'sale_mode', ''), 'rent'); v_price integer; v_was integer; v_qty integer; v_clear boolean := coalesce((p ->> 'clearance')::boolean, false);
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') for update;
  if l.id is null then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  if v_mode not in ('rent', 'sell', 'both') then raise exception 'Choose rent, sell or both.' using errcode = 'P0001'; end if;
  if v_mode <> 'rent' and not app.setting_bool('sale_on') then raise exception 'Selling is switched off on Ajar for now.' using errcode = 'P0001'; end if;
  begin
    v_price := round(nullif(btrim(coalesce(p ->> 'sale_price', '')), '')::numeric * 100)::integer;
    v_was := round(nullif(btrim(coalesce(p ->> 'sale_was', '')), '')::numeric * 100)::integer;
    v_qty := coalesce(nullif(btrim(coalesce(p ->> 'sale_qty', '')), '')::integer, 1);
  exception when others then raise exception 'Write the prices in dollars and the quantity as a whole number.' using errcode = 'P0001';
  end;
  if v_mode <> 'rent' then
    if v_price is null or v_price < 100 or v_price > 100000000 then raise exception 'Write a sale price of at least $1.' using errcode = 'P0001'; end if;
    if v_qty < 0 or v_qty > 10000 then raise exception 'Write how many you have to sell (0 to 10,000).' using errcode = 'P0001'; end if;
    if v_clear and (v_was is null or v_was <= v_price) then raise exception 'For clearance, write the old price too; it must be above the sale price.' using errcode = 'P0001'; end if;
    if v_mode = 'sell' and exists (select 1 from app.rent_request q where q.listing_id = l.id and q.status in ('requested', 'accepted', 'confirmed', 'active')) then
      raise exception 'This item has rentals open. Choose "rent and sell" until they finish.' using errcode = 'P0001';
    end if;
  end if;
  update app.listing set sale_mode = v_mode, sale_price_cents = case when v_mode = 'rent' then sale_price_cents else v_price end, sale_was_cents = case when v_clear then v_was end,
    sale_qty = case when v_mode = 'rent' then sale_qty else v_qty end, clearance = v_mode <> 'rent' and v_clear, updated_at = now() where id = l.id;
  insert into app.audit_log (actor, action, subject, detail) values ('account:' || l.account_id, 'listing.sale', l.id::text, jsonb_build_object('mode', v_mode, 'price_cents', v_price, 'qty', v_qty, 'clearance', v_clear));
  return jsonb_build_object('ok', true, 'missing', to_jsonb(app.listing_missing(l.id)));
end $$;

-- a buyer starts an order: the price is worked out here (service fee and tax as for rentals, commission per category)
-- and a pay link for the order is made; the stock is held for the link's two hours
create function app.api_sale_begin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; l app.listing; o app.sale_order; v_qty integer := coalesce(nullif(p ->> 'qty', '')::integer, 1); v_sub integer; v_fee integer; v_tax integer := 0; v_com integer; r record; v_req uuid; v_cur text;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null or a.suspended_at is not null or a.deleted_at is not null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if not app.setting_bool('sale_on') then raise exception 'Buying is switched off on Ajar for now.' using errcode = 'P0001'; end if;
  select * into l from app.listing where slug = p ->> 'slug' for update;
  if l.id is null or l.status <> 'published' or l.sale_mode = 'rent' or l.sale_price_cents is null then raise exception 'This item is not for sale.' using errcode = 'P0001'; end if;
  if l.account_id = a.id then raise exception 'This is your own listing.' using errcode = 'P0001'; end if;
  if v_qty < 1 or v_qty > 100 then raise exception 'Choose how many to buy (1 to 100).' using errcode = 'P0001'; end if;
  if v_qty > app.sale_left(l) then raise exception '%', case when app.sale_left(l) = 0 then 'Sold out. Save the listing to hear when it is back.' else 'Only ' || app.sale_left(l) || ' left to buy.' end using errcode = 'P0001'; end if;
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  v_cur := app.listing_currency(l);
  v_sub := l.sale_price_cents * v_qty;
  v_fee := round(v_sub * app.renter_fee_bps_for(l.account_id, l.category_id) / 10000.0)::integer;
  for r in select * from app.tax_rule where active loop
    v_tax := v_tax + round((case r.applies_to when 'fee' then v_fee when 'rental' then v_sub else v_sub + v_fee end) * r.bps / 10000.0)::integer;
  end loop;
  v_com := least(v_sub, greatest(round(v_sub * app.commission_bps_for(l.account_id, l.category_id) / 10000.0)::integer, app.from_base(coalesce(app.setting_int('commission_min_cents'), 0), v_cur)::integer));
  insert into app.sale_order (listing_id, buyer_id, lister_id, title, qty, unit_cents, subtotal_cents, fee_cents, tax_cents, total_cents, commission_cents, lister_earnings_cents, currency, clearance, final_sale, return_days)
    values (l.id, a.id, l.account_id, left(l.title, 120), v_qty, l.sale_price_cents, v_sub, v_fee, v_tax, v_sub + v_fee + v_tax, v_com, v_sub - v_com, v_cur, l.clearance,
      l.clearance and app.setting_bool('sale_clearance_final'), coalesce(app.setting_int('sale_return_days'), 14)) returning * into o;
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at)
    values (p ->> 'token_sha256', o.number, a.id, 'charge', o.total_cents, left('Order ' || o.number || ': ' || o.title, 300), now() + interval '2 hours') returning id into v_req;
  return jsonb_build_object('paid', false, 'payreq_id', v_req, 'reference', o.number, 'amount_cents', o.total_cents, 'currency', lower(o.currency), 'title', 'Order ' || o.number || ': ' || o.title,
    'party', jsonb_build_object('id', a.id, 'email', a.email, 'name', a.name), 'customer_id', (select customer_id from app.payment_customer where party_id = a.id));
exception when invalid_text_representation then raise exception 'Choose how many to buy.' using errcode = 'P0001';
end $$;

-- the pay page for an order (the same page and card frame as a purchase)
create function app.api_sale_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('number', o.number, 'kind', 'sale', 'title', o.qty || ' × ' || o.title, 'amount_cents', o.total_cents, 'currency', o.currency, 'status', o.status, 'id', o.id,
    'final_sale', o.final_sale, 'return_days', o.return_days, 'subtotal_cents', o.subtotal_cents, 'fee_cents', o.fee_cents, 'tax_cents', o.tax_cents)
  from app.payment_request f join app.sale_order o on o.number = f.reference where f.token_sha256 = p ->> 'token_sha256' $$;

-- the order is paid: stock comes down once (the pay page and the webhook both end here)
create function app.sale_paid() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare o app.sale_order; v_left integer;
begin
  if new.status = 'paid' and old.status is distinct from 'paid' and new.kind = 'charge' and new.reference like 'AJS-%' then
    update app.sale_order set status = 'paid', paid_at = now(), payment_id = new.payment_id where number = new.reference and status in ('open', 'expired') returning * into o;
    if o.id is null then return new; end if;
    select sale_qty into v_left from app.listing where id = o.listing_id for update;
    -- two buyers paid for the last one: Support sorts it out with the seller (refund or find another)
    if v_left < o.qty then
      insert into app.todo (title, priority, source, kind, role, url, subject) values ('Check stock: order ' || o.number || ' was paid with too few left', 1, 'payment', 'sale_oversold', 'support', '/staff/sales', 'oversold:' || o.id)
        on conflict (subject) where done_at is null do nothing;
    end if;
    update app.listing set sale_qty = greatest(sale_qty - o.qty, 0), updated_at = now() where id = o.listing_id;
    perform app.act('money', 'Order ' || o.number || ' was paid', '/staff/sales', 'paid', 'sale_order', o.id::text);
    perform app.live_bump(array['requests']);
  end if;
  return new;
end $$;
create trigger payment_request_sale_paid after update of status on app.payment_request for each row execute function app.sale_paid();

-- a refund of the whole order through the refund queue (approved by the rules); with no card payment, Finance does it by hand
create function app.sale_refund(o app.sale_order, p_reason text) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare y app.payment; v_cents bigint;
begin
  select * into y from app.payment where id = o.payment_id and kind = 'charge' and status = 'succeeded';
  v_cents := least(o.total_cents, coalesce(app.refund_left(y.id), 0));
  if y.id is null or v_cents <= 0 then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Refund order ' || o.number || ' by hand (' || trim(to_char(o.total_cents / 100.0, 'FM999999990.00')) || ' ' || o.currency || ')', 1, 'payment', 'sale_refund', 'finance', '/staff/sales', 'sale-refund:' || o.id)
      on conflict (subject) where done_at is null do nothing;
    return;
  end if;
  insert into app.refund_ask (sale_order_id, payment_id, amount_cents, reason, status, decided_at) values (o.id, y.id, v_cents, left(p_reason, 500), 'approved', now());
  insert into app.audit_log (actor, action, subject, detail) values ('rules', 'refund.ask', o.id::text, jsonb_build_object('number', o.number, 'amount_cents', v_cents));
end $$;
select pg_temp.patch_fn('app.api_refund_result(jsonb)'::regprocedure, $o$  if a.id is null then return jsonb_build_object('ok', false); end if;$o$,
  $n$  if a.id is null then return jsonb_build_object('ok', false); end if;
  if a.sale_order_id is not null then
    if a.status = 'failed' then
      insert into app.todo (title, priority, source, kind, role, url, subject) values ('A refund on ' || (select number from app.sale_order where id = a.sale_order_id) || ' failed at the payment provider', 1, 'payment', 'refund_failed', 'finance', '/staff/sales', 'refund:' || a.id)
        on conflict (subject) where done_at is null do nothing;
    end if;
    if a.status <> 'done' then return jsonb_build_object('ok', true); end if;
    update app.refund_ask set noticed_at = now() where id = a.id;
    return (select jsonb_build_object('ok', true, 'notice', jsonb_build_object('code', 'buyer_sale_refunded', 'to', jsonb_build_array(b.email),
      'data', jsonb_build_object('first', app.first_name(b.name), 'title', o.title, 'number', o.number, 'amount_cents', a.amount_cents, 'currency', o.currency)))
      from app.sale_order o join app.account b on b.id = o.buyer_id where o.id = a.sale_order_id);
  end if;$n$);
select pg_temp.patch_fn('app.refund_to_wallet()'::regprocedure, $o$coalesce((select currency from app.rent_request where id = new.request_id), app.base_currency()) = app.base_currency() then$o$,
  $n$coalesce((select currency from app.rent_request where id = new.request_id), (select currency from app.sale_order where id = new.sale_order_id), app.base_currency()) = app.base_currency() then$n$);
select pg_temp.patch_fn('app.refund_to_wallet()'::regprocedure, $o$'Refund for rental ' || coalesce((select number from app.rent_request where id = new.request_id), '')$o$,
  $n$coalesce('Refund for rental ' || (select number from app.rent_request where id = new.request_id), 'Refund for order ' || (select number from app.sale_order where id = new.sale_order_id), 'Refund')$n$);

-- what a member does with an order: the lister hands over or ships (tracking optional), the buyer asks to return it
-- inside the window, the lister confirms the item came back (full refund, stock back), either side cancels before
-- handover (the buyer only once the handover days have passed)
create function app.api_sale_act(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare o app.sale_order; v_me uuid := app.uuid_of(p, 'account_id'); v_what text := p ->> 'what'; b app.account; s app.account; v_n jsonb := '[]'; v_text text := btrim(coalesce(p ->> 'text', ''));
begin
  select * into o from app.sale_order where id = app.uuid_of(p, 'id') and v_me in (buyer_id, lister_id) for update;
  if o.id is null then raise exception 'That order was not found.' using errcode = 'P0001'; end if;
  select * into b from app.account where id = o.buyer_id; select * into s from app.account where id = o.lister_id;
  if v_what = 'handed' then
    if v_me <> o.lister_id then raise exception 'Only the seller marks the item handed over.' using errcode = 'P0001'; end if;
    if o.status <> 'paid' then raise exception 'This order is not waiting for handover.' using errcode = 'P0001'; end if;
    update app.sale_order set status = 'handed_over', handed_at = now(), tracking = nullif(left(app.mask_contact(v_text), 200), '') where id = o.id returning * into o;
    update app.todo set done_at = now() where subject = 'sale-stuck:' || o.id and done_at is null;
    v_n := jsonb_build_array(jsonb_build_object('code', 'buyer_sale_handed', 'to', jsonb_build_array(b.email), 'data', jsonb_build_object('first', app.first_name(b.name), 'title', o.title, 'number', o.number,
      'tracking', o.tracking, 'final_sale', o.final_sale, 'return_until', app.sale_return_until(o), 'return_days', o.return_days)));
  elsif v_what = 'return' then
    if v_me <> o.buyer_id then raise exception 'Only the buyer asks for a return.' using errcode = 'P0001'; end if;
    if o.status <> 'handed_over' then raise exception 'A return can be asked once the item is handed over.' using errcode = 'P0001'; end if;
    if o.final_sale then raise exception 'Clearance items are final sale and cannot be returned.' using errcode = 'P0001'; end if;
    if now() > app.sale_return_until(o) then raise exception 'The return window closed on %.', to_char(app.sale_return_until(o) at time zone 'America/Toronto', 'FMMonth FMDD') using errcode = 'P0001'; end if;
    if length(v_text) < 5 then raise exception 'Tell the seller why you are sending it back (a few words).' using errcode = 'P0001'; end if;
    update app.sale_order set status = 'return_asked', return_asked_at = now(), return_reason = left(app.mask_contact(v_text), 500) where id = o.id returning * into o;
    v_n := jsonb_build_array(jsonb_build_object('code', 'lister_sale_return_asked', 'to', jsonb_build_array(s.email), 'data', jsonb_build_object('first', app.first_name(s.name), 'title', o.title, 'number', o.number, 'reason', o.return_reason)),
      jsonb_build_object('code', 'buyer_sale_return_asked', 'to', jsonb_build_array(b.email), 'data', jsonb_build_object('first', app.first_name(b.name), 'title', o.title, 'number', o.number)));
  elsif v_what = 'received' then
    if v_me <> o.lister_id then raise exception 'Only the seller confirms the item came back.' using errcode = 'P0001'; end if;
    if o.status <> 'return_asked' then raise exception 'There is no return waiting on this order.' using errcode = 'P0001'; end if;
    update app.sale_order set status = 'returned', returned_at = now(), lister_earnings_cents = 0, commission_cents = 0 where id = o.id returning * into o;
    update app.listing set sale_qty = least(sale_qty + o.qty, 10000), updated_at = now() where id = o.listing_id;
    update app.todo set done_at = now() where subject = 'sale-return:' || o.id and done_at is null;
    perform app.sale_refund(o, 'Returned item, order ' || o.number);
    v_n := jsonb_build_array(jsonb_build_object('code', 'buyer_sale_returned', 'to', jsonb_build_array(b.email), 'data', jsonb_build_object('first', app.first_name(b.name), 'title', o.title, 'number', o.number, 'total_cents', o.total_cents, 'currency', o.currency)));
  elsif v_what = 'cancel' then
    if o.status <> 'paid' then raise exception 'Only a paid order not yet handed over can be cancelled.' using errcode = 'P0001'; end if;
    if v_me = o.buyer_id and o.paid_at > now() - make_interval(days => coalesce(app.setting_int('sale_handover_days'), 7)) then
      raise exception 'The seller has until % to hand it over. Message them first; you can cancel after that.', to_char((o.paid_at + make_interval(days => coalesce(app.setting_int('sale_handover_days'), 7))) at time zone 'America/Toronto', 'FMMonth FMDD') using errcode = 'P0001';
    end if;
    update app.sale_order set status = 'cancelled', cancelled_at = now(), cancel_reason = nullif(left(app.mask_contact(v_text), 300), ''), lister_earnings_cents = 0, commission_cents = 0 where id = o.id returning * into o;
    update app.listing set sale_qty = least(sale_qty + o.qty, 10000), updated_at = now() where id = o.listing_id;
    update app.todo set done_at = now() where subject = 'sale-stuck:' || o.id and done_at is null;
    perform app.sale_refund(o, 'Order ' || o.number || ' cancelled before handover');
    v_n := jsonb_build_array(jsonb_build_object('code', 'buyer_sale_cancelled', 'to', jsonb_build_array(b.email), 'data', jsonb_build_object('first', app.first_name(b.name), 'title', o.title, 'number', o.number, 'total_cents', o.total_cents, 'currency', o.currency, 'by', case when v_me = o.buyer_id then 'buyer' else 'seller' end)),
      jsonb_build_object('code', 'lister_sale_cancelled', 'to', jsonb_build_array(s.email), 'data', jsonb_build_object('first', app.first_name(s.name), 'title', o.title, 'number', o.number, 'by', case when v_me = o.buyer_id then 'buyer' else 'seller' end)));
  elsif v_what = 'message' then
    if o.status in ('open', 'expired') then raise exception 'Messages open once the order is paid.' using errcode = 'P0001'; end if;
    if length(v_text) < 1 then raise exception 'Write a message.' using errcode = 'P0001'; end if;
    if not app.rate_check('sale_message:' || v_me, 30, '1 hour') then raise exception 'Too many messages. Wait a while.' using errcode = 'P0001'; end if;
    insert into app.sale_message (order_id, author_id, body) values (o.id, v_me, left(app.mask_contact(v_text), 2000));
    v_n := jsonb_build_array(jsonb_build_object('code', case when v_me = o.buyer_id then 'lister_sale_message' else 'buyer_sale_message' end,
      'to', jsonb_build_array(case when v_me = o.buyer_id then s.email else b.email end), 'data', jsonb_build_object('first', app.first_name(case when v_me = o.buyer_id then s.name else b.name end),
      'title', o.title, 'number', o.number, 'message', left(app.mask_contact(v_text), 500))));
    return jsonb_build_object('ok', true, 'status', o.status, 'notices', v_n);
  else raise exception 'That cannot be done here.' using errcode = 'P0001';
  end if;
  insert into app.audit_log (actor, action, subject, detail) values ('account:' || v_me, 'sale.' || v_what, o.id::text, jsonb_build_object('number', o.number, 'status', o.status));
  perform app.live_bump(array['requests']);
  return jsonb_build_object('ok', true, 'status', o.status, 'notices', v_n);
end $$;

-- a member's orders: what they bought and what they sold
create function app.api_sale_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'bought', (select coalesce(jsonb_agg(app.sale_json(o) order by o.created_at desc), '[]'::jsonb) from (select * from app.sale_order where buyer_id = app.uuid_of(p, 'account_id') and status <> 'open' and status <> 'expired' order by created_at desc limit 100) o),
    'sold', (select coalesce(jsonb_agg(app.sale_json(o) order by o.created_at desc), '[]'::jsonb) from (select * from app.sale_order where lister_id = app.uuid_of(p, 'account_id') and status <> 'open' and status <> 'expired' order by created_at desc limit 100) o),
    'handover_days', coalesce(app.setting_int('sale_handover_days'), 7)) $$;

-- the market tick: receipts and new-sale emails, handover nudges, closed windows (earnings become available), returns
-- nobody confirmed, and pay links that ran out
create function app.api_tick_market(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb := '[]'; r record; v_hand integer := coalesce(app.setting_int('sale_handover_days'), 7); v_conf integer := coalesce(app.setting_int('sale_return_confirm_days'), 10);
begin
  for r in update app.sale_order o set noticed_at = now() where o.id in (select id from app.sale_order where status <> 'open' and paid_at is not null and noticed_at is null order by paid_at limit 50 for update skip locked) returning o.* loop
    v := v || (select jsonb_build_array(
      jsonb_build_object('code', 'buyer_sale_paid', 'to', jsonb_build_array(b.email), 'data', jsonb_build_object('first', app.first_name(b.name), 'title', r.title, 'number', r.number, 'qty', r.qty, 'total_cents', r.total_cents, 'currency', r.currency,
        'final_sale', r.final_sale, 'return_days', r.return_days, 'handover_days', v_hand, 'place', (select pl.name from app.listing l join app.place pl on pl.id = l.place_id where l.id = r.listing_id))),
      jsonb_build_object('code', 'lister_sale_new', 'to', jsonb_build_array(s.email), 'data', jsonb_build_object('first', app.first_name(s.name), 'title', r.title, 'number', r.number, 'qty', r.qty, 'subtotal_cents', r.subtotal_cents,
        'commission_cents', r.commission_cents, 'lister_earnings_cents', r.lister_earnings_cents, 'currency', r.currency, 'handover_days', v_hand, 'left', (select sale_qty from app.listing where id = r.listing_id))))
      from app.account b, app.account s where b.id = r.buyer_id and s.id = r.lister_id);
  end loop;
  -- paid but not handed over: a nudge after half the days, then Support and the buyer hear at the end
  for r in update app.sale_order o set nudged_at = now() where o.status = 'paid' and o.nudged_at is null and o.paid_at < now() - make_interval(days => greatest(v_hand / 2, 1)) returning o.* loop
    v := v || (select jsonb_build_array(jsonb_build_object('code', 'lister_sale_handover_due', 'to', jsonb_build_array(s.email), 'data', jsonb_build_object('first', app.first_name(s.name), 'title', r.title, 'number', r.number,
      'due', (r.paid_at + make_interval(days => v_hand)) at time zone 'America/Toronto'))) from app.account s where s.id = r.lister_id);
  end loop;
  for r in update app.sale_order o set stuck_at = now() where o.status = 'paid' and o.stuck_at is null and o.paid_at < now() - make_interval(days => v_hand) returning o.* loop
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Order ' || r.number || ' is paid but not handed over after ' || v_hand || ' days', 2, 'payment', 'sale_stuck', 'support', '/staff/sales', 'sale-stuck:' || r.id)
      on conflict (subject) where done_at is null do nothing;
    v := v || (select jsonb_build_array(jsonb_build_object('code', 'buyer_sale_may_cancel', 'to', jsonb_build_array(b.email), 'data', jsonb_build_object('first', app.first_name(b.name), 'title', r.title, 'number', r.number)),
      jsonb_build_object('code', 'staff_sale_stuck', 'to', app.staff_emails('admin', 'support'), 'data', jsonb_build_object('title', r.title, 'number', r.number, 'days', v_hand))) from app.account b where b.id = r.buyer_id);
  end loop;
  -- the window closed (or a final sale was handed over): the sale is final and the earnings are available
  for r in update app.sale_order o set status = 'closed', closed_at = now() where o.status = 'handed_over' and (o.final_sale or o.handed_at + make_interval(days => o.return_days) < now()) returning o.* loop
    v := v || (select jsonb_build_array(jsonb_build_object('code', 'lister_sale_final', 'to', jsonb_build_array(s.email), 'data', jsonb_build_object('first', app.first_name(s.name), 'title', r.title, 'number', r.number,
      'lister_earnings_cents', r.lister_earnings_cents, 'currency', r.currency))) from app.account s where s.id = r.lister_id);
  end loop;
  -- a return the seller has not confirmed: Support follows up
  for r in update app.sale_order o set stuck_at = now() where o.status = 'return_asked' and o.return_asked_at < now() - make_interval(days => v_conf) and (o.stuck_at is null or o.stuck_at < o.return_asked_at) returning o.* loop
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Return on order ' || r.number || ' is not confirmed by the seller', 2, 'payment', 'sale_return', 'support', '/staff/sales', 'sale-return:' || r.id)
      on conflict (subject) where done_at is null do nothing;
    v := v || jsonb_build_array(jsonb_build_object('code', 'staff_sale_return_stuck', 'to', app.staff_emails('admin', 'support'), 'data', jsonb_build_object('title', r.title, 'number', r.number, 'days', v_conf)));
  end loop;
  update app.sale_order set status = 'expired' where status = 'open' and created_at < now() - interval '3 hours';
  return jsonb_build_object('notices', v);
end $$;

-- ------------------------------------------------------------------ the lister balance holds sales too
create or replace function app.lister_balance(p_lister uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with e as (
    select q.id, q.number, (select title from app.listing where id = q.listing_id) title, q.end_date, q.start_date, q.lister_earnings_cents earnings, q.subtotal_cents rental, coalesce(q.commission_cents, 0) commission, q.payout_id, q.closed_at,
      case when q.status in ('confirmed', 'active', 'returned') then 'pending' when q.status in ('closed', 'cancelled') and q.payout_id is null then 'available' else 'other' end bucket, 'rental' kind
    from app.rent_request q where q.lister_id = p_lister and q.payment_id is not null and (q.status in ('confirmed', 'active', 'returned', 'closed') or (q.status = 'cancelled' and coalesce(q.lister_earnings_cents, 0) > 0))
    union all
    select o.id, o.number, o.title, coalesce(o.closed_at, o.paid_at)::date, o.paid_at::date, o.lister_earnings_cents, o.subtotal_cents, o.commission_cents, o.payout_id, o.closed_at,
      case when o.status in ('paid', 'handed_over', 'return_asked') then 'pending' when o.status = 'closed' and o.payout_id is null then 'available' else 'other' end, 'sale'
    from app.sale_order o where o.lister_id = p_lister and o.status in ('paid', 'handed_over', 'return_asked', 'closed') and o.paid_at is not null
  )
  select jsonb_build_object(
    'pending_cents', coalesce(sum(e.earnings) filter (where e.bucket = 'pending'), 0),
    'available_cents', coalesce(sum(e.earnings) filter (where e.bucket = 'available'), 0),
    'withdrawn_cents', coalesce(sum(e.earnings) filter (where e.payout_id is not null and (select o.status from app.payout o where o.id = e.payout_id) <> 'canceled'), 0),
    'fees_owed_cents', (select coalesce(sum(f.amount_cents), 0) from app.lister_fee_due f where f.lister_id = p_lister and f.settled_at is null),
    'sent_cents', coalesce((select sum(o.amount_cents - o.reversed_cents) from app.payout o where o.party_id = p_lister and o.status = 'sent'), 0),
    'rows', coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'number', e.number, 'kind', e.kind, 'title', e.title, 'end_date', e.end_date, 'earnings_cents', e.earnings, 'rental_cents', e.rental, 'commission_cents', e.commission, 'start_date', e.start_date,
       'state', case when e.payout_id is not null then coalesce((select o.status from app.payout o where o.id = e.payout_id), 'pending') when e.bucket = 'available' then 'available' else 'pending' end) order by e.end_date desc) filter (where true), '[]'::jsonb))
  from e $$;

create or replace function app.lister_withdraw(p_lister uuid) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_min bigint := coalesce(app.setting_int('payout_min_cents'), 0); v_days integer := coalesce(app.setting_int('payout_min_days'), 0); v_sum bigint; r record; v_payout uuid; n integer := 0; v_last timestamptz; v_owed bigint; v_take bigint; v_first uuid; v_used uuid[] := '{}'; v_used_sales uuid[] := '{}';
begin
  perform 1 from app.account where id = p_lister for update;
  select coalesce(sum(lister_earnings_cents), 0) + coalesce((select sum(lister_earnings_cents) from app.sale_order where lister_id = p_lister and status = 'closed' and payment_id is not null and payout_id is null), 0)
    into v_sum from app.rent_request where lister_id = p_lister and status in ('closed', 'cancelled') and payment_id is not null and payout_id is null;
  if v_sum <= 0 then raise exception 'There is nothing to withdraw yet. Money becomes available when a rental closes or a sale is final.' using errcode = 'P0001'; end if;
  select coalesce(sum(amount_cents), 0) into v_owed from app.lister_fee_due where lister_id = p_lister and settled_at is null;
  if v_owed >= v_sum then raise exception 'Fees from rentals paid in cash at pickup ($%) come out of your earnings first, so nothing is left to withdraw yet.', trim(to_char(v_owed / 100.0, 'FM999990.00')) using errcode = 'P0001'; end if;
  v_sum := v_sum - v_owed;
  if v_sum < v_min then raise exception 'The smallest withdrawal is $%. Your available balance is $%.', trim(to_char(v_min / 100.0, 'FM999990.00')), trim(to_char(v_sum / 100.0, 'FM999990.00')) using errcode = 'P0001'; end if;
  select max(created_at) into v_last from app.payout where party_id = p_lister and status <> 'canceled';
  if v_days > 0 and v_last is not null and v_last > now() - make_interval(days => v_days) then
    raise exception 'You can withdraw once every % days. The next withdrawal is possible on %.', v_days, to_char((v_last + make_interval(days => v_days)) at time zone 'America/Toronto', 'FMMonth FMDD') using errcode = 'P0001';
  end if;
  for r in select id, number, payment_id, lister_earnings_cents, currency, closed_at, 'rental' kind from app.rent_request where lister_id = p_lister and status in ('closed', 'cancelled') and payment_id is not null and payout_id is null and coalesce(lister_earnings_cents, 0) > 0
           union all
           select id, number, payment_id, lister_earnings_cents, currency, closed_at, 'sale' from app.sale_order where lister_id = p_lister and status = 'closed' and payment_id is not null and payout_id is null and lister_earnings_cents > 0
           order by closed_at loop
    v_take := least(v_owed, r.lister_earnings_cents); v_owed := v_owed - v_take;
    if r.lister_earnings_cents - v_take <= 0 then
      if r.kind = 'sale' then v_used_sales := v_used_sales || r.id; else v_used := v_used || r.id; end if;
      continue;
    end if;
    v_payout := app.payout_queue(jsonb_build_object('party_id', p_lister, 'reference', r.number, 'source_payment', r.payment_id, 'amount_cents', r.lister_earnings_cents - v_take, 'currency', lower(r.currency), 'eligible_at', now()));
    if r.kind = 'sale' then update app.sale_order set payout_id = v_payout where id = r.id; else update app.rent_request set payout_id = v_payout where id = r.id; end if;
    v_first := coalesce(v_first, v_payout);
    n := n + 1;
  end loop;
  update app.rent_request set payout_id = v_first where id = any (v_used);
  update app.sale_order set payout_id = v_first where id = any (v_used_sales);
  update app.lister_fee_due set settled_at = now(), payout_id = v_first where lister_id = p_lister and settled_at is null;
  return jsonb_build_object('payouts', n, 'amount_cents', v_sum, 'account_ready', coalesce((select payouts_enabled from app.connect_account where party_id = p_lister), false));
end $$;

-- ------------------------------------------------------------------ listings: sale fields everywhere they are read
select pg_temp.patch_fn('app.listing_missing(uuid)'::regprocedure, $o$  if l.price_day_cents is null then m := m || 'Price per day'::text; end if;$o$,
  $n$  if l.price_day_cents is null and l.sale_mode <> 'sell' then m := m || 'Price per day'::text; end if;
  if l.sale_mode <> 'rent' and l.sale_price_cents is null then m := m || 'Sale price'::text; end if;$n$);
select pg_temp.patch_fn('app.listing_card(app.listing)'::regprocedure, $o$'currency', app.listing_currency(l), 'category_id', l.category_id,$o$,
  $n$'currency', app.listing_currency(l), 'sale_mode', l.sale_mode, 'sale_price_cents', case when l.sale_mode <> 'rent' then l.sale_price_cents end, 'sale_was_cents', case when l.clearance then l.sale_was_cents end,
    'clearance', l.clearance and l.sale_mode <> 'rent', 'sold_out', l.sale_mode <> 'rent' and l.sale_qty = 0, 'category_id', l.category_id,$n$);
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $o$'checkout_steps', app.checkout_steps_for(l.category_id), 'units', l.units,$o$,
  $n$'checkout_steps', app.checkout_steps_for(l.category_id), 'sale', case when l.sale_mode <> 'rent' and app.setting_bool('sale_on') then jsonb_build_object('mode', l.sale_mode, 'price_cents', l.sale_price_cents, 'was_cents', case when l.clearance then l.sale_was_cents end,
    'clearance', l.clearance, 'left', app.sale_left(l), 'final_sale', l.clearance and app.setting_bool('sale_clearance_final'), 'return_days', coalesce(app.setting_int('sale_return_days'), 14)) end, 'units', l.units,$n$);
select pg_temp.patch_fn('app.listing_mine_json(app.listing)'::regprocedure, $o$'pay_at_pickup', l.pay_at_pickup, 'currency',$o$,
  $n$'pay_at_pickup', l.pay_at_pickup, 'sale_mode', l.sale_mode, 'sale_price_cents', l.sale_price_cents, 'sale_was_cents', l.sale_was_cents, 'sale_qty', l.sale_qty, 'clearance', l.clearance, 'sale_on', app.setting_bool('sale_on'), 'currency',$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure, $o$  v_answers := app.checkout_answers_check($o$,
  $n$  if l.sale_mode = 'sell' then raise exception 'This item is for sale only. Buy it from the listing page.' using errcode = 'P0001'; end if;
  v_answers := app.checkout_answers_check($n$);
select pg_temp.patch_fn('app.privacy_export(uuid)'::regprocedure, $o$    'messages', (select coalesce(jsonb_agg(jsonb_build_object('rental', q.number$o$,
  $n$    'orders', (select coalesce(jsonb_agg(jsonb_build_object('number', o.number, 'title', o.title, 'qty', o.qty, 'total_cents', o.total_cents, 'currency', o.currency, 'status', o.status, 'paid_at', o.paid_at,
      'role', case when o.buyer_id = p_account then 'buyer' else 'seller' end) order by o.created_at), '[]'::jsonb) from app.sale_order o where (o.buyer_id = p_account or o.lister_id = p_account) and o.paid_at is not null),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('rental', q.number$n$);

-- search (YP-35 gap fixed here): sort, filter and the price facts use prices converted to the base currency; "for
-- sale" shows items to buy, sorted and filtered by their sale price; sold-out sale-only items leave the results
create or replace function app.api_listing_search(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare
  v_cat text := nullif(p ->> 'category', ''); v_place text := nullif(p ->> 'place', ''); v_q text := nullif(btrim(left(coalesce(p ->> 'q', ''), 80)), '');
  v_sort text := coalesce(p ->> 'sort', 'newest'); v_per integer := least(greatest(coalesce((p ->> 'per')::integer, 24), 1), 60); v_page integer := greatest(coalesce((p ->> 'page')::integer, 1), 1);
  v_rows jsonb; v_facts jsonb; v_attrs jsonb := case when jsonb_typeof(p -> 'attrs') = 'object' and p -> 'attrs' <> '{}'::jsonb then p -> 'attrs' end; v_filters jsonb := '[]'::jsonb;
  v_buy boolean := coalesce(p ->> 'sale', '') = 'buy' and app.setting_bool('sale_on'); v_clear boolean := coalesce(p ->> 'sale', '') = 'clearance' and app.setting_bool('sale_on');
  v_min bigint := case when coalesce(p ->> 'price_min', '') ~ '^[0-9]{1,7}$' then (p ->> 'price_min')::bigint * 100 end;
  v_max bigint := case when coalesce(p ->> 'price_max', '') ~ '^[0-9]{1,7}$' then (p ->> 'price_max')::bigint * 100 end;
begin
  v_buy := v_buy or v_clear;
  with m as (
    select l, app.to_base(case when v_buy then l.sale_price_cents else l.price_day_cents end, app.listing_currency(l)) as base_cents from app.listing l
    where l.status = 'published' and (v_cat is null or l.category_id = v_cat) and (v_place is null or l.place_id = v_place)
      and (case when v_buy then l.sale_mode <> 'rent' and l.sale_qty > 0 and (not v_clear or l.clearance) else l.sale_mode <> 'sell' or l.sale_qty > 0 end)
      and (v_q is null or l.title ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%' or l.description ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%')
      and (v_attrs is null or not exists (select 1 from jsonb_each_text(v_attrs) f where not exists (select 1 from app.listing_attribute la join app.category_attribute ca on ca.id = la.attribute_id
        where la.listing_id = l.id and ca.key = f.key and ca.category_id = l.category_id and la.value = f.value)))
  ), f as (
    select * from m where (v_min is null or m.base_cents >= v_min) and (v_max is null or m.base_cents <= v_max)
  ), o as (
    select f.l, row_number() over (order by case when v_sort = 'newest' and app.featured_at((f.l).id, 'category') then 0 else 1 end, case when v_sort = 'price_asc' then f.base_cents end asc nulls last, case when v_sort = 'price_desc' then f.base_cents end desc nulls last, (f.l).published_at desc, (f.l).id) rn from f
  )
  select (select coalesce(jsonb_agg(app.listing_card(o.l) order by o.rn), '[]'::jsonb) from o where o.rn > (v_page - 1) * v_per and o.rn <= v_page * v_per),
         (select jsonb_build_object('count', count(*), 'min_cents', min(f.base_cents), 'max_cents', max(f.base_cents),
            'median_cents', (percentile_cont(0.5) within group (order by f.base_cents))::integer, 'newest_at', max((f.l).published_at), 'weekly_count', count(*) filter (where (f.l).price_week_cents is not null),
            'listers', count(distinct (f.l).account_id), 'lastmod', max((f.l).updated_at), 'currency', app.base_currency(), 'for_sale', v_buy) from f)
    into v_rows, v_facts;
  if v_cat is not null then
    select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'kind', c.kind, 'values', (select coalesce(jsonb_agg(jsonb_build_object('value', z.value, 'count', z.n) order by z.value), '[]'::jsonb)
        from (select x.value, count(*) n from app.listing_attribute x join app.listing l on l.id = x.listing_id where x.attribute_id = c.id and l.status = 'published' and (v_place is null or l.place_id = v_place) group by x.value) z)) order by c.sort, c.label), '[]'::jsonb)
      into v_filters from app.category_attribute c where c.category_id = v_cat and c.active and c.is_filter;
  end if;
  return jsonb_build_object('rows', v_rows, 'facts', v_facts, 'page', v_page, 'per', v_per, 'filters', v_filters);
end $$;

-- ------------------------------------------------------------------ staff: every order, and a way to settle a stuck one
create function app.d_sales(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('on', app.setting_bool('sale_on'), 'return_days', app.setting_int('sale_return_days'),
    'rows', (select coalesce(jsonb_agg(app.sale_json(o) || jsonb_build_object('buyer_email', (select email from app.account where id = o.buyer_id), 'seller_email', (select email from app.account where id = o.lister_id),
        'refunds', (select coalesce(jsonb_agg(jsonb_build_object('amount_cents', f.amount_cents, 'status', f.status)), '[]'::jsonb) from app.refund_ask f where f.sale_order_id = o.id)) order by o.created_at desc), '[]'::jsonb)
      from (select * from app.sale_order where status <> 'expired' and (nullif(p ->> 'status', '') is null or status = p ->> 'status') order by created_at desc limit 200) o),
    'totals', (select jsonb_build_object('paid_30', count(*) filter (where paid_at > now() - interval '30 days'), 'open_returns', count(*) filter (where status = 'return_asked'), 'waiting_handover', count(*) filter (where status = 'paid')) from app.sale_order)) $$;
create function app.d_sale_resolve(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare o app.sale_order; b app.account; v_n jsonb := '[]'; v_note text := btrim(coalesce(p ->> 'note', ''));
begin
  perform app.need_role('admin', 'finance', 'support');
  select * into o from app.sale_order where id = app.uuid_of(p, 'id') for update;
  if o.id is null then raise exception 'That order was not found.' using errcode = 'P0001'; end if;
  if length(v_note) < 3 then raise exception 'Write a short note on why.' using errcode = 'P0001'; end if;
  select * into b from app.account where id = o.buyer_id;
  if p ->> 'what' = 'refund' then
    if o.status not in ('paid', 'handed_over', 'return_asked') then raise exception 'Only an order that is paid, handed over or being returned can be refunded here.' using errcode = 'P0001'; end if;
    update app.sale_order set status = case when o.status = 'paid' then 'cancelled' else 'returned' end, cancelled_at = case when o.status = 'paid' then now() end, returned_at = case when o.status <> 'paid' then now() end,
      lister_earnings_cents = 0, commission_cents = 0, cancel_reason = left(v_note, 300) where id = o.id returning * into o;
    if p ->> 'restock' = 'on' then update app.listing set sale_qty = least(sale_qty + o.qty, 10000), updated_at = now() where id = o.listing_id; end if;
    perform app.sale_refund(o, 'Our team refunded order ' || o.number || ': ' || v_note);
    v_n := jsonb_build_array(jsonb_build_object('code', 'buyer_sale_cancelled', 'to', jsonb_build_array(b.email), 'data', jsonb_build_object('first', app.first_name(b.name), 'title', o.title, 'number', o.number, 'total_cents', o.total_cents, 'currency', o.currency, 'by', 'team')));
  elsif p ->> 'what' = 'close' then
    if o.status not in ('handed_over', 'return_asked') then raise exception 'Only a handed-over order can be closed as final.' using errcode = 'P0001'; end if;
    update app.sale_order set status = 'closed', closed_at = now() where id = o.id returning * into o;
  else raise exception 'Choose refund or close.' using errcode = 'P0001';
  end if;
  update app.todo set done_at = now() where subject in ('sale-stuck:' || o.id, 'sale-return:' || o.id) and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'sale.' || (p ->> 'what'), o.id::text, jsonb_build_object('number', o.number, 'note', v_note));
  return jsonb_build_object('ok', true, 'notices', v_n);
end $$;

insert into app.api_allow (name) values ('listing_sale_set'), ('sale_begin'), ('sale_view'), ('sale_act'), ('sale_mine'), ('tick_market');
insert into app.door_allow (call, name) values ('staff_read', 'sales'), ('staff_do', 'sale_resolve');
insert into app.door_area (name, area) values ('sales', 'payments'), ('sale_resolve', 'payments');
select pg_temp.patch_fn('app.act_as_guard(text, jsonb)'::regprocedure, $o$'pay_begin', 'purchase_begin',$o$, $n$'pay_begin', 'purchase_begin', 'sale_begin',$n$);
select app.posture(array['sale_order', 'sale_message']);
update app.schema_marker set version = 49, applied_at = now();
