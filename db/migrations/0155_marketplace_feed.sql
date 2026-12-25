-- 0155 REQ-031: the marketplace feed. One list over members' listings, the real items of rental shops, the CarmaCars.ca cars
-- and the stays, boats and drivers of Boook.ca, nearest first and mixed, so no shop fills a screen. Reads only.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
-- "Tell us what you need" takes every town a visitor can choose, also one that has rental shops and no members yet
select pg_temp.patch_fn('app.api_wanted_create(jsonb)'::regprocedure, 'where id = v_place and active)', 'where id = v_place and (active or shop_town))');

-- what an item costs for a day, for sorting and filtering, never shown; and a name that only says a kind of thing
-- ("Construction heaters") with no price: it stands after the real items
alter table app.source_item
  add column rate_cents integer generated always as (coalesce(price_day_cents, round(price_weekend_cents / 2.0)::integer, round(price_week_cents / 7.0)::integer, price_flat_cents)) stored,
  add column loose boolean generated always as (price_day_cents is null and price_weekend_cents is null and price_week_cents is null and price_flat_cents is null
    and title !~ '[0-9"]' and title ~* '^([[:alpha:]''&/-]+,? ){0,3}[[:alpha:]-]+[^s]s$') stored;
comment on column app.source_item.rate_cents is 'The price of a day in cents for sorting and filtering: a weekend is two days, a week seven. Never shown';
comment on column app.source_item.loose is 'The name only says a kind of thing and there is no price: shown after the real items';
-- everything the feed needs to choose items, so 40,000 items around a city are counted without opening their rows
create index source_item_feed on app.source_item (business_id, loose, (rate_cents is null), seq, id) include (category_id, rate_cents, listing_id) where ref is not null and gone_at is null;

alter table app.feed_item add column words tsvector generated always as (to_tsvector('english'::regconfig, title || ' ' || business || ' ' || coalesce(town, '') || ' ' ||
  case kind when 'stay' then 'stay' when 'boat' then 'boat' when 'jet_ski' then 'jet ski sea doo' else 'chauffeur driver limo' end)) stored;
create index feed_item_words on app.feed_item using gin (words) where hidden_at is null;

create function app.feed_km(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision) returns double precision language sql immutable parallel safe as $$
  select 12742 * asin(least(1, sqrt(power(sin(radians(b_lat - a_lat) / 2), 2) + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2)))) $$;

-- The order of the default feed. Each seller's first item stands at its distance, and each further item of that seller
-- 4 km farther, so sellers take turns and a near shop still comes first. Without a price an item stands 10 km farther. Once the
-- nearer shop items are shown, every second card is a member's listing, every fourth from Boook.ca, every sixth a car. How far it looks: what the visitor chose, else 100 km, then 400, then everywhere when little is found.
-- The statement is built for what is asked, so each question gets its own plan; every value is a parameter.
create function app.api_feed(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp set jit = off set work_mem = '32MB' as $$
declare
  v_per integer := least(greatest(coalesce((p ->> 'per')::integer, 24), 1), 48); v_off integer := (least(greatest(coalesce((p ->> 'page')::integer, 1), 1), 60) - 1) * least(greatest(coalesce((p ->> 'per')::integer, 24), 1), 48);
  v_place text := nullif(p ->> 'place', ''); v_lat float8 := (p ->> 'lat')::float8; v_lng float8 := (p ->> 'lng')::float8;
  v_cats text[] := string_to_array(nullif(p ->> 'category', ''), ','); v_src text := nullif(p ->> 'src', ''); v_sort text := coalesce(nullif(p ->> 'sort', ''), 'near');
  v_min integer := (p ->> 'min')::integer; v_max integer := (p ->> 'max')::integer; v_attrs jsonb := case when jsonb_typeof(p -> 'attrs') = 'object' and p -> 'attrs' <> '{}'::jsonb then p -> 'attrs' end;
  v_text text := nullif(btrim(left(coalesce(p ->> 'q', ''), 80)), ''); v_q tsquery; v_like text; v_named uuid[] := '{}'; v_me uuid := app.uuid_of(p, 'account_id'); v_blocked uuid[] := '{}'; v_routed text[]; v_active text[];
  v_km float8[]; k float8; r float8; v_nr float8[]; v_from text[] := '{}'; v_cand text; v_cols constant text := '(src, id, seller, cat, place_id, km, rate, loose, seq, at)'; v_items text := ''; v_price text; v_order text; v_sql text; v_count jsonb; v_rows jsonb; v_total integer := 0; v_need integer; v_empty jsonb := '{"rows": [], "more": false, "total": 0, "over": false, "cats": []}';
begin
  if v_sort not in ('near', 'price_asc', 'price_desc', 'new') then v_sort := 'near'; end if;
  v_need := v_off + v_per;
  if v_text is not null then
    -- "party tent rental near me" is about a party tent
    v_like := '%' || replace(replace(replace(v_text, '\', ''), '%', ''), '_', '') || '%';
    v_text := nullif(btrim(regexp_replace(v_text, '\m(for rent|to rent|rentals?|renting|rent|hire|near me|nearby)\M', ' ', 'gi')), '');
  end if;
  -- only "rentals" was asked: that is everything
  if v_text is not null then
    v_q := websearch_to_tsquery('english', v_text);
    if numnode(v_q) = 0 then return v_empty; end if;
    if length(v_text) >= 3 then v_named := array(select id from app.source_business where listed and stock_n > 0 and name ilike v_like); end if;
  end if;
  -- the middle of the feed: the point given, else the town, else its shops, else the area it belongs to, else Toronto
  if v_place is not null then
    select coalesce(v_lat, x.lat, u.lat), coalesce(v_lng, x.lng, u.lng) into v_lat, v_lng from app.place x left join app.place u on u.id = x.parent_id where x.id = v_place;
    if v_lat is null or v_lng is null then select avg(lat), avg(lng) into v_lat, v_lng from app.source_business where place_id = v_place and listed; end if;
  end if;
  if v_lat is null or v_lng is null then v_lat := 43.6532; v_lng := -79.3832; end if;
  if v_me is not null then v_blocked := array(select case when blocker_id = v_me then blocked_id else blocker_id end from app.member_block where v_me in (blocker_id, blocked_id)); end if;
  v_routed := array(select category_id from app.region_route where region = 'gta');
  v_active := array(select id from app.category where active);
  v_km := case when p ->> 'km' is not null then array[least(greatest((p ->> 'km')::float8, 1), 20100)] when v_src = 'car' then array[20100] else array[100, 400, 20100] end;
  v_price := case when v_min is not null then ' and %1$s >= $6' else '' end || case when v_max is not null then ' and %1$s <= $7' else '' end;

  -- members' listings: the place of a listing is its town, never its address
  if coalesce(v_src, 'listing') = 'listing' then
    v_from := v_from || ($q$select 'listing', l.id::text, l.account_id::text, l.category_id, l.place_id, l.km, l.rate, false, 0, l.published_at from (
      select l.id, l.account_id, l.category_id, l.place_id, l.published_at, case when l.place_id = $3 then 0 else app.feed_km($1, $2, coalesce(pl.lat, u.lat), coalesce(pl.lng, u.lng)) end as km,
          app.to_base(case when l.rent_mode = 'hourly' then coalesce(l.price_hour_cents, l.price_day_cents) else l.price_day_cents end, app.listing_currency(l)) as rate
        from app.listing l join app.account a on a.id = l.account_id join app.place pl on pl.id = l.place_id left join app.place u on u.id = pl.parent_id
       where l.status = 'published' and l.slug is not null and l.sale_mode <> 'sell' and a.suspended_at is null and a.deleted_at is null and l.account_id <> all ($9) and l.category_id = any ($8)$q$
      || case when v_q is not null then $q$ and (to_tsvector('english', l.title) @@ $5 or l.title ilike $10 or l.description ilike $10)$q$ else '' end
      || case when v_attrs is not null then $q$ and not exists (select 1 from jsonb_each_text($13) f where not exists (select 1 from app.listing_attribute la join app.category_attribute ca on ca.id = la.attribute_id
          where la.listing_id = l.id and ca.key = f.key and ca.category_id = l.category_id and la.value = f.value))$q$ else '' end
      || $q$) l where (l.km <= $4 or (l.km is null and $4 >= 100))$q$ || format(v_price, 'l.rate'));
  end if;
  if v_attrs is null then
    -- shops: one branch of a chain, the nearest; what a shop rents comes from its own website (ref); boats in the GTA go to Boook.ca
    if coalesce(v_src, 'shop') = 'shop' then
      v_items := $q$ i.ref is not null and i.gone_at is null and i.category_id = any ($8) and not (sh.gta and i.category_id = any ($12)) and (i.listing_id is null or not exists (select 1 from app.listing l where l.id = i.listing_id and l.status = 'published'))$q$ || format(v_price, 'i.rate_cents');
      v_from := v_from || ($q$select 'shop', i.id::text, i.business_id::text, i.category_id, sh.place_id, sh.km, i.rate_cents::bigint, i.loose, i.seq, /*at*/ from sh $q$
        || case when v_q is null then $q$/*lateral*/$q$ else $q$ join (select * from app.source_item where words @@ $5 and ref is not null and gone_at is null union select x.* from app.source_item x where x.business_id = any ($11) and x.ref is not null) i on i.business_id = sh.id where $q$ || v_items end);
    end if;
    if coalesce(v_src, 'car') = 'car' and 'vehicles-trailers' = any (v_active) then
      v_from := v_from || ($q$select 'car', c.id, 'car', 'vehicles-trailers', c.place_id, c.km, c.rate, false, c.sort, c.first_seen_at from (
        select f.id, f.sort + case when coalesce(f.data ->> 'photo', '/') like '/%' then 100000 else 0 end as sort, f.first_seen_at, coalesce(pl.id, 'toronto') as place_id, case when coalesce(pl.id, 'toronto') = $3 then 0 else app.feed_km($1, $2, coalesce(pl.lat, 43.6532), coalesce(pl.lng, -79.3832)) end as km, round((f.data ->> 'daily_cad')::numeric * 100)::bigint as rate, f.data
          from app.feed_car f left join (select distinct on (lower(x.name)) lower(x.name) as name, x.id, x.lat, x.lng from app.place x where x.active and x.region = 'ON' order by lower(x.name), x.gta desc, x.tier = 'upper') pl on pl.name = lower(f.data ->> 'area') where f.gone_at is null) c
        where c.km <= $4$q$ || format(v_price, 'c.rate') || case when v_q is not null then $q$ and to_tsvector('english', concat_ws(' ', 'car vehicle auto', c.data ->> 'name', c.data ->> 'make', c.data ->> 'model', c.data ->> 'class', c.data ->> 'body_style', c.data ->> 'fuel', c.data ->> 'year', c.data ->> 'area',
          case c.data ->> 'class' when 'exotic' then 'sports sport supercar' when 'economy' then 'cheap' end, case lower(c.data ->> 'make') when 'mercedes-benz' then 'mercedes benz' when 'chevrolet' then 'chevy' when 'volkswagen' then 'vw' end, case when c.data ->> 'body_style' = 'truck' then 'pickup' end)) @@ $5$q$ else '' end);
    end if;
    -- Boook.ca: a thing Ajar has itself shows once, as Ajar's own
    if coalesce(v_src, 'boook') = 'boook' then
      v_from := v_from || ($q$select 'boook', f.id, f.business_key, f.cat, f.place_id, f.km, f.price_cents, false, /*bseq*/, f.updated_at from (
        select f.id, f.business_key, f.title_key, f.kind, lower(f.town) as town, f.place_id, f.price_cents, f.updated_at, f.words, case f.kind when 'stay' then 'stays' when 'chauffeur' then 'chauffeur' else 'boats-watercraft' end as cat,
            app.feed_km($1, $2, coalesce(f.lat, pl.lat), coalesce(f.lng, pl.lng)) as km from app.feed_item f left join app.place pl on pl.id = f.place_id where f.hidden_at is null and (f.lat is null or f.place_id = $3 or (f.lat between $1 - $4 / 110 and $1 + $4 / 110 and f.lng between $2 - $4 / 40 and $2 + $4 / 40))) f
        where f.km <= $4 and f.cat = any ($8) and not exists (select 1 from own o where o.title_key = f.title_key and ((o.kind = f.kind and o.town = f.town) or o.business_key = f.business_key))$q$
        || format(v_price, 'f.price_cents') || case when v_q is not null then ' and f.words @@ $5' else '' end);
    end if;
  end if;
  if cardinality(v_from) = 0 then return v_empty; end if;
  v_sql := $q$with sh as materialized (select * from (select distinct on (x.chain) x.* from (
      select b.id, b.place_id, pl.gta, coalesce(case when b.claimed_at is null then b.site_key end, b.id::text) as chain, app.feed_km($1, $2, coalesce(b.lat, pl.lat), coalesce(b.lng, pl.lng)) as km
        from app.source_business b join app.account a on a.id = b.account_id join app.place pl on pl.id = b.place_id
       where b.listed and b.opted_out_at is null and b.stock_n > 0 and a.suspended_at is null and a.deleted_at is null and b.account_id <> all ($9)) x where x.km <= $4 and (x.km <= $17 or x.place_id = $3) order by x.chain, x.km, x.id) y),
    own as materialized (select s.kind, app.plain_words(s.title) as title_key, app.plain_words(s.business) as business_key, lower(s.town) as town from app.supply_own(null, 5000) s)$q$;

  foreach k in array v_km loop
    execute v_sql || $q$ select coalesce(jsonb_agg(jsonb_build_object('id', cat, 'n', n) order by n desc, cat), '[]'::jsonb) from (select cat, sum(n) as n from ($q$
      || (select string_agg('(select cat, count(*) as n from (' || replace(replace(replace(b, '/*bseq*/', '0'), '/*at*/', 'null::timestamptz'), '/*lateral*/', ' join app.source_item i on i.business_id = sh.id where ' || v_items) || ') x ' || v_cols || ' group by cat)', ' union all ') from unnest(v_from) b)
      || ') u group by cat) c'
      into v_count using v_lat, v_lng, v_place, k, v_q, v_min, v_max, v_active, v_blocked, v_like, v_named, v_routed, v_attrs, 0, v_active, 0, 30000::float8;
    select coalesce(sum((c ->> 'n')::integer), 0) into v_total from jsonb_array_elements(v_count) c where v_cats is null or c ->> 'id' = any (v_cats);
    exit when v_total >= 24;
  end loop;
  if v_total <= v_off then return v_empty || jsonb_build_object('total', v_total, 'cats', v_count); end if;

  -- The order. An item at a cost of r or less is not farther than r and not deeper than r / 4 in its shop, so a small circle is
  -- tried first: with enough shop items inside it, nothing outside it can be on the page.
  v_cand := replace(replace(replace((select string_agg('(' || b || ')', ' union all ') from unnest(v_from) b), '/*bseq*/', case when v_sort = 'new' then 'row_number() over (order by f.updated_at desc)' else '0' end), '/*at*/', case when v_sort = 'new' then 'i.created_at' else 'null::timestamptz' end), '/*lateral*/',
    case when v_sort = 'near' then ' cross join lateral (select i.* from app.source_item i where i.business_id = sh.id and i.category_id = any ($15) and ' || v_items || ' order by i.loose, (i.rate_cents is null), i.seq, i.id limit least($14, ceil($17 / 4) + 2)) i' else ' join app.source_item i on i.business_id = sh.id where ' || v_items end);
  if v_sort = 'near' then
    v_nr := case when v_total > 3 * v_need and coalesce(v_src, 'shop') = 'shop' and v_attrs is null and not coalesce(v_cats <@ array['stays', 'boats-watercraft', 'chauffeur'], false) then array[12, 30, 60, 30000] else array[30000] end;
    v_order := $q$, t as (select c.*, row_number() over (partition by c.src, c.seller order by c.loose, (c.rate is null), $q$ || case when v_q is not null then $q$(select -ts_rank(i.words, $5, 1) from app.source_item i where c.src = 'shop' and i.id = c.id::uuid), $q$ else '' end || $q$ c.at desc nulls last, c.seq, c.id) as turn from cand c where c.cat = any ($15)),
      s as (select t.*, case when t.place_id = $3 then least(t.km, 3) else coalesce(t.km, 60) end + case when t.src = 'car' then t.turn * 0.001 else 4 * (t.turn - 1) end + case when t.rate is null then 10 else 0 end + case when t.loose then 40000 else 0 end as score from t),
      n as (select s.*, row_number() over (partition by s.src order by s.score, s.id) as nth, count(*) filter (where s.src = 'shop') over (order by s.score, s.src, s.id) as before from s where s.src <> 'shop' or s.score <= $17 or $17 >= 30000),
      page as (select n.src, n.id, n.km, (select count(*) from n where n.src = 'shop') as sure, row_number() over (order by n.before + case n.src when 'listing' then 2 * n.nth - 1 when 'boook' then 4 * n.nth - 1 when 'car' then 6 * n.nth - 2 else 0 end, n.src = 'listing' desc, n.src, n.id) as rn from n order by rn limit $16 offset $14 - $16)$q$;
  else
    v_nr := array[30000];
    v_order := ', page as (select x.*, 0 as sure, row_number() over () as rn from (select c.src, c.id, c.km from cand c where c.cat = any ($15) order by ' || case v_sort when 'price_asc' then 'c.rate nulls last, c.km, c.id' when 'price_desc' then 'c.rate desc nulls last, c.km, c.id'
      -- a shop's whole list arrives in one night: one item of each in turn
      else '(c.at at time zone ''America/Toronto'')::date desc, c.loose, c.seq, c.at desc, c.id' end || ' limit $16 offset $14 - $16) x)';
  end if;
  v_sql := v_sql || ', cand ' || v_cols || ' as (' || v_cand || ')' || v_order
    || $q$ select jsonb_build_object('rows', jsonb_agg(r.j order by page.rn), 'sure', max(page.sure)) from page cross join lateral (
      select jsonb_build_object('src', 'listing', 'id', l.id, 'title', app.mask_contact(l.title), 'category_id', l.category_id, 'tag', null, 'price', case when l.rent_mode = 'hourly' and l.price_hour_cents is not null then l.price_hour_cents else l.price_day_cents end,
          'unit', case when l.rent_mode = 'hourly' and l.price_hour_cents is not null then 'hour' when l.category_id = 'stays' then 'night' else 'day' end, 'currency', app.listing_currency(l), 'photo', ph.storage_key, 'photo_alt', nullif(ph.alt, ''),
          'place', pl.name, 'region', pl.region, 'km', round(page.km::numeric), 'by', coalesce(nullif(btrim(app.mask_contact(s.name)), ''), app.first_name(a.name)), 'by_url', case when s.handle is not null then '/shop/' || s.handle end, 'url', '/listing/' || l.slug, 'external', false,
          'rating', rv.rating, 'reviews', coalesce(rv.n, 0)) as j
        from app.listing l join app.account a on a.id = l.account_id join app.place pl on pl.id = l.place_id left join app.shop s on s.account_id = a.id
          left join lateral (select f.storage_key, f.alt from app.listing_photo f where f.listing_id = l.id and f.status = 'ready' order by f.sort, f.created_at limit 1) ph on true
          left join lateral (select round(avg(w.rating), 1) as rating, count(*) as n from app.review w where w.listing_id = l.id and w.status = 'published') rv on true
       where page.src = 'listing' and l.id = page.id::uuid
      union all select jsonb_build_object('src', 'shop', 'id', i.id, 'title', i.title, 'category_id', i.category_id, 'tag', i.tag, 'price', coalesce(i.price_day_cents, i.price_weekend_cents, i.price_week_cents, i.price_flat_cents),
          'unit', case when i.price_day_cents is not null then 'day' when i.price_weekend_cents is not null then 'weekend' when i.price_week_cents is not null then 'week' when i.price_flat_cents is not null then 'flat' end, 'currency', 'CAD', 'photo', null, 'photo_alt', null,
          'place', case when pl.region = 'ON' then pl.name else coalesce(nullif(b.area, ''), pl.name) end, 'region', pl.region, 'km', round(page.km::numeric), 'by', b.name, 'by_url', '/shops/' || b.slug, 'url', '/ask/' || i.id, 'external', false, 'rating', null, 'reviews', 0)
        from app.source_item i join app.source_business b on b.id = i.business_id join app.place pl on pl.id = b.place_id where page.src = 'shop' and i.id = page.id::uuid
      union all select jsonb_build_object('src', 'car', 'id', f.id, 'title', f.data ->> 'name', 'category_id', 'vehicles-trailers', 'tag', 'car', 'price', round((f.data ->> 'daily_cad')::numeric * 100), 'unit', 'day', 'currency', 'CAD', 'photo', f.data ->> 'photo', 'photo_alt', f.data ->> 'photo_alt',
          'place', coalesce(f.data ->> 'area', 'Toronto'), 'region', 'ON', 'km', round(page.km::numeric), 'by', 'CarmaCars.ca', 'by_url', null, 'url', f.data ->> 'book_url', 'external', true, 'rating', null, 'reviews', 0)
        from app.feed_car f where page.src = 'car' and f.id = page.id
      union all select jsonb_build_object('src', 'boook', 'id', f.id, 'title', f.title, 'category_id', case f.kind when 'stay' then 'stays' when 'chauffeur' then 'chauffeur' else 'boats-watercraft' end, 'tag', f.kind, 'price', f.price_cents, 'unit', case when f.price_cents is not null then case when f.price_unit in ('hour', 'day', 'night', 'weekend', 'week', 'month') then f.price_unit else 'flat' end end, 'currency', 'CAD',
          'photo', f.photos ->> 0, 'photo_alt', null, 'place', coalesce(f.town, pl.name), 'region', f.region, 'km', round(page.km::numeric), 'by', f.business, 'by_url', null, 'url', f.url, 'external', true, 'rating', null, 'reviews', 0)
        from app.feed_item f left join app.place pl on pl.id = f.place_id where page.src = 'boook' and f.home = 'boook' and f.id = page.id) r$q$;
  foreach r in array v_nr loop
    execute v_sql into v_rows using v_lat, v_lng, v_place, k, v_q, v_min, v_max, v_active, v_blocked, v_like, v_named, v_routed, v_attrs, v_need, coalesce(v_cats, v_active), v_per, r;
    exit when r >= 30000 or (v_rows ->> 'sure')::integer >= v_need;
  end loop;
  return jsonb_build_object('rows', coalesce(nullif(v_rows -> 'rows', 'null'::jsonb), '[]'::jsonb), 'more', v_total > v_need and v_need < 60 * v_per, 'total', v_total, 'over', false, 'cats', v_count, 'km', k);
end $$;

insert into app.api_allow (name) values ('feed');
revoke all on function app.api_feed(jsonb), app.feed_km(double precision, double precision, double precision, double precision) from public, anon, authenticated;
grant execute on function app.api_feed(jsonb) to service_role;
update app.schema_marker set version = 155, applied_at = now();
