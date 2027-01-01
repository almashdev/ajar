-- 0257 rent by kind (REQ-053, platform REQ-148): a renter picks a kind ("Drill", "Party tent") and days, and we pick the item with the
-- lowest price a day near them. The kinds are those the marketplace already tells apart (app.title_facts), so its list, its filters and
-- the pick agree. Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzz_by_category.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the kinds, in the order renters see them; `fact` is the kind of app.title_facts, and `word` is what the title must say
create function app.pick_kinds() returns table (code text, label text, line text, cats text, fact text, n integer, word text) language sql immutable set search_path = app, pg_temp as $$
  values ('drill', 'Drill', 'For holes and screws', 'tools', 'Drills', 1, 'drills?|perceuses?'), ('saw', 'Saw', 'For wood, tile or trees', 'tools', 'Saws', 2, '(chain ?)?saws?|scies?'), ('ladder', 'Ladder', 'To reach higher', 'tools', 'Ladders', 3, '(step ?)?ladders?|[eé]chelles?|escabeaux?'),
    ('pressure_washer', 'Pressure washer', 'For decks and driveways', 'tools,home-garden', 'Pressure washers', 4, '(pressure|power) washers?|laveuses? [àa] pression'), ('floor_cleaner', 'Carpet cleaner', 'For carpets and floors', 'home-garden', 'Carpet and floor cleaners', 5, 'cleaners?|scrubbers?|polishers?|extractors?|shampooers?'),
    ('generator', 'Generator', 'Power anywhere', 'equipment-hire', 'Generators and power', 6, 'generators?|g[eé]n[eé]ratrices?'), ('trailer', 'Trailer', 'To move big things', 'vehicles-trailers', 'Trailers', 7, 'trailers?|remorques?'),
    ('party_tent', 'Party tent', 'Shade for guests', 'party-events', 'Tents and canopies', 8, 'tents?|tentes?|chapiteaux?|marquees?|canop(y|ies)|gazebos?|pagodas?'), ('chairs', 'Chairs', 'Priced for each chair', 'party-events', 'Chairs and benches', 9, 'chairs?|chaises?|chiavari'), ('bouncy_castle', 'Bouncy castle', 'For a birthday', 'party-events', 'Bouncy castles', 10, 'bounc(y|e|ers?)|castles?|ch[aâ]teaux?'),
    ('speaker', 'Speaker', 'Music and speeches', 'cameras-electronics', 'Speakers and sound', 11, 'speakers?|haut-?parleurs?|(pa|sound) systems?'), ('projector', 'Projector or screen', 'Movies and slides', 'cameras-electronics', 'Projectors and screens', 12, 'projectors?|projecteurs?|screens?|[eé]crans?'), ('camera', 'Camera', 'Photo and video', 'cameras-electronics', 'Cameras', 13, 'cameras?|camcorders?|dslrs?|mirrorless'),
    ('camping_tent', 'Camping tent', 'For a night outside', 'outdoor-camping', 'Tents', 14, 'tents?|tentes?'), ('bike', 'Bike', 'For a day out', 'sports', 'Bikes', 15, 'bikes?|bicycles?|v[eé]los?|tandems?') $$;
-- Is a title the thing itself? "Drill bit set", "Battery for camera" and "Chair cover" are parts for it, and a part is always cheaper.
-- What comes after "with", "and" or a comma is an extra, never the thing.
create function app.pick_fits(p_word text, p_title text) returns boolean language sql immutable parallel safe as $$
  select h ~* ('\m(' || p_word || ')\M') and h !~* ('\m(' || p_word || ')\M.*' || a) and h !~* (a || '.*\m(for|pour|to fit)\M')
    from (select regexp_replace(p_title, '(,|\(| [-+&/] |\m(with|w/|includ\w*|and|avec|et)(\M| )).*$', '', 'i') as h,
      '\m(bits?|blades?|chains?|covers?|weights?|stands?|batter(y|ies)|chargers?|racks?|locks?|hitch(es)?|stabili[sz]ers?|levell?ers?|legs?|pegs?|poles?|stakes?|straps?|cases?|bags?|adapt[eo]rs?|cables?|cords?|mounts?|brackets?|side ?walls?|walls?|helmets?|cushions?|pads?|sash(es)?|hoses?|nozzles?|wands?|tips?|lens(es)?|filters?|tripods?|horses?|guides?|jacks?|blowers?|heaters?|lights?|lighting|fans?|floor(s|ing)?|carts?|doll(y|ies)|carriers?|seats?|pumps?|parts?|accessor(y|ies)|attachments?|kit for|remotes?|solutions?|detergents?|shampoos?|chemicals?|delivery|set ?up)\M' as a) x $$;
-- Everything of a kind (or of every kind) with a price a day within 100 km of a point: one read for the tiles and for the pick, so both
-- say the same price. A weekend is two days, a week seven; by the hour or for one fixed sum is no price a day.
create function app.pick_rows(p_lat float8, p_lng float8, p_code text default null, p_me uuid default null) returns table (code text, src text, id uuid, km float8, cents integer) language sql stable security definer set search_path = app, pg_temp as $$
  with k as materialized (select x.code, x.word, c.cat, 'kind:' || x.fact as f from app.pick_kinds() x cross join unnest(string_to_array(x.cats, ',')) c(cat) join app.category g on g.id = c.cat and g.active where p_code is null or x.code = p_code),
  near as materialized (select b.id, b.km from (select b.id, app.feed_km(p_lat, p_lng, coalesce(b.lat, pl.lat), coalesce(b.lng, pl.lng)) as km from app.source_business b join app.account a on a.id = b.account_id join app.place pl on pl.id = b.place_id
    where b.listed and b.opted_out_at is null and b.stock_n > 0 and a.suspended_at is null and a.deleted_at is null and (p_me is null or (b.account_id <> p_me and not app.members_blocked(p_me, b.account_id)))) b where b.km <= 100)
  select k.code, 'shop', i.id, near.km, i.rate_cents from near join app.source_item i on i.business_id = near.id join k on k.cat = i.category_id and k.f = any (i.facts)
   where i.ref is not null and i.gone_at is null and not i.loose and coalesce(i.price_day_cents, i.price_weekend_cents, i.price_week_cents) > 0 and i.rate_cents > 0 and app.pick_fits(k.word, i.title)
     and not exists (select 1 from app.listing l where l.id = i.listing_id and l.status = 'published')
  union all
  select k.code, 'listing', l.id, l.km, l.cents from (select l.id, l.title, l.facts, l.category_id, app.feed_km(p_lat, p_lng, coalesce(pl.lat, u.lat), coalesce(pl.lng, u.lng)) as km, app.to_base(l.price_day_cents, app.listing_currency(l))::integer as cents
      from app.listing l join app.account a on a.id = l.account_id join app.place pl on pl.id = l.place_id left join app.place u on u.id = pl.parent_id
     where l.status = 'published' and l.slug is not null and l.sale_mode <> 'sell' and l.rent_mode <> 'hourly' and l.price_day_cents > 0 and a.suspended_at is null and a.deleted_at is null
       and (p_me is null or (l.account_id <> p_me and not app.members_blocked(p_me, l.account_id)))) l join k on k.cat = l.category_id and k.f = any (l.facts)
   where l.km <= 100 and app.pick_fits(k.word, l.title) $$;
-- The middle of the search: the point given, else the town, else the area it belongs to, else Toronto.
create function app.pick_at(p jsonb, out lat float8, out lng float8) language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((p ->> 'lat')::float8, x.lat, u.lat, 43.6532)::float8, coalesce((p ->> 'lng')::float8, x.lng, u.lng, -79.3832)::float8 from (select 1) o left join app.place x on x.id = p ->> 'place' left join app.place u on u.id = x.parent_id $$;

-- The pick: {src, id, title, url, day_cents, km}, or null. p = {kind, place | lat and lng, start, end, account_id}. A member's listing
-- counts only when it is free on the days; a shop keeps no calendar here.
create function app.pick_item(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('src', r.src, 'id', r.id, 'title', coalesce(l.title, i.title), 'url', case r.src when 'listing' then '/listing/' || l.slug else '/request/' || r.id end, 'day_cents', r.cents, 'km', round(r.km::numeric))
    from app.pick_at(p) c cross join lateral app.pick_rows(c.lat, c.lng, coalesce(p ->> 'kind', ''), app.uuid_of(p, 'account_id')) r
    left join app.listing l on r.src = 'listing' and l.id = r.id left join app.source_item i on r.src = 'shop' and i.id = r.id
   where r.src = 'shop' or ((l.available_from is null or l.available_from <= (p ->> 'start')::date) and l.min_days <= (p ->> 'end')::date - (p ->> 'start')::date + 1
     and not app.is_closed(l, (p ->> 'start')::date) and not app.is_closed(l, (p ->> 'end')::date) and app.units_free(l, (p ->> 'start')::date, (p ->> 'end')::date) >= 1)
   order by r.cents, r.src <> 'listing', r.km, r.id limit 1 $$;
create function app.api_pick(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare s date; e date; v_today date := (now() at time zone 'America/Toronto')::date;
begin
  begin s := (p ->> 'start')::date; e := coalesce(nullif(p ->> 'end', '')::date, s); exception when others then s := null; end;
  if s is null or s < v_today or e < s or e - s > 91 then raise exception 'Choose a first day from today on, and a last day that is not before it.' using errcode = 'P0001'; end if;
  return app.pick_item(p || jsonb_build_object('start', s, 'end', e));
end $$;
-- The kinds as tiles (kit src/by-category/model.ts): the price is the one the pick starts from, around a town or Toronto.
create function app.api_kinds(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_agg(jsonb_build_object('code', k.code, 'label', k.label, 'line', k.line, 'open', m.r is not null, 'from_cents', m.r, 'per', 'a day', 'href', '/pick?kind=' || k.code) order by k.n)
    from app.pick_kinds() k left join (select r.code, min(r.cents) r from app.pick_at(p) c cross join lateral app.pick_rows(c.lat, c.lng) r group by 1) m on m.code = k.code $$;

-- ---------------------------------------------------------------- the next one is like the first
-- A request is passed on inside its kind: a drill to another drill, never to a ladder because both are tools. And a shop's price counts
-- as a listing's does: a dearer one only after the renter says yes.
alter table app.ask_chain add column pick text;
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, 'insert into app.ask_chain (chain_id, renter_id) values (v.id, r.id);',
  'insert into app.ask_chain (chain_id, renter_id, base_cents, pick) values (v.id, r.id, case when i.price_day_cents is not null or i.price_weekend_cents is not null or i.price_week_cents is not null then i.rate_cents end, (select k.code from app.pick_kinds() k where k.code = p ->> ''pick'' and i.category_id = any (string_to_array(k.cats, '','')) and ''kind:'' || k.fact = any (i.facts)));');
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, $o$', which has not joined Ajar. Help the renter'$o$, $n$', which has not joined Ajar. ' || coalesce((select 'Any ' || lower(k.label) || ' at that price is fine. ' from app.ask_chain c join app.pick_kinds() k on k.code = c.pick where c.chain_id = v.id), '') || 'Help the renter'$n$);
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, 'v_ask boolean;', 'v_ask boolean; v_kind text;');
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, 'v_found := false; v_ask := false;', $n$v_found := false; v_ask := false;
    v_kind := (select 'kind:' || coalesce((select k.fact from app.pick_kinds() k where k.code = ch.pick), app.main_kind(coalesce(l.facts, i.facts))) from app.item_ask a0 left join app.listing l on l.id = a0.listing_id left join app.source_item i on i.id = a0.item_id where a0.chain_id = c.chain_id and a0.hop = 0);$n$);
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, 'and l.category_id = c.category_id and l.sale_mode', 'and l.category_id = c.category_id and (v_kind is null or v_kind = any (l.facts)) and (ch.pick is null or app.pick_fits((select k.word from app.pick_kinds() k where k.code = ch.pick), l.title)) and l.sale_mode');
select pg_temp.patch_fn('app.item_ask_chase(timestamptz)'::regprocedure, 'where i.category_id = c.category_id and i.ref is null', 'where i.category_id = c.category_id and (v_kind is null or v_kind = any (i.facts)) and i.ref is null');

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
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname in ('pick_kinds', 'pick_fits', 'pick_rows', 'pick_at', 'pick_item', 'api_pick', 'api_kinds', 'pick_watch') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
update app.schema_marker set version = 257, applied_at = now();
