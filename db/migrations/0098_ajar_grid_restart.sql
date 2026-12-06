-- 0098 Ajar grid, restart (REQ-026): item vs item in a place, the /lend supply family (people who post items), regions as coming-soon places, a ranked pool so the comparison grid
-- has a ceiling, and one function that counts every page the grammar can answer (the number reported to the owner).
-- Owner, Dec 6: Ajar needs more pages than any other brand and stays under a trillion; billions to hundreds of billions are fine.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table app.seo_item add column rank integer not null default 0, add column vs_rank integer;
comment on column app.seo_item.rank is 'How well known the thing is (Wikidata sitelinks for loaded types, 1000 for hand-written popular items); orders the comparison pool';
comment on column app.seo_item.vs_rank is 'Place in its category comparison pool (1 is best); null for books. Set by app.seo_refresh_vs_rank()';
create index seo_item_vs on app.seo_item (category_id, vs_rank) where vs_rank is not null;
update app.seo_item set rank = 1000 where popular;

insert into app.setting (key, value, label, grp, is_public) values
  ('seo_vs_pool', '1200', 'How many items per category (best ranked first) may be set against each other in item vs item pages. This is the ceiling on the comparison grid', 'seo', false),
  ('seo_lend_pool', '500', 'How many items per category (best ranked first) get the /lend pages for people who post items. This is the ceiling on the supply grid', 'seo', false)
on conflict (key) do nothing;

-- A fact is something a reader learns. Ids, counts and the position in a tree are not, so they do not count toward the index gate.
select pg_temp.patch_fn('app.seo_fact_count(app.seo_item)'::regprocedure,
  $o$from jsonb_each(i.facts) e(k, v)), 0)$o$,
  $o$from jsonb_each(i.facts) e(k, v) where e.k not in ('wikidata_id', 'sitelinks', 'released', 'group')), 0)$o$);

create function app.seo_refresh_vs_rank() returns void language sql security definer set search_path = app, pg_temp as $$
  update app.seo_item i set vs_rank = r.rn::integer
    from (select s.slug, row_number() over (partition by s.category_id order by s.popular desc, s.rank desc, app.seo_fact_count(s) desc, s.slug) rn from app.seo_item s where s.kind <> 'book') r
    where r.slug = i.slug and i.vs_rank is distinct from r.rn::integer;
  update app.seo_item set vs_rank = null where kind = 'book' and vs_rank is not null $$;

-- Places a page can name: cities and neighbourhoods, and every state or province (outside Canada these are coming soon, never indexed).
create or replace function app.seo_geo_places() returns table (slug text) language sql stable security definer set search_path = app, pg_temp as $$
  select slug from app.geo_place where feature in ('city', 'neighbourhood', 'region') $$;

select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure,
  $o$where slug = p ->> 'place' and feature in ('city', 'neighbourhood');$o$,
  $o$where slug = p ->> 'place' and feature in ('city', 'neighbourhood', 'region');$o$);
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure,
  $o$'live', app.seo_live(g.lat, g.lng, i.category_id, km),$o$,
  $o$'live', case when g.feature = 'region' then jsonb_build_object('count', 0, 'listers', 0, 'min_cents', null, 'max_cents', null, 'median_cents', null, 'lastmod', null) else app.seo_live(g.lat, g.lng, i.category_id, km) end,$o$);
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure,
  $o$'indexable', (g.feature <> 'neighbourhood' or g.population is not null))$o$,
  $o$'indexable', (g.feature = 'city' or (g.feature = 'neighbourhood' and g.population is not null)))$o$);
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure,
  $o$'popular', i.popular, 'source', i.source,$o$,
  $o$'popular', i.popular, 'rank', i.rank, 'vs_rank', i.vs_rank, 'source', i.source,$o$);
select pg_temp.patch_fn('app.api_seo_item(jsonb)'::regprocedure,
  $o$'min_facts', app.setting_int('seo_item_min_facts'), 'min_listings', app.setting_int('seo_min_listings'), 'km', km,$o$,
  $o$'min_facts', app.setting_int('seo_item_min_facts'), 'min_listings', app.setting_int('seo_min_listings'), 'vs_pool', app.setting_int('seo_vs_pool'), 'lend_pool', app.setting_int('seo_lend_pool'), 'km', km,$o$);

-- Every page the grammar can answer, by family. Items x every place, items x fitting occasions, audiences and seasons x every place,
-- earn pages, rent-or-buy (items with a purchase estimate), and item vs item (both in the pool of the same category), alone and in every place.
create function app.seo_addressable() returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with p as (select count(*) n from app.seo_geo_places()),
    it as (select count(*) n, count(*) filter (where buy_cents is not null) buy from app.seo_item),
    tf as (select count(*) n from app.seo_item i join app.seo_term m on m.kind <> 'duration' and (m.categories is null or i.category_id = any (m.categories)) and (m.kind <> 'season' or (i.facts -> 'season') ? m.slug)),
    vs as (select coalesce(sum(c * (c - 1) / 2), 0)::bigint n from (select count(*) c from app.seo_item where vs_rank <= app.setting_int('seo_vs_pool') group by category_id) x),
    ld as (select count(*) * 4 n from app.seo_item where vs_rank <= app.setting_int('seo_lend_pool'))
  select jsonb_build_object('places', p.n, 'items', it.n, 'item_terms', tf.n, 'vs_pairs', vs.n, 'lend_pages', ld.n,
    'families', jsonb_build_object('item', it.n, 'item_in_place', it.n * p.n, 'term', tf.n, 'term_in_place', tf.n * p.n, 'earn', it.n, 'earn_in_place', it.n * p.n, 'rent_vs_buy', it.buy, 'vs', vs.n, 'vs_in_place', vs.n * p.n, 'lend', ld.n, 'lend_in_place', ld.n * p.n),
    'total', it.n + it.n * p.n + tf.n + tf.n * p.n + it.n + it.n * p.n + it.buy + vs.n + vs.n * p.n + ld.n + ld.n * p.n)
  from p, it, tf, vs, ld $$;

-- The sitemap lists item vs item in a place only for popular pairs of a gated (place, category) pair, in full scope.
select pg_temp.patch_fn('app.api_seo_sitemap(jsonb)'::regprocedure,
  $o$  elsif p ->> 'kind' = 'count' then$o$,
  $o$  elsif p ->> 'kind' = 'lend' then
    -- /lend/<item>/<angle> for popular items in the pool, and in every gated place of the item's category
    return (select coalesce(jsonb_agg(jsonb_build_object('item', t.item, 'angle', t.angle, 'place', t.place, 'lastmod', t.lastmod) order by t.place nulls first, t.item, t.angle), '[]'::jsonb)
      from (select i.slug item, a.angle, null::text place, i.updated_at lastmod from app.seo_item i cross join (values ('earnings'), ('how-to-list'), ('rules'), ('safety')) a(angle)
              where i.popular and app.seo_fact_count(i) >= mf and i.vs_rank <= app.setting_int('seo_lend_pool')
            union all
            select i.slug, a.angle, g.slug, g.lastmod from app.seo_gated_pairs() g cross join (values ('earnings'), ('how-to-list'), ('rules'), ('safety')) a(angle)
              join app.seo_item i on i.category_id = g.category_id and i.popular and app.seo_fact_count(i) >= mf and i.vs_rank <= app.setting_int('seo_lend_pool')
            where not core
            order by 3 nulls first, 1, 2 limit lim offset off) t);
  elsif p ->> 'kind' = 'vsplace' then
    if core then return '[]'::jsonb; end if;
    return (select coalesce(jsonb_agg(jsonb_build_object('item', t.a, 'other', t.b, 'place', t.slug, 'lastmod', t.lastmod) order by t.slug, t.a, t.b), '[]'::jsonb)
      from (select a.slug a, b.slug b, g.slug, g.lastmod from app.seo_gated_pairs() g
        join app.seo_item a on a.category_id = g.category_id and a.popular and app.seo_fact_count(a) >= mf and a.vs_rank <= app.setting_int('seo_vs_pool')
        join app.seo_item b on b.category_id = a.category_id and b.popular and app.seo_fact_count(b) >= mf and b.vs_rank <= app.setting_int('seo_vs_pool') and b.slug collate "C" > a.slug collate "C"
        order by g.slug, a.slug, b.slug limit lim offset off) t);
  elsif p ->> 'kind' = 'count' then$o$);
select pg_temp.patch_fn('app.api_seo_sitemap(jsonb)'::regprocedure,
  $o$      'addressable', (select (select count(*) from app.seo_item) * (select count(*) from app.seo_geo_places())
        + (select count(*) from app.seo_item i join app.seo_term m on m.kind <> 'duration' and (m.categories is null or i.category_id = any (m.categories)) and (m.kind <> 'season' or (i.facts -> 'season') ? m.slug)) * (select count(*) from app.seo_geo_places())));$o$,
  $o$      'lend', (select count(*) from app.seo_item i where i.popular and app.seo_fact_count(i) >= mf and i.vs_rank <= app.setting_int('seo_lend_pool')) * 4
        + case when core then 0 else (select count(*) * 4 from app.seo_gated_pairs() g join app.seo_item i on i.category_id = g.category_id and i.popular and app.seo_fact_count(i) >= mf and i.vs_rank <= app.setting_int('seo_lend_pool')) end,
      'vsplace', case when core then 0 else (select count(*) from app.seo_gated_pairs() g
        join app.seo_item a on a.category_id = g.category_id and a.popular and app.seo_fact_count(a) >= mf and a.vs_rank <= app.setting_int('seo_vs_pool')
        join app.seo_item b on b.category_id = a.category_id and b.popular and app.seo_fact_count(b) >= mf and b.vs_rank <= app.setting_int('seo_vs_pool') and b.slug collate "C" > a.slug collate "C") end,
      'addressable', (app.seo_addressable() ->> 'total')::bigint, 'parts', app.seo_addressable());$o$);

revoke all on function app.seo_refresh_vs_rank(), app.seo_addressable() from public, anon, authenticated;
grant execute on function app.seo_refresh_vs_rank(), app.seo_addressable() to service_role;

select app.seo_refresh_vs_rank();
update app.schema_marker set version = 98, applied_at = now();
