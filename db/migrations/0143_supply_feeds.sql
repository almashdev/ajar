-- 0143 REQ-031: stays, boats, jet skis and chauffeurs. Posted here they live here and go out in our feed; the ones that live on
-- Boook.ca are read from its feed and shown here, each opening its own page there. A car is not an Ajar listing: CarmaCars.ca takes it.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values ('boook_feed_on', 'true', 'Stays, boats, jet skis and chauffeurs: read the ones on Boook.ca every 30 minutes', 'sourcing', true);

insert into app.category (id, name, blurb, examples, requires_approval, sort, traits) values
  ('stays', 'Small stays', 'Cottages, cabins, guest rooms and small inns for a night, a weekend or a week, from the people who run them.', 'cottage, cabin, guest room, small inn', true, 104, '{}'),
  ('chauffeur', 'Chauffeurs', 'A driver with a car for the airport, a wedding or a day of meetings, from local drivers and companies.', 'airport transfer, wedding driver, day driver', true, 106, '{}')
on conflict (id) do nothing;
insert into app.category_attribute (category_id, key, label, kind, choices, is_filter, sort) values
  ('stays', 'guests', 'Guests it sleeps', 'number', '{}', true, 10), ('stays', 'bedrooms', 'Bedrooms', 'number', '{}', true, 20),
  ('stays', 'whole_place', 'The guest has the whole place', 'yes_no', '{}', true, 30), ('stays', 'registration', 'Short stay registration number, if your town asks for one', 'text', '{}', false, 40),
  ('chauffeur', 'seats', 'Passenger seats', 'number', '{}', true, 10), ('chauffeur', 'licensed', 'Licensed and insured to carry passengers', 'yes_no', '{}', true, 20)
on conflict (category_id, key) do nothing;
insert into app.seo_category_model (category_id, rent_day_pct, min_day_cents) values ('stays', 0.1, 6000), ('chauffeur', 1.5, 15000) on conflict do nothing;
update app.category set blurb = 'Utility trailers, tow-behind campers and e-bikes for a move, a trip or a weekend haul.', examples = 'utility trailer, camper trailer, e-bike' where id = 'vehicles-trailers' and examples = 'utility trailer, cargo van, camper, e-bike';
update app.category set blurb = 'Canoes, small boats, jet skis and paddle boards for a day on the water.', examples = 'canoe, fishing boat, jet ski, paddle board' where id = 'boats-watercraft' and examples = 'canoe, paddle board, fishing boat, life jacket';

-- what a listing is in the feed; empty: not one of the four kinds (a life jacket, a trailer for a boat)
create function app.supply_kind(p_category text, p_title text) returns text language sql immutable set search_path = app, pg_temp as $$
  select case when p_category = 'stays' then 'stay' when p_category = 'chauffeur' then 'chauffeur' when p_category <> 'boats-watercraft' then null
    when p_title ~* '\m(life ?(jacket|vest)s?|pfds?|trailers?|lifts?|anchors?|covers?|wet ?suits?|tubes?|coolers?|fenders?|docks?|dollys?|racks?|motors? only)\M' then null
    when p_title ~* '\m(jet[- ]?skis?|sea-?doos?|wave ?runners?|personal watercraft|pwc)\M' then 'jet_ski'
    when p_title ~* '\mpaddles?\M' and p_title !~* '\m(paddle ?boards?|boats?|canoes?|kayaks?|sup|pedal)\M' then null else 'boat' end $$;
-- a car, a van or a pickup truck a person drives away. Not a trailer, a toy, a part, a rack, a ride with a driver.
create function app.is_car(p_category text, p_title text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select coalesce(p_category, '') not in ('chauffeur', 'stays') and coalesce(p_title, '') !~* '\m(trailers?|camper|tent|racks?|seats?|carriers?|dolly|dollies|ramps?|covers?|mats?|jacks?|lifts?|wash|vacuums?|cleaners?|chargers?|batter(y|ies)|boosters?|cables?|stereo|speakers?|tires?|tyres?|chains?|tools?|scanner|stands?|box|boxes|organi[sz]er|fridge|cooler|toys?|kids?|ride[- ]on|remote|rc|lego|games?|racetrack|hand truck|pallet|e-?bikes?|bikes?|bicycles?|costumes?|props?|generators?|mowers?|engines?|parts?|decals?|decor|cart|bed for|model kit)\M'
    and ((p_category = 'vehicles-trailers' and p_title ~* '\m(cars?|sedans?|suvs?|(mini|cargo|passenger|moving|sprinter)?[- ]?vans?|minivans?|trucks?|pick-?ups?|coupes?|convertibles?|hatchbacks?|crossovers?|limos?|limousines?)\M')
      or p_title ~* '\m(rent(al)? car|car rental|cargo van|minivan|pick-?up truck|box truck)\M'
      or p_title ~* '\m(toyota|honda|ford|chevrolet|chevy|gmc|nissan|hyundai|kia|mazda|subaru|volkswagen|vw|bmw|audi|mercedes([- ]benz)?|lexus|acura|infiniti|jeep|dodge|chrysler|tesla|volvo|porsche|cadillac|buick|lincoln|mini cooper|land rover|range rover|jaguar|maserati|ferrari|lamborghini|bentley)\M' and (p_title ~ '\m(19[89]|20[0-4])[0-9]\M' or p_category = 'vehicles-trailers')) $$;
-- the lister is told where a car goes; the draft and its photos stay
select pg_temp.patch_fn('app.listing_submit(uuid,uuid)'::regprocedure, $a$  m := app.listing_missing(p_listing);$a$, $b$  if app.is_car(l.category_id, l.title) then
    if l.status in ('published', 'review', 'photos_needed') then update app.listing set status = 'draft', review_reason = null where id = p_listing; end if;
    return jsonb_build_object('status', 'draft', 'missing', '[]'::jsonb, 'reason', 'car');
  end if;
  m := app.listing_missing(p_listing);$b$);
select pg_temp.patch_fn('app.listing_publish(uuid)'::regprocedure, $a$  if not exists (select 1 from app.listing_photo$a$, $b$  if app.is_car(l.category_id, l.title) then raise exception 'This is a car. Cars go through CarmaCars.ca: ask the owner to list it there.' using errcode = 'P0001'; end if;
  if not exists (select 1 from app.listing_photo$b$);

-- ===== our feed: published listings of members, no private data =====
create function app.supply_own(p_after uuid default null, p_limit integer default 500) returns table (id uuid, kind text, title text, business text, town text, place_id text, region text, country text, lat numeric, lng numeric, price_cents bigint, price_unit text, photos jsonb, slug text, updated_at timestamptz)
language sql stable security definer set search_path = app, pg_temp as $$
  select l.id, app.supply_kind(l.category_id, l.title), app.mask_contact(l.title), coalesce(nullif(btrim(s.name), ''), app.first_name(a.name)), pl.name, pl.id, pl.region, pl.country, round(pl.lat, 2), round(pl.lng, 2),
    app.to_base(case when l.rent_mode = 'hourly' then l.price_hour_cents else l.price_day_cents end, app.listing_currency(l)), case when l.rent_mode = 'hourly' then 'hour' when l.category_id = 'stays' then 'night' else 'day' end,
    coalesce((select jsonb_agg(f.storage_key order by f.sort, f.created_at) from (select * from app.listing_photo f0 where f0.listing_id = l.id and f0.status = 'ready' order by f0.sort, f0.created_at limit 12) f), '[]'::jsonb), l.slug, l.updated_at
  from app.listing l join app.account a on a.id = l.account_id join app.place pl on pl.id = l.place_id left join app.shop s on s.account_id = a.id
  where l.status = 'published' and l.slug is not null and l.sale_mode <> 'sell' and l.category_id in ('stays', 'chauffeur', 'boats-watercraft') and app.supply_kind(l.category_id, l.title) is not null
    and a.suspended_at is null and a.deleted_at is null and (p_after is null or l.id > p_after) order by l.id limit p_limit $$;
create function app.api_supply_feed(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with x as (select * from app.supply_own(app.uuid_of(p, 'cursor'), 501)), page as (select * from x order by id limit 500)
  select jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(page) - 'place_id' order by id) from page), '[]'::jsonb), 'next', case when (select count(*) from x) > 500 then (select max(id::text) from page) end) $$;

-- ===== the items that live on Boook.ca =====
create table app.feed_item (
  home text not null check (home = 'boook'), id text not null check (length(id) between 1 and 80),
  kind text not null check (kind in ('stay', 'boat', 'jet_ski', 'chauffeur')), title text not null check (length(title) <= 160), business text not null check (length(business) <= 160),
  town text, region text not null, country text not null default 'CA', lat numeric(8,5), lng numeric(8,5), place_id text references app.place(id),
  price_cents bigint, price_unit text, photos jsonb not null default '[]'::jsonb, url text not null check (url ~ '^https://'), claimed boolean not null default false,
  updated_at timestamptz not null, seen_at timestamptz not null default now(), hidden_at timestamptz, primary key (home, id));
create index feed_item_open on app.feed_item (kind, updated_at desc) where hidden_at is null;
create index feed_item_place on app.feed_item (place_id);
alter table app.feed_item enable row level security;
revoke all on app.feed_item from public, anon, authenticated, service_role;
create table app.feed_state (home text primary key, read_at timestamptz, tried_at timestamptz, error text);
alter table app.feed_state enable row level security;
revoke all on app.feed_state from public, anon, authenticated, service_role;
insert into app.feed_state (home) values ('boook');

-- only a complete read comes here: what it does not carry is hidden, never deleted
create function app.api_feed_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare n integer; h integer := 0; v_now timestamptz := clock_timestamp();
begin
  if p ->> 'home' is distinct from 'boook' then raise exception 'Unknown feed.' using errcode = 'P0001'; end if;
  if p ? 'error' then
    update app.feed_state set tried_at = now(), error = left(p ->> 'error', 300) where home = 'boook';
    return jsonb_build_object('kept', (select count(*) from app.feed_item where home = 'boook' and hidden_at is null));
  end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' then raise exception 'The feed has no items list.' using errcode = 'P0001'; end if;
  insert into app.feed_item (home, id, kind, title, business, town, region, country, lat, lng, place_id, price_cents, price_unit, photos, url, claimed, updated_at, seen_at, hidden_at)
  select distinct on (x.id) 'boook', x.id, x.kind, left(x.title, 160), left(x.business, 160), x.town, x.region, coalesce(x.country, 'CA'), x.lat, x.lng,
    coalesce((select pl.id from app.place pl where pl.active and pl.region = x.region and lower(pl.name) = lower(x.town) limit 1),
      (select pl.id from app.place pl where pl.active and x.lat is not null and pl.lat is not null and app.km_between(x.lat, x.lng, pl.lat, pl.lng) <= 40 order by app.km_between(x.lat, x.lng, pl.lat, pl.lng) limit 1)),
    x.price_cents, x.price_unit, coalesce(x.photos, '[]'::jsonb), x.url, coalesce(x.claimed, false), x.updated_at, v_now, null
  from jsonb_to_recordset(p -> 'items') as x(id text, kind text, title text, business text, town text, region text, country text, lat numeric, lng numeric, price_cents bigint, price_unit text, photos jsonb, url text, claimed boolean, updated_at timestamptz)
  where x.kind in ('stay', 'boat', 'jet_ski', 'chauffeur') and x.url like 'https://%'
  on conflict (home, id) do update set kind = excluded.kind, title = excluded.title, business = excluded.business, town = excluded.town, region = excluded.region, country = excluded.country, lat = excluded.lat, lng = excluded.lng, place_id = excluded.place_id,
    price_cents = excluded.price_cents, price_unit = excluded.price_unit, photos = excluded.photos, url = excluded.url, claimed = excluded.claimed, updated_at = excluded.updated_at, seen_at = excluded.seen_at, hidden_at = null;
  get diagnostics n = row_count;
  update app.feed_item set hidden_at = v_now where home = 'boook' and hidden_at is null and seen_at < v_now;
  get diagnostics h = row_count;
  update app.feed_state set read_at = now(), tried_at = now(), error = null where home = 'boook';
  return jsonb_build_object('shown', n, 'hidden', h);
end $$;

-- one list of both: ours first, then the ones on Boook.ca; by kind, town, price and words
create function app.api_supply_items(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with q as (select string_to_array(nullif(p ->> 'kind', ''), ',') as kind, nullif(p ->> 'town', '') as town, nullif(p ->> 'place_id', '') as place, case when p ->> 'max' ~ '^[0-9]{1,6}$' then (p ->> 'max')::bigint * 100 end as max_cents,
      regexp_split_to_array(lower(btrim(coalesce(p ->> 'q', ''))), '\s+') as words, least(greatest(coalesce((p ->> 'per')::integer, 24), 1), 60) as per, greatest(coalesce((p ->> 'page')::integer, 1), 1) as page),
  every as (select 0 as rank, s.id::text as id, s.kind, s.title, s.business, s.town, s.place_id, s.region, s.price_cents, s.price_unit, s.photos ->> 0 as photo, '/listing/' || s.slug as url, 'ajar' as home, s.updated_at from app.supply_own(null, 5000) s where coalesce(p ->> 'home', '') <> 'boook'
    union all select 1, f.id, f.kind, f.title, f.business, coalesce(f.town, pl.name), f.place_id, f.region, f.price_cents, f.price_unit, f.photos ->> 0, f.url, f.home, f.updated_at from app.feed_item f left join app.place pl on pl.id = f.place_id where f.hidden_at is null),
  near as (select e.* from every e, q where (q.place is null or e.place_id = q.place) and (q.words = '{""}' or not exists (select 1 from unnest(q.words) w where position(regexp_replace(w, 's$', '') in lower(e.title || ' ' || e.business || ' ' || coalesce(e.town, '') || ' ' || replace(e.kind, '_', ' '))) = 0))),
  hit as (select n.* from near n, q where (q.kind is null or n.kind = any (q.kind)) and (q.town is null or n.town = q.town) and (q.max_cents is null or n.price_cents <= q.max_cents))
  select jsonb_build_object('total', (select count(*) from hit), 'kinds', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) n from near group by kind) k),
    'towns', (select coalesce(jsonb_agg(town order by town), '[]'::jsonb) from (select distinct town from every where town is not null) t),
    'rows', (select coalesce(jsonb_agg(to_jsonb(r) - 'rank' order by r.rank, r.updated_at desc, r.id), '[]'::jsonb) from (select h.* from hit h order by h.rank, h.updated_at desc, h.id limit (select per from q) offset (select (page - 1) * per from q)) r)) $$;

insert into app.api_allow (name) values ('supply_feed'), ('feed_save'), ('supply_items');
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('supply_kind', 'is_car', 'supply_own', 'api_supply_feed', 'api_feed_save', 'api_supply_items') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text ~ '^app\.(api|d)_' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
update app.schema_marker set version = 143, applied_at = now();
