-- 0214: every page is offered to search (almash REQ-134; the owner, Dec 26: offer every single page, the same rules for each brand).
-- The gates (a fact minimum, live listings in range, enough shops, popular items only, core scope) are gone. The site works the
-- sitemap files out from one short read, app.api_seo_lists, with the same limits the pages have. Tests: 99_seo_catalogue.sql, 99_seo_rentable.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- What the grid is made of, the strongest first. An item: [slug, category, rank in its category or null, book, has a new price, seasons].
-- A place: every state and province, Canadian cities, and Canadian neighbourhoods with a census population (app.seo_geo_places).
create function app.api_seo_lists(p jsonb) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('vs_pool', app.setting_int('seo_vs_pool'), 'lend_pool', app.setting_int('seo_lend_pool'),
    'items', (select coalesce(jsonb_agg(jsonb_build_array(i.slug, i.category_id, i.vs_rank, i.kind = 'book', i.buy_cents is not null, coalesce(i.facts -> 'season', '[]'::jsonb))
        order by i.popular desc, i.vs_rank nulls last, i.slug), '[]'::jsonb) from app.seo_item i where i.hidden_reason is null),
    'estimates', (select coalesce(jsonb_agg(m.category_id order by m.category_id), '[]'::jsonb) from app.seo_category_model m),
    'terms', (select coalesce(jsonb_agg(jsonb_build_object('kind', t.kind, 'slug', t.slug, 'categories', t.categories) order by t.kind, t.sort, t.slug), '[]'::jsonb) from app.seo_term t where t.kind <> 'duration'),
    'letters', (select coalesce(jsonb_agg(jsonb_build_array(x.category_id, x.l) order by x.category_id, x.l), '[]'::jsonb)
      from (select distinct i.category_id, lower(left(i.name, 1)) l from app.seo_item i join app.category c on c.id = i.category_id and c.active where i.hidden_reason is null) x where x.l ~ '^[a-z]$'),
    'countries', (select coalesce(jsonb_agg(g.slug order by app.geo_open(g.country) desc, g.slug), '[]'::jsonb) from app.geo_place g where g.feature = 'country'),
    'places', (select coalesce(jsonb_agg(g.slug order by app.geo_open(g.country) desc, g.feature = 'region' desc, g.population desc nulls last, g.slug), '[]'::jsonb)
      from app.geo_place g join app.seo_geo_places() s on s.slug = g.slug)) $$;
revoke all on function app.api_seo_lists(jsonb) from public, anon, authenticated;
grant execute on function app.api_seo_lists(jsonb) to service_role;
insert into app.api_allow (name) values ('seo_lists');

delete from app.api_allow where name = 'seo_sitemap';
drop function app.api_seo_sitemap(jsonb);
drop function app.seo_addressable();
drop function app.seo_gated_pairs();

select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure, $o$'min_facts', app.setting_int('seo_item_min_facts'), $o$, '');
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure, $o$, 'indexable', (g.feature = 'city' or (g.feature = 'neighbourhood' and g.population is not null))$o$, '');
-- a comparison is linked only to an item of the pool
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure, $o$'fact_count', app.seo_fact_count(r)$o$, $n$'fact_count', app.seo_fact_count(r), 'vs_rank', r.vs_rank$n$);
select pg_temp.patch_fn('app.api_seo_catalogue(jsonb)'::regprocedure, $o$'min_facts', app.setting_int('seo_item_min_facts'),$o$, '');
select pg_temp.patch_fn('app.api_seo_geo(jsonb)'::regprocedure, $o$ 'indexable', (g.feature <> 'neighbourhood' or g.population is not null),$o$, '');
select pg_temp.patch_fn('app.d_item_pages(jsonb)'::regprocedure, $o$, 'min_facts', app.setting_int('seo_item_min_facts')$o$, '');
select pg_temp.patch_fn('app.api_shops(jsonb)'::regprocedure, $o$'min_shops', app.setting_int('seo_min_shops'), 'min_facts', app.setting_int('seo_shop_min_facts'),$o$, '');

-- One name, one item: sources list some things twice ("daybed" under beds and under outdoor beds), and two pages would say the same.
-- The best-known one stays; the address of the other becomes another word for it (0161). Runs after every import, before the ranks.
create function app.seo_join_twins() returns void language sql security definer set search_path = app, pg_temp as $$
  with n as (select i.slug, first_value(i.slug) over (partition by lower(btrim(i.name)) order by i.popular desc, i.source = 'ajar' desc, i.vs_rank nulls last, length(i.slug), i.slug) keep from app.seo_item i where i.kind <> 'book' and i.hidden_reason is null)
  insert into app.seo_alias (slug, to_slug) select slug, keep from n where slug <> keep on conflict (slug) do update set to_slug = excluded.to_slug, category_id = null;
  update app.seo_alias a set to_slug = b.to_slug from app.seo_alias b where b.slug = a.to_slug and b.to_slug is not null and b.to_slug <> a.slug;
  update app.seo_item i set staff_choice = 'hide' where i.hidden_reason is null and exists (select 1 from app.seo_alias a join app.seo_item k on k.slug = a.to_slug and k.hidden_reason is null and lower(btrim(k.name)) = lower(btrim(i.name)) where a.slug = i.slug) $$;
revoke all on function app.seo_join_twins() from public, anon, authenticated;
grant execute on function app.seo_join_twins() to service_role;
select pg_temp.patch_fn('app.seo_refresh_vs_rank()'::regprocedure, '  update app.seo_item i set vs_rank = r.rn', '  select app.seo_join_twins();
  update app.seo_item i set vs_rank = r.rn');
select app.seo_refresh_vs_rank();

delete from app.setting where key = 'seo_scope';
delete from app.setting where key = 'seo_item_min_facts';
delete from app.setting where key = 'seo_min_shops';
delete from app.setting where key = 'seo_shop_min_facts';

update app.schema_marker set version = 214, applied_at = now();
