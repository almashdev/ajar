-- 0140 REQ-031 (platform REQ-105): the real things that real rental shops rent. 1. Shops of every province and territory, a
-- province at a time, filed in a town of their own province. 2. A shop's own website says what it rents and for how much:
-- only the item name, its category, the price the shop states and the address of the page are kept. No photo, no
-- description. 3. One read finds those items by name, category, place or shop. Nothing is sent to any shop.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp) values
  ('sourcing_areas', '"ON,QC,BC,AB,MB,SK,NS,NB,NL,PE,YT,NT,NU"', 'Rental businesses: provinces and territories the weekly import reads', 'sourcing'),
  ('sourcing_items_on', 'true', 'Rental businesses: read what each shop rents from its own website', 'sourcing'),
  ('sourcing_items_days', '30', 'Rental businesses: days before a shop website is read again', 'sourcing')
on conflict (key) do nothing;

-- ===== kinds: every category of rentals =====
insert into app.source_tag (tag, category_id, label, gta_skip, words, narrow)
select t.tag, t.cat, t.label, false, t.words, t.narrow from (values
  ('music', 'music-gear', 'Musical instruments', 'guitar, electric guitar, bass guitar, keyboard, piano, drum kit, drums, violin, cello, trumpet, saxophone, flute, clarinet, amplifier, guitar amp, music stand', false),
  ('camera', 'cameras-electronics', 'Camera gear', 'camera, video camera, lens, tripod, gimbal, camera drone, studio light, light stand, monitor', false),
  ('bouncy', 'party-events', 'Bouncy castles and inflatables', 'bouncy castle, bounce house, inflatable, inflatable slide, water slide, obstacle course, dunk tank, foam machine, foam cannon', true),
  ('linen', 'party-events', 'Linens and tableware', 'linen, linens, tablecloth, napkin, chair cover, table runner, plates, glassware, cutlery, dinnerware, chafing dish', true),
  ('toilet', 'equipment-hire', 'Portable toilets', 'portable toilet, porta potty, washroom trailer, hand wash station, luxury washroom', true),
  ('container', 'equipment-hire', 'Storage containers', 'storage container, shipping container, sea can, moving container, office container', true),
  ('scaffold', 'equipment-hire', 'Scaffolding', 'scaffolding, scaffold, scaffold tower, baker scaffold, shoring', true),
  ('power', 'equipment-hire', 'Generators and power', 'generator, diesel generator, inverter generator, light tower, power distribution, battery', true),
  ('climate', 'equipment-hire', 'Heating and cooling', 'heater, patio heater, construction heater, air conditioner, portable air conditioner, dehumidifier, fan, air mover, cooler, walk in cooler', true),
  ('medical', 'fitness-wellness', 'Medical and mobility aids', 'wheelchair, transport chair, walker, rollator, knee scooter, knee walker, mobility scooter, hospital bed, crutches, commode, lift chair, patient lift, bath chair, breast pump, power wheelchair', true),
  ('fitness', 'fitness-wellness', 'Fitness equipment', 'treadmill, exercise bike, elliptical, rowing machine, weights, spin bike', true),
  ('appliance', 'kitchen-appliances', 'Appliances', 'fridge, refrigerator, freezer, washer, dryer, stove, dishwasher, microwave, water heater', true),
  ('kitchen', 'kitchen-appliances', 'Catering and kitchen gear', 'chafing dish, coffee urn, coffee maker, barbecue, bbq, griddle, deep fryer, hot plate, warming cabinet, beverage dispenser, popcorn machine, cotton candy machine, snow cone machine', true),
  ('moving', 'equipment-hire', 'Moving gear', 'dolly, dollies, appliance dolly, moving blankets, hand truck, piano dolly, moving boxes, pallet jack', true),
  ('kids', 'baby-kids', 'Baby and kids gear', 'stroller, crib, travel crib, car seat, high chair, playpen, baby carrier, wagon', true),
  ('game', 'games-toys', 'Games', 'arcade game, foosball table, pool table, ping pong table, air hockey table, giant jenga, giant connect four, casino table, cornhole, mini golf, lawn games', true),
  ('sport', 'sports', 'Sports gear', 'skates, ice skates, golf clubs, hockey gear, tennis racket, snowshoes, helmet', false),
  ('computer', 'cameras-electronics', 'Computers and tablets', 'laptop, ipad, tablet, computer, printer, walkie talkie, two way radio, monitor', true),
  ('garden', 'home-garden', 'Garden and yard', 'lawn mower, aerator, dethatcher, tiller, rototiller, hedge trimmer, leaf blower, sod cutter, stump grinder, wood chipper, log splitter, lawn roller, hot tub', true),
  ('clean', 'home-garden', 'Cleaning machines', 'carpet cleaner, pressure washer, floor scrubber, floor polisher, steam cleaner, wet dry vacuum, vacuum', true))
  t(tag, cat, label, words, narrow) where exists (select 1 from app.category c where c.id = t.cat) on conflict (tag) do nothing;

-- ===== places outside Ontario =====
-- a town that only holds rental shops: it has a page and a filter, but no list of towns for members knows it (active is
-- false), so nobody can list or sign up there by accident. The page gate decides whether search engines see it.
alter table app.place add column shop_town boolean not null default false;
comment on column app.place.shop_town is 'A town outside the member list that has rental shops from open data: shop pages only, active stays false';
create function app.place_key(p text) returns text language sql immutable parallel safe set search_path = app, pg_temp as $$
  select btrim(regexp_replace(regexp_replace(translate(lower(p), 'àâäáãåçéèêëíìîïñóòôöõúùûüÿ', 'aaaaaaceeeeiiiinooooouuuuy'), '[^a-z0-9]+', ' ', 'g'), '\m(st|ste)\M', 'saint', 'g')) $$;
create function app.source_home(p_lat numeric, p_lng numeric, p_city text, p_region text) returns text
language sql stable security definer set search_path = app, pg_temp as $$
  with k as (select case when p_region = 'ON' and app.place_key(p_city) in ('scarborough', 'etobicoke', 'north york', 'east york', 'york') then 'toronto' else app.place_key(p_city) end as key)
  select coalesce(
    (select x.id from app.place x, k where (x.active or x.shop_town) and x.region = p_region and app.place_key(x.name) = k.key and (x.lat is null or p_lat is null or app.geo_km(x.lat, x.lng, p_lat, p_lng) <= 60)
      order by x.lat is null, app.geo_km(x.lat, x.lng, p_lat, p_lng) limit 1),
    (select x.id from app.place x where (x.active or x.shop_town) and x.region = p_region and x.lat is not null and p_lat is not null order by app.geo_km(x.lat, x.lng, p_lat, p_lng) limit 1)) $$;
-- The towns an import found shops in. A town gets a place of its own when it has three listed shops, or when the nearest
-- place of its province is over 60 km away. In Ontario every municipality is a place already, so only the second counts.
create function app.source_towns(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare t record; g record; v_id text; v_base text; v_region text := p ->> 'region'; n integer := 0;
begin
  if v_region is null or v_region !~ '^[A-Z]{2}$' then raise exception 'Name the province.' using errcode = 'P0001'; end if;
  for t in select btrim(x.name) as name, x.lat, x.lng, x.shops from jsonb_to_recordset(coalesce(p -> 'towns', '[]'::jsonb)) x(name text, lat numeric, lng numeric, shops integer) where length(btrim(x.name)) between 2 and 60 order by x.shops desc, x.name loop
    if exists (select 1 from app.place x where (x.active or x.shop_town) and x.region = v_region and app.place_key(x.name) = app.place_key(t.name) and (x.lat is null or app.geo_km(x.lat, x.lng, t.lat, t.lng) <= 60)) then continue; end if;
    if v_region = 'ON' and app.place_key(t.name) in ('scarborough', 'etobicoke', 'north york', 'east york', 'york') then continue; end if;
    if (t.shops < 3 or v_region = 'ON') and exists (select 1 from app.place x where (x.active or x.shop_town) and x.region = v_region and x.lat is not null and app.geo_km(x.lat, x.lng, t.lat, t.lng) <= 60) then continue; end if;
    -- the gazetteer's spelling and position when it knows the town
    select x.name, x.lat, x.lng, x.population into g from app.geo_place x where x.country = 'CA' and x.feature = 'city' and x.lat between t.lat - 0.5 and t.lat + 0.5 and x.lng between t.lng - 0.8 and t.lng + 0.8
      and app.place_key(x.name) = app.place_key(t.name) order by x.population desc nulls last limit 1;
    v_base := left(btrim(regexp_replace(app.place_key(t.name), '[^a-z0-9]+', '-', 'g'), '-'), 50);
    if v_base !~ '^[a-z]' then v_base := 'town-' || v_base; end if;
    v_id := v_base || '-' || lower(v_region);
    if exists (select 1 from app.place where id = v_id) then continue; end if;
    insert into app.place (id, name, region, lat, lng, gta, active, shop_town, official_name, tier, area, csd_type, population, coord_source)
    values (v_id, coalesce(g.name, t.name), v_region, round(coalesce(g.lat, t.lat), 5), round(coalesce(g.lng, t.lng), 5), false, false, true, coalesce(g.name, t.name), 'single', v_region, 'Town', g.population, case when g.lat is not null then 'geonames' end);
    n := n + 1;
  end loop;
  return jsonb_build_object('new', n, 'towns', (select count(*) from app.place where shop_town and region = v_region));
end $$;

-- ===== the import, a province at a time =====
create table app.source_area (
  region      text primary key check (region ~ '^[A-Z]{2}$'),
  release     text check (length(release) <= 40),
  last_run_at timestamptz,
  live        integer not null default 0
);
alter table app.source_area enable row level security;
revoke all on app.source_area from public, anon, authenticated;
grant select, insert, update, delete on app.source_area to service_role;

-- the same shop twice: found by an index now, because the list grows from hundreds to many thousands
alter table app.source_business
  add column name_key text generated always as (app.source_name_key(name)) stored,
  add column phone_key text generated always as (app.source_phone_key(phone)) stored,
  add column site_key text generated always as (app.source_site_key(website)) stored,
  add column site_state text check (site_state in ('ok', 'robots', 'down', 'parked', 'moved')),
  add column site_read_at timestamptz,
  add column site_email_url text check (length(site_email_url) <= 300),
  add column no_solicit boolean not null default false,
  add column proven_at timestamptz,
  add column stock_n integer not null default 0;
comment on column app.source_business.no_solicit is 'Its website asks not to be written to: never send it anything';
comment on column app.source_business.proven_at is 'Its own website shows at least three things it rents, so a doubtful entry may be listed';
create index source_business_name_key on app.source_business (name_key);
create index source_business_phone_key on app.source_business (phone_key) where phone_key is not null;
create index source_business_site_key on app.source_business (site_key) where site_key is not null;
create index source_business_pos on app.source_business (lat, lng) where listed and opted_out_at is null;
create or replace function app.source_twin(p_id uuid, p_place text, p_lat numeric, p_lng numeric, p_name text, p_phone text, p_website text) returns uuid
language sql stable security definer set search_path = app, pg_temp as $$
  select b.id from app.source_business b left join app.source_business me on me.id = p_id
   where (b.name_key = app.source_name_key(p_name) or b.phone_key = app.source_phone_key(p_phone) or b.site_key = app.source_site_key(p_website))
     and (b.place_id = p_place or app.geo_km(b.lat, b.lng, p_lat, p_lng) <= 1) and b.id is distinct from p_id and (b.listed or b.opted_out_at is not null)
     and (me.id is null or b.opted_out_at is not null or b.claimed_at is not null or (b.imported_at, b.id) < (me.imported_at, me.id))
   order by b.opted_out_at is null, b.claimed_at is null, b.imported_at, b.id limit 1 $$;

-- ===== the inventory =====
-- a row with no ref is a kind of thing ("Tools rental"), as before; a row with a ref is one real item of the shop's website
alter table app.source_item drop constraint source_item_business_id_tag_key;
alter table app.source_item
  add column ref text check (ref ~ '^[a-z0-9]{8,40}$'),
  add column price_day_cents integer check (price_day_cents between 100 and 10000000),
  add column price_weekend_cents integer check (price_weekend_cents between 100 and 10000000),
  add column price_week_cents integer check (price_week_cents between 100 and 50000000),
  add column price_flat_cents integer check (price_flat_cents between 10 and 10000000),
  add column url text check (url ~ '^https?://[^\s<>"]+$' and length(url) <= 300),
  add column read_at timestamptz,
  add column gone_at timestamptz,
  add column seq integer not null default 0,
  add column main boolean not null default true,
  add column listing_id uuid references app.listing (id) on delete set null,
  add column words tsvector generated always as (to_tsvector('english'::regconfig, title)) stored;
comment on column app.source_item.price_flat_cents is 'A rental price with no unit on the page (party shops price per event)';
comment on column app.source_item.main is 'False on the further branches of one chain, so a list for everywhere shows the item once';
create unique index source_item_kind on app.source_item (business_id, tag) where ref is null;
create unique index source_item_ref on app.source_item (business_id, ref) where ref is not null;
create index source_item_business on app.source_item (business_id);
create index source_item_listing on app.source_item (listing_id);
create index source_item_order on app.source_item (category_id, seq, id) where ref is not null and gone_at is null and main;
create index source_item_order_all on app.source_item (seq, id) where ref is not null and gone_at is null and main;
create index source_item_words on app.source_item using gin (words) where ref is not null and gone_at is null;

select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'on conflict (business_id, tag) do nothing', 'on conflict (business_id, tag) where ref is null do nothing');
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'declare pl app.place;', $n$declare v_region text := nullif(p ->> 'region', ''); v_town text; pl app.place;$n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$v_home := coalesce(app.source_home(coalesce((e ->> 'lat')::numeric, (e #>> '{center,lat}')::numeric), coalesce((e ->> 'lon')::numeric, (e #>> '{center,lon}')::numeric), t ->> 'addr:city'), pl.id);$o$, $n$v_home := case when v_region is not null then app.source_home((e ->> 'lat')::numeric, (e ->> 'lon')::numeric, t ->> 'addr:city', v_region)
      else coalesce(app.source_home(coalesce((e ->> 'lat')::numeric, (e #>> '{center,lat}')::numeric), coalesce((e ->> 'lon')::numeric, (e #>> '{center,lon}')::numeric), t ->> 'addr:city'), pl.id) end;
    if v_home is null then continue; end if;$n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, 'if pl.gta and coalesce(', 'if v_region is null and pl.gta and coalesce(');
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$v_ok := coalesce((e ->> 'listed')::boolean, true);$o$, $n$v_ok := coalesce((e ->> 'listed')::boolean, true) or b.proven_at is not null;$n$);
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$if v_src = 'overture' and n_bus > 0 then$o$, $n$if v_src = 'overture' and v_region is null and n_bus > 0 then$n$);
-- a shop filed under a bigger town says its own ("Banff" under Calgary)
select pg_temp.patch_fn('app.source_import(jsonb)'::regprocedure, $o$    n_bus := n_bus + 1;
$o$, $n$    n_bus := n_bus + 1;
    v_town := nullif(left(btrim(t ->> 'addr:city'), 60), '');
    if v_region is not null and v_town is not null and (b.area is null or v_region <> 'ON') and b.area is distinct from v_town
       and app.place_key(v_town) <> app.place_key((select x.name from app.place x where x.id = b.place_id)) then update app.source_business set area = v_town where id = b.id; end if;
$n$);
-- what the import job asks for: the switch, the areas, and what each area holds now
create function app.source_areas(p jsonb default '{}'::jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('on', coalesce(app.setting_bool('sourcing_on'), false), 'areas', (select value #>> '{}' from app.setting where key = 'sourcing_areas'),
    'done', coalesce((select jsonb_object_agg(r.region, jsonb_build_object('release', a.release, 'live', r.live)) from (
      select pl.region, count(*) filter (where b.listed and b.claimed_at is null and b.source = 'overture')::integer as live from app.source_business b join app.place pl on pl.id = b.place_id group by pl.region) r left join app.source_area a on a.region = r.region), '{}'::jsonb)) $$;
-- the end of an area: a release is the whole list, so an unclaimed shop it no longer has (closed, or no longer a rental) is hidden
create function app.source_area_done(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_region text := p ->> 'region'; n_gone integer; n_live integer;
begin
  if v_region is null or jsonb_array_length(coalesce(p -> 'refs', '[]'::jsonb)) = 0 then raise exception 'Name the area and what was found.' using errcode = 'P0001'; end if;
  update app.source_business x set listed = false, updated_at = now() from app.place pl
   where pl.id = x.place_id and pl.region = v_region and x.source = 'overture' and x.listed and x.claimed_at is null
     and not exists (select 1 from jsonb_array_elements_text(p -> 'refs') r(ref) where r.ref = x.source_ref);
  get diagnostics n_gone = row_count;
  select count(*) into n_live from app.source_business b join app.place pl on pl.id = b.place_id where b.listed and pl.region = v_region;
  insert into app.source_area (region, release, last_run_at, live) values (v_region, p ->> 'release', now(), n_live)
    on conflict (region) do update set release = excluded.release, last_run_at = now(), live = excluded.live;
  perform app.live_bump(array['sourcing']);
  return jsonb_build_object('gone', n_gone, 'live', n_live);
end $$;

-- ===== reading the shops' own websites =====
-- the next websites to read, one entry a site with every branch that names it: the listed shops first, never read before read again
create function app.source_sites_due(p jsonb default '{}'::jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select case when not (coalesce(app.setting_bool('sourcing_on'), false) and coalesce(app.setting_bool('sourcing_items_on'), false)) then jsonb_build_object('on', false, 'sites', '[]'::jsonb, 'left', 0) else (
    with s as (
      select b.site_key, min(b.website) filter (where b.website ~* '^https?://') as website, min(b.name) as name, bool_or(b.listed) as listed, min(b.site_read_at) as read_at, bool_or(b.site_read_at is null) as fresh,
             jsonb_agg(b.id order by b.listed desc, b.imported_at, b.id) as ids, (select jsonb_agg(distinct i.tag) from app.source_item i where i.business_id = any (array_agg(b.id)) and i.ref is null) as kinds
        from app.source_business b join app.place pl on pl.id = b.place_id
       where b.site_key is not null and b.claimed_at is null and b.opted_out_at is null and (p ->> 'region' is null or pl.region = any (string_to_array(p ->> 'region', ',')))
       group by b.site_key
      having bool_and(b.site_read_at is null or b.site_read_at < now() - make_interval(days => case when b.site_state = 'down' then 7 else coalesce((p ->> 'days')::integer, app.setting_int('sourcing_items_days'), 30) end)))
    select jsonb_build_object('on', true, 'left', (select count(*) from s where website is not null), 'sites', coalesce((select jsonb_agg(jsonb_build_object('site', x.site_key, 'website', x.website, 'name', x.name, 'kinds', coalesce(x.kinds, '[]'::jsonb), 'ids', x.ids) order by x.listed desc, x.fresh desc, x.read_at nulls first, x.site_key)
      from (select * from s where website is not null order by listed desc, fresh desc, read_at nulls first, site_key limit least(coalesce((p ->> 'limit')::integer, 200), 1000)) x), '[]'::jsonb))) end $$;

-- What one website said, for every branch that names it. A claimed or removed business is never changed. An item the site
-- no longer shows is marked gone, not deleted. A site that did not answer changes nothing but its state.
create function app.source_site_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.source_business; v_state text := p ->> 'state'; v_email text := lower(nullif(btrim(p ->> 'email'), '')); n_items integer := 0; n integer; n_shop integer := 0; n_proven integer := 0; v_first boolean := true; v_many boolean; v_max integer; v_ok boolean; v_ids uuid[];
begin
  if v_state is null or v_state not in ('ok', 'robots', 'down', 'parked', 'moved') then raise exception 'That site state is not known.' using errcode = 'P0001'; end if;
  if v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]{2,}$' then v_email := null; end if;
  v_ids := array(select x::uuid from jsonb_array_elements_text(p -> 'ids') x);
  v_many := cardinality(v_ids) > 3;
  -- a chain names one website for a hundred branches: each shows a shorter list, so one company never fills the site
  v_max := case when v_many then 60 else 400 end;
  create temp table if not exists source_read (ref text primary key, title text, tag text, category_id text, day integer, weekend integer, week integer, flat integer, url text, seq integer) on commit drop;
  truncate source_read;
  insert into source_read
  select distinct on (x.ref) x.ref, btrim(x.title), x.tag, t.category_id, x.day, x.weekend, x.week, x.flat, case when x.url ~ '^https?://[^\s<>"]+$' and length(x.url) <= 300 then x.url end, x.n
    from (select e.value ->> 'ref' as ref, e.value ->> 'title' as title, e.value ->> 'tag' as tag, (e.value ->> 'day')::integer as day, (e.value ->> 'weekend')::integer as weekend, (e.value ->> 'week')::integer as week, (e.value ->> 'flat')::integer as flat, e.value ->> 'url' as url, e.ordinality::integer as n
            from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) with ordinality e) x
    join app.source_tag t on t.tag = x.tag and not t.gta_skip and t.category_id <> 'boats-watercraft'
   where v_state = 'ok' and length(btrim(x.title)) between 3 and 90 and x.ref ~ '^[a-z0-9]{8,40}$' and not app.seo_is_weapon(x.title, null) and not app.has_contact(x.title) order by x.ref, x.n;
  for b in select * from app.source_business where id = any (v_ids) and claimed_at is null and opted_out_at is null order by listed desc, imported_at, id for update loop
    n_shop := n_shop + 1;
    v_ok := b.listed;
    -- its own website shows what it rents: a doubtful entry may be listed, when it is not a second entry of a listed shop
    if v_state = 'ok' and not b.listed and coalesce((p ->> 'rents')::boolean, false) and (select count(*) from source_read) >= 3
       and app.source_twin(b.id, b.place_id, b.lat, b.lng, b.name, b.phone, b.website) is null
       and not exists (select 1 from app.source_business o where o.id <> b.id and o.listed and o.place_id = b.place_id and (o.name_key = b.name_key or o.phone_key = b.phone_key or o.site_key = b.site_key)) then v_ok := true; n_proven := n_proven + 1; end if;
    if v_state = 'ok' and exists (select 1 from source_read) then
      insert into app.source_item as i (business_id, tag, title, category_id, ref, price_day_cents, price_weekend_cents, price_week_cents, price_flat_cents, url, read_at, seq, main)
      select b.id, r.tag, r.title, r.category_id, r.ref, r.day, r.weekend, r.week, r.flat, r.url, now(), row_number() over (order by r.seq), v_first from source_read r order by r.seq limit v_max
      on conflict (business_id, ref) where ref is not null do update set title = excluded.title, tag = excluded.tag, category_id = excluded.category_id, price_day_cents = excluded.price_day_cents, price_weekend_cents = excluded.price_weekend_cents,
        price_week_cents = excluded.price_week_cents, price_flat_cents = excluded.price_flat_cents, url = excluded.url, read_at = now(), seq = excluded.seq, main = excluded.main, gone_at = null;
      get diagnostics n = row_count; n_items := n_items + n;
      update app.source_item set gone_at = now() where business_id = b.id and ref is not null and gone_at is null and read_at < now();
    end if;
    select count(*) into n from app.source_item where business_id = b.id and ref is not null and gone_at is null;
    update app.source_business set site_state = v_state, site_read_at = now(), listed = v_ok, proven_at = case when v_ok and not b.listed then now() else proven_at end, stock_n = n, changed_at = case when n <> b.stock_n then now() else changed_at end,
      no_solicit = case when v_state = 'ok' then coalesce((p ->> 'no_solicit')::boolean, false) or no_solicit else no_solicit end, email = coalesce(v_email, email), site_email_url = case when v_email is not null then left(p ->> 'email_url', 300) else site_email_url end
     where id = b.id returning * into b;
    -- the address waits for a decision, as before: held, nothing leaves
    if b.listed and b.email is not null then
      insert into app.source_claim_mail as m (business_id, to_email) values (b.id, b.email) on conflict (business_id) do update set to_email = excluded.to_email where m.status = 'held';
    end if;
    if b.listed then v_first := false; end if;
  end loop;
  if n_items > 0 then perform app.live_bump(array['sourcing']); end if;
  return jsonb_build_object('shops', n_shop, 'items', n_items, 'proven', n_proven);
end $$;
-- a business whose website asks for no mail is never written to, whatever the settings say
select pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, 'and b.claimed_at is null and b.listed and b.opted_out_at is null', 'and b.claimed_at is null and b.listed and b.opted_out_at is null and not b.no_solicit');

-- ===== what a visitor sees =====
create or replace view app.shop_open_item with (security_invoker = true) as
  select i.id as item_id, i.business_id, i.tag, i.title, i.category_id, b.place_id, i.created_at, i.ref
    from app.source_item i join app.source_business b on b.id = i.business_id join app.account a on a.id = b.account_id
    join app.source_tag t on t.tag = i.tag join app.place pl on pl.id = b.place_id join app.category c on c.id = i.category_id and c.active
   where b.listed and b.opted_out_at is null and a.suspended_at is null and a.deleted_at is null and i.gone_at is null
     and not (pl.gta and t.gta_skip) and not app.region_routed(i.category_id, b.place_id);
-- the list of shops that every page holds in memory carries the kinds and a count, never the items
select pg_temp.patch_fn('app.api_shops(jsonb)'::regprocedure, 'from app.shop_open_item group by business_id', 'from app.shop_open_item where ref is null group by business_id');
select pg_temp.patch_fn('app.api_shops(jsonb)'::regprocedure, 'from app.place where active and lat is not null)', $n$from app.place where (active or shop_town) and lat is not null),
    'towns', (select coalesce(jsonb_object_agg(id, jsonb_build_array(name, region)), '{}'::jsonb) from app.place x where shop_town and exists (select 1 from app.source_business b where b.place_id = x.id and b.listed and b.opted_out_at is null))$n$);
select pg_temp.patch_fn('app.api_shops(jsonb)'::regprocedure, $o$'joined', b.claimed_at is not null,$o$, $n$'joined', b.claimed_at is not null, 'stock', b.stock_n,$n$);
select pg_temp.patch_fn('app.source_items(jsonb)'::regprocedure, $o$where exists (select 1 from app.shop_open_item o where o.item_id = i.id) and$o$, $n$where (i.ref is null or p ->> 'item_id' is not null) and exists (select 1 from app.shop_open_item o where o.item_id = i.id) and$n$);
select pg_temp.patch_fn('app.source_items(jsonb)'::regprocedure, $o$'title', i.title,$o$, $n$'title', i.title, 'real', i.ref is not null, 'day', i.price_day_cents, 'weekend', i.price_weekend_cents, 'week', i.price_week_cents, 'flat', i.price_flat_cents, 'read_at', i.read_at,$n$);
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, 'where i.category_id = c.category_id and b.listed', 'where i.category_id = c.category_id and i.ref is null and b.listed');
select pg_temp.patch_fn('app.d_sourcing(jsonb)'::regprocedure, 'from app.source_item i where i.business_id = b.id)', 'from app.source_item i where i.business_id = b.id and i.ref is null)');
select pg_temp.patch_fn('app.d_sourcing(jsonb)'::regprocedure, $o$on b.id = i.business_id where b.listed), 'held'$o$, $n$on b.id = i.business_id where b.listed and i.ref is null),
      'stock', (select count(*) from app.source_item i join app.source_business b on b.id = i.business_id where b.listed and i.ref is not null and i.gone_at is null), 'read', (select count(*) from app.source_business where site_read_at is not null), 'held'$n$);

-- The real items of the shops: by shop, near a point, or everywhere, by category and by name. No email and no street
-- address leave. An item whose listing the shop has published here is shown as that listing instead.
create function app.api_stock(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp set jit = off as $$
declare v_shop app.source_business; v_q tsquery; v_cat text := nullif(p ->> 'category', ''); v_place text := nullif(p ->> 'place', ''); v_lat numeric := (p ->> 'lat')::numeric; v_lng numeric := (p ->> 'lng')::numeric;
  v_km numeric := least(coalesce((p ->> 'km')::numeric, 40), 200); v_lim integer := least(greatest(coalesce((p ->> 'limit')::integer, 24), 1), 100); v_off integer := least(greatest(coalesce((p ->> 'offset')::integer, 0), 0), 2000); v jsonb;
begin
  if nullif(btrim(coalesce(p ->> 'q', '')), '') is not null then
    v_q := websearch_to_tsquery('english', left(p ->> 'q', 80));
    if numnode(v_q) = 0 then return jsonb_build_object('total', 0, 'more', false, 'rows', '[]'::jsonb); end if;
  end if;
  if p ->> 'shop' is not null then
    select b.* into v_shop from app.source_business b join app.account a on a.id = b.account_id where b.slug = p ->> 'shop' and b.listed and b.opted_out_at is null and a.suspended_at is null and a.deleted_at is null;
    if v_shop.id is null then return jsonb_build_object('total', 0, 'more', false, 'rows', '[]'::jsonb); end if;
    with s as (select i.* from app.source_item i where i.business_id = v_shop.id and i.ref is not null and i.gone_at is null and (v_q is null or i.words @@ v_q)
                 and not exists (select 1 from app.listing l where l.id = i.listing_id and l.status = 'published')),
         g as (select category_id, count(*) as n from s group by 1),
         o as (select s.*, g.n from s join g using (category_id) where v_cat is null or s.category_id = v_cat order by g.n desc, s.category_id, s.seq, s.id limit v_lim offset v_off)
    select jsonb_build_object('total', (select coalesce(sum(n), 0) from g where v_cat is null or category_id = v_cat), 'more', false, 'read_at', v_shop.site_read_at,
      'cats', (select coalesce(jsonb_agg(jsonb_build_object('id', category_id, 'n', n) order by n desc, category_id), '[]'::jsonb) from g),
      'rows', (select coalesce(jsonb_agg(app.stock_row(o.id, o.title, o.category_id, o.price_day_cents, o.price_weekend_cents, o.price_week_cents, o.price_flat_cents, o.url, o.read_at, v_shop.slug, v_shop.name, v_shop.place_id, v_shop.claimed_at is not null, null) order by o.n desc, o.category_id, o.seq, o.id), '[]'::jsonb) from o)) into v;
    return v;
  end if;
  if v_place is not null or (v_lat is not null and v_lng is not null) then
    -- a town or a point: the shops first (some hundreds at most), then what they rent; a chain shows its nearest branch
    with b as materialized (
        select b.id, b.slug, b.name, b.place_id, b.claimed_at, coalesce(b.site_key, b.id::text) as chain, case when v_lat is not null and v_lng is not null and b.lat is not null then app.geo_km(b.lat, b.lng, v_lat, v_lng) end as km
          from app.source_business b join app.account a on a.id = b.account_id
         where b.listed and b.opted_out_at is null and b.stock_n > 0 and a.suspended_at is null and a.deleted_at is null
           and case when v_lat is null or v_lng is null then b.place_id = v_place
                    else b.lat between v_lat - v_km / 110 and v_lat + v_km / 110 and b.lng between v_lng - v_km / (111 * greatest(cos(radians(v_lat)), 0.1)) and v_lng + v_km / (111 * greatest(cos(radians(v_lat)), 0.1)) and app.geo_km(b.lat, b.lng, v_lat, v_lng) <= v_km end),
      s as (select distinct on (b.chain, i.ref) i.id, i.title, i.category_id, i.price_day_cents, i.price_weekend_cents, i.price_week_cents, i.price_flat_cents, i.url, i.read_at, i.seq, b.slug, b.name, b.place_id, b.claimed_at, b.km,
                   case when v_q is null then 0 else ts_rank(i.words, v_q, 1) end as fit
              from b join app.source_item i on i.business_id = b.id
             where i.ref is not null and i.gone_at is null and (v_cat is null or i.category_id = v_cat) and (v_q is null or i.words @@ v_q)
               and not exists (select 1 from app.listing l where l.id = i.listing_id and l.status = 'published')
             order by b.chain, i.ref, b.km nulls last, i.id),
      -- one item of each shop in turn, the nearest shop first
      o as (select s.*, row_number() over (partition by s.slug order by s.fit desc, s.seq, s.id) as turn from s order by s.fit desc, turn, s.km nulls last, s.id limit v_lim offset v_off)
    select jsonb_build_object('total', (select count(*) from s), 'more', false,
      'rows', (select coalesce(jsonb_agg(app.stock_row(o.id, o.title, o.category_id, o.price_day_cents, o.price_weekend_cents, o.price_week_cents, o.price_flat_cents, o.url, o.read_at, o.slug, o.name, o.place_id, o.claimed_at is not null, o.km) order by o.fit desc, o.turn, o.km nulls last, o.id), '[]'::jsonb) from o)) into v;
    return v;
  end if;
  -- everywhere: the order is an index, so a page of a hundred thousand items is as fast as a page of a hundred
  with o as (
      select i.id, i.title, i.category_id, i.price_day_cents, i.price_weekend_cents, i.price_week_cents, i.price_flat_cents, i.url, i.read_at, i.seq, b.slug, b.name, b.place_id, b.claimed_at
        from app.source_item i join app.source_business b on b.id = i.business_id join app.account a on a.id = b.account_id
       where i.ref is not null and i.gone_at is null and i.main and (v_cat is null or i.category_id = v_cat) and (v_q is null or i.words @@ v_q)
         and b.listed and b.opted_out_at is null and a.suspended_at is null and a.deleted_at is null and not exists (select 1 from app.listing l where l.id = i.listing_id and l.status = 'published')
       order by i.seq, i.id limit v_lim offset v_off),
    n as (select count(*) as n from (select 1 from app.source_item i join app.source_business b on b.id = i.business_id
       where i.ref is not null and i.gone_at is null and i.main and (v_cat is null or i.category_id = v_cat) and (v_q is null or i.words @@ v_q) and b.listed and b.opted_out_at is null limit 2001) x)
  select jsonb_build_object('total', least((select n from n), 2000), 'more', (select n from n) > 2000,
    'rows', (select coalesce(jsonb_agg(app.stock_row(o.id, o.title, o.category_id, o.price_day_cents, o.price_weekend_cents, o.price_week_cents, o.price_flat_cents, o.url, o.read_at, o.slug, o.name, o.place_id, o.claimed_at is not null, null) order by o.seq, o.id), '[]'::jsonb) from o)) into v;
  return v;
end $$;
create function app.stock_row(p_id uuid, p_title text, p_cat text, p_day integer, p_weekend integer, p_week integer, p_flat integer, p_url text, p_read timestamptz, p_slug text, p_shop text, p_place text, p_joined boolean, p_km numeric) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', p_id, 'title', p_title, 'category_id', p_cat, 'day', p_day, 'weekend', p_weekend, 'week', p_week, 'flat', p_flat, 'url', p_url, 'read_at', p_read, 'slug', p_slug, 'shop', p_shop,
    'place_id', p_place, 'place', (select name from app.place where id = p_place), 'joined', p_joined, 'km', round(p_km, 1)) $$;
insert into app.api_allow (name) values ('stock');

-- ===== the owner starts with an inventory =====
-- a claim turns the items into draft listings of the account, as many as its plan holds: name, category and the prices its
-- own website states. The owner adds photos, checks the words and publishes; nothing goes live by itself.
create function app.source_drafts(p_business uuid) returns integer language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.source_business; i record; k app.lister_package; v_room integer; v_id uuid; v_place text; n integer := 0;
begin
  select * into b from app.source_business where id = p_business and claimed_at is not null;
  if b.id is null then return 0; end if;
  k := app.lister_plan(b.account_id);
  v_room := least(500, coalesce(k.listing_limit - (select count(*) from app.listing where account_id = b.account_id and status <> 'archived'), 500));
  select id into v_place from app.place where id = b.place_id and active;
  for i in select * from app.source_item where business_id = b.id and ref is not null and gone_at is null and listing_id is null order by seq, id limit greatest(v_room, 0) loop
    insert into app.listing (account_id, place_id, title, category_id, price_day_cents, price_week_cents)
    values (b.account_id, v_place, left(i.title, 90), i.category_id, i.price_day_cents, case when i.price_week_cents >= coalesce(i.price_day_cents, 0) then i.price_week_cents end) returning id into v_id;
    update app.source_item set listing_id = v_id where id = i.id;
    n := n + 1;
  end loop;
  return n;
end $$;
select pg_temp.patch_fn('app.source_claim(jsonb)'::regprocedure, 'declare b app.source_business; v_member uuid;', 'declare b app.source_business; v_member uuid; v_drafts integer;');
select pg_temp.patch_fn('app.source_claim(jsonb)'::regprocedure, $o$  insert into app.account_update (account_id, code, title, body, url) values (b.account_id, 'business_claimed', 'Your free business account is ready',
    'Requests for your items show on your leads page. We email you each time one comes in.', '/account/leads');$o$, $n$  v_drafts := app.source_drafts(b.id);
  insert into app.account_update (account_id, code, title, body, url) values (b.account_id, 'business_claimed', 'Your free business account is ready',
    'Requests for your items show on your leads page. We email you each time one comes in.' || case when v_drafts > 0 then ' ' || v_drafts || case when v_drafts = 1 then ' item' else ' items' end || ' from your website wait as drafts in My listings: add photos and publish.' else '' end, '/account/leads');$n$);
select pg_temp.patch_fn('app.source_claim(jsonb)'::regprocedure, $o$'business', b.name);$o$, $n$'business', b.name, 'drafts', v_drafts);$n$);
select pg_temp.patch_fn('app.source_claim_peek(jsonb)'::regprocedure, 'where i.business_id = b.id)) end', $n$where i.business_id = b.id and i.ref is null), 'stock', b.stock_n) end$n$);

revoke all on app.shop_open_item from public, anon, authenticated;
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('place_key', 'source_home', 'source_towns', 'source_areas', 'source_area_done', 'source_sites_due', 'source_site_save', 'source_twin', 'api_stock', 'stock_row', 'source_drafts') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

update app.schema_marker set version = 140, applied_at = now();
