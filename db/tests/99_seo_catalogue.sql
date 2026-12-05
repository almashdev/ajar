-- 0091 SEO catalogue: items, places, terms, the live-listing facts and the index gate.
select test.suite('seo_catalogue');
select test.ok('the starter catalogue is loaded in every new category', (select count(distinct category_id) from app.seo_item) >= 17);
select test.ok('every category has an estimate model', not exists (select 1 from app.category c where not exists (select 1 from app.seo_category_model m where m.category_id = c.id)));
select test.ok('a popular starter item passes the fact gate and a plain one does not',
  (select app.seo_fact_count(i) >= app.setting_int('seo_item_min_facts') from app.seo_item i where slug = 'pressure-washer')
  and (select app.seo_fact_count(i) < app.setting_int('seo_item_min_facts') from app.seo_item i where slug = 'jigsaw'));
select test.ok('the item read answers nothing for an unknown item', app.api('seo_item', '{"slug": "no-such-item"}') is null);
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
