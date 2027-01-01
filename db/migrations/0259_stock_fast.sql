-- 0259 (almash REQ-031, REQ-151): what shops list near a point is read in one pass. The database guessed "5 shops" where 2,500 stand near
-- Toronto, so it read the index of words once for each shop: 1.8 seconds a question. Twelve visits to the answer pages held every
-- database line, and the whole site waited (Jan 1 2027). The shops come from a function now that says how many to expect.
-- Test: db/tests/99_zzz_shop_inventory.sql
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
-- "rows" is the whole point: it must stay a function that is not folded into the question (security definer keeps it so)
create function app.stock_shops(p_place text, p_lat numeric, p_lng numeric, p_km numeric) returns table (id uuid, slug text, name text, place_id text, claimed_at timestamptz, chain text, km numeric)
language sql stable security definer rows 1500 set search_path = app, pg_temp as $$
        select b.id, b.slug, b.name, b.place_id, b.claimed_at, coalesce(b.site_key, b.id::text) as chain, case when p_lat is not null and p_lng is not null and b.lat is not null then app.geo_km(b.lat, b.lng, p_lat, p_lng) end as km
          from app.source_business b join app.account a on a.id = b.account_id
         where b.listed and b.opted_out_at is null and b.stock_n > 0 and a.suspended_at is null and a.deleted_at is null
           and case when p_lat is null or p_lng is null then b.place_id = p_place
                    else b.lat between p_lat - p_km / 110 and p_lat + p_km / 110 and b.lng between p_lng - p_km / (111 * greatest(cos(radians(p_lat)), 0.1)) and p_lng + p_km / (111 * greatest(cos(radians(p_lat)), 0.1)) and app.geo_km(b.lat, b.lng, p_lat, p_lng) <= p_km end $$;
revoke all on function app.stock_shops(text, numeric, numeric, numeric) from public, anon, authenticated, service_role;
select pg_temp.patch_fn('app.api_stock(jsonb)'::regprocedure, $o$        select b.id, b.slug, b.name, b.place_id, b.claimed_at, coalesce(b.site_key, b.id::text) as chain, case when v_lat is not null and v_lng is not null and b.lat is not null then app.geo_km(b.lat, b.lng, v_lat, v_lng) end as km
          from app.source_business b join app.account a on a.id = b.account_id
         where b.listed and b.opted_out_at is null and b.stock_n > 0 and a.suspended_at is null and a.deleted_at is null
           and case when v_lat is null or v_lng is null then b.place_id = v_place
                    else b.lat between v_lat - v_km / 110 and v_lat + v_km / 110 and b.lng between v_lng - v_km / (111 * greatest(cos(radians(v_lat)), 0.1)) and v_lng + v_km / (111 * greatest(cos(radians(v_lat)), 0.1)) and app.geo_km(b.lat, b.lng, v_lat, v_lng) <= v_km end$o$, $n$        select * from app.stock_shops(v_place, v_lat, v_lng, v_km)$n$);
update app.schema_marker set version = 259, applied_at = now();
