-- 0101 Ajar five billion pages (REQ-027). Owner, Dec 6 08:14 Toronto: "I think 1 billion pages is too little. Let's keep it at 5 billion pages.
-- And make sure that you're not just wasting all the data that we have collected by having all of these pages. Just merge data, and all of this
-- should actually just result in more thorough SEO pages rather than deleting all of that data and having a ton of thin pages."
-- Places come back for the world's states and provinces (the rule: outside Canada only states and provinces, never cities; coming soon, noindex);
-- the item pool grows from 150 to 300 per category. Ceiling by construction: 17 categories x 300 x 299 / 2 pairs x 7,473 places = 4.8B,
-- plus the item, term, earn and supply grids (about 0.2B). Ajar stays above Boook (3.7B ceiling).
update app.setting set value = '300' where key in ('seo_vs_pool', 'seo_lend_pool');

create or replace function app.seo_geo_places() returns table (slug text) language sql stable security definer set search_path = app, pg_temp as $$
  select slug from app.geo_place where feature = 'region' or (country = 'CA' and (feature = 'city' or (feature = 'neighbourhood' and population is not null))) $$;

update app.schema_marker set version = 101, applied_at = now();
select app.seo_refresh_vs_rank();
