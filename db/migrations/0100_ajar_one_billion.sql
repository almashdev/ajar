-- 0100 Ajar one billion pages (REQ-027). Owner, Dec 6: "there's no point in having more than 1 billion pages per business", then "do it
-- strategically". Cuts, weakest first: (1) foreign states and provinces (coming soon, never served, 3,852 places), and Canadian neighbourhoods with
-- no census population; (2) item vs item and the place grids are built only for the 150 best-ranked items of each category (the pool), which are
-- the items people search for; the long tail keeps its plain item page; (3) the /lend pool drops to 200.
-- Places left: 13 provinces, 2,133 cities and 1,475 neighbourhoods with a census population, 3,621 in all.
-- Ceiling by construction: 17 categories x 150 x 149 / 2 pairs x 3,622 = 0.69B, plus the item, term, earn and supply grids (about 0.15B).
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

update app.setting set value = '150' where key = 'seo_vs_pool';
update app.setting set value = '200' where key = 'seo_lend_pool';

create or replace function app.seo_geo_places() returns table (slug text) language sql stable security definer set search_path = app, pg_temp as $$
  select slug from app.geo_place where country = 'CA' and (feature in ('city', 'region') or (feature = 'neighbourhood' and population is not null)) $$;

-- a place page exists only for an item in the pool, in a place of the list above
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure,
  $o$where slug = p ->> 'place' and feature in ('city', 'neighbourhood', 'region');$o$,
  $o$where slug = p ->> 'place' and slug in (select x.slug from app.seo_geo_places() x) and i.vs_rank is not null and i.vs_rank <= app.setting_int('seo_vs_pool');$o$);

create or replace function app.seo_addressable() returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with p as (select count(*) n from app.seo_geo_places()),
    it as (select count(*) n, count(*) filter (where buy_cents is not null) buy, count(*) filter (where vs_rank <= app.setting_int('seo_vs_pool')) pooled from app.seo_item),
    tf as (select count(*) n, count(*) filter (where i.vs_rank <= app.setting_int('seo_vs_pool')) pooled from app.seo_item i join app.seo_term m on m.kind <> 'duration' and (m.categories is null or i.category_id = any (m.categories)) and (m.kind <> 'season' or (i.facts -> 'season') ? m.slug)),
    vs as (select coalesce(sum(c * (c - 1) / 2), 0)::bigint n from (select count(*) c from app.seo_item where vs_rank <= app.setting_int('seo_vs_pool') group by category_id) x),
    ld as (select count(*) * 4 n from app.seo_item where vs_rank <= app.setting_int('seo_lend_pool'))
  select jsonb_build_object('places', p.n, 'items', it.n, 'item_terms', tf.n, 'vs_pairs', vs.n, 'lend_pages', ld.n,
    'families', jsonb_build_object('item', it.n, 'item_in_place', it.pooled * p.n, 'term', tf.n, 'term_in_place', tf.pooled * p.n, 'earn', it.n, 'earn_in_place', it.pooled * p.n, 'rent_vs_buy', it.buy, 'vs', vs.n, 'vs_in_place', vs.n * p.n, 'lend', ld.n, 'lend_in_place', ld.n * p.n),
    'total', it.n + it.pooled * p.n + tf.n + tf.pooled * p.n + it.n + it.pooled * p.n + it.buy + vs.n + vs.n * p.n + ld.n + ld.n * p.n)
  from p, it, tf, vs, ld $$;
revoke all on function app.seo_addressable() from public, anon, authenticated;
grant execute on function app.seo_addressable() to service_role;

select app.seo_refresh_vs_rank();
update app.schema_marker set version = 100, applied_at = now();
