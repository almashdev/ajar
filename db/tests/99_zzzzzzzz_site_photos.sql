-- 0164 (platform REQ-129, REQ-118): the photos of a shop's own website: what is saved, where they show, and how they go. Its own
-- town; made-up names on example addresses only.
select test.suite('photos of a shop''s own website');
insert into app.place (id, name, region, lat, lng, gta, active, shop_town, official_name, tier, area, csd_type) values ('photoville', 'Photoville', 'NL', 47.0, -53.0, false, true, false, 'Photoville', 'single', 'NL', 'Town');
create function pg_temp.id(p text) returns uuid language sql as $$ select id from app.source_business where source_ref = 'photo-' || p $$;
create function pg_temp.shot(p_ref text, p_photos jsonb, p_more jsonb default '{}') returns jsonb language sql as $$ select jsonb_build_object('ref', 'photoitem' || p_ref, 'title', 'Sample photo tent ' || p_ref, 'tag', 'party', 'day', 5000, 'url', 'https://tents.example.test/' || p_ref, 'photos', p_photos, 'photo_url', 'https://tents.example.test/gallery/' || p_ref) || p_more $$;
create function pg_temp.save(p_ids text[], p_items jsonb, p_more jsonb default '{}') returns jsonb language sql as $$ select app.source_site_save(jsonb_build_object('ids', (select jsonb_agg(pg_temp.id(x)) from unnest(p_ids) x), 'state', 'ok', 'reader', 4, 'items', p_items) || p_more) $$;
create function pg_temp.row(p_ref text) returns jsonb language sql as $$ select r from jsonb_array_elements(app.api('feed', '{"place": "photoville", "km": 40, "per": 48}') -> 'rows') r where r ->> 'title' = 'Sample photo tent ' || p_ref $$;
create function pg_temp.item(p_shop text, p_ref text) returns uuid language sql as $$ select id from app.source_item where business_id = pg_temp.id(p_shop) and ref = 'photoitem' || p_ref $$;
select test.mk_account('photo-shop') as sa \gset
insert into app.source_business (source, source_ref, name, place_id, lat, lng, account_id, listed, slug, website) select 'fixture', 'photo-' || r, n, 'photoville', la, -53.0, :'sa', l, 'photo-' || r, w
  from (values ('one', 'Sample Photo Tents', 47.01, true, 'https://tents.example.test/'), ('two', 'Sample Photo Tents North', 47.09, true, 'https://www.tents.example.test/north'), ('other', 'Sample Other Rentals', 47.02, true, 'https://other.example.test/')) v(r, n, la, l, w);
update app.setting set value = 'true' where key = 'sourcing_on';

-- what is saved
select pg_temp.save('{one,two}', jsonb_build_array(
  pg_temp.shot('aa', '["https://cdn.example.test/2.jpg", "https://cdn.example.test/1.jpg", "https://cdn.example.test/2.jpg"]'),
  pg_temp.shot('bb', '["http://cdn.example.test/plain.jpg", "https://cdn.example.test/a b.jpg", "https://cdn.example.test/x\"onerror=1", "https://cdn.example.test/<i>", "javascript:alert(1)", null, 7, {"a": 1}, "https://cdn.example.test/good.jpg?w=1&h=2"]', '{"photo_url": "javascript:alert(1)"}'),
  pg_temp.shot('cc', (select jsonb_agg('https://cdn.example.test/' || g) from generate_series(1, 45) g)),
  pg_temp.shot('dd', '"https://cdn.example.test/not-a-list.jpg"'), pg_temp.shot('ee', jsonb_build_array('https://cdn.example.test/' || repeat('x', 600)))));
select test.eq('every photo in the order of the page, each once', (select photos::text || ' ' || photo_url from app.source_item where id = pg_temp.item('one', 'aa')), '{https://cdn.example.test/2.jpg,https://cdn.example.test/1.jpg} https://tents.example.test/gallery/aa');
select test.eq('an address that is not a plain https one is left out, and so is a page that is none', (select photos::text || coalesce(photo_url, '-') from app.source_item where id = pg_temp.item('one', 'bb')), '{https://cdn.example.test/good.jpg?w=1&h=2}-');
select test.eq('at most 30; none when there is no list or the address is too long', (select string_agg(cardinality(photos)::text, ',' order by ref) from app.source_item where business_id = pg_temp.id('one') and ref > 'photoitembb'), '30,0,0');
select test.throws('the table itself refuses a bad address', format($$update app.source_item set photos = '{http://cdn.example.test/1.jpg}' where id = %L$$, pg_temp.item('one', 'aa')), 'violates check');

-- where they show
select test.eq('a card has the first photo and whose it is', (pg_temp.row('aa') ->> 'photo') || ' ' || (pg_temp.row('aa') #>> '{photo_from,name}'), app.own_photo(pg_temp.item('one', 'aa'), 0, 'https://cdn.example.test/2.jpg') || ' Sample Photo Tents');
select test.ok('the credit never links to the business', not (pg_temp.row('aa') -> 'photo_from') ? 'url' and not (pg_temp.row('bb') -> 'photo_from') ? 'url');
select test.ok('a card carries one photo, not the list, and none when there is none', not pg_temp.row('aa') ? 'photos' and pg_temp.row('dd') -> 'photo' = 'null' and pg_temp.row('dd') -> 'photo_from' = 'null');
create function pg_temp.tents(p jsonb) returns text language sql as $$ select string_agg(right(r ->> 'title', 2), ',' order by n) from jsonb_array_elements(app.api('feed', '{"place": "photoville", "km": 40, "per": 48, "src": "shop"}' || p) -> 'rows') with ordinality t(r, n) where r ->> 'title' like 'Sample photo tent %' $$;
select test.eq('the filter for photos of the exact item finds the shop''s items that have one', (select string_agg(x, ',' order by x) from unnest(string_to_array(pg_temp.tents('{"attrs": {"has": "photo"}}'), ',')) x), 'aa,bb,cc');
select test.ok('without the filter they come before the others of the same shop at the same distance', pg_temp.tents('{}') ~ '^(aa|bb|cc),(aa|bb|cc),(aa|bb|cc),(dd|ee),(dd|ee)$', pg_temp.tents('{}'));
select test.eq('and the filter counts them', (select sum((c ->> 'n')::integer) from jsonb_array_elements(app.api('feed', '{"place": "photoville", "km": 40, "src": "shop", "facets": true}') -> 'cube') c where c -> 'f' ? 'has:photo'), 3::bigint);
select test.ok('every card says whose photo it has, or null', not exists (select 1 from jsonb_array_elements(app.api('feed', '{"per": 48}') -> 'rows') r where not r ? 'photo_from' or not r ? 'photo'));
select test.eq('the list of a shop has the first', (select r ->> 'photo' from jsonb_array_elements(app.api('stock', '{"shop": "photo-one"}') -> 'rows') r where r ->> 'title' like '% aa'), app.own_photo(pg_temp.item('one', 'aa'), 0, 'https://cdn.example.test/2.jpg'));
select test.eq('the page of the item has all', app.api('source_items', jsonb_build_object('item_id', pg_temp.item('one', 'aa'))) #>> '{0,photos}', jsonb_build_array(app.own_photo(pg_temp.item('one', 'aa'), 0, 'https://cdn.example.test/2.jpg'), app.own_photo(pg_temp.item('one', 'aa'), 1, 'https://cdn.example.test/1.jpg'))::text);
select test.ok('staff and jobs read the numbers', app.source_photo_counts() @> '{"photo_items": 6, "photos": 66, "photo_shops": 2, "photos_off": 0}' and app.d_sourcing('{}') -> 'totals' @> app.source_photo_counts(), app.source_photo_counts()::text);
update app.setting set value = 'false' where key = 'source_site_photos';
select test.ok('the switch hides them everywhere', pg_temp.row('aa') -> 'photo' = 'null' and app.api('source_items', jsonb_build_object('item_id', pg_temp.item('one', 'aa'))) #> '{0,photos}' = '[]' and app.api('stock', '{"shop": "photo-one"}')::text !~ 'cdn\.example|/media/site/' and not app.source_has_photos(pg_temp.id('one')));
select test.ok('and the filter, its count and the order no longer count them', pg_temp.tents('{"attrs": {"has": "photo"}}') is null and not exists (select 1 from jsonb_array_elements(app.api('feed', '{"place": "photoville", "km": 40, "src": "shop", "facets": true}') -> 'cube') c where c -> 'f' ? 'has:photo'));
update app.setting set value = 'true' where key = 'source_site_photos';

-- the small circle that is tried first finds a photo 10 km farther: page after page, each item once
insert into app.source_business (source, source_ref, name, place_id, lat, lng, account_id, listed, slug, website) select 'fixture', 'photo-' || r, n, 'photoville', la, -53.0, :'sa', true, 'photo-' || r, 'https://' || r || '.example.test/' from (values ('near', 'Sample Near Rentals', 47.03), ('far', 'Sample Far Rentals', 47.162)) v(r, n, la);
select pg_temp.save('{near}', (select jsonb_agg(pg_temp.shot('n' || lpad(g::text, 2, '0'), '[]')) from generate_series(1, 40) g)), pg_temp.save('{far}', (select jsonb_agg(pg_temp.shot('f' || g, '["https://cdn.example.test/f.jpg"]')) from generate_series(1, 9) g));
create function pg_temp.pages() returns setof uuid language sql as $$ select (r ->> 'id')::uuid from generate_series(1, 14) n, jsonb_array_elements(app.api('feed', jsonb_build_object('lat', 47.0, 'lng', -53.0, 'km', 40, 'per', 4, 'src', 'shop', 'page', n)) -> 'rows') r $$;
select test.ok('no item is on two pages, and none is left out', (select count(*) = count(distinct x) and count(*) >= 49 from pg_temp.pages() x), (select count(*) || ' ' || count(distinct x) from pg_temp.pages() x));
delete from app.source_item where business_id in (pg_temp.id('near'), pg_temp.id('far')); update app.source_business set listed = false where id in (pg_temp.id('near'), pg_temp.id('far'));

-- the next read
select pg_temp.save('{one,two}', '[]', '{"state": "down"}');
select test.eq('no answer keeps them', (select cardinality(photos) from app.source_item where id = pg_temp.item('one', 'aa')), 2);
update app.source_item set read_at = now() - interval '1 day' where business_id in (pg_temp.id('one'), pg_temp.id('two'));
select pg_temp.save('{one,two}', jsonb_build_array(pg_temp.shot('aa', '["https://cdn.example.test/new.jpg"]')));
select test.eq('a good read replaces them, and an item that is gone keeps none', (select string_agg(photos::text, ' ' order by ref) from app.source_item where business_id = pg_temp.id('one') and ref in ('photoitemaa', 'photoitembb')), '{https://cdn.example.test/new.jpg} {}');
select pg_temp.save('{one,two}', '[]');
select test.ok('a website that shows nothing to rent keeps no photo and no item', (select photos = '{}' and gone_at is not null from app.source_item where id = pg_temp.item('one', 'aa')));
select pg_temp.save('{one,two}', jsonb_build_array(pg_temp.shot('aa', '["https://cdn.example.test/new.jpg"]')));
select pg_temp.save('{one,two}', '[]', '{"state": "robots"}');
select test.eq('a website that says no loses them at once', (select count(*) from app.source_item where business_id in (pg_temp.id('one'), pg_temp.id('two')) and photos <> '{}'), 0::bigint);
select pg_temp.save('{other}', jsonb_build_array(pg_temp.shot('zz', '["https://cdn.example.test/z.jpg"]')));
update app.source_business set website = 'https://new-other.example.test/' where source_ref = 'photo-other';
select test.eq('another website starts with none', (select photos::text from app.source_item where id = pg_temp.item('other', 'zz')), '{}');

-- which websites are due: an older reader reads once more
create function pg_temp.due() returns text language sql as $$ select string_agg((x ->> 'site') || ' ' || (x ->> 'photos'), ', ' order by x ->> 'site') from jsonb_array_elements(app.source_sites_due('{"region": "NL", "limit": 1000}') -> 'sites') x where x ->> 'site' like '%tents.example.test' $$;
update app.setting set value = '4' where key = 'sourcing_reader';
select test.eq('read by this reader: not due', pg_temp.due(), null);
update app.setting set value = '5' where key = 'sourcing_reader';
select test.eq('a newer reader reads every website once more', pg_temp.due(), 'tents.example.test true');
select pg_temp.save('{one,two}', '[]', '{"state": "down", "reader": 5}');
select test.eq('also one that does not answer is not asked again at once', pg_temp.due(), null);

-- "Remove my photos"
select pg_temp.save('{one,two}', jsonb_build_array(pg_temp.shot('aa', '["https://cdn.example.test/new.jpg"]')));
insert into app.source_claim_mail (business_id, to_email) values (pg_temp.id('one'), 'photo-owner@example.test');
select remove_key as key from app.source_claim_mail where business_id = pg_temp.id('one') \gset
select test.eq('the claim page knows that photos show', app.api('source_claim_peek', jsonb_build_object('token', :'key')) ->> 'photos', 'true');
select test.throws('another link takes nothing off', $$select app.api('source_photos_off', '{"token": "nobody"}')$$, 'expired');
select test.throws('nor does none', $$select app.api('source_photos_off', '{}')$$, 'expired');
select test.eq('the lasting link takes them off', app.api('source_photos_off', jsonb_build_object('token', :'key')) ->> 'business', 'Sample Photo Tents');
select test.ok('at once, for every shop of that website, and the shop stays', pg_temp.row('aa') -> 'photo' = 'null' and pg_temp.row('aa') -> 'photo_from' = 'null' and (select bool_and(photos_off and listed and opted_out_at is null) from app.source_business where source_ref in ('photo-one', 'photo-two')) and app.api('source_claim_peek', jsonb_build_object('token', :'key')) ->> 'photos' = 'false');
select test.eq('pressing again is fine', app.api('source_photos_off', jsonb_build_object('token', :'key')) ->> 'ok', 'true');
select test.eq('it is written down once', (select count(*) from app.activity where object_id = pg_temp.id('one')::text and verb = 'photos_off'), 1::bigint);
select pg_temp.save('{one,two}', jsonb_build_array(pg_temp.shot('aa', '["https://cdn.example.test/new.jpg"]')));
select test.eq('a later read never brings them back', (select count(*) from app.source_item where business_id in (pg_temp.id('one'), pg_temp.id('two')) and photos <> '{}'), 0::bigint);
update app.setting set value = '6' where key = 'sourcing_reader';
select test.eq('and the reader is told not to look', pg_temp.due(), 'tents.example.test false');
update app.setting set value = '5' where key = 'sourcing_reader';

-- the claim link, a visitor's note, and a shop's own account
update app.source_business set website = 'https://third.example.test/', claim_token_hash = app.token_hash('photo-claim'), claim_token_expires_at = now() + interval '1 day' where source_ref = 'photo-other';
select pg_temp.save('{other}', jsonb_build_array(pg_temp.shot('zz', '["https://cdn.example.test/z.jpg"]')));
select app.api('shop_note_create', '{"slug": "photo-other", "kind": "photos", "name": "Olga Sample", "email": "olga@example.test"}');
select id as note from app.shop_note where business_id = pg_temp.id('other') \gset
select test.ok('a visitor''s ask is a To do for Support', exists (select 1 from app.todo where subject = 'shop-note:' || :'note' and title like '%remove the photos of Sample Other%' and priority = 1));
select app.door(test.mk_staff('Pat', 'support'), 'aal2', 'staff_do', 'shop_note_do', jsonb_build_object('id', :'note', 'do', 'photos'));
select test.ok('staff take them off beside "Take the shop off"; the shop stays, the note is done, it is in the activity', (select photos_off and opted_out_at is null from app.source_business where source_ref = 'photo-other') and (select status = 'done' from app.shop_note where id = :'note')
  and exists (select 1 from app.activity where object_id = pg_temp.id('other')::text and verb = 'photos_off') and not exists (select 1 from app.todo where subject = 'shop-note:' || :'note' and done_at is null));
update app.source_business set photos_off = false where source_ref = 'photo-other';
select pg_temp.save('{other}', jsonb_build_array(pg_temp.shot('zz', '["https://cdn.example.test/z.jpg"]')));
select test.throws('an account without a shop has none to take off', format($$select app.api('source_my_photos_off', '{"account_id": "%s"}')$$, :'sa'), 'no rental shop');
select app.api('source_claim', '{"token": "photo-claim"}');
select listing_id as draft from app.source_item where id = pg_temp.item('other', 'zz') \gset
select test.eq('a claim makes a draft without photos: own uploads only', (select l.status || ' ' || (select count(*) from app.listing_photo f where f.listing_id = l.id) from app.listing l where l.id = :'draft'), 'draft 0');
select test.eq('its shop page says that photos of its website show', app.api('shop_mine', jsonb_build_object('account_id', :'sa')) ->> 'site_photos', 'true');
update app.source_business set site_read_at = null where source_ref = 'photo-other';
select test.ok('its website is still read, for the photos', exists (select 1 from jsonb_array_elements(app.source_sites_due('{"region": "NL", "limit": 1000}') -> 'sites') x where x ->> 'site' = 'third.example.test'));
select pg_temp.save('{other}', jsonb_build_array(pg_temp.shot('zz', '["https://cdn.example.test/z2.jpg"]', '{"title": "Another name", "day": 1}'), pg_temp.shot('yy', '["https://cdn.example.test/y.jpg"]')));
select test.eq('and nothing else of a joined shop changes', (select string_agg(title || ' ' || price_day_cents || ' ' || photos::text, ',') from app.source_item where business_id = pg_temp.id('other') and ref is not null), 'Sample photo tent zz 5000 {https://cdn.example.test/z2.jpg}');
set session_replication_role = replica;
update app.listing set status = 'published', slug = 'sample-photo-tent-own', place_id = 'photoville', published_at = now() where id = :'draft';
set session_replication_role = origin;
select test.eq('its own listing stands in place of the item with the website''s photo', (select string_agg((r ->> 'src') || coalesce(' ' || (r ->> 'photo_from'), ''), ',') from jsonb_array_elements(app.api('feed', '{"place": "photoville", "km": 40, "per": 48}') -> 'rows') r where r ->> 'title' like '% zz'), 'listing');
update app.listing set status = 'archived' where id = :'draft';
select app.api('source_my_photos_off', jsonb_build_object('account_id', :'sa'));
select test.eq('the shop takes them off itself', app.api('shop_mine', jsonb_build_object('account_id', :'sa')) ->> 'site_photos' || (select photos::text from app.source_item where id = pg_temp.item('other', 'zz')), 'false{}');
select app.api('source_opt_out', jsonb_build_object('token', :'key'));
select test.ok('a shop that leaves keeps saying no', (select opted_out_at is not null and photos_off from app.source_business where source_ref = 'photo-one'));

-- a homepage that names hundreds of places proves nothing about each of them
insert into app.source_business (source, source_ref, name, place_id, lat, lng, account_id, listed, slug, website) select 'fixture', 'photo-c' || g, 'Sample Chain Place ' || g, 'photoville', 46 + g, -50 - g, :'sa', false, 'photo-c' || g, 'https://chain-' || case when g <= 16 then 'big' else 'small' end || '.example.test/' || g from generate_series(1, 31) g;
create function pg_temp.proven(a integer, b integer) returns integer language sql as $$ select (pg_temp.save(array(select 'c' || g from generate_series(a, b) g), (select jsonb_agg(pg_temp.shot('c' || n, '[]')) from generate_series(1, 3) n), '{"rents": true}') ->> 'proven')::integer $$;
select test.eq('sixteen on one website: none is listed by it', pg_temp.proven(1, 16), 0);
select test.ok('fifteen or fewer may be', pg_temp.proven(17, 31) > 0);

-- the items of Boook.ca
create function pg_temp.boat(p jsonb) returns jsonb language sql as $$ select app.api('feed_save', jsonb_build_object('home', 'boook', 'items', (select jsonb_agg(to_jsonb(f) - 'home' - 'place_id' - 'seen_at' - 'hidden_at' - 'words' - 'title_key' - 'business_key') from app.feed_item f where f.hidden_at is null and f.id <> 'photo-boat')
  || jsonb_build_array('{"id": "photo-boat", "kind": "boat", "title": "Sample photo pontoon", "business": "Sample Photo Marina", "town": "Photoville", "region": "NL", "lat": 47.0, "lng": -53.0, "photos": ["https://boook.ca/a.jpg"], "url": "https://boook.ca/l/photo-boat", "updated_at": "2026-12-01T10:00:00Z"}'::jsonb || p))) $$;
create function pg_temp.pontoon() returns text language sql as $$ select concat_ws(' ', r ->> 'photo', r #>> '{photo_from,name}', r #>> '{photo_from,url}') from jsonb_array_elements(app.api('feed', '{"place": "photoville", "km": 40, "src": "boook"}') -> 'rows') r where r ->> 'title' = 'Sample photo pontoon' $$;
select pg_temp.boat('{}');
select test.eq('a feed that does not say whose photo it is still works', pg_temp.pontoon(), 'https://boook.ca/a.jpg');
select pg_temp.boat('{"photo_from": {"name": "Sample Photo Marina", "url": "https://marina.example.test/boats", "more": "x"}}') as bs \gset
select test.eq('a credit alone is a change', (:'bs'::jsonb ->> 'changed') || ' ' || pg_temp.pontoon(), '1 https://boook.ca/a.jpg Sample Photo Marina https://marina.example.test/boats');
select test.eq('the same again is none', pg_temp.boat('{"photo_from": {"name": "Sample Photo Marina", "url": "https://marina.example.test/boats"}}') ->> 'changed', '0');
update app.setting set value = 'false' where key = 'source_site_photos';
select test.eq('the switch holds for them too', pg_temp.pontoon(), '');
update app.setting set value = 'true' where key = 'source_site_photos';
select pg_temp.boat('{"photo_from": {"name": "x", "url": "javascript:alert(1)"}}');
select test.eq('a credit that opens no web page is dropped', pg_temp.pontoon(), 'https://boook.ca/a.jpg');
select test.throws('visitors cannot take photos off', $$set local role anon; select app.api_source_photos_off('{}')$$, 'permission denied');
reset role;
update app.setting set value = 'false' where key = 'sourcing_on';
