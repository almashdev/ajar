-- 0134 Tools for listers and two small promises kept to renters.
-- Duplicate a listing, add many at once from a spreadsheet, a price suggestion from the category model, the real answer
-- time and acceptance rate on listings and shops, instant book for a renter whose ID we checked, the earnings of a year
-- by month, and an offer to keep an item longer when it is late.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
insert into app.setting (key, value, label, grp, is_public) values
  ('listing_import_max', '100', 'Listings: most rows in one spreadsheet or photo set', 'listings', true),
  ('response_min_answers', '5', 'Listers: answers needed before the acceptance rate shows', 'listings', false);

-- a new draft with everything of the old one but its photos (the server copies the files) and its dates
create function app.api_listing_duplicate(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v uuid; a app.account;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null or a.suspended_at is not null then raise exception 'This account cannot add listings. Contact support.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = a.id;
  if l.id is null or l.status = 'archived' then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  insert into app.listing (account_id, title, category_id, place_id, condition, description, rules, price_day_cents, price_week_cents, price_month_cents, min_days, pickup_address, pickup_postal, pickup_lat, pickup_lng, units, low_units_alert,
      instant_book, rent_mode, price_hour_cents, slot_minutes, open_hours, terms, checklist_id, catalog_item_id, pay_at_pickup, sale_mode, sale_price_cents, sale_was_cents, sale_qty, clearance, ship_profile_id, weight_kg, delivery_km, delivery_base_cents, delivery_km_cents, turnaround_days)
    values (a.id, left(l.title, 83) || ' (copy)', l.category_id, l.place_id, l.condition, l.description, l.rules, l.price_day_cents, l.price_week_cents, l.price_month_cents, l.min_days, l.pickup_address, l.pickup_postal, l.pickup_lat, l.pickup_lng, l.units, l.low_units_alert,
      l.instant_book, l.rent_mode, l.price_hour_cents, l.slot_minutes, l.open_hours, l.terms, l.checklist_id, l.catalog_item_id, l.pay_at_pickup, l.sale_mode, l.sale_price_cents, l.sale_was_cents, l.sale_qty, l.clearance, l.ship_profile_id, l.weight_kg, l.delivery_km, l.delivery_base_cents, l.delivery_km_cents, l.turnaround_days)
    returning id into v;
  insert into app.listing_attribute (listing_id, attribute_id, value) select v, attribute_id, value from app.listing_attribute where listing_id = l.id;
  insert into app.listing_addon (listing_id, name, note, price_rental_cents, price_hour_cents, price_day_cents, price_week_cents, price_month_cents, max_qty, required, active, sort)
    select v, name, note, price_rental_cents, price_hour_cents, price_day_cents, price_week_cents, price_month_cents, max_qty, required, active, sort from app.listing_addon where listing_id = l.id;
  return jsonb_build_object('id', v, 'photos', (select coalesce(jsonb_agg(jsonb_build_object('key', storage_key, 'alt', alt) order by sort, created_at), '[]'::jsonb) from app.listing_photo where listing_id = l.id and status = 'ready'));
end $$;

-- many drafts at once: each row stands alone, so one bad row never stops the others. Nothing goes live from here.
create function app.api_listings_import(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.account; r jsonb; f jsonb; v uuid; n integer := 0; v_out jsonb := '[]'; v_cat text; v_place text; v_max integer := app.setting_int('listing_import_max');
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id');
  if a.id is null or a.suspended_at is not null then raise exception 'This account cannot add listings. Contact support.' using errcode = 'P0001'; end if;
  if jsonb_typeof(p -> 'rows') is distinct from 'array' or jsonb_array_length(p -> 'rows') = 0 then raise exception 'There are no rows to add.' using errcode = 'P0001'; end if;
  if jsonb_array_length(p -> 'rows') > v_max then raise exception 'Add up to % listings at a time.', v_max using errcode = 'P0001'; end if;
  for r in select * from jsonb_array_elements(p -> 'rows') loop
    n := n + 1;
    begin
      f := jsonb_strip_nulls(jsonb_build_object('title', r ->> 'title', 'description', r ->> 'description', 'rules', r ->> 'rules', 'price_day', r ->> 'price_day', 'price_week', r ->> 'price_week', 'price_month', r ->> 'price_month', 'min_days', r ->> 'min_days', 'pickup_postal', r ->> 'pickup_postal'));
      if length(btrim(coalesce(r ->> 'title', ''))) < 3 then raise exception 'The title is missing.' using errcode = 'P0001'; end if;
      if nullif(btrim(coalesce(r ->> 'category', '')), '') is not null then
        select id into v_cat from app.category where active and (id = lower(btrim(r ->> 'category')) or lower(name) = lower(btrim(r ->> 'category'))) limit 1;
        if v_cat is null then raise exception 'There is no category called "%".', left(btrim(r ->> 'category'), 40) using errcode = 'P0001'; end if;
        f := f || jsonb_build_object('category_id', v_cat);
      end if;
      if nullif(btrim(coalesce(r ->> 'area', '')), '') is not null then
        select id into v_place from app.place where active and (id = lower(btrim(r ->> 'area')) or lower(name) = lower(btrim(r ->> 'area'))) order by gta desc limit 1;
        if v_place is null then raise exception 'There is no pickup area called "%".', left(btrim(r ->> 'area'), 40) using errcode = 'P0001'; end if;
        f := f || jsonb_build_object('place_id', v_place);
      end if;
      if nullif(btrim(coalesce(r ->> 'condition', '')), '') is not null then
        if replace(lower(btrim(r ->> 'condition')), ' ', '_') not in ('new', 'like_new', 'good', 'well_used') then raise exception 'The condition is new, like new, good or well used.' using errcode = 'P0001'; end if;
        f := f || jsonb_build_object('condition', replace(lower(btrim(r ->> 'condition')), ' ', '_'));
      end if;
      if coalesce(nullif(btrim(r ->> 'units'), ''), '1') !~ '^[0-9]{1,3}$' or coalesce(nullif(btrim(r ->> 'units'), ''), '1')::integer not between 1 and 500 then raise exception 'How many is a number from 1 to 500.' using errcode = 'P0001'; end if;
      insert into app.listing (account_id, place_id, units) values (a.id, a.place_id, coalesce(nullif(btrim(r ->> 'units'), ''), '1')::integer) returning id into v;
      perform app.api_listing_save(jsonb_build_object('account_id', a.id, 'id', v, 'fields', f));
      v_out := v_out || jsonb_build_array(jsonb_build_object('row', n, 'ok', true, 'id', v, 'title', left(btrim(r ->> 'title'), 90)));
    exception when sqlstate 'P0001' then v_out := v_out || jsonb_build_array(jsonb_build_object('row', n, 'ok', false, 'title', left(btrim(coalesce(r ->> 'title', '')), 90), 'error', sqlerrm));
    end;
  end loop;
  return jsonb_build_object('added', (select count(*) from jsonb_array_elements(v_out) x where (x ->> 'ok')::boolean), 'rows', v_out);
end $$;

-- a price a person would set: nearest $1 under $50, $5 under $500, then $25 (the same rounding as the item pages)
create function app.tidy_cents(p numeric) returns integer language sql immutable as $$
  select (greatest(s, round(p / 100.0 / s) * s) * 100)::integer from (select case when p < 5000 then 1 when p < 50000 then 5 else 25 end s) x $$;
-- what the category model says for an item that cost so much new, and what live listings in the category ask today
create function app.api_price_suggest(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.listing; m app.seo_category_model; v_new integer := app.cents_of(p ->> 'value'); v_day integer; k record;
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id');
  if l.id is null then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  if l.category_id is null then raise exception 'Choose the category first.' using errcode = 'P0001'; end if;
  if v_new is null or v_new < 1000 then raise exception 'Write what the item costs new, at least $10.' using errcode = 'P0001'; end if;
  if v_new > 50000000 then raise exception 'For an item worth this much, ask our team for a price.' using errcode = 'P0001'; end if;
  select * into m from app.seo_category_model where category_id = l.category_id;
  if m.category_id is not null then v_day := greatest(m.min_day_cents, app.tidy_cents(v_new * m.rent_day_pct / 100.0)); end if;
  select count(*) n, percentile_cont(0.5) within group (order by app.to_base(x.price_day_cents, app.listing_currency(x))) med into k
    from app.listing x where x.status = 'published' and x.category_id = l.category_id and x.price_day_cents is not null and x.account_id <> l.account_id;
  return jsonb_build_object('day_cents', v_day, 'week_cents', app.tidy_cents(v_day * 5), 'month_cents', app.tidy_cents(v_day * 15), 'near', case when k.n >= 5 then jsonb_build_object('count', k.n, 'day_cents', app.tidy_cents(k.med::numeric)) end);
end $$;

-- how a lister answers, from real requests only: instant acceptances are the site's doing, not theirs
create or replace function app.response_minutes(p_lister uuid) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select case when count(*) >= 3 then (percentile_cont(0.5) within group (order by extract(epoch from answered_at - created_at) / 60.0))::integer end
    from app.rent_request where lister_id = p_lister and answered_at is not null and answered_by = 'lister' and created_at > now() - interval '90 days' $$;
create function app.accept_percent(p_lister uuid) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select case when count(*) >= app.setting_int('response_min_answers') then round(100.0 * count(*) filter (where answered_by = 'lister' and status not in ('declined', 'expired')) / count(*))::integer end
    from app.rent_request where lister_id = p_lister and not instant and created_at > now() - interval '180 days' and ((answered_by = 'lister' and status not in ('new', 'needs_info')) or (status = 'expired' and answered_at is null)) $$;
select pg_temp.patch_fn('app.api_shop_get(jsonb)'::regprocedure, $o$'response_minutes', app.response_minutes(a.id),$o$, $n$'response_minutes', app.response_minutes(a.id), 'accept_percent', app.accept_percent(a.id),$n$);
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $o$'verified', a.email_verified_at is not null, 'bio'$o$, $n$'verified', a.email_verified_at is not null, 'response_minutes', app.response_minutes(a.id), 'accept_percent', app.accept_percent(a.id), 'bio'$n$);

-- instant book: a renter whose ID we checked, or who finished a rental, is accepted at once
create function app.instant_ok(p_account uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.account a where a.id = p_account and a.email_verified_at is not null and a.suspended_at is null)
     and (exists (select 1 from app.rent_request x where x.renter_id = p_account and x.status in ('confirmed', 'active', 'returned', 'closed'))
       or exists (select 1 from app.id_check c where c.account_id = p_account and c.status = 'approved' and c.valid_until >= (now() at time zone 'America/Toronto')::date)) $$;
select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure, $o$ and r.email_verified_at is not null
    and exists (select 1 from app.rent_request x where x.renter_id = r.id and x.status in ('confirmed', 'active', 'returned', 'closed'));$o$, $n$ and app.instant_ok(r.id);$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)'::regprocedure, $o$Book instantly needs a confirmed email and one finished rental on Ajar, so$o$, $n$Book instantly needs a confirmed email, and a checked ID or one earlier rental on Ajar, so$n$);

-- a lister's year: what finished in it, by month, each amount in the currency it was earned in
create function app.api_earnings(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_acc uuid := app.uuid_of(p, 'account_id'); v_now integer := extract(year from now() at time zone 'America/Toronto'); v_year integer; v jsonb;
begin
  v_year := case when coalesce(p ->> 'year', '') ~ '^20[0-9]{2}$' then (p ->> 'year')::integer else v_now end;
  with e as (
    select (q.closed_at at time zone 'America/Toronto')::date d, q.number, l.title, 'rental' kind, q.currency, coalesce(q.lister_earnings_cents, 0) - q.tip_cents + coalesce(q.commission_cents, 0) gross, coalesce(q.commission_cents, 0) commission, q.tip_cents tip, coalesce(q.lister_earnings_cents, 0) net
      from app.rent_request q join app.listing l on l.id = q.listing_id
     where q.lister_id = v_acc and q.status in ('closed', 'cancelled') and q.closed_at is not null and coalesce(q.lister_earnings_cents, 0) > 0 and (q.payment_id is not null or q.cash_received_at is not null or q.payment_plan = 'invoice')
    union all select (o.closed_at at time zone 'America/Toronto')::date, o.number, o.title, 'sale', o.currency, o.lister_earnings_cents + coalesce(o.commission_cents, 0), coalesce(o.commission_cents, 0), 0, o.lister_earnings_cents
      from app.sale_order o where o.lister_id = v_acc and o.status = 'closed' and o.closed_at is not null and o.lister_earnings_cents > 0
    union all select (t.paid_at at time zone 'America/Toronto')::date, t.number, l.title, 'tip', t.currency, 0, 0, t.cents, t.cents
      from app.tip t join app.rent_request q on q.id = t.request_id join app.listing l on l.id = q.listing_id where t.lister_id = v_acc and t.status = 'paid'),
  y as (select * from e where extract(year from d) = v_year)
  select jsonb_build_object('year', v_year, 'years', (select coalesce(jsonb_agg(x order by x desc), '[]'::jsonb) from (select extract(year from d)::integer x from e union select v_now) z),
    'currency', coalesce((select currency from y group by currency order by sum(net) desc limit 1), app.base_currency()),
    'months', (select coalesce(jsonb_agg(jsonb_build_object('month', m, 'currency', c, 'items', n, 'gross_cents', g, 'commission_cents', k, 'tips_cents', t, 'net_cents', s) order by m, c), '[]'::jsonb)
      from (select extract(month from d)::integer m, currency c, count(*) n, sum(gross) g, sum(commission) k, sum(tip) t, sum(net) s from y group by 1, 2) z),
    'rows', (select coalesce(jsonb_agg(to_jsonb(y) order by d, number), '[]'::jsonb) from y)) into v;
  return v;
end $$;

-- late: the renter may ask to keep it one, two or three more days from today, with the price of each on the button
select pg_temp.patch_fn('app.api_extension_view(jsonb)'::regprocedure, $o$    'extensions', (select$o$, $n$    'late', case when q.renter_id = app.uuid_of(p, 'account_id') and q.status = 'active' and q.start_at is null and q.end_date < (now() at time zone 'America/Toronto')::date and app.setting_bool('extensions_on')
        and not exists (select 1 from app.rental_extension e where e.request_id = q.id and e.status in ('asked', 'accepted'))
        and exists (select 1 from app.payment_customer k where k.party_id = q.renter_id and k.method_id is not null)
      then (select jsonb_agg(jsonb_build_object('end', o.d, 'days', o.d - q.end_date, 'total_cents', (app.quote(l, q.end_date + 1, o.d, q.units) ->> 'total_cents')::integer, 'currency', q.currency) order by o.d)
        from app.listing l, (select (now() at time zone 'America/Toronto')::date + n as d from generate_series(0, 2) n) o
        where l.id = q.listing_id and o.d <= q.end_date + 60 and app.units_free(l, q.end_date + 1, o.d, null, null, q.id) >= q.units) end,
    'extensions', (select$n$);
select pg_temp.patch_fn('app.api_tick_trust(jsonb)'::regprocedure, $o$'renter_late_return_first', 'to', jsonb_build_array(c.r_email), 'data', jsonb_build_object($o$, $n$'renter_late_return_first', 'to', jsonb_build_array(c.r_email), 'data', jsonb_build_object('can_extend', app.setting_bool('extensions_on') and c.end_at is null, $n$);

insert into app.api_allow (name) values ('listing_duplicate'), ('listings_import'), ('price_suggest'), ('earnings');
revoke all on function app.api_listing_duplicate(jsonb), app.api_listings_import(jsonb), app.api_price_suggest(jsonb), app.api_earnings(jsonb), app.response_minutes(uuid), app.accept_percent(uuid), app.instant_ok(uuid), app.tidy_cents(numeric) from public, anon, authenticated;
-- new functions are reached only through app.api and app.door
do $$ declare r record; begin
  for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and (p.proacl is null or has_function_privilege('anon', p.oid, 'execute')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', r.f);
  end loop;
end $$;
update app.schema_marker set version = 134, applied_at = now();
