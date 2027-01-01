-- REQ-031 (0140): shops of every province, what each one rents from its own website, and who may see what. Made-up names on
-- example addresses only.
select test.suite('shop inventory');
update app.setting set value = 'true' where key = 'sourcing_on';
select app.source_towns('{"region": "BC", "towns": [{"name": "Sampleville", "lat": 49.28, "lng": -123.12, "shops": 4}, {"name": "Smallsample", "lat": 49.30, "lng": -123.10, "shops": 1}, {"name": "Far Sample", "lat": 54.5, "lng": -128.6, "shops": 1}]}') as tw \gset
select test.eq('a town with three shops, or one far from any other, gets a place; a small one near it does not', (select string_agg(id, ',' order by id) from app.place where shop_town and region = 'BC'), 'far-sample-bc,sampleville-bc');
select test.ok('such a town is in no member list', not exists (select 1 from app.place where shop_town and active) and not (app.api('site_boot', '{}') -> 'places')::text like '%sampleville-bc%');
select test.eq('running it again adds none', (app.source_towns('{"region": "BC", "towns": [{"name": "Sampleville", "lat": 49.28, "lng": -123.12, "shops": 4}]}') ->> 'new')::integer, 0);
select test.eq('in Ontario a community stays with its municipality', (app.source_towns('{"region": "ON", "towns": [{"name": "Samplehamlet", "lat": 43.80, "lng": -79.50, "shops": 9}]}') ->> 'new')::integer, 0);

select app.api('source_import', '{"place_id": "toronto", "region": "BC", "source": "overture", "data": {"elements": [
  {"type": "overture", "id": "bc1", "lat": 49.281, "lon": -123.121, "listed": true, "tags": {"name": "Sample Coast Party Rentals", "shop": "rental", "rental": "party;bouncy", "website": "https://coast-party.test/", "email": "hidden-inbox@example.test", "phone": "+1 555 010 0201", "addr:city": "Sampleville"}},
  {"type": "overture", "id": "bc2", "lat": 49.301, "lon": -123.101, "listed": true, "tags": {"name": "Sample Peak Tool Rentals", "shop": "rental", "rental": "tools", "website": "https://peak-tools.test/", "addr:city": "Smallsample"}},
  {"type": "overture", "id": "bc3", "lat": 49.290, "lon": -123.110, "listed": false, "tags": {"name": "Sample Mobility Centre", "shop": "rental", "rental": "medical", "website": "https://mobility.test/", "addr:city": "Sampleville"}},
  {"type": "overture", "id": "bc4", "lat": 54.5, "lon": -128.6, "listed": true, "tags": {"name": "Sample Coast Party Rentals North", "shop": "rental", "rental": "party", "website": "https://www.coast-party.test/north", "addr:city": "Far Sample"}}]}}'::jsonb) as im \gset
select test.eq('a province is imported whatever the Toronto setting says', (:'im'::jsonb ->> 'new')::integer, 4);
select test.eq('each shop is filed in its own province', (select string_agg(source_ref || ' ' || place_id || coalesce(' (' || area || ')', ''), ', ' order by source_ref) from app.source_business where source_ref like 'overture/bc%'),
  'overture/bc1 sampleville-bc, overture/bc2 sampleville-bc (Smallsample), overture/bc3 sampleville-bc, overture/bc4 far-sample-bc');
select count(*) as on_live from app.source_business b join app.place p on p.id = b.place_id where p.region = 'ON' and b.listed \gset
select app.source_area_done('{"region": "BC", "release": "2026-12-16.0", "refs": ["overture/bc1", "overture/bc2", "overture/bc3", "overture/bc4"]}') as dn \gset
select test.eq('the end of an area counts it and touches no other', (:'dn'::jsonb ->> 'live') || '/' || (:'dn'::jsonb ->> 'gone') || '/' || (select count(*) = :on_live from app.source_business b join app.place p on p.id = b.place_id where p.region = 'ON' and b.listed)::text, '3/0/true');
select test.eq('the job knows what is in', app.source_areas() #>> '{done,BC,release}', '2026-12-16.0');

-- which websites are due: one entry a site, a chain with all its branches
select id as b1 from app.source_business where source_ref = 'overture/bc1' \gset
select id as b2 from app.source_business where source_ref = 'overture/bc2' \gset
select id as b3 from app.source_business where source_ref = 'overture/bc3' \gset
select id as b4 from app.source_business where source_ref = 'overture/bc4' \gset
select test.eq('a chain is read once', (select string_agg((x ->> 'site') || ' ' || jsonb_array_length(x -> 'ids'), ', ' order by x ->> 'site') from jsonb_array_elements(app.source_sites_due('{"region": "BC"}') -> 'sites') x), 'coast-party.test 2, mobility.test 1, peak-tools.test 1');

-- a branch with a page of its own: the address on one page is no word of the other branch (it could be another company on that host)
select app.source_site_save(jsonb_build_object('ids', jsonb_build_array(:'b1', :'b4'), 'whole', true, 'state', 'ok', 'reader', 5, 'email', 'Owner@example.test', 'email_url', 'https://coast-party.test/contact', 'items', '[]'::jsonb));
select test.eq('different pages of one website: no address is kept', (select count(*) from app.source_business where id in (:'b1', :'b4') and email = 'owner@example.test'), 0::bigint);
update app.source_business set website = 'https://www.coast-party.test' where id = :'b4';

-- what a site says is saved for every branch; junk that slipped past the reader is refused here too
select app.source_site_save(jsonb_build_object('ids', jsonb_build_array(:'b1', :'b4'), 'whole', true, 'state', 'ok', 'reader', 5, 'email', 'Owner@example.test', 'email_url', 'https://coast-party.test/contact', 'no_solicit', true, 'rents', true, 'items', '[
  {"ref": "aaaaaaaa01", "title": "Frame tent 20x40", "tag": "party", "day": 45000, "week": 90000, "url": "https://coast-party.test/tent"},
  {"ref": "aaaaaaaa02", "title": "Bouncy castle", "tag": "bouncy", "weekend": 25000, "url": "https://coast-party.test/castle"},
  {"ref": "aaaaaaaa03", "title": "Folding chair", "tag": "party", "flat": 250, "url": "javascript:alert(1)"},
  {"ref": "aaaaaaaa04", "title": "Hunting rifle", "tag": "party", "day": 5000, "url": "https://coast-party.test/x"},
  {"ref": "aaaaaaaa05", "title": "Fishing boat", "tag": "boat", "day": 5000, "url": "https://coast-party.test/y"},
  {"ref": "aaaaaaaa06", "title": "Sample car", "tag": "car", "day": 5000, "url": "https://coast-party.test/z"},
  {"ref": "aaaaaaaa07", "title": "Tent, call 416-555-0100", "tag": "party", "url": "https://coast-party.test/c"}]'::jsonb)) as sv \gset
select test.eq('three things for two branches; weapons, boats, cars and phone numbers are refused', :'sv'::jsonb ->> 'items', '6');
select test.eq('an address that is not a web address is dropped', (select url from app.source_item where business_id = :'b1' and ref = 'aaaaaaaa03'), null);
select app.source_site_save(jsonb_build_object('ids', jsonb_build_array(:'b2'), 'whole', true, 'state', 'ok', 'reader', 5, 'rents', true, 'items', '[{"ref": "bbbbbbbb01", "title": "Hammer drill", "tag": "tools", "day": 4000, "url": "https://peak-tools.test/drill"}, {"ref": "bbbbbbbb02", "title": "Party tent 10x10", "tag": "party", "day": 9000, "url": "https://peak-tools.test/tent"}]'::jsonb));
select test.eq('a site that was read is not due again', jsonb_array_length(app.source_sites_due('{"region": "BC"}') -> 'sites'), 1);
select test.ok('a newer reader reads every site once more, with no setting to follow (0269)', jsonb_array_length(app.source_sites_due('{"region": "BC", "reader": 999}') -> 'sites') > 1);

-- a doubtful shop is hidden until its own website shows what it rents, and then stays listed at the next import
select test.eq('hidden before', app.api('stock', '{"q": "wheelchair"}') ->> 'total', '0');
select app.source_site_save(jsonb_build_object('ids', jsonb_build_array(:'b3'), 'whole', true, 'state', 'ok', 'reader', 5, 'rents', true, 'items', '[{"ref": "cccccccc01", "title": "Wheelchair", "tag": "medical", "week": 4000}, {"ref": "cccccccc02", "title": "Hospital bed", "tag": "medical"}, {"ref": "cccccccc03", "title": "Knee scooter", "tag": "medical"}]'::jsonb));
select app.api('source_import', '{"place_id": "toronto", "region": "BC", "source": "overture", "data": {"elements": [{"type": "overture", "id": "bc3", "lat": 49.290, "lon": -123.110, "listed": false, "tags": {"name": "Sample Mobility Centre", "shop": "rental", "rental": "medical", "website": "https://mobility.test/", "addr:city": "Sampleville"}}]}}'::jsonb);
select test.eq('listed after, and the next import keeps it', (select listed from app.source_business where id = :'b3') and app.api('stock', '{"q": "wheelchairs"}') #>> '{rows,0,title}' = 'Wheelchair', true);

-- the reads
select test.eq('by shop, grouped by category', (select string_agg((x ->> 'id') || ' ' || (x ->> 'n'), ',') from jsonb_array_elements(app.api('stock', jsonb_build_object('shop', (select slug from app.source_business where id = :'b1'))) -> 'cats') x), 'party-events 3');
select test.eq('everywhere, a chain shows an item once', app.api('stock', '{"q": "bouncy castle"}') ->> 'total', '1');
select test.eq('near a point, the nearest first', (select string_agg(x ->> 'title', ', ') from jsonb_array_elements(app.api('stock', '{"q": "tent", "lat": 49.301, "lng": -123.101, "km": 30}') -> 'rows') x), 'Party tent 10x10, Frame tent 20x40');
select test.eq('in a town and a category', app.api('stock', '{"place": "sampleville-bc", "category": "tools"}') #>> '{rows,0,title}', 'Hammer drill');
select test.eq('a town gives no distance, a point does', (app.api('stock', '{"place": "sampleville-bc"}') #>> '{rows,0,km}') is null and (app.api('stock', '{"q": "tent", "lat": 49.301, "lng": -123.101}') #>> '{rows,1,km}')::numeric between 1 and 5, true);
select test.eq('paging', jsonb_array_length(app.api('stock', '{"place": "sampleville-bc", "limit": 2, "offset": 2}') -> 'rows'), 2);
select test.eq('an odd search is not an error', app.api('stock', '{"q": "the & | !!! ''"}') ->> 'total', '0');
select test.eq('the price is the one the shop states', app.api('stock', '{"q": "frame tent"}') #>> '{rows,0,day}', '45000');

-- privacy: an address of a business that has not joined is in no public answer
select test.ok('no email in any public read', not (app.api('stock', '{}')::text || app.api('stock', '{"place": "sampleville-bc"}')::text || app.api('stock', jsonb_build_object('shop', (select slug from app.source_business where id = :'b1')))::text || app.api('shops', '{}')::text || app.api('source_items', '{"place_id": "sampleville-bc"}')::text) ~* '(inbox|owner)@|no_solicit|site_email');
select test.eq('the shop list carries a count, not the items', (select (x ->> 'stock') || '/' || jsonb_array_length(x -> 'items') from jsonb_array_elements(app.api('shops', '{}') -> 'shops') x where x ->> 'name' = 'Sample Coast Party Rentals'), '3/2');
select test.eq('the claim email stays held', (select status || ' ' || to_email from app.source_claim_mail where business_id = :'b1'), 'held owner@example.test');
update app.setting set value = 'true' where key = 'sourced_claim_email_on';
select test.ok('a site that asks for no mail gets none even with sending on', not (app.source_claim_release('{"limit": 100}') -> 'notices')::text like '%owner@example.test%');
update app.setting set value = 'false' where key = 'sourced_claim_email_on';

-- a renter asks for one real item
insert into app.account (email, name, place_id, email_verified_at) values ('stock-renter@example.test', 'Robin Sample', 'toronto', now()) returning id as renter \gset
select id as tent from app.source_item where business_id = :'b1' and ref = 'aaaaaaaa01' \gset
select test.eq('the ask page knows the item', app.api('source_items', jsonb_build_object('item_id', :'tent')) #>> '{0,title}', 'Frame tent 20x40');
select test.ok('the ask is made for it', (app.api('item_ask_create', jsonb_build_object('phone', '+16135550100', 'item_id', :'tent', 'account_id', :'renter', 'start', current_date + 3, 'end', current_date + 4)) ->> 'id') is not null);

-- the next reading: a thing gone from the site is hidden, not deleted; a site that does not answer changes nothing
select app.source_site_save(jsonb_build_object('ids', jsonb_build_array(:'b2'), 'state', 'down', 'items', '[]'::jsonb));
select test.eq('no answer keeps the items', (select stock_n from app.source_business where id = :'b2'), 2);
update app.source_item set read_at = now() - interval '1 day' where business_id = :'b2';
select app.source_site_save(jsonb_build_object('ids', jsonb_build_array(:'b2'), 'whole', true, 'state', 'ok', 'reader', 5, 'items', '[{"ref": "bbbbbbbb01", "title": "Hammer drill", "tag": "tools", "day": 4500, "url": "https://peak-tools.test/drill"}]'::jsonb));
select test.eq('gone is hidden and kept, the price is the new one', (select string_agg(title || ' ' || (gone_at is null) || ' ' || price_day_cents, ', ' order by ref) from app.source_item where business_id = :'b2' and ref is not null), 'Hammer drill true 4500, Party tent 10x10 false 9000');
begin;
update app.source_item set read_at = now() - interval '1 day' where business_id = :'b2';
select app.source_site_save(jsonb_build_object('ids', jsonb_build_array(:'b2'), 'whole', true, 'state', 'ok', 'reader', 5, 'items', '[]'::jsonb));
select set_config('t.n', (select stock_n || ' ' || count(i.id) filter (where i.gone_at is null) from app.source_business b left join app.source_item i on i.business_id = b.id and i.ref is not null where b.id = :'b2' group by b.stock_n), false) as empty_n \gset
rollback;
select test.eq('a read that finds nothing to rent leaves no items', :'empty_n', '0 0');

-- 0267: a reading that did not reach a page says nothing about its item, one that read the page does
begin;
create function pg_temp.part(p jsonb) returns text language plpgsql as $f$ begin
  update app.source_item set read_at = now() - interval '1 day', gone_at = null, photos = '{https://cdn.example.test/p.jpg}', url = 'https://peak-tools.test/' || left(ref, 10) where business_id = (p ->> 'b')::uuid and ref is not null;
  perform app.source_site_save(jsonb_build_object('ids', jsonb_build_array(p ->> 'b'), 'state', 'ok', 'reader', 7, 'items', '[]'::jsonb) || (p - 'b'));
  return (select string_agg(ref || ' ' || (gone_at is null) || ' ' || coalesce(price_day_cents::text, '-') || ' ' || cardinality(photos), ', ' order by ref) from app.source_item where business_id = (p ->> 'b')::uuid and ref is not null); end $f$;
select pg_temp.part(jsonb_build_object('b', :'b2')) as p_none, pg_temp.part(jsonb_build_object('b', :'b2', 'seen', '["https://peak-tools.test/bbbbbbbb01"]'::jsonb)) as p_seen,
  pg_temp.part(jsonb_build_object('b', :'b2', 'items', '[{"ref": "bbbbbbbb01", "title": "Hammer drill", "tag": "tools", "unread": true}]'::jsonb)) as p_named, pg_temp.part(jsonb_build_object('b', :'b2', 'whole', true)) as p_whole \gset
rollback;
select test.eq('pages that were not reached keep their items, prices and photos', :'p_none', 'bbbbbbbb01 true 4500 1, bbbbbbbb02 true 9000 1');
select test.eq('a page that was read and no longer offers its item lets it go', :'p_seen', 'bbbbbbbb01 false 4500 0, bbbbbbbb02 true 9000 1');
select test.eq('an item named only by an address keeps what was known', :'p_named', 'bbbbbbbb01 true 4500 1, bbbbbbbb02 true 9000 1');
select test.eq('a website read to its end is the whole list', :'p_whole', 'bbbbbbbb01 false 4500 0, bbbbbbbb02 false 9000 0');

-- the owner claims: drafts to start with, nothing published, and no import or reading changes the shop again
update app.source_business set claim_token_hash = app.token_hash('stock-claim'), claim_token_expires_at = now() + interval '1 day' where id = :'b1';
select test.eq('the claim page says how many are waiting', app.api('source_claim_peek', '{"token": "stock-claim"}') ->> 'stock', '3');
select app.api('source_claim', '{"token": "stock-claim"}') as cl \gset
select test.eq('the items are drafts of the account', (select string_agg(l.title || ' ' || l.status || ' ' || coalesce(l.price_day_cents::text, '-'), ', ' order by l.title) from app.listing l join app.source_business b on b.account_id = l.account_id where b.id = :'b1'), 'Bouncy castle draft -, Folding chair draft -, Frame tent 20x40 draft 45000');
select test.eq('a second run makes none', app.source_drafts(:'b1'), 0);
select test.eq('a claimed shop is not read again', (app.source_site_save(jsonb_build_object('ids', jsonb_build_array(:'b1'), 'whole', true, 'state', 'ok', 'reader', 5, 'items', '[{"ref": "dddddddd01", "title": "Other tent", "tag": "party"}]'::jsonb)) ->> 'shops'), '0');
update app.listing set status = 'published', slug = 'sample-frame-tent-stock' where id = (select listing_id from app.source_item where id = :'tent');
select test.eq('a published listing takes the place of the item', (select count(*) from jsonb_array_elements(app.api('stock', jsonb_build_object('shop', (select slug from app.source_business where id = :'b1'))) -> 'rows') x where x ->> 'title' = 'Frame tent 20x40'), 0::bigint);
update app.listing set status = 'archived' where slug = 'sample-frame-tent-stock';

-- removed: gone from every read, never read again
update app.source_business set opted_out_at = now() where id = :'b3';
select test.eq('a removed shop shows nothing', app.api('stock', '{"q": "wheelchair"}') ->> 'total', '0');
select test.ok('and is not due', not (app.source_sites_due('{"region": "BC", "days": 0}'))::text like '%mobility.test%');
select test.throws('visitors cannot save a site', $$set local role anon; select app.source_site_save('{}')$$, 'permission denied');
reset role;
select test.throws('the gateway does not know the job', $$select app.api('source_site_save', '{}')$$, 'not available');

-- speed with a hundred thousand items of a thousand shops
insert into app.account (email, name, place_id, lister_status, lister_type) select 'b-speed' || g || '@sourced.ajar.rent', 'Speed ' || g, 'toronto', 'approved', 'business' from generate_series(1, 1000) g;
alter table app.source_business disable trigger source_business_page;
insert into app.source_business (source, source_ref, name, place_id, lat, lng, account_id, slug, stock_n) select 'fixture', 'speed/' || row_number() over (), a.name, case when random() < 0.3 then 'toronto' else 'ottawa' end, 43.6 + random() * 2, -79.5 + random() * 3, a.id, 'speed-' || row_number() over (), 100 from app.account a where a.email like 'b-speed%';
alter table app.source_business enable trigger source_business_page;
insert into app.source_item (business_id, tag, title, category_id, ref, price_day_cents, seq) select b.id, t.tag, t.label || ' ' || g || case when g % 7 = 0 then ' folding table' else '' end, t.category_id, md5(b.id::text || g), 1000 + g, g
  from app.source_business b cross join generate_series(1, 100) g join lateral (select * from app.source_tag where not gta_skip and category_id <> 'boats-watercraft' order by md5(tag || g) limit 1) t on true where b.source_ref like 'speed/%';
insert into app.source_item (business_id, tag, title, category_id) select id, 'tent', 'Tent', 'party-events' from app.source_business where source_ref like 'speed/%';
vacuum analyze app.source_item; vacuum analyze app.source_business; analyze app.account;
create function pg_temp.ms(p jsonb) returns numeric language plpgsql as $$ declare t timestamptz := clock_timestamp(); begin perform app.api('stock', p); perform app.api('stock', p); return extract(epoch from clock_timestamp() - t) * 500; end $$;
select pg_temp.ms('{}') as t1, pg_temp.ms('{"category": "party-events", "offset": 480}') as t2, pg_temp.ms('{"q": "folding table"}') as t3, pg_temp.ms('{"lat": 43.65, "lng": -79.38, "km": 40}') as t4, pg_temp.ms('{"lat": 43.65, "lng": -79.38, "km": 40, "q": "folding table"}') as t5, pg_temp.ms('{"place": "toronto", "category": "party-events"}') as t6 \gset
select test.ok('every read answers in time with 100,000 items', greatest(:t1, :t2, :t3, :t4, :t5, :t6) < 900, format('everywhere %s, category %s, search %s, near %s, near and search %s, town %s ms', round(:t1), round(:t2), round(:t3), round(:t4), round(:t5), round(:t6)));
select test.ok('the database expects many shops near a point, so it reads the words once and not once for each shop (0259)', (select prorows >= 1000 and prosecdef from pg_proc where proname = 'stock_shops'));
select test.ok('a wide search stops counting at 2,000 and says there is more', app.api('stock', '{}') @> '{"total": 2000, "more": true}' and jsonb_array_length(app.api('shops', '{}') -> 'shops') >= 1000);
do $$ declare t timestamptz := clock_timestamp(); begin perform app.api('shops', '{}'); perform test.ok('the list of shops stays quick with a thousand more', clock_timestamp() - t < interval '2 seconds', (clock_timestamp() - t)::text); end $$;
delete from app.source_business where source_ref like 'speed/%'; delete from app.account where email like 'b-speed%';
update app.setting set value = 'false' where key = 'sourcing_on';
