-- 0143 REQ-031: stays, boats, jet skis and chauffeurs posted here, our feed, the items of Boook.ca, and the car rule.
select test.suite('supply_feeds');
select test.mk_account('Sal') as sal \gset
update app.account set lister_status = 'approved', lister_type = 'individual', email_verified_at = now() where id = :'sal';
select test.mk_listing(:'sal', 'Lakeside cabin for four', 3, 'stays', 'toronto', '150') as cabin \gset
select test.mk_listing(:'sal', 'Jet ski for two riders', 3, 'boats-watercraft', 'toronto', '220') as jet \gset
select test.mk_listing(:'sal', 'Airport driver with a sedan', 3, 'chauffeur', 'toronto', '180') as drv \gset
select test.mk_listing(:'sal', 'Life jackets, set of four', 3, 'boats-watercraft', 'toronto', '10') as vest \gset
select test.mk_listing(:'sal', '2021 Honda Civic', 3, 'vehicles-trailers', 'toronto', '60') as car \gset
select test.eq('a stay waits for a person to check it, like a boat', app.listing_submit(:'cabin', :'sal') ->> 'reason', 'listing_approval');
select test.eq('a boat in the GTA is taken too', app.listing_submit(:'jet', :'sal') ->> 'status', 'review');
select test.eq('a car is not published: the lister is told where it goes', app.listing_submit(:'car', :'sal') ->> 'reason', 'car');
select test.eq('its draft stays', (select status from app.listing where id = :'car'), 'draft');
select test.throws('staff cannot publish it by mistake', format($$select app.listing_publish('%s')$$, :'car'), 'CarmaCars.ca');
select test.eq('what is a car and what is not', (select string_agg(app.is_car(c, t)::text, ',' order by n) from (values (1, 'vehicles-trailers', 'Cargo van for a move'), (2, 'vehicles-trailers', 'Utility trailer for a car'), (3, 'tools', 'Honda generator'), (4, 'sports', '2020 Toyota Corolla'), (5, 'baby-kids', 'Car seat'), (6, 'chauffeur', 'Black SUV with driver'), (7, 'vehicles-trailers', 'Pickup truck'), (8, 'tools', 'Hand truck')) v(n, c, t)), 'true,false,false,true,false,false,true,false');
select app.listing_publish(x::uuid) from unnest(array[:'cabin', :'jet', :'drv', :'vest']) x;

select app.api('supply_feed', '{}') as feed \gset
select test.eq('our feed carries the three kinds, never the life jackets', (select string_agg(i ->> 'kind', ',' order by i ->> 'kind') from jsonb_array_elements(:'feed'::jsonb -> 'items') i where i ->> 'business' = 'Sal'), 'chauffeur,jet_ski,stay');
select test.eq('a stay is priced by the night', (select i ->> 'price_unit' from jsonb_array_elements(:'feed'::jsonb -> 'items') i where i ->> 'id' = :'cabin'), 'night');
select test.ok('no private data', :'feed' !~* 'sal@|account_id|pickup_|phone|email');
select test.ok('the position is the town, to two decimals', (select (i ->> 'lat') ~ '^-?[0-9]+\.[0-9]{2}$' from jsonb_array_elements(:'feed'::jsonb -> 'items') i where i ->> 'id' = :'cabin'));
select test.eq('the cursor goes on after an item', (select count(*) from jsonb_array_elements(app.api('supply_feed', jsonb_build_object('cursor', (select max(i ->> 'id') from jsonb_array_elements(:'feed'::jsonb -> 'items') i))) -> 'items')), 0::bigint);

-- the other site's items
select '{"home": "boook", "items": [
  {"id": "b1", "kind": "stay", "title": "Sample cottage", "business": "Sample Stays", "town": "Toronto", "region": "ON", "country": "CA", "lat": 43.65, "lng": -79.38, "price_cents": 12000, "price_unit": "night", "photos": ["https://boook.ca/p/1.jpg"], "url": "https://boook.ca/l/b1", "claimed": false, "updated_at": "2026-12-01T00:00:00Z"},
  {"id": "b2", "kind": "boat", "title": "Sample pontoon", "business": "Sample Marina", "town": "Nowhere Bay", "region": "ON", "country": "CA", "lat": 43.66, "lng": -79.39, "price_cents": null, "price_unit": null, "photos": [], "url": "https://boook.ca/l/b2", "claimed": true, "updated_at": "2026-12-01T00:00:00Z"},
  {"id": "b3", "kind": "car", "title": "Sample car", "business": "X", "region": "ON", "url": "https://boook.ca/l/b3", "updated_at": "2026-12-01T00:00:00Z"}]}' as page \gset
select test.eq('two items come in, a car never', (app.api('feed_save', :'page') ->> 'shown')::integer, 2);
select test.eq('each is filed under a town here', (select string_agg(place_id, ',') from (select place_id from app.feed_item where home = 'boook' order by id) x), 'toronto,toronto');
select test.eq('the list shows both sites, ours first', (select string_agg(r ->> 'home', ',') from jsonb_array_elements(app.api('supply_items', '{"kind": "stay", "place_id": "toronto"}') -> 'rows') r where r ->> 'business' in ('Sal', 'Sample Stays')), 'ajar,boook');
select test.ok('it opens on its own site', app.api('supply_items', '{"q": "pontoons"}')::text like '%https://boook.ca/l/b2%');
select test.eq('a price limit leaves out dearer ones and ones with no price', (app.api('supply_items', '{"home": "boook", "max": "130"}') ->> 'total')::integer, 1);
select test.ok('none of them goes out in our feed', app.api('supply_feed', '{}')::text not like '%boook.ca%');
select app.api('feed_save', '{"home": "boook", "error": "the boook feed answered 404"}');
select test.eq('a failed read hides nothing', (app.api('supply_items', '{"home": "boook"}') ->> 'total')::integer, 2);
select test.eq('a complete read that misses one hides it', (app.api('feed_save', jsonb_build_object('home', 'boook', 'items', jsonb_build_array(:'page'::jsonb #> '{items,0}'))) ->> 'hidden')::integer, 1);
select test.ok('hidden, not deleted', exists (select 1 from app.feed_item where id = 'b2' and hidden_at is not null));
select app.api('feed_save', :'page');
select test.eq('and back when it returns', (app.api('supply_items', '{"home": "boook"}') ->> 'total')::integer, 2);
