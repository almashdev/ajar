-- 0151 REQ-032: cars and listings arrive by themselves. The tick reads the CarmaCars.ca cars every five minutes and saves them, so
-- pages need no visitor, no restart and no other site to be up. A failed, short or empty read never empties a page, and Admin is
-- told when a list stops. A Boook.ca item that Ajar has itself shows once. A car a member posts goes to CarmaCars.ca when they agree.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('feed_late_cars_minutes', '60', 'Minutes without a good read of the CarmaCars.ca car list before a site health email', 'health', false),
  ('feed_late_boook_minutes', '120', 'Minutes without a good read of the Boook.ca list before a site health email', 'health', false),
  ('feed_hold_minutes', '30', 'Minutes a list that fell to under half must stay the same before the site shows it', 'health', false);
update app.setting set label = 'Stays, boats, jet skis and chauffeurs: read the ones on Boook.ca every 5 minutes' where key = 'boook_feed_on';

-- ===== the saved cars =====
create table app.feed_car (
  id text primary key check (length(id) between 1 and 80), data jsonb not null, sort integer not null,
  first_seen_at timestamptz not null default now(), changed_at timestamptz not null default now(), gone_at timestamptz);
alter table app.feed_car enable row level security;
revoke all on app.feed_car from public, anon, authenticated, service_role;
-- items: shown now; told: what the feed says it has; added, changed, removed: what the read of change_at brought;
-- short: that read could not take every item; held_since: a list under half its size waits
alter table app.feed_state add column since timestamptz not null default now(), add column items integer not null default 0, add column told integer not null default 0,
  add column change_at timestamptz, add column added integer not null default 0, add column changed integer not null default 0, add column removed integer not null default 0,
  add column short boolean not null default false, add column held_since timestamptz, add column held_items integer;
update app.feed_state set items = (select count(*) from app.feed_item where hidden_at is null) where home = 'boook';
insert into app.feed_state (home) values ('cars');

-- (the planner takes a list for 100 rows: without the setting it compares every item with every other one)
create or replace function app.api_feed_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp set enable_nestloop = off as $$
declare v_home text := p ->> 'home'; s app.feed_state; v_ids text[]; n integer; v_told integer; v_have integer; v_new boolean; v_short boolean; a integer := 0; c integer := 0; r integer := 0;
begin
  select * into s from app.feed_state where home = v_home for update;
  if s.home is null then raise exception 'Unknown feed.' using errcode = 'P0001'; end if;
  if v_home = 'cars' then select count(*) into v_have from app.feed_car where gone_at is null; else select count(*) into v_have from app.feed_item where home = v_home and hidden_at is null; end if;
  if p ? 'error' then
    update app.feed_state set tried_at = now(), error = left(p ->> 'error', 300) where home = v_home;
    return jsonb_build_object('kept', v_have);
  end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' then raise exception 'The feed has no items list.' using errcode = 'P0001'; end if;
  select coalesce(array_agg(distinct i ->> 'id'), '{}') into v_ids from jsonb_array_elements(p -> 'items') i where i ->> 'id' is not null;
  n := cardinality(v_ids); v_told := coalesce((p ->> 'count')::integer, n);
  if n = 0 and (v_have > 0 or v_home = 'cars') then
    update app.feed_state set tried_at = now(), told = v_told, error = 'the list came back empty' where home = v_home;
    return jsonb_build_object('kept', v_have);
  end if;
  -- short: every car must be readable; of the other list up to 1 in 100 may be left out
  v_short := abs(v_told - n) * 100 > case when v_home = 'cars' then 0 else v_told end;
  if not v_short and n * 2 < v_have then
    -- a list of another size starts the wait again; a few items more or less do not
    v_new := s.held_items is null or abs(s.held_items - n) * 20 > s.held_items;
    if v_new or s.held_since > now() - make_interval(mins => app.setting_int('feed_hold_minutes')) then
      update app.feed_state set tried_at = now(), told = v_told, short = false, error = null, held_since = case when v_new then now() else s.held_since end, held_items = n where home = v_home;
      return jsonb_build_object('held', n, 'kept', v_have);
    end if;
  end if;

  if v_home = 'cars' then
    create temporary table if not exists feed_in (id text primary key, data jsonb, sort integer) on commit drop;
    truncate feed_in;
    insert into feed_in select distinct on (i.v ->> 'id') i.v ->> 'id', i.v, i.n from jsonb_array_elements(p -> 'items') with ordinality i(v, n) where i.v ->> 'id' is not null order by i.v ->> 'id', i.n;
    select count(*) filter (where f.id is null or f.gone_at is not null), count(*) filter (where f.gone_at is null and f.data - 'updated_at' <> x.data - 'updated_at') into a, c from feed_in x left join app.feed_car f on f.id = x.id;
    insert into app.feed_car as f (id, data, sort) select id, data, sort from feed_in
      on conflict (id) do update set data = excluded.data, sort = excluded.sort, gone_at = null, changed_at = case when f.gone_at is not null or f.data - 'updated_at' <> excluded.data - 'updated_at' then now() else f.changed_at end
      where f.gone_at is not null or (f.data, f.sort) is distinct from (excluded.data, excluded.sort);
    if not v_short then
      update app.feed_car f set gone_at = now() where f.gone_at is null and not exists (select 1 from feed_in x where x.id = f.id);
      get diagnostics r = row_count;
    end if;
    select count(*) into n from app.feed_car where gone_at is null;
  else
    -- only what is new or different is written; once a day each row is written again, so a town added here since is found for an item that has none
    with x as (select distinct on (x.id) x.id, x.kind, left(x.title, 160) as title, left(x.business, 160) as business, x.town, x.region, coalesce(x.country, 'CA') as country, x.lat::numeric(8,5) as lat, x.lng::numeric(8,5) as lng,
        x.price_cents, x.price_unit, coalesce(x.photos, '[]'::jsonb) as photos, x.url, coalesce(x.claimed, false) as claimed, x.updated_at
      from jsonb_to_recordset(p -> 'items') as x(id text, kind text, title text, business text, town text, region text, country text, lat numeric, lng numeric, price_cents bigint, price_unit text, photos jsonb, url text, claimed boolean, updated_at timestamptz)
      where x.kind in ('stay', 'boat', 'jet_ski', 'chauffeur') and x.url like 'https://%' order by x.id),
    d as (select x.*, f.id is null or f.hidden_at is not null as is_new,
        (f.kind, f.title, f.business, f.town, f.region, f.country, f.lat, f.lng, f.price_cents, f.price_unit, f.photos, f.url, f.claimed) is distinct from (x.kind, x.title, x.business, x.town, x.region, x.country, x.lat, x.lng, x.price_cents, x.price_unit, x.photos, x.url, x.claimed) as differs,
        case when (f.town, f.region, f.lat, f.lng) is not distinct from (x.town, x.region, x.lat, x.lng) then f.place_id end as place_was, concat_ws('|', x.region, x.town, x.lat, x.lng) as spot_key
      from x left join app.feed_item f on f.home = v_home and f.id = x.id
      where f.id is null or f.hidden_at is not null or f.seen_at < now() - interval '1 day' or f.updated_at <> x.updated_at
        or (f.kind, f.title, f.business, f.town, f.region, f.country, f.lat, f.lng, f.price_cents, f.price_unit, f.photos, f.url, f.claimed) is distinct from (x.kind, x.title, x.business, x.town, x.region, x.country, x.lat, x.lng, x.price_cents, x.price_unit, x.photos, x.url, x.claimed)),
    -- the town is looked up once for each spot, and only where the last answer does not hold
    spot as materialized (select z.spot_key, coalesce((select pl.id from app.place pl where pl.active and pl.region = z.region and lower(pl.name) = lower(z.town) limit 1),
          (select pl.id from app.place pl where pl.active and pl.lat between z.lat - 0.4 and z.lat + 0.4 and app.km_between(z.lat, z.lng, pl.lat, pl.lng) <= 40 order by app.km_between(z.lat, z.lng, pl.lat, pl.lng) limit 1)) as place_id
      from (select distinct on (spot_key) spot_key, town, region, lat, lng from d where place_was is null) z),
    w as (insert into app.feed_item (home, id, kind, title, business, town, region, country, lat, lng, place_id, price_cents, price_unit, photos, url, claimed, updated_at, seen_at, hidden_at)
      select v_home, d.id, d.kind, d.title, d.business, d.town, d.region, d.country, d.lat, d.lng,
        coalesce(d.place_was, z.place_id), d.price_cents, d.price_unit, d.photos, d.url, d.claimed, d.updated_at, now(), null
        from d left join spot z on d.place_was is null and z.spot_key = d.spot_key
      on conflict (home, id) do update set kind = excluded.kind, title = excluded.title, business = excluded.business, town = excluded.town, region = excluded.region, country = excluded.country, lat = excluded.lat, lng = excluded.lng, place_id = excluded.place_id,
        price_cents = excluded.price_cents, price_unit = excluded.price_unit, photos = excluded.photos, url = excluded.url, claimed = excluded.claimed, updated_at = excluded.updated_at, seen_at = excluded.seen_at, hidden_at = null)
    select count(*) filter (where is_new), count(*) filter (where not is_new and differs) into a, c from d;
    if not v_short then
      update app.feed_item f set hidden_at = now() where f.home = v_home and f.hidden_at is null and not exists (select 1 from unnest(v_ids) u(id) where u.id = f.id);
      get diagnostics r = row_count;
    end if;
    select count(*) into n from app.feed_item where home = v_home and hidden_at is null;
  end if;
  update app.feed_state set read_at = case when v_short then read_at else now() end, tried_at = now(), error = null, items = n, told = v_told, short = v_short, held_since = null, held_items = null,
    change_at = case when a + c + r > 0 then now() else change_at end, added = case when a + c + r > 0 then a else added end, changed = case when a + c + r > 0 then c else changed end, removed = case when a + c + r > 0 then r else removed end
    where home = v_home;
  return jsonb_build_object('shown', n, 'added', a, 'changed', c, 'hidden', r, 'short', v_short);
end $$;
create function app.api_feed_cars(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(data order by sort, id), '[]'::jsonb) from app.feed_car where gone_at is null $$;

-- ===== one thing, shown once =====
create function app.plain_words(p text) returns text language sql immutable set search_path = app, pg_temp as $$
  select btrim(regexp_replace(lower(coalesce(p, '')), '[^[:alnum:]]+', ' ', 'g')) $$;
alter table app.feed_item add column title_key text generated always as (app.plain_words(title)) stored, add column business_key text generated always as (app.plain_words(business)) stored;
select pg_temp.patch_fn('app.api_supply_items(jsonb)'::regprocedure, $a$  every as (select 0 as rank$a$, $b$  own as materialized (select s.kind, app.plain_words(s.title) as title_key, app.plain_words(s.business) as business_key, lower(s.town) as town from app.supply_own(null, 5000) s),
  every as (select 0 as rank$b$);
select pg_temp.patch_fn('app.api_supply_items(jsonb)'::regprocedure, $a$ where f.hidden_at is null)$a$, $b$ where f.hidden_at is null
      -- Ajar's own listing wins: the same kind, town and title, or the same business and title
      and not exists (select 1 from own o where o.title_key = f.title_key and o.kind = f.kind and o.town = lower(coalesce(f.town, pl.name)))
      and not exists (select 1 from own o where o.title_key = f.title_key and o.business_key = f.business_key))$b$);

-- ===== a member's car goes to CarmaCars.ca, once they agree =====
create table app.car_sent (
  listing_id uuid primary key references app.listing (id) on delete cascade,
  agreed_text text not null check (length(agreed_text) between 40 and 600), agreed_at timestamptz not null default now(),
  status text not null default 'waiting' check (status in ('waiting', 'received', 'in_review', 'live', 'closed')),
  tries integer not null default 0, refused integer not null default 0, next_at timestamptz not null default now(), sent_at timestamptz, checked_at timestamptz, error text);
create index car_sent_open on app.car_sent (status, next_at);
alter table app.car_sent enable row level security;
revoke all on app.car_sent from public, anon, authenticated, service_role;
select pg_temp.patch_fn('app.listing_mine_json(app.listing)'::regprocedure, $a$'review_reason', l.review_reason,$a$, $b$'review_reason', l.review_reason, 'is_car', app.is_car(l.category_id, l.title),
    'car', (select jsonb_build_object('status', x.status, 'agreed_at', x.agreed_at, 'can_undo', x.sent_at is null and x.tries = x.refused) from app.car_sent x where x.listing_id = l.id),$b$);

create function app.api_car_agree(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing;
begin
  select * into l from app.listing where id = app.uuid_of(p, 'id') and account_id = app.uuid_of(p, 'account_id') and status not in ('archived', 'rejected') for update;
  if l.id is null then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  if p ->> 'on' = 'false' then
    -- a try without an answer may have arrived; one the other site refused did not
    delete from app.car_sent where listing_id = l.id and sent_at is null and tries = refused;
    if exists (select 1 from app.car_sent where listing_id = l.id) then raise exception 'Your car is already on its way. Ask CarmaCars.ca to take it down.' using errcode = 'P0001'; end if;
    return app.listing_mine_json(l);
  end if;
  if not app.is_car(l.category_id, l.title) then raise exception 'Only a car goes to CarmaCars.ca. Publish this one here.' using errcode = 'P0001'; end if;
  if l.place_id is null then raise exception 'Choose a pickup area first, so CarmaCars.ca knows where the car is.' using errcode = 'P0001'; end if;
  if not exists (select 1 from app.account where id = l.account_id and email_verified_at is not null and suspended_at is null and deleted_at is null) then raise exception 'Confirm your email first, so CarmaCars.ca can reach you.' using errcode = 'P0001'; end if;
  insert into app.car_sent (listing_id, agreed_text) values (l.id, p ->> 'text') on conflict (listing_id) do nothing;
  return app.listing_mine_json(l);
end $$;
-- what the sending job does next. A try is counted before it is made, so a run that stops half way waits its turn like a failed one.
create function app.api_cars_due(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with due as (select x.listing_id from app.car_sent x join app.listing l on l.id = x.listing_id join app.account a on a.id = l.account_id
      where x.status = 'waiting' and x.next_at <= now() and l.status not in ('archived', 'rejected') and app.is_car(l.category_id, l.title) and a.suspended_at is null and a.deleted_at is null
      order by x.next_at limit 20 for update of x skip locked),
  took as (update app.car_sent x set tries = x.tries + 1, next_at = now() + least(interval '5 minutes' * (2 ^ least(x.tries, 7)), interval '6 hours') from due where x.listing_id = due.listing_id returning x.*)
  select jsonb_build_object(
    'send', (select coalesce(jsonb_agg(jsonb_build_object('ref', l.id, 'title', l.title, 'town', pl.name, 'note', btrim(case when l.price_day_cents is not null then 'Price asked: $' || round(l.price_day_cents / 100.0, 2) || ' a day. ' else '' end || left(l.description, 900)),
        'owner', jsonb_build_object('name', a.name, 'email', a.email, 'phone', a.phone), 'agreed_text', t.agreed_text, 'agreed_at', t.agreed_at)), '[]'::jsonb)
      from took t join app.listing l on l.id = t.listing_id join app.account a on a.id = l.account_id left join app.place pl on pl.id = l.place_id),
    'check', (select coalesce(jsonb_agg(c.listing_id), '[]'::jsonb) from (select listing_id from app.car_sent where status in ('received', 'in_review', 'live') and coalesce(checked_at, sent_at) < now() - interval '15 minutes' order by checked_at nulls first limit 50) c)) $$;
create function app.api_car_result(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  with u as (update app.car_sent set status = coalesce(p ->> 'status', status), sent_at = case when p ->> 'status' is null then sent_at else coalesce(sent_at, now()) end, checked_at = now(), error = left(p ->> 'error', 200), refused = refused + case when p ->> 'error' ~ '^answered 4' then 1 else 0 end
    where listing_id = app.uuid_of(p, 'ref') returning 1) select jsonb_build_object('n', (select count(*) from u)) $$;

-- ===== someone is told =====
-- each cause has its own code and one fixed sentence: the health job opens one alert for it and closes it when the cause is gone
create function app.feed_problems() returns table (code text, detail text) language sql stable security definer set search_path = app, pg_temp as $$
  with s as (select f.*, case f.home when 'cars' then 'The car list from CarmaCars.ca' else 'The list from Boook.ca' end as name, app.setting_int(case f.home when 'cars' then 'feed_late_cars_minutes' else 'feed_late_boook_minutes' end) as late
    from app.feed_state f where f.home = 'cars' or app.setting_bool('boook_feed_on'))
  select 'feed_' || home || '_held', name || ' fell to under half. The last good list stays on the site until the shorter one has stayed the same for a while.' from s where held_since is not null
  union all select 'feed_' || home || '_short', name || ' has items this site cannot read, so it shows fewer than the list says it has.' from s where held_since is null and short
  union all select 'feed_' || home || '_late', name || ' has had no good read for more than ' || late || ' minutes. The last good list stays on the site.' from s where held_since is null and not short and coalesce(read_at, since) < now() - make_interval(mins => late)
  union all select 'cars_unsent', 'A car a member asked us to send to CarmaCars.ca is not there after several tries.' where exists (select 1 from app.car_sent x join app.listing l on l.id = x.listing_id join app.account a on a.id = l.account_id
    where x.status = 'waiting' and x.tries >= 4 and l.status not in ('archived', 'rejected') and app.is_car(l.category_id, l.title) and a.suspended_at is null and a.deleted_at is null) $$;
select pg_temp.patch_fn('app.api_tick_health(jsonb)'::regprocedure, $a$  for r in insert into app.health_problem$a$, $b$  insert into now_wrong select code, detail from app.feed_problems();
  for r in insert into app.health_problem$b$);
select pg_temp.patch_fn('app.d_site_health(jsonb)'::regprocedure, $a$    'schema', (select$a$, $b$    'feeds', (select jsonb_agg(jsonb_build_object('home', home, 'on', home = 'cars' or app.setting_bool('boook_feed_on'), 'read_at', read_at, 'items', items, 'told', told, 'change_at', change_at, 'added', added, 'changed', changed, 'removed', removed, 'error', error) order by home desc) from app.feed_state),
    'schema', (select$b$);

insert into app.api_allow (name) values ('feed_cars'), ('car_agree'), ('cars_due'), ('car_result');
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('api_feed_cars', 'plain_words', 'api_car_agree', 'api_cars_due', 'api_car_result', 'feed_problems') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text ~ '^app\.api_' then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end $$;
update app.schema_marker set version = 151, applied_at = now();
