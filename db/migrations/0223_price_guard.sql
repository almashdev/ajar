-- 0223 A typed rental price is checked before the renter sees it (REQ-112).
-- Fault: a lister could type 5 for 500 on an offer, and staff could do the same on a rental, and the renter got it at once.
--   1. staff: a price more than price_drop_max_pct below the agreed one needs an Admin
--   2. listers set their own price: that far below their listing they are asked once, and the same price sent again goes out
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzz_price_guard.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('price_drop_max_pct', '30', 'Largest price cut without a question, in percent. Staff need an Admin for more; a lister is asked to check the price', 'rentals', false);

create table app.low_price_seen (
  subject uuid primary key,
  price_cents integer not null,
  at timestamptz not null default now()
);
alter table app.low_price_seen enable row level security;
revoke all on app.low_price_seen from public, anon, authenticated;
comment on table app.low_price_seen is 'A low price a lister was asked about: the same price sent again within an hour is meant.';

-- the question for the lister, or null when the price may go out
create function app.low_price_ask(p_subject uuid, p_cents integer, p_list integer, p_currency text) returns text language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if p_cents is null or coalesce(p_list, 0) <= 0 or (p_list - p_cents)::bigint * 100 <= p_list::bigint * coalesce(app.setting_int('price_drop_max_pct'), 30) then return null; end if;
  delete from app.low_price_seen where subject = p_subject and price_cents = p_cents and at > now() - interval '1 hour';
  if found then return null; end if;
  insert into app.low_price_seen (subject, price_cents) values (p_subject, p_cents) on conflict (subject) do update set price_cents = excluded.price_cents, at = now();
  return 'Check the price: $' || app.dollars(p_cents) || ' for the whole rental. Your listing comes to $' || app.dollars(p_list) || case when p_currency <> 'CAD' then ' ' || p_currency else '' end || ' for these days. If it is right, send it again.';
end $$;
revoke execute on function app.low_price_ask(uuid, integer, integer, text) from public, anon, authenticated, service_role;

select pg_temp.patch_fn('app.api_request_offer(jsonb)'::regprocedure, $o$begin
  return app.rental_offer($o$,
  $n$declare v_cents integer; v_start date; v_end date; v app.rent_request; l app.listing; v_ask text;
begin
  v_cents := round(nullif(btrim(coalesce(p ->> 'price', '')), '')::numeric * 100)::integer;
  select * into v from app.rent_request where id = app.uuid_of(p, 'id') and lister_id = app.uuid_of(p, 'account_id') and status in ('new', 'needs_info', 'offered') and start_at is null;
  if v_cents >= 100 and v.id is not null then
    select * into l from app.listing where id = v.listing_id;
    v_start := coalesce(nullif(p ->> 'start', '')::date, v.start_date); v_end := greatest(coalesce(nullif(p ->> 'end', '')::date, v.end_date), v_start);
    v_ask := app.low_price_ask(md5(v.id::text || v_start || v_end)::uuid, v_cents, (app.quote(l, v_start, v_end, v.units) ->> 'subtotal_cents')::integer, app.listing_currency(l));
    if v_ask is not null then return jsonb_build_object('check', v_ask); end if;
  end if;
  return app.rental_offer($n$);

select pg_temp.patch_fn('app.d_book_now(jsonb)'::regprocedure, $o$for the whole rental of at least 1 dollar.' using errcode = 'P0001'; end if;
$o$,
  $n$for the whole rental of at least 1 dollar.' using errcode = 'P0001'; end if;
    if (q.subtotal_cents - v_price)::bigint * 100 > q.subtotal_cents::bigint * coalesce(app.setting_int('price_drop_max_pct'), 30) and current_setting('app.staff_role', true) is distinct from 'admin' then
      raise exception 'That is $% below $%, the price of the listing for these days. More than % percent off needs an Admin. Check the amount or ask one.', app.dollars(q.subtotal_cents - v_price), app.dollars(q.subtotal_cents), coalesce(app.setting_int('price_drop_max_pct'), 30) using errcode = 'P0001';
    end if;
$n$);

select pg_temp.patch_fn('app.api_rfq_reply(jsonb)'::regprocedure, $o$l app.listing; v_price integer;$o$,
  $n$l app.listing; v_price integer; v_ask text;$n$);
select pg_temp.patch_fn('app.api_rfq_reply(jsonb)'::regprocedure, $o$  insert into app.quote_reply ($o$,
  $n$  v_ask := app.low_price_ask(md5(q.id::text || l.account_id)::uuid, v_price, (app.quote(l, q.start_date, q.end_date, q.quantity) ->> 'subtotal_cents')::integer, app.listing_currency(l));
  if v_ask is not null then return jsonb_build_object('check', v_ask); end if;
  insert into app.quote_reply ($n$);

select pg_temp.patch_fn('app.item_ask_answer(jsonb)'::regprocedure, $o$v_start date; v_end date;$o$,
  $n$v_start date; v_end date; v_ask text;$n$);
select pg_temp.patch_fn('app.item_ask_answer(jsonb)'::regprocedure, $o$  update app.item_ask set status = case v_do$o$,
  $n$  if v_do = 'offer' and v_cents is not null then
    select app.low_price_ask(md5(a.id::text || coalesce(v_start, a.start_date) || coalesce(v_end, a.end_date))::uuid, v_cents, coalesce(app.period_cents(coalesce(v_end, a.end_date) - coalesce(v_start, a.start_date) + 1, x.price_day_cents, x.price_week_cents, null), x.price_weekend_cents, x.price_flat_cents), app.base_currency()) into v_ask from app.source_item x where x.id = a.item_id;
    if v_ask is not null then return jsonb_build_object('check', v_ask); end if;
  end if;
  update app.item_ask set status = case v_do$n$);

select pg_temp.patch_fn('app.d_request_change(jsonb)'::regprocedure, $o$v_take integer; v_notices jsonb;$o$,
  $n$v_take integer; v_from numeric; v_notices jsonb;$n$);
select pg_temp.patch_fn('app.d_request_change(jsonb)'::regprocedure, $o$  if v_new = v_old and v_ship = q.handoff_cents and not v_days then$o$,
  $n$  -- compared a day, with the highest price a day since an Admin last set it: several small cuts count as one
  if v_price is not null then
    select greatest(v_old::numeric / greatest(app.billed_days(l, q.start_date, q.end_date), 1), max((x.before ->> 'rental')::numeric / greatest(app.billed_days(l, (x.before ->> 'start')::date, (x.before ->> 'end')::date), 1)))
      * greatest(app.billed_days(l, v_start, v_end), 1) into v_from from app.rental_change x where x.request_id = q.id
        and x.created_at > coalesce((select max(a.created_at) from app.rental_change a join app.staff s on s.id = a.by_staff and (s.role = 'admin' or s.owner) where a.request_id = q.id), '-infinity');
    -- more days at the price of the listing for that long (its week price) is no cut
    if app.billed_days(l, v_start, v_end) > app.billed_days(l, q.start_date, q.end_date) then v_from := least(v_from, (app.quote(l, v_start, v_end, q.units, q.hours) ->> 'subtotal_cents')::numeric); end if;
    if v_price::numeric / greatest(app.billed_days(l, v_start, v_end), 1) < v_old::numeric / greatest(app.billed_days(l, q.start_date, q.end_date), 1)
       and (v_from - v_price) * 100 > v_from * coalesce(app.setting_int('price_drop_max_pct'), 30) and current_setting('app.staff_role', true) is distinct from 'admin' then
      raise exception 'That is $% below $%, the price agreed for these days. More than % percent off needs an Admin. Check the amount or ask one.', app.dollars(round(v_from - v_price)::bigint), app.dollars(round(v_from)::bigint), coalesce(app.setting_int('price_drop_max_pct'), 30) using errcode = 'P0001';
    end if;
  end if;
  if v_new = v_old and v_ship = q.handoff_cents and not v_days then$n$);

update app.schema_marker set version = 223, applied_at = now();
