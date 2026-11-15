-- Marketplace parity, part 8: how an item gets to the renter (YP-40, and the covered row "delivery priced by distance").
-- A lister keeps shipping profiles (a flat fee, a table by weight or a carrier's base plus per-kilo rate, each with a
-- lead time) and puts one on a listing with its weight; a listing may also deliver within a radius at a base fee plus a
-- fee per kilometre. The renter picks pickup, delivery or shipping on the rent form; the fee joins the rental total and
-- goes to the lister in full (no commission on it). See docs/changes.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('handoff_on', 'true', 'Delivery and shipping: let listers deliver or ship, with the fee on the rental', 'rentals', true),
  ('delivery_max_km', '100', 'Delivery: the furthest radius a lister may deliver within, in kilometres', 'rentals', true);

create table app.ship_profile (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references app.account (id) on delete cascade,
  name          text not null check (length(btrim(name)) between 2 and 60),
  kind          text not null check (kind in ('flat', 'weight', 'carrier')),
  flat_cents    integer check (flat_cents between 0 and 100000000),
  -- weight: [{"up_to_kg": 5, "cents": 1500}, ...] ascending; carrier: base plus a rate per kilo
  weight_table  jsonb not null default '[]' check (jsonb_typeof(weight_table) = 'array'),
  carrier       text check (length(carrier) <= 60),
  base_cents    integer check (base_cents between 0 and 100000000),
  per_kg_cents  integer check (per_kg_cents between 0 and 10000000),
  lead_days     integer not null default 2 check (lead_days between 0 and 30),
  both_ways     boolean not null default true,
  -- the provinces it ships to (two letters, from the postal code's first letter); empty: all of Canada
  regions       text[] not null default '{}' check (regions <@ array['NL', 'NS', 'PE', 'NB', 'QC', 'ON', 'MB', 'SK', 'AB', 'BC', 'NT', 'YT']),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index ship_profile_account on app.ship_profile (account_id);

alter table app.listing add column ship_profile_id uuid references app.ship_profile (id) on delete set null,
  add column weight_kg numeric(8, 2) check (weight_kg > 0 and weight_kg < 100000),
  add column delivery_km integer check (delivery_km between 1 and 1000),
  add column delivery_base_cents integer check (delivery_base_cents between 0 and 100000000),
  add column delivery_km_cents integer check (delivery_km_cents between 0 and 1000000);
create index listing_ship_profile on app.listing (ship_profile_id);

alter table app.rent_request add column handoff text not null default 'pickup' check (handoff in ('pickup', 'delivery', 'shipping')),
  add column handoff_address text check (length(handoff_address) <= 300),
  add column handoff_postal text check (length(handoff_postal) <= 10),
  add column handoff_km numeric(8, 1),
  add column handoff_cents integer not null default 0 check (handoff_cents >= 0),
  add column handoff_tax_cents integer not null default 0 check (handoff_tax_cents >= 0),
  add column ship_lead_days integer,
  add column tracking text check (length(tracking) <= 120),
  add column shipped_at timestamptz;

create function app.postal_province(p_postal text) returns text language sql immutable as $$
  select case upper(left(btrim(coalesce(p_postal, '')), 1)) when 'A' then 'NL' when 'B' then 'NS' when 'C' then 'PE' when 'E' then 'NB' when 'G' then 'QC' when 'H' then 'QC' when 'J' then 'QC'
    when 'K' then 'ON' when 'L' then 'ON' when 'M' then 'ON' when 'N' then 'ON' when 'P' then 'ON' when 'R' then 'MB' when 'S' then 'SK' when 'T' then 'AB' when 'V' then 'BC' when 'X' then 'NT' when 'Y' then 'YT' end $$;

-- a profile's fee for a weight (null weight: the flat fee or the first row of the table)
create function app.ship_fee(s app.ship_profile, p_kg numeric) returns integer language plpgsql stable set search_path = app, pg_temp as $$
declare v integer;
begin
  if s.kind = 'flat' then return coalesce(s.flat_cents, 0); end if;
  if s.kind = 'carrier' then return coalesce(s.base_cents, 0) + ceil(coalesce(p_kg, 1) * coalesce(s.per_kg_cents, 0))::integer; end if;
  select (e ->> 'cents')::integer into v from jsonb_array_elements(s.weight_table) e where (e ->> 'up_to_kg')::numeric >= coalesce(p_kg, 0) order by (e ->> 'up_to_kg')::numeric limit 1;
  if v is null then raise exception 'This item is heavier than its shipping table covers. Choose pickup or ask the lister.' using errcode = 'P0001'; end if;
  return v;
end $$;

-- dollars typed by a person ("12", "12.50", "$1,200") to cents; blank is null, anything else is an error
create function app.cents_of(p_text text) returns integer language plpgsql immutable as $$
declare v text := replace(replace(btrim(coalesce(p_text, '')), '$', ''), ',', '');
begin
  if v = '' then return null; end if;
  if v !~ '^[0-9]{1,7}(\.[0-9]{1,2})?$' then raise exception 'Write the amount in dollars, like 12.50.' using errcode = 'P0001'; end if;
  return round(v::numeric * 100)::integer;
end $$;
create function app.postal_point(p_postal text) returns numeric[] language sql stable security definer set search_path = app, pg_temp as $$
  select case when count(*) > 0 then array[avg(lat)::numeric, avg(lng)::numeric] end from app.ca_address
   where upper(replace(postal, ' ', '')) = upper(replace(coalesce(p_postal, ''), ' ', '')) and lat is not null $$;

-- the ways a listing can reach the renter, and the fee for one of them
create function app.handoff_options(l app.listing) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('pickup', true,
    'delivery', case when app.setting_bool('handoff_on') and l.delivery_km is not null and l.pickup_lat is not null then jsonb_build_object('km', l.delivery_km, 'base_cents', coalesce(l.delivery_base_cents, 0), 'km_cents', coalesce(l.delivery_km_cents, 0)) end,
    'shipping', (select jsonb_build_object('name', s.name, 'kind', s.kind, 'carrier', s.carrier, 'lead_days', s.lead_days, 'both_ways', s.both_ways, 'regions', s.regions, 'cents', app.ship_fee(s, l.weight_kg))
      from app.ship_profile s where s.id = l.ship_profile_id and s.active and app.setting_bool('handoff_on'))) $$;

create function app.handoff_fee(l app.listing, p_method text, p_postal text, p_units integer default 1) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare o jsonb := app.handoff_options(l); v_pt numeric[]; v_km numeric; v_cents integer;
begin
  if coalesce(p_method, 'pickup') = 'pickup' then return jsonb_build_object('method', 'pickup', 'cents', 0); end if;
  if p_method = 'delivery' then
    if o -> 'delivery' is null or jsonb_typeof(o -> 'delivery') = 'null' then raise exception 'This item is pickup only.' using errcode = 'P0001'; end if;
    v_pt := app.postal_point(p_postal);
    if v_pt is null then raise exception 'We could not place that postal code. Check it, or choose pickup.' using errcode = 'P0001'; end if;
    v_km := round(app.km_between(l.pickup_lat::numeric, l.pickup_lng::numeric, v_pt[1], v_pt[2]), 1);
    if v_km > l.delivery_km then raise exception 'That address is % km away; this lister delivers within % km. Choose pickup instead.', v_km, l.delivery_km using errcode = 'P0001'; end if;
    v_cents := coalesce(l.delivery_base_cents, 0) + ceil(v_km * coalesce(l.delivery_km_cents, 0))::integer;
    return jsonb_build_object('method', 'delivery', 'cents', v_cents, 'km', v_km);
  end if;
  if p_method = 'shipping' then
    if o -> 'shipping' is null or jsonb_typeof(o -> 'shipping') = 'null' then raise exception 'This item does not ship.' using errcode = 'P0001'; end if;
    if jsonb_array_length(o #> '{shipping,regions}') > 0 and not (o #> '{shipping,regions}') ? coalesce(app.postal_province(p_postal), '') then
      raise exception '%', case when app.postal_province(p_postal) is null then 'Write your postal code so we can check the lister ships there.' else 'This lister does not ship to ' || app.postal_province(p_postal) || '. Choose pickup or delivery.' end using errcode = 'P0001';
    end if;
    -- one parcel per unit
    return jsonb_build_object('method', 'shipping', 'cents', (o #>> '{shipping,cents}')::integer * greatest(coalesce(p_units, 1), 1), 'lead_days', (o #>> '{shipping,lead_days}')::integer);
  end if;
  raise exception 'Choose pickup, delivery or shipping.' using errcode = 'P0001';
end $$;

-- the price on a rental: the quote plus the stored delivery or shipping fee (taxed like the whole order), which goes to the lister in full
create or replace function app.rental_price_set(p_request uuid, q jsonb) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare v_h integer; v_tax integer := 0; r record;
begin
  select handoff_cents into v_h from app.rent_request where id = p_request;
  v_h := coalesce(v_h, 0);
  if v_h > 0 then for r in select * from app.tax_rule where active and applies_to = 'both' loop v_tax := v_tax + round(v_h * r.bps / 10000.0)::integer; end loop; end if;
  update app.rent_request set subtotal_cents = (q ->> 'subtotal_cents')::integer, billable_days = (q ->> 'billable_days')::integer, renter_fee_cents = (q ->> 'renter_fee_cents')::integer, renter_fee_bps = (q ->> 'renter_fee_bps')::integer,
    tax_cents = (q ->> 'tax_cents')::integer + v_tax, handoff_tax_cents = v_tax,
    total_cents = (q ->> 'total_cents')::integer + v_h + v_tax, deposit_cents = (q ->> 'deposit_cents')::integer, commission_bps = (q ->> 'commission_bps')::integer, commission_cents = (q ->> 'commission_cents')::integer,
    lister_earnings_cents = (q ->> 'lister_earnings_cents')::integer + v_h where id = p_request;
end $$;

select pg_temp.patch_fn('app.rental_create(jsonb)', $o$v_answers jsonb;$o$, $n$v_answers jsonb; v_hand jsonb;$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)', $o$  q := app.quote(l, v_start, v_end, v_units, v_hours);$o$, $n$  q := app.quote(l, v_start, v_end, v_units, v_hours);
  v_hand := app.handoff_fee(l, coalesce(nullif(p ->> 'handoff', ''), 'pickup'), p ->> 'handoff_postal', v_units);
  if v_hand ->> 'method' <> 'pickup' and length(btrim(coalesce(p ->> 'handoff_address', ''))) < 6 then raise exception 'Write the address for the % (street, city).', v_hand ->> 'method' using errcode = 'P0001'; end if;
  if v_hand ->> 'method' = 'shipping' and v_start < v_today + (v_hand ->> 'lead_days')::integer then raise exception 'Shipping takes % days. Choose a first day on or after %, or pick it up.', v_hand ->> 'lead_days', to_char(v_today + (v_hand ->> 'lead_days')::integer, 'FMMonth FMDD') using errcode = 'P0001'; end if;$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)', $o$  perform app.rental_price_set(v.id, q);$o$, $n$  if v_hand ->> 'method' <> 'pickup' then
    update app.rent_request set handoff = v_hand ->> 'method', handoff_cents = (v_hand ->> 'cents')::integer, handoff_km = (v_hand ->> 'km')::numeric, ship_lead_days = (v_hand ->> 'lead_days')::integer,
      handoff_address = left(btrim(p ->> 'handoff_address'), 300), handoff_postal = left(upper(btrim(coalesce(p ->> 'handoff_postal', ''))), 10) where id = v.id;
  end if;
  perform app.rental_price_set(v.id, q);
  select total_cents, tax_cents into v.total_cents, v.tax_cents from app.rent_request where id = v.id;$n$);
select pg_temp.patch_fn('app.rental_create(jsonb)', $o$  return q || jsonb_build_object('id', v.id,$o$, $n$  return q || jsonb_build_object('total_cents', v.total_cents, 'tax_cents', v.tax_cents, 'handoff', v_hand ->> 'method', 'handoff_cents', (v_hand ->> 'cents')::integer,
    'handoff_address', case when v_hand ->> 'method' <> 'pickup' then left(btrim(p ->> 'handoff_address'), 300) end, 'id', v.id,$n$);

-- the rental views carry the way it gets there; the lister adds tracking once it ships
select pg_temp.patch_fn('app.api_request_view(jsonb)', $o$    'answers', (select checkout_answers from app.rent_request where id = v_id),$o$, $n$    'answers', (select checkout_answers from app.rent_request where id = v_id),
    'handoff', (select jsonb_build_object('method', handoff, 'address', handoff_address, 'postal', handoff_postal, 'km', handoff_km, 'cents', handoff_cents, 'lead_days', ship_lead_days, 'tracking', tracking, 'shipped_at', shipped_at) from app.rent_request where id = v_id),$n$);

create function app.api_handoff_quote(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare l app.listing;
begin
  select * into l from app.listing where slug = p ->> 'slug' and status = 'published';
  if l.id is null then raise exception 'This listing is not available right now.' using errcode = 'P0001'; end if;
  return app.handoff_fee(l, p ->> 'method', p ->> 'postal', coalesce(nullif(p ->> 'units', '')::integer, 1)) || jsonb_build_object('currency', app.listing_currency(l));
exception when invalid_text_representation then raise exception 'Choose how many.' using errcode = 'P0001';
end $$;

create function app.api_request_ship(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; v_track text := left(btrim(coalesce(p ->> 'tracking', '')), 120); a app.account; l app.listing;
begin
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') and lister_id = app.uuid_of(p, 'account_id') for update;
  if q.id is null then raise exception 'Rental not found.' using errcode = 'P0001'; end if;
  if q.handoff = 'pickup' then raise exception 'This rental is picked up, so there is nothing to send.' using errcode = 'P0001'; end if;
  if q.status not in ('confirmed', 'active') then raise exception 'Send it once the rental is paid.' using errcode = 'P0001'; end if;
  if q.handoff = 'shipping' and length(v_track) < 4 then raise exception 'Add the tracking number from the carrier.' using errcode = 'P0001'; end if;
  update app.rent_request set tracking = nullif(v_track, ''), shipped_at = now() where id = q.id;
  select * into a from app.account where id = q.renter_id; select * into l from app.listing where id = q.listing_id;
  perform app.act('request', 'Rental ' || q.number || case when q.handoff = 'shipping' then ' was shipped' else ' is out for delivery' end, '/staff/requests/' || q.id, 'shipped', 'rent_request', q.id::text);
  return jsonb_build_object('ok', true, 'notices', jsonb_build_array(jsonb_build_object('code', 'renter_rental_shipped', 'to', jsonb_build_array(a.email),
    'data', jsonb_build_object('first', app.first_name(a.name), 'number', q.number, 'title', l.title, 'method', q.handoff, 'tracking', nullif(v_track, ''), 'start_date', q.start_date, 'id', q.id))));
end $$;

-- the lister's shipping profiles and a listing's delivery and shipping settings
create function app.api_ship_profiles(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('currency', (select coalesce(a.currency, app.base_currency()) from app.account a where a.id = app.uuid_of(p, 'account_id')), 'rows', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'flat_cents', s.flat_cents, 'weight_table', s.weight_table, 'carrier', s.carrier, 'base_cents', s.base_cents,
    'per_kg_cents', s.per_kg_cents, 'regions', s.regions, 'lead_days', s.lead_days, 'both_ways', s.both_ways, 'active', s.active, 'listings', (select count(*) from app.listing l where l.ship_profile_id = s.id)) order by s.name), '[]'::jsonb))
  from app.ship_profile s where s.account_id = app.uuid_of(p, 'account_id') $$;

create function app.api_ship_profile_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uuid_of(p, 'account_id'); v_id uuid := app.uuid_of(p, 'id'); v_kind text := coalesce(p ->> 'kind', 'flat'); v_table jsonb := '[]'; e jsonb; v_last numeric := 0; s app.ship_profile;
  c_cents integer := app.cents_of(p ->> 'flat'); c_base integer := app.cents_of(p ->> 'base'); c_kg integer := app.cents_of(p ->> 'per_kg');
begin
  if v_me is null then raise exception 'Sign in first.' using errcode = 'P0001'; end if;
  if p ->> 'action' = 'delete' then
    delete from app.ship_profile where id = v_id and account_id = v_me;
    return jsonb_build_object('ok', true);
  end if;
  if length(btrim(coalesce(p ->> 'name', ''))) < 2 then raise exception 'Give the profile a short name, like "Small parcel".' using errcode = 'P0001'; end if;
  if v_kind = 'flat' and c_cents is null then raise exception 'Write the flat shipping fee.' using errcode = 'P0001'; end if;
  if v_kind = 'carrier' and (c_base is null or c_kg is null) then raise exception 'Write the carrier''s base fee and the fee per kilo.' using errcode = 'P0001'; end if;
  if v_kind = 'weight' then
    for e in select * from jsonb_array_elements(coalesce(p -> 'weight_table', '[]'::jsonb)) loop
      if (e ->> 'up_to_kg')::numeric <= v_last or app.cents_of(e ->> 'price') is null then raise exception 'Each row needs a weight above the last one and a fee.' using errcode = 'P0001'; end if;
      v_last := (e ->> 'up_to_kg')::numeric;
      v_table := v_table || jsonb_build_array(jsonb_build_object('up_to_kg', v_last, 'cents', app.cents_of(e ->> 'price')));
    end loop;
    if jsonb_array_length(v_table) = 0 then raise exception 'Add at least one weight row.' using errcode = 'P0001'; end if;
  elsif v_kind not in ('flat', 'carrier') then raise exception 'Choose flat, by weight or carrier rate.' using errcode = 'P0001'; end if;
  if v_id is null then
    if (select count(*) from app.ship_profile where account_id = v_me) >= 20 then raise exception 'You can keep up to 20 shipping profiles.' using errcode = 'P0001'; end if;
    insert into app.ship_profile (account_id, name, kind) values (v_me, btrim(p ->> 'name'), v_kind) returning * into s;
  else
    select * into s from app.ship_profile where id = v_id and account_id = v_me for update;
    if s.id is null then raise exception 'Profile not found.' using errcode = 'P0001'; end if;
  end if;
  update app.ship_profile set name = left(btrim(p ->> 'name'), 60), kind = v_kind, flat_cents = case when v_kind = 'flat' then c_cents end, weight_table = v_table,
    carrier = nullif(left(btrim(coalesce(p ->> 'carrier', '')), 60), ''), base_cents = case when v_kind = 'carrier' then c_base end, per_kg_cents = case when v_kind = 'carrier' then c_kg end,
    lead_days = coalesce(nullif(p ->> 'lead_days', '')::integer, 2),
    regions = array(select distinct upper(btrim(x)) from regexp_split_to_table(coalesce(p ->> 'regions', ''), '[ ,]+') x where btrim(x) <> '' order by 1), both_ways = coalesce((p ->> 'both_ways')::boolean, true), active = coalesce((p ->> 'active')::boolean, true), updated_at = now()
    where id = s.id;
  return jsonb_build_object('ok', true, 'id', s.id);
exception when invalid_text_representation or check_violation or numeric_value_out_of_range then raise exception 'One of the values could not be read. Lead time is 0 to 30 days, weights are kilos, provinces are two letters like ON.' using errcode = 'P0001';
end $$;

create function app.api_listing_handoff(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; v_prof uuid := app.uuid_of(p, 'ship_profile_id'); v_km integer := nullif(p ->> 'delivery_km', '')::integer;
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') for update;
  if l.id is null then raise exception 'Listing not found.' using errcode = 'P0001'; end if;
  if v_prof is not null and not exists (select 1 from app.ship_profile where id = v_prof and account_id = l.account_id) then raise exception 'Choose one of your shipping profiles.' using errcode = 'P0001'; end if;
  if v_km is not null and v_km > app.setting_int('delivery_max_km') then raise exception 'Deliver within % km at most.', app.setting_int('delivery_max_km') using errcode = 'P0001'; end if;
  if v_km is not null and l.pickup_lat is null then raise exception 'Add the pickup address first, so we can measure the delivery distance from it.' using errcode = 'P0001'; end if;
  update app.listing set ship_profile_id = v_prof, weight_kg = nullif(p ->> 'weight_kg', '')::numeric, delivery_km = v_km,
    delivery_base_cents = case when v_km is not null then coalesce(app.cents_of(p ->> 'delivery_base'), 0) end, delivery_km_cents = case when v_km is not null then coalesce(app.cents_of(p ->> 'delivery_per_km'), 0) end, updated_at = now()
    where id = l.id;
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or check_violation or numeric_value_out_of_range then raise exception 'One of the values could not be read. Weight is in kilos; the radius is whole kilometres.' using errcode = 'P0001';
end $$;


-- the listing page offers the ways it can come; the lister's edit page shows what is set
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $o$'units', l.units, 'rent_mode', l.rent_mode,$o$, $n$'handoff', app.handoff_options(l), 'units', l.units, 'rent_mode', l.rent_mode,$n$);
select pg_temp.patch_fn('app.listing_mine_json(app.listing)'::regprocedure, $o$'sale_mode', l.sale_mode,$o$, $n$'handoff_on', app.setting_bool('handoff_on'), 'ship_profile_id', l.ship_profile_id, 'weight_kg', l.weight_kg, 'delivery_km', l.delivery_km,
  'delivery_base_cents', l.delivery_base_cents, 'delivery_km_cents', l.delivery_km_cents, 'has_pickup_point', l.pickup_lat is not null, 'sale_mode', l.sale_mode,$n$);

insert into app.api_allow (name) values ('handoff_quote'), ('request_ship'), ('ship_profiles'), ('ship_profile_save'), ('listing_handoff');
select app.posture(array['ship_profile']);
update app.schema_marker set version = 54, applied_at = now();
