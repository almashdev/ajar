-- 0175: the feed reads less and answers the same. Its own town: 40 shops from 0 to 3,900 km away with 8 items each.
select test.suite('the feed for all of Canada');
create function pg_temp.f(j text default '{}') returns jsonb language sql as $$ select app.api('feed', '{"place": "speedton", "km": 20100, "category": "books-media", "src": "shop"}'::jsonb || j::jsonb) $$;
insert into app.place (id, name, region, lat, lng, gta, active, shop_town, official_name, tier, area, csd_type) values
 ('speedton', 'Speedton', 'NL', 50.0, -60.0, false, true, false, 'Speedton', 'single', 'NL', 'Town'), ('speedaway', 'Speedaway', 'NL', 50.2, -60.0, false, false, true, 'Speedaway', 'single', 'NL', 'Town');
select test.mk_account('speed-lister') as li \gset
select test.mk_account('speed-shop') as sa \gset
set session_replication_role = replica;
insert into app.source_business (id, source, source_ref, name, place_id, lat, lng, account_id, listed, slug, stock_n) select ('00000000-0000-4000-8000-0000000175' || lpad(g::text, 2, '0'))::uuid, 'fixture', 'speed' || g, 'Speed Shop ' || g, case when g < 3 then 'speedton' else 'speedaway' end, 50.0, -60.0 - (g - 1) * 1.4, :'sa', true, 'speed-shop-' || g, 8 from generate_series(1, 40) g;
insert into app.source_item (business_id, tag, title, category_id, ref, price_day_cents, seq, photos) select b.id, 'general', 'Speed book ' || g || ' of ' || n, 'books-media', 'speeditem' || lpad(g::text, 3, '0') || n, case when n % 3 > 0 then 1000 + 10 * g + n end, n, case when g % 4 = 0 then array['https://shop.example.test/' || g || n || '.jpg'] else '{}' end
  from generate_series(1, 40) g join app.source_business b on b.source_ref = 'speed' || g, generate_series(1, 8) n;
set session_replication_role = origin;
create temp table want as
  select id::text, row_number() over (order by case when place_id = 'speedton' then least(km, 3) else km end + 4 * (turn - 1) + case when rate_cents is null then 10 else 0 end - case when has_photo then 10 else 0 end, id::text) as n from (
    select i.*, b.place_id, app.feed_km(50.0, -60.0, b.lat, b.lng) as km, row_number() over (partition by b.id order by i.loose, i.rate_cents is null, i.seq, i.id) as turn
      from app.source_item i join app.source_business b on b.id = i.business_id where i.category_id = 'books-media' and i.ref is not null and i.gone_at is null and b.listed and b.stock_n > 0 and b.opted_out_at is null) x;
select test.eq('all of them are counted', (pg_temp.f() ->> 'total')::integer, (select count(*)::integer from want));
select test.eq('page after page, near and far, stands in the order of the rule', (select string_agg(r ->> 'id', ' ' order by g, o) from generate_series(1, 20) g cross join lateral jsonb_array_elements(pg_temp.f(format('{"page": %s, "per": 20}', g)) -> 'rows') with ordinality x(r, o)), (select string_agg(id, ' ' order by n) from want));
select test.eq('and with other page sizes', (select string_agg(r ->> 'id', ' ' order by g, o) from generate_series(1, 7) g cross join lateral jsonb_array_elements(pg_temp.f(format('{"page": %s, "per": 7}', g)) -> 'rows') with ordinality x(r, o)), (select string_agg(id, ' ' order by n) from want where n <= 49));
select test.eq('the filters count the same total, at one distance and when it looks farther by itself', (pg_temp.f('{"facets": true}') ->> 'total') || ' ' || ((app.api('feed', '{"place": "speedton", "category": "books-media", "src": "shop", "facets": true}') ->> 'total')::integer = (app.api('feed', '{"place": "speedton", "category": "books-media", "src": "shop"}') ->> 'total')::integer), (select count(*) from want) || ' true');
select test.eq('and their parts add up to it', (select sum((r ->> 'n')::integer) from jsonb_array_elements(pg_temp.f('{"facets": true}') -> 'cube') r)::integer, (select count(*)::integer from want));
select test.eq('only with a photo', (pg_temp.f('{"attrs": {"has": "photo"}}') ->> 'total') || ' ' || (pg_temp.f('{"attrs": {"has": "photo,price"}}') ->> 'total') || ' ' || (pg_temp.f('{"attrs": {"has": "photo,cake"}}') ->> 'total'), '80 60 0');
select test.eq('a filter of the category leaves the counts of the others as they are', (select jsonb_agg(c order by c ->> 'id') from jsonb_array_elements(app.api('feed', '{"km": 20100, "category": "tools", "attrs": {"kind": "Drills"}}') -> 'cats') c where c ->> 'id' <> 'tools'), (select jsonb_agg(c order by c ->> 'id') from jsonb_array_elements(app.api('feed', '{"km": 20100}') -> 'cats') c where c ->> 'id' <> 'tools'));
-- a chain: the nearest branch, and in a small circle the branch of the town itself
update app.source_business set website = 'https://speedchain.example.test/' where source_ref in ('speed1', 'speed3');
update app.source_business set lng = -60.35 where source_ref = 'speed3'; update app.source_business set lng = -60.4 where source_ref = 'speed1';
select test.eq('all of a chain comes from its nearest branch', (select count(*)::integer from jsonb_array_elements(pg_temp.f('{"km": 50, "per": 48}') -> 'rows') r where r ->> 'by' in ('Speed Shop 1')), 0);
select test.eq('the first card of a town is of the branch in it', pg_temp.f('{"km": 50, "per": 1, "min": 1000}') #>> '{rows,0,by}', 'Speed Shop 1');
-- a listing in another currency is compared in the site's own
select test.mk_listing(:'li', 'Speed encyclopedia') as ls \gset
select app.listing_submit(:'ls', :'li');
set session_replication_role = replica;
update app.listing set status = 'published', place_id = 'speedton', category_id = 'books-media', price_day_cents = 4000, published_at = now() where id = :'ls';
insert into app.fx_rate (currency, day, per_base, source) values ('EUR', '2020-01-01', 0.5, 'manual') on conflict do nothing;
set session_replication_role = origin;
select test.eq('in the site''s own currency its price is its price', (pg_temp.f('{"src": "listing", "min": 4000, "max": 4000}') ->> 'total')::integer, 1);
update app.account set currency = 'EUR' where id = :'li';
select test.eq('in another one it is converted', (pg_temp.f(format('{"src": "listing", "min": %s, "max": %s}', app.to_base(4000, 'EUR'), app.to_base(4000, 'EUR'))) ->> 'total') || ' ' || (app.to_base(4000, 'EUR') <> 4000), '1 true');
-- an item that its shop published as a listing shows once
update app.source_item set listing_id = :'ls' where ref = 'speeditem0021';
select test.eq('an item with its own listing is left to the listing', (pg_temp.f('{"km": 150}') ->> 'total')::integer, 15);
update app.listing set status = 'paused' where id = :'ls';
select test.eq('and comes back when the listing is off', (pg_temp.f('{"km": 150}') ->> 'total')::integer, 16);
