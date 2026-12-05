-- 0093 Places: a neighbourhood is indexable only when it has a census population (owner, Dec 5; kit 0.4.8 data), on top of the
-- listings gate. Neighbourhoods with no population stay noindex and out of the sitemaps. Cities are unchanged.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.seo_gated_pairs()'::regprocedure,
  'and g.feature in (''city'', ''neighbourhood'') and app.geo_open(g.country)',
  'and g.feature in (''city'', ''neighbourhood'') and (g.feature = ''city'' or g.population is not null) and app.geo_open(g.country)');
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure,
  '''open'', app.geo_open(g.country))',
  '''open'', app.geo_open(g.country), ''indexable'', (g.feature <> ''neighbourhood'' or g.population is not null))');
select pg_temp.patch_fn('app.api_seo_geo(jsonb)'::regprocedure,
  '''open'', app.geo_open(g.country), ''km'', km,',
  '''open'', app.geo_open(g.country), ''indexable'', (g.feature <> ''neighbourhood'' or g.population is not null), ''km'', km,');

update app.schema_marker set version = 93, applied_at = now();
