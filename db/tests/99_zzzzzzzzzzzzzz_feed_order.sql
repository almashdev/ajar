-- 0233 REQ-129: the one order of the feed, the same as on Boook.ca (the kit's app.feed_score and app.feed_step). Its own town.
select test.suite('the one order of the feed');
create function pg_temp.f(j text) returns jsonb language sql as $$ select app.api('feed', '{"place": "stepton", "km": 100}'::jsonb || j::jsonb) $$;
create function pg_temp.t(j text) returns text language sql as $$ select string_agg(r ->> 'title', ', ' order by n) from jsonb_array_elements(pg_temp.f(j) -> 'rows') with ordinality x(r, n) $$;
insert into app.place (id, name, region, lat, lng, gta, active, shop_town, official_name, tier, area, csd_type) values ('stepton', 'Stepton', 'NL', 52.0, -64.0, false, true, false, 'Stepton', 'single', 'NL', 'Town');
select test.mk_account('step-shop') as sa \gset
set session_replication_role = replica;
insert into app.feed_item (home, id, kind, title, business, town, region, lat, lng, price_cents, price_unit, url, photos, updated_at)
  select 'boook', 'step-' || n, k, n, b, 'Stepton', 'NL', la, -64.0, 5000, 'day', 'https://boook.ca/l/step-' || n, '["https://boook.ca/p.jpg"]', now()
    from (select 'stay ' || g, 'stay', 'Stay ' || g, 52.01 + g * 0.001 from generate_series(1, 40) g union all values ('ski a1', 'jet_ski', 'Ski A', 52.01), ('ski a2', 'jet_ski', 'Ski A', 52.01), ('ski b', 'jet_ski', 'Ski B', 52.03), ('driver', 'chauffeur', 'Driver', 52.42)) v(n, k, b, la);
insert into app.source_business (id, source, source_ref, name, place_id, lat, lng, account_id, listed, slug, stock_n) select ('00000000-0000-4000-8000-0000000229' || lpad(g::text, 2, '0'))::uuid, 'fixture', 'step' || g, 'Step Shop ' || g, 'stepton', 52.0 + g * 0.01, -64.0, :'sa', true, 'step-shop-' || g, 5 from generate_series(1, 60) g;
insert into app.source_item (business_id, tag, title, category_id, ref, price_day_cents, seq) select b.id, 'general', 'thing ' || b.source_ref || ' ' || n, 'books-media', 'stepitem' || b.source_ref || n, 1000, n from app.source_business b, generate_series(1, 5) n where b.source_ref like 'step%';
set session_replication_role = origin;
select test.eq('sellers take turns: the second jet ski of one stands after the first of another', pg_temp.t('{"src": "boook", "q": "ski"}'), 'ski a1, ski b, ski a2');
select test.eq('kinds take turns, and a driver 47 km away is not behind every stay of the town', pg_temp.t('{"src": "boook", "per": 12}'), 'ski a1, stay 1, stay 2, ski b, stay 3, ski a2, stay 4, stay 5, stay 6, stay 7, driver, stay 8');
select test.eq('small pages, read from a near circle, are the same list as large ones',
  (select string_agg(r ->> 'id', ' ' order by g, o) from generate_series(1, 32) g cross join lateral jsonb_array_elements(pg_temp.f(format('{"page": %s, "per": 6}', g)) -> 'rows') with ordinality x(r, o)),
  (select string_agg(r ->> 'id', ' ' order by g, o) from generate_series(1, 4) g cross join lateral jsonb_array_elements(pg_temp.f(format('{"page": %s, "per": 48}', g)) -> 'rows') with ordinality x(r, o)));
