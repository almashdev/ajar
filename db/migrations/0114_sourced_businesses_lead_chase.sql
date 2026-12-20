-- 0114 REQ-105 (Almash REQ-105): region rules, rental businesses sourced from open data as free unclaimed accounts,
-- a lead dashboard, and the lead chase: a request nobody answers goes on to a similar item after a short wait, again and
-- again, until somebody answers. New here (no source platform row covers sourcing or the chase).
-- Owner decision Dec 18 ("Build all, send nothing yet"): no email reaches a sourced business until an Admin turns
-- sourced_claim_email_on on after the legal check (CASL, CAN-SPAM) and a warmed sending subdomain. Claim emails wait in
-- app.source_claim_mail as 'held' and never enter the outbox while the setting is off.

-- ------------------------------------------------------------------ settings
insert into app.setting (key, value, label, grp) values
  ('sourcing_on', 'false', 'Rental businesses: import from OpenStreetMap on the tick (one area a run)', 'sourcing'),
  ('sourced_claim_email_on', 'false', 'Rental businesses: send the free account emails (keep off until the legal check and the sending domain are done)', 'sourcing'),
  ('sourcing_radius_km', '25', 'Rental businesses: search radius around each place, in km', 'sourcing'),
  ('sourcing_every_days', '7', 'Rental businesses: days between two imports of the same place', 'sourcing'),
  ('chase_on', 'false', 'Unanswered requests: ask a similar item for the renter (requests sent after this is turned on)', 'sourcing'),
  ('chase_wait_minutes', '60', 'Unanswered requests: minutes to wait before asking a similar item', 'sourcing'),
  ('chase_max_hops', '10', 'Unanswered requests: most similar items asked for one request', 'sourcing'),
  ('chase_radius_km', '50', 'Unanswered requests: how far a similar item may be, in km', 'sourcing')
on conflict (key) do nothing;

-- ------------------------------------------------------------------ region rules (GTA)
-- In the Greater Toronto Area some rentals are booked on another Almash site. Everywhere else Ajar works as a normal
-- listing platform. Cars in the GTA are on the cars-for-rent page (REQ-104); property has no Ajar category.
create table app.region_route (
  category_id text not null references app.category (id) on update cascade on delete cascade,
  region      text not null check (region in ('gta')),
  site        text not null check (length(site) between 3 and 40),
  url         text not null check (url ~ '^https://[a-z0-9.-]+(/[a-z0-9/_-]*)?$'),
  primary key (category_id, region)
);
insert into app.region_route (category_id, region, site, url)
  select 'boats-watercraft', 'gta', 'Boook.ca', 'https://boook.ca' where exists (select 1 from app.category where id = 'boats-watercraft');
alter table app.region_route enable row level security;
revoke all on app.region_route from public, anon, authenticated;
grant select, insert, update, delete on app.region_route to service_role;

-- true when a request or an import for this category in this place belongs to another site
create function app.region_routed(p_category text, p_place text) returns boolean
language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.region_route r join app.place pl on pl.id = p_place and pl.gta where r.category_id = p_category and r.region = 'gta') $$;

-- ------------------------------------------------------------------ sourced businesses
-- OpenStreetMap tag values (rental=*, amenity=*_rental, shop=tool_hire) to an Ajar category. gta_skip: the GTA has its
-- own site for it (cars, CarmaCars.ca).
create table app.source_tag (
  tag         text primary key check (tag ~ '^[a-z_]{2,30}$'),
  category_id text not null references app.category (id) on update cascade,
  label       text not null check (length(label) between 2 and 60),
  gta_skip    boolean not null default false
);
create index source_tag_category on app.source_tag (category_id);
insert into app.source_tag (tag, category_id, label, gta_skip)
select t.tag, t.category_id, t.label, t.gta_skip from (values
  ('bicycle', 'sports', 'Bike', false), ('ebike', 'sports', 'E-bike', false), ('scooter', 'sports', 'Scooter', false),
  ('ski', 'adventure-sports', 'Skis', false), ('snowboard', 'adventure-sports', 'Snowboard', false), ('snowshoe', 'adventure-sports', 'Snowshoes', false),
  ('boat', 'boats-watercraft', 'Boat', false), ('canoe', 'boats-watercraft', 'Canoe', false), ('kayak', 'boats-watercraft', 'Kayak', false),
  ('paddleboard', 'boats-watercraft', 'Paddleboard', false), ('sup', 'boats-watercraft', 'Paddleboard', false),
  ('camping', 'outdoor-camping', 'Camping gear', false), ('tent', 'outdoor-camping', 'Tent', false),
  ('tools', 'tools', 'Tools', false), ('tool_hire', 'tools', 'Tools', false), ('equipment', 'equipment-hire', 'Equipment', false),
  ('party', 'party-events', 'Party supplies', false), ('costume', 'fashion-costumes', 'Costume', false), ('furniture', 'furniture-decor', 'Furniture', false),
  ('car', 'vehicles-trailers', 'Car', true), ('trailer', 'vehicles-trailers', 'Trailer', false)
) as t (tag, category_id, label, gta_skip) where exists (select 1 from app.category c where c.id = t.category_id);

create table app.source_business (
  id            uuid primary key default gen_random_uuid(),
  source        text not null check (source in ('osm', 'yelp', 'open_data', 'fixture')),
  source_ref    text not null check (length(source_ref) between 1 and 80),
  name          text not null check (length(name) between 1 and 120),
  place_id      text not null references app.place (id),
  email         text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'),
  phone         text check (length(phone) <= 40),
  website       text check (length(website) <= 300),
  address       text check (length(address) <= 200),
  lat           numeric(8,5),
  lng           numeric(8,5),
  account_id    uuid not null references app.account (id) on delete cascade,
  claimed_at    timestamptz,
  claim_token_hash text unique,
  claim_token_expires_at timestamptz,
  opted_out_at  timestamptz,
  imported_at   timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (source, source_ref)
);
create index source_business_place on app.source_business (place_id);
create index source_business_account on app.source_business (account_id);

-- the inventory: one row per kind of item a business rents (OpenStreetMap does not count units or give prices)
create table app.source_item (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references app.source_business (id) on delete cascade,
  tag         text not null references app.source_tag (tag),
  title       text not null check (length(title) between 2 and 90),
  category_id text not null references app.category (id) on update cascade,
  created_at  timestamptz not null default now(),
  unique (business_id, tag)
);
create index source_item_tag on app.source_item (tag);
create index source_item_category on app.source_item (category_id);

-- the free account email, one per business. 'held' rows never enter the outbox while sourced_claim_email_on is off.
create table app.source_claim_mail (
  business_id uuid primary key references app.source_business (id) on delete cascade,
  to_email    text not null check (to_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'),
  status      text not null default 'held' check (status in ('held', 'queued', 'opted_out')),
  created_at  timestamptz not null default now(),
  released_at timestamptz
);
create index source_claim_mail_held on app.source_claim_mail (created_at) where status = 'held';

-- the import queue: one row per place, the tick imports the oldest due place when sourcing_on is on
create table app.source_region (
  place_id     text primary key references app.place (id) on delete cascade,
  next_run_at  timestamptz not null default now(),
  last_run_at  timestamptz,
  last_outcome text check (length(last_outcome) <= 300),
  businesses   integer not null default 0
);
insert into app.source_region (place_id) select id from app.place where active and lat is not null;

alter table app.source_tag enable row level security;
alter table app.source_business enable row level security;
alter table app.source_item enable row level security;
alter table app.source_claim_mail enable row level security;
alter table app.source_region enable row level security;
revoke all on app.source_tag, app.source_business, app.source_item, app.source_claim_mail, app.source_region from public, anon, authenticated;
grant select, insert, update, delete on app.source_tag, app.source_business, app.source_item, app.source_claim_mail, app.source_region to service_role;

-- the placeholder sign-in address of a business with no public email: it never receives mail
create function app.is_placeholder_email(p text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select coalesce(p like '%' || '@sourced.ajar.rent', false) $$;

-- Import one place from an Overpass answer ({elements: [{type, id, lat, lon, center, tags}]}). Idempotent: the same
-- element updates its business. Bike-share docks (a network tag) and unnamed places are skipped, and so is what the GTA
-- books on another site.
create function app.source_import(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare pl app.place; e jsonb; t jsonb; v_name text; v_ref text; v_tags text[]; v_tag text; st app.source_tag; b app.source_business; v_email text; v_acc uuid; v_new boolean;
  v_src text := coalesce(nullif(p ->> 'source', ''), 'osm'); n_bus integer := 0; n_new integer := 0; n_items integer := 0; n_routed integer := 0; n_held integer := 0; v_kinds text[];
begin
  select * into pl from app.place where id = p ->> 'place_id';
  if pl.id is null then raise exception 'That place was not found.' using errcode = 'P0001'; end if;
  if v_src not in ('osm', 'fixture') then raise exception 'That source is not ready.' using errcode = 'P0001'; end if;
  for e in select * from jsonb_array_elements(coalesce(p #> '{data,elements}', '[]'::jsonb)) loop
    t := coalesce(e -> 'tags', '{}'::jsonb);
    v_name := left(btrim(t ->> 'name'), 120);
    if v_name is null or v_name = '' or t ? 'network' then continue; end if;
    v_ref := (e ->> 'type') || '/' || (e ->> 'id');
    v_tags := array(select distinct x from (
        select lower(btrim(unnest(string_to_array(coalesce(t ->> 'rental', ''), ';')))) as x
        union all select case t ->> 'amenity' when 'bicycle_rental' then 'bicycle' when 'boat_rental' then 'boat' when 'car_rental' then 'car' when 'ski_rental' then 'ski' end
        union all select case when t ->> 'shop' = 'tool_hire' then 'tool_hire' end) s where x is not null and x <> '');
    v_kinds := '{}';
    foreach v_tag in array v_tags loop
      select * into st from app.source_tag where tag = v_tag;
      if st.tag is null then continue; end if;
      if pl.gta and (st.gta_skip or app.region_routed(st.category_id, pl.id)) then n_routed := n_routed + 1; continue; end if;
      v_kinds := v_kinds || v_tag;
    end loop;
    if cardinality(v_kinds) = 0 then continue; end if;
    v_email := lower(btrim(coalesce(t ->> 'email', t ->> 'contact:email')));
    if v_email !~ '^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]{2,}$' then v_email := null; end if;
    select * into b from app.source_business where source = v_src and source_ref = v_ref;
    v_new := b.id is null;
    if v_new then
      -- the free account, always a new one: open map data is editable by anyone, so an address that already belongs to a
      -- member never ties the business to that member here (only a claim from that inbox does). The sign-in address is
      -- the business's own email when free, else a placeholder that never gets mail.
      insert into app.account (email, name, place_id, lister_status, lister_type, marketing_email, lister_decided_at)
      values (case when v_email is not null and not exists (select 1 from app.account a where a.email = v_email) then v_email
                   else 'b-' || substr(md5(v_src || v_ref), 1, 16) || '@sourced.ajar.rent' end, left(v_name, 80), pl.id, 'approved', 'business', false, now())
      returning id into v_acc;
      insert into app.source_business (source, source_ref, name, place_id, email, phone, website, address, lat, lng, account_id)
      values (v_src, v_ref, v_name, pl.id, v_email, left(coalesce(t ->> 'phone', t ->> 'contact:phone'), 40), left(coalesce(t ->> 'website', t ->> 'contact:website'), 300),
              nullif(left(concat_ws(' ', t ->> 'addr:housenumber', t ->> 'addr:street', t ->> 'addr:city'), 200), ''),
              coalesce((e ->> 'lat')::numeric, (e #>> '{center,lat}')::numeric), coalesce((e ->> 'lon')::numeric, (e #>> '{center,lon}')::numeric), v_acc)
      returning * into b;
      n_new := n_new + 1;
    else
      update app.source_business set name = v_name, email = coalesce(v_email, email), updated_at = now(),
        phone = coalesce(left(coalesce(t ->> 'phone', t ->> 'contact:phone'), 40), phone), website = coalesce(left(coalesce(t ->> 'website', t ->> 'contact:website'), 300), website)
       where id = b.id returning * into b;
      -- a business that now shows an email signs in with it (while unclaimed, and only when no member has it)
      if b.email is not null and b.claimed_at is null then
        update app.account a set email = b.email where a.id = b.account_id and app.is_placeholder_email(a.email)
          and not exists (select 1 from app.account x where x.email = b.email);
      end if;
    end if;
    n_bus := n_bus + 1;
    foreach v_tag in array v_kinds loop
      select * into st from app.source_tag where tag = v_tag;
      insert into app.source_item (business_id, tag, title, category_id) values (b.id, v_tag, st.label || ' rental', st.category_id) on conflict (business_id, tag) do nothing;
      n_items := n_items + 1;
    end loop;
    if b.email is not null and b.claimed_at is null and b.opted_out_at is null then
      insert into app.source_claim_mail (business_id, to_email) values (b.id, b.email) on conflict (business_id) do nothing;
      if found then n_held := n_held + 1; end if;
    end if;
  end loop;
  insert into app.source_region (place_id) values (pl.id) on conflict (place_id) do nothing;
  update app.source_region set last_run_at = now(), next_run_at = now() + make_interval(days => greatest(coalesce(app.setting_int('sourcing_every_days'), 7), 1)),
    last_outcome = format('%s businesses (%s new), %s items, %s left to the GTA sites', n_bus, n_new, n_items, n_routed),
    businesses = (select count(*) from app.source_business where place_id = pl.id) where place_id = pl.id;
  perform app.live_bump(array['sourcing']);
  return jsonb_build_object('businesses', n_bus, 'new', n_new, 'items', n_items, 'routed', n_routed, 'held_mails', n_held);
end $$;

-- the next place to import (nothing while sourcing_on is off), with its centre and radius
create function app.source_region_due(p jsonb default '{}'::jsonb) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select case when not coalesce(app.setting_bool('sourcing_on'), false) then null else (
    select jsonb_build_object('place_id', pl.id, 'name', pl.name, 'lat', pl.lat, 'lng', pl.lng, 'radius_m', coalesce(app.setting_int('sourcing_radius_km'), 25) * 1000)
    from app.source_region r join app.place pl on pl.id = r.place_id where r.next_run_at <= now() and pl.lat is not null order by r.next_run_at, pl.population desc nulls last limit 1) end $$;

-- a failed fetch: try the place again tomorrow
create function app.source_region_failed(p jsonb) returns jsonb
language sql security definer set search_path = app, pg_temp as $$
  update app.source_region set last_run_at = now(), next_run_at = now() + interval '1 day', last_outcome = left(coalesce(p ->> 'error', 'not reached'), 300)
   where place_id = p ->> 'place_id' returning jsonb_build_object('place_id', place_id) $$;

-- the held free account emails go to the outbox only while sourced_claim_email_on is on. Each gets a fresh claim link.
create function app.source_claim_release(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare m record; v_token text; v_notices jsonb := '[]'::jsonb;
begin
  if not coalesce(app.setting_bool('sourced_claim_email_on'), false) then
    return jsonb_build_object('notices', '[]'::jsonb, 'held', (select count(*) from app.source_claim_mail where status = 'held'));
  end if;
  for m in select c.business_id, c.to_email, b.name, pl.name as place, (select count(*) from app.source_item i where i.business_id = b.id) as items
             from app.source_claim_mail c join app.source_business b on b.id = c.business_id join app.place pl on pl.id = b.place_id
            where c.status = 'held' and b.claimed_at is null and b.opted_out_at is null
              and not exists (select 1 from app.email_suppression s where s.address = lower(c.to_email))
            order by c.created_at limit least(greatest(coalesce((p ->> 'limit')::integer, 25), 1), 100) for update of c skip locked loop
    v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    update app.source_business set claim_token_hash = app.token_hash(v_token), claim_token_expires_at = now() + interval '30 days' where id = m.business_id;
    update app.source_claim_mail set status = 'queued', released_at = now() where business_id = m.business_id;
    v_notices := v_notices || jsonb_build_object('code', 'business_claim_invite', 'to', jsonb_build_array(m.to_email),
      'data', jsonb_build_object('business', m.name, 'place', m.place, 'kinds', m.items, 'token', v_token));
  end loop;
  return jsonb_build_object('notices', v_notices, 'held', (select count(*) from app.source_claim_mail where status = 'held'));
end $$;

create function app.source_by_token(p_token text) returns app.source_business
language sql stable security definer set search_path = app, pg_temp as $$
  select * from app.source_business where claim_token_hash = app.token_hash(p_token) and claim_token_expires_at > now() and opted_out_at is null $$;

-- what the claim page shows
create function app.source_claim_peek(p jsonb) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select case when b.id is null then null else jsonb_build_object('business', b.name, 'place', (select name from app.place where id = b.place_id),
    'items', (select coalesce(jsonb_agg(i.title order by i.title), '[]'::jsonb) from app.source_item i where i.business_id = b.id)) end
  from (select (app.source_by_token(p ->> 'token')).*) b $$;

-- the business claims its free account: the email that carried the link is confirmed; the server then sends them to
-- choose a password
create function app.source_claim(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.source_business; v_member uuid;
begin
  b := app.source_by_token(p ->> 'token');
  if b.id is null or b.claimed_at is not null then raise exception 'This link has expired. Sign in, or write to us and we will send a new one.' using errcode = 'P0001'; end if;
  -- the link came to b.email, so whoever holds it controls that inbox: a member with that address takes the business
  select a.id into v_member from app.account a where a.email = b.email and a.id <> b.account_id;
  if v_member is not null then
    update app.item_ask set lister_id = v_member where lister_id = b.account_id and item_id in (select id from app.source_item where business_id = b.id);
    update app.source_business set account_id = v_member where id = b.id returning * into b;
  end if;
  -- the link works once: later visits sign in the normal way
  update app.source_business set claimed_at = now(), claim_token_hash = null, claim_token_expires_at = null where id = b.id;
  update app.account set email_verified_at = coalesce(email_verified_at, now()) where id = b.account_id;
  insert into app.account_update (account_id, code, title, body, url) values (b.account_id, 'business_claimed', 'Your free business account is ready',
    'Requests for your items show on your leads page. We email you each time one comes in.', '/account/leads');
  perform app.act('account', b.name || ' claimed its free business account', '/staff/sourcing', 'claimed', 'source_business', b.id::text);
  return jsonb_build_object('account_id', b.account_id, 'business', b.name);
end $$;

-- the business asks to be removed: its items leave Ajar and no email is ever sent to it again
create function app.source_opt_out(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.source_business;
begin
  b := app.source_by_token(p ->> 'token');
  if b.id is null then raise exception 'This link has expired. Write to us and we will remove the business by hand.' using errcode = 'P0001'; end if;
  update app.source_business set opted_out_at = now(), claim_token_hash = null where id = b.id;
  update app.source_claim_mail set status = 'opted_out' where business_id = b.id;
  -- the renters waiting on it are passed on to a similar item at the next tick
  update app.item_ask set status = 'declined', answered_at = now(), note = 'This business left Ajar.'
   where item_id in (select id from app.source_item where business_id = b.id) and status in ('waiting', 'passed');
  insert into app.email_suppression (address, reason) select lower(b.email), 'unsubscribe' where b.email is not null on conflict do nothing;
  perform app.act('account', b.name || ' asked to be removed from Ajar', '/staff/sourcing', 'opted_out', 'source_business', b.id::text);
  return jsonb_build_object('ok', true, 'business', b.name);
end $$;

-- ------------------------------------------------------------------ the lead chase
create table app.item_ask (
  id          uuid primary key default gen_random_uuid(),
  chain_id    uuid not null,
  hop         integer not null check (hop >= 0),
  renter_id   uuid not null references app.account (id) on delete cascade,
  lister_id   uuid not null references app.account (id) on delete cascade,
  listing_id  uuid references app.listing (id) on delete cascade,
  item_id     uuid references app.source_item (id) on delete cascade,
  request_id  uuid unique references app.rent_request (id) on delete cascade,
  category_id text not null references app.category (id) on update cascade,
  place_id    text not null references app.place (id),
  start_date  date not null,
  end_date    date not null,
  message     text check (length(message) <= 2000),
  status      text not null default 'waiting' check (status in ('waiting', 'answered', 'passed', 'declined', 'stopped')),
  note        text check (length(note) <= 2000),
  due_at      timestamptz not null,
  answered_at timestamptz,
  ended_at    timestamptz,
  created_at  timestamptz not null default now(),
  check (num_nonnulls(listing_id, item_id) = 1),
  check (end_date >= start_date),
  unique (chain_id, hop)
);
create index item_ask_renter on app.item_ask (renter_id, created_at desc);
create index item_ask_lister on app.item_ask (lister_id, created_at desc);
create index item_ask_listing on app.item_ask (listing_id);
create index item_ask_item on app.item_ask (item_id);
create index item_ask_category on app.item_ask (category_id);
create index item_ask_place on app.item_ask (place_id);
create index item_ask_due on app.item_ask (due_at) where status = 'waiting';
alter table app.item_ask enable row level security;
revoke all on app.item_ask from public, anon, authenticated;
grant select, insert, update on app.item_ask to service_role;

-- A renter asks a sourced business for an item (a business has no prices on Ajar yet, so it is a lead, not a booking)
create function app.item_ask_create(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare i app.source_item; b app.source_business; r app.account; v app.item_ask; v_id uuid := gen_random_uuid();
  v_start date := nullif(p ->> 'start', '')::date; v_end date := nullif(p ->> 'end', '')::date; v_today date := (now() at time zone 'America/Toronto')::date;
begin
  select * into i from app.source_item where id = app.uuid_of(p, 'item_id');
  select * into b from app.source_business where id = i.business_id;
  if i.id is null or b.opted_out_at is not null then raise exception 'This item is not available right now.' using errcode = 'P0001'; end if;
  select * into r from app.account where id = app.uuid_of(p, 'account_id');
  if r.id is null then raise exception 'Sign in to send a request.' using errcode = 'P0001'; end if;
  if r.suspended_at is not null then raise exception 'This account is suspended. Contact support.' using errcode = 'P0001'; end if;
  if r.id = b.account_id then raise exception 'This is your own business.' using errcode = 'P0001'; end if;
  if v_start is null or v_end is null then raise exception 'Choose the first and last day.' using errcode = 'P0001'; end if;
  if v_start < v_today then raise exception 'The first day cannot be in the past.' using errcode = 'P0001'; end if;
  if v_end < v_start then raise exception 'The last day must be on or after the first day.' using errcode = 'P0001'; end if;
  if v_end - v_start + 1 > app.setting_int('request_max_days') then raise exception 'A request can cover up to % days.', app.setting_int('request_max_days') using errcode = 'P0001'; end if;
  if exists (select 1 from app.item_ask a where a.item_id = i.id and a.renter_id = r.id and a.status = 'waiting' and daterange(a.start_date, a.end_date, '[]') && daterange(v_start, v_end, '[]')) then
    raise exception 'You already asked for these days. See it on your leads page.' using errcode = 'P0001';
  end if;
  insert into app.item_ask (id, chain_id, hop, renter_id, lister_id, item_id, category_id, place_id, start_date, end_date, message, due_at)
  values (v_id, v_id, 0, r.id, b.account_id, i.id, i.category_id, b.place_id, v_start, v_end, nullif(left(app.mask_contact(btrim(coalesce(p ->> 'message', ''))), 2000), ''),
          now() + make_interval(mins => greatest(coalesce(app.setting_int('chase_wait_minutes'), 60), 1)))
  returning * into v;
  perform app.live_bump(array['leads']);
  return jsonb_build_object('id', v.id, 'notices', app.item_ask_notify(v.id));
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  raise exception 'One of the dates could not be read.' using errcode = 'P0001';
end $$;

-- the notice to the business about one ask: always on its leads page; by email only once it has claimed its account
create function app.item_ask_notify(p_ask uuid) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.item_ask; i app.source_item; b app.source_business; r app.account; o app.account;
begin
  select * into a from app.item_ask where id = p_ask;
  select * into i from app.source_item where id = a.item_id;
  select * into b from app.source_business where id = i.business_id;
  select * into r from app.account where id = a.renter_id; select * into o from app.account where id = a.lister_id;
  insert into app.account_update (account_id, code, title, body, url) values (a.lister_id, 'lister_lead_new', left('New request: ' || i.title, 200),
    left(app.first_name(r.name) || ' asked for ' || to_char(a.start_date, 'FMMon FMDD') || ' to ' || to_char(a.end_date, 'FMMon FMDD') || '.', 400), '/account/leads');
  if b.claimed_at is null or b.opted_out_at is not null or app.is_placeholder_email(o.email) then return '[]'::jsonb; end if;
  return jsonb_build_array(jsonb_build_object('code', 'lister_lead_new', 'to', jsonb_build_array(o.email),
    'data', jsonb_build_object('role', 'lister', 'first', app.first_name(o.name), 'renter_first', app.first_name(r.name), 'title', i.title, 'start_date', a.start_date, 'end_date', a.end_date, 'message', coalesce(a.message, ''))));
end $$;

-- the business answers an ask from its leads page: yes (it can do the dates) or no
create function app.item_ask_answer(p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare a app.item_ask; i app.source_item; b app.source_business; r app.account; v_note text := nullif(left(app.mask_contact(btrim(coalesce(p ->> 'note', ''))), 2000), '');
begin
  select * into a from app.item_ask where id = app.uuid_of(p, 'id') and lister_id = app.uuid_of(p, 'account_id') for update;
  if a.id is null or a.item_id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  if a.status not in ('waiting', 'passed') then raise exception 'This request was already answered.' using errcode = 'P0001'; end if;
  if p ->> 'action' not in ('yes', 'no') then raise exception 'Choose yes or no.' using errcode = 'P0001'; end if;
  update app.item_ask set status = case when p ->> 'action' = 'yes' then 'answered' else 'declined' end, answered_at = now(), note = v_note where id = a.id returning * into a;
  perform app.live_bump(array['leads']);
  if a.status = 'declined' then return jsonb_build_object('status', a.status, 'notices', '[]'::jsonb); end if;
  select * into i from app.source_item where id = a.item_id; select * into b from app.source_business where id = i.business_id; select * into r from app.account where id = a.renter_id;
  return jsonb_build_object('status', a.status, 'notices', jsonb_build_array(jsonb_build_object('code', 'renter_lead_answered', 'to', jsonb_build_array(r.email),
    'data', jsonb_build_object('renter_first', app.first_name(r.name), 'business', b.name, 'title', i.title, 'start_date', a.start_date, 'end_date', a.end_date, 'note', coalesce(v_note, '')))));
end $$;

-- The chase, every minute. 1. asks whose rent request was answered are closed (a decline passes on at once);
-- 2. a new rent request with no answer joins the chase (not a store's request: a store keeps its own renters);
-- 3. a chain whose newest ask waited past its time asks the closest similar item nobody in the chain was asked for,
--    until somebody answers or nothing similar is left (then one To do for Support).
create function app.item_ask_chase(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare c record; cand record; v jsonb; v_new app.item_ask; v_notices jsonb := '[]'::jsonb; v_wait interval; n_passed integer := 0; n_none integer := 0; v_found boolean;
  r app.account; pl app.place; v_first text;
begin
  if not coalesce(app.setting_bool('chase_on'), false) then return jsonb_build_object('passed', 0, 'none_left', 0, 'notices', '[]'::jsonb); end if;
  v_wait := make_interval(mins => greatest(coalesce(app.setting_int('chase_wait_minutes'), 60), 1));
  update app.item_ask a set status = case when q.status = 'declined' then 'declined' when q.status in ('cancelled', 'expired') then 'stopped' else 'answered' end,
         answered_at = coalesce(q.answered_at, p_now)
    from app.rent_request q where a.request_id = q.id and q.status <> 'new' and (a.status = 'waiting' or (a.status = 'passed' and q.status not in ('declined', 'cancelled', 'expired')));
  insert into app.item_ask (chain_id, hop, renter_id, lister_id, listing_id, request_id, category_id, place_id, start_date, end_date, due_at)
  select q.id, 0, q.renter_id, q.lister_id, q.listing_id, q.id, l.category_id, l.place_id, q.start_date, q.end_date, q.created_at + v_wait
    from app.rent_request q join app.listing l on l.id = q.listing_id
   where q.status = 'new' and not q.instant and q.store_id is null and q.company_id is null
     and q.created_at > greatest(p_now - interval '2 days', (select s.updated_at from app.setting s where s.key = 'chase_on'))
     and l.category_id is not null and l.place_id is not null and not exists (select 1 from app.item_ask a where a.request_id = q.id);
  for c in
    select a.* from app.item_ask a
     where a.hop = (select max(x.hop) from app.item_ask x where x.chain_id = a.chain_id)
       and ((a.status = 'waiting' and a.due_at <= p_now) or a.status = 'declined') and a.ended_at is null
       and not exists (select 1 from app.item_ask x where x.chain_id = a.chain_id and x.status in ('answered', 'stopped'))
       and a.hop < greatest(coalesce(app.setting_int('chase_max_hops'), 10), 1)
     order by a.due_at limit 50
  loop
    if c.status = 'waiting' then update app.item_ask set status = 'passed' where id = c.id; end if;
    select * into r from app.account where id = c.renter_id;
    if r.suspended_at is not null then update app.item_ask set ended_at = p_now where id = c.id; continue; end if;
    select * into pl from app.place where id = c.place_id;
    select coalesce(l.title, i.title) into v_first from app.item_ask a0 left join app.listing l on l.id = a0.listing_id left join app.source_item i on i.id = a0.item_id where a0.chain_id = c.chain_id and a0.hop = 0;
    v_found := false;
    for cand in
      select * from (
        select 'listing' as kind, l.id, l.slug, l.title, l.account_id as lister_id, l.place_id, app.km_between(pl.lat, pl.lng, lp.lat, lp.lng) as km, 0 as rank, l.published_at as at
          from app.listing l join app.place lp on lp.id = l.place_id
         where l.status = 'published' and l.slug is not null and l.category_id = c.category_id and l.sale_mode <> 'sell' and l.rent_mode <> 'hourly' and l.price_day_cents is not null
           and l.account_id <> c.renter_id and (l.available_from is null or l.available_from <= c.start_date)
           and not exists (select 1 from app.rent_request q where q.listing_id = l.id and q.status = 'confirmed' and daterange(q.start_date, q.end_date, '[]') && daterange(c.start_date, c.end_date, '[]'))
        union all
        select 'item', i.id, null, i.title || ' at ' || b.name, b.account_id, b.place_id, app.km_between(pl.lat, pl.lng, coalesce(b.lat, bp.lat), coalesce(b.lng, bp.lng)), 1, i.created_at
          from app.source_item i join app.source_business b on b.id = i.business_id join app.place bp on bp.id = b.place_id
         where i.category_id = c.category_id and b.opted_out_at is null and b.account_id <> c.renter_id
      ) s
      where not exists (select 1 from app.item_ask x where x.chain_id = c.chain_id and x.lister_id = s.lister_id)
        and not app.region_routed(c.category_id, s.place_id)
        and (s.place_id = c.place_id or s.km <= coalesce(app.setting_int('chase_radius_km'), 50))
      order by (s.place_id = c.place_id) desc, s.km nulls last, s.rank, s.at desc
      limit 10
    loop
      if cand.kind = 'listing' then
        begin
          v := app.rental_create(jsonb_build_object('slug', cand.slug, 'account_id', c.renter_id, 'start', c.start_date, 'end', c.end_date, 'how', 'request',
            'message', coalesce(c.message, 'We asked you because the first lister has not answered yet.')));
        exception when others then continue;
        end;
        insert into app.item_ask (chain_id, hop, renter_id, lister_id, listing_id, request_id, category_id, place_id, start_date, end_date, message, due_at)
        values (c.chain_id, c.hop + 1, c.renter_id, cand.lister_id, cand.id, (v ->> 'id')::uuid, c.category_id, cand.place_id, c.start_date, c.end_date, c.message, p_now + v_wait) returning * into v_new;
        v_notices := v_notices || jsonb_build_object('code', 'lister_rent_request_new', 'to', jsonb_build_array(v ->> 'lister_email'), 'data', v);
      else
        insert into app.item_ask (chain_id, hop, renter_id, lister_id, item_id, category_id, place_id, start_date, end_date, message, due_at)
        values (c.chain_id, c.hop + 1, c.renter_id, cand.lister_id, cand.id, c.category_id, cand.place_id, c.start_date, c.end_date, c.message, p_now + v_wait) returning * into v_new;
        v_notices := v_notices || app.item_ask_notify(v_new.id);
      end if;
      v_notices := v_notices || jsonb_build_object('code', 'renter_request_passed', 'to', jsonb_build_array(r.email),
        'data', jsonb_build_object('renter_first', app.first_name(r.name), 'first_title', v_first, 'title', cand.title, 'start_date', c.start_date, 'end_date', c.end_date,
          'request_id', v ->> 'id', 'url', case when cand.kind = 'listing' then '/account/requests/' || (v ->> 'id') else '/account/leads' end));
      perform app.act('request', 'No answer yet, so ' || cand.title || ' was asked (step ' || (c.hop + 1) || ')', '/staff/sourcing', 'chased', 'item_ask', v_new.id::text);
      n_passed := n_passed + 1; v_found := true;
      exit;
    end loop;
    if not v_found then
      n_none := n_none + 1;
      update app.item_ask set ended_at = p_now where id = c.id;
      insert into app.todo (title, priority, source, kind, role, url, subject)
      values (left('No similar item left to ask for ' || coalesce(v_first, 'a request') || '. Call the renter', 200), 2, 'request', 'lead_chase', 'support', '/staff/sourcing', 'chase:' || c.chain_id)
      on conflict do nothing;
    end if;
  end loop;
  if n_passed > 0 then perform app.live_bump(array['leads', 'requests']); end if;
  return jsonb_build_object('passed', n_passed, 'none_left', n_none, 'notices', v_notices);
end $$;

-- a member's leads: the requests sent to them (as a business or a lister in a chase) and the ones they sent
create function app.leads_mine(p jsonb) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'business', (select jsonb_build_object('name', b.name, 'claimed', b.claimed_at is not null, 'items', (select count(*) from app.source_item i where i.business_id = b.id))
                   from app.source_business b where b.account_id = app.uuid_of(p, 'account_id') order by b.imported_at limit 1),
    'to_me', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'status', a.status, 'title', coalesce(l.title, i.title), 'start_date', a.start_date, 'end_date', a.end_date,
        'renter_first', app.first_name(r.name), 'message', a.message, 'created_at', a.created_at, 'request_id', a.request_id, 'can_answer', a.item_id is not null and a.status in ('waiting', 'passed')) order by a.created_at desc)
      from (select * from app.item_ask where lister_id = app.uuid_of(p, 'account_id') order by created_at desc limit 100) a
      join app.account r on r.id = a.renter_id left join app.listing l on l.id = a.listing_id left join app.source_item i on i.id = a.item_id), '[]'::jsonb),
    'from_me', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'status', a.status, 'hop', a.hop, 'title', coalesce(l.title, i.title || ' at ' || b.name), 'start_date', a.start_date, 'end_date', a.end_date,
        'note', a.note, 'created_at', a.created_at, 'request_id', a.request_id) order by a.created_at desc)
      from (select * from app.item_ask where renter_id = app.uuid_of(p, 'account_id') order by created_at desc limit 100) a
      left join app.listing l on l.id = a.listing_id left join app.source_item i on i.id = a.item_id left join app.source_business b on b.id = i.business_id), '[]'::jsonb)) $$;

-- the public part: rental businesses and what they rent, in one place or one item
create function app.source_items(p jsonb) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'business', b.name, 'category_id', i.category_id, 'category', c.name, 'place', pl.name, 'place_id', pl.id) order by b.name, i.title), '[]'::jsonb)
  from app.source_item i join app.source_business b on b.id = i.business_id join app.category c on c.id = i.category_id join app.place pl on pl.id = b.place_id
  where b.opted_out_at is null and ((p ->> 'item_id') is null or i.id = app.uuid_of(p, 'item_id')) and ((p ->> 'place_id') is null or b.place_id = p ->> 'place_id') $$;

create function app.region_routes(p jsonb default '{}'::jsonb) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('category_id', r.category_id, 'category', c.name, 'region', r.region, 'site', r.site, 'url', r.url) order by c.name), '[]'::jsonb)
  from app.region_route r join app.category c on c.id = r.category_id $$;

-- ------------------------------------------------------------------ gateway names
create function app.api_region_routes(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.region_routes(p) $$;
create function app.api_source_region_due(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.source_region_due(p) $$;
create function app.api_source_import(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.source_import(p) $$;
create function app.api_source_region_failed(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.source_region_failed(p) $$;
create function app.api_source_claim_release(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.source_claim_release(p) $$;
create function app.api_source_claim_peek(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.source_claim_peek(p) $$;
create function app.api_source_claim(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.source_claim(p) $$;
create function app.api_source_opt_out(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.source_opt_out(p) $$;
create function app.api_source_items(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.source_items(p) $$;
create function app.api_item_ask_create(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.item_ask_create(p) $$;
create function app.api_item_ask_answer(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.item_ask_answer(p) $$;
create function app.api_item_ask_chase(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.item_ask_chase() $$;
create function app.api_leads_mine(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.leads_mine(p) $$;
insert into app.api_allow (name) values ('region_routes'), ('source_region_due'), ('source_import'), ('source_region_failed'), ('source_claim_release'), ('source_claim_peek'),
  ('source_claim'), ('source_opt_out'), ('source_items'), ('item_ask_create'), ('item_ask_answer'), ('item_ask_chase'), ('leads_mine');

-- the staff page: what was imported, which accounts were claimed, the emails held, the chase
create function app.d_sourcing(p jsonb) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object(
    'settings', (select jsonb_object_agg(key, value) from app.setting where grp = 'sourcing'),
    'totals', jsonb_build_object('businesses', (select count(*) from app.source_business), 'claimed', (select count(*) from app.source_business where claimed_at is not null),
      'items', (select count(*) from app.source_item), 'held', (select count(*) from app.source_claim_mail where status = 'held'),
      'queued', (select count(*) from app.source_claim_mail where status = 'queued'), 'opted_out', (select count(*) from app.source_business where opted_out_at is not null),
      'chasing', (select count(distinct chain_id) from app.item_ask a where a.status = 'waiting' and a.hop > 0)),
    'regions', coalesce((select jsonb_agg(jsonb_build_object('place', pl.name, 'last_run_at', r.last_run_at, 'outcome', r.last_outcome, 'businesses', r.businesses) order by r.last_run_at desc)
      from (select * from app.source_region where last_run_at is not null order by last_run_at desc limit 20) r join app.place pl on pl.id = r.place_id), '[]'::jsonb),
    'businesses', coalesce((select jsonb_agg(x order by x ->> 'imported_at' desc) from (select jsonb_build_object('id', b.id, 'name', b.name, 'place', pl.name, 'source', b.source,
        'items', (select string_agg(i.title, ', ' order by i.title) from app.source_item i where i.business_id = b.id), 'has_email', b.email is not null,
        'mail', (select m.status from app.source_claim_mail m where m.business_id = b.id), 'claimed_at', b.claimed_at, 'opted_out_at', b.opted_out_at, 'imported_at', b.imported_at) as x
      from app.source_business b join app.place pl on pl.id = b.place_id order by b.imported_at desc limit 200) s), '[]'::jsonb),
    'chase', coalesce((select jsonb_agg(x order by x ->> 'created_at' desc) from (select jsonb_build_object('chain_id', a.chain_id, 'hop', a.hop, 'status', a.status,
        'title', coalesce(l.title, i.title), 'created_at', a.created_at, 'due_at', a.due_at, 'request_id', a.request_id) as x
      from app.item_ask a left join app.listing l on l.id = a.listing_id left join app.source_item i on i.id = a.item_id order by a.created_at desc limit 100) s), '[]'::jsonb)) $$;
revoke all on function app.d_sourcing(jsonb) from public, anon, authenticated;
grant execute on function app.d_sourcing(jsonb) to service_role;
insert into app.door_allow (call, name) values ('staff_read', 'sourcing');
insert into app.door_area (name, area) values ('sourcing', 'listings') on conflict do nothing;
insert into app.hub_door_allow (call, name, area, label, path) values ('staff_read', 'sourcing', 'work', 'Rental businesses', '/staff/sourcing');

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('region_routed', 'source_import', 'source_region_due', 'source_region_failed', 'source_claim_release', 'source_by_token', 'source_claim_peek',
              'source_claim', 'source_opt_out', 'item_ask_create', 'item_ask_notify', 'item_ask_answer', 'item_ask_chase', 'leads_mine', 'source_items', 'region_routes', 'is_placeholder_email',
              'api_region_routes', 'api_source_region_due', 'api_source_import', 'api_source_region_failed', 'api_source_claim_release', 'api_source_claim_peek', 'api_source_claim',
              'api_source_opt_out', 'api_source_items', 'api_item_ask_create', 'api_item_ask_answer', 'api_item_ask_chase', 'api_leads_mine') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

update app.schema_marker set version = 114, applied_at = now();
