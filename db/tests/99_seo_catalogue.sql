-- 0091 SEO catalogue: items, places, terms, the live-listing facts, and the lists every sitemap file is worked out from (0220).
select test.suite('seo_catalogue');
select test.ok('the starter catalogue is loaded in every new category', (select count(distinct category_id) from app.seo_item) >= 17);
select test.ok('every category has an estimate model', not exists (select 1 from app.category c where not exists (select 1 from app.seo_category_model m where m.category_id = c.id)));
select test.ok('the item read answers nothing for an unknown item', app.api('seo_item', '{"slug": "no-such-item"}') is null);
-- 0161: the words people type
select test.eq('a common word goes to the item that stands for it', app.api('seo_item', '{"slug": "ladder"}') ->> 'moved', 'extension-ladder');
select test.ok('and the answer has a category for a site that does not know it', app.api('seo_item', '{"slug": "ladder"}') @> jsonb_build_object('hidden', true, 'category_id', (select category_id from app.seo_item where slug = 'extension-ladder')));
select test.eq('a cottage goes to the stays', app.api('seo_item', '{"slug": "cottage"}') ->> 'category_id', 'stays');
select test.ok('a word whose item is not loaded answers nothing', app.api('seo_item', '{"slug": "jet-ski"}') is null);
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

-- the live numbers of a place are its real listings
update app.setting set value = 'false' where key in ('require_lister_approval', 'id_check_on', 'payout_auto');
select app.api('account_register', '{"email": "seolister@example.test", "name": "Sia Lister", "password_hash": "x"}') ->> 'id' as l \gset
update app.account set email_verified_at = now(), lister_status = 'approved' where id = :'l';
do $$ declare l uuid := (select id from app.account where email = 'seolister@example.test'); i integer; begin
  for i in 1..3 loop
    insert into app.listing (account_id, status, slug, title, category_id, place_id, condition, description, price_day_cents, published_at)
      values (l, 'published', 'seo-gate-' || i, 'Gate test washer ' || i, 'tools', 'seo-testville', 'good', 'A clean washer for the gate test, ready to go.', (array[3500, 4000, 4500])[i], now());
  end loop; end $$;
select test.eq('the live read gives the real median', (app.api('seo_item', '{"slug": "pressure-washer", "place": "canada-ontario-test-annex"}') #>> '{live,median_cents}')::integer, 4000);
-- 0220 (almash REQ-134, the owner: "offering every single page"): nothing is held back for being thin, far away or without a listing
select app.api('seo_lists', '{}') as lists \gset
select test.eq('every item a visitor can open is offered', jsonb_array_length(:'lists'::jsonb -> 'items'), (select count(*)::integer from app.seo_item where hidden_reason is null));
select test.ok('an item with few facts too', :'lists'::jsonb -> 'items' @> '[["jigsaw", "tools"]]');
select test.ok('a neighbourhood and a coming soon place too', :'lists'::jsonb -> 'places' ? 'canada-ontario-test-annex' and :'lists'::jsonb -> 'places' ? 'france-paris-test-quarter');
select test.ok('open places come first', (:'lists'::jsonb -> 'places' ->> 0) like 'canada-%' and (:'lists'::jsonb #>> '{countries,0}') = 'canada');
select test.eq('the places are every state and province, Canadian cities and neighbourhoods with a census population', jsonb_array_length(:'lists'::jsonb -> 'places')::bigint, (select count(*) from app.geo_place where feature = 'region' or (country = 'CA' and (feature = 'city' or (feature = 'neighbourhood' and population is not null)))));
select test.ok('a rental length is no page', not exists (select 1 from jsonb_array_elements(:'lists'::jsonb -> 'terms') t where t ->> 'kind' = 'duration') and jsonb_array_length(:'lists'::jsonb -> 'terms') > 3);
select test.ok('the gates and their settings are gone', to_regprocedure('app.seo_gated_pairs()') is null and not exists (select 1 from app.setting where key in ('seo_scope', 'seo_item_min_facts', 'seo_min_shops', 'seo_shop_min_facts')));
-- a neighbourhood with no census population is no page (the site sends it to its town)
update app.geo_place set population = null where slug = 'canada-ontario-test-annex';
select test.ok('a neighbourhood without a population is not offered', not app.api('seo_lists', '{}') -> 'places' ? 'canada-ontario-test-annex');
update app.geo_place set population = 1000 where slug = 'canada-ontario-test-annex';
-- one name, one item: the second entry of a name becomes another word for the first
insert into app.seo_item (slug, category_id, kind, name, source, facts) values ('pressure-washer-outdoor', 'tools', 'type', 'Pressure Washer', 'Shopify product taxonomy', '{}'), ('pressure-washer-book', (select category_id from app.seo_item where kind = 'book' union all select 'tools' limit 1), 'book', 'Pressure washer', 'Open Library', '{}');
insert into app.seo_alias (slug, to_slug) values ('test-jet-washer', 'pressure-washer-outdoor');
select app.seo_refresh_vs_rank(); select app.seo_refresh_vs_rank();
select test.eq('a thing listed twice is one page', app.api('seo_item', '{"slug": "pressure-washer-outdoor"}') ->> 'moved', 'pressure-washer');
select test.eq('a word for the second goes straight to the first', app.api('seo_item', '{"slug": "test-jet-washer"}') ->> 'moved', 'pressure-washer');
select test.ok('the first and a book of that name stay', app.api('seo_item', '{"slug": "pressure-washer"}') ? 'item' and app.api('seo_item', '{"slug": "pressure-washer-book"}') ? 'item');
delete from app.seo_alias where slug in ('test-jet-washer', 'pressure-washer-outdoor'); delete from app.seo_item where slug in ('pressure-washer-outdoor', 'pressure-washer-book');

-- 0098: ranked comparison pool, item vs item in a place, regions as places, one count of every page
select app.seo_refresh_vs_rank();
select test.ok('popular items lead their category pool', (select vs_rank from app.seo_item where slug = 'pressure-washer') <= 20);
select test.ok('a book never enters the comparison pool', not exists (select 1 from app.seo_item where kind = 'book' and vs_rank is not null));
select test.eq('the pool of a category has no gaps', (select count(*) from app.seo_item where category_id = 'tools' and vs_rank is not null), (select max(vs_rank) from app.seo_item where category_id = 'tools')::bigint);
select test.ok('the item read carries the pool size and the item rank', app.api('seo_item', '{"slug": "pressure-washer"}') ->> 'vs_pool' = '280' and app.api('seo_item', '{"slug": "pressure-washer"}') ->> 'lend_pool' = '300' and (app.api('seo_item', '{"slug": "pressure-washer"}') #>> '{item,vs_rank}') is not null);
select test.ok('a region is a place an item page can name, with no live listings', (app.api('seo_item', '{"slug": "pressure-washer", "place": "canada-ontario"}') #>> '{place,feature}') = 'region'
  and (app.api('seo_item', '{"slug": "pressure-washer", "place": "canada-ontario"}') #>> '{live,count}')::integer = 0);
select test.ok('a country is still not a place for an item page', app.api('seo_item', '{"slug": "pressure-washer", "place": "canada"}') is null);
select test.ok('an id, a count or a group name is not a fact a reader learns', app.seo_fact_count(row('x', 'tools', 'type', 'X', null, null, '', '{"wikidata_id": "Q1", "sitelinks": 40, "group": "drill", "also_called": ["a", "b"]}'::jsonb, false, 'x', null, null, now(), 0, null, null, null, null)::app.seo_item) = 3);

-- REQ-027: no item outside the pool has a place page
update app.setting set value = '0' where key = 'seo_vs_pool';
select test.ok('an item outside the pool has no place page, only its plain page', app.api('seo_item', '{"slug": "pressure-washer", "place": "canada-ontario-toronto"}') is null and app.api('seo_item', '{"slug": "pressure-washer"}') is not null);
update app.setting set value = '280' where key = 'seo_vs_pool';
