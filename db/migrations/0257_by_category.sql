-- 0257 rent by kind (REQ-053, platform REQ-148): a renter picks a kind ("Drill", "Party tent") and days, and we pick the item with the
-- lowest price a day near them. The kinds are those the marketplace already tells apart (app.title_facts), so its list, its filters and
-- the pick agree. Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_by_category.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the kinds, in the order renters see them; `fact` is the kind of app.title_facts
create function app.pick_kinds() returns table (code text, label text, line text, cats text, fact text, n integer) language sql immutable set search_path = app, pg_temp as $$
  values ('drill', 'Drill', 'For holes and screws', 'tools', 'Drills', 1), ('saw', 'Saw', 'For wood, tile or trees', 'tools', 'Saws', 2), ('ladder', 'Ladder', 'To reach higher', 'tools', 'Ladders', 3),
    ('pressure_washer', 'Pressure washer', 'For decks and driveways', 'tools,home-garden', 'Pressure washers', 4), ('floor_cleaner', 'Carpet cleaner', 'For carpets and floors', 'home-garden', 'Carpet and floor cleaners', 5),
    ('generator', 'Generator', 'Power anywhere', 'equipment-hire', 'Generators and power', 6), ('trailer', 'Trailer', 'To move big things', 'vehicles-trailers', 'Trailers', 7),
    ('party_tent', 'Party tent', 'Shade for guests', 'party-events', 'Tents and canopies', 8), ('chairs', 'Chairs', 'Priced for each chair', 'party-events', 'Chairs and benches', 9), ('bouncy_castle', 'Bouncy castle', 'For a birthday', 'party-events', 'Bouncy castles', 10),
    ('speaker', 'Speaker', 'Music and speeches', 'cameras-electronics', 'Speakers and sound', 11), ('projector', 'Projector or screen', 'Movies and slides', 'cameras-electronics', 'Projectors and screens', 12), ('camera', 'Camera', 'Photo and video', 'cameras-electronics', 'Cameras', 13),
    ('camping_tent', 'Camping tent', 'For a night outside', 'outdoor-camping', 'Tents', 14), ('bike', 'Bike', 'For a day out', 'sports', 'Bikes', 15) $$;
-- What a row of the marketplace costs a day: a weekend is two, a week seven. By the hour or for one fixed sum is no price a day.
create function app.pick_day_cents(r jsonb) returns integer language sql immutable set search_path = app, pg_temp as $$
  select case r ->> 'unit' when 'day' then (r ->> 'price')::integer when 'weekend' then round((r ->> 'price')::numeric / 2)::integer when 'week' then round((r ->> 'price')::numeric / 7)::integer end $$;

-- The pick, a row of the marketplace with `day_cents`, or null. p = {kind, place | lat and lng, start, end, account_id}. A member's listing
-- counts only when it is free on the days; a shop keeps no calendar here. Within 100 km.
create function app.pick_item(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare k record; q jsonb; v jsonb;
begin
  select * into k from app.pick_kinds() where code = p ->> 'kind';
  if k.code is null then return null; end if;
  q := jsonb_strip_nulls(jsonb_build_object('place', p -> 'place', 'lat', p -> 'lat', 'lng', p -> 'lng', 'account_id', p -> 'account_id', 'km', 100, 'per', 24, 'sort', 'price_asc', 'category', k.cats, 'attrs', jsonb_build_object('kind', k.fact)));
  select r || jsonb_build_object('day_cents', app.pick_day_cents(r)) into v from (
    select jsonb_array_elements(app.api_feed(q || '{"src": "shop"}') -> 'rows') r
    union all select jsonb_array_elements(app.api_feed(q || '{"src": "listing"}' || jsonb_strip_nulls(jsonb_build_object('start', p -> 'start', 'end', p -> 'end'))) -> 'rows')) x
   where app.pick_day_cents(r) > 0 order by app.pick_day_cents(r), r ->> 'src' <> 'listing', (r ->> 'km')::numeric, r ->> 'id' limit 1;
  return v;
end $$;
create function app.api_pick(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare s date; e date; v_today date := (now() at time zone 'America/Toronto')::date;
begin
  begin s := (p ->> 'start')::date; e := coalesce(nullif(p ->> 'end', '')::date, s); exception when others then s := null; end;
  if s is null or s < v_today or e < s or e - s > 91 then raise exception 'Choose a first day from today on, and a last day that is not before it.' using errcode = 'P0001'; end if;
  return app.pick_item(p || jsonb_build_object('start', s, 'end', e));
end $$;
-- The kinds as tiles (kit src/by-category/model.ts): the price is the one the pick starts from, around a town or Toronto. One read for all
-- of them; the marketplace itself is asked only for the pick.
create function app.api_kinds(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with at as (select coalesce((p ->> 'lat')::float8, x.lat, u.lat, 43.6532)::float8 lat, coalesce((p ->> 'lng')::float8, x.lng, u.lng, -79.3832)::float8 lng from (select 1) o left join app.place x on x.id = p ->> 'place' left join app.place u on u.id = x.parent_id),
  k as (select *, string_to_array(cats, ',') cat, 'kind:' || fact f from app.pick_kinds()),
  near as materialized (select b.id from at, app.source_business b join app.account a on a.id = b.account_id join app.place pl on pl.id = b.place_id
    where b.listed and b.opted_out_at is null and b.stock_n > 0 and a.suspended_at is null and a.deleted_at is null and app.feed_km(at.lat, at.lng, coalesce(b.lat, pl.lat), coalesce(b.lng, pl.lng)) <= 100),
  priced as (
    select i.category_id c, i.facts, i.rate_cents r from near join app.source_item i on i.business_id = near.id
      where i.ref is not null and i.gone_at is null and coalesce(i.price_day_cents, i.price_weekend_cents, i.price_week_cents) > 0 and i.category_id = any (array(select unnest(cat) from k))
    union all select l.category_id, l.facts, app.to_base(l.price_day_cents, app.listing_currency(l))::integer from at, app.listing l join app.account a on a.id = l.account_id join app.place pl on pl.id = l.place_id left join app.place u on u.id = pl.parent_id
      where l.status = 'published' and l.slug is not null and l.sale_mode <> 'sell' and l.rent_mode <> 'hourly' and l.price_day_cents > 0 and a.suspended_at is null and a.deleted_at is null and l.category_id = any (array(select unnest(cat) from k))
        and app.feed_km(at.lat, at.lng, coalesce(pl.lat, u.lat), coalesce(pl.lng, u.lng)) <= 100)
  select jsonb_agg(jsonb_build_object('code', k.code, 'label', k.label, 'line', k.line, 'open', m.r is not null, 'from_cents', m.r, 'per', 'a day', 'href', '/pick?kind=' || k.code) order by k.n)
    from k left join lateral (select min(x.r) r from priced x where x.c = any (k.cat) and k.f = any (x.facts)) m on true $$;

-- ---------------------------------------------------------------- the next one is like the first
-- A request is passed on inside its kind: a drill to another drill, never to a ladder because both are tools. And a shop's price counts
-- as a listing's does: a dearer one only after the renter says yes.
alter table app.ask_chain add column pick text;
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, 'insert into app.ask_chain (chain_id, renter_id) values (v.id, r.id);',
  'insert into app.ask_chain (chain_id, renter_id, base_cents, pick) values (v.id, r.id, case when i.price_day_cents is not null or i.price_weekend_cents is not null or i.price_week_cents is not null then i.rate_cents end, (select k.code from app.pick_kinds() k where k.code = p ->> ''pick'' and i.category_id = any (string_to_array(k.cats, '','')) and ''kind:'' || k.fact = any (i.facts)));');
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, $o$', which has not joined Ajar. Help the renter'$o$, $n$', which has not joined Ajar. ' || coalesce((select 'Any ' || lower(k.label) || ' at that price is fine. ' from app.ask_chain c join app.pick_kinds() k on k.code = c.pick where c.chain_id = v.id), '') || 'Help the renter'$n$);
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, 'v_ask boolean;', 'v_ask boolean; v_kind text;');
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, 'v_found := false; v_ask := false;', $n$v_found := false; v_ask := false;
    v_kind := (select 'kind:' || app.main_kind(coalesce(l.facts, i.facts)) from app.item_ask a0 left join app.listing l on l.id = a0.listing_id left join app.source_item i on i.id = a0.item_id where a0.chain_id = c.chain_id and a0.hop = 0);$n$);
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, 'and l.category_id = c.category_id and l.sale_mode', 'and l.category_id = c.category_id and (v_kind is null or v_kind = any (l.facts)) and l.sale_mode');

-- ---------------------------------------------------------------- a kind always has something to rent, or Support hears
-- One To do while a kind has nothing around Toronto, never a second while one is open; it closes by itself.
create function app.pick_watch() returns integer language plpgsql security definer set search_path = app, pg_temp as $$
declare x jsonb; n integer := 0; c integer; v_ref text;
begin
  for x in select e from jsonb_array_elements(app.api_kinds('{}')) e loop
    v_ref := 'kind-empty:' || (x ->> 'code');
    if (x ->> 'open')::boolean then
      update app.todo set done_at = now() where subject = v_ref and done_at is null;
    elsif not exists (select from app.todo where subject = v_ref and (done_at is null or created_at > now() - interval '30 days')) then
      insert into app.todo (title, priority, source, kind, role, url, subject)
      values ('Nothing to rent under "' || (x ->> 'label') || '" within 100 km of Toronto. Find one with a price, the page says so until then', 3, 'supply', 'kind_empty', 'support', '/staff/sourcing', v_ref) on conflict do nothing;
      get diagnostics c = row_count; n := n + c;
    end if;
  end loop;
  return n;
end $$;

insert into app.api_allow (name) values ('pick'), ('kinds');
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('pick_kinds', 'pick_day_cents', 'pick_item', 'api_pick', 'api_kinds', 'pick_watch') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
update app.schema_marker set version = 257, applied_at = now();
