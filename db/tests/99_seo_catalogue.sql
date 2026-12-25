-- 0091 SEO catalogue: items, places, terms, the live-listing facts and the index gate.
select test.suite('seo_catalogue');
select test.ok('the starter catalogue is loaded in every new category', (select count(distinct category_id) from app.seo_item) >= 17);
select test.ok('every category has an estimate model', not exists (select 1 from app.category c where not exists (select 1 from app.seo_category_model m where m.category_id = c.id)));
select test.ok('a popular starter item passes the fact gate and a plain one does not',
  (select app.seo_fact_count(i) >= app.setting_int('seo_item_min_facts') from app.seo_item i where slug = 'pressure-washer')
  and (select app.seo_fact_count(i) < app.setting_int('seo_item_min_facts') from app.seo_item i where slug = 'jigsaw'));
select test.ok('the item read answers nothing for an unknown item', app.api('seo_item', '{"slug": "no-such-item"}') is null);
-- 0161: the words people type
select test.eq('a common word goes to the item that stands for it', app.api('seo_item', '{"slug": "ladder"}') ->> 'moved', 'extension-ladder');
select test.ok('and the answer has a category for a site that does not know it', app.api('seo_item', '{"slug": "ladder"}') @> jsonb_build_object('hidden', true, 'category_id', (select category_id from app.seo_item where slug = 'extension-ladder')));
select test.eq('a cottage goes to the stays', app.api('seo_item', '{"slug": "cottage"}') ->> 'category_id', 'stays');
select test.ok('a word whose item is not loaded answers nothing', app.api('seo_item', '{"slug": "jet-ski"}') is null);
select test.ok('rent or buy and what one earns are listed', app.api('seo_sitemap', '{"kind": "buy"}')::text like '%"extension-ladder"%' and app.api('seo_sitemap', '{"kind": "earn"}')::text like '%"extension-ladder"%');
select test.ok('and counted', (app.api('seo_sitemap', '{"kind": "files"}') ->> 'buy')::integer = jsonb_array_length(app.api('seo_sitemap', '{"kind": "buy"}')));
select test.eq('the item read names the category and the estimate model', app.api('seo_item', '{"slug": "pressure-washer"}') #>> '{category,id}', 'tools');
select test.ok('the item read carries the commission setting', (app.api('seo_item', '{"slug": "pressure-washer"}') ->> 'commission_percent')::integer = app.setting_int('lister_commission_percent'));
select test.ok('the catalogue read pages by letter', (app.api('seo_catalogue', '{"category": "tools", "letter": "C"}') ->> 'total')::integer >= 2);
select test.ok('the terms read has all four kinds', (select count(distinct t ->> 'kind') from jsonb_array_elements(app.api('seo_terms', '{}')) t) = 4);

-- places: Canada is open, a country the importer adds later is coming soon
-- a pickup area far from every other test's listings, so the counts below are only this file's
insert into app.place (id, name, official_name, area, csd_type, lat, lng) values ('seo-testville', 'Seo Testville', 'Seo Testville, Town of', 'Test Area', 'Town', 48.00000, -90.00000);
insert into app.geo_place (slug, country, admin1, feature, name, region_name, lat, lng, population, geoname_id)
  values ('canada-ontario-test-annex', 'CA', '08', 'neighbourhood', 'Test Annex', 'Ontario', 48.01000, -90.01000, 1000, 900000001),
         ('france', 'FR', null, 'country', 'France', null, 46.00000, 2.00000, null, 900000002),
         ('france-paris', 'FR', '75', 'region', 'Paris', 'Paris', 48.85000, 2.35000, null, 900000003),
         ('france-paris-test-quarter', 'FR', '75', 'region', 'Test Quarter', 'Paris', 48.86000, 2.36000, 500, 900000004);
select test.throws('a city outside Canada is refused', $$insert into app.geo_place (slug, country, admin1, feature, name, geoname_id) values ('france-paris-lyon', 'FR', '75', 'city', 'Lyon', 900000005)$$, 'geo_place_canada_only');
select test.throws('a neighbourhood outside Canada is refused', $$insert into app.geo_place (slug, country, admin1, feature, name, geoname_id) values ('united-states-new-york-soho', 'US', 'NY', 'neighbourhood', 'Soho', 900000006)$$, 'geo_place_canada_only');
select test.ok('a Canadian place is open', (app.api('seo_geo', '{"slug": "canada-ontario-test-annex"}') ->> 'open')::boolean);
select test.ok('a place outside Canada is coming soon', not (app.api('seo_geo', '{"slug": "france"}') ->> 'open')::boolean and not (app.api('seo_geo', '{"slug": "france-paris-test-quarter"}') ->> 'open')::boolean);
select test.ok('the country list puts open countries first', app.api('seo_geo', '{}') #>> '{countries,0,code}' = 'CA');
select test.eq('a country lists its regions', jsonb_array_length(app.api('seo_geo', '{"slug": "canada"}') -> 'regions'), 13);
select test.eq('the region hub lists the place by letter', (app.api('seo_geo', '{"slug": "canada-ontario", "letter": "T"}') ->> 'total')::integer, 1);

-- the inventory gate: three live listings near the place turn it on, two do not
update app.setting set value = 'false' where key in ('require_lister_approval', 'id_check_on', 'payout_auto');
select app.api('account_register', '{"email": "seolister@example.test", "name": "Sia Lister", "password_hash": "x"}') ->> 'id' as l \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id = :'l';
do $$ declare l uuid := (select id from app.account where email = 'seolister@example.test'); i integer; begin
  for i in 1..2 loop
    insert into app.listing (account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at)
      values (l, 'published', 'seo-gate-' || i, 'Gate test washer ' || i, 'tools', 'seo-testville', 'good', 'A clean washer for the gate test, ready to go.', 3000 + i * 500, now());
  end loop; end $$;
select test.eq('two listings leave the place below the gate', (select count(*) from app.seo_gated_pairs() where slug = 'canada-ontario-test-annex'), 0::bigint);
insert into app.listing (account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at)
  select id, 'published', 'seo-gate-3', 'Gate test washer 3', 'tools', 'seo-testville', 'good', 'A clean washer for the gate test, ready to go.', 4500, now() from app.account where email = 'seolister@example.test';
select test.eq('three listings put the place and category over the gate', (select n from app.seo_gated_pairs() where slug = 'canada-ontario-test-annex' and category_id = 'tools'), 3::bigint);
select test.eq('the live read gives the real median', (app.api('seo_item', '{"slug": "pressure-washer", "place": "canada-ontario-test-annex"}') #>> '{live,median_cents}')::integer, 4000);
select test.ok('the sitemap lists the gated place', app.api('seo_sitemap', '{"kind": "places"}')::text like '%canada-ontario-test-annex%');
select test.ok('the sitemap lists the item in the gated place', app.api('seo_sitemap', '{"kind": "pairs"}')::text like '%"place": "canada-ontario-test-annex"%');
select test.ok('a coming soon place never enters the sitemap', app.api('seo_sitemap', '{"kind": "places"}')::text not like '%france-paris-test-quarter%');
update app.setting set value = '"core"' where key = 'seo_scope';
select test.ok('in core scope an item that is not popular is not in the sitemap', app.api('seo_sitemap', '{"kind": "items"}')::text not like '%"jigsaw"%' and app.api('seo_sitemap', '{"kind": "items"}')::text like '%"pressure-washer"%');
update app.setting set value = '"full"' where key = 'seo_scope';
select test.ok('full scope still holds back an item with too few facts', app.api('seo_sitemap', '{"kind": "items"}')::text not like '%"jigsaw"%');
update app.setting set value = '"core"' where key = 'seo_scope';
select test.ok('core scope holds the item, occasion and place grid back', app.api('seo_sitemap', '{"kind": "grid"}')::text = '[]');
update app.setting set value = '"full"' where key = 'seo_scope';
select test.ok('full scope lists the grid for a gated place only', app.api('seo_sitemap', '{"kind": "grid"}')::text like '%"place": "canada-ontario-test-annex"%' and app.api('seo_sitemap', '{"kind": "grid"}')::text not like '%france-paris-test-quarter%');
select test.ok('a season only pairs with an item that has that season', app.api('seo_sitemap', '{"kind": "grid"}')::text not like '%"item": "snow-blower", "term": "summer"%');
select test.ok('the count read says how many pages the grammar can answer', (app.api('seo_sitemap', '{"kind": "count"}') ->> 'addressable')::bigint > 0);
update app.setting set value = '"core"' where key = 'seo_scope';
-- a neighbourhood with no census population is not indexable, even with enough listings; a city is not held back by it
select test.ok('a populated neighbourhood is indexable', (app.api('seo_geo', '{"slug": "canada-ontario-test-annex"}') ->> 'indexable')::boolean);
update app.geo_place set population = null where slug = 'canada-ontario-test-annex';
select test.eq('without a population the neighbourhood leaves the gated pairs', (select count(*) from app.seo_gated_pairs() where slug = 'canada-ontario-test-annex'), 0::bigint);
select test.ok('without a population the place payload says not indexable', not (app.api('seo_geo', '{"slug": "canada-ontario-test-annex"}') ->> 'indexable')::boolean);
update app.geo_place set population = 1000 where slug = 'canada-ontario-test-annex';

-- 0098: ranked comparison pool, item vs item in a place, regions as places, one count of every page
select app.seo_refresh_vs_rank();
select test.ok('popular items lead their category pool', (select vs_rank from app.seo_item where slug = 'pressure-washer') <= 20);
select test.ok('a book never enters the comparison pool', not exists (select 1 from app.seo_item where kind = 'book' and vs_rank is not null));
select test.eq('the pool of a category has no gaps', (select count(*) from app.seo_item where category_id = 'tools' and vs_rank is not null), (select max(vs_rank) from app.seo_item where category_id = 'tools')::bigint);
select test.ok('the item read carries the pool size and the item rank', app.api('seo_item', '{"slug": "pressure-washer"}') ->> 'vs_pool' = '280' and app.api('seo_item', '{"slug": "pressure-washer"}') ->> 'lend_pool' = '300' and (app.api('seo_item', '{"slug": "pressure-washer"}') #>> '{item,vs_rank}') is not null);
select test.ok('a region is a place an item page can name, never indexable, with no live listings', (app.api('seo_item', '{"slug": "pressure-washer", "place": "canada-ontario"}') #>> '{place,feature}') = 'region'
  and not (app.api('seo_item', '{"slug": "pressure-washer", "place": "canada-ontario"}') #>> '{place,indexable}')::boolean
  and (app.api('seo_item', '{"slug": "pressure-washer", "place": "canada-ontario"}') #>> '{live,count}')::integer = 0);
select test.ok('a country is still not a place for an item page', app.api('seo_item', '{"slug": "pressure-washer", "place": "canada"}') is null);
select test.eq('the count of places: every state and province, Canadian cities and neighbourhoods with a census population', (app.seo_addressable() ->> 'places')::bigint, (select count(*) from app.geo_place where feature = 'region' or (country = 'CA' and (feature = 'city' or (feature = 'neighbourhood' and population is not null)))));
select test.eq('the total is the sum of its families', (app.seo_addressable() ->> 'total')::numeric, (select sum(v::numeric) from jsonb_each_text(app.seo_addressable() -> 'families') f(k, v)));
select test.ok('the count read carries the addressable total and its parts', (app.api('seo_sitemap', '{"kind": "count"}') ->> 'addressable')::bigint = (app.seo_addressable() ->> 'total')::bigint and app.api('seo_sitemap', '{"kind": "count"}') -> 'parts' -> 'families' is not null);
update app.setting set value = '1' where key = 'seo_vs_pool';
select test.eq('a pool of one leaves no pair to compare', (app.seo_addressable() ->> 'vs_pairs')::bigint, 0::bigint);
update app.setting set value = '280' where key = 'seo_vs_pool';
update app.setting set value = '"full"' where key = 'seo_scope';
select test.ok('full scope lists a popular pair in a gated place in canonical order', app.api('seo_sitemap', '{"kind": "vsplace"}')::text like '%"item": "cordless-drill", "other": "pressure-washer", "place": "canada-ontario-test-annex"%');
select test.ok('a coming soon place never gets a comparison in the sitemap', app.api('seo_sitemap', '{"kind": "vsplace"}')::text not like '%france-paris-test-quarter%');
select test.ok('the sitemap never lists a pair twice or against itself', not exists (select 1 from jsonb_array_elements(app.api('seo_sitemap', '{"kind": "vsplace"}')) x where x ->> 'item' >= x ->> 'other'));
update app.setting set value = '"core"' where key = 'seo_scope';
select test.eq('core scope holds the comparison grid back', app.api('seo_sitemap', '{"kind": "vsplace"}')::text, '[]');
select test.ok('an id, a count or a group name is not a fact a reader learns', app.seo_fact_count(row('x', 'tools', 'type', 'X', null, null, '', '{"wikidata_id": "Q1", "sitelinks": 40, "group": "drill", "also_called": ["a", "b"]}'::jsonb, false, 'x', null, null, now(), 0, null, null, null, null)::app.seo_item) = 3);

-- /lend: the supply family for people who post items
select test.eq('four angles a pool item', (app.seo_addressable() ->> 'lend_pages')::bigint, 4 * (select count(*) from app.seo_item where vs_rank <= 500));
select test.ok('the lend pages sit in the families and the total', (app.seo_addressable() #>> '{families,lend_in_place}')::numeric = (app.seo_addressable() ->> 'lend_pages')::numeric * (app.seo_addressable() ->> 'places')::numeric);
select test.ok('core scope lists the lend pages of popular items without a place', app.api('seo_sitemap', '{"kind": "lend"}')::text like '%"angle": "earnings"%' and app.api('seo_sitemap', '{"kind": "lend"}')::text not like '%canada-ontario-test-annex%');
update app.setting set value = '"full"' where key = 'seo_scope';
select test.ok('full scope lists the lend pages in a gated place and never a coming soon place', app.api('seo_sitemap', '{"kind": "lend"}')::text like '%"item": "pressure-washer", "angle": "safety", "place": "canada-ontario-test-annex"%' and app.api('seo_sitemap', '{"kind": "lend"}')::text not like '%france-paris-test-quarter%');
update app.setting set value = '"core"' where key = 'seo_scope';
select test.ok('the count read carries the lend pages', (app.api('seo_sitemap', '{"kind": "count"}') ->> 'lend')::bigint >= 4);
-- REQ-027: a foreign state or province is a coming soon place (never indexable), and no item outside the pool has a place page
select test.ok('a foreign state or province page is never indexable', not coalesce((app.api('seo_item', '{"slug": "pressure-washer", "place": "france-ile-de-france"}') #>> '{place,indexable}')::boolean, false));
update app.setting set value = '0' where key = 'seo_vs_pool';
select test.ok('an item outside the pool has no place page, only its plain page', app.api('seo_item', '{"slug": "pressure-washer", "place": "canada-ontario-toronto"}') is null and app.api('seo_item', '{"slug": "pressure-washer"}') is not null);
update app.setting set value = '280' where key = 'seo_vs_pool';
-- 0122: the sitemap index reads its counts without counting the whole grammar
select test.ok('the files read has the same counts as the full count and no grammar size', (app.api('seo_sitemap', '{"kind": "count"}') - 'addressable' - 'parts') = (app.api('seo_sitemap', '{"kind": "files"}') - 'addressable') and app.api('seo_sitemap', '{"kind": "files"}') ->> 'addressable' = '0');
