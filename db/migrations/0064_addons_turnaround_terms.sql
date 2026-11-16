-- Marketplace parity, part 12: add-ons with hour to month prices, a price per month and gap pricing (YORENT_PARITY
-- rows 18 and 44, YP-08 rate cards), turnaround days between trips (row 20) and the lister's own rental terms for all
-- their items, signed at checkout with the rental agreement (row 24). Add-ons are the lister's extras (a helmet, a
-- trailer hitch, set-up); they join the rental price, so the renter's service fee and Ajar's commission apply as on
-- the rental itself, and the payment posts to Ajar's ledger as part of the rental (no new ledger kind).

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('addons_on', 'true', 'Add-ons: listers may offer extras with a rental', 'rentals', true),
  ('addons_max', '12', 'Add-ons: most extras on one listing', 'rentals', false),
  ('turnaround_max_days', '7', 'Turnaround: most days a lister may hold an item after each return', 'rentals', false);

-- ------------------------------------------------------------------ prices per month and the ladder (YP-08)
alter table app.listing add column price_month_cents integer check (price_month_cents is null or price_month_cents between 100 and 100000000),
  add column turnaround_days integer not null default 0 check (turnaround_days between 0 and 30);
alter table app.account add column rental_terms text not null default '' check (length(rental_terms) <= 4000);

-- The cheapest ladder for a number of days: whole months (30 days), then whole weeks, then days; a remainder never
-- costs more than the next period up (6 days at most a week, 3 weeks and 6 days at most a month).
create function app.period_cents(p_days integer, p_day integer, p_week integer, p_month integer) returns integer language plpgsql immutable set search_path = app, pg_temp as $$
declare v_day numeric := coalesce(p_day::numeric, ceil(p_week / 7.0), ceil(p_month / 30.0)); v_months integer := 0; v_rest integer := greatest(coalesce(p_days, 0), 0); v_weeks integer := 0; v_part numeric;
begin
  if v_day is null then return null; end if;
  if p_month is not null then v_months := v_rest / 30; v_rest := v_rest % 30; end if;
  if p_week is not null then v_weeks := v_rest / 7; v_rest := v_rest % 7; end if;
  v_part := v_rest * v_day;
  if p_week is not null then v_part := least(v_part, p_week); end if;
  v_part := v_part + v_weeks * coalesce(p_week, 0);
  if p_month is not null then v_part := least(v_part, p_month); end if;
  return (v_months * coalesce(p_month, 0) + v_part)::integer;
end $$;

select pg_temp.patch_fn('app.quote(app.listing,date,date,integer,numeric,integer)'::regprocedure,
  $o$v_unit := case when l.price_week_cents is not null and v_bill >= 7 then (v_bill / 7) * l.price_week_cents + (v_bill % 7) * l.price_day_cents else v_bill * l.price_day_cents end;$o$,
  $n$v_unit := app.period_cents(v_bill, l.price_day_cents, l.price_week_cents, l.price_month_cents);$n$);

-- ------------------------------------------------------------------ add-ons
create table app.listing_addon (
  id                 uuid primary key default gen_random_uuid(),
  listing_id         uuid not null references app.listing (id) on delete cascade,
  name               text not null check (length(btrim(name)) between 2 and 60),
  note               text check (length(note) <= 200),
  price_rental_cents integer check (price_rental_cents is null or price_rental_cents between 0 and 10000000),
  price_hour_cents   integer check (price_hour_cents is null or price_hour_cents between 0 and 10000000),
  price_day_cents    integer check (price_day_cents is null or price_day_cents between 0 and 10000000),
  price_week_cents   integer check (price_week_cents is null or price_week_cents between 0 and 10000000),
  price_month_cents  integer check (price_month_cents is null or price_month_cents between 0 and 100000000),
  max_qty            integer not null default 1 check (max_qty between 1 and 50),
  required           boolean not null default false,
  active             boolean not null default true,
  sort               integer not null default 0,
  created_at         timestamptz not null default now(),
  check (coalesce(price_rental_cents, price_hour_cents, price_day_cents, price_week_cents, price_month_cents) is not null)
);
create index listing_addon_listing on app.listing_addon (listing_id, sort);

alter table app.rent_request add column addons jsonb not null default '[]'::jsonb check (jsonb_typeof(addons) = 'array'),
  add column addons_cents integer not null default 0 check (addons_cents >= 0);

create function app.addons_json(l app.listing) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'note', a.note, 'rental_cents', a.price_rental_cents, 'hour_cents', a.price_hour_cents, 'day_cents', a.price_day_cents,
    'week_cents', a.price_week_cents, 'month_cents', a.price_month_cents, 'max_qty', a.max_qty, 'required', a.required, 'active', a.active) order by a.sort, a.name), '[]'::jsonb)
  from app.listing_addon a where a.listing_id = l.id and (a.active or false) and app.setting_bool('addons_on') $$;

-- What the chosen add-ons cost for these days or hours: per period by the same ladder as the item, plus any price per
-- rental, times the number chosen. Required add-ons are always on (at least one).
create function app.addons_price(l app.listing, p_sel jsonb, p_days integer, p_hours numeric) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare a app.listing_addon; v_qty integer; v_per integer; v_cents integer; v_lines jsonb := '[]'::jsonb; v_total integer := 0; v_sel jsonb := coalesce(p_sel, '{}'::jsonb);
begin
  if jsonb_typeof(v_sel) <> 'object' then v_sel := '{}'::jsonb; end if;
  if not app.setting_bool('addons_on') then return jsonb_build_object('lines', v_lines, 'cents', 0); end if;
  for a in select * from app.listing_addon where listing_id = l.id and active order by sort, name loop
    v_qty := coalesce(nullif(v_sel ->> a.id::text, '')::integer, 0);
    if a.required then v_qty := greatest(v_qty, 1); end if;
    if v_qty <= 0 then continue; end if;
    if v_qty > a.max_qty then raise exception 'Choose at most % of %.', a.max_qty, a.name using errcode = 'P0001'; end if;
    if p_hours is not null then
      v_per := case when a.price_hour_cents is not null then round(p_hours * a.price_hour_cents)::integer else coalesce(a.price_day_cents, 0) end;
      if a.price_hour_cents is not null and a.price_day_cents is not null then v_per := least(v_per, a.price_day_cents); end if;
    elsif coalesce(a.price_day_cents, a.price_week_cents, a.price_month_cents) is null then
      if a.price_hour_cents is not null and a.price_rental_cents is null then
        if a.required then continue; end if;
        raise exception '% is rented by the hour. Add it to an hourly rental.', a.name using errcode = 'P0001';
      end if;
      v_per := 0;
    else
      v_per := app.period_cents(p_days, a.price_day_cents, a.price_week_cents, a.price_month_cents);
    end if;
    v_cents := (v_per + coalesce(a.price_rental_cents, 0)) * v_qty;
    v_total := v_total + v_cents;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('id', a.id, 'name', a.name, 'qty', v_qty, 'cents', v_cents));
  end loop;
  return jsonb_build_object('lines', v_lines, 'cents', v_total);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Choose how many of each add-on.' using errcode = 'P0001';
end $$;

-- the price on a rental: the quote with the add-ons in the rental price (fees apply), plus the stored delivery or
-- shipping fee (taxed like the whole order), which goes to the lister in full
create or replace function app.rental_price_set(p_request uuid, q jsonb) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare v_h integer; v_tax integer := 0; r record; rq app.rent_request; l app.listing;
begin
  select * into rq from app.rent_request where id = p_request;
  v_h := coalesce(rq.handoff_cents, 0);
  if rq.addons_cents > 0 then
    select * into l from app.listing where id = rq.listing_id;
    q := app.quote(l, rq.start_date, rq.end_date, rq.units, rq.hours, (q ->> 'subtotal_cents')::integer + rq.addons_cents) || jsonb_build_object('billable_days', q -> 'billable_days');
  end if;
  if v_h > 0 then for r in select * from app.tax_rule where active and applies_to = 'both' loop v_tax := v_tax + round(v_h * r.bps / 10000.0)::integer; end loop; end if;
  update app.rent_request set subtotal_cents = (q ->> 'subtotal_cents')::integer, billable_days = (q ->> 'billable_days')::integer, renter_fee_cents = (q ->> 'renter_fee_cents')::integer, renter_fee_bps = (q ->> 'renter_fee_bps')::integer,
    tax_cents = (q ->> 'tax_cents')::integer + v_tax, handoff_tax_cents = v_tax,
    total_cents = (q ->> 'total_cents')::integer + v_h + v_tax, deposit_cents = (q ->> 'deposit_cents')::integer, commission_bps = (q ->> 'commission_bps')::integer, commission_cents = (q ->> 'commission_cents')::integer,
    lister_earnings_cents = (q ->> 'lister_earnings_cents')::integer + v_h where id = p_request;
end $$;

select pg_temp.patch_fn('app.rental_create(jsonb)', $o$v_answers jsonb; v_hand jsonb;$o$, $n$v_answers jsonb; v_hand jsonb; v_add jsonb;$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)', $o$  q := app.quote(l, v_start, v_end, v_units, v_hours);$o$, $n$  q := app.quote(l, v_start, v_end, v_units, v_hours);
  v_add := app.addons_price(l, p -> 'addons', coalesce((q ->> 'billable_days')::integer, v_days), v_hours);$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)', $o$  perform app.rental_price_set(v.id, q);
  select total_cents, tax_cents into v.total_cents, v.tax_cents from app.rent_request where id = v.id;$o$, $n$  if (v_add ->> 'cents')::integer > 0 or jsonb_array_length(v_add -> 'lines') > 0 then update app.rent_request set addons = v_add -> 'lines', addons_cents = (v_add ->> 'cents')::integer where id = v.id; end if;
  perform app.rental_price_set(v.id, q);
  select total_cents, tax_cents, subtotal_cents into v.total_cents, v.tax_cents, v.subtotal_cents from app.rent_request where id = v.id;$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)', $o$  return q || jsonb_build_object('total_cents', v.total_cents, 'tax_cents', v.tax_cents,$o$, $n$  return q || jsonb_build_object('total_cents', v.total_cents, 'tax_cents', v.tax_cents, 'subtotal_cents', v.subtotal_cents, 'addons', v_add -> 'lines', 'addons_cents', (v_add ->> 'cents')::integer,$n$);

-- the renter's live price on the rent form includes the add-ons they tick
create or replace function app.api_quote(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.listing; v_start date := nullif(p ->> 'start', '')::date; v_end date := coalesce(nullif(p ->> 'end', '')::date, nullif(p ->> 'start', '')::date); v_hours numeric := nullif(p ->> 'hours', '')::numeric; q jsonb; v_add jsonb;
  v_units integer;
begin
  select * into l from app.listing where slug = p ->> 'slug' and status = 'published';
  if l.id is null or v_start is null or v_end < v_start or v_end - v_start > 366 then return null; end if;
  if v_hours is not null and l.price_hour_cents is null then return null; end if;
  v_units := greatest(coalesce(nullif(p ->> 'units', '')::integer, 1), 1);
  q := app.quote(l, v_start, v_end, v_units, v_hours);
  v_add := app.addons_price(l, p -> 'addons', coalesce((q ->> 'billable_days')::integer, v_end - v_start + 1), v_hours);
  if (v_add ->> 'cents')::integer > 0 then
    q := app.quote(l, v_start, v_end, v_units, v_hours, (q ->> 'subtotal_cents')::integer + (v_add ->> 'cents')::integer)
      || jsonb_build_object('price_adjust_percent', q -> 'price_adjust_percent', 'billable_days', q -> 'billable_days', 'rental_cents', (q ->> 'subtotal_cents')::integer);
  end if;
  -- the public quote is the renter's side only
  return q - 'commission_bps' - 'commission_cents' - 'lister_earnings_cents' || jsonb_build_object('free_units', app.units_free(l, v_start, v_end),
    'addons', v_add -> 'lines', 'addons_cents', (v_add ->> 'cents')::integer,
    'closed', (select coalesce(jsonb_agg(d::date), '[]'::jsonb) from generate_series(v_start, v_end, interval '1 day') d where app.is_closed(l, d::date)));
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then return null;
end $$;

-- the lister's add-ons for one listing: list, add, change, remove
create function app.api_listing_addons(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.listing;
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id');
  if l.id is null then raise exception 'Listing not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('on', app.setting_bool('addons_on'), 'max', app.setting_int('addons_max'), 'currency', app.listing_currency(l), 'rows', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'note', a.note,
    'rental_cents', a.price_rental_cents, 'hour_cents', a.price_hour_cents, 'day_cents', a.price_day_cents, 'week_cents', a.price_week_cents, 'month_cents', a.price_month_cents,
    'max_qty', a.max_qty, 'required', a.required, 'active', a.active) order by a.sort, a.name) from app.listing_addon a where a.listing_id = l.id), '[]'::jsonb));
end $$;

create function app.api_listing_addon_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v_id uuid := app.uuid_of(p, 'addon_id'); a app.listing_addon; v_name text := btrim(coalesce(p ->> 'name', ''));
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') for update;
  if l.id is null then raise exception 'Listing not found.' using errcode = 'P0001'; end if;
  if not app.setting_bool('addons_on') then raise exception 'Add-ons are switched off for now.' using errcode = 'P0001'; end if;
  if v_id is not null then
    select * into a from app.listing_addon where id = v_id and listing_id = l.id for update;
    if a.id is null then raise exception 'Add-on not found.' using errcode = 'P0001'; end if;
    if p ->> 'action' = 'delete' then delete from app.listing_addon where id = a.id; return jsonb_build_object('ok', true, 'deleted', true); end if;
  elsif (select count(*) from app.listing_addon where listing_id = l.id) >= app.setting_int('addons_max') then
    raise exception 'A listing can have up to % add-ons.', app.setting_int('addons_max') using errcode = 'P0001';
  end if;
  if length(v_name) < 2 then raise exception 'Name the add-on (for example Helmet or Set-up).' using errcode = 'P0001'; end if;
  if app.has_contact(v_name || ' ' || coalesce(p ->> 'note', '')) then raise exception 'Leave phone numbers and email addresses out of add-ons.' using errcode = 'P0001'; end if;
  if coalesce(app.cents_of(p ->> 'rental'), app.cents_of(p ->> 'hour'), app.cents_of(p ->> 'day'), app.cents_of(p ->> 'week'), app.cents_of(p ->> 'month')) is null then
    raise exception 'Give the add-on at least one price: per rental, hour, day, week or month.' using errcode = 'P0001';
  end if;
  if v_id is null then insert into app.listing_addon (listing_id, name, price_rental_cents) values (l.id, left(v_name, 60), 0) returning * into a; end if;
  update app.listing_addon set name = left(v_name, 60), note = nullif(left(btrim(coalesce(p ->> 'note', '')), 200), ''), price_rental_cents = app.cents_of(p ->> 'rental'), price_hour_cents = app.cents_of(p ->> 'hour'),
    price_day_cents = app.cents_of(p ->> 'day'), price_week_cents = app.cents_of(p ->> 'week'), price_month_cents = app.cents_of(p ->> 'month'),
    max_qty = coalesce(nullif(p ->> 'max_qty', '')::integer, 1), required = coalesce((p ->> 'required')::boolean, false), active = coalesce((p ->> 'active')::boolean, true),
    sort = coalesce(nullif(p ->> 'sort', '')::integer, sort) where id = a.id;
  if l.status = 'published' then perform app.listing_touch_public(l); end if;
  return jsonb_build_object('ok', true, 'id', a.id);
exception when invalid_text_representation or check_violation or numeric_value_out_of_range then raise exception 'One of the values could not be read. Prices are amounts like 12.50; at most 50 of one add-on.' using errcode = 'P0001';
end $$;

-- ------------------------------------------------------------------ turnaround days: a returned item is held before the next trip
select pg_temp.patch_fn('app.units_free(app.listing,date,date,timestamp with time zone,timestamp with time zone,uuid)'::regprocedure,
  $o$and d::date between q.start_date and q.end_date$o$, $n$and d::date between q.start_date and q.end_date + case when q.start_at is null then l.turnaround_days else 0 end$n$);
select pg_temp.patch_fn('app.units_free(app.listing,date,date,timestamp with time zone,timestamp with time zone,uuid)'::regprocedure,
  $o$from generate_series(p_start, p_end, interval '1 day') d) t$o$, $n$from generate_series(p_start, p_end + case when p_start_at is null then l.turnaround_days else 0 end, interval '1 day') d) t$n$);

select pg_temp.patch_fn('app.api_listing_rental_set(jsonb)', $o$    terms = case when f ? 'terms' then left(btrim(f ->> 'terms'), 4000) else terms end$o$, $n$    terms = case when f ? 'terms' then left(btrim(f ->> 'terms'), 4000) else terms end,
    turnaround_days = case when f ? 'turnaround_days' then coalesce(nullif(f ->> 'turnaround_days', '')::integer, 0) else turnaround_days end$n$);
select pg_temp.patch_fn('app.api_listing_rental_set(jsonb)', $o$  if l.rent_mode <> 'daily' and$o$, $n$  if l.turnaround_days > app.setting_int('turnaround_max_days') then raise exception 'Hold an item at most % days after a return.', app.setting_int('turnaround_max_days') using errcode = 'P0001'; end if;
  if l.rent_mode <> 'daily' and$n$);

-- ------------------------------------------------------------------ the price per month on the listing form
select pg_temp.patch_fn('app.api_listing_save(jsonb)', $o$v_price integer; v_week integer;$o$, $n$v_price integer; v_week integer; v_month integer;$n$);
select pg_temp.patch_fn('app.api_listing_save(jsonb)', $o$  if f ? 'category_id' and nullif$o$, $n$  if f ? 'price_month' then v_month := case when nullif(btrim(f ->> 'price_month'), '') is null then null else round((f ->> 'price_month')::numeric * 100)::integer end;
    if v_month is not null and v_month < 100 then raise exception 'The price per month must be at least 1.00.' using errcode = 'P0001'; end if; end if;
  if f ? 'category_id' and nullif$n$);
select pg_temp.patch_fn('app.api_listing_save(jsonb)', $o$    price_week_cents = case when f ? 'price_week' then v_week else price_week_cents end,$o$, $n$    price_week_cents = case when f ? 'price_week' then v_week else price_week_cents end,
    price_month_cents = case when f ? 'price_month' then v_month else price_month_cents end,$n$);
select pg_temp.patch_fn('app.listing_card(app.listing)'::regprocedure, $o$'price_week_cents', l.price_week_cents,$o$, $n$'price_week_cents', l.price_week_cents, 'price_month_cents', l.price_month_cents,$n$);
select pg_temp.patch_fn('app.listing_mine_json(app.listing)'::regprocedure, $o$'price_week_cents', l.price_week_cents,$o$, $n$'price_week_cents', l.price_week_cents, 'price_month_cents', l.price_month_cents, 'turnaround_days', l.turnaround_days,$n$);

-- ------------------------------------------------------------------ the lister's own terms for all their items (row 24)
create function app.api_lister_terms(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uuid_of(p, 'account_id'); v_terms text;
begin
  if v_me is null or not exists (select 1 from app.account where id = v_me) then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if p ? 'terms' then
    v_terms := left(btrim(coalesce(p ->> 'terms', '')), 4000);
    if app.has_contact(v_terms) then raise exception 'Leave phone numbers and email addresses out of your terms.' using errcode = 'P0001'; end if;
    update app.account set rental_terms = v_terms where id = v_me;
  end if;
  return jsonb_build_object('terms', (select rental_terms from app.account where id = v_me));
end $$;

select pg_temp.patch_fn('app.rental_terms_fields(app.rent_request)'::regprocedure, $o$app.mask_contact(l.terms)$o$, $n$app.mask_contact(concat_ws(E'\n\n', nullif(btrim(o.rental_terms), ''), nullif(btrim(l.terms), '')))$n$);
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $o$'terms', app.mask_contact(l.terms),$o$, $n$'terms', app.mask_contact(l.terms), 'store_terms', nullif(app.mask_contact(a.rental_terms), ''), 'addons', app.addons_json(l), 'turnaround_days', l.turnaround_days,$n$);
select pg_temp.patch_fn('app.api_request_view(jsonb)', $o$    'answers', (select checkout_answers from app.rent_request where id = v_id),$o$, $n$    'answers', (select checkout_answers from app.rent_request where id = v_id),
    'addons', (select addons from app.rent_request where id = v_id), 'addons_cents', (select addons_cents from app.rent_request where id = v_id),$n$);

insert into app.api_allow (name) values ('listing_addons'), ('listing_addon_save'), ('lister_terms');
select app.posture(array['listing_addon']);
select app.posture(array[]::text[]);
update app.schema_marker set version = 64, applied_at = now();
