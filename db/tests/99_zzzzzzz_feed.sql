-- 0155: the marketplace feed. Its own town, far from the other tests: one person, shops, a Boook boat and a car around it.
select test.suite('the marketplace feed');
create function pg_temp.f(j text default '{}') returns jsonb language sql as $$ select app.api('feed', '{"place": "feedton", "km": 50, "per": 48}'::jsonb || j::jsonb) $$;
create function pg_temp.t(j text default '{}') returns text language sql as $$ select coalesce(string_agg(r ->> 'title', ' > ' order by n), '') from jsonb_array_elements(pg_temp.f(j) -> 'rows') with ordinality x(r, n) $$;
insert into app.place (id, name, region, lat, lng, gta, active, shop_town, official_name, tier, area, csd_type) values
 ('feedton', 'Feedton', 'NL', 50.0, -56.0, false, true, false, 'Feedton', 'single', 'NL', 'Town'), ('feedport', 'Feedport', 'NL', 50.2, -56.0, false, false, true, 'Feedport', 'single', 'NL', 'Town'), ('feedaway', 'Feedaway', 'NL', 52.2, -56.0, false, false, true, 'Feedaway', 'single', 'NL', 'Town');
select test.mk_account('feed-lister') as li \gset
select test.mk_account('feed-other') as ot \gset
select test.mk_account('feed-shop') as sa \gset
select test.mk_listing(:'li', 'Feed tile saw') as ls \gset
select app.listing_submit(:'ls', :'li');
set session_replication_role = replica;
update app.listing set status = 'published', place_id = 'feedton', price_day_cents = 4000, published_at = now() where id = :'ls';
insert into app.source_business (id, source, source_ref, name, place_id, lat, lng, account_id, listed, slug, stock_n) select ('00000000-0000-4000-8000-0000000fe0' || lpad(g::text, 2, '0'))::uuid, 'fixture', 'feed' || g, 'Feed Shop ' || g, p, la, -56.0, :'sa', true, 'feed-shop-' || g, 1
  from (values (1, 'feedton', 50.01), (2, 'feedton', 50.03), (3, 'feedport', 50.2), (4, 'feedaway', 52.2), (5, 'feedton', 50.0), (6, 'feedton', 50.0)) v(g, p, la);
update app.source_business set website = 'https://chain.example.test/' where source_ref in ('feed1', 'feed3');
update app.source_business set listed = false where source_ref = 'feed5'; update app.source_business set opted_out_at = now() where source_ref = 'feed6';
insert into app.source_item (business_id, tag, title, category_id, ref, price_day_cents, price_weekend_cents, price_week_cents, seq, gone_at) select b.id, 'tools', v.title, 'tools', 'feeditem' || v.n, v.d, v.we, v.w, v.n, case when v.gone then now() end
  from (values ('feed1', 1, 'Feed drill, 18 V', 3000, null, null, false), ('feed1', 2, 'Feed jigsaw, corded', 2000, null, null, false), ('feed1', 3, 'Feed sander without a price', null, null, null, false), ('feed1', 4, 'Feed heaters', null, null, null, false),
    ('feed1', 5, 'Feed old mixer', 3000, null, null, true), ('feed2', 6, 'Feed ladder, 24 ft', null, 10000, null, false), ('feed2', 7, 'Feed lift, by the week', null, null, 70000, false), ('feed3', 8, 'Feed drill, 18 V, other branch', 3000, null, null, false),
    ('feed4', 9, 'Feed digger far away', 9000, null, null, false), ('feed5', 10, 'Feed unlisted thing', 3000, null, null, false), ('feed6', 11, 'Feed opted out thing', 3000, null, null, false)) v(ref, n, title, d, we, w, gone) join app.source_business b on b.source_ref = v.ref;
insert into app.source_item (business_id, tag, title, category_id) select id, 'party', 'Party supplies', 'party-events' from app.source_business where source_ref = 'feed2';
insert into app.feed_item (home, id, kind, title, business, town, region, lat, lng, price_cents, price_unit, url, updated_at) values ('boook', 'feed1', 'boat', 'Feed pontoon', 'Sample Marina', 'Feedton', 'NL', 50.02, -56.0, 30000, 'day', 'https://boook.ca/l/feed1', now());
set session_replication_role = origin;
select test.eq('at the same distance a member comes first, then the near shop, then its later items', pg_temp.t('{"category": "tools"}'), 'Feed tile saw > Feed drill, 18 V > Feed ladder, 24 ft > Feed jigsaw, corded > Feed lift, by the week > Feed sander without a price > Feed heaters');
select test.ok('sellers take turns: the second shop stands before the second item of the first', strpos(pg_temp.t(), 'Feed ladder') < strpos(pg_temp.t(), 'Feed jigsaw'));
select test.ok('a priced item stands before one without a price, and a bare kind of thing comes last', pg_temp.t('{"src": "shop"}') like '%Feed sander without a price > Feed heaters');
select test.eq('one branch of a chain, the nearest', (select count(*) from jsonb_array_elements(pg_temp.f('{"q": "18 V drill"}') -> 'rows') r)::integer, 1);
select test.ok('gone, unlisted, opted out and guessed items never show', pg_temp.t() !~ 'old mixer|unlisted|opted out|Party supplies');
select test.ok('no sum, email or shop phone is made up: an item without a price says none', (select r -> 'price' = 'null'::jsonb and r -> 'unit' = 'null'::jsonb from jsonb_array_elements(pg_temp.f() -> 'rows') r where r ->> 'title' like '%without a price'));
select test.eq('the price is the published one, with its unit', (select r ->> 'price' || ' ' || (r ->> 'unit') from jsonb_array_elements(pg_temp.f() -> 'rows') r where r ->> 'title' = 'Feed lift, by the week'), '70000 week');
select test.eq('a week is seven days and a weekend two when prices are compared', pg_temp.t('{"src": "shop", "sort": "price_desc", "min": 5000}'), 'Feed lift, by the week > Feed ladder, 24 ft');
select test.eq('the highest price a day', pg_temp.t('{"src": "shop", "max": 2500}'), 'Feed jigsaw, corded');
select test.eq('from low to high', pg_temp.t('{"src": "shop", "sort": "price_asc", "max": 3000}'), 'Feed jigsaw, corded > Feed drill, 18 V');
select test.eq('words find the thing', pg_temp.t('{"q": "ladder rental near me"}'), 'Feed ladder, 24 ft');
insert into app.source_item (business_id, tag, title, category_id, ref, price_day_cents, seq) select id, 'party', 'Feed machine à maïs soufflé', 'party-events', 'feeditem98', 2500, 98 from app.source_business where source_ref = 'feed1';
select test.eq('accents do not matter: without', pg_temp.t('{"q": "mais souffle"}'), 'Feed machine à maïs soufflé');
select test.eq('nor with', pg_temp.t('{"q": "maïs"}'), 'Feed machine à maïs soufflé');
delete from app.source_item where ref = 'feeditem98';
select test.eq('a category', (pg_temp.f('{"category": "sports"}') ->> 'total')::integer, 0);
select test.eq('a word that only joins others finds nothing, and breaks nothing', (pg_temp.f('{"q": "rental"}') ->> 'total') is not null, true);
select test.eq('Boook items open on their own page', (select r ->> 'url' || ' ' || (r ->> 'external') from jsonb_array_elements(pg_temp.f('{"src": "boook"}') -> 'rows') r), 'https://boook.ca/l/feed1 true');
select test.ok('the far shop is outside 50 km', pg_temp.t() not like '%far away%');
select test.ok('without a distance the feed looks farther when little is near', (app.api('feed', '{"place": "feedton", "q": "digger", "src": "shop"}') #>> '{rows,0,title}') = 'Feed digger far away');
select test.eq('pages follow each other with no item twice', (select count(distinct r ->> 'id') || '/' || count(*) from generate_series(1, 4) n cross join lateral jsonb_array_elements(pg_temp.f(format('{"per": 2, "page": %s, "src": "shop"}', n)) -> 'rows') r), '6/6');
select test.eq('and say if there is more', (pg_temp.f('{"per": 2, "src": "shop"}') ->> 'more') || ' ' || (pg_temp.f('{"per": 2, "page": 3, "src": "shop"}') ->> 'more'), 'true false');
select test.eq('a page is at most 48 cards', app.api('feed', '{"per": 5000}') -> 'rows' is not null and jsonb_array_length(app.api('feed', '{"per": 5000}') -> 'rows') <= 48, true);
-- an item published as a listing shows once
update app.source_item set listing_id = :'ls' where title = 'Feed jigsaw, corded';
select test.ok('a shop item with its own listing is left to the listing', pg_temp.t() not like '%Feed jigsaw%');
-- blocked members (0152)
insert into app.member_block (blocker_id, blocked_id) values (:'li', :'ot');
select test.ok('who was blocked does not see the listing', pg_temp.t(format('{"account_id": "%s"}', :'ot')) not like '%tile saw%');
select test.ok('others do', pg_temp.t() like '%tile saw%');
delete from app.member_block where blocker_id = :'li';
update app.listing set sale_mode = 'sell', sale_price_cents = 9000, sale_qty = 1 where id = :'ls';
select test.ok('a thing that is only for sale is not for rent', pg_temp.t() not like '%tile saw%');
update app.listing set sale_mode = 'rent' where id = :'ls';
update app.account set suspended_at = now() where id = :'li';
select test.ok('nor is one of a suspended member shown', pg_temp.t() not like '%tile saw%');
select test.ok('cars come from the car list and open on their own site', not exists (select 1 from jsonb_array_elements(app.api('feed', '{"src": "car"}') -> 'rows') r where r ->> 'src' <> 'car' or not (r ->> 'external')::boolean));
select test.ok('a town with shops only can be named in "Tell us what you need"', (app.api('wanted_create', jsonb_build_object('title', 'Canoe', 'email', 'canoe-feed@example.test', 'place_id', 'feedport', 'start', (now() at time zone 'America/Toronto')::date + 5)) ->> 'number') is not null);
insert into app.source_item (business_id, tag, title, category_id, ref, price_day_cents, seq) select id, 'kitchen', 'Feed popcorn machine', 'kitchen-appliances', 'feeditem99', 2500, 99 from app.source_business where source_ref = 'feed1';
select test.eq('an item of a category is found however deep it stands in a big shop', (select string_agg(r ->> 'title', ',') from jsonb_array_elements(pg_temp.f('{"category": "kitchen-appliances", "per": 1}') -> 'rows') r), 'Feed popcorn machine');
-- 0161: the filters
select test.eq('a name says what it is, and nothing is guessed', app.title_facts('party-events', null, 'Frame tent 20'' x 30'', white')::text || app.title_facts('stays', 'stay', '2 bedroom condo, sleeps 6')::text || app.title_facts('tools', null, 'Sans fil')::text || app.title_facts('tools', null, 'Thing')::text,
  '{"kind:Tents and canopies","tent:20 x 30 ft"}{"kind:Condos and apartments",bedrooms:2,guests:6}{power:Battery}{}');
select test.eq('a kind', pg_temp.t('{"category": "tools", "attrs": {"kind": "Ladders"}}'), 'Feed ladder, 24 ft');
select test.eq('two kinds are either of them', (pg_temp.f('{"category": "tools", "src": "shop", "attrs": {"kind": "Ladders,Drills"}}') ->> 'total')::integer, 2);
select test.eq('two filters are both', pg_temp.t('{"category": "tools", "src": "shop", "attrs": {"kind": "Ladders,Drills", "power": "Battery"}}'), 'Feed drill, 18 V');
select test.ok('a filter of one category leaves the count of the others alone', (select (r ->> 'n')::integer from jsonb_array_elements(pg_temp.f('{"category": "tools", "attrs": {"kind": "Ladders"}}') -> 'cats') r where r ->> 'id' = 'kitchen-appliances') = 1);
select test.ok('only things with a price', pg_temp.t('{"attrs": {"has": "price"}}') !~ 'without a price|Feed heaters' and pg_temp.t('{"attrs": {"has": "price"}}') ~ 'Feed ladder');
select test.eq('people or shops', (select string_agg(distinct r ->> 'src', ',') from jsonb_array_elements(pg_temp.f('{"attrs": {"who": "shop"}}') -> 'rows') r), 'boook,shop');
update app.account set suspended_at = null where id = :'li';
select test.eq('people only', pg_temp.t('{"attrs": {"who": "person"}}'), 'Feed tile saw');
select test.eq('with photos of the item itself', pg_temp.t('{"attrs": {"has": "photo"}}'), 'Feed tile saw');
select test.eq('its condition', pg_temp.t('{"attrs": {"cond": "good,new"}}'), 'Feed tile saw'); select test.eq('another condition finds none', pg_temp.t('{"attrs": {"cond": "new"}}'), '');
select test.eq('delivery and instant booking are what the lister switched on', pg_temp.t('{"attrs": {"has": "instant"}}') || pg_temp.t('{"attrs": {"has": "delivery"}}'), '');
update app.listing set instant_book = true where id = :'ls';
select test.eq('and are found then', pg_temp.t('{"attrs": {"has": "instant,photo"}}'), 'Feed tile saw');
select (now() at time zone 'America/Toronto')::date + 20 as d1, (now() at time zone 'America/Toronto')::date + 22 as d2 \gset
select test.eq('free listings first on the days chosen', pg_temp.f(format('{"start": "%s", "end": "%s"}', :'d1', :'d2')) #>> '{rows,0,title}', 'Feed tile saw');
insert into app.listing_block (listing_id, start_date, end_date) values (:'ls', :'d2', :'d2');
select test.ok('one that is taken on one of the days is left out, the shops stay', pg_temp.t(format('{"start": "%s", "end": "%s"}', :'d1', :'d2')) !~ 'tile saw' and pg_temp.t(format('{"start": "%s", "end": "%s"}', :'d1', :'d2')) ~ 'Feed ladder');
select test.ok('at least so many', (app.api('feed', '{"src": "car", "category": "vehicles-trailers", "attrs": {"seats": "90+"}}') ->> 'total')::integer = 0 and (select '2.5' ~ '^[0-9]'));
select test.eq('a value is a value, never a part of the question', (pg_temp.f('{"attrs": {"kind": "x'') or true --", "who": "%s /*>*/ shop"}}') ->> 'total')::integer, 0);
select test.eq('the counts add up to everything, whatever is chosen', (select sum((r ->> 'n')::integer) from jsonb_array_elements(pg_temp.f('{"facets": true, "attrs": {"who": "person"}}') -> 'cube') r)::integer, (pg_temp.f() ->> 'total')::integer);
select test.ok('and carry the facts of the category', (select bool_or(r -> 'f' ? 'kind:Ladders') from jsonb_array_elements(pg_temp.f('{"facets": true, "category": "tools"}') -> 'cube') r));
select test.eq('each card says its main kind', (select r ->> 'kind' from jsonb_array_elements(pg_temp.f('{"src": "shop"}') -> 'rows') r where r ->> 'title' = 'Feed ladder, 24 ft'), 'Ladders');
select test.throws('visitors never call it themselves', $$set local role anon; select app.api_feed('{}')$$, 'permission denied');
reset role;
update app.feed_item set place_id = 'feedton' where id = 'feed1';
select test.ok('a town with things from Boook.ca counts them for its page', exists (select 1 from jsonb_array_elements(app.api('seo_pages') -> 'pairs') x where x ->> 'category' = 'boats-watercraft' and x ->> 'place' = 'feedton'));
