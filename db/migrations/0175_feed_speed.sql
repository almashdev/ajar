-- 0175 REQ-122: the marketplace feed answers faster for all of Canada and for wide distances. The same cards in the same order, the
-- same counts. What changed is how often things are read: the shops and their distance once and not for every question, the price
-- of a listing in dollars without three lookups, the far things left out before the turns are counted, and one count where there
-- were two. No new index: the counts read the items without needing a fresh vacuum, so a night's import does not slow them.
-- Test: db/tests/99_zzzzzzzzzzzzz_feed_speed.sql. Measured in docs/changes/0175_feed_speed.md.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

do $do$
declare f constant regprocedure := 'app.api_feed(jsonb)'::regprocedure;
begin
  -- the changes only make sense together, so the text is checked after the last one
  perform set_config('check_function_bodies', 'off', true);
  perform pg_temp.patch_fn(f, $o$ v_routed text[]; v_active text[];
$o$, $n$ v_routed text[]; v_active text[];
  v_sh uuid[]; v_shp text[]; v_shg boolean[]; v_shk float8[]; v_shn float8[]; v_ok text[]; v_ot text[]; v_ob text[]; v_ow text[]; v_no text[]; v_nc text[]; v_taken uuid[];
$n$);
  -- a listing in the site's own currency costs what it says: only the others are converted
  perform pg_temp.patch_fn(f, $o$
          app.to_base(case when l.rent_mode = 'hourly' then coalesce(l.price_hour_cents, l.price_day_cents) else l.price_day_cents end, app.listing_currency(l)) as rate$o$, $n$
          case when upper(coalesce(a.currency, bc.c)) = bc.c then case when l.rent_mode = 'hourly' then coalesce(l.price_hour_cents, l.price_day_cents) else l.price_day_cents end
            else app.to_base(case when l.rent_mode = 'hourly' then coalesce(l.price_hour_cents, l.price_day_cents) else l.price_day_cents end, app.listing_currency(l)) end as rate$n$);
  -- `offset 0`: the filters come after the joins, so a rare filter does not make the planner choose joins for one listing
  perform pg_temp.patch_fn(f, $o$      || $q$) l where (l.km$o$, $n$      || $q$ offset 0) l where (l.km$n$);
  perform pg_temp.patch_fn(f, $o$ left join app.place u on u.id = pl.parent_id
       where l.status$o$, $n$ left join app.place u on u.id = pl.parent_id cross join (select app.base_currency() as c offset 0) bc
       where l.status$n$);
  -- an item is in one of the categories asked for when it is in none of the others: the same, and the planner knows how many that are
  perform pg_temp.patch_fn(f, $o$(i.category_id || '') = any ($8)$o$, $n$i.category_id <> all ($30)$n$);
  perform pg_temp.patch_fn(f, $o$(i.listing_id is null or not exists (select 1 from app.listing l where l.id = i.listing_id and l.status = 'published'))$o$, $n$(i.listing_id is null or i.listing_id <> all ($32))$n$);
  perform pg_temp.patch_fn(f, $o$ where (cat || '''') = any ($15) group by$o$, $n$ where case when src = ''shop'' then cat <> all ($31) else cat = any ($15) end group by$n$);
  perform pg_temp.patch_fn(f, $o$(i.category_id || '''') = any ($15) and $o$, $n$i.category_id <> all ($31) and $n$);
  -- the shops and the own listings come in as lists, read once (the shops below, for each distance looked at)
  perform pg_temp.patch_fn(f, $o$  v_sql := $q$with sh as materialized (select * from (select distinct on (x.chain) x.* from (
      select b.id, b.place_id, pl.gta, coalesce(case when b.claimed_at is null then b.site_key end, b.id::text) as chain, app.feed_km($1, $2, coalesce(b.lat, pl.lat), coalesce(b.lng, pl.lng)) as km
        from app.source_business b join app.account a on a.id = b.account_id join app.place pl on pl.id = b.place_id
       where b.listed and b.opted_out_at is null and b.stock_n > 0 and a.suspended_at is null and a.deleted_at is null and b.account_id <> all ($9)) x where x.km <= $4 and (x.km <= $17 + 10 or x.place_id = $3) order by x.chain, x.km, x.id) y),
    own as materialized (select s.kind, app.plain_words(s.title) as title_key, app.plain_words(s.business) as business_key, lower(s.town) as town from app.supply_own(null, 5000) s)$q$;
$o$, $n$  v_no := array(select id from app.category where id <> all (v_active)); v_nc := array(select id from app.category where id <> all (coalesce(v_cats, v_active)));
  -- items that their shop published as a listing: those show as the listing
  v_taken := array(select i.listing_id from app.source_item i join app.listing l on l.id = i.listing_id where l.status = 'published');
  -- what members list themselves of the kinds of Boook.ca, read once for all the questions below
  if v_sites and coalesce(v_src, 'boook') = 'boook' then
    select array_agg(s.kind), array_agg(app.plain_words(s.title)), array_agg(app.plain_words(s.business)), array_agg(lower(s.town)) into v_ok, v_ot, v_ob, v_ow from app.supply_own(null, 5000) s;
  end if;
  v_sql := $q$with sh as materialized (select x.id, x.place_id, x.gta, x.km from unnest($21, $22, $23, $24, $25) x(id, place_id, gta, km, near) where case when x.near is null then x.km <= $17 + 10 or x.place_id = $3 else x.near > $17 + 10 end),
    own as materialized (select * from unnest($26, $27, $28, $29) x(kind, title_key, business_key, town))$q$;
$n$);
  perform pg_temp.patch_fn(f, $o$  <<far>> foreach k in array v_km loop
$o$, $n$  <<far>> foreach k in array v_km loop
   -- the shops, once for all the questions below: of a chain the nearest branch, and its nearest one in the town itself (with `near`,
   -- the distance of the nearest one), which stands in for it in a small circle that does not reach the nearest
   if v_shops and coalesce(v_src, 'shop') = 'shop' then
    select array_agg(z.id), array_agg(z.place_id), array_agg(z.gta), array_agg(z.km), array_agg(case when z.n > 1 then z.near end) into v_sh, v_shp, v_shg, v_shk, v_shn from (
      select y.*, row_number() over c as n, first_value(y.km) over c as near, count(*) filter (where y.place_id = v_place) over c as here from (
        select b.id, b.place_id, pl.gta, coalesce(case when b.claimed_at is null then b.site_key end, b.id::text) collate "C" as chain, app.feed_km(v_lat, v_lng, coalesce(b.lat, pl.lat), coalesce(b.lng, pl.lng)) as km
          from app.source_business b join app.account a on a.id = b.account_id join app.place pl on pl.id = b.place_id
         where b.listed and b.opted_out_at is null and b.stock_n > 0 and a.suspended_at is null and a.deleted_at is null and b.account_id <> all (v_blocked)) y
       where y.km <= k window c as (partition by y.chain order by y.km, y.id)) z
     where z.n = 1 or (z.place_id = v_place and z.here = 1);
   end if;
$n$);
  -- only things with a photo: of a shop's item its own column says it, so the list of facts is not put together for each item
  perform pg_temp.patch_fn(f, $o$ || replace(format(v_price, 'i.rate_cents', 'i.facts', 'i.category_id'), 'i.facts @>', '(i.facts || case when i.has_photo and (select app.setting_bool(''source_site_photos'')) then ''{has:photo}''::text[] else ''{}''::text[] end) @>');$o$,
    $n$ || regexp_replace(format(v_price, 'i.rate_cents', 'i.facts', 'i.category_id'), 'i\.facts @> array\(select jsonb_array_elements_text\((\$18 -> [0-9]+)\)\)', '(i.has_photo and (select app.setting_bool(''source_site_photos'')) and \1 <@ ''["has:photo"]'')');$n$);
  -- the counts of the filters are of the categories asked for only
  perform pg_temp.patch_fn(f, $o$  v_facts := v_facets or v_keep <> '';$o$, $n$  v_own := v_own or (v_facets and coalesce(v_cats <@ v_active, false));
  v_facts := v_facets or v_keep <> '';$n$);
  -- with one distance to look at, the other categories are counted at once and not in a second round
  perform pg_temp.patch_fn(f, $o$  <<far>> foreach$o$, $n$  v_own := v_own and (v_facets or cardinality(v_km) > 1);
  <<far>> foreach$n$);
  -- nor are the things counted before the facts when there is nothing to choose a distance or a filter for: the facts have the sum
  perform pg_temp.patch_fn(f, $o$   loop
    execute v_sql || $o$, $n$   loop
    exit far when v_facets and v_price = '' and cardinality(v_km) = 1;
    execute v_sql || $n$);
  perform pg_temp.patch_fn(f, $o$'n', n)), '[]'::jsonb) from (select src, cat, case$o$, $n$'n', n)), '[]'::jsonb), max(g.total) from (select src, cat, case$n$);
  perform pg_temp.patch_fn(f, $o$ as facts, count(*) as n from ($q$$o$, $n$ as facts, count(*) as n, sum(count(*)) over () as total from ($q$$n$);
  perform pg_temp.patch_fn(f, $o$ order by n desc limit 5000) g'
      into v_rows using$o$, $n$ order by n desc limit 5000) g'
      into v_rows, v_need using$n$);
  perform pg_temp.patch_fn(f, $o$'cube', v_rows, 'total', v_total,$o$, $n$'cube', v_rows, 'total', case when v_price = '' and cardinality(v_km) = 1 then coalesce(v_need, 0) else v_total end,$n$);
  -- What stands farther than the circle comes after everything on the page, so it is left out before the turns are counted. Kinds
  -- take turns inside a step of 25 km, so a step is kept whole. With days chosen every member's listing comes first.
  perform pg_temp.patch_fn(f, $o$ as rot from s),$o$, $n$ as rot from s where $17 >= 30000 or case when s.src = 'shop' then s.score <= $17 else $19 is not null or floor((s.score + 10) / 25) <= floor(($17 + 10) / 25) end),$n$);
  -- more circles for a page far down, except where the circle has a say in the order: with days chosen, and where a branch in the town
  -- stands in for a nearer one of its chain
  perform pg_temp.patch_fn(f, $o$then array[12, 30, 60, 30000] else$o$, $n$then case when v_start is not null or exists (select 1 from unnest(v_shn) x where x > 150) then array[12, 30, 60, 30000] else array[12, 30, 60, 150, 400, 1200, 30000] end else$n$);
  perform pg_temp.patch_fn(f, $o$  foreach r in array v_nr loop
$o$, $n$  foreach r in array v_nr loop
    -- a circle whose shops cannot fill the page is not tried
    continue when r < 30000 and (select count(*) from unnest(v_shk, v_shp) x(km, place_id) where x.km <= r + 10 or x.place_id = v_place) * (ceil((r + 10) / 4) + 2) < v_need;
$n$);
  perform pg_temp.patch_fn(f, $o$v_sel, v_start, v_end;$o$, $n$v_sel, v_start, v_end, v_sh, v_shp, v_shg, v_shk, v_shn, v_ok, v_ot, v_ob, v_ow, case when v_own then v_nc else v_no end, v_nc, v_taken;$n$);
  perform set_config('check_function_bodies', 'on', true);
  execute pg_get_functiondef(f);
end $do$;
update app.schema_marker set version = 175, applied_at = now();
