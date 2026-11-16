-- Tips (owner rule, 2026-11-16): renters tip the lister at checkout on the rent form, from the rental page or from the
-- link in the after-rental email: 10, 15 or 20 percent of the rental price, or an amount they choose. Every cent goes
-- to the lister: no service fee, no commission and no tax on a tip. A tip at checkout joins the rental's total and the
-- lister's earnings; a tip after the rental is its own card payment (AJT- numbers) that joins the lister's balance.
-- Tips show on the renter's rental page and emails and on the lister's payouts. The ledger books a tip as held for the
-- lister (2200) when paid and moves it to the lister's payable (2000) when the rental closes (or at once for a tip
-- after the rental), journal kind 'tip'. On by default.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('tips_on', 'true', 'Tips: renters may tip the lister (all of it goes to the lister)', 'rentals', true),
  ('tips_percents', '[10, 15, 20]', 'Tips: the percents offered', 'rentals', true),
  ('tips_max_cents', '100000', 'Tips: largest tip on one rental (cents)', 'rentals', false),
  ('tips_after_days', '14', 'Tips: days after the return that a tip can still be added', 'rentals', true);

alter table app.rent_request add column tip_cents integer not null default 0 check (tip_cents between 0 and 10000000),
  add column tip_percent integer check (tip_percent between 1 and 100),
  add column tip_asked_at timestamptz;

create sequence app.tip_number start 1001;
create table app.tip (
  id          uuid primary key default gen_random_uuid(),
  number      text not null unique default ('AJT-' || nextval('app.tip_number')),
  request_id  uuid not null references app.rent_request (id) on delete cascade,
  renter_id   uuid not null references app.account (id) on delete cascade,
  lister_id   uuid not null references app.account (id) on delete cascade,
  cents       integer not null check (cents between 100 and 10000000),
  currency    text not null,
  note        text check (length(note) <= 300),
  status      text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  payment_id  uuid references app.payment (id) on delete set null,
  payout_id   uuid references app.payout (id) on delete set null,
  paid_at     timestamptz,
  noticed_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index tip_request on app.tip (request_id);
create index tip_renter on app.tip (renter_id);
create index tip_lister on app.tip (lister_id, status);
create index tip_payment on app.tip (payment_id);
create index tip_payout on app.tip (payout_id);

-- one rule for an amount: a percent of the rental price, or the renter's own amount
create function app.tip_amount(p_sub integer, p_percent text, p_amount text) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_pct integer := nullif(btrim(coalesce(p_percent, '')), '')::integer; v_c integer;
begin
  if v_pct is not null then
    if v_pct not between 1 and 100 then raise exception 'Choose a tip from the list.' using errcode = 'P0001'; end if;
    v_c := round(coalesce(p_sub, 0) * v_pct / 100.0)::integer;
  else
    v_c := coalesce(app.cents_of(p_amount), 0);
  end if;
  if v_c < 0 or v_c > app.setting_int('tips_max_cents') then raise exception 'A tip can be up to $%.', trim(to_char(app.setting_int('tips_max_cents') / 100.0, 'FM999990')) using errcode = 'P0001'; end if;
  return jsonb_build_object('cents', v_c, 'percent', v_pct);
exception when invalid_text_representation then raise exception 'Write the tip as an amount like 10 or 12.50.' using errcode = 'P0001';
end $$;

-- the rental's price carries the tip: on the total and in the lister's earnings, outside every fee and tax
select pg_temp.patch_fn('app.rental_price_set(uuid,jsonb)'::regprocedure, $o$  if v_h > 0 then for r in$o$, $n$  if rq.tip_percent is not null then
    rq.tip_cents := least(round((q ->> 'subtotal_cents')::integer * rq.tip_percent / 100.0)::integer, app.setting_int('tips_max_cents'));
    update app.rent_request set tip_cents = rq.tip_cents where id = p_request;
  end if;
  if v_h > 0 then for r in$n$);
select pg_temp.patch_fn('app.rental_price_set(uuid,jsonb)'::regprocedure, $o$total_cents = (q ->> 'total_cents')::integer + v_h + v_tax -$o$, $n$total_cents = (q ->> 'total_cents')::integer + v_h + v_tax + rq.tip_cents -$n$);
select pg_temp.patch_fn('app.rental_price_set(uuid,jsonb)'::regprocedure, $o$lister_earnings_cents = (q ->> 'lister_earnings_cents')::integer + v_h where id = p_request;$o$, $n$lister_earnings_cents = (q ->> 'lister_earnings_cents')::integer + v_h + rq.tip_cents where id = p_request;$n$);

select pg_temp.patch_fn('app.rental_create(jsonb)', $o$v_add jsonb; v_promo jsonb;$o$, $n$v_add jsonb; v_promo jsonb; v_tip jsonb;$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)', $o$  if v_promo is not null then
    update app.rent_request set promo_code$o$, $n$  if app.setting_bool('tips_on') and (nullif(p ->> 'tip_percent', '') is not null or nullif(p ->> 'tip', '') is not null) then
    v_tip := app.tip_amount((q ->> 'subtotal_cents')::integer + coalesce((v_add ->> 'cents')::integer, 0), p ->> 'tip_percent', p ->> 'tip');
    update app.rent_request set tip_cents = (v_tip ->> 'cents')::integer, tip_percent = (v_tip ->> 'percent')::integer where id = v.id;
  end if;
  if v_promo is not null then
    update app.rent_request set promo_code$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)', $o$'discount', v_promo,$o$, $n$'discount', v_promo, 'tip_cents', coalesce((v_tip ->> 'cents')::integer, 0),$n$);

-- the live price on the rent form shows the tip apart
select pg_temp.patch_fn('app.api_quote(jsonb)'::regprocedure, $o$  -- the public quote is the renter's side only$o$, $n$  if app.setting_bool('tips_on') and (nullif(p ->> 'tip_percent', '') is not null or nullif(p ->> 'tip', '') is not null) then
    q := q || jsonb_build_object('tip_cents', (app.tip_amount((q ->> 'subtotal_cents')::integer, p ->> 'tip_percent', p ->> 'tip') ->> 'cents')::integer);
    q := q || jsonb_build_object('total_cents', (q ->> 'total_cents')::integer + (q ->> 'tip_cents')::integer);
  end if;
  -- the public quote is the renter's side only$n$);

-- the renter changes the tip before paying, or adds one after the rental (its own payment)
create function app.api_tip_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; v jsonb; t app.tip; v_after integer := app.setting_int('tips_after_days');
begin
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') and renter_id = app.uuid_of(p, 'account_id') for update;
  if q.id is null then raise exception 'Rental not found.' using errcode = 'P0001'; end if;
  if not app.setting_bool('tips_on') then raise exception 'Tips are switched off for now.' using errcode = 'P0001'; end if;
  v := app.tip_amount(q.subtotal_cents, p ->> 'percent', p ->> 'amount');
  if q.paid_at is null and q.status in ('new', 'needs_info', 'offered', 'accepted') then
    update app.rent_request set tip_cents = (v ->> 'cents')::integer, tip_percent = (v ->> 'percent')::integer where id = q.id;
    perform app.rental_price_set(q.id, app.quote(l, q.start_date, q.end_date, q.units, q.hours, q.subtotal_cents - q.addons_cents)) from app.listing l where l.id = q.listing_id;
    return jsonb_build_object('ok', true, 'when', 'checkout', 'cents', (v ->> 'cents')::integer);
  end if;
  if q.status not in ('returned', 'closed') or q.returned_at < now() - make_interval(days => v_after) then
    raise exception 'A tip can be added at checkout or within % days after the return.', v_after using errcode = 'P0001'; end if;
  if (v ->> 'cents')::integer < 100 then raise exception 'The smallest tip after a rental is $1.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  update app.tip set status = 'cancelled' where request_id = q.id and status = 'open';
  insert into app.tip (request_id, renter_id, lister_id, cents, currency, note) values (q.id, q.renter_id, q.lister_id, (v ->> 'cents')::integer, q.currency, nullif(left(btrim(coalesce(p ->> 'note', '')), 300), '')) returning * into t;
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at)
    values (p ->> 'token_sha256', t.number, q.renter_id, 'charge', t.cents, 'Tip for the lister on rental ' || q.number, now() + interval '2 hours');
  return jsonb_build_object('ok', true, 'when', 'after', 'payreq_id', (select id from app.payment_request where reference = t.number order by created_at desc limit 1), 'reference', t.number, 'amount_cents', t.cents,
    'currency', lower(t.currency), 'title', 'Tip for rental ' || q.number,
    'party', (select jsonb_build_object('id', a.id, 'email', a.email, 'name', a.name) from app.account a where a.id = q.renter_id), 'customer_id', (select customer_id from app.payment_customer where party_id = q.renter_id));
end $$;

create function app.tip_paid() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare t app.tip; q app.rent_request; o app.account; l app.listing;
begin
  if new.status = 'paid' and old.status is distinct from 'paid' and new.reference like 'AJT-%' then
    update app.tip set status = 'paid', paid_at = now(), payment_id = new.payment_id where number = new.reference and status = 'open' returning * into t;
    if t.id is not null then
      select * into q from app.rent_request where id = t.request_id; select * into o from app.account where id = t.lister_id; select * into l from app.listing where id = q.listing_id;
      perform app.act('request', 'Tip ' || t.number || ' paid on ' || q.number, '/staff/requests/' || q.id, 'tip', 'rent_request', q.id::text);
    end if;
  end if;
  return new;
end $$;
create trigger payment_request_tip_paid after update of status on app.payment_request for each row execute function app.tip_paid();

-- payouts: a tip after the rental joins the lister's balance and the next withdrawal, in full
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$    from app.sale_order o where o.lister_id = p_lister and o.status in ('paid', 'handed_over', 'return_asked', 'closed') and o.paid_at is not null
  )$o$, $n$    from app.sale_order o where o.lister_id = p_lister and o.status in ('paid', 'handed_over', 'return_asked', 'closed') and o.paid_at is not null
    union all
    select q.id, t.number, 'Tip on ' || q.number, t.paid_at::date, t.paid_at::date, t.cents, 0, 0, t.payout_id, t.paid_at,
      case when t.payout_id is null then 'available' else 'other' end, 'tip'
    from app.tip t join app.rent_request q on q.id = t.request_id where t.lister_id = p_lister and t.status = 'paid'
  )$n$);
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$    'rows', coalesce(jsonb_agg(jsonb_build_object('id', e.id,$o$, $n$    'tips_cents', coalesce(sum(e.earnings) filter (where e.kind = 'tip'), 0) + coalesce((select sum(tip_cents) from app.rent_request where lister_id = p_lister and paid_at is not null and status <> 'cancelled'), 0),
    'rows', coalesce(jsonb_agg(jsonb_build_object('id', e.id,$n$);
select pg_temp.patch_fn('app.lister_withdraw(uuid)'::regprocedure, $o$and payment_id is not null and payout_id is null), 0)
    into v_sum$o$, $n$and payment_id is not null and payout_id is null), 0)
    + coalesce((select sum(cents) from app.tip where lister_id = p_lister and status = 'paid' and payment_id is not null and payout_id is null), 0)
    into v_sum$n$);
select pg_temp.patch_fn('app.lister_withdraw(uuid)'::regprocedure, $o$           order by closed_at loop$o$, $n$           union all
           select id, number, payment_id, cents, currency, paid_at, 'tip' from app.tip where lister_id = p_lister and status = 'paid' and payment_id is not null and payout_id is null
           order by closed_at loop$n$);
select pg_temp.patch_fn('app.lister_withdraw(uuid)'::regprocedure, $o$    if r.kind = 'sale' then update app.sale_order set payout_id = v_payout where id = r.id; else$o$, $n$    if r.kind = 'tip' then update app.tip set payout_id = v_payout where id = r.id; elsif r.kind = 'sale' then update app.sale_order set payout_id = v_payout where id = r.id; else$n$);

-- a tip is never used to settle fees the lister owes: it goes out in full
select pg_temp.patch_fn('app.lister_withdraw(uuid)'::regprocedure, $o$    v_take := least(v_owed, r.lister_earnings_cents);$o$, $n$    v_take := case when r.kind = 'tip' then 0 else least(v_owed, r.lister_earnings_cents) end;$n$);

-- the lister hears about a tip after the rental (the money tick sends it)
create function app.api_tip_notices(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  with t as (update app.tip set noticed_at = now() where status = 'paid' and noticed_at is null returning *)
  select coalesce(jsonb_agg(jsonb_build_object('code', 'lister_tip_received', 'to', jsonb_build_array(o.email),
    'data', jsonb_build_object('first', app.first_name(o.name), 'title', l.title, 'number', q.number, 'tip_cents', t.cents, 'currency', t.currency, 'note', t.note, 'id', q.id))), '[]'::jsonb) into v
  from t join app.rent_request q on q.id = t.request_id join app.listing l on l.id = q.listing_id join app.account o on o.id = t.lister_id;
  return jsonb_build_object('notices', v);
end $$;
-- the after-rental email carries the tip link
select pg_temp.patch_fn('app.api_tick_rentals(jsonb)'::regprocedure, $o$'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', r.id, 'number', r.number))$o$,
  $n$'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'id', r.id, 'number', r.number, 'tips_on', app.setting_bool('tips_on')))$n$);

-- the ledger: the tip is held for the lister (2200) on payment, then moved to what the lister is owed (2000)
select pg_temp.patch_fn('app.ledger_rental_parts(app.rent_request)'::regprocedure, $o$- coalesce(q.handoff_tax_cents, 0), 0)$o$, $n$- coalesce(q.handoff_tax_cents, 0) - coalesce(q.tip_cents, 0), 0)$n$);
select pg_temp.patch_fn('app.ledger_rental_parts(app.rent_request)'::regprocedure, $o$else '[]'::jsonb end$o$, $n$else '[]'::jsonb end
    || case when coalesce(q.tip_cents, 0) > 0 then jsonb_build_array(jsonb_build_object('a', '2200', 'party', q.lister_id, 'cents', q.tip_cents)) else '[]'::jsonb end$n$);
select pg_temp.patch_fn('app.ledger_parts(text,text)'::regprocedure, $o$  elsif p_ref like 'AJS-%' then$o$, $n$  elsif p_ref like 'AJT-%' then
    return (select jsonb_build_array(jsonb_build_object('a', '2200', 'party', t.lister_id, 'cents', t.cents)) from app.tip t where t.number = p_ref);
  elsif p_ref like 'AJS-%' then$n$);
select pg_temp.patch_fn('app.api_ledger_sweep(jsonb)'::regprocedure, $o$    order by 2 limit v_lim$o$, $n$    union all select 'tip:' || q.id, 10, q.id::text from app.rent_request q where q.tip_cents > 0 and q.status = 'closed' and q.paid_at is not null and not exists (select 1 from app.journal j where j.source_key = 'tip:' || q.id)
      and exists (select 1 from app.journal j where j.source_key = 'pay:' || q.payment_id)
    union all select 'tip:' || t.id, 10, t.id::text from app.tip t where t.status = 'paid' and not exists (select 1 from app.journal j where j.source_key = 'tip:' || t.id)
      and exists (select 1 from app.journal j where j.source_key = 'pay:' || t.payment_id)
    order by 2 limit v_lim$n$);
select pg_temp.patch_fn('app.api_ledger_sweep(jsonb)'::regprocedure, $o$        else perform app.ledger_post(r.k, 'dispute',$o$, $n$        when 10 then perform app.ledger_post(r.k, 'tip', (coalesce(x.at, now()) at time zone 'America/Toronto')::date, x.ref, 'Tip for the lister on ' || x.ref,
            jsonb_build_array(jsonb_build_object('a', '2200', 'party', x.lister, 'cents', app.ledger_base(x.cents, x.cur, (coalesce(x.at, now()) at time zone 'America/Toronto')::date)),
              jsonb_build_object('a', '2000', 'party', x.lister, 'cents', -app.ledger_base(x.cents, x.cur, (coalesce(x.at, now()) at time zone 'America/Toronto')::date))))
          from (select q.closed_at as at, q.number as ref, q.lister_id as lister, q.tip_cents::bigint as cents, q.currency as cur from app.rent_request q where 'tip:' || q.id = r.k
                union all select t.paid_at, t.number, t.lister_id, t.cents::bigint, t.currency from app.tip t where 'tip:' || t.id = r.k) x;
        else perform app.ledger_post(r.k, 'dispute',$n$);

-- the rental views and the after-rental ask
select pg_temp.patch_fn('app.api_request_view(jsonb)', $o$    'addons', (select addons from app.rent_request where id = v_id),$o$,
  $n$    'tip', (select jsonb_build_object('on', app.setting_bool('tips_on'), 'percents', app.setting('tips_percents'), 'checkout_cents', q.tip_cents, 'percent', q.tip_percent,
       'after', (select coalesce(jsonb_agg(jsonb_build_object('number', t.number, 'cents', t.cents, 'paid_at', t.paid_at) order by t.paid_at), '[]'::jsonb) from app.tip t where t.request_id = q.id and t.status = 'paid'),
       'can_add', app.setting_bool('tips_on') and (q.status in ('new', 'needs_info', 'offered', 'accepted') and q.paid_at is null or q.status in ('returned', 'closed') and q.returned_at > now() - make_interval(days => app.setting_int('tips_after_days'))))
       from app.rent_request q where q.id = v_id),
    'addons', (select addons from app.rent_request where id = v_id),$n$);

insert into app.api_allow (name) values ('tip_set'), ('tip_notices');
select app.posture(array['tip']);
update app.schema_marker set version = 70, applied_at = now();
