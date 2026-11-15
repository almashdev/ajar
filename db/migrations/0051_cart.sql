-- Marketplace parity, part 7: one checkout for rentals from several listers (YP-37). The cart is every rental the
-- listers accepted and the renter has not paid yet; the renter signs each rental's terms and pays them all with one
-- card payment. Each rental keeps its own terms, deposit hold, cancellation and payout; the payout of each comes from
-- the one charge. New build of YORENT_PARITY, see docs/changes.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('cart_on', 'true', 'Cart: renters pay every accepted rental at once, from several listers', 'payments', true),
  ('cart_max_rentals', '10', 'Cart: the most rentals paid in one checkout', 'payments', false);

create sequence app.cart_number start 90001;
create table app.cart_checkout (
  id          uuid primary key default gen_random_uuid(),
  number      text not null unique default 'AJC-' || nextval('app.cart_number'),
  renter_id   uuid not null references app.account (id),
  total_cents bigint not null check (total_cents > 0),
  currency    text not null check (currency ~ '^[A-Z]{3}$'),
  status      text not null default 'open' check (status in ('open', 'paid', 'expired')),
  payment_id  uuid references app.payment (id),
  created_at  timestamptz not null default now(),
  paid_at     timestamptz,
  noticed_at  timestamptz
);
create index cart_checkout_renter on app.cart_checkout (renter_id, created_at desc);
create index cart_checkout_payment on app.cart_checkout (payment_id);
create index cart_checkout_unnoticed on app.cart_checkout (paid_at) where status = 'paid' and noticed_at is null;
create table app.cart_line (
  cart_id     uuid not null references app.cart_checkout (id) on delete cascade,
  request_id  uuid not null references app.rent_request (id),
  total_cents bigint not null check (total_cents > 0),
  primary key (cart_id, request_id)
);
create index cart_line_request on app.cart_line (request_id);

-- the rentals a renter can pay now (accepted, unpaid, paid by card) and the ones still waiting for the lister
create function app.cart_ready(p_renter uuid) returns setof app.rent_request language sql stable security definer set search_path = app, pg_temp as $$
  select q.* from app.rent_request q where q.renter_id = p_renter and q.status = 'accepted' and q.paid_at is null and q.payment_id is null and coalesce(q.total_cents, 0) > 0 order by q.answered_at nulls last, q.created_at $$;
create function app.api_cart(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('on', app.setting_bool('cart_on'), 'max', coalesce(app.setting_int('cart_max_rentals'), 10),
    'ready', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'title', l.title, 'slug', l.slug, 'start_date', q.start_date, 'end_date', q.end_date, 'units', q.units, 'total_cents', q.total_cents,
        'deposit_cents', q.deposit_cents, 'currency', q.currency, 'signed', q.signed_at is not null, 'lister', (select app.first_name(name) from app.account where id = q.lister_id))), '[]'::jsonb)
      from app.cart_ready(app.uuid_of(p, 'account_id')) q join app.listing l on l.id = q.listing_id),
    'waiting', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'title', l.title, 'start_date', q.start_date, 'end_date', q.end_date) order by q.created_at desc), '[]'::jsonb)
      from app.rent_request q join app.listing l on l.id = q.listing_id where q.renter_id = app.uuid_of(p, 'account_id') and q.status in ('new', 'needs_info', 'offered'))) $$;

-- start the checkout for every ready rental in one currency (or the ones chosen): one pay link for the sum
create function app.api_cart_begin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; c app.cart_checkout; v_cur text := upper(coalesce(nullif(p ->> 'currency', ''), app.base_currency())); v_ids uuid[]; v_total bigint; v_n integer; v_req uuid;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null or a.suspended_at is not null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if not app.setting_bool('cart_on') then raise exception 'Paying several rentals at once is switched off for now. Pay each from its own page.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  select array_agg(q.id order by q.created_at), sum(q.total_cents), count(*) into v_ids, v_total, v_n from app.cart_ready(a.id) q
    where q.currency = v_cur and (jsonb_typeof(p -> 'ids') is distinct from 'array' or jsonb_array_length(p -> 'ids') = 0 or (p -> 'ids') ? q.id::text);
  if coalesce(v_n, 0) = 0 then raise exception 'Nothing is ready to pay. Rentals join your cart once the lister accepts them.' using errcode = 'P0001'; end if;
  if v_n > coalesce(app.setting_int('cart_max_rentals'), 10) then raise exception 'Pay at most % rentals at once. Untick some and pay them next.', coalesce(app.setting_int('cart_max_rentals'), 10) using errcode = 'P0001'; end if;
  insert into app.cart_checkout (renter_id, total_cents, currency) values (a.id, v_total, v_cur) returning * into c;
  insert into app.cart_line (cart_id, request_id, total_cents) select c.id, q.id, q.total_cents from app.rent_request q where q.id = any (v_ids);
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at)
    values (p ->> 'token_sha256', c.number, a.id, 'charge', v_total, left(v_n || ' rentals: ' || (select string_agg(number, ', ') from app.rent_request where id = any (v_ids)), 300), now() + interval '2 hours') returning id into v_req;
  return jsonb_build_object('payreq_id', v_req, 'reference', c.number, 'amount_cents', v_total, 'currency', lower(v_cur), 'title', v_n || ' rentals', 'count', v_n,
    'party', jsonb_build_object('id', a.id, 'email', a.email, 'name', a.name), 'customer_id', (select customer_id from app.payment_customer where party_id = a.id));
end $$;

-- the pay page for a cart: every rental in it, whether its terms are signed, and the total
create function app.api_cart_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('number', c.number, 'status', c.status, 'total_cents', c.total_cents, 'currency', c.currency, 'renter_id', c.renter_id,
    'signed', not app.setting_bool('rental_terms_required') or not exists (select 1 from app.cart_line cl join app.rent_request q on q.id = cl.request_id where cl.cart_id = c.id and q.status = 'accepted' and q.signed_at is null),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'title', l.title, 'slug', l.slug, 'start_date', q.start_date, 'end_date', q.end_date, 'units', q.units, 'total_cents', cl.total_cents,
        'deposit_cents', q.deposit_cents, 'status', q.status, 'signed', q.signed_at is not null, 'lister_terms', app.mask_contact(l.terms)) order by q.created_at), '[]'::jsonb)
      from app.cart_line cl join app.rent_request q on q.id = cl.request_id join app.listing l on l.id = q.listing_id where cl.cart_id = c.id))
  from app.payment_request f join app.cart_checkout c on c.number = f.reference where f.token_sha256 = p ->> 'token_sha256' $$;

-- signing on a cart link signs the next unsigned rental in it, one at a time (each rental keeps its own signed terms)
select pg_temp.patch_fn('app.api_terms_begin(jsonb)'::regprocedure,
  $o$  if v.id is null then raise exception 'This payment link is no longer open.$o$,
  $n$  if v.id is null then
    select q.* into v from app.payment_request f join app.cart_checkout c on c.number = f.reference join app.cart_line cl on cl.cart_id = c.id join app.rent_request q on q.id = cl.request_id
     where f.token_sha256 = p ->> 'token_sha256' and f.status = 'open' and q.status = 'accepted' order by q.signed_at is null desc, q.created_at limit 1;
  end if;
  if v.id is null then raise exception 'This payment link is no longer open.$n$);

-- the cart is paid: every rental in it is booked with the one payment; a rental cancelled while the link was open
-- is refunded its share at once
create function app.cart_paid() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.cart_checkout; q app.rent_request;
begin
  if new.status = 'paid' and old.status is distinct from 'paid' and new.kind = 'charge' and new.reference like 'AJC-%' then
    update app.cart_checkout set status = 'paid', paid_at = now(), payment_id = new.payment_id where number = new.reference and status in ('open', 'expired') returning * into c;
    if c.id is null then return new; end if;
    for q in select r.* from app.cart_line cl join app.rent_request r on r.id = cl.request_id where cl.cart_id = c.id for update of r loop
      if q.status = 'accepted' and q.payment_id is null then
        update app.rent_request set status = 'confirmed', paid_at = now(), payment_id = new.payment_id, payment_mode = 'card', payment_plan = 'full' where id = q.id;
        update app.todo set done_at = now() where subject = 'request:' || q.id and done_at is null;
        if q.signed_at is null and app.setting_bool('rental_terms_required') then
          insert into app.todo (title, priority, source, kind, role, url, subject) values ('Rental ' || q.number || ' is paid but the terms are not signed: ask the renter to sign', 1, 'request', 'terms_unsigned', 'support', '/staff/requests/' || q.id, 'terms:' || q.id)
            on conflict (subject) where done_at is null do nothing;
        end if;
        perform app.act('request', 'Rental ' || q.number || ' was paid in cart ' || c.number || ' and is booked', '/staff/requests/' || q.id, 'paid', 'rent_request', q.id::text);
      elsif new.payment_id is not null then
        -- paid elsewhere or cancelled meanwhile: its share goes back
        insert into app.refund_ask (request_id, payment_id, amount_cents, reason, status, decided_at)
          select q.id, new.payment_id, cl.total_cents, 'Rental ' || q.number || ' was no longer waiting when cart ' || c.number || ' was paid', 'approved', now() from app.cart_line cl where cl.cart_id = c.id and cl.request_id = q.id;
      end if;
    end loop;
    perform app.live_bump(array['requests']);
  end if;
  return new;
end $$;
create trigger payment_request_cart_paid after update of status on app.payment_request for each row execute function app.cart_paid();

-- one summary email for the cart (each rental's own receipt and the listers' notices still go as usual)
select pg_temp.patch_fn('app.api_tick_market(jsonb)'::regprocedure, $o$  update app.sale_order set status = 'expired' where status = 'open' and created_at < now() - interval '3 hours';$o$,
  $n$  update app.sale_order set status = 'expired' where status = 'open' and created_at < now() - interval '3 hours';
  for r in update app.cart_checkout c set noticed_at = now() where c.status = 'paid' and c.noticed_at is null returning c.* loop
    v := v || (select jsonb_build_array(jsonb_build_object('code', 'renter_cart_paid', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'number', r.number, 'total_cents', r.total_cents, 'currency', r.currency,
      'rentals', (select jsonb_agg(jsonb_build_object('number', q.number, 'title', l.title, 'start_date', q.start_date, 'end_date', q.end_date, 'booked', q.payment_id = r.payment_id and q.status <> 'cancelled') order by q.start_date)
        from app.cart_line cl join app.rent_request q on q.id = cl.request_id join app.listing l on l.id = q.listing_id where cl.cart_id = r.id))))
      from app.account a where a.id = r.renter_id);
  end loop;
  update app.cart_checkout set status = 'expired' where status = 'open' and created_at < now() - interval '3 hours';$n$);

-- staff: the rental page names the cart a rental was paid in
select pg_temp.patch_fn('app.d_request_more(jsonb)'::regprocedure, $o$'answers', q.checkout_answers,$o$,
  $n$'answers', q.checkout_answers, 'cart', (select c.number from app.cart_line cl join app.cart_checkout c on c.id = cl.cart_id where cl.request_id = q.id and c.status = 'paid' limit 1),$n$);

-- fix (0049): a listing turns sale-only only when none of its rentals is still open (the open statuses are new, needs_info, offered, accepted, confirmed, active)
select pg_temp.patch_fn('app.api_listing_sale_set(jsonb)'::regprocedure, $o$q.status in ('requested', 'accepted', 'confirmed', 'active')$o$, $n$q.status in ('new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active')$n$);

insert into app.api_allow (name) values ('cart'), ('cart_begin'), ('cart_view');
select pg_temp.patch_fn('app.act_as_guard(text, jsonb)'::regprocedure, $o$'pay_begin', 'purchase_begin', 'sale_begin',$o$, $n$'pay_begin', 'purchase_begin', 'sale_begin', 'cart_begin',$n$);
select app.posture(array['cart_checkout', 'cart_line']);
update app.schema_marker set version = 51, applied_at = now();
